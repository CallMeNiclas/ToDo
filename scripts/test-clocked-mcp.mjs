// Clocked-Konnektor mit laufendem `wrangler dev` (DEV_LOGIN=1): Anmeldung von Claude und der App, getrennt von NTD's. Erfundene Zeiten.
import assert from 'node:assert/strict';
const B = process.env.BASE || 'http://localhost:8787', CB = 'https://claude.ai/api/mcp/auth_callback';
const cookies = {};
const ck = () => Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
const f = async (path, o = {}) => { const r = await fetch(path.startsWith('http') ? path : B + path, { redirect: 'manual', ...o, headers: { Cookie: ck(), ...o.headers } }); for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'), i = kv.indexOf('='); cookies[kv.slice(0, i)] = kv.slice(i + 1); } return r; };
const b64 = async (v) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))).toString('base64url');
const form = (o) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: B }, body: new URLSearchParams(o) });

/** Der Weg, den Claude geht: 401 → Angaben zum Schutz → Angaben zur Anmeldung → Registrierung → Zustimmung → Schlüssel */
async function connect(path) {
  const no = await fetch(B + path, { method: 'POST', body: '{}' }), meta = no.headers.get('www-authenticate').match(/resource_metadata="([^"]+)"/)[1];
  assert.equal(no.status, 401);
  const res = await (await fetch(meta)).json(), issuer = new URL(res.authorization_servers[0]);
  const as = await (await fetch(`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname === '/' ? '' : issuer.pathname}`)).json();
  assert.equal(as.issuer, res.authorization_servers[0]); assert.equal(res.resource, B + path);
  const reg = await (await fetch(as.registration_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Test', redirect_uris: [CB], token_endpoint_auth_method: 'none' }) })).json();
  const verifier = 'v'.repeat(50), q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: CB, code_challenge: await b64(verifier), code_challenge_method: 'S256', state: 'xyz', scope: res.scopes_supported.join(' '), resource: res.resource });
  const ask = `${as.authorization_endpoint}?${q}`, html = await (await f(ask)).text(), handle = html.match(/name="handle" value="([^"]+)"/)[1];
  const yes = await f(ask, form({ handle, decision: 'approve' }));
  assert.equal(yes.status, 302, await yes.clone().text());
  const back = new URL(yes.headers.get('location'));
  assert.equal(back.searchParams.get('state'), 'xyz');
  const token = (x) => fetch(as.token_endpoint, form({ client_id: reg.client_id, ...x })).then((r) => r.json());
  const t = await token({ grant_type: 'authorization_code', code: back.searchParams.get('code'), redirect_uri: CB, code_verifier: verifier, resource: res.resource });
  assert.ok(t.access_token, JSON.stringify(t));
  const again = await token({ grant_type: 'refresh_token', refresh_token: t.refresh_token });
  assert.ok(again.access_token, 'verlängern');
  return { html, as, key: again.access_token };
}
const rpc = async (path, key, method, params) => { const r = await fetch(B + path, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }); return { status: r.status, ...(r.ok ? await r.json() : {}) }; };

const asked = `/clocked/authorize?${new URLSearchParams({ client_id: 'x' })}`;
const login = (await f(asked)).headers.get('location');
assert.equal(new URL(login).searchParams.get('next'), asked, 'ohne Anmeldung erst zu Google, danach zurück');
await f('/auth/dev');
const ntd = await connect('/mcp'), clocked = await connect('/clocked/mcp');
assert.match(ntd.html, /Zugriff auf deine To-Dos geben/); assert.match(clocked.html, /Zugriff auf deine Arbeitszeiten geben/);
assert.equal((await rpc('/clocked/mcp', ntd.key, 'ping')).status, 401); assert.equal((await rpc('/mcp', clocked.key, 'ping')).status, 401);
console.log('✓ zwei Konnektoren, kein Schlüssel gilt beim anderen');

const names = (r) => r.result.tools.map((t) => t.name);
assert.ok(names(await rpc('/mcp', ntd.key, 'tools/list')).includes('find_tasks'));
assert.ok((await rpc('/mcp', ntd.key, 'tools/call', { name: 'get_overview', arguments: {} })).result.structuredContent.today);
const tools = names(await rpc('/clocked/mcp', clocked.key, 'tools/list'));
assert.deepEqual(tools, ['get_overview', 'get_days', 'get_stats', 'clock', 'update_days', 'add_absence', 'update_settings', 'get_changes', 'undo_change']);
assert.equal((await rpc('/clocked/mcp', clocked.key, 'initialize', { protocolVersion: '2025-11-25' })).result.serverInfo.name, 'clocked');
assert.ok((await rpc('/clocked/mcp', clocked.key, 'tools/call', { name: 'gibtsnicht' })).error);
console.log('✓ Werkzeuge:', tools.join(', '));

// die App meldet sich an und gleicht ab, Claude ändert
const post = async (path, body, key) => { const r = await fetch(B + '/api/clocked' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key && { Authorization: 'Bearer ' + key }) }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
const verifier = 'p'.repeat(43), go = async () => new URL((await f('/auth/clocked/start?challenge=' + (await b64(verifier)))).headers.get('location')).searchParams.get('code');
let code = await go();
assert.equal((await post('/exchange', { code, verifier: 'falsch' })).status, 400); assert.equal((await post('/exchange', { code, verifier })).status, 400, 'jeder Code nur einmal');
code = await go();
const { token } = await post('/exchange', { code, verifier, name: 'Test' });
assert.equal((await fetch(B + '/api/clocked/sync', { method: 'POST', headers: { Cookie: ck(), Origin: B }, body: '{}' })).status, 401, 'das Cookie der Website reicht nicht');
assert.equal((await fetch(B + '/api/tasks', { headers: { Authorization: 'Bearer ' + token } })).status, 401, 'der App-Schlüssel öffnet NTD’s nicht');
const settings = { contract: 2400, carry: 0, start: '2026-11-01', tags: [{ id: 'office', name: 'Büro', color: 0 }], remind: true, remindAt: 570, tellDay: true, tellWeek: true, autoIn: true, autoOut: true, shortAway: true };
const call = async (name, args) => (await rpc('/clocked/mcp', clocked.key, 'tools/call', { name, arguments: args })).result;
assert.match((await call('get_overview')).content[0].text, /noch nicht verbunden/);
let r = await post('/sync', { since: 0, items: [{ key: 'settings', base: 0, settings }], tz: 'Europe/Berlin' }, token);
assert.deepEqual([r.status, r.rev], [200, 1]);
const made = (await call('update_days', { days: [{ date: '2026-11-10', from: '08:00', to: '17:00' }, { date: '2026-11-11', kind: 'vacation' }] })).structuredContent;
assert.deepEqual(made.days.map((d) => [d.kind, d.worked]), [['Arbeit', '8:00'], ['Urlaub', '8:00']]);
r = await post('/sync', { since: 1, items: [] }, token);
assert.deepEqual(r.items.map((x) => [x.key, x.by]), [['2026-11-10', 'claude'], ['2026-11-11', 'claude']]);
assert.equal((await call('undo_change', {})).structuredContent.days.length, 2);
assert.equal((await call('get_changes', {})).structuredContent.changes.length, 2);
await post('/leave', {}, token);
assert.equal((await post('/sync', { since: 0, items: [] }, token)).status, 401);
console.log('✓ App: anmelden, abgleichen, trennen');
process.exit(0);
