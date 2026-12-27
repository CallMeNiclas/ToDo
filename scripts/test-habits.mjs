// Habits: rules, streaks, goal history, focus time, reminders, suggestions, statistics. Runs on an in-memory
// SQLite with the real migrations – no server needed:  node scripts/test-habits.mjs
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv } from './lib/db.mjs';
import * as H from '../src/habits.js';
import * as R from '../public/js/habits.js';
import { focusAction, focusCron } from '../src/focus.js';
import { getStats, getWrapped } from '../src/stats.js';
import { nativeAlert } from '../src/native.js';
import { callTool } from '../src/mcp.js';
import { createTask, updateTask, completeTask } from '../src/tasks.js';

const at = (iso) => mock.timers.setTime(Date.parse(iso));
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T08:00:00Z') });

const { db, env } = testEnv();
const sent = [];
const deliver = async (_e, m) => { sent.push(m); return { devices: 1, ok: 1, gone: 0, retryable: 0, errors: [] }; };
const log = async () => {};
const cron = async (iso) => { at(iso); sent.length = 0; await H.habitCron(env, deliver, log, new Date()); return sent.map((m) => `${m.title} | ${m.body}`); };
const get = async (id) => (await H.listHabits(env)).find((h) => h.id === id);
const st = async (id) => R.habitState(await get(id), '2026-12-24');
const fails = (p, re) => assert.rejects(p, re);
let n = 0;
const ok = (name) => { n++; console.log('✓', name); };

// start habits
{
  const l = await H.listHabits(env);
  assert.deepEqual(l.map((h) => [h.name, h.kind, h.goals[0].goal]), [['Schritte', 'number', 8000], ['AG1', 'check', 1]]);
  ok('Start-Habits Schritte und AG1');
}
// numbers as people type them
{
  assert.equal(H.parseNumber('6.900'), 6900); assert.equal(H.parseNumber('6900'), 6900); assert.equal(H.parseNumber('82,4'), 82.4);
  assert.equal(H.parseNumber('12.500,5'), 12500.5); assert.equal(H.parseNumber('7.5'), 7.5);
  for (const bad of ['', 'abc', '-3', '1e99']) assert.throws(() => H.parseNumber(bad));
  ok('Zahlen: 6.900 / 6900 / 82,4');
}
// water: entries add up, one that is sent twice counts once
{
  at('2026-12-24T08:00:00Z');
  const w = await H.createHabit(env, { name: 'Wasser trinken', kind: 'number', goal: 2.5, unit: 'Liter' }), log = async (b) => (await H.logHabit(env, w.id, b)).log['2026-12-24']?.[0] || 0;
  assert.equal(w.icon, 'glass'); assert.ok(R.addsUp(w)); assert.ok(!R.addsUp(await get('steps'))); assert.ok(!R.addsUp({ ...w, opts: { add: false } }));
  assert.equal(await log({ add: .5, key: 'aaaaaaaa' }), .5); assert.equal(await log({ add: '0,25', key: 'bbbbbbbb' }), .75);
  assert.equal(await log({ add: .25, key: 'bbbbbbbb' }), .75, 'zweimal gesendet'); assert.equal(await log({ add: .33 }), 1.08); assert.equal(await log({ add: -.33 }), .75);
  assert.equal(await log({ add: .5, key: 'aaaaaaaa' }), .75, 'alte Schlüssel bleiben bekannt'); assert.equal(await log({ value: 1 }), 1); assert.equal(await log({ add: -5 }), 0);
  await Promise.all([1, 2, 3, 4].map((i) => H.logHabit(env, w.id, { add: .25, key: 'gleich' + i })));
  assert.equal(await log({ add: .25 }), 1.25, 'vier gleichzeitige Tipps zählen alle'); assert.equal(await log({ value: 0 }), 0); assert.equal(await log({ add: -1 }), 0);
  await fails(H.logHabit(env, w.id, { add: 'viel' }), /Zahl/); await fails(H.logHabit(env, 'ag1', { add: 1 }), /nur bei Zahlen/);
  const tile = async (v) => { await H.logHabit(env, w.id, { value: v }); const t = H.widgetHabits(await H.listHabits(env), '2026-12-24', 'Europe/Berlin').find((x) => x.id === w.id); return [t.icon, t.glass]; };
  assert.deepEqual([await tile(0), await tile(.1), await tile(1.25), await tile(2.4), await tile(2.5)], [['drop', 0], ['drop', 1], ['drop', 2], ['drop', 3], ['drop', 4]]);
  await H.updateHabit(env, w.id, { times: ['10:00'] }); await H.logHabit(env, w.id, { value: 0 });
  assert.deepEqual(await cron('2026-12-24T09:00:00Z'), ['Wasser trinken: noch 2,5 Liter | Heute noch nichts eingetragen']); assert.equal(sent[0].category, 'HABIT_ADD');
  await callTool(env, 'log_habit', { habit: 'Wasser trinken', add: .25 }); const v = await callTool(env, 'log_habit', { habit: 'Wasser trinken', add: .5 }); assert.deepEqual([v.value, v.adds_up], [.75, true]);
  assert.equal((await callTool(env, 'manage_habit', { action: 'update', habit: 'Wasser trinken', adds_up: false })).adds_up, undefined);
  await H.deleteHabit(env, w.id); at('2026-12-24T08:00:00Z');
  ok('Wasser: Einträge zählen zusammen, doppelt Gesendetes einmal, Glas im Widget, Erinnerung, Claude');
}
// entries, done, streak
{
  let h = await H.logHabit(env, 'steps', { value: '6.900' });
  let s = R.habitState(h, '2026-12-24');
  assert.deepEqual([s.value, s.left, s.done, s.at], [6900, 1100, false, null]);
  h = await H.logHabit(env, 'steps', { value: 8200 });
  s = R.habitState(h, '2026-12-24');
  assert.ok(s.done && s.at && s.streak === 1);
  const first = s.at;
  at('2026-12-24T09:00:00Z');
  h = await H.logHabit(env, 'steps', { value: 9000 });
  assert.equal(R.habitState(h, '2026-12-24').at, first, 'Uhrzeit bleibt die des Erreichens');
  for (const d of ['2026-12-23', '2026-12-22', '2026-12-20']) h = await H.logHabit(env, 'steps', { day: d, value: 8000 });
  s = R.habitState(h, '2026-12-24');
  assert.equal(s.streak, 3); assert.equal(h.start_day, '2026-12-20');
  assert.equal(R.habitState(h, '2026-12-25').streak, 3, 'offener Tag unterbricht nicht');
  assert.equal(R.habitState(h, '2026-12-26').streak, 0, 'verpasster Tag beendet die Serie');
  h = await H.logHabit(env, 'steps', { day: '2026-12-21', value: 8001 });
  assert.equal(R.habitState(h, '2026-12-24').streak, 5, 'nachgetragen');
  h = await H.logHabit(env, 'steps', { value: 0 });
  assert.equal(R.habitState(h, '2026-12-24').done, false); assert.equal(R.habitState(h, '2026-12-24').streak, 4);
  await fails(H.logHabit(env, 'steps', { day: '2026-12-25', value: 1 }), /Tag/); await fails(H.logHabit(env, 'nix', { value: 1 }), /nicht gefunden/);
  await fails(H.logHabit(env, 'steps', { value: '' }), /fehlt/); await fails(H.logHabit(env, 'steps', { value: '..' }), /Zahl/);
  ok('Einträge, Uhrzeit, Serie, Nachtragen');
}
// changing the goal keeps older days
{
  const h = await H.updateHabit(env, 'steps', { goal: '10.000' });
  assert.deepEqual(h.goals.map((g) => g.goal), [8000, 10000]);
  assert.equal(R.periodState(h, '2026-12-23').done, true); assert.equal(R.goalOn(h, '2026-12-24'), 10000);
  const again = await H.updateHabit(env, 'steps', { goal: 9000, times: ['20:30', '12:00', '12:00'] });
  assert.deepEqual(again.goals.map((g) => g.goal), [8000, 9000]); assert.deepEqual(again.times, ['12:00', '20:30']);
  assert.equal((await H.updateHabit(env, 'steps', { goal: 8000 })).goals.length, 1, 'zurück auf das alte Ziel');
  await fails(H.updateHabit(env, 'steps', { kind: 'check' }), /stehen fest/);
  await H.updateHabit(env, 'steps', { times: ['12:00', '17:00', '20:30'] });
  ok('Ziel ändern: alte Tage behalten ihr Ziel');
}
// weekly habits
{
  const h = await H.createHabit(env, { name: 'Laufen', category: 'Bewegung', color: '#2fa858', kind: 'check', period: 'week', goal: 2 });
  assert.equal(h.icon, 'shoe'); assert.equal(h.goals[0].from, '2026-12-21');
  await H.logHabit(env, h.id, { value: 1 });
  let s = await st(h.id); assert.deepEqual([s.value, s.goal, s.done, s.dayValue, s.streak], [1, 2, false, 1, 0]);
  await H.logHabit(env, h.id, { day: '2026-12-22', value: 1 });
  s = await st(h.id); assert.ok(s.done && s.streak === 1);
  for (const d of ['2026-12-15', '2026-12-18', '2026-12-08', '2026-12-09']) await H.logHabit(env, h.id, { day: d, value: 1 });
  s = await st(h.id); assert.equal(s.streak, 3);
  assert.deepEqual(R.lastPeriods(await get(h.id), '2026-12-24', 5).map((p) => p.value), [0, 0, 2, 2, 2]);
  await H.deleteHabit(env, h.id);
  assert.equal(await get(h.id), undefined);
  assert.equal((await H.updateHabit(env, h.id, { archived: false })).run, 3, 'Löschen rückgängig'); await H.deleteHabit(env, h.id);
  ok('Wöchentlich: 2× pro Woche, Wochen-Serie, Löschen + Rückgängig');
}
// focus: timer counts for the habit, one round without a break
{
  const h = await H.createHabit(env, { name: 'Gehirndump', kind: 'focus', goal: 10 });
  at('2026-12-24T10:00:00Z');
  let f = await focusAction(env, { action: 'start', habit_id: h.id }, deliver);
  assert.equal(f.state.duration, 600); assert.equal(f.task_title, 'Gehirndump');
  at('2026-12-24T10:04:00Z');
  await focusAction(env, { action: 'stop' }, deliver);
  let s = await st(h.id); assert.deepEqual([s.value, s.done], [4, false]);
  f = await focusAction(env, { action: 'start', habit_id: h.id }, deliver); assert.equal(f.state.duration, 360, 'nur noch der Rest');
  at('2026-12-24T10:10:00Z'); sent.length = 0;
  await focusCron(env, deliver);
  s = await st(h.id); assert.deepEqual([s.value, s.done], [10, true]);
  assert.match(sent[0].title, /Gehirndump geschafft/); assert.equal((await focusAction(env, { action: 'tick' }, deliver)).state, null);
  // a check habit with a focus timer: ticked when the timer is through, not when it is stopped
  const c = await H.createHabit(env, { name: 'Lesen', kind: 'check', focus_min: 5 });
  await focusAction(env, { action: 'start', habit_id: c.id }, deliver); at('2026-12-24T10:12:00Z'); await focusAction(env, { action: 'stop' }, deliver);
  assert.equal((await st(c.id)).done, false);
  await focusAction(env, { action: 'start', habit_id: c.id }, deliver); at('2026-12-24T10:17:00Z'); await focusCron(env, deliver);
  assert.equal((await st(c.id)).done, true);
  // the normal timer still has breaks
  f = await focusAction(env, { action: 'start', minutes: 25 }, deliver); assert.ok(!f.state.habit_id); at('2026-12-24T10:42:00Z');
  f = await focusAction(env, { action: 'tick' }, deliver); assert.equal(f.state.phase, 'short'); await focusAction(env, { action: 'stop' }, deliver);
  await H.deleteHabit(env, c.id); await H.updateHabit(env, h.id, { times: [] });
  ok('Fokus: zählt für den Habit, hakt nur bei vollem Timer ab');
}
// reminders (Berlin = UTC+1)
{
  assert.deepEqual(await cron('2026-12-25T07:59:00Z'), []);
  assert.deepEqual(await cron('2026-12-25T08:00:00Z'), ['AG1 | Heute noch offen']);
  assert.equal(sent[0].category, 'HABIT_CHECK'); assert.equal(sent[0].habitId, 'ag1');
  assert.deepEqual(await cron('2026-12-25T08:01:00Z'), [], 'nur einmal');
  assert.deepEqual(await cron('2026-12-25T11:00:00Z'), ['Schritte | Wie viele sind es bis jetzt? Ziel: 8.000']);
  assert.deepEqual(await cron('2026-12-25T12:00:00Z'), ['AG1 | Heute noch offen · 2. Erinnerung']);
  await H.snoozeHabit(env, 'ag1');
  await H.logHabit(env, 'steps', { value: '5.240' });
  assert.deepEqual(await cron('2026-12-25T13:00:00Z'), ['AG1 | Heute noch offen'], 'Später = in einer Stunde');
  await H.logHabit(env, 'ag1', { value: 1 });
  assert.deepEqual(await cron('2026-12-25T16:00:00Z'), ['Schritte: noch 2.760 | Letzter Stand: 5.240 von 8.000']);
  assert.deepEqual(await cron('2026-12-25T17:00:00Z'), [], 'erledigt = Ruhe');
  await H.logHabit(env, 'steps', { value: 8000 });
  assert.deepEqual(await cron('2026-12-25T19:30:00Z'), []);
  assert.deepEqual(await cron('2026-12-26T10:00:00Z'), [], 'zwei Stunden zu spät: verfällt');
  assert.deepEqual(await cron('2026-12-26T11:20:00Z'), ['Schritte | Wie viele sind es bis jetzt? Ziel: 8.000'], '20 Minuten zu spät kommt noch');
  const w = await H.createHabit(env, { name: 'Wiegen', kind: 'number', unit: 'kg', period: 'week', days: [7], times: ['13:00'] });
  assert.equal(w.icon, 'scale'); await H.updateHabit(env, 'ag1', { times: [] }); await H.updateHabit(env, 'steps', { times: [] });
  assert.deepEqual(await cron('2026-12-26T12:00:00Z'), [], 'nur sonntags');
  assert.deepEqual(await cron('2026-12-27T12:00:00Z'), ['Wiegen | Diese Woche noch nicht eingetragen']);
  await H.logHabit(env, w.id, { value: '82,4' });
  assert.equal(R.habitState(await get(w.id), '2026-12-27').done, true);
  await H.updateHabit(env, w.id, { times: ['12:30'] });
  assert.deepEqual(await cron('2026-12-27T12:05:00Z'), [], 'neue, schon vergangene Uhrzeit feuert nicht nach');
  // without a goal the latest entry of the week counts, not the sum
  await H.logHabit(env, w.id, { day: '2026-12-25', value: 83 }); assert.equal(R.habitState(await get(w.id), '2026-12-27').value, 82.4);
  await H.deleteHabit(env, w.id);
  ok('Erinnerungen: mehrmals am Tag, nur solange offen, Später, Wochentage');
}
// push to the iPhone: buttons (category) and the habit's id travel with it
{
  const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pem = Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64');
  const app = { ...env, APNS_KEY_P8: `-----BEGIN PRIVATE KEY-----\n${pem}\n-----END PRIVATE KEY-----`, APNS_KEY_ID: 'K', APPLE_TEAM_ID: 'T', APNS_HOST: 'https://apns.test' };
  db.exec("INSERT INTO native_devices (id, name, token_hash, apns_token, created_at) VALUES ('d', 'iPhone', 'x', 'abc', '2026-12-24')");
  const real = globalThis.fetch, got = [];
  globalThis.fetch = async (url, o) => { got.push(JSON.parse(o.body)); return new Response(null, { status: 200 }); };
  await nativeAlert(app, { title: 'Schritte: noch 2.760', body: 'b', tag: 'habit-steps', path: '/#/habits/steps', habitId: 'steps', category: 'HABIT_NUMBER' });
  await nativeAlert(app, { title: 'Aufgabe', body: 'b', tag: 'x', taskId: 't1' });
  globalThis.fetch = real;
  assert.deepEqual(got.map((p) => [p.aps.category, p.habit_id, p.task_id, p.path]), [['HABIT_NUMBER', 'steps', undefined, '/#/habits/steps'], ['TASK', undefined, 't1', '/']]);
  db.exec('DELETE FROM native_devices');
  ok('Push an die App: Knöpfe je Art');
}
// suggestions
{
  at('2026-12-28T08:00:00Z');
  assert.equal(await H.suggestHabit(env), null);
  await createTask(env, { title: 'Bericht schicken', due_date: '2026-12-28', recurrence: { freq: 'week', days: [1] } });
  const w = await createTask(env, { title: '⚖️ Wiegen', due_date: '2027-01-01', due_time: '07:30', recurrence: { freq: 'week', days: [5] } });
  let s = await H.suggestHabit(env);
  assert.equal(s.text, '„Wiegen“ steht jeden Freitag als Todo da. Lieber als Habit mit Verlauf?');
  assert.deepEqual(s.preset, { name: 'Wiegen', period: 'week', goal: 1, days: [5], times: ['07:30'] }); assert.deepEqual(s.tasks, [w.id]);
  await H.dismissSuggestion(env, s.key); assert.equal(await H.suggestHabit(env), null, 'heute Ruhe');
  at('2026-12-29T08:00:00Z'); assert.equal((await H.suggestHabit(env)).name, 'Bericht schicken');
  for (let i = 0; i < 3; i++) await createTask(env, { title: 'Pflanzen gießen' });
  assert.match((await H.suggestHabit(env)).text, /3× angelegt/);
  await H.dismissSuggestion(env, 'pflanzen gießen'); await H.dismissSuggestion(env, 'bericht schicken');
  at('2026-12-30T08:00:00Z'); assert.equal(await H.suggestHabit(env), null);
  const k = await createTask(env, { title: 'Keller aufräumen', due_date: '2026-12-30' });
  for (const [h, d] of [['09', '2026-12-31'], ['10', '2027-01-01'], ['11', '2027-01-02']]) { at(`2026-12-30T${h}:00:00Z`); await updateTask(env, k.id, { due_date: d }); }
  assert.match((await H.suggestHabit(env)).text, /schon 3× verschoben/);
  await completeTask(env, k.id); assert.equal(await H.suggestHabit(env), null);
  ok('Vorschläge: Wiederholung, 3× angelegt, 3× verschoben, Nein danke');
}
// statistics and Wrapped
{
  const s = await getStats(env);
  const h = s.habits.find((x) => x.id === 'steps');
  assert.equal(h.log['2026-12-23'][0], 8000);
  assert.ok(s.focus.tasks.some((t) => t.title === 'Gehirndump' && t.s === 840 - 240));
  // 20.–26.: 24. offen geblieben, 26.–29. ohne Eintrag, 30. läuft
  const c = R.countedPeriods(h, '2026-12-01', '2026-12-31', '2026-12-30');
  assert.deepEqual([c.filter((p) => p.done).length, c.length], [5, 10]);
  const w = await getWrapped(env, '2026-12');
  assert.deepEqual(w.habits.number, { name: 'Schritte', unit: 'Schritte', total: 40001, done: 5, n: 10, period: 'day' });
  assert.deepEqual([w.habits.best.n, w.habits.best.name], [4, 'Schritte']); assert.equal(w.habits.focus_name, 'Gehirndump'); assert.equal(w.habits.focus_seconds, 600);
  assert.equal((await getWrapped(env, '2026-11')).habits, null);
  ok('Statistik und Wrapped');
}
// longest streak and the quota of the last 30 days
{
  at('2026-12-30T08:00:00Z');
  let h = await get('steps'); assert.equal(h.best, 4);
  db.prepare("UPDATE habit_items SET best = NULL WHERE id = 'steps'").run(); // a habit from before the column
  h = await get('steps'); assert.equal(h.best, 4); assert.equal(db.prepare("SELECT best FROM habit_items WHERE id = 'steps'").get().best, 4);
  const q = R.quota(h, '2026-12-30'); assert.deepEqual([q.done, q.n, q.pct, q.since], [5, 10, 50, h.start_day]);
  const day = (d, i) => new Date(Date.parse(d) + i * 864e5).toISOString().slice(0, 10), long = { ...h, start_day: '2026-10-01', log: Object.fromEntries([...Array(35)].map((_, i) => [day('2026-11-26', i), [i % 2 ? 9000 : 100, null]])) };
  const l = R.quota(long, '2026-12-30'); assert.deepEqual([l.n, l.since], [29, null]); assert.ok(l.pct >= 48 && l.pct <= 52); // today is still open
  const wk = { ...long, kind: 'check', period: 'week', goals: [{ from: '2026-10-01', goal: 1 }], log: { '2026-12-03': [1], '2026-12-10': [1], '2026-12-22': [1], '2026-12-29': [1] } };
  assert.deepEqual([R.quota(wk, '2026-12-30').done, R.quota(wk, '2026-12-30').n], [3, 4]);
  assert.equal(R.quota({ ...h, start_day: '2026-12-30', log: {} }, '2026-12-30'), null);
  const v = H.habitView(h, '2026-12-30'); assert.deepEqual([v.longest_streak, v.quota], ['4 Tage', '50 % (5 von 10 Tagen)']);
  ok('Rekord und Quote');
}
console.log(`\n${n} Gruppen ok`);
