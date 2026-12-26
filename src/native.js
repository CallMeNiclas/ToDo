// Native iOS app: sign-in (device tokens), device registry, APNs alerts, Live Activity for the focus timer,
// widget data. Google login itself runs in a system browser sheet (ASWebAuthenticationSession):
//   app → /auth/native/start?challenge=… → (Google login if needed) → ntd://auth?code=…
//   app → POST /api/native/exchange {code, verifier} → {token}   (PKCE-style: only the app knows the verifier)
//   app's web view → GET /auth/native/web (Authorization: Bearer token) → normal session cookie
import * as T from './tasks.js';
import { getSession, sessionCookie } from './auth.js';
import { apnsConfigured, apnsSend, apnsProbe, apnsAuthCheck } from './apns.js';
import { b64url } from './push.js';
import { localNow, addDays, zonedToUtc } from './time.js';
import { topTasks, TOP_NAME, movedMark, endTime, timeSpan } from '../public/js/rules.js';
import { listEvents } from './google.js';
import { listHabits, widgetHabits, widgetChart } from './habits.js';
import { healthPush } from './health.js';

const BUNDLE = (env) => env.IOS_BUNDLE_ID || 'de.callmeniclas.ntd';
const enc = new TextEncoder();
const sha256 = async (s) => b64url(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const nowIso = () => new Date().toISOString();

/** Device for "Authorization: Bearer <token>", else null. */
export async function nativeDevice(request, env) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer\s+([A-Za-z0-9_-]{20,200})$/);
  if (!m) return null;
  return (await env.DB.prepare('SELECT * FROM native_devices WHERE token_hash = ?').bind(await sha256(m[1])).first()) || null;
}

// ---------------------------------------------------------------- /auth/native/*
export async function handleNativeAuth(request, env) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/auth/native/udid')) return udid(request, url);
  if (url.pathname === '/auth/native/start') {
    const challenge = url.searchParams.get('challenge') || '';
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return new Response('Ungültige Anfrage', { status: 400 });
    if (!(await getSession(request, env))) {
      return Response.redirect(`${url.origin}/auth/login?next=${encodeURIComponent(url.pathname + url.search)}`, 302);
    }
    const code = randomToken(24);
    await env.OAUTH_KV.put('native_code:' + code, JSON.stringify({ challenge }), { expirationTtl: 300 });
    return new Response(null, { status: 302, headers: { Location: `ntd://auth?code=${code}`, 'Cache-Control': 'no-store' } });
  }
  if (url.pathname === '/auth/native/web') {
    const device = await nativeDevice(request, env);
    if (!device) return new Response('Gerät nicht angemeldet', { status: 401, headers: { 'Cache-Control': 'no-store' } });
    await env.DB.prepare('UPDATE native_devices SET last_seen = ? WHERE id = ?').bind(nowIso(), device.id).run();
    const headers = new Headers({ Location: '/', 'Cache-Control': 'no-store' });
    headers.append('Set-Cookie', await sessionCookie(env, request));
    return new Response(null, { status: 302, headers });
  }
  return new Response('Not found', { status: 404 });
}

// ---------------------------------------------------------------- /api/native/*
export async function handleNativeApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/native/, '');
  const method = request.method;
  const body = method === 'GET' || method === 'DELETE' ? {} : await request.json().catch(() => ({}));
  try {
    if (path === '/exchange' && method === 'POST') return json(await exchange(env, body), 201);

    const device = await nativeDevice(request, env);
    const session = device ? null : await getSession(request, env);
    if (!device && !session) return json({ error: 'unauthorized' }, 401);
    let r;

    if (path === '/register' && method === 'POST' && device) return json(await register(env, device, body));
    if (path === '/activity' && method === 'POST' && device) return json(await activityToken(env, device, body));
    if (path === '/logout' && method === 'POST' && device) {
      await removeDevice(env, device.id);
      return json({ ok: true });
    }
    if (path === '/health' && method === 'POST' && device) return json(await healthPush(env, body));
    if (path === '/widget' && method === 'GET') return json(await widgetData(env));
    if (path === '/badge' && method === 'GET') return json({ badge: await badgeCount(env) });
    if (path === '/snooze' && method === 'POST') return json(await snooze(env, body));
    if (path === '/devices' && method === 'GET') {
      const { results } = await env.DB.prepare('SELECT id, name, model, app_version, apns_token IS NOT NULL AS push, la_start_token IS NOT NULL AS live, la_enabled, created_at, last_seen, last_ok, last_error FROM native_devices ORDER BY created_at').all();
      return json({ devices: results.map((d) => ({ ...d, push: !!d.push, live: !!d.live && !!d.la_enabled })), configured: apnsConfigured(env) });
    }
    if ((r = path.match(/^\/devices\/([\w-]+)$/)) && method === 'DELETE') {
      await removeDevice(env, r[1]);
      return json({ ok: true });
    }
    if (path === '/test' && method === 'POST') {
      const res = await nativeAlert(env, { title: '✅ Test von NTD’s', body: 'Mitteilungen der App funktionieren.', tag: 'test', path: '/#/settings' });
      return json(res);
    }
    if (path === '/live-task' && method === 'POST') return json(await setLiveTask(env, body.task_id || null, body.on !== false));
    if (path === '/live-task' && method === 'GET') return json(liveView(await getPins(env)));
    if (path === '/probe' && method === 'GET') return json({ ...(await apnsProbe()), configured: apnsConfigured(env), auth: await apnsAuthCheck(env, BUNDLE(env)) });
    return json({ error: 'not found' }, 404);
  } catch (e) {
    if (e instanceof T.InputError) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: 'Serverfehler: ' + e.message }, 500);
  }
}

async function exchange(env, { code, verifier, name, model }) {
  if (typeof code !== 'string' || typeof verifier !== 'string') throw new T.InputError('Code fehlt');
  const raw = await env.OAUTH_KV.get('native_code:' + code);
  if (!raw) throw new T.InputError('Anmeldung abgelaufen – bitte nochmal versuchen');
  await env.OAUTH_KV.delete('native_code:' + code);
  if ((await sha256(verifier)) !== JSON.parse(raw).challenge) throw new T.InputError('Anmeldung ungültig');
  const token = randomToken(32);
  const id = T.uid();
  await env.DB.prepare('INSERT INTO native_devices (id, token_hash, name, model, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, await sha256(token), String(name || 'iPhone').slice(0, 80), String(model || '').slice(0, 40), nowIso(), nowIso()).run();
  return { token, device_id: id };
}

const HEX = /^[0-9a-f]{32,400}$/i;
async function register(env, device, b) {
  const c = { last_seen: nowIso() };
  if (b.name) c.name = String(b.name).slice(0, 80);
  if (b.model) c.model = String(b.model).slice(0, 40);
  if (b.app_version) c.app_version = String(b.app_version).slice(0, 40);
  if (HEX.test(b.apns_token || '')) c.apns_token = b.apns_token.toLowerCase();
  if (b.apns_env === 'sandbox' || b.apns_env === 'production') c.apns_env = b.apns_env;
  if (HEX.test(b.la_start_token || '')) c.la_start_token = b.la_start_token.toLowerCase();
  if (HEX.test(b.la_task_token || '')) c.la_task_token = b.la_task_token.toLowerCase();
  if (typeof b.live_activities === 'boolean') c.la_enabled = b.live_activities ? 1 : 0;
  const keys = Object.keys(c);
  await env.DB.prepare(`UPDATE native_devices SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ?`).bind(...keys.map((k) => c[k]), device.id).run();
  // a device token belongs to one installation only: drop stale duplicates (app reinstalled)
  if (c.apns_token) await env.DB.prepare('UPDATE native_devices SET apns_token = NULL WHERE apns_token = ? AND id != ?').bind(c.apns_token, device.id).run();
  return { ok: true, push: apnsConfigured(env) };
}

async function activityToken(env, device, { session_id, push_token, ended }) {
  if (typeof session_id !== 'string' || !session_id) throw new T.InputError('session_id fehlt');
  if (ended) {
    // swiped away: keep the row without a token so this session does not push-start it again
    await env.DB.prepare("UPDATE live_activities SET push_token = '' WHERE device_id = ? AND session_id = ?").bind(device.id, session_id).run();
    return { ok: true };
  }
  if (!HEX.test(push_token || '')) throw new T.InputError('push_token fehlt');
  await env.DB.prepare(`INSERT INTO live_activities (device_id, session_id, push_token, started_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(device_id, session_id) DO UPDATE SET push_token = excluded.push_token`).bind(device.id, session_id, push_token.toLowerCase(), nowIso()).run();
  // the activity may have missed changes while its token was unknown (or the session is already over)
  if (session_id.startsWith('task:')) {
    const pin = (await getPins(env)).find((p) => 'task:' + p.id === session_id);
    await liveTaskSync(env, { only: pin?.task_id || 'none' });
  }
  else await liveActivitySync(env, JSON.parse((await T.getSetting(env, 'focus')) || 'null'));
  return { ok: true };
}

async function removeDevice(env, id) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM live_activities WHERE device_id = ?').bind(id),
    env.DB.prepare('DELETE FROM native_devices WHERE id = ?').bind(id),
  ]);
}

// ---------------------------------------------------------------- app icon badge
/** Number on the app icon: open tasks for today, overdue included (same rule as „Heute“). */
export async function badgeCount(env) {
  const today = localNow(env.TIMEZONE).date;
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM tasks WHERE completed_at IS NULL AND parent_id IS NULL AND someday = 0 AND (due_date <= ? OR deadline <= ?)').bind(today, today).first();
  return r.n;
}

/** Keeps the badge right: a silent badge-only push whenever the count changed (after edits, from the cron, at midnight). */
export async function badgeSync(env) {
  if (!apnsConfigured(env)) return;
  const n = await badgeCount(env);
  const last = await T.getSetting(env, 'badge_last');
  if (last != null && Number(last) === n) return;
  await T.setSetting(env, 'badge_last', String(n));
  const { results } = await env.DB.prepare('SELECT apns_token, apns_env FROM native_devices WHERE apns_token IS NOT NULL').all();
  await Promise.all(results.map((d) => apnsSend(env, d.apns_token, { type: 'alert', topic: BUNDLE(env), priority: 5, collapseId: 'badge', sandbox: d.apns_env === 'sandbox', payload: { aps: { badge: n } } }).catch(() => null)));
}

// ---------------------------------------------------------------- alerts
/** Sends a notification to every device with the app. Returns {devices, ok, gone, retryable, errors[]}. */
export async function nativeAlert(env, { title, body, tag, path = '/', badge, priority = 0, taskId, habitId, category }) {
  const out = { devices: 0, ok: 0, gone: 0, retryable: 0, errors: [] };
  if (!apnsConfigured(env)) return out;
  const { results } = await env.DB.prepare('SELECT id, name, apns_token, apns_env FROM native_devices WHERE apns_token IS NOT NULL').all();
  out.devices = results.length;
  if (!results.length) return out;
  const aps = { alert: { title, body }, sound: 'default', 'interruption-level': priority >= 1 ? 'time-sensitive' : 'active' };
  if (Number.isFinite(badge)) { aps.badge = badge; await T.setSetting(env, 'badge_last', String(badge)); }
  if (taskId || category) aps.category = category || 'TASK'; // buttons, see AppDelegate.swift
  if (tag) aps['thread-id'] = String(tag).split('-')[0];
  const payload = { aps, path, ...(taskId ? { task_id: taskId } : {}), ...(habitId ? { habit_id: habitId } : {}) };
  const now = nowIso();
  const stmts = [];
  await Promise.all(results.map(async (d) => {
    const r = await apnsSend(env, d.apns_token, { type: 'alert', topic: BUNDLE(env), payload, collapseId: tag, sandbox: d.apns_env === 'sandbox' });
    if (r.ok) {
      out.ok++;
      stmts.push(env.DB.prepare('UPDATE native_devices SET last_ok = ?, last_error = NULL WHERE id = ?').bind(now, d.id));
    } else {
      if (r.gone) out.gone++;
      if (r.retryable) out.retryable++;
      const msg = `HTTP ${r.status} ${r.reason || ''}`.trim().slice(0, 200);
      out.errors.push(`${d.name || 'iPhone'} (App): ${msg}`);
      stmts.push(r.gone
        ? env.DB.prepare('UPDATE native_devices SET apns_token = NULL, last_error = ? WHERE id = ?').bind(`${now} ${msg}`, d.id)
        : env.DB.prepare('UPDATE native_devices SET last_error = ? WHERE id = ?').bind(`${now} ${msg}`, d.id));
    }
  }));
  if (stmts.length) await env.DB.batch(stmts);
  return out;
}

/** Silent push: the app refreshes its widgets, with `extra` { health: 1 } it also reads Apple Health. Best effort, never fails; iOS allows only a few per hour. */
export async function nativeRefreshWidgets(env, extra = {}) {
  if (!apnsConfigured(env)) return;
  try {
    const { results } = await env.DB.prepare('SELECT apns_token, apns_env FROM native_devices WHERE apns_token IS NOT NULL').all();
    await Promise.all(results.map((d) => apnsSend(env, d.apns_token, { type: 'background', topic: BUNDLE(env), payload: { aps: { 'content-available': 1 }, ...extra }, sandbox: d.apns_env === 'sandbox' })));
  } catch (e) { console.error('widgets', e); }
}

// ---------------------------------------------------------------- Live Activity (focus timer)
const secsLeft = (st, now) => (st.status === 'running' && st.ends_at ? Math.max(0, Math.ceil((st.ends_at - now) / 1000)) : st.remaining);

/** ContentState of the iOS Live Activity – keys must match FocusAttributes.ContentState (ios/Shared/Focus.swift). */
export function laContent(st, title, every, now = Date.now()) {
  return {
    phase: st.phase, status: st.status,
    endsAt: st.status === 'running' && st.ends_at ? st.ends_at / 1000 : 0,
    remaining: secsLeft(st, now), duration: st.duration || 0,
    task: title || '', round: st.round || 1, every: every || 4,
  };
}

/**
 * Brings the Live Activities on all iPhones in line with the focus state `st` (null = stopped):
 * starts one by push where none exists yet, updates running ones, ends finished ones.
 */
export async function liveActivitySync(env, st) {
  if (!apnsConfigured(env)) return;
  const [{ results: devices }, { results: acts }] = await env.DB.batch([
    env.DB.prepare('SELECT id, la_start_token, la_enabled, apns_env FROM native_devices'),
    env.DB.prepare("SELECT * FROM live_activities WHERE session_id NOT LIKE 'task:%'"),
  ]);
  if (!devices.length) return;
  const byId = new Map(devices.map((d) => [d.id, d]));
  const settings = await T.getUserSettings(env);
  const title = st?.task_id ? (await env.DB.prepare('SELECT title FROM tasks WHERE id = ?').bind(st.task_id).first())?.title || ''
    : st?.habit_id ? (await env.DB.prepare('SELECT name FROM habit_items WHERE id = ?').bind(st.habit_id).first())?.name || '' : '';
  const now = Date.now();
  const ts = Math.floor(now / 1000);
  const content = st ? laContent(st, title, settings.long_every, now) : null;
  const topic = BUNDLE(env) + '.push-type.liveactivity';
  const stmts = [];
  const jobs = [];

  for (const a of acts) {
    const d = byId.get(a.device_id);
    if (!d) { stmts.push(env.DB.prepare('DELETE FROM live_activities WHERE device_id = ? AND session_id = ?').bind(a.device_id, a.session_id)); continue; }
    const sandbox = d.apns_env === 'sandbox';
    if (!st || a.session_id !== st.id) {
      if (a.push_token) {
        const last = content && a.session_id === st?.id ? content : { phase: 'focus', status: 'ready', endsAt: 0, remaining: 0, duration: 1, task: '', round: 1, every: settings.long_every };
        jobs.push(apnsSend(env, a.push_token, { type: 'liveactivity', topic, sandbox, payload: { aps: { timestamp: ts, event: 'end', 'content-state': last, 'dismissal-date': ts } } }));
      }
      stmts.push(env.DB.prepare('DELETE FROM live_activities WHERE device_id = ? AND session_id = ?').bind(a.device_id, a.session_id));
    } else if (a.push_token) {
      const aps = { timestamp: ts, event: 'update', 'content-state': content, 'relevance-score': FOCUS_RANK };
      if (content.status === 'running') aps['stale-date'] = Math.ceil(content.endsAt) + 120;
      jobs.push(apnsSend(env, a.push_token, { type: 'liveactivity', topic, sandbox, payload: { aps } }).then((r) => {
        if (r.gone) return env.DB.prepare('DELETE FROM live_activities WHERE device_id = ? AND session_id = ?').bind(a.device_id, a.session_id).run();
      }));
    }
  }

  if (st) {
    const has = new Set(acts.filter((a) => a.session_id === st.id).map((a) => a.device_id));
    for (const d of devices) {
      if (!d.la_start_token || !d.la_enabled || has.has(d.id)) continue;
      const mins = Math.round((st.duration || 0) / 60);
      const aps = {
        timestamp: ts, event: 'start',
        'attributes-type': 'FocusAttributes', attributes: { sessionId: st.id },
        'content-state': content, 'relevance-score': FOCUS_RANK,
        alert: { title: st.phase === 'focus' ? '🍅 Fokus läuft' : '☕️ Pause läuft', body: title || `${mins} Minuten` },
      };
      if (content.status === 'running') aps['stale-date'] = Math.ceil(content.endsAt) + 120;
      stmts.push(env.DB.prepare('INSERT OR IGNORE INTO live_activities (device_id, session_id, push_token, started_at) VALUES (?, ?, NULL, ?)').bind(d.id, st.id, nowIso()));
      jobs.push(apnsSend(env, d.la_start_token, { type: 'liveactivity', topic, sandbox: d.apns_env === 'sandbox', payload: { aps } }).then((r) => {
        if (r.gone) return env.DB.prepare('UPDATE native_devices SET la_start_token = NULL WHERE id = ?').bind(d.id).run();
      }));
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  await Promise.all(jobs.map((j) => j.catch((e) => console.error('live activity', e))));
}

// ---------------------------------------------------------------- widget data & snooze
const daysTo = (d, today) => Math.round((Date.parse(d) - Date.parse(today)) / 86400e3);
/** Deadline wording: `dl` for a list row, `dl_long` where there is room, `dl_short` next to the 🎯 icon in the Dynamic Island. */
function dlLabel(d, today) {
  if (!d) return {};
  const n = daysTo(d, today);
  if (n < 0) return { dl: 'überfällig', dl_long: 'überfällig', dl_short: 'überfällig', dl_urgent: true };
  if (n === 0) return { dl: 'Deadline heute', dl_long: 'Deadline heute', dl_short: 'heute', dl_urgent: true };
  if (n === 1) return { dl: 'morgen', dl_long: 'Deadline morgen', dl_short: 'morgen', dl_urgent: false };
  return { dl: `${n} Tage`, dl_long: `noch ${n} Tage`, dl_short: `${n} Tage`, dl_urgent: false };
}
const durLabel = (m) => (!m ? '' : m < 60 ? `${m} Min.` : `${Math.floor(m / 60)} Std.${m % 60 ? ` ${m % 60} Min.` : ''}`);

/** List name without the emoji in front of it (the widgets have their own icons and little room). */
const plainName = (n) => String(n || '').replace(/^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[\u200d\ufe0f\s])+/u, '') || n || '';

/** Black text on this calendar colour? (same rule as evColor() in the web app) */
function darkInk(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2;
}

/** One calendar event as the widgets show it on `day`; null when it is not on that day. */
export function widgetEvent(e, day, tz) {
  const color = /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : '#039be5';
  const base = { id: e.id, title: e.title, color, dark_ink: darkInk(color), location: e.location || null };
  if (e.allDay) return e.start <= day && e.end > day ? { ...base, all_day: true, start: null, end: null } : null;
  const a = localNow(tz, new Date(e.start)), b = localNow(tz, new Date(e.end));
  if (a.date > day || b.date < day || (b.date === day && b.time === '00:00' && a.date < day)) return null;
  const start = a.date < day ? '00:00' : a.time, end = b.date > day ? '24:00' : b.time;
  const all_day = start === '00:00' && end === '24:00'; // 00:00–24:00 counts as all-day, as in the web app
  return { ...base, all_day, start: all_day ? null : start, end: all_day ? null : end };
}

/** Today's events for the widgets. Kept for 5 minutes: each widget asks on its own and iOS allows few refreshes. */
async function widgetEvents(env, today) {
  const old = JSON.parse((await T.getSetting(env, 'widget_events')) || 'null');
  const mine = old?.day === today ? old.events : null;
  if (mine && Date.now() - old.at < 300e3) return mine;
  try {
    const list = await Promise.race([
      listEvents(env, zonedToUtc(today, '00:00', env.TIMEZONE).toISOString(), zonedToUtc(addDays(today, 1), '00:00', env.TIMEZONE).toISOString()),
      new Promise((_, no) => setTimeout(() => no(new Error('Google antwortet nicht')), 6000)), // tasks must not wait for a slow calendar
    ]);
    const events = list.map((e) => widgetEvent(e, today, env.TIMEZONE)).filter(Boolean).slice(0, 40);
    await T.setSetting(env, 'widget_events', JSON.stringify({ day: today, at: Date.now(), events }));
    return events;
  } catch {
    return mine || []; // Google not connected or unreachable
  }
}

const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const GRID_MIN = 45; // lowest block in minutes, so that the title still fits
/** Places in the hour grid of the widget „Heute“: `g` = [top, bottom, column, columns] in minutes of the day. What overlaps stands side by side. */
export function placeGrid(items) {
  const list = items.map((x) => { const top = Math.min(mins(x.from), 1440 - GRID_MIN); return { x, top, bottom: Math.min(1440, Math.max(x.to ? mins(x.to) : 0, top + GRID_MIN)) }; })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  let group = [], ends = [];
  const close = () => { for (const p of group) p.x.item.g = [p.top, p.bottom, p.col, ends.length]; group = []; ends = []; };
  for (const p of list) {
    if (group.length && p.top >= Math.max(...ends)) close();
    p.col = ends.findIndex((e) => e <= p.top);
    if (p.col < 0) p.col = ends.length;
    ends[p.col] = p.bottom;
    group.push(p);
  }
  close();
}

export async function widgetData(env) {
  const today = localNow(env.TIMEZONE).date;
  const startOfToday = zonedToUtc(today, '00:00', env.TIMEZONE).toISOString();
  const [events, projects, tasks, settings, focusRaw, done, focusToday, habits] = await Promise.all([
    widgetEvents(env, today), T.listProjects(env),
    T.listOpenTasks(env), T.getUserSettings(env), T.getSetting(env, 'focus'), T.completionsSince(env, startOfToday),
    env.DB.prepare('SELECT COUNT(CASE WHEN completed = 1 THEN 1 END) AS rounds, COALESCE(SUM(seconds), 0) AS seconds FROM focus_log WHERE ended_at >= ?')
      .bind(startOfToday).first(),
    listHabits(env, today).catch((e) => { console.error('widget habits', e); return []; }),
  ]);
  const isToday = (t) => !t.parent_id && !t.someday && ((t.due_date && t.due_date <= today) || (t.deadline && t.deadline <= today));
  const isEve = (t) => t.evening && t.due_date === today;
  const sort = (a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999') || (a.due_time || '99').localeCompare(b.due_time || '99') || a.priority - b.priority || a.sort - b.sort;
  const tops = topTasks(tasks, today);
  const topIds = new Set(tops.map((t) => t.id));
  const list = tasks.filter((t) => isToday(t) && !topIds.has(t.id));
  const urgent = (t) => (t.deadline && t.deadline <= today ? 0 : 1); // due deadlines come right after the Daily Missions
  const ordered = [...tops, ...list.filter((t) => !isEve(t)).sort((a, b) => urgent(a) - urgent(b) || sort(a, b)), ...list.filter(isEve).sort(sort)];
  const listName = new Map(projects.filter((p) => p.id !== 'inbox').map((p) => [p.id, plainName(p.name)]));
  const st = focusRaw ? JSON.parse(focusRaw) : null;
  let focus = null;
  if (st) {
    const t = st.task_id ? tasks.find((x) => x.id === st.task_id) : null;
    focus = { id: st.id, phase: st.phase, status: st.status, ends_at: st.ends_at || null, remaining: secsLeft(st, Date.now()), duration: st.duration, round: st.round, habit_id: st.habit_id || null, task_title: t?.title || habits.find((h) => h.id === st.habit_id)?.name || null };
  }
  const rows = ordered.slice(0, 30).map((t) => ({
    id: t.id, title: t.title, time: t.due_time || null, end: endTime(t), priority: t.priority, evening: !!isEve(t),
    overdue: !!(t.due_date && t.due_date < today), deadline: !!(t.deadline && t.deadline <= today), top: topIds.has(t.id),
    moved: movedMark(t), dur: durLabel(t.duration_min) || null, list: listName.get(t.project_id) || null,
    ...(t.deadline && daysTo(t.deadline, today) <= 7 ? dlLabel(t.deadline, today) : {}),
  }));
  // only what has its time today; the time of an overdue task belongs to another day
  const timed = rows.filter((r, i) => r.time && ordered[i].due_date === today);
  placeGrid([...events.filter((e) => !e.all_day).map((e) => ({ item: e, from: e.start, to: e.end })), ...timed.map((r) => ({ item: r, from: r.time, to: r.end }))]);
  return {
    today, open: ordered.length, done, every: settings.long_every, focus,
    focus_min: settings.focus_min, focus_today: { seconds: focusToday?.seconds || 0, rounds: focusToday?.rounds || 0 },
    events, top_name: TOP_NAME, // read by app builds before 119
    // habits_next: the first minutes of tomorrow, until iOS lets the widget load again
    habits: widgetHabits(habits, today, env.TIMEZONE), habits_next: widgetHabits(habits, addDays(today, 1), env.TIMEZONE), habit_chart: widgetChart(habits, today),
    tasks: rows,
  };
}

async function snooze(env, { task_id, until }) {
  const task = await T.getTask(env, task_id);
  if (!task) throw new T.InputError('Aufgabe nicht gefunden');
  if (until === 'tomorrow') {
    return T.updateTask(env, task_id, { due_date: addDays(localNow(env.TIMEZONE).date, 1), evening: false });
  }
  // in one hour, rounded up to 5 minutes
  const at = new Date(Math.ceil((Date.now() + 3600e3) / 300e3) * 300e3);
  const { date, time } = localNow(env.TIMEZONE, at);
  return T.updateTask(env, task_id, { due_date: date, due_time: time });
}

// ---------------------------------------------------------------- UDID of an iPhone (for developer.apple.com → Devices)
// iOS "Profile Service": Safari loads the profile, Settings asks once, the device POSTs its UDID here
// (signed plist), we answer 301 → Safari shows it. Nothing is installed or stored.
const xml = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

async function udid(request, url) {
  const base = url.origin + '/auth/native/udid';
  if (request.method === 'POST' && url.pathname === '/auth/native/udid') {
    const text = new TextDecoder('latin1').decode(await request.arrayBuffer());
    const pick = (k) => (text.match(new RegExp(`<key>${k}</key>\\s*<string>([^<]{1,80})</string>`)) || [])[1] || '';
    const q = new URLSearchParams({ udid: pick('UDID'), product: pick('PRODUCT'), version: pick('VERSION') });
    return new Response(null, { status: 301, headers: { Location: `${base}/result?${q}`, 'Cache-Control': 'no-store' } });
  }
  if (url.pathname === '/auth/native/udid/result') {
    const id = url.searchParams.get('udid') || '';
    const ok = /^[0-9A-Fa-f-]{24,40}$/.test(id);
    const product = (url.searchParams.get('product') || '').replace(/[^\w,]/g, '');
    const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Geräte-ID</title><style>
:root{color-scheme:light dark;--bg:#f2f2f7;--card:#fff;--tx:#111;--mut:#6b7280;--blue:#2f63e0}
@media (prefers-color-scheme:dark){:root{--bg:#000;--card:#1c1c1e;--tx:#f5f5f7;--mut:#9ca3af;--blue:#5b8cff}}
body{margin:0;background:var(--bg);color:var(--tx);font:17px/1.45 -apple-system,system-ui,sans-serif;padding:24px 16px}
.c{max-width:480px;margin:0 auto;background:var(--card);border-radius:18px;padding:22px}
h1{font-size:22px;margin:0 0 6px}p{color:var(--mut);margin:0 0 16px}
code{display:block;font:600 19px/1.4 ui-monospace,Menlo,monospace;word-break:break-all;background:var(--bg);border-radius:12px;padding:14px;margin:0 0 14px;user-select:all;-webkit-user-select:all}
button,a.b{display:block;width:100%;box-sizing:border-box;text-align:center;border:0;border-radius:12px;padding:15px;font:600 17px -apple-system,system-ui,sans-serif;background:var(--blue);color:#fff;text-decoration:none;margin-bottom:10px}
a.b.s{background:var(--bg);color:var(--blue)}</style></head><body><div class="c">
${ok ? `<h1>Deine Geräte-ID (UDID)</h1><p>${product ? xml(product) + ' · ' : ''}bei Apple unter Devices eintragen.</p>
<code id="u">${xml(id)}</code><button id="cp">Kopieren</button>
<a class="b s" href="https://developer.apple.com/account/resources/devices/add">Bei Apple eintragen</a>
<p>Das Profil wurde nicht installiert – du musst nichts löschen.</p>` : `<h1>Keine Geräte-ID erhalten</h1><p>Bitte nochmal versuchen: Profil laden → Einstellungen → „Profil geladen“ → Installieren.</p><a class="b" href="${base}">Nochmal</a>`}
</div><script>document.getElementById('cp')?.addEventListener('click',async(e)=>{try{await navigator.clipboard.writeText(document.getElementById('u').textContent);e.target.textContent='Kopiert ✓'}catch{getSelection().selectAllChildren(document.getElementById('u'))}})</script></body></html>`;
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  if (request.method === 'GET' && url.pathname === '/auth/native/udid') {
    const profile = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><dict>
<key>URL</key><string>${xml(base)}</string>
<key>DeviceAttributes</key><array><string>UDID</string><string>PRODUCT</string><string>VERSION</string></array>
</dict>
<key>PayloadOrganization</key><string>NTD's</string>
<key>PayloadDisplayName</key><string>NTD's – Geräte-ID anzeigen</string>
<key>PayloadDescription</key><string>Liest einmalig die Geräte-ID (UDID) aus und zeigt sie dir an. Es wird nichts installiert.</string>
<key>PayloadIdentifier</key><string>de.callmeniclas.ntd.udid</string>
<key>PayloadUUID</key><string>${crypto.randomUUID().toUpperCase()}</string>
<key>PayloadType</key><string>Profile Service</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>`;
    return new Response(profile, { headers: { 'Content-Type': 'application/x-apple-aspen-config', 'Content-Disposition': 'attachment; filename="NTD-Geraete-ID.mobileconfig"', 'Cache-Control': 'no-store' } });
  }
  return new Response('Not found', { status: 404 });
}

// ---------------------------------------------------------------- tasks pinned to the lock screen (Live Activity "TaskAttributes")
// Setting live_task = [{ id (pin session), task_id, started_at, day, rank }], one Live Activity per pin. Rows in live_activities use
// session_id "task:<id>". rank = relevance: iOS lists the newest pin first and shows it in the Dynamic Island (the focus timer beats them all).
// iOS ends a Live Activity after 8 hours – the cron starts a fresh one (not at night) while the task stays pinned.
const LIVE_MAX_MS = (7 * 60 + 45) * 60e3;
export const MAX_PINS = 4;
const FOCUS_RANK = 1000;

export async function getPins(env) {
  const raw = JSON.parse((await T.getSetting(env, 'live_task')) || '[]');
  return (Array.isArray(raw) ? raw : [raw]).filter(Boolean); // until 12/2026 a single object
}
const savePins = (env, pins) => (pins.length ? T.setSetting(env, 'live_task', JSON.stringify(pins)) : env.DB.prepare("DELETE FROM settings WHERE key = 'live_task'").run());

/** Pins a task next to the ones already there, or releases it (on = false). Without a task: releases all. */
export async function setLiveTask(env, taskId, on = true) {
  let pins = await getPins(env);
  if (!taskId) pins = [];
  else if (!on) pins = pins.filter((p) => p.task_id !== taskId);
  else if (!pins.some((p) => p.task_id === taskId)) {
    const t = await T.getTask(env, taskId);
    if (!t || t.completed_at) throw new T.InputError('Aufgabe nicht gefunden');
    if (pins.length >= MAX_PINS) throw new T.InputError(`Höchstens ${MAX_PINS} Aufgaben gleichzeitig auf dem Sperrbildschirm`);
    pins.push({ id: T.uid(), task_id: taskId, started_at: Date.now(), day: localNow(env.TIMEZONE).date, rank: Math.max(0, ...pins.map((p) => p.rank || 0)) + 1 });
  }
  await savePins(env, pins);
  await liveTaskSync(env, { only: taskId || 'none' });
  return liveView(await getPins(env));
}
/** `live` = the newest pin, for app versions that know only one. */
export const liveView = (pins) => ({ live: pins.at(-1) || null, lives: pins });

/** After a task changed: refresh the lock-screen activity if it shows this task; `done` = just ticked (a repeating task stays open, but its pin ends too). */
export async function touchLiveTask(env, taskId, { done = false } = {}) {
  if ((await getPins(env)).some((p) => p.task_id === taskId)) await liveTaskSync(env, { only: taskId, done: done ? taskId : null }).catch((e) => console.error('live task', e));
}

/** Cron: task done elsewhere (e.g. Claude) → end; after ~8 h → start a fresh activity (07:00–23:00 only); new day → "noch 4 Tage". */
export async function liveTaskCron(env) {
  const pins = await getPins(env);
  if (!pins.length) return;
  const { date: day, time } = localNow(env.TIMEZONE);
  const hour = +time.slice(0, 2), awake = hour >= 7 && hour < 23;
  const { results } = await env.DB.prepare(`SELECT id FROM tasks WHERE completed_at IS NULL AND id IN (${pins.map(() => '?').join(',')})`).bind(...pins.map((p) => p.task_id)).all();
  const open = new Set(results.map((r) => r.id));
  const old = (p) => awake && Date.now() - p.started_at > LIVE_MAX_MS;
  if (pins.every((p) => open.has(p.task_id) && !old(p) && p.day === day)) return;
  const newDay = pins.some((p) => p.day !== day);
  await savePins(env, pins.map((p) => (old(p) ? { ...p, id: T.uid(), started_at: Date.now(), day } : { ...p, day })));
  await liveTaskSync(env, { only: newDay ? null : 'none' });
}

/** ContentState of the pinned task – keys must match TaskAttributes.ContentState (ios/Shared/LiveTask.swift); `sub` is for app versions before the new look. */
async function taskContent(env, task) {
  const today = localNow(env.TIMEZONE).date;
  const p = task.project_id && task.project_id !== 'inbox' ? await env.DB.prepare('SELECT name FROM projects WHERE id = ?').bind(task.project_id).first() : null;
  const short = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
  const when = task.due_date ? (task.due_date < today ? 'überfällig' : task.due_date === today ? 'heute' : short(task.due_date)) : '';
  const sub = [p?.name, [when, task.due_time].filter(Boolean).join(' '), task.deadline ? '🎯 ' + short(task.deadline) : ''].filter(Boolean).join(' · ');
  const l = dlLabel(task.deadline, today), dur = endTime(task) ? '' : durLabel(task.duration_min);
  const day = !task.due_date || task.due_date === today ? '' : daysTo(task.due_date, today) === 1 ? 'morgen' : when;
  const at = [day, timeSpan(task)].filter(Boolean).join(' ');
  // the one thing next to the camera: a deadline that is due, else the time, else the deadline, else the duration
  const useDl = !!l.dl && (l.dl_urgent || !task.due_time);
  return {
    title: task.title, sub, priority: task.priority, done: false,
    dl: l.dl_long || '', urgent: !!l.dl_urgent, meta: [at, dur, plainName(p?.name)].filter(Boolean).join(' · '),
    badge: useDl ? l.dl_short : day || task.due_time || dur, badgeDl: useDl,
  };
}

/**
 * Brings the Live Activities of the pinned tasks in line: starts missing ones, ends those whose pin is gone or whose task is done.
 * Running ones get an update if `only` is null or their task id (iOS limits how often an activity may be updated).
 */
export async function liveTaskSync(env, { only = null, done = null } = {}) {
  const pins = await getPins(env);
  const list = await Promise.all(pins.map(async (pin) => ({ pin, sid: 'task:' + pin.id, task: await T.getTask(env, pin.task_id) })));
  const isOver = (x) => !x.task || !!x.task.completed_at || x.task.id === done;
  const keep = list.filter((x) => !isOver(x));
  if (keep.length !== list.length) await savePins(env, keep.map((x) => x.pin));
  if (!apnsConfigured(env)) return;
  const [{ results: devices }, { results: acts }] = await env.DB.batch([
    env.DB.prepare('SELECT id, la_task_token, la_enabled, apns_env FROM native_devices'),
    env.DB.prepare("SELECT * FROM live_activities WHERE session_id LIKE 'task:%'"),
  ]);
  const ts = Math.floor(Date.now() / 1000);
  const topic = BUNDLE(env) + '.push-type.liveactivity';
  const running = new Map(keep.map((x) => [x.sid, x]));
  const over = new Map(list.filter((x) => x.task && isOver(x)).map((x) => [x.sid, x])); // just done: shows the tick for a moment
  for (const x of keep) x.content = await taskContent(env, x.task);
  for (const x of over.values()) x.content = { ...(await taskContent(env, x.task)), done: true, left: await badgeCount(env) };
  const byId = new Map(devices.map((d) => [d.id, d]));
  const stmts = [];
  const jobs = [];
  const del = (a) => env.DB.prepare('DELETE FROM live_activities WHERE device_id = ? AND session_id = ?').bind(a.device_id, a.session_id);
  for (const a of acts) {
    const d = byId.get(a.device_id);
    if (!d) { stmts.push(del(a)); continue; }
    const send = (aps) => apnsSend(env, a.push_token, { type: 'liveactivity', topic, sandbox: d.apns_env === 'sandbox', payload: { aps: { timestamp: ts, ...aps } } });
    const x = running.get(a.session_id);
    if (!x) {
      const bye = over.get(a.session_id);
      if (a.push_token) jobs.push(send({ event: 'end', 'content-state': bye?.content || { title: '', sub: '', priority: 4, done: true }, 'dismissal-date': bye ? ts + 4 : ts }));
      stmts.push(del(a));
    } else if (a.push_token && (!only || only === x.task.id)) {
      jobs.push(send({ event: 'update', 'content-state': x.content, 'relevance-score': x.pin.rank || 1 }).then((r) => { if (r.gone) return del(a).run(); }));
    }
  }
  const has = new Set(acts.map((a) => a.device_id + '|' + a.session_id));
  for (const { pin, sid, task, content } of keep) {
    for (const d of devices) {
      if (!d.la_task_token || !d.la_enabled || has.has(d.id + '|' + sid)) continue;
      const aps = { timestamp: ts, event: 'start', 'attributes-type': 'TaskAttributes', attributes: { pinId: pin.id, taskId: task.id }, 'content-state': content, 'relevance-score': pin.rank || 1, alert: { title: '📌 Angepinnt', body: task.title } };
      stmts.push(env.DB.prepare('INSERT OR IGNORE INTO live_activities (device_id, session_id, push_token, started_at) VALUES (?, ?, NULL, ?)').bind(d.id, sid, nowIso()));
      jobs.push(apnsSend(env, d.la_task_token, { type: 'liveactivity', topic, sandbox: d.apns_env === 'sandbox', payload: { aps } }).then((r) => {
        if (r.gone) return env.DB.prepare('UPDATE native_devices SET la_task_token = NULL WHERE id = ?').bind(d.id).run();
      }));
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  await Promise.all(jobs.map((j) => j.catch((e) => console.error('live task', e))));
}
