// Moving events in Google Calendar (extra consent, guests, whose event it is) and repeating tasks moved for one day.
// Google is faked, the database is an in-memory SQLite with the real migrations:  node scripts/test-calendar.mjs
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv } from './lib/db.mjs';
import * as T from '../src/tasks.js';
import * as G from '../src/google.js';
import { calendarAccessUrl, handleAuth } from '../src/auth.js';

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-29T09:00:00Z') });
const { env } = testEnv(), eq = assert.deepEqual, kv = new Map();
env.GOOGLE_CLIENT_ID = 'c'; env.GOOGLE_CLIENT_SECRET = 's';
env.OAUTH_KV = { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k) };
let n = 0; const ok = (name) => { n++; console.log('✓', name); };

const READ = `openid email ${G.CAL_READ}`, ALL = `${READ} ${G.CAL_WRITE}`;
const cals = { mine: 'owner', team: 'writer', feed: 'reader' };
const E = (id, o = {}) => ({ id, etag: `"${id}"`, status: 'confirmed', summary: id, start: { dateTime: '2026-12-29T14:00:00+01:00', timeZone: 'Europe/Berlin' }, end: { dateTime: '2026-12-29T15:30:00+01:00', timeZone: 'Europe/Berlin' }, organizer: { self: true }, htmlLink: 'x', ...o });
const store = { mine: { solo: E('solo'), series: E('series_1', { recurringEventId: 'series' }), team: E('team', { attendees: [{ self: true }, { email: 'a' }, { email: 'b' }, { resource: true }] }), invited: E('invited', { organizer: { email: 'x' }, attendees: [{ self: true }, { email: 'a' }] }), open: E('open', { organizer: { email: 'x' }, guestsCanModify: true, attendees: [{ self: true }] }), birthday: E('birthday', { eventType: 'birthday' }), day: E('day', { start: { date: '2026-12-29' }, end: { date: '2026-12-30' } }), gone: E('gone', { status: 'cancelled' }), late: E('late', { start: { dateTime: '2026-12-29T23:00:00+01:00' }, end: { dateTime: '2026-12-30T01:00:00+01:00' } }) }, team: { shared: E('shared') }, feed: { ro: E('ro') } };
let calls = [], scope = ALL, email = 'test@example.com', refuse = 0;
globalThis.fetch = async (u, o = {}) => {
  const url = new URL(u), method = o.method || 'GET';
  if (url.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'a2', refresh_token: 'r2', expires_in: 3600, scope, id_token: `x.${btoa(JSON.stringify({ email, email_verified: true }))}.x` });
  calls.push([method, url.pathname + url.search, o.body && JSON.parse(o.body), o.headers['If-Match']]);
  if (url.pathname.endsWith('/calendarList')) return Response.json({ items: Object.entries(cals).map(([id, accessRole]) => ({ id, accessRole, selected: true, summary: id })) });
  let m = url.pathname.match(/calendarList\/(\w+)$/); if (m) return Response.json({ id: m[1], accessRole: cals[m[1]] });
  m = url.pathname.match(/calendars\/(\w+)\/events(?:\/(\w+))?$/); if (!m[2]) return Response.json({ items: Object.values(store[m[1]]) });
  if (method === 'PATCH') { if (refuse) return new Response('no', { status: refuse }); return Response.json({ ...store[m[1]][m[2]], ...JSON.parse(o.body) }); }
  return store[m[1]][m[2]] ? Response.json(store[m[1]][m[2]]) : new Response('no', { status: 404 });
};
const signIn = (s) => G.storeTokens(env, { refresh_token: 'r', access_token: 'a', expires_in: 3600, scope: s });
const move = (cal, id, o) => G.moveEvent(env, { cal, id, date: '2026-12-29', time: '16:15', ...o }), patches = () => calls.filter((c) => c[0] === 'PATCH');

{
  await signIn(READ); assert.equal(await G.canMoveEvents(env), false);
  await assert.rejects(move('mine', 'solo'), T.InputError); eq(calls, [], 'ohne Recht geht nichts an Google'); ok('without the extra consent nothing is changed');
}
{
  const u = new URL(await calendarAccessUrl(env, 'https://app.test', { native: true })), state = u.searchParams.get('state'); eq(u.searchParams.get('scope').split(' ').sort(), ALL.split(' ').sort()); assert.equal(u.searchParams.get('prompt'), 'consent');
  const back = (q) => handleAuth(new Request('https://app.test/auth/callback?' + new URLSearchParams(q)), env), again = async (native) => new URL(await calendarAccessUrl(env, 'https://app.test', { native })).searchParams.get('state');
  assert.equal((await back({ state: 'cal_' + 'x'.repeat(32), code: 'c' })).status, 400, 'fremder state');
  scope = READ; assert.match(await (await back({ state, code: 'c' })).text(), /Häkchen/); assert.equal(await T.getSetting(env, 'google_refresh_token'), 'r', 'alte Verbindung bleibt'); scope = ALL;
  assert.equal((await back({ state, code: 'c' })).status, 400, 'state gilt nur einmal');
  email = 'other@example.com'; assert.equal((await back({ state: await again(), code: 'c' })).status, 403); email = 'test@example.com'; assert.equal(await G.canMoveEvents(env), false);
  assert.match(await (await back({ state: await again(), error: 'access_denied' })).text(), /Nicht erlaubt/);
  const r = await back({ state: await again(true), code: 'c' }), t = await r.text(); assert.match(t, /Geschafft/); assert.match(t, /ntd:\/\/today/); assert.equal(r.headers.get('Set-Cookie'), null); assert.equal(await G.canMoveEvents(env), true); assert.match(await (await back({ state: await again(), code: 'c' })).text(), /href="\/#\/today"/);
  const login = await handleAuth(new Request('https://app.test/auth/login'), env); assert.ok(decodeURIComponent(login.headers.get('Location')).includes('calendar.events'), 'neu anmelden behält das Recht'); ok('consent: once, only the owner, all boxes, else the old connection stays');
}
{
  calls = []; const e = await move('mine', 'solo'); eq([e.start, e.end, e.fixed, e.guests, e.cal], ['2026-12-29T15:15:00.000Z', '2026-12-29T16:45:00.000Z', '', 0, 'mine']); const [p] = patches(); assert.match(p[1], /sendUpdates=none/); assert.equal(p[3], '"solo"'); eq(Object.keys(p[2]), ['start', 'end']);
  assert.equal((await move('mine', 'late', { time: '22:30' })).end, '2026-12-29T23:30:00.000Z'); assert.ok(await move('team', 'shared')); assert.ok(await move('mine', 'open')); ok('moves and keeps the length, nobody gets a mail');
}
{
  calls = []; await assert.rejects(move('mine', 'team'), /Gäste/); eq(patches(), []); await move('mine', 'team', { guests: true }); assert.match(patches()[0][1], /sendUpdates=all/); ok('guests: only when confirmed, then Google tells them');
}
{
  calls = []; for (const [c, i, re] of [['mine', 'invited', /Organisator/], ['mine', 'birthday', /Google Kalender/], ['mine', 'day', /Google Kalender/], ['feed', 'ro', /Lesen/], ['mine', 'gone', /nicht mehr/]]) await assert.rejects(move(c, i, { guests: true }), re);
  for (const o of [{ time: '25:00' }, { date: 'x' }, { id: '' }, { cal: null }]) await assert.rejects(move('mine', 'solo', o), T.InputError); eq(patches(), []);
  refuse = 412; await assert.rejects(move('mine', 'solo'), (e) => e.status === 412); refuse = 0;
  const l = Object.fromEntries((await G.listEvents(env, 'a', 'b')).map((e) => [e.id, [e.fixed, e.guests, e.series]])); eq(l, { solo: ['', 0, false], series_1: ['', 0, true], team: ['', 2, false], invited: ['guest', 1, false], open: ['', 0, false], birthday: ['type', 0, false], day: ['type', 0, false], late: ['', 0, false], shared: ['', 0, false], ro: ['read', 0, false] }); ok('others’ events, birthdays, read-only calendars stay where they are');
}
{
  const mk = (o) => T.createTask(env, { title: 'x', due_date: '2026-12-29', recurrence: { freq: 'day' }, ...o }), v = (t) => [t.due_date, t.due_time, t.usual_time], up = async (t, p) => v(await T.updateTask(env, t.id, p));
  let t = await mk({ due_time: '20:15' }); eq(await up(t, { due_time: '21:00', only_today: true }), ['2026-12-29', '21:00', '20:15']); eq(await up(t, { due_time: '18:00', only_today: true }), ['2026-12-29', '18:00', '20:15']); eq(await up(t, { title: 'y', due_time: '18:00' }), ['2026-12-29', '18:00', '20:15'], 'gleiche Uhrzeit mitgeschickt');
  eq(v((await T.completeTask(env, t.id)).task), ['2026-12-30', '20:15', null]); eq(v(await T.uncompleteTask(env, t.id, { due_date: '2026-12-29', moved_time: '18:00' })), ['2026-12-29', '18:00', '20:15'], 'rückgängig'); eq(await up(t, { due_time: '20:15', only_today: true }), ['2026-12-29', '20:15', null], 'zurückgezogen');
  await up(t, { due_time: '21:00', only_today: true }); eq(await up(t, { due_time: '22:00' }), ['2026-12-29', '22:00', null], 'in den Details gilt für immer'); eq(v((await T.completeTask(env, t.id)).task), ['2026-12-30', '22:00', null]);
  t = await mk({}); eq(await up(t, { due_time: '09:30', only_today: true }), ['2026-12-29', '09:30', '-']); eq(v((await T.completeTask(env, t.id)).task), ['2026-12-30', null, null]); eq(v(await T.uncompleteTask(env, t.id, { due_date: '2026-12-29', moved_time: '09:30' })), ['2026-12-29', '09:30', '-']);
  t = await mk({ due_time: '08:00' }); eq(await up(t, { due_time: null, only_today: true }), ['2026-12-29', null, '08:00']); eq(await up(t, { recurrence: null }), ['2026-12-29', null, null]);
  t = await T.createTask(env, { title: 'once', due_date: '2026-12-29', due_time: '10:00' }); eq(await up(t, { due_time: '11:00', only_today: true }), ['2026-12-29', '11:00', null]); ok('repeating task: moved for one day, back to its usual time afterwards');
}
console.log(`calendar: ${n} groups ok`);
