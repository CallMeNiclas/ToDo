// Owner-only session: Google sign-in, then an HMAC-signed cookie.
import { ensureSetting, getSetting } from './tasks.js';
import { googleAuthUrl, exchangeCode, storeTokens, canMoveEvents, CAL_READ, CAL_WRITE } from './google.js';
import { b64url, unb64url } from './push.js';
import { page, esc, randomToken } from './util.js';

const COOKIE = 'todo_session';
const MAX_AGE = 60 * 24 * 3600; // 60 days
const enc = new TextEncoder();

let key = null; // never changes: read once per Worker instance, not with every request
async function hmacKey(env) {
  key ||= await crypto.subtle.importKey('raw', enc.encode(await ensureSetting(env, 'session_secret', () => randomToken(32))), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  return key;
}

async function sign(env, payload) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}

async function verify(env, token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(env), unb64url(sig), enc.encode(body));
  if (!ok) return null;
  const payload = JSON.parse(new TextDecoder().decode(unb64url(body)));
  if (!payload.exp || payload.exp < Date.now()) return null;
  return payload;
}

function getCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

function cookieAttrs(request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `; Path=/; HttpOnly; SameSite=Lax${secure}`;
}

const ownerEmail = (env) => env.OWNER_EMAIL.toLowerCase();
/** Set-Cookie value for a fresh owner session. */
export async function sessionCookie(env, request) {
  const token = await sign(env, { email: ownerEmail(env), exp: Date.now() + MAX_AGE * 1000 });
  return `${COOKIE}=${token}; Max-Age=${MAX_AGE}${cookieAttrs(request)}`;
}
function redirect(to, ...cookies) {
  const headers = new Headers({ Location: to, 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}

/** Returns {email} for a valid owner session, else null. */
export async function getSession(request, env) {
  const s = await verify(env, getCookie(request, COOKIE));
  return s?.email === ownerEmail(env) ? s : null;
}

function safeNext(next) {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

// ---------------------------------------------------------------- extra consent: moving calendar events
// The state lives in KV, not in a cookie: the iPhone app opens Google in Safari, which has other cookies. Only the signed-in owner can create one.
/** Google's page where the owner allows the app to change events. `native`: finish with a page that leads back to the app. */
export async function calendarAccessUrl(env, origin, { native = false } = {}) {
  const state = 'cal_' + randomToken();
  await env.OAUTH_KV.put('state:' + state, JSON.stringify({ native: !!native }), { expirationTtl: 900 });
  return googleAuthUrl(env, origin, state, { consent: true, write: true });
}
async function takeCalendarState(env, state) {
  if (!/^cal_[\w-]{32}$/.test(state || '')) return null;
  const v = await env.OAUTH_KV.get('state:' + state);
  if (v) await env.OAUTH_KV.delete('state:' + state);
  return v ? JSON.parse(v) : null;
}
const calPage = (title, text, native, status) => page(title, `<h1>${title}</h1><p>${text}</p><a class="b primary" href="${native ? 'ntd://today' : '/#/today'}">Zurück zu NTD’s</a>`, { status });
async function calendarCallback(env, origin, url, { native }) {
  if (url.searchParams.get('error') || !url.searchParams.get('code')) return calPage('Nicht erlaubt', 'Es bleibt alles, wie es war. Termine kannst du weiter nur ansehen.', native);
  const { tokens, email, verified } = await exchangeCode(env, origin, url.searchParams.get('code'));
  if (!verified || email !== ownerEmail(env)) return calPage('Falsches Konto', 'Bitte nimm das Google-Konto, mit dem du in NTD’s angemeldet bist.', native, 403);
  const got = String(tokens.scope || '').split(' ');
  if (![CAL_READ, CAL_WRITE].every((s) => got.includes(s))) return calPage('Ein Häkchen fehlt', 'Bitte versuch es noch einmal und lass bei Google alle Häkchen gesetzt. Bis dahin bleibt alles, wie es war.', native); // the old connection stays
  await storeTokens(env, tokens);
  return calPage('Geschafft', 'Du kannst Termine jetzt im Tagesplan verschieben.', native);
}

export async function handleAuth(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;

  if (url.pathname === '/auth/login') {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return new Response('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET fehlen. Siehe SETUP.md.', { status: 500 });
    const state = randomToken(18), next = safeNext(url.searchParams.get('next'));
    const [refresh, write] = await Promise.all([getSetting(env, 'google_refresh_token'), canMoveEvents(env)]);
    return redirect(googleAuthUrl(env, origin, state, { consent: !refresh || url.searchParams.has('reconnect'), write }), `todo_oauth_state=${state}|${encodeURIComponent(next)}; Max-Age=600${cookieAttrs(request)}`);
  }

  if (url.pathname === '/auth/callback') {
    const extra = await takeCalendarState(env, url.searchParams.get('state'));
    if (extra) return calendarCallback(env, origin, url, extra);
    const failed = (title, text, status) => page(title, `<h1>${title}</h1><p>${text}</p><a class="b primary" href="/auth/login">Noch einmal anmelden</a>`, { status });
    const [state, nextEnc] = (getCookie(request, 'todo_oauth_state') || '').split('|');
    if (!state || state !== url.searchParams.get('state')) return failed('Anmeldung abgelaufen', 'Zwischen Start und Rückkehr von Google ist zu viel Zeit vergangen, oder sie lief in einem anderen Browser.', 400);
    if (url.searchParams.get('error')) return failed('Nicht angemeldet', 'Die Anmeldung bei Google wurde abgebrochen.', 400);
    const { tokens, email, verified } = await exchangeCode(env, origin, url.searchParams.get('code'));
    if (!verified || email !== ownerEmail(env)) return failed('Kein Zugriff', `${esc(email)} ist nicht das Konto, dem diese To-Dos gehören.`, 403);
    await storeTokens(env, tokens);
    return redirect(safeNext(decodeURIComponent(nextEnc || '/')), await sessionCookie(env, request), `todo_oauth_state=; Max-Age=0${cookieAttrs(request)}`);
  }

  if (url.pathname === '/auth/logout') return redirect('/', `${COOKIE}=; Max-Age=0${cookieAttrs(request)}`);
  return new Response('Not found', { status: 404 });
}

/** For local development only: `wrangler dev` with DEV_LOGIN=1 lets you sign in without Google. */
export async function devLogin(request, env) {
  if (env.DEV_LOGIN !== '1' || !['localhost', '127.0.0.1'].includes(new URL(request.url).hostname)) return null;
  return redirect('/', await sessionCookie(env, request));
}
