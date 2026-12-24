// Rules shared by the web app (public/js/app.js) and the Worker (src/native.js, src/mcp.js).

// ---- Top 2: what really matters today. Deadlines that are due (or over) first, then P1 tasks planned for today or overdue.
export const TOP_N = 2;
export const TOP_NAME = 'Top 2'; // shown in the app and, sent by the server, in the widgets
export function topTasks(tasks, today) {
  const due = (t) => !!t.deadline && t.deadline <= today;
  const rank = (a, b) => due(b) - due(a) || (due(a) ? a.deadline.localeCompare(b.deadline) : 0) || a.priority - b.priority
    || (a.due_date || '9999').localeCompare(b.due_date || '9999') || (a.due_time || '99').localeCompare(b.due_time || '99') || (a.sort || 0) - (b.sort || 0);
  return tasks.filter((t) => !t.parent_id && !t.completed_at && !t.someday && (due(t) || (t.priority === 1 && t.due_date && t.due_date <= today)))
    .sort(rank).slice(0, TOP_N);
}

// ---- Jederzeit: tasks without a date (outside the inbox) and every task with the tag „jederzeit“
export const ANYTIME_TAG = 'jederzeit';
export const isAnytime = (t) => (!t.due_date && t.project_id !== 'inbox') || (t.labels || []).some((l) => l.toLowerCase() === ANYTIME_TAG);

// ---- one-off tasks that keep being moved to a later day: 5–9 times → at least P2, from 10 times on → P1 (and so into the Top 2)
export const MOVED_P2 = 5;
export const MOVED_P1 = 10;
export const postponedPrio = (n, prio) => (n >= MOVED_P1 ? 1 : n >= MOVED_P2 ? Math.min(prio, 2) : prio);
/** Mark in front of the checkbox: 2 = neon exclamation mark, 1 = arrow, 0 = none. */
export const movedMark = (t) => (t.recurrence || t.completed_at || !t.postponed ? 0 : t.postponed >= MOVED_P1 ? 2 : t.postponed >= MOVED_P2 ? 1 : 0);

// ---- a task with a time and a duration shows from when to when, not how long it takes
/** „17:15“ for 17:00 + 15 minutes; null without a time or a duration. */
export function endTime(t) {
  if (!t.due_time || !t.duration_min || t.duration_min >= 1440) return null;
  const [h, m] = t.due_time.split(':').map(Number), n = (h * 60 + m + t.duration_min) % 1440;
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}
/** „17:00–17:15“, without a duration „17:00“, without a time ''. */
export const timeSpan = (t) => { const end = endTime(t); return end ? `${t.due_time}–${end}` : t.due_time || ''; };

// ---- habits: categories, their colours (checked for colour blindness) and the icons to choose from
export const HABIT_CATS = [['Bewegung', '#2fa858'], ['Supplements', '#d9781c'], ['Kopf', '#4a8cf7']];
export const HABIT_MORE = ['#a463d6', '#d9483b', '#1a9c96', '#b8860b', '#d64f8c', '#6a6fd6']; // for own categories
export const HABIT_ICONS = ['habits', 'shoe', 'dumbbell', 'heart', 'drink', 'pill', 'drop', 'scale', 'reader', 'anytime', 'moon', 'sunrise', 'target', 'clock', 'spark', 'cup'];
/** [name, colour] of a category: as it already exists, else with the first colour that is still free. */
export function habitCategory(category, habits) {
  const cats = new Map(HABIT_CATS);
  for (const h of habits) if (h.category) cats.set(h.category, h.color);
  const known = [...cats].find(([k]) => k.toLowerCase() === String(category).trim().toLowerCase());
  return known || [String(category).trim(), HABIT_MORE.find((c) => ![...cats.values()].includes(c)) || HABIT_MORE[0]];
}
