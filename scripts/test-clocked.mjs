// Clocked: Rechenregeln (dieselben Fälle wie die App), Abgleich mit dem iPhone und was Claude darf. Ohne Server, Datenbank im Speicher. Alle Zeiten sind erfunden.
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { testEnv, fakeApns } from './lib/db.mjs';
import { handleClockedApi, addDevice, CLOCKED } from '../src/clocked.js';
import * as R from '../src/clocked-rules.js';

let n = 0;
const ok = (name) => { n++; console.log('✓', name); };

{
  const list = JSON.parse(readFileSync(new URL('../clocked/ci/tests/faelle.json', import.meta.url), 'utf8')), t = ({ net, pause, target, diff, weekend }) => ({ net, pause, target, diff, weekend });
  for (const [i, f] of list.entries()) {
    const s = { settings: f.settings, days: f.days }, month = R.monthDays(f.today), sp = R.split(s, month, f.now);
    const have = {
      nets: Object.fromEntries(Object.keys(f.days).map((k) => [k, R.sum(s, k, f.now).net])), account: R.account(s, f.now, f.today), week: t(R.total(s, R.weekDays(f.today), f.now, f.today)), month: t(R.total(s, month, f.now, f.today)),
      split: Object.fromEntries(Object.entries(sp).filter(([, v]) => v > 0)), doneAt: R.doneAt(s, f.today, f.now) ?? undefined, weekDoneAt: R.weekDoneAt(s, f.today, f.now, f.today) ?? undefined, no: R.weekNo(f.today),
    };
    assert.deepEqual(JSON.parse(JSON.stringify(have)), f.want, `Fall ${i + 1} (${f.today})`);
  }
  ok(`Server rechnet wie die App: ${list.length} Fälle`);
}

const base = testEnv(), { env, take } = await fakeApns(base.env), { db } = base;
mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-02-10T13:30:20Z') }); // Mittwoch, 14:30 Uhr
const clockTo = (iso) => mock.timers.setTime(Date.parse(iso));
const claude = (name, a) => CLOCKED.call(env, name, a), fails = (name, a, re) => assert.rejects(claude(name, a), re);
const at = (key, time) => Date.parse(`${key}T${time}:00+01:00`) / 1000;
const token = await addDevice(env, 'Test');
const phone = async (path, body, key = token) => { const r = await handleClockedApi(new Request('https://x.test/api/clocked' + path, { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: JSON.stringify(body) }), env); return { status: r.status, ...(await r.json()) }; };
const block = (id, key, from, to, x = {}) => ({ id, start: at(key, from), end: to && at(key, to), tag: 'office', auto: true, ...x });
const work = (...blocks) => ({ kind: 'work', away: 0, pause: null, blocks });
const settings = { contract: 2400, carry: -36000, start: '2027-02-01', tags: [{ id: 'office', name: 'Büro', color: 0 }, { id: 'home', name: 'Homeoffice', color: 1 }, { id: 'trip', name: 'Dienstreise', color: 2 }], remind: true, remindAt: 570, tellDay: true, tellWeek: true, autoIn: true, autoOut: true, shortAway: true };
const ANNA = 'ab'.repeat(32);

await fails('get_overview', {}, /noch nicht verbunden/);
{
  const items = [
    { key: 'settings', base: 0, settings },
    { key: '2027-02-08', base: 0, day: work(block('A', '2027-02-08', '08:00', '17:00')) }, // 9:00 da, 8:00 gearbeitet
    { key: '2027-02-09', base: 0, day: work(block('B', '2027-02-09', '08:00', '12:00'), block('C', '2027-02-09', '13:00', '18:00', { tag: 'home', auto: false })) },
    { key: '2027-02-10', base: 0, day: work(block('D', '2027-02-10', '08:30', null)) },
  ];
  const r = await phone('/sync', { since: 0, items, tz: 'Europe/Berlin', app: '1.1 (1)', push: ANNA, push_env: 'sandbox' });
  assert.deepEqual([r.status, r.rev, r.items.length, r.items.every((x) => x.rev === 1 && x.by === 'iphone')], [200, 1, 4, true]);
  assert.deepEqual(r.items.find((x) => x.key === '2027-02-08').day, items[1].day);
  assert.deepEqual((await phone('/sync', { since: 1, items: [] })).items, []);
  assert.equal((await phone('/sync', { since: 0, items: [] }, 'x'.repeat(40))).status, 401);
  for (const bad of [{ key: '2027-02-08', base: 1, day: { kind: 'x', blocks: [] } }, { key: 'etwas', base: 0, day: null }, { key: '2027-02-08', base: 1, day: work({ ...block('A', '2027-02-08', '08:00', '17:00'), end: 5 }) }]) assert.equal((await phone('/sync', { since: 1, items: [bad] })).status, 400);
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM clocked_items').all()).includes('place'), false);
  ok('iPhone: erster Abgleich, falsche Daten und fremde Schlüssel abgewiesen');
}
{
  const o = await claude('get_overview');
  assert.deepEqual([o.now, o.running.since, o.running.worked, o.running.break, o.running.remaining, o.running.done_at], ['2027-02-10 14:30', '08:30', '6:00', '0:00', '3:00', '17:30']);
  assert.deepEqual([o.week.no, o.week.worked, o.week.target, o.week.difference, o.hours_account], [6, '23:00', '40:00', '+1:00', '-49:00']); // 8 + 9 + 6 Std.; 1. bis 5. Februar leer: −40, dazu −10 vom Start und +1 vom Dienstag
  assert.deepEqual([o.settings.contract_hours, o.settings.daily_target, o.settings.account_on_start, o.settings.reminder, o.iphone.last_sync], [40, '8:00', '-10:00', '09:30', '2027-02-10 14:30']);
  const w = await claude('get_days', {});
  assert.deepEqual([w.days.length, w.days[0].date, w.days[1].times, w.days[1].break, w.days[1].worked, w.days[5].weekend], [7, '2027-02-08', [{ from: '08:00', to: '12:00', tag: 'Büro', auto: true }, { from: '13:00', to: '18:00', tag: 'Homeoffice' }], '0:00', '9:00', true]);
  assert.deepEqual((await claude('get_days', { from: '2027-04-01', to: '2027-04-01' })).days.map((d) => d.kind), ['kein Eintrag']);
  assert.equal((await claude('get_days', { from: '2027-03-26', to: '2027-03-26' })).days[0].holiday, 'Karfreitag');
  await fails('get_days', { from: '2027-02-31' }, /YYYY-MM-DD/); await fails('get_days', { from: '2027-01-01', to: '2027-12-31' }, /Höchstens 62/);
  const s = await claude('get_stats', {});
  assert.deepEqual([s.from, s.to, s.by_tag, s.days_worked, s.longest_day, s.usual], ['2027-02-01', '2027-02-28', { Büro: '18:00', Homeoffice: '5:00' }, 2, { date: '2027-02-09', worked: '9:00' }, { from: '08:00', to: '17:30' }]);
  ok('Claude liest: Stand, Woche, Auswertung');
}
{
  // „Setz heute den Beginn auf 8 Uhr“, während das iPhone noch vom alten Stand aus ausstempelt
  let r = await claude('update_days', { days: [{ date: '2027-02-10', from: '08:00' }] });
  assert.deepEqual([r.days[0].times, r.days[0].worked], [[{ from: '08:00', to: 'läuft', tag: 'Büro', auto: true }], '6:00']);
  const [push] = take();
  assert.deepEqual([push.to, push.claude, push.day, push.aps['content-available'], push.aps.alert], [ANNA, 1, '2027-02-10', 1, { title: 'Von Claude geändert', body: 'Mi, 10. Februar: seit 08:00' }]);
  const out = work(block('D', '2027-02-10', '08:30', '14:30'));
  r = await phone('/sync', { since: 1, items: [{ key: '2027-02-10', base: 1, day: out }] });
  assert.deepEqual(r.items.map((x) => [x.key, x.rev, x.by, x.day.blocks[0].start, x.day.blocks[0].end]), [['2027-02-10', 2, 'claude', at('2027-02-10', '08:00'), null]], 'abgelehnt, das iPhone führt zusammen');
  const both = work(block('D', '2027-02-10', '08:00', '14:30'));
  r = await phone('/sync', { since: r.rev, items: [{ key: '2027-02-10', base: 2, day: both }] });
  assert.deepEqual([r.rev, r.items[0].day], [3, both]);
  ok('Beide ändern denselben Tag: nichts geht verloren');
}
{
  const d = async (x) => (await claude('update_days', { days: [x] })).days[0];
  assert.deepEqual((await d({ date: '2027-02-08', to: '18:30', tag: 'homeoffice' })).times, [{ from: '08:00', to: '18:30', tag: 'Homeoffice', auto: true }]);
  assert.deepEqual((({ break: b, break_by_hand: h, worked }) => [b, h, worked])(await d({ date: '2027-02-08', break_min: 45 })), ['0:45', true, '9:45']);
  assert.equal((await d({ date: '2027-02-08', break_min: null })).break, '1:00');
  assert.deepEqual((await d({ date: '2027-02-05', from: '22:00', to: '02:00', tag: 'Dienstreise' })).times, [{ from: '22:00', to: '02:00', to_next_day: true, tag: 'Dienstreise' }]);
  assert.deepEqual((await d({ date: '2027-02-06', times: [{ from: '09:00', to: '11:00' }, { from: '12:00', to: '13:30', tag: 'Homeoffice' }] })).difference, '+3:30', 'Samstag: alles Überstunden');
  const id = db.prepare("SELECT data->>'$.blocks[0].id' AS id FROM clocked_items WHERE key = '2027-02-06'").get().id;
  assert.match(id, /^[0-9A-F-]{36}$/);
  await d({ date: '2027-02-06', times: [{ from: '09:00', to: '11:15' }] });
  assert.equal(db.prepare("SELECT data->>'$.blocks[0].id' AS id FROM clocked_items WHERE key = '2027-02-06'").get().id, id, 'dieselbe Zeit bleibt dieselbe');
  assert.equal((await d({ date: '2027-02-06', clear: true })).kind, 'kein Eintrag');
  assert.deepEqual((({ kind, worked, credited, difference }) => [kind, worked, credited, difference])(await d({ date: '2027-02-04', kind: 'sick' })), ['Krank', '8:00', true, '0:00']);
  assert.equal((await d({ date: '2027-02-04', from: '09:00', to: '15:00' })).kind, 'Arbeit');
  assert.match((await claude('update_days', { days: [{ date: '2027-02-03', from: '05:00', to: '22:00' }] })).check, /14 Stunden/);
  const before = db.prepare('SELECT COUNT(*) AS n, MAX(rev) AS r FROM clocked_items').get();
  for (const [x, re] of [
    [{ date: '2027-01-29', from: '08:00', to: '12:00' }, /erst ab 2027-02-01/], [{ date: '2027-02-02', from: '08:00' }, /fehlt das Ende/], [{ date: '2027-02-02', to: '12:00' }, /braucht es from und to/], [{ date: '2027-02-02' }, /Was soll/],
    [{ date: '2027-02-02', from: '25:00', to: '12:00' }, /keine Uhrzeit/], [{ date: '2027-02-02', from: '12:00', to: '12:00' }, /gleich/], [{ date: '2027-02-02', times: [{ from: '08:00', to: '12:00' }, { from: '11:00', to: '13:00' }] }, /überschneiden/],
    [{ date: '2027-02-02', from: '08:00', to: '12:00', tag: 'Mond' }, /gibt es nicht. Vorhanden: Büro/], [{ date: '2027-02-02', kind: 'vacation', from: '08:00' }, /keine Zeiten/], [{ date: '2027-02-10', break_min: 500 }, /0 bis 240/],
  ]) await fails('update_days', { days: [{ date: '2027-02-08', from: '06:00' }, x] }, re);
  assert.deepEqual(db.prepare('SELECT COUNT(*) AS n, MAX(rev) AS r FROM clocked_items').get(), before, 'ein Fehler, und nichts davon ist geschrieben');
  take();
  assert.match((await claude('update_days', { days: [{ date: '2027-02-08', from: '08:00' }] })).iphone, /war schon so/); assert.equal(take().length, 0);
  ok('Claude ändert Tage: Zeiten, Pause, Tag, über Mitternacht, Fehler');
}
{
  await fails('clock', { action: 'out' }, /läuft gerade nichts/);
  await fails('clock', { action: 'in', time: '14:00' }, /überschneiden/); await fails('clock', { action: 'in', time: '16:00' }, /Zukunft/);
  clockTo('2027-02-10T22:30:40Z'); // 23:30
  let r = await claude('clock', { action: 'in', tag: 'Homeoffice' });
  assert.deepEqual(r.days[0].times.at(-1), { from: '23:30', to: 'läuft', tag: 'Homeoffice' });
  await fails('clock', { action: 'in' }, /läuft schon seit 2027-02-10 23:30/); await fails('update_days', { days: [{ date: '2027-02-08', to: null }] }, /überschneiden|fehlt das Ende|läuft noch/);
  clockTo('2027-02-10T23:20:00Z'); // 00:20
  await fails('update_days', { days: [{ date: '2027-02-11', from: '00:10' }] }, /läuft noch vom 2027-02-10/);
  r = await claude('clock', { action: 'out', time: '23:50' });
  assert.deepEqual([r.days[0].date, r.days[0].times.at(-1).to], ['2027-02-10', '23:50']);
  clockTo('2027-02-11T09:00:00Z');
  r = await claude('clock', { action: 'in', time: '08:15' });
  assert.deepEqual(r.days[0].times, [{ from: '08:15', to: 'läuft', tag: 'Büro' }]);
  await claude('update_days', { days: [{ date: '2027-02-11', to: '09:30' }] });
  ok('Claude stempelt: jetzt, rückwirkend, über Mitternacht');
}
{
  take();
  const r = await claude('add_absence', { kind: 'vacation', from: '2027-03-22', to: '2027-04-02' }); // mit Karfreitag und Ostermontag
  assert.deepEqual([r.days.length, r.days.at(-1).date, r.left_as_worked], [8, '2027-04-02', undefined]);
  assert.match(take()[0].aps.alert.body, /^Mo, 22. März: Urlaub\n.*\n.*\nund 5 weitere$/);
  assert.deepEqual((await claude('add_absence', { kind: 'off', from: '2027-02-08', to: '2027-02-12' })).left_as_worked, ['2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11']);
  assert.equal((await claude('get_stats', { from: '2027-02-01', to: '2027-04-30' })).vacation_days, 8);
  await claude('add_absence', { kind: 'none', from: '2027-03-22', to: '2027-04-02' });
  assert.equal((await claude('get_stats', { from: '2027-03-01', to: '2027-04-30' })).vacation_days, 0);
  ok('Urlaub: nur Arbeitstage ohne Feiertag');
}
{
  take();
  let r = await claude('update_settings', { contract_hours: 38.5, account_on_start: '-12:30', reminder: '08:45', add_tag: 'Kunde', rename_tag: { tag: 'Dienstreise', name: 'Reise' } });
  assert.deepEqual([r.settings.contract_hours, r.settings.daily_target, r.settings.account_on_start, r.settings.reminder, r.settings.tags], [38.5, '7:42', '-12:30', '08:45', ['Büro', 'Homeoffice', 'Reise', 'Kunde']]);
  assert.equal(take()[0].aps.alert.body, 'Wochenstunden: 38,5, Stundenkonto am Start: -12:30, Tags: Büro, Homeoffice, Reise, Kunde, Erinnerung: 08:45');
  await fails('update_settings', { contract_hours: 400 }, /1 bis 60/); await fails('update_settings', { add_tag: 'büro' }, /gibt es schon/);
  const undo = await claude('undo_change', {});
  assert.equal(JSON.parse(db.prepare("SELECT data FROM clocked_items WHERE key = 'settings'").get().data).contract, 2400); assert.ok(undo.change_id);
  const edit = await claude('update_days', { days: [{ date: '2027-02-08', from: '07:00' }, { date: '2027-02-02', from: '08:00', to: '12:00' }] }), { changes } = await claude('get_changes', { limit: 1 });
  assert.deepEqual([changes[0].change_id, changes[0].what], [edit.change_id, ['Di, 2. Februar: 08:00 bis 12:00', 'Mo, 8. Februar: 07:00 bis 18:30 Homeoffice']]);
  r = await claude('undo_change', { change_id: edit.change_id });
  assert.deepEqual(r.days.map((d) => [d.date, d.times?.[0].from]), [['2027-02-02', undefined], ['2027-02-08', '08:00']]);
  await fails('undo_change', { change_id: edit.change_id }, /schon zurückgenommen/);
  await claude('update_days', { days: [{ date: '2027-02-08', from: '07:30' }] });
  await fails('undo_change', { change_id: edit.change_id }, /danach noch einmal geändert. Davor stand dort: Mo, 8. Februar: 08:00 bis 18:30 Homeoffice/);
  ok('Einstellungen, Protokoll und Zurücknehmen');
}
{
  // gleicht das iPhone ab, während Claude rechnet, fängt Claude mit dem neuen Stand noch einmal an
  const real = env.DB.batch; let hit = 0;
  env.DB.batch = async (l) => { if (/INSERT INTO clocked_items/.test(l[0].sql) && !hit++) db.prepare("UPDATE clocked_items SET rev = rev + 100, data = json_set(data, '$.away', 600) WHERE key = '2027-02-08'").run(); return real(l); };
  await claude('update_days', { days: [{ date: '2027-02-08', from: '07:15' }] });
  env.DB.batch = real;
  const d = JSON.parse(db.prepare("SELECT data FROM clocked_items WHERE key = '2027-02-08'").get().data);
  assert.deepEqual([d.away, d.blocks[0].start, hit], [600, at('2027-02-08', '07:15'), 2]);
  // Umzug in eine andere Zeitzone: Uhrzeiten wie auf dem iPhone
  await phone('/sync', { since: 1e6, items: [], tz: 'Europe/London' });
  assert.equal((await claude('get_days', { from: '2027-02-08', to: '2027-02-08' })).days[0].times[0].from, '06:15');
  assert.equal((await phone('/leave', {})).status, 200);
  assert.deepEqual(['clocked_items', 'clocked_log', 'clocked_devices'].map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n), [0, 0, 0]);
  await fails('get_overview', {}, /noch nicht verbunden/); assert.equal((await phone('/sync', { since: 0, items: [] })).status, 401);
  ok('Gleichzeitig, andere Zeitzone, Trennen löscht alles');
}
console.log(`${n} Prüfungen ok`);
process.exit(0);
