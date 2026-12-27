// Habit rules – one module for the web app (public/js/app.js) and the Worker (src/habits.js, src/stats.js).
// h: { kind, period, goals: [{from, goal, we}], breaks: [{from, to, kind, goal}], opts, start_day, run, run_end, log: { day: [value, done_at, note] } }
// goal.we = own goal for Saturday and Sunday (daily numbers, focus and sleep); breaks („Urlaub & Pause“): goal null = the habit rests, 0 = as usual, to null = open end
// kind sleep: value = minutes asleep with naps, note = "22:58–06:46" or with 25 minutes of naps "22:58–06:46+25" (m… = by hand)
import { addDays, isoWeekday } from './parse.js';

export const LOG_DAYS = 35; // days the web app gets with every sync (five weeks)
export const weekStart = (d) => addDays(d, 1 - isoWeekday(d));
/** Start of the period (day or week) a day belongs to, and the period before it. */
export const periodOf = (h, day) => (h.period === 'week' ? weekStart(day) : day);
export const prevPeriod = (h, start) => addDays(start, h.period === 'week' ? -7 : -1);

/** The break („Urlaub & Pause“) a day belongs to; the latest one wins. */
export const breakOn = (h, day) => { const b = h.breaks?.findLast((x) => x.from <= day && (!x.to || day <= x.to)); return b && b.goal !== 0 ? b : null; };
const rests = (h, day) => { const b = breakOn(h, day); return !!b && b.goal === null; };
/** The goal that applied on that day, with the one of a break. 0 = no target, any entry counts. */
export const goalOn = (h, day) => breakOn(h, day)?.goal ?? baseGoal(h, day);
/** The usual goal of that day. */
export function baseGoal(h, day) {
  let goal = h.goals[0]?.goal ?? 1;
  for (const g of h.goals) if (g.from <= day) goal = g.we && isoWeekday(day) > 5 ? g.we : g.goal;
  return goal;
}
/** Minutes as "7:41"; minutes of a day as "23:15" (also for negative ones: the evening before); and back. */
export const hm = (m) => `${Math.floor(Math.round(m) / 60)}:${String(Math.round(m) % 60).padStart(2, '0')}`;
export const clockOf = (m) => { const x = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
export const minOf = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
/** A sleep note in parts: { hand, start, end, nap }; start is null when only a nap was recorded (`value` = minutes in all). */
export function nightOfNote(note, value) {
  const m = /^(m?)(\d\d:\d\d)–(\d\d:\d\d)(?:\+(\d+))?$/.exec(note || '');
  if (!m) return null;
  const nap = +(m[4] || 0), only = nap > 0 && nap >= value;
  return { hand: !!m[1], start: only ? null : m[2], end: only ? null : m[3], nap };
}
export const UP_BEFORE = 60; // minutes between getting up and the first appointment
/** Getting up on `day` (with a break's own goal as late as at the weekend) and going to bed for it, in minutes from that day's midnight (negative = evening before). first = "07:00", start of the first appointment. */
export function bedPlan(h, day, first = null) {
  const usual = minOf((isoWeekday(day) > 5 || breakOn(h, day)?.goal ? h.opts.wake_we : h.opts.wake) || '07:00'), early = first && h.opts.cal !== false ? minOf(first) - UP_BEFORE : usual;
  const up = Math.min(usual, early);
  return { up, bed: up - goalOn(h, day), first: early < usual ? first : null };
}
/** A week's goal: every day adds its share, days off add nothing. With Mo–Fr and four of them off, 5× becomes 1×. null = the whole week rests. */
function weekGoal(h, start) {
  const base = baseGoal(h, addDays(start, 6)), days = h.days?.length ? h.days : [1, 2, 3, 4, 5, 6, 7];
  const on = days.map((d) => breakOn(h, addDays(start, d - 1))), left = on.filter((b) => !b || b.goal !== null);
  if (left.length === on.length && !on.some(Boolean)) return base;
  if (!left.length) return null;
  const sum = left.reduce((a, b) => a + (b?.goal ?? base), 0) / days.length;
  return !base && !sum ? 0 : h.kind === 'check' ? Math.max(1, Math.round(sum)) : sum >= 10 ? Math.round(sum) : Math.max(.1, Math.round(sum * 10) / 10);
}
/** The night ahead belongs to this day: after midnight it is already today. */
export const nightOf = (date, time) => (time < '04:00' ? date : addDays(date, 1));
export const met = (value, goal) => (goal > 0 ? value >= goal - 1e-6 : value > 0);

/** One period: { start, value, goal, done, at }, `pause` = it rests and was not done anyway, so it counts neither way. `value` of a weekly habit = ticks or sum of that week, without a goal the latest entry. */
export function periodState(h, start) {
  if (h.period === 'week') {
    const own = weekGoal(h, start), goal = own ?? baseGoal(h, addDays(start, 6)), days = [];
    for (let i = 0; i < 7; i++) days.push(h.log[addDays(start, i)]?.[0] || 0);
    const value = goal ? days.reduce((a, v) => a + v, 0) : days.filter(Boolean).at(-1) || 0;
    const done = met(value, goal);
    return { start, value: round(value), goal, done, pause: own === null && !done };
  }
  const [value = 0, at = null] = h.log[start] || [];
  const goal = goalOn(h, start), done = met(value, goal);
  return { start, value, goal, done, at, pause: !done && rests(h, start) };
}
export const round = (n) => Math.round(n * 100) / 100;

/** The period before `start` that counts, back to `stop`: resting ones neither break a streak nor add to it. */
function prevCounted(h, start, stop) {
  let p = prevPeriod(h, start);
  while (p > stop && periodState(h, p).pause) p = prevPeriod(h, p);
  return p;
}
/** State on `today`: value, goal, left, done and the streak (an open day or week does not break it). `rest` = nothing to do today because of a break. */
export function habitState(h, today) {
  const p = periodState(h, periodOf(h, today));
  const day = h.log[today] || [];
  const alive = h.run_end && h.run_end >= prevCounted(h, p.start, h.run_end);
  const rest = rests(h, today) && !(h.period === 'week' ? day[0] > 0 || p.done : p.done);
  return { ...p, left: Math.max(0, round(p.goal - p.value)), dayValue: day[0] || 0, at: day[1] || null, rest, streak: alive ? h.run : 0 };
}

/** The last n periods, oldest first. `off` = before the habit started. */
export function lastPeriods(h, today, n) {
  const out = [];
  let start = periodOf(h, today);
  for (let i = 0; i < n; i++) {
    out.unshift({ ...periodState(h, start), current: i === 0, off: start < periodOf(h, h.start_day) });
    start = prevPeriod(h, start);
  }
  return out;
}

/** All finished periods from..to that count for the quota: an open current one, an unfinished first one and resting ones are left out. */
export function countedPeriods(h, from, to, today) {
  const cur = periodOf(h, today), first = periodOf(h, h.start_day), out = [];
  for (let s = periodOf(h, from < h.start_day ? h.start_day : from); s <= to && s <= cur; s = addDays(s, h.period === 'week' ? 7 : 1)) {
    const p = periodState(h, s);
    if (p.done || (s !== cur && s !== first && !p.pause)) out.push(p);
  }
  return out;
}

/** Latest streak and the longest one in a list of done periods (their start days, ascending). */
export function runs(h, starts) {
  let run = 0, best = 0, last = null;
  for (const s of starts) {
    run = last && prevCounted(h, s, last) === last ? run + 1 : 1;
    if (run > best) best = run;
    last = s;
  }
  return { run, end: last, best };
}
/** Share of the days done in the last 30 days, for weekly habits of the weeks in the last four; `since` = the habit is younger than that. null = nothing to count yet. */
export function quota(h, today) {
  const week = h.period === 'week', from = week ? addDays(weekStart(today), -28) : addDays(today, -29);
  const list = countedPeriods(h, from, today, today).slice(week ? -4 : -30), done = list.filter((p) => p.done).length;
  return list.length ? { done, n: list.length, pct: Math.round((done / list.length) * 100), since: h.start_day > from ? h.start_day : null } : null;
}
/** Start days of all done periods in the log (ascending). */
export function doneStarts(h) {
  return [...new Set(Object.keys(h.log).map((d) => periodOf(h, d)))].sort().filter((s) => periodState(h, s).done);
}

/** Every entry of the day comes on top (water: a glass at a time) instead of replacing the number (steps). opts.add = chosen by hand, otherwise it follows from name and unit. */
export const addsUp = (h) => h.kind === 'number' && (h.opts?.add ?? /wasser|trinken|hydr|gl[aä]s|\b(ml|cl|l|liter)\b/i.test(`${h.name} ${h.unit || ''}`));
/** Amounts to tap: glasses and bottles for litres, else steps that suit the goal. */
export function amounts(h, goal) {
  const f = /^(l|liter)$/i.test(h.unit) ? 1 : /^cl$/i.test(h.unit) ? 100 : /^ml$/i.test(h.unit) ? 1000 : 0;
  if (f) return [.2, .25, .33, .5, .75, 1].map((x) => x * f);
  const step = [500, 250, 100, 50, 25, 10, 5, 2, 1].find((x) => x <= goal / 12) || 1;
  return [1, 2, 4].map((k) => k * step);
}
/** The three amounts on the card and in the water widget. */
export const quickAmounts = (h, goal) => { const l = amounts(h, goal); return l.length > 3 ? l.slice(1, 4) : l; };

/** Icon that fits a habit's name, or '' when nothing matches. */
const ICON_WORDS = [
  ['shoe', /schritt|gehen|spazier|lauf(en)?\b|jogg|wander/], ['drink', /\bag ?1\b|shake|smoothie|saft|tee\b|matcha/],
  ['pill', /vitamin|magnesium|omega|kreatin|creatin|tablette|supplement|medikament|zink|eisen/], ['scale', /wiegen|gewicht|waage/],
  ['glass', /wasser|trinken|hydr/], ['dumbbell', /gym|kraft|training|workout|sport|liegest|push.?ups|plank|dehn|stretch|yoga/],
  ['reader', /lesen|buch|seiten|lernen|vokabel|sprache/], ['moon', /schlaf|bett|abendroutine/], ['sunrise', /aufstehen|morgenroutine|früh/],
  ['heart', /medit|atmen|atem|dankbar|puls|cardio|zahn|pflege/], ['anytime', /dump|idee|tagebuch|journal|brainstorm|reflex/],
];
export const guessIcon = (name) => ICON_WORDS.find(([, re]) => re.test(String(name).toLowerCase()))?.[0] || '';
