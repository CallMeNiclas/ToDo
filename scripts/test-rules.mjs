// Rules around tasks: Top 2, Jederzeit, and what Claude may do (connector tools). In-memory database, no server needed.
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv } from './lib/db.mjs';
import { callTool } from '../src/mcp.js';
import { topTasks, isAnytime } from '../public/js/rules.js';

const at = (iso) => mock.timers.setTime(Date.parse(iso));
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T08:00:00Z') });
const { db, env } = testEnv();
const claude = (name, a) => callTool(env, name, a);
const fails = (p, re) => assert.rejects(p, re);
let n = 0;
const ok = (name) => { n++; console.log('✓', name); };

{
  const d = '2026-12-24', t = (id, x) => ({ id, priority: 4, labels: [], ...x }), ids = (l) => topTasks(l, d).map((x) => x.id).join();
  const p1 = t('p1', { priority: 1, due_date: d, due_time: '15:00' }), early = t('early', { priority: 1, due_date: d, due_time: '09:00' }), late = t('late', { priority: 1, due_date: '2026-12-22' });
  const dl = t('dl', { deadline: d }), over = t('over', { deadline: '2026-12-20' });
  assert.equal(ids([p1, early, late]), 'late,early');
  assert.equal(ids([p1, dl, early, over]), 'over,dl');
  assert.equal(ids([p1, dl]), 'dl,p1');
  // not in: P2, a deadline tomorrow, P1 without a date or planned for later, done, checklist items
  assert.equal(ids([t('a', { priority: 2, due_date: d }), t('b', { deadline: '2026-12-25', due_date: d }), t('c', { priority: 1 }), t('e', { priority: 1, due_date: '2026-12-25' }), t('f', { priority: 1, due_date: d, completed_at: 'x' }), t('g', { priority: 1, due_date: d, parent_id: 'p1' })]), '');
  ok('Top 2: fällige Deadlines, dann P1 von heute');
}
{
  const a = (x) => isAnytime({ labels: [], project_id: 'x', ...x });
  assert.deepEqual([a({}), a({ due_date: '2026-12-24' }), a({ due_date: '2026-12-24', labels: ['Jederzeit'] }), a({ project_id: 'inbox' }), a({ project_id: 'inbox', labels: ['jederzeit'] }), a({ deadline: '2026-12-30' })], [true, false, true, false, true, true]);
  await claude('manage_project', { action: 'create', kind: 'area', name: 'Haus' });
  await claude('manage_project', { action: 'create', kind: 'project', name: 'Garten', area: 'Haus' });
  await claude('add_tasks', { tasks: [{ title: 'ohne Datum', project: 'Haus/Garten' }, { title: 'mit Datum', project: 'Garten', when: '2026-12-30' }, { title: 'Label', project: 'Haus', when: '2026-12-30', labels: ['jederzeit'] }, { title: 'Inbox' }] });
  const r = await claude('find_tasks', { view: 'anytime' });
  assert.deepEqual(r.tasks.map((x) => [x.title, x.project]).sort(), [['Label', 'Haus'], ['ohne Datum', 'Haus / Garten']]);
  ok('Jederzeit: ohne Datum oder mit Label, mit Bereich und Projekt');
}
{
  const h = await claude('manage_habit', { action: 'create', name: 'Lesen', kind: 'focus', goal: 20, category: 'kopf', reminders: ['21:30', '20:00'] });
  assert.deepEqual([h.name, h.goal, h.category, h.reminders, h.done], ['Lesen', 20, 'Kopf', ['20:00', '21:30'], false]);
  const own = await claude('manage_habit', { action: 'create', name: 'Dehnen', period: 'week', goal: 3, category: 'Körper', days: [1, 3], show_in_today: false });
  assert.deepEqual([own.goal, own.days, own.show_in_today], [3, [1, 3], false]);
  assert.deepEqual(db.prepare("SELECT icon, color FROM habit_items WHERE name IN ('Lesen', 'Dehnen') ORDER BY name DESC").all().map((r) => ({ ...r })), [{ icon: 'reader', color: '#4a8cf7' }, { icon: 'dumbbell', color: '#a463d6' }]);
  await fails(claude('manage_habit', { action: 'create', name: 'lesen' }), /gibt es schon/);
  await fails(claude('manage_habit', { action: 'create', name: 'X', reminders: ['25:00'] }), /HH:MM/);
  await fails(claude('manage_habit', { action: 'update', habit: 'nix', goal: 1 }), /nicht gefunden/);
  const u = await claude('manage_habit', { action: 'update', habit: 'schritte', goal: 10000, reminders: [] });
  assert.deepEqual([u.goal, u.reminders], [10000, undefined]);
  assert.deepEqual(await claude('manage_habit', { action: 'delete', habit: 'Dehnen' }), { deleted: 'Dehnen' });
  assert.deepEqual((await claude('get_habits')).habits.map((x) => x.name), ['Schritte', 'AG1', 'Lesen']);
  ok('Claude: Habit anlegen, ändern, löschen');
}

console.log(`\n${n} Gruppen ok`);
