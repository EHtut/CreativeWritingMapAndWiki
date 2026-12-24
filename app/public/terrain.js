/*
  Writing Planning Tool: land the map grows itself.

  Plain functions that neither save nor draw anything, for the map page (window.Terrain), the
  Claude connector (connector.js) and the tests in app/tests (through require()). world() grows
  a whole world's land from a seed, and grow() grows one sketched land into a real-looking one.
  Both answer with ordinary shapes for the map (lands, lakes, rivers, mountains, forests and
  marshes, as map.json keeps them but without ids), which atlas.js inks like any other: they can
  be named, linked to the wiki, inked again or erased. poles() grows the land at a globe's poles.
  worldSwap(), polesSwap(), landSwap() and sketchSwap() work out what growing changes on the map,
  as a swap to send to the server.

  How the ground is made: a grid of heights over the world's map. On a globe it's the whole map,
  each height worked out where its point lies on the sphere (so land runs on round the back and
  over the poles without a seam); on a flat earth or floating islands, the middle of the plate.
  - Tectonic plates: a dozen or two, each cell going to the nearest plate's seed by a wavering
    distance (so plates have ragged edges). Some plates carry continents and the rest are sea
    floor. Where plates push together the ground rises: mountains where continents meet, a
    coastal range where the sea floor slides under a continent, a chain of islands where sea
    floor meets sea floor. Where they pull apart, a rift. Noise at many scales (fractal noise)
    over it all gives coasts their bays, headlands and islands.
  - Sea level is set so the land is as much of the world as asked for. On a globe, the world is
    turned so its map's edges fall in open sea, and land keeps clear of the poles (where a flat
    map stretches it).
  - Then: coasts are traced round the land (marching squares); mountain ranges along the ridges;
    rivers downhill to the sea, each with its few biggest branches (every hollow is filled
    first, so water always finds a way out, winding across the flats; only the deepest few
    hollows stay as lakes); and forests and marshes where it's warm and wet enough (wet by the
    equator and the middle latitudes, dry between and inland).

  A sketched land grows the same way, its heights set by how far inside the sketch each point is
  (with the noise and a few small plates for mountains), so the coast follows the sketch with
  bays, headlands and islands off it.

  The same seed always grows the same land.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./atlas.js'), require('./space.js'));
  else root.Terrain = factory(root.Atlas, root.Space);
})(typeof self !== 'undefined' ? self : this, function (A, S) {
  const L = A.lib, { noise3, fbm, blur, fillRing, distance, contours, simplify } = L;
  const TAU = Math.PI * 2;
  const DI = [-1, 0, 1, -1, 1, -1, 0, 1], DJ = [-1, -1, -1, 0, 0, 1, 1, 1];

  /* ---------- On a grid ---------- */

  // The lowest first: a binary heap of grid points by value.
  function heap(cap) {
    const key = new Int32Array(cap), val = new Float64Array(cap);
    let n = 0;
    return {
      size: () => n,
      push(k, v) {
        let i = n++;
        while (i > 0) { const p = (i - 1) >> 1; if (val[p] <= v) break; key[i] = key[p]; val[i] = val[p]; i = p; }
        key[i] = k; val[i] = v;
      },
      pop() {
        const top = key[0], k = key[--n], v = val[n];
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= n) break;
          if (c + 1 < n && val[c + 1] < val[c]) c++;
          if (val[c] >= v) break;
          key[i] = key[c]; val[i] = val[c]; i = c;
        }
        key[i] = k; val[i] = v;
        return top;
      }
    };
  }

  const lengthOf = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += L.dist(pts[i - 1], pts[i]); return s; };
  // A shape as the map saves it (never more points than the map takes in one shape).
  function shape(kind, pts, amount) {
    for (let eps = 1; pts.length > 4500; eps *= 1.6) pts = simplify(pts, eps, kind !== 'river' && kind !== 'mountains');
    return { kind, pts: A.round(pts), amount: L.f2(amount) };
  }

  /* ---------- Tectonic plates ---------- */

  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // n plates: seeds spread over the sphere (globe) or a disc spread across, each with a drift.
  function makePlates(rnd, n, globe, spread) {
    const list = [];
    for (let i = 0; i < n; i++) {
      let best = null, bd = -1;
      for (let tr = 0; tr < 10; tr++) {
        let p;
        if (globe) { const z = rnd() * 2 - 1, a = rnd() * TAU, s = Math.sqrt(1 - z * z); p = [s * Math.cos(a), z, s * Math.sin(a)]; }
        else { const a = rnd() * TAU, r = spread * Math.sqrt(rnd()); p = [Math.cos(a) * r, Math.sin(a) * r, 0]; }
        let d = Infinity;
        for (const q of list) d = Math.min(d, Math.hypot(p[0] - q.p[0], p[1] - q.p[1], p[2] - q.p[2]));
        if (d > bd) { bd = d; best = p; }
      }
      let v = [rnd() - 0.5, rnd() - 0.5, globe ? rnd() - 0.5 : 0];
      if (globe) { const t = dot3(v, best); v = [v[0] - best[0] * t, v[1] - best[1] * t, v[2] - best[2] * t]; }
      const vl = Math.hypot(v[0], v[1], v[2]) || 1, sp = 0.3 + rnd() * 0.7;
      list.push({ p: best, v: [v[0] / vl * sp, v[1] / vl * sp, v[2] / vl * sp], cont: false, area: 0 });
    }
    return list;
  }
  // How hard plates a and b push together along the line between them (below 0: pulling apart).
  function pushOf(P, a, b) {
    const pa = P[a].p, pb = P[b].p, d = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], l = Math.hypot(d[0], d[1], d[2]) || 1;
    const va = P[a].v, vb = P[b].v;
    return L.clamp(((va[0] - vb[0]) * d[0] + (va[1] - vb[1]) * d[1] + (va[2] - vb[2]) * d[2]) / l / 1.1, -1, 1);
  }
  const bell = (x, w) => Math.exp(-(x * x) / (w * w));
  // How the ground rises (or sinks) near the edge between plate a (the one a point is on) and
  // plate b, bd from it, pushing together by c. s scales the widths.
  function uplift(P, a, b, bd, c, s) {
    const A1 = P[a].cont, B1 = P[b].cont;
    if (c > 0) {
      if (A1 && B1) return c * 0.8 * bell(bd, 0.075 * s);                     // continents meet: high mountains
      if (A1) return c * 0.85 * bell(bd - 0.05 * s, 0.045 * s);                // the sea floor slides under: a coastal range
      if (B1) return -c * 0.3 * bell(bd, 0.03 * s);                            // and the trench off that coast
      return a < b ? c * 0.6 * bell(bd - 0.035 * s, 0.03 * s) : 0;             // sea floor meets sea floor: a chain of islands
    }
    if (A1 && B1) return c * 0.42 * bell(bd, 0.04 * s);                        // a rift
    return -c * 0.12 * bell(bd, 0.05 * s);                                     // a ridge on the sea floor
  }

  // The height of the ground at a point: the plate it's on (continent or sea floor, blending into
  // the next near their edge), what their meeting raises, and noise at many sizes for the bays,
  // headlands, inland seas and islands. p is where the point is (on the unit sphere, or on a disc
  // world's plate over its radius) and q where the plates take it to be (p wavered).
  function groundAt(P, H, a, b, bd, px, py, pz, qx, qy, qz) {
    let c = H.push.get(a * 64 + b);
    if (c === undefined) { c = pushOf(P, a, b); H.push.set(a * 64 + b, c); }
    const ha = P[a].cont ? 0.5 : -0.5, hb = P[b].cont ? 0.5 : -0.5, t = 0.5 * (1 - L.smooth(0, H.edge, bd));
    const lo = fbm(H.N, qx * 1.25 + 3.3, qy * 1.25, qz * 1.25, 8, 0.56), hi = fbm(H.Nd, px * 6, py * 6, pz * 6, 3);
    let up = uplift(P, a, b, bd, c, 1);
    // chains of islands, not walls: broken up where the noise is low
    if (up > 0 && !P[a].cont && !P[b].cont) up *= L.smooth(-0.05, 0.3, hi + 0.6 * lo);
    H.up = Math.max(0, up);
    return H.wB * (ha * (1 - t) + hb * t) + H.wL * lo + up * (0.7 + 0.6 * (hi + 0.5)) + 0.06 * hi;
  }
  const heights = (N, Nd, parts) => ({ N, Nd, wB: L.lerp(0.5, 0.3, parts), wL: L.lerp(0.75, 0.95, parts), edge: 0.3, push: new Map() });
  // Where the plates take a point: wavered at a few sizes.
  function waver(Nw, px, py, pz, amp) {
    return [px + amp * fbm(Nw, px * 1.6, py * 1.6, pz * 1.6, 3), py + amp * fbm(Nw, px * 1.6 + 31.4, py * 1.6, pz * 1.6, 3), pz + amp * fbm(Nw, px * 1.6, py * 1.6 + 47.2, pz * 1.6, 3)];
  }

  /* ---------- Whole worlds ---------- */

  // A whole world's land, grown from a seed: { shapes, land } (shapes as the map saves them, but
  // without ids; land is how much of the world came out as land). o: { form (globe, flat or
  // islands), seed, land (0 to 1, little to a lot), parts (0 to 1, one great continent to many
  // islands), fill (rivers, lakes, mountains, forests and marshes too; on unless false), keep
  // (rings of land already on the map: the new land keeps clear of them) }.
  function world(o) {
    const form = o.form === 'flat' || o.form === 'islands' ? o.form : 'globe', seed = o.seed >>> 0;
    const want = L.lerp(0.12, 0.62, L.clamp(o.land == null ? 0.4 : o.land, 0, 1));
    const parts = L.clamp(o.parts == null ? 0.4 : o.parts, 0, 1);
    const G = form === 'globe' ? globeGround(seed, want, parts) : form === 'flat' ? flatGround(seed, want, parts) : isleGround(seed, want, parts);
    if (o.keep && o.keep.length) keepClear(G, o.keep);
    if (G.sea == null) G.sea = seaLevel(G, want);
    if (G.seam) {
      // nothing on the map's edges, where they meet round the back
      for (let j = 0; j < G.ny; j++) for (const i of [0, 1, 2, G.nx - 3, G.nx - 2, G.nx - 1]) G.E[j * G.nx + i] = Math.min(G.E[j * G.nx + i], G.sea - 0.02);
    }
    if (G.kept) openKept(G);
    let lw = 0, aw = 0;
    for (let k = 0; k < G.n; k++) { if (!G.wt[k]) continue; aw += G.wt[k]; if (G.E[k] > G.sea) lw += G.wt[k]; }
    const shapes = extract(G, o.fill !== false, rngFor(seed, 'shapes'));
    return { shapes, land: aw ? lw / aw : 0 };
  }
  const rngFor = (seed, what) => L.rng(L.hash(seed + '|' + what));

  // The height of sea level that leaves want of the world (by area) as land.
  function seaLevel(G, want) {
    const idx = [];
    let total = 0;
    for (let k = 0; k < G.n; k++) if (G.wt[k] > 0) { idx.push(k); total += G.wt[k]; }
    idx.sort((p, q) => G.E[q] - G.E[p]);
    let acc = 0;
    for (const k of idx) { acc += G.wt[k]; if (acc >= want * total) return G.E[k]; }
    return G.E[idx[idx.length - 1]];
  }

  // Land already on the map (and a little round it) stays sea in what's grown.
  function keepClear(G, rings) {
    const m = new Uint8Array(G.n);
    for (const r of rings) if (r && r.length > 2) fillRing(r, G, m);
    const D = distance(m, G.nx, G.ny), pad = 3.5;
    G.kept = new Uint8Array(G.n);
    for (let k = 0; k < G.n; k++) {
      if (m[k] || D[k] <= pad) { G.E[k] = -2; G.wt[k] = 0; G.kept[k] = 1; }
    }
  }

  // Land already on the map looks out on the open sea: where what's grown closes round it, a
  // strait is cut through to the ocean (so the sea round it isn't taken for a lake).
  function openKept(G) {
    const { nx, ny, n, E, sea, kept } = G;
    const step4 = (c, fn) => {
      const i = c % nx, j = (c - i) / nx;
      if (i > 0) fn(c - 1);
      if (i < nx - 1) fn(c + 1);
      if (j > 0) fn(c - nx);
      if (j < ny - 1) fn(c + nx);
    };
    for (let round = 0; round < 12; round++) {
      const open = new Uint8Array(n), q = [];
      for (let k = 0; k < n; k++) {
        const i = k % nx, j = (k - i) / nx;
        if ((i === 0 || j === 0 || i === nx - 1 || j === ny - 1) && E[k] <= sea) { open[k] = 1; q.push(k); }
      }
      for (let h = 0; h < q.length; h++) step4(q[h], (m) => { if (!open[m] && E[m] <= sea) { open[m] = 1; q.push(m); } });
      let start = -1;
      for (let k = 0; k < n && start < 0; k++) if (kept[k] && !open[k]) start = k;
      if (start < 0) return;
      // The shortest way across the land from the open sea to it.
      const from = new Int32Array(n).fill(-1), seen = new Uint8Array(n), r = [];
      for (let k = 0; k < n; k++) if (open[k]) { seen[k] = 1; r.push(k); }
      for (let h = 0; h < r.length && !seen[start]; h++) step4(r[h], (m) => { if (!seen[m]) { seen[m] = 1; from[m] = r[h]; r.push(m); } });
      for (let c = start; c >= 0 && !open[c]; c = from[c]) {
        const cut = (m) => { if (E[m] > sea) E[m] = sea - 0.03; };
        cut(c);
        step4(c, cut);
      }
    }
  }

  // The ground of a globe: its whole map, 480 by 241 points. The world is first grown coarsely
  // to find the line of longitude with the least land on it, then turned to put that line on
  // the map's edges.
  function globeGround(seed, want, parts) {
    const rnd = rngFor(seed, 'plates'), n = Math.round(L.lerp(9, 24, parts));
    const P = makePlates(rnd, n, true, 0);
    const N = noise3(L.hash(seed + '|ground')), Nw = noise3(L.hash(seed + '|warp')), Nd = noise3(L.hash(seed + '|detail'));
    const focus = P[Math.floor(rnd() * n)].p;
    for (const pl of P) pl.score = (1 - parts) * dot3(pl.p, focus) * 1.4 + parts * rnd() * 1.4 + rnd() * 0.35;
    const coarse = sphereGrid(P, N, Nw, Nd, 120, 61, 0, parts, null);
    // Continents on the plates nearest the focus (one great landmass) or scattered (many).
    let total = 0;
    for (const pl of P) total += pl.area;
    let got = 0;
    for (const pl of P.slice().sort((p, q) => q.score - p.score)) { if (got >= want * 1.08 * total) break; pl.cont = true; got += pl.area; }
    sphereGrid(P, N, Nw, Nd, 120, 61, 0, parts, coarse);
    const sea = seaLevel(coarse, want);
    // The line of longitude crossing the least land (counting a few either side).
    const col = new Float64Array(coarse.nx);
    for (let j = 0; j < coarse.ny; j++) for (let i = 0; i < coarse.nx; i++) { const k = j * coarse.nx + i; if (coarse.E[k] > sea) col[i] += coarse.wt[k]; }
    let best = 0, bv = Infinity;
    for (let i = 0; i < coarse.nx; i++) {
      let s = 0;
      for (let d = -3; d <= 3; d++) s += col[(i + d + coarse.nx) % coarse.nx] * (4 - Math.abs(d));
      if (s < bv) { bv = s; best = i; }
    }
    const G = sphereGrid(P, N, Nw, Nd, 480, 241, best / coarse.nx * TAU, parts, null);
    sphereGrid(P, N, Nw, Nd, 480, 241, best / coarse.nx * TAU, parts, G);
    G.seam = true;
    return G;
  }

  // Heights on a grid over a globe's whole map (nx by ny points, the world turned by rot round
  // its axis). Given a grid already worked out (again), it only works out the heights, now that
  // the plates know which carry continents; otherwise it also counts each plate's area.
  function sphereGrid(P, N, Nw, Nd, nx, ny, rot, parts, again) {
    const B = S.GLOBE, step = (B.x1 - B.x0) / nx, n = nx * ny;
    const G = again || { x0: B.x0, y0: B.y0, nx, ny, step, n, E: new Float32Array(n), U: new Float32Array(n), wt: new Float32Array(n), lat: new Float32Array(n), pos: new Float32Array(n * 3), plate: new Int16Array(n), plate2: new Int16Array(n), bd: new Float32Array(n), warp: new Float32Array(n * 3), globe: true };
    const ystep = (B.y1 - B.y0) / (ny - 1);
    if (!again) {
      for (let j = 0; j < ny; j++) {
        const lat = (S.CY - (B.y0 + j * ystep)) / S.R, cl = Math.cos(lat), sl = Math.sin(lat);
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i, lon = (B.x0 + i * step - S.CX) / S.R + rot;
          const px = cl * Math.sin(lon), py = sl, pz = cl * Math.cos(lon);
          G.pos[k * 3] = px; G.pos[k * 3 + 1] = py; G.pos[k * 3 + 2] = pz;
          G.lat[k] = lat;
          G.wt[k] = Math.max(0, cl) + 1e-4;
          // the wavering position plates go by
          let [qx, qy, qz] = waver(Nw, px, py, pz, 0.42);
          const ql = Math.hypot(qx, qy, qz) || 1;
          qx /= ql; qy /= ql; qz /= ql;
          G.warp[k * 3] = qx; G.warp[k * 3 + 1] = qy; G.warp[k * 3 + 2] = qz;
          let d1 = -2, d2 = -2, p1 = 0, p2 = 0;
          for (let q = 0; q < P.length; q++) {
            const s = P[q].p, d = qx * s[0] + qy * s[1] + qz * s[2];
            if (d > d1) { d2 = d1; p2 = p1; d1 = d; p1 = q; } else if (d > d2) { d2 = d; p2 = q; }
          }
          G.plate[k] = p1; G.plate2[k] = p2;
          G.bd[k] = (Math.acos(L.clamp(d2, -1, 1)) - Math.acos(L.clamp(d1, -1, 1))) / 2;
          P[p1].area += G.wt[k];
        }
      }
      // A coarse first look only needs the plates and their areas.
      return G;
    }
    // Real heights, now the continents are known.
    const H = heights(N, Nd, parts);
    for (let k = 0; k < n; k++) {
      const e = groundAt(P, H, G.plate[k], G.plate2[k], G.bd[k], G.pos[k * 3], G.pos[k * 3 + 1], G.pos[k * 3 + 2], G.warp[k * 3], G.warp[k * 3 + 1], G.warp[k * 3 + 2]);
      G.E[k] = e - 1.4 * L.smooth(1.0, 1.32, Math.abs(G.lat[k])); // keep clear of the poles
      G.U[k] = H.up;
    }
    return G;
  }

  // The ground of a flat earth: the middle of the plate, 281 by 281 points 4 units apart, with
  // land kept within 540 units of the middle (beyond is the sea running to the rim).
  function flatGround(seed, want, parts) {
    const G = discGrid(), rnd = rngFor(seed, 'plates'), n = Math.round(L.lerp(7, 18, parts));
    const P = makePlates(rnd, n, false, 1.55);
    const N = noise3(L.hash(seed + '|ground')), Nw = noise3(L.hash(seed + '|warp')), Nd = noise3(L.hash(seed + '|detail'));
    const focus = P[Math.floor(rnd() * n)].p;
    for (const pl of P) pl.score = -(1 - parts) * Math.hypot(pl.p[0] - focus[0] * 0.5, pl.p[1] - focus[1] * 0.5) + parts * rnd() * 1.5 + rnd() * 0.3;
    for (let k = 0; k < G.n; k++) {
      const px = G.pos[k * 3], py = G.pos[k * 3 + 1];
      const [qx, qy] = waver(Nw, px, py, 3.1, 0.4);
      G.warp[k * 3] = qx; G.warp[k * 3 + 1] = qy;
      let d1 = Infinity, d2 = Infinity, p1 = 0, p2 = 0;
      for (let q = 0; q < P.length; q++) {
        const d = Math.hypot(qx - P[q].p[0], qy - P[q].p[1]);
        if (d < d1) { d2 = d1; p2 = p1; d1 = d; p1 = q; } else if (d < d2) { d2 = d; p2 = q; }
      }
      G.plate[k] = p1; G.plate2[k] = p2; G.bd[k] = (d2 - d1) / 2;
      if (G.wt[k]) P[p1].area += 1;
    }
    let total = 0;
    for (const pl of P) total += pl.area;
    let got = 0;
    for (const pl of P.slice().sort((p, q) => q.score - p.score)) { if (got >= want * 1.08 * total) break; pl.cont = true; got += pl.area; }
    const H = heights(N, Nd, parts);
    for (let k = 0; k < G.n; k++) {
      const e = groundAt(P, H, G.plate[k], G.plate2[k], G.bd[k], G.pos[k * 3], G.pos[k * 3 + 1], 2.9, G.warp[k * 3], G.warp[k * 3 + 1], 7.7);
      G.E[k] = e - 1.6 * L.smooth(420, 545, G.r[k]); // the sea runs to the rim
      G.U[k] = H.up;
    }
    return G;
  }

  // A grid over the middle of a disc world's plate, out to its rim's reach in the map.
  function discGrid() {
    const nx = 281, ny = 281, step = 4, x0 = S.CX - 560, y0 = S.CY - 560, n = nx * ny;
    const G = { x0, y0, nx, ny, step, n, E: new Float32Array(n), U: new Float32Array(n), wt: new Float32Array(n), lat: null, r: new Float32Array(n), pos: new Float32Array(n * 3), plate: new Int16Array(n), plate2: new Int16Array(n), bd: new Float32Array(n), warp: new Float32Array(n * 3), globe: false };
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i, x = x0 + i * step, y = y0 + j * step;
        G.pos[k * 3] = (x - S.CX) / S.R; G.pos[k * 3 + 1] = (y - S.CY) / S.R; G.pos[k * 3 + 2] = 0;
        G.r[k] = Math.hypot(x - S.CX, y - S.CY);
        G.wt[k] = G.r[k] < 545 ? 1 : 0;
      }
    }
    return G;
  }

  // Floating islands: a few to a dozen islands in the sky, a big one or two and the rest
  // smaller, each a hill of ground worn ragged by the noise.
  function isleGround(seed, want, parts) {
    const G = discGrid(), rnd = rngFor(seed, 'isles'), count = Math.round(L.lerp(4, 12, parts) + rnd() * 2);
    const N = noise3(L.hash(seed + '|ground')), Nw = noise3(L.hash(seed + '|warp')), Nd = noise3(L.hash(seed + '|detail'));
    const isles = [];
    for (let i = 0; i < count; i++) isles.push({ s: i === 0 ? 1 : i < 3 && parts < 0.5 ? 0.75 : 0.3 + rnd() * 0.5 });
    // As big as asked for in all (an island covers about two thirds of its circle), each kept apart.
    let sum = 0;
    for (const is of isles) sum += is.s * is.s;
    const scale = Math.sqrt(want * 545 * 545 * 1.55 / sum);
    for (const is of isles) {
      is.r = L.clamp(is.s * scale, 34, 300);
      let best = null, bd = -Infinity;
      for (let t = 0; t < 40; t++) {
        const a = rnd() * TAU, d = (470 - is.r * 0.6) * Math.sqrt(rnd()), c = [S.CX + Math.cos(a) * d, S.CY + Math.sin(a) * d];
        let gap = Infinity;
        for (const o of isles) if (o.c) gap = Math.min(gap, L.dist(c, o.c) - o.r - is.r);
        if (gap > bd) { bd = gap; best = c; }
      }
      is.c = best;
    }
    for (let k = 0; k < G.n; k++) {
      const px = G.pos[k * 3], py = G.pos[k * 3 + 1];
      const x = S.CX + px * S.R + 60 * fbm(Nw, px * 2.4, py * 2.4, 1.3, 3), y = S.CY + py * S.R + 60 * fbm(Nw, px * 2.4 + 19.1, py * 2.4, 1.3, 3);
      let f = -1;
      for (const is of isles) f = Math.max(f, 1 - L.dist([x, y], is.c) / is.r);
      const hi = fbm(Nd, px * 6, py * 6, 4.4, 6, 0.56), lo = fbm(N, px * 2.4, py * 2.4, 8.8, 3);
      const rg = f > 0 ? 0.35 * Math.max(0, 1 - Math.abs(fbm(N, px * 2.2, py * 2.2, 1.9, 3)) * 4) * f : 0;
      G.E[k] = f * 0.9 + 0.3 * hi + 0.12 * lo + rg - 1.6 * L.smooth(470, 540, G.r[k]);
      G.U[k] = rg;
    }
    G.isles = true;
    return G;
  }

  /* ---------- A sketched land, grown ---------- */

  // One sketched land grown into a real-looking one: { coast, isles, shapes }: its new outline,
  // the islands off it (outlines), and what's on them (lakes, rivers, mountains, forests and
  // marshes, as the map saves them). o: { seed, wild (0 to 1: how far the coast wanders from the
  // sketch), fill (on unless false), keep (other lands' rings, which islands keep clear of) }.
  function grow(sketch, o) {
    const ring = sketch.map((p) => [p[0], p[1]]), bb = L.bbox(ring), w = bb[2] - bb[0], h = bb[3] - bb[1];
    const area = Math.abs(L.area(ring)), r = Math.max(2, Math.sqrt(area / Math.PI));
    const seed = o.seed >>> 0, rnd = rngFor(seed, 'grow'), wild = L.clamp(o.wild == null ? 0.5 : o.wild, 0, 1);
    const margin = Math.max(w, h) * 0.16 + r * 0.3 + 2, span = Math.max(w, h) + 2 * margin, step = span / 199;
    const nx = Math.ceil((w + 2 * margin) / step) + 1, ny = Math.ceil((h + 2 * margin) / step) + 1, n = nx * ny;
    const G = { x0: bb[0] - margin, y0: bb[1] - margin, nx, ny, step, n, E: new Float32Array(n), U: new Float32Array(n), wt: new Float32Array(n).fill(1), lat: null, pos: new Float32Array(n * 3), globe: false, sea: 0 };
    const inside = fillRing(ring, G, new Uint8Array(n)), D = distance(inside, nx, ny);
    const N = noise3(L.hash(seed + '|ground')), Nw = noise3(L.hash(seed + '|warp')), Nd = noise3(L.hash(seed + '|detail'));
    // A few small plates inside it, for its mountains.
    const c0 = L.centroid(ring), P = [];
    for (let t = 0; P.length < 2 + Math.floor(rnd() * 3) && t < 200; t++) {
      const p = [bb[0] + rnd() * w, bb[1] + rnd() * h];
      if (L.inPoly(p, ring)) P.push({ p: [(p[0] - c0[0]) / r, (p[1] - c0[1]) / r, 0], v: [rnd() - 0.5, rnd() - 0.5, 0], cont: true });
    }
    // The coast: the sketch's own line, made ragged by noise finer than the sketch (so it keeps
    // its shape) but strong enough for bays, capes and islands off the shore.
    const A1 = L.lerp(0.3, 0.9, wild), oz = rnd() * 100;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i, x = G.x0 + i * step, y = G.y0 + j * step, px = (x - c0[0]) / r, py = (y - c0[1]) / r;
        G.pos[k * 3] = px * 0.8; G.pos[k * 3 + 1] = py * 0.8; G.pos[k * 3 + 2] = oz;
        const sd = (inside[k] ? 1 : -1) * D[k] * step / r;
        const qx = px + 0.3 * Nw(px, py, oz), qy = py + 0.3 * Nw(px + 31.4, py, oz);
        let e = 0.55 * L.clamp(sd / 0.32, -1.3, 1) + A1 * fbm(N, qx * 3.2, qy * 3.2, oz, 6, 0.55) + 0.08 * fbm(Nd, px * 7, py * 7, oz, 3);
        if (P.length > 1) {
          let d1 = Infinity, d2 = Infinity, p1 = 0, p2 = 0;
          for (let q = 0; q < P.length; q++) {
            const d = Math.hypot(qx - P[q].p[0], qy - P[q].p[1]);
            if (d < d1) { d2 = d1; p2 = p1; d1 = d; p1 = q; } else if (d < d2) { d2 = d; p2 = q; }
          }
          const c = Math.max(-0.3, pushOf(P, p1, p2)), up = uplift(P, p1, p2, (d2 - d1) / 2, c, 2.2) * L.smooth(0, 0.3, sd);
          e += up;
          G.U[k] = Math.max(0, up);
        }
        const rg = 0.28 * Math.max(0, 1 - Math.abs(fbm(N, px * 1.4 + 9.1, py * 1.4, oz, 2)) * 3.2) * L.smooth(0.05, 0.4, sd);
        e += rg;
        G.U[k] += rg;
        // keep it all inside the grid
        const edge = Math.min(i, j, nx - 1 - i, ny - 1 - j);
        if (edge < 3) e = Math.min(e, -0.2);
        G.E[k] = e;
      }
    }
    const others = (o.keep || []).filter((q) => q && q.length > 2);
    const shapes = extract(G, o.fill !== false, rngFor(seed, 'shapes'), r);
    const lands = shapes.filter((x) => x.kind === 'land').sort((p, q) => Math.abs(L.area(q.pts)) - Math.abs(L.area(p.pts)));
    if (!lands.length) return { coast: ring, isles: [], shapes: [] };
    const coast = lands[0].pts;
    const isles = lands.slice(1).map((x) => x.pts).filter((pts) => !others.some((q) => pts.some((p) => L.inPoly(p, q)) || q.some((p) => L.inPoly(p, pts))));
    return { coast, isles, shapes: shapes.filter((x) => x.kind !== 'land') };
  }

  // The land at a globe's poles: a cap over each (or over the one in which: 'north' or 'south'),
  // right round the world, with capes, bays and islands along its coast. reach is about how far
  // from the pole it comes, in degrees (one of the two comes further than the other), and keep the
  // outlines of the lands that are there already: the new ones stay clear of those, but for any
  // that lie on the pole themselves. Gives lands, as world() does.
  function poles(o) {
    const seed = o.seed >>> 0, rnd = rngFor(seed, 'poles'), B = S.GLOBE, lean = 0.1 + rnd() * 0.18, out = [];
    for (const south of [false, true]) {
      if (o.which === (south ? 'north' : 'south')) continue;
      const deep = L.clamp(o.reach == null ? 14 : o.reach, 4, 50) * Math.PI / 180 * S.R * (south ? 1 + lean : 1 - lean);
      const nx = Math.ceil((B.x1 - B.x0) / L.clamp(deep / 20, 2.5, 6)) + 1, step = (B.x1 - B.x0) / (nx - 1), ny = Math.ceil(deep * 2.1 / step), y0 = south ? B.y1 - (ny - 1) * step : B.y0, G = { x0: B.x0, y0, nx, ny, step };
      const N = noise3(L.hash(seed + (south ? '|south' : '|north'))), E = new Float32Array(nx * ny);
      // What it keeps clear of, and how far off that is.
      const there = (o.keep || []).filter((r) => { const b = L.bbox(r); return b[1] < y0 + ny * step && b[3] > y0 && b[1] > B.y0 + 30 && b[3] < B.y1 - 30; }), taken = new Uint8Array(nx * ny);
      for (const r of there) fillRing(r, G, taken);
      const far = there.length ? distance(taken, nx, ny) : null;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, off = (south ? ny - 1 - j : j) * step, [a, b, c] = S.toSphere(B.x0 + i * step, y0 + j * step);
        let e = L.clamp((deep - off) / deep, -1, 0.7) + 0.62 * fbm(N, a * 4.2, b * 4.2, c * 4.2, 6, 0.55);
        if (far) e = Math.min(e, taken[k] ? -1 : (far[k] * step - 14) / 14);
        E[k] = off > (ny - 3) * step ? -1 : e;
      }
      const rings = contours(E, G, 0).filter(([, a]) => a > 40).sort((p, q) => q[1] - p[1]).slice(0, 24);
      for (const [pts] of rings) {
        const line = simplify(pts, step * 0.25, true).map((p) => [L.clamp(p[0], B.x0, B.x1), L.clamp(p[1], B.y0, B.y1)]);
        // (with points all along its straight edges too, so that they stay straight when it's inked)
        const even = line.flatMap((p, i) => { const q = line[(i + 1) % line.length], n = Math.ceil(L.dist(p, q) / 40); return Array.from({ length: n || 1 }, (_, k) => [L.lerp(p[0], q[0], k / (n || 1)), L.lerp(p[1], q[1], k / (n || 1))]); });
        if (line.length > 3) out.push(shape('land', even, 0.35));
      }
    }
    return out;
  }

  /* ---------- From the ground to the map ---------- */

  // The shapes on a grid of heights G (with G.sea its sea level): the lands, then, with fill,
  // lakes, rivers, mountains, forests and marshes. size is how big the land is, to set how
  // small a piece is still worth keeping (the world's own size when not given).
  function extract(G, fill, rnd, size) {
    const { nx, ny, n, step, E, sea } = G, out = [];
    const small = size ? Math.max(step * step * 2, size * size * 0.0012) : 16;
    // Seas cut off inside the land: the biggest few stay (as lakes), the rest is low ground.
    {
      const open = new Uint8Array(n), q = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if ((i === 0 || j === 0 || i === nx - 1 || j === ny - 1) && E[k] <= sea) { open[k] = 1; q.push(k); }
      }
      // (sea joined only corner to corner isn't joined: the coasts are traced that way too)
      const spread = (list, mark) => {
        for (let h = 0; h < list.length; h++) {
          const c = list[h], i = c % nx, j = (c - i) / nx;
          for (const m of [i > 0 ? c - 1 : -1, i < nx - 1 ? c + 1 : -1, j > 0 ? c - nx : -1, j < ny - 1 ? c + nx : -1]) {
            if (m >= 0 && !mark[m] && E[m] <= sea) { mark[m] = 1; list.push(m); }
          }
        }
        return list;
      };
      spread(q, open);
      const seas = [];
      for (let k = 0; k < n; k++) {
        if (open[k] || E[k] > sea) continue;
        open[k] = 1;
        seas.push(spread([k], open));
      }
      seas.sort((p, q2) => q2.length - p.length);
      const keepN = 1, big = size ? 120 : 600;
      seas.forEach((cells, i) => { if (i >= keepN || cells.length < big) for (const c of cells) E[c] = sea + 1e-4 * (1 + (c % 7)); });
    }
    // Coasts, and the seas left inside the land (as lakes).
    const rings = contours(E, G, sea), holes = [];
    const lands = [];
    for (const [pts, a] of rings) {
      if (a > 0 && a >= small) lands.push({ pts, a });
      else if (a < 0 && -a >= small * 4) holes.push(pts);
    }
    lands.sort((p, q) => q.a - p.a);
    const keptLands = lands.slice(0, 160).filter((l) => !holes.some((hp) => L.inPoly(l.pts[0], hp)));
    for (const l of keptLands) { const pts = simplify(l.pts, step * 0.3, true); if (pts.length > 3) out.push(shape('land', pts, 0.35)); }
    for (const hp of holes) { const pts = simplify(hp, step * 0.3, true); if (pts.length > 3) out.push(shape('lake', pts.reverse(), 0.4)); }
    if (!fill) return out;

    const land = new Uint8Array(n);
    let top = sea + 1e-6;
    for (let k = 0; k < n; k++) if (E[k] > sea && G.wt[k] > 0) { land[k] = 1; if (E[k] > top) top = E[k]; }
    const Hn = new Float32Array(n);
    for (let k = 0; k < n; k++) if (land[k]) Hn[k] = (E[k] - sea) / (top - sea);
    const unit = size ? size : 300; // how far counts as inland

    // How far each point is from the sea, and so how wet and how warm it is.
    const fromSea = distance(land, nx, ny), N = noise3(Math.floor(rnd() * 4294967296));
    const wet = new Float32Array(n), warm = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      if (!land[k]) continue;
      const lat = G.lat ? G.lat[k] : 0, inland = L.smooth(unit * 0.12, unit * 0.7, fromSea[k] * step);
      const band = G.lat ? 0.24 * Math.cos(lat * 6) : 0.05;
      wet[k] = L.clamp(0.52 + band + 0.42 * fbm(N, G.pos[k * 3] * 2.6, G.pos[k * 3 + 1] * 2.6, G.pos[k * 3 + 2] * 2.6 + 4.2, 4) - 0.3 * inland, 0, 1);
      warm[k] = (G.lat ? Math.pow(Math.cos(lat), 0.8) : G.r ? 0.9 - 0.5 * L.smooth(300, 560, G.r[k]) : 0.8) - 0.4 * Hn[k];
    }

    // Water runs downhill: fill each hollow to its brim (priority flood from the coasts), then
    // each point drains to the one it was reached from. Over the flat of a filled hollow the
    // flood spreads first where the going is easy (by the noise), so rivers wind across it
    // rather than running straight.
    const F = new Float64Array(n), acc = new Float32Array(n), to = new Int32Array(n).fill(-1), order = new Int32Array(n), Q = heap(n);
    let no = 0;
    const seen = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      if (land[k]) continue;
      F[k] = E[k];
      const i = k % nx, j = (k - i) / nx;
      for (let d = 0; d < 8; d++) {
        const i2 = i + DI[d], j2 = j + DJ[d];
        if (i2 >= 0 && j2 >= 0 && i2 < nx && j2 < ny && land[j2 * nx + i2]) { seen[k] = 1; Q.push(k, sea); break; }
      }
    }
    while (Q.size()) {
      const c = Q.pop(), i = c % nx, j = (c - i) / nx;
      if (land[c]) order[no++] = c;
      for (let d = 0; d < 8; d++) {
        const i2 = i + DI[d], j2 = j + DJ[d];
        if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= ny) continue;
        const q = j2 * nx + i2;
        if (seen[q] || !land[q]) continue;
        seen[q] = 1;
        to[q] = c;
        if (E[q] > F[c] + 1e-5) { F[q] = E[q]; Q.push(q, F[q]); continue; }
        F[q] = F[c] + 1e-7;
        acc[q] = acc[c] + 1 + 3 * (0.5 + 0.5 * N(G.pos[q * 3] * 9, G.pos[q * 3 + 1] * 9, G.pos[q * 3 + 2] * 9 + 7.7));
        Q.push(q, F[q] + 2e-6 * acc[q]);
      }
    }
    // Lakes: the hollows that would hold the most water, filled (the rest the rivers run over).
    let landPts = 0;
    for (let k = 0; k < n; k++) landPts += land[k];
    const lakeAt = new Uint8Array(n), depth = new Float32Array(n), deep = 0.02;
    for (let k = 0; k < n; k++) if (land[k]) depth[k] = F[k] - E[k];
    {
      const done = new Uint8Array(n), minPts = size ? 10 : 8, maxPts = Math.max(minPts * 4, landPts * (size ? 0.03 : 0.004)), found = [];
      const most = size ? L.clamp(Math.round(size / 90), 1, 4) : L.clamp(Math.round(landPts / 6000), 2, 10);
      for (let k = 0; k < n; k++) {
        if (done[k] || depth[k] <= deep) continue;
        const comp = [k];
        done[k] = 1;
        for (let q = 0; q < comp.length; q++) {
          const c = comp[q], i = c % nx, j = (c - i) / nx;
          for (let d = 0; d < 8; d++) {
            const i2 = i + DI[d], j2 = j + DJ[d];
            if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= ny) continue;
            const m = j2 * nx + i2;
            if (!done[m] && depth[m] > deep) { done[m] = 1; comp.push(m); }
          }
        }
        if (comp.length < minPts) continue;
        // A lake fills the deeper part of its hollow. The deepest hollows are lakes, as long
        // as they're not too big (a wide, shallow hollow is a plain the rivers cross).
        let dmax = 0;
        for (const c of comp) dmax = Math.max(dmax, depth[c]);
        const core = comp.filter((c) => depth[c] > Math.max(deep, dmax * 0.45));
        if (core.length >= minPts && core.length <= maxPts) found.push({ core, dmax });
      }
      found.sort((p, q) => q.dmax - p.dmax);
      for (const f of found.slice(0, most)) for (const c of f.core) lakeAt[c] = 1;
    }
    const lakeField = new Float32Array(n);
    for (let k = 0; k < n; k++) lakeField[k] = lakeAt[k] ? depth[k] : 0;
    const lakeRings = contours(lakeField, G, deep).filter(([, a]) => a > small * 2).sort((p, q) => q[1] - p[1]).slice(0, 40);
    lakeAt.fill(0);
    for (const [pts] of lakeRings) {
      const s = simplify(pts, step * 0.3, true);
      if (s.length <= 3) continue;
      out.push(shape('lake', s, 0.4));
      fillRing(pts, G, lakeAt); // (the rivers run into the lakes kept, and over any left off)
    }

    // How much water passes each point: the rain on it and on all above it.
    const flow = new Float32Array(n);
    for (let q = no - 1; q >= 0; q--) {
      const c = order[q];
      flow[c] += (0.25 + wet[c]) * G.wt[c];
      if (to[c] >= 0 && land[to[c]]) flow[to[c]] += flow[c];
    }
    // What drains into each point, for walking up the rivers.
    const upN = new Int32Array(n + 1), up = new Int32Array(no);
    for (let q = 0; q < no; q++) { const c = order[q]; if (to[c] >= 0) upN[to[c] + 1]++; }
    for (let k = 0; k < n; k++) upN[k + 1] += upN[k];
    {
      const fillAt = upN.slice(0, n);
      for (let q = 0; q < no; q++) { const c = order[q]; if (to[c] >= 0) up[fillAt[to[c]]++] = c; }
    }
    const P = (k) => { const i = k % nx; return [G.x0 + i * step, G.y0 + (k - i) / nx * step]; };
    // Rivers: from where the most water reaches the sea (or a lake), up the biggest branch to
    // near its source, with the bigger side branches as rivers of their own.
    const mouths = [];
    for (let q = 0; q < no; q++) {
      const c = order[q], d = to[c];
      if (lakeAt[c] || d < 0) continue;
      if (!land[d] || lakeAt[d]) mouths.push(c);
    }
    mouths.sort((p, q) => flow[q] - flow[p]);
    const want = size ? L.clamp(Math.round(size / 40), 1, 10) : L.clamp(Math.round(landPts / (G.isles ? 2600 : 1300)), 3, 40);
    const tMain = Math.max(size ? 6 : 14, mouths.length ? flow[mouths[Math.min(want, mouths.length) - 1]] : Infinity);
    const tSide = tMain * 0.35, tSource = Math.max(1.5, tMain * 0.05), rivers = [];
    const climb = (start, end, sides, parent) => {
      const path = [start];
      let c = start;
      for (;;) {
        let best = -1, bf = 0;
        for (let q = upN[c]; q < upN[c + 1]; q++) { const u = up[q]; if (flow[u] > bf) { bf = flow[u]; best = u; } }
        if (best < 0 || bf < tSource) break;
        path.push(best);
        if (lakeAt[best]) break;
        c = best;
      }
      const pts = path.map(P).reverse();
      if (end) pts.push(end);
      const me = rivers.length;
      rivers.push({ pts, f: flow[start], side: !sides, parent });
      if (!sides) return;
      // its biggest few branches, as rivers of their own
      const branches = [];
      for (let q = 1; q < path.length - 1; q++) {
        const c2 = path[q];
        for (let m = upN[c2]; m < upN[c2 + 1]; m++) {
          const u = up[m];
          if (u !== path[q + 1] && !lakeAt[u] && flow[u] >= Math.max(tSide, flow[start] * 0.15)) branches.push([u, c2]);
        }
      }
      branches.sort((p, q) => flow[q[0]] - flow[p[0]]);
      for (const [u, c2] of branches.slice(0, sides)) if (rivers.length < cap) climb(u, P(c2), 0, me);
    };
    const cap = Math.min(90, want * 3);
    for (const m of mouths) {
      if (flow[m] < tMain || rivers.length >= cap) break;
      const a = P(m), b = P(to[m]);
      climb(m, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 3, -1);
    }
    const riverAt = new Uint8Array(n), joined = new Set(rivers.map((rv) => rv.parent));
    for (let ri = 0; ri < rivers.length; ri++) {
      const rv = rivers[ri];
      let pts = rv.pts;
      if (pts.length < 3 && !joined.has(ri)) continue;
      if (pts.length >= 3) pts = simplify(L.chaikin(L.chaikin(pts, false), false), step * 0.35, false);
      // (a short river is left off, unless another flows into it)
      if (lengthOf(pts) < step * (rv.side ? 4 : 6) && !joined.has(ri)) continue;
      for (const p of rv.pts) { const i = Math.round((p[0] - G.x0) / step), j = Math.round((p[1] - G.y0) / step); if (i >= 0 && j >= 0 && i < nx && j < ny) riverAt[j * nx + i] = 1; }
      out.push(shape('river', pts, 0.2 + rnd() * 0.15));
    }

    // Mountains: along the ridges where the plates push the ground up, and of the highest ground.
    let umax = 1e-6;
    if (G.U) for (let k = 0; k < n; k++) if (land[k] && G.U[k] > umax) umax = G.U[k];
    const Mf = new Float32Array(n);
    for (let k = 0; k < n; k++) if (land[k]) Mf[k] = (G.U ? 0.8 * G.U[k] / umax : 0) + 0.3 * Hn[k];
    const hs = blur(Mf, nx, ny, 1, 1);
    const highs = [];
    for (let k = 0; k < n; k++) if (land[k] && !lakeAt[k]) highs.push(hs[k]);
    highs.sort((p, q) => p - q);
    const tHigh = Math.max(0.22, highs.length ? highs[Math.floor(highs.length * (size || G.isles ? 0.91 : 0.86))] : 1);
    const minRange = size ? Math.max(step * 8, size * 0.3) : step * 8;
    const ridge = new Uint8Array(n), used = new Uint8Array(n), cand = [];
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i, v = hs[k];
        if (!land[k] || lakeAt[k] || v < tHigh) continue;
        if ((v >= hs[k - 1] && v >= hs[k + 1]) || (v >= hs[k - nx] && v >= hs[k + nx]) || (v >= hs[k - nx - 1] && v >= hs[k + nx + 1]) || (v >= hs[k - nx + 1] && v >= hs[k + nx - 1])) { ridge[k] = 1; cand.push(k); }
      }
    }
    cand.sort((p, q) => hs[q] - hs[p]);
    const walk = (s, dx0, dy0) => {
      const path = [];
      let c = s, dx = dx0, dy = dy0;
      for (let t = 0; t < 600; t++) {
        const i = c % nx, j = (c - i) / nx;
        let best = -1, bs = -Infinity, bx = 0, by = 0;
        // the next ridge point along, a step away (or two, over a gap)
        for (let r = 1; r <= 2 && best < 0; r++) {
          for (let dj = -r; dj <= r; dj++) {
            for (let di = -r; di <= r; di++) {
              if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
              const i2 = i + di, j2 = j + dj;
              if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= ny) continue;
              const k = j2 * nx + i2;
              if (!ridge[k] || used[k]) continue;
              const len = Math.hypot(di, dj), al = dx || dy ? (di * dx + dj * dy) / len : 0;
              if (al < (r === 1 ? -0.1 : 0.5)) continue;
              const sc = hs[k] + 0.3 * al - 0.05 * r;
              if (sc > bs) { bs = sc; best = k; bx = di / len; by = dj / len; }
            }
          }
        }
        if (best < 0) break;
        used[best] = 1;
        path.push(best);
        const turned = dx || dy;
        dx = turned ? dx * 0.6 + bx * 0.4 : bx;
        dy = turned ? dy * 0.6 + by * 0.4 : by;
        c = best;
      }
      return path;
    };
    let ranges = 0;
    for (const s of cand) {
      if (used[s] || ranges >= 45) continue;
      used[s] = 1;
      const fwd = walk(s, 0, 0);
      if (!fwd.length) continue;
      const f0 = fwd[0], fi = f0 % nx - s % nx, fj = Math.floor(f0 / nx) - Math.floor(s / nx), fl = Math.hypot(fi, fj) || 1;
      const back = walk(s, -fi / fl, -fj / fl);
      const chain = back.reverse().concat([s], fwd);
      // the ridge points beside it belong to it
      for (const c of chain) {
        const i = c % nx, j = (c - i) / nx;
        for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const i2 = i + di, j2 = j + dj; if (i2 >= 0 && j2 >= 0 && i2 < nx && j2 < ny) used[j2 * nx + i2] = 1; }
      }
      if (chain.length < 6) continue;
      let pts = L.chaikin(L.chaikin(chain.map(P), false), false);
      pts = simplify(pts, step * 0.5, false);
      if (lengthOf(pts) < minRange) continue;
      let hsum = 0;
      for (const c of chain) hsum += hs[c];
      out.push(shape('mountains', pts, L.clamp(0.3 + (hsum / chain.length - tHigh) / Math.max(0.05, 1 - tHigh) * 0.7, 0.25, 0.95)));
      ranges++;
    }

    // Forests where it's warm and wet enough and not too high; marshes on low, wet ground by
    // the water.
    const nearWater = new Uint8Array(n);
    {
      const water = new Uint8Array(n);
      for (let k = 0; k < n; k++) water[k] = !land[k] || lakeAt[k] || riverAt[k] ? 1 : 0;
      const dw = distance(water, nx, ny);
      for (let k = 0; k < n; k++) nearWater[k] = land[k] && !water[k] && dw[k] <= 3.5 ? 1 : 0;
    }
    const wood = new Float32Array(n), bog = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      if (!land[k] || lakeAt[k]) continue;
      wood[k] = L.smooth(0.42, 0.6, wet[k]) * L.smooth(0.2, 0.34, warm[k]) * (1 - L.smooth(0.5, 0.72, Hn[k]));
      bog[k] = nearWater[k] ? L.smooth(0.55, 0.72, wet[k]) * (1 - L.smooth(0.04, 0.12, Hn[k])) * L.smooth(0.25, 0.4, warm[k]) : 0;
    }
    // (kept a little way in from the shore, so their edges don't run out over the water)
    const wet2 = new Uint8Array(n);
    for (let k = 0; k < n; k++) wet2[k] = !land[k] || lakeAt[k] ? 1 : 0;
    const fromWater = distance(wet2, nx, ny);
    const patches = (f, kind, keepN, min, amount) => {
      const b = blur(f, nx, ny, 1, 2);
      for (let k = 0; k < n; k++) if (wet2[k] || fromWater[k] < 1.6) b[k] = 0;
      const rs = contours(b, G, 0.5).filter(([, a]) => a > min).sort((p, q) => q[1] - p[1]).slice(0, keepN);
      for (const [pts] of rs) { const s = simplify(pts, step * 0.45, true); if (s.length > 3) out.push(shape(kind, s, amount + rnd() * 0.2)); }
    };
    patches(wood, 'forest', 45, small * 6, 0.45);
    patches(bog, 'marsh', 16, small * 2, 0.4);
    return out;
  }

  /* ---------- What growing changes on the map ---------- */

  // The map page and the connector (connector.js) grow land the same way: each works out a swap
  // here (what to erase and what to add, as /api/map/swap takes them) and sends it.

  // A few points along a shape, to see what it lies on.
  const marksOf = (pts) => (pts.length < 3 ? pts : [pts[0], pts[pts.length >> 1], pts[pts.length - 1]]);

  // Growing a world: { remove, add, kept, grown }. o: { world (its id), form, shapes, pins and
  // notes (the map's: only that world's are looked at), seed, land, parts, fill, by (who's
  // growing it, if not you), and one of wipe or clear }.
  // - Normally it grows over what it grew before, keeping anything that's been made part of
  //   the story, and the land under that or under any other shape, pin or note. What you drew
  //   stays, and the new land keeps clear of it. kept is how many lands it grew before stay.
  // - wipe: everything on the world goes first (the server erases it all: send wipe: true in
  //   the swap), and the new land has the world to itself.
  // - clear: every shape that isn't canon goes first (the street maps of towns that go, with
  //   them), but pins and notes stay. The new land keeps clear of what's canon.
  function worldSwap(o) {
    const wid = o.world || 'home', on = (x) => (x.world || 'home') === wid;
    const mine = o.shapes.filter((x) => on(x) && x.level !== 'city');
    let remove = [], keepLands = [], kept = 0;
    if (o.clear) {
      remove = mine.filter((x) => !x.canon).map((x) => x.id);
      keepLands = mine.filter((x) => x.kind === 'land' && x.canon).map((x) => x.pts);
    } else if (!o.wipe) {
      const lands = mine.filter((x) => x.kind === 'land' && x.gen === 'world').map((sh) => ({ sh, bb: L.bbox(sh.pts) }));
      const under = (p) => lands.find((g) => L.inBB(p, g.bb, 0) && L.inPoly(p, g.sh.pts));
      // Grown land stays if it's been made part of the story, or anything else is on it.
      const keep = new Set(lands.filter((g) => !A.untouched(g.sh)).map((g) => g.sh.id));
      const marks = [];
      for (const x of mine) if (x.kind !== 'land' && !(x.gen === 'world' && A.untouched(x))) marks.push(...marksOf(x.pts));
      for (const q of o.pins || []) if (on(q)) marks.push(q.at);
      for (const q of o.notes || []) if (on(q)) marks.push(q.at);
      for (const p of marks) { const g = under(p); if (g) keep.add(g.sh.id); }
      const onKept = (x) => { const g = under(x.pts[0]); return !!g && keep.has(g.sh.id); };
      remove = mine.filter((x) => x.gen === 'world' && A.untouched(x) && !keep.has(x.id) && !(x.kind !== 'land' && onKept(x))).map((x) => x.id);
      keepLands = mine.filter((x) => x.kind === 'land' && (x.gen !== 'world' || keep.has(x.id))).map((x) => x.pts);
      kept = keep.size;
    }
    const grown = world({ form: o.form, seed: o.seed, land: o.land, parts: o.parts, fill: o.fill, keep: keepLands });
    const add = grown.shapes.map((x) => ({ world: wid, kind: x.kind, level: 'world', town: null, pts: x.pts, amount: x.amount, gen: 'world', canon: false, by: o.by || null }));
    return { remove, add, kept, grown };
  }

  // Growing the land at a globe's poles: { remove, add, grown }. What grew there before goes first
  // (at the pole that's grown), unless it's been made part of the story. o: { world, shapes, seed,
  // reach, which, by } (see poles()).
  function polesSwap(o) {
    const wid = o.world || 'home', lands = o.shapes.filter((x) => (x.world || 'home') === wid && x.kind === 'land' && x.level !== 'city');
    const gone = lands.filter((x) => x.gen === 'poles' && A.untouched(x) && (!o.which || (L.centroid(x.pts)[1] > S.CY) === (o.which === 'south')));
    const grown = poles({ seed: o.seed, reach: o.reach, which: o.which, keep: lands.filter((x) => !gone.includes(x)).map((x) => x.pts) });
    return { remove: gone.map((x) => x.id), grown, add: grown.map((x) => ({ world: wid, kind: 'land', level: 'world', town: null, pts: x.pts, amount: x.amount, gen: 'poles', canon: false, by: o.by || null })) };
  }

  // Making a land realistic, or growing another version of it (again): { remove, add, isles,
  // shapes }. The land keeps its id and its sketch (to grow again or go back to), and what grew
  // with it before goes, unless it's been made part of the story. o: { land (the shape), shapes
  // (the map's), again, fill, by }.
  function landSwap(o) {
    const sh = o.land, wid = sh.world || 'home', ver = (sh.ver || 0) + (o.again ? 1 : 0), sketch = sh.sketch || sh.pts;
    const mine = o.shapes.filter((x) => (x.world || 'home') === wid && x.level !== 'city');
    const old = mine.filter((x) => x.gen === sh.id && A.untouched(x));
    const keepLands = mine.filter((x) => x.kind === 'land' && x.id !== sh.id && !old.includes(x)).map((x) => x.pts);
    const g = grow(sketch, { seed: L.hash(sh.id + '|' + ver), wild: A.amountOf(sh), keep: keepLands, fill: o.fill });
    const base = { world: wid, level: 'world', town: null, gen: sh.id, canon: false, by: o.by || null };
    const add = [Object.assign(A.fieldsOf(sh), { pts: g.coast, sketch, ver, redrawn: null })]
      .concat(g.isles.map((pts) => Object.assign({ kind: 'land', pts, amount: 0.35 }, base)), g.shapes.map((x) => Object.assign({ kind: x.kind, pts: x.pts, amount: x.amount }, base)));
    return { remove: [sh.id].concat(old.map((x) => x.id)), add, isles: g.isles.length, shapes: g.shapes };
  }

  // Back to the sketch: the land as drawn, without what grew with it (unless it's been made
  // part of the story). { remove, add, gone } (gone: how many shapes that grew with it go).
  function sketchSwap(o) {
    const sh = o.land, old = o.shapes.filter((x) => x.gen === sh.id && A.untouched(x));
    return { remove: [sh.id].concat(old.map((x) => x.id)), add: [Object.assign(A.fieldsOf(sh), { pts: sh.sketch, sketch: null, redrawn: null })], gone: old.length };
  }

  // The swap that undoes a swap, from the server's answer to it (r: { removed, added, put }).
  const unswap = (world, r) => ({
    world, remove: r.added.map((x) => x.id), removePins: r.put.pins.map((x) => x.id), removeNotes: r.put.notes.map((x) => x.id),
    add: r.removed.shapes, pins: r.removed.pins, notes: r.removed.notes
  });

  // What grew, in words: "12 lands, 9 rivers and 4 forests" (lands are islands with isles).
  const PLURAL = { land: ['land', 'lands'], lake: ['lake', 'lakes'], river: ['river', 'rivers'], mountains: ['mountain range', 'mountain ranges'], forest: ['forest', 'forests'], marsh: ['marsh', 'marshes'] };
  function tally(shapes, isles) {
    const n = {};
    for (const x of shapes) n[x.kind] = (n[x.kind] || 0) + 1;
    const word = (k, one) => (isles && k === 'land' ? (one ? 'island' : 'islands') : PLURAL[k][one ? 0 : 1]);
    const parts = Object.keys(PLURAL).filter((k) => n[k]).map((k) => n[k] + ' ' + word(k, n[k] === 1));
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0] || 'nothing';
  }

  return { world, grow, poles, worldSwap, polesSwap, landSwap, sketchSwap, unswap, tally, noise3, fbm };
});
