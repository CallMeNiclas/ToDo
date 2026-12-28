// Habits: daily or weekly, kinds: check (tick), number (enter the day's total), focus (minutes with the timer), sleep (minutes, from Apple Health: src/health.js).
// They are separate from tasks and never count as completed tasks. The rules live in public/js/habits.js.
import { getSetting, setSetting, InputError, uid } from './tasks.js';
import { localNow, addDays, isoWeekday, DATE_RE, TIME_RE } from './time.js';
import { LOG_DAYS, quota, habitState, breakOn, goalOn, met, round, periodOf, countedPeriods, doneStarts, lastPeriods, runs, guessIcon, addsUp, quickAmounts, hm, minOf, nightOf, nightOfNote } from '../public/js/habits.js';
import { bedMoved, byHand } from './health.js';
import { HABIT_ICONS } from '../public/js/rules.js';

const LATE_MIN = 30; // a reminder missed by more than this is dropped
const nf = (n) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(n);

function rowToHabit(r) {
  return {
    id: r.id, name: r.name, icon: r.icon, category: r.category, color: r.color, kind: r.kind, period: r.period,
    goals: JSON.parse(r.goals), unit: r.unit, times: JSON.parse(r.times), days: JSON.parse(r.days), focus_min: r.focus_min,
    in_today: !!r.in_today, sort: r.sort, start_day: r.start_day, run: r.run, run_end: r.run_end, best: r.best ?? null, opts: JSON.parse(r.opts || '{}'), breaks: [], log: {},
  };
}
const fill = (habits, rows) => {
  const by = new Map(habits.map((h) => [h.id, h]));
  for (const r of rows) { const h = by.get(r.habit_id); if (h) h.log[r.day] = r.note ? [r.value, r.done_at, r.note] : [r.value, r.done_at]; }
  return habits;
};

// on its own and not in the batch: right after a deploy the table may be missing for some seconds, the habits must still arrive
const breakRows = (env) => env.DB.prepare('SELECT kind, from_day, to_day, habits, created_at FROM habit_breaks ORDER BY kind = \'day\', created_at, rowid').all().then((r) => r.results.map((b) => ({ ...b, night: nightAt(env, b.created_at) })), (e) => { console.error('habit breaks', e); return []; });
const nightAt = (env, iso) => { const n = localNow(env.TIMEZONE, new Date(iso)); return nightOf(n.date, n.time); };
/** Hands every habit its part of the breaks (src/breaks.js). A goal for sleep counts from the first night after it was entered: the one before is over. */
const withBreaks = (habits, rows) => {
  for (const r of rows) { const own = JSON.parse(r.habits); for (const h of habits) { if (r.kind === 'day' && !(h.id in own)) continue; const goal = h.id in own ? own[h.id] : 0; h.breaks.push({ from: goal && h.kind === 'sleep' && r.night > r.from_day ? r.night : r.from_day, to: r.to_day, kind: r.kind, goal }); } }
  return habits;
};

/** All habits with the entries of the last five weeks. */
export async function listHabits(env, today = localNow(env.TIMEZONE).date) {
  const [[items, days], breaks] = await Promise.all([env.DB.batch([
    env.DB.prepare('SELECT * FROM habit_items WHERE archived = 0 ORDER BY sort, created_at'),
    env.DB.prepare('SELECT habit_id, day, value, done_at, note FROM habit_days WHERE day > ?').bind(addDays(today, -LOG_DAYS)),
  ]), breakRows(env)]);
  const list = withBreaks(fill(items.results.map(rowToHabit), days.results), breaks);
  for (const [i, h] of list.entries()) if (items.results[i].best === null) h.best = await refreshRun(env, h.id); // only once, for habits from before the column
  return list;
}
/** One habit; full = with every entry ever made. */
async function getHabit(env, id, { full = false } = {}) {
  const [r, days, breaks] = await Promise.all([
    env.DB.prepare('SELECT * FROM habit_items WHERE id = ? AND archived = 0').bind(id).first(),
    env.DB.prepare('SELECT * FROM habit_days WHERE habit_id = ? AND day > ?').bind(id, full ? '' : addDays(localNow(env.TIMEZONE).date, -LOG_DAYS)).all(),
    breakRows(env),
  ]);
  if (!r) throw new InputError('Habit nicht gefunden');
  const h = withBreaks(fill([rowToHabit(r)], days.results), breaks)[0];
  if (full) h.focus = Object.fromEntries(days.results.map((d) => [d.day, d.focus_sec || 0]));
  return h;
}
/** Works out the streak and the longest one from all entries of `h` and gives the statement that stores them. */
function runStmt(env, h) {
  const { run, end, best } = runs(h, doneStarts(h));
  Object.assign(h, { run, run_end: end, best });
  return env.DB.prepare('UPDATE habit_items SET run = ?, run_end = ?, best = ? WHERE id = ?').bind(run, end, best, h.id);
}
/** Refreshes the stored streak and the longest one from all entries. */
export async function refreshRun(env, id) {
  const h = await getHabit(env, id, { full: true });
  await runStmt(env, h).run();
  return h.best;
}
/** A habit read in full, as it goes to the app: with the entries of the last five weeks. */
function recent(env, { focus: _, ...h }) {
  const since = addDays(localNow(env.TIMEZONE).date, -LOG_DAYS);
  return { ...h, log: Object.fromEntries(Object.entries(h.log).filter(([d]) => d > since)) };
}

function clean(env, input, old) {
  const c = {};
  const has = (k) => input[k] !== undefined;
  if (!old || has('name')) {
    c.name = String(input.name || '').trim().slice(0, 60);
    if (!c.name) throw new InputError('Bitte einen Namen eingeben');
  }
  if (has('icon')) { if (!/^[a-zA-Z]{2,20}$/.test(input.icon)) throw new InputError('Icon ungültig'); c.icon = input.icon; }
  if (has('category')) c.category = String(input.category || '').trim().slice(0, 30);
  if (has('color')) { if (!/^#[0-9a-f]{6}$/i.test(input.color)) throw new InputError('Farbe ungültig'); c.color = input.color; }
  if (has('kind')) { if (!['check', 'number', 'focus', 'sleep'].includes(input.kind)) throw new InputError('Art ungültig'); c.kind = input.kind; }
  if (has('period')) { if (!['day', 'week'].includes(input.period)) throw new InputError('Rhythmus ungültig'); c.period = input.period; }
  if (has('unit')) c.unit = String(input.unit || '').trim().slice(0, 20);
  if (has('times')) {
    if (!Array.isArray(input.times) || input.times.some((t) => !TIME_RE.test(t))) throw new InputError('Erinnerung als HH:MM angeben');
    c.times = [...new Set(input.times)].sort().slice(0, 8);
  }
  if (has('days')) c.days = [...new Set((input.days || []).map(Number).filter((d) => d >= 1 && d <= 7))].sort();
  if (c.days?.length === 7) c.days = [];
  if (has('focus_min')) {
    c.focus_min = input.focus_min ? Math.round(Number(input.focus_min)) : null;
    if (c.focus_min !== null && !(c.focus_min >= 1 && c.focus_min <= 180)) throw new InputError('Fokuszeit: 1–180 Minuten');
  }
  if (has('in_today')) c.in_today = input.in_today ? 1 : 0;
  if (has('opts')) {
    const o = input.opts || {}, time = (k) => { if (!TIME_RE.test(o[k])) throw new InputError('Uhrzeit als HH:MM angeben'); return o[k]; };
    c.opts = { ...old?.opts };
    if (o.add !== undefined) c.opts.add = !!o.add; // entries come on top (rule: addsUp)
    if (o.widget !== undefined) c.opts.widget = !!o.widget; // on top of the iPhone widget „Heute“, for all kinds; unset = yes
    if ((old?.kind || c.kind) === 'sleep') {
      for (const k of ['wake', 'wake_we']) if (o[k] !== undefined) c.opts[k] = time(k);
      if (o.remind !== undefined) c.opts.remind = [0, 15, 30, 45, 60, 90].includes(+o.remind) ? +o.remind : 30;
      if (o.cal !== undefined) c.opts.cal = !!o.cal;
    } else if (o.sync !== undefined) {
      if (!o.sync) { delete c.opts.sync; delete c.opts.sync_from; } else {
        if (!c.opts.sync) c.opts.sync_from = localNow(env.TIMEZONE).date; // days before stay as they were entered
        c.opts.sync = time('sync');
      }
    }
  }
  return c;
}
const SLEEP_GOAL = 450, SLEEP_WE = 510;
/** What a new goal looks like in `goals` (without its start day). */
function newGoal(input, kind, period, old) {
  if (kind !== 'sleep') {
    const goal = cleanGoal(input, kind, period), own = input.goal_we === undefined ? old?.we : input.goal_we;
    const we = own && goal && kind !== 'check' && period === 'day' ? cleanGoal({ goal: own }, kind, period) : 0; // daily numbers and focus can have a goal for the weekend
    return we && we !== goal ? { goal, we } : { goal };
  }
  const min = (v, d) => { const n = Math.round(Number(v ?? d)); if (!(n >= 240 && n <= 720)) throw new InputError('Schlaf-Ziel: 4 bis 12 Stunden'); return n; };
  return { goal: min(input.goal, old?.goal ?? SLEEP_GOAL), we: min(input.goal_we, old?.we ?? SLEEP_WE) };
}
function cleanGoal(input, kind, period) {
  const g = input.goal === undefined || input.goal === null || input.goal === '' ? null : parseNumber(input.goal);
  if (kind === 'check') {
    if (period === 'day') return 1;
    if (g === null || !(g >= 1 && g <= 7)) throw new InputError('Wie oft pro Woche? 1–7×');
    return Math.round(g);
  }
  if (kind === 'number') return g === null ? 0 : g; // 0 = only write it down
  if (g === null || !(g >= 1 && g <= 3000)) throw new InputError('Fokus-Ziel: 1–3000 Minuten');
  return Math.round(g);
}
/** „6.900“, „6900“, „7,5“ or a number. */
export function parseNumber(v) {
  if (typeof v === 'number') { if (Number.isFinite(v) && v >= 0 && v < 1e9) return round(v); throw new InputError('Zahl ungültig'); }
  let s = String(v ?? '').trim().replace(/\s/g, '');
  s = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s) || +s >= 1e9) throw new InputError('Bitte eine Zahl eingeben');
  return round(+s);
}

const slotNow = (env) => { const n = localNow(env.TIMEZONE); return `${n.date}T${n.time}`; };
const store = (k, v) => (['times', 'days', 'opts'].includes(k) ? JSON.stringify(v) : v);

export async function createHabit(env, input) {
  const today = localNow(env.TIMEZONE).date;
  const c = { kind: 'check', period: 'day', ...clean(env, input) };
  if (c.kind === 'sleep') {
    if (await env.DB.prepare("SELECT 1 FROM habit_items WHERE kind = 'sleep' AND archived = 0").first()) throw new InputError('Schlaf gibt es schon');
    Object.assign(c, { period: 'day', times: [], days: [], focus_min: null, icon: c.icon || 'moon', opts: { wake: '06:45', wake_we: '08:30', remind: 30, cal: true, ...c.opts } });
  }
  c.goals = JSON.stringify([{ from: periodOf(c, today), ...newGoal(input, c.kind, c.period) }]);
  const max = await env.DB.prepare('SELECT COALESCE(MAX(sort), 0) AS n, SUM(archived = 0) AS open FROM habit_items').first();
  if (max.open >= 30) throw new InputError('Höchstens 30 Habits');
  Object.assign(c, { id: uid(), icon: c.icon || guessIcon(c.name) || 'habits', sort: max.n + 1, start_day: today, last_slot: slotNow(env) });
  const keys = Object.keys(c);
  await env.DB.prepare(`INSERT INTO habit_items (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).bind(...keys.map((k) => store(k, c[k]))).run();
  if (c.kind === 'sleep') await bedMoved(env);
  return getHabit(env, c.id);
}

export async function updateHabit(env, id, input) {
  if (input.archived === false) await env.DB.prepare('UPDATE habit_items SET archived = 0 WHERE id = ?').bind(id).run();
  const h = await getHabit(env, id, { full: true });
  const c = clean(env, input, h);
  const used = Object.keys(h.log).length > 0;
  if (h.kind === 'sleep') for (const k of ['times', 'days', 'focus_min', 'period', 'unit']) delete c[k]; // has its own reminder (src/health.js)
  if ((c.kind === 'sleep') !== (h.kind === 'sleep') && c.kind) throw new InputError('Schlaf lässt sich nicht umwandeln');
  if (used && ((c.kind && c.kind !== h.kind) || (c.period && c.period !== h.period))) throw new InputError('Art und Rhythmus stehen fest, sobald es Einträge gibt');
  const kind = c.kind || h.kind, period = c.period || h.period, now = localNow(env.TIMEZONE), today = now.date;
  if (input.goal !== undefined || input.goal_we !== undefined || c.kind || c.period) {
    const last = h.goals.at(-1), sleep = kind === 'sleep';
    const goal = newGoal(sleep ? input : { ...input, goal: input.goal ?? last.goal }, kind, period, last);
    const from = sleep ? nightOf(today, now.time) : periodOf({ period }, today); // sleep: from the coming night on
    // a new goal counts from today (or this week) on; without entries there is no history to keep
    const old = used ? h.goals.filter((g) => g.from < from) : [];
    if (!old.length || old.at(-1).goal !== goal.goal || old.at(-1).we !== goal.we) old.push({ from: old.length ? from : periodOf({ period }, h.start_day), ...goal });
    c.goals = JSON.stringify(old);
  }
  if (c.times || c.days) c.last_slot = slotNow(env); // times that are already over today do not fire
  const keys = Object.keys(c);
  if (keys.length) await env.DB.prepare(`UPDATE habit_items SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ?`).bind(...keys.map((k) => store(k, c[k])), id).run();
  if (c.goals) await refreshRun(env, id);
  if (kind === 'sleep' && (c.goals || c.opts)) await bedMoved(env);
  return getHabit(env, id);
}

/** Removed from the app; the entries stay in the database so it can be undone. */
export async function deleteHabit(env, id) {
  const r = await env.DB.prepare('UPDATE habit_items SET archived = 1 WHERE id = ? AND archived = 0').bind(id).run();
  if (!r.meta.changes) throw new InputError('Habit nicht gefunden');
  return { ok: true, id };
}
export async function sortHabits(env, ids) {
  await env.DB.batch(ids.slice(0, 50).map((id, i) => env.DB.prepare('UPDATE habit_items SET sort = ? WHERE id = ?').bind(i + 1, String(id))));
  return listHabits(env);
}

const dayDone = (h, day, value) => (h.period === 'week' ? value > 0 : met(value, goalOn(h, day)));
/** When the goal of `day` was reached with the new value: as before if it already was, now if it is today, else unknown. */
function doneAt(env, h, day, value) {
  const old = h.log[day] || [0, null];
  if (!dayDone(h, day, value)) return null;
  return dayDone(h, day, old[0]) ? old[1] : day === localNow(env.TIMEZONE).date ? new Date().toISOString() : null;
}
/** Entries before the first day: the habit began earlier. */
function startStmts(env, h, day) {
  if (day >= h.start_day) return [];
  h.start_day = day;
  h.goals[0].from = periodOf(h, day);
  return [env.DB.prepare('UPDATE habit_items SET start_day = ?, goals = ? WHERE id = ?').bind(day, JSON.stringify(h.goals), h.id)];
}
/** Writes one day of a habit read in full, with its streaks, and returns the habit as it goes to the app. */
/** `was` = [value, note] this entry builds on: if someone else was faster, nothing is written to the day and the answer is null. */
async function writeDay(env, h, day, value, focusSec, note = null, was = null) {
  const at = doneAt(env, h, day, value), stmts = [];
  if (!value && !focusSec) {
    delete h.log[day];
    stmts.push(env.DB.prepare(`DELETE FROM habit_days WHERE habit_id = ? AND day = ?${was ? ' AND value = ? AND note IS ?' : ''}`).bind(h.id, day, ...(was || [])));
  } else {
    h.log[day] = note ? [value, at, note] : [value, at];
    stmts.push(env.DB.prepare(`INSERT INTO habit_days (habit_id, day, value, focus_sec, done_at, note) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(habit_id, day) DO UPDATE SET value = excluded.value, focus_sec = excluded.focus_sec, done_at = excluded.done_at, note = excluded.note${was ? ' WHERE value = ? AND note IS ?' : ''}`).bind(h.id, day, value, focusSec, at, note, ...(was || [])));
  }
  const [r] = await env.DB.batch([...stmts, ...startStmts(env, h, day), runStmt(env, h)]);
  return was && !r.meta.changes ? null : recent(env, h);
}
/** Entries from Apple Health, several days at once: [{ day, value, note }]. */
export async function writeHealth(env, h, list) {
  if (!list.length) return;
  await env.DB.batch([...list.map(({ day, value, note }) => env.DB.prepare(`INSERT INTO habit_days (habit_id, day, value, done_at, note) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(habit_id, day) DO UPDATE SET value = excluded.value, done_at = excluded.done_at, note = excluded.note`).bind(h.id, day, value, doneAt(env, h, day, value), note)),
    ...startStmts(env, h, list.map((x) => x.day).sort()[0])]);
  await refreshRun(env, h.id);
}

/** Enters the value of a day (default today): 1/0 for a tick, the day's total for a number, minutes for focus.
 *  `add` instead of value = this much on top (below zero takes it back); with a `key` an entry that is sent twice counts once. */
export async function logHabit(env, id, { day, value, start, end, add, key } = {}) {
  const today = localNow(env.TIMEZONE).date;
  day ||= today;
  if (!DATE_RE.test(day) || day > today || day < addDays(today, -366)) throw new InputError('Tag ungültig');
  if (add !== undefined && add !== null && add !== '') {
    for (let tries = 5; ; tries--) { // taps in the widget and the app may arrive at the same moment
      const h = await getHabit(env, id, { full: true });
      if (h.kind !== 'number') throw new InputError('Dazuzählen geht nur bei Zahlen');
      const [old = 0, , note = null] = h.log[day] || [], keys = note?.startsWith('+') ? note.slice(1).split(',') : [];
      if (keys.includes(key)) return recent(env, h);
      const n = typeof add === 'number' && add < 0 ? -parseNumber(-add) : parseNumber(add), sum = Math.max(0, round(old + n));
      if (/^\w{6,20}$/.test(key || '')) keys.push(key);
      const done = await writeDay(env, h, day, sum, h.focus[day] || 0, ['health', 'm'].includes(note) ? 'm' : keys.length ? '+' + keys.slice(-12).join(',') : null, tries && (sum || h.log[day]) ? [old, note] : null);
      if (done) return done;
    }
  }
  const h = await getHabit(env, id, { full: true });
  if (h.kind === 'sleep') return logNight(env, h, day, { value, start, end });
  if (value === undefined || value === null || value === '') throw new InputError('Wert fehlt'); // 0 deletes, nothing must not
  const v = h.kind === 'check' ? (value && value !== '0' ? 1 : 0) : parseNumber(value);
  // changed by hand after Health had raised it: that is the last word (src/health.js)
  return writeDay(env, h, day, v, h.focus[day] || 0, ['health', 'm'].includes(h.log[day]?.[2]) ? 'm' : null);
}
/** A night corrected by hand (watch not worn or empty); value 0 = back to what Health says. */
async function logNight(env, h, day, { value, start, end }) {
  const known = env.DB.prepare("SELECT value, span FROM health_days WHERE kind = 'sleep' AND day = ?").bind(day);
  if (value === 0) {
    const r = await known.first();
    return writeDay(env, h, day, r?.value || 0, 0, r?.span || null);
  }
  if (!TIME_RE.test(start) || !TIME_RE.test(end)) throw new InputError('Bitte beide Uhrzeiten angeben');
  const min = (minOf(end) - minOf(start) + 1440) % 1440;
  if (min < 30 || min > 960) throw new InputError('Die Nacht muss zwischen 30 Minuten und 16 Stunden lang sein');
  const v = byHand({ start, end }, await known.first());
  return writeDay(env, h, day, v.value, 0, v.note);
}

/** A focus round for this habit is over. A finished timer ticks a check habit, a focus habit collects minutes. */
export async function addHabitFocus(env, id, seconds, completed, at = new Date()) {
  const day = localNow(env.TIMEZONE, at).date;
  const h = await getHabit(env, id, { full: true }).catch(() => null); // deleted while the timer ran
  if (!h) return null;
  const sec = (h.focus[day] || 0) + Math.round(seconds), old = h.log[day]?.[0] || 0;
  return writeDay(env, h, day, h.kind === 'focus' ? Math.max(old, round(sec / 60)) : h.kind === 'check' && completed ? 1 : old, sec, h.log[day]?.[2] || null);
}

/** „Später“ on a reminder: once more in an hour. */
export async function snoozeHabit(env, id, minutes = 60) {
  const m = Math.min(720, Math.max(5, Math.round(Number(minutes) || 60)));
  await env.DB.prepare('UPDATE habit_items SET snooze_at = ? WHERE id = ?').bind(new Date(Date.now() + m * 60000).toISOString(), id).run();
  return { ok: true };
}

// ---------------------------------------------------------------- iPhone widget (ios/Widgets/HabitWidget.swift only draws this)
// Same rules as the card in „Heute“: todayHabits, habDone, habSub and habRing in public/js/app.js.
const WD = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const widgetIcon = (h) => (h.icon === 'glass' ? 'drop' : HABIT_ICONS.includes(h.icon) ? h.icon : 'habits');
/** The water glass comes in five heights (`glass` 0–4); apps before build 130 do not know it and show the drop. */
const widgetGlass = (h, st) => (h.icon !== 'glass' ? {} : { glass: st.done ? 4 : st.goal && st.value ? Math.min(3, Math.max(1, Math.round((st.value / st.goal) * 4))) : 0 });
const isDone = (h, st) => st.done || (h.period === 'week' && h.kind === 'check' && st.dayValue > 0);
const inToday = (h, st, day) => h.in_today && !st.rest && (h.period === 'day' || st.dayValue > 0 || (!st.done && (!h.days.length || h.days.includes(isoWeekday(day)))));

/** Ring (0–1), done and the small line of a habit. */
function widgetFace(h, day, tz) {
  const st = habitState(h, day), week = h.period === 'week', done = isDone(h, st);
  const at = st.at ? ' ' + localNow(tz, new Date(st.at)).time : '', u = h.kind === 'focus' ? ' Min.' : h.unit && h.unit !== h.name ? ' ' + h.unit : '';
  const sub = h.kind === 'sleep' ? (st.done ? `${hm(st.value)} h geschafft` : st.value ? `${hm(st.value)} von ${hm(st.goal)} h` : 'noch keine Daten') : h.kind === 'check' ? (week ? `Woche: ${st.value}/${st.goal}` : done ? 'erledigt' + at : h.focus_min ? `${h.focus_min} Min. Fokus` : 'offen')
    : !st.goal ? (st.done ? nf(week ? st.value : st.dayValue) + u : week ? 'diese Woche' : 'offen')
      : st.done ? (h.kind === 'number' ? `${nf(st.value)} geschafft` : 'erledigt' + at)
        : h.kind === 'focus' ? `noch ${nf(Math.ceil(st.left))} Min.` : `noch ${nf(st.left)}`;
  return { p: st.done ? 1 : st.goal ? Math.min(1, round(st.value / st.goal)) : 0, done, sub };
}
/** Tiles for `day`. `flip` = how a habit to tick looks right after the tap, before the server has answered. */
export function widgetHabits(list, day, tz) {
  // last night comes last: nothing to do about it any more, the widget does not count it either
  return [...list.filter((h) => h.kind !== 'sleep'), ...list.filter((h) => h.kind === 'sleep')].map((h) => [h, habitState(h, day)]).filter(([h, st]) => inToday(h, st, day)).map(([h, st]) => ({
    id: h.id, name: h.name, icon: widgetIcon(h), color: h.color, kind: h.kind, focus_min: h.focus_min || null, widget: h.opts.widget !== false, ...widgetGlass(h, st), ...widgetFace(h, day, tz),
    flip: h.kind === 'check' ? widgetFace({ ...h, log: { ...h.log, [day]: [st.dayValue ? 0 : 1, null] } }, day, tz) : null,
  }));
}
/** The water widget (ios/Widgets/WaterWidget.swift): the habit with the glass, else one that sounds like water. null = there is none. */
export function widgetWater(list, day) {
  const nums = list.filter((h) => h.kind === 'number'), h = nums.find((x) => x.icon === 'glass') || nums.find((x) => /wasser|trinken/i.test(x.name));
  if (!h) return null;
  const st = habitState(h, day), week = h.period === 'week', u = h.unit && h.unit !== h.name ? ' ' + h.unit : '', short = /^liter$/i.test(h.unit) ? ' l' : u;
  const goal = (unit) => (st.goal ? `von ${nf(st.goal)}${unit}` : unit.trim() || (week ? 'diese Woche' : 'heute'));
  return {
    id: h.id, title: /wasser/i.test(h.name) ? 'Wasser' : h.name, p: st.goal ? Math.min(1, round(st.value / st.goal)) : st.value ? 0.5 : 0, done: !!st.goal && st.done,
    v: st.value, value: nf(st.value), goal: goal(u), goal_short: goal(short),
    streak: st.streak ? `${st.streak} ${week ? (st.streak === 1 ? 'Woche' : 'Wochen') : st.streak === 1 ? 'Tag' : 'Tage'}` : null,
    add: quickAmounts(h, st.goal).map((n) => ({ n, t: nf(n) })),
  };
}
/** Course of one habit for the large widget: a number with a goal if there is one, else focus time, else the first to tick. */
export function widgetChart(list, day) {
  const rank = (h) => (h.period === 'week' ? 4 : 0) + (h.kind === 'number' ? (goalOn(h, day) ? 0 : 2) : h.kind === 'focus' ? 1 : 3);
  const h = list.filter((x) => x.in_today && x.kind !== 'sleep' && !habitState(x, day).rest).sort((a, b) => rank(a) - rank(b))[0];
  if (!h) return null;
  const week = h.period === 'week', dots = h.kind === 'check' && !week, st = habitState(h, day);
  const all = lastPeriods(h, day, week ? 5 : 7), max = Math.max(st.goal, ...all.map((x) => x.value)) || 1, known = all.filter((x) => !x.off && !x.pause);
  const u = h.kind === 'focus' ? 'Min.' : h.kind === 'check' ? '' : h.unit && h.unit !== h.name ? h.unit : '';
  return {
    name: h.name, icon: widgetIcon(h), ...widgetGlass(h, st), color: h.color, dots,
    value: nf(dots ? known.filter((x) => x.done).length : st.value),
    goal: dots ? `von ${known.length} ${known.length === 1 ? 'Tag' : 'Tagen'}` : [st.goal ? `von ${nf(st.goal)}` : '', u, week ? 'diese Woche' : ''].filter(Boolean).join(' '),
    streak: st.streak ? `${st.streak} ${week ? (st.streak === 1 ? 'Woche' : 'Wochen') : st.streak === 1 ? 'Tag' : 'Tage'}` : null,
    line: st.goal && !dots ? round(st.goal / max) : null,
    bars: all.map((x) => ({ label: week ? `${+x.start.slice(8)}.${+x.start.slice(5, 7)}.` : WD[isoWeekday(x.start)], v: round(x.value / max), done: x.done, now: x.current, off: x.off || x.pause })), // a resting day looks like one before the start
  };
}

// ---------------------------------------------------------------- reminders
const unit = (h) => (h.kind === 'focus' ? 'Min.' : h.unit);
/** Text of a reminder; nth = which one of today's reminders this is. */
function reminderText(h, st, nth = 1) {
  const week = h.period === 'week', span = week ? 'diese Woche' : 'heute';
  const u = h.unit && h.unit !== h.name ? ' ' + h.unit : '';
  if (addsUp(h) && st.goal > 0) return { title: `${h.name}: noch ${nf(st.left)}${u}`, body: st.value ? `${week ? 'Diese Woche' : 'Heute'}: ${nf(st.value)} von ${nf(st.goal)}${u}` : `${week ? 'Diese Woche' : 'Heute'} noch nichts eingetragen` };
  if (h.kind === 'number' && st.goal > 0) {
    if (!st.value) return { title: h.name, body: `Wie viele sind es bis jetzt? Ziel: ${nf(st.goal)}${u}` };
    return { title: `${h.name}: noch ${nf(st.left)}`, body: `${week ? 'Diese Woche' : 'Letzter Stand'}: ${nf(st.value)} von ${nf(st.goal)}` };
  }
  if (h.kind === 'number') return { title: h.name, body: `${week ? 'Diese Woche' : 'Heute'} noch nicht eingetragen` };
  if (h.kind === 'focus') return { title: h.name, body: `${nf(Math.ceil(st.left))} ${unit(h)} Fokus ${span} noch offen` };
  if (week) return { title: h.name, body: `${st.value} von ${st.goal} diese Woche` };
  return { title: h.name, body: `Heute noch offen${nth > 1 ? ` · ${nth}. Erinnerung` : ''}` };
}
/** Still something to do today? Not during a break; a weekly habit is quiet for the day after an entry. */
const isOpen = (h, st) => !st.done && !st.rest && !(h.period === 'week' && st.dayValue > 0);

/** Cron (every minute): remind at the chosen times, only while the goal is open. */
export async function habitCron(env, deliver, log, at = new Date()) {
  const now = localNow(env.TIMEZONE, at), iso = at.toISOString();
  const { results } = await env.DB.prepare("SELECT id, times, days, last_slot, snooze_at FROM habit_items WHERE archived = 0 AND (times != '[]' OR snooze_at IS NOT NULL)").all();
  const due = [];
  for (const r of results) {
    const days = JSON.parse(r.days), times = days.length && !days.includes(isoWeekday(now.date)) ? [] : JSON.parse(r.times).filter((t) => t <= now.time);
    const slot = times.length ? `${now.date}T${times.at(-1)}` : '';
    if (slot > r.last_slot) {
      // claim it first: overlapping cron runs never remind twice
      const c = await env.DB.prepare('UPDATE habit_items SET last_slot = ?, snooze_at = NULL WHERE id = ? AND last_slot = ?').bind(slot, r.id, r.last_slot).run();
      const late = minOf(now.time) - minOf(times.at(-1));
      if (c.meta.changes && late <= LATE_MIN) due.push([r.id, times.length]);
    } else if (r.snooze_at && r.snooze_at <= iso) {
      const c = await env.DB.prepare('UPDATE habit_items SET snooze_at = NULL WHERE id = ? AND snooze_at = ?').bind(r.id, r.snooze_at).run();
      if (c.meta.changes) due.push([r.id, 1]);
    }
  }
  await Promise.all(due.map(async ([id, nth]) => {
    const h = await getHabit(env, id), st = habitState(h, now.date);
    if (!isOpen(h, st)) return;
    const t = reminderText(h, st, nth);
    const res = await deliver(env, { ...t, tag: 'habit-' + id, path: '/#/habits/' + id, habitId: id, category: { check: 'HABIT_CHECK', number: 'HABIT_NUMBER', add: 'HABIT_ADD', focus: 'HABIT_FOCUS' }[addsUp(h) ? 'add' : h.kind] });
    await log(env, 'Habit: ' + t.title, res);
    if (!res.ok && res.retryable) await env.DB.prepare('UPDATE habit_items SET snooze_at = ? WHERE id = ? AND snooze_at IS NULL').bind(new Date(at.getTime() + 3 * 60000).toISOString(), id).run();
  }));
}

// ---------------------------------------------------------------- suggestions
const WDL = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const keyOf = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const plain = (title) => title.replace(/^[^\p{L}\p{N}„"]+/u, '').trim();

/** A task that looks like a habit: repeats daily or weekly, was created 3× in two weeks or moved 3×. One at a time. */
export async function suggestHabit(env) {
  const today = localNow(env.TIMEZONE).date;
  const no = JSON.parse((await getSetting(env, 'habit_no')) || '{"keys":[],"day":""}');
  if (no.day === today) return null; // one „Nein danke“ is enough for a day
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const [open, twice, habits] = await env.DB.batch([
    env.DB.prepare('SELECT id, title, due_date, due_time, recurrence, postponed FROM tasks WHERE completed_at IS NULL AND parent_id IS NULL AND (recurrence IS NOT NULL OR postponed >= 3)'),
    env.DB.prepare('SELECT title, COUNT(*) AS n FROM tasks WHERE created_at >= ? AND parent_id IS NULL AND recurrence IS NULL GROUP BY lower(trim(title)) HAVING COUNT(*) >= 3').bind(since),
    env.DB.prepare('SELECT name FROM habit_items WHERE archived = 0'),
  ]);
  const taken = [...no.keys.filter((k) => !k.startsWith('break:')), ...habits.results.map((h) => keyOf(h.name))].filter(Boolean);
  const list = [];
  const add = (title, score, text, preset, tasks) => {
    const name = plain(title), key = keyOf(title);
    if (!key || name.length > 40 || taken.some((k) => key === k || ` ${key} `.includes(` ${k} `))) return;
    list.push({ key, title, name, score: score + (guessIcon(name) ? 10 : 0), text: `„${name}“ ${text}`, preset: { name, ...preset }, tasks });
  };
  for (const t of open.results) {
    const r = t.recurrence ? JSON.parse(t.recurrence) : null;
    const times = t.due_time ? [t.due_time] : [];
    if (r && r.interval === 1 && r.freq === 'day') add(t.title, 4, 'steht jeden Tag als Todo da. Lieber als Habit mit Verlauf?', { period: 'day', goal: 1, times }, [t.id]);
    else if (r && r.interval === 1 && r.freq === 'week') {
      const days = r.days?.length ? r.days : t.due_date ? [isoWeekday(t.due_date)] : [];
      const when = days.length === 1 ? 'jeden ' + WDL[days[0]] : days.length ? 'jede Woche (' + days.map((d) => WD[d]).join(', ') + ')' : 'jede Woche';
      add(t.title, 3, `steht ${when} als Todo da. Lieber als Habit mit Verlauf?`, { period: 'week', goal: Math.max(1, days.length), days, times }, [t.id]);
    } else if (!r && t.postponed >= 3) add(t.title, 1, `hast du schon ${t.postponed}× verschoben. Vielleicht klappt es als Habit?`, { period: 'day', goal: 1, times }, [t.id]);
  }
  for (const t of twice.results) add(t.title, 5, `hast du in zwei Wochen ${t.n}× angelegt. Lieber als Habit mit Verlauf?`, { period: 'day', goal: 1, times: [] }, []);
  list.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'de'));
  if (!list.length) return null;
  const { score, ...s } = list[0];
  return s;
}
/** „Nein danke“: never suggest this one again. */
export async function dismissSuggestion(env, key) {
  const no = JSON.parse((await getSetting(env, 'habit_no')) || '{"keys":[],"day":""}');
  if (typeof key === 'string' && key && !no.keys.includes(key)) no.keys.push(key.slice(0, 200));
  if (!String(key).startsWith('break:')) no.day = localNow(env.TIMEZONE).date; // a holiday from the calendar is a different question (src/breaks.js)
  no.keys = no.keys.slice(-300);
  await setSetting(env, 'habit_no', JSON.stringify(no));
  return { ok: true };
}

// ---------------------------------------------------------------- statistics
/** Everything for the statistics page: all entries with their focus seconds. */
export async function habitStats(env) {
  const [[items, days], breaks] = await Promise.all([env.DB.batch([
    env.DB.prepare('SELECT * FROM habit_items WHERE archived = 0 ORDER BY sort, created_at'),
    env.DB.prepare('SELECT habit_id, day, value, focus_sec FROM habit_days ORDER BY day'),
  ]), breakRows(env)]);
  const habits = items.results.map((r) => { const { times, sort, focus_min, in_today, opts, ...h } = rowToHabit(r); return { ...h, focus: {} }; });
  const by = new Map(habits.map((h) => [h.id, h]));
  for (const r of days.results) {
    const h = by.get(r.habit_id);
    if (!h) continue;
    h.log[r.day] = [r.value];
    if (r.focus_sec) h.focus[r.day] = r.focus_sec;
  }
  return withBreaks(habits, breaks);
}

/** The habits page of the monthly review; null when nothing was tracked in that month. */
export function wrappedHabits(habits, ym, today) {
  const from = ym + '-01', to = addDays(addDays(from, 32).slice(0, 7) + '-01', -1);
  const inMonth = (d) => d.startsWith(ym);
  const list = [];
  let number = null, best = null, focus = 0, focusTop = null;
  for (const h of habits) {
    if (h.start_day > to) continue;
    const ps = countedPeriods(h, from, to, today).filter((p) => (h.period === 'week' ? inMonth(addDays(p.start, 3)) : true));
    if (!ps.length) continue;
    const done = ps.filter((p) => p.done);
    list.push({ name: h.name, icon: h.icon, period: h.period, done: done.length, n: ps.length });
    const { best: b } = runs(h, done.map((p) => p.start));
    const len = b * (h.period === 'week' ? 7 : 1);
    if (b > 1 && len > (best?.len || 0)) best = { len, n: b, unit: h.period === 'week' ? 'Wochen' : 'Tage', name: h.name };
    const total = round(Object.entries(h.log).reduce((a, [d, v]) => a + (inMonth(d) ? v[0] : 0), 0));
    if (h.kind === 'number' && goalOn(h, to) > 0 && total && !number) number = { name: h.name, unit: h.unit, total, done: done.length, n: ps.length, period: h.period };
    const sec = Object.entries(h.focus || {}).reduce((a, [d, s]) => a + (inMonth(d) ? s : 0), 0);
    focus += sec;
    if (sec > (focusTop?.sec || 0)) focusTop = { sec, name: h.name };
  }
  if (!list.some((x) => x.done) && !number) return null;
  list.sort((a, b) => b.done / b.n - a.done / a.n || b.done - a.done);
  return { list, number, best, focus_seconds: focus, focus_name: focusTop?.name || null };
}

/** Short view for Claude (MCP). */
export function habitView(h, today) {
  const st = habitState(h, today), week = h.period === 'week', q = quota(h, today), best = Math.max(h.best || 0, st.streak);
  const b = breakOn(h, today), until = b && (b.to ? `bis ${b.to}` : 'ohne Enddatum');
  const facts = { paused: b && b.goal === null ? until : undefined, own_goal: b?.goal ? `${{ holiday: 'Urlaub', sick: 'Krank', pause: 'Ausnahme' }[b.kind]}, ${until}` : undefined, goal_weekend: h.kind !== 'sleep' && h.goals.at(-1).we || undefined, longest_streak: best ? `${best} ${week ? 'Wochen' : 'Tage'}` : undefined, quota: q ? `${q.pct} % (${q.done} von ${q.n} ${week ? 'Wochen' : 'Tagen'})` : undefined };
  if (h.kind === 'sleep') {
    const g = h.goals.at(-1), n = nightOfNote(h.log[today]?.[2], st.value);
    return { id: h.id, name: h.name, kind: h.kind, source: 'Apple Health', last_night: st.value ? hm(st.value) : undefined, asleep: n?.start ? `${n.start}–${n.end}` : undefined, naps: n?.nap ? hm(n.nap) : undefined, goal: hm(st.goal), done: st.done, streak: `${st.streak} Tage`, ...facts, goal_minutes: g.goal, goal_weekend_minutes: g.we, wake: h.opts.wake, wake_weekend: h.opts.wake_we, bed_reminder_minutes: h.opts.remind };
  }
  return {
    id: h.id, name: h.name, category: h.category || undefined, kind: h.kind, period: h.period,
    value: st.value, goal: st.goal || undefined, unit: unit(h) || undefined, adds_up: addsUp(h) || undefined, done: st.done, streak: `${st.streak} ${week ? 'Wochen' : 'Tage'}`, ...facts,
    reminders: h.times.length ? h.times : undefined, days: h.days.length ? h.days : undefined, focus_min: h.focus_min || undefined,
    show_in_today: h.in_today ? undefined : false, show_in_widget: h.opts.widget === false ? false : undefined,
  };
}
