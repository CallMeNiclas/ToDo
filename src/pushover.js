// Pushover (https://pushover.net/api): native push via the Pushover app on iPhone/iPad.
// The user enters their user key and an application token in the settings; both live in D1 (setting
// "pushover"), never in the bootstrap response. Self-contained (no import from tasks.js) so tasks.js
// can call cancelEmergency without a circular import.

const KEY_RE = /^[A-Za-z0-9]{30}$/;
const EMERGENCY = { retry: 120, expire: 3600 }; // repeat every 2 min for at most 1 h until acknowledged

const base = (env) => (env.PUSHOVER_API || 'https://api.pushover.net').replace(/\/$/, '');

export async function getPushover(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'pushover'").first();
  if (!row) return null;
  try { return JSON.parse(row.value); } catch { return null; }
}
async function savePushover(env, cfg) {
  if (!cfg) return env.DB.prepare("DELETE FROM settings WHERE key = 'pushover'").run();
  return env.DB.prepare("INSERT INTO settings (key, value) VALUES ('pushover', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(cfg)).run();
}

/** Public status for the settings page (no secrets). */
export async function pushoverStatus(env) {
  const c = await getPushover(env);
  if (!c) return { connected: false };
  return {
    connected: true, user: c.user.slice(0, 4) + '…' + c.user.slice(-3), devices: c.devices || [],
    connected_at: c.connected_at, last_ok: c.last_ok || null, last_error: c.last_error || null, fail_count: c.fail_count || 0,
  };
}

async function post(env, path, fields) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== '') body.set(k, String(v));
  let res, data = {};
  try {
    res = await fetch(base(env) + path, { method: 'POST', body, signal: AbortSignal.timeout(10000) });
    data = await res.json().catch(() => ({}));
  } catch (e) {
    return { ok: false, status: 0, retryable: true, error: e.message, data };
  }
  const ok = res.ok && data.status === 1;
  return {
    ok, status: res.status, data,
    retryable: !ok && (res.status === 429 || res.status >= 500),
    error: ok ? null : (data.errors || []).join(', ') || `HTTP ${res.status}`,
  };
}

/** Validates the keys with Pushover, stores them. Returns the status. */
export async function connectPushover(env, { user, token }) {
  user = String(user || '').trim();
  token = String(token || '').trim();
  if (!KEY_RE.test(user)) throw new PushoverError('Der User Key hat 30 Zeichen (Buchstaben/Ziffern) – bitte prüfen.');
  if (!KEY_RE.test(token)) throw new PushoverError('Der API Token hat 30 Zeichen (Buchstaben/Ziffern) – bitte prüfen.');
  const r = await post(env, '/1/users/validate.json', { token, user });
  if (!r.ok) throw new PushoverError(r.status === 0 ? 'Pushover nicht erreichbar, bitte später erneut versuchen.' : 'Pushover meldet: ' + r.error);
  await savePushover(env, { user, token, devices: r.data.devices || [], connected_at: new Date().toISOString(), fail_count: 0 });
  return pushoverStatus(env);
}
export async function disconnectPushover(env) {
  await savePushover(env, null);
  return { connected: false };
}
export class PushoverError extends Error {}

/**
 * Sends one message. priority: -1..2. Returns {sent: bool, ok, retryable, error}.
 * sent=false means Pushover is not connected (nothing attempted).
 */
export async function sendPushover(env, { title, message, url, urlTitle, priority = 0, taskId }) {
  const c = await getPushover(env);
  if (!c) return { sent: false };
  const fields = {
    token: c.token, user: c.user,
    title: String(title || "NTD's").slice(0, 250),
    message: String(message || 'Erinnerung').slice(0, 1024),
    url: url ? String(url).slice(0, 512) : undefined,
    url_title: url ? String(urlTitle || "In NTD's öffnen").slice(0, 100) : undefined,
    priority,
    timestamp: Math.floor(Date.now() / 1000),
  };
  if (priority === 2) Object.assign(fields, EMERGENCY);
  const r = await post(env, '/1/messages.json', fields);
  const now = new Date().toISOString();
  if (r.ok) {
    Object.assign(c, { last_ok: now, last_error: null, fail_count: 0 });
    if (priority === 2 && r.data.receipt && taskId) {
      await env.DB.prepare('INSERT OR REPLACE INTO pushover_receipts (receipt, task_id, expires_at) VALUES (?, ?, ?)')
        .bind(r.data.receipt, taskId, new Date(Date.now() + EMERGENCY.expire * 1000).toISOString()).run();
    }
  } else {
    Object.assign(c, { last_error: `${now} ${r.error}`.slice(0, 300), fail_count: (c.fail_count || 0) + 1 });
  }
  await savePushover(env, c);
  return { sent: true, ok: r.ok, retryable: r.retryable, error: r.error, status: r.status };
}

/** Stops repeating emergency messages for a task (called when it is completed or deleted). */
export async function cancelEmergency(env, taskId) {
  const { results } = await env.DB.prepare('SELECT receipt FROM pushover_receipts WHERE task_id = ? AND expires_at > ?')
    .bind(taskId, new Date().toISOString()).all();
  if (!results.length) return;
  const c = await getPushover(env);
  if (c) await Promise.all(results.map((r) => post(env, `/1/receipts/${encodeURIComponent(r.receipt)}/cancel.json`, { token: c.token })));
  await env.DB.prepare('DELETE FROM pushover_receipts WHERE task_id = ?').bind(taskId).run();
}

export async function cleanupReceipts(env) {
  await env.DB.prepare('DELETE FROM pushover_receipts WHERE expires_at < ?').bind(new Date().toISOString()).run();
}
