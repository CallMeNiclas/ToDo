// History of tasks (table task_log) and the rule for tasks that keep being moved: from the 5th move on P2, from the 10th on P1.
import { postponedPrio } from '../public/js/rules.js';

const FIX_MS = 10 * 60e3; // picking another date right after a move corrects it and does not count again
const add = (env, taskId, who, kind, from = null, to = null) => env.DB.prepare('INSERT INTO task_log (task_id, at, who, kind, old, new) VALUES (?, ?, ?, ?, ?, ?)')
  .bind(taskId, new Date().toISOString(), who, kind, from, to);

export const logCreate = (env, taskId, who) => add(env, taskId, who, 'create').run();

/** Became a Daily Mission (`day`) or stopped being one (null); `prio` = the priority it got by that. */
export async function logMission(env, before, day, prio, who) {
  const stmts = [add(env, before.id, who, 'mission', before.mission || null, day || null)];
  if (prio) stmts.push(add(env, before.id, who, 'prio', String(before.priority), String(prio)));
  await env.DB.batch(stmts);
}

/** The due date of a one-off task changed (`before` = task as it was, `prio` = its priority now). Moves to a later day count. */
export async function logMove(env, before, to, prio, who) {
  const from = before.due_date, id = before.id;
  if (!from || !to || from === to) return;
  const last = await env.DB.prepare("SELECT * FROM task_log WHERE task_id = ? AND kind = 'move' ORDER BY id DESC LIMIT 1").bind(id).first();
  if (last && last.who === who && last.new === from && Date.now() - Date.parse(last.at) < FIX_MS) {
    if (to > last.old) return void await env.DB.prepare('UPDATE task_log SET new = ? WHERE id = ?').bind(to, last.id).run();
    // back again (e.g. „Rückgängig“): the move never happened, nor did the priority it caused
    const auto = await env.DB.prepare("SELECT * FROM task_log WHERE task_id = ? AND kind = 'prio' AND who = 'auto' AND id > ?").bind(id, last.id).first();
    const stmts = [env.DB.prepare('DELETE FROM task_log WHERE id = ?').bind(last.id), env.DB.prepare('UPDATE tasks SET postponed = MAX(0, postponed - 1) WHERE id = ?').bind(id)];
    if (auto) {
      stmts.push(env.DB.prepare('DELETE FROM task_log WHERE id = ?').bind(auto.id));
      if (String(prio) === auto.new) stmts.push(env.DB.prepare('UPDATE tasks SET priority = ? WHERE id = ?').bind(+auto.old, id));
    }
    await env.DB.batch(stmts);
    return;
  }
  if (to < from) return;
  const n = (before.postponed || 0) + 1, p = postponedPrio(n, prio);
  const stmts = [add(env, id, who, 'move', from, to), env.DB.prepare('UPDATE tasks SET postponed = ? WHERE id = ?').bind(n, id)];
  if (p !== prio) stmts.push(add(env, id, 'auto', 'prio', String(prio), String(p)), env.DB.prepare('UPDATE tasks SET priority = ? WHERE id = ?').bind(p, id));
  await env.DB.batch(stmts);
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
