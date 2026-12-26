// Owner-only session: Google sign-in, then an HMAC-signed cookie.
import { ensureSetting } from './tasks.js';
import { googleAuthUrl, exchangeCode, storeTokens, canMoveEvents, CAL_READ, CAL_WRITE } from './google.js';
import { b64url, unb64url } from './push.js';
import { getSetting } from './tasks.js';

const COOKIE = 'todo_session';
const MAX_AGE = 60 * 24 * 3600; // 60 days
const enc = new TextEncoder();

async function hmacKey(env) {
  const secret = await ensureSetting(env, 'session_secret', () => b64url(crypto.getRandomValues(new Uint8Array(32))));
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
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

export function getCookie(request, name) {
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

/** Set-Cookie value for a fresh owner session (used by the native app's sign-in). */
export async function sessionCookie(env, request) {
  const token = await sign(env, { email: env.OWNER_EMAIL.toLowerCase(), exp: Date.now() + MAX_AGE * 1000 });
  return `${COOKIE}=${token}; Max-Age=${MAX_AGE}${cookieAttrs(request)}`;
}

/** Returns {email} for a valid owner session, else null. */
export async function getSession(request, env) {
  const s = await verify(env, getCookie(request, COOKIE));
  if (!s || s.email !== env.OWNER_EMAIL.toLowerCase()) return null;
  return s;
}

function safeNext(next) {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

// ---------------------------------------------------------------- extra consent: moving calendar events
// The state lives in KV, not in a cookie: the iPhone app opens Google in Safari, which has other cookies. Only the signed-in owner can create one.
/** Google's page where the owner allows the app to change events. `native`: finish with a page that leads back to the app. */
export async function calendarAccessUrl(env, origin, { native = false } = {}) {
  const state = 'cal_' + b64url(crypto.getRandomValues(new Uint8Array(24)));
  await env.OAUTH_KV.put('state:' + state, JSON.stringify({ native: !!native }), { expirationTtl: 900 });
  return googleAuthUrl(env, origin, state, { consent: true, write: true });
}
async function takeCalendarState(env, state) {
  if (!/^cal_[\w-]{32}$/.test(state || '')) return null;
  const v = await env.OAUTH_KV.get('state:' + state);
  if (v) await env.OAUTH_KV.delete('state:' + state);
  return v ? JSON.parse(v) : null;
}
const page = (title, text, native, status = 200) => new Response(`<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NTD’s</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.45 -apple-system,system-ui,sans-serif;background:#1c1c1e;color:#f5f5f7}main{max-width:340px;padding:24px;text-align:center}h1{font-size:24px;margin:0 0 8px}p{margin:0 0 22px;color:#a1a1a6}a{display:inline-block;padding:13px 22px;border-radius:14px;background:#3a86ff;color:#fff;font-weight:600;text-decoration:none}</style><main><h1>${title}</h1><p>${text}</p><a href="${native ? 'ntd://today' : '/#/today'}">Zurück zu NTD’s</a></main></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
async function calendarCallback(env, origin, url, { native }) {
  if (url.searchParams.get('error') || !url.searchParams.get('code')) return page('Nicht erlaubt', 'Es bleibt alles, wie es war. Termine kannst du weiter nur ansehen.', native);
  const { tokens, email, verified } = await exchangeCode(env, origin, url.searchParams.get('code'));
  if (!verified || email !== env.OWNER_EMAIL.toLowerCase()) return page('Falsches Konto', 'Bitte nimm das Google-Konto, mit dem du in NTD’s angemeldet bist.', native, 403);
  const got = String(tokens.scope || '').split(' ');
  if (![CAL_READ, CAL_WRITE].every((s) => got.includes(s))) return page('Ein Häkchen fehlt', 'Bitte versuch es noch einmal und lass bei Google alle Häkchen gesetzt. Bis dahin bleibt alles, wie es war.', native); // the old connection stays
  await storeTokens(env, tokens);
  return page('Geschafft', 'Du kannst Termine jetzt im Tagesplan verschieben.', native);
}

export async function handleAuth(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;

  if (url.pathname === '/auth/login') {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      return new Response('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET fehlen. Siehe SETUP.md.', { status: 500 });
    }
    const state = b64url(crypto.getRandomValues(new Uint8Array(18)));
    const next = safeNext(url.searchParams.get('next'));
    const hasRefresh = !!(await getSetting(env, 'google_refresh_token'));
    const headers = new Headers({ Location: googleAuthUrl(env, origin, state, { consent: !hasRefresh || url.searchParams.has('reconnect'), write: await canMoveEvents(env) }) });
    headers.append('Set-Cookie', `todo_oauth_state=${state}|${encodeURIComponent(next)}; Max-Age=600${cookieAttrs(request)}`);
    return new Response(null, { status: 302, headers });
  }

  if (url.pathname === '/auth/callback') {
    const extra = await takeCalendarState(env, url.searchParams.get('state'));
    if (extra) return calendarCallback(env, origin, url, extra);
    const [state, nextEnc] = (getCookie(request, 'todo_oauth_state') || '').split('|');
    if (!state || state !== url.searchParams.get('state')) return new Response('Ungültiger Login-Status. Bitte erneut versuchen.', { status: 400 });
    if (url.searchParams.get('error')) return new Response('Login abgebrochen: ' + url.searchParams.get('error'), { status: 400 });
    const { tokens, email, verified } = await exchangeCode(env, origin, url.searchParams.get('code'));
    if (!verified || email !== env.OWNER_EMAIL.toLowerCase()) {
      return new Response('Kein Zugriff für ' + email, { status: 403 });
    }
    await storeTokens(env, tokens);
    const token = await sign(env, { email, exp: Date.now() + MAX_AGE * 1000 });
    const headers = new Headers({ Location: safeNext(decodeURIComponent(nextEnc || '/')) });
    headers.append('Set-Cookie', `${COOKIE}=${token}; Max-Age=${MAX_AGE}${cookieAttrs(request)}`);
    headers.append('Set-Cookie', `todo_oauth_state=; Max-Age=0${cookieAttrs(request)}`);
    return new Response(null, { status: 302, headers });
  }

  if (url.pathname === '/auth/logout') {
    const headers = new Headers({ Location: '/' });
    headers.append('Set-Cookie', `${COOKIE}=; Max-Age=0${cookieAttrs(request)}`);
    return new Response(null, { status: 302, headers });
  }

  return new Response('Not found', { status: 404 });
}

/** For local development only: `wrangler dev` with DEV_LOGIN=1 lets you sign in without Google. */
export async function devLogin(request, env) {
  if (env.DEV_LOGIN !== '1' || !['localhost', '127.0.0.1'].includes(new URL(request.url).hostname)) return null;
  const token = await sign(env, { email: env.OWNER_EMAIL.toLowerCase(), exp: Date.now() + MAX_AGE * 1000 });
  const headers = new Headers({ Location: '/' });
  headers.append('Set-Cookie', `${COOKIE}=${token}; Max-Age=${MAX_AGE}${cookieAttrs(request)}`);
  return new Response(null, { status: 302, headers });
}
