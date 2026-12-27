// „Notizen“ (daily notes): one page to scribble on per day, for what is not a task yet. They count nowhere: not as tasks, not for the day's load, not on the icon.
// Every line can have a page of its own: the lines written under it (`parent`), which always belong to the same day as the top line.
import { localNow, addDays, DATE_RE } from './time.js';
import { uid, InputError, createTask, deleteTask, createProject, deleteProject } from './tasks.js';
import { LABEL_COLORS, freeColor, cleanLabel, findLabel, ownNames, linesUnder, noteHit } from '../public/js/notes.js';

const RECENT = 14;     // days that come with the start of the app; older ones are loaded when they are opened
const LOG_DAYS = 30;   // days per page in the logbook
const KEEP_DELETED = 86400e3; // „Rückgängig“ has to find it again
const MAX_TEXT = 1000, MAX_TITLE = 200;
const ID_RE = /^[a-f0-9]{16}$/;
const CLOSED = ['done', 'dropped'];

const SELECT = `SELECT n.*, t.id AS t_id, t.title AS t_title, t.completed_at AS t_done, p.id AS p_id, p.name AS p_name FROM notes n
  LEFT JOIN tasks t ON n.status = 'task' AND t.id = n.ref_id LEFT JOIN projects p ON n.status = 'project' AND p.id = n.ref_id`;
const ORDER = 'ORDER BY n.day, n.sort, n.created_at';
/** `ref` = what it was turned into: { id, title, done, gone } (gone = deleted since). */
function rowToNote(r) {
  const out = { id: r.id, day: r.day, text: r.text, who: r.who, status: r.status, created_at: r.created_at };
  if (r.parent_id) out.parent = r.parent_id;
  if (r.labels) out.labels = JSON.parse(r.labels);
  if (r.closed_at) out.closed_at = r.closed_at;
  if (r.ref_id) out.ref = { id: r.ref_id, title: r.t_title || r.p_name || r.ref_title || '', done: !!r.t_done, gone: !(r.t_id || r.p_id) };
  return out;
}
/** `where` never sees deleted ones. */
const read = async (env, where, ...args) => (await env.DB.prepare(`${SELECT} WHERE n.deleted_at IS NULL AND (${where}) ${ORDER}`).bind(...args).all()).results.map(rowToNote);
const today = (env) => localNow(env.TIMEZONE).date;

export async function getNote(env, id) {
  const [n] = await read(env, 'n.id = ?', String(id || ''));
  if (!n) throw new InputError('Notiz nicht gefunden');
  return n;
}

const DAYS = '(SELECT day FROM notes WHERE deleted_at IS NULL AND ', OPEN = "status = 'open' AND parent_id IS NULL";
/** What the app starts with: the last two weeks and every day that still has something open on it. Always whole days, so that the lines under a line are complete. */
export async function recentNotes(env, day = today(env)) {
  const from = addDays(day, -RECENT);
  const [notes, labels] = await Promise.all([read(env, `n.day >= ? OR n.day IN ${DAYS} ${OPEN})`, from), listLabels(env)]);
  return { from, notes, labels };
}
export const notesOf = (env, day) => read(env, 'n.day = ?', day);
/** The day this note is on. */
export const notesWith = async (env, id) => notesOf(env, (await getNote(env, id)).day);
export const notesBetween = (env, from, to) => read(env, 'n.day BETWEEN ? AND ?', from, to);
/** Open points of all days, without the lines under them. */
export const openNotes = (env) => read(env, "n.status = 'open' AND n.parent_id IS NULL");
/** The last day before `day` that has notes. */
export const notesBefore = (env, day) => read(env, 'n.day = (SELECT MAX(day) FROM notes WHERE deleted_at IS NULL AND day < ?)', day);
export const notesAfter = (env, day) => read(env, 'n.day = (SELECT MIN(day) FROM notes WHERE deleted_at IS NULL AND day > ?)', day);
/** One page of the logbook: the latest days with notes, before `before` if there is one. */
export async function noteLog(env, before) {
  const notes = await read(env, `n.day IN (SELECT DISTINCT day FROM notes WHERE deleted_at IS NULL AND day < ? ORDER BY day DESC LIMIT ${LOG_DAYS})`, before && DATE_RE.test(before) ? before : '9999');
  return { notes, more: new Set(notes.map((n) => n.day)).size === LOG_DAYS };
}
/** Every day on which something has this label. */
export async function notesLabelled(env, name) {
  const all = await read(env, 'n.day IN (SELECT day FROM notes WHERE labels IS NOT NULL)'), has = (n) => n.labels?.some((l) => l.toLowerCase() === String(name).toLowerCase());
  const days = new Set(all.filter(has).map((n) => n.day));
  return all.filter((n) => days.has(n.day));
}
/** In text and labels, newest first; a line on a page of its own comes with the line above it (`under`). Compared here because SQLite does not know that Ü and ü are the same letter. */
export async function searchNotes(env, q, limit = 50) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const all = await read(env, '1'), byId = new Map(all.map((n) => [n.id, n]));
  return all.filter((n) => noteHit(n, words, byId.get(n.parent))).reverse().slice(0, limit).map((n) => (n.parent ? { ...n, under: byId.get(n.parent)?.text } : n));
}

// ---- labels: names with a colour, only for notes
export const listLabels = async (env) => (await env.DB.prepare('SELECT name, color FROM note_labels ORDER BY sort, name').all()).results;
/** The labels as they are written; those that do not exist yet are created. */
async function labelsFor(env, names) {
  const labels = await listLabels(env), own = ownNames(labels, names).slice(0, 10);
  for (const name of own) if (!findLabel(labels, name)) labels.push(await addLabel(env, name, freeColor(labels)));
  return own.length ? JSON.stringify(own) : null;
}
async function addLabel(env, name, color) {
  await env.DB.prepare('INSERT OR IGNORE INTO note_labels (name, color, sort) VALUES (?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM note_labels))').bind(name, color).run();
  return { name, color };
}
/** Makes, colours, renames (`to`) or deletes (`gone`) a label. Sent twice it stays the same; renamed to one that exists the two become one. */
export async function saveLabel(env, { name, color, to, gone }) {
  const labels = await listLabels(env), wanted = cleanLabel(name), old = findLabel(labels, wanted), next = to === undefined ? old?.name || wanted : cleanLabel(to);
  if (!wanted || !next) throw new InputError('Name fehlt');
  if (color !== undefined && !LABEL_COLORS.some(([c]) => c === color)) throw new InputError('Unbekannte Farbe');
  if (gone && !old) return { labels };
  const stmts = [];
  if (gone || (old && next !== old.name)) {
    const { results } = await env.DB.prepare('SELECT id, labels FROM notes WHERE labels IS NOT NULL').all();
    for (const n of results) {
      const was = JSON.parse(n.labels), now = [...new Set(was.flatMap((l) => (l !== old.name ? [l] : gone ? [] : [next])))];
      if (was.includes(old.name)) stmts.push(env.DB.prepare('UPDATE notes SET labels = ? WHERE id = ?').bind(now.length ? JSON.stringify(now) : null, n.id));
    }
    const other = !gone && findLabel(labels, next);
    stmts.push(gone || (other && other !== old) ? env.DB.prepare('DELETE FROM note_labels WHERE name = ?').bind(old.name) : env.DB.prepare('UPDATE note_labels SET name = ? WHERE name = ?').bind(next, old.name));
  }
  if (stmts.length) await env.DB.batch(stmts);
  if (!gone && !old && !findLabel(labels, next)) await addLabel(env, next, color || freeColor(labels));
  else if (!gone && color) await env.DB.prepare('UPDATE note_labels SET color = ? WHERE name = ?').bind(color, next).run();
  return { labels: await listLabels(env) };
}

function dayOf(env, day, who) {
  const now = today(env);
  if (day === undefined || day === null || day === '') return now;
  if (!DATE_RE.test(day)) throw new InputError('Tag: Format YYYY-MM-DD');
  if (day <= now) return day;
  if (who === 'nic') return now; // a clock that is ahead must not cost a point
  throw new InputError('Notizen gehören zu heute oder einem früheren Tag');
}
const textOf = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);

/**
 * With the device's own id a point that is sent twice (bad connection) stays one point. parent = the line it is written under, after = the line it follows (otherwise it goes to the end).
 * What Nic writes is never lost: if the line above it was deleted meanwhile, it becomes a point of today.
 */
export async function createNote(env, { id, day, text, parent, after, labels }, who = 'nic') {
  text = textOf(text);
  if (!text) throw new InputError('Text fehlt');
  const above = parent ? await getNote(env, parent).catch((e) => { if (who === 'nic') return null; throw e; }) : null;
  day = above ? above.day : dayOf(env, day, who);
  const own = ID_RE.test(id || '') ? id : uid(), now = new Date().toISOString();
  await env.DB.prepare(`INSERT OR IGNORE INTO notes (id, day, text, who, sort, created_at, updated_at, parent_id, labels) VALUES (?, ?, ?, ?, ${after ? AFTER : LAST}, ?, ?, ?, ?)`)
    .bind(...[own, day, text, who], ...(after ? [after] : []), now, now, above?.id || null, await labelsFor(env, labels)).run();
  return getNote(env, own);
}
const LAST = '(SELECT COALESCE(MAX(sort), 0) + 1 FROM notes)';
/** Half way between a line and the next one. */
const AFTER = `COALESCE((SELECT (a.sort + COALESCE((SELECT MIN(b.sort) FROM notes b WHERE b.sort > a.sort), a.sort + 2)) / 2.0 FROM notes a WHERE a.id = ?), ${LAST})`;

const save = (env, id, set) => {
  const keys = Object.keys(set);
  return env.DB.prepare(`UPDATE notes SET ${keys.map((k) => k + ' = ?').join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => set[k]), new Date().toISOString(), id).run();
};
/** text, labels, day (with everything under it), status (open | done | dropped). A point that became a task or project can only be opened again; the task or project stays. */
export async function updateNote(env, id, input) {
  const n = await getNote(env, id), set = {};
  if (input.text !== undefined) {
    set.text = textOf(input.text);
    if (!set.text) throw new InputError('Text fehlt');
  }
  if (input.labels !== undefined) set.labels = await labelsFor(env, input.labels);
  if (input.day !== undefined && n.parent) throw new InputError('Der Tag gilt für die ganze Seite, also für den obersten Punkt');
  if (input.day !== undefined && (input.day = dayOf(env, input.day)) !== n.day) await env.DB.prepare(`UPDATE notes SET day = ? WHERE id IN ${TREE}`).bind(input.day, id).run();
  if (input.status !== undefined && input.status !== n.status) {
    if (input.status !== 'open' && !CLOSED.includes(input.status)) throw new InputError('status: open, done oder dropped');
    if (n.ref && input.status !== 'open') throw new InputError('Die Notiz ist schon umgewandelt');
    Object.assign(set, { status: input.status, closed_at: input.status === 'open' ? null : new Date().toISOString(), ref_id: null, ref_title: null });
  }
  if (Object.keys(set).length) await save(env, id, set);
  return getNote(env, id);
}
/** A line and everything under it. */
const TREE = '(WITH RECURSIVE t(id) AS (VALUES (?) UNION SELECT n.id FROM notes n JOIN t ON n.parent_id = t.id) SELECT id FROM t)';
/** Gone with everything under it. `restoreNote` brings back what went at the same moment. */
export async function deleteNote(env, id) {
  await env.DB.prepare(`UPDATE notes SET deleted_at = ? WHERE deleted_at IS NULL AND id IN ${TREE}`).bind(new Date().toISOString(), id).run();
  return { deleted: id };
}
export async function restoreNote(env, id) {
  await env.DB.prepare(`UPDATE notes SET deleted_at = NULL WHERE deleted_at = (SELECT deleted_at FROM notes WHERE id = ?) AND id IN ${TREE}`).bind(id, id).run();
  return getNote(env, id);
}
/** Really deletes what was deleted yesterday or before (cron). */
export const purgeNotes = (env, now = new Date()) => env.DB.prepare('DELETE FROM notes WHERE deleted_at < ?').bind(new Date(now - KEEP_DELETED).toISOString()).run();

/** Makes the point a task (`task` = its fields, Inbox without a date by default) or a project (`project` = { id, name, area_id }). What is written under it goes along as its notes. Asked twice it stays one. */
export async function convertNote(env, id, { to, task, project }, who = 'nic') {
  const n = await getNote(env, id);
  if (n.ref) return { note: n };
  const long = n.text.length > MAX_TITLE, short = long ? n.text.slice(0, MAX_TITLE - 1) + '…' : n.text, under = linesUnder(n.id, await notesOf(env, n.day)).join('\n');
  const more = (cut) => { const notes = [cut && n.text, under].filter(Boolean).join('\n\n'); return notes && { notes }; };
  let made;
  if (to === 'task') made = await createTask(env, { title: short, ...more(long), ...task }, who);
  else if (to === 'project') made = await createProject(env, { name: n.text, ...more(n.text.length > 100), ...project });
  else throw new InputError('to: task oder project');
  await save(env, id, { status: to, ref_id: made.id, ref_title: made.title || made.name, closed_at: new Date().toISOString() });
  return { note: await getNote(env, id), [to]: made };
}
/** „Rückgängig“ right after that: the point is open again, the task or the project (if it is still empty) goes. */
export async function revertNote(env, id) {
  const n = await getNote(env, id);
  if (!n.ref) return { note: n };
  const note = await updateNote(env, id, { status: 'open' });
  if (n.ref.gone || n.ref.done) return { note };
  if (n.status === 'task') { await deleteTask(env, n.ref.id); return { note, task: { id: n.ref.id } }; }
  if (!(await env.DB.prepare('SELECT id FROM tasks WHERE project_id = ? LIMIT 1').bind(n.ref.id).first())) await deleteProject(env, n.ref.id);
  return { note };
}
