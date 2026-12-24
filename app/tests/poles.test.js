// Tests for a globe's poles and its two sides (overPoles, meetRound and coastsOf in
// app/public/atlas.js), and for the land the map grows over the poles (terrain.js). Run with:
// npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/atlas.js');
const T = require('../public/terrain.js');

const L = A.lib, B = A.GLOBE, HOME = { form: 'globe' };
const ring = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * Math.PI * 2) * r, cy + Math.sin(i / n * Math.PI * 2) * r]);
const land = (id, pts, more) => Object.assign({ id, kind: 'land', name: '', closed: true, amount: 0.4, ver: 0, canon: false, level: 'world', town: null, page: null, from: null, until: null, pts }, more);
// A strip along the top of the map from x0 to x1, down to y, as a hand draws one.
const strip = (x0, x1, y, top = B.y0) => { const n = 12, out = []; for (let i = 0; i <= n; i++) out.push([L.lerp(x0, x1, i / n), top]); for (let i = n; i >= 0; i--) out.push([L.lerp(x0, x1, i / n), y + (i % 2 ? 6 : -4)]); return out; };
const across = (f, n = 40) => Array.from({ length: n }, (_, i) => f(L.lerp(B.x0 + 1, B.x1 - 1, i / (n - 1)))).every(Boolean);

test('land drawn along the top of a globe’s map covers the pole, in one piece', () => {
  // Two halves, each stopping a little short of the edges, as they were in a real map.
  const halves = [land('west', strip(B.x0 + 3, 503, -205, B.y0 + 6)), land('east', strip(497, B.x1 - 3, -205, B.y0 + 6))];
  const W = A.world(halves, new Map(), HOME);
  assert.ok(across((x) => W.ctx.onLand([x, B.y0 + 1])), 'there’s land all along the edge');
  assert.ok(across((x) => W.ctx.onLand([x, B.y0 + 20])), 'and no gap below it');
  assert.ok([-1, 1].every((s) => W.ctx.onLand([500 + s * (B.x1 - 501), -240])), 'nor at the sides');
  const lines = W.coasts.list;
  assert.equal(lines.length, 2, 'its coast is a line across each half');
  assert.ok(lines.every((c) => !c.closed && c.pts.every((p) => p[1] > B.y0 + 30)), 'with none of it by the pole');
  const ends = lines.flatMap((c) => [c.pts[0], c.pts[c.pts.length - 1]]), side = (x) => ends.filter((p) => Math.abs(p[0] - x) < 1);
  assert.equal(side(B.x0).length, 1);
  assert.equal(side(B.x1).length, 1);
  assert.ok(Math.abs(side(B.x0)[0][1] - side(B.x1)[0][1]) < 9, 'the two meet round the back');
  // The same shapes on a flat earth, which has no poles, are inked just as they were.
  const flat = A.world(halves, new Map(), { form: 'flat' }), plain = A.world(halves, new Map());
  assert.deepEqual(flat.lands.map((g) => g.d), plain.lands.map((g) => g.d));
  assert.ok(flat.lands.every((g) => g.bb[1] > B.y0 - 12));
  // And the same map can be a globe or not, with one cache.
  const cache = new Map(), one = A.world(halves, cache, HOME).coasts.d;
  assert.notEqual(A.world(halves, cache, { form: 'flat' }).coasts.d, one);
  assert.equal(A.world(halves, cache, HOME).coasts.d, one);
});

test('a land is only taken over an edge when it comes near it, and over a side only to meet another', () => {
  const inland = land('inland', ring(500, 0, 90)), W = A.world([inland], new Map(), HOME);
  assert.equal(W.lands[0].d, A.world([inland], new Map()).lands[0].d, 'one that’s far from the edges is as it was');
  const west = land('west', ring(B.x0 + 85, 300, 80)), east = land('east', ring(B.x1 - 85, 330, 80));
  const alone = A.world([west], new Map(), HOME).lands[0];
  assert.ok(alone.bb[0] > B.x0, 'a coast by the side of the map stays there on its own');
  const both = A.world([west, east], new Map(), HOME);
  assert.ok(both.lands[0].bb[0] < B.x0 && both.lands[1].bb[2] > B.x1, 'two that face each other round the back are one land');
  assert.ok(both.coasts.list.every((c) => c.pts.every((p) => p[0] >= B.x0 - 0.1 && p[0] <= B.x1 + 0.1)), 'with no coast between them');
});

test('where lands overlap, there’s no shore inside the other', () => {
  const W = A.world([land('one', ring(400, 300, 100)), land('two', ring(520, 300, 100)), land('isle', ring(400, 290, 20)), land('far', ring(800, 100, 40))], new Map(), HOME);
  const inside = (p, id) => { const g = W.lands.find((x) => x.sh.id === id); return L.inPoly(p, g.poly) && L.lineDist(p, g.poly, true) > 0.5; };
  for (const c of W.coasts.list) for (const p of c.pts) assert.ok(!['one', 'two'].some((id) => inside(p, id)), 'no shore in the middle of the land');
  assert.equal(W.coasts.list.filter((c) => c.closed).length, 1, 'the one on its own has its whole shore');
  assert.equal(W.coasts.list.length, 3, 'and an island that’s all inside another has none');
});

test('the map grows land over both poles, or one, and clear of what’s there', () => {
  const grown = T.poles({ seed: 7, reach: 14 }), inkAll = (list) => A.world(list.map((x, i) => land('p' + i, x.pts, { gen: 'poles', amount: x.amount })), new Map(), HOME);
  assert.equal(JSON.stringify(T.poles({ seed: 7, reach: 14 })), JSON.stringify(grown), 'the same seed always grows the same poles');
  assert.notEqual(JSON.stringify(T.poles({ seed: 8, reach: 14 })), JSON.stringify(grown));
  const W = inkAll(grown);
  for (const y of [B.y0 + 1, B.y0 + 15, B.y1 - 1, B.y1 - 15]) assert.ok(across((x) => W.ctx.onLand([x, y])), 'land right round at ' + y);
  assert.ok(!W.ctx.onLand([500, 310]), 'and none by the equator');
  assert.ok(grown.every((x) => x.kind === 'land' && x.pts.every((p) => p[0] > B.x0 - 0.01 && p[0] < B.x1 + 0.01 && p[1] > B.y0 - 0.01 && p[1] < B.y1 + 0.01)), 'all of it on the map');
  const north = T.poles({ seed: 7, reach: 14, which: 'north' });
  assert.ok(north.length && north.every((x) => L.centroid(x.pts)[1] < 310), 'only the north, when asked');
  const deep = (s) => Math.max(...T.poles({ seed: 7, reach: s, which: 'north' })[0].pts.map((p) => p[1]));
  assert.ok(deep(8) < deep(20) && deep(20) < deep(36), 'as far as it’s asked to reach');
  // A land that's in the way keeps a strait between them.
  const by = ring(500, B.y0 + 120, 40), near = T.poles({ seed: 7, reach: 24, which: 'north', keep: [by] });
  assert.ok(near.every((x) => x.pts.every((p) => !L.inPoly(p, by) && L.lineDist(p, by, true) > 5)), 'the new land keeps clear of it');
});

test('growing the poles again takes the place of the last ones, but not of what’s in the story', () => {
  const put = (s, from) => s.add.map((x, i) => Object.assign(land(from + i, x.pts), x, { id: from + i, name: '' }));
  const first = put(T.polesSwap({ world: 'home', shapes: [], seed: 1, reach: 14 }), 'a');
  assert.ok(first.every((x) => x.gen === 'poles' && x.world === 'home'));
  const again = T.polesSwap({ world: 'home', shapes: first, seed: 2, reach: 14 });
  assert.deepEqual(again.remove.sort(), first.map((x) => x.id).sort(), 'all of the last ones go');
  const cap = first.reduce((m, x) => (Math.abs(L.area(x.pts)) > Math.abs(L.area(m.pts)) ? x : m));
  const named = first.map((x) => (x === cap ? Object.assign({}, x, { name: 'The White Waste' }) : x));
  assert.ok(!T.polesSwap({ world: 'home', shapes: named, seed: 2, reach: 14 }).remove.includes(cap.id), 'but not one you’ve named');
  const south = T.polesSwap({ world: 'home', shapes: first, seed: 2, reach: 14, which: 'south' });
  assert.ok(south.remove.length && south.remove.every((id) => L.centroid(first.find((x) => x.id === id).pts)[1] > 310), 'and only at the pole that’s grown');
});
