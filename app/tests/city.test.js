// Tests for what makes a city's street map one that could really be (atlas.js, streets.js, and
// untangle() in mend.js): an outline without slips of the pencil, streets that go somewhere, a
// bridge wherever one goes over water, houses on dry ground, gates and harbours.
// Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/atlas.js');

const L = A.lib, Mend = require('../public/mend.js')(L), Streets = require('../public/streets.js')(L);
const TURN = Math.PI * 2;
const ring = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * TURN) * r, cy + Math.sin(i / n * TURN) * r]);
const shape = (o) => Object.assign({ world: 'home', closed: A.closedFor(o.kind) !== false, name: '', amount: 0.5, ver: 0, canon: false, level: 'world', town: null, page: null, from: null, until: null }, o);
const land = shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 300, 200, 40) });
const world = (...shapes) => A.world([land, ...shapes], new Map());
const by = (list, id) => list.find((g) => (g.sh || g).id === id);
const linesOf = (d) => (d || '').split('M').filter(Boolean).map((s) => s.replace('Z', '').split('L').map((q) => q.split(' ').map(Number)));
// How many times a loop crosses itself.
const crossings = (r) => { let n = 0; for (let i = 0; i < r.length; i++) for (let k = i + 2; k < r.length; k++) if ((i || k < r.length - 1) && L.segX(r[i], r[i + 1], r[k], r[(k + 1) % r.length])) n++; return n; };
// A loop as a hand draws it, with bumps in it, always the same for the same seed.
const blob = (cx, cy, r, seed) => { const rnd = L.rng(seed), w = [2, 3, 5].map((k) => [k, rnd() * TURN, 0.16 * (0.5 + rnd()) / Math.sqrt(k)]); return ring(0, 0, 1, 40).map(([x, y], i) => { const v = r * w.reduce((m, [k, a, h]) => m + h * Math.sin(k * i / 40 * TURN + a), 1); return [cx + x * v, cy + y * v]; }); };
const city = (pts, o) => shape(Object.assign({ id: 'city01', kind: 'city', name: 'Fairholt', pts }, o));
const road = (id, ...pts) => shape({ id, kind: 'road', closed: false, pts });
const river = shape({ id: 'rivr01', kind: 'river', name: 'River Wend', closed: false, pts: [[440, 190], [470, 250], [492, 296], [520, 340], [545, 420]] });
const lake = shape({ id: 'lake01', kind: 'lake', name: 'Mere', pts: blob(508, 303, 7, 8) });

// A few cities of each kind: with a river through it, round a lake, and on the shore.
const CITIES = [1, 2, 3].flatMap((s) => [
  ['a river', world(city(blob(500, 300, 17 + s * 2, s * 7)), river, road('road01', [380, 280 + s * 9], [440, 296], [500, 300]), road('road02', [610, 330], [550, 310], [500, 300]))],
  ['a lake', world(city(blob(500, 300, 18 + s * 2, s * 5)), lake, road('road01', [390, 260 + s * 20], [450, 290], [500, 300]))],
  ['the sea', world(city(blob(692, 300, 20 + s * 3, s * 11)), road('road01', [560, 280 + s * 10], [620, 290], [684, 300]))]
].map(([what, W]) => { const tw = W.towns[0]; return { what: what + ' (' + s + ')', W, tw, P: A.plan(tw, W, new Map()) }; }));
// Whether a point is in water: the sea, a lake, or a river (pad further from it than its bank).
const wetIn = (W) => (p, pad = 0) => !W.ctx.onLand(p) || W.rivers.some((rv) => { const q = L.nearest(p, rv.pts); return q.d - Math.max(rv.half[q.i], rv.half[Math.min(q.i + 1, rv.half.length - 1)]) < pad; });
const waysOf = ({ W, P }) => W.roads.map((r) => r.pts).concat(P.ways.streets, P.ways.lanes).filter((s) => s.length > 1);

test('a jagged outline is tidied, and the rest of it is as you drew it', () => {
  const plain = ring(500, 300, 22, 72), at = (k) => plain[k], out = (k, by) => [500 + (plain[k][0] - 500) * by, 300 + (plain[k][1] - 300) * by];
  // A spike out and straight back, a slit in, a small loop where the line crosses itself, and a line
  // that goes on past the place it began.
  const jagged = {
    spike: [...plain.slice(0, 20), at(20), out(20, 1.7), [out(20, 1.7)[0] + 0.4, out(20, 1.7)[1]], [at(20)[0] + 0.5, at(20)[1] + 0.1], ...plain.slice(21)],
    slit: [...plain.slice(0, 40), at(40), out(40, 0.6), [out(40, 0.6)[0], out(40, 0.6)[1] + 0.3], [at(40)[0], at(40)[1] + 0.5], ...plain.slice(41)],
    loop: [...plain.slice(0, 55), out(57, 1.05), out(56, 1.13), out(55, 1.06), ...plain.slice(56)],
    fold: [...plain, ...plain.slice(0, 7).map(([x, y]) => [x + 0.8, y + 0.3])]
  };
  const wall = world(city(plain)).towns[0];
  for (const [what, pts] of Object.entries(jagged)) {
    const tw = world(city(pts)).towns[0];
    assert.equal(crossings(tw.ring), 0, what + ': its wall never crosses itself');
    assert.ok(Math.max(...tw.ring.map((p) => L.lineDist(p, wall.ring, true))) < 3, what + ': and is where it would be without it');
    assert.ok(L.dist(tw.c, wall.c) < 3.5, what + ': its middle is still in the middle');
  }
  // (a line with nothing wrong with it is left alone, to the point)
  assert.equal(Mend.untangle(plain, 3, 0.07, 0.5), plain);
  assert.ok(Math.abs(Math.abs(L.area(Mend.untangle(jagged.spike, 3, 0.07, 0.5))) - Math.abs(L.area(plain))) < 20);
});

test('a road drawn along a city’s wall goes round outside it, and the wall is whole', () => {
  const pts = blob(500, 300, 18, 4), W = world(city(pts), road('road01', ...blob(500, 300, 18.3, 4).slice(4, 24), [420, 330])), tw = W.towns[0], line = W.roads[0].pts;
  const deep = (p) => (L.inPoly(p, tw.ring) ? 1 : -1) * L.lineDist(p, tw.ring, true), sides = line.map((p) => deep(p) > 0);
  assert.ok(sides.filter((v, i) => i && v !== sides[i - 1]).length <= 1, 'it comes in once, or not at all');
  assert.ok(line.filter((p) => Math.abs(deep(p)) < 0.6).length < 8, 'and isn’t on top of the wall');
  const walls = linesOf(A.plan(tw, W, new Map()).wallD).map((w) => L.cum(w).pop());
  assert.ok(walls.every((l) => l > 2), 'with no crumbs of wall left: ' + walls.map((l) => l.toFixed(1)));
});

test('every street of a city goes somewhere, and none runs along right beside another', () => {
  for (const it of CITIES) {
    const { W, tw, P, what } = it, wet = wetIn(W), ways = waysOf(it), open = P.ways.open.map((o) => o.pts), deep = (p) => (L.inPoly(p, tw.ring) ? L.lineDist(p, tw.ring, true) : -1);
    const own = P.ways.streets.concat(P.ways.lanes).filter((s) => s.length > 1);
    assert.ok(own.length > 8, what + ' has streets');
    const lost = own.flatMap((s) => [s[0], s[s.length - 1]].map((e) => [s, e])).filter(([s, e]) => deep(e) > 0.7 && !wet(e, 1.1) && !open.some((o) => L.inPoly(e, o) || L.lineDist(e, o, true) < 0.4) && !ways.some((o) => o !== s && L.lineDist(e, o) < 0.4));
    assert.ok(lost.length <= 2, what + ': ' + lost.length + ' ends lead nowhere');
    let beside = 0;
    own.forEach((s, i) => { let run = 0; for (const p of L.resample(s, 0.4, false).concat([[0, 0]])) { if (ways.some((o) => o !== s && own.indexOf(o) < i && L.lineDist(p, o) > 0.25 && L.lineDist(p, o) < 1.1)) run += 0.4; else { if (run > 3) beside += run; run = 0; } } });
    assert.ok(beside < 8, what + ': ' + beside.toFixed(1) + ' of street side by side');
  }
});

test('a street goes over water on a bridge, and every house is on dry ground', () => {
  for (const it of CITIES) {
    const { W, tw, P, what } = it, wet = wetIn(W);
    for (const s of waysOf(it)) for (const x of Streets.over(L.resample(s, 0.2, false), (p) => wet(p))) {
      if (L.inPoly(x.mid, tw.ring)) assert.equal(P.bridges.filter((b) => L.lineDist(x.mid, b) < 0.6).length >= 2, true, what + ': a bridge has two sides');
    }
    const homes = linesOf(P.houseD).map((h) => h.slice(0, 4)), sides = homes.map((h) => new Set(h.map((p) => L.inPoly(p, tw.ring))).size);
    assert.ok(homes.length > 150, what + ': ' + homes.length + ' houses');
    assert.equal(homes.filter((h) => L.resample(h, 0.3, true).some((p) => wet(p, -0.02))).length, 0, what + ': none in the water');
    assert.equal(sides.filter((n) => n > 1).length, 0, what + ': none through the wall');
  }
  assert.ok(CITIES.filter((c) => c.what.startsWith('a river')).every((c) => c.P.bridges.length), 'a city on both banks of a river has a bridge');
});

test('a city on the sea has a street along the shore, and a harbour', () => {
  for (const { W, tw, P, what } of CITIES.filter((c) => c.what.startsWith('the sea'))) {
    const shore = W.lands.flatMap((l) => L.resample(l.poly, 0.5, true)).filter((p) => L.inPoly(p, tw.ring)), near = shore.filter((p) => P.ways.streets.some((s) => L.lineDist(p, s) < 1.6));
    assert.ok(shore.length > 20 && near.length > shore.length * 0.6, what + ': a street goes along ' + near.length + ' of ' + shore.length);
    assert.ok(P.piers.length >= 3, what + ': ' + P.piers.length + ' piers');
    for (const [a, b] of P.piers) assert.ok(W.ctx.onLand(a) && !W.ctx.onLand(b) && L.dist(a, b) < 9, 'each goes from the shore out into the water');
    P.piers.forEach((p, i) => P.piers.slice(i + 1).forEach((q) => assert.ok(!L.segX(p[0], p[1], q[0], q[1]), 'and none over another')));
  }
  // (one drawn just up to the shore, not out over it, has one too)
  const W = world(city(blob(676, 300, 25, 5))), P = A.plan(W.towns[0], W, new Map());
  assert.ok(P.piers.length >= 3, P.piers.length + ' piers');
});

test('a gate with no road has a path out of it, and a village with no road has lanes', () => {
  const W = world(city(blob(500, 300, 20, 3)), road('road01', [380, 300], [440, 304], [500, 300])), tw = W.towns[0], P = A.plan(tw, W, new Map());
  const ends = P.ways.streets.flatMap((s) => [s[0], s[s.length - 1]]).filter((e) => L.lineDist(e, tw.ring, true) < 0.7);
  assert.ok(ends.length >= 2, 'more gates than the road’s own');
  assert.ok(P.tracks.length >= 2 && P.tracks.every((t) => L.lineDist(t[0], tw.ring, true) < 0.5 && t.slice(4).every((p) => !L.inPoly(p, tw.ring))), 'with paths from them, outside the wall');
  assert.ok(ends.every((e) => W.roads.some((r) => L.lineDist(e, r.pts) < 1) || P.tracks.some((t) => L.dist(e, t[0]) < 1)));

  const V = world(shape({ id: 'town01', kind: 'town', name: 'Halden', pts: ring(480, 300, 6) })), Q = A.plan(V.towns[0], V, new Map());
  assert.ok(Q.ways.lanes.length >= 3 && Q.tracks.length >= 1 && linesOf(Q.houseD).length > 30, Q.ways.lanes.length + ' lanes');
});

test('a city’s great buildings stand where they belong', () => {
  const far = { castle: [], warehouse: [], temple: [] };
  for (let s = 1; s <= 14; s++) {
    const W = world(city(blob(500, 300, 21, s * 13), { id: 'city' + (10 + s) }), river, road('road01', [380, 300], [440, 304], [500, 300])), tw = W.towns[0];
    // (how far each is from what it belongs by, for a city this big; what's in its middle square aside)
    for (const { type, at } of A.plan(tw, W, new Map()).stands) if (far[type] && L.dist(at, tw.c) > 3) far[type].push((type === 'warehouse' ? L.lineDist(at, W.rivers[0].pts) : L.lineDist(at, tw.ring, true)) / tw.r);
  }
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  assert.ok(far.castle.length > 5 && mean(far.castle) < 0.4 && mean(far.castle) < mean(far.temple), 'a castle by the wall: ' + mean(far.castle).toFixed(2) + ', temples ' + mean(far.temple).toFixed(2));
  assert.ok(far.warehouse.length > 1 && mean(far.warehouse) < 0.4, 'a warehouse by the water: ' + mean(far.warehouse).toFixed(2));
});

test('lines are cut, kept apart and carried over water', () => {
  const line = Array.from({ length: 41 }, (_, i) => [i * 0.5, 0]), cross = (p) => p[0] > 8 && p[0] < 11;
  const got = Streets.parts(line, false, cross);
  assert.deepEqual([got.length, got[0][0][0], got[1][got[1].length - 1][0]], [2, 0, 20]);
  assert.ok(got[0][got[0].length - 1][0] <= 8 && got[1][0][0] >= 11);
  // (round a loop, the part through its first point is one)
  assert.equal(Streets.parts(ring(0, 0, 10, 60), true, (p) => p[0] < -9).length, 1);
  assert.deepEqual(Streets.wayAt(line, 10, 2), [1, 0]);

  const beside = Streets.alongside(line, 1, () => 2, () => true, 0.1);
  assert.ok(beside.every((p) => Math.abs(p[1] + 2) < 1e-6) && beside[beside.length - 1][0] - beside[0][0] > 19);

  const others = [[[4, 0.6], [12, 0.6]], [[15, -3], [15, 3]]], each = (box, fn) => others.forEach(([a, b]) => fn(a, b));
  const kept = Streets.apart(line, each, 1.2, 1.6);
  assert.equal(kept.length, 2, 'the stretch beside another goes; a street that only crosses it doesn’t matter');
  assert.ok(kept[0].every((p) => p[0] < 4.5) && kept[1].every((p) => p[0] > 11.5));

  assert.deepEqual([[0, Math.PI], [0, 1, 2]].map((a) => +Streets.widest(a).wide.toFixed(2)), [3.14, 4.28]);

  const [x, ...rest] = Streets.over(line, cross);
  assert.deepEqual([rest.length, line[x.i][0], line[x.j][0], x.mid[0]], [0, 8.5, 10.5, 9.5]);
  assert.equal(Streets.over(line, (p) => p[0] > 15).length, 0, 'a street that ends in the water has no bridge');
  const [near, off] = Streets.parapets(line, x, 0.3);
  assert.ok(near[0][0] < 8.5 && near[near.length - 1][0] > 10.5 && near.every((p, i) => Math.sign(p[1]) === -Math.sign(off[i][1])));
});

test('naming one of a town’s own buildings moves nothing', () => {
  const ring = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * Math.PI * 2) * r, cy + Math.sin(i / n * Math.PI * 2) * r]);
  const shape = (o) => Object.assign({ world: 'home', closed: true, name: '', amount: 0.5, ver: 0, canon: false, level: 'world', town: null, page: null, from: null, until: null }, o);
  const mine = [shape({ id: 'land01', kind: 'land', pts: ring(500, 300, 200, 40) }), shape({ id: 'city01', kind: 'city', name: 'Fairholt', pts: ring(500, 300, 17) })];
  const look = (...more) => { const W = A.world(mine.concat(more), new Map()), P = A.plan(W.towns[0], W, new Map()); return { W, ink: JSON.stringify([P.houseD, P.greatD, P.ustreetD, P.builds.map((b) => [b.type, b.at]), P.homes]), P }; };
  const was = look(), great = was.P.builds[0], home = was.P.homes[20], rect = (o) => A.round(A.lib.rect(o.at, o.w, o.d, o.ang));
  const own = [shape({ id: 'bldg01', kind: 'building', level: 'city', town: 'city01', gen: 'city01', mark: great.type, name: 'The Lantern Hall', pts: rect(great) }), shape({ id: 'bldg02', kind: 'building', level: 'city', town: 'city01', gen: 'city01', mark: 'house', name: 'Old Marten’s', trade: 'bakery', pts: rect(home) })];
  const now = look(...own);
  assert.equal(now.ink, was.ink, 'nothing is built a second time, and nothing makes room for it');
  assert.deepEqual(now.W.named.map((x) => x.id), ['bldg01', 'bldg02']);
  assert.ok(own.every(A.isGiven) && !A.isGiven(Object.assign({}, own[0], { gen: null })), 'one you’ve drawn yourself is another matter');
  assert.notEqual(look(Object.assign({}, own[0], { gen: null, pts: ring(505, 306, 1.2, 4) })).ink, was.ink, 'that one stands where you put it');
});
