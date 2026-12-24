// Habits in the iPhone widget: tiles, tap preview, tomorrow, course, focus, refresh push.   node scripts/test-widget.mjs
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv, fakeApns } from './lib/db.mjs';
import * as H from '../src/habits.js';
import { widgetData } from '../src/native.js';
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
  assert.equal(await tile('Wochenplan'), undefined, 'erst ab Freitag');
  assert.deepEqual(await tile('Wochenplan', 'habits_next'), [0, false, 'Woche: 0/1']);
  await H.createHabit(env, { name: 'Versteckt', in_today: false });
  assert.equal(await tile('Versteckt'), undefined);
  ok('Antippen, Woche, feste Wochentage, ausgeblendet');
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
  const silent = () => take().filter((m) => m.aps?.['content-available']).length;
  take();
  assert.equal((await post({ 'User-Agent': 'Mozilla' })).status, 200); assert.equal(silent(), 1, 'vom PC: Widget lädt neu');
  await post({ 'User-Agent': 'Mozilla NTDApp/1.0' }); await post({ Authorization: 'Bearer x' }); assert.equal(silent(), 0, 'aus der App nicht nötig');
  await callTool(env, 'log_habit', { habit: 'AG1' }); assert.equal(silent(), 1, 'von Claude');
  ok('Änderung am PC oder durch Claude frischt das Widget auf');
}
assert.ok(JSON.stringify(await w()).length < 20000);
console.log(n + ' Gruppen ok');
