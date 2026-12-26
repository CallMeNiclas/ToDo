// REST API for the web app. Every route requires the owner session (checked in index.js).
import * as T from './tasks.js';
import { listEvents, moveEvent, canMoveEvents, GoogleNotConnected } from './google.js';
import { calendarAccessUrl } from './auth.js';
import { getVapid, pushDevices, pushLog, subscribe, sendTest, deliver } from './notify.js';
import { getFocus, focusState, focusAction } from './focus.js';
import { pushoverStatus, connectPushover, disconnectPushover, PushoverError } from './pushover.js';
import { localNow, addDays, isoWeekday, zonedToUtc } from './time.js';
import { b64url } from './push.js';
import { getStats, getWrapped } from './stats.js';
import { taskHistory } from './history.js';
import { touchLiveTask, getPins, nativeRefreshWidgets, badgeSync } from './native.js';
import * as H from './habits.js';
import { listBreaks, saveBreak, endBreak, suggestBreak } from './breaks.js';
import { applySleep, healthView } from './health.js';

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '');
  const method = request.method;
  const body = method === 'GET' || method === 'DELETE' ? {} : await request.json().catch(() => ({}));
  const m = (re) => path.match(re);
  let r;

  try {
    if (!globalThis.__originSaved) {
      globalThis.__originSaved = true;
      if ((await T.getSetting(env, 'origin')) !== url.origin) await T.setSetting(env, 'origin', url.origin);
    }

    if (path === '/bootstrap' && method === 'GET') {
      const today = localNow(env.TIMEZONE).date;
      const startOfToday = zonedToUtc(today, '00:00', env.TIMEZONE).toISOString();
      const [projects, headings, filters, tasks, places, settings, doneToday, vapid, google, focus, live, habits, health, missions, doneMin, breaks, calWrite] = await Promise.all([
        T.listProjects(env), T.listHeadings(env), T.listFilters(env), T.listOpenTasks(env), T.listPlaces(env),
        T.getUserSettings(env), T.completionsSince(env, startOfToday), getVapid(env), T.getSetting(env, 'google_refresh_token'), getFocus(env),
        getPins(env),
        H.listHabits(env, today).catch((e) => { console.error('habits', e); return []; }), // the app must start even if this fails
        healthView(env).catch((e) => { console.error('health', e); return null; }),
        T.listMissions(env, addDays(today, 1 - isoWeekday(today)), addDays(today, 14)).catch((e) => { console.error('missions', e); return []; }),
        T.doneMinutes(env, startOfToday),
        listBreaks(env, today).catch((e) => { console.error('breaks', e); return []; }),
        canMoveEvents(env),
      ]);
      return json({
        today, timezone: env.TIMEZONE, email: env.OWNER_EMAIL, projects, headings, filters, tasks, places, settings,
        doneToday, doneMin, vapidPublicKey: vapid.publicKey, googleConnected: !!google, calWrite: !!google && calWrite, focus, now: Date.now(),
        liveTasks: live.map((p) => p.task_id), habits, breaks, health, missionsDone: missions.filter((m) => m.done),
      });
    }

    // tasks
    if (path === '/tasks' && method === 'GET') return json({ tasks: await T.listOpenTasks(env), today: localNow(env.TIMEZONE).date });
    if (path === '/tasks/completed' && method === 'GET') return json({ tasks: await T.listCompleted(env, Math.min(300, +url.searchParams.get('limit') || 100)) });
    if ((r = path.match(/^\/tasks\/([\w-]+)\/history$/)) && method === 'GET') {
      const t = await T.getTask(env, r[1]);
      if (!t) throw new T.InputError('Aufgabe nicht gefunden');
      return json(await taskHistory(env, t));
    }
    if (path === '/tasks' && method === 'POST') return json(await T.createTask(env, body), 201);
    if ((r = m(/^\/tasks\/([\w-]+)$/))) {
      if (method === 'GET') return json(await T.getTask(env, r[1]));
      if (method === 'PATCH') return json(await withLive(env, r[1], T.updateTask(env, r[1], body)));
      if (method === 'DELETE') return json(await withLive(env, r[1], T.deleteTask(env, r[1])));
    }
    if ((r = m(/^\/tasks\/([\w-]+)\/complete$/)) && method === 'POST') return json(await withLive(env, r[1], T.completeTask(env, r[1]), { done: true }));
    if ((r = m(/^\/tasks\/([\w-]+)\/uncomplete$/)) && method === 'POST') return json(await T.uncompleteTask(env, r[1], body));
    if ((r = m(/^\/tasks\/([\w-]+)\/check$/)) && method === 'POST') return json(await T.setChecked(env, r[1], !!body.checked));
    if (path === '/tasks/reorder' && method === 'POST') {
      const ids = Array.isArray(body.ids) ? body.ids.slice(0, 500) : [];
      await env.DB.batch(ids.map((id, i) => env.DB.prepare('UPDATE tasks SET sort = ? WHERE id = ?').bind(i + 1, id)));
      return json({ ok: true });
    }

    // habits; after a change from a browser the iPhone reloads its widgets (the app does that by itself)
    const inApp = request.headers.has('Authorization') || /NTDApp\//.test(request.headers.get('User-Agent') || '');
    const hab = async (change) => { const res = await change; if (!inApp) await nativeRefreshWidgets(env); return res; };
    if (path === '/habits' && method === 'GET') return json({ habits: await H.listHabits(env) });
    if (path === '/habits' && method === 'POST') {
      const made = await hab(H.createHabit(env, body));
      if (made.kind === 'sleep' && await applySleep(env)) return json((await H.listHabits(env)).find((h) => h.id === made.id), 201); // nights Health has already reported
      return json(made, 201);
    }
    if (path === '/habits/order' && method === 'POST') return json({ habits: await hab(H.sortHabits(env, Array.isArray(body.ids) ? body.ids : [])) });
    if (path === '/habits/suggestion' && method === 'GET') { const [suggestion, rest] = await Promise.all([H.suggestHabit(env), suggestBreak(env)]); return json({ suggestion, break: rest }); }
    if (path === '/habits/suggestion' && method === 'DELETE') return json(await H.dismissSuggestion(env, url.searchParams.get('key')));
    if (path === '/habits/breaks' && method === 'POST') return json(await hab(saveBreak(env, body)));
    if ((r = m(/^\/habits\/breaks\/([\w-]+)$/)) && method === 'DELETE') return json(await hab(endBreak(env, r[1], url.searchParams.get('from'))));
    if ((r = m(/^\/habits\/([\w-]+)$/))) {
      if (method === 'PATCH') return json(await hab(H.updateHabit(env, r[1], body)));
      if (method === 'DELETE') return json(await hab(H.deleteHabit(env, r[1])));
    }
    if ((r = m(/^\/habits\/([\w-]+)\/log$/)) && method === 'POST') return json(await hab(H.logHabit(env, r[1], body)));
    if ((r = m(/^\/habits\/([\w-]+)\/snooze$/)) && method === 'POST') return json(await H.snoozeHabit(env, r[1], body.minutes));

    // areas & projects
    if (path === '/projects' && method === 'POST') return json(await T.createProject(env, body), 201);
    if ((r = m(/^\/projects\/([\w-]+)$/))) {
      if (method === 'PATCH') return json(await T.updateProject(env, r[1], body));
      if (method === 'DELETE') return json(await T.deleteProject(env, r[1]));
    }
    // headings
    if (path === '/headings' && method === 'POST') return json(await T.createHeading(env, body), 201);
    if ((r = m(/^\/headings\/([\w-]+)$/))) {
      if (method === 'PATCH') return json(await T.updateHeading(env, r[1], body));
      if (method === 'DELETE') return json(await T.deleteHeading(env, r[1]));
    }
    // filters
    if (path === '/filters' && method === 'POST') return json(await T.saveFilter(env, null, body), 201);
    if ((r = m(/^\/filters\/([\w-]+)$/))) {
      if (method === 'PATCH') return json(await T.saveFilter(env, r[1], body));
      if (method === 'DELETE') return json(await T.deleteFilter(env, r[1]));
    }
    // places
    if (path === '/places' && method === 'POST') return json(await T.createPlace(env, body), 201);
    if ((r = m(/^\/places\/([\w-]+)$/)) && method === 'DELETE') return json(await T.deletePlace(env, r[1]));
    if (path === '/location-token' && (method === 'GET' || method === 'POST')) {
      const token = method === 'POST'
        ? await (async () => { const t = b64url(crypto.getRandomValues(new Uint8Array(24))); await T.setSetting(env, 'location_token', t); return t; })()
        : await T.ensureSetting(env, 'location_token', () => b64url(crypto.getRandomValues(new Uint8Array(24))));
      return json({ token, url: url.origin + '/hooks/location' });
    }

    if (path === '/stats' && method === 'GET') return json(await getStats(env));
    if (path === '/focus' && method === 'GET') return json(await focusState(env));
    if (path === '/focus' && method === 'POST') return json(await focusAction(env, body, deliver));
    if ((r = m(/^\/wrapped\/(\d{4}-\d{2})$/)) && method === 'GET') return json(await getWrapped(env, r[1]));

    if (path === '/settings' && method === 'PATCH') return json(await T.updateUserSettings(env, body));

    // calendar
    if (path === '/calendar' && method === 'GET') {
      const from = url.searchParams.get('from') || localNow(env.TIMEZONE).date;
      const to = url.searchParams.get('to') || addDays(from, 1);
      try {
        const events = await listEvents(env, zonedToUtc(from, '00:00', env.TIMEZONE).toISOString(), zonedToUtc(to, '00:00', env.TIMEZONE).toISOString());
        return json({ connected: true, events });
      } catch (e) {
        if (e instanceof GoogleNotConnected) return json({ connected: false, events: [], error: e.message });
        return json({ connected: true, events: [], error: e.message });
      }
    }

    if (path === '/calendar/event' && method === 'PATCH') {
      try {
        const event = await moveEvent(env, body);
        if (!inApp) await nativeRefreshWidgets(env);
        return json({ event });
      } catch (e) {
        if (e instanceof GoogleNotConnected) throw new T.InputError(e.message);
        if (e.status === 412) throw new T.InputError('Der Termin wurde gerade woanders geändert – bitte neu laden');
        if (e.status === 403 || e.status === 404) throw new T.InputError('Google lässt diese Änderung nicht zu');
        throw e;
      }
    }
    if (path === '/calendar/access' && method === 'POST') return json({ url: await calendarAccessUrl(env, url.origin, body) });

    // push
    if (path === '/push/key' && method === 'GET') return json({ key: (await getVapid(env)).publicKey });
    if (path === '/push/subscribe' && method === 'POST') return json(await subscribe(env, body));
    if (path === '/push/unsubscribe' && method === 'POST') {
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(body.endpoint || '').run();
      return json({ ok: true });
    }
    if (path === '/push/status' && method === 'GET') {
      const [devices, log, pushover] = await Promise.all([pushDevices(env), pushLog(env, 30), pushoverStatus(env)]);
      return json({ devices, log, pushover });
    }
    if (path === '/push/test' && method === 'POST') return json(await sendTest(env, { endpoint: body.endpoint || undefined }));
    if (path === '/push/mute' && method === 'POST') {
      await env.DB.prepare('UPDATE push_subscriptions SET muted = ? WHERE endpoint = ?').bind(body.muted ? 1 : 0, body.endpoint || '').run();
      return json({ ok: true });
    }

    // Pushover
    if (path === '/pushover' && method === 'GET') return json(await pushoverStatus(env));
    if (path === '/pushover' && method === 'POST') {
      const status = await connectPushover(env, body);
      // Pushover takes over on iPhone/iPad: mute their web push to avoid double notifications
      const r = await env.DB.prepare("UPDATE push_subscriptions SET muted = 1 WHERE muted = 0 AND (device LIKE 'iPhone%' OR device LIKE 'iPad%')").run();
      return json({ ...status, muted: r.meta.changes || 0 });
    }
    if (path === '/pushover' && method === 'DELETE') {
      await env.DB.prepare('UPDATE push_subscriptions SET muted = 0').run();
      return json(await disconnectPushover(env));
    }
    if (path === '/pushover/test' && method === 'POST') return json(await sendTest(env, { pushoverOnly: true }));
    return json({ error: 'not found' }, 404);
  } catch (e) {
    if (e instanceof T.InputError || e instanceof PushoverError) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: 'Serverfehler: ' + e.message }, 500);
  }
}

/** Runs the task change, then refreshes the lock-screen activity if it shows this task. */
async function withLive(env, id, promise, opt) {
  const res = await promise;
  await touchLiveTask(env, id, opt);
  await badgeSync(env).catch((e) => console.error('badge', e));
  return res;
}
