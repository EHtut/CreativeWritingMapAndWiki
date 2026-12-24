/*
  Writing Planning Tool: how areas settle.

  You sketch an area quickly: a loop that stops a little short of the coast, runs over a border
  you drew, or laps over its neighbour. This works out the ground it really covers. settle()
  takes the areas that share out the same ground (the regions of a map, say, or its countries)
  and gives each its outline:

  - It keeps to the land (or to the sea, if it was drawn there). Where its edge runs along a
    coast, a little way in, it goes on to the coast, and its outline is the shore line itself.
  - It keeps to the borders you drew. Where its edge runs along one, on either side of it, it
    ends at that line. A border through the middle of an area leaves it whole.
  - Two that overlap share it out: ground that's cut off from one of them by a border is the
    other's; a small one drawn over a big one keeps what it was given; and otherwise their
    border runs down the middle of the overlap. Narrow gaps between two are closed.
  - Everything else of its edge stays as you drew it.
  - Where you drew part of its edge again since (mends), it has the ground between the old line and
    the new one, or loses it, whatever it would have reached for.

  It's all worked out on a grid. Between two points of the grid that a border passes, there's a
  wall. Each point goes to one area at most, the edges between them are followed as lines, and
  each line is drawn once, for the areas on both sides of it, so neighbours fit exactly.

  Plain functions, given atlas.js's geometry (L), for the map page and the tests alike.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Areas = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return (L) => {
    const FAR = 1e9;
    const SHARE = 0.3;   // an area that overlaps another with this much of itself or more was drawn over it
    const ALONG = 0.77;  // how nearly an edge has to run along a coast to go on to it (the cosine of the angle between them)
    const SPECK = 12;    // the most points of the grid in a scrap of ground that borders shut in, and nobody keeps
    const CARRY = 26;    // a border that ends this near a coast or another border keeps areas apart as if it went on to it

    /* ---------- Lines to look things up on ---------- */

    // A line and how far along it each of its points is: { pts, closed, cum }. One that ends where it
    // began is closed too.
    const lineOf = (pts, closed) => { const all = closed ? pts.concat([pts[0]]) : pts; return { pts: all, closed: !!closed || (pts.length > 3 && L.dist(pts[0], pts[pts.length - 1]) < 1e-6), cum: L.cum(all) }; };

    // Finds the nearest point of some lines quickly: { near(p, reach), lines }. near gives { d, p,
    // line, at } (at is how far along that line it is), or null if there's none within reach.
    // skip(a, b), if it's given, says which pieces of them don't count.
    function indexOf(lines, size, skip) {
      const S = size || 8, boxes = new Map(), key = (x, y) => (x + 8192) * 16384 + y + 8192;
      lines.forEach((ln, l) => {
        for (let i = 0; i + 1 < ln.pts.length; i++) {
          const a = ln.pts[i], b = ln.pts[i + 1], x1 = Math.floor(Math.max(a[0], b[0]) / S), y1 = Math.floor(Math.max(a[1], b[1]) / S);
          if (skip && skip(a, b)) continue;
          for (let x = Math.floor(Math.min(a[0], b[0]) / S); x <= x1; x++) for (let y = Math.floor(Math.min(a[1], b[1]) / S); y <= y1; y++) {
            const k = key(x, y), box = boxes.get(k);
            if (box) box.push(l, i); else boxes.set(k, [l, i]);
          }
        }
      });
      const near = (p, reach) => {
        let d2 = reach * reach, l = -1, i = 0, t = 0;
        const x1 = Math.floor((p[0] + reach) / S), y1 = Math.floor((p[1] + reach) / S);
        for (let x = Math.floor((p[0] - reach) / S); x <= x1; x++) for (let y = Math.floor((p[1] - reach) / S); y <= y1; y++) {
          const box = boxes.get(key(x, y));
          if (!box) continue;
          for (let q = 0; q < box.length; q += 2) {
            const ln = lines[box[q]].pts, a = ln[box[q + 1]], b = ln[box[q + 1] + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
            let u = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
            u = u < 0 ? 0 : u > 1 ? 1 : u;
            const ex = p[0] - a[0] - u * dx, ey = p[1] - a[1] - u * dy, e = ex * ex + ey * ey;
            if (e < d2) { d2 = e; l = box[q]; i = box[q + 1]; t = u; }
          }
        }
        if (l < 0) return null;
        const line = lines[l], a = line.pts[i], b = line.pts[i + 1];
        return { d: Math.sqrt(d2), p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], line, at: line.cum[i] + (line.cum[i + 1] - line.cum[i]) * t };
      };
      return { near, lines };
    }

    // The lines that keep areas apart: { lines, loose }. lines are your borders ({ pts, bb, guide:
    // true, key }) and, where one stops a little short of a coast, of another border or of a lake
    // that others come to, the way it would go on from there (the same, but no guide: nothing's
    // drawn along it). loose are the ends that come to nothing.
    function linesOf(borders, coast, lakes) {
      const boxed = (pts, guide) => ({ pts, bb: L.bbox(pts), guide: !!guide, key: L.hash(pts.join() + !!guide).toString(36) }), lines = borders.map((b) => boxed(b.pts, true)), loose = [], met = new Map();
      const ends = borders.flatMap((b, i) => [{ i, p: b.pts[0] }, { i, p: b.pts[b.pts.length - 1] }])
        .filter((e) => !borders.some((b, i) => i !== e.i && L.inBB(e.p, b.bb, 1) && L.lineDist(e.p, b.pts) < 0.6));
      for (const e of ends) {
        const lake = lakes.find((l) => L.inBB(e.p, l.bb, 8) && (L.inPoly(e.p, l.poly) || L.lineDist(e.p, l.poly, true) < 8));
        if (lake) { e.lake = lake; met.set(lake, (met.get(lake) || 0) + 1); }
      }
      const past = (a, b, far) => { const d = L.dist(a, b) || 1; return [b[0] + (b[0] - a[0]) / d * far, b[1] + (b[1] - a[1]) / d * far]; };
      for (const e of ends) {
        if (e.lake && met.get(e.lake) > 1) { lines.push(boxed([e.p, e.lake.c])); continue; } // (across the lake, to the others)
        if (coast && !coast.onLand(e.p)) continue;                                            // (it runs out to sea already)
        const s = coast && coast.nearShore(e.p, CARRY);
        let best = s && { d: s.d, p: past(e.p, s.p, 6) };
        borders.forEach((b, i) => {
          if (i === e.i || !L.inBB(e.p, b.bb, CARRY)) return;
          const q = L.nearest(e.p, b.pts);
          if (q.d < CARRY && (!best || q.d < best.d)) best = { d: q.d, p: past(e.p, q.p, 0.5) };
        });
        if (best) lines.push(boxed([e.p, best.p])); else loose.push(e.p);
      }
      return { lines, loose };
    }

    /* ---------- Following a line that's there ---------- */

    // The way along some lines (an index of them) that runs by the points: from one to the next,
    // it's the line itself, every bend of it.
    function trace(points, index, reach) {
      const hits = points.map((p) => index.near(p, reach)).filter(Boolean);
      if (hits.length < 2) return hits.map((h) => h.p);
      const gap = (a, b) => { // how far it is along the line from a to b, below 0 if it's back the way
        let d = b.at - a.at;
        if (a.line.closed) { const all = a.line.cum[a.line.cum.length - 1]; if (d > all / 2) d -= all; else if (d < -all / 2) d += all; }
        return d;
      };
      // Which way it goes along each line.
      const way = new Map();
      for (let i = 1; i < hits.length; i++) if (hits[i].line === hits[i - 1].line) { const d = gap(hits[i - 1], hits[i]); way.set(hits[i].line, (way.get(hits[i].line) || 0) + L.clamp(d, -6, 6)); }
      const out = [hits[0].p];
      let last = hits[0];
      for (let i = 1; i < hits.length; i++) {
        const h = hits[i];
        if (h.line === last.line) {
          const d = gap(last, h), dir = way.get(h.line) < 0 ? -1 : 1;
          if (d * dir <= 0) continue; // (back a little: it's been there)
          const between = [], { pts, cum, closed } = h.line, n = pts.length - (closed ? 1 : 0), all = cum[cum.length - 1];
          let k = L.idxAt(cum, last.at), off = 1;
          if (dir > 0) while (cum[k] <= last.at && k < cum.length - 1) k++; else while (cum[k] >= last.at && k > 0) k--;
          for (let q = 0; q < n; q++) {
            let at = cum[k], along = (at - last.at) * dir;
            if (closed && along < 0) along += all;
            if (along >= d * dir) break;
            between.push(pts[k]);
            k += dir;
            if (closed) { if (k >= pts.length) k = 1; else if (k < 0) k = pts.length - 2; } else if (k < 0 || k >= pts.length) break;
          }
          for (const p of between) off = Math.max(off, L.segDist(p, last.p, h.p));
          if (off < 14) out.push(...between); // (a place that narrow isn't on the grid, but it's part of the shore)
        }
        out.push(h.p);
        last = h;
      }
      return out;
    }

    // A line with more points where they're far apart, and fewer where they're close together but it's
    // all the same without them.
    function evened(pts, step, closed) {
      const all = closed ? pts.concat([pts[0]]) : pts, out = [all[0]];
      for (let i = 1; i < all.length; i++) {
        const a = out[out.length - 1], b = all[i], d = L.dist(a, b), n = Math.round(d / step), last = i === all.length - 1;
        if (!last && d < step * 0.8 && L.segDist(b, a, all[i + 1]) < step * 0.02) continue;
        for (let j = 1; j < n; j++) out.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
        out.push(b);
      }
      if (closed) out.pop();
      return out;
    }

    // Evens out a line of points. Its ends stay where they are, and so do the points that have a
    // place of their own (keep: that place for each, or null).
    function soften(pts, times, closed, keep) {
      const n = pts.length;
      let a = keep ? pts.map((p, i) => keep[i] || p) : pts;
      if (n < 3) return a;
      for (let t = 0; t < times; t++) {
        const b = new Array(n);
        for (let i = 0; i < n; i++) {
          if (!closed && (i === 0 || i === n - 1) || keep && keep[i]) { b[i] = a[i]; continue; }
          const p = a[(i + n - 1) % n], q = a[i], r = a[(i + 1) % n];
          b[i] = [(p[0] + 2 * q[0] + r[0]) / 4, (p[1] + 2 * q[1] + r[1]) / 4];
        }
        a = b;
      }
      return a;
    }

    /* ---------- Settling ---------- */

    // Goes over the points of a grid g ({ x0, y0, nx, ny, step }) that a loop goes round, row by row:
    // fn(k, w), w above 0 where it goes round them the way that makes its area (L.area) more than 0.
    function around(loop, g, fn) {
      const rows = new Map(), n = loop.length;
      for (let i = 0; i < n; i++) {
        const a = loop[i], b = loop[(i + 1) % n], ay = (a[1] - g.y0) / g.step, by = (b[1] - g.y0) / g.step, turn = by > ay ? 1 : -1;
        for (let j = Math.max(0, Math.ceil(Math.min(ay, by))), end = Math.min(g.ny - 1, Math.ceil(Math.max(ay, by)) - 1); j <= end; j++) {
          const x = ((a[0] + (b[0] - a[0]) * (j - ay) / (by - ay)) - g.x0) / g.step, row = rows.get(j);
          if (row) row.push([x, turn]); else rows.set(j, [[x, turn]]);
        }
      }
      for (const [j, row] of rows) {
        row.sort((p, q) => p[0] - q[0]);
        for (let q = 0, w = 0; q + 1 < row.length; q++) {
          w -= row[q][1];
          if (w) for (let i = Math.max(0, Math.ceil(row[q][0])), end = Math.min(g.nx - 1, Math.ceil(row[q + 1][0]) - 1); i <= end; i++) fn(j * g.nx + i, w);
        }
      }
    }

    // How far an area as big as this reaches for a coast, a border or a neighbour (map units).
    const reachOf = (area) => L.clamp(0.2 * Math.sqrt(area), 6, 30);

    // Settles areas that share out the same ground. list: { ring (its outline as it was drawn, a
    // closed loop), bb, side ('land' or 'sea', what it keeps to; 'any' for both, and '' for one
    // that has no land or sea to itself and reaches for nothing), id, least (how
    // much of it has to be on the side it keeps to, or it's left as it was drawn: 0.02 when it
    // isn't given), mends (the parts of its edge that were drawn again: { line, gone, at, add },
    // the new line and the old one, which run the same way, so that a loop along the old one and back
    // along the new one makes L.area more than 0 where it goes round what's cut off the area, and less
    // where it goes round what's added to it; or { loop, at }, such a loop as it is; the latest, by
    // at, counts; add is for one that only adds) }. o:
    // - ground: the land under them (groundOf in atlas.js), or null for none; shores: an index of
    //   its shore lines
    // - lines, loose: what keeps them apart (linesOf); under: outlines they lie on, to go by as if
    //   they were borders ([ring, ...])
    // - cuts: outlines cut out of them all
    // - step: how fine a grid (the ground's own when it isn't given); reach(area) in map units
    // - ragged(p, much): moves a point of an edge that's nobody's line a little, so that it's as
    //   uneven as a drawn border; or straight: such an edge is made of straight stretches instead,
    //   that stray no more than this from it
    // Gives, for each in the same order, { rings, poly, bb, inland, front, next, shared }: rings is all
    // of its outline (a ring inside another is a hole), poly the biggest of them, inland the
    // stretches of its edge that aren't a shore, front those of them that are its alone to show
    // (along no border that's drawn, and not given for the one on the other side as well), next the
    // ids of those it borders on,
    // and shared the stretches it has in common with one of them: [{ id, pts }].
    function settle(list, o) {
      const G = o.ground, step = o.step || (G ? G.g.step : 2), reach = o.reach || reachOf;
      const box = L.bbox(list.flatMap((a) => a.ring)), all = L.bbox(list.flatMap((a) => [[a.bb[0], a.bb[1]], [a.bb[2], a.bb[3]]])), most = Math.max(...list.map((a) => reach(Math.abs(L.area(a.ring)))));
      const ox = G ? G.g.x0 : 0, oy = G ? G.g.y0 : 0, pad = Math.ceil(most * 1.7 / step) + 3;
      // (first it's only worked out as far as it would be without what was drawn again: from that window on)
      const win = [Math.floor((box[0] - ox) / step) - pad, Math.floor((box[1] - oy) / step) - pad, Math.ceil((box[2] - ox) / step) + pad, Math.ceil((box[3] - oy) / step) + pad];
      const i0 = Math.min(win[0], Math.floor((all[0] - ox) / step) - 4), j0 = Math.min(win[1], Math.floor((all[1] - oy) / step) - 4);
      const g = { x0: ox + i0 * step, y0: oy + j0 * step, step, nx: Math.max(win[2], Math.ceil((all[2] - ox) / step) + 4) - i0 + 1, ny: Math.max(win[3], Math.ceil((all[3] - oy) / step) + 4) - j0 + 1 };
      const { nx, ny } = g, n = nx * ny, N = list.length;
      const at = (k) => [g.x0 + (k % nx) * step, g.y0 + Math.floor(k / nx) * step];
      const rim = (k) => { const i = k % nx; return i === 0 || i === nx - 1 || k < nx || k >= n - nx; };
      const past = (k) => { const i = k % nx + i0, j = Math.floor(k / nx) + j0; return i <= win[0] || i >= win[2] || j <= win[1] || j >= win[3]; };

      // The land (1) and the sea (0).
      const dry = new Uint8Array(n);
      if (G && step === G.g.step) {
        for (let j = Math.max(0, -j0); j < ny && j + j0 < G.g.ny; j++) for (let i = Math.max(0, -i0); i < nx && i + i0 < G.g.nx; i++) if (G.S[(j + j0) * G.g.nx + i + i0] > 0) dry[j * nx + i] = 1;
      } else if (G) for (let k = 0; k < n; k++) if (G.onLand(at(k))) dry[k] = 1;
      const goes = (a, k) => (a.side === 'land' ? dry[k] === 1 : a.side === 'sea' ? dry[k] === 0 : true);

      // The walls: for each point, 1 + which line passes between it and the next one along (at 2k)
      // or the next one down (2k + 1). A line that passes there twice doesn't part them.
      const wall = new Uint16Array(n * 2), across = [];
      const build = (pts, guide) => {
        const odd = new Set(), id = across.push({ pts, guide: !!guide, index: null }), flip = (e) => { if (!odd.delete(e)) odd.add(e); };
        for (let q = 0; q + 1 < pts.length; q++) {
          const ax = (pts[q][0] - g.x0) / step, ay = (pts[q][1] - g.y0) / step, bx = (pts[q + 1][0] - g.x0) / step, by = (pts[q + 1][1] - g.y0) / step;
          for (let i = Math.max(0, Math.ceil(Math.min(ax, bx))), end = Math.min(nx - 1, Math.floor(Math.max(ax, bx))); i <= end; i++) {
            if ((ax < i) === (bx < i)) continue;
            const j = Math.floor(ay + (by - ay) * (i - ax) / (bx - ax));
            if (j >= 0 && j < ny - 1) flip((j * nx + i) * 2 + 1);
          }
          for (let j = Math.max(0, Math.ceil(Math.min(ay, by))), end = Math.min(ny - 1, Math.floor(Math.max(ay, by))); j <= end; j++) {
            if ((ay < j) === (by < j)) continue;
            const i = Math.floor(ax + (bx - ax) * (j - ay) / (by - ay));
            if (i >= 0 && i < nx - 1) flip((j * nx + i) * 2);
          }
        }
        const set = [];
        for (const e of odd) if (!wall[e]) { wall[e] = id; set.push(e); }
        return set;
      };
      const view = [g.x0, g.y0, g.x0 + (nx - 1) * step, g.y0 + (ny - 1) * step], meets = (bb) => bb[0] <= view[2] && bb[2] >= view[0] && bb[1] <= view[3] && bb[3] >= view[1];
      for (const l of o.lines || []) if (l.guide && meets(l.bb)) build(l.pts, true);
      for (const r of o.under || []) if (meets(L.bbox(r))) build(r.concat([r[0]]), true);
      for (const l of o.lines || []) if (!l.guide && meets(l.bb)) build(l.pts, false);
      // The wall between two points that are next to each other, or 0.
      const between = (k, m) => (m === k + 1 ? wall[2 * k] : m === k - 1 ? wall[2 * m] : m === k + nx ? wall[2 * k + 1] : wall[2 * m + 1]);
      const four = [1, -1, nx, -nx], eight = four.concat([nx + 1, nx - 1, 1 - nx, -nx - 1]);

      // Spreads out from some points over those where can is 1, through no wall, up to limit (in
      // steps). near[k] is then how far k is from the nearest of them, in fifths of a step, and
      // from[k] which that is. Gives the points it came to; done() has to be called with them after.
      const near = new Int32Array(n).fill(FAR), from = new Int32Array(n);
      const spread = (seeds, can, limit, start) => {
        const stop = Math.round(limit * 5), queue = [], seen = [];
        const put = (k, d, f) => {
          if (d > stop || d >= near[k]) return;
          if (near[k] === FAR) seen.push(k);
          near[k] = d; from[k] = f;
          (queue[d] || (queue[d] = [])).push(k);
        };
        for (const k of seeds) put(k, start || 0, k);
        for (let d = start || 0; d < queue.length; d++) {
          for (const k of queue[d] || []) {
            if (near[k] !== d) continue;
            const f = from[k], e = can[k + 1] && !wall[2 * k], w = can[k - 1] && !wall[2 * (k - 1)], s = can[k + nx] && !wall[2 * k + 1], u = can[k - nx] && !wall[2 * (k - nx) + 1];
            if (e) put(k + 1, d + 5, f);
            if (w) put(k - 1, d + 5, f);
            if (s) put(k + nx, d + 5, f);
            if (u) put(k - nx, d + 5, f);
            // (slantwise only where it could go both ways round)
            if (e && s && can[k + nx + 1] && !wall[2 * (k + 1) + 1] && !wall[2 * (k + nx)]) put(k + nx + 1, d + 7, f);
            if (w && s && can[k + nx - 1] && !wall[2 * (k - 1) + 1] && !wall[2 * (k + nx - 1)]) put(k + nx - 1, d + 7, f);
            if (e && u && can[k - nx + 1] && !wall[2 * (k - nx + 1) + 1] && !wall[2 * (k - nx)]) put(k - nx + 1, d + 7, f);
            if (w && u && can[k - nx - 1] && !wall[2 * (k - nx - 1) + 1] && !wall[2 * (k - nx - 1)]) put(k - nx - 1, d + 7, f);
          }
        }
        return seen;
      };
      const done = (seen) => { for (const k of seen) near[k] = FAR; };

      // The pieces some points are in (parted by walls, and by what isn't among them), the biggest first.
      const scratch = new Uint8Array(n);
      const pieces = (cells) => {
        for (const k of cells) scratch[k] = 1;
        const out = [];
        for (const first of cells) {
          if (scratch[first] !== 1) continue;
          const part = [first];
          scratch[first] = 2;
          for (let q = 0; q < part.length; q++) for (const d of four) { const k = part[q], m = k + d; if (scratch[m] === 1 && !between(k, m)) { scratch[m] = 2; part.push(m); } }
          out.push(part);
        }
        for (const k of cells) scratch[k] = 0;
        return out.sort((p, q) => q.length - p.length || p[0] - q[0]);
      };
      // How deep a piece goes from the walls round it that satisfy ok(k, m), in steps.
      const depthOf = (part, ok) => {
        for (const k of part) scratch[k] = 1;
        const seen = spread(part.filter((k) => four.some((d) => ok(k, k + d))), scratch, 1e4, 2);
        let deep = 0;
        for (const k of seen) deep = Math.max(deep, near[k]);
        done(seen);
        for (const k of part) scratch[k] = 0;
        return deep / 5;
      };

      /* What each was drawn over: the points in its outline, on the ground it keeps to. */
      const cut = new Uint8Array(n);
      for (const c of o.cuts || []) L.fillRing(c, g, cut);
      const own = new Uint16Array(n), rivals = new Map(), both = new Map();
      const areas = list.map((a, x) => {
        const ai = Math.floor((a.bb[0] - g.x0) / step) - 1, aj = Math.floor((a.bb[1] - g.y0) / step) - 1, sub = { x0: g.x0 + ai * step, y0: g.y0 + aj * step, step, nx: Math.ceil((a.bb[2] - g.x0) / step) + 2 - ai, ny: Math.ceil((a.bb[3] - g.y0) / step) + 2 - aj };
        const inside = L.fillRing(a.ring, sub, new Uint8Array(sub.nx * sub.ny)), cells = [];
        let all = 0;
        for (let q = 0; q < inside.length; q++) {
          if (!inside[q]) continue;
          all++;
          const k = (Math.floor(q / sub.nx) + aj) * nx + q % sub.nx + ai;
          if (!cut[k] && goes(a, k)) cells.push(k);
        }
        return { a, x, all, cells, sub, inside, minor: null, deep: null, drawn: cells.length < Math.max(1, all * (a.least == null ? 0.02 : a.least)) };
      });
      const local = (A, k) => (Math.floor(k / nx) - Math.round((A.sub.y0 - g.y0) / step)) * A.sub.nx + k % nx - Math.round((A.sub.x0 - g.x0) / step);
      const live = areas.filter((A) => !A.drawn);
      for (const A of live) A.reach = Math.min(reach(A.cells.length * step * step), A.a.side === 'sea' ? 12 : FAR) / step; // (in steps; a bay needn't reach far)

      // A border that stops short of an area's edge, inside it, goes on to the edge, for that area.
      const fenced = (A, fn) => {
        const ends = (o.loose || []).filter((p) => L.inBB(p, A.a.bb, 0) && L.inPoly(p, A.a.ring)), set = [];
        if (ends.length) {
          for (const k of A.cells) scratch[k] = 1;
          for (const p of ends) {
            const pi = Math.round((p[0] - g.x0) / step), pj = Math.round((p[1] - g.y0) / step), R = Math.ceil(A.reach) + 1;
            let best = null, least = R * R;
            for (let j = Math.max(0, pj - R); j <= Math.min(ny - 1, pj + R); j++) for (let i = Math.max(0, pi - R); i <= Math.min(nx - 1, pi + R); i++) {
              const d = (i - pi) * (i - pi) + (j - pj) * (j - pj);
              if (d < least && !scratch[j * nx + i]) { least = d; best = [g.x0 + i * step, g.y0 + j * step]; }
            }
            if (best) set.push(...build([p, best], false));
          }
          for (const k of A.cells) scratch[k] = 0;
        }
        const out = fn();
        for (const e of set) wall[e] = 0;
        return out;
      };

      // What a border cuts off from the rest of an area is less its own than the rest is.
      for (const A of live) {
        const parts = fenced(A, () => pieces(A.cells));
        for (const k of A.cells) scratch[k] = 1;
        for (const part of parts.slice(1)) {
          if (part.length >= parts[0].length / 2 || !part.some((k) => four.some((d) => between(k, k + d) && scratch[k + d]))) continue;
          (A.beyond = A.beyond || []).push(part);
          A.minor = A.minor || new Set();
          for (const k of part) A.minor.add(k);
        }
        for (const k of A.cells) scratch[k] = 0;
        for (const k of A.cells) {
          if (!own[k]) { own[k] = A.x + 1; continue; }
          const claim = rivals.get(k);
          if (claim) claim.push(A.x); else rivals.set(k, [own[k] - 1, A.x]);
        }
      }
      for (const claim of rivals.values()) for (const x of claim) for (const y of claim) if (x < y) both.set(x * N + y, (both.get(x * N + y) || 0) + 1);
      // Of two areas that were both drawn over a point, the one that has it.
      const deep = (A, k) => { if (!A.deep) A.deep = L.distance(A.inside, A.sub.nx, A.sub.ny); return A.deep[local(A, k)]; };
      const has = (x, y, k) => {
        const A = areas[x], B = areas[y], ma = !A.minor || !A.minor.has(k), mb = !B.minor || !B.minor.has(k);
        if (ma !== mb) return ma ? x : y;
        const small = A.cells.length < B.cells.length || A.cells.length === B.cells.length && A.a.id < B.a.id ? A : B;
        if (both.get(Math.min(x, y) * N + Math.max(x, y)) > SHARE * small.cells.length) return small.x;
        const da = deep(A, k), db = deep(B, k);
        return da > db || da === db && A.a.id < B.a.id ? x : y;
      };
      for (const [k, claim] of rivals) own[k] = claim.reduce((x, y) => has(x, y, k)) + 1;
      const share = () => { for (const A of live) A.cells = []; for (let k = 0; k < n; k++) if (own[k]) areas[own[k] - 1].cells.push(k); };
      // (what lies beyond a border and is mostly another's by now isn't its at all)
      for (const A of live) for (const part of A.beyond || []) {
        const left = part.filter((k) => own[k] === A.x + 1);
        if (left.length < part.length * 0.6) for (const k of left) own[k] = 0;
      }
      if (rivals.size) share();

      // Which ground is right by what was drawn again (once it's been laid on, below): then only that
      // settles again. It holds how near something a line drawn there has to end to go on to it, in
      // steps (tenths, and one over): what's HAIR on the screen it was drawn on, but no more than NIGH.
      let firm = null;
      const NIGH = 2.5, HAIR = 7, pull = (k) => (firm[k] - 1) / 10;
      const firmUp = (k, m) => { const f = 1 + Math.round(L.clamp(HAIR * (m.px || 0.6) / step, 0, NIGH) * 10); for (const d of eight) if (firm[k + d] < f) firm[k + d] = f; };
      const about = (part) => !firm || part.some((k) => firm[k]), pullOf = (part) => part.reduce((n, k) => Math.max(n, pull(k)), 0);

      // Scraps are given up: a strip on the far side of a border, what's left beyond a neighbour,
      // and a corner of some other island.
      const massOf = () => { // which piece of land (or sea) each point's on, and how big that is
        const id = new Int32Array(n), size = [0];
        for (let s = 0; s < n; s++) if (past(s) && !rim(s)) id[s] = -1; // (no further than the window)
        for (let s = 0; s < n; s++) {
          if (id[s]) continue;
          const stack = [s], me = size.push(0) - 1;
          id[s] = me;
          while (stack.length) {
            const k = stack.pop(), i = k % nx;
            size[me]++;
            if (i < nx - 1 && !id[k + 1] && dry[k + 1] === dry[k]) { id[k + 1] = me; stack.push(k + 1); }
            if (i > 0 && !id[k - 1] && dry[k - 1] === dry[k]) { id[k - 1] = me; stack.push(k - 1); }
            if (k + nx < n && !id[k + nx] && dry[k + nx] === dry[k]) { id[k + nx] = me; stack.push(k + nx); }
            if (k >= nx && !id[k - nx] && dry[k - nx] === dry[k]) { id[k - nx] = me; stack.push(k - nx); }
          }
        }
        return { id, size };
      };
      let mass = null;
      const scraps = () => {
        for (const A of live) {
          const parts = fenced(A, () => pieces(A.cells)), [main, ...rest] = parts;
          if (!rest.length) continue;
          let gone = false;
          for (const part of rest) {
            if (!about(part)) continue;
            const walled = (k, m) => between(k, m) && own[m] === A.x + 1, others = () => part.filter((k) => four.some((d) => own[k + d] && own[k + d] !== A.x + 1 && !between(k, k + d))).length;
            let drop = false;
            const over = part.some((k) => four.some((d) => walled(k, k + d)));
            if (firm) drop = part.length < 12 || over && depthOf(part, walled) <= pullOf(part); // (what you drew is what you meant, but for a speck, and a sliver along a border)
            else if (over) drop = depthOf(part, walled) <= A.reach * 0.8 || part.length < main.length * 0.15 && others() > 3;
            else if (part.length < main.length * 0.1) {
              mass = mass || massOf();
              const other = mass.id[part[0]] !== mass.id[main[0]];
              drop = other ? part.length < main.length * 0.05 && part.length < mass.size[mass.id[part[0]]] * 0.35 : part.some((k) => four.some((d) => own[k + d] && own[k + d] !== A.x + 1)) && part.length < A.reach * A.reach;
            }
            if (drop) { gone = true; for (const k of part) own[k] = 0; }
          }
          if (gone) A.cells = A.cells.filter((k) => own[k]);
        }

        // So is a thin strip that one has left between a neighbour and the coast, or a border: it's
        // the neighbour that reaches those.
        if (live.length > 1) for (const A of live) {
          if (!A.cells.some((k) => (!firm || firm[k]) && four.some((d) => own[k + d] && own[k + d] !== A.x + 1))) continue;
          for (const k of A.cells) scratch[k] = 1;
          const edge = A.cells.filter((k) => four.some((d) => !scratch[k + d] || between(k, k + d))), seen = spread(edge, scratch, 1e4, 2);
          let wide = 0;
          for (const k of seen) wide = Math.max(wide, near[k]);
          const thin = Math.min(4 * 5 * 2 / step * (firm ? 0.4 : 1), wide / 2), broad = seen.filter((k) => near[k] >= thin);
          done(seen);
          const kept = spread(broad, scratch, (thin + 3) / 5);
          const strips = A.cells.filter((k) => near[k] === FAR);
          done(kept);
          for (const k of A.cells) scratch[k] = 0;
          for (const part of pieces(strips)) {
            const by = part.filter((k) => four.some((d) => own[k + d] && own[k + d] !== A.x + 1 && !between(k, k + d))), end = part.filter((k) => four.some((d) => !goes(A.a, k + d) || between(k, k + d)));
            if (by.length > 2 && end.length > 2 && by.length >= part.length * 0.12 && about(part)) for (const k of part) own[k] = 0;
          }
          A.cells = A.cells.filter((k) => own[k]);
        }
      };

      /* Reaching out: to a coast, a border or a neighbour that an edge runs along. */
      const free = new Uint8Array(n), barred = (x, k) => areas[x].never && areas[x].never.has(k);
      const bare = (side) => { for (let k = 0; k < n; k++) free[k] = own[k] || cut[k] || (firm ? rim(k) : past(k)) || (side === 'sea' ? dry[k] : side === 'land' && !dry[k]) ? 0 : 1; };
      const reachOut = () => {
        const wants = new Map();
        for (const side of ['land', 'sea', 'any']) {
          const some = live.filter((A) => A.a.side === side && A.reach > 0 && A.cells.length);
          if (!some.length) continue;
          bare(side);
          for (const A of some) {
            const D = firm ? Math.min(A.reach, NIGH) : A.reach, mine = A.x + 1, out = [], open = A.never ? free.slice() : free, held = new Map();
            if (A.never) for (const k of A.never) open[k] = 0;
            for (const k of A.cells) if (!firm || firm[k]) for (const d of four) { const m = k + d; if (open[m] && !between(k, m)) { out.push(m); if (firm) held.set(m, Math.max(held.get(m) || 0, pull(k))); } }
            if (!out.length) continue;
            const least = (w) => (firm ? Math.min(D, held.get(w)) : D);
            const seen = spread(out, open, D * 1.6, 5), away = new Map(seen.map((k) => [k, near[k]])), root = new Map(seen.map((k) => [k, from[k]]));
            done(seen);
            // Those that are up against something, and how far each point of the edge is from them.
            const can = new Uint8Array(n), stops = [], beside = new Set();
            for (const k of seen) can[k] = 1;
            for (const k of seen) {
              if (four.some((d) => { const m = k + d; return between(k, m) || !goes(A.a, m) || cut[m]; })) stops.push(k);
              else if (four.some((d) => own[k + d] && own[k + d] !== mine)) { stops.push(k); beside.add(k); }
            }
            const back = spread(stops, can, D, 3), edge = [...new Set(out)], along = new Map(), left = new Map(back.map((k) => [k, near[k]]));
            for (const w of edge) {
              const t = near[w] === FAR ? FAR : near[w] + 5;
              along.set(w, { t, ok: t <= least(w) * 5 && away.get(from[w]) >= ALONG * t - 5, other: beside.has(from[w]) });
            }
            done(back);
            // An edge goes on where most of it round there would.
            const R = Math.round(L.clamp(D * 0.35, 2, 6)), goesOn = new Map();
            for (const w of edge) {
              let all = 0, yes = 0, sum = 0;
              for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const e = along.get(w + j * nx + i); if (e) { all++; if (e.ok) { yes++; sum += e.t; } } }
              if (yes >= all * 0.5) goesOn.set(w, { t: along.get(w).ok ? along.get(w).t : Math.min(least(w) * 5, sum / yes), other: along.get(w).other, D: least(w) });
            }
            for (const k of seen) {
              const to = goesOn.get(root.get(k)), d = away.get(k);
              if (!to || d > to.t + to.D * 2.5) continue;
              // (a gap between two is closed, but nothing grows out of the end of it)
              if (to.other && d + (left.has(k) ? left.get(k) : FAR) > to.t * 1.1 + 6) continue;
              const was = wants.get(k);
              if (!was || d < was.d) wants.set(k, { d, x: A.x });
            }
          }
        }
        for (const [k, w] of wants) own[k] = w.x + 1;
      };

      // What's left between them all: a headland, or a corner that's shut in.
      const fillIn = () => {
        for (const side of ['land', 'sea', 'any']) {
          if (!live.some((A) => A.a.side === side && A.reach > 0)) continue;
          bare(side);
          const left = [];
          for (let k = 0; k < n; k++) if (free[k]) left.push(k);
          const sizes = new Map();
          for (let k = 0; k < n; k++) if (own[k]) sizes.set(own[k], (sizes.get(own[k]) || 0) + 1);
          for (const part of pieces(left)) {
            const by = new Map(), across = new Map();
            let open = false, loose = 0;
            for (const k of part) for (const d of four) {
              const m = k + d;
              if (between(k, m)) { if (own[m] && areas[own[m] - 1].a.side === side && !barred(own[m] - 1, k)) across.set(own[m], (across.get(own[m]) || 0) + 1); else loose++; }
              if (firm ? rim(m) : past(m)) open = true; else if (own[m] && !between(k, m) && areas[own[m] - 1].a.side === side && areas[own[m] - 1].reach > 0 && !barred(own[m] - 1, k)) by.set(own[m], (by.get(own[m]) || 0) + 1);
            }
            // (what's left beside a line drawn again goes to an area only if it's no wider than that would
            // go on to a border, and none of it is what was cut off the area for good)
            if (firm) for (const x of [...by.keys()]) if (part.some((k) => barred(x - 1, k)) || depthOf(part, (k, m) => own[m] === x && !between(k, m)) + 0.6 > pullOf(part)) by.delete(x);
            if (open || !about(part)) continue;
            // (a speck that's shut in by borders on all sides goes to the one that's across most of them)
            if (!by.size && part.length <= SPECK) {
              const [most] = [...across].sort((p, q) => q[1] - p[1] || p[0] - q[0]), all = [...across.values()].reduce((s, c) => s + c, 0);
              if (most && loose <= all * 0.4) for (const k of part) own[k] = most[0];
            }
            if (!by.size) continue;
            const big = firm ? 30 : Math.max(...[...by.keys()].map((x) => Math.min(sizes.get(x) * 0.12, Math.pow(2.4 * areas[x - 1].reach, 2))));
            if (part.length > big) continue;
            // (all of it goes to one that has most of its edge)
            const touch = [...by.values()].reduce((s, c) => s + c, 0), one = [...by].find(([, c]) => c > touch * 0.62);
            if (one) { for (const k of part) if (!barred(one[0] - 1, k)) own[k] = one[0]; continue; }
            for (const k of part) scratch[k] = 1;
            const next = [];
            for (const k of part) for (const d of four) { const m = k + d; if (by.has(own[m]) && !between(k, m) && !barred(own[m] - 1, k)) { next.push([k, own[m]]); break; } }
            const to = new Map(next), seen = spread(to.keys(), scratch, 1e4);
            for (const k of seen) if (!barred(to.get(from[k]) - 1, k)) own[k] = to.get(from[k]);
            done(seen);
            for (const k of part) scratch[k] = 0;
          }
        }
      };

      scraps();
      reachOut();
      fillIn();

      // What was drawn again since then, the latest last.
      const mends = live.flatMap((A) => (A.a.mends || []).map((m) => ({ A, m }))).sort((p, q) => p.m.at - q.m.at || p.A.x - q.A.x);
      if (mends.length) firm = new Uint8Array(n);
      for (const { A, m } of mends) {
        const mine = A.x + 1, off = [], on = [], seen = new Set(), old = m.gone && indexOf([lineOf(m.gone)], 8), far = step * (o.ragged ? 2.3 : 1.5);
        around(m.loop || m.gone.concat(m.line.slice().reverse()), g, (k, w) => { if (rim(k)) return; seen.add(k); if (w < 0) on.push(k); else if (!m.add) off.push(k); });
        // Which side of the old line a point is that's near it: 1 for the area's own, -1 for the other, 0 for neither.
        const side = (k) => {
          const p = at(k), h = old.near(p, far), cum = h && h.line.cum;
          if (!h || h.at <= 0 || h.at >= cum[cum.length - 1]) return 0;
          const i = Math.max(1, L.idxAt(cum, h.at)), a = h.line.pts[i - 1], b = h.line.pts[i];
          return Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
        };
        // (its edge can be a little to one side of where it showed: what's left between goes the same way)
        const widen = (cells, which, ok) => { for (let q = 0; q < cells.length; q++) for (const d of eight) { const k = cells[q] + d; if (seen.has(k) || rim(k)) continue; seen.add(k); if (ok(k) && side(k) === which) cells.push(k); } };
        if (old) { widen(off, -1, (k) => own[k] === mine); widen(on, 1, (k) => own[k] !== mine && !cut[k] && goes(A.a, k)); }
        // (it isn't to grow back over what's cut off it, but right by a border it can still go on to that)
        const byLine = (k) => four.some((d) => between(k, k + d) || !rim(k + d) && four.some((e) => between(k + d, k + d + e)));
        for (const k of off) { if (own[k] === mine) own[k] = 0; if (!byLine(k)) (A.never = A.never || new Set()).add(k); firmUp(k, m); }
        for (const k of on) { if (cut[k] || !goes(A.a, k)) continue; own[k] = mine; if (A.never) A.never.delete(k); firmUp(k, m); }
      }
      if (mends.length) {
        share();
        scraps();
        reachOut();
        fillIn();
      }

      /* The edges between them, as lines. */
      // A corner is a point between four of the grid's, and an edge runs from one to the next, with
      // the area it's round on its right. What kind an edge is says what it follows: a shore, a line
      // that's drawn, the outline of something that's cut out, or nothing (shared, or open).
      const NX = nx + 1, spotOf = (c) => [g.x0 + (c % NX - 0.5) * step, g.y0 + (Math.floor(c / NX) - 0.5) * step];
      const edges = [], byId = new Map(), corners = new Map();
      const sided = (k) => own[k] && (areas[own[k] - 1].a.side === 'land' || areas[own[k] - 1].a.side === 'sea');
      const edgeAt = (k, m) => { // (m is the next along, or the next down)
        const p = own[k], q = own[m];
        if (p === q) return;
        const down = m === k + nx, id = 2 * k + (down ? 1 : 0), i = k % nx, j = Math.floor(k / nx), w = wall[id];
        const kind = dry[k] !== dry[m] && (sided(k) || sided(m)) ? 'shore' : w && across[w - 1].guide ? 'line' : cut[k] || cut[m] ? 'cut' : p && q ? 'shared' : 'open';
        const e = { c: down ? [(j + 1) * NX + i, (j + 1) * NX + i + 1] : [j * NX + i + 1, (j + 1) * NX + i + 1], k, m, kind, by: kind === 'line' ? w : 0, run: null };
        byId.set(id, e);
        edges.push(e);
        for (const c of e.c) { const list2 = corners.get(c); if (list2) list2.push(e); else corners.set(c, [e]); }
      };
      for (let j = 0; j < ny; j++) for (let i = 0, k = j * nx; i < nx; i++, k++) { if (i < nx - 1) edgeAt(k, k + 1); if (j < ny - 1) edgeAt(k, k + nx); }

      // They're joined into chains, from one corner where three or more meet to the next, and those
      // into runs that follow the same thing.
      const runs = [], used = new Set(), other = (e, c) => (e.c[0] === c ? e.c[1] : e.c[0]);
      const same = (e, f) => e.kind === f.kind && e.by === f.by;
      for (const first of edges) {
        if (used.has(first)) continue;
        used.add(first);
        const chain = [first];
        let ends = [first.c[0], first.c[1]], loop = false;
        for (const end of [1, 0]) {
          for (;;) {
            const c = ends[end], at2 = corners.get(c);
            if (at2.length !== 2) break;
            const e = at2.find((f) => !used.has(f));
            if (!e) { loop = ends[0] === ends[1]; break; }
            used.add(e);
            if (end) chain.push(e); else chain.unshift(e);
            ends[end] = other(e, c);
          }
        }
        // Where the edge only crosses a line that's drawn, it doesn't follow it; and where it leaves
        // one for a step or two, it does.
        const split = () => { const out = []; chain.forEach((e, i) => { const last = out[out.length - 1]; if (last && same(e, chain[i - 1])) last.push(e); else out.push([e]); }); return out; };
        let parts = split();
        parts.forEach((part, i) => { const p = parts[i - 1], q = parts[i + 1]; if (part[0].kind !== 'line' && part[0].kind !== 'shore' && part.length < 5 && p && q && p[0].kind === 'line' && same(p[0], q[0])) for (const e of part) { e.kind = 'line'; e.by = p[0].by; } });
        parts = split();
        for (const part of parts) if (part[0].kind === 'line' && part.length < 4) for (const e of part) { e.kind = own[e.k] && own[e.m] ? 'shared' : 'open'; e.by = 0; }
        parts = split();
        if (loop && parts.length > 1 && same(parts[0][0], parts[parts.length - 1][0])) parts[0] = parts.pop().concat(parts[0]); // (it begins in the middle of one)
        for (const part of parts) {
          const run = { edges: part, whole: loop && parts.length === 1, kind: part[0].kind, by: part[0].by, pts: null, path: null };
          for (const e of part) e.run = run;
          runs.push(run);
        }
      }
      // The corners of a run in order.
      for (const run of runs) {
        const es = run.edges, path = [];
        if (es.length === 1) path.push(...es[0].c);
        else {
          let c = es[1].c.includes(es[0].c[0]) && !(es[1].c.includes(es[0].c[1]) && !run.whole) ? es[0].c[1] : es[0].c[0];
          path.push(c);
          for (const e of es) { c = other(e, c); path.push(c); }
        }
        run.path = path;
      }

      /* Their shapes. */
      const lineIndex = (w) => { const l = across[w - 1]; return l.index || (l.index = indexOf([lineOf(l.pts)], 8)); };
      const cutIndex = o.cuts && o.cuts.length ? indexOf(o.cuts.map((c) => lineOf(c, true)), 8) : null;
      const traced = (kind, by) => (kind === 'shore' ? o.shores : kind === 'line' ? lineIndex(by) : kind === 'cut' ? cutIndex : null);
      const NEAR = step * 2.4;
      // (the edge of a small area is less uneven: how much, for the areas on both sides of an edge)
      const even = (e) => Math.min(...[own[e.k], own[e.m]].filter(Boolean).map((x) => { const A = areas[x - 1]; return A.even || (A.even = L.clamp(Math.sqrt(A.cells.length) * step / 60, 0.12, 1)); }));
      const rough = (p, much) => (o.ragged ? o.ragged(p, (G ? L.smooth(3, 11, Math.abs(G.shore(p))) : 1) * much) : p);
      // Where a corner that runs end at is: on the shore or the line, if one of them follows that.
      const spots = new Map();
      const spot = (c) => {
        let s = spots.get(c);
        if (s) return s;
        const p = spotOf(c), kinds = corners.get(c).map((e) => e.run), shore = kinds.find((r) => r.kind === 'shore'), line = kinds.find((r) => r.kind === 'line'), out = kinds.find((r) => r.kind === 'cut');
        const on = (index, q) => { const h = index && index.near(q, NEAR); return h ? h.p : q; };
        if (shore) s = on(o.shores, line ? on(lineIndex(line.by), p) : p);
        else if (line) s = on(lineIndex(line.by), p);
        else if (out) s = on(cutIndex, p);
        else s = rough(p, Math.min(...corners.get(c).map(even)));
        spots.set(c, s);
        return s;
      };
      const drawnBy = (x) => { const A = areas[x - 1]; return A.outline || (A.outline = indexOf([lineOf(A.a.ring, true)].concat((A.a.mends || []).filter((m) => m.line).map((m) => Object.assign(lineOf(m.line), { fine: true }))), 8)); };
      const near2 = (a, b) => L.dist(a, b) < 0.02;
      for (const run of runs) {
        const { path, whole } = run, index = traced(run.kind, run.by), a = whole ? null : spot(path[0]), b = whole ? null : spot(path[path.length - 1]);
        let pts;
        if (index) {
          pts = trace(whole ? path.map(spotOf) : [a].concat(path.slice(1, -1).map(spotOf), [b]), index, NEAR);
          if (!whole) {
            while (pts.length && near2(pts[0], a)) pts.shift();
            while (pts.length && near2(pts[pts.length - 1], b)) pts.pop();
            pts = [a].concat(pts, [b]);
          }
        } else {
          pts = path.slice(1).map((c, i) => { const p = spotOf(path[i]), q = spotOf(c); return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; });
          if (!whole) pts = [spotOf(path[0])].concat(pts, [spotOf(path[path.length - 1])]);
          // Where it's as it was drawn, it's exactly that (but a straight one between two areas runs
          // between what was drawn for each).
          const e = run.edges[0], rings = [own[e.k], own[e.m]].filter(Boolean).map(drawnBy), on = pts.map((p) => {
            let q = null;
            for (const r of rings) { const h = r.near(p, step * 1.05); if (h && (!q || h.d < q.d)) q = h; }
            return q;
          });
          pts = soften(pts, 12, whole, on.map((h) => (h && (!o.straight || rings.length < 2 || h.line.fine) ? h.p : null)));
          // (what was drawn again is every bend of that, however small)
          pts = pts.flatMap((p, i) => {
            const h = on[i], next = on[i + 1];
            if (!h || !next || !h.line.fine || next.line !== h.line || Math.abs(next.at - h.at) > step * 4) return [p];
            const between2 = h.line.pts.filter((q, j) => h.line.cum[j] > Math.min(h.at, next.at) && h.line.cum[j] < Math.max(h.at, next.at));
            return [p].concat(next.at > h.at ? between2 : between2.reverse());
          });
          if (o.straight) {
            run.pts = L.straight(whole ? pts : [a].concat(pts.slice(1, -1), [b]), o.straight, step, whole);
            continue;
          }
          if (pts.length > 2) pts = evened(pts, Math.min(1.3, step * 0.8), whole);
          const much = even(e), cum = L.cum(pts), long = cum[cum.length - 1];
          pts = pts.map((p) => rough(p, much));
          if (!whole) { // (its ends are where the others that meet it there are)
            const da = [a[0] - pts[0][0], a[1] - pts[0][1]], z = pts[pts.length - 1], db = [b[0] - z[0], b[1] - z[1]], bend = Math.min(8, long / 2) || 1;
            pts = pts.map((p, i) => { const u = 1 - L.smooth(0, bend, cum[i]), v = 1 - L.smooth(0, bend, long - cum[i]); return [p[0] + da[0] * u + db[0] * v, p[1] + da[1] * u + db[1] * v]; });
          }
        }
        run.pts = pts;
      }

      // Round each area, run by run.
      const rings = list.map(() => []), inland = list.map(() => []), front = list.map(() => []), next = list.map(() => new Set()), shared = list.map(() => []);
      for (const e of edges) if (own[e.k] && own[e.m]) { next[own[e.k] - 1].add(list[own[e.m] - 1].id); next[own[e.m] - 1].add(list[own[e.k] - 1].id); }
      const starts = new Map(), walked = new Set();
      // The edge of area x from the point k toward d, as it's walked with x on the right: { e, from, k }.
      const step2 = (k, d) => {
        const m = k + d, i = k % nx, j = Math.floor(k / nx), e = byId.get(d === 1 ? 2 * k : d === -1 ? 2 * m : d === nx ? 2 * k + 1 : 2 * m + 1);
        return { e, k, from: d === -nx ? j * NX + i : d === 1 ? j * NX + i + 1 : d === nx ? (j + 1) * NX + i + 1 : (j + 1) * NX + i };
      };
      for (let k = 0; k < n; k++) if (own[k]) for (const d of four) if (own[k + d] !== own[k]) { const s = step2(k, d), key = own[k] + ':' + s.from, was = starts.get(key); if (was) was.push(s); else starts.set(key, [s]); }
      for (const [key, some] of starts) for (const first of some) {
        if (walked.has(first)) continue;
        const x = Number(key.split(':')[0]), pts = [];
        let s = first;
        // (it starts where a run does, unless the whole ring's one run)
        for (let guard = 0; guard < n && s && !walked.has(s); guard++) {
          const run = s.e.run, on = run.path, ahead = run.whole ? true : s.from === on[0] && other(s.e, s.from) === on[1], behind = !run.whole && s.from === on[on.length - 1] && other(s.e, s.from) === on[on.length - 2];
          if (run.whole) {
            // Which way round it goes is told by its first edge.
            const i = on.indexOf(s.from), next = on[(i + 1) % (on.length - 1)];
            pts.push(...(next === other(s.e, s.from) ? run.pts : run.pts.slice().reverse()));
          } else if (ahead || behind) pts.push(...(ahead ? run.pts : run.pts.slice().reverse()).slice(0, -1));
          else { // in the middle of a run: on to its end first
            walked.add(s);
            s = nextOf(x, s);
            if (s === first) break;
            continue;
          }
          let c = s;
          for (let q = 0; q < run.edges.length; q++) { walked.add(c); c = q < run.edges.length - 1 ? nextOf(x, c) : nextOf(x, c); }
          s = c;
          if (run.whole) break;
          if (walked.has(s) && first.e.run !== s.e.run) break;
        }
        if (pts.length > 2) rings[x - 1].push(pts);
      }
      function nextOf(x, s) {
        const c = other(s.e, s.from), some = starts.get(x + ':' + c);
        return some.length === 1 ? some[0] : some.find((t) => t.k === s.k) || some[0]; // (points that only touch at a corner aren't joined there)
      }
      for (const run of runs) {
        if (run.kind === 'shore') continue;
        const e = run.edges[0], both2 = [own[e.k], own[e.m]].filter(Boolean), line = run.whole ? run.pts.concat([run.pts[0]]) : run.pts;
        for (const x of both2) inland[x - 1].push(line);
        if (run.kind !== 'open' && run.kind !== 'shared') continue;
        front[Math.min(...both2) - 1].push(line);
        if (both2.length > 1) for (const [x, y] of [both2, both2.slice().reverse()]) shared[x - 1].push({ id: list[y - 1].id, pts: line });
      }

      return areas.map((A) => {
        const as = { rings: [A.a.ring], poly: A.a.ring, bb: A.a.bb, inland: [], front: [], next: [], shared: [] };
        const all = rings[A.x].filter((r) => Math.abs(L.area(r)) > step * step * 0.5).sort((p, q) => Math.abs(L.area(q)) - Math.abs(L.area(p)));
        return all.length ? { rings: all, poly: all[0], bb: L.bbox(all.flat()), inland: inland[A.x], front: front[A.x], next: [...next[A.x]], shared: shared[A.x] } : as;
      });
    }

    return { lineOf, indexOf, linesOf, trace, soften, around, settle, reachOf };
  };
});
