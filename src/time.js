// Time zone helpers. All task dates/times are stored as local (owner's zone) values;
// notification instants are stored as UTC ISO strings.
export { addDays, isoWeekday } from '../public/js/parse.js';
export { advance, nextOccurrence } from '../public/js/rules.js';

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Building an Intl.DateTimeFormat is expensive (zone data lookup) – build one per zone and reuse it.
const FMT = new Map();
function parts(date, tz) {
  let f = FMT.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short',
    });
    FMT.set(tz, f);
  }
  const out = {};
  for (const p of f.formatToParts(date)) out[p.type] = p.value;
  return out;
}

export function offsetMin(date, tz) {
  const p = parts(date, tz);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** Local date ("YYYY-MM-DD") + time ("HH:MM") in tz -> Date (UTC instant). */
export function zonedToUtc(dateStr, timeStr, tz) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = (timeStr || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const off1 = offsetMin(new Date(guess), tz);
  let t = guess - off1 * 60000;
  const off2 = offsetMin(new Date(t), tz);
  if (off2 !== off1) t = guess - off2 * 60000;
  return new Date(t);
}

/** Date -> {date:"YYYY-MM-DD", time:"HH:MM"} in tz. */
export function localNow(tz, date = new Date()) {
  const p = parts(date, tz);
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
