// History of tasks (table task_log) and the rule for tasks that keep being moved: from the 5th move on P2, from the 10th on P1.
import { postponedPrio } from '../public/js/rules.js';

const FIX_MS = 10 * 60e3; // picking another date right after a move corrects it and does not count again
const add = (env, taskId, who, kind, from = null, to = null) => env.DB.prepare('INSERT INTO task_log (task_id, at, who, kind, old, new) VALUES (?, ?, ?, ?, ?, ?)')
  .bind(taskId, new Date().toISOString(), who, kind, from, to);

const setTask = (env, id, { postponed, priority }) => env.DB.prepare('UPDATE tasks SET postponed = ?, priority = ? WHERE id = ?').bind(postponed, priority, id);

export const createStmt = (env, taskId, who) => add(env, taskId, who, 'create');

/** Became a Daily Mission (`day`) or stopped being one (null); `prio` = the priority it got by that. */
export const missionStmts = (env, before, day, prio, who) => [add(env, before.id, who, 'mission', before.mission || null, day || null), ...(prio ? [add(env, before.id, who, 'prio', String(before.priority), String(prio))] : [])];

/** The due date of a one-off task changed (`before` = task as it was, `prio` = its priority now). Moves to a later day count. Returns what that changed on the task. */
export async function logMove(env, before, to, prio, who) {
  const from = before.due_date, id = before.id;
  if (!from || !to || from === to) return {};
  const last = await env.DB.prepare("SELECT * FROM task_log WHERE task_id = ? AND kind = 'move' ORDER BY id DESC LIMIT 1").bind(id).first();
  if (last && last.who === who && last.new === from && Date.now() - Date.parse(last.at) < FIX_MS) {
    if (to > last.old) { await env.DB.prepare('UPDATE task_log SET new = ? WHERE id = ?').bind(to, last.id).run(); return {}; }
    // back again (e.g. „Rückgängig“): the move never happened, nor did the priority it caused
    const auto = await env.DB.prepare("SELECT * FROM task_log WHERE task_id = ? AND kind = 'prio' AND who = 'auto' AND id > ?").bind(id, last.id).first();
    const now = { postponed: Math.max(0, (before.postponed || 0) - 1), priority: auto && String(prio) === auto.new ? +auto.old : prio };
    await env.DB.batch([setTask(env, id, now), ...[last, auto].filter(Boolean).map((r) => env.DB.prepare('DELETE FROM task_log WHERE id = ?').bind(r.id))]);
    return now;
  }
  if (to < from) return {};
  const postponed = (before.postponed || 0) + 1, now = { postponed, priority: postponedPrio(postponed, prio) };
  await env.DB.batch([setTask(env, id, now), add(env, id, who, 'move', from, to), ...(now.priority !== prio ? [add(env, id, 'auto', 'prio', String(prio), String(now.priority))] : [])]);
  return now;
}

/** created_by is null for tasks from before the history existed (24.12.2026). */
export async function taskHistory(env, task) {
  const { results } = await env.DB.prepare('SELECT at, who, kind, old, new FROM task_log WHERE task_id = ? ORDER BY id').bind(task.id).all();
  const born = results.find((r) => r.kind === 'create');
  return {
    id: task.id, title: task.title, created_at: task.created_at, created_by: born?.who || null, postponed: task.postponed, recurring: !!task.recurrence, completed_at: task.completed_at,
    events: results.filter((r) => r.kind !== 'create').map((r) => ({ at: r.at, who: r.who, kind: r.kind, from: r.old, to: r.new })),
  };
}
