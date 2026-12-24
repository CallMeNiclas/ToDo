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
    DB: { prepare: (s) => new Stmt(s), batch: async (l) => { const o = []; for (const s of l) o.push(/^\s*SELECT/i.test(s.sql) ? await s.all() : await s.run()); return o; } },
  };
  return { db, env };
}
