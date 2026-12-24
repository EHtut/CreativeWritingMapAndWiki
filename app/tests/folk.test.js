// Tests for who lives in a town (folk.js): how many, from its size or as you said, its races, and what's happened to it.
// Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const F = require('../public/folk.js');

const round = (r, c = [40, 40]) => Array.from({ length: 24 }, (_, i) => [c[0] + Math.cos(i * Math.PI / 12) * r, c[1] + Math.sin(i * Math.PI / 12) * r]);
const town = (r, more) => Object.assign({ kind: 'town', pts: round(r), amount: 0.5 }, more), city = (r, more) => town(r, Object.assign({ kind: 'city' }, more));

test('a bigger town has more people, and a crowded one more again', () => {
  const sizes = [3, 5, 9, 14].map((r) => F.fromSize(town(r))).concat([17, 30, 51].map((r) => F.fromSize(city(r))));
  for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i] > sizes[i - 1], sizes.join(' '));
  assert.ok(sizes[0] > 150 && sizes[0] < 500 && sizes[4] > 10000 && sizes[4] < 18000 && sizes[6] > 100000 && sizes[6] < 160000, sizes.join(' '));
  assert.ok(F.fromSize(city(17, { amount: 1 })) > F.fromSize(city(17)) && F.fromSize(city(17, { amount: 0 })) < F.fromSize(city(17)));
});

test('your number stands, till something happens to the place', () => {
  const sh = city(17, { people: { count: 12345, races: [] } });
  assert.deepEqual(F.peopleOf(sh, null), { usual: 12345, now: 12345, given: true, mods: [] });
  const war = Object.assign({}, sh, { mods: [{ id: 'war', much: 2, from: 812, until: 815 }] });
  assert.equal(F.peopleOf(war, 811).now, 12345);
  assert.equal(F.peopleOf(war, 813).now, 7400);
  assert.equal(F.peopleOf(war, 816).now, 12345);
  assert.equal(F.peopleOf(war, null).now, 7400); // (with no year picked, all that's happened to it)
});

test('worse is worse, and nothing leaves fewer than nobody', () => {
  for (const id of Object.keys(F.MODS)) {
    const at = [1, 2, 3].map((much) => F.peopleOf(city(20, { mods: [{ id, much, from: null, until: null }] }), null).now), usual = F.fromSize(city(20));
    if (F.MODS[id].people < 1) assert.ok(usual > at[0] && at[0] > at[1] && at[1] >= at[2] && at[2] >= 0, id + ' ' + at); else assert.ok(usual < at[0] && at[0] < at[1] && at[1] < at[2], id + ' ' + at);
  }
  const all = Object.keys(F.MODS).map((id) => ({ id, much: 3, from: null, until: null }));
  assert.ok(F.peopleOf(city(20, { mods: all }), null).now >= 0);
});

test('races are shares of whoever is there', () => {
  const sh = city(17, { people: { count: 10000, races: [{ page: null, name: 'Tallfolk', part: 25 }, { page: 'p1', name: 'Reedfolk', part: 60 }] } });
  assert.deepEqual(F.racesOf(sh, 10000), { races: [{ page: 'p1', name: 'Reedfolk', part: 60, count: 6000 }, { page: null, name: 'Tallfolk', part: 25, count: 2500 }], others: { part: 15, count: 1500 }, over: null });
  const over = F.racesOf({ people: { races: [{ name: 'A', part: 90 }, { name: 'B', part: 60 }] } }, 1000);
  assert.deepEqual([over.over, over.others, over.races.map((r) => r.part)], [150, null, [60, 40]]);
  assert.deepEqual(F.racesOf(city(17), 1000), { races: [], others: null, over: null });
});

test('it can be told in a line', () => {
  const sh = city(17, { people: { count: 10000, races: [{ page: 'p1', name: 'Reedfolk', part: 60 }] }, mods: [{ id: 'plague', much: 3, from: null, until: null }] });
  assert.equal(F.told(sh, null, () => 'The Reedfolk'), 'about 3,300 people (60% The Reedfolk, 40% others); plague (utterly)');
  assert.equal(F.told(Object.assign({}, sh, { mods: null }), null), '10,000 people (60% Reedfolk, 40% others)');
});

test('only what makes sense is kept', () => {
  const isId = (v) => typeof v === 'string' && /^[a-z0-9]+$/.test(v);
  assert.ok(F.isPeople({ count: null, races: [{ name: 'A', part: 12.34 }] }, isId) && !F.isPeople({ count: -1 }, isId) && !F.isPeople({ races: [{ name: ' ', part: 1 }] }, isId) && !F.isPeople({ races: [{ name: 'A', part: 101 }] }, isId));
  assert.deepEqual(F.keptPeople({ races: [{ name: ' A ', part: 12.34 }] }), { count: null, races: [{ page: null, name: 'A', part: 12.3 }] });
  assert.equal(F.keptPeople({ count: null, races: [] }), null);
  assert.ok(F.isMods([{ id: 'war' }]) && !F.isMods([{ id: 'nonsense' }]) && !F.isMods([{ id: 'war', much: 4 }]) && !F.isMods([{ id: 'war', from: 1.5 }]));
  assert.deepEqual(F.keptMods([{ id: 'war', from: 0 }]), [{ id: 'war', much: 2, from: 0, until: null }]);
  assert.equal(F.keptMods([]), null);
});
