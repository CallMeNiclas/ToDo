// Fokus-Modus / Pomodoro. One session at a time, stored as JSON in setting 'focus' so every device sees
// the same timer. The cron (and the app, when its countdown hits zero) advances phases; a compare-and-set
// on the stored JSON makes sure a phase end is processed – and notified – exactly once.
import { getSetting, getUserSettings, InputError, uid } from './tasks.js';
import { localNow, zonedToUtc } from './time.js';
import { liveActivitySync } from './native.js';
import { addHabitFocus, listHabits } from './habits.js';
import { habitState } from '../public/js/habits.js';

const KEY = 'focus';

async function read(env) {
  const raw = await getSetting(env, KEY);
  return { raw, st: raw ? JSON.parse(raw) : null };
}
async function cas(env, raw, st) {
  const val = JSON.stringify(st ?? null);
  const r = raw === null
    ? await env.DB.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind(KEY, val).run()
    : await env.DB.prepare('UPDATE settings SET value = ? WHERE key = ? AND value = ?').bind(val, KEY, raw).run();
  return r.meta.changes === 1;
}

const cfgOf = (s) => ({
  focus: s.focus_min * 60, short: s.short_min * 60, long: s.long_min * 60,
  every: Math.max(1, s.long_every), autoBreak: Number(s.auto_break) === 1,
});
const left = (st, now) => (st.status === 'running' ? Math.max(0, Math.ceil((st.ends_at - now) / 1000)) : st.remaining);
const focusedSoFar = (st, now) => (st && st.phase === 'focus' && st.status !== 'ready' ? st.duration - left(st, now) : 0);

/** State after the current phase is over (time up or skipped). A habit's timer is one round without breaks. */
function nextState(st, cfg, now) {
  if (st.habit_id) return null;
  if (st.phase === 'focus') {
    const phase = st.round % cfg.every === 0 ? 'long' : 'short';
    const duration = cfg[phase];
    return { ...st, phase, duration, status: cfg.autoBreak ? 'running' : 'ready', ends_at: cfg.autoBreak ? now + duration * 1000 : null, remaining: duration, started_at: now };
  }
  const duration = st.focus_len || cfg.focus;
  return { ...st, phase: 'focus', round: st.phase === 'long' ? 1 : st.round + 1, duration, status: 'ready', ends_at: null, remaining: duration, started_at: now };
}

async function logFocus(env, st, seconds, completed, now) {
  if (!completed && seconds < 60) return; // ignore fragments under a minute
  if (st.habit_id) {
    const h = await env.DB.prepare('SELECT name FROM habit_items WHERE id = ?').bind(st.habit_id).first();
    await env.DB.prepare('INSERT INTO focus_log (habit_id, title, seconds, completed, ended_at) VALUES (?, ?, ?, ?, ?)')
      .bind(st.habit_id, h?.name || null, Math.round(seconds), completed ? 1 : 0, new Date(now).toISOString()).run();
    return addHabitFocus(env, st.habit_id, seconds, completed, new Date(now));
  }
  const t = st.task_id ? await env.DB.prepare('SELECT title FROM tasks WHERE id = ?').bind(st.task_id).first() : null;
  await env.DB.prepare('INSERT INTO focus_log (task_id, title, seconds, completed, ended_at) VALUES (?, ?, ?, ?, ?)')
    .bind(st.task_id || null, t?.title || null, Math.round(seconds), completed ? 1 : 0, new Date(now).toISOString()).run();
}

async function notifyHabit(env, deliver, st, h) {
  if (!h) return;
  const { done, left, streak } = habitState(h, localNow(env.TIMEZONE).date), unit = h.period === 'week' ? 'Wochen' : 'Tage';
  const body = [`${Math.round(st.duration / 60)} Min. Fokus`, done ? (streak > 1 ? `${streak} ${unit} in Folge` : 'Ziel erreicht') : h.kind === 'focus' ? `noch ${Math.ceil(left)} Min.` : ''].filter(Boolean).join(' · ');
  try { await deliver(env, { title: `${done ? '✅' : '🍅'} ${h.name}${done ? ' geschafft' : ''}`, body, tag: 'focus', path: '/#/habits' }); } catch (e) { console.error('focus notify', e); }
}

async function notifyPhase(env, deliver, prev, next) {
  const task = prev.task_id ? await env.DB.prepare('SELECT title FROM tasks WHERE id = ? AND completed_at IS NULL').bind(prev.task_id).first() : null;
  let title, body;
  if (prev.phase === 'focus') {
    title = '🍅 Fokus geschafft';
    const mins = Math.round(next.duration / 60);
    body = next.status === 'running' ? `Jetzt ${mins} Min. ${next.phase === 'long' ? 'lange ' : ''}Pause` : 'Zeit für eine Pause – tippe zum Starten';
    if (task) body = `„${task.title}“ · ${body}`;
  } else {
    title = '⏰ Pause vorbei';
    body = task ? `Weiter mit „${task.title}“?` : 'Bereit für die nächste Fokus-Runde?';
  }
  try { await deliver(env, { title, body, tag: 'focus', path: '/#/focus' }); } catch (e) { console.error('focus notify', e); }
}

/** Process a phase whose time is up. Safe to call from several places at once. */
async function advanceIfDue(env, deliver, now = Date.now()) {
  for (let i = 0; i < 3; i++) {
    const { raw, st } = await read(env);
    if (!st || st.status !== 'running' || st.ends_at > now + 1500) return st;
    const next = nextState(st, cfgOf(await getUserSettings(env)), now);
    if (!(await cas(env, raw, next))) continue;
    const habit = st.phase === 'focus' ? await logFocus(env, st, st.duration, true, now) : null;
    await Promise.all([st.habit_id ? notifyHabit(env, deliver, st, habit) : notifyPhase(env, deliver, st, next), syncLive(env, next)]);
    return next;
  }
  return null;
}

/** iPhone Live Activities follow every change; a failure there must never break the timer itself. */
async function syncLive(env, st) {
  try { await liveActivitySync(env, st); } catch (e) { console.error('live activity sync', e); }
}

export async function getFocus(env) {
  return (await read(env)).st;
}

export async function focusState(env) {
  const { st } = await read(env);
  const day = localNow(env.TIMEZONE).date;
  const since = zonedToUtc(day, '00:00', env.TIMEZONE).toISOString();
  const sum = 'SELECT COUNT(CASE WHEN completed = 1 THEN 1 END) AS rounds, COALESCE(SUM(seconds), 0) AS seconds FROM focus_log';
  const [today, task, title, habit] = await Promise.all([
    env.DB.prepare(`${sum} WHERE ended_at >= ?`).bind(since).first(),
    st?.task_id ? env.DB.prepare(`${sum} WHERE task_id = ?`).bind(st.task_id).first() : null,
    st?.task_id ? env.DB.prepare('SELECT title FROM tasks WHERE id = ?').bind(st.task_id).first() : null,
    st?.habit_id ? env.DB.prepare('SELECT name FROM habit_items WHERE id = ?').bind(st.habit_id).first() : null,
  ]);
  return { state: st, now: Date.now(), today, task, task_title: title?.title || habit?.name || null };
}

export async function focusAction(env, body = {}, deliver) {
  const now = Date.now();
  const action = body.action;
  if (action === 'tick') { await advanceIfDue(env, deliver, now); return focusState(env); }
  if (!['start', 'pause', 'resume', 'skip', 'stop', 'task'].includes(action)) throw new InputError('Unbekannte Aktion');
  const cfg = cfgOf(await getUserSettings(env));
  let taskId;
  if (body.task_id !== undefined) {
    taskId = body.task_id || null;
    if (taskId && !(await env.DB.prepare('SELECT 1 FROM tasks WHERE id = ?').bind(taskId).first())) throw new InputError('Aufgabe nicht gefunden');
  }
  let mins = body.minutes != null ? Math.round(Number(body.minutes)) : null;
  const habitId = action === 'start' && body.habit_id ? String(body.habit_id) : null;
  if (habitId) {
    const h = (await listHabits(env)).find((x) => x.id === habitId);
    if (!h) throw new InputError('Habit nicht gefunden');
    // what is still missing for a focus habit, otherwise the length set for it
    const left = Math.ceil(habitState(h, localNow(env.TIMEZONE).date).left);
    mins ??= Math.min(180, h.kind === 'focus' ? left || cfg.focus / 60 : h.focus_min || cfg.focus / 60);
  }
  if (mins != null && !(mins >= 1 && mins <= 180)) throw new InputError('Dauer: 1–180 Minuten');

  for (let i = 0; i < 3; i++) {
    const { raw, st } = await read(env);
    let next = st;
    let partial = 0; // focus seconds to log as an unfinished round
    const withTask = (s) => (taskId !== undefined ? { ...s, task_id: taskId, habit_id: null } : s);
    if (action === 'start') {
      if (habitId) {
        partial = focusedSoFar(st, now);
        const duration = mins * 60;
        next = { id: st?.id || uid(), task_id: null, habit_id: habitId, phase: 'focus', round: 1, duration, focus_len: duration, status: 'running', ends_at: now + duration * 1000, remaining: duration, started_at: now };
      } else if (st && st.status === 'ready' && !(mins && st.phase !== 'focus')) {
        const duration = st.phase === 'focus' && mins ? mins * 60 : st.remaining;
        next = withTask({ ...st, duration, remaining: duration, status: 'running', ends_at: now + duration * 1000, started_at: now, ...(st.phase === 'focus' && mins ? { focus_len: mins * 60 } : {}) });
      } else {
        partial = focusedSoFar(st, now);
        const duration = mins ? mins * 60 : cfg.focus;
        const round = !st || st.habit_id ? 1 : st.phase === 'focus' ? st.round : st.phase === 'long' ? 1 : st.round + 1;
        next = withTask({ id: st?.id || uid(), task_id: st?.task_id || null, phase: 'focus', round, duration, focus_len: duration, status: 'running', ends_at: now + duration * 1000, remaining: duration, started_at: now });
      }
    } else if (!st) {
      if (action === 'stop') return focusState(env);
      throw new InputError('Kein Fokus aktiv');
    } else if (action === 'pause') {
      if (st.status !== 'running') return focusState(env);
      next = { ...st, status: 'paused', remaining: left(st, now), ends_at: null };
    } else if (action === 'resume') {
      if (st.status !== 'paused') return focusState(env);
      next = { ...st, status: 'running', ends_at: now + st.remaining * 1000 };
    } else if (action === 'skip') {
      partial = focusedSoFar(st, now);
      next = nextState(st, cfg, now);
    } else if (action === 'stop') {
      partial = focusedSoFar(st, now);
      next = null;
    } else if (action === 'task') {
      next = withTask(st);
    }
    if (await cas(env, raw, next)) {
      if (partial) await logFocus(env, st, partial, false, now);
      if (next !== st) await syncLive(env, next);
      return focusState(env);
    }
  }
  throw new Error('Bitte nochmal versuchen');
}

/** Cron (every minute): if the running phase ends within the next minute, wait for it and process it
 *  to the second – the notification then arrives right on time instead of up to a minute late. */
export async function focusCron(env, deliver) {
  const st = await getFocus(env);
  if (!st || st.status !== 'running') return;
  const wait = st.ends_at - Date.now();
  if (wait > 61000) return;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  await advanceIfDue(env, deliver);
}
