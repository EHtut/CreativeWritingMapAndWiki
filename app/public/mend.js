/*
  Writing Planning Tool: correcting a line.

  A border that came out wrong (or a coast, a river, a wall) is put right by drawing over the part
  of it that's wrong: the stroke starts on the line and ends on it, and that part of the line goes
  the new way. This is the geometry of that. read() makes out which part of a line a stroke is
  for, lay() lays the stroke in its place, along() finds the parts of a line that others run along
  with it, and share() works out how the stroke goes for one of those, so that it can move too.
  untangle() is for a loop as it was first drawn: it takes out the slips of the pencil.

  A stroke is kept as { pts, over, tail }: pts from the place where it leaves the line; over, a
  point on the part of the line it took the place of (which tells which way round a ring that
  was); and tail, 0 for one that comes back to the line, or, for one that took the place of all the
  rest of an open line, 1 (up to its last point) or -1 (up to its first).

  Plain functions, given atlas.js's geometry (L), for the map page and the tests alike.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Mend = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return (L) => {
    const TINY = 1e-6;
    const BENT = 4.5; // an end that's this near the line bends to it; from further off it goes straight across

    /* ---------- Along a line ---------- */

    // A line to measure along: { pts, cum, long, closed } (a closed one comes back to where it began).
    function path(line, closed) {
      const pts = closed ? line.concat([line[0]]) : line, cum = L.cum(pts);
      return { pts, cum, long: cum[cum.length - 1], closed: !!closed };
    }
    // The point so far along it.
    function spot(w, u) {
      const i = L.clamp(L.idxAt(w.cum, u), 1, w.pts.length - 1), a = w.pts[i - 1], b = w.pts[i], t = L.clamp((u - w.cum[i - 1]) / (w.cum[i] - w.cum[i - 1] || 1), 0, 1);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    // The nearest of its points to p, how far that is, and how far along: { p, d, at }.
    function near(w, p) {
      const q = L.nearest(p, w.pts);
      return { p: q.p, d: q.d, at: w.cum[q.i] + L.dist(w.pts[q.i], q.p) };
    }
    // Its stretch from one place to another. On a closed line to can be past the end: round again.
    function stretch(w, from, to) {
      const out = [spot(w, from)], n = w.pts.length - 1;
      for (let turn = 0; turn < (w.closed ? 2 : 1); turn++) for (let i = turn ? 1 : 0; i <= n; i++) { const at = w.cum[i] + turn * w.long; if (at > from + TINY && at < to - TINY) out.push(w.pts[i]); }
      out.push(spot(w, to > w.long + TINY ? to - w.long : to));
      return out;
    }
    const evenly = (pts, n) => { const w = path(pts, false); return Array.from({ length: n + 1 }, (_, i) => spot(w, w.long * i / n)); };
    const middle = (pts) => { const w = path(pts, false); return spot(w, w.long / 2); };
    const lengthOf = (pts) => L.cum(pts).pop();
    // How far apart two lines are on the whole, measured from each of them to the other.
    const apart = (p, q) => { const far = (a, b) => evenly(a, 40).reduce((s, u) => s + L.lineDist(u, b), 0) / 41; return far(p, q) + far(q, p); };
    // Where a stroke crosses a line, in order along the stroke: [{ s (how far along it), at (how far along the line), p }].
    function crossings(w, k) {
      const out = [];
      for (let i = 0; i + 1 < k.pts.length; i++) {
        const a = k.pts[i], b = k.pts[i + 1], x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
        for (let j = 0; j + 1 < w.pts.length; j++) {
          const c = w.pts[j], d = w.pts[j + 1];
          if ((c[0] < x0 && d[0] < x0) || (c[0] > x1 && d[0] > x1) || (c[1] < y0 && d[1] < y0) || (c[1] > y1 && d[1] > y1)) continue;
          const p = L.segX(a, b, c, d);
          if (p) out.push({ s: k.cum[i] + L.dist(a, p), at: w.cum[j] + L.dist(c, p), p });
        }
      }
      return out.sort((p, q) => p.s - q.s).filter((x, i, all) => !i || x.s - all[i - 1].s > TINY);
    }

    /* ---------- What a stroke is for ---------- */

    // Makes out what a stroke does to a line as it's shown (line, closed). pts is the stroke and
    // loop whether its ends meet; px is how big a pixel of the screen was where it was drawn (map
    // units). Gives { stroke, gone }: the stroke as it's kept, and the part of the line it takes the
    // place of, from where it leaves it on. Or { whole }: the line drawn afresh. Or null, when it
    // isn't on that line.
    function read(line, closed, pts, loop, px) {
      if (line.length < 2 || pts.length < 2) return null;
      const w = path(line, closed), k = path(pts, false), reach = L.clamp(k.long * 0.15, 24 * px, 60 * px), trim = Math.min(reach, k.long * 0.2);
      const a0 = near(w, pts[0]), b0 = near(w, pts[pts.length - 1]), X = crossings(w, k), first = X[0], last = X[X.length - 1];
      if (closed && loop) {
        const inside = insideOf(pts, line), big = Math.abs(L.area(pts)), area = Math.abs(L.area(line));
        if (big > area * 0.35 && inside * big > 0.3 * Math.min(big, area)) return { whole: pts };
        // (one that begins and ends at one place on the line, and keeps to one side of it, is a
        // stroke like any other)
        if (Math.max(a0.d, b0.d) > 14 * px || (inside > 0.12 && inside < 0.88)) return readLoop(line, w, pts, inside);
      }
      // It leaves the line, and comes back to it, where it crosses it, or else where it's nearest.
      let a = first && (first.s <= trim || a0.d > reach) ? first : a0.d <= reach ? { s: 0, at: a0.at, d: a0.d } : null;
      let b = last && (k.long - last.s <= trim || b0.d > reach) ? last : b0.d <= reach ? { s: k.long, at: b0.at, d: b0.d } : null;
      if (a && b && b.s - a.s < k.long * 0.6) { // (it only crosses the line, or runs on far past it)
        if (closed) return null;
        if (a0.d <= b0.d) { a = a0.d <= reach ? { s: 0, at: a0.at, d: a0.d } : null; b = null; } else { b = b0.d <= reach ? { s: k.long, at: b0.at, d: b0.d } : null; a = null; }
      }
      if (closed && !(a && b)) return null;
      if (!closed && a && b) {
        // One beside an end of the line, and not on it, is where that end goes now.
        const tip = (e) => Math.min(e.at, w.long - e.at) < e.d && e.d > 3 * px, ta = tip(a), tb = tip(b);
        if (ta && tb) { if (Math.abs(a.at - b.at) > w.long / 2) return { whole: pts }; if (a.d <= b.d) b = null; else a = null; } else if (ta) a = null; else if (tb) b = null;
      }
      if (!a && !b) return null;
      // (one that stops a little short of the line goes on to it)
      let run = joined(stretch(k, a ? a.s : 0, b ? b.s : k.long), a && spot(w, a.at), b && spot(w, b.at));
      if (run.length < 8) run = evenly(run, 8);
      if (!a) { run.reverse(); a = b; b = null; }
      const keep = (gone, tail) => ({ stroke: { pts: run, over: middle(gone), tail }, gone });
      if (!b) {
        const on = stretch(w, a.at, w.long), back = stretch(w, 0, a.at).reverse();
        const tail = w.long - a.at < 3 * px ? 1 : a.at < 3 * px ? -1 : apart(on, run) <= apart(back, run) ? 1 : -1;
        return keep(tail > 0 ? on : back, tail);
      }
      if (!closed) return keep(a.at <= b.at ? stretch(w, a.at, b.at) : stretch(w, b.at, a.at).reverse(), 0);
      const [one, two] = ways(w, a.at, b.at);
      return keep(apart(one, run) <= apart(two, run) ? one : two, 0);
    }
    // The two ways round a closed line from one place on it to another.
    const ways = (w, from, to) => [stretch(w, from, to >= from ? to : to + w.long), stretch(w, to, from > to ? from : from + w.long).reverse()];

    // How much of a loop is inside a ring: 0 to 1.
    function insideOf(loop, ring) {
      const bb = L.bbox(loop), n = 36;
      let all = 0, both = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = [bb[0] + (i + 0.5) / n * (bb[2] - bb[0]), bb[1] + (j + 0.5) / n * (bb[3] - bb[1])]; if (L.inPoly(p, loop)) { all++; if (L.inPoly(p, ring)) both++; } }
      return both / (all || 1);
    }
    // A loop drawn over the edge of an area. (One as big as the area is its outline drawn afresh.)
    // What a smaller one has outside of the area is added to it, but one that's nearly all inside
    // is cut out.
    function readLoop(line, w, pts, inside) {
      const k = path(pts, true), X = crossings(w, k);
      if (X.length < 2) return null;
      const added = inside < 0.65;
      let run = null, a = null, b = null, long = 0;
      X.forEach((x, i) => {
        const y = X[(i + 1) % X.length], to = y.s > x.s ? y.s : y.s + k.long, part = stretch(k, x.s, to);
        if (to - x.s > long && L.inPoly(middle(part), line) !== added) { run = part; a = x; b = y; long = to - x.s; }
      });
      if (!run) return null;
      if (run.length < 8) run = evenly(run, 8);
      const share = (way) => evenly(way, 20).filter((p) => L.inPoly(p, pts)).length, [one, two] = ways(w, a.at, b.at), gone = share(one) >= share(two) ? one : two;
      return { stroke: { pts: run, over: middle(gone), tail: 0 }, gone };
    }

    /* ---------- Laying it ---------- */

    // A line with a stroke (as it's kept) laid over it. ink is the stroke as it's inked, if that's
    // another line from the same place to the same place. Given gone, the way round a ring that runs
    // nearest that goes; otherwise it's the one that over is on.
    function lay(line, closed, stroke, ink, gone) {
      const w = path(line, closed), pts = ink || stroke.pts;
      const a = near(w, pts[0]), b = stroke.tail ? null : near(w, pts[pts.length - 1]), run = joined(pts, a.p, b && b.p);
      let out;
      if (stroke.tail) out = stroke.tail > 0 ? stretch(w, 0, a.at).concat(run) : run.slice().reverse().concat(stretch(w, a.at, w.long));
      else if (!closed) out = a.at <= b.at ? stretch(w, 0, a.at).concat(run, stretch(w, b.at, w.long)) : stretch(w, 0, b.at).concat(run.slice().reverse(), stretch(w, a.at, w.long));
      else {
        const [one, two] = ways(w, a.at, b.at), far = (way) => (gone ? apart(way, gone) : L.lineDist(stroke.over, way)), d1 = far(one), d2 = far(two);
        const first = Math.abs(d1 - d2) < 1e-3 ? lengthOf(one) <= lengthOf(two) : d1 < d2; // (whether the way that goes is the one on from a)
        out = first ? run.concat(two.reverse()) : one.concat(run.slice().reverse());
      }
      out = out.filter((p, i) => !i || L.dist(p, out[i - 1]) > TINY);
      while (closed && out.length > 3 && L.dist(out[0], out[out.length - 1]) < TINY) out.pop();
      return out;
    }
    // A stroke taken on to where its ends should be: bent there when that's near, or else straight across.
    function joined(pts, to0, to1) {
      const most = Math.min(BENT, lengthOf(pts) * 0.25), z = pts[pts.length - 1], a = to0 && L.dist(pts[0], to0) > most, b = to1 && L.dist(z, to1) > most;
      return (a ? [to0] : []).concat(bend(pts, a ? null : to0, b ? null : to1), b ? [to1] : []);
    }
    // A stroke with its ends moved to where they should be, and what's near them bent to follow.
    function bend(pts, to0, to1) {
      if (!to0 && !to1) return pts;
      const cum = L.cum(pts), long = cum[cum.length - 1], z = pts[pts.length - 1];
      const d0 = to0 ? [to0[0] - pts[0][0], to0[1] - pts[0][1]] : [0, 0], d1 = to1 ? [to1[0] - z[0], to1[1] - z[1]] : [0, 0];
      const r0 = Math.min(long / 3, Math.hypot(d0[0], d0[1]) * 4) + TINY, r1 = Math.min(long / 3, Math.hypot(d1[0], d1[1]) * 4) + TINY;
      return pts.map((p, i) => {
        const u = to0 ? 1 - L.smooth(0, r0, cum[i]) : 0, v = to1 ? 1 - L.smooth(0, r1, long - cum[i]) : 0;
        return u || v ? [p[0] + d0[0] * u + d1[0] * v, p[1] + d0[1] * u + d1[1] * v] : p;
      });
    }

    /* ---------- What moves with it ---------- */

    // The parts of gone (from read) that a line runs along too, no further off than eps: [[from, to],
    // ...], how far along gone, each at least least long. on(p) is false where they only follow
    // something else that both keep to (a shore).
    function along(gone, line, closed, eps, least, on) {
      const g = path(gone, false), bb = L.bbox(line), n = Math.max(8, Math.min(240, Math.ceil(g.long / (eps * 1.5)))), out = [];
      let from = -1, last = -1;
      for (let i = 0; i <= n; i++) {
        const u = g.long * i / n, p = spot(g, u);
        if (L.inBB(p, bb, eps) && L.lineDist(p, line, closed) <= eps && (!on || on(p))) { if (from < 0) from = u; last = u; }
        else if (from >= 0 && u - last > eps * 4) { out.push([from, last]); from = -1; }
      }
      if (from >= 0) out.push([from, last]);
      return out.filter(([a, b]) => b - a >= least);
    }
    // How the stroke goes for a line that runs along part of gone ([from, to]): { stroke, gone }, as
    // from read. Where that part ends at a corner, between two others that share the rest, the line
    // on from there is followed to the stroke, or the stroke is brought to the corner.
    function share(got, part, line, closed, eps) {
      const g = path(got.gone, false), k = path(got.stroke.pts, false), w = path(line, closed), slack = Math.max(eps * 3, g.long * 0.04), mine = stretch(g, part[0], part[1]);
      const X = crossings(w, k).filter((x) => L.lineDist(x.p, got.gone) > eps * 1.5);
      const end = (u, last) => {
        if (last ? u > g.long - slack : u < slack) return { s: last ? k.long : 0 };
        const p = spot(g, u), at = near(w, p).at;
        if (!closed && (at < slack || at > w.long - slack)) return { s: near(k, p).at, free: true }; // (it's the end of that line too)
        // The line on from the corner, away from the part it shares.
        const off = (x) => { const d = Math.abs(x.at - at); return closed ? Math.min(d, w.long - d) : d; };
        const x = X.slice().sort((q, r) => off(q) - off(r))[0];
        return x && off(x) < Math.max(12 * eps, L.dist(p, x.p) * 2) ? { s: x.s } : { s: near(k, p).at, p };
      };
      const a = end(part[0], false), b = end(part[1], true);
      if (b.s - a.s < TINY * 10) return null;
      let run = stretch(k, a.s, b.s);
      if (a.p) run = [a.p].concat(run);
      if (b.p) run = run.concat([b.p]);
      if (run.length < 8) run = evenly(run, 8);
      if (a.free && b.free) return { whole: run };
      const out = { pts: run, over: middle(mine), tail: 0 };
      if (a.free || b.free) {
        if (a.free) run.reverse();
        const from = near(w, run[0]).at, to = near(w, spot(g, a.free ? part[0] : part[1])).at;
        out.tail = to >= from ? 1 : -1;
      }
      return { stroke: out, gone: mine };
    }

    /* ---------- A loop without its tangles ---------- */

    // A closed line without its slips of the pencil: the small loops where it crosses itself, the
    // spikes and slits where it runs out and straight back, and the fold where a loop was drawn on
    // past the place it began. Where two parts of it come within neck of each other they're
    // joined, and what's between them goes, if that's much the longer way round and no more than
    // small of all its ground (a share of it). It's the same line when there are none, and
    // otherwise has a point about every step units.
    function untangle(line, neck, small, step) {
      let ring = L.resample(line, step, true), tangled = false;
      for (let round = 0; round < 20 && ring.length > 11; round++) {
        const n = ring.length, w = path(ring, true), cum = w.cum, sum = [0]; // (sum: twice the ground up to each point)
        for (let i = 0; i < n; i++) sum.push(sum[i] + w.pts[i][0] * w.pts[i + 1][1] - w.pts[i + 1][0] * w.pts[i][1]);
        let best = null;
        for (let i = 0; i < n; i++) for (let k = i + 3; k < n; k++) {
          const a = ring[i], b = ring[k], dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
          if (dx > neck || dy > neck) continue;
          const d = Math.hypot(dx, dy), long = cum[k] - cum[i], less = Math.min(long, w.long - long), gain = less - d * 2.2;
          if (d > neck || gain < step * 2 || (best && gain <= best.gain)) continue;
          const part = sum[k] - sum[i] + b[0] * a[1] - a[0] * b[1], off = long === less ? part : sum[n] - part;
          if (Math.abs(off) <= small * Math.abs(sum[n])) best = { i, k, d, gain, inner: long === less };
        }
        if (!best) break;
        tangled = true;
        // What's kept, from where it's joined and round to there again. Two parts that run the same way
        // (a fold) are joined at a slant, not by a step from one to the other.
        const { i, k, d, inner } = best, kept = inner ? ring.slice(k).concat(ring.slice(0, i + 1)) : ring.slice(i, k + 1), m = kept.length;
        const way = (p, q) => { const l = L.dist(p, q) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; }, u = way(kept[Math.max(0, m - 4)], kept[m - 1]), v = way(kept[0], kept[Math.min(3, m - 1)]);
        const back = u[0] * v[0] + u[1] * v[1] > 0.3 ? Math.min(Math.round(d * 1.5 / step), m >> 3) : 0;
        ring = back ? kept.slice(back, m - back) : kept;
      }
      return tangled ? ring : line;
    }

    return { read, lay, along, share, untangle };
  };
});
