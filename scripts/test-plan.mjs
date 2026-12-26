// The time grid of „Heute“: what is shown, where it sits, what counts as free. node scripts/test-plan.mjs
import assert from 'node:assert/strict';
import { planSplit, planLayout, eventSlots, PX } from '../public/js/plan.js';
const M = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const ev = (k, a, b) => ({ k, ev: {}, s: M(a), e: M(b) }), tk = (k, at, d = 0, h = 44) => ({ k, task: {}, s: M(at), d, h });
const ks = (l) => l.map((x) => x.k).join(' ');
const plan = (items, now, open) => { const n = M(now), S = planSplit(items, n, open); return { S, L: planLayout({ evs: S.show.filter((x) => x.ev), tasks: S.show.filter((x) => x.task), now: n, from: S.from, cut: S.cut }) }; };
const near = (a, b, t = 1.5) => assert.ok(Math.abs(a - b) <= t, `${a} ≠ ${b}`);
let n = 0; const ok = (name, f) => { f(); n++; console.log('✓', name); };

ok('the line sits inside a running appointment, at the share that is over', () => {
  const { L } = plan([ev('a', '19:00', '19:45'), tk('t', '20:15', 5)], '19:19'), b = L.blocks[0];
  assert.ok(b.live && L.now.live); near((L.now.y - b.y) / b.h, 19 / 45, .03); near(b.gone, 19 * PX);
});
ok('heights and distances are to scale', () => {
  const { L } = plan([ev('a', '10:00', '10:45'), ev('b', '11:00', '12:30')], '10:00'), [a, b] = L.blocks;
  near(b.h + 2, 2 * (a.h + 2)); near(b.y - a.y, 60 * PX);
  const y = Object.fromEntries(L.lines.map((l) => [l.m, l.y])); near(y[660] - y[600], 60 * PX, .01); near(b.y, y[660]);
});
ok('long free time is one strip with the real length, short one stays', () => {
  const { L } = plan([ev('a', '10:00', '11:00'), ev('b', '11:40', '12:00'), ev('c', '15:30', '16:00')], '10:10');
  assert.deepEqual(L.gaps.map((g) => g.free), [210]); near(L.blocks[2].y - (L.blocks[1].y + L.blocks[1].h), 42);
  assert.ok(L.lines.some((l) => l.m === M('15:30')));
});
ok('free counts from the end of the task, not of its card', () => {
  const { L } = plan([tk('t', '20:15', 5, 80), tk('u', '22:30')], '20:00'); assert.deepEqual(L.gaps.map((g) => g.free), [130]);
});
ok('nothing on until later: the line on top, then the free time', () => {
  const { S, L } = plan([ev('a', '09:00', '09:30')], '06:50'); assert.equal(S.from, M('06:50')); assert.equal(L.now.y, 0); assert.deepEqual(L.gaps.map((g) => g.free), [130]);
});
ok('what is over is folded, late tasks stay visible', () => {
  const items = [ev('x', '09:00', '09:30'), tk('late', '09:45'), ev('a', '10:00', '11:30'), tk('t', '11:45', 60)];
  const { S } = plan(items, '10:40'); assert.equal(ks(S.past), 'x'); assert.equal(ks(S.late), 'late'); assert.equal(ks(S.show), 'a t');
  const o = plan(items, '10:40', true); assert.equal(o.S.show.length, 4); assert.equal(o.S.from, M('09:00')); assert.ok(o.L.blocks[0].past); assert.ok(o.L.gaps.every((g) => !g.free));
  const e = plan(items, '21:00'); assert.equal(e.S.show.length, 0); assert.equal(ks(e.S.past), 'x a'); assert.equal(ks(e.S.late), 'late t');
});
ok('a task without a duration stays half an hour in the grid', () => {
  assert.equal(ks(plan([tk('t', '14:00'), ev('a', '15:00', '16:00')], '14:20').S.show), 't a'); assert.equal(ks(plan([tk('t', '14:00'), ev('a', '15:00', '16:00')], '14:30').S.late), 't');
});
ok('of something that has been running for hours only two are drawn', () => {
  const { S, L } = plan([ev('all', '08:00', '18:00'), ev('old', '09:00', '10:00'), tk('t', '13:00')], '14:10');
  assert.ok(S.cut); assert.equal(S.from, M('12:10')); assert.equal(ks(S.past), 'old'); assert.equal(ks(S.show), 'all t'); assert.ok(L.blocks[0].cut); near(L.now.y, 120 * PX, .01); near(L.blocks[0].h, 350 * PX - 2, .01);
  assert.ok(!L.lines.some((l) => l.m === M('12:10')));
});
ok('cards never cover each other, the bar stays at the real time', () => {
  const { L } = plan([tk('a', '14:00', 20, 60), tk('b', '14:15', 0, 60), tk('c', '14:20', 10, 60), tk('d', '18:00')], '13:50');
  L.cards.slice(1).forEach((c, i) => assert.ok(c.y >= L.cards[i].y + L.cards[i].h)); near(L.cards[1].bar.y - L.cards[0].bar.y, 15 * PX); assert.equal(L.cards[1].bar.h, 4);
  assert.ok(L.gaps[0].y >= L.cards[2].y + L.cards[2].h - 2); assert.ok(L.h >= L.cards[3].y + L.cards[3].h);
});
ok('a task with a duration is as long as it takes', () => { near(plan([tk('a', '11:45', 60)], '11:00').L.cards[0].h, 60 * PX - 3, .01); });
ok('same start: side by side; later start: indented on top', () => {
  const s = eventSlots([ev('a', '10:00', '11:30'), ev('b', '11:00', '11:30'), ev('c', '13:00', '14:00'), ev('d', '13:00', '13:30')].map((x) => x)), v = [...s.values()];
  assert.deepEqual(v.map((x) => [x.level, x.n]), [[0, 1], [1, 1], [0, 2], [0, 2]]); near(v[1].x, .28, .001); near(v[3].x, .5, .001); assert.ok(v.every((x) => x.x + x.w <= 1.001));
});
ok('text ends where another one lies on top', () => { const b = plan([ev('a', '10:00', '12:00'), ev('b', '10:30', '11:00')], '09:00').L.blocks; assert.equal(b[0].lines, 2); });
ok('half an hour has room for title and time, five minutes for the title', () => { const b = plan([ev('a', '10:00', '10:30'), ev('b', '12:00', '12:05')], '09:00').L.blocks; assert.equal(b[0].lines, 2); assert.equal(b[1].lines, 1); assert.equal(b[1].h, 17); });
ok('until midnight: no line after 24:00', () => { const { L } = plan([ev('a', '22:00', '24:00'), tk('t', '23:50', 60)], '21:30'); assert.ok(L.lines.every((l) => l.m <= 1440)); near(L.cards[0].bar.h, 10 * PX - 2, .01); });
ok('no two labels touch, none under the clock', () => {
  for (let now = 0; now < 1440; now += 7) for (const items of [[ev('a', '09:50', '11:10'), tk('b', '11:05', 0, 60), ev('c', '14:55', '15:20'), tk('d', '19:10', 45), ev('e', '22:59', '23:30')]]) {
    const S = planSplit(items, now); if (!S.show.length) continue;
    const L = planLayout({ evs: S.show.filter((x) => x.ev), tasks: S.show.filter((x) => x.task), now, from: S.from, cut: S.cut }), y = [...L.lines.filter((l) => l.label).map((l) => l.y), L.now.y].sort((a, b) => a - b);
    y.slice(1).forEach((v, i) => assert.ok(v - y[i] >= 16.9, `${now}: ${v - y[i]}`)); assert.ok([...L.blocks, ...L.cards].every((b) => b.y >= 0 && b.y + b.h <= L.h + 1), String(now));
  }
});
console.log(`plan: ${n} groups ok`);
