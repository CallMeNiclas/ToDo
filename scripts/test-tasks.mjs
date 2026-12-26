// Saving tasks: planned reminders, repeating tasks, „In 1 Std.“, and how the server talks to the database. In-memory database.
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv } from './lib/db.mjs';
import * as T from '../src/tasks.js';
import { snooze } from '../src/native.js';
import { gather, later, requestEnv } from '../src/util.js';

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-28T09:02:00Z') }); // Monday, 10:02 in Berlin
const { db, env } = testEnv();
/** Planned pushes of a task as „28. 14:00“, a deadline with !. */
const plan = (id) => db.prepare('SELECT fire_at, kind FROM notifications WHERE task_id = ? AND sent_at IS NULL ORDER BY fire_at').all(id)
  .map((r) => new Date(r.fire_at).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(/^(\d+)\D+/, '$1. ') + (r.kind === 'deadline' ? '!' : ''));
let n = 0;
const ok = (name) => { n++; console.log('✓', name); };

{
  const t = await T.createTask(env, { title: 'Anruf', due_date: '2026-12-28', due_time: '14:00', deadline: '2026-12-30' });
  assert.deepEqual(plan(t.id), ['28. 14:00', '30. 08:00!']);
  assert.equal(t.sort, 1); assert.ok(t.created_at); assert.deepEqual(t.reminders, []);
  await T.updateTask(env, t.id, { title: 'Anruf bei Anna' }); assert.equal(plan(t.id).length, 2);
  await T.updateTask(env, t.id, { due_time: '15:00', reminders: [{ before: 15 }] }); assert.deepEqual(plan(t.id), ['28. 14:45', '30. 08:00!']);
  await T.updateTask(env, t.id, { reminders: [], deadline: null });
  await T.updateUserSettings(env, { default_reminder_min: '10' }); assert.deepEqual(plan(t.id), ['28. 14:50'], 'neue Einstellung gilt auch für schon Geplantes');
  await T.updateUserSettings(env, { default_reminder_min: '0', deadline_time: '07:00' }); assert.deepEqual(plan(t.id), ['28. 15:00']);
  await T.updateUserSettings(env, { deadline_time: '08:00' });
  await T.completeTask(env, t.id); assert.deepEqual(plan(t.id), []);
  await T.uncompleteTask(env, t.id); assert.deepEqual(plan(t.id), ['28. 15:00']);
  ok('Geplante Mitteilungen folgen Aufgabe und Einstellungen');
}
{
  const t = await T.createTask(env, { title: 'Blumen', due_date: '2026-12-28', recurrence: { freq: 'day' }, reminders: [{ time: '18:00' }] });
  assert.deepEqual(plan(t.id), ['28. 18:00']);
  const { task } = await T.completeTask(env, t.id);
  assert.deepEqual([task.due_date, task.reminders], ['2026-12-29', [{ at: '2026-12-29T18:00' }]]); assert.deepEqual(plan(t.id), ['29. 18:00'], 'erinnert auch beim nächsten Mal');
  const back = await T.uncompleteTask(env, t.id, { due_date: '2026-12-28' });
  assert.deepEqual([back.due_date, back.reminders], ['2026-12-28', [{ at: '2026-12-28T18:00' }]]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM completions WHERE task_id = ?').get(t.id).n, 0);

  const u = await T.createTask(env, { title: 'Tabletten', due_date: '2026-12-28', due_time: '12:00', recurrence: { freq: 'day' }, reminders: [{ before: 5 }, { at: '2026-12-28T13:00' }] });
  const done = (await T.completeTask(env, u.id)).task;
  assert.deepEqual(done.reminders, [{ before: 5 }], 'mit eigener Uhrzeit war die feste nur für heute'); assert.deepEqual(plan(u.id), ['29. 11:55']);
  const undone = await T.uncompleteTask(env, u.id, { due_date: '2026-12-28', reminders: [{ before: 5 }, { at: '2026-12-28T13:00' }] });
  assert.equal(undone.reminders.length, 2); assert.deepEqual(plan(u.id), ['28. 11:55', '28. 13:00']);
  ok('Wiederkehrend: feste Erinnerungen ziehen mit, „Rückgängig“ holt sie zurück');
}
{
  const t = await T.createTask(env, { title: 'Paket', due_date: '2026-12-28', due_time: '14:00', reminders: [{ at: '2026-12-28T10:00' }] });
  await T.updateTask(env, t.id, { due_date: '2026-12-29' }); assert.deepEqual(plan(t.id), ['29. 14:00'], 'vorbei, bevor die Aufgabe verschoben wurde: wieder zur Uhrzeit');
  await T.updateTask(env, t.id, { due_date: '2026-12-30', reminders: [{ at: '2026-12-29T18:00' }] }); assert.deepEqual(plan(t.id), ['29. 18:00'], 'eine, die noch kommt, reicht');
  ok('Verschoben: eine alte feste Erinnerung verhindert die neue nicht');
}
{
  const t = await T.createTask(env, { title: 'Müll', due_date: '2026-12-28', due_time: '10:00', recurrence: { freq: 'day' } });
  const s = await snooze(env, { task_id: t.id }); assert.deepEqual([s.due_time, s.usual_time], ['11:05', '10:00']); assert.deepEqual(plan(t.id), ['28. 11:05']);
  assert.equal((await T.completeTask(env, t.id)).task.due_time, '10:00', 'beim nächsten Mal wieder wie immer');
  const u = await T.createTask(env, { title: 'Post', due_date: '2026-12-28', reminders: [{ at: '2026-12-28T10:00' }] });
  await snooze(env, { task_id: u.id }); assert.deepEqual(plan(u.id), ['28. 11:05'], 'auch mit eigener Erinnerung');
  const v = await snooze(env, { task_id: u.id, until: 'tomorrow' }); assert.deepEqual([v.due_date, v.due_time], ['2026-12-29', '11:05']);
  await assert.rejects(snooze(env, { task_id: 'gibtsnicht' }), T.InputError);
  ok('„In 1 Std.“ und „Morgen“ auf einer Mitteilung');
}
{
  const p = await T.createProject(env, { name: 'Alt' }), t = await T.createTask(env, { title: 'x', project_id: p.id, due_date: '2026-12-28' });
  await T.updateTask(env, t.id, { due_date: '2026-12-29' }); assert.equal((await T.getTask(env, t.id)).postponed, 1);
  await T.deleteProject(env, p.id); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM task_log WHERE task_id = ?').get(t.id).n, 0);
  await assert.rejects(T.createTask(env, { title: 'y', project_id: p.id }), /Projekt nicht gefunden/);
  await assert.rejects(T.setChecked(env, t.id, true), T.InputError);
  const id = 'a'.repeat(16), a = await T.createTask(env, { id, title: 'einmal' }); assert.equal((await T.createTask(env, { id, title: 'zweimal' })).title, 'einmal'); assert.equal(a.id, id);
  ok('Projekt löschen räumt auf, doppelt gesendet zählt einmal');
}
{
  const p = await T.createProject(env, { name: 'Liste' }), t = await T.createTask(env, { title: 'mit Punkten', project_id: p.id }), c = await T.createTask(env, { title: 'Punkt', parent_id: t.id });
  await T.setChecked(env, c.id, true); const has = async (o) => (await T.listOpenTasks(env, o)).some((x) => x.id === c.id);
  assert.deepEqual([await has(), await has({ checked: true })], [false, true], 'abgehakte Punkte bleiben in der App sichtbar');
  await T.completeTask(env, t.id); assert.equal(await has({ checked: true }), false, 'bis die Aufgabe fertig ist');
  assert.equal((await T.doneByProject(env))[p.id], 1); assert.deepEqual((await T.listCompleted(env, 10, p.id)).map((x) => x.id), [t.id]);
  const r = await T.createTask(env, { title: 'täglich', due_date: '2026-12-28', recurrence: { freq: 'day', interval: 1 } }), once = await T.completeTask(env, r.id, { due_date: '2026-12-28' }), twice = await T.completeTask(env, r.id, { due_date: '2026-12-28' });
  assert.equal(twice.task.due_date, once.task.due_date, 'doppelt gesendet hakt nur einmal ab'); assert.ok(twice.recurred);
  ok('Checkliste, Erledigte je Projekt, doppelt abgehakt');
}
{
  let trips = 0;
  const DB = gather({ prepare: (q) => env.DB.prepare(q), batch: (l) => { trips++; return env.DB.batch(l); } });
  const [a, b, c] = await Promise.all([DB.prepare('SELECT 1 AS x').first(), DB.prepare('SELECT ? AS x').bind(2).all(), DB.batch([DB.prepare('SELECT 3 AS x'), DB.prepare('SELECT 4 AS x')])]);
  assert.deepEqual([a.x, b.results[0].x, c.map((r) => r.results[0].x), trips], [1, 2, [3, 4], 1], 'ein Weg für alle');
  assert.equal(await DB.prepare('SELECT 1 AS x WHERE 1 = 0').first(), null);
  const [good, bad] = await Promise.allSettled([DB.prepare('SELECT 5 AS x').first(), DB.prepare('SELECT * FROM gibtsnicht').all()]);
  assert.equal(good.value.x, 5); assert.equal(bad.status, 'rejected', 'nur die eine schlägt fehl');
  await DB.batch([DB.prepare("INSERT INTO settings (key, value) VALUES ('t', '1')"), DB.prepare("UPDATE settings SET value = '2' WHERE key = 't'")]); assert.equal(await T.getSetting({ DB }, 't'), '2');
  const work = [], e = requestEnv(env, { waitUntil: (p) => work.push(p) });
  assert.equal(await later(e, Promise.resolve(1)), undefined); await later(env, Promise.reject(new Error('egal'))); assert.equal(work.length, 1); assert.equal(e.TIMEZONE, 'Europe/Berlin');
  ok('Abfragen gehen zusammen auf den Weg, Nebenarbeit läuft nach der Antwort');
}
console.log(`\n${n} Gruppen ok`);
