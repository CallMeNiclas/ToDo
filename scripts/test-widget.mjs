// Habits in the iPhone widget: tiles, tap preview, tomorrow, course, focus, refresh push.   node scripts/test-widget.mjs
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv, fakeApns } from './lib/db.mjs';
import * as H from '../src/habits.js';
import { widgetData, widgetCron, placeGrid } from '../src/native.js';
import * as T from '../src/tasks.js';
import { handleApi } from '../src/api.js';
import { callTool } from '../src/mcp.js';
import { focusAction } from '../src/focus.js';

const at = (iso) => mock.timers.setTime(Date.parse(iso));
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T08:04:00Z') }); // Thursday 09:04
const { env: plain } = testEnv();
const { env, take } = await fakeApns(plain);
let n = 0;
const ok = (name) => { n++; console.log('✓', name); };
const w = async () => widgetData(env);
const tile = async (name, key = 'habits') => { const t = (await w())[key].find((x) => x.name === name); return t && [t.p, t.done, t.sub]; };

const [steps, ag1] = await H.listHabits(env);
{
  assert.deepEqual(await tile('Schritte'), [0, false, 'noch 8.000']);
  assert.deepEqual(await tile('AG1'), [0, false, 'offen']);
  await H.logHabit(env, steps.id, { value: '6.900' });
  await H.logHabit(env, ag1.id, { value: 1 });
  assert.deepEqual(await tile('Schritte'), [0.86, false, 'noch 1.100']);
  assert.deepEqual(await tile('AG1'), [1, true, 'erledigt 09:04']);
  await H.logHabit(env, steps.id, { value: 8136 });
  assert.deepEqual(await tile('Schritte'), [1, true, '8.136 geschafft']);
  await H.logHabit(env, steps.id, { value: 6900 });
  ok('Kacheln wie in „Heute“');
}
{
  const flip = async (name) => { const f = (await w()).habits.find((x) => x.name === name).flip; return f && [f.p, f.done, f.sub]; };
  assert.deepEqual(await flip('AG1'), [0, false, 'offen']);
  assert.equal(await flip('Schritte'), null);
  const run = await H.createHabit(env, { name: 'Laufen', kind: 'check', period: 'week', goal: 2 });
  assert.deepEqual([await tile('Laufen'), await flip('Laufen')], [[0, false, 'Woche: 0/2'], [0.5, true, 'Woche: 1/2']]);
  await H.logHabit(env, run.id, { value: 1, day: '2026-12-22' }); await H.logHabit(env, run.id, { value: 1, day: '2026-12-23' });
  assert.equal(await tile('Laufen'), undefined, 'Wochenziel schon gestern geschafft: heute nicht mehr da');
  await H.logHabit(env, run.id, { value: 0, day: '2026-12-22' });
  assert.deepEqual([await tile('Laufen'), await flip('Laufen')], [[0.5, false, 'Woche: 1/2'], [1, true, 'Woche: 2/2']]);
  await H.createHabit(env, { name: 'Wochenplan', kind: 'check', period: 'week', goal: 1, days: [5, 6] });
  assert.equal(await tile('Wochenplan'), undefined, 'nur Freitag und Samstag');
  assert.deepEqual(await tile('Wochenplan', 'habits_next'), [0, false, 'Woche: 0/1']);
  const early = await H.createHabit(env, { name: 'Wochenstart', kind: 'check', period: 'week', goal: 3, days: [1, 2, 3] });
  assert.equal(await tile('Wochenstart'), undefined, 'nur an seinen Tagen, auch wenn noch etwas fehlt');
  await H.logHabit(env, early.id, { value: 1 });
  assert.deepEqual(await tile('Wochenstart'), [0.33, true, 'Woche: 1/3'], 'heute nachgeholt: bleibt sichtbar');
  await H.deleteHabit(env, early.id);
  await H.createHabit(env, { name: 'Versteckt', in_today: false });
  assert.equal(await tile('Versteckt'), undefined);
  ok('Antippen, Woche, feste Wochentage, ausgeblendet');
}
{ // the water widget
  assert.equal((await w()).water, null);
  const h = await H.createHabit(env, { name: 'Wasser trinken', kind: 'number', goal: 2.5, unit: 'Liter' });
  const tap = async (add, key) => (await handleApi(new Request(`https://x/api/habits/${h.id}/log`, { method: 'POST', body: JSON.stringify({ add, key, widget: true }) }), env, '/habits/' + h.id + '/log')).json();
  assert.deepEqual((await w()).water, { id: h.id, title: 'Wasser', p: 0, done: false, v: 0, value: '0', goal: 'von 2,5 Liter', goal_short: 'von 2,5 l', streak: null, add: [{ n: .25, t: '0,25' }, { n: .33, t: '0,33' }, { n: .5, t: '0,5' }] });
  const a = (await tap(.25, 'tippeins')).water; assert.deepEqual([a.value, a.p, a.done], ['0,25', .1, false]); assert.deepEqual(a, (await w()).water, 'Antwort auf den Tipp = Daten des Widgets');
  assert.equal((await tap(.25, 'tippeins')).water.value, '0,25', 'zweimal gesendet');
  const b = (await tap(2.25, 'tippzwei')).water; assert.deepEqual([b.value, b.p, b.done, b.streak], ['2,5', 1, true, '1 Tag']);
  assert.deepEqual([(await w()).water_next.value, (await w()).water_next.done, (await w()).water_next.streak], ['0', false, '1 Tag']);
  await H.deleteHabit(env, h.id); const f = await H.createHabit(env, { name: 'Wasser', kind: 'number', unit: 'Liter' }); await H.logHabit(env, f.id, { value: 1 }); const free = (await w()).water; assert.deepEqual([free.p, free.done, free.goal, free.goal_short], [.5, false, 'Liter', 'l']);
  await H.deleteHabit(env, f.id); assert.equal((await w()).water, null);
  ok('Wasser-Widget: Stand, Tipp, Ziel, morgen, ohne Ziel');
}
{ // tomorrow: the plan runs on over midnight
  const t = async (title, x) => (await T.createTask(env, { title, ...x })).id;
  const ids = [await t('Heute noch', { due_date: '2026-12-24', due_time: '22:30' }), await t('Morgen früh', { due_date: '2026-12-25', due_time: '08:00', duration_min: 30 }), await t('Morgen ohne Zeit', { due_date: '2026-12-25' }), await t('Übermorgen', { due_date: '2026-12-26' })];
  const { tasks, tomorrow } = await w(), names = (l) => l.map((x) => x.title), of = (l, title) => l.find((x) => x.title === title);
  assert.equal(tomorrow.today, '2026-12-25');
  assert.ok(names(tasks).includes('Heute noch') && !names(tasks).includes('Morgen früh'));
  assert.deepEqual(names(tomorrow.tasks).filter((x) => names(tasks).includes(x) || /orgen/.test(x)).sort(), ['Heute noch', 'Morgen früh', 'Morgen ohne Zeit']);
  assert.deepEqual([of(tomorrow.tasks, 'Heute noch').overdue, of(tomorrow.tasks, 'Heute noch').g, of(tasks, 'Heute noch').overdue], [true, undefined, false], 'von heute offen: morgen überfällig, ohne Platz im Raster');
  assert.deepEqual([of(tomorrow.tasks, 'Morgen früh').g, of(tomorrow.tasks, 'Morgen früh').end], [[480, 525, 0, 1], '08:30']);
  assert.equal(tomorrow.open, tomorrow.tasks.length);
  const event = (id) => ({ id, title: id, color: '#039be5', dark_ink: true, all_day: false, start: '10:00', end: '11:00' }), keep = (x) => T.setSetting(env, 'widget_events', JSON.stringify(x));
  await keep({ day: '2026-12-24', at: Date.now() - 1000, events: [event('heute')], next: [event('morgen')] });
  let d = await w(); assert.deepEqual([d.events.map((e) => e.id), d.tomorrow.events.map((e) => [e.id, e.g[0]])], [['heute'], [['morgen', 600]]]);
  await keep({ day: '2026-12-23', at: Date.now() - 1000, events: [event('gestern')], next: [event('heute')] });
  d = await w(); assert.deepEqual([d.events.map((e) => e.id), d.tomorrow.events], [['heute'], []], 'Google nicht erreichbar: der gemerkte nächste Tag gilt');
  await keep(null); for (const id of ids) await T.deleteTask(env, id);
  ok('Der nächste Tag für den Zeitstrahl über Mitternacht');
}
{
  assert.deepEqual(await tile('AG1', 'habits_next'), [0, false, 'offen']);
  assert.deepEqual(await tile('Schritte', 'habits_next'), [0, false, 'noch 8.000']);
  ok('Nach Mitternacht wieder offen');
}
{
  await H.logHabit(env, steps.id, { value: 10000, day: '2026-12-23' }); await H.logHabit(env, steps.id, { value: 8000, day: '2026-12-22' });
  const c = (await w()).habit_chart;
  assert.deepEqual([c.name, c.value, c.goal, c.streak, c.line, c.dots], ['Schritte', '6.900', 'von 8.000', '2 Tage', 0.8, false]);
  assert.deepEqual(c.bars.map((b) => [b.label, b.v, b.done, b.now, b.off]), [['Fr', 0, false, false, true], ['Sa', 0, false, false, true], ['So', 0, false, false, true], ['Mo', 0, false, false, true], ['Di', 0.8, true, false, false], ['Mi', 1, true, false, false], ['Do', 0.69, false, true, false]]);
  const list = (await H.listHabits(env)).filter((h) => h.name === 'AG1');
  const d = H.widgetChart(list, '2026-12-24');
  assert.deepEqual([d.dots, d.value, d.goal, d.line, d.bars.length], [true, '1', 'von 1 Tag', null, 7]);
  const k = H.widgetChart((await H.listHabits(env)).filter((h) => h.name === 'Laufen'), '2026-12-24');
  assert.deepEqual([k.dots, k.value, k.goal, k.bars.length, k.bars.at(-1).label], [false, '1', 'von 2 diese Woche', 5, '21.12.']);
  assert.equal(H.widgetChart([], '2026-12-24'), null);
  ok('Verlauf: Schritte, Abhaken, Woche');
}
{
  const f = await H.createHabit(env, { name: 'Lesen', kind: 'focus', goal: 20 });
  assert.deepEqual(await tile('Lesen'), [0, false, 'noch 20 Min.']);
  await focusAction(env, { action: 'start', habit_id: f.id });
  const { focus } = await w();
  assert.deepEqual([focus.habit_id, focus.task_title, focus.status], [f.id, 'Lesen', 'running']);
  await focusAction(env, { action: 'stop' });
  ok('Fokus-Habit läuft im Widget mit Namen');
}
{
  await plain.DB.prepare("INSERT INTO native_devices (id, name, token_hash, apns_token, created_at) VALUES ('d', 'iPhone', 'x', 'tok', '2026-12-24')").run();
  const post = (headers) => handleApi(new Request(`https://x/api/habits/${ag1.id}/log`, { method: 'POST', headers, body: '{"value":1}' }), env);
  const later = (min) => Date.now() + min * 60e3, silent = () => take().filter((m) => m.aps?.['content-available']).length;
  take();
  assert.equal((await post({ 'User-Agent': 'Mozilla' })).status, 200); await post({ 'User-Agent': 'Mozilla' });
  assert.equal(silent(), 0); await widgetCron(env); assert.equal(silent(), 1, 'vom PC: Widget lädt neu, ein Push für alles');
  await widgetCron(env, later(30)); assert.equal(silent(), 0, 'nichts Neues');
  await post({ 'User-Agent': 'Mozilla NTDApp/1.0' }); await post({ Authorization: 'Bearer x' }); await widgetCron(env, later(30)); assert.equal(silent(), 0, 'aus der App nicht nötig');
  await callTool(env, 'log_habit', { habit: 'AG1' }); await widgetCron(env, later(5)); assert.equal(silent(), 0, 'höchstens alle zehn Minuten');
  await widgetCron(env, later(11)); assert.equal(silent(), 1, 'von Claude');
  await callTool(env, 'add_tasks', { tasks: [{ title: 'Von Claude' }] }); await widgetCron(env, later(30)); assert.equal(silent(), 1, 'auch Aufgaben');
  ok('Änderung am PC oder durch Claude frischt das Widget auf');
}
{
  const g = (...list) => { const items = list.map(([from, to]) => ({ from, to })), rows = items.map((x) => ({ ...x, item: x })); placeGrid(rows); return items.map((x) => x.g); };
  assert.deepEqual(g(['15:00', '16:00'], ['16:30', '17:30'], ['18:00', null]), [[900, 960, 0, 1], [990, 1050, 0, 1], [1080, 1125, 0, 1]]);
  assert.deepEqual(g(['15:00', '16:00'], ['16:00', '17:00']), [[900, 960, 0, 1], [960, 1020, 0, 1]], 'direkt hintereinander: volle Breite');
  assert.deepEqual(g(['08:00', '20:30'], ['19:00', '21:00'], ['19:30', '20:15'], ['20:15', null], ['21:15', '21:30']), [[480, 1230, 0, 3], [1140, 1260, 1, 3], [1170, 1215, 2, 3], [1215, 1260, 2, 3], [1275, 1320, 0, 1]]);
  assert.deepEqual(g(['17:00', '17:15'], ['17:15', '17:30']), [[1020, 1065, 0, 2], [1035, 1080, 1, 2]], 'kurz hintereinander: nebeneinander');
  assert.deepEqual(g(['23:50', null], ['00:00', '24:00']), [[1395, 1440, 1, 2], [0, 1440, 0, 2]], 'nichts ragt über Mitternacht');
  assert.deepEqual(g(), []);
  ok('Stundenraster: Höhe, nebeneinander, Mitternacht');
}
{
  const add = (title, x) => T.createTask(env, { title, ...x });
  await add('Mit Uhrzeit', { due_date: '2026-12-24', due_time: '16:30', duration_min: 60 }); await add('Von gestern', { due_date: '2026-12-23', due_time: '10:00' });
  await add('Ohne Uhrzeit', { due_date: '2026-12-24' }); await add('Frist heute, Termin später', { due_date: '2026-12-28', due_time: '12:00', deadline: '2026-12-24' });
  const t = Object.fromEntries((await w()).tasks.map((x) => [x.title, x.g]));
  assert.deepEqual(t, { 'Mit Uhrzeit': [990, 1050, 0, 1], 'Von gestern': undefined, 'Ohne Uhrzeit': undefined, 'Frist heute, Termin später': undefined });
  ok('Nur Aufgaben mit Uhrzeit heute stehen im Raster');
}
{
  const shown = async (name) => (await w()).habits.find((x) => x.name === name).widget;
  assert.equal(await shown('Schritte'), true, 'von allein dabei');
  await H.updateHabit(env, steps.id, { opts: { sync: '23:30' } }); await H.updateHabit(env, steps.id, { opts: { widget: false } });
  assert.equal(await shown('Schritte'), false); assert.equal((await H.listHabits(env)).find((h) => h.id === steps.id).opts.sync, '23:30', 'Abgleich bleibt');
  const view = await callTool(env, 'manage_habit', { action: 'update', habit: 'Schritte', show_in_widget: true });
  assert.equal(await shown('Schritte'), true); assert.ok(!JSON.stringify(view).includes('"show_in_widget":false'));
  ok('Auswahl fürs Heute-Widget');
}
assert.ok(JSON.stringify(await w()).length < 20000);
console.log(n + ' Gruppen ok');
