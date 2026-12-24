/*
  Writing Planning Tool: what the ground is, and its colours.

  Plain functions that neither save nor draw anything, for the map page (window.Ground), the
  worlds in space, Claude's picture of the map (picture.js) and the tests in app/tests (through
  require()).

  Every bit of land is some kind of ground (GROUNDS in atlas.js): plains, desert, snow and so on.
  ground() works it out from what atlas.js has inked, over a grid. Each of these goes over the
  one before it:
  - the climate: on a globe, snow round the poles, then tundra, cool moors and steppes, plains and
    meadows, and heat round the middle (LATITUDE and CLIMATE, below; a flat earth is cold at its
    rim). It's dry about a third of the way to the poles and inland, wetter by the sea, rivers and
    forests, colder up in the mountains, with noise so that no two lands are alike. Where one
    climate turns into another, their colours run together;
  - fields round the towns, where crops would grow;
  - a land, a country, a region, a forest or a marsh with ground of its own: what you chose on its
    card, or else what its name says (groundNamed in atlas.js: "The Salt Desert"). The biggest go
    first. What you chose is most of the ground there, but not all of it: see KIN and varied();
  - terrain you drew, which varies in the same way;
  - bare rock round the mountains, the floor of forests and marshes (only a tint where the ground
    was chosen, or where it's cold: a forest in a land of snow is a snowy one), and sand along the
    shores.
  Edges are soft and patchy, and wander a little, as paint on paper does.

  The same map always gives the same ground.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./atlas.js'), require('./space.js'));
  else root.Ground = factory(root.Atlas, root.Space);
})(typeof self !== 'undefined' ? self : this, function (A, S) {
  const L = A.lib;
  const IDS = Object.keys(A.GROUNDS), CODE = Object.fromEntries(IDS.map((id, i) => [id, i]));
  const CELL = 3;      // the grid's step (map units), at the least
  const MOST = 330000; // and the most cells in it
  const COARSE = 4;    // the climate is worked out for every so many cells, and evenly between them
  const PAST = 3;      // the ground runs on this many cells past the shore (what's drawn of it stops there)

  // How warm a globe is, from 1 to 0, so many degrees from the equator.
  const LATITUDE = [[0, 1], [20, 0.93], [34, 0.7], [47, 0.48], [57, 0.29], [66, 0.12], [90, 0]];
  const warmAt = (deg) => { let i = 1; while (i < LATITUDE.length - 1 && deg > LATITUDE[i][0]) i++; const [a, t] = LATITUDE[i - 1], [b, u] = LATITUDE[i]; return L.lerp(t, u, L.clamp((deg - a) / (b - a), 0, 1)); };
  // The climates: which ground there is by how warm it is (down, 0 to 1) and how wet (across).
  const WARM = [0.1, 0.28, 0.46, 0.68, 0.92], WET = [0.2, 0.4, 0.58, 0.78];
  const CLIMATE = [
    ['snow', 'snow', 'snow', 'snow'],
    ['tundra', 'tundra', 'tundra', 'moor'],
    ['steppe', 'steppe', 'plains', 'moor'],
    ['badlands', 'steppe', 'plains', 'meadow'],
    ['desert', 'savanna', 'savanna', 'jungle']
  ].map((row) => row.map((id) => CODE[id]));
  // (a world of embers has its own)
  const BURNT = [
    ['ash', 'ash', 'rock', 'tundra'],
    ['rock', 'ash', 'ash', 'rock'],
    ['ash', 'rock', 'ash', 'steppe'],
    ['badlands', 'ash', 'rock', 'ash'],
    ['badlands', 'badlands', 'ash', 'savanna']
  ].map((row) => row.map((id) => CODE[id]));

  // What each kind of ground gives way to, here and there, where you chose it. For each: the kind
  // it turns into, how readily it does so anywhere, and how much more readily where it's cold, hot,
  // dry or damp, by a river or a lake, by the mountains, by the sea, or near a town (in tenths).
  const KIN = {
    plains: 'meadow 0 damp4 river4, steppe 0 dry5 cold2, farmland -2 town10, moor -1 hills4 cold3 damp2, savanna -1 hot5 dry2, woodland -1 damp4, tundra -3 cold9',
    meadow: 'plains 1 dry5, wetland -1 damp3 river4, moor -1 hills5 cold3, farmland -2 town9, woodland -1 damp3, savanna -2 hot4 dry3, tundra -3 cold9',
    farmland: 'plains 1, meadow 0 damp3 river3, steppe -1 dry6, woodland -1 damp2 hills3, moor -2 cold4 hills4, tundra -4 cold9',
    steppe: 'badlands 0 dry4 hills4, plains 0 damp5 river4, rock -1 hills7, savanna -1 hot5 damp2, desert -2 dry5 hot4, farmland -3 town8 river2, tundra -2 cold8',
    savanna: 'steppe 0 dry4, jungle -1 damp5 river5, woodland -1 damp3, badlands -1 dry4 hills6, plains -1 cold4 damp2, desert -2 dry6, farmland -3 town8',
    desert: 'badlands 0 hills6 dry1, steppe 0 damp5 cold3 sea2, savanna -1 damp4 river6, rock -1 hills8, tundra -3 cold9',
    badlands: 'desert 0 dry4 hot2, steppe 0 damp5 river4, rock 0 hills6, savanna -2 river3 hot3 damp3, tundra -3 cold9',
    jungle: 'savanna 0 dry6, wetland -1 river5 damp3 sea2, woodland 0 cold6 hills2, meadow -1 town6, rock -3 hills6',
    woodland: 'meadow 0 town5, wetland -1 river4 damp3, moor -1 hills5 cold2, plains -1 dry5 town3, farmland -3 town8, jungle -3 hot5 damp4, savanna -2 hot4 dry4, tundra -2 cold9',
    wetland: 'meadow 1 dry4, moor 0 cold5 hills3, woodland 0, plains -1 dry4, jungle -2 hot6, tundra -2 cold8',
    moor: 'steppe 0 dry6, wetland -1 river5 damp4, rock 0 hills6, meadow 0 hot4 river2, woodland -1 damp3, tundra -1 cold8',
    tundra: 'snow -1 cold7 hills4, moor 0 hot5 damp4, rock 0 hills6, steppe 0 dry4 hot4, wetland -2 river5',
    snow: 'tundra 0 hot6 sea4 river4 dry2, rock 0 hills8, moor -3 hot6 damp2',
    rock: 'moor 0 damp5, badlands 0 dry4 hot4, steppe 0 dry2, meadow -2 river6 damp2, tundra -1 cold6, snow -2 cold9',
    ash: 'rock 1 hills5, badlands 0 dry3 hot3, steppe -1 damp5 river4 sea2'
  };
  const FEEL = ['cold', 'hot', 'dry', 'damp', 'river', 'hills', 'sea', 'town'];
  const GIVES = IDS.map((id) => KIN[id].split(', ').map((s, q) => {
    const [to, any, ...more] = s.split(' '), w = FEEL.map(() => 0);
    for (const x of more) { const [, feel, much] = /^([a-z]+)(\d+)$/.exec(x); w[FEEL.indexOf(feel)] = much / 10; }
    return { code: CODE[to], any: any / 10, w, n1: 0.42 * Math.cos(q * 2.4), n2: 0.42 * Math.sin(q * 2.4) }; // (n1, n2: noise of its own)
  }));
  // Where each kind belongs: how warm it is there and how wet (null: anywhere).
  const BELONGS = { snow: [0.06, 0.5], tundra: [0.28, 0.4], moor: [0.42, 0.72], steppe: [0.5, 0.3], plains: [0.6, 0.5], meadow: [0.62, 0.64], farmland: [0.62, 0.56], woodland: [0.52, 0.66], wetland: [0.58, 0.78], savanna: [0.88, 0.45], desert: [0.9, 0.18], badlands: [0.72, 0.18], jungle: [0.95, 0.8], rock: null, ash: null };
  // How much of a chosen ground gives way: where it belongs, and where it doesn't at all.
  const GIVEN = [0.27, 0.42];

  // What to put over the climate, the first first: [{ rings, code, soft (how far its edge
  // spreads, in cells), sure (0 to 1: 1 when you chose it, less when it's only what the name
  // says), size }].
  function layersOf(W) {
    const out = [], size = (g) => Math.abs(L.area(g.poly)), big = (list) => list.slice().sort((a, b) => size(b) - size(a));
    const add = (g, id, soft) => { if (id) out.push({ rings: g.rings || [g.poly], code: CODE[id] == null ? CODE.plains : CODE[id], soft: soft || (size(g) < 5000 ? 1 : 2), sure: g.sh.terrain ? 1 : 0.6, size: size(g) }); };
    for (const g of big(W.lands)) add(g, ownOf(g.sh), 1);
    for (const g of big(W.countries)) if (g.side !== 'sea') add(g, ownOf(g.sh));
    for (const g of big(W.regions)) if (g.side !== 'sea') add(g, ownOf(g.sh));
    for (const g of big(W.forests.concat(W.marshes))) add(g, ownOf(g.sh));
    for (const g of big(W.terrains)) add(g, g.sh.terrain || 'plains');
    return out;
  }
  // The ground a place has of its own: what you chose, or what its name says (that a forest's
  // named a wood says nothing new).
  const ownOf = (sh) => { const said = sh.terrain || A.groundNamed(sh.name); return !sh.terrain && (sh.kind === 'forest' || sh.kind === 'marsh') && ['woodland', 'jungle', 'wetland'].includes(said) ? null : said; };

  // The ground of a map ({ W, what world() in atlas.js gives, and world, the world it's on: { form,
  // look } }). null when there's no land. cache (a Map) keeps the slow parts from one time to the
  // next. The answer: { at(p) (which ground is at a point of the map, null at sea), box (what the
  // grid covers: [x0, y0, x1, y1]), nx, ny, codes (which ground is in each cell, by its place in
  // ids), ids, of(rings), paint(colors), patches(), marks(W) }.
  function ground(W, world, cache) {
    if (!W.lands.length) return null;
    cache = cache || new Map();
    const form = (world && world.form) || 'globe', look = (world && world.look) || 'sea', key = markOf(W, form, look);
    const was = cache.get('ground');
    if (was && was.key === key) return was.val;
    const G = gridOf(W, form, cache), { nx, ny, step, x0, y0, shore } = G, n = nx * ny;
    const { warm, wet } = climateOf(W, G, form, look), hills = hillsOf(W, G), river = riversOf(W, G), town = townsOf(W, G);
    const high = hills ? L.blur(hills.on, nx, ny, 3, 2) : new Float32Array(n), cold = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      if (!G.near[k]) continue;
      high[k] = Math.min(1, high[k] * 1.5);
      warm[k] = L.clamp(warm[k] - 0.14 * high[k], 0, 1);
      wet[k] = L.clamp(wet[k] + 0.14 * river[k], 0, 1);
      cold[k] = 1 - L.smooth(0.16, 0.36, warm[k]);
    }

    // The cells each layer covers, and how much, its edge blurred and made to wander.
    const layers = [];
    const cover = (rings, soft, grown) => {
      // (a small one's edge wanders less, or it would end up somewhere else)
      const bb = L.bbox(rings.flat()), sway = Math.min(1, Math.sqrt((bb[2] - bb[0]) * (bb[3] - bb[1])) / 70), pad = soft * 2 + 5 + (grown ? 3 : 0);
      const i0 = Math.max(0, Math.floor((bb[0] - x0) / step) - pad), j0 = Math.max(0, Math.floor((bb[1] - y0) / step) - pad);
      const i1 = Math.min(nx - 1, Math.ceil((bb[2] - x0) / step) + pad), j1 = Math.min(ny - 1, Math.ceil((bb[3] - y0) / step) + pad);
      if (i1 <= i0 || j1 <= j0) return null;
      const w = i1 - i0 + 1, h = j1 - j0 + 1, g = { x0: x0 + i0 * step, y0: y0 + j0 * step, step, nx: w, ny: h }, on = new Uint8Array(w * h);
      for (const r of rings) { const one = L.fillRing(r, g, new Uint8Array(w * h)); for (let k = 0; k < one.length; k++) on[k] ^= one[k]; }
      // (its ground goes on past the shore, as what's drawn of it stops there)
      if (grown) for (let t = 0; t < 4 + PAST; t++) {
        const more = [];
        for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
          const k = j * w + i, s = shore[(j + j0) * nx + i + i0];
          if (on[k] || s > 5 || s < -(PAST + 1) * step) continue;
          for (const [d, e] of [[-1, -1], [1, 1], [-w, -nx], [w, nx]]) if (on[k + d] && shore[(j + j0) * nx + i + i0 + e] > s) { more.push(k); break; }
        }
        for (const k of more) on[k] = 1;
      }
      const soft2 = soft ? L.blur(on, w, h, soft, 2) : Float32Array.from(on), out = new Float32Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const K = (j + j0) * nx + i + i0;
        if (!G.near[K]) continue;
        const u = L.clamp(i + G.dx[K] * sway, 0, w - 1.001), v = L.clamp(j + G.dy[K] * sway, 0, h - 1.001), a = Math.floor(u), b = Math.floor(v), fu = u - a, fv = v - b, k = b * w + a;
        const s = (soft2[k] * (1 - fu) + soft2[k + 1] * fu) * (1 - fv) + (soft2[k + w] * (1 - fu) + soft2[k + w + 1] * fu) * fv;
        out[j * w + i] = L.clamp(s + G.n2[K] * 1.5 * s * (1 - s), 0, 1); // (patchy at the edges)
      }
      return { i0, j0, w, h, on: out };
    };
    const covered = (rings, soft, grown) => { // (the same outline is only worked out once)
      let by = G.covers.get(rings[0]);
      const k = rings.length + '|' + soft + '|' + grown;
      if (!by || by.k !== k) { by = { k, val: cover(rings, soft, grown) }; G.covers.set(rings[0], by); }
      return by.val;
    };
    // The fields round towns, wherever crops would grow.
    const fields = { i0: 0, j0: 0, w: nx, h: ny, on: town.map((v, k) => (v ? L.smooth(0.42, 0.62, v + 0.5 * G.n1[k]) * L.smooth(0.34, 0.46, warm[k]) * L.smooth(0.24, 0.38, wet[k]) : 0)), code: CODE.farmland, much: 0.72, tint: 0.72 };
    layers.push(fields);
    // A chosen ground, with what it gives way to here and there: { to (which kind, for each cell),
    // by (how much of the cell it takes) }. Every kind it can turn into (KIN) counts for more or
    // less at each place, by what the place is like and noise of its own. The places where one
    // counts for most are the ones that turn, as many of them as GIVEN says: so the ground you
    // chose is always most of what's there, and what else there is, is where you'd look for it.
    // Small patches vary less.
    const varied = (l, code, size) => {
      const kin = GIVES[code], place = BELONGS[IDS[code]], to = new Uint8Array(l.on.length), by = new Float32Array(l.on.length), seam = new Float32Array(l.on.length), count = new Uint32Array(300), f = FEEL.map(() => 0);
      let all = 0, fits = 0;
      for (let j = 0; j < l.h; j++) for (let i = 0; i < l.w; i++) {
        const k = j * l.w + i, K = (j + l.j0) * nx + i + l.i0;
        if (l.on[k] < 0.02) continue;
        const t = warm[K], m = wet[K], fit = place ? Math.exp(-(((t - place[0]) / 0.3) ** 2) - ((m - place[1]) / 0.3) ** 2) : 0.8;
        f[0] = 1 - L.smooth(0.16, 0.4, t); f[1] = L.smooth(0.62, 0.86, t); f[2] = 1 - L.smooth(0.28, 0.5, m); f[3] = L.smooth(0.5, 0.74, m);
        f[4] = river[K]; f[5] = high[K]; f[6] = 1 - L.smooth(4, 34, shore[K]); f[7] = town[K];
        let top = -9, next = -9;
        for (const q of kin) {
          let s = q.any + q.n1 * G.n1[K] + q.n2 * G.n2[K];
          for (let x = 0; x < 8; x++) if (q.w[x]) s += q.w[x] * f[x];
          if (s > top) { next = top; top = s; to[k] = q.code; } else if (s > next) next = s;
        }
        seam[k] = L.smooth(0, 0.07, top - next); // (where two of them meet, there's some of your own between them)
        by[k] = top = L.clamp(top + 0.25 * (1 - fit), -0.9, 1.9);
        if (l.on[k] > 0.5) { count[Math.floor((top + 1) * 100)]++; all++; fits += fit; }
      }
      let left = all * L.lerp(GIVEN[1], GIVEN[0], all ? fits / all : 1) * (0.3 + 0.7 * L.smooth(300, 6000, size)), bar = 299;
      while (bar > 0 && (left -= count[bar]) > 0) bar--;
      bar = bar / 100 - 1;
      for (let k = 0; k < by.length; k++) if (l.on[k] >= 0.02) by[k] = L.smooth(bar - 0.08, bar + 0.08, by[k]) * seam[k];
      return { to, by: L.blur(by, l.w, l.h, 1, 1) };
    };
    const chosen = new Float32Array(n); // how much of each cell has ground of its own, and how surely
    for (const l of layersOf(W)) {
      const c = covered(l.rings, l.soft, true);
      if (!c) continue;
      layers.push(Object.assign({ code: l.code, much: 1 }, c, varied(c, l.code, l.size)));
      for (let j = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) { const K = (j + c.j0) * nx + i + c.i0, v = c.on[j * c.w + i] * l.sure; if (v > chosen[K]) chosen[K] = v; }
    }
    // How much of a cell (k in the layer, K in the grid) a layer covers: less by tint where the
    // ground is chosen, and by chill where it's cold.
    const much = (l, k, K) => l.on[k] * (l.much - Math.max((l.tint || 0) * chosen[K], (l.chill || 0) * cold[K]));
    if (hills) layers.push(hills);
    // The floor of a forest or a marsh, with clearings in it, and jungle where it's hot and wet.
    const floor = (g, code, hot, tint, chill) => {
      const c = covered(g.rings, 2, false);
      if (!c) return;
      const to = new Uint8Array(c.on.length), by = new Float32Array(c.on.length);
      for (let j = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) {
        const k = j * c.w + i, K = (j + c.j0) * nx + i + c.i0;
        if (c.on[k] < 0.02) continue;
        const lush = hot * L.smooth(0.72, 0.86, warm[K]) * L.smooth(0.7, 0.92, wet[K]), open = 0.85 * L.smooth(0.42, 0.62, G.n1[K]);
        to[k] = lush > open ? CODE.jungle : CODE.meadow;
        by[k] = Math.max(lush, open);
      }
      layers.push(Object.assign({ code, much: 0.94, tint, chill, to, by }, c));
    };
    for (const g of W.forests) floor(g, CODE.woodland, 1, 0.78, 0.66);
    for (const g of W.marshes) floor(g, CODE.wetland, 0.3, 0.7, 0.6);

    // How much of each climate there is where it's this warm (t) and this wet (m), into mix: the
    // code and how much of it, for up to four.
    const mix = [0, 0, 0, 0, 0, 0, 0, 0], table = look === 'ember' ? BURNT : CLIMATE;
    const climate = (t, m) => {
      let r = 0, c = 0;
      while (r < 3 && t > WARM[r + 1]) r++;
      while (c < 2 && m > WET[c + 1]) c++;
      const v = L.clamp((t - WARM[r]) / (WARM[r + 1] - WARM[r]), 0, 1), u = L.clamp((m - WET[c]) / (WET[c + 1] - WET[c]), 0, 1);
      // (each keeps its own colour over most of its ground, and runs into the next over the rest)
      const a = L.smooth(0.28, 0.72, v), b = L.smooth(0.28, 0.72, u);
      mix[0] = table[r][c]; mix[1] = (1 - a) * (1 - b); mix[2] = table[r][c + 1]; mix[3] = (1 - a) * b;
      mix[4] = table[r + 1][c]; mix[5] = a * (1 - b); mix[6] = table[r + 1][c + 1]; mix[7] = a * b;
    };
    const codes = new Uint8Array(n).fill(255);
    for (let k = 0; k < n; k++) {
      if (!G.near[k]) continue;
      climate(warm[k], wet[k]);
      let best = 0;
      for (let q = 2; q < 8; q += 2) {
        let much = mix[q + 1];
        for (let p = 0; p < q; p += 2) if (mix[p] === mix[q]) { mix[p + 1] += much; much = 0; mix[q + 1] = 0; }
        if (much > mix[best + 1]) best = q;
      }
      for (let p = 0; p < 8; p += 2) if (mix[p + 1] > mix[best + 1]) best = p;
      codes[k] = mix[best];
    }
    for (const l of layers) for (let j = 0; j < l.h; j++) for (let i = 0; i < l.w; i++) {
      const k = j * l.w + i, K = (j + l.j0) * nx + i + l.i0;
      if (l.on[k] > 0.4 && G.near[K] && much(l, k, K) > 0.5) codes[K] = l.by && l.by[k] > 0.5 ? l.to[k] : l.code;
    }

    const at = (p) => {
      const i = Math.round((p[0] - x0) / step), j = Math.round((p[1] - y0) / step);
      if (i < 0 || j < 0 || i >= nx || j >= ny || codes[j * nx + i] === 255) return null;
      return IDS[codes[j * nx + i]];
    };

    // What the ground is in an area (its rings): [[id, how much of it (0 to 1)], ...], the most first.
    const of = (rings) => {
      const on = new Uint8Array(n), g = { x0, y0, step, nx, ny }, count = new Map();
      for (const r of rings) { const one = L.fillRing(r, g, new Uint8Array(n)); for (let k = 0; k < n; k++) on[k] ^= one[k]; }
      let all = 0;
      for (let k = 0; k < n; k++) if (on[k] && codes[k] !== 255) { all++; count.set(codes[k], (count.get(codes[k]) || 0) + 1); }
      return [...count].sort((a, b) => b[1] - a[1]).map(([c, m]) => [IDS[c], m / all]);
    };

    // The ground in colour, a pixel a cell: { width, height, data } (RGBA, as an ImageData has
    // it; clear out at sea). colors has [r, g, b] for each kind of ground, and for the shore.
    const paint = (colors) => {
      const pal = IDS.map((id) => colors[id]), data = new Uint8ClampedArray(n * 4), px = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) {
        if (!G.near[k]) continue;
        climate(warm[k], wet[k]);
        let r = 0, g = 0, b = 0;
        for (let q = 0; q < 8; q += 2) { const c = pal[mix[q]], w = mix[q + 1]; r += c[0] * w; g += c[1] * w; b += c[2] * w; }
        px[k * 3] = r; px[k * 3 + 1] = g; px[k * 3 + 2] = b;
      }
      for (const l of layers) {
        const c = pal[l.code];
        for (let j = 0; j < l.h; j++) for (let i = 0; i < l.w; i++) {
          const k = j * l.w + i;
          if (l.on[k] < 0.004) continue;
          const K = (j + l.j0) * nx + i + l.i0, w = much(l, k, K), o = K * 3, v = l.by ? l.by[k] : 0, c2 = v ? pal[l.to[k]] : c;
          for (let ch = 0; ch < 3; ch++) px[o + ch] += (c[ch] + (c2[ch] - c[ch]) * v - px[o + ch]) * w;
        }
      }
      for (let k = 0; k < n; k++) {
        if (!G.near[k]) continue;
        // (sand by the water, but not where it's frozen, and paint that's thicker here and thinner there)
        const sand = 0.42 * (1 - L.smooth(0.5, 5.5, shore[k])) * (1 - 0.8 * cold[k]), t = 1 + G.tone[k] * 0.085;
        for (let ch = 0; ch < 3; ch++) data[k * 4 + ch] = (px[k * 3 + ch] + (colors.shore[ch] - px[k * 3 + ch]) * sand) * t;
        data[k * 4 + 3] = 255;
      }
      return { width: nx, height: ny, data };
    };

    // The ground as outlines, for a world seen from space: [{ id, rings }], every kind there is.
    let outlines = null;
    const patches = () => {
      if (outlines) return outlines;
      const f = 2, w = Math.ceil(nx / f), h = Math.ceil(ny / f), g = { x0: x0 + step / 2, y0: y0 + step / 2, step: step * f, nx: w, ny: h }, found = new Map();
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const c = codes[Math.min(ny - 1, j * f) * nx + Math.min(nx - 1, i * f)];
        if (c === 255) continue;
        if (!found.has(c)) found.set(c, new Uint8Array(w * h));
        found.get(c)[j * w + i] = 1;
      }
      outlines = [...found].map(([c, on]) => ({
        id: IDS[c],
        // (drawn a little bigger than they are, so that no gaps show between them)
        rings: L.contours(L.blur(on, w, h, 1, 1), g, 0.4).filter(([, a]) => Math.abs(a) > 160).map(([pts]) => L.simplify(pts, step * 0.8, true))
      })).filter((x) => x.rings.length);
      return outlines;
    };

    // The marks on it, worked out again when a road, a town or the like has changed.
    let marked = null;
    const marks = (now) => {
      if (!marked || marked.sig !== now.ctxSig) marked = { sig: now.ctxSig, list: marksOf(now, G, codes, likeOf(now, form, look)) };
      return marked.list;
    };

    const val = { at, box: [x0 - step / 2, y0 - step / 2, x0 + (nx - 0.5) * step, y0 + (ny - 0.5) * step], nx, ny, codes, ids: IDS, of, paint, patches, marks };
    cache.set('ground', { key, val });
    return val;
  }

  // A number for each thing atlas.js inked, the same as long as it hasn't inked it again.
  const serials = new WeakMap();
  let serial = 0;
  const idOf = (o) => { let i = serials.get(o); if (!i) { i = ++serial; serials.set(o, i); } return i; };
  // What the ground depends on, for the cache.
  const markOf = (W, form, look) => {
    const own = (g) => idOf(g.rings || g.poly) + ':' + (ownOf(g.sh) || '');
    return [form, look, ...[W.lands, W.countries, W.regions, W.terrains, W.forests, W.marshes].map((list) => list.map(own)), W.lakes.map((g) => idOf(g.poly)), W.mountains.map((g) => idOf(g.peaks)), W.rivers.map((g) => idOf(g.pts)),
      W.towns.map((tw) => (tw.ring ? idOf(tw.ring) : tw.c.map(Math.round) + ',' + Math.round(tw.r)))].join('|');
  };

  // The noise the ground varies by, and a point's place in it: on the sphere, or on the plate.
  let rough = null;
  const noise = () => rough || (rough = L.noise3(L.hash('ground')));
  const placeOf = (form) => (form === 'globe' ? S.toSphere : (x, y) => [(x - S.CX) / S.R, (y - S.CY) / S.R, 0]);
  // The air over a map: a function that says how warm and how wet it is at a point, [warm, wet],
  // both about 0 to 1, before what runs and grows there makes it wetter. inland is how far from the
  // sea the point is, from 0 to 1.
  function airOf(form, look) {
    const N = noise(), place = placeOf(form);
    return (x, y, inland) => {
      const [a, b, c] = place(x, y);
      let t, m = 0.53 - 0.16 * inland + 0.44 * L.fbm(N, a * 2.7 + 9, b * 2.7, c * 2.7 + 4.2, 3);
      if (form === 'globe') {
        const lat = L.clamp((S.CY - y) / S.R, -Math.PI / 2, Math.PI / 2);
        t = warmAt(Math.abs(lat) * 180 / Math.PI);
        m += 0.15 * Math.cos(lat * 6);
      } else if (form === 'flat') {
        t = 0.86 - 0.7 * L.smooth(300, S.DISC, Math.hypot(x - S.CX, y - S.CY)) + 0.0003 * (y - S.CY);
      } else t = 0.68 + 0.0005 * (y - S.CY);
      t += 0.12 * L.fbm(N, a * 3.6, b * 3.6 + 21, c * 3.6, 2);
      // (a world of ice is cold all over, one of sand hot and dry, and one of bare rock dry)
      if (look === 'ice') t -= 0.55;
      if (look === 'rock') m -= 0.16;
      if (look === 'sand') { t = Math.max(t, 0.8); m -= 0.4; }
      return [t, m];
    };
  }

  // The grid over a map's lands: { x0, y0, step, nx, ny, shore (how far each cell is from a
  // shore, below 0 in the water), near (whether it's worth working out), dx, dy (how far, in
  // cells, edges wander there), tone (-1 to 1, how thick the paint is), n1, n2 (-1 to 1, for what
  // varies from place to place) }.
  function gridOf(W, form, cache) {
    const key = form + '|' + W.lands.concat(W.lakes).map((g) => idOf(g.poly)).join(), was = cache.get('ground:grid');
    if (was && was.key === key) return was.val;
    const bb = L.bbox(W.lands.flatMap((l) => [[l.bb[0], l.bb[1]], [l.bb[2], l.bb[3]]])), pad = (PAST + 2) * CELL;
    if (form === 'globe') { bb[1] = Math.max(bb[1], S.GLOBE.y0 - 20); bb[3] = Math.min(bb[3], S.GLOBE.y1 + 20); }
    const w = bb[2] - bb[0] + pad * 2, h = bb[3] - bb[1] + pad * 2, step = Math.max(CELL, Math.sqrt(w * h / MOST));
    const nx = Math.ceil(w / step) + 1, ny = Math.ceil(h / step) + 1, x0 = bb[0] - pad, y0 = bb[1] - pad, n = nx * ny;
    const shore = new Float32Array(n), near = new Uint8Array(n), dx = new Float32Array(n), dy = new Float32Array(n), tone = new Float32Array(n), n1 = new Float32Array(n), n2 = new Float32Array(n);
    const N = noise(), place = placeOf(form);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = x0 + i * step, y = y0 + j * step, s = shore[k] = W.ctx.shore([x, y]);
      if (s < -(PAST + 0.5) * step) continue;
      near[k] = 1;
      const [a, b, c] = place(x, y);
      dx[k] = (N(a * 17, b * 17, c * 17) * 5.5 + N(a * 47, b * 47, c * 47 + 5) * 2.6) / step;
      dy[k] = (N(a * 17 + 40, b * 17, c * 17) * 5.5 + N(a * 47 + 40, b * 47, c * 47 + 5) * 2.6) / step;
      const fine = N(a * 66, b * 66 + 60, c * 66), mid = N(a * 24, b * 24 + 60, c * 24);
      tone[k] = 0.6 * mid + 0.4 * fine;
      n1[k] = 0.95 * N(a * 10 + 80, b * 10, c * 10) + 0.55 * N(a * 27, b * 27 + 80, c * 27);
      n2[k] = 0.95 * N(a * 10, b * 10, c * 10 + 80) + 0.55 * N(a * 27 + 90, b * 27, c * 27);
    }
    const val = { x0, y0, step, nx, ny, shore, near, dx, dy, tone, n1, n2, covers: new WeakMap() };
    cache.set('ground:grid', { key, val });
    return val;
  }

  // How warm and how wet each cell is, both from 0 to 1: { warm, wet }.
  function climateOf(W, G, form, look) {
    const { nx, ny, step, x0, y0, near, shore } = G, air = airOf(form, look), w = Math.ceil(nx / COARSE) + 2, h = Math.ceil(ny / COARSE) + 2, big = step * COARSE, g = { x0, y0, step: big, nx: w, ny: h };
    // What's wet by: forests and marshes, and rivers.
    const damp = new Float32Array(w * h), mask = new Uint8Array(w * h);
    for (const [list, much] of [[W.forests, 0.34], [W.marshes, 0.42]]) {
      mask.fill(0);
      for (const a of list) L.fillRing(a.poly, g, mask);
      for (let k = 0; k < mask.length; k++) if (mask[k]) damp[k] = Math.max(damp[k], much);
    }
    for (const rv of W.rivers) for (let i = 0; i < rv.pts.length; i += 4) {
      const p = rv.pts[i], k = Math.round((p[1] - y0) / big) * w + Math.round((p[0] - x0) / big);
      if (k >= 0 && k < damp.length) damp[k] = Math.max(damp[k], 0.12);
    }
    const soaked = L.blur(damp, w, h, 1, 2), T = new Float32Array(w * h), M = new Float32Array(w * h);
    const shoreAt = (x, y) => { const i = L.clamp(Math.round((x - x0) / step), 0, nx - 1), j = L.clamp(Math.round((y - y0) / step), 0, ny - 1); return shore[j * nx + i]; };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = x0 + i * big, y = y0 + j * big, k = j * w + i, [t, m] = air(x, y, L.smooth(12, 130, Math.max(0, shoreAt(x, y))));
      T[k] = t; M[k] = m + soaked[k];
    }
    const warm = new Float32Array(nx * ny), wet = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!near[k]) continue;
      const u = i / COARSE + G.dx[k] * 0.3, v = j / COARSE + G.dy[k] * 0.3, a = L.clamp(Math.floor(u), 0, w - 2), b = L.clamp(Math.floor(v), 0, h - 2), fu = L.clamp(u - a, 0, 1), fv = L.clamp(v - b, 0, 1), q = b * w + a;
      const mixed = (f) => (f[q] * (1 - fu) + f[q + 1] * fu) * (1 - fv) + (f[q + w] * (1 - fu) + f[q + w + 1] * fu) * fv;
      warm[k] = L.clamp(mixed(T), 0, 1);
      wet[k] = L.clamp(mixed(M), 0, 1);
    }
    return { warm, wet };
  }

  // The rock round the foot of every mountain, as a layer over all of the grid, or null.
  function hillsOf(W, G) {
    const peaks = W.mountains.flatMap((g) => g.peaks), { nx, ny, step, x0, y0 } = G;
    if (!peaks.length) return null;
    const on = new Float32Array(nx * ny);
    for (const pk of peaks) {
      const foot = A.footprint(pk), cx = (foot.c[0] - x0) / step, cy = (foot.c[1] - y0) / step, a = foot.rx / step, b = foot.ry / step;
      for (let j = Math.max(0, Math.floor(cy - b * 1.5)); j <= Math.min(ny - 1, cy + b * 1.5); j++) for (let i = Math.max(0, Math.floor(cx - a * 1.5)); i <= Math.min(nx - 1, cx + a * 1.5); i++) {
        const k = j * nx + i;
        if (!G.near[k]) continue;
        const d = Math.hypot((i + G.dx[k] - cx) / a, (j + G.dy[k] - cy) / b), v = 1 - L.smooth(0.5, 1.12, d);
        if (v > on[k]) on[k] = v;
      }
    }
    return { i0: 0, j0: 0, w: nx, h: ny, on, code: CODE.rock, much: 0.9, tint: 0.5, chill: 0.55 };
  }

  // How near each cell is to a river or a lake, from 0 to 1.
  function riversOf(W, { nx, ny, step, x0, y0 }) {
    const on = new Uint8Array(nx * ny), put = (p) => { const i = Math.round((p[0] - x0) / step), j = Math.round((p[1] - y0) / step); if (i >= 0 && j >= 0 && i < nx && j < ny) on[j * nx + i] = 1; };
    for (const g of W.rivers) g.pts.forEach(put);
    for (const g of W.lakes) L.resample(g.poly, step, true).forEach(put);
    return L.blur(on, nx, ny, 2, 2).map((v) => Math.min(1, v * 3.6));
  }

  // How near each cell is to a town, from 0 to 1. (A bigger town feeds itself from further off.)
  function townsOf(W, { nx, ny, step, x0, y0, near }) {
    const on = new Float32Array(nx * ny);
    for (const tw of W.towns) {
      const reach = 5 + 3.4 * Math.sqrt(tw.r), bb = tw.ring ? L.bbox(tw.ring) : [tw.c[0] - tw.r, tw.c[1] - tw.r, tw.c[0] + tw.r, tw.c[1] + tw.r];
      for (let j = Math.max(0, Math.floor((bb[1] - reach - y0) / step)); j <= Math.min(ny - 1, (bb[3] + reach - y0) / step); j++) for (let i = Math.max(0, Math.floor((bb[0] - reach - x0) / step)); i <= Math.min(nx - 1, (bb[2] + reach - x0) / step); i++) {
        const k = j * nx + i;
        if (!near[k]) continue;
        const p = [x0 + i * step, y0 + j * step], v = 1 - L.smooth(0, 1, (tw.ring ? A.offTown(tw, p) : L.dist(p, tw.c) - tw.r) / reach);
        if (v > on[k]) on[k] = v;
      }
    }
    return on;
  }

  /* ---------- What grows there ---------- */

  // The kinds of ground there's only one climate for: what grows there goes by that climate,
  // wherever you put them.
  const TELLING = ['snow', 'tundra', 'moor', 'steppe', 'savanna', 'desert', 'badlands', 'jungle'];
  // What any place on a map's lands is like for what grows there, as woodOf in trees.js asks:
  // p => { warm, wet, water, sea, ash }. It goes by the climate, colder up in the mountains, and by
  // ground of its own.
  function likeOf(W, form, look) {
    const air = airOf(form, look), hills = W.mountains.flatMap((g) => g.peaks.map((pk) => A.footprint(pk)));
    const own = layersOf(W).map((l) => ({ rings: l.rings, bb: L.bbox(l.rings.flat()), id: IDS[l.code] }));
    const waters = W.rivers.map((g) => g.pts).concat(W.lakes.map((g) => g.poly.concat([g.poly[0]]))).map((pts) => ({ pts, bb: L.bbox(pts) }));
    const inside = (rings, p) => rings.reduce((on, r) => on !== L.inPoly(p, r), false);
    return (p) => {
      const shore = Math.max(0, W.ctx.shore(p)), ground = own.filter((l) => L.inBB(p, l.bb, 0) && inside(l.rings, p)).pop();
      let [warm, wet] = air(p[0], p[1], L.smooth(12, 130, shore)), high = 0, off = 99;
      for (const f of hills) high = Math.max(high, 1 - L.smooth(0.8, 1.9, Math.hypot((p[0] - f.c[0]) / f.rx, (p[1] - f.c[1]) / f.ry)));
      for (const w of waters) if (L.inBB(p, w.bb, 16)) off = Math.min(off, L.nearest(p, w.pts).d);
      if (ground && BELONGS[ground.id]) {
        const [t, m] = BELONGS[ground.id], much = TELLING.includes(ground.id) ? 0.85 : 0.3;
        warm = L.lerp(warm, t, much);
        wet = L.lerp(wet, m, much);
      }
      const water = 1 - L.smooth(4, 16, off);
      return { warm: L.clamp(warm - 0.17 * high, 0, 1), wet: L.clamp(wet + 0.1 * water, 0, 1), water, sea: 1 - L.smooth(6, 24, shore), ash: !!ground && ground.id === 'ash' };
    };
  }
  // What every forest on a map is made of: a Map from its id to what woodOf gives for its trees.
  const grown = new WeakMap();
  function woods(W, world) {
    const form = (world && world.form) || 'globe', look = (world && world.look) || 'sea', was = grown.get(W);
    if (was && was.key === form + look) return was.val;
    const like = W.forests.length ? likeOf(W, form, look) : null, val = new Map(W.forests.map((g) => [g.sh.id, A.woodOf(g.sh, g.items, like)]));
    grown.set(W, { key: form + look, val });
    return val;
  }

  /* ---------- Marks on the ground ---------- */

  // The small marks each kind of ground is drawn with, so that it isn't told by its colour alone:
  // dunes, tufts of grass, furrows, drifts of snow. Each is a drawing for L.glyph, with its foot
  // at 10, 10. (Woodland has small trees, of a kind that grows there.)
  const MARKS = {
    plains: [[['M', 6, 10], ['L', 5, 6], ['M', 9, 10], ['L', 9, 5], ['M', 12, 10], ['L', 13.4, 6]], [['M', 8, 10], ['L', 7, 6.4], ['M', 11, 10], ['L', 12, 6]]],
    meadow: [[['M', 7, 10], ['L', 7, 5.6], ['M', 5.6, 4.2], ['C', 5.6, 2.4, 8.4, 2.4, 8.4, 4.2], ['C', 8.4, 6, 5.6, 6, 5.6, 4.2], ['M', 13, 10], ['L', 13, 7.4], ['M', 11.8, 6.2], ['C', 11.8, 4.7, 14.2, 4.7, 14.2, 6.2], ['C', 14.2, 7.7, 11.8, 7.7, 11.8, 6.2]]],
    farmland: [[['M', 1, 8], ['L', 11, 3], ['M', 4, 9.6], ['L', 14, 4.6], ['M', 7, 11.2], ['L', 17, 6.2]], [['M', 3, 4], ['L', 14, 8.4], ['M', 1.4, 6.6], ['L', 12.4, 11]]],
    steppe: [[['M', 5, 10], ['L', 7, 5], ['M', 8, 10], ['L', 10.4, 4.4], ['M', 12, 10], ['L', 13.6, 6.4]]],
    savanna: [[['M', 10, 11], ['L', 10, 5.4], ['M', 10, 7.6], ['L', 6.6, 4.4], ['M', 10, 7], ['L', 13, 4.4], ['M', 2, 4.2], ['C', 5, 0.6, 15, 0.6, 18, 4.2], ['Z']]],
    desert: [[['M', 0, 9.6], ['C', 4, 8.4, 6.4, 2.6, 9, 3.4], ['C', 12, 5, 14, 9, 20, 9.6], ['M', 9, 3.4], ['C', 8.4, 5.6, 9.4, 7.6, 11.4, 9.4]], [['M', 2, 9], ['C', 5.6, 8.4, 8, 5, 10, 5.4], ['C', 12.6, 6, 14, 8.6, 18, 9]]],
    badlands: [[['M', 2, 10.4], ['L', 4.6, 3.4], ['L', 13.4, 3.4], ['L', 17, 10.4], ['M', 7.2, 3.4], ['L', 6.8, 7], ['M', 11, 3.4], ['L', 12, 8.4]]],
    jungle: [[['M', 10, 11], ['C', 9.4, 8.6, 9.6, 6.6, 10.4, 4.6], ['M', 10.4, 4.6], ['C', 7.6, 2.4, 5, 3, 3.6, 5.6], ['M', 10.4, 4.6], ['C', 13.4, 2.6, 16, 3.4, 17, 6], ['M', 10.4, 4.6], ['C', 9.6, 1.6, 7.4, 0.8, 5.6, 1.4], ['M', 10.4, 4.6], ['C', 11.4, 1.8, 13.6, 1, 15.4, 1.8]]],
    moor: [[['M', 2, 10], ['C', 3, 5.4, 7, 5.4, 8, 10], ['M', 9, 10], ['C', 10.4, 4, 15.6, 4, 17, 10]]],
    tundra: [[['M', 3, 9], ['L', 7, 9], ['M', 10, 6.6], ['L', 12.4, 6.6], ['M', 13, 10], ['L', 16.6, 10]]],
    snow: [[['M', 1, 7], ['C', 4, 3.6, 7, 3.6, 10, 7], ['M', 9, 10.4], ['C', 12, 7, 15, 7, 18, 10.4]]],
    rock: [[['M', 3, 10], ['L', 5, 5.6], ['L', 9, 6.8], ['L', 10, 10], ['M', 12.4, 10], ['L', 13.6, 7.6], ['L', 16, 10]]],
    ash: [[['M', 4, 9.4], ['L', 5.6, 8.4], ['M', 9, 5.6], ['L', 10.4, 6.6], ['M', 13, 9.8], ['L', 14.6, 8.8], ['M', 8.4, 10.6], ['L', 9.2, 11]]],
    wetland: [L.TUFT.map((c) => c.map((v, i) => (i && i % 2 === 0 ? v + 1 : v)))]
  };
  const ROOM = 23; // about how far apart they are (map units)
  // A tree's drawing (trees.js), made small.
  const sapling = ([id, n]) => A.DRAWN[id][n][0][1].map((c) => c.map((v, i) => (i === 0 ? v : i % 2 ? 10 + (v - 10) * 0.62 : 10 + (v - 22) * 0.62)));

  // Where the marks go: [{ x, y, s (how big), g (its drawing) }], kept off everything that's drawn.
  // like is likeOf's, for what grows there.
  function marksOf(W, G, codes, like) {
    const { nx, ny, step, x0, y0, shore } = G, rnd = L.rng(L.hash('marks')), out = [];
    // What a mark keeps clear of, filed by where it is: trees, tufts and mountains.
    const cell = 40, near = new Map(), put = (p, d) => { const k = Math.floor(p[0] / cell) + ',' + Math.floor(p[1] / cell); if (near.has(k)) near.get(k).push([p, d]); else near.set(k, [[p, d]]); };
    for (const g of W.forests.concat(W.marshes)) for (const it of g.items) put([it[0], it[1] - 4], 11);
    const peaks = W.mountains.flatMap((g) => g.peaks);
    for (const pk of peaks) for (const v of [0, 0.4, 0.8]) for (const u of [-0.7, 0, 0.7]) put([pk.at[0] + u * pk.half * (1 - v), pk.at[1] - v * pk.h], pk.half * 0.45 + 5);
    const clear = (p) => {
      const a = Math.floor(p[0] / cell), b = Math.floor(p[1] / cell);
      for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (const [q, d] of near.get(i + ',' + j) || []) if (L.dist(p, q) < d) return false;
      return !W.ctx.blocked(p, 5.5);
    };
    const code = (x, y) => { const i = Math.round((x - x0) / step), j = Math.round((y - y0) / step); return i < 0 || j < 0 || i >= nx || j >= ny ? 255 : codes[j * nx + i]; };
    let row = 0;
    for (let y = y0; y < y0 + ny * step; y += ROOM * 0.8, row++) for (let x = x0 + (row % 2 ? ROOM / 2 : 0); x < x0 + nx * step; x += ROOM) {
      const p = [x + (rnd() - 0.5) * ROOM * 0.7, y + (rnd() - 0.5) * ROOM * 0.55], size = 0.8 + rnd() * 0.35, pick = rnd(), c = code(p[0], p[1]);
      if (c === 255 || pick > 0.86) continue;
      const i = Math.round((p[0] - x0) / step), j = Math.round((p[1] - y0) / step);
      if (shore[j * nx + i] < 9 || [[-7, 0], [7, 0], [0, -6], [0, 4]].some(([dx, dy]) => code(p[0] + dx, p[1] + dy) !== c) || !clear(p)) continue;
      const kinds = c === CODE.woodland ? [sapling(A.woodOf({ id: 'marks' }, [p], like)[0])] : MARKS[IDS[c]];
      if (kinds) out.push({ x: p[0], y: p[1], s: size, g: kinds[Math.floor(pick / 0.86 * kinds.length) % kinds.length], id: IDS[c] });
    }
    return out;
  }
  // The marks as one SVG path, sized for zoom z like the trees, but for those in the boxes in
  // clear (where names are) and, when there's a box to draw, those outside it.
  function markPath(marks, z, clear, box) {
    const f = 0.62 * Math.pow(z, -0.5);
    let d = '';
    for (const m of marks) {
      const s = m.s * f, w = 10 * s, h = 10 * s;
      const over = (b) => m.x - w < b[2] && m.x + w > b[0] && m.y - h < b[3] && m.y > b[1];
      if ((box && !over(box)) || (clear && clear.some(over))) continue;
      d += L.glyph(m.g, 10, 10, m.x, m.y, s);
    }
    return d;
  }

  return { ground, woods, markPath, IDS };
});
