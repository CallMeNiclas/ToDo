// Statistics and monthly "Wrapped".
// Aggregation runs in D1 (SQL GROUP BY) so the Worker stays far below its CPU limit. Completions are stored
// as UTC instants; local dates come from a CASE expression built from the time zone's offset changes
// (found with a handful of Intl calls instead of one per row).
import { localNow, offsetMin, zonedToUtc, addDays } from './time.js';
import { getSetting, setSetting, InputError } from './tasks.js';
import { habitStats, wrappedHabits } from './habits.js';

const DAY = 86400000;
const WD = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const monthName = (ym) => MONTHS[+ym.slice(5, 7) - 1];

/** Offset segments [{until(ms), off(min)}] between from and to. */
let segCache = null;
function segments(tz, fromMs, toMs) {
  const key = `${tz}|${Math.floor(fromMs / DAY)}|${Math.floor(toMs / DAY)}`;
  if (segCache?.key === key) return segCache.segs;
  const segs = [];
  const step = 20 * DAY;
  let cur = offsetMin(new Date(fromMs), tz);
  for (let t = fromMs; t < toMs; t += step) {
    const next = offsetMin(new Date(t + step), tz);
    if (next === cur) continue;
    let lo = t, hi = t + step; // binary search the change to 1 minute
    while (hi - lo > 60000) { const mid = Math.floor((lo + hi) / 2); if (offsetMin(new Date(mid), tz) === cur) lo = mid; else hi = mid; }
    segs.push({ until: hi, off: cur });
    cur = next;
  }
  segs.push({ until: Infinity, off: cur });
  segCache = { key, segs };
  return segs;
}
/** SQL expression for the local "YYYY-MM-DD HH:MM:SS" of a UTC ISO column (completed_at, ended_at). */
function localExpr(segs, col = 'completed_at') {
  if (segs.length === 1) return `datetime(${col}, '${segs[0].off >= 0 ? '+' : ''}${segs[0].off} minutes')`;
  const whens = segs.slice(0, -1).map((s) => `WHEN ${col} < '${new Date(s.until).toISOString()}' THEN '${s.off >= 0 ? '+' : ''}${s.off} minutes'`).join(' ');
  const last = segs.at(-1).off;
  return `datetime(${col}, CASE ${whens} ELSE '${last >= 0 ? '+' : ''}${last} minutes' END)`;
}
async function segsFor(env, fromIso, toIso) {
  const first = fromIso || (await env.DB.prepare(
    'SELECT MIN(f) AS f FROM (SELECT MIN(completed_at) AS f FROM completions UNION ALL SELECT MIN(ended_at) FROM focus_log)').first())?.f;
  const from = first ? Date.parse(first) - DAY : Date.now() - DAY;
  return segments(env.TIMEZONE, from, Date.parse(toIso || new Date().toISOString()) + DAY);
}
export const fmtDur = (sec) => {
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)} Std.${m % 60 ? ` ${m % 60} Min.` : ''}` : `${m} Min.`;
};
// Focus time per task or habit; the current title wins over the one logged (both can be renamed).
const FID = 'COALESCE(f.task_id, f.habit_id)';
const focusTasks = (cols = '') => `SELECT ${cols}${FID} AS id, COALESCE(MAX(t.title), MAX(h.name), MAX(f.title), 'Gelöschte Aufgabe') AS title,
  SUM(f.seconds) AS s, SUM(f.completed) AS r FROM focus_log f LEFT JOIN tasks t ON t.id = f.task_id LEFT JOIN habit_items h ON h.id = f.habit_id`;

async function projectNames(env) {
  const { results } = await env.DB.prepare('SELECT id, name, color, parent_id, is_main FROM projects').all();
  const byId = new Map(results.map((p) => [p.id, p]));
  const name = (id) => {
    if (!id) return 'Ohne Projekt';
    if (id === 'inbox') return 'Inbox';
    const p = byId.get(id);
    if (!p) return 'Gelöschtes Projekt';
    const a = p.parent_id ? byId.get(p.parent_id) : null;
    return a ? `${a.name} › ${p.name}` : p.name;
  };
  return { name, color: (id) => byId.get(id)?.color || '#8e8e93', area: (id) => { const p = byId.get(id); return p?.parent_id || (p?.is_main ? p.id : null); } };
}

/** All-time aggregates for the statistics page. */
export async function getStats(env) {
  const segs = await segsFor(env);
  const L = localExpr(segs), LF = localExpr(segs, 'f.ended_at');
  const [days, hours, months, fdays, ftasks, names, habits] = await Promise.all([
    env.DB.prepare(`SELECT substr(${L}, 1, 10) AS d, COUNT(*) AS n FROM completions GROUP BY d ORDER BY d`).all(),
    env.DB.prepare(`SELECT CAST(substr(${L}, 12, 2) AS INTEGER) AS h, COUNT(*) AS n FROM completions GROUP BY h`).all(),
    env.DB.prepare(`SELECT substr(${L}, 1, 7) AS m, project_id AS p, COUNT(*) AS n FROM completions GROUP BY m, p`).all(),
    env.DB.prepare(`SELECT substr(${LF}, 1, 10) AS d, SUM(seconds) AS s, SUM(completed) AS r FROM focus_log f GROUP BY d ORDER BY d`).all(),
    env.DB.prepare(`${focusTasks(`substr(${LF}, 1, 7) AS m, `)} GROUP BY m, ${FID}`).all(),
    projectNames(env),
    habitStats(env),
  ]);
  const hourArr = Array(24).fill(0);
  for (const r of hours.results) hourArr[r.h] = r.n;
  const m = {};
  const projects = {};
  for (const r of months.results) {
    (m[r.m] ||= { n: 0, p: {} }).n += r.n;
    const pid = r.p || '';
    m[r.m].p[pid] = (m[r.m].p[pid] || 0) + r.n;
    projects[pid] ||= { name: names.name(r.p), color: names.color(r.p) };
  }
  return {
    today: localNow(env.TIMEZONE).date, days: Object.fromEntries(days.results.map((r) => [r.d, r.n])), hours: hourArr, months: m, projects,
    // focus: seconds + finished rounds per local day, and per month × task
    focus: {
      days: Object.fromEntries(fdays.results.map((r) => [r.d, [r.s, r.r]])),
      tasks: ftasks.results.map((r) => ({ m: r.m, id: r.id, title: r.id ? r.title : 'Ohne Aufgabe', s: r.s, r: r.r })),
    },
    habits,
  };
}

/** Focus totals in minutes (for Claude). */
export function focusTotals(stats) {
  const t = stats.today;
  const weekStart = addDays(t, -((new Date(t + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const o = { today_min: 0, week_min: 0, month_min: 0, year_min: 0, total_min: 0, rounds_total: 0 };
  for (const [d, [s, r]] of Object.entries(stats.focus?.days || {})) {
    const m = s / 60;
    o.total_min += m; o.rounds_total += r;
    if (d === t) o.today_min += m;
    if (d >= weekStart && d <= t) o.week_min += m;
    if (d.slice(0, 7) === t.slice(0, 7)) o.month_min += m;
    if (d.slice(0, 4) === t.slice(0, 4)) o.year_min += m;
  }
  for (const k of Object.keys(o)) o[k] = Math.round(o[k]);
  return o;
}

/** Totals for Claude / quick numbers. */
export function totals(stats) {
  const t = stats.today;
  const wd = (new Date(t + 'T12:00:00Z').getUTCDay() + 6) % 7; // 0 = Monday
  const weekStart = addDays(t, -wd);
  let today = 0, week = 0, month = 0, year = 0, all = 0;
  for (const [d, n] of Object.entries(stats.days)) {
    all += n;
    if (d === t) today += n;
    if (d >= weekStart && d <= t) week += n;
    if (d.slice(0, 7) === t.slice(0, 7)) month += n;
    if (d.slice(0, 4) === t.slice(0, 4)) year += n;
  }
  return { today, week, month, year, all };
}

const prevMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
const nextMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };

/** Monthly review ("Wrapped") for "YYYY-MM". */
export async function getWrapped(env, ym) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym || '')) throw new InputError('Monat als YYYY-MM angeben');
  const tz = env.TIMEZONE;
  const today = localNow(tz).date;
  const from = zonedToUtc(ym + '-01', '00:00', tz).toISOString();
  const to = zonedToUtc(nextMonth(ym) + '-01', '00:00', tz).toISOString();
  const pFrom = zonedToUtc(prevMonth(ym) + '-01', '00:00', tz).toISOString();
  const segs = await segsFor(env, pFrom, to);
  const L = localExpr(segs), LF = localExpr(segs, 'f.ended_at');
  const W = 'completed_at >= ? AND completed_at < ?';
  const WF = 'f.ended_at >= ? AND f.ended_at < ?';
  const q = (sql, ...b) => env.DB.prepare(sql).bind(...b);
  const [days, hours, weekdays, projects, sums, prev, longest, first, fsum, fbest, ftasks, fprev] = await env.DB.batch([
    q(`SELECT substr(${L}, 1, 10) AS d, COUNT(*) AS n FROM completions WHERE ${W} GROUP BY d ORDER BY d`, from, to),
    q(`SELECT CAST(substr(${L}, 12, 2) AS INTEGER) AS h, COUNT(*) AS n FROM completions WHERE ${W} GROUP BY h`, from, to),
    q(`SELECT CAST(strftime('%w', ${L}) AS INTEGER) AS w, COUNT(*) AS n FROM completions WHERE ${W} GROUP BY w`, from, to),
    q(`SELECT project_id AS p, COUNT(*) AS n FROM completions WHERE ${W} GROUP BY p ORDER BY n DESC`, from, to),
    q(`SELECT COUNT(*) AS n, SUM(priority = 1) AS p1, SUM(recurring) AS rec, SUM(deadline IS NOT NULL) AS dl,
              SUM(deadline IS NOT NULL AND substr(${L}, 1, 10) <= deadline) AS dl_ok FROM completions WHERE ${W}`, from, to),
    q(`SELECT COUNT(*) AS n FROM completions WHERE ${W}`, pFrom, from),
    q(`SELECT title, CAST(julianday(completed_at) - julianday(task_created_at) AS INTEGER) AS age FROM completions
       WHERE ${W} AND recurring = 0 AND task_created_at IS NOT NULL ORDER BY age DESC LIMIT 1`, from, to),
    q(`SELECT title, ${L} AS at FROM completions WHERE ${W} ORDER BY completed_at LIMIT 1`, from, to),
    q(`SELECT COALESCE(SUM(seconds), 0) AS s, COALESCE(SUM(completed), 0) AS r, COUNT(DISTINCT substr(${LF}, 1, 10)) AS days FROM focus_log f WHERE ${WF}`, from, to),
    q(`SELECT substr(${LF}, 1, 10) AS d, SUM(seconds) AS s FROM focus_log f WHERE ${WF} GROUP BY d ORDER BY s DESC LIMIT 1`, from, to),
    q(`${focusTasks()} WHERE ${WF} AND ${FID} IS NOT NULL GROUP BY ${FID} ORDER BY s DESC LIMIT 3`, from, to),
    q(`SELECT COALESCE(SUM(seconds), 0) AS s FROM focus_log f WHERE ${WF}`, pFrom, from),
  ]);
  const [names, habits] = await Promise.all([projectNames(env), habitStats(env)]);
  const s = sums.results[0] || {};
  const total = s.n || 0;
  const dayList = days.results;
  const best = dayList.reduce((b, r) => (r.n > (b?.n || 0) ? r : b), null);
  // longest run of consecutive active days
  let run = 0, maxRun = 0, last = null;
  for (const r of dayList) { run = last && addDays(last, 1) === r.d ? run + 1 : 1; maxRun = Math.max(maxRun, run); last = r.d; }
  const hourArr = Array(24).fill(0);
  for (const r of hours.results) hourArr[r.h] = r.n;
  // busiest 2-hour window
  let peak = 0, peakH = 0;
  for (let h = 0; h < 24; h++) { const v = hourArr[h] + hourArr[(h + 1) % 24]; if (v > peak) { peak = v; peakH = h; } }
  const type = peakH >= 5 && peakH < 11 ? { label: 'Morgenmensch', emoji: '☀️' } : peakH >= 11 && peakH < 14 ? { label: 'Mittags-Macher', emoji: '🥪' }
    : peakH >= 14 && peakH < 18 ? { label: 'Nachmittags-Profi', emoji: '⚡️' } : peakH >= 18 && peakH < 23 ? { label: 'Abendmensch', emoji: '🌙' } : { label: 'Nachteule', emoji: '🦉' };
  const wdArr = Array(7).fill(0);
  for (const r of weekdays.results) wdArr[r.w] = r.n;
  const topWd = wdArr.indexOf(Math.max(...wdArr));
  const daysInMonth = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
  const elapsed = ym === today.slice(0, 7) ? +today.slice(8, 10) : daysInMonth;
  const fs = fsum.results[0] || {};
  const fb = fbest.results[0];
  const focus = fs.s > 0 ? {
    seconds: fs.s, rounds: fs.r, days: fs.days, prev_seconds: fprev.results[0]?.s || 0,
    best_day: fb ? { date: fb.d, weekday: WD[new Date(fb.d + 'T12:00:00Z').getUTCDay()], seconds: fb.s } : null,
    tasks: ftasks.results.map((r) => ({ title: r.title, seconds: r.s, rounds: r.r })),
  } : null;
  return {
    month: ym, name: monthName(ym), year: +ym.slice(0, 4), partial: ym >= today.slice(0, 7),
    total, prev: { month: prevMonth(ym), name: monthName(prevMonth(ym)), total: prev.results[0]?.n || 0 },
    days: Object.fromEntries(dayList.map((r) => [r.d, r.n])), days_in_month: daysInMonth, active_days: dayList.length, elapsed_days: elapsed,
    avg_per_day: elapsed ? Math.round((total / elapsed) * 10) / 10 : 0,
    best_day: best ? { date: best.d, weekday: WD[new Date(best.d + 'T12:00:00Z').getUTCDay()], n: best.n } : null,
    longest_run: maxRun,
    hours: hourArr, peak_hours: total ? { from: peakH, to: (peakH + 2) % 24 } : null, type: total ? type : null,
    weekdays: [1, 2, 3, 4, 5, 6, 0].map((w) => ({ day: WD[w], n: wdArr[w] })), top_weekday: total ? WD[topWd] : null,
    projects: projects.results.slice(0, 5).map((r) => ({ name: names.name(r.p), color: names.color(r.p), n: r.n, share: total ? Math.round((r.n / total) * 100) : 0 })),
    p1: s.p1 || 0, recurring: s.rec || 0, deadlines: { total: s.dl || 0, met: s.dl_ok || 0 },
    longest_wait: longest.results[0] && longest.results[0].age >= 7 ? longest.results[0] : null,
    first: first.results[0] ? { title: first.results[0].title, date: first.results[0].at.slice(0, 10) } : null,
    focus,
    habits: wrappedHabits(habits, ym, today),
  };
}

/** Cron: on the 1st of a month at 09:00 local time, announce last month's Wrapped (once). */
export async function maybeAnnounceWrapped(env, deliver, at = new Date()) {
  const now = localNow(env.TIMEZONE, at);
  if (!now.date.endsWith('-01') || now.time < '09:00') return;
  const ym = prevMonth(now.date.slice(0, 7));
  if ((await getSetting(env, 'wrapped_announced')) === ym) return;
  await setSetting(env, 'wrapped_announced', ym); // first: never announce twice, even if delivery is slow
  const from = zonedToUtc(ym + '-01', '00:00', env.TIMEZONE).toISOString();
  const to = zonedToUtc(now.date, '00:00', env.TIMEZONE).toISOString();
  const [{ results: [c] }, { results: [f] }] = await env.DB.batch([
    env.DB.prepare('SELECT COUNT(*) AS n FROM completions WHERE completed_at >= ? AND completed_at < ?').bind(from, to),
    env.DB.prepare('SELECT COALESCE(SUM(seconds), 0) AS s FROM focus_log WHERE ended_at >= ? AND ended_at < ?').bind(from, to),
  ]);
  const n = c.n, fs = f.s;
  if (!n && fs < 60) return;
  const parts = [`${n} Aufgabe${n === 1 ? '' : 'n'} erledigt`];
  if (fs >= 60) parts.push(`${fmtDur(fs)} fokussiert`);
  const res = await deliver(env, {
    title: `🎉 Dein NTD’s Wrapped für ${monthName(ym)}`,
    body: `${parts.join(' · ')} – tippe für deinen Monatsrückblick`,
    tag: 'wrapped-' + ym, path: '/#/wrapped/' + ym,
  });
  await env.DB.prepare('INSERT INTO push_log (title, devices, ok, detail) VALUES (?, ?, ?, ?)')
    .bind(`Wrapped ${monthName(ym)}`, res.devices, res.ok, res.errors.join(' · ').slice(0, 500)).run();
}
