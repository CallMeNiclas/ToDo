// „Urlaub & Pause“: days off, own goals, streaks and quota across them, weekly goals, reminders, widget, calendar suggestion.
// Runs on an in-memory SQLite with the real migrations:  node scripts/test-breaks.mjs
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv } from './lib/db.mjs';
import * as H from '../src/habits.js';
import * as B from '../src/breaks.js';
import * as HE from '../src/health.js';
import { callTool } from '../src/mcp.js';
import * as R from '../public/js/habits.js';

const at = (iso) => mock.timers.setTime(Date.parse(iso));
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-29T09:00:00Z') }); // a Tuesday
const { db, env } = testEnv();
const eq = assert.deepEqual, fails = (p, re) => assert.rejects(p, re), sent = [];
const deliver = async (_e, m) => { sent.push(`${m.title} | ${m.body}`); return { ok: 1 }; };
const cron = async (iso) => { at(iso); sent.length = 0; await H.habitCron(env, deliver, async () => {}, new Date()); return [...sent]; };
const bed = async (iso) => { at(iso); sent.length = 0; await HE.bedCron(env, deliver, async () => {}); return [...sent]; };
const get = async (id) => (await H.listHabits(env)).find((h) => h.id === id);
const st = async (id, day) => R.habitState(await get(id), day);
const span = (l) => l.map((b) => [b.kind, b.from, b.to]);
const rows = () => db.prepare('SELECT kind, from_day, to_day FROM habit_breaks ORDER BY created_at, rowid').all().map((r) => [r.kind, r.from_day, r.to_day]);
let n = 0;
const ok = (name) => { n++; console.log('✓', name); };

for (let d = 18; d <= 28; d++) { await H.logHabit(env, 'steps', { day: `2026-12-${d}`, value: 8100 }); await H.logHabit(env, 'ag1', { day: `2026-12-${d}`, value: 1 }); }
await H.updateHabit(env, 'steps', { times: ['17:00'] }); await H.updateHabit(env, 'ag1', { times: ['09:00'] });
const dump = (await H.createHabit(env, { name: 'Gehirndump', kind: 'check', period: 'week', goal: 5, days: [1, 2, 3, 4, 5], times: ['18:00'] })).id;
for (const d of ['14', '15', '16', '17', '18', '21', '22', '23', '24', '25', '28']) await H.logHabit(env, dump, { day: `2026-12-${d}`, value: 1 });
const sleep = (await H.createHabit(env, { name: 'Schlaf', kind: 'sleep', goal: 450, goal_we: 510 })).id;

{
  const r = await B.saveBreak(env, { kind: 'holiday', to: '2027-01-03', habits: { steps: '6.000', ag1: null, [dump]: null, [sleep]: 510 } });
  eq(span(r.breaks), [['holiday', '2026-12-29', '2027-01-03']]); eq(r.breaks[0].habits, { steps: 6000, ag1: null, [dump]: null, [sleep]: 510 });
  const s = await st('steps', '2026-12-29'), a = await st('ag1', '2026-12-29');
  eq([s.goal, s.rest, s.streak], [6000, false, 11]); eq([a.rest, a.pause, a.streak], [true, true, 11]);
  const z = await get(sleep); eq(['2026-12-29', '2026-12-30', '2027-01-03', '2027-01-04'].map((d) => R.goalOn(z, d)), [450, 510, 510, 450], 'Schlaf: die letzte Nacht ist schon vorbei');
  eq(R.goalOn(await get('steps'), '2027-01-04'), 8000); eq(R.goalOn(await get('steps'), '2026-12-28'), 8000);
  await H.logHabit(env, 'steps', { value: 6100 }); eq((await st('steps', '2026-12-29')).streak, 12);
  ok('Urlaub: eigenes Ziel zählt für die Serie, Pause hält sie an');
}
{
  // Mo done, Di–Fr off: one of five is enough
  const w = await st(dump, '2026-12-29'); eq([w.value, w.goal, w.done, w.streak], [1, 1, true, 3]);
  const h = await get(dump), week = (breaks, extra) => { const p = R.periodState({ ...h, breaks, ...extra }, '2026-12-28'); return [p.goal, p.pause]; };
  const off = (from, to, goal = null) => [{ from, to, kind: 'holiday', goal }];
  eq(week(off('2026-12-31', '2026-12-31')), [4, false]); eq(week(off('2027-01-02', '2027-01-03')), [5, false], 'Wochenende gehört nicht zu Mo–Fr');
  eq(week(off('2026-12-28', null), { log: {} }), [5, true]); eq(week(off('2026-12-28', null)), [5, true], '1 von 5 in einer freien Woche zählt nicht dagegen');
  eq(week(off('2026-12-28', '2027-01-03', 2)), [2, false]); eq(week(off('2026-12-30', null), { days: [], goals: [{ from: '2026-10-01', goal: 3 }] }), [1, false]);
  eq(week(off('2026-12-31', null), { kind: 'number', days: [], goals: [{ from: '2026-10-01', goal: 30000 }] }), [12857, false]);
  eq(week(off('2026-12-31', null), { kind: 'number', days: [], goals: [{ from: '2026-10-01', goal: 0 }] }), [0, false], 'ohne Ziel bleibt ohne Ziel');
  ok('Wochenziel sinkt mit den Pausentagen');
}
{
  eq(await cron('2026-12-30T08:00:00Z'), [], 'AG1 pausiert'); eq(await cron('2026-12-30T16:01:00Z'), ['Schritte | Wie viele sind es bis jetzt? Ziel: 6.000']); eq(await cron('2026-12-30T17:00:00Z'), [], 'Gehirndump pausiert');
  const l = await H.listHabits(env), w = H.widgetHabits(l, '2026-12-30', env.TIMEZONE);
  eq(w.map((x) => x.name), ['Schritte', 'Schlaf']); eq(H.widgetHabits(l, '2027-01-04', env.TIMEZONE).map((x) => x.name), ['Schritte', 'AG1', 'Gehirndump', 'Schlaf']);
  const paused = l.map((h) => ({ ...h, breaks: [{ from: '2026-12-30', to: null, kind: 'sick', goal: null }] }));
  eq([H.widgetHabits(paused, '2026-12-30', env.TIMEZONE), H.widgetChart(paused, '2026-12-30')], [[], null]);
  eq(H.habitView(l.find((h) => h.id === 'ag1'), '2026-12-30').paused, 'bis 2027-01-03'); eq(H.habitView(l[0], '2026-12-30').own_goal, 'Urlaub, bis 2027-01-03');
  ok('Keine Erinnerung und keine Kachel in der Pause');
}
{
  // own goal 8:30 with getting up as at the weekend (08:30) → bed at midnight, reminder 23:30
  eq(await bed('2026-12-30T21:00:00Z'), []); eq(await bed('2026-12-30T22:30:00Z'), ['Bald ins Bett | Bis 00:00, dann werden es 8:30 Std.']);
  eq(R.bedPlan(await get(sleep), '2027-01-04').bed, 405 - 450, 'nach dem Urlaub wieder normal');
  ok('Bettzeit im Urlaub wie am Wochenende');
}
{
  // done anyway counts, days off do not count against the quota
  at('2026-12-31T10:00:00Z');
  await H.logHabit(env, 'ag1', { day: '2026-12-30', value: 1 }); eq((await st('ag1', '2026-12-31')).streak, 12); eq((await get('ag1')).best, 12);
  const q = R.quota(await get('ag1'), '2026-12-31'); eq([q.done, q.n], [12, 12]);
  eq((await st('ag1', '2027-01-04')).streak, 12, 'Serie überlebt den Urlaub'); eq((await st('ag1', '2027-01-05')).streak, 0, 'danach zählt jeder Tag');
  eq((await st('steps', '2026-12-31')).streak, 0, 'eigenes Ziel verpasst = Serie weg');
  const list = R.lastPeriods(await get('ag1'), '2026-12-31', 4); eq(list.map((p) => [p.done, p.pause]), [[true, false], [false, true], [true, false], [false, true]]);
  await H.logHabit(env, 'steps', { day: '2026-12-30', value: 6000 });
  ok('Trotzdem gemacht zählt, Quote ohne Pausentage');
}
{
  // a change counts from today; the days before keep their rules
  let [b] = await B.listBreaks(env);
  let r = await B.saveBreak(env, { ...b, habits: { ...b.habits, steps: 5000 } });
  eq(rows(), [['holiday', '2026-12-29', '2026-12-30'], ['holiday', '2026-12-31', '2027-01-03']]); eq(span(r.breaks), [['holiday', '2026-12-29', '2027-01-03']]);
  const h = await get('steps'); eq([R.goalOn(h, '2026-12-30'), R.goalOn(h, '2026-12-31')], [6000, 5000]);
  r = await B.saveBreak(env, { ...r.breaks[0], to: '2027-01-02' }); eq(rows().length, 2); eq(r.breaks[0].to, '2027-01-02'); await B.saveBreak(env, { ...r.breaks[0], to: '2027-01-03' });
  ok('Änderung gilt ab heute, Vergangenes bleibt');
}
{
  // ill in the middle of the holiday: it lies on top, afterwards the holiday goes on
  at('2027-01-01T10:00:00Z');
  const [b] = await B.listBreaks(env);
  let r = await B.saveBreak(env, { id: b.id, kind: 'sick', to: null, habits: { steps: null, [dump]: null, [sleep]: null } });
  eq(span(r.breaks), [['sick', '2027-01-01', null]]); eq((await st('steps', '2027-01-01')).rest, true); eq((await st('ag1', '2027-01-01')).rest, false, 'AG1 normal, auch wenn darunter der Urlaub pausiert');
  eq(await bed('2027-01-01T22:30:00Z'), [], 'krank: keine Bettzeit-Erinnerung');
  at('2027-01-02T10:00:00Z');
  r = await B.endBreak(env, r.breaks[0].id); eq(span(r.breaks), [['holiday', '2026-12-29', '2027-01-03']]); eq((await st('steps', '2027-01-02')).goal, 5000);
  r = await B.endBreak(env, r.breaks[0].id, 'tomorrow'); eq(r.breaks[0].to, '2027-01-02');
  r = await B.endBreak(env, r.breaks[0].id); eq(r.breaks, []); eq((await st('steps', '2027-01-02')).goal, 8000);
  ok('Krank im Urlaub, beenden ab heute oder morgen');
}
{
  const p = { steps: null };
  await fails(B.saveBreak(env, { from: '2026-12-29', habits: p }), /höchstens 3 Tage/); await fails(B.saveBreak(env, { from: '2027-01-05', to: '2027-01-04', habits: p }), /vor dem Anfang/);
  await fails(B.saveBreak(env, { habits: {} }), /mindestens einem/); await fails(B.saveBreak(env, { habits: { ag1: 2 } }), /AG1/); await fails(B.saveBreak(env, { habits: { steps: '' } }), /Zahl/); await fails(B.saveBreak(env, { id: 'x', habits: p }), /nicht mehr/);
  // planned from the 10th; ill now with an open end stops there
  let r = await B.saveBreak(env, { from: '2027-01-10', to: '2027-01-12', habits: p }); eq((await st('steps', '2027-01-02')).rest, false);
  r = await B.saveBreak(env, { kind: 'sick', from: '2026-12-30', habits: p }); eq(span(r.breaks), [['sick', '2026-12-30', '2027-01-09'], ['holiday', '2027-01-10', '2027-01-12']]);
  await B.endBreak(env, r.breaks[1].id); r = await B.endBreak(env, r.breaks[0].id); eq(r.breaks, []);
  // the other way round: an open end is cut by a break planned later
  r = await B.saveBreak(env, { kind: 'sick', habits: p }); r = await B.saveBreak(env, { from: '2027-01-08', to: '2027-01-09', habits: p }); eq(r.breaks[0].to, '2027-01-07');
  for (const b of r.breaks) await B.endBreak(env, b.id);
  // over already, entered afterwards
  r = await B.saveBreak(env, { kind: 'sick', from: '2026-12-31', to: '2027-01-01', habits: p }); eq(r.breaks, []);
  ok('Grenzen: 3 Tage zurück, Ende, geplant, offen');
}
{
  // a goal of its own at the weekend
  let h = await H.updateHabit(env, 'steps', { goal: 8000, goal_we: '6.000' }); eq(h.goals.at(-1), { from: h.goals.at(-1).from, goal: 8000, we: 6000 });
  eq([R.goalOn(h, '2027-01-02'), R.goalOn(h, '2027-01-04')], [6000, 8000]); eq((await H.updateHabit(env, 'steps', { goal: 9000 })).goals.at(-1).we, 6000, 'bleibt, wenn nur das andere Ziel wechselt');
  eq('we' in (await H.updateHabit(env, 'steps', { goal: 8000, goal_we: null })).goals.at(-1), false); eq((await H.updateHabit(env, 'ag1', { goal: 1, goal_we: 3 })).goals.at(-1).we, undefined);
  ok('Eigenes Ziel am Wochenende');
}
{
  // holiday from the calendar
  db.prepare("INSERT INTO settings (key, value) VALUES ('google_refresh_token', 'x')").run();
  let events = [];
  Object.assign(env, { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' });
  globalThis.fetch = async (url) => Response.json(String(url).includes('calendarList') ? { items: [{ id: 'c', selected: true, summary: 'Privat' }] } : String(url).includes('/events') ? { items: events } : { access_token: 't', expires_in: 3600 });
  const ev = (summary, start, end) => ({ id: summary, summary, start: { date: start }, end: { date: end } });
  events = [ev('Geburtstag', '2027-01-02', '2027-01-03'), ev('Weihnachtsferien NRW', '2026-12-21', '2027-01-07'), ev('Urlaub', '2027-01-02', '2027-01-03')]; eq(await B.suggestBreak(env), null, 'nur mehrtägig und nur eigener Urlaub');
  events.push(ev('Betriebsferien Firma', '2026-12-28', '2027-01-08'));
  const s = await B.suggestBreak(env); eq([s.title, s.from, s.to], ['Betriebsferien Firma', '2027-01-02', '2027-01-07']);
  await H.dismissSuggestion(env, s.key); eq(await B.suggestBreak(env), null);
  events = [ev('Urlaub 🏝️', '2027-01-04', '2027-01-09')]; eq((await B.suggestBreak(env)).from, '2027-01-04');
  const r = await B.saveBreak(env, { from: '2027-01-04', to: '2027-01-08', habits: { steps: null } }); eq(await B.suggestBreak(env), null, 'schon eingetragen'); await B.endBreak(env, r.breaks[0].id);
  ok('Vorschlag aus dem Kalender');
}
{
  // the tool for Claude: ill = everything rests, one rule changed, ended
  let r = await callTool(env, 'manage_break', { action: 'set', kind: 'sick' }); eq([r.breaks[0].to, r.breaks[0].habits], ['offen', { Schritte: 'Pause', AG1: 'Pause', Gehirndump: 'Pause', Schlaf: 'Pause' }]);
  r = await callTool(env, 'manage_break', { action: 'set', to: '2027-01-06', habits: [{ habit: 'Schritte', mode: 'goal', goal: 3000 }, { habit: 'ag1', mode: 'normal' }] }); eq([r.breaks.length, r.breaks[0].to, r.breaks[0].habits], [1, '2027-01-06', { Schritte: 'Ziel 3000', Gehirndump: 'Pause', Schlaf: 'Pause' }]);
  const g = await callTool(env, 'get_habits'); eq([g.breaks.length, g.habits.find((h) => h.name === 'Gehirndump').paused], [1, 'bis 2027-01-06']);
  await callTool(env, 'manage_break', { action: 'set', from: '2027-01-20', to: '2027-01-25' }); r = await callTool(env, 'manage_break', { action: 'end' }); eq(r.breaks.map((b) => b.from), ['2027-01-20'], 'nur der laufende'); r = await callTool(env, 'manage_break', { action: 'end', id: r.breaks[0].id }); eq(r.breaks, []);
  await fails(callTool(env, 'manage_break', { action: 'end' }), /weder/); await fails(callTool(env, 'manage_break', { action: 'set', habits: [{ habit: 'Schritte', mode: 'goal' }] }), /Zahl/);
  ok('Claude-Tool manage_break');
}
{
  // „Heute pausieren“: one habit, one day, on top of whatever else runs
  at('2027-01-12T09:00:00Z'); db.exec('DELETE FROM habit_breaks');
  for (const d of ['10', '11']) { await H.logHabit(env, 'steps', { day: `2027-01-${d}`, value: 8100 }); await H.logHabit(env, 'ag1', { day: `2027-01-${d}`, value: 1 }); }
  const run = (await st('steps', '2027-01-11')).streak;
  let r = await B.pauseToday(env, 'steps', true), l = r.habits.find((h) => h.id === 'steps');
  eq([r.breaks, R.breakOn(l, '2027-01-12').kind, R.habitState(l, '2027-01-12').rest, R.habitState(l, '2027-01-13').rest], [[], 'day', true, false], 'keine Karte „Urlaub & Pause“, morgen wieder normal');
  eq((await st('ag1', '2027-01-12')).rest, false); eq(await cron('2027-01-12T16:01:00Z'), [], 'keine Erinnerung');
  eq(H.widgetHabits(await H.listHabits(env), '2027-01-12', env.TIMEZONE).map((x) => x.name), ['AG1', 'Gehirndump', 'Schlaf']);
  await B.pauseToday(env, 'steps', true); eq(rows(), [['day', '2027-01-12', '2027-01-12']], 'zweimal getippt ist einmal pausiert');
  at('2027-01-13T09:00:00Z'); await H.logHabit(env, 'steps', { value: 8100 }); eq((await st('steps', '2027-01-13')).streak, run + 1, 'die Serie läuft über den Pausentag weiter');
  ok('Heute pausieren: Serie, Erinnerung und Widget');

  // during a holiday the others keep their holiday rule, also when the holiday is entered later
  r = await B.saveBreak(env, { kind: 'holiday', to: '2027-01-17', habits: { steps: 6000, ag1: null } }); const id = r.breaks[0].id;
  r = await B.pauseToday(env, 'steps', true); eq(span(r.breaks), [['holiday', '2027-01-13', '2027-01-17']]); eq(r.breaks[0].habits, { steps: 6000, ag1: null });
  at('2027-01-14T09:00:00Z'); r = await B.pauseToday(env, 'steps', true); eq([(await st('steps', '2027-01-14')).rest, (await st('ag1', '2027-01-14')).rest, (await st('steps', '2027-01-15')).goal], [true, true, 6000]);
  await B.saveBreak(env, { id, to: '2027-01-16' }); await B.saveBreak(env, { kind: 'pause', to: '2027-01-14', habits: { ag1: null } }); eq((await st('steps', '2027-01-14')).rest, true, 'eine neuere Pause ändert daran nichts');
  r = await B.pauseToday(env, 'steps', false); eq((await st('steps', '2027-01-14')).rest, false); eq(rows().filter((x) => x[0] === 'day').map((x) => x[1]), ['2027-01-12', '2027-01-13'], 'nur der heutige Tag wird zurückgenommen');
  await B.pauseToday(env, 'steps', false); await fails(B.pauseToday(env, 'weg', true), /nicht gefunden/);
  ok('Heute pausieren im Urlaub, und zurück');

  // weekly: the day's share of the goal goes; sleep: the night ahead, not the last one
  db.exec('DELETE FROM habit_breaks'); at('2027-01-14T09:00:00Z');
  eq((await st(dump, '2027-01-14')).goal, 5); await B.pauseToday(env, dump, true); let w = await st(dump, '2027-01-14'); eq([w.goal, w.rest, (await st(dump, '2027-01-15')).rest], [4, true, false]);
  await B.pauseToday(env, sleep, true); eq([(await st(sleep, '2027-01-14')).pause, R.breakOn(await get(sleep), '2027-01-14'), R.breakOn(await get(sleep), '2027-01-15').kind], [false, null, 'day']);
  at('2027-01-14T23:30:00Z'); await B.pauseToday(env, sleep, false); eq(R.breakOn(await get(sleep), '2027-01-15'), null, 'nach Mitternacht ist es dieselbe Nacht');
  ok('Heute pausieren: Wochenziel und Schlaf');
}
{
  db.exec('DROP TABLE habit_breaks'); const e = console.error; console.error = () => {};
  assert.ok((await H.listHabits(env)).length === 4, 'ohne Tabelle kommen die Habits trotzdem'); console.error = e;
  ok('Direkt nach einem Update');
}
console.log(`\n${n} Gruppen ok`);
