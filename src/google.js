// Google: sign-in (OpenID) and Calendar (read; moving events only after an extra consent).
import { getSetting, setSetting, InputError } from './tasks.js';
import { zonedToUtc, DATE_RE, TIME_RE } from './time.js';

export const CAL_READ = 'https://www.googleapis.com/auth/calendar.readonly';

/** Not part of the sign-in: asked for once, when the owner wants to move an event (POST /api/calendar/access). */
export const CAL_WRITE = 'https://www.googleapis.com/auth/calendar.events';
export const canMoveEvents = async (env) => String((await getSetting(env, 'google_scopes')) || '').split(' ').includes(CAL_WRITE);

export function googleAuthUrl(env, origin, state, { consent, write = false }) {
  const p = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: origin + '/auth/callback',
    response_type: 'code',
    scope: ['openid', 'email', CAL_READ, ...(write ? [CAL_WRITE] : [])].join(' '),
    state,
    access_type: 'offline',
    include_granted_scopes: 'true',
    login_hint: env.OWNER_EMAIL,
  });
  if (consent) p.set('prompt', 'consent');
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + p;
}

const API = 'https://www.googleapis.com/calendar/v3';
const WAIT = 10000; // nothing here may hang longer than this
const askToken = (env, params) => fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }),
  signal: AbortSignal.timeout(WAIT),
});

export async function exchangeCode(env, origin, code) {
  const res = await askToken(env, { code, redirect_uri: origin + '/auth/callback', grant_type: 'authorization_code' });
  const data = await res.json();
  if (!res.ok) throw new Error('Google token exchange failed: ' + (data.error_description || data.error));
  // id_token comes straight from Google over TLS, so decoding without signature check is acceptable here
  const payload = JSON.parse(atob(data.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  return { tokens: data, email: String(payload.email || '').toLowerCase(), verified: payload.email_verified === true };
}

export async function storeTokens(env, tokens) {
  if (tokens.refresh_token) {
    await setSetting(env, 'google_refresh_token', tokens.refresh_token);
    await setSetting(env, 'google_cals', 'null'); // another sign-in, maybe other calendars
  }
  if (tokens.scope) await setSetting(env, 'google_scopes', tokens.scope);
  if (tokens.access_token) {
    await setSetting(env, 'google_access_token', JSON.stringify({ token: tokens.access_token, exp: Date.now() + (tokens.expires_in - 60) * 1000 }));
  }
}

export class GoogleNotConnected extends Error {}

async function accessToken(env) {
  const [cached, refresh] = await Promise.all([getSetting(env, 'google_access_token'), getSetting(env, 'google_refresh_token')]);
  const c = JSON.parse(cached || 'null');
  if (c?.exp > Date.now()) return c.token;
  if (!refresh) throw new GoogleNotConnected('Google ist nicht verbunden');
  const res = await askToken(env, { refresh_token: refresh, grant_type: 'refresh_token' });
  const data = await res.json();
  if (!res.ok) {
    if (data.error === 'invalid_grant') {
      await env.DB.prepare("DELETE FROM settings WHERE key IN ('google_refresh_token','google_access_token')").run();
      throw new GoogleNotConnected('Google-Verbindung abgelaufen – bitte neu anmelden');
    }
    throw new Error('Google token refresh failed: ' + (data.error_description || data.error));
  }
  await storeTokens(env, data);
  return data.access_token;
}

/** Calls the Calendar API; a hiccup at Google (429, 5xx, no answer) gets a second try when reading. */
async function gfetch(token, path, init = {}, again = !init.method) {
  let res;
  try {
    res = await fetch(API + path, { ...init, headers: { ...init.headers, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(WAIT) });
  } catch (e) {
    if (again) return gfetch(token, path, init, false);
    throw new Error('Google Kalender antwortet nicht', { cause: e });
  }
  if (res.ok) return res.json();
  if (again && (res.status === 429 || res.status >= 500)) {
    await new Promise((r) => setTimeout(r, 400));
    return gfetch(token, path, init, false);
  }
  throw Object.assign(new Error(`Google API ${res.status}: ${(await res.text()).slice(0, 300)}`), { status: res.status });
}

// Event colours as shown in the current Google Calendar UI (colorId -> hex)
const EVENT_COLORS = {
  1: '#7986cb', // Lavendel
  2: '#33b679', // Salbei
  3: '#8e24aa', // Weintraube
  4: '#e67c73', // Flamingo
  5: '#f6bf26', // Banane
  6: '#f4511e', // Mandarine
  7: '#039be5', // Pfau
  8: '#616161', // Graphit
  9: '#3f51b5', // Blaubeere
  10: '#0b8043', // Basilikum
  11: '#d50000', // Tomate
};

const guestsOf = (e) => (e.attendees || []).filter((a) => !a.self && !a.resource).length;
/** Why an event cannot be moved here: read = calendar is read-only, guest = someone else invited, type = all-day, birthday … ('' = it can). */
export function fixedReason(e, role) {
  if (role !== 'owner' && role !== 'writer') return 'read';
  if (e.start?.date || e.locked || !['default', 'focusTime', 'outOfOffice'].includes(e.eventType || 'default')) return 'type';
  return e.organizer && !e.organizer.self && !e.guestsCanModify ? 'guest' : '';
}
const toEvent = (e, cal) => ({
  id: e.id,
  cal: cal.id,
  title: e.summary || '(ohne Titel)',
  allDay: !!e.start.date,
  start: e.start.dateTime || e.start.date,
  end: e.end.dateTime || e.end.date,
  color: EVENT_COLORS[e.colorId] || cal.backgroundColor || '#039be5',
  calendar: cal.summaryOverride || cal.summary,
  location: e.location || '',
  url: e.htmlLink,
  fixed: fixedReason(e, cal.accessRole),
  guests: guestsOf(e),
  series: !!e.recurringEventId,
});
export const FIXED_TEXT = { read: 'Dieser Kalender ist nur zum Lesen freigegeben', guest: 'Diesen Termin kann nur der Organisator verschieben', type: 'Diesen Termin kannst du nur in Google Kalender ändern' };
/**
 * Moves an event to another time and keeps its length; of a series only this one. Its guests get a mail from Google,
 * so it needs `guests: true` when there are any.
 */
export async function moveEvent(env, { cal, id, date, time, guests = false }) {
  if (!cal || !id || typeof cal !== 'string' || typeof id !== 'string') throw new InputError('Termin fehlt');
  if (!DATE_RE.test(date || '') || !TIME_RE.test(time || '')) throw new InputError('date YYYY-MM-DD und time HH:MM angeben');
  const [may, token] = await Promise.all([canMoveEvents(env), accessToken(env)]);
  if (!may) throw new InputError('NTD’s darf deinen Kalender noch nicht ändern');
  const url = `/calendars/${encodeURIComponent(cal)}/events/${encodeURIComponent(id)}`;
  const [info, e] = await Promise.all([gfetch(token, `/users/me/calendarList/${encodeURIComponent(cal)}`), gfetch(token, url)]);
  const fixed = fixedReason(e, info.accessRole), n = guestsOf(e);
  if (e.status === 'cancelled') throw new InputError('Den Termin gibt es nicht mehr');
  if (fixed) throw new InputError(FIXED_TEXT[fixed]);
  if (n && !guests) throw new InputError('Der Termin hat Gäste – bitte noch einmal verschieben und bestätigen');
  const start = zonedToUtc(date, time, env.TIMEZONE), end = new Date(+start + Date.parse(e.end.dateTime) - Date.parse(e.start.dateTime));
  const at = (d, old) => ({ dateTime: d.toISOString(), timeZone: old.timeZone || env.TIMEZONE });
  const moved = await gfetch(token, `${url}?sendUpdates=${n ? 'all' : 'none'}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...(e.etag ? { 'If-Match': e.etag } : {}) },
    body: JSON.stringify({ start: at(start, e.start), end: at(end, e.end) }),
  });
  return toEvent(moved, info);
}

const CALS_MS = 10 * 60e3;
/** The calendars that are switched on in Google Calendar; asked for again every ten minutes, so that events need one trip to Google and not two. */
async function calendars(env, token, stored) {
  const old = JSON.parse(stored || 'null');
  if (old && Date.now() - old.at < CALS_MS) return old.list;
  const { items = [] } = await gfetch(token, '/users/me/calendarList?minAccessRole=reader');
  const list = items.filter((c) => c.selected || c.primary).map(({ id, summary, summaryOverride, backgroundColor, accessRole }) => ({ id, summary, summaryOverride, backgroundColor, accessRole }));
  await setSetting(env, 'google_cals', JSON.stringify({ at: Date.now(), list }));
  return list;
}
/**
 * Events from all calendars that are switched on in Google Calendar.
 * from/to: ISO instants. Returns [{id,cal,title,start,end,allDay,color,calendar,location,url,fixed,guests,series}]
 * One calendar that cannot be read is left out; an error only when none can.
 */
export async function listEvents(env, fromIso, toIso) {
  const [token, stored] = await Promise.all([accessToken(env), getSetting(env, 'google_cals')]);
  const cals = await calendars(env, token, stored);
  const p = new URLSearchParams({ timeMin: fromIso, timeMax: toIso, singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
  const got = await Promise.allSettled(cals.map(async (cal) => {
    const data = await gfetch(token, `/calendars/${encodeURIComponent(cal.id)}/events?${p}`);
    return (data.items || [])
      .filter((e) => e.status !== 'cancelled' && !(e.attendees || []).some((a) => a.self && a.responseStatus === 'declined'))
      .map((e) => toEvent(e, cal));
  }));
  if (got.length && got.every((r) => r.status === 'rejected')) throw got[0].reason;
  return got.flatMap((r) => r.value || []).sort((a, b) => (a.start < b.start ? -1 : 1));
}
