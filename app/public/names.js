/*
  Writing Planning Tool: where the names on the map go.

  Plain functions that neither save nor draw anything, for the map page and the worlds in space
  (window.Names), and for Claude's picture of the map (picture.js) and the tests in app/tests
  (through require()).

  Each name comes with the places it could go (spots): a town's name beside its dot, on any side
  of it; a region's or a forest's along any level stretch across it; a mountain range's or a
  lake's next to it. A long name can also go in two lines. lay() picks a spot for each, so that
  no two names overlap and none covers a town's dot or a pin, keeping off the coast, the rivers,
  the mountains and other towns' dots where it can. A name that fits nowhere at this zoom waits
  until you zoom in, the least important first.

  A spot is { key, at, dx, dy, w, h, line, cost }: a name w by h pixels (line: the height of a
  line of it, h when not given), whose middle is dx, dy pixels from the map point at. key tells a
  name's spots apart, and cost is how much worse a spot is than the best one (0). k is always how
  many pixels a map unit is.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./atlas.js'));
  else root.Names = factory(root.Atlas);
})(typeof self !== 'undefined' ? self : this, function (A) {
  const L = A.lib;

  /* ---------- The places a name can go ---------- */

  // A name in one line and, when it's long, in two, broken where the halves are most alike:
  // [{ text, w, lines }]. width(text) gives the width of a line.
  function forms(text, width) {
    const out = [{ text, w: width(text), lines: 1 }], words = text.split(' ');
    if (text.length < 12 || words.length < 2) return out;
    let best = null;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' '), b = words.slice(i).join(' '), w = Math.max(width(a), width(b));
      if (!best || w < best.w) best = { text: a + '\n' + b, w, lines: 2 };
    }
    if (best.w < out[0].w * 0.8) out.push(best);
    return out;
  }

  // Round a dot (a town, or a pin) that's r pixels from its middle to its edge: to the right if
  // it can, then the corners, above and below, and the left.
  function beside(at, w, h, r) {
    const x = r + 5 + w / 2, x2 = r * 0.6 + 4 + w / 2, y = r + 2 + h / 2, y2 = r * 0.5 + h * 0.45;
    return [['r', x, 0, 0], ['tr', x2, -y2, 0.6], ['br', x2, y2, 0.8], ['b', 0, y, 1.6], ['t', 0, -y, 1.6], ['l', -x, 0, 2], ['tl', -x2, -y2, 2.4], ['bl', -x2, y2, 2.6]]
      .map(([key, dx, dy, cost]) => ({ key, at, dx, dy, w, h, cost }));
  }

  // What inArea() needs to know of an area ({ poly, rings }): { bb, c (its middle), rows }, rows
  // the level stretches across it where a name could sit, the widest two at each of several
  // heights: [{ y, x0, x1 }], in map units.
  function stretches(g) {
    const rings = g.rings || [g.poly], bb = L.bbox(g.poly), rows = [];
    for (const f of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.17, 0.83]) {
      const y = bb[1] + (bb[3] - bb[1]) * f, xs = [], runs = [];
      for (const r of rings) {
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const p = r[i], q = r[j];
          if ((p[1] <= y) !== (q[1] <= y)) xs.push(p[0] + (y - p[1]) / (q[1] - p[1]) * (q[0] - p[0]));
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) runs.push({ y, x0: xs[i], x1: xs[i + 1] });
      rows.push(...runs.sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0)).slice(0, 2));
    }
    return { bb, c: L.centroid(A.evenRing(g.poly)), rows };
  }

  // In an area (st, from stretches()): near its middle, where it's wide enough to hold the
  // name. The name of a small one can also go just outside it (outside).
  function inArea(st, k, w, h, outside) {
    const [x0, y0, x1, y1] = st.bb, hw = (x1 - x0) / 2 || 1, hh = (y1 - y0) / 2 || 1, out = [];
    st.rows.forEach((r, i) => {
      const room = (r.x1 - r.x0) * k - w - 10, mid = (r.x0 + r.x1) / 2;
      // Sticking out a little is no matter; by more than half, it's no longer this area's name.
      const o = Math.max(0, -room / w), over = o > 0.6 ? 60 : 4 * o + 16 * o * o;
      for (const [key, u] of room > 40 ? [['', 0], ['w', -0.32], ['e', 0.32]] : [['', 0]]) {
        const x = mid + u * room / k;
        out.push({ key: i + key, at: [x, r.y], dx: 0, dy: 0, w, h, cost: over + 3 * Math.hypot((x - st.c[0]) / hw, (r.y - st.c[1]) / hh) });
      }
    });
    if (outside) {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      out.push({ key: 't', at: [cx, y0], dx: 0, dy: -h / 2 - 3, w, h, cost: 5 }, { key: 'b', at: [cx, y1], dx: 0, dy: h / 2 + 5, w, h, cost: 5.5 },
        { key: 'r', at: [x1, cy], dx: w / 2 + 6, dy: 0, w, h, cost: 6.5 }, { key: 'l', at: [x0, cy], dx: -w / 2 - 6, dy: 0, w, h, cost: 7 });
    }
    return out;
  }

  // Beside a mountain range ({ line, H }), below it if it can. up is how tall its peaks are
  // drawn, in pixels.
  function byRange(g, k, w, h, up) {
    const n = g.line.length, out = [], foot = g.H * 0.25 * k;
    for (const [f, cost] of [[0.5, 0], [0.35, 0.6], [0.65, 0.6], [0.2, 1.4], [0.8, 1.4]]) {
      const at = g.line[Math.min(n - 1, Math.floor(n * f))];
      out.push({ key: 'b' + f, at, dx: 0, dy: foot + h / 2 + 3, w, h, cost }, { key: 't' + f, at, dx: 0, dy: -foot - up - h / 2 - 1, w, h, cost: cost + 1 },
        { key: 'r' + f, at, dx: up * 0.8 + w / 2 + 5, dy: -up / 2, w, h, cost: cost + 1.8 }, { key: 'l' + f, at, dx: -up * 0.8 - w / 2 - 5, dy: -up / 2, w, h, cost: cost + 2 });
    }
    return out;
  }

  // On a lake ({ bb, c }) that's big enough, or beside it: below it if it can.
  function byLake(g, k, w, h) {
    const bb = g.bb, x = (bb[0] + bb[2]) / 2, y = (bb[1] + bb[3]) / 2, out = [];
    if ((bb[2] - bb[0]) * k * 0.75 > w && (bb[3] - bb[1]) * k > h * 1.8) out.push({ key: 'in', at: g.c, dx: 0, dy: 0, w, h, cost: -1 });
    out.push({ key: 'b', at: [x, bb[3]], dx: 0, dy: h / 2 + 3, w, h, cost: 0 }, { key: 't', at: [x, bb[1]], dx: 0, dy: -h / 2 - 3, w, h, cost: 1 },
      { key: 'r', at: [bb[2], y], dx: w / 2 + 6, dy: 0, w, h, cost: 1.4 }, { key: 'l', at: [bb[0], y], dx: -w / 2 - 6, dy: 0, w, h, cost: 1.8 });
    return out;
  }

  // Along a line, turned with it: just over it or under it, near its middle if it can, where it runs
  // straight enough for the name. (Each of these has a rot, in degrees; its w and h are those of the box
  // it fills, turned.) keep is how far off the line it stays, in pixels.
  function along(pts, k, w, h, keep) {
    const cum = L.cum(pts), all = cum[cum.length - 1] || 1, half = w / 2 / k, out = [];
    for (const [f, far] of [[0.5, 0], [0.4, 0.5], [0.6, 0.5], [0.3, 1.2], [0.7, 1.2], [0.2, 2.2], [0.8, 2.2], [0.1, 3.4], [0.9, 3.4]]) {
      const u = f * all, lo = Math.max(0, u - half), hi = Math.min(all, u + half), a = L.along(pts, lo / all), b = L.along(pts, hi / all), d = L.dist(a, b);
      if (d * k < w * 0.35) continue; // (it turns back on itself there, or there's hardly any of it)
      let [x, y] = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
      if (x < 0) { x = -x; y = -y; }
      // How far the line goes over and under the straight way there, in pixels.
      let up = 0, down = 0;
      for (let i = Math.max(0, L.idxAt(cum, lo) - 1); i < pts.length && cum[i] <= hi; i++) { if (cum[i] < lo) continue; const off = (-(pts[i][0] - a[0]) * y + (pts[i][1] - a[1]) * x) * k; up = Math.max(up, -off); down = Math.max(down, off); }
      const at = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], c = Math.abs(x), s = Math.abs(y), short = Math.max(0, w - (hi - lo) * k) / w;
      for (const [side, bend, more] of [[-1, up, 0], [1, down, 0.4]]) {
        const off = side * (bend + h / 2 + (keep || 3));
        out.push({ key: 'a' + f + (side < 0 ? 't' : 'b'), at, dx: -y * off, dy: x * off, w: w * c + h * s, h: w * s + h * c, cost: far + more + 1.5 * bend / h + 14 * short + 2.5 * s, rot: Math.atan2(y, x) * 180 / Math.PI });
      }
    }
    return out;
  }

  /* ---------- What a name would cover ---------- */

  // How much of the map's ink lies in any box: under(x0, y0, x1, y1), in map units, answers the
  // length of coast, river, road and border in it (a road, a border or a shipping lane counting for half). The
  // lengths are summed on a grid beforehand, so asking is quick.
  function inkOf(W) {
    const lines = [];
    for (const c of W.coasts.list.concat(W.lakes.map((g) => ({ pts: g.poly, closed: true })))) lines.push([c.closed ? c.pts.concat([c.pts[0]]) : c.pts, 1]);
    for (const g of W.rivers) lines.push([g.pts, 1]);
    for (const g of W.roads.concat(W.tunnels, W.borders)) lines.push([g.pts, 0.5]);
    for (const g of W.lanes) for (const pts of g.parts) lines.push([pts, 0.5]);
    if (!lines.length) return () => 0;
    const CELL = 2, bb = L.bbox(lines.flatMap(([pts]) => { const b = L.bbox(pts); return [[b[0], b[1]], [b[2], b[3]]]; }));
    const nx = Math.ceil((bb[2] - bb[0]) / CELL) + 1, ny = Math.ceil((bb[3] - bb[1]) / CELL) + 1, w = nx + 1;
    const sum = new Float64Array(w * (ny + 1));
    for (const [pts, weight] of lines) {
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], q = pts[i], len = L.dist(p, q), m = Math.max(1, Math.ceil(len / CELL));
        for (let t = 0; t < m; t++) {
          const u = (t + 0.5) / m, cx = Math.floor((p[0] + (q[0] - p[0]) * u - bb[0]) / CELL), cy = Math.floor((p[1] + (q[1] - p[1]) * u - bb[1]) / CELL);
          sum[(cy + 1) * w + cx + 1] += len / m * weight;
        }
      }
    }
    for (let j = 1; j <= ny; j++) for (let i = 1; i <= nx; i++) sum[j * w + i] += sum[j * w + i - 1] + sum[(j - 1) * w + i] - sum[(j - 1) * w + i - 1];
    const at = (v, lo, n, up) => L.clamp((up ? Math.ceil : Math.floor)((v - lo) / CELL), 0, n);
    return (x0, y0, x1, y1) => {
      const a = at(x0, bb[0], nx), b = at(y0, bb[1], ny), c = at(x1, bb[0], nx, true), d = at(y1, bb[1], ny, true);
      return sum[d * w + c] - sum[b * w + c] - sum[d * w + a] + sum[b * w + a];
    };
  }

  /* ---------- Laying them out ---------- */

  const GAP = [5, 1];   // the least room between two names, across and down (pixels)
  const ROOM = [14, 8]; // the room they'd rather have
  const CROWD = 1.5;    // what it costs a name to be nearer another than that
  const CLASH = 60;     // to cover it (up to 40 more, the more it covers)
  const BLOCKED = 120;  // or a dot or a pin (worse than any name, as a name can still move out of the way)
  const GRAZE = [3, 4]; // but to touch one's edge, by up to this many pixels, costs only this
  const BESIDE = [12, 8]; // a name this near another town's dot could be taken for that town's,
  const MISTAKEN = 3;     // which costs this
  const CROSS = 2;      // to have a coast or a river run through it (more, the more of it does)
  const PEAKS = 16;     // to be wholly on mountains
  const HALL = 6;       // to cover all of a great building
  const STAY = 2.5;     // how much better another spot must be for a name to move as you zoom
  const TOO_MUCH = 40;  // a name whose best spot costs more than this waits

  const sizeOf = (b) => (b[2] - b[0]) * (b[3] - b[1]);
  const meet = (p, q, gx, gy) => p[0] < q[2] + gx && q[0] < p[2] + gx && p[1] < q[3] + gy && q[1] < p[3] + gy;
  const across = (p, q) => Math.min(p[2], q[2]) - Math.max(p[0], q[0]), down = (p, q) => Math.min(p[3], q[3]) - Math.max(p[1], q[1]);
  const common = (p, q) => Math.max(0, across(p, q)) * Math.max(0, down(p, q));

  // Finds each name its place. names: [{ id, of (what it's the name of; its id, when not given),
  // rank (the more important, the higher), spots }]. o: { k, blocks (what names keep off, but for
  // the names of the thing itself: [{ box: [x0, y0, x1, y1], of }], in pixels from the map's own
  // origin), peaks (boxes of mountains, the same, which names keep off if they can), halls (the same
  // of a street map's great buildings), under (from inkOf), was (what this answered before), stay
  // (how much better another spot must be for a name to move from where it was, if not STAY), must
  // (the id of a name that has to be there) }.
  // Answers a Map from id to { spot, box }, without the names that wait.
  function lay(names, o) {
    const out = arrange(names, o);
    if (!o.must || out.has(o.must) || !names.some((n) => n.id === o.must && n.spots.length)) return out;
    // The one that has to be there didn't fit: the others make way for it.
    return arrange(names.map((n) => (n.id === o.must ? Object.assign({}, n, { rank: Infinity }) : n)), o);
  }

  function arrange(names, o) {
    const k = o.k, blocks = o.blocks || [], peaks = o.peaks || [], halls = o.halls || [];
    const list = names.filter((n) => n.spots.length).sort((a, b) => (b.rank > a.rank) - (b.rank < a.rank) || (a.id < b.id ? -1 : 1)).map((n) => {
      const before = o.was && o.was.get(n.id);
      let reach = null;
      const spots = n.spots.map((s) => {
        const x = s.at[0] * k + s.dx, y = s.at[1] * k + s.dy, box = [x - s.w / 2, y - s.h / 2, x + s.w / 2, y + s.h / 2];
        reach = reach ? [Math.min(reach[0], box[0]), Math.min(reach[1], box[1]), Math.max(reach[2], box[2]), Math.max(reach[3], box[3])] : box.slice();
        return { s, box, cost: s.cost - (before && before.spot.key === s.key ? o.stay || STAY : 0) };
      });
      const off = blocks.filter((b) => b.of !== (n.of || n.id) && meet(b.box, reach, BESIDE[0], BESIDE[1])), over = peaks.filter((b) => meet(b.box, reach, 0, 0)), hide = halls.filter((b) => meet(b.box, reach, 0, 0));
      for (const sp of spots) {
        const b = sp.box;
        if (o.under) sp.cost += Math.min(10, CROSS * o.under(b[0] / k, b[1] / k, b[2] / k, b[3] / k) * k / (sp.s.line || sp.s.h));
        for (const q of off) {
          const d = Math.min(across(q.box, b), down(q.box, b));
          if (d > 0) sp.cost += d > GRAZE[0] ? BLOCKED : GRAZE[1];
          else if (q.of && meet(q.box, b, BESIDE[0], BESIDE[1])) sp.cost += MISTAKEN;
        }
        for (const q of over) sp.cost += PEAKS * common(q.box, b) / sizeOf(b);
        for (const q of hide) sp.cost += HALL * common(q.box, b) / sizeOf(q.box);
      }
      return { n, spots, reach, at: null, near: [] };
    });
    // Only names whose spots come near each other matter to each other.
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) if (meet(list[i].reach, list[j].reach, ROOM[0], ROOM[1])) { list[i].near.push(list[j]); list[j].near.push(list[i]); }
    }
    const best = (x) => {
      let top = null, least = Infinity;
      for (const sp of x.spots) {
        let c = sp.cost;
        for (const y of x.near) {
          if (c >= least) break;
          if (!y.at || !meet(sp.box, y.at.box, ROOM[0], ROOM[1])) continue;
          c += meet(sp.box, y.at.box, GAP[0], GAP[1]) ? CLASH + 40 * common(sp.box, y.at.box) / Math.min(sizeOf(sp.box), sizeOf(y.at.box)) : CROWD;
        }
        if (c < least) { least = c; top = sp; }
      }
      return top;
    };
    // Each takes its best spot, the most important first; then they move out of each other's
    // way for as long as that helps.
    for (const x of list) x.at = best(x);
    for (let t = 0; t < 8; t++) {
      let moved = false;
      for (const x of list) { const sp = best(x); if (sp !== x.at) { x.at = sp; moved = true; } }
      if (!moved) break;
    }
    // Where two still overlap, the more important one stays, and the other takes what's free.
    const out = new Map(), shown = new Set();
    for (const x of list) {
      const free = (sp) => !x.near.some((y) => shown.has(y) && meet(sp.box, y.at.box, GAP[0], GAP[1]));
      let sp = free(x.at) ? x.at : null;
      if (!sp) for (const c of x.spots) if ((!sp || c.cost < sp.cost) && free(c)) sp = c;
      if (!sp || (sp.cost > TOO_MUCH && x.n.rank !== Infinity)) continue;
      x.at = sp;
      shown.add(x);
      out.set(x.n.id, { spot: sp.s, box: sp.box });
    }
    return out;
  }

  return { forms, beside, stretches, inArea, byRange, byLake, along, inkOf, lay };
});
