// „Urlaub & Pause“: for a span of days habits rest or have a goal of their own (rules: breakOn, weekGoal in public/js/habits.js).
// Each row of habit_breaks is one span. When two overlap the newer one wins, so „Krank“ in the middle of a holiday lies on top and
// the holiday goes on afterwards. A change to a running break counts from today: the row is cut and a new one follows it.
// Rows of the kind „day“ are something else: „Heute pausieren“ for a single habit. They lie on top of every span and touch no other habit.
import { getSetting, InputError, uid } from './tasks.js';
import { localNow, addDays, zonedToUtc, DATE_RE } from './time.js';
import { nightOf } from '../public/js/habits.js';
import { listEvents } from './google.js';
import { listHabits, parseNumber, refreshRun } from './habits.js';
import { bedMoved } from './health.js';

const KINDS = ['holiday', 'sick', 'pause'];
export const BACK_DAYS = 3; // a break can begin this many days ago, so that a lost streak is not saved weeks later
const covers = (r, day) => r.from_day <= day && (!r.to_day || day <= r.to_day);

const rowsOf = async (env) => (await env.DB.prepare("SELECT * FROM habit_breaks WHERE kind != 'day' ORDER BY created_at, rowid").all()).results.map((r) => ({ ...r, habits: JSON.parse(r.habits) }));
/** First day of a break that was cut by a change in between. */
function sinceOf(rows, row) {
  let from = row.from_day;
  for (let p = row; (p = rows.find((r) => r.kind === row.kind && r.to_day === addDays(from, -1)));) from = p.from_day;
  return from;
}
/** The running break first, then the planned ones: [{ id, kind, from, to, habits: { id: null | goal } }]. */
export async function listBreaks(env, today = localNow(env.TIMEZONE).date) {
  const rows = await rowsOf(env), now = rows.findLast((r) => covers(r, today));
  const list = [...(now ? [now] : []), ...rows.filter((r) => r.from_day > today).sort((a, b) => (a.from_day < b.from_day ? -1 : 1))];
  return list.map((r) => ({ id: r.id, kind: r.kind, from: sinceOf(rows, r), to: r.to_day, habits: r.habits }));
}

/** { habit id: null | goal } checked against the habits there are. */
function cleanHabits(list, input) {
  const out = {};
  for (const h of list) {
    const v = input?.[h.id];
    if (v === undefined) continue;
    if (v === null) { out[h.id] = null; continue; }
    const n = parseNumber(v), bad = (text) => { throw new InputError(`${h.name}: ${text}`); };
    if (h.kind === 'check' && h.period === 'day') bad('kann nur normal laufen oder pausieren');
    if (h.kind === 'check' && !(n >= 1 && n <= 7)) bad('1–7× pro Woche');
    if (h.kind === 'sleep' && !(n >= 240 && n <= 720)) bad('4 bis 12 Stunden');
    if (h.kind === 'focus' && !(n >= 1 && n <= 3000)) bad('1–3000 Minuten');
    if (!n) bad('Bitte ein Ziel eingeben');
    out[h.id] = h.kind === 'number' ? n : Math.round(n);
  }
  if (!Object.keys(out).length) throw new InputError('Wähle bei mindestens einem Habit Pause oder ein eigenes Ziel');
  return out;
}
const sameHabits = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

/** New break, or with an id a change to one: { id, kind, from, to, habits }. */
export async function saveBreak(env, input) {
  const today = localNow(env.TIMEZONE).date, [rows, list] = await Promise.all([rowsOf(env), listHabits(env, today)]);
  const old = input.id ? rows.find((r) => r.id === input.id) : null;
  if (input.id && !old) throw new InputError('Die Pause gibt es nicht mehr');
  const kind = input.kind ?? old?.kind ?? 'holiday', since = old && sinceOf(rows, old), from = input.from || since || today, same = from === since;
  let to = input.to === undefined ? old?.to_day ?? null : input.to || null;
  if (!KINDS.includes(kind)) throw new InputError('Art ungültig');
  if (!DATE_RE.test(from) || (to && !DATE_RE.test(to))) throw new InputError('Datum ungültig');
  if (!same && from < addDays(today, -BACK_DAYS)) throw new InputError(`Rückwirkend geht es höchstens ${BACK_DAYS} Tage`);
  if (from > addDays(today, 366) || (to && to > addDays(today, 366))) throw new InputError('Höchstens ein Jahr im Voraus');
  const habits = input.habits === undefined && old ? old.habits : cleanHabits(list, input.habits);
  // an open end stops where the next planned break begins
  const next = rows.filter((r) => r !== old && r.from_day > from && r.from_day > today).map((r) => r.from_day).sort()[0];
  if (next && !to) to = addDays(next, -1);
  const start = same ? old.from_day : from;
  if (to && to < start) throw new InputError('Das Ende liegt vor dem Anfang');

  const add = (day) => env.DB.prepare('INSERT INTO habit_breaks (id, kind, from_day, to_day, habits, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(uid(), kind, day, to, JSON.stringify(habits), new Date().toISOString());
  const cut = same ? today : from, sql = [];
  if (!old) sql.push(add(from));
  else if ((kind !== old.kind || !sameHabits(habits, old.habits)) && old.from_day < cut && old.from_day < today && (!to || to >= cut)) {
    // ill during a holiday: the holiday stays below and goes on once that is over
    if (!(kind === 'sick' && old.kind !== 'sick' && old.to_day)) sql.push(env.DB.prepare('UPDATE habit_breaks SET to_day = ? WHERE id = ?').bind(addDays(cut, -1), old.id));
    sql.push(add(cut));
  } else sql.push(env.DB.prepare('UPDATE habit_breaks SET kind = ?, from_day = ?, to_day = ?, habits = ? WHERE id = ?').bind(kind, start, to, JSON.stringify(habits), old.id));
  if (from > today) sql.push(env.DB.prepare('UPDATE habit_breaks SET to_day = ? WHERE to_day IS NULL AND from_day < ? AND id != ?').bind(addDays(from, -1), from, old?.id || ''));
  await env.DB.batch(sql);
  return changed(env, list, { ...habits, ...old?.habits });
}

/** Ends a break: the usual goals are back from today or from tomorrow on. One that has not begun yet is dropped. */
export async function endBreak(env, id, from = 'today') {
  const today = localNow(env.TIMEZONE).date, r = (await rowsOf(env)).find((x) => x.id === id);
  if (!r) throw new InputError('Die Pause gibt es nicht mehr');
  const last = from === 'tomorrow' ? today : addDays(today, -1);
  await (r.from_day > last || r.from_day > today ? env.DB.prepare('DELETE FROM habit_breaks WHERE id = ?').bind(id) : env.DB.prepare('UPDATE habit_breaks SET to_day = ? WHERE id = ?').bind(last, id)).run();
  return changed(env, await listHabits(env, today), r.habits);
}
/** „Heute pausieren“: one habit rests today, for sleep it is the night ahead. on = false takes it back. */
export async function pauseToday(env, id, on) {
  const now = localNow(env.TIMEZONE), list = await listHabits(env, now.date), h = list.find((x) => x.id === id);
  if (!h) throw new InputError('Habit nicht gefunden');
  const day = h.kind === 'sleep' ? nightOf(now.date, now.time) : now.date, key = `day:${id}:${day}`;
  await (on ? env.DB.prepare("INSERT OR REPLACE INTO habit_breaks (id, kind, from_day, to_day, habits, created_at) VALUES (?, 'day', ?, ?, ?, ?)").bind(key, day, day, JSON.stringify({ [id]: null }), new Date().toISOString())
    : env.DB.prepare('DELETE FROM habit_breaks WHERE id = ?').bind(key)).run();
  return changed(env, list, { [id]: null });
}
/** Streaks and the bedtime reminder depend on breaks. */
async function changed(env, list, habits) {
  const hit = list.filter((h) => h.id in habits || h.breaks.some((b) => b.goal !== 0)); // one that goes on as usual may have rested in a break below
  await Promise.all(hit.map((h) => refreshRun(env, h.id)));
  if (hit.some((h) => h.kind === 'sleep')) await bedMoved(env);
  const [breaks, after] = await Promise.all([listBreaks(env), listHabits(env)]);
  return { breaks, habits: after };
}

const HOLIDAY = /(^|[^\p{L}])(betriebsferien|betriebsurlaub|betriebsruhe|urlaub|ferien|vacation|holidays?)([^\p{L}]|$)/iu;
/** An all-day event of several days that looks like a holiday, running or about to begin: { key, title, from, to }. */
export async function suggestBreak(env) {
  const today = localNow(env.TIMEZONE).date, soon = addDays(today, 3);
  const [no, rows, habits, events] = await Promise.all([
    getSetting(env, 'habit_no'), rowsOf(env), env.DB.prepare('SELECT 1 FROM habit_items WHERE archived = 0 LIMIT 1').first(),
    listEvents(env, zonedToUtc(today, '00:00', env.TIMEZONE).toISOString(), zonedToUtc(addDays(soon, 1), '00:00', env.TIMEZONE).toISOString()).catch(() => []), // calendar not connected
  ]);
  if (!habits) return null;
  const keys = JSON.parse(no || '{"keys":[]}').keys;
  for (const e of events) {
    if (!e.allDay || !HOLIDAY.test(e.title) || e.start > soon) continue;
    const from = e.start > today ? e.start : today, to = addDays(e.end, -1), key = `break:${e.title}|${e.start}`.slice(0, 200); // the end of an all-day event is the day after
    if (to <= from || keys.includes(key) || rows.some((r) => r.from_day <= to && (!r.to_day || r.to_day >= from))) continue;
    return { key, title: e.title, from, to };
  }
  return null;
}
