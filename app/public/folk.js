/*
  Writing Planning Tool: who lives in a town or a city, and what's happened to it.

  How many people there are is worked out from how big it's drawn and how crowded it is, or it's the
  number you gave; that's in ordinary times. What's happened to it (MODS: a war, a plague, a boom…)
  changes how many there are now, and how its street map looks (scars.js). Each of those can have years.
  Its races are shares of whoever's there: { page (its page in the wiki) or null, name, part (of a hundred) }.

  A shape keeps them as people: { count (null: from its size), races }, and mods: [{ id, much (1 to 3),
  from, until }], each null when nothing's been said. Plain functions, for the page, the server
  (window.Folk, require()) and the tests alike.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Folk = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const HECTARE = 0.1; // of a square of the map's units, on a street map (32 metres a unit)

  // What can have happened to a town. people: how many of its people there are left (or come), when
  // it's bad; does: what it does to the street map, in a few words.
  const MODS = {
    war: { name: 'War-torn', people: 0.6, does: 'Burnt and broken houses, and breaches in the wall' },
    siege: { name: 'Under siege', people: 0.88, does: 'An army’s camp and earthworks all round it' },
    occupied: { name: 'Occupied', people: 0.9, does: 'Another power’s banners, and barriers across the streets' },
    fire: { name: 'Great fire', people: 0.75, does: 'A whole quarter burnt black' },
    plague: { name: 'Plague', people: 0.55, does: 'Marked doors, shut-up houses, and graves outside' },
    famine: { name: 'Famine', people: 0.7, does: 'Bare gardens and withered trees' },
    flood: { name: 'Flooded', people: 0.82, does: 'Water over the low streets' },
    winter: { name: 'Snowbound', people: 0.9, does: 'Snow on the roofs and in the streets' },
    refugees: { name: 'Refugees', people: 1.3, does: 'Tents and shacks in the open places and outside' },
    boom: { name: 'Booming', people: 1.35, does: 'New houses, stalls, and suburbs outside' },
    festival: { name: 'Festival', people: 1.2, does: 'Bunting over the streets, and stalls' },
    rebuilding: { name: 'Rebuilding', people: 0.85, does: 'Scaffolding, and new roofs among the old' },
    abandoned: { name: 'Abandoned', people: 0.03, does: 'Fallen roofs, and green growing over the streets' },
    cursed: { name: 'Cursed', people: 0.8, does: 'Dark ground, dead trees and a strange light' }
  };
  const MUCH = { 1: 'A little', 2: 'Badly', 3: 'Utterly' }, WELL = { 1: 'A little', 2: 'Greatly', 3: 'Hugely' }; // (WELL for what isn't a woe)
  const GOOD = ['boom', 'festival', 'refugees', 'rebuilding', 'winter'];
  const isWoe = (id) => !GOOD.includes(id), muchWords = (id) => (isWoe(id) ? MUCH : WELL);

  const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  const between = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // How big a town is on the ground, in the map's units squared.
  function areaOf(sh) {
    const p = sh.pts || [];
    if (p.length < 3) return 28;
    if (sh.kind === 'city') return Math.abs(p.reduce((n, a, i) => { const b = p[(i + 1) % p.length]; return n + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
    let a = 0, x = 0, y = 0;
    for (let i = 0; i < p.length; i++) { const b = p[(i + 1) % p.length], c = p[i][0] * b[1] - b[0] * p[i][1]; a += c; x += (p[i][0] + b[0]) * c; y += (p[i][1] + b[1]) * c; }
    const c = Math.abs(a) > 1e-6 ? [x / (3 * a), y / (3 * a)] : p[0], r = between(p.reduce((n, q) => n + Math.hypot(q[0] - c[0], q[1] - c[1]), 0) / p.length, 3, 60);
    return Math.PI * r * r;
  }
  // To two figures, as anyone would say it: 13,600 is about 14,000.
  function roughly(n) {
    if (n < 10) return Math.round(n);
    const by = Math.pow(10, Math.max(1, Math.floor(Math.log10(n)) - 1));
    return Math.round(n / by) * by;
  }
  // How many a town that size has room for: the bigger it is the closer they live, and the more so the more crowded you've made it.
  function fromSize(sh) {
    const ha = areaOf(sh) * HECTARE, t = between(Math.log(Math.max(1, ha)) / Math.log(60), 0, 1), full = sh.amount == null ? 0.5 : sh.amount;
    return roughly(ha * (90 + 70 * t * t * (3 - 2 * t)) * (0.7 + 0.6 * full));
  }
  const inYear = (m, year) => year == null || ((m.from == null || year >= m.from) && (m.until == null || year <= m.until));
  const modsIn = (sh, year) => (Array.isArray(sh.mods) ? sh.mods : []).filter((m) => has(MODS, m.id) && inYear(m, year));
  // What's left of its people after something's happened to it, as a part of them (or how many more there are).
  const left = (m) => Math.max(m.id === 'abandoned' ? 0 : 0.05, 1 + (MODS[m.id].people - 1) * [0.5, 1, 1.5][(m.much || 2) - 1]);

  // How many live there: { usual (in ordinary times), now (this year), given (whether you said so), mods (what's happened to it this year) }.
  function peopleOf(sh, year) {
    const given = sh.people && sh.people.count != null, usual = given ? sh.people.count : fromSize(sh), mods = modsIn(sh, year);
    const now = usual * mods.reduce((n, m) => n * left(m), 1);
    return { usual, now: mods.length ? roughly(now) : usual, given: !!given, mods };
  }
  // Its races, the biggest share first: [{ page, name, part (of a hundred), count }], and others, for the
  // rest. Shares that come to more than a hundred are each taken as a share of what they come to (over).
  function racesOf(sh, now) {
    const list = ((sh.people && sh.people.races) || []).filter((r) => r.part > 0), all = list.reduce((n, r) => n + r.part, 0), over = all > 100.05, by = over ? 100 / all : 1;
    const races = list.map((r) => ({ page: r.page || null, name: r.name, part: Math.round(r.part * by * 10) / 10, count: roughly(now * r.part * by / 100) })).sort((p, q) => q.part - p.part);
    const rest = over ? 0 : Math.round((100 - all) * 10) / 10;
    return { races, others: list.length && rest > 0 ? { part: rest, count: roughly(now * rest / 100) } : null, over: over ? Math.round(all * 10) / 10 : null };
  }
  const say = (n) => Math.round(n).toLocaleString('en-US');
  // In a line, for Claude and for anyone who can't see the card: "about 14,000 people (60% Elves, 40% others), war-torn".
  function told(sh, year, titleOf) {
    const p = peopleOf(sh, year), r = racesOf(sh, p.now), name = (x) => (x.page && titleOf && titleOf(x.page)) || x.name;
    const who = r.races.map((x) => x.part + '% ' + name(x)).concat(r.others ? [r.others.part + '% others'] : []);
    return (p.given && !p.mods.length ? say(p.now) : 'about ' + say(p.now)) + ' people' + (who.length ? ' (' + who.join(', ') + ')' : '') + (p.mods.length ? '; ' + p.mods.map((m) => MODS[m.id].name.toLowerCase() + (m.much === 1 ? ' (a little)' : m.much === 3 ? ' (' + muchWords(m.id)[3].toLowerCase() + ')' : '')).join(', ') : '');
  }

  /* ---------- What's kept ---------- */

  const isWhole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi, isYear = (v) => v == null || isWhole(v, -99999, 99999);
  const isPeople = (v, isId) => !!v && typeof v === 'object' && (v.count == null || isWhole(v.count, 0, 1e9)) && (v.races == null || (Array.isArray(v.races) && v.races.length <= 40 &&
    v.races.every((r) => r && typeof r === 'object' && typeof r.name === 'string' && !!r.name.trim() && r.name.length <= 120 && (r.page == null || isId(r.page)) && typeof r.part === 'number' && r.part >= 0 && r.part <= 100)));
  const isMods = (v) => Array.isArray(v) && v.length <= 40 && v.every((m) => m && typeof m === 'object' && has(MODS, m.id) && (m.much == null || isWhole(m.much, 1, 3)) && isYear(m.from) && isYear(m.until));
  const keptPeople = (v) => (v.count == null && !(v.races || []).length ? null : { count: v.count == null ? null : v.count, races: (v.races || []).map((r) => ({ page: r.page || null, name: r.name.trim(), part: Math.round(r.part * 10) / 10 })) });
  const keptMods = (v) => (v.length ? v.map((m) => ({ id: m.id, much: m.much || 2, from: m.from == null ? null : m.from, until: m.until == null ? null : m.until })) : null);

  return { MODS, isWoe, muchWords, areaOf, fromSize, roughly, modsIn, peopleOf, racesOf, told, say, isPeople, isMods, keptPeople, keptMods };
});
