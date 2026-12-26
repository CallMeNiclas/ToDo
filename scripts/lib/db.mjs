// D1 stand-in for tests: in-memory SQLite with the real migrations. testEnv() → { db, env }
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

export function testEnv() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  class Stmt {
    constructor(sql, args = []) { this.sql = sql; this.args = args; }
    bind(...a) { return new Stmt(this.sql, a.map((x) => (x === undefined ? null : typeof x === 'boolean' ? +x : x))); }
    async all() { return { results: db.prepare(this.sql).all(...this.args).map((r) => ({ ...r })) }; }
    async first() { return (await this.all()).results[0] || null; }
    async run() { const r = db.prepare(this.sql).run(...this.args); return { meta: { changes: Number(r.changes) } }; }
  }
  const env = {
    TIMEZONE: 'Europe/Berlin', OWNER_EMAIL: 'test@example.com',
    DB: { prepare: (s) => new Stmt(s), batch: async (l) => { const o = []; for (const s of l) o.push(/^\s*SELECT|RETURNING/i.test(s.sql) ? await s.all() : await s.run()); return o; } },
  };
  return { db, env };
}

/** Fakes Apple's push server: { env, take } – take() returns the payloads sent since the last call. */
export async function fakeApns(env) {
  const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pem = Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64');
  let got = [];
  globalThis.fetch = async (url, o) => { if (!String(url).startsWith('https://apns.test/')) throw new Error('no network in tests: ' + url); got.push({ ...JSON.parse(o.body), to: String(url).split('/').pop() }); return new Response(null, { status: 200 }); };
  return { env: { ...env, APNS_KEY_P8: `-----BEGIN PRIVATE KEY-----\n${pem}\n-----END PRIVATE KEY-----`, APNS_KEY_ID: 'K', APPLE_TEAM_ID: 'T', APNS_HOST: 'https://apns.test' }, take: () => { const l = got; got = []; return l; } };
}
