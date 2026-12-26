// Rules around tasks: Daily Missions, Jederzeit, and what Claude may do (connector tools). In-memory database, no server needed.
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv } from './lib/db.mjs';
import { callTool } from '../src/mcp.js';
import * as T from '../src/tasks.js';
import { widgetData } from '../src/native.js';
import { topTasks, missionDay, missionOk, isAnytime, movedMark, endTime, timeSpan } from '../public/js/rules.js';

const at = (iso) => mock.timers.setTime(Date.parse(iso));
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T08:00:00Z') });
const { db, env } = testEnv();
const claude = (name, a) => callTool(env, name, a);
const fails = (p, re) => assert.rejects(p, re);
let n = 0;
const ok = (name) => { n++; console.log('✓', name); };

{
  const d = '2026-12-24', day = (x) => missionDay(x, d), okay = (x) => missionOk({ priority: 4, ...x }, day(x));
  assert.deepEqual([{}, { due_date: '2026-12-20' }, { due_date: '2026-12-28' }, { deadline: '2026-12-30' }, { due_date: '2026-12-28', deadline: d }, { due_date: '2026-12-28', deadline: '2026-12-30' }].map(day), [d, d, '2026-12-28', '2026-12-30', d, '2026-12-28']);
  // P1, or a deadline on that day (or over); not P2, not a deadline later on
  assert.deepEqual([{ priority: 1, due_date: d }, { priority: 2, due_date: d }, { deadline: d }, { deadline: '2026-12-20' }, { due_date: d, deadline: '2026-12-25' }, { due_date: '2026-12-28', deadline: '2026-12-28' }].map(okay), [true, false, true, true, false, true]);
  const t = (id, x) => ({ id, mission: d, ...x });
  assert.deepEqual(topTasks([t('a', { due_time: '15:00' }), t('b', { mission: '2026-12-25' }), t('c', { due_time: '09:00' }), t('e', { completed_at: 'x' }), t('f', { mission: '2026-12-23' })], d).map((x) => x.id), ['c', 'a']);
  ok('Daily Missions: welcher Tag, wann erlaubt, was heute gilt');
}
{
  const d = '2026-12-24', mo = '2026-12-28', add = (x) => T.createTask(env, x), get = (id) => T.getTask(env, id), set = (id, x) => T.updateTask(env, id, x);
  const a = await add({ title: 'A', priority: 1, due_date: d }), b = await add({ title: 'B', priority: 2, due_date: d }), c = await add({ title: 'C', deadline: d }), e = await add({ title: 'E' });
  assert.equal((await set(a.id, { mission: true })).mission, d);
  let x = await set(b.id, { mission: true });
  assert.deepEqual([x.mission, x.priority], [d, 1], 'P2 wird P1'); assert.match(x.note, /P1/);
  await fails(set(c.id, { mission: true }), /Für heute gibt es schon 2 Daily Missions \(„A“ und „B“\)/);
  await fails(add({ title: 'zu viel', mission: true }), /schon 2/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE title = 'zu viel'").get().n, 0);
  assert.deepEqual((await widgetData(env)).tasks.slice(0, 3).map((t) => [t.title, t.top]), [['A', true], ['B', true], ['C', false]], 'Widget: erst Missions, dann fällige Deadlines');
  // moves along, ends when the rules no longer hold
  assert.equal((await set(a.id, { due_date: mo })).mission, mo, 'zieht mit um');
  assert.equal((await set(c.id, { mission: true })).priority, 4, 'Deadline heute bleibt P4');
  x = await set(b.id, { priority: 2 }); assert.equal(x.mission, null); assert.match(x.note, /Priorität Hoch oder Deadline/);
  x = await set(c.id, { deadline: '2026-12-30' }); assert.deepEqual([x.mission, x.note], ['2026-12-30', undefined], 'Deadline-Aufgabe zieht mit der Deadline um');
  x = await set(c.id, { due_date: mo }); assert.equal(x.mission, null, 'geplant vor der Deadline und nicht P1');
  // without a date: today
  x = await set(e.id, { mission: true }); assert.deepEqual([x.due_date, x.mission, x.priority], [d, d, 1]);
  x = await set(e.id, { due_date: null }); assert.deepEqual([x.mission, !!x.note], [null, true]);
  // a full day takes no third one, not even by moving
  await set(b.id, { due_date: mo, mission: true }); await set(e.id, { due_date: d, mission: true });
  x = await set(e.id, { due_date: mo }); assert.deepEqual([x.due_date, x.mission], [mo, null]); assert.match(x.note, /gibt es schon 2/);
  // done ones count, undo brings them back
  await T.completeTask(env, a.id);
  await fails(set(e.id, { mission: true }), /„A“, geschafft/);
  assert.deepEqual((await T.listMissions(env, mo)).map((m) => [m.title, m.done]), [['A', true], ['B', false]]);
  await T.uncompleteTask(env, a.id); assert.deepEqual((await T.listMissions(env, mo)).map((m) => m.done), [false, false]);
  await set(a.id, { mission: false }); assert.equal((await get(a.id)).mission, null);
  // recurring: only this time
  const r = await add({ title: 'R', priority: 1, due_date: d, recurrence: { freq: 'day' }, mission: true });
  await T.completeTask(env, r.id); x = await get(r.id); assert.deepEqual([x.due_date, x.mission], ['2026-12-25', null]);
  assert.deepEqual(await T.listMissions(env, d), [{ id: r.id, title: 'R', day: d, done: true }]);
  x = await T.uncompleteTask(env, r.id, { due_date: d }); assert.deepEqual([x.due_date, x.mission, (await T.listMissions(env, d)).length], [d, d, 1]);
  // over: an open mission of yesterday is no mission any more and can be set again
  at('2026-12-25T08:00:00Z'); assert.equal(topTasks(await T.listOpenTasks(env), '2026-12-25').length, 0);
  await set(r.id, { title: 'R2' }); assert.equal((await get(r.id)).mission, d); assert.equal((await set(r.id, { mission: true })).mission, '2026-12-25'); at('2026-12-24T08:00:00Z');
  await fails(add({ title: 'Punkt', parent_id: a.id, mission: true }), /Checklistenpunkt/);
  ok('Daily Missions: höchstens 2, P2 wird P1, Umzug, erledigt, wiederkehrend');

  const w = await claude('get_week', { from_date: '2026-12-30' });
  assert.deepEqual([w.from, w.to, w.days.length, w.days[0].weekday, w.days[0].daily_missions.map((m) => m.title), w.days[0].free_slots, w.days[0].suitable.map((t) => t.title).sort(), w.days[0].other_tasks.map((t) => t.title)], [mo, '2027-01-03', 7, 'Montag', ['B'], 1, ['A', 'E'], ['C']]);
  assert.equal((await claude('get_week')).from, '2026-12-21'); at('2026-12-27T17:00:00Z'); assert.equal((await claude('get_week')).from, mo, 'am Sonntag die nächste Woche'); at('2026-12-24T08:00:00Z');
  const u = (await claude('update_tasks', { tasks: [{ id: a.id, daily_mission: true }, { id: e.id, daily_mission: true }] }));
  assert.deepEqual([u.updated.map((t) => t.daily_mission), u.failures.length], [[mo], 1]); assert.match(u.failures[0].error, /schon 2/);
  const n1 = (await claude('add_tasks', { tasks: [{ title: 'Neu', when: '2026-12-29', priority: 3, daily_mission: true }] })).created[0];
  assert.deepEqual([n1.daily_mission, n1.priority, !!n1.note], ['2026-12-29', 1, true]);
  assert.deepEqual((await claude('get_task_history', { id: a.id })).events.map((h) => [h.by, h.what, h.to]), [['Nic', 'Daily Mission für', d], ['Nic', 'verschoben', mo], ['Nic', 'keine Daily Mission mehr', null], ['Claude', 'Daily Mission für', mo]]);
  assert.deepEqual((await claude('get_overview')).daily_missions_today, []);
  db.exec('DELETE FROM tasks; DELETE FROM completions; DELETE FROM task_log');
  ok('Claude: Woche fürs Briefing, Missions setzen, Historie');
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
  assert.deepEqual((await widgetData(env)).tasks.filter((t) => t.id === id).map((t) => [t.title, t.moved, t.top]), [['Keller', 2, false]]);
  await T.updateTask(env, id, { mission: true }); at(day(11) + 'T10:01:00Z'); await move(10); // „Rückgängig“ of the 10th move takes P1 back
  assert.deepEqual([await now(), (await T.getTask(env, id)).mission], [[9, 2, 1], null], 'ohne P1 keine Mission'); at(day(11) + 'T10:20:00Z'); await move(11);
  await env.DB.prepare("DELETE FROM task_log WHERE kind = 'mission'").run();
  const h = await claude('get_task_history', { id });
  assert.match(h.created_at, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.deepEqual([h.created_by, h.postponed, h.events.length], ['Nic', 10, 13]);
  assert.deepEqual(h.events.slice(0, 2), [{ at: '2026-12-25 11:00', by: 'Nic', what: 'verschoben', from: day(0), to: day(1) }, { at: '2026-12-26 11:00', by: 'Claude', what: 'verschoben', from: day(1), to: day(2) }]);
  assert.deepEqual(h.events.at(-1), { at: '2027-01-04 11:20', by: 'automatisch', what: 'Priorität geändert', from: 'P2', to: 'P1' });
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
{ // colour of a task: its area, repeating tasks in the second tone
  const { taskTone, AREA_COLORS } = await import('../public/js/rules.js');
  const work = await T.createProject(env, { name: 'Arbeit', kind: 'area', color: '#3478F6' }), list = await T.createProject(env, { name: 'Wochenplan', area_id: work.id, color: '#34c759' });
  const odd = await T.createProject(env, { name: 'Verein', kind: 'area', color: '#123456' }), alone = await T.createProject(env, { name: 'Ohne Bereich', color: '#ff2d55' });
  const all = await T.listProjects(env), every = { freq: 'week', interval: 1 }, tone = (p, recurrence = null) => taskTone({ project_id: p, recurrence }, all);
  assert.deepEqual([tone(work.id), tone(work.id, every), tone(list.id), tone(list.id, every)], ['#3478F6', '#5ac8fa', '#3478F6', '#5ac8fa']);
  assert.deepEqual([tone(odd.id), tone(odd.id, every), tone(alone.id), tone('inbox', every), tone('weg')], ['#123456', '#123456', null, null, null]);
  assert.ok(AREA_COLORS.every(([a, , b]) => a !== b && /^#[0-9a-f]{6}$/.test(a + '') && /^#[0-9a-f]{6}$/.test(b)));
  const d = (await widgetData(env)).today;
  await T.createTask(env, { title: 'Farbe', project_id: list.id, due_date: d, recurrence: every }); await T.createTask(env, { title: 'Grau', due_date: d });
  const w = (await widgetData(env)).tasks;
  assert.deepEqual(['Farbe', 'Grau'].map((x) => w.find((y) => y.title === x).tone), ['#5ac8fa', null]);
  ok('Farbe nach Bereich, wiederkehrend im zweiten Ton');
}
{ // how full a day is
  const { dayLoad } = await import('../public/js/rules.js');
  const l = dayLoad({ events: [[600, 660], [540, 630], [840, 900]], tasks: [{ duration_min: 45 }, { duration_min: null }, {}], done: 15, cap: 540 });
  assert.deepEqual(l, { ev: 180, task: 60, sum: 240, cap: 540, free: 300, over: 0, bare: 2 }); // 9:00–11:00 counts once
  assert.deepEqual([dayLoad({ events: [[0, 1440]], tasks: [], cap: 540 }).over, dayLoad({ cap: 540 }).sum], [900, 0]);
  const start = '2000-01-01T00:00:00.000Z', before = await T.doneSince(env, start);
  const t = await T.createTask(env, { title: 'Dauer eins', duration_min: 40 }), r = await T.createTask(env, { title: 'Dauer zwei', due_date: '2026-12-24', duration_min: 20, recurrence: { freq: 'day', interval: 1 } });
  await T.completeTask(env, t.id); await T.completeTask(env, r.id);
  const now = await T.doneSince(env, start);
  assert.deepEqual([now.n - before.n, now.min - before.min], [2, 60]); assert.deepEqual(await T.doneSince(env, '2999-01-01T00:00:00.000Z'), { n: 0, min: 0 });
  await T.updateUserSettings(env, { day_hours: 7 }); assert.equal((await T.getUserSettings(env)).day_hours, 7);
  await assert.rejects(T.updateUserSettings(env, { day_hours: 0 }), /Ungültig/);
  ok('Tagesauslastung');
}
console.log(`\n${n} Gruppen ok`);
