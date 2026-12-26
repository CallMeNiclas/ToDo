// Apple Health: the iPhone app reads sleep and steps and sends one value per day (ios/NTD/HealthSync.swift). Nothing is written to Health.
// health_days keeps what Health says. It reaches the habits only like this:
//   sleep → the habit of kind „sleep“, at once, night and naps together like the total in Health; a night corrected by hand stays, naps are added to it
//           New sleep wakes the app by itself; at NAP_AT the server wakes it once more, in case the iPhone was locked after a nap.
//   steps → number habits with opts.sync („23:30“): from that time on the day's entry is raised to Health's number, never lowered.
//           Before that nothing of it is shown. An iPhone that is locked cannot read Health: the rest follows with the next unlock, for the right day.
import { getSetting, setSetting, InputError } from './tasks.js';
import { localNow, addDays, zonedToUtc } from './time.js';
import { listEvents } from './google.js';
import { listHabits, writeHealth } from './habits.js';
import { breakOn, bedPlan, nightOf, nightOfNote, goalOn, hm, minOf, clockOf, LOG_DAYS } from '../public/js/habits.js';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LATE_MIN = 30;
const NAP_AT = '19:00';
const sleepHabit = (list) => list.find((h) => h.kind === 'sleep');
const parsed = async (env, key) => JSON.parse((await getSetting(env, key)) || 'null');

/** POST /api/native/health { steps: [{day, value}], sleep: [{day, minutes, nap, start, end}] } from the app; minutes = night and naps. */
export async function healthPush(env, body, at = new Date()) {
  const now = localNow(env.TIMEZONE, at), first = addDays(now.date, -LOG_DAYS);
  const list = (v) => { if (v === undefined) return []; if (!Array.isArray(v) || v.length > 60) throw new InputError('Health-Daten ungültig'); return v; };
  const inRange = (d) => DATE_RE.test(d) && d <= now.date && d > first;
  const rows = [
    ...list(body.steps).filter((x) => inRange(x?.day) && x.value >= 1 && x.value < 300000).map((x) => ['steps', x.day, Math.round(x.value), null]),
    ...list(body.sleep).filter((x) => inRange(x?.day) && x.minutes >= 30 && x.minutes <= 1080 && TIME_RE.test(x.start) && TIME_RE.test(x.end)).map((x) => ['sleep', x.day, Math.round(x.minutes), `${x.start}–${x.end}${x.nap >= 1 && x.nap <= x.minutes ? '+' + Math.round(x.nap) : ''}`]),
  ];
  if (rows.length) await env.DB.batch(rows.map((r) => env.DB.prepare('INSERT INTO health_days (kind, day, value, span) VALUES (?, ?, ?, ?) ON CONFLICT(kind, day) DO UPDATE SET value = excluded.value, span = excluded.span').bind(...r)));
  const old = await parsed(env, 'health');
  await setSetting(env, 'health', JSON.stringify({ since: old?.since || now.date, at: at.toISOString() }));
  const habits = await listHabits(env, now.date);
  const changed = (await applySleep(env, habits)) + (await applySteps(env, habits, now));
  return { ok: true, changed: changed > 0 };
}

/** Nights from Health into the sleep habit. Returns how many days changed. */
export async function applySleep(env, habits) {
  const h = sleepHabit(habits || await listHabits(env));
  if (!h) return 0;
  const { results } = await env.DB.prepare("SELECT day, value, span FROM health_days WHERE kind = 'sleep' AND day > ?").bind(addDays(localNow(env.TIMEZONE).date, -LOG_DAYS)).all();
  const list = results.map((r) => ({ day: r.day, ...(nightOfNote(h.log[r.day]?.[2])?.hand ? byHand(nightOfNote(h.log[r.day][2]), r) : { value: r.value, note: r.span }) }))
    .filter((r) => { const o = h.log[r.day]; return o?.[0] !== r.value || o?.[2] !== r.note; });
  await writeHealth(env, h, list);
  return list.length;
}

/** Value and note of a night entered by hand (start, end) with the naps Health knows of that day (row of health_days). */
export function byHand({ start, end }, row) {
  const nap = nightOfNote(row?.span, row?.value)?.nap || 0;
  return { value: ((minOf(end) - minOf(start) + 1440) % 1440) + nap, note: `m${start}–${end}${nap ? '+' + nap : ''}` };
}

/** Raises entries to Health's steps once the day's sync time is over. */
async function applySteps(env, habits, now) {
  const { since } = (await parsed(env, 'health')) || {};
  let n = 0;
  if (!since) return n;
  for (const h of habits.filter((x) => x.kind === 'number' && x.opts.sync)) {
    const from = [since, h.opts.sync_from || since].sort()[1];
    const { results } = await env.DB.prepare("SELECT day, value FROM health_days WHERE kind = 'steps' AND day >= ? AND day > ?").bind(from, addDays(now.date, -LOG_DAYS)).all();
    const list = results.filter((r) => (r.day < now.date || now.time >= h.opts.sync) && h.log[r.day]?.[2] !== 'm' && r.value > (h.log[r.day]?.[0] || 0)).map((r) => ({ day: r.day, value: r.value, note: 'health' }));
    await writeHealth(env, h, list);
    n += list.length;
  }
  return n;
}

/** Cron: at the sync time (and at NAP_AT with a sleep habit) take the latest number known and wake the app for a fresh one (`wake` = silent push). */
export async function healthCron(env, wake, at = new Date()) {
  const now = localNow(env.TIMEZONE, at);
  const { results } = await env.DB.prepare(`SELECT CASE kind WHEN 'sleep' THEN '${NAP_AT}' ELSE json_extract(opts, '$.sync') END AS t FROM habit_items WHERE archived = 0 AND (kind = 'sleep' OR json_extract(opts, '$.sync') IS NOT NULL)`).all();
  const last = results.map((r) => r.t).filter((t) => t <= now.time).sort().at(-1);
  if (!last) return;
  const slot = `${now.date}T${last}`;
  if ((await getSetting(env, 'health_slot')) >= slot || !(await getSetting(env, 'health'))) return;
  await setSetting(env, 'health_slot', slot);
  await applySteps(env, await listHabits(env, now.date), now);
  await wake(env);
}

// ---------------------------------------------------------------- bedtime
/** Start of the first appointment on `day` (from 04:00 to noon) or null; asked again every 15 to 60 minutes. */
async function firstEvent(env, day, now, at) {
  const old = await parsed(env, 'bed_first'), same = old?.day === day ? old : null;
  if (same && at.getTime() - same.at < (now.time >= '18:00' ? 15 : 60) * 60000 - 5000) return same.first;
  let first = same?.first || null;
  try {
    const list = await listEvents(env, zonedToUtc(day, '04:00', env.TIMEZONE).toISOString(), zonedToUtc(day, '12:00', env.TIMEZONE).toISOString());
    first = list.filter((e) => !e.allDay).map((e) => localNow(env.TIMEZONE, new Date(e.start))).filter((s) => s.date === day && s.time >= '04:00').map((s) => s.time).sort()[0] || null;
  } catch { /* calendar not connected or not reachable: the usual time applies */ }
  await setSetting(env, 'bed_first', JSON.stringify({ day, at: at.getTime(), first }));
  return first;
}
/** Text of the reminder. */
export function bedText(h, day, plan) {
  const bed = clockOf(plan.bed);
  return plan.first ? { title: 'Heute früher ins Bett', body: `Bis ${bed}. Dein erster Termin ist um ${plan.first}.` } : { title: 'Bald ins Bett', body: `Bis ${bed}, dann werden es ${hm(goalOn(h, day))} Std.` };
}
const nowFor = (now, day) => minOf(now.time) - (day === now.date ? 0 : 1440); // minutes from that day's midnight
const bedSlot = (day) => day + '#bed';

/** Cron (every minute): one reminder before bedtime, earlier when there is an early appointment. */
export async function bedCron(env, deliver, log, at = new Date()) {
  const r = await env.DB.prepare("SELECT id, last_slot FROM habit_items WHERE kind = 'sleep' AND archived = 0").first();
  if (!r) return;
  const now = localNow(env.TIMEZONE, at), day = nightOf(now.date, now.time);
  const h = sleepHabit(await listHabits(env, now.date));
  const b = breakOn(h, day);
  if (b && b.goal === null) return; // „Urlaub & Pause“
  const plan = bedPlan(h, day, h.opts.cal === false ? null : await firstEvent(env, day, now, at));
  const late = nowFor(now, day) - (plan.bed - h.opts.remind);
  if (!h.opts.remind || late < 0 || late > LATE_MIN || r.last_slot === bedSlot(day)) return;
  // claim it first: overlapping cron runs never remind twice
  const c = await env.DB.prepare('UPDATE habit_items SET last_slot = ? WHERE id = ? AND last_slot = ?').bind(bedSlot(day), r.id, r.last_slot).run();
  if (!c.meta.changes) return;
  const t = bedText(h, day, plan);
  await log(env, 'Schlaf: ' + t.title, await deliver(env, { ...t, tag: 'sleep', path: '/#/habits' }));
}
/** Goal or times were changed: a reminder that would already be over today does not fire. */
export async function bedMoved(env) {
  const now = localNow(env.TIMEZONE), day = nightOf(now.date, now.time), h = sleepHabit(await listHabits(env, now.date));
  if (!h) return;
  const old = await parsed(env, 'bed_first'), plan = bedPlan(h, day, old?.day === day ? old.first : null);
  await env.DB.prepare('UPDATE habit_items SET last_slot = ? WHERE id = ?').bind(nowFor(now, day) >= plan.bed - h.opts.remind ? bedSlot(day) : '', h.id).run();
}

/** For the web app: when Health last reported, the latest day of each kind and tomorrow's first appointment. */
export async function healthView(env) {
  const [health, bed, last] = await Promise.all([parsed(env, 'health'), parsed(env, 'bed_first'), env.DB.prepare('SELECT kind, MAX(day) AS day FROM health_days GROUP BY kind').all()]);
  return { ...health, last: Object.fromEntries(last.results.map((r) => [r.kind, r.day])), bed: bed ? { day: bed.day, first: bed.first } : null };
}
