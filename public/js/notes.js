// Rules for „Notizen“ – one module for the web app (public/js/app.js) and the Worker (src/notes.js).
// A note: { id, day, text, who, status, created_at, parent?, labels?, ref? }; parent = the line it is written under. A label: { name, color }.

export const LABEL_COLORS = [['#4a8cf7', 'Blau'], ['#f0a020', 'Gelb'], ['#35b26a', 'Grün'], ['#af62e0', 'Lila'], ['#ff6259', 'Rot'], ['#1fb0a6', 'Türkis'], ['#ef6fa8', 'Rosa'], ['#8e8e96', 'Grau']];
/** The first colour no label has yet. */
export const freeColor = (labels) => (LABEL_COLORS.find(([c]) => !labels.some((l) => l.color === c)) || LABEL_COLORS[labels.length % LABEL_COLORS.length])[0];
export const cleanLabel = (v) => String(v ?? '').replace(/[#,\s]+/g, ' ').trim().slice(0, 30).trim();
const low = (s) => s.toLowerCase(); // SQLite's NOCASE does not know Ä = ä
export const findLabel = (labels, name) => labels.find((l) => low(l.name) === low(name));
/** Names as the labels are written, each once. New ones stay as they are. */
export const ownNames = (labels, names) => (names || []).map(cleanLabel).filter(Boolean).reduce((out, n) => (out.some((x) => low(x) === low(n)) ? out : [...out, findLabel(labels, n)?.name || n]), []);

/** „Andere Lampe? #Idee“ → { text: 'Andere Lampe?', labels: ['Idee'] }. #4711 is a number, and a line that is nothing but labels stays as it is. */
export function hashtags(text) {
  const labels = [], rest = text.replace(/(^|\s)#(\p{L}[\p{L}\d_-]*)/gu, (_, gap, name) => { labels.push(name); return gap; }).replace(/\s+/g, ' ').trim();
  return labels.length && rest ? { text: rest, labels } : { text: text.replace(/\s+/g, ' ').trim(), labels: [] };
}
/** Everything written under a line, as a list: goes along into the task or project it becomes. */
export const linesUnder = (id, notes, depth = 0) => notes.filter((n) => n.parent === id).flatMap((n) => [`${'  '.repeat(depth)}- ${n.text}`, ...linesUnder(n.id, notes, depth + 1)]);
/** The words of a search: all have to be in the line, its labels or the line above it, but one of them at least in the line itself. */
export function noteHit(n, words, parent) {
  const own = low(`${n.text} ${(n.labels || []).join(' ')}`), all = parent ? `${own} ${low(parent.text)}` : own;
  return words.every((w) => all.includes(w)) && words.some((w) => own.includes(w));
}
