// Push delivery with retries, per-device health and a delivery log.
// Reliability measures:
//  - a notification is only marked delivered when at least one device accepted it; otherwise it is
//    retried (2, 4, 8, 16 min later; max 5 attempts)
//  - devices are only removed when the push service says the subscription is gone (404/410)
//  - every device reports itself on each app start (see /api/push/subscribe), so expired
//    subscriptions are replaced automatically
//  - the cron runs every minute and also catches notifications that are up to 6 hours late
//  - Pushover (native app) runs in parallel; web-push devices can be muted for it and still get a
//    fallback web push whenever Pushover fails
import { ensureSetting, getTask, getSetting, getUserSettings, listOpenTasks, InputError } from './tasks.js';
import { sendPushover, cleanupReceipts, getPushover } from './pushover.js';
import { generateVapidKeys, sendPush } from './push.js';
import { localNow } from './time.js';
import { nativeAlert, badgeCount } from './native.js';
import { purgeNotes } from './notes.js';
import { timeSpan } from '../public/js/rules.js';

let vapidKeys = null; // never change: read once per Worker instance
export async function getVapid(env) {
  return vapidKeys ||= JSON.parse(await ensureSetting(env, 'vapid', async () => JSON.stringify(await generateVapidKeys())));
}

const RETRYABLE = (status) => status === 0 || status === 408 || status === 429 || status >= 500;

/** Web push to devices. muted: 'include' (all), 'exclude' (default) or 'only'. Returns {devices, ok, gone, retryable, errors[]} */
async function pushAll(env, payload, { only, muted = 'exclude' } = {}) {
  const where = only ? 'WHERE endpoint = ?' : muted === 'include' ? '' : muted === 'only' ? 'WHERE muted = 1' : 'WHERE muted = 0';
  const stmt = env.DB.prepare(`SELECT * FROM push_subscriptions ${where}`);
  const { results } = await (only ? stmt.bind(only) : stmt).all();
  const out = { devices: results.length, ok: 0, gone: 0, retryable: 0, errors: [] };
  if (!results.length) return out;
  const vapid = await getVapid(env);
  const now = new Date().toISOString();
  const stmts = [];
  await Promise.all(results.map(async (sub) => {
    let r;
    try {
      r = await sendPush(sub, payload, vapid, 'mailto:' + env.OWNER_EMAIL);
    } catch (e) {
      r = { ok: false, status: 0, gone: false, error: e.message };
    }
    if (r.ok) {
      out.ok++;
      stmts.push(env.DB.prepare('UPDATE push_subscriptions SET last_ok = ?, last_error = NULL, fail_count = 0 WHERE endpoint = ?').bind(now, sub.endpoint));
    } else if (r.gone) {
      out.gone++;
      out.errors.push(`${sub.device || 'Gerät'}: abgemeldet`);
      stmts.push(env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(sub.endpoint));
    } else {
      if (RETRYABLE(r.status)) out.retryable++;
      const msg = `HTTP ${r.status}${r.error ? ' ' + r.error : ''}`.slice(0, 200);
      out.errors.push(`${sub.device || 'Gerät'}: ${msg}`);
      stmts.push(env.DB.prepare('UPDATE push_subscriptions SET last_error = ?, fail_count = fail_count + 1 WHERE endpoint = ?').bind(`${now} ${msg}`, sub.endpoint));
    }
  }));
  if (stmts.length) await env.DB.batch(stmts);
  return out;
}

export async function log(env, title, res) {
  await env.DB.prepare('INSERT INTO push_log (title, devices, ok, detail) VALUES (?, ?, ?, ?)')
    .bind(String(title).slice(0, 200), res.devices, res.ok, res.errors.join(' · ').slice(0, 500)).run();
}

function dueText(task, today) {
  if (!task.due_date) return '';
  const [, m, d] = task.due_date.split('-');
  const day = task.due_date === today ? 'Heute' : task.due_date < today ? `Seit ${d}.${m}.` : `${d}.${m}.`;
  return day + (task.due_time ? ` · ${timeSpan(task)} Uhr` : '');
}

const PO_PRIORITY = { normal: 0, high: 1, emergency: 2 };
async function pushoverPriority(env, task, kind) {
  if (kind === 'deadline' || kind === 'place') return 1;
  if (task?.priority === 1) return PO_PRIORITY[(await getUserSettings(env)).pushover_p1] ?? 1;
  return 0;
}

/**
 * Delivers one message over all channels: NTD iOS app (APNs), Pushover, web push (+ web push fallback to muted devices).
 * Setting push_channel: 'auto' – when the app received it, Pushover is skipped (it stays the fallback);
 * 'both' – app and Pushover; 'pushover' – the app is left out.
 */
export async function deliver(env, msg) {
  const { push_channel: channel } = await getUserSettings(env);
  const app = channel === 'pushover' ? null : await nativeAlert(env, msg)
    .catch((e) => ({ devices: 1, ok: 0, gone: 0, retryable: 1, errors: [`App: ${e.message || e}`] }));
  if (channel === 'auto' && app?.ok) {
    // desktop browsers (not muted) still get their web push
    const web = await pushAll(env, { title: msg.title, body: msg.body, tag: msg.tag, url: msg.path || '/', badge: msg.badge }, { muted: 'exclude' });
    merge(web, app);
    web.app = true;
    return web;
  }
  const res = await deliverClassic(env, msg);
  if (app?.devices) {
    merge(res, app);
    if (app.ok) res.app = true;
  }
  return res;
}

async function deliverClassic(env, { title, body, tag, path = '/', badge, priority = 0, taskId }) {
  const origin = (await getSetting(env, 'origin')) || '';
  const payload = { title, body, tag, url: path, badge };
  const [po, web] = await Promise.all([
    sendPushover(env, { title, message: body, url: origin ? origin + path : undefined, priority, taskId }),
    pushAll(env, payload, { muted: 'exclude' }),
  ]);
  const res = web;
  if (!po.sent) {
    // Pushover not connected: muted devices must not miss anything
    const rest = await pushAll(env, payload, { muted: 'only' });
    merge(res, rest);
    return res;
  }
  res.devices++;
  if (po.ok) {
    res.ok++;
    res.pushover = true;
  } else {
    if (po.retryable) res.retryable++;
    res.errors.unshift(`Pushover: ${po.error}`);
    const fb = await pushAll(env, payload, { muted: 'only' });
    if (fb.ok) res.errors.push(`Ersatz per Web-Push an ${fb.ok} Gerät(e)`);
    merge(res, fb);
  }
  return res;
}
function merge(a, b) {
  a.devices += b.devices; a.ok += b.ok; a.gone += b.gone; a.retryable += b.retryable; a.errors.push(...b.errors);
}

async function notifyTask(env, task, { kind = 'reminder', reason } = {}) {
  const isDeadline = kind === 'deadline';
  const title = (isDeadline ? '🚩 ' : task.priority === 1 ? '❗️ ' : '') + task.title;
  const body = [reason || (isDeadline ? 'Deadline heute' : ''), dueText(task, localNow(env.TIMEZONE).date), task.notes ? task.notes.split('\n')[0].slice(0, 100) : '']
    .filter(Boolean).join(' · ') || 'Erinnerung';
  const [badge, priority] = await Promise.all([badgeCount(env), pushoverPriority(env, task, kind)]);
  const res = await deliver(env, { title, body, tag: `${kind}-${task.id}`, path: '/#/task/' + task.id, badge, priority, taskId: task.id });
  await log(env, title, res);
  return res;
}

/** Test message over all channels (or one web-push device). */
export async function sendTest(env, { endpoint, pushoverOnly } = {}) {
  let res;
  if (endpoint) res = await pushAll(env, { title: 'Test-Benachrichtigung', body: 'Web-Push funktioniert ✅', tag: 'test', url: '/' }, { only: endpoint });
  else if (pushoverOnly) {
    const po = await sendPushover(env, { title: 'Test-Benachrichtigung', message: 'Pushover funktioniert ✅', url: ((await getSetting(env, 'origin')) || '') + '/#/settings' });
    res = { devices: po.sent ? 1 : 0, ok: po.ok ? 1 : 0, gone: 0, retryable: po.retryable ? 1 : 0, errors: po.sent && !po.ok ? [`Pushover: ${po.error}`] : [] };
    if (!po.sent) res.errors.push('Pushover ist nicht verbunden');
  } else res = await deliver(env, { title: 'Test-Benachrichtigung', body: 'Benachrichtigungen funktionieren ✅', tag: 'test' });
  await log(env, endpoint ? 'Test (ein Gerät)' : pushoverOnly ? 'Test (Pushover)' : 'Test', res);
  return res;
}

/** Cron: deliver due notifications with retries. */
export async function runDueNotifications(env) {
  const now = new Date();
  const iso = now.toISOString();
  const { results } = await env.DB.prepare(
    `SELECT n.* FROM notifications n JOIN tasks t ON t.id = n.task_id
     WHERE n.sent_at IS NULL AND n.delivered = 0 AND n.fire_at <= ? AND t.completed_at IS NULL
     ORDER BY n.fire_at LIMIT 25`,
  ).bind(iso).all();
  await Promise.all(results.map(async (n) => {
    // claim (sent_at acts as a lease so overlapping cron runs never double-send)
    const claim = await env.DB.prepare('UPDATE notifications SET sent_at = ?, attempts = attempts + 1 WHERE id = ? AND sent_at IS NULL').bind(iso, n.id).run();
    if (!claim.meta.changes) return;
    if (now.getTime() - Date.parse(n.fire_at) > 6 * 3600 * 1000) return; // too old (e.g. after an outage): drop silently
    const task = await getTask(env, n.task_id);
    if (!task) return;
    const res = await notifyTask(env, task, { kind: n.kind }).catch((e) => { console.error('reminder', e); return { ok: 0, devices: 1, retryable: 1 }; }); // one that fails must not stop the others
    if (res.ok > 0) {
      await env.DB.prepare('UPDATE notifications SET delivered = 1 WHERE id = ?').bind(n.id).run();
    } else if (res.devices > 0 && n.attempts + 1 < 5 && (res.retryable > 0 || res.gone === 0)) {
      // retry later: release the lease and push the fire time back
      const retryAt = new Date(now.getTime() + 2 ** (n.attempts + 1) * 60000).toISOString();
      await env.DB.prepare('UPDATE notifications SET sent_at = NULL, fire_at = ? WHERE id = ?').bind(retryAt, n.id).run();
    }
  }));
  // housekeeping once an hour
  if (now.getUTCMinutes() === 0) {
    const cutoff = new Date(now.getTime() - 30 * 86400000).toISOString();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM notifications WHERE sent_at IS NOT NULL AND sent_at < ?').bind(cutoff),
      env.DB.prepare('DELETE FROM push_log WHERE at < ?').bind(new Date(now.getTime() - 14 * 86400000).toISOString()),
    ]);
    await cleanupReceipts(env);
    await purgeNotes(env, now);
  }
}

/** Location webhook (iOS Shortcuts automation): notify for tasks tied to a place. */
export async function handleLocationHook(request, env) {
  const url = new URL(request.url);
  let data = {};
  if (request.method === 'POST') {
    const ct = request.headers.get('Content-Type') || '';
    data = ct.includes('json') ? await request.json().catch(() => ({})) : Object.fromEntries(await request.formData().catch(() => new Map()));
  }
  const token = data.token || url.searchParams.get('token') || '';
  const expected = await getSetting(env, 'location_token');
  if (!expected || token !== expected) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const placeName = String(data.place || url.searchParams.get('place') || '').trim();
  const event = (data.event || url.searchParams.get('event')) === 'leave' ? 'leave' : 'arrive';
  const place = await env.DB.prepare('SELECT * FROM places WHERE name = ?').bind(placeName).first();
  if (!place) return Response.json({ error: 'Ort unbekannt: ' + placeName }, { status: 404 });
  const tasks = (await listOpenTasks(env)).filter((t) => t.place_id === place.id && t.place_event === event);
  await Promise.all(tasks.map((t) => notifyTask(env, t, { kind: 'place', reason: (event === 'arrive' ? 'Angekommen: ' : 'Verlassen: ') + place.name })));
  return Response.json({ ok: true, place: place.name, event, tasks: tasks.map((t) => t.title) });
}

export async function pushDevices(env) {
  const { results } = await env.DB.prepare('SELECT endpoint, device, created_at, last_seen, last_ok, last_error, fail_count, muted FROM push_subscriptions ORDER BY created_at').all();
  return results.map((r) => ({ ...r, muted: !!r.muted, id: r.endpoint.slice(-24) }));
}
export async function pushLog(env, limit = 30) {
  const { results } = await env.DB.prepare('SELECT * FROM push_log ORDER BY id DESC LIMIT ?').bind(limit).all();
  return results;
}
export async function subscribe(env, { endpoint, keys, device, replaces }) {
  if (!endpoint || !keys?.p256dh || !keys?.auth) throw new InputError('Ungültiges Abo');
  const now = new Date().toISOString();
  let name = String(device || '').slice(0, 80);
  let old = null;
  if (replaces && replaces !== endpoint) {
    // rotated by the browser: keep the old device name and drop the dead endpoint
    old = await env.DB.prepare('SELECT device, muted FROM push_subscriptions WHERE endpoint = ?').bind(replaces).first();
    if (old?.device) name = old.device;
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(replaces).run();
  }
  // a new iPhone/iPad starts muted while Pushover is connected (Pushover delivers there; web push stays the fallback)
  const muted = old ? old.muted || 0 : /^(iPhone|iPad)/.test(name) && (await getPushover(env)) ? 1 : 0;
  await env.DB.prepare(`INSERT INTO push_subscriptions (endpoint, p256dh, auth, device, last_seen, muted) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device, last_seen = excluded.last_seen`)
    .bind(endpoint, keys.p256dh, keys.auth, name, now, muted).run();
  return { ok: true };
}
