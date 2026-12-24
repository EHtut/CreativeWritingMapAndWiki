/*
  Writing Planning Tool: what's happened to a town, drawn on its street map.

  A war, a fire, a plague, a boom… (MODS in folk.js) each leave their marks: broken and burnt houses,
  tents, scaffolding, snow on the roofs. scars() works them out over the streets and houses that
  are there, without moving any of them. The worse it is, the more there is of the same: what's
  there when it's a little bad is still there when it's utterly so.

  What comes back is SVG paths by name, in the order they're painted: LOW lie on the ground, under
  the houses, and TOP over the roofs. With them come the houses that have fallen (down: a set of
  where they stand, "x,y") and what's under water (flooded(p), or null), for the rooms inside.
  Plain functions, given atlas.js's geometry (L), for the map page and the tests alike.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Scars = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // (a wash is laid seven times, each a little wider, so that it has no edge; burnt ground, which has the most to it, twelve)
  const upTo = (n) => Array.from({ length: n }, (_, i) => i), STEPS = upTo(7), ASHES = upTo(12), WASHES = ['snow', 'ash', 'bare', 'curse', 'fade'].flatMap((k) => (k === 'ash' ? ASHES : STEPS).map((i) => k + i));
  const LOW = WASHES.concat('trod', 'withered', 'dry', 'mud', 'flood', 'ripple', 'shoreline', 'trench', 'crack');
  const TOP = ['breach', 'bricks', 'snowed', 'snowGreat', 'snowShade', 'snowInk', 'cinder', 'char', 'broken', 'hole', 'rubble', 'ember', 'frame', 'fresh', 'freshShade', 'freshInk', 'timber', 'scaffold', 'shut', 'wild', 'wildShade', 'tent', 'tentInk', 'stall', 'stripe', 'engine', 'barrier', 'boat', 'line', 'flagA', 'flagB', 'flagC', 'lamp', 'banner', 'pole', 'grave', 'dead', 'halo', 'glow', 'smoke0', 'smoke1', 'smoke2'];

  return (L) => {
    const f = L.f2, path = (pts, closed) => L.pathOf(pts, closed, f);
    const mix = (a, b, u) => [L.lerp(a[0], b[0], u), L.lerp(a[1], b[1], u)], midOf = (bb) => [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];

    // town: { id, c, r, ring (its outline, or null for a round one), off(p) (how far outside it a point is: less
    // than nothing inside), homes [{ at, w, d, ang }], great [{ at, r }], streets, lanes, mains (lines), open
    // (squares and gardens: outlines), wet(p), shore(p, reach), gardenD, greatD, crown([x, y, r]) (a tree from
    // above: [its outline, its shaded side]) }. mods: [{ id, much }].
    function scars(town, mods) {
      const { c, r, homes } = town, out = {};
      for (const k of LOW.concat(TOP)) out[k] = '';
      const put = (k, pts, closed = true) => { out[k] += path(pts, closed); };
      const on = (o, x, y) => { const a = Math.cos(o.ang), b = Math.sin(o.ang); return [o.at[0] + x * a - y * b, o.at[1] + x * b + y * a]; };
      const box = (o, x0, y0, x1, y1) => [on(o, x0, y0), on(o, x1, y0), on(o, x1, y1), on(o, x0, y1)];
      const blob = (p, size, rnd, n = 10, wob = 0.28) => L.catmull(Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, d = size * (1 - wob / 2 + rnd() * wob); return [p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d]; }), true, Math.max(0.05, size / 5));
      const circ = (p, size) => L.circ(p, size, f);
      // About so many, for a town of this size.
      const about = (n) => Math.round(n * L.clamp(Math.sqrt(r / 12), 0.6, 2));

      /* ---------- Where there's room ---------- */

      const CELL = 2, cells = new Map(), key = (x, y) => x * 73856093 ^ y * 19349663;
      const take = (p, size) => { for (let x = Math.floor((p[0] - size) / CELL); x <= Math.floor((p[0] + size) / CELL); x++) for (let y = Math.floor((p[1] - size) / CELL); y <= Math.floor((p[1] + size) / CELL); y++) { const k = key(x, y); if (!cells.has(k)) cells.set(k, []); cells.get(k).push([p[0], p[1], size]); } };
      const free = (p, size) => { for (let x = Math.floor((p[0] - size) / CELL); x <= Math.floor((p[0] + size) / CELL); x++) for (let y = Math.floor((p[1] - size) / CELL); y <= Math.floor((p[1] + size) / CELL); y++) for (const [a, b, s] of cells.get(key(x, y)) || []) if (Math.hypot(a - p[0], b - p[1]) < s + size) return false; return !town.wet(p) && !(under && under(p)); };
      let under = null; // (whether a place is under a flood)
      out.down = new Set();
      const fell = (o) => out.down.add(f(o.at[0]) + ',' + f(o.at[1]));
      for (const o of homes) take(o.at, Math.max(o.w, o.d) * 0.56);
      for (const o of town.great) take(o.at, o.r);
      for (const [list, half] of [[town.streets, 0.36], [town.mains, 0.36], [town.lanes, 0.22]]) for (const way of list) for (const p of L.resample(way, 0.8, false)) take(p, half + 0.12);
      const round = Math.max(18, Math.ceil(r * 5)), edge = town.ring ? L.resample(town.ring, 1.2, true) : Array.from({ length: round }, (_, i) => { const a = i / round * Math.PI * 2; return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]; });
      if (town.ring) for (const p of edge) take(p, 0.35);
      // The town's outline, so much farther out (or in, for less than nothing).
      const around = (by) => { const n = edge.length; return edge.map((p, i) => { const a = edge[(i + n - 2) % n], b = edge[(i + 2) % n], d = L.dist(a, b) || 1, q = [p[0] + (b[1] - a[1]) / d * by, p[1] - (b[0] - a[0]) / d * by]; return town.off(q) > town.off(p) === by > 0 ? q : [p[0] * 2 - q[0], p[1] * 2 - q[1]]; }); };
      const open = town.open.filter((pts) => pts.length > 2).map((pts) => ({ pts, bb: L.bbox(pts) }));
      // So many places with room round them, picked at random: in the squares and gardens ('open'), anywhere in the
      // town ('in'), along the inside of its edge ('wall'), or outside it ('out').
      function spots(rnd, n, size, where) {
        const found = [];
        for (let tries = 0; tries < n * 14 && found.length < n; tries++) {
          let p;
          if (where === 'open') { if (!open.length) break; const o = open[Math.floor(rnd() * open.length)]; p = [L.lerp(o.bb[0], o.bb[2], rnd()), L.lerp(o.bb[1], o.bb[3], rnd())]; if (!L.inPoly(p, o.pts)) continue; } else {
            const e = edge[Math.floor(rnd() * edge.length)], d = L.dist(e, c) || 1, far = where === 'in' ? -rnd() * d : where === 'wall' ? -0.75 - rnd() * 1.3 : 1.2 + rnd() * rnd() * Math.min(6, 2.5 + r * 0.25);
            p = [e[0] + (e[0] - c[0]) / d * far, e[1] + (e[1] - c[1]) / d * far];
          }
          if (!free(p, size)) continue;
          take(p, size);
          found.push(p);
        }
        return found;
      }
      // Some of the houses: the first so many of them, by how each scores.
      const some = (share, score) => homes.map((o, i) => [score(o, i), o]).sort((a, b) => a[0] - b[0]).slice(0, Math.max(1, Math.round(homes.length * share))).map((x) => x[1]);
      // The whole town and a way beyond (far), under one colour that fades out.
      const wash = (kind, far) => { for (const i of STEPS) { const by = 0.3 + far * i / 6; put(kind + i, L.catmull(L.resample(around(by), 1.2 + by * 0.5, true), true, 0.9)); } };
      // Something that's more in some places than in others: a grid over the town (and pad beyond it), what's there at each
      // point of it (fn(p, how far that is outside the town)), and lines round where that's more than so much.
      function patch(step, pad, fn) {
        const bb = L.bbox(edge), g = { x0: bb[0] - pad, y0: bb[1] - pad, step, nx: Math.ceil((bb[2] - bb[0] + pad * 2) / step) + 1, ny: Math.ceil((bb[3] - bb[1] + pad * 2) / step) + 1 }, v = new Float32Array(g.nx * g.ny).fill(-1);
        for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const p = [g.x0 + i * step, g.y0 + j * step], far = Math.max(0, town.off(p)); if (far < pad) v[j * g.nx + i] = fn(p, far, j * g.nx + i); }
        return {
          rings: (t, small = 1.2) => L.contours(v, g, t).filter(([, a]) => Math.abs(a) > small).map(([pts]) => L.catmull(L.simplify(pts, step * 0.22, true), true, step * 0.45)).filter((pts) => pts.length > 7),
          at: (p) => { const i = Math.round((p[0] - g.x0) / step), j = Math.round((p[1] - g.y0) / step); return i >= 0 && j >= 0 && i < g.nx && j < g.ny ? v[j * g.nx + i] : -1; }
        };
      }
      const noise = (name) => L.noise3(L.hash(town.id + '~' + name));
      // Ground blackened round some houses, not over water.
      function scorch(list, size) {
        if (!list.length) return;
        const N = noise('ash'), by = new Map(), C = size * 1.5, cell = (x, y) => x + '.' + y;
        for (const o of list) { const k = cell(Math.floor(o.at[0] / C), Math.floor(o.at[1] / C)); if (!by.has(k)) by.set(k, []); by.get(k).push(o.at); }
        const burnt = patch(L.clamp(r / 40, 0.4, 0.8), 1.5, (p) => {
          let d = C;
          const x = Math.floor(p[0] / C), y = Math.floor(p[1] / C);
          for (let i = x - 1; i <= x + 1; i++) for (let j = y - 1; j <= y + 1; j++) for (const q of by.get(cell(i, j)) || []) d = Math.min(d, L.dist(p, q));
          return d === C || town.wet(p) ? -1 : 1 - d / size + 0.3 * L.fbm(N, p[0] / 2, p[1] / 2, 0, 2);
        });
        for (const i of ASHES) for (const pts of burnt.rings(0.66 - i * 0.057, 0.5)) put('ash' + i, pts);
      }
      const walks = town.mains.length + town.streets.length > 4 ? town.mains : town.mains.concat(town.streets, town.lanes);
      // Along the main streets (in a village, all of them), every so often: the place, the way the street runs there, and a throw of the dice.
      const along = (step, rnd) => walks.flatMap((way) => { const pts = L.resample(way, step, false); return pts.slice(1, -1).map((p, i) => ({ at: p, ang: Math.atan2(pts[i + 2][1] - pts[i][1], pts[i + 2][0] - pts[i][0]), roll: rnd() })); }).filter((x) => town.off(x.at) < -0.6 && !town.wet(x.at));
      // Where the main streets leave it: its gates.
      const gates = () => { const all = []; for (const way of walks) { const pts = L.resample(way, 0.4, false); for (let i = 1; i < pts.length; i++) if (town.off(pts[i - 1]) < 0 !== town.off(pts[i]) < 0 && !town.wet(pts[i]) && !all.some((g) => L.dist(g.at, pts[i]) < 1.5)) { const inward = town.off(pts[i]) < 0 ? 1 : -1; all.push({ at: pts[i], ang: Math.atan2((pts[i][1] - pts[i - 1][1]) * inward, (pts[i][0] - pts[i - 1][0]) * inward) }); } } return all; };
      // A place in the town: u of the way from its middle to its edge, in any direction.
      const near = (rnd, u) => { const a = rnd() * Math.PI * 2, e = edge.reduce((q, p) => { const d = Math.abs(((Math.atan2(p[1] - c[1], p[0] - c[0]) - a) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI); return d < q[0] ? [d, p] : q; }, [9, c])[1]; return [L.lerp(c[0], e[0], u), L.lerp(c[1], e[1], u)]; };

      /* ---------- Marks ---------- */

      const bits = (p, s, turn, wob) => Array.from({ length: 5 }, (_, j) => { const d = s * (0.7 + wob() * 0.6), a = j * 1.257 + turn; return [p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d]; });
      // A house that's fallen: what's left of its walls, round its floor.
      function ruin(o, rnd, floor = 'cinder') {
        const W = o.w / 2, D = o.d / 2, t = Math.min(0.1, Math.min(o.w, o.d) * 0.15);
        fell(o);
        put(floor, box(o, -W - 0.03, -D - 0.03, W + 0.03, D + 0.03));
        for (const [len, side, turn] of [[W, -D, 0], [W, D - t, 0], [D, -W, 1], [D, W - t, 1]]) {
          const a = -len + rnd() * len * 0.9, b = rnd() < 0.3 ? len : a + (0.25 + rnd() * 0.6) * len, s = rnd() < 0.5 ? [[-len, a], [b, len]] : [[a, b]];
          for (const [x0, x1] of s) if (x1 - x0 > 0.06) put('broken', turn ? box(o, side, x0, side + t, x1) : box(o, x0, side, x1, side + t));
        }
        for (let i = 0; i < 5; i++) put('rubble', bits(on(o, (rnd() - 0.5) * o.w * 0.8, (rnd() - 0.5) * o.d * 0.8), 0.03 + rnd() * 0.05, i, rnd));
      }
      // One with a hole in its roof.
      const holed = (o, rnd) => put('hole', Array.from({ length: 8 }, (_, i) => { const a = i / 8 * Math.PI * 2, s = (i % 2 ? 0.17 : 0.3) * (0.8 + rnd() * 0.5); return on(o, (rnd() < 0.5 ? 0.08 : -0.04) * o.w + Math.cos(a) * s * o.w, Math.sin(a) * s * o.d); }));
      function tent(p, ang, s, rnd) {
        const o = { at: p, ang }, W = 0.26 * s, D = 0.18 * s;
        if (rnd() < 0.18) { out.tent += circ(p, 0.22 * s); out.tentInk += circ(p, 0.22 * s) + path([on(o, -0.22 * s, 0), on(o, 0.22 * s, 0)]) + path([on(o, 0, -0.22 * s), on(o, 0, 0.22 * s)]); return; }
        put('tent', box(o, -W, -D, W, D));
        out.tentInk += path(box(o, -W, -D, W, D), true) + path([on(o, -W, 0), on(o, W, 0)]) + path([on(o, W, -D * 0.4), on(o, W * 0.5, 0), on(o, W, D * 0.4)]);
      }
      const stall = (p, ang, s = 1) => { const o = { at: p, ang }, W = 0.24 * s, D = 0.16 * s; put('stall', box(o, -W, -D, W, D)); for (const u of [-1, -0.2, 0.6]) put('stripe', box(o, W * u, -D, W * (u + 0.4), D)); };
      // A great round tent, striped like a stall.
      const marquee = (p, s, turn) => { out.stall += circ(p, s); for (let i = 0; i < 10; i += 2) put('stripe', [p].concat([0, 0.34, 0.67, 1].map((u) => { const a = turn + (i + u) / 10 * Math.PI * 2; return [p[0] + Math.cos(a) * s, p[1] + Math.sin(a) * s]; }))); out.flagB += circ(p, s * 0.12); };
      // A line of flags from one place to another.
      const bunting = (a, b, size, k0 = 0) => {
        const len = L.dist(a, b), n = Math.max(3, Math.round(len / size)), nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len, sag = (u) => Math.sin(u * Math.PI) * Math.min(0.14, len * 0.06), at = (u) => [L.lerp(a[0], b[0], u) + nx * sag(u), L.lerp(a[1], b[1], u) + ny * sag(u)];
        put('line', Array.from({ length: n + 1 }, (_, i) => at(i / n)), false);
        for (let i = 0; i < n; i++) { const q = at((i + 0.1) / n), e = at((i + 0.9) / n), m = at((i + 0.5) / n); put(['flagA', 'flagB', 'flagC'][(i + k0) % 3], [q, e, [m[0] + nx * size * 0.95, m[1] + ny * size * 0.95]]); }
      };
      const bare = (p, rnd) => { const s = 0.36 + rnd() * 0.22, lean = (rnd() - 0.5) * 0.12, top = [p[0] + lean, p[1] - s]; out.dead += path([p, top]); for (const [u, w] of [[0.35, -0.55], [0.5, 0.6], [0.72, -0.45], [0.85, 0.4]]) { const q = [L.lerp(p[0], top[0], u), L.lerp(p[1], top[1], u)]; out.dead += path([q, [q[0] + w * s * 0.62, q[1] - s * (0.2 + rnd() * 0.16)]]); } };
      const bush = (q) => { const [leaves, dark] = town.crown(q); out.wild += leaves; out.wildShade += dark; };
      // Smoke going up, wider and thinner as it goes, blown to one side.
      const smoke = (p, rnd, s) => {
        const sway = rnd() * 6, at = (u) => [p[0] + (u * u * 1.9 + Math.sin(u * 6 + sway) * 0.17 * u) * s, p[1] - u * 2.7 * s], wide = (u, k) => (0.05 + u * 0.42 + Math.sin(u * 17 + sway) * 0.07 * u) * s * k;
        [[1, 1], [0.78, 0.72], [0.54, 0.5]].forEach(([far, k], j) => {
          const left = [], right = [], N = 9;
          for (let i = 0; i <= N; i++) { const u = i / N * far, q = at(u), e = at(u + 0.02), d = L.dist(q, e) || 1, nx = -(e[1] - q[1]) / d, ny = (e[0] - q[0]) / d, w = wide(u, k) * (i === N ? 0.55 : 1), out = i === N ? 0.3 * wide(u, k) : 0; left.push([q[0] + nx * w + ny * out, q[1] + ny * w - nx * out]); right.push([q[0] - nx * w + ny * out, q[1] - ny * w - nx * out]); }
          put('smoke' + j, L.catmull(left.concat(right.reverse()), true, 0.12 * s));
        });
      };
      const banner = (p, s) => { out.pole += path([p, [p[0], p[1] - 0.95 * s]]); put('banner', [[p[0], p[1] - 0.95 * s], [p[0] + 0.6 * s, p[1] - 0.86 * s], [p[0] + 0.4 * s, p[1] - 0.68 * s], [p[0] + 0.6 * s, p[1] - 0.5 * s], [p[0], p[1] - 0.42 * s]]); };
      // Stakes across a street.
      const barrier = (o) => { out.barrier += path([on(o, 0, -0.36), on(o, 0, 0.36)]); for (const y of [-0.24, 0, 0.24]) out.barrier += path([on(o, -0.11, y - 0.08), on(o, 0.11, y + 0.08)]) + path([on(o, 0.11, y - 0.08), on(o, -0.11, y + 0.08)]); };
      const boat = (o, s) => put('boat', L.catmull([[-0.3, 0], [-0.12, -0.095], [0.12, -0.09], [0.34, 0], [0.12, 0.09], [-0.12, 0.095]].map(([x, y]) => on(o, x * s, y * s)), true, 0.06));
      // Scaffolding stands round a house: two rails, with a pole every so often.
      function scaffold(o) {
        const rail = (by) => box(o, -o.w / 2 - by, -o.d / 2 - by, o.w / 2 + by, o.d / 2 + by), a = rail(0.05), b = rail(0.17);
        out.scaffold += path(a, true) + path(b, true);
        for (let i = 0; i < 4; i++) { const n = Math.max(2, Math.round(L.dist(b[i], b[(i + 1) % 4]) / 0.3)); for (let j = 0; j < n; j++) out.scaffold += path([mix(a[i], a[(i + 1) % 4], j / n), mix(b[i], b[(i + 1) % 4], j / n)]); }
      }
      // A house with its new roof on, and one that has only its beams yet.
      const roof = (o, k) => L.hipped(o.at, o.w, o.d, o.ang, k);
      const fresh = (o) => { const k = box(o, -o.w / 2, -o.d / 2, o.w / 2, o.d / 2), { lines, dark } = roof(o, k); put('fresh', k); for (const q of dark) put('freshShade', q); out.freshInk += path(k, true); for (const q of lines) out.freshInk += path(q); };
      function frame(o) {
        const W = o.w / 2, D = o.d / 2, wide = o.w >= o.d, len = wide ? W : D, n = Math.max(3, Math.round(len * 2 / 0.2));
        fell(o);
        put('frame', box(o, -W, -D, W, D));
        out.timber += path(box(o, -W, -D, W, D), true) + path(wide ? [on(o, -W, 0), on(o, W, 0)] : [on(o, 0, -D), on(o, 0, D)]);
        for (let i = 1; i < n; i++) { const u = -len + len * 2 * i / n; out.timber += path(wide ? [on(o, u, -D), on(o, u, D)] : [on(o, -W, u), on(o, W, u)]); }
      }

      /* ---------- What each of them does ---------- */

      const DOES = {
        flood(n, rnd) {
          // How far the water's come from where it belongs, on a grid: more than nothing where it stands.
          const reach = r * [0.1, 0.2, 0.34][n] + 0.9, pad = 3, step = L.clamp(r / 30, 0.45, 1.3), N = noise('water'), size = L.clamp(r * 0.28, 2, 9);
          let by = 0, up = patch(step, pad, (p, far) => {
            const wet = town.wet(p), s = wet ? null : town.shore(p, reach * 1.5);
            if (!wet && !s) return -1;
            if (s && !far) by++;
            return 1 + 0.5 * L.fbm(N, p[0] / size, p[1] / size, 0, 3) - (wet ? 0 : s.d / reach) - (wet ? 0 : far * 0.3);
          });
          // (with no water by it, it's the rain that stands in its lowest places)
          const small = Math.min(0.5, r * r * 0.015);
          if (by < 8 || !up.rings(0, small).length) {
            const low = (p) => L.fbm(N, p[0] / 3.2, p[1] / 3.2, 0, 3) * 2, all = [];
            patch(step, 0.01, (p) => { all.push(low(p)); return -1; });
            const least = all.sort((a, b) => b - a)[Math.floor(all.length * [0.14, 0.28, 0.5][n])] || 0;
            up = patch(step, pad, (p, far) => low(p) - least - far * 0.8);
          }
          // (its edge, where that's on land)
          const lines = (k, all) => { for (const pts of all) { let run = []; const end = () => { if (run.length > 3) put(k, run, false); run = []; }; for (const p of pts.concat(pts.slice(0, 2))) { const s = town.wet(p) || town.off(p) > pad - 0.8 ? { d: 0 } : town.shore(p, 0.4); if (s && s.d < 0.3) end(); else run.push(p); } end(); } };
          under = (p) => up.at(p) > -0.05;
          const edges = up.rings(0, small);
          for (const pts of edges) put('flood', pts);
          lines('shoreline', edges);
          lines('ripple', up.rings(0.22)); lines('ripple', up.rings(0.5));
          for (const x of along(1.7, rnd).filter((o) => up.at(o.at) > 0.25).sort((a, b) => a.roll - b.roll).slice(0, about([3, 7, 12][n]))) boat({ at: x.at, ang: x.ang + (rnd() - 0.5) * 0.7 }, 1.15);
        },
        fire(n, rnd) {
          // (it spreads from where it broke out, and doesn't often get across a river)
          const at = near(rnd, 0.45), over = (p) => { for (let i = 1; i < 7; i++) if (town.wet([L.lerp(at[0], p[0], i / 7), L.lerp(at[1], p[1], i / 7)])) return r * 0.6; return 0; };
          const burnt = some([0.08, 0.2, 0.4][n], (o) => L.dist(o.at, at) + rnd() * r * 0.25 + over(o.at));
          scorch(burnt, 2.1);
          for (const o of burnt) { ruin(o, rnd, 'char'); if (rnd() < 0.3) out.ember += circ(on(o, (rnd() - 0.5) * o.w * 0.6, (rnd() - 0.5) * o.d * 0.6), 0.035 + rnd() * 0.045); }
          for (let i = 0; i < about(2 + n * 2) && burnt.length; i++) smoke(burnt[Math.floor(rnd() * burnt.length)].at, rnd, 0.9 + rnd() * 0.5);
        },
        war(n, rnd) {
          const hit = Array.from({ length: 7 }, (_, i) => near(rnd, i % 3 ? 0.62 + rnd() * 0.3 : rnd() * 0.5)).slice(0, 3 + n * 2), roll = homes.map(() => rnd());
          const fallen = some([0.1, 0.26, 0.48][n], (o, i) => Math.min(...hit.map((p) => L.dist(o.at, p))) + roll[i] * r * 0.35).filter((o) => (rnd() < 0.62 ? (ruin(o, rnd), true) : (holed(o, rnd), false)));
          scorch(fallen, 1.4);
          if (town.ring) for (let i = 0; i < [1, 2, 4][n]; i++) {
            const p = edge[Math.floor(rnd() * edge.length)];
            if (town.wet(p)) continue;
            put('breach', blob(p, 0.75, rnd, 9, 0.4));
            for (let j = 0; j < 14; j++) { const a = rnd() * 6.3, d = 0.25 + rnd() * 0.85; put('bricks', bits([p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d], 0.06 + rnd() * 0.08, a, () => 0.5)); }
          }
          for (const x of along(3.4, rnd).sort((a, b) => a.roll - b.roll).slice(0, about([1, 3, 6][n]))) barrier(x);
          for (let i = 0; i < about(1 + n) && fallen.length; i++) smoke(fallen[Math.floor(rnd() * fallen.length)].at, rnd, 0.8 + rnd() * 0.4);
        },
        siege(n, rnd) {
          const ring = L.catmull(around(2.4), true, 0.5), runs = [[]];
          for (const p of ring) { if (town.wet(p) || (n < 1 && Math.sin(L.dist(p, ring[0]) * 0.7) > 0.4)) { if (runs[runs.length - 1].length) runs.push([]); } else runs[runs.length - 1].push(p); }
          for (const run of runs) if (run.length > 4) { put('trench', run, false); const pts = L.resample(run, 0.42, false); for (let i = 1; i < pts.length; i++) { const d = L.dist(pts[i], c) || 1; put('trench', [pts[i], [pts[i][0] + (pts[i][0] - c[0]) / d * 0.26, pts[i][1] + (pts[i][1] - c[1]) / d * 0.26]], false); } for (const p of L.resample(run, 0.9, false)) take(p, 0.35); }
          for (let i = 0; i < [3, 5, 8][n]; i++) {
            const e = near(rnd, 1), d = L.dist(e, c) || 1, m = [e[0] + (e[0] - c[0]) / d * 4.8, e[1] + (e[1] - c[1]) / d * 4.8], ang = Math.atan2(e[1] - c[1], e[0] - c[0]);
            if (!town.wet(m)) put('mud', blob(m, 1.9, rnd, 11));
            for (let j = 0; j < 14; j++) { const p = on({ at: m, ang }, (Math.floor(j / 5) - 1) * 0.66, (j % 5 - 2) * 0.66); if (free(p, 0.24)) { take(p, 0.24); tent(p, ang + Math.PI / 2, 1, rnd); } }
            const g = on({ at: e, ang }, 3.1, 0.6);
            if (i % 2 === 0 && free(g, 0.3)) { const o = { at: g, ang }; put('engine', box(o, -0.28, -0.16, 0.22, -0.09), true); put('engine', box(o, -0.28, 0.09, 0.22, 0.16)); put('engine', box(o, -0.04, -0.16, 0.04, 0.16)); put('engine', box(o, -0.5, -0.03, 0.3, 0.03)); }
            if (i < 3 && !town.wet(m)) banner(m, 1.1);
          }
        },
        occupied(n, rnd) {
          for (const o of town.great) banner(o.at, 1.5);
          for (const g of gates()) { for (const y of [-0.75, 0.75]) banner(on(g, 0, y), 1.15); if (n) barrier({ at: on(g, 0.9, 0), ang: g.ang }); const t = on(g, 1.5, 0.85); if (free(t, 0.2)) { take(t, 0.24); tent(t, g.ang, 1.1, rnd); } }
          const ways = along(3, rnd).sort((a, b) => a.roll - b.roll);
          for (const x of ways.slice(0, about([4, 9, 17][n]))) banner(on(x, 0, 0.45), 1);
          for (const x of ways.slice(-about([2, 4, 8][n]))) barrier(x);
        },
        plague(n, rnd) {
          for (const o of some([0.08, 0.2, 0.42][n], () => rnd())) { const s = Math.min(o.w, o.d) * 0.27; out.shut += path([on(o, -s, -s), on(o, s, s)]) + path([on(o, s, -s), on(o, -s, s)]); }
          for (const p of spots(rnd, about([2, 4, 7][n]), 1, 'out').concat(spots(rnd, n, 1, 'open'))) { put('mud', blob(p, 0.95, rnd)); for (let i = 0; i < 9; i++) { const q = [p[0] + (i % 3 - 1) * 0.42 + (Math.floor(i / 3) % 2) * 0.1, p[1] + (Math.floor(i / 3) - 1) * 0.42]; out.grave += path([[q[0], q[1] + 0.12], [q[0], q[1] - 0.12]]) + path([[q[0] - 0.07, q[1] - 0.04], [q[0] + 0.07, q[1] - 0.04]]); } }
        },
        famine(n, rnd) {
          wash('bare', 3);
          out.withered += town.gardenD;
          for (const p of spots(rnd, about([10, 22, 40][n]), 0.3, 'open').concat(spots(rnd, about([10, 20, 34][n]), 0.3, 'out'), spots(rnd, about([6, 14, 26][n]), 0.26, 'in'))) bare(p, rnd);
          // (the ground dries out and splits)
          for (const p of spots(rnd, about([14, 34, 64][n]), 0.2, 'in').concat(spots(rnd, about([14, 30, 50][n]), 0.3, 'out'))) { const a = rnd() * 6.3; for (let i = 0; i < 3; i++) { const b = a + i * 2.09 + (rnd() - 0.5) * 0.7, d = 0.16 + rnd() * 0.2, q = [p[0] + Math.cos(b) * d, p[1] + Math.sin(b) * d]; out.dry += path([p, q, [q[0] + Math.cos(b + 0.7) * d * 0.7, q[1] + Math.sin(b + 0.7) * d * 0.7]]); } }
        },
        winter(n, rnd) {
          wash('snow', 4);
          // (the streets are trodden, down the middle)
          for (const way of town.streets.concat(town.mains, town.lanes)) put('trod', way, false);
          for (const o of some([0.6, 0.94, 1][n], () => rnd())) { const k = box(o, -o.w / 2 - 0.02, -o.d / 2 - 0.02, o.w / 2 + 0.02, o.d / 2 + 0.02), { lines, dark } = roof(o, k); put('snowed', k); for (const q of dark) put('snowShade', q); out.snowInk += path(k, true); for (const q of lines) out.snowInk += path(q); }
          out.snowGreat += town.greatD;
          for (const p of spots(rnd, about([4, 10, 18][n]), 0.3, 'open').concat(spots(rnd, about([6, 14, 22][n]), 0.3, 'out'))) bare(p, rnd);
        },
        refugees(n, rnd) {
          // They camp under the wall, in the squares, wherever there's room, and outside: thickest by the gates.
          const all = [['open', [8, 18, 34]], ['wall', [14, 34, 70]], ['in', [8, 22, 46]], ['out', [16, 40, 80]]].flatMap(([where, many]) => spots(rnd, about(many[n]), 0.27, where));
          for (const g of gates()) for (let i = 0; i < 6 + n * 7; i++) { const p = on(g, -1.2 - rnd() * 3.6, (rnd() < 0.5 ? -1 : 1) * (0.7 + rnd() * 1.9)); if (free(p, 0.27)) { take(p, 0.27); all.push(p); } }
          for (const p of all) { tent(p, rnd() * Math.PI, 0.95 + rnd() * 0.4, rnd); if (rnd() < 0.14) { const q = [p[0] + 0.34, p[1] + 0.2]; out.hole += circ(q, 0.075); out.ember += circ(q, 0.045); if (rnd() < 0.4) smoke(q, rnd, 0.38); } }
        },
        boom(n, rnd) {
          for (const p of spots(rnd, about([5, 12, 22][n]), 0.3, 'open')) stall(p, rnd() * Math.PI, 1.15);
          for (const x of along(2.2, rnd).sort((a, b) => a.roll - b.roll).slice(0, about([4, 10, 18][n]))) stall(on(x, 0, x.roll < 0.5 ? 0.3 : -0.3), x.ang, 0.85);
          // New houses outside, along the roads out and by one another.
          for (const p of spots(rnd, about([14, 34, 70][n]), 0.55, 'out')) {
            const way = town.streets.concat(town.mains).reduce((q, line) => { const e = L.nearest(p, line); return e.d < q.d ? e : q; }, { d: Infinity }), o = { at: p, ang: way.p ? Math.atan2(way.p[1] - p[1], way.p[0] - p[0]) + Math.PI / 2 : rnd() * 3, w: 0.66 + rnd() * 0.26, d: 0.48 + rnd() * 0.16 };
            if (rnd() < 0.25) frame(o); else fresh(o);
          }
          for (const o of some([0.04, 0.09, 0.16][n], () => rnd())) { if (rnd() < 0.4) fresh(o); scaffold(o); }
        },
        festival(n, rnd) {
          // A pole in the squares, with flags out to their edges; a great tent where there's room; flags over the streets.
          for (const o of open.slice().sort((a, b) => L.dist(midOf(a.bb), c) - L.dist(midOf(b.bb), c)).slice(0, about([1, 3, 6][n]))) {
            // (round the edge, where something great stands in the middle)
            if (town.great.some((g) => L.inPoly(g.at, o.pts))) { const q = L.resample(o.pts, 1.5, true); q.forEach((p, i) => { const e = q[(i + 1) % q.length]; if (L.dist(p, e) > 0.8) { if (L.area(o.pts) > 0) bunting(p, e, 0.26, i); else bunting(e, p, 0.26, i); } }); continue; }
            const m = midOf(o.bb), span = Math.min(o.bb[2] - o.bb[0], o.bb[3] - o.bb[1]) / 2;
            if (span < 0.9 || !L.inPoly(m, o.pts)) continue;
            const turn = rnd(), arms = span > 2 ? 8 : 6, d = Math.min(span * 0.92, 3.2);
            for (let i = 0; i < arms; i++) { const a = turn + i / arms * Math.PI * 2, e = [m[0] + Math.cos(a) * d, m[1] + Math.sin(a) * d]; if (L.inPoly(e, o.pts)) bunting(m, e, 0.24, i); }
            out.flagA += circ(m, 0.13); out.flagB += circ(m, 0.07);
            take(m, 0.6);
          }
          spots(rnd, about([1, 2, 4][n]), 0.85, 'open').forEach((p) => marquee(p, 0.72, rnd() * 6));
          along([4.2, 2.6, 1.7][n], rnd).forEach((x, i) => bunting(on(x, -0.06, -0.82), on(x, 0.06, 0.82), 0.27, i));
          along(1.1, rnd).forEach((x, i) => { if (x.roll < [0.3, 0.6, 0.9][n]) out.lamp += circ(on(x, 0, i % 2 ? 0.5 : -0.5), 0.07); });
          for (const p of spots(rnd, about([6, 14, 26][n]), 0.3, 'open')) stall(p, rnd() * Math.PI, 1.15);
        },
        rebuilding(n, rnd) {
          const roll = new Map(homes.map((o) => [o, rnd()])), list = some([0.16, 0.36, 0.62][n], (o) => roll.get(o));
          list.forEach((o, i) => { const k = i % 5; if (k < 2) frame(o); else if (k < 4) fresh(o); if (k !== 2) scaffold(o); });
          // (timber, stacked where there's room)
          for (const p of spots(rnd, about([6, 16, 30][n]), 0.26, 'in')) { const o = { at: p, ang: rnd() * 3.1 }; for (const y of [-0.1, -0.03, 0.04, 0.11]) out.scaffold += path([on(o, -0.24, y), on(o, 0.24, y)]); }
        },
        abandoned(n, rnd) {
          wash('fade', 2);
          for (const o of some([0.2, 0.5, 0.82][n], () => rnd())) (rnd() < 0.55 ? ruin : holed)(o, rnd);
          // Bushes, a few together, over whatever was there.
          for (let i = 0; i < Math.round(r * r * [0.14, 0.34, 0.66][n]); i++) {
            const a = rnd() * 6.3, d = Math.sqrt(rnd()) * r * 1.15, p = [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d], s = 0.12 + rnd() * rnd() * 0.2, many = 1 + Math.floor(rnd() * 5);
            if (town.off(p) > 0.5 || town.wet(p)) continue;
            for (let j = 0; j < many; j++) { const b = rnd() * 6.3, e = j ? s * (1 + rnd() * 1.4) : 0; bush([p[0] + Math.cos(b) * e, p[1] + Math.sin(b) * e, s * (0.7 + rnd() * 0.6)]); }
          }
          for (const x of along(1.1, rnd)) if (x.roll < [0.12, 0.32, 0.6][n]) { const p = on(x, 0, (x.roll * 97 % 1 - 0.5) * 0.7); bush([p[0], p[1], 0.09 + (x.roll * 31 % 1) * 0.09]); }
        },
        cursed(n, rnd) {
          wash('curse', 3.4);
          for (const p of spots(rnd, about([10, 22, 40][n]), 0.3, 'open').concat(spots(rnd, about([10, 20, 34][n]), 0.3, 'out'), spots(rnd, about([5, 12, 22][n]), 0.26, 'in'))) bare(p, rnd);
          for (const o of some([0.05, 0.13, 0.28][n], () => rnd())) { const p = on(o, (rnd() - 0.5) * o.w * 0.5, (rnd() - 0.5) * o.d * 0.4); out.halo += circ(p, 0.3); out.glow += circ(p, 0.085); }
          for (let i = 0; i < about([5, 11, 20][n]); i++) { let p = near(rnd, 0.15 + rnd() * 0.8), a = rnd() * 6.3; const pts = [p]; for (let j = 0; j < 8; j++) { a += (rnd() - 0.5) * 1.5; p = [p[0] + Math.cos(a) * (0.35 + rnd() * 0.5), p[1] + Math.sin(a) * (0.35 + rnd() * 0.5)]; pts.push(p); if (j === 2 || j === 5) { const b = a + (rnd() < 0.5 ? 1 : -1) * 0.9; put('crack', [p, [p[0] + Math.cos(b) * 0.4, p[1] + Math.sin(b) * 0.4]], false); } } if (!pts.some(town.wet)) put('crack', pts, false); }
        }
      };
      // (always in this order, however they were added: the water first, so that nobody camps in it)
      for (const id of Object.keys(DOES)) for (const m of mods) if (m.id === id) DOES[id]((m.much || 2) - 1, L.rng(L.hash(town.id + '~' + id)));
      out.flooded = under;
      return out;
    }
    return { LOW, TOP, scars };
  };
});
