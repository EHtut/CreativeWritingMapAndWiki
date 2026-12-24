// Tests for how much of a line the map draws (trim.js): what's in view must be the same as if all
// of it were drawn. Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/atlas.js');
const T = require('../public/trim.js');

const L = A.lib;
// A ragged coast of n points, about r from the middle.
const coast = (n, r, seed) => { const rnd = L.rng(seed); return Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, d = r * (1 + 0.25 * Math.sin(a * 5) + 0.12 * Math.sin(a * 17 + 1) + 0.004 * (rnd() - 0.5)); return [500 + Math.cos(a) * d, 300 + Math.sin(a) * d]; }); };
const off = (p, pts, closed) => L.lineDist(p, pts, closed);
const WINDOWS = [[440, 250, 520, 310], [600, 280, 720, 360], [690, 100, 900, 330], [495, 295, 497, 297], [200, 50, 800, 550], [505, 80, 560, 140]];

test('an area trimmed to a window has the same ground in it there', () => {
  for (const seed of [1, 2, 3]) {
    const pts = coast(2400, 200, seed), rnd = L.rng(seed + 50);
    for (const box of WINDOWS) {
      const at = T.ring(pts, box, 0);
      assert.ok(at && at.length <= pts.length);
      for (let i = 0; i < 400; i++) { const p = [L.lerp(box[0], box[2], rnd()), L.lerp(box[1], box[3], rnd())]; assert.equal(L.inPoly(p, at), L.inPoly(p, pts), `at ${p} in ${box}`); }
    }
    // Most of it is out of a small window, and there's nothing to draw where it isn't.
    assert.ok(T.ring(pts, WINDOWS[1], 0).length < pts.length / 5);
    assert.equal(T.ring(pts, [900, 900, 950, 950], 0), null);
  }
});

test('points left out move a line by no more than was allowed', () => {
  const pts = coast(3000, 200, 4), line = pts.slice(0, 1200);
  for (const fine of [0.1, 0.5, 2]) {
    const thin = T.thin(pts, true, fine), short = T.thin(line, false, fine), whole = T.whole(line, false, WINDOWS[4], fine), at = T.ring(pts, WINDOWS[4], fine);
    assert.ok(line.every((p) => off(p, whole, false) <= fine + 1e-6) && pts.every((p) => !L.inBB(p, WINDOWS[4], 0) || off(p, at, true) <= fine + 1e-6), 'no further off than ' + fine);
    assert.ok(pts.every((p) => off(p, thin, true) <= fine * 2) && line.every((p) => off(p, short, false) <= fine * 2), 'nor much further with a few points put back');
    assert.ok(thin.every((p) => pts.includes(p)), 'and all it has are points of the line');
    assert.equal(T.thin(pts, true, fine), thin, 'the same one is given again');
    assert.deepEqual([short[0], short[short.length - 1]], [line[0], line[line.length - 1]], 'both its ends stay');
  }
  assert.ok(T.thin(pts, true, 0.5).length < pts.length / 4);
  // A straight line keeps a few points all along it: it bends, on a globe.
  const flat = Array.from({ length: 401 }, (_, i) => [i, 100]), few = T.thin(flat, false, 1);
  assert.ok(few.length > 10 && few.length < 40 && few.every((p, i) => !i || p[0] - few[i - 1][0] < 27));
});

test('every bit of a line that shows in a window is in its pieces', () => {
  const pts = coast(2400, 200, 5);
  for (const [line, closed] of [[pts, true], [pts.slice(100, 1900), false]]) for (const box of WINDOWS) {
    const all = T.pieces(line, closed, box, 0), whole = closed ? line.concat([line[0]]) : line;
    for (let i = 1; i < whole.length; i++) {
      const p = [(whole[i - 1][0] + whole[i][0]) / 2, (whole[i - 1][1] + whole[i][1]) / 2];
      if (p[0] < box[0] || p[0] > box[2] || p[1] < box[1] || p[1] > box[3]) continue;
      assert.ok(all.some((q) => off(p, q, false) < 1e-6), `${p} shows in ${box}`);
    }
    assert.ok(all.every((q) => q.length > 1));
  }
  assert.deepEqual(T.pieces(pts, true, [900, 900, 950, 950], 0), []);
  assert.deepEqual(T.pieces([[0, 0], [100, 0], [100, 100]], false, [-10, 40, 50, 60], 0), [], 'nor one that only goes round it');
});

test('a dashed line is never cut short, and close up lines are curved', () => {
  const pts = coast(900, 200, 6).slice(0, 700), all = T.whole(pts, false, WINDOWS[4], 0.4);
  assert.deepEqual([all[0], all[all.length - 1]], [pts[0], pts[699]]);
  assert.equal(T.whole(pts, false, [900, 900, 950, 950], 0.4), null);
  // The size it's drawn for goes in steps, so zooming in a little changes nothing.
  assert.equal(T.sizeOf(3), T.sizeOf(3.1));
  assert.ok(T.sizeOf(12) > T.sizeOf(3) && T.fineAt(12) < T.fineAt(3));
  const near = T.frame(WINDOWS[0], T.sizeOf(20)), far = T.frame(WINDOWS[0], T.sizeOf(2));
  assert.deepEqual([near.curved, near.fine, far.curved, far.fine > 0], [true, 0, false, true]);
  assert.match(T.areas([coast(300, 60, 7)], near), /^M[^M]*[CQ][^M]*Z$/);
  assert.match(T.areas([coast(300, 60, 7)], far), /^M[^MCQ]*Z$/);
  assert.equal(T.areas([coast(300, 60, 7)], T.frame([900, 900, 950, 950], T.sizeOf(2))), '');
  assert.ok(T.lines([{ pts, closed: false }], far).length < T.dashed([{ pts, closed: false }], far).length);
});
