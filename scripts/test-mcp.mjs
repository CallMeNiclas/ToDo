const B = 'http://localhost:8787';
let cookies = {};
const jar = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); cookies[k] = v.join('='); } };
const ck = () => Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
const f = async (path, opts = {}) => { const r = await fetch(B + path, { redirect: 'manual', ...opts, headers: { Cookie: ck(), ...(opts.headers || {}) } }); jar(r); return r; };
const j = async (path, method = 'GET', body) => { const r = await f('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json', Origin: B } : { Origin: B }, body: body ? JSON.stringify(body) : undefined }); const d = await r.json(); if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + JSON.stringify(d)); return d; };
await f('/auth/dev');
const reg = await (await fetch(B + '/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Test', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], token_endpoint_auth_method: 'none' }) })).json();
const verifier = 'v'.repeat(50);
const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString('base64url');
const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', scope: 'tasks', resource: B + '/mcp' });
let r = await f('/authorize?' + q);
const html = await r.text();
const handle = html.match(/name="handle" value="([^"]+)"/)?.[1];
console.log('consent page:', r.status, !!handle);
r = await f('/authorize?' + q, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: B }, body: new URLSearchParams({ handle, decision: 'approve' }) });
const loc = r.headers.get('location');
const code = new URL(loc).searchParams.get('code');
console.log('redirect:', r.status, !!code);
const tok = await (await fetch(B + '/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', client_id: reg.client_id, code_verifier: verifier, resource: B + '/mcp' }) })).json();
console.log('token:', !!tok.access_token, tok.error || '');
const mcp = async (method, params, id = 1) => (await fetch(B + '/mcp', { method: 'POST', headers: { Authorization: 'Bearer ' + tok.access_token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) })).json();
const call = async (name, args) => { const r = await mcp('tools/call', { name, arguments: args }); if (r.error || r.result?.isError) console.log('ERR', name, JSON.stringify(r.error || r.result.content)); return r.result?.structuredContent; };
console.log('tools:', (await mcp('tools/list')).result.tools.map((t) => t.name).join(', '));
await call('manage_project', { action: 'create', kind: 'area', name: 'Testbereich' });
await call('manage_project', { action: 'create', name: 'Testprojekt', area: 'Testbereich' });
await call('manage_heading', { action: 'create', project: 'Testbereich/Testprojekt', title: 'Phase 1' });
const add = await call('add_tasks', { tasks: [
  { title: 'Claude heute abend', when: 'evening', project: 'Testbereich/Testprojekt', heading: 'Phase 1', checklist: ['a', 'b'], labels: ['ki'], priority: 1 },
  { title: 'Claude irgendwann', when: 'someday' },
  { title: 'Claude Deadline', due_date: '2027-01-10', due_time: '09:00', deadline: '2027-01-12', reminders: [{ before: 30 }] },
] });
console.log('add:', JSON.stringify(add).slice(0, 300));
const ov = await call('get_overview', {});
console.log('overview keys:', Object.keys(ov || {}).join(','));
const ev = await call('find_tasks', { view: 'evening' });
console.log('evening view:', JSON.stringify(ev).slice(0, 200));
const sd = await call('find_tasks', { view: 'someday' });
console.log('someday count:', sd?.tasks?.length);
const lp = await call('list_projects', {});
console.log('list_projects:', JSON.stringify(lp).slice(0, 300));
const id = add.created[0].id;
console.log('get_task:', JSON.stringify(await call('get_task', { id })).slice(0, 300));
console.log('update:', JSON.stringify(await call('update_tasks', { tasks: [{ id, when: 'today' }] })).slice(0, 150));
console.log('complete:', JSON.stringify(await call('complete_tasks', { ids: [id] })).slice(0, 150));
console.log('done:', JSON.stringify(await call('find_completed_tasks', {})).slice(0, 150));
console.log('get_habits:', JSON.stringify(await call('get_habits', {})).slice(0, 300));
console.log('log_habit:', JSON.stringify(await call('log_habit', { habit: 'schritte', value: 7000 })).slice(0, 200));
console.log('overview habits:', (await call('get_overview', {})).habits?.length);
