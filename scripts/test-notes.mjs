// „Notizen“: pages per day, turning points into tasks and projects, offline repeats, search, Claude's tools.
// Runs on an in-memory SQLite with the real migrations:  node scripts/test-notes.mjs
import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { testEnv } from './lib/db.mjs';
import * as N from '../src/notes.js';
import * as T from '../src/tasks.js';
import { handleApi } from '../src/api.js';
import { callTool } from '../src/mcp.js';
import { hashtags } from '../public/js/notes.js';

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
  eq(b.notesFrom, '2026-12-15'); eq(texts(b.notes), ['Sehr alt, offen', 'Sehr alt, fertig', 'Alt und offen', 'Regal zu dunkel?', 'Übergabe klären', 'Uhr geht vor']);
  eq(texts((await api('/notes?day=2026-12-01')).notes), ['Sehr alt, offen', 'Sehr alt, fertig']);
  eq((await api('/notes?before=2026-12-22')).notes[0].day, '2026-12-01'); eq((await api('/notes?before=2026-12-01')).notes, []);
  const log = await api('/notes?log='); eq([log.notes.length, log.more], [6, false]); eq((await api('/notes?log=2026-12-22')).notes.length, 2);
  eq(texts((await api('/notes?q=' + encodeURIComponent('ÜBERGABE klä'))).notes), ['Übergabe klären']); eq((await api('/notes?q=')).code, 200);
  ok('Tage: Start mit zwei Wochen und allen Tagen mit Offenem, zurückblättern, Logbuch, Suche mit Umlaut');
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
  // pages of their own: lines under a line, in between, moved, deleted and brought back
  const tree = async (day) => { const all = await N.notesOf(env, day); return all.map((x) => (x.parent ? all.find((y) => y.id === x.parent).text + ' > ' : '') + x.text); };
  const D = '2026-12-10'; await api('/notes', 'POST', { id: id(41), day: D, text: 'Stehtische' }); await api('/notes', 'POST', { id: id(42), day: D, text: 'Danach' });
  let r = await api('/notes', 'POST', { id: id(43), parent: id(41), text: '12 Stück' }); eq([r.day, r.parent], [D, id(41)], 'die Zeile gehört zum Tag der Seite');
  await api('/notes', 'POST', { id: id(44), parent: id(43), text: 'auch in Weiß' }); await api('/notes', 'POST', { id: id(45), parent: id(41), text: 'im Lager zählen' });
  await api('/notes', 'POST', { id: id(46), parent: id(41), after: id(43), text: 'dazwischen' }); await api('/notes', 'POST', { id: id(47), day: D, after: id(41), text: 'Eingefügt' });
  eq(await tree(D), ['Stehtische', 'Eingefügt', 'Danach', 'Stehtische > 12 Stück', 'Stehtische > dazwischen', '12 Stück > auch in Weiß', 'Stehtische > im Lager zählen']);
  eq((await N.openNotes(env)).some((x) => x.parent), false, 'Unterzeilen zählen nicht als offen'); eq((await api('/notes?id=' + id(44))).notes.length, 7);
  eq((await api(`/notes/${id(43)}`, 'PATCH', { day: '2026-12-11' })).code, 400); await api(`/notes/${id(41)}`, 'PATCH', { day: '2026-12-11' }); eq([(await tree(D)).length, (await tree('2026-12-11')).length], [2, 5]);
  await api(`/notes/${id(45)}`, 'DELETE'); mock.timers.tick(1000); await api(`/notes/${id(41)}`, 'DELETE'); eq(await tree('2026-12-11'), []); eq((await api(`/notes/${id(43)}`, 'PATCH', { text: 'x' })).code, 400);
  await api(`/notes/${id(41)}/restore`, 'POST', {}); await api(`/notes/${id(41)}/restore`, 'POST', {}); eq(await tree('2026-12-11'), ['Stehtische', 'Stehtische > 12 Stück', 'Stehtische > dazwischen', '12 Stück > auch in Weiß'], 'was vorher gelöscht war, bleibt weg');
  r = await api(`/notes/${id(41)}/convert`, 'POST', { to: 'task', task: { id: id(48) } }); eq(r.task.notes, '- 12 Stück\n  - auch in Weiß\n- dazwischen');
  await api(`/notes/${id(41)}`, 'DELETE'); await api(`/notes/${id(41)}/restore`, 'POST', {}); eq((await N.getNote(env, id(41))).ref.id, id(48), 'der Verweis kommt mit zurück'); await T.deleteTask(env, id(48));
  await api(`/notes/${id(41)}`, 'DELETE'); r = await api('/notes', 'POST', { id: id(49), parent: id(41), text: 'Später gesendet' }); eq([r.code, r.day, r.parent], [201, '2026-12-29', undefined], 'nichts geht verloren'); await N.deleteNote(env, id(49));
  const rows = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM notes WHERE deleted_at IS NOT NULL').first()).n; eq(await rows(), 7); await N.purgeNotes(env); eq(await rows(), 7); await N.purgeNotes(env, new Date(Date.now() + 25 * 3600e3)); eq(await rows(), 0);
  for (const x of [42, 47]) await N.deleteNote(env, id(x));
  ok('Unterseiten: Reihenfolge, Tag, löschen mit allem darunter, zurückholen, Aufräumen');
}
{
  eq(hashtags('Andere Lampe? #Idee  für Halle 4 #über-uns'), { text: 'Andere Lampe? für Halle 4', labels: ['Idee', 'über-uns'] }); eq(hashtags('Kunde #4711, C#sharp'), { text: 'Kunde #4711, C#sharp', labels: [] }); eq(hashtags('#Idee'), { text: '#Idee', labels: [] });
  const D = '2026-12-05', add = (i, text, x) => api('/notes', 'POST', { id: id(i), day: D, text, ...x }), labs = async () => (await api('/bootstrap')).noteLabels.map((l) => l.name);
  let r = await add(51, 'Lampe tauschen', { labels: ['Idee', ' idee ', '#Büro'] }); eq(r.labels, ['Idee', 'Büro']); await add(52, 'Zwei Leitern', { labels: ['IDEE'] }); await add(53, 'nur Seite', { parent: id(52), labels: ['büro'] }); eq((await N.getNote(env, id(53))).labels, ['Büro']);
  r = (await api('/bootstrap')).noteLabels; eq([r.map((l) => l.name), new Set(r.map((l) => l.color)).size], [['Idee', 'Büro'], 2]); eq((await T.listOpenTasks(env)).flatMap((t) => t.labels), [], 'die Tags der Aufgaben bleiben unberührt');
  eq(texts((await api('/notes?label=b%C3%BCro')).notes).length, 3, 'ganze Tage'); eq(texts((await api('/notes?q=idee')).notes), ['Zwei Leitern', 'Lampe tauschen']);
  r = (await api('/notes?q=leitern%20seite')).notes; eq([texts(r), r[0].under], [['nur Seite'], 'Zwei Leitern'], 'Suche findet die Unterseite, der Punkt darüber zählt mit'); eq(texts((await api('/notes?q=leitern')).notes), ['Zwei Leitern']);
  await api('/notes/labels', 'PUT', { name: 'Idee', to: 'Ideen', color: '#af62e0' }); await api('/notes/labels', 'PUT', { name: 'Idee', to: 'Ideen', color: '#af62e0' }); eq([(await N.getNote(env, id(51))).labels, await labs()], [['Ideen', 'Büro'], ['Ideen', 'Büro']], 'umbenannt, auch doppelt gesendet');
  await api('/notes/labels', 'PUT', { name: 'Ideen', to: 'Büro' }); eq([(await N.getNote(env, id(51))).labels, await labs()], [['Büro'], ['Büro']], 'gleicher Name: aus zwei wird eins');
  eq((await api('/notes/labels', 'PUT', { name: 'Neu', color: 'red' })).code, 400); await api('/notes/labels', 'PUT', { name: 'Neu' }); eq(await labs(), ['Büro', 'Neu']); await api('/notes/labels', 'PUT', { name: 'büro', to: 'BÜRO' }); eq((await N.getNote(env, id(53))).labels, ['BÜRO']);
  await api('/notes/labels', 'PUT', { name: 'BÜRO', gone: true }); await api('/notes/labels', 'PUT', { name: 'BÜRO', gone: true }); eq([(await N.getNote(env, id(51))).labels, await labs()], [undefined, ['Neu']]);
  await api(`/notes/${id(51)}`, 'PATCH', { labels: ['Neu'] }); await api(`/notes/${id(51)}`, 'PATCH', { labels: [] }); eq((await N.getNote(env, id(51))).labels, undefined); await api('/notes/labels', 'PUT', { name: 'Neu', gone: true }); for (const x of [51, 52]) await N.deleteNote(env, id(x));
  ok('Labels: aus dem Text, anlegen, Farbe, umbenennen, zusammenlegen, löschen, Suche');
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
  const top = (await callTool(env, 'add_notes', { notes: [{ text: 'Stehtische', labels: ['Idee'] }] })).created[0]; eq(top.labels, ['Idee']);
  r = await callTool(env, 'add_notes', { notes: [{ text: '12 Stück', parent_id: top.id }, { text: '12  stück', parent_id: top.id }, { text: 'x', parent_id: 'gibtsnicht' }] }); eq([r.created.map((x) => !!x.already_there), r.failures.length], [[false, true], 1]);
  r = await callTool(env, 'get_notes', {}); eq([r.labels, r.notes_today.at(-1).lines.map((l) => [l.text, l.by])], [['Idee'], [['12 Stück', 'claude']]]);
  r = await callTool(env, 'get_notes', { label: 'idee' }); eq([texts(r.notes), r.notes[0].lines.length], [['Stehtische'], 1]); r = await callTool(env, 'get_notes', { search: '12 stück' }); eq(r.notes[0].under, { id: top.id, text: 'Stehtische' });
  r = await callTool(env, 'update_notes', { notes: [{ id: top.id, labels: ['Idee', 'Lager'] }] }); eq(r.updated[0].labels, ['Idee', 'Lager']); eq((await callTool(env, 'get_overview', {})).open_notes, { today: 3, earlier: 2 });
  ok('Claude: lesen, eintragen ohne Dopplung, ändern, umwandeln');
}
console.log(`${n} Gruppen ok`);
