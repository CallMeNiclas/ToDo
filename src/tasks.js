// Core data layer shared by the REST API (web app) and the MCP server (Claude).
// Structure (Things 3): Areas (projects.is_main=1) → Projects → Headings → Tasks → Checklist (subtasks).
// "When": due_date (+ evening for "Heute Abend"), nothing = "Jederzeit". "Irgendwann" (someday) was merged into
// "Jederzeit" in 12/2026: the column stays, but is always 0; when="someday" is accepted and means "anytime".
import { zonedToUtc, localNow, addDays, nextOccurrence, DATE_RE, TIME_RE } from './time.js';
import { cancelEmergency } from './pushover.js';
import { createStmt, missionStmts, logMove } from './history.js';
import { later } from './util.js';
import { TOP_N, isMission, missionDay, missionOk } from '../public/js/rules.js';

export const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);
export class InputError extends Error {}

// ---------- settings ----------
export async function getSetting(env, key) {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  return row ? row.value : null;
}
const settingStmt = (env, key, value) => env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, String(value));
export async function setSetting(env, key, value) {
  await settingStmt(env, key, value).run();
}
export async function ensureSetting(env, key, make) {
  const existing = await getSetting(env, key);
  if (existing) return existing;
  await env.DB.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind(key, await make()).run();
  return getSetting(env, key);
}

export const USER_SETTINGS = {
  default_reminder_min: 0,     // push X minutes before tasks with a time (0 = at the time)
  deadline_time: '08:00',      // push on the deadline day at
  evening_time: '18:00',       // "Heute Abend" starts at (used for display only)
  pushover_p1: 'high',         // Pushover priority for P1 tasks: normal | high | emergency (repeat until acknowledged)
  focus_min: 25,               // Fokus-Modus: length of a focus round
  short_min: 5,                // short break
  long_min: 15,                // long break …
  long_every: 4,               // … after every N focus rounds
  auto_break: 1,               // 1 = breaks start by themselves when a focus round ends
  focus_shortcut: '',          // iOS shortcut run when a focus round starts (Clock timer = Live Activity), '' = off
  push_channel: 'auto',        // auto: NTD app first, Pushover only as fallback · both: app + Pushover · pushover: ignore the app
  day_hours: 9,                // time a day has for appointments and tasks (bar in „Tagesplan“)
  detail_order: '',            // order of the fields when editing a task (comma list, '' = default)
};
const intIn = (lo, hi) => (v) => /^\d+$/.test(v) && +v >= lo && +v <= hi;
const SETTING_RULES = {
  deadline_time: (v) => TIME_RE.test(v),
  evening_time: (v) => TIME_RE.test(v),
  pushover_p1: (v) => ['normal', 'high', 'emergency'].includes(v),
  focus_min: intIn(1, 180),
  short_min: intIn(1, 60),
  long_min: intIn(1, 90),
  long_every: intIn(1, 12),
  day_hours: intIn(1, 24),
  auto_break: (v) => v === '0' || v === '1',
  focus_shortcut: (v) => v.length <= 60,
  push_channel: (v) => ['auto', 'both', 'pushover'].includes(v),
  detail_order: (v) => v === '' || (v.length <= 200 && v.split(',').every((k) => ['prio', 'mission', 'lock', 'when', 'deadline', 'reminders', 'duration', 'tags', 'checklist', 'place', 'list', 'focus', 'history'].includes(k))),
};
export async function getUserSettings(env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings WHERE key LIKE 'u.%'").all();
  const out = { ...USER_SETTINGS };
  for (const r of results) {
    const k = r.key.slice(2);
    if (k in out) out[k] = typeof USER_SETTINGS[k] === 'number' ? Number(r.value) : r.value;
  }
  return out;
}
export async function updateUserSettings(env, patch) {
  const stmts = [];
  for (let [k, v] of Object.entries(patch || {})) {
    if (!(k in USER_SETTINGS)) continue;
    v = String(v ?? '').trim();
    const rule = SETTING_RULES[k];
    if (rule ? !rule(v) : !Number.isFinite(Number(v))) throw new InputError('Ungültiger Wert für ' + k);
    stmts.push(settingStmt(env, 'u.' + k, v));
  }
  if (stmts.length) await env.DB.batch(stmts);
  const settings = await getUserSettings(env);
  if ('default_reminder_min' in patch || 'deadline_time' in patch) { // what is already planned moves along
    const all = (await listOpenTasks(env)).filter((t) => !t.parent_id && (t.due_time || t.deadline)).flatMap((t) => reminderStmts(env, t, settings));
    if (all.length) await env.DB.batch(all);
  }
  return settings;
}

// ---------- serialization ----------
export function rowToTask(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    heading_id: r.heading_id || null,
    parent_id: r.parent_id,
    title: r.title,
    notes: r.notes,
    priority: r.priority,
    due_date: r.due_date,
    due_time: r.due_time,
    usual_time: r.usual_time || null,
    evening: !!r.evening,
    someday: !!r.someday,
    deadline: r.deadline || null,
    mission: r.mission || null,
    duration_min: r.duration_min,
    recurrence: r.recurrence ? JSON.parse(r.recurrence) : null,
    labels: JSON.parse(r.labels || '[]'),
    reminders: JSON.parse(r.reminders || '[]'),
    place_id: r.place_id,
    place_event: r.place_event,
    sort: r.sort,
    postponed: r.postponed || 0,
    completed_at: r.completed_at,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function normRecurrence(rec, dueDate) {
  if (rec === null || rec === undefined || rec === '') return null;
  if (typeof rec === 'string') rec = JSON.parse(rec);
  const freq = rec.freq;
  if (!['day', 'week', 'month', 'year'].includes(freq)) throw new InputError('recurrence.freq muss day|week|month|year sein');
  const out = { freq, interval: Math.max(1, Math.min(365, parseInt(rec.interval || 1, 10))) };
  if (freq === 'week' && Array.isArray(rec.days) && rec.days.length) {
    out.days = [...new Set(rec.days.map(Number).filter((d) => d >= 1 && d <= 7))].sort();
  }
  if (freq === 'month') {
    const d = parseInt(rec.day || (dueDate ? dueDate.slice(8, 10) : 0), 10);
    if (d >= 1 && d <= 31) out.day = d;
  }
  return out;
}

/**
 * Reminders: {before: minutes} (needs a time), {at: 'YYYY-MM-DDTHH:MM'} (local), {time: 'HH:MM'} on the due date.
 * Also accepts plain numbers / strings and ISO timestamps with offset. Invalid input raises an error.
 */
function normReminders(list, { tz, dueDate, hasTime }) {
  if (list === null || list === undefined) return [];
  if (!Array.isArray(list)) list = [list];
  const out = [];
  for (let r of list.slice(0, 10)) {
    if (typeof r === 'number' || (typeof r === 'string' && /^\d+$/.test(r.trim()))) r = { before: Number(r) };
    else if (typeof r === 'string') r = /^\d{1,2}:\d{2}$/.test(r.trim()) ? { time: r.trim() } : { at: r.trim() };
    if (!r || typeof r !== 'object') throw new InputError('Ungültige Erinnerung');
    const before = r.before ?? r.minutes_before;
    if (before !== undefined && before !== null && before !== '') {
      const m = Math.round(Number(before));
      if (!Number.isFinite(m) || m < 0 || m > 10080) throw new InputError('Erinnerung: "before" 0–10080 Minuten');
      if (!hasTime) throw new InputError('Erinnerung "X Min. vorher" braucht eine Uhrzeit (due_time). Alternativ {at: "YYYY-MM-DDTHH:MM"}.');
      out.push({ before: m });
      continue;
    }
    if (r.time) {
      const t = String(r.time).trim().padStart(5, '0');
      if (!TIME_RE.test(t)) throw new InputError('Erinnerung: Uhrzeit HH:MM');
      if (!dueDate) throw new InputError('Erinnerung mit nur Uhrzeit braucht ein Datum');
      out.push({ at: `${dueDate}T${t}` });
      continue;
    }
    const at = r.at ?? r.datetime;
    if (typeof at === 'string' && at.trim()) {
      const v = at.trim();
      if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(v)) {
        const d = new Date(v);
        if (isNaN(d)) throw new InputError('Erinnerung: ungültiges Datum ' + v);
        const l = localNow(tz, d);
        out.push({ at: `${l.date}T${l.time}` });
        continue;
      }
      const m = v.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
      if (!m) throw new InputError('Erinnerung: Format "YYYY-MM-DDTHH:MM" erwartet');
      out.push({ at: `${m[1]}T${m[2].padStart(2, '0')}:${m[3]}` });
      continue;
    }
    throw new InputError('Erinnerung braucht "before", "at" oder "time"');
  }
  return out.filter((x, i) => out.findIndex((y) => JSON.stringify(y) === JSON.stringify(x)) === i);
}

function normLabels(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((l) => String(l).trim().replace(/^[@#]/, '')).filter(Boolean))].slice(0, 20);
}

/** Validates a (partial) task input and returns column values. Supports `when` as a shortcut. */
async function toColumns(env, input, existing) {
  const c = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(input, k);
  const today = localNow(env.TIMEZONE).date;

  // when: 'today' | 'evening' | 'anytime' | 'someday' | 'YYYY-MM-DD'
  if (has('when')) {
    const w = input.when;
    if (w === 'today') Object.assign(c, { due_date: today, evening: 0, someday: 0 });
    else if (w === 'evening') Object.assign(c, { due_date: today, evening: 1, someday: 0 });
    else if (w === 'anytime' || w === 'someday' || w === null || w === '') Object.assign(c, { due_date: null, due_time: null, evening: 0, someday: 0, recurrence: null });
    else if (DATE_RE.test(w)) Object.assign(c, { due_date: w, evening: 0, someday: 0 });
    else throw new InputError('when: today | evening | anytime | YYYY-MM-DD');
  }
  if (has('title')) {
    const t = String(input.title || '').trim();
    if (!t) throw new InputError('Titel darf nicht leer sein');
    c.title = t.slice(0, 500);
  }
  if (has('notes')) c.notes = String(input.notes || '').slice(0, 20000);
  if (has('priority')) {
    const p = parseInt(input.priority, 10);
    if (!(p >= 1 && p <= 4)) throw new InputError('Priorität muss 1–4 sein');
    c.priority = p;
  }
  if (has('due_date')) {
    if (input.due_date && !DATE_RE.test(input.due_date)) throw new InputError('due_date: Format YYYY-MM-DD');
    c.due_date = input.due_date || null;
    if (c.due_date) c.someday = 0;
    else { c.due_time = null; c.recurrence = null; c.evening = 0; }
  }
  if (has('due_time') && c.due_date !== null) {
    if (input.due_time && !TIME_RE.test(input.due_time)) throw new InputError('due_time: Format HH:MM');
    c.due_time = input.due_time || null;
  }
  if (c.due_time && !(c.due_date || existing?.due_date)) throw new InputError('Uhrzeit braucht ein Datum');
  if (has('evening')) c.evening = input.evening ? 1 : 0;
  if (has('someday') && input.someday) Object.assign(c, { due_date: null, due_time: null, evening: 0, someday: 0, recurrence: null });
  if (has('deadline')) {
    if (input.deadline && !DATE_RE.test(input.deadline)) throw new InputError('deadline: Format YYYY-MM-DD');
    c.deadline = input.deadline || null;
  }
  if (has('duration_min')) {
    const d = input.duration_min === null || input.duration_min === '' ? null : parseInt(input.duration_min, 10);
    if (d !== null && !(d > 0 && d <= 24 * 60 * 7)) throw new InputError('Dauer in Minuten (1–10080)');
    c.duration_min = d;
  }
  if (has('recurrence') && c.recurrence !== null) {
    const due = c.due_date !== undefined ? c.due_date : existing?.due_date;
    const r = normRecurrence(input.recurrence, due);
    if (r && !due) throw new InputError('Wiederholung braucht ein Startdatum');
    c.recurrence = r ? JSON.stringify(r) : null;
  }
  // `only_today`: a repeating task moved in the plan keeps its usual time for the next time; any other change of the time is for good
  if (existing?.recurrence && has('due_time') && input.only_today && c.recurrence !== null) {
    const usual = existing.usual_time || existing.due_time || '-', back = (c.due_time || '-') === usual;
    if (!back || existing.usual_time) c.usual_time = back ? null : usual;
  } else if (existing?.usual_time && (c.recurrence === null || (c.due_time !== undefined && c.due_time !== existing.due_time))) c.usual_time = null;
  if (has('labels')) c.labels = JSON.stringify(normLabels(input.labels));
  if (has('reminders')) {
    const dueDate = c.due_date !== undefined ? c.due_date : existing?.due_date;
    const dueTime = c.due_time !== undefined ? c.due_time : existing?.due_time;
    c.reminders = JSON.stringify(normReminders(input.reminders, { tz: env.TIMEZONE, dueDate, hasTime: !!(dueDate && dueTime) }));
  }
  if (has('project_id')) {
    const pid = input.project_id || 'inbox';
    const p = await env.DB.prepare('SELECT id FROM projects WHERE id = ?').bind(pid).first();
    if (!p) throw new InputError('Projekt nicht gefunden: ' + pid);
    c.project_id = pid;
    if (!has('heading_id') && existing && existing.project_id !== pid) c.heading_id = null;
  }
  if (has('heading_id')) {
    if (input.heading_id) {
      const h = await env.DB.prepare('SELECT id, project_id FROM headings WHERE id = ?').bind(input.heading_id).first();
      if (!h) throw new InputError('Überschrift nicht gefunden');
      c.heading_id = h.id;
      c.project_id = h.project_id;
    } else c.heading_id = null;
  }
  if (has('parent_id')) {
    if (input.parent_id) {
      if (existing && input.parent_id === existing.id) throw new InputError('Aufgabe kann nicht ihr eigener Checklistenpunkt sein');
      const parent = await env.DB.prepare('SELECT id, project_id, parent_id FROM tasks WHERE id = ?').bind(input.parent_id).first();
      if (!parent) throw new InputError('Übergeordnete Aufgabe nicht gefunden');
      if (parent.parent_id) throw new InputError('Checklisten haben nur eine Ebene');
      c.parent_id = parent.id;
      c.project_id = parent.project_id;
    } else c.parent_id = null;
  }
  if (has('place_id')) {
    if (input.place_id) {
      const pl = await env.DB.prepare('SELECT id FROM places WHERE id = ?').bind(input.place_id).first();
      if (!pl) throw new InputError('Ort nicht gefunden');
      c.place_id = pl.id;
      c.place_event = input.place_event === 'leave' ? 'leave' : 'arrive';
    } else { c.place_id = null; c.place_event = null; }
  } else if (has('place_event') && existing?.place_id) c.place_event = input.place_event === 'leave' ? 'leave' : 'arrive';
  if (has('sort')) c.sort = parseInt(input.sort, 10) || 0;
  return c;
}

// ---------- Daily Missions ----------
const dayText = (d, today) => (d === today ? 'heute' : d === addDays(today, 1) ? 'morgen' : new Date(d + 'T12:00:00Z').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' }));
/** Missions from … to (dates, inclusive) by day, open and done: [{ day, id, title, done }] */
export async function listMissions(env, from, to = from) {
  const [open, done] = await env.DB.batch([
    env.DB.prepare('SELECT id, title, mission AS day FROM tasks WHERE mission BETWEEN ? AND ? AND completed_at IS NULL ORDER BY mission, due_time IS NULL, due_time, sort').bind(from, to),
    env.DB.prepare('SELECT task_id AS id, title, mission AS day FROM completions WHERE mission BETWEEN ? AND ? ORDER BY mission, id').bind(from, to),
  ]);
  return [...done.results.map((r) => ({ ...r, done: true })), ...open.results.map((r) => ({ ...r, done: false }))].sort((a, b) => a.day.localeCompare(b.day));
}
/**
 * Keeps `mission` true to the rules whenever a task changes; adds the columns to `c`, returns a note about what happened by itself.
 * Asked for (input.mission): a task without a date gets today, any other than P1 / deadline on that day becomes P1, a full day is an error.
 * Otherwise a mission moves along with its task and ends when the rules no longer hold.
 */
async function applyMission(env, c, input, existing) {
  const today = localNow(env.TIMEZONE).date;
  const asked = input.mission !== undefined, was = existing && isMission(existing, today) ? existing.mission : null;
  if (asked && !input.mission) { c.mission = null; return ''; }
  if ((!asked && !was) || existing?.completed_at) return '';
  const now = () => ({ priority: 4, ...existing, ...c });
  if (now().parent_id) { if (asked) throw new InputError('Ein Checklistenpunkt kann keine Daily Mission sein'); c.mission = null; return ''; }
  const over = (why) => { c.mission = null; return `Keine Daily Mission mehr: ${why}`; };
  if (!now().due_date && !now().deadline) {
    if (!asked) return over('die Aufgabe hat kein Datum');
    Object.assign(c, { due_date: today, someday: 0 });
  }
  const day = missionDay(now(), today);
  const raise = !missionOk(now(), day);
  if (raise && !asked) return over('das geht nur mit Priorität Hoch oder Deadline am selben Tag');
  if (day !== was) {
    const others = (await listMissions(env, day)).filter((m) => m.done || m.id !== existing?.id);
    if (others.length >= TOP_N) {
      if (!asked) return over(`${dayText(day, today)} gibt es schon ${TOP_N}`);
      throw new InputError(`Für ${dayText(day, today)} gibt es schon ${TOP_N} Daily Missions (${others.map((m) => `„${m.title}“${m.done ? ', geschafft' : ''}`).join(' und ')}), mehr gehen nicht`);
    }
  }
  c.mission = day;
  if (!raise) return '';
  c.priority = 1;
  return 'Als Daily Mission automatisch Priorität Hoch (P1)';
}

// ---------- queries ----------
export async function getTask(env, id) {
  const r = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(id ?? null).first();
  return r ? rowToTask(r) : null;
}
/** The task to change together with the settings its reminders need. */
async function taskAndSettings(env, id) {
  const [t, settings] = await Promise.all([getTask(env, id), getUserSettings(env)]);
  if (!t) throw new InputError('Aufgabe nicht gefunden: ' + id);
  return [t, settings];
}
/** Runs the statements as one transaction; the first one gives the row back (RETURNING *). */
const writeTask = async (env, stmts) => rowToTask((await env.DB.batch(stmts))[0].results[0]);
/** `checked`: with the ticked points of their checklists, which stay visible until the task itself is done. */
export async function listOpenTasks(env, { checked = false } = {}) {
  const { results } = await env.DB.prepare(`SELECT * FROM tasks WHERE completed_at IS NULL ${checked ? 'OR parent_id IN (SELECT id FROM tasks WHERE completed_at IS NULL)' : ''} ORDER BY sort, created_at`).all();
  return results.map(rowToTask);
}
export async function listCompleted(env, limit = 100, projectId = null) {
  const { results } = await env.DB.prepare('SELECT * FROM tasks WHERE completed_at IS NOT NULL AND parent_id IS NULL AND (?1 IS NULL OR project_id = ?1) ORDER BY completed_at DESC LIMIT ?2').bind(projectId, limit).all();
  return results.map(rowToTask);
}
/** Finished tasks per project: { id: n } (the ring in the menu). */
export async function doneByProject(env) {
  const { results } = await env.DB.prepare('SELECT project_id, COUNT(*) AS n FROM tasks WHERE completed_at IS NOT NULL AND parent_id IS NULL GROUP BY project_id').all();
  return Object.fromEntries(results.map((r) => [r.project_id, r.n]));
}
/** Tasks done since then: how many, and the minutes of those that have a duration. */
export async function doneSince(env, isoUtc) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n, SUM(t.duration_min) AS min FROM completions c LEFT JOIN tasks t ON t.id = c.task_id WHERE c.completed_at >= ?').bind(isoUtc).first();
  return { n: r.n, min: r.min || 0 };
}

// ---------- task mutations ----------
/** who = nic | claude, for the history */
export async function createTask(env, input, who = 'nic') {
  if (!input || !String(input.title || '').trim()) throw new InputError('Titel fehlt');
  const clientId = typeof input.id === 'string' && /^[a-f0-9]{16}$/.test(input.id) ? input.id : null;
  const { id: _, ...base } = { priority: 4, ...input };
  if (!base.project_id && !base.parent_id && !base.heading_id) base.project_id = 'inbox';
  const [existing, settings, c] = await Promise.all([clientId ? getTask(env, clientId) : null, getUserSettings(env), toColumns(env, base, null).catch((e) => e)]);
  if (existing) return existing; // idempotent offline sync
  if (c instanceof Error) throw c;
  const note = await applyMission(env, c, base, null);
  const id = clientId || uid(), keys = Object.keys(c);
  const task = await writeTask(env, [
    env.DB.prepare(`INSERT INTO tasks (id${'sort' in c ? '' : ', sort'}, ${keys.join(', ')}) VALUES (?${'sort' in c ? '' : ', (SELECT COALESCE(MAX(sort), 0) + 1 FROM tasks)'}, ${keys.map(() => '?').join(', ')}) RETURNING *`).bind(id, ...keys.map((k) => c[k])),
    ...(c.parent_id ? [] : [createStmt(env, id, who)]),
    ...(c.mission ? missionStmts(env, { id }, c.mission, null, who) : []),
    ...reminderStmts(env, { id, ...c, reminders: JSON.parse(c.reminders || '[]') }, settings),
  ]);
  return note ? { ...task, note } : task;
}

const WHEN_COLS = ['due_date', 'due_time', 'deadline', 'reminders', 'parent_id']; // what the reminders depend on
/** The answer has a `note` when the change ended a Daily Mission or made the task P1. */
export async function updateTask(env, id, input, who = 'nic') {
  const [existing, settings] = await taskAndSettings(env, id);
  const c = await toColumns(env, input, existing);
  const note = await applyMission(env, c, input, existing);
  if (!Object.keys(c).length) return existing;
  c.updated_at = new Date().toISOString();
  const keys = Object.keys(c);
  let task = await writeTask(env, [
    env.DB.prepare(`UPDATE tasks SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ? RETURNING *`).bind(...keys.map((k) => c[k]), id),
    ...(c.project_id && c.project_id !== existing.project_id ? [env.DB.prepare('UPDATE tasks SET project_id = ? WHERE parent_id = ?').bind(c.project_id, id)] : []),
    ...(c.mission !== undefined && !c.mission !== !existing.mission ? missionStmts(env, existing, c.mission, input.mission && c.priority !== existing.priority ? c.priority : null, who) : []),
    ...(WHEN_COLS.some((k) => k in c) ? reminderStmts(env, { ...existing, ...c, reminders: c.reminders ? JSON.parse(c.reminders) : existing.reminders }, settings) : []),
  ]);
  if (c.due_date && !existing.recurrence && !c.recurrence) Object.assign(task, await logMove(env, existing, c.due_date, task.priority, who).catch((e) => console.error('history', e)));
  if (isMission(task, localNow(env.TIMEZONE).date) && !missionOk(task, task.mission)) { // „Rückgängig“ of a move took the P1 back that came with it
    await env.DB.prepare('UPDATE tasks SET mission = NULL WHERE id = ?').bind(id).run();
    task = { ...task, mission: null };
  }
  return note ? { ...task, note } : task;
}

const logCompletion = (env, t) => env.DB.prepare(
  'INSERT INTO completions (task_id, title, project_id, priority, deadline, task_created_at, recurring, mission) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
).bind(t.id, t.title, t.project_id, t.priority, t.deadline || null, t.created_at || null, t.recurrence ? 1 : 0, t.mission || null);

/**
 * Reminders at a fixed date and time when a repeating task jumps from one date to another. Without a time of its own the task needs
 * them every time, so they move along; with one they were extra for this time and go once their day is over.
 */
function jumpReminders(t, from, to) {
  if (t.due_time) return t.reminders.filter((r) => !r.at || r.at.slice(0, 10) >= to);
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400e3);
  return t.reminders.map((r) => (r.at ? { at: addDays(r.at.slice(0, 10), days) + r.at.slice(10) } : r));
}

/** Completes a task. Recurring tasks move to their next date instead. */
/** `due_date` = the date the app saw: if a repeating task has moved on since, this one was ticked already (sent twice after a lost connection). */
export async function completeTask(env, id, { due_date } = {}) {
  const [t, settings] = await taskAndSettings(env, id);
  if (t.completed_at) return { task: t, recurred: false };
  if (due_date && t.recurrence && t.due_date && t.due_date > due_date) return { task: t, recurred: true };
  const now = new Date().toISOString();
  await later(env, cancelEmergency(env, id));
  if (t.recurrence && t.due_date) {
    const next = nextOccurrence(t.recurrence, t.due_date, localNow(env.TIMEZONE).date);
    const c = { due_date: next, due_time: !t.usual_time ? t.due_time : t.usual_time === '-' ? null : t.usual_time };
    c.reminders = jumpReminders({ ...t, ...c }, t.due_date, next);
    const task = await writeTask(env, [
      env.DB.prepare('UPDATE tasks SET due_date = ?, due_time = ?, usual_time = NULL, reminders = ?, evening = 0, mission = NULL, updated_at = ? WHERE id = ? RETURNING *').bind(c.due_date, c.due_time, JSON.stringify(c.reminders), now, id),
      logCompletion(env, t),
      env.DB.prepare('UPDATE tasks SET completed_at = NULL WHERE parent_id = ?').bind(id), // checklist resets
      ...reminderStmts(env, { ...t, ...c }, settings),
    ]);
    return { task, recurred: true };
  }
  await env.DB.batch([
    logCompletion(env, t),
    env.DB.prepare('UPDATE tasks SET completed_at = ?, updated_at = ? WHERE id = ?').bind(now, now, id),
    env.DB.prepare('UPDATE tasks SET completed_at = ?, updated_at = ? WHERE parent_id = ? AND completed_at IS NULL').bind(now, now, id),
    env.DB.prepare('DELETE FROM notifications WHERE sent_at IS NULL AND task_id IN (SELECT id FROM tasks WHERE id = ? OR parent_id = ?)').bind(id, id),
  ]);
  return { task: { ...t, completed_at: now, updated_at: now }, recurred: false };
}

/** Checklist item toggle (subtask) without completions log */
export async function setChecked(env, id, checked) {
  const now = new Date().toISOString();
  const r = await env.DB.prepare('UPDATE tasks SET completed_at = ?, updated_at = ? WHERE id = ? AND parent_id IS NOT NULL RETURNING *').bind(checked ? now : null, now, id).first();
  if (!r) throw new InputError('Punkt nicht gefunden');
  return rowToTask(r);
}

/** Reopens a task and removes its last completion from the statistics.
 *  For recurring tasks (never marked completed) pass the previous due_date to undo the jump, the `reminders` it had, and `moved_time` if it was moved for that day. */
export async function uncompleteTask(env, id, { due_date, moved_time, reminders } = {}) {
  const [t, settings] = await taskAndSettings(env, id);
  const back = !t.completed_at && t.recurrence && DATE_RE.test(due_date || ''); // undo of a recurring one
  const c = { completed_at: null };
  if (back) {
    c.due_date = due_date;
    if (moved_time === null || TIME_RE.test(moved_time || '')) Object.assign(c, { due_time: moved_time, usual_time: t.due_time || '-' });
    c.reminders = Array.isArray(reminders) ? normReminders(reminders, { tz: env.TIMEZONE, dueDate: due_date, hasTime: !!{ ...t, ...c }.due_time }) : jumpReminders(t, t.due_date, due_date);
  }
  const cols = { ...c, ...(c.reminders && { reminders: JSON.stringify(c.reminders) }), updated_at: new Date().toISOString() }, keys = Object.keys(cols);
  const last = '(SELECT id FROM completions WHERE task_id = ? ORDER BY id DESC LIMIT 1)';
  return writeTask(env, [
    env.DB.prepare(`UPDATE tasks SET ${keys.map((k) => k + ' = ?').join(', ')}${back ? `, mission = (SELECT mission FROM completions WHERE id = ${last})` : ''} WHERE id = ? RETURNING *`).bind(...keys.map((k) => cols[k]), ...(back ? [id] : []), id),
    ...(t.completed_at || back ? [env.DB.prepare(`DELETE FROM completions WHERE id = ${last}`).bind(id)] : []),
    ...(t.parent_id ? [env.DB.prepare('UPDATE tasks SET completed_at = NULL WHERE id = ?').bind(t.parent_id)] : []),
    ...reminderStmts(env, { ...t, ...c }, settings),
  ]);
}

export async function deleteTask(env, id) {
  if (!(await getTask(env, id))) throw new InputError('Aufgabe nicht gefunden: ' + id);
  await later(env, cancelEmergency(env, id));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM notifications WHERE task_id IN (SELECT id FROM tasks WHERE id = ? OR parent_id = ?)').bind(id, id),
    env.DB.prepare('DELETE FROM task_log WHERE task_id = ?').bind(id),
    env.DB.prepare('DELETE FROM tasks WHERE parent_id = ?').bind(id),
    env.DB.prepare('DELETE FROM tasks WHERE id = ?').bind(id),
  ]);
  return { deleted: id };
}

// ---------- areas & projects ----------
const PALETTE = ['#3478f6', '#34c759', '#ff9500', '#af52de', '#ff3b30', '#5ac8fa', '#ffcc00', '#ff2d55', '#30b0c7', '#8e8e93'];
const normColor = (c, i) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : PALETTE[i % PALETTE.length]);

export async function listProjects(env) {
  const { results } = await env.DB.prepare('SELECT * FROM projects WHERE archived = 0 ORDER BY sort, created_at').all();
  return results.map((p) => ({ ...p, is_main: !!p.is_main, notes: p.notes || '' }));
}
/** kind: 'area' creates an area (is_main=1); otherwise a project (optionally inside area_id) */
export async function createProject(env, { id: own, name, color, area_id, parent_id, kind, is_main, notes }) {
  name = String(name || '').trim();
  if (!name) throw new InputError('Name fehlt');
  const clientId = typeof own === 'string' && /^[a-f0-9]{16}$/.test(own) ? own : null, existing = clientId && (await listProjects(env)).find((p) => p.id === clientId);
  if (existing) return existing; // idempotent offline sync
  const isArea = kind === 'area' || is_main ? 1 : 0;
  let parent = isArea ? null : area_id || parent_id || null;
  if (parent) {
    const a = await env.DB.prepare('SELECT id, is_main FROM projects WHERE id = ?').bind(parent).first();
    if (!a || !a.is_main) throw new InputError('Bereich nicht gefunden');
  }
  const id = clientId || uid();
  const max = await env.DB.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM projects').first();
  await env.DB.prepare('INSERT INTO projects (id, name, color, sort, parent_id, is_main, notes) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, name.slice(0, 100), normColor(color, max.s), max.s, parent, isArea, String(notes || '').slice(0, 5000)).run();
  return (await listProjects(env)).find((p) => p.id === id);
}
export async function updateProject(env, id, input) {
  const p = await env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(id).first();
  if (!p) throw new InputError('Projekt nicht gefunden');
  const name = input.name !== undefined ? String(input.name).trim().slice(0, 100) || p.name : p.name;
  const color = input.color ? normColor(input.color, 0) : p.color;
  const notes = input.notes !== undefined ? String(input.notes).slice(0, 5000) : p.notes || '';
  const sort = input.sort !== undefined ? parseInt(input.sort, 10) || 0 : p.sort;
  let parent = p.parent_id;
  const areaArg = input.area_id !== undefined ? input.area_id : input.parent_id;
  if (areaArg !== undefined && !p.is_main && id !== 'inbox') {
    if (areaArg) {
      const a = await env.DB.prepare('SELECT id, is_main FROM projects WHERE id = ?').bind(areaArg).first();
      if (!a || !a.is_main) throw new InputError('Bereich nicht gefunden');
      parent = a.id;
    } else parent = null;
  }
  await env.DB.prepare('UPDATE projects SET name = ?, color = ?, notes = ?, sort = ?, parent_id = ? WHERE id = ?').bind(name, color, notes, sort, parent, id).run();
  return (await listProjects(env)).find((x) => x.id === id);
}
/** Deletes a project (or area incl. its projects) with all tasks. */
export async function deleteProject(env, id) {
  if (id === 'inbox') throw new InputError('Die Inbox kann nicht gelöscht werden');
  const p = await env.DB.prepare('SELECT id FROM projects WHERE id = ?').bind(id).first();
  if (!p) throw new InputError('Projekt nicht gefunden');
  const { results } = await env.DB.prepare('SELECT id FROM projects WHERE parent_id = ?').bind(id).all();
  const ids = [id, ...results.map((r) => r.id)];
  const stmts = [];
  for (const pid of ids) {
    for (const table of ['notifications', 'task_log']) stmts.push(env.DB.prepare(`DELETE FROM ${table} WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)`).bind(pid));
    stmts.push(env.DB.prepare('DELETE FROM tasks WHERE project_id = ? AND parent_id IS NOT NULL').bind(pid));
    stmts.push(env.DB.prepare('DELETE FROM tasks WHERE project_id = ?').bind(pid));
    stmts.push(env.DB.prepare('DELETE FROM headings WHERE project_id = ?').bind(pid));
  }
  for (const pid of ids.slice(1)) stmts.push(env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(pid));
  stmts.push(env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(id));
  await env.DB.batch(stmts);
  return { deleted: id, projects_deleted: ids.length };
}

// ---------- headings ----------
export async function listHeadings(env) {
  const { results } = await env.DB.prepare('SELECT * FROM headings ORDER BY project_id, sort, created_at').all();
  return results;
}
export async function createHeading(env, { project_id, title }) {
  title = String(title || '').trim();
  if (!title) throw new InputError('Überschrift fehlt');
  const p = await env.DB.prepare('SELECT id, is_main FROM projects WHERE id = ?').bind(project_id).first();
  if (!p || p.is_main) throw new InputError('Projekt nicht gefunden');
  const id = uid();
  const max = await env.DB.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM headings WHERE project_id = ?').bind(project_id).first();
  await env.DB.prepare('INSERT INTO headings (id, project_id, title, sort) VALUES (?, ?, ?, ?)').bind(id, project_id, title.slice(0, 200), max.s).run();
  return env.DB.prepare('SELECT * FROM headings WHERE id = ?').bind(id).first();
}
export async function updateHeading(env, id, { title, sort }) {
  const h = await env.DB.prepare('SELECT * FROM headings WHERE id = ?').bind(id).first();
  if (!h) throw new InputError('Überschrift nicht gefunden');
  await env.DB.prepare('UPDATE headings SET title = ?, sort = ? WHERE id = ?')
    .bind(title !== undefined ? String(title).trim().slice(0, 200) || h.title : h.title, sort !== undefined ? parseInt(sort, 10) || 0 : h.sort, id).run();
  return env.DB.prepare('SELECT * FROM headings WHERE id = ?').bind(id).first();
}
export async function deleteHeading(env, id) {
  await env.DB.batch([
    env.DB.prepare('UPDATE tasks SET heading_id = NULL WHERE heading_id = ?').bind(id),
    env.DB.prepare('DELETE FROM headings WHERE id = ?').bind(id),
  ]);
  return { deleted: id };
}

// ---------- filters (Todoist) ----------
// query: { projects:[ids], labels:[names], priorities:[1-4], when:'any'|'overdue'|'today'|'7days'|'nodate'|'someday', search:'' }
function normQuery(q) {
  q = typeof q === 'string' ? JSON.parse(q || '{}') : q || {};
  return {
    projects: Array.isArray(q.projects) ? q.projects.map(String).slice(0, 50) : [],
    labels: Array.isArray(q.labels) ? q.labels.map((l) => String(l).replace(/^[@#]/, '')).slice(0, 20) : [],
    priorities: Array.isArray(q.priorities) ? q.priorities.map(Number).filter((p) => p >= 1 && p <= 4) : [],
    when: ['any', 'overdue', 'today', '7days', 'nodate', 'someday'].includes(q.when) ? q.when : 'any',
    search: String(q.search || '').slice(0, 100),
  };
}
export async function listFilters(env) {
  const { results } = await env.DB.prepare('SELECT * FROM filters ORDER BY sort, created_at').all();
  return results.map((f) => ({ ...f, query: normQuery(f.query) }));
}
export async function saveFilter(env, id, { name, query, color }) {
  name = String(name || '').trim();
  if (!name) throw new InputError('Filtername fehlt');
  const q = JSON.stringify(normQuery(query));
  if (id) {
    await env.DB.prepare('UPDATE filters SET name = ?, query = ?, color = ? WHERE id = ?').bind(name.slice(0, 80), q, normColor(color, 0), id).run();
  } else {
    id = uid();
    const max = await env.DB.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM filters').first();
    await env.DB.prepare('INSERT INTO filters (id, name, query, color, sort) VALUES (?, ?, ?, ?, ?)').bind(id, name.slice(0, 80), q, normColor(color, max.s), max.s).run();
  }
  return (await listFilters(env)).find((f) => f.id === id);
}
export async function deleteFilter(env, id) {
  await env.DB.prepare('DELETE FROM filters WHERE id = ?').bind(id).run();
  return { deleted: id };
}

// ---------- places ----------
export async function listPlaces(env) {
  const { results } = await env.DB.prepare('SELECT * FROM places ORDER BY name').all();
  return results;
}
export async function createPlace(env, { name }) {
  name = String(name || '').trim().slice(0, 60);
  if (!name) throw new InputError('Ortsname fehlt');
  const existing = await env.DB.prepare('SELECT * FROM places WHERE name = ?').bind(name).first();
  if (existing) return existing;
  const id = uid();
  await env.DB.prepare('INSERT INTO places (id, name) VALUES (?, ?)').bind(id, name).run();
  return env.DB.prepare('SELECT * FROM places WHERE id = ?').bind(id).first();
}
export async function deletePlace(env, id) {
  await env.DB.batch([
    env.DB.prepare('UPDATE tasks SET place_id = NULL, place_event = NULL WHERE place_id = ?').bind(id),
    env.DB.prepare('DELETE FROM places WHERE id = ?').bind(id),
  ]);
  return { deleted: id };
}

// ---------- notification schedule ----------
const planStmt = (env, id, at, kind) => env.DB.prepare('INSERT OR IGNORE INTO notifications (task_id, fire_at, email, kind) VALUES (?, ?, 0, ?)').bind(id, new Date(at).toISOString(), kind);
/** One extra reminder at this moment („In 1 Std.“ on a notification). */
export const remindAt = (env, id, at) => planStmt(env, id, at, 'reminder').run();
/**
 * Statements that plan the push notifications of a task anew:
 *  - explicit reminders, or the due time minus the default offset when there are none (or only such that were over before the task moved)
 *  - on the deadline day at `deadline_time`
 * Already delivered notifications are kept so nothing is sent twice.
 */
function reminderStmts(env, task, settings) {
  const stmts = [env.DB.prepare('DELETE FROM notifications WHERE task_id = ? AND sent_at IS NULL').bind(task.id)];
  if (task.completed_at || task.parent_id) return stmts;
  const tz = env.TIMEZONE, items = [], reminders = task.reminders || [], now = localNow(tz), nowAt = `${now.date}T${now.time}`;
  const dueAt = task.due_date && task.due_time ? zonedToUtc(task.due_date, task.due_time, tz).getTime() : null;
  for (const r of reminders) {
    if (r.at) items.push([zonedToUtc(r.at.slice(0, 10), r.at.slice(11, 16), tz).getTime(), 'reminder']);
    else if (dueAt && r.before !== undefined) items.push([dueAt - r.before * 60000, 'reminder']);
  }
  if (dueAt && reminders.every((r) => r.at && r.at < nowAt && r.at.slice(0, 10) < task.due_date)) items.push([dueAt - settings.default_reminder_min * 60000, 'reminder']);
  if (task.deadline) items.push([zonedToUtc(task.deadline, settings.deadline_time, tz).getTime(), 'deadline']);
  for (const [at, kind] of items) {
    if (at >= Date.now() - 60000) stmts.push(planStmt(env, task.id, at, kind));
  }
  return stmts;
}
