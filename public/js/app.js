// NTD's – front end (Things 3 style). No build step, no dependencies.
import { parseQuickAdd, fmtDuration, recurrenceLabel, addDays, isoWeekday } from './parse.js';
import { TOP_N, TOP_NAME, isAnytime, movedMark, MOVED_P1, MOVED_P2, HABIT_CATS as HAB_CATS, HABIT_MORE as HAB_MORE, HABIT_ICONS as HAB_ICONS } from './rules.js';
import * as RULES from './rules.js';
import { art as drawArt, leaf } from './icons.js';
import * as HABITS from './habits.js';
import * as DAY from './plan.js';
import * as NOTES from './notes.js';
import { weekStart, periodOf, goalOn, periodState, habitState, lastPeriods, countedPeriods, runs, guessIcon } from './habits.js';

// ================================================================ state & helpers
const { hm, clockOf, minOf, bedPlan, nightOf } = HABITS, mins = minOf;
const { planSplit, planLayout, dropTime, TIGHT, PX } = DAY; // not by name: right after an update an older plan.js can still be cached
const S = {
  tasks: [], projects: [], notes: [], notesFrom: '', noteLabels: [], headings: [], filters: [], places: [], habits: [], breaks: [], settings: {}, today: '', doneToday: 0, doneMin: 0, doneIn: {},
  google: false, vapid: '', email: '', route: { name: 'today' }, expanded: null, tagFilter: null,
};
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isMobile = () => window.innerWidth <= 820;
const isWide = () => window.innerWidth >= 1180; // room for two columns next to the menu
const IOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const isTyping = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
const pad2 = (n) => String(n).padStart(2, '0');
/** The local day and time of a moment. */
const dateOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const clockText = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const WD = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WDL = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

const P = {
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  star: '<path d="m12 2.6 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9z" fill="currentColor"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" fill="currentColor" stroke="none"/>',
  cal: '<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  layers: '<path d="m12 2.5 9.5 5-9.5 5-9.5-5z"/><path d="m2.5 12 9.5 5 9.5-5M2.5 16.5l9.5 5 9.5-5"/>',
  box: '<rect x="2.5" y="3.5" width="19" height="5" rx="1.2"/><path d="M4.5 8.5v11a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-11M10 12.5h4"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="m9 9.5 2 2 4-4"/>',
  cube: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.3 7 12 12l8.7-5M12 22V12"/>',
  tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1" fill="currentColor"/>',
  flag: '<path d="M4 22V4c4-2 8 2 12 0s4-1 4-1v11s-1 1-4 1-8-2-12 0"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>',
  hourglass: '<path d="M6 2h12M6 22h12M7 2v3.5a5 5 0 0 0 2.2 4.1L12 12l2.8-2.4A5 5 0 0 0 17 5.5V2M7 22v-3.5a5 5 0 0 1 2.2-4.1L12 12l2.8 2.4a5 5 0 0 1 2.2 4.1V22"/>',
  list: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
  more: '<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  timer: '<path d="M10 2h4M12 14l3-3"/><circle cx="12" cy="14" r="8"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  move: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  funnel: '<path d="M3 4h18l-7 8.5V19l-4 2v-8.5z"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/>',
  note: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  heading: '<path d="M4 6h16M4 12h10"/>',
  chart: '<path d="M5 20v-7M12 20V5M19 20v-11M3 20h18"/>',
  play: '<path d="M8 5.8v12.4a1 1 0 0 0 1.5.86l10-6.2a1 1 0 0 0 0-1.72l-10-6.2A1 1 0 0 0 8 5.8z" fill="currentColor"/>',
  pause: '<rect x="6.5" y="5" width="4" height="14" rx="1.3" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.3" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor" stroke="none"/>',
  skip: '<path d="M5.5 6.6v10.8a.8.8 0 0 0 1.25.66l7.6-5.4a.8.8 0 0 0 0-1.32l-7.6-5.4a.8.8 0 0 0-1.25.66z" fill="currentColor"/><path d="M18 6v12"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  grip: '<path d="M4 8h16M4 12h16M4 16h16"/>',
  pushpin: '<path d="M9 3h6l-1 6 4 4H6l4-4-1-6zM12 13v8"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/>',
};
// „Heute“: Kalenderblatt mit dem heutigen Tag
Object.defineProperty(P, 'today', {
  get: () => `<rect x="2.5" y="2.8" width="19" height="18.7" rx="4" fill="#fff" stroke="rgba(0,0,0,.16)" stroke-width="1"/><path d="M2.5 6.8a4 4 0 0 1 4-4h11a4 4 0 0 1 4 4V8.8h-19z" style="fill:var(--red)" stroke="none"/><text x="12" y="19.1" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1c1c1e" stroke="none" font-family="-apple-system,BlinkMacSystemFont,system-ui,sans-serif">${Number(S.today.slice(8, 10)) || new Date().getDate()}</text>`,
});
const ic = (n, style = '') => `<svg class="i" viewBox="0 0 24 24" ${style ? `style="${style}"` : ''}>${P[n]}</svg>`;
const LISTS = { inbox: 'Inbox', overview: 'Overview', today: 'Heute', upcoming: 'Geplant', anytime: 'Jederzeit', notes: 'Notizen', logbook: 'Logbuch', stats: 'Statistik', habits: 'Habits', focus: 'Fokus' };
/** Icon of a list, for the menu, page headers and search. Areas: `areaOpen` / `areaShut`. */
const art = (n, today, y) => { try { return drawArt(n, today, y); } catch { return drawArt('pin', today); } }; // an old cached icons.js right after an update
const li = (k) => (k === 'today' ? leaf(S.today) : art(k === 'stats' ? 'logbook' : k, S.today));
function pie(color, done, total, size = 18) {
  const r = 7, c = 2 * Math.PI * r, pct = total ? done / total : 0;
  return `<svg class="i" viewBox="0 0 18 18" style="width:${size}px;height:${size}px"><circle cx="9" cy="9" r="7.5" fill="none" stroke="${color}" stroke-width="1.6"/>${pct ? `<circle cx="9" cy="9" r="${r / 2}" fill="none" stroke="${color}" stroke-width="${r}" stroke-dasharray="${(pct * c) / 2} ${c}" transform="rotate(-90 9 9)"/>` : ''}</svg>`;
}

// ================================================================ storage, network, offline queue
const store = {
  get(k, d) { try { const v = localStorage.getItem('ntd.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ntd.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
/** No answer from the server. What can wait goes into the queue, everything else says so. */
class OfflineError extends Error { constructor() { super('Das geht nur mit Internet'); } }
const net = { online: true, lastSync: store.get('lastSync', null), syncing: false, slow: 0 };
let queue = store.get('queue', []).map(({ live: _, ...q }) => q); // `live` = just made, not worth a word unless it fails
const saveQueue = () => { store.set('queue', queue); renderSync(); };
const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => pad2(b.toString(16))).join('');

// NTD iOS app (WKWebView): user agent ends with "NTDApp/<version>", messages go to the Swift side
const NATIVE = /NTDApp\//.test(navigator.userAgent);
const bridge = (msg) => { try { window.webkit?.messageHandlers?.ntd?.postMessage(msg); } catch { /* not in the app */ } };
/** A small tap to feel: light, medium, select (a step while dragging), success, warning. The app has the real ones, Android at least buzzes. */
function haptic(kind = 'light') { if (NATIVE) bridge({ type: 'haptic', kind }); else if (kind !== 'select') navigator.vibrate?.(kind === 'light' ? 8 : 14); }
// called by the app (ntd://add, widget "+")
window.ntdNative = {
  focusOmni: () => { const i = document.getElementById('omni-in'); if (i) i.focus(); },
  refresh: () => refresh(), // new values from Apple Health are on the server
  health: (r) => healthDone(r), // answer to bridge({ type: 'health' }): { ok, error }
};

let writes = 0, writing = 0; // changes sent to the server: started so far, still under way
async function api(path, opts = {}) {
  if (!opts.method || opts.method === 'GET') return request(path, opts);
  writes++; writing++;
  const slow = setTimeout(() => { net.slow++; renderSync(); }, 700); // a save that takes longer shows next to the clock
  try { return await request(path, opts); } finally { writing--; clearTimeout(slow); if (net.slow && !writing) { net.slow = 0; renderSync(); } }
}
async function request(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin', signal: AbortSignal.timeout?.(25000) });
  } catch {
    setOnline(false);
    throw new OfflineError();
  }
  const data = await res.json().catch(() => undefined);
  if (res.ok && data === undefined) { setOnline(false); throw new OfflineError(); } // broken off in the middle of the answer
  setOnline(true);
  if (res.status === 401) {
    if (NATIVE) bridge({ type: 'reauth' }); // the app signs the web view in again with its device token
    else showLogin();
  }
  if (!res.ok) throw Object.assign(new Error(res.status === 401 ? 'Nicht angemeldet' : data?.error || 'Fehler ' + res.status), { status: res.status });
  if (NATIVE && method !== 'GET' && !/^\/notes(\/\w+(\/restore)?)?$/.test(path)) bridge({ type: 'changed' }); // widgets refresh, notes are not in them
  return data;
}
/** Says what went wrong. */
const oops = (e) => { haptic('warning'); toast(e.message, '', null, true); };
/** Work behind a button: the button shows it, a second tap does nothing, an error is said and the sheet stays open. */
async function busy(btn, work) {
  if (btn?.classList.contains('busy')) return undefined;
  btn?.classList.add('busy');
  try { return await work(); } catch (e) { oops(e); return undefined; } finally { btn?.classList.remove('busy'); }
}
const putSettings = async (patch) => { S.settings = await api('/settings', { method: 'PATCH', body: patch }); };
function setOnline(on) { if (net.online !== on) { net.online = on; renderSync(); } }
function showLogin() { $('#app').hidden = true; $('#login').hidden = false; }

// ================================================================ boot & refresh
function applyBootstrap(b) {
  if (b.calWrite && S.calWrite === false && S.google) setTimeout(() => toast('Termine lassen sich jetzt verschieben'), 300);
  Object.assign(S, {
    tasks: b.tasks, projects: b.projects, headings: b.headings || [], filters: b.filters || [], places: b.places,
    settings: b.settings, today: b.today, doneToday: b.doneToday, doneMin: b.doneMin || 0, doneIn: b.doneIn || {}, google: b.googleConnected, calWrite: !!b.calWrite, vapid: b.vapidPublicKey, email: b.email,
    focus: b.focus ?? null, focusSkew: b.now ? b.now - Date.now() : 0,
    liveTasks: b.liveTasks || [], habits: b.habits || [], breaks: b.breaks || [], health: b.health || null, missionsDone: b.missionsDone || [], notes: b.notes || [], notesFrom: b.notesFrom || b.today, noteLabels: b.noteLabels || [],
  });
  for (const q of queue) replay(q);
  keepNote();
}
let synced = ''; // what the last sync said, to see whether anything is new
/** The state of the last sync, for a start without waiting for the network. */
function applyStored(b) {
  const today = dateOf(new Date());
  applyBootstrap({ ...b, now: 0, ...(b.today === today ? {} : { today, doneToday: 0, doneMin: 0 }) });
  if (S.focus?.status === 'running' && S.focus.ends_at < Date.now()) S.focus = null; // the server knows how it went on
  else if (b.today === today) synced = sigOf(b);
}
function markSynced(b) {
  net.lastSync = new Date().toISOString();
  store.set('lastSync', net.lastSync);
  store.set('bootstrap', b);
  synced = sigOf(b);
  renderSync();
}
const sigOf = (b) => writes + JSON.stringify({ ...b, now: 0 });

async function boot() {
  const stored = store.get('bootstrap', null), r = parseRoute();
  for (const k of Object.keys(localStorage)) if (/^ntd\.(cal|done\..*)$/.test(k)) localStorage.removeItem(k); // no longer used
  // a link to a task or a habit needs the current state, everything else can start with the stored one
  const quick = stored && !(['task', 'habits'].includes(r.name) && r.arg !== '' && (r.id || r.arg));
  if (quick) applyStored(stored);
  else {
    try {
      const b = await api('/bootstrap');
      markSynced(b);
      applyBootstrap(b);
    } catch (e) {
      if (!$('#login').hidden) return;
      if (!stored || e.status === 401) {
        document.body.innerHTML = `<div class="login"><div class="login-card"><h1>${e instanceof OfflineError ? 'Offline' : 'Fehler'}</h1><p>${esc(e instanceof OfflineError ? 'Keine Verbindung' : e.message)}</p><a class="btn" href="/">Neu laden</a></div></div>`;
        return;
      }
      applyStored(stored);
    }
  }
  $('#login').hidden = true;
  $('#app').hidden = false;
  if ('serviceWorker' in navigator) {
    // a new version takes over open tabs → reload at the next quiet moment (no open sheet, nothing typed)
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('/sw.js').then((reg) => { swReg = reg; }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) { updateReady = true; reloadIfQuiet(); } });
  }
  bindGlobal();
  saveDraft();
  route();
  if (quick || queue.length) refresh();
  ensurePush();
  setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 60000);
  everyMinute();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { planTick(); refresh(); ensurePush(); } else { flushTicks(); flushEdits(); flushNote(); } });
  window.addEventListener('online', () => refresh());
}

let swReg = null, updateReady = false, swChecked = Date.now();
function reloadIfQuiet() {
  if (!updateReady || queue.length || ticking.size) return;
  if (document.visibilityState === 'hidden' || (!isTyping() && !$('.scrim') && !$('.wrapped') && !S.expanded && !NT.open)) location.reload();
}
let refreshing = false;
/** Current state from the server. An answer from before a change made meanwhile would undo it here, so ask again then. */
async function freshBootstrap() {
  for (let i = 0; i < 10; i++) {
    if (writing) { await new Promise((r) => setTimeout(r, 300)); continue; }
    const seen = writes, b = await api('/bootstrap');
    if (seen === writes) return b;
  }
  return null; // still busy: the next sync will do it
}
/** What the settings page shows. Unchanged after a sync: no redraw, it would close whatever is folded out there. */
const settingsSig = () => JSON.stringify([S.settings, S.places, S.google, S.calWrite, S.email, S.health?.at, S.health?.last]);
async function refresh() {
  if (swReg && Date.now() - swChecked > 5 * 60000) { swChecked = Date.now(); swReg.update().catch(() => {}); }
  reloadIfQuiet();
  if (refreshing) return;
  refreshing = true;
  try {
    if (queue.length) await sync();
    const b = await freshBootstrap();
    if (!b) return;
    if (sigOf(b) === synced && !queue.length) { S.focusSkew = b.now - Date.now(); markSynced(b); return void loadEvents(); } // nothing new: nothing to draw
    const before = settingsSig();
    markSynced(b);
    applyBootstrap(b);
    if (!isTyping() && !DRAG && !$('.scrim') && !$('.wrapped') && S.route.name !== 'stats' && !(S.route.name === 'settings' && before === settingsSig())) render(); else { renderSide(); focusTicker(); if (!NT.open) drawNotes(); }
  } catch { /* offline */ } finally { refreshing = false; }
}

/** A tap on „Synchronisiert 12:30“. */
async function syncNow() {
  haptic();
  net.asked = true; renderSync();
  await refresh();
  net.asked = false; renderSync();
  if (!net.online) toast('Keine Verbindung', '', null, true);
}

// ---- without a connection changes to tasks and habits wait here, in the order they were made
const SEND = {
  create: (q) => api('/tasks', { method: 'POST', body: { ...q.input, id: q.id } }),
  update: (q) => api('/tasks/' + q.id, { method: 'PATCH', body: q.patch }),
  complete: (q) => api(`/tasks/${q.id}/complete`, { method: 'POST', body: { due_date: q.due } }),
  check: (q) => api(`/tasks/${q.id}/check`, { method: 'POST', body: { checked: q.checked } }),
  delete: (q) => api('/tasks/' + q.id, { method: 'DELETE' }),
  habit: (q) => api(`/habits/${q.id}/log`, { method: 'POST', body: q.add === undefined ? { day: q.day, value: q.value } : { day: q.day, add: q.add, key: q.key } }),
  noteAdd: (q) => api('/notes', { method: 'POST', body: { id: q.id, day: q.day, text: q.text, parent: q.parent, after: q.after, labels: q.labels } }),
  note: (q) => api('/notes/' + q.id, { method: 'PATCH', body: q.patch }),
  noteDel: (q) => api('/notes/' + q.id, { method: 'DELETE' }),
  noteUndel: (q) => api(`/notes/${q.id}/restore`, { method: 'POST', body: {} }),
  noteLabel: (q) => api('/notes/labels', { method: 'PUT', body: q.body }),
  noteTo: (q) => api(`/notes/${q.id}/convert`, { method: 'POST', body: q.body }),
  noteBack: (q) => api(`/notes/${q.id}/revert`, { method: 'POST', body: {} }),
};
/** Shows a waiting change on top of the state from the server. */
function replay(q) {
  const t = byId(q.id);
  if (q.op.startsWith('note')) return replayNote(q);
  if (q.op === 'create') { if (!t) S.tasks.push(q.task); }
  else if (q.op === 'habit') {
    const h = habit(q.id), [v = 0, , note] = h?.log[q.day] || [];
    if (h && q.add === undefined) setHabitDay(h, q.day, q.value);
    else if (h && !note?.includes(q.key)) setHabitDay(h, q.day, sumUp(v, q.add)); // unless the server has it already
  }
  else if (t && q.op === 'update') applyLocal(t, { ...q.patch });
  else if (t && q.op === 'complete') { if (!q.due || t.due_date === q.due) completeLocal(t); }
  else if (t && q.op === 'check') t.completed_at = q.checked ? new Date().toISOString() : null;
  else if (t && q.op === 'delete') dropTask(q.id);
}
function replayNote(q) {
  const n = noteById(q.id);
  if (q.op === 'noteLabel') applyLabel(q.body);
  else if (q.op === 'noteAdd') { if (!n) putNote(q.note, q.after); }
  else if (q.op === 'noteUndel') { if (!n) q.notes.forEach((x, i) => putNote(x, i ? null : q.after)); }
  else if (!n) { /* deleted elsewhere */ }
  else if (q.op === 'note') setNote(q.id, q.patch);
  else if (q.op === 'noteDel') dropNote(q.id);
  else if (q.op === 'noteBack') { dropMade(n); setNote(q.id, { status: 'open' }); }
  else {
    if (q.task && !byId(q.made)) S.tasks.push(q.task);
    if (q.project && !project(q.made)) S.projects.push(q.project);
    setNote(q.id, { status: q.body.to, ref: q.ref });
  }
}
let retry = 0;
const retrySoon = () => { if (navigator.onLine) { clearTimeout(retry); retry = setTimeout(refresh, 4000); } }; // only a hiccup
function enqueue(q) {
  if (!queue.length) toast('Hier gespeichert, wird später übertragen');
  else if (queue.every((x) => x.live)) q.live = true; // follows a note that is on its way
  retrySoon();
  if (q.op === 'habit' && q.add === undefined) queue = queue.filter((x) => !(x.op === 'habit' && x.id === q.id && x.day === q.day)); // the latest value of a day counts
  const last = queue.at(-1), text = (p) => Object.keys(p).every((k) => k === 'title' || k === 'notes');
  if (q.op === 'update' && last?.op === 'update' && last.id === q.id && !net.syncing && text(q.patch) && text(last.patch)) Object.assign(last.patch, q.patch); // while typing
  else queue.push(q);
  saveQueue();
  return 'later';
}
/** Has to wait: no connection, or something about this task is still in the queue. */
const waits = (id) => !net.online || queue.some((q) => q.id === id || q.made === id);
const later = (e) => e instanceof OfflineError || e.status === 401 || e.status === 429 || e.status >= 500; // the server never got it or stumbled: worth another try
/** Tells the server about a change that is on screen already. Returns its answer, 'later' if it has to wait, null if the server said no: then `undo` takes it back. */
async function send(q, undo) {
  if (waits(q.id)) return enqueue(q);
  try { return await SEND[q.op](q); } catch (e) {
    if (later(e)) return enqueue(q);
    undo(); render(); oops(e);
    return null;
  }
}
async function sync() {
  if (net.syncing || !queue.length) return;
  net.syncing = true;
  renderSync();
  let sent = 0, stuck = false, refused = false;
  try {
    while (queue.length) {
      const q = queue[0];
      try { await SEND[q.op](q); if (!q.live) sent++; } catch (e) {
        if (later(e) && (e instanceof OfflineError || e.status === 401 || (q.tries = (q.tries || 0) + 1) < (q.op === 'noteAdd' ? 5000 : 20))) { // a new point is never given up
          if (queue.every((x) => x.live)) toast('Hier gespeichert, wird später übertragen');
          for (const x of queue) { stuck ||= !!x.live; delete x.live; }
          saveQueue();
          break;
        }
        refused = true;
        toast('Nicht übertragen: ' + e.message, '', null, true);
      }
      queue = queue.filter((x) => x !== q);
      saveQueue();
    }
  } finally { net.syncing = false; renderSync(); }
  if (stuck) retrySoon();
  if (refused && !refreshing) refresh(); // shows what the server has
  if (sent) toast(`${sent} Offline-Änderung${sent === 1 ? '' : 'en'} übertragen`);
}

function renderSync() {
  const n = queue.filter((q) => !q.live).length, at = net.lastSync ? clockText(new Date(net.lastSync)) : 'noch nie';
  const [cls, txt] = (net.syncing && n) || net.asked ? ['wait', 'Synchronisiere …'] : !net.online ? ['off', `Offline · Stand ${at}${n ? ` · ${n} ausstehend` : ''}`] : n ? ['wait', `${n} ausstehend`] : net.slow ? ['wait', 'Speichert …'] : ['', `Synchronisiert ${at}`];
  for (const el of $$('[data-sync]')) if (el.className !== 'sync ' + cls || el.textContent !== txt) { el.className = 'sync ' + cls; el.innerHTML = `<i></i>${esc(txt)}`; }
}

// ================================================================ push (self-healing subscription)
function urlB64(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  return Uint8Array.from(atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}
function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (IOS) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows-PC';
  if (/Mac/.test(ua)) return 'Mac';
  return 'Browser';
}
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
/** On every start: if permission is granted, make sure this device has a valid subscription and the server knows it. */
async function ensurePush() {
  if (!pushSupported() || Notification.permission !== 'granted' || !S.vapid || !net.online) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    const key = urlB64(S.vapid);
    if (sub) {
      const cur = sub.options?.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
      if (cur && (cur.length !== key.length || cur.some((b, i) => b !== key[i]))) { await sub.unsubscribe(); sub = null; }
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const seen = store.get('push', {});
    if (seen.endpoint === sub.endpoint && Date.now() - seen.at < 3600e3) return;
    await request('/push/subscribe', { method: 'POST', body: { ...sub.toJSON(), device: deviceName() } }); // not api(): it changes nothing that is on screen
    store.set('push', { endpoint: sub.endpoint, at: Date.now() });
  } catch (e) { console.warn('push', e); }
}
async function enablePush() {
  if (!pushSupported()) return toast('Push wird hier nicht unterstützt. iPhone/iPad: App über „Zum Home-Bildschirm“ öffnen.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return toast('Benachrichtigungen wurden nicht erlaubt.');
  await ensurePush();
  toast('Push aktiviert ✅');
}

// ================================================================ derived data
const byId = (id) => S.tasks.find((t) => t.id === id);
/** A save or sync replaces the task object: pickers that stay open must read the current one before they add to a list. */
const fresh = (t) => byId(t.id) || t;
const project = (id) => S.projects.find((p) => p.id === id);
const areas = () => S.projects.filter((p) => p.is_main).sort(byName);
const projectsIn = (areaId) => S.projects.filter((p) => !p.is_main && p.id !== 'inbox' && (p.parent_id || null) === areaId).sort(byName);
const headingsOf = (pid) => S.headings.filter((h) => h.project_id === pid).sort((a, b) => a.sort - b.sort);
function byName(a, b) { return a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' }); }
const top = () => S.tasks.filter((t) => !t.parent_id);
const checklistOf = (id) => S.tasks.filter((t) => t.parent_id === id).sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
function projectPath(id) {
  const p = project(id);
  if (!p) return '';
  const a = p.parent_id ? project(p.parent_id) : null;
  return a ? `${a.name} › ${p.name}` : p.name;
}
const isToday = (t) => !t.someday && ((t.due_date && t.due_date <= S.today) || (t.deadline && t.deadline <= S.today));
const isEvening = (t) => isToday(t) && t.evening && t.due_date === S.today;
const inInbox = (t) => t.project_id === 'inbox' && !t.due_date && !t.someday;
function sortTasks(list) {
  return [...list].sort(RULES.byWhen);
}
const bySort = (list) => [...list].sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
function counts() {
  const t = top();
  const today = t.filter(isToday);
  return { inbox: t.filter(inInbox).length, today: today.length, overdue: today.some((x) => (x.due_date && x.due_date < S.today) || (x.deadline && x.deadline <= S.today)) };
}
function allLabels() {
  const s = new Set();
  for (const t of S.tasks) for (const l of t.labels) s.add(l);
  return [...s].sort((a, b) => a.localeCompare(b, 'de'));
}
function fmtDate(d) {
  const [y, m, dd] = d.split('-').map(Number);
  return `${WD[isoWeekday(d)]}, ${dd}. ${MON[m - 1].slice(0, 3)}.${y !== +S.today.slice(0, 4) ? ' ' + y : ''}`;
}
function relShort(d) {
  if (d === S.today) return 'Heute';
  if (d === addDays(S.today, 1)) return 'Morgen';
  if (d === addDays(S.today, -1)) return 'Gestern';
  const diff = daysBetween(S.today, d);
  if (diff > 0 && diff < 7) return WDL[isoWeekday(d)];
  return fmtDate(d);
}
function deadlineText(d) {
  const days = daysBetween(S.today, d);
  if (days < 0) return { t: `${-days} T. überfällig`, cls: '' };
  if (days === 0) return { t: 'Heute fällig', cls: '' };
  if (days === 1) return { t: 'Morgen fällig', cls: 'soon' };
  return { t: `noch ${days} Tage`, cls: days <= 3 ? 'soon' : 'later' };
}

// ================================================================ calendar
/** Appointments of today and the eight days after it, one set for all views. `draw` gets what is known at once and again when Google says something else. */
const CAL = { day: '', at: 0, data: store.get('events', null), sig: '', busy: '', moves: 0, draw: null };
CAL.sig = JSON.stringify(CAL.data);
function withEvents(draw) { CAL.draw = draw; draw(CAL.data); loadEvents(); }
async function loadEvents() {
  const day = S.today, { moves } = CAL;
  if (CAL.busy === day || (CAL.day === day && Date.now() - CAL.at < 3 * 60000)) return;
  CAL.busy = day;
  const data = await api(`/calendar?from=${day}&to=${addDays(day, 9)}`).catch(() => null);
  CAL.busy = '';
  if (day !== S.today) return;
  if (moves !== CAL.moves) return void loadEvents(); // an appointment was moved meanwhile, the answer is from before
  CAL.day = day;
  if (!data) { // again in half a minute; without anything to show the views say so
    CAL.at = Date.now() - 150e3;
    if (!CAL.data) { CAL.data = { connected: true, failed: true, events: [] }; CAL.draw?.(CAL.data); }
    return;
  }
  CAL.at = Date.now();
  const sig = JSON.stringify(data);
  if (sig === CAL.sig) return;
  Object.assign(CAL, { sig, data });
  store.set('events', data);
  CAL.draw?.(data);
}
/** Why there are no appointments, '' if all is well. */
const calNote = (data, back) => (data?.failed ? 'Google Kalender antwortet gerade nicht' : data && !data.connected ? `Google Kalender ist nicht verbunden · <a href="/auth/login?reconnect=1&next=/%23/${back}">verbinden</a>` : '');
const localDateOf = (iso) => dateOf(new Date(iso));
const timeOf = (iso) => clockText(new Date(iso));
function eventsOn(evs, date) {
  return (evs || []).filter((e) => (e.allDay ? e.start <= date && e.end > date : localDateOf(e.start) <= date && localDateOf(new Date(Date.parse(e.end) - 1).toISOString()) >= date));
}
// ================================================================ router
function parseRoute() {
  let h = location.hash.replace(/^#\/?/, '');
  try { h = decodeURIComponent(h); } catch { /* a lone % */ }
  const [name, ...rest] = h.split('/');
  const arg = rest.join('/');
  if (!name) return { name: isMobile() ? 'home' : 'today' };
  if (name === 'task' && arg) return { name: 'task', id: arg };
  if (name === 'someday') return { name: 'anytime' };
  if (['home', 'overview', 'inbox', 'today', 'upcoming', 'anytime', 'logbook', 'stats', 'settings', 'focus', 'habits', 'notes', 'notelog'].includes(name)) return { name, arg };
  if (name === 'wrapped' && /^\d{4}-\d{2}$/.test(arg)) return { name, arg };
  if (['project', 'area', 'tag', 'filter'].includes(name) && arg) return { name, arg };
  return { name: 'today' };
}
function route() {
  const r = parseRoute();
  if (r.name === 'task') {
    const t = byId(r.id);
    if (t) { S.expanded = t.id; S.route = { name: isToday(t) ? 'today' : t.due_date ? 'upcoming' : t.project_id === 'inbox' ? 'inbox' : 'project', arg: t.project_id }; }
    else S.route = { name: 'today' };
    history.replaceState(null, '', '#/' + S.route.name + (S.route.name === 'project' ? '/' + S.route.arg : ''));
  } else {
    if (S.route.name !== r.name || S.route.arg !== r.arg) { flushTicks(); S.expanded = null; S.keep = null; S.tagFilter = null; balance.key = ''; planOpen = false; closeNoteRow(); }
    if (r.name === 'focus' && S.route.name && S.route.name !== 'focus') S.focusReturn = '#/' + S.route.name + (S.route.arg ? '/' + S.route.arg : '');
    S.route = r;
  }
  render();
  if (r.name === 'habits' && r.arg) { // from a reminder or the widget: straight to entering the number
    const widget = r.arg.startsWith('+'), h = habit(r.arg.replace('+', '')); // „+id“ = widget: the day's number may still grow after the goal
    history.replaceState(null, '', '#/habits'); S.route = { name: 'habits', arg: '' };
    if (h?.kind === 'number' && (widget || !hst(h).done)) openHabitLog(h);
  }
  if (!S.expanded) { if (!NT.show) $('#main').scrollTop = 0; }
  else if (!isMobile()) $(`[data-card="${S.expanded}"]`)?.scrollIntoView({ block: 'center' });
}
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

// ================================================================ render
function render() {
  KEPT.clear();
  renderSide();
  const r = S.route;
  $('#app').classList.toggle('in-list', r.name !== 'home');
  $('#omni').hidden = r.name === 'wrapped' || r.name === 'focus';
  if (r.name !== 'wrapped' && $('.wrapped')) { $('.wrapped')._cleanup?.(); $('.wrapped').remove(); document.body.classList.remove('no-scroll'); }
  $('#page').classList.toggle('ov-page', r.name === 'overview');
  $('#page').classList.toggle('wide', TWO_COLS.includes(r.name));
  $('#page').classList.toggle('today', r.name === 'today');
  drawnWide = isWide();
  const views = { home: () => {}, overview: viewOverview, inbox: viewInbox, today: viewToday, upcoming: viewUpcoming, anytime: viewAnytime, logbook: viewLogbook, notes: viewNotes, notelog: viewNoteLog, project: () => viewProject(r.arg), area: () => viewArea(r.arg), tag: () => viewTag(r.arg), filter: () => viewFilter(r.arg), settings: viewSettings, stats: viewStats, habits: viewHabits, focus: viewFocus, wrapped: () => { viewStats(); openWrapped(r.arg); } };
  const fst = S.focus;
  $('#topbar').innerHTML = `<button class="back" data-nav="#/home">${ic('left')}Listen</button><span class="sp"></span>${fst && r.name !== 'focus' ? `<a class="fchip${fst.phase === 'focus' ? '' : ' brk'}${fst.status === 'running' ? '' : ' idle'}" href="#/focus">${ic(fst.status === 'paused' ? 'pause' : 'timer')}<span data-ftime>${clock(fLeft(fst))}</span></a>` : ''}<button data-sync></button>`;
  (views[r.name] || viewToday)();
  syncTaskSheet();
  renderSync();
  document.title = (LISTS[r.name === 'notelog' ? 'notes' : r.name] || (r.name === 'project' ? project(r.arg)?.name : '') || "NTD’s") + " · NTD’s";
  if (document.activeElement?.id === 'omni-in') omniRender();
  focusTicker();
  const c = counts();
  if ('setAppBadge' in navigator) (c.today ? navigator.setAppBadge(c.today) : navigator.clearAppBadge()).catch?.(() => {});
}

// areas folded in the menu (per device); toggled in place so the box closes and the projects slide shut
const folded = () => store.get('folded', []);
function toggleFold(btn) {
  const id = btn.dataset.fold, shut = !folded().includes(id);
  sideHtml = '';
  store.set('folded', shut ? [...folded(), id] : folded().filter((x) => x !== id));
  btn.closest('.nav-area').classList.toggle('shut', shut);
  btn.setAttribute('aria-expanded', String(!shut));
}
let sideHtml = '';
function renderSide() {
  const c = counts();
  const r = S.route;
  const rn = ['stats', 'wrapped', 'notelog'].includes(r.name) ? 'logbook' : r.name; // Statistik and the notes of all days live inside Logbuch
  const act = (n, a) => (rn === n && (a === undefined || r.arg === a) ? ' active' : '');
  const open = new Map(), some = new Map(), up = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const t of top()) up(t.someday ? some : open, t.project_id);
  const pcount = (pid) => open.get(pid) || 0;
  const item = (k, cnt, red) => `<a class="nav-item${act(k)}" href="#/${k}">${li(k)}<span class="name">${LISTS[k]}</span>${cnt ? `<span class="count${red ? ' red' : ''}">${cnt}</span>` : ''}</a>`;
  const projItem = (p, sub) => { const d = S.doneIn[p.id] || 0; return `<a class="nav-item${sub ? ' sub' : ''}${act('project', p.id)}" href="#/project/${p.id}">${nic(p, d, d + pcount(p.id) + (some.get(p.id) || 0))}<span class="name">${esc(p.name)}</span>${pcount(p.id) ? `<span class="count">${pcount(p.id)}</span>` : ''}</a>`; };
  let html = `<div class="side-brand"><img src="/icons/logo-v5.png" alt="">NTD’s<a class="iconbtn brand-gear${r.name === 'settings' ? ' on' : ''}" href="#/settings" aria-label="Einstellungen">${ic('gear')}</a></div>
    <div class="nav-group">${item('inbox', c.inbox)}${item('overview')}</div>
    <div class="nav-group">${item('today', c.today, c.overdue)}${item('upcoming')}${item('anytime')}</div>
    <div class="nav-group">${item('habits', openHabits())}${item('notes')}${item('logbook')}<a class="nav-item${act('focus')}" href="#/focus">${li('focus')}<span class="name">Fokus</span>${S.focus ? `<span class="count fcount${S.focus.phase === 'focus' ? '' : ' brk'}${S.focus.status === 'running' ? '' : ' idle'}" data-ftime>${clock(fLeft(S.focus))}</span>` : ''}</a></div>
    <div class="nav-group">${projectsIn(null).map((p) => projItem(p)).join('')}</div>`;
  for (const a of areas()) {
    const kids = projectsIn(a.id), shut = !kids.length || folded().includes(a.id);
    const n = kids.reduce((sum, p) => sum + pcount(p.id), pcount(a.id));
    html += `<div class="nav-group nav-area${shut ? ' shut' : ''}"><div class="area-h"><a class="nav-item area${act('area', a.id)}" href="#/area/${a.id}">${li('areaOpen')}${li('areaShut')}<span class="name">${esc(a.name)}</span>${n ? `<span class="count">${n}</span>` : ''}</a>${kids.length ? `<button class="fold" data-fold="${a.id}" aria-expanded="${!shut}" aria-label="Projekte in ${esc(a.name)}">${ic('right')}</button>` : ''}</div>${kids.length ? `<div class="fold-b"><div>${kids.map((p) => projItem(p, true)).join('')}</div></div>` : ''}</div>`;
  }
  if (S.filters.length) html += `<div class="nav-head">Filter</div><div class="nav-group">${S.filters.map((f) => `<a class="nav-item${act('filter', f.id)}" href="#/filter/${f.id}">${ic('funnel', `color:${esc(f.color)}`)}<span class="name">${esc(f.name)}</span></a>`).join('')}</div>`;
  const labels = allLabels();
  if (labels.length) html += `<div class="nav-head">Tags</div><div class="nav-group">${labels.map((l) => `<a class="nav-item${act('tag', l)}" href="#/tag/${encodeURIComponent(l)}">${ic('tag', 'color:var(--muted)')}<span class="name">${esc(l)}</span></a>`).join('')}</div>`;
  html += `<div class="side-foot"><button class="btn sm" data-act="new-list">${ic('plus')}Neue Liste</button></div>
    <div style="padding:6px 10px 0"><button data-sync></button></div>`;
  if (html !== sideHtml) $('#side').innerHTML = sideHtml = html; // mostly the same: the menu stays as it is
  renderSync();
}

function header(icon, title, { sub = '', actions = '' } = {}) {
  return `<div class="ph"><span class="ph-icon">${icon}</span><h1>${esc(title)}</h1><div class="ph-actions">${actions}</div></div>${sub ? `<div class="ph-sub">${sub}</div>` : ''}`;
}
function tagBar(list) {
  const tags = [...new Set(list.flatMap((t) => t.labels))].sort();
  if (!tags.length) return '';
  return `<div class="tagbar"><button class="chip${!S.tagFilter ? ' on' : ''}" data-tagf="">Alle</button>${tags.map((l) => `<button class="chip${S.tagFilter === l ? ' on' : ''}" data-tagf="${esc(l)}">${esc(l)}</button>`).join('')}</div>`;
}
const tagFiltered = (list) => (S.tagFilter ? list.filter((t) => t.labels.includes(S.tagFilter)) : list);
function rows(list, opts = {}) { return list.map((t) => (S.expanded === t.id && !isMobile() ? cardHtml(t) : rowHtml(t, opts))).join(''); }
function addRow(defaults, label = 'Neue Aufgabe') { return `<div class="add-row" data-add='${esc(JSON.stringify(defaults))}'>${ic('plus')}${label}</div>`; }
function emptyState(icon, color, text) { return `<div class="empty"><div class="big">${ic(icon, `color:${color}`)}</div>${text}</div>`; }
const page = (html) => { $('#page').innerHTML = html; autosizeAll(); };

// ---------------------------------------------------------------- list views
function viewInbox() {
  const list = tagFiltered(bySort(top().filter(keepIn(inInbox))));
  page(header(li('inbox'), 'Inbox') + tagBar(top().filter(inInbox)) +
    (list.length ? '' : emptyState('inbox', 'var(--blue)', 'Inbox ist leer')) + plain(rows(list, { showProject: false }) + addRow({})));
}

/** Project ring on a tile in the project's colour, as in the menu. */
const nic = (p, done = 0, total = 0) => `<span class="nic" style="--c:${esc(p.color || 'var(--blue)')}">${pie(p.color || 'var(--blue)', done, total)}</span>`;
const plain = (html) => `<div class="sec crd plain">${html}</div>`;
/** A section as a card of its own: illustrated icon, title, small note on the right (a link when there is a href). */
const secCard = (icon, title, note, body, { cls = '', href = '' } = {}) => `<div class="sec crd${cls}"><${href ? `a href="${href}"` : 'div'} class="sec-h">${icon === 'dayplan' ? dayLeaf(S.today) : art(icon, S.today)}${title}${note || href ? `<span class="meta">${note}${href ? ic('right') : ''}</span>` : ''}</${href ? 'a' : 'div'}>${body}</div>`;
const countText = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : '');
/** Calendar colour as in Google plus black or white text, whichever reads better on it. */
function evColor(e) {
  const c = /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : '#039be5';
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  return `--ev:${c};--ink:${.2126 * r + .7152 * g + .0722 * b > .2 ? '#1b1b1f;--opp:#fff' : '#fff;--opp:#000'}`;
}
const evLink = (e) => (e.url ? `href="${esc(e.url)}" target="_blank" rel="noopener"` : '');

const TWO_COLS = ['today', 'upcoming', 'logbook', 'notes', 'notelog', 'stats', 'anytime', 'settings', 'habits'];
let drawnWide = false; // layout of the last render, checked on resize
/** Cards in two columns on a wide window, otherwise one below the other in the given order. parts: [html, column] */
function two(parts, cls = '') {
  const cards = parts.filter(([html]) => html);
  if (!isWide()) return cards.map(([html]) => html).join('');
  const [a, b] = [0, 1].map((c) => cards.filter(([, col]) => col === c).map(([html]) => html).join(''));
  return a && b ? `<div class="two${cls}"><div>${a}</div><div>${b}</div></div>` : a + b;
}
let balance = { key: '', col: {} }; // column of each card, kept while the view is open
/** Cards of very different height: each goes to the column that is shorter so far and stays there, so ticking a task never moves other cards. cards: [html, height, id] */
function balanced(cards) {
  const key = S.route.name + '|' + (S.tagFilter || ''), h = [0, 0];
  if (balance.key !== key) balance = { key, col: {} };
  return two(cards.map(([html, n, id]) => { const c = (balance.col[id] ??= h[1] < h[0] ? 1 : 0); h[c] += n; return [html, c]; }));
}
/** Days alternate between left and right. */
const zigzag = (cards) => two(cards.map((html, i) => [html, i % 2]));
function viewToday() {
  const mis = missionsOn(S.today), tops = mis.open;
  const all = top().filter(keepIn(isToday));
  const list = tagFiltered(all).filter((t) => !tops.includes(t));
  const day = sortTasks(list.filter((t) => !isEvening(t)));
  const eve = sortTasks(list.filter(isEvening));
  const timed = day.filter((t) => t.due_date === S.today && t.due_time);
  const due = (t) => (t.deadline && t.deadline <= S.today ? 0 : 1); // due deadlines first
  const free = day.filter((t) => !timed.includes(t)).sort((a, b) => due(a) - due(b));
  const also = [...tops, ...eve].filter((t) => t.due_date === S.today && t.due_time); // have their own card, but take time as well
  const draw = (data) => {
    if (S.route.name !== 'today' || DRAG) return;
    if (noteTyping()) { NT.redraw = true; return; } // not under the cursor
    const evs = S.tagFilter ? [] : eventsOn(data?.events, S.today);
    const plan = planItems(evs.filter((e) => !wholeDay(e, S.today)), timed);
    let html = header(li('today'), 'Heute', { sub: fmtDate(S.today) + (S.doneToday ? ` · ${S.doneToday} erledigt` : '') });
    const note = calNote(data, 'today');
    if (note) html += `<div class="cal-note">${note}</div>`;
    html += alldayHtml(evs.filter((e) => wholeDay(e, S.today)));
    html += tagBar(all);
    const load = data && !S.tagFilter ? loadBar(plan.filter((it) => it.ev), [...tops, ...day, ...eve]) : '';
    // the plan comes right after the missions and takes three quarters on a wide window; with a tag it can be empty, then the task cards share the space
    const n = 1 + !!free.length, side = plan.length || also.length || load || !S.tagFilter;
    html += two([
      [missionCard(mis), 0],
      [side && secCard('dayplan', 'Tagesplan', [countText(plan.length - timed.length, 'Termin', 'Termine'), countText(timed.length, 'Aufgabe', 'Aufgaben')].filter(Boolean).join(' · '), load + planBox(plan, also, !!data && !note && !S.tagFilter), { cls: ' plan' }), 1],
      [habitTile(), 0],
      [free.length && secCard('clip', 'Ohne Uhrzeit', free.length, rows(free, { inToday: true }) + addRow({ when: 'today' }), { cls: ' free' }), !side && n > 1 ? 1 : 0],
      [!day.length && !eve.length && !mis.n && emptyState('today', 'var(--red)', 'Nichts mehr für heute'), 0],
      [!free.length && addRow({ when: 'today' }), 0],
      [eve.length && secCard('moon', 'Heute Abend', eve.length, rows(eve, { inToday: true }) + addRow({ when: 'evening' })), !side && n === 1 ? 1 : 0]], side ? ' most' : '') + noteBox();
    const was = planSpots();
    page(html);
    layoutPlan(was);
  };
  withEvents(draw);
}

/** An event with times that covers the whole day (00:00–24:00) counts as an all-day event. */
const wholeDay = (e, date) => e.allDay || (localDateOf(e.start) < date || timeOf(e.start) === '00:00') && localDateOf(e.end) > date;
/** End of an event as seen from that day: „24:00“ when it runs up to midnight or beyond. */
const endOn = (e, date) => (localDateOf(e.end) > date ? '24:00' : timeOf(e.end));
/** All-day events as pills in their calendar colour (Heute, Geplant, Overview). */
function alldayHtml(evs) {
  if (!evs.length) return '';
  return `<div class="allday">${evs.map((e) => `<a class="ad" ${evLink(e)} style="${evColor(e)}">${esc(e.title)}</a>`).join('')}</div>`;
}
/** Timed events and tasks with a time on that day, as one plan sorted by time (Heute, Geplant). */
function planItems(evs, tasks, date = S.today) {
  const span = (e) => ({ start: localDateOf(e.start) < date ? '00:00' : timeOf(e.start), end: endOn(e, date) });
  return [...evs.map((e) => ({ ev: e, ...span(e) })), ...tasks.map((t) => ({ task: t, start: t.due_time }))]
    .sort((a, b) => a.start.localeCompare(b.start) || (b.ev ? 1 : 0) - (a.ev ? 1 : 0) || (a.end || '').localeCompare(b.end || ''));
}
/** How full today is: appointments, tasks (with those already done) and what is left of the time a day has. Turns red when it is too much. */
function loadBar(evs, tasks) {
  const l = RULES.dayLoad?.({ events: evs.map((it) => [mins(it.start), mins(it.end)]), tasks, done: S.doneMin, cap: (+S.settings.day_hours || 9) * 60 });
  if (!l?.sum) return '';
  const free = Math.min(l.free, 1440 - mins(nowHM())); // late in the evening there is less left than the day's time says
  const part = (cls, n) => (n ? `<i class="${cls}" style="flex-grow:${n}"></i>` : ''), leg = (cls, name, n) => (n ? `<span><i class="${cls}"></i>${name} ${hm(n)}</span>` : '');
  return `<div class="load${l.over ? ' over' : ''}"><div class="load-h"><span><b>${hm(l.sum)}</b> von ${l.cap / 60} Std. verplant</span><b class="load-f">${l.over ? `${hm(l.over)} zu viel` : free ? `${hm(free)} frei` : 'voll'}</b></div>
    <div class="load-b" aria-hidden="true">${part('ev', l.ev)}${part('tk', l.task)}${part('fr', l.free)}</div>
    <div class="load-l">${leg('ev', 'Termine', l.ev)}${leg('tk', 'Aufgaben', l.task)}${l.bare ? `<span class="load-0">${l.bare} ohne Dauer</span>` : ''}</div></div>`;
}
/** The plan of a day to come (Geplant): a list by time. */
function planHtml(items) {
  return items.map((it) => {
    if (it.ev) return `<a class="pl pl-ev" ${evLink(it.ev)}><span class="pl-t">${it.start === '00:00' ? '' : it.start}</span><span class="pl-b" style="${evColor(it.ev)}"><span class="pl-n">${esc(it.ev.title)}</span><span class="pl-m">${it.start === '00:00' ? `bis ${it.end}` : `${it.start}–${it.end}`}</span></span></a>`;
    if (S.expanded === it.task.id && !isMobile()) return cardHtml(it.task);
    return `<div class="pl"><span class="pl-t">${it.start}</span>${rowHtml(it.task, { inToday: true, plan: true })}</div>`;
  }).join('');
}

// ---------------------------------------------------------------- the plan of „Heute“ as a time grid: appointments on the left as long as they last, tasks on the right at their time (rules and positions: plan.js)
let PLAN = null; // what is on screen: { items, sure, split }
let planOpen = false; // appointments that are over are folded until the view is left
const dayTime = (m) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
const planSpan = (n) => (n < 60 ? `${n} Min.` : `${n % 60 ? hm(n) : n / 60} Std.`);
const planUp = (id) => S.expanded === id && !isMobile();
/** `also`: missions and tasks of the evening with a time, shown small. `sure`: all appointments are known, so „frei“ is true. */
let planH = 0; // height of the grid: a redraw starts with it, so that the page does not get shorter for a moment and lose its place
function planBox(items, also, sure) {
  const list = [...items, ...also.map((t) => ({ task: t, start: t.due_time, small: true }))];
  PLAN = { sure, items: list.map((it) => (it.ev ? { ...it, k: `e${it.ev.id || it.ev.title}${it.start}`, s: mins(it.start), e: mins(it.end) } : { ...it, k: `t${it.task.id}`, s: mins(it.start), d: it.task.duration_min || 0 })) };
  return `<div class="dg-w">${planBody()}</div>`;
}
function planBody() {
  const now = mins(nowHM()), { past, late, show } = PLAN.split = planSplit(PLAN.items, now, planOpen, !!DRAG);
  const card = (it) => {
    const t = it.task, over = (it.d ? it.s + it.d <= now : it.s < now), src = DRAG?.it.k === it.k ? ' src' : '';
    if (!it.small && planUp(t.id)) return `<div class="dg-t up" data-k="${it.k}" style="${toneOf(t)}">${cardHtml(t)}</div>`;
    if (!it.small) return `<div class="dg-t${src}" data-k="${it.k}" style="${toneOf(t)}">${rowHtml(t, { inToday: true, grid: over ? 'overdue' : 'time' })}</div>`;
    return `<div class="dg-t small${isMission(t) ? ' mis' : ''}${src}" data-k="${it.k}" style="${toneOf(t)}"><div class="task" data-open="${t.id}">${art(isMission(t) ? 'mission' : 'moon', S.today)}<div class="tbody"><div class="tt">${esc(t.title)}</div><div class="tmeta"><span class="m${over ? ' overdue' : ''}">${gridTime(t)}</span></div></div></div></div>`;
  };
  const n = planOpen ? planSplit(PLAN.items, now).past.length : past.length, rest = late.filter((it) => !it.small);
  const fold = n ? `<button class="dg-f" data-act="plan-past" aria-expanded="${planOpen}">${planOpen ? 'Weniger' : `<span>${n} <span class="w">${n === 1 ? 'Termin' : 'Termine'} </span>vorbei</span>`}${ic('down')}</button>` : '';
  return (fold || rest.length ? `<div class="dg-p">${fold}${rest.length ? `<div class="dg-l">${rest.map(card).join('')}</div>` : ''}</div>` : '')
    + (!show.length && !fold && !rest.length && !DRAG ? '<div class="dg-0">Heute steht noch nichts mit Uhrzeit an.<br>Zieh eine Aufgabe hierher.</div>' : '')
    + (show.length || DRAG ? `<div class="dg" style="height:${planH}px"><div class="dg-b"></div>${show.filter((it) => it.task).map(card).join('')}</div>` : '');
}
/** Colour of the area (repeating tasks have a second tone) for a card or bar in the plan. */
const toneOf = (t) => { const c = RULES.taskTone?.(t, S.projects); return c ? `--tone:${esc(c)};` : ''; };
const gridTime = (t) => (endTime(t) ? `${t.due_time}\u2060–\u2060${endTime(t)}` : t.due_time);
/** Where everything in the grid is right now, so that it can move from there to its new place. */
const planSpots = () => { const g = $('.dg'); return g && { h: g.offsetHeight, y: new Map($$('[data-k]', g).map((el) => [el.dataset.k, el.offsetTop])) }; };
/** Puts everything in its place; runs after every render, every minute and when the width changes, because the cards decide how much room they need. */
function layoutPlan(was) {
  const g = $('.dg');
  if (!g || !PLAN || !g.offsetWidth) return watchPlan(g);
  const now = mins(nowHM()), { show, from, cut } = PLAN.split, els = new Map($$('.dg-t', g).map((el) => [el.dataset.k, el]));
  for (const el of els.values()) el.style.height = '';
  const L = planLayout({ evs: show.filter((it) => it.ev), tasks: show.filter((it) => it.task).map((it) => ({ ...it, h: planUp(it.task.id) && !it.small ? 44 : els.get(it.k).offsetHeight })), now, from, cut, full: !!DRAG });
  const px = (n) => `${Math.round(n * 10) / 10}px`;
  const block = (b) => {
    const { ev, start, end, k, e } = b.it, side = b.n > 1, more = b.lines > 1 && b.w > .45; // narrow ones only have room for the title
    const time = side ? start : start === '00:00' ? `bis ${end}` : `${start}–${end}`, both = b.live && b.lines > 3;
    return `<a class="dg-e${b.h < 25 ? ' tiny' : b.h < TIGHT ? ' tight' : ''}${b.past ? ' past' : ''}${b.cut ? ' cut' : ''}${DRAG?.it.k === k ? ' src' : ''}" ${evLink(ev)} draggable="false" data-k="${esc(k)}" title="${esc(`${start}–${end} ${ev.title}`)}" style="${evColor(ev)};top:${px(b.y)};height:${px(b.h)};left:calc(var(--ax) + var(--l) * ${b.x.toFixed(3)} + ${side && b.x ? 1 : 0}px);width:calc(var(--l) * ${b.w.toFixed(3)} - ${side ? 1 : 0}px);z-index:${b.level}">${b.live ? `<u style="height:${px(b.gone)}"></u>` : ''}<b style="-webkit-line-clamp:${Math.max(1, b.lines - more - both)}">${esc(ev.title)}</b>${more ? `${b.live ? `<small>noch ${planSpan(e - now)}</small>` : ''}${!b.live || both ? `<small>${time}</small>` : ''}` : ''}</a>`;
  };
  $('.dg-b', g).innerHTML = L.lines.map((l) => `<div class="dg-h" data-k="h${l.m}" style="top:${px(l.y)}">${l.label ? `<span>${dayTime(l.m)}</span>` : ''}</div>`).join('')
    + L.gaps.map((x) => `<div class="dg-g" style="top:${px(x.y)};height:${x.h}px">${x.free && PLAN.sure ? `<span>${planSpan(x.free)} frei</span>` : ''}</div>`).join('')
    + L.blocks.map(block).join('')
    + L.cards.map((c) => `<i class="dg-r${c.it.small && isMission(c.it.task) ? ' mis' : ''}" style="${toneOf(c.it.task)}top:${px(c.bar.y)};height:${px(c.bar.h)}"></i>`).join('')
    + `<div class="dg-n${L.now.live ? ' live' : ''}" data-k="now" style="top:${px(L.now.y)}"><span>${dayTime(now)}</span></div>`;
  let h = L.h;
  for (const c of L.cards) {
    const el = els.get(c.it.k), up = el.classList.contains('up');
    el.style.top = px(c.y);
    if (!up) el.style.height = px(c.h);
    h = Math.max(h, c.y + (up ? el.offsetHeight : c.h) + 6);
  }
  g.style.height = px(planH = h);
  watchPlan(g);
  if (!was || !g.animate || calm()) return;
  const how = { duration: 260, easing: 'ease' };
  for (const el of $$('[data-k]', g)) {
    const y = was.y.get(el.dataset.k), d = y - el.offsetTop;
    if (y === undefined) el.animate([{ opacity: 0 }, {}], how); else if (Math.abs(d) > 1) el.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], how);
  }
  if (Math.abs(was.h - h) > 1) g.animate([{ height: px(was.h) }, { height: px(h) }], how);
}
let planRO = null, planSize = '';
/** Another width or an open card that grows needs a new layout. */
function watchPlan(g) {
  planRO?.disconnect();
  if (!g || !window.ResizeObserver) return;
  const up = $('.dg-t.up', g), size = () => `${g.offsetWidth}/${up?.offsetHeight || 0}`;
  planSize = size();
  planRO = new ResizeObserver(() => { if (g.isConnected && size() !== planSize) layoutPlan(); });
  planRO.observe(g);
  if (up) planRO.observe(up);
}
/** Every full minute: the line moves on, what is over folds away. Leaves an open task and a box that was just ticked alone. */
function planTick() {
  const w = S.route.name === 'today' && $('.dg-w');
  if (!w || !PLAN || DRAG) return;
  if (S.expanded || S.keep || ticking.size) return layoutPlan();
  const was = planSpots();
  w.innerHTML = planBody();
  layoutPlan(was);
}
const everyMinute = () => setTimeout(() => { if (document.visibilityState === 'visible') planTick(); everyMinute(); }, 60050 - Date.now() % 60000);

// ---------------------------------------------------------------- drag and drop in the day plan: hold (touch) or pull (mouse). Tasks from the other cards of „Heute“ can be put into the plan, too.
let DRAG = null; // { it, el (what hangs on the finger), x, y, dx, dy, m (minute it would land on, null = nowhere), free (over „Ohne Uhrzeit“), … }
const HOLD = 330; // ms
const FIXED = { read: 'Dieser Kalender ist nur zum Lesen freigegeben', guest: 'Diesen Termin kann nur der Organisator verschieben', type: 'Diesen Termin kannst du nur in Google Kalender ändern' };
/** What would be dragged from here: { it, el }. */
function dragSource(target) {
  if (DRAG || S.route.name !== 'today' || S.expanded || !PLAN || !$('.dg-w') || $('.scrim') || target.closest?.('button, input, textarea, select, .card') !== null) return null;
  const el = target.closest('.dg-w [data-k]:is(.dg-e, .dg-t)') || target.closest('#page .task[data-open]');
  if (!el) return null;
  const k = el.dataset.k || 't' + el.dataset.open, t = el.dataset.open && byId(el.dataset.open), it = PLAN.items.find((x) => x.k === k) || (t && { task: t, k, s: null, d: t.duration_min || 0 });
  return it && !(it.ev && it.e <= mins(nowHM())) ? { it, el } : null;
}
function lift({ it, el }, x, y) {
  if (it.ev) {
    const why = !net.online ? 'Termine lassen sich nur mit Internet verschieben' : !it.ev.cal ? 'Der Kalender lädt noch – gleich noch einmal versuchen' : FIXED[it.ev.fixed] || (localDateOf(it.ev.start) !== S.today && 'Der Termin hat schon gestern angefangen');
    if (why) return void toast(why);
    if (!S.calWrite) return askCalendar();
  }
  const r = el.getBoundingClientRect(), box = !!el.dataset.k, main = $('#main'), g = document.createElement('div');
  getSelection()?.removeAllRanges();
  DRAG = { it, x, y, x0: x, y0: y, m: it.s, len: it.ev ? it.e - it.s : it.d, grid: !!el.closest('.dg') };
  document.documentElement.classList.add('dragging');
  const w = $('.dg-w');
  w.innerHTML = planBody();
  layoutPlan();
  // the grid is longer now: what is under the finger stays there
  const now = box ? $$('[data-k]', w).find((n) => n.dataset.k === it.k) : el;
  main.scrollTop += now.getBoundingClientRect().top - r.top;
  now.classList.add('src');
  if (box) { g.innerHTML = el.outerHTML; DRAG.el = g.firstElementChild; } else { g.innerHTML = `<div class="dg-t" style="${toneOf(it.task)}">${rowHtml(it.task, { inToday: true, ...(it.s === null ? {} : { grid: 'time' }) })}</div>`; DRAG.el = g.firstElementChild; }
  DRAG.time = it.s !== null && $$('*', DRAG.el).find((n) => !n.children.length && n.textContent.includes(dayTime(it.s)));
  const width = box ? r.width : Math.min(r.width, 260);
  Object.assign(DRAG, box ? { dx: x - r.left, dy: y - r.top } : { dx: Math.min(x - r.left, width / 2), dy: 22 });
  DRAG.el.classList.add('lift');
  DRAG.el.removeAttribute('data-k');
  Object.assign(DRAG.el.style, { width: width + 'px', height: box ? r.height + 'px' : '' });
  w.append(DRAG.el);
  // a card that was moved down by the one above starts from its real time
  DRAG.bias = DRAG.grid ? (it.s - PLAN.split.from) * PX - (r.top - $('.dg').getBoundingClientRect().top) : 0;
  if (it.task && it.s !== null) document.body.insertAdjacentHTML('beforeend', `<div class="dg-out" data-drop>${art('clip', S.today)}Ohne Uhrzeit</div>`);
  // from a card above or below the plan: the plan comes to the finger, at the current time
  const P = w.getBoundingClientRect(), G = $('.dg').getBoundingClientRect(), M = main.getBoundingClientRect(), back = main.scrollTop;
  if (!box && r.left < P.right && r.right > P.left) {
    const m = Math.max(PLAN.split.from, it.s ?? Math.max(mins(nowHM()), it.task.evening ? 1080 : 0));
    Object.assign(DRAG, { back, to: Math.max(0, main.scrollTop + G.top + (m - PLAN.split.from) * PX - M.top - M.height * .3) });
  }
  haptic('medium');
  aim(x, y);
  const roll = () => { // near the edge the page scrolls along
    if (!DRAG) return;
    if (DRAG.to !== undefined) {
      const was = main.scrollTop, step = (DRAG.to - was) * .22;
      main.scrollTop = Math.abs(step) < 1 || calm() ? DRAG.to : was + step;
      if (Math.abs(main.scrollTop - DRAG.to) < 1 || main.scrollTop === was) delete DRAG.to;
      aim();
      return requestAnimationFrame(roll);
    }
    const M = main.getBoundingClientRect(), up = M.top + 90 - DRAG.y, down = DRAG.y - (M.bottom - 130), dir = Math.hypot(DRAG.x - DRAG.x0, DRAG.y - DRAG.y0) < 14 || DRAG.free ? 0 : up > 0 ? -up : down > 0 && $('.dg').getBoundingClientRect().bottom > M.bottom - 170 ? down : 0;
    if (dir) { const was = main.scrollTop; main.scrollTop += Math.sign(dir) * Math.min(15, 2 + Math.abs(dir) / 7); if (main.scrollTop !== was) aim(); }
    requestAnimationFrame(roll);
  };
  requestAnimationFrame(roll);
  return true;
}
/** Moves what is dragged to the finger and shows where it would land. */
function aim(x = DRAG.x, y = DRAG.y) {
  const d = DRAG, g = $('.dg'), G = g.getBoundingClientRect(), { from } = PLAN.split, top = y - d.dy;
  Object.assign(d, { x, y });
  Object.assign(d.el.style, { left: x - d.dx + 'px', top: top + 'px' });
  d.free = !!(d.it.task && d.it.s !== null && document.elementFromPoint(x, y)?.closest('[data-drop], .crd.free'));
  const px = top - G.top + d.bias, moved = d.moved ||= d.grid || Math.hypot(x - d.x0, y - d.y0) > 8, inside = !d.free && moved && x > G.left - 24 && x < G.right + 24 && y > G.top - 50 && y < G.bottom + 50;
  const was = d.m;
  d.m = !inside ? null : d.grid && Math.abs(px - (d.it.s - from) * PX) < 9 ? d.it.s : dropTime(px, from, d.len, Math.min(from, d.it.s ?? from));
  if (d.m !== was && moved) haptic('select');
  if (d.time) d.time.textContent = d.free ? 'ohne Uhrzeit' : [d.m ?? d.it.s, ...(d.len ? [(d.m ?? d.it.s) + d.len] : [])].map(dayTime).join('–');
  $('.dg-out')?.classList.toggle('on', d.free);
  $('.crd.free')?.classList.toggle('on', d.free);
  let s = $('.dg-s', g);
  if (!s) { s = document.createElement('div'); s.className = `dg-s${d.it.ev ? ' ev' : ''}`; s.innerHTML = '<span></span><i></i>'; g.append(s); }
  s.hidden = d.m === null;
  if (d.m === null) return;
  s.style.top = `${Math.max(0, (d.m - from) * PX)}px`;
  s.firstChild.textContent = dayTime(d.m);
  s.lastChild.style.height = `${Math.max(22, (Math.min(d.m + d.len, 1440) - Math.max(d.m, from)) * PX - 2)}px`;
}
function drop(ok = true) {
  const d = DRAG, main = $('#main'), slot = $('.dg-s');
  if (!d) return;
  const seat = d.m === null ? null : slot.getBoundingClientRect().top;
  DRAG = null;
  d.el.remove();
  $('.dg-out')?.remove();
  document.documentElement.classList.remove('dragging');
  if (ok && (d.free || (d.m !== null && d.m !== d.it.s))) haptic();
  if (ok && d.free) moveTask(d.it.task, null);
  else if (ok && d.m !== null && d.m !== d.it.s) { if (d.it.ev) moveEv(d.it.ev, d.m); else moveTask(d.it.task, d.m); } else render();
  const el = $$('.dg-w [data-k]').find((n) => n.dataset.k === d.it.k);
  if (seat === null && d.back !== undefined) main.scrollTop = d.back; // back to the card it came from
  else if (el && seat !== null) main.scrollTop += el.getBoundingClientRect().top - seat; // stays where it was dropped
}
/** m = minute of the day, null = no time any more. A repeating task moves only this time. */
function moveTask(t, m) {
  const time = m === null ? null : dayTime(m), rec = t.recurrence ? { only_today: true } : {}, was = { due_date: t.due_date, due_time: t.due_time, evening: t.evening };
  const patch = { due_time: time, ...(t.due_date !== S.today ? { due_date: S.today } : {}), ...(t.evening && time && time < '17:00' ? { evening: false } : {}), ...rec };
  saveTask(t.id, patch).then((ok) => ok && toast(time ? `${t.recurrence ? 'Nur heute um' : 'Verschoben auf'} ${time}` : `${t.recurrence ? 'Nur heute ohne' : 'Ohne'} Uhrzeit`, 'Rückgängig', () => saveTask(t.id, { ...was, ...rec })));
}
/** Changes an event in what is loaded, until Google is asked again. */
function setEvent(ev, patch) {
  for (const e of CAL.data?.events || []) if (e.id === ev.id && e.cal === ev.cal) Object.assign(e, patch);
  CAL.moves++;
  store.set('events', CAL.data);
}
async function moveEv(ev, m, sure = false) {
  if (ev.guests && !sure) { render(); return askGuests(ev, m); }
  const time = dayTime(m), was = { start: ev.start, end: ev.end }, start = new Date(`${S.today}T${time}:00`), back = mins(timeOf(ev.start));
  setEvent(ev, { start: start.toISOString(), end: new Date(+start + Date.parse(ev.end) - Date.parse(ev.start)).toISOString() });
  render();
  try {
    const { event } = await api('/calendar/event', { method: 'PATCH', body: { cal: ev.cal, id: ev.id, date: S.today, time, guests: sure } });
    setEvent(ev, event);
    toast(ev.series ? `Nur dieser Termin: jetzt ${time}` : `Termin auf ${time} verschoben`, sure ? '' : 'Rückgängig', () => moveEv({ ...ev, ...event }, back));
  } catch (e) { setEvent(ev, was); render(); oops(e); }
}
function askGuests(ev, m) {
  const el = pop(`<div class="hl-h" style="--c:var(--blue)"><span class="hc-ic">${art('dayplan', S.today)}</span><div><b>Auf ${dayTime(m)} verschieben?</b><small>„${esc(ev.title)}“ hat ${ev.guests === 1 ? 'einen Gast' : `${ev.guests} Gäste`}. Google schickt ${ev.guests === 1 ? 'ihm' : 'allen'} eine Mail mit der neuen Zeit.</small></div></div>
    <div class="hl-foot"><button class="btn" data-close>Abbrechen</button><button class="btn blue" data-ok>Verschieben</button></div>`, { wide: true });
  el.classList.add('hl');
  el.addEventListener('click', (e) => { if (e.target.closest('[data-ok]')) { closePop(); moveEv(ev, m, true); } else if (e.target.closest('[data-close]')) closePop(); });
}
/** Moving events needs one more permission from Google; the iPhone app opens that page in Safari. */
function askCalendar() {
  const el = pop(`<div class="hl-h" style="--c:var(--blue)"><span class="hc-ic">${art('dayplan', S.today)}</span><div><b>Termine verschieben</b><small>Bisher darf NTD’s deinen Google Kalender nur lesen. Erlaube es einmal bei Google und lass dort alle Häkchen gesetzt.</small></div></div>
    <div class="hl-foot"><button class="btn" data-close>Jetzt nicht</button><button class="btn blue" data-ok>Bei Google erlauben</button></div>`, { wide: true });
  el.classList.add('hl');
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return closePop();
    const ok = e.target.closest('[data-ok]');
    if (ok) busy(ok, async () => { const { url } = await api('/calendar/access', { method: 'POST', body: { native: NATIVE } }); closePop(); location.href = url; });
  });
}
function dragInit() {
  if (!dropTime) return;
  const once = (e) => { e.preventDefault(); e.stopPropagation(); };
  const noClick = () => { window.addEventListener('click', once, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', once, true), 60); };
  document.addEventListener('dragstart', (e) => { if (e.target.closest?.('.dg-w, .page.today .task')) e.preventDefault(); });
  // mouse: a few pixels are enough
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button) return;
    const src = dragSource(e.target);
    if (!src) return;
    let on = false;
    const move = (ev) => {
      if (on) return DRAG ? aim(ev.clientX, ev.clientY) : undefined;
      if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
      on = true;
      if (lift(src, e.clientX, e.clientY)) aim(ev.clientX, ev.clientY);
    };
    const end = (ev) => {
      for (const [n, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', esc_]]) document.removeEventListener(n, f, true);
      if (on) noClick();
      drop(ev.type === 'pointerup');
    };
    const esc_ = (ev) => { if (ev.key === 'Escape' && DRAG) { ev.stopPropagation(); end(ev); } };
    for (const [n, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', esc_]]) document.addEventListener(n, f, true);
  });
  // Safari only lets a page stop scrolling when such a listener was there before the touch began
  document.addEventListener('touchmove', (e) => { if (DRAG && e.cancelable) e.preventDefault(); }, { passive: false });
  // finger: hold first, so that scrolling and tapping stay as they are
  document.addEventListener('touchstart', (e) => {
    const p = e.touches[0], src = e.touches.length === 1 && dragSource(e.target), el = e.target; // the listeners sit on the target: it gets its events even when the plan is drawn anew
    if (!src) return;
    let x = p.clientX, y = p.clientY, held = false;
    const timer = setTimeout(() => { held = true; lift(src, x, y); }, HOLD);
    const move = (ev) => {
      const q = ev.touches[0];
      if (!held && Math.hypot(q.clientX - p.clientX, q.clientY - p.clientY) > 8) return stop();
      x = q.clientX; y = q.clientY;
      if (!held) return;
      if (ev.cancelable) ev.preventDefault();
      if (DRAG) aim(x, y);
    };
    const end = (ev) => { stop(); if (!held) return; if (ev.cancelable) ev.preventDefault(); drop(ev.type === 'touchend'); };
    const menu = (ev) => ev.preventDefault();
    const stop = () => { clearTimeout(timer); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); el.removeEventListener('contextmenu', menu); };
    el.addEventListener('touchmove', move, { passive: false }); el.addEventListener('touchend', end, { passive: false }); el.addEventListener('touchcancel', end); el.addEventListener('contextmenu', menu);
  }, { passive: true });
}

// ---------------------------------------------------------------- Daily Missions: at most two a day, only P1 or a deadline that day (rules.js; the server checks: src/tasks.js)
const isMission = (t) => !!RULES.isMission?.(t, S.today);
const misWhen = (day) => (day === S.today ? 'heute' : day === addDays(S.today, 1) ? 'morgen' : fmtDate(day));
const weekDays = (from) => [...Array(7)].map((_, i) => addDays(from, i));
/** The missions of a day: open tasks and what is done already ({ id, title }). */
function missionsOn(day) {
  const open = top().filter((t) => t.mission === day).sort((a, b) => (a.due_time || '99').localeCompare(b.due_time || '99') || a.sort - b.sort);
  const done = S.missionsDone.filter((m) => m.day === day);
  return { open, done, n: open.length + done.length };
}
function missionDone(t) {
  if (t?.mission && !S.missionsDone.some((m) => m.id === t.id && m.day === t.mission)) S.missionsDone = [...S.missionsDone, { id: t.id, title: t.title, day: t.mission, done: true }];
}
const doneRow = (m) => `<div class="task mdone"><span class="cb p1 checked"><svg class="i" viewBox="0 0 24 24">${P.check}</svg></span><div class="tbody"><div class="tt">${esc(m.title)}</div></div></div>`;
/** Block on top of „Heute“: grey without a mission, orange while one is open (the bar shows how far), green when all are done. With a button while there is room. */
function missionCard({ open, done, n }) {
  const add = n < TOP_N ? `<button class="mis-add" data-mpick="${S.today}">${ic('plus')}${n ? 'Zweite Daily Mission wählen' : 'Daily Mission wählen'}</button>` : '';
  const won = n > 0 && !open.length, bar = n ? `<div class="mis-bar" role="progressbar" aria-label="Geschaffte Daily Missions" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${done.length}"><i style="width:${(done.length / n) * 100}%"></i></div>` : '';
  return secCard('mission', TOP_NAME, n ? `${won ? `<b class="mis-won">${ic('check')}Mission accomplished</b>` : ''}<b>${done.length}/${n}</b>` : '', bar + rows(open, { inToday: true, mission: true }) + done.map(doneRow).join('') + add, { cls: ` tops${won ? ' won' : n ? '' : ' none'}` });
}
/** Days with their missions, plus what `more(day)` adds. Folds to its heading (remembered per device). `inline(task)`: opens in place on a computer. */
function weekCard(id, { title, note, days, head = '', none = 'frei', more = () => [], inline = () => false }) {
  const shut = store.get('weekShut', []).includes(id);
  const line = (t, d, mission) => (inline(t) && S.expanded === t.id && !isMobile() ? cardHtml(t) : rowHtml(t, { week: d, mission }));
  const row = (d) => {
    const { open, done, n } = missionsOn(d), past = d < S.today;
    const list = [...done.map(doneRow), ...open.map((t) => line(t, d, true)), ...more(d).map((t) => line(t, d, false))].join('');
    return `<div class="mw-d${d === S.today ? ' now' : past ? ' past' : ''}">${dayLeaf(d)}<div class="mw-l">${list || `<span class="mw-0">${past ? 'keine' : none}</span>`}</div>${!past && n < TOP_N ? `<button class="mw-add" data-mpick="${d}" aria-label="Daily Mission für ${misWhen(d)} wählen">${ic('plus')}</button>` : ''}</div>`;
  };
  return `<div class="sec crd mw${shut ? ' shut' : ''}"><button class="sec-h" data-weekfold="${id}" aria-expanded="${!shut}">${art('mission', S.today)}<span>${title}</span><span class="meta">${note}</span>${ic('down')}</button><div class="fold-b"><div>${head}${days.map(row).join('')}</div></div></div>`;
}
function foldWeek(btn) {
  const id = btn.dataset.weekfold, list = store.get('weekShut', []), shut = !list.includes(id);
  store.set('weekShut', shut ? [...list, id] : list.filter((x) => x !== id));
  btn.closest('.mw').classList.toggle('shut', shut);
  btn.setAttribute('aria-expanded', String(!shut));
}
/**
 * Makes the task a mission of its day (without a date: of `day`). Says so before a task becomes P1 by that (`told`: it has been said),
 * and lets one go when the day already has two. `redraw` = keep the open sheet, `back` = return to it after a question.
 */
async function missionOn(t, { day = RULES.missionDay(t, S.today), told = false, redraw, back } = {}) {
  const { open, done, n } = missionsOn(day), full = n >= TOP_N, raise = !RULES.missionOk(t, day);
  const save = async (out) => {
    if (out && !await saveTask(out, { mission: false }, { silent: true })) return;
    if (await saveTask(t.id, { mission: true, ...(t.due_date || t.deadline ? {} : { due_date: day }) })) toast(`🚀 Daily Mission für ${misWhen(day)}${raise ? ' · jetzt Hoch (P1)' : ''}`);
  };
  if (!full && (!raise || told)) { if (!redraw) closePop(); const saved = save(); redraw?.(); await saved; return redraw?.(); }
  const why = raise ? `<p>Die Aufgabe hat gerade ${t.priority === 4 ? 'keine Priorität' : `Priorität ${PRIO[t.priority]} (P${t.priority})`}. Du machst sie jetzt zu deiner Daily Mission für ${misWhen(day)}, dadurch wird sie automatisch <b>Hoch (P1)</b>.</p>` : '';
  const swap = !full ? '' : `<p>Für ${misWhen(day)} gibt es schon ${TOP_N}, mehr gehen nicht.${open.length ? ' Welche soll raus?' : ''}</p>${done.map(doneRow).join('')}${open.map((x) => `<button class="pop-item" data-out="${x.id}"><span class="cb p${x.priority}"></span><span class="nm">${esc(x.title)}</span><span class="sub">tauschen</span></button>`).join('')}`;
  const el = pop(`<div class="mis-h">${art('mission', S.today)}</div>${popHead(full ? `Schon ${TOP_N} Daily Missions` : 'Zur Daily Mission machen?', t)}<div class="mis-b">${why}${swap}</div>
    <div class="ts-foot">${full ? '' : '<button class="btn blue" data-ok>Daily Mission setzen</button>'}<button class="btn" data-close>Abbrechen</button></div>`, { wide: true });
  el.classList.add('mis');
  el.addEventListener('click', async (e) => {
    const out = e.target.closest('[data-out]')?.dataset.out;
    if (!out && !e.target.closest('[data-ok], [data-close]')) return;
    closePop();
    if (!e.target.closest('[data-close]')) await save(out);
    back?.();
  });
}
/** Choose a mission for a day: what fits, what becomes P1 by it, P1 without a date, or a new task. */
function pickMission(day) {
  const list = sortTasks(top().filter((t) => !isMission(t) && !ticking.has(t.id))), dated = (t) => t.due_date || t.deadline;
  const late = (t) => (t.deadline && t.deadline <= day ? 0 : t.due_date === day ? 1 : 2); // deadlines, then the day's own tasks, then overdue ones
  const on = list.filter((t) => dated(t) && RULES.missionDay(t, S.today) === day).sort((a, b) => late(a) - late(b)), fits = (t) => RULES.missionOk(t, day);
  const item = (t) => { const p = project(t.project_id), sub = [t.deadline && deadlineText(t.deadline).t, t.due_date && t.due_date < S.today ? relShort(t.due_date) : t.due_time && timeText(t), p && p.id !== 'inbox' && esc(p.name)].filter(Boolean).join(' · '); return `<button class="pop-item" data-mis="${t.id}"><span class="cb p${t.priority}"></span><span class="nm">${esc(t.title)}${sub ? `<small>${sub}</small>` : ''}</span></button>`; };
  const group = (label, l) => (l.length ? `<div class="mis-g">${label}</div><div class="mis-l">${l.map(item).join('')}</div>` : '');
  const html = group('P1 oder Deadline an dem Tag', on.filter(fits)) + group('Wird dadurch automatisch P1', on.filter((t) => !fits(t))) + group(`P1 ohne Datum, kommt auf ${misWhen(day)}`, list.filter((t) => t.priority === 1 && !dated(t)));
  const el = pop(`${popHead(`Daily Mission für ${misWhen(day)}`)}${html || '<div class="mis-0">Für den Tag ist noch nichts geplant.</div>'}
    <div class="ts-foot"><button class="btn blue" data-new>${ic('plus')}Neue Aufgabe</button><button class="btn" data-close>Abbrechen</button></div>`, { wide: true });
  el.classList.add('mis');
  el.addEventListener('click', (e) => {
    const id = e.target.closest('[data-mis]')?.dataset.mis;
    if (id && byId(id)) return missionOn(byId(id), { day, told: true });
    if (e.target.closest('[data-new]')) return quickEntry({ when: day === S.today ? 'today' : day, priority: 1, mission: true });
    if (e.target.closest('[data-close]')) closePop();
  });
}

// ---------------------------------------------------------------- overview
const nowHM = () => clockText(new Date());
const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Gute Nacht' : h < 11 ? 'Guten Morgen' : h < 17 ? 'Hallo' : h < 22 ? 'Guten Abend' : 'Gute Nacht'; };
function ring(done, total) {
  const r = 24, c = 2 * Math.PI * r, pct = total ? done / total : 0;
  return `<svg class="ov-ring" viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="${r}" fill="none" stroke="var(--line)" stroke-width="7"/>${pct ? `<circle cx="30" cy="30" r="${r}" fill="none" stroke="var(--green)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${Math.max(0.01, pct * c - (pct < 1 ? 4 : 0))} ${c}" transform="rotate(-90 30 30)"/>` : ''}</svg>`;
}
/** Overview: progress, focus, the week's Daily Missions, the task pinned to the lock screen, today's events as a timeline, tomorrow. To-dos live in „Heute“. */
function viewOverview() {
  const tomorrow = addDays(S.today, 1);
  const day = (evs, d) => { const l = eventsOn(evs, d); return { all: l.filter((e) => wholeDay(e, d)), timed: planItems(l.filter((e) => !wholeDay(e, d)), [], d) }; };
  const block = (x, body, cls = '') => `<a class="tl${cls}" ${evLink(x.ev)} style="${evColor(x.ev)}"><span class="tm">${x.start}</span><span class="x"></span><span class="bk"><b>${esc(x.ev.title)}</b>${body}</span></a>`;
  // the timeline: solid blocks in the calendar colour, a marker for now and how long there is nothing on
  const timeline = (timed) => {
    const now = nowHM(), busy = timed.some((x) => x.start <= now && x.end > now);
    const mark = (next) => `<div class="tl now"><span class="tm">${now}</span><span class="x"></span><span class="fr">${next ? `${fmtDuration(mins(next.start) - mins(now))} frei` : 'Keine Termine mehr'}</span></div>`;
    let out = '', marked = busy, until = '';
    for (const x of timed) {
      const past = x.end <= now, live = x.start <= now && !past, len = mins(x.end) - mins(x.start);
      if (!marked && x.start > now) { out += mark(x); marked = true; }
      else if (until > now && mins(x.start) - mins(until) >= 60) out += `<div class="tl gap"><span></span><span class="x"></span><span class="fr">${fmtDuration(mins(x.start) - mins(until))} frei</span></div>`;
      if (x.end > until) until = x.end;
      out += block(x, `<small>${x.start}–${x.end} · ${live ? `noch ${fmtDuration(mins(x.end) - mins(now))}` : fmtDuration(len)}</small>${x.ev.location && !past ? `<small>${esc(x.ev.location)}</small>` : ''}${live ? `<i><u style="width:${Math.round((mins(now) - mins(x.start)) / len * 100)}%"></u></i>` : ''}`, past ? ' past' : live ? ' live' : '');
    }
    return `<div class="tls">${out}${marked ? '' : mark(null)}</div>`;
  };
  const draw = (data) => {
    if (S.route.name !== 'overview') return;
    const todayAll = top().filter(isToday), total = S.doneToday + todayAll.length;
    const overdue = todayAll.filter((t) => (t.due_date && t.due_date < S.today) || (t.deadline && t.deadline < S.today)).length;
    const fst = S.focus, fi = S.focusInfo;
    if (!fi || Date.now() - fi.at > 60000) loadFocusInfo();
    let html = header(li('today'), greeting(), { sub: fmtDate(S.today) });
    html += `<div class="ov-tiles">
      <a class="ov-tile" href="#/today">${ring(S.doneToday, total)}<div><div class="ov-big">${S.doneToday}<span>/${total}</span></div><div class="ov-sub">${!total ? 'nichts geplant' : todayAll.length ? `noch ${todayAll.length} offen` : 'alles erledigt'}</div>${overdue ? `<div class="ov-sub"><b class="red">${overdue} überfällig</b></div>` : ''}</div></a>
      <a class="ov-tile" href="#/focus">${art('focus', S.today)}<div>${fst ? `<div class="ov-big" data-ftime>${clock(fLeft(fst))}</div><div class="ov-sub">${fst.status === 'running' ? (fst.phase === 'focus' ? 'Fokus läuft' : 'Pause') : 'pausiert'}</div>` : `<div class="ov-big">${fi?.today?.seconds ? fmtFocus(fi.today.seconds) : '–'}</div><div class="ov-sub">${fi?.today?.rounds ? `${fi.today.rounds} ${fi.today.rounds === 1 ? 'Runde' : 'Runden'} Fokus` : 'Fokus starten'}</div>`}</div></a>
    </div>`;
    const pinned = S.liveTasks.map(byId).filter(Boolean).reverse(); // newest first, as on the lock screen
    const pinCard = pinned.length ? secCard('lockpin', 'Angepinnt', 'Sperrbildschirm', pinned.map((t) => rows([t], { inToday: isToday(t) })).join(''), { cls: ' pinned' }) : '';
    const now = day(data?.events, S.today), tm = day(data?.events, tomorrow);
    const why = data ? calNote(data, 'overview') : 'Lade Kalender …', note = why && `<div class="ov-empty">${why}</div>`;
    const planCard = secCard('dayplan', 'Tagesplan', countText(now.timed.length, 'Termin', 'Termine'), note || alldayHtml(now.all) + timeline(now.timed), { cls: ' ov-plan' });
    const n = top().filter((t) => !t.someday && t.due_date === tomorrow).length;
    const tmBody = alldayHtml(tm.all) + (tm.timed.length ? `<div class="tls sm">${tm.timed.map((x) => block(x, '')).join('')}</div>` : '');
    const tmCard = secCard('sunrise', 'Morgen', n ? countText(n, 'Aufgabe', 'Aufgaben') : fmtDate(tomorrow), tmBody || (why ? '' : '<div class="ov-empty">Keine Termine</div>'), { href: '#/upcoming' });
    // Monday to Sunday; on Sundays the coming week, that is when it gets planned
    const next = S.misNext ?? isoWeekday(S.today) === 7, mon = addDays(S.today, 1 - isoWeekday(S.today) + (next ? 7 : 0)), week = weekDays(mon);
    const [all, ok] = week.reduce(([a, b], d) => { const m = missionsOn(d); return [a + m.n, b + m.done.length]; }, [0, 0]);
    const misCard = weekCard('overview', {
      title: TOP_NAME, note: ok ? `${ok} von ${all} geschafft` : all ? `${all} geplant` : 'noch keine', days: week, inline: (t) => !pinned.includes(t),
      head: `<div class="seg mw-seg" role="tablist">${['Diese Woche', 'Nächste Woche'].map((l, i) => `<button role="tab" class="${next === !!i ? 'on' : ''}" aria-selected="${next === !!i}" data-mweek="${i}">${l}</button>`).join('')}</div>`,
    });
    page(`${html}<div class="ov-cols">${planCard}<div class="ov-col">${misCard}${pinCard}${tmCard}</div></div>`);
  };
  withEvents(draw);
}

/** Geplant: week strip to jump, what matters that week, events over several days once on top, a card per day, then a card per month. */
function viewUpcoming() {
  const fut = top().filter((t) => !t.someday && t.due_date && t.due_date > S.today);
  const list = tagFiltered(fut);
  const from = addDays(S.today, 1), to = addDays(S.today, 8);
  const short = (d) => new Date(d + 'T12:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  const head = (leaf, title, note, extra = '') => `<div class="dh">${leaf}<div><b>${title}</b><small>${note}</small></div>${extra}</div>`;
  const draw = (data) => {
    if (S.route.name !== 'upcoming') return;
    const evs = S.tagFilter ? [] : data?.events || [];
    const long = evs.filter((e) => e.allDay && addDays(e.start, 1) < e.end && e.start < to && e.end > from).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
    const days = [...Array(7)].map((_, i) => {
      const d = addDays(from, i), on = eventsOn(evs, d).filter((e) => !long.includes(e)), ts = sortTasks(list.filter((t) => t.due_date === d));
      const plan = planItems(on.filter((e) => !wholeDay(e, d)), ts.filter((t) => t.due_time), d), all = on.filter((e) => wholeDay(e, d));
      const colors = [...new Set([...all, ...plan.filter((it) => it.ev).map((it) => it.ev)].map((e) => e.color))].slice(0, 3);
      const note = [countText(on.length, 'Termin', 'Termine'), countText(ts.length, 'Aufgabe', 'Aufgaben')].filter(Boolean).join(' · ') || 'frei';
      return { d, wd: WDL[isoWeekday(d)], title: i ? WDL[isoWeekday(d)] : 'Morgen', all, plan, free: ts.filter((t) => !t.due_time), n: ts.length, colors, note };
    });
    let html = header(li('upcoming'), 'Geplant') + tagBar(fut);
    html += `<div class="wk">${days.map((x) => `<button data-day="${x.d}" aria-label="${x.wd}, ${short(x.d)}: ${x.note}"><small>${WD[isoWeekday(x.d)]}</small><b>${+x.d.slice(8, 10)}</b><span>${x.colors.map((c) => `<i style="background:${esc(c)}"></i>`).join('')}${x.n ? '<i class="t"></i>' : ''}</span></button>`).join('')}</div>`;
    // what matters in the days ahead: Daily Missions, P1 and deadlines
    const big = (d) => sortTasks(fut.filter((t) => t.due_date === d && t.priority === 1).concat(top().filter((t) => t.deadline === d && !(t.due_date === d && t.priority === 1)))).filter((t) => t.mission !== d);
    const ahead = days.map((x) => x.d), nm = ahead.reduce((n, d) => n + missionsOn(d).n, 0), np = ahead.reduce((n, d) => n + big(d).length, 0);
    if (!S.tagFilter) html += weekCard('upcoming', { title: 'Woche im Blick', note: [countText(nm, 'Mission', 'Missions'), np && `${np} weitere`].filter(Boolean).join(' · ') || 'nichts Wichtiges', days: ahead, more: big, none: 'nichts Wichtiges', inline: (t) => !fut.includes(t) }); // the others have their row in the days below
    if (long.length) html += `<div class="lng">${long.map((e) => `<a class="ad" ${evLink(e)} style="${evColor(e)}"><b>${esc(e.title)}</b><span>${e.start > from ? `${short(e.start)} – ` : 'bis '}${short(addDays(e.end, -1))}</span></a>`).join('')}</div>`;
    const cards = [];
    for (const x of days) {
      const add = `<button class="dadd" data-add='${esc(JSON.stringify({ when: x.d }))}' aria-label="Neue Aufgabe am ${x.wd}">${ic('plus')}</button>`;
      cards.push(`<div class="sec crd day" id="d-${x.d}">${head(`<span class="leaf"><b>${WD[isoWeekday(x.d)].toUpperCase()}</b>${+x.d.slice(8, 10)}</span>`, x.title, x.note, add)}${alldayHtml(x.all)}${planHtml(x.plan)}${rows(x.free, { inDay: true })}</div>`);
    }
    const groups = new Map();
    for (const t of sortTasks(list.filter((t) => t.due_date >= to))) {
      const key = t.due_date.slice(0, 7);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    for (const [key, ts] of groups) {
      const [y, m] = key.split('-').map(Number);
      cards.push(`<div class="sec crd mon">${head(`<span class="leaf m"><b></b>${MON[m - 1].slice(0, 3)}</span>`, `${MON[m - 1]}${y !== +S.today.slice(0, 4) ? ' ' + y : ''}`, countText(ts.length, 'Aufgabe', 'Aufgaben'))}${ts.map((t, i) => (S.expanded === t.id && !isMobile() ? cardHtml(t) : `<div class="pl"><span class="pl-t dt">${ts[i - 1]?.due_date === t.due_date ? '' : `<b>${+t.due_date.slice(8, 10)}.</b>${WD[isoWeekday(t.due_date)]}`}</span>${rowHtml(t, { inDay: true })}</div>`)).join('')}</div>`);
    }
    html += zigzag(cards);
    page(html);
  };
  withEvents(draw);
}

function groupedByProject(list, opts) {
  const cards = [], card = (href, icon, area, name, ts, o) => cards.push([`<div class="sec crd"><a class="sec-h" href="${href}">${icon}<span>${area ? `<small>${esc(area)} ›</small> ` : ''}${esc(name)}</span><span class="meta">${ts.length}${ic('right')}</span></a>${rows(bySort(ts), o)}</div>`, ts.length + 1, href]);
  const loose = list.filter((t) => t.project_id === 'inbox');
  if (loose.length) card('#/inbox', li('inbox'), '', 'Inbox', loose, opts);
  for (const p of [...projectsIn(null), ...areas().flatMap((a) => [a, ...projectsIn(a.id)])]) {
    const ts = list.filter((t) => t.project_id === p.id), a = p.parent_id && project(p.parent_id);
    if (ts.length) card(`#/${p.is_main ? 'area' : 'project'}/${p.id}`, p.is_main ? li('areaOpen') : nic(p), a ? a.name : '', p.name, ts, { ...opts, showProject: false });
  }
  return balanced(cards);
}
function viewAnytime() {
  const all = top().filter(keepIn(isAnytime));
  const list = tagFiltered(all);
  page(header(li('anytime'), 'Jederzeit') + tagBar(all) + (list.length ? groupedByProject(list, { star: true }) : emptyState('layers', 'var(--teal)', 'Keine Aufgaben')));
}
// ================================================================ notes („Notizen“): a sheet to scribble on per day, for what is no task yet; it counts nowhere
/**
 * S.notes = the last two weeks (since S.notesFrom) and every day with something open, S.noteLabels = their labels. A line can have a page of its own: the lines written under it (`parent`).
 * NT: days further back that were looked at; the line being written on (open, its text while typing, fresh = not sent yet, title = on its own page); the one just turned into something; …
 */
const NT = { old: new Map(), days: new Set(), labels: new Set(), open: null, text: null, fresh: null, title: false, made: null, show: null, more: null, from: null, redraw: false, commit: 0, edit: 0 };
const noteById = (id) => S.notes.find((n) => n.id === id) || NT.old.get(id);
/** Everything on that day's sheet and on the pages of its lines. Days in S.notes are complete from S.notesFrom on, earlier ones once they have been loaded. */
const dayNotes = (day) => (NT.days.has(day) && day < S.notesFrom ? [...NT.old.values()].map((n) => S.notes.find((x) => x.id === n.id) || n) : S.notes).filter((n) => n.day === day);
const notesOn = (day) => dayNotes(day).filter((n) => !n.parent);
const under = (n) => dayNotes(n.day).filter((x) => x.parent === n.id);
/** A line and everything written under it. */
function noteTree(n) { const all = dayNotes(n.day), out = [n]; for (const x of out) out.push(...all.filter((k) => k.parent === x.id)); return out; }
const openNote = (n) => n.status === 'open';
const openBefore = () => S.notes.filter((n) => openNote(n) && !n.parent && n.day < S.today).sort((a, b) => b.day.localeCompare(a.day));
const dayLeaf = (d) => `<span class="leaf"><b>${WD[isoWeekday(d)].toUpperCase()}</b>${+d.slice(8, 10)}</span>`;
const dayName = (d) => (d === S.today ? 'Heute' : d === addDays(S.today, -1) ? 'Gestern' : WDL[isoWeekday(d)]);
/** „26. Dez.“ or „26. Dez. 2025“ */
const dayMonth = (d) => fmtDate(d).split(', ')[1];
/** „27. Dezember“, with the weekday if the name of the day does not say it. */
const dayFull = (d) => `${d >= addDays(S.today, -1) ? WDL[isoWeekday(d)] + ', ' : ''}${+d.slice(8, 10)}. ${MON[+d.slice(5, 7) - 1]}${d.slice(0, 4) === S.today.slice(0, 4) ? '' : ' ' + d.slice(0, 4)}`;
const dayHash = (d) => (d >= S.today ? '#/notes' : '#/notes/' + d);

/** Into the lists: at the end of the day, or behind the line `after` ('' = in front of everything). */
function putNote(n, after = null) {
  const put = (list) => { const i = after === '' ? 0 : list.findIndex((x) => x.id === after) + 1 || list.length; list.splice(i, 0, n); return list; };
  put(S.notes);
  if (NT.days.has(n.day)) NT.old = new Map(put([...NT.old.values()]).map((x) => [x.id, x]));
}
function setNote(id, patch) {
  const old = NT.old.get(id), n = S.notes.find((x) => x.id === id);
  for (const x of [old, n]) if (x) { Object.assign(x, patch); if (patch.status === 'open') { delete x.ref; delete x.closed_at; } }
  if (old && !n && openNote(old) && !old.parent) S.notes.unshift(old); // an old point is open again: it belongs to „Noch offen“
}
/** Out of the lists with everything under it. Returns what went and the line in front of it. */
function dropNote(id) {
  const n = noteById(id);
  if (!n) return { gone: [], after: null };
  const gone = noteTree(n), ids = new Set(gone.map((x) => x.id)), list = S.notes.includes(n) ? S.notes : [...NT.old.values()], after = list[list.indexOf(n) - 1]?.id || '';
  S.notes = S.notes.filter((x) => !ids.has(x.id));
  for (const x of ids) NT.old.delete(x);
  return { gone, after };
}
/** After a sync: the line under the cursor is as it is on the screen. */
function keepNote() {
  if (NT.fresh && !noteById(NT.fresh.note.id)) putNote(NT.fresh.note, NT.fresh.after);
  if (NT.open && NT.text) setNote(NT.open, { text: NT.text });
}
/** Notes always take the way through the queue: on the device before the first try, sent one after the other. */
function queueNote(q) {
  const last = queue.at(-1);
  if (q.op === 'note' && 'text' in q.patch && last?.op === 'note' && last.id === q.id && 'text' in last.patch && !net.syncing) Object.assign(last.patch, q.patch); // while typing
  else queue.push({ ...q, live: true });
  saveQueue();
  sync();
}
function changeNote(id, patch) { setNote(id, patch); queueNote({ op: 'note', id, patch }); }
const queueNew = (n, after) => queueNote({ op: 'noteAdd', id: n.id, day: n.day, text: n.text, parent: n.parent, labels: n.labels, after: after || undefined, note: { ...n } });

// ---- labels: only for notes, the tags of tasks have nothing to do with them
const labelColor = (name) => NOTES.findLabel(S.noteLabels, name)?.color || '#8e8e96';
const labelTag = (name) => `<button class="ntag" data-nlabel="${esc(name)}" style="--c:${esc(labelColor(name))}">${esc(name)}</button>`;
/** What saveLabel in src/notes.js does, for what is on the device. */
function applyLabel({ name, color, to, gone }) {
  const old = NOTES.findLabel(S.noteLabels, name), next = gone ? null : to || old?.name || name;
  if (old && next !== old.name) for (const n of new Set([...S.notes, ...NT.old.values()])) if (n.labels?.includes(old.name)) n.labels = [...new Set(n.labels.flatMap((l) => (l !== old.name ? [l] : gone ? [] : [next])))];
  if (gone || (old && S.noteLabels.some((l) => l !== old && l.name === next))) S.noteLabels = S.noteLabels.filter((l) => l !== old);
  else if (old) old.name = next;
  const now = !gone && S.noteLabels.find((l) => l.name === next);
  if (now) now.color = color || now.color; else if (!gone) S.noteLabels.push({ name: next, color: color || NOTES.freeColor(S.noteLabels) });
}
function setLabel(body) { applyLabel(body); queueNote({ op: 'noteLabel', id: 'label', body }); }
/** The labels as they are written; new ones are made on the way. */
function useLabels(names) {
  const own = NOTES.ownNames(S.noteLabels, names);
  for (const name of own) if (!NOTES.findLabel(S.noteLabels, name)) { setLabel({ name, color: NOTES.freeColor(S.noteLabels) }); toast(`Neues Label „${name}“`); $('.flt')?.replaceWith(html(labelBar())); }
  return own;
}
const html = (str) => { const t = document.createElement('template'); t.innerHTML = str; return t.content.firstElementChild; };
const labelBar = (on = /^label\/(.+)/.exec(S.route.arg)?.[1] || '') => `<div class="flt">${S.noteLabels.length ? `<a class="${on ? '' : 'on'}" href="#/notes">Alle</a>` : ''}${S.noteLabels.map((l) => `<a class="lab${l.name === on ? ' on' : ''}" href="#/notes/label/${encodeURIComponent(l.name)}" style="--c:${esc(l.color)}">${esc(l.name)}</a>`).join('')}<button data-nlabel="" aria-label="Neues Label">${ic('plus')}${S.noteLabels.length ? '' : 'Label'}</button></div>`;
/** Labels of one note: tap to put on or take off. */
function pickLabels(n) {
  const draw = () => {
    const on = noteById(n.id)?.labels || [];
    return `<h3>Label</h3><div class="pop-task">${esc(n.text)}</div>${S.noteLabels.map((l) => `<button class="pop-item${on.includes(l.name) ? ' on' : ''}" data-l="${esc(l.name)}"><i class="ldot" style="--c:${esc(l.color)}"></i>${esc(l.name)}${on.includes(l.name) ? `<span class="sub">${ic('check', 'color:var(--blue)')}</span>` : ''}</button>`).join('')}
      <div class="pop-row"><input class="field" data-lnew maxlength="30" enterkeyhint="done" placeholder="Neues Label"><button class="btn blue" data-close>Fertig</button></div>`;
  };
  const el = pop(draw());
  const put = (labels) => { haptic('select'); changeNote(n.id, { labels }); el.innerHTML = draw(); drawNotes(); };
  const add = () => { const v = NOTES.cleanLabel($('[data-lnew]', el).value); if (v) put(useLabels([...(noteById(n.id)?.labels || []), v])); return !!v; };
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!add()) closePop(); } });
  el.addEventListener('click', (e) => {
    const l = e.target.closest('[data-l]')?.dataset.l, on = noteById(n.id)?.labels || [];
    if (l) put(on.includes(l) ? on.filter((x) => x !== l) : [...on, l]);
    else if (e.target.closest('[data-close]')) { add(); closePop(); }
  });
}
/** Makes a new label or changes one: name, colour, delete. */
function editLabel(name = '') {
  const l = name ? NOTES.findLabel(S.noteLabels, name) : { name: '', color: NOTES.freeColor(S.noteLabels) };
  if (!l) return;
  let { color } = l;
  const el = pop(`${sheetHead(name ? 'Label ändern' : 'Neues Label', 'Sichern')}<div class="lb-ed"><input class="field" maxlength="30" enterkeyhint="done" placeholder="Name, z. B. Idee" value="${esc(l.name)}" aria-label="Name"><div class="lcols">${NOTES.LABEL_COLORS.map(([c, n]) => `<button data-c="${c}" style="--c:${c}" aria-label="${n}" class="${c === color ? 'on' : ''}"></button>`).join('')}</div>${name ? `<button class="btn red" data-del>${ic('trash')}Label löschen</button>` : ''}</div>`);
  const inp = $('input', el), again = (to) => { closePop(); if (name) history.replaceState(null, '', to ? '#/notes/label/' + encodeURIComponent(to) : '#/notes'); route(); };
  const save = () => {
    const to = NOTES.cleanLabel(inp.value), same = to && NOTES.findLabel(S.noteLabels, to);
    if (!to) return inp.focus();
    if (same && same !== l && (!name || !confirm(`„${same.name}“ gibt es schon. Beide Labels zusammenlegen?`))) return name ? undefined : toast('Dieses Label gibt es schon');
    haptic();
    setLabel(name ? { name, to: same && same !== l ? same.name : to, color } : { name: to, color });
    if (!name) toast(`Label „${to}“ ist da. Zum Vergeben auf einen Punkt tippen`);
    return again(to);
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); save(); } });
  el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-c]');
    if (c) { color = c.dataset.c; haptic('select'); $$('[data-c]', el).forEach((b) => b.classList.toggle('on', b === c)); }
    else if (e.target.closest('[data-ok]')) save();
    else if (e.target.closest('[data-close]')) closePop();
    else if (e.target.closest('[data-del]') && confirm(`Label „${name}“ löschen? Die Notizen bleiben.`)) { setLabel({ name, gone: true }); again(''); }
  });
  if (!name) inp.focus();
}

// ---- drawing
/** What a point became, as it is now. */
function noteRef(n) {
  if (n.status === 'project') { const p = project(n.ref.id); return p ? { text: `Projekt · ${p.name}`, href: `#/project/${p.id}`, icon: pie(p.color || 'var(--blue)', 0, 0) } : { text: 'Projekt gelöscht', gone: true }; }
  const t = byId(n.ref.id);
  if (t) return { text: `To-do · ${t.due_date ? relShort(t.due_date) : t.project_id === 'inbox' ? 'Inbox' : project(t.project_id)?.name || ''}`, href: `#/task/${t.id}`, task: t };
  return n.ref.gone ? { text: 'To-do gelöscht', gone: true } : { text: 'To-do · erledigt', href: '#/logbook', icon: ic('check'), done: true };
}
/** Labels, what it became and, right after that, the buttons for the day. */
function noteExtras(n) {
  const ref = n.ref && noteRef(n), btn = (k, label) => `<button class="na" data-nact="${k}">${label}</button>`;
  return (n.labels || []).map((l) => ' ' + labelTag(l)).join('') + (ref ? `<a class="lk${ref.gone ? ' gone' : ''}"${ref.href ? ` href="${ref.href}"` : ''}>${ref.icon || ''}${esc(ref.text)}</a>` : '')
    + (NT.made === n.id && ref ? `<div class="ax">${ref.task ? btn('today', 'Heute') + btn('tomorrow', 'Morgen') + btn('date', 'Datum') : ''}${btn('back', 'Rückgängig')}</div>` : '');
}
const STAR = '<svg class="i" viewBox="0 0 24 24"><path d="M12 2c1.2 6.4 3.6 8.8 10 10-6.4 1.2-8.8 3.6-10 10-1.2-6.4-3.6-8.8-10-10 6.4-1.2 8.8-3.6 10-10z" fill="currentColor" stroke="none"/></svg>';
const dayShort = (d) => (daysBetween(d, S.today) < 7 ? `${WD[isoWeekday(d)]}, ${+d.slice(8, 10)}.` : dayMonth(d));
/** One line. opts: day = say which day it is from, up = say which line it is written under. */
function noteRow(n, opts = {}) {
  const edit = NT.open === n.id && !NT.title, lines = under(n).length, up = opts.up && n.parent && noteById(n.parent);
  return `<div class="nt is-${n.status}${n.who === 'claude' ? ' cl' : ''}" data-note="${n.id}"><button class="mk" aria-label="Was tun mit dieser Notiz?" aria-haspopup="menu">${n.who === 'claude' ? STAR : ''}</button>
    <div class="bd">${up ? `<small class="up">zu: ${esc(up.text)}</small>` : ''}${edit ? `<textarea rows="1" data-ntext="${n.id}" enterkeyhint="enter" aria-label="Notiz">${esc(n.text)}</textarea>` : `<span class="tx">${esc(n.text)}</span>`}${noteExtras(n)}</div>
    ${n.who === 'claude' ? '<em class="by">Claude</em>' : ''}<a class="go${lines ? ' has' : ''}" href="#/notes/p/${n.id}" aria-label="Seite zu dieser Notiz"><span>${[opts.day && dayShort(n.day), countText(lines, 'Zeile', 'Zeilen')].filter(Boolean).join(' · ')}</span>${ic('right')}</a></div>`;
}
const noteRows = (list, opts) => list.map((n) => noteRow(n, opts)).join('');
const labelled = (name) => { const has = (n) => n.labels?.includes(name); return [...new Map([...[...NT.old.values()].filter((n) => n.day < S.notesFrom), ...S.notes].filter(has).map((n) => [n.id, n])).values()]; };
const BOX_MAX = 8; // points in the box in Heute, the rest is on the page
/** The parts of the pages that change with every point. They are drawn on their own, so that the field below them keeps the cursor. */
const NOTE_PART = {
  day: (day) => noteRows(notesOn(day)) || (NT.days.has(day) || day >= S.notesFrom ? '' : '<div class="nt-0">Lädt …</div>'),
  page: (id) => { const n = noteById(id); return n ? noteRows(under(n)) : ''; },
  meta: (id) => { const n = noteById(id); return n ? `${noteExtras(n)}${n.labels?.length ? '' : ` <button class="ntag add" data-nact="label">${ic('plus')}Label</button>`}<span class="wh">${n.who === 'claude' ? 'Claude' : 'Notiz'} ${n.day >= addDays(S.today, -1) ? 'von ' + dayName(n.day).toLowerCase() : 'vom ' + dayMonth(n.day)}${dateOf(new Date(n.created_at)) === n.day ? ', ' + timeOf(n.created_at) : ''}${{ done: ' · erledigt', dropped: ' · verworfen' }[n.status] || ''}</span>` : ''; },
  label: (name) => { const l = labelled(name); return [...new Set(l.map((n) => n.day))].sort().reverse().map((d) => `<a class="dsep" href="${dayHash(d)}">${d >= addDays(S.today, -1) ? dayName(d) : dayName(d) + ', ' + dayFull(d)}</a>${noteRows(l.filter((n) => n.day === d), { up: true })}`).join('') || `<div class="nt-0">${NT.labels.has(name) ? `Noch keine Notiz mit diesem Label. Schreib „#${esc(name)}“ in eine Zeile oder tippe auf ihren Punkt.` : 'Lädt …'}</div>`; },
  labelN: (name) => countText(labelled(name).length, 'Notiz', 'Notizen'),
  older: () => noteRows(openBefore(), { day: true }),
  olderN: () => countText(openBefore().length, 'Punkt', 'Punkte'),
  box: () => noteRows(notesOn(S.today).slice(-BOX_MAX)),
  boxN: () => { const n = notesOn(S.today).filter(openNote).length; return n ? `${n} offen` : ''; },
  foot: () => { const old = openBefore().length, more = notesOn(S.today).length - BOX_MAX, txt = [more > 0 && `${more} weitere von heute`, old && `${old} offen aus den Vortagen`].filter(Boolean).join(' · '); return txt ? `<a class="nmore" href="#/notes"><span>${txt}</span><b>Alle ansehen</b></a>` : ''; },
  sum: (day) => { const l = notesOn(day), n = l.filter(openNote).length; return [countText(l.length, 'Punkt', 'Punkte'), n && `${n} offen`].filter(Boolean).join(' · '); },
};
const notePart = (k, arg = '', tag = 'div') => `<${tag} data-npart="${k}" data-arg="${esc(arg)}">${NOTE_PART[k](arg)}</${tag}>`;
function drawNotes() {
  for (const el of $$('[data-npart]')) {
    const now = NOTE_PART[el.dataset.npart](el.dataset.arg);
    if (el._html === now) continue;
    el.innerHTML = el._html = now;
    if (el.dataset.npart === 'older') el.closest('.paper').hidden = !now;
  }
  $$('.nt textarea').forEach(autosize);
}
/** Where new lines go: a day ('' = today, also after midnight) or the page of a line. */
const samePlace = (a, b) => a.day === b.day && a.parent === b.parent;
const placeOf = (t) => ({ day: t.dataset.day, parent: t.dataset.parent });
const noteField = (at = {}) => {
  const place = { day: '', parent: '', ...at }, draft = store.get('noteDraft', null);
  return `<div class="nin"><textarea rows="1" data-nnew data-day="${place.day}" data-parent="${place.parent}" placeholder="Schreib einfach los …" enterkeyhint="enter" aria-label="Neue Zeile">${draft?.text && samePlace(draft, place) ? esc(draft.text) : ''}</textarea></div>`;
};
const noteTyping = () => document.activeElement?.matches?.('[data-nnew], [data-ntext], [data-ntitle]');

/** The box at the very end of Heute, apart from everything else. */
const noteBox = () => (S.tagFilter ? '' : `<div class="nsep">${secCard('notes', 'Notizen', notePart('boxN', '', 'span'), notePart('box') + noteField() + notePart('foot'), { href: '#/notes', cls: ' paper' })}</div>`);
function viewNotes() {
  const arg = S.route.arg || '', [, kind, rest] = /^(p|label)\/(.+)$/.exec(arg) || [];
  if (kind) return (kind === 'p' ? viewNotePage : viewNoteLabel)(rest);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(arg) && arg < S.today ? arg : S.today, now = day === S.today, older = now && openBefore().length;
  const sheet = `<div class="paper sheet${older ? ' short' : ''}"><div class="nd"><b>${dayName(day)}</b><span>${dayFull(day)}</span><button class="iconbtn" data-nday="-1" aria-label="Früherer Tag">${ic('left')}</button><button class="iconbtn" data-nday="1" aria-label="Späterer Tag"${now ? ' disabled' : ''}>${ic('right')}</button></div>${notePart('day', day)}${noteField({ day: now ? '' : day })}</div>`;
  page(header(li('notes'), 'Notizen') + labelBar() + two([[sheet, 0], [older && `<div class="paper"><div class="nd"><b>Noch offen</b><span>${notePart('olderN', '', 'span')}</span></div>${notePart('older')}</div>`, 1]]));
  if (day < S.notesFrom && !NT.days.has(day)) loadNotes(`day=${day}`, day).then(noteShown, () => { const el = $('[data-npart="day"]'); if (el && !notesOn(day).length) el.innerHTML = '<div class="nt-0">Dieser Tag lässt sich nur mit Internet laden</div>'; });
  return showNote();
}
/** The page of one line: what is written under it. */
function viewNotePage(id) {
  const n = noteById(id);
  if (!n) {
    page(header(li('notes'), 'Notizen') + '<div class="paper sheet"><div class="nt-0">Lädt …</div></div>');
    return void loadNotes('id=' + encodeURIComponent(id)).then(() => { if (S.route.arg === 'p/' + id) { if (noteById(id)) render(); else go('#/notes'); } }, () => { const el = $('.paper .nt-0'); if (el) el.textContent = net.online ? 'Diese Notiz gibt es nicht mehr' : 'Diese Notiz lässt sich nur mit Internet laden'; });
  }
  const up = noteUp(n);
  $('#topbar .back').outerHTML = `<button class="back" data-nup>${ic('left')}<span>${esc(up.name)}</span></button>`;
  page(`<button class="nup" data-nup>${ic('left')}${esc(up.name)}</button><div class="paper sheet sub${n.who === 'claude' ? ' cl' : ''}" data-npage="${n.id}"><div class="nh"><textarea rows="1" data-ntitle="${n.id}" enterkeyhint="next" aria-label="Notiz">${esc(n.text)}</textarea><button class="iconbtn" data-nmenu aria-label="Was tun mit dieser Notiz?" aria-haspopup="menu">${ic('more')}</button></div>${notePart('meta', n.id)}${notePart('page', n.id)}${noteField({ day: n.day, parent: n.id })}</div>`);
  return showNote();
}
/** Where the way back from a line's page leads: to the line above it, else to where Nic came from. */
function noteUp(n) {
  const above = n.parent && noteById(n.parent), cut = (s) => (s.length > 24 ? s.slice(0, 23).trimEnd() + '…' : s);
  if (above) return { name: cut(above.text), hash: '#/notes/p/' + above.id };
  return NT.from || { name: 'Notizen', hash: dayHash(n.day) };
}
/** All lines with one label, day by day. */
function viewNoteLabel(name) {
  const l = NOTES.findLabel(S.noteLabels, name);
  if (!l) return page(header(li('notes'), 'Notizen') + labelBar() + `<div class="paper sheet"><div class="nt-0">Das Label „${esc(name)}“ gibt es nicht</div></div>`); // or not yet: the first sync draws again
  page(header(li('notes'), 'Notizen') + labelBar(l.name) + `<div class="paper sheet"><div class="nd"><b>${esc(l.name)}</b><span>${notePart('labelN', l.name, 'span')}</span><button class="na" data-nlabedit="${esc(l.name)}">Ändern</button></div>${notePart('label', l.name)}</div>`);
  $('.flt .on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (!NT.labels.has(l.name)) loadNotes('label=' + encodeURIComponent(l.name)).then(() => { NT.labels.add(l.name); noteShown(); }, () => { NT.labels.add(l.name); drawNotes(); });
}
/** Loads whole days. Returns their notes. */
async function loadNotes(query, day) {
  const r = await api('/notes?' + query);
  if (day) NT.days.add(day);
  for (const n of r.notes) { NT.days.add(n.day); if (!NT.old.has(n.id) || !queue.some((q) => q.id === n.id)) NT.old.set(n.id, n); }
  return r;
}
function noteShown() { drawNotes(); showNote(); }
/** After a tap on a search result: the point is in view and lights up. */
function showNote() {
  const el = NT.show && $(`[data-note="${NT.show}"]`);
  if (!el) return;
  NT.show = null;
  setTimeout(() => el.scrollIntoView({ block: 'center' }), 0);
  el.classList.add('flash');
}
/** One day with notes further back or forward; days without any are skipped. */
async function turnDay(btn) {
  const dir = +btn.dataset.nday, day = S.route.arg || S.today, known = [...new Set(S.notes.filter((n) => n.day >= S.notesFrom).map((n) => n.day))].sort();
  let to = dir < 0 ? known.filter((d) => d < day).at(-1) : day >= S.notesFrom ? known.find((d) => d > day) || S.today : null;
  if (!to) {
    const r = await busy(btn, () => loadNotes(`${dir < 0 ? 'before' : 'after'}=${dir < 0 && day > S.notesFrom ? S.notesFrom : day}`));
    if (!r) return;
    to = r.notes[0]?.day || (dir > 0 ? S.today : null);
    if (!to) return void toast('Davor gibt es keine Notizen');
  }
  haptic('select');
  history.replaceState(null, '', dayHash(to));
  route();
}
/** Third tab of the logbook: all days with notes. */
async function viewNoteLog() {
  const draw = () => {
    if (S.route.name !== 'notelog') return;
    const days = [...new Set([...S.notes.filter((n) => n.day >= S.notesFrom), ...NT.old.values()].map((n) => n.day))].filter((d) => d >= (NT.more?.from || S.notesFrom)).sort().reverse();
    page(header(li('logbook'), 'Logbuch') + lbTabs('notelog') + zigzag(days.map((d) => `<div class="paper"><a class="dh" href="${dayHash(d)}">${dayLeaf(d)}<div><b>${dayName(d)}</b><small>${d >= addDays(S.today, -1) ? '' : dayMonth(d) + ' · '}${notePart('sum', d, 'span')}</small></div>${ic('right')}</a>${notePart('day', d)}</div>`))
      + (days.length ? '' : emptyState('list', 'var(--yellow)', NT.more ? 'Noch keine Notizen' : 'Lädt …')) + (NT.more?.more ? '<button class="btn nt-more" data-nmore>Ältere laden</button>' : ''));
  };
  draw();
  if (!NT.more) await moreNotes().then(draw, () => {});
}
async function moreNotes() {
  const before = NT.more?.from || S.notesFrom, r = await loadNotes('log=' + before);
  NT.more = { from: r.notes[0]?.day || before, more: r.more };
}

// ---- writing
const oneLine = (v) => v.replace(/\s*\n+\s*/g, ' ').trim().slice(0, 1000);
/** New lines at a place, behind the line `after` or at the end. Returns the last one. */
function addNotes(text, at, after = null) {
  let n = null;
  for (const line of text.split(/\n+/).map((l) => l.replace(/^\s*[-–•*]\s+/, '').trim()).filter(Boolean)) {
    const { text: rest, labels } = NOTES.hashtags(line);
    n = { id: newId(), day: at.day || S.today, text: rest.slice(0, 1000), who: 'nic', status: 'open', created_at: new Date().toISOString(), ...(at.parent && { parent: at.parent }), ...(labels.length && { labels: useLabels(labels) }) };
    putNote(n, after);
    queueNew(n, after);
    if (after) after = n.id;
  }
  return n;
}
/** Text that was never finished because the app was closed: it becomes a line where it was written. */
function saveDraft() {
  const d = store.get('noteDraft', null), draft = typeof d === 'string' ? { text: d, day: '', parent: '' } : d;
  store.set('noteDraft', null);
  if (draft?.text?.trim()) addNotes(draft.text, draft);
}
/** Takes what is in the field. The field stays where it is on the screen, so the next line can follow at once. */
function commitNew(inp, text = inp.value, at = placeOf(inp)) {
  clearTimeout(NT.commit);
  store.set('noteDraft', null);
  if (inp.isConnected && inp.value === text) { inp.value = ''; autosize(inp); }
  const y = inp.isConnected && inp.getBoundingClientRect().top;
  if (!addNotes(text, at)) return;
  haptic('select');
  drawNotes();
  if (inp.isConnected) $('#main').scrollTop += inp.getBoundingClientRect().top - y;
}
/** Writing goes on in a line, at `pos` (default: its end). */
function openNoteRow(id, pos = null) {
  closeNoteRow();
  NT.open = id;
  $('[data-nnew]')?.focus({ preventScroll: true }); // the keyboard stays while the line becomes a field
  drawNotes();
  const t = $(`[data-ntext="${id}"]`);
  if (t) { t.focus({ preventScroll: true }); t.setSelectionRange(pos ?? t.value.length, pos ?? t.value.length); t.scrollIntoView({ block: 'nearest' }); }
}
/** A new line behind another one, with the cursor in it. It exists for the server once there is something in it. */
function freshLine(n) {
  closeNoteRow();
  const note = { id: newId(), day: n.day, text: '', who: 'nic', status: 'open', created_at: new Date().toISOString(), ...(n.parent && { parent: n.parent }) };
  putNote(note, n.id);
  openNoteRow(note.id);
  NT.fresh = { note, after: n.id };
}
/** Done with the open line: #labels are taken out of the text; one without any text left goes. */
function closeNoteRow() {
  const id = NT.open, n = id && noteById(id);
  if (!id) return;
  flushNote();
  const blank = NT.text === '', { fresh, title } = NT;
  Object.assign(NT, { open: null, text: null, fresh: null, title: false });
  if (n && fresh) dropNote(id);
  else if (n && blank && !title) deleteNote(n);
  else if (n) {
    const { text, labels } = NOTES.hashtags(n.text);
    if (labels.length) changeNote(id, { text, labels: useLabels([...(n.labels || []), ...labels]) });
    const t = title && $('[data-ntitle]');
    if (t) { t.value = n.text; autosize(t); }
  }
  drawNotes();
}
function flushNote() {
  clearTimeout(NT.edit);
  const { open: id, text, fresh } = NT;
  if (!id || !text || !noteById(id)) return;
  NT.text = NT.fresh = null;
  if (fresh) queueNew(noteById(id), fresh.after); else queueNote({ op: 'note', id, patch: { text } });
}
function typeNote(t) {
  NT.text = oneLine(t.value);
  if (NT.text) setNote(NT.open, { text: NT.text });
  clearTimeout(NT.edit);
  NT.edit = setTimeout(flushNote, 800);
}
/** Enter in a line: what is behind the cursor becomes the next one. */
function splitNote(t) {
  const id = t.dataset.ntext, part = t.closest('[data-npart]').dataset.npart, a = oneLine(t.value.slice(0, t.selectionStart)), b = oneLine(t.value.slice(t.selectionEnd)), row = t.closest('.nt');
  if (!a || !['day', 'page', 'box'].includes(part)) return closeNoteRow();
  if (b) { t.value = a; typeNote(t); }
  const last = !row.nextElementSibling;
  closeNoteRow();
  const n = noteById(id);
  if (b) { const next = addNotes(b, { day: n.day, parent: n.parent }, id); haptic('select'); return openNoteRow(next.id, 0); }
  if (last && $('[data-nnew]')) return $('[data-nnew]').focus();
  return freshLine(n);
}
/** Backspace in an empty line: it goes, the cursor is at the end of the line above. */
function lineAbove(t) {
  const row = t.closest('.nt') || t.closest('.nin').previousElementSibling?.lastElementChild, above = t.dataset.ntext ? row.previousElementSibling : row, n = above?.dataset.note && noteById(above.dataset.note);
  closeNoteRow();
  if (n && openNote(n)) openNoteRow(n.id); else $('[data-nnew]')?.focus();
}
function deleteNote(n) {
  const { gone, after } = dropNote(n.id), back = S.route.arg === 'p/' + n.id && noteUp(n), more = gone.length - 1;
  if (NT.open === n.id) Object.assign(NT, { open: null, text: null, fresh: null });
  queueNote({ op: 'noteDel', id: n.id });
  if (back) go(back.hash); else drawNotes();
  toast(more ? `Notiz mit ${countText(more, 'Zeile', 'Zeilen')} gelöscht` : 'Notiz gelöscht', 'Rückgängig', () => {
    gone.forEach((x, i) => putNote(x, i ? null : after));
    queueNote({ op: 'noteUndel', id: n.id, notes: gone, after });
    if (back) go('#/notes/p/' + n.id); else drawNotes();
  });
}
/** The point becomes a task or a project, with what is written under it as its notes: here at once, on the server when there is a connection. */
function convertNote(n, to, area = null) {
  const id = newId(), { text } = n, more = (cut) => [text.length > cut && text, NOTES.linesUnder(n.id, dayNotes(n.day)).join('\n')].filter(Boolean).join('\n\n');
  let q;
  if (to === 'task') {
    const task = localTask(id, { title: text.length > 200 ? text.slice(0, 199) + '…' : text, notes: more(200) });
    applyLocal(task, { due_date: null });
    S.tasks.push(task);
    q = { task, body: { to, task: { id } } };
  } else {
    const list = RULES.AREA_COLORS || [['#3478f6']], color = list[S.projects.length % list.length][0];
    const p = { id, name: text.slice(0, 100), color, area_id: area }, local = { id, name: p.name, color, sort: 1e6, parent_id: area, is_main: 0, notes: more(100) };
    S.projects.push(local);
    q = { project: local, body: { to, project: p } };
  }
  const ref = { id, title: text, done: false, gone: false };
  setNote(n.id, { status: to, ref });
  queueNote({ op: 'noteTo', id: n.id, made: id, ref, ...q });
  NT.made = n.id;
  haptic('success');
  drawNotes(); renderSide();
}
function dropMade(n) { if (n.ref) { dropTask(n.ref.id); S.projects = S.projects.filter((p) => p.id !== n.ref.id || top().some((t) => t.project_id === p.id)); } }
function pickArea(n) {
  if (!areas().length) return convertNote(n, 'project');
  const el = pop(`<h3>Projekt in welchem Bereich?</h3><div class="pop-task">${esc(n.text)}</div>${areas().map((a) => `<button class="pop-item" data-a="${a.id}">${li('areaShut')}${esc(a.name)}</button>`).join('')}<button class="pop-item" data-a="">${ic('x', 'color:var(--muted)')}Ohne Bereich</button>`);
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) { closePop(); convertNote(n, 'project', b.dataset.a || null); } });
}
const TODO = '<svg class="i" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="m8.5 12.2 2.5 2.5 4.7-5.2"/></svg>';
const HALF = '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>';
/** The menu at a bullet point. */
function noteMenu(n, btn) {
  const ref = n.ref && noteRef(n), item = (k, icon, label, sub = '', cls = '') => `<button data-nact="${k}" role="menuitem"${cls && ` class="${cls}"`}>${icon.startsWith('<') ? icon : ic(icon)}${label}${sub && `<small>${esc(sub)}</small>`}</button>`;
  const first = openNote(n) ? item('task', TODO, 'Zu To-do machen') + item('project', HALF, 'Zu Projekt machen')
    : ref?.href ? item('goto', 'move', ref.task ? 'To-do öffnen' : ref.done ? 'Im Logbuch ansehen' : 'Projekt öffnen') + (ref.task ? item('date', 'cal', 'Datum', ref.task.due_date ? relShort(ref.task.due_date) : 'keins') : item('open', 'repeat', 'Wieder öffnen')) : item('open', 'repeat', 'Wieder öffnen');
  const wrap = html(`<div class="scrim nmenu"><div class="men" role="menu">${first}${item('label', 'tag', 'Label', (n.labels || []).join(', '))}${openNote(n) ? item('done', 'check', 'Erledigt', '', 'gap') + item('drop', 'x', 'Verwerfen') : ''}${item('del', 'trash', n.ref ? 'Notiz löschen' : 'Löschen', '', 'gap red')}</div></div>`), men = wrap.firstElementChild;
  closePop(true);
  document.body.append(wrap);
  btn.closest('.nt')?.classList.add('hot');
  const b = btn.getBoundingClientRect(), row = btn.closest('.nt')?.getBoundingClientRect() || b, h = men.offsetHeight, below = Math.max(b.bottom, row.bottom) + 6, room = window.innerHeight - 12;
  men.style.left = Math.max(10, Math.min(b.left - 6, window.innerWidth - men.offsetWidth - 10)) + 'px';
  men.style.top = (below + h <= room ? below : row.top - 6 - h >= 12 ? row.top - 6 - h : Math.max(12, room - h)) + 'px';
  haptic('select');
  wrap.addEventListener('click', (e) => { const k = e.target.closest('[data-nact]')?.dataset.nact; if (!k && men.contains(e.target)) return; closePop(true); if (k) noteAct(noteById(n.id) || n, k); });
}
function noteAct(n, k) {
  const t = n.ref && byId(n.ref.id);
  if (k === 'task') return convertNote(n, 'task');
  if (k === 'project') return pickArea(n);
  if (k === 'label') return pickLabels(n);
  if (k === 'goto') return go(noteRef(n).href);
  if (k === 'today' || k === 'tomorrow') { haptic(); NT.made = null; drawNotes(); return void saveTask(t.id, { when: k === 'today' ? 'today' : addDays(S.today, 1) }); }
  if (k === 'date') return openWhen(t);
  if (k === 'del') { haptic(); return deleteNote(n); }
  haptic();
  if (k === 'back') { dropMade(n); setNote(n.id, { status: 'open' }); queueNote({ op: 'noteBack', id: n.id }); NT.made = null; drawNotes(); return renderSide(); }
  changeNote(n.id, { status: { done: 'done', drop: 'dropped' }[k] || 'open' });
  return drawNotes();
}
/** The page of a line. An empty one is there to write on: the keyboard only comes up during the tap. */
function openNotePage(id) {
  const n = noteById(id), from = { name: 'today' === S.route.name ? 'Heute' : S.route.name === 'notelog' ? 'Logbuch' : 'Notizen', hash: location.hash };
  if (!S.route.arg?.startsWith('p/')) NT.from = from;
  history.pushState(null, '', '#/notes/p/' + id);
  route();
  if (n && !under(n).length) $('[data-nnew]')?.focus({ preventScroll: true });
}
/** The place in the text that was tapped. */
function tapped(e) { const r = document.caretRangeFromPoint?.(e.clientX, e.clientY); return r?.startContainer.nodeType === 3 && r.startContainer.parentElement.matches('.tx') ? r.startOffset : null; }
/** Clicks on anything of a note. True if it was one. */
function noteClick(el, e) {
  const nav = el.closest('.nav-item[href="#/notes"]');
  if (nav) { // from the menu to write: draw at once, the keyboard only comes up during the tap
    if (location.hash !== '#/notes') history.pushState(null, '', '#/notes');
    route();
    $('[data-nnew]')?.focus();
    return true;
  }
  const turn = el.closest('[data-nday]');
  if (turn) { turnDay(turn); return true; }
  const more = el.closest('[data-nmore]');
  if (more) { busy(more, moreNotes).then(() => render()); return true; }
  const lab = el.closest('[data-nlabel], [data-nlabedit]');
  if (lab) { closeNoteRow(); if (lab.dataset.nlabel) go('#/notes/label/' + encodeURIComponent(lab.dataset.nlabel)); else editLabel(lab.dataset.nlabedit); return true; }
  const sub = el.closest('[data-npage]'), row = el.closest('[data-note]'), act = el.closest('[data-nact]'), n = noteById(row?.dataset.note || sub?.dataset.npage);
  if (el.closest('[data-nup]')) { const p = $('[data-npage]'); closeNoteRow(); go(noteUp(noteById(p.dataset.npage)).hash); return true; }
  if (NT.made && !act) { NT.made = null; drawNotes(); }
  if (n && act) { noteAct(n, act.dataset.nact); return true; }
  if (sub && el.closest('[data-nmenu]')) { closeNoteRow(); if (noteById(n.id)) noteMenu(n, el.closest('[data-nmenu]')); return true; }
  if (row && n) {
    if (el.closest('a.lk[href]')) return false;
    if (el.closest('.go')) { closeNoteRow(); openNotePage(n.id); return true; }
    if (el.closest('textarea')) return true;
    if (el.closest('.mk') || !openNote(n)) { closeNoteRow(); const b = $(`[data-note="${n.id}"] .mk`); if (b) noteMenu(noteById(n.id), b); return true; }
    if (NT.open !== n.id) openNoteRow(n.id, tapped(e)); else $(`[data-ntext="${n.id}"]`)?.focus();
    return true;
  }
  if (el.closest('[data-ntitle]')) return true;
  const field = el.closest('.sheet, .nin')?.parentElement.querySelector('[data-nnew]');
  if (field && !el.closest('a, button')) { closeNoteRow(); field.focus(); return true; } // anywhere on the empty sheet
  closeNoteRow();
  return false;
}
function noteKey(e) {
  const t = e.target, isNew = t.dataset.nnew !== undefined, title = !!t.dataset.ntitle;
  if (!isNew && !title && !t.dataset.ntext) return false;
  if (e.key === 'Escape') { e.stopPropagation(); t.blur(); closeNoteRow(); return true; }
  if (e.key === 'Backspace' && !t.value && !title && !e.repeat) { e.preventDefault(); lineAbove(t); return true; }
  if (e.key !== 'Enter' || e.isComposing) return true;
  e.preventDefault();
  if (title) { closeNoteRow(); $('[data-nnew]').focus(); } else if (!isNew) splitNote(t); else if (t.value.trim()) commitNew(t); else t.blur();
  return true;
}
function noteInput(t) {
  autosize(t);
  if (t.dataset.ntext || t.dataset.ntitle) return typeNote(t);
  if (t.value.includes('\n')) { // pasted lines, or a keyboard that only sends the line break
    const cut = t.value.lastIndexOf('\n'), rest = t.value.slice(cut + 1);
    commitNew(t, t.value.slice(0, cut));
    t.value = rest;
    autosize(t);
  }
  return store.set('noteDraft', { ...placeOf(t), text: t.value });
}
function noteFocus(t) { if (t.dataset.ntitle && NT.open !== t.dataset.ntitle) { closeNoteRow(); Object.assign(NT, { open: t.dataset.ntitle, title: true }); } }
/** The cursor has left a line. What is in the field becomes a line, after the tap that took the cursor away has done its work. */
function noteLeft(t) {
  if (document.activeElement === t) return; // only the window lost the focus
  const { value: text, dataset: { ntext, ntitle } } = t, at = placeOf(t), id = ntext || ntitle;
  if (id) { flushNote(); setTimeout(() => { if (NT.open === id && !noteTyping()) closeNoteRow(); }, 200); }
  else if (text.trim()) NT.commit = setTimeout(() => {
    const f = $('[data-nnew]'), same = f && samePlace(placeOf(f), at);
    if (same && document.activeElement === f) return;
    commitNew(same ? f : t, text, at);
    if (same && f.value === text) f.value = '';
  }, 200);
  if (NT.redraw) setTimeout(() => { if (!noteTyping()) { NT.redraw = false; render(); } }, 250);
}

// Logbuch, Statistik and the notes of all days share one menu entry; tabs switch between them
const lbTabs = (on) => `<div class="seg lb-tabs" role="tablist">${[['logbook', 'Erledigt'], ['stats', 'Statistik'], ['notelog', 'Notizen']].map(([k, l]) => `<button role="tab" class="${on === k ? 'on' : ''}" aria-selected="${on === k}" data-nav="#/${k}">${l}</button>`).join('')}</div>`;

let logCache = null;
async function viewLogbook() {
  const draw = () => {
    if (S.route.name !== 'logbook') return;
    let html = header(li('logbook'), 'Logbuch') + lbTabs('logbook');
    if (!logCache) { page(html + '<div class="empty">Lädt …</div>'); return; }
    const groups = new Map();
    for (const t of logCache) {
      const d = localDateOf(t.completed_at);
      if (!groups.has(d)) groups.set(d, []);
      groups.get(d).push(t);
    }
    const cards = [];
    for (const [d, ts] of groups) cards.push(`<div class="sec crd"><div class="dh">${dayLeaf(d)}<div><b>${dayName(d)}</b><small>${d >= addDays(S.today, -1) ? '' : `${dayMonth(d)} · `}${ts.length} erledigt</small></div></div>${ts.map((t) => `<div class="pl lg"><span class="pl-t">${timeOf(t.completed_at)}</span>${rowHtml(t, { done: true })}</div>`).join('')}</div>`);
    html += zigzag(cards);
    if (!groups.size) html += emptyState('book', 'var(--green)', 'Noch nichts erledigt');
    page(html);
  };
  draw();
  try {
    const { tasks } = await api('/tasks/completed?limit=200');
    if (JSON.stringify(tasks) === JSON.stringify(logCache)) return;
    logCache = tasks;
    draw();
  } catch (e) { if (!logCache && S.route.name === 'logbook') page(header(li('logbook'), 'Logbuch') + lbTabs('logbook') + `<div class="empty">${esc(e.message)}</div>`); }
}

function viewProject(id) {
  const p = project(id);
  if (!p) return page(emptyState('layers', 'var(--muted)', 'Projekt nicht gefunden'));
  if (p.is_main) return viewArea(id);
  const all = top().filter(keepIn((t) => t.project_id === id && !t.someday));
  const list = tagFiltered(all);
  const someday = top().filter((t) => t.project_id === id && t.someday);
  const open = top().filter((t) => t.project_id === id).length;
  const done = S.doneIn[id] || 0;
  let html = header(nic(p, done, open + done), p.name, { sub: [p.parent_id && project(p.parent_id) ? esc(project(p.parent_id).name) : '', `${open} offen`, done ? `${done} erledigt` : ''].filter(Boolean).join(' · '), actions: `<button class="iconbtn" data-act="project-menu" data-id="${id}" aria-label="Projekt-Menü">${ic('more')}</button>` });
  html += `<textarea class="proj-notes" data-proj-notes="${id}" rows="1" placeholder="Notizen">${esc(p.notes || '')}</textarea>`;
  html += tagBar(all);
  const noHead = list.filter((t) => !t.heading_id || !S.headings.some((h) => h.id === t.heading_id));
  html += plain(rows(bySort(noHead), { showProject: false }) + addRow({ project_id: id }));
  for (const h of headingsOf(id)) {
    const ts = bySort(list.filter((t) => t.heading_id === h.id));
    html += `<div class="sec crd"><div class="sec-h">${esc(h.title)}<span class="meta">${ts.length || ''}</span><button class="iconbtn hx" data-act="heading-menu" data-id="${h.id}" aria-label="Überschrift-Menü">${ic('more')}</button></div>${rows(ts, { showProject: false })}${addRow({ project_id: id, heading_id: h.id }, '')}</div>`;
  }
  if (someday.length) html += `<div class="sec crd"><div class="sec-h">${li('areaShut')}Irgendwann</div>${rows(bySort(someday), { showProject: false })}</div>`;
  html += `<div class="c-acts"><button class="c-act" data-act="add-heading" data-id="${id}">${art('clip', S.today)}Überschrift</button><button class="c-act" data-act="show-done" data-id="${id}">${li('logbook')}Erledigte</button></div><div id="proj-done"></div>`;
  page(html);
}

function viewArea(id) {
  const a = project(id);
  if (!a) return page(emptyState('cube', 'var(--muted)', 'Bereich nicht gefunden'));
  const loose = tagFiltered(top().filter(keepIn((t) => t.project_id === id && !t.someday)));
  let html = header(li('areaOpen'), a.name, { actions: `<button class="iconbtn" data-act="project-menu" data-id="${id}" aria-label="Bereich-Menü">${ic('more')}</button>` });
  const ps = projectsIn(id);
  if (ps.length) html += `<div class="pjs">${ps.map((p) => { const n = top().filter((t) => t.project_id === p.id).length, d = S.doneIn[p.id] || 0; return `<a class="ct" href="#/project/${p.id}">${nic(p, d, n + d)}<span><b>${esc(p.name)}</b><small>${n ? `${n} offen` : 'nichts offen'}</small></span></a>`; }).join('')}</div>`;
  html += `<div class="sec crd"><div class="sec-h">${art('clip', S.today)}Aufgaben<span class="meta">${loose.length || ''}</span></div>${rows(bySort(loose), { showProject: false })}${addRow({ project_id: id })}</div>`;
  html += `<div class="c-acts"><button class="c-act" data-act="new-project-in" data-id="${id}">${li('areaOpen')}Neues Projekt</button></div>`;
  page(html);
}

function viewTag(name) {
  const list = sortTasks(top().filter(keepIn((t) => t.labels.includes(name) && !t.someday)));
  page(header(art('tag', S.today), name, { sub: countText(list.length, 'Aufgabe', 'Aufgaben') }) + (list.length ? '' : emptyState('tag', 'var(--muted)', 'Keine Aufgaben mit diesem Tag')) + plain(rows(list) + addRow({ labels: [name] })));
}

function matchFilter(t, q) {
  if (q.projects?.length) {
    const ids = new Set(q.projects.flatMap((pid) => [pid, ...S.projects.filter((p) => p.parent_id === pid).map((p) => p.id)]));
    if (!ids.has(t.project_id)) return false;
  }
  if (q.labels?.length && !q.labels.some((l) => t.labels.includes(l))) return false;
  if (q.priorities?.length && !q.priorities.includes(t.priority)) return false;
  const w = q.when || 'any';
  if (w === 'someday' ? !t.someday : t.someday) return false;
  if (w === 'overdue' && !(t.due_date && t.due_date < S.today)) return false;
  if (w === 'today' && !isToday(t)) return false;
  if (w === '7days' && !(t.due_date && t.due_date <= addDays(S.today, 7))) return false;
  if (w === 'nodate' && t.due_date) return false;
  if (q.search && !(t.title + ' ' + t.notes).toLowerCase().includes(q.search.toLowerCase())) return false;
  return true;
}
function viewFilter(id) {
  const f = S.filters.find((x) => x.id === id);
  if (!f) return page(emptyState('funnel', 'var(--muted)', 'Filter nicht gefunden'));
  const list = sortTasks(top().filter(keepIn((t) => matchFilter(t, f.query))));
  page(header(ic('funnel', `color:${esc(f.color)}`), f.name, { actions: `<button class="iconbtn" data-act="edit-filter" data-id="${id}" aria-label="Filter bearbeiten">${ic('more')}</button>`, sub: `${list.length} Aufgabe${list.length === 1 ? '' : 'n'}` }) + (list.length ? plain(rows(list)) : emptyState('funnel', f.color, 'Keine passenden Aufgaben')));
}

// ---------------------------------------------------------------- task row & card
function whenLabel(t) {
  if (t.someday) return { cls: 'someday', icon: 'box', text: 'Irgendwann' };
  if (!t.due_date) return null;
  if (isEvening(t)) return { cls: 'evening', icon: 'moon', text: 'Heute Abend' };
  if (t.due_date === S.today) return { cls: '', icon: 'today', text: 'Heute' };
  return { cls: 'date', icon: 'cal', text: relShort(t.due_date) };
}
function rowHtml(t, opts = {}) {
  // one quiet line below the title: deadline, date/time, duration, project, … then small icons, then tags
  const meta = [];
  const m = (html, cls = '') => meta.push(`<span class="m${cls ? ' ' + cls : ''}">${html}</span>`);
  if (opts.week) return weekRow(t, opts);
  const p = project(t.project_id);
  const tight = opts.grid && isMobile(); // half a line wide: the rest is in the details
  if (opts.grid) m(gridTime(t), opts.grid);
  if (S.focus && S.focus.task_id === t.id) m(`${ic('timer')}Fokus`, 'fmark');
  if (!opts.mission && !opts.done && isMission(t)) m(`${art('mission', S.today)}Daily Mission`, 'mis');
  if (t.deadline && !opts.done) { const d = deadlineText(t.deadline); m(`${ic('target')}${d.t}`, `dl ${d.cls}`); }
  if (!opts.inDay && !opts.inToday && !opts.done && t.due_date) m(`${relShort(t.due_date)}${t.due_time ? ' ' + timeText(t) : ''}`, t.due_date < S.today ? 'overdue' : '');
  else if (opts.inToday && t.due_date && t.due_date < S.today) m(relShort(t.due_date), 'overdue');
  if ((opts.inToday || opts.inDay) && t.due_time && !opts.grid && (!opts.plan || endTime(t))) m(timeText(t)); // in the plan the start is also on the left
  if (t.duration_min && (opts.done || !endTime(t))) m(fmtDuration(t.duration_min));
  if (opts.showProject !== false && !tight && p && p.id !== 'inbox' && !opts.done) m(`<span title="${esc(projectPath(p.id))}">${esc(p.name)}</span>`);
  const cl = checklistOf(t.id);
  if (cl.length) m(`${ic('list')}${cl.filter((c) => c.completed_at).length}/${cl.length}`);
  if (t.place_id && !tight) m(`${ic('pin')}${esc(S.places.find((x) => x.id === t.place_id)?.name || '')}`);
  const small = [t.recurrence && `<span title="${esc(recurrenceLabel(t.recurrence))}">${ic('repeat')}</span>`, t.notes && ic('note'), t.reminders?.length && ic('bell')].filter(Boolean);
  if (small.length) meta.push(`<span class="mi">${small.join('')}</span>`);
  if (!tight) for (const l of t.labels) m(esc(l), 'tag');
  const star = opts.star && isToday(t) ? `<span class="star">${ic('today', 'width:14px;height:14px;vertical-align:-2px')}</span>` : '';
  const moon = !opts.inToday && isEvening(t) ? `<span class="moon">${ic('moon', 'width:12px;height:12px;vertical-align:-1px')}</span>` : '';
  const tk = ticking.has(t.id);
  return `<div class="task${t._pending ? ' pending' : ''}${S.expanded === t.id ? ' open' : ''}${tk ? ' ticking' : ''}" data-open="${t.id}">
    ${opts.done ? '' : movedHtml(t)}<button class="cb p${t.priority}${opts.done || tk ? ' checked' : ''}${tickAnim === t.id ? ' tick-in' : ''}" data-cb="${t.id}" aria-label="${opts.done ? 'Wiederherstellen' : 'Erledigen'}"${t.priority < 4 ? ` title="Priorität: ${PRIO[t.priority]}"` : ''}><svg class="i" viewBox="0 0 24 24">${P.check}</svg></button>
    <div class="tbody"><div class="tt">${star}${moon}${esc(t.title)}</div>${meta.length ? `<div class="tmeta">${meta.join('')}</div>` : ''}</div>
  </div>`;
}

/** Short row in the week cards: a mission has the rocket, below only its time and deadline. */
function weekRow(t, { week, mission }) {
  const late = mission && week < S.today, dl = t.deadline === week ? 'Deadline' : t.deadline && t.deadline < week ? 'Deadline vorbei' : '';
  const meta = [late && '<span class="m overdue">nicht geschafft</span>', dl && `<span class="m dl">${ic('target')}${dl}</span>`, t.due_time && t.due_date === week && `<span class="m">${timeText(t)}</span>`].filter(Boolean).join('');
  const tk = ticking.has(t.id);
  return `<div class="task${mission ? ' mis' : ''}${S.expanded === t.id ? ' open' : ''}${tk ? ' ticking' : ''}" data-open="${t.id}"><button class="cb p${t.priority}${tk ? ' checked' : ''}${tickAnim === t.id ? ' tick-in' : ''}" data-cb="${t.id}" aria-label="Erledigen"><svg class="i" viewBox="0 0 24 24">${P.check}</svg></button><div class="tbody"><div class="tt">${esc(t.title)}</div>${meta ? `<div class="tmeta">${meta}</div>` : ''}</div>${mission ? art('mission', S.today) : ''}</div>`;
}

/** In front of the checkbox of a one-off task: moved 5–9 times = arrow, from 10 times on = neon exclamation mark. */
const movedHtml = (t) => ['', `<span class="mv" title="${t.postponed}× verschoben"><svg class="i" viewBox="0 0 24 24"><path d="M3.5 18a8.5 8.5 0 0 1 15.6-4.6"/><path d="M20.5 6.5v7.8h-7.8"/></svg></span>`, `<span class="mv max" title="${t.postponed}× verschoben">!</span>`][movedMark(t)];
// via RULES: right after an update an old cached rules.js without these must not stop the app from starting
const endTime = (t) => RULES.endTime?.(t) || null;
/** „17:00–17:15 Uhr“ (never broken over two lines), without a duration „17:00“. */
const timeText = (t) => (endTime(t) ? `${t.due_time}\u2060–\u2060${endTime(t)}\u00a0Uhr` : t.due_time || '');
const PRIO = ['', 'Hoch', 'Mittel', 'Niedrig', 'Keine'];
const PRIO_COLOR = ['', 'var(--red)', '#f59f00', 'var(--blue)', '#8e8e93'];
const flagArt = (n) => art('flag', S.today).replace('<svg', `<svg style="--fc:${PRIO_COLOR[n]}"`);
const listArt = (t) => art(!t.project_id || t.project_id === 'inbox' ? 'inbox' : 'areaShut', S.today);
const whenArt = (t) => (t.someday ? art('areaShut', S.today) : isEvening(t) ? art('moon', S.today) : leaf(t.due_date || S.today));
/** The open task: a tile for everything that is set, dashed buttons for what can be added, then „Alle Details“. */
function cardHtml(t) {
  const w = whenLabel(t), cl = checklistOf(t.id), a = (n) => art(n, S.today);
  const tile = (icon, label, value, pop, cls = '') => `<button class="ct${cls}" data-pop="${pop}">${icon}<span><small>${label}</small><b>${value}</b></span></button>`;
  const p = project(t.project_id), h = S.headings.find((x) => x.id === t.heading_id), tiles = [];
  if (w) tiles.push(tile(whenArt(t), 'Wann', `${w.text}${t.due_time ? ' · ' + timeText(t) : ''}${t.usual_time ? ` <small class="us">sonst ${t.usual_time === '-' ? 'ohne Uhrzeit' : t.usual_time}</small>` : ''}`, 'when', t.due_date && t.due_date < S.today ? ' red' : ''));
  if (isMission(t)) tiles.push(tile(a('mission'), 'Daily Mission', relShort(t.mission), 'more', ' mis'));
  if (t.recurrence) tiles.push(tile(a('repeat'), 'Wiederholt', esc(recurrenceLabel(t.recurrence)), 'when', ' cap'));
  if (t.deadline) tiles.push(tile(a('target'), 'Deadline', relShort(t.deadline), 'deadline', t.deadline <= S.today ? ' red' : ''));
  if (t.priority < 4) tiles.push(tile(flagArt(t.priority), 'Priorität', PRIO[t.priority], 'more'));
  if (t.duration_min) tiles.push(tile(a('hourglass'), 'Dauer', fmtDuration(t.duration_min), 'more'));
  if (t.labels.length) tiles.push(tile(a('tag'), t.labels.length > 1 ? 'Tags' : 'Tag', esc(t.labels.join(', ')), 'tags'));
  if (t.reminders?.length) tiles.push(tile(a('bell'), 'Erinnerung', t.reminders.length > 1 ? `${t.reminders.length} Stück` : esc(remLabel(t.reminders[0])), 'more'));
  if (t.place_id) tiles.push(tile(a('place'), 'Ort', esc(S.places.find((x) => x.id === t.place_id)?.name || ''), 'more'));
  tiles.push(tile(listArt(t), 'Liste', `${esc(p ? p.name : 'Inbox')}${h ? ' › ' + esc(h.title) : ''}`, 'move'));
  return `<div class="card" data-card="${t.id}">
    <div class="c-top">${movedHtml(t)}<button class="cb p${t.priority}${ticking.has(t.id) ? ' checked' : ''}${tickAnim === t.id ? ' tick-in' : ''}" data-cb="${t.id}" aria-label="Erledigen"><svg class="i" viewBox="0 0 24 24">${P.check}</svg></button><textarea class="c-title" rows="1" data-edit="title" placeholder="Neue Aufgabe">${esc(t.title)}</textarea><button class="c-done" data-collapse>Fertig</button></div>
    <textarea class="c-notes" rows="1" data-edit="notes" placeholder="Notizen">${esc(t.notes)}</textarea>
    ${cl.length ? `<div class="checklist">${cl.map((c) => `<div class="cl-item${c.completed_at ? ' done' : ''}"><button class="cb${c.completed_at ? ' checked' : ''}" data-clcb="${c.id}"><svg class="i" viewBox="0 0 24 24">${P.check}</svg></button><input value="${esc(c.title)}" data-clinput="${c.id}"><button class="iconbtn x" data-cldel="${c.id}" aria-label="Entfernen">${ic('x', 'width:14px;height:14px')}</button></div>`).join('')}<div class="cl-item"><span style="width:15px"></span><input placeholder="+ Punkt hinzufügen" data-clnew="${t.id}"></div></div>` : ''}
    <div class="cts">${tiles.join('')}</div>
    <div class="c-acts">${cardActions(t, w, cl)}</div>
    <button class="c-all" data-pop="more">Alle Details${ic('right')}</button>
  </div>`;
}
// ---------------------------------------------------------------- task details: fields, order (setting detail_order)
const DETAILS = {
  prio: ['flag', 'Priorität'], mission: ['mission', 'Daily Mission'], lock: ['lockpin', 'Sperrbildschirm'], when: ['when', 'Wann'], deadline: ['target', 'Deadline'], reminders: ['bell', 'Erinnerung'],
  duration: ['hourglass', 'Dauer'], tags: ['tag', 'Tags'], checklist: ['clip', 'Checkliste'], place: ['place', 'Ort'],
  list: ['areaShut', 'Liste'], focus: ['focus', 'Fokus'], history: ['clock', 'Historie'],
};
/** Icon of a field; with a task it shows the date, the priority colour and the kind of list. */
const detailArt = (k, t) => (k === 'when' ? (t ? whenArt(t) : leaf(S.today)) : k === 'prio' && t ? flagArt(t.priority) : k === 'list' && t ? listArt(t) : art(DETAILS[k][0], S.today));
function detailOrder() {
  const saved = String(S.settings.detail_order || '').split(',').filter((k) => DETAILS[k]);
  if (saved.length && !saved.includes('mission')) saved.splice(saved.indexOf('prio') + 1, 0, 'mission'); // an order saved before it existed
  return [...new Set([...saved, ...Object.keys(DETAILS)])];
}
/** Quick buttons under an open task – only for things not shown as a chip yet. */
function cardActions(t, w, cl) {
  const act = {
    when: !w && `<button class="c-act" data-pop="when">${leaf(S.today)}Wann</button>`,
    deadline: !t.deadline && `<button class="c-act" data-pop="deadline">${art('target', S.today)}Deadline</button>`,
    tags: !t.labels.length && `<button class="c-act" data-pop="tags">${art('tag', S.today)}Tags</button>`,
    checklist: !cl.length && `<button class="c-act" data-act="add-checklist">${art('clip', S.today)}Checkliste</button>`,
    focus: `<button class="c-act" data-act="focus-task" data-id="${t.id}">${art('focus', S.today)}Fokus</button>`,
  };
  return detailOrder().map((k) => act[k]).filter(Boolean).join('');
}
/** Which task a picker belongs to – shown under every picker title. */
const popHead = (title, t) => `<h3>${title}</h3>${t?.title !== undefined ? `<div class="pop-task">${esc(t.title || 'Neue Aufgabe')}</div>` : ''}`;
function autosize(el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; }
function autosizeAll() { $$('.card textarea, .proj-notes, .nt textarea, .nin textarea, .nh textarea').forEach(autosize); }

function expand(id) {
  if (S.expanded === id) return;
  collapse(false);
  S.expanded = id;
  S.keep = id;
  S.keepSnap = byId(id) ? structuredClone(byId(id)) : null;
  render();
  const card = $(`[data-card="${id}"]`);
  if (card && !isMobile()) {
    card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (!isMobile()) { const t = $('.c-title', card); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  }
}
/** Phones: the open task is a sheet from the bottom – close by swiping down, „Fertig“ or tapping beside it. */
function syncTaskSheet() {
  const t = S.expanded && isMobile() ? byId(S.expanded) : null;
  let wrap = $('#tsheet');
  if (!t) {
    if (wrap) { wrap.id = ''; wrap.classList.add('closing'); setTimeout(() => wrap.remove(), 190); }
    document.body.classList.remove('sheet-open');
    return;
  }
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'tsheet';
    wrap.innerHTML = '<div class="tsheet-bg" data-collapse></div><div class="tsheet"><div class="tsheet-h"><span class="grab"></span><button class="tsheet-done" data-collapse>Fertig</button></div><div class="tsheet-body"></div></div>';
    document.body.appendChild(wrap);
    sheetSwipe($('.tsheet', wrap), () => collapse());
  }
  const sheet = $('.tsheet', wrap), y = sheet.scrollTop;
  $('.tsheet-body', wrap).innerHTML = cardHtml(t);
  $$('textarea', sheet).forEach(autosize);
  sheet.scrollTop = y;
  document.body.classList.add('sheet-open');
}
function collapse(rerender = true) {
  if (!S.expanded) return;
  flushEdits();
  const id = S.expanded;
  S.expanded = null;
  if (!rerender) { S.keep = null; return; }
  render();
  if (KEPT.has(id)) leaveView(id); else S.keep = null;
}

// ---------------------------------------------------------------- feedback: moved tasks leave on close, ticked tasks stay a moment
const KEPT = new Set(); // ids shown only because they are (or were just) open – filled while rendering
/** List filter that keeps the open task in place even after it was moved somewhere else. */
const keepIn = (pred) => (t) => pred(t) || (t.id === S.keep && !!KEPT.add(t.id));
/** Smoothly folds a row away (height to 0). */
function leaveAnim(el) {
  const box = el.closest('.pl, .dg-t') || el;
  box.style.height = box.offsetHeight + 'px';
  box.style.overflow = 'hidden';
  void box.offsetHeight;
  box.style.transition = 'height .26s ease, opacity .2s ease, padding .26s ease, margin .26s ease';
  Object.assign(box.style, { height: '0px', opacity: '0', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px' });
}
function movedText(t, was) {
  if (t.project_id !== was.project_id || t.heading_id !== was.heading_id) return `Verschoben nach ${t.project_id === 'inbox' ? 'Inbox' : projectPath(t.project_id) || 'Liste'}`;
  if (t.due_date !== was.due_date || t.evening !== was.evening) {
    if (!t.due_date) return 'Nach Jederzeit verschoben';
    if (t.due_date === S.today) return t.evening ? 'Auf heute Abend verschoben' : 'Auf heute verschoben';
    return `Verschoben auf ${relShort(t.due_date)}`;
  }
  return 'Aus der Liste genommen';
}
function undoPatch(t, was) {
  const p = {};
  if (t.due_date !== was.due_date || t.evening !== was.evening || t.due_time !== was.due_time) Object.assign(p, { due_date: was.due_date, due_time: was.due_time, evening: was.evening, recurrence: was.recurrence });
  if (t.project_id !== was.project_id || t.heading_id !== was.heading_id) Object.assign(p, { project_id: was.project_id, heading_id: was.heading_id });
  if (JSON.stringify(t.labels) !== JSON.stringify(was.labels)) p.labels = was.labels;
  if (p.due_date !== undefined && !t.mission && isMission(was)) p.mission = true;
  return p;
}
/** The open task no longer belongs here: fold it away after closing and say where it went. */
function leaveView(id) {
  const t = byId(id), was = S.keepSnap;
  const els = $$(`#page [data-open="${id}"]`);
  els.forEach(leaveAnim);
  setTimeout(() => { if (S.keep === id) { S.keep = null; render(); } }, els.length ? 280 : 0);
  if (t && was) {
    const patch = undoPatch(t, was);
    toast(movedText(t, was), Object.keys(patch).length ? 'Rückgängig' : '', () => saveTask(id, patch));
  }
}

const TICK_MS = 1400;
const ticking = new Map(); // id -> timer: box is ticked, the task leaves when the timer runs out
let tickAnim = null; // the box that was just ticked pops once (not again on later re-renders)
/** Checkbox tap: fill the box, keep the row a moment (tap again = undo), then fold it away and complete. */
function tick(id) {
  haptic('medium');
  if (ticking.has(id)) { clearTimeout(ticking.get(id)); ticking.delete(id); render(); return; }
  if (!byId(id)) return;
  ticking.set(id, setTimeout(() => commitTick(id), TICK_MS));
  tickAnim = id;
  render();
  tickAnim = null;
  if (S.expanded === id) setTimeout(() => { if (S.expanded === id && ticking.has(id)) collapse(); }, 450);
}
function commitTick(id) {
  ticking.delete(id);
  if (S.keep === id) S.keep = null;
  const els = $$(`#page [data-open="${id}"], #page [data-card="${id}"]`);
  els.forEach(leaveAnim);
  setTimeout(() => complete(id), els.length ? 260 : 0);
}
function flushTicks() {
  for (const [id, timer] of ticking) { clearTimeout(timer); ticking.delete(id); complete(id); }
}

// ================================================================ mutations (optimistic)
function upsert(task) {
  const i = S.tasks.findIndex((t) => t.id === task.id);
  if (task.completed_at && !task.parent_id) { if (i >= 0) S.tasks.splice(i, 1); return; }
  if (i >= 0) S.tasks[i] = task; else S.tasks.push(task);
}
/** applies a patch locally the same way the server does */
function applyLocal(t, patch) {
  const { mission, ...p } = patch, was = isMission(t);
  if ('when' in p) {
    const w = p.when;
    delete p.when;
    if (w === 'today') Object.assign(p, { due_date: S.today, evening: false, someday: false });
    else if (w === 'evening') Object.assign(p, { due_date: S.today, evening: true, someday: false });
    else if (!w || w === 'anytime' || w === 'someday') Object.assign(p, { due_date: null, due_time: null, evening: false, someday: false, recurrence: null });
    else Object.assign(p, { due_date: w, evening: false, someday: false });
  }
  if (p.due_date === null) Object.assign(p, { due_time: null, recurrence: null, evening: false });
  if (p.only_today && t.recurrence && 'due_time' in p) { const usual = t.usual_time || t.due_time || '-'; p.usual_time = (p.due_time || '-') === usual ? null : usual; }
  else if (t.usual_time && 'due_time' in p && p.due_time !== t.due_time) p.usual_time = null;
  delete p.only_today;
  if (p.heading_id) { const h = S.headings.find((x) => x.id === p.heading_id); if (h) p.project_id = h.project_id; }
  if ('project_id' in p && !('heading_id' in p) && p.project_id !== t.project_id) p.heading_id = null;
  Object.assign(t, p);
  if (mission === false) t.mission = null;
  if (!(mission ?? was)) return;
  if (mission && !t.due_date && !t.deadline) t.due_date = S.today;
  const day = RULES.missionDay(t, S.today);
  if (mission && !RULES.missionOk(t, day)) t.priority = 1;
  t.mission = (t.due_date || t.deadline) && RULES.missionOk(t, day) ? day : null; // the server also counts
}
const lastSave = new Map(); // task id → number of its latest save
const sameTask = (a, b) => JSON.stringify({ ...a, updated_at: 0 }) === JSON.stringify({ ...b, updated_at: 0 });
/** Saves a change: shows it at once, then tells the server. Returns the task, or null if the server said no (it has been said then). */
async function saveTask(id, patch, { silent = false } = {}) {
  const cur = byId(id), prev = cur && structuredClone(cur), n = (lastSave.get(id) || 0) + 1;
  if (cur) { applyLocal(cur, patch); if (!silent) render(); }
  lastSave.set(id, n);
  const r = await send({ op: 'update', id, patch }, () => { if (prev && lastSave.get(id) === n) upsert(prev); });
  if (!r) return null;
  if (r === 'later') return cur;
  const { note, ...t } = r, news = !sameTask(byId(id), t);
  if (lastSave.get(id) === n) upsert(t); // a newer change is on its way: this answer does not know it yet
  if (news && !silent) render();
  if (note && !('mission' in patch)) toast(note); // it is no Daily Mission any more
  return t;
}
/** A task as the server would make it, for as long as it has not answered. */
function localTask(id, input) {
  const now = new Date().toISOString();
  return { id, project_id: input.project_id || 'inbox', heading_id: input.heading_id || null, parent_id: input.parent_id || null, title: input.title, notes: input.notes || '', priority: input.priority || 4, due_date: null, due_time: input.due_time || null, evening: !!input.evening, someday: false, deadline: input.deadline || null, duration_min: input.duration_min || null, recurrence: input.recurrence || null, labels: input.labels || [], reminders: input.reminders || [], place_id: input.place_id || null, place_event: input.place_event || null, sort: 1e9, completed_at: null, created_at: now, updated_at: now, _pending: true };
}
async function createTask(input) {
  const id = newId();
  if ((!input.parent_id || !waits(input.parent_id)) && !queue.some((q) => q.made === (input.project_id || ''))) {
    try {
      const { note, ...t } = await api('/tasks', { method: 'POST', body: { ...input, id } });
      upsert(t);
      return t;
    } catch (e) { if (!later(e)) throw e; }
  }
  delete input.mission; // needs the server
  const t = localTask(id, input);
  applyLocal(t, input.when ? { when: input.when } : { due_date: input.due_date || null });
  enqueue({ op: 'create', id, input, task: t });
  upsert(t);
  return t;
}
/** Takes a task and its checklist out of what is loaded. */
function dropTask(id) { S.tasks = S.tasks.filter((x) => x.id !== id && x.parent_id !== id); }
/** Deletes a task or a point of a checklist. */
function deleteTask(id, done) {
  const gone = S.tasks.filter((x) => x.id === id || x.parent_id === id);
  dropTask(id);
  render();
  return send({ op: 'delete', id }, () => S.tasks.push(...gone)).then((r) => { if (r) done?.(); });
}
/** Ticks a task in what is loaded, the same way the server does. Returns the way back. */
function completeLocal(t) {
  const { id, project_id, duration_min: min } = t, was = structuredClone(t), kids = structuredClone(checklistOf(id)), again = !!(t.recurrence && t.due_date);
  missionDone(t);
  if (again) {
    Object.assign(t, { due_date: RULES.nextOccurrence?.(t.recurrence, t.due_date, S.today) || addDays(S.today, 1), evening: false, mission: null, ...(t.usual_time ? { due_time: t.usual_time === '-' ? null : t.usual_time, usual_time: null } : {}) });
    for (const c of checklistOf(id)) c.completed_at = null;
  } else dropTask(id);
  const count = (n) => { S.doneToday = Math.max(0, S.doneToday + n); S.doneMin = Math.max(0, S.doneMin + n * (min || 0)); if (!again) S.doneIn = { ...S.doneIn, [project_id]: Math.max(0, (S.doneIn[project_id] || 0) + n) }; };
  count(1);
  return () => {
    dropTask(id);
    S.tasks.push(was, ...kids);
    S.missionsDone = S.missionsDone.filter((m) => m.id !== id || m.day !== was.mission);
    count(-1);
  };
}
async function complete(id) {
  const t = byId(id);
  if (!t) return;
  $$(`[data-open="${id}"], [data-card="${id}"]`).forEach((r) => r.classList.add('done-anim'));
  if (S.expanded === id) S.expanded = null;
  if (S.keep === id) S.keep = null;
  const { due_date: due, due_time, usual_time, reminders, mission } = t, again = !!(t.recurrence && due), op = { op: 'complete', id, ...(again && { due }) };
  const back = completeLocal(t), won = mission === S.today && !missionsOn(S.today).open.length;
  if (won) haptic('success');
  setTimeout(render, 200);
  let undone = false;
  toast((won ? '🚀 Mission accomplished' : 'Erledigt') + (again ? ` · nächstes Mal ${relShort(t.due_date)}` : ''), 'Rückgängig', async () => {
    undone = true;
    back(); render();
    const r = await sent;
    if (queue.includes(op)) { queue = queue.filter((q) => q !== op); saveQueue(); } // never left this device
    else if (r) try { upsert(await api(`/tasks/${id}/uncomplete`, { method: 'POST', body: again ? { due_date: due, reminders, ...(usual_time && { moved_time: due_time }) } : {} })); } catch (e) { oops(e); refresh(); }
  });
  const sent = send(op, () => { if (!undone) back(); });
  const r = await sent;
  if (r?.recurred && !undone && byId(id)) upsert(r.task);
}
async function uncompleteFromLog(id) {
  try {
    const t = await api(`/tasks/${id}/uncomplete`, { method: 'POST' });
    upsert(t);
    S.missionsDone = S.missionsDone.filter((m) => m.id !== id);
    logCache = logCache?.filter((x) => x.id !== id) || null;
    haptic(); toast('Wiederhergestellt');
    render(); refresh(); // the counts
  } catch (e) { oops(e); }
}

// text edits in the open card (debounced)
let editTimer = null;
let pendingEdits = {};
function queueEdit(id, field, value) {
  pendingEdits[id] = { ...(pendingEdits[id] || {}), [field]: value };
  const t = byId(id);
  if (t) t[field] = value;
  clearTimeout(editTimer);
  editTimer = setTimeout(flushEdits, 600);
}
function flushEdits() {
  clearTimeout(editTimer);
  const edits = pendingEdits;
  pendingEdits = {};
  for (const [id, patch] of Object.entries(edits)) {
    if ('title' in patch && !String(patch.title).trim()) delete patch.title;
    if (Object.keys(patch).length && byId(id)) saveTask(id, patch, { silent: true });
  }
}

// ================================================================ popovers
function pop(html, { wide = false } = {}) {
  closePop(true);
  const wrap = document.createElement('div');
  wrap.className = 'scrim';
  wrap.innerHTML = `<div class="pop${wide ? ' wide' : ''}">${html}</div>`;
  document.body.appendChild(wrap);
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) return closePop();
    const rest = e.target.closest('[data-hpause]'); // „Heute pausieren“ is in several sheets
    if (rest) habitPause(rest.dataset.hpause, rest);
  });
  sheetSwipe(wrap.firstElementChild);
  return wrap.firstElementChild;
}
/** Phones: pull the sheet down (from its top / when scrolled to the top) to close it. */
function sheetSwipe(el, onClose = () => closePop(true)) {
  let y0 = null, dy = 0, t0 = 0;
  el.addEventListener('touchstart', (e) => {
    if (!isMobile() || el.scrollTop > 0 || e.touches.length > 1 || e.target.closest('input, select, textarea, .ts-grip')) return;
    y0 = e.touches[0].clientY; t0 = Date.now(); dy = 0;
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0) { el.style.transform = ''; return; }
    if (el.scrollTop > 0) { y0 = null; el.style.transform = ''; return; }
    e.preventDefault();
    el.style.transition = 'none';
    el.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  const end = () => {
    if (y0 === null) return;
    const v = dy / Math.max(1, Date.now() - t0);
    y0 = null;
    el.style.transition = 'transform .2s ease';
    if (dy > 110 || (dy > 30 && v > 0.6)) { el.style.transform = 'translateY(105%)'; setTimeout(onClose, 190); }
    else el.style.transform = '';
  };
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', end);
}
function closePop(now) {
  const s = $('.scrim');
  if (!s) return;
  $('.nt.hot')?.classList.remove('hot');
  if (now === true || calm()) s.remove(); else { s.className = 'scrim-out'; setTimeout(() => s.remove(), 170); }
}

// parts of the sheets
const sheetHead = (title, ok) => `<div class="he-head"><button data-close>Abbrechen</button><b>${title}</b><button class="ok" data-ok>${ok}</button></div>`;
const sheetRow = (icon, label, body, stack = true) => `<div class="ts-row${stack ? ' stack' : ''}"><div class="ts-l">${icon === 'today' ? leaf(S.today) : art(icon, S.today)}${label}</div><div class="ts-c">${body}</div></div>`;
const sheetPair = (a, b, cls = '') => `<div class="sl-2${cls}">${[['Mo – Fr', a], ['Sa & So', b]].map(([l, x]) => `<label><small>${l}</small>${x}</label>`).join('')}</div>`;
const sheetSeg = (attr, items, on, { cls = '', lock = false } = {}) => `<div class="seg${cls}">${items.map(([k, l]) => `<button class="${k === on ? 'on' : ''}" data-${attr}="${k}" aria-pressed="${k === on}" ${lock && k !== on ? 'disabled' : ''}>${l}</button>`).join('')}</div>`;
const sheetTgl = (key, on, label) => `<button class="tgl${on ? ' on' : ''}" role="switch" aria-checked="${!!on}" aria-label="${label}" data-tog="${key}"></button>`;
const flip = (b, on) => { b.classList.toggle('on', on); b.setAttribute('aria-checked', on); haptic(); };
const range = (from, to, step) => Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);
const SLEEP_GOALS = range(300, 660, 15);

function monthCal(selected, onPick, start) {
  let cur = (start || selected || S.today).slice(0, 7);
  const host = document.createElement('div');
  host.className = 'mcal';
  const draw = () => {
    const [y, m] = cur.split('-').map(Number);
    const first = `${cur}-01`;
    const offset = isoWeekday(first) - 1;
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    let cells = WD.slice(1).map((d) => `<div class="wd">${d}</div>`).join('');
    for (let i = 0; i < offset; i++) cells += '<div></div>';
    for (let d = 1; d <= days; d++) {
      const ds = `${cur}-${pad2(d)}`;
      cells += `<button data-day="${ds}" class="${ds === S.today ? 'today' : ''}${ds === selected ? ' on' : ''}${ds < S.today ? ' past' : ''}">${d}</button>`;
    }
    host.innerHTML = `<div class="mcal-head"><button class="iconbtn" data-m="-1">${ic('left')}</button>${MON[m - 1]} ${y}<button class="iconbtn" data-m="1">${ic('right')}</button></div><div class="mcal-grid">${cells}</div>`;
  };
  host.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (b) { const [y, m] = cur.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + +b.dataset.m, 1)); cur = d.toISOString().slice(0, 7); draw(); return; }
    const day = e.target.closest('[data-day]');
    if (day) onPick(day.dataset.day);
  });
  draw();
  return host;
}

function openWhen(t) {
  const el = pop(`${popHead('Wann?', t)}
    <button class="pop-item${isToday(t) && !isEvening(t) ? ' on' : ''}" data-w="today">${ic('today')}Heute</button>
    <button class="pop-item${isEvening(t) ? ' on' : ''}" data-w="evening">${ic('moon', 'color:var(--moon)')}Heute Abend</button>
    <div id="wcal"></div>
    ${t.due_date || t.someday ? `<button class="pop-item" data-w="anytime">${ic('x', 'color:var(--muted)')}Datum entfernen</button>` : ''}
    ${t.due_date ? `<div class="pop-sep"></div>
    <div class="pop-row"><label>Uhrzeit</label><input type="time" class="field" id="w-time" value="${t.due_time || ''}"></div>
    <div class="pop-row"><label>Wiederholen</label><select class="field" id="w-rec">${[['', 'Nie'], ['day', 'Täglich'], ['workdays', 'Werktags'], ['week', 'Wöchentlich'], ['2week', 'Alle 2 Wochen'], ['month', 'Monatlich'], ['year', 'Jährlich']].map(([v, l]) => `<option value="${v}" ${recPreset(t.recurrence) === v ? 'selected' : ''}>${l}</option>`).join('')}${recPreset(t.recurrence) === 'custom' ? `<option value="custom" selected>${esc(recurrenceLabel(t.recurrence))}</option>` : ''}</select></div>
    <div class="pop-foot"><button class="btn blue" data-close>Fertig</button></div>` : ''}`);
  $('#wcal', el).appendChild(monthCal(t.due_date && t.due_date > S.today ? t.due_date : null, (d) => { closePop(); saveTask(t.id, { when: d }); }));
  el.addEventListener('click', (e) => {
    const w = e.target.closest('[data-w]');
    if (w) { closePop(); saveTask(t.id, { when: w.dataset.w }); }
    if (e.target.closest('[data-close]')) closePop();
  });
  $('#w-time', el)?.addEventListener('change', (e) => saveTask(t.id, { due_time: e.target.value || null }));
  $('#w-rec', el)?.addEventListener('change', (e) => {
    const d = isoWeekday(t.due_date);
    const map = { '': null, day: { freq: 'day' }, workdays: { freq: 'week', days: [1, 2, 3, 4, 5] }, week: { freq: 'week', days: [d] }, '2week': { freq: 'week', interval: 2, days: [d] }, month: { freq: 'month' }, year: { freq: 'year' } };
    if (e.target.value !== 'custom') saveTask(t.id, { recurrence: map[e.target.value] });
  });
}
function recPreset(r) {
  if (!r) return '';
  const n = r.interval || 1;
  if (r.freq === 'day' && n === 1) return 'day';
  if (r.freq === 'week' && n === 1 && (r.days || []).join() === '1,2,3,4,5') return 'workdays';
  if (r.freq === 'week' && (r.days || []).length <= 1) return n === 1 ? 'week' : n === 2 ? '2week' : 'custom';
  if (r.freq === 'month' && n === 1) return 'month';
  if (r.freq === 'year' && n === 1) return 'year';
  return 'custom';
}
function openDeadline(t) {
  const el = pop(`${popHead('Deadline', t)}<div id="dcal"></div>${t.deadline ? `<button class="pop-item" data-clear>${ic('x', 'color:var(--muted)')}Deadline entfernen</button>` : ''}`);
  $('#dcal', el).appendChild(monthCal(t.deadline, (d) => { closePop(); saveTask(t.id, { deadline: d }); }));
  $('[data-clear]', el)?.addEventListener('click', () => { closePop(); saveTask(t.id, { deadline: null }); });
}
function openTags(t) {
  const draw = () => {
    t = fresh(t);
    const all = [...new Set([...allLabels(), ...t.labels])].sort();
    return `${popHead('Tags', t)}${all.map((l) => `<button class="pop-item${t.labels.includes(l) ? ' on' : ''}" data-tg="${esc(l)}">${ic('tag', 'color:var(--muted)')}${esc(l)}${t.labels.includes(l) ? `<span class="sub">${ic('check', 'color:var(--blue)')}</span>` : ''}</button>`).join('')}
      <div class="pop-row"><input class="field" id="tg-new" placeholder="Neuer Tag (Enter)"></div><div class="pop-foot"><button class="btn blue" data-close>Fertig</button></div>`;
  };
  const el = pop(draw());
  const put = (labels) => { const p = saveTask(t.id, { labels }), show = () => { if (el.isConnected) el.innerHTML = draw(); }; show(); return p.then((ok) => { if (!ok) show(); }); };
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.id !== 'tg-new') return;
    const v = e.target.value.trim().replace(/^[@#]/, '');
    t = fresh(t);
    if (v && !t.labels.includes(v)) { put([...t.labels, v]); $('#tg-new', el).focus(); }
  });
  el.addEventListener('click', (e) => {
    const l = e.target.closest('[data-tg]')?.dataset.tg;
    if (l) { t = fresh(t); put(t.labels.includes(l) ? t.labels.filter((x) => x !== l) : [...t.labels, l]); }
    if (e.target.closest('[data-close]')) closePop();
  });
  if (!isMobile()) setTimeout(() => $('#tg-new', el)?.focus(), 30);
}
function openMove(t, onPick) {
  const opt = (pid, hid, label, icon, indent) => `<button class="pop-item${indent ? ' indent' : ''}${t && t.project_id === pid && (t.heading_id || null) === (hid || null) ? ' on' : ''}" data-mv="${pid}|${hid || ''}">${icon}${esc(label)}</button>`;
  let html = `${popHead('Verschieben nach', t)}${opt('inbox', null, 'Inbox', li('inbox'))}`;
  const projBlock = (p, indent) => opt(p.id, null, p.name, pie(p.color, 0, 1), indent) + headingsOf(p.id).map((h) => `<button class="pop-item indent" data-mv="${p.id}|${h.id}" style="padding-left:${indent ? 58 : 34}px">${ic('heading', 'color:var(--muted)')}${esc(h.title)}</button>`).join('');
  html += projectsIn(null).map((p) => projBlock(p)).join('');
  for (const a of areas()) html += `<div class="pop-sep"></div>${opt(a.id, null, a.name, li('areaOpen'))}${projectsIn(a.id).map((p) => projBlock(p, true)).join('')}`;
  const el = pop(html, { wide: true });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mv]');
    if (!b) return;
    const [pid, hid] = b.dataset.mv.split('|');
    closePop();
    if (onPick) onPick(pid, hid || null);
    else saveTask(t.id, { project_id: pid, heading_id: hid || null });
  });
}
const REM = [[0, 'Zur Uhrzeit'], [5, '5 Min. vorher'], [15, '15 Min. vorher'], [30, '30 Min. vorher'], [60, '1 Std. vorher'], [1440, '1 Tag vorher']];
const remLabel = (r) => (r.at ? `${relShort(r.at.slice(0, 10))} ${r.at.slice(11, 16)}` : REM.find((x) => x[0] === r.before)?.[1] || `${r.before} Min. vorher`);
const DUR = [30, 60];
const DUR_ALL = [5, 10, 15, 20, 25, 30, 40, 45, 50, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300, 360, 420, 480];
const localIso = (d) => `${dateOf(d)}T${clockText(d)}`;
/** Reminder presets: relative to the task time (if any) plus fixed times. */
function remPresets(t) {
  const out = [];
  if (t.due_time) for (const [m, l] of [[0, 'Zur Uhrzeit'], [15, '15 Min. vorher'], [60, '1 Std. vorher'], [1440, '1 Tag vorher']]) out.push({ r: { before: m }, l });
  const now = new Date();
  const inHour = new Date(now.getTime() + 60 * 60000); inHour.setMinutes(Math.ceil(inHour.getMinutes() / 5) * 5, 0, 0);
  out.push({ r: { at: localIso(inHour) }, l: 'In 1 Std.' });
  if (now.getHours() < 17) { const e = new Date(now); e.setHours(18, 0, 0, 0); out.push({ r: { at: localIso(e) }, l: 'Heute 18:00' }); }
  const m = new Date(now); m.setDate(m.getDate() + 1); m.setHours(9, 0, 0, 0); out.push({ r: { at: localIso(m) }, l: 'Morgen 9:00' });
  const has = (r) => t.reminders.some((x) => (r.at ? x.at === r.at : x.before === r.before && !x.at));
  return out.filter((p) => !has(p.r));
}
/** Drag rows (.ts-ord, handle .ts-grip) inside `el`; calls done(order) after each drop. */
function dragOrder(el, done) {
  el.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.ts-grip');
    if (!grip) return;
    e.preventDefault();
    const row = grip.closest('.ts-ord');
    const list = row.parentElement;
    row.classList.add('dragging');
    grip.setPointerCapture(e.pointerId);
    let raf = 0, lastY = e.clientY;
    const scroll = () => {
      const r = el.getBoundingClientRect();
      if (lastY < r.top + 70) el.scrollTop -= 8; else if (lastY > r.bottom - 70) el.scrollTop += 8;
      raf = requestAnimationFrame(scroll);
    };
    raf = requestAnimationFrame(scroll);
    const move = (ev) => {
      lastY = ev.clientY;
      const prev = row.previousElementSibling, next = row.nextElementSibling;
      // always move the neighbour, never the dragged row – moving it would drop the pointer capture
      if (prev && lastY < prev.getBoundingClientRect().top + prev.offsetHeight / 2) list.insertBefore(prev, row.nextSibling);
      else if (next && lastY > next.getBoundingClientRect().top + next.offsetHeight / 2) list.insertBefore(next, row);
    };
    const up = () => {
      cancelAnimationFrame(raf);
      row.classList.remove('dragging');
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      done([...list.querySelectorAll('.ts-ord')].map((r) => r.dataset.k));
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  });
}
/** Who created the task and when, and every time it was moved. */
async function openHistory(t) {
  const el = pop(`${popHead('Historie', t)}<div class="empty">Lädt …</div>`, { wide: true });
  el.classList.add('hist');
  let h;
  try { h = await api(`/tasks/${t.id}/history`); } catch (e) { if (el.isConnected) closePop(); return oops(e); }
  if (!el.isConnected) return;
  const WHO = { nic: 'Nic', claude: 'Claude', auto: 'Automatisch' }, by = (w) => (w ? `<span class="hi-who by-${w}">${WHO[w]}</span>` : '<span class="hi-who">unbekannt</span>');
  const stamp = (iso) => `${fmtDate(localDateOf(iso))}${localDateOf(iso).slice(0, 4) !== S.today.slice(0, 4) ? ' ' + localDateOf(iso).slice(0, 4) : ''}, ${timeOf(iso)}`;
  const item = (icon, title, iso, who) => `<div class="hi">${icon}<div><b>${title}</b><small>${stamp(iso)}</small></div>${who}</div>`;
  const list = h.events.map((e) => (e.kind === 'move' ? item(leaf(e.to), `${relShort(e.from)} → ${relShort(e.to)}`, e.at, by(e.who)) : e.kind === 'mission' ? item(art('mission', S.today), e.to ? `Daily Mission für ${misWhen(e.to)}` : 'Keine Daily Mission mehr', e.at, by(e.who)) : item(flagArt(+e.to), `Priorität auf ${PRIO[e.to]}`, e.at, by(e.who))));
  list.unshift(item(art('spark', S.today), 'Angelegt', h.created_at, by(h.created_by)));
  if (h.completed_at) list.push(item(art('habits', S.today), 'Erledigt', h.completed_at, ''));
  const n = h.postponed, next = n >= MOVED_P1 ? 'Ist dadurch automatisch auf Hoch' : n >= MOVED_P2 ? `Ab ${MOVED_P1}× automatisch Hoch` : `Ab ${MOVED_P2}× automatisch Mittel, ab ${MOVED_P1}× Hoch`;
  el.innerHTML = `${popHead('Historie', t)}
    ${h.recurring ? '<div class="hi-n"><span>Wiederkehrende Aufgabe, Verschiebungen werden nicht gezählt</span></div>' : `<div class="hi-n">${movedHtml({ postponed: n })}<b>${n}×</b><span>verschoben<small>${next}</small></span></div>`}
    <div class="hi-l">${list.reverse().join('')}</div>${h.created_by ? '' : '<div class="ts-hint">Wer angelegt hat, wird seit dem 24. Dez. 2026 gespeichert.</div>'}
    <div class="ts-foot"><button class="btn" data-hback>${ic('left')}Details</button><button class="btn blue" data-close>Fertig</button></div>`;
  el.addEventListener('click', (e) => { if (e.target.closest('[data-hback]')) openMore(fresh(t)); else if (e.target.closest('[data-close]')) closePop(); });
}
function openMore(t) {
  const ico = (k) => detailArt(k, t);
  const row = (k, body) => `<div class="ts-row${['prio', 'reminders', 'duration'].includes(k) ? ' stack' : ''}"><div class="ts-l">${ico(k)}${DETAILS[k][1]}</div><div class="ts-c">${body}</div></div>`;
  const sw = (k, on, note = '') => row(k, `<button class="ts-val sw" role="switch" aria-checked="${on}" aria-label="${DETAILS[k][1]}" data-sub="${k}"><span>${note}</span><i class="tgl${on ? ' on' : ''}"></i></button>`);
  const val = (k, text, empty) => `<button class="ts-val${text ? '' : ' empty'}" data-sub="${k}"><span>${text ? esc(text) : empty}</span>${ic('right', 'width:15px;height:15px')}</button>`;
  const fields = {
    prio: () => row('prio', `<div class="ts-seg">${[1, 2, 3, 4].map((n) => `<button class="${t.priority === n ? 'on' : ''}" aria-pressed="${t.priority === n}" data-prio="${n}">${flagArt(n)}${PRIO[n]}</button>`).join('')}</div>`),
    when: () => { const w = whenLabel(t); return row('when', val('when', w ? `${w.text}${t.due_time ? ' · ' + timeText(t) : ''}${t.recurrence ? ' · ' + recurrenceLabel(t.recurrence) : ''}` : '', 'Festlegen')); },
    deadline: () => row('deadline', val('deadline', t.deadline ? relShort(t.deadline) : '', 'Keine')),
    reminders: () => row('reminders', `<div class="ts-chips">${t.reminders.map((r, i) => `<span class="c-chip on">${ic('bell')}${esc(remLabel(r))}<button class="iconbtn" data-remdel="${i}" aria-label="Erinnerung entfernen">${ic('x', 'width:13px;height:13px')}</button></span>`).join('')}
      ${!t.reminders.length && t.due_time ? '<span class="ts-hint">Standard: zur Uhrzeit</span>' : ''}</div>
      <div class="ts-chips">${remPresets(t).map((p) => `<button class="c-chip add" data-remadd='${JSON.stringify(p.r)}'>+ ${p.l}</button>`).join('')}<button class="c-chip add" data-remcustom>+ Eigene Zeit</button></div>
      <input type="datetime-local" class="field" id="m-at" hidden>`),
    duration: () => row('duration', `<div class="ts-chips">${DUR.map((m) => `<button class="c-chip${t.duration_min === m ? ' on' : ''}" data-dur="${m}">${fmtDuration(m)}</button>`).join('')}${t.duration_min && !DUR.includes(t.duration_min) ? `<button class="c-chip on" data-dur="${t.duration_min}">${fmtDuration(t.duration_min)}</button>` : ''}
      <label class="c-chip add ts-pick">Andere …<select id="m-dur" aria-label="Dauer wählen"><option value="">Dauer wählen</option>${DUR_ALL.map((m) => `<option value="${m}" ${t.duration_min === m ? 'selected' : ''}>${fmtDuration(m)}</option>`).join('')}</select></label>
      ${t.duration_min ? `<button class="c-chip" data-dur="">Keine</button>` : ''}</div>`),
    tags: () => row('tags', val('tags', t.labels.join(', '), 'Keine')),
    checklist: () => { const cl = checklistOf(t.id); return row('checklist', `<button class="ts-val${cl.length ? '' : ' empty'}" data-sub="checklist"><span>${cl.length ? `${cl.filter((c) => c.completed_at).length} von ${cl.length} erledigt` : 'Hinzufügen'}</span>${ic('right', 'width:15px;height:15px')}</button>`); },
    place: () => row('place', `<div class="ts-chips"><select class="field" id="m-place"><option value="">Kein Ort</option>${S.places.map((p) => `<option value="${p.id}" ${t.place_id === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>${t.place_id ? `<select class="field" id="m-pev"><option value="arrive" ${t.place_event !== 'leave' ? 'selected' : ''}>beim Ankommen</option><option value="leave" ${t.place_event === 'leave' ? 'selected' : ''}>beim Verlassen</option></select>` : ''}</div>`),
    list: () => { const p = project(t.project_id); const h = S.headings.find((x) => x.id === t.heading_id); return row('list', val('list', `${p ? projectPath(p.id) : 'Inbox'}${h ? ' › ' + h.title : ''}`, 'Inbox')); },
    mission: () => sw('mission', isMission(t), isMission(t) ? misWhen(t.mission) : ''),
    lock: () => sw('lock', S.liveTasks.includes(t.id)),
    history: () => row('history', val('history', t.postponed && !t.recurrence ? `${t.postponed}× verschoben` : 'Ansehen')),
    focus: () => row('focus', `<button class="ts-val" data-sub="focus"><span>${S.focus?.task_id === t.id ? 'Läuft gerade' : 'Starten'}</span>${ic('right', 'width:15px;height:15px')}</button>`),
  };
  const p = project(t.project_id);
  let arrange = false;
  const draw = () => `<div class="ts-head"><span class="cb p${t.priority}"></span><div class="ts-ht"><div class="ts-title">${esc(t.title || 'Neue Aufgabe')}</div><div class="ts-sub">${esc(p ? projectPath(p.id) : 'Inbox')}</div></div><button class="ts-arr${arrange ? ' on' : ''}" data-arrange>${arrange ? 'Fertig' : 'Anpassen'}</button></div>
    ${arrange ? `<div class="ts-hint ts-arrhint">Felder am Griff ≡ ziehen – gilt für alle Aufgaben.</div><div class="ts-list">${detailOrder().map((k) => `<div class="ts-row ts-ord" data-k="${k}"><div class="ts-l">${ico(k)}${DETAILS[k][1]}</div><span class="ts-grip" aria-label="${DETAILS[k][1]} verschieben">${ic('grip')}</span></div>`).join('')}</div>` : `<div class="ts-list">${detailOrder().map((k) => fields[k]()).join('')}</div>`}
    ${arrange ? '' : `<div class="ts-foot"><button class="btn" data-act2="dup">${ic('copy')}Duplizieren</button><button class="btn danger" data-act2="del">${ic('trash')}Löschen</button><button class="btn blue" data-close>Fertig</button></div>`}`;
  const el = pop(draw(), { wide: true });
  el.classList.add('ts');
  dragOrder(el, (order) => {
    S.settings.detail_order = order.join(',');
    putSettings({ detail_order: S.settings.detail_order }).catch(oops);
  });
  let shown = JSON.stringify(t);
  const redraw = () => { t = fresh(t); if (!el.isConnected) return; const y = el.scrollTop; shown = JSON.stringify(t); el.innerHTML = draw(); bind(); el.scrollTop = y; };
  const save = (patch) => { const p = saveTask(t.id, patch); redraw(); return p.then((ok) => { if (JSON.stringify({ ...fresh(t), updated_at: 0 }) !== JSON.stringify({ ...JSON.parse(shown), updated_at: 0 })) redraw(); return ok; }); };
  const bind = () => {
    $('#m-dur', el)?.addEventListener('change', (e) => { if (e.target.value) save({ duration_min: +e.target.value }); });
    $('#m-at', el)?.addEventListener('change', (e) => { t = fresh(t); if (e.target.value) save({ reminders: [...t.reminders, { at: e.target.value.slice(0, 16) }] }); });
    $('#m-place', el)?.addEventListener('change', (e) => save({ place_id: e.target.value || null, place_event: 'arrive' }));
    $('#m-pev', el)?.addEventListener('change', (e) => save({ place_event: e.target.value }));
  };
  bind();
  el.addEventListener('click', async (e) => {
    t = fresh(t);
    const hit = (k) => e.target.closest(`[data-${k}]`)?.dataset[k];
    if (e.target.closest('[data-arrange]')) { arrange = !arrange; el.innerHTML = draw(); bind(); if (!arrange) render(); return; }
    if (hit('prio')) return save({ priority: +hit('prio') });
    if (hit('dur') !== undefined) return save({ duration_min: +hit('dur') || null });
    if (hit('remdel')) return save({ reminders: t.reminders.filter((_, i) => i !== +hit('remdel')) });
    if (hit('remadd')) return save({ reminders: [...t.reminders, JSON.parse(hit('remadd'))] });
    if (e.target.closest('[data-remcustom]')) {
      const a = $('#m-at', el); a.hidden = false; a.value = `${t.due_date || S.today}T${t.due_time || '09:00'}`;
      try { a.showPicker(); } catch { a.focus(); }
      return;
    }
    const sub = e.target.closest('[data-sub]')?.dataset.sub;
    e.target.closest('.ts-val.sw')?.querySelector('.tgl').classList.toggle('on');
    if (sub === 'when') return openWhen(t);
    if (sub === 'deadline') return openDeadline(t);
    if (sub === 'tags') return openTags(t);
    if (sub === 'list') return openMove(t);
    if (sub === 'history') return openHistory(t);
    if (sub === 'focus') { closePop(); return focusWith(t.id); }
    if (sub === 'mission') {
      if (!isMission(t)) return missionOn(t, { redraw, back: () => openMore(fresh(t)) });
      return save({ mission: false }).then((ok) => ok && toast('Keine Daily Mission mehr'));
    }
    if (sub === 'lock') {
      const on = S.liveTasks.includes(t.id);
      try { S.liveTasks = (await api('/native/live-task', { method: 'POST', body: { task_id: t.id, on: !on } })).lives.map((x) => x.task_id); } catch (err) { redraw(); return oops(err); }
      toast(on ? 'Vom Sperrbildschirm gelöst' : '📌 Kommt gleich auf den Sperrbildschirm');
      return redraw();
    }
    if (sub === 'checklist') { closePop(); return $('.c-acts [data-act="add-checklist"]') ? $('.c-acts [data-act="add-checklist"]').click() : $(`[data-card="${t.id}"] [data-clnew]`)?.focus(); }
    const a = e.target.closest('[data-act2]');
    if (a?.dataset.act2 === 'del') {
      if (!confirm(`„${t.title}“ löschen?`)) return;
      closePop();
      S.expanded = null;
      return deleteTask(t.id, () => toast('Gelöscht'));
    }
    if (a?.dataset.act2 === 'dup') {
      closePop();
      const { title, notes, project_id, heading_id, priority, labels, deadline, duration_min, recurrence, place_id, place_event } = t;
      try {
        const n = await createTask({ title, notes, project_id, heading_id, priority, labels, deadline, duration_min, ...(place_id && { place_id, place_event }), ...(t.due_date && { due_date: t.due_date, due_time: t.due_time, evening: t.evening, recurrence }) });
        for (const c of checklistOf(t.id)) await createTask({ title: c.title, parent_id: n.id });
        S.expanded = n.id; render(); toast('Dupliziert');
      } catch (err) { oops(err); }
      return;
    }
    if (e.target.closest('[data-close]')) closePop();
  });
}

// ---------------------------------------------------------------- quick entry (Things "Quick Entry" with natural language)
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function parseProjects() {
  return [...S.projects, ...S.projects.filter((p) => p.parent_id).map((p) => ({ id: p.id, name: projectPath(p.id).replace(' › ', '/') }))];
}
function parseEntry(text) {
  const eve = /\bheute abend\b/i, p = parseQuickAdd(text.replace(eve, ' '), { today: S.today, projects: parseProjects() });
  return eve.test(text) ? { ...p, when: 'evening', tokens: [{ type: 'date', label: 'Heute Abend' }, ...p.tokens] } : p;
}
function defaultsFor() {
  const r = S.route;
  if (r.name === 'today') return { when: 'today' };
  if (r.name === 'project' || r.name === 'area') return { project_id: r.arg };
  if (r.name === 'tag') return { labels: [r.arg] };
  return {};
}
function quickEntry(defaults = defaultsFor()) {
  const ctxLabel = [whenText(defaults.when),
    defaults.project_id ? projectPath(defaults.project_id) : '', defaults.heading_id ? S.headings.find((h) => h.id === defaults.heading_id)?.title : '', ...(defaults.labels || []), defaults.mission && 'Daily Mission'].filter(Boolean).join(' · ');
  const el = pop(`<div class="qe"><div class="qe-in"><span class="cb"></span><input id="qe-title" placeholder="Neue Aufgabe" autocomplete="off" enterkeyhint="done">${SR ? `<button class="mic" id="qe-mic" aria-label="Spracheingabe">${ic('mic')}</button>` : ''}</div>
    <textarea id="qe-notes" class="c-notes" rows="1" placeholder="Notizen" style="margin-left:28px"></textarea>
    <div class="qe-tokens" id="qe-tokens"></div>
    <div class="qe-hint">${ctxLabel ? esc(ctxLabel) + ' · ' : ''}z. B. „morgen 15 Uhr p1 #Projekt @tag 30min“, „heute abend“, „irgendwann“, „bis Freitag“</div>
    <div class="pop-foot"><button class="btn" data-close>Abbrechen</button><button class="btn blue" id="qe-save">Sichern</button></div></div>`, { wide: true });
  const inp = $('#qe-title', el);
  const tokens = () => { const p = parseEntry(inp.value); $('#qe-tokens', el).innerHTML = p.tokens.map((t) => `<span class="chip">${esc(t.label)}</span>`).join(''); };
  inp.addEventListener('input', tokens);
  $('#qe-notes', el).addEventListener('input', (e) => autosize(e.target));
  const save = async () => {
    const raw = inp.value.trim();
    if (!raw) return closePop();
    const notes = $('#qe-notes', el).value;
    closePop();
    await createFromText(raw, defaults, notes);
  };
  $('#qe-save', el).addEventListener('click', save);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  el.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closePop(); });
  const mic = $('#qe-mic', el);
  if (mic) bindMic(mic, inp, tokens);
  setTimeout(() => inp.focus(), 30);
}
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
async function createFromText(raw, defaults = {}, notes = '') {
  const { tokens: _t, ...p } = parseEntry(raw);
  const input = { ...defaults, ...p, title: p.title || raw, notes };
  if (p.due_date && !p.when) delete input.when;
  if (defaults.labels && p.labels) input.labels = [...new Set([...defaults.labels, ...p.labels])];
  if (p.project_id && !defaults.heading_id) delete input.heading_id;
  try {
    const t = await createTask(input);
    haptic();
    render();
    toast(`„${t.title}“ hinzugefügt`, 'Öffnen', () => go('#/task/' + t.id));
    return t;
  } catch (e) {
    oops(e);
    if (input.mission) return createFromText(raw, { ...defaults, mission: false }, notes); // the day is full: keep the task all the same
  }
}
function bindMic(btn, inp, onChange) {
  let rec = null;
  btn.addEventListener('click', () => {
    if (rec) return rec.stop();
    rec = new SR();
    rec.lang = 'de-DE'; rec.interimResults = true;
    const base = inp.value.trim();
    btn.classList.add('on');
    rec.onresult = (e) => { inp.value = (base ? base + ' ' : '') + [...e.results].map((r) => r[0].transcript).join(' ').replace(/[.!?]+$/, ''); onChange(); };
    rec.onerror = (e) => { if (e.error === 'not-allowed') toast('Mikrofon nicht erlaubt'); };
    rec.onend = () => { rec = null; btn.classList.remove('on'); inp.focus(); };
    try { rec.start(); } catch { rec = null; btn.classList.remove('on'); }
  });
}

// ---------------------------------------------------------------- focus mode (Pomodoro). The server owns the timer (one session,
// all devices); the app only counts down, and asks the server to move on when the countdown hits zero.
const FOCUS_PHASE = { focus: 'Fokus', short: 'Kurze Pause', long: 'Lange Pause' };
const RING_C = 2 * Math.PI * 120;
const fNow = () => Date.now() + (S.focusSkew || 0);
const fLeft = (st) => (!st ? 0 : st.status === 'running' ? Math.max(0, Math.ceil((st.ends_at - fNow()) / 1000)) : st.remaining);
function clock(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = pad2(sec % 60);
  return h ? `${h}:${pad2(m)}:${x}` : `${m}:${x}`;
}
const fmtFocus = (sec) => fmtDuration(Math.round(sec / 60)) || '0 Min.';
function viewFocus() {
  const st = S.focus, s = S.settings;
  const status = st?.status || 'idle';
  const phase = st?.phase || 'focus';
  const work = phase === 'focus';
  if (S.focusLen == null) S.focusLen = store.get('focusLen', null);
  const len = S.focusLen || +s.focus_min;
  const taskId = st ? st.task_id : S.focusTask;
  const t = taskId ? byId(taskId) : null;
  const info = S.focusInfo;
  if (!info || Date.now() - info.at > 60000) loadFocusInfo();
  const every = +s.long_every || 4, round = st?.round || 1;
  const done = work ? round - 1 : round;
  const dots = Array.from({ length: every }, (_, i) => `<i class="${i < done ? 'on' : i === round - 1 && work && status !== 'idle' ? 'cur' : ''}"></i>`).join('');
  const label = status === 'idle' ? 'Bereit' : status === 'paused' ? 'Pausiert' : status === 'ready' ? (work ? 'Nächste Runde' : `${FOCUS_PHASE[phase]} bereit`) : FOCUS_PHASE[phase];
  const sec = st ? fLeft(st) : len * 60;
  const prog = !st || status === 'ready' ? 0 : 1 - sec / st.duration;
  const meta = (x) => esc(x.project_id && x.project_id !== 'inbox' ? projectPath(x.project_id) : 'Inbox');
  let task;
  const hb = st?.habit_id ? habit(st.habit_id) : null;
  if (st?.habit_id) task = `<div class="f-task f-hab">${hb ? habArt(hb) : art('habits', S.today)}<span class="f-task-t"><span class="t">${esc(hb?.name || 'Habit')}</span><span class="m">${hb?.kind === 'focus' ? `Ziel ${goalOn(hb, S.today)} Min.` : 'zählt, wenn der Timer durch ist'}</span></span></div>`;
  else if (!work && st) task = t ? `<div class="f-next">Danach weiter mit <b>${esc(t.title)}</b></div>` : '<div class="f-next">Kurz durchatmen 🌿</div>';
  else if (t) task = `<div class="f-task"><button class="f-done" data-fact="done" aria-label="Aufgabe erledigt">${ic('check')}</button><button class="f-task-t" data-fact="pick"><span class="t">${esc(t.title)}</span><span class="m">${meta(t)}${info?.task?.seconds ? ` · bisher ${fmtFocus(info.task.seconds)}` : ''}</span></button></div>`;
  else if (taskId) task = `<button class="f-pick" data-fact="pick">✓ Erledigt – nächste Aufgabe wählen</button>`;
  else task = `<button class="f-pick" data-fact="pick">${ic('plus')}Woran arbeitest du?</button>`;
  const btn = (act, icon, text, cls = '') => `<div class="f-ctl ${cls}"><button data-fact="${act}" aria-label="${text}">${ic(icon)}</button><span>${text}</span></div>`;
  let ctrls;
  if (status === 'idle') {
    const lens = [...new Set([15, 25, 45, 60, +s.focus_min])].sort((a, b) => a - b);
    ctrls = `<div class="f-lens">${lens.map((m) => `<button class="${m === len ? 'on' : ''}" data-flen="${m}">${m}<small> Min.</small></button>`).join('')}</div>
      <div class="f-ctrls">${btn('start', 'play', 'Fokus starten', 'primary')}</div>`;
  } else {
    const main = status === 'running' ? btn('pause', 'pause', 'Pause', 'primary') : status === 'paused' ? btn('resume', 'play', 'Weiter', 'primary') : btn('start', 'play', work ? 'Runde starten' : 'Pause starten', 'primary');
    const skip = st.habit_id || (status === 'ready' && work) ? '<div class="f-ctl ghost"></div>' : btn('skip', 'skip', work ? 'Runde beenden' : 'Pause überspringen');
    ctrls = `<div class="f-ctrls">${btn('stop', 'stop', 'Stopp')}${main}${skip}</div>`;
  }
  const today = info?.today;
  page(`<div class="focus ${work ? 'f-work' : 'f-break'} f-${status}" id="focus">
    <div class="f-top"><button class="f-icon" data-fact="close" aria-label="Schließen">${ic('down')}</button><span class="f-title">${st?.habit_id ? 'Habit' : work ? `Runde ${round} von ${every}` : FOCUS_PHASE[phase]}</span><button class="f-icon" data-nav="#/settings" aria-label="Fokus-Einstellungen">${ic('gear')}</button></div>
    <div class="f-mid">
      ${task}
      <div class="f-ring"><svg viewBox="0 0 260 260"><defs><linearGradient id="f-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffc24a"/><stop offset="1" stop-color="#ff6a00"/></linearGradient></defs>
        <circle class="f-track" cx="130" cy="130" r="120"/><circle class="f-prog" id="f-prog" cx="130" cy="130" r="120" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C * (1 - prog)}" transform="rotate(-90 130 130)"/></svg>
        <div class="f-center"><div class="f-label">${label}</div><div class="f-time" data-ftime>${clock(sec)}</div><div class="f-dots">${st?.habit_id ? '' : dots}</div></div></div>
      ${ctrls}
    </div>
    <div class="f-sum">${today ? `Heute: ${today.rounds} ${today.rounds === 1 ? 'Runde' : 'Runden'} · ${fmtFocus(today.seconds)} Fokus` : '&nbsp;'}</div>
  </div>`);
}
async function loadFocusInfo() {
  S.focusInfo = { ...(S.focusInfo || {}), at: Date.now() };
  try {
    const r = await api('/focus');
    S.focus = r.state; S.focusSkew = r.now - Date.now();
    S.focusInfo = { today: r.today, task: r.task, at: Date.now() };
    if (['focus', 'overview'].includes(S.route.name) && !$('.scrim')) render();
  } catch { /* offline */ }
}
function applyFocus(r) {
  const hab = S.focus?.habit_id;
  if (hab && hab !== r.state?.habit_id) habitFocusOver(hab);
  S.focus = r.state;
  S.focusSkew = r.now - Date.now();
  S.focusInfo = { today: r.today, task: r.task, at: Date.now() };
  if (S.focus) S.focusTask = null;
  render();
}
/** The timer of a habit ended: fetch what it counted, back to the habits once it is done. */
async function habitFocusOver(id) {
  const was = habit(id) && hst(habit(id)).done;
  try { S.habits = (await api('/habits')).habits; } catch { return; }
  const h = habit(id);
  if (h && !was && hst(h).done) { toast(`🎉 ${h.name} geschafft${hst(h).streak > 1 ? ` · ${streakText(h, hst(h).streak)} in Folge` : ''}`); if (S.route.name === 'focus') return go('#/habits'); }
  if (!$('.scrim') && !S.expanded) render();
}
let fTimer = null, fBusy = false, actx = null, wakeLock = null;
function focusTick() {
  const st = S.focus;
  const sec = fLeft(st);
  $$('[data-ftime]').forEach((el) => { el.textContent = clock(st ? sec : (S.focusLen || +S.settings.focus_min) * 60); });
  const ring = $('#f-prog');
  if (ring && st && st.status !== 'ready') ring.style.strokeDashoffset = RING_C * (sec / st.duration);
  if (st?.status === 'running') {
    document.title = `${clock(sec)} · ${FOCUS_PHASE[st.phase]}`;
    if (sec <= 0 && !fBusy) focusDue();
  }
}
function focusTicker() {
  clearInterval(fTimer);
  fTimer = null;
  focusTick();
  if (S.focus?.status === 'running') fTimer = setInterval(focusTick, 1000);
  syncWakeLock();
}
async function focusDue() {
  fBusy = true;
  if (S.focusChimed !== S.focus.ends_at) { S.focusChimed = S.focus.ends_at; if (document.visibilityState === 'visible') chime(); }
  try { applyFocus(await api('/focus', { method: 'POST', body: { action: 'tick' } })); } catch { /* offline: the server notifies anyway */ }
  setTimeout(() => { fBusy = false; }, 3000);
}
function ensureAudio() {
  try { actx ||= new (window.AudioContext || window.webkitAudioContext)(); actx.resume?.(); } catch { actx = null; }
}
function chime() {
  if (!actx) return;
  const t0 = actx.currentTime;
  [880, 1175, 1568].forEach((f, i) => {
    const o = actx.createOscillator(), g = actx.createGain(), t = t0 + i * 0.18;
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g).connect(actx.destination);
    o.start(t); o.stop(t + 0.75);
  });
}
async function syncWakeLock() {
  const want = S.route.name === 'focus' && S.focus?.status === 'running' && document.visibilityState === 'visible';
  try {
    if (want && !wakeLock && navigator.wakeLock) {
      wakeLock = 'pending';
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock && wakeLock !== 'pending') { const w = wakeLock; wakeLock = null; await w.release(); }
  } catch { wakeLock = null; }
}
async function focusDo(action, extra = {}) {
  ensureAudio();
  try {
    const r = await api('/focus', { method: 'POST', body: { action, ...extra } });
    applyFocus(r);
    haptic(action === 'start' ? 'medium' : 'light');
    if (action === 'start' && r.state?.status === 'running') runFocusShortcut(r.state);
    return r;
  } catch (e) { return void oops(e); }
}
function runFocusShortcut(st) {
  const name = (S.settings.focus_shortcut || '').trim();
  if (name && IOS && !NATIVE) location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${Math.max(1, Math.round(fLeft(st) / 60))}`;
}
async function focusWith(id) {
  if (S.focus && S.focus.status !== 'ready') await focusDo('task', { task_id: id });
  else await focusDo('start', { task_id: id, ...(S.focus ? {} : { minutes: S.focusLen || undefined }) });
  go('#/focus');
}
function setFocusTask(id) {
  if (S.focus) return focusDo('task', { task_id: id });
  S.focusTask = id;
  render();
}
async function focusClick(k) {
  const st = S.focus;
  if (k === 'close') return go(S.focusReturn || (isMobile() ? '#/home' : '#/today'));
  if (k === 'pick') return focusPicker();
  if (k === 'done') { const id = st ? st.task_id : S.focusTask; return id && complete(id); }
  if (k === 'start') {
    if (st?.status === 'ready') return focusDo('start');
    return focusDo('start', { task_id: S.focusTask || undefined, minutes: S.focusLen || undefined });
  }
  if (k === 'stop') {
    const r = await focusDo('stop');
    if (r) { const m = st?.phase === 'focus' ? Math.floor((st.duration - fLeft(st)) / 60) : 0; toast(m ? `Fokus beendet · ${m} Min. gezählt` : 'Fokus beendet'); }
    return;
  }
  return focusDo(k);
}
function focusPicker() {
  const cur = S.focus ? S.focus.task_id : S.focusTask;
  const el = pop(`<h3>Woran arbeitest du?</h3><div class="fp-search">${ic('search')}<input id="fp-q" placeholder="Aufgabe suchen oder neu anlegen" autocomplete="off" enterkeyhint="done"></div><div class="fp-list" id="fp-list"></div>`, { wide: true });
  const inp = $('#fp-q', el), box = $('#fp-list', el);
  let items = [], active = 0;
  const draw = () => {
    const q = inp.value.trim();
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const has = (str) => words.every((w) => str.toLowerCase().includes(w));
    const list = q
      ? sortTasks(top().filter((t) => has(`${t.title} ${t.notes || ''} ${t.labels.join(' ')} ${projectPath(t.project_id)}`))).slice(0, 30)
      : [...sortTasks(top().filter(isToday)), ...sortTasks(top().filter((t) => !isToday(t) && !t.someday))].slice(0, 30);
    items = [...(q ? [{ create: q }] : []), ...list.map((t) => ({ id: t.id })), ...(cur ? [{ none: true }] : [])];
    active = q && list.length ? 1 : 0;
    box.innerHTML = items.map((it, i) => {
      if (it.create) return `<button class="omni-item omni-new" data-fi="${i}"><span class="plus">${ic('plus')}</span><span class="tx"><span class="t">„${esc(parseEntry(q).title || q)}“ anlegen</span><span class="m">neue Aufgabe für heute</span></span></button>`;
      if (it.none) return `<button class="omni-item" data-fi="${i}"><span class="ocb"></span><span class="tx"><span class="t">Ohne Aufgabe fokussieren</span></span></button>`;
      const t = byId(it.id), w = whenLabel(t);
      return `<button class="omni-item${it.id === cur ? ' cur' : ''}" data-fi="${i}"><span class="ocb p${t.priority}"></span><span class="tx"><span class="t">${hl(t.title, words)}</span><span class="m">${esc(t.project_id && t.project_id !== 'inbox' ? projectPath(t.project_id) : 'Inbox')}${w ? `<span class="dot">·</span>${ic(w.icon)}${esc(w.text)}` : ''}</span></span></button>`;
    }).join('') || '<div class="empty">Keine offenen Aufgaben</div>';
    $$('[data-fi]', box).forEach((b, i) => b.classList.toggle('on', i === active && !!q));
  };
  const pick = async (it) => {
    if (!it) return;
    closePop();
    if (it.create) { const t = await createFromText(it.create, { when: 'today' }); if (t) setFocusTask(t.id); return; }
    setFocusTask(it.none ? null : it.id);
  };
  inp.addEventListener('input', draw);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (inp.value.trim()) pick(items[active]); } });
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-fi]'); if (b) pick(items[Number(b.dataset.fi)]); });
  draw();
  if (!isMobile()) setTimeout(() => inp.focus(), 30);
}

// ================================================================ habits (rules in habits.js, server in src/habits.js)
const HAB_MIN = [5, 10, 15, 20, 25, 30, 45, 60, 90];
const CK = '<svg class="i" viewBox="0 0 24 24"><path d="m5 12.5 4.6 4.5L19 7.5"/></svg>';
const habit = (id) => S.habits.find((h) => h.id === id);
const hst = (h) => habitState(h, S.today);
/** Icon of a habit. The glass shows how far the day is and is filled up when something was added (POUR, animation in app.css). */
function habArt(h) {
  if (h.icon !== 'glass' || !HAB_ICONS.includes('glass')) return art(HAB_ICONS.includes(h.icon) ? h.icon : 'habits', S.today);
  const y = waterY(h), wait = POUR.at - Date.now();
  if (POUR.id !== h.id || wait < -2400 || POUR.y === y) return art('glass', S.today, y);
  return art('glass', S.today, y).replace('class="art"', `class="art pour${POUR.y < y ? ' sink' : ''}" style="--y0:${POUR.y}px;--y1:${y}px;--d:${wait}ms"`); // drawn again halfway: goes on where it was
}
let POUR = { id: '', y: 0, at: 0 };
/** Height of the water in the drawing: 33 = empty, 10.5 = goal reached. */
const waterY = (h) => { const s = hst(h), p = s.done ? 1 : s.goal ? s.value / s.goal : 0; return p ? Math.round((33 - 22.5 * Math.max(.08, p)) * 10) / 10 : 34; };
// the rules are in js/habits.js; an older copy of that file may still be in the cache right after an update
const adds = (h) => !!HABITS.addsUp?.(h);
const sumUp = (a, b) => Math.max(0, HABITS.round(a + b));
const unitShort = (h) => (/^liter$/i.test(h.unit) ? 'l' : habUnit(h));
const amount = (h, n) => `${nfd(n)}${unitShort(h) ? ' ' + unitShort(h) : ''}`;
const nightNote = (h, day) => HABITS.nightOfNote?.(h.log[day]?.[2], h.log[day]?.[0]) || null;
/** Asleep and awake of a day: ['22:58', '06:46'] or null. */
const nightTimes = (h, day) => { const n = nightNote(h, day); return n?.start ? [n.start, n.end] : null; };
/** Bedtime and getting up for the coming night, with tomorrow's first appointment if the server knows it. */
const tonight = (h) => { const day = nightOf(S.today, nowHM()), b = S.health?.bed; return bedPlan(h, day, b?.day === day ? b.first : null); };
/** A value as people read it: 7:41 for sleep, else 6.900. */
const habVal = (h, n) => (h.kind === 'sleep' ? hm(n) : nfd(n));
const habUnit = (h) => (h.kind === 'focus' ? 'Min.' : h.unit && h.unit !== h.name ? h.unit : '');
const mean = (list, f = (x) => x.n) => (list.length ? list.reduce((a, x) => a + f(x), 0) / list.length : 0);
const short = (n) => (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10); // averages: 8.214, 7,4
const dMon = (d) => fmtDate(d).split(', ')[1]; // 24. Dez.
const nfd = (n) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: 2 });
/** Short goal on a chart line: 8k, 10, 2×. */
const goalShort = (h, g) => (h.kind === 'check' ? `${g}×` : g >= 1000 ? nfd(Math.round(g / 100) / 10) + 'k' : nfd(g));
const streakText = (h, n) => `${n} ${h.period === 'week' ? (n === 1 ? 'Woche' : 'Wochen') : n === 1 ? 'Tag' : 'Tage'}`;
const habRuns = (h) => S.focus?.habit_id === h.id;
/** In the „Heute“ card: daily ones; weekly ones until the week's goal was reached on an earlier day, with fixed weekdays only on these. */
const todayHabits = () => [...S.habits.filter((h) => h.kind !== 'sleep'), ...S.habits.filter((h) => h.kind === 'sleep')].filter((h) => { const s = hst(h); if (!h.in_today || s.rest) return false; if (h.period === 'day') return true; return s.dayValue > 0 || (!s.done && (!h.days.length || h.days.includes(isoWeekday(S.today)))); });
/** Nothing left to do today: goal reached, or a weekly habit ticked for today. */
const habDone = (h, s = hst(h)) => s.done || (h.period === 'week' && h.kind === 'check' && s.dayValue > 0);
const openHabits = () => S.habits.filter((h) => { const s = hst(h); return h.period === 'day' && h.kind !== 'sleep' && !s.done && !s.rest; }).length;

function habSub(h, s) {
  if (habRuns(h)) return `läuft · <span data-ftime>${clock(fLeft(S.focus))}</span>`;
  const week = h.period === 'week';
  if (h.kind === 'sleep') return s.done ? `${hm(s.dayValue)} h geschafft` : s.dayValue ? `${hm(s.dayValue)} von ${hm(s.goal)} h` : 'noch keine Daten';
  if (h.kind === 'check') return week ? `Woche: ${s.value}/${s.goal}` : s.done ? `erledigt${s.at ? ' ' + timeOf(s.at) : ''}` : h.focus_min ? `${h.focus_min} Min. Fokus` : 'offen';
  if (!s.goal) return s.done ? `${nfd(week ? s.value : s.dayValue)}${habUnit(h) ? ' ' + esc(habUnit(h)) : ''}` : week ? 'diese Woche' : 'offen';
  if (s.done) return h.kind === 'number' ? `${nfd(s.value)} geschafft` : `erledigt${s.at ? ' ' + timeOf(s.at) : ''}`;
  return `noch ${nfd(h.kind === 'focus' ? Math.ceil(s.left) : s.left)}${h.kind === 'focus' ? ' Min.' : ''}`;
}
function habRing(h, s) {
  const r = 21, c = 2 * Math.PI * r, done = habDone(h, s), p = done && s.done ? 1 : s.goal ? Math.min(1, s.value / s.goal) : s.done ? 1 : 0;
  return `<span class="hab-r"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="${r}"/>${p ? `<circle class="on" cx="24" cy="24" r="${r}" stroke-dasharray="${p * c} ${c}" transform="rotate(-90 24 24)"/>` : ''}</svg>${habArt(h)}${done ? `<b>${CK}</b>` : ''}</span>`;
}
/** Card on top of „Heute“: what is still open keeps a tile, what is done shrinks to its icon next to the title. */
function habitTile() {
  const list = todayHabits(), b = breakNow(), rest = S.habits.some((h) => h.in_today && hst(h).rest), tag = b ? `<span class="pz-t">${BREAK[b.kind][1]}</span>` : '';
  if (S.tagFilter) return '';
  if (!list.length) return rest ? `<div class="sec crd hab-all"><a href="#/habits" class="sec-h">${art('habits', S.today)}Habits<span class="meta">${tag}alle in Pause${ic('right')}</span></a></div>` : '';
  const st = list.map((h) => [h, hst(h)]), todo = st.filter(([h]) => h.kind !== 'sleep'), n = todo.filter(([h, s]) => habDone(h, s)).length; // last night is over, so it does not count
  const all = todo.length > 0 && n === todo.length, isDone = ([h, s]) => habDone(h, s) && !habRuns(h);
  const done = st.filter(isDone), open = st.filter((x) => !isDone(x) && !(all && x[0].kind === 'sleep' && !x[1].dayValue)); // no data from the watch: nothing to show once the rest is done
  const mini = done.length ? `<span class="hab-min">${done.slice(0, 5).map(([h]) => `<i style="--c:${esc(h.color)}">${habArt(h)}<b>${CK}</b></i>`).join('')}</span>` : '';
  const head = `<a href="#/habits" class="sec-h">${art('habits', S.today)}Habits${mini}<span class="meta">${tag}${all ? (n > 5 ? `alle ${n} geschafft` : 'alle geschafft') : todo.length ? `${n} von ${todo.length}` : rest ? 'in Pause' : ''}${ic('right')}</span></a>`;
  if (!open.length) return `<div class="sec crd hab-all">${head}</div>`;
  return `<div class="sec crd habs">${head}<div class="hab-g${open.length === 1 ? ' one' : ''}">${open.map(([h, s]) => `<button class="hab${habDone(h, s) ? ' done' : ''}" style="--c:${esc(h.color)}" data-hab="${h.id}">${habRing(h, s)}<span class="hab-t"><b>${esc(h.name)}</b><small>${habSub(h, s)}</small></span></button>`).join('')}</div></div>`;
}
/** Tap on a habit: tick, enter the value or start the focus timer. */
function habitTap(id) {
  const h = habit(id);
  if (!h) return;
  const s = hst(h);
  if (h.kind === 'number') return openHabitLog(h);
  if (h.kind === 'sleep') return go('#/habits');
  if (h.kind === 'focus') return s.done ? go('#/habits') : habitFocus(id);
  return habitLog(id, s.dayValue ? 0 : 1);
}
async function habitFocus(id) {
  if (habRuns(habit(id))) return go('#/focus');
  if (await focusDo('start', { habit_id: id })) go('#/focus');
}

const putHabit = (h) => { const i = S.habits.findIndex((x) => x.id === h.id); if (i < 0) S.habits.push(h); else S.habits[i] = h; };
function setHabitDay(h, day, value) {
  if (value > 0) h.log[day] = [value, h.log[day]?.[1] || (day === S.today ? new Date().toISOString() : null)]; else delete h.log[day];
}
/** One more glass: goes on top of what the day has. The server adds too, so entries from two devices both count. */
const habitAdd = (id, n, day = S.today) => habitLog(id, sumUp(habit(id).log[day]?.[0] || 0, n), day, n);
const logs = { last: Promise.resolve(), n: {} }; // one after the other, in the order they were entered
/** Enters a day's value: shown at once, saved after. `add` = only this much was new. */
async function habitLog(id, value, day = S.today, add = undefined) {
  const h = habit(id), before = h.log[day], was = periodState(h, periodOf(h, day)).done, nth = logs.n[id] = (logs.n[id] || 0) + 1;
  if (h.icon === 'glass' && day === S.today) POUR = { id, y: waterY(h), at: Date.now() + 160 }; // the sheet has to go first
  setHabitDay(h, day, value);
  render();
  const r = await (logs.last = logs.last.then(() => send({ op: 'habit', id, day, value, ...(add !== undefined && { add, key: newId().slice(0, 8) }) }, () => { if (before) h.log[day] = before; else delete h.log[day]; })));
  if (!r) return;
  if (r !== 'later' && nth === logs.n[id]) { putHabit(r); store.set('stats', null); render(); } // a newer entry is on its way otherwise
  const done = !was && periodState(habit(id), periodOf(h, day)).done;
  haptic(done ? 'success' : 'medium');
  const n = hst(habit(id)).streak, when = day === S.today ? '' : ` · ${relShort(day)}`;
  const text = done ? `🎉 ${h.name} geschafft${n > 1 ? ` · ${streakText(h, n)} in Folge` : when}` : add !== undefined ? `${add < 0 ? '–' : '+'} ${amount(h, Math.abs(add))}${day === S.today ? ' · heute' : when + ':'} ${amount(h, habit(id).log[day]?.[0] || 0)}` : h.kind === 'check' ? (value ? `${h.name} erledigt${when}` : `${h.name} wieder offen${when}`) : value ? `${h.name}: ${nfd(value)}${habUnit(h) ? ' ' + habUnit(h) : ''}${when}` : `${h.name}: Eintrag gelöscht${when}`;
  toast(text, 'Rückgängig', () => (add === undefined ? habitLog(id, before?.[0] || 0, day) : habitAdd(id, -add, day)));
}

/** Sheet for habits that add up: one tap on an amount and it is entered. */
function openHabitAdd(h, day = S.today) {
  const cur = h.log[day]?.[0] || 0, goal = h.period === 'day' ? goalOn(h, day) : 0, u = habUnit(h) ? ' ' + esc(habUnit(h)) : '';
  const el = pop(`<div class="hl-h" style="--c:${esc(h.color)}"><span class="hc-ic">${habArt(h)}</span><div><b>${esc(h.name)}</b><small>${day === S.today ? 'Heute' : esc(relShort(day))} · ${nfd(cur)}${goal ? ` von ${nfd(goal)}` : ''}${u}</small></div></div>
    <div class="hl-g">${HABITS.amounts(h, goal).map((n) => `<button data-plus="${n}">+ ${nfd(n)}</button>`).join('')}</div>
    <div class="hl-o"><label class="hl-in"><input id="hl-v" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="Andere Menge" aria-label="Andere Menge">${u ? `<span>${u}</span>` : ''}</label><button class="btn blue" data-ok>Dazu</button></div>
    <div class="hl-foot">${cur ? '<button class="btn" data-set>Stand ändern</button>' : ''}<button class="btn" data-close>Abbrechen</button></div>${dayPauseBtn(h, day)}`, { wide: true });
  el.classList.add('hl');
  const inp = $('#hl-v', el), plus = (n) => { closePop(); habitAdd(h.id, n, day); };
  const save = () => { const n = numOf(inp.value.replace(/\s/g, '')); if (n > 0) plus(n); else inp.focus(); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-plus]');
    if (b) return plus(+b.dataset.plus);
    if (e.target.closest('[data-ok]')) return save();
    if (e.target.closest('[data-set]')) { closePop(); return openHabitLog(h, day, true); }
    if (e.target.closest('[data-close]')) closePop();
  });
}
/** Sheet to enter a number (today or an earlier day). `whole` = the day's number itself, also for habits that add up. */
function openHabitLog(h, day = S.today, whole = false) {
  if (!whole && adds(h)) return openHabitAdd(h, day);
  const cur = h.log[day]?.[0] || 0, goal = h.period === 'day' ? goalOn(h, day) : 0, unit = habUnit(h) || (h.kind === 'number' ? h.unit : '');
  const step = goal ? [500, 250, 100, 50, 25, 10, 5, 2, 1].find((x) => x <= goal / 12) || 0 : 0; // 8.000 → + 500 / 1.000 / 2.000
  const el = pop(`<div class="hl-h" style="--c:${esc(h.color)}"><span class="hc-ic">${habArt(h)}</span><div><b>${esc(h.name)}</b><small>${day === S.today ? 'Heute' : esc(relShort(day))}${goal ? ` · Ziel ${nfd(goal)}` : ''}</small></div></div>
    <label class="hl-in"><input id="hl-v" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="${cur ? nfd(cur) : '0'}" aria-label="${esc(h.name)}: Stand">${unit ? `<span>${esc(unit)}</span>` : ''}</label>
    <div class="hl-note" id="hl-n"></div>
    ${step ? `<div class="hl-add">${[1, 2, 4].map((k) => `<button class="c-chip" data-plus="${k * step}">+ ${nfd(k * step)}</button>`).join('')}${cur < goal ? '<button class="c-chip" data-goal>Ziel erreicht</button>' : ''}</div>` : ''}
    <div class="hl-foot">${cur ? '<button class="btn danger" data-clear>Löschen</button>' : '<button class="btn" data-close>Abbrechen</button>'}<button class="btn blue" data-ok>Sichern</button></div>${dayPauseBtn(h, day)}`, { wide: true });
  el.classList.add('hl');
  const inp = $('#hl-v', el), note = $('#hl-n', el);
  const val = () => { const s = inp.value.replace(/\s/g, ''), n = numOf(s); return !s ? null : n >= 0 ? n : NaN; };
  const draw = () => {
    const v = val(), n = v ?? cur;
    note.textContent = Number.isNaN(v) ? 'Bitte eine Zahl eingeben' : !goal ? (cur && v === null ? `Letzter Stand: ${nfd(cur)}` : '') : n >= goal ? 'Ziel erreicht 🎉' : `${v === null && cur ? `Letzter Stand: ${nfd(cur)} · ` : ''}noch ${nfd(goal - n)}`;
  };
  const save = () => { const v = val(); if (v === null) return closePop(); if (Number.isNaN(v)) return draw(); closePop(); if (v !== cur) habitLog(h.id, v, day); };
  inp.addEventListener('input', draw);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  el.addEventListener('click', (e) => {
    const plus = e.target.closest('[data-plus]');
    if (plus) { inp.value = nfd((val() || cur) + +plus.dataset.plus); return draw(); }
    if (e.target.closest('[data-goal]')) { inp.value = nfd(goal); return draw(); }
    if (e.target.closest('[data-clear]')) { closePop(); return habitLog(h.id, 0, day); }
    if (e.target.closest('[data-close]')) return closePop();
    if (e.target.closest('[data-ok]')) save();
  });
  draw();
  // touch: the keyboard only comes up when the field is tapped, so the sheet and its "+ 1.000" buttons are visible first
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) inp.focus();
}
/** The seven days of a week, to correct entries of a weekly habit. */
function openHabitWeek(h, start) {
  const end = addDays(start, 6);
  const draw = () => `<div class="hl-h" style="--c:${esc(h.color)}"><span class="hc-ic">${habArt(h)}</span><div><b>${esc(h.name)}</b><small>KW ${isoWeek(start)} · ${dMon(start)} – ${dMon(end)}</small></div></div>
    <div class="d7 wk7" style="--c:${esc(h.color)}">${[...Array(7)].map((_, i) => { const d = addDays(start, i), v = h.log[d]?.[0] || 0; return `<button data-wd="${d}" ${d > S.today ? 'disabled' : ''} aria-label="${WDL[i + 1]}${v ? ', eingetragen' : ''}"><i class="${v ? 'on' : d > S.today ? 'fut' : ''}">${v ? (h.kind === 'check' ? CK : nfd(v)) : ''}</i><span class="${d === S.today ? 'on' : ''}">${WD[i + 1]}</span></button>`; }).join('')}</div>
    <div class="hl-foot"><button class="btn blue" data-close>Fertig</button></div>`;
  const el = pop(draw(), { wide: true });
  el.classList.add('hl');
  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-close]')) return closePop();
    const b = e.target.closest('[data-wd]');
    if (!b) return;
    if (h.kind !== 'check') return openHabitLog(h, b.dataset.wd);
    const p = habitLog(h.id, h.log[b.dataset.wd]?.[0] ? 0 : 1, b.dataset.wd);
    el.innerHTML = draw();
    await p; h = habit(h.id); if (el.isConnected) el.innerHTML = draw();
  });
}

// ---- the page
const barLabel = (h, p) => (h.period === 'week' ? `KW ${isoWeek(p.start)}` : WD[isoWeekday(p.start)]);
const barTitle = (h, p) => `${h.period === 'week' ? barLabel(h, p) : relShort(p.start)}: ${nfd(p.value)}${habUnit(h) ? ' ' + esc(habUnit(h)) : ''}`;
/** Bars per day or week with the goal as a dashed line; pale = goal missed. */
function habitBars(h, list = lastPeriods(h, S.today, h.period === 'week' ? 5 : 7)) {
  const goal = list.at(-1)?.goal;
  if (!goal) return habitLine(h, list);
  const week = h.period === 'week', H = week ? 52 : 60, top = Math.max(...list.map((p) => p.value), ...list.map((p) => p.goal)) * 1.12;
  return `<div class="b7${week ? ' wkb' : ''}" style="--h:${H}px;--c:${esc(h.color)}"><div class="goal" style="bottom:${20 + (goal / top) * H}px"><span>${goalShort(h, goal)}</span></div>${list.map((p) => `<button data-hday="${h.id}|${p.start}" title="${barTitle(h, p)}" aria-label="${barTitle(h, p)}">${p.pause ? `<em class="ice">${art('flake', S.today)}</em>` : week && p.current && p.value ? `<em>${nfd(p.value)}</em>` : ''}<i class="${p.done ? '' : 'low'}" style="height:${p.value ? Math.max(3, (p.value / top) * H) : 0}px"></i><span class="${p.current ? 'on' : ''}">${barLabel(h, p)}</span></button>`).join('')}</div>`;
}
/** Numbers without a goal (weight …): what matters is the change, so a line with the values on it. */
function habitLine(h, list) {
  const H = 64, vals = list.map((p) => p.value).filter(Boolean), min = Math.min(...vals), span = Math.max(...vals) - min;
  const y = (v) => (span ? 12 + ((v - min) / span) * (H - 32) : (H - 20) / 2);
  const pts = list.map((p, i) => (p.value ? `${i + .5},${H - y(p.value)}` : '')).filter(Boolean).join(' ');
  return `<div class="b7 ln" style="--h:${H}px;--c:${esc(h.color)}"><svg viewBox="0 0 ${list.length} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>${list.map((p) => `<button data-hday="${h.id}|${p.start}" title="${barTitle(h, p)}" aria-label="${barTitle(h, p)}">${p.value ? `<i style="bottom:${20 + y(p.value)}px"></i><em style="bottom:${28 + y(p.value)}px">${nfd(p.value)}</em>` : ''}<span class="${p.current ? 'on' : ''}">${barLabel(h, p)}</span></button>`).join('')}</div>`;
}
/** The last seven nights as bars from falling asleep to waking up, tonight's bedtime as a dashed line; pale = goal missed. */
function habitNights(h, plan) {
  const list = lastPeriods(h, S.today, 7), rel = (t) => { const m = minOf(t); return m > 900 ? m - 1440 : m; }, H = 104;
  const at = (p) => nightTimes(h, p.start)?.map(rel), seen = list.map(at).filter(Boolean);
  const top = Math.min(plan.bed, ...seen.map((n) => n[0])) - 12, end = Math.max(plan.bed + 60, ...seen.map((n) => n[1])), y = (m) => ((m - top) / (end - top)) * H;
  return `<div class="b7 slp" style="--h:${H}px;--c:${esc(h.color)}"><div class="goal" style="top:${y(plan.bed)}px"><span>${clockOf(plan.bed)}</span></div>${list.map((p) => { const n = at(p); return `<button data-hday="${h.id}|${p.start}" aria-label="${relShort(p.start)}: ${n ? `${hm(p.value)} Stunden, ${nightTimes(h, p.start).join(' bis ')} Uhr` : p.value ? `${hm(p.value)} Stunden` : 'keine Daten'}${nightNote(h, p.start)?.nap ? `, davon ${hm(nightNote(h, p.start).nap)} Nap` : ''}">${n ? `<i class="${p.done ? '' : p.pause ? 'ice' : 'low'}" style="top:${y(n[0])}px;height:${y(n[1]) - y(n[0])}px"></i>` : ''}<span class="${p.current ? 'on' : ''}">${WD[isoWeekday(p.start)]}<em>${p.value ? hm(p.value) : ''}</em></span></button>`; }).join('')}</div>`;
}
/** Longest streak and the share of the last 30 days (weekly habits: four weeks) at the end of a habit card. */
function habFacts(h, s) {
  const best = Math.max(h.best || 0, s.streak), q = HABITS.quota?.(h, S.today);
  if (!best && !q) return '';
  const c = 2 * Math.PI * 8;
  return `<div class="hc-f"><span>${art('trophy', S.today)}<span><b>${best ? streakText(h, best) : '–'}</b><small>${best > 1 && s.streak === best ? 'Rekord, läuft gerade' : 'Längste Serie'}</small></span></span><span><svg class="hc-q" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8"/>${q?.pct ? `<circle class="on" cx="10" cy="10" r="8" stroke-dasharray="${(q.pct / 100) * c} ${c}" transform="rotate(-90 10 10)"/>` : ''}</svg><span><b>${q ? `${q.pct} %` : '–'}</b><small>${q?.since ? `seit ${dMon(q.since)}` : h.period === 'week' ? 'letzte 4 Wochen' : 'letzte 30 Tage'}</small></span></span></div>`;
}
function sleepCard(h) {
  const s = hst(h), night = nightTimes(h, S.today), nap = nightNote(h, S.today)?.nap, past = lastPeriods(h, S.today, 7).filter((p) => p.value), plan = tonight(h), off = breakSub(h, s), own = HABITS.breakOn?.(h, S.today), quiet = HABITS.breakOn?.(h, nightOf(S.today, nowHM()))?.goal === null;
  const none = `<div class="hc-empty">${healthOn() ? (S.health.last?.sleep ? 'Aus den letzten Nächten ist nichts da. Trag die Uhr im Bett.' : 'Noch keine Nacht in Health gefunden. Trag die Uhr heute im Bett, morgen früh steht hier dein Schlaf.') : canHealth() ? '<button class="btn blue" data-health>Health verbinden</button>' : 'Verbinde Apple Health in der iPhone-App: Einstellungen → Apple Health.'}</div>`;
  return `<div class="sec crd hc${s.rest ? ' rest' : ''}" style="--c:${esc(h.color)}"><div class="hc-h"><button class="hc-l" data-hedit="${h.id}" aria-label="${esc(h.name)} bearbeiten"><span class="hc-ic">${habArt(h)}</span><span class="hc-n"><span class="hc-t"><b>${esc(h.name)}</b>${habFire(h, s)}</span><small>${off && s.rest ? off : night ? `${night.join(' – ')} Uhr${nap ? ` + ${hm(nap)} Nap` : ''}` : nap ? `nur Nap: ${hm(nap)}` : 'letzte Nacht: noch keine Daten'}</small></span></button></div>
  <div class="hc-big"><b>${s.dayValue ? hm(s.dayValue) : '–'}</b><span>von ${hm(s.goal)} Std.${own?.goal && own.kind === 'holiday' ? ' im Urlaub' : ''}</span><span class="hc-src">${h.log[S.today]?.[2]?.startsWith('m') ? 'von Hand' : `${art('heart', S.today)}Health`}</span></div>
  <div class="hc-bar"><i style="width:${Math.min(100, (s.dayValue / s.goal) * 100)}%"></i></div>
  ${past.length ? habitNights(h, plan) : none}
  <div class="hc-note"><span>${past.length ? `${countText(past.length, 'Nacht', 'Nächte')} · Ø ${hm(mean(past, (p) => p.value))}` : ''}</span>${quiet ? (dayPause(h) && '<span>nächste Nacht pausiert</span>') : `<span>${ic('bell')}heute ins Bett: ${clockOf(plan.bed)}${plan.first ? ` · Termin ${plan.first}` : ''}</span>`}</div>${dayPauseBack(h)}${habFacts(h, s)}</div>`;
}
/** One night by hand, when the watch was off or wrong. */
function openNight(h, day) {
  const cur = nightTimes(h, day), nap = nightNote(h, day)?.nap || 0, byHand = h.log[day]?.[2]?.startsWith('m'), goal = goalOn(h, day), wake = isoWeekday(day) > 5 ? h.opts.wake_we : h.opts.wake;
  const [from, to] = cur || [clockOf(minOf(wake) - goal), wake];
  const el = pop(`<div class="hl-h" style="--c:${esc(h.color)}"><span class="hc-ic">${habArt(h)}</span><div><b>${day === S.today ? 'Letzte Nacht' : `Nacht auf ${WDL[isoWeekday(day)]}`}</b><small>${cur || nap ? `${hm(h.log[day][0])} Std.${nap ? ` mit ${hm(nap)} Nap` : ''} · Ziel ${hm(goal)} · ${byHand ? 'von Hand' : 'aus Health'}` : 'Keine Daten aus Health'}</small></div></div>
    <div class="sl-2 nt-in"><label><small>Eingeschlafen</small><input type="time" id="nt-a" value="${from}"></label><label><small>Aufgewacht</small><input type="time" id="nt-b" value="${to}"></label></div>
    <div class="hl-note" id="nt-n"></div>
    <div class="hl-foot">${byHand ? '<button class="btn danger" data-clear>Zurücksetzen</button>' : '<button class="btn" data-close>Abbrechen</button>'}<button class="btn blue" data-ok>Sichern</button></div>`, { wide: true });
  el.classList.add('hl');
  const a = $('#nt-a', el), b = $('#nt-b', el);
  const draw = () => { const m = a.value && b.value ? (minOf(b.value) - minOf(a.value) + 1440) % 1440 : 0; $('#nt-n', el).textContent = a.value === from && b.value === to && cur ? 'War die Uhr aus oder falsch? Dann hier die Zeiten ändern.' : m ? `Zählt als ${hm(m + nap)} Std.${nap ? ` (mit ${hm(nap)} Nap)` : ''}` : ''; };
  const put = (btn, body) => busy(btn, async () => { putHabit(await api(`/habits/${h.id}/log`, { method: 'POST', body: { day, ...body } })); store.set('stats', null); closePop(); render(); toast('Gespeichert'); });
  el.addEventListener('input', draw);
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return closePop();
    const clear = e.target.closest('[data-clear]'), ok = e.target.closest('[data-ok]');
    if (clear) return put(clear, { value: 0 });
    if (ok) { if (cur && a.value === from && b.value === to) closePop(); else put(ok, { start: a.value, end: b.value }); }
  });
  draw();
}

// ---- Apple Health: only the iPhone app can read it (ios/NTD/HealthSync.swift sets ntdHealth); the server gets one value per day
const canHealth = () => NATIVE && !!window.ntdHealth;
const healthOn = () => !!S.health?.since;
const HEALTH_AT = ['21:00', '22:00', '22:30', '23:00', '23:30', '23:45', '23:55'];
const dayIn = (d) => relShort(d).replace(/^(Heute|Gestern)$/, (x) => x.toLowerCase()); // inside a sentence
const healthWhen = () => `${dayIn(localDateOf(S.health.at))} ${timeOf(S.health.at)}`;
let healthWas = null; // connected before the tap?
function connectHealth() {
  if (!canHealth()) return toast('Das geht in der iPhone-App');
  healthWas = healthOn();
  if (healthWas) toast('Liest aus Health …');
  bridge({ type: 'health' });
}
async function healthDone(r) {
  if (!r?.ok) return toast(r?.error || 'Health ist gerade nicht erreichbar');
  const first = healthWas === false;
  healthWas = null;
  const b = await freshBootstrap().catch(() => null);
  if (b) { markSynced(b); applyBootstrap(b); render(); }
  if (first && !S.habits.some((h) => h.kind === 'sleep')) return sleepSheet(null);
  toast(first ? 'Health ist verbunden' : 'Health ist aktuell');
}
function healthCard() {
  if (!canHealth() || healthOn()) return '';
  return `<div class="sec crd hc-sug hs-on"><div class="sec-h">${art('heart', S.today)}Apple Health</div><p>Schlaf von deiner Apple Watch als Habit, Schritte abends automatisch abgleichen.</p><div><button class="btn blue" data-health>Health verbinden</button></div></div>`;
}
/** Goal, bedtime and reminder of the sleep habit; without one it is created. */
function sleepSheet(h) {
  const g = h?.goals.at(-1) || { goal: 450, we: 510 };
  const d = { goal: g.goal, goal_we: g.we, wake: '06:45', wake_we: '08:30', remind: 30, cal: true, widget: true, ...h?.opts, in_today: h ? h.in_today : true };
  const goalSel = (k) => `<select data-num="${k}">${[...new Set([...SLEEP_GOALS, d[k]])].sort((a, b) => a - b).map((m) => `<option value="${m}" ${m === d[k] ? 'selected' : ''}>${hm(m)} Std.</option>`).join('')}</select>`;
  const wakeIn = (k) => `<input type="time" data-time="${k}" value="${d[k]}">`;
  const tgl = (k, label) => sheetTgl(k, d[k], label);
  const line = (icon, label, body) => sheetRow(icon, label, body, false);
  const bed = (k) => clockOf(minOf(k ? d.wake_we : d.wake) - (k ? d.goal_we : d.goal));
  const health = healthOn() ? `<span class="status ok">${S.health.last?.sleep ? `${healthWhen()} übernommen` : 'verbunden'}</span>` : canHealth() ? '<button class="btn sm blue" data-health>Verbinden</button>' : '<span class="status warn">in der iPhone-App verbinden</span>';
  const el = pop(`${sheetHead('Schlaf', h ? 'Sichern' : 'Fertig')}${dayPauseRow(h)}
    <div class="ts-list">
      ${sheetRow('target', 'So lange schlafen', sheetPair(goalSel('goal'), goalSel('goal_we')), true)}
      ${sheetRow('sunrise', 'Aufstehen', sheetPair(wakeIn('wake'), wakeIn('wake_we')), true)}
      ${sheetRow('moon', 'Ins Bett', `${sheetPair(`<b data-bed="0">${bed(0)}</b>`, `<b data-bed="1">${bed(1)}</b>`, ' calc')}<div class="ts-hint">Ergibt sich aus Aufstehen und Ziel.${h ? ' Ein neues Ziel gilt ab der nächsten Nacht.' : ''}</div>`, true)}
    </div>
    <div class="ts-list">
      ${line('bell', 'Ans Bett erinnern', `<span class="ts-pick2"><select class="field" data-num="remind" aria-label="Ans Bett erinnern">${[0, 15, 30, 45, 60, 90].map((m) => `<option value="${m}" ${m === d.remind ? 'selected' : ''}>${m ? `${m} Min. vorher` : 'Aus'}</option>`).join('')}</select></span>`)}
      ${S.google ? `${line('dayplan', 'Termine beachten', tgl('cal', 'Termine beachten'))}<div class="ts-row he-hint"><div class="ts-hint">Ist morgens ein Termin, bist du spätestens 60 Min. vorher wach. Die Bettzeit rückt dann nach vorn.</div></div>` : ''}
      ${line('today', 'In „Heute“ zeigen', tgl('in_today', 'In Heute zeigen'))}
      ${line('overview', 'Im Heute-Widget zeigen', tgl('widget', 'Im Heute-Widget zeigen'))}
    </div>
    <div class="ts-list">${line('heart', 'Apple Health', health)}</div>
    ${h ? `<div class="ts-foot">${S.habits.indexOf(habit(h.id)) > 0 ? `<button class="btn" data-up>${ic('up')}Nach oben</button>` : ''}<button class="btn danger" data-del>${ic('trash')}Löschen</button></div>` : ''}`, { wide: true });
  el.classList.add('ts', 'he');
  const widgetRow = () => { $('[data-tog="widget"]', el).closest('.ts-row').hidden = !d.in_today; }; // the widget shows what „Heute“ shows
  widgetRow();
  el.addEventListener('input', (e) => {
    const { num, time } = e.target.dataset;
    if (num) d[num] = +e.target.value;
    if (time && e.target.value) d[time] = e.target.value.slice(0, 5);
    $$('[data-bed]', el).forEach((b) => { b.textContent = bed(+b.dataset.bed); });
  });
  el.addEventListener('click', (e) => {
    const t = (sel) => e.target.closest(sel);
    if (t('[data-close]')) return closePop();
    if (t('[data-tog]')) { const b = t('[data-tog]'); flip(b, d[b.dataset.tog] = !d[b.dataset.tog]); widgetRow(); return; }
    if (t('[data-health]')) return connectHealth();
    if (t('[data-up]')) return habitUp(h);
    if (t('[data-del]')) return habitDelete(h);
    if (!t('[data-ok]')) return;
    const body = { goal: d.goal, goal_we: d.goal_we, in_today: d.in_today, opts: { wake: d.wake, wake_we: d.wake_we, remind: d.remind, cal: d.cal, widget: d.widget } };
    busy(t('[data-ok]'), async () => {
      putHabit(await api(h ? '/habits/' + h.id : '/habits', { method: h ? 'PATCH' : 'POST', body: h ? body : { name: 'Schlaf', kind: 'sleep', category: 'Körper', color: '#8b7cf0', ...body } }));
      closePop(); render(); toast(h ? 'Gespeichert' : 'Schlaf ist dabei');
    });
  });
}
/** Streak next to the name; frozen while the habit rests. */
const habFire = (h, s) => (s.streak > 1 ? `<span class="fire${s.rest ? ' ice' : ''}">${art(s.rest ? 'flake' : 'flame', S.today)}${streakText(h, s.streak)}</span>` : '');
function habitDots(h) {
  return `<div class="d7">${lastPeriods(h, S.today, 7).map((p) => `<button data-hday="${h.id}|${p.start}" aria-label="${relShort(p.start)}: ${p.done ? 'geschafft' : p.pause ? 'Pause' : 'offen'}"><i class="${p.done ? 'on' : p.pause ? 'ice' : p.current ? 'now' : p.off ? 'off' : ''}">${p.done ? CK : p.pause ? art('flake', S.today) : ''}</i><span class="${p.current ? 'on' : ''}">${WD[isoWeekday(p.start)]}</span></button>`).join('')}</div>`;
}
/** Next reminder today, only while there is something to do. */
function nextReminder(h, s) {
  if (habDone(h, s) || s.rest || (h.days.length && !h.days.includes(isoWeekday(S.today)))) return '';
  const t = h.times.find((x) => x > nowHM());
  return t ? `<span>${ic('bell')}nächste ${t}</span>` : '';
}
function habitCard(h) {
  if (h.kind === 'sleep') return sleepCard(h);
  const s = hst(h), week = h.period === 'week', num = h.kind === 'number', unit = habUnit(h);
  const what = week ? (num && !s.goal ? '1× pro Woche' : `${nfd(s.value)} von ${nfd(s.goal)}${h.kind === 'focus' ? ' Min.' : ''} diese Woche`)
    : h.kind === 'focus' ? `${s.value && !s.done ? `${nfd(Math.floor(s.value))} von ` : ''}${s.goal} Min. Fokus` : h.kind === 'check' ? (s.done ? habSub(h, s) : h.focus_min ? `${h.focus_min} Min. Fokus` : '') : '';
  const sub = breakSub(h, s) || [week ? '' : esc(h.category), habRuns(h) ? habSub(h, s) : what].filter(Boolean).join(' · ') || esc(h.category);
  const start = `<button class="btn blue hc-go" data-hfocus="${h.id}">${ic(habRuns(h) ? 'timer' : 'play')}${habRuns(h) ? 'Läuft' : 'Start'}</button>`;
  const ticked = week ? s.dayValue > 0 : s.done;
  const right = num ? '' : h.kind === 'focus' ? (s.done ? `<span class="hc-tick on" aria-label="geschafft">${CK}</span>` : start)
    : `${h.focus_min && !ticked ? start : ''}<button class="hc-tick${ticked ? ' on' : ''}" data-hab="${h.id}" aria-pressed="${ticked}" aria-label="${esc(h.name)} abhaken">${ticked ? CK : ''}</button>`;
  let body = '';
  if (num) {
    const last = Object.keys(h.log).sort().at(-1);
    body = `<div class="hc-big"><b>${s.goal ? nfd(s.value) : last ? nfd(h.log[last][0]) : '–'}</b><span>${s.goal ? `von ${nfd(s.goal)}${unit ? ' ' + esc(unit) : ''}` : [esc(unit), last && (last === S.today ? 'heute' : relShort(last))].filter(Boolean).join(' · ')}</span>${h.focus_min && !s.done ? start : ''}<button class="btn blue" data-hab="${h.id}">${s.goal && !adds(h) ? 'Stand eintragen' : 'Eintragen'}</button></div>`;
    if (s.goal) body += `<div class="hc-bar"><i style="width:${Math.min(100, (s.value / s.goal) * 100)}%"></i></div>`;
    if (adds(h)) { body += `<div class="hc-more">${HABITS.quickAmounts(h, s.goal).map((n) => `<button class="c-chip" data-hadd="${h.id}|${n}">+ ${nfd(n)}</button>`).join('')}</div>`; }
  }
  body += week || num ? habitBars(h) : habitDots(h);
  const past = lastPeriods(h, S.today, week ? 5 : 7).filter((p) => p.value && (!p.current || p.done));
  const avg = num && past.length > 1 ? `${week ? '5 Wochen' : '7 Tage'} · Ø ${nfd(short(mean(past, (p) => p.value)))}` : '';
  const next = nextReminder(h, s);
  // steps: what Health does with them (src/health.js)
  const sync = !h.opts?.sync || !healthOn() ? '' : h.log[S.today]?.[2] === 'health' ? `aus Health, ${h.opts.sync}` : h.log[S.today]?.[2] !== 'm' && nowHM() < h.opts.sync ? `Abgleich ${h.opts.sync}` : '';
  body += dayPauseBack(h);
  if (avg || next || sync) body += `<div class="hc-note"><span>${avg}</span>${next || (sync && `<span class="hc-hs">${art('heart', S.today)}${sync}</span>`)}</div>`;
  return `<div class="sec crd hc${s.rest ? ' rest' : ''}" style="--c:${esc(h.color)}"><div class="hc-h"><button class="hc-l" data-hedit="${h.id}" aria-label="${esc(h.name)} bearbeiten"><span class="hc-ic">${habArt(h)}</span><span class="hc-n"><span class="hc-t"><b>${esc(h.name)}</b>${habFire(h, s)}</span><small>${sub}</small></span></button>${right}</div>${body}${habFacts(h, s)}</div>`;
}
let sugAt = 0;
async function loadSuggestion() {
  if (Date.now() - sugAt < 10 * 60000 || !net.online) return;
  sugAt = Date.now();
  try { const r = await api('/habits/suggestion'); S.habSug = r.suggestion; S.brkSug = r.break || null; } catch { sugAt = 0; return; }
  if (S.route.name === 'habits' && !$('.scrim')) render();
}
function viewHabits() {
  const daily = S.habits.filter((h) => h.period === 'day'), weekly = S.habits.filter((h) => h.period === 'week');
  const act = daily.filter((h) => h.kind !== 'sleep' && !hst(h).rest), done = act.filter((h) => hst(h).done).length;
  loadSuggestion();
  const sug = S.habSug ? `<div class="sec crd hc-sug"><div class="sec-h">${art('spark', S.today)}Vorschlag</div><p>${esc(S.habSug.text)}</p><div><button class="btn blue" data-hsug="yes">Als Habit tracken</button><button class="btn" data-hsug="no">Nein danke</button></div></div>` : '';
  let html = header(li('habits'), 'Habits', { sub: fmtDate(S.today) + (act.length ? ` · ${done} von ${act.length} heute geschafft` : ''), actions: `${S.habits.length ? `<button class="hc-add pz-i" data-brk="${breakNow()?.id || ''}" aria-label="Urlaub &amp; Pause">${art('holiday', S.today)}</button>` : ''}<button class="hc-add" data-hnew aria-label="Neuer Habit">${ic('plus')}</button>` });
  if (!S.habits.length) html += `<div class="empty"><div class="big">${art('habits', S.today)}</div>Noch keine Habits<br><button class="btn blue" data-hnew style="margin-top:14px">Habit anlegen</button></div>`;
  const right = weekly.length || sug || healthCard() ? 1 : 0;
  page(html + two([
    [S.habits.length && breakCards(), 0], ...daily.map((h, i) => [habitCard(h), weekly.length ? 0 : i % 2]),
    [weekly.length && `<div class="hc-lab">Diese Woche</div>`, right], ...weekly.map((h) => [habitCard(h), daily.length ? 1 : 0]),
    [healthCard(), right], [sug, right]]));
}

// ---- „Urlaub & Pause“: habits rest or have a goal of their own for a while (server: src/breaks.js, rules: breakOn in js/habits.js)
const BREAK = { holiday: ['holiday', 'Urlaub'], sick: ['sick', 'Krank'], pause: ['flake', 'Pause'] }, BACK_DAYS = 3;
const breakNow = () => S.breaks.find((b) => b.from <= S.today && (!b.to || b.to >= S.today));
const dayS = (d) => fmtDate(d).replace(/ \d{4}$/, ''); // a break is never more than a year away
const daysTo = (a, b) => daysBetween(a, b) + 1; // both days count
/** „8.000“, „7,5“ or „7.5“ as a number; NaN if it is none. */
const numOf = (v) => +String(v).trim().replace(/^\d{1,3}(\.\d{3})+(?=,|$)/, (x) => x.replace(/\./g, '')).replace(',', '.');
/** A goal as people read it: 6.000, 10 Min., 2×, 8:30 Std. */
const goalText = (h, g) => (h.kind === 'sleep' ? `${hm(g)} Std.` : h.kind === 'check' ? `${g}×` : nfd(g) + (h.kind === 'focus' ? ' Min.' : ''));
/** Small line of a habit card during a break; '' = as usual. */
function breakSub(h, s) {
  const b = HABITS.breakOn?.(h, S.today);
  if (!b || (b.kind === 'day' && h.period === 'day' && s.done)) return '';
  if (b.goal !== null) return `${h.period === 'week' ? `${nfd(s.value)} von ${nfd(s.goal)} diese Woche` : esc(h.category)} · <span class="pz-z">${b.kind === 'holiday' ? 'Urlaubsziel' : 'eigenes Ziel'} ${goalText(h, b.goal)}</span>`;
  const week = h.period === 'week' && !s.pause && (s.done ? 'Woche geschafft' : h.kind === 'check' ? `diese Woche ${s.value ? `${s.value} von ${s.goal}` : `reicht ${s.goal}×`}` : `diese Woche ${nfd(s.value)} von ${nfd(s.goal)}`);
  return [b.kind === 'day' ? 'Heute pausiert' : `Pause${b.to ? ` bis ${dayS(b.to).split(', ')[1]}` : ''}`, week || (s.streak > 1 && 'Serie bleibt')].filter(Boolean).join(' · ');
}
const breakBox = (icon, title, text, btns) => `<div class="sec crd hc pz"><div class="pz-b">${art(icon, S.today)}<div><b>${title}</b><small>${text}</small></div></div><div class="pz-f">${btns}</div></div>`;
/** The running and the planned breaks, or the question about a holiday in the calendar. */
function breakCards() {
  const cards = S.breaks.map((b) => {
    const now = b.from <= S.today, [icon, name] = BREAK[b.kind], n = b.to && daysTo(now ? S.today : b.from, b.to), rules = S.habits.filter((h) => h.id in b.habits).map((h) => b.habits[h.id]);
    const own = rules.filter((g) => g !== null).length, off = rules.length - own, what = [own && `${own} mit eigenem Ziel`, off && `${off} in Pause`].filter(Boolean).join(', ');
    const title = !now ? `${name} ab ${dayS(b.from)}` : b.to ? `${name} bis ${dayS(b.to)}` : `${name} seit ${dayIn(b.from)}`;
    const text = [now ? n && (n > 1 ? `noch ${n} Tage` : 'letzter Tag') : b.to ? `${countText(n, 'Tag', 'Tage')} bis ${dayS(b.to)}` : 'ohne Enddatum', what].filter(Boolean).join(' · ');
    return breakBox(icon, title, text, `<button class="btn" data-brk="${b.id}">Ändern</button><button class="btn" data-brkend="${b.id}">${!now ? 'Löschen' : b.kind === 'sick' ? 'Wieder fit' : 'Jetzt beenden'}</button>`);
  });
  const g = S.brkSug;
  if (g && g.to >= S.today && !S.breaks.length) cards.push(breakBox('holiday', `${esc(g.title)} ${g.from > S.today ? `ab ${dayS(g.from)}` : `bis ${dayS(g.to)}`}`, 'Steht in deinem Kalender. Sollen deine Habits so lange lockerer laufen?', '<button class="btn blue" data-brksug="yes">Einrichten</button><button class="btn" data-brksug="no">Nein danke</button>'));
  return cards.join('');
}
/** „Heute pausieren“ for one habit, for sleep the night ahead: 'off' = can rest, 'on' = rests and can be taken back, '' = done, not due today or in a longer break. */
function dayPause(h) {
  const sleep = h.kind === 'sleep', b = HABITS.breakOn?.(h, sleep ? nightOf(S.today, nowHM()) : S.today), s = hst(h);
  if (b?.kind === 'day') return !sleep && h.period === 'day' && s.done ? '' : 'on';
  return b?.goal === null || (!sleep && (habDone(h, s) || (h.days.length && !h.days.includes(isoWeekday(S.today))))) ? '' : 'off';
}
const dayPauseText = (h, is) => (h.kind === 'sleep' ? (is === 'on' ? 'Nächste Nacht doch zählen' : 'Nächste Nacht pausieren') : is === 'on' ? 'Heute doch machen' : 'Heute pausieren');
/** The row right below the name when a habit is opened. */
function dayPauseRow(h) {
  const is = h && dayPause(h);
  return is ? `<button class="ts-list he-pz" data-hpause="${h.id}">${art('flake', S.today)}<span><b>${dayPauseText(h, is)}</b><small>${is === 'on' ? 'Ist gerade pausiert, die Serie bleibt stehen' : 'Keine Erinnerung, die Serie bleibt stehen'}</small></span></button>` : '';
}
/** On the card, to take it back. */
const dayPauseBack = (h) => (dayPause(h) === 'on' ? `<div class="hc-more"><button class="c-chip" data-hpause="${h.id}">${dayPauseText(h, 'on')}</button></div>` : '');
/** The same in the sheet where a number is entered. */
const dayPauseBtn = (h, day) => (day === S.today && dayPause(h) === 'off' ? `<button class="hl-pz" data-hpause="${h.id}">${art('flake', S.today)}Heute pausieren</button>` : '');
function habitPause(id, btn) {
  const on = dayPause(habit(id)) !== 'on';
  return busy(btn, async () => {
    setBreaks(await api(`/habits/${id}/pause`, { method: 'POST', body: { on } }));
    const h = habit(id), when = h.kind === 'sleep' ? 'nächste Nacht' : 'heute';
    closePop(); render(); haptic('medium');
    toast(on ? `${h.name}: ${when} pausiert` : `${h.name} zählt ${when} wieder`, 'Rückgängig', () => habitPause(id));
  });
}
const setBreaks = (r) => { S.breaks = r.breaks; S.habits = r.habits; store.set('stats', null); };
/** Ends the running break: today may still count as a day off, otherwise a good day could cost the streak. */
function breakEnd(b) {
  if (!b) return;
  const name = BREAK[b.kind][1], done = (from, btn) => busy(btn, async () => {
    setBreaks(await api(`/habits/breaks/${b.id}?from=${from}`, { method: 'DELETE' }));
    closePop(); render(); toast(b.from > S.today ? `${name} gelöscht` : breakNow() ? `${BREAK[breakNow().kind][1]} läuft${from === 'today' ? ' weiter' : ' noch heute'}` : 'Ab heute gelten wieder deine normalen Ziele');
  });
  if (b.from > S.today) return confirm(`${name} ab ${dayS(b.from)} löschen?`) && done('today');
  const el = pop(`<div class="hl-h" style="--c:#38b6ff"><span class="hc-ic">${art(BREAK[b.kind][0], S.today)}</span><div><b>${b.kind === 'sick' ? 'Wieder fit?' : `${name} beenden`}</b><small>Ab wann gelten wieder deine normalen Ziele?</small></div></div>
    <div class="hl-foot">${b.to === S.today ? '<button class="btn" data-close>Abbrechen</button>' : '<button class="btn" data-from="tomorrow">Ab morgen</button>'}<button class="btn blue" data-from="today">Ab heute</button></div>`, { wide: true });
  el.classList.add('hl');
  el.addEventListener('click', (e) => { const f = e.target.closest('[data-from]'); if (f) done(f.dataset.from, f); else if (e.target.closest('[data-close]')) closePop(); });
}
/** A lighter goal to start from: three quarters, for sleep the one of the weekend. */
function lessGoal(h) {
  const g = h.goals.at(-1), n = g.goal * .75;
  if (h.kind === 'sleep') return g.we || g.goal + 60;
  if (h.kind === 'check') return Math.max(1, Math.round(g.goal / 2));
  if (h.kind === 'focus') return HAB_MIN.findLast((m) => m <= n) || 5;
  const p = 10 ** Math.max(0, Math.floor(Math.log10(n || 1)) - 1);
  return Math.max(1, Math.round(n / p) * p);
}
/** Kind, days and one rule per habit. b = a break to change, sug = a holiday from the calendar. */
function breakSheet(b, sug) {
  const goalOk = (h) => !(h.kind === 'check' && h.period === 'day') && h.goals.at(-1).goal > 0;
  const start = (h, kind) => (kind === 'pause' || (kind === 'sick' && h.kind === 'check' && h.period === 'day') ? 'normal' : kind === 'holiday' && h.kind !== 'check' && goalOk(h) ? 'goal' : 'pause');
  // falling ill during a holiday starts today with an open end; the holiday goes on afterwards
  const span = (kind) => { const ill = kind === 'sick' && b?.kind !== 'sick', from = b && !(ill && b.from < S.today) ? b.from : sug?.from || S.today; return { from, to: ill ? null : b ? b.to : sug?.to || addDays(from, 6) }; };
  const d = { kind: b?.kind || 'holiday', ...span(b?.kind || 'holiday') }, touched = new Set();
  const rule = Object.fromEntries(S.habits.map((h) => { const v = b?.habits[h.id]; return [h.id, { m: b ? (v === undefined ? 'normal' : v === null ? 'pause' : 'goal') : start(h, d.kind), goal: v || lessGoal(h) }]; }));
  const opts = (list, v, text) => [...new Set([...list, +v])].sort((x, y) => x - y).map((m) => `<option value="${m}" ${m === +v ? 'selected' : ''}>${text(m)}</option>`).join('');
  const goalIn = (h, v) => (h.kind === 'number' ? `<input data-goal="${h.id}" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${typeof v === 'string' ? esc(v) : nfd(v)}" aria-label="${esc(h.name)}: Ziel">`
    : `<select data-goal="${h.id}" aria-label="${esc(h.name)}: Ziel">${h.kind === 'sleep' ? opts(SLEEP_GOALS, v, (m) => goalText(h, m)) : h.kind === 'focus' ? opts(HAB_MIN, v, (m) => goalText(h, m)) : opts([1, 2, 3, 4, 5, 6, 7], v, (m) => goalText(h, m))}</select>`);
  const dayLabel = (x) => (x ? (Math.abs(daysTo(S.today, x) - 1) < 2 ? relShort(x) : dayS(x)) : 'Offen');
  const hint = () => [d.to ? `${countText(daysTo(d.from, d.to), 'Tag', 'Tage')}${sug && d.to === sug.to ? `, aus deinem Kalender: ${esc(sug.title)}` : ''}.` : d.kind === 'sick' ? 'Läuft, bis du auf „Wieder fit“ tippst.' : 'Läuft, bis du es beendest.',
    !(b && b.kind === 'sick') && d.kind === 'sick' && `Du kannst bis zu ${BACK_DAYS} Tage zurück anfangen.`, b && d.from === b.from && b.from < S.today && 'Änderungen an den Habits gelten ab heute.', d.to && '<button data-open>Ohne Enddatum</button>'].filter(Boolean).join(' ');
  const first = addDays(S.today, -BACK_DAYS), day = (k, label) => `<label class="pz-d"><small>${label}</small><b data-day="${k}">${dayLabel(d[k])}</b><input type="date" data-date="${k}" value="${d[k] || ''}" min="${k === 'from' ? (b && b.from < first ? b.from : first) : d.from}" max="${addDays(S.today, 366)}" aria-label="${label}"></label>`;
  const row = (h) => {
    const r = rule[h.id], modes = [['normal', 'Normal'], ...(goalOk(h) ? [['goal', 'Eigenes Ziel']] : []), ['pause', 'Pause']];
    return `<div class="pz-r" data-h="${h.id}"><div>${habArt(h)}<b>${esc(h.name)}</b>${r.m === 'goal' ? `<span class="pz-g">${goalIn(h, r.goal)}</span>` : `<small>${r.m === 'pause' ? 'keine Erinnerung' : 'wie immer'}</small>`}</div>${sheetSeg('m', modes, r.m)}${h.kind === 'sleep' && r.m === 'goal' ? `<div class="ts-hint">Aufstehen wie am Wochenende: ${h.opts.wake_we} Uhr</div>` : ''}</div>`;
  };
  const draw = () => `${sheetHead('Urlaub &amp; Pause', b ? 'Sichern' : 'Fertig')}
    <div class="ts-list"><div class="ts-row stack"><div class="ts-c">${sheetSeg('kind', Object.entries(BREAK).map(([k, [i, l]]) => [k, art(i, S.today) + (k === 'pause' ? 'Anderes' : l)]), d.kind, { cls: ' pz-k' })}</div></div>
      <div class="ts-row stack"><div class="ts-c"><div class="sl-2">${day('from', 'Von')}${day('to', 'Bis')}</div><div class="ts-hint" id="pz-h">${hint()}</div></div></div></div>
    <div class="ts-list">${S.habits.map(row).join('')}</div>
    <div class="pz-n">Pause: keine Erinnerung, Serie und Quote bleiben stehen. Machst du es trotzdem, zählt es.</div>`;
  const el = pop(draw(), { wide: true });
  el.classList.add('ts', 'he');
  const redraw = () => { const y = el.scrollTop; el.innerHTML = draw(); el.scrollTop = y; };
  // only the texts: iOS reports every turn of the wheel, a new field would close it
  const days = () => { for (const k of ['from', 'to']) { $(`[data-day="${k}"]`, el).textContent = dayLabel(d[k]); const f = $(`[data-date="${k}"]`, el); if (f.value !== (d[k] || '')) f.value = d[k] || ''; } $('[data-date="to"]', el).min = d.from; $('#pz-h', el).innerHTML = hint(); };
  el.addEventListener('input', (e) => {
    const { date, goal } = e.target.dataset;
    if (goal) { rule[goal].goal = e.target.value; touched.add(goal); }
    if (!date) return;
    touched.add(date);
    d[date] = e.target.value || (date === 'from' ? S.today : null);
    if (d.to && d.to < d.from) d.to = date === 'from' ? addDays(d.from, 6) : d.from;
    days();
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.goal) { e.preventDefault(); e.target.blur(); } });
  el.addEventListener('click', (e) => {
    const t = (sel) => e.target.closest(sel);
    if (t('[data-close]')) return closePop();
    if (t('[data-open]')) { d.to = null; touched.add('to'); return days(); }
    if (t('[data-kind]')) {
      d.kind = t('[data-kind]').dataset.kind;
      for (const k of ['from', 'to']) if (!touched.has(k)) d[k] = span(d.kind)[k];
      if (d.to && d.to < d.from) d.to = d.from;
      for (const h of S.habits) if (!touched.has(h.id)) rule[h.id].m = start(h, d.kind);
      return redraw();
    }
    if (t('[data-m]')) { const id = t('[data-h]').dataset.h, h = habit(id); rule[id].m = t('[data-m]').dataset.m; touched.add(id); t('[data-h]').outerHTML = row(h); return; }
    if (!t('[data-ok]')) return;
    const habits = Object.fromEntries(Object.entries(rule).filter(([, r]) => r.m !== 'normal').map(([id, r]) => [id, r.m === 'pause' ? null : r.goal]));
    busy(t('[data-ok]'), async () => {
      setBreaks(await api('/habits/breaks', { method: 'POST', body: { id: b?.id, kind: d.kind, from: d.from, to: d.to, habits } }));
      S.brkSug = null; closePop(); render();
      toast(b ? 'Gespeichert' : d.to && d.to < S.today ? 'Nachgetragen' : d.kind === 'sick' ? 'Gute Besserung!' : `${BREAK[d.kind][1]} ist eingetragen`);
    });
  });
}

// ---- create / edit
function habitCats() {
  const m = new Map(HAB_CATS);
  for (const h of S.habits) if (h.category) m.set(h.category, h.color);
  return m;
}
function openHabit(h, preset = null) {
  if (h?.kind === 'sleep') return sleepSheet(h);
  const last = h?.goals.at(-1), today = last ? last.goal : 1; // the usual goal, not the one of a holiday or the weekend
  const d = h ? { ...h, goal: today } : { name: '', icon: '', category: 'Bewegung', color: HAB_CATS[0][1], kind: 'check', period: 'day', goal: 1, unit: '', times: [], days: [], focus_min: null, in_today: true, ...(preset?.preset || {}) };
  if (!h && preset) d.icon = guessIcon(d.name);
  if (d.icon === 'scale' && preset) Object.assign(d, { kind: 'number', unit: 'kg', goal: '' }); // weighing is about the number
  const locked = !!h && (h.run_end || Object.keys(h.log).length > 0);
  let icons = false, newCat = false, drop = true;
  d.sync = h?.opts?.sync || '';
  d.goal_we = last?.we || ''; d.we = !!last?.we;
  const canWe = () => d.kind !== 'check' && d.period === 'day';
  d.widget = h?.opts?.widget !== false;
  d.add = h?.opts?.add; // unset = as name and unit suggest
  const sums = () => adds({ kind: d.kind, name: d.name, unit: d.unit, opts: { add: d.add } });
  const steps = () => !!h && d.kind === 'number' && d.period === 'day' && (canHealth() || healthOn()) && /schritt|steps/i.test(d.name + d.unit); // the only number Health is asked for
  const icon = () => d.icon || guessIcon(d.name) || 'habits';
  const minBare = (id, v) => minSel(id, v).replace(/^<span[^>]*>|<\/span>$/g, '').replace(' class="field"', '');
  const minSel = (id, v, none) => `<span class="ts-pick2"><select class="field" id="${id}" aria-label="Minuten">${none ? `<option value="">${none}</option>` : ''}${[...new Set([...HAB_MIN, ...(v ? [+v] : [])])].sort((a, b) => a - b).map((m) => `<option value="${m}" ${+v === m ? 'selected' : ''}>${m} Min.</option>`).join('')}</select></span>`;
  const timeChips = () => d.times.map((t) => `<span class="c-chip on">${ic('bell')}${t}<button class="iconbtn" data-tdel="${t}" aria-label="${t} entfernen">${ic('x', 'width:13px;height:13px')}</button></span>`).join('');
  const catChips = () => {
    const cats = habitCats();
    if (d.category && !cats.has(d.category)) cats.set(d.category, d.color);
    return [...cats].map(([n, c]) => `<button class="c-chip cat${n === d.category ? ' on' : ''}" style="--c:${esc(c)}" data-cat="${esc(n)}" data-col="${esc(c)}"><i></i>${esc(n)}</button>`).join('') + (newCat ? '<input class="field he-new" id="he-cat" maxlength="30" placeholder="Name" autocomplete="off" enterkeyhint="done">' : '<button class="c-chip add" data-newcat>+ Neue</button>');
  };
  const every = () => d.kind === 'check' && +d.goal === 7, weekdays = () => (d.days.length || !every() ? d.days : [1, 2, 3, 4, 5, 6, 7]); // seven days are stored as none
  const daysHint = () => {
    const n = weekdays().length, g = +d.goal;
    if (!n) return 'Keiner gewählt = egal, an welchen Tagen.';
    if (n === 7) return 'Jeden Tag.';
    return [d.kind === 'check' && g < n && `Du hast ${n} Tage gewählt, das Ziel ist aber nur ${g}× pro Woche.`, `Nur ${n === 1 ? 'an diesem Tag' : 'an diesen Tagen'} ${d.in_today ? 'steht er in „Heute“ und erinnert dich' : 'wirst du erinnert'}.`].filter(Boolean).join(' ');
  };
  const draw = () => {
    const week = d.period === 'week';
    const num = (v) => (typeof v === 'string' ? esc(v) : v ? nfd(v) : '');
    const goalRow = canWe() && d.we ? sheetRow('target', 'Tagesziel', d.kind === 'focus' ? sheetPair(minBare('he-min', d.goal > 1 ? d.goal : 10), minBare('he-minwe', d.goal_we)) : `${sheetPair(`<input id="he-goal" inputmode="decimal" autocomplete="off" value="${num(d.goal)}" placeholder="ohne">`, `<input id="he-goalwe" inputmode="decimal" autocomplete="off" value="${num(d.goal_we)}" placeholder="wie sonst">`)}<div class="he-goal he-u"><small>Einheit</small><input class="field" id="he-unit" autocomplete="off" maxlength="20" value="${esc(d.unit)}" placeholder="z. B. ml"></div>`)
      : d.kind === 'number' ? sheetRow('target', week ? 'Wochenziel' : 'Tagesziel', `<div class="he-goal"><input class="field" id="he-goal" inputmode="decimal" autocomplete="off" value="${typeof d.goal === 'string' ? esc(d.goal) : d.goal ? nfd(d.goal) : ''}" placeholder="ohne"><input class="field" id="he-unit" autocomplete="off" maxlength="20" value="${esc(d.unit)}" placeholder="Einheit"></div>`, false)
      : d.kind === 'focus' ? sheetRow('target', week ? 'Wochenziel' : 'Tagesziel', minSel('he-min', d.goal > 1 ? d.goal : 10), false)
        : week ? sheetRow('target', 'Wie oft pro Woche?', `<div class="ts-chips he-n">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button class="c-chip${+d.goal === n ? ' on' : ''}" data-n="${n}">${n}×</button>`).join('')}</div>`) : '';
    return `${sheetHead(h ? 'Habit bearbeiten' : 'Neuer Habit', h ? 'Sichern' : 'Fertig')}
    <div class="ts-list he-name" style="--c:${esc(d.color)}"><button class="hc-ic" data-icons aria-label="Icon wählen">${art(icon(), S.today)}</button><input id="he-name" value="${esc(d.name)}" placeholder="z. B. Schritte" maxlength="60" autocomplete="off" enterkeyhint="done"><button class="he-ich" data-icons>Icon</button></div>
    ${dayPauseRow(h)}
    ${icons ? `<div class="ts-list he-icons">${HAB_ICONS.map((k) => `<button class="${k === icon() ? 'on' : ''}" data-icon="${k}" aria-label="${k}">${art(k, S.today)}</button>`).join('')}</div>` : ''}
    <div class="ts-list">
      ${sheetRow('tag', 'Kategorie', `<div class="ts-chips" id="he-cats">${catChips()}</div>`)}
      ${sheetRow('clip', 'Was zählt?', sheetSeg('kind', [['check', 'Abhaken'], ['number', 'Zahl'], ['focus', 'Fokuszeit'], ...(!h && !preset && !S.habits.some((x) => x.kind === 'sleep') ? [['sleep', 'Schlaf']] : [])], d.kind, { lock: locked }))}
      ${sheetRow('repeat', 'Wie oft?', sheetSeg('period', [['day', 'Täglich'], ['week', 'Wöchentlich']], d.period, { lock: locked }) + (locked ? '<div class="ts-hint">Art und Rhythmus stehen fest, sobald es Einträge gibt.</div>' : ''))}
      ${goalRow}${d.kind === 'number' && !steps() ? `${sheetRow('glass', 'Einträge zusammenzählen', sheetTgl('add', sums(), 'Einträge zusammenzählen'), false)}<div class="ts-row he-hint"><div class="ts-hint">${sums() ? 'Jeder Eintrag kommt dazu, wie bei Gläsern Wasser.' : 'Du trägst den ganzen Stand ein, wie bei Schritten.'}</div></div>` : ''}${canWe() ? sheetRow('sunrise', 'Am Wochenende anders', sheetTgl('we', d.we, 'Am Wochenende anders'), false) : ''}${week ? sheetRow('upcoming', 'An welchen Tagen?', `<div class="he-days">${WD.slice(1).map((w, i) => { const on = weekdays().includes(i + 1); return `<button class="${on ? 'on' : ''}" data-wday="${i + 1}" aria-pressed="${on}">${w}</button>`; }).join('')}</div><div class="ts-hint">${daysHint()}</div>`) : ''}${h && d.kind !== 'check' ? `<div class="ts-row he-hint"><div class="ts-hint">Ein neues Ziel gilt ab ${d.period === 'week' ? 'dieser Woche' : 'heute'}, Vergangenes bleibt.</div></div>` : ''}
    </div>
    <div class="ts-list">
      ${sheetRow('bell', 'Erinnern', `<div class="ts-chips">${timeChips()}<label class="c-chip add ts-pick" id="he-tadd"><span>+ Uhrzeit</span><input type="time" id="he-time" aria-label="Uhrzeit hinzufügen"></label></div>
      <div class="ts-hint">Nur solange das Ziel offen ist. Danach ist Ruhe.</div>`)}
      ${steps() ? `${sheetRow('heart', 'Mit Health abgleichen', `<span class="ts-pick2"><select class="field" id="he-sync" aria-label="Mit Health abgleichen"><option value="">Aus</option>${[...new Set([...HEALTH_AT, ...(d.sync ? [d.sync] : [])])].sort().map((t) => `<option ${t === d.sync ? 'selected' : ''}>${t}</option>`).join('')}</select></span>`, false)}<div class="ts-row he-hint"><div class="ts-hint">${healthOn() ? '' : 'Health ist noch nicht verbunden (Einstellungen → Apple Health). '}Hat deine Uhr mehr gezählt, wird dein Stand erhöht und das Ziel abgehakt. Gesenkt wird er nie.</div></div>` : ''}
      ${d.kind === 'focus' ? '' : sheetRow('focus', 'Fokuszeit', minSel('he-fmin', d.focus_min, 'Aus'), false)}
      ${sheetRow('today', 'In „Heute“ zeigen', sheetTgl('today', d.in_today, 'In Heute zeigen'), false)}
      ${d.in_today ? sheetRow('overview', 'Im Heute-Widget zeigen', sheetTgl('widget', d.widget, 'Im Heute-Widget zeigen'), false) : ''}
      ${preset?.tasks?.length ? sheetRow('clip', 'Todo danach löschen', sheetTgl('drop', drop, 'Todo danach löschen'), false) : ''}
    </div>
    ${h ? `<div class="ts-foot">${S.habits.indexOf(habit(h.id)) > 0 ? `<button class="btn" data-up>${ic('up')}Nach oben</button>` : ''}<button class="btn danger" data-del>${ic('trash')}Löschen</button></div>` : ''}`;
  };
  const el = pop(draw(), { wide: true });
  el.classList.add('ts', 'he');
  const keep = () => {
    d.name = $('#he-name', el).value;
    if ($('#he-goal', el)) { d.goal = $('#he-goal', el).value.trim(); d.unit = $('#he-unit', el).value.trim(); }
    if ($('#he-min', el)) d.goal = +$('#he-min', el).value;
    if ($('#he-goalwe, #he-minwe', el)) d.goal_we = $('#he-goalwe, #he-minwe', el).value.trim();
    if ($('#he-sync', el)) d.sync = $('#he-sync', el).value;
    if ($('#he-fmin', el)) d.focus_min = +$('#he-fmin', el).value || null;
  };
  const redraw = () => { const y = el.scrollTop; el.innerHTML = draw(); bind(); el.scrollTop = y; };
  const addCat = () => {
    const n = $('#he-cat', el)?.value.trim();
    newCat = false;
    if (n) { const cats = habitCats(), used = new Set(cats.values()), same = [...cats.keys()].find((k) => k.toLowerCase() === n.toLowerCase()); d.category = same || n; d.color = same ? cats.get(same) : HAB_MORE.find((c) => !used.has(c)) || HAB_MORE[cats.size % HAB_MORE.length]; }
  };
  const bind = () => {
    $('#he-name', el).addEventListener('input', (e) => { d.name = e.target.value; if (!d.icon) $('.he-name .hc-ic', el).innerHTML = art(icon(), S.today); });
    const time = $('#he-time', el), add = $('#he-tadd', el);
    // iOS reports every turn of the wheel: the chosen time shows on the button and counts once the field is left
    time.addEventListener('input', () => { add.classList.toggle('on', !!time.value); $('span', add).textContent = time.value.slice(0, 5) || '+ Uhrzeit'; });
    time.addEventListener('blur', addTime);
  };
  const addTime = () => {
    const time = $('#he-time', el), add = $('#he-tadd', el), t = time.value.slice(0, 5);
    if (!t) return;
    time.value = '';
    add.classList.remove('on');
    $('span', add).textContent = '+ Uhrzeit';
    d.times = [...new Set([...d.times, t])].sort().slice(0, 8);
    while (add.previousSibling) add.previousSibling.remove();
    add.insertAdjacentHTML('beforebegin', timeChips());
  };
  const catDone = () => {
    if (!newCat) return;
    addCat(); // at once, the tap that took the focus away may redraw the sheet
    setTimeout(() => {
      if (!el.isConnected || newCat) return;
      $('#he-cats', el).innerHTML = catChips();
      $('.he-name', el).style.setProperty('--c', d.color);
    });
  };
  const save = (btn) => {
    keep();
    addTime();
    if (newCat) addCat();
    if (!d.name.trim()) { redraw(); $('#he-name', el).focus(); return toast('Bitte einen Namen eingeben'); }
    const body = { name: d.name.trim(), icon: icon(), category: d.category, color: d.color, kind: d.kind, period: d.period, goal: d.kind === 'check' && d.period === 'day' ? 1 : d.goal, ...(canWe() && { goal_we: d.we && d.goal_we ? d.goal_we : null }), unit: d.kind === 'number' ? d.unit : '', times: d.times, days: d.period === 'week' ? d.days : [], focus_min: d.kind === 'focus' ? null : d.focus_min, in_today: d.in_today, opts: { widget: d.widget, ...(d.kind === 'number' && d.add !== undefined && { add: d.add }), ...(steps() && { sync: d.sync }) } };
    return busy(btn, async () => {
      putHabit(await api(h ? '/habits/' + h.id : '/habits', { method: h ? 'PATCH' : 'POST', body }));
      if (preset) {
        S.habSug = null; sugAt = 0;
        if (drop) for (const id of preset.tasks) await deleteTask(id);
      }
      closePop(); render(); toast(h ? 'Gespeichert' : `${body.name} ist dabei`);
    });
  };
  bind();
  el.addEventListener('focusout', (e) => { if (e.target.id === 'he-cat') catDone(); });
  if (!h && !preset) $('#he-name', el).focus();
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); e.target.blur(); } });
  el.addEventListener('click', async (e) => {
    const t = (sel) => e.target.closest(sel);
    if (t('[data-close]')) return closePop();
    if (t('[data-ok]')) return save(t('[data-ok]'));
    if (t('.ts-row input, .ts-row select, #he-name')) return;
    keep();
    if (t('[data-icon]')) { d.icon = t('[data-icon]').dataset.icon; icons = false; return redraw(); }
    if (t('[data-icons]')) { icons = !icons; return redraw(); }
    if (t('[data-cat]')) { d.category = t('[data-cat]').dataset.cat; d.color = t('[data-cat]').dataset.col; return redraw(); }
    if (t('[data-newcat]')) { newCat = true; redraw(); return $('#he-cat', el).focus(); }
    if (t('[data-kind]')) { const k = t('[data-kind]').dataset.kind; if (k === 'sleep') { closePop(); return sleepSheet(null); } if (k !== d.kind) { d.kind = k; d.goal = k === 'focus' ? 10 : k === 'number' ? '' : d.days.length || 1; } return redraw(); }
    if (t('[data-period]')) { d.period = t('[data-period]').dataset.period; if (d.kind === 'check') d.goal = d.period === 'week' ? Math.max(1, d.goal || 1) : 1; return redraw(); }
    if (t('[data-n]')) { d.goal = +t('[data-n]').dataset.n; if (d.goal > d.days.length) d.days = []; return redraw(); } // more often than on the chosen days
    if (t('[data-tdel]')) { d.times = d.times.filter((x) => x !== t('[data-tdel]').dataset.tdel); return redraw(); }
    if (t('[data-wday]')) { const n = +t('[data-wday]').dataset.wday, cur = weekdays(); d.days = cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n].sort(); if (d.kind === 'check') d.goal = d.days.length || 1; return redraw(); }
    if (t('[data-tog]')) { const k = t('[data-tog]').dataset.tog; if (k === 'today') { d.in_today = !d.in_today; return redraw(); } if (k === 'we') { d.we = !d.we; if (d.we && !d.goal_we) d.goal_we = lessGoal({ ...d, goals: [{ goal: typeof d.goal === 'number' ? d.goal : numOf(d.goal) || 0 }] }); return redraw(); } if (k === 'add') { d.add = !sums(); return redraw(); } if (k === 'widget') d.widget = !d.widget; else drop = !drop; const b = t('[data-tog]'); return flip(b, !b.classList.contains('on')); }
    if (t('[data-up]')) { if (await habitUp(h)) redraw(); return; }
    if (t('[data-del]')) habitDelete(h);
  });
}
async function habitUp(h) {
  const ids = S.habits.map((x) => x.id), i = ids.indexOf(h.id);
  // past the next habit of the same kind of list (daily or weekly), otherwise nothing would move on the page
  let j = i - 1; while (j > 0 && habit(ids[j]).period !== h.period) j--;
  ids.splice(i, 1); ids.splice(Math.max(0, j), 0, h.id);
  try { S.habits = (await api('/habits/order', { method: 'POST', body: { ids } })).habits; haptic('select'); render(); return true; } catch (err) { oops(err); return false; }
}
async function habitDelete(h) {
  if (!confirm(`„${h.name}“ mit Verlauf löschen?`)) return;
  try { await api('/habits/' + h.id, { method: 'DELETE' }); } catch (err) { return oops(err); }
  closePop(); S.habits = S.habits.filter((x) => x.id !== h.id); render();
  toast(`${h.name} gelöscht`, 'Rückgängig', async () => { try { await api('/habits/' + h.id, { method: 'PATCH', body: { archived: false } }); refresh(); } catch (err) { oops(err); } });
}
/** Clicks on habits (page and „Heute“). Returns true when handled. */
function habitClick(el) {
  const hit = (a) => el.closest(`[data-${a}]`)?.dataset;
  let x;
  if ((x = hit('hab'))) { habitTap(x.hab); return true; }
  if ((x = hit('hfocus'))) { habitFocus(x.hfocus); return true; }
  if ((x = hit('hpause'))) { habitPause(x.hpause, el.closest('[data-hpause]')); return true; }
  if ((x = hit('hadd'))) { const [id, n] = x.hadd.split('|'); habitAdd(id, +n); return true; }
  if ((x = hit('shab'))) { statsHab = x.shab; drawStats(); return true; }
  if (el.closest('[data-health]')) { connectHealth(); return true; }
  if (hit('hnew')) { openHabit(null); return true; }
  if ((x = hit('brk'))) { const b = S.breaks.find((y) => y.id === x.brk); breakSheet(b, b ? null : S.brkSug); return true; }
  if ((x = hit('brkend'))) { breakEnd(S.breaks.find((y) => y.id === x.brkend)); return true; }
  if ((x = hit('brksug'))) {
    const g = S.brkSug;
    if (x.brksug === 'yes') breakSheet(null, g);
    else { S.brkSug = null; render(); api('/habits/suggestion?key=' + encodeURIComponent(g.key), { method: 'DELETE' }).catch(oops); }
    return true;
  }
  if ((x = hit('hedit'))) { openHabit(habit(x.hedit)); return true; }
  if ((x = hit('hday'))) {
    const [id, day] = x.hday.split('|'), h = habit(id);
    if (h.period === 'week') openHabitWeek(h, day);
    else if (h.kind === 'sleep') openNight(h, day);
    else if (h.kind === 'check') habitLog(id, h.log[day]?.[0] ? 0 : 1, day);
    else openHabitLog(h, day);
    return true;
  }
  if ((x = hit('hsug'))) {
    const s = S.habSug;
    if (x.hsug === 'yes') openHabit(null, s);
    else { S.habSug = null; render(); api('/habits/suggestion?key=' + encodeURIComponent(s.key), { method: 'DELETE' }).catch(oops); }
    return true;
  }
  return false;
}

// ---- habits on the statistics page
let statsHab = 'month';
const hhmmOf = (sec) => { const m = Math.round(sec / 60); return m < 60 ? [String(m), 'Min.'] : [`${Math.floor(m / 60)}:${pad2(m % 60)}`, 'Std.']; };
/** Months of the selected range, oldest first (at most two years). */
function habMonths(st, from) {
  const cur = st.today.slice(0, 7), out = [];
  let ym = statsHab === 'year' ? st.today.slice(0, 4) + '-01' : [from.slice(0, 7), addDays(st.today, -700).slice(0, 7)].sort()[1];
  for (; ym <= cur; ym = ymNext(ym)) out.push(ym);
  return out;
}
const monthEnd = (ym) => addDays(ymNext(ym) + '-01', -1);
/** Periods that belong to a month; a week belongs to the month of its Thursday. */
const inYm = (h, ym) => (p) => (h.period === 'week' ? addDays(p.start, 3) : p.start).startsWith(ym);
const habLine = (text) => `<div class="hs-ax">${text.map((t) => `<span>${t}</span>`).join('')}</div>`;
function habStrip(h, st, ym) {
  const n = +monthEnd(ym).slice(8);
  return `<div class="hs-d">${Array.from({ length: n }, (_, i) => {
    const d = `${ym}-${pad2(i + 1)}`, p = periodState(h, d);
    const cls = p.done ? 'on' : d > st.today || d < h.start_day ? '' : p.pause ? 'ice' : d === st.today ? 'now' : 'miss';
    return `<i class="${cls}" title="${fmtDate(d)}: ${p.done ? 'geschafft' : cls === 'miss' ? 'verpasst' : cls === 'ice' ? 'Pause' : 'offen'}${h.kind !== 'check' && p.value ? ` (${habVal(h, p.value)})` : ''}"></i>`;
  }).join('')}</div>`;
}
/** Quota per month as columns. */
function habMonthBars(h, st, months) {
  return `<div class="hs-m">${months.map((ym) => {
    const ps = countedPeriods(h, ym + '-01', monthEnd(ym), st.today).filter(inYm(h, ym)), q = ps.length ? ps.filter((p) => p.done).length / ps.length : 0;
    return `<div class="${ym < h.start_day.slice(0, 7) ? 'off' : ''}" title="${ymName(ym)} ${ym.slice(0, 4)}: ${ps.length ? `${Math.round(q * 100)} %` : 'keine Einträge'}"><u><i style="height:${q * 100}%"></i></u><span>${months.length > 12 ? MON_S[+ym.slice(5) - 1][0] : MON_S[+ym.slice(5) - 1]}</span></div>`;
  }).join('')}</div>`;
}
/** Series for the chart of a number habit: days (or weeks) of the month, otherwise the average per month. */
function habSeries(h, st, months) {
  if (statsHab !== 'month') {
    return months.map((ym) => {
      const ps = countedPeriods(h, ym + '-01', monthEnd(ym), st.today).filter(inYm(h, ym)).filter((p) => p.value);
      return { label: MON_S[+ym.slice(5) - 1], tip: `${ymName(ym)} ${ym.slice(0, 4)}`, n: short(mean(ps, (p) => p.value)), goal: goalOn(h, monthEnd(ym)), pre: 'Ø ' };
    });
  }
  const ym = st.today.slice(0, 7), out = [];
  if (h.period === 'week') { for (let s = weekStart(ym + '-01'); s <= st.today; s = addDays(s, 7)) if (inYm(h, ym)({ start: s })) { const p = periodState(h, s); out.push({ label: 'KW' + isoWeek(s), tip: 'KW ' + isoWeek(s), n: p.value, goal: p.goal }); } return out; }
  for (let d = ym + '-01'; d <= monthEnd(ym); d = addDays(d, 1)) { const p = periodState(h, d); out.push({ label: String(+d.slice(8)), tip: fmtDate(d), n: p.value, goal: p.goal }); }
  return out;
}
/** Which number habits get a chart of their own; weekly ones with a goal already have bars in the list. */
const habCharts = (st) => (st.habits || []).filter((h) => ['number', 'sleep'].includes(h.kind) && Object.keys(h.log).length && (h.period === 'day' || !goalOn(h, st.today) || statsHab !== 'month'));
function habitStatsHtml(st) {
  const ym = st.today.slice(0, 7), y = st.today.slice(0, 4), list = st.habits || [];
  if (!list.length) return '';
  const from = statsHab === 'month' ? ym + '-01' : statsHab === 'year' ? y + '-01-01' : '2000-01-01', inRange = (d) => d >= from;
  let n = 0, ok = 0, best = null, focus = 0, rows = '', strips = 0;
  const months = habMonths(st, list.reduce((a, h) => (h.start_day < a ? h.start_day : a), st.today));
  for (const h of list) {
    const ps = countedPeriods(h, from, st.today, st.today).filter((p) => statsHab !== 'month' || inYm(h, ym)(p)), good = ps.filter((p) => p.done), week = h.period === 'week';
    n += ps.length; ok += good.length;
    const b = runs(h, good.map((p) => p.start)).best, len = b * (week ? 7 : 1);
    if (b && len > (best?.len || 0)) best = { len, b, h };
    focus += Object.entries(h.focus || {}).reduce((a, [d, s]) => a + (inRange(d) ? s : 0), 0);
    const goal = goalOn(h, st.today);
    const every = h.kind === 'sleep' ? `${hm(h.goals.at(-1).goal)} h pro Nacht` : h.kind === 'number' ? (goal ? `${nfd(goal)} ${week ? 'pro Woche' : 'am Tag'}` : week ? 'wöchentlich' : 'täglich') : h.kind === 'focus' ? `${goal} Min. ${week ? 'pro Woche' : 'am Tag'}` : week ? `${goal}× pro Woche` : 'täglich';
    const quota = week ? 'Wochen' : ps.length ? `${Math.round((good.length / ps.length) * 100)} %` : '';
    let body;
    if (statsHab !== 'month') body = habMonthBars(h, st, months);
    else if (!week) { body = habStrip(h, st, ym); strips++; }
    else {
      const weeks = []; for (let s = weekStart(ym + '-01'); s <= st.today; s = addDays(s, 7)) if (inYm(h, ym)({ start: s })) weeks.push({ ...periodState(h, s), current: s === weekStart(st.today) });
      body = weeks.length && goal ? habitBars(h, weeks) : '';
    }
    rows += `<div class="hs" style="--c:${esc(h.color)}"><div class="hs-h">${habArt(h)}<b>${esc(h.name)}</b><small>${every}</small><span>${ps.length ? `<b>${good.length}/${ps.length}</b> ${quota}` : `seit ${dMon(h.start_day)}`}</span></div>${body}</div>`;
    if (strips && !week && list.filter((x) => x.period === 'day').at(-1) === h && statsHab === 'month') rows += habLine([dMon(ym + '-01'), `${+monthEnd(ym).slice(8)}.`]);
  }
  const kpi = (v, u, l) => `<div class="kpi"><div class="k-n">${v}${u ? `<small> ${u}</small>` : ''}</div><div class="k-r">${l}</div></div>`;
  const kpis = [kpi(n ? Math.round((ok / n) * 100) : '–', n ? '%' : '', 'geschafft'), kpi(best?.b || 0, best?.h.period === 'week' ? (best.b === 1 ? 'Woche' : 'Wochen') : best?.b === 1 ? 'Tag' : 'Tage', `beste Serie${best ? ` · ${esc(best.h.name)}` : ''}`), ...(focus ? [kpi(...hhmmOf(focus), 'Fokus für Habits')] : [])];
  const charts = habCharts(st).map((h) => {
    const s = habSeries(h, st, months).filter((x) => x.n), top = s.reduce((a, x) => (x.n > (a?.n || 0) ? x : a), null), avg = short(mean(s));
    return s.length ? `<div class="r-h fp-h">${esc(h.name)} ${statsHab !== 'month' ? 'pro Monat' : h.period === 'week' ? 'pro Woche' : h.kind === 'sleep' ? 'pro Nacht' : 'pro Tag'}</div><div class="chart" data-hchart="${h.id}" style="--c:${esc(h.color)}"></div><div class="hc-note"><span>Ø ${habVal(h, avg)}</span><span>${h.kind === 'sleep' ? 'Längste' : 'Spitze'}: ${esc(top.tip.split(', ').at(-1))} (${habVal(h, top.n)})</span></div>` : '';
  }).join('');
  return `<div class="sec crd st"><div class="sec-h">${art('habits', S.today)}Habits<span class="meta">${countText(list.length, 'Habit', 'Habits')}</span></div>
    <div class="seg">${[['month', ymName(ym)], ['year', y], ['all', 'Gesamt']].map(([k, l]) => `<button class="${statsHab === k ? 'on' : ''}" data-shab="${k}">${l}</button>`).join('')}</div>
    <div class="kpis hs-k${kpis.length === 2 ? ' k2' : ''}">${kpis.join('')}</div>${rows}${charts}</div>`;
}
function mountHabitCharts(st) {
  const months = habMonths(st, (st.habits || []).reduce((a, h) => (h.start_day < a ? h.start_day : a), st.today));
  for (const h of habCharts(st)) {
    const sleep = h.kind === 'sleep', u = sleep ? 'Std.' : habUnit(h), s = habSeries(h, st, months).map((x) => ({ ...x, n: sleep ? x.n / 60 : x.n, low: x.goal > 0 && x.n < x.goal, lbl: `<b>${x.pre || ''}${habVal(h, x.n)}</b>${u ? ' ' + esc(u) : ''}` })), goal = sleep ? h.goals.at(-1).goal / 60 : goalOn(h, st.today);
    mountChart($(`[data-hchart="${h.id}"]`), s, { height: 150, avg: false, highlight: false, goal, goalText: sleep ? hm(goal * 60) : goal ? goalShort(h, goal) : '', line: !goal, aria: `${h.name}: Verlauf`, ...(sleep && { fmt: (n) => hm(n * 60) }) });
  }
}
/** Page in the monthly Wrapped. */
function habitSlides(w) {
  const h = w.habits;
  if (!h) return [];
  const n = h.number, days = (x) => (x.period === 'week' ? 'Wochen' : 'Tagen'), total = h.list.reduce((a, x) => a + x.done, 0), [ft, fu] = hhmmOf(h.focus_seconds || 0);
  const shoe = /schritt/i.test(n?.name || '') ? ' 👟' : ' 🎯';
  const tiles = [h.best && `<div><b>${h.best.n}</b><span>${h.best.unit} am Stück<br>${esc(h.best.name)}, deine längste Serie</span></div>`, h.focus_seconds >= 60 && `<div><b>${ft}</b><span>${fu === 'Std.' ? 'Stunden' : 'Minuten'} Fokus<br>${h.focus_name ? `vor allem ${esc(h.focus_name)}` : 'für deine Habits'}</span></div>`].filter(Boolean);
  return [{ bg: w.focus || !w.type ? 'teal' : 'indigo', html: `<div class="w-kicker">Deine Habits</div><div class="w-num mid" data-count="${n ? Math.round(n.total) : total}">0</div><div class="w-sub">${n ? esc(n.unit || n.name) : `Mal ${total === 1 ? 'ein Ziel' : 'dein Ziel'} geschafft`} im ${esc(w.name)}</div>
    ${n && n.done ? `<div class="w-pill">An ${n.done} ${n.done === 1 ? days(n).slice(0, -1).replace('Woch', 'Woche') : days(n)} das Ziel geknackt${shoe}</div>` : ''}
    <div class="w-bars">${h.list.slice(0, 5).map((x) => `<div class="w-bar"><span>${esc(x.name)}</span><b style="--w:${Math.max(3, (x.done / x.n) * 100)}%"></b><em>${x.done} von ${x.n}${x.period === 'week' ? ' Wochen' : ''}</em></div>`).join('')}</div>${tiles.length ? `<div class="w-grid w-hab">${tiles.join('')}</div>` : ''}` }];
}

// ---------------------------------------------------------------- omnibar: search and add in one bar at the bottom
const OMNI = { items: [], active: -1 };
function omniInit() {
  $('#omni').innerHTML = `<div class="omni-wrap"><div class="omni-panel" id="omni-panel" hidden></div>
    <div class="omni-bar">${ic('search')}<input id="omni-in" placeholder="Suchen oder neue Aufgabe" autocomplete="off" enterkeyhint="done" aria-label="Suchen oder neue Aufgabe">
      <button class="omni-btn" id="omni-x" aria-label="Eingabe leeren" hidden>${ic('x')}</button>
      ${SR ? `<button class="omni-btn" id="omni-mic" aria-label="Spracheingabe">${ic('mic')}</button>` : ''}
      <button class="omni-add" id="omni-add" aria-label="Neue Aufgabe">${ic('plus')}</button></div></div>`;
  const omni = $('#omni'), inp = $('#omni-in'), panel = $('#omni-panel');
  const mark = () => $$('[data-oi]', panel).forEach((b, i) => b.classList.toggle('on', i === OMNI.active));
  inp.addEventListener('input', () => { OMNI.active = -1; omniRender(); });
  const setOpen = (on) => { omni.classList.toggle('open', on); document.documentElement.classList.toggle('omni-open', on); };
  inp.addEventListener('focus', () => { setOpen(true); omniRender(); });
  inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) { setOpen(false); omniRender(); } }, 120));
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!OMNI.items.length) return;
      e.preventDefault();
      const n = OMNI.items.length;
      OMNI.active = (OMNI.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      mark();
      $$('[data-oi]', panel)[OMNI.active]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      if (!inp.value.trim()) return inp.blur();
      omniActivate(OMNI.active, { keep: true });
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      if (inp.value) { inp.value = ''; omniRender(); } else inp.blur();
    }
  });
  omni.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // keep focus in the field
  $('#omni-x').addEventListener('click', () => { inp.value = ''; OMNI.active = -1; inp.focus(); omniRender(); });
  $('#omni-add').addEventListener('click', () => { if (inp.value.trim()) omniActivate(OMNI.items.length - 1); else inp.focus(); });
  panel.addEventListener('click', (e) => { const b = e.target.closest('[data-oi]'); if (b) omniActivate(Number(b.dataset.oi)); });
  if (SR) bindMic($('#omni-mic'), inp, () => { OMNI.active = -1; omniRender(); });
  document.addEventListener('pointerdown', (e) => { if (document.activeElement === inp && !e.target.closest('#omni')) inp.blur(); });
  // iPhone/iPad: keep the bar above the on-screen keyboard
  const vv = window.visualViewport;
  if (vv) {
    const root = document.documentElement;
    const upd = () => {
      const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      root.style.setProperty('--kb', kb + 'px');
      root.style.setProperty('--vvh', Math.round(vv.height) + 'px');
      root.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
      root.classList.toggle('kb', kb > 60);
      const under = kb > 60 && noteTyping() ? document.activeElement.getBoundingClientRect().bottom + 16 - vv.offsetTop - vv.height : 0;
      if (under > 0) $('#main').scrollTop += under; // the line that is written on stays above the keyboard
    };
    vv.addEventListener('resize', upd);
    vv.addEventListener('scroll', upd);
    upd();
  }
}
function hl(text, words) {
  words = words.filter((w) => w.length > 1);
  if (!words.length) return esc(text);
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(re).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
}
function whenText(w) {
  return w === 'today' ? 'Heute' : w === 'evening' ? 'Heute Abend' : DATE_RE.test(w || '') ? relShort(w) : '';
}
/** Notes that match: the loaded ones at once, older ones as soon as the server has answered. */
function foundNotes(raw, words) {
  if (raw.length < 2) return [];
  const key = words.join(' '), hit = (n) => NOTES.noteHit(n, words, n.under ? { text: n.under } : n.parent && noteById(n.parent));
  if (OMNI.key !== key) {
    Object.assign(OMNI, { key, found: (OMNI.found || []).filter(hit) });
    clearTimeout(OMNI.timer);
    OMNI.timer = setTimeout(() => api('/notes?q=' + encodeURIComponent(key)).then(({ notes }) => {
      if (OMNI.key !== key) return;
      const news = notes.some((n) => !noteById(n.id));
      OMNI.found = notes;
      if (news) omniRender();
    }, () => {}), 250);
  }
  const all = new Map([...OMNI.found, ...NT.old.values(), ...S.notes].map((n) => [n.id, n]));
  return [...all.values()].filter(hit).sort((a, b) => openNote(b) - openNote(a) || b.day.localeCompare(a.day)).slice(0, 8);
}
/** A line on a page of its own shows the line above it and where the words are. */
function foundNote(n, words) {
  const up = n.under || (n.parent && noteById(n.parent)?.text), first = Math.min(...words.map((w) => n.text.toLowerCase().indexOf(w)).filter((i) => i >= 0), n.text.length), at = first > 40 && first < n.text.length ? n.text.lastIndexOf(' ', first - 20) + 1 : 0;
  const bits = [esc(relShort(n.day)), n.who === 'claude' && 'Claude', n.status !== 'open' && ({ done: 'erledigt', dropped: 'verworfen' }[n.status] || 'umgewandelt'), up && `darin: „${at ? '… ' : ''}${hl(n.text.slice(at, at + 90), words)}${n.text.length > at + 90 ? ' …' : ''}“`].filter(Boolean);
  return `<span class="t">${hl(up || n.text, words)}${(n.labels || []).map((l) => ` <span class="ntag" style="--c:${esc(labelColor(l))}">${hl(l, words)}</span>`).join('')}</span><span class="m">${bits.join('<span class="dot">·</span>')}</span>`;
}
function omniRender() {
  const inp = $('#omni-in'), panel = $('#omni-panel');
  if (!inp) return;
  const raw = inp.value.trim();
  $('#omni-x').hidden = !raw;
  if (document.activeElement !== inp) { panel.hidden = true; return; }
  const d = defaultsFor();
  const target = [whenText(d.when), d.project_id ? projectPath(d.project_id) : '', ...(d.labels || []).map((l) => '@' + l)].filter(Boolean);
  if (!raw) {
    OMNI.items = [];
    panel.innerHTML = `<div class="omni-hint"><div><b>Suchen:</b> einfach lostippen</div><div><b>Neue Aufgabe:</b> Text eingeben, dann ↵ oder ${ic('plus')}</div>
      <div class="ex">z. B. „Zahnarzt morgen 15 Uhr p1 #Privat @telefon“</div>${target.length ? `<div class="ex">Landet in: ${esc(target.join(' · '))}</div>` : ''}</div>`;
    panel.hidden = false;
    return;
  }
  const words = raw.toLowerCase().split(/\s+/).filter(Boolean);
  const has = (str) => words.every((w) => str.toLowerCase().includes(w));
  const lists = [
    ...Object.entries(LISTS).map(([k, name]) => ({ name, href: '#/' + k, icon: li(k) })),
    ...S.projects.filter((p) => p.id !== 'inbox').map((p) => ({ name: projectPath(p.id), href: `#/${p.is_main ? 'area' : 'project'}/${p.id}`, icon: p.is_main ? li('areaOpen') : pie(p.color || 'var(--blue)', 0, 0) })),
    ...S.filters.map((f) => ({ name: f.name, href: '#/filter/' + f.id, icon: ic('funnel', `color:${esc(f.color)}`) })),
    ...allLabels().map((l) => ({ name: l, href: '#/tag/' + encodeURIComponent(l), icon: ic('tag', 'color:var(--muted)') })),
    ...S.noteLabels.map((l) => ({ name: l.name, sub: 'Label der Notizen', href: '#/notes/label/' + encodeURIComponent(l.name), icon: `<i class="ldot" style="--c:${esc(l.color)}"></i>` })),
  ].filter((l) => has(l.name)).slice(0, 4);
  const inTitle = (t) => has(t.title);
  const tasks = sortTasks(top().filter((t) => has(`${t.title} ${t.notes || ''} ${t.labels.join(' ')} ${projectPath(t.project_id)}`))).sort((a, b) => inTitle(b) - inTitle(a)).slice(0, 25);
  const notes = foundNotes(raw, words);
  const p = parseEntry(raw);
  const chips = p.tokens.map((t) => t.label);
  if (d.when && !p.when && !p.due_date) chips.push(whenText(d.when));
  if (d.project_id && !p.project_id) chips.push(projectPath(d.project_id));
  for (const l of d.labels || []) if (!(p.labels || []).includes(l)) chips.push('@' + l);
  if (!p.project_id && !d.project_id && !p.due_date && !p.when && !d.when) chips.push('Inbox');
  let i = 0;
  let list = '';
  if (lists.length) list += `<div class="omni-sec">Listen</div>` + lists.map((l) => `<button class="omni-item" data-oi="${i++}">${l.icon}<span class="tx"><span class="t">${hl(l.name, words)}</span>${l.sub ? `<span class="m">${l.sub}</span>` : ''}</span></button>`).join('');
  list += `<div class="omni-sec">${tasks.length ? 'Aufgaben' : lists.length || notes.length ? 'Keine passende Aufgabe' : 'Nichts gefunden'}</div>`;
  list += tasks.map((t) => {
    const w = whenLabel(t);
    const meta = [t.project_id && t.project_id !== 'inbox' ? esc(projectPath(t.project_id)) : 'Inbox', w ? `${ic(w.icon)}${esc(w.text)}` : ''].filter(Boolean).join('<span class="dot">·</span>');
    return `<button class="omni-item" data-oi="${i++}"><span class="ocb p${t.priority}"></span><span class="tx"><span class="t">${hl(t.title, words)}</span><span class="m">${meta}</span></span></button>`;
  }).join('');
  if (notes.length) list += `<div class="omni-sec">Notizen</div>` + notes.map((n) => `<button class="omni-item note" data-oi="${i++}">${li('notes')}<span class="tx">${foundNote(n, words)}</span></button>`).join('');
  const create = `<button class="omni-item omni-new" data-oi="${i}"><span class="plus">${ic('plus')}</span><span class="tx"><span class="t">„${esc(p.title || raw)}“ hinzufügen</span>${chips.length ? `<span class="chips">${chips.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</span>` : ''}</span><span class="key">↵</span></button>`;
  OMNI.items = [...lists.map((l) => ({ href: l.href })), ...tasks.map((t) => ({ href: '#/task/' + t.id })), ...notes.map((n) => ({ href: n.parent ? '#/notes/p/' + n.parent : dayHash(n.day), note: n.id })), { create: true }];
  if (OMNI.active < 0 || OMNI.active >= OMNI.items.length) OMNI.active = OMNI.items.length - 1;
  panel.innerHTML = `<div class="omni-list">${list}</div><div class="omni-foot">${create}</div>`;
  $$('[data-oi]', panel).forEach((b, k) => b.classList.toggle('on', k === OMNI.active));
  panel.hidden = false;
}
async function omniActivate(i, { keep = false } = {}) {
  const it = OMNI.items[i];
  const inp = $('#omni-in');
  if (!it) return;
  if (it.href) { NT.show = it.note || null; inp.value = ''; inp.blur(); omniRender(); go(it.href); return; }
  const raw = inp.value.trim();
  if (!raw) return;
  const defaults = defaultsFor();
  inp.value = '';
  OMNI.active = -1;
  if (!keep) inp.blur();
  omniRender();
  await createFromText(raw, defaults);
}

// ---------------------------------------------------------------- lists: new project / area / filter, menus
/** `save(values)` runs behind the button; the sheet closes when it is through, then the function it returned runs. */
function formPop(title, fields, save, { ok = 'Sichern', remove } = {}) {
  const input = (f) => (f.type === 'select' ? `<select class="field" name="${f.name}">${f.options}</select>` : `<input class="field" name="${f.name}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}">`);
  const el = pop(`<h3>${esc(title)}</h3>${fields.map((f) => `<div class="pop-row"><label>${esc(f.label)}</label>${input(f)}</div>`).join('')}
    <div class="pop-foot">${remove ? '<button class="btn red" data-danger style="margin-right:auto">Löschen</button>' : ''}<button class="btn" data-close>Abbrechen</button><button class="btn blue" data-ok>${esc(ok)}</button></div>`, { wide: true });
  const run = (btn, work) => busy(btn, async () => { const then = await work(); closePop(); (then || render)(); });
  el.addEventListener('click', (e) => {
    const done = e.target.closest('[data-ok]'), gone = e.target.closest('[data-danger]');
    if (done) {
      const v = Object.fromEntries($$('[name]', el).map((x) => [x.name, x.value.trim()]));
      if (!v[fields[0].name]) { $('[name]', el).focus(); return void toast(`${fields[0].label} fehlt noch`); }
      run(done, () => save(v));
    } else if (gone) { if (remove.sure()) run(gone, remove.go); } else if (e.target.closest('[data-close]')) closePop();
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') $('[data-ok]', el).click(); });
  setTimeout(() => $('input', el)?.focus(), 30);
}
const areaOptions = (sel) => `<option value="">– kein Bereich –</option>${areas().map((a) => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}`;
const addList = async (body, page) => { const p = await api('/projects', { method: 'POST', body }); S.projects.push(p); return () => go(`#/${page}/${p.id}`); };
const newProject = (areaId = '') => formPop('Neues Projekt', [{ name: 'name', label: 'Name', placeholder: 'z. B. Messe Düsseldorf' }, { name: 'area_id', label: 'Bereich', type: 'select', options: areaOptions(areaId) }], (v) => addList({ name: v.name, area_id: v.area_id || null }, 'project'));
const newArea = () => formPop('Neuer Bereich', [{ name: 'name', label: 'Name', placeholder: 'z. B. Privat' }], (v) => addList({ name: v.name, kind: 'area' }, 'area'));
function openNewList() {
  const el = pop(`<h3>Neue Liste</h3>
    <button class="pop-item" data-n="project">${pie('var(--blue)', 0, 1)}<span>Neues Projekt<br><small style="color:var(--muted)">Ein Ziel mit Aufgaben und Überschriften</small></span></button>
    <button class="pop-item" data-n="area">${ic('cube', 'color:var(--muted)')}<span>Neuer Bereich<br><small style="color:var(--muted)">Ein Lebensbereich wie Fundus7 oder Privat</small></span></button>
    <button class="pop-item" data-n="filter">${ic('funnel', 'color:var(--purple)')}<span>Neuer Filter<br><small style="color:var(--muted)">Gespeicherte Abfrage wie bei Todoist</small></span></button>`);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-n]');
    if (!b) return;
    closePop();
    if (b.dataset.n === 'project') newProject();
    if (b.dataset.n === 'area') newArea();
    if (b.dataset.n === 'filter') editFilter(null);
  });
}
const goHome = () => go(isMobile() ? '#/home' : '#/today');
function projectMenu(id) {
  const p = project(id);
  formPop(p.is_main ? 'Bereich bearbeiten' : 'Projekt bearbeiten', [{ name: 'name', label: 'Name', value: p.name },
    ...(p.is_main ? [] : [{ name: 'area_id', label: 'Bereich', type: 'select', options: areaOptions(p.parent_id) }]),
    { name: 'color', label: 'Farbe', type: 'select', options: (RULES.AREA_COLORS || []).map(([v, l]) => `<option value="${v}" ${p.color === v ? 'selected' : ''}>${l}</option>`).join('') }],
  async (v) => { Object.assign(p, await api('/projects/' + id, { method: 'PATCH', body: { name: v.name, color: v.color, ...(p.is_main ? {} : { area_id: v.area_id || null }) } })); }, {
    remove: {
      sure: () => {
        const n = top().filter((t) => t.project_id === id || project(t.project_id)?.parent_id === id).length;
        return confirm(`„${p.name}“${n ? ` und ${n} Aufgabe${n === 1 ? '' : 'n'}` : ''}${p.is_main ? ' inkl. aller Projekte darin' : ''} löschen?`);
      },
      go: async () => {
        await api('/projects/' + id, { method: 'DELETE' });
        const gone = new Set([id, ...S.projects.filter((x) => x.parent_id === id).map((x) => x.id)]);
        S.projects = S.projects.filter((x) => !gone.has(x.id));
        S.tasks = S.tasks.filter((t) => !gone.has(t.project_id));
        return goHome;
      },
    },
  });
}
function headingMenu(id) {
  const h = S.headings.find((x) => x.id === id);
  formPop('Überschrift', [{ name: 'title', label: 'Titel', value: h.title }], async (v) => { Object.assign(h, await api('/headings/' + id, { method: 'PATCH', body: v })); }, {
    remove: {
      sure: () => confirm(`„${h.title}“ löschen? Die Aufgaben darunter bleiben.`),
      go: async () => {
        await api('/headings/' + id, { method: 'DELETE' });
        S.headings = S.headings.filter((x) => x.id !== id);
        for (const t of S.tasks) if (t.heading_id === id) t.heading_id = null;
      },
    },
  });
}
const addHeading = (pid) => formPop('Neue Überschrift', [{ name: 'title', label: 'Titel', placeholder: 'z. B. Vorbereitung' }], async (v) => { S.headings.push(await api('/headings', { method: 'POST', body: { project_id: pid, title: v.title } })); });
function editFilter(id) {
  const f = id ? S.filters.find((x) => x.id === id) : { name: '', color: '#a463d6', query: { projects: [], labels: [], priorities: [], when: 'any', search: '' } };
  const q = structuredClone(f.query);
  let name = f.name; // the filter itself changes only with „Sichern“
  const chip = (on, attr, label) => `<button class="chip${on ? ' on' : ''}" ${attr}>${esc(label)}</button>`;
  const draw = () => `<h3>${id ? 'Filter bearbeiten' : 'Neuer Filter'}</h3>
    <div class="pop-row"><label>Name</label><input class="field" id="f-name" value="${esc(name)}" placeholder="z. B. Fundus7 dringend"></div>
    <div class="pop-row"><label>Zeitraum</label><select class="field" id="f-when">${[['any', 'Alle'], ['overdue', 'Überfällig'], ['today', 'Heute'], ['7days', 'Nächste 7 Tage'], ['nodate', 'Ohne Datum']].map(([v, l]) => `<option value="${v}" ${q.when === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="pop-row"><label>Suchtext</label><input class="field" id="f-search" value="${esc(q.search)}"></div>
    <div class="nav-head">Priorität</div><div class="fe-grid">${[1, 2, 3, 4].map((n) => chip(q.priorities.includes(n), `data-fp="${n}"`, PRIO[n])).join('')}</div>
    <div class="nav-head">Projekte & Bereiche</div><div class="fe-grid">${S.projects.filter((p) => p.id !== 'inbox').sort(byName).map((p) => chip(q.projects.includes(p.id), `data-fpr="${p.id}"`, projectPath(p.id))).join('')}</div>
    <div class="nav-head">Tags</div><div class="fe-grid">${allLabels().map((l) => chip(q.labels.includes(l), `data-fl="${esc(l)}"`, l)).join('') || '<span style="color:var(--muted);font-size:13px">Noch keine Tags</span>'}</div>
    <div class="pop-foot">${id ? '<button class="btn red" data-fdel style="margin-right:auto">Löschen</button>' : ''}<button class="btn" data-close>Abbrechen</button><button class="btn blue" data-fsave>Sichern</button></div>`;
  const el = pop(draw(), { wide: true });
  const keep = () => { name = $('#f-name', el).value.trim(); q.when = $('#f-when', el).value; q.search = $('#f-search', el).value; };
  const toggle = (arr, v) => (arr.includes(v) ? arr.splice(arr.indexOf(v), 1) : arr.push(v));
  el.addEventListener('click', (e) => {
    const t = e.target, del = t.closest('[data-fdel]'), ok = t.closest('[data-fsave]');
    if (t.closest('[data-fp]')) { keep(); toggle(q.priorities, +t.closest('[data-fp]').dataset.fp); el.innerHTML = draw(); }
    if (t.closest('[data-fpr]')) { keep(); toggle(q.projects, t.closest('[data-fpr]').dataset.fpr); el.innerHTML = draw(); }
    if (t.closest('[data-fl]')) { keep(); toggle(q.labels, t.closest('[data-fl]').dataset.fl); el.innerHTML = draw(); }
    if (t.closest('[data-close]')) closePop();
    if (del && confirm(`Filter „${f.name}“ löschen?`)) busy(del, async () => {
      await api('/filters/' + id, { method: 'DELETE' });
      S.filters = S.filters.filter((x) => x.id !== id);
      closePop(); goHome();
    });
    if (!ok) return;
    keep();
    if (!name) { $('#f-name', el).focus(); return void toast('Name fehlt noch'); }
    busy(ok, async () => {
      const saved = await api(id ? '/filters/' + id : '/filters', { method: id ? 'PATCH' : 'POST', body: { name, query: q, color: f.color } });
      S.filters = id ? S.filters.map((x) => (x.id === id ? saved : x)) : [...S.filters, saved];
      closePop(); go('#/filter/' + saved.id); render();
    });
  });
}

// ================================================================ statistics
let statsData = null;
let statsRange = store.get('statsRange', 'days');
let statsProj = 'month';
let statsFRange = store.get('statsFRange', 'days');
let statsFP = 'month';
const nf = (n) => Number(n).toLocaleString('de-DE');
const MON_S = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const ymPrev = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${pad2(m - 1)}`; };
const ymNext = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${pad2(m + 1)}`; };
const ymName = (ym) => MON[+ym.slice(5, 7) - 1];
function isoWeek(d) {
  const t = new Date(d + 'T12:00:00Z');
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day + 3);
  const y = t.getUTCFullYear();
  const jan4 = new Date(Date.UTC(y, 0, 4));
  return 1 + Math.round(((t - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
}

function statTotals(st) {
  const t = st.today;
  const sum = (pred) => Object.entries(st.days).reduce((a, [d, n]) => a + (pred(d) ? n : 0), 0);
  const ws = weekStart(t);
  const ym = t.slice(0, 7), y = t.slice(0, 4);
  return {
    today: sum((d) => d === t), yesterday: sum((d) => d === addDays(t, -1)),
    week: sum((d) => d >= ws && d <= t), prevWeek: sum((d) => d >= addDays(ws, -7) && d < ws),
    month: sum((d) => d.startsWith(ym)), prevMonth: sum((d) => d.startsWith(ymPrev(ym))),
    // the same stretch of the previous week, month and year
    weekTo: sum((d) => d >= addDays(ws, -7) && d <= addDays(t, -7)), monthTo: sum((d) => d.startsWith(ymPrev(ym)) && d.slice(8) <= t.slice(8)), yearTo: sum((d) => d.startsWith(String(+y - 1)) && d.slice(5) <= t.slice(5)),
    year: sum((d) => d.startsWith(y)), prevYear: sum((d) => d.startsWith(String(+y - 1))),
    all: sum(() => true), first: Object.keys(st.days)[0] || null,
  };
}

/** [{label, tip, n, current}] for the selected range */
function statSeries(st, range) {
  const t = st.today, out = [];
  if (range === 'days') {
    for (let i = 29; i >= 0; i--) { const d = addDays(t, -i); out.push({ label: String(+d.slice(8)), tip: fmtDate(d), n: st.days[d] || 0, current: i === 0 }); }
  } else if (range === 'weeks') {
    const ws = weekStart(t);
    for (let i = 11; i >= 0; i--) {
      const s = addDays(ws, -7 * i), e = addDays(s, 6);
      let n = 0; for (let k = 0; k < 7; k++) n += st.days[addDays(s, k)] || 0;
      out.push({ label: 'KW' + isoWeek(s), tip: `KW ${isoWeek(s)} · ${+s.slice(8)}.${+s.slice(5, 7)}.–${+e.slice(8)}.${+e.slice(5, 7)}.`, n, current: i === 0 });
    }
  } else if (range === 'months') {
    let ym = t.slice(0, 7); const list = [];
    for (let i = 0; i < 12; i++) { list.unshift(ym); ym = ymPrev(ym); }
    for (const m of list) out.push({ label: MON_S[+m.slice(5) - 1], tip: `${ymName(m)} ${m.slice(0, 4)}`, n: st.months[m]?.n || 0, current: m === t.slice(0, 7) });
  } else {
    const first = +(Object.keys(st.days)[0] || t).slice(0, 4);
    for (let y = Math.min(first, +t.slice(0, 4)); y <= +t.slice(0, 4); y++) {
      const n = Object.entries(st.days).reduce((a, [d, v]) => a + (d.startsWith(String(y)) ? v : 0), 0);
      out.push({ label: String(y), tip: String(y), n, current: y === +t.slice(0, 4) });
    }
  }
  return out;
}

function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
/** Single-series bar chart (SVG). The highest bar carries its value, the last one can be highlighted as the running period. */
function barChart(series, width, { height = 190, highlight = true, avg = true, aria = 'Balkendiagramm erledigter Aufgaben', goal = 0, goalText = '', fmt = nf } = {}) {
  const max = niceMax(Math.max(1, goal, ...series.map((s) => s.n)));
  const L = Math.max(26, nf(max).length * 6.5 + 7), R = goal ? 10 + goalText.length * 7 : 4, T = 18, B = 24;
  const pw = Math.max(60, width - L - R), ph = height - T - B;
  const band = pw / series.length;
  const bw = Math.max(3, Math.min(30, band * 0.64));
  const y = (v) => T + ph - (v / max) * ph;
  const every = Math.max(1, Math.ceil(series.length / Math.max(1, Math.floor(pw / 34))));
  let g = '';
  for (const v of [0, Math.round(max / 2), max]) g += `<line x1="${L}" x2="${L + pw}" y1="${y(v)}" y2="${y(v)}" class="grid${v ? '' : ' base'}"/><text x="${L - 6}" y="${y(v) + 4}" class="ax" text-anchor="end">${nf(v)}</text>`;
  let bars = '', hits = '', labels = '';
  const peak = series.reduce((b, x, i) => (x.n && x.n >= (series[b]?.n || 0) ? i : b), -1);
  series.forEach((s, i) => {
    const cx = L + band * i + band / 2;
    if (s.n > 0) {
      const top = y(s.n), h = T + ph - top, r = Math.min(4, bw / 2, h);
      const x0 = cx - bw / 2, x1 = cx + bw / 2, yb = T + ph;
      bars += `<path class="bar${highlight && s.current ? ' cur' : ''}${s.low ? ' low' : ''}" d="M${x0} ${yb} V${top + r} Q${x0} ${top} ${x0 + r} ${top} H${x1 - r} Q${x1} ${top} ${x1} ${top + r} V${yb} Z"/>`;
    }
    const half = fmt(s.n).length * 3.7;
    if (i === peak) labels += `<text x="${Math.min(L + pw - half, Math.max(L + half + 1, cx))}" y="${y(s.n) - 5}" class="ax pk" text-anchor="middle">${fmt(s.n)}</text>`;
    if ((series.length - 1 - i) % every === 0) labels += `<text x="${cx}" y="${height - 6}" class="ax" text-anchor="middle">${esc(s.label)}</text>`;
    hits += `<rect class="hit" x="${L + band * i}" y="${T}" width="${band}" height="${ph}" data-i="${i}"><title>${esc(s.tip)}: ${fmt(s.n)}</title></rect>`;
  });
  let avgLine = '';
  const full = series.filter((s) => !s.current);
  if (avg && full.length > 1) {
    const a = mean(full);
    if (a > 0) avgLine = `<line x1="${L}" x2="${L + pw}" y1="${y(a)}" y2="${y(a)}" class="avg"/>`;
  }
  if (goal) avgLine += `<line x1="${L}" x2="${L + pw}" y1="${y(goal)}" y2="${y(goal)}" class="avg"/><text x="${L + pw + 6}" y="${y(goal) + 4}" class="ax">${esc(goalText)}</text>`;
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(aria)}">${g}${bars}${avgLine}${labels}${hits}</svg>`;
}
/** Values without a goal (weight …): a line over the entries, the axis fits their range. */
function lineChart(series, width, { height = 150, aria = 'Verlauf' } = {}) {
  const at = series.map((s, i) => ({ ...s, i })).filter((s) => s.n), lo = Math.min(...at.map((s) => s.n)), hi = Math.max(...at.map((s) => s.n));
  const step = [.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 5000, 10000, 1e5, 1e6].find((x) => (hi - lo) / x <= 3) || 1e7, a = Math.floor(lo / step - .3) * step, b = Math.max(a + step, Math.ceil(hi / step) * step);
  const L = Math.max(26, nfd(b).length * 6.5 + 14), pw = Math.max(60, width - L - 10), T = 18, ph = height - T - 24, band = pw / series.length;
  const y = (v) => T + ph - ((v - a) / (b - a)) * ph, x = (i) => L + band * (i + .5), every = Math.max(1, Math.ceil(series.length / Math.max(1, Math.floor(pw / 34))));
  let g = '';
  for (let v = a; v <= b + step / 10; v += step) g += `<line x1="${L}" x2="${L + pw}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" class="ax" text-anchor="end">${nfd(v)}</text>`;
  series.forEach((s, i) => { if ((series.length - 1 - i) % every === 0) g += `<text x="${x(i)}" y="${height - 6}" class="ax" text-anchor="middle">${esc(s.label)}</text>`; });
  const last = at.at(-1);
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(aria)}">${g}<polyline class="lin" points="${at.map((s) => `${x(s.i)},${y(s.n)}`).join(' ')}"/>${at.map((s) => `<circle class="dot" cx="${x(s.i)}" cy="${y(s.n)}" r="4"/>`).join('')}${last ? `<text x="${last.i < series.length - 1 ? x(last.i) + 9 : L + pw}" y="${y(last.n) + (last.i < series.length - 1 ? 4 : at.at(-2)?.n > last.n ? 19 : -9)}" class="ax pk" text-anchor="${last.i < series.length - 1 ? 'start' : 'end'}">${nfd(last.n)}</text>` : ''}${at.map((s) => `<rect class="hit" x="${x(s.i) - band / 2}" y="${T}" width="${band}" height="${ph}" data-i="${s.i}"><title>${esc(s.tip)}: ${nfd(s.n)}</title></rect>`).join('')}</svg>`;
}
function mountChart(el, series, opts) {
  if (!el) return;
  const draw = () => { el.innerHTML = (opts?.line ? lineChart : barChart)(series, el.clientWidth || 600, opts) + '<div class="chart-tip" hidden></div>'; };
  draw();
  el._series = series;
  el._redraw = draw;
}
let tipped = null; // the bar whose value shows
function chartTip(e) {
  const hit = e.target.closest?.('.hit') || null, chart = hit?.closest('.chart');
  if (hit === tipped) return;
  tipped = hit;
  for (const t of $$('.chart-tip')) if (t.parentElement !== chart) t.hidden = true;
  if (!chart?._series) return;
  const s = chart._series[+hit.dataset.i];
  const tip = $('.chart-tip', chart);
  tip.innerHTML = `${s.lbl || `<b>${nf(s.n)}</b> erledigt`}<br><span>${esc(s.tip)}${s.current ? ' · läuft' : ''}</span>`;
  tip.hidden = false;
  const box = chart.getBoundingClientRect(), hb = hit.getBoundingClientRect();
  const x = Math.min(Math.max(hb.left + hb.width / 2 - box.left, 60), box.width - 60);
  tip.style.left = x + 'px';
}

/** One row of a ranking: name and value on one line, the bar below over the full width. */
const hbar = (name, share, value, note, color) => `<div class="hb"><span>${esc(name)}</span><b>${value}</b><small>${note}</small><i><u style="width:${Math.max(2, share * 100)}%;background:${esc(color)}"></u></i></div>`;
function statsHtml(st) {
  let html = header(li('logbook'), 'Logbuch') + lbTabs('stats');
  if (!st) return html + '<div class="empty">Lädt …</div>';
  const t = statTotals(st);
  const ym = st.today.slice(0, 7), y = st.today.slice(0, 4);
  const lastDay = +addDays(ym + '-01', -1).slice(8), day = WD[isoWeekday(st.today)], since = t.first ? fmtDate(t.first).split(', ')[1] : '';
  // ref: number to compare with (0 = no arrow); today only shows a lead, the day is not over yet
  const kpi = (label, n, ref, text) => `<div class="kpi"><div class="k-l">${label}${ref && n !== ref ? `<span class="k-d${n > ref ? ' up' : ''}">${n > ref ? '▲' : '▼'} ${nf(Math.abs(n - ref))}</span>` : ''}</div><div class="k-n">${nf(n)}</div><div class="k-r">${text}</div></div>`;
  html += `<div class="kpis">${kpi('Heute', t.today, t.today > t.yesterday ? t.yesterday : 0, `gestern: ${nf(t.yesterday)}`)}${kpi('Diese Woche', t.week, t.weekTo, `Vorwoche bis ${day}: ${nf(t.weekTo)}`)}${kpi(ymName(ym), t.month, t.monthTo, +st.today.slice(8) < lastDay ? `bis ${+st.today.slice(8)}. ${MON_S[+ymPrev(ym).slice(5) - 1]}: ${nf(t.monthTo)}` : `${ymName(ymPrev(ym))}: ${nf(t.monthTo)}`)}${kpi(y, t.year, t.yearTo, t.yearTo ? `${+y - 1} bis heute: ${nf(t.yearTo)}` : t.prevYear ? `${+y - 1}: ${nf(t.prevYear)}` : since ? `seit ${since}` : '')}</div>`;
  if (!t.all) html += '<div class="kpi-foot">Noch nichts erledigt – der erste Haken zählt!</div>';
  const cards = []; // trend, projects, focus, rhythm, monthly review
  // trend
  const series = statSeries(st, statsRange);
  const best = series.reduce((b, s) => (s.n && s.n >= (b?.n || 0) ? s : b), null);
  const unit = { days: 'Tag', weeks: 'Woche', months: 'Monat', years: 'Jahr' }[statsRange];
  const full = series.filter((s) => !s.current);
  cards.push(`<div class="sec crd st"><div class="sec-h">${art('chart', S.today)}Verlauf<span class="meta">Ø ${nf(Math.round(mean(full) * 10) / 10)} pro ${unit}</span></div>
    <div class="seg" role="tablist">${[['days', 'Tage'], ['weeks', 'Wochen'], ['months', 'Monate'], ['years', 'Jahre']].map(([k, l]) => `<button role="tab" class="${statsRange === k ? 'on' : ''}" data-srange="${k}" aria-selected="${statsRange === k}">${l}</button>`).join('')}</div>
    <div class="chart" id="chart-main"></div>
    <div class="chart-note"><span class="sw cur"></span> laufend${best?.n ? ` · Spitze: ${nf(best.n)} (${esc(best.tip)})` : ''}</div></div>`);
  // projects
  const pm = {};
  const add = (p) => { for (const [k, v] of Object.entries(p)) pm[k] = (pm[k] || 0) + v; };
  for (const [m, v] of Object.entries(st.months)) {
    if (statsProj === 'month' ? m === ym : statsProj === 'year' ? m.startsWith(y) : true) add(v.p);
  }
  const plist = Object.entries(pm).sort((a, b) => b[1] - a[1]);
  const ptotal = plist.reduce((a, [, n]) => a + n, 0);
  const shown = plist.slice(0, 7);
  const rest = plist.slice(7).reduce((a, [, n]) => a + n, 0);
  const pmax = Math.max(1, ...shown.map(([, n]) => n), rest);
  const prow = (name, color, n) => hbar(name, n / pmax, nf(n), `${ptotal ? Math.round((n / ptotal) * 100) : 0} %`, color);
  cards.push(`<div class="sec crd st"><div class="sec-h">${art('areaOpen', S.today)}Nach Projekt<span class="meta">${countText(ptotal, 'Aufgabe', 'Aufgaben')}</span></div>
    <div class="seg">${[['month', ymName(ym)], ['year', y], ['all', 'Gesamt']].map(([k, l]) => `<button class="${statsProj === k ? 'on' : ''}" data-sproj="${k}">${l}</button>`).join('')}</div>
    ${shown.length ? shown.map(([pid, n]) => prow(st.projects[pid]?.name || 'Ohne Projekt', st.projects[pid]?.color || '#8e8e93', n)).join('') + (rest ? prow('Weitere', '#8e8e93', rest) : '') : '<div class="empty" style="padding:20px">Noch keine Daten in diesem Zeitraum</div>'}</div>`);
  cards.push(focusStatsHtml(st));
  cards.push(habitStatsHtml(st));
  // rhythm
  const wd = wdSeries(st), hr = hrSeries(st), topOf = (l) => l.reduce((b, x) => (x.n >= b.n ? x : b), l[0]), bw = topOf(wd), bh = topOf(hr), h0 = hr.indexOf(bh);
  cards.push(`<div class="sec crd st"><div class="sec-h">${art('clock', S.today)}Rhythmus</div>
    ${bw.n ? `<p class="hint">Am meisten schaffst du <b>${bw.tip.toLowerCase()}s</b> und <b>zwischen ${h0} und ${h0 + 1} Uhr</b>.</p>` : ''}<div class="rhythm">
    <div><div class="r-h">Wochentage</div><div class="chart" id="chart-wd"></div></div>
    <div><div class="r-h">Tageszeit</div><div class="chart" id="chart-hr"></div></div></div></div>`);
  // wrapped
  const months = Object.keys(st.months).filter((m) => m < ym).sort().reverse().slice(0, 12);
  cards.push(`<div class="sec crd st"><div class="sec-h">${art('gift', S.today)}Monatsrückblick</div><div class="wr-list">
    <a class="wr-card running" href="#/wrapped/${ym}"><span class="wr-m">${ymName(ym)}</span><span class="wr-n">${nf(t.month)} bisher</span><span class="wr-s">Wrapped kommt am 1. ${ymName(ymNext(ym))} · Vorschau</span></a>
    ${months.map((m, i) => `<a class="wr-card g${i % 4}" href="#/wrapped/${m}"><span class="wr-m">${ymName(m)} ${m.slice(0, 4) !== y ? m.slice(0, 4) : ''}</span><span class="wr-n">${nf(st.months[m].n)} erledigt</span><span class="wr-s">Rückblick ansehen ›</span></a>`).join('')}
  </div></div>`);
  html += two(cards.map((c, i) => [c, [0, 1, 1, 0, 0, 0][i]]));
  return html;
}

// ---- focus time on the statistics page
const fUnit = (sec) => (sec < 3600 ? `${nf(Math.round(sec / 60))}<small> Min.</small>` : `${nf(Math.round(sec / 360) / 10)}<small> Std.</small>`);
const fShort = (sec) => fUnit(sec).replace(/<[^>]+>/g, '');
/** Focus series for the chart: minutes per day, hours per week/month. */
function focusSeries(st, range) {
  const days = {}, months = {};
  for (const [d, [sec]] of Object.entries(st.focus?.days || {})) { days[d] = sec; (months[d.slice(0, 7)] ||= { n: 0 }).n += sec; }
  return statSeries({ today: st.today, days, months }, range).map((x) => {
    const n = range === 'days' ? Math.round(x.n / 60) : Math.round(x.n / 360) / 10;
    return { ...x, n, lbl: `<b>${nf(n)}</b> ${range === 'days' ? 'Min.' : 'Std.'} Fokus` };
  });
}
function focusStatsHtml(st) {
  const f = st.focus;
  let html = `<div class="sec crd st"><div class="sec-h">${art('focus', S.today)}Fokuszeit</div>`;
  if (!f || !Object.keys(f.days).length) return html + `<div class="kpi-foot">Noch keine Fokuszeit. <a href="#/focus">Fokus-Modus starten ›</a></div></div>`;
  const t = st.today, ws = weekStart(t), ym = t.slice(0, 7), y = t.slice(0, 4);
  const sum = (pred, i = 0) => Object.entries(f.days).reduce((a, [d, v]) => a + (pred(d) ? v[i] : 0), 0);
  const rounds = (n) => `${nf(n)} Runde${n === 1 ? '' : 'n'}`;
  const kpi = (label, sec, ref) => `<div class="kpi"><div class="k-l">${label}</div><div class="k-n">${fUnit(sec)}</div><div class="k-r">${ref}</div></div>`;
  html += `<div class="kpis">${kpi('Heute', sum((d) => d === t), rounds(sum((d) => d === t, 1)))}${kpi('Diese Woche', sum((d) => d >= ws && d <= t), `Vorwoche: ${fShort(sum((d) => d >= addDays(ws, -7) && d < ws))}`)}${kpi(ymName(ym), sum((d) => d.startsWith(ym)), `${ymName(ymPrev(ym))}: ${fShort(sum((d) => d.startsWith(ymPrev(ym))))}`)}${kpi('Gesamt', sum(() => true), rounds(sum(() => true, 1)))}</div>`;
  const series = focusSeries(st, statsFRange);
  const full = series.filter((x) => !x.current);
  const unit = { days: 'Min. pro Tag', weeks: 'Std. pro Woche', months: 'Std. pro Monat' }[statsFRange];
  html += `<div class="r-h">Verlauf<span>Ø ${nf(Math.round(mean(full) * 10) / 10)} ${unit}</span></div><div class="seg">${[['days', 'Tage'], ['weeks', 'Wochen'], ['months', 'Monate']].map(([k, l]) => `<button class="${statsFRange === k ? 'on' : ''}" data-sfrange="${k}">${l}</button>`).join('')}</div>
    <div class="chart" id="chart-focus"></div>
    <div class="chart-note"><span class="sw cur"></span> laufend</div>`;
  // tasks with the most focus time
  const tm = new Map();
  for (const r of f.tasks) {
    if (statsFP === 'month' ? r.m !== ym : statsFP === 'year' ? !r.m.startsWith(y) : false) continue;
    const e = tm.get(r.id || '') || { id: r.id, title: r.title, s: 0, r: 0 };
    e.s += r.s; e.r += r.r; tm.set(r.id || '', e);
  }
  const list = [...tm.values()].sort((a, b) => b.s - a.s).slice(0, 6);
  const max = Math.max(1, ...list.map((x) => x.s));
  html += `<div class="r-h fp-h">Meiste Fokuszeit</div>
    <div class="seg">${[['month', ymName(ym)], ['year', y], ['all', 'Gesamt']].map(([k, l]) => `<button class="${statsFP === k ? 'on' : ''}" data-sfp="${k}">${l}</button>`).join('')}</div>
    ${list.length ? list.map((x) => hbar(x.title, x.s / max, fmtFocus(x.s), x.r ? `${x.r} 🍅` : '', x.id ? 'var(--orange)' : '#8e8e93')).join('')
      : '<div class="empty" style="padding:20px">Keine Fokuszeit in diesem Zeitraum</div>'}</div>`;
  return html;
}

function wdSeries(st) {
  const c = Array(7).fill(0);
  for (const [d, n] of Object.entries(st.days)) c[isoWeekday(d) - 1] += n;
  return WD.slice(1).map((l, i) => ({ label: l, tip: WDL[i + 1], n: c[i] }));
}
function hrSeries(st) { return st.hours.map((n, h) => ({ label: String(h), tip: `${h}–${h + 1} Uhr`, n })); }

function drawStats() {
  if (!['stats', 'wrapped'].includes(S.route.name)) return;
  page(statsHtml(statsData));
  if (!statsData) return;
  mountChart($('#chart-main'), statSeries(statsData, statsRange), { height: 200 });
  mountChart($('#chart-wd'), wdSeries(statsData), { height: 150, highlight: false, avg: false });
  mountChart($('#chart-hr'), hrSeries(statsData), { height: 150, highlight: false, avg: false });
  mountChart($('#chart-focus'), focusSeries(statsData, statsFRange), { height: 170, aria: 'Balkendiagramm Fokuszeit' });
  mountHabitCharts(statsData);
}
async function viewStats() {
  statsData ||= store.get('stats', null);
  drawStats();
  try {
    const st = await api('/stats');
    if (JSON.stringify(st) === JSON.stringify(statsData)) return;
    statsData = st;
    store.set('stats', st);
    drawStats();
  } catch (e) {
    if (!statsData && S.route.name === 'stats') page(header(li('logbook'), 'Logbuch') + lbTabs('stats') + `<div class="empty">${esc(e.message)}</div>`);
  }
}

// ---------------------------------------------------------------- monthly Wrapped (story slides)
const N_LOGO = '<img class="w-logo" src="/icons/logo-v5.png" alt="">';
function focusSlides(w, mName, fmtD) {
  const f = w.focus;
  if (!f) return [];
  const out = [];
  const mins = Math.max(1, Math.round(f.seconds / 60));
  const h = Math.floor(mins / 60), m = mins % 60;
  const big = h ? h : mins;
  const unit = h ? `Stunde${h === 1 ? '' : 'n'}${m ? ` und ${m} Minute${m === 1 ? '' : 'n'}` : ''} fokussiert` : `Minute${mins === 1 ? '' : 'n'} fokussiert`;
  const diff = Math.round((f.seconds - f.prev_seconds) / 60) * 60;
  const cmp = !f.prev_seconds ? 'Dein erster Monat im Fokus-Modus 🍅' : w.partial ? `${w.prev.name}: ${fmtFocus(f.prev_seconds)}`
    : diff > 0 ? `${fmtFocus(diff)} mehr als im ${w.prev.name} 🚀` : diff < 0 ? `${fmtFocus(-diff)} weniger als im ${w.prev.name}` : `Genau so viel wie im ${w.prev.name}`;
  const MAXP = 48;
  const dots = f.rounds ? `<div class="w-pom">${Array.from({ length: Math.min(f.rounds, MAXP) }, (_, i) => `<i style="--i:${i}"></i>`).join('')}${f.rounds > MAXP ? `<em>+${f.rounds - MAXP}</em>` : ''}</div>` : '';
  out.push({ bg: 'focus', html: `<div class="w-kicker">Deine Fokuszeit</div><div class="w-num" data-count="${big}">0</div><div class="w-sub">${unit}</div>
    <div class="w-pill">${esc(cmp)}</div>${dots}
    <div class="w-foot">${f.rounds ? `<b data-count="${f.rounds}">0</b> Fokus-Runde${f.rounds === 1 ? '' : 'n'} · ` : ''}an ${f.days} Tag${f.days === 1 ? '' : 'en'}${f.best_day ? ` · stärkster Fokustag: ${esc(f.best_day.weekday)}, ${fmtD(f.best_day.date)} (${fmtFocus(f.best_day.seconds)})` : ''}</div>` });
  if (f.tasks.length) {
    const top = f.tasks[0];
    const tmax = top.seconds;
    out.push({ bg: 'navy', html: `<div class="w-kicker">Am längsten dran</div><div class="w-quote">„${esc(top.title)}“</div>
      <div class="w-sub">${fmtFocus(top.seconds)} Fokus${top.rounds ? ` · ${top.rounds} Runde${top.rounds === 1 ? '' : 'n'} 🍅` : ''}</div>
      ${f.tasks.length > 1 ? `<div class="w-bars">${f.tasks.map((x, i) => `<div class="w-bar"><span>${i + 1}. ${esc(x.title)}</span><b style="--w:${(x.seconds / tmax) * 100}%"></b><em>${fmtFocus(x.seconds)}</em></div>`).join('')}</div>` : ''}` });
  }
  return out;
}
function wrappedSlides(w) {
  const S2 = [];
  const mName = w.name + (w.year !== +S.today.slice(0, 4) ? ' ' + w.year : '');
  const fmtD = (d) => `${+d.slice(8)}. ${MON[+d.slice(5, 7) - 1]}`;
  S2.push({ bg: 'blue', html: `${N_LOGO}<div class="w-kicker">NTD’s Wrapped</div><div class="w-huge">${esc(w.name)}</div><div class="w-sub">${w.year}${w.partial ? ' · Vorschau, der Monat läuft noch' : ''}</div><div class="w-hint">Tippe, um weiterzublättern</div>` });
  if (!w.total) {
    S2.push({ bg: 'navy', html: `<div class="w-kicker">${esc(mName)}</div><div class="w-big">Noch keine Haken</div><div class="w-sub">Sobald du Aufgaben erledigst, füllt sich dein Rückblick.</div>` });
    S2.push(...focusSlides(w, mName, fmtD), ...habitSlides(w));
    return S2;
  }
  const diff = w.total - w.prev.total;
  const pct = w.prev.total ? Math.round((diff / w.prev.total) * 100) : null;
  const cmp = !w.prev.total ? 'Dein erster Monat in der Statistik 🎉' : w.partial ? `${w.prev.name}: ${nf(w.prev.total)} insgesamt`
    : diff > 0 ? `${pct} % mehr als im ${w.prev.name} 🚀` : diff < 0 ? `${Math.abs(diff)} weniger als im ${w.prev.name} (${nf(w.prev.total)})` : `Genau so viele wie im ${w.prev.name}`;
  S2.push({ bg: 'orange', html: `<div class="w-kicker">Im ${esc(w.name)} hast du</div><div class="w-num" data-count="${w.total}">0</div><div class="w-sub">Aufgabe${w.total === 1 ? '' : 'n'} erledigt</div><div class="w-pill">${esc(cmp)}</div>` });
  // calendar + best day
  const first = `${w.month}-01`;
  const offset = isoWeekday(first) - 1;
  const max = Math.max(1, ...Object.values(w.days));
  let cells = WD.slice(1).map((d) => `<i class="wd">${d[0]}</i>`).join('') + '<i></i>'.repeat(offset);
  for (let d = 1; d <= w.days_in_month; d++) {
    const ds = `${w.month}-${pad2(d)}`;
    const n = w.days[ds] || 0;
    cells += `<i class="c${ds === w.best_day?.date ? ' best' : ''}" style="--a:${n ? 0.25 + 0.75 * (n / max) : 0.08}" title="${fmtD(ds)}: ${n}">${d}</i>`;
  }
  S2.push({ bg: 'navy', html: `<div class="w-kicker">Dein stärkster Tag</div><div class="w-big">${esc(w.best_day.weekday)},<br>${fmtD(w.best_day.date)}</div><div class="w-sub"><b data-count="${w.best_day.n}">0</b> Aufgaben an einem Tag</div>
    <div class="w-cal">${cells}</div><div class="w-foot">An ${w.active_days} von ${w.elapsed_days} Tagen aktiv · Ø ${nf(w.avg_per_day)} pro Tag${w.longest_run > 2 ? ` · ${w.longest_run} Tage am Stück` : ''}</div>` });
  // projects
  if (w.projects.length) {
    const p = w.projects[0];
    const pm = Math.max(...w.projects.map((x) => x.n));
    S2.push({ bg: 'indigo', html: `<div class="w-kicker">Dein Fokus</div><div class="w-big">${esc(p.name)}</div><div class="w-sub">${nf(p.n)} erledigt · ${p.share} % deines Monats</div>
      <div class="w-bars">${w.projects.slice(0, 4).map((x, i) => `<div class="w-bar"><span>${i + 1}. ${esc(x.name)}</span><b style="--w:${(x.n / pm) * 100}%"></b><em>${nf(x.n)}</em></div>`).join('')}</div>` });
  }
  // rhythm
  if (w.type) {
    const hmax = Math.max(1, ...w.hours);
    S2.push({ bg: 'teal', html: `<div class="w-kicker">Dein Rhythmus</div><div class="w-emoji">${w.type.emoji}</div><div class="w-big">Du bist ${w.type.label === 'Nachteule' ? 'eine' : 'ein'} ${esc(w.type.label)}</div>
      <div class="w-sub">Die meisten Haken setzt du zwischen ${w.peak_hours.from} und ${w.peak_hours.to} Uhr – am liebsten ${esc(w.top_weekday)}s.</div>
      <div class="w-hours">${w.hours.map((n, h) => `<i style="--h:${Math.max(4, (n / hmax) * 100)}%" class="${h >= w.peak_hours.from && h < w.peak_hours.from + 2 ? 'pk' : ''}"></i>`).join('')}</div><div class="w-axis"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>` });
  }
  S2.push(...focusSlides(w, mName, fmtD), ...habitSlides(w));
  // what counts
  const facts = [];
  if (w.p1) facts.push(['❗️', `<b data-count="${w.p1}">0</b> Prio-1-Aufgabe${w.p1 === 1 ? '' : 'n'} erledigt`]);
  if (w.deadlines.total) facts.push(['🚩', `<b>${w.deadlines.met} von ${w.deadlines.total}</b> Deadlines eingehalten`]);
  if (w.recurring) facts.push(['🔁', `<b data-count="${w.recurring}">0</b>× Routinen durchgezogen`]);
  if (facts.length) S2.push({ bg: 'blue', html: `<div class="w-kicker">Was zählt</div><div class="w-facts">${facts.map(([e, t]) => `<div><span>${e}</span><p>${t}</p></div>`).join('')}</div>` });
  if (w.longest_wait) S2.push({ bg: 'orange', html: `<div class="w-kicker">Endlich erledigt</div><div class="w-quote">„${esc(w.longest_wait.title)}“</div><div class="w-sub">lag <b data-count="${w.longest_wait.age}">0</b> Tage auf deiner Liste. Weg damit! 💪</div>` });
  // summary
  S2.push({ bg: 'navy', html: `${N_LOGO}<div class="w-kicker">${esc(mName)} in Zahlen</div>
    <div class="w-grid"><div><b>${nf(w.total)}</b><span>erledigt</span></div><div><b>${w.active_days}</b><span>aktive Tage</span></div>
      <div><b>${w.best_day.n}</b><span>Rekord-Tag</span></div>${w.focus ? `<div><b>${w.focus.seconds < 3600 ? Math.round(w.focus.seconds / 60) : nf(Math.round(w.focus.seconds / 360) / 10)}</b><span>${w.focus.seconds < 3600 ? 'Min.' : 'Std.'} Fokus</span></div>` : `<div><b>${w.p1}</b><span>Prio 1</span></div>`}</div>
    ${w.projects[0] ? `<div class="w-foot">Top-Projekt: ${esc(w.projects[0].name)}${w.type ? ` · ${esc(w.type.label)} ${w.type.emoji}` : ''}</div>` : ''}
    <div class="w-actions"><button class="w-btn ghost" data-w="restart">Nochmal</button><button class="w-btn" data-w="close">Fertig</button></div>` });
  return S2;
}

function closeWrapped() {
  const ov = $('.wrapped');
  if (!ov) return;
  ov._cleanup?.();
  ov.remove();
  document.body.classList.remove('no-scroll');
  if (location.hash.startsWith('#/wrapped')) { history.replaceState(null, '', '#/stats'); route(); }
}
async function openWrapped(ym) {
  let ov = $('.wrapped');
  if (ov && ov.dataset.month === ym) return;
  ov?.remove();
  ov = document.createElement('div');
  ov.className = 'wrapped';
  ov.dataset.month = ym;
  ov.innerHTML = `<div class="w-slide w-bg-blue on"><div class="w-inner">${N_LOGO}<div class="w-sub">Lädt …</div></div></div><button class="w-close" aria-label="Schließen">${ic('x')}</button>`;
  document.body.appendChild(ov);
  document.body.classList.add('no-scroll');
  $('.w-close', ov).addEventListener('click', (e) => { e.stopPropagation(); closeWrapped(); });
  let w;
  try { w = await api('/wrapped/' + ym); } catch (e) {
    $('.w-inner', ov).innerHTML = `<div class="w-big">Hoppla</div><div class="w-sub">${esc(e instanceof OfflineError ? 'Der Rückblick braucht eine Internetverbindung.' : e.message)}</div>`;
    return;
  }
  if (!ov.isConnected) return;
  const slides = wrappedSlides(w);
  ov.innerHTML = `<div class="w-prog">${slides.map(() => '<i><b></b></i>').join('')}</div>
    ${slides.map((s) => `<div class="w-slide w-bg-${s.bg}"><div class="w-inner">${s.html}</div></div>`).join('')}
    <button class="w-close" aria-label="Schließen">${ic('x')}</button>`;
  let cur = -1;
  const show = (i) => {
    i = Math.max(0, Math.min(slides.length - 1, i));
    if (i === cur) return;
    cur = i;
    $$('.w-slide', ov).forEach((el, k) => el.classList.toggle('on', k === i));
    $$('.w-prog i', ov).forEach((el, k) => el.classList.toggle('done', k <= i));
    for (const el of $$('.w-slide.on [data-count]', ov)) {
      const target = +el.dataset.count;
      if (calm() || target < 2) { el.textContent = nf(target); continue; }
      const t0 = performance.now(), dur = Math.min(1200, 300 + target * 25);
      const step = (now) => { const p = Math.min(1, (now - t0) / dur); el.textContent = nf(Math.round(target * (1 - (1 - p) ** 3))); if (p < 1 && el.isConnected) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }
  };
  ov.addEventListener('click', (e) => {
    if (e.target.closest('.w-close')) return closeWrapped();
    const b = e.target.closest('[data-w]');
    if (b) { e.stopPropagation(); return b.dataset.w === 'close' ? closeWrapped() : show(0); }
    if (e.clientX < window.innerWidth / 3) show(cur - 1); else if (cur === slides.length - 1) closeWrapped(); else show(cur + 1);
  });
  let sx = null, sy = null;
  ov.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  ov.addEventListener('touchend', (e) => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (dy > 90 && Math.abs(dy) > Math.abs(dx)) { e.preventDefault(); closeWrapped(); }
    sx = null;
  });
  const key = (e) => {
    if (e.key === 'Escape') { e.stopImmediatePropagation(); closeWrapped(); }
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); show(cur + 1); }
    if (e.key === 'ArrowLeft') show(cur - 1);
  };
  document.addEventListener('keydown', key, true);
  ov._cleanup = () => document.removeEventListener('keydown', key, true);
  show(0);
}

// ================================================================ settings
function minSelect(key, opts) {
  const cur = +S.settings[key];
  const list = [...new Set([...opts, cur])].sort((a, b) => a - b);
  return `<select class="field" data-setting="${key}" style="width:auto">${list.map((m) => `<option value="${m}" ${m === cur ? 'selected' : ''}>${m} Min.</option>`).join('')}</select>`;
}
/** The push subscription of this browser, if it has one. */
const mySub = async () => (pushSupported() ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null);
async function viewSettings() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const sub = await mySub();
  if (S.route.name !== 'settings') return; // gone again meanwhile
  const s = S.settings;
  const perm = pushSupported() ? Notification.permission : 'unsupported';
  page(header(art('gear', S.today), 'Einstellungen') + balanced([
[`<div class="sec crd set"><div class="sec-h">${art('bell', S.today)}Erinnerungen</div>
    <div class="row"><label>Aufgaben mit Uhrzeit</label><select class="field" data-setting="default_reminder_min" style="width:auto">${[0, 5, 10, 15, 30, 60].map((m) => `<option value="${m}" ${+s.default_reminder_min === m ? 'selected' : ''}>${m ? m + ' Min. vorher' : 'zur Uhrzeit'}</option>`).join('')}</select></div>
    <div class="row"><label>Deadline-Hinweis um</label><input type="time" class="field" data-setting="deadline_time" value="${esc(s.deadline_time)}" style="width:auto"></div>
  </div>`, 3, 'remind'],
[`<div class="sec crd set"><div class="sec-h">${art('focus', S.today)}Fokus-Modus</div>
    <div class="row"><label>Fokus-Runde</label>${minSelect('focus_min', [15, 20, 25, 30, 45, 50, 60, 90])}</div>
    <div class="row"><label>Kurze Pause</label>${minSelect('short_min', [3, 5, 10, 15])}</div>
    <div class="row"><label>Lange Pause</label>${minSelect('long_min', [10, 15, 20, 30])}</div>
    <div class="row"><label>Lange Pause nach</label><select class="field" data-setting="long_every" style="width:auto">${[2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${+s.long_every === n ? 'selected' : ''}>${n} Runden</option>`).join('')}</select></div>
    <div class="row"><label>Pausen automatisch starten</label><button class="tgl${+s.auto_break ? ' on' : ''}" role="switch" aria-checked="${!!+s.auto_break}" aria-label="Pausen automatisch starten" data-switch="auto_break"></button></div>
    ${NATIVE ? '<p>Die App zeigt den Timer automatisch als Live-Aktivität auf dem Sperrbildschirm und in der Dynamic Island – auch wenn du den Fokus am PC startest.</p>' : `<div class="row"><label>Kurzbefehl beim Start</label><input class="field" data-setting="focus_shortcut" value="${esc(s.focus_shortcut || '')}" placeholder="aus – z. B. NTD Fokus" maxlength="60" style="flex:1;min-width:0"></div>
    <details><summary>Timer auf dem Sperrbildschirm</summary><ol>
      <li>App <b>Kurzbefehle</b> → <b>+</b> → Name <b>NTD Fokus</b>.</li>
      <li>Aktion <b>„Timer starten“</b> hinzufügen → Einheit <b>Minuten</b> → als Wert <b>„Kurzbefehleingabe“</b> wählen.</li>
      <li>Optional: Aktion <b>„Fokus festlegen“</b> → z. B. <b>Arbeiten</b> einschalten.</li>
      <li>Oben <b>NTD Fokus</b> eintragen.</li></ol>
      <p>Beim Start springt iOS kurz in die Kurzbefehle-App, danach läuft der Uhr-Timer als Live-Aktivität. Pausieren oder Beenden in NTD’s stoppt diesen Timer nicht – das geht direkt in der Live-Aktivität.</p>
      <p>Mit der NTD’s-App geht das automatisch und ohne Kurzbefehl.</p></details>`}
  </div>`, 7, 'focus'],
[`<div class="sec crd set"><div class="sec-h">${art('hourglass', S.today)}Tagesauslastung</div>
    <div class="row"><label>Zeit pro Tag</label><select class="field" data-setting="day_hours" style="width:auto">${[...new Set([4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, +s.day_hours || 9])].sort((a, b) => a - b).map((h) => `<option value="${h}" ${(+s.day_hours || 9) === h ? 'selected' : ''}>${h} Std.</option>`).join('')}</select></div>
    <p>Für Termine und Aufgaben zusammen. Der Balken im Tagesplan wird rot, wenn ein Tag mehr hat.</p>
  </div>`, 2, 'load'],
[`<div class="sec crd set"><div class="sec-h">${art('dayplan', S.today)}Google Kalender</div>
    <div class="row"><label>${S.google ? '<span class="status ok">verbunden</span>' : '<span class="status bad">nicht verbunden</span>'}</label><a class="btn sm" href="/auth/login?reconnect=1&next=/%23/settings">${S.google ? 'Neu verbinden' : 'Verbinden'}</a></div>
    ${S.google ? `<div class="row"><label>Termine verschieben</label>${S.calWrite ? '<span class="status ok">erlaubt</span>' : '<button class="btn sm" data-act="cal-write">Erlauben</button>'}</div>` : ''}
  </div>`, 2, 'google'],
[(canHealth() || healthOn()) && `<div class="sec crd set"><div class="sec-h">${art('heart', S.today)}Apple Health</div>
    <div class="row"><label>${healthOn() ? `<span class="status ok">verbunden</span> · ${healthWhen()}` : '<span class="status warn">nicht verbunden</span>'}</label>${canHealth() ? `<button class="btn sm${healthOn() ? '' : ' blue'}" data-act="health">${healthOn() ? 'Jetzt abgleichen' : 'Health verbinden'}</button>` : ''}</div>
    ${healthOn() ? `<p>Schlaf: ${S.health.last?.sleep ? `zuletzt ${dayIn(S.health.last.sleep)}` : 'noch keine Nacht gefunden'} · Schritte: ${S.health.last?.steps ? `zuletzt ${dayIn(S.health.last.steps)}` : 'noch keine gefunden'}</p>` : ''}
    <p>NTD’s liest nur Schlaf und Schritte und schreibt nichts in Health.${canHealth() ? '' : ' Verbunden wird am iPhone.'} Zugriff ändern: iPhone-Einstellungen → Datenschutz & Sicherheit → Health → NTD’s.</p>
  </div>`, canHealth() || healthOn() ? 3 : 0, 'health'],
[`<div class="sec crd set"><div class="sec-h">${art('place', S.today)}Orte</div>
    <div class="row">${S.places.map((p) => `<span class="chip">${ic('pin')}${esc(p.name)}<button class="iconbtn" data-delplace="${p.id}" style="width:22px;height:22px">${ic('x', 'width:12px;height:12px')}</button></span>`).join('') || '<span style="color:var(--muted)">Noch keine Orte</span>'}</div>
    <div class="row"><input class="field" id="new-place" placeholder="z. B. Zuhause, Büro" style="flex:1"><button class="btn sm" data-act="add-place">Hinzufügen</button></div>
    <details><summary>Kurzbefehl einrichten (iPhone)</summary><ol>
      <li>App <b>Kurzbefehle</b> → <b>Automation</b> → <b>+</b> → <b>Ankommen</b> oder <b>Verlassen</b> → Ort → <b>Sofort ausführen</b>.</li>
      <li>Aktion <b>„Inhalte von URL abrufen“</b>: URL unten, Methode <b>POST</b>, Anfragetext <b>JSON</b> mit <code>token</code>, <code>place</code> (Ortsname wie hier), <code>event</code> (<code>arrive</code>/<code>leave</code>).</li></ol>
      <div class="row"><span class="code" id="hook-url">…</span></div><div class="row"><span class="code" id="hook-token">…</span><button class="btn sm" data-act="copy-token">Kopieren</button></div></details>
  </div>`, 4, 'places'],
[`<div class="sec crd set"><div class="sec-h">${art('clip', S.today)}Aufgabe bearbeiten</div>
    <details><summary>Reihenfolge der Felder</summary><p>Gilt für „Alle Details“ und die Knöpfe unter einer Aufgabe.</p><div class="ord" id="detail-order">${detailOrderHtml()}</div></details>
  </div>`, 2, 'fields'],
[`<div class="sec crd set" id="app-set"${NATIVE ? '' : ' hidden'}><div class="sec-h">${art('lockpin', S.today)}NTD’s-App<span class="meta">iPhone & iPad</span></div>
    <div id="app-box"><small style="color:var(--muted)">Lädt …</small></div>
  </div>`, 3, 'app'],
[`<div class="sec crd set"><div class="sec-h">${art('chat', S.today)}Pushover</div>
    <div id="po-box"><small style="color:var(--muted)">Lädt …</small></div>
  </div>`, 5, 'po'],
[`<div class="sec crd set"${NATIVE ? ' hidden' : ''}><div class="sec-h">${art('chat', S.today)}Web-Push</div>
    ${IOS && !standalone ? '<p class="status warn">iPhone/iPad: Push gibt es nur, wenn NTD’s über „Zum Home-Bildschirm“ geöffnet wird.</p>' : ''}
    <div class="row"><label>Dieses Gerät (${esc(deviceName())})</label>${perm === 'unsupported' ? '<span class="status bad">nicht unterstützt</span>' : perm === 'denied' ? '<span class="status bad">blockiert – in den Systemeinstellungen erlauben</span>' : sub ? `<span class="status ok">aktiv</span><button class="btn sm" data-act="push-test-me">Test</button>` : `<button class="btn sm blue" data-act="push-on">Push aktivieren</button>`}</div>
    <div class="devlist" id="devlist"><div class="dev"><small>Lädt Gerätestatus …</small></div></div>
    <div class="row"><label>Alle Kanäle testen</label><button class="btn sm" data-act="push-test">Test an alle</button></div>
    <details><summary>So funktioniert Web-Push</summary><p>Benachrichtigungen über Browser bzw. Home-Bildschirm-App. Jedes Gerät meldet sich bei jedem Öffnen selbst neu an; fehlgeschlagene Nachrichten werden bis zu 5× neu versucht. Stumm geschaltete Geräte bekommen nur dann etwas, wenn Pushover ausfällt.</p></details>
    <details><summary>Zustellprotokoll</summary><div class="log" id="pushlog"></div></details>
  </div>`, NATIVE ? 0 : 6, 'push'],
[`<div class="sec crd set"><div class="sec-h">${art('spark', S.today)}Claude</div><div class="row"><span class="code">${esc(location.origin)}/mcp</span><button class="btn sm" data-copy="${esc(location.origin)}/mcp">Kopieren</button></div></div>`, 2, 'claude'],
[`<div class="sec crd set"><div class="sec-h">${art('person', S.today)}Konto</div><div class="row"><label>${esc(S.email)}</label><a class="btn sm" href="/auth/logout">Abmelden</a></div></div>`, 2, 'account']]));
  api('/location-token').then((d) => { if ($('#hook-url')) { $('#hook-url').textContent = d.url; $('#hook-token').textContent = d.token; } }).catch(() => {});
  loadPushStatus(sub?.endpoint);
  loadAppStatus();
}

function detailOrderHtml() {
  const o = detailOrder();
  return o.map((k, i) => `<div class="ord-row">${detailArt(k)}<span>${DETAILS[k][1]}</span><button class="iconbtn" data-ord="${k}" data-dir="-1" ${i ? '' : 'disabled'} aria-label="${DETAILS[k][1]} nach oben">${ic('up')}</button><button class="iconbtn" data-ord="${k}" data-dir="1" ${i < o.length - 1 ? '' : 'disabled'} aria-label="${DETAILS[k][1]} nach unten">${ic('down')}</button></div>`).join('')
    + (S.settings.detail_order ? '<button class="btn sm" data-ordreset>Standard wiederherstellen</button>' : '');
}
/** Switch for a 0/1 setting: moves at once and back again when saving fails. */
async function flipSetting(b) {
  const on = !b.classList.contains('on');
  flip(b, on);
  try { await putSettings({ [b.dataset.switch]: on ? '1' : '0' }); } catch (err) { flip(b, !on); oops(err); }
}
async function moveDetail(k, dir) {
  const o = detailOrder();
  const i = o.indexOf(k), j = i + dir;
  if (j < 0 || j >= o.length) return;
  [o[i], o[j]] = [o[j], o[i]];
  S.settings.detail_order = o.join(',');
  $('#detail-order').innerHTML = detailOrderHtml();
  $(`[data-ord="${k}"][data-dir="${dir}"]`)?.focus();
  haptic('select');
  await putSettings({ detail_order: S.settings.detail_order }).catch(oops);
}

// ---------------------------------------------------------------- NTD iOS app: devices, channel, test
const stamp = (iso) => (iso ? new Date(iso.slice(0, 24)).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–');
const delivered = (d) => d.last_ok && (!d.last_error || d.last_error < d.last_ok);
async function loadAppStatus() {
  const box = $('#app-box');
  if (!box) return;
  let st;
  try { st = await api('/native/devices'); } catch { return; }
  if (!st.devices.length && !NATIVE) return; // nothing to show in the browser yet
  $('#app-set').hidden = false;
  const ch = S.settings.push_channel || 'auto';
  box.innerHTML = `${st.configured ? '' : '<p class="status warn">Server: Apple-Push-Schlüssel fehlt noch (APNS_KEY_P8, APNS_KEY_ID, APPLE_TEAM_ID) – bis dahin laufen Mitteilungen weiter über Pushover.</p>'}
    <div class="devlist">${st.devices.map((d) => {
      const health = !d.push ? '<span class="status warn">Mitteilungen aus</span>' : delivered(d) ? '<span class="status ok">ok</span>' : d.last_error ? '<span class="status bad">Fehler</span>' : '<span class="status warn">noch nicht getestet</span>';
      return `<div class="dev"><div class="d1">${esc(d.name || 'iPhone')} ${health}<small>${d.app_version ? `App ${esc(d.app_version)} · ` : ''}Live-Aktivität ${d.live ? 'an' : 'aus'} · zuletzt gesehen ${stamp(d.last_seen)} · zuletzt zugestellt ${stamp(d.last_ok)}${d.last_error ? ` · Fehler: ${esc(d.last_error.slice(25, 100))}` : ''}</small></div><button class="btn sm" data-appdel="${esc(d.id)}" aria-label="Gerät entfernen">Entfernen</button></div>`;
    }).join('') || '<div class="dev"><small>Noch kein Gerät angemeldet.</small></div>'}</div>
    <div class="row"><label>Mitteilungen</label><select class="field" data-setting="push_channel" style="width:auto">${[['auto', 'App, sonst Pushover'], ['both', 'App und Pushover'], ['pushover', 'Nur Pushover']].map(([v, l]) => `<option value="${v}" ${ch === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="row"><label>Test an die App</label><div style="display:flex;gap:6px">${NATIVE ? '<button class="btn sm" data-act="app-notif">iOS-Einstellungen</button>' : ''}<button class="btn sm" data-act="app-test">Test</button></div></div>`;
}
let lastEndpoint;
async function loadPushStatus(myEndpoint = lastEndpoint) {
  lastEndpoint = myEndpoint;
  try {
    const st = await api('/push/status');
    $('#devlist') && ($('#devlist').innerHTML = st.devices.length ? st.devices.map((d) => {
      const health = delivered(d) ? '<span class="status ok">ok</span>' : d.fail_count ? `<span class="status bad">${d.fail_count}× Fehler</span>` : '<span class="status warn">noch nicht getestet</span>';
      return `<div class="dev"><div class="d1">${esc(d.device || 'Gerät')}${d.endpoint === myEndpoint ? ' (dieses)' : ''} ${d.muted ? '<span class="status warn">stumm</span>' : health}<small>${d.muted ? 'Pushover übernimmt, Web-Push nur als Ersatz · ' : ''}zuletzt gesehen ${stamp(d.last_seen)} · zuletzt zugestellt ${stamp(d.last_ok)}${d.last_error ? ` · Fehler: ${esc(d.last_error.slice(25, 90))}` : ''}</small></div><div style="display:flex;gap:6px"><button class="btn sm" data-mute="${esc(d.endpoint)}" data-muted="${d.muted ? 0 : 1}">${d.muted ? 'Aktivieren' : 'Stumm'}</button><button class="btn sm" data-pushtest="${esc(d.endpoint)}">Test</button></div></div>`;
    }).join('') : '<div class="dev"><small>Noch kein Gerät angemeldet.</small></div>');
    renderPushover(st.pushover);
    $('#pushlog') && ($('#pushlog').innerHTML = st.log.map((l) => `<div><span class="t">${stamp(l.at)}</span><span>${l.ok ? '✅' : '⚠️'} ${esc(l.title)} · ${l.ok}/${l.devices}${l.detail ? ` · ${esc(l.detail)}` : ''}</span></div>`).join('') || '<div>Noch keine Nachrichten.</div>');
  } catch { /* offline */ }
}

function renderPushover(po) {
  const box = $('#po-box');
  if (!box || !po) return;
  if (!po.connected) {
    box.innerHTML = `<p>Eigene App für Erinnerungen – zuverlässiger als Web-Push, wichtige Aufgaben können Fokus und Lautlos durchbrechen. 30 Tage gratis, danach einmalig ca. 5 € (In-App-Kauf über deine Apple-ID).</p>
      <ol>
        <li><b>Pushover</b> aus dem App Store laden, Konto anlegen und auf iPhone und iPad anmelden.</li>
        <li>Auf <a href="https://pushover.net" target="_blank" rel="noopener" style="color:var(--blue)">pushover.net</a> anmelden → oben rechts <b>Your User Key</b> kopieren.</li>
        <li><a href="https://pushover.net/apps/build" target="_blank" rel="noopener" style="color:var(--blue)">Neue Application anlegen</a>: Name „NTD’s“, Bedingungen anhaken, <b>Create Application</b> → <b>API Token</b> kopieren.</li>
        <li>Beides hier einfügen und verbinden.</li>
      </ol>
      <div class="row"><input class="field" id="po-user" placeholder="User Key (30 Zeichen)" autocomplete="off" autocapitalize="off" spellcheck="false" style="flex:1"></div>
      <div class="row"><input class="field" id="po-token" placeholder="API Token (30 Zeichen)" autocomplete="off" autocapitalize="off" spellcheck="false" style="flex:1"></div>
      <div class="row"><button class="btn sm blue" data-act="po-connect" style="margin-left:auto">Verbinden</button></div>`;
    return;
  }
  const state = delivered(po) ? '<span class="status ok">verbunden · zugestellt</span>' : po.fail_count ? `<span class="status bad">${po.fail_count}× Fehler</span>` : '<span class="status ok">verbunden</span>';
  box.innerHTML = `<div class="row"><label>Status</label>${state}</div>
    <div class="devlist"><div class="dev"><div class="d1">Pushover${po.devices?.length ? ' · ' + po.devices.map(esc).join(', ') : ''}<small>Benutzer ${esc(po.user)} · zuletzt zugestellt ${stamp(po.last_ok)}${po.last_error ? ` · Fehler: ${esc(po.last_error.slice(25, 120))}` : ''}</small></div><button class="btn sm" data-act="po-test">Test</button></div></div>
    <div class="row"><label>Priorität Hoch</label><select class="field" data-setting="pushover_p1" style="width:auto">${[['normal', 'Normal'], ['high', 'Laut, trotz Ruhezeit'], ['emergency', 'Notfall, bis bestätigt']].map(([v, l]) => `<option value="${v}" ${S.settings.pushover_p1 === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <details><summary>Gut zu wissen</summary><p>Deadlines und Standort-Erinnerungen kommen mit hoher Priorität. Ein Notfall-Alarm hört auf, sobald du ihn in Pushover bestätigst oder die Aufgabe in NTD’s abhakst (max. 1 Std.). Tipp: In der Pushover-App „Critical Alerts“ erlauben, dann klingelt der Notfall auch auf lautlos.</p></details>
    <div class="row"><button class="btn sm red" data-act="po-off" style="margin-left:auto">Trennen</button></div>`;
}

// ================================================================ toasts & copy
/** A short message at the bottom, up to three at a time; a tap puts it away. */
function toast(msg, label, action, bad) {
  const box = $('#toasts'), el = document.createElement('div');
  for (const x of $$('.toast', box)) if (!x._action && x.textContent === msg) x.remove();
  while (box.children.length > 2) box.firstElementChild.remove();
  el.className = 'toast' + (bad ? ' bad' : '');
  el.setAttribute('role', bad ? 'alert' : 'status');
  el.innerHTML = `<span>${esc(msg)}</span>${label ? `<button>${esc(label)}</button>` : ''}`;
  el._action = !!label;
  box.appendChild(el);
  const leave = () => { el.classList.add('out'); setTimeout(() => el.remove(), 180); }, timer = setTimeout(leave, label ? 6000 : bad ? 5000 : 3000);
  el.addEventListener('click', (e) => { clearTimeout(timer); el.remove(); if (e.target.closest('button')) { haptic(); action(); } });
}
const copy = (text) => navigator.clipboard?.writeText(text).then(() => { haptic(); toast('Kopiert'); }, () => toast(text));

// ================================================================ events
function bindGlobal() {
  window.addEventListener('hashchange', route);
  document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') chartTip(e); });
  let rz;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      if (!location.hash && parseRoute().name !== S.route.name) route(); // phone and desktop start on different pages
      else if (drawnWide !== isWide() && TWO_COLS.includes(S.route.name) && !isTyping() && !$('.scrim')) render(); // one or two columns
      else $$('.chart').forEach((c) => c._redraw?.());
    }, 150);
  });
  dragInit();
  omniInit();

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.nnew !== undefined || t.dataset.ntext || t.dataset.ntitle) return noteInput(t);
    if (t.dataset.edit && S.expanded) { autosize(t); queueEdit(S.expanded, t.dataset.edit, t.dataset.edit === 'title' ? t.value.replace(/\n/g, ' ') : t.value); }
    if (t.dataset.projNotes) {
      autosize(t);
      const p = project(t.dataset.projNotes);
      p.notes = t.value;
      clearTimeout(t._tm);
      t._tm = setTimeout(() => api('/projects/' + p.id, { method: 'PATCH', body: { notes: p.notes } }).catch(oops), 700);
    }
  });
  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.clinput) { const c = byId(t.dataset.clinput); if (c && t.value.trim()) saveTask(c.id, { title: t.value.trim() }, { silent: true }); }
    if (t.dataset.setting) {
      const k = t.dataset.setting;
      try { await putSettings({ [k]: t.value }); toast('Gespeichert'); } catch (err) { t.value = S.settings[k] ?? ''; oops(err); }
    }
  });
  document.addEventListener('focusin', (e) => noteFocus(e.target));
  document.addEventListener('focusout', (e) => { if (e.target.matches?.('[data-nnew], [data-ntext], [data-ntitle]')) noteLeft(e.target); });
  document.addEventListener('keydown', async (e) => {
    const t = e.target;
    if (noteKey(e)) return;
    if (t.dataset.edit === 'title' && e.key === 'Enter') { e.preventDefault(); collapse(); return; }
    if (t.dataset.clnew !== undefined && e.key === 'Enter') {
      e.preventDefault();
      const v = t.value.trim();
      if (!v) return;
      t.value = '';
      try { await createTask({ title: v, parent_id: t.dataset.clnew }); } catch (err) { t.value = v; return oops(err); }
      render();
      $(`[data-clnew="${t.dataset.clnew}"]`)?.focus();
      return;
    }
    if (t.dataset.clinput && e.key === 'Enter') { e.preventDefault(); t.blur(); $(`[data-clnew]`)?.focus(); return; }
    if (t.dataset.clinput && e.key === 'Backspace' && !t.value) { e.preventDefault(); deleteTask(t.dataset.clinput); return; }
    if (e.key === 'Escape') { if ($('.scrim')) return closePop(); if (S.expanded) return collapse(); }
    if (isTyping() || e.metaKey || e.ctrlKey || e.altKey || $('.scrim')) return;
    if (e.key === 'n' || e.key === 'q' || e.key === '/') { e.preventDefault(); $('#omni-in').focus(); }
    if (e.key === 'f') { e.preventDefault(); go('#/focus'); }
    if (e.key === ' ' && S.route.name === 'focus') { e.preventDefault(); focusClick(!S.focus || S.focus.status === 'ready' ? 'start' : S.focus.status === 'running' ? 'pause' : 'resume'); }
  });

  document.addEventListener('click', async (e) => {
    const el = e.target;
    // the way of the tap, not where the element is now: a sheet that has drawn itself again meanwhile is still a sheet
    const within = (sel) => e.composedPath().some((x) => x.matches?.(sel));
    if (within('.scrim, .scrim-out, .toast')) return; // they handle their own clicks
    if (el.closest('[data-sync]')) return syncNow();
    if (habitClick(el)) return;
    if (noteClick(el, e)) return void e.preventDefault();
    if (el.closest('[data-collapse]')) { e.preventDefault(); return collapse(); }
    const fold = el.closest('[data-fold]');
    if (fold) return toggleFold(fold);
    const wf = el.closest('[data-weekfold]');
    if (wf) return foldWeek(wf);
    const mw = el.closest('[data-mweek]');
    if (mw) { S.misNext = mw.dataset.mweek === '1'; return render(); }
    const mp = el.closest('[data-mpick]');
    if (mp) return pickMission(mp.dataset.mpick);
    const cb = el.closest('[data-cb]');
    if (cb) {
      e.preventDefault(); e.stopPropagation();
      if (S.route.name === 'logbook') return uncompleteFromLog(cb.dataset.cb);
      return tick(cb.dataset.cb);
    }
    const clcb = el.closest('[data-clcb]');
    if (clcb) {
      const c = byId(clcb.dataset.clcb), was = c.completed_at;
      c.completed_at = was ? null : new Date().toISOString();
      haptic(); render();
      send({ op: 'check', id: c.id, checked: !was }, () => { c.completed_at = was; });
      return;
    }
    const cld = el.closest('[data-cldel]');
    if (cld) return deleteTask(cld.dataset.cldel);
    const sr = el.closest('[data-srange]');
    if (sr) { statsRange = sr.dataset.srange; store.set('statsRange', statsRange); return drawStats(); }
    const sp = el.closest('[data-sproj]');
    if (sp) { statsProj = sp.dataset.sproj; return drawStats(); }
    const sfr = el.closest('[data-sfrange]');
    if (sfr) { statsFRange = sfr.dataset.sfrange; store.set('statsFRange', statsFRange); return drawStats(); }
    const sfp = el.closest('[data-sfp]');
    if (sfp) { statsFP = sfp.dataset.sfp; return drawStats(); }
    if (el.closest('.chart')) return chartTip(e);
    const tf = el.closest('[data-tagf]');
    if (tf) { S.tagFilter = tf.dataset.tagf || null; return render(); }
    const nav = el.closest('[data-nav]');
    if (nav) { e.preventDefault(); return go(nav.dataset.nav); }
    const fa = el.closest('[data-fact]');
    if (fa) { e.preventDefault(); return focusClick(fa.dataset.fact); }
    const fl = el.closest('[data-flen]');
    if (fl) { S.focusLen = Number(fl.dataset.flen); store.set('focusLen', S.focusLen); return render(); }
    const day = el.closest('.wk [data-day]');
    if (day) return $(`#d-${day.dataset.day}`)?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
    const add = el.closest('[data-add]');
    if (add) return quickEntry({ ...JSON.parse(add.dataset.add) });
    const popBtn = el.closest('[data-pop]');
    if (popBtn && S.expanded) {
      flushEdits();
      const t = byId(S.expanded);
      const k = popBtn.dataset.pop;
      if (k === 'when') return openWhen(t);
      if (k === 'deadline') return openDeadline(t);
      if (k === 'tags') return openTags(t);
      if (k === 'move') return openMove(t);
      if (k === 'more') return openMore(t);
    }
    const a = el.closest('[data-act]');
    if (a) {
      const k = a.dataset.act, id = a.dataset.id;
      if (k === 'add-checklist' && S.expanded) {
        const card = $(`[data-card="${S.expanded}"]`);
        if (!$('.checklist', card)) $('.c-notes', card).insertAdjacentHTML('afterend', `<div class="checklist"><div class="cl-item"><span style="width:15px"></span><input placeholder="+ Punkt hinzufügen" data-clnew="${S.expanded}"></div></div>`);
        return $('[data-clnew]', card).focus();
      }
      if (k === 'new-list') return openNewList();
      if (k === 'focus-task') return focusWith(id);
      if (k === 'project-menu') return projectMenu(id);
      if (k === 'heading-menu') return headingMenu(id);
      if (k === 'add-heading') return addHeading(id);
      if (k === 'new-project-in') return newProject(id);
      if (k === 'edit-filter') return editFilter(id);
      if (k === 'cal-write') return askCalendar();
      if (k === 'plan-past') { planOpen = !planOpen; planTick(); return; }
      if (k === 'show-done') return showDone(id, a);
      if (k === 'push-on') return enablePush().then(viewSettings);
      if (k === 'push-test' || k === 'push-test-me') return pushTest(a, k === 'push-test-me' ? (await mySub())?.endpoint : undefined);
      if (k === 'add-place') {
        const name = $('#new-place').value.trim();
        if (!name) return $('#new-place').focus();
        return busy(a, async () => {
          const p = await api('/places', { method: 'POST', body: { name } });
          if (!S.places.some((x) => x.id === p.id)) S.places.push(p);
          return viewSettings();
        });
      }
      if (k === 'copy-token') return copy($('#hook-token').textContent);
      if (k === 'po-connect') {
        const user = $('#po-user').value.trim(), token = $('#po-token').value.trim();
        if (!user || !token) return toast('Bitte User Key und API Token eingeben');
        return busy(a, async () => {
          const r = await api('/pushover', { method: 'POST', body: { user, token } });
          toast(`Pushover verbunden ✅${r.muted ? ` · Web-Push auf ${r.muted} iPhone/iPad stumm` : ''}`);
          await api('/pushover/test', { method: 'POST' }).catch(() => {});
          return loadPushStatus();
        });
      }
      if (k === 'po-test') return busy(a, async () => {
        const r = await api('/pushover/test', { method: 'POST' });
        toast(r.ok ? 'An Pushover übergeben ✅' : r.errors?.[0] || 'Fehlgeschlagen', '', null, !r.ok);
        return loadPushStatus();
      });
      if (k === 'health') return connectHealth();
      if (k === 'app-test') return busy(a, async () => {
        const r = await api('/native/test', { method: 'POST' });
        toast(r.ok ? `An ${r.ok} Gerät${r.ok > 1 ? 'e' : ''} zugestellt ✅` : r.errors?.[0] || (r.devices ? 'Nicht zugestellt' : 'Kein Gerät mit Mitteilungen'), '', null, !r.ok);
        return loadAppStatus();
      });
      if (k === 'app-notif') return bridge({ type: 'notificationSettings' });
      if (k === 'po-off') {
        if (!confirm('Pushover trennen? Web-Push ist dann wieder auf allen Geräten aktiv.')) return;
        return busy(a, async () => { await api('/pushover', { method: 'DELETE' }); return loadPushStatus(); });
      }
    }
    const od = el.closest('[data-ord]');
    if (od) return moveDetail(od.dataset.ord, +od.dataset.dir);
    const sw = el.closest('[data-switch]');
    if (sw) return flipSetting(sw);
    if (el.closest('[data-ordreset]')) { S.settings.detail_order = ''; $('#detail-order').innerHTML = detailOrderHtml(); return putSettings({ detail_order: '' }).catch(oops); }
    const ad = el.closest('[data-appdel]');
    if (ad) { if (!confirm('Gerät entfernen? Die App muss sich dort dann neu anmelden.')) return; return busy(ad, async () => { await api('/native/devices/' + ad.dataset.appdel, { method: 'DELETE' }); return loadAppStatus(); }); }
    const mu = el.closest('[data-mute]');
    if (mu) return busy(mu, async () => { await api('/push/mute', { method: 'POST', body: { endpoint: mu.dataset.mute, muted: mu.dataset.muted === '1' } }); return loadPushStatus(); });
    const pt = el.closest('[data-pushtest]');
    if (pt) return pushTest(pt, pt.dataset.pushtest);
    const uncb = el.closest('[data-uncb]');
    if (uncb) return uncompleteFromLog(uncb.dataset.uncb).then(() => showDone(S.route.arg));
    const dp = el.closest('[data-delplace]');
    if (dp) { if (confirm('Ort löschen?')) busy(dp, async () => { await api('/places/' + dp.dataset.delplace, { method: 'DELETE' }); S.places = S.places.filter((p) => p.id !== dp.dataset.delplace); return viewSettings(); }); return; }
    const cp = el.closest('[data-copy]');
    if (cp) return copy(cp.dataset.copy);
    const row = el.closest('[data-open]');
    if (row && S.route.name !== 'logbook') { if (el.closest('a') && !el.closest('a').dataset.open) return; return expand(row.dataset.open); }
    if (S.expanded && !within('.card, #tsheet')) collapse();
  });
}
/** Finished tasks of a project, below its open ones. */
async function showDone(id, btn) {
  const box = $('#proj-done');
  if (!box) return;
  if (btn && box.innerHTML) { box.innerHTML = ''; return; } // a second tap closes them
  await busy(btn, async () => {
    const { tasks } = await api('/tasks/completed?limit=300&project=' + encodeURIComponent(id));
    box.innerHTML = `<div class="sec crd"><div class="sec-h">${li('logbook')}Erledigt<span class="meta">${S.doneIn[id] || tasks.length}</span></div>${tasks.map((t) => rowHtml(t, { done: true, showProject: false }).replace('data-cb=', 'data-uncb=')).join('') || '<div class="empty">Noch nichts erledigt</div>'}</div>`;
  });
}
const pushTest = (btn, endpoint) => busy(btn, async () => {
  const r = await api('/push/test', { method: 'POST', body: { endpoint } });
  toast(r.ok ? `Zugestellt an ${r.ok} von ${r.devices} Gerät${r.devices === 1 ? '' : 'en'} ✅` : 'Nicht zugestellt, siehe Status', '', null, !r.ok);
  return loadPushStatus(btn.dataset.act === 'push-test-me' ? endpoint : undefined);
});

boot();
