/*
  Writing Planning Tool: the worlds in space, and their night skies.

  Plain functions that draw on a canvas, for the map page (window.Space), with the sums the
  tests in app/tests check (through require()): how a world's map is wrapped round it, where the
  planets and moons go, and the stars over each world. Nothing here saves anything.

  A world's map is the plate atlas.js inks. A globe's map is the whole world unrolled, like a map
  of the Earth (an equirectangular projection, R units to a radian): its middle (500, 310) faces
  you, its top and bottom edges are the poles, and its left and right edges (HALF either side of
  the middle, GLOBE) are the same line of longitude, where they meet round the back. As a flat
  earth, the plate (1,000 units across) lies on a disc DISC units round its middle, with the sea
  pouring over the rim. As floating islands, each land is an island in the sky, with rock and
  roots hanging under it.

  Zooming out of a map, the plate curls into its world: m runs from 0 (the plate lying flat, as
  the map shows it) to 1 (the world itself). A globe's map bends into a ball, vast at first, that
  closes to the globe's own size; its edges have met, over the poles and round the back, before
  there's any seeing round it.

  The sky is a sphere of stars round a world, in degrees of longitude and latitude (which the
  constellations are saved in), turned by the hour of the night over a watcher at latitude 52.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./atlas.js'), require('./names.js'), require('./trim.js'));
  else root.Space = factory(root.Atlas, root.Names, root.Trim);
})(typeof self !== 'undefined' ? self : this, function (A, N, T) {
  const L = A.lib;
  const { R, MID: [CX, CY], GLOBE } = A; // plate units to a radian on a globe; the middle of the plate (the front of a globe, the middle of a disc); and a globe's whole map, pole to pole
  const DISC = 820;         // a flat earth's radius
  const RIM = 70;           // and how thick it is
  const ISLES = 640;        // how far floating islands spread, about
  const SUN = 1100;         // the sun's radius in space
  const TILT = 0.34;        // how flat the orbits look
  const TAU = Math.PI * 2, DEG = Math.PI / 180, QUARTER = Math.PI / 2;
  const HALF = Math.PI * R; // half the way round a globe: its map reaches this far either side of its middle
  const FAR = Math.PI * R - 1; // how far a disc world's craters and waves reach from its middle
  const ROLLED = 0.5;       // how far through its curl the edges of a globe's map have met
  const BACK = 150 * DEG;   // and how far round from the middle of the view it's still worth drawing then

  /* ---------- A map round a sphere ---------- */

  const lonLat = (v) => [Math.atan2(v[0], v[2]), Math.asin(L.clamp(v[1], -1, 1))];
  const fromLonLat = (lon, lat) => [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
  // A point of a globe's map on the unit sphere, [x, y, z]: the map's middle is at the front
  // (0, 0, 1) and its top is the north pole (0, 1, 0).
  const toSphere = (x, y) => fromLonLat((x - CX) / R, L.clamp((CY - y) / R, -QUARTER, QUARTER));
  // And back: the point of the map for a point on the sphere.
  const fromSphere = (v) => { const ll = lonLat(v); return [CX + ll[0] * R, CY - ll[1] * R]; };
  // The points of a ring or line on the sphere, one after another. They're worked out once: a map
  // keeps its rings from frame to frame, and makes new ones when they change.
  const spheres = new WeakMap();
  function sphereOf(pts) {
    let v = spheres.get(pts);
    if (!v) {
      v = new Float64Array(pts.length * 3);
      for (let i = 0; i < pts.length; i++) v.set(toSphere(pts[i][0], pts[i][1]), i * 3);
      spheres.set(pts, v);
    }
    return v;
  }
  // How far to move a point dx across a globe's map from the middle of the view to have it the
  // near way round (the map's edges meet round the back), and an x brought round onto the map.
  const nearWay = (dx) => -Math.round(dx / (2 * HALF)) * 2 * HALF;
  const wrapX = (x) => x - Math.floor((x - GLOBE.x0) / (2 * HALF)) * 2 * HALF;
  // A line of points across a globe's map kept in one piece: a point that went round the back
  // to the other edge is moved next to the one before it.
  const unwrap = (pts) => { for (let i = 1; i < pts.length; i++) pts[i][0] += nearWay(pts[i][0] - pts[i - 1][0]); return pts; };
  // A point of the sphere on a disc world's plate (for its craters, cracks and waves), keeping
  // every distance from the middle.
  function discPoint(v) {
    const c = Math.acos(L.clamp(v[2], -1, 1)), s = Math.hypot(v[0], v[1]);
    if (s < 1e-12) return [CX, CY + (v[2] < 0 ? FAR : 0)];
    return [CX + v[0] / s * c * R, CY - v[1] / s * c * R];
  }
  // The turn (a 3 by 3 matrix, by rows) that brings lon, lat to the front, north pole up.
  function turn(lon, lat) {
    const cl = Math.cos(lon), sl = Math.sin(lon), ca = Math.cos(lat), sa = Math.sin(lat);
    return [cl, 0, -sl, -sa * sl, ca, -sa * cl, ca * sl, sa, ca * cl];
  }
  // Where a globe faces when the point x, y of its map is in the middle of the view, and back.
  const facing = (x, y) => lonLat(toSphere(x, y));
  const facingPoint = (lon, lat) => fromSphere(fromLonLat(lon, lat));

  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  /* ---------- Projections: from the plate to the screen ---------- */

  // A globe this frame. o: { cx, cy (its middle on the screen), k (pixels to a plate unit), m,
  // spin: { lon, lat } (where it faces), bx, by (the middle of the view) and camx, camy (the
  // point of the map there, while it's still flat) }.
  //
  // While m goes from 0 to 1 the map curls. The sheet bends evenly into a ball, r in radius on
  // the screen, that closes to the globe's own size. As it goes it lets go of its square shape
  // (flat, from 1 to 0 by ROLLED), until each point lies as far from the middle of the view, and
  // in the same direction, as it does on the world.
  //
  // at(x, y, fold, sh) gives [sx, sy, z]: z below 0 is round the back, which fold lays onto the
  // rim (for filling areas). While it's still flat, a point is taken the near way round from the
  // middle of the view, or moved sh across the map (to keep a ring or line in one piece). on() is
  // the same for a point whose place on the sphere, X, Y, Z, is known.
  function globeProj(o) {
    const k = o.k, Rp = R * k, m = o.m, rot = turn(o.spin.lon, o.spin.lat), out = [0, 0, 0];
    const flat = 1 - L.smooth(0, ROLLED, m), r = m > 0 ? Rp / m * Math.sin(Math.min(m * Math.PI, QUARTER)) : Rp * Math.PI;
    const camx = m < 1 ? o.camx : CX + o.spin.lon * R, camy = m < 1 ? o.camy : CY - o.spin.lat * R;
    const on = (X, Y, Z, x, y, fold, sh) => {
      let px = rot[0] * X + rot[1] * Y + rot[2] * Z, py = rot[3] * X + rot[4] * Y + rot[5] * Z, z = rot[6] * X + rot[7] * Y + rot[8] * Z;
      if (m < 1) {
        // How far round from the middle of the view it is, and how far out that comes on the ball.
        const l = Math.sqrt(px * px + py * py), c = Math.atan2(l, z), a = c * m;
        const far = m > 0 ? Math.sin(fold && a > QUARTER ? QUARTER : a) / m : c;
        if (l > 1e-9) { px *= far / l; py *= far / l; }
        z = c > BACK ? -1 : QUARTER - a;
      } else if (fold && z < 0) {
        const l = Math.sqrt(px * px + py * py) || 1;
        px /= l; py /= l;
      }
      let sx = o.cx + px * Rp, sy = o.cy - py * Rp;
      if (flat > 0) {
        const dx = x - camx;
        sx = flat * (o.bx + (dx + (sh == null ? nearWay(dx) : sh)) * k) + (1 - flat) * sx;
        sy = flat * (o.by + (y - camy) * k) + (1 - flat) * sy;
      }
      out[0] = sx; out[1] = sy; out[2] = z;
      return out;
    };
    const at = (x, y, fold, sh) => { const v = toSphere(x, y); return on(v[0], v[1], v[2], x, y, fold, sh); };
    return { form: 'globe', k, m, r, flat, cx: o.cx, cy: o.cy, camx, camy, h: 0, at, on };
  }

  // A flat earth or floating islands this frame: the plate turned th round its middle and seen
  // from el above (90 degrees is straight down). at(x, y) gives [sx, sy, depth] (more is
  // nearer), at height h (set on the projection) above the plate.
  function discProj(o) {
    const m = o.m, im = 1 - m, k = o.k;
    const th = o.spin.th * m, el = Math.PI / 2 + (o.spin.el - Math.PI / 2) * m;
    const ct = Math.cos(th), st = Math.sin(th), se = Math.sin(el), ce = Math.cos(el);
    const dcx = im * (o.bx + (CX - o.camx) * k) + m * o.cx, dcy = im * (o.by + (CY - o.camy) * k) + m * o.cy;
    const out = [0, 0, 0];
    const P = {
      form: 'disc', k, m, se, ce, dcx, dcy, out, h: 0,
      at(x, y) {
        const u = x - CX, v = y - CY, u2 = u * ct - v * st, v2 = u * st + v * ct;
        out[0] = dcx + u2 * k; out[1] = dcy + (v2 * se - P.h * ce) * k; out[2] = v2;
        return out;
      },
      // The plate point under a point of the screen (on the plate itself, height 0).
      back(sx, sy) {
        const u2 = (sx - dcx) / k, v2 = se > 1e-6 ? (sy - dcy) / k / se : 0;
        return [CX + u2 * ct + v2 * st, CY - u2 * st + v2 * ct];
      }
    };
    return P;
  }

  // Traces a ring or a line of plate points onto the canvas path. Round the back of a globe, an
  // area is laid onto the rim and a line is left out.
  function trace(ctx, P, pts, closed, line) {
    if (pts.length < 2) return;
    if (P.form !== 'globe') {
      for (let i = 0; i < pts.length; i++) {
        const q = P.at(pts[i][0], pts[i][1]);
        if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]);
      }
      if (closed) ctx.closePath();
    } else if (closed && !line) {
      for (const [part, sh] of pieces(P.camx, pts, true)) traceArea(ctx, P, part, sh);
    } else {
      let parts = P.flat > 0 ? pieces(P.camx, pts, false) : [[pts, 0]];
      if (closed && parts[0][0] !== pts) parts = pieces(P.camx, pts.concat([pts[0]]), false); // (broken, it's a line that ends where it began)
      for (const [part, sh] of parts) traceLine(ctx, P, part, closed && part === pts, sh);
    }
  }
  // A ring or line on a globe's map in pieces that each lie the near way round from camx, with
  // how far each is moved across the map ([pts, sh]): one that reaches past the line of longitude
  // round the back is cut in two there (a ring), or broken there (a line).
  function pieces(camx, pts, ring) {
    const n = pts.length, s0 = nearWay(pts[0][0] - camx);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const u = pts[i][0] - camx + s0; if (u < lo) lo = u; if (u > hi) hi = u; }
    if (lo >= -HALF && hi <= HALF) return [[pts, s0]];
    const out = [];
    if (!ring) {
      // A line is cut where it crosses the far edge, each piece running to the edge on its side.
      let cur = [pts[0]], csh = nearWay(pts[0][0] - camx);
      for (let i = 1; i < n; i++) {
        const p = pts[i - 1], q = pts[i], sh = nearWay(q[0] - camx);
        if (sh !== csh) {
          const up = p[0] - camx + csh, uq = q[0] - camx + csh, c = uq > up ? HALF : -HALF, t = L.clamp((c - up) / (uq - up), 0, 1);
          const x = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
          cur.push(x);
          out.push([cur, csh]);
          cur = [x.slice()];
          csh = sh;
        }
        cur.push(q);
      }
      out.push([cur, csh]);
      return out.filter(([part]) => part.length > 1);
    }
    const c = hi > HALF ? HALF : -HALF, inside = (u) => (c > 0 ? u <= c : u >= c), a = [], b = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n], up = p[0] - camx + s0, uq = q[0] - camx + s0, ip = inside(up);
      (ip ? a : b).push(p);
      if (ip !== inside(uq)) {
        const t = (c - up) / (uq - up), x = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        a.push(x);
        b.push(x.slice());
      }
    }
    if (a.length > 2) out.push([a, s0]);
    if (b.length > 2) out.push([b, s0 - Math.sign(c) * 2 * HALF]);
    return out;
  }
  function traceLine(ctx, P, pts, closed, sh) {
    const n = pts.length, v = sphereOf(pts);
    let on = false;
    for (let j = 0; j < (closed ? n + 1 : n); j++) {
      const i = j % n, q = P.on(v[i * 3], v[i * 3 + 1], v[i * 3 + 2], pts[i][0], pts[i][1], false, sh);
      if (q[2] < 0) on = false;
      else if (on) ctx.lineTo(q[0], q[1]);
      else { ctx.moveTo(q[0], q[1]); on = true; }
    }
  }
  // An area on a globe, or a piece of one cut round the back (which stays just on its own side of
  // the cut, so that it's laid onto its own side of the rim). One that's all round the back is
  // left out, unless it reaches right round the side in view.
  let buf = new Float64Array(2 * 2048);
  function traceArea(ctx, P, pts, sh) {
    const n = pts.length, v = sphereOf(pts), lim = HALF - 0.5, apart = 40 * P.k;
    const at = (x, y) => { const u = x - P.camx + sh; return P.at(u > lim ? x - u + lim : u < -lim ? x - u - lim : x, y, true, sh); };
    if (buf.length < n * 2) buf = new Float64Array(n * 4);
    let front = false;
    for (let i = 0; i < n; i++) {
      const x = pts[i][0], y = pts[i][1], q = Math.abs(x - P.camx + sh) > lim ? at(x, y) : P.on(v[i * 3], v[i * 3 + 1], v[i * 3 + 2], x, y, true, sh);
      buf[i * 2] = q[0]; buf[i * 2 + 1] = q[1];
      if (q[2] > 0) front = true;
    }
    if (!front && !L.inPoly([P.camx - sh, P.camy], pts)) return;
    // Points close together on the map can come out far apart round the rim (those nearly
    // opposite the middle of the view): the way between them goes round it, not across the globe.
    const between = (p, q, ax, ay, bx, by, tries) => {
      if (!tries || Math.abs(bx - ax) + Math.abs(by - ay) < apart) return;
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], c = at(mid[0], mid[1]), mx = c[0], my = c[1];
      between(p, mid, ax, ay, mx, my, tries - 1);
      ctx.lineTo(mx, my);
      between(mid, q, mx, my, bx, by, tries - 1);
    };
    ctx.moveTo(buf[0], buf[1]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      between(pts[i], pts[j], buf[i * 2], buf[i * 2 + 1], buf[j * 2], buf[j * 2 + 1], 16);
      if (j) ctx.lineTo(buf[j * 2], buf[j * 2 + 1]);
    }
    ctx.closePath();
  }
  // Whether a plate point shows: not round the back of a globe.
  const shows = (P, q) => P.form !== 'globe' || q[2] > 0.04;

  // The lines of longitude and latitude, every 30 degrees.
  const GRID = (() => {
    const lines = [];
    for (let lon = -180; lon < 180; lon += 30) {
      const pts = [];
      for (let lat = -88; lat <= 88; lat += 4) pts.push(fromSphere(fromLonLat(lon * DEG, lat * DEG)));
      lines.push(pts);
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const pts = [];
      for (let lon = -180; lon <= 180; lon += 4) pts.push(fromSphere(fromLonLat(lon * DEG, lat * DEG)));
      lines.push(pts);
    }
    return lines;
  })();

  /* ---------- Looks: the ground where nothing is drawn ---------- */

  // Colours on light pages, then on dark ones. The sea look is the map's own sea.
  const LOOKS = {
    sea: { name: 'Open sea', base: null },
    rock: { name: 'Bare rock', base: ['#bfb7aa', '#625c53'], ink: ['#6f675b', '#34302a'] },
    ice: { name: 'Ice', base: ['#e5edf0', '#a6bac3'], ink: ['#8aa3ae', '#5b7480'] },
    sand: { name: 'Sand', base: ['#dfc48e', '#93774a'], ink: ['#a98b55', '#5e4a2b'] },
    ember: { name: 'Embers', base: ['#4a2a1f', '#2e1912'], ink: ['#ff8a4a', '#f06a32'] },
    gas: { name: 'Gas and storms', base: ['#dfc79f', '#a08560'], ink: ['#b48d5e', '#6e5234'] }
  };
  const lookOf = (w) => LOOKS[w && w.look] || LOOKS.sea;

  // The marks a look leaves on a world, made once from its id and version: craters on rock,
  // cracks in ice and embers, dunes on sand, bands round a gas giant, waves on the sea. In plate
  // units, like the map: all round a globe's map, or on a disc world out from its middle (far is
  // how far each one reaches, to leave out what would be past its rim).
  function decor(world) {
    const rnd = L.rng(L.hash(world.id + '|' + world.look + '|' + (world.ver || 0)));
    const out = { rings: [], lines: [], bands: [] };
    const onSphere = () => { const z = rnd() * 2 - 1, a = rnd() * TAU, s = Math.sqrt(1 - z * z); return [s * Math.cos(a), z, s * Math.sin(a)]; };
    const basis = (v) => { const t1 = unit(cross(Math.abs(v[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], v)); return [t1, cross(v, t1)]; };
    const step = (v, dir, a) => unit([v[0] * Math.cos(a) + dir[0] * Math.sin(a), v[1] * Math.cos(a) + dir[1] * Math.sin(a), v[2] * Math.cos(a) + dir[2] * Math.sin(a)]);
    const far = (pts) => pts.reduce((mx, p) => Math.max(mx, Math.hypot(p[0] - CX, p[1] - CY)), 0);
    const look = world.look || 'sea';
    // On a globe they go round its whole map, each kept in one piece; on a disc world, round its middle.
    const globe = (world.form || 'globe') === 'globe', toPlate = globe ? fromSphere : discPoint, keep = (pts) => (globe ? unwrap(pts) : pts);
    // A ring's points and how far it reaches. One round a pole runs right across a globe's map: it's
    // closed along the edge there, and line is its outline without that.
    const ring = (pts) => {
      const a = keep(pts)[0], b = pts[pts.length - 1], x = a[0] + nearWay(a[0] - b[0]), pole = a[1] < CY ? GLOBE.y0 : GLOBE.y1;
      if (!globe || x === a[0]) return { pts, far: far(pts) };
      const line = pts.concat([[x, a[1]]]);
      return { pts: line.concat([[x, pole], [a[0], pole]]), line, far: far(pts) };
    };
    if (look === 'rock') {
      for (let i = 0; i < 52; i++) {
        const v = onSphere(), rho = 0.02 + Math.pow(rnd(), 2.4) * 0.19, [t1, t2] = basis(v), pts = [];
        for (let j = 0; j < 22; j++) {
          const a = j / 22 * TAU;
          pts.push(toPlate(step(v, [t1[0] * Math.cos(a) + t2[0] * Math.sin(a), t1[1] * Math.cos(a) + t2[1] * Math.sin(a), t1[2] * Math.cos(a) + t2[2] * Math.sin(a)], rho)));
        }
        out.rings.push(ring(pts));
      }
    } else if (look === 'ice' || look === 'ember') {
      for (let i = 0; i < (look === 'ember' ? 34 : 26); i++) {
        let v = onSphere();
        const [t1, t2] = basis(v);
        let a = rnd() * TAU, dir = [t1[0] * Math.cos(a) + t2[0] * Math.sin(a), t1[1] * Math.cos(a) + t2[1] * Math.sin(a), t1[2] * Math.cos(a) + t2[2] * Math.sin(a)];
        const pts = [toPlate(v)], n = 4 + Math.floor(rnd() * 7);
        for (let j = 0; j < n; j++) {
          const nv = step(v, dir, 0.04 + rnd() * 0.09);
          // turn a little each step, keeping the direction along the sphere
          const side = unit(cross(nv, dir));
          a = (rnd() - 0.5) * 0.9;
          dir = unit([dir[0] * Math.cos(a) + side[0] * Math.sin(a), dir[1] * Math.cos(a) + side[1] * Math.sin(a), dir[2] * Math.cos(a) + side[2] * Math.sin(a)]);
          const along = dir[0] * nv[0] + dir[1] * nv[1] + dir[2] * nv[2];
          dir = unit([dir[0] - nv[0] * along, dir[1] - nv[1] * along, dir[2] - nv[2] * along]);
          v = nv;
          pts.push(toPlate(v));
        }
        out.lines.push({ pts: keep(pts), far: far(pts), w: 0.6 + rnd() * 1.2 });
      }
    } else if (look === 'sand' || look === 'sea') {
      const n = look === 'sand' ? 80 : 70;
      for (let i = 0; i < n; i++) {
        const v = onSphere(), [t1] = basis(v), len = look === 'sand' ? 0.05 + rnd() * 0.05 : 0.025 + rnd() * 0.02;
        const pts = [];
        for (let j = -2; j <= 2; j++) {
          const p = step(v, t1, j / 2 * len), bend = look === 'sand' ? (1 - (j * j) / 4) * len * 0.3 : Math.sin(j * 1.6) * len * 0.22;
          pts.push(toPlate(step(p, unit(cross(p, t1)), bend)));
        }
        out.lines.push({ pts: keep(pts), far: far(pts), w: look === 'sand' ? 1.1 : 0.9 });
      }
    } else if (look === 'gas') {
      let lat = -90;
      const edges = [-90];
      while (lat < 78) { lat += 9 + rnd() * 16; edges.push(Math.min(90, lat)); }
      if (edges[edges.length - 1] < 90) edges.push(90);
      for (let i = 0; i + 1 < edges.length; i++) {
        if (i % 2) continue;
        const a = edges[i] * DEG, b = edges[i + 1] * DEG, wob = rnd() * TAU, pts = [];
        const at = (lon, lat) => pts.push(toPlate(fromLonLat(lon * DEG, L.clamp(lat, -QUARTER, QUARTER)))); // (never over a pole)
        for (let lon = -180; lon <= 180; lon += 5) at(lon, a + Math.sin(lon * DEG * 3 + wob) * 0.02);
        for (let lon = 180; lon >= -180; lon -= 5) at(lon, b + Math.sin(lon * DEG * 4 + wob) * 0.02);
        out.bands.push({ pts: keep(pts), far: FAR + 1, shade: rnd() });
      }
      // and a great storm
      const v = fromLonLat((rnd() - 0.5) * 1.2, (rnd() - 0.5) * 0.7), [t1, t2] = basis(v), pts = [];
      for (let j = 0; j < 26; j++) {
        const a = j / 26 * TAU;
        pts.push(toPlate(step(v, [t1[0] * Math.cos(a) * 1.6 + t2[0] * Math.sin(a), t1[1] * Math.cos(a) * 1.6 + t2[1] * Math.sin(a), t1[2] * Math.cos(a) * 1.6 + t2[2] * Math.sin(a)], 0.09)));
      }
      out.rings.push(Object.assign(ring(pts), { storm: true }));
    }
    return out;
  }

  function drawDecor(ctx, P, D, world, C, alpha, globe) {
    if (!D || alpha < 0.02) return;
    const look = lookOf(world), dark = C.dark ? 1 : 0;
    const ink = look.ink ? look.ink[dark] : C.seaLine;
    const ok = (it) => globe || it.far < DISC + 40;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (D.bands.length) {
      for (const b of D.bands) {
        if (!ok(b)) continue;
        ctx.beginPath();
        trace(ctx, P, b.pts, true, false);
        ctx.fillStyle = ink;
        ctx.globalAlpha = alpha * (0.22 + b.shade * 0.25);
        ctx.fill();
      }
      ctx.globalAlpha = alpha;
    }
    for (const r of D.rings) {
      if (!ok(r)) continue;
      ctx.beginPath();
      trace(ctx, P, r.pts, true, false);
      ctx.fillStyle = ink;
      ctx.globalAlpha = alpha * (r.storm ? 0.45 : 0.16);
      ctx.fill();
      ctx.globalAlpha = alpha * 0.7;
      ctx.beginPath();
      trace(ctx, P, r.line || r.pts, !r.line, true);
      ctx.strokeStyle = ink;
      ctx.lineWidth = r.storm ? 1.4 : 1;
      ctx.stroke();
    }
    if (D.lines.length) {
      ctx.globalAlpha = alpha * (world.look === 'ember' ? 0.9 : 0.6);
      ctx.strokeStyle = ink;
      if (world.look === 'ember') { ctx.shadowColor = ink; ctx.shadowBlur = 6; }
      for (const l of D.lines) {
        if (!ok(l)) continue;
        ctx.beginPath();
        trace(ctx, P, l.pts, false, true);
        ctx.lineWidth = l.w;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /* ---------- A world's map, on the world ---------- */

  // The kinds of ground (patches, from ground.js), each in its colour, on the land it's clipped
  // to; or only those near a box of the map, bb.
  function paintGround(ctx, P, patches, C, bb) {
    for (const { id, rings } of patches) {
      let any = false;
      for (const r of rings) {
        if (bb) { const b = L.bbox(r); if (b[0] > bb[2] || b[2] < bb[0] || b[1] > bb[3] || b[3] < bb[1]) continue; }
        if (!any) ctx.beginPath();
        any = true;
        trace(ctx, P, r, true, false);
      }
      if (!any) continue;
      ctx.fillStyle = 'rgb(' + C.ground[id].join(',') + ')';
      ctx.fill();
    }
  }

  // A tree from far off, r about half as wide: its stem and branches go into lines, and its crown
  // into crown. far is its shape (TREES in trees.js).
  function treeAt(lines, crown, far, x, y, r) {
    const line = (a, b, c, d) => { lines.moveTo(x + a * r, y - b * r); lines.lineTo(x + c * r, y - d * r); };
    const round = (up, w, h) => { crown.moveTo(x + w * r, y - up * r); crown.ellipse(x, y - up * r, w * r, h * r, 0, 0, TAU); };
    if (far === 'tall') { line(0, 0, 0, 0.7); round(1.9, 0.55, 1.2); }
    else if (far === 'point') {
      line(0, 0, 0, 0.35);
      crown.moveTo(x, y - 3.1 * r); crown.lineTo(x + 0.95 * r, y - 0.35 * r); crown.lineTo(x - 0.95 * r, y - 0.35 * r); crown.closePath();
    } else if (far === 'flat') { line(0, 0, 0, 1.4); round(2, 1.15, 0.6); }
    else if (far === 'palm') { line(-0.2, 0, 0.1, 2.1); for (const [a, b] of [[-1.1, 1.5], [1.3, 1.4], [-0.8, 2.8], [1, 2.8]]) line(0.1, 2.1, a, b); }
    else if (far === 'bare') { line(0, 0, 0, 2.6); line(0, 1, 0.8, 1.9); line(0, 1.4, -0.8, 2.2); }
    else if (far === 'cap') { line(0, 0, 0, 1.3); crown.moveTo(x - 1.1 * r, y - 1.3 * r); crown.arc(x, y - 1.3 * r, 1.1 * r, Math.PI, 0); crown.closePath(); }
    else { line(0, 0, 0, 0.8); round(1.6, 1, 1); }
  }

  // The map's own shapes, as the plate shows them. o: { detail (0 to 3), px (how thick lines
  // are, 1 as on the plate), layers, picked (the id of the shape that's picked), ground (its
  // patches of ground, or null for plain land), woods (what its forests are made of: woods in
  // ground.js), isle (on a floating island, the box round it: no sea, no land of its own) }.
  function drawMap(ctx, P, W, C, o) {
    const px = o.px, det = o.detail, lay = o.layers || {}, shore = new Path2D(), fine = T.fineAt(P.k);
    // (of each line, only the points that show at this size: a world has tens of thousands, and
    // it's drawn again for every step it turns)
    const draw = (to, pts, closed, line) => trace(to, P, T.thin(pts, closed, fine), closed, line);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (W.lands.length && !o.isle) {
      // The sea's ripples along the shore, then the land.
      for (const c of W.coasts.list) draw(shore, c.pts, c.closed, true);
      if (det >= 2) {
        const rough = new Path2D();
        for (const c of W.coasts.list) trace(rough, P, T.thin(c.pts, c.closed, fine * 3), c.closed, true);
        for (const [w, col, a] of [[34, C.seaLine, 0.2], [32, C.sea, 1], [22, C.seaLine, 0.34], [20, C.sea, 1], [12, C.seaLine, 0.55], [10, C.sea, 1]]) {
          ctx.globalAlpha = a;
          ctx.strokeStyle = col;
          ctx.lineWidth = w * px;
          ctx.stroke(rough);
        }
        ctx.globalAlpha = 1;
      }
      const land = new Path2D();
      for (const g of W.lands) draw(land, g.poly, true, false);
      ctx.fillStyle = C.land;
      ctx.fill(land);
      if (o.ground && det >= 1) {
        ctx.save();
        ctx.clip(land);
        paintGround(ctx, P, o.ground, C);
        ctx.restore();
      }
    } else if (o.isle && o.ground && det >= 1) paintGround(ctx, P, o.ground, C, o.isle);
    if (det >= 1 && !o.ground) {
      for (const [list, col] of [[W.forests, C.forestWash], [W.marshes, C.marshWash]]) {
        if (!list.length) continue;
        ctx.beginPath();
        for (const g of list) for (const r of g.rings) draw(ctx, r, true, false);
        ctx.fillStyle = col;
        ctx.fill();
      }
    }
    // The countries: each one's colour along its border on land, and over all the land of the one
    // that's picked.
    const realms = lay.countries === false || det < 1 ? [] : W.countries;
    for (const g of realms) {
      const lit = o.picked === g.sh.id, on = new Path2D(), rim = new Path2D();
      if (!lit && !g.inland.length) continue;
      for (const r of g.rings) { draw(on, r, true, false); if (lit) draw(rim, r, true, true); }
      if (!lit) for (const r of g.inland) draw(rim, r, false, true);
      ctx.save();
      ctx.fillStyle = ctx.strokeStyle = C.tints[g.tint];
      ctx.globalAlpha = 0.15;
      if (lit) ctx.fill(on, 'evenodd');
      ctx.clip(on, 'evenodd');
      ctx.globalAlpha = lit ? 0.32 : 0.5;
      ctx.lineWidth = Math.max(1.5, (lit ? 16 : 7) * px); // (half of it is outside, where it doesn't show)
      ctx.stroke(rim);
      ctx.restore();
    }
    if (W.lakes.length) {
      ctx.beginPath();
      for (const g of W.lakes) draw(ctx, g.poly, true, false);
      ctx.fillStyle = C.sea;
      ctx.fill();
      ctx.beginPath();
      for (const g of W.lakes) draw(ctx, g.poly, true, true);
      ctx.strokeStyle = C.coast;
      ctx.lineWidth = 1.2 * px;
      ctx.stroke();
    }
    if (W.lands.length && !o.isle) {
      ctx.strokeStyle = C.coast;
      ctx.lineWidth = Math.max(0.7, 2 * px);
      ctx.stroke(shore);
    }
    if (lay.borders !== false) {
      // (rivers in three widths, as they're too thin here for their banks to show)
      if (W.rivers.length) {
        ctx.strokeStyle = C.river;
        [0, 0.55, 1.05].forEach((least, i, all) => {
          ctx.beginPath();
          for (const g of W.rivers) if (g.w >= least && !(g.w >= all[i + 1])) draw(ctx, g.pts, false, true);
          ctx.lineWidth = Math.max(0.6, [1.1, 1.5, 2][i] * px);
          ctx.stroke();
        });
      }
      if (W.roads.length) {
        ctx.beginPath();
        for (const g of W.roads) draw(ctx, g.pts, false, true);
        ctx.strokeStyle = C.road;
        ctx.lineWidth = Math.max(0.6, 1.4 * px);
        ctx.setLineDash([6 * px, 5 * px]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (W.tunnels.length) {
        ctx.beginPath();
        for (const g of W.tunnels) draw(ctx, g.pts, false, true);
        ctx.strokeStyle = C.road;
        ctx.lineWidth = Math.max(0.6, 1.4 * px);
        ctx.setLineDash([2 * px, 3 * px]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (W.borders.length) {
        ctx.beginPath();
        for (const g of W.borders) draw(ctx, g.pts, false, true);
        ctx.strokeStyle = C.border;
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = Math.max(0.6, 1.6 * px);
        ctx.setLineDash([10 * px, 5 * px, 2 * px, 5 * px]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
    }
    if (W.lanes.length && lay.lanes !== false) {
      ctx.beginPath();
      for (const g of W.lanes) for (const pts of g.parts) draw(ctx, pts, false, true);
      ctx.strokeStyle = C.river;
      ctx.lineWidth = Math.max(0.6, 1.4 * px);
      ctx.setLineDash([9 * px, 6 * px]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // (a country's own border, where you haven't drawn one along it)
    for (const g of realms) {
      if (!g.front.length) continue;
      ctx.beginPath();
      for (const r of g.front) draw(ctx, r, false, true);
      ctx.strokeStyle = C.fronts[g.tint];
      ctx.lineWidth = Math.max(0.7, 1.7 * px);
      ctx.setLineDash([10 * px, 5 * px, 2 * px, 5 * px]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Trees and mountains, upright, while they're big enough to see. They're drawn the size the
    // plate draws them at its zoom (kRef is the plate's pixels to a unit at zoom 1), and shrink a
    // little faster than the land as the world draws away.
    const kRef = o.kRef || P.k, z = P.k / kRef, gt = P.k * (z > 1 ? Math.pow(z, -0.5) : Math.pow(z, 0.2)), gm = P.k * A.peakScale(z);
    if (det >= 2 && gt > 0.3) {
      const crowns = new Map(), stems = new Path2D();
      for (const g of W.forests) {
        const wood = o.woods && o.woods.get(g.sh.id);
        g.items.forEach((it, i) => {
          const q = P.at(it[0], it[1], false);
          if (!shows(P, q)) return;
          const kind = A.TREES[wood ? wood[i][0] : 'beech'], [far, ink] = kind.far.split(' ');
          if (!crowns.has(ink || kind.ink)) crowns.set(ink || kind.ink, new Path2D());
          treeAt(stems, crowns.get(ink || kind.ink), far, q[0], q[1], 4.2 * it[2] * gt);
        });
      }
      ctx.strokeStyle = C.glyph;
      ctx.lineWidth = Math.max(0.5, 1.1 * px);
      ctx.stroke(stems);
      for (const [ink, crown] of crowns) {
        ctx.fillStyle = o.ground ? C.trees[ink] : C.land;
        ctx.fill(crown);
        ctx.stroke(crown);
      }
      // Mountains, the furthest first, each in front of those behind it.
      ctx.lineWidth = Math.max(0.5, 1.2 * px);
      for (const pk of A.peaksOf(W)) {
        const o1 = pk.on || pk.at, q = P.at(o1[0], o1[1], false);
        if (!shows(P, q)) continue;
        const x = q[0] + (pk.at[0] - o1[0]) * gm, y = q[1] + (pk.at[1] - o1[1]) * gm, face = (pts) => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(x + p[0] * gm, y + p[1] * gm) : ctx.moveTo(x + p[0] * gm, y + p[1] * gm))); };
        face(pk.line);
        ctx.fillStyle = o.ground ? C.rock : C.land;
        ctx.fill();
        ctx.stroke();
        face(pk.shade);
        ctx.fillStyle = C.rockShade;
        ctx.fill();
      }
    } else if (det >= 1 && W.mountains.length) {
      ctx.beginPath();
      for (const g of W.mountains) trace(ctx, P, g.line, false, true);
      ctx.strokeStyle = C.glyph;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = Math.max(1, 3 * px);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Towns and landmarks, and their names close up, each where it covers no other (names.js).
    if (lay.cities !== false && (W.towns.length || W.landmarks.length) && det >= 1) {
      const r = L.clamp(6 * px, 2, 7), named = [];
      if (det >= 2) {
        for (const m of W.landmarks) {
          const q = P.at(m.c[0], m.c[1], false), w = L.clamp(27 * m.size * px, 9, 34);
          if (!shows(P, q)) continue;
          picture(ctx, m.mark, q[0], q[1], w, C);
          if (det >= 3 && A.ownName(m.sh)) named.push([m, [q[0], q[1]], w * 0.45]);
        }
      }
      for (const tw of W.towns) {
        if (!tw.ring) continue;
        // (a city is a patch of the paper the houses are drawn in)
        ctx.beginPath();
        for (const r of tw.rings) trace(ctx, P, r, true);
        ctx.fillStyle = C.paving;
        ctx.globalAlpha = 0.42;
        ctx.fill('evenodd');
        ctx.beginPath();
        for (const r of tw.rings) trace(ctx, P, r, true, true);
        ctx.globalAlpha = 0.7;
        ctx.strokeStyle = C.mapInk;
        ctx.lineWidth = Math.max(0.7, 1.1 * px);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      for (const tw of W.towns) {
        const q = P.at(tw.c[0], tw.c[1], false);
        if (!shows(P, q)) continue;
        ctx.beginPath();
        ctx.arc(q[0], q[1], r, 0, TAU);
        ctx.fillStyle = C.city;
        ctx.fill();
        ctx.strokeStyle = C.cityInk;
        ctx.lineWidth = Math.max(1, r * 0.3);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(q[0], q[1], r * 0.4, 0, TAU);
        ctx.fillStyle = C.cityInk;
        ctx.fill();
        if (det >= 3 && A.ownName(tw.sh)) named.push([tw, [q[0], q[1]], r]); // (P.at answers in one array, over and over)
      }
      if (named.length) {
        const size = Math.round(L.clamp(15 * px, 11, 17)), font = 'italic 400 ' + size + 'px ' + C.serif;
        ctx.font = font;
        const placed = N.lay(named.map(([tw, q, r]) => ({ id: tw.id, rank: (tw.sh.canon ? 100 : 0) + (tw.r || 0), spots: N.beside(q, ctx.measureText(tw.sh.name).width, size, r) })),
          { k: 1, blocks: named.map(([tw, q, r]) => ({ box: [q[0] - r, q[1] - r, q[0] + r, q[1] + r], of: tw.id })) });
        for (const [tw] of named) {
          const p = placed.get(tw.id);
          if (p) label(ctx, tw.sh.name, (p.box[0] + p.box[2]) / 2, p.box[3] - size * 0.22, font, C.mapInk, C.land, 'center');
        }
      }
    }
  }

  // A landmark's picture (MARKS in atlas.js), w across, its middle at x, y.
  const pictures = {};
  function picture(ctx, mark, x, y, w, C) {
    const { icon, dark } = A.MARKS[mark], it = pictures[mark] || (pictures[mark] = { icon: new Path2D(icon), dark: dark ? new Path2D(dark) : null });
    ctx.save();
    ctx.translate(x - w / 2, y - w / 2);
    ctx.scale(w / 24, w / 24);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = C.home;
    ctx.lineWidth = 4;
    ctx.stroke(it.icon);
    ctx.fillStyle = C.home;
    ctx.fill(it.icon);
    ctx.strokeStyle = C.homeInk;
    ctx.lineWidth = Math.max(1.4, 20 / w);
    ctx.stroke(it.icon);
    ctx.fillStyle = C.homeInk;
    if (it.dark) ctx.fill(it.dark);
    ctx.restore();
  }

  function label(ctx, text, x, y, font, color, halo, align) {
    ctx.font = font;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'alphabetic';
    if (halo) {
      ctx.strokeStyle = halo;
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  /* ---------- The three kinds of world ---------- */

  // Draws a world. o: { world, W (its inked map, or null), decor, isles, C (the colours), cx, cy,
  // k, m, spin, bx, by, camx, camy, t (seconds, for what moves), light ([x, y] towards the sun on
  // the screen), detail, px, layers, sea (how much of the plate's sea to keep round a flat earth or
  // floating islands, 0 to 1) }.
  // Answers with the projection it used.
  function drawWorld(ctx, o) {
    const form = o.world.form || 'globe';
    if (form === 'flat') return drawFlat(ctx, o);
    if (form === 'islands') return drawIsles(ctx, o);
    return drawGlobe(ctx, o);
  }

  const baseOf = (world, C) => { const lk = lookOf(world); return lk.base ? lk.base[C.dark ? 1 : 0] : C.sea; };

  function shade(ctx, cx, cy, r, light, alpha, C) {
    if (alpha < 0.02) return;
    const lx = light ? light[0] : -0.6, ly = light ? light[1] : -0.8;
    const g = ctx.createRadialGradient(cx + lx * r * 0.45, cy + ly * r * 0.45, 0, cx + lx * r * 0.2, cy + ly * r * 0.2, r * 1.5);
    g.addColorStop(0, 'rgba(255,248,230,' + (0.16 * alpha).toFixed(3) + ')');
    g.addColorStop(0.42, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(6,8,22,' + ((C.dark ? 0.62 : 0.5) * alpha).toFixed(3) + ')'); // night, the blue-black of space
    ctx.fillStyle = g;
    ctx.fillRect(cx - r * 1.6, cy - r * 1.6, r * 3.2, r * 3.2);
  }

  function drawGlobe(ctx, o) {
    const P = globeProj(o), C = o.C, m = P.m, r = P.r, world = o.world, base = baseOf(world, C);
    const ball = (size) => { ctx.beginPath(); ctx.arc(P.cx, P.cy, size, 0, TAU); };
    // The air round a planet.
    if (world.kind !== 'moon' && m > 0.3 && r > 5) {
      const g = ctx.createRadialGradient(P.cx, P.cy, r * 0.97, P.cx, P.cy, r * 1.18);
      g.addColorStop(0, C.air.replace('A', (0.42 * m).toFixed(3)));
      g.addColorStop(1, C.air.replace('A', '0'));
      ctx.fillStyle = g;
      ball(r * 1.18);
      ctx.fill();
    }
    ctx.save();
    ball(r);
    // (the map is on the paper's sea, so a world of rock or ice shows through as it curls)
    const bare = base === C.sea ? 1 : L.smooth(0, 0.3, m);
    if (bare < 1) { ctx.fillStyle = C.sea; ctx.fill(); }
    ctx.globalAlpha = bare;
    ctx.fillStyle = base;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.clip();
    if (r > 3) {
      drawDecor(ctx, P, o.decor, world, C, m, true);
      if (o.detail >= 1 && m > 0.3) {
        ctx.beginPath();
        for (const line of GRID) trace(ctx, P, line, false, true);
        ctx.strokeStyle = C.seaLine;
        ctx.globalAlpha = 0.22 * m;
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (o.W && o.detail >= 1) drawMap(ctx, P, o.W, C, o);
      shade(ctx, P.cx, P.cy, r, o.light, m, C);
    }
    ctx.restore();
    if (m > 0.3) {
      ball(r);
      ctx.strokeStyle = C.rim;
      ctx.globalAlpha = m;
      ctx.lineWidth = r > 40 ? 1.4 : 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    return P;
  }

  // The plate's sea round a world as it lifts off the plate: o.sea goes from 1 to 0, and the
  // paper wears away from the edges of the view in towards the world.
  function seaBehind(ctx, o) {
    const u = o.sea, D = Math.hypot(o.bx, o.by), ri = D * Math.max(0, u * 1.6 - 0.6), ro = D * Math.max(0.75, u * 1.6);
    const g = ctx.createRadialGradient(o.bx, o.by, ri, o.bx, o.by, ro), c = o.C.sea;
    g.addColorStop(0, c);
    g.addColorStop(1, /^rgb\(/.test(c) ? c.replace('rgb(', 'rgba(').replace(')', ', 0)') : 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = L.smooth(0, 0.4, u);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, o.bx * 2, o.by * 2);
    ctx.restore();
  }

  function drawFlat(ctx, o) {
    const P = discProj(o), C = o.C, m = P.m, k = P.k, world = o.world;
    const a = DISC * k, b = a * P.se, t = RIM * k * P.ce, x0 = P.dcx, y0 = P.dcy, dark = C.dark ? 1 : 0;
    if (o.sea > 0.01) seaBehind(ctx, o);
    const sea = (world.look || 'sea') === 'sea';
    // The rim, under the plate, once the plate tips.
    if (t > 0.4) {
      ctx.beginPath();
      ctx.ellipse(x0, y0 + t, a, b, 0, 0, Math.PI);
      ctx.lineTo(x0 - a, y0);
      ctx.ellipse(x0, y0, a, b, 0, Math.PI, 0, true);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, y0, 0, y0 + b + t);
      g.addColorStop(0, dark ? '#4a4036' : '#9c8a70');
      g.addColorStop(1, dark ? '#1c1713' : '#4d4134');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.save();
      ctx.globalAlpha = 0.35;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.ellipse(x0, y0 + t * i / 4, a, b, 0, 0.08, Math.PI - 0.08);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x0, y0, a, b, 0, 0, TAU);
    ctx.fillStyle = baseOf(world, C);
    ctx.fill();
    ctx.clip();
    drawDecor(ctx, P, o.decor, world, C, m, false);
    if (o.W && o.detail >= 1) drawMap(ctx, P, o.W, C, o);
    if (m > 0.02) {
      const lx = o.light ? o.light[0] : -0.6, ly = o.light ? o.light[1] : -0.8;
      const g = ctx.createLinearGradient(x0 + lx * a, y0 + ly * b, x0 - lx * a, y0 - ly * b);
      g.addColorStop(0, 'rgba(255,248,230,' + (0.12 * m).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(0,0,0,' + ((dark ? 0.4 : 0.3) * m).toFixed(3) + ')');
      ctx.fillStyle = g;
      ctx.fillRect(x0 - a, y0 - b, a * 2, b * 2);
    }
    ctx.restore();
    ctx.beginPath();
    ctx.ellipse(x0, y0, a, b, 0, 0, TAU);
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = a > 60 ? 1.4 : 1;
    ctx.stroke();
    // The sea pours over the edge.
    if (sea && t > 1.5) {
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < 40; i++) {
        const f = i / 40 * TAU + Math.sin(i * 7.3) * 0.05;
        const q = P.at(CX + Math.cos(f) * DISC, CY + Math.sin(f) * DISC);
        if (q[2] < DISC * 0.08) continue;
        const sx = q[0], sy = q[1], fall = t * (1.5 + 0.7 * Math.abs(Math.sin(i * 3.1)));
        const g = ctx.createLinearGradient(0, sy, 0, sy + fall);
        g.addColorStop(0, dark ? 'rgba(190,215,225,0.85)' : 'rgba(235,244,248,0.95)');
        g.addColorStop(1, 'rgba(235,244,248,0)');
        ctx.strokeStyle = g;
        ctx.lineWidth = Math.max(1, (2 + 2.5 * Math.abs(Math.sin(i * 5.7))) * Math.min(1, a / 200));
        ctx.setLineDash([Math.max(2, t * 0.25), Math.max(1.5, t * 0.12)]);
        ctx.lineDashOffset = -(o.t || 0) * 30;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.sin(i) * 1.5, sy + fall);
        ctx.stroke();
      }
      ctx.restore();
      ctx.beginPath();
      ctx.ellipse(x0, y0, a - 1.5, Math.max(0, b - 1.5), 0, 0.1, Math.PI - 0.1);
      ctx.strokeStyle = dark ? 'rgba(200,225,235,0.6)' : 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    return P;
  }

  // The islands of a world: its lands (or, with none drawn yet, a few rocks), each with the rock
  // and roots that hang under it. Made once for each map.
  function isles(W, world) {
    const rnd = L.rng(L.hash(world.id + '|isles|' + (world.ver || 0)));
    let polys = W && W.lands.length ? W.lands.map((g) => ({ poly: g.poly, land: true })) : null;
    if (!polys) {
      polys = [];
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * TAU + rnd() * 0.6, d = 120 + rnd() * 300, r = 45 + rnd() * 90, c = [CX + Math.cos(a) * d, CY + Math.sin(a) * d * 0.8];
        const ph = [rnd() * TAU, rnd() * TAU], pts = [];
        for (let j = 0; j < 30; j++) {
          const t = j / 30 * TAU, rr = r * (1 + 0.22 * Math.sin(t * 2 + ph[0]) + 0.12 * Math.sin(t * 5 + ph[1]));
          pts.push([c[0] + Math.cos(t) * rr, c[1] + Math.sin(t) * rr * 0.85]);
        }
        polys.push({ poly: pts, land: false });
      }
    }
    return polys.map(({ poly, land }) => {
      const per = L.cum(poly.concat([poly[0]]));
      const ring = L.resample(poly, Math.max(6, per[per.length - 1] / 56), true);
      const c = L.centroid(ring), size = Math.sqrt(Math.abs(L.area(poly)));
      const depth = L.clamp(size * 0.8, 26, 380), N = 6, layers = [];
      const ph = [rnd() * TAU, rnd() * TAU];
      for (let s = 1; s <= N; s++) {
        const f = Math.pow(1 - s / (N + 0.7), 1.3);
        layers.push({
          down: depth * s / N,
          pts: ring.map((p, i) => {
            const j = 0.86 + 0.14 * Math.sin(i * 0.9 + ph[0] + s) + 0.08 * Math.sin(i * 2.3 + ph[1]);
            return [c[0] + (p[0] - c[0]) * f * j, c[1] + (p[1] - c[1]) * f * j];
          })
        });
      }
      const roots = [];
      for (let i = 0; i < Math.min(9, 3 + Math.floor(size / 50)); i++) {
        const lay = layers[1 + Math.floor(rnd() * 3)], p = lay.pts[Math.floor(rnd() * lay.pts.length)];
        roots.push({ at: p, down: lay.down, len: depth * (0.25 + rnd() * 0.45), sway: rnd() * TAU });
      }
      return { poly, ring, c, bb: L.bbox(poly), land, depth, layers, roots, h0: (rnd() - 0.5) * 50, phase: rnd() * TAU };
    });
  }

  function drawIsles(ctx, o) {
    const P = discProj(o), C = o.C, m = P.m, dark = C.dark ? 1 : 0, list = o.isles || [];
    if (o.sea > 0.01) seaBehind(ctx, o);
    const order = list.map((is) => ({ is, d: P.at(is.c[0], is.c[1])[2] })).sort((x, y) => x.d - y.d);
    const rock = dark ? ['#5b5046', '#3a322b', '#221d18'] : ['#a8957a', '#7a6852', '#4d4134'];
    for (const { is } of order) {
      const h = (is.h0 + Math.sin((o.t || 0) * 0.5 + is.phase) * 5) * m;
      if (P.ce > 0.03) {
        for (let s = is.layers.length - 1; s >= 0; s--) {
          const lay = is.layers[s];
          P.h = h - lay.down;
          ctx.beginPath();
          trace(ctx, P, lay.pts, true, false);
          ctx.fillStyle = rock[Math.min(2, Math.floor(s / 2))];
          ctx.fill();
          ctx.strokeStyle = C.ink;
          ctx.globalAlpha = 0.5;
          ctx.lineWidth = 0.8;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = dark ? '#8c7a62' : '#5a4a36';
        ctx.lineWidth = Math.max(0.6, 1.2 * o.px);
        ctx.beginPath();
        for (const rt of is.roots) {
          P.h = h - rt.down;
          const q = P.at(rt.at[0], rt.at[1]), x = q[0], y = q[1], len = rt.len * P.k * P.ce;
          const sw = Math.sin((o.t || 0) * 0.8 + rt.sway) * len * 0.08;
          ctx.moveTo(x, y);
          ctx.bezierCurveTo(x + sw, y + len * 0.4, x - sw - len * 0.08, y + len * 0.7, x + sw * 0.5, y + len);
        }
        ctx.stroke();
      }
      P.h = h;
      ctx.beginPath();
      trace(ctx, P, is.poly, true, false);
      ctx.fillStyle = is.land ? C.land : rock[0];
      ctx.fill();
      if (o.W && is.land && o.detail >= 1) {
        ctx.save();
        ctx.clip();
        drawMap(ctx, P, o.W, C, Object.assign({}, o, { isle: is.bb }));
        ctx.restore();
      }
      ctx.beginPath();
      trace(ctx, P, is.poly, true, false);
      ctx.strokeStyle = C.coast;
      ctx.lineWidth = Math.max(0.8, 1.8 * o.px);
      ctx.stroke();
    }
    P.h = 0;
    return P;
  }

  /* ---------- Space: the sun, the planets and their moons ---------- */

  // How big a world is next to the others, and how far its map reaches (in plate units).
  const scaleOf = (w) => (w.kind === 'moon' ? 0.22 + 0.3 * (w.size == null ? 0.5 : w.size) : 0.6 + 0.8 * (w.size == null ? 0.5 : w.size));
  const extentOf = (w) => (w.form === 'flat' ? DISC + RIM : w.form === 'islands' ? ISLES : R);
  const phaseOf = (id) => (L.hash(id + '#orbit') % 3600) / 3600 * TAU;

  // Where everything is at time t (in seconds): { worlds: Map of id to { x, y, s, ext, orbit,
  // centre }, ex, ey } in space units, with the sun at 0, 0 (ex and ey: how far the orbits
  // reach across and up and down). s is the world's scale (its map's plate units to space
  // units) and ext its radius in space units. Planets go round the sun in the order they were
  // made (the home world first), each moon round its planet.
  function layout(worlds, t) {
    const out = new Map();
    const planets = worlds.filter((w) => w.kind !== 'moon');
    let ring = SUN * 2.4, ex = SUN * 1.6, ey = SUN * 1.6;
    planets.forEach((p, i) => {
      const s = scaleOf(p), ext = extentOf(p) * s;
      let reach = ext;
      const moons = worlds.filter((w) => w.kind === 'moon' && w.parent === p.id).map((mn, j) => {
        const ms = scaleOf(mn), mext = extentOf(mn) * ms, d = reach + mext + 170;
        reach = d + mext;
        return { mn, ms, mext, d, j };
      });
      const orbit = ring + reach + 500;
      ring = orbit + reach + 500;
      ex = Math.max(ex, orbit + reach);
      ey = Math.max(ey, orbit * TILT + reach);
      const a = phaseOf(p.id) + t * TAU / (420 + 260 * i);
      const px = Math.cos(a) * orbit, py = Math.sin(a) * orbit * TILT;
      out.set(p.id, { x: px, y: py, s, ext, orbit, centre: [0, 0], reach });
      for (const { mn, ms, mext, d, j } of moons) {
        const b = phaseOf(mn.id) + t * TAU / (90 + 55 * j);
        out.set(mn.id, { x: px + Math.cos(b) * d, y: py + Math.sin(b) * d * TILT, s: ms, ext: mext, orbit: d, centre: [px, py] });
      }
    });
    return { worlds: out, ex, ey };
  }

  // The sun, engraved in gold.
  function drawSun(ctx, x, y, r, C, t) {
    if (r < 0.5) return;
    // Its glow, falling away quickly, so the dark of space stays dark a little way off.
    const glow = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 2.4);
    glow.addColorStop(0, 'rgba(232,190,110,0.42)');
    glow.addColorStop(0.3, 'rgba(232,190,110,0.12)');
    glow.addColorStop(1, 'rgba(232,190,110,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.4, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((t || 0) * 0.02);
    ctx.beginPath();
    for (let i = 0; i < 32; i++) {
      const a = i / 32 * TAU, len = i % 2 ? 1.45 : 1.85, w = 0.07;
      ctx.moveTo(Math.cos(a - w) * r * 0.95, Math.sin(a - w) * r * 0.95);
      ctx.quadraticCurveTo(Math.cos(a + w * 2) * r * (len - 0.3), Math.sin(a + w * 2) * r * (len - 0.3), Math.cos(a) * r * len, Math.sin(a) * r * len);
      ctx.quadraticCurveTo(Math.cos(a - w * 2) * r * (len - 0.4), Math.sin(a - w * 2) * r * (len - 0.4), Math.cos(a + w) * r * 0.95, Math.sin(a + w) * r * 0.95);
    }
    ctx.fillStyle = C.gilt;
    ctx.fill();
    ctx.restore();
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    g.addColorStop(0, '#fbe7b0');
    g.addColorStop(1, C.gilt);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,40,20,0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Dust of far stars behind everything (the same each time).
  const DUST = (() => {
    const rnd = L.rng(424242), out = [];
    for (let i = 0; i < 420; i++) out.push([rnd(), rnd(), Math.pow(rnd(), 4)]);
    return out;
  })();
  function drawSpaceBack(ctx, w, h, C, drift) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, C.space[0]);
    g.addColorStop(1, C.space[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const dx = drift ? drift[0] : 0, dy = drift ? drift[1] : 0;
    for (const d of DUST) {
      const x = ((d[0] * w + dx) % w + w) % w, y = ((d[1] * h + dy) % h + h) % h, s = 0.6 + d[2] * 1.6;
      ctx.globalAlpha = 0.25 + d[2] * 0.7;
      ctx.fillStyle = '#f4ead2';
      ctx.fillRect(x, y, s, s);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- The night sky ---------- */

  const skyVec = (ra, dec) => [Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG)];
  // A direction (of any length) as [right ascension, declination] in degrees.
  const skyOf = (v) => [((Math.atan2(v[1], v[0]) / DEG) % 360 + 360) % 360, Math.asin(L.clamp(v[2] / (Math.hypot(v[0], v[1], v[2]) || 1), -1, 1)) / DEG];

  // The stars over a world: { stars: [{ ra, dec, b }], band } (b, brightness, 0 to 1), with the
  // galaxy's band across the sky. The same each time for the same seed.
  function stars(seed) {
    const rnd = L.rng(seed), out = [];
    for (let i = 0; i < 1400; i++) {
      const z = rnd() * 2 - 1;
      out.push({ ra: rnd() * 360, dec: Math.asin(z) / DEG, b: Math.pow(rnd(), 5.5), tint: rnd() });
    }
    const tilt = (35 + rnd() * 50) * DEG, node = rnd() * TAU, ct = Math.cos(tilt), st = Math.sin(tilt), cn = Math.cos(node), sn = Math.sin(node);
    const fromBand = (along, off) => {
      const v = skyVec(along, off), y = v[1] * ct - v[2] * st, z = v[1] * st + v[2] * ct;
      return skyOf([v[0] * cn - y * sn, v[0] * sn + y * cn, z]);
    };
    for (let i = 0; i < 1900; i++) {
      const g = (rnd() + rnd() + rnd() - 1.5) * 9;
      const [ra, dec] = fromBand(rnd() * 360, g);
      out.push({ ra, dec, b: Math.pow(rnd(), 8) * 0.55, tint: rnd(), band: true });
    }
    const band = [];
    for (let a = 0; a <= 360; a += 3) band.push(fromBand(a, 0));
    return { stars: out, band };
  }

  // The sky as a watcher sees it: o = { az, alt (where they look, in degrees, az 0 north and 90
  // east), fov (degrees across the view), w, h, hour (degrees the sky has turned) }.
  function skyView(o) {
    const lat = 52 * DEG, sl = Math.sin(lat), cl = Math.cos(lat), H = (o.hour || 0) * DEG;
    const az = o.az * DEG, al = o.alt * DEG;
    const f = [Math.cos(al) * Math.cos(az), Math.cos(al) * Math.sin(az), Math.sin(al)];
    const r = [-Math.sin(az), Math.cos(az), 0];
    const up = cross(f, r);
    const scale = (o.w / 2) / (2 * Math.tan(o.fov * DEG / 4)), cx = o.w / 2, cy = o.h / 2;
    const out = [0, 0, 0];
    // A star's place (ra, dec) in the watcher's sky: [north, east, up].
    const local = (ra, dec) => {
      const d = dec * DEG, hA = H - ra * DEG, cd = Math.cos(d), ex = cd * Math.cos(hA), ey = cd * Math.sin(hA), ez = Math.sin(d);
      return [-sl * ex + cl * ez, -ey, cl * ex + sl * ez];
    };
    // A direction [north, east, up] on the screen: [x, y, ok] (all: even well behind the
    // watcher, far off the screen).
    const screen = (p, all) => {
      let dz = p[0] * f[0] + p[1] * f[1] + p[2] * f[2];
      if (dz < -0.3 && !all) { out[2] = 0; return out; }
      dz = Math.max(dz, -0.9995);
      const dx = p[0] * r[0] + p[1] * r[1] + p[2] * r[2], dy = p[0] * up[0] + p[1] * up[1] + p[2] * up[2], s = 2 / (1 + dz) * scale;
      out[0] = cx + dx * s; out[1] = cy - dy * s; out[2] = 1;
      return out;
    };
    // The direction at a point of the screen, and where that is among the stars.
    const direction = (x, y) => {
      const X = (x - cx) / scale, Y = -(y - cy) / scale, rr = Math.hypot(X, Y), th = 2 * Math.atan(rr / 2);
      const dx = rr ? X / rr : 0, dy = rr ? Y / rr : 0, s = Math.sin(th), c = Math.cos(th);
      return [0, 1, 2].map((i) => f[i] * c + (r[i] * dx + up[i] * dy) * s);
    };
    const toSky = (p) => {
      const ex = -sl * p[0] + cl * p[2], ey = -p[1], ez = cl * p[0] + sl * p[2];
      const dec = Math.asin(L.clamp(ez, -1, 1)), hA = Math.atan2(ey, ex);
      return [(((H - hA) / DEG) % 360 + 360) % 360, dec / DEG];
    };
    const altAz = (p) => [Math.atan2(p[1], p[0]) / DEG, Math.asin(L.clamp(p[2], -1, 1)) / DEG];
    return { local, screen, direction, toSky, altAz, scale, cx, cy, w: o.w, h: o.h, fov: o.fov };
  }

  // The hills on the horizon, as an altitude in degrees for each direction.
  const hill = (az, seed) => 1.2 + Math.sin(az * DEG * 3 + seed) * 0.9 + Math.sin(az * DEG * 7 + seed * 2) * 0.45 + Math.sin(az * DEG * 17 + seed * 3) * 0.2;

  // Draws the sky. o: { view, sky (from stars()), seed, constellations, sel (an id), draft
  // ({ pts, links, last }), mouse ([x, y]), others ([{ id, name, look, ra, dec, size (degrees
  // across), lit (0 to 1) }]), C }. Answers with what can be clicked: { stars: [[x, y, ra, dec,
  // brightness]], worlds: [[x, y, r, id]], cons: [{ id, qs ([x, y, shown] for each star),
  // links, at (where its name is) }] }.
  function drawSky(ctx, o) {
    const V = o.view, C = o.C, w = V.w, h = V.h, hit = { stars: [], worlds: [], cons: [] };
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#04050b');
    g.addColorStop(0.65, '#0b1020');
    g.addColorStop(1, '#1a1f33');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const fade = (p) => L.smooth(-0.01, 0.12, p[2]); // stars dim near the horizon
    const zoom = L.clamp(Math.pow(110 / V.fov, 0.5), 0.8, 2.2);
    // The galaxy's band: soft, wider the nearer the middle (its widths are in degrees).
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [deg, a] of [[24, 0.018], [18, 0.02], [13, 0.024], [9, 0.026], [5, 0.03]]) {
      ctx.beginPath();
      let on = false;
      for (const s of o.sky.band) {
        const p = V.local(s[0], s[1]);
        const q = p[2] > -0.05 ? V.screen(p) : null;
        if (!q || !q[2]) { on = false; continue; }
        if (on) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); on = true; }
      }
      ctx.strokeStyle = 'rgba(200,210,240,' + a + ')';
      ctx.lineWidth = deg * DEG * V.scale;
      ctx.stroke();
    }
    ctx.restore();
    // The stars.
    for (const st of o.sky.stars) {
      const p = V.local(st.ra, st.dec);
      if (p[2] < -0.01) continue;
      const q = V.screen(p);
      if (!q[2] || q[0] < -4 || q[0] > w + 4 || q[1] < -4 || q[1] > h + 4) continue;
      const b = st.b, a = (0.22 + 0.78 * b) * fade(p), s = (0.55 + 2.1 * b) * zoom;
      ctx.globalAlpha = a;
      ctx.fillStyle = b > 0.5 ? (st.tint < 0.3 ? '#cfe0ff' : st.tint > 0.8 ? '#ffe2b8' : '#fff8ec') : '#f1ecdf';
      if (s < 1.6) ctx.fillRect(q[0] - s / 2, q[1] - s / 2, s, s);
      else { ctx.beginPath(); ctx.arc(q[0], q[1], s / 2, 0, TAU); ctx.fill(); }
      if (b > 0.82) {
        const x = q[0], y = q[1], g = ctx.createRadialGradient(x, y, 0, x, y, s * 3.2);
        g.addColorStop(0, 'rgba(255,246,228,0.5)');
        g.addColorStop(1, 'rgba(255,246,228,0)');
        ctx.globalAlpha = a;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, s * 3.2, 0, TAU);
        ctx.fill();
      }
      if (b > 0.06 || st.band === undefined) hit.stars.push([q[0], q[1], st.ra, st.dec, b]);
    }
    ctx.globalAlpha = 1;
    // Names don't sit on each other: one that would is moved down a line, or more.
    const placed = [];
    const place = (text, x, y, font) => {
      ctx.font = font;
      const half = ctx.measureText(text).width / 2 + 3;
      for (let i = 0; i < 5; i++, y += 16) {
        const box = [x - half, y - 14, x + half, y + 4];
        if (!placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) { placed.push(box); break; }
      }
      return y;
    };
    // Moons and planets.
    for (const ow of o.others || []) {
      const p = V.local(ow.ra, ow.dec);
      if (p[2] < -0.03) continue;
      const q = V.screen(p);
      if (!q[2]) continue;
      const x = q[0], y = q[1], r = Math.max(2.5, ow.size / 2 * DEG * V.scale);
      if (x < -r - 60 || x > w + r + 60 || y < -r - 60 || y > h + r + 60) continue;
      skyWorld(ctx, x, y, r, ow, C, fade(p));
      const font = 'italic 400 14px ' + C.serif;
      label(ctx, ow.name, x, place(ow.name, x, y + r + 16, font), font, 'rgba(230,205,150,' + (0.9 * fade(p)).toFixed(2) + ')', null);
      hit.worlds.push([x, y, Math.max(r, 12), ow.id]);
    }
    // Constellations.
    const drawCon = (pts, links, picked, name, id) => {
      const qs = pts.map((s) => { const p = V.local(s[0], s[1]), q = V.screen(p); return [q[0], q[1], q[2] && p[2] > -0.05 ? Math.max(0.15, fade(p)) : 0]; });
      ctx.beginPath();
      for (const [a, b] of links) {
        const qa = qs[a], qb = qs[b];
        if (!qa || !qb || !qa[2] || !qb[2]) continue;
        ctx.moveTo(qa[0], qa[1]);
        ctx.lineTo(qb[0], qb[1]);
      }
      ctx.strokeStyle = picked ? 'rgba(244,214,140,0.95)' : 'rgba(214,180,106,0.6)';
      ctx.lineWidth = picked ? 2 : 1.3;
      ctx.stroke();
      for (const q of qs) {
        if (!q[2]) continue;
        ctx.globalAlpha = q[2];
        ctx.fillStyle = picked ? '#fff1c8' : '#fff8ec';
        ctx.beginPath();
        ctx.arc(q[0], q[1], picked ? 3.2 : 2.4, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      const vis = qs.filter((q) => q[2] > 0.2);
      if (name && vis.length) {
        // The name goes under its lowest star, so it's plainly that constellation's.
        const low = vis.reduce((a, q) => (q[1] > a[1] ? q : a)), cx = low[0], cy = low[1];
        ctx.save();
        ctx.font = 'italic 400 ' + (picked ? 17 : 15) + 'px ' + C.serif;
        if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
        const ly = place(name, cx, cy + 22, ctx.font);
        label(ctx, name, cx, ly, ctx.font, picked ? 'rgba(250,226,160,1)' : 'rgba(214,180,106,0.85)', null);
        ctx.restore();
        if (id) hit.cons.push({ id, qs, links, at: [cx, ly - 6] });
      } else if (id && vis.length) hit.cons.push({ id, qs, links, at: null });
    };
    for (const cn of o.constellations || []) drawCon(cn.pts, cn.links, cn.id === o.sel, cn.name, cn.id);
    if (o.draft) {
      drawCon(o.draft.pts, o.draft.links, true, '', null);
      const last = o.draft.last != null ? o.draft.pts[o.draft.last] : null;
      if (last && o.mouse) {
        const q = V.screen(V.local(last[0], last[1]));
        if (q[2]) {
          ctx.beginPath();
          ctx.moveTo(q[0], q[1]);
          ctx.lineTo(o.mouse[0], o.mouse[1]);
          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = 'rgba(244,214,140,0.8)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
    // The ground, with its hills, and the four quarters on the horizon. Seen from below (the
    // watcher looks at least a little up), the line of hills is a ring round the sky on the
    // screen, and the ground is all that's outside it.
    const seed = o.seed || 0, ring = [];
    let top = h;
    for (let az = 0; az < 360; az += 2) {
      const al = hill(az, seed) * DEG, p = [Math.cos(al) * Math.cos(az * DEG), Math.cos(al) * Math.sin(az * DEG), Math.sin(al)];
      const q = V.screen(p, true);
      ring.push([q[0], q[1]]);
      if (q[0] > -20 && q[0] < w + 20) top = Math.min(top, q[1]);
    }
    const hills = () => { ring.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); };
    ctx.beginPath();
    ctx.rect(-1e7, -1e7, 2e7, 2e7);
    hills();
    const gg = ctx.createLinearGradient(0, L.clamp(top, 0, h - 1), 0, h);
    gg.addColorStop(0, '#0c0b10');
    gg.addColorStop(1, '#050407');
    ctx.fillStyle = gg;
    ctx.fill('evenodd');
    ctx.beginPath();
    hills();
    ctx.strokeStyle = 'rgba(120,110,150,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    for (const [name, az] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) {
      const al = (hill(az, seed) + 2.2) * DEG, p = [Math.cos(al) * Math.cos(az * DEG), Math.cos(al) * Math.sin(az * DEG), Math.sin(al)];
      const q = V.screen(p);
      if (q[2] && q[0] > 0 && q[0] < w) label(ctx, name, q[0], q[1], '400 17px ' + C.serif, 'rgba(214,180,106,0.9)', null);
    }
    return hit;
  }

  // A moon or planet in the sky, lit on one side.
  function skyWorld(ctx, x, y, r, ow, C, alpha) {
    const lk = lookOf(ow), base = lk.base ? lk.base[1] : '#5f8f8a';
    ctx.save();
    ctx.globalAlpha = alpha;
    if (r < 4) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
      g.addColorStop(0, 'rgba(255,240,210,0.9)');
      g.addColorStop(1, 'rgba(255,240,210,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 3, 0, TAU);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = '#10121c';
    ctx.fill();
    ctx.clip();
    // the lit side
    const f = L.clamp(ow.lit == null ? 0.75 : ow.lit, 0, 1), rx = Math.abs(2 * f - 1) * r;
    ctx.beginPath();
    ctx.arc(x, y, r, -Math.PI / 2, Math.PI / 2);
    if (f >= 0.5) ctx.ellipse(x, y, rx, r, 0, Math.PI / 2, Math.PI * 1.5);
    else ctx.ellipse(x, y, rx, r, 0, Math.PI / 2, -Math.PI / 2, true);
    ctx.closePath();
    const g = ctx.createRadialGradient(x + r * 0.3, y - r * 0.3, 0, x, y, r * 1.1);
    g.addColorStop(0, '#fff6e0');
    g.addColorStop(1, base);
    ctx.fillStyle = r > 10 ? g : base;
    ctx.fill();
    if (r > 14 && ow.look === 'rock') {
      const rnd = L.rng(L.hash(ow.id));
      ctx.fillStyle = 'rgba(40,36,30,0.25)';
      for (let i = 0; i < 9; i++) {
        ctx.beginPath();
        ctx.arc(x + (rnd() - 0.5) * r * 1.4, y + (rnd() - 0.5) * r * 1.4, r * (0.05 + rnd() * 0.14), 0, TAU);
        ctx.fill();
      }
    }
    if (r > 14 && ow.look === 'gas') {
      ctx.strokeStyle = 'rgba(110,80,50,0.35)';
      ctx.lineWidth = r * 0.12;
      for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(x - r, y + i * r * 0.32); ctx.lineTo(x + r, y + i * r * 0.32 + r * 0.05); ctx.stroke(); }
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.strokeStyle = 'rgba(214,180,106,' + (0.35 * alpha).toFixed(2) + ')';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  return {
    R, CX, CY, HALF, GLOBE, DISC, RIM, ISLES, SUN, TILT, LOOKS,
    toSphere, fromSphere, lonLat, fromLonLat, turn, facing, facingPoint, wrapX, nearWay, unwrap, pieces,
    globeProj, discProj, trace, decor, isles, drawWorld, drawMap, drawSun, drawSpaceBack, label,
    scaleOf, extentOf, layout, lookOf,
    stars, skyView, skyOf, skyVec, drawSky
  };
});
