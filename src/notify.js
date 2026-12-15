// Push delivery with retries, per-device health and a delivery log.
// Reliability measures:
//  - a notification is only marked delivered when at least one device accepted it; otherwise it is
//    retried (2, 4, 8, 16 min later; max 5 attempts)
//  - devices are only removed when the push service says the subscription is gone (404/410)
//  - every device reports itself on each app start (see /api/push/subscribe), so expired
//    subscriptions are replaced automatically
//  - the cron runs every minute and also catches notifications that are up to 6 hours late
import { ensureSetting, getTask, getSetting, listOpenTasks, InputError } from './tasks.js';
import { generateVapidKeys, sendPush } from './push.js';
import { localNow } from './time.js';

export async function getVapid(env) {
  return JSON.parse(await ensureSetting(env, 'vapid', async () => JSON.stringify(await generateVapidKeys())));
}

const RETRYABLE = (status) => status === 0 || status === 408 || status === 429 || status >= 500;

/** Sends to all devices. Returns {devices, ok, gone, errors[]} */
export async function pushAll(env, payload, { only } = {}) {
  const { results } = only
    ? await env.DB.prepare('SELECT * FROM push_subscriptions WHERE endpoint = ?').bind(only).all()
    : await env.DB.prepare('SELECT * FROM push_subscriptions').all();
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

async function log(env, title, res) {
  await env.DB.prepare('INSERT INTO push_log (title, devices, ok, detail) VALUES (?, ?, ?, ?)')
    .bind(String(title).slice(0, 200), res.devices, res.ok, res.errors.join(' · ').slice(0, 500)).run();
}

function dueText(task) {
  if (!task.due_date) return '';
  const [y, m, d] = task.due_date.split('-');
  return `${d}.${m}.${task.due_time ? ' · ' + task.due_time + ' Uhr' : ''}`;
}

async function openTodayCount(env) {
  const today = localNow(env.TIMEZONE).date;
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE completed_at IS NULL AND parent_id IS NULL AND someday = 0 AND (due_date <= ? OR deadline <= ?)").bind(today, today).first();
  return r.n;
}

export async function notifyTask(env, task, { kind = 'reminder', reason } = {}) {
  const isDeadline = kind === 'deadline';
  const title = (isDeadline ? '🚩 ' : task.priority === 1 ? '❗️ ' : '') + task.title;
  const body = [reason || (isDeadline ? 'Deadline heute' : ''), dueText(task), task.notes ? task.notes.split('\n')[0].slice(0, 100) : '']
    .filter(Boolean).join(' · ') || 'Erinnerung';
  const res = await pushAll(env, { title, body, tag: `${kind}-${task.id}`, url: '/#/task/' + task.id, badge: await openTodayCount(env) });
  await log(env, title, res);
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
  for (const n of results) {
    // claim (sent_at acts as a lease so overlapping cron runs never double-send)
    const claim = await env.DB.prepare('UPDATE notifications SET sent_at = ?, attempts = attempts + 1 WHERE id = ? AND sent_at IS NULL').bind(iso, n.id).run();
    if (!claim.meta.changes) continue;
    if (now.getTime() - Date.parse(n.fire_at) > 6 * 3600 * 1000) continue; // too old (e.g. after an outage): drop silently
    const task = await getTask(env, n.task_id);
    if (!task) continue;
    const res = await notifyTask(env, task, { kind: n.kind });
    if (res.ok > 0) {
      await env.DB.prepare('UPDATE notifications SET delivered = 1 WHERE id = ?').bind(n.id).run();
    } else if (res.devices > 0 && n.attempts + 1 < 5 && (res.retryable > 0 || res.gone === 0)) {
      // retry later: release the lease and push the fire time back
      const retryAt = new Date(now.getTime() + 2 ** (n.attempts + 1) * 60000).toISOString();
      await env.DB.prepare('UPDATE notifications SET sent_at = NULL, fire_at = ? WHERE id = ?').bind(retryAt, n.id).run();
    }
  }
  // housekeeping once an hour
  if (now.getUTCMinutes() === 0) {
    const cutoff = new Date(now.getTime() - 30 * 86400000).toISOString();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM notifications WHERE sent_at IS NOT NULL AND sent_at < ?').bind(cutoff),
      env.DB.prepare('DELETE FROM push_log WHERE at < ?').bind(new Date(now.getTime() - 14 * 86400000).toISOString()),
    ]);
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
  for (const t of tasks) await notifyTask(env, t, { kind: 'place', reason: (event === 'arrive' ? 'Angekommen: ' : 'Verlassen: ') + place.name });
  return Response.json({ ok: true, place: place.name, event, tasks: tasks.map((t) => t.title) });
}

export async function pushDevices(env) {
  const { results } = await env.DB.prepare('SELECT endpoint, device, created_at, last_seen, last_ok, last_error, fail_count FROM push_subscriptions ORDER BY created_at').all();
  return results.map((r) => ({ ...r, id: r.endpoint.slice(-24) }));
}
export async function pushLog(env, limit = 30) {
  const { results } = await env.DB.prepare('SELECT * FROM push_log ORDER BY id DESC LIMIT ?').bind(limit).all();
  return results;
}
export async function subscribe(env, { endpoint, keys, device, replaces }) {
  if (!endpoint || !keys?.p256dh || !keys?.auth) throw new InputError('Ungültiges Abo');
  const now = new Date().toISOString();
  let name = String(device || '').slice(0, 80);
  if (replaces && replaces !== endpoint) {
    // rotated by the browser: keep the old device name and drop the dead endpoint
    const old = await env.DB.prepare('SELECT device FROM push_subscriptions WHERE endpoint = ?').bind(replaces).first();
    if (old?.device) name = old.device;
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(replaces).run();
  }
  await env.DB.prepare(`INSERT INTO push_subscriptions (endpoint, p256dh, auth, device, last_seen) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device, last_seen = excluded.last_seen`)
    .bind(endpoint, keys.p256dh, keys.auth, name, now).run();
  return { ok: true };
}
