// „Notizen“: pages per day, turning points into tasks and projects, offline repeats, search, Claude's tools.
// Runs on an in-memory SQLite with the real migrations:  node scripts/test-notes.mjs
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv } from './lib/db.mjs';
import * as N from '../src/notes.js';
import * as T from '../src/tasks.js';
import { handleApi } from '../src/api.js';
import { callTool } from '../src/mcp.js';

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-29T09:00:00Z') }); // a Tuesday
const { env } = testEnv(), eq = assert.deepEqual, fails = (p, re) => assert.rejects(p, re);
const api = async (path, method = 'GET', body) => { const r = await handleApi(new Request('https://x.test/api' + path, { method, ...(body && { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }) }), env); return { code: r.status, ...(await r.json()) }; };
const texts = (l) => l.map((n) => n.text);
let n = 0;
const ok = (name) => { n++; console.log('✓', name); };
const id = (x) => String(x).padStart(16, '0');

{
  const a = await api('/notes', 'POST', { id: id(1), day: '2026-12-29', text: '  Regal   zu dunkel?\n' });
  eq([a.code, a.text, a.who, a.status], [201, 'Regal zu dunkel?', 'nic', 'open']);
  await api('/notes', 'POST', { id: id(1), day: '2026-12-29', text: 'Regal zu dunkel?' });
  await api('/notes', 'POST', { id: id(2), day: '2026-12-29', text: 'Übergabe klären' });
  await api('/notes', 'POST', { id: id(3), day: '2027-05-01', text: 'Uhr geht vor' });
  eq(texts(await N.notesOf(env, '2026-12-29')), ['Regal zu dunkel?', 'Übergabe klären', 'Uhr geht vor'], 'doppelt gesendet bleibt einmal, Zukunft wird heute');
  eq((await api('/notes', 'POST', { text: '   ' })).code, 400);
  eq((await api('/notes', 'POST', { text: 'x', day: 'morgen' })).code, 400);
  ok('anlegen: Reihenfolge, doppelt gesendet, falsche Uhr am Gerät');
}
{
  await N.createNote(env, { day: '2026-12-22', text: 'Alt und offen' }); await N.createNote(env, { day: '2026-12-01', text: 'Sehr alt, offen' });
  const old = await N.createNote(env, { day: '2026-12-01', text: 'Sehr alt, fertig' }); await N.updateNote(env, old.id, { status: 'done' });
  const b = await api('/bootstrap');
  eq(b.notesFrom, '2026-12-15'); eq(texts(b.notes), ['Sehr alt, offen', 'Alt und offen', 'Regal zu dunkel?', 'Übergabe klären', 'Uhr geht vor']);
  eq(texts((await api('/notes?day=2026-12-01')).notes), ['Sehr alt, offen', 'Sehr alt, fertig']);
  eq((await api('/notes?before=2026-12-22')).notes[0].day, '2026-12-01'); eq((await api('/notes?before=2026-12-01')).notes, []);
  const log = await api('/notes?log='); eq([log.notes.length, log.more], [6, false]); eq((await api('/notes?log=2026-12-22')).notes.length, 2);
  eq(texts((await api('/notes?q=' + encodeURIComponent('ÜBERGABE klä'))).notes), ['Übergabe klären']); eq((await api('/notes?q=')).code, 200);
  ok('Tage: Start mit offenen und zwei Wochen, zurückblättern, Logbuch, Suche mit Umlaut');
}
{
  let r = await api(`/notes/${id(1)}/convert`, 'POST', { to: 'task', task: { id: id(11) } });
  eq([r.note.status, r.note.ref.id, r.task.title, r.task.project_id, r.task.due_date], ['task', id(11), 'Regal zu dunkel?', 'inbox', null]);
  r = await api(`/notes/${id(1)}/convert`, 'POST', { to: 'task', task: { id: id(11) } });
  eq((await T.listOpenTasks(env)).filter((t) => t.title === 'Regal zu dunkel?').length, 1, 'zweimal gesendet: eine Aufgabe');
  eq((await api(`/notes/${id(1)}`, 'PATCH', { status: 'done' })).code, 400);
  await T.updateTask(env, id(11), { title: 'Lampe tauschen' }); eq((await N.getNote(env, id(1))).ref.title, 'Lampe tauschen');
  await T.completeTask(env, id(11)); eq((await N.getNote(env, id(1))).ref.done, true);
  await T.uncompleteTask(env, id(11)); await T.deleteTask(env, id(11)); eq([(await N.getNote(env, id(1))).ref.gone, (await N.getNote(env, id(1))).ref.title], [true, 'Regal zu dunkel?']);
  eq((await api(`/notes/${id(1)}`, 'PATCH', { status: 'open' })).ref, undefined);
  ok('zu Aufgabe: einmal, Verweis folgt der Aufgabe, erledigt und gelöscht');
}
{
  const area = await T.createProject(env, { name: 'Firma', kind: 'area' });
  let r = await api(`/notes/${id(2)}/convert`, 'POST', { to: 'project', project: { id: id(22), area_id: area.id } });
  eq([r.note.status, r.project.id, r.project.name, r.project.parent_id], ['project', id(22), 'Übergabe klären', area.id]);
  r = await api(`/notes/${id(2)}/revert`, 'POST', {}); eq([r.note.status, (await T.listProjects(env)).some((p) => p.id === id(22))], ['open', false]);
  await N.convertNote(env, id(2), { to: 'project', project: { id: id(23) } }); await T.createTask(env, { title: 'drin', project_id: id(23) });
  await N.revertNote(env, id(2)); eq((await T.listProjects(env)).some((p) => p.id === id(23)), true, 'ein Projekt mit Aufgaben bleibt');
  await N.convertNote(env, id(2), { to: 'task', task: { id: id(24) } }); r = await api(`/notes/${id(2)}/revert`, 'POST', {}); eq([r.note.status, await T.getTask(env, id(24))], ['open', null]);
  const long = await N.createNote(env, { text: 'wort '.repeat(100) }); const t = (await N.convertNote(env, long.id, { to: 'task' })).task; eq([t.title.length, t.notes.length], [200, 499]);
  eq((await api(`/notes/${long.id}`, 'DELETE')).deleted, long.id); eq((await api(`/notes/${long.id}`, 'PATCH', { text: 'x' })).code, 400);
  ok('zu Projekt, rückgängig, langer Text, löschen');
}
{
  let r = await callTool(env, 'add_notes', { notes: [{ text: 'Podcast merken' }, { text: 'übergabe  klären' }, { text: 'Später', day: '2026-12-31' }, { text: 'Gestern', day: '2026-12-28' }] });
  eq(r.created.map((x) => [x.text, x.by, x.day, !!x.already_there]), [['Podcast merken', 'claude', '2026-12-29', false], ['Übergabe klären', 'nic', '2026-12-29', true], ['Gestern', 'claude', '2026-12-28', false]]); eq(r.failures.length, 1);
  const [pod, , yest] = r.created;
  r = await callTool(env, 'get_notes', {}); eq([texts(r.notes_today), texts(r.open_earlier)], [['Regal zu dunkel?', 'Übergabe klären', 'Uhr geht vor', 'Podcast merken'], ['Sehr alt, offen', 'Alt und offen', 'Gestern']]);
  eq(texts((await callTool(env, 'get_notes', { day: '2026-12-01' })).notes), ['Sehr alt, offen', 'Sehr alt, fertig']); eq((await callTool(env, 'get_notes', { day: '2026-12-01', open: true })).notes.length, 1);
  eq((await callTool(env, 'get_notes', { open: true })).notes.length, 7); eq(texts((await callTool(env, 'get_notes', { search: 'podcast' })).notes), ['Podcast merken']); eq((await callTool(env, 'get_notes', { from_date: '2026-12-20', to_date: '2026-12-28' })).notes.length, 2);
  await fails(callTool(env, 'get_notes', { day: 'gestern' }), /Format/);
  r = await callTool(env, 'update_notes', { notes: [{ id: yest.id, status: 'dropped' }, { id: 'gibtsnicht', text: 'x' }, { id: pod.id, text: 'Podcast über Lager' }] }); eq([r.updated.map((x) => x.status), r.failures.length], [['dropped', 'open'], 1]);
  r = await callTool(env, 'convert_notes', { notes: [{ id: pod.id, to: 'task', when: '2026-12-30', priority: 2, project: 'Firma' }, { id: id(3), to: 'project', name: 'Uhren', area: 'Firma' }, { id: pod.id, to: 'task' }] });
  eq([r.converted[0].task.due_date, r.converted[0].task.title, r.converted[0].task.project, r.converted[0].note.became.type, r.converted[1].project.name, r.failures.length], ['2026-12-30', 'Podcast über Lager', 'Firma', 'task', 'Uhren', 1]);
  eq((await callTool(env, 'get_overview', {})).open_notes, { today: 2, earlier: 2 });
  ok('Claude: lesen, eintragen ohne Dopplung, ändern, umwandeln');
}
console.log(`${n} Gruppen ok`);
