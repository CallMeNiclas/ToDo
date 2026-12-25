// Rules around tasks: Top 2, Jederzeit, and what Claude may do (connector tools). In-memory database, no server needed.
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv } from './lib/db.mjs';
import { callTool } from '../src/mcp.js';
import * as T from '../src/tasks.js';
import { widgetData } from '../src/native.js';
import { topTasks, isAnytime, movedMark, endTime, timeSpan } from '../public/js/rules.js';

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

{
  const day = (i) => new Date(Date.UTC(2026, 11, 24 + i)).toISOString().slice(0, 10);
  const nic = await T.createTask(env, { title: 'Keller', due_date: day(0), due_time: '09:00' }), id = nic.id;
  const move = (i, who) => (who === 'claude' ? claude('update_tasks', { tasks: [{ id, due_date: day(i) }] }) : T.updateTask(env, id, { due_date: day(i) }));
  const now = async () => { const t = await T.getTask(env, id); return [t.postponed, t.priority, movedMark(t)]; };
  at('2026-12-24T09:00:00Z'); await T.updateTask(env, id, { due_time: '18:00' });
  assert.deepEqual(await now(), [0, 4, 0], 'nur die Uhrzeit zählt nicht');
  await move(1); at('2026-12-24T09:05:00Z'); await move(3);
  assert.deepEqual(await now(), [1, 4, 0], 'gleich danach korrigiert = eine Verschiebung');
  at('2026-12-24T09:06:00Z'); await move(0);
  assert.deepEqual([await now(), (await claude('get_task_history', { id })).events], [[0, 4, 0], []], 'Rückgängig zählt nicht');
  for (let i = 1; i <= 4; i++) { at(day(i) + 'T10:00:00Z'); await move(i, i === 2 ? 'claude' : 'nic'); }
  at(day(4) + 'T12:00:00Z'); await move(3); // earlier
  assert.deepEqual(await now(), [4, 4, 0]);
  at(day(5) + 'T10:00:00Z'); await move(5);
  assert.deepEqual(await now(), [5, 2, 1], 'ab 5: P2 und Pfeil');
  at(day(5) + 'T10:01:00Z'); await move(3);
  assert.deepEqual(await now(), [4, 4, 0], 'Rückgängig nimmt auch P2 zurück');
  at(day(6) + 'T10:00:00Z'); await move(6);
  await T.updateTask(env, id, { priority: 3 }); // changed by hand …
  at(day(7) + 'T10:00:00Z'); await move(7);
  assert.deepEqual(await now(), [6, 2, 1], '… bis zur nächsten Verschiebung');
  for (let i = 8; i <= 11; i++) { at(day(i) + 'T10:00:00Z'); await move(i); }
  assert.deepEqual(await now(), [10, 1, 2], 'ab 10: P1 und Ausrufezeichen');
  assert.deepEqual(topTasks(await T.listOpenTasks(env), day(11)).map((t) => t.title), ['Keller']);
  assert.deepEqual((await widgetData(env)).tasks.filter((t) => t.top).map((t) => [t.title, t.moved]), [['Keller', 2]]);
  const h = await claude('get_task_history', { id });
  assert.match(h.created_at, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.deepEqual([h.created_by, h.postponed, h.events.length], ['Nic', 10, 13]);
  assert.deepEqual(h.events.slice(0, 2), [{ at: '2026-12-25 11:00', by: 'Nic', what: 'verschoben', from: day(0), to: day(1) }, { at: '2026-12-26 11:00', by: 'Claude', what: 'verschoben', from: day(1), to: day(2) }]);
  assert.deepEqual(h.events.at(-1), { at: '2027-01-04 11:00', by: 'automatisch', what: 'Priorität geändert', from: 'P2', to: 'P1' });
  assert.deepEqual((await claude('find_tasks', { min_postponed: 5 })).tasks.map((t) => [t.title, t.postponed]), [['Keller', 10]]);
  ok('Verschieben: zählen, P2 ab 5, P1 ab 10, Historie');

  const rep = await T.createTask(env, { title: 'Müll', due_date: day(11), recurrence: { freq: 'week' } });
  await T.updateTask(env, rep.id, { due_date: day(12) });
  assert.equal((await T.getTask(env, rep.id)).postponed, 0, 'wiederkehrende zählen nicht');
  const c = (await claude('add_tasks', { tasks: [{ title: 'von Claude', checklist: ['x'] }] })).created[0];
  assert.equal((await claude('get_task_history', { id: c.id })).created_by, 'Claude');
  db.prepare("INSERT INTO tasks (id, title, project_id) VALUES ('alt', 'alt', 'inbox')").run();
  assert.match((await claude('get_task_history', { id: 'alt' })).created_by, /unbekannt/);
  await T.completeTask(env, id);
  assert.ok((await claude('get_task_history', { id })).completed_at);
  await claude('delete_tasks', { ids: [id] });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM task_log WHERE task_id = ?').get(id).n, 0);
  ok('Historie: Urheber, alte Aufgaben, erledigt, gelöscht');
}

{
  const t = (due_time, duration_min) => ({ due_time, duration_min });
  assert.deepEqual([t('17:00', 15), t('09:50', 90), t('23:30', 60), t('17:00', null), t(null, 15)].map(timeSpan), ['17:00–17:15', '09:50–11:20', '23:30–00:30', '17:00', '']);
  assert.deepEqual([t('17:00', 15), t('17:00', null), t(null, 15), t('08:00', 1440)].map(endTime), ['17:15', null, null, null]);
  const d = (await widgetData(env)).today;
  await T.createTask(env, { title: 'Müll rausbringen', due_date: d, due_time: '17:00', duration_min: 15 });
  await T.createTask(env, { title: 'Ohne Uhrzeit', due_date: d, duration_min: 30 });
  const w = (await widgetData(env)).tasks;
  assert.deepEqual(['Müll rausbringen', 'Ohne Uhrzeit'].map((x) => w.find((y) => y.title === x)).map((x) => [x.time, x.end, x.dur]), [['17:00', '17:15', '15 Min.'], [null, null, '30 Min.']]);
  ok('Uhrzeit mit Dauer: von–bis');
}
console.log(`\n${n} Gruppen ok`);
