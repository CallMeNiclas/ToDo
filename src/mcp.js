// MCP server (Streamable HTTP, JSON responses, stateless) – lets Claude read and manage NTD's.
import * as T from './tasks.js';
import { listEvents, GoogleNotConnected } from './google.js';
import { localNow, addDays, isoWeekday, zonedToUtc, DATE_RE } from './time.js';
import { taskChanged, widgetsStale } from './native.js';
import { later } from './util.js';
import { getStats, getWrapped, totals, focusTotals } from './stats.js';
import { listHabits, logHabit, habitView, createHabit, updateHabit, deleteHabit } from './habits.js';
import { listBreaks, saveBreak, endBreak } from './breaks.js';
import { taskHistory } from './history.js';
import * as N from './notes.js';
import { isAnytime, isMission, missionDay, missionOk, TOP_N, byWhen, habitCategory, HABIT_ICONS } from '../public/js/rules.js';

const PROTOCOL_VERSIONS = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const taskFields = {
  title: { type: 'string' },
  notes: { type: 'string', description: 'Notizen (Markdown erlaubt)' },
  project: { type: 'string', description: 'Projekt: ID, Name oder Pfad "Bereich/Projekt". Standard: Inbox.' },
  heading: { type: ['string', 'null'], description: 'Überschrift im Projekt (ID oder Titel). null entfernt sie.' },
  when: { type: ['string', 'null'], description: 'Wann: "today", "evening" (Heute Abend), "anytime" (Jederzeit, ohne Datum) oder ein Datum YYYY-MM-DD.' },
  due_date: { type: ['string', 'null'], description: 'Alternativ zu when: Datum YYYY-MM-DD (lokal Europe/Berlin)' },
  due_time: { type: ['string', 'null'], description: 'Uhrzeit HH:MM. Mit Uhrzeit kommt automatisch eine Push-Erinnerung.' },
  deadline: { type: ['string', 'null'], description: 'Deadline YYYY-MM-DD (spätestens fertig). Eigenes Feld – nicht in Notizen schreiben.' },
  priority: { type: 'integer', minimum: 1, maximum: 4, description: '1 = höchste … 4 = keine' },
  daily_mission: { type: 'boolean', description: 'true = Daily Mission für den Tag der Aufgabe (when/due_date, sonst Deadline; ganz ohne Datum: heute), false = keine mehr. Höchstens 2 pro Tag. Nur für P1 oder Deadline an diesem Tag: jede andere Aufgabe wird dadurch automatisch P1, das Nic vorher sagen.' },
  duration_min: { type: ['integer', 'null'] },
  labels: { type: 'array', items: { type: 'string' }, description: 'Labels/Tags (ersetzt die bisherigen)' },
  recurrence: {
    type: ['object', 'null'],
    description: 'Wiederholung, z. B. {freq:"day"}, {freq:"week",days:[1,4]} (1=Mo), {freq:"month",day:15}, {freq:"year"}. Braucht ein Datum.',
    properties: { freq: { type: 'string', enum: ['day', 'week', 'month', 'year'] }, interval: { type: 'integer' }, days: { type: 'array', items: { type: 'integer' } }, day: { type: 'integer' } },
  },
  reminders: {
    type: 'array',
    description: 'Push-Erinnerungen (ersetzt bisherige): {"before": Minuten} (braucht due_time), {"at": "YYYY-MM-DDTHH:MM"} oder {"time": "HH:MM"} am Datum.',
    items: { type: 'object', properties: { before: { type: 'integer' }, at: { type: 'string' }, time: { type: 'string' } } },
  },
  place: { type: ['string', 'null'], description: 'Ort für Standort-Erinnerung (Name, siehe list_places)' },
  place_event: { type: 'string', enum: ['arrive', 'leave'] },
};

const TOOLS = [
  { name: 'get_overview', description: 'Überblick für heute: Heute, Heute Abend, überfällig, Deadlines der nächsten 7 Tage, Termine aus Google Kalender. Guter Startpunkt.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  { name: 'get_week', description: 'Woche für das Briefing (Sonntagabend: die kommende Woche planen). Je Tag Montag bis Sonntag: Daily Missions mit Stand, freie Plätze, was sich dafür eignet (P1 oder Deadline an dem Tag), die übrigen Aufgaben und die Termine; dazu P1 ohne Datum. Gesetzt werden Daily Missions mit update_tasks (due_date + daily_mission).', inputSchema: { type: 'object', properties: { from_date: { type: 'string', description: 'Ein Tag der Woche (YYYY-MM-DD). Ohne Angabe diese Woche, am Sonntag die nächste.' } } }, annotations: { readOnlyHint: true } },
  {
    name: 'find_tasks',
    description: 'Offene Aufgaben suchen. Listen wie in Things: today (inkl. überfällig & Heute Abend), evening, upcoming (geplant, ab morgen), anytime (Jederzeit: ohne Datum oder mit Label „jederzeit“, ohne Inbox), inbox, overdue, all.',
    inputSchema: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['today', 'evening', 'upcoming', 'anytime', 'inbox', 'overdue', 'all'] },
        project: { type: 'string', description: 'Projekt oder Bereich (ID/Name/Pfad), Bereiche schließen ihre Projekte ein' },
        label: { type: 'string' }, priority: { type: 'integer' }, search: { type: 'string' },
        min_postponed: { type: 'integer', description: 'Nur einmalige Aufgaben, die mindestens so oft verschoben wurden' },
        from_date: { type: 'string' }, to_date: { type: 'string' }, limit: { type: 'integer', default: 100 },
      },
    },
    annotations: { readOnlyHint: true },
  },
  { name: 'get_task', description: 'Eine Aufgabe inkl. Notizen und Checkliste.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }, annotations: { readOnlyHint: true } },
  { name: 'get_task_history', description: 'Historie einer Aufgabe: wer sie wann angelegt hat (Nic oder Claude), wie oft und von wem sie verschoben wurde (altes → neues Datum). Gezählt wird bei einmaligen Aufgaben jeder Wechsel auf ein späteres Datum; ab 5 wird sie automatisch P2, ab 10 P1. Geht auch für erledigte Aufgaben.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }, annotations: { readOnlyHint: true } },
  {
    name: 'add_tasks',
    description: 'Aufgaben anlegen. checklist: Liste von Checklistenpunkten (Texte).',
    inputSchema: { type: 'object', properties: { tasks: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', properties: { ...taskFields, checklist: { type: 'array', items: { type: 'string' } } }, required: ['title'] } } }, required: ['tasks'] },
  },
  {
    name: 'update_tasks',
    description: 'Aufgaben ändern (nur angegebene Felder).',
    inputSchema: { type: 'object', properties: { tasks: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', properties: { id: { type: 'string' }, ...taskFields }, required: ['id'] } } }, required: ['tasks'] },
  },
  { name: 'complete_tasks', description: 'Aufgaben abhaken (wiederkehrende springen aufs nächste Datum).', inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, minItems: 1 } }, required: ['ids'] } },
  { name: 'reopen_tasks', description: 'Erledigte Aufgaben wieder öffnen.', inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, minItems: 1 } }, required: ['ids'] } },
  { name: 'delete_tasks', description: 'Aufgaben endgültig löschen. Nur auf ausdrücklichen Wunsch.', inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, minItems: 1 } }, required: ['ids'] }, annotations: { destructiveHint: true } },
  { name: 'find_completed_tasks', description: 'Logbuch: zuletzt erledigte Aufgaben.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', default: 30 } } }, annotations: { readOnlyHint: true } },
  { name: 'list_projects', description: 'Bereiche, Projekte (mit Überschriften) und Anzahl offener Aufgaben.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  {
    name: 'manage_project',
    description: 'Bereich oder Projekt anlegen/ändern/löschen. kind "area" = Bereich (z. B. Fundus7), "project" = Projekt, optional in einem Bereich (area). Löschen entfernt alle Aufgaben darin.',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['create', 'update', 'delete'] }, id: { type: 'string' }, kind: { type: 'string', enum: ['area', 'project'] }, name: { type: 'string' }, area: { type: ['string', 'null'] }, notes: { type: 'string' }, color: { type: 'string' } }, required: ['action'] },
  },
  {
    name: 'manage_heading',
    description: 'Überschrift in einem Projekt anlegen, umbenennen oder löschen (Aufgaben bleiben erhalten).',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['create', 'update', 'delete'] }, id: { type: 'string' }, project: { type: 'string' }, title: { type: 'string' } }, required: ['action'] },
  },
  { name: 'list_calendar_events', description: 'Google-Kalender-Termine (nur lesen).', inputSchema: { type: 'object', properties: { from_date: { type: 'string' }, to_date: { type: 'string' } } }, annotations: { readOnlyHint: true } },
  { name: 'get_stats', description: 'Statistik: erledigte Aufgaben heute, diese Woche, diesen Monat, dieses Jahr, gesamt sowie pro Monat. Dazu Fokuszeit (Pomodoro) in Minuten. Mit month (YYYY-MM) zusätzlich der Monatsrückblick (Wrapped): bester Tag, Top-Projekte, Tageszeit, Prio-1, Deadlines, Fokuszeit.', inputSchema: { type: 'object', properties: { month: { type: 'string', description: 'YYYY-MM' } } }, annotations: { readOnlyHint: true } },
  { name: 'get_habits', description: 'Habits mit Stand heute bzw. diese Woche, Ziel und Serie. Habits sind keine Aufgaben. Arten: check (abhaken), number (Tagesstand, z. B. Schritte), focus (Fokuszeit in Minuten), sleep (letzte Nacht aus Apple Health, Naps zählen mit).', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  { name: 'log_habit', description: 'Habit eintragen: abhaken (value 1, zurücknehmen 0), Tagesstand setzen (value = ganzer Stand des Tages) oder Fokus-Minuten setzen. Kommt etwas dazu, z. B. ein Glas Wasser, add statt value nehmen (bei Habits mit adds_up der Normalfall, Einheit beachten: 250 ml = 0.25 bei Liter). Ohne date gilt heute.', inputSchema: { type: 'object', properties: { habit: { type: 'string', description: 'ID oder Name' }, value: { type: 'number', description: 'Beim Abhaken ohne Angabe 1' }, add: { type: 'number', description: 'Menge, die zum Stand des Tages dazukommt (nur kind number), negativ nimmt sie zurück' }, date: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['habit'] } },
  {
    name: 'manage_habit',
    description: 'Habit anlegen, ändern oder löschen. Vor dem Anlegen mit get_habits prüfen, ob es ihn schon gibt. Ein neues Ziel gilt ab heute, alte Tage behalten ihres. Art und Rhythmus stehen fest, sobald es Einträge gibt. Löschen nur auf ausdrücklichen Wunsch.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'update', 'delete'] },
        habit: { type: 'string', description: 'ID oder Name (bei update und delete)' },
        name: { type: 'string', description: 'Name, bei update der neue Name' },
        kind: { type: 'string', enum: ['check', 'number', 'focus'], description: 'check = abhaken (Standard), number = Zahl eintragen (z. B. Schritte), focus = Fokuszeit in Minuten' },
        period: { type: 'string', enum: ['day', 'week'], description: 'täglich (Standard) oder wöchentlich' },
        goal: { type: 'number', description: 'Ziel je Tag bzw. Woche: check wöchentlich 1–7 (Mal pro Woche), number = Zahl (0 = nur notieren, z. B. Gewicht), focus = Minuten, Schlaf = Minuten für Mo–Fr. Bei check täglich weglassen.' },
        goal_weekend: { type: ['number', 'null'], description: 'Eigenes Ziel für Sa und So: Schlaf in Minuten, täglich auch bei number und focus. null = am Wochenende wie sonst (nicht bei Schlaf)' },
        wake: { type: 'string', description: 'Nur Schlaf: Aufstehen Mo–Fr (HH:MM), daraus und aus dem Ziel ergibt sich die Bettzeit' },
        wake_weekend: { type: 'string', description: 'Nur Schlaf: Aufstehen Sa und So (HH:MM)' },
        unit: { type: 'string', description: 'Einheit bei number, z. B. "Schritte", "kg", "ml"' },
        adds_up: { type: 'boolean', description: 'Nur number: true = jeder Eintrag kommt zum Stand des Tages dazu (z. B. Wasser), false = der Eintrag ist der ganze Stand (z. B. Schritte). Sonst passend zu Name und Einheit gewählt' },
        category: { type: 'string', description: 'z. B. Bewegung, Supplements, Kopf oder eine eigene' },
        reminders: { type: 'array', items: { type: 'string' }, description: 'Uhrzeiten HH:MM (mehrere möglich, ersetzt bisherige). Erinnert wird nur, solange das Ziel offen ist.' },
        days: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 7 }, description: 'Nur wöchentlich: feste Wochentage (1 = Montag), leer = egal, an welchen. Nur an diesen Tagen steht er in „Heute“ und wird erinnert. Bei check das Ziel (goal) auf die Anzahl der Tage setzen, z. B. Mo–Fr = 5' },
        focus_min: { type: ['integer', 'null'], description: 'Fokus-Timer in Minuten für check und number, null = ohne' },
        show_in_today: { type: 'boolean', description: 'In „Heute“ zeigen (Standard ja)' },
        show_in_widget: { type: 'boolean', description: 'Oben im iPhone-Widget „Heute“ zeigen (Standard ja)' },
        icon: { type: 'string', enum: HABIT_ICONS, description: 'Sonst passend zum Namen gewählt' },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_break',
    description: 'Urlaub & Pause: ein Zeitraum, in dem Habits pausieren (keine Erinnerung, Serie und Quote bleiben stehen) oder ein eigenes Ziel haben. set = eintragen oder den laufenden Zeitraum ändern, end = beenden. Was läuft und geplant ist, steht in get_habits unter breaks. Beginn höchstens 3 Tage rückwirkend. Nur auf Wunsch des Nutzers eintragen.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['set', 'end'] },
        id: { type: 'string', description: 'ID aus get_habits → breaks, nur für einen geplanten Zeitraum nötig. Ohne id gilt der laufende.' },
        kind: { type: 'string', enum: ['holiday', 'sick', 'pause'], description: 'holiday = Urlaub (Standard), sick = Krank, pause = Anderes, z. B. Messe' },
        from: { type: 'string', description: 'Erster Tag YYYY-MM-DD, Standard heute' },
        to: { type: ['string', 'null'], description: 'Letzter Tag YYYY-MM-DD, null = offen (z. B. bei Krank)' },
        habits: {
          type: 'array', description: 'Regel je Habit. Weglassen = alle pausieren. Nicht genannte laufen normal weiter (bei einer Änderung bleiben sie, wie sie sind).',
          items: { type: 'object', properties: { habit: { type: 'string', description: 'ID oder Name' }, mode: { type: 'string', enum: ['pause', 'goal', 'normal'] }, goal: { type: 'number', description: 'Bei mode goal: eigenes Ziel je Tag bzw. Woche (Schlaf in Minuten)' } }, required: ['habit', 'mode'] },
        },
        end_from: { type: 'string', enum: ['today', 'tomorrow'], description: 'Bei end: ab wann wieder die normalen Ziele gelten (Standard today)' },
      },
      required: ['action'],
    },
  },
  {
    name: 'get_notes',
    description: 'Notizen („Daily Notes“) lesen: ein Schmierblatt je Tag mit losen Punkten, die noch keine Aufgaben sind. Jeder Punkt kann eine eigene Seite haben, was dort steht, kommt als lines mit. labels sind eigene Labels der Notizen, nicht die der Aufgaben. Ohne Angabe: die Punkte von heute und alle offenen aus den Vortagen. day = ein Tag, from_date/to_date = Zeitraum, open = nur offene (allein: alle offenen, egal von wann), label = nur Punkte mit diesem Label, search = Text und Labels in allen Notizen (under = der Punkt, auf dessen Seite der Treffer steht). by = wer den Punkt eingetragen hat; status: open, done (abgehakt), dropped (verworfen), task/project (umgewandelt, mit became).',
    inputSchema: { type: 'object', properties: { day: { type: 'string', description: 'YYYY-MM-DD' }, from_date: { type: 'string' }, to_date: { type: 'string' }, open: { type: 'boolean' }, label: { type: 'string' }, search: { type: 'string' } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'add_notes',
    description: 'Punkte in die Notizen eintragen, z. B. Halbgares aus einem Gehirndump. Ein kurzer Gedanke je Punkt, ohne Priorität, Datum oder Dauer. Mit parent_id auf die Seite eines vorhandenen Punkts, z. B. für Einzelheiten dazu. labels = Labels der Notizen; vorhandene bevorzugen (stehen in get_notes), neue entstehen von selbst. Sie sind in der App als „Claude“ gekennzeichnet. Was klar eine Aufgabe ist, gehört in add_tasks. Einen Punkt, der wortgleich schon offen ist, gibt es kein zweites Mal.',
    inputSchema: { type: 'object', properties: { notes: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', properties: { text: { type: 'string' }, day: { type: 'string', description: 'YYYY-MM-DD, Standard heute, nicht in der Zukunft' }, parent_id: { type: 'string', description: 'ID des Punkts, auf dessen Seite es gehört' }, labels: { type: 'array', items: { type: 'string' } } }, required: ['text'] } } }, required: ['notes'] },
  },
  {
    name: 'update_notes',
    description: 'Notizen ändern: text, labels (ersetzt alle, [] = keine), day oder status (open = wieder offen, done = abgehakt, dropped = verworfen). Abhaken und verwerfen nur, wenn Nic es im Gespräch gesagt oder bestätigt hat.',
    inputSchema: { type: 'object', properties: { notes: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' }, day: { type: 'string' }, labels: { type: 'array', items: { type: 'string' } }, status: { type: 'string', enum: ['open', 'done', 'dropped'] } }, required: ['id'] } } }, required: ['notes'] },
  },
  {
    name: 'convert_notes',
    description: 'Notizen in eine Aufgabe (to "task") oder ein Projekt (to "project") umwandeln. Erst vorschlagen und nur nach Nics Zusage ausführen. Der Punkt bleibt mit Verweis sichtbar. Aufgabe: Felder wie bei add_tasks, title ist ohne Angabe der Text der Notiz, ohne project landet sie in der Inbox. Was auf der Seite des Punkts steht, kommt in die Notizen der Aufgabe oder des Projekts. Projekt: name (ohne Angabe der Text) und area (Bereich).',
    inputSchema: { type: 'object', properties: { notes: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', properties: { id: { type: 'string', description: 'ID der Notiz' }, to: { type: 'string', enum: ['task', 'project'] }, name: { type: 'string', description: 'Name des Projekts' }, area: { type: ['string', 'null'], description: 'Bereich des Projekts' }, ...taskFields }, required: ['id', 'to'] } } }, required: ['notes'] },
  },
  { name: 'list_places', description: 'Orte für Standort-Erinnerungen.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  { name: 'add_place', description: 'Ort anlegen (iPhone-Kurzbefehl-Automation nötig, siehe App-Einstellungen).', inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
];

// ---------- helpers ----------
async function ctx(env) {
  const [projects, headings, places] = await Promise.all([T.listProjects(env), T.listHeadings(env), T.listPlaces(env)]);
  return { projects, headings, places, today: localNow(env.TIMEZONE).date };
}
function projectPath(c, id) {
  const p = c.projects.find((x) => x.id === id);
  if (!p) return id;
  const a = p.parent_id ? c.projects.find((x) => x.id === p.parent_id) : null;
  return a ? `${a.name} / ${p.name}` : p.name;
}
function resolveProject(c, ref) {
  if (ref === undefined) return undefined;
  if (!ref) return 'inbox';
  const r = String(ref).trim();
  if (c.projects.some((x) => x.id === r)) return r;
  if (/^(inbox|eingang)$/i.test(r)) return 'inbox'; // „Eingang“ hieß die Inbox bis 12/2026
  const norm = (x) => x.toLowerCase().split('/').map((y) => y.trim()).join('/');
  const byPath = c.projects.filter((x) => norm(projectPath(c, x.id)) === norm(r));
  if (byPath.length === 1) return byPath[0].id;
  const byName = c.projects.filter((x) => x.name.toLowerCase() === r.toLowerCase());
  if (byName.length === 1) return byName[0].id;
  if (byName.length > 1) throw new T.InputError(`"${ref}" ist mehrdeutig, bitte Pfad angeben: ${byName.map((x) => projectPath(c, x.id)).join(' oder ')}`);
  throw new T.InputError(`Projekt "${ref}" nicht gefunden. Vorhanden: ${c.projects.map((x) => projectPath(c, x.id)).join(', ')}`);
}
function resolveHeading(c, ref, projectId) {
  if (ref === undefined) return undefined;
  if (!ref) return null;
  const h = c.headings.find((x) => x.id === ref) || c.headings.find((x) => (!projectId || x.project_id === projectId) && x.title.toLowerCase() === String(ref).toLowerCase());
  if (!h) throw new T.InputError(`Überschrift "${ref}" nicht gefunden`);
  return h.id;
}
function resolvePlace(c, ref) {
  if (ref === undefined) return undefined;
  if (!ref) return null;
  const p = c.places.find((x) => x.id === ref || x.name.toLowerCase() === String(ref).toLowerCase());
  if (!p) throw new T.InputError(`Ort "${ref}" nicht gefunden. Vorhanden: ${c.places.map((x) => x.name).join(', ') || 'keine'}`);
  return p.id;
}
function toInput(c, a, existing) {
  const input = { ...a };
  for (const k of ['id', 'project', 'heading', 'place', 'checklist', 'daily_mission']) delete input[k];
  if ('daily_mission' in a) input.mission = a.daily_mission;
  if ('project' in a) input.project_id = resolveProject(c, a.project);
  if ('heading' in a) input.heading_id = resolveHeading(c, a.heading, input.project_id || existing?.project_id);
  if ('place' in a) input.place_id = resolvePlace(c, a.place);
  return input;
}
function whenOf(t, today) {
  if (!t.due_date) return 'anytime';
  if (t.due_date <= today) return t.evening ? 'evening' : 'today';
  return t.due_date;
}
function view(c, t, all) {
  const out = { id: t.id, title: t.title, project: projectPath(c, t.project_id), when: whenOf(t, c.today) };
  if (t.heading_id) out.heading = c.headings.find((h) => h.id === t.heading_id)?.title;
  if (t.priority !== 4) out.priority = t.priority;
  if (t.due_date) out.due_date = t.due_date;
  if (t.due_time) out.due_time = t.due_time;
  if (t.deadline) out.deadline = t.deadline;
  if (t.mission && (t.completed_at || isMission(t, c.today))) out.daily_mission = t.mission;
  if (t.note) out.note = t.note;
  if (t.duration_min) out.duration_min = t.duration_min;
  if (t.recurrence) out.recurrence = t.recurrence;
  else if (t.postponed) out.postponed = t.postponed;
  if (t.labels.length) out.labels = t.labels;
  if (t.reminders.length) out.reminders = t.reminders;
  if (t.notes) out.notes = t.notes.length > 300 ? t.notes.slice(0, 300) + '…' : t.notes;
  if (t.place_id) out.place = { name: c.places.find((p) => p.id === t.place_id)?.name, event: t.place_event };
  if (t.completed_at) out.completed_at = t.completed_at;
  if (all) {
    const cl = all.filter((s) => s.parent_id === t.id);
    if (cl.length) out.checklist_open = cl.length;
  }
  return out;
}
const sortTasks = (list) => list.sort(byWhen);

async function calendar(env, from, toInclusive) {
  try {
    const ev = await listEvents(env, zonedToUtc(from, '00:00', env.TIMEZONE).toISOString(), zonedToUtc(addDays(toInclusive, 1), '00:00', env.TIMEZONE).toISOString());
    return ev.map((e) => ({ title: e.title, start: e.start, end: e.end, all_day: e.allDay, location: e.location || undefined }));
  } catch (e) {
    return { error: e instanceof GoogleNotConnected ? 'Google Kalender nicht verbunden' : e.message };
  }
}
/** „Urlaub & Pause“ with the names of the habits. */
const breakView = (b, list) => ({ id: b.id, kind: b.kind, from: b.from, to: b.to || 'offen', habits: Object.fromEntries(list.filter((h) => h.id in b.habits).map((h) => [h.name, b.habits[h.id] === null ? 'Pause' : `Ziel ${b.habits[h.id]}`])) });
function findHabit(list, ref) {
  const q = String(ref || '').trim().toLowerCase();
  const h = list.find((x) => x.id === ref) || list.find((x) => x.name.toLowerCase() === q);
  if (!h) throw new T.InputError(`Habit "${ref || ''}" nicht gefunden. Vorhanden: ${list.map((x) => x.name).join(', ') || 'keine'}`);
  return h;
}
function subtree(c, id) {
  return new Set([id, ...c.projects.filter((p) => p.parent_id === id).map((p) => p.id)]);
}

const noteView = (n) => ({ id: n.id, day: n.day, text: n.text, status: n.status, by: n.who, ...(n.labels && { labels: n.labels }), ...(n.under && { under: { id: n.parent, text: n.under } }), ...(n.ref && { became: { type: n.status, id: n.ref.id, title: n.ref.title, ...(n.ref.done && { completed: true }), ...(n.ref.gone && { deleted: true }) } }) });
/** The points of whole days, each with what is written under it. */
function notePages(list, parent) {
  return list.filter((n) => n.parent === parent).map((n) => { const lines = notePages(list, n.id).map(({ day: _d, ...l }) => l); return { ...noteView(n), ...(lines.length && { lines }) }; });
}
/** The same for each of `items`; what the user got wrong is listed and does not stop the rest. */
async function each(items, work) {
  const done = [], failures = [];
  for (const [index, item] of (items || []).entries()) {
    try { done.push(await work(item)); } catch (e) {
      if (!(e instanceof T.InputError)) throw e;
      failures.push({ index, id: item.id, error: e.message });
    }
  }
  return { done, failures };
}

// ---------- tools ----------
export async function callTool(env, name, a = {}) {
  const c = await ctx(env);
  const top = (list) => list.filter((t) => !t.parent_id);
  switch (name) {
    case 'get_overview': {
      const [all, missions, events, habits, notes] = await Promise.all([T.listOpenTasks(env), T.listMissions(env, c.today), calendar(env, c.today, c.today), listHabits(env, c.today), N.openNotes(env)]);
      const open = top(all);
      const today = open.filter((t) => t.due_date && t.due_date <= c.today);
      return {
        today: c.today,
        weekday: new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: env.TIMEZONE }).format(new Date()),
        daily_missions_today: missions.map((m) => ({ id: m.id, title: m.title, done: m.done })),
        overdue: sortTasks(today.filter((t) => t.due_date < c.today)).map((t) => view(c, t, all)),
        today_list: sortTasks(today.filter((t) => t.due_date === c.today && !t.evening)).map((t) => view(c, t, all)),
        this_evening: sortTasks(today.filter((t) => t.due_date === c.today && t.evening)).map((t) => view(c, t, all)),
        deadlines_next_7_days: open.filter((t) => t.deadline && t.deadline <= addDays(c.today, 7)).sort((x, y) => x.deadline.localeCompare(y.deadline)).map((t) => view(c, t, all)),
        inbox_count: open.filter((t) => t.project_id === 'inbox' && !t.due_date).length,
        calendar_today: events,
        habits: habits.map((h) => habitView(h, c.today)),
        open_notes: { today: notes.filter((n) => n.day === c.today).length, earlier: notes.filter((n) => n.day < c.today).length },
      };
    }
    case 'get_week': {
      if (a.from_date && !DATE_RE.test(a.from_date)) throw new T.InputError('from_date: Format YYYY-MM-DD');
      const base = a.from_date || (isoWeekday(c.today) === 7 ? addDays(c.today, 1) : c.today), from = addDays(base, 1 - isoWeekday(base)), to = addDays(from, 6);
      const [all, missions, events] = await Promise.all([T.listOpenTasks(env), T.listMissions(env, from, to), calendar(env, from, to)]);
      const open = sortTasks(top(all)), short = (t) => view(c, t, all);
      const days = [...Array(7)].map((_, i) => {
        const date = addDays(from, i), on = missions.filter((m) => m.day === date);
        const rest = open.filter((t) => !on.some((m) => m.id === t.id) && (t.due_date === date || t.deadline === date || (date === c.today && ((t.due_date && t.due_date < date) || (t.deadline && t.deadline < date)))));
        const fits = (t) => missionDay(t, c.today) === date && missionOk(t, date);
        return {
          date, weekday: new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z')),
          daily_missions: on.map((m) => ({ id: m.id, title: m.title, done: m.done })), ...(date >= c.today && { free_slots: Math.max(0, TOP_N - on.length) }),
          suitable: rest.filter(fits).map(short), other_tasks: rest.filter((t) => !fits(t)).map(short),
          ...(Array.isArray(events) && { calendar: events.filter((e) => (e.all_day ? e.start <= date && e.end > date : localNow(env.TIMEZONE, new Date(e.start)).date === date)) }),
        };
      });
      return { today: c.today, from, to, max_per_day: TOP_N, days, p1_without_date: open.filter((t) => t.priority === 1 && !t.due_date && !t.deadline).map(short), ...(!Array.isArray(events) && { calendar_error: events.error }) };
    }
    case 'find_tasks': {
      const all = await T.listOpenTasks(env);
      let list = top(all);
      const v = a.view || 'all';
      if (v === 'today') list = list.filter((t) => (t.due_date && t.due_date <= c.today) || (t.deadline && t.deadline <= c.today));
      if (v === 'evening') list = list.filter((t) => t.due_date === c.today && t.evening);
      if (v === 'upcoming') list = list.filter((t) => t.due_date && t.due_date > c.today);
      if (v === 'overdue') list = list.filter((t) => t.due_date && t.due_date < c.today);
      if (v === 'inbox') list = list.filter((t) => t.project_id === 'inbox' && !t.due_date);
      if (v === 'anytime') list = list.filter(isAnytime);
      if (a.project) { const ids = subtree(c, resolveProject(c, a.project)); list = list.filter((t) => ids.has(t.project_id)); }
      if (a.label) list = list.filter((t) => t.labels.some((l) => l.toLowerCase() === a.label.replace(/^[@#]/, '').toLowerCase()));
      if (a.min_postponed) list = list.filter((t) => !t.recurrence && t.postponed >= a.min_postponed);
      if (a.priority) list = list.filter((t) => t.priority === a.priority);
      if (a.from_date) list = list.filter((t) => t.due_date && t.due_date >= a.from_date);
      if (a.to_date) list = list.filter((t) => t.due_date && t.due_date <= a.to_date);
      if (a.search) { const q = a.search.toLowerCase(); list = list.filter((t) => (t.title + ' ' + t.notes).toLowerCase().includes(q)); }
      return { today: c.today, count: list.length, tasks: sortTasks(list).slice(0, Math.min(500, a.limit || 100)).map((t) => view(c, t, all)) };
    }
    case 'get_task': {
      const t = await T.getTask(env, a.id);
      if (!t) throw new T.InputError('Aufgabe nicht gefunden');
      const { results } = await env.DB.prepare('SELECT * FROM tasks WHERE parent_id = ? ORDER BY sort, created_at').bind(t.id).all();
      return { ...view(c, t), notes: t.notes, checklist: results.map(T.rowToTask).map((s) => ({ id: s.id, title: s.title, done: !!s.completed_at })) };
    }
    case 'get_task_history': {
      const t = await T.getTask(env, a.id);
      if (!t) throw new T.InputError('Aufgabe nicht gefunden');
      const h = await taskHistory(env, t), WHO = { nic: 'Nic', claude: 'Claude', auto: 'automatisch' };
      const local = (iso) => { const n = localNow(env.TIMEZONE, new Date(iso)); return `${n.date} ${n.time}`; };
      return {
        id: h.id, title: h.title, created_at: local(h.created_at), created_by: WHO[h.created_by] || 'unbekannt (vor dem 24.12.2026 angelegt)', postponed: h.recurring ? undefined : h.postponed,
        completed_at: h.completed_at ? local(h.completed_at) : undefined,
        events: h.events.map((e) => ({ at: local(e.at), by: WHO[e.who], what: { move: 'verschoben', mission: e.to ? 'Daily Mission für' : 'keine Daily Mission mehr' }[e.kind] || 'Priorität geändert', from: e.kind === 'prio' ? 'P' + e.from : e.from, to: e.kind === 'prio' ? 'P' + e.to : e.to })),
      };
    }
    case 'add_tasks': {
      const created = [], failures = [];
      for (const [i, item] of (a.tasks || []).entries()) {
        try {
          const t = await T.createTask(env, toInput(c, item), 'claude');
          const out = view(c, t);
          for (const cl of item.checklist || []) await T.createTask(env, { title: String(cl), parent_id: t.id });
          if (item.checklist?.length) out.checklist = item.checklist.length;
          created.push(out);
          await later(env, taskChanged(env, t.id));
        } catch (e) {
          if (!(e instanceof T.InputError)) throw e;
          failures.push({ index: i, title: item.title, error: e.message });
        }
      }
      return { created, failures };
    }
    case 'update_tasks': {
      const updated = [], failures = [];
      for (const item of a.tasks || []) {
        try {
          const existing = await T.getTask(env, item.id);
          updated.push(view(c, await T.updateTask(env, item.id, toInput(c, item, existing), 'claude')));
          await later(env, taskChanged(env, item.id));
        } catch (e) {
          if (!(e instanceof T.InputError)) throw e;
          failures.push({ id: item.id, error: e.message });
        }
      }
      return { updated, failures };
    }
    case 'complete_tasks':
    case 'reopen_tasks':
    case 'delete_tasks': {
      const done = [], failures = [];
      for (const id of a.ids || []) {
        try {
          if (name === 'complete_tasks') { const r = await T.completeTask(env, id); done.push({ id, title: r.task.title, ...(r.recurred ? { next_due_date: r.task.due_date } : {}) }); }
          else if (name === 'reopen_tasks') { const t = await T.uncompleteTask(env, id); done.push({ id, title: t.title }); }
          else done.push(await T.deleteTask(env, id));
          await later(env, taskChanged(env, id, { done: name === 'complete_tasks' }));
        } catch (e) {
          if (!(e instanceof T.InputError)) throw e;
          failures.push({ id, error: e.message });
        }
      }
      return { done, failures };
    }
    case 'find_completed_tasks':
      return { tasks: (await T.listCompleted(env, Math.min(200, a.limit || 30))).map((t) => view(c, t)) };
    case 'list_projects': {
      const { results } = await env.DB.prepare('SELECT project_id, COUNT(*) AS n FROM tasks WHERE completed_at IS NULL AND parent_id IS NULL GROUP BY project_id').all();
      const count = (id) => results.find((r) => r.project_id === id)?.n || 0;
      return {
        areas: c.projects.filter((p) => p.is_main).map((a2) => ({ id: a2.id, name: a2.name, open_tasks: count(a2.id), projects: c.projects.filter((p) => p.parent_id === a2.id).map((p) => ({ id: p.id, name: p.name, path: projectPath(c, p.id), open_tasks: count(p.id), headings: c.headings.filter((h) => h.project_id === p.id).map((h) => ({ id: h.id, title: h.title })) })) })),
        projects_without_area: c.projects.filter((p) => !p.is_main && !p.parent_id).map((p) => ({ id: p.id, name: p.name, open_tasks: count(p.id), headings: c.headings.filter((h) => h.project_id === p.id).map((h) => ({ id: h.id, title: h.title })) })),
      };
    }
    case 'manage_project': {
      const area = a.area === undefined ? undefined : a.area ? resolveProject(c, a.area) : null;
      if (a.action === 'create') return T.createProject(env, { name: a.name, kind: a.kind, area_id: area, notes: a.notes, color: a.color });
      const id = resolveProject(c, a.id || a.name);
      if (a.action === 'update') return T.updateProject(env, id, { name: a.id ? a.name : undefined, notes: a.notes, color: a.color, area_id: area });
      if (a.action === 'delete') return T.deleteProject(env, id);
      throw new T.InputError('Unbekannte action');
    }
    case 'manage_heading': {
      if (a.action === 'create') return T.createHeading(env, { project_id: resolveProject(c, a.project), title: a.title });
      const id = resolveHeading(c, a.id, a.project ? resolveProject(c, a.project) : undefined);
      if (a.action === 'update') return T.updateHeading(env, id, { title: a.title });
      if (a.action === 'delete') return T.deleteHeading(env, id);
      throw new T.InputError('Unbekannte action');
    }
    case 'list_calendar_events': {
      const from = a.from_date || c.today;
      const to = a.to_date || from;
      return { from, to, events: await calendar(env, from, to) };
    }
    case 'get_stats': {
      const st = await getStats(env);
      const out = { today: st.today, ...totals(st), per_month: Object.fromEntries(Object.entries(st.months).map(([k, v]) => [k, v.n])), focus: focusTotals(st) };
      if (a.month) out.wrapped = await getWrapped(env, a.month);
      return out;
    }
    case 'get_habits': {
      const [list, breaks] = await Promise.all([listHabits(env, c.today), listBreaks(env, c.today)]);
      return { today: c.today, habits: list.map((h) => habitView(h, c.today)), breaks: breaks.length ? breaks.map((b) => breakView(b, list)) : undefined };
    }
    case 'log_habit': {
      const h = findHabit(await listHabits(env, c.today), a.habit);
      if (h.kind === 'sleep') throw new T.InputError('Schlaf kommt aus Apple Health und wird nicht eingetragen');
      if (h.kind !== 'check' && a.value === undefined && a.add === undefined) throw new T.InputError('value (Stand des Tages) oder add (kommt dazu) fehlt');
      const logged = await logHabit(env, h.id, { day: a.date, ...(a.add === undefined ? { value: a.value ?? 1 } : { add: a.add }) });
      await later(env, widgetsStale(env));
      return habitView(logged, c.today);
    }
    case 'manage_break': {
      const [list, breaks] = await Promise.all([listHabits(env, c.today), listBreaks(env, c.today)]);
      const running = breaks.find((b) => b.from <= c.today), b = a.id ? breaks.find((x) => x.id === a.id) : a.action === 'end' || !(a.from > c.today) ? running : null;
      if (a.id && !b) throw new T.InputError('Diesen Zeitraum gibt es nicht');
      let r;
      if (a.action === 'end') {
        if (!b) throw new T.InputError('Gerade läuft weder Urlaub noch Pause');
        r = await endBreak(env, b.id, a.end_from);
      } else if (a.action === 'set') {
        const fresh = !b || (a.kind && a.kind !== b.kind), habits = fresh ? (a.habits ? {} : Object.fromEntries(list.map((h) => [h.id, null]))) : { ...b.habits };
        for (const x of a.habits || []) { const h = findHabit(list, x.habit); if (x.mode === 'normal') delete habits[h.id]; else habits[h.id] = x.mode === 'pause' ? null : x.goal ?? ''; }
        r = await saveBreak(env, { id: b?.id, kind: a.kind, from: a.from, to: a.to, habits });
      } else throw new T.InputError('Unbekannte action');
      await later(env, widgetsStale(env));
      return { breaks: r.breaks.map((x) => breakView(x, r.habits)) };
    }
    case 'manage_habit': {
      const list = await listHabits(env, c.today);
      let { action, habit, reminders, show_in_today: inToday, show_in_widget: widget, adds_up: add, ...input } = a;
      if (reminders !== undefined) input.times = reminders;
      if (inToday !== undefined) input.in_today = inToday;
      const { goal_weekend: goalWe, wake, wake_weekend: wakeWe, ...rest } = input;
      input = { ...rest, ...(goalWe !== undefined && { goal_we: goalWe }), ...((wake || wakeWe || widget !== undefined || add !== undefined) && { opts: { ...(wake && { wake }), ...(wakeWe && { wake_we: wakeWe }), ...(widget !== undefined && { widget }), ...(add !== undefined && { add }) } }) };
      if (input.category) [input.category, input.color] = habitCategory(input.category, list);
      if (action === 'create') {
        if (list.some((x) => x.name.toLowerCase() === String(a.name || '').trim().toLowerCase())) throw new T.InputError(`Habit "${a.name}" gibt es schon`);
        const made = await createHabit(env, input);
        await later(env, widgetsStale(env));
        return habitView(made, c.today);
      }
      const h = findHabit(list, habit);
      if (action === 'update') { const now = await updateHabit(env, h.id, input); await later(env, widgetsStale(env)); return habitView(now, c.today); }
      if (action === 'delete') { await deleteHabit(env, h.id); await later(env, widgetsStale(env)); return { deleted: h.name }; }
      throw new T.InputError('Unbekannte action');
    }
    case 'get_notes': {
      for (const k of ['day', 'from_date', 'to_date']) if (a[k] && !DATE_RE.test(a[k])) throw new T.InputError(`${k}: Format YYYY-MM-DD`);
      const some = (list) => list.filter((n) => (!a.open || n.status === 'open') && (!a.label || n.labels?.some((l) => l.toLowerCase() === a.label.toLowerCase())) && (!a.day || n.day === a.day) && (!a.from_date || n.day >= a.from_date) && (!a.to_date || n.day <= a.to_date));
      const { notes: recent, labels } = await N.recentNotes(env, c.today), out = { today: c.today, labels: labels.map((l) => l.name) };
      if (a.search) return { ...out, notes: some(await N.searchNotes(env, a.search, 200)).map(noteView) };
      if (a.label) { const all = await N.notesLabelled(env, a.label), byId = new Map(all.map((n) => [n.id, n])); return { ...out, notes: some(all).map((n) => { const lines = notePages(all, n.id); return { ...noteView({ ...n, under: byId.get(n.parent)?.text }), ...(lines.length && { lines }) }; }) }; }
      if (a.day) return { ...out, day: a.day, notes: some(notePages(await N.notesOf(env, a.day))) };
      if (a.from_date || a.to_date) return { ...out, notes: some(notePages(await N.notesBetween(env, a.from_date || '0000-00-00', a.to_date || c.today))) };
      const pages = notePages(recent), open = pages.filter((n) => n.status === 'open');
      if (a.open) return { ...out, notes: open };
      return { ...out, notes_today: pages.filter((n) => n.day === c.today), open_earlier: open.filter((n) => n.day < c.today) };
    }
    case 'add_notes': {
      const norm = (t) => String(t ?? '').trim().replace(/\s+/g, ' ').toLowerCase(), open = await N.openNotes(env);
      const { done, failures } = await each(a.notes, async (x) => {
        const page = x.parent_id && (await N.notesWith(env, x.parent_id)).filter((n) => n.parent === x.parent_id);
        const same = norm(x.text) && (page || open).find((n) => norm(n.text) === norm(x.text));
        if (same) return { ...noteView(same), already_there: true };
        const n = await N.createNote(env, { text: x.text, day: x.day, parent: x.parent_id, labels: x.labels }, 'claude');
        if (!page) open.push(n);
        return noteView(n);
      });
      return { created: done, failures };
    }
    case 'update_notes': {
      const { done, failures } = await each(a.notes, async ({ id, text, day, labels, status }) => noteView(await N.updateNote(env, id, { text, day, labels, status })));
      return { updated: done, failures };
    }
    case 'convert_notes': {
      const { done, failures } = await each(a.notes, async ({ id, to, name: title, area, ...rest }) => {
        if ((await N.getNote(env, id)).ref) throw new T.InputError('Die Notiz ist schon umgewandelt');
        const r = await N.convertNote(env, id, to === 'project' ? { to, project: { ...(title && { name: title }), area_id: area ? resolveProject(c, area) : null } } : { to, task: toInput(c, rest) }, 'claude');
        if (r.task) await later(env, taskChanged(env, r.task.id));
        return { note: noteView(r.note), ...(r.task && { task: view(c, r.task) }), ...(r.project && { project: { id: r.project.id, name: r.project.name } }) };
      });
      return { converted: done, failures };
    }
    case 'list_places':
      return { places: c.places.map((p) => ({ id: p.id, name: p.name })) };
    case 'add_place':
      return T.createPlace(env, a);
    default:
      throw new RpcError(-32602, 'Unknown tool: ' + name);
  }
}

class RpcError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/** What a connector consists of: NTD's here, Clocked in clocked.js. */
const NTD = {
  info: { name: 'todo', title: "NTD's – Nic's To-Do's", version: '2.0.0' },
  instructions: "Persönliche To-Do-App von Nic (Europe/Berlin), aufgebaut wie Things 3: Inbox, Heute (inkl. Heute Abend), Geplant, Jederzeit (ohne Datum oder mit Label „jederzeit“); Bereiche → Projekte → Überschriften; Checklisten. Für den Tag mit get_overview starten. Datum über when/due_date (YYYY-MM-DD), Deadline als eigenes Feld, Prioritäten 1 (hoch) bis 4. Aufgaben mit Uhrzeit bekommen automatisch eine Push-Erinnerung. Daily Missions = höchstens 2 Aufgaben pro Tag, oben in Heute; nur P1 oder Deadline an dem Tag, sonst wird die Aufgabe dadurch P1. Setzen mit daily_mission in add_tasks/update_tasks. Nic und Claude legen sie sonntagabends im Briefing für die kommende Woche fest: dafür mit get_week starten, je Tag bis zu 2 vorschlagen und erst nach Nics Zusage eintragen. Habits (get_habits, log_habit, manage_habit) sind keine Aufgaben; Urlaub, Krankheit und Pausen für Habits mit manage_break. Notizen (get_notes, add_notes, update_notes, convert_notes) sind lose Punkte je Tag, die noch keine Aufgaben sind: Halbgares aus Nics Gehirndumps dort eintragen; umwandeln, abhaken und verwerfen erst nach Nics Zusage.",
  tools: TOOLS,
  call: callTool,
};

async function handleRpc(env, msg, server) {
  const { id, method, params } = msg;
  const result = (r) => ({ jsonrpc: '2.0', id, result: r });
  switch (method) {
    case 'initialize':
      return result({
        protocolVersion: PROTOCOL_VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: server.info,
        instructions: server.instructions,
      });
    case 'ping':
      return result({});
    case 'tools/list':
      return result({ tools: server.tools });
    case 'tools/call':
      try {
        const data = await server.call(env, params?.name, params?.arguments || {});
        if (data === undefined) throw new RpcError(-32602, 'Unknown tool: ' + params?.name);
        return result({ content: [{ type: 'text', text: JSON.stringify(data, null, 1) }], structuredContent: Array.isArray(data) ? { items: data } : data });
      } catch (e) {
        if (e instanceof RpcError) throw e;
        if (e instanceof T.InputError) return result({ content: [{ type: 'text', text: 'Fehler: ' + e.message }], isError: true });
        console.error(e);
        return result({ content: [{ type: 'text', text: 'Serverfehler: ' + e.message }], isError: true });
      }
    case 'resources/list':
      return result({ resources: [] });
    case 'prompts/list':
      return result({ prompts: [] });
    default:
      throw new RpcError(-32601, 'Method not found: ' + method);
  }
}

export async function handleMcp(request, env, server = NTD) {
  if (request.method === 'GET') return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } });
  if (request.method === 'DELETE') return new Response(null, { status: 204 });
  if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  let body;
  try { body = await request.json(); } catch { return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 }); }
  const batch = Array.isArray(body);
  const out = [];
  for (const msg of batch ? body : [body]) {
    if (msg.id === undefined || msg.id === null) continue;
    try { out.push(await handleRpc(env, msg, server)); } catch (e) { out.push({ jsonrpc: '2.0', id: msg.id, error: { code: e.code || -32603, message: e.message } }); }
  }
  if (!out.length) return new Response(null, { status: 202 });
  return Response.json(batch ? out : out[0]);
}
