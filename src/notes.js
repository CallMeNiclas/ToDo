// „Notizen“ (daily notes): one page of bullet points per day, for what is not a task yet. They count nowhere: not as tasks, not for the day's load, not on the icon.
import { localNow, addDays, DATE_RE } from './time.js';
import { uid, InputError, createTask, deleteTask, createProject, deleteProject } from './tasks.js';

const RECENT = 14;     // days that come with the start of the app; older ones are loaded when they are opened
const LOG_DAYS = 30;   // days per page in the logbook
const MAX_TEXT = 1000, MAX_TITLE = 200;
const ID_RE = /^[a-f0-9]{16}$/;
const CLOSED = ['done', 'dropped'];

const SELECT = `SELECT n.*, t.id AS t_id, t.title AS t_title, t.completed_at AS t_done, p.id AS p_id, p.name AS p_name FROM notes n
  LEFT JOIN tasks t ON n.status = 'task' AND t.id = n.ref_id LEFT JOIN projects p ON n.status = 'project' AND p.id = n.ref_id`;
const ORDER = 'ORDER BY n.day, n.sort, n.created_at';
/** `ref` = what it was turned into: { id, title, done, gone } (gone = deleted since). */
function rowToNote(r) {
  const out = { id: r.id, day: r.day, text: r.text, who: r.who, status: r.status, created_at: r.created_at };
  if (r.closed_at) out.closed_at = r.closed_at;
  if (r.ref_id) out.ref = { id: r.ref_id, title: r.t_title || r.p_name || r.ref_title || '', done: !!r.t_done, gone: !(r.t_id || r.p_id) };
  return out;
}
const read = async (env, where, ...args) => (await env.DB.prepare(`${SELECT} ${where} ${ORDER}`).bind(...args).all()).results.map(rowToNote);
const today = (env) => localNow(env.TIMEZONE).date;

export async function getNote(env, id) {
  const [n] = await read(env, 'WHERE n.id = ?', String(id || ''));
  if (!n) throw new InputError('Notiz nicht gefunden');
  return n;
}

/** What the app starts with: everything that is open and the last two weeks. */
export async function recentNotes(env, day = today(env)) {
  const from = addDays(day, -RECENT);
  return { from, notes: await read(env, "WHERE n.day >= ? OR n.status = 'open'", from) };
}
export const notesOf = (env, day) => read(env, 'WHERE n.day = ?', day);
export const notesBetween = (env, from, to) => read(env, 'WHERE n.day BETWEEN ? AND ?', from, to);
export const openNotes = (env) => read(env, "WHERE n.status = 'open'");
/** The last day before `day` that has notes. */
export const notesBefore = (env, day) => read(env, 'WHERE n.day = (SELECT MAX(day) FROM notes WHERE day < ?)', day);
export const notesAfter = (env, day) => read(env, 'WHERE n.day = (SELECT MIN(day) FROM notes WHERE day > ?)', day);
/** One page of the logbook: the latest days with notes, before `before` if there is one. */
export async function noteLog(env, before) {
  const notes = await read(env, `WHERE n.day IN (SELECT DISTINCT day FROM notes WHERE day < ? ORDER BY day DESC LIMIT ${LOG_DAYS})`, before && DATE_RE.test(before) ? before : '9999');
  return { notes, more: new Set(notes.map((n) => n.day)).size === LOG_DAYS };
}
/** Every word has to be in it, newest first. Compared here because SQLite does not know that Ü and ü are the same letter. */
export async function searchNotes(env, q, limit = 50) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return (await read(env, '')).filter((n) => words.every((w) => n.text.toLowerCase().includes(w))).reverse().slice(0, limit);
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

/** With the device's own id a point that is sent twice (bad connection) stays one point. */
export async function createNote(env, { id, day, text }, who = 'nic') {
  text = textOf(text);
  if (!text) throw new InputError('Text fehlt');
  day = dayOf(env, day, who);
  const own = ID_RE.test(id || '') ? id : uid(), now = new Date().toISOString();
  await env.DB.prepare('INSERT OR IGNORE INTO notes (id, day, text, who, sort, created_at, updated_at) VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM notes), ?, ?)').bind(own, day, text, who, now, now).run();
  return getNote(env, own);
}

const save = (env, id, set) => {
  const keys = Object.keys(set);
  return env.DB.prepare(`UPDATE notes SET ${keys.map((k) => k + ' = ?').join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => set[k]), new Date().toISOString(), id).run();
};
/** text, day, status (open | done | dropped). A point that became a task or project can only be opened again; the task or project stays. */
export async function updateNote(env, id, input) {
  const n = await getNote(env, id), set = {};
  if (input.text !== undefined) {
    set.text = textOf(input.text);
    if (!set.text) throw new InputError('Text fehlt');
  }
  if (input.day !== undefined) set.day = dayOf(env, input.day);
  if (input.status !== undefined && input.status !== n.status) {
    if (input.status !== 'open' && !CLOSED.includes(input.status)) throw new InputError('status: open, done oder dropped');
    if (n.ref && input.status !== 'open') throw new InputError('Die Notiz ist schon umgewandelt');
    Object.assign(set, { status: input.status, closed_at: input.status === 'open' ? null : new Date().toISOString(), ref_id: null, ref_title: null });
  }
  if (Object.keys(set).length) await save(env, id, set);
  return getNote(env, id);
}
export async function deleteNote(env, id) {
  await env.DB.prepare('DELETE FROM notes WHERE id = ?').bind(id).run();
  return { deleted: id };
}

/** Makes the point a task (`task` = its fields, Inbox without a date by default) or a project (`project` = { id, name, area_id }). Asked twice it stays one. */
export async function convertNote(env, id, { to, task, project }, who = 'nic') {
  const n = await getNote(env, id);
  if (n.ref) return { note: n };
  const long = n.text.length > MAX_TITLE, short = long ? n.text.slice(0, MAX_TITLE - 1) + '…' : n.text;
  let made;
  if (to === 'task') made = await createTask(env, { title: short, ...(long && { notes: n.text }), ...task }, who);
  else if (to === 'project') made = await createProject(env, { name: n.text, ...(n.text.length > 100 && { notes: n.text }), ...project });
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
