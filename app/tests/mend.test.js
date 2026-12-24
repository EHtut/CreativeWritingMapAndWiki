// Tests for putting borders right (app/public/mend.js, and redraw() in atlas.js), and for how the
// server keeps what was put right. Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const A = require('../public/atlas.js');
const { start } = require('../server.js');

const L = A.lib;
const ring = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * Math.PI * 2) * r, cy + Math.sin(i / n * Math.PI * 2) * r]);
const shape = (o) => Object.assign({ world: 'home', closed: A.closedFor(o.kind) !== false, amount: 0.5, ver: 0, canon: false, level: 'world', town: null, page: null, from: null, until: null }, o);
// A stroke as a hand draws it: a smooth line through a few points.
const stroke = (pts) => L.resample(L.catmull(pts, false, 1), 1.5, false);
const sample = () => [
  shape({ id: 'land01', kind: 'land', name: 'The Reaches', pts: ring(500, 300, 200) }),
  shape({ id: 'west01', kind: 'country', name: 'Westmark', pts: ring(430, 300, 110) }),
  shape({ id: 'east01', kind: 'country', name: 'Eastmark', pts: ring(590, 300, 120) }),
  shape({ id: 'wood01', kind: 'forest', name: 'Wyrmwood', pts: ring(430, 380, 40) }),
  shape({ id: 'rivr01', kind: 'river', name: 'River Wend', pts: [[560, 160], [540, 240], [560, 330], [520, 420], [530, 520]] }),
  shape({ id: 'city01', kind: 'city', name: 'Thornwick', pts: ring(620, 230, 24) }),
  shape({ id: 'ward01', kind: 'district', level: 'city', town: 'city01', name: 'Highgate', pts: ring(610, 230, 13) })
];
// The map once the changes redraw() worked out are made.
const after = (shapes, got) => shapes.map((s) => { const c = got.changes.find((x) => x.id === s.id); return c ? Object.assign({}, s, { pts: c.pts, redrawn: c.redrawn }) : s; });
const lines = (W, id, shapes) => A.shownOf(W, shapes.find((s) => s.id === id)).map((l) => l.pts);
// How far the furthest point of a stroke is from the lines, but for its ends (they run onto them).
const off = (pts, rings) => Math.max(...pts.slice(4, -4).map((p) => Math.min(...rings.map((r) => L.lineDist(p, r, true)))));
const holds = (rings, p) => rings.reduce((on, r) => (L.inPoly(p, r) ? !on : on), false);
const moved = (a, b, keep) => Math.max(0, ...b.flat().filter(keep).map((p) => Math.min(...a.map((r) => L.lineDist(p, r, true)))));

test('a border goes where you redraw it, its neighbour with it, and nothing else moves', () => {
  const shapes = sample(), W = A.world(shapes, new Map()), west = shapes[1];
  const was = { west: lines(W, 'west01', shapes), east: lines(W, 'east01', shapes), wood: lines(W, 'wood01', shapes) };
  const edge = was.west[0].filter((p) => was.east.some((r) => L.lineDist(p, r, true) < 1)).sort((a, b) => a[1] - b[1]);
  assert.ok(edge.length > 10, 'the two countries share a border');
  const a = edge[Math.floor(edge.length * 0.25)], b = edge[Math.floor(edge.length * 0.75)], line = stroke([a, [a[0] + 34, L.lerp(a[1], b[1], 0.3)], [b[0] + 30, L.lerp(a[1], b[1], 0.7)], b]);
  const got = A.redraw(W, west, line, false, 1);
  assert.ok(got, 'it starts and ends on the border');
  assert.equal(got.changes[0].id, 'west01', 'its own change comes first');
  const now = after(shapes, got), W2 = A.world(now, new Map());
  const west2 = lines(W2, 'west01', now), east2 = lines(W2, 'east01', now);
  assert.ok(off(line, west2) < 4, 'the border runs along the stroke');
  assert.ok(off(line, east2) < 4, 'and so does the other country’s');
  const far = (p) => L.lineDist(p, line, false) > 45;
  assert.ok(moved(was.west, west2, far) < 1.5, 'the rest of the border is where it was');
  assert.ok(moved(was.east, east2, far) < 1.5, 'and the rest of its neighbour’s');
  assert.ok(moved(was.wood, lines(W2, 'wood01', now), () => true) < 1.5, 'the forest is where it was');
  assert.deepEqual(now[1].pts, west.pts, 'the sketch is kept as you drew it');
  assert.equal(got.changes[0].redrawn.strokes.length, 1);

  // (the same map gives the same border, and a second correction keeps the first)
  assert.equal(JSON.stringify(lines(A.world(now, new Map()), 'west01', now)), JSON.stringify(west2));
  const top = west2[0].reduce((m, p) => (p[0] < m[0] ? p : m)), up = west2[0].reduce((m, p) => (Math.abs(p[1] - (top[1] - 40)) + (p[0] > 400 ? 999 : 0) < Math.abs(m[1] - (top[1] - 40)) + (m[0] > 400 ? 999 : 0) ? p : m));
  const second = A.redraw(W2, now[1], stroke([top, [top[0] + 26, top[1] - 12], [up[0] + 22, up[1] + 10], up]), false, 1);
  assert.ok(second, 'a second stroke, on the other side');
  const last = after(now, second), W3 = A.world(last, new Map());
  assert.ok(off(line, lines(W3, 'west01', last)) < 4, 'the first correction still stands');
});

test('a stroke that isn’t on the line changes nothing, and a loop adds to an area or takes a bite out', () => {
  const shapes = sample(), W = A.world(shapes, new Map()), west = shapes[1];
  assert.equal(A.redraw(W, west, stroke([[700, 60], [740, 90], [790, 80]]), false, 1), null, 'it’s nowhere near');
  const size = (w, s) => lines(w, 'west01', s).reduce((sum, r) => sum + L.area(r), 0), before = Math.abs(size(W, shapes));
  const bite = after(shapes, A.redraw(W, west, ring(430, 208, 30, 40), true, 1)), W2 = A.world(bite, new Map());
  assert.ok(!holds(lines(W2, 'west01', bite), [430, 214]), 'the bite is out of it');
  assert.equal(A.redraw(W, west, ring(430, 300, 30, 40), true, 1), null, 'one that doesn’t touch the border isn’t a correction of it');
  const more = after(shapes, A.redraw(W, west, ring(440, 192, 24, 40), true, 1)), W3 = A.world(more, new Map());
  assert.ok(Math.abs(size(W3, more)) > before, 'what the loop holds outside is added');
  assert.ok(holds(lines(W3, 'west01', more), [440, 180]), 'and it’s in the country now');
});

test('coasts, rivers and city walls can be redrawn, with what follows them', () => {
  const shapes = sample(), W = A.world(shapes, new Map());
  const near = (rings, q) => rings.flat().reduce((m, p) => (L.dist(p, q) < L.dist(m, q) ? p : m));
  // The east coast pushed out: the country on it goes on to the new shore.
  const coast = lines(W, 'land01', shapes), a = near(coast, [670, 200]), b = near(coast, [670, 400]), out = stroke([a, [730, 230], [748, 300], [728, 370], b]);
  const land = A.redraw(W, shapes[0], out, false, 1), now = after(shapes, land), W2 = A.world(now, new Map());
  assert.ok(off(out, lines(W2, 'land01', now)) < 2, 'the shore runs where you drew it, ragged like the rest');
  assert.ok(A.covers(W2.countries.find((g) => g.sh.id === 'east01'), [735, 300]), 'Eastmark reaches the new shore');
  // A river's middle moved, and its ends left alone.
  const course = lines(W, 'rivr01', shapes)[0], p = near([course], [545, 260]), q = near([course], [540, 370]), bend = stroke([p, [500, 290], [498, 330], q]);
  const river = after(shapes, A.redraw(W, shapes[4], bend, false, 1)), W3 = A.world(river, new Map()), flows = lines(W3, 'rivr01', river)[0];
  const drift = Math.max(...bend.slice(4, -4).map((x) => L.lineDist(x, flows, false)));
  assert.ok(drift < 4, 'it runs along the stroke, winding a little as rivers do: ' + drift.toFixed(2));
  assert.ok(L.dist(flows[0], course[0]) < 0.01 && L.dist(flows[flows.length - 1], course[course.length - 1]) < 0.01, 'its spring and its mouth haven’t moved');
  // The walls pushed out: the city fills them.
  const walls = lines(W, 'city01', shapes), u = near(walls, [640, 212]), v = near(walls, [640, 248]), far = stroke([u, [656, 216], [662, 230], [656, 244], v]);
  const city = after(shapes, A.redraw(W, shapes[5], far, false, 0.2)), W4 = A.world(city, new Map());
  assert.ok(L.inPoly([655, 230], W4.towns[0].ring), 'the new part is inside the walls');
  assert.ok(A.redraw(W, shapes[6], stroke([near(lines(W, 'ward01', shapes), [610, 217]), [606, 222], [600, 225], near(lines(W, 'ward01', shapes), [597, 230])]), false, 0.2), 'a district’s border can be redrawn too');
});

test('a line redrawn beside a border goes on to it from afar, and stays where you drew it close up', () => {
  const shapes = [sample()[0], shape({ id: 'bord01', kind: 'border', name: '', pts: [180, 240, 300, 360, 420].map((y) => [500, y]) }), shape({ id: 'vale01', kind: 'region', name: 'The Vale', pts: ring(400, 300, 45) })];
  const W = A.world(shapes, new Map()), was = lines(W, 'vale01', shapes)[0], wall = W.borders[0].pts, near = (q) => was.reduce((m, p) => (L.dist(p, q) < L.dist(m, q) ? p : m));
  const beside = wall.filter((p) => p[1] > 278 && p[1] < 322).sort((a, b) => a[1] - b[1]).filter((_, i) => i % 4 === 0).map((p) => [p[0] - 3, p[1]]);
  const line = stroke([near([438, 275]), [470, 268], ...beside, [470, 332], near([438, 325])]);
  // How far from the border its east side is, by how much of the map a pixel was where it was drawn.
  const gap = (upp) => { const now = after(shapes, A.redraw(W, shapes[2], line, false, upp)), d = lines(A.world(now, new Map()), 'vale01', now)[0].filter((p) => p[1] > 285 && p[1] < 315 && p[0] > 470).map((p) => L.lineDist(p, wall, false)); return [Math.min(...d), Math.max(...d)]; };
  assert.ok(gap(1)[1] < 0.1, 'three pixels off is as good as on it');
  assert.ok(gap(0.1)[0] > 0.5 && gap(0.1)[1] > 2.5, 'thirty pixels off isn’t');
});

test('a speck of ground shut in by borders goes to the country across them', () => {
  const cy = 283.3, h = 6, side = (s) => A.round([[500, 170], [500, 230], [500, cy - h], [497.3 + s * 2.4, cy + 1.4], [500, cy + h], [500, 370], [500, 430]]);
  const shapes = [sample()[0], shape({ id: 'west01', kind: 'country', name: 'Westmark', pts: ring(430, 300, 80) }), shape({ id: 'east01', kind: 'country', name: 'Eastmark', pts: ring(570, 300, 80) }),
    shape({ id: 'bord01', kind: 'border', name: '', pts: side(-1) }), shape({ id: 'bord02', kind: 'border', name: '', pts: side(1) })];
  const W = A.world(shapes, new Map()), bare = [];
  for (let y = 268; y < 332; y++) for (let x = 488; x < 512; x++) if (!W.countries.some((g) => A.covers(g, [x, y]))) bare.push([x, y]);
  assert.deepEqual(bare, [], 'there’s no hole between the two');
});

test('an open line near a border is offered as a part of it', () => {
  const shapes = sample(), W = A.world(shapes, new Map()), coast = lines(W, 'land01', shapes)[0], i = coast.findIndex((p) => p[1] > 380 && p[0] < 420);
  const ends = [coast[i], coast.slice(i).find((p) => L.dist(p, coast[i]) > 90)], pts = stroke([ends[0], [L.lerp(ends[0][0], ends[1][0], 0.5) - 14, L.lerp(ends[0][1], ends[1][1], 0.5) + 14], ends[1]]);
  assert.ok(A.edgesBy(W, shapes, pts, 1).some((s) => s.id === 'land01' || s.id === 'west01'), 'the shore, or the country that ends at it');
  assert.deepEqual(A.edgesBy(W, shapes, stroke([[100, 100], [140, 120], [180, 100]]), 1), [], 'nothing’s near this one');
});

test('the server keeps what you put right, and refuses what isn’t a correction', async (t) => {
  const library = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-mend-')), app = await start({ port: 0, library });
  t.after(async () => { await app.close(); fs.rmSync(library, { recursive: true, force: true }); });
  const base = 'http://127.0.0.1:' + app.port;
  const api = async (method, url, body) => { const r = await fetch(base + url, { method, headers: { 'X-WPT': '1', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const shapes = sample().filter((s) => s.level === 'world').map((s) => Object.assign(s, { pts: A.round(s.pts) }));
  const made = (await api('POST', '/api/map/swap', { world: 'home', add: shapes })).body;
  const list = made.added, W = A.world(list, new Map()), west = list.find((s) => s.kind === 'country' && s.name === 'Westmark');
  const line = A.shownOf(W, west)[0].pts, a = line[10], b = line[40], got = A.redraw(W, west, stroke([a, [L.lerp(a[0], b[0], 0.5) + 14, L.lerp(a[1], b[1], 0.5) + 14], b]), false, 1);
  const by = new Map(got.changes.map((c) => [c.id, c]));
  const r = await api('POST', '/api/map/swap', { world: 'home', remove: [...by.keys()], add: list.filter((s) => by.has(s.id)).map((s) => Object.assign(A.fieldsOf(s), { pts: by.get(s.id).pts, redrawn: by.get(s.id).redrawn })) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const kept = (await api('GET', '/api/map')).body.shapes;
  assert.deepEqual(kept.find((s) => s.id === west.id).redrawn, got.changes[0].redrawn, 'it’s kept just as it was worked out');
  assert.deepEqual(kept.map((s) => s.id), list.map((s) => s.id), 'every shape keeps its place in the list');
  for (const bad of [{ strokes: [] }, { strokes: 'no' }, { strokes: [{ pts: [[1, 2]], at: 1 }] }, 7]) {
    const no = await api('POST', '/api/map/swap', { world: 'home', remove: [west.id], add: [Object.assign(A.fieldsOf(west), { redrawn: bad })] });
    assert.ok(no.status === 400 || !(no.body.added[0].redrawn), 'not a correction: ' + JSON.stringify(bad));
    assert.ok((await api('GET', '/api/map')).body.shapes.some((s) => s.id === west.id), 'and the country’s still there');
  }
});
