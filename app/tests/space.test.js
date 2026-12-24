// Tests for app/public/space.js (the worlds, space and the night sky) and the road routing in
// app/public/atlas.js that pawns travel by. Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/atlas.js');
const S = require('../public/space.js');

const L = A.lib;
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;
const nearPt = (p, q, eps = 1e-6) => near(p[0], q[0], eps) && near(p[1], q[1], eps);
const ring = (cx, cy, r, n = 12) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * 6.283) * r, cy + Math.sin(i / n * 6.283) * r]);
const shape = (o) => Object.assign({ closed: A.closedFor(o.kind) !== false, amount: 0.5, ver: 0, canon: true, level: 'world', town: null, page: null, from: null, until: null }, o);

test('a map wraps round its globe and back, and the globe turns to face any point of it', () => {
  for (const [x, y] of [[500, 310], [700, 200], [120, 800], [980, -200], [-40, 600]]) {
    const v = S.toSphere(x, y);
    assert.ok(near(Math.hypot(v[0], v[1], v[2]), 1), 'on the sphere');
    assert.ok(nearPt(S.fromSphere(v), [x, y]), 'and back to the same point of the map');
    const f = S.facing(x, y);
    assert.ok(nearPt(S.facingPoint(f[0], f[1]), [x, y]), 'facing a point and the point faced agree');
    // Turned to face it, the point is at the front of the globe, in its middle.
    const P = S.globeProj({ cx: 0, cy: 0, k: 1, m: 1, spin: { lon: f[0], lat: f[1] }, bx: 0, by: 0, camx: x, camy: y });
    const at = P.at(x, y);
    assert.ok(near(at[0], 0) && near(at[1], 0) && near(at[2], 1), 'in the middle, at the front');
  }
  // The top and bottom of the map are the poles; its middle is the front.
  assert.ok(near(S.toSphere(500, 310 - S.R * Math.PI / 2)[1], 1), 'the top of the map is the north pole');
  assert.ok(near(S.toSphere(500, 310 + S.R * Math.PI / 2)[1], -1), 'the bottom is the south pole');
  assert.deepEqual(S.toSphere(S.CX, S.CY), [0, 0, 1]);
  // Unrolled (m 0) the globe is the flat map, at the map's own scale.
  const flat = S.globeProj({ cx: 900, cy: 900, k: 2, m: 0, spin: { lon: 1, lat: 0.3 }, bx: 400, by: 300, camx: 500, camy: 310 });
  assert.ok(nearPt(flat.at(520, 330), [440, 340]));
});

test('a globe\'s map is the whole world unrolled: its left and right edges meet round the back', () => {
  const G = S.GLOBE;
  assert.ok(near(G.x1 - G.x0, 2 * Math.PI * S.R) && near(G.y1 - G.y0, Math.PI * S.R), 'all the way round, and pole to pole');
  for (const y of [G.y0 + 40, S.CY, G.y1 - 40]) {
    const a = S.toSphere(G.x0, y), b = S.toSphere(G.x1, y);
    assert.ok(near(a[0], b[0]) && near(a[1], b[1]) && near(a[2], b[2]), 'the two edges are the same line of longitude');
  }
  // Turned round the back, the globe faces a point wrapped onto the map.
  const back = S.facingPoint(Math.PI + 0.1, 0.2);
  assert.ok(back[0] >= G.x0 && back[0] < G.x1 && nearPt(S.toSphere(back[0], back[1]), S.toSphere(back[0] + 2 * S.HALF, back[1])));
  assert.ok(near(S.wrapX(G.x1 + 60), G.x0 + 60) && near(S.wrapX(G.x0 - 60), G.x1 - 60) && near(S.wrapX(700), 700));
  // While the map curls, a shape over its far edge is cut in two there, each piece moved to its side.
  const over = ring(G.x1 - 10, 300, 40, 16);
  const parts = S.pieces(500, over, true);
  assert.equal(parts.length, 2);
  assert.deepEqual(parts.map(([, sh]) => sh).sort((p, q) => p - q), [-2 * S.HALF, 0]);
  assert.equal(S.pieces(500, ring(600, 300, 40), true).length, 1, 'a shape nearer the middle is left whole');
  const line = S.pieces(500, [[G.x1 - 50, 300], [G.x1 + 30, 300], [G.x1 + 80, 300]], false);
  assert.equal(line.length, 2, 'a line over the edge is broken there');
  assert.ok(near(line[0][0][line[0][0].length - 1][0], 500 + S.HALF) && near(line[1][0][0][0] + line[1][1], 500 - S.HALF), 'each piece running to the edge');
});

test('as it bends, a globe\'s map meets itself round the back and over the poles, and leaves no gap', () => {
  const G = S.GLOBE, k = 0.5, views = [[500, 310], [420, 120], [900, 560], [G.x1 - 30, 200]];
  const proj = (m, [camx, camy]) => { const f = S.facing(camx, camy); return S.globeProj({ cx: 0, cy: 0, k, m, spin: { lon: f[0], lat: f[1] }, bx: 0, by: 0, camx, camy }); };
  let last = Infinity;
  for (const m of [0.05, 0.2, 0.35, 0.5, 0.6, 0.75, 0.9, 1]) { const { r } = proj(m, views[0]); assert.ok(r < last, 'the ball closes'); last = r; }
  assert.ok(near(last, S.R * k), 'to the globe’s own size');
  for (const view of views) for (const m of [0.5, 0.65, 0.8, 1]) {
    const P = proj(m, view), at = (x, y, fold) => { const q = P.at(x, y, fold); return [q[0], q[1], q[2]]; }, told = 'm ' + m + ' at ' + view.map(Math.round);
    for (const y of [G.y0 + 60, 310, G.y1 - 60]) assert.ok(nearPt(at(G.x0, y), at(G.x1, y), 1e-6), 'its sides meet, ' + told);
    for (const y of [G.y0, G.y1]) for (const x of [G.x0, 100, 900]) assert.ok(nearPt(at(x, y), at(500, y), 1e-6), 'and each pole is one place, ' + told);
    // Everything in front lies on the ball, and there's map everywhere on it.
    const seen = new Set(), cell = P.r / 8, key = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
    for (let y = G.y0; y <= G.y1; y += 6) for (let x = G.x0; x <= G.x1; x += 6) {
      const q = at(x, y);
      if (q[2] < 0) continue;
      assert.ok(Math.hypot(q[0], q[1]) <= P.r + 1e-6, 'none of it off the ball, ' + told);
      seen.add(key(q[0], q[1]));
    }
    for (let i = -8; i < 8; i++) for (let j = -8; j < 8; j++) {
      const x = (i + 0.5) * cell, y = (j + 0.5) * cell;
      if (Math.hypot(x, y) < P.r * 0.88) assert.ok(seen.has(key(x, y)), 'no gap in it, ' + told);
    }
  }
});

test('land that reaches round the far side of a globe is filled on its own side of the shore', () => {
  const G = S.GLOBE, oval = (cx, cy, rx, ry, n = 72) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * 6.2832) * rx, cy + Math.sin(i / n * 6.2832) * ry]);
  // Whether a point of the screen is inside what was traced (as the canvas fills it).
  const filled = (calls, x, y) => {
    let n = 0, path = [];
    const close = () => { for (let i = 0, j = path.length - 1; i < path.length; j = i++) { const a = path[j], b = path[i]; if ((a[1] <= y) !== (b[1] <= y)) { const c = a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]); if (c > x) n += b[1] > a[1] ? 1 : -1; } } path = []; };
    for (const [f, a] of calls) { if (f === 'moveTo') { close(); path = [a]; } else if (f === 'lineTo') path.push(a); }
    close();
    return n !== 0;
  };
  const lands = { 'a continent over the back edge': oval(G.x1 - 60, 280, 420, 300), 'one nearly all the way round': oval(G.x1, 310, 920, 500), 'an island in front': oval(560, 250, 120, 90) };
  for (const [name, land] of Object.entries(lands)) for (const [camx, camy] of [[500, 310], [900, 200], [150, 480], [G.x1 - 40, 330]]) for (const m of [0.5, 0.75, 1]) {
    const f = S.facing(camx, camy), P = S.globeProj({ cx: 0, cy: 0, k: 0.5, m, spin: { lon: f[0], lat: f[1] }, bx: 0, by: 0, camx, camy }), ctx = recorder();
    S.trace(ctx, P, land, true);
    let wrong = 0, looked = 0;
    for (let y = G.y0 + 30; y < G.y1; y += 45) for (let x = G.x0 + 20; x < G.x1; x += 45) {
      const q = P.at(x, y), here = [x - 2 * S.HALF, x, x + 2 * S.HALF].map((u) => [u, y]);
      if (q[2] < 0.12 || here.some((p) => L.lineDist(p, land, true) < 20)) continue; // (round the back, or right by the shore)
      looked++;
      if (filled(ctx.calls, q[0], q[1]) !== here.some((p) => L.inPoly(p, land))) wrong++;
    }
    assert.ok(looked > 80 && !wrong, name + ', m ' + m + ' at ' + [camx, camy].map(Math.round) + ': ' + wrong + ' of ' + looked + ' on the wrong side');
  }
});

test('a crater or a storm round a pole covers the pole, and a gas giant\'s bands go all the way round', () => {
  const G = S.GLOBE;
  let poles = 0;
  for (let ver = 0; ver < 40; ver++) {
    for (const ring2 of S.decor({ id: 'w1', kind: 'planet', form: 'globe', look: 'rock', ver }).rings) {
      const xs = ring2.pts.map((p) => p[0]), span = Math.max(...xs) - Math.min(...xs);
      if (!ring2.line) { assert.ok(span < 2 * S.HALF - 1, 'only one round a pole goes all the way across the map'); continue; }
      poles++;
      const north = ring2.pts[ring2.pts.length - 1][1] === G.y0, y = north ? G.y0 + 0.5 : G.y1 - 0.5, x0 = Math.min(...xs);
      assert.ok(near(span, 2 * S.HALF), 'one round a pole is as wide as the map');
      for (let i = 1; i < 12; i++) assert.ok(L.inPoly([x0 + i / 12 * span, y], ring2.pts), 'and has the pole in it');
      assert.ok(!L.inPoly([x0 + span / 2, S.CY], ring2.pts), 'and not the middle of the map');
    }
    const { bands } = S.decor({ id: 'w1', kind: 'planet', form: 'globe', look: 'gas', ver });
    assert.ok(bands.length > 2 && bands.every((b) => b.pts.every((p) => p[1] >= G.y0 - 1e-9 && p[1] <= G.y1 + 1e-9)), 'no band runs over a pole');
    for (const b of bands) assert.ok(near(b.pts[0][0], G.x0) && near(b.pts[72][0], G.x1), 'from edge to edge');
  }
  assert.ok(poles > 3, poles + ' of them round a pole');
});

test('a flat earth turns and tips, and a point of the screen finds its point on the plate', () => {
  const P = S.discProj({ cx: 300, cy: 200, k: 0.5, m: 1, spin: { th: 0.7, el: 0.9 }, bx: 0, by: 0, camx: 0, camy: 0 });
  for (const q of [[640, 120], [500, 310], [100, 700]]) {
    const at = P.at(q[0], q[1]).slice();
    assert.ok(nearPt(P.back(at[0], at[1]), q, 1e-6));
  }
  assert.ok(nearPt(P.at(S.CX, S.CY), [300, 200]), 'its middle is where the world is');
  // Straight down and unturned (m 0), it is the map.
  const flat = S.discProj({ cx: 0, cy: 0, k: 2, m: 0, spin: { th: 0.7, el: 0.9 }, bx: 400, by: 300, camx: 500, camy: 310 });
  assert.ok(nearPt(flat.at(520, 330), [440, 340]));
});

test('planets keep apart round the sun, and moons keep to their planets', () => {
  const worlds = [
    { id: 'home', kind: 'planet', form: 'globe', look: 'sea', size: 0.5 },
    { id: 'luna', kind: 'moon', parent: 'home', form: 'globe', look: 'rock', size: 0.5 },
    { id: 'shard', kind: 'moon', parent: 'home', form: 'islands', look: 'ice', size: 1 },
    { id: 'disc', kind: 'planet', form: 'flat', look: 'sand', size: 1 },
    { id: 'gas', kind: 'planet', form: 'globe', look: 'gas', size: 0.2 }
  ];
  for (const t of [0, 37, 1234.5]) {
    const lay = S.layout(worlds, t);
    assert.equal(lay.worlds.size, worlds.length);
    for (const w of worlds) {
      const p = lay.worlds.get(w.id);
      assert.ok(Math.abs(p.x) + p.ext <= lay.ex + 1e-6 && Math.abs(p.y) + p.ext <= lay.ey + 1e-6, w.id + ' is inside the view of everything');
      const dx = p.x - p.centre[0], dy = (p.y - p.centre[1]) / S.TILT;
      assert.ok(near(Math.hypot(dx, dy), p.orbit, 1e-6), w.id + ' keeps to its orbit');
    }
    const home = lay.worlds.get('home'), disc = lay.worlds.get('disc'), gas = lay.worlds.get('gas');
    assert.ok(disc.orbit - disc.reach > home.orbit + home.reach, 'the second planet is clear of the first and its moons');
    assert.ok(gas.orbit - gas.reach > disc.orbit + disc.reach);
    assert.deepEqual(lay.worlds.get('luna').centre, [home.x, home.y], 'a moon goes round its planet');
    const luna = lay.worlds.get('luna'), shard = lay.worlds.get('shard');
    assert.ok(shard.orbit - shard.ext > luna.orbit + luna.ext, 'moons of one planet keep apart');
  }
  assert.equal(S.scaleOf({ kind: 'moon', size: 0 }) < S.scaleOf({ kind: 'planet', size: 0 }), true, 'a moon is smaller than a planet');
});

test('a world\'s look and islands are the same each time, until another version is asked for', () => {
  for (const look of Object.keys(S.LOOKS)) {
    const w = { id: 'w1', look, ver: 0 };
    assert.deepEqual(S.decor(w), S.decor({ id: 'w1', look, ver: 0 }));
    if (look !== 'sea' && look !== 'gas') assert.notDeepEqual(S.decor(w), S.decor({ id: 'w1', look, ver: 1 }), look + ' changes with another version');
    assert.equal(look === 'sea' ? S.LOOKS[look].base : S.LOOKS[look].base.length, look === 'sea' ? null : 2, 'a light and a dark colour');
  }
  assert.equal(S.lookOf({ look: 'nonsense' }), S.LOOKS.sea);

  const W = A.world([shape({ id: 'land01', kind: 'land', name: 'Isle', pts: ring(400, 300, 120, 24) }), shape({ id: 'land02', kind: 'land', name: 'Other', pts: ring(700, 420, 70, 20) })], new Map());
  const world = { id: 'sky', ver: 0 };
  const a = S.isles(W, world), b = S.isles(W, world);
  assert.equal(a.length, 2, 'an island for each land');
  assert.deepEqual(a.map((x) => x.roots), b.map((x) => x.roots));
  assert.ok(a.every((x) => x.land && x.layers.length === 6 && x.roots.length >= 3), 'each hangs rock and roots under it');
  assert.ok(a[0].depth > a[1].depth, 'a bigger island hangs deeper');
  const rocks = S.isles(A.world([], new Map()), world);
  assert.equal(rocks.length, 6, 'with nothing drawn, a few bare rocks float');
  assert.ok(rocks.every((x) => !x.land));
});

test('the night sky: stars stay put, the pole stands at the watcher\'s latitude, and clicks find their stars', () => {
  assert.deepEqual(S.stars(42), S.stars(42));
  assert.equal(S.stars(42).stars.length, 3300);
  const V = S.skyView({ az: 120, alt: 30, fov: 90, w: 1000, h: 700, hour: 40 });
  for (const [ra, dec] of [[10, 20], [200, -10], [123.4, 56.7], [300, 75]]) {
    const p = V.local(ra, dec), sky = V.toSky(p);
    assert.ok(near(sky[0], ra, 1e-6) && near(sky[1], dec, 1e-6), 'a star\'s place in the sky and back');
    const q = V.screen(p).slice();
    if (!q[2]) continue;
    const d = V.direction(q[0], q[1]);
    assert.ok(near(d[0], p[0], 1e-9) && near(d[1], p[1], 1e-9) && near(d[2], p[2], 1e-9), 'a point of the screen and back');
  }
  const pole = V.altAz(V.local(77, 90));
  assert.ok(near(pole[1], 52, 1e-6) && near(pole[0], 0, 1e-6), 'the pole is due north, 52 degrees up');
  const mid = V.direction(500, 350), aa = V.altAz(mid);
  assert.ok(near(aa[0], 120, 1e-6) && near(aa[1], 30, 1e-6), 'the middle of the view is where the watcher looks');
  assert.ok(nearPt(S.skyOf(S.skyVec(250, -33)), [250, -33]));
});

test('travellers go by road: the way between two towns follows the roads, crossings and all', () => {
  const shapes = [
    shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 420, 330, 32) }),
    shape({ id: 'town01', kind: 'town', name: 'Westby', pts: ring(300, 300, 8) }),
    shape({ id: 'town02', kind: 'town', name: 'Eastholm', pts: ring(700, 500, 8) }),
    shape({ id: 'road01', kind: 'road', name: 'The Bend', pts: [[300, 300], [500, 300], [500, 560]] }),
    shape({ id: 'road02', kind: 'road', name: 'The Cross road', pts: [[420, 500], [700, 500]] })
  ];
  const W = A.world(shapes, new Map()), net = A.roadNet(W);
  assert.ok(net.nodes.length > 20 && net.edges.length === net.nodes.length);
  const a = [300, 300], b = [700, 500], way = A.route(net, a, b);
  assert.ok(way, 'there is a way by road');
  assert.deepEqual(way[0], a);
  assert.deepEqual(way[way.length - 1], b);
  let len = 0;
  for (let i = 1; i < way.length; i++) len += L.dist(way[i - 1], way[i]);
  assert.ok(len > 560 && len < 680, 'round the bend and along the cross road (' + Math.round(len) + '), not straight across (447)');
  assert.ok(way.some((p) => L.dist(p, [500, 300]) < 15), 'by way of the bend');
  assert.ok(way.some((p) => L.dist(p, [500, 500]) < 15), 'and the crossing');
  // Two roads that meet twice are joined at both, so the way between can leave one for the other.
  const twice = A.roadNet(A.world([shapes[0], shape({ id: 'road03', kind: 'road', name: '', pts: [[320, 400], [500, 400], [680, 400]] }),
    shape({ id: 'road04', kind: 'road', name: '', pts: [[340, 460], [400, 400], [440, 260], [560, 260], [600, 400], [660, 460]] })], new Map()));
  const short = A.route(twice, [340, 460], [660, 460]);
  assert.ok(short.some((p) => L.dist(p, [500, 400]) < 4) && !short.some((p) => p[1] < 350), 'along the straight road between the two crossings');
  assert.equal(A.route(net, [100, 800], [900, 800]), null, 'no road near: no way by road');
  assert.equal(A.route(A.roadNet(A.world([], new Map())), a, b), null, 'no roads at all');
  assert.deepEqual(L.along([[0, 0], [10, 0], [10, 10]], 0.25), [5, 0]);
  assert.deepEqual(L.along([[0, 0], [10, 0], [10, 10]], 0.75), [10, 5]);
  assert.deepEqual(L.along([[0, 0], [10, 0]], 2), [10, 0], 'past the end is the end');
});

// A stand-in for a canvas's 2D context: it keeps each drawing call, so a test can check that
// every coordinate drawn is a number.
function recorder() {
  const calls = [];
  const grad = { addColorStop() {} };
  const target = {
    calls,
    createLinearGradient: (...a) => { calls.push(['createLinearGradient', a]); return grad; },
    createRadialGradient: (...a) => { calls.push(['createRadialGradient', a]); return grad; },
    measureText: (t) => ({ width: String(t).length * 7 })
  };
  return new Proxy(target, {
    get(t, k) { return k in t ? t[k] : (...a) => { calls.push([k, a]); }; },
    set(t, k, v) { t[k] = v; return true; }
  });
}
// Paths made apart from the canvas (Path2D, which Node hasn't got) keep their calls here.
const pathCalls = [];
global.Path2D = class {
  constructor() {
    return new Proxy(this, { get: (t, k) => (k in t ? t[k] : (...a) => { pathCalls.push([k, a]); }) });
  }
};
const isBad = ([, a]) => a.some((v) => typeof v === 'number' && !Number.isFinite(v));
const badCalls = (ctx) => ctx.calls.filter(isBad).concat(pathCalls.splice(0).filter(isBad));

test('the middle of a few stars is found from their summed directions', () => {
  let x = 0, y = 0, z = 0;
  for (const [ra, dec] of [[40, 50], [52, 56], [61, 52]]) { const v = S.skyVec(ra, dec); x += v[0]; y += v[1]; z += v[2]; }
  const [ra, dec] = S.skyOf([x, y, z]);
  assert.ok(ra > 45 && ra < 56 && dec > 50 && dec < 56, 'mid ' + ra + ', ' + dec);
});

test('town names on a globe go by their own towns, clear of each other', () => {
  const C = new Proxy({ space: ['#000', '#111'] }, { get: (t, k) => (k in t ? t[k] : 'rgb(1, 2, 3)') });
  const spots = { Dunmor: [480, 300], Marchwick: [492, 304], Aldermere: [560, 260] };
  const W = A.world([shape({ id: 'land01', kind: 'land', name: 'Isle', pts: ring(500, 300, 160, 24) })].concat(
    Object.entries(spots).map(([name, p]) => shape({ id: name, kind: 'town', name, pts: ring(p[0], p[1], 3) }))), new Map());
  const world = { id: 'w1', kind: 'planet', form: 'globe', look: 'sea', ver: 0 }, ctx = recorder();
  S.drawWorld(ctx, { world, W, decor: S.decor(world), C, cx: 400, cy: 280, k: 1, m: 1, spin: { lon: 0, lat: 0 }, bx: 400, by: 280, camx: 500, camy: 310, t: 0, light: [-0.6, -0.8], detail: 3, px: 1, kRef: 1, layers: {}, sea: 0 });
  const words = ctx.calls.filter(([k, a]) => k === 'fillText' && spots[a[0]]).map(([, [text, x, y]]) => ({ text, x, y, w: text.length * 7 }));
  assert.deepEqual(words.map((w) => w.text).sort(), ['Aldermere', 'Dunmor', 'Marchwick']);
  for (const w of words) {
    const near = Object.entries(spots).map(([name, p]) => [Math.hypot(400 + p[0] - 500 - w.x, 280 + p[1] - 310 - w.y), name]).sort((p, q) => p[0] - q[0])[0];
    assert.ok(near[0] < w.w / 2 + 30, w.text + ' is by a town, ' + Math.round(near[0]) + ' pixels off');
    for (const o of words) if (o !== w) assert.ok(Math.abs(o.x - w.x) >= (o.w + w.w) / 2 || Math.abs(o.y - w.y) >= 14, w.text + ' is clear of ' + o.text);
  }
  const aldermere = words.find((w) => w.text === 'Aldermere');
  assert.ok(Math.abs(aldermere.x - 460) < 60 && Math.abs(aldermere.y - 230) < 25, 'Aldermere’s name is by Aldermere: ' + [aldermere.x, aldermere.y].map(Math.round));
});

test('drawing: the sky and every kind of world are drawn with real numbers', () => {
  const C = { dark: true, sea: 'rgb(20, 44, 42)', seaLine: 'rgb(79, 122, 108)', land: 'rgb(34, 29, 23)', coast: 'rgb(232, 218, 189)', ink: '#ddd', mapInk: '#ddd', label: '#ddd', river: '#69c', road: '#a87', border: '#a55', city: '#ddd', cityInk: '#222', forestWash: 'rgba(60,90,60,.3)', marshWash: 'rgba(60,90,90,.3)', gilt: '#d6b46a', rim: 'rgba(255,240,210,0.3)', air: 'rgba(150,195,235,A)', space: ['#090b14', '#161b2c'], serif: 'serif' };
  const sky = S.stars(7);
  for (const [alt, fov] of [[38, 100], [89, 60], [3, 150]]) {
    const ctx = recorder(), V = S.skyView({ az: 200, alt, fov, w: 800, h: 560, hour: 77 });
    const hit = S.drawSky(ctx, { view: V, sky, seed: 2, constellations: [{ id: 'c1', name: 'The Heron', pts: [[40, 50], [52, 56]], links: [[0, 1]] }], sel: 'c1', draft: { pts: [[60, 20]], links: [], last: 0 }, mouse: [100, 100], others: [{ id: 'w', name: 'Seren', look: 'rock', ra: 200, dec: 30, size: 2, lit: 0.6 }], C });
    assert.deepEqual(badCalls(ctx), [], 'no NaN in the sky at alt ' + alt);
    assert.ok(ctx.calls.filter(([k]) => k === 'arc' || k === 'fillRect').length > 60 && hit.stars.length > 20, 'stars are drawn at alt ' + alt);
  }
  const W = A.world([shape({ id: 'land01', kind: 'land', name: 'Isle', pts: ring(450, 300, 160, 24) }), shape({ id: 'town01', kind: 'town', name: 'Port', pts: ring(450, 300, 8) }),
    shape({ id: 'road01', kind: 'road', name: 'Way', pts: [[380, 300], [450, 300], [520, 330]] }), shape({ id: 'wood01', kind: 'forest', name: 'Wood', pts: ring(400, 260, 40) }),
    shape({ id: 'cave01', kind: 'landmark', name: 'Oswin’s Cave', pts: ring(490, 260, 4) }), shape({ id: 'west01', kind: 'country', name: 'Westmark', tint: 'teal', pts: ring(400, 300, 70) })], new Map());
  C.tints = { teal: '#23847a' };
  C.fronts = { teal: '#1c4f49' };
  for (const form of ['globe', 'flat', 'islands']) {
    for (const look of ['sea', 'rock', 'gas']) {
      for (const m of [0, 0.5, 1]) {
        const world = { id: 'w1', kind: 'planet', form, look, ver: 0 }, ctx = recorder();
        S.drawWorld(ctx, { world, W, decor: S.decor(world), isles: form === 'islands' ? S.isles(W, world) : null, C, cx: 400, cy: 280, k: 0.4, m,
          spin: form === 'globe' ? { lon: 0.3, lat: 0.2 } : { th: -0.45, el: 0.66 }, bx: 400, by: 280, camx: 500, camy: 310, t: 12, light: [-0.6, -0.8], detail: 3, px: 0.6, kRef: 0.8, layers: { cities: true, borders: true }, sea: 1 - m });
        assert.deepEqual(badCalls(ctx), [], form + ', ' + look + ', m ' + m);
        assert.ok(ctx.calls.length > 20, 'something is drawn');
      }
    }
  }
  // A globe looked at near its map's edge, curling, with land over the edge.
  const edge = A.world([shape({ id: 'land02', kind: 'land', name: 'Far', pts: ring(S.GLOBE.x1 - 20, 300, 120, 24) })], new Map());
  for (const m of [0.3, 0.6, 0.9]) {
    const world = { id: 'w2', kind: 'planet', form: 'globe', look: 'sea', ver: 0 }, ctx = recorder();
    S.drawWorld(ctx, { world, W: edge, decor: S.decor(world), isles: null, C, cx: 400, cy: 280, k: 0.4, m, spin: { lon: 2.9, lat: 0.1 }, bx: 400, by: 280,
      camx: S.GLOBE.x1 - 60, camy: 300, t: 12, light: [-0.6, -0.8], detail: 3, px: 0.6, kRef: 0.8, layers: { cities: true, borders: true }, sea: 1 - m });
    assert.deepEqual(badCalls(ctx), [], 'at the edge, m ' + m);
  }
  const ctx = recorder();
  S.drawSpaceBack(ctx, 800, 560, C, [3, 4]);
  S.drawSun(ctx, 400, 280, 90, C, 5);
  assert.deepEqual(badCalls(ctx), []);
});
