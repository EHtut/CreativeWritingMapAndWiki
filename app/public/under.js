/*
  Writing Planning Tool: what's under a town.

  A city, or a town with a wall, has sewers. sewers() grows them from the streets atlas.js laid
  out, as a town's really go: there's one under every street, each runs on into the next, wider the
  more comes into it, and the last comes out at the nearest water (or, where there's none, past the
  wall: along a street that leads out, or else straight out under it). Where two streets both lead down to it another way, there's none under the stretch
  between. Where they meet, and here and there between, there's a grate up in the street.

  Plain functions, given atlas.js's geometry (L), for the map page and the tests alike.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Under = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return (L) => {
    const STEP = 0.6;                       // how far apart the points of a sewer are (map units)
    const MEET = 0.85;                      // streets as near as this to each other share a sewer
    const REACH = 7;                        // how far a sewer goes on past the last house, to water
    const WIDTHS = [0.16, 0.25, 0.36, 0.5]; // how wide they are, from the smallest drain to the main

    // The sewers under a town: { pipes ([{ pts, w (which of WIDTHS) }], each running the way its
    // points go), grates ([{ at, r }]), falls (where they come out: [{ at, way }]) }. ways are its streets
    // ([[points], ...]); within(p) is whether a point is in the town, wet(p) whether it's in water,
    // and shore(p, reach) the nearest water's edge to it within reach ({ p, d }), or null.
    function sewers({ ways, within, wet, shore }) {
      const at = [], next = [], gates = [];
      const link = (i, j) => { if (i === j || next[i].some((e) => e[0] === j)) return; const d = L.dist(at[i], at[j]); next[i].push([j, d]); next[j].push([i, d]); };
      const past = Math.ceil(4 / STEP);
      for (const way of ways) {
        const pts = L.resample(way, STEP, false), dry = pts.map((p) => !wet(p)), on = pts.map((p, i) => dry[i] && within(p));
        for (let i = 0, last = -1; i < pts.length; i++) {
          if (!on[i]) { last = -1; continue; }
          at.push(pts[i]);
          next.push([]);
          const k = at.length - 1;
          if (last >= 0) link(last, k);
          last = k;
          // (where it leaves the town, a sewer could go on out with it)
          for (const by of [1, -1]) if (dry[i + by] && !on[i + by]) { const out = []; for (let j = i + by; dry[j] && out.length < past; j += by) out.push(pts[j]); if (out.length > 3) gates.push({ i: k, out }); }
        }
      }
      if (at.length < 6) return { pipes: [], grates: [], falls: [] };
      // Streets that meet, or cross, or come into the same place.
      const cell = (p) => Math.floor(p[0] / MEET) + ',' + Math.floor(p[1] / MEET), grid = new Map();
      at.forEach((p, i) => { const k = cell(p); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
      at.forEach((p, i) => { for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const j of grid.get(cell([p[0] + dx * MEET, p[1] + dy * MEET])) || []) if (j > i + 1 && L.dist(p, at[j]) < MEET) link(i, j); });
      // Each part of the town that hangs together (a river can run between two) drains by itself.
      const part = new Int32Array(at.length).fill(-1), sizes = [];
      for (let i = 0; i < at.length; i++) {
        if (part[i] >= 0) continue;
        const todo = [i], n = sizes.length;
        part[i] = n;
        sizes.push(0);
        while (todo.length) { const k = todo.pop(); sizes[n]++; for (const [j] of next[k]) if (part[j] < 0) { part[j] = n; todo.push(j); } }
      }
      // Where they come out: at the water nearest any of their streets, and for a big town again further on.
      // (For a good part of the town with no water by it and no street that leads out, one's dug straight
      // out under the wall, from where that's shortest, and as near to water as that can be.)
      const digOut = (n) => {
        const mid = [0, 1].map((k) => at.reduce((sum, p) => sum + p[k], 0) / at.length), ways = [];
        for (const i of at.map((p, j) => j).filter((j) => part[j] === n).sort((a, b) => L.dist(at[b], mid) - L.dist(at[a], mid) || a - b).slice(0, 60)) {
          let best = null;
          for (let a = 0; a < 16; a++) {
            const x = Math.cos(a * Math.PI / 8) * STEP, y = Math.sin(a * Math.PI / 8) * STEP, line = [];
            let far = 0; // (how many steps it is to the outside)
            for (let k = 1; k < 24 && (!far || k < far + past); k++) { const p = [at[i][0] + x * k, at[i][1] + y * k]; if (wet(p)) { far = 0; break; } line.push(p); if (!far && !within(p)) far = k; }
            if (far && (!best || far < best.far)) best = { i, far, out: line };
          }
          if (best) ways.push(best);
        }
        const least = Math.min(...ways.map((o) => o.far));
        return ways.filter((o) => o.far <= least + 1).slice(0, 12).map((o) => ({ o, d: (shore(at[o.i], 60) || { d: 60 }).d })).sort((a, b) => a.d - b.d).slice(0, 1).map((q) => q.o);
      };
      const out = [], near = at.map((p, i) => ({ i, to: shore(p, REACH) })).filter((o) => o.to).sort((a, b) => a.to.d - b.to.d);
      sizes.forEach((size, n) => {
        if (size * STEP < 5) return;
        const most = L.clamp(1 + Math.floor(size * STEP / 110), 1, 4), mine = [];
        for (const { i, to } of near) if (part[i] === n && mine.length < most && mine.every((o) => L.dist(at[o.i], at[i]) > 16)) mine.push({ i, out: [L.dist(at[i], to.p) > 0.2 ? to.p : at[i]] });
        const gate = mine.length ? null : gates.filter((g) => part[g.i] === n).map((g) => ({ g, d: (shore(at[g.i], 60) || { d: 60 }).d })).sort((a, b) => a.d - b.d)[0];
        out.push(...(gate ? [gate.g] : mine.length || size < at.length / 4 ? mine : digOut(n)));
      });
      // The shortest way to one of those, from every point.
      const far = new Float64Array(at.length).fill(Infinity), to = new Int32Array(at.length).fill(-1), heap = L.heap();
      for (const { i } of out) { far[i] = 0; heap.put(0, i); }
      while (heap.size()) {
        const [d, i] = heap.take();
        if (d > far[i]) continue;
        for (const [j, s] of next[i]) if (d + s < far[j]) { far[j] = d + s; to[j] = i; heap.put(d + s, j); }
      }
      // How much comes down each: the length of all the sewers that run into it.
      const down = Array.from(at, (p, i) => i).filter((i) => far[i] < Infinity).sort((a, b) => far[b] - far[a]), flow = new Float64Array(at.length), into = new Int32Array(at.length);
      for (const i of down) if (to[i] >= 0) { flow[to[i]] += flow[i] + far[i] - far[to[i]]; into[to[i]]++; }
      const most = Math.max(90, ...out.map((o) => flow[o.i])), widthAt = (i) => { const u = Math.sqrt(flow[i] / most); return u < 0.16 ? 0 : u < 0.36 ? 1 : u < 0.66 ? 2 : 3; };
      // They're drawn from their far ends down, each till it runs into one that's drawn already.
      const pipes = [], grates = [], gone = new Uint8Array(at.length), ends = new Map(out.map((o) => [o.i, o.out]));
      const lay = (pts, w) => { if (pts.length > 1) pipes.push({ pts, w }); };
      for (const i of down) {
        if (into[i] || gone[i]) continue;
        const run = [i];
        gone[i] = 1;
        while (to[run[run.length - 1]] >= 0) { const k = to[run[run.length - 1]]; run.push(k); if (gone[k]) break; gone[k] = 1; }
        const last = run[run.length - 1], end = to[last] < 0 ? ends.get(last) : null;
        if (!end && far[i] - far[last] < 1.6) { run.forEach((k) => { if (k !== last) gone[k] = 2; }); continue; } // (a stub)
        let pts = [at[i]], w = widthAt(i), since = 1.5;
        for (let k = 1; k < run.length; k++) {
          const p = at[run[k]], now = k === run.length - 1 && !end ? w : widthAt(run[k]);
          pts.push(p);
          since += L.dist(p, at[run[k - 1]]);
          if (into[run[k]] < 2 && since > 5.5) { grates.push({ at: p, r: 0.1 }); since = 0; }
          if (now !== w) { lay(pts, w); pts = [p]; w = now; }
        }
        lay(end ? pts.concat(end) : pts, w);
      }
      for (let i = 0; i < at.length; i++) if (into[i] > 1 && next[i].filter(([j]) => to[j] === i && gone[j] === 1).length > 1 && !grates.some((g) => L.dist(g.at, at[i]) < 1)) grates.push({ at: at[i], r: 0.08 + WIDTHS[widthAt(i)] * 0.5 });
      const falls = out.map((o) => { const e = o.out[o.out.length - 1], b = o.out.length > 1 ? o.out[o.out.length - 2] : at[o.i], q = L.dist(e, b) > 0.05 ? b : at[to.indexOf(o.i)] || [e[0], e[1] - 1], d = L.dist(e, q) || 1; return { at: e, way: [(e[0] - q[0]) / d, (e[1] - q[1]) / d], w: widthAt(o.i) }; });
      return { pipes, grates, falls };
    }

    // The stairs down to a tunnel, at one end of it: the steps, as lines, and what's round them. way
    // is the way in.
    function stairs([x, y], [a, b], s) {
      const at = (u, v) => [x + (a * u - b * v) * s, y + (b * u + a * v) * s];
      return { ring: [at(-1.3, -0.62), at(0.5, -0.62), at(0.5, 0.62), at(-1.3, 0.62)], steps: [-0.9, -0.5, -0.1].map((u) => [at(u, -0.62), at(u, 0.62)]) };
    }

    return { WIDTHS, sewers, stairs };
  };
});
