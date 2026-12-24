'use strict';
/*
  Writing Planning Tool: a picture of a world's map, for Claude (connector.js).

  Claude reads and draws places by a grid laid over each world's map (frameOf):
  - on a globe, longitude and latitude in degrees: longitude -180 at the map's west edge to 180
    at its east edge (the two edges are the same line, round the back), latitude 90 at the
    north pole (the top) to -90 at the south pole;
  - on a flat earth or floating islands, the map's own grid: [0, 0] in the middle, 100 out to
    the map's edges, x to the east (right) and y to the north (up).

  picture() draws a world's map as a PNG, plainly, from what the map makes of its shapes
  (atlas.js, so rivers end at the water and areas keep to the land): the sea, lands in the colours
  of their ground (ground.js) and lakes, forests and marshes washed over them, mountain ranges,
  rivers, waterways, roads, tunnels, shipping lanes and borders as lines, cities as patches, towns as
  dots, pins and notes, the names of what's named (names.js), and the grid with its numbers. Lands
  without a name of their own are numbered, largest first, so Claude can tell them apart. It needs nothing beyond Node.js itself (zlib packs the picture).
*/
const zlib = require('node:zlib');
const Atlas = require('./public/atlas.js');
const Ground = require('./public/ground.js');
const Names = require('./public/names.js');
const Space = require('./public/space.js');

const L = Atlas.lib;
const DEG = Math.PI / 180;
const DISC_SPAN = 560; // a flat earth's (or floating islands') map reaches this far from its middle: 100 on the grid

/* ---------- The grid ---------- */

// The grid for a world: { form, unit, toMap, fromMap, bounds, wrap, grid, label }. toMap turns
// a point on the grid into the map's own units, and fromMap back. bounds is what the picture
// shows, in map units. wrap is how far apart the same place is on a globe's map (its edges
// meet), or 0.
function frameOf(world) {
  const form = (world && world.form) || 'globe';
  if (form === 'globe') {
    const R = Space.R, CX = Space.CX, CY = Space.CY;
    return {
      form, unit: 'degrees of longitude and latitude',
      toMap: (p) => [CX + p[0] * DEG * R, CY - p[1] * DEG * R],
      fromMap: (p) => [(p[0] - CX) / R / DEG, (CY - p[1]) / R / DEG],
      bounds: Space.GLOBE, wrap: 2 * Space.HALF,
      grid: { x: [-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150], y: [-60, -30, 0, 30, 60] },
      label: (v, axis) => (v === 0 ? '0' : Math.abs(v) + (axis === 'x' ? (v < 0 ? 'W' : 'E') : (v < 0 ? 'S' : 'N')))
    };
  }
  const CX = Space.CX, CY = Space.CY, k = DISC_SPAN / 100;
  return {
    form, unit: 'the map grid (0 in the middle, 100 at the edges)',
    toMap: (p) => [CX + p[0] * k, CY - p[1] * k],
    fromMap: (p) => [(p[0] - CX) / k, (CY - p[1]) / k],
    bounds: { x0: CX - DISC_SPAN, x1: CX + DISC_SPAN, y0: CY - DISC_SPAN, y1: CY + DISC_SPAN }, wrap: 0,
    grid: { x: [-75, -50, -25, 0, 25, 50, 75], y: [-75, -50, -25, 0, 25, 50, 75] },
    label: (v) => String(v)
  };
}

/* ---------- A small font ---------- */

// Capitals, figures and a few marks, 5 by 7 pixels each (drawn twice the size).
const FONT = {};
`A .###. #...# #...# ##### #...# #...# #...#
B ####. #...# #...# ####. #...# #...# ####.
C .###. #...# #.... #.... #.... #...# .###.
D ###.. #..#. #...# #...# #...# #..#. ###..
E ##### #.... #.... ####. #.... #.... #####
F ##### #.... #.... ####. #.... #.... #....
G .###. #...# #.... #.### #...# #...# .####
H #...# #...# #...# ##### #...# #...# #...#
I .###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.
J ..### ...#. ...#. ...#. ...#. #..#. .##..
K #...# #..#. #.#.. ##... #.#.. #..#. #...#
L #.... #.... #.... #.... #.... #.... #####
M #...# ##.## #.#.# #.#.# #...# #...# #...#
N #...# #...# ##..# #.#.# #..## #...# #...#
O .###. #...# #...# #...# #...# #...# .###.
P ####. #...# #...# ####. #.... #.... #....
Q .###. #...# #...# #...# #.#.# #..#. .##.#
R ####. #...# #...# ####. #.#.. #..#. #...#
S .#### #.... #.... .###. ....# ....# ####.
T ##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..
U #...# #...# #...# #...# #...# #...# .###.
V #...# #...# #...# #...# #...# .#.#. ..#..
W #...# #...# #...# #.#.# #.#.# #.#.# .#.#.
X #...# #...# .#.#. ..#.. .#.#. #...# #...#
Y #...# #...# #...# .#.#. ..#.. ..#.. ..#..
Z ##### ....# ...#. ..#.. .#... #.... #####
0 .###. #...# #..## #.#.# ##..# #...# .###.
1 ..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.
2 .###. #...# ....# ...#. ..#.. .#... #####
3 ##### ...#. ..#.. ...#. ....# #...# .###.
4 ...#. ..##. .#.#. #..#. ##### ...#. ...#.
5 ##### #.... ####. ....# ....# #...# .###.
6 ..##. .#... #.... ####. #...# #...# .###.
7 ##### ....# ...#. ..#.. .#... .#... .#...
8 .###. #...# #...# .###. #...# #...# .###.
9 .###. #...# #...# .#### ....# ...#. .##..
- ..... ..... ..... ##### ..... ..... .....
. ..... ..... ..... ..... ..... .##.. .##..
, ..... ..... ..... ..... .##.. ..#.. .#...
' .##.. ..#.. .#... ..... ..... ..... .....
( ...#. ..#.. .#... .#... .#... ..#.. ...#.
) .#... ..#.. ...#. ...#. ...#. ..#.. .#...
: ..... .##.. .##.. ..... .##.. .##.. .....
/ ..... ....# ...#. ..#.. .#... #.... .....
& .##.. #..#. #.#.. .#... #.#.# #..#. .##.#
? .###. #...# ....# ...#. ..#.. ..... ..#..
# .#.#. .#.#. ##### .#.#. ##### .#.#. .#.#.`.split('\n').forEach((line) => {
  const [ch, ...rows] = line.trim().split(/\s+/);
  FONT[ch] = rows.map((r) => Array.from(r, (c) => c === '#'));
});
const GLYPH = 2;               // each font pixel is drawn this many pixels across
const ADVANCE = 6 * GLYPH;     // from one letter to the next
const LINE = 7 * GLYPH;        // a letter's height
// Words as the font can write them: capitals, without accents.
const writable = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘`]/g, "'").toUpperCase()
  .replace(/[^A-Z0-9 .,'()&:/?#-]/g, '').replace(/\s+/g, ' ').trim();

/* ---------- Painting ---------- */

const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const INK = {
  sea: [172, 199, 208], land: [232, 218, 182], coast: [104, 86, 62], lake: [150, 186, 200], forest: [82, 128, 70], marsh: [78, 136, 124],
  region: [128, 72, 118], mountains: [124, 78, 46], river: [40, 92, 170], road: [92, 70, 50], border: [168, 48, 48], pencil: [110, 110, 110],
  town: [40, 30, 24], city: [150, 112, 82], pin: [188, 36, 36], note: [214, 168, 40], grid: [44, 62, 74], word: [36, 30, 26], halo: [250, 246, 236], key: [96, 84, 70]
};

// The kinds of ground (GROUNDS in atlas.js), and the sand along the shores, in colours that are
// easy to tell apart. (connector.js says in words what each one is.)
const GROUND = {
  plains: [208, 220, 156], meadow: [170, 214, 122], farmland: [240, 216, 108], steppe: [206, 202, 158], savanna: [224, 198, 104], desert: [250, 218, 150],
  badlands: [226, 150, 104], jungle: [114, 174, 92], woodland: [160, 190, 130], wetland: [146, 196, 180], moor: [200, 170, 196], tundra: [198, 208, 204],
  snow: [250, 252, 254], rock: [196, 184, 170], ash: [148, 138, 136], shore: [240, 224, 176]
};

// The colours a country can be (TINTS in atlas.js).
const TINT = {
  red: [191, 67, 55], orange: [204, 114, 34], gold: [172, 138, 18], green: [74, 133, 55], teal: [35, 132, 122],
  blue: [58, 105, 176], violet: [122, 80, 166], rose: [179, 65, 118], brown: [124, 84, 54], grey: [106, 107, 115]
};

function canvas(w, h, bg) {
  const px = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) { px[i * 3] = bg[0]; px[i * 3 + 1] = bg[1]; px[i * 3 + 2] = bg[2]; }
  const put = (x, y, c, a) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const o = (y * w + x) * 3;
    if (a == null || a >= 1) { px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; return; }
    for (let ch = 0; ch < 3; ch++) px[o + ch] = Math.round(px[o + ch] * (1 - a) + c[ch] * a);
  };
  // A filled area, in pixels: its rings (one inside another is a hole). c is a colour, or gives
  // the colour at x, y.
  const fill = (rings, c, a) => {
    const of = typeof c === 'function' ? c : () => c;
    let y0 = Infinity, y1 = -Infinity;
    for (const ring of rings) for (const p of ring) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(h - 1, Math.ceil(y1)); y++) {
      const yy = y + 0.5, xs = [];
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const p = ring[i], q = ring[j];
          if ((p[1] <= yy) !== (q[1] <= yy)) xs.push(p[0] + (yy - p[1]) / (q[1] - p[1]) * (q[0] - p[0]));
        }
      }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(w - 1, Math.floor(xs[k + 1] - 0.5)); x++) put(x, y, of(x, y), a);
      }
    }
  };
  // A line through points, in pixels: width (a half-width of 0 is one pixel), and dash, a
  // pattern of on and off lengths.
  const stroke = (pts, c, half, dash, a) => {
    let run = 0;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], len = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(len * 1.5));
      if (p[0] < -50 && q[0] < -50 || p[0] > w + 50 && q[0] > w + 50 || p[1] < -50 && q[1] < -50 || p[1] > h + 50 && q[1] > h + 50) { run += len; continue; }
      for (let k = 0; k <= n; k++) {
        const d = run + (len * k) / n;
        if (dash && (d % (dash[0] + dash[1])) > dash[0]) continue;
        const x = Math.round(p[0] + ((q[0] - p[0]) * k) / n), y = Math.round(p[1] + ((q[1] - p[1]) * k) / n);
        for (let dy = -half; dy <= half; dy++) for (let dx = -half; dx <= half; dx++) put(x + dx, y + dy, c, a);
      }
      run += len;
    }
  };
  const dot = (x, y, r, c) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + r) put(Math.round(x) + dx, Math.round(y) + dy, c);
  };
  // Words, with a pale edge round each letter so they read over anything. x, y is the top left.
  const write = (text, x, y, c) => {
    const s = writable(text);
    for (const pass of [0, 1]) {
      for (let i = 0; i < s.length; i++) {
        const g = FONT[s[i]];
        if (!g) continue;
        for (let r = 0; r < 7; r++) for (let col = 0; col < 5; col++) {
          if (!g[r][col]) continue;
          const px0 = x + i * ADVANCE + col * GLYPH, py0 = y + r * GLYPH;
          if (pass === 0) { for (let dy = -1; dy <= GLYPH; dy++) for (let dx = -1; dx <= GLYPH; dx++) put(px0 + dx, py0 + dy, INK.halo, 0.85); } else for (let dy = 0; dy < GLYPH; dy++) for (let dx = 0; dx < GLYPH; dx++) put(px0 + dx, py0 + dy, c);
        }
      }
    }
  };
  return { w, h, px, put, fill, stroke, dot, write };
}

// The PNG for an RGB picture.
function png(w, h, px) {
  const table = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (buf) => { let c = -1; for (const b of buf) c = table[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4), sum = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    len.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, sum]);
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) px.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8; head[9] = 2; // 8 bits a channel, RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// The places for a name along a line: on it, or just under or over it, near its middle.
const onLine = (pts, w, h) => [0.5, 0.35, 0.65].flatMap((f, i) => [[0, 0], [h / 2 + 4, 0.5], [-h / 2 - 4, 0.6]]
  .map(([dy, cost], j) => ({ key: i + '/' + j, at: L.along(pts, f), dx: 0, dy, w, h, cost: cost + i })));

/* ---------- The picture ---------- */

// A picture of a world's map: { png, keys (a Map from a land's id to its number on the picture,
// for lands with no name of their own), W (the map as inked, atlas.js), ground (its ground,
// ground.js, or null with no land), woods (what its forests are made of, likewise) }. o: { world, shapes, pins, notes, pages
// (a Map from page id to { title }), width (in pixels) }.
function picture(o) {
  const world = o.world, frame = frameOf(world), B = frame.bounds;
  const width = o.width || (frame.form === 'globe' ? 1200 : 800);
  const sc = width / (B.x1 - B.x0), height = Math.round((B.y1 - B.y0) * sc);
  const look = Space.LOOKS[world && world.look];
  const ground = look && look.base ? hex(look.base[0]) : INK.sea;
  const cv = canvas(width, height, ground);
  const P = (p) => [(p[0] - B.x0) * sc, (p[1] - B.y0) * sc];
  const on = (x) => (x.world || 'home') === world.id;
  const shapes = o.shapes.filter((x) => on(x) && x.level !== 'city' && x.pts.length > (x.kind === 'town' ? 0 : 1));
  const W = Atlas.world(shapes, null, world || {}), G = Ground.ground(W, world);
  // How far lines (or an area's rings) are moved to be drawn: not at all, and on a globe a world
  // round as well where they run over the map's edge. And they themselves, in pixels.
  const turns = (lines) => {
    const bb = L.bbox(lines.flat()), by = [0];
    if (frame.wrap && bb[2] > B.x1) by.push(-frame.wrap);
    if (frame.wrap && bb[0] < B.x0) by.push(frame.wrap);
    return by;
  };
  const moved = (lines, dx) => lines.map((pts) => pts.map((p) => P([p[0] + dx, p[1]]))), copies = (lines) => turns(lines).map((dx) => moved(lines, dx));
  const area = (pts) => Math.abs(L.area(pts));
  const bySize = (a, b) => area(b.sh.pts) - area(a.sh.pts);
  const wash = (g, ...ink) => { for (const c of copies(g.rings || [g.poly])) cv.fill(c, ...ink); };
  const edge = (g, ...ink) => { for (const c of copies(g.rings || [g.poly])) for (const r of c) cv.stroke(r.concat([r[0]]), ...ink); };
  const line = (pts, ...ink) => { for (const [c] of copies([pts])) cv.stroke(c, ...ink); };

  // The colour of the ground at a pixel, for land that's drawn moved by dx.
  const paint = G && G.paint(GROUND), cell = G && (G.box[2] - G.box[0]) / G.nx, now = [0, 0, 0];
  const groundAt = (dx) => (x, y) => {
    const i = Math.floor(((x + 0.5) / sc + B.x0 - dx - G.box[0]) / cell), j = Math.floor(((y + 0.5) / sc + B.y0 - G.box[1]) / cell), k = (j * G.nx + i) * 4;
    if (i < 0 || j < 0 || i >= G.nx || j >= G.ny || !paint.data[k + 3]) return INK.land;
    for (let c = 0; c < 3; c++) now[c] = paint.data[k + c];
    return now;
  };

  // The ground: lands, then lakes, then forests and marshes washed over them.
  const lands = W.lands.slice().sort(bySize);
  for (const g of lands) for (const dx of turns([g.poly])) cv.fill(moved([g.poly], dx), groundAt(dx));
  for (const g of W.lakes) wash(g, INK.lake);
  for (const g of W.forests) wash(g, INK.forest, 0.45);
  for (const g of W.marshes) wash(g, INK.marsh, 0.45);
  for (const c of W.coasts.list) line(c.closed ? c.pts.concat([c.pts[0]]) : c.pts, INK.coast, 0);
  for (const g of W.lakes) edge(g, INK.coast, 0);
  for (const g of W.countries) wash(g, TINT[g.tint], 0.16);
  for (const g of W.regions) edge(g, INK.region, 1, [6, 5]);
  for (const g of W.countries) edge(g, TINT[g.tint], 1);
  // Lines.
  for (const g of W.pencils) line(g.closed ? g.pts.concat([g.pts[0]]) : g.pts, INK.pencil, 0, [3, 3]);
  for (const g of W.borders) line(g.pts, INK.border, 1, [8, 5]);
  for (const g of W.roads) line(g.pts, INK.road, 0, [5, 3]);
  for (const g of W.tunnels) line(g.pts, INK.town, 1, [3, 5]);
  for (const g of W.rivers) { wash(g, INK.river); line(g.pts, INK.river, g.sh.gen ? 0 : 1); if (g.dug) line(g.pts, INK.halo, 0); }
  for (const g of W.lanes) for (const pts of g.parts) line(pts, INK.river, 0, [8, 6]);
  for (const tw of W.towns) if (tw.ring) for (const c of copies(tw.rings)) { cv.fill(c, INK.city, 0.6); for (const r of c) cv.stroke(r.concat([r[0]]), INK.town, 0); }
  for (const g of W.mountains) line(g.line, INK.mountains, 2);
  // The grid, faintly over it all.
  const gx = frame.grid.x.map((v) => P(frame.toMap([v, 0]))[0]), gy = frame.grid.y.map((v) => P(frame.toMap([0, v]))[1]);
  for (let i = 0; i < gx.length; i++) cv.stroke([[gx[i], 0], [gx[i], height]], INK.grid, 0, frame.grid.x[i] === 0 ? null : [2, 4], 0.45);
  for (let i = 0; i < gy.length; i++) cv.stroke([[0, gy[i]], [width, gy[i]]], INK.grid, 0, frame.grid.y[i] === 0 ? null : [2, 4], 0.45);
  // Towns, landmarks, pins and notes.
  for (const tw of W.towns) { const c = P(tw.c); cv.dot(c[0], c[1], 5, INK.halo); cv.dot(c[0], c[1], 3, INK.town); }
  for (const m of W.landmarks) {
    const c = P(m.c).map(Math.round);
    for (const [up, down, ink] of [[7, 5, INK.halo], [5, 4, INK.town]]) for (let d = -up; d <= down; d++) for (let e = -Math.floor((d + up) / 2); e <= Math.floor((d + up) / 2); e++) cv.put(c[0] + e, c[1] + d, ink);
  }
  const pins = (o.pins || []).filter(on).filter((q) => o.pages.has(q.page)), notes = (o.notes || []).filter(on);
  for (const q of pins) {
    const c = P(q.at);
    for (let d = 0; d <= 5; d++) for (let e = -(5 - d); e <= 5 - d; e++) { cv.put(Math.round(c[0]) + e, Math.round(c[1]) - d, INK.pin); cv.put(Math.round(c[0]) + e, Math.round(c[1]) + d, INK.pin); }
  }
  for (const n of notes) {
    const c = P(n.at);
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) cv.put(Math.round(c[0]) + dx, Math.round(c[1]) + dy, Math.abs(dx) === 4 || Math.abs(dy) === 4 ? INK.word : INK.note);
  }

  // Words, each where it covers no other, laid out as they are on the map itself (names.js).
  // There's no zooming in here, so the name of an area too small for it goes beside it (but a
  // region's or a country's doesn't: beside it is another, and it would seem to be that one's).
  const words = [], ox = B.x0 * sc, oy = B.y0 * sc, wide = (t) => t.length * ADVANCE - GLYPH, down = LINE + 4;
  const say = (id, text, rank, ink, places) => {
    const t = writable(text);
    if (!t) return;
    const spots = Names.forms(t, wide).flatMap((f) => places(f.w, f.lines * down - 4).map((sp) => {
      // (over a globe's edge, it's a world round)
      const round = !frame.wrap ? 0 : sp.at[0] > B.x1 ? -frame.wrap : sp.at[0] < B.x0 ? frame.wrap : 0;
      return Object.assign(sp, { text: f.text, key: sp.key + '/' + f.lines, cost: sp.cost + (f.lines - 1) * 1.2, at: [sp.at[0] + round, sp.at[1]] });
    })).filter((sp) => Math.abs(sp.at[0] * sc + sp.dx - ox - width / 2) < (width - sp.w) / 2 - 1 && Math.abs(sp.at[1] * sc + sp.dy - oy - height / 2) < (height - sp.h) / 2 - 1);
    words.push({ id, rank, ink, spots });
  };
  const nameOf = (sh) => (Atlas.ownName(sh) || (sh.page && o.pages.has(sh.page)) ? Atlas.nameOf(sh, o.pages) : '');
  const within = (g) => { const st = Names.stretches(g); return (w, h) => Names.inArea(st, sc, w, h, g.sh.kind !== 'region' && g.sh.kind !== 'country'); };
  for (const tw of W.towns) say(tw.id, nameOf(tw.sh), tw.ring ? 95 : 90, INK.word, (w, h) => Names.beside(tw.c, w, h, 5));
  for (const m of W.landmarks) say(m.id, nameOf(m.sh), 75, INK.word, (w, h) => Names.beside(m.c, w, h, 6));
  for (const q of pins) say(q.id, o.pages.get(q.page).title, 80, INK.pin, (w, h) => Names.beside(q.at, w, h, 6));
  const unnamed = lands.filter((g) => !nameOf(g.sh) && area(g.sh.pts) * sc * sc > 900);
  unnamed.forEach((g, i) => say(g.sh.id, '#' + (i + 1), 70, INK.key, within(g)));
  for (const g of lands) say(g.sh.id, nameOf(g.sh), 70, INK.word, within(g));
  for (const g of W.countries) say(g.sh.id, nameOf(g.sh), 65, TINT[g.tint].map((v) => Math.round(v * 0.72)), within(g));
  for (const g of W.regions) say(g.sh.id, nameOf(g.sh), 60, INK.region, within(g));
  for (const g of W.terrains) say(g.sh.id, nameOf(g.sh), 55, INK.word, within(g));
  for (const g of W.lakes) say(g.sh.id, nameOf(g.sh), 50, INK.word, (w, h) => Names.byLake(g, sc, w, h));
  for (const g of W.forests.concat(W.marshes)) say(g.sh.id, nameOf(g.sh), 40, INK.word, within(g));
  for (const g of W.mountains) say(g.sh.id, nameOf(g.sh), 30, INK.mountains, (w, h) => Names.byRange(g, sc, w, h, 3));
  // (a river in pieces is named once, on the longest)
  for (const g of W.rivers) if (!W.rivers.some((x) => x.sh === g.sh && x.to - x.from > g.to - g.from)) say(g.sh.id, nameOf(g.sh), 20, INK.river, (w, h) => onLine(g.pts, w, h));
  for (const g of W.lanes) say(g.sh.id, nameOf(g.sh), 15, INK.river, (w, h) => onLine(g.parts.reduce((p, q) => (q.length > p.length ? q : p)), w, h));
  for (const g of W.roads.concat(W.tunnels, W.borders)) say(g.sh.id, nameOf(g.sh), 10, INK.word, (w, h) => onLine(g.pts, w, h));
  const block = (at, r, of) => ({ box: [at[0] * sc - r, at[1] * sc - r, at[0] * sc + r, at[1] * sc + r], of });
  const placed = Names.lay(words, { k: sc, blocks: W.towns.concat(W.landmarks).map((x) => block(x.c, 5, x.id)).concat(pins.map((q) => block(q.at, 5, q.id)), notes.map((n) => block(n.at, 4, n.id))) });
  // The lands with no name are numbered in order, those there was room to number.
  const keys = new Map();
  for (const g of unnamed) if (placed.has(g.sh.id)) keys.set(g.sh.id, keys.size + 1);
  for (const { id, ink } of words) {
    if (!placed.has(id)) continue;
    const { spot, box } = placed.get(id), mid = (box[0] + box[2]) / 2 - ox;
    (keys.has(id) ? '#' + keys.get(id) : spot.text).split('\n').forEach((t, i) => cv.write(t, Math.round(mid - wide(t) / 2), Math.round(box[1] - oy + i * down), ink));
  }
  // The grid's numbers, along the top and down the left.
  const fits = (x, y, wd) => x >= 1 && y >= 1 && x + wd <= width - 1 && y + LINE <= height - 1 && ![...placed.values()].some(({ box: r }) => x + ox < r[2] + 4 && x + ox + wd + 4 > r[0] && y + oy < r[3] + 3 && y + oy + LINE + 3 > r[1]);
  for (let i = 0; i < gx.length; i++) { const t = frame.label(frame.grid.x[i], 'x'); const wd = writable(t).length * ADVANCE; if (fits(gx[i] - wd / 2, 4, wd)) cv.write(t, Math.round(gx[i] - wd / 2), 4, INK.grid); }
  for (let i = 0; i < gy.length; i++) { const t = frame.label(frame.grid.y[i], 'y'); if (fits(4, gy[i] - LINE - 3, writable(t).length * ADVANCE)) cv.write(t, 4, Math.round(gy[i] - LINE - 3), INK.grid); }
  return { png: png(width, height, cv.px), keys, width, height, W, ground: G, woods: Ground.woods(W, world) };
}

module.exports = { frameOf, picture, writable };
