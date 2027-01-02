// Clocked: Pausen, Soll, Überstunden und Stundenkonto. Dieselben Regeln wie clocked/Core/Rules.swift, damit Claude dieselben Zahlen nennt wie die App.
// Wer hier etwas ändert, ändert es auch dort: clocked/ci/tests/faelle.json hält beide Seiten zusammen (scripts/test-clocked.mjs und der Swift-Test).
// Stand: { settings: { contract (Min. je Woche), carry (Sek.), start, tags … }, days: { '2027-01-04': { kind, away, pause, blocks: [{ id, start, end, tag, auto }] } } }, Zeiten in Unix-Sekunden.
import { addDays, isoWeekday } from './time.js';

export const KINDS = { work: 'Arbeit', vacation: 'Urlaub', sick: 'Krank', off: 'Frei' };
const two = (n) => String(n).padStart(2, '0');

// ---------- Kalender ----------
export const isWeekend = (key) => isoWeekday(key) > 5;
export const monday = (key) => addDays(key, 1 - isoWeekday(key));
export const weekDays = (key) => Array.from({ length: 7 }, (_, i) => addDays(monday(key), i));
export function range(from, to) {
  const out = [];
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k);
  return out;
}
export const monthDays = (key) => range(key.slice(0, 8) + '01', new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)).toISOString().slice(0, 10));
/** Kalenderwoche nach ISO */
export function weekNo(key) {
  const thu = addDays(monday(key), 3);
  return Math.floor((Date.parse(thu) - Date.parse(thu.slice(0, 4) + '-01-01')) / 86400e3 / 7) + 1;
}

/** Ostersonntag (gregorianisch) */
function easter(y) {
  const q = Math.floor, a = y % 19, b = q(y / 100), c = y % 100, h = (19 * a + b - q(b / 4) - q((b - q((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * q(c / 4) - h - (c % 4)) % 7, m = q((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return `${y}-${two(q(n / 31))}-${two((n % 31) + 1)}`;
}
const holidays = new Map();
/** Gesetzlicher Feiertag in Nordrhein-Westfalen, sonst null */
export function holiday(key) {
  const y = +key.slice(0, 4);
  if (!holidays.has(y)) {
    const e = easter(y);
    holidays.set(y, {
      [`${y}-01-01`]: 'Neujahr', [addDays(e, -2)]: 'Karfreitag', [addDays(e, 1)]: 'Ostermontag', [`${y}-05-01`]: 'Tag der Arbeit',
      [addDays(e, 39)]: 'Christi Himmelfahrt', [addDays(e, 50)]: 'Pfingstmontag', [addDays(e, 60)]: 'Fronleichnam', [`${y}-10-03`]: 'Tag der Deutschen Einheit',
      [`${y}-11-01`]: 'Allerheiligen', [`${y}-12-25`]: '1. Weihnachtstag', [`${y}-12-26`]: '2. Weihnachtstag',
    });
  }
  return holidays.get(y)[key] || null;
}

// ---------- Rechnen (Sekunden) ----------
/** 30 Min. nach 6 Std., 60 nach 8, 90 nach 12, gleitend. Am Wochenende nie mehr als 30. */
export function autoBreak(gross, weekend) {
  const step = (h) => Math.min(1800, Math.max(0, gross - h * 3600));
  return weekend ? step(6) : step(6) + step(8) + step(12);
}
const EMPTY = { kind: 'work', away: 0, pause: null, blocks: [] };
const sorted = (d) => [...d.blocks].sort((a, b) => a.start - b.start);
const secs = (b, now) => Math.max(0, (b.end ?? Math.max(now, b.start)) - b.start);
export const isRunning = (d) => !!d && d.kind === 'work' && d.blocks.some((b) => b.end == null);
export const hasWork = (d) => !!d && d.kind === 'work' && d.blocks.length > 0;
export const openKey = (s) => Object.keys(s.days).filter((k) => isRunning(s.days[k])).sort().pop() || null;

/** Soll eines Tages */
export const target = (s, key) => (isWeekend(key) || holiday(key) ? 0 : s.settings.contract * 12);

export function sum(s, key, now, day = s.days[key]) {
  const d = day || EMPTY, goal = target(s, key), out = { gross: 0, pause: 0, net: 0, target: goal, credited: false };
  if (d.kind === 'vacation' || d.kind === 'sick') Object.assign(out, { net: goal, credited: true });
  else if (d.kind === 'work') {
    const b = sorted(d);
    out.gross = b.reduce((n, x) => n + secs(x, now), 0);
    const gaps = b.slice(1).reduce((n, x, i) => n + Math.max(0, x.start - (b[i].end ?? now)), 0);
    out.pause = Math.min(out.gross, d.pause != null ? d.pause * 60 : Math.max(d.away, autoBreak(out.gross, isWeekend(key)) - gaps));
    out.net = out.gross - out.pause;
  }
  out.diff = out.net - out.target;
  return out;
}

/** Was ein Tag zum Konto beiträgt: vor dem Start und in der Zukunft nichts, heute erst nach dem Ausstempeln als Minus. */
export function counted(s, key, now, today) {
  if (key < s.settings.start) return 0;
  const d = s.days[key], x = sum(s, key, now);
  if (key > today) return d?.kind === 'off' ? 0 : x.net - (x.credited ? x.target : 0);
  if (isRunning(d) || (key === today && (!d || (d.kind === 'work' && !d.blocks.length)))) return Math.max(0, x.diff);
  return x.diff;
}

/** Stundenkonto: Stand am Starttag plus alles seitdem */
export const account = (s, now, today) => range(s.settings.start, today).reduce((n, k) => n + counted(s, k, now, today), s.settings.carry);

export function total(s, keys, now, today) {
  const t = { net: 0, pause: 0, target: 0, diff: 0, weekend: 0 };
  for (const k of keys) {
    if (k < s.settings.start) continue;
    const x = sum(s, k, now);
    t.net += x.net; t.pause += x.pause; t.target += x.target; t.diff += counted(s, k, now, today);
    if (isWeekend(k)) t.weekend += x.net;
  }
  return t;
}

/** Arbeitszeit je Tag-Art (Büro, Homeoffice …), die Pause anteilig verteilt: { id: Sekunden } */
export function split(s, keys, now) {
  const out = {};
  for (const k of keys) {
    const d = s.days[k];
    if (!hasWork(d)) continue;
    const x = sum(s, k, now);
    let rest = x.net;
    d.blocks.forEach((b, i) => {
      const part = i === d.blocks.length - 1 ? rest : x.gross > 0 ? Math.trunc((secs(b, now) * x.net) / x.gross) : 0;
      out[b.tag] = (out[b.tag] || 0) + part;
      rest -= part;
    });
  }
  return out;
}

/** Wann kommt der laufende Tag auf so viel Arbeitszeit, Pausen eingerechnet? Auf die Minute, sonst null. */
function reach(s, key, goal, now) {
  const d = s.days[key], i = isRunning(d) ? d.blocks.findIndex((b) => b.end == null) : -1;
  if (i < 0) return null;
  const from = d.blocks[i].start, net = (m) => sum(s, key, now, { ...d, blocks: d.blocks.map((b, n) => (n === i ? { ...b, end: from + m * 60 } : b)) }).net;
  let lo = 0, hi = 24 * 60;
  if (net(hi) < goal) return null;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (net(mid) >= goal) hi = mid; else lo = mid + 1; }
  return from + lo * 60;
}
/** Feierabend des laufenden Tages (Unix-Sekunden) oder null */
export const doneAt = (s, key, now) => (target(s, key) > 0 ? reach(s, key, target(s, key), now) : null);
export function weekDoneAt(s, key, now, today) {
  const t = total(s, weekDays(key), now, today), goal = t.target - (t.net - sum(s, key, now).net);
  return key >= s.settings.start && t.target > 0 && goal > 0 ? reach(s, key, goal, now) : null;
}
