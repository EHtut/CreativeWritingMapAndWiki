// Tests for app/public/terrain.js (land the map grows itself), and the swap the server makes
// to put it on the map, against a throwaway library folder. Run with: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const T = require('../public/terrain.js');
const A = require('../public/atlas.js');
const S = require('../public/space.js');
const { start } = require('../server.js');
const { MAP_VERSION } = require('../library.js');
const L = A.lib;

const ring = (cx, cy, r, n = 12) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * 6.283) * r, cy + Math.sin(i / n * 6.283) * r]);
const KINDS = ['land', 'lake', 'river', 'mountains', 'forest', 'marsh'];
const of = (shapes, kind) => shapes.filter((x) => x.kind === kind);
// How far p is from a ring's shore.
const shore = (p, pts) => L.lineDist(p, pts.concat([pts[0]]));

// Every shape is one the map takes: a known kind, 2 to 5,000 points on the map (3 for an area).
function valid(shapes) {
  for (const x of shapes) {
    assert.ok(KINDS.includes(x.kind), x.kind);
    const closed = A.closedFor(x.kind) !== false;
    assert.ok(x.pts.length >= (closed ? 3 : 2) && x.pts.length <= 5000, x.kind + ' with ' + x.pts.length + ' points');
    assert.ok(x.pts.every((p) => p.length === 2 && p.every((v) => Number.isFinite(v) && v >= -5000 && v <= 6000)), 'points on the map');
    assert.ok(x.amount >= 0 && x.amount <= 1);
  }
}

test('the coastline tracer rings land and holes the right way round', () => {
  const g = { x0: 0, y0: 0, nx: 60, ny: 40, step: 1 };
  const field = (f) => { const v = new Float32Array(g.nx * g.ny); for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) v[j * g.nx + i] = f(i, j); return v; };
  // A disc: one ring round it, of its area (heights exactly at the line included).
  let rings = L.contours(field((i, j) => 10 - Math.hypot(i - 20, j - 20)), g, 0);
  assert.equal(rings.length, 1);
  assert.ok(Math.abs(rings[0][1] - Math.PI * 100) < 5, 'area ' + rings[0][1]);
  // A ring of land round a lake: its shore outside, and the lake's inside going the other way.
  rings = L.contours(field((i, j) => { const d = Math.hypot(i - 30, j - 20); return d < 15 && d > 6 ? 1 : -1; }), g, 0);
  assert.deepEqual(rings.map(([, a]) => Math.sign(a)).sort(), [-1, 1]);
  // Rough ground: the rings hold as much as the points above the line.
  const N = T.noise3(5);
  const f = field((i, j) => N(i * 0.15, j * 0.15, 0.5));
  let net = 0;
  for (const [, a] of L.contours(f, g, 0)) net += a;
  assert.ok(Math.abs(net - f.filter((v) => v > 0).length) < 60, 'net ' + net);
});

test('a globe grows the same way from the same seed, as much land as asked, clear of the seam', () => {
  const a = T.world({ form: 'globe', seed: 7, land: 0.4, parts: 0.4 });
  const b = T.world({ form: 'globe', seed: 7, land: 0.4, parts: 0.4 });
  assert.equal(JSON.stringify(a), JSON.stringify(b), 'the same seed grows the same world');
  assert.notEqual(JSON.stringify(T.world({ form: 'globe', seed: 8, land: 0.4, parts: 0.4 }).shapes), JSON.stringify(a.shapes));
  valid(a.shapes);
  assert.ok(Math.abs(a.land - 0.32) < 0.03, 'land ' + a.land);
  for (const k of KINDS) assert.ok(of(a.shapes, k).length > 0, 'it grew ' + k);
  // Its map's left and right edges are where it meets itself round the back: no land there.
  const G = S.GLOBE, edge = (G.x1 - G.x0) / 480 * 2;
  for (const x of of(a.shapes, 'land')) assert.ok(x.pts.every((p) => p[0] > G.x0 + edge && p[0] < G.x1 - edge && p[1] > G.y0 && p[1] < G.y1));
  // More land when asked for, and more pieces of it for "many islands".
  const more = T.world({ form: 'globe', seed: 7, land: 0.8, parts: 0.4 });
  assert.ok(more.land > a.land + 0.15);
  const bits = (r) => of(r.shapes, 'land').filter((x) => Math.abs(L.area(x.pts)) > 2000).length;
  assert.ok(bits(T.world({ form: 'globe', seed: 3, land: 0.4, parts: 1 })) > bits(T.world({ form: 'globe', seed: 3, land: 0.4, parts: 0 })));
  // Without fill, only the lands (and seas inside them, as lakes).
  const bare = T.world({ form: 'globe', seed: 7, land: 0.4, parts: 0.4, fill: false });
  const kinds = new Set(bare.shapes.map((x) => x.kind));
  assert.ok(kinds.has('land') && [...kinds].every((k) => k === 'land' || k === 'lake'), [...kinds].join());
});

test('rivers run to the sea, a lake or another river, and the rest stays on land', () => {
  for (const o of [{ form: 'globe', seed: 21, land: 0.5, parts: 0.7 }, { form: 'flat', seed: 102, land: 0.5, parts: 0 }]) watered(T.world(o).shapes);
});
function watered(shapes) {
  const lands = of(shapes, 'land'), lakes = of(shapes, 'lake'), rivers = of(shapes, 'river');
  const onLand = (p) => lands.some((l) => L.inPoly(p, l.pts));
  assert.ok(rivers.length >= 10);
  for (const rv of rivers) {
    const end = rv.pts[rv.pts.length - 1];
    const near = Math.min(...lands.map((l) => shore(end, l.pts)), ...lakes.map((l) => shore(end, l.pts)), ...rivers.filter((o) => o !== rv).map((o) => L.lineDist(end, o.pts)));
    assert.ok(near < 8, 'a river ends ' + near.toFixed(1) + ' from water');
    assert.ok(onLand(rv.pts[0]), 'and starts on land');
  }
  for (const k of ['forest', 'marsh', 'mountains', 'lake']) {
    for (const x of of(shapes, k)) {
      const inside = x.pts.filter(onLand).length / x.pts.length;
      assert.ok(inside > 0.8, k + ' ' + Math.round(inside * 100) + '% on land');
    }
  }
}

test('a flat earth keeps its land inside the rim; floating islands float apart', () => {
  const flat = T.world({ form: 'flat', seed: 5, land: 0.4, parts: 0.4 });
  valid(flat.shapes);
  assert.ok(Math.abs(flat.land - 0.32) < 0.03, 'land ' + flat.land);
  for (const x of of(flat.shapes, 'land')) assert.ok(x.pts.every((p) => Math.hypot(p[0] - S.CX, p[1] - S.CY) < 560));

  const isles = T.world({ form: 'islands', seed: 5, land: 0.4, parts: 0.4 });
  valid(isles.shapes);
  const lands = of(isles.shapes, 'land');
  assert.ok(lands.length >= 4, lands.length + ' islands');
  assert.ok(Math.abs(isles.land - 0.32) < 0.03, 'land ' + isles.land);
  for (const a of lands) for (const b of lands) if (a !== b) assert.ok(!L.inPoly(a.pts[0], b.pts), 'no island inside another');
  for (const x of lands) assert.ok(x.pts.every((p) => Math.hypot(p[0] - S.CX, p[1] - S.CY) < 560));
});

test('a world grown around land already drawn keeps clear of it', () => {
  const mine = ring(500, 310, 120, 24);
  const { shapes } = T.world({ form: 'globe', seed: 7, land: 0.7, parts: 0.4, keep: [mine] });
  for (const x of shapes) assert.ok(!x.pts.some((p) => L.inPoly(p, mine)), 'nothing grows on it: ' + x.kind);
  for (const x of of(shapes, 'land')) assert.ok(!mine.some((p) => L.inPoly(p, x.pts)), 'and no land wraps round it');
});

test('a sketched land grows a real coast round the sketch, with what’s on it', () => {
  const sketch = Array.from({ length: 22 }, (_, i) => {
    const a = i / 22 * Math.PI * 2, r = 160 * (1 + 0.25 * Math.sin(a * 2 + 1) + 0.12 * Math.sin(a * 5));
    return [500 + Math.cos(a) * r * 1.3, 310 + Math.sin(a) * r];
  });
  const g = T.grow(sketch, { seed: 9 });
  assert.equal(JSON.stringify(g), JSON.stringify(T.grow(sketch, { seed: 9 })), 'the same seed grows the same land');
  assert.notEqual(JSON.stringify(T.grow(sketch, { seed: 10 }).coast), JSON.stringify(g.coast));
  valid([{ kind: 'land', pts: g.coast, amount: 0.5 }].concat(g.isles.map((pts) => ({ kind: 'land', pts, amount: 0.5 })), g.shapes));
  const area = Math.abs(L.area(sketch)), grown = Math.abs(L.area(g.coast));
  assert.ok(grown > area * 0.75 && grown < area * 1.25, 'about as big as the sketch: ' + Math.round(grown / area * 100) + '%');
  assert.ok(L.dist(L.centroid(g.coast), L.centroid(sketch)) < 25, 'and where it was');
  assert.ok(g.coast.length > sketch.length * 4, 'with a more detailed shore');
  assert.ok(of(g.shapes, 'river').length >= 1 && of(g.shapes, 'mountains').length >= 1);
  for (const x of g.shapes) assert.ok(L.inPoly(x.pts[0], g.coast) || g.isles.some((pts) => L.inPoly(x.pts[0], pts)), x.kind + ' on it');
  // Its islands keep clear of other land.
  const other = ring(790, 310, 60);
  const g2 = T.grow(sketch, { seed: 9, wild: 1, keep: [other] });
  for (const pts of g2.isles) assert.ok(!pts.some((p) => L.inPoly(p, other)));
});

test('the server swaps shapes in one go, and swaps them back', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-grow-'));
  const srv = await start({ port: 0, library: dir });
  t.after(async () => {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const api = async (method, url, body) => {
    const opts = { method, headers: {} };
    if (method !== 'GET') opts.headers['x-wpt'] = '1';
    if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['content-type'] = 'application/json'; }
    const r = await fetch(srv.url + url, opts);
    return { status: r.status, body: await r.json() };
  };
  const bad = (r, status, re) => { assert.equal(r.status, status, JSON.stringify(r.body)); assert.match(r.body.error, re); };
  const sketch = ring(500, 310, 150, 16);
  let r = await api('POST', '/api/map/shapes', { kind: 'land', level: 'world', pts: sketch, name: 'Highmarch' });
  const land = r.body.item;
  assert.deepEqual([land.gen, land.sketch], [null, null]);
  r = await api('POST', '/api/map/shapes', { kind: 'town', level: 'world', pts: ring(900, 300, 8), gen: 'world' });
  const town = r.body.item;
  r = await api('POST', '/api/map/shapes', { kind: 'street', level: 'city', town: town.id, pts: [[898, 300], [902, 301]] });
  const street = r.body.item;

  // "Make it realistic": the land swapped for its grown self (keeping its id, name and sketch),
  // with what grew on it.
  const g = T.grow(sketch, { seed: 4 });
  const grown = [{ ...land, pts: g.coast, sketch }].concat(g.shapes.map((x) => ({ world: 'home', level: 'world', kind: x.kind, pts: x.pts, amount: x.amount, gen: land.id })));
  r = await api('POST', '/api/map/swap', { world: 'home', remove: [land.id], add: grown });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.removed.shapes.map((x) => x.id), [land.id]);
  assert.deepEqual([r.body.removed.pins, r.body.removed.worlds], [[], []]);
  const added = r.body.added;
  assert.equal(added.length, grown.length);
  assert.deepEqual([added[0].id, added[0].name, added[0].created, added[0].sketch.length, added[0].gen], [land.id, 'Highmarch', land.created, 16, null]);
  assert.ok(added.slice(1).every((x) => x.gen === land.id && x.name.startsWith('Unnamed') && x.id !== land.id));
  r = await api('GET', '/api/map');
  assert.equal(r.body.shapes.length, 3 + g.shapes.length);
  assert.deepEqual(r.body.shapes.find((x) => x.id === land.id).pts.length, g.coast.length);

  // What grew can't be changed into something else by an edit.
  r = await api('PATCH', '/api/map/shapes/' + land.id, { gen: 'world', sketch: null, name: 'High March' });
  assert.deepEqual([r.body.item.gen, r.body.item.sketch.length, r.body.item.name], [null, 16, 'High March']);

  // Undo swaps back: the land as drawn, under its id, and nothing that grew.
  r = await api('POST', '/api/map/swap', { world: 'home', remove: added.map((x) => x.id), add: r.body.item ? [{ ...land }] : [] });
  assert.deepEqual(r.body.added.map((x) => [x.id, x.pts.length, x.sketch]), [[land.id, 16, null]]);
  r = await api('GET', '/api/map');
  assert.deepEqual(r.body.shapes.map((x) => x.id).sort(), [land.id, town.id, street.id].sort());

  // A town swapped away takes its street map; ids already taken get new ones.
  r = await api('POST', '/api/map/swap', { remove: [town.id], add: [{ ...town, id: land.id }] });
  assert.deepEqual(r.body.removed.shapes.map((x) => x.id).sort(), [town.id, street.id].sort());
  assert.notEqual(r.body.added[0].id, land.id);
  assert.equal(r.body.added[0].gen, 'world');

  // Nothing is swapped when anything in it is wrong.
  const before = (await api('GET', '/api/map')).body.shapes.length;
  await bad(await api('POST', '/api/map/swap', { world: 'nowhere1', remove: [], add: [] }), 404, /isn’t on the map/);
  await bad(await api('POST', '/api/map/swap', { remove: [land.id], add: [{ kind: 'land', level: 'world', pts: sketch, world: 'other123' }] }), 400, /one world/);
  await bad(await api('POST', '/api/map/swap', { remove: [land.id], add: [{ kind: 'river', level: 'world', pts: [[0, 0], [9, 9]], sketch }] }), 400, /Only a land keeps/);
  await bad(await api('POST', '/api/map/swap', { remove: [land.id], add: [{ kind: 'land', level: 'world', pts: sketch, gen: 'Not an id!' }] }), 400, /grew it/);
  await bad(await api('POST', '/api/map/swap', { remove: [land.id], add: [{ kind: 'street', level: 'city', town: town.id, pts: [[0, 0], [9, 9]] }] }), 400, /its town/);
  await bad(await api('POST', '/api/map/swap', { remove: ['../x'], add: [] }), 400, /their ids/);
  await bad(await api('POST', '/api/map/swap', { add: Array.from({ length: 5000 }, () => ({ kind: 'lake', level: 'world', pts: ring(10, 10, 3, 3) })) }), 400, /too many shapes/);
  assert.equal((await api('GET', '/api/map')).body.shapes.length, before);
});

test('starting over wipes one world (pins and notes too) and grows a new one, and undo brings it all back', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-over-'));
  const srv = await start({ port: 0, library: dir });
  t.after(async () => {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const api = async (method, url, body, headers) => {
    const opts = { method, headers: Object.assign({}, headers) };
    if (method !== 'GET') opts.headers['x-wpt'] = '1';
    if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['content-type'] = 'application/json'; }
    const r = await fetch(srv.url + url, opts);
    return { status: r.status, body: await r.json() };
  };
  const page = (await api('POST', '/api/wiki', { title: 'Mira Vale', category: 'people' })).body.page;
  const moon = (await api('POST', '/api/map/worlds', { kind: 'moon', parent: 'home', form: 'globe', name: 'Pale' })).body.item;
  const canonLand = (await api('POST', '/api/map/shapes', { kind: 'land', level: 'world', pts: ring(300, 300, 60), canon: true })).body.item;
  const land = (await api('POST', '/api/map/shapes', { kind: 'land', level: 'world', pts: ring(600, 300, 80), name: 'Highmarch' })).body.item;
  const town = (await api('POST', '/api/map/shapes', { kind: 'town', level: 'world', pts: ring(600, 300, 8) })).body.item;
  await api('POST', '/api/map/shapes', { kind: 'street', level: 'city', town: town.id, pts: [[598, 300], [602, 301]] });
  const pin = (await api('POST', '/api/map/pins', { page: page.id, at: [600, 300] })).body.item;
  const note = (await api('POST', '/api/map/notes', { at: [610, 310], text: 'Storms here' })).body.item;
  const moonLand = (await api('POST', '/api/map/shapes', { world: moon.id, kind: 'land', level: 'world', pts: ring(500, 300, 50) })).body.item;
  let map = (await api('GET', '/api/map')).body;
  const seen = map.change;

  // "Start over" plans no erasing of its own (the server wipes the world) and grows on all of it.
  const plan = T.worldSwap({ world: 'home', form: 'globe', shapes: map.shapes, pins: map.pins, notes: map.notes, seed: 7, land: 0.3, parts: 0.4, fill: false, wipe: true });
  assert.deepEqual([plan.remove, plan.kept], [[], 0]);
  assert.ok(plan.add.length > 0 && plan.add.every((x) => x.gen === 'world' && x.world === 'home' && !x.canon));
  let r = await api('POST', '/api/map/swap', { world: 'home', wipe: true, add: plan.add }, { 'x-wpt-tab': 'tab1' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.removed.shapes.map((x) => x.id).sort(), map.shapes.filter((x) => x.world === 'home').map((x) => x.id).sort(), 'every shape on the world, canon too, and the street map');
  assert.deepEqual([r.body.removed.pins.map((x) => x.id), r.body.removed.notes.map((x) => x.id)], [[pin.id], [note.id]]);
  map = (await api('GET', '/api/map')).body;
  assert.deepEqual(map.shapes.filter((x) => x.world === moon.id).map((x) => x.id), [moonLand.id], 'the moon is left alone');
  assert.equal(map.shapes.filter((x) => x.world === 'home').length, plan.add.length);
  assert.deepEqual([map.pins, map.notes], [[], []]);

  // Undo puts it all back as it was, under the same ids.
  r = await api('POST', '/api/map/swap', T.unswap('home', r.body));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  map = (await api('GET', '/api/map')).body;
  assert.deepEqual(map.shapes.map((x) => x.id).sort(), [canonLand.id, land.id, town.id, moonLand.id, map.shapes.find((x) => x.level === 'city').id].sort());
  assert.deepEqual([map.pins.map((x) => x.id), map.notes.map((x) => x.id)], [[pin.id], [note.id]]);
  assert.equal(map.shapes.find((x) => x.id === land.id).name, 'Highmarch');

  // Claude's "start over" keeps what's canon (and pins and notes), and erases the rest.
  const clear = T.worldSwap({ world: 'home', form: 'globe', shapes: map.shapes, pins: map.pins, notes: map.notes, seed: 7, land: 0.3, parts: 0.4, fill: false, clear: true, by: 'claude' });
  assert.deepEqual(clear.remove.sort(), [land.id, town.id].sort());
  assert.ok(clear.add.every((x) => x.by === 'claude'));
  assert.ok(clear.grown.shapes.filter((x) => x.kind === 'land').every((x) => !x.pts.some((p) => A.lib.inPoly(p, canonLand.pts))), 'the new land keeps clear of the canon land');

  // The map's change list says who changed it, from which tab, and what Claude did.
  await api('POST', '/api/map/notes', { at: [1, 1], text: 'x' }, { 'x-wpt-by': 'claude', 'x-wpt-map': String(MAP_VERSION), 'x-wpt-note': encodeURIComponent('wrote a note “x”') });
  const feed = (await api('GET', '/api/map/changes?since=' + seen)).body;
  assert.deepEqual(feed.changes.map((c) => [c.by, c.tab, c.note]), [['app', 'tab1', ''], ['app', '', ''], ['claude', '', 'wrote a note “x”']]);
  assert.equal(feed.n, seen + 3);
  assert.deepEqual((await api('GET', '/api/map/changes?since=' + feed.n)).body.changes, []);
});
