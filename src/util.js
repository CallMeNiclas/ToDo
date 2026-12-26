// Small helpers shared by the server files.
import { b64url } from './push.js';

export const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export const randomToken = (bytes = 24) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The few pages the server draws itself (consent, sign-in, errors). `inner` is HTML: use esc() for anything that comes from outside. */
export function page(title, inner, { status = 200, headers = new Headers() } = {}) {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
:root{color-scheme:light dark;--bg:#f2f2f7;--card:#fff;--tx:#111;--mut:#636b78;--blue:#2f63e0;--line:#dcdfe6}
@media (prefers-color-scheme:dark){:root{--bg:#111113;--card:#1c1c1e;--tx:#f5f5f7;--mut:#a1a1a6;--blue:#3a86ff;--line:#38383c}}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;box-sizing:border-box;background:var(--bg);color:var(--tx);font:17px/1.45 -apple-system,system-ui,"Segoe UI",sans-serif}
main{width:100%;max-width:420px;box-sizing:border-box;background:var(--card);border-radius:22px;padding:26px}
h1{font-size:22px;line-height:1.25;margin:0 0 8px}p{color:var(--mut);margin:0 0 14px}p strong{color:var(--tx)}.warn{color:#e5484d;font-weight:600}
code,pre{display:block;font:600 17px/1.4 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-word;background:var(--bg);border-radius:12px;padding:14px;margin:0 0 14px;user-select:all;-webkit-user-select:all}pre{font-size:13px;font-weight:400}
.row{display:flex;gap:10px;margin-top:20px}button,.b{flex:1;display:block;width:100%;box-sizing:border-box;min-height:50px;padding:13px;border:0;border-radius:14px;text-align:center;text-decoration:none;font:600 17px/1.4 -apple-system,system-ui,"Segoe UI",sans-serif;background:var(--bg);color:var(--tx);cursor:pointer}
button.primary,.b.primary{background:var(--blue);color:#fff}button:active,.b:active{opacity:.7}.b+.b,button+.b{margin-top:10px}
</style></head><body><main>${inner}</main></body></html>`, { status, headers });
}

/**
 * Work the answer does not need, mostly pushes to the iPhone: with a request around it (requestEnv) it runs on after the answer,
 * so saving is as fast as the database. Without one (tests) it is awaited. Never fails.
 */
export function later(env, work) {
  const p = Promise.resolve(work).catch((e) => console.error('later', e));
  return env.after ? void env.after(p) : p;
}

/** `env` for one request or cron run: collects reads (gather) and knows how to go on after the answer (later). */
export const requestEnv = (env, ctx) => Object.assign(Object.create(env), { DB: gather(env.DB), after: (p) => ctx.waitUntil(p) });

/** Reads that are started at the same moment travel to the database as one batch: one round trip instead of one each, and only six may be open at a time. */
export function gather(DB) {
  let queue = null;
  const flush = async () => {
    const list = queue;
    queue = null;
    if (list.length > 1) {
      try {
        const out = await DB.batch(list.map((q) => q.stmt));
        list.forEach((q, i) => q.ok(out[i]));
        return;
      } catch { /* one of them failed, e.g. on a table that a deploy is just creating: each on its own, so that only that one fails */ }
    }
    for (const q of list) q.stmt.all().then(q.ok, q.no);
  };
  const read = (stmt) => new Promise((ok, no) => {
    if (!queue) { queue = []; queueMicrotask(flush); }
    queue.push({ stmt, ok, no });
  });
  const wrap = (stmt, isRead) => {
    const all = () => (isRead ? read(stmt) : stmt.all());
    return { stmt, isRead, all, first: async () => (await all()).results[0] ?? null, run: () => stmt.run(), bind: (...a) => wrap(stmt.bind(...a), isRead) };
  };
  return {
    prepare: (sql) => wrap(DB.prepare(sql), /^\s*SELECT\b/i.test(sql)),
    batch: (list) => (list.every((s) => s.isRead) ? Promise.all(list.map((s) => s.all())) : DB.batch(list.map((s) => s.stmt))),
  };
}
