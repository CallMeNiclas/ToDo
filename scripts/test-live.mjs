// Live Activities: several pinned tasks next to each other and next to the focus timer. In-memory database, Apple's server is faked.
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { testEnv, fakeApns } from './lib/db.mjs';
import { handleNativeApi, setLiveTask, touchLiveTask, liveTaskCron, getPins } from '../src/native.js';
import { focusAction } from '../src/focus.js';
import * as T from '../src/tasks.js';

const at = (iso) => mock.timers.setTime(Date.parse(iso));
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T08:00:00Z') });
const { db, env: base } = testEnv();
const { env, take } = await fakeApns(base);
const hex = (s) => Buffer.from(s.padEnd(16, '_')).toString('hex').padEnd(64, '0');
const call = async (path, body) => {
  const r = await handleNativeApi(new Request('https://x.test/api/native' + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer secret-token-for-tests', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }), env);
  const d = await r.json(); if (!r.ok) throw new Error(d.error); return d;
};
/** What was sent since the last call: "start Einkaufen#2", "update …", "end … ✓" */
const sent = () => take().map(({ aps }) => `${aps.event} ${aps['content-state'].title ?? aps['content-state'].task}${aps['relevance-score'] ? '#' + aps['relevance-score'] : ''}${aps.event === 'end' && aps['content-state'].done && aps['content-state'].title ? ' ✓' : ''}`).sort();
const token = async (title) => { const pins = await getPins(env); const p = pins.find((x) => x.task_id === id[title]); await call('/activity', { session_id: 'task:' + p.id, push_token: hex(title) }); };
let n = 0;
const ok = (name) => { n++; console.log('✓', name); };

db.prepare("INSERT INTO native_devices (id, name, token_hash, created_at) VALUES ('d1', 'iPhone', ?, '2026-12-24')").run(crypto.createHash('sha256').update('secret-token-for-tests').digest('base64url'));
await call('/register', { la_task_token: hex('start'), la_start_token: hex('focus'), live_activities: true });
const id = {};
for (const t of ['A', 'B', 'C', 'D', 'E']) id[t] = (await T.createTask(env, { title: t, due_date: '2026-12-24' })).id;

for (const t of ['A', 'B', 'C']) await call('/live-task', { task_id: id[t] });
assert.deepEqual(sent(), ['start A#1', 'start B#2', 'start C#3']);
await call('/live-task', { task_id: id.B }); // already there
assert.deepEqual(sent(), []);
ok('Drei Aufgaben: drei Live-Aktivitäten, keine überschreibt die andere');

for (const t of ['A', 'B', 'C']) await token(t);
assert.deepEqual(sent(), ['update A#1', 'update B#2', 'update C#3']);
await T.updateTask(env, id.B, { title: 'B neu' }); await touchLiveTask(env, id.B);
assert.deepEqual(sent(), ['update B neu#2']);
await touchLiveTask(env, id.E);
assert.deepEqual(sent(), []);
ok('Änderung: nur die betroffene wird aktualisiert');

await focusAction(env, { action: 'start', task_id: id.E }, async () => ({}));
await new Promise((r) => setImmediate(r));
assert.deepEqual(sent(), ['start E#1000']);
assert.equal((await getPins(env)).length, 3);
ok('Fokus-Timer läuft daneben und steht vorn');

await T.completeTask(env, id.A); await touchLiveTask(env, id.A, { done: true });
assert.deepEqual(sent(), ['end A ✓']);
await call('/live-task', { task_id: id.B, on: false });
assert.deepEqual(sent(), ['end ']);
assert.deepEqual((await getPins(env)).map((p) => p.task_id), [id.C]);
ok('Erledigt oder gelöst: die anderen bleiben');

await call('/live-task', { task_id: id.D }); await call('/live-task', { task_id: id.B }); await call('/live-task', { task_id: id.E });
assert.deepEqual(sent(), ['start B neu#5', 'start D#4', 'start E#6']);
await assert.rejects(call('/live-task', { task_id: (await T.createTask(env, { title: 'F' })).id }), /Höchstens 4/);
ok('Neueste zuerst, höchstens vier');

// tasks done elsewhere end, the others get a fresh activity after 8 hours
await T.completeTask(env, id.D); at('2026-12-24T09:00:00Z'); await liveTaskCron(env);
assert.deepEqual([sent(), (await getPins(env)).length], [[], 3]); // D never reported a token: nothing to end on the phone
await token('C'); sent();
at('2026-12-24T16:00:00Z'); await liveTaskCron(env);
assert.deepEqual(sent(), ['end ', 'start B neu#5', 'start C#3', 'start E#6']);
await liveTaskCron(env);
assert.deepEqual(sent(), []);
ok('Nach 8 Stunden: alle starten neu');

await call('/live-task', { task_id: null });
assert.deepEqual(await call('/live-task'), { live: null, lives: [] });
await T.setSetting(env, 'live_task', JSON.stringify({ id: 'old', task_id: id.C, started_at: Date.now(), day: '2026-12-24' })); // stored by the version before
assert.equal((await setLiveTask(env, id.E)).lives.map((p) => p.task_id).join(), [id.C, id.E].join());
ok('Alle lösen, alter Speicherstand');

console.log(`\n${n} Gruppen ok`);
