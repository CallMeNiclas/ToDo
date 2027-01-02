// Clocked (Arbeitszeit-App, clocked/): Anmeldung und Abgleich des iPhones, Werkzeuge für Claude. Login und Konnektor: index.js.
// Das iPhone ist das Original. Es schickt geänderte Tage samt der Fassung (rev), auf der die Änderung beruht, und führt selbst zusammen,
// wenn Claude denselben Tag geändert hat (clocked/Core/Sync.swift). Der Server nimmt nur an, was auf seinem letzten Stand beruht.
import { InputError, uid } from './tasks.js';
import { getSession } from './auth.js';
import { apnsConfigured, apnsSend } from './apns.js';
import { b64url } from './push.js';
import { json, later, randomToken } from './util.js';
import { localNow, zonedToUtc, addDays, isoWeekday, DATE_RE, TIME_RE } from './time.js';
import * as R from './clocked-rules.js';

const TOPIC = 'de.callmeniclas.clocked';
const SHADES = 6; // Farben in clocked/Shared/Look.swift
const OFFICE = 'office';
const nowIso = () => new Date().toISOString();
const sha256 = async (s) => b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const fail = (text) => { throw new InputError(text); };

// ---------------------------------------------------------------- iPhone: Anmeldung
/** App öffnet das im Browserblatt: Google-Anmeldung wie bei NTD's, dann zurück zu clocked://auth. Nur die App kennt den passenden Prüfwert. */
export async function handleClockedAuth(request, env) {
  const url = new URL(request.url), challenge = url.searchParams.get('challenge') || '';
  if (url.pathname !== '/auth/clocked/start') return new Response('Not found', { status: 404 });
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return new Response('Ungültige Anfrage', { status: 400 });
  if (!(await getSession(request, env))) return Response.redirect(`${url.origin}/auth/login?next=${encodeURIComponent(url.pathname + url.search)}`, 302);
  const code = randomToken();
  await env.OAUTH_KV.put('clocked_code:' + code, challenge, { expirationTtl: 300 });
  return new Response(null, { status: 302, headers: { Location: `clocked://auth?code=${code}`, 'Cache-Control': 'no-store' } });
}

async function exchange(env, { code, verifier, name }) {
  if (typeof code !== 'string' || typeof verifier !== 'string') fail('Code fehlt');
  const challenge = await env.OAUTH_KV.get('clocked_code:' + code);
  if (!challenge) fail('Anmeldung abgelaufen. Bitte nochmal versuchen.');
  await env.OAUTH_KV.delete('clocked_code:' + code);
  if ((await sha256(verifier)) !== challenge) fail('Anmeldung ungültig');
  return { token: await addDevice(env, name) };
}
export async function addDevice(env, name) {
  const token = randomToken(32);
  await env.DB.prepare('INSERT INTO clocked_devices (id, token_hash, name, created_at) VALUES (?, ?, ?, ?)').bind(uid(), await sha256(token), String(name || 'iPhone').slice(0, 80), nowIso()).run();
  return token;
}
async function deviceOf(request, env) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer\s+([A-Za-z0-9_-]{20,200})$/);
  return m && env.DB.prepare('SELECT * FROM clocked_devices WHERE token_hash = ?').bind(await sha256(m[1])).first();
}

/** /api/clocked/*: nur mit dem Schlüssel der App, nie mit dem Cookie der Website */
export async function handleClockedApi(request, env) {
  const path = new URL(request.url).pathname.slice('/api/clocked'.length);
  if (request.method !== 'POST') return json({ error: 'not found' }, 404);
  try {
    const body = await request.json().catch(() => ({}));
    if (path === '/exchange') return json(await exchange(env, body), 201);
    const device = await deviceOf(request, env);
    if (!device) return json({ error: 'unauthorized' }, 401);
    if (path === '/sync') return json(await sync(env, device, body));
    if (path === '/leave') { // trennen: auf dem Server bleibt nichts zurück
      await env.DB.batch(['clocked_items', 'clocked_log', 'clocked_devices'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
      return json({ ok: true });
    }
    return json({ error: 'not found' }, 404);
  } catch (e) {
    if (e instanceof InputError) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: 'Serverfehler: ' + e.message }, 500);
  }
}

// ---------------------------------------------------------------- Abgleich
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const T0 = 946684800, T1 = 4102444800; // 2000 bis 2100
const validTz = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return typeof tz === 'string' && tz.length < 64; } catch { return false; } };

/** Nur bekannte Felder in fester Reihenfolge: so lassen sich zwei Fassungen als Text vergleichen. */
function cleanDay(d) {
  const ok = d && R.KINDS[d.kind] && int(d.away ?? 0, 0, 86400) && (d.pause == null || int(d.pause, 0, 1440)) && Array.isArray(d.blocks) && d.blocks.length <= 50
    && d.blocks.every((b) => typeof b.id === 'string' && b.id.length <= 64 && int(b.start, T0, T1) && (b.end == null || int(b.end, b.start, T1)) && typeof b.tag === 'string' && b.tag.length <= 64);
  if (!ok) fail('Tag nicht lesbar');
  return { kind: d.kind, away: d.away ?? 0, pause: d.pause ?? null, blocks: d.blocks.map((b) => ({ id: b.id, start: b.start, end: b.end ?? null, tag: b.tag, auto: b.auto === true })) };
}
const SWITCHES = ['remind', 'tellDay', 'tellWeek', 'autoIn', 'autoOut', 'shortAway'];
function cleanSettings(s) {
  const ok = s && int(s.contract, 0, 6000) && int(s.carry, -36e6, 36e6) && DATE_RE.test(s.start) && int(s.remindAt, 0, 1439) && SWITCHES.every((k) => typeof s[k] === 'boolean')
    && Array.isArray(s.tags) && s.tags.length <= 50 && s.tags.every((t) => typeof t.id === 'string' && t.id && t.id.length <= 64 && typeof t.name === 'string' && t.name.length <= 400 && int(t.color, 0, 99)); // nie kürzen: das iPhone hielte das für eine Änderung
  if (!ok) fail('Einstellungen nicht lesbar');
  return { contract: s.contract, carry: s.carry, start: s.start, tags: s.tags.map((t) => ({ id: t.id, name: t.name, color: t.color })), remindAt: s.remindAt, ...Object.fromEntries(SWITCHES.map((k) => [k, s[k]])) };
}
const clean = (key, data) => (key === 'settings' ? cleanSettings(data) : data == null ? null : cleanDay(data));

/**
 * Schreibt Zeilen, deren `base` noch die aktuelle Fassung ist; alle bekommen dieselbe neue Fassung. Ein Befehl, also nie halb.
 * all: nur schreiben, wenn es für jede Zeile stimmt (Claude). → Anzahl geschriebener Zeilen
 */
async function write(env, rows, by, { all = false, log = null } = {}) {
  if (!rows.length) return 0;
  const change = uid(), at = nowIso(), list = JSON.stringify(rows.map((r) => ({ key: r.key, base: r.base, data: r.data && JSON.stringify(r.data), before: r.before && JSON.stringify(r.before), text: r.text })));
  const from = "FROM json_each(?1) j LEFT JOIN clocked_items i ON i.key = j.value->>'key'";
  const stmts = [env.DB.prepare(`INSERT INTO clocked_items (key, data, rev, by, change, changed_at)
    SELECT j.value->>'key', j.value->>'data', (SELECT COALESCE(MAX(rev), 0) + 1 FROM clocked_items), ?2, ?3, ?4 ${from}
    WHERE COALESCE(i.rev, 0) = j.value->>'base' ${all ? `AND NOT EXISTS (SELECT 1 ${from} WHERE COALESCE(i.rev, 0) <> j.value->>'base')` : ''}
    ON CONFLICT(key) DO UPDATE SET data = excluded.data, rev = excluded.rev, by = excluded.by, change = excluded.change, changed_at = excluded.changed_at`).bind(list, by, change, at)];
  if (log) {
    stmts.push(env.DB.prepare(`INSERT INTO clocked_log (change, at, key, before, after, text)
      SELECT ?2, ?3, j.value->>'key', j.value->>'before', j.value->>'data', j.value->>'text' FROM json_each(?1) j WHERE EXISTS (SELECT 1 FROM clocked_items WHERE change = ?2)`).bind(list, change, at));
    stmts.push(env.DB.prepare('DELETE FROM clocked_log WHERE at < ?').bind(new Date(Date.now() - 90 * 86400e3).toISOString()));
  }
  const [r] = await env.DB.batch(stmts);
  if (log) log.change = change;
  return r.meta.changes;
}

async function sync(env, device, b) {
  const items = Array.isArray(b.items) ? b.items : [], since = int(b.since, 0, 1e12) ? b.since : 0;
  if (items.length > 2000) fail('Zu viel auf einmal');
  await write(env, items.map((x) => {
    if ((!DATE_RE.test(x.key) && x.key !== 'settings') || !int(x.base, 0, 1e12)) fail('Eintrag nicht lesbar');
    return { key: x.key, base: x.base, data: clean(x.key, x.key === 'settings' ? x.settings : x.day) };
  }), 'iphone');
  const c = { last_seen: nowIso() };
  if (validTz(b.tz)) c.tz = b.tz;
  if (b.app) c.app_version = String(b.app).slice(0, 40);
  if (/^[0-9a-f]{32,400}$/i.test(b.push || '')) { c.push_token = b.push.toLowerCase(); c.push_env = b.push_env === 'sandbox' ? 'sandbox' : 'production'; }
  const keys = Object.keys(c);
  const [, { results: rows }, { results: [top] }] = await env.DB.batch([
    env.DB.prepare(`UPDATE clocked_devices SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ?`).bind(...keys.map((k) => c[k]), device.id),
    env.DB.prepare('SELECT key, data, rev, by FROM clocked_items WHERE rev > ? ORDER BY rev, key').bind(since),
    env.DB.prepare('SELECT COALESCE(MAX(rev), 0) AS rev FROM clocked_items'),
  ]);
  return { rev: top.rev, items: rows.map((r) => ({ key: r.key, rev: r.rev, by: r.by, [r.key === 'settings' ? 'settings' : 'day']: r.data && JSON.parse(r.data) })) };
}

/** Der ganze Stand für Claude. `today`, Uhrzeiten und Tage gelten in der Zeitzone, in der das iPhone zuletzt war. */
async function load(env) {
  const [{ results: rows }, { results: devices }] = await env.DB.batch([
    env.DB.prepare('SELECT key, data, rev FROM clocked_items'),
    env.DB.prepare('SELECT * FROM clocked_devices ORDER BY COALESCE(last_seen, created_at) DESC'),
  ]);
  const s = { settings: null, days: {}, revs: {}, device: devices[0], tz: devices[0]?.tz || env.TIMEZONE, now: Math.floor(Date.now() / 1000) };
  for (const r of rows) {
    s.revs[r.key] = r.rev;
    if (r.key === 'settings') s.settings = JSON.parse(r.data); else if (r.data) s.days[r.key] = JSON.parse(r.data);
  }
  if (!s.settings || !s.device) fail('Clocked ist noch nicht verbunden. Nic öffnet dafür in der App Einstellungen → Claude → Verbinden.');
  s.today = localNow(s.tz).date;
  return s;
}

// ---------------------------------------------------------------- Ausgabe
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const weekday = (k) => DAYS[isoWeekday(k) - 1];
const long = (k) => `${weekday(k).slice(0, 2)}, ${+k.slice(8)}. ${MONTHS[+k.slice(5, 7) - 1]}`;
const hm = (s) => { const m = Math.floor(Math.abs(s) / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const signed = (s) => (Math.abs(s) < 60 ? '0:00' : (s < 0 ? '-' : '+') + hm(s));
const clock = (s, t) => localNow(s.tz, new Date(t * 1000)).time;
const stamp = (s, t) => { const x = localNow(s.tz, new Date(t * 1000)); return `${x.date} ${x.time}`; };
const tagName = (s, id) => s.settings.tags.find((t) => t.id === id)?.name || 'Ohne Tag';
const sortedBlocks = (d) => [...d.blocks].sort((a, b) => a.start - b.start);

function dayView(s, key) {
  const d = s.days[key], x = R.sum(s, key, s.now), free = R.holiday(key);
  return {
    date: key, weekday: weekday(key), ...(free && { holiday: free }), ...(R.isWeekend(key) && { weekend: true }),
    kind: d ? R.KINDS[d.kind] : 'kein Eintrag',
    ...(R.hasWork(d) && {
      times: sortedBlocks(d).map((b) => ({ from: clock(s, b.start), to: b.end == null ? 'läuft' : clock(s, b.end), ...(b.end != null && localNow(s.tz, new Date(b.end * 1000)).date > key && { to_next_day: true }), tag: tagName(s, b.tag), ...(b.auto && { auto: true }) })),
      present: hm(x.gross), break: hm(x.pause), ...(d.pause != null && { break_by_hand: true }),
    }),
    worked: hm(x.net), ...(x.credited && { credited: true }), target: hm(x.target), difference: signed(R.counted(s, key, s.now, s.today)),
  };
}
function totalView(s, keys) {
  const t = R.total(s, keys, s.now, s.today);
  return { worked: hm(t.net), target: hm(t.target), difference: signed(t.diff), ...(t.weekend && { weekend_overtime: hm(t.weekend) }), break: hm(t.pause) };
}
const sums = (s) => ({ week: { no: R.weekNo(s.today), ...totalView(s, R.weekDays(s.today)) }, month: totalView(s, R.monthDays(s.today)), hours_account: signed(R.account(s, s.now, s.today)) });
function settingsView(s) {
  const x = s.settings, at = `${String(Math.floor(x.remindAt / 60)).padStart(2, '0')}:${String(x.remindAt % 60).padStart(2, '0')}`;
  return {
    contract_hours: x.contract / 60, daily_target: hm(x.contract * 12), start: x.start, account_on_start: signed(x.carry), tags: x.tags.map((t) => t.name),
    reminder: x.remind ? at : 'aus', notify_day_target: x.tellDay, notify_week_target: x.tellWeek, auto_clock_in: x.autoIn, auto_clock_out: x.autoOut, short_absence_is_break: x.shortAway,
  };
}
function runningView(s) {
  const key = R.openKey(s);
  if (!key) return null;
  const d = s.days[key], b = d.blocks.find((x) => x.end == null), x = R.sum(s, key, s.now), done = R.doneAt(s, key, s.now), week = R.weekDoneAt(s, key, s.now, s.today);
  return {
    date: key, since: clock(s, b.start), tag: tagName(s, b.tag), worked: hm(x.net), break: hm(x.pause),
    ...(done == null ? (x.target ? {} : { note: 'Heute kein Soll, alles sind Überstunden' }) : done > s.now ? { remaining: hm(done - s.now + (s.now % 60)), done_at: clock(s, done) } : { overtime: signed(x.diff), done_at: clock(s, done) }),
    ...(week && { week_target_at: clock(s, week) }),
  };
}
/** Ein Tag in einer Zeile, für Mitteilung und Protokoll */
function line(s, key, d) {
  if (!d) return `${long(key)}: geleert`;
  if (d.kind !== 'work') return `${long(key)}: ${R.KINDS[d.kind]}`;
  return `${long(key)}: ${sortedBlocks(d).map((b) => (b.end == null ? `seit ${clock(s, b.start)}` : `${clock(s, b.start)} bis ${clock(s, b.end)}`) + (b.tag === 'office' ? '' : ` ${tagName(s, b.tag)}`)).join(', ')}${d.pause != null ? `, ${d.pause} Min. Pause` : ''}`;
}

// ---------------------------------------------------------------- Änderungen
/**
 * fn(Stand) ändert s.days und s.settings. Geschrieben wird nur, wenn seit dem Lesen nichts dazwischenkam, sonst noch einmal von vorn.
 * Danach erfährt es das iPhone. → { s, keys, change, iphone }
 */
async function edit(env, fn, title = 'Von Claude geändert') {
  for (let n = 0; n < 4; n++) {
    const s = await load(env), old = { settings: structuredClone(s.settings), days: structuredClone(s.days) };
    const extra = (await fn(s)) || {};
    const rows = [...new Set([...Object.keys(old.days), ...Object.keys(s.days)])].map((key) => ({ key, before: old.days[key] || null, data: clean(key, s.days[key] || null) }));
    rows.push({ key: 'settings', before: old.settings, data: clean('settings', s.settings) });
    const put = rows.filter((r) => JSON.stringify(r.before && clean(r.key, r.before)) !== JSON.stringify(r.data)).sort((a, b) => a.key.localeCompare(b.key))
      .map((r) => ({ ...r, base: s.revs[r.key] || 0, text: r.key === 'settings' ? settingsLine(old.settings, r.data) : line(s, r.key, r.data) }));
    if (!put.length) return { s, extra, keys: [], change: null, iphone: 'nichts zu ändern, war schon so' };
    const log = {};
    if (!(await write(env, put, 'claude', { all: true, log }))) continue;
    const keys = put.map((r) => r.key).filter((k) => k !== 'settings');
    const push = s.device.push_token && apnsConfigured(env);
    if (push) await later(env, notify(env, title, put.map((r) => r.text), keys[0]));
    return { s, extra, keys, change: log.change, iphone: push ? 'bekommt die Änderung gleich' : 'holt die Änderung beim nächsten Öffnen der App' };
  }
  return fail('Das iPhone gleicht gerade ab. Bitte gleich noch einmal versuchen.');
}
function settingsLine(a, b) {
  const was = settingsView({ settings: a }), is = settingsView({ settings: b });
  const names = { contract_hours: 'Wochenstunden', start: 'Start', account_on_start: 'Stundenkonto am Start', tags: 'Tags', reminder: 'Erinnerung', notify_day_target: 'Meldung Tagessoll', notify_week_target: 'Meldung Wochensoll', auto_clock_in: 'Automatisch einstempeln', auto_clock_out: 'Automatisch ausstempeln', short_absence_is_break: 'Kurz weg als Pause' };
  const say = (v) => (v === true ? 'an' : v === false ? 'aus' : Array.isArray(v) ? v.join(', ') : typeof v === 'number' ? String(v).replace('.', ',') : v);
  return Object.keys(names).filter((k) => JSON.stringify(was[k]) !== JSON.stringify(is[k])).map((k) => `${names[k]}: ${say(is[k])}`).join(', ') || 'Einstellungen geändert';
}

/** Leise Mitteilung, die zugleich die App im Hintergrund weckt: dort laufen dann Abgleich, Live-Aktivität und Widgets. */
async function notify(env, title, lines, day) {
  const body = lines.slice(0, 3).join('\n') + (lines.length > 3 ? `\nund ${lines.length - 3} weitere` : '');
  const payload = { aps: { alert: { title, body }, 'content-available': 1, 'interruption-level': 'passive', 'thread-id': 'claude' }, claude: 1, ...(day && { day }) };
  const { results } = await env.DB.prepare('SELECT id, push_token, push_env FROM clocked_devices WHERE push_token IS NOT NULL').all();
  for (const d of results) {
    const r = await apnsSend(env, d.push_token, { topic: TOPIC, payload, sandbox: d.push_env === 'sandbox', expiration: Math.floor(Date.now() / 1000) + 86400 });
    await env.DB.prepare(`UPDATE clocked_devices SET push_error = ?${r.gone ? ', push_token = NULL' : ''} WHERE id = ?`).bind(r.ok ? null : `${nowIso()} HTTP ${r.status} ${r.reason || ''}`.trim(), d.id).run();
  }
}

// ---------- Eingaben ----------
const day = (v, name = 'date') => (typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v + 'T00:00:00Z').toISOString().startsWith(v) ? v : fail(`${name}: Datum als YYYY-MM-DD`));
const at = (s, key, time) => (TIME_RE.test(time) ? Math.floor(zonedToUtc(key, time, s.tz).getTime() / 1000) : fail(`„${time}“ ist keine Uhrzeit (HH:MM)`));
/** Ende: liegt die Uhrzeit vor dem Beginn, ist der nächste Morgen gemeint (wie in der App). */
const endAt = (s, key, time, start) => { const t = at(s, key, time); return t === start ? fail('Beginn und Ende sind gleich.') : t > start ? t : at(s, addDays(key, 1), time); };
function tagId(s, name) {
  const n = String(name).trim().toLowerCase();
  return (s.settings.tags.find((t) => t.name.toLowerCase() === n || t.id === name) || fail(`Den Tag „${name}“ gibt es nicht. Vorhanden: ${s.settings.tags.map((t) => t.name).join(', ')}.`)).id;
}
function counts(s, key) { return key >= s.settings.start ? key : fail(`Clocked zählt erst ab ${s.settings.start}. Der ${key} liegt davor.`); }
/** Dieselben Regeln wie im Blatt „Zeiten ändern“ der App */
function checkDay(s, key, d) {
  const b = sortedBlocks(d), open = b.filter((x) => x.end == null);
  for (const [i, x] of b.entries()) {
    if (x.end != null && x.end <= x.start) fail(`${key}: Das Ende liegt nicht nach dem Beginn.`);
    if (b[i + 1] && (x.end ?? Infinity) > b[i + 1].start) fail(`${key}: Die Zeiten überschneiden sich.`);
  }
  if (!open.length) return d;
  if (open[0].start > s.now) fail('Der Beginn liegt in der Zukunft.');
  if (key !== s.today && !s.days[key]?.blocks.some((x) => x.id === open[0].id && x.end == null)) fail(`${key}: Für vergangene Tage fehlt das Ende.`);
  const other = R.openKey(s);
  if (other && other !== key) fail(`Die Uhr läuft noch vom ${other}. Erst dort ausstempeln.`);
  return d;
}
const newBlock = (start, end, tag) => ({ id: crypto.randomUUID().toUpperCase(), start, end, tag, auto: false });

function changeDay(s, x) {
  const key = counts(s, day(x.date)), old = s.days[key], touches = ['from', 'to', 'tag', 'times', 'break_min'].filter((k) => x[k] !== undefined);
  if (x.clear) return void delete s.days[key];
  if (x.kind && x.kind !== 'work') {
    if (!R.KINDS[x.kind]) fail('kind: work, vacation, sick oder off');
    if (touches.length) fail(`${key}: Bei ${R.KINDS[x.kind]} gibt es keine Zeiten.`);
    s.days[key] = { kind: x.kind, away: 0, pause: null, blocks: [] };
    return undefined;
  }
  if (!touches.length) fail(`${key}: Was soll sich ändern?`);
  const d = old?.kind === 'work' ? structuredClone(old) : { kind: 'work', away: 0, pause: null, blocks: [] };
  d.blocks = sortedBlocks(d);
  if (x.times !== undefined) {
    if (x.from !== undefined || x.to !== undefined) fail('Entweder times oder from/to.');
    if (!Array.isArray(x.times) || !x.times.length) fail('times braucht mindestens eine Zeit. Zum Leeren clear nehmen.');
    const had = d.blocks;
    d.away = 0;
    d.blocks = x.times.map((t, i) => {
      const start = at(s, key, t.from), end = t.to == null ? null : endAt(s, key, t.to, start);
      const same = had.find((b) => b.start === start) || (had.length === x.times.length ? had[i] : null); // dieselbe Zeit bleibt dieselbe, damit das iPhone sie zuordnen kann
      return { ...(same || newBlock(start, end, OFFICE)), start, end, ...(t.tag && { tag: tagId(s, t.tag) }) };
    });
  } else if (!d.blocks.length) {
    if (!x.from) fail(`${key}: Da gibt es noch keine Zeit, also braucht es from${key === s.today ? '' : ' und to'}.`);
    const start = at(s, key, x.from);
    d.blocks = [newBlock(start, x.to ? endAt(s, key, x.to, start) : null, OFFICE)];
  } else {
    const first = d.blocks[0], last = d.blocks.at(-1);
    if (x.from !== undefined) first.start = at(s, key, x.from);
    if (x.to !== undefined) last.end = x.to === null ? null : endAt(s, key, x.to, last.start);
  }
  if (x.tag) { const id = tagId(s, x.tag); for (const b of d.blocks) b.tag = id; }
  if (x.break_min !== undefined) d.pause = x.break_min === null ? null : int(x.break_min, 0, 240) ? x.break_min : fail('break_min: 0 bis 240 oder null für automatisch');
  s.days[key] = checkDay(s, key, d);
}

function stampNow(s, { action, time, tag }) {
  const minute = s.now - (s.now % 60), running = R.openKey(s);
  if (action === 'in') {
    if (running) fail(`Die Uhr läuft schon seit ${stamp(s, s.days[running].blocks.find((b) => b.end == null).start)}.`);
    const start = time ? at(s, s.today, time) : minute, old = s.days[counts(s, s.today)], d = old?.kind === 'work' ? old : { kind: 'work', away: 0, pause: null, blocks: [] };
    d.blocks.push(newBlock(start, null, tag ? tagId(s, tag) : OFFICE));
    s.days[s.today] = checkDay(s, s.today, d);
    return s.today;
  }
  if (action !== 'out') fail('action: in oder out');
  if (!running) fail('Es läuft gerade nichts. Zeiten eines Tages ändert update_days.');
  const b = s.days[running].blocks.find((x) => x.end == null);
  let end = time ? at(s, s.today, time) : Math.max(minute, b.start);
  if (time && end > s.now) end = at(s, addDays(s.today, -1), time); // „um 23 Uhr“, gesagt kurz nach Mitternacht
  if (time && end <= b.start) fail(`Eingestempelt ist seit ${stamp(s, b.start)}, das Ende muss danach liegen und darf nicht in der Zukunft sein.`);
  b.end = end;
  if (tag) b.tag = tagId(s, tag);
  return running;
}

function setSettings(s, a) {
  const x = s.settings;
  if (a.contract_hours !== undefined) x.contract = Number.isFinite(a.contract_hours) && a.contract_hours >= 1 && a.contract_hours <= 60 ? Math.round(a.contract_hours * 60) : fail('contract_hours: 1 bis 60');
  if (a.account_on_start !== undefined) {
    const m = String(a.account_on_start).trim().match(/^([+\-−]?)(\d{1,4}):([0-5]\d)$/) || fail('account_on_start: Stunden und Minuten mit Vorzeichen, z. B. -12:30');
    x.carry = (+m[2] * 3600 + +m[3] * 60) * (m[1] && m[1] !== '+' ? -1 : 1);
  }
  if (a.start !== undefined) x.start = day(a.start, 'start');
  if (a.reminder !== undefined) {
    x.remind = a.reminder !== null;
    if (x.remind) x.remindAt = TIME_RE.test(a.reminder) ? +a.reminder.slice(0, 2) * 60 + +a.reminder.slice(3) : fail('reminder: HH:MM oder null für aus');
  }
  for (const [k, to] of Object.entries({ notify_day_target: 'tellDay', notify_week_target: 'tellWeek', auto_clock_in: 'autoIn', auto_clock_out: 'autoOut', short_absence_is_break: 'shortAway' })) if (typeof a[k] === 'boolean') x[to] = a[k];
  if (a.add_tag !== undefined) {
    const name = String(a.add_tag).trim().slice(0, 60) || fail('add_tag: Name fehlt');
    if (x.tags.some((t) => t.name.toLowerCase() === name.toLowerCase())) fail(`Den Tag „${name}“ gibt es schon.`);
    const used = new Set(x.tags.map((t) => t.color));
    x.tags.push({ id: crypto.randomUUID().toUpperCase(), name, color: Array.from({ length: SHADES }, (_, i) => i).find((i) => !used.has(i)) ?? x.tags.length % SHADES });
  }
  if (a.rename_tag !== undefined) {
    const id = tagId(s, a.rename_tag?.tag);
    x.tags.find((t) => t.id === id).name = String(a.rename_tag.name || '').trim().slice(0, 60) || fail('rename_tag: neuer Name fehlt');
  }
}

// ---------------------------------------------------------------- Werkzeuge für Claude
const D = { type: 'string', description: 'YYYY-MM-DD' };
const TOOLS = [
  { name: 'get_overview', description: 'Stand jetzt: läuft die Uhr, seit wann, gearbeitet, Pause, Restzeit und Feierabend; dazu heute, diese Woche, dieser Monat, das Stundenkonto, die Einstellungen und wann das iPhone zuletzt abgeglichen hat. Guter Startpunkt.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  { name: 'get_days', description: 'Tage mit Zeiten, Pause, Arbeitszeit, Soll und Differenz, dazu die Summe. Ohne Angabe die laufende Woche, höchstens 62 Tage. Für längere Zeiträume get_stats.', inputSchema: { type: 'object', properties: { from: D, to: D } }, annotations: { readOnlyHint: true } },
  { name: 'get_stats', description: 'Auswertung eines Zeitraums (ohne Angabe: dieser Monat, höchstens 2 Jahre): Summen je Monat und Woche, Wochenend-Überstunden, Stunden je Tag (Büro, Homeoffice …), üblicher Beginn und Feierabend, längster Tag, Urlaubs-, Krank- und freie Tage.', inputSchema: { type: 'object', properties: { from: D, to: D } }, annotations: { readOnlyHint: true } },
  { name: 'clock', description: 'Jetzt ein- oder ausstempeln, oder zu einer Uhrzeit, die heute schon war. Nur auf Nics Ansage.', inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['in', 'out'] }, time: { type: 'string', description: 'HH:MM, ohne Angabe jetzt' }, tag: { type: 'string', description: 'Büro (Standard), Homeoffice, Dienstreise oder ein eigener Tag' } }, required: ['action'] } },
  {
    name: 'update_days',
    description: 'Zeiten eines oder mehrerer Tage eintragen oder ändern. Nur angegebene Felder ändern sich. from/to verschieben Beginn und Feierabend des Tages (oder legen ihn an), times ersetzt alle Zeiten eines Tages mit mehreren Abschnitten. Die Pause wird automatisch abgezogen, break_min nur setzen, wenn Nic eine andere nennt. Nur auf Nics Ansage; bei unklarem Datum oder unklarer Uhrzeit vorher nachfragen.',
    inputSchema: {
      type: 'object',
      properties: {
        days: {
          type: 'array', minItems: 1, maxItems: 62,
          items: {
            type: 'object',
            properties: {
              date: D,
              from: { type: 'string', description: 'Beginn HH:MM' },
              to: { type: ['string', 'null'], description: 'Feierabend HH:MM. Vor dem Beginn = am nächsten Morgen. null = läuft noch (nur heute).' },
              tag: { type: 'string', description: 'Büro, Homeoffice, Dienstreise … für den ganzen Tag' },
              times: { type: 'array', items: { type: 'object', properties: { from: { type: 'string' }, to: { type: ['string', 'null'] }, tag: { type: 'string' } }, required: ['from'] } },
              break_min: { type: ['integer', 'null'], description: 'Pause in Minuten von Hand, null = wieder automatisch' },
              kind: { type: 'string', enum: ['work', 'vacation', 'sick', 'off'], description: 'Urlaub, Krank und Frei ersetzen die Zeiten des Tages' },
              clear: { type: 'boolean', description: 'true = Tag leeren' },
            },
            required: ['date'],
          },
        },
      },
      required: ['days'],
    },
  },
  { name: 'add_absence', description: 'Urlaub, Krank oder Frei für einen Zeitraum. Trifft nur Arbeitstage: Wochenenden, NRW-Feiertage und Tage mit Arbeitszeit bleiben, wie sie sind. Urlaub und Krank werden mit dem Soll gutgeschrieben, Frei geht von den Überstunden ab. none nimmt Urlaub, Krank und Frei wieder heraus.', inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['vacation', 'sick', 'off', 'none'] }, from: D, to: { ...D, description: 'Letzter Tag YYYY-MM-DD, ohne Angabe nur der eine' } }, required: ['kind', 'from'] } },
  {
    name: 'update_settings',
    description: 'Einstellungen ändern, nur auf Nics ausdrücklichen Wunsch. Wochenstunden, Start und Stundenkonto am Start gelten rückwirkend für alles seit dem Start. Die Firmenadresse lässt sich nur in der App ändern.',
    inputSchema: {
      type: 'object',
      properties: {
        contract_hours: { type: 'number', description: 'Wochenstunden laut Vertrag, z. B. 38.5' },
        account_on_start: { type: 'string', description: 'Stundenkonto am Starttag mit Vorzeichen, z. B. -12:30' }, start: { ...D, description: 'Ab hier zählt Clocked' },
        reminder: { type: ['string', 'null'], description: 'Erinnerung Mo bis Fr, wenn noch nicht eingestempelt ist: HH:MM oder null für aus' },
        notify_day_target: { type: 'boolean' }, notify_week_target: { type: 'boolean' }, auto_clock_in: { type: 'boolean' }, auto_clock_out: { type: 'boolean' }, short_absence_is_break: { type: 'boolean', description: 'Bis 45 Min. weg: Tag läuft weiter, zählt als Pause' },
        add_tag: { type: 'string', description: 'Name eines neuen Tags' }, rename_tag: { type: 'object', properties: { tag: { type: 'string' }, name: { type: 'string' } }, required: ['tag', 'name'] },
      },
    },
  },
  { name: 'get_changes', description: 'Was Claude zuletzt geändert hat (90 Tage), mit Nummer zum Zurücknehmen.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', default: 20 } } }, annotations: { readOnlyHint: true } },
  { name: 'undo_change', description: 'Eine Änderung von Claude zurücknehmen, ohne Nummer die letzte. Geht nur, solange der Tag danach nicht noch einmal geändert wurde.', inputSchema: { type: 'object', properties: { change_id: { type: 'string' } } } },
];

const done = ({ s, keys, change, iphone, extra }) => ({ ...(change && { change_id: change }), days: keys.slice(0, 62).map((k) => dayView(s, k)), ...extra, ...sums(s), iphone });

function stats(s, from, to) {
  const keys = R.range(from, to), part = (name, groups) => [...groups].map(([k, list]) => ({ [name]: k, ...totalView(s, list) }));
  const group = (f) => { const m = new Map(); for (const k of keys) { const g = f(k); m.set(g, [...(m.get(g) || []), k]); } return m; };
  const worked = keys.filter((k) => R.hasWork(s.days[k]) && !R.isRunning(s.days[k])), minutes = (k, t) => Math.round((t - at(s, k, '00:00')) / 60);
  const mean = (l) => { const m = Math.round(l.reduce((a, b) => a + b, 0) / l.length); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const usual = (list) => ({ from: mean(list.map((k) => minutes(k, sortedBlocks(s.days[k])[0].start))), to: mean(list.map((k) => minutes(k, Math.max(...s.days[k].blocks.map((b) => b.end))))) });
  const best = worked.reduce((a, k) => (!a || R.sum(s, k, s.now).net > R.sum(s, a, s.now).net ? k : a), null), kind = (x) => keys.filter((k) => s.days[k]?.kind === x).length;
  return {
    from, to, total: totalView(s, keys), hours_account_now: signed(R.account(s, s.now, s.today)),
    ...(keys.length > 31 && { months: part('month', group((k) => k.slice(0, 7))) }), ...(keys.length <= 100 && { weeks: part('week', group((k) => `KW ${R.weekNo(k)}`)) }),
    by_tag: Object.fromEntries(Object.entries(R.split(s, keys, s.now)).map(([id, n]) => [tagName(s, id), hm(n)])),
    days_worked: worked.length, vacation_days: kind('vacation'), sick_days: kind('sick'), days_off: kind('off'),
    ...(worked.length && { usual: usual(worked), usual_by_weekday: Object.fromEntries(DAYS.map((n, i) => [n, worked.filter((k) => isoWeekday(k) === i + 1)]).filter(([, l]) => l.length).map(([n, l]) => [n, usual(l)])), longest_day: { date: best, worked: hm(R.sum(s, best, s.now).net) } }),
  };
}

async function call(env, name, a = {}) {
  const span = (s, from, to, max) => {
    const f = day(a.from || from(s), 'from'), t = day(a.to || (a.from && !to ? a.from : to(s)), 'to');
    if (t < f) fail('to liegt vor from');
    return R.range(f, t).length > max ? fail(`Höchstens ${max} Tage auf einmal`) : [f, t];
  };
  switch (name) {
    case 'get_overview': {
      const s = await load(env), d = s.device;
      return { now: stamp(s, s.now), running: runningView(s), today: dayView(s, s.today), ...sums(s), settings: settingsView(s), iphone: { last_sync: d.last_seen ? stamp(s, Date.parse(d.last_seen) / 1000) : null, app: d.app_version, ...(d.push_error && { push_error: d.push_error }) } };
    }
    case 'get_days': {
      const s = await load(env), [f, t] = span(s, () => R.monday(a.to || s.today), () => addDays(a.from ? R.monday(a.from) : R.monday(s.today), 6), 62), keys = R.range(f, t);
      return { today: s.today, days: keys.map((k) => dayView(s, k)), total: totalView(s, keys), hours_account_now: signed(R.account(s, s.now, s.today)) };
    }
    case 'get_stats': {
      const s = await load(env), month = (k) => R.monthDays(k), [f, t] = span(s, () => month(a.to || s.today)[0], () => month(a.from || s.today).at(-1), 732);
      return stats(s, f, t);
    }
    case 'clock': return done(await edit(env, (s) => void stampNow(s, a)));
    case 'update_days': {
      if (!Array.isArray(a.days) || !a.days.length || a.days.length > 62) fail('days: 1 bis 62 Tage');
      if (new Set(a.days.map((x) => x?.date)).size < a.days.length) fail('Jeden Tag nur einmal angeben, mehrere Zeiten in times.');
      return done(await edit(env, (s) => {
        for (const x of a.days) changeDay(s, x);
        const much = a.days.map((x) => x.date).filter((k) => s.days[k]?.blocks.some((b) => b.end - b.start > 14 * 3600));
        return much.length ? { check: `Über 14 Stunden am Stück, stimmt das? ${much.join(', ')}` } : {};
      }));
    }
    case 'add_absence': {
      if (a.kind !== 'none' && (!R.KINDS[a.kind] || a.kind === 'work')) fail('kind: vacation, sick, off oder none');
      const from = day(a.from, 'from'), to = day(a.to || a.from, 'to'), keys = to < from ? fail('to liegt vor from') : R.range(from, to);
      if (keys.length > 366) fail('Höchstens ein Jahr auf einmal');
      return done(await edit(env, (s) => {
        counts(s, from);
        const left = [];
        for (const k of keys) {
          if (R.target(s, k) === 0) continue;
          if (R.hasWork(s.days[k])) left.push(k);
          else if (a.kind === 'none') delete s.days[k];
          else s.days[k] = { kind: a.kind, away: 0, pause: null, blocks: [] };
        }
        return left.length ? { left_as_worked: left } : {};
      }));
    }
    case 'update_settings': {
      const r = await edit(env, (s) => void setSettings(s, a));
      return { ...(r.change && { change_id: r.change }), settings: settingsView(r.s), ...sums(r.s), iphone: r.iphone };
    }
    case 'get_changes': {
      const s = await load(env), { results } = await env.DB.prepare('SELECT change, MIN(at) AS at, MAX(id) AS id, GROUP_CONCAT(text, char(10)) AS text FROM clocked_log GROUP BY change ORDER BY id DESC LIMIT ?').bind(int(a.limit, 1, 100) ? a.limit : 20).all();
      return { changes: results.map((r) => ({ change_id: r.change, at: stamp(s, Date.parse(r.at) / 1000), what: r.text.split('\n').slice(0, 20) })) };
    }
    case 'undo_change': {
      const { results } = await env.DB.prepare('SELECT * FROM clocked_log WHERE change = COALESCE(?, (SELECT change FROM clocked_log ORDER BY id DESC LIMIT 1))').bind(a.change_id || null).all();
      if (!results.length) fail('Diese Änderung gibt es nicht (mehr).');
      return done(await edit(env, (s) => {
        const text = (v) => JSON.stringify(v || null);
        const left = results.map((r) => ({ key: r.key, before: r.before && JSON.parse(r.before), after: r.after && JSON.parse(r.after), is: r.key === 'settings' ? s.settings : s.days[r.key] })).filter((r) => text(r.is) !== text(r.before));
        if (!left.length) fail('Diese Änderung ist schon zurückgenommen.');
        for (const { key, before, after, is } of left) {
          if (text(is) !== text(after)) fail(`${key === 'settings' ? 'Die Einstellungen wurden' : `Der ${key} wurde`} danach noch einmal geändert. Davor stand dort: ${key === 'settings' ? settingsLine(s.settings, before) : line(s, key, before)}. Bitte gezielt ändern.`);
          if (key === 'settings') s.settings = before; else if (before) s.days[key] = before; else delete s.days[key];
        }
      }, 'Von Claude zurückgenommen'));
    }
    default: return undefined;
  }
}

/** Beschreibung des Konnektors für mcp.js */
export const CLOCKED = {
  info: { name: 'clocked', title: 'Clocked – Nics Arbeitszeit', version: '1.0.0' },
  instructions: 'Arbeitszeit-App von Nic auf dem iPhone. Zum Nachsehen mit get_overview oder get_days starten. Eintragen und ändern nur auf seine Ansage, danach kurz sagen, was jetzt dort steht. Uhrzeiten HH:MM und Tage gelten am Ort des iPhones. Pausen zieht Clocked selbst ab: werktags 30 Min. nach 6 Std., 60 nach 8, 90 nach 12, am Wochenende höchstens 30. Samstag, Sonntag und NRW-Feiertage haben kein Soll, alles dort sind Überstunden. hours_account ist das Stundenkonto, Minus heißt Minusstunden. Zeiten sind Stunden:Minuten, nicht Dezimalzahlen. Ein Versehen nimmt undo_change zurück.',
  tools: TOOLS,
  call,
};
