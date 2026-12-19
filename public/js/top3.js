// Top 3 of the day – one module for the web app (public/js/app.js) and the Worker (src/native.js).
// Order: deadline (overdue/today → within 2 days → within a week) → priority → big tasks (> 60 min) first.
// Only tasks with a reason to be there qualify automatically (deadline within a week, P1–P3 or > 60 min);
// pinned tasks always come first. State per day: { date, pin: [ids], skip: [ids] } (setting "top3").
export const TOP_N = 3;
export const BIG_MIN = 60;

const plusDays = (d, n) => {
  const x = new Date(d + 'T12:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

export function top3State(state, today) {
  return state && state.date === today ? { date: today, pin: state.pin || [], skip: state.skip || [] } : { date: today, pin: [], skip: [] };
}

/** Returns [{ task, pinned }] – at most three, in display order. */
export function top3(tasks, today, state) {
  const st = top3State(state, today);
  const open = tasks.filter((t) => !t.parent_id && !t.completed_at);
  const byId = new Map(open.map((t) => [t.id, t]));
  const soon = plusDays(today, 2), week = plusDays(today, 7);
  const dl = (t) => (!t.deadline ? 3 : t.deadline <= today ? 0 : t.deadline <= soon ? 1 : t.deadline <= week ? 2 : 3);
  const big = (t) => (t.duration_min || 0) > BIG_MIN;
  const reason = (t) => dl(t) < 3 || t.priority < 4 || big(t);
  const planned = (t) => !t.someday && ((t.due_date && t.due_date <= today) || (t.deadline && t.deadline <= soon));
  const rank = (a, b) => dl(a) - dl(b) || (a.deadline || '9999').localeCompare(b.deadline || '9999') || a.priority - b.priority
    || big(b) - big(a) || (a.due_time || '99').localeCompare(b.due_time || '99') || (a.sort || 0) - (b.sort || 0);
  const pinned = st.pin.map((id) => byId.get(id)).filter(Boolean);
  const auto = open.filter((t) => planned(t) && reason(t) && !st.pin.includes(t.id) && !st.skip.includes(t.id)).sort(rank);
  return [...pinned.map((task) => ({ task, pinned: true })), ...auto.map((task) => ({ task, pinned: false }))].slice(0, TOP_N);
}
