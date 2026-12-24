// Tests for app/public/crowds.js (where people's faces go on the map). Run with: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/crowds.js');
const N = require('../public/names.js');
const L = require('../public/atlas.js').lib;

const person = (id, at, w = 80) => ({ id, at, w });
const crowd = (n, at, name = 'p') => Array.from({ length: n }, (_, i) => person(name + i, at));
// A town: its dot, and with a name w pixels wide, the places that could go.
const town = (id, at, w) => ({ id, at, r: 8, names: w ? () => N.beside([0, 0], w, 20, 8).map((s) => ({ box: [s.dx - s.w / 2, s.dy - s.h / 2, s.dx + s.w / 2, s.dy + s.h / 2], cost: s.cost })) : null });
const lay = (people, o) => C.lay(people, { k: 1, ...o }).list;
const meet = (p, q) => p[0] < q[2] - 0.01 && q[0] < p[2] - 0.01 && p[1] < q[3] - 0.01 && q[1] < p[3] - 0.01;
// What a company covers, and each of its faces, in pixels on the map.
const boxes = (c, k = 1) => c.boxes.map(([x0, y0, x1, y1]) => [c.at[0] * k + x0, c.at[1] * k + y0, c.at[0] * k + x1, c.at[1] * k + y1]);
const faces = (list, k = 1) => list.flatMap((c) => c.faces.map((f) => ({ id: f.id, x: c.at[0] * k + f.x, y: c.at[1] * k + f.y, size: c.size })));
const covered = (list, m, k = 1) => list.some((c) => boxes(c, k).some((b) => meet(b, [m.at[0] * k - 6, m.at[1] * k - 6, m.at[0] * k + 6, m.at[1] * k + 6])));
function apart(list, k, what) {
  const fs = faces(list, k);
  for (const [i, a] of fs.entries()) for (const b of fs.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= Math.min(a.size, b.size) - 0.01, a.id + ' and ' + b.id + ' overlap ' + what);
  for (const [i, a] of list.entries()) for (const b of list.slice(i + 1)) assert.ok(!boxes(a, k).some((p) => boxes(b, k).some((q) => meet(p, q))), 'two companies overlap ' + what);
}

test('faces stand in even rows, the longer ones below', () => {
  assert.deepEqual([1, 3, 5, 8, 12, 20].map((n) => C.rowsOf(n)), [[1], [3], [2, 3], [4, 4], [4, 4, 4], [5, 5, 5, 5]]);
  for (let n = 1; n < 90; n++) {
    const rows = C.rowsOf(n);
    assert.equal(rows.reduce((a, b) => a + b, 0), n);
    assert.ok(rows[rows.length - 1] - rows[0] <= 1 && rows.every((r, i) => !i || r >= rows[i - 1]), n + ' in rows of ' + rows);
    assert.equal(C.inRows(n).slots.length, n);
    assert.ok(n < 2 || C.faceSize(n) <= C.faceSize(n - 1), 'the more there are, the smaller');
  }
});

test('everyone at one place is one company, over one straight stand', () => {
  for (const n of [1, 2, 4, 7, 13, 30]) {
    const list = lay(crowd(n, [50, 50]));
    assert.equal(list.length, 1);
    assert.equal(list[0].stands.length, 1);
    assert.ok(Math.abs(list[0].dx) <= list[0].foot, 'the stand is under a face');
    assert.deepEqual(list[0].faces.map((f) => f.id).sort(), crowd(n, [50, 50]).map((p) => p.id).sort());
    assert.ok(faces(list).every((f) => f.y + f.size / 2 < 50), 'over their place');
    apart(list, 1, 'among ' + n);
  }
});

test('and so are those a few pixels from each other', () => {
  const list = lay([person('ada', [50, 50]), person('bren', [55, 52]), person('corin', [47, 48])]);
  assert.equal(list.length, 1);
  assert.equal(list[0].stands.length, 1);
});

test('someone at a town stands on its dot, which stays in sight', () => {
  // (a few pixels off it, as a pin is when it's dropped by hand)
  const dot = town('mill', [50, 50]), [c] = lay([person('ada', [54, 47]), person('bren', [46, 52]), person('corin', [50, 60])], { marks: [dot] });
  assert.equal(c.faces.length, 3);
  assert.deepEqual(c.stands.map((s) => [s.at, s.r]), [[[50, 50], 8]]);
  assert.ok(!covered([c], dot));
});

test('faces keep off a town’s dot, and off other people’s stands', () => {
  // Up from their place, where they'd stand by themselves, there's a town.
  const up = town('up', [100, 66]);
  assert.ok(covered(lay(crowd(3, [100, 100])), up));
  assert.ok(!covered(lay(crowd(3, [100, 100]), { marks: [up] }), up));
  // Down from it there are others, whose faces would be in front of its stand.
  const list = lay(crowd(3, [100, 100], 'a').concat(crowd(3, [118, 140], 'b'))), [a, b] = ['a0', 'b0'].map((id) => list.find((c) => c.faces.some((f) => f.id === id)));
  assert.notEqual(a, b);
  const x = Math.max(a.at[0] + a.dx - a.foot, Math.min(a.at[0] + a.dx + a.foot, 100)), y = a.at[1] + a.dy;
  for (let t = 0; t <= 1; t += 0.05) for (const q of boxes(b)) assert.ok(!meet(q, [100 + (x - 100) * t, 100 + (y - 100) * t, 100 + (x - 100) * t, 100 + (y - 100) * t].map((v, i) => v + (i < 2 ? -0.1 : 0.1))), 'the stand is in sight');
});

test('companies keep clear of each other, and of other towns’ dots', () => {
  // Two towns 30 pixels apart, one up from the other, with people at both and a third town between.
  const towns = [town('high', [100, 100]), town('low', [130, 124]), town('inn', [96, 70])], list = lay(crowd(4, [100, 100], 'a').concat(crowd(3, [130, 124], 'b')), { marks: towns });
  assert.equal(list.length, 2);
  apart(list, 1, 'at the two towns');
  for (const t of towns) assert.ok(!covered(list, t), t.id + ' is in sight');
  // Any number of them, anywhere, at any zoom: none overlap, and nobody's left out.
  const rnd = L.rng(8);
  for (const k of [0.6, 1, 2.5, 6]) {
    for (const n of [10, 45]) {
      const people = Array.from({ length: n }, (_, i) => person('p' + i, [rnd() * 260, rnd() * 160])), marks = Array.from({ length: 12 }, (_, i) => town('t' + i, [rnd() * 260, rnd() * 160], 90)), got = lay(people, { k, marks });
      apart(got, k, 'at ' + k);
      assert.equal(new Set(faces(got, k).map((f) => f.id)).size, n);
      assert.equal(faces(got, k).length, n);
    }
  }
});

test('a town by a crowd keeps room for its name', () => {
  // There's a crowd on either side of the town, and straight over their own places they'd both be in
  // the way of its name.
  const t = { id: 'fort', at: [100, 60], r: 8, names: () => [{ box: [-100, -10, -12, 10], cost: 0 }, { box: [12, -10, 100, 10], cost: 1 }] };
  const people = crowd(3, [-5, 90], 'a').concat(crowd(3, [205, 90], 'b')), names = t.names().map(({ box: b }) => [b[0] + 100, b[1] + 60, b[2] + 100, b[3] + 60]);
  const free = (list) => names.some((b) => !list.some((c) => boxes(c).some((q) => meet(b, q))));
  assert.ok(!free(lay(people, { marks: [{ ...t, names: null }] })), 'it has none when nobody asks');
  const list = lay(people, { marks: [t] });
  assert.ok(free(list));
  apart(list, 1, 'round the name');
});

test('people too near each other to keep clear share a company, with a stand for each place', () => {
  const at = [[50, 50], [64, 52], [78, 49]], list = lay(at.map((p, i) => person('p' + i, p)));
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].stands.map((s) => s.at), at);
  assert.deepEqual(list[0].stands.map((s) => s.ids), [['p0'], ['p1'], ['p2']]);
  // Everyone's as near over their own place as can be: in the same order, from left to right.
  assert.deepEqual(list[0].faces.slice().sort((a, b) => a.x - b.x).map((f) => f.id), ['p0', 'p1', 'p2']);
  // Zoomed in, each is on their own.
  assert.equal(lay(at.map((p, i) => person('p' + i, p)), { k: 6 }).length, 3);
});

test('zooming a little moves nobody who needn’t move', () => {
  const rnd = L.rng(3), people = Array.from({ length: 24 }, (_, i) => person('p' + i, [rnd() * 200, rnd() * 130])), marks = Array.from({ length: 10 }, (_, i) => town('t' + i, [rnd() * 200, rnd() * 130], 80));
  const moved = (held) => {
    let was = null, last = null, n = 0;
    for (let k = 1.5; k < 5; k *= 1.03) {
      const r = C.lay(people, { k, marks, was: held ? was : null }), now = new Map(r.list.flatMap((c) => c.faces.map((f) => [f.id, [f.x, f.y]])));
      if (last) for (const [id, [x, y]] of now) if (Math.hypot(x - last.get(id)[0], y - last.get(id)[1]) > 2) n++;
      last = now;
      was = r.was;
    }
    return n;
  };
  const held = moved(true), loose = moved(false);
  assert.ok(held < loose, held + ' moves, not ' + loose);
  const first = C.lay(people, { k: 2, marks }), next = C.lay(people, { k: 2, marks, was: first.was });
  assert.deepEqual(next.list, first.list, 'and at the same zoom nobody moves at all');
});

test('on paper a company is a list, each name beside its face', () => {
  const people = ['Ada', 'Bren Haldane', 'Corin of the Reach'].map((n, i) => person('p' + i, [100, 200], n.length * 7)), [c] = lay(people, { list: true });
  assert.deepEqual(c.faces.map((f) => f.id), ['p0', 'p1', 'p2']);
  assert.ok(c.faces.every((f, i) => !i || f.y > c.faces[i - 1].y), 'from the top down');
  c.boxes.forEach((b, i) => { const f = c.faces[i]; assert.equal(f.side, 1); assert.ok(Math.abs(b[2] - (f.x + c.size / 2 + C.BESIDE + people[i].w)) < 0.01, 'with room for the name'); });
  // More than five go in two columns, their names on the outside.
  const [many] = lay(crowd(9, [100, 300]), { list: true });
  assert.ok(many.faces.every((f) => Math.sign(f.x - many.dx) === f.side));
  apart([c], 1, 'in a list');
  apart([many], 1, 'in two columns');
});

test('and it keeps to the sheet', () => {
  const sheet = [0, 0, 400, 300], wide = [person('ada', [370, 200], 120), person('bren', [30, 200], 120)], list = lay(wide, { list: true, sheet });
  assert.deepEqual(list.map((c) => [c.faces[0].id, c.faces[0].side]).sort(), [['ada', -1], ['bren', 1]]);
  for (const c of list) for (const b of boxes(c)) assert.ok(b[0] >= 0 && b[2] <= 400);
  assert.equal(lay(wide, { list: true }).find((c) => c.faces[0].id === 'ada').faces[0].side, 1, 'to the right, without one');
});

test('nobody on the map is no trouble', () => {
  assert.deepEqual(C.lay([], { k: 2, marks: [town('a', [1, 1], 50)] }).list, []);
});
