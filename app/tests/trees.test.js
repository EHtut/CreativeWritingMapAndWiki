// Tests for the kinds of trees on the map (trees.js), and what grows where (ground.js). Run with:
// npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/atlas.js');
const G = require('../public/ground.js');
const { inOrder } = require('../public/trees.js')(A.lib);

const L = A.lib;
const ring = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * Math.PI * 2) * r, cy + Math.sin(i / n * Math.PI * 2) * r]);
const shape = (o) => Object.assign({ world: 'home', closed: A.closedFor(o.kind) !== false, name: '', amount: 0.9, ver: 0, canon: false, level: 'world', town: null, page: null, from: null, until: null }, o);
// A forest on an island of its own, this far down the globe (310 is the equator, -260 the pole).
const grown = (y, more, world) => {
  const W = A.world([shape({ id: 'land01', kind: 'land', pts: ring(500, y, 90, 40) }), shape(Object.assign({ id: 'wood01', kind: 'forest', pts: ring(500, y, 62) }, more))], new Map(), world);
  return { W, wood: G.woods(W, world).get('wood01') };
};
const share = (wood, ...ids) => wood.filter(([id]) => ids.includes(id)).length / wood.length;

test('every kind of tree has a name, somewhere it’s found, and drawings that stand on their foot', () => {
  const ids = Object.keys(A.TREES);
  assert.ok(ids.length >= 12);
  assert.equal(new Set(ids.map((id) => A.TREES[id].name)).size, ids.length);
  for (const id of ids) {
    const t = A.TREES[id];
    assert.ok(t.words && t.draw.length && (t.grows || t.among !== undefined), id);
    assert.ok(t.among.split(' ').filter(Boolean).every((x) => A.TREES[x] && x !== id), id + ' grows among kinds there are');
    assert.equal(A.DRAWN[id].length, t.draw.length * 2, 'each drawing goes both ways round');
    for (const parts of A.DRAWN[id]) for (const [ink, glyph] of parts) {
      assert.ok(A.INKS.includes(ink) && glyph[0][0] === 'M', id);
      for (const c of glyph) assert.ok(c.length === { M: 3, L: 3, C: 7, Z: 1 }[c[0]] && c.slice(1).every((v, i) => v >= (i % 2 ? 0 : -1) && v <= (i % 2 ? 22.5 : 21)), id + ': ' + c);
    }
    assert.ok(t.wide > 2 && t.high > 12 && t.high < 23, id);
    assert.ok(Math.max(...A.DRAWN[id][0].flatMap(([, g]) => g.flatMap((c) => c.filter((v, i) => i && !(i % 2))))) >= 21.5, id + ' comes down to the ground');
  }
});

test('a forest’s name can say what it’s made of', () => {
  const said = { 'The Willow Woods': 'willow', 'Birchwood': 'birch', 'Forest of Dead Pines': 'bare', 'The Thornwood': 'bare', 'The Golden Oaks': 'autumn', 'Fungal Deep': 'mushroom', 'The Cherry Groves': 'blossom', 'Nzuri Jungle': 'jungle', 'The Farwoods': null, 'The Misty Forest': null, 'Palmerston': null, '': null };
  for (const [name, id] of Object.entries(said)) assert.equal(A.treeNamed(name), id, name);
});

test('a forest is mostly the kind you pick, or that its name says, wherever it is', () => {
  for (const y of [60, 300]) {
    for (const [id, among] of [['mushroom', ''], ['willow', A.TREES.willow.among], ['palm', A.TREES.palm.among]]) {
      const { wood } = grown(y, { trees: id });
      assert.ok(wood.length > 40 && share(wood, id) > 0.7 && share(wood, id, ...among.split(' ')) === 1, id + ' at ' + y + ': ' + share(wood, id));
    }
    assert.ok(share(grown(y, { name: 'The Birchwoods' }).wood, 'birch') > 0.7);
    assert.ok(share(grown(y, { name: 'The Birchwoods', trees: 'oak' }).wood, 'oak') > 0.7, 'what you pick goes before the name');
  }
  assert.equal(share(grown(300, { trees: 'mushroom' }).wood, 'mushroom'), 1);
});

test('left alone, firs grow in the cold, and palms and jungle in the heat', () => {
  const many = (y, world) => ['wood01', 'wood02', 'wood03', 'wood04', 'wood05', 'wood06'].flatMap((id) => { const W = A.world([shape({ id: 'land01', kind: 'land', pts: ring(500, y, 90, 40) }), shape({ id, kind: 'forest', pts: ring(500, y, 62) })], new Map(), world); return G.woods(W, world).get(id); });
  const north = many(-100), mild = many(20), middle = many(300);
  assert.ok(share(north, 'fir', 'snowfir', 'pine', 'birch') > 0.9, 'north');
  assert.equal(share(north, 'palm', 'jungle', 'acacia', 'cypress'), 0);
  assert.ok(share(middle, 'palm', 'jungle', 'acacia') > 0.75, 'middle');
  assert.equal(share(middle, 'fir', 'snowfir', 'pine'), 0);
  assert.ok(share(mild, 'oak', 'beech', 'birch') > 0.6 && share(mild, 'palm', 'jungle') === 0, 'oaks, beeches and birches between them');
  // Autumn, blossom, dead trees and mushrooms only grow where you say (or where it's burnt).
  assert.equal(share(north.concat(mild, middle), 'autumn', 'blossom', 'mushroom'), 0);
});

test('one forest is mainly a kind or two, and the same forest is always the same', () => {
  let top = 0, n = 0;
  for (const y of [-20, 60, 150, 300]) for (const id of ['a', 'b', 'c', 'd']) {
    const wood = grown(y, { id: 'wood01', ver: id.charCodeAt(0) }).wood, mix = A.mixOf(wood);
    assert.ok(Math.abs(mix.reduce((s, [, m]) => s + m, 0) - 1) < 1e-9 && mix.every(([, m], i) => !i || m <= mix[i - 1][1]));
    top += mix[0][1] + (mix[1] ? mix[1][1] : 0);
    n++;
  }
  assert.ok(top / n > 0.7, 'the two most common make up ' + (top / n).toFixed(2));
  assert.deepEqual(grown(150).wood, grown(150).wood);
  assert.notDeepEqual(grown(150).wood, grown(150, { ver: 1 }).wood);
  const { W } = grown(150);
  assert.equal(G.woods(W), G.woods(W), 'worked out once');
});

test('trees are drawn from the back to the front', () => {
  const { W, wood } = grown(300, { trees: 'mushroom', amount: 1 }), { trees } = A.glyphs(W, 1, null, null, G.woods(W));
  assert.ok(trees.length && trees.every((t) => A.INKS.includes(t.ink) && t.d.startsWith('M') && !/NaN|undefined/.test(t.d)));
  assert.equal(trees.filter((t) => t.ink === 'cap').map((t) => t.d).join('').split('M').length - 1, wood.reduce((n, [, i]) => n + A.DRAWN.mushroom[i].find(([ink]) => ink === 'cap')[1].filter((c) => c[0] === 'M').length, 0), 'every one of them');
  // One right in front of another comes after it, however they were given.
  const back = [100, 100, 1, 'fir', 0], front = [102, 104, 1, 'mushroom', 0], far = [300, 101, 1, 'fir', 0], order = (list) => inOrder(list).map((x) => x.ink);
  assert.deepEqual(order([front, back]), order([back, front]));
  assert.deepEqual(order([front, back, far]).slice(0, 1), ['needle'], 'the ones behind first');
  assert.ok(order([front, back]).indexOf('cap') > order([front, back]).indexOf('needle'));
  assert.deepEqual(order([back, far]), ['needle'], 'those that don’t touch are drawn together');
});
