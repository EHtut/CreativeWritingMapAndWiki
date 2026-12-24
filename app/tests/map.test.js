// Tests for app/public/atlas.js, and the map the server keeps with it, against a throwaway
// library folder. Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const A = require('../public/atlas.js');
const { start } = require('../server.js');
const { MAP_VERSION } = require('../library.js');

const ring = (cx, cy, r, n = 12) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * 6.283) * r, cy + Math.sin(i / n * 6.283) * r]);
const shape = (o) => Object.assign({ closed: A.closedFor(o.kind) !== false, amount: 0.5, ver: 0, canon: true, level: 'world', town: null, page: null, from: null, until: null }, o);
// A small world: an island with a forest, a lake, a river, a road between two towns, mountains.
const sample = () => [
  shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 300, 260, 24) }),
  shape({ id: 'wood01', kind: 'forest', name: 'Wyrmwood', pts: ring(420, 220, 50) }),
  shape({ id: 'lake01', kind: 'lake', name: 'Cold Tarn', pts: ring(620, 180, 14) }),
  shape({ id: 'mnts01', kind: 'mountains', name: 'The Spinefells', pts: [[560, 120], [620, 100], [700, 110]] }),
  shape({ id: 'rivr01', kind: 'river', name: 'River Wend', pts: [[600, 200], [560, 280], [500, 330], [420, 420], [300, 560]] }),
  shape({ id: 'town01', kind: 'town', name: 'Thornwick', pts: ring(520, 320, 11) }),
  shape({ id: 'town02', kind: 'town', name: 'Saltmere', pts: ring(380, 430, 7) }),
  shape({ id: 'road01', kind: 'road', name: 'The Vale road', pts: [[520, 320], [460, 370], [380, 430]] }),
  shape({ id: 'strt01', kind: 'street', name: 'Ash Lane', level: 'city', town: 'town01', pts: [[514, 316], [520, 322], [526, 327]] })
];

test('what’s in a place: all that lies mostly inside it, and the street maps there', () => {
  const shapes = sample().concat([
    shape({ id: 'isle01', kind: 'land', name: 'Gull Rock', pts: ring(900, 300, 30) }),
    shape({ id: 'cave01', kind: 'landmark', name: 'Oswin’s Cave', closed: false, pts: [[440, 230]] }),
    shape({ id: 'relm01', kind: 'country', name: 'Vael', pts: ring(400, 400, 150, 24) }),
    shape({ id: 'city01', kind: 'city', name: 'Great Vael', pts: ring(330, 330, 30) }),
    shape({ id: 'dist01', kind: 'district', name: 'Highgate', level: 'city', town: 'city01', pts: ring(330, 330, 10) }),
    shape({ id: 'bord01', kind: 'border', name: '', pts: [[290, 298], [330, 292], [370, 298]] })
  ]);
  const W = A.world(shapes, new Map()), of = (id) => A.holds(W, shapes.find((x) => x.id === id), shapes).map((x) => x.id);
  assert.deepEqual(of('land01'), shapes.map((x) => x.id).filter((id) => id !== 'isle01'), 'the whole island, and nothing off it');
  assert.deepEqual(of('isle01'), ['isle01']);
  // (Thornwick, the road's other end and the river's upper half are outside the country)
  const realm = of('relm01');
  for (const id of ['relm01', 'town02', 'city01', 'dist01']) assert.ok(realm.includes(id), id);
  for (const id of ['land01', 'wood01', 'lake01', 'mnts01', 'cave01', 'isle01']) assert.ok(!realm.includes(id), id);
  assert.deepEqual(of('town01'), ['town01', 'strt01'], 'a town has its street map');
  assert.deepEqual(of('city01').filter((id) => id !== 'bord01'), ['city01', 'dist01']);
  assert.deepEqual(of('wood01'), ['wood01', 'cave01'], 'the cave’s in the forest');
  assert.deepEqual(of('rivr01'), ['rivr01'], 'and a line has nothing in it');
});

test('the same sketch always gives the same map, until another version is asked for', () => {
  const shapes = sample();
  const W1 = A.world(shapes, new Map()), W2 = A.world(sample(), new Map());
  const ink = (W) => JSON.stringify([W.lands.map((g) => g.d), W.forests.map((g) => g.items), W.rivers.map((g) => g.pts), W.mountains.map((g) => g.peaks)]);
  assert.equal(ink(W1), ink(W2));
  const p1 = A.plan(W1.towns[0], W1, new Map()), p2 = A.plan(W2.towns[0], W2, new Map());
  assert.equal(p1.houseD, p2.houseD);
  assert.ok(p1.houseD.length > 1000 && p1.wallD, 'Thornwick is walled and full of houses');
  assert.deepEqual(p1.labels.map((l) => l.text), ['Thornwick', 'River Wend', 'to Saltmere']);
  assert.ok(p1.ustreetD.startsWith('M'), 'the street drawn on it is in its plan');

  const again = sample();
  again[0].ver = 1;
  assert.notEqual(A.world(again, new Map()).lands[0].d, W1.lands[0].d, 'another version of the land has another shore');
  const denser = sample();
  denser[1].amount = 1;
  assert.ok(A.world(denser, new Map()).forests[0].items.length > W1.forests[0].items.length, 'a denser forest has more trees');
  assert.ok(W1.forests[0].items.every((it) => A.lib.inPoly(it, W1.lands[0].poly)), 'trees grow on land only');
  const smaller = sample();
  smaller[5].pts = ring(520, 320, 6);
  assert.equal(A.plan(A.world(smaller, new Map()).towns[0], A.world(smaller, new Map()), new Map()).wallD, '', 'a small town has no wall');
});

test('a cache gives the same answers without inking again', () => {
  const cache = new Map(), shapes = sample();
  const W1 = A.world(shapes, cache);
  const before = cache.get('wood01');
  const W2 = A.world(shapes.map((s) => (s.id === 'town02' ? { ...s, name: 'Saltmere Haven' } : s)), cache);
  assert.equal(cache.get('wood01'), before, 'renaming a town doesn’t redraw the forest');
  assert.equal(W2.lands[0].d, W1.lands[0].d);
  A.world(shapes.map((s) => (s.id === 'wood01' ? { ...s, amount: 0.9 } : s)), cache);
  assert.notEqual(cache.get('wood01'), before, 'moving its slider does');
  assert.ok(A.glyphs(W1, 1).trees.length > 0 && A.peaksOf(W1).length > 0);
});

test('a finished sketch is offered the kinds that fit, with a suggestion', () => {
  const W = A.world(sample(), new Map());
  const s1 = A.suggest({ pts: ring(560, 380, 6), closed: true, level: 'world' }, W);
  assert.deepEqual([s1.list, s1.sug], [['land', 'terrain', 'forest', 'marsh', 'lake', 'town', 'city', 'landmark', 'region', 'country'], 'town']);
  assert.equal(A.suggest({ pts: ring(560, 380, 40), closed: true, level: 'world' }, W).sug, 'forest');
  assert.equal(A.suggest({ pts: ring(950, 700, 40), closed: true, level: 'world' }, W).sug, 'land');
  assert.equal(A.suggest({ pts: ring(560, 380, 40), closed: true, level: 'world' }, A.world([], new Map())).why, 'since there is no land yet');
  assert.equal(A.suggest({ pts: [[500, 300], [900, 700]], closed: false, level: 'world' }, W).sug, 'river');
  assert.equal(A.suggest({ pts: [[500, 300], [450, 260]], closed: false, level: 'world' }, W).sug, 'road');
  assert.equal(A.suggest({ pts: ring(520, 320, 1), closed: true, level: 'city' }, W).sug, 'building');
  assert.deepEqual(A.suggest({ pts: [[515, 318], [522, 324]], closed: false, level: 'city' }, W).list, ['street', 'wall', 'canal', 'sewer', 'tunnel']);
  for (const level of ['world', 'city']) for (const k of [...A.CHOICES[level].area, ...A.CHOICES[level].line]) {
    assert.ok(A.KINDS[k] && [level, 'any'].includes(A.KINDS[k].level), k + ' goes on a ' + level + ' map');
  }
});

/* ---------- Fitting what's drawn to the ground ---------- */

const L = A.lib;
const island = shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 300, 200, 24) });
const tarn = shape({ id: 'lake01', kind: 'lake', name: 'Cold Tarn', pts: ring(500, 300, 24) });
const river = (id, pts, o) => shape({ id, kind: 'river', name: 'River ' + id, pts, ...o });
// How far a point is from the nearest shore: above 0 on land, below it in the sea or a lake.
const dry = (W, p) => {
  const land = W.lands.some((g) => L.inPoly(p, g.poly)), lake = W.lakes.some((g) => L.inPoly(p, g.poly));
  return Math.min(...W.lands.concat(W.lakes).map((g) => L.lineDist(p, g.poly, true))) * (land && !lake ? 1 : -1);
};
const ends = (g) => [g.pts[0], g.pts[g.pts.length - 1]];

test('a river ends at the water: cut off at the shore, or carried on to it', () => {
  const run = (...shapes) => { const W = A.world([island, ...shapes], new Map()); return [W.rivers, W]; };
  // Drawn on out to sea, it stops at the shore, a hair past it so that its mouth is open.
  let [[out], W] = run(river('over', [[500, 300], [540, 400], [560, 600]]));
  assert.ok(out.pts.every((p) => dry(W, p) > -1.6), 'none of it is out at sea');
  assert.ok(Math.abs(dry(W, ends(out)[1])) < 1.6 && dry(W, ends(out)[1]) < 0, 'its mouth is on the shore');
  assert.ok(L.dist(ends(out)[0], [500, 300]) < 1, 'its source is where it was drawn');
  // Stopping just short of the shore, it goes on to it; well short of it, it stays as drawn.
  const south = Math.max(...W.lands[0].poly.filter((p) => Math.abs(p[0] - 500) < 4).map((p) => p[1]));
  [[out], W] = run(river('short', [[500, 320], [505, 400], [500, south - 5]]));
  assert.ok(dry(W, ends(out)[1]) < 0 && dry(W, ends(out)[1]) > -4, 'the gap is closed: ' + dry(W, ends(out)[1]));
  [[out], W] = run(river('inland', [[500, 320], [505, 380], [500, 430]]));
  assert.ok(L.dist(ends(out)[1], [500, 430]) < 1, 'a river that ends inland still does');
  // Drawn from its mouth up, it still runs down to the sea (it widens as it goes).
  [[out], W] = run(river('upward', [[560, 600], [540, 400], [500, 300]]));
  assert.ok(dry(W, ends(out)[1]) < 0 && dry(W, ends(out)[0]) > 50, 'it runs from its source to its mouth');
  // One that ends by another joins it.
  [out, W] = run(river('main', [[400, 200], [460, 380], [520, 640]]), river('trib', [[600, 330], [540, 360], [462, 372]]));
  const [main, trib] = ['main', 'trib'].map((id) => out.find((g) => g.sh.id === id));
  assert.ok(L.nearest(ends(trib)[1], main.pts).d < 0.01, 'the small river ends in the big one');
  // With no land under it, or no land at all, it's left as it was drawn.
  [[out]] = run(river('atsea', [[800, 100], [850, 200], [800, 300]]));
  assert.ok(L.dist(ends(out)[0], [800, 100]) < 1 && L.dist(ends(out)[1], [800, 300]) < 1);
  assert.equal(A.world([river('alone', [[400, 300], [500, 300], [600, 320]])], new Map()).rivers.length, 1);
});

test('a river through a lake is a stretch down to it and another away from it', () => {
  const through = river('thru', [[380, 290], [440, 300], [560, 300], [620, 310], [760, 300]]), shapes = [island, tarn, through], drawn = JSON.stringify(shapes);
  const W = A.world(shapes, new Map());
  assert.deepEqual(W.rivers.map((g) => g.sh.id), ['thru', 'thru']);
  const [down, away] = W.rivers;
  assert.ok(down.from === 0 && down.to < away.from && away.to < 1, 'in order, and nothing out at sea');
  assert.ok(down.pts.concat(away.pts).every((p) => dry(W, p) > -1.6), 'neither is in the lake');
  // (how wide it is halfway along each stretch, clear of where it opens into the water)
  const wide = (g) => g.half[g.half.length >> 1];
  assert.ok(wide(down) < wide(away), 'it’s wider below the lake than above it');
  assert.ok(down.half[0] < down.w * 0.25 && down.half.concat(away.half).every((v) => v > 0), 'and starts as a trickle');
  assert.equal(JSON.stringify(shapes), drawn, 'the sketches themselves are as they were');
});

test('forests and marshes keep to the land, and out of each other', () => {
  const wood = (id, pts, o) => shape({ id, kind: 'forest', name: id, pts, ...o }), bog = (id, pts) => shape({ id, kind: 'marsh', name: id, pts });
  let W = A.world([island, tarn, wood('shore', ring(500, 480, 60)), wood('inland', ring(420, 220, 30)), wood('tarnside', ring(500, 300, 50))], new Map());
  const [shore, inland, tarnside] = W.forests;
  assert.ok(shore.rings.flat().every((p) => dry(W, p) > -0.1), 'it doesn’t run out to sea');
  assert.ok(shore.rings.flat().filter((p) => dry(W, p) < 0.1).length > 20, 'but comes right down to the shore');
  assert.ok(shore.items.length > 3 && shore.items.every((it) => A.covers(shore, it)), 'its trees are in it');
  assert.ok(!A.covers(shore, [500, 530]) && A.covers(shore, [500, 455]));
  const free = A.world([wood('inland', ring(420, 220, 30))], new Map()).forests[0];
  assert.deepEqual(inland.poly, free.poly, 'one that’s clear of the water is just as it was drawn');
  assert.ok(!A.covers(tarnside, [500, 300]) && A.covers(tarnside, [500, 262]) && tarnside.rings.length === 2, 'a lake is a hole in it');
  // A marsh in a forest is cut out of it; a wood in a marsh, out of that.
  W = A.world([island, wood('wood', ring(450, 300, 80)), bog('bog', ring(450, 300, 30)), bog('fen', ring(600, 300, 50)), wood('holt', ring(600, 300, 18))], new Map());
  const [woods, holt] = W.forests, [bogs, fen] = W.marshes;
  assert.ok(A.covers(bogs, [450, 300]) && !A.covers(woods, [450, 300]) && A.covers(woods, [450, 240]));
  assert.ok(A.covers(holt, [600, 300]) && !A.covers(fen, [600, 300]) && A.covers(fen, [600, 265]));
  assert.ok(woods.items.every((it) => !A.covers(bogs, it)), 'no trees in the marsh');
  // Where forests overlap, trees don't grow through each other.
  W = A.world([island, wood('east', ring(470, 300, 60)), wood('west', ring(530, 300, 60), { ver: 3 })], new Map());
  const [a, b] = W.forests.map((g) => g.items);
  assert.ok(a.length > 5 && b.length > 5 && a.every((p) => b.every((q) => Math.abs(p[0] - q[0]) > 9 || Math.abs(p[1] - q[1]) > 7)));
  // With no land yet, they're left as they were drawn.
  assert.equal(A.world([wood('lone', ring(500, 300, 60)), bog('sunk', ring(700, 300, 20))], new Map()).marshes[0].rings.length, 1);
});

test('regions keep to the land or the sea, and share a border where they overlapped', () => {
  const realm = (id, pts) => shape({ id, kind: 'region', name: id, pts });
  const shapes = [island, realm('west', ring(430, 300, 130)), realm('east', ring(590, 300, 130)), realm('duchy', ring(400, 280, 30)), realm('gulf', ring(790, 300, 120))];
  const W = A.world(shapes, new Map()), [west, east, duchy, gulf] = W.regions;
  assert.deepEqual(W.regions.map((g) => g.side), ['land', 'land', 'land', 'sea']);
  let both = 0, neither = 0, all = 0, agree = 0;
  for (let x = 300; x < 700; x += 7) {
    for (let y = 170; y < 430; y += 7) {
      const p = [x, y], drawn = [shapes[1], shapes[2]].map((sh) => L.inPoly(p, sh.pts)), now = [west, east].map((g) => A.covers(g, p));
      if (dry(W, p) < 6 || !drawn.includes(true)) continue;
      all++;
      if (now[0] && now[1]) both++;
      if (!now[0] && !now[1]) neither++;
      if (drawn[0] && drawn[1] && A.placeAt(shapes.filter((sh) => sh.id !== 'duchy'), p).id === (now[0] ? 'west' : 'east')) agree++; else if (!(drawn[0] && drawn[1])) agree++;
    }
  }
  assert.ok(all > 900 && both / all < 0.01 && neither / all < 0.03, both + ' of ' + all + ' places in both, ' + neither + ' in neither');
  assert.ok(agree / all > 0.98, 'and a place is said to be on the side of the border it’s drawn on');
  assert.ok(A.covers(west, [480, 300]) && !A.covers(west, [540, 300]) && A.covers(east, [540, 300]), 'the border runs down the middle');
  assert.ok(west.rings.concat(east.rings).flat().every((p) => dry(W, p) > -0.1), 'neither runs out to sea');
  assert.ok(gulf.rings.flat().every((p) => dry(W, p) < 0.1), 'and the gulf not onto the land');
  assert.ok(A.covers(west, [400, 280]) && A.covers(duchy, [400, 280]), 'a region inside another is left in it');
  assert.equal(A.placeAt(shapes, [400, 280]).id, 'duchy');
  // Islands and the sea between them are a region too: nothing's cut from that.
  const isles = [shape({ id: 'isl1', kind: 'land', name: 'One', pts: ring(300, 300, 40) }), shape({ id: 'isl2', kind: 'land', name: 'Two', pts: ring(420, 300, 40) }), realm('isles', ring(360, 300, 110))];
  const [group] = A.world(isles, new Map()).regions;
  assert.equal(group.side, '');
  assert.ok(A.covers(group, [360, 250]) && A.covers(group, [300, 300]));
});

// The lines of a path that's only moves and lines, as [[x, y], ...].
const linesOf = (d) => d.split('M').filter(Boolean).map((s) => s.replace('Z', '').split('L').map((q) => q.trim().split(/[ ,]+/).map(Number)));

test('a road runs into the towns it comes to, and on to a road it ends at', () => {
  const town = (id, x, y, r) => shape({ id, kind: 'town', name: id, pts: ring(x, y, r) });
  const road = (id, pts) => shape({ id, kind: 'road', name: '', pts });
  const shapes = [
    shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 300, 330, 32) }),
    town('hub', 400, 300, 10), town('mid', 520, 297, 8), town('far', 640, 300, 6), town('by', 520, 420, 9),
    road('main', [[404, 303], [460, 300], [520, 300], [580, 302], [631.5, 301]]), // off Hub's middle, by Mid's, and short of Far
    road('over', [[400, 180], [402, 240], [400, 303.5]]),                         // a little past Hub's middle
    road('lane', [[420, 427.5], [520, 427], [610, 428]]),                         // by the side of By, not into it
    road('fork', [[460, 200], [462, 250], [461, 296.8]]),                         // a little short of the main road
    road('cross', [[580, 200], [578, 250], [580, 304.5]]),                        // a little past it
    road('away', [[300, 380], [340, 400], [380, 390]])                            // and nowhere near anything
  ];
  const before = JSON.stringify(shapes), W = A.world(shapes, new Map()), c = (id) => W.towns.find((t) => t.id === id).c;
  const of = (id) => W.roads.find((r) => r.sh.id === id), ends = (id) => [of(id).pts[0], of(id).pts[of(id).pts.length - 1]];
  assert.deepEqual(ends('main'), [c('hub'), c('far')], 'its ends go on to the middles of their towns');
  assert.deepEqual(of('main').stops.map((s) => s.id), ['hub', 'mid', 'far'], 'through the town it passes the middle of');
  for (const s of of('main').stops) assert.deepEqual(of('main').pts[s.i], c(s.id));
  assert.deepEqual(ends('over')[1], c('hub'), 'one that ran past the middle is cut back to it');
  assert.ok(of('over').pts.every((p) => p[1] <= c('hub')[1] + 0.01));
  assert.deepEqual(of('lane').stops, [], 'one that only goes by a town isn’t bent to it');
  assert.ok(Math.abs(L.lineDist(c('by'), of('lane').pts) - 7) < 1);
  for (const id of ['fork', 'cross']) assert.ok(L.lineDist(ends(id)[1], of('main').pts) < 1e-6, id + ' ends on the main road');
  assert.ok(L.dist(ends('away')[0], [300, 380]) < 0.5 && L.dist(ends('away')[1], [380, 390]) < 0.5, 'and one by itself is left where it was drawn');
  assert.equal(JSON.stringify(shapes), before, 'the sketches stay as they were drawn');
  // The lane by the side of By gets a street up to its market, though none was drawn.
  const by = A.plan(W.towns.find((t) => t.id === 'by'), W, new Map()), street = linesOf(by.ustreetD);
  assert.equal(street.length, 1);
  assert.ok([street[0][0], street[0][street[0].length - 1]].some((p) => L.dist(p, c('by')) < 0.02) && street[0].some((p) => L.lineDist(p, of('lane').pts) < 0.02));
  // Drawn as a curve, a line still goes through every one of its points, no further apart than it's told.
  const pts = [[0, 0], [10, 2], [12, 9], [30, 9], [31, 40]], curve = L.curve(pts, () => 0.5);
  assert.ok(pts.every((p) => curve.includes(p)) && curve.every((p, i) => !i || L.dist(p, curve[i - 1]) < 0.8));
});

test('roads and streets run into each other on a street map, through gates in your walls', () => {
  const on = (o) => shape(Object.assign({ level: 'city', town: 'hub' }, o));
  const shapes = [
    shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 300, 330, 32) }),
    shape({ id: 'hub', kind: 'town', name: 'Hub', pts: ring(400, 300, 10) }), shape({ id: 'far', kind: 'town', name: 'Farrow', pts: ring(600, 300, 6) }),
    shape({ id: 'road01', kind: 'road', name: '', pts: [[404, 302], [500, 301], [597, 300]] }),
    shape({ id: 'rivr01', kind: 'river', name: 'Wend', pts: [[396, 120], [394, 300], [398, 520]] }),
    on({ id: 'wall01', kind: 'wall', name: '', closed: false, pts: [[414, 290], [415, 300], [414, 311]] }),
    on({ id: 'strt01', kind: 'street', name: '', pts: [[405, 306], [406, 303], [406, 302]] }),
    on({ id: 'dist01', kind: 'district', name: 'Tanners', pts: ring(400, 294, 2) })
  ];
  const W = A.world(shapes, new Map()), hub = W.towns.find((t) => t.id === 'hub'), P = A.plan(hub, W, new Map()), road = W.roads[0].pts;
  const wall = linesOf(P.wallD), yours = shapes[5].pts;
  assert.ok(wall.flat().every((p) => L.lineDist(p, road) > 0.6), 'no wall across the road');
  for (const side of [-1, 1]) assert.ok(wall.flat().some((p) => L.lineDist(p, yours) < 0.1 && (p[1] - 301) * side > 1), 'your wall stands on both sides of its gate');
  const street = linesOf(P.ustreetD)[0];
  assert.ok([street[0], street[street.length - 1]].some((p) => L.lineDist(p, road) < 0.02), 'your street, drawn a little short of the road, meets it');
  // The words know what they name (a click on them picks it), and the way to Farrow is lettered clear of the walls.
  const word = (type) => P.labels.find((l) => l.type === type);
  assert.deepEqual(['title', 'district', 'water', 'road'].map((t) => word(t).id), ['hub', 'dist01', 'rivr01', 'road01']);
  assert.equal(word('mark'), undefined, 'and what stands in the middle isn’t lettered until you name it');
  const { text, at, spots } = word('road');
  assert.equal(text, 'to Farrow');
  assert.ok(spots.length > 2 && spots[0].at === at && spots.every((s, i) => !i || s.cost >= spots[i - 1].cost), 'with other places for them, the best first');
  assert.ok(wall.every((pc) => L.lineDist(at, pc) > 0.6));
});

test('a line you draw wanders like a real river, road or border, and keeps to where you drew it', () => {
  const straight = [[320, 300], [400, 300], [500, 300], [600, 300], [680, 300]], land = shape({ id: 'land01', kind: 'land', name: '', pts: ring(500, 300, 300, 32) });
  const line = (kind, more) => { const sh = shape(Object.assign({ id: kind + '01', kind, name: '', pts: straight }, more)), W = A.world([land, sh], new Map()); return W[kind === 'river' ? 'rivers' : kind + 's'][0].pts; };
  const off = (pts) => Math.max(...pts.map((p) => Math.abs(p[1] - 300))), turns = (pts) => { const q = L.resample(pts, 1, false); let n = 0; for (let i = 2; i < q.length; i++) if ((q[i][1] - q[i - 1][1]) * (q[i - 1][1] - q[i - 2][1]) < 0) n++; return n; };
  for (const [kind, most] of [['river', 14], ['road', 7], ['border', 11]]) {
    const pts = line(kind);
    assert.ok(L.dist(pts[0], straight[0]) < 1 && L.dist(pts[pts.length - 1], straight[4]) < 1, kind + ': its ends are where they were drawn');
    assert.ok(off(pts) > 1 && off(pts) < most, kind + ' bends, but not far: ' + off(pts));
    assert.ok(turns(pts) > 6, kind + ' has many bends: ' + turns(pts));
    assert.deepEqual(line(kind), pts, 'the same one every time');
    assert.notDeepEqual(line(kind, { ver: 1 }), pts, 'until you ask for another version');
    assert.ok(off(line(kind, { amount: 1 })) > off(pts) && off(line(kind, { amount: 0 })) < 0.01, 'the slider goes from as drawn to wild');
  }
  assert.ok(turns(line('border')) > turns(line('road')), 'a border is more ragged than a road');
  // A river is a trickle at its source, and wider all the way down.
  const W = A.world([land, shape({ id: 'rivr02', kind: 'river', name: '', pts: [[500, 200], [500, 330], [500, 640]] })], new Map()), { half, poly } = W.rivers[0], n = half.length;
  assert.ok(half[0] < half[n >> 1] * 0.5 && half[n >> 2] < half[n >> 1] && half[n >> 1] < half[n - 1], [half[0], half[n >> 1], half[n - 1]].join());
  assert.ok(Math.abs(L.area(poly)) > 100, 'its water is an area, with two banks');
  // Where regions share a border it's ragged, and still the same line for both.
  const realms = [shape({ id: 'west01', kind: 'region', name: 'West', pts: [[350, 200], [510, 200], [510, 400], [350, 400]] }), shape({ id: 'east01', kind: 'region', name: 'East', pts: [[490, 200], [650, 200], [650, 400], [490, 400]] })];
  const [west, east] = A.world([land, ...realms], new Map()).regions, edge = (g) => g.poly.filter((p) => Math.abs(p[0] - 500) < 12 && Math.abs(p[1] - 300) < 60); // (clear of its ends, where they part)
  assert.ok(Math.max(...edge(west).map((p) => p[0])) - Math.min(...edge(west).map((p) => p[0])) > 1.5, 'it isn’t straight');
  assert.ok(edge(west).length > 60 && edge(west).every((p) => L.lineDist(p, east.poly, true) < 1.2), 'and there’s no gap to see along it');
});

test('two roads that come to a town side by side run into it as one', () => {
  const W = A.world([
    shape({ id: 'land01', kind: 'land', name: '', pts: ring(500, 300, 330, 32) }), shape({ id: 'hub', kind: 'town', name: 'Hub', pts: ring(500, 300, 8) }),
    shape({ id: 'long', kind: 'road', name: '', amount: 0, pts: [[300, 300], [400, 300], [500, 300]] }), shape({ id: 'side', kind: 'road', name: '', amount: 0, pts: [[380, 200], [440, 290], [470, 301], [500, 301]] })
  ], new Map());
  const [long, side] = ['long', 'side'].map((id) => W.roads.find((r) => r.sh.id === id));
  assert.deepEqual([long.stops, side.stops].map((s2) => s2.map((x) => x.id)), [['hub'], ['hub']], 'each still goes to the town');
  const last = side.pts.filter((p) => L.dist(p, [500, 300]) < 12);
  assert.ok(last.length > 3 && last.every((p) => L.lineDist(p, long.pts) < 0.05), 'its last stretch is the other road’s');
  assert.ok(side.parts.every((pc) => pc.every((p) => L.dist(p, [500, 300]) > 6)), 'which is drawn only once');
});

test('a mountain stays when a town is put on it, and keeps off the water', () => {
  const land = shape({ id: 'land01', kind: 'land', name: '', pts: ring(500, 300, 300, 32) }), range = shape({ id: 'mnts01', kind: 'mountains', name: 'The Spinefells', pts: [[380, 260], [460, 250], [540, 262], [620, 255]] });
  const at = [500, 254], town = shape({ id: 'town01', kind: 'town', name: 'Aldermere', pts: ring(at[0], at[1], 3) }), city = shape({ id: 'town01', kind: 'city', name: 'Aldermere', market: at, pts: ring(at[0], at[1], 14) });
  const under = (W) => W.mountains[0].peaks.filter((pk) => pk.on);
  const bare = A.world([land, range], new Map()).mountains[0].peaks;
  for (const [what, sh] of [['a town', town], ['a city', city]]) {
    const W = A.world([land, range, sh], new Map()), [pk] = under(W);
    assert.ok(pk, what + ' has its mountain under it');
    assert.deepEqual(pk.on, W.towns[0].c);
    assert.ok(Math.abs(at[0] - pk.at[0]) < pk.half && at[1] < pk.at[1] && at[1] > pk.at[1] - pk.h, 'and is on its side');
    assert.ok(W.mountains[0].peaks.length >= bare.length - 1, 'the rest of the range is there: ' + W.mountains[0].peaks.length + ' of ' + bare.length);
    // However small it's drawn as you zoom in, the town stays on it.
    const [x, y] = W.towns[0].c;
    for (const f of [1, 0.6, 0.3]) { const q = A.footOf(pk, f); assert.ok(Math.abs((x - q[0]) / f - (x - pk.at[0])) < 1e-9 && Math.abs((q[1] - y) / f - (pk.at[1] - y)) < 1e-9); }
    // On the street map its slopes are strokes, which run on under the houses but not the roads or water.
    const strokes = linesOf(A.slopes(W, pk, new WeakMap()));
    assert.ok(strokes.length > 60 && strokes.some((q) => L.dist(q[0], at) < 6), 'its slopes are drawn round the market');
  }
  // Mountains over a lake or a river move off it, and trees keep off mountains, water and roads.
  const tarn = shape({ id: 'lake01', kind: 'lake', name: '', pts: ring(460, 240, 22) }), wood = shape({ id: 'wood01', kind: 'forest', name: '', amount: 1, pts: ring(500, 270, 130) }), road = shape({ id: 'road01', kind: 'road', name: '', pts: [[400, 330], [500, 320], [600, 335]] });
  const W = A.world([land, range, tarn, wood, road], new Map()), peaks = W.mountains[0].peaks;
  assert.ok(peaks.length > 2 && peaks.every((pk) => [-0.5, 0, 0.5].every((u) => W.ctx.onLand([pk.at[0] + u * pk.half, pk.at[1] - 1]))), 'none stands in the lake');
  assert.ok(W.forests[0].items.length > 40);
  for (const [x, y] of W.forests[0].items) {
    assert.ok(W.ctx.onLand([x, y]) && W.ctx.onLand([x, y - 12]) && L.lineDist([x, y - 7], W.roads[0].pts) > 4, 'a tree is on dry land, off the road');
    assert.ok(!peaks.some((pk) => y < pk.at[1] && y > pk.at[1] - pk.h && Math.abs(x - pk.at[0]) < pk.half * Math.pow(1 - (pk.at[1] - y) / pk.h, 1.25)), 'and off the mountains');
  }
});

test('a city fills its outline, with its middle on dry land and streets, walls and piers of its own', () => {
  const land = shape({ id: 'land01', kind: 'land', name: '', pts: ring(500, 300, 260, 32) }), east = Math.max(...A.world([land], new Map()).lands[0].poly.filter((p) => Math.abs(p[1] - 300) < 6).map((p) => p[0]));
  const outline = [[-34, -18], [-10, -30], [16, -26], [30, -6], [28, 18], [4, 30], [-20, 26], [-36, 6]];
  const inland = shape({ id: 'city01', kind: 'city', name: 'Great Vael', pts: outline.map(([x, y]) => [440 + x, 300 + y]) }), port = shape({ id: 'city02', kind: 'city', name: 'Saltgate', pts: outline.map(([x, y]) => [east - 8 + x, 300 + y]) });
  const near = shape({ id: 'town01', kind: 'town', name: 'Hythe', pts: ring(462, 290, 3) }), river = shape({ id: 'rivr01', kind: 'river', name: '', pts: [[440, 200], [440, 300], [440, 600]] });
  const shapes = [land, inland, port, near, river], W = A.world(shapes, new Map()), of = (id) => W.towns.find((t) => t.id === id), vael = of('city01'), gate = of('city02');
  assert.ok(Math.abs(Math.PI * vael.r * vael.r / Math.abs(L.area(vael.ring)) - 1) < 0.02, 'its size is that of a round town with as much room');
  assert.ok(L.inPoly(vael.c, vael.ring) && W.rivers[0].pts.every((p, i) => L.dist(p, vael.c) > W.rivers[0].half[i] + 2), 'its middle is in it, clear of the river');
  assert.ok(W.ctx.onLand(gate.c) && gate.rings.flat().every((p) => W.ctx.shore(p) > -3) && gate.ring.some((p) => W.ctx.shore(p) < -8), 'and the one drawn over the shore keeps to the land');
  assert.ok(vael.homes.length > 12 && vael.homes.every((h) => A.offTown(vael, h) < 0), 'houses stand for it on the world map');
  assert.equal(A.offTown(vael, [440, 340]) > 0 && A.offTown(vael, vael.c) < 0, true);
  assert.deepEqual([[440, 285], [462, 290], [440, 338], [440, 420]].map((p) => { const t = A.townOn(W, p); return t && t.id; }), ['city01', 'town01', 'city01', null], 'whose street map a point is on');

  const P = A.plan(vael, W, new Map()), S = A.plan(gate, W, new Map()), houses = linesOf(P.houseD);
  assert.ok(houses.length > 150, houses.length + ' houses');
  // (a few stand along the roads outside its walls)
  assert.ok(houses.filter((h) => A.offTown(vael, h[0]) < 0.5).length > houses.length * 0.85, 'nearly all of them inside its outline');
  assert.ok(houses.every((h) => !W.rivers[0].pts.some((p, i) => L.dist(p, L.centroid(h)) < W.rivers[0].half[i])), 'none in the river');
  assert.ok(houses.every((h) => L.dist(L.centroid(h), [462, 290]) > 2.5), 'nor in the middle of the town inside it');
  assert.ok(P.wallD && P.towerD && P.gardenD && P.plazaD, 'it has walls and towers, squares and gardens');
  assert.equal(P.houseD, A.plan(vael, W, new Map()).houseD, 'the same every time');
  assert.ok(linesOf(S.houseD).every((h) => W.ctx.onLand(L.centroid(h))), 'a port is built on the land');
  const wet = (P2) => linesOf(P2.laneD + P2.ustreetD).filter((l) => l.some((p) => !W.ctx.onLand(p) && W.ctx.shore(p) < -1)).length;
  assert.ok(wet(S) > 2, 'with piers out into the water: ' + wet(S));

  // Picked by a click anywhere in it, but a town inside it comes first; and what's there is in it.
  const at = (p) => A.shapesAt(W, p, { tol: 2, reach: (tw) => tw.r }).map((x) => x.id);
  assert.deepEqual([at([425, 300])[0], at([462, 290]).slice(0, 2).join()], ['city01', 'town01,city01']);
  assert.deepEqual([[425, 300], [462, 290], [440, 420]].map((p) => A.placeAt(shapes, p).id), ['city01', 'town01', 'land01']);
  // A loop drawn round a town is likely to be that town grown.
  const loop = (r) => A.suggest({ level: 'world', closed: true, pts: ring(462, 290, r) }, A.world([land, near], new Map())).sug;
  assert.deepEqual([loop(12), loop(30), loop(80)], ['city', 'city', 'forest']);
});

test('a town grows into a city and back where it was, and to any size', () => {
  const land = shape({ id: 'land01', kind: 'land', name: '', pts: ring(500, 300, 260, 32) }), cache = new Map(), town = shape({ id: 'town01', kind: 'town', name: 'Halden', pts: ring(480, 290, 2) }), by = shape({ id: 'town02', kind: 'town', name: 'Hythe', pts: ring(500, 290, 3) });
  const ink = (sh) => { const W = A.world([land, by, sh], cache); return [W, W.towns.find((t) => t.id === 'town01')]; };
  const near = (a, b, d) => assert.ok(Math.abs(a - b) < d, a + ', not ' + b);
  let [W, tw] = ink(town);
  near(tw.r, 3, 0.01); // (the smallest there is, however small it's drawn)
  const middle = tw.c;
  const city = Object.assign({}, town, A.remade(W, tw, 'city'));
  [W, tw] = ink(city);
  assert.deepEqual([city.kind, tw.c], ['city', city.market]);
  near(L.dist(tw.c, middle), 0, 0.02);
  assert.ok(tw.r > 6 && !L.inPoly([500, 290], tw.ring), 'it’s bigger, and stops short of the town beside it: ' + tw.r);
  // (through the same cache, as the page has it: another size is another plan)
  for (const r of [20, 45, 9]) { const [W2, t2] = ink(Object.assign({}, city, A.remade(W, tw, 'city', r))); near(t2.r, r, 0.6); near(L.dist(t2.c, middle), 0, 0.02); assert.ok(W2.ctxSig !== W.ctxSig); }
  const back = Object.assign({}, city, A.remade(W, tw, 'town'));
  [W, tw] = ink(back);
  assert.deepEqual([back.kind, back.market, tw.ring], ['town', null, undefined]);
  near(L.dist(tw.c, middle), 0, 0.03);
  for (const r of [5, 9, 14, 3]) near(ink(Object.assign({}, back, A.remade(W, tw, 'town', r)))[1].r, r, 0.05);
  near(ink(Object.assign({}, back, A.remade(W, tw, 'town', 500)))[1].r, A.SIZES.town[1], 0.1);
});

test('trees make way for names, and the mountains say how big they’re drawn', () => {
  const W = A.world(sample(), new Map()), trees = (g) => g.trees.map((x) => x.d).join('').split('Z').length - 1;
  const all = trees(A.glyphs(W, 1)), bb = W.forests[0].bb;
  assert.equal(all, W.forests[0].items.length);
  assert.equal(trees(A.glyphs(W, 1, [bb])), 0);
  const some = trees(A.glyphs(W, 1, [[bb[0], 210, bb[2], 225]]));
  assert.ok(some > 0 && some < all, some + ' of ' + all);
  const peaks = A.peaks(W, 1), high = (list) => Math.max(...list.map((b) => b[3] - b[1]));
  assert.equal(peaks.length, W.mountains[0].peaks.length);
  assert.ok(high(A.peaks(W, 4)) < high(peaks), 'they shrink on the map as you zoom in');
});

test('places on the map are found from a point, and shapes come and go with the years', () => {
  const shapes = sample(), pages = new Map([['page01', { title: 'Thornwick-on-Wend' }]]);
  assert.equal(A.placeAt(shapes, [522, 318]).id, 'town01');
  assert.equal(A.placeAt(shapes, [420, 220]).id, 'wood01', 'the smallest area wins');
  assert.equal(A.placeAt(shapes, [300, 300]).id, 'land01');
  assert.equal(A.placeAt(shapes, [5, 5]), null);
  assert.equal(A.nameOf(shapes[5], pages), 'Thornwick');
  assert.equal(A.nameOf({ ...shapes[5], page: 'page01' }, pages), 'Thornwick-on-Wend');
  const t = { kind: 'town', from: 380, until: 409 };
  assert.deepEqual([A.alive(t, 379), A.alive(t, 380), A.alive(t, 409), A.alive(t, 410), A.alive(t, null)], ['no', 'yes', 'yes', 'ruin', 'yes']);
  assert.equal(A.alive({ kind: 'road', until: 400 }, 401), 'no');
});

test('a click finds everything that’s there, the likeliest first, however much covers it', () => {
  const shapes = [
    shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 300, 300, 32) }),
    shape({ id: 'wood01', kind: 'forest', name: 'The Farwoods', pts: ring(500, 300, 250, 32) }), // a forest over nearly all of it
    shape({ id: 'realm', kind: 'region', name: 'The Realm', pts: ring(480, 300, 150, 24) }),
    shape({ id: 'duchy', kind: 'region', name: 'The Duchy', pts: ring(440, 340, 40) }),
    shape({ id: 'bog01', kind: 'marsh', name: 'The Fens', pts: ring(560, 420, 20) }),
    shape({ id: 'rivr01', kind: 'river', name: 'River Wend', pts: [[500, 120], [498, 200], [500, 300]] }),
    shape({ id: 'road01', kind: 'road', name: '', pts: [[380, 262], [440, 260], [560, 262]] }),
    shape({ id: 'town01', kind: 'town', name: 'Thornwick', pts: ring(560, 262, 6) }),
    shape({ id: 'dist01', kind: 'district', name: 'Tanners', level: 'city', town: 'town01', pts: ring(558, 266, 2) }),
    shape({ id: 'strt01', kind: 'street', name: 'Ash Lane', level: 'city', town: 'town01', pts: [[556, 266], [560, 266.4]] }),
    shape({ id: 'wall01', kind: 'wall', name: '', level: 'city', town: 'town01', closed: true, pts: ring(560, 262, 7) })
  ];
  const W = A.world(shapes, new Map()), o = { tol: 4, reach: (tw) => tw.r * 0.8 };
  const at = (p, more) => A.shapesAt(W, p, Object.assign({}, o, more)).map((sh) => sh.id);
  // The region is smaller than the forest over it, so it's what you get; the land comes last.
  assert.deepEqual(at([420, 220]), ['realm', 'wood01', 'land01']);
  assert.deepEqual(at([440, 340]), ['duchy', 'realm', 'wood01', 'land01'], 'and one inside another is smaller still');
  assert.deepEqual(at([560, 420]), ['bog01', 'realm', 'land01'], 'the marsh is cut out of the forest');
  // What's drawn as a line is only found close by, the nearest first, and not while its layer is off.
  assert.deepEqual(at([499, 230]), ['rivr01', 'realm', 'wood01', 'land01']);
  assert.deepEqual(at([499, 259]).slice(0, 2).sort(), ['rivr01', 'road01']);
  assert.equal(at([497, W.roads[0].pts.reduce((b, p) => (Math.abs(p[0] - 497) < Math.abs(b[0] - 497) ? p : b))[1] + 0.3])[0], 'road01');
  assert.deepEqual(at([499, 230], { lines: false }), ['realm', 'wood01', 'land01']);
  assert.equal(at([561, 263])[0], 'town01', 'a town comes before the road into it');
  assert.ok(!at([561, 263], { towns: false }).includes('town01'));
  assert.deepEqual(at([5, -200]), []);
  // On its street map, what's drawn there is first: a street is as wide as it's drawn, and a wall
  // is only its line, not all that's inside it.
  const near = { tol: 0.1, city: true, reach: (tw) => tw.r };
  assert.deepEqual(at([558, 266.4], near).slice(0, 3), ['strt01', 'dist01', 'town01']);
  assert.deepEqual(at([558, 267.2], near).slice(0, 2), ['dist01', 'town01']);
  assert.equal(at([560, 262], near)[0], 'town01');
  assert.equal(at([567, 262], near)[0], 'wall01');
});

test('the server keeps the map: shapes, pins, notes and a scan', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-map-'));
  const srv = await start({ port: 0, library: dir });
  t.after(async () => {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const api = async (method, url, body, type) => {
    const opts = { method, headers: {} };
    if (method !== 'GET') opts.headers['x-wpt'] = '1';
    if (body !== undefined) {
      opts.body = type ? body : JSON.stringify(body);
      opts.headers['content-type'] = type || 'application/json';
    }
    const r = await fetch(srv.url + url, opts);
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  const add = async (list, item) => api('POST', '/api/map/' + list, item);

  let r = await api('GET', '/api/map');
  const home = { id: 'home', name: 'The world', kind: 'planet', parent: null, form: 'globe', look: 'sea', size: 0.5, ver: 0, page: null, created: null, changed: null };
  assert.deepEqual(r.body, { shapes: [], pins: [], notes: [], worlds: [home], constellations: [], scan: null, pages: [], books: [], years: null, change: 0 });

  // Shapes are checked, rounded and named.
  r = await add('shapes', { kind: 'land', level: 'world', pts: ring(500, 300, 260.123456, 24) });
  assert.equal(r.status, 200);
  const land = r.body.item;
  assert.deepEqual([land.name, land.closed, land.amount, land.ver, land.canon, land.page, land.from], ['Unnamed land', true, 0.5, 0, false, null, null]);
  assert.deepEqual(land.pts[0], [760.12, 300]);
  for (const [bad, why] of [
    [{ kind: 'dragon', level: 'world', pts: ring(1, 1, 1) }, /not a kind of shape/],
    [{ kind: 'street', level: 'world', pts: [[1, 1], [2, 2]] }, /goes on a town’s street map/],
    [{ kind: 'forest', level: 'world', pts: [[1, 1], [2, 2]] }, /3 to 5,000 points/],
    [{ kind: 'road', level: 'world', pts: [[1, 1], [9e9, 2]] }, /on the map/],
    [{ kind: 'town', level: 'world', pts: ring(5, 5, 5), from: 410, until: 400 }, /first year must come before/],
    [{ kind: 'town', level: 'world', name: 'x'.repeat(121), pts: ring(5, 5, 5) }, /up to 120/]
  ]) {
    r = await add('shapes', bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.match(r.body.error, why);
  }
  r = await add('shapes', { kind: 'street', level: 'city', town: 'nosuchtown', pts: [[1, 1], [2, 2]] });
  assert.deepEqual([r.status, r.body.error], [404, 'That town isn’t on the map (it may have been erased).']);

  const town = (await add('shapes', { kind: 'town', level: 'world', name: 'Thornwick', pts: ring(520, 320, 11), from: 380, until: 409, closed: false })).body.item;
  assert.equal(town.closed, true, 'a town is always a loop');
  const street = (await add('shapes', { kind: 'street', level: 'city', town: town.id, pts: [[515, 318], [522, 324]], closed: true })).body.item;
  assert.deepEqual([street.name, street.closed, street.town], ['Unnamed street', false, town.id]);
  const wall = (await add('shapes', { kind: 'wall', level: 'city', town: town.id, pts: ring(520, 320, 3), closed: true })).body.item;
  assert.deepEqual([wall.name, wall.closed], ['New wall', true]);

  r = await api('PATCH', '/api/map/shapes/' + land.id, { name: '  The Reaches ', amount: 0.7777, ver: 2, canon: true, from: 100 });
  assert.deepEqual([r.body.item.name, r.body.item.amount, r.body.item.ver, r.body.item.canon, r.body.item.from], ['The Reaches', 0.78, 2, true, 100]);
  r = await api('PATCH', '/api/map/shapes/' + town.id, { from: 410 });
  assert.equal(r.status, 400, 'the first year can’t come after the last');
  r = await api('PATCH', '/api/map/shapes/' + town.id, { page: 'nosuchpage' });
  assert.equal(r.status, 404);
  r = await api('PATCH', '/api/map/shapes/nosuchshape', { name: 'x' });
  assert.equal(r.status, 404);

  // Linking to the wiki, and pins: a wiki page says where it is on the map.
  const book = (await api('POST', '/api/books', { title: 'The Ember Road', number: 1 })).body;
  const place = (await api('POST', '/api/wiki', { title: 'Thornwick', category: 'places' })).body.page;
  let mira = (await api('POST', '/api/wiki', { title: 'Mira Vale', category: 'people' })).body.page;
  mira = (await api('PATCH', '/api/wiki/' + mira.id, { timeline: [{ year: 409, what: 'Survives the fire', book: book.id }, { year: 389, what: 'Born' }, { what: 'Someday' }] })).body.page;
  r = await api('PATCH', '/api/map/shapes/' + town.id, { page: place.id });
  assert.equal(r.body.item.page, place.id);
  const pin = (await add('pins', { page: mira.id, at: [521.111, 321], year: 406 })).body.item;
  assert.deepEqual([pin.at, pin.year], [[521.11, 321], 406]);
  const atSea = (await add('pins', { page: mira.id, at: [5, 5] })).body.item;
  r = await add('pins', { page: 'nosuchpage', at: [1, 1] });
  assert.equal(r.status, 404);
  r = await add('pins', { page: mira.id, at: [1, 1], year: 4.5 });
  assert.equal(r.status, 400);
  r = await api('GET', '/api/wiki/' + mira.id);
  // In year order, a pin with no year (where they start) first.
  assert.deepEqual(r.body.map, { shapes: [], pins: [{ id: atSea.id, year: null, place: '' }, { id: pin.id, year: 406, place: 'Thornwick' }] });
  r = await api('GET', '/api/wiki/' + place.id);
  assert.deepEqual(r.body.map, { shapes: [{ id: town.id, kind: 'town', level: 'world' }], pins: [] });
  r = await api('PATCH', '/api/map/pins/' + pin.id, { year: 410, at: [100, 100] });
  assert.deepEqual([r.body.item.year, r.body.item.at], [410, [100, 100]]);

  r = await api('GET', '/api/map');
  assert.deepEqual(r.body.years, [389, 409]);
  assert.deepEqual(r.body.books, [{ id: book.id, title: 'The Ember Road', number: 1, years: [409, 409] }]);
  assert.deepEqual(r.body.pages.map((p) => [p.title, p.category, p.year]), [['Mira Vale', 'people', 389], ['Thornwick', 'places', null]]);
  assert.deepEqual(r.body.shapes.map((s) => s.name), ['The Reaches', 'Thornwick', 'Unnamed street', 'New wall']);

  // Notes.
  const note = (await add('notes', { at: [700, 560], text: '  is the marsh tidal? ' })).body.item;
  assert.equal(note.text, 'is the marsh tidal?');
  r = await add('notes', { at: [700, 560], text: '   ' });
  assert.equal(r.status, 400);
  r = await api('PATCH', '/api/map/notes/' + note.id, { text: 'decide before ch. 8' });
  assert.equal(r.body.item.text, 'decide before ch. 8');

  // Erasing a town erases its street map; putting it back puts both back, once.
  r = await api('DELETE', '/api/map/shapes/' + town.id);
  assert.deepEqual(r.body.removed.shapes.map((s) => s.id), [town.id, street.id, wall.id]);
  const removed = r.body.removed;
  assert.deepEqual((await api('GET', '/api/map')).body.shapes.map((s) => s.id), [land.id]);
  r = await api('POST', '/api/map/restore', removed);
  assert.deepEqual(r.body.shapes.map((s) => s.id), [town.id, street.id, wall.id]);
  r = await api('POST', '/api/map/restore', removed);
  assert.deepEqual(r.body.shapes, [], 'what’s there already isn’t put back twice');
  const shapes = (await api('GET', '/api/map')).body.shapes;
  assert.deepEqual(shapes.find((s) => s.id === town.id).page, place.id, 'it comes back as it was');
  r = await api('POST', '/api/map/restore', { shapes: [{ ...street, id: 'orphan01', town: 'gonetown' }] });
  assert.deepEqual(r.body.shapes, [], 'a street-map shape without its town stays out');
  r = await api('DELETE', '/api/map/notes/' + note.id);
  assert.deepEqual(r.body.removed.notes.map((n) => n.text), ['decide before ch. 8']);
  r = await api('DELETE', '/api/map/notes/' + note.id);
  assert.equal(r.status, 404);

  // The file: one item to a line, and copies of earlier versions in history/map.
  const file = fs.readFileSync(path.join(dir, 'map', 'map.json'), 'utf8');
  assert.match(file, new RegExp('^\\{\\n {2}"version": ' + MAP_VERSION + ',\\n {2}"shapes": \\[\\n {4}\\{"id":'));
  assert.equal(JSON.parse(file).shapes.length, 4);
  const copies = fs.readdirSync(path.join(dir, 'history', 'map')).filter((n) => n.endsWith(' map.json'));
  assert.equal(copies.length, 1, 'at most one copy a minute');

  // A scan to trace over.
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('a picture')]);
  r = await api('PUT', '/api/map/scan?w=2000&h=1400', png, 'image/png');
  assert.deepEqual([r.body.scan.file, r.body.scan.w, r.body.scan.h, r.body.scan.opacity], ['scan.png', 2000, 1400, 0.6]);
  r = await api('GET', '/api/map/scan');
  assert.deepEqual(r.body, png);
  r = await api('PUT', '/api/map/scan?w=2000', png, 'image/png');
  assert.equal(r.status, 400, 'its size is needed');
  r = await api('PUT', '/api/map/scan?w=20&h=10', Buffer.from('not a picture'), 'image/png');
  assert.equal(r.status, 400);
  r = await api('PATCH', '/api/map/scan', { opacity: 0.333 });
  assert.equal(r.body.scan.opacity, 0.33);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  r = await api('PUT', '/api/map/scan?w=20&h=10', jpg, 'image/jpeg');
  assert.deepEqual([r.body.scan.file, r.body.scan.opacity], ['scan.jpg', 0.33]);
  assert.equal(fs.existsSync(path.join(dir, 'map', 'scan.png')), false);
  r = await api('DELETE', '/api/map/scan');
  assert.equal(r.body.scan, null);
  assert.equal((await api('GET', '/api/map/scan')).status, 404);
  const old = fs.readdirSync(path.join(dir, 'history', 'map')).filter((n) => / scan\./.test(n));
  assert.deepEqual(old.map((n) => n.split(' ').pop()).sort(), ['scan.jpg', 'scan.png'], 'old scans are kept in history');

  // A damaged map.json is reported, and never saved over.
  fs.writeFileSync(path.join(dir, 'map', 'map.json'), '{ not json');
  r = await api('GET', '/api/map');
  assert.equal(r.status, 500);
  assert.match(r.body.error, /map\.json .* could not be read/);
  r = await add('notes', { at: [1, 1], text: 'hello' });
  assert.equal(r.status, 500);
  assert.equal(fs.readFileSync(path.join(dir, 'map', 'map.json'), 'utf8'), '{ not json');
  r = await api('GET', '/api/wiki/' + mira.id);
  assert.deepEqual([r.status, r.body.map], [200, null], 'the wiki still opens');
});

test('the server keeps the ground of a place, and cities with their street maps', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-ground-'));
  let srv = await start({ port: 0, library: dir });
  t.after(async () => {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const api = async (method, url, body) => {
    const r = await fetch(srv.url + url, { method, headers: method === 'GET' ? {} : { 'x-wpt': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const add = async (item) => api('POST', '/api/map/shapes', Object.assign({ level: 'world' }, item)), all = async () => (await api('GET', '/api/map')).body.shapes;

  // Terrain always has a ground; a region, country, land, forest or marsh can have one; nothing else keeps any.
  const sand = (await add({ kind: 'terrain', terrain: 'desert', pts: ring(400, 300, 30) })).body.item, plain = (await add({ kind: 'terrain', pts: ring(500, 300, 30) })).body.item;
  assert.deepEqual([sand.terrain, plain.terrain], ['desert', 'plains']);
  const realm = (await add({ kind: 'region', name: 'Vael', pts: ring(450, 300, 90) })).body.item;
  assert.equal(realm.terrain, null);
  const patch = async (id, fields) => { const r = await api('PATCH', '/api/map/shapes/' + id, fields); return r.status === 200 ? r.body.item.terrain : r.body.error; };
  assert.equal(await patch(realm.id, { terrain: 'snow' }), 'snow');
  assert.equal(await patch(realm.id, { name: 'Vaelmark' }), 'snow', 'and it stays');
  assert.equal(await patch(realm.id, { terrain: null }), null, 'till it’s left to the map again');
  assert.equal(await patch(sand.id, { terrain: null }), 'plains');
  assert.match(await patch(realm.id, { terrain: 'cheese' }), /not a kind of ground/);
  assert.match(await patch(realm.id, { terrain: 'constructor' }), /not a kind of ground/);
  for (const [kind, kept] of [['forest', 'snow'], ['marsh', 'snow'], ['country', 'snow'], ['land', 'snow'], ['lake', null], ['town', null]]) assert.equal((await add({ kind, terrain: 'snow', pts: ring(900, 700, 20) })).body.item.terrain, kept, kind);

  // A city is its outline, and may say where its market is. No other kind does.
  const city = (await add({ kind: 'city', name: 'Great Vael', market: [452.123456, 298], pts: ring(450, 300, 24) })).body.item;
  assert.deepEqual([city.kind, city.closed, city.market, city.terrain], ['city', true, [452.12, 298], null]);
  for (const bad of [{ kind: 'town', market: [450, 300], pts: ring(450, 300, 4) }, { kind: 'city', market: [450], pts: ring(450, 300, 24) }, { kind: 'city', market: 'here', pts: ring(450, 300, 24) }]) {
    const r = await add(bad);
    assert.equal(r.status, 400);
    assert.match(r.body.error, /Only a city says where its market is/);
  }
  const town = (await add({ kind: 'town', name: 'Hythe', pts: ring(600, 300, 5) })).body.item;
  assert.equal(town.market, null);

  // Both have street maps. A town grown into a city keeps its own, and so does the way back.
  const lane = (await add({ kind: 'street', level: 'city', town: town.id, name: 'Ash Lane', pts: [[598, 300], [602, 301]] })).body.item;
  assert.equal((await add({ kind: 'square', level: 'city', town: city.id, pts: ring(450, 300, 2) })).status, 200);
  const W = A.world(await all(), new Map()), tw = W.towns.find((x) => x.id === town.id), grown = A.remade(W, tw, 'city', 20);
  let r = await api('POST', '/api/map/swap', { world: 'home', remove: [town.id], add: [Object.assign(A.fieldsOf(town), grown), A.fieldsOf(lane)] });
  assert.equal(r.status, 200, r.body.error);
  const now = (await all()).filter((x) => x.id === town.id || x.town === town.id);
  assert.deepEqual(now.map((x) => [x.id, x.kind, x.name]), [[town.id, 'city', 'Hythe'], [lane.id, 'street', 'Ash Lane']]);
  assert.deepEqual(now[0].market, grown.market);
  r = await api('POST', '/api/map/swap', { world: 'home', remove: [town.id], add: r.body.removed.shapes });
  assert.deepEqual((await all()).filter((x) => x.id === town.id || x.town === town.id).map((x) => [x.kind, x.market, x.pts.length]), [['town', null, 12], ['street', null, 2]], 'undone, it’s as it was');
  // Erasing a city takes its street map too.
  r = await api('DELETE', '/api/map/shapes/' + city.id);
  assert.deepEqual(r.body.removed.shapes.map((x) => x.kind), ['city', 'square']);
  assert.equal((await api('POST', '/api/map/restore', r.body.removed)).body.shapes.length, 2);

  // Someone standing in a city is there, on their wiki page; and it's all in the file.
  const mira = (await api('POST', '/api/wiki', { title: 'Mira Vale', category: 'people' })).body.page;
  await api('POST', '/api/map/pins', { page: mira.id, at: [462, 310] });
  assert.equal((await api('GET', '/api/wiki/' + mira.id)).body.map.pins[0].place, 'Great Vael');
  await patch(realm.id, { terrain: 'moor' });
  const before = await all();
  await srv.close();
  srv = await start({ port: 0, library: dir });
  assert.deepEqual(await all(), before, 'it’s the same after starting again');
  assert.deepEqual([before.find((x) => x.id === realm.id).terrain, before.find((x) => x.id === city.id).market], ['moor', [452.12, 298]]);
});

test('many things on the map can be made canon at once, and drafts again', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-canon-'));
  let srv = await start({ port: 0, library: dir });
  t.after(async () => {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const api = async (method, url, body) => {
    const r = await fetch(srv.url + url, { method, headers: method === 'GET' ? {} : { 'x-wpt': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const all = async () => (await api('GET', '/api/map')).body.shapes, canonOf = async () => (await all()).map((x) => x.canon);
  const ids = [];
  for (const x of sample().slice(0, 5)) ids.push((await api('POST', '/api/map/shapes', { kind: x.kind, name: x.name, level: 'world', pts: x.pts })).body.item.id);
  assert.deepEqual(await canonOf(), [false, false, false, false, false], 'everything starts as a draft');
  await api('PATCH', '/api/map/shapes/' + ids[1], { canon: true });

  // Only those that weren't canon yet are changed, and told of; what's gone from the map is no matter.
  const before = await all();
  let r = await api('POST', '/api/map/canon', { ids: [ids[0], ids[1], ids[2], ids[2], 'gonenow1'], canon: true });
  assert.equal(r.status, 200, r.body.error);
  assert.deepEqual(r.body.items.map((x) => [x.id, x.canon]), [[ids[0], true], [ids[2], true]]);
  const after = await all();
  assert.deepEqual(after.map((x) => x.canon), [true, true, true, false, false]);
  assert.deepEqual(after.map((x) => x.changed), [r.body.items[0].changed, before[1].changed, r.body.items[1].changed, before[3].changed, before[4].changed]);
  assert.deepEqual(after.map(({ canon, changed, ...x }) => x), before.map(({ canon, changed, ...x }) => x), 'and nothing else about them is');

  // The same the other way, which is how it's undone.
  r = await api('POST', '/api/map/canon', { ids: r.body.items.map((x) => x.id), canon: false });
  assert.deepEqual(r.body.items.map((x) => x.id), [ids[0], ids[2]]);
  assert.deepEqual(await canonOf(), [false, true, false, false, false]);
  assert.deepEqual((await api('POST', '/api/map/canon', { ids: [], canon: true })).body, { items: [] });

  for (const bad of [null, {}, { ids }, { ids: 'all', canon: true }, { ids, canon: 'yes' }, { ids: [7], canon: true }, { ids: ['../x'], canon: true }]) assert.equal((await api('POST', '/api/map/canon', bad)).status, 400, JSON.stringify(bad));
  await api('POST', '/api/map/canon', { ids, canon: true });
  await srv.close();
  srv = await start({ port: 0, library: dir });
  assert.deepEqual(await canonOf(), [true, true, true, true, true], 'and it’s in the file');
});

test('the map has worlds of its own: planets and moons, each with a map and a sky', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-worlds-'));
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
  const add = async (list, item) => api('POST', '/api/map/' + list, item);
  const bad = async (r, status, why) => {
    assert.equal(r.status, status, JSON.stringify(r.body));
    if (why) assert.match(r.body.error, why);
  };

  let r = await api('GET', '/api/map');
  assert.deepEqual(r.body.worlds.map((w) => [w.id, w.name, w.kind, w.form, w.look]), [['home', 'The world', 'planet', 'globe', 'sea']]);

  // Moons go round planets; a world is drawn as a globe, a flat earth or floating islands.
  await bad(await add('worlds', { kind: 'moon' }), 400, /needs the planet it goes round/);
  await bad(await add('worlds', { kind: 'moon', parent: 'nosuchworld' }), 404);
  const moon = (await add('worlds', { kind: 'moon', parent: 'home', name: ' Lune ' })).body.item;
  assert.deepEqual([moon.name, moon.kind, moon.parent, moon.form, moon.look, moon.size], ['Lune', 'moon', 'home', 'globe', 'rock', 0.5]);
  await bad(await add('worlds', { kind: 'moon', parent: moon.id }), 400, /not another moon/);
  const red = (await add('worlds', { kind: 'planet', form: 'islands', look: 'ember' })).body.item;
  assert.deepEqual([red.name, red.parent, red.form, red.look], ['New planet', null, 'islands', 'ember']);
  await bad(await add('worlds', { kind: 'planet', form: 'cube' }), 400, /globe, a flat earth or floating islands/);
  await bad(await add('worlds', { kind: 'planet', parent: 'home' }), 400);
  await bad(await add('worlds', { kind: 'star' }), 400);
  r = await api('PATCH', '/api/map/worlds/home', { form: 'flat', name: 'Erde', size: 0.333 });
  assert.deepEqual([r.body.item.form, r.body.item.name, r.body.item.size], ['flat', 'Erde', 0.33]);
  r = await api('PATCH', '/api/map/worlds/home', { name: '  ' });
  assert.equal(r.body.item.name, 'New planet', 'a world always has a name');
  await bad(await api('PATCH', '/api/map/worlds/' + red.id, { parent: 'home' }), 400, /Only a moon/);
  await bad(await api('PATCH', '/api/map/worlds/' + moon.id, { parent: moon.id }), 400);
  r = await api('PATCH', '/api/map/worlds/' + moon.id, { parent: red.id });
  assert.equal(r.body.item.parent, red.id);

  // Shapes, pins and notes each go on one world (the home world unless another is said).
  const town = (await add('shapes', { world: moon.id, kind: 'town', level: 'world', name: 'Crater Hold', pts: ring(500, 300, 8) })).body.item;
  const homeTown = (await add('shapes', { kind: 'town', level: 'world', name: 'Thornwick', pts: ring(500, 300, 8) })).body.item;
  assert.deepEqual([town.world, homeTown.world], [moon.id, 'home']);
  await bad(await add('shapes', { world: 'nosuchworld', kind: 'land', level: 'world', pts: ring(1, 1, 1) }), 404);
  await bad(await add('shapes', { kind: 'street', level: 'city', town: town.id, pts: [[1, 1], [2, 2]] }), 404, /town isn’t on the map/);
  const street = (await add('shapes', { world: moon.id, kind: 'street', level: 'city', town: town.id, pts: [[499, 300], [503, 302]] })).body.item;
  const mira = (await api('POST', '/api/wiki', { title: 'Mira Vale', category: 'people' })).body.page;
  const pin = (await add('pins', { world: moon.id, page: mira.id, at: [500, 300], year: 410 })).body.item;
  assert.deepEqual([pin.world, pin.route], [moon.id, 'road']);
  r = await api('PATCH', '/api/map/pins/' + pin.id, { route: 'straight' });
  assert.equal(r.body.item.route, 'straight');
  await bad(await api('PATCH', '/api/map/pins/' + pin.id, { route: 'flying' }), 400, /by road, by water or straight across/);
  r = await api('GET', '/api/wiki/' + mira.id);
  assert.deepEqual(r.body.map.pins, [{ id: pin.id, year: 410, place: 'Crater Hold, on Lune' }], 'the place is found on the pin’s own world');
  const note = (await add('notes', { world: moon.id, at: [10, 10], text: 'the dark side' })).body.item;
  assert.equal(note.world, moon.id);
  r = await api('GET', '/api/map');
  assert.deepEqual(r.body.pages.map((p) => [p.title, p.portrait]), [['Mira Vale', null]], 'pages come with their portraits, for the pawns');

  // Constellations: stars on the sky, and lines between them.
  const cn = (await add('constellations', { world: moon.id, name: 'The Ladle', pts: [[10, 20], [370.555, -5], [30, 40]], links: [[0, 1], [1, 2]] })).body.item;
  assert.deepEqual([cn.world, cn.pts, cn.links], [moon.id, [[10, 20], [10.56, -5], [30, 40]], [[0, 1], [1, 2]]]);
  await bad(await add('constellations', { pts: [[10, 20], [11, 21]], links: [[0, 2]] }), 400, /join two of its stars/);
  await bad(await add('constellations', { pts: [[10, 95]], links: [] }), 400, /1 to 200/);
  await bad(await add('constellations', { pts: [[10, 20]], links: [[0, 0]] }), 400);
  const unnamed = (await add('constellations', { pts: [[1, 2], [3, 4]], links: [[0, 1]] })).body.item;
  assert.deepEqual([unnamed.world, unnamed.name], ['home', 'Unnamed stars']);
  await bad(await api('PATCH', '/api/map/constellations/' + cn.id, { pts: [[1, 1]] }), 400, /join two of its stars/);
  r = await api('PATCH', '/api/map/constellations/' + cn.id, { name: 'The Dipper', pts: [[1, 1], [2, 2]], links: [[0, 1]] });
  assert.deepEqual([r.body.item.name, r.body.item.links], ['The Dipper', [[0, 1]]]);

  // Erasing a world erases its map, its sky and its moons, and Undo puts them all back.
  await bad(await api('DELETE', '/api/map/worlds/home'), 400, /home world can’t be erased/);
  r = await api('DELETE', '/api/map/worlds/' + red.id);
  const removed = r.body.removed;
  assert.deepEqual(removed.worlds.map((w) => w.id), [red.id, moon.id]);
  assert.deepEqual(removed.shapes.map((x) => x.id).sort(), [town.id, street.id].sort());
  assert.deepEqual([removed.pins.length, removed.notes.length, removed.constellations.length], [1, 1, 1]);
  r = await api('GET', '/api/map');
  assert.deepEqual([r.body.worlds.map((w) => w.id), r.body.shapes.map((x) => x.id), r.body.pins, r.body.constellations.map((x) => x.id)],
    [['home'], [homeTown.id], [], [unnamed.id]]);
  r = await api('POST', '/api/map/restore', { ...removed, worlds: removed.worlds.slice().reverse() });
  assert.deepEqual(r.body.worlds.map((w) => w.id), [red.id, moon.id], 'a planet goes back before its moons');
  assert.deepEqual([r.body.shapes.length, r.body.pins.length, r.body.notes.length, r.body.constellations.length], [2, 1, 1, 1]);
  r = await api('POST', '/api/map/restore', { worlds: [{ ...moon, id: 'lostmoon1', parent: 'gone1234' }], pins: [{ ...pin, id: 'lostpin01', world: 'gone1234' }] });
  assert.deepEqual([r.body.worlds, r.body.pins], [[], []], 'nothing goes back onto a world that isn’t there');

  // By hand, map.json can lose its worlds: the home world is always there, a moon without its
  // planet becomes a planet, and anything without a world is on the home world.
  const file = path.join(dir, 'map', 'map.json');
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  j.worlds = j.worlds.filter((w) => w.id !== red.id && w.id !== 'home');
  delete j.shapes.find((x) => x.id === homeTown.id).world;
  fs.writeFileSync(file, JSON.stringify(j));
  r = await api('GET', '/api/map');
  assert.deepEqual(r.body.worlds.map((w) => [w.id, w.kind, w.parent]), [['home', 'planet', null], [moon.id, 'planet', null]]);
  assert.equal(r.body.shapes.find((x) => x.id === homeTown.id).world, 'home');
});

test('a town keeps who lives there and what’s happened to it, a building its rooms, and nothing else does', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-folk-')), srv = await start({ port: 0, library: dir });
  t.after(async () => {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const api = async (method, url, body) => {
    const r = await fetch(srv.url + url, { method, headers: method === 'GET' ? {} : { 'x-wpt': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const add = async (o) => api('POST', '/api/map/shapes', Object.assign({ level: 'world', pts: ring(500, 300, 8) }, o)), ok = (r) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.item; };
  const elves = (await api('POST', '/api/wiki', { title: 'Reedfolk', category: 'races', aliases: ['Marsh people'] })).body.page, mira = (await api('POST', '/api/wiki', { title: 'Mira Vale', category: 'people', facts: [{ label: 'Race', value: 'Half [[Reedfolk]]' }] })).body.page;
  const town = ok(await add({ kind: 'city', name: 'Saltmere' })), patch = (id, o) => api('PATCH', '/api/map/shapes/' + id, o);
  const people = { count: 4000, races: [{ page: elves.id, name: 'Reedfolk', part: 60 }, { page: null, name: 'Tallfolk', part: 12.5 }] }, mods = [{ id: 'war', much: 3, from: 410, until: 412 }];
  assert.deepEqual([ok(await patch(town.id, { people })).people, ok(await patch(town.id, { mods })).mods], [people, mods]);
  for (const [bad, why] of [[{ people: { count: -4 } }, /Who lives in a town/], [{ people: { count: null, races: [{ name: '', part: 5 }] } }, /Who lives in a town/], [{ mods: [{ id: 'locusts' }] }, /What’s happened to a town/], [{ mods: [{ id: 'war', much: 9 }] }, /how much \(1 to 3\)/]]) {
    const r = await patch(town.id, bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.match(r.body.error, why);
  }
  // (a village called by the race's other name counts too; and one that's gone from the wiki is still known by its name)
  const village = ok(await add({ kind: 'town', name: 'Reedham', pts: ring(560, 380, 5), people: { count: 200, races: [{ page: null, name: 'marsh people', part: 50 }] } }));
  const race = (await api('GET', '/api/wiki/' + elves.id)).body.map.race;
  assert.deepEqual(race.lives, [{ id: town.id, name: 'Saltmere', part: 60, count: 2400 }, { id: village.id, name: 'Reedham', part: 50, count: 100 }], 'the war isn’t counted: it’s how many in ordinary times');
  assert.deepEqual(race.kin, [{ id: mira.id, title: 'Mira Vale' }]);
  assert.equal((await api('GET', '/api/wiki/' + mira.id)).body.map, null, 'only a race’s page is told');

  // One of the town's own buildings: what it's called, who works there and what its rooms are called.
  const house = ok(await add({ kind: 'building', level: 'city', town: town.id, gen: town.id, mark: 'house', pts: ring(500, 300, 0.5, 4), name: 'Old Marten’s', trade: 'bakery', rooms: { '0:bakery1': 'The front room' } }));
  assert.deepEqual([house.trade, house.rooms, house.gen], ['bakery', { '0:bakery1': 'The front room' }, town.id]);
  assert.equal((await patch(house.id, { trade: 'dragon' })).status, 400);
  assert.deepEqual(ok(await patch(house.id, { trade: null, rooms: null })).rooms, null);
  // (none of it goes on anything else)
  const lane = ok(await add({ kind: 'shipping', closed: false, pts: [[100, 100], [200, 120]], name: 'The Salt Run', people, mods }));
  assert.deepEqual([lane.people, lane.mods], [null, null]);
  const tunnel = ok(await add({ kind: 'tunnel', level: 'city', town: town.id, closed: false, pts: [[499, 300], [503, 302]] }));
  assert.equal(tunnel.level, 'city');

  // Someone can travel by water.
  const pin = ok(await api('POST', '/api/map/pins', { page: mira.id, at: [500, 300], year: 410, route: 'water' }));
  assert.equal(pin.route, 'water');
});
