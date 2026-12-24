// Tests for the map's file (map/map.json) when more than one version of the app saves it: what a
// newer one put there is kept, and what an older one took out is put back (readMap, writeMap and
// heal in app/library.js). Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { start } = require('../server.js');
const { MAP_VERSION } = require('../library.js');

const ring = (cx, cy, r, n = 12) => Array.from({ length: n }, (_, i) => [Math.round((cx + Math.cos(i / n * Math.PI * 2) * r) * 100) / 100, Math.round((cy + Math.sin(i / n * Math.PI * 2) * r) * 100) / 100]);
function library(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-map-')), file = path.join(dir, 'map', 'map.json'), old = path.join(dir, 'history', 'map');
  let srv = null;
  t.after(async () => { if (srv) await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const api = async (method, url, body) => { const r = await fetch(srv.url + url, { method, headers: { 'X-WPT': '1', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }), j = await r.json(); assert.equal(r.status, 200, j.error); return j; };
  return {
    file, old, api, read: () => JSON.parse(fs.readFileSync(file, 'utf8')),
    write: (j) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(j, null, 2)); },
    up: async () => { srv = await start({ port: 0, library: dir }); }, down: async () => { await srv.close(); srv = null; },
    shapes: async () => new Map((await api('GET', '/api/map')).shapes.map((x) => [x.id, x])),
    // The file, once it says this (it's put right just after it's read).
    until: async (ok) => { for (let i = 0; i < 100; i++) { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (ok(j)) return j; await new Promise((r) => setTimeout(r, 20)); } assert.fail('the file was never saved so'); }
  };
}

test('what a newer version of the app has put in the map is kept by this one', async (t) => {
  const lib = library(t), said = { world: 'home', amount: 0.5, ver: 0, canon: false, page: null, level: 'world', town: null, from: null, until: null };
  const volcano = { id: 'aaaaaa1', kind: 'volcano', name: 'Mount Ash', pts: ring(500, 300, 10), closed: true, lava: { runs: [1, 2] }, ...said };
  const vale = { id: 'bbbbbb2', kind: 'region', name: 'The Vale', pts: ring(500, 300, 60), terrain: 'glacier', moss: null, songs: ['one'], ...said };
  lib.write({ version: 7, shapes: [volcano, vale], pins: [{ id: 'cccccc3', world: 'home', page: 'dddddd4', at: [500, 300], year: 3, route: 'by dragon' }], notes: [], worlds: [], constellations: [], scan: null, caravans: [{ id: 'eeeeee5' }] });
  await lib.up();
  const seen = await lib.shapes();
  assert.deepEqual([seen.get('aaaaaa1').kind, seen.get('aaaaaa1').name, seen.get('bbbbbb2').terrain, 'lava' in seen.get('aaaaaa1')], ['pencil', 'Mount Ash', null, false], 'it’s shown as best it can be');
  await lib.api('PATCH', '/api/map/shapes/bbbbbb2', { name: 'The Long Vale' });
  let j = lib.read(), [a, b] = j.shapes;
  assert.deepEqual([j.version, j.caravans, a.kind, a.lava, b.name, b.terrain, b.moss, b.songs, j.pins[0].route], [7, [{ id: 'eeeeee5' }], 'volcano', { runs: [1, 2] }, 'The Long Vale', 'glacier', null, ['one'], 'by dragon']);
  // What you change is changed, though; and one drawn again keeps the rest.
  await lib.api('PATCH', '/api/map/shapes/bbbbbb2', { terrain: 'snow' });
  await lib.api('POST', '/api/map/swap', { world: 'home', remove: ['bbbbbb2'], add: [{ ...said, id: 'bbbbbb2', kind: 'region', name: 'The Long Vale', terrain: 'snow', pts: ring(500, 300, 70), closed: true }] });
  [a, b] = (j = lib.read()).shapes;
  assert.deepEqual([a.kind, b.terrain, b.songs, b.pts[0]], ['volcano', 'snow', ['one'], [570, 300]]);
  await lib.api('POST', '/api/map/swap', { world: 'home', remove: ['aaaaaa1'], add: [{ ...said, id: 'aaaaaa1', kind: 'lake', name: 'Lake Ash', pts: volcano.pts, closed: true }] });
  a = lib.read().shapes[0];
  assert.deepEqual([a.kind, a.name, 'lava' in a], ['lake', 'Lake Ash', false], 'made into something else, it’s that');
});

// Saves the map the way the app did before version 2 (it's what a copy of it still running does).
const KINDS_1 = ['land', 'lake', 'forest', 'marsh', 'region', 'town', 'mountains', 'river', 'road', 'border', 'pencil', 'district', 'square', 'garden', 'street', 'wall', 'canal'];
const FIELDS_1 = ['id', 'world', 'kind', 'name', 'pts', 'gen', 'sketch', 'by', 'closed', 'level', 'town', 'amount', 'ver', 'canon', 'page', 'from', 'until', 'created', 'changed'];
function olderSave(lib, change, copy) {
  if (copy) fs.copyFileSync(lib.file, path.join(lib.old, copy + ' map.json'));
  const j = lib.read();
  j.version = 1;
  j.shapes = j.shapes.map((x) => ({ ...Object.fromEntries(Object.entries(x).filter(([k]) => FIELDS_1.includes(k))), kind: KINDS_1.includes(x.kind) ? x.kind : 'pencil' }));
  change(j.shapes);
  lib.write(j);
}

test('a map saved by an older copy of the app is put right', async (t) => {
  const lib = library(t);
  await lib.up();
  const add = async (o) => (await lib.api('POST', '/api/map/shapes', { level: 'world', ...o })).item.id;
  const ids = {
    land: await add({ kind: 'land', name: 'The Reaches', terrain: 'plains', pts: ring(500, 300, 200) }),
    realm: await add({ kind: 'country', name: 'The Heron Lands', tint: 'teal', pts: ring(500, 300, 80) }),
    wood: await add({ kind: 'forest', name: 'The Farwoods', terrain: 'snow', trees: 'bare', pts: ring(450, 300, 40) }),
    cave: await add({ kind: 'landmark', name: 'Oswin’s Cave', mark: 'cave', pts: ring(420, 330, 4) }),
    city: await add({ kind: 'city', name: 'Fairholt', mark: 'castle', pts: ring(560, 300, 20) }),
    vale: await add({ kind: 'region', name: 'The Vale', terrain: 'farmland', pts: ring(520, 380, 40) })
  };
  ids.hall = await add({ kind: 'building', level: 'city', town: ids.city, name: 'Halden Academy', mark: 'academy', pts: ring(560, 300, 2) });
  const good = await lib.shapes(), same = (now, but) => { for (const id of Object.values(ids)) if (!but.includes(id)) assert.deepEqual(now.get(id), good.get(id)); };
  // It names one thing, erases another, draws a third and moves a fourth.
  olderSave(lib, (list) => {
    list.find((x) => x.id === ids.realm).name = 'Realm of Wolves';
    list.splice(list.findIndex((x) => x.id === ids.vale), 1);
    list.push({ ...list[0], id: 'ffffff6', kind: 'town', name: 'Hythe', pts: ring(480, 250, 6) });
    list.find((x) => x.id === ids.city).pts = ring(570, 300, 20);
  });
  assert.equal(lib.read().shapes.find((x) => x.id === ids.city).kind, 'pencil', 'the city was a sketch');
  const now = await lib.shapes();
  same(now, [ids.realm, ids.vale, ids.city]);
  assert.deepEqual(now.get(ids.realm), { ...good.get(ids.realm), name: 'Realm of Wolves' }, 'what it did change is as it left it');
  assert.deepEqual(now.get(ids.city), { ...good.get(ids.city), pts: ring(570, 300, 20) });
  assert.deepEqual([now.has(ids.vale), now.get('ffffff6').name], [false, 'Hythe']);
  const j = await lib.until((x) => x.version === MAP_VERSION);
  assert.equal(j.shapes.find((x) => x.id === ids.city).kind, 'city', 'and it’s saved so');

  // The app was closed when it saved it again: then it's by the copy that kept.
  await lib.api('PATCH', '/api/map/shapes/' + ids.realm, { tint: 'violet' });
  await lib.down();
  olderSave(lib, () => {}, '9999-01-01 00-00-00-000');
  olderSave(lib, () => {}, '9999-01-01 00-02-00-000');
  await lib.up();
  const again = await lib.shapes();
  same(again, [ids.realm, ids.vale, ids.city]);
  assert.deepEqual([again.get(ids.realm).kind, again.get(ids.realm).tint, again.get(ids.city).mark], ['country', 'violet', 'castle']);
});

test('a map from before version 2 is taken as it is', async (t) => {
  const lib = library(t), said = { world: 'home', amount: 0.5, ver: 0, canon: false, page: null, level: 'world', town: null, from: null, until: null };
  lib.write({ version: 1, shapes: [{ id: 'aaaaaa1', kind: 'region', name: 'The Vale', pts: ring(500, 300, 60), closed: true, terrain: 'snow', ...said }, { id: 'bbbbbb2', kind: 'pencil', name: '', pts: ring(480, 300, 9), closed: true, ...said }], pins: [], notes: [], worlds: [], constellations: [], scan: null });
  const before = fs.readFileSync(lib.file, 'utf8');
  await lib.up();
  const seen = await lib.shapes();
  assert.deepEqual([...seen.values()].map((x) => [x.kind, x.terrain, x.tint, x.mark, x.redrawn]), [['region', 'snow', null, null, null], ['pencil', null, null, null, null]]);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(fs.readFileSync(lib.file, 'utf8'), before, 'nothing’s saved until something’s changed');
  await lib.api('PATCH', '/api/map/shapes/aaaaaa1', { name: 'Vale' });
  assert.equal(lib.read().version, MAP_VERSION);
});

test('one from version 2 on is taken as it is too: what you took off stays off', async (t) => {
  const lib = library(t);
  await lib.up();
  const { id } = (await lib.api('POST', '/api/map/shapes', { level: 'world', kind: 'forest', name: 'The Farwoods', terrain: 'snow', trees: 'fir', pts: ring(450, 300, 40) })).item;
  // (a copy of it from version 2 doesn't know trees, but keeps what it doesn't know)
  const j = lib.read();
  fs.mkdirSync(lib.old, { recursive: true });
  fs.copyFileSync(lib.file, path.join(lib.old, '9999-01-01 00-00-00-000 map.json'));
  lib.write({ ...j, version: 2, shapes: j.shapes.map((x) => ({ ...x, terrain: null })) });
  const now = (await lib.shapes()).get(id);
  assert.deepEqual([now.terrain, now.trees], [null, 'fir']);
});
