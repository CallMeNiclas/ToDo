// Rules shared by the web app (public/js/app.js) and the Worker (src/*).
import { addDays, isoWeekday } from './parse.js';

// ---- Daily Missions: at most two tasks a day, chosen by hand (switch in the task) or with Claude. `mission` = the day.
// Only P1 or a deadline on that day; any other task becomes P1 by being chosen.
export const TOP_N = 2;
export const TOP_NAME = 'Daily Missions';
/** The day a task would be a mission for: its own day, today if that is over, has a due deadline or there is no date. */
export function missionDay(t, today) {
  if (t.deadline && t.deadline <= today) return today;
  const d = t.due_date || t.deadline;
  return d && d > today ? d : today;
}
export const missionOk = (t, day) => t.priority === 1 || (!!t.deadline && t.deadline <= day);
/** Still ahead or running; a mission of a past day is over, done or not. */
export const isMission = (t, today) => !!t.mission && t.mission >= today;
/** The open missions of today. */
export const topTasks = (tasks, today) => tasks.filter((t) => t.mission === today && !t.parent_id && !t.completed_at)
  .sort((a, b) => (a.due_time || '99').localeCompare(b.due_time || '99') || (a.sort || 0) - (b.sort || 0)).slice(0, TOP_N);

/** Order of a list: day, time, priority, then as sorted by hand. */
export const byWhen = (a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999') || (a.due_time || '99').localeCompare(b.due_time || '99') || a.priority - b.priority || a.sort - b.sort;

// ---- Jederzeit: tasks without a date (outside the inbox) and every task with the tag „jederzeit“
const ANYTIME_TAG = 'jederzeit';
export const isAnytime = (t) => (!t.due_date && t.project_id !== 'inbox') || (t.labels || []).some((l) => l.toLowerCase() === ANYTIME_TAG);

// ---- one-off tasks that keep being moved to a later day: 5–9 times → at least P2, from 10 times on → P1
export const MOVED_P2 = 5;
export const MOVED_P1 = 10;
export const postponedPrio = (n, prio) => (n >= MOVED_P1 ? 1 : n >= MOVED_P2 ? Math.min(prio, 2) : prio);
/** Mark in front of the checkbox: 2 = neon exclamation mark, 1 = arrow, 0 = none. */
export const movedMark = (t) => (t.recurrence || t.completed_at || !t.postponed ? 0 : t.postponed >= MOVED_P1 ? 2 : t.postponed >= MOVED_P2 ? 1 : 0);

// ---- repeating tasks: when they are due next
function addMonths(dateStr, n, dayOfMonth) {
  const [y, m] = dateStr.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth();
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const day = Math.min(dayOfMonth, last);
  return new Date(Date.UTC(ty, tm, day)).toISOString().slice(0, 10);
}

/**
 * Recurrence rule: {freq:'day'|'week'|'month'|'year', interval?:n, days?:[1..7], day?:1..31}
 * Returns the next due date strictly after `fromDate`.
 */
export function advance(rule, fromDate) {
  const interval = Math.max(1, rule.interval || 1);
  switch (rule.freq) {
    case 'day':
      return addDays(fromDate, interval);
    case 'week': {
      const days = (rule.days || []).filter((x) => x >= 1 && x <= 7).sort();
      if (!days.length) return addDays(fromDate, 7 * interval);
      const wd = isoWeekday(fromDate);
      const later = days.find((x) => x > wd);
      if (later) return addDays(fromDate, later - wd);
      // wrap to first day of the following (interval) week
      return addDays(fromDate, 7 * (interval - 1) + (7 - wd) + days[0]);
    }
    case 'month': {
      const dom = rule.day || +fromDate.slice(8, 10);
      return addMonths(fromDate, interval, dom);
    }
    case 'year': {
      const dom = +fromDate.slice(8, 10);
      return addMonths(fromDate, 12 * interval, dom);
    }
    default:
      return addDays(fromDate, 1);
  }
}

/** Next occurrence after completing a recurring task: always in the future (> today). */
export function nextOccurrence(rule, dueDate, today) {
  let next = advance(rule, dueDate || today);
  let guard = 0;
  while (next <= today && guard++ < 1000) next = advance(rule, next);
  return next;
}

// ---- a task with a time and a duration shows from when to when, not how long it takes
/** „17:15“ for 17:00 + 15 minutes; null without a time or a duration. */
export function endTime(t) {
  if (!t.due_time || !t.duration_min || t.duration_min >= 1440) return null;
  const [h, m] = t.due_time.split(':').map(Number), n = (h * 60 + m + t.duration_min) % 1440;
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}
/** „17:00–17:15“, without a duration „17:00“, without a time ''. */
export const timeSpan = (t) => { const end = endTime(t); return end ? `${t.due_time}–${end}` : t.due_time || ''; };

// ---- colour of a task in the day plan: the colour of its area for one-off tasks, a related tone for repeating ones
export const AREA_COLORS = [['#3478f6', 'Blau', '#5ac8fa'], ['#34c759', 'Grün', '#b5d334'], ['#ff9500', 'Orange', '#ffd60a'], ['#af52de', 'Lila', '#d8a5f2'], ['#ff3b30', 'Rot', '#ff9f97'],
  ['#5ac8fa', 'Hellblau', '#3478f6'], ['#ffcc00', 'Gelb', '#ff9500'], ['#ff2d55', 'Pink', '#ff9db2'], ['#8e8e93', 'Grau', '#c7c7cc']]; // [one-off, name, repeating]
/** null outside of an area. `projects` = all lists, a task may be in an area itself or in one of its projects. */
export function taskTone(t, projects) {
  const p = projects.find((x) => x.id === t.project_id), area = p && !p.is_main ? projects.find((x) => x.id === p.parent_id) : p;
  if (!area?.is_main) return null;
  return (t.recurrence && AREA_COLORS.find(([c]) => c === area.color.toLowerCase())?.[2]) || area.color;
}

// ---- habits: categories, their colours (checked for colour blindness) and the icons to choose from
export const HABIT_CATS = [['Bewegung', '#2fa858'], ['Supplements', '#d9781c'], ['Kopf', '#4a8cf7']];
export const HABIT_MORE = ['#a463d6', '#d9483b', '#1a9c96', '#b8860b', '#d64f8c', '#6a6fd6']; // for own categories
export const HABIT_ICONS = ['habits', 'shoe', 'dumbbell', 'heart', 'drink', 'glass', 'pill', 'drop', 'scale', 'reader', 'anytime', 'moon', 'sunrise', 'target', 'clock', 'spark', 'cup'];
/** [name, colour] of a category: as it already exists, else with the first colour that is still free. */
export function habitCategory(category, habits) {
  const cats = new Map(HABIT_CATS);
  for (const h of habits) if (h.category) cats.set(h.category, h.color);
  const known = [...cats].find(([k]) => k.toLowerCase() === String(category).trim().toLowerCase());
  return known || [String(category).trim(), HABIT_MORE.find((c) => ![...cats.values()].includes(c)) || HABIT_MORE[0]];
}

/**
 * How full a day is, in minutes. `events` = [start, end] in minutes of the day (what overlaps counts once), `tasks` = open tasks,
 * `done` = minutes of the tasks already done, `cap` = time a day has. bare = open tasks without a duration, they are not in the sum.
 */
export function dayLoad({ events = [], tasks = [], done = 0, cap }) {
  let ev = 0, end = 0;
  for (const [a, b] of [...events].sort((x, y) => x[0] - y[0])) { ev += Math.max(0, b - Math.max(a, end)); end = Math.max(end, b); }
  const task = done + tasks.reduce((n, t) => n + (t.duration_min || 0), 0), sum = ev + task;
  return { ev, task, sum, cap, free: Math.max(0, cap - sum), over: Math.max(0, sum - cap), bare: tasks.filter((t) => !t.duration_min).length };
}
