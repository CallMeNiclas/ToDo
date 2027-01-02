// Nur für den Test im Simulator: der echte Server-Code mit einer Datenbank im Speicher, dazu ein „Claude“, der auf die App reagiert.
// node clocked/ci/server.mjs <Simulator-ID>   Am Ende steht im Protokoll, was wann passiert ist.
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { testEnv, fakeApns } from '../../scripts/lib/db.mjs';
import { handleClockedApi, addDevice, CLOCKED } from '../../src/clocked.js';

const sim = process.argv[2], base = testEnv(), { env, take } = await fakeApns({ ...base.env }), { db } = base;
const token = await addDevice(env, 'Simulator'), say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const claude = (name, a) => CLOCKED.call(env, name, a);
/** Mitteilung wie von Apple an den Simulator */
const push = () => { for (const { to, ...p } of take()) { say('Mitteilung', JSON.stringify(p.aps.alert)); if (sim) execFileSync('xcrun', ['simctl', 'push', sim, 'de.callmeniclas.clocked', '-'], { input: JSON.stringify(p) }); } };

let step = 0;
async function react() {
  const row = db.prepare("SELECT key, data FROM clocked_items WHERE key <> 'settings' AND by = 'iphone' ORDER BY key DESC").get(), block = row && JSON.parse(row.data)?.blocks[0];
  const go = (n, wait, tag, loud) => {
    step = n;
    setTimeout(async () => {
      try { const r = await claude('update_days', { days: [{ date: row.key, tag }] }); say('Claude:', JSON.stringify(r.days[0].times)); if (loud) push(); else take(); } catch (e) { say('FEHLER', e.message); }
    }, wait);
  };
  if (step === 0 && block && !block.end) go(1, 4000, 'Homeoffice', true);
  if (step === 1 && block?.end) go(2, 5000, 'Dienstreise', false); // da ist die App schon zu
}

http.createServer(async (q, a) => {
  let body = ''; for await (const c of q) body += c;
  const headers = { ...q.headers };
  if (headers.authorization === 'Bearer clocked-test') headers.authorization = 'Bearer ' + token;
  let r;
  try { r = await handleClockedApi(new Request('http://localhost' + q.url, { method: q.method, headers, body: body || undefined }), env); } catch (e) { r = Response.json({ error: e.message }, { status: 500 }); }
  const text = await r.text();
  say(q.url, r.status, '→', body.slice(0, 500), '←', text.slice(0, 500));
  db.prepare("UPDATE clocked_devices SET push_token = COALESCE(push_token, ?)").run('ab'.repeat(32));
  a.writeHead(r.status, { 'Content-Type': 'application/json' }).end(text);
  await react();
}).listen(8799, () => say('bereit'));
