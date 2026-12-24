// Tests for the places on a map: regions and countries, and how their edges settle (areas.js);
// landmarks and buildings (places.js); cities, their walls and their districts (atlas.js); and what
// the server keeps of them. Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const A = require('../public/atlas.js');
const { start } = require('../server.js');

const L = A.lib;
const ring = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * Math.PI * 2) * r, cy + Math.sin(i / n * Math.PI * 2) * r]);
const shape = (o) => Object.assign({ world: 'home', closed: A.closedFor(o.kind) !== false, name: '', amount: 0.5, ver: 0, canon: false, level: 'world', town: null, page: null, from: null, until: null }, o);
const land = shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 300, 200, 40) });
const world = (...shapes) => A.world([land, ...shapes], new Map());
const by = (list, id) => list.find((g) => (g.sh || g).id === id);
// Where a line from the middle of the land, going this way, comes to its shore.
const coast = (W, deg) => { const u = [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)]; let d = 100; while (W.ctx.onLand([500 + u[0] * d, 300 + u[1] * d])) d += 0.5; return [d, (e) => [500 + u[0] * e, 300 + u[1] * e]]; };
const linesOf = (d) => d.split('M').filter(Boolean).map((s) => s.replace('Z', '').split('L').map((q) => q.split(' ').map(Number)));

test('a region drawn up to the coast goes on to it, and one that stops well short stays as drawn', () => {
  // Drawn by a quick hand: about 10 short of the shore on the right.
  const near = shape({ id: 'regn01', kind: 'region', name: 'Shoremark', pts: [[560, 220], [640, 215], [676, 260], [688, 300], [676, 345], [640, 385], [560, 380]] });
  const W = world(near), g = by(W.regions, 'regn01');
  for (const deg of [-12, 0, 12]) { const [d, at] = coast(W, deg); assert.ok(A.covers(g, at(d - 1.5)) && !A.covers(g, at(d + 2)), 'right to the shore at ' + deg + '°'); }
  const far = shape({ id: 'regn02', kind: 'region', name: 'Heartland', pts: ring(470, 300, 60) }), F = by(world(far).regions, 'regn02');
  assert.ok(Math.abs(Math.abs(L.area(F.poly)) / Math.abs(L.area(far.pts)) - 1) < 0.06 && F.poly.every((p) => L.lineDist(p, far.pts, true) < 6), 'one in the middle of the land is where it was drawn');
});

test('regions and countries go by a border you draw, and close the gap between each other', () => {
  const border = shape({ id: 'brdr01', kind: 'border', closed: false, pts: [[500, 110], [510, 200], [490, 300], [512, 400], [500, 490]] });
  for (const kind of ['region', 'country']) {
    const west = shape({ id: 'west01', kind, name: 'Westmark', pts: [[380, 200], [486, 205], [500, 300], [488, 395], [380, 400], [360, 300]] }), east = shape({ id: 'east01', kind, name: 'Eastmark', pts: [[518, 200], [620, 200], [640, 300], [620, 400], [522, 396], [506, 300]] });
    const W = world(border, west, east), list = kind === 'region' ? W.regions : W.countries, a = by(list, 'west01'), b = by(list, 'east01'), line = W.borders[0].pts;
    const mid = line.filter((p) => p[1] > 225 && p[1] < 375);
    assert.ok(mid.length > 20 && mid.every((p) => L.lineDist(p, a.poly, true) < 0.6 && L.lineDist(p, b.poly, true) < 0.6), kind + ': both end at the border');
    // With no border, the gap between the two is shared out.
    const V = world(west, east), [c, d] = ['west01', 'east01'].map((id) => by(kind === 'region' ? V.regions : V.countries, id));
    for (let y = 230; y <= 370; y += 10) assert.ok([484, 496, 508, 520].every((x) => A.covers(c, [x, y]) !== A.covers(d, [x, y])), kind + ': no gap at ' + y);
  }
});

test('countries lie over regions and forests: two can share a great wood', () => {
  const wood = shape({ id: 'wood01', kind: 'forest', name: 'The Farwoods', pts: ring(500, 300, 110) }), vale = shape({ id: 'regn01', kind: 'region', name: 'The Vale', pts: ring(500, 300, 130) });
  const north = shape({ id: 'nort01', kind: 'country', name: 'Realm of the Queen', pts: ring(500, 235, 72) }), south = shape({ id: 'sout01', kind: 'country', name: 'The Heron Lands', pts: ring(500, 365, 72) });
  const W = world(wood, vale, north, south), n = by(W.countries, 'nort01'), s = by(W.countries, 'sout01');
  for (const p of [[500, 230], [500, 370]]) assert.ok(A.covers(W.forests[0], p) && A.covers(W.regions[0], p) && A.covers(n, p) !== A.covers(s, p), 'the wood, the region and one country are all there');
  assert.ok(A.TINTS[n.tint] && A.TINTS[s.tint] && n.tint !== s.tint, 'neighbours get colours of their own');
  const V = world(wood, Object.assign({}, north, { tint: 'violet' }), south);
  assert.deepEqual([by(V.countries, 'nort01').tint, by(V.countries, 'sout01').tint !== 'violet'], ['violet', true], 'the one you choose is kept, and the other goes round it');
  // The nearest place to a point is the smallest it's in; what a click there finds has them all.
  const found = A.shapesAt(W, [500, 225], { tol: 1, reach: (t) => t.r }).map((x) => x.id);
  for (const id of ['wood01', 'regn01', 'nort01']) assert.ok(found.includes(id), id + ' can be picked');
});

test('a country is lined where it ends on land, and not along its shore', () => {
  const realm = shape({ id: 'west01', kind: 'country', name: 'Westmark', pts: [[560, 220], [640, 215], [676, 260], [688, 300], [676, 345], [640, 385], [560, 380]] }), W = world(realm), g = by(W.countries, 'west01'), shore = W.lands[0].poly;
  const edge = L.resample(g.poly, 1, true), onShore = edge.filter((p) => L.lineDist(p, shore, true) < 0.8), rest = edge.filter((p) => L.lineDist(p, shore, true) > 3);
  assert.ok(onShore.length > 60 && rest.length > 150, 'it has a shore, and borders on land: ' + [onShore.length, rest.length]);
  assert.ok(rest.every((p) => g.inland.some((l) => L.lineDist(p, l) < 0.6)), 'all of its borders on land are lined');
  assert.ok(g.inland.flat().filter((p) => L.lineDist(p, shore, true) < 0.5).length < 6, 'and its shore isn’t');
});

test('a landmark is made the way a town is, and its picture comes from its name', () => {
  const W = world(), offer = A.suggest({ level: 'world', closed: true, pts: ring(500, 300, 5) }, W);
  assert.ok(offer.list.includes('landmark'));
  for (const [name, mark] of Object.entries({ 'Oswin’s Cave': 'cave', 'The Fallen Tower': 'tower', 'Ruins of Vael': 'ruins', 'The Old Mill': 'mill', 'Fort Brannoc': 'castle' })) assert.equal(A.markNamed(name), mark, name);
  assert.equal(A.markNamed('Farrowden'), null);
  const V = world(shape({ id: 'mark01', kind: 'landmark', name: 'Oswin’s Cave', pts: ring(480, 280, 5) }), shape({ id: 'mark02', kind: 'landmark', name: 'Oswin’s Cave', mark: 'shrine', pts: ring(560, 330, 5) }), shape({ id: 'mark03', kind: 'landmark', pts: ring(420, 330, 5) }));
  assert.deepEqual(V.landmarks.map((m) => m.mark), ['cave', 'shrine', 'other'], 'what you choose goes before the name');
  assert.ok(V.landmarks.every((m) => A.MARKS[m.mark].icon) && L.dist(V.landmarks[0].c, [480, 280]) < 0.5);
  assert.equal(A.shapesAt(V, [480, 278], { tol: 1, reach: () => 5 })[0].id, 'mark01', 'a click on it picks it');
});

test('a building stands where you draw it, with the houses built round it', () => {
  const town = shape({ id: 'town01', kind: 'town', name: 'Thornwick', pts: ring(500, 300, 14) }), on = (o) => shape(Object.assign({ level: 'city', town: 'town01' }, o));
  const school = on({ id: 'bldg01', kind: 'building', name: 'Halden Academy', pts: [[504, 292], [508, 293], [507.4, 296], [503.4, 295.2]] }), jail = on({ id: 'bldg02', kind: 'building', mark: 'prison', pts: ring(493, 305, 1.6) });
  const W = world(town, school, jail), P = A.plan(W.towns[0], W, new Map()), bare = A.plan(world(town).towns[0], world(town), new Map());
  assert.deepEqual(W.buildings.map((b) => b.type), ['academy', 'prison'], 'by its name, or as you say');
  assert.ok(P.greatD.length > bare.greatD.length && P.greatInkD.length > bare.greatInkD.length);
  const homes = linesOf(P.houseD).map((h) => L.centroid(h));
  assert.ok(homes.length > 60 && homes.every((p) => W.buildings.every((b) => !L.inPoly(p, b.ring))), 'no house in it');
  assert.ok(linesOf(bare.houseD).map((h) => L.centroid(h)).some((p) => L.inPoly(p, W.buildings[0].ring)), 'though there was one there before');
  assert.deepEqual(P.labels.filter((l) => l.type === 'building').map((l) => [l.id, l.text, l.own]), [['bldg01', 'Halden Academy', true], ['bldg02', 'Prison', false]]);
  // What stands in the middle of a town is up to you too; there's no market square unless you want one.
  assert.ok(!A.CHOICES.city.area.includes('square') && A.CHOICES.city.area.includes('building') && Object.keys(A.BUILDINGS).length >= 20);
  const keep = world(Object.assign({}, town, { mark: 'castle' })), K = A.plan(keep.towns[0], keep, new Map());
  assert.equal(A.heartIn(keep.towns[0]), 'castle');
  assert.deepEqual(K.labels.filter((l) => l.type === 'building').map((l) => l.text), ['Castle']);
});

test('a city’s walls run straight from corner to corner, however round it was drawn', () => {
  const W = world(shape({ id: 'city01', kind: 'city', name: 'Vael', pts: ring(500, 300, 26, 40) })), wall = W.towns[0].ring;
  let turns = 0, straight = 0;
  wall.forEach((p, i) => { const a = wall[(i + wall.length - 1) % wall.length], b = wall[(i + 1) % wall.length], t = Math.abs(Math.atan2((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]), (p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1]))); if (t > 0.12) turns++; else if (t < 0.01) straight++; });
  assert.ok(turns >= 6 && turns <= 24 && straight > wall.length * 0.7, turns + ' corners, and ' + straight + ' of ' + wall.length + ' points on a straight wall');
  assert.ok(wall.every((p) => Math.abs(L.dist(p, [500, 300]) - 26) < 3), 'and it’s still where it was drawn');
});

test('two cities side by side share one wall, with a gate where the road goes through', () => {
  const west = shape({ id: 'city01', kind: 'city', name: 'Halden', pts: [[454, 286], [466, 278], [479, 281], [482, 294], [481, 308], [483, 317], [470, 321], [456, 312], [451, 300]] }), east = shape({ id: 'city02', kind: 'city', name: 'Fairholt', pts: [[483, 282], [494, 285], [503, 293], [505, 306], [496, 316], [484, 318], [482, 306], [483.5, 294]] });
  const road = shape({ id: 'road01', kind: 'road', closed: false, pts: [[400, 304], [450, 302], [468, 300], [492, 300], [520, 294], [560, 298]] });
  const W = world(west, east, road), a = by(W.towns, 'city01'), b = by(W.towns, 'city02'), [pa, pb] = [a, b].map((t) => A.plan(t, W, new Map()));
  const common = a.ring.filter((p) => b.ring.some((q) => L.dist(p, q) < 0.05));
  assert.ok(common.length > 20 && L.bbox(common)[3] - L.bbox(common)[1] > 28, 'the same line, all the way down between them');
  // Neither sticks out past the other where it ends.
  const top = Math.min(...a.ring.concat(b.ring).filter((p) => p[0] > 479 && p[0] < 485).map((p) => p[1]));
  assert.ok(top > 279.5, 'and neither grows a horn at the end of it: ' + top);
  // One of them draws it, with a gap for the road.
  const drawn = [pa, pb].map((P) => linesOf(P.wallD).flat().filter((p) => L.lineDist(p, common) < 0.3).length).sort((x, y) => x - y);
  assert.ok(drawn[0] < 8 && drawn[1] > 100, 'the wall between is drawn once: ' + drawn);
  const through = W.roads[0].pts.filter((p) => L.lineDist(p, common) < 0.5)[0];
  for (const P of [pa, pb]) assert.ok(linesOf(P.wallD).flat().every((p) => L.dist(p, through) > 0.5), 'and the road goes through a gate in it');
  // A third one that's nowhere near has a wall of its own.
  const alone = world(west, shape({ id: 'city03', kind: 'city', name: 'Aldermere', pts: ring(590, 300, 20) }));
  assert.ok(!alone.towns.some((t) => (t.shared || []).length));
});

test('districts fill the city up to its walls, and each other', () => {
  const city = shape({ id: 'city01', kind: 'city', name: 'Fairholt', pts: ring(500, 300, 28, 30) }), ward = (id, name, pts) => shape({ id, kind: 'district', level: 'city', town: 'city01', name, pts });
  const W = world(city, ward('ward01', 'Halden', [[476, 285], [497, 276], [498, 324], [478, 316]]), ward('ward02', 'Old Fairholt', [[501, 276], [522, 286], [523, 314], [502, 324]])), tw = W.towns[0], [halden, old] = ['ward01', 'ward02'].map((id) => by(W.districts, id));
  let one = 0, both = 0, all = 0;
  for (let x = 480; x <= 520; x += 2) for (let y = 282; y <= 318; y += 2) if (L.inPoly([x, y], tw.ring) && L.lineDist([x, y], tw.ring, true) > 1) { all++; const n = A.covers(halden, [x, y]) + A.covers(old, [x, y]); if (n === 1) one++; if (n === 2) both++; }
  assert.ok(one / all > 0.97 && !both, one + ' of ' + all + ' places are in one of the two');
  const labels = A.plan(tw, W, new Map()).labels.filter((l) => l.type === 'district').map((l) => l.text);
  assert.deepEqual(labels.sort(), ['Halden', 'Old Fairholt']);
});

test('the server keeps countries, landmarks and buildings, and what’s chosen for each', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-places-'));
  let srv = await start({ port: 0, library: dir });
  t.after(async () => { await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const api = async (method, url, body) => { const r = await fetch(srv.url + url, { method, headers: { 'X-WPT': '1', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const add = async (o) => (await api('POST', '/api/map/shapes', Object.assign({ level: 'world' }, o))).body.item, patch = async (id, fields) => { const r = await api('PATCH', '/api/map/shapes/' + id, fields); return r.status === 200 ? r.body.item : r.body.error; };
  const realm = await add({ kind: 'country', name: 'The Heron Lands', tint: 'teal', pts: ring(500, 300, 60) }), cave = await add({ kind: 'landmark', name: 'Oswin’s Cave', mark: 'cave', pts: ring(500, 300, 4) }), town = await add({ kind: 'town', name: 'Hythe', pts: ring(520, 300, 9) });
  assert.deepEqual([realm.kind, realm.tint, cave.kind, cave.mark], ['country', 'teal', 'landmark', 'cave']);
  const hall = await add({ kind: 'building', level: 'city', town: town.id, name: 'Halden Academy', mark: 'academy', pts: ring(520, 300, 1) });
  assert.deepEqual([hall.kind, hall.level, hall.town, hall.mark], ['building', 'city', town.id, 'academy']);
  assert.equal((await patch(realm.id, { tint: 'violet' })).tint, 'violet');
  assert.equal((await patch(town.id, { mark: 'castle' })).mark, 'castle', 'a town says what stands in its middle');
  assert.match(await patch(realm.id, { tint: 'beige' }), /colour/i);
  assert.equal((await patch(cave.id, { mark: 'academy' })).mark, null, 'a landmark isn’t a building');
  assert.match(await patch(cave.id, { mark: 'cheese' }), /not|kind/i);
  // Made into something else, a shape keeps only what that has.
  const was = (await api('GET', '/api/map')).body.shapes.find((x) => x.id === realm.id), swapped = await api('POST', '/api/map/swap', { world: 'home', remove: [realm.id], add: [Object.assign(A.fieldsOf(was), { kind: 'region' })] }), now = swapped.body.added[0];
  assert.deepEqual([now.id, now.kind, now.tint, now.name], [realm.id, 'region', null, 'The Heron Lands']);
  // And it's all in the file.
  const all = async () => (await api('GET', '/api/map')).body.shapes, before = await all();
  await srv.close();
  srv = await start({ port: 0, library: dir });
  assert.deepEqual(await all(), before);
});
