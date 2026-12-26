// The day plan of „Heute“ as a time grid: what is in it and where it sits. Pure calculation, no DOM (tested by scripts/test-plan.mjs).
// All times are minutes of the day. An item is an appointment { k, ev, s, e } or a task { k, task, s, d } (d = duration, 0 = none).
export const PX = 1.6; // height of a minute: an hour is 96 px
const GRACE = 30;      // a task without a duration stays in the grid that long after its time
const BACK = 120;      // of something running for hours, only the last two are drawn
const GAP = 45;        // free time longer than this becomes a strip …
const STRIP = 40;      // … of this height
const MIN_EV = 17;     // px, one line of text
export const TIGHT = 42; // px, below that a block has less padding, so that half an hour still shows its time
const NEAR = 18;       // px, two labels closer than this would touch

export const SNAP = 15; // minutes, steps while dragging

const isEv = (it) => !!it.ev;
const until = (it) => (isEv(it) ? it.e : it.s + Math.max(it.d, GRACE));

/** What the plan shows at `now`: `show` = in the grid from minute `from` on, `past` = appointments before that (folded), `late` = tasks before that. `full`: something is being dragged, so the hour that is running can be reached from its start. */
export function planSplit(items, now, open = false, full = false) {
  if (full) { const s = planSplit(items, now, open), from = Math.min(s.from, Math.floor(now / 60) * 60); return { ...s, from, cut: s.cut && from === s.from }; }
  const ahead = items.filter((it) => until(it) > now);
  if (open) return { from: Math.min(now, ...items.map((it) => it.s)), cut: false, show: items, past: [], late: [] };
  if (!ahead.length) return { from: now, cut: false, show: [], past: items.filter(isEv), late: items.filter((it) => !isEv(it)) };
  const first = Math.min(now, ...ahead.map((it) => it.s)), from = Math.max(first, now - BACK);
  const show = items.filter((it) => ahead.includes(it) || (isEv(it) ? it.e : it.s) > from);
  const rest = items.filter((it) => !show.includes(it));
  return { from, cut: from > first, show, past: rest.filter(isEv), late: rest.filter((it) => !isEv(it)) };
}

/** The time something lands on when its top is `y` px below the start of the grid; `len` = minutes it takes, `min` = earliest time. */
export function dropTime(y, from, len = 0, min = from) {
  const m = Math.round((from + y / PX) / SNAP) * SNAP;
  return Math.max(0, Math.ceil(min / SNAP) * SNAP, Math.min(m, Math.floor((1440 - Math.max(SNAP, len)) / SNAP) * SNAP));
}

/** Appointments at the same time: started together = next to each other, a later one = indented on top of the earlier one. x and w are shares of the column. */
export function eventSlots(evs) {
  const list = evs.map((v) => ({ v, s: v.s, e: Math.max(v.e, v.s + (MIN_EV + 2) / PX) })).sort((a, b) => a.s - b.s || b.e - a.e);
  const groups = [];
  for (const it of list) {
    const g = groups.at(-1);
    if (g && (it.s - g.s) * PX < NEAR + 2 && g.items.some((x) => x.e > it.s)) { g.items.push(it); g.e = Math.max(g.e, it.e); } else groups.push({ s: it.s, e: it.e, items: [it] });
  }
  const out = new Map();
  groups.forEach((g, i) => {
    const used = groups.slice(0, i).filter((x) => x.e > g.s).map((x) => x.level);
    g.level = 0;
    while (used.includes(g.level)) g.level++;
    const left = Math.min(g.level, 2) * .28, w = (1 - left) / g.items.length;
    g.items.forEach((it, n) => out.set(it.v, { x: left + n * w, w, level: g.level, n: g.items.length }));
  });
  return out;
}

/**
 * Positions in px. `tasks` carry `h`, the height their card needs. Everything is drawn to scale; only long free time is cut to a strip.
 * `full`: nothing is cut and the grid goes on until midnight, so that every time can be a target.
 * Cards never cover each other: one that starts while the card above is still there moves down, its bar stays at the real time.
 */
export function planLayout({ evs, tasks, now, from, cut = false, full = false }) {
  let low = -Infinity;
  const cards = [...tasks].sort((a, b) => a.s - b.s).map((t) => {
    const s = Math.max(t.s, from), len = Math.max(0, Math.min(t.s + t.d, 1440) - s), h = Math.max(t.h, len * PX - 3), top = Math.max(s, low);
    low = top + (h + 4) / PX;
    return { t, s, len, h, top, end: top + h / PX };
  });
  const occ = [...evs.map((e) => [Math.max(e.s, from), Math.max(e.e, e.s + MIN_EV / PX)]), ...cards.map((c) => [c.s, c.end]), [now, now]].sort((a, b) => a[0] - b[0]);
  const real = [...evs.map((e) => [e.s, e.e]), ...tasks.map((t) => [t.s, t.s + t.d]), [now, now]];

  // stretches drawn to scale, with a strip between them
  const parts = [], gaps = [];
  let start = from, end = from, y = 0;
  const close = () => { parts.push({ a: start, b: end, y, h: (end - start) * PX }); y += (end - start) * PX; };
  for (const [a, b] of occ) {
    if (a - end > GAP && !full) {
      close();
      const busy = Math.max(...real.filter((r) => r[0] <= end).map((r) => r[1])); // the card may be longer than the task takes
      gaps.push({ y, h: STRIP, free: a > now ? a - busy : 0 });
      y += STRIP; start = a;
    }
    end = Math.max(end, b);
  }
  if (full) end = Math.max(end, 1440);
  close();
  const at = (m) => { const p = parts.find((x) => m >= x.a && m <= x.b + .01) || parts.at(-1); return p.y + (m - p.a) * PX; };

  const lines = [];
  for (const [i, p] of parts.entries()) {
    const exact = p.a % 60 && !(cut && !i) ? [p.a] : [], hours = [];
    for (let m = Math.ceil(p.a / 60) * 60; m <= Math.min(p.b, 1440); m += 60) if (!exact.length || (m - p.a) * PX >= NEAR) hours.push(m);
    for (const m of [...exact, ...hours]) lines.push({ m, y: at(m), label: Math.abs(m - now) * PX >= NEAR - 1 });
  }
  const slots = eventSlots(evs);
  const blocks = evs.map((e) => {
    const s = Math.max(e.s, from), h = Math.max(MIN_EV, (e.e - s) * PX - 2), slot = slots.get(e);
    // text only as far down as the next one lies on top
    const over = evs.filter((x) => slots.get(x).level > slot.level && x.s > s && x.s < e.e).map((x) => (x.s - s) * PX);
    return { it: e, y: at(s) + 1, h, ...slot, cut: e.s < from, past: e.e <= now, live: e.s <= now && e.e > now, gone: Math.max(0, Math.min(h, (now - s) * PX - 1)), lines: Math.max(1, Math.floor((Math.min(h, ...over) - (h < TIGHT ? 3 : 5)) / 16.6)) };
  });
  return {
    lines, gaps, blocks,
    cards: cards.map((c) => ({ it: c.t, y: at(c.top) + 1, h: c.h, bar: { y: at(c.s) + 1, h: Math.max(4, c.len * PX - 2) } })),
    now: { y: at(now), live: blocks.some((b) => b.live) },
    h: y + 4,
  };
}
