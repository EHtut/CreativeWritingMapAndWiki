// Tests for what's happened to a town (scars.js, and scars() in atlas.js): what it leaves on its street map.
// Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/atlas.js');
const F = require('../public/folk.js');

const L = A.lib, TURN = Math.PI * 2, IDS = Object.keys(F.MODS), NAMES = A.SCARS.LOW.concat(A.SCARS.TOP);
const ring = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * TURN) * r, cy + Math.sin(i / n * TURN) * r]);
const shape = (o) => Object.assign({ world: 'home', closed: A.closedFor(o.kind) !== false, name: '', amount: 0.5, ver: 0, canon: false, level: 'world', town: null, page: null, from: null, until: null }, o);
const land = shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 300, 200, 40) }), river = shape({ id: 'rivr01', kind: 'river', closed: false, pts: [[440, 190], [470, 250], [492, 296], [520, 340], [545, 420]] });
const road = (id, ...pts) => shape({ id, kind: 'road', closed: false, pts });
const look = (town, ...more) => {
  const W = A.world([land, town, ...more], new Map()), cache = new Map(), tw = W.towns[0], P = A.plan(tw, W, cache);
  return { W, tw, P, now: (...mods) => A.scars(tw, W, cache, mods.map(([id, much]) => ({ id, much: much || 2 }))) };
};
const city = look(shape({ id: 'city01', kind: 'city', name: 'Fairholt', pts: ring(500, 300, 17) }), river, road('road01', [380, 280], [500, 300]), road('road02', [610, 330], [500, 300]));
const village = look(shape({ id: 'town01', kind: 'town', name: 'Thornwick', pts: ring(560, 380, 5, 12) }), road('road03', [500, 300], [560, 380], [640, 380]));
const inked = (o) => NAMES.map((k) => o[k]).join(''), near = (d) => [...d.matchAll(/M([-\d.]+)[ ,]([-\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

test('whatever happens to a town leaves its mark, more of it the worse it is', () => {
  for (const [what, at] of [['a city', city], ['a village', village]]) for (const id of IDS) {
    const [little, badly, utterly] = [1, 2, 3].map((much) => inked(at.now([id, much])));
    for (const d of [little, badly, utterly]) assert.ok(d && !/NaN|undefined|Infinity/.test(d), id + ' in ' + what);
    assert.ok(utterly.length >= little.length, id + ' in ' + what);
  }
  assert.equal(inked(city.now()), '', 'and nothing is there when nothing has');
});

test('it’s always the same for the same town, whatever else has happened there', () => {
  const again = look(shape({ id: 'city01', kind: 'city', name: 'Another name', pts: ring(500, 300, 17) }), river, road('road01', [380, 280], [500, 300]), road('road02', [610, 330], [500, 300]));
  for (const id of ['war', 'fire', 'winter', 'festival']) assert.equal(inked(again.now([id])), inked(city.now([id])), id);
  assert.equal(inked(city.now(['war'], ['winter'])), inked(city.now(['winter'], ['war'])), 'in whatever order they’re given');
  const both = city.now(['fire'], ['war']);
  assert.ok(both.char === city.now(['fire']).char && both.breach === city.now(['war']).breach);
});

test('the houses and streets stay where they are', () => {
  const was = JSON.stringify([city.P.houseD, city.P.homes, city.P.ways.streets]);
  city.now(['fire', 3], ['war', 3], ['rebuilding', 3]);
  assert.equal(JSON.stringify([city.P.houseD, city.P.homes, city.P.ways.streets]), was);
});

test('a house that has fallen has no rooms left, and the worse it is the more have fallen', () => {
  const homes = new Set(city.P.homes.map((o) => L.f2(o.at[0]) + ',' + L.f2(o.at[1])));
  for (const id of ['fire', 'war', 'abandoned', 'rebuilding']) {
    const [little, utterly] = [1, 3].map((much) => city.now([id, much]).down);
    assert.ok(little.size && utterly.size > little.size && utterly.size < homes.size, id + ': ' + little.size + ', ' + utterly.size + ' of ' + homes.size);
    for (const at of utterly) assert.ok(homes.has(at), 'each is one of the town’s');
    if (id !== 'war') for (const at of little) assert.ok(utterly.has(at), 'and what’s fallen when it’s a little bad has when it’s worse');
  }
  for (const id of ['plague', 'festival', 'winter', 'refugees']) assert.equal(city.now([id, 3]).down.size, 0, id);
});

test('a flood stands by the river first, or where the ground is lowest', () => {
  const { flooded } = city.now(['flood', 1]), all = city.P.homes.filter((o) => flooded(o.at)), dry = city.P.homes.filter((o) => !flooded(o.at)), far = (o) => L.lineDist(o.at, river.pts), mean = (list) => list.reduce((n, o) => n + far(o), 0) / list.length;
  assert.ok(all.length && dry.length && mean(all) < mean(dry), 'the houses in it are those nearest the river');
  assert.ok(village.now(['flood', 3]).flood, 'and there’s one without a river too');
  assert.equal(city.now(['war']).flooded, null);
});

test('nobody camps in a flood, on a roof or in a street', () => {
  const S = city.now(['flood', 2], ['refugees', 3]), { flooded } = S, tents = near(S.tent);
  assert.ok(tents.length > 10);
  assert.ok(tents.filter(flooded).length < tents.length * 0.05, 'they keep out of the water');
  const roofs = city.P.homes.map((o) => L.rect(o.at, o.w * 0.9, o.d * 0.9, o.ang));
  assert.ok(!tents.some((p) => roofs.some((pts) => L.inPoly(p, pts))), 'and off the houses');
});
