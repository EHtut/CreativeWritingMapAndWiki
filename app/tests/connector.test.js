// Tests for app/connector.js (the Claude connector) and app/picture.js (its picture of the map),
// run as the Claude app runs it: a separate program, talked to a line of JSON at a time, against
// a throwaway library folder. Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');
const P = require('../picture.js');
const { start } = require('../server.js');

const ring = (cx, cy, r, n = 12) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * 6.283) * r, cy + Math.sin(i / n * 6.283) * r]);

// The picture's size and pixels, from its PNG.
function unpng(buf) {
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), idat = [];
  for (let at = 8; at < buf.length;) {
    const len = buf.readUInt32BE(at), type = buf.toString('ascii', at + 4, at + 8);
    if (type === 'IDAT') idat.push(buf.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  assert.equal(raw.length, (w * 3 + 1) * h);
  return { w, h, at: (x, y) => [...raw.subarray(y * (w * 3 + 1) + 1 + x * 3, y * (w * 3 + 1) + 4 + x * 3)] };
}

test('the picture of a map: the grid it is read by, and what it draws where', () => {
  const globe = P.frameOf({ form: 'globe' });
  assert.deepEqual(globe.fromMap(globe.toMap([-120, 45])).map((v) => Math.round(v * 1e6) / 1e6), [-120, 45]);
  assert.deepEqual(globe.toMap([0, 0]), [500, 310]);
  const flat = P.frameOf({ form: 'flat' });
  assert.deepEqual(flat.toMap([100, 100]), [1060, -250]);
  assert.deepEqual(flat.fromMap([500, 310]), [0, 0]);
  assert.equal(P.writable('Ærin’s Fjörd — 2'), "RIN'S FJORD 2");

  const land = { id: 'land01', world: 'home', kind: 'land', level: 'world', closed: true, name: 'Unnamed land', terrain: 'desert', pts: ring(500, 310, 200, 24) };
  const snow = { id: 'snow01', world: 'home', kind: 'terrain', level: 'world', closed: true, name: 'Unnamed terrain', terrain: 'snow', pts: ring(400, 250, 50) };
  const city = { id: 'city01', world: 'home', kind: 'city', level: 'world', closed: true, name: 'New city', pts: ring(560, 400, 30) };
  const town = { id: 'town01', world: 'home', kind: 'town', level: 'world', closed: true, name: 'Thornwick', pts: ring(560, 300, 6) };
  const elsewhere = { ...land, id: 'land02', world: 'moon01' };
  const r = P.picture({ world: { id: 'home', form: 'globe', look: 'sea' }, shapes: [land, town, elsewhere, snow, city], pins: [], notes: [], pages: new Map() });
  const img = unpng(r.png);
  assert.deepEqual([img.w, img.h], [1200, 600]);
  const px = (p) => { const s = 1200 / (globe.bounds.x1 - globe.bounds.x0); return [Math.round((p[0] - globe.bounds.x0) * s), Math.round((p[1] - globe.bounds.y0) * s)]; };
  assert.deepEqual(img.at(...px(globe.toMap([-165, 15]))), [172, 199, 208], 'open sea');
  // (paint is a little thicker here and thinner there)
  const like = (got, want, what) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) < 24), what + ': ' + got);
  // (some of a ground you choose varies with where it is: most of it is what you chose)
  const share = (c, r0, want) => { let n = 0, all = 0; for (let x = -r0; x <= r0; x += 3) for (let y = -r0; y <= r0; y += 3) if (x * x + y * y < r0 * r0) { all++; if (img.at(...px([c[0] + x, c[1] + y])).every((v, i) => Math.abs(v - want[i]) < 24)) n++; } return n / all; };
  assert.ok(share([430, 420], 45, [250, 218, 150]) > 0.5, 'land is the colour of its ground: desert');
  assert.ok(share([400, 250], 36, [250, 252, 254]) > 0.5, 'and snow where there’s a patch of snow on it');
  like(img.at(...px([545, 415])), [190, 154, 109], 'a city is a brown patch');
  assert.deepEqual(img.at(...px([560, 400])), [40, 30, 24], 'with a dot for its market');
  assert.deepEqual([r.ground.of([ring(430, 420, 45)])[0][0], r.ground.of([ring(400, 250, 36)])[0][0], r.W.towns.length], ['desert', 'snow', 2]);
  assert.deepEqual(img.at(...px([560, 300])), [40, 30, 24], 'a town is a dot');
  assert.deepEqual([...r.keys], [['land01', 1]], 'the unnamed land is numbered');
});

test('the picture shows rivers and forests ending where the map ends them', () => {
  const own = (id, kind, pts, closed) => ({ id, world: 'home', kind, level: 'world', closed, name: '', pts });
  const shapes = [own('land01', 'land', ring(500, 310, 200, 24), true), own('rivr01', 'river', [[500, 310], [560, 420], [600, 700]], false), own('wood01', 'forest', ring(300, 310, 60), true)];
  const img = unpng(P.picture({ world: { id: 'home', form: 'globe', look: 'sea' }, shapes, pins: [], notes: [], pages: new Map() }).png);
  const B = P.frameOf({ form: 'globe' }).bounds, sc = 1200 / (B.x1 - B.x0);
  const inks = (x0, y0, x1, y1) => { const out = new Set(); for (let y = Math.round((y0 - B.y0) * sc); y <= (y1 - B.y0) * sc; y++) for (let x = Math.round((x0 - B.x0) * sc); x <= (x1 - B.x0) * sc; x++) out.add(img.at(x, y).join()); return out; };
  assert.ok(inks(530, 340, 580, 440).has('40,92,170'), 'the river is there on land');
  assert.ok(!inks(520, 540, 640, 700).has('40,92,170'), 'and not out at sea');
  assert.deepEqual([...inks(242, 300, 270, 306)], ['172,199,208'], 'nor is the forest');
});

// The connector, started as the Claude app starts it, and a way to talk to it.
function connect(port, library, app = path.join(__dirname, '..')) {
  const child = spawn(process.execPath, [path.join(app, 'connector.js'), '--port', String(port), '--library', library], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map(), lines = [];
  let buf = '', err = '', next = 1;
  child.stderr.on('data', (d) => { err += d; });
  child.stdout.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      lines.push(line);
      const msg = JSON.parse(line);
      const w = waiting.get(msg.id);
      if (w) { waiting.delete(msg.id); w(msg); }
    }
  });
  const ask = (method, params) => new Promise((resolve, reject) => {
    const id = next++;
    const timer = setTimeout(() => reject(new Error('No answer to ' + method + '. ' + err)), 20000);
    waiting.set(id, (m) => { clearTimeout(timer); resolve(m); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  // A tool's answer: { text, image, error }.
  const call = async (name, args) => {
    const m = await ask('tools/call', { name, arguments: args || {} });
    assert.ok(m.result, JSON.stringify(m));
    const text = m.result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    const image = m.result.content.find((c) => c.type === 'image');
    return { text, image, error: !!m.result.isError };
  };
  const tell = (method) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n');
  // (it stops by itself once its input is closed: the exit code, or null if it's already stopped)
  const close = () => new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve(null);
    child.once('exit', (code, signal) => resolve(signal || code));
    child.stdin.end();
  });
  return { ask, call, tell, close, lines, stderr: () => err };
}

test('the connector lets Claude read the story world and draw the map, and nothing canon', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-claude-'));
  const srv = await start({ port: 0, library: dir });
  const c = connect(srv.port, dir);
  t.after(async () => {
    await c.close();
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const api = async (method, url, body) => {
    const opts = { method, headers: {} };
    if (method !== 'GET') opts.headers['x-wpt'] = '1';
    if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['content-type'] = 'application/json'; }
    const r = await fetch(srv.url + url, opts);
    return r.json();
  };
  const map = () => api('GET', '/api/map');
  // A story world: a book, two wiki pages and an idea.
  await api('POST', '/api/import', {
    books: [{ title: 'The Ember Road', number: 1, chapters: [
      { kind: 'prologue', number: null, title: '', text: 'Smoke over Thornwick.', part: null },
      { kind: 'chapter', number: 1, title: 'Salt and Ash', text: 'Mira ran.\n\nOren followed her down to the docks of Thornwick.', part: null }
    ] }]
  });
  const place = (await api('POST', '/api/wiki', { title: 'Thornwick', category: 'places' })).page;
  let mira = (await api('POST', '/api/wiki', { title: 'Mira Vale', category: 'people' })).page;
  mira = (await api('PATCH', '/api/wiki/' + mira.id, { aliases: ['the Vale girl'], body: 'A smuggler from [[Thornwick]].', facts: [{ label: 'Eyes', value: 'green' }] })).page;
  await api('PATCH', '/api/wiki/' + mira.id, { base: mira.changed, facts: [{ label: 'Eyes', value: 'grey' }], retcons: [{ fact: 'Eyes', why: 'Her mother’s line.' }], pencil: 'Maybe she can see in the dark?' });
  await api('POST', '/api/planning/ideas', { text: 'Oren betrays her in book 2' });

  // Hello, as the Claude app says it.
  const hello = await c.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(hello.result.protocolVersion, '2025-06-18');
  assert.equal(hello.result.serverInfo.name, 'story-world');
  assert.match(hello.result.instructions, /canon/);
  c.tell('notifications/initialized');
  assert.equal((await c.ask('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25', 'a version it doesn’t know gets the newest');
  const tools = (await c.ask('tools/list')).result.tools;
  assert.deepEqual(tools.map((x) => x.name), ['search_story', 'list_wiki_pages', 'read_wiki_page', 'list_books', 'read_chapter', 'read_planning', 'look_at_map',
    'grow_world', 'draw_lands', 'draw_on_map', 'change_on_map', 'erase_from_map', 'place_pins', 'undo_map_change']);
  assert.ok(tools.every((x) => x.inputSchema.type === 'object' && x.description && x.annotations));
  assert.equal((await c.ask('nothing/here')).error.code, -32601);
  assert.equal((await c.ask('tools/call', { name: 'no_such_tool' })).error.code, -32602);

  // Reading.
  let r = await c.call('read_wiki_page', { title: 'the vale girl' });
  assert.match(r.text, /^# Mira Vale\nPerson, canon\./);
  assert.match(r.text, /Eyes: grey/);
  assert.match(r.text, /Eyes: was “green”, now “grey”\. Why: Her mother’s line\./);
  assert.match(r.text, /Pencilled in \(NOT canon yet\)\nMaybe she can see in the dark\?/);
  r = await c.call('read_wiki_page', { title: 'Thornwik' });
  assert.ok(r.error);
  assert.match(r.text, /no wiki page called “Thornwik”/);
  r = await c.call('list_wiki_pages', {});
  assert.match(r.text, /People \(1\):\n- Mira Vale, also the Vale girl/);
  r = await c.call('search_story', { query: 'thornwick' });
  assert.match(r.text, /Wiki:\n- “Thornwick”/);
  assert.match(r.text, /Chapters:\n- Book 1: The Ember Road, Prologue/);
  r = await c.call('list_books', {});
  assert.match(r.text, /Book 1: The Ember Road \(2 chapters, \d+ words\)\n- Prologue/);
  r = await c.call('read_chapter', { book: 'ember road', chapter: '1' });
  assert.match(r.text, /^Book 1: The Ember Road, Chapter 1: Salt and Ash \(written\)\n\nMira ran\./);
  r = await c.call('read_planning', {});
  assert.match(r.text, /In pencil \(not decided\):\n- Oren betrays her in book 2/);

  // Looking at an empty map: words and a picture.
  r = await c.call('look_at_map', {});
  assert.match(r.text, /The map is empty/);
  assert.equal(r.image.mimeType, 'image/png');
  assert.deepEqual([unpng(Buffer.from(r.image.data, 'base64')).w], [1200]);

  // Drawing a land: made realistic from Claude's outline, marked as Claude's.
  const outline = Array.from({ length: 14 }, (_, i) => [Math.cos(i / 14 * 6.283) * 40, Math.sin(i / 14 * 6.283) * 25]);
  r = await c.call('draw_lands', { lands: [{ outline, name: 'Varnhold' }] });
  assert.ok(!r.error, r.text);
  assert.match(r.text, /^Drew Varnhold, with /);
  let m = await map();
  const land = m.shapes.find((x) => x.name === 'Varnhold');
  assert.deepEqual([land.by, land.canon, land.gen, land.sketch.length > 14], ['claude', false, null, true]);
  assert.ok(m.shapes.filter((x) => x.id !== land.id).every((x) => x.gen === land.id && x.by === 'claude'));
  const xs = land.pts.map((p) => p[0]);
  assert.ok(Math.min(...xs) > 500 - 50 / 180 * Math.PI * 363 && Math.max(...xs) < 500 + 50 / 180 * Math.PI * 363, 'the land is where its outline is');
  r = await c.call('draw_lands', { lands: [{ outline: outline.map((p) => [p[0] + 30, p[1]]), realistic: false }] });
  assert.match(r.text, /^Drew a land\.\nThe lands: land \w+\. look_at_map shows them\.\nCareful: Land \w+ runs over “Varnhold” \(land \w+\)[^\n]*, so their coasts cross\./);
  assert.match((await c.call('undo_map_change', {})).text, /^Undid this: drew a land\. \(1 change before it can be undone too\.\)$/);

  // Towns, rivers, pins; a town from one point.
  r = await c.call('draw_on_map', { shapes: [{ kind: 'town', points: [[10, 5]], wiki_page: 'Thornwick' }, { kind: 'river', points: [[20, 10], [30, 0], [42, -3]], name: 'River Wend' }] });
  assert.ok(!r.error, r.text);
  assert.match(r.text, /^Drew a town and a river:\n- “Thornwick” \(town \w+\): at \[10, 5\], about 1\.6 across; about 980 people, going by its size; linked to the wiki page “Thornwick”; drawn by you$/m);
  m = await map();
  const town = m.shapes.find((x) => x.kind === 'town'), river = m.shapes.find((x) => x.name === 'River Wend');
  assert.deepEqual([town.page, town.pts.length, river.gen], [place.id, 32, null]);
  r = await c.call('place_pins', { pins: [{ wiki_page: 'Mira Vale', at: [10, 5], year: 409 }] });
  assert.match(r.text, /^Pinned Mira Vale: Mira Vale at \[10, 5\] from 409 \(pin \w+\)\.$/);
  r = await c.call('look_at_map', {});
  assert.match(r.text, /Lands \(\d+\):\n- “Varnhold” \(land \w+\): middle \[/);
  assert.match(r.text, /Pins \(1\):\n- “Mira Vale” \(person\) at \[10, 5\], from 409/);
  assert.ok(r.image);

  // Changing, erasing and undoing, each one change.
  r = await c.call('change_on_map', { changes: [{ id: river.id, name: 'The Wend', from_year: 300 }] });
  assert.equal(r.text, 'Changed The Wend.');
  m = await map();
  assert.deepEqual(['name', 'from', 'by'].map((k) => m.shapes.find((x) => x.id === river.id)[k]), ['The Wend', 300, 'claude']);
  r = await c.call('erase_from_map', { ids: [river.id] });
  assert.match(r.text, /^Erased The Wend\./);
  assert.ok(!(await map()).shapes.some((x) => x.id === river.id));
  r = await c.call('undo_map_change', {});
  assert.match(r.text, /^Undid this: erased The Wend\./);
  assert.equal((await map()).shapes.find((x) => x.id === river.id).name, 'The Wend');
  r = await c.call('undo_map_change', {});
  assert.match(r.text, /^Undid this: changed The Wend\./, 'the change before is still Claude’s to undo');
  assert.equal((await map()).shapes.find((x) => x.id === river.id).name, 'River Wend');

  // The ground: a patch of terrain, a region's own, and back to what its name or the climate says.
  r = await c.call('draw_on_map', { shapes: [
    { kind: 'terrain', ground: 'desert', points: [[-25, -5], [-10, -5], [-10, 8], [-25, 8]] },
    { kind: 'region', ground: 'snow', name: 'The Dust March', points: [[-8, -12], [8, -12], [8, 0], [-8, 0]] }] });
  assert.ok(!r.error, r.text);
  assert.match(r.text, /^Drew a region and a patch of terrain: The Dust March:|^Drew a region and a patch of terrain:/);
  assert.match(r.text, /\(patch of terrain \w+\): [^\n]*; ground: desert; drawn by you/);
  assert.match(r.text, /“The Dust March” \(region \w+\): [^\n]*; ground: snow; drawn by you/);
  const march = (await map()).shapes.find((x) => x.name === 'The Dust March'), patch = (await map()).shapes.find((x) => x.kind === 'terrain');
  r = await c.call('change_on_map', { changes: [{ id: march.id, ground: null }, { id: patch.id, ground: 'farmland' }] });
  assert.ok(!r.error, r.text);
  r = await c.call('look_at_map', { picture: false });
  assert.match(r.text, /“The Dust March” \(region \w+\): [^\n]*; ground: desert \(from its name\)/);
  assert.match(r.text, /Patches of terrain \(1\):\n- unnamed \(patch of terrain \w+\): [^\n]*; ground: farmland/);
  assert.match(r.text, /- “Varnhold” \(land \w+\): [^\n]*; ground \(left to the climate\): \w+[\w ]* \d+%/);
  for (const [shape, why] of [[{ kind: 'terrain', points: outline }, /say what ground it is: plains, meadow/], [{ kind: 'lake', ground: 'snow', points: outline }, /only a land, a region, a country, a forest, a marsh or terrain has ground/], [{ kind: 'region', ground: 'cheese', points: outline }, /the ground is one of plains/]]) {
    r = await c.call('draw_on_map', { shapes: [shape] });
    assert.ok(r.error);
    assert.match(r.text, why);
  }

  // Cities: a new one from one point, and a town grown into one and back, where it was.
  r = await c.call('draw_on_map', { shapes: [{ kind: 'city', points: [[-12, 14]], size: 6, name: 'Great Vael' }] });
  assert.match(r.text, /^Drew a city: Great Vael:|^Drew a city:/);
  const across = Number(/its middle at \[-12, 14\], about ([\d.]+) across/.exec(r.text)[1]);
  assert.ok(across > 3.5 && across < 6.5, r.text);
  const street = (await api('POST', '/api/map/shapes', { kind: 'street', level: 'city', town: town.id, pts: town.pts.slice(0, 3), closed: false })).item;
  r = await c.call('change_on_map', { changes: [{ id: town.id, kind: 'city', size: 8 }] });
  assert.ok(!r.error, r.text);
  m = await map();
  const grown = m.shapes.find((x) => x.id === town.id);
  assert.deepEqual([grown.kind, grown.page, m.shapes.some((x) => x.id === street.id && x.town === town.id)], ['city', place.id, true], 'it keeps its page and its street map');
  assert.ok(Math.hypot(grown.market[0] - (500 + 10 / 180 * Math.PI * 363), grown.market[1] - (310 - 5 / 180 * Math.PI * 363)) < 0.05, 'and its market stays where the town was');
  assert.match((await c.call('look_at_map', { picture: false })).text, /Cities \(2\):\n(- [^\n]*\n)?- “Thornwick” \(city \w+\): its middle at \[10, 5\]/);
  r = await c.call('change_on_map', { changes: [{ id: town.id, kind: 'town', size: 2 }] });
  assert.ok(!r.error, r.text);
  assert.deepEqual(['kind', 'market'].map((k) => (grown[k] ? 1 : 0)).concat((await map()).shapes.find((x) => x.id === town.id).kind), [1, 1, 'town']);
  r = await c.call('change_on_map', { changes: [{ id: river.id, kind: 'city' }] });
  assert.match(r.text, /can be made into one another, and so can a region and a country, but not a river into a city/);
  // (each was one change, to undo in one)
  for (let i = 0; i < 5; i++) assert.ok(!(await c.call('undo_map_change', {})).error);
  m = await map();
  assert.deepEqual([m.shapes.find((x) => x.id === town.id).pts, m.shapes.some((x) => ['city', 'terrain', 'region'].includes(x.kind))], [town.pts, false]);
  await api('DELETE', '/api/map/shapes/' + street.id);

  // What the writer made canon is theirs: Claude can't change or erase it, or undo what made it.
  await api('PATCH', '/api/map/shapes/' + town.id, { canon: true });
  for (const [tool, args] of [['erase_from_map', { ids: [town.id] }], ['change_on_map', { changes: [{ id: town.id, name: 'Elsewhere' }] }]]) {
    r = await c.call(tool, args);
    assert.ok(r.error, tool);
    assert.match(r.text, /is canon on the map: only the writer can change or erase it/);
  }
  r = await c.call('undo_map_change', {});
  assert.match(r.text, /^Undid this: pinned Mira Vale\./, 'the pin was the last change, and it’s still Claude’s');
  r = await c.call('undo_map_change', {});
  assert.ok(r.error);
  assert.match(r.text, /^The writer has changed what that did since \(Thornwick \w+\), so it can’t be undone here\./);
  assert.equal((await map()).shapes.find((x) => x.id === town.id).name, 'New town', 'the town is as it was');
  await c.call('place_pins', { pins: [{ wiki_page: 'Mira Vale', at: [10, 5], year: 409 }] });

  // Starting over keeps the canon town, pins and notes; undo brings the rest back.
  const before = (await map()).shapes.map((x) => x.id).sort();
  r = await c.call('grow_world', { start_over: true, seed: 3, land: 0.3, details: false });
  assert.ok(!r.error, r.text);
  assert.match(r.text, /^Grew \d+ lands? on the home world|^Grew \d+ lands? on/);
  m = await map();
  assert.ok(m.shapes.some((x) => x.id === town.id) && !m.shapes.some((x) => x.id === land.id));
  assert.ok(m.shapes.filter((x) => x.id !== town.id).every((x) => x.gen === 'world' && x.by === 'claude'));
  assert.equal(m.pins.length, 1);
  r = await c.call('undo_map_change', {});
  assert.ok(!r.error, r.text);
  assert.deepEqual((await map()).shapes.map((x) => x.id).sort(), before);

  // The poles are grown on their own: the rest of the map stays as it is.
  r = await c.call('grow_world', { poles: 'north', poles_reach: 12, seed: 5 });
  assert.ok(!r.error, r.text);
  const caps = (await map()).shapes.filter((x) => !before.includes(x.id));
  assert.ok(caps.length && caps.every((x) => x.kind === 'land' && x.gen === 'poles' && x.by === 'claude'), 'only land, over the pole');
  assert.ok(caps.every((x) => x.pts.every((p) => p[1] < 310 - 60 * 6.33)), 'all of it in the far north');
  assert.ok(before.every((id) => caps.every((x) => x.id !== id)) && (await map()).shapes.length === before.length + caps.length);
  assert.match((await c.call('grow_world', { poles: 'east' })).text, /poles is both, north or south/);
  r = await c.call('undo_map_change', {});
  assert.deepEqual((await map()).shapes.map((x) => x.id).sort(), before);

  // Points off the map, and lands drawn with draw_on_map, are turned away with a reason.
  r = await c.call('draw_on_map', { shapes: [{ kind: 'land', points: outline }] });
  assert.match(r.text, /draw land with draw_lands/);
  r = await c.call('draw_lands', { lands: [{ outline: [[0, 95], [10, 120], [20, 95]] }] });
  assert.match(r.text, /a latitude goes from -90 to 90/);

  // The map open in the app hears of each change, with what Claude did.
  const feed = await api('GET', '/api/map/changes?since=0');
  const said = feed.changes.filter((x) => x.by === 'claude').map((x) => x.note);
  assert.match(said[0], /^drew Varnhold, with /);
  assert.ok(said.includes('pinned Mira Vale'));
  assert.ok(said.some((x) => /^started the map of .+ over, and grew /.test(x)));
  assert.ok(feed.changes.some((x) => x.by === 'app'), 'the writer’s own change is theirs');
  assert.ok(c.lines.every((l) => JSON.parse(l).jsonrpc === '2.0'), 'nothing but messages on the way out');

  // When the Claude app lets go, it stops cleanly.
  assert.equal(await c.close(), 0, c.stderr());
  assert.equal(c.stderr(), '');
});

test('the connector starts the app itself when it isn’t running, and stops it again', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-alone-'));
  // a free port, and an app on another library just before it, which isn't to be used
  const other = await start({ port: 0, library: fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-other-')) });
  const c = connect(other.port, dir);
  t.after(async () => {
    await c.close();
    await other.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(other.library, { recursive: true, force: true });
  });
  await c.ask('initialize', { protocolVersion: '2025-06-18' });
  const r = await c.call('draw_on_map', { shapes: [{ kind: 'town', points: [[0, 0]], name: 'Alone' }] });
  assert.ok(!r.error, r.text);
  const port = Number(c.stderr().match(/Started the Writing Planning Tool at http:\/\/127\.0\.0\.1:(\d+)/)[1]);
  assert.ok(port > other.port && port < other.port + 20, 'beside the other app, not on it');
  assert.deepEqual((await (await fetch(other.url + '/api/map')).json()).shapes, [], 'the other library is left alone');
  const map = await (await fetch('http://127.0.0.1:' + port + '/api/map')).json();
  assert.deepEqual(map.shapes.map((x) => x.name), ['Alone']);
  assert.equal(await c.close(), 0);
  await assert.rejects(fetch('http://127.0.0.1:' + port + '/api/ping'), 'the app it started stops with it');
});

test('an app that was updated while it ran is read, but not drawn with, until it’s started again', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-stale-')), srv = await start({ port: 0, library: dir });
  // The app as it was before the update: the same answers, but nothing about being up to date.
  const old = require('node:http').createServer(async (req, res) => {
    const r = await fetch(srv.url + req.url, { method: req.method, headers: { 'x-wpt': '1' } }), body = await r.text();
    res.writeHead(r.status, { 'content-type': 'application/json' });
    res.end(req.url === '/api/ping' ? JSON.stringify(Object.assign(JSON.parse(body), { fresh: undefined })) : body);
  });
  await new Promise((resolve) => old.listen(0, '127.0.0.1', resolve));
  const c = connect(old.address().port, dir);
  t.after(async () => {
    await c.close();
    await new Promise((resolve) => old.close(resolve));
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await c.ask('initialize', { protocolVersion: '2025-06-18' });
  assert.ok(!(await c.call('look_at_map', {})).error, 'it can still be looked at');
  const r = await c.call('draw_lands', { lands: [{ outline: [[10, 10], [20, 10], [20, 18], [10, 18]] }] });
  assert.ok(r.error);
  assert.match(r.text, /^The Writing Planning Tool that’s running is an older copy, so nothing can be drawn on the map yet\. Ask the writer to start it again with “Start Writing Planning Tool”/);
  assert.equal((await (await fetch(srv.url + '/api/map')).json()).shapes.length, 0);
  assert.equal(await c.close(), 0);
  assert.doesNotMatch(c.stderr(), /Started the Writing Planning Tool/, 'no second app on the same library');
});

// A library folder of its own for a test, and connectors on it that are closed once it's done.
function place(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-' + name + '-')), open = [];
  t.after(async () => { for (const c of open) await c.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { dir, on: async (port, app) => { const c = connect(port, dir, app); open.push(c); await c.ask('initialize', { protocolVersion: '2025-06-18' }); return c; } };
}

test('countries, landmarks, and what stands in the middle of a town', async (t) => {
  const at = place(t, 'realms'), srv = await start({ port: 0, library: at.dir }), c = await at.on(srv.port);
  t.after(() => srv.close());
  const map = async () => (await (await fetch(srv.url + '/api/map')).json()).shapes, box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const ok = async (name, args) => { const r = await c.call(name, args); assert.ok(!r.error, r.text); return r.text; }, no = async (name, args, why) => { const r = await c.call(name, args); assert.ok(r.error, r.text); assert.match(r.text, why); };
  await ok('draw_lands', { lands: [{ outline: box(-60, -30, 60, 30), name: 'The Reaches', realistic: false }] });
  const text = await ok('draw_on_map', { shapes: [
    { kind: 'forest', points: box(-30, 0, 30, 24), name: 'The Farwoods' },
    { kind: 'country', points: box(-34, -4, 0, 26), name: 'Realm of the Queen', colour: 'violet' }, { kind: 'country', points: box(0, -4, 34, 26), name: 'The Heron Lands' },
    { kind: 'region', points: box(-20, -26, 20, -10), name: 'The Vale' },
    { kind: 'landmark', points: [[10, 10]], name: 'Oswin’s Cave' }, { kind: 'landmark', points: [[-10, 10]], name: 'Old Stones', landmark: 'shrine' },
    { kind: 'town', points: [[0, -20]], name: 'Hythe', centre: 'castle' }
  ] });
  assert.match(text, /^Drew 2 countries, a town, 2 landmarks, a region and a forest:/);
  const seen = await ok('look_at_map', {}), by = Object.fromEntries((await map()).map((x) => [x.name, x]));
  assert.deepEqual([by['Realm of the Queen'].tint, by['The Heron Lands'].tint, by['Old Stones'].mark, by['Oswin’s Cave'].mark, by.Hythe.mark], ['violet', null, 'shrine', null, 'castle']);
  assert.match(seen, /Countries \(2\):\n[^]*“Realm of the Queen” \(country \w+\): [^\n]*; colour: violet;/);
  assert.match(seen, /“The Heron Lands” \(country \w+\): [^\n]*; colour: (?!violet)\w+ \(automatic\);/);
  assert.match(seen, /“Oswin’s Cave” \(landmark \w+\): drawn as a cave, at \[10, 10\];/);
  assert.match(seen, /“Hythe” \(town \w+\): at \[0, -20\], about [\d.]+ across; a castle in the middle of it;/);

  // One made into another, by its kind; what it's called stays.
  await ok('change_on_map', { changes: [{ id: by['The Vale'].id, kind: 'country', colour: 'teal', ground: 'snow' }, { id: by.Hythe.id, kind: 'landmark' }, { id: by['Old Stones'].id, kind: 'town', centre: 'temple', size: 2 }, { id: by['The Heron Lands'].id, colour: 'red' }] });
  const now = Object.fromEntries((await map()).map((x) => [x.name, x]));
  assert.deepEqual([now['The Vale'].kind, now['The Vale'].tint, now['The Vale'].terrain, now.Hythe.kind, now.Hythe.mark, now['Old Stones'].kind, now['Old Stones'].mark, now['The Heron Lands'].tint], ['country', 'teal', 'snow', 'landmark', 'castle', 'town', 'temple', 'red']);
  await ok('undo_map_change');
  assert.deepEqual((await map()).map(({ changed, ...x }) => x), Object.values(by).map(({ changed, ...x }) => x));

  // A town's street map: its districts and buildings are named, and a landmark couldn't keep them.
  const street = async (o) => { const r = await fetch(srv.url + '/api/map/shapes', { method: 'POST', headers: { 'X-WPT': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ level: 'city', town: by.Hythe.id, ...o }) }); assert.equal(r.status, 200); };
  await street({ kind: 'district', name: 'Highgate', pts: by.Hythe.pts });
  await street({ kind: 'building', name: 'Halden Academy', pts: ring(500, 380, 1) });
  assert.match(await ok('look_at_map', { picture: false }), /“Hythe” \(town [^\n]*; districts on its street map: “Highgate”; buildings on its street map: “Halden Academy”/);
  await no('change_on_map', { changes: [{ id: by.Hythe.id, kind: 'landmark' }] }, /“Hythe” \(\w+\) has a street map, which a landmark can’t keep/);
  await no('change_on_map', { changes: [{ id: by['The Vale'].id, kind: 'city' }] }, /can be made into one another, and so can a region and a country, but not a region into a city/);
  await no('draw_on_map', { shapes: [{ kind: 'region', points: box(0, 0, 9, 9), colour: 'red' }] }, /only a country has a colour/);
  await no('draw_on_map', { shapes: [{ kind: 'landmark', points: [[0, 0]], landmark: 'cheese' }] }, /a landmark is one of ruins, castle/);
  await no('draw_on_map', { shapes: [{ kind: 'landmark', points: [[0, 0]], centre: 'castle' }] }, /centre goes with a town or a city only/);
});

test('what the writer makes canon all at once, Claude can’t change, erase, undo or grow over', async (t) => {
  const at = place(t, 'canon'), srv = await start({ port: 0, library: at.dir }), c = await at.on(srv.port);
  t.after(() => srv.close());
  const map = async () => (await (await fetch(srv.url + '/api/map')).json()).shapes, box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const canon = async (ids, on) => { const r = await fetch(srv.url + '/api/map/canon', { method: 'POST', headers: { 'X-WPT': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, canon: on }) }); assert.equal(r.status, 200); };
  let r = await c.call('draw_lands', { lands: [{ outline: box(-60, -30, 60, 30), name: 'The Reaches', realistic: false }] });
  assert.ok(!r.error, r.text);
  r = await c.call('draw_on_map', { shapes: [{ kind: 'forest', points: box(-30, 0, 30, 24), name: 'The Farwoods' }, { kind: 'town', points: [[0, -20]], name: 'Hythe' }] });
  assert.ok(!r.error, r.text);
  const ids = (await map()).map((x) => x.id);
  assert.equal(ids.length, 3);

  await canon(ids, true);
  const settled = await map();
  for (const [tool, args] of [['erase_from_map', { ids: [ids[0]] }], ['change_on_map', { changes: [{ id: ids[2], name: 'Elsewhere' }] }]]) {
    r = await c.call(tool, args);
    assert.ok(r.error, tool);
    assert.match(r.text, /is canon on the map: only the writer can change or erase it/);
  }
  r = await c.call('undo_map_change');
  assert.ok(r.error);
  assert.match(r.text, /^The writer has changed what that did since/);
  r = await c.call('grow_world', { start_over: true, seed: 3, land: 0.3, details: false });
  assert.ok(!r.error, r.text);
  assert.deepEqual((await map()).filter((x) => ids.includes(x.id)), settled, 'all of it is as it was');
  assert.match((await c.call('look_at_map', { picture: false })).text, /“The Reaches” \(land \w+\):[^\n]*CANON \(only the writer can change it\)/);

  // Drafts again, they're Claude's to change too.
  await canon(ids, false);
  r = await c.call('erase_from_map', { ids: [ids[2]] });
  assert.ok(!r.error, r.text);
});

test('Claude can say what a forest is made of, and is told what grows there', async (t) => {
  const at = place(t, 'woods'), srv = await start({ port: 0, library: at.dir }), c = await at.on(srv.port);
  t.after(() => srv.close());
  const map = async () => Object.fromEntries((await (await fetch(srv.url + '/api/map')).json()).shapes.map((x) => [x.name, x])), box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const ok = async (name, args) => { const r = await c.call(name, args); assert.ok(!r.error, r.text); return r.text; }, no = async (name, args, why) => { const r = await c.call(name, args); assert.ok(r.error, r.text); assert.match(r.text, why); };
  await ok('draw_lands', { lands: [{ outline: box(-70, -40, 70, 40), name: 'The Reaches', realistic: false }] });
  await ok('draw_on_map', { shapes: [
    { kind: 'forest', points: box(-60, -30, -22, 30), name: 'The Farwoods', trees: 'autumn' }, { kind: 'forest', points: box(-18, -30, 18, 30), name: 'The Willow Woods' }, { kind: 'forest', points: box(24, -30, 60, 30), name: 'Eastholt' }
  ] });
  const by = await map(), seen = await ok('look_at_map', { picture: false });
  assert.deepEqual([by['The Farwoods'].trees, by['The Willow Woods'].trees, by.Eastholt.trees], ['autumn', null, null]);
  assert.match(seen, /“The Farwoods” \(forest \w+\): [^\n]*; trees: autumn leaves\b(?! \()/);
  assert.match(seen, /“The Willow Woods” \(forest \w+\): [^\n]*; trees: willow \(from its name\)/);
  assert.match(seen, /“Eastholt” \(forest \w+\): [^\n]*; trees \(left to the climate\): \w+ \d+%/);
  await ok('change_on_map', { changes: [{ id: by['The Farwoods'].id, trees: null }, { id: by.Eastholt.id, trees: 'mushroom' }] });
  const now = await map();
  assert.deepEqual([now['The Farwoods'].trees, now.Eastholt.trees], [null, 'mushroom']);
  await no('draw_on_map', { shapes: [{ kind: 'marsh', points: box(0, 0, 9, 9), trees: 'willow' }] }, /trees go with a forest only/);
  await no('change_on_map', { changes: [{ id: by.Eastholt.id, trees: 'plastic' }] }, /the trees are one of oak, beech/);
  // The app checks it too, and a forest made into something else has none.
  const patch = (id, body) => fetch(srv.url + '/api/map/shapes/' + id, { method: 'PATCH', headers: { 'X-WPT': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const bad = await patch(by.Eastholt.id, { trees: 'plastic' });
  assert.deepEqual([bad.status, (await bad.json()).error], [400, 'That is not a kind of tree the map knows.']);
  const r = await fetch(srv.url + '/api/map/swap', { method: 'POST', headers: { 'X-WPT': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ world: 'home', remove: [now.Eastholt.id], add: [{ ...now.Eastholt, kind: 'marsh' }] }) });
  assert.deepEqual([r.status, (await map()).Eastholt.kind, (await map()).Eastholt.trees], [200, 'marsh', null]);
});

test('two connectors started at once share one app, and one of their own gives way to the writer’s', async (t) => {
  const other = await start({ port: 0, library: fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-other-')) }), at = place(t, 'two'), [a, b] = await Promise.all([at.on(other.port), at.on(other.port)]);
  t.after(async () => { await other.close(); fs.rmSync(other.library, { recursive: true, force: true }); });
  const town = (name, x) => ({ shapes: [{ kind: 'town', points: [[x, 0]], name }] });
  const both = await Promise.all([a.call('draw_on_map', town('One', 0)), b.call('draw_on_map', town('Two', 20))]);
  assert.ok(both.every((r) => !r.error), JSON.stringify(both));
  const started = [a, b].map((c) => (/Started the Writing Planning Tool at (http:\/\/127\.0\.0\.1:\d+)/.exec(c.stderr()) || [])[1]).filter(Boolean);
  assert.equal(started.length, 1, 'only one of them started it');
  const names = async (url) => (await (await fetch(url + '/api/map')).json()).shapes.map((x) => x.name).sort();
  assert.deepEqual(await names(started[0]), ['One', 'Two']);
  // Then the app itself starts, on the port before.
  await other.close();
  const app = await start({ port: other.port, library: at.dir });
  t.after(() => app.close());
  for (const [i, c] of [a, b].entries()) assert.ok(!(await c.call('draw_on_map', town('Three' + i, 40 + i * 9))).error);
  const said = async () => (await (await fetch(app.url + '/api/map/changes?since=0')).json()).changes;
  if (!(await said()).length || (await said()).length < 2) for (const [i, c] of [a, b].entries()) await c.call('draw_on_map', town('Four' + i, 60 + i * 9));
  assert.ok((await said()).some((x) => x.note === 'drew a town: Three0' || x.note === 'drew a town: Three1'), 'they draw through the app, so its open map shows it');
  await assert.rejects(fetch(started[0] + '/api/ping'), 'and the one they started has stopped');
});

test('a connector goes on with the app’s new files by itself', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-app-')), app = path.join(tmp, 'app');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.cpSync(path.join(__dirname, '..'), app, { recursive: true, filter: (f) => !f.endsWith('tests') });
  fs.copyFileSync(path.join(__dirname, '..', '..', 'package.json'), path.join(tmp, 'package.json'));
  const file = path.join(app, 'connector.js'), was = fs.readFileSync(file, 'utf8'), srv0 = await start({ port: 0, library: fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-other-')) });
  t.after(async () => { await srv0.close(); fs.rmSync(srv0.library, { recursive: true, force: true }); });
  const c = await place(t, 'fresh').on(srv0.port, app), titles = async () => (await c.ask('tools/list')).result.tools.map((x) => x.title);
  assert.ok((await titles()).includes('Look at the map'));
  assert.ok(!(await c.call('draw_on_map', { shapes: [{ kind: 'town', points: [[0, 0]], name: 'Hythe' }] })).error);
  fs.writeFileSync(file, was.replace("title: 'Look at the map'", "title: 'See the map'"));
  assert.ok((await titles()).includes('See the map'));
  assert.ok(c.lines.some((l) => JSON.parse(l).method === 'notifications/tools/list_changed'), 'the Claude app is told');
  // It has what it needs of the one before: the app it started, and what can be undone.
  assert.match((await c.call('look_at_map', { picture: false })).text, /“Hythe”/);
  assert.ok(!(await c.call('undo_map_change')).error);
  assert.doesNotMatch((await c.call('look_at_map', { picture: false })).text, /“Hythe”/);
  assert.equal(c.stderr().match(/Started the Writing Planning Tool/g).length, 1);
  // New files that can't be run are left alone.
  fs.writeFileSync(file, was + '\nthis isn’t code');
  assert.ok((await titles()).includes('See the map'));
  assert.match(c.stderr(), /the new version can’t be run/);
  fs.writeFileSync(file, was);
  assert.ok((await titles()).includes('Look at the map'));
  assert.equal(await c.close(), 0);
});

test('Claude can say who lives in a town and what’s happened to it, and is told', async (t) => {
  const at = place(t, 'folk'), srv = await start({ port: 0, library: at.dir }), c = await at.on(srv.port);
  t.after(() => srv.close());
  const post = async (url, body) => { const r = await fetch(srv.url + url, { method: 'POST', headers: { 'X-WPT': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); assert.equal(r.status, 200); return r.json(); };
  const map = async () => (await (await fetch(srv.url + '/api/map')).json()).shapes, box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const ok = async (name, args) => { const r = await c.call(name, args); assert.ok(!r.error, r.text); return r.text; }, no = async (name, args, why) => { const r = await c.call(name, args); assert.ok(r.error, r.text); assert.match(r.text, why); };
  const { page: reed } = await post('/api/wiki', { title: 'Reedfolk', category: 'races', aliases: ['Marsh people'] });
  await post('/api/wiki', { title: 'Mira Vale', category: 'people', facts: [{ label: 'Race', value: 'Reedfolk' }] });
  await ok('draw_lands', { lands: [{ outline: box(-60, -30, 60, 30), name: 'The Reaches', realistic: false }] });
  const text = await ok('draw_on_map', { shapes: [
    { kind: 'town', points: [[0, -10]], name: 'Hythe', population: 2400, races: [{ race: 'marsh people', percent: 60 }, { race: 'Tallfolk', percent: 15 }], happened: [{ what: 'flood', how_much: 1, from_year: 700, until_year: 702 }, { what: 'festival' }] },
    { kind: 'waterway', points: [[-40, 0], [-20, 4], [10, -4]], name: 'The Long Cut' }, { kind: 'tunnel', points: [[20, 10], [30, 14]] }, { kind: 'shipping', points: [[-70, -20], [-66, 20]], name: 'The Salt Run' }
  ] });
  assert.match(text, /^Drew a town, a waterway, a tunnel and a shipping lane:/);
  assert.match(text, /“Hythe” [^\n]*; 2,400 people \(60% Reedfolk, 15% Tallfolk, 25% others\); what’s happened to it: flooded? \(a little, 700 to 702: about [\d,]+ people\), festival \(greatly: about [\d,]+ people\);/i);
  const hythe = (await map()).find((x) => x.name === 'Hythe');
  assert.deepEqual(hythe.people, { count: 2400, races: [{ page: reed.id, name: 'Reedfolk', part: 60 }, { page: null, name: 'Tallfolk', part: 15 }] }, 'a race is known by any of its names');
  assert.match(await ok('read_wiki_page', { title: 'Reedfolk' }), /## Where they live \(in ordinary times\)\n- Hythe: 60% of its people, about 1,400\n\n## Characters of this race\nMira Vale\./);
  // What's said replaces what was there, and only that.
  await ok('change_on_map', { changes: [{ id: hythe.id, happened: [{ what: 'war', how_much: 3 }], sewers: true }] });
  const now = (await map()).find((x) => x.name === 'Hythe');
  assert.deepEqual([now.people, now.mods, now.sewers], [hythe.people, [{ id: 'war', much: 3, from: null, until: null }], true]);
  await ok('change_on_map', { changes: [{ id: now.id, population: null, races: null, happened: null, sewers: null }] });
  assert.match(await ok('look_at_map', { picture: false }), /“Hythe” \(town [^\n]*; about [\d,]+ people, going by its size; drawn by you/);
  const id = (await map()).find((x) => x.name === 'Hythe').id, cut = (await map()).find((x) => x.name === 'The Long Cut').id;
  for (const [change, why] of [[{ id, races: [{ race: 'A', percent: 70 }, { race: 'B', percent: 40 }] }, /more than 100 percent/], [{ id, happened: [{ what: 'locusts' }] }, /one of war, siege/], [{ id, happened: [{ what: 'war', from_year: 9, until_year: 3 }] }, /first year comes before the last/], [{ id, population: -3 }, /a whole number/], [{ id: cut, population: 40 }, /goes with a town or a city only/]]) await no('change_on_map', { changes: [change] }, why);
});
