// Tests for app/public/ground.js: what the ground is, all over a map. Run with: npm test (or
// node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/atlas.js');
const Ground = require('../public/ground.js');
const L = A.lib;

const ring = (cx, cy, r, n = 12) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * 6.283) * r, cy + Math.sin(i / n * 6.283) * r]);
const shape = (o) => Object.assign({ closed: A.closedFor(o.kind) !== false, amount: 0.5, ver: 0, canon: true, level: 'world', town: null, page: null, from: null, until: null, terrain: null }, o);
const land = shape({ id: 'land01', kind: 'land', name: '', pts: ring(500, 310, 260, 32) });
const HOME = { form: 'globe', look: 'sea' };
const groundOf = (shapes, world, cache) => { const W = A.world(shapes, new Map()); return [Ground.ground(W, world || HOME, cache || new Map()), W]; };
// How much of a kind of ground there is in an area, from 0 to 1.
const share = (G, rings, id) => (G.of(rings).find(([x]) => x === id) || [id, 0])[1];

test('a name can say what the ground is', () => {
  const said = { 'The Salt Desert': 'desert', 'The Fields of Roses': 'meadow', 'Old Farm Country': 'farmland', 'The Frozen Plains': 'snow', 'The Plains of Ash': 'ash', 'The Whispering Woods': 'woodland', 'Blackfen Swamp': 'wetland', 'THE MOORS': 'moor' };
  for (const [name, id] of Object.entries(said)) assert.equal(A.groundNamed(name), id, name);
  for (const name of ['', null, 'Elmoria', 'Ashford', 'Sandoval', 'Iceni', 'The Heron Lands', 'Explains']) assert.equal(A.groundNamed(name), null, String(name));
  for (const id of Ground.IDS) assert.ok(A.GROUNDS[id].name && A.GROUNDS[id].words.split('|').every((w) => A.groundNamed('The ' + w)), id);
});

test('land has a climate: cold towards the poles, warm by the equator, and none out at sea', () => {
  const tall = shape({ id: 'land01', kind: 'land', name: '', pts: [[420, -210], [560, -215], [600, 60], [610, 310], [600, 560], [560, 830], [430, 835], [400, 560], [390, 310], [400, 60]] });
  const [G] = groundOf([tall]), band = (y0, y1) => new Set(G.of([[[300, y0], [700, y0], [700, y1], [300, y1]]]).filter(([, m]) => m > 0.05).map(([id]) => id));
  assert.ok([...band(-230, -190)].every((id) => id === 'snow' || id === 'tundra'), 'the far north: ' + [...band(-230, -190)]);
  assert.ok([...band(810, 850)].every((id) => id === 'snow' || id === 'tundra'), 'and the far south');
  assert.ok(![...band(250, 370)].some((id) => id === 'snow' || id === 'tundra'), 'but not the middle: ' + [...band(250, 370)]);
  assert.ok(new Set(G.of([tall.pts]).filter(([, m]) => m > 0.02).map(([id]) => id)).size >= 5, 'it isn’t all one colour');
  assert.deepEqual([G.at([100, 310]), G.at([-5000, 0])], [null, null]);
  assert.ok(Ground.IDS.includes(G.at([500, 310])));
  assert.equal(groundOf([shape({ id: 'town01', kind: 'town', name: '', pts: ring(500, 300, 5) })])[0], null, 'and with no land there’s no ground');
  // Other worlds have climates of their own.
  const most = (look, form) => groundOf([land], { form: form || 'globe', look })[0].of([land.pts])[0][0];
  assert.ok(['snow', 'tundra'].includes(most('ice')), most('ice'));
  assert.ok(['desert', 'savanna', 'badlands'].includes(most('sand')), most('sand'));
  assert.ok(['ash', 'badlands', 'rock'].includes(most('ember')), most('ember'));
  for (const form of ['flat', 'islands']) assert.ok(Ground.IDS.includes(most('sea', form)));
  // The same map has the same ground every time.
  assert.deepEqual(groundOf([tall])[0].codes, G.codes);
});

test('it’s snow at a globe’s poles and hot round its middle, whatever grows there', () => {
  // A land from pole to pole, with a forest in the far north, one in the middle and one between.
  const strip = shape({ id: 'land01', kind: 'land', name: '', pts: [[300, -255], [700, -255], [700, 875], [300, 875]].flatMap((p, i, all) => { const q = all[(i + 1) % 4]; return Array.from({ length: 12 }, (_, k) => [L.lerp(p[0], q[0], k / 12), L.lerp(p[1], q[1], k / 12)]); }) });
  const wood = (id, y) => shape({ id, kind: 'forest', name: '', pts: ring(500, y, 45, 20) });
  const [G] = groundOf([strip, wood('north1', -160), wood('mild01', 30), wood('middle', 310)]);
  const row = (deg) => { const y = 310 - deg * Math.PI / 180 * A.R, b = [[[320, y - 9], [420, y - 9], [420, y + 9], [320, y + 9]], [[580, y - 9], [680, y - 9], [680, y + 9], [580, y + 9]]]; return Object.fromEntries(G.of(b)); };
  const cold = (r) => (r.snow || 0) + (r.tundra || 0), hot = (r) => (r.jungle || 0) + (r.savanna || 0) + (r.desert || 0);
  for (const deg of [70, 78, 84, -70, -78, -84]) assert.ok((row(deg).snow || 0) > 0.9, deg + '° is under snow: ' + JSON.stringify(row(deg)));
  for (const deg of [58, -58]) assert.ok(cold(row(deg)) > 0.65, deg + '° is cold: ' + JSON.stringify(row(deg)));
  for (const deg of [40, 30, -30, -40]) assert.ok(cold(row(deg)) < 0.05 && hot(row(deg)) < 0.75, deg + '° is neither: ' + JSON.stringify(row(deg)));
  for (const deg of [12, 0, -12]) assert.ok(hot(row(deg)) > 0.85, deg + '° is hot: ' + JSON.stringify(row(deg)));
  assert.ok(share(G, [ring(500, -160, 35, 20)], 'snow') > 0.9, 'a forest in the far north is a snowy one');
  assert.ok(share(G, [ring(500, 310, 35, 20)], 'jungle') > 0.2, 'one in the middle is jungle, where it’s wet enough');
  assert.ok(share(G, [ring(500, 30, 35, 20)], 'woodland') > 0.6, 'and between, it’s woodland');
});

test('regions and lands take the ground you choose, or else the one their names say', () => {
  const region = (o) => shape(Object.assign({ id: 'regn01', kind: 'region', name: 'Vael', pts: ring(480, 300, 90, 20) }, o));
  const inside = [ring(480, 300, 86, 20)], most = (v) => v > 0.52 && v < 0.9, in01 = (o, id, more) => share(groundOf([land, region(o)].concat(more || []))[0], inside, id);
  assert.ok(in01({}, 'desert') < 0.5, 'left to the climate, it isn’t a desert');
  assert.ok(most(in01({ name: 'The Salt Desert' }, 'desert')), 'most of it is what its name says: ' + in01({ name: 'The Salt Desert' }, 'desert'));
  assert.ok(most(in01({ terrain: 'desert' }, 'desert')), 'or what you choose');
  assert.ok(most(in01({ name: 'The Salt Desert', terrain: 'snow' }, 'snow')), 'which goes before its name, even where snow is out of place');
  assert.ok(most(share(groundOf([Object.assign({}, land, { terrain: 'steppe' })])[0], [ring(500, 310, 240, 24)], 'steppe')), 'a whole land can have one');
  // So can a country, a forest and a marsh; the sea can't.
  for (const kind of ['country', 'forest', 'marsh']) assert.ok(most(in01({ kind, name: '', terrain: 'desert' }, 'desert')), kind);
  assert.ok(in01({ kind: 'forest', name: 'The Frozen Wood' }, 'snow') > 0.5 && in01({ kind: 'forest', name: 'The Old Forest' }, 'snow') === 0);
  // The smaller region goes over the bigger, terrain goes over both, and neither spreads far past its edge.
  const [G, W] = groundOf([land, region({ terrain: 'snow' }), region({ id: 'regn02', terrain: 'ash', pts: ring(480, 300, 40) }), shape({ id: 'terr01', kind: 'terrain', name: '', terrain: 'jungle', pts: ring(480, 300, 18) })]);
  const band = (a, b) => (b ? [ring(480, 300, a, 24), ring(480, 300, b, 24)] : [ring(480, 300, a, 24)]);
  assert.ok(share(G, band(14), 'jungle') > 0.7 && share(G, band(36, 22), 'ash') > 0.55 && share(G, band(84, 48), 'snow') > 0.5, 'each over the one it’s in');
  assert.ok(share(G, band(130, 106), 'snow') < 0.02);
  // It runs right to the shore.
  const [G2] = groundOf([land, region({ terrain: 'snow', pts: ring(710, 310, 70, 20) })]);
  const edge = W.lands[0].poly.map((p) => { const d = L.dist(p, [500, 310]); return [p[0] + (500 - p[0]) / d, p[1] + (310 - p[1]) / d]; }).filter((p) => L.dist(p, [710, 310]) < 56 && W.ctx.onLand(p));
  assert.ok(edge.length > 100 && edge.filter((p) => ['snow', 'tundra', 'rock', 'moor'].includes(G2.at(p))).length > edge.length * 0.95, 'all along it');
});

test('a chosen ground varies with where it is: by rivers, mountains and towns, and with the climate', () => {
  const area = (terrain, more, y = 310) => { const pts = ring(500, y, 150, 28), [G, W] = groundOf([land, shape({ id: 'terr01', kind: 'terrain', name: '', terrain, pts })].concat(more || [])); return { G, W, all: Object.fromEntries(G.of([ring(500, y, 140, 28)])) }; };
  const river = shape({ id: 'rivr01', kind: 'river', name: '', pts: [[400, 300], [460, 320], [540, 300], [600, 320], [760, 310]] }), range = shape({ id: 'mnts01', kind: 'mountains', name: '', pts: [[420, 380], [500, 390], [580, 380]] });
  const D = area('desert', [river, range]), wet = D.W.rivers[0].pts, near = (test, ids) => { let n = 0, hit = 0; for (let x = 380; x <= 620; x += 4) for (let y = 200; y <= 420; y += 4) if (L.dist([x, y], [500, 310]) < 135 && test([x, y])) { n++; if (ids.includes(D.G.at([x, y]))) hit++; } return hit / n; };
  assert.ok(D.all.desert > 0.52 && D.all.desert < 0.8 && Object.keys(D.all).every((id) => ['desert', 'steppe', 'savanna', 'badlands', 'rock', 'tundra'].includes(id)), JSON.stringify(D.all));
  const green = ['savanna', 'steppe'], bank = near((p) => L.lineDist(p, wet) < 7, green), off = near((p) => L.lineDist(p, wet) > 40 && p[1] < 330, green);
  assert.ok(bank > 0.55 && bank > off * 2, 'a desert is green along its river: ' + bank + ', and ' + off + ' away from it');
  assert.ok(near((p) => p[1] > 360 && p[1] < 400, ['rock', 'badlands']) > near((p) => p[1] < 260, ['rock', 'badlands']) * 1.5, 'and rocky by its mountains');
  // Fields grow round a town on the plains, and there are fewer out of its reach.
  const town = shape({ id: 'town01', kind: 'town', name: 'Hythe', pts: ring(500, 250, 9) }), P = area('plains', [town]).G;
  assert.ok(share(P, [ring(500, 250, 15, 20)], 'farmland') > 0.35 && share(P, [ring(430, 370, 40, 20)], 'farmland') < 0.05);
  // The same place in the cold has other things in it, and it's still mostly what you chose.
  const tall = Object.assign({}, land, { pts: [[300, -250], [700, -250], [700, 600], [300, 600]].flatMap((p, i, all) => { const q = all[(i + 1) % 4]; return Array.from({ length: 10 }, (_, k) => [L.lerp(p[0], q[0], k / 10), L.lerp(p[1], q[1], k / 10)]); }) });
  const in2 = (y) => Object.fromEntries(groundOf([tall, shape({ id: 'terr01', kind: 'terrain', name: '', terrain: 'plains', pts: ring(500, y, 80, 24) })])[0].of([ring(500, y, 74, 24)])), far = in2(-130), mid = in2(330);
  assert.ok(far.plains > 0.5 && far.tundra > 0.1 && !mid.tundra && mid.plains > 0.5, JSON.stringify([far, mid]));
  // A small patch is nearly all what you chose.
  assert.ok(share(groundOf([land, shape({ id: 'terr01', kind: 'terrain', name: '', terrain: 'desert', pts: ring(500, 310, 12) })])[0], [ring(500, 310, 8)], 'desert') > 0.75);
});

test('forests, marshes and mountains have ground of their own, and what you chose shows through it', () => {
  const wood = shape({ id: 'wood01', kind: 'forest', name: '', pts: ring(400, 300, 60, 20) }), bog = shape({ id: 'mrsh01', kind: 'marsh', name: '', pts: ring(560, 260, 40, 16) }), range = shape({ id: 'mnts01', kind: 'mountains', name: '', pts: [[440, 430], [520, 440], [600, 430]] });
  const [G, W] = groundOf([land, wood, bog, range]), floor = (rings, ids) => ids.reduce((s, id) => s + share(G, rings, id), 0);
  assert.ok(floor([ring(400, 300, 45, 20)], ['woodland', 'jungle', 'meadow']) > 0.95 && share(G, [ring(560, 260, 28, 16)], 'wetland') > 0.6);
  assert.ok(W.mountains[0].peaks.every((pk) => G.at([pk.at[0], pk.at[1] - pk.h * 0.2]) === 'rock'), 'bare rock round each mountain');
  const chosen = groundOf([land, wood, shape({ id: 'terr01', kind: 'terrain', name: '', terrain: 'desert', pts: ring(400, 300, 30) })])[0];
  assert.ok(share(chosen, [ring(400, 300, 24)], 'desert') > 0.6 && share(chosen, [ring(400, 300, 54, 20), ring(400, 300, 38, 20)], 'desert') < 0.05, 'a patch of desert drawn on a forest shows');
  // A forest in a land of snow is a snowy one: more so where you chose it than where only its name says so.
  const colors = Object.fromEntries(Ground.IDS.concat('shore').map((id) => [id, [60, 60, 60]]));
  colors.snow = [255, 255, 255];
  const white = (o) => { const g = groundOf([land, wood, shape(Object.assign({ id: 'regn01', kind: 'region', name: 'Vael', pts: ring(400, 300, 90, 20) }, o))])[0], i = Math.floor((400 - g.box[0]) / 3), j = Math.floor((300 - g.box[1]) / 3); return g.paint(colors).data[(j * g.nx + i) * 4]; };
  const [bare, named, picked] = [white({}), white({ name: 'The Frozen North' }), white({ terrain: 'snow' })];
  assert.ok(bare < 70 && named > bare + 50 && picked > named + 30 && picked < 250, [bare, named, picked].join());
});

test('the ground is painted softly, with marks that keep out of the way', () => {
  const colors = Object.fromEntries(Ground.IDS.map((id) => [id, [100, 100, 100]]).concat([['shore', [100, 100, 100]]]));
  colors.desert = [240, 200, 100];
  const terrain = shape({ id: 'terr01', kind: 'terrain', name: '', terrain: 'desert', pts: ring(480, 300, 60, 20) }), road = shape({ id: 'road01', kind: 'road', name: '', pts: [[380, 260], [480, 300], [600, 340]] }), wood = shape({ id: 'wood01', kind: 'forest', name: '', pts: ring(620, 400, 50, 16) });
  const [G, W] = groundOf([land, terrain, wood]), { width, height, data } = G.paint(colors), [x0, y0, x1, y1] = G.box;
  assert.deepEqual([width, height, data.length], [G.nx, G.ny, G.nx * G.ny * 4]);
  const px = (x, y) => { const i = Math.floor((x - x0) / (x1 - x0) * width), j = Math.floor((y - y0) / (y1 - y0) * height); return [...data.slice((j * width + i) * 4, (j * width + i) * 4 + 4)]; };
  const red = (r) => { const out = []; for (let x = -r; x <= r; x += 4) for (let y = -r; y <= r; y += 4) if (Math.hypot(x, y) < r) out.push(px(480 + x, 300 + y)[0]); return out.sort((a, b) => a - b); }, sand = red(45);
  assert.ok(sand.filter((v) => v > 170).length > sand.length * 0.45 && px(480, 300)[3] === 255 && px(300, 300)[0] < 130 && px(x0 + 1, y0 + 1)[3] === 0, 'sand in the desert, and nothing at sea');
  // Where one ground meets another there are colours between the two (paint runs together), not a hard step.
  const steps = []; for (let y = 220; y < 380; y += 3) for (let x = 400; x < 560; x += 3) steps.push(Math.abs(px(x, y)[0] - px(x + 3, y)[0]));
  assert.ok(steps.filter((v) => v > 70).length < steps.length * 0.015 && steps.filter((v) => v > 8).length > 150, steps.filter((v) => v > 70).length + ' hard steps');
  // The marks: on their own ground, away from trees, the shore, and a road that's drawn later.
  const marks = G.marks(W);
  assert.ok(marks.length > 60 && marks.filter((m) => m.id === 'desert').length > 4);
  for (const m of marks) {
    assert.ok(G.at([m.x, m.y]) === m.id && W.ctx.shore([m.x, m.y]) > 6);
    assert.ok(W.forests[0].items.every((it) => L.dist([m.x, m.y], [it[0], it[1] - 4]) > 10.9));
  }
  assert.equal(G.marks(W), marks, 'worked out once');
  const W2 = A.world([land, terrain, wood, road], new Map()), later = G.marks(W2);
  assert.ok(marks.some((m) => L.lineDist([m.x, m.y], W2.roads[0].pts) < 5) && later.every((m) => L.lineDist([m.x, m.y], W2.roads[0].pts) > 5));
  const all = Ground.markPath(marks, 1), some = Ground.markPath(marks, 1, [[430, 250, 530, 350]]);
  assert.ok(all.startsWith('M') && some.length < all.length, 'and names have room');
  // From space it's outlines instead, every kind there is.
  const patches = G.patches();
  assert.ok(patches.length > 2 && patches.some((p) => p.id === 'desert') && patches.every((p) => Ground.IDS.includes(p.id) && p.rings.every((r) => r.length > 2)));
});

test('the ground is only worked out again when something it depends on changes', () => {
  const cache = new Map(), inked = new Map(), region = shape({ id: 'regn01', kind: 'region', name: 'Vael', pts: ring(480, 300, 90, 20) }), town = shape({ id: 'town01', kind: 'town', name: 'Hythe', pts: ring(560, 300, 5) });
  const at = (...shapes) => Ground.ground(A.world([land, ...shapes], inked), HOME, cache), first = at(region, town);
  assert.equal(at(region, town), first);
  assert.equal(at(Object.assign({}, region, { name: 'Vaelmark' }), Object.assign({}, town, { name: 'Hythe Haven' })), first, 'a new name that says nothing about the ground changes nothing');
  const desert = at(Object.assign({}, region, { terrain: 'desert' }), town), sandy = (G) => share(G, [ring(480, 300, 80, 20)], 'desert') > 0.5;
  assert.ok(desert !== first && sandy(desert) && !sandy(first) && sandy(at(Object.assign({}, region, { name: 'The Vael Desert' }), town)));
  assert.notEqual(at(region, Object.assign({}, town, { pts: ring(600, 340, 5) })), first, 'a town that’s moved takes its fields with it');
  assert.notEqual(Ground.ground(A.world([land, region, town], inked), { form: 'globe', look: 'ice' }, cache), first, 'nor is it the same on another kind of world');
});
