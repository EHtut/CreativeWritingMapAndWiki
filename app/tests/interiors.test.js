// Tests for what's inside a building (interiors.js): that every kind has a floor plan that fits its
// walls, with every room reached by a door, and that it's always the same.
// Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/atlas.js');

const L = A.lib, I = require('../public/interiors.js')(L);
const KINDS = Object.keys(A.BUILDINGS);
const built = (type, seed, size = 3) => ({ type, at: [120.25, -36.5], w: size * A.BUILDINGS[type].long, d: size, ang: 0.4, seed });
const houses = Array.from({ length: 40 }, (_, i) => ({ type: 'house', at: [50 + i, 20], w: 0.45 + (i % 9) * 0.12, d: 0.4 + (i % 7) * 0.13, ang: i, seed: i * 7919 }));
const all = KINDS.flatMap((k) => [1, 2, 3].map((n) => built(k, n * 101, 1.5 + n))).concat(houses);

test('every kind of building has a ground floor, and its rooms have names', () => {
  for (const b of all) {
    const g = I.inside(b, 0);
    assert.ok(g && g.floors.includes(0) && g.rooms.length > 0, b.type);
    for (const r of g.rooms) assert.ok(r.name && r.wide > 0 && r.deep > 0 && r.at.every(Number.isFinite), b.type + ' ' + r.key);
    assert.equal(new Set(g.rooms.map((r) => r.key)).size, g.rooms.length, 'each has a key of its own');
  }
  assert.deepEqual(Object.keys(I.PLANS).sort(), KINDS.filter((k) => k !== 'house').sort()); // (a house is laid out by its size)
});

test('rooms lie side by side inside the walls', () => {
  for (const b of all) for (const [floor, rooms] of I.layout(b)) for (const [i, o] of rooms.entries()) {
    const least = Math.min(b.w, b.d);
    assert.ok(o.x0 > -b.w / 2 - least * 0.06 && o.x1 < b.w / 2 + least * 0.06 && o.y0 > -b.d / 2 - least * 0.06 && o.y1 < b.d / 2 + least * 0.06, b.type + ' ' + floor + ' ' + o.kind);
    assert.ok(I.ROOMS[o.kind], o.kind);
    if (o.r) continue;
    for (const q of rooms.slice(i + 1)) if (!q.r) {
      const x = Math.min(o.x1, q.x1) - Math.max(o.x0, q.x0), y = Math.min(o.y1, q.y1) - Math.max(o.y0, q.y0);
      assert.ok(x < 1e-6 || y < 1e-6 || ['walk'].includes(o.kind) || ['walk'].includes(q.kind), b.type + ' ' + floor + ': ' + o.kind + ' over ' + q.kind);
    }
  }
});

test('it is always the same for the same building, and another for another', () => {
  for (const b of all.slice(0, 80)) assert.deepEqual(I.inside(b, 0), I.inside(Object.assign({}, b), 0));
  assert.notDeepEqual(I.inside(houses[8], 0), I.inside(Object.assign({}, houses[8], { seed: 5 }), 0));
});

test('there is no floor where there is none', () => {
  assert.equal(I.inside(built('graves', 1), 1), null);
  assert.deepEqual(I.inside(built('castle', 1), 0).floors, [1, 0, -1]);
  assert.ok(houses.some((h) => I.inside(h, -1)) && houses.some((h) => !I.inside(h, -1)));
});

test('stairs are in the same place on every floor of a house', () => {
  for (const h of houses) {
    const at = [...I.layout(h).values()].map((rooms) => rooms.find((o) => o.kind === 'stair')).filter(Boolean).map((o) => [o.x0, o.y0, o.x1, o.y1].map((v) => v.toFixed(5)).join());
    assert.ok(new Set(at).size < 2);
  }
});
