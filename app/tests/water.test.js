// Tests for waterways, shipping lanes and the ways over the water (water.js, and voyage() in atlas.js),
// and for tunnels under the hills.
// Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/atlas.js');

const L = A.lib, Water = require('../public/water.js')(L), TURN = Math.PI * 2;
const ring = (cx, cy, r, n = 40) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * TURN) * r, cy + Math.sin(i / n * TURN) * r]);
const shape = (o) => Object.assign({ world: 'home', closed: A.closedFor(o.kind) !== false, name: '', amount: 0.5, ver: 0, canon: false, level: 'world', town: null, page: null, from: null, until: null }, o);
// Two islands with a sea between them, and a harbour town on each.
const west = shape({ id: 'land01', kind: 'land', name: 'Westering', pts: ring(300, 300, 110) }), east = shape({ id: 'land02', kind: 'land', name: 'Easting', pts: ring(700, 300, 110) }), rock = shape({ id: 'land03', kind: 'land', name: 'Gull Rock', pts: ring(500, 300, 45) });
const port = shape({ id: 'town01', kind: 'town', name: 'Saltmere', pts: ring(400, 300, 7, 16) }), haven = shape({ id: 'town02', kind: 'town', name: 'Eastquay', pts: ring(600, 300, 7, 16) });
const world = (...more) => A.world([west, east, rock, port, haven, ...more], new Map());
const long = (pts) => L.cum(pts).pop();

test('a waterway runs straight from bend to bend, and never far from what was drawn', () => {
  const line = Array.from({ length: 30 }, (_, i) => [i * 4, Math.sin(i / 3) * 1.2 + (i > 15 ? (i - 15) * 3 : 0)]), dug = Water.dig(line, 3, Water.BEND);
  assert.deepEqual([dug[0], dug[dug.length - 1]], [line[0], line[29]], 'from end to end');
  assert.ok(long(dug) <= long(line), 'shorter than the wobbly line it was drawn with');
  for (const p of dug) assert.ok(L.lineDist(p, line) < 4, 'near the line');
  assert.deepEqual(Water.dig([[0, 0], [10, 0]], 1, 3), [[0, 0], [10, 0]]);
});

test('locks stand along a waterway, more of them the longer it is, and none where they can’t', () => {
  const none = () => false, of = (n) => Water.locksOn([[0, 0], [n, 0]], none).length;
  assert.equal(of(10), 0);
  assert.ok(of(20) === 2 && of(200) > of(80) && of(80) > 2);
  const clear = Water.locksOn([[0, 0], [100, 0]], (p) => p[0] > 40 && p[0] < 60);
  assert.ok(clear.length && clear.every((x) => x.at[0] <= 40 || x.at[0] >= 60));
  for (const x of clear) assert.ok(Math.abs(Math.hypot(...x.way) - 1) < 1e-9);
});

test('a waterway you draw is water like a river, wide all along, with roads over it', () => {
  const canal = shape({ id: 'canl01', kind: 'waterway', name: 'The Long Cut', closed: false, pts: [[250, 250], [290, 300], [300, 380], [300, 420]] });
  const road = shape({ id: 'road01', kind: 'road', closed: false, pts: [[240, 330], [360, 330]] });
  const W = world(canal, road), g = W.rivers.find((r) => r.sh.id === 'canl01');
  assert.ok(g.dug && g.locks.length >= 2, 'dug, with locks');
  assert.ok(g.half.slice(4, -4).every((w) => Math.abs(w - Water.WIDE / 2) < 1e-6), 'as wide all along, but for the basins at its ends');
  assert.ok(!A.untouched(canal) && A.shapesAt(W, [299, 370], { tol: 2, reach: () => 0 })[0].id === 'canl01', 'and it can be clicked');
  assert.equal(A.KINDS.waterway.level, 'world');
});

test('a ship goes round the land, not over it', () => {
  const W = world(), over = (way) => { let n = 0; for (let u = 0; u <= 1; u += 0.004) if (W.sea.shore(L.along(way, u)) > 0.5) n++; return n / 250; };
  const way = A.voyage(W, [412, 300], [588, 300]);
  assert.ok(way && over(way) < 0.03, 'by sea all the way');
  assert.ok(long(way) > 185 && long(way) < 300, 'round Gull Rock, and no farther than it has to: ' + long(way).toFixed(0));
  assert.equal(A.voyage(W, [260, 300], [340, 300]), null, 'nobody sails over dry land');
});

test('a shipping lane keeps to the water between the harbours at its ends', () => {
  const lane = shape({ id: 'lane01', kind: 'shipping', name: 'The Salt Run', closed: false, pts: [[398, 300], [500, 420], [602, 300]] }), W = world(lane), g = W.lanes[0];
  assert.deepEqual([...g.ports].sort(), ['town01', 'town02']);
  for (const part of g.parts) for (const p of part) assert.ok(W.sea.shore(p) < 1.5, 'over the water: ' + p);
  assert.ok(g.ship && W.sea.shore(g.ship.at) < -5 && [1, -1].includes(g.ship.way), 'with a ship out at sea');
  assert.match(Water.shipAt(g.ship.at, g.ship.way, 0.2), /^M[-\d.]/);
  assert.doesNotMatch(Water.shipAt(g.ship.at, -1, 0.2), /NaN|undefined/);
  // (it's quicker by it than on one's own)
  const by = A.voyage(W, [412, 300], [588, 300]), mid = L.along(by, 0.5);
  assert.ok(mid[1] > 300, 'so ships go its way round the rock');
  const at = (o) => A.shapesAt(W, L.along(g.parts[0], 0.5), Object.assign({ tol: 2, reach: () => 0 }, o)).map((x) => x.id);
  assert.deepEqual([at({}), at({ lanes: false })], [['lane01'], []], 'and it can be clicked while the lanes are showing');
});

test('a tunnel goes under the hills from road to road, and is travelled like one', () => {
  const hills = shape({ id: 'mnts01', kind: 'mountains', closed: false, pts: [[300, 230], [300, 370]] });
  const roads = [[[230, 300], [270, 300]], [[330, 300], [400, 300]]].map((pts, i) => shape({ id: 'road0' + (i + 1), kind: 'road', closed: false, pts }));
  const under = shape({ id: 'tunl01', kind: 'tunnel', name: 'The Underway', closed: false, pts: [[271, 301], [329, 299]] }), W = world(hills, ...roads, under), g = W.tunnels[0];
  assert.ok(g && L.dist(g.pts[0], [270, 300]) < 3 && L.dist(g.pts[g.pts.length - 1], [330, 300]) < 3, 'from the end of one road to the start of the other');
  assert.equal(A.KINDS.tunnel.level, 'any');
  const way = A.route(A.roadNet(W), [232, 300], [398, 300]);
  assert.ok(way && long(way) < 190, 'straight through');
});

test('what the map grew is only yours once you’ve said something of it', () => {
  const grown = shape({ id: 'town09', kind: 'town', gen: 'world', pts: ring(300, 250, 6, 16) }), but = (o) => A.untouched(Object.assign({}, grown, o));
  assert.ok(but({}));
  for (const o of [{ name: 'Thornwick' }, { page: 'aabbccddee' }, { from: 100 }, { canon: true }, { people: { count: 900, races: [] } }, { mods: [{ id: 'war', much: 2, from: null, until: null }] }]) assert.ok(!but(o), JSON.stringify(o));
  // (a town's own building is only ever kept because you've said something of it)
  assert.ok(!A.untouched(shape({ id: 'bldg01', kind: 'building', level: 'city', town: 'town01', gen: 'town01', mark: 'temple', pts: ring(400, 300, 1, 4) })));
});
