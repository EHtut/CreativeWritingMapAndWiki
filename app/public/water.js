/*
  Writing Planning Tool: ways over the water, and dug ones.

  atlas.js inks the map's sea, lakes and rivers. This is what goes on them:

  - dig() is the line of a waterway, a canal people have dug: it runs straight from bend to bend,
    where a river winds, and is as wide all along (locksOn: the gates that lift boats up it);
  - sail() finds the way over the water from one place to another. It goes round the land, a little
    way off the shore where there's sea room, through a strait where there isn't, and up a river or
    a waterway if that's where it leads. It keeps to a line, if it's given one, as far as it can;
  - lane() is a shipping lane from the line you sketched, with the harbours its ends come into and
    the place along it where a ship is drawn.

  Plain functions, given atlas.js's geometry (L), for the map page, the connector and the tests alike.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Water = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return (L) => {
    /* ---------- Waterways ---------- */

    const WIDE = 1; // how wide a waterway is, in map units (a river at its mouth is up to 1.9)
    const BEND = 3; // and how far before a bend it starts to turn

    // The line of a waterway from the one you drew: straight reaches, no more than eps off it, with
    // round bends between them.
    function dig(line, eps, bend) {
      const pts = L.simplify(line, eps), out = [pts[0]];
      for (let i = 1; i < pts.length - 1; i++) {
        const p = pts[i], a = pts[i - 1], b = pts[i + 1], da = L.dist(a, p), db = L.dist(p, b);
        if (!da || !db) continue;
        const r = Math.min(bend, da * 0.45, db * 0.45), from = [L.lerp(p[0], a[0], r / da), L.lerp(p[1], a[1], r / da)], to = [L.lerp(p[0], b[0], r / db), L.lerp(p[1], b[1], r / db)];
        for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t; out.push([u * u * from[0] + 2 * u * t * p[0] + t * t * to[0], u * u * from[1] + 2 * u * t * p[1] + t * t * to[1]]); }
      }
      out.push(pts[pts.length - 1]);
      return out;
    }

    // Where the locks are on a stretch of waterway: [{ at, way }], way pointing along it. One's a
    // little way in from each end, and there are more between them the longer it is; none is where
    // shut(p) says it can't be (in the middle of a town, or under a bridge).
    function locksOn(pts, shut) {
      const cum = L.cum(pts), long = cum[cum.length - 1], out = [];
      if (long < 14) return out;
      const n = Math.max(2, Math.round(long / 26) + 1), gap = (long - 11) / (n - 1);
      for (let i = 0; i < n; i++) {
        for (const off of [0, 1.6, -1.6, 3.2, -3.2]) {
          const u = 5.5 + gap * i + off, k = Math.max(1, L.idxAt(cum, u)), p = L.along(pts, u / long), a = pts[k - 1], b = pts[k], d = L.dist(a, b) || 1;
          if (u < 3 || u > long - 3 || shut(p)) continue;
          out.push({ at: p, way: [(b[0] - a[0]) / d, (b[1] - a[1]) / d] });
          break;
        }
      }
      return out;
    }

    /* ---------- The way over the water ---------- */

    const OFFING = 9;    // ships keep this far off a shore where there's room (map units)
    const CELLS = 26000; // how many points the water is looked over at, at most
    const DRY = 26;      // how much worse land is than open sea to go over

    // The way over the water from a to b: [a, ..., b]. sea: { shore(p) (how far a point is from
    // the shore, below 0 in the water), rivers ([{ pts, bb }], those that can be sailed) }. along
    // is a line to keep to, if there is one, and lanes are lines (lists of points) that are quicker
    // to go by. What there's no way round is gone over by land, as little of it as can be.
    function sail(sea, a, b, along, lanes) {
      const box = L.bbox((along || []).concat([a, b])), far = Math.max(box[2] - box[0], box[3] - box[1]), pad = 34 + far * (along ? 0.3 : 0.5);
      const w = box[2] - box[0] + pad * 2, h = box[3] - box[1] + pad * 2, st = Math.max(1.6, Math.sqrt(w * h / CELLS)), nx = Math.ceil(w / st) + 1, ny = Math.ceil(h / st) + 1, x0 = box[0] - pad, y0 = box[1] - pad, n = nx * ny;
      const at = (k) => [x0 + (k % nx) * st, y0 + Math.floor(k / nx) * st];
      const cell = (p) => L.clamp(Math.round((p[1] - y0) / st), 0, ny - 1) * nx + L.clamp(Math.round((p[0] - x0) / st), 0, nx - 1);
      // Marks the points of the grid that lines go through.
      const mark = (lines) => {
        const on = new Uint8Array(n);
        for (const pts of lines) for (let i = 1; i < pts.length; i++) {
          const m = Math.max(1, Math.ceil(L.dist(pts[i - 1], pts[i]) / st * 2));
          for (let k = 0; k <= m; k++) { const p = [L.lerp(pts[i - 1][0], pts[i][0], k / m), L.lerp(pts[i - 1][1], pts[i][1], k / m)]; if (p[0] >= x0 && p[1] >= y0 && p[0] <= x0 + w && p[1] <= y0 + h) on[cell(p)] = 1; }
        }
        return on;
      };
      const river = mark(sea.rivers.filter((r) => r.bb[0] < x0 + w && r.bb[2] > x0 && r.bb[1] < y0 + h && r.bb[3] > y0).map((r) => r.pts)), lane = lanes && lanes.length ? mark(lanes) : null;
      const off = along ? L.distance(mark([along]), nx, ny) : null;
      // What each point costs to go over, for every unit of the way.
      const cost = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        const p = at(k);
        let s = sea.shore(p);
        if (s >= 0 && s < st) for (const [dx, dy] of [[-0.33, 0], [0.33, 0], [0, -0.33], [0, 0.33]]) s = Math.min(s, sea.shore([p[0] + dx * st, p[1] + dy * st])); // (a strait can run between the points)
        cost[k] = (s < 0 ? 1 + 2.2 * (1 - L.smooth(0, OFFING, -s)) : river[k] ? 1.5 : DRY) * (lane && lane[k] ? 0.45 : 1) + (off && !off[k] ? 0 : off ? 0.1 * L.clamp(off[k] * st - 1.5, 0, 50) : 0);
      }
      const from = cell(a), to = cell(b), dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
      const [tx, ty] = [to % nx, Math.floor(to / nx)], left = (k) => Math.hypot(k % nx - tx, Math.floor(k / nx) - ty) * (lane ? 0.45 : 1);
      const heap = L.heap();
      const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]].map(([x, y]) => [x, y, Math.hypot(x, y)]);
      dist[from] = 0;
      heap.put(left(from), from);
      while (heap.size()) {
        const k = heap.take()[1];
        if (done[k]) continue;
        done[k] = 1;
        if (k === to) break;
        const x = k % nx, y = Math.floor(k / nx);
        for (const [dx, dy, d] of STEPS) {
          const u = x + dx, v = y + dy;
          if (u < 0 || v < 0 || u >= nx || v >= ny) continue;
          const m = v * nx + u, mid = d > 1.5 ? Math.max(cost[(y + (dy >> 1)) * nx + x + (dx >> 1)], cost[(y + ((dy + 1) >> 1)) * nx + x + ((dx + 1) >> 1)]) : 0; // (nothing's jumped over)
          const g = dist[k] + d * Math.max((cost[k] + cost[m]) / 2, mid * 0.9);
          if (g < dist[m]) { dist[m] = g; prev[m] = k; heap.put(g + left(m), m); }
        }
      }
      const out = [];
      for (let k = to; k >= 0; k = prev[k]) out.push(at(k));
      out.reverse();
      out[0] = a.slice();
      if (out.length > 1) out[out.length - 1] = b.slice(); else out.push(b.slice());
      return smoothed(sea, out, st);
    }

    // Such a way, off its grid: where it goes up a river it's the river's own line, and over the
    // sea it's as smooth as the shores let it be.
    function smoothed(sea, line, st) {
      const wet = (p) => sea.shore(p) < 0, riverAt = (p) => {
        let best = null;
        for (const r of sea.rivers) { if (!L.inBB(p, r.bb, st * 1.6)) continue; const q = L.nearest(p, r.pts); if (q.d < st * 1.6 && (!best || q.d < best.q.d)) best = { r, q }; }
        return best;
      };
      const on = line.map((p, i) => (i && i < line.length - 1 && wet(p) ? null : riverAt(p)));
      let out = [], still = []; // (still: the points that stay where they are)
      for (let i = 0; i < line.length; i++) {
        const r = on[i];
        let j = i;
        if (r) while (j + 1 < line.length && on[j + 1] && on[j + 1].r === r.r) j++;
        if (r && j > i) {
          const [p, q] = [on[i].q, on[j].q], back = p.i > q.i, [lo, hi] = back ? [q, p] : [p, q], own = [lo.p].concat(r.r.pts.slice(lo.i + 1, hi.i + 1), [hi.p]);
          if (back) own.reverse();
          for (const u of own) { out.push(u.slice()); still.push(true); }
          i = j;
        } else { out.push(line[i]); still.push(i === 0 || i === line.length - 1 || !wet(line[i])); }
      }
      // Each point of it at sea goes half way to the line between those beside it, again and again,
      // for as long as that keeps it well off the shore, or most of the way it was from it.
      const parts = [];
      for (let i = 0; i < out.length;) {
        let j = i;
        while (j + 1 < out.length && still[j + 1] === still[i]) j++;
        parts.push({ still: still[i], pts: out.slice(i, j + 1) });
        i = j + 1;
      }
      return parts.flatMap((part, i) => {
        if (part.still) return part.pts;
        const before = i ? parts[i - 1].pts[parts[i - 1].pts.length - 1] : null, after = i < parts.length - 1 ? parts[i + 1].pts[0] : null;
        let pts = L.resample((before ? [before] : []).concat(part.pts, after ? [after] : []), Math.max(1.2, st * 0.8), false);
        const room = pts.map((p) => { const d = -sea.shore(p); return Math.min(OFFING * 0.6, d * 0.62); });
        for (let t = 0; t < 90; t++) {
          const now = pts;
          pts = now.map((p, k) => {
            if (!k || k === now.length - 1) return p;
            const a = now[Math.max(0, k - 2)], b = now[Math.min(now.length - 1, k + 2)], q = [p[0] * 0.5 + (a[0] + b[0]) * 0.25, p[1] * 0.5 + (a[1] + b[1]) * 0.25];
            return -sea.shore(q) >= room[k] - 0.05 ? q : p;
          });
        }
        return pts.slice(before ? 1 : 0, after ? -1 : undefined);
      });
    }

    // The stretches of a way that are on the water, or on a river: [[points], ...].
    function afloat(sea, line) {
      const out = [], on = (p) => sea.shore(p) < 0.4 || sea.rivers.some((r) => L.inBB(p, r.bb, 1.2) && L.nearest(p, r.pts).d < 1.2);
      let run = null;
      for (const p of L.resample(line, 0.8, false)) {
        if (!on(p)) { run = null; continue; }
        if (run) run.push(p); else out.push((run = [p]));
      }
      const long = out.map((r) => L.cum(r).pop()), most = Math.max(...long, 0);
      return out.filter((r, i) => r.length > 2 && (long[i] === most || long[i] > 4)); // (no scraps)
    }

    /* ---------- Shipping lanes ---------- */

    // A shipping lane from the line you sketched: { pts, parts (what of it is drawn: its stretches on
    // the water), ports (the towns its ends come into), ship ({ at, way: 1 to sail to the right
    // and -1 to the left }, or null where there's no sea room for one) }. towns: [{ id, c, r, bb, off(p) }],
    // off(p) how far a point is from the town, 0 in it.
    function lane(sketch, sea, towns) {
      const along = L.resample(L.catmull(sketch, false, 3), 2, false), ports = [];
      // An end in a town by the water, or just off one, goes into its harbour.
      const end = (p) => {
        let best = null;
        for (const tw of towns) { const d = L.inBB(p, tw.bb, 9) ? tw.off(p) : 9; if (d < 9 && (!best || d < best.d)) { const at = quay(sea, tw); if (at) best = { d, at, tw }; } }
        if (best) ports.push(best.tw.id);
        return best ? best.at : p;
      };
      const a = end(along[0]), b = end(along[along.length - 1]), wet = along.some((p) => sea.shore(p) < 0) || sea.rivers.length > 0;
      const pts = wet ? sail(sea, a, b, along) : along, parts = wet ? afloat(sea, pts) : [along];
      return { pts, parts: parts.length ? parts : [along], ports, ship: shipOn(sea, parts) };
    }

    // Where ships lie at a town: a little way out from the shore nearest its middle, or on its river. null
    // when it's by no water.
    function quay(sea, tw) {
      const reach = tw.r + 9, s = sea.nearShore ? sea.nearShore(tw.c, reach) : null;
      let best = null;
      if (s) for (const far of [2.2, 1.4, 3.2]) { const d = s.d || 1, q = [s.p[0] + (s.p[0] - tw.c[0]) / d * far, s.p[1] + (s.p[1] - tw.c[1]) / d * far]; if (sea.shore(q) < 0) { best = { d: s.d, at: q }; break; } }
      for (const r of sea.rivers) { if (!L.inBB(tw.c, r.bb, reach)) continue; const q = L.nearest(tw.c, r.pts); if (q.d < tw.r + 2 && (!best || q.d < best.d * 0.7)) best = { d: q.d, at: q.p }; }
      return best && best.at;
    }

    // The place along a lane for a ship to be drawn: where there's most sea round it, near its middle.
    function shipOn(sea, parts) {
      const long = parts.reduce((s, p) => s + L.cum(p).pop(), 0);
      let best = null, gone = 0;
      for (const pts of parts) {
        const all = L.cum(pts).pop();
        for (let f = 0.1; f < 0.95; f += 0.05) {
          const p = L.along(pts, f), room = Math.min(24, -sea.shore(p)), q = L.along(pts, Math.min(1, f + 0.05)), o = L.along(pts, f - 0.05), mid = Math.abs((gone + f * all) / long - 0.5);
          if (room < 5) continue;
          const good = room - mid * 22;
          if (!best || good > best.good) best = { good, at: p, way: q[0] >= o[0] ? 1 : -1 };
        }
        gone += all;
      }
      return best && long > 40 ? { at: best.at, way: best.way } : null;
    }

    // The ship: a small one under sail, in a box 24 wide with her waterline at 12, 19; sailing right.
    const SHIP = [['M', 3, 13], ['L', 5, 18], ['C', 8, 19.6, 16, 19.6, 18.6, 18], ['L', 21.6, 12.4], ['L', 17, 14], ['L', 6.4, 14], ['Z'], ['M', 12.6, 3.4], ['C', 17.6, 4.6, 18.4, 8.4, 17.4, 12], ['L', 12.6, 12], ['Z'],
      ['M', 11.2, 5], ['C', 8.2, 6.2, 6.8, 9, 6.9, 12], ['L', 11.2, 12], ['Z'], ['M', 11.9, 14], ['L', 11.9, 2.4], ['L', 8.4, 3.3], ['L', 11.9, 4.2]];
    // She's drawn at a point, s units of the map to each of those of her box, sailing right (way 1) or left (-1).
    function shipAt([x, y], way, s) {
      let d = '';
      for (const c of SHIP) {
        d += c[0];
        for (let i = 1; i < c.length; i += 2) d += (i > 1 ? ' ' : '') + (x + (c[i] - 12) * s * way).toFixed(3) + ' ' + (y + (c[i + 1] - 19) * s).toFixed(3);
      }
      return d;
    }

    return { WIDE, BEND, dig, locksOn, sail, afloat, lane, quay, shipAt };
  };
});
