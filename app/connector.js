#!/usr/bin/env node
'use strict';
/*
  Writing Planning Tool: the Claude connector.

  Lets Claude, in the Claude desktop app, look things up in your story world and draw your
  world's map. It's an MCP server (the Model Context Protocol, the way the Claude app talks to
  its connectors): the Claude app starts it, and the two talk through its input and output, a
  line of JSON to a message. It needs nothing beyond Node.js itself.

  What Claude can do with it (TOOLS below):
  - Read: search, the wiki, the books and their chapters, Planning, and the map (with a picture
    of it, picture.js).
  - Draw on the map: grow a world, draw lands (made realistic, with coasts, islands, rivers and
    mountains), towns and cities, landmarks, regions and countries, rivers, waterways, roads, tunnels, shipping lanes and the rest,
    say what the ground is (desert, snow, farmland) and who lives in a town and what's happened to it, name what's there, link it to the wiki, put pins down, erase, and undo its
    own changes. Each change is one swap (/api/map/swap), so
    one undo takes it back. What it draws is marked as Claude's (by: 'claude') and starts as a
    draft. It can't change or erase anything you've made canon on the map.
  - It can't change the wiki, the books or Planning.

  It works through the app's own server (one running on the same library: one on another library
  is left alone), so a map open in the app shows each change as it happens, with what Claude did
  at the bottom of the map. If the app isn't running, the connector starts the server itself,
  which then runs as long as the Claude app does. When the app's files change, both go on with the
  new ones by themselves (fresh.js).

  To add it to the Claude app, see "Claude" in the README.
  Options (for the tests): --port 4747   --library <folder>
*/
const path = require('node:path');
const crypto = require('node:crypto');
const Atlas = require('./public/atlas.js');
const Space = require('./public/space.js');
const Terrain = require('./public/terrain.js');
const Wiki = require('./public/wiki.js');
const Folk = require('./public/folk.js');
const Picture = require('./picture.js');
const Server = require('./server.js');
const { MAP_VERSION } = require('./library.js');
const { watch } = require('./fresh.js');

const L = Atlas.lib;
const VERSION = require('../package.json').version;
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']; // newest first
const CHAPTER_PART = 15000; // how much of a chapter is read at a time, in characters
const KEEP_UNDO = 30;
const files = watch(); // the app's files, as this copy of them was loaded

// Anything written to the output that isn't a message would confuse the Claude app, so notes
// go to the error stream instead (which the Claude app keeps in its log).
console.log = console.info = console.warn = console.debug = console.error;

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const PORT = parseInt(opt('--port') || process.env.WPT_PORT || 4747, 10);
const LIBRARY = path.resolve(opt('--library') || process.env.WPT_LIBRARY || path.join(__dirname, '..', 'library'));

// A problem to tell Claude about (it comes back as the tool's answer, marked as an error).
class Problem extends Error {}
const check = (ok, message) => { if (!ok) throw new Problem(message); };

/* ---------- The app ---------- */

const PORTS = Array.from({ length: 20 }, (_, i) => PORT + i);
// at: the port of the app that's used. own: the server started here, if it was. app says of itself
// whether it's as new as its files (fresh), and if it can't be, why (trouble).
let at = null, own = null, said = {};
// What the app at a port says of itself, if there's one and it's running on this library.
async function there(port) {
  const j = await Server.running(port, 1500);
  return j && Server.samePath(j.library, LIBRARY) ? j : null;
}
async function stopOwn() {
  if (!own) return;
  const { server, close } = own, closed = close();
  own = null;
  server.closeAllConnections();
  await Promise.race([closed, new Promise((r) => setTimeout(r, 3000).unref())]);
}
// The address of the app's server: the one running on this library, or one started here. There's
// only to be one on a library, though the app and two of these can all be started at any time: so
// one started here gives way to any on a port before it.
async function app() {
  const use = (port, j) => { at = port; said = j; return 'http://127.0.0.1:' + port; };
  if (at && !(own && own.port === at)) { const j = await there(at); if (j) return use(at, j); }
  const found = (await Promise.all(PORTS.filter((p) => !own || p < own.port).map(async (p) => [p, await there(p)]))).find(([, j]) => j);
  if (found) {
    await stopOwn();
    return use(...found);
  }
  if (own) { const j = await there(own.port); if (j) return use(own.port, j); }
  await stopOwn();
  for (const p of PORTS) {
    try {
      own = await Server.start({ port: p, library: LIBRARY });
      console.error('Started the Writing Planning Tool at ' + own.url + ' (library: ' + own.library + ')');
      return use(p, { fresh: true });
    } catch (e) {
      if (e.code !== 'EADDRINUSE') throw e;
      const j = await there(p); // (another connector got there first)
      if (j) return use(p, j);
    }
  }
  throw new Problem('The Writing Planning Tool isn’t running, and it couldn’t be started (no free port from ' + PORT + ').');
}
// Asks the app's server. note says what a change does, in a few words, for the map on screen.
async function api(method, url, body, note) {
  const url0 = await app();
  // (one older than this connector could leave out what it doesn't know without saying so)
  check(method === 'GET' || said.fresh === true, said.trouble
    ? 'The Writing Planning Tool was updated, but its new files can’t be run (' + said.trouble + '), so nothing can be drawn on the map. Tell the writer.'
    : 'The Writing Planning Tool that’s running is an older copy, so nothing can be drawn on the map yet. Ask the writer to start it again with “Start Writing Planning Tool” (the new copy takes the old one’s place), then try again.');
  const headers = { 'X-WPT-By': 'claude', 'X-WPT-Map': String(MAP_VERSION) };
  if (method !== 'GET') { headers['X-WPT'] = '1'; if (note) headers['X-WPT-Note'] = encodeURIComponent(note); }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch(url0 + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    at = null;
    throw new Problem('The Writing Planning Tool stopped answering. Try again in a moment.');
  }
  let data = null;
  try { data = await r.json(); } catch { /* not JSON */ }
  if (!r.ok) throw new Problem((data && data.error) || 'The app couldn’t do that (error ' + r.status + ').');
  return data;
}

/* ---------- Words ---------- */

const plural = (n, one, many) => (n === 1 ? (one.startsWith('a ') || one.startsWith('an ') ? one : '1 ' + one) : n + ' ' + many);
const listing = (parts) => (parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0] || '');
const quote = (s) => '“' + s + '”';
const r1 = (v) => Math.round(v * 10) / 10;
const KIND_WORDS = {
  land: ['land', 'Lands'], lake: ['lake', 'Lakes'], forest: ['forest', 'Forests'], marsh: ['marsh', 'Marshes'], region: ['region', 'Regions'],
  country: ['country', 'Countries'], town: ['town', 'Towns'], city: ['city', 'Cities'], landmark: ['landmark', 'Landmarks'], terrain: ['patch of terrain', 'Patches of terrain'], mountains: ['mountain range', 'Mountain ranges'], river: ['river', 'Rivers'], waterway: ['waterway', 'Waterways'], shipping: ['shipping lane', 'Shipping lanes'], road: ['road', 'Roads'], tunnel: ['tunnel', 'Tunnels'],
  border: ['border', 'Borders'], pencil: ['pencil sketch', 'Pencil sketches']
};
const ORDER = ['land', 'country', 'city', 'town', 'landmark', 'region', 'terrain', 'mountains', 'river', 'waterway', 'lake', 'forest', 'marsh', 'road', 'tunnel', 'shipping', 'border', 'pencil'];
const kindWord = (kind) => (KIND_WORDS[kind] ? KIND_WORDS[kind][0] : (Atlas.KINDS[kind] || { name: 'shape' }).name.toLowerCase()); // (a street map's too)
const an = (word) => (/^[aeiou]/.test(word) ? 'an ' : 'a ') + word;

/* ---------- The map's places ---------- */

const pageMap = (data) => new Map(data.pages.map((p) => [p.id, p]));
const worldName = (w, pages) => { const pg = w.page && pages.get(w.page); return pg ? pg.title : w.name || (w.kind === 'moon' ? 'New moon' : 'New planet'); };
const FORMS = { globe: 'a globe', flat: 'a flat earth', islands: 'floating islands' };

// The world a tool means: by its name (or id), or the home world.
function pickWorld(data, name) {
  const pages = pageMap(data);
  if (name == null || String(name).trim() === '') return data.worlds.find((w) => w.id === 'home') || data.worlds[0];
  const n = Wiki.norm(name);
  const w = data.worlds.find((x) => x.id === name || Wiki.norm(worldName(x, pages)) === n);
  check(w, 'There’s no world called ' + quote(name) + ' on the map. The worlds are: ' + listing(data.worlds.map((x) => worldName(x, pages))) + '.');
  return w;
}

// A wiki page, by its title or one of its other names.
function pickPage(pages, title) {
  check(typeof title === 'string' && title.trim(), 'Give the wiki page’s title.');
  const n = Wiki.norm(title), bare = (s) => Wiki.norm(String(s).replace(/\s*\([^()]*\)\s*$/, ''));
  const p = pages.find((x) => Wiki.norm(x.title) === n) || pages.find((x) => (x.aliases || []).some((a) => Wiki.norm(a) === n)) ||
    pages.find((x) => bare(x.title) === n);
  if (p) return p;
  const near = pages.filter((x) => Wiki.norm(x.title).includes(n) || n.includes(Wiki.norm(x.title))).slice(0, 6).map((x) => quote(x.title));
  throw new Problem('There’s no wiki page called ' + quote(title) + '.' + (near.length ? ' Did you mean ' + listing(near) + '?' : ' list_wiki_pages lists them.'));
}

// Turning points between the grid Claude uses (picture.js) and the map's own units.
function grid(world) {
  const F = Picture.frameOf(world), globe = F.form === 'globe';
  const axes = globe ? ['longitude', 'latitude'] : ['x', 'y'];
  const fmt = (p) => { const q = F.fromMap(p); return '[' + r1(globe ? wrapLon(q[0]) : q[0]) + ', ' + r1(q[1]) + ']'; };
  // A line or loop of points from Claude, in the map's units (on a globe, each point the near
  // way round from the one before, and the whole mostly on the map).
  const toMap = (pts, what) => {
    check(Array.isArray(pts) && pts.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v))),
      what + ': give points as [' + axes.join(', ') + '] pairs of numbers.');
    if (globe) check(pts.every((p) => Math.abs(p[1]) <= 90 && Math.abs(p[0]) <= 540), what + ': a latitude goes from -90 to 90, and a longitude from -180 to 180.');
    else check(pts.every((p) => Math.abs(p[0]) <= 120 && Math.abs(p[1]) <= 120), what + ': on this map x and y go from -100 to 100.');
    const out = pts.map((p) => F.toMap(p));
    if (globe) {
      Space.unwrap(out);
      const mid = out.reduce((s, p) => s + p[0], 0) / out.length;
      const shift = mid > F.bounds.x1 ? -F.wrap : mid < F.bounds.x0 ? F.wrap : 0;
      if (shift) for (const p of out) p[0] += shift;
    }
    return out;
  };
  const step = L.dist(F.toMap([0, 0]), F.toMap([1, 0])); // (how many of the map's units one on the grid is)
  return { F, globe, axes, fmt, toMap, step };
}
const wrapLon = (v) => ((((v + 180) % 360) + 360) % 360) - 180;

// Where a kind of area with ground of its own is in the map as inked (atlas.js).
const INKED = { land: 'lands', region: 'regions', country: 'countries', forest: 'forests', marsh: 'marshes' };
// What the map says of a shape, in a line. ctx: { pages, g (its grid), keys (Picture's), shapes
// (all of the map's), W (the map as inked, if it has been), ground (its ground, likewise), woods
// (what its forests are made of, likewise) }.
function describe(sh, ctx) {
  const { pages, g, keys, shapes, W, ground } = ctx;
  const own = Atlas.ownName(sh) || (sh.page && pages.has(sh.page)) ? Atlas.nameOf(sh, pages) : '';
  const head = own ? quote(own) : keys && keys.has(sh.id) ? 'unnamed, #' + keys.get(sh.id) + ' on the picture' : 'unnamed';
  const bits = [];
  const tw = Atlas.isTown(sh) ? (W && W.towns.find((x) => x.id === sh.id)) || Atlas.townOf(sh) : null;
  if (tw) {
    bits.push((tw.ring ? 'its middle at ' : 'at ') + g.fmt(tw.c) + ', about ' + r1(tw.r * 2 / g.step) + ' across');
    if (sh.mark) bits.push(an(sh.mark === 'square' ? 'open square' : Atlas.BUILDINGS[sh.mark].name.toLowerCase()) + ' in the middle of it');
    const has = (kind) => shapes.filter((x) => x.town === sh.id && x.kind === kind && (Atlas.ownName(x) || (x.page && pages.has(x.page)))).map((x) => quote(Atlas.nameOf(x, pages)));
    for (const [kind, words] of [['district', 'districts'], ['building', 'buildings']]) if (has(kind).length) bits.push(words + ' on its street map: ' + listing(has(kind)));
    // (its people in ordinary times, and then what's happened to it, each with its years and how many that leaves)
    const calm = Object.assign({}, sh, { mods: null }), titleOf = (id) => (pages.get(id) || {}).title;
    bits.push(Folk.told(calm, null, titleOf) + (Folk.peopleOf(calm, null).given ? '' : ', going by its size'));
    if (sh.mods) bits.push('what’s happened to it: ' + sh.mods.map((m) => Folk.MODS[m.id].name.toLowerCase() + ' (' + Folk.muchWords(m.id)[m.much].toLowerCase() + (m.from == null && m.until == null ? '' : m.from === m.until ? ', in ' + m.from : m.from != null && m.until != null ? ', ' + m.from + ' to ' + m.until : m.from != null ? ', from ' + m.from : ', until ' + m.until) + ': about ' + Folk.say(Folk.peopleOf(Object.assign({}, sh, { mods: [{ id: m.id, much: m.much }] }), null).now) + ' people)').join(', '));
    if (sh.sewers != null) bits.push(sh.sewers ? 'has sewers' : 'has no sewers');
  } else if (sh.kind === 'landmark') {
    const it = Atlas.landmarkOf(sh);
    bits.push((it.mark === 'other' ? '' : 'drawn as ' + (/s$/.test(Atlas.MARKS[it.mark].name) ? '' : 'a ') + Atlas.MARKS[it.mark].name.toLowerCase() + ', ') + 'at ' + g.fmt(it.c));
  }
  else if (sh.closed && sh.pts.length > 2) {
    const bb = L.bbox(sh.pts), lo = g.F.fromMap([bb[0], bb[3]]), hi = g.F.fromMap([bb[2], bb[1]]);
    const x = (v) => r1(g.globe ? wrapLon(v) : v), across = g.globe && hi[0] - lo[0] >= 359 ? 'all the way round' : x(lo[0]) + ' to ' + x(hi[0]);
    bits.push('middle ' + g.fmt(L.centroid(sh.pts)) + ', ' + g.axes[0] + ' ' + across + ', ' + g.axes[1] + ' ' + r1(lo[1]) + ' to ' + r1(hi[1]));
  } else bits.push('from ' + g.fmt(sh.pts[0]) + ' to ' + g.fmt(sh.pts[sh.pts.length - 1]));
  if (Atlas.GROUNDED.includes(sh.kind)) {
    const said = Atlas.groundNamed(own), word = (id) => Atlas.GROUNDS[id].name.toLowerCase();
    const inked = ground && INKED[sh.kind] && W[INKED[sh.kind]].find((x) => x.sh.id === sh.id);
    const parts = inked ? ground.of(inked.rings || [inked.poly]).filter(([, m]) => m >= 0.08).slice(0, 4).map(([id, m]) => word(id) + ' ' + Math.round(m * 100) + '%').join(', ') : '';
    if (sh.terrain) bits.push('ground: ' + word(sh.terrain) + (parts ? ', which varies with the place: ' + parts : ''));
    else if (said) bits.push('ground: ' + word(said) + ' (from its name)' + (parts ? ', which varies with the place: ' + parts : ''));
    else if (parts && sh.kind !== 'forest' && sh.kind !== 'marsh') bits.push('ground (left to the climate): ' + parts);
  }
  if (sh.kind === 'forest') {
    const wood = W && ctx.woods && ctx.woods.get(sh.id), said = Atlas.treeNamed(sh.name), own = sh.trees || said, word = (id) => Atlas.TREES[id].name.toLowerCase();
    const mix = wood && wood.length ? Atlas.mixOf(wood).filter(([, m]) => m >= 0.1).slice(0, 4).map(([id, m]) => word(id) + ' ' + Math.round(m * 100) + '%').join(', ') : '';
    if (own) bits.push('trees: ' + word(own) + (sh.trees ? '' : ' (from its name)') + (mix.includes(',') ? ', with others among them: ' + mix : ''));
    else if (mix) bits.push('trees (left to the climate): ' + mix);
  }
  if (sh.kind === 'shipping') {
    const lane = W && W.lanes.find((x) => x.sh.id === sh.id), ports = lane ? lane.ports.map((id) => W.towns.find((x) => x.id === id)).filter(Boolean).map((tw) => Atlas.nameOf(tw.sh, pages) || 'a town') : [];
    if (ports.length) bits.push('sails ' + (ports.length > 1 ? 'between the harbours of ' : 'from the harbour of ') + listing(ports));
  }
  if (sh.kind === 'country') {
    const inked = W && W.countries.find((x) => x.sh.id === sh.id), tint = sh.tint || (inked && inked.tint);
    if (tint) bits.push('colour: ' + Atlas.TINTS[tint].toLowerCase() + (sh.tint ? '' : ' (automatic)'));
  }
  if (sh.canon) bits.push('CANON (only the writer can change it)');
  if (sh.page && pages.has(sh.page)) bits.push('linked to the wiki page ' + quote(pages.get(sh.page).title));
  if (sh.from != null || sh.until != null) bits.push(sh.from != null && sh.until != null ? 'on the map from ' + sh.from + ' to ' + sh.until : sh.from != null ? 'on the map from ' + sh.from : 'on the map until ' + sh.until);
  const yours = sh.by === 'claude';
  if (sh.gen === 'poles') bits.push('grown over the pole');
  else if (sh.gen && sh.gen !== 'world') { const with_ = shapes.find((x) => x.id === sh.gen); bits.push('grew with ' + (with_ ? (Atlas.ownName(with_) ? quote(with_.name) : 'land ' + with_.id) : 'a land')); }
  else if (sh.gen) bits.push(yours ? 'grown by the map when you grew the world' : 'grown by the map');
  else if (sh.sketch) bits.push(yours ? 'made realistic from your outline' : 'made realistic from the writer’s sketch');
  else bits.push(yours ? 'drawn by you' : 'drawn by the writer');
  return '- ' + head + ' (' + KIND_WORDS[sh.kind][0] + ' ' + sh.id + '): ' + bits.join('; ');
}

/* ---------- Changing the map ---------- */

// What the connector changed, newest last, to undo.
const undos = [];

async function swap(world, body, note) {
  const r = await api('POST', '/api/map/swap', Object.assign({}, body, { world: world.id }), note);
  const stamps = (list) => new Map(list.map((x) => [x.id, x.changed]));
  undos.push({ world: world.id, body: Terrain.unswap(world.id, r), note, made: { shapes: stamps(r.added), pins: stamps(r.put.pins), notes: stamps(r.put.notes) } });
  if (undos.length > KEEP_UNDO) undos.shift();
  return r;
}

const unit = (v, d, what) => {
  if (v == null) return d;
  check(typeof v === 'number' && v >= 0 && v <= 1, what + ' goes from 0 to 1.');
  return v;
};
const yearOf = (v, what) => {
  if (v == null) return null;
  check(Number.isInteger(v), what + ' is a whole number (it can be below zero).');
  return v;
};
const nameIn = (v) => {
  if (v == null) return '';
  check(typeof v === 'string' && v.length <= 120, 'A name is up to 120 characters.');
  return v.trim();
};
// Whether two areas overlap: a point of either inside the other.
function overlap(p, q) {
  const a = L.bbox(p), b = L.bbox(q);
  if (a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3]) return false;
  const inside = (pts, ring) => { const step = Math.max(1, Math.floor(pts.length / 80)); for (let i = 0; i < pts.length; i += step) if (L.inPoly(pts[i], ring)) return true; return false; };
  return inside(p, q) || inside(q, p);
}
const refuseCanon = (sh) => check(!sh.canon, quote(Atlas.nameOf(sh, null) || 'That shape') + ' (' + sh.id + ') is canon on the map: only the writer can change or erase it. Ask them to, or to make it a draft.');
// The kind of ground something is to have: one of the map's, or null to leave it to the map.
const GROUND_IDS = Object.keys(Atlas.GROUNDS);
const groundIn = (v, kind, what) => {
  if (v == null) { check(kind !== 'terrain', what + ': say what ground it is: ' + GROUND_IDS.join(', ') + '.'); return null; }
  check(Atlas.GROUNDED.includes(kind), what + ': only a land, a region, a country, a forest, a marsh or terrain has ground of its own.');
  check(GROUND_IDS.includes(v), what + ': the ground is one of ' + GROUND_IDS.join(', ') + '.');
  return v;
};
// A country's colour, what a landmark is, and what stands in the middle of a town or city: one of
// the map's, or null to leave it to the map.
const TREE_IDS = Object.keys(Atlas.TREES);
const treesIn = (v, kind, what) => {
  if (v == null) return null;
  check(kind === 'forest', what + ': trees go with a forest only.');
  check(TREE_IDS.includes(v), what + ': the trees are one of ' + TREE_IDS.join(', ') + '.');
  return v;
};
const TINT_IDS = Object.keys(Atlas.TINTS), MARK_IDS = Object.keys(Atlas.MARKS), HEART_IDS = Object.keys(Atlas.BUILDINGS).concat('square');
const tintIn = (v, kind, what) => {
  if (v == null) return null;
  check(kind === 'country', what + ': only a country has a colour.');
  check(TINT_IDS.includes(v), what + ': the colour is one of ' + TINT_IDS.join(', ') + '.');
  return v;
};
const markIn = (landmark, centre, kind, what) => {
  check(landmark == null || kind === 'landmark', what + ': landmark goes with a landmark only.');
  check(centre == null || kind === 'town' || kind === 'city', what + ': centre goes with a town or a city only.');
  check(landmark == null || MARK_IDS.includes(landmark), what + ': a landmark is one of ' + MARK_IDS.join(', ') + '.');
  check(centre == null || HEART_IDS.includes(centre), what + ': the centre is one of ' + HEART_IDS.join(', ') + '.');
  return landmark || centre || null;
};
// Who lives in a town or city and what's happened to it: what's given is put on f (a town that's to be, or as it's to be).
const MOD_IDS = Object.keys(Folk.MODS);
const townIn = (c, f, pages, what) => {
  for (const k of ['population', 'races', 'happened', 'sewers']) check(!(k in c) || c[k] == null || Atlas.isTown(f), what + ': ' + k + ' goes with a town or a city only.');
  if (!Atlas.isTown(f)) return;
  if ('population' in c || 'races' in c) {
    const was = f.people || { count: null, races: [] }, count = 'population' in c ? c.population : was.count;
    check(count == null || (Number.isInteger(count) && count >= 0 && count <= 1e9), what + ': the population is a whole number, or null for what its size makes it.');
    const races = !('races' in c) ? was.races : (c.races || []).map((r) => {
      check(r && typeof r.race === 'string' && r.race.trim() && r.race.length <= 120 && typeof r.percent === 'number' && r.percent > 0 && r.percent <= 100, what + ': each of its races has a name (race) and a percent, above 0 and up to 100.');
      const page = pages.find((p) => p.category === 'races' && [p.title].concat(p.aliases || []).some((t) => Wiki.norm(t) === Wiki.norm(r.race)));
      return { page: page ? page.id : null, name: page ? page.title : r.race.trim(), part: r.percent };
    });
    check(races.reduce((n, r) => n + r.part, 0) <= 100.05, what + ': its races come to more than 100 percent.');
    f.people = count == null && !races.length ? null : { count, races };
  }
  if ('happened' in c) {
    const mods = (c.happened || []).map((m) => {
      check(m && MOD_IDS.includes(m.what), what + ': what’s happened is one of ' + MOD_IDS.join(', ') + '.');
      check(m.how_much == null || [1, 2, 3].includes(m.how_much), what + ': how_much is 1, 2 or 3.');
      const from = yearOf(m.from_year, what + ': from_year'), until = yearOf(m.until_year, what + ': until_year');
      check(from == null || until == null || from <= until, what + ': the first year comes before the last.');
      return { id: m.what, much: m.how_much || 2, from, until };
    });
    check(mods.length <= 40, what + ': that’s more than can have happened to one town (40).');
    f.mods = mods.length ? mods : null;
  }
  if ('sewers' in c) { check(c.sewers == null || typeof c.sewers === 'boolean', what + ': sewers is true, false or null.'); f.sewers = c.sewers == null ? null : c.sewers; }
};
// How big a town or city is to be, as the map has it (r), from how far across it is on the grid.
const radiusIn = (v, g, what) => {
  if (v == null) return null;
  check(typeof v === 'number' && Number.isFinite(v) && v > 0, what + ': its size is how far across it is, a number above 0.');
  return v * g.step / 2;
};
// The world a tool means, as the map inks it.
const inkOf = (data, world) => Atlas.world(data.shapes.filter((x) => (x.world || 'home') === world.id && x.level !== 'city' && x.pts.length > 1), null, world);
// A town's street map, sent back unchanged when the town is swapped for itself.
const streetsOf = (data, town) => data.shapes.filter((x) => x.level === 'city' && x.town === town.id).map(Atlas.fieldsOf);

/* ---------- The tools ---------- */

const point = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 };
const pointsOf = (min, max, description) => ({ type: 'array', items: point, minItems: min, maxItems: max, description });
const worldArg = { type: 'string', description: 'Which world, by name (look_at_map lists them). Leave it out for the home world.' };
const groundArg = (more) => ({ type: 'string', enum: GROUND_IDS, description: more });
const sizeArg = 'How far across it is, in the units of the map’s grid (degrees on a globe): a town 1 to 4, a city 2 to 22. ';
const landmarkArg = 'What a landmark is, which gives it its picture. Leave it out and its name says (“Oswin’s Cave” is a cave, “The Fallen Tower” a tower).';
const centreArg = 'What stands in the middle of a town or city, on its street map (square for an open square). Leave it out for something that suits its size.';
const colourArg = 'A country’s colour. Leave it out for one its neighbours don’t have.';
const treesArg = 'What a forest is mostly made of. Leave it out for what its name says (“The Willow Woods”) or else what grows in the climate there: firs in the cold, oaks and beeches where it’s mild, palms and jungle in the heat.';
const populationArg = 'How many people live in a town or city in ordinary times. Leave it out and its size and how crowded it is say.';
const racesArg = (type) => ({ type, items: { type: 'object', properties: { race: { type: 'string', description: 'The race: the title of its page among the wiki’s Races, if it has one, or just its name.' }, percent: { type: 'number', exclusiveMinimum: 0, maximum: 100 } }, required: ['race', 'percent'] }, description: 'The races that live in a town or city, each with its share of the people. What’s left over is “others”. This replaces the whole list.' });
const happenedArg = (type) => ({ type, items: { type: 'object', properties: { what: { type: 'string', enum: MOD_IDS }, how_much: { type: 'integer', minimum: 1, maximum: 3, description: '1 a little, 2 badly (the default), 3 utterly.' }, from_year: { type: ['integer', 'null'] }, until_year: { type: ['integer', 'null'] } }, required: ['what'] }, description: 'What’s happened to a town or city: it changes how many people there are, and how its streets look on the map, in those years (or always, with no years). ' + MOD_IDS.map((id) => id + ': ' + Folk.MODS[id].does[0].toLowerCase() + Folk.MODS[id].does.slice(1)).join('; ') + '. This replaces the whole list.' });
const PLACES = 'Places are [longitude, latitude] in degrees on a globe (longitude -180 to 180, west to east; latitude 90 at the north pole to -90), or [x, y] on a flat earth or floating islands (0 in the middle, 100 at the map’s edges; x east, y north).';

const TOOLS = [
  {
    name: 'search_story', title: 'Search the story',
    description: 'Searches the whole story world: the wiki (what’s canon), every chapter of every book, and Planning. Check a fact here before you write it. Every word has to be there; put words in quotes for an exact word or phrase. Filters can go in the query: type:person (or place, magic, faction, item, event, culture, lore, idea, scene, thread, chapter), in:wiki (or chapters, planning), status:canon (or draft, planned, written, proofread), before:409 or after:409 (timeline years), book:2 (a book by number or a word of its title).',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'What to look for.' } }, required: ['query'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: searchStory
  },
  {
    name: 'list_wiki_pages', title: 'List the wiki',
    description: 'Lists the wiki’s pages by category (people, races, places, magic, factions, items, events, cultures, lore), each with its other names and whether it’s canon or a draft.',
    inputSchema: { type: 'object', properties: { category: { type: 'string', enum: Wiki.CATEGORY_IDS, description: 'Only this category.' } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: listWiki
  },
  {
    name: 'read_wiki_page', title: 'Read a wiki page',
    description: 'Reads one wiki page in full: its facts, text, sections, relationships, timeline, retcon notes (facts that changed, and why) and where it is on the map. A canon page is settled; a draft and anything pencilled in isn’t.',
    inputSchema: { type: 'object', properties: { title: { type: 'string', description: 'The page’s title, or one of its other names.' } }, required: ['title'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: readWiki
  },
  {
    name: 'list_books', title: 'List the books',
    description: 'Lists the books of the series in order, each with its chapters (number, title, status and length).',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: listBooks
  },
  {
    name: 'read_chapter', title: 'Read a chapter',
    description: 'Reads a chapter, ' + CHAPTER_PART.toLocaleString('en') + ' characters at a time (a long one comes in parts: ask for the next part).',
    inputSchema: {
      type: 'object',
      properties: {
        book: { type: 'string', description: 'The book: its number (such as 2) or its title.' },
        chapter: { type: 'string', description: 'The chapter: its number (such as 14), its label (Prologue, Chapter 14) or its title.' },
        part: { type: 'integer', minimum: 1, description: 'Which part of a long chapter (1 is the start).' }
      },
      required: ['book', 'chapter']
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: readChapter
  },
  {
    name: 'read_planning', title: 'Read Planning',
    description: 'Reads Planning: the ideas (in pencil, decided as canon, or dropped), the scene cards planned for each book, and the plot threads.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: readPlanning
  },
  {
    name: 'look_at_map', title: 'Look at the map',
    description: 'Shows a world’s map: a picture of it with a grid to read places off, and everything on it, with each thing’s id, name and place. Look before you draw, and again after, to check. ' + PLACES + ' Also lists the other worlds (planets and moons), each with a map of its own.',
    inputSchema: {
      type: 'object',
      properties: {
        world: worldArg,
        picture: { type: 'boolean', description: 'Include the picture (on unless false).' },
        everything: { type: 'boolean', description: 'List every shape. Otherwise the unnamed rivers, forests and the like that the map grew are only counted.' }
      }
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: lookAtMap
  },
  {
    name: 'grow_world', title: 'Grow a world',
    description: 'Grows land over a whole world by itself, the way real land forms: continents on the plates of its crust, mountains where they meet, coasts with bays, headlands and islands, rivers down to the sea, lakes, forests and marshes. Normally it grows in place of what the map grew before and keeps what the writer drew, named or linked to the wiki. With start_over it first erases every shape on the world that isn’t canon (pins and notes stay). The same seed grows the same world again.',
    inputSchema: {
      type: 'object',
      properties: {
        world: worldArg,
        land: { type: 'number', minimum: 0, maximum: 1, description: 'How much of the world is land, 0 (a little) to 1 (most of it). Default 0.4.' },
        parts: { type: 'number', minimum: 0, maximum: 1, description: '0 for one great continent, 1 for many islands. Default 0.4.' },
        details: { type: 'boolean', description: 'Rivers, lakes, mountains, forests and marshes too (on unless false).' },
        start_over: { type: 'boolean', description: 'Erase every shape on the world that isn’t canon first.' },
        poles: { type: 'string', enum: ['both', 'north', 'south'], description: 'Grow only the land at a globe’s poles, and leave the rest of the map as it is: a cap over the north pole, the south, or both, right round the world, with a coast and islands of its own.' },
        poles_reach: { type: 'number', minimum: 4, maximum: 50, description: 'With poles: how many degrees from the pole its coast is. Default 14.' },
        seed: { type: 'integer', minimum: 0, description: 'A number to grow from: the same seed grows the same world. Leave it out for a new one.' }
      }
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    run: growWorld
  },
  {
    name: 'draw_lands', title: 'Draw lands',
    description: 'Draws continents and islands from rough outlines (8 to 40 points round each, in order), and makes each realistic: a real coast round the outline with bays, headlands and islands off the shore, and mountains, rivers, lakes, forests and marshes on it. Give an existing land’s id instead of an outline to grow it again another way (or, with realistic false, put it back to its outline). On a globe, land drawn along the top or bottom edge closes over the pole, and lands that meet at the map’s two sides join up round the back. ' + PLACES,
    inputSchema: {
      type: 'object',
      properties: {
        world: worldArg,
        lands: {
          type: 'array', minItems: 1, maxItems: 20,
          items: {
            type: 'object',
            properties: {
              outline: pointsOf(3, 200, 'Points round the land, in order.'),
              id: { type: 'string', description: 'An existing land, to grow again (instead of an outline).' },
              name: { type: 'string', description: 'Its name, lettered on the map.' },
              wiki_page: { type: 'string', description: 'A wiki page to link it to (its title then names it).' },
              ragged: { type: 'number', minimum: 0, maximum: 1, description: 'How far the coast wanders from the outline: 0 tame, 1 wild. Default 0.5.' },
              ground: groundArg('What its ground mostly is. Leave it out for the climate to give it: cold near the poles, dry inland, greener by rivers and the sea.'),
              realistic: { type: 'boolean', description: 'Grow a real coast and what’s on the land (on unless false: false keeps the outline as drawn).' }
            }
          }
        }
      },
      required: ['lands']
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: drawLands
  },
  {
    name: 'draw_on_map', title: 'Draw on the map',
    description: 'Draws towns, cities, landmarks, mountain ranges, rivers, waterways, roads, tunnels, shipping lanes, borders, lakes, forests, marshes, regions, countries and terrain on a world’s map, all in one go. The map inks each by hand from your points. Lines (mountains, river, waterway, road, tunnel, shipping, border) run through their points: a river from its source to the sea, a lake or another river; mountains along the ridge. They wander between the points by themselves, as real ones do, so give the few that matter (5 to 12 for a long river) and not every bend. Areas (forest, marsh, lake, region, country, terrain, city) go round theirs. The map tidies where they end: a river stops at the shore, a road runs into the middle of the town it ends at and on to a road it ends beside, forests, marshes, regions, countries and terrain keep to the land, regions that overlap share a border, and so do countries, and both go on to a coast or a drawn border they end just short of. A region is a stretch of land, like a valley or a great wood; a country is who rules the land, its colour and border lying over whatever is there, so two countries can share one forest or region. A town takes one point (its middle) or an outline; so does a city, which fills its outline with streets, and two cities side by side share a wall. A waterway is a canal people dug: straight reaches with locks, joining on to the rivers and seas at its ends. A tunnel goes under hills or water, and on to the roads its ends are by. A shipping lane needs only a few points over the sea: it finds its own way round the land and up rivers, and goes into the harbour of a town it starts or ends beside. A landmark (a cave, a ruin, a lone tower) takes one point. (To make one of these into another, use change_on_map.) Terrain is a patch of ground: desert, snow, farmland and so on. Where there’s none, a place’s name says what its ground is (“The Salt Desert”), or else the climate does: snow and tundra near a globe’s poles, hot round its middle. A ground you choose is most of the place, not all of it: some of it varies with the rivers, hills, coast and climate. For land, use draw_lands. ' + PLACES,
    inputSchema: {
      type: 'object',
      properties: {
        world: worldArg,
        shapes: {
          type: 'array', minItems: 1, maxItems: 100,
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['town', 'city', 'landmark', 'mountains', 'river', 'waterway', 'road', 'tunnel', 'shipping', 'border', 'lake', 'forest', 'marsh', 'region', 'country', 'terrain'] },
              points: pointsOf(1, 500, 'The line or outline (a town, city or landmark: one point, its middle, will do).'),
              name: { type: 'string' },
              wiki_page: { type: 'string', description: 'A wiki page to link it to (its title then names it).' },
              amount: { type: 'number', minimum: 0, maximum: 1, description: 'How tall the mountains, winding the river or road, dense the forest or marsh, ragged the lake’s shore, crowded the town or city, or big the landmark’s picture. Default 0.5.' },
              size: { type: 'number', description: sizeArg + 'Only with one point: an outline is its own size.' },
              ground: groundArg('What the ground mostly is: for terrain always; for a region, country, forest or marsh if you want to say.'),
              landmark: { type: 'string', enum: MARK_IDS, description: landmarkArg },
              centre: { type: 'string', enum: HEART_IDS, description: centreArg },
              colour: { type: 'string', enum: TINT_IDS, description: colourArg },
              trees: { type: 'string', enum: TREE_IDS, description: treesArg },
              population: { type: 'integer', minimum: 0, description: populationArg },
              races: racesArg('array'),
              happened: happenedArg('array'),
              from_year: { type: 'integer', description: 'The first year it’s on the map.' },
              until_year: { type: 'integer', description: 'The last year it’s on the map (a town after it is in ruins).' }
            },
            required: ['kind', 'points']
          }
        }
      },
      required: ['shapes']
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: drawOnMap
  },
  {
    name: 'change_on_map', title: 'Change what’s on the map',
    description: 'Names, links to the wiki, sets the years of, or moves things already on the map, all in one go, by their ids (look_at_map lists them). A shape: name, wiki_page, from_year, until_year, amount. A town or city: kind and size too (a town made a city keeps its name, wiki page, street map and place), what stands in its middle (centre), how many people live there (population), of which races (races), what’s happened to it (happened: a war, a plague, a festival…) and whether it has sewers. A landmark: what it is (landmark). A town, a city and a landmark can be made into one another (kind), and so can a region and a country. A country: colour. A forest: trees. Terrain, a land, a region, a country, a forest or a marsh: ground. A pin: at, year. A note: at, text. Anything canon on the map is the writer’s and can’t be changed.',
    inputSchema: {
      type: 'object',
      properties: {
        world: worldArg,
        changes: {
          type: 'array', minItems: 1, maxItems: 200,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              wiki_page: { type: ['string', 'null'], description: 'A wiki page’s title to link to, or null to unlink.' },
              from_year: { type: ['integer', 'null'] },
              until_year: { type: ['integer', 'null'] },
              amount: { type: 'number', minimum: 0, maximum: 1 },
              kind: { type: 'string', enum: ['town', 'city', 'landmark', 'region', 'country'], description: 'To make a town, a city or a landmark into another of the three, or a region a country, or a country a region.' },
              size: { type: 'number', description: sizeArg },
              landmark: { type: ['string', 'null'], enum: MARK_IDS.concat(null), description: landmarkArg },
              centre: { type: ['string', 'null'], enum: HEART_IDS.concat(null), description: centreArg },
              colour: { type: ['string', 'null'], enum: TINT_IDS.concat(null), description: colourArg },
              trees: { type: ['string', 'null'], enum: TREE_IDS.concat(null), description: treesArg },
              population: { type: ['integer', 'null'], minimum: 0, description: populationArg },
              races: racesArg(['array', 'null']),
              happened: happenedArg(['array', 'null']),
              sewers: { type: ['boolean', 'null'], description: 'Whether a town or city has sewers under it, or null to leave it to the map (cities do).' },
              ground: { type: ['string', 'null'], enum: GROUND_IDS.concat(null), description: 'What the ground is, or null to leave it to the place’s name or the climate.' },
              at: point,
              year: { type: ['integer', 'null'] },
              text: { type: 'string' }
            },
            required: ['id']
          }
        }
      },
      required: ['changes']
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: changeOnMap
  },
  {
    name: 'erase_from_map', title: 'Erase from the map',
    description: 'Erases shapes, pins and notes from a world’s map by their ids (look_at_map lists them). A town takes its street map with it. Anything canon on the map can’t be erased. undo_map_change puts them back.',
    inputSchema: { type: 'object', properties: { world: worldArg, ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 5000 } }, required: ['ids'] },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    run: eraseFromMap
  },
  {
    name: 'place_pins', title: 'Put wiki pages on the map',
    description: 'Puts wiki pages on the map as pins: people, places, events. A person’s pins are their journey: each pin has a year, and they’re at their latest pin for the year shown (by road where roads join the places, by water, or straight across). A pin with no year is where they start. ' + PLACES,
    inputSchema: {
      type: 'object',
      properties: {
        world: worldArg,
        pins: {
          type: 'array', minItems: 1, maxItems: 200,
          items: {
            type: 'object',
            properties: {
              wiki_page: { type: 'string', description: 'The page’s title.' },
              at: point,
              year: { type: 'integer', description: 'The year they’re there from.' },
              route: { type: 'string', enum: ['road', 'water', 'straight'], description: 'How they travel there from their pin before: by road (the default), by water (over the sea and up the rivers, along the shipping lanes where there are any) or straight across.' }
            },
            required: ['wiki_page', 'at']
          }
        }
      },
      required: ['pins']
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: placePins
  },
  {
    name: 'undo_map_change', title: 'Undo a map change',
    description: 'Takes back the last change you made to the map with these tools (and again for the one before, up to ' + KEEP_UNDO + '). Changes from before the Claude app last started can’t be undone here.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: undoMapChange
  }
];

const INSTRUCTIONS = [
  'This is the writer’s story world, kept in their Writing Planning Tool: their book series (every book and chapter), the wiki of what’s canon, their Planning, and the map of their world.',
  'Before you write anything that touches the story’s facts (names, places, dates, who knows what, how the magic works), look it up here with search_story and read_wiki_page, and keep to it. A canon page is settled; a draft page, an idea in pencil, or a note pencilled in on a page isn’t yet. If what you’d write contradicts canon, say so rather than change it.',
  'You can’t change the wiki, the books or Planning. If something new should be added, tell the writer.',
  'You can draw the map: look_at_map first (and after each change, to check the picture), then grow_world, draw_lands (realistic continents from rough outlines), draw_on_map, place_pins, change_on_map and erase_from_map; undo_map_change takes your last change back. A town’s people, its races and what’s happened to it (a war, a plague, a festival) are on the map too: look_at_map tells them, and change_on_map sets them. What you draw is a draft until the writer makes it canon, and anything canon on the map is theirs alone.'
].join('\n\n');

/* ---------- Reading ---------- */

async function searchStory(a) {
  check(typeof a.query === 'string' && a.query.trim(), 'Say what to search for.');
  const r = await api('GET', '/api/search?q=' + encodeURIComponent(a.query));
  const out = [];
  const ex = (e) => (e ? (typeof e === 'string' ? e : e.text) : '');
  const bk = (b) => (b ? (b.number != null ? 'Book ' + b.number + ': ' : '') + b.title : '');
  for (const n of r.notes || []) out.push('(' + n + ')');
  if (r.wiki && r.wiki.length) {
    out.push('Wiki:');
    for (const h of r.wiki) {
      const page = h.page || {}, kind = h.kind === 'event' ? 'timeline event' + (h.year != null ? ' in ' + h.year : '') + (h.book ? ' (' + bk(h.book) + ')' : '') : h.kind === 'retcon' ? 'retcon: ' + h.fact + ' was ' + quote(h.was) + ', now ' + quote(h.now) : (page.category || 'page');
      out.push('- ' + quote(page.title || h.title) + (page.status === 'draft' ? ' (draft)' : '') + ', ' + kind + (ex(h.excerpt) ? ': ' + ex(h.excerpt) : ''));
    }
  }
  if (r.chapters && r.chapters.length) {
    out.push('Chapters:');
    for (const h of r.chapters) {
      out.push('- ' + bk(h.book) + ', ' + h.title + ' (' + h.status + (h.passages ? ', ' + plural(h.passages, 'passage', 'passages') : '') + ')');
      for (const e of h.excerpts || []) out.push('    ' + ex(e));
    }
  }
  if (r.planning && r.planning.length) {
    out.push('Planning:');
    for (const h of r.planning) out.push('- ' + h.kind + (h.state ? ' (' + (h.state === 'open' ? 'in pencil' : h.state) + ')' : '') + ': ' + h.title + (ex(h.excerpt) ? ' — ' + ex(h.excerpt) : ''));
  }
  return out.length ? out.join('\n') : 'Nothing found for ' + quote(a.query) + '.';
}

async function listWiki(a) {
  const r = await api('GET', '/api/wiki');
  const out = [];
  for (const c of Wiki.CATEGORIES) {
    if (a.category && a.category !== c.id) continue;
    const pages = r.pages.filter((p) => p.category === c.id);
    if (!pages.length) continue;
    out.push(c.name + ' (' + pages.length + '):');
    for (const p of pages) out.push('- ' + p.title + (p.status === 'draft' ? ' (draft)' : '') + (p.aliases.length ? ', also ' + p.aliases.join(', ') : ''));
  }
  return out.length ? out.join('\n') : a.category ? 'The wiki has no pages in ' + a.category + '.' : 'The wiki has no pages yet.';
}

async function readWiki(a) {
  const w = await api('GET', '/api/wiki');
  const p = pickPage(w.pages, a.title);
  const full = await api('GET', '/api/wiki/' + p.id);
  const page = full.page, books = new Map(w.books.map((b) => [b.id, b]));
  const cat = Wiki.category(page.category);
  const out = ['# ' + page.title, cat.one[0].toUpperCase() + cat.one.slice(1) + ', ' + (page.status === 'draft' ? 'a DRAFT (not settled yet)' : 'canon') + '.'];
  if (page.aliases.length) out.push('Also called: ' + page.aliases.join(', ') + '.');
  const facts = page.facts.filter((f) => f.value);
  if (facts.length) out.push('', '## Facts', ...facts.map((f) => '- ' + f.label + ': ' + f.value));
  if (page.body) out.push('', '## Text', page.body);
  for (const sec of Wiki.SECTIONS) if (page[sec.id]) out.push('', '## ' + sec.name, page[sec.id]);
  if (page.relations.length) out.push('', '## Relationships', ...page.relations.map((r) => '- ' + r.to + (r.what ? ': ' + r.what : '')));
  if (page.timeline.length) {
    out.push('', '## Timeline');
    for (const t of page.timeline) {
      const b = t.book && books.get(t.book);
      out.push('- ' + (t.year != null ? t.year : 'Undated') + (t.when ? ' (' + t.when + ')' : '') + ': ' + t.what + (b ? ' [' + (b.number != null ? 'Book ' + b.number + ', ' : '') + b.title + ']' : ''));
    }
  }
  if (page.errata.length) out.push('', '## Retcons (facts that changed: the new value is canon)', ...page.errata.map((e) => '- ' + e.fact + ': was ' + quote(e.was) + ', now ' + quote(e.now) + (e.why ? '. Why: ' + e.why : '')));
  if (page.pencil) out.push('', '## Pencilled in (NOT canon yet)', page.pencil);
  if (full.map) {
    const bits = [];
    if (full.map.shapes.length) bits.push(plural(full.map.shapes.length, 'a shape', 'shapes') + ' linked to it (' + listing(full.map.shapes.map((s) => kindWord(s.kind) + ' ' + s.id)) + ')');
    if (full.map.pins.length) bits.push(plural(full.map.pins.length, 'a pin', 'pins') + ': ' + listing(full.map.pins.map((q) => (q.year != null ? q.year : 'at the start') + (q.place ? ', ' + q.place : ''))));
    if (bits.length) out.push('', '## On the map', bits.join('; ') + '.');
    // (where a race lives, and who's one of them)
    const { lives = [], kin = [] } = full.map.race || {};
    if (lives.length) out.push('', '## Where they live (in ordinary times)', ...lives.map((x) => '- ' + (x.name || 'an unnamed town') + ': ' + r1(x.part) + '% of its people, about ' + Folk.say(x.count)));
    if (kin.length) out.push('', '## Characters of this race', listing(kin.map((x) => x.title)) + '.');
  }
  return out.join('\n');
}

async function listBooks() {
  const lib = await api('GET', '/api/library');
  if (!lib.books.length) return 'There are no books in the library yet.';
  const out = [];
  if (lib.series) out.push('The series: ' + lib.series, '');
  for (const b of lib.books) {
    const full = await api('GET', '/api/books/' + b.id);
    out.push((b.number != null ? 'Book ' + b.number + ': ' : '') + b.title + ' (' + plural(full.chapters.length, 'chapter', 'chapters') + ', ' + full.words.toLocaleString('en') + ' words)');
    for (const c of full.chapters) out.push('- ' + c.label + (c.title ? ': ' + c.title : '') + ' (' + c.status + ', ' + c.words.toLocaleString('en') + ' words)');
    out.push('');
  }
  return out.join('\n').trim();
}

async function readChapter(a) {
  const lib = await api('GET', '/api/library');
  const want = String(a.book == null ? '' : a.book).trim(), wn = Wiki.norm(want);
  const book = lib.books.find((b) => String(b.number) === want || Wiki.norm(b.title) === wn) || lib.books.find((b) => Wiki.norm(b.title).includes(wn));
  check(want && book, 'There’s no book ' + quote(want) + '. The books are: ' + listing(lib.books.map((b) => (b.number != null ? b.number + ': ' : '') + b.title)) + '.');
  const full = await api('GET', '/api/books/' + book.id);
  const c = String(a.chapter == null ? '' : a.chapter).trim(), cn = Wiki.norm(c);
  const ch = full.chapters.find((x) => Wiki.norm(x.label) === cn || (x.number != null && String(x.number) === c) || Wiki.norm(x.title) === cn) ||
    full.chapters.find((x) => x.title && Wiki.norm(x.title).includes(cn));
  check(c && ch, 'There’s no chapter ' + quote(c) + ' in ' + book.title + '. list_books lists them.');
  const r = await api('GET', '/api/books/' + book.id + '/chapters/' + ch.id);
  const text = r.text || '';
  // In parts, each ending at a paragraph where it can.
  const parts = [];
  for (let at = 0; at < text.length;) {
    let end = Math.min(text.length, at + CHAPTER_PART);
    if (end < text.length) { const br = text.lastIndexOf('\n', end); if (br > at + CHAPTER_PART / 2) end = br + 1; }
    parts.push(text.slice(at, end));
    at = end;
  }
  const n = Math.max(1, parts.length), k = a.part == null ? 1 : a.part;
  check(Number.isInteger(k) && k >= 1 && k <= n, 'This chapter has ' + plural(n, 'part', 'parts') + '.');
  const head = (book.number != null ? 'Book ' + book.number + ': ' : '') + book.title + ', ' + ch.label + (ch.title ? ': ' + ch.title : '') + ' (' + ch.status + ')' +
    (n > 1 ? ', part ' + k + ' of ' + n : '');
  return head + '\n\n' + (parts[k - 1] || '(This chapter is empty.)') + (k < n ? '\n\n(More in part ' + (k + 1) + '.)' : '');
}

async function readPlanning() {
  const p = await api('GET', '/api/planning');
  const books = new Map(p.books.map((b) => [b.id, b]));
  const bk = (id) => { const b = id && books.get(id); return b ? (b.number != null ? 'Book ' + b.number : b.title) : 'the series'; };
  const out = [];
  const states = { open: 'In pencil (not decided)', canon: 'Decided (canon)', dropped: 'Dropped' };
  for (const s of ['open', 'canon', 'dropped']) {
    const ideas = p.ideas.filter((i) => i.state === s);
    if (!ideas.length) continue;
    out.push('Ideas, ' + states[s] + ':');
    for (const i of ideas) out.push('- ' + i.text + (i.note ? ' — ' + i.note : '') + ' (' + bk(i.book) + ')');
  }
  const threads = new Map(p.threads.map((t) => [t.id, t]));
  if (p.scenes.length) {
    out.push('Scene cards:');
    for (const s of p.scenes) {
      out.push('- ' + s.title + ' (' + bk(s.book) + (s.chapter != null ? ', chapter ' + s.chapter : '') + (s.done ? ', written' : '') + ')' +
        (s.when ? '; when: ' + s.when : '') + (s.pov ? '; seen by ' + s.pov : '') + (s.summary ? '. ' + s.summary : '') +
        (s.blocked ? ' Waits on: ' + s.blocked : '') + (s.threads.length ? ' Threads: ' + s.threads.map((id) => (threads.get(id) || {}).name).filter(Boolean).join(', ') + '.' : ''));
    }
  }
  if (p.threads.length) {
    out.push('Plot threads:');
    for (const t of p.threads) out.push('- ' + t.name + (t.resolved ? ' (resolved)' : '') + (t.note ? ': ' + t.note : '') + ' (on the page in ' + plural(t.marks.length, 'chapter', 'chapters') + ')');
  }
  return out.length ? out.join('\n') : 'Planning is empty.';
}

/* ---------- The map ---------- */

async function lookAtMap(a) {
  const data = await api('GET', '/api/map');
  const world = pickWorld(data, a.world), pages = pageMap(data), g = grid(world);
  const on = (x) => (x.world || 'home') === world.id;
  const shapes = data.shapes.filter((x) => on(x) && x.level !== 'city');
  // (drawn even when it isn't shown: lands are numbered as they are on it)
  const pic = Picture.picture({ world, shapes: data.shapes, pins: data.pins, notes: data.notes, pages });
  const keys = pic.keys, png = a.picture === false ? null : pic.png;
  const ctx = { pages, g, keys, shapes: data.shapes, W: pic.W, ground: pic.ground, woods: pic.woods };
  const others = data.worlds.filter((w) => w.id !== world.id).map((w) => worldName(w, pages) + ' (' + (w.kind === 'moon' ? 'a moon of ' + worldName(data.worlds.find((x) => x.id === w.parent) || w, pages) + ', ' : '') + FORMS[w.form] + ')');
  const out = [
    worldName(world, pages) + (world.id === 'home' ? ' (the home world)' : world.kind === 'moon' ? ' (a moon)' : '') + ': ' + FORMS[world.form] + '.',
    g.globe
      ? 'Places are [longitude, latitude] in degrees. Longitude runs from -180 at the map’s west edge to 180 at its east edge (the same line, round the back of the globe); latitude from 90 at the north pole (the top) to -90. Near the poles the map stretches land out, so keep big lands between about 60 north and 60 south. On an Earth-sized world a degree is about 111 km (69 miles).'
      : 'Places are [x, y] on the map’s grid: [0, 0] in the middle, 100 out to the map’s edges, x to the east (right), y to the north (up). Keep land within about 90 of the middle' + (world.form === 'flat' ? ': beyond it the sea runs out to the rim of the world.' : '.'),
    others.length ? 'Other worlds, each with a map of its own: ' + listing(others) + '.' : 'There are no other worlds (planets or moons) yet.'
  ];
  if (!shapes.length && !data.pins.some(on) && !data.notes.some(on)) out.push('', 'The map is empty. grow_world grows a whole world; draw_lands draws continents from rough outlines.');
  for (const kind of ORDER) {
    const all = shapes.filter((x) => x.kind === kind);
    if (!all.length) continue;
    // (what the map grew and no one has named or linked is only counted, but for lands big
    // enough to be numbered on the picture)
    const quiet = a.everything ? [] : all.filter((x) => Atlas.untouched(x) && !(keys && keys.has(x.id)));
    const shown = all.filter((x) => !quiet.includes(x));
    out.push('', KIND_WORDS[kind][1] + ' (' + all.length + '):');
    if (kind === 'land') shown.sort((p, q) => Math.abs(L.area(q.pts)) - Math.abs(L.area(p.pts)));
    for (const sh of shown) out.push(describe(sh, ctx));
    if (quiet.length) out.push('- ' + (shown.length ? 'and ' : '') + quiet.length + (kind === 'land' ? (shown.length ? ' smaller' : '') + ' islands' : shown.length ? ' more' : '') + ' the map grew, unnamed (look again with everything: true to list them)');
  }
  const pins = data.pins.filter(on);
  if (pins.length) {
    out.push('', 'Pins (' + pins.length + '):');
    for (const q of pins) {
      const pg = pages.get(q.page);
      out.push('- ' + (pg ? quote(pg.title) + ' (' + Wiki.category(pg.category).one + ')' : 'a pin for a removed page') + ' at ' + g.fmt(q.at) + (q.year != null ? ', from ' + q.year : ', from the start') + (q.route === 'straight' ? ', travelling straight across' : q.route === 'water' ? ', travelling by water' : '') + ' (pin ' + q.id + ')');
    }
  }
  const notes = data.notes.filter(on);
  if (notes.length) {
    out.push('', 'Notes (' + notes.length + '):');
    for (const n of notes) out.push('- ' + quote(n.text) + ' at ' + g.fmt(n.at) + ' (note ' + n.id + ')');
  }
  if (png) out.push('', 'In the picture: land is in the colour of its ground (plains pale green, meadows bright green, steppe olive, farmland and savanna yellow, desert sandy, badlands orange, moors mauve, tundra pale grey, snow white, rock grey-brown, ash dark grey, jungle strong green), forests and marshes darker green, mountain ranges thick brown lines, rivers blue, waterways blue with a pale line down the middle, shipping lanes thin dashed blue over the sea, roads dashed, tunnels thick black dashes, borders dashed red, regions edged with purple dashes, countries washed with their own colour inside a solid line of it, cities brown patches, towns black dots, landmarks black triangles, pins red diamonds and notes yellow squares. Lands with no name of their own are numbered (#1 the largest).');
  const content = [{ type: 'text', text: out.join('\n') }];
  if (png) content.push({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' });
  return content;
}

async function growWorld(a) {
  const data = await api('GET', '/api/map');
  const world = pickWorld(data, a.world), pages = pageMap(data);
  const seed = a.seed == null ? crypto.randomInt(0, 2 ** 32) : a.seed;
  check(Number.isInteger(seed) && seed >= 0, 'A seed is a whole number, 0 or more.');
  if (a.poles != null) {
    check(['both', 'north', 'south'].includes(a.poles), 'poles is both, north or south.');
    check((world.form || 'globe') === 'globe', worldName(world, pages) + ' isn’t a globe, so it has no poles.');
    check(a.poles_reach == null || (typeof a.poles_reach === 'number' && a.poles_reach >= 4 && a.poles_reach <= 50), 'poles_reach is 4 to 50 degrees.');
    const p = Terrain.polesSwap({ world: world.id, shapes: data.shapes, seed: seed >>> 0, reach: a.poles_reach, which: a.poles === 'both' ? null : a.poles, by: 'claude' });
    const where = a.poles === 'both' ? 'both poles' : 'the ' + a.poles + ' pole', r = await swap(world, { remove: p.remove, add: p.add }, 'grew land over ' + where + ' of ' + worldName(world, pages));
    return 'Grew land over ' + where + ' of ' + worldName(world, pages) + ' (seed ' + (seed >>> 0) + '): ' + r.added.slice().sort((x, y) => Math.abs(L.area(y.pts)) - Math.abs(L.area(x.pts))).slice(0, a.poles === 'both' ? 2 : 1).map((x) => 'land ' + x.id).join(' and ') + ', with ' + plural(Math.max(0, r.added.length - (a.poles === 'both' ? 2 : 1)), 'island', 'islands') + ' off the coast.' + (r.removed.shapes.length ? ' What the map grew there before is gone.' : '') + ' look_at_map shows it.';
  }
  const s = Terrain.worldSwap({
    world: world.id, form: world.form, shapes: data.shapes, pins: data.pins, notes: data.notes, seed: seed >>> 0,
    land: unit(a.land, 0.4, 'land'), parts: unit(a.parts, 0.4, 'parts'), fill: a.details !== false, clear: !!a.start_over, by: 'claude'
  });
  const grew = Terrain.tally(s.grown.shapes);
  const name = worldName(world, pages);
  const note = (a.start_over ? 'started the map of ' + name + ' over, and grew ' : 'grew a world on ' + name + ': ') + grew;
  const r = await swap(world, { remove: s.remove, add: s.add }, note);
  const erased = r.removed.shapes.length;
  return 'Grew ' + grew + ' on ' + name + ' (seed ' + (seed >>> 0) + ', ' + Math.round(s.grown.land * 100) + '% land).' +
    (erased ? ' Erased ' + plural(erased, 'shape', 'shapes') + (a.start_over ? ' first.' : ' the map grew before.') : '') +
    (s.kept ? ' Kept ' + plural(s.kept, 'land', 'lands') + ' it grew before, which the writer has made part of the story.' : '') +
    ' look_at_map shows it.';
}

async function drawLands(a) {
  check(Array.isArray(a.lands) && a.lands.length >= 1 && a.lands.length <= 20, 'Give 1 to 20 lands.');
  const data = await api('GET', '/api/map');
  const world = pickWorld(data, a.world), g = grid(world), pages = pageMap(data);
  const remove = [], add = [], told = [], mains = [];
  for (const [i, item] of a.lands.entries()) {
    const what = 'Land ' + (i + 1);
    check(item && typeof item === 'object', what + ': give its outline (or an id).');
    const page = item.wiki_page ? pickPage(data.pages, item.wiki_page) : null;
    const name = nameIn(item.name);
    const amount = unit(item.ragged, null, 'ragged'), terrain = groundIn(item.ground, 'land', what);
    // The map as it will be: what's already drawn in this go counts (new islands keep clear of it).
    const now = data.shapes.filter((x) => !remove.includes(x.id)).concat(add);
    if (item.id) {
      const sh = data.shapes.find((x) => x.id === item.id && (x.world || 'home') === world.id && x.kind === 'land' && x.level === 'world');
      check(sh, what + ': there’s no land ' + item.id + ' on this map.');
      check(!remove.includes(sh.id), what + ': land ' + sh.id + ' is already in this list once.');
      refuseCanon(sh);
      const land = Object.assign({}, sh, name ? { name } : {}, page ? { page: page.id } : {}, amount != null ? { amount } : {}, terrain ? { terrain } : {});
      mains.push(sh.id);
      if (item.realistic === false) {
        check(sh.sketch, what + ': ' + (Atlas.ownName(sh) ? quote(sh.name) : 'land ' + sh.id) + ' isn’t grown from an outline, so there’s none to go back to.');
        const s = Terrain.sketchSwap({ land, shapes: now });
        remove.push(...s.remove);
        add.push(...s.add);
        told.push('put ' + (Atlas.nameOf(land, pages) || 'a land') + ' back to its outline');
      } else {
        const s = Terrain.landSwap({ land, shapes: now, again: !!sh.sketch, by: 'claude' });
        remove.push(...s.remove);
        add.push(...s.add);
        told.push('grew ' + (Atlas.nameOf(land, pages) || 'a land') + ' again' + (s.isles || s.shapes.length ? ', with ' + Terrain.tally(new Array(s.isles).fill({ kind: 'land' }).concat(s.shapes), true) : ''));
      }
      continue;
    }
    const outline = g.toMap(item.outline, what);
    check(outline.length >= 3 && Math.abs(L.area(outline)) > 4, what + ': an outline needs at least 3 points round a space.');
    // Rounded a little, as a hand would draw it.
    const sketch = L.chaikin(L.chaikin(outline, true), true);
    const land = {
      id: crypto.randomBytes(5).toString('hex'), world: world.id, kind: 'land', level: 'world', town: null, closed: true, name,
      amount: amount == null ? 0.5 : amount, ver: 0, canon: false, page: page ? page.id : null, from: null, until: null, gen: null, sketch: null, by: 'claude', terrain, pts: sketch
    };
    mains.push(land.id);
    if (item.realistic === false) {
      add.push(land);
      told.push('drew ' + (Atlas.nameOf(land, pages) || 'a land'));
    } else {
      const s = Terrain.landSwap({ land, shapes: now, by: 'claude' });
      add.push(...s.add);
      told.push('drew ' + (Atlas.nameOf(land, pages) || 'a land') + (s.isles || s.shapes.length ? ', with ' + Terrain.tally(new Array(s.isles).fill({ kind: 'land' }).concat(s.shapes), true) : ''));
    }
  }
  // Land drawn over land already there is two coasts crossing: said, in case it isn't meant.
  const after = data.shapes.filter((x) => !remove.includes(x.id)).concat(add).filter((x) => x.id && x.kind === 'land' && x.level === 'world' && (x.world || 'home') === world.id);
  const named = (x) => (Atlas.ownName(x) || (x.page && pages.has(x.page)) ? quote(Atlas.nameOf(x, pages)) + ' (land ' + x.id + ')' : 'land ' + x.id);
  const warn = [];
  for (const id of mains) {
    const me = add.find((x) => x.id === id), hit = after.filter((x) => x.id !== id && x.gen !== id && overlap(me.pts, x.pts));
    if (hit.length) warn.push((Atlas.nameOf(me, pages) || 'Land ' + id) + ' runs over ' + listing(hit.slice(0, 4).map(named).concat(hit.length > 4 ? [hit.length - 4 + ' more lands'] : [])) + ', so their coasts cross.');
  }
  const r = await swap(world, { remove, add }, told.length === 1 ? told[0] : 'drew ' + plural(told.length, 'land', 'lands'));
  const lands = r.added.filter((x) => mains.includes(x.id));
  return told.map((t) => t[0].toUpperCase() + t.slice(1) + '.').join(' ') + '\nThe lands: ' + listing(lands.map(named)) + '. look_at_map shows them.' +
    (warn.length ? '\nCareful: ' + warn.join(' ') + ' If that isn’t meant, undo_map_change and draw it elsewhere, or erase what it covers first.' : '');
}

async function drawOnMap(a) {
  check(Array.isArray(a.shapes) && a.shapes.length >= 1 && a.shapes.length <= 100, 'Give 1 to 100 shapes.');
  const data = await api('GET', '/api/map');
  const world = pickWorld(data, a.world), g = grid(world), pages = pageMap(data);
  let W = null;
  const add = a.shapes.map((x, i) => {
    const what = 'Shape ' + (i + 1);
    check(x && typeof x === 'object', what + ': give its kind and points.');
    check(x.kind !== 'land', what + ': draw land with draw_lands.');
    check(KIND_WORDS[x.kind] && x.kind !== 'pencil', what + ': the kind is town, city, landmark, mountains, river, waterway, road, tunnel, shipping, border, lake, forest, marsh, region, country or terrain.');
    const area = Atlas.closedFor(x.kind) === true;
    let pts = g.toMap(x.points, what), market = null;
    const town = x.kind === 'town' || x.kind === 'city', size = radiusIn(x.size, g, what);
    check(size == null || (town && pts.length === 1), what + ': size goes with a town or city given by one point.');
    if (town && pts.length === 1) {
      // Its middle: a ring round it for a town, and for a city an outline that keeps to the land.
      const made = Atlas.remade(x.kind === 'city' ? W || (W = inkOf(data, world)) : null, { sh: { id: 'new' + i }, c: pts[0], r: 5 }, x.kind, size == null && x.kind === 'town' ? 5 : size);
      ({ pts, market } = made);
    } else if (x.kind === 'landmark' && pts.length === 1) pts = Atlas.ringAt(pts[0], 4);
    check(pts.length >= (area ? 3 : 2), what + ': ' + (area ? 'an area needs at least 3 points round it' : 'a line needs at least 2 points') + (town || x.kind === 'landmark' ? ' (or 1: its middle).' : '.'));
    const page = x.wiki_page ? pickPage(data.pages, x.wiki_page) : null;
    const from = yearOf(x.from_year, what + ': from_year'), until = yearOf(x.until_year, what + ': until_year');
    check(from == null || until == null || from <= until, what + ': the first year comes before the last.');
    const folk = { kind: x.kind, people: null, mods: null };
    townIn(x, folk, data.pages, what);
    return {
      people: folk.people, mods: folk.mods,
      world: world.id, kind: x.kind, level: 'world', town: null, closed: area, name: nameIn(x.name), amount: unit(x.amount, 0.5, what + ': amount'),
      ver: 0, canon: false, page: page ? page.id : null, from, until, gen: null, sketch: null, by: 'claude', terrain: groundIn(x.ground, x.kind, what),
      tint: tintIn(x.colour, x.kind, what), mark: markIn(x.landmark, x.centre, x.kind, what), trees: treesIn(x.trees, x.kind, what), market, pts
    };
  });
  const counts = {};
  for (const x of add) counts[x.kind] = (counts[x.kind] || 0) + 1;
  const kinds = listing(ORDER.filter((k) => counts[k]).map((k) => plural(counts[k], an(KIND_WORDS[k][0]), KIND_WORDS[k][1].toLowerCase())));
  const named = add.map((x) => Atlas.nameOf(x, pages)).filter(Boolean);
  const r = await swap(world, { add }, 'drew ' + kinds + (named.length ? ': ' + listing(named.slice(0, 4).concat(named.length > 4 ? [named.length - 4 + ' more'] : [])) : ''));
  return 'Drew ' + kinds + ':\n' + r.added.map((x) => describe(x, { pages, g, keys: null, shapes: data.shapes })).join('\n');
}

async function changeOnMap(a) {
  check(Array.isArray(a.changes) && a.changes.length >= 1 && a.changes.length <= 200, 'Give 1 to 200 changes.');
  const data = await api('GET', '/api/map');
  const world = pickWorld(data, a.world), g = grid(world), pages = pageMap(data);
  const on = (x) => (x.world || 'home') === world.id;
  const body = { remove: [], add: [], removePins: [], pins: [], removeNotes: [], notes: [] }, told = [];
  let W = null;
  for (const c of a.changes) {
    check(c && typeof c.id === 'string', 'Each change needs the id of what it changes.');
    const sh = data.shapes.find((x) => x.id === c.id && on(x) && x.level !== 'city');
    const pin = !sh && data.pins.find((x) => x.id === c.id && on(x));
    const note = !sh && !pin && data.notes.find((x) => x.id === c.id && on(x));
    check(sh || pin || note, 'There’s nothing with the id ' + c.id + ' on this map (look_at_map lists what’s there).');
    if (sh) {
      refuseCanon(sh);
      const f = Atlas.fieldsOf(sh);
      if ('name' in c) f.name = nameIn(c.name);
      if ('wiki_page' in c) f.page = c.wiki_page ? pickPage(data.pages, c.wiki_page).id : null;
      if ('from_year' in c) f.from = yearOf(c.from_year, 'from_year');
      if ('until_year' in c) f.until = yearOf(c.until_year, 'until_year');
      if ('amount' in c) f.amount = unit(c.amount, 0.5, 'amount');
      const kind = c.kind == null ? sh.kind : c.kind, both = (kinds) => kinds.includes(sh.kind) && kinds.includes(kind);
      check(kind === sh.kind || both(['town', 'city', 'landmark']) || both(['region', 'country']), 'A town, a city and a landmark can be made into one another, and so can a region and a country, but not ' + an(kindWord(sh.kind)) + ' into ' + an(kindWord(kind)) + '.');
      check(c.size == null || Atlas.isTown({ kind }), 'Only a town or a city has a size' + (kind === 'landmark' ? ' (amount says how big a landmark’s picture is).' : '.'));
      if (kind !== sh.kind || c.size != null) {
        W = W || inkOf(data, world);
        const tw = W.towns.find((x) => x.id === sh.id), size = radiusIn(c.size, g, 'size');
        if (kind !== sh.kind) {
          if (!Atlas.ownName(f)) f.name = '';
          if (kind === 'landmark' || sh.kind === 'landmark') f.amount = 'amount' in c ? f.amount : 0.5; // (how big a picture, or how crowded a town)
          if (kind === 'landmark') check(!streetsOf(data, sh).length, quote(Atlas.nameOf(sh, pages)) + ' (' + sh.id + ') has a street map, which a landmark can’t keep: only the writer can make it one.');
        }
        if (Atlas.isTown({ kind })) Object.assign(f, Atlas.remade(W, tw || { sh, c: Atlas.landmarkOf(sh).c, r: 5 }, kind, size));
        else Object.assign(f, { kind }, kind === 'landmark' ? { market: null, redrawn: null, pts: Atlas.ringAt(tw.c, 4) } : {});
      }
      if ('ground' in c) f.terrain = groundIn(c.ground, kind, 'ground');
      if ('colour' in c) f.tint = tintIn(c.colour, kind, 'colour');
      if ('trees' in c) f.trees = treesIn(c.trees, kind, 'trees');
      if ('landmark' in c || 'centre' in c) f.mark = markIn(c.landmark, c.centre, kind, 'landmark or centre');
      check(f.from == null || f.until == null || f.from <= f.until, 'The first year comes before the last.');
      townIn(c, f, data.pages, quote(Atlas.nameOf(sh, pages) || kindWord(sh.kind)));
      body.remove.push(sh.id);
      body.add.push(f);
      if (Atlas.isTown(sh) && Atlas.isTown(f)) body.add.push(...streetsOf(data, sh));
      told.push(Atlas.nameOf(f, pages) || KIND_WORDS[sh.kind][0]);
    } else if (pin) {
      const f = { id: pin.id, world: pin.world, page: pin.page, at: pin.at, year: pin.year, route: pin.route, created: pin.created };
      if ('at' in c) f.at = g.toMap([c.at], 'at')[0];
      if ('year' in c) f.year = yearOf(c.year, 'year');
      body.removePins.push(pin.id);
      body.pins.push(f);
      told.push('the pin for ' + ((pages.get(pin.page) || {}).title || 'a removed page'));
    } else {
      const f = { id: note.id, world: note.world, at: note.at, text: note.text, created: note.created };
      if ('at' in c) f.at = g.toMap([c.at], 'at')[0];
      if ('text' in c) { check(typeof c.text === 'string' && c.text.trim(), 'A note needs some words.'); f.text = c.text; }
      body.removeNotes.push(note.id);
      body.notes.push(f);
      told.push('a note');
    }
  }
  const words = listing(told.slice(0, 5).concat(told.length > 5 ? [told.length - 5 + ' more'] : []));
  await swap(world, body, 'changed ' + words);
  return 'Changed ' + words + '.';
}

async function eraseFromMap(a) {
  check(Array.isArray(a.ids) && a.ids.length >= 1, 'Give the ids of what to erase.');
  const data = await api('GET', '/api/map');
  const world = pickWorld(data, a.world), pages = pageMap(data);
  const on = (x) => (x.world || 'home') === world.id;
  const body = { remove: [], removePins: [], removeNotes: [] }, told = [];
  for (const id of a.ids) {
    const sh = data.shapes.find((x) => x.id === id && on(x) && x.level !== 'city');
    const pin = !sh && data.pins.find((x) => x.id === id && on(x));
    const note = !sh && !pin && data.notes.find((x) => x.id === id && on(x));
    check(sh || pin || note, 'There’s nothing with the id ' + id + ' on this map (look_at_map lists what’s there).');
    if (sh) { refuseCanon(sh); body.remove.push(id); told.push(Atlas.nameOf(sh, pages) && Atlas.ownName(sh) ? sh.name : an(KIND_WORDS[sh.kind][0])); }
    else if (pin) { body.removePins.push(id); told.push('the pin for ' + ((pages.get(pin.page) || {}).title || 'a removed page')); }
    else { body.removeNotes.push(id); told.push('a note'); }
  }
  const words = listing(told.slice(0, 5).concat(told.length > 5 ? [told.length - 5 + ' more'] : []));
  const r = await swap(world, body, 'erased ' + words);
  const streets = r.removed.shapes.filter((x) => x.level === 'city').length;
  return 'Erased ' + words + (streets ? ', with ' + plural(streets, 'shape', 'shapes') + ' of street maps' : '') + '. undo_map_change puts it back.';
}

async function placePins(a) {
  check(Array.isArray(a.pins) && a.pins.length >= 1 && a.pins.length <= 200, 'Give 1 to 200 pins.');
  const data = await api('GET', '/api/map');
  const world = pickWorld(data, a.world), g = grid(world);
  const pins = a.pins.map((x, i) => {
    check(x && typeof x === 'object', 'Pin ' + (i + 1) + ': give its wiki page and where it goes.');
    const page = pickPage(data.pages, x.wiki_page);
    check(x.route == null || ['road', 'water', 'straight'].includes(x.route), 'A route is road, water or straight.');
    return { world: world.id, page: page.id, at: g.toMap([x.at], 'Pin ' + (i + 1) + ': at')[0], year: yearOf(x.year, 'year'), route: x.route || 'road', title: page.title };
  });
  const titles = pins.map((p) => p.title);
  const words = listing(titles.slice(0, 5).concat(titles.length > 5 ? [titles.length - 5 + ' more'] : []));
  const r = await swap(world, { pins: pins.map(({ title, ...p }) => p) }, 'pinned ' + words);
  return 'Pinned ' + words + ': ' + r.put.pins.map((p, i) => titles[i] + ' at ' + g.fmt(p.at) + (p.year != null ? ' from ' + p.year : '') + ' (pin ' + p.id + ')').join('; ') + '.';
}

async function undoMapChange() {
  const u = undos[undos.length - 1];
  check(u, 'There’s nothing of yours to undo on the map (changes from before the Claude app last started can’t be undone here).');
  // What the change made, if the writer has changed it since (or made it canon), is theirs now.
  const data = await api('GET', '/api/map');
  const since = ['shapes', 'pins', 'notes'].flatMap((list) => data[list].filter((x) => u.made[list].has(x.id) && (x.canon || x.changed !== u.made[list].get(x.id))));
  check(!since.length, 'The writer has changed what that did since (' + listing(since.slice(0, 3).map((x) => (x.kind ? Atlas.nameOf(x, pageMap(data)) || KIND_WORDS[x.kind][0] : x.page ? 'a pin' : 'a note') + ' ' + x.id)) +
    (since.length > 3 ? ' and ' + (since.length - 3) + ' more' : '') + '), so it can’t be undone here. Ask them, or change it back with the other tools.');
  undos.pop();
  let r;
  try {
    r = await api('POST', '/api/map/swap', u.body, 'undid this: ' + u.note);
  } catch (e) {
    undos.push(u);
    throw e;
  }
  // What came back is as an earlier change of yours made it, so that change can still be undone.
  const back = { shapes: r.added, pins: r.put.pins, notes: r.put.notes };
  for (const v of undos) for (const list of ['shapes', 'pins', 'notes']) for (const x of back[list]) if (v.made[list].has(x.id)) v.made[list].set(x.id, x.changed);
  return 'Undid this: ' + u.note + '.' + (undos.length ? ' (' + plural(undos.length, 'change', 'changes') + ' before it can be undone too.)' : '');
}

/* ---------- Talking to the Claude app (MCP, over stdio) ---------- */

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handle(msg) {
  const { id, method, params } = msg;
  const reply = (result) => { if (id !== undefined) send({ jsonrpc: '2.0', id, result }); };
  const fail = (code, message) => { if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code, message } }); };
  if (method === 'initialize') {
    const asked = params && params.protocolVersion;
    return reply({
      protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
      capabilities: { tools: { listChanged: true } },
      serverInfo: { name: 'story-world', title: 'Story world (Writing Planning Tool)', version: VERSION },
      instructions: INSTRUCTIONS
    });
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: TOOLS.map(({ run, ...t }) => t) });
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === (params && params.name));
    if (!tool) return fail(-32602, 'There’s no tool called ' + (params && params.name) + '.');
    try {
      const out = await tool.run((params && params.arguments) || {});
      return reply({ content: typeof out === 'string' ? [{ type: 'text', text: out }] : out });
    } catch (e) {
      if (!(e instanceof Problem)) console.error(e);
      return reply({ content: [{ type: 'text', text: e instanceof Problem ? e.message : 'Something went wrong: ' + e.message }], isError: true });
    }
  }
  if (method && method.startsWith('notifications/')) return undefined; // nothing to answer
  return fail(-32601, 'This connector doesn’t do ' + method + '.');
}

// What newer files of this one's need of it: the app's server it started and the one in use, and
// what can be undone.
const give = () => ({ own, at, undos });
const take = (from) => { ({ own, at } = from); undos.push(...from.undos); };

module.exports = { TOOLS, INSTRUCTIONS, handle, files, give, take };

// The one that answers: this, or once the app's files have changed, this as it is in them now.
// (Only what's below here stays as it was when the Claude app started it.)
let live = module.exports;
function freshen() {
  if (!live.files.changed()) return;
  try {
    const next = live.files.again(__filename), list = (it) => JSON.stringify(it.TOOLS);
    next.take(live.give());
    const same = list(next) === list(live);
    live = next;
    console.error('The connector was updated, and is running the new version.');
    if (!same) send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
  } catch (e) {
    console.error('The connector was updated, but the new version can’t be run:', e);
  }
}

// One message at a time, in the order they came (so undo stays in step).
let queue = Promise.resolve();
function receive(line) {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'That wasn’t JSON.' } });
    return;
  }
  for (const m of Array.isArray(msg) ? msg : [msg]) queue = queue.then(() => { freshen(); return live.handle(m); }).catch((e) => console.error(e));
}

if (require.main === module) {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      receive(line);
    }
  });
  // When the Claude app closes the connection, the connector (and any server it started) stops:
  // it lets Node.js finish by itself (process.exit() straight after a request can crash Node.js
  // on Windows), and only if something still holds it after a while, it's made to.
  process.stdin.on('end', () => queue.then(async () => {
    own = live.give().own;
    await stopOwn();
    setTimeout(() => process.exit(0), 10000).unref();
  }));
}
