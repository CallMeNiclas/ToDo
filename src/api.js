// REST API for the web app. Every route requires the owner session (checked in index.js).
import * as T from './tasks.js';
import { listEvents, moveEvent, canMoveEvents, GoogleNotConnected } from './google.js';
import { calendarAccessUrl } from './auth.js';
import { getVapid, pushDevices, pushLog, subscribe, sendTest, deliver } from './notify.js';
import { getFocus, focusState, focusAction } from './focus.js';
import { pushoverStatus, connectPushover, disconnectPushover, PushoverError } from './pushover.js';
import { localNow, addDays, isoWeekday, zonedToUtc } from './time.js';
import { json, later, randomToken } from './util.js';
import { getStats, getWrapped } from './stats.js';
import { taskHistory } from './history.js';
import { getPins, taskChanged, widgetsStale } from './native.js';
import * as H from './habits.js';
import { listBreaks, saveBreak, endBreak, pauseToday, suggestBreak } from './breaks.js';
import { applySleep, healthView } from './health.js';
import * as N from './notes.js';

let originSaved = false; // once per Worker instance

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '');
  const method = request.method;
  const body = method === 'GET' || method === 'DELETE' ? {} : await request.json().catch(() => ({}));
  const m = (re) => path.match(re);
  let r;
  // The answer does not wait for what follows a change: lock screen, number on the icon and, when it came from a browser, the widgets (the app reloads its own).
  const inApp = request.headers.has('Authorization') || /NTDApp\//.test(request.headers.get('User-Agent') || '');
  const task = async (change, opt) => { const res = await change; await later(env, taskChanged(env, r?.[1] || res.id, { inApp, ...opt })); return res; };
  const hab = async (change) => { const res = await change; if (!inApp) await later(env, widgetsStale(env)); return res; };

  try {
    if (!originSaved) {
      originSaved = true;
      await later(env, T.getSetting(env, 'origin').then((o) => o !== url.origin && T.setSetting(env, 'origin', url.origin)));
    }

    if (path === '/bootstrap' && method === 'GET') {
      const today = localNow(env.TIMEZONE).date;
      const startOfToday = zonedToUtc(today, '00:00', env.TIMEZONE).toISOString();
      const [projects, headings, filters, tasks, places, settings, done, vapid, google, focus, live, habits, health, missions, breaks, calWrite, doneIn, notes] = await Promise.all([
        T.listProjects(env), T.listHeadings(env), T.listFilters(env), T.listOpenTasks(env, { checked: true }), T.listPlaces(env),
        T.getUserSettings(env), T.doneSince(env, startOfToday), getVapid(env), T.getSetting(env, 'google_refresh_token'), getFocus(env),
        getPins(env),
        H.listHabits(env, today).catch((e) => { console.error('habits', e); return []; }), // the app must start even if this fails
        healthView(env).catch((e) => { console.error('health', e); return null; }),
        T.listMissions(env, addDays(today, 1 - isoWeekday(today)), addDays(today, 14)).catch((e) => { console.error('missions', e); return []; }),
        listBreaks(env, today).catch((e) => { console.error('breaks', e); return []; }),
        canMoveEvents(env), T.doneByProject(env),
        N.recentNotes(env, today).catch((e) => { console.error('notes', e); return { from: today, notes: [], labels: [] }; }),
      ]);
      return json({
        today, timezone: env.TIMEZONE, email: env.OWNER_EMAIL, projects, headings, filters, tasks, places, settings,
        doneToday: done.n, doneMin: done.min, vapidPublicKey: vapid.publicKey, googleConnected: !!google, calWrite: !!google && calWrite, focus, now: Date.now(),
        liveTasks: live.map((p) => p.task_id), habits, breaks, health, missionsDone: missions.filter((m) => m.done), doneIn, notes: notes.notes, notesFrom: notes.from, noteLabels: notes.labels,
      });
    }

    // tasks
    if (path === '/tasks' && method === 'GET') return json({ tasks: await T.listOpenTasks(env), today: localNow(env.TIMEZONE).date });
    if (path === '/tasks/completed' && method === 'GET') return json({ tasks: await T.listCompleted(env, Math.min(300, +url.searchParams.get('limit') || 100), url.searchParams.get('project')) });
    if ((r = m(/^\/tasks\/([\w-]+)\/history$/)) && method === 'GET') {
      const t = await T.getTask(env, r[1]);
      if (!t) throw new T.InputError('Aufgabe nicht gefunden');
      return json(await taskHistory(env, t));
    }
    if (path === '/tasks' && method === 'POST') return json(await task(T.createTask(env, body)), 201);
    if ((r = m(/^\/tasks\/([\w-]+)$/))) {
      if (method === 'GET') return json(await T.getTask(env, r[1]));
      if (method === 'PATCH') return json(await task(T.updateTask(env, r[1], body)));
      if (method === 'DELETE') return json(await task(T.deleteTask(env, r[1])));
    }
    if ((r = m(/^\/tasks\/([\w-]+)\/complete$/)) && method === 'POST') return json(await task(T.completeTask(env, r[1], body), { done: true }));
    if ((r = m(/^\/tasks\/([\w-]+)\/uncomplete$/)) && method === 'POST') return json(await task(T.uncompleteTask(env, r[1], body)));
    if ((r = m(/^\/tasks\/([\w-]+)\/check$/)) && method === 'POST') return json(await T.setChecked(env, r[1], !!body.checked));

    // habits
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
    if ((r = m(/^\/habits\/([\w-]+)\/pause$/)) && method === 'POST') return json(await hab(pauseToday(env, r[1], body.on !== false)));
    if ((r = m(/^\/habits\/([\w-]+)$/))) {
      if (method === 'PATCH') return json(await hab(H.updateHabit(env, r[1], body)));
      if (method === 'DELETE') return json(await hab(H.deleteHabit(env, r[1])));
    }
    if ((r = m(/^\/habits\/([\w-]+)\/log$/)) && method === 'POST') {
      const h = await hab(H.logHabit(env, r[1], body));
      return json(body.widget ? { water: H.widgetWater([h], localNow(env.TIMEZONE).date) } : h); // the water widget draws the answer at once
    }
    if ((r = m(/^\/habits\/([\w-]+)\/snooze$/)) && method === 'POST') return json(await H.snoozeHabit(env, r[1], body.minutes));

    // notes
    if (path === '/notes' && method === 'GET') {
      const q = Object.fromEntries(url.searchParams);
      if ('log' in q) return json(await N.noteLog(env, q.log));
      return json({ notes: await (q.q ? N.searchNotes(env, q.q) : q.id ? N.notesWith(env, q.id) : q.label ? N.notesLabelled(env, q.label) : q.before ? N.notesBefore(env, q.before) : q.after ? N.notesAfter(env, q.after) : N.notesOf(env, q.day || localNow(env.TIMEZONE).date)) });
    }
    if (path === '/notes/labels' && method === 'PUT') return json(await N.saveLabel(env, body));
    if (path === '/notes' && method === 'POST') return json(await N.createNote(env, body), 201);
    if ((r = m(/^\/notes\/([\w-]+)$/))) {
      if (method === 'PATCH') return json(await N.updateNote(env, r[1], body));
      if (method === 'DELETE') return json(await N.deleteNote(env, r[1]));
    }
    if ((r = m(/^\/notes\/([\w-]+)\/(convert|revert|restore)$/)) && method === 'POST') {
      if (r[2] === 'restore') return json(await N.restoreNote(env, r[1]));
      const res = await (r[2] === 'convert' ? N.convertNote(env, r[1], body) : N.revertNote(env, r[1]));
      if (res.task) await later(env, taskChanged(env, res.task.id, { inApp }));
      return json(res);
    }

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
      if (method === 'POST') await T.setSetting(env, 'location_token', randomToken());
      return json({ token: await T.ensureSetting(env, 'location_token', () => randomToken()), url: url.origin + '/hooks/location' });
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
        return json({ connected: !(e instanceof GoogleNotConnected), events: [], error: e.message });
      }
    }

    if (path === '/calendar/event' && method === 'PATCH') {
      try {
        const event = await moveEvent(env, body);
        await T.setSetting(env, 'widget_events', 'null'); // the widgets keep today's events for some minutes
        return json({ event: await hab(event) });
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
