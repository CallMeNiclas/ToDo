// Apple Health: nights, weekend goals, step sync at 23:30, corrections by hand, bedtime reminder with the calendar.
// In-memory SQLite, no server needed:  node scripts/test-health.mjs
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv } from './lib/db.mjs';
import * as H from '../src/habits.js';
import * as HE from '../src/health.js';
import * as R from '../public/js/habits.js';
import { setSetting } from '../src/tasks.js';

const at = (iso) => mock.timers.setTime(Date.parse(iso));
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-25T08:00:00Z') }); // Friday, 09:00 in Berlin
const { db, env } = testEnv();
const steps = async () => (await H.listHabits(env)).find((h) => h.id === 'steps');
const sleep = async () => (await H.listHabits(env)).find((h) => h.kind === 'sleep');
const push = (b) => HE.healthPush(env, b);
let wakes = 0, n = 0;
const cron = async (iso) => { at(iso); await HE.healthCron(env, async () => { wakes++; }); };
const sent = [];
const bed = async (iso) => { at(iso); sent.length = 0; await HE.bedCron(env, async (_e, m) => { sent.push(`${m.title} | ${m.body}`); return {}; }, async () => {}); return [...sent]; };
const ok = (name) => { n++; console.log('✓', name); };
const night = (day, minutes, start = '22:58', end = '06:46') => ({ day, minutes, start, end });

// steps: nothing before 23:30, then raised and ticked, never lowered
{
  await H.logHabit(env, 'steps', { value: 6200 });
  const r = await push({ steps: [{ day: '2026-12-24', value: 12000 }, { day: '2026-12-25', value: 6500 }] });
  assert.deepEqual(r, { ok: true, changed: false });
  let h = await steps();
  assert.equal(h.log['2026-12-25'][0], 6200, 'vor 23:30 bleibt die eigene Zahl');
  assert.equal(h.log['2026-12-24'], undefined, 'Tage vor dem Verbinden bleiben unberührt');
  await cron('2026-12-25T22:29:00Z'); assert.equal(wakes, 0);
  at('2026-12-25T22:00:00Z'); await push({ steps: [{ day: '2026-12-25', value: 7900 }] });
  await cron('2026-12-25T22:30:00Z'); await cron('2026-12-25T22:31:00Z');
  assert.equal(wakes, 1, 'weckt die App genau einmal');
  h = await steps(); assert.deepEqual([h.log['2026-12-25'][0], h.log['2026-12-25'][2]], [7900, 'health'], 'letzter bekannter Stand');
  assert.equal(R.habitState(h, '2026-12-25').done, false);
  await push({ steps: [{ day: '2026-12-25', value: 8300 }] });
  h = await steps(); assert.equal(R.habitState(h, '2026-12-25').done, true); assert.ok(h.log['2026-12-25'][1], 'Uhrzeit des Hakens');
  await push({ steps: [{ day: '2026-12-25', value: 8000 }] });
  assert.equal((await steps()).log['2026-12-25'][0], 8300, 'nie gesenkt');
  ok('Schritte: ab 23:30 aus Health, nur nach oben, Haken gesetzt');
}
// locked iPhone at night: the rest arrives in the morning for the right day
{
  at('2026-12-26T21:00:00Z'); await push({ steps: [{ day: '2026-12-26', value: 5000 }] });
  await cron('2026-12-26T22:30:00Z');
  assert.equal(R.habitState(await steps(), '2026-12-26').done, false);
  at('2026-12-27T07:00:00Z'); await push({ steps: [{ day: '2026-12-26', value: 9100 }, { day: '2026-12-27', value: 300 }] });
  const h = await steps();
  assert.equal(h.log['2026-12-26'][0], 9100); assert.equal(h.log['2026-12-26'][1], null, 'keine falsche Uhrzeit');
  assert.equal(h.log['2026-12-27'], undefined, 'heute noch nichts gezeigt');
  assert.equal(R.habitState(h, '2026-12-27').streak, 2, 'Serie hält');
  // changed by hand afterwards: stays
  await H.logHabit(env, 'steps', { day: '2026-12-26', value: 8500 });
  await push({ steps: [{ day: '2026-12-26', value: 9200 }] });
  assert.equal((await steps()).log['2026-12-26'][0], 8500, 'Korrektur von Hand gilt');
  // the app's own number may be higher
  await H.logHabit(env, 'steps', { value: 9999 });
  await cron('2026-12-27T22:30:00Z'); await push({ steps: [{ day: '2026-12-27', value: 9000 }] });
  assert.deepEqual((await steps()).log['2026-12-27'][0], 9999);
  ok('Schritte: gesperrtes iPhone, Nachtrag am Morgen, Korrektur von Hand');
}
// switch off and on, other time
{
  at('2026-12-28T10:00:00Z');
  await H.updateHabit(env, 'steps', { opts: { sync: null } });
  await push({ steps: [{ day: '2026-12-28', value: 4000 }] });
  await cron('2026-12-28T22:45:00Z');
  assert.equal((await steps()).log['2026-12-28'], undefined);
  at('2026-12-29T10:00:00Z');
  const h = await H.updateHabit(env, 'steps', { opts: { sync: '22:00' } });
  assert.equal(h.opts.sync, '22:00'); assert.equal(h.opts.sync_from, '2026-12-29');
  await push({ steps: [{ day: '2026-12-29', value: 100 }] });
  assert.equal((await steps()).log['2026-12-28'], undefined, 'aus = der Tag bleibt, wie er war');
  await cron('2026-12-29T21:00:00Z');
  assert.equal((await steps()).log['2026-12-29'][0], 100);
  await assert.rejects(H.updateHabit(env, 'steps', { opts: { sync: '25:00' } }), /Uhrzeit/);
  ok('Schritte: Abgleich aus, an, andere Uhrzeit');
}
// sleep: goals for weekdays and weekend, nights reported before the habit existed
{
  at('2026-12-30T08:00:00Z');
  await push({ sleep: [night('2026-12-26', 500), night('2026-12-29', 455), night('2026-12-30', 432), night('2026-12-31', 432), night('2026-12-30x', 1)] });
  let h = await H.createHabit(env, { name: 'Schlaf', kind: 'sleep', category: 'Körper', color: '#8b7cf0', times: ['08:00'] });
  await assert.rejects(H.createHabit(env, { name: 'Schlaf 2', kind: 'sleep' }), /gibt es schon/);
  await HE.applySleep(env);
  h = await sleep();
  assert.deepEqual([h.goals[0].goal, h.goals[0].we, h.times, h.icon], [450, 510, [], 'moon']);
  assert.deepEqual(Object.keys(h.log).sort(), ['2026-12-26', '2026-12-29', '2026-12-30'], 'nur gültige Tage');
  assert.equal(h.log['2026-12-30'][2], '22:58–06:46');
  const s = (d) => R.habitState(h, d);
  assert.deepEqual([s('2026-12-26').goal, s('2026-12-26').done], [510, false], 'Samstag: 8:30');
  assert.deepEqual([s('2026-12-29').goal, s('2026-12-29').done], [450, true]);
  assert.equal(s('2026-12-30').done, false);
  // corrected by hand: stays, 0 = back to Health
  h = await H.logHabit(env, h.id, { day: '2026-12-30', start: '23:00', end: '06:40' });
  assert.deepEqual([h.log['2026-12-30'][0], h.log['2026-12-30'][2]], [460, 'm23:00–06:40']);
  await push({ sleep: [night('2026-12-30', 440)] });
  assert.equal((await sleep()).log['2026-12-30'][0], 460);
  h = await H.logHabit(env, h.id, { day: '2026-12-30', value: 0 });
  assert.deepEqual([h.log['2026-12-30'][0], h.log['2026-12-30'][2]], [440, '22:58–06:46']);
  await assert.rejects(H.logHabit(env, h.id, { value: 300 }), /Uhrzeiten/);
  await assert.rejects(H.logHabit(env, h.id, { start: '23:00', end: '23:10' }), /30 Minuten/);
  // a new goal counts from the coming night on
  h = await H.updateHabit(env, h.id, { goal: 420, goal_we: 510, times: ['08:00'] });
  assert.deepEqual(h.times, []);
  assert.equal(R.goalOn(h, '2026-12-30'), 450); assert.equal(R.goalOn(h, '2026-12-31'), 420); assert.equal(R.goalOn(h, '2027-01-02'), 510);
  h = await H.updateHabit(env, h.id, { goal: 450 });
  await assert.rejects(H.updateHabit(env, h.id, { goal: 60 }), /4 bis 12/);
  await assert.rejects(H.updateHabit(env, h.id, { kind: 'check' }), /umwandeln/);
  // widget and Claude
  const w = H.widgetHabits(await H.listHabits(env), '2026-12-30', env.TIMEZONE).at(-1);
  assert.deepEqual([w.kind, w.sub], ['sleep', '7:20 von 7:30 h']);
  assert.equal(H.habitView(h, '2026-12-30').last_night, '7:20');
  ok('Schlaf: Ziele Mo–Fr / Sa & So, Korrektur, neues Ziel ab der nächsten Nacht');
}
// naps: part of the day's total, also after a correction by hand; the server wakes the app once at 19:00
{
  const nap = (day, minutes, nap) => ({ ...night(day, minutes), nap });
  await push({ sleep: [nap('2026-12-29', 480, 25), nap('2026-12-30', 465, 25), { day: '2026-12-28', minutes: 40, nap: 40, start: '14:00', end: '14:40' }] });
  let h = await sleep();
  assert.deepEqual([h.log['2026-12-29'][0], h.log['2026-12-29'][2]], [480, '22:58–06:46+25']);
  assert.deepEqual([h.log['2026-12-30'][0], R.habitState(h, '2026-12-30').done], [465, true], 'der Nap macht das Ziel voll');
  assert.deepEqual(R.nightOfNote('22:58–06:46+25', 480), { hand: false, start: '22:58', end: '06:46', nap: 25 });
  assert.deepEqual(R.nightOfNote(h.log['2026-12-28'][2], 40), { hand: false, start: null, end: null, nap: 40 }, 'Uhr nachts aus: keine Nacht');
  assert.deepEqual([R.nightOfNote('m23:00–06:40', 460), R.nightOfNote('health', 1), R.nightOfNote(null)], [{ hand: true, start: '23:00', end: '06:40', nap: 0 }, null, null]);
  const v = H.habitView(h, '2026-12-30'); assert.deepEqual([v.last_night, v.asleep, v.naps], ['7:45', '22:58–06:46', '0:25']);
  h = await H.logHabit(env, h.id, { day: '2026-12-30', start: '23:00', end: '06:40' });
  assert.deepEqual([h.log['2026-12-30'][0], h.log['2026-12-30'][2]], [485, 'm23:00–06:40+25'], 'von Hand plus Nap');
  await push({ sleep: [nap('2026-12-30', 490, 50)] });
  assert.deepEqual((await sleep()).log['2026-12-30'].filter((_, i) => i !== 1), [510, 'm23:00–06:40+50'], 'späterer Nap kommt dazu, die Nacht bleibt');
  assert.deepEqual(await push({ sleep: [nap('2026-12-30', 490, 50)] }), { ok: true, changed: false });
  await push({ sleep: [night('2026-12-29', 455), night('2026-12-30', 440)] }); // an older app sends no naps
  h = await H.logHabit(env, h.id, { day: '2026-12-30', value: 0 });
  assert.deepEqual([h.log['2026-12-30'][0], h.log['2026-12-30'][2]], [440, '22:58–06:46']);
  await push({ sleep: [{ ...night('2026-12-29', 455), nap: 900 }] }); assert.equal((await sleep()).log['2026-12-29'][2], '22:58–06:46', 'unmögliche Nap-Länge');
  const before = wakes; await H.updateHabit(env, 'steps', { opts: { sync: '23:30' } });
  for (const t of ['17:59', '18:00', '18:01', '22:29', '22:30', '22:31']) await cron(`2026-12-30T${t}:00Z`);
  assert.equal(wakes - before, 2, 'einmal um 19:00, einmal um 23:30');
  ok('Naps: Summe wie in Health, Korrektur, Abgleich um 19:00');
}
// bedtime: usual, early appointment, late evening, weekend, switched off
{
  const h = await sleep();
  const first = (day, time, now) => setSetting(env, 'bed_first', JSON.stringify({ day, at: Date.parse(now), first: time }));
  assert.deepEqual(R.bedPlan(h, '2026-12-31'), { up: 405, bed: -45, first: null });
  assert.equal(R.clockOf(-45), '23:15'); assert.equal(R.hm(461), '7:41');
  assert.equal(R.bedPlan(h, '2026-12-31', '07:00').bed, -90); assert.equal(R.bedPlan(h, '2026-12-31', '10:00').first, null, 'später Termin ändert nichts');
  assert.deepEqual(await bed('2026-12-30T21:44:00Z'), []);
  assert.deepEqual(await bed('2026-12-30T21:45:00Z'), ['Bald ins Bett | Bis 23:15, dann werden es 7:30 Std.']);
  assert.deepEqual(await bed('2026-12-30T21:46:00Z'), [], 'nur einmal');
  await first('2027-01-01', '07:00', '2026-12-31T21:00:00Z');
  assert.deepEqual(await bed('2026-12-31T20:59:00Z'), []);
  assert.deepEqual(await bed('2026-12-31T21:00:00Z'), ['Heute früher ins Bett | Bis 22:30. Dein erster Termin ist um 07:00.']);
  // Saturday: 08:30 up, 8:30 h → bed at 00:00, reminder 23:30
  assert.deepEqual(await bed('2027-01-01T22:30:00Z'), ['Bald ins Bett | Bis 00:00, dann werden es 8:30 Std.']);
  // bedtime after midnight belongs to the same night
  await H.updateHabit(env, h.id, { opts: { wake_we: '09:30' } });
  assert.deepEqual(await bed('2027-01-02T22:30:00Z'), []);
  assert.deepEqual(await bed('2027-01-02T23:30:00Z'), ['Bald ins Bett | Bis 01:00, dann werden es 8:30 Std.']);
  // changing the time in the evening does not remind afterwards
  at('2027-01-04T21:50:00Z'); await H.updateHabit(env, h.id, { opts: { wake: '06:30' } });
  assert.deepEqual(await bed('2027-01-04T21:51:00Z'), []);
  await H.updateHabit(env, h.id, { opts: { remind: 0 } });
  assert.deepEqual(await bed('2027-01-05T21:30:00Z'), []);
  await assert.rejects(H.updateHabit(env, h.id, { opts: { wake: '7 Uhr' } }), /HH:MM/);
  ok('Bettzeit: Erinnerung, früher Termin, Wochenende, nach Mitternacht, aus');
}
// calendar: first appointment from 04:00 to noon, all-day events do not count
{
  at('2027-01-06T17:30:00Z');
  const h = await sleep();
  await H.updateHabit(env, h.id, { opts: { remind: 30, wake: '06:45' } });
  await setSetting(env, 'google_refresh_token', 'x');
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/token')) return Response.json({ access_token: 'a', expires_in: 3600 });
    if (u.includes('calendarList')) return Response.json({ items: [{ id: 'c', summary: 'Test', selected: true }] });
    return Response.json({ items: [{ id: '1', summary: 'ganztägig', start: { date: '2027-01-07' }, end: { date: '2027-01-08' } }, { id: '2', summary: 'früh', start: { dateTime: '2027-01-07T07:15:00+01:00' }, end: { dateTime: '2027-01-07T08:00:00+01:00' } }] });
  };
  env.GOOGLE_CLIENT_ID = 'x'; env.GOOGLE_CLIENT_SECRET = 'y';
  await bed('2027-01-06T17:31:00Z');
  const v = await HE.healthView(env);
  assert.deepEqual([v.bed, v.since, v.last], [{ day: '2027-01-07', first: '07:15' }, '2026-12-25', { sleep: '2026-12-30', steps: '2026-12-29' }]);
  assert.deepEqual(await bed('2027-01-06T21:15:00Z'), ['Heute früher ins Bett | Bis 22:45. Dein erster Termin ist um 07:15.']);
  ok('Kalender: erster Termin zählt, ganztägige nicht');
}
// broken input
{
  await assert.rejects(push({ steps: 'x' }), /ungültig/);
  const before = db.prepare('SELECT COUNT(*) AS n FROM health_days').get().n;
  await push({ steps: [{ day: '2027-01-06', value: -5 }, { day: '2030-01-01', value: 5 }, null], sleep: [{ day: '2027-01-06', minutes: 400, start: 'x', end: '06:00' }] });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM health_days').get().n, before);
  ok('Falsche Daten werden ignoriert');
}
console.log(`\n${n} Gruppen ok`);
