// Tests for where a town's buildings stand (sites.js), and how its streets and houses go round them
// (atlas.js). Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/atlas.js');

const L = A.lib, Sites = require('../public/sites.js')(L);
const ring = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * Math.PI * 2) * r, cy + Math.sin(i / n * Math.PI * 2) * r]);
const shape = (o) => Object.assign({ world: 'home', closed: A.closedFor(o.kind) !== false, name: '', amount: 0.5, ver: 0, canon: false, level: 'world', town: null, page: null, from: null, until: null }, o);
const land = shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 300, 200, 40) });
const world = (...shapes) => A.world([land, ...shapes], new Map());
const by = (list, id) => list.find((g) => (g.sh || g).id === id);
const city = shape({ id: 'city01', kind: 'city', name: 'Fairholt', pts: ring(500, 300, 26, 30) });
const on = (o) => shape(Object.assign({ level: 'city', town: 'city01' }, o));
const linesOf = (d) => d.split('M').filter(Boolean).map((s) => s.replace('Z', '').split('L').map((q) => q.split(' ').map(Number)));
// How far two boxes are into each other (by the sides of either: 0 or less, they're apart).
const into = (a, b) => Math.min(...[a, b].flatMap((q) => [0, 1].map((i) => {
  const u = [q[i + 1][0] - q[i][0], q[i + 1][1] - q[i][1]], l = Math.hypot(...u) || 1, on = (r) => r.map((p) => (p[0] * u[0] + p[1] * u[1]) / l), [x, y] = [on(a), on(b)];
  return Math.min(Math.max(...x), Math.max(...y)) - Math.max(Math.min(...x), Math.min(...y));
})));
const clash = (houses) => { const bad = []; houses.forEach((a, i) => houses.slice(i + 1).forEach((b) => { if (Math.abs(a[0][0] - b[0][0]) < 4 && Math.abs(a[0][1] - b[0][1]) < 4 && into(a, b) > 0.02) bad.push([a[0], b[0]]); })); return bad; };

test('a building keeps clear of the walls, the streets and the others, near where it was drawn', () => {
  const W = world(city,
    on({ id: 'wall01', kind: 'wall', closed: false, pts: [[482, 288], [500, 285], [518, 288]] }),
    on({ id: 'strt01', kind: 'street', name: 'Ash Lane', pts: [[508, 280], [509, 300], [508, 320]] }),
    on({ id: 'bldg01', kind: 'building', mark: 'academy', name: 'Halden Academy', pts: [[486, 285], [494, 284], [495, 290], [487, 291]] }), // (over the wall)
    on({ id: 'bldg02', kind: 'building', mark: 'prison', pts: ring(510.6, 306, 2) }),                                                     // (its side on the street)
    on({ id: 'bldg03', kind: 'building', mark: 'library', pts: ring(512, 308, 2) }),                                                      // (over the prison)
    on({ id: 'bldg04', kind: 'building', mark: 'barracks', pts: ring(523, 302, 3) }));                                                    // (over the city's own wall)
  const wall = W.cityShapes.find((x) => x.id === 'wall01').pts, street = linesOf(A.plan(W.towns[0], W, new Map()).ustreetD)[0], rings = W.buildings.map((b) => b.ring), city1 = W.towns[0].ring;
  assert.equal(rings.length, 4);
  rings.forEach((r, i) => {
    const b = W.buildings[i], edge = L.resample(r, 0.2, true);
    assert.ok(L.dist(b.at, L.centroid(b.sh.pts)) < 7, b.type + ' is near where it was drawn');
    assert.ok(edge.every((p) => L.lineDist(p, wall) > 0.2 && L.lineDist(p, street) > 0.2), b.type + ' is off the wall and the street');
    assert.ok(edge.every((p) => L.inPoly(p, city1)), b.type + ' is inside the city');
    rings.slice(i + 1).forEach((q) => assert.ok(into(r, q) < 0, b.type + ' is by itself'));
    assert.ok(b.w * b.d > 1.5 && b.w < 14, 'and big enough to see');
  });
});

test('a building with a wall of its own stands inside it, square to it', () => {
  const box = (x, y, w, d, t) => [[-w, -d], [w, -d], [w, d], [-w, d]].map(([a, b]) => [x + a * Math.cos(t) - b * Math.sin(t), y + a * Math.sin(t) + b * Math.cos(t)]);
  // (its corners only, as Claude would draw it, and all the way round, as you would)
  for (const yard of [box(488, 296, 4, 3.4, 0.5), L.resample(box(488, 296, 4, 3.4, 0.5), 0.4, true)]) {
    const W = world(city, on({ id: 'wall01', kind: 'wall', closed: true, pts: yard }), on({ id: 'bldg01', kind: 'building', mark: 'castle', pts: ring(488.5, 296.5, 2.4) })), b = W.buildings[0];
    assert.ok(L.resample(b.ring, 0.2, true).every((p) => L.inPoly(p, yard) && L.lineDist(p, yard, true) > 0.2));
    const turn = (((b.ang - 0.5) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
    assert.ok(Math.min(turn, Math.PI / 2 - turn) < 0.12, 'turned like its wall: ' + turn);
    // No house is let in.
    assert.ok(linesOf(A.plan(W.towns[0], W, new Map()).houseD).every((h) => !L.inPoly(L.centroid(h), yard)));
  }
});

test('streets open into a building’s yard and stop there; no house stands in it, or on another', () => {
  const W = world(city, on({ id: 'bldg01', kind: 'building', mark: 'academy', name: 'Halden Academy', pts: [[486, 292], [494, 291], [495, 297], [487, 298]] }), on({ id: 'bldg02', kind: 'building', mark: 'market', pts: ring(511, 309, 2.4) }), on({ id: 'gard01', kind: 'garden', name: 'The Rose Garden', pts: ring(512, 290, 4) }));
  const P = A.plan(W.towns[0], W, new Map()), homes = linesOf(P.houseD), streets = linesOf(P.ustreetD).concat(linesOf(P.laneD));
  assert.ok(homes.length > 250, homes.length + ' houses');
  assert.deepEqual(clash(homes), [], 'no two of them on the same ground');
  const yards = W.buildings.map((b) => Sites.yard(false, b)), garden = ring(512, 290, 4);
  for (const { ring: y } of yards) {
    assert.ok(homes.every((h) => h.every((p) => !L.inPoly(p, y))), 'no house in a yard');
    assert.ok(streets.some((s) => s.some((p) => L.lineDist(p, y, true) < 0.4)), 'a street comes to it');
    assert.ok(streets.every((s) => s.every((p) => !L.inPoly(p, y) || L.lineDist(p, y, true) < 1)), 'and goes no further');
  }
  assert.ok(homes.every((h) => !L.inPoly(L.centroid(h), garden)), 'nor in the garden');
  assert.ok(linesOf(P.groveD.replace(/A[^A-Z]*/g, '')).length && P.groveShadeD, 'which has trees');
  // A click on one picks it, though a street of yours goes in under it.
  const V = world(city, on({ id: 'strt01', kind: 'street', pts: [[500, 280], [491, 294]] }), on({ id: 'bldg01', kind: 'building', mark: 'academy', pts: [[486, 292], [494, 291], [495, 297], [487, 298]] })), c = V.buildings[0].at;
  assert.deepEqual(A.shapesAt(V, c, { city: true, tol: 4, reach: () => 0 }).slice(0, 2).map((x) => x.id), ['bldg01', 'strt01']);
  // The same town is always built the same way.
  const again = A.plan(W.towns[0], W, new Map());
  assert.deepEqual([again.houseD === P.houseD, again.ustreetD === P.ustreetD, again.greatD === P.greatD], [true, true, true]);
});

test('a town inside a city shares its streets, and one castle does for both', () => {
  const town = shape({ id: 'town01', kind: 'town', name: 'Halden', mark: 'castle', pts: ring(491, 304, 7) }), W = world(city, town), plans = new Map();
  const [tw, big] = [by(W.towns, 'town01'), by(W.towns, 'city01')], P = A.plan(big, W, plans), Q = A.plan(tw, W, plans), marks = (p) => p.labels.filter((l) => l.type === 'building').map((l) => l.text);
  assert.equal(marks(P).concat(marks(Q)).filter((t) => t === 'Castle').length, 1);
  const wide = linesOf(P.ustreetD).concat(linesOf(P.laneD)), its = linesOf(Q.ustreetD).concat(linesOf(Q.laneD));
  assert.ok(its.length > 3 && its.some((s) => [s[0], s[s.length - 1]].some((e) => wide.some((o) => L.lineDist(e, o) < 0.5))), 'its streets come out on the city’s');
  const homes = linesOf(P.houseD), theirs = linesOf(Q.houseD);
  assert.deepEqual([clash(homes.concat(theirs)), homes.length > 150, theirs.length > 20], [[], true, true], 'and no house of one stands on one of the other');
});

test('a yard goes round its building, and a crowd has no one standing on anyone else', () => {
  const box = { at: [10, 20], w: 6, d: 3, ang: 0.7 }, y = Sites.yard(false, box), body = L.rect(box.at, box.w, box.d, box.ang);
  assert.ok(body.every((p) => L.inPoly(p, y.ring)) && y.sides.length === 4 && y.sides.every((p) => L.lineDist(p, y.ring, true) < 0.02));
  assert.ok(L.dist(y.sides[0], box.at) - box.d / 2 > (L.dist(y.sides[3], box.at) - box.d / 2) * 1.4, 'with more of it in front');
  const all = Sites.crowd(1), rnd = L.rng(3), in_ = [];
  for (let i = 0; i < 600; i++) { const t = rnd() * 3, h = { x: rnd() * 14, y: rnd() * 14, w: 0.2 + rnd() * 0.3, d: 0.2 + rnd() * 0.2, c: Math.cos(t), s: Math.sin(t) }; if (all.free(h)) { all.add(h); in_.push(L.rect([h.x, h.y], h.w * 2, h.d * 2, t)); } }
  assert.ok(in_.length > 100);
  assert.deepEqual(clash(in_), []);
});
