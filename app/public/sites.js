/*
  Writing Planning Tool: how buildings sit in a town.

  A building you draw on a street map is a quick loop, often half over a wall or a street, and a
  town has streets and houses of its own as well. This is what makes them all fit together:

  - seat() stands a building as near as it can to where you drew it: clear of the walls, the
    water, the streets and the other buildings, square to what's nearest, and with its front to
    the street that comes to it;
  - yard() is the paved ground round it, which streets open into and houses look on to;
  - around() is a line that goes round a wall, for a lane there;
  - web() finds the streets near a point;
  - crowd() keeps houses off each other, however each is turned;
  - grove() plants the trees in a garden.

  Plain functions, given atlas.js's geometry (L), for the map page and the tests alike.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sites = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return (L) => {
    const TURN = Math.PI / 2;

    /* ---------- Where a building stands ---------- */

    // How far a building is turned from standing square to a direction (0 to 45 degrees, in radians).
    const askew = (ang, to) => { const d = (((ang - to) % TURN) + TURN) % TURN; return Math.min(d, TURN - d); };
    // The way a line runs near a point.
    function wayAt(p, { pts, closed }) {
      const line = closed ? pts.concat([pts[0]]) : pts, i = L.nearest(p, line).i, a = line[Math.max(0, i - 2)], b = line[Math.min(line.length - 1, i + 3)];
      return Math.atan2(b[1] - a[1], b[0] - a[0]);
    }

    // Somewhere for a building to stand, near where it was drawn. shapes are the boxes it could
    // have there, [{ at, w, d, ang, cost }]: the first as it was drawn, others turned another way
    // (cost says how much worse that is). o: {
    //   lines   what it keeps clear of: [{ pts, closed, keep (how far), guide (whether it should
    //           stand square to it), soft (whether it can stand on it if it must: a street, which
    //           then comes into its yard and out again) }]
    //   wet(p)  whether there's water at p (or null when there's none near)
    //   holds(p)  whether its middle can be at p
    //   ratio   how much longer than it's deep it can be: [least, most]
    //   square  another direction to stand square to, or null
    //   loose   whether the loop says little about which way it's turned
    //   door    where its front should look, or null
    //   least   the shortest it can be }
    // It's moved, turned and made smaller as little as can be: { at, w, d, ang (its front is the
    // side at the bottom, before it's turned) }, or null when there's no room for it.
    function seat(shapes, o) {
      const box = shapes[0], size = Math.hypot(box.w, box.d), reach = Math.min(size * 0.55 + 0.8, 7), step = L.clamp(size / 34, 0.16, 0.4);
      const half = Math.max(...shapes.map((b) => Math.hypot(b.w, b.d))) / 2 + reach + step * 3, n = Math.ceil(half * 2 / step) + 1, x0 = box.at[0] - half, y0 = box.at[1] - half;
      const HARD = 1, SOFT = 2, shut = new Uint8Array(n * n), cell = (v, from) => (v - from) / step;
      for (const { pts, closed, keep, soft } of o.lines.slice().sort((p, q) => !!p.soft - !!q.soft)) {
        for (let q = closed || pts.length === 1 ? 0 : 1; q < pts.length; q++) {
          const a = pts[(q || pts.length) - 1], b = pts[q];
          const i0 = Math.max(0, Math.ceil(cell(Math.min(a[0], b[0]) - keep, x0))), i1 = Math.min(n - 1, Math.floor(cell(Math.max(a[0], b[0]) + keep, x0)));
          const j0 = Math.max(0, Math.ceil(cell(Math.min(a[1], b[1]) - keep, y0))), j1 = Math.min(n - 1, Math.floor(cell(Math.max(a[1], b[1]) + keep, y0)));
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!shut[j * n + i] && L.segDist([x0 + i * step, y0 + j * step], a, b) < keep) shut[j * n + i] = soft ? SOFT : HARD;
        }
      }
      if (o.wet) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (shut[j * n + i] !== HARD && o.wet([x0 + i * step, y0 + j * step])) shut[j * n + i] = HARD;
      // (how far each place is from one where it can't be: most are ruled out by their middle alone)
      const clear = L.distance(shut.map((v) => (v === HARD ? 0 : 1)), n, n), cramped = (at, r) => { const x = Math.round(cell(at[0], x0)), y = Math.round(cell(at[1], y0)); return x < 0 || y < 0 || x >= n || y >= n || clear[y * n + x] * step < r - step * 1.5; };
      // How much of a box is on a street (0 to 1), or -1 when it can't be there at all.
      const tread = (at, w, d, ang) => {
        if (cramped(at, Math.min(w, d) / 2)) return -1;
        const c = Math.cos(ang), s = Math.sin(ang), nu = Math.ceil(w / step / 1.6), nv = Math.ceil(d / step / 1.6);
        let on = 0;
        for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
          const u = (i / nu - 0.5) * w, v = (j / nv - 0.5) * d, x = Math.round(cell(at[0] + u * c - v * s, x0)), y = Math.round(cell(at[1] + u * s + v * c, y0)), there = x < 0 || y < 0 || x >= n || y >= n ? HARD : shut[y * n + x];
          if (there === HARD) return -1;
          if (there) on++;
        }
        return on / (nu + 1) / (nv + 1);
      };
      // Every way it could be turned and every size, the likeliest first.
      const near = o.lines.filter((l) => l.guide && l.pts.length > 1).map((l) => ({ l, d: L.lineDist(box.at, l.pts, l.closed) })).filter((x) => x.d < box.d / 2 + 2).sort((p, q) => p.d - q.d).slice(0, 2).map(({ l }) => wayAt(box.at, l));
      const guides = (o.square == null ? [] : [o.square]).concat(near), ways = [], costOf = (b, w, d) => (1 - Math.sqrt(w * d / (b.w * b.d))) * 2.6;
      const canBe = (b, w, d) => (w === b.w && d === b.d) || (w >= o.least && w / d > o.ratio[0] * 0.99 && w / d < o.ratio[1] * 1.01);
      for (const b of shapes) {
        const turned = [b.ang].concat(guides.map((g) => g + Math.round((b.ang - g) / TURN) * TURN));
        turned.forEach((ang, i) => {
          if (turned.slice(0, i).some((x) => Math.abs(x - ang) < 0.02)) return;
          const off = (b.cost || 0) + Math.abs(ang - b.ang) * (o.loose ? 0.3 : 0.6) + (guides.some((g) => askew(ang, g) < 0.02) || !guides.length ? 0 : o.loose ? 0.32 : 0.1);
          for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const w = b.w * (1 - i * 0.1), d = b.d * (1 - j * 0.1); if (canBe(b, w, d)) ways.push({ b, w, d, ang, off, cost: off + costOf(b, w, d) }); }
        });
      }
      ways.sort((p, q) => p.cost - q.cost);
      const hop = Math.max(step, reach / 9), hops = [];
      for (let y = -Math.floor(reach / hop); y * hop <= reach; y++) for (let x = -Math.floor(reach / hop); x * hop <= reach; x++) { const far = Math.hypot(x, y) * hop; if (far <= reach) hops.push([far, x * hop, y * hop]); }
      hops.sort((p, q) => p[0] - q[0]);
      // (which way round: the front to its door)
      const looks = (at, ang) => { const n = o.door ? (o.door[1] - at[1]) * Math.cos(ang) - (o.door[0] - at[0]) * Math.sin(ang) : 0, far = o.door ? L.dist(o.door, at) : 0; return far < 0.1 ? 0 : n / far; };
      let best = null, least = Infinity;
      const weigh = (way, x, y) => {
        const at = [box.at[0] + x, box.at[1] + y], cost = way.cost + Math.hypot(x, y) / size * 2.2 + (o.door ? Math.max(0, 0.75 - Math.abs(looks(at, way.ang))) * 0.35 : 0); // (one side of it looks more or less at its door)
        if (cost >= least || !o.holds(at)) return;
        const on = tread(at, way.w, way.d, way.ang), all = on < 0 ? Infinity : cost + (on ? 0.12 + on * 0.9 : 0);
        if (all < least) { least = all; best = { way, x, y, at }; }
      };
      for (const way of ways) for (const [far, x, y] of hops) { if (way.cost + far / size * 2.2 >= least) break; weigh(way, x, y); }
      if (!best) return null;
      // (and then as big, and as near, as it can be there)
      for (let round = 0; round < 3; round++) {
        const { way, x, y } = best;
        for (const i of [0.05, 0, -0.05]) for (const j of [0.05, 0, -0.05]) {
          const w = Math.min(way.b.w, way.w + i * way.b.w), d = Math.min(way.b.d, way.d + j * way.b.d);
          if (canBe(way.b, w, d)) for (const u of [0, -1, 1]) for (const v of [0, -1, 1]) weigh(Object.assign({}, way, { w, d, cost: way.off + costOf(way.b, w, d) }), x + u * hop / (2 << round), y + v * hop / (2 << round));
        }
      }
      const { way, at } = best;
      return { at, w: way.w, d: way.d, ang: looks(at, way.ang) < 0 ? way.ang + Math.PI : way.ang };
    }

    /* ---------- The ground round it ---------- */

    // How wide a building's yard is at its sides, and (fore) in front of it.
    const margin = ({ w, d }) => L.clamp(Math.min(w, d) * 0.12, 0.26, 0.7), fore = (box) => margin(box) * 1.6;
    // A building's yard: { ring, bb, sides (the middle of each of its sides, the front first) }. It
    // has its corners cut, and an oval building's is oval.
    function yard(oval, box) {
      const { at, w, d, ang } = box, m = margin(box), f = fore(box), c = Math.cos(ang), s = Math.sin(ang), put = (x, y) => [at[0] + x * c - y * s, at[1] + x * s + y * c];
      let ring;
      if (oval) ring = Array.from({ length: 36 }, (_, i) => put(Math.cos(i * Math.PI / 18) * (w / 2 + m), Math.sin(i * Math.PI / 18) * (d / 2 + m)));
      else {
        const x = w / 2 + m, y0 = -d / 2 - m, y1 = d / 2 + f, k = m * 0.9;
        ring = [[-x + k, y0], [x - k, y0], [x, y0 + k], [x, y1 - k], [x - k, y1], [-x + k, y1], [-x, y1 - k], [-x, y0 + k]].map((p) => put(...p));
      }
      return { ring, bb: L.bbox(ring), sides: [put(0, d / 2 + (oval ? m : f)), put(w / 2 + m, 0), put(-w / 2 - m, 0), put(0, -d / 2 - m)] };
    }

    // The line that goes round a ring, so far outside it.
    function around(ring, off) {
      const n = ring.length, side = L.area(ring) > 0 ? 1 : -1, out = [];
      for (let i = 0; i < n; i++) {
        const a = ring[(i + n - 1) % n], b = ring[(i + 1) % n], l = L.dist(a, b) || 1, p = [ring[i][0] + (b[1] - a[1]) / l * off * side, ring[i][1] - (b[0] - a[0]) / l * off * side];
        if (L.lineDist(p, ring, true) > off * 0.96) out.push(p);
      }
      return out.length > 3 ? L.straight(out, 0.06, 0.3, true) : [];
    }

    // Lines filed by where they are, so that what's near a point is found without going through them
    // all: { put(id, pts) (again, for one that has changed), near(p, far, but) (the nearest point
    // of any but one, no further than far: { d, p, id }, or null), each(box, fn(a, b, id)) (every
    // piece that could be in a box) }.
    function web() {
      const SIZE = 2, grid = new Map(), last = new Map(), cell = (v) => Math.floor(v / SIZE);
      const each = ([x0, y0, x1, y1], fn) => {
        for (let gx = cell(x0); gx <= cell(x1); gx++) for (let gy = cell(y0); gy <= cell(y1); gy++) {
          const there = grid.get(gx + ',' + gy);
          if (there) for (const s of there) if (last.get(s[2]) === s[3]) fn(s[0], s[1], s[2]);
        }
      };
      return {
        each,
        put(id, pts) {
          last.set(id, pts);
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i], s = [a, b, id, pts];
            for (let gx = cell(Math.min(a[0], b[0])); gx <= cell(Math.max(a[0], b[0])); gx++) for (let gy = cell(Math.min(a[1], b[1])); gy <= cell(Math.max(a[1], b[1])); gy++) {
              const k = gx + ',' + gy, there = grid.get(k);
              if (there) there.push(s); else grid.set(k, [s]);
            }
          }
        },
        near(p, far, but) {
          let got = null, d = far;
          each([p[0] - far, p[1] - far, p[0] + far, p[1] + far], (a, b, id) => { if (id === but) return; const e = L.segDist(p, a, b); if (e < d) { d = e; got = [a, b, id]; } });
          return got && { d, p: L.nearest(p, [got[0], got[1]]).p, id: got[2] };
        }
      };
    }

    /* ---------- Houses ---------- */

    // Houses that have been put somewhere, none on top of another: { free(h), add(h) }, where a
    // house is { x, y (its middle), w, d (half as long and as deep as it is), c, s (the cosine and
    // sine of how it's turned) }. None is longer or deeper than cell.
    const GAP = 0.03;
    function crowd(cell) {
      const grid = new Map(), size = cell * 1.45, at = (h) => [Math.floor(h.x / size), Math.floor(h.y / size)];
      // (two boxes are apart when there's a line between them along a side of one of them)
      const apart = (a, b) => {
        const x = b.x - a.x, y = b.y - a.y, c = Math.abs(a.c * b.c + a.s * b.s), s = Math.abs(a.c * b.s - a.s * b.c);
        return Math.abs(x * a.c + y * a.s) > a.w + b.w * c + b.d * s + GAP || Math.abs(y * a.c - x * a.s) > a.d + b.w * s + b.d * c + GAP ||
          Math.abs(x * b.c + y * b.s) > b.w + a.w * c + a.d * s + GAP || Math.abs(y * b.c - x * b.s) > b.d + a.w * s + a.d * c + GAP;
      };
      return {
        free(h) {
          const [gx, gy] = at(h);
          for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
            const there = grid.get((gx + i) + ',' + (gy + j));
            if (there) for (const o of there) if (!apart(h, o)) return false;
          }
          return true;
        },
        add(h) { const k = at(h).join(), there = grid.get(k); if (there) there.push(h); else grid.set(k, [h]); }
      };
    }

    /* ---------- Gardens ---------- */

    // A tree seen from above, as SVG paths: [its crown, the side of it away from the light].
    function crown([x, y, r], f) {
      const n = r > 0.3 ? 7 : 6, turn = (x * 7.3 + y * 3.1) % 6.283, at = (t, k) => f(x + Math.cos(t) * r * k) + ' ' + f(y + Math.sin(t) * r * k), bump = f(r * 0.86 * Math.sin(Math.PI / n) * 1.12), dark = Math.atan2(-L.LIGHT[1], -L.LIGHT[0]);
      let d = 'M' + at(turn, 0.86);
      for (let i = 1; i <= n; i++) d += 'A' + bump + ' ' + bump + ' 0 0 1 ' + at(turn + i * 6.2832 / n, 0.86);
      return [d + 'Z', 'M' + at(dark - 1.4, 0.95) + 'A' + f(r * 0.96) + ' ' + f(r * 0.96) + ' 0 0 1 ' + at(dark + 1.4, 0.95) + 'Z'];
    }
    // The trees in a garden, seen from above: [x, y, r]. clear(p, r) says whether there's room for one there.
    function grove(ring, seed, clear) {
      const rnd = L.rng(seed), bb = L.bbox(ring), out = [], many = Math.min(140, Math.abs(L.area(ring)) * 0.75);
      for (let i = 0; i < many * 4 && out.length < many; i++) {
        const p = [L.lerp(bb[0], bb[2], rnd()), L.lerp(bb[1], bb[3], rnd())], r = 0.22 + rnd() * rnd() * 0.24;
        if (!L.inPoly(p, ring) || L.lineDist(p, ring, true) < r + 0.14 || out.some((o) => L.dist(o, p) < (o[2] + r) * 1.05) || (clear && !clear(p, r))) continue;
        out.push([p[0], p[1], r]);
      }
      return out;
    }

    return { seat, margin, fore, yard, around, web, crowd, crown, grove };
  };
});
