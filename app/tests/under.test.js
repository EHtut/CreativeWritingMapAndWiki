// Tests for what's under a town (under.js, and under() in atlas.js): its own sewers, and the
// sewers and tunnels you draw there.
// Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/atlas.js');

const L = A.lib, { WIDTHS } = require('../public/under.js')(L), TURN = Math.PI * 2;
const ring = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * TURN) * r, cy + Math.sin(i / n * TURN) * r]);
const shape = (o) => Object.assign({ world: 'home', closed: A.closedFor(o.kind) !== false, name: '', amount: 0.5, ver: 0, canon: false, level: 'world', town: null, page: null, from: null, until: null }, o);
const land = shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 300, 200, 40) });
const river = shape({ id: 'rivr01', kind: 'river', name: 'River Wend', closed: false, pts: [[440, 190], [470, 250], [492, 296], [520, 340], [545, 420]] });
const road = (id, ...pts) => shape({ id, kind: 'road', closed: false, pts });
const city = (pts, o) => shape(Object.assign({ id: 'city01', kind: 'city', name: 'Fairholt', pts }, o));
const under = (id, kind, pts) => shape({ id, kind, closed: false, level: 'city', town: 'city01', pts });
const look = (...shapes) => { const W = A.world([land, ...shapes], new Map()), cache = new Map(), tw = W.towns[0]; return { W, tw, cache, P: A.plan(tw, W, cache), U: A.under(tw, W, cache) }; };
const roads = [road('road01', [380, 280], [440, 296], [500, 300]), road('road02', [610, 330], [550, 310], [500, 300])];
const wet = look(city(ring(500, 300, 19)), river, ...roads), dry = look(city(ring(560, 380, 17)), road('road03', [500, 300], [560, 380], [640, 380]));

test('a city has sewers under its streets, wider the further down they go', () => {
  for (const { tw, P, U } of [wet, dry]) {
    const { pipes, grates, falls } = U.own;
    assert.ok(pipes.length > 5 && falls.length > 0 && grates.length > 5, 'there are some');
    const streets = P.ways.mains;
    for (const { pts, w } of pipes) {
      assert.ok(WIDTHS[w] > 0);
      for (const p of pts.slice(0, -1)) assert.ok(streets.some((st) => L.lineDist(p, st) < 0.9), 'under a street');
    }
    for (const g of grates) assert.ok(pipes.some((q) => L.lineDist(g.at, q.pts) < 0.01), 'a grate is over a sewer');
    // Each runs on into one at least as wide, or comes out.
    for (const { pts, w } of pipes) {
      const e = pts[pts.length - 1], on = pipes.filter((q) => q.pts !== pts && q.pts.some((p) => L.dist(p, e) < 0.01));
      assert.ok(falls.some((f) => L.dist(f.at, e) < 0.01) || on.some((q) => q.w >= w), 'it goes on');
    }
    assert.ok(tw.ring);
  }
});

test('sewers come out at the water, or past the wall where there is none', () => {
  const rv = wet.W.rivers[0], offBank = (p) => { const q = L.nearest(p, rv.pts); return q.d - rv.half[q.i]; };
  for (const f of wet.U.own.falls) assert.ok(Math.abs(offBank(f.at)) < 0.5, 'at the river: ' + offBank(f.at));
  for (const f of dry.U.own.falls) assert.ok(!L.inPoly(f.at, dry.tw.ring), 'outside');
});

test('a city or a walled town has sewers and a village has none, unless you say so', () => {
  const town = (size, o) => look(shape(Object.assign({ id: 'town01', kind: 'town', name: 'Sel', pts: ring(560, 380, size) }, o)), ...roads);
  assert.equal(A.drained(wet.tw), true);
  assert.equal(A.drained(town(3).tw), false);
  assert.equal(town(3).U.pipes.join(''), '');
  assert.equal(A.drained(look(city(ring(500, 300, 19), { sewers: false }), ...roads).tw), false);
  assert.equal(look(city(ring(500, 300, 19), { sewers: false }), ...roads).U.pipes.join(''), '');
  assert.equal(A.drained(town(3, { sewers: true }).tw), true);
});

test('a town with no water by it and no road still has sewers, and they come out past its wall', () => {
  const alone = look(city(ring(500, 300, 17))), { pipes, falls } = alone.U.own;
  assert.ok(pipes.length > 5 && falls.length > 0, 'there are some');
  for (const f of falls) assert.ok(!L.inPoly(f.at, alone.tw.ring), 'outside');
  // (a walled town no road comes to has only lanes, so they're under those)
  const walled = look(shape({ id: 'town01', kind: 'town', name: 'Sel', pts: ring(560, 380, 9) }));
  assert.ok(!walled.tw.ring && !walled.P.ways.mains.length && walled.P.ways.lanes.length);
  assert.ok(walled.U.own.pipes.length > 3 && walled.U.own.falls.length > 0, 'there are some');
  for (const { pts } of walled.U.own.pipes) assert.ok(walled.P.ways.lanes.some((ln) => L.lineDist(pts[0], ln) < 0.9), 'under a lane');
  for (const f of walled.U.own.falls) assert.ok(L.dist(f.at, walled.tw.c) > walled.tw.r, 'outside');
  assert.equal(A.drained(look(city(ring(500, 300, 2))).tw), false, 'a house or two in a wall has none');
});

test('what you draw underground leaves the streets as they were', () => {
  const { tw, P } = wet, W2 = A.world([land, city(ring(500, 300, 19)), river, ...roads, under('sew001', 'sewer', [[506, 305], [510, 309]]), under('tun001', 'tunnel', [[503, 306], [512, 296]])], new Map());
  const again = A.plan(W2.towns[0], W2, new Map());
  for (const part of ['houseD', 'ustreetD', 'laneD', 'greatD', 'wallD']) assert.equal(again[part], P[part], part);
  assert.equal(W2.towns[0].id, tw.id);
});

test('a sewer you draw runs on into the town’s own, and a tunnel has stairs at each end', () => {
  const pipe = wet.U.own.pipes[0].pts[3], near = [pipe[0] + 0.8, pipe[1] + 0.8];
  const { U, W, tw } = look(city(ring(500, 300, 19)), river, ...roads, under('sew001', 'sewer', [near, [near[0] + 4, near[1] + 3]]), under('tun001', 'tunnel', [[503, 306], [512, 296]]));
  const own = U.own.pipes, ends = U.sewerD.split(/[ML]/).filter(Boolean).map((q) => q.split(' ').map(Number));
  assert.ok(own.some((q) => L.lineDist(ends[0], q.pts) < 0.05) || own.some((q) => L.lineDist(ends[ends.length - 1], q.pts) < 0.05));
  assert.equal(U.stairD.split('M').length - 1, 2);
  assert.equal(U.stepD.split('M').length - 1, 6);
  const tol = { tol: 0.1, city: true, reach: () => 1, under: true };
  assert.equal(A.shapesAt(W, L.along(W.passages[1].pts, 0.5), tol)[0].id, 'tun001');
  assert.equal(tw.id, 'city01');
});

test('looking underground, a line is offered as a sewer, or a tunnel if it starts in a building', () => {
  const W = A.world([land, city(ring(500, 300, 19)), ...roads, shape({ id: 'bld001', kind: 'building', level: 'city', town: 'city01', pts: ring(508, 306, 1.4, 8) })], new Map()), at = W.buildings[0].at;
  const line = (from) => A.suggest({ pts: [from, [512, 296]], closed: false, level: 'city', under: true }, W);
  assert.equal(line([500, 312]).sug, 'sewer');
  assert.equal(line(at).sug, 'tunnel');
  assert.deepEqual(line(at).list.slice(0, 2), ['sewer', 'tunnel']);
  assert.equal(A.suggest({ pts: [[500, 312], [512, 296]], closed: false, level: 'city' }, W).sug, 'street');
});
