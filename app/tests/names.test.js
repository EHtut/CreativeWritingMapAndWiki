// Tests for app/public/names.js (where the names on the map go). Run with: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const N = require('../public/names.js');
const A = require('../public/atlas.js');
const L = A.lib;

const ring = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * 6.283) * r, cy + Math.sin(i / n * 6.283) * r]);
const meet = (p, q) => p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
const box = (at, r) => [at[0] - r, at[1] - r, at[0] + r, at[1] + r];
// Towns with names w pixels wide and 20 high, and their dots.
const towns = (list, k = 1) => ({
  names: list.map(([id, at, w, rank]) => ({ id, rank: rank || 1, spots: N.beside(at, w || 80, 20, 8) })),
  blocks: list.map(([id, at]) => ({ box: box([at[0] * k, at[1] * k], 8), of: id }))
});
const lay = (list, o) => { const t = towns(list, (o && o.k) || 1); return N.lay(t.names, { k: 1, blocks: t.blocks, ...o }); };
const boxes = (out) => [...out.values()].map((p) => p.box);
const clashes = (bs) => bs.reduce((n, p, i) => n + bs.slice(i + 1).filter((q) => meet(p, q)).length, 0);

test('a long name can be broken in two, where the halves are most alike', () => {
  const wide = (s) => s.length;
  assert.deepEqual(N.forms('The Silver Tower of Marchwick', wide), [{ text: 'The Silver Tower of Marchwick', w: 29, lines: 1 }, { text: 'The Silver Tower\nof Marchwick', w: 16, lines: 2 }]);
  assert.equal(N.forms('Dunmor', wide).length, 1);
  assert.equal(N.forms('Cold Ford', wide).length, 1, 'a short one is left in one line');
  assert.equal(N.forms('Thornwick-on-the-Wend', wide).length, 1, 'and so is one word');
});

test('a town’s name goes beside its dot, to the right if it can', () => {
  const out = lay([['a', [100, 100]]]);
  assert.equal(out.get('a').spot.key, 'r');
  assert.ok(N.beside([100, 100], 80, 20, 8).every((s) => !meet([100 + s.dx - 40, 100 + s.dy - 10, 100 + s.dx + 40, 100 + s.dy + 10], box([100, 100], 5))), 'no spot covers the dot');
});

test('names keep off each other and off each other’s dots', () => {
  // Two towns side by side, and one just under them.
  const list = [['west', [100, 100]], ['east', [130, 100]], ['south', [112, 124]]], out = lay(list);
  assert.equal(out.size, 3);
  assert.equal(clashes(boxes(out)), 0);
  for (const [id, { box: b }] of out) for (const [other, at] of list) if (other !== id) assert.ok(!meet(b, box(at, 5)), id + ' is clear of ' + other); // (touching a dot's margin is no matter)
  // Any number of them, anywhere, at any zoom.
  const rnd = L.rng(5);
  for (const k of [0.5, 1, 3]) {
    const many = Array.from({ length: 80 }, (_, i) => ['t' + i, [rnd() * 900, rnd() * 600], 50 + rnd() * 120, rnd()]), got = lay(many, { k });
    assert.equal(clashes(boxes(got)), 0, 'none overlap at ' + k);
    assert.ok(got.size > 25, got.size + ' of 80 have room at ' + k);
  }
});

test('a name isn’t put where it could be taken for the next town’s', () => {
  // Right of the first town, its name would run up to the second one's dot.
  const list = [['fort', [100, 100], 60], ['castle', [190, 100], 60]], alone = lay(list.slice(0, 1)).get('fort'), both = lay(list).get('fort');
  assert.equal(alone.spot.key, 'r');
  assert.ok(!meet(both.box, [170, 84, 210, 116]), 'it keeps its distance: ' + both.spot.key);
});

test('where there isn’t room for all, the least important wait until you zoom in', () => {
  const crowd = Array.from({ length: 30 }, (_, i) => ['t' + String(i).padStart(2, '0'), [100 + (i % 6) * 14, 100 + Math.floor(i / 6) * 12], 90, 30 - i]);
  const far = lay(crowd), near = lay(crowd, { k: 12 });
  assert.ok(far.size > 0 && far.size < 12, far.size + ' fit');
  assert.ok(far.has('t00'), 'the most important is there');
  assert.equal(near.size, 30, 'zoomed in, they all are');
  assert.equal(clashes(boxes(near)), 0);
  // One that has to be there (it's picked) is, and the others make way.
  const hidden = crowd.map(([id]) => id).filter((id) => !far.has(id)).pop(), must = lay(crowd, { must: hidden });
  assert.ok(must.has(hidden));
  assert.equal(clashes(boxes(must)), 0);
  assert.deepEqual([...lay(crowd, { must: 'nobody' }).keys()], [...far.keys()], 'one with no name there changes nothing');
});

test('a name with many places to go makes way for one with few', () => {
  // The town's right side is all that's free, and the region's name would sit there too.
  const wide = { poly: [[60, 40], [460, 40], [460, 240], [60, 240]] }, st = N.stretches(wide);
  const town = { id: 'town', rank: 1, spots: N.beside([180, 140], 80, 20, 8) }, region = { id: 'realm', rank: 9, spots: N.inArea(st, 1, 180, 30, false) };
  const blocks = [{ box: [80, 110, 172, 170] }, { box: [172, 100, 200, 131] }, { box: [172, 149, 200, 180] }];
  assert.ok(meet(N.lay([region], { k: 1 }).get('realm').box, N.lay([town], { k: 1, blocks }).get('town').box), 'each alone would be where the other is');
  const out = N.lay([region, town], { k: 1, blocks });
  assert.deepEqual([...out.keys()].sort(), ['realm', 'town'], 'both are there');
  assert.equal(out.get('town').spot.key, 'r');
  assert.equal(clashes(boxes(out)), 0);
});

test('names stay where they were while you zoom, unless another place is much better', () => {
  // Nothing in the way any more, but the name that went left stays there: only a little worse.
  const alone = towns([['a', [100, 100]]]), left = N.lay([{ id: 'a', rank: 1, spots: alone.names[0].spots.filter((s) => s.key === 'l') }], { k: 1 });
  assert.equal(N.lay(alone.names, { k: 1.02, was: left }).get('a').spot.key, 'l');
  assert.equal(N.lay(alone.names, { k: 1.02 }).get('a').spot.key, 'r');
  // On paper they'd stay for more than that (a picture of what's on the screen has them where they are there).
  const peaks = [{ box: left.get('a').box }];
  assert.equal(N.lay(alone.names, { k: 1, was: left, peaks }).get('a').spot.key, 'r');
  assert.equal(N.lay(alone.names, { k: 1, was: left, peaks, stay: 100 }).get('a').spot.key, 'l');
  // A place that costs a lot is given up, though.
  const st = N.stretches({ poly: ring(100, 100, 40) }), spots = N.inArea(st, 1, 60, 20, true), out = N.lay([{ id: 'w', rank: 1, spots: spots.filter((s) => s.key === 'l') }], { k: 1 });
  assert.notEqual(N.lay([{ id: 'w', rank: 1, spots }], { k: 1, was: out }).get('w').spot.key, 'l');
});

test('an area’s name goes across it where it’s wide, and waits while it’s far too small', () => {
  // A wide foot below a narrow neck: the name fits in the foot.
  const boot = { poly: [[80, 0], [120, 0], [120, 100], [400, 100], [400, 200], [80, 200]] }, st = N.stretches(boot);
  const { box: b } = N.lay([{ id: 'boot', rank: 1, spots: N.inArea(st, 1, 200, 24, false) }], { k: 1 }).get('boot');
  assert.ok(b[0] >= 80 && b[2] <= 400 && b[1] >= 100 && b[3] <= 200, 'in the foot: ' + b.map(Math.round));
  const tiny = N.stretches({ poly: ring(100, 100, 20) });
  assert.equal(N.lay([{ id: 'x', rank: 1, spots: N.inArea(tiny, 1, 200, 24, false) }], { k: 1 }).size, 0, 'a region far smaller than its name');
  assert.equal(N.lay([{ id: 'x', rank: 1, spots: N.inArea(tiny, 6, 200, 24, false) }], { k: 6 }).size, 1, 'has it once you’re closer');
  const beside = N.lay([{ id: 'x', rank: 1, spots: N.inArea(tiny, 1, 200, 24, true) }], { k: 1 }).get('x');
  assert.ok(!meet(beside.box, box([100, 100], 14)), 'a small wood’s goes just outside it');
  // A hole in it (a lake) isn't written across.
  const holed = N.stretches({ poly: ring(300, 300, 150), rings: [ring(300, 300, 150), ring(300, 300, 60).reverse()] });
  assert.ok(holed.rows.every((r) => Math.abs(r.y - 300) > 60 || r.x1 <= 300 || r.x0 >= 300));
});

test('names keep off the coast, the rivers and the mountains where they can', () => {
  const none = { coasts: { list: [] }, lakes: [], rivers: [], roads: [], tunnels: [], borders: [], lanes: [] };
  assert.equal(N.inkOf(none)(0, 0, 100, 100), 0);
  // The lengths under a box are what's drawn there.
  const under = N.inkOf({ ...none, coasts: { list: [{ pts: [[-200, 0], [400, 0], [400, 200], [-200, 200]], closed: true }] }, rivers: [{ pts: [[130, 20], [130, 180]] }], roads: [{ pts: [[300, 20], [300, 180]] }] });
  assert.ok(Math.abs(under(-210, -10, 410, 210) - (1600 + 160 + 80)) < 1);
  assert.ok(Math.abs(under(120, 40, 140, 60) - 20) < 2);
  assert.equal(under(20, 40, 60, 60), 0);
  // A town whose name would have a river through it has it somewhere clear of the river.
  const one = towns([['a', [90, 100]]]), wet = (p) => p.box[0] < 130 && p.box[2] > 130;
  assert.ok(wet(N.lay(one.names, { k: 1 }).get('a')) && !wet(N.lay(one.names, { k: 1, under }).get('a')));
  // And one with mountains to its right has it on the left.
  const peaks = [{ box: [105, 60, 190, 140] }];
  assert.match(N.lay(one.names, { k: 1, peaks }).get('a').spot.key, /l/);
});

test('a name can run along a line, the right way up, and best where that’s long and straight', () => {
  const zigzag = Array.from({ length: 40 }, (_, i) => [i * 12, i % 2 ? 60 : 0]);
  const flat = N.along([[0, 0], [400, 0]], 1, 80, 16, 4), back = N.along([[400, 90], [0, 0]], 1, 80, 16, 4);
  assert.ok(flat.length && flat.every((c) => Math.abs(c.rot) < 1e-6 && Math.abs(c.dy) >= 4 + 8), 'over it or under it, and clear of it');
  assert.ok(back.length && back.every((c) => c.rot > 0 && c.rot < 90), 'whichever way it was drawn');
  assert.ok(back[0].w > flat[0].w * 0.9 && back[0].h > flat[0].h, 'and a turned name takes up more height');
  const least = (pts) => Math.min(...N.along(pts, 1, 80, 16, 4).map((c) => c.cost));
  assert.ok(least([[0, 0], [30, 0]]) > least([[0, 0], [400, 0]]) + 5, 'it would sooner go elsewhere than along one that’s too short');
  assert.ok(least(zigzag) > least([[0, 0], [400, 0]]) + 1, 'or one that’s all bends');
});
