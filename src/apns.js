// Apple Push Notification service (token-based auth, ES256 JWT) on WebCrypto – no dependencies.
// Secrets (Cloudflare → Worker → Settings → Variables and Secrets):
//   APNS_KEY_P8  – content of the .p8 key file (-----BEGIN PRIVATE KEY----- …)
//   APNS_KEY_ID  – 10-character key ID
//   APPLE_TEAM_ID – 10-character team ID
// APNs requires HTTP/2; deployed Workers reach it, local `wrangler dev` does not.
import { b64url } from './push.js';

const enc = new TextEncoder();
let cache = null; // { jwt, iat, kid }

export const apnsConfigured = (env) => !!(env.APNS_KEY_P8 && env.APNS_KEY_ID && env.APPLE_TEAM_ID);

function pemToDer(pem) {
  const b64 = String(pem).replace(/-----[^-]+-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Provider token, reused for 40 minutes (Apple: refresh between 20 and 60 minutes). */
export async function providerToken(env, { fresh = false } = {}) {
  const now = Math.floor(Date.now() / 1000);
  if (!fresh && cache && cache.kid === env.APNS_KEY_ID && now - cache.iat < 40 * 60) return cache.jwt;
  if (!fresh) {
    const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'apns_jwt'").first();
    const stored = row ? JSON.parse(row.value) : null;
    if (stored && stored.kid === env.APNS_KEY_ID && now - stored.iat < 40 * 60) { cache = stored; return stored.jwt; }
  }
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(env.APNS_KEY_P8), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64url(enc.encode(JSON.stringify({ alg: 'ES256', kid: env.APNS_KEY_ID })));
  const claims = b64url(enc.encode(JSON.stringify({ iss: env.APPLE_TEAM_ID, iat: now })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`));
  cache = { jwt: `${head}.${claims}.${b64url(sig)}`, iat: now, kid: env.APNS_KEY_ID };
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('apns_jwt', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(cache)).run();
  return cache.jwt;
}

const GONE = new Set(['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic', 'ExpiredToken']);

/**
 * Sends one push. type: alert | background | liveactivity.
 * Returns {ok, status, reason, gone, retryable}.
 */
export async function apnsSend(env, deviceToken, { type = 'alert', topic, payload, priority = 10, collapseId, sandbox = false, expiration = 0 }) {
  if (!apnsConfigured(env)) return { ok: false, status: 0, reason: 'APNs nicht eingerichtet', gone: false, retryable: false };
  const host = env.APNS_HOST || (sandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com'); // APNS_HOST: local tests only
  const send = async (jwt) => {
    const headers = {
      authorization: `bearer ${jwt}`,
      'apns-topic': topic,
      'apns-push-type': type,
      'apns-priority': String(type === 'background' ? 5 : priority),
      'apns-expiration': String(expiration),
      'content-type': 'application/json',
    };
    if (collapseId) headers['apns-collapse-id'] = String(collapseId).slice(0, 64);
    try {
      const res = await fetch(`${host}/3/device/${deviceToken}`, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
      if (res.status === 200) return { ok: true, status: 200 };
      const data = await res.json().catch(() => ({}));
      return { ok: false, status: res.status, reason: data.reason || res.statusText };
    } catch (e) {
      return { ok: false, status: 0, reason: e.message };
    }
  };
  let r = await send(await providerToken(env));
  if (r.status === 403 && /ProviderToken/.test(r.reason || '')) r = await send(await providerToken(env, { fresh: true }));
  return { ...r, gone: r.status === 410 || GONE.has(r.reason), retryable: r.status === 0 || r.status === 429 || r.status >= 500 };
}

/** Checks that this Worker reaches APNs over HTTP/2 (no key needed): Apple answers 403 MissingProviderToken. */
export async function apnsProbe() {
  try {
    const res = await fetch('https://api.push.apple.com/3/device/0000', { method: 'POST', headers: { 'apns-topic': 'probe' }, body: '{}', signal: AbortSignal.timeout(10000) });
    const text = await res.text();
    let reason = text;
    try { reason = JSON.parse(text).reason || text; } catch { /* plain text */ }
    return { status: res.status, reason, http2_ok: res.status === 403 && /MissingProviderToken/.test(text) };
  } catch (e) {
    return { status: 0, reason: e.message, http2_ok: false };
  }
}

/** With the key configured: sends to a dummy device token. Valid key + team → Apple answers 400 BadDeviceToken; wrong → 403. */
export async function apnsAuthCheck(env, topic) {
  if (!apnsConfigured(env)) return null;
  try {
    const r = await apnsSend(env, '0'.repeat(64), { type: 'alert', topic, payload: { aps: { alert: 'probe' } } });
    return { status: r.status, reason: r.reason, key_ok: r.status === 400 || r.status === 200 };
  } catch (e) {
    return { status: 0, reason: e.message, key_ok: false };
  }
}
