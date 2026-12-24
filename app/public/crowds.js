/*
  Writing Planning Tool: where people's faces go on the map, so that a crowd is tidy.

  Plain functions that neither save nor draw anything, for the map page (window.Crowds) and the
  tests in app/tests (through require()).

  People who are at the same place, as far as anyone can tell at this zoom, stand together: a
  company, its faces side by side in even rows over one straight stand. lay() makes up the
  companies and finds each its spot over its place, so that none covers another, and towns' dots,
  landmarks and other people's places stay in sight where they can. To keep clear, a company moves
  along until its stand is under one end of it, like a flag's, or stands taller, or leans a
  little. Two that still can't keep clear of each other become one, with a stand for each of its
  places. On paper, where there's no pointing at a face to see whose it is, a company is a list
  instead: its faces one over another, each with its name beside it.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Crowds = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // All in pixels:
  const GAP = 2;     // between two faces
  const RISE = 14;   // from a place up to the faces over it
  const SAME = 10;   // two places nearer each other than this look like one
  const PLANT = 12;  // and someone this near a town's dot, or a landmark, is at it
  const LEVEL = 16;  // places no farther up or down from each other than this can share a company from the start
  const CLEAR = 3;   // the least room between two companies
  const BESIDE = 5;  // from a face to its name, in a list

  const TALLER = [0, 8, 16, 26, 38, 52, 68]; // how much taller than RISE a stand can be,
  const TALL = 0.055;   // and what each pixel of that costs
  const LEAN = [6, 12, 18]; // how far it can lean,
  const SLANT = 1;      // what that costs, however little,
  const LEANS = 0.15;   // and for each pixel
  const ALONG = 1.6;    // to have its stand under one end of it
  const COVER = 5;      // to cover a town's dot, a landmark or somebody's place (to touch one, GRAZE)
  const GRAZE = 1;
  const LOST = 4;       // to leave no room for the name of a town or a landmark,
  const WORSE = 0.4;    // and what it costs, of how much worse a spot is, to leave it only a worse one
  const CROSS = 8;      // to have somebody's stand run behind it
  const CLASH = 60;     // to cover another company (up to twice that, the more it covers)
  const OUT = 20;       // to go off the edge of the sheet, for each of a list
  const OTHER = 0.8;    // to have the names in a list on the left, or a row fewer than usual
  const STAY = 2;       // how much better another spot must be for a company to move as you zoom
  const PUSHED = 2;     // how much worse than its best a company's spot is when it's been pushed off that
  const TRIES = 12;     // how many tangles to look into, and how many names without room (it takes a while)

  const meet = (p, q, by) => p[0] < q[2] + by && q[0] < p[2] + by && p[1] < q[3] + by && q[1] < p[3] + by;
  const common = (p, q) => Math.max(0, Math.min(p[2], q[2]) - Math.max(p[0], q[0])) * Math.max(0, Math.min(p[3], q[3]) - Math.max(p[1], q[1]));
  const sizeOf = (b) => (b[2] - b[0]) * (b[3] - b[1]);
  const shift = (b, x, y) => [b[0] + x, b[1] + y, b[2] + x, b[3] + y];

  /* ---------- The shape of a company ---------- */

  // How big each face is: smaller, the more there are.
  const faceSize = (n) => (n > 24 ? 23 : n > 15 ? 25 : n > 8 ? 28 : n > 3 ? 30 : 32);

  // How many faces go in each row, from the top one down: as even as can be, the longer rows below.
  function rowsOf(n, fewer = 0) {
    const rows = (n < 4 ? 1 : n < 9 ? 2 : n < 16 ? 3 : n < 25 ? 4 : Math.ceil(n / 8)) - fewer;
    return Array.from({ length: rows }, (_, i) => Math.floor((n + i) / rows));
  }

  // n faces in rows (rowsOf(), or so many rows fewer), about the middle of their bottom edge: { size (of
  // a face), slots (the middle of each face, as you'd read them), boxes (what the rows cover), foot
  // (how far a stand can be to either side of the middle and still be under a face of the bottom
  // row), step }.
  function inRows(n, fewer = 0) {
    const size = faceSize(n), step = size + GAP, rows = rowsOf(n, fewer), slots = [], boxes = [];
    let y = -size / 2;
    for (let i = rows.length - 1; i >= 0; i--) {
      const half = (rows[i] - 1) / 2 * step;
      slots.unshift(...Array.from({ length: rows[i] }, (_, j) => [j * step - half, y]));
      boxes.push([-half - size / 2, y - size / 2, half + size / 2, y + size / 2]);
      // (two rows of unlike lengths fit into each other)
      if (i) y -= (rows[i] - rows[i - 1]) % 2 ? step * 0.87 : step;
    }
    return { size, step, slots, boxes, foot: (rows[rows.length - 1] - 1) / 2 * step };
  }

  // The same as a list, given how wide each one's name is: one over another with the names on one
  // side (-1 left, 1 right); more than five go in two columns, with the names on the outside.
  function inList(widths, side) {
    const n = widths.length, two = n > 5, size = 28, step = size + GAP, high = two ? Math.ceil(n / 2) : n, slots = [], boxes = [], sides = [];
    widths.forEach((w, i) => {
      const to = two ? (i % 2 ? 1 : -1) : side, y = ((two ? i >> 1 : i) - high + 1) * step - size / 2, x = two ? to * step / 2 : 0;
      slots.push([x, y]);
      sides.push(to);
      const far = x + to * (size / 2 + BESIDE + w), near = x - to * size / 2;
      boxes.push([Math.min(far, near), y - size / 2, Math.max(far, near), y + size / 2]);
    });
    return { size, step, slots, boxes, sides, foot: two ? step / 2 : 0 };
  }

  /* ---------- Making up the companies ---------- */

  // The places people are at: [{ mark (the town or landmark it is, if it's one), at, x, y, r (how far
  // up from it its stand begins), people }]
  function places(people, marks, k) {
    const out = [];
    for (const p of people) {
      const x = p.at[0] * k, y = p.at[1] * k;
      let mark = null, near = PLANT, here = null, best = SAME;
      for (const m of marks) { const d = Math.hypot(x - m.x, y - m.y) - m.r; if (d < near) { near = d; mark = m; } }
      if (mark) here = out.find((s) => s.mark === mark);
      else for (const s of out) { const d = Math.hypot(x - s.x, y - s.y); if (!s.mark && d < best) { best = d; here = s; } }
      if (!here) out.push(here = mark ? { mark, at: mark.at, x: mark.x, y: mark.y, r: mark.r, people: [] } : { mark: null, at: p.at, x, y, r: 0, people: [] });
      here.people.push(p);
    }
    return out;
  }

  // The company of everyone at these places: { key, n, X, Y (the point it's placed from: over the
  // middle of its places, level with the highest), up (how far its stands begin above that), half
  // (how far its places reach to either side), stands, forms (the shapes it can take) }.
  function company(stands, o) {
    const xs = stands.map((s) => s.x), x0 = Math.min(...xs), x1 = Math.max(...xs), top = stands.reduce((a, b) => (b.y - b.r < a.y - a.r ? b : a));
    // From left to right, so that everyone's near their own stand.
    const sorted = stands.slice().sort((a, b) => a.x - b.x || a.y - b.y), people = sorted.flatMap((s) => s.people), n = people.length;
    return {
      key: people.map((p) => p.id).sort().join(' '), n, people, stands: sorted, X: (x0 + x1) / 2, Y: top.y, up: top.r, half: (x1 - x0) / 2, spot: null,
      forms: !o.list ? (n > 3 && n / (rowsOf(n).length - 1) <= 5 ? [inRows(n), inRows(n, 1)] : [inRows(n)]) : n > 5 ? [inList(people.map((p) => p.w), 0)] : [inList(people.map((p) => p.w), 1), inList(people.map((p) => p.w), -1)]
    };
  }

  // Whether two companies are best as one from the start: their faces would cover each other over
  // their own places, and as one they'd stand straight over all of these.
  function belong(a, b, o) {
    if (o.list || Math.abs((a.Y - a.up) - (b.Y - b.up)) > LEVEL) return false;
    const x0 = Math.min(a.X - a.half, b.X - b.half), x1 = Math.max(a.X + a.half, b.X + b.half), size = Math.max(a.forms[0].size, b.forms[0].size);
    if (Math.max(a.X - a.half, b.X - b.half) - Math.min(a.X + a.half, b.X + b.half) >= size + GAP) return false;
    const ys = a.stands.concat(b.stands).map((s) => s.y - s.r);
    return x1 - x0 <= inRows(a.n + b.n).foot * 2 + size / 2 && Math.max(...ys) - Math.min(...ys) <= LEVEL;
  }

  /* ---------- Finding each its spot ---------- */

  // The spots a company could have: [{ key, form, dx (how far the middle of its faces is to the side),
  // dy (how far their bottom edge is above its place, negative), boxes, stands (as lines), cost }],
  // boxes and lines in pixels on the map.
  function spotsOf(c, marks, before, sheet) {
    const out = [], inside = sheet && c.X > sheet[0] && c.Y > sheet[1] && c.X < sheet[2] && c.Y < sheet[3];
    for (const [i, form] of c.forms.entries()) {
      const free = Math.max(0, form.foot - c.half), along = [[0, 0]];
      for (let d = form.step / 2; d < free + 0.01; d += form.step / 2) along.push([d, ALONG * d / form.foot], [-d, ALONG * d / form.foot]);
      const end = free ? ALONG * free / form.foot : 0;
      for (const d of LEAN) along.push([free + d, end + SLANT + d * LEANS], [-free - d, end + SLANT + d * LEANS]);
      for (const [dx, side] of along) {
        for (const more of TALLER) {
          const dy = -c.up - RISE - more, boxes = form.boxes.map((b) => shift(b, c.X + dx, c.Y + dy)), lines = c.stands.map((s) => standOf(c, s, form, dx, dy));
          let cost = side + more * TALL + i * OTHER;
          if (inside) for (const b of boxes) if (b[0] < sheet[0] || b[1] < sheet[1] || b[2] > sheet[2] || b[3] > sheet[3]) cost += OUT;
          for (const m of marks) {
            if (c.stands.some((s) => s.mark === m)) continue;
            let deep = 0;
            for (const b of boxes) deep = Math.max(deep, Math.min(m.x + m.r - b[0], b[2] - m.x + m.r, m.y + m.r - b[1], b[3] - m.y + m.r));
            if (deep > 0) cost += deep > 3 ? COVER : GRAZE;
            else if (lines.some((l) => through(l, [m.x - m.r, m.y - m.r, m.x + m.r, m.y + m.r]))) cost += COVER;
          }
          const key = i + ':' + Math.round(dx) + ':' + more;
          if (before && before.key === key) cost -= STAY;
          out.push({ key, form, dx, dy, boxes, lines, all: around(boxes.concat(lines)), cost, hides: [] });
        }
      }
    }
    return out;
  }
  // A place's stand, as [x0, y0, x1, y1]: straight up to the faces, or to the nearest end of the bottom
  // row of them.
  const standOf = (c, s, form, dx, dy) => [s.x, s.y - s.r, Math.max(c.X + dx - form.foot, Math.min(c.X + dx + form.foot, s.x)), c.Y + dy];

  // Whether a line runs through a box.
  function through(l, q) {
    const ax = l[0], ay = l[1], dx = l[2] - ax, dy = l[3] - ay;
    if (Math.max(ax, l[2]) < q[0] || Math.min(ax, l[2]) > q[2] || Math.max(ay, l[3]) < q[1] || Math.min(ay, l[3]) > q[3]) return false;
    // (the part of it that's level with the box, and the part that's over or under it)
    const x0 = dx ? (q[0] - ax) / dx : 0, x1 = dx ? (q[2] - ax) / dx : 1, y0 = dy ? (q[1] - ay) / dy : 0, y1 = dy ? (q[3] - ay) / dy : 1;
    return Math.max(0, Math.min(x0, x1), Math.min(y0, y1)) < Math.min(1, Math.max(x0, x1), Math.max(y0, y1));
  }

  // What it costs two companies to have these spots.
  function between(p, q) {
    let cost = 0;
    if (!meet(p.all, q.all, CLEAR)) return cost;
    for (const a of p.boxes) for (const b of q.boxes) if (meet(a, b, CLEAR)) cost = Math.max(cost, CLASH * (1 + common(a, b) / Math.min(sizeOf(a), sizeOf(b))));
    for (const [x, y] of [[p, q], [q, p]]) for (const l of x.lines) if (y.boxes.some((b) => through(l, b))) cost += CROSS;
    return cost;
  }

  // The box round all of these, boxes or lines.
  function around(bs) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of bs) { x0 = Math.min(x0, b[0], b[2]); y0 = Math.min(y0, b[1], b[3]); x1 = Math.max(x1, b[0], b[2]); y1 = Math.max(y1, b[1], b[3]); }
    return [x0, y0, x1, y1];
  }

  // The places the name of a town or a landmark could go (as many as names.js gives it), but for those
  // on another's dot. What's taken of them is told in bits, one for each.
  function room(m, marks) {
    m.rooms = m.names ? m.names().map(({ box, cost }) => ({ box: shift(box, m.x, m.y), cost })).filter(({ box }) => !marks.some((o) => o !== m && meet(box, [o.x - o.r, o.y - o.r, o.x + o.r, o.y + o.r], -1))).slice(0, 30).map((r) => Object.assign(r, { wide: [r.box[0] - 1, r.box[1], r.box[2] + 1, r.box[3]] })) : [];
    m.all = m.rooms.length ? around(m.rooms.map((r) => r.box)) : null;
    m.left = new Map();
  }
  const taken = (m, s) => (meet(m.all, s.all, 1) ? m.rooms.reduce((bits, { box, wide }, i) => (s.boxes.some((b) => meet(b, box, 1)) || s.lines.some((l) => through(l, wide)) ? bits | 1 << i : bits), 0) : 0);
  // What it costs to leave a name only the places that aren't taken.
  function left(m, bits) {
    let cost = m.left.get(bits);
    if (cost === undefined) {
      cost = LOST;
      m.rooms.forEach((r, i) => { if (!(bits & 1 << i)) cost = Math.min(cost, r.cost * WORSE); });
      m.left.set(bits, cost);
    }
    return cost;
  }

  // What's taken of the room for names, by these companies.
  function taking(cs) {
    const gone = new Map();
    for (const c of cs) if (c.spot) for (const [m, bits] of c.spot.hides) gone.set(m, (gone.get(m) || 0) | bits);
    return gone;
  }

  // The best spot for a company, with the others where they are: any, or one that leaves the place of
  // m0's name that's this bit free.
  function best(c, m0, bit) {
    const gone = taking(c.near);
    let top = null, least = Infinity;
    for (const s of c.spots) {
      if (m0 && s.hides.some(([m, bits]) => m === m0 && bits & bit)) continue;
      let cost = s.cost;
      for (const [m, bits] of s.hides) { const was = gone.get(m) || 0; cost += left(m, was | bits) - left(m, was); }
      for (const d of c.near) { if (cost >= least) break; if (d.spot) cost += between(s, d.spot); }
      if (cost < least) { least = cost; top = s; }
    }
    return top;
  }

  // Each takes its best spot, the biggest first; then they move out of each other's way for as long
  // as that helps. What's settled already moves only when something near it does.
  function settle(list, marks, o) {
    for (const c of list) {
      if (c.spots) continue;
      c.spots = spotsOf(c, marks, o.was && o.was.get(c.key), o.sheet);
      c.reach = around(c.spots.map((s) => s.all));
      c.ideal = c.spots.reduce((a, b) => (b.cost < a.cost ? b : a));
      for (const m of marks) {
        if (!m.rooms) room(m, marks);
        if (m.all && meet(m.all, c.reach, 1)) for (const s of c.spots) { const bits = taken(m, s); if (bits) s.hides.push([m, bits]); }
      }
    }
    // (near enough to be in each other's way, or in that of the same name)
    for (const c of list) c.near = list.filter((d) => d !== c && meet(c.reach, d.reach, 100));
    const order = list.slice().sort((a, b) => b.n - a.n || (a.key < b.key ? -1 : 1));
    for (const c of order) if (!c.spot) { c.spot = best(c); c.stale = true; for (const d of c.near) d.stale = true; }
    for (let t = 0; t < 8 && order.some((c) => c.stale); t++) {
      for (const c of order) {
        if (!c.stale) continue;
        c.stale = false;
        const s = best(c);
        if (s !== c.spot) { c.spot = s; for (const d of c.near) d.stale = true; }
      }
    }
  }

  // What it costs these companies to have the spots they have, with all they're in the way of.
  function costOf(cs) {
    const on = new Set(cs);
    let sum = 0;
    for (const c of cs) { sum += c.spot.cost; for (const d of c.near) sum += between(c.spot, d.spot) * (on.has(d) ? 0.5 : 1); }
    for (const [m, bits] of taking(new Set(cs.concat(cs.flatMap((c) => c.near))))) sum += left(m, bits);
    return sum;
  }

  // Two in each other's way, or one that's been pushed far off by the other, may get out of it together,
  // though neither could alone.
  // Answers how many more times it can look (tries, less those it took).
  function untangle(list, tries) {
    for (const c of list) {
      for (const d of c.near) {
        if (!tries || !(between(c.spot, d.spot) || c.spot.cost > c.ideal.cost + PUSHED && between(c.ideal, d.spot))) continue;
        tries--;
        const were = [c.spot, d.spot];
        let least = costOf([c, d]) - 0.01, found = were;
        for (const [a, b] of [[c, d], [d, c]]) {
          for (const s of a.spots.slice().sort((p, q) => p.cost - q.cost).slice(0, 40)) {
            a.spot = s;
            b.spot = best(b);
            const now = costOf([c, d]);
            if (now < least) { least = now; found = [c.spot, d.spot]; }
          }
          [c.spot, d.spot] = were;
        }
        [c.spot, d.spot] = found;
      }
    }
    return tries;
  }

  // Where a name has no room left, those in its way may make some together, though none of them could
  // alone.
  function makeRoom(list) {
    let tries = 0;
    for (const [m, bits] of taking(list)) {
      if (left(m, bits) < LOST || ++tries > TRIES) continue;
      const near = list.filter((c) => c.spots.some((s) => s.hides.some(([o]) => o === m))), were = near.map((c) => c.spot);
      let least = costOf(near) - 0.01, found = null;
      m.rooms.forEach((r, i) => {
        for (const c of near) if (c.spot.hides.some(([o, b]) => o === m && b & 1 << i)) c.spot = best(c, m, 1 << i) || c.spot;
        const now = costOf(near);
        if (now < least) { least = now; found = near.map((c) => c.spot); }
        near.forEach((c, j) => { c.spot = were[j]; });
      });
      if (found) near.forEach((c, j) => { c.spot = found[j]; });
    }
  }

  // Joins the companies that wanted() says are best as one, two and two, those nearest each other first.
  // Answers the list as it is then, or null when there are none.
  function joined(list, wanted, o) {
    const pairs = [], gone = new Set();
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) if (wanted(list[i], list[j])) pairs.push([Math.hypot(list[i].X - list[j].X, list[i].Y - list[j].Y), list[i], list[j]]);
    }
    if (!pairs.length) return null;
    const out = [];
    for (const [, a, b] of pairs.sort((p, q) => p[0] - q[0])) {
      if (gone.has(a) || gone.has(b)) continue;
      gone.add(a).add(b);
      out.push(company(a.stands.concat(b.stands), o));
    }
    return list.filter((c) => !gone.has(c)).concat(out);
  }

  // Finds everyone their place. people: [{ id, at (on the map), w (how wide their name is, for a list) }].
  // o: { k (how many pixels a map unit is), marks (what's best left in sight, and what people can be at:
  // [{ id, at, r, names }], r pixels from the middle to the edge, and names, if it has one, a function
  // that gives the places its name could go: [{ box (in pixels from its middle), cost }]), list (whether
  // they go in lists), sheet (on paper, its edges in pixels: [left, top, right, bottom]), was (what this
  // answered before) }.
  // Answers { list, was }, list the companies: [{ at (the point on the map it's placed from), size (of a
  // face), faces ([{ id, x, y, side }], the middle of each in pixels from there, and which side its name
  // is on in a list), boxes (what they cover, the same), foot, dx, dy, stands ([{ at, r, ids }], the
  // places its stands are at, and how far up from there they begin) }].
  function lay(people, o) {
    const k = o.k, marks = (o.marks || []).map((m) => ({ id: m.id, at: m.at, x: m.at[0] * k, y: m.at[1] * k, r: m.r, names: m.names }));
    let list = places(people, marks, k).map((s) => company([s], o));
    for (let next; (next = joined(list, (a, b) => belong(a, b, o), o));) list = next;
    for (let tries = TRIES; ;) {
      settle(list, marks, o);
      tries = untangle(list, tries);
      const next = joined(list, (a, b) => a.spot.boxes.some((p) => b.spot.boxes.some((q) => meet(p, q, 0))), o);
      if (!next) break;
      list = next;
    }
    makeRoom(list);
    return {
      was: new Map(list.map((c) => [c.key, { key: c.spot.key }])),
      list: list.map((c) => {
        const { form, dx, dy } = c.spot, slots = form.slots.map((q, i) => [q, i]);
        // (with more than one stand, everyone's as near over their own as can be)
        if (c.stands.length > 1 && !form.sides) slots.sort((a, b) => a[0][0] - b[0][0] || a[0][1] - b[0][1]);
        return {
          at: [c.X / k, c.Y / k], size: form.size, dx, dy, foot: form.foot,
          faces: c.people.map((p, i) => ({ id: p.id, x: slots[i][0][0] + dx, y: slots[i][0][1] + dy, side: form.sides ? form.sides[slots[i][1]] : 0 })),
          boxes: form.boxes.map((b) => shift(b, dx, dy)),
          stands: c.stands.map((s) => ({ at: s.at, r: s.r, ids: s.people.map((p) => p.id) }))
        };
      })
    };
  }

  return { lay, rowsOf, faceSize, inRows, inList, BESIDE };
});
