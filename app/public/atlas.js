/*
  Writing Planning Tool: the map, worked out.

  Plain functions for the map that neither save nor draw anything, so the map page
  (window.Atlas), the server and the tests in app/tests (through require()) all use the same
  code: the kinds of shape you can sketch, how each sketch is inked, what's at a point of the
  map, and the way along its roads.

  Every shape is grown from your pencil line by a small random generator. Its seed comes from
  the shape's id and version, so the same sketch always gives the same map, until you ask for
  another version (which counts the version up by one). A line wanders between the points you
  drew, as a real river or road does. Then each is fitted to what's round it: rivers end at the
  water, roads in the middle of a town, areas reach the coast they were drawn up to, go by the
  borders you drew and share the ground out between them (areas.js), a mountain stands under a
  town that's on its range, and a city's outline loses the slips of the pencil (untangle in mend.js),
  with any road drawn along it going round outside. Its streets are laid out by layCity, and made to
  go together with each other and the water by streets.js. Once it's drawn, any line can be put right by drawing over a part of it
  (redraw, below, and mend.js).

  What's drawn on it: lands and lakes, and on them mountains, rivers, roads, forests, marshes and
  patches of ground (terrain); regions, each a stretch of the land itself (a valley, a great wood),
  and countries, each who rules it, lying over whatever is there; and towns, cities and landmarks
  (places.js), which are places with a picture and no streets.

  The plate is a sheet 1,000 units wide: x runs from 0 to 1,000 across, y down the page from
  about -260 to 880 (BOUNDS). A globe's map is the whole world unrolled, so it's wider: x from
  about -640 to 1,640 (GLOBE), with a pole all along its top edge and the other along its bottom,
  and its two sides the same line round the back. A town's street map is drawn in the same units at a
  much closer zoom: a town is usually 5 to 15 units across, a city as big as the outline it was
  drawn with (SIZES), and a house is about one unit wide.

  The shapes, as saved in library/map/map.json:
    { id, kind, name, pts, closed, level, town, amount, ver, canon, page, from, until, gen,
      sketch, by, terrain, market, tint, mark, trees, redrawn, ... }
  kind is one of KINDS. pts is the sketch, [[x, y], ...]. level is world (the whole map) or
  city (drawn on a street map: town is the id of the town or city it's of). amount (0 to 1) is
  the slider, whose meaning depends on the kind. page links the shape to a wiki page, whose
  title is then its name. from and until are the first and last years it's on the map (null for always).
  gen is set when the map made the shape itself (terrain.js): 'world' for a world it generated,
  or the id of the land it grew with, or of the town whose own building it is (one you've named: its pts
  are where it stands, and the town's laid out as if it weren't there). A land made realistic keeps the sketch it was grown from
  in sketch, and its pts are the coast grown from it. by is who drew the shape when it wasn't
  you: 'claude' for Claude, through the connector (connector.js), and null otherwise. terrain is
  the kind of ground (one of GROUNDS) of a patch of terrain, or the one you gave another area;
  null for what its name or the climate there makes it (ground.js). market is where the middle of
  a city is, [x, y], when it was made from a town (that's where the town was), and null for the map
  to choose. tint is the colour you gave a country (one of TINTS), and null for the
  map to choose. mark is what a landmark or a building is (one of MARKS, or of BUILDINGS), and
  null for what its name says; and for a town or a city, what stands in the middle of it (one of
  BUILDINGS, or square for an open one), and null for the map to choose (heartIn). trees is what a
  forest is made of (one of TREES), and null for what its name says or grows there. sewers is whether a
  town has them, and null for what its size makes likely (drained). redrawn is
  what you've put right of its line since you drew it (redraw), one stroke after another, each with
  px, how big a pixel of the screen was then. For a line, a coast or a shore it's { from, strokes }:
  from is the sketch before that (or, when it's inked, the line as it was shown), the strokes are
  { pts, over, tail } (mend.js), and pts is the sketch with all of them in it. For an area that's
  settled on the ground (SETTLED) it's { strokes }, { pts, gone, at, add } each: the new part of its
  edge and the old (mends in areas.js), or no gone and pts a loop round what's cut off it or added to
  it; and its own pts is still the sketch as it was.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./areas.js'), require('./places.js'), require('./mend.js'), require('./sites.js'), require('./streets.js'), require('./trees.js'), require('./water.js'), require('./under.js'), require('./scars.js'));
  else root.Atlas = factory(root.Areas, root.Places, root.Mend, root.Sites, root.Streets, root.Trees, root.Water, root.Under, root.Scars);
})(typeof self !== 'undefined' ? self : this, function (areas, places, mend, sites, streets, trees, water, underground, scarring) {
  /* ---------- Geometry ---------- */

  const L = {};
  // A heap: things put in with how far each is (put(far, what)) are taken out the nearest first (take(): [far, what]).
  L.heap = () => {
    const list = [];
    return {
      size: () => list.length,
      put(far, what) {
        const it = [far, what];
        let i = list.length;
        list.push(it);
        while (i > 0) { const up = (i - 1) >> 1; if (list[up][0] <= far) break; list[i] = list[up]; i = up; }
        list[i] = it;
      },
      take() {
        const top = list[0], last = list.pop();
        if (!list.length) return top;
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= list.length) break;
          if (c + 1 < list.length && list[c + 1][0] < list[c][0]) c++;
          if (list[c][0] >= last[0]) break;
          list[i] = list[c];
          i = c;
        }
        list[i] = last;
        return top;
      }
    };
  };
  // A small random number generator: the same seed always gives the same numbers.
  L.rng = (seed) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  // A number for a piece of text (FNV-1a), used as a seed.
  L.hash = (str) => {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  };
  L.lerp = (a, b, t) => a + (b - a) * t;
  L.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  L.smooth = (e0, e1, x) => { const t = L.clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  L.dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  L.segDist = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  L.lineDist = (p, pts, closed) => {
    let d = Infinity;
    const n = pts.length;
    for (let i = 0; i < n - 1; i++) { const e = L.segDist(p, pts[i], pts[i + 1]); if (e < d) d = e; }
    if (closed && n > 2) d = Math.min(d, L.segDist(p, pts[n - 1], pts[0]));
    return d;
  };
  // The nearest point on a line: { d, p, i } (i is the segment it's on).
  L.nearest = (p, pts) => {
    let best = { d: Infinity, p: pts[0], i: 0 };
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      const t = L.clamp(l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0, 0, 1);
      const q = [a[0] + t * dx, a[1] + t * dy], d = L.dist(p, q);
      if (d < best.d) best = { d, p: q, i };
    }
    return best;
  };
  L.inPoly = (p, pts) => {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  };
  // The same for a ring that's asked about many times: (p) => whether p is in it. Its edges are
  // sorted into bands by height, so that only those level with a point are gone through.
  L.inRing = (pts) => {
    const n = pts.length, [x0, y0, x1, y1] = L.bbox(pts), H = Math.max(1, Math.min(2048, n >> 2)), k = H / (y1 - y0 || 1), at = (y) => Math.max(0, Math.min(H - 1, Math.floor((y - y0) * k))), bands = Array.from({ length: H }, () => []);
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const a = at(Math.min(pts[i][1], pts[j][1])), b = at(Math.max(pts[i][1], pts[j][1]));
      for (let h = a; h <= b; h++) bands[h].push(i);
    }
    return (p) => {
      if (p[0] < x0 || p[0] > x1 || p[1] < y0 || p[1] > y1) return false;
      let c = false;
      for (const i of bands[at(p[1])]) {
        const a = pts[i], b = pts[i ? i - 1 : n - 1];
        if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
      }
      return c;
    };
  };
  // Whether a point is in the outline of something inked, which stays as it is once it's made.
  const rings = new WeakMap(), isIn = L.isIn = (p, ring) => {
    if (ring.length < 40) return L.inPoly(p, ring);
    let has = rings.get(ring);
    if (!has) rings.set(ring, (has = L.inRing(ring)));
    return has(p);
  };
  // How many times a ring goes round a point: above 0 when it goes the way that makes its area more than 0.
  L.turns = (p, pts) => {
    let w = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[j], b = pts[i];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) w += b[1] > a[1] ? 1 : -1;
    }
    return w;
  };
  L.area = (pts) => { let s = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1]; return s / 2; };
  L.centroid = (pts) => { let x = 0, y = 0; for (const p of pts) { x += p[0]; y += p[1]; } return [x / pts.length, y / pts.length]; };
  L.bbox = (pts) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const p of pts) { if (p[0] < a) a = p[0]; if (p[1] < b) b = p[1]; if (p[0] > c) c = p[0]; if (p[1] > d) d = p[1]; }
    return [a, b, c, d];
  };
  L.inBB = (p, bb, pad) => p[0] >= bb[0] - pad && p[0] <= bb[2] + pad && p[1] >= bb[1] - pad && p[1] <= bb[3] + pad;
  // How far along the line each point is.
  L.cum = (pts) => { const out = [0]; for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + L.dist(pts[i - 1], pts[i])); return out; };
  L.idxAt = (cum, u) => { let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < u) lo = m + 1; else hi = m; } return lo; };
  // A smooth curve through the points, a point about every step units.
  L.catmull = (pts, closed, step) => {
    const n = pts.length;
    if (n < 3) return pts.map((p) => p.slice());
    const get = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
    const out = [], segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
      const m = Math.max(1, Math.ceil(L.dist(p1, p2) / step));
      for (let j = 0; j < m; j++) {
        const t = j / m, t2 = t * t, t3 = t2 * t;
        const f = (k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3);
        out.push([f(0), f(1)]);
      }
    }
    if (!closed) out.push(pts[n - 1].slice());
    return out;
  };
  // A curve through points that aren't evenly spaced, which keeps close to the straight way from
  // each to the next (a centripetal Catmull-Rom curve). It has the points themselves in it, and
  // more between them, about step(a, b) units apart from a to b.
  L.curve = (pts, step) => {
    const line = pts.filter((p, i) => !i || L.dist(p, pts[i - 1]) > 1e-6), n = line.length, out = [];
    const past = (a, b) => [2 * a[0] - b[0], 2 * a[1] - b[1]]; // (the ends run on straight)
    for (let i = 0; i < n - 1; i++) {
      const p1 = line[i], p2 = line[i + 1], p0 = i ? line[i - 1] : past(p1, p2), p3 = i < n - 2 ? line[i + 2] : past(p2, p1);
      const a = Math.sqrt(L.dist(p0, p1)), b = Math.sqrt(L.dist(p1, p2)), c = Math.sqrt(L.dist(p2, p3)), m = Math.max(1, Math.ceil(b * b / step(p1, p2)));
      out.push(p1);
      for (let j = 1; j < m; j++) {
        const t = j / m, f = (k) => {
          const d = p2[k] - p1[k], m1 = d + b * ((p1[k] - p0[k]) / a - (p2[k] - p0[k]) / (a + b)), m2 = d + b * ((p3[k] - p2[k]) / c - (p3[k] - p1[k]) / (b + c));
          return ((m1 + m2 - 2 * d) * t + 3 * d - 2 * m1 - m2) * t * t + m1 * t + p1[k];
        };
        out.push([f(0), f(1)]);
      }
    }
    if (n) out.push(line[n - 1]);
    return out;
  };
  // The same line with its points evenly spaced, step units apart.
  L.resample = (pts, step, closed) => {
    if (pts.length < 2) return pts.map((p) => p.slice());
    const src = closed ? pts.concat([pts[0]]) : pts;
    const out = [src[0].slice()];
    let acc = 0;
    for (let i = 0; i < src.length - 1; i++) {
      const a = src[i], b = src[i + 1], len = L.dist(a, b);
      if (!len) continue;
      let pos = step - acc;
      while (pos <= len) { out.push([a[0] + (b[0] - a[0]) * pos / len, a[1] + (b[1] - a[1]) * pos / len]); pos += step; }
      acc = len - (pos - step);
    }
    if (closed) { if (out.length > 2 && L.dist(out[out.length - 1], out[0]) < step * 0.5) out.pop(); }
    else { const e = src[src.length - 1]; if (L.dist(out[out.length - 1], e) < step * 0.3 && out.length > 1) out[out.length - 1] = e.slice(); else out.push(e.slice()); }
    return out;
  };
  // Rounds off corners.
  L.chaikin = (pts, closed) => {
    const n = pts.length, out = closed ? [] : [pts[0]], segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (!closed) out.push(pts[n - 1]);
    return out;
  };
  // A ragged version of a line: each stretch is bent at its middle, and each half again, until
  // the pieces are shorter than minLen. live(p) says where it's worth the trouble.
  L.roughen = (pts, closed, rough, minLen, rnd, live) => {
    const out = [], n = pts.length, segs = closed ? n : n - 1;
    const sub = (a, b, depth) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      const r = rnd() - 0.5;
      if (len < minLen || depth > 8) return;
      const off = r * len * rough;
      const m = [(a[0] + b[0]) / 2 - dy / len * off, (a[1] + b[1]) / 2 + dx / len * off];
      sub(a, m, depth + 1); out.push(m); sub(m, b, depth + 1);
    };
    for (let i = 0; i < segs; i++) { const a = pts[i], b = pts[(i + 1) % n]; out.push(a); if (!live || live(a) || live(b)) sub(a, b, 0); }
    if (!closed) out.push(pts[n - 1]);
    return out;
  };
  L.f1 = (v) => Math.round(v * 10) / 10;
  L.f2 = (v) => Math.round(v * 100) / 100;
  // An SVG path through the points.
  L.pathOf = (pts, closed, fmt) => {
    if (!pts || pts.length < 2) return '';
    const f = fmt || L.f1;
    let d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
    for (let i = 1; i < pts.length; i++) d += 'L' + f(pts[i][0]) + ' ' + f(pts[i][1]);
    return closed ? d + 'Z' : d;
  };
  // The same as a smooth curve that rounds the points off, so it has no corners however close it's
  // seen (for lines whose points are close together).
  L.curveOf = (pts, closed, fmt) => {
    const n = pts ? pts.length : 0, f = fmt || L.f2;
    if (n < 3) return L.pathOf(pts, closed, f);
    const mid = (a, b) => f((a[0] + b[0]) / 2) + ' ' + f((a[1] + b[1]) / 2), at = (p) => f(p[0]) + ' ' + f(p[1]);
    if (closed) {
      let d = 'M' + mid(pts[n - 1], pts[0]);
      for (let i = 0; i < n; i++) d += 'Q' + at(pts[i]) + ' ' + mid(pts[i], pts[(i + 1) % n]);
      return d + 'Z';
    }
    let d = 'M' + at(pts[0]);
    for (let i = 1; i < n - 1; i++) d += 'Q' + at(pts[i]) + ' ' + (i < n - 2 ? mid(pts[i], pts[i + 1]) : at(pts[n - 1]));
    return d;
  };
  L.circ = (p, r, f) => {
    f = f || L.f2;
    return 'M' + f(p[0] - r) + ' ' + f(p[1]) + 'a' + f(r) + ' ' + f(r) + ' 0 1 0 ' + f(2 * r) + ' 0a' + f(r) + ' ' + f(r) + ' 0 1 0 ' + f(-2 * r) + ' 0Z';
  };
  // The corners of a w by h rectangle centred on c, turned by ang.
  L.rect = (c, w, h, ang) => {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map((q) => [c[0] + q[0] * ca - q[1] * sa, c[1] + q[0] * sa + q[1] * ca]);
  };
  // Where two segments cross, or null.
  L.segX = (a, b, c, d) => {
    const r1 = b[0] - a[0], r2 = b[1] - a[1], s1 = d[0] - c[0], s2 = d[1] - c[1];
    const den = r1 * s2 - r2 * s1;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((c[0] - a[0]) * s2 - (c[1] - a[1]) * s1) / den, u = ((c[0] - a[0]) * r2 - (c[1] - a[1]) * r1) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + t * r1, a[1] + t * r2] : null;
  };
  // One drawing (a tree, a tuft of reeds) placed at x, y, scaled by s. ax, ay is its foot.
  L.glyph = (g, ax, ay, x, y, s) => {
    let d = '';
    for (const c of g) {
      if (c[0] === 'Z') { d += 'Z'; continue; }
      d += c[0];
      for (let i = 1; i < c.length; i += 2) d += (i > 1 ? ' ' : '') + L.f1(x + (c[i] - ax) * s) + ' ' + L.f1(y + (c[i + 1] - ay) * s);
    }
    return d;
  };
  // Little houses, and a tower, for a city on the world map (their feet at 10, 10).
  L.HOUSES = [
    [['M', 3, 10], ['L', 3, 5.6], ['L', 5.6, 2.8], ['L', 8.2, 5.6], ['L', 8.2, 10], ['Z'], ['M', 8.2, 5.6], ['L', 5.6, 2.8], ['L', 14.4, 2.8], ['L', 17, 5.6], ['L', 17, 10], ['L', 8.2, 10], ['Z'], ['M', 8.2, 5.6], ['L', 17, 5.6]],
    [['M', 11.8, 10], ['L', 11.8, 5.6], ['L', 14.4, 2.8], ['L', 17, 5.6], ['L', 17, 10], ['Z'], ['M', 3, 10], ['L', 3, 5.6], ['L', 5.6, 2.8], ['L', 14.4, 2.8], ['L', 11.8, 5.6], ['L', 11.8, 10], ['Z'], ['M', 3, 5.6], ['L', 11.8, 5.6]],
    [['M', 7, 10], ['L', 7, 1], ['L', 10, -3.6], ['L', 13, 1], ['L', 13, 10], ['Z'], ['M', 7, 1], ['L', 13, 1]]
  ];
  const { lineOf, indexOf, linesOf, settle, reachOf } = areas(L);
  const { MARKS, BUILDINGS, standing, boxRound, fitted, markNamed, buildingNamed } = places(L);
  const Line = mend(L);
  const { seat, fore, yard, around: goRound, web, crowd, crown, grove } = sites(L);
  const { parts: pieces, wayAt, alongside, apart, widest, over, parapets, harbour } = streets(L);
  const { TREES, INKS, DRAWN, treeNamed, woodOf, mixOf, inOrder } = trees(L);
  const { WIDE, BEND, dig, locksOn, sail, afloat, lane: laneOf, shipAt } = water(L);
  const { WIDTHS, sewers, stairs } = underground(L);
  const { scars: scarsOn, LOW, TOP } = scarring(L), SCARS = { LOW, TOP };
  // A hipped roof seen from above, on a box (its middle q, w long and dep deep, turned by ang, its
  // corners k): { lines (a ridge along its length, and a hip from each corner to the nearer end of
  // that), dark (its sides away from the light, which comes from the top left as it does on the
  // mountains) }, as lists of points.
  L.LIGHT = [-0.6, -0.8];
  L.hipped = (q, w, dep, ang, k) => {
    const long = w >= dep, half = Math.abs(w - dep) / 2, ux = long ? Math.cos(ang) : -Math.sin(ang), uy = long ? Math.sin(ang) : Math.cos(ang);
    const e1 = [q[0] - ux * half, q[1] - uy * half], e2 = [q[0] + ux * half, q[1] + uy * half], end = (p) => ((p[0] - q[0]) * ux + (p[1] - q[1]) * uy < 0 ? e1 : e2);
    const lines = (half > 0.01 ? [[e1, e2]] : []).concat(k.map((p) => [p, end(p)])), side = L.area(k) < 0 ? -1 : 1, dark = [];
    k.forEach((a, i) => {
      const b = k[(i + 1) % k.length], l = L.dist(a, b) || 1;
      if (((b[1] - a[1]) * L.LIGHT[0] - (b[0] - a[0]) * L.LIGHT[1]) / l * side > -0.2) return;
      dark.push(end(a) === end(b) ? [a, b, end(b)] : [a, b, end(b), end(a)]);
    });
    return { lines, dark };
  };
  L.TUFT = [['M', 2, 9], ['L', 18, 9], ['M', 6, 9], ['L', 4, 3], ['M', 10, 9], ['L', 10, 2], ['M', 14, 9], ['L', 16, 3]];

  /* ---------- Noise ---------- */

  const GRAD = new Int8Array([1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1]);
  // Simplex noise in three dimensions (after Stefan Gustavson), shuffled by the seed: smooth
  // rises and hollows about a unit apart, from about -1 to 1.
  L.noise3 = (seed) => {
    const rnd = L.rng(seed), p = new Uint8Array(256), perm = new Uint8Array(512), pm = new Uint8Array(512);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = p[i]; p[i] = p[j]; p[j] = t; }
    for (let i = 0; i < 512; i++) { perm[i] = p[i & 255]; pm[i] = (perm[i] % 12) * 3; }
    const F3 = 1 / 3, G3 = 1 / 6;
    return (x, y, z) => {
      const s = (x + y + z) * F3, i = Math.floor(x + s), j = Math.floor(y + s), k = Math.floor(z + s);
      const t = (i + j + k) * G3, x0 = x - i + t, y0 = y - j + t, z0 = z - k + t;
      let i1, j1, k1, i2, j2, k2;
      if (x0 >= y0) {
        if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
        else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
        else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
      } else if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
      else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
      else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
      const ii = i & 255, jj = j & 255, kk = k & 255;
      let n = 0, tt, g, a, b, c;
      tt = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
      if (tt > 0) { g = pm[ii + perm[jj + perm[kk]]]; tt *= tt; n += tt * tt * (GRAD[g] * x0 + GRAD[g + 1] * y0 + GRAD[g + 2] * z0); }
      a = x0 - i1 + G3; b = y0 - j1 + G3; c = z0 - k1 + G3; tt = 0.6 - a * a - b * b - c * c;
      if (tt > 0) { g = pm[ii + i1 + perm[jj + j1 + perm[kk + k1]]]; tt *= tt; n += tt * tt * (GRAD[g] * a + GRAD[g + 1] * b + GRAD[g + 2] * c); }
      a = x0 - i2 + 2 * G3; b = y0 - j2 + 2 * G3; c = z0 - k2 + 2 * G3; tt = 0.6 - a * a - b * b - c * c;
      if (tt > 0) { g = pm[ii + i2 + perm[jj + j2 + perm[kk + k2]]]; tt *= tt; n += tt * tt * (GRAD[g] * a + GRAD[g + 1] * b + GRAD[g + 2] * c); }
      a = x0 - 1 + 3 * G3; b = y0 - 1 + 3 * G3; c = z0 - 1 + 3 * G3; tt = 0.6 - a * a - b * b - c * c;
      if (tt > 0) { g = pm[ii + 1 + perm[jj + 1 + perm[kk + 1]]]; tt *= tt; n += tt * tt * (GRAD[g] * a + GRAD[g + 1] * b + GRAD[g + 2] * c); }
      return 32 * n;
    };
  };
  // Fractal noise: several sizes of the same noise, each half the size of the one before and
  // gain as strong.
  L.fbm = (N, x, y, z, oct, gain) => {
    let a = 1, f = 1, s = 0, w = 0;
    for (let o = 0; o < oct; o++) { s += a * N(x * f + o * 17.1, y * f - o * 9.7, z * f + o * 5.3); w += a; a *= gain || 0.5; f *= 2.03; }
    return s / w;
  };

  /* ---------- On a grid ---------- */

  // Box blur, r points each way, a few times over (the grid's edges count once).
  L.blur = (f, nx, ny, r, times) => {
    const a = Float32Array.from(f), b = new Float32Array(f.length);
    for (let t = 0; t < times; t++) {
      for (let j = 0; j < ny; j++) {
        const row = j * nx;
        for (let i = 0; i < nx; i++) {
          let s = 0, c = 0;
          for (let d = -r; d <= r; d++) { const q = i + d; if (q >= 0 && q < nx) { s += a[row + q]; c++; } }
          b[row + i] = s / c;
        }
      }
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < ny; j++) {
          let s = 0, c = 0;
          for (let d = -r; d <= r; d++) { const q = j + d; if (q >= 0 && q < ny) { s += b[q * nx + i]; c++; } }
          a[j * nx + i] = s / c;
        }
      }
    }
    return a;
  };

  // Marks the points of a grid g ({ x0, y0, nx, ny, step }) that are inside a ring, row by row
  // where its edges cross: sets them to v (1 when not given) in out, a value a point.
  L.fillRing = (ring, g, out, v) => {
    const n = ring.length, rows = [], Y = (j) => g.y0 + j * g.step, mark = v == null ? 1 : v;
    for (let a = 0, b = n - 1; a < n; b = a++) {
      const p = ring[a], q = ring[b], lo = Math.min(p[1], q[1]), hi = Math.max(p[1], q[1]);
      if (lo === hi) continue;
      let j = Math.max(0, Math.floor((lo - g.y0) / g.step));
      while (Y(j) < lo) j++;
      for (; j < g.ny && Y(j) < hi; j++) (rows[j] || (rows[j] = [])).push(p[0] + (Y(j) - p[1]) / (q[1] - p[1]) * (q[0] - p[0]));
    }
    rows.forEach((xs, j) => {
      xs.sort((s, t) => s - t);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - g.x0) / g.step)), i1 = Math.min(g.nx - 1, Math.floor((xs[k + 1] - g.x0) / g.step));
        for (let i = i0; i <= i1; i++) out[j * g.nx + i] = mark;
      }
    });
    return out;
  };

  // How far each point of a grid is from the nearest point where mask differs from its own, in
  // grid steps (a two-pass chamfer distance).
  L.distance = (mask, nx, ny) => {
    const D = new Float32Array(nx * ny).fill(1e9), R2 = Math.SQRT2;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i, m = mask[k];
        if ((i > 0 && mask[k - 1] !== m) || (i < nx - 1 && mask[k + 1] !== m) || (j > 0 && mask[k - nx] !== m) || (j < ny - 1 && mask[k + nx] !== m)) D[k] = 0.5;
      }
    }
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        let d = D[k];
        if (i > 0) d = Math.min(d, D[k - 1] + 1);
        if (j > 0) { d = Math.min(d, D[k - nx] + 1); if (i > 0) d = Math.min(d, D[k - nx - 1] + R2); if (i < nx - 1) d = Math.min(d, D[k - nx + 1] + R2); }
        D[k] = d;
      }
    }
    for (let j = ny - 1; j >= 0; j--) {
      for (let i = nx - 1; i >= 0; i--) {
        const k = j * nx + i;
        let d = D[k];
        if (i < nx - 1) d = Math.min(d, D[k + 1] + 1);
        if (j < ny - 1) { d = Math.min(d, D[k + nx] + 1); if (i < nx - 1) d = Math.min(d, D[k + nx + 1] + R2); if (i > 0) d = Math.min(d, D[k + nx - 1] + R2); }
        D[k] = d;
      }
    }
    return D;
  };

  // Where f rises above t on a grid g ({ x0, y0, nx, ny, step }), as rings of map points
  // (marching squares): [pts, area] for each, area above 0 for a ring round the outside of a
  // patch and below 0 for one round a hole in it. Beyond the grid counts as below t, so every
  // ring closes.
  L.contours = (f, g, t) => {
    const W = g.nx + 2, H = g.ny + 2, v = new Float32Array(W * H).fill(t - 1);
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) v[(j + 1) * W + i + 1] = f[j * g.nx + i];
    const X = (i) => g.x0 + (i - 1) * g.step, Y = (j) => g.y0 + (j - 1) * g.step;
    const pos = new Map(), next = new Map();
    // The point where an edge crosses t: horizontal edges have even ids, vertical ones odd.
    const cross = (id) => {
      let p = pos.get(id);
      if (p) return p;
      const e = id >> 1, i = e % W, j = (e - i) / W, a = v[e];
      const b = v[id & 1 ? e + W : e + 1], u = L.clamp((t - a) / (b - a), 0.001, 0.999);
      p = id & 1 ? [X(i), Y(j) + u * g.step] : [X(i) + u * g.step, Y(j)];
      pos.set(id, p);
      return p;
    };
    for (let j = 0; j < H - 1; j++) {
      for (let i = 0; i < W - 1; i++) {
        const k = j * W + i, a = v[k] > t, b = v[k + 1] > t, c = v[k + W + 1] > t, d = v[k + W] > t;
        const cs = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0);
        if (cs === 0 || cs === 15) continue;
        const T = k * 2, Rt = (k + 1) * 2 + 1, B = (k + W) * 2, Lf = k * 2 + 1;
        const mid = (v[k] + v[k + 1] + v[k + W + 1] + v[k + W]) / 4 > t;
        // Each piece runs with the patch on its right (on the page, y down), from edge to edge.
        let segs;
        switch (cs) {
          case 1: segs = [Lf, B]; break;
          case 2: segs = [B, Rt]; break;
          case 3: segs = [Lf, Rt]; break;
          case 4: segs = [Rt, T]; break;
          case 5: segs = mid ? [Lf, T, Rt, B] : [Rt, T, Lf, B]; break;
          case 6: segs = [B, T]; break;
          case 7: segs = [Lf, T]; break;
          case 8: segs = [T, Lf]; break;
          case 9: segs = [T, B]; break;
          case 10: segs = mid ? [T, Rt, B, Lf] : [T, Lf, B, Rt]; break;
          case 11: segs = [T, Rt]; break;
          case 12: segs = [Rt, Lf]; break;
          case 13: segs = [Rt, B]; break;
          default: segs = [B, Lf];
        }
        for (let q = 0; q < segs.length; q += 2) { cross(segs[q]); cross(segs[q + 1]); next.set(segs[q], segs[q + 1]); }
      }
    }
    const out = [], seen = new Set();
    for (const start of next.keys()) {
      if (seen.has(start)) continue;
      const pts = [];
      let id = start;
      while (id !== undefined && !seen.has(id)) { seen.add(id); pts.push(pos.get(id)); id = next.get(id); }
      if (id === start && pts.length > 2) out.push([pts, L.area(pts)]);
    }
    return out;
  };

  // Fewer points, keeping a line within eps of where it was (Ramer-Douglas-Peucker).
  L.simplify = (pts, eps, closed) => {
    if (pts.length < 5) return pts.map((p) => p.slice());
    if (closed) {
      let far = 1, fd = -1;
      for (let i = 1; i < pts.length; i++) { const d = L.dist(pts[0], pts[i]); if (d > fd) { fd = d; far = i; } }
      const a = L.rdp(pts.slice(0, far + 1), eps), b = L.rdp(pts.slice(far).concat([pts[0]]), eps);
      return a.slice(0, -1).concat(b.slice(0, -1));
    }
    return L.rdp(pts, eps);
  };
  // A line made of straight stretches, with a corner wherever it strays more than eps from one: a
  // wall, a street. It has a point at each corner, and one about every step units between them.
  L.straight = (pts, eps, step, closed) => {
    const at = L.simplify(pts, eps, closed);
    // (where a ring happens to begin is no corner, unless it turns there)
    if (closed) for (let i = at.length - 1; i >= 0 && at.length > 4; i--) if (L.segDist(at[i], at[(i + at.length - 1) % at.length], at[(i + 1) % at.length]) < eps * 0.5) at.splice(i, 1);
    const out = [];
    for (let i = 0; i < at.length - (closed ? 0 : 1); i++) {
      const a = at[i], b = at[(i + 1) % at.length], n = Math.max(1, Math.round(L.dist(a, b) / step));
      for (let j = 0; j < n; j++) out.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
    }
    if (!closed) out.push(at[at.length - 1]);
    return out;
  };
  // Where a line (closely spaced points) turns a corner: which of its points.
  L.cornersOf = (pts) => {
    const out = [], turn = (i) => { const a = pts[i - 2], b = pts[i], c = pts[i + 2], d = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])); return Math.min(d, 6.2832 - d); };
    for (let i = 2, last = 0; i < pts.length - 2; i++) {
      const t = turn(i);
      if (t < 0.16) { last = 0; continue; }
      if (last) { if (t > last) { out[out.length - 1] = i; last = t; } } else { out.push(i); last = t; }
    }
    return out;
  };
  L.rdp = (pts, eps) => {
    const n = pts.length, keep = new Uint8Array(n), stack = [[0, n - 1]];
    keep[0] = keep[n - 1] = 1;
    while (stack.length) {
      const [a, b] = stack.pop();
      let far = -1, fd = eps;
      for (let i = a + 1; i < b; i++) { const d = L.segDist(pts[i], pts[a], pts[b]); if (d > fd) { fd = d; far = i; } }
      if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
    }
    const out = [];
    for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i].slice());
    return out;
  };

  /* ---------- What can be drawn ---------- */

  // Every kind of shape: its name, its icon (a 24 by 24 path), what its slider means ('' for
  // no slider), where it's drawn (world, city or any) and whether it's an area (a closed loop),
  // a line, or either (a wall can ring a district or run along a street).
  const KINDS = {
    land: { name: 'Land', icon: 'M5 16c-2-4 1-9 6-9 3 0 3-2 6-2s4 4 2 7 0 5-4 6-8 2-10-2z', amount: 'How ragged the shore', level: 'world', shape: 'area' },
    forest: { name: 'Forest', icon: 'M12 21v-4M7 14c-3-4 0-9 5-9s8 5 5 9c-2 2-8 2-10 0z', amount: 'How dense', level: 'world', shape: 'area' },
    marsh: { name: 'Marsh', icon: 'M3 18h18M7 18l-2-6M12 18V10M17 18l2-6', amount: 'How dense', level: 'world', shape: 'area' },
    lake: { name: 'Lake', icon: 'M4 12c0-4 4-7 8-7s8 3 8 7-4 7-8 7-8-3-8-7zM8 12h3M13 14h3', amount: 'How ragged the shore', level: 'world', shape: 'area' },
    town: { name: 'Town', icon: 'M4 20V11l4-3 4 3v9M12 20V8l4-3 4 3v12M3 20h18', amount: 'How crowded', level: 'world', shape: 'area' },
    city: { name: 'City', icon: 'M3 20v-8l3-2.5L9 12v8M9 20V7l3-4 3 4v13M15 20v-9l3-2.5 3 2.5v9M2 20h20', amount: 'How crowded', level: 'world', shape: 'area' },
    landmark: { name: 'Landmark', icon: 'M8 20V9l4-5 4 5v11M5.5 20h13M10.5 20v-4h3v4', amount: 'How big', level: 'world', shape: 'area' },
    region: { name: 'Region', icon: 'M5 6l6-2 8 4-1 9-9 3-5-6z', amount: '', level: 'world', shape: 'area' },
    country: { name: 'Country', icon: 'M6 21V4M6 5c4-2.4 7 2 12 0v8c-5 2-8-2.4-12 0', amount: '', level: 'world', shape: 'area' },
    terrain: { name: 'Terrain', icon: 'M2 17c3-1 5-7 8-7s5 6 12 7M10 10c0 3 1 5 3 7M4 7h4M15 5h5', amount: '', level: 'world', shape: 'area' },
    mountains: { name: 'Mountains', icon: 'M2 19l6-11 4 6 3-4 7 9z', amount: 'How tall', level: 'world', shape: 'line' },
    river: { name: 'River', icon: 'M4 4c4 3-2 6 2 9s6 2 6 7M14 4c2 2 0 4 2 6', amount: 'How winding', level: 'world', shape: 'line' },
    waterway: { name: 'Waterway', icon: 'M7 3v18M17 3v18M7 10l5-3.500 5 3.500M7 17l5-3.500 5 3.500', amount: '', level: 'world', shape: 'line' },
    road: { name: 'Road', icon: 'M8 3l-3 18M16 3l3 18M12 5v3M12 11v3M12 17v3', amount: 'How winding', level: 'world', shape: 'line' },
    tunnel: { name: 'Tunnel', icon: 'M3 20V13a9 9 0 0 1 18 0v7zM8 20v-6a4 4 0 0 1 8 0v6', amount: '', level: 'any', shape: 'line' },
    shipping: { name: 'Shipping lane', icon: 'M4 15h16l-3 4H7zM12 15V4M12 5l6 7h-6M12 7l-5 5h5M2 21.500h3M9 21.500h3M16 21.500h3', amount: '', level: 'world', shape: 'line' },
    border: { name: 'Border', icon: 'M3 18c4-1 5-6 8-8s5-1 9-4M3 21h2M8 21h2', amount: 'How winding', level: 'world', shape: 'line' },
    district: { name: 'District', icon: 'M4 6h16v12H4zM4 12h16M12 6v12', amount: '', level: 'city', shape: 'area' },
    building: { name: 'Building', icon: 'M4 20V10l8-5 8 5v10zM9.500 20v-6h5v6M8 10.500h8', amount: '', level: 'city', shape: 'area' },
    square: { name: 'Square', icon: 'M6 6h12v12H6zM10 10h4v4h-4z', amount: '', level: 'city', shape: 'area' },
    garden: { name: 'Garden', icon: 'M12 20v-5M8 12a4 4 0 1 1 8 0a4 4 0 1 1-8 0M5 20h14', amount: '', level: 'city', shape: 'area' },
    wall: { name: 'Wall', icon: 'M3 18V9h3v2h3V9h3v2h3V9h3v2h3v7z', amount: '', level: 'city', shape: 'either' },
    street: { name: 'Street', icon: 'M6 21L18 3M3 15h18', amount: '', level: 'city', shape: 'line' },
    canal: { name: 'Canal', icon: 'M3 8c3 2 6-2 9 0s6 2 9 0M3 16c3 2 6-2 9 0s6 2 9 0', amount: '', level: 'city', shape: 'line' },
    sewer: { name: 'Sewer', icon: 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM4.500 14c2.500 1.600 5-1.600 7.500 0s5 1.600 7.500 0M8 7.500v3M12 6.500v4M16 7.500v3', amount: '', level: 'city', shape: 'line' },
    pencil: { name: 'Pencil sketch', icon: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3', amount: '', level: 'any', shape: 'either' }
  };
  // What a finished sketch can become, by where it was drawn and whether its loop was closed.
  const CHOICES = {
    world: { area: ['land', 'terrain', 'forest', 'marsh', 'lake', 'town', 'city', 'landmark', 'region', 'country'], line: ['mountains', 'river', 'waterway', 'road', 'tunnel', 'shipping', 'border'] },
    city: { area: ['district', 'building', 'garden', 'wall'], line: ['street', 'wall', 'canal', 'sewer', 'tunnel'] }
  };
  // The kinds of ground (ground.js): what terrain is, and what another area can be given.
  // Each has its name, and the words in a place's name that say it's that.
  const GROUNDS = {
    plains: { name: 'Plains', words: 'plain|plains|prairie|prairies|grassland|grasslands|pasture|pastures|downs' },
    meadow: { name: 'Meadows', words: 'meadow|meadows|flower|flowers|garden|gardens|blossom|blossoms|bloom|petals|roses' },
    farmland: { name: 'Farmland', words: 'farm|farms|farmland|farmlands|field|fields|acre|acres|orchard|orchards|vineyard|vineyards|wheat|harvest' },
    steppe: { name: 'Steppe', words: 'steppe|steppes' },
    savanna: { name: 'Savanna', words: 'savanna|savannas|savannah' },
    desert: { name: 'Desert', words: 'desert|deserts|dune|dunes|sand|sands|sandsea|dust|wastes|wasteland|wastelands' },
    badlands: { name: 'Badlands', words: 'badlands|canyon|canyons|mesa|mesas|gulch' },
    jungle: { name: 'Jungle', words: 'jungle|jungles|rainforest|rainforests' },
    woodland: { name: 'Woodland', words: 'forest|forests|[a-z]*woods?|woodland|woodlands|grove|groves' },
    wetland: { name: 'Wetland', words: 'marsh|marshes|marshlands|swamp|swamps|bog|bogs|fen|fens|bayou|mire' },
    moor: { name: 'Moor', words: 'moor|moors|moorland|moorlands|heath|heather' },
    tundra: { name: 'Tundra', words: 'tundra|taiga' },
    snow: { name: 'Snow', words: 'snow|snows|snowy|ice|icy|frost|frozen|winter|glacier|glaciers' },
    rock: { name: 'Bare rock', words: 'rock|rocks|crag|crags|barrens|stones' },
    ash: { name: 'Ash', words: 'ash|ashes|ashen|cinder|cinders|lava|volcano|volcanic|ember|embers|scorched' }
  };
  // The kinds of shape that have ground of their own: terrain always, the others if given it.
  const GROUNDED = ['terrain', 'region', 'country', 'land', 'forest', 'marsh'];
  // The ground a place's name says it has, or null. (A name can say two: the frozen plains are
  // snow, and the fields of roses meadows. These are looked for in this order.)
  const SAID = ['snow', 'ash', 'desert', 'badlands', 'jungle', 'savanna', 'steppe', 'tundra', 'moor', 'wetland', 'woodland', 'meadow', 'farmland', 'rock', 'plains']
    .map((id) => [id, new RegExp('\\b(' + GROUNDS[id].words + ')\\b', 'i')]);
  const groundNamed = (name) => { const hit = name && SAID.find(([, re]) => re.test(name)); return hit ? hit[0] : null; };
  // The colours a country can be drawn in, as they go round (one that's given none gets one that's
  // unlike its neighbours': tintsOf), and two plainer ones.
  const TINTS = { red: 'Red', orange: 'Orange', gold: 'Gold', green: 'Green', teal: 'Teal', blue: 'Blue', violet: 'Violet', rose: 'Rose', brown: 'Brown', grey: 'Grey' };
  // Whether a kind is always a closed loop (true), never (false), or as drawn (null).
  const closedFor = (kind) => (KINDS[kind].shape === 'area' ? true : KINDS[kind].shape === 'line' ? false : null);

  const BOUNDS = { x0: -60, x1: 1060, y0: -260, y1: 880 }; // where the view can go
  const HOME = { x: 500, y: 310, z: 1 };                       // the whole map
  const MAX_ZOOM = 900; // (a house fills the view)

  // A house's roof (its corners k, w wide and dep deep, turned by ang), as SVG paths: [its lines, its
  // sides away from the light].
  function roofOf(q, w, dep, ang, k, f) {
    const { lines, dark } = L.hipped(q, w, dep, ang, k);
    return [lines.map((l) => L.pathOf(l, false, f)).join(''), dark.map((l) => L.pathOf(l, true, f)).join('')];
  }

  // How far a point is from a river's water: from its nearer bank, below 0 in the water.
  const offWater = (p, rv) => { const q = L.nearest(p, rv.pts); return q.d - Math.max(rv.half[q.i], rv.half[Math.min(q.i + 1, rv.half.length - 1)]); };

  const seedOf = (sh) => L.hash(sh.id + '#' + (sh.ver || 0));
  // A number that stands for a line of points, worked out once for as long as they're about, and
  // what stands for a shape's sketch in a cache key.
  const numbers = new WeakMap();
  const numberOf = (pts) => {
    let n = numbers.get(pts);
    if (n === undefined) {
      n = 2166136261;
      for (const p of pts) for (const v of p) { n = Math.imul(n ^ Math.round(v * 1000), 16777619); n ^= n >>> 15; }
      numbers.set(pts, n >>>= 0);
    }
    return n;
  };
  const drawnAs = (sh) => numberOf(sh.pts).toString(36) + (sh.redrawn ? sh.redrawn.strokes.map((s) => '.' + numberOf(s.pts).toString(36)).join('') : '');
  const amountOf = (sh) => (sh.amount == null ? 0.5 : sh.amount);
  // Points rounded to two decimals, the way they're saved.
  const round = (pts) => pts.map((p) => [L.f2(p[0]), L.f2(p[1])]);

  const OUT = 14; // (how far a city's street map runs on past its edge)
  // Whether a shape is a town of either kind: a round one, or a city.
  const isTown = (sh) => (sh.kind === 'town' || sh.kind === 'city') && sh.level !== 'city';
  // A town: { sh, id, c (its middle, where its roads meet), r (how big it is), bb }. One that's
  // just a town is round, and as big as the ring it was drawn with is on average. A city fills
  // its outline (ring), and its r is that of a round town with as much room. Its middle is where
  // it's kept (market), or else well inside it, where ok(p), if it's given, says it can be.
  // within is the outline it has left, when it has given some of its own up to another (citiesOf),
  // or the one it's known to have; rough is that as it was before it was tidied (cornered).
  // (its walls run straight from corner to corner: bendOf is how far they can stray from the line
  // you drew, for one that has as much ground as that)
  const bendOf = (area) => L.clamp(Math.sqrt(area / Math.PI) * 0.055, 0.2, 1.7);
  // Such a wall or edge, inked: far(line, long) is how far it can stray from the line, which has a
  // point about every fine units, and step(long) how far apart its own points are. A slip of the
  // pencil in a loop, or one that ends past the place it began, is put right first: no wall crosses
  // itself, or runs out and straight back.
  const cornered = (sh, closed, fine, far, step) => {
    const inked = (as) => {
      const first = as(L.catmull(sh.redrawn && sh.redrawn.from || sh.pts, closed, fine)), long = L.cum(closed ? first.concat([first[0]]) : first).pop() || 1, stray = far(first, long), apart = step(long);
      const ink = (pts, s) => (s ? L.straight(L.catmull(pts, false, Math.min(fine, s.px * 4)), Math.min(stray, Math.max(s.px * 5, 0.1)), apart, false) : L.straight(first, stray, apart, closed));
      if (SETTLED.includes(sh.kind)) return { ring: ink(sh.pts), mends: mendsOf(sh, ink) };
      const ring = corrected(sh, closed, ink), tidy = as(ring); // (a stroke laid over it can leave some too)
      return { ring: tidy === ring ? ring : L.straight(tidy, stray, apart, true) };
    };
    let slips = false;
    const got = inked((line) => { const out = neat(line, closed); slips = slips || out !== line; return out; });
    // (rough: what it would be with its slips left in)
    return slips ? Object.assign(got, { rough: inked((line) => line).ring }) : got;
  };
  // A loop round a place, untangled: nowhere in it is narrower than a street with houses on it.
  const neat = (line, closed) => {
    if (!closed || line.length < 12) return line;
    const r = Math.sqrt(Math.abs(L.area(line)) / Math.PI);
    return Line.untangle(line, L.clamp(r * 0.18, 0.3, 3.4), 0.07, L.clamp(r / 40, 0.12, 0.8));
  };
  function townOf(sh, ok, within, rough) {
    if (sh.kind === 'city' && sh.pts.length > 2) {
      const edge = within ? { ring: within, rough } : cornered(sh, true, 1, (line) => bendOf(Math.abs(L.area(line))), (long) => Math.max(0.5, long / 144)), { ring } = edge, bb = L.bbox(ring);
      // (tidying its outline doesn't move its middle)
      const heart = () => { const by = edge.rough || ring, c = heartOf(by, L.bbox(by), ok); return by === ring || L.inPoly(c, ring) ? c : heartOf(ring, bb, ok); };
      return { sh, id: sh.id, c: sh.market && L.inPoly(sh.market, ring) ? sh.market.slice() : heart(), r: L.clamp(Math.sqrt(Math.abs(L.area(ring)) / Math.PI), 2, 150), bb, ring, rough: edge.rough || null };
    }
    const ring = evenRing(sh.pts);
    const c = L.centroid(ring);
    let r = 0;
    for (const p of ring) r += L.dist(p, c);
    r = L.clamp(r / ring.length, 3, 60);
    return { sh, id: sh.id, c, r, bb: [c[0] - r, c[1] - r, c[0] + r, c[1] + r] };
  }
  // Cities that lie over each other, or nearly touch, share the ground out and have one wall between
  // them (as areas do: settle in areas.js). A small one drawn over a big one keeps its outline,
  // and the big one goes round it. cities: [{ sh, id, ring, bb, r }]. For each that has a
  // neighbour, by its id: { ring, shared (the stretches of wall it shares, [{ id, pts }]) }.
  function citiesOf(cities) {
    const out = new Map(), groups = [], far = (t) => L.clamp(t.r * 0.3, 1.5, 5);
    for (const t of cities) {
      const by = groups.filter((g) => g.some((o) => boxesMeet(t.bb, o.bb, far(t) + far(o)) && near2(t.ring, o.ring, Math.min(far(t), far(o)))));
      groups.push([t].concat(...by));
      for (const g of by) groups.splice(groups.indexOf(g), 1);
    }
    for (const group of groups) {
      if (group.length < 2) continue;
      group.sort((p, q) => (p.id < q.id ? -1 : 1));
      const list = group.map((t) => ({ id: t.id, ring: t.ring, bb: t.bb, side: 'any' })), step = L.clamp(Math.min(...group.map((t) => t.r)) / 22, 0.3, 1);
      settle(list, { ground: null, step, reach: (area) => L.clamp(Math.sqrt(area / Math.PI) * 0.3, 1.5, 5), straight: Math.min(...group.map((t) => bendOf(Math.PI * t.r * t.r))) }).forEach((g, i) => { if (g.next.length) out.set(group[i].id, { ring: g.poly, shared: g.shared }); });
    }
    return out;
  }
  // How fine a grid a town's districts settle on: one of a few, so that it's the same grid when the
  // town grows a little.
  const wardStep = (tw) => [0.2, 0.25, 0.32, 0.4, 0.5, 0.64, 0.8].find((s) => s >= tw.r / 40) || 0.8;
  // The districts of a town, settled inside it: each goes out to the wall, to a river or a wall of
  // yours that its edge runs along, and to its neighbours. One drawn inside another is a part of
  // it. list: the districts you drew, and lines what they keep to: [{ pts, closed }]. For each,
  // { rings, poly, bb, front } (as settle in areas.js has them).
  function districtsOf(tw, list, lines, ground) {
    const { c, r } = tw, step = wardStep(tw), out = new Map(), done = [], edge = tw.ring || (r >= 8 ? wallOf(tw) : Array.from({ length: 60 }, (_, i) => [c[0] + Math.cos(i * Math.PI / 30) * r * 1.05, c[1] + Math.sin(i * Math.PI / 30) * r * 1.05]));
    const G = { g: { step: 0, x0: 0, y0: 0 }, onLand: (p) => L.inPoly(p, edge) && (!ground || ground.onLand(p)), shore: () => 1 };
    const boxed = lines.map((l) => { const pts = l.closed ? l.pts.concat([l.pts[0]]) : l.pts; return { pts, bb: L.bbox(pts), guide: true, key: '' }; });
    const all = list.map((sh) => {
      const { ring, mends } = cornered(sh, true, step, () => bendOf(Math.abs(L.area(sh.pts))), () => step);
      return { id: sh.id, ring, bb: boxWith(ring, mends), side: 'land', least: 0, mends };
    });
    for (const tier of tiersOf(all)) {
      const got = settle(tier, { ground: G, shores: indexOf([lineOf(edge, true)], 4), lines: boxed, under: done.flatMap((g) => g.rings), step, reach: (area) => L.clamp(Math.sqrt(area) * 0.22, 0.8, 4), straight: Math.min(...tier.map((l) => bendOf(Math.abs(L.area(l.ring))))) });
      tier.forEach((l, i) => out.set(l, got[i]));
      done.push(...got);
    }
    return all.map((l) => out.get(l));
  }
  // The wall round a town that's big enough for one: a few straight stretches of it.
  function wallOf(tw) {
    const rnd = L.rng((seedOf(tw.sh) ^ 0x5bd1e995) >>> 0), { c, r } = tw, n = 7 + Math.round(r / 4), from = rnd() * 6.283, out = [];
    for (let i = 0; i < n; i++) {
      const th = from + (i + (rnd() - 0.5) * 0.45) / n * 6.2832, j = 1.02 + rnd() * 0.05;
      out.push([c[0] + Math.cos(th) * r * 0.955 * j, c[1] + Math.sin(th) * r * 0.727 * j]);
    }
    return L.straight(out, 0, 0.4, true);
  }
  // A wall you drew, inked: straight from corner to corner, as a town's own is.
  function wallLine(sh) {
    return cornered(sh, sh.closed, 0.5, (line, long) => (sh.closed ? bendOf(Math.abs(L.area(line))) : L.clamp(long * 0.02, 0.2, 1)), () => 0.3).ring;
  }
  // The heart of an outline: deep inside it, and near the middle.
  function heartOf(ring, bb, ok) {
    const mid = L.centroid(ring), step = Math.max(bb[2] - bb[0], bb[3] - bb[1], 0.5) / 34, g = { x0: bb[0] - step, y0: bb[1] - step, step, nx: Math.ceil((bb[2] - bb[0]) / step) + 3, ny: Math.ceil((bb[3] - bb[1]) / step) + 3 };
    const inside = L.fillRing(ring, g, new Uint8Array(g.nx * g.ny)), D = L.distance(inside, g.nx, g.ny);
    let best = null, most = -Infinity;
    for (let k = 0; k < D.length; k++) {
      if (!inside[k]) continue;
      const p = [g.x0 + (k % g.nx) * step, g.y0 + Math.floor(k / g.nx) * step], v = D[k] * step - 0.6 * L.dist(p, mid);
      if (v > most && (!ok || ok(p))) { most = v; best = p; }
    }
    return best || (ok ? heartOf(ring, bb) : mid);
  }
  // How far a point is outside a town: below 0 inside it.
  function offTown(tw, p) {
    if (!tw.ring) return L.dist(p, tw.c) - tw.r;
    const d = L.lineDist(p, tw.ring, true);
    return L.inPoly(p, tw.ring) ? -d : d;
  }
  // The town whose street map a point is on, or null: in among its houses, or on the roads just
  // out of it. A town inside a city comes before the city.
  function townOn(W, p) {
    let best = null, least = Infinity;
    for (const tw of W.towns) {
      const reach = tw.ring ? OUT : tw.r * 1.2, d = L.inBB(p, tw.bb, reach) ? offTown(tw, p) : reach, v = d > 0 ? d : tw.ring ? -1 : -2;
      if (d < reach && v < least) { least = v; best = tw; }
    }
    return best;
  }
  // An outline for a town that's to be a city, about r from its middle: uneven, down to the
  // water where there is any (and a little past it, for a harbour), and short of other towns (but
  // where it's in a city, or beside one, it takes its ground from that: citiesOf).
  function cityRound(W, tw, r) {
    const rnd = L.rng((seedOf(tw.sh) ^ 0x2f1b9c3d) >>> 0), waves = [2, 3, 5].map((n) => [n, rnd() * 6.283, (0.09 + rnd() * 0.08) / Math.sqrt(n)]), out = [], others = W.towns.filter((o) => o.sh.id !== tw.sh.id && !(o.ring && offTown(o, tw.c) < r * 0.5));
    for (let i = 0; i < 32; i++) {
      const th = i / 32 * 6.283, at = (u) => [tw.c[0] + Math.cos(th) * u, tw.c[1] + Math.sin(th) * 0.86 * u];
      let long = r * waves.reduce((m, [n, a, h]) => m + h * Math.sin(n * th + a), 1);
      for (let u = 1.5; u < long; u += 0.5) {
        if (!W.ctx.onLand(at(u))) { long = Math.min(long, u + 1); break; }
        if (others.some((o) => offTown(o, at(u)) < 1.5)) { long = u; break; }
      }
      out.push(at(long));
    }
    return round(out);
  }
  // How big towns and cities can be made: r (townOf), from the smallest to the biggest.
  const SIZES = { town: [3, 14], city: [6, 70] };
  // What changes when a town is made a city, or just a town (kind), or another size (r; with
  // none given, a size to suit): { kind, market, redrawn, pts }. Its middle stays where it is. One
  // that's inside a city, or beside one, is made a neighbour for it, and a smaller one.
  function remade(W, tw, kind, r) {
    const same = tw.sh.kind === kind, drawn = tw.r0 || tw.r;
    const suits = () => Math.min(L.clamp(tw.r * 3, 11, 24), ...W.towns.filter((o) => o.ring && o.id !== tw.id && offTown(o, tw.c) < tw.r * 2).map((o) => Math.max(o.r * 0.7, tw.r * 1.3)));
    const to = L.clamp(r != null ? r : same ? drawn : kind === 'town' ? 4 : suits(), ...SIZES[kind]);
    if (kind === 'town') return { kind, market: null, redrawn: null, pts: ringAt(tw.c, to) };
    const by = to / drawn;
    return { kind, market: round([tw.c])[0], redrawn: null, pts: same ? round(tw.sh.pts.map((p) => [L.lerp(tw.c[0], p[0], by), L.lerp(tw.c[1], p[1], by)])) : cityRound(W, tw, to) };
  }
  const ringAt = (c, r) => round(Array.from({ length: 32 }, (_, i) => [c[0] + Math.cos(i * Math.PI / 16) * r, c[1] + Math.sin(i * Math.PI / 16) * r]));
  // A loop with evenly spaced points (a slowly drawn stretch would otherwise count for more).
  function evenRing(pts) {
    if (pts.length < 3) return pts;
    const len = L.cum(pts.concat([pts[0]])).pop();
    return len > 0 ? L.resample(pts, len / 48, true) : pts;
  }

  // Whether a shape is on the map in a year: 'yes', 'no', or 'ruin' for a town after its last
  // year (its streets are drawn as ruins). With no year, everything is.
  function alive(sh, year) {
    if (year == null) return 'yes';
    if (sh.from != null && year < sh.from) return 'no';
    if (sh.until != null && year > sh.until) return isTown(sh) ? 'ruin' : 'no';
    return 'yes';
  }

  // A shape's name: its wiki page's title when it's linked to one that exists.
  // pages is a Map from page id to { title }.
  const nameOf = (sh, pages) => {
    const p = sh.page && pages && pages.get(sh.page);
    return p ? p.title : sh.name;
  };
  // The name a shape gets when it's given none (which the map doesn't letter), and whether a
  // shape has a name of its own.
  const defaultName = (kind) => (kind === 'pencil' ? 'Pencil sketch' : kind === 'town' ? 'New town' : kind === 'city' ? 'New city' : kind === 'wall' ? 'New wall' : 'Unnamed ' + KINDS[kind].name.toLowerCase());
  const ownName = (sh) => !!sh.name && sh.name !== defaultName(sh.kind);
  // A shape the map grew that hasn't been made part of the story: not named, linked to the
  // wiki, given years, redrawn or made canon. Growing again replaces these.
  const untouched = (sh) => !!sh.gen && !isGiven(sh) && !ownName(sh) && !sh.page && sh.from == null && sh.until == null && !sh.canon && !sh.redrawn && !sh.people && !sh.mods;
  // A shape's own fields, to send it back in a swap (/api/map/swap), keeping its id.
  const fieldsOf = (sh) => ({
    id: sh.id, world: sh.world || 'home', kind: sh.kind, level: sh.level, town: sh.town || null, closed: !!sh.closed, name: sh.name,
    amount: sh.amount, ver: sh.ver || 0, canon: !!sh.canon, page: sh.page || null, from: sh.from == null ? null : sh.from,
    until: sh.until == null ? null : sh.until, created: sh.created, gen: sh.gen || null, sketch: sh.sketch || null, by: sh.by || null, terrain: sh.terrain || null, market: sh.market || null,
    tint: sh.tint || null, mark: sh.mark || null, trees: sh.trees || null, sewers: sh.sewers == null ? null : sh.sewers, people: sh.people || null, mods: sh.mods || null, trade: sh.trade || null, rooms: sh.rooms || null, redrawn: sh.redrawn || null, pts: sh.pts
  });

  /* ---------- What's been redrawn ---------- */

  // A line you've put right is inked as it was before that, and then each stroke you drew over it is
  // inked and laid in its place (mend.js), so all the rest of it stays just where it was. ink(pts,
  // stroke) inks the sketch as it was first, or one of the strokes, which is never closed.
  const corrected = (sh, closed, ink) => (sh.redrawn ? sh.redrawn.strokes.reduce((line, s) => Line.lay(line, closed, s, ink(s.pts, s)), sh.redrawn.inked ? sh.redrawn.from : ink(sh.redrawn.from)) : ink(sh.pts));
  // An area's edge is only settled once its outline's drawn, so what you put right of it is kept as
  // the old line and the new one, and it's given the ground between them, or loses it, as it
  // settles: these are its mends (settle in areas.js), with px. ink(pts, stroke) inks the new line.
  const SETTLED = ['region', 'country', 'terrain', 'forest', 'marsh', 'district'];
  const mendsOf = (sh, ink) => (sh.redrawn && SETTLED.includes(sh.kind) ? sh.redrawn.strokes.map((s) => (s.gone ? { line: ink(s.pts, s), gone: s.gone, at: s.at, add: !!s.add, px: s.px } : { loop: s.pts, at: s.at, px: s.px })) : []);
  const boxWith = (ring, mends) => L.bbox(ring.concat(...mends.flatMap((m) => (m.loop ? [m.loop] : [m.line, m.gone]))));
  const loopOf = (s) => (s.gone ? s.gone.concat(s.pts.slice().reverse()) : s.pts); // (round what a stroke of an area's cuts off it, or adds)
  // The dice for a shape's own line, or for a stroke laid over it.
  const diceOf = (sh, s) => L.rng(s ? (numberOf(s.pts) ^ Math.imul((sh.ver || 0) + 1, 0x9e3779b1)) >>> 0 : seedOf(sh));

  /* ---------- Inking each kind ---------- */

  // A globe's map is the whole world unrolled (space.js): R map units to a radian round MID, with
  // the poles along its top and bottom edges, and its two sides the same line of longitude.
  const R = 363, MID = [500, 310], GLOBE = { x0: MID[0] - Math.PI * R, x1: MID[0] + Math.PI * R, y0: MID[1] - Math.PI * R / 2, y1: MID[1] + Math.PI * R / 2 };
  // On a globe, a coast that comes near a pole goes on over it: land drawn along the top of the
  // map covers the pole, with no strip of sea left there. In the same way lands that come up to
  // both sides of the map at the same height are one land round the back. For each edge: how near a
  // coast has to come, how much of it goes then (what's no further off than far), how far off a
  // point is, how far along the edge (the way the outline of a land runs there, which goes
  // clockwise), and the place beyond it there.
  const BEYOND = 24;
  const POLES = [
    { near: 30, far: 70, off: (p) => p[1] - GLOBE.y0, along: (p) => p[0], beyond: (u) => [u, GLOBE.y0 - BEYOND] },
    { near: 30, far: 70, off: (p) => GLOBE.y1 - p[1], along: (p) => -p[0], beyond: (u) => [-u, GLOBE.y1 + BEYOND] }
  ];
  const SIDES = [
    { near: 14, far: 40, off: (p) => p[0] - GLOBE.x0, along: (p) => -p[1], beyond: (u) => [GLOBE.x0 - BEYOND, -u] },
    { near: 14, far: 40, off: (p) => GLOBE.x1 - p[0], along: (p) => p[1], beyond: (u) => [GLOBE.x1 + BEYOND, u] }
  ];
  // The stretches of a ring that face an edge and come near it: { first, list }, each [a, b] with
  // the places of its ends along the ring, counted from first.
  function facing(ring, e) {
    const n = ring.length, at = ring.map((p) => e.off(p) < e.far), list = [], u = (k) => e.along(ring[(first + k) % n]);
    let first = at.indexOf(false);
    if (first < 0) first = ring.reduce((m, p, i) => (e.along(p) < e.along(ring[m]) ? i : m), 0);
    for (let i = 0; i < n; i++) {
      if (!at[(first + i) % n]) continue;
      let a = i, b = i, close = false;
      for (; i < n && at[(first + i) % n]; i++) { if (u(i) < u(a)) a = i; if (u(i) > u(b)) b = i; close = close || e.off(ring[(first + i) % n]) < e.near; }
      // (a run that goes back the other way is the far side of a thin spit)
      if (close && u(b) - u(a) > 2 && b > a) list.push([a, b]);
    }
    return { first, list };
  }
  // A ring with those stretches taken beyond the edge.
  function taken(ring, e, { first, list }) {
    if (!list.length) return ring;
    const n = ring.length, out = [], p = (k) => ring[(first + k) % n];
    let k = 0;
    for (const [a, b] of list) {
      for (; k <= a; k++) out.push(p(k));
      out.push(e.beyond(e.along(p(a))), e.beyond(e.along(p(b))));
      k = b;
    }
    for (; k < n; k++) out.push(p(k));
    return out;
  }
  const overPoles = (ring) => POLES.reduce((r, e) => taken(r, e, facing(r, e)), ring);
  // The lands of a globe with those that meet round the back taken over the line there.
  function meetRound(lands) {
    const by = SIDES.map((e) => lands.map((g) => (g.bb[0] - GLOBE.x0 < e.near || GLOBE.x1 - g.bb[2] < e.near ? facing(g.poly, e) : { first: 0, list: [] })));
    const span = (g, e, f, [a, b]) => { const n = g.poly.length, y = [a, b].map((k) => g.poly[(f.first + k) % n][1]); return [Math.min(...y), Math.max(...y)]; };
    const spans = by.map((all, s) => all.flatMap((f, i) => f.list.map((r) => span(lands[i], SIDES[s], f, r))));
    return lands.map((g, i) => {
      let ring = g.poly;
      SIDES.forEach((e, s) => {
        const f = facing(ring, e), n = ring.length, at = (k) => ring[(f.first + k) % n][1], list = [];
        for (const r of f.list) {
          const [lo, hi] = span({ poly: ring }, e, f, r), met = spans[1 - s].map(([p, q]) => [Math.max(lo, p), Math.min(hi, q)]).filter(([p, q]) => q - p > 4);
          if (!met.length) continue;
          const p = Math.min(...met.map((m) => m[0])), q = Math.max(...met.map((m) => m[1])), on = (k) => at(k) >= p - 0.01 && at(k) <= q + 0.01;
          let [a, b] = r;
          while (a < b && !on(a)) a++;
          while (b > a && !on(b)) b--;
          if (b > a) list.push([a, b]);
        }
        ring = taken(ring, e, { first: f.first, list });
      });
      return ring === g.poly ? g : Object.assign({}, g, { poly: ring, bb: L.bbox(ring), d: L.pathOf(ring, true), round: true });
    });
  }
  // The shores that show, as { list: [{ pts, closed }], d }: the outline of every land, less what
  // lies inside another land, over a globe's pole, or past its side where lands meet round the back.
  function coastsOf(lands, globe) {
    const list = [];
    for (const g of lands) {
      const by = lands.filter((o) => o !== g && boxesMeet(o.bb, g.bb, 0)), out = globe && (g.round || g.bb[1] <= GLOBE.y0 || g.bb[3] >= GLOBE.y1);
      const off = (p) => p[1] <= GLOBE.y0 || p[1] >= GLOBE.y1 || (g.round && (p[0] <= GLOBE.x0 || p[0] >= GLOBE.x1));
      const hid = (p) => (out && off(p)) || by.some((o) => isIn(p, o.poly)), n = g.poly.length, at = by.length || out ? g.poly.map(hid) : [];
      if (!at.includes(true)) { list.push({ pts: g.poly, closed: true }); continue; }
      const first = at.indexOf(true);
      let line = null;
      // (where it goes under, to within a hair)
      const edge = (p, q) => { let lo = 0, hi = 1; const to = (t) => [L.lerp(p[0], q[0], t), L.lerp(p[1], q[1], t)]; for (let k = 0; k < 9; k++) { const t = (lo + hi) / 2; if (hid(to(t))) hi = t; else lo = t; } return to(lo); };
      for (let i = 1; i <= n; i++) {
        const j = (first + i) % n, k = (first + i - 1) % n, p = g.poly[j], q = g.poly[k];
        if (at[j]) { if (line) { line.push(edge(q, p)); list.push({ pts: line, closed: false }); line = null; } continue; }
        if (!line) line = [edge(p, q)];
        line.push(p);
      }
    }
    return { list, d: list.map((c) => L.pathOf(c.pts, c.closed)).join('') };
  }

  // A coast the map grew (a generated land, or one made realistic: made()) keeps its bays and
  // headlands, and is only roughened finely; a sketched one is smoothed, then made ragged.
  const made = (sh) => !!(sh.gen || sh.sketch);
  function genLand(sh, globe) {
    const a = amountOf(sh), fine = made(sh), step = fine ? L.lerp(3, 6, a) : L.lerp(14, 28, a), live = (p) => p[0] > -760 && p[0] < 1760 && p[1] > -320 && p[1] < 940;
    const pts = corrected(sh, true, (line, s) => {
      const st = s ? Math.min(step, L.clamp(s.px * 10, 1, 14)) : step;
      return L.chaikin(L.roughen(L.resample(L.catmull(line, !s, Math.min(fine ? 2 : 5, st)), st, !s), !s, fine ? L.lerp(0.12, 0.36, a) : L.lerp(0.2, 0.48, a), 1.3, diceOf(sh, s), live), !s);
    });
    if (L.area(pts) < 0) pts.reverse();
    const poly = globe ? overPoles(pts) : pts;
    return { poly, bb: L.bbox(poly), d: L.pathOf(poly, true) };
  }

  function genLake(sh) {
    const a = amountOf(sh), pts = corrected(sh, true, (line, s) => {
      const st = s ? Math.min(L.lerp(5, 10, a), L.clamp(s.px * 8, 0.8, 10)) : L.lerp(5, 10, a);
      return L.chaikin(L.roughen(L.resample(L.catmull(line, !s, Math.min(3, st)), st, !s), !s, L.lerp(0.12, 0.32, a), 0.9, diceOf(sh, s)), !s);
    });
    const c = L.centroid(pts);
    let rm = 0;
    for (const p of pts) rm += L.dist(p, c);
    rm /= pts.length;
    const f = Math.max(0.3, 1 - 3.2 / Math.max(rm, 4));
    const rip = pts.map((p) => [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f]); // (a ripple just inside its shore)
    return { poly: pts, bb: L.bbox(pts), d: L.pathOf(pts, true), rip, c };
  }

  // How a river, a road and a border wander: the sizes of their bends, each [length, height] in
  // map units with the slider in the middle, the biggest first. Rivers swing from side to side,
  // roads bend gently, and borders are ragged.
  const BENDS = {
    river: [[36, 4.2], [15, 1.7], [6.5, 0.62], [2.8, 0.17]],
    road: [[44, 2.2], [18, 0.95], [7.5, 0.3]],
    border: [[32, 3], [13, 1.7], [5.5, 0.85], [2.4, 0.34]]
  };

  // A line made to wander as a real one does: big bends, with smaller ones along them, and
  // smaller ones along those, so it looks like one from far off and close to. bends are the
  // sizes ([length, height], the biggest first), and room(p, high) says how much of a bend that
  // high there's room for at p, from 0 to 1. Its ends stay where they are. least is how close
  // together its points can be.
  function wander(line, bends, rnd, room, least) {
    let pts = line;
    for (const [len, high] of bends) {
      const long = L.cum(pts).pop();
      if (long < len * 0.7 || !high) continue; // (too short to bend that far)
      pts = L.resample(pts, Math.max(len / 7, least), false);
      const cum = L.cum(pts), n = pts.length, end = cum[n - 1], at = [0], by = [0];
      // Where it's furthest out, and how far: mostly to one side and then the other.
      let side = rnd() < 0.5 ? -1 : 1;
      for (let u = len * (0.25 + rnd() * 0.3); u < end - len * 0.2; u += len * (0.34 + rnd() * 0.34)) {
        at.push(u);
        by.push(side * high * (0.35 + rnd() * 0.65));
        if (rnd() < 0.86) side = -side;
      }
      at.push(end);
      by.push(0);
      const out = [pts[0]];
      for (let i = 1, k = 0; i < n - 1; i++) {
        while (k < at.length - 2 && cum[i] > at[k + 1]) k++;
        const t = L.smooth(at[k], at[k + 1], cum[i]), h = L.lerp(by[k], by[k + 1], t) * room(pts[i], high);
        const a = pts[i - 1], b = pts[i + 1], tl = L.dist(a, b) || 1;
        out.push([pts[i][0] - (b[1] - a[1]) / tl * h, pts[i][1] + (b[0] - a[0]) / tl * h]);
      }
      out.push(pts[n - 1]);
      pts = out;
    }
    return pts;
  }

  // A river, road or border: the sketch, wandering. Rivers and roads straighten as they reach a
  // town, and keep to the side of the shore they were drawn on. A long river is wider.
  function genLine(sh, towns, kind, ground) {
    const a = amountOf(sh), len = L.cum(L.resample(L.catmull(sh.pts, false, 3), 2, false)).pop() || 1;
    const room = (p, high) => {
      let m = 1;
      if (ground) m = L.smooth(0.4, high * 2.4 + 0.8, Math.abs(ground.shore(p)));
      if (high > 0.5) for (const tw of towns) if (L.inBB(p, tw.bb, 13)) m *= Math.max(tw.ring ? 0.4 : 0, L.smooth(1, 13, offTown(tw, p))); // (in a city there's room to bend a little)
      return m;
    };
    // (with the slider at 0 it's as it was drawn, and at 1 twice as wild as in the middle)
    // A stroke that puts it right close up wanders only as much as shows there.
    const pts = corrected(sh, false, (line, s) => {
      const k = s ? L.clamp(s.px, 0.05, 1) : 1, base = L.resample(L.catmull(line, false, 3 * k), 2 * k, false), long = L.cum(base).pop() || 1;
      return wander(base, BENDS[kind].map(([l, h]) => [Math.min(l * k, Math.max(long / 2.2, l * k * 0.4)), h * k * a * 2 * Math.min(1, long / (l * k))]), diceOf(sh, s), room, 0.8 * k);
    });
    const res = { pts, bb: L.bbox(pts), len };
    if (kind === 'river') res.w = L.lerp(0.7, 1.9, L.smooth(40, 330, len));
    return res;
  }

  // A line that's been dug: straight reaches with round bends, whatever the ground.
  const dugLine = (sh, eps, bend, step) => corrected(sh, false, (line, s) => {
    const k = s ? L.clamp(s.px, 0.05, 1) : 1;
    return L.resample(dig(L.catmull(line, false, 2 * k), eps * k, bend * k), step * k, false);
  });
  // A waterway: water that's been dug, as wide all along.
  function genWaterway(sh) {
    const pts = dugLine(sh, 1.6, BEND, 1.2);
    return { pts, bb: L.bbox(pts), len: L.cum(pts).pop(), w: WIDE, dug: true };
  }
  // A tunnel, from mouth to mouth: { pts, bb, len, mouths: [{ at, way }] }, way pointing in at each. An
  // end that's near a road goes on to it (to the end of it, if that's as near).
  function genTunnel(sh, roads) {
    let pts = dugLine(sh, 1.2, 4, 1);
    for (let end = 0; end < 2; end++) { // (each end in turn is the first point)
      let to = null, least = JOIN;
      for (const rd of roads) {
        if (!L.inBB(pts[0], rd.bb, JOIN)) continue;
        for (const e of [rd.pts[0], rd.pts[rd.pts.length - 1]]) { const d = L.dist(e, pts[0]) * 0.6; if (d < least) { least = d; to = e; } }
        const q = L.nearest(pts[0], rd.pts);
        if (q.d < least) { least = q.d; to = q.p; }
      }
      const long = L.cum(pts).pop();
      if (to && L.dist(to, pts[pts.length - 1]) > 2 && least < long * 0.5) pts = L.resample([to].concat(pts.filter((p, i) => i === pts.length - 1 || L.dist(p, to) > Math.min(3, long * 0.2) && i > 1)), 1, false);
      pts = pts.slice().reverse();
    }
    return { pts, bb: L.bbox(pts), len: L.cum(pts).pop(), mouths: mouthsOf(pts, 2) };
  }
  // The two ends of a line, and the way in at each.
  const mouthsOf = (pts, by) => [pts, pts.slice().reverse()].map((l) => { const b = l[Math.min(l.length - 1, by)], d = L.dist(l[0], b) || 1; return { at: l[0], way: [(b[0] - l[0][0]) / d, (b[1] - l[0][1]) / d] }; });

  // A river's banks, for one stretch of it on land (courseOf): { half, poly }. half is how far
  // it is from its middle to a bank at each of its points, and poly the water between them. It
  // starts as a trickle and widens all the way to its mouth, which opens out into the sea, and
  // each bank has bays and spits of its own. A waterway's banks were dug, so they're even; where it
  // comes to no other water, it ends in a basin.
  function banksOf(rv, stretch, atSea) {
    const { pts, from, to } = stretch, n = pts.length, cum = L.cum(pts), len = cum[n - 1] || 1, rnd = L.rng(seedOf(rv.sh) ^ 0x2545f491);
    if (rv.dug) {
      const [dry0, dry1] = stretch.dry, half = cum.map((u) => rv.w / 2 * (1 + (dry0 && u < 1.9 ? 0.9 : 0) + (dry1 && len - u < 1.9 ? 0.9 : 0))), side = (s) => pts.map((p, i) => { const [x, y] = wayAt(pts, i, 1); return [p[0] - y * half[i] * s, p[1] + x * half[i] * s]; });
      return { half, poly: side(1).concat(side(-1).reverse()) };
    }
    const w1 = rv.w / 2, w0 = Math.min(0.2, w1 * 0.4);
    const sway = () => { const ws = [[9, 0.13], [4.1, 0.11], [1.9, 0.07]].map(([l, h]) => [l * (0.85 + rnd() * 0.3), h, rnd() * 6.2832]); return (u) => ws.reduce((s, w) => s + w[1] * Math.sin(u / w[0] * 6.2832 + w[2]), 1); };
    const left = sway(), right = sway(), half = new Array(n), A = [], B = [];
    for (let i = 0; i < n; i++) {
      const u = cum[i], h = half[i] = L.lerp(w0, w1, Math.pow(L.lerp(from, to, u / len), 0.7)) * (from === 0 ? L.smooth(-0.6, 3, u) : 1) * (atSea ? 1 + 1.1 * Math.exp((u - len) / 2.2) : 1);
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], tl = L.dist(a, b) || 1, nx = -(b[1] - a[1]) / tl, ny = (b[0] - a[0]) / tl;
      const l = h * left(u), r = h * right(u);
      A.push([p[0] + nx * l, p[1] + ny * l]);
      B.push([p[0] - nx * r, p[1] - ny * r]);
    }
    return { half, poly: L.simplify(A.concat(B.reverse()), 0.02, true) };
  }

  const INTO = 5;   // a road that ends this near a town goes on into it (map units, from the town's edge)
  const ONTO = 5;   // one that ends this near another road goes on to that
  const PASS = 3.5; // and one that goes by this near the middle of a town goes through it
  // How big the open place in the middle of a town is: its radius.
  const marketOf = (r) => 0.9 + r * 0.06;
  const GATE = 0.62; // how far from the middle of a street a wall it goes through stops
  const BESIDE = 2.6; // two roads into a town that run closer together than this run as one
  const OFF_WALL = 1.15; // a road that runs along a city's wall keeps this far from it

  // A road, as it was drawn but run into the middle of the towns it comes to. One that ends in a town, a little short of it or a little past it ends there,
  // and one that goes close by the middle of a town goes through it. { line, hubs, step }: the
  // points its curve goes through, a Map from those in the middle of a town to that town's id,
  // and how closely its curve is drawn (for L.curve; closer round the towns, whose street maps
  // show it large).
  function roadOf(sh, towns, ground) {
    const hubs = new Map(), hub = (tw) => { const p = tw.c.slice(); hubs.set(p, tw.id); return p; };
    let pts = genLine(sh, towns, 'road', ground).pts;
    const len = L.cum(pts).pop();
    for (let end = 0; end < 2; end++) { // (each end in turn is the first point)
      let tw = null, off = INTO;
      for (const t of towns) { const d = L.inBB(pts[0], t.bb, INTO) ? offTown(t, pts[0]) : INTO; if (d < off) { off = d; tw = t; } }
      if (tw) {
        // The points from this end on that are in reach of the town, and where they're nearest
        // its middle. The rest up to there is cut off, unless it's too much of the road for that.
        let n = 1;
        while (n < pts.length && !hubs.has(pts[n]) && offTown(tw, pts[n]) < INTO) n++;
        const q = L.nearest(tw.c, pts.slice(0, n + 1)), past = L.cum(pts.slice(0, q.i + 1).concat([q.p])).pop();
        const there = n < pts.length && hubs.get(pts[n]) === tw.id; // (its other end's here already)
        if (!there && past <= Math.min(8, len / 3)) {
          const near = Math.max(marketOf(tw.r) + 2.5, tw.ring ? q.d + 1 : q.d * 1.4);
          let k = q.i + 1;
          while (k < n && k < pts.length - 1 && L.dist(pts[k], tw.c) < near) k++;
          pts = [hub(tw)].concat(pts.slice(k));
        }
      }
      pts = pts.slice().reverse();
    }
    for (const tw of towns) {
      const q = L.nearest(tw.c, pts);
      if (q.d >= Math.min(tw.r, tw.ring ? Math.max(PASS, tw.r * 0.5) : PASS) || [...hubs.values()].includes(tw.id)) continue;
      const near = (p) => !hubs.has(p) && L.dist(p, tw.c) < Math.max(marketOf(tw.r) + 2.5, q.d * 2);
      let a = q.i, b = q.i + 1;
      while (a > 0 && near(pts[a])) a--;
      while (b < pts.length - 1 && near(pts[b])) b++;
      pts = pts.slice(0, a + 1).concat([hub(tw)], pts.slice(b));
    }
    const close = (p) => towns.some((t) => (t.ring ? L.inBB(p, t.bb, 12) : L.dist(p, t.c) < t.r * 2.2 + 2));
    return { line: pts, hubs, step: (a, b) => (close(a) || close(b) ? 0.5 : 1.5) };
  }

  // Where a road (r: { line, hubs, pts }, as in joinRoads) runs along a city's wall, half under it
  // or in at one place and out again at the next, it goes round outside instead: its line then, or
  // null when it's clear of the wall already.
  function pastWall(r, tw) {
    const { pts } = r, inn = Math.min(3.5, tw.r * 0.3), deep = pts.map((p) => (L.inBB(p, tw.bb, OFF_WALL) ? -offTown(tw, p) : -9)), parts = [];
    const some = (a, b, more) => { for (let i = a; i <= b; i++) if (deep[i] > more) return true; return false; };
    for (let a = 0, b; a < pts.length; a = b + 1) {
      for (b = a; b + 1 < pts.length && deep[a] > -OFF_WALL && deep[b + 1] > -OFF_WALL;) b++;
      if (deep[a] <= -OFF_WALL) continue;
      // From a to b it's in the city, or right by it. If it goes well in, only what's before the
      // last place it comes in at (and after the first it goes out at) is along the wall.
      let i = a, j = b;
      while (i <= b && deep[i] < inn) i++;
      if (i > b) { if (some(a, b, 0.3 - OFF_WALL)) parts.push([a, b]); continue; }
      while (j > i && deep[j] < inn) j--;
      while (i > a && deep[i] > 0) i--;
      while (j < b && deep[j] > 0) j++;
      if (deep[i] <= 0 && some(a, i, 0)) parts.push([a, i]);
      if (deep[j] <= 0 && some(j, b, 0)) parts.push([j, b]);
    }
    const round = parts.length ? goRound(tw.ring, OFF_WALL) : [], n = round.length;
    if (n < 4) return null;
    const at = new Map(pts.map((p, i) => [p, i])), line = [];
    let from = 0, last = null;
    // (its own points up to there, but for any right by where it leaves them)
    const own = (to, next) => { for (const p of r.line) { const i = at.get(p); if (i >= from && i <= to && (r.hubs.has(p) || [last, next].every((q) => !q || L.dist(p, q) > 1))) line.push(p); } };
    for (const [i, j] of parts) {
      const [s, e] = [pts[i], pts[j]].map((p) => round.reduce((m, q, k) => (L.dist(q, p) < L.dist(round[m], p) ? k : m), 0)), mid = pts[(i + j) >> 1];
      const [way] = [1, n - 1].map((on) => { const w = [round[s]]; for (let k = s; k !== e;) { k = (k + on) % n; w.push(round[k]); } return w; }).map((w) => ({ w, cost: L.cum(w).pop() + L.nearest(mid, w).d * 4 })).sort((p, q) => p.cost - q.cost);
      const path = way.w.length > 1 ? L.resample(way.w, L.clamp(L.cum(way.w).pop() / 3, 0.6, 1.8), false) : way.w;
      own(i - 1, path[0]);
      line.push(...path);
      from = j + 1;
      last = path[path.length - 1];
    }
    own(pts.length - 1, null);
    return line.length > 1 ? line : null;
  }

  // The map's roads, from their lines (roadOf), with those that end at another road brought onto
  // it: one that ends a little short of it goes on to it, and one that ends a little past it is
  // cut back. Roads that come into a town side by side run into one before they get there. For
  // each, { pts, bb, len, stops, parts }: stops are the towns it goes into, in order along it, as
  // { id, i } (i is which of its points is in the middle of the town), and parts the stretches of
  // it to draw (all of it, but for any that another road is drawn along).
  function joinRoads(list, towns) {
    const ink = (r) => { r.pts = L.curve(r.line, r.step); r.bb = L.bbox(r.pts); return r; };
    const roads = list.map((g) => ink({ line: g.line.slice(), hubs: g.hubs, step: g.step }));
    // Where the first end of a road should go: { to, k } (k is how many points of its line are
    // left off for it), or null when it's right where it is.
    const meet = (r) => {
      const e = r.pts[0], cum = L.cum(r.pts), most = Math.min(ONTO, cum[cum.length - 1] / 3);
      const by = roads.filter((o) => o !== r && L.inBB(e, o.bb, ONTO));
      for (let i = 0; i < r.pts.length - 1 && cum[i] < most; i++) {
        for (const o of by) for (let j = 0; j < o.pts.length - 1; j++) {
          const x = L.segX(r.pts[i], r.pts[i + 1], o.pts[j], o.pts[j + 1]);
          if (!x || cum[i] + L.dist(r.pts[i], x) > most) continue;
          if (L.dist(e, x) < 0.02) return null;
          let k = 0;
          while (k < r.line.length - 1 && !r.hubs.has(r.line[k]) && (r.pts.indexOf(r.line[k]) <= i || L.dist(r.line[k], x) < 1)) k++;
          return { to: x, k };
        }
      }
      let q = null;
      for (const o of by) { const p = L.nearest(e, o.pts); if (p.d < ONTO && (!q || p.d < q.d)) q = p; }
      if (!q || q.d < 0.02) return null;
      let k = 0;
      while (k < r.line.length - 1 && !r.hubs.has(r.line[k]) && L.dist(r.line[k], q.p) < Math.max(1, q.d * 1.4)) k++;
      return { to: q.p, k };
    };
    // (a road that's moved can leave another that met it a little off, so it's done again)
    const meetAll = () => {
      for (let round = 0, moved = true; moved && round < 3; round++) {
        moved = false;
        for (const r of roads) for (let end = 0; end < 2; end++) {
          const m = r.hubs.has(r.line[0]) ? null : meet(r);
          if (m) { r.line = [m.to].concat(r.line.slice(m.k)); ink(r); moved = true; }
          r.line.reverse();
          r.pts.reverse();
        }
      }
    };
    meetAll();
    let moved = false;
    for (const tw of towns) if (tw.ring) for (const r of roads) {
      const line = boxesMeet(r.bb, tw.bb, OFF_WALL) && pastWall(r, tw);
      if (line) { r.line = line; ink(r); moved = true; }
    }
    if (moved) meetAll();
    // The ways into a town, longest road first: each as its road's points from the middle of the
    // town out. One that runs beside another before it gets there follows it the rest of the way in.
    const drawn = new Map(roads.map((r) => [r, new Set()])); // (the points of each that another's drawn along)
    for (const tw of towns) {
      const ways = [];
      for (const r of roads.slice().sort((p, q) => q.pts.length - p.pts.length)) {
        for (const dir of [1, -1]) {
          const hub = r.pts.findIndex((p) => r.hubs.get(p) === tw.id);
          if (hub < 0) continue;
          const out = dir > 0 ? r.pts.slice(hub) : r.pts.slice(0, hub + 1).reverse(), cum = L.cum(out), clear = marketOf(tw.r) + 1.5;
          if (cum[cum.length - 1] < clear + 2) continue;
          let best = null;
          for (const w of ways) {
            if (w.r === r) continue;
            let last = 0;
            for (let k = 1; k < out.length && cum[k] < tw.r * 2 + 14 && (cum[k] < clear || L.nearest(out[k], w.out).d < BESIDE); k++) last = k;
            if (cum[last] > clear + 1.5 && (!best || last > best.last)) best = { w, last };
          }
          if (!best) { ways.push({ r, out }); continue; }
          // It comes onto the other at a slant, a little nearer the town than where they met.
          const { w, last } = best, q = L.nearest(out[last], w.out), wc = L.cum(w.out), along = Math.max(clear, wc[q.i] + L.dist(w.out[q.i], q.p) - 2.4);
          const shared = w.out.filter((p, i) => i > 0 && wc[i] < along).map((p) => p.slice()), far = new Set(out.slice(last + 1));
          const rest = r.line.filter((p) => far.has(p)), other = new Set(out.slice(1)), before = r.line.filter((p) => !other.has(p));
          const way = [out[0]].concat(shared, dir > 0 ? rest : rest.slice().reverse());
          for (const p of shared.slice(0, -1)) drawn.get(r).add(p);
          r.line = dir > 0 ? before.slice(0, -1).concat(way) : way.reverse().concat(before.slice(1));
          ink(r);
        }
      }
    }
    return roads.map((r) => {
      const along = drawn.get(r), parts = [[]];
      r.pts.forEach((p, i) => {
        const cur = parts[parts.length - 1];
        // (the middle of a town, with a way out on each side, is drawn with whichever has its own)
        if (along.has(p) || (along.size && r.hubs.has(p) && (i === 0 || along.has(r.pts[i - 1])) && (i === r.pts.length - 1 || along.has(r.pts[i + 1])))) { if (cur.length) parts.push([]); } else cur.push(p);
      });
      return { pts: r.pts, bb: r.bb, len: L.cum(r.pts).pop(), stops: r.pts.flatMap((p, i) => (r.hubs.has(p) ? [{ id: r.hubs.get(p), i }] : [])), parts: parts.filter((p) => p.length > 1 && (!along.size || L.cum(p).pop() > 1)) };
    });
  }

  // A forest's trees or a marsh's tufts, in loose rows, kept off water, roads, borders, towns and
  // mountains, and clear of the others already growing there (near: areas of its kind that it may
  // overlap). area is the ground it covers. They stop a little short of the shore, but where that
  // leaves a small wood with none, they go nearer.
  function genPatch(sh, ctx, kind, area, near, peaks) {
    for (const off of [kind === 'forest' ? 3.5 : 3, 1.5]) {
      const items = growthOf(sh, ctx, kind, area, near, peaks, off);
      if (items.length) return Object.assign({}, area, { wash: pathOfRings(area.rings), items });
    }
    return Object.assign({}, area, { wash: pathOfRings(area.rings), items: growthOf(sh, ctx, kind, area, near, peaks, 0) });
  }
  function growthOf(sh, ctx, kind, area, near, peaks, off) {
    const a = amountOf(sh), rnd = L.rng(seedOf(sh));
    const bb = area.bb, forest = kind === 'forest';
    const cw = forest ? L.lerp(24, 11.5, a) : L.lerp(30, 17, a), ch = forest ? cw * 0.82 : cw * 0.62;
    const keep = forest ? L.lerp(0.66, 0.97, a) : L.lerp(0.62, 0.92, a), pad = forest ? 2.5 : 4;
    const taken = (p) => near.some((o) => covers(o, p) || o.items.some((it) => Math.abs(it[0] - p[0]) < cw * 0.7 && Math.abs(it[1] - p[1]) < ch * 0.6));
    const items = [];
    let row = 0;
    for (let y = bb[1] + ch * 0.6; y <= bb[3] + ch * 0.2; y += ch, row++) {
      for (let x = bb[0] + (row % 2 ? cw / 2 : cw * 0.1); x <= bb[2]; x += cw) {
        const jx = (rnd() - 0.5) * cw * 0.5, jy = (rnd() - 0.5) * ch * 0.5, sc = 0.8 + rnd() * 0.4, kp = rnd();
        const p = [x + jx, y + jy];
        if (kp > keep || !covers(area, p) || !ctx.onLand(p) || ctx.shore(p) < off || ctx.blocked(p, pad) || taken(p)) continue;
        // (a tree's crown, above its foot, keeps off the water and the roads too)
        if (forest && (!ctx.onLand([p[0], p[1] - 7]) || !ctx.onLand([p[0], p[1] - 12.5]) || ctx.blocked([p[0], p[1] - 7], 5))) continue;
        if (peaks.some((pk) => onPeak(pk, p, 1.5) || (forest && onPeak(pk, [p[0], p[1] - 7], 3)))) continue;
        items.push([p[0], p[1], sc]);
      }
    }
    return items;
  }

  // A mountain's sides curve in as they rise: how much of its half-width is left v of the way up.
  const flank = (v) => Math.pow(Math.max(0, 1 - v), 1.25);
  // Whether a point is on a mountain as it's drawn at zoom 1, or within pad of it.
  const onPeak = (pk, p, pad) => {
    const v = (pk.at[1] - p[1]) / pk.h;
    return v > -pad / pk.h && v < 1 + pad / pk.h && Math.abs(p[0] - pk.at[0]) < pk.half * flank(L.clamp(v, 0, 1)) + pad;
  };

  // One mountain, as it's drawn by hand, half as wide as half and h high: { line (its outline,
  // from its left foot over the top to its right), shade (its side away from the light, which
  // comes from the west), strokes (the lines that shade it) }, all from the middle of its foot,
  // in map units at zoom 1. No two are the same.
  function peakOf(half, h, rnd) {
    const top = half * (rnd() - 0.5) * 0.34, second = rnd() < 0.6 ? (rnd() < 0.62 ? 1 : -1) : 0, where = 0.4 + rnd() * 0.16;
    // A side, from the top down: [how far out, how far up], both from 0 to 1.
    const side = (d) => {
      const out = [], n = 5 + Math.floor(rnd() * 2);
      for (let i = 1; i < n; i++) {
        const t = (i + (rnd() - 0.5) * 0.5) / n;
        if (d === second && Math.abs(t - where) < 0.17) continue;
        out.push([t, 1 - Math.pow(t, 0.8) + (rnd() - 0.5) * 0.07]);
      }
      if (d === second) { const up = 1 - Math.pow(where, 0.8); out.push([where - 0.1, up - 0.03 - rnd() * 0.05], [where, up + 0.13 + rnd() * 0.09]); }
      return [[0, 1]].concat(out.sort((p, q) => p[0] - q[0]), [[1, 0]]).map(([t, v]) => [L.lerp(top, d * half, t), -v * h]);
    };
    const west = side(-1), east = side(1), ridge = [[top, -h]], lean = (rnd() - 0.4) * 0.3;
    for (let i = 1; i < 6; i++) ridge.push([top + half * (lean * i / 6 + (i % 2 ? 0.075 : -0.035) * (0.6 + rnd() * 0.8)), -h * (1 - (i + (rnd() - 0.5) * 0.4) / 6)]);
    ridge.push([top + half * lean, 0]);
    // Strokes down the shaded side, along the slope: u is how far over from the ridge to the
    // edge, and t how far down.
    const at = (u, t) => { const p = L.along(ridge, t), q = L.along(east, t); return [L.lerp(p[0], q[0], u), L.lerp(p[1], q[1], u)]; };
    const strokes = [[0.24, 0.1, 0.34], [0.5, 0.14, 0.5], [0.76, 0.2, 0.46], [0.4, 0.5, 0.76], [0.7, 0.56, 0.8]].map(([u, from, to]) => {
      const a = from + (rnd() - 0.5) * 0.08, b = to + (rnd() - 0.5) * 0.12;
      return [at(u, a), at(u + (rnd() - 0.5) * 0.08, (a + b) / 2), at(u, b)];
    });
    return { line: west.slice(1).reverse().concat(east), shade: east.concat(ridge.slice(1).reverse()), strokes };
  }

  // Mountains along the line, in two rows: { line, bb, H (how high they are), peaks }, each peak {
  // at (the middle of its foot), half, h, on (where a town is on it, or null) } and how it's drawn
  // (peakOf). They stand where they're drawn whatever else is there: a town or a road among them
  // goes on top. But they keep off the water, moving over a little or making do with being
  // smaller, and off the peaks already there (near). Every range on land has at least one, and a
  // town drawn on a range is on one of its mountains, where the water leaves room for one.
  function genMountains(sh, ctx, near, towns) {
    const a = amountOf(sh), rnd = L.rng(seedOf(sh));
    const line = L.resample(L.catmull(sh.pts, false, 4), 1, false), cum = L.cum(line), len = cum[cum.length - 1];
    const H = L.lerp(17, 36, a), W = 40 * H / 25, band = H * 0.5, peaks = [], tight = [];
    // How much of a peak would be over water: of points all over it, those in the sea or a lake,
    // and the points of rivers behind it (but near its source, a river runs off the mountain).
    const wet = (at, half, h) => {
      let n = 0;
      for (const v of [0, 0.22, 0.46, 0.72, 0.96]) for (const u of [-1, -0.5, 0, 0.5, 1]) if (!ctx.onLand([at[0] + u * half * flank(v), at[1] - v * h])) n++;
      return n + ctx.behind({ at, half, h });
    };
    const crowded = (at, half, h) => near.concat(peaks).some((o) => Math.abs(at[0] - o.at[0]) < 0.42 * (half + o.half) && Math.abs(at[1] - o.at[1]) < 0.17 * (h + o.h));
    for (let row = 0; row < 2; row++) {
      let u = row === 0 ? W * 0.55 : W * 0.05;
      while (u < len || !row && !peaks.length && !tight.length) {
        const i = L.idxAt(cum, Math.min(u, len)), p = line[i], pa = line[Math.max(0, i - 2)], pb = line[Math.min(line.length - 1, i + 2)], tl = L.dist(pa, pb) || 1;
        const tx = (pb[0] - pa[0]) / tl, ty = (pb[1] - pa[1]) / tl, down = tx < 0 ? -1 : 1;
        const size = 0.84 + rnd() * 0.22, off = (row === 0 ? -0.5 : 0.5) * band + (rnd() - 0.5) * band * 0.35, look = Math.floor(rnd() * 4294967296);
        const q = [p[0] - ty * down * off, p[1] + tx * down * off];
        let best = null;
        find: for (const f of [1, 0.84, 0.68, 0.54]) {
          const half = W / 2 * size * f, h = H * size * f;
          for (const [dx, dy] of [[0, 0], [0.22, 0], [-0.22, 0], [0, 0.3], [0, -0.3], [0.4, 0.15], [-0.4, 0.15], [0.4, -0.15], [-0.4, -0.15]]) {
            const at = [q[0] + dx * W, q[1] + dy * H], n = wet(at, half, h);
            if (!best || n < best.n) best = { at, half, h, n, look };
            if (!n) break find;
          }
        }
        if (!best.n && !crowded(best.at, best.half, best.h)) peaks.push(best); else tight.push(best);
        u += W * (1.1 + rnd() * 0.14);
      }
    }
    // A town on the line sits on a mountain: the nearest is moved under it, if none is there yet.
    for (const tw of towns) {
      if (L.lineDist(tw.c, line) > H * 0.42 || near.concat(peaks).some((o) => onPeak(o, tw.c, -2) && tw.c[1] < o.at[1] - o.h * 0.08)) continue;
      const mine = peaks.concat(tight).sort((p, q) => L.dist(p.at, tw.c) - L.dist(q.at, tw.c))[0], others = peaks.filter((o) => o !== mine);
      if (!mine) continue;
      seat: for (const size of [1, 0.84, 0.68, 0.54, 0.42]) {
        const half = W / 2 * size, h = H * size;
        for (const up of [0.3, 0.2, 0.42]) for (const over of [0, -0.18, 0.18, -0.34, 0.34]) {
          const at = [tw.c[0] + over * half, tw.c[1] + up * h];
          if (wet(at, half, h) || others.some((o) => Math.abs(at[0] - o.at[0]) < 0.3 * (half + o.half) && Math.abs(at[1] - o.at[1]) < 0.12 * (h + o.h))) continue;
          peaks.splice(0, peaks.length, ...others, { at, half, h, look: mine.look });
          break seat;
        }
      }
    }
    // (one with no room at all is still there, if it's on land)
    if (!peaks.length) {
      const least = tight.filter((t) => ctx.onLand(t.at)).sort((p, q) => p.n - q.n || q.h - p.h)[0];
      if (least) peaks.push(least);
    }
    const townOn = (k) => { const tw = towns.find((t) => onPeak(k, t.c, -1)); return tw ? tw.c : null; };
    return { line, bb: L.bbox(line), H, peaks: peaks.map((k) => Object.assign({ at: k.at, half: k.half, h: k.h, on: townOn(k) }, peakOf(k.half, k.h, L.rng(k.look)))) };
  }

  // Where two regions meet, their border wanders like one you'd draw as a line. What's at a point
  // of the map is moved a little by noise that's the same for every region of that map (raggedOf),
  // so that they still share it; along a shore (within a few units of one) they're as they were.
  function raggedOf(place) {
    const N = L.noise3(L.hash('borders@' + place));
    return (p, much) => {
      let dx = 0, dy = 0;
      for (const [len, high] of [[24, 2.6], [10, 1.05], [4.4, 0.42]]) { dx += high * N(p[0] / len, p[1] / len, 3.7 + len); dy += high * N(p[0] / len, p[1] / len, 71.3 + len); }
      return [p[0] + dx * much, p[1] + dy * much];
    };
  }

  const pathOfRings = (rings) => rings.map((r) => L.pathOf(r, true)).join('');

  /* ---------- Fitting what's drawn to the ground ---------- */

  // Sketches are quick, and the shore is made ragged after they're drawn, so a river overshoots
  // it or stops short, and areas spill over it and over each other. The map tidies that as it
  // inks them (the sketches stay as they were drawn):
  // - a river ends at the water: what runs out over the sea or a lake is cut off, and an end
  //   that stops just short of a shore, or of another river, is carried on to it;
  // - areas (SETTLED) are settled on the ground, those of a kind together, by areas.js, which says how.
  // Whatever has no land under it at all is left as it was drawn.
  const GROUND = 2;  // the ground is measured on a grid this fine (map units)
  const REACH = 8;   // an end of a river this near a shore is carried on to it
  const JOIN = 10;   // and this near another river, into that
  const PAST = 1.2;  // a river runs this far past the shore line, so its mouth is open

  // The ground under a map's lands and lakes: { onLand(p), shore(p), nearShore(p, reach), shores(),
  // massOf(p), g, S }.
  // onLand(p) is whether p is on land and not in a lake. shore(p) is about how far it is from
  // the nearest shore, above 0 on land and below 0 in the water (S holds it for each point of
  // the grid g). nearShore(p, reach) is the nearest point of a shore within reach (as near()
  // gives it in areas.js), or null, and shores() is all of them (an index). massOf(p) is a number
  // for the island or the continent p is on, and 0 in the water.
  function groundOf(lands, lakes) {
    const bb = L.bbox(lands.flatMap((l) => [[l.bb[0], l.bb[1]], [l.bb[2], l.bb[3]]])), w = bb[2] - bb[0], h = bb[3] - bb[1];
    const step = Math.max(GROUND, Math.sqrt(w * h / 1.2e6));
    // (its points are at the same places however far the land goes, so what settles on it stays put)
    const g = { x0: (Math.floor(bb[0] / step) - 2) * step, y0: (Math.floor(bb[1] / step) - 2) * step, step, nx: Math.ceil(w / step) + 6, ny: Math.ceil(h / step) + 6 };
    const dry = new Uint8Array(g.nx * g.ny);
    for (const l of lands) L.fillRing(l.poly, g, dry);
    for (const l of lakes) L.fillRing(l.poly, g, dry, 0);
    const S = L.distance(dry, g.nx, g.ny);
    for (let k = 0; k < S.length; k++) S[k] *= dry[k] ? step : -step;
    const shore = (p) => {
      const i = Math.round((p[0] - g.x0) / step), j = Math.round((p[1] - g.y0) / step);
      return i >= 0 && j >= 0 && i < g.nx && j < g.ny ? S[j * g.nx + i] : -1e6;
    };
    // (where one land's shore lies inside another land, it's no shore)
    let index = null;
    const shores = () => index || (index = indexOf(lands.concat(lakes).map((l) => lineOf(l.poly, true)), 8, (a, b) => shore([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) > 3 * step));
    const inAny = (list, p) => list.some((l) => isIn(p, l.poly));
    // (the grid knows, but close to a shore, where the outlines themselves are asked)
    const onLand = (p) => { const s = shore(p); return Math.abs(s) > 2 * step ? s > 0 : inAny(lands, p) && !inAny(lakes, p); };
    const nearShore = (p, reach) => {
      return Math.abs(shore(p)) > reach + 2 * step ? null : shores().near(p, reach);
    };
    let masses = null;
    const massOf = (p) => {
      if (!masses) {
        masses = new Int32Array(S.length);
        let last = 0;
        for (let k = 0; k < S.length; k++) {
          if (S[k] <= 0 || masses[k]) continue;
          const stack = [k];
          masses[k] = ++last;
          while (stack.length) { const m = stack.pop(); for (const q of [m + 1, m - 1, m + g.nx, m - g.nx]) if (S[q] > 0 && !masses[q]) { masses[q] = last; stack.push(q); } } // (the grid's own edge is all water)
        }
      }
      const i = Math.round((p[0] - g.x0) / step), j = Math.round((p[1] - g.y0) / step);
      return i >= 0 && j >= 0 && i < g.nx && j < g.ny ? masses[j * g.nx + i] : 0;
    };
    return { onLand, shore, nearShore, shores, massOf, g, S };
  }

  // A river's course over the ground, source to mouth: a piece for each stretch of it on land,
  // { pts, from, to } (from and to are how far along the whole river it runs, 0 to 1). line is
  // the river inked where it was drawn, and others the map's other rivers.
  function courseOf(line, others, ground) {
    const pts = line.pts.slice(), n = pts.length;
    // What an end meets: the water it runs into, or the shore or river it's carried on to.
    const meet = (e, reach, join) => {
      if (ground && !ground.onLand(e)) return { met: true };
      const s = ground && ground.nearShore(e, reach);
      let r = null;
      for (const o of others) { if (!L.inBB(e, o.bb, join)) continue; const q = L.nearest(e, o.pts); if (q.d < join && (!r || q.d < r.d)) r = q; }
      if (r && (!s || r.d <= s.d)) return { met: true, to: r.p };
      if (!s) return { met: false };
      for (const past of s.d > 0.01 ? [PAST, PAST * 2, PAST * 3] : []) {
        const to = [s.p[0] + (s.p[0] - e[0]) / s.d * past, s.p[1] + (s.p[1] - e[1]) / s.d * past];
        if (!ground.onLand(to)) return { met: true, to };
      }
      return { met: true };
    };
    // (a waterway has no source: both its ends are at the water)
    const last = meet(pts[n - 1], REACH, JOIN), first = last.met && !line.dug ? meet(pts[0], 3, 0) : meet(pts[0], REACH, JOIN);
    // The last few points of the line bend with an end that's moved.
    const move = (end, to) => {
      const at = (i) => (end ? n - 1 - i : i), m = Math.min(6, n - 1), dx = to[0] - pts[at(0)][0], dy = to[1] - pts[at(0)][1];
      for (let i = 0; i < m; i++) { const f = (m - i) / m, p = pts[at(i)]; pts[at(i)] = [p[0] + dx * f, p[1] + dy * f]; }
    };
    if (last.to) move(1, last.to);
    if (first.to) move(0, first.to);

    let out = [{ pts, from: 0, to: 1 }];
    const dry = ground ? pts.map((p) => ground.onLand(p)) : [];
    if (dry.includes(true) && dry.includes(false)) {
      const cum = L.cum(pts), len = cum[n - 1] || 1;
      // Where the line leaves the land between two points, and a little further.
      const mouth = (on, off) => {
        let a = 0, b = 1;
        for (let t = 0; t < 12; t++) { const m = (a + b) / 2; if (ground.onLand([L.lerp(on[0], off[0], m), L.lerp(on[1], off[1], m)])) a = m; else b = m; }
        const u = b + PAST / (L.dist(on, off) || 1);
        return [L.lerp(on[0], off[0], u), L.lerp(on[1], off[1], u)];
      };
      out = [];
      for (let i = 0; i < n; i++) {
        if (!dry[i]) continue;
        let j = i;
        for (let k = i + 1; k < n && (dry[k] || cum[k] - cum[j] < 4); k++) if (dry[k]) j = k; // (it runs on over a notch in the shore)
        const part = pts.slice(i, j + 1);
        if (i > 0) part.unshift(mouth(pts[i], pts[i - 1]));
        if (j < n - 1) part.push(mouth(pts[j], pts[j + 1]));
        out.push({ pts: part, from: cum[i] / len, to: cum[j] / len });
        i = j;
      }
      // (scraps, where it only touches land, are left off)
      const long = Math.max(...out.map((c) => c.to - c.from));
      out = out.filter((c) => c.to - c.from === long || (c.to - c.from) * len > 5);
    }
    // One that meets water only where it was begun was drawn from its mouth up.
    if (first.met && !last.met && !line.dug) out = out.reverse().map((c) => ({ pts: c.pts.reverse(), from: 1 - c.to, to: 1 - c.from }));
    if (line.dug) for (const c of out) c.dry = [c.from === 0 && !first.met, c.to === 1 && !last.met];
    return out;
  }

  // The map's borders, as they were inked (lines), but with an end that stops just short of a
  // shore, or of another border, carried on to it: the points of each, in the same order.
  function meetingBorders(lines, ground) {
    const all = lines.map((b) => ({ pts: b.pts, bb: b.bb, open: [true, true] }));
    // Moves an end, and bends the last stretch of the line with it.
    const move = (b, end, to) => {
      const n = b.pts.length, pts = b.pts.slice(), at = (i) => (end ? n - 1 - i : i), dx = to[0] - pts[at(0)][0], dy = to[1] - pts[at(0)][1], m = Math.min(n - 1, 4 + Math.ceil(Math.hypot(dx, dy) * 2));
      for (let i = 0; i < m; i++) { const f = 1 - L.smooth(0, m, i), p = pts[at(i)]; pts[at(i)] = [p[0] + dx * f, p[1] + dy * f]; }
      b.pts = pts;
      b.bb = L.bbox(pts);
      b.open[end] = false;
    };
    for (const b of all) for (const end of [0, 1]) {
      const e = b.pts[end ? b.pts.length - 1 : 0];
      if (!ground || !ground.onLand(e)) { b.open[end] = !ground; continue; }
      const s = ground.nearShore(e, JOIN);
      if (s) move(b, end, s.p);
    }
    all.forEach((b, i) => { for (const end of [0, 1]) {
      if (!b.open[end]) continue;
      const e = b.pts[end ? b.pts.length - 1 : 0];
      let best = null;
      all.forEach((o, j) => {
        if (j === i || !L.inBB(e, o.bb, JOIN)) return;
        const q = L.nearest(e, o.pts), tip = L.dist(q.p, o.pts[0]) < 1 && o.open[0] || L.dist(q.p, o.pts[o.pts.length - 1]) < 1 && o.open[1];
        if (q.d < JOIN && (j < i || !tip) && (!best || q.d < best.d)) best = q; // (of two ends that meet, the later one goes to the earlier)
      });
      if (best) move(b, end, best.p);
    } });
    return all.map((b) => b.pts);
  }

  // An area's outline as it was drawn, smoothed: { ring, bb, mends (mendsOf) }. All run the same way round, so
  // that areas drawn as one path join where they overlap.
  function outlineOf(sh) {
    const step = sh.kind === 'region' || sh.kind === 'country' ? 9 : 8, ink = (pts, s) => {
      const st = s ? Math.min(step, L.clamp(s.px * 6, 0.5, 9)) : step;
      return L.chaikin(L.resample(L.catmull(pts, !s, Math.min(5, st)), st, !s), !s);
    }, ring = ink(sh.pts), mends = mendsOf(sh, ink);
    if (L.area(ring) < 0) ring.reverse();
    return { ring, bb: boxWith(ring, mends), mends };
  }
  const boxesMeet = (p, q, pad) => p[0] <= q[2] + pad && q[0] <= p[2] + pad && p[1] <= q[3] + pad && q[1] <= p[3] + pad;
  // Something about two rings, worked out once for as long as they're about.
  const told = (fn) => {
    const known = new WeakMap();
    return (p, q, ...more) => {
      let by = known.get(p);
      if (!by) known.set(p, by = new WeakMap());
      if (!by.has(q)) by.set(q, fn(p, q, ...more));
      return by.get(q);
    };
  };
  // Whether one ring takes in another that's smaller, or nearly all of it.
  function takesIn(ring, inner) {
    if (Math.abs(L.area(inner)) > 0.9 * Math.abs(L.area(ring))) return false;
    const bb = L.bbox(inner), n = 18;
    let all = 0, both = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = [bb[0] + (i + 0.5) / n * (bb[2] - bb[0]), bb[1] + (j + 0.5) / n * (bb[3] - bb[1])]; if (L.inPoly(p, inner)) { all++; if (L.inPoly(p, ring)) both++; } }
    return both > all * 0.9;
  }
  // Whether one ring lies inside another: it's the smaller, and most of its edge is in there, or
  // else it shares some of the other's edge.
  const within = told((p, q) => {
    if (Math.abs(L.area(p)) >= Math.abs(L.area(q))) return false;
    const n = p.filter((u) => L.inPoly(u, q)).length;
    return n > 0.8 * p.length || (n > 0.45 * p.length && takesIn(q, p));
  });
  // Areas ({ ring, bb }) in tiers: those that lie inside none of the others, then those that lie
  // only inside these, and so on.
  function tiersOf(list) {
    const left = new Set(list), out = [];
    while (left.size) {
      const tier = [...left].filter((l) => ![...left].some((o) => o !== l && boxesMeet(l.bb, o.bb, 0) && within(l.ring, o.ring)));
      for (const l of tier) left.delete(l);
      out.push(tier);
    }
    return out;
  }
  const overlap = told((p, q) => p.some((u) => L.inPoly(u, q)) || q.some((u) => L.inPoly(u, p)));
  // Whether two areas are so near each other that how one settles could matter to the other.
  const roomOf = (l) => reachOf(Math.abs(L.area(l.ring))) * 1.7 + 8;
  const near2 = told((p, q, far) => { const line = indexOf([lineOf(q, true)], 24); return L.inPoly(p[0], q) || L.inPoly(q[0], p) || p.some((u) => line.near(u, far)); });
  // (one on land and one at sea have no ground to share, nor have two on different islands)
  const beside = (l, o) => {
    if (l.side && o.side && (l.side !== o.side || l.side === 'land' && ![...l.on].some((m) => o.on.has(m)))) return false;
    const far = roomOf(l) + roomOf(o);
    return boxesMeet(l.bb, o.bb, far) && near2(l.ring, o.ring, far);
  };
  // Whether a point is in an inked area (a ring inside another is a hole in it).
  const covers = (g, p) => {
    if (!L.inBB(p, g.bb, 0)) return false;
    let on = false;
    for (const r of g.rings || [g.poly]) if (isIn(p, r)) on = !on;
    return on;
  };

  // Whether a region is mostly on land ('land'), mostly at sea ('sea'), or neither (''), and which
  // islands and continents it's on: { side, on (a Set of what massOf gives) }.
  function sideOf(line, coast) {
    let n = 0, on = 0;
    const masses = new Set();
    const [x0, y0, x1, y1] = line.bb, st = Math.max(x1 - x0, y1 - y0) / 40 || 1;
    for (let y = y0 + st / 2; y < y1; y += st) for (let x = x0 + st / 2; x < x1; x += st) if (L.inPoly([x, y], line.ring)) { n++; const m = coast.massOf([x, y]); if (m) { on++; masses.add(m); } }
    return { side: on >= n * 0.5 ? 'land' : on <= n * 0.15 ? 'sea' : '', on: masses };
  }

  /* ---------- The whole map ---------- */

  // Inks a shape, or takes it from the cache when nothing it depends on (ctx) has changed. A
  // shape inked in steps keeps each under a name of its own (step).
  function gen(cache, sh, ctx, fn, step) {
    const id = sh.id + (step ? ':' + step : ''), key = sh.kind + '|' + seedOf(sh) + '|' + amountOf(sh) + '|' + drawnAs(sh) + '|' + ctx;
    let hit = cache.get(id);
    if (!hit || hit.key !== key) { hit = { key, val: fn() }; cache.set(id, hit); }
    return Object.assign({}, hit.val, { sh });
  }

  // Everything on the world map, inked: { towns, landmarks, lands, coasts, lakes, rivers, roads, tunnels,
  // lanes, borders, forests, marshes, mountains, regions, countries, terrains, pencils, cityShapes,
  // districts, buildings, ground (the land under it all: groundOf), sea (the water: seaOf), ctx, ctxSig }. Pass the same
  // cache (a Map) each time and only what changed is inked again. on is the world the map is of
  // ({ form }): a globe's lands go on past its map's edges where they come near them (overPoles, meetRound).
  // coasts are the shores that show (coastsOf), for what draws them.
  // towns has the cities in it too: they have a ring, their outline (which gives way to a city
  // next to it: shared has the stretches of wall they share), rings, the land in it, and homes,
  // the houses that stand for them on the world map; r0 is how big a town was drawn. A river is
  // there once for each stretch of it on land (courseOf), and so is a waterway, which is one of the
  // rivers, but dug, with locks. A road has stops, the towns it goes into (joinRoads); a tunnel has
  // mouths; and lanes are the shipping lanes, each with the parts of it that are on the water (lane in water.js). A forest, marsh, region, country, district or patch of terrain has rings,
  // its outline settled on the ground (settle in areas.js; covers() tells what's in it), and
  // cityShapes are the sketches on the street maps (buildings, those that are, as they stand:
  // seatsIn). ctxSig changes when anything on the ground does but the areas. ctx.onLand(p) says
  // whether a point is on land (and not in a lake), ctx.shore(p) about how far it is from a shore
  // (below 0 in the water), and
  // ctx.blocked(p, pad) whether it's on a river, a road or a border, or in a town (with inTown,
  // that doesn't count).
  function world(shapes, cache, on) {
    cache = cache || new Map();
    const globe = !!on && (on.form || 'globe') === 'globe';
    const W0 = shapes.filter((x) => x.level !== 'city');
    const of = (k) => W0.filter((x) => x.kind === k);
    const sig = (arr) => arr.map((x) => x.id + ':' + seedOf(x) + ':' + amountOf(x) + ':' + drawnAs(x)).join(',');
    const drawn = (sh) => drawnAs(sh) + (sh.market ? '@' + sh.market : '');
    const towns0 = W0.filter(isTown).map((sh) => {
      const key = sh.kind + '|' + drawn(sh);
      let hit = cache.get(sh.id);
      if (!hit || hit.key !== key) { hit = { key, val: townOf(sh) }; cache.set(sh.id, hit); }
      return Object.assign({}, hit.val, { sh, r0: hit.val.r, mark: '', shared: [] });
    });
    // (r0 is how big a town was drawn, mark what stands for its outline in a cache key)
    const place = W0.length ? W0[0].world || 'home' : '';
    const once = (what, key, fn) => {
      const id = what + '@' + place;
      let hit = cache.get(id);
      if (!hit || hit.key !== key) { hit = { key, val: fn() }; cache.set(id, hit); }
      return hit.val;
    };
    const cities = towns0.filter((t) => t.ring), citySig = cities.map((t) => t.id + drawn(t.sh)).join();
    if (cities.length) {
      const met = once('cities', citySig, () => citiesOf(cities));
      for (const t of cities) {
        const g = met.get(t.id);
        t.mark = drawn(t.sh) + (g ? L.hash(g.ring.map((p) => L.f2(p[0]) + ' ' + L.f2(p[1])).join()).toString(36) : '');
        if (g) Object.assign(t, townOf(t.sh, null, g.ring), { shared: g.shared });
      }
    }
    const townSig = (list) => list.map((t) => t.id + ':' + L.f1(t.c[0]) + ':' + L.f1(t.c[1]) + ':' + L.f1(t.r) + (t.ring ? ':' + t.mark : '')).join(','), tSig0 = townSig(towns0);
    let lands = of('land').map((sh) => gen(cache, sh, globe ? 'globe' : '', () => genLand(sh, globe)));
    const lakes = of('lake').map((sh) => gen(cache, sh, '', () => genLake(sh)));
    // What stands for a set of shapes in a cache key.
    const mark = (...lists) => L.hash(lists.map(sig).join('#')).toString(36);
    const landMark = (globe ? 'o' : '') + mark(of('land')), waterMark = landMark + mark(of('lake'));
    if (globe) { const met = once('round', landMark, () => meetRound(lands)); lands = lands.map((g, i) => Object.assign({}, met[i], { sh: g.sh })); }
    const coasts = once('coasts', landMark, () => coastsOf(lands, globe));
    const ground = lands.length ? once('ground', waterMark, () => groundOf(lands, lakes)) : null;
    const flows = of('river').concat(of('waterway')), flowMark = mark(flows);
    const lines = flows.map((sh) => (sh.kind === 'river' ? gen(cache, sh, tSig0 + waterMark, () => genLine(sh, towns0, 'river', ground)) : gen(cache, sh, '', () => genWaterway(sh))));
    const courses = once('courses', waterMark + flowMark + tSig0, () => new Map(lines.map((rv) => [rv.sh.id, courseOf(rv, lines.filter((o) => o !== rv), ground).map((c) => {
      const bk = banksOf(rv, c, !!ground && !ground.onLand(c.pts[c.pts.length - 1]));
      return Object.assign(c, bk, { whole: rv.pts, bb: L.bbox(bk.poly), d: L.curveOf(bk.poly, true) });
    })])));
    const rivers = lines.flatMap((rv) => courses.get(rv.sh.id).map((c) => Object.assign({}, rv, c)));
    // (a city's middle is on dry land, a little way off its rivers)
    const towns = towns0.map((tw) => (!tw.ring ? tw : Object.assign(tw, { c: gen(cache, tw.sh, tSig0 + waterMark + flowMark, () => ({
      c: townOf(tw.sh, (p) => (!ground || ground.onLand(p)) && rivers.every((rv) => !L.inBB(p, rv.bb, 6) || offWater(p, rv) > marketOf(tw.r) + 0.8), tw.ring, tw.shared.length ? null : tw.rough).c
    }), 'heart').c })));
    const tSig = townSig(towns);
    const ways = of('road').map((sh) => gen(cache, sh, tSig + waterMark, () => roadOf(sh, towns, ground)));
    const joined = once('roads', mark(of('road')) + tSig + waterMark, () => new Map(joinRoads(ways, towns).map((r, i) => [ways[i].sh.id, r])));
    const roads = ways.map((g) => Object.assign({ sh: g.sh }, joined.get(g.sh.id)));
    const roadMark = mark(of('road')) + tSig + waterMark;
    const tunnels = of('tunnel').map((sh) => gen(cache, sh, roadMark, () => genTunnel(sh, roads)));
    // (a lock is where no road goes over, and not in the middle of a town)
    for (const rv of rivers) if (rv.dug) rv.locks = once('locks:' + rv.sh.id + ':' + rv.from, flowMark + roadMark, () => locksOn(rv.pts, (p) => roads.some((rd) => L.inBB(p, rd.bb, 1.6) && L.lineDist(p, rd.pts) < 1.6) || towns.some((tw) => L.inBB(p, tw.bb, 0) && L.dist(p, tw.c) < tw.r * 0.7)));
    const sea = seaOf(ground, rivers), ports = towns.map((tw) => ({ id: tw.id, c: tw.c, r: tw.r, bb: tw.bb, off: (p) => Math.max(0, offTown(tw, p)) }));
    const lanes = of('shipping').map((sh) => gen(cache, sh, waterMark + flowMark + tSig, () => { const g = laneOf(sh.pts, sea, ports); return Object.assign(g, { bb: L.bbox(g.pts), len: L.cum(g.pts).pop() }); }));
    const marches = of('border').map((sh) => gen(cache, sh, '', () => genLine(sh, [], 'border'))), lineMark = waterMark + mark(of('border'));
    const met = once('borders', lineMark, () => meetingBorders(marches, ground).map((pts) => ({ pts, bb: L.bbox(pts), len: L.cum(pts).pop() })));
    const borders = marches.map((b, i) => Object.assign(b, met[i]));
    const ctxSig = [landMark, sig(of('lake')), sig(flows), sig(of('road')), sig(of('border')), tSig].join('#');
    const ctx = makeCtx(ground, rivers, roads, borders, towns), ctxMark = L.hash(ctxSig).toString(36);
    // Mountains: yours first, and then those the map grew where there's room.
    const mountains = [], hills = of('mountains');
    for (const sh of hills.filter((x) => !untouched(x)).concat(hills.filter(untouched))) {
      const box = L.bbox(sh.pts), near = mountains.filter((o) => boxesMeet(box, o.bb, 90));
      const key = waterMark + flowMark + tSig + near.map((o) => o.key).join();
      mountains.push(Object.assign(gen(cache, sh, key, () => genMountains(sh, ctx, near.flatMap((o) => o.peaks), towns)), { key: L.hash(seedOf(sh) + '|' + amountOf(sh) + '|' + key).toString(36) }));
    }
    for (const tw of towns) {
      if (!tw.ring) continue;
      tw.homes = gen(cache, tw.sh, ctxMark, () => ({ homes: homesOf(tw, rivers, roads, ctx.onLand) }), 'homes').homes;
      tw.rings = gen(cache, tw.sh, tw.mark + waterMark, () => (ground ? settle([{ id: tw.id, ring: tw.ring, bb: tw.bb, side: 'land', least: 0 }], { ground, shores: ground.shores(), step: 1, reach: () => 0 })[0] : { rings: [tw.ring] }), 'fit').rings;
    }
    // Areas: each one's outline as drawn, then settled on the ground, with the others (areas.js).
    const outline = (sh) => gen(cache, sh, '', () => outlineOf(sh), 'line');
    const woods = of('forest').map(outline), bogs = of('marsh').map(outline), realms = of('region').map(outline), nations = of('country').map(outline), grounds = of('terrain').map(outline), wide = realms.concat(nations, grounds);
    // (a region or a patch of terrain has its lakes in it, so only the coasts count)
    const coast = !lakes.length || !wide.length ? ground : ground && once('coast', landMark, () => groundOf(lands, []));
    const apart = wide.length || woods.length || bogs.length ? once('lines', lineMark, () => linesOf(borders, coast, lakes)) : null;
    // (a border you put right close up is as even as you drew it: the more so, the closer)
    const wild = raggedOf(place), raggedBy = (list) => {
      const fine = list.flatMap((l) => l.mends).filter((m) => m.line && m.px < 0.7);
      if (!fine.length) return wild;
      const index = indexOf(fine.map((m) => Object.assign(lineOf(m.line), { px: m.px })), 8);
      return (p, much) => {
        const h = index.near(p, 4);
        if (!h) return wild(p, much);
        const long = h.line.cum[h.line.cum.length - 1], in2 = L.smooth(0, Math.min(8, long * 0.3), Math.min(h.at, long - h.at)) * (1 - L.smooth(2, 4, h.d));
        return wild(p, much * L.lerp(1, L.clamp(h.line.px, 0.05, 1), in2));
      };
    };
    const linesBy = (box, room) => apart.lines.filter((l) => boxesMeet(l.bb, box, room)).map((l) => l.key).concat(apart.loose.filter((p) => L.inBB(p, box, 0)).map(String)).join(';');
    for (const l of wide) Object.assign(l, coast ? gen(cache, l.sh, landMark, () => sideOf(l, coast), 'side') : { side: '', on: new Set() });
    for (const l of nations) if (l.on.size) Object.assign(l, { side: 'land', least: 0 }); // (a country of islands is the islands)
    // Settles areas that share out the same ground, and keeps what comes of it for as long as
    // nothing it depends on changes: a Map from each one's id to what settle() gives. Those that
    // could touch are settled together. tiers is whether one can lie inside another (it keeps to
    // the other's edge then), or is cut out of it.
    const shared = (list, what, tiers) => {
      const out = new Map(), done = [];
      for (const tier of tiers ? tiersOf(list) : [list]) {
        const groups = [];
        for (const l of tier) {
          const by = groups.filter((g) => g.some((o) => beside(l, o)));
          groups.push([l].concat(...by));
          for (const g of by) groups.splice(groups.indexOf(g), 1);
        }
        for (const group of groups) {
          group.sort((p, q) => (p.sh.id < q.sh.id ? -1 : 1));
          const box = L.bbox(group.flatMap((l) => [[l.bb[0], l.bb[1]], [l.bb[2], l.bb[3]]])), room = Math.max(...group.map(roomOf)), under = done.filter((g) => boxesMeet(g.bb, box, room));
          const key = [landMark, linesBy(box, room), tiers, mark(group.map((l) => l.sh)), group.map((l) => drawn(l.sh) + l.side).join(), under.map((g) => g.key).join()].join('|'), mine = L.hash(key).toString(36);
          const got = once(what + ':' + group[0].sh.id, key, () => settle(group.map((l) => ({ id: l.sh.id, ring: l.ring, bb: l.bb, side: l.side, least: l.least, mends: l.mends })), { ground: coast, shores: coast && coast.shores(), lines: apart.lines, loose: apart.loose, under: under.flatMap((g) => g.rings), ragged: raggedBy(group) }).map((g) => Object.assign(g, { d: pathOfRings(g.rings), c: L.centroid(evenRing(g.poly)) })));
          group.forEach((l, i) => out.set(l.sh.id, Object.assign({ key: mine }, got[i])));
        }
        for (const l of tier) done.push(out.get(l.sh.id));
      }
      return out;
    };
    // An area on its own: as far as the coast or a border its edge runs along, less what's cut out of it.
    const alone = (l, on, cuts) => settle([{ id: l.sh.id, ring: l.ring, bb: l.bb, side: on ? 'land' : '', mends: l.mends }], { ground: on, shores: on && on.shores(), lines: apart.lines, loose: apart.loose, cuts, ragged: grown(l) })[0];
    // (its edge is where you drew it, but where it goes on from there to a coast, the sides of that waver)
    const grown = (l) => {
      const index = indexOf([lineOf(l.ring, true)].concat(l.mends.map((m) => (m.line ? lineOf(m.line) : lineOf(m.loop, true)))), 8);
      return (p, much) => { const h = index.near(p, 8), off = h ? L.smooth(2, 8, h.d) : 1; return off ? wild(p, much * off) : p; };
    };
    const patches = (lines2, others, kind) => {
      const done = [];
      for (const l of lines2) {
        const cuts = others.filter((o) => boxesMeet(l.bb, o.bb, 0) && (kind === 'marsh' ? within(o.ring, l.ring) : overlap(o.ring, l.ring) && !within(l.ring, o.ring)));
        const fitKey = waterMark + linesBy(l.bb, roomOf(l)) + mark(cuts.map((o) => o.sh));
        const near = done.filter((o) => boxesMeet(l.bb, o.bb, 20)), ranges = mountains.filter((o) => boxesMeet(l.bb, o.bb, 90));
        const key = [ctxMark, fitKey, near.map((o) => o.key).join(), ranges.map((o) => o.key).join()].join('|');
        const g = gen(cache, l.sh, key, () => genPatch(l.sh, ctx, kind,
          gen(cache, l.sh, fitKey, () => alone(l, ground, cuts.map((o) => o.ring)), 'fit'), near, ranges.flatMap((o) => o.peaks)));
        done.push(Object.assign(g, { key: L.hash(seedOf(l.sh) + '|' + amountOf(l.sh) + '|' + key).toString(36) }));
      }
      return done;
    };
    const forests = patches(woods, bogs, 'forest'), marshes = patches(bogs, woods, 'marsh');
    // Regions, where one can lie inside another, and countries, where one that does is cut out of it.
    const settled = (list, what, tiers) => { const by = shared(list, what, tiers); return list.map((l) => Object.assign({}, by.get(l.sh.id), { side: l.side, sh: l.sh })); };
    const regions = settled(realms, 'regions', true), countries = settled(nations, 'countries', false), tints = tintsOf(countries);
    for (const g of countries) g.tint = tints.get(g.sh.id);
    const landmarks = of('landmark').map(landmarkOf);
    const terrains = grounds.map((l) => gen(cache, l.sh, landMark + linesBy(l.bb, roomOf(l)), () => { const area = alone(l, coast); return Object.assign({}, area, { c: L.centroid(evenRing(area.poly)) }); }));
    const pencils = of('pencil').map((sh) => ({ sh, pts: sh.pts, closed: sh.closed }));
    // What's drawn on the street maps, and the districts there, settled.
    // (a building the town made itself, that you've named, isn't drawn on it: it only says which one it is)
    const named = shapes.filter((x) => x.level === 'city' && isGiven(x)), cityShapes = shapes.filter((x) => x.level === 'city' && !isGiven(x));
    const passages = cityShapes.filter((x) => UNDER.includes(x.kind)).map((sh) => gen(cache, sh, '', () => { const pts = dugLine(sh, 0.25, 0.7, 0.25); return { pts, bb: L.bbox(pts), len: L.cum(pts).pop(), mouths: mouthsOf(pts, 2) }; }));
    const districts = towns.flatMap((tw) => {
      const drew = (kind) => cityShapes.filter((x) => x.town === tw.id && x.kind === kind), mine = drew('district'), walls = drew('wall');
      if (!mine.length) return [];
      const key = [tw.mark || drawn(tw.sh), waterMark, flowMark, mine.concat(walls).map((x) => x.id + drawn(x)).join()].join('|');
      const got = once('districts:' + tw.id, key, () => districtsOf(tw, mine, rivers.filter((rv) => boxesMeet(rv.bb, tw.bb, 0)).concat(walls.map((x) => ({ pts: wallLine(x), closed: x.closed }))), ground));
      return mine.map((sh, i) => Object.assign({}, got[i], { sh }));
    });
    const buildings = towns.flatMap((tw) => {
      const list = cityShapes.filter((x) => x.town === tw.id && ['building', 'wall', 'street', 'canal', 'square', 'garden'].includes(x.kind)), mine = list.filter((x) => x.kind === 'building');
      if (!mine.length) return [];
      const key = [tw.mark || drawn(tw.sh), houseIn(tw), ctxMark, list.map((x) => x.id + drawn(x) + (x.kind === 'building' ? buildingOf(x) : '')).join()].join('|');
      const got = once('buildings:' + tw.id, key, () => seatsIn(tw, list, { ctx, rivers, roads }));
      return mine.map((sh, i) => Object.assign({}, got[i], { sh }));
    });
    return {
      shapes, cache, on, ground, sea, towns, landmarks, districts, buildings, lands, coasts, lakes, rivers, roads, tunnels, lanes, borders, forests, marshes, mountains, regions, countries, terrains, pencils, cityShapes, named, passages, ctx,
      ctxSig: ctxSig + '#' + rivers.map((r) => r.sh.name).join(',') + '#' + towns.map((t) => t.sh.name).join(',')
    };
  }

  // The colour of each country (a Map from its id to one of TINTS): the one it was given, or else
  // one that's unlike its neighbours', and that no other has while there are some left. Those
  // drawn first choose first, so a new one doesn't change the others'.
  function tintsOf(countries) {
    const out = new Map(), round = Object.keys(TINTS).slice(0, 8), used = (t) => [...out.values()].filter((o) => o === t).length;
    for (const g of countries) if (TINTS[g.sh.tint]) out.set(g.sh.id, g.sh.tint);
    for (const g of countries) {
      if (out.has(g.sh.id)) continue;
      const near = g.next.map((id) => round.indexOf(out.get(id))).filter((i) => i >= 0), from = L.hash(g.sh.id) % round.length;
      const like = (i) => (near.length ? Math.min(3, ...near.map((n) => Math.min((i - n + 8) % 8, (n - i + 8) % 8))) : 3); // (how far round it is from the nearest of theirs)
      const best = round.map((t, i) => ({ t, score: used(t) - like(i) * 2 + ((i - from + 8) % 8) / 100 })).sort((p, q) => p.score - q.score)[0];
      out.set(g.sh.id, best.t);
    }
    return out;
  }

  // A landmark: { sh, id, c (where it stands), mark (what it was made, or else what its name says),
  // size (how big its picture is: 1 as a rule) }.
  function landmarkOf(sh) {
    return { sh, id: sh.id, c: L.centroid(evenRing(sh.pts)), mark: MARKS[sh.mark] ? sh.mark : markNamed(sh.name) || 'other', size: L.lerp(0.7, 1.5, amountOf(sh)) };
  }

  // The houses that stand for a city on the world map, in loose rows, the furthest first: [x, y,
  // how big, which of L.HOUSES]. They're off its rivers and roads.
  function homesOf(tw, rivers, roads, onLand) {
    const rnd = L.rng((seedOf(tw.sh) ^ 0x51ed270b) >>> 0), out = [], bb = tw.bb, close = L.lerp(1.12, 0.88, amountOf(tw.sh)), cw = 6.6 * close, ch = 4.4 * close, by = (list) => list.filter((g) => boxesMeet(bb, g.bb, 3)), wet = by(rivers), ways = by(roads);
    let row = 0;
    for (let y = bb[1] + ch; y < bb[3]; y += ch, row++) for (let x = bb[0] + (row % 2 ? cw * 0.65 : cw * 0.15); x < bb[2]; x += cw) {
      const p = [x + (rnd() - 0.5) * cw * 0.35, y + (rnd() - 0.5) * ch * 0.3], size = 0.86 + rnd() * 0.28, pick = rnd(), up = [p[0], p[1] - 2.4];
      if (offTown(tw, p) > -1 || offTown(tw, up) > -1.6 || !onLand(p) || L.dist(up, tw.c) < 3) continue;
      if (wet.some((g) => offWater(up, g) < 2.4) || ways.some((g) => L.lineDist(up, g.pts) < 3)) continue;
      out.push([p[0], p[1], size, pick < 0.13 ? 2 : pick < 0.56 ? 1 : 0]);
    }
    return out;
  }

  // The water of a map, for the ways over it (water.js): { shore(p), nearShore(p, reach), rivers }.
  // With no land on it yet, it's all sea.
  const seaOf = (ground, rivers) => ({ shore: ground ? ground.shore : () => -1e6, nearShore: ground ? ground.nearShore : null, rivers });

  function makeCtx(ground, rivers, roads, borders, towns) {
    const onLand = ground ? ground.onLand : () => false, shore = ground ? ground.shore : () => -1e6;
    const blocked = (p, pad, inTown) => {
      for (const rv of rivers) if (L.inBB(p, rv.bb, pad) && offWater(p, rv) < pad) return true;
      for (const rd of roads.concat(borders)) if (L.inBB(p, rd.bb, pad + 1) && L.lineDist(p, rd.pts) < pad) return true;
      if (!inTown) for (const tw of towns) if (tw.ring ? L.inBB(p, tw.bb, pad + 1) && offTown(tw, p) < pad + 1 : L.dist(p, tw.c) < tw.r + pad + 3) return true;
      return false;
    };
    // How many points of the rivers a mountain ({ at, half, h }) would hide.
    const SOURCE = 12; // (a river can rise this far up it)
    const behind = (pk) => {
      const box = [pk.at[0] - pk.half, pk.at[1] - pk.h, pk.at[0] + pk.half, pk.at[1]];
      let n = 0;
      for (const rv of rivers) {
        if (!boxesMeet(box, rv.bb, 1)) continue;
        for (let i = 0, along = 0; i < rv.pts.length; i++) {
          if (i) along += L.dist(rv.pts[i - 1], rv.pts[i]);
          if ((rv.from > 0 || along > SOURCE) && onPeak(pk, rv.pts[i], rv.half[i] + 0.6)) n++;
        }
      }
      return n;
    };
    return { onLand, shore, blocked, behind };
  }

  // How much smaller mountains are drawn on the map at zoom z than at zoom 1 (they grow more
  // slowly than the map as you zoom in, and trees more slowly still, so that a forest doesn't
  // turn into a few giant trees).
  const peakScale = (z) => (z > 1 ? Math.pow(z, -0.45) : Math.pow(z, 0.2));
  // The middle of a mountain's foot where it's drawn f times its size: a town that's on it stays
  // where it is on its side.
  const footOf = (pk, f) => (pk.on ? [pk.on[0] + (pk.at[0] - pk.on[0]) * f, pk.on[1] + (pk.at[1] - pk.on[1]) * f] : pk.at);
  // The ground a mountain covers, seen from above: { c, rx, ry }, an ellipse.
  const footprint = (pk) => ({ c: [pk.at[0], pk.at[1] - pk.h * 0.22], rx: pk.half * 1.12 + 3, ry: pk.h * 0.5 + 3 });
  // A mountain as street maps show one, from above: strokes down its slopes, in rings round its
  // top, closer together on the side away from the light. They keep off the water and the roads,
  // and off the slopes of a higher mountain beside it, but run on under a town, whose houses
  // are drawn over them. An SVG path, worked out once (cache is a WeakMap).
  function slopes(W, pk, cache) {
    const was = cache.get(pk);
    if (was && was.sig === W.ctxSig) return was.d;
    const { c, rx, ry } = footprint(pk), rnd = L.rng(L.hash(L.f1(pk.at[0]) + ',' + L.f1(pk.at[1]) + '|slopes')), N = L.noise3(Math.floor(rnd() * 1e9)), gap = 2.5 / Math.sqrt(rx * ry), round = Math.sqrt((rx * rx + ry * ry) / 2);
    const up = (o, p) => { const e = footprint(o); return o.h * (1 - Math.hypot((p[0] - e.c[0]) / e.rx, (p[1] - e.c[1]) / e.ry)); };
    const others = W.mountains.flatMap((g) => g.peaks).filter((o) => o !== pk && Math.abs(o.at[0] - pk.at[0]) < pk.half + o.half + 8 && Math.abs(o.at[1] - pk.at[1]) < pk.h + o.h);
    let d = '';
    for (let u = 0.1; u < 0.97; u += gap) {
      const n = Math.max(5, Math.round(Math.PI * 2 * u * round / 1.35)), from = rnd() * Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const a = from + (i + (rnd() - 0.5) * 0.5) / n * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), nl = Math.hypot(x / rx, y / ry);
        const nx = x / rx / nl, ny = y / ry / nl, dark = 0.5 + 0.5 * (nx * 0.85 + ny * 0.53), r = u * (1 + 0.26 * N(x * 1.7, y * 1.7, u * 1.4)), len = 2.5 * (0.42 + 0.42 * dark + rnd() * 0.25), turn = (rnd() - 0.5) * 0.36;
        if (rnd() > 0.42 + 0.55 * dark || r > 1) continue;
        const p = [c[0] + rx * r * x, c[1] + ry * r * y], q = [p[0] + (nx - ny * turn) * len, p[1] + (ny + nx * turn) * len], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        if (!W.ctx.onLand(q) || W.ctx.shore(m) < 1.5 || others.some((o) => up(o, m) > up(pk, m)) || W.ctx.blocked(m, 1.8, true)) continue;
        d += 'M' + L.f2(p[0]) + ' ' + L.f2(p[1]) + 'L' + L.f2(q[0]) + ' ' + L.f2(q[1]);
      }
    }
    cache.set(pk, { sig: W.ctxSig, d });
    return d;
  }
  const TREE_SIZE = 0.58, HOME_SIZE = 0.56; // (how big a tree and L.HOUSES are drawn at zoom 1)
  // The trees (as inOrder in trees.js has them) and the marsh tufts as SVG paths, sized for zoom z,
  // and each city's houses (homes, by its id), clear of its dot. None is drawn in the boxes in
  // clear ([x0, y0, x1, y1], in map units: where names are), nor any outside box when it's given.
  // woods says what each forest's trees are, by its id (woods in ground.js).
  function glyphs(W, z, clear, box, woods) {
    const zs = Math.pow(z, -0.5), over = (b, x, y, w, h) => x - w < b[2] && x + w > b[0] && y - h < b[3] && y > b[1];
    const hidden = (x, y, w, h) => (!!box && !over(box, x, y, w, h)) || (!!clear && clear.some((b) => over(b, x, y, w, h)));
    const stand = [];
    let tuft = '';
    const homes = new Map();
    for (const tw of W.towns) {
      if (!tw.homes) continue;
      let d = '';
      for (const [x, y, size, pick] of tw.homes) {
        const s = size * HOME_SIZE * zs, w = 7 * s, h = 7 * s, dx = Math.max(0, Math.abs(x - tw.c[0]) - w), dy = Math.max(0, Math.abs(y - h / 2 - tw.c[1]) - h / 2);
        if (Math.hypot(dx, dy) > 10.5 / z && !hidden(x, y, 8 * s, 9 * s)) d += L.glyph(L.HOUSES[pick], 10, 10, x, y, s);
      }
      homes.set(tw.id, d);
    }
    for (const g of W.forests) {
      const wood = woods && woods.get(g.sh.id);
      g.items.forEach(([x, y, size], i) => {
        const s = size * TREE_SIZE * zs, [id, n] = wood ? wood[i] : ['beech', 0];
        if (!hidden(x, y, Math.min(8, TREES[id].wide) * s, 18 * s)) stand.push([x, y, s, id, n]);
      });
    }
    for (const g of W.marshes) for (const it of g.items) { const s = it[2] * 0.85 * zs; if (!hidden(it[0], it[1], 8 * s, 7 * s)) tuft += L.glyph(L.TUFT, 10, 9, it[0], it[1], s); }
    return { trees: inOrder(stand), tuft, homes };
  }
  // Every mountain on the map, the furthest (the highest on the page) first, as they're drawn.
  const peaksOf = (W) => W.mountains.flatMap((g) => g.peaks).sort((a, b) => a.at[1] - b.at[1]);
  // The boxes the mountains fill at zoom z (without the thin ends of their slopes), in map units.
  function peaks(W, z) {
    const f = peakScale(z);
    return peaksOf(W).map((pk) => { const q = footOf(pk, f); return [q[0] - pk.half * 0.72 * f, q[1] - pk.h * f, q[0] + pk.half * 0.72 * f, q[1]]; });
  }

  /* ---------- A town's street map ---------- */

  // The street map of a town: its wall and towers (a town with a radius of 8 units or more is
  // walled), gates where roads and streets cross a wall, a place in the middle the roads run into
  // (or a street leads out from, to a road that only passes by) with a great building on it, lanes
  // branching off them, houses along every street with smaller ones behind, and whatever you drew
  // on it yourself (districts, buildings, gardens, walls, streets and canals). A village no road
  // comes to has lanes of its own, and paths into the fields. A city fills its outline, laid out by
  // layCity, and has more great buildings. A town inside a city lines its houses up with the city's
  // streets too, and the city's own keep out of the town. There's a bridge wherever a street goes
  // over water, and nothing else stands in it. Cached like world().
  function plan(tw, W, cache) {
    cache = cache || new Map();
    const ex = W.cityShapes.filter((x) => (x.town === tw.id && !UNDER.includes(x.kind)) || x.kind === 'wall').map((x) => x.id + ':' + x.kind + ':' + drawnAs(x) + ':' + x.name + ':' + (x.canon ? 1 : 0) + ':' + x.mark).join(',');
    const host = tw.ring ? null : W.towns.find((o) => o.ring && boxesMeet(o.bb, tw.bb, 0) && (L.inPoly(tw.c, o.ring) || L.lineDist(tw.c, o.ring, true) < tw.r)), city = host ? plan(host, W, cache) : null;
    const key = [tw.sh.kind, tw.sh.mark, seedOf(tw.sh), amountOf(tw.sh), drawnAs(tw.sh), tw.sh.name, W.ctxSig, ex, host ? cache.get(host.id).key : ''].join('|');
    let hit = cache.get(tw.id);
    if (!hit || hit.key !== key) { hit = { key, val: genPlan(tw, W, city) }; cache.set(tw.id, hit); }
    return hit.val;
  }

  // Whether a shape is one of a town's own buildings that you've named (its gen is the town).
  const isGiven = (sh) => sh.kind === 'building' && !!sh.gen && sh.gen === sh.town;
  // Whether a town has sewers: as you said, or else if it's a city (of more than a house or two), or
  // has a wall of its own.
  const drained = (tw) => (tw.sh.sewers == null ? tw.r >= (tw.ring ? 3 : 8) : tw.sh.sewers);
  // What's under a town: its own sewers (under.js), and what you've drawn there (W.passages), each
  // of whose sewers runs on into them. As SVG paths: pipes (one for each of WIDTHS), flowD (which way
  // they run), grateD, fallD (where they come out), sewerD (yours), passD (your tunnels), and stairD
  // and stepD (the stairs down to those; with Out, only the ones that are out of doors). Cached with
  // its street map.
  function under(tw, W, cache) {
    const P = plan(tw, W, cache), mine = W.passages.filter((g) => g.sh.town === tw.id), key = cache.get(tw.id).key + '|' + drained(tw) + '|' + mine.map((g) => g.sh.id + g.sh.kind + drawnAs(g.sh)).join();
    let hit = cache.get('under:' + tw.id);
    if (!hit || hit.key !== key) { hit = { key, val: genUnder(tw, W, P, mine) }; cache.set('under:' + tw.id, hit); }
    return hit.val;
  }
  // The water by a town: shore(p, reach) is the nearest edge of the sea, a lake, a river or a canal
  // ({ p, d }, or null), and wet(p) whether a point's in it.
  function waterBy(tw, W, P) {
    const R = tw.r + 8, box = [tw.bb[0] - 8, tw.bb[1] - 8, tw.bb[2] + 8, tw.bb[3] + 8], rivers = W.rivers.filter((rv) => boxesMeet(rv.bb, box, 0)), sea = W.ctx.shore(tw.c) < R * 1.5 + 8;
    const canals = P.ways.canals, near = new Map();
    // (only the stretches of the rivers that are near enough to matter: some of them are very long)
    const stretches = (reach) => {
      const pad = 2 ** Math.ceil(Math.log2(Math.max(4, reach)));
      let list = near.get(pad);
      if (!list) {
        near.set(pad, list = []);
        for (const rv of rivers) {
          const wide = rv.half.reduce((a, b) => Math.max(a, b), 0);
          let from = -1;
          for (let i = 0; i <= rv.pts.length; i++) {
            const here = i < rv.pts.length && L.inBB(rv.pts[i], tw.bb, pad + wide + 12);
            if (here && from < 0) from = i;
            if (here || from < 0) continue;
            const a = Math.max(0, from - 1), pts = rv.pts.slice(a, i + 1), bb = L.bbox(pts);
            list.push({ pts, half: rv.half.slice(a, i + 1), bb: [bb[0] - wide, bb[1] - wide, bb[2] + wide, bb[3] + wide] });
            from = -1;
          }
        }
      }
      return list;
    };
    const shore = (p, reach) => {
      let best = sea && W.ground && W.ctx.shore(p) < reach + 3 ? W.ground.nearShore(p, reach) : null;
      for (const rv of stretches(reach)) if (L.inBB(p, rv.bb, reach)) { const q = L.nearest(p, rv.pts), half = rv.half[q.i], d = q.d - half; if (d < reach && d > 0 && (!best || d < best.d)) best = { d, p: [L.lerp(p[0], q.p[0], d / q.d), L.lerp(p[1], q.p[1], d / q.d)] }; }
      for (const cn of canals) { const q = L.nearest(p, cn), d = q.d - 0.48; if (d < reach && d > 0 && (!best || d < best.d)) best = { d, p: [L.lerp(p[0], q.p[0], d / q.d), L.lerp(p[1], q.p[1], d / q.d)] }; }
      return best;
    };
    const wet = (p) => (sea && !W.ctx.onLand(p)) || stretches(1).some((rv) => L.inBB(p, rv.bb, 1) && offWater(p, rv) < 0.05) || canals.some((cn) => L.lineDist(p, cn) < 0.5);
    return { shore, wet };
  }
  // What's happened to a town (mods: [{ id, much }], those of the year), drawn over its street map: SVG paths by
  // name (SCARS says in what order they go, under the houses and over them). Cached with its street map.
  function scars(tw, W, cache, mods) {
    const P = plan(tw, W, cache), key = cache.get(tw.id).key + '|' + mods.map((m) => m.id + (m.much || 2)).join();
    let hit = cache.get('scars:' + tw.id);
    if (!hit || hit.key !== key) {
      const lines = (list) => list.map((way) => way.pts || way), ring = tw.ring || P.wall;
      hit = { key, val: scarsOn(Object.assign({ id: tw.id, c: tw.c, r: tw.r, ring, off: (p) => (tw.ring ? offTown(tw, p) : ring ? L.lineDist(p, ring, true) * (L.inPoly(p, ring) ? -1 : 1) : L.dist(p, tw.c) - tw.r), homes: P.homes, great: P.builds.map((o) => ({ at: o.at, r: Math.hypot(o.w, o.d) / 2 })),
        streets: lines(P.ways.streets), lanes: lines(P.ways.lanes), mains: lines(P.ways.mains), open: lines(P.ways.open), gardenD: P.gardenD, greatD: P.greatD, crown: (q) => crown(q, L.f2) }, waterBy(tw, W, P)), mods) };
      cache.set('scars:' + tw.id, hit);
    }
    return hit.val;
  }
  function genUnder(tw, W, P, mine) {
    const f = L.f2, has = drained(tw), { shore, wet } = waterBy(tw, W, P);
    // (under its main streets; one with no road to it has only lanes)
    const own = has ? sewers({ ways: P.ways.mains.length ? P.ways.mains : P.ways.lanes.filter((ln) => L.cum(ln).pop() > 2.5), within: (p) => (tw.ring ? offTown(tw, p) < -0.7 : L.dist(p, tw.c) < tw.r * 0.98), wet, shore }) : { pipes: [], grates: [], falls: [] };
    // Yours go on into the town's own, or another of yours, or out into the water.
    const drawn = mine.filter((g) => g.sh.kind === 'sewer').map((g) => {
      const line = g.pts.slice();
      for (let end = 0; end < 2; end++) {
        const e = line[0], by = own.pipes.map((q) => q.pts).concat(mine.filter((o) => o !== g && o.sh.kind === 'sewer').map((o) => o.pts)).map((pts) => L.nearest(e, pts)).concat(shore(e, 2) || []).reduce((p, q) => (q.d < p.d ? q : p), { d: 2 });
        if (by.p && by.d > 0.02) line.unshift(by.p);
        line.reverse();
      }
      return line;
    });
    const tunnels = mine.filter((g) => g.sh.kind === 'tunnel'), path = (lines) => lines.map((pts) => L.pathOf(pts, false, f)).join('');
    // (the stairs down to one are out in the open, unless it starts in a building)
    const indoors = (p) => W.buildings.some((b) => L.inBB(p, b.bb, 0.2) && L.inPoly(p, b.ring)) || P.halls.some((bb) => L.inBB(p, bb, 0)) || P.homes.some((o) => L.dist(p, o.at) < Math.hypot(o.w, o.d) && L.inPoly(p, L.rect(o.at, o.w, o.d, o.ang)));
    const down = tunnels.flatMap((g) => g.mouths.map((m) => Object.assign(stairs(m.at, m.way, 0.24), { out: !indoors(m.at) }))), out = down.filter((s) => s.out);
    const ringD = (list) => list.map((s) => L.pathOf(s.ring, true, f)).join(''), stepD = (list) => list.map((s) => path(s.steps)).join('');
    // (which way they run: a small arrow on every stretch that's long and wide enough)
    const arrows = own.pipes.filter((q) => q.w > 0).flatMap(({ pts }) => {
      const all = L.cum(pts).pop(), n = Math.floor(all / 3.2);
      return Array.from({ length: n }, (_, i) => { const u = (i + 0.5) / n, p = L.along(pts, u), b = L.along(pts, Math.min(1, u + 0.2 / all)), a = L.along(pts, u - 0.2 / all), d = L.dist(a, b) || 1, x = (b[0] - a[0]) / d, y = (b[1] - a[1]) / d; return [[p[0] - x * 0.12 - y * 0.08, p[1] - y * 0.12 + x * 0.08], p, [p[0] - x * 0.12 + y * 0.08, p[1] - y * 0.12 - x * 0.08]]; });
    });
    const arch = ({ at: [x, y], way: [a, b], w }) => { const s = 0.24 + WIDTHS[w] * 0.45; return L.pathOf([[x - b * s, y + a * s], [x - b * s + a * s, y + a * s + b * s], [x + b * s + a * s, y - a * s + b * s], [x + b * s, y - a * s]], false, f); };
    return {
      has, pipes: WIDTHS.map((_, w) => path(own.pipes.filter((q) => q.w === w).map((q) => q.pts))), flowD: path(arrows), grateD: own.grates.map((g) => L.circ(g.at, g.r, f)).join(''), fallD: own.falls.map(arch).join(''),
      sewerD: path(drawn), passD: path(tunnels.map((g) => g.pts)), stairD: ringD(down), stepD: stepD(down), stairOutD: ringD(out), stepOutD: stepD(out), own
    };
  }

  // A house in a town is about this big.
  const houseIn = (tw) => L.lerp(1.3, 0.95, amountOf(tw.sh)) * Math.sqrt(L.clamp(tw.r / 11, 0.6, 1)) * (tw.ring ? L.clamp(tw.r / 21, 1, 1.9) : 1);
  // How big the open place in the middle of a town is (it keeps off the water).
  const placeIn = (tw, ctx, rivers) => Math.max(Math.min(marketOf(tw.r), 1.1), Math.min(marketOf(tw.r), ctx.shore(tw.c) - 0.5, ...rivers.map((rv) => (L.inBB(tw.c, rv.bb, 8) ? offWater(tw.c, rv) - 0.4 : Infinity))));
  // A line you drew on a street map, smoothed: a street, a canal, the edge of a square.
  const lineIn = (sh, closed) => L.resample(L.catmull(sh.pts, closed, 0.5), 0.3, closed);

  // What a building you drew is: what you said, or else what its name says.
  const buildingOf = (sh) => (BUILDINGS[sh.mark] ? sh.mark : buildingNamed(sh.name) || 'other');
  // A building as you drew it: { sh, id, type, round (the box round your loop), drew (the building
  // that fits it: as long and as deep as its kind is, and longer than a house) }.
  function drewOf(sh, tw) {
    const type = buildingOf(sh), round = boxRound(evenRing(sh.pts));
    return { sh, id: sh.id, type, round, drew: fitted(type, round, houseIn(tw) * 1.7) };
  }
  // The walls you drew on a street map, inked: [{ sh, pts, closed }].
  const wallsIn = (list) => list.filter((x) => x.kind === 'wall').map((sh) => ({ sh, pts: wallLine(sh), closed: !!sh.closed }));
  // Those of them that are a building's own: round one (or a few) of yours, with not much more
  // ground than it needs. What's inside is its grounds, where no houses are.
  const ownWalls = (walls, drawn, c) => walls.filter((w) => {
    const has = w.closed && !L.inPoly(c, w.pts) ? drawn.filter((b) => L.inPoly(b.drew.at, w.pts)).reduce((n, b) => n + b.drew.w * b.drew.d, 0) : 0;
    return has > 0 && Math.abs(L.area(w.pts)) < has * 3.5;
  });
  // The parts of a line that are in a box, as which of its points they are: [[from, to), ...].
  function runsIn(pts, box) {
    const out = [];
    for (let i = 0, from = -1; i <= pts.length; i++) {
      const on = i < pts.length && L.inBB(pts[i], box, 0);
      if (on && from < 0) from = i;
      if (!on && from >= 0) { if (i - from > 1) out.push([from, i]); from = -1; }
    }
    return out;
  }

  // The buildings you drew on a town's street map (list is all that's drawn on it), each standing
  // where there's room for it, as near as can be to where you drew it (seat, in sites.js). For
  // each, what drewOf() says, and { at, w, d, ang (its box: its front is the side at the bottom,
  // before it's turned), ring (its corners), bb, own (the id of the wall that's its own, or null) }.
  function seatsIn(tw, list, { ctx, rivers, roads }) {
    const { c } = tw, of = (kind) => list.filter((x) => x.kind === kind), walls = wallsIn(list), edge = tw.ring || (tw.r >= 8 ? wallOf(tw) : null), mr = placeIn(tw, ctx, rivers);
    const drawn = of('building').map((sh) => drewOf(sh, tw)), own = ownWalls(walls, drawn, c), streets = of('street').map((x) => lineIn(x, false)), open = of('square').concat(of('garden')).map((x) => lineIn(x, true)), done = [];
    for (const b of drawn) {
      const { at, w, d } = b.drew, loop = evenRing(b.sh.pts), size = Math.hypot(w, d), far = size * 1.7 + 4, box = [at[0] - far, at[1] - far, at[0] + far, at[1] + far];
      const wall = own.find((x) => L.inPoly(at, x.pts)) || null, inIt = (pts) => L.inPoly(at, pts), least = houseIn(tw) * 1.7, { long } = BUILDINGS[b.type];
      const boxy = (ring) => { const q = boxRound(ring); return Math.abs(L.area(ring)) > q.w * q.d * 0.84; };
      // (a street of yours that ends in the loop comes to the building: its front looks that way)
      const deep = (p) => (L.inPoly(p, loop) ? 1 : -1) * L.lineDist(p, loop, true), calls = new Map();
      for (const st of streets) {
        const [near, off] = [st[0], st[st.length - 1]].sort((p, q) => L.dist(p, at) - L.dist(q, at));
        if (deep(near) > -0.6 && L.dist(off, at) > L.dist(near, at) * 1.3 + 0.3) calls.set(st, off);
      }
      const lines = [], line = (pts, keep, more) => lines.push(Object.assign({ pts, closed: false, keep, guide: false }, more));
      for (const rd of roads) if (boxesMeet(rd.bb, box, 0)) for (const [i, j] of runsIn(rd.pts, box)) line(rd.pts.slice(i, j), 0.4, { guide: true, soft: true });
      for (const st of streets) if (!calls.has(st)) line(st, 0.4, { guide: true, soft: true });
      for (const rv of rivers) if (boxesMeet(rv.bb, box, 2)) for (const [i, j] of runsIn(rv.pts, box)) for (let k = i + 1; k < j; k++) line([rv.pts[k - 1], rv.pts[k]], Math.max(rv.half[k - 1], rv.half[k]) + 0.5);
      for (const x of of('canal')) line(lineIn(x, false), 0.95);
      if (edge) line(edge, 0.9, { closed: true, guide: true });
      if (L.dist(at, c) > mr) line([c], mr + 0.12);
      for (const ring of open) if (!inIt(ring)) line(ring, 0.35, { closed: true, guide: true });
      for (const o of done) line(o.ring, 0.75, { closed: true, guide: true });
      const others = open.filter((r) => !inIt(r)).concat(done.map((o) => o.ring)), round = walls.filter((x) => x.closed).map((x) => x.pts).concat(edge ? [edge] : []);
      const holds = (p) => round.every((r) => L.inPoly(p, r) === inIt(r)) && !others.some((r) => L.inPoly(p, r));
      const dry = (p) => ctx.onLand(p), wet = ctx.shore(at) < far ? (p) => !(dry(p) && dry([p[0] + 0.4, p[1]]) && dry([p[0] - 0.4, p[1]]) && dry([p[0], p[1] + 0.4]) && dry([p[0], p[1] - 0.4])) : null;
      let door = calls.size ? calls.values().next().value : null;
      if (!door) {
        const q = lines.filter((l) => l.guide && !l.closed).map((l) => L.nearest(at, l.pts)).reduce((p, o) => (o.d < p.d ? o : p), { d: L.dist(at, c) - mr, p: c });
        door = q.p;
      }
      const side = { at, w: b.round.d, d: b.round.w, ang: b.round.ang + Math.PI / 2 }, turned = fitted(b.type, side, least);
      const shapes = [b.drew, Object.assign(turned, { cost: 0.1 + Math.max(0, 1 - turned.w * turned.d / (w * d)) * 1.2 })];
      // (with less and less room to spare, if there isn't enough for more)
      let got = null;
      for (const spare of [1, 0.7, 0.45]) {
        const all = lines.concat(walls.map((x) => ({ pts: x.pts, closed: x.closed, keep: x === wall ? 0.3 + 0.65 * spare : 0.25 + 0.4 * spare, guide: !wall })));
        got = got || seat(shapes, { lines: all, wet, holds, ratio: [long * 0.75, long * 1.35], square: wall && boxy(wall.pts) ? boxRound(wall.pts).ang : null, loose: !boxy(loop), door, least });
      }
      if (!got) got = { at, w, d, ang: b.drew.ang };
      const ring = L.rect(got.at, got.w, got.d, got.ang);
      done.push(Object.assign(b, got, { ring, bb: L.bbox(ring), own: wall && wall.sh.id }));
    }
    return done;
  }
  // What stands in the middle of a town: what you chose, or else a building that suits its size.
  function heartIn(tw) {
    if (BUILDINGS[tw.sh.mark] || tw.sh.mark === 'square') return tw.sh.mark;
    const suit = tw.ring ? ['castle', 'palace', 'temple', 'hall'] : tw.r < 4.5 ? ['temple', 'manor', 'inn'] : ['hall', 'temple', 'market', 'manor'];
    return suit[seedOf(tw.sh) % suit.length];
  }

  // Whether there's land at a point, for the many points of a street map (all in box): from a fine
  // grid, and only right by a shore from the outlines themselves.
  function landIn(W, box) {
    const { shore, onLand } = W.ctx, mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], far = Math.hypot(box[2] - box[0], box[3] - box[1]) / 2;
    if (Math.abs(shore(mid)) > far + 4) return onLand(mid) ? () => true : () => false;
    const step = L.clamp(far / 200, 0.2, 0.6), g = { x0: box[0] - 1, y0: box[1] - 1, step, nx: Math.ceil((box[2] - box[0] + 2) / step) + 1, ny: Math.ceil((box[3] - box[1] + 2) / step) + 1 }, dry = new Uint8Array(g.nx * g.ny);
    for (const l of W.lands) if (boxesMeet(l.bb, box, 1)) L.fillRing(l.poly, g, dry);
    for (const l of W.lakes) if (boxesMeet(l.bb, box, 1)) L.fillRing(l.poly, g, dry, 0);
    // (2: right by a shore)
    const at = dry.slice(), by = [1, -1, g.nx, -g.nx, g.nx + 1, g.nx - 1, 1 - g.nx, -1 - g.nx];
    for (let j = 1; j < g.ny - 1; j++) for (let i = 1; i < g.nx - 1; i++) { const k = j * g.nx + i; if (dry[k] !== dry[k + 1] || dry[k] !== dry[k + g.nx]) for (const d of by) at[k + d] = at[k] = 2; }
    return (p) => {
      const i = Math.round((p[0] - g.x0) / step), j = Math.round((p[1] - g.y0) / step), v = i > 0 && j > 0 && i < g.nx - 1 && j < g.ny - 1 ? at[j * g.nx + i] : 2;
      return v === 2 ? onLand(p) : v === 1;
    };
  }

  // (city is the street map of the city it's in, or null)
  function genPlan(tw, W, city) {
    const sh = tw.sh, a = amountOf(sh), f = L.f2;
    const rnd = L.rng((seedOf(sh) ^ 0x5bd1e995) >>> 0);
    const c = tw.c, r = tw.r;
    const walled = !!tw.ring || r >= 8, mk = c.slice(), field = tw.ring ? cityField(tw) : null, big = L.clamp(r / 21, 1, 1.9);
    const mr = placeIn(tw, W.ctx, W.rivers);
    // How far out of town a point is: r at its edge.
    const far = field ? (p) => r - field.depth(p) : (p) => L.dist(p, c);
    const R2 = field ? r + OUT : r * 2.2, around = tw.bb.map((v, i) => v + (i < 2 ? r - R2 : R2 - r));
    const near = (bb) => boxesMeet(bb, around, 0), onLand = landIn(W, around);
    // The stretches of a line near the town, each as [from, to): which of its points they are.
    const spans = (pts) => {
      const out = [];
      let from = -1;
      for (let i = 0; i <= pts.length; i++) {
        const on = i < pts.length && far(pts[i]) < R2;
        if (on && from < 0) from = i;
        if (!on && from >= 0) { if (i - from > 1) out.push([from, i]); from = -1; }
      }
      return out;
    };
    const clip = (pts) => spans(pts).map(([i, j]) => pts.slice(i, j));
    const roadsL = [];
    W.roads.forEach((rd) => { if (near(rd.bb)) clip(rd.pts).forEach((p) => roadsL.push(p)); });
    const riversL = [];
    W.rivers.forEach((rv) => { if (near(rv.bb)) spans(rv.pts).forEach(([i, j]) => riversL.push({ pts: rv.pts.slice(i, j), half: rv.half.slice(i, j), sh: rv.sh })); });
    const ex = W.cityShapes.filter((x) => x.town === tw.id);
    // The streets, lanes and open places of the city it's in; and the towns that are in it, if it's
    // the city, each with the place in its middle, and your buildings' yards there.
    const [cityStreets, cityLanes] = city ? [city.ways.streets, city.ways.lanes].map((list) => list.flatMap(clip)) : [[], []], cityOpen = city ? city.ways.open.filter((o) => near(o.bb)) : [];
    const towns = field ? W.towns.filter((o) => !o.ring && field.depth(o.c) > -o.r).map((o) => ({ c: o.c, r: o.r, mr: placeIn(o, W.ctx, W.rivers) })) : [], inTowns = (p) => towns.some((o) => L.dist(p, o.c) < o.mr + 0.1);
    // A street out from the middle to each road that only passes by the town (unless it meets one
    // that goes in), and your own streets: one that stops just short of the middle, a road or
    // another street goes on to it.
    let uStreets = [];
    const comesIn = (rd) => rd.stops.some((s) => s.id === tw.id), ins = W.roads.filter(comesIn);
    for (const rd of W.roads) {
      if (comesIn(rd) || !near(rd.bb) || clip(rd.pts).some((pc) => pc.some((p) => ins.some((o) => L.inBB(p, o.bb, 0.5) && L.lineDist(p, o.pts) < 0.5)))) continue;
      const q = L.nearest(c, rd.pts);
      if (far(q.p) < r + INTO) uStreets.push(L.resample([q.p, c], 0.5));
    }
    for (const x of ex) {
      if (x.kind !== 'street') continue;
      const st = lineIn(x, false), others = roadsL.concat(uStreets);
      for (let end = 0; end < 2; end++) {
        const e = st[0], q = others.map((o) => L.nearest(e, o)).reduce((p, o) => (o.d < p.d ? o : p), { d: 0.9, p: e });
        const to = L.dist(e, mk) < mr + 0.9 ? mk : q.p;
        const d = L.dist(e, to);
        if (d > 0.02) {
          while (st.length > 2 && L.dist(st[0], to) < Math.max(0.9, d * 1.5)) st.shift();
          st.unshift(to.slice());
        }
        st.reverse();
      }
      uStreets.push(st);
    }
    // (a canal ends at the shore of the sea, a lake or a river it runs out into, and the water in it
    // a little way past that, so that its mouth is open)
    const dug = ex.filter((x) => x.kind === 'canal').map((x) => lineIn(x, false)), canals = dug.flatMap((cn) => pieces(cn, false, (p) => !onLand(p) || riversL.some((rv) => offWater(p, rv) < 0)));
    const mouths = canals.map((cn) => [0, 1].reduce((line) => { const e = line[line.length - 1], [x, y] = wayAt(line, line.length - 1, 2), q = [e[0] + x * 0.45, e[1] + y * 0.45], out = !onLand(q) || riversL.some((rv) => offWater(q, rv) < 0); return (out ? line.concat([q]) : line).slice().reverse(); }, cn));
    const squares = ex.filter((x) => x.kind === 'square').map((x) => lineIn(x, true)), sites = W.buildings.filter((b) => b.sh.town === tw.id);
    const gardens = ex.filter((x) => x.kind === 'garden').map((x) => lineIn(x, true));
    // Whether there's a river or a canal within pad of a point.
    const flow = web(), broadest = Math.max(0.48, ...riversL.flatMap((rv) => rv.half)), flows = riversL.length + canals.length > 0;
    for (const { pts, half } of riversL.concat(canals.map((pts) => ({ pts, half: null })))) for (let i = 1; i < pts.length; i++) flow.put({ half: half ? Math.max(half[i - 1], half[i]) : 0.48 }, [pts[i - 1], pts[i]]);
    const wet = (p, pad) => {
      let on = false;
      const R = pad + broadest;
      if (flows && R > 0) flow.each([p[0] - R, p[1] - R, p[0] + R, p[1] + R], (a, b, s) => { on = on || L.segDist(p, a, b) - s.half < pad; });
      return on;
    };
    // The walls you drew, and those of them that are a building's own (its grounds are inside).
    const yours = wallsIn(ex).map((w) => Object.assign(w, { bb: L.bbox(w.pts) })), byWall = (p, d, but) => yours.some((w) => w !== but && L.inBB(p, w.bb, d) && L.lineDist(p, w.pts, w.closed) < d), own = yours.filter((w) => sites.some((b) => b.own === w.sh.id)), grounds = own.map((w) => ({ pts: w.pts, bb: L.bbox(w.pts) }));
    // A city's own streets, squares, gardens and great buildings.
    const lay = field ? layCity(tw, W, field, roadsL.concat(uStreets), { onLand, wet, rivers: riversL.concat(canals.map((pts) => ({ pts, half: pts.map(() => 0.48) }))) }, squares.concat(gardens, sites.map((b) => L.rect(b.drew.at, b.drew.w, b.drew.d, b.drew.ang)), sites.map((b) => b.ring), own.map((w) => w.pts)), mr) : null;
    if (lay) gardens.push(...lay.parks);

    // The great buildings: yours, the one in the middle of town (unless one of yours is there), and
    // the city's, each with its front to a street and a yard round it.
    const ringOf = (st) => st.concat([st[0]]);
    const ways = roadsL.concat(uStreets, lay ? lay.avenues.concat(lay.rings.map(ringOf), lay.quays, lay.streets) : []).map((pts) => ({ pts, half: 0.31 })).concat(lay ? lay.inner.map(ringOf).concat(lay.paths, lay.lanes).map((pts) => ({ pts, half: 0.18 })) : []);
    const theirYards = field ? W.buildings.filter((b) => W.towns.some((o) => o.id === b.sh.town && !o.ring && field.depth(o.c) > -o.r)).map((b) => yard(b.type === 'arena', b)) : [];
    const great = [], yards = [], room = (at, rad) => !great.some((o) => L.dist(L.centroid(o.ring), at) < o.r + rad);
    const stand = (type, box, more) => {
      const o = Object.assign(standing(type, box, f), { type, box, yard: yard(type === 'arena', box) }, more);
      yards.push(o.yard);
      great.push(o);
    };
    for (const b of sites) stand(b.type, { at: b.at, w: b.w, d: b.d, ang: b.ang }, { sh: b.sh, own: b.own });
    const heart = heartIn(tw), middle = heart !== 'square' && !sites.some((b) => L.dist(b.drew.at, mk) < Math.hypot(b.drew.w, b.drew.d) / 2 + mr * 0.7);
    if (middle) {
      const { long } = BUILDINGS[heart], d = mr * 1.62 / Math.hypot(long, 1), all = roadsL.concat(uStreets, lay ? lay.avenues : []);
      const st = all.map((s) => L.nearest(c, s)).reduce((p, q, i) => (q.d < p.d ? { d: q.d, i, at: q.i } : p), { d: 1e3, i: -1 });
      const [A, B] = st.i < 0 ? [[0, 0], [1, 0]] : [all[st.i][st.at], all[st.i][Math.min(all[st.i].length - 1, st.at + 1)]];
      const seat = { at: mk, w: d * long, d, ang: Math.atan2(B[1] - A[1], B[0] - A[0]) };
      great.push(Object.assign(standing(heart, seat, f), { type: heart, middle: true, seat }));
    }
    const taken = (p, pad) => squares.concat(gardens).some((q) => L.inPoly(p, q)) || yards.some((y) => L.inBB(p, y.bb, pad) && (L.inPoly(p, y.ring) || L.lineDist(p, y.ring, true) < pad)) || grounds.some((g) => L.inBB(p, g.bb, 1.2) && (L.inPoly(p, g.pts) || L.lineDist(p, g.pts, true) < 1.2));
    // One of the city's own comes out to the street in front of it, as far as there's room.
    const outTo = (type, box) => {
      const d0 = ways.map((w) => L.nearest(box.at, w.pts)).reduce((p, q) => (q.d < p.d ? q : p), { d: 1e3, p: mk }).p, ang = (d0[1] - box.at[1]) * Math.cos(box.ang) - (d0[0] - box.at[0]) * Math.sin(box.ang) < 0 ? box.ang + Math.PI : box.ang;
      const nx = -Math.sin(ang), ny = Math.cos(ang), end = [box.at[0] + nx * 12, box.at[1] + ny * 12];
      let gap = 0, first = 12;
      for (const w of ways) for (let i = 1; i < w.pts.length; i++) {
        const q = L.segX(box.at, end, w.pts[i - 1], w.pts[i]), t = q ? L.dist(q, box.at) : 12;
        if (q && t < first && t > box.d * 0.4) { first = t; gap = t - w.half - fore(box) - box.d / 2; }
      }
      for (const u of [1, 0.8, 0.6, 0.4, 0.2]) {
        const to = { at: [box.at[0] + nx * gap * u, box.at[1] + ny * gap * u], w: box.w, d: box.d, ang }, ring = L.rect(to.at, to.w + 0.4, to.d + 0.4, ang), edge = L.resample(yard(false, to).ring, 0.5, true);
        if (edge.every((p) => onLand(p) && !wet(p, 0.2) && field.depth(p) > 0.9 && !taken(p, 0.2) && !byWall(p, 0.5)) &&
          !ways.some((w) => w.half > 0.2 && w.pts.some((p, i) => i && [0, 0.25, 0.5, 0.75].some((v) => L.inPoly([L.lerp(w.pts[i - 1][0], p[0], v), L.lerp(w.pts[i - 1][1], p[1], v)], ring))))) return to;
      }
      return Object.assign({}, box, { ang });
    };
    if (lay) for (const [type, box] of lay.great) if (room(box.at, Math.hypot(box.w, box.d) / 2)) { const to = outTo(type, box); if (!L.rect(to.at, to.w, to.d, to.ang).some((p) => taken(p, 0.1))) stand(type, to); }

    // Streets open into the yards, and stop there. The city's own go round a building's grounds,
    // not through them, on a lane outside their wall.
    const inYard = (p) => yards.concat(theirYards).some((y) => L.inBB(p, y.bb, 0) && L.inPoly(p, y.ring) && L.lineDist(p, y.ring, true) > 0.2);
    const inGrounds = (p) => grounds.some((g) => L.inBB(p, g.bb, 0.6) && (L.inPoly(p, g.pts) || L.lineDist(p, g.pts, true) < 0.6)), kept = (p) => inYard(p) || inGrounds(p) || inTowns(p) || cityOpen.some((o) => L.inBB(p, o.bb, 0) && L.inPoly(p, o.pts));
    uStreets = uStreets.flatMap((st) => (st.some(inYard) ? pieces(st, false, inYard) : [st]));
    const drew = uStreets.length; // (the first of them are yours)
    // The city's own streets keep apart, with room for houses between them: one that would run along
    // right beside another leaves that stretch out.
    const beyond = web(), sp = houseIn(tw), keepApart = (st) => { const got = apart(st, beyond.each, 0.45 + sp * 0.8, 1.6).filter((pc) => pc.length > 4); got.forEach((pc) => beyond.put(pc, pc)); return got; };
    if (lay) {
      uStreets.push(...lay.avenues.flatMap((st) => (st.some(kept) ? pieces(st, false, kept) : [st])));
      // A street comes down to the water and stops, on the street there, but for a few that go over
      // it: those that come to it squarely, a good way from the next bridge.
      const main = web(), bridged = [], dry = (p) => onLand(p) && !wet(p, 0.3);
      roadsL.concat(uStreets).forEach((st) => { main.put(st, st); beyond.put(st, st); over(st, (p) => wet(p, 0)).forEach((x) => bridged.push({ at: x.mid, far: 0 })); });
      const bridge = (st) => {
        for (const x of over(st, (p) => wet(p, 0.3))) {
          const a = st[Math.max(0, x.i - 1)], b = st[Math.min(st.length - 1, x.j + 1)], bank = Math.min(...riversL.map((rv) => { const q = L.nearest(x.mid, rv.pts); return q.d < 1.5 ? rv.half[q.i] * 2 + 0.6 : 1.6; }));
          if (onLand(x.mid) && [a, b].every((p) => dry(p) && field.depth(p) > 2) && x.long < bank * 1.4 && bridged.every((o) => L.dist(o.at, x.mid) > 6.5 * big)) bridged.push({ at: x.mid, far: x.long / 2 + 0.3 });
        }
      };
      const off = (p) => !onLand(p) || (wet(p, 0.3) && !bridged.some((o) => L.dist(p, o.at) < o.far)) || L.dist(p, mk) < mr || kept(p) || !!main.near(p, 0.62);
      const shut = (p) => !onLand(p) || wet(p, 0.2) || field.depth(p) < 1 || L.dist(p, mk) < mr || kept(p) || !!main.near(p, 0.62);
      const quays = lay.quays.flatMap((st) => pieces(st, false, shut)).filter((pc) => pc.length > 10).flatMap(keepApart);
      quays.forEach((st) => main.put(st, st));
      const lined = (st, closed) => { const line = L.resample(st, 0.25, closed); bridge(closed ? line.concat([line[0]]) : line); return pieces(line, closed, off).filter((pc) => pc.length > 4).flatMap(keepApart); };
      const rings = lay.rings.flatMap((st) => lined(st, true));
      rings.forEach((st) => main.put(st, st));
      uStreets.push(...quays, ...rings, ...lay.streets.flatMap((st) => lined(st, false)));
    }
    const wall = lay ? tw.ring : walled ? wallOf(tw) : null, inner = walled && !lay ? wall.map((p) => [c[0] + (p[0] - c[0]) * 0.9, c[1] + (p[1] - c[1]) * 0.875]) : null;
    const laneBad = (p) => !onLand(p) || wet(p, 0.3) || kept(p) || byWall(p, 0.45), near0 = (p) => laneBad(p) || L.dist(p, mk) < mr + 0.15;
    const lanes = inner ? pieces(inner, true, laneBad) : [];
    const net = web();
    roadsL.concat(uStreets).forEach((st) => net.put(st, st));
    for (const w of own) {
      const off = (p) => !onLand(p) || wet(p, 0.3) || inYard(p) || (field ? field.depth(p) < 0.6 : !!wall && !L.inPoly(p, wall)) || L.lineDist(p, w.pts, true) < 0.5 || byWall(p, 0.45, w) || !!net.near(p, 0.42);
      lanes.push(...pieces(goRound(w.pts, 0.64), true, off));
    }
    if (lay) {
      const shut = (p) => !onLand(p) || wet(p, 0.1) || field.depth(p) < 1 || kept(p) || byWall(p, 0.45) || L.dist(p, mk) < mr + 0.15 || !!net.near(p, 0.5);
      lanes.push(...lay.paths.flatMap((st) => pieces(st, false, shut)).filter((pc) => pc.length > 8).flatMap(keepApart));
      lanes.push(...lay.inner.concat(lay.lanes).flatMap((ln, i) => pieces(ln, i < lay.inner.length, (p) => near0(p) || !!net.near(p, 0.5))).filter((pc) => pc.length > 3).flatMap(keepApart));
    }
    lanes.forEach((ln) => net.put(ln, ln));
    const edges = web();
    yards.concat(theirYards).forEach((y) => edges.put(y, ringOf(y.ring)));
    // Where one of them stops just short of another (or of a yard) it goes on to it: straight on,
    // if there's one there, or else to the nearest. One that ends just past another ends at it,
    // and a stub that leads nowhere goes, as does a lane that comes straight back to the place it
    // left. Yours are only carried on.
    const passes = (p, q, but) => {
      for (let u = 0.12; u < 1; u += 0.12) {
        const at = [L.lerp(p[0], q[0], u), L.lerp(p[1], q[1], u)];
        if (!onLand(at) || wet(at, 0.1) || inYard(at) || byWall(at, 0.3, but) || grounds.some((g) => !(but && g.pts === but.pts) && L.inBB(at, g.bb, 0) && L.inPoly(at, g.pts))) return false;
      }
      return true;
    };
    const meets = (p, st) => L.dist(p, mk) < mr + 0.3 || !!net.near(p, 0.36, st) || towns.some((o) => L.dist(p, o.c) < o.mr + 0.4) || yards.concat(theirYards).some((y) => L.inBB(p, y.bb, 0.3) && (L.inPoly(p, y.ring) || L.lineDist(p, y.ring, true) < 0.3));
    // Where a line crosses another within 0.9 of its start: { i (the first of its points after that), p }, or null.
    const crossing = (line, st) => {
      for (let i = 1, run = 0; i < line.length && run < 0.9; i++) {
        const a = line[i - 1], b = line[i];
        let got = null;
        net.each([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], (A, B, id) => { const x = id !== st && L.segX(a, b, A, B); if (x && run + L.dist(a, x) < 0.9) got = x; });
        if (got) return { i, p: got };
        run += L.dist(a, b);
      }
      return null;
    };
    const joined = (st, mine) => {
      let line = st;
      for (let end = 0; end < 2; end++, line = line.slice().reverse()) {
        const e = line[0], b = line[Math.min(3, line.length - 1)], l = L.dist(e, b) || 1, reach = 2.1 * big;
        if (meets(e, st)) {
          const past = mine ? 0 : crossing(line, st), on = net.near(e, 0.36, st);
          if (past) line = [past.p].concat(line.slice(past.i));
          else if (on && on.d > 0.06) line = [on.p].concat(line.length > 2 && (on.p[0] - e[0]) * (e[0] - line[1][0]) + (on.p[1] - e[1]) * (e[1] - line[1][1]) < 0 ? line.slice(1) : line);
          continue;
        }
        if (field && (field.depth(e) < 0.6 || lay.doors.some((o) => L.dist(o.at, e) < 1))) continue;
        const but = mine ? own.find((w) => L.inPoly(b, w.pts)) : null, ahead = [e[0] + (e[0] - b[0]) / l * reach, e[1] + (e[1] - b[1]) / l * reach];
        const q = [net.near(e, reach, st), edges.near(e, reach)].reduce((p, o) => (o && (!p || o.d < p.d) ? o : p), null);
        // (but not back the way it came)
        const on = q && ((q.p[0] - e[0]) * (e[0] - b[0]) + (q.p[1] - e[1]) * (e[1] - b[1])) > -0.3 * l * q.d;
        let to = on && passes(e, q.p, but) ? q.p : null, best = to ? q.d : reach;
        for (const w of [net, edges]) w.each([Math.min(e[0], ahead[0]), Math.min(e[1], ahead[1]), Math.max(e[0], ahead[0]), Math.max(e[1], ahead[1])], (A, B, id) => {
          const x = id !== st && L.segX(e, ahead, A, B), d = x ? L.dist(x, e) * 0.7 : reach;
          if (d < best && passes(e, x, but)) { best = d; to = x; }
        });
        if (to) {
          // (it turns off to it before its end, rather than at a sharp corner there)
          const d = L.dist(to, e), sharp = ((to[0] - e[0]) * (e[0] - b[0]) + (to[1] - e[1]) * (e[1] - b[1])) / (d * l || 1) < 0.7, cum = L.cum(line);
          let from = 0;
          if (!mine && sharp) { while (from < line.length - 3 && cum[from] < d * 1.3) from++; while (from && !passes(line[from], to, but)) from--; }
          line = L.resample([to, line[from]], 0.3, false).slice(0, -1).concat(line.slice(from));
        } else if (!mine) {
          const i = line.findIndex((p) => meets(p, st)), long = L.cum(i < 0 ? line : line.slice(0, i + 1)).pop();
          if (i < 0 ? long < 4 * big : long < 2.6 * big) line = i < 0 ? [] : line.slice(i);
          if (line.length < 2) return [];
        }
      }
      return line;
    };
    const join = (list, yoursTo) => list.map((st, i) => {
      const mine = i < yoursTo, got = joined(st, mine), line = got.length > 1 && (mine || L.cum(got).pop() > 0.8) ? got : [];
      net.put(st, []);
      net.put(line, line);
      return line;
    }).filter((st) => st.length);
    const placeOf = (p) => (L.dist(p, mk) < mr + 0.36 ? mk : yards.concat(theirYards).find((y) => L.inBB(p, y.bb, 0.36) && (L.inPoly(p, y.ring) || L.lineDist(p, y.ring, true) < 0.36)));
    const leads = (st) => { const at = placeOf(st[0]); if (!at || at !== placeOf(st[st.length - 1]) || L.cum(st).pop() > 4 * big) return true; net.put(st, []); return false; };
    if (lay || own.length) for (let i = 0; i < 2; i++) { uStreets = join(uStreets, lay ? drew : uStreets.length); lanes.splice(0, lanes.length, ...join(lanes, 0).filter(leads)); } // (twice, as what one led to may have gone)
    if (lay) {
      const blind = (st) => [st[0], st[st.length - 1]].some((e) => field.depth(e) > 1 && !meets(e, st) && !lay.doors.some((o) => L.dist(o.at, e) < 1));
      lanes.push(...uStreets.splice(drew).filter((st) => (blind(st) ? true : (uStreets.push(st), false))));
    }
    // (and where a road of yours stops inside a city, a street goes on from it)
    if (lay) for (const st of roadsL) for (const e of [st[0], st[st.length - 1]]) {
      if (field.depth(e) < 0.6 || meets(e, st)) continue;
      const q = [net.near(e, 3 * big, st), edges.near(e, 3 * big)].reduce((p, o) => (o && (!p || o.d < p.d) ? o : p), null);
      if (q && passes(e, q.p, null)) { const on = L.resample([e, q.p], 0.3, false); uStreets.push(on); net.put(on, on); }
    }
    // (the city's gardens end at the streets and lanes round them, wherever those have come to be)
    if (lay) for (const ring of lay.parks) {
      const m = L.centroid(ring);
      ring.forEach((p, i) => {
        let u = 1;
        const far = L.dist(m, p);
        net.each([Math.min(m[0], p[0]) - 0.4, Math.min(m[1], p[1]) - 0.4, Math.max(m[0], p[0]) + 0.4, Math.max(m[1], p[1]) + 0.4], (a, b) => { const x = L.segX(m, p, a, b); if (x) u = Math.min(u, Math.max(0.2, (L.dist(m, x) - 0.4) / far)); });
        if (u < 1) ring[i] = [L.lerp(m[0], p[0], u), L.lerp(m[1], p[1], u)];
      });
    }
    // A yard that no street comes to has a drive to the nearest one, from the middle of a side.
    const drives = [];
    for (const o of great) {
      if (!o.yard || L.resample(o.yard.ring, 0.35, true).some((p) => net.near(p, 0.34) || L.dist(p, mk) < mr)) continue;
      const w = own.find((x) => x.sh.id === o.own), inside = grounds.find((g) => w && g.pts === w.pts);
      let best = null;
      o.yard.sides.forEach((e, i) => {
        const q = net.near(e, 8), far = L.dist(e, mk) - mr, to = q && q.d < far ? q : { d: far, p: mk }, cost = to.d * (i ? 1.4 : 1);
        const out = [L.lerp(e[0], o.box.at[0], 0.12), L.lerp(e[1], o.box.at[1], 0.12)]; // (from a little way inside the yard)
        const clear = (() => { for (let u = 0.1; u < 1; u += 0.08) { const p = [L.lerp(e[0], to.p[0], u), L.lerp(e[1], to.p[1], u)]; if (!onLand(p) || wet(p, 0.1) || byWall(p, 0.2, w) || yards.some((y) => y !== o.yard && L.inPoly(p, y.ring)) || grounds.some((g) => g !== inside && L.inPoly(p, g.pts))) return false; } return true; })();
        if (to.d < 8 && clear && (!best || cost < best.cost)) best = { cost, pts: L.resample([out, to.p], 0.3, false) };
      });
      if (best) { drives.push(best.pts); net.put(best.pts, best.pts); }
    }
    lanes.push(...drives);
    const mainSt = roadsL.concat(uStreets);
    // A path wanders from a point into the fields, for a good while (long, and up to half as much
    // again) or until it comes to a street, to water, to another town or to where stop(p, u) says.
    const path = (at, way, long, stop) => {
      const pts = [at], dice = L.rng((seedOf(sh) ^ L.hash('path' + f(at[0]) + f(way))) >>> 0), end = long * (1 + dice() * 0.5);
      let ang = way, bend = (dice() - 0.5) * 0.12;
      for (let u = 0; u < end; u += 0.3) {
        const e = pts[pts.length - 1], p = [e[0] + Math.cos(ang) * 0.3, e[1] + Math.sin(ang) * 0.3], by = u > 1 ? net.near(p, 0.6) : null;
        if (by) { pts.push(by.p); break; }
        if (!onLand(p) || wet(p, 0.4) || kept(p) || byWall(p, 0.45) || stop(p, u) || W.towns.some((o) => o !== tw && offTown(o, p) < 1)) break;
        pts.push(p);
        bend += (dice() - 0.5) * 0.036;
        ang += bend = L.clamp(bend, -0.054, 0.054);
      }
      return pts;
    };
    // A village that no road (or street of a city it's in) comes to has lanes of its own, out of its
    // middle and into the fields.
    const tracks = [];
    if (!lay && !mainSt.length && !cityStreets.length && !cityLanes.length) {
      const n = r < 5 ? 2 : r < 10 ? 3 : 4, a0 = rnd() * 6.283;
      for (let i = 0; i < n; i++) {
        const way = a0 + (i + (rnd() - 0.5) * 0.5) * 6.283 / n, st = path([mk[0] + Math.cos(way) * mr * 0.9, mk[1] + Math.sin(way) * mr * 0.9], way, r + 3, () => false), edge = st.findIndex((p) => L.dist(p, c) > r * 0.98), at = edge < 0 ? st.length - 1 : edge;
        if (at < 4) continue;
        const lane = st.slice(0, at + 1);
        lanes.push(lane); net.put(lane, lane);
        if (st.length - at > 5) tracks.push(st.slice(at));
      }
    }
    // The walls (the town's, and yours), with a gate wherever a road, a street or a drive crosses one.
    const walls = (wall ? [{ pts: wall, closed: true }] : []).concat(yours), gates = [];
    for (const { pts, closed } of walls) for (const st of mainSt.concat(drives)) if (!lay || pts !== wall || st.some((p) => field.depth(p) <= 0)) for (let i = 0; i < st.length - 1; i++) for (let j = closed ? 0 : 1; j < pts.length; j++) {
      const q = L.segX(st[i], st[i + 1], pts[j], pts[(j || pts.length) - 1]);
      if (q) gates.push({ at: q, st, half: drives.includes(st) ? 0.42 : GATE });
    }
    if (lay) for (const { at, st } of lay.doors) if (net.near(at, 0.8)) gates.push({ at, st, half: GATE }); // (an avenue ends just inside its gate)
    // (a street that crosses at a slant takes a wider one)
    const atGate = (p) => gates.some((g) => { const d = L.dist(p, g.at); return d < g.half || (d < 3 && L.lineDist(p, g.st) < g.half); });
    // Out of a gate that no road goes through there's a path into the fields.
    if (lay) tracks.push(...lay.doors.filter(({ at }) => net.near(at, 0.8)).map(({ at, st }) => { const [x, y] = wayAt(st, st.length - 1, 3); return path(at, Math.atan2(y, x), 8, (p, u) => u > 1 && field.depth(p) > -0.5); }).filter((st) => st.length > 6));
    // (the wall between two cities is drawn once, on the street map of one of them)
    const theirs = (tw.shared || []).filter((x) => x.id < tw.id).map((x) => ({ pts: x.pts, bb: L.bbox(x.pts) })), drawnThere = (p) => theirs.some((x) => L.inBB(p, x.bb, 0.3) && L.lineDist(p, x.pts) < 0.3);
    // (no stumps between two gates: only a tower there, if there's room for one)
    const between = [];
    const built = (w, least) => pieces(w.pts, w.closed, (p) => atGate(p) || wet(p, 0.25) || !onLand(p) || (w.pts === wall && drawnThere(p))).filter((pc) => {
      if (pc.length > least) return true;
      const mid = pc[pc.length >> 1];
      if (least > 2 && gates.some((g) => L.dist(g.at, mid) < 2) && !gates.some((g) => L.lineDist(mid, g.st) < 0.7) && !wet(mid, 0.36)) between.push(mid);
      return false;
    });
    // (nor a stretch across a river from the town, with nothing inside it)
    const guards = (pc) => pc.some((p) => net.near(p, 2.6 * big));
    const wallP = walls.filter((w) => !own.includes(w)).flatMap((w) => (w.pts === wall && flows ? built(w, 5).filter(guards) : built(w, 5))), fences = own.flatMap((w) => built(w, 2));
    // Its towers: at every corner, by the gates, and here and there along a long stretch. A
    // building's own wall is a lower one, with a post at each.
    const towers = [], posts = [], tower = (p) => { if (!towers.some((q) => L.dist(p, q) < 0.9) && !theirs.some((x) => L.dist(p, x.pts[0]) < 0.9 || L.dist(p, x.pts[x.pts.length - 1]) < 0.9)) towers.push(p); };
    between.forEach(tower);
    for (const x of tw.shared || []) if (x.id > tw.id) { tower(x.pts[0]); tower(x.pts[x.pts.length - 1]); }
    for (const pc of wallP) {
      const cum = L.cum(pc), at = [0].concat(L.cornersOf(pc), [pc.length - 1]), apart = lay ? 4 * Math.max(1, r / 18) : 4;
      for (const i of at) tower(pc[i]);
      for (let k = 1; k < at.length; k++) {
        const from = cum[at[k - 1]], len = cum[at[k]] - from, n = Math.round(len / apart);
        for (let i = 1; i < n; i++) tower(pc[L.idxAt(cum, from + len * i / n)]);
      }
      // (it ends at a tower: a stump past one goes)
      for (const end of [0, 1]) {
        const e = pc[end ? pc.length - 1 : 0], t = towers.find((q) => L.dist(e, q) < 0.9), k = t ? pc.reduce((m, p, i) => (L.dist(p, t) < L.dist(pc[m], t) ? i : m), 0) : -1;
        if (k > 0 && k < pc.length - 1 && L.dist(pc[k], t) < 0.3) { if (end) pc.splice(k + 1); else pc.splice(0, k); }
      }
    }
    for (const pc of fences) for (const i of [0].concat(L.cornersOf(pc), [pc.length - 1])) if (!posts.some((q) => L.dist(pc[i], q) < 0.7)) posts.push(pc[i]);
    const inside = (p) => (inner ? L.inPoly(p, inner) : L.dist(p, c) < r * 0.92);
    const streets = mainSt.concat(cityStreets), starts = streets.concat(lanes).filter((s) => s.length > 3), narrow = () => lanes.concat(cityLanes);
    const nL = lay ? 0 : Math.round(L.lerp(10, 24, a) * Math.pow(r / 11, 2)) + 3, forks = []; // (where each lane branches off, and its direction)
    for (let tries = 0, made = 0; made < nL && tries < nL * 6 && starts.length; tries++) {
      const src = starts[Math.floor(rnd() * starts.length)], i = 1 + Math.floor(rnd() * (src.length - 2));
      const side = rnd() < 0.5 ? -1 : 1, turn = (rnd() - 0.5) * 0.4, maxLen = 1.8 + rnd() * 4.2;
      const p0 = src[i];
      if (!inside(p0) || L.dist(p0, mk) < mr + 0.8) continue;
      const pa = src[i - 1], pb = src[i + 1];
      const ang = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) + side * Math.PI / 2 + turn;
      if (forks.some((k) => L.dist(k.p, p0) < 1.4 && Math.cos(k.ang - ang) > 0)) continue;
      const pts = [p0], fork = { p: p0, ang };
      let len = 0, beside = 0;
      while (len < maxLen) {
        const last = pts[pts.length - 1], q = [last[0] + Math.cos(ang) * 0.3, last[1] + Math.sin(ang) * 0.3];
        if (!inside(q) || laneBad(q) || L.dist(q, mk) < mr + 0.15) break;
        pts.push(q); len += 0.3;
        // (it ends in the first street it comes to)
        const into = len > 0.9 && (streets.find((st) => st !== src && L.lineDist(q, st) < 0.42) || narrow().find((ln) => ln !== src && L.lineDist(q, ln) < 0.36));
        if (into) { pts.push(L.nearest(q, into).p); break; }
        // (not one that runs along beside another, with no room for houses between them)
        if (len > 1 && net.near(q, 1.1, src)) beside += 0.3;
      }
      if (beside < 1.3 && len >= (net.near(pts[pts.length - 1], 0.1, src) ? 1.2 : 2)) { lanes.push(pts); net.put(pts, pts); forks.push(fork); made++; }
    }

    // Everything a house must keep clear of, filed by where it is so a house only checks
    // what's near it: [a, b, how far to keep, do houses line up with it]. (clear is how far, or
    // says it for each piece of the line.)
    const CELL = 2, segGrid = new Map();
    const addSegs = (pts, clear, street) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const keep = typeof clear === 'function' ? clear(i) : clear, s = [pts[i], pts[i + 1], keep, street], A = pts[i], B = pts[i + 1], pad = keep + 0.05;
        const x0 = Math.floor((Math.min(A[0], B[0]) - pad) / CELL), x1 = Math.floor((Math.max(A[0], B[0]) + pad) / CELL);
        const y0 = Math.floor((Math.min(A[1], B[1]) - pad) / CELL), y1 = Math.floor((Math.max(A[1], B[1]) + pad) / CELL);
        for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
          const k = gx + ',' + gy, b = segGrid.get(k);
          if (b) b.push(s); else segGrid.set(k, [s]);
        }
      }
    };
    streets.forEach((st) => addSegs(st, 0.34, true));
    narrow().forEach((ln) => addSegs(ln, 0.21, true));
    riversL.forEach((rv) => addSegs(rv.pts, (i) => Math.max(rv.half[i], rv.half[i + 1]) + 0.15, false));
    canals.forEach((cn) => addSegs(cn, 0.56, false));
    tracks.forEach((st) => addSegs(st, 0.2, true));
    // (the whole line of a wall, and its towers: nothing's built in the gaps at its gates)
    walls.filter((w) => !own.includes(w)).forEach(({ pts, closed }) => addSegs(closed ? ringOf(pts) : pts, 0.3, true));
    towers.forEach((q) => addSegs([q, [q[0] + 0.01, q[1]]], 0.42, false));
    // (and the open ground: squares, gardens, yards, and the grounds inside a building's own wall)
    const open = squares.concat(gardens, yards.concat(theirYards).map((y) => y.ring), cityOpen.map((o) => o.pts), grounds.map((g) => g.pts)).map((pts) => ({ pts, bb: L.bbox(pts) }));
    open.forEach((o, i) => addSegs(L.resample(ringOf(o.pts), 0.6, false), i < open.length - grounds.length ? 0.07 : 0.24, true));
    const dens = L.lerp(0.82, 1, a);
    // (and what's inside the city next to it)
    const nextTo = W.towns.filter((o) => o !== tw && o.ring && boxesMeet(o.bb, tw.bb, 4));
    const bare = (p) => !open.some((o) => L.inBB(p, o.bb, 0) && L.inPoly(p, o.pts)) && !(lay && nextTo.some((o) => L.inBB(p, o.bb, 0) && L.inPoly(p, o.ring)));
    const hit = (p) => {
      if (L.dist(p, mk) < mr + 0.1 || towns.some((o) => L.dist(p, o.c) < o.r * 1.1)) return true;
      const b = segGrid.get(Math.floor(p[0] / CELL) + ',' + Math.floor(p[1] / CELL));
      if (b) for (const s of b) if (L.segDist(p, s[0], s[1]) < s[2]) return true;
      return false;
    };
    let baseAng = 0, bestD = Infinity;
    for (const st of mainSt) for (let i = 0; i < st.length - 1; i++) {
      const d = L.segDist(c, st[i], st[i + 1]);
      if (d < bestD) { bestD = d; baseAng = Math.atan2(st[i + 1][1] - st[i][1], st[i + 1][0] - st[i][0]); }
    }
    const homes = crowd(sp * 1.05);
    const stood = [];
    let houseD = '', roofD = '', shadeD = '';
    const inWall = lay ? (q) => field.depth(q) > 0.45 : (q) => L.inPoly(q, wall);
    const house = (q, w, dep, ang, chance, outsideOK) => {
      if (chance <= 0 || !onLand(q) || hit(q)) return false;
      if (wall ? !outsideOK && !inWall(q) : L.dist(q, c) > r * 1.05) return false;
      const h = { x: q[0], y: q[1], w: w / 2, d: dep / 2, c: Math.cos(ang), s: Math.sin(ang) };
      if (!homes.free(h)) return false;
      const k = L.rect(q, w, dep, ang), within = field ? field.depth(q) > 0 : true;
      if (k.some((p) => !onLand(p) || (field && field.depth(p) > 0 !== within))) return false;
      // (all round its edge, about every half unit)
      const nu = Math.ceil(w / 0.45), nv = Math.ceil(dep / 0.45);
      for (let i = 0; i < 2 * (nu + nv); i++) {
        const [u, v] = i < nu ? [i / nu, 0] : i < nu + nv ? [1, (i - nu) / nv] : i < 2 * nu + nv ? [1 - (i - nu - nv) / nu, 1] : [0, 1 - (i - 2 * nu - nv) / nv], x = (u - 0.5) * w, y = (v - 0.5) * dep;
        const p = [q[0] + x * h.c - y * h.s, q[1] + x * h.s + y * h.c];
        if (hit(p) || !bare(p)) return false;
      }
      homes.add(h);
      stood.push({ at: q, w, d: dep, ang });
      const [roof, shade] = roofOf(q, w, dep, ang, k, f);
      houseD += L.pathOf(k, true, f);
      roofD += roof;
      shadeD += shade;
      return true;
    };
    // Houses along both sides of a street (or a yard, a square), each as big as there's room for:
    // wall to wall in the middle of town, with an alley here and there, and further apart towards
    // its edge. Behind them is a second row, of smaller ones with yards between (back).
    const front = (st, half, outsideOK, back) => {
      const pts = L.resample(st, 0.15, false), cum = L.cum(pts), len = cum[cum.length - 1];
      for (const side of [-1, 1]) {
        let u = rnd() * 0.6;
        while (u < len - 0.3) {
          const w = sp * (back ? 0.4 + rnd() * 0.34 : 0.56 + rnd() * 0.4), dep = sp * (back ? 0.45 + rnd() * 0.25 : 0.78 + rnd() * 0.22), roll = rnd(), spread = rnd();
          const i = Math.min(pts.length - 1, L.idxAt(cum, u + w / 2)), p = pts[i], pa = pts[Math.max(0, i - 2)], pb = pts[Math.min(pts.length - 1, i + 2)];
          const ang = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]), loose = L.smooth(r * 0.45, r, far(p));
          const gap = back ? sp * (0.12 + spread * 0.6) : 0.035 + (spread < 0.1 ? sp * 0.3 : spread * loose * sp * 0.28);
          const at = (dp) => { const off = half + 0.07 + (back ? sp * 1.1 : 0) + dp / 2; return [p[0] - Math.sin(ang) * side * off, p[1] + Math.cos(ang) * side * off]; };
          const q = at(dep), dc = far(q);
          let pr = dens;
          if (wall && !inWall(q)) pr = outsideOK ? dens * 0.8 * (1 - L.smooth(r, r * 1.7, dc)) : 0;
          if (!wall) pr *= L.smooth(r * 1.15, r * 0.4, dc);
          if (roll < pr) [[1, 1], [1, 0.72], [0.8, 0.8], [0.8, 0.55], [0.6, 0.6]].some(([kw, kd]) => house(at(dep * kd), w * kw, dep * kd, ang, pr, outsideOK));
          u += w + gap;
        }
      }
    };
    roadsL.concat(uStreets, cityStreets).forEach((st) => front(st, 0.31, true));
    narrow().forEach((ln) => front(ln, 0.18, false));
    yards.forEach((y) => front(ringOf(y.ring), 0.03, false));
    if (wall) { mainSt.forEach((st) => front(st, 0.31, false, true)); lanes.forEach((ln) => front(ln, 0.18, false, true)); }
    // The blocks between the streets fill with houses lined up with the nearest street.
    const orient = (p) => {
      let best = 3.2, ang = null;
      const gx = Math.floor(p[0] / CELL), gy = Math.floor(p[1] / CELL);
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
        const b = segGrid.get((gx + i) + ',' + (gy + j));
        if (!b) continue;
        for (const s of b) {
          if (!s[3]) continue;
          const d = L.segDist(p, s[0], s[1]);
          if (d < best) { best = d; ang = Math.atan2(s[1][1] - s[0][1], s[1][0] - s[0][0]); }
        }
      }
      return ang;
    };
    const ext = walled ? r : r * 1.1, sp2 = sp * 0.95, keepIn = L.lerp(0.65, 0.95, a);
    const [fx0, fy0, fx1, fy1] = lay ? [tw.bb[0] - c[0], tw.bb[1] - c[1], tw.bb[2] - c[0], tw.bb[3] - c[1]] : [-ext, -ext, ext, ext];
    for (let gy = fy0; gy <= fy1; gy += sp2) {
      for (let gx = fx0; gx <= fx1; gx += sp2) {
        const j1 = rnd(), j2 = rnd(), j3 = rnd(), j4 = rnd();
        const q = [c[0] + gx + (j1 - 0.5) * sp2 * 0.22, c[1] + gy + (j2 - 0.5) * sp2 * 0.22];
        if (j4 > (wall ? keepIn * 0.45 : keepIn * L.smooth(r * 1.1, r * 0.35, L.dist(q, c)))) continue;
        if (lay && !inWall(q)) continue;
        const o = orient(q);
        const hw = sp * (0.65 + j3 * 0.3), hd = sp * (0.6 + j1 * 0.3), ha = o === null ? baseAng + (j2 - 0.5) * 0.3 : o;
        [1, 0.8, 0.62, 0.48].some((k) => house(q, hw * k, hd * k, ha, 1, false));
      }
    }
    // The open places, all wound the same way so that where two overlap they're one. A yard right by
    // the middle of town opens onto it.
    const places = squares.concat(yards.map((y) => y.ring), yards.flatMap((y) => {
      const by = L.resample(y.ring, 0.15, true).map((p) => ({ p, d: L.dist(p, mk) })).filter((o) => o.d > mr - 0.2 && o.d < mr + 0.6), m = L.centroid(y.ring), way = Math.atan2(m[1] - mk[1], m[0] - mk[0]);
      if (by.length < 3) return [];
      for (const o of by) { const t = Math.atan2(o.p[1] - mk[1], o.p[0] - mk[0]) - way; o.t = Math.atan2(Math.sin(t), Math.cos(t)); }
      by.sort((p, q) => p.t - q.t);
      return [by.map((o) => o.p).concat(by.slice().reverse().map((o) => [L.lerp(mk[0], o.p[0], (mr - 0.2) / o.d), L.lerp(mk[1], o.p[1], (mr - 0.2) / o.d)]))];
    })).map((ring) => (L.area(ring) > 0 ? ring.slice().reverse() : ring));
    // Trees in the gardens, and in the grounds of a building with a wall of its own.
    const offPaths = (p, rad) => !yards.some((y) => L.inBB(p, y.bb, 1) && (L.inPoly(p, y.ring) || L.lineDist(p, y.ring, true) < rad + 0.12)) && !net.near(p, 0.3 + rad);
    const trees = gardens.concat(grounds.map((g) => g.pts)).flatMap((ring, i) => grove(ring, (seedOf(sh) ^ L.hash('grove' + i)) >>> 0, (p, rad) => onLand(p) && !wet(p, rad) && offPaths(p, rad))).map((t) => crown(t, f));
    // The words on the street map: the town's name above it, your districts and buildings (one
    // you've given no name goes by what it is), what you put in the middle, the river through it,
    // and where each road leads (a placeholder name isn't lettered there). id is the shape each is
    // about.
    const labels = [];
    // How far words along a line are turned (degrees), so that they're never upside down.
    const upright = (ang) => { const deg = ang * 180 / Math.PI; return deg > 90 ? deg - 180 : deg < -90 ? deg + 180 : deg; };
    // (box is what the town's name goes round, if there's no room for it above)
    const tall = walled ? r * 0.727 : r * 0.85, box = lay ? tw.bb : [c[0] - tall, c[1] - tall, c[0] + tall, c[1] + tall];
    labels.push({ type: 'title', id: sh.id, text: sh.name, at: [(box[0] + box[2]) / 2, box[1] - 2.1], box: [box[0] - 2.1, box[1] - 2.1, box[2] + 2.1, box[3] + 2.1] });
    for (const g of W.districts) if (g.sh.town === tw.id) labels.push({ type: 'district', id: g.sh.id, text: g.sh.name, area: g, draft: !g.sh.canon });
    for (const o of great) if (o.sh) labels.push({ type: 'building', id: o.sh.id, text: ownName(o.sh) ? o.sh.name : BUILDINGS[o.type].name, own: ownName(o.sh), draft: !o.sh.canon, at: L.centroid(o.ring), box: L.bbox(o.ring) });
    if (sh.mark && middle) labels.push({ type: 'building', id: sh.id, text: BUILDINGS[heart].name, own: false, at: mk, box: [mk[0] - mr, mk[1] - mr, mk[0] + mr, mk[1] + mr] });
    const rv0 = riversL.slice().sort((x, y) => L.nearest(c, x.pts).d - L.nearest(c, y.pts).d)[0];
    if (rv0 && ownName(rv0.sh)) {
      const q = L.nearest(c, rv0.pts), A = rv0.pts[q.i], B = rv0.pts[Math.min(rv0.pts.length - 1, q.i + 1)];
      labels.push({ type: 'water', id: rv0.sh.id, text: rv0.sh.name, at: q.p, rot: upright(Math.atan2(B[1] - A[1], B[0] - A[0])) });
    }
    // Each way out of town along a road, to the next town on it.
    const waysOut = W.roads.flatMap((rd) => rd.stops.flatMap((s, k) => (s.id !== tw.id ? [] : [
      { id: rd.sh.id, pts: rd.pts.slice(0, s.i + 1).reverse(), to: rd.stops[k - 1] }, { id: rd.sh.id, pts: rd.pts.slice(s.i), to: rd.stops[k + 1] }
    ])));
    // (their words keep off the walls: this town's, and any you drew round the next one)
    const barred = wallP.concat(W.cityShapes.filter((x) => x.kind === 'wall' && x.town !== tw.id).map((x) => (x.closed ? x.pts.concat([x.pts[0]]) : x.pts)));
    waysOut.forEach((way) => {
      const { id, pts, to } = way, ot = to && to.id !== tw.id && W.towns.find((x) => x.id === to.id);
      if (!ot || !ownName(ot.sh)) return;
      // Its words go beside the road, about r * 1.25 out, or near there (and past where it leaves
      // any other road it runs out of town with): the places for them, the best first (names.js
      // picks one). They're better on the right going out, so that the next town's go on the other
      // side.
      let own = r;
      for (const o of waysOut) {
        if (o === way) continue;
        let i = 1;
        while (i < pts.length - 1 && L.dist(pts[i], c) < r * 4 && (L.dist(pts[i], c) < mr + 1.5 || L.nearest(pts[i], o.pts).d < 1.2)) i++;
        if (far(pts[i]) > r) own = Math.max(own, far(pts[i]));
      }
      const past = lay ? Math.min(5, r * 0.25) : r * 0.25, best = own + past;
      const cum = L.cum(pts), half = 0.3 + 0.08 * ot.sh.name.length, spots = []; // (half: about half as long as the words are, close up)
      const put = (i) => {
        const A = pts[Math.max(0, i - 1)], B = pts[Math.min(pts.length - 1, i + 1)], ang = Math.atan2(B[1] - A[1], B[0] - A[0]), ux = Math.cos(ang), uy = Math.sin(ang);
        for (const side of [1, -1]) {
          const at = [pts[i][0] - uy * 1.2 * side, pts[i][1] + ux * 1.2 * side];
          const across = [-1, -0.5, 0, 0.5, 1].filter((u) => barred.some((pc) => L.lineDist([at[0] + ux * half * u, at[1] + uy * half * u], pc) < 0.6)).length;
          spots.push({ at, rot: upright(ang), cost: across * 6 + Math.abs(far(pts[i]) - best) + (side > 0 ? 0 : 1.5) });
        }
      };
      for (let i = 1, last = -Infinity; i < pts.length - 1; i++) {
        const out = far(pts[i]);
        if (out < own || out > own + (lay ? 12 : r) || cum[i] - last < (lay ? 2 : r * 0.2)) continue;
        last = cum[i];
        put(i);
      }
      if (!spots.length) put(pts.length >> 1); // (the next town's too near for that)
      spots.sort((p, q) => p.cost - q.cost);
      labels.push({ type: 'road', id, text: 'to ' + ot.sh.name, at: spots[0].at, rot: spots[0].rot, spots });
    });
    const draw = (arr, closed) => arr.map((x) => L.pathOf(x, closed, f)).join('');
    // The bridges, wherever a road, a street or a lane goes over water.
    const bridges = mainSt.map((st) => [st, 0.31]).concat(lanes.map((ln) => [ln, 0.18])).flatMap(([st, half]) => { const line = L.resample(st, 0.2, false); return over(line, (p) => !onLand(p) || wet(p, 0)).flatMap((x) => parapets(line, x, half)).flatMap((side) => pieces(side, false, (p) => { const q = net.near(p, 0.4, st); return !!q && (q.d < 0.26 || !lanes.includes(q.id)); }, 0.12)); }).filter((side) => side.length > 3);
    const middleRing = Array.from({ length: 40 }, (_, i) => [mk[0] + Math.cos(i * Math.PI / 20) * (mr + 0.05), mk[1] + Math.sin(i * Math.PI / 20) * (mr + 0.05)]);
    return {
      ways: { mains: mainSt, canals, streets: uStreets, lanes, open: places.concat(gardens, grounds.map((g) => g.pts), [middleRing]).map((pts) => ({ pts, bb: L.bbox(pts) })) },
      labels,
      bridges, bridgeD: draw(bridges, false), piers: lay ? lay.piers : [], tracks, trackD: draw(tracks, false),
      wallD: draw(wallP, false), fenceD: draw(fences, false), towerD: towers.map((q) => L.circ(q, 0.36, f)).concat(posts.map((q) => L.circ(q, 0.2, f))).join(''),
      laneD: draw(lay ? lanes.concat(lay.piers) : lanes, false), ustreetD: draw(uStreets, false), canalD: draw(canals, false), canalInD: draw(mouths, false),
      plazaD: L.circ(mk, mr, f) + draw(places, true), groundsD: draw(grounds.map((g) => g.pts), true),
      gardenD: draw(gardens, true) + great.map((o) => o.green).join(''), groveD: trees.map((t) => t[0]).join(''), groveShadeD: trees.map((t) => t[1]).join(''), houseD, roofD, shadeD,
      greatD: great.map((o) => o.solid).join(''), greatInkD: great.map((o) => o.ink).join(''), greatShadeD: great.map((o) => o.shade).join(''),
      halls: great.map((o) => L.bbox(o.ring)), stands: great.map((o) => ({ type: o.type, at: L.centroid(o.ring) })), homes: stood, wall: wall || null,
      builds: great.map((o) => Object.assign({ type: o.type, sh: o.sh || null, middle: !!o.middle }, o.box || o.seat)),
      districtD: W.districts.filter((g) => g.sh.town === tw.id).flatMap((g) => g.front).map((q) => L.pathOf(q, false, f)).join('')
    };
  }

  /* ---------- How a city is laid out ---------- */

  // How deep inside a city's outline points are, over a grid that goes a little way out past it:
  // { depth(p) (below 0 outside), D (for every point of the grid), g, deepest }.
  function cityField(tw) {
    const { bb, r, ring } = tw, pad = 17, step = L.clamp(r / 40, 0.3, 1.2);
    const g = { x0: bb[0] - pad, y0: bb[1] - pad, step, nx: Math.ceil((bb[2] - bb[0] + pad * 2) / step) + 1, ny: Math.ceil((bb[3] - bb[1] + pad * 2) / step) + 1 };
    const inside = L.fillRing(ring, g, new Uint8Array(g.nx * g.ny)), D = L.distance(inside, g.nx, g.ny);
    let deepest = 0;
    for (let k = 0; k < D.length; k++) { D[k] *= inside[k] ? step : -step; if (D[k] > deepest) deepest = D[k]; }
    const depth = (p) => {
      const i = Math.round((p[0] - g.x0) / step), j = Math.round((p[1] - g.y0) / step);
      return i >= 0 && j >= 0 && i < g.nx && j < g.ny ? D[j * g.nx + i] : -1e6;
    };
    return { depth, D, g, deepest };
  }

  // What's nearer to each of some points than to the rest, out to far from it (a Voronoi
  // diagram): for each, { pts (its corners), by (which point is across the side from each corner
  // to the next, or -1) }.
  function cellsOf(points, far) {
    return points.map((p, i) => {
      let pts = [[p[0] - far, p[1] - far], [p[0] + far, p[1] - far], [p[0] + far, p[1] + far], [p[0] - far, p[1] + far]], by = [-1, -1, -1, -1];
      points.forEach((q, j) => {
        if (j === i || Math.abs(q[0] - p[0]) > far * 2 || Math.abs(q[1] - p[1]) > far * 2) return;
        const nx = q[0] - p[0], ny = q[1] - p[1], half = (q[0] * q[0] + q[1] * q[1] - p[0] * p[0] - p[1] * p[1]) / 2, past = (v) => v[0] * nx + v[1] * ny - half;
        const out = [], ob = [];
        for (let k = 0; k < pts.length; k++) {
          const A = pts[k], B = pts[(k + 1) % pts.length], a = past(A), b = past(B), X = () => [A[0] + (B[0] - A[0]) * a / (a - b), A[1] + (B[1] - A[1]) * a / (a - b)];
          if (a <= 0) { out.push(A); ob.push(by[k]); if (b > 0) { out.push(X()); ob.push(j); } } else if (b <= 0) { out.push(X()); ob.push(by[k]); }
        }
        pts = out;
        by = ob;
      });
      return { pts, by };
    });
  }

  // A city's streets and great buildings, all inside its outline (field, from cityField). roads
  // are those that come in already, onLand(p) and wet(p, pad) say where there's water, rivers are
  // those that go through it (and its canals), mine are the squares, gardens and buildings you
  // drew, and mr is how big the place in the middle is. { avenues (from the middle to its other
  // gates), doors (those gates: [{ at, st (its avenue) }]), rings (round the old town), quays and
  // paths (the streets, and the lanes, along the water), streets (between its wards), lanes
  // (between its blocks), inner (along the inside of the wall), great (its great buildings: [what
  // each is, the box it stands in]), parks, piers }.
  function layCity(tw, W, field, roads, { onLand, wet, rivers }, mine, mr) {
    const { c, r, bb } = tw, { depth, deepest } = field, a = amountOf(tw.sh), rnd = L.rng((seedOf(tw.sh) ^ 0x3c6ef372) >>> 0);
    const big = L.clamp(r / 21, 1, 1.9), size = L.lerp(7.6, 5.6, a) * big; // (as in houseIn)
    const ringsAt = (deep, eps) => L.contours(field.D, field.g, deep).filter(([, area]) => Math.abs(area) > 14).map(([pts]) => L.straight(pts, eps, 0.5, true));
    const inner = ringsAt(1.5, field.g.step * 0.9), rings = deepest > 9 ? ringsAt(deepest * 0.5, bendOf(Math.PI * r * r) * 0.8) : [];
    // Gates: where roads come in, one between it and each city next to it, and one more wherever
    // it would be a long way round without any. An avenue runs to each, straight or with one bend.
    const ways = [], most = L.clamp(Math.round(2 + r / 9), 3, 6), avenues = [], doors = [], shared = tw.shared || [];
    for (const st of roads) for (let i = 1; i < st.length; i++) if (depth(st[i - 1]) > 0 !== depth(st[i]) > 0) ways.push(Math.atan2(st[i][1] - c[1], st[i][0] - c[0]));
    for (const x of shared) {
      const cum = L.cum(x.pts), long = cum[cum.length - 1], i = L.idxAt(cum, long / 2), at = x.pts[i], far = L.dist(c, at);
      if (long < 4 || far < 3 || roads.some((st) => L.lineDist(at, st) < 4)) continue;
      const pts = L.resample([c, [L.lerp(c[0], at[0], 1 + 0.4 / far), L.lerp(c[1], at[1], 1 + 0.4 / far)]], 0.5, false);
      if (pts.every(onLand)) { avenues.push(pts); ways.push(Math.atan2(at[1] - c[1], at[0] - c[0])); }
    }
    for (let i = 0, none = []; i < 16 && ways.length < most; i++) {
      const all = ways.concat(none), gap = all.length ? widest(all) : { wide: 6.283, at: rnd() * 6.283 };
      if (gap.wide < 1.7) break;
      const th = gap.at + (rnd() - 0.5) * 0.45, th2 = th + (rnd() - 0.5) * 0.7, turnAt = r * (0.3 + rnd() * 0.35);
      const line = [c.slice()], bent = [c[0] + Math.cos(th) * turnAt, c[1] + Math.sin(th) * turnAt];
      for (let u = 0.5; u < r * 5; u += 0.5) {
        const p = u <= turnAt ? [c[0] + Math.cos(th) * u, c[1] + Math.sin(th) * u] : [bent[0] + Math.cos(th2) * (u - turnAt), bent[1] + Math.sin(th2) * (u - turnAt)];
        if (!onLand(p)) break;
        line.push(p);
        if (depth(p) < -0.1) break; // (just outside the wall)
      }
      let pts = line.length > 8 ? L.resample(L.chaikin(L.chaikin([line[0], line[Math.min(line.length >> 1, Math.round(turnAt / 0.5))], line[line.length - 1]])), 0.5, false) : line, end = pts[pts.length - 1];
      if (pts.length < 8 || !pts.every(onLand) || shared.some((x) => L.lineDist(end, x.pts) < 2) || over(pts, (p) => wet(p, 0)).some((x) => x.long > 4 * big)) { none.push(th); continue; }
      ways.push(th);
      if (depth(end) < 0) {
        let k = pts.length - 1;
        while (k > 1 && !L.inPoly(pts[k - 1], tw.ring)) k--;
        const at = tw.ring.reduce((m, q, i) => m || L.segX(pts[k - 1], pts[k], q, tw.ring[(i + 1) % tw.ring.length]), null) || pts[k];
        doors.push({ at, st: pts });
        const cum = L.cum(pts.slice(0, k).concat([at])), to = L.idxAt(cum, cum[k] - 0.36), t = (cum[k] - 0.36 - cum[to - 1]) / (cum[to] - cum[to - 1] || 1), A = pts[to - 1], B = to === k ? at : pts[to];
        pts = pts.slice(0, to).concat([[L.lerp(A[0], B[0], t), L.lerp(A[1], B[1], t)]]);
      }
      avenues.push(pts);
    }
    // The streets along the water: on both banks of a river (a lane, by a small one), and along the
    // shore of a lake or the sea.
    const quays = [], paths = [], shores = [];
    for (const rv of rivers) {
      const pts = [], half = [];
      rv.pts.forEach((p, i) => { const b = rv.pts[i + 1], n = b ? Math.max(1, Math.ceil(L.dist(p, b) / 0.4)) : 1; for (let k = 0; k < n; k++) { pts.push(b ? [L.lerp(p[0], b[0], k / n), L.lerp(p[1], b[1], k / n)] : p); half.push(b ? L.lerp(rv.half[i], rv.half[i + 1], k / n) : rv.half[i]); } });
      const broad = half.reduce((s, v) => s + v, 0) / half.length > 0.62, off = broad ? 0.58 : 0.4;
      for (const side of [1, -1]) (broad ? quays : paths).push(alongside(pts, side, (i) => half[i] + off, (p) => offWater(p, rv) > off * 0.94, broad ? 0.16 : 0.1));
    }
    for (const g of W.lands.concat(W.lakes)) if (boxesMeet(bb, g.bb, 0)) for (const line of pieces(g.poly, true, (p) => depth(p) < 0)) {
      const pts = L.resample(line, 0.5, false), land = [0, 0];
      pts.forEach((p, i) => { const [x, y] = wayAt(pts, i, 2); [1, -1].forEach((s, k) => { land[k] += onLand([p[0] + y * s * 0.8, p[1] - x * s * 0.8]) ? 1 : 0; }); });
      if (pts.length < 6 || Math.abs(land[0] - land[1]) < pts.length * 0.3) continue; // (where another land lies over it, it's no shore)
      const side = land[0] > land[1] ? 1 : -1;
      shores.push({ pts, side: -side });
      quays.push(alongside(pts, side, () => 0.62, (p) => onLand(p) && L.lineDist(p, pts) > 0.58, 0.18));
    }
    for (const list of [quays, paths]) for (let i = list.length - 1; i >= 0; i--) if (list[i].length < 2) list.splice(i, 1);
    // (about how far a point is from the wider streets)
    const { g } = field, wide = new Uint8Array(g.nx * g.ny), place = (p) => { const i = Math.round((p[0] - g.x0) / g.step), j = Math.round((p[1] - g.y0) / g.step); return i >= 0 && j >= 0 && i < g.nx && j < g.ny ? j * g.nx + i : -1; };
    for (const st of roads.concat(avenues, rings, quays, paths)) for (const p of L.resample(st, g.step * 0.7, false)) { const k = place(p); if (k >= 0) wide[k] = 1; }
    const wideD = L.distance(wide, g.nx, g.ny), offMain = (p) => { const k = place(p); return k < 0 || wide[k] ? 0 : wideD[k] * g.step; };
    // Blocks: loose rows of points, evened out once, each with the ground that's nearest to it.
    let points = [];
    for (let y = bb[1], row = 0; y <= bb[3]; y += size * 0.86, row++) for (let x = bb[0] + (row % 2 ? size / 2 : 0); x <= bb[2]; x += size) {
      const p = [x + (rnd() - 0.5) * size * 0.75, y + (rnd() - 0.5) * size * 0.7];
      if (depth(p) > -size * 0.3) points.push(p);
    }
    if (points.length > 1) points = cellsOf(points, size * 2).map((cell, i) => { const m = L.centroid(cell.pts); return [(m[0] + points[i][0]) / 2, (m[1] + points[i][1]) / 2]; });
    const cells = cellsOf(points, size * 2.2);
    // Wards: a few blocks each, with wider streets between them.
    const heads = [], pickWard = (p) => heads.reduce((m, q, i) => (L.dist(p, points[q]) < L.dist(p, points[heads[m]]) ? i : m), 0);
    for (let n = L.clamp(Math.round(points.length / 7), 1, 14); heads.length < n && points.length;) {
      let best = 0, most = -1;
      points.forEach((p, i) => { const d = heads.length ? Math.min(...heads.map((q) => L.dist(p, points[q]))) : 1e3 - L.dist(p, c); if (d > most) { most = d; best = i; } });
      heads.push(best);
    }
    const ward = points.map(pickWard), streets = [], lanes = [];
    cells.forEach((cell, i) => cell.pts.forEach((A, k) => {
      const j = cell.by[k], B = cell.pts[(k + 1) % cell.pts.length];
      if (j <= i || L.dist(A, B) < 0.4) return;
      // (the part of it that's inside, unless it only runs beside a wider street)
      const pts = L.resample([A, B], 0.4, false), run = pts.filter((p) => depth(p) > 1.5);
      if (run.length < 2 || offMain(run[run.length >> 1]) < 0.8 * big) return;
      (ward[i] === ward[j] ? lanes : streets).push([run[0], run[run.length - 1]]);
    }));
    // Some blocks are gardens, or given to one great building: a castle by the wall, temples, and the
    // rest of what a city has, each where it belongs (near, in places.js).
    // (m is where there's most room in a block, clear of the wider streets that cross it, and
    // room how far it is from there to the nearest edge)
    const spare = cells.map(({ pts }) => {
      const mid = L.centroid(pts), room = (p) => Math.min(L.lineDist(p, pts, true), offMain(p) - 0.4 * big, depth(p) - 1.5);
      const m = [mid].concat(pts.flatMap((p) => [[L.lerp(mid[0], p[0], 0.3), L.lerp(mid[1], p[1], 0.3)], [L.lerp(mid[0], p[0], 0.55), L.lerp(mid[1], p[1], 0.55)]])).reduce((a, b) => (room(b) > room(a) ? b : a));
      return { pts, m, room: room(m) };
    }).filter((b) => b.room > size * 0.2 && onLand(b.m) && !wet(b.m, b.room) && L.dist(b.m, c) > mr + b.room && !mine.some((q) => L.lineDist(b.m, q, true) < b.room * 1.3 || L.inPoly(b.m, q)) &&
      !W.towns.some((o) => !o.ring && L.dist(o.c, b.m) < o.r + b.room * 1.5)).sort((p, q) => L.dist(p.m, c) - L.dist(q.m, c));
    // A block's ground, out to the streets round it or part of the way.
    const plot = (b, by) => L.chaikin(L.resample(b.pts, 0.9, true).map((p) => {
      let u = 1;
      for (; u < 12; u++) { const q = [L.lerp(b.m[0], p[0], u / 12), L.lerp(b.m[1], p[1], u / 12)]; if (offMain(q) < 0.55 * big || depth(q) < 1.7 || !onLand(q) || wet(q, 0.3) || W.towns.some((o) => !o.ring && L.dist(o.c, q) < o.r * 1.05)) break; }
      const v = (u - (u < 12 ? 0.6 : 1.1)) / 12 * by;
      return [L.lerp(b.m[0], p[0], v), L.lerp(b.m[1], p[1], v)];
    }), true);
    // (the best of them for what's to go there, more or less: by(b) is how far it is from where that
    // belongs, in blocks)
    const taken = [], take = (by, roomy) => {
      let best = null, least = Infinity;
      for (const b of spare) {
        const cost = by(b) + rnd() * 0.9 - b.room / size * (roomy ? 1.6 : 0.6);
        if (cost < least && !taken.some((o) => L.dist(o.m, b.m) < size * 1.5)) { least = cost; best = b; }
      }
      if (best) taken.push(best);
      return best;
    };
    const gates = doors.map((o) => o.at).concat(roads.flatMap((st) => st.filter((p, i) => i && depth(p) > 0 !== depth(st[i - 1]) > 0)));
    const toWater = (p) => Math.min(shores.length ? W.ctx.shore(p) : 1e3, ...rivers.map((rv) => offWater(p, rv)));
    const BY = {
      wall: (b) => Math.max(0, depth(b.m) - b.room - 1.5) / size, middle: (b) => L.dist(b.m, c) / size * 0.6, edge: (b) => (1 - L.dist(b.m, c) / r) * 2,
      gate: (b) => Math.min(6, ...gates.map((p) => L.dist(p, b.m))) / size, water: (b) => Math.min(4, Math.max(0, toWater(b.m) - b.room) / size), any: () => rnd() * 2
    };
    // (with no water, what belongs by it goes by a gate)
    const placeFor = (type) => (BUILDINGS[type].near === 'water' && toWater(c) > r * 2 ? BY.gate : BY[BUILDINGS[type].near] || BY.any);
    const parks = [], great = [];
    const along = (b) => { let best = 0, ang = 0; b.pts.forEach((A, k) => { const B = b.pts[(k + 1) % b.pts.length], d = L.dist(A, B); if (d > best) { best = d; ang = Math.atan2(B[1] - A[1], B[0] - A[0]); } }); return ang; };
    const build = (type) => (b) => {
      const { long } = BUILDINGS[type], d = Math.min(b.room * 2, 6 * big) / Math.hypot(long, 1);
      great.push([type, { at: b.m, w: d * long, d, ang: along(b) }]);
    };
    // (but not another of what you've drawn there: only temples and gardens are in twos)
    const has = (type) => W.buildings.some((b) => b.sh.town === tw.id && (b.type === type || (type === 'castle' && b.type === 'palace')));
    const put = (type, by) => { const b = take(by || placeFor(type), type === 'castle' || type === 'arena'); if (b) build(type)(b); };
    if (heartIn(tw) !== 'castle' && !has('castle')) put('castle');
    for (let i = 0; i < 1 + Math.floor(r / 22); i++) put('temple', i ? BY.any : null);
    const green = (n) => { for (let i = 0; i < n; i++) { const b = take((o) => BY.any() + (L.dist(o.m, c) < r * 0.35 ? 2 : 0), true); if (b) parks.push(plot(b, 1)); } }, greens = Math.min(6, Math.floor(r / 7));
    green(Math.ceil(greens / 3));
    const more = ['academy', 'market', 'barracks', 'baths', 'library', 'theatre', 'guild', 'warehouse', 'infirmary', 'arena', 'prison'].filter((type) => !has(type));
    for (let i = more.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [more[i], more[j]] = [more[j], more[i]]; }
    more.slice(0, L.clamp(Math.floor(r / 5), 1, 8)).forEach((type) => put(type));
    green(greens - Math.ceil(greens / 3));
    // A harbour, where it comes down to the water: near the middle of the city, and by a street that
    // comes down to it.
    const main = roads.concat(avenues), mainBy = web();
    main.forEach((st) => mainBy.put(st, st));
    const piers = shores.length ? harbour(shores, {
      cost: (p) => L.dist(p, c) / r * 12 + Math.min(10, ...main.map((st) => Math.abs(L.lineDist(p, st) - 3 * big))),
      fits: (p, [x, y]) => depth(p) > -1 && depth([p[0] - x * 2.6, p[1] - y * 2.6]) > 1.6, open: (p) => !onLand(p) && !mainBy.near(p, 0.8) && !mine.some((q) => L.lineDist(p, q, true) < 0.8),
      many: 1 + (r > 24 ? 1 : 0) + (r > 40 ? 1 : 0), big: Math.sqrt(big), rnd
    }) : [];
    return { avenues, doors, rings, quays, paths, streets, lanes, inner, great, parks, piers };
  }

  /* ---------- Roads, for travellers ---------- */

  // The way from a to b by water: over the sea, by the shipping lanes where they help, and along the
  // rivers and waterways (sail in water.js); and overland to it and from it, as short a way as can be.
  // null when hardly any of it would be on the water.
  function voyage(W, a, b) {
    if (!W.ground) return null;
    const way = sail(W.sea, a, b, null, W.lanes.flatMap((g) => g.parts)), wet = afloat(W.sea, way).reduce((s, l) => s + L.cum(l).pop(), 0);
    return wet > L.cum(way).pop() * 0.25 ? way : null;
  }

  // The roads of a map as a network to travel by, and its tunnels: every inked point of every road, joined to
  // the next one along it, to any other road wherever the two come within a few units of each
  // other (a crossing, or a road ending on another), and to the middle of every town a road
  // comes into. { nodes: [[x, y]], edges: [[[to, length]]] }.
  function roadNet(W) {
    const nodes = [], edges = [];
    const add = (p) => { nodes.push(p); edges.push([]); return nodes.length - 1; };
    const link = (a, b) => {
      if (a === b || edges[a].some((e) => e[0] === b)) return;
      const d = L.dist(nodes[a], nodes[b]);
      edges[a].push([b, d]);
      edges[b].push([a, d]);
    };
    const roads = W.roads.concat(W.tunnels).map((g) => {
      const ids = g.pts.map((p) => add(p));
      for (let i = 1; i < ids.length; i++) link(ids[i - 1], ids[i]);
      return ids;
    });
    // Each road meets another where it comes closest to it, each time it comes within 6 units,
    // and a road that stops short of another (within 16) joins it. Points are found through a grid.
    const cell = 16, grid = new Map(), owner = [];
    roads.forEach((ids, r) => ids.forEach((i) => {
      owner[i] = r;
      const k = Math.floor(nodes[i][0] / cell) + ',' + Math.floor(nodes[i][1] / cell);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    }));
    const around = (p, fn) => {
      const gx = Math.floor(p[0] / cell), gy = Math.floor(p[1] / cell);
      for (let x = gx - 1; x <= gx + 1; x++) for (let y = gy - 1; y <= gy + 1; y++) for (const j of grid.get(x + ',' + y) || []) fn(j);
    };
    const meet = [];
    roads.forEach((ids, r) => {
      let met = new Map(); // the roads near the last point: [this road's nearest point so far, the other's, how far]
      for (const i of ids) {
        const now = new Map();
        around(nodes[i], (j) => {
          const o = owner[j], d = o > r ? L.dist(nodes[i], nodes[j]) : 6; // (each pair of roads once)
          if (d < 6 && (!now.has(o) || d < now.get(o)[2])) now.set(o, [i, j, d]);
        });
        for (const [o, m] of met) { if (!now.has(o)) meet.push(m); else if (m[2] <= now.get(o)[2]) now.set(o, m); }
        met = now;
      }
      meet.push(...met.values());
      for (const end of [ids[0], ids[ids.length - 1]]) {
        const near = new Map();
        around(nodes[end], (j) => {
          if (owner[j] === r) return;
          const d = L.dist(nodes[end], nodes[j]);
          if (d < 16 && (!near.has(owner[j]) || d < near.get(owner[j])[1])) near.set(owner[j], [j, d]);
        });
        for (const [j] of near.values()) link(end, j);
      }
    });
    for (const [i, j] of meet) link(i, j);
    for (const tw of W.towns) {
      const hub = add(tw.c);
      for (const ids of roads) {
        let near = null;
        for (const i of ids) { const d = L.dist(nodes[i], tw.c); if ((!near || d < near[1]) && L.inBB(nodes[i], tw.bb, INTO) && offTown(tw, nodes[i]) < INTO) near = [i, d]; }
        if (near) link(hub, near[0]);
      }
    }
    return { nodes, edges };
  }

  // The way from a to b by road: [a, ..., b], or null when no road comes within reach of both
  // or joins them.
  function route(net, a, b, reach) {
    reach = reach || 40;
    const near = (p) => {
      let best = -1, bd = reach;
      for (let i = 0; i < net.nodes.length; i++) { const d = L.dist(p, net.nodes[i]); if (d < bd) { bd = d; best = i; } }
      return best;
    };
    const from = near(a), to = near(b);
    if (from < 0 || to < 0 || from === to) return null;
    const n = net.nodes.length, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), heap = L.heap();
    dist[from] = 0;
    heap.put(0, from);
    while (heap.size()) {
      const [d, u] = heap.take();
      if (d > dist[u]) continue;
      if (u === to) break;
      for (const [v, len] of net.edges[u]) {
        const nd = d + len;
        if (nd < dist[v]) { dist[v] = nd; prev[v] = u; heap.put(nd, v); }
      }
    }
    if (dist[to] === Infinity) return null;
    const path = [];
    for (let u = to; u !== -1; u = prev[u]) path.push(net.nodes[u]);
    path.reverse();
    return [a].concat(path, [b]);
  }

  // The point a fraction f (0 to 1) of the way along a line.
  L.along = (pts, f) => {
    if (pts.length < 2) return pts[0] || [0, 0];
    const cum = L.cum(pts), u = L.clamp(f, 0, 1) * cum[cum.length - 1], i = Math.max(1, L.idxAt(cum, u));
    const seg = cum[i] - cum[i - 1] || 1, t = (u - cum[i - 1]) / seg;
    return [L.lerp(pts[i - 1][0], pts[i][0], t), L.lerp(pts[i - 1][1], pts[i][1], t)];
  };

  /* ---------- Reading the map ---------- */

  // What a just-finished sketch could be: { list, sug, note, why } (the kinds to offer, the one
  // suggested, a line on where it was drawn, and why that one). level is world or city.
  function suggest(sketch, W) {
    const ring = sketch.closed ? evenRing(sketch.pts) : sketch.pts;
    const c = L.centroid(ring);
    let mr = 0;
    for (const p of ring) mr += L.dist(p, c);
    mr /= ring.length;
    if (sketch.level === 'city') {
      const list = sketch.closed ? CHOICES.city.area : CHOICES.city.line;
      const inside = (p) => W.buildings.some((b) => L.inBB(p, b.bb, 0.3) && L.inPoly(p, b.ring)), ends = [sketch.pts[0], sketch.pts[sketch.pts.length - 1]];
      const sug = sketch.closed ? (mr < 2.5 ? 'building' : 'district') : !sketch.under ? 'street' : ends.some(inside) ? 'tunnel' : 'sewer';
      return { list: sketch.under && !sketch.closed ? UNDER.concat(list.filter((k) => !UNDER.includes(k))) : list, sug, why: sketch.under && !sketch.closed ? 'since you’re looking underground' : '' };
    }
    if (sketch.closed) {
      const onLand = W.ctx.onLand(c);
      // (round a town, and not as big as a country, it's that town grown into a city)
      const seat = mr < 36 && W.towns.filter((tw) => !tw.ring && L.inPoly(tw.c, ring) && L.dist(tw.c, c) < mr * 0.6).sort((p, q) => L.dist(p.c, c) - L.dist(q.c, c))[0];
      const sug = !W.lands.length || !onLand && !seat ? 'land' : seat ? 'city' : mr < 14 ? 'town' : 'forest';
      const why = sug === 'city' ? 'since ' + seat.sh.name + ' is in the middle of it, and would grow to fill it' : sug === 'land' ? (W.lands.length ? 'since it sits in the sea' : 'since there is no land yet') : sug === 'town' ? 'since it is small' : 'since it sits on land';
      return { list: CHOICES.world.area, sug, why };
    }
    const ends = [sketch.pts[0], sketch.pts[sketch.pts.length - 1]];
    const few = L.resample(sketch.pts, Math.max(1, L.cum(sketch.pts).pop() / 40), false), wet = W.lands.length ? few.filter((p) => !W.ctx.onLand(p)).length / few.length : 0;
    const sug = sketch.under ? 'tunnel' : wet > 0.55 ? 'shipping' : W.lands.length && ends.some((p) => !W.ctx.onLand(p)) ? 'river' : 'road';
    return { list: CHOICES.world.line, sug, why: sketch.under ? 'since you’re looking underground' : sug === 'shipping' ? 'since it runs over the water' : sug === 'river' ? 'since it reaches the sea' : '' };
  }

  // The named place at a point: the town or the landmark it's at or beside, or else the smallest
  // area it's in (a forest, a region, a country, a stretch of land; not terrain with no name of its
  // own). Where two regions overlap, or two countries, it's in the one that has that ground, near
  // enough (settle in areas.js). null when there's none. Works from the sketches alone (nothing is
  // inked), so the server can use it too.
  function placeAt(shapes, p) {
    let best = null, bestD = Infinity;
    for (const sh of shapes) {
      if (!isTown(sh) && sh.kind !== 'landmark') continue;
      const t = townOf(sh), d = t.ring ? 1e3 + offTown(t, p) : L.dist(p, t.c); // (a town inside a city comes first)
      if ((t.ring ? d < 1e3 + 2 : d < t.r * 1.6 + 2) && d < bestD) { best = sh; bestD = d; }
    }
    if (best) return best;
    const areas = shapes.filter((sh) => KINDS[sh.kind] && sh.level !== 'city' && sh.kind !== 'pencil' && sh.kind !== 'landmark' && !isTown(sh) && (sh.kind !== 'terrain' || ownName(sh)) && sh.closed && sh.pts.length > 2 && (sh.redrawn || L.inBB(p, L.bbox(sh.pts), 0)) && inSketch(sh, p));
    const realms = areas.filter((sh) => sh.kind === 'region' || sh.kind === 'country').map((sh) => { const { ring } = outlineOf(sh); return { sh, ring, deep: L.lineDist(p, ring, true) }; });
    const beaten = (a) => realms.some((b) => b !== a && b.sh.kind === a.sh.kind && (b.deep > a.deep || (b.deep === a.deep && b.sh.id < a.sh.id)) && !within(a.ring, b.ring) && !within(b.ring, a.ring));
    const lost = new Set(realms.length > 1 ? realms.filter(beaten).map((a) => a.sh) : []);
    let least = Infinity;
    for (const sh of areas) {
      const area = Math.abs(L.area(sh.pts));
      if (area < least && !lost.has(sh)) { least = area; best = sh; }
    }
    return best;
  }

  // A shape and all that's in it, out of a world's shapes: what mostly lies inside a land, a lake,
  // a country, a region or a city (a border along the edge of one is its own), and the street maps
  // of the towns there. Of a town, it's the town and its street map.
  function holds(W, sh, shapes) {
    const tw = isTown(sh), rings = tw || sh.closed ? shownOf(W, sh).filter((r) => r.closed && r.pts.length > 2).map((r) => ({ pts: r.pts, bb: L.bbox(r.pts), has: L.inRing(r.pts) })) : [];
    const out = new Set([sh.id]);
    if (rings.length && (!tw || sh.kind === 'city')) {
      const within = (p) => rings.reduce((c, r) => (L.inBB(p, r.bb, 0) && r.has(p) ? !c : c), false);
      const along = (p) => rings.some((r) => L.inBB(p, r.bb, 2) && L.lineDist(p, r.pts, true) < 2);
      for (const x of shapes) {
        if (x.level === 'city' || out.has(x.id)) continue;
        // (drawn in a little, so that one with the same edge as this is in it)
        const step = Math.max(1, x.pts.length / 40), c = x.closed ? L.centroid(x.pts) : null;
        let n = 0, all = 0;
        for (let i = 0; i < x.pts.length; i += step, all++) {
          const p = x.pts[Math.floor(i)], q = c ? [L.lerp(c[0], p[0], 0.92), L.lerp(c[1], p[1], 0.92)] : p;
          if (within(q) || (x.kind === 'border' && along(p))) n++;
        }
        if (n * 2 > all) out.add(x.id);
      }
    }
    return shapes.filter((x) => out.has(x.id) || (x.level === 'city' && out.has(x.town)));
  }

  /* ---------- Putting a line right ---------- */

  // The kinds whose line can be put right in part, each with what it's called ("its coast").
  const UNDER = ['sewer', 'tunnel']; // (what's drawn under a street map)
  const EDGES = {
    land: 'coast', lake: 'shore', river: 'course', waterway: 'course', road: 'way', tunnel: 'way', shipping: 'course', border: 'line', region: 'border', country: 'border', terrain: 'edge', forest: 'edge', marsh: 'edge',
    city: 'walls', district: 'border', wall: 'line', street: 'line', canal: 'line', sewer: 'line', garden: 'edge', square: 'edge'
  };
  // (whether a shape is inked just as it's drawn, so that it only needs the new sketch)
  const isPlain = (sh) => ['street', 'canal', 'sewer', 'garden', 'square'].includes(sh.kind) || (sh.kind === 'tunnel' && sh.level === 'city');
  // The kinds that can share a line with each, and move with it.
  const MARCH = ['region', 'country', 'border'], SHARING = { region: MARCH, country: MARCH, border: MARCH, land: ['region', 'country'], district: ['district', 'wall'], wall: ['district'], city: ['city', 'district'] };
  const MANY = { strokes: 40, points: 4000 }; // (past this a line's strokes are let go, and it's inked afresh from its sketch)
  // Whether a point is in an area as you drew it, with what you've put right of it since.
  function inSketch(sh, p) {
    let on = L.inPoly(p, sh.pts);
    if (sh.redrawn && SETTLED.includes(sh.kind)) for (const m of sh.redrawn.strokes) { const w = L.turns(p, loopOf(m)); if (w < 0) on = true; else if (w > 0 && !m.add) on = false; }
    return on;
  }

  // A shape's lines as the inked map W shows them: [{ pts, closed }].
  function shownOf(W, sh) {
    const line = (pts, closed) => ({ pts, closed }), lists = { land: W.lands, lake: W.lakes, river: W.rivers, waterway: W.rivers, road: W.roads, shipping: W.lanes, border: W.borders, region: W.regions, country: W.countries, terrain: W.terrains, forest: W.forests, marsh: W.marshes, district: W.districts };
    lists.tunnel = sh.level === 'city' ? W.passages : W.tunnels;
    lists.sewer = W.passages;
    if (sh.kind === 'city') return W.towns.filter((t) => t.id === sh.id && t.ring).map((t) => line(t.ring, true));
    if (sh.kind === 'wall') return [line(wallLine(sh), !!sh.closed)];
    if (!lists[sh.kind]) return [line(sh.pts, !!sh.closed)];
    const g = lists[sh.kind].find((x) => x.sh.id === sh.id);
    return !g ? [] : g.rings ? g.rings.map((r) => line(r, true)) : [g.poly && W.rivers !== lists[sh.kind] ? line(g.poly, true) : line(g.whole || g.pts, false)];
  }
  // Those of the strokes laid over a line that still show: one that later ones have taken the place
  // of is left out, when it's all the same without it.
  function stillShown(from, closed, strokes) {
    const laid = (list) => list.reduce((line, s) => Line.lay(line, closed, s), from), alike = (p, q) => p.every((u) => L.lineDist(u, q, closed) < 0.05);
    let out = strokes, line = laid(out);
    for (const s of strokes.slice(0, -1)) {
      const own = new Set(s.pts);
      if (line.some((p) => own.has(p))) continue;
      const less = out.filter((o) => o !== s), other = laid(less);
      if (alike(line, other) && alike(other, line)) { out = less; line = other; }
    }
    return out;
  }
  // Which of a shape's lines a stroke was drawn over, and what it does to it: { got (Line.read), on }, or null.
  function readOn(W, sh, pts, loop, px) {
    const ends = [pts[0], pts[pts.length - 1]], off = (l) => Math.min(...ends.map((p) => L.lineDist(p, l.pts, l.closed)));
    for (const on of shownOf(W, sh).map((l) => [off(l), l]).filter(([d]) => loop || d < 90 * px).sort((p, q) => p[0] - q[0]).map(([, l]) => l)) {
      const got = Line.read(on.pts, on.closed, pts, loop, px);
      if (got) return { got, on };
    }
    return null;
  }
  // The shapes (of those given) an open stroke could be a better part of the line of: it starts and
  // ends on it, and runs along beside it. The nearest first, and just one of those that share it.
  const FIRST = ['country', 'region', 'district', 'city', 'land', 'lake', 'border', 'wall'];
  function edgesBy(W, shapes, pts, px) {
    const ends = [pts[0], pts[pts.length - 1]], long = L.cum(pts).pop(), found = [], rank = (sh) => (FIRST.includes(sh.kind) ? FIRST.indexOf(sh.kind) : 9);
    for (const sh of shapes) {
      const r = EDGES[sh.kind] ? readOn(W, sh, pts, false, px) : null;
      if (!r || !r.got.gone) continue;
      const far = Math.max(...ends.map((p) => L.lineDist(p, r.on.pts, r.on.closed))), few = L.resample(pts, long / 16, false), was = L.cum(r.got.gone).pop();
      if (far > 16 * px || was > long * 3 || long > was * 3 || few.reduce((n, p) => n + L.lineDist(p, r.got.gone), 0) / few.length > long * 0.25) continue;
      found.push({ sh, gone: r.got.gone, far: Math.round(far / px / 2), few: L.resample(r.got.gone, was / 12, false) });
    }
    const out = [];
    for (const f of found.sort((a, b) => a.far - b.far || rank(a.sh) - rank(b.sh))) if (!out.some((o) => f.few.every((p) => L.lineDist(p, o.gone) < Math.max(4 * px, 0.7)))) out.push(f);
    return out.map((f) => f.sh);
  }

  // Puts part of a shape's line right, on the inked map W. pts is what was drawn over it (loop when
  // its ends met) and px how big a pixel of the screen was then (map units). What shares that part of
  // the line moves with it (SHARING): the neighbours of a country, a border line that runs along
  // it, the regions that reach a coast, the districts inside a city's walls. But an area that takes
  // this one in stays as it is, and so does whatever only follows the same coast. Gives { changes,
  // whole }, or null when what was drawn isn't on the line. changes are the shapes that move, this
  // one first, as { id, kind, pts, redrawn } (and still, for one that would have moved and was put
  // back), and whole is whether all of it was drawn afresh.
  function redraw(W, sh, pts, loop, px) {
    const read = readOn(W, sh, pts, loop, px);
    if (!read) return null;
    const { got, on } = read;
    const tidy = (line) => round(L.simplify(line, px * 0.3)), size = Math.max(1e-4, Math.round(px * 1e4) / 1e4);
    const afresh = (x, line) => { // (a line that's drawn the other way round is still the same way along)
      const p = line[0], q = line[line.length - 1], from = x.pts[0], to = x.pts[x.pts.length - 1];
      return { id: x.id, kind: x.kind, pts: !x.closed && L.dist(p, to) + L.dist(q, from) < L.dist(p, from) + L.dist(q, to) ? line.slice().reverse() : line, redrawn: null };
    };
    if (got.whole) return { changes: [afresh(sh, tidy(got.whole))], whole: true };
    // A line (or a coast) with some strokes laid in its place.
    const kept = (m) => ({ pts: tidy(m.stroke.pts), over: round([m.stroke.over])[0], tail: m.stroke.tail, px: size });
    const laid = (x, more) => {
      const fresh = more.map(kept);
      let line = round(fresh.reduce((l, k) => Line.lay(l, x.closed, k), x.pts));
      for (let eps = 0.05; line.length > 4500; eps *= 2) line = round(L.simplify(line, eps, x.closed));
      const out = { id: x.id, kind: x.kind, pts: line, redrawn: null };
      if (isPlain(x)) return out;
      const from = x.redrawn ? x.redrawn.from : x.pts, strokes = stillShown(from, x.closed, (x.redrawn ? x.redrawn.strokes : []).concat(fresh));
      out.redrawn = strokes.length > MANY.strokes || strokes.reduce((n, k) => n + k.pts.length, 0) > MANY.points ? { from: x.pts, strokes: fresh } : { from, strokes };
      return out;
    };
    // A city: its walls as they're shown, with the new part in them.
    const walled = (tw, more) => {
      const from = round(L.simplify(tw.ring, 0.01, true)), strokes = more.map(kept);
      return { id: tw.id, kind: 'city', pts: round(strokes.reduce((l, k) => Line.lay(l, true, k), from)), redrawn: { from, inked: true, strokes } };
    };
    // An area, with strips along its edge cut off it or added to it (mends), or only added (add).
    const at = 2 + Math.max(0, ...W.shapes.flatMap((x) => (x.redrawn ? x.redrawn.strokes.map((k) => k.at || 0) : [])));
    const mended = (x, more, add) => {
      const strips = more.map((m) => {
        const line = tidy(m.stroke.pts), gone = round(L.simplify(m.gone, px * 0.2)), back = sideOn(coversOf(W, x), m.gone, street) < 0;
        return { pts: back ? line.reverse() : line, gone: back ? gone.reverse() : gone, px: size, at, add: !!add };
      });
      return { id: x.id, kind: x.kind, pts: x.pts, redrawn: { strokes: inForce((x.redrawn ? x.redrawn.strokes : []).concat(strips)) } };
    };
    const street = sh.level === 'city', eps = street ? 0.15 : sh.kind === 'city' ? 0.35 : 0.6, own = SETTLED.includes(sh.kind), changes = [], strips = [got], lengthOf = (l) => L.cum(l).pop() || 0;
    // Where it gives ground up: what was inside it (or, for a coast or a city's walls, outside) by more than a little.
    const has = own ? coversOf(W, sh) : on.closed ? (p) => L.inPoly(p, on.pts) : null, run = L.resample(got.stroke.pts, (L.cum(got.stroke.pts).pop() || 1) / 32, false).filter((p) => L.lineDist(p, got.gone) > eps * 2);
    const gives = !own && !on.closed || run.some(has), takes = !own && !on.closed || run.some((p) => !has(p));
    const lists = { region: W.regions, country: W.countries, border: W.borders, district: W.districts, wall: W.cityShapes.filter((x) => x.kind === 'wall'), city: W.towns.filter((t) => t.ring) };
    const inland = W.ground && MARCH.includes(sh.kind) ? (p) => !W.ground.nearShore(p, 0.7) : null, areas = [];
    for (const kind of SHARING[sh.kind] || []) for (const g of lists[kind]) {
      const x = g.sh || g;
      if (x.id === sh.id || (x.level === 'city' && x.town !== (street ? sh.town : sh.id))) continue;
      const lines = shownOf(W, x), more = [], line = kind === 'border' || kind === 'wall';
      if (own && x.closed && lines.some((l) => takesIn(l.pts, on.pts))) continue;
      let anew = null;
      for (const l of lines) for (const part of Line.along(got.gone, l.pts, l.closed, eps, eps * 6, inland)) {
        const m = Line.share(got, part, l.pts, l.closed, eps);
        if (m && m.whole) anew = tidy(m.whole); else if (m) more.push(m);
      }
      // (a line that only runs along a little of it stays where it is)
      if (line && !anew && more.reduce((n, m) => n + lengthOf(m.gone), 0) < lengthOf(got.gone) * 0.25) continue;
      strips.push(...more);
      if (anew) changes.push(afresh(x, anew));
      else if (more.length && SETTLED.includes(x.kind)) areas.push({ x, more });
      else if (more.length) changes.push(kind === 'city' ? walled(g, more) : laid(x, more));
    }
    const facing = own ? sideOn(has, got.gone, street) : 0;
    for (const { x, more } of areas) {
      // One of the same kind on the other side has what this one gives up, and what this one takes
      // it takes from that by itself. So it is with a coast, or a city's walls, and what's inside.
      const over = own && x.kind === sh.kind && sideOn(coversOf(W, x), got.gone, street) * facing < 0, round2 = sh.kind === 'land' || sh.kind === 'city';
      if (over ? !gives : round2 && !takes) continue;
      changes.push(mended(x, more, over || round2));
    }
    // (a shipping lane finds its own way along what you drew, so it's drawn along what it found)
    const first = own ? mended(sh, [got]) : sh.kind === 'city' ? walled(W.towns.find((t) => t.id === sh.id), [got])
      : sh.kind === 'shipping' ? { id: sh.id, kind: sh.kind, pts: tidy(Line.lay(on.pts, false, kept(got))), redrawn: null } : laid(sh, [got]);
    return { changes: steadied(W, [first].concat(changes), strips.map(loopIn), at - 1), whole: false };
  }
  const loopIn = (m) => m.gone.concat(m.stroke.pts.slice().reverse());
  // An area goes by the coasts and the borders near it, so when one of those is moved a little it
  // can reach out somewhere else, or draw back. After part of a line is put right, what isn't in
  // the strips that were (loops) is given back to each area that lost it, or taken from the one that
  // got it (by at), and all stays as it was. Gives the changes with that in them.
  function steadied(W, changes, loops, at) {
    if (!changes.some((c) => STEERS.includes(c.kind))) return changes;
    const by = new Map(changes.map((c) => [c.id, c])), W2 = world(W.shapes.map((x) => (by.has(x.id) ? Object.assign({}, x, by.get(x.id)) : x)), W.cache, W.on);
    for (const kind of ['regions', 'countries', 'terrains', 'forests', 'marshes', 'districts']) for (const now of W2[kind]) {
      const st = kind === 'districts' ? wardStep(W2.towns.find((t) => t.id === now.sh.town)) : GROUND, old = W[kind].find((x) => x.sh.id === now.sh.id), a = old && shownOf(W, old.sh).map((l) => l.pts), b = a && shownOf(W2, now.sh).map((l) => l.pts);
      if (!a || a.length === b.length && a.every((r, i) => r === b[i] || r.length === b[i].length && r.every((p, j) => p[0] === b[i][j][0] && p[1] === b[i][j][1]))) continue;
      const box = L.bbox(a.concat(b).flat()), g = { x0: (Math.floor(box[0] / st) - 1) * st, y0: (Math.floor(box[1] / st) - 1) * st, step: st, nx: Math.ceil((box[2] - box[0]) / st) + 4, ny: Math.ceil((box[3] - box[1]) / st) + 4 }, n = g.nx * g.ny;
      const had = new Uint8Array(n), has = new Uint8Array(n), strip = new Uint8Array(n), found = [];
      for (const r of a) L.fillRing(r, g, had);
      for (const r of b) L.fillRing(r, g, has);
      for (const l of loops) { const one = L.fillRing(l, g, new Uint8Array(n)); for (let k = 0; k < n; k++) if (one[k]) strip[k] = 1; }
      for (const lost of [true, false]) for (const cells of piecesOf((k) => had[k] !== has[k] && !!had[k] === lost && !strip[k], g)) {
        const on = new Set(cells); // (an edge that's only a hair to one side is as good as where it was)
        if (cells.filter((k) => [1, 2, g.nx, g.nx + 1, g.nx + 2, 2 * g.nx, 2 * g.nx + 1, 2 * g.nx + 2].every((d) => on.has(k + d))).length < 2) continue;
        const ring = roundCells(on, g);
        found.push({ pts: round((L.area(ring) < 0) === lost ? ring : ring.reverse()), gone: null, px: st / 4, at, add: false });
      }
      if (!found.length) continue;
      const c = by.get(now.sh.id), all = c && c.redrawn ? c.redrawn.strokes : now.sh.redrawn && !c ? now.sh.redrawn.strokes : [], last = all.filter((s) => s.at > at), before = all.filter((s) => s.at <= at);
      if (c && !c.redrawn) continue; // (drawn afresh)
      const next = { strokes: inForce(before.concat(found, last)) };
      if (c) c.redrawn = next; else { const one = { id: now.sh.id, kind: now.sh.kind, pts: now.sh.pts, redrawn: next, still: true }; by.set(one.id, one); changes.push(one); }
    }
    return changes;
  }
  const STEERS = ['land', 'lake', 'border', 'region', 'country', 'terrain', 'forest', 'marsh', 'city', 'district', 'wall']; // (what an area can go by)
  // The points of a grid where ok(k), in pieces.
  function piecesOf(ok, g) {
    const n = g.nx * g.ny, seen = new Uint8Array(n), out = [];
    for (let s = 0; s < n; s++) {
      if (seen[s] || !ok(s)) continue;
      const part = [s];
      seen[s] = 1;
      for (let q = 0; q < part.length; q++) for (const d of [1, -1, g.nx, -g.nx]) { const k = part[q] + d; if (k >= 0 && k < n && !seen[k] && ok(k)) { seen[k] = 1; part.push(k); } }
      out.push(part);
    }
    return out;
  }
  // The outline of some points of a grid that hang together, half way to those round them.
  function roundCells(on, g) {
    const next = new Map(), NX = g.nx + 1, add = (a, b) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
    for (const k of on) {
      const c = Math.floor(k / g.nx) * NX + k % g.nx; // (its top left corner)
      if (!on.has(k - g.nx)) add(c, c + 1);
      if (!on.has(k + 1)) add(c + 1, c + NX + 1);
      if (!on.has(k + g.nx)) add(c + NX + 1, c + NX);
      if (!on.has(k - 1)) add(c + NX, c);
    }
    let best = [], most = -1;
    while (next.size) {
      const first = next.keys().next().value, ring = [];
      for (let c = first, came = 0; next.has(c);) {
        const to = next.get(c), i = to.length > 1 ? Math.max(0, to.findIndex((x) => x - c !== came)) : 0, b = to.splice(i, 1)[0]; // (where two meet at a corner, it turns)
        if (!to.length) next.delete(c);
        if (b - c !== came) ring.push([g.x0 + (c % NX - 0.5) * g.step, g.y0 + (Math.floor(c / NX) - 0.5) * g.step]);
        came = b - c;
        c = b;
      }
      const size = Math.abs(L.area(ring));
      if (size > most) { best = ring; most = size; }
    }
    return best;
  }
  // Whether a point is in an area, as the inked map shows it.
  const coversOf = (W, x) => { const rings = shownOf(W, x).map((l) => l.pts); return (p) => rings.reduce((on, r) => (L.inPoly(p, r) ? !on : on), false); };
  // Which side of a line an area is that runs along it (has(p) is whether a point's in it): above 0
  // when a loop along the line and back round the area makes L.area more than 0.
  function sideOn(has, line, street) {
    const cum = L.cum(line), long = cum[cum.length - 1], far = street ? 0.25 : 1;
    let sum = 0;
    for (let q = 1; q < 24; q++) {
      const i = L.clamp(L.idxAt(cum, long * q / 24), 1, line.length - 1), p = line[i - 1], r = line[i], d = L.dist(p, r) || 1, m = [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2], n = [-(r[1] - p[1]) / d * far, (r[0] - p[0]) / d * far];
      sum += (has([m[0] + n[0], m[1] + n[1]]) ? 1 : 0) - (has([m[0] - n[0], m[1] - n[1]]) ? 1 : 0);
    }
    return sum;
  }
  // The strips of an area (its strokes) that still count for something: one that later ones cover
  // altogether is left out. No more than there's room for are kept, the latest.
  function inForce(strips) {
    const loops = strips.map((m) => ({ m, loop: loopOf(m) }));
    const kept = loops.filter(({ m, loop }, i) => {
      const bb = L.bbox(loop), n = 24, later = loops.slice(i + 1);
      for (let j = 0; j < n; j++) for (let q = 0; q < n; q++) {
        const p = [bb[0] + (q + 0.5) / n * (bb[2] - bb[0]), bb[1] + (j + 0.5) / n * (bb[3] - bb[1])], w = L.turns(p, loop);
        if (w && !(m.add && w > 0) && !later.some((o) => { const v = L.turns(p, o.loop); return v && !(o.m.add && v > 0); })) return true;
      }
      return i === loops.length - 1;
    }).map(({ m }) => m).slice(-MANY.strokes);
    while (kept.length > 1 && kept.reduce((n, m) => n + m.pts.length + (m.gone ? m.gone.length : 0), 0) > MANY.points) kept.shift();
    return kept;
  }

  // The shapes at a point of the inked map (W, from world()), the one a click there most likely
  // means first. The nearest of what's close by leads: a town or a landmark (within o.reach(it) of its
  // middle), a city it's in, a pencil sketch, a river, road or border, or a mountain range (within
  // o.tol of them). Then come the areas it's in, the smallest first, so that one inside another,
  // or under a great forest, can still be picked, and last the land they're all on. On a street
  // map (o.city), what's drawn on that comes before all of these. o.towns, o.lines,
  // o.lanes or o.countries is false while that layer is off, and o.under true while you're looking underground.
  function shapesAt(W, p, o) {
    const out = new Map(), add = (list) => { for (const sh of list) if (!out.has(sh.id)) out.set(sh.id, sh); };
    const close = (list, far, reach) => add(list.map((g) => ({ sh: g.sh || g, d: far(g), r: reach(g) })).filter((x) => x.d < x.r).sort((a, b) => a.d - b.d).map((x) => x.sh));
    const areas = (list, size) => add(list.map((g) => ({ sh: g.sh || g, a: size(g) })).sort((a, b) => a.a - b.a).map((x) => x.sh));
    const stands = o.towns === false ? [] : W.landmarks;
    // (a ring inside another is a hole in it)
    const sizeOf = (g) => (g.rings || [g.poly]).reduce((s, r, i, all) => s + Math.abs(L.area(r)) * (all.some((q, j) => j !== i && L.inPoly(r[0], q)) ? -1 : 1), 0);
    if (o.city) {
      const isArea = (x) => KINDS[x.kind].shape === 'area', wide = { street: 0.31, wall: 0.3, canal: 0.48, sewer: 0.2, tunnel: 0.15 }; // (half as wide as they're drawn)
      if (o.under) close(W.passages, (g) => L.lineDist(p, g.pts), (g) => Math.max(o.tol, wide[g.sh.kind]));
      areas(W.buildings.filter((b) => L.inPoly(p, b.ring)), (b) => b.w * b.d); // (drawn over a street that goes in under it)
      close(W.cityShapes.filter((x) => !isArea(x)), (x) => L.lineDist(p, x.pts, x.closed), (x) => Math.max(o.tol, wide[x.kind] || 0));
      areas(W.cityShapes.filter((x) => isArea(x) && x.kind !== 'district' && x.kind !== 'building' && L.inPoly(p, x.pts)), (x) => Math.abs(L.area(x.pts)));
      areas(W.districts.filter((g) => covers(g, p)), sizeOf);
    }
    if (o.towns !== false) {
      close(W.towns.filter((tw) => !tw.ring).concat(stands), (tw) => L.dist(p, tw.c), o.reach);
      close(W.towns.filter((tw) => tw.ring), (tw) => Math.max(0, offTown(tw, p)), () => o.tol);
    }
    close(W.pencils, (g) => L.lineDist(p, g.pts, g.closed), () => o.tol);
    const lines = (o.lines === false ? [] : W.rivers.concat(W.roads, W.tunnels, W.borders)).concat(o.lanes === false ? [] : W.lanes.flatMap((g) => g.parts.map((pts) => ({ sh: g.sh, pts }))));
    close(lines, (g) => L.lineDist(p, g.pts), (g) => Math.max(o.tol, (g.w || 0) * 0.6));
    close(W.mountains, (g) => L.lineDist(p, g.line), (g) => Math.max(o.tol, g.H * 0.8));
    areas(W.lakes.concat(W.forests, W.marshes, W.terrains, W.regions, o.countries === false ? [] : W.countries).filter((g) => covers(g, p)), sizeOf);
    areas(W.lands.filter((g) => covers(g, p)), sizeOf);
    return [...out.values()];
  }

  return {
    lib: L, KINDS, CHOICES, GROUNDS, GROUNDED, groundNamed, TREES, INKS, DRAWN, treeNamed, woodOf, mixOf, TINTS, MARKS, BUILDINGS, markNamed, buildingNamed, buildingOf, standing, heartIn, BOUNDS, HOME, MAX_ZOOM,
    closedFor, seedOf, amountOf, round, isTown, landmarkOf, townOf, townOn, offTown, SIZES, remade, ringAt, evenRing, alive, nameOf, defaultName, ownName, untouched, fieldsOf,
    R, MID, GLOBE, EDGES, SETTLED, redraw, edgesBy, shownOf, world, covers, glyphs, peaks, peaksOf, peakScale, footOf, footprint, slopes, plan, isGiven, scars, SCARS, under, UNDER, PIPES: WIDTHS, drained, suggest, placeAt, holds, shapesAt, roadNet, route, voyage, WIDE, shipAt
  };
});
