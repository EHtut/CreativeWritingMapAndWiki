/*
  Writing Planning Tool: how a town's streets go with each other, and with the water.

  atlas.js lays out a town's streets, from its middle, its blocks and its wards. This is what makes
  them go together as a real town's do:

  - parts() cuts a line where it can't go: a wall at its gates, a street at the water;
  - alongside() is the line that runs along beside another: the street along a river or a shore;
  - apart() leaves out the stretches of a street that run right beside another one;
  - widest() is the longest way round a town with no gate in it;
  - over() finds where a street goes over water, and parapets() are the sides of its bridge there;
  - harbour() is where ships lie: a few piers together, at a good place on the shore.

  Plain functions, given atlas.js's geometry (L), for the map page and the tests alike.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Streets = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return (L) => {
    /* ---------- Pieces of a line ---------- */

    // The parts of a line where shut(p) is false all along, with a point every quarter of a unit (or
    // every step).
    function parts(line, closed, shut, step) {
      const pts = L.resample(line, step || 0.25, closed), flags = pts.map(shut), out = [];
      let cur = [];
      for (let i = 0; i < pts.length; i++) { if (flags[i]) { if (cur.length > 1) out.push(cur); cur = []; } else cur.push(pts[i]); }
      if (cur.length > 1) out.push(cur);
      if (closed && out.length && !flags[0] && !flags[flags.length - 1]) {
        if (out.length === 1) out[0].push(pts[0]);
        else { const first = out.shift(); out[out.length - 1] = out[out.length - 1].concat(first); }
      }
      return out;
    }

    // A line's way at one of its points: [x, y], one unit long.
    function wayAt(pts, i, by) {
      const a = pts[Math.max(0, i - by)], b = pts[Math.min(pts.length - 1, i + by)], l = L.dist(a, b) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    }

    // The line that runs along beside another, on one side of it (1 or -1) and far(i) from its
    // point i. Where a bend leaves no room for it (room(p) says whether there is), it cuts the
    // corner; and it runs straight from corner to corner, never more than eps off.
    function alongside(pts, side, far, room, eps) {
      const out = [];
      for (let i = 0; i < pts.length; i++) {
        const [x, y] = wayAt(pts, i, 1), d = far(i) * side, p = [pts[i][0] + y * d, pts[i][1] - x * d];
        if (room(p)) out.push(p);
      }
      return out.length > 1 ? L.straight(out, eps, 0.3, false) : [];
    }

    // The parts of a line that don't run along right beside others (each(box, fn(a, b)) goes through
    // the pieces of those that could be in a box): nearer than reach, and much the same way, for
    // more than least.
    function apart(line, each, reach, least) {
      const n = line.length, by = line.map((p, i) => {
        const [x, y] = wayAt(line, i, 2);
        let on = false;
        each([p[0] - reach, p[1] - reach, p[0] + reach, p[1] + reach], (a, b) => {
          if (on || L.segDist(p, a, b) >= reach) return;
          const l = L.dist(a, b);
          on = l > 0 && Math.abs((b[0] - a[0]) * x + (b[1] - a[1]) * y) > l * 0.88;
        });
        return on;
      });
      if (!by.includes(true)) return [line];
      const out = [], cum = L.cum(line);
      let cur = [];
      for (let i = 0; i < n;) {
        let j = i;
        while (j + 1 < n && by[j + 1] === by[i]) j++;
        if (by[i] && cum[j] - cum[i] > least) { if (cur.length > 1) out.push(cur); cur = []; } else for (let k = i; k <= j; k++) cur.push(line[k]);
        i = j + 1;
      }
      if (cur.length > 1) out.push(cur);
      return out;
    }

    /* ---------- Gates ---------- */

    // The widest gap between some directions (angles): { wide (how wide it is), at (its middle) }.
    function widest(ways) {
      const TURN = Math.PI * 2, all = ways.map((a) => ((a % TURN) + TURN) % TURN).sort((a, b) => a - b);
      return all.map((a, i) => { const b = i + 1 < all.length ? all[i + 1] : all[0] + TURN; return { wide: b - a, at: (a + b) / 2 }; }).reduce((p, q) => (q.wide > p.wide ? q : p), { wide: 0, at: 0 });
    }

    /* ---------- Bridges ---------- */

    // Where a line goes over water (wet(p) says where that is), from one bank to the other:
    // [{ i, j (its first and last points over it), long, mid }]. Water it only comes to isn't gone over.
    function over(line, wet) {
      const out = [], cum = L.cum(line), n = line.length;
      for (let i = 0; i < n; i++) {
        if (!wet(line[i])) continue;
        let j = i;
        while (j + 1 < n && wet(line[j + 1])) j++;
        if (i > 0 && j < n - 1) out.push({ i, j, long: cum[j] - cum[i], mid: line[(i + j) >> 1] });
        i = j;
      }
      return out;
    }

    // The two sides of a bridge, for a street that's half as wide as half and goes over water from
    // its point i to its point j. They start a little way back on each bank, where they open out.
    function parapets(line, { i, j }, half) {
      let a = i, b = j;
      for (let far = 0; a > 0 && far < 0.5; a--) far += L.dist(line[a], line[a - 1]);
      for (let far = 0; b < line.length - 1 && far < 0.5; b++) far += L.dist(line[b], line[b + 1]);
      const deck = line.slice(a, b + 1), last = deck.length - 1;
      return [1, -1].map((side) => deck.map((p, k) => {
        const [x, y] = wayAt(deck, k, 2), d = (half + (k === 0 || k === last ? 0.26 : 0.08)) * side;
        return [p[0] + y * d, p[1] - x * d];
      }));
    }

    /* ---------- A harbour ---------- */

    // The piers of a harbour: [[from, to], ...], in groups of up to five that lie side by side out
    // from the shore, the longest in the middle. shores are the stretches of it there are ([{ pts,
    // side }]: side is which side of it the water is on), cost(p) says how good a place each is
    // for one (the less the better), and fits(p, way) whether a pier can start there and go that way;
    // open(p) says whether a pier can be at p, many how many groups there are, big how big the
    // town's streets and houses are, and rnd its dice.
    function harbour(shores, { cost, fits, open, many, big, rnd }) {
      const gap = 2.1 * big, out = [], used = [];
      const clear = (p, [x, y], long) => {
        for (let u = 0.5; u < long + 0.8; u += 0.5) if (!open([p[0] + x * u, p[1] + y * u])) return false;
        return [1, -1].every((s) => open([p[0] + x * long - y * s * 0.8, p[1] + y * long + x * s * 0.8]));
      };
      const groups = shores.flatMap(({ pts, side }) => {
        const cum = L.cum(pts), all = cum[cum.length - 1], list = [];
        for (let u = 1; u < all; u += Math.max(1, all / 60)) {
          const i = L.idxAt(cum, u), [x, y] = wayAt(pts, i, 8), piers = [];
          for (let k = -2; k <= 2; k++) {
            const v = u + k * gap, j = L.idxAt(cum, v), p = pts[j];
            if (v < 0 || v > all) continue;
            const [c, d] = wayAt(pts, j, 3), wx = (y * 0.7 + d * 0.3) * side, wy = -(x * 0.7 + c * 0.3) * side, l = Math.hypot(wx, wy) || 1, way = [wx / l, wy / l], want = [2.9, 2.4, 1.7][Math.abs(k)] * big;
            if (!fits(p, way)) continue;
            const long = [1, 0.8, 0.62].map((f) => f * want).find((m) => clear(p, way, m)), tip = long && [p[0] + way[0] * long, p[1] + way[1] * long];
            if (long && piers.every((o) => L.dist(o.tip, tip) > 1.1 * big)) piers.push({ p, way, tip });
          }
          if (piers.length > 1 || (piers.length && L.dist(piers[0].p, piers[0].tip) > 2 * big)) list.push({ at: pts[i], piers, cost: cost(pts[i]) - piers.length * 8 });
        }
        return list;
      }).sort((p, q) => p.cost - q.cost);
      for (const g of groups) {
        if (used.length === many) break;
        if (used.some((q) => L.dist(q, g.at) < 16 * big) || (used.length && g.piers.length < 3)) continue;
        used.push(g.at);
        for (const { p, way, tip } of g.piers) { const cut = rnd() * 0.25; out.push([[p[0] - way[0] * 0.5, p[1] - way[1] * 0.5], [tip[0] - way[0] * cut, tip[1] - way[1] * cut]]); }
      }
      return out;
    }

    return { parts, wayAt, alongside, apart, widest, over, parapets, harbour };
  };
});
