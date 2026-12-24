/*
  Writing Planning Tool: how much of a line to draw.

  Plain functions that neither save nor draw anything, for the map page (window.Trim) and the
  tests in app/tests (through require()).

  A world's coasts have tens of thousands of points. Drawn in full at every step of a drag, they
  make the map lag, though most are out of view, or closer together than the screen can show.
  So what's drawn is trimmed to a window (a box of the map, a little wider than the view):

  - a point the line would hardly miss is left out. How far off the line would be without each
    one is worked out once for a line (weigh), so that leaving out all that count for less than
    some distance is quick at any zoom;
  - outside the window a line takes the short way round. It never cuts across the window, so an
    area has the same ground in it there as it had.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./atlas.js'));
  else root.Trim = factory(root.Atlas);
})(typeof self !== 'undefined' ? self : this, function (A) {
  const L = A.lib;

  // How much each point of a line counts for: how far from it the line would be without the
  // point (as Ramer, Douglas and Peucker find it), and never more than the points it's between.
  function weigh(pts, closed) {
    const n = pts.length, out = new Float32Array(n), todo = [], P = closed ? n : n - 1; // (P: the last point, which in a ring is the first again)
    out[0] = Infinity;
    if (!closed) out[n - 1] = Infinity;
    if (closed && n > 2) {
      let far = 1, d = -1;
      for (let i = 1; i < n; i++) { const e = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (e > d) { d = e; far = i; } }
      out[far] = Infinity;
      todo.push(0, far, Infinity, far, n, Infinity);
    } else todo.push(0, P, Infinity);
    while (todo.length) {
      const most = todo.pop(), j = todo.pop(), i = todo.pop();
      if (j - i < 2) continue;
      const a = pts[i], b = pts[j % n], ax = a[0], ay = a[1], dx = b[0] - ax, dy = b[1] - ay, l2 = dx * dx + dy * dy;
      let far = i + 1, d = -1;
      for (let m = i + 1; m < j; m++) {
        const px = pts[m][0] - ax, py = pts[m][1] - ay, t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0, ex = px - t * dx, ey = py - t * dy, e = ex * ex + ey * ey;
        if (e > d) { d = e; far = m; }
      }
      const w = Math.min(most, Math.sqrt(d));
      out[far] = w;
      todo.push(i, far, w, far, j, w);
    }
    return out;
  }

  // What's known of a line (kept for as long as the line is): { w (what weigh() gives), bb, and the
  // last few that thin() made of it }.
  const known = new WeakMap();
  function of(pts, closed) {
    let g = known.get(pts);
    if (!g) known.set(pts, (g = { w: weigh(pts, closed), bb: L.bbox(pts), thin: new Map() }));
    return g;
  }
  // The points of a line that count for at least fine, and enough of the others that there's never
  // much more than GAP between two (a straight line on a map bends, on a globe). It's the same
  // array each time it's asked for, so what's worked out from it can be kept as well.
  const GAP = 24;
  function thin(pts, closed, fine) {
    const g = of(pts, closed);
    let out = g.thin.get(fine);
    if (out) return out;
    out = [];
    for (let i = 0, last = null, long = 0; i < pts.length; i++) {
      const p = pts[i];
      if (last) long += L.dist(last, p);
      last = p;
      if (g.w[i] >= fine || long > GAP) { out.push(p); long = 0; }
    }
    if (g.thin.size > 2) g.thin.delete(g.thin.keys().next().value);
    g.thin.set(fine, out);
    return out;
  }
  const apart = (a, b) => a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3];

  // Which sides of a window a point is outside of, as bits.
  const sides = (p, b) => (p[0] < b[0] ? 1 : p[0] > b[2] ? 2 : 0) | (p[1] < b[1] ? 4 : p[1] > b[3] ? 8 : 0);

  // An area's ring, trimmed to a window: fine is how much a point has to count for. null when
  // none of it is there.
  function ring(pts, box, fine) {
    const g = of(pts, true), n = pts.length;
    if (apart(g.bb, box)) return null;
    const out = [], at = [];
    for (let i = 0; i < n; i++) {
      if (g.w[i] < fine) continue;
      const p = pts[i], s = sides(p, box), k = out.length;
      if (k > 1 && s & at[k - 1] & at[k - 2]) { out[k - 1] = p; at[k - 1] = s; } else { out.push(p); at.push(s); }
    }
    return out.length > 1 ? out : null;
  }
  // The pieces of a line, or of a ring's edge, that could show in a window.
  function pieces(pts, closed, box, fine) {
    const g = of(pts, closed), n = pts.length, out = [];
    if (apart(g.bb, box)) return out;
    let was = null, on = 0, run = null;
    const step = (p) => {
      const s = sides(p, box);
      if (was) { if (on & s) run = null; else if (run) run.push(p); else out.push((run = [was, p])); }
      was = p; on = s;
    };
    for (let i = 0; i < n; i++) if (g.w[i] >= fine) step(pts[i]);
    if (closed) step(pts[0]);
    return out;
  }
  // The whole of a line, but for the points that count for less than fine. (A dashed line isn't cut
  // short: its dashes would move whenever the window did.)
  function whole(pts, closed, box, fine) {
    const g = of(pts, closed);
    return apart(g.bb, box) ? null : pts.filter((p, i) => g.w[i] >= fine);
  }

  // How many pixels a unit of the map is, in steps (each 1.6 times the last), as size and as what
  // it comes to: what's drawn is made for a step, so a little zooming doesn't change it.
  const STEP = 1.6, sizeOf = (k) => Math.ceil(Math.log(k) / Math.log(STEP)), pixels = (size) => STEP ** size;
  // How much a point has to count for to show there: about a third of a pixel.
  const fineAt = (k) => 0.3 / pixels(sizeOf(k));

  // A window for a view, { box, size, fine, curved, f }: f writes a number to a fraction of a
  // pixel. Close up, where the points of a line are far enough apart for its corners to show, it's
  // curved through all of them.
  function frame(box, size) {
    const k = pixels(size), ten = 10 ** Math.max(1, Math.ceil(Math.log10(k * 4)));
    return { box, size, k, fine: k > CLOSE ? 0 : 0.3 / k, curved: k > CLOSE, f: (v) => Math.round(v * ten) / ten };
  }
  const CLOSE = 7; // (pixels a unit)

  // SVG paths for lists of rings, or of lines ({ pts, closed }), in a window.
  const path = (pts, closed, w) => (w.curved ? L.curveOf(pts, closed, w.f) : L.pathOf(pts, closed, w.f));
  const areas = (list, w) => list.map((r) => { const at = ring(r, w.box, w.fine); return at ? path(at, true, w) : ''; }).join('');
  const lines = (list, w) => list.map(({ pts, closed }) => pieces(pts, closed, w.box, w.fine).map((p) => path(p, false, w)).join('')).join('');
  const dashed = (list, w) => list.map(({ pts, closed }) => { const at = whole(pts, closed, w.box, w.fine); return at && at.length > 1 ? path(at, closed, w) : ''; }).join('');

  return { weigh, thin, ring, pieces, whole, sizeOf, fineAt, frame, areas, lines, dashed };
});
