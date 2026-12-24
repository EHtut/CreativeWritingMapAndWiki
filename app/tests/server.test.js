// Tests for app/server.js and app/library.js, against a throwaway library folder.
// Run with: npm test (or node --test "app/tests/*.test.js")
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const http = require('node:http');
const { start } = require('../server.js');
const { MAP_VERSION } = require('../library.js');

let srv, dir;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-test-'));
  srv = await start({ port: 0, library: dir });
});
after(async () => {
  await srv.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function api(method, url, body, headers = {}) {
  const opts = { method, headers: { ...headers } };
  if (method !== 'GET' && !('x-wpt' in headers)) opts.headers['x-wpt'] = '1';
  for (const k of Object.keys(opts.headers)) if (opts.headers[k] === undefined) delete opts.headers[k];
  if (body !== undefined) {
    if (Buffer.isBuffer(body)) opts.body = body;
    else { opts.body = JSON.stringify(body); opts.headers['content-type'] = 'application/json'; }
  }
  const r = await fetch(srv.url + url, opts);
  const type = r.headers.get('content-type') || '';
  return { status: r.status, headers: r.headers, body: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}

function rawRequest(options, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: srv.port, ...options }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(body);
  });
}

const ls = (...p) => fs.readdirSync(path.join(dir, ...p)).sort();
const part = { name: 'Part One', title: 'The Burning' };
const sample = {
  books: [{
    title: 'The Ember Road',
    number: 1,
    chapters: [
      { kind: 'prologue', number: null, title: '', text: 'Smoke over Thornwick.', part: null },
      { kind: 'chapter', number: 1, title: 'Salt and Ash', text: 'Mira ran.\n\n* * *\n\nOren followed her down to the docks.', part },
      { kind: 'chapter', number: 2, title: '', text: 'The tide turned.', part }
    ],
    sources: [{ path: 'Books/Ember Road.txt', text: 'Prologue\n\nSmoke over Thornwick.\n\nChapter 1: Salt and Ash\n\nMira ran.' }]
  }]
};

test('the library, from import to trash', async (t) => {
  let id, chapters;

  await t.test('starts empty', async () => {
    const r = await api('GET', '/api/library');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { series: '', books: [], problems: [] });
  });

  await t.test('imports a book as plain files, keeping the original', async () => {
    const r = await api('POST', '/api/import', sample);
    assert.equal(r.status, 200);
    id = r.body.books[0].id;
    assert.equal(r.body.books[0].folder, '01 The Ember Road');
    assert.deepEqual(ls('books', '01 The Ember Road'), ['book.json', 'chapters']);
    assert.deepEqual(ls('books', '01 The Ember Road', 'chapters'), ['001 Prologue.txt', '002 Chapter 1 - Salt and Ash.txt', '003 Chapter 2.txt']);
    assert.equal(fs.readFileSync(path.join(dir, 'books', '01 The Ember Road', 'chapters', '002 Chapter 1 - Salt and Ash.txt'), 'utf8'),
      'Mira ran.\n\n* * *\n\nOren followed her down to the docks.\n');
    const batch = ls('originals')[0];
    assert.equal(fs.readFileSync(path.join(dir, 'originals', batch, 'Books', 'Ember Road.txt'), 'utf8'), sample.books[0].sources[0].text);
    const book = JSON.parse(fs.readFileSync(path.join(dir, 'books', '01 The Ember Road', 'book.json'), 'utf8'));
    assert.equal(book.parts.length, 1);
    assert.equal(book.chapters[1].part, book.parts[0].id);
    assert.equal(book.chapters[0].part, null);
  });

  await t.test('lists the book with counts worked out from the files', async () => {
    const r = await api('GET', '/api/library');
    const b = r.body.books[0];
    assert.deepEqual([b.title, b.number, b.chapterCount, b.words, b.scenes, b.cover], ['The Ember Road', 1, 3, 15, 4, null]);
    assert.deepEqual(b.statusCounts, { written: 3 });
  });

  await t.test('reads a chapter with its neighbours and part', async () => {
    const book = (await api('GET', '/api/books/' + id)).body;
    chapters = book.chapters;
    assert.deepEqual(chapters.map((c) => c.label), ['Prologue', 'Chapter 1', 'Chapter 2']);
    const r = await api('GET', `/api/books/${id}/chapters/${chapters[1].id}`);
    assert.equal(r.body.text, 'Mira ran.\n\n* * *\n\nOren followed her down to the docks.\n');
    assert.equal(r.body.prev.label, 'Prologue');
    assert.equal(r.body.next.label, 'Chapter 2');
    assert.equal(r.body.part.name, 'Part One');
    assert.equal(r.body.chapter.scenes, 2);
  });

  await t.test('renaming a chapter renames its file and keeps the old book.json', async () => {
    const r = await api('PATCH', `/api/books/${id}/chapters/${chapters[1].id}`, { title: 'Salt and Fire' });
    assert.equal(r.status, 200);
    assert.equal(r.body.title, 'Salt and Fire');
    assert.ok(ls('books', '01 The Ember Road', 'chapters').includes('002 Chapter 1 - Salt and Fire.txt'));
    assert.equal(ls('history', id).filter((n) => n.endsWith('book.json')).length, 1);
    const again = await api('GET', `/api/books/${id}/chapters/${chapters[1].id}`);
    assert.ok(again.body.text.startsWith('Mira ran.'));
  });

  await t.test('chapter status changes', async () => {
    const r = await api('PATCH', `/api/books/${id}/chapters/${chapters[2].id}`, { status: 'needs-proofreading' });
    assert.equal(r.body.status, 'needs-proofreading');
    const lib = await api('GET', '/api/library');
    assert.deepEqual(lib.body.books[0].statusCounts, { written: 2, 'needs-proofreading': 1 });
    const bad = await api('PATCH', `/api/books/${id}/chapters/${chapters[2].id}`, { status: 'finished-ish' });
    assert.equal(bad.status, 400);
  });

  await t.test('renaming a book renames its folder', async () => {
    const r = await api('PATCH', '/api/books/' + id, { title: 'Ember Road', number: 1 });
    assert.equal(r.status, 200);
    assert.equal(r.body.folder, '01 Ember Road');
    assert.ok(ls('books').includes('01 Ember Road'));
    const bad = await api('PATCH', '/api/books/' + id, { title: '   ' });
    assert.equal(bad.status, 400);
  });

  await t.test('covers can be added, read back and removed', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
    const put = await api('PUT', `/api/books/${id}/cover`, png, { 'content-type': 'image/png' });
    assert.equal(put.status, 200);
    assert.match(put.body.cover, new RegExp(`^/api/books/${id}/cover\\?v=\\d+$`));
    const got = await api('GET', `/api/books/${id}/cover`);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.deepEqual(got.body, png);
    const wrong = await api('PUT', `/api/books/${id}/cover`, Buffer.from('hello'), { 'content-type': 'text/plain' });
    assert.equal(wrong.status, 400);
    const del = await api('DELETE', `/api/books/${id}/cover`);
    assert.equal(del.body.cover, null);
    assert.ok(ls('history', id).some((n) => n.endsWith('cover.png')));
  });

  await t.test('spots names', async () => {
    const r = await api('GET', `/api/books/${id}/names`);
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body.names));
  });

  await t.test('the series name is saved in library.json', async () => {
    await api('PATCH', '/api/library', { series: 'The Ember Reaches' });
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'library.json'), 'utf8')).series, 'The Ember Reaches');
  });

  await t.test('removing a book moves it to the trash folder', async () => {
    const r = await api('POST', `/api/books/${id}/trash`);
    assert.equal(r.status, 200);
    assert.match(r.body.trashedTo, /^trash[\\/].+ 01 Ember Road$/);
    assert.deepEqual((await api('GET', '/api/library')).body.books, []);
    assert.equal((await api('GET', '/api/books/' + id)).status, 404);
  });
});

test('a damaged book.json is reported, not fatal', async () => {
  const bad = path.join(dir, 'books', 'Broken book');
  fs.mkdirSync(bad, { recursive: true });
  fs.writeFileSync(path.join(bad, 'book.json'), '{ not json');
  const r = await api('GET', '/api/library');
  assert.equal(r.status, 200);
  assert.equal(r.body.problems[0].folder, 'Broken book');
  fs.rmSync(bad, { recursive: true, force: true });
});

test('bad imports are refused with a reason', async () => {
  const none = await api('POST', '/api/import', { books: [] });
  assert.equal(none.status, 400);
  assert.match(none.body.error, /between 1 and 50 books/);
  const noTitle = await api('POST', '/api/import', { books: [{ title: '', chapters: [{ kind: 'chapter', text: 'x' }] }] });
  assert.equal(noTitle.status, 400);
  const badJson = await fetch(srv.url + '/api/import', { method: 'POST', headers: { 'x-wpt': '1', 'content-type': 'application/json' }, body: '{' });
  assert.equal(badJson.status, 400);
});

test('only this app on this computer can make changes', async () => {
  assert.equal(await rawRequest({ method: 'GET', path: '/api/library', headers: { host: 'example.com' } }), 421);
  const noHeader = await api('POST', '/api/import', sample, { 'x-wpt': undefined });
  assert.equal(noHeader.status, 403);
  const otherSite = await api('PATCH', '/api/library', { series: 'x' }, { origin: 'http://example.com' });
  assert.equal(otherSite.status, 403);
});

test('serves the app pages and nothing else', async () => {
  const home = await api('GET', '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await api('GET', '/parser.js')).status, 200);
  assert.equal(await rawRequest({ method: 'GET', path: '/../server.js' }), 404);
  assert.equal(await rawRequest({ method: 'GET', path: '/%2e%2e/library.js' }), 404);
  assert.equal((await api('GET', '/api/nothing')).status, 404);
});

test('planning, from a planned book to written chapters', async (t) => {
  let bookId, pact, debt, letters, chapters;
  const plan = () => JSON.parse(fs.readFileSync(path.join(dir, 'planning.json'), 'utf8'));

  await t.test('a book can be planned before it is written', async () => {
    const r = await api('POST', '/api/books', { title: 'Ashfen', number: 2 });
    assert.equal(r.status, 200);
    bookId = r.body.id;
    assert.deepEqual([r.body.title, r.body.number, r.body.chapters.length, r.body.folder], ['Ashfen', 2, 0, '02 Ashfen']);
    assert.deepEqual(ls('books', '02 Ashfen'), ['book.json', 'chapters']);
    assert.equal((await api('POST', '/api/books', { title: '  ' })).status, 400);
    const p = await api('GET', '/api/planning');
    assert.deepEqual([p.body.ideas, p.body.scenes, p.body.threads], [[], [], []]);
    assert.deepEqual(p.body.books.map((b) => [b.title, b.chapters.length]), [['Ashfen', 0]]);
  });

  await t.test('threads get their own colours', async () => {
    pact = (await api('POST', '/api/planning/threads', { name: 'The Ember Pact' })).body.item;
    debt = (await api('POST', '/api/planning/threads', { name: 'Oren’s debt', note: 'Who he owes.' })).body.item;
    assert.deepEqual([pact.colour, debt.colour, debt.note, debt.marks], ['red', 'blue', 'Who he owes.', []]);
    assert.equal((await api('POST', '/api/planning/threads', { name: 'x', colour: 'plaid' })).status, 400);
    const r = await api('PATCH', '/api/planning/threads/' + debt.id, { colour: 'gilt', resolved: true });
    assert.deepEqual([r.body.item.colour, r.body.item.resolved], ['gilt', true]);
  });

  await t.test('ideas stay in pencil until made canon', async () => {
    const r = await api('POST', '/api/planning/ideas', { text: 'What if Mira is the king’s daughter?', book: bookId });
    assert.equal(r.status, 200);
    const idea = r.body.item;
    assert.deepEqual([idea.state, idea.book, idea.decided, idea.note], ['open', bookId, null, '']);
    assert.equal((await api('POST', '/api/planning/ideas', { text: 'x', book: 'abcdef1234' })).status, 404);
    assert.equal((await api('POST', '/api/planning/ideas', { text: '   ' })).status, 400);
    const canon = await api('PATCH', '/api/planning/ideas/' + idea.id, { state: 'canon' });
    assert.equal(canon.body.item.state, 'canon');
    assert.ok(canon.body.item.decided);
    assert.equal((await api('PATCH', '/api/planning/ideas/' + idea.id, { state: 'maybe' })).status, 400);
    const series = await api('POST', '/api/planning/ideas', { text: 'A second school of emberbinding', note: 'Check the rain rule.' });
    assert.equal(series.body.item.book, null);
    const del = await api('DELETE', '/api/planning/ideas/' + series.body.item.id);
    assert.deepEqual(del.body.ideas.map((i) => i.text), ['What if Mira is the king’s daughter?']);
    assert.equal((await api('DELETE', '/api/planning/ideas/' + series.body.item.id)).status, 404);
  });

  await t.test('scene cards keep to chapter order, and can be moved', async () => {
    const a = await api('POST', '/api/planning/scenes', { title: 'Letters from Saltmere', book: bookId, chapter: 2, pov: 'Mira', threads: [pact.id, 'ffffffffff'] });
    assert.equal(a.status, 200);
    letters = a.body.item;
    assert.deepEqual(letters.threads, [pact.id]);
    const b = await api('POST', '/api/planning/scenes', { title: 'The debt comes due', book: bookId, chapter: 1, threads: [debt.id] });
    assert.deepEqual(b.body.scenes.map((s) => s.title), ['The debt comes due', 'Letters from Saltmere']);
    const moved = await api('POST', `/api/planning/scenes/${b.body.item.id}/move`, { by: 1 });
    assert.deepEqual(moved.body.scenes.map((s) => s.title), ['Letters from Saltmere', 'The debt comes due']);
    assert.equal((await api('POST', `/api/planning/scenes/${b.body.item.id}/move`, { by: 3 })).status, 400);
    assert.equal((await api('POST', '/api/planning/scenes', { title: 'No book' })).status, 400);
    const later = await api('POST', '/api/planning/scenes', { title: 'Back to the fens', book: bookId, chapter: 9, threads: [pact.id] });
    assert.equal(later.body.scenes.length, 3);
  });

  await t.test('chapters can be added to a book that is already on the shelf', async () => {
    const add = (title, n) => ({ kind: 'chapter', number: n, title, text: 'Text of chapter ' + n + '.', part: null });
    const r = await api('POST', '/api/import', { books: [{ into: bookId, chapters: [add('Saltmere', 1), add('The Debt', 2)], sources: [{ path: 'Ashfen 1-2.txt', text: 'Chapter 1' }] }] });
    assert.equal(r.status, 200);
    assert.equal(r.body.books[0].added, 2);
    let b = (await api('GET', '/api/books/' + bookId)).body;
    assert.deepEqual(b.chapters.map((c) => c.label), ['Chapter 1', 'Chapter 2']);
    assert.ok(b.imported);
    assert.deepEqual(b.sources, ['Ashfen 1-2.txt']);
    const again = await api('POST', '/api/import', { books: [{ into: bookId, title: '', chapters: [add('', 3)] }] });
    assert.equal(again.status, 200);
    b = (await api('GET', '/api/books/' + bookId)).body;
    chapters = b.chapters;
    assert.deepEqual(chapters.map((c) => c.label), ['Chapter 1', 'Chapter 2', 'Chapter 3']);
    assert.equal(b.added.length, 1);
    assert.equal(b.added[0].chapters, 1);
    assert.deepEqual(ls('books', '02 Ashfen', 'chapters'), ['001 Chapter 1 - Saltmere.txt', '002 Chapter 2 - The Debt.txt', '003 Chapter 3.txt']);
    assert.equal((await api('POST', '/api/import', { books: [{ into: 'abcdef1234', chapters: [add('', 1)] }] })).status, 404);
  });

  await t.test('a card marked written puts its threads on the ledger', async () => {
    const r = await api('PATCH', '/api/planning/scenes/' + letters.id, { done: true });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.placed, { chapter: chapters[1].id, label: 'Chapter 2' });
    assert.ok(r.body.item.done);
    assert.deepEqual(r.body.threads.find((x) => x.id === pact.id).marks, [chapters[1].id]);
    const nine = r.body.scenes.find((s) => s.chapter === 9);
    const n = await api('PATCH', '/api/planning/scenes/' + nine.id, { done: true });
    assert.equal(n.body.placed, null);
    const back = await api('PATCH', '/api/planning/scenes/' + nine.id, { done: false, title: 'Back to the fens, at last' });
    assert.deepEqual([back.body.item.done, back.body.item.title], [null, 'Back to the fens, at last']);
  });

  await t.test('chapters can be marked by hand', async () => {
    const on = await api('POST', `/api/planning/threads/${debt.id}/marks`, { book: bookId, chapter: chapters[0].id, on: true });
    assert.deepEqual(on.body.item.marks, [chapters[0].id]);
    const off = await api('POST', `/api/planning/threads/${debt.id}/marks`, { book: bookId, chapter: chapters[0].id, on: false });
    assert.deepEqual(off.body.item.marks, []);
    assert.equal((await api('POST', `/api/planning/threads/${debt.id}/marks`, { book: bookId, chapter: 'abcdef1234', on: true })).status, 404);
    assert.equal((await api('POST', `/api/planning/threads/${debt.id}/marks`, { book: bookId, chapter: chapters[0].id })).status, 400);
  });

  await t.test('deleting a thread takes it off every card', async () => {
    const r = await api('DELETE', '/api/planning/threads/' + pact.id);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.threads.map((x) => x.name), ['Oren’s debt']);
    assert.ok(r.body.scenes.every((s) => !s.threads.includes(pact.id)));
  });

  await t.test('the plan is a plain file, with earlier copies kept', async () => {
    const p = plan();
    assert.equal(p.version, 1);
    assert.deepEqual([p.ideas.length, p.scenes.length, p.threads.length], [1, 3, 1]);
    assert.ok(ls('history', 'planning').length > 5);
  });

  await t.test('a damaged plan is never saved over', async () => {
    const file = path.join(dir, 'planning.json');
    fs.writeFileSync(file, '{ "ideas": [');
    const r = await api('GET', '/api/planning');
    assert.equal(r.status, 500);
    assert.match(r.body.error, /planning\.json .*could not be read/);
    assert.equal((await api('POST', '/api/planning/ideas', { text: 'Anything' })).status, 500);
    assert.equal(fs.readFileSync(file, 'utf8'), '{ "ideas": [');
    fs.rmSync(file);
    assert.equal((await api('GET', '/api/planning')).status, 200);
  });
});

test('the wiki, from a first page to the trash', async (t) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const wikiFile = (...p) => JSON.parse(fs.readFileSync(path.join(dir, 'wiki', ...p), 'utf8'));
  let mira, thorn, bookId;

  await t.test('starts empty, with the books for its timelines', async () => {
    const r = await api('GET', '/api/wiki');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.pages, []);
    assert.ok(r.body.books.some((b) => b.title === 'Ashfen'));
  });

  await t.test('a new page starts with the facts its category suggests', async () => {
    const r = await api('POST', '/api/wiki', { title: '  Mira   Vale ', category: 'people' });
    assert.equal(r.status, 200);
    mira = r.body.page;
    assert.equal(mira.title, 'Mira Vale');
    assert.equal(mira.status, 'canon');
    assert.equal(mira.lastChange, 'New page');
    assert.deepEqual(mira.facts.map((f) => f.label), ['Born', 'Race', 'Status', 'Eyes', 'Hair', 'Magic', 'Faction']);
    assert.deepEqual(ls('wiki', 'People'), ['Mira Vale.json']);
    assert.equal(wikiFile('People', 'Mira Vale.json').id, mira.id);
    assert.equal((await api('POST', '/api/wiki', { title: 'mira vale', category: 'people' })).status, 409);
    assert.equal((await api('POST', '/api/wiki', { title: 'Saltmere', category: 'towns' })).status, 400);
    assert.equal((await api('POST', '/api/wiki', { title: ' ', category: 'places' })).status, 400);
    assert.equal((await api('POST', '/api/wiki', { title: 'Sneaky', category: 'places' }, { 'x-wpt': undefined })).status, 403);
    thorn = (await api('POST', '/api/wiki', { title: 'Thornwick', category: 'lore', status: 'draft' })).body.page;
    assert.deepEqual([thorn.status, thorn.facts], ['draft', []]);
  });

  await t.test('an edit can keep a retcon note, and an old version of the page', async () => {
    const facts = [{ label: 'Eyes', value: 'green' }, { label: 'Born', value: '3A 389, [[Thornwick]]' }];
    let r = await api('PATCH', '/api/wiki/' + mira.id, { facts, body: 'An emberbinder from [[Thornwick]].', aliases: ['Mira', 'mira', ' '] });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.page.aliases, ['Mira']);
    assert.equal(r.body.page.lastChange, 'Facts changed: eyes and born, text changed, other names changed');
    const base = r.body.page.changed;
    r = await api('PATCH', '/api/wiki/' + mira.id, { base, facts: [{ label: 'Eyes', value: 'grey' }, facts[1]], retcons: [{ fact: 'Eyes', why: 'Matches her mother’s line.' }] });
    assert.equal(r.status, 200);
    const e = r.body.page.errata;
    assert.deepEqual([e.length, e[0].fact, e[0].was, e[0].now, e[0].why], [1, 'Eyes', 'green', 'grey', 'Matches her mother’s line.']);
    assert.equal(r.body.page.lastChange, 'Eyes retconned');
    mira = r.body.page;
    const stale = await api('PATCH', '/api/wiki/' + mira.id, { base, body: 'Overwritten?' });
    assert.equal(stale.status, 409);
    assert.match(stale.body.error, /changed after you started editing/);
    const same = await api('PATCH', '/api/wiki/' + mira.id, { body: mira.body });
    assert.equal(same.body.unchanged, true);
    const info = await api('GET', '/api/wiki/' + mira.id);
    assert.equal(info.body.versions, 3);
    assert.equal(ls('history', 'wiki', mira.id).length, 2);
  });

  await t.test('renaming and moving a page renames and moves its file', async () => {
    let r = await api('PATCH', '/api/wiki/' + thorn.id, { category: 'places', title: 'Thornwick Town', keepOldTitle: true });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.page.aliases, ['Thornwick']);
    assert.deepEqual(ls('wiki', 'Places'), ['Thornwick Town.json']);
    assert.deepEqual(ls('wiki', 'Lore'), []);
    r = await api('PATCH', '/api/wiki/' + thorn.id, { title: 'Thornwick', aliases: [] });
    assert.deepEqual(ls('wiki', 'Places'), ['Thornwick.json']);
    thorn = r.body.page;
    assert.equal((await api('PATCH', '/api/wiki/' + thorn.id, { title: 'Mira Vale' })).status, 409);
    assert.equal((await api('PATCH', '/api/wiki/abcdef1234', { body: 'x' })).status, 404);
    assert.equal((await api('PATCH', '/api/wiki/' + thorn.id, { timeline: [{ year: 1.5, what: 'Half a year' }] })).status, 400);
    r = await api('PATCH', '/api/wiki/' + thorn.id, { timeline: [{ year: 409, what: 'Burns', book: null }, { year: null, when: 'Long ago', what: 'Founded' }] });
    assert.deepEqual(r.body.page.timeline.map((x) => x.year), [409, null]);
  });

  await t.test('pictures are kept under their own names, and only real pictures are taken', async () => {
    let r = await api('POST', `/api/wiki/${mira.id}/pictures?as=portrait`, png, { 'content-type': 'image/png', 'x-file-name': encodeURIComponent('Mira, portrait.png') });
    assert.equal(r.status, 200);
    assert.equal(r.body.page.portrait, 'Mira, portrait.png');
    assert.equal(r.body.page.lastChange, 'Main picture added');
    r = await api('POST', `/api/wiki/${mira.id}/pictures`, png, { 'content-type': 'image/png', 'x-file-name': encodeURIComponent('Mira, portrait.jpg') });
    assert.deepEqual(r.body.page.pictures, [{ file: 'Mira, portrait (2).png', caption: '' }]);
    mira = r.body.page;
    assert.deepEqual(ls('wiki', 'pictures', mira.id), ['Mira, portrait (2).png', 'Mira, portrait.png']);
    const pic = await api('GET', `/api/wiki/${mira.id}/pictures/${encodeURIComponent('Mira, portrait.png')}`);
    assert.equal(pic.status, 200);
    assert.equal(pic.headers.get('content-type'), 'image/png');
    assert.deepEqual(pic.body, png);
    const again = await api('GET', `/api/wiki/${mira.id}/pictures/${encodeURIComponent('Mira, portrait.png')}`, undefined, { 'if-none-match': pic.headers.get('etag') });
    assert.equal(again.status, 304);
    assert.equal((await api('POST', `/api/wiki/${mira.id}/pictures`, Buffer.from('<svg onload="alert(1)"></svg>'), { 'content-type': 'image/png' })).status, 400);
    assert.equal((await api('GET', `/api/wiki/${mira.id}/pictures/${encodeURIComponent('../../library.json')}`)).status, 400);
    assert.equal((await api('GET', `/api/wiki/${mira.id}/pictures/nothing.png`)).status, 404);
    assert.equal((await api('PATCH', '/api/wiki/' + mira.id, { portrait: 'nothing.png' })).status, 400);
    r = await api('PATCH', '/api/wiki/' + mira.id, { pictures: [{ file: 'Mira, portrait (2).png', caption: 'At the docks' }] });
    assert.equal(r.body.page.lastChange, 'Pictures changed');
    mira = r.body.page;
  });

  await t.test('earlier versions can be read and brought back', async () => {
    const h = await api('GET', `/api/wiki/${mira.id}/history`);
    assert.equal(h.status, 200);
    const v = h.body.versions;
    assert.equal(v[0].version, 'now');
    assert.deepEqual(v.map((x) => x.change).slice(0, 4), ['Pictures changed', 'Picture added', 'Main picture added', 'Eyes retconned']);
    const first = v[v.length - 1];
    assert.equal(first.change, 'New page');
    const old = await api('GET', `/api/wiki/${mira.id}/history/${first.version}`);
    assert.equal(old.body.page.facts[3].label, 'Eyes');
    assert.equal(old.body.current.portrait, 'Mira, portrait.png');
    const back = await api('POST', `/api/wiki/${mira.id}/restore`, { version: v[2].version });
    assert.equal(back.status, 200);
    assert.equal(back.body.page.lastChange, 'Restored an earlier version');
    assert.deepEqual(back.body.page.pictures, []);
    assert.equal(back.body.page.portrait, 'Mira, portrait.png');
    assert.equal((await api('POST', `/api/wiki/${mira.id}/restore`, { version: '20000101-000000-000' })).status, 404);
    assert.equal((await api('POST', `/api/wiki/${mira.id}/restore`, { version: '../planning' })).status, 400);
    mira = back.body.page;
  });

  await t.test('finds the chapters a page’s names turn up in, and names with no page yet', async () => {
    const text = 'Mira ran to Thornwick. Then Mira Vale walked on. Miranda laughed. Later Oren came, and then Oren left.\n\nShe saw Oren again by the Saltmere docks; the Saltmere boats were in.';
    const r = await api('POST', '/api/import', { books: [{ title: 'The Ember Road', number: 1, chapters: [
      { kind: 'chapter', number: 1, title: 'Salt and Ash', text, part: null },
      { kind: 'chapter', number: 2, title: 'Quiet', text: 'Nobody came.', part: null }] }] });
    bookId = r.body.books[0].id;
    const m = await api('GET', `/api/wiki/${mira.id}/mentions`);
    assert.equal(m.status, 200);
    assert.deepEqual(m.body.names, ['Mira Vale', 'Mira']);
    const ember = m.body.books.find((b) => b.id === bookId);
    assert.deepEqual(ember.chapters.map((c) => [c.label, c.count]), [['Chapter 1', 2]]);
    const n = await api('GET', '/api/wiki/names');
    const names = n.body.names.map((x) => x.name);
    assert.ok(names.includes('Oren') && names.includes('Saltmere'), names.join(', '));
    assert.ok(!names.includes('Mira') && !names.includes('Thornwick'));
    assert.deepEqual(n.body.names.find((x) => x.name === 'Oren').first, { book: 'The Ember Road', number: 1, label: 'Chapter 1' });
    assert.deepEqual(n.body.hidden, []);
    // A word that isn't a name can be left out, and put back.
    let h = await api('PUT', '/api/wiki/names/hidden', { words: ['Saltmere', ' saltmere ', 'Oops'] });
    assert.equal(h.status, 200);
    assert.deepEqual(h.body.hidden, ['Oops', 'Saltmere']);
    assert.ok(!h.body.names.some((x) => x.name === 'Saltmere') && h.body.names.some((x) => x.name === 'Oren'));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'wiki', 'not-names.json'), 'utf8')), { words: ['Oops', 'Saltmere'] });
    assert.equal((await api('PUT', '/api/wiki/names/hidden', { words: 'Saltmere' })).status, 400);
    h = await api('PUT', '/api/wiki/names/hidden', { words: [] });
    assert.ok(h.body.names.some((x) => x.name === 'Saltmere'));
    assert.ok(!(await api('GET', '/api/wiki')).body.pages.some((p) => /not-names/.test(p.title)), 'the list is not a page');
  });

  await t.test('a page can have Personality and Powers sections', async () => {
    let r = await api('PATCH', '/api/wiki/' + mira.id, { personality: 'Wary.\r\n\r\n## With Oren\nKind.  \n\n', powers: 'Binds [[Thornwick#Timeline|embers]].' });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.page.personality, r.body.page.powers], ['Wary.\n\n## With Oren\nKind.', 'Binds [[Thornwick#Timeline|embers]].']);
    assert.equal(r.body.page.lastChange, 'Personality changed, powers changed');
    assert.equal((await api('PATCH', '/api/wiki/' + mira.id, { powers: 'x'.repeat(100001) })).status, 400);
    r = await api('GET', '/api/search?q=embers');
    assert.ok(r.body.wiki.some((x) => x.page.id === mira.id && /^Powers: /.test(x.excerpt.text || x.excerpt)), JSON.stringify(r.body.wiki));
    const links = (await api('GET', '/api/wiki')).body.pages;
    assert.ok(links.find((p) => p.id === mira.id).powers.includes('embers'), 'the wiki list has the sections, for links between pages');
    r = await api('PATCH', '/api/wiki/' + mira.id, { personality: '', powers: '' });
    assert.equal(r.body.page.lastChange, 'Personality changed, powers changed');
  });

  await t.test('a canon idea can go on a page that is there, or start a new one', async () => {
    const idea = (await api('POST', '/api/planning/ideas', { text: 'Mira is the king’s daughter', note: 'Nobody knows but Oren.' })).body.item;
    assert.equal((await api('POST', `/api/planning/ideas/${idea.id}/wiki`, { page: mira.id })).status, 400);
    await api('PATCH', '/api/planning/ideas/' + idea.id, { state: 'canon' });
    let r = await api('POST', `/api/planning/ideas/${idea.id}/wiki`, { page: mira.id });
    assert.equal(r.status, 200);
    assert.equal(r.body.page.body, 'An emberbinder from [[Thornwick]].\n\nMira is the king’s daughter\n\nNobody knows but Oren.');
    assert.equal(r.body.page.lastChange, 'Canon idea added: “Mira is the king’s daughter”');
    assert.equal(r.body.item.wiki, mira.id);
    assert.ok(r.body.ideas.find((i) => i.id === idea.id).wikiAt);
    const second = (await api('POST', '/api/planning/ideas', { text: 'The Saltmere docks flood every spring' })).body.item;
    await api('PATCH', '/api/planning/ideas/' + second.id, { state: 'canon' });
    r = await api('POST', `/api/planning/ideas/${second.id}/wiki`, { title: 'Saltmere', category: 'places' });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.page.title, r.body.page.body, r.body.page.facts.length], ['Saltmere', 'The Saltmere docks flood every spring', 4]);
    assert.equal((await api('POST', `/api/planning/ideas/${second.id}/wiki`, { title: 'Saltmere', category: 'places' })).status, 409);
    const w = await api('GET', '/api/wiki');
    assert.deepEqual(w.body.pages.map((p) => p.title), ['Mira Vale', 'Saltmere', 'Thornwick']);
    assert.equal(w.body.ideas.length, 2);
    assert.ok((await api('GET', '/api/planning')).body.wikiPages.some((p) => p.title === 'Saltmere'));
  });

  await t.test('a damaged page file is reported, not fatal', async () => {
    fs.writeFileSync(path.join(dir, 'wiki', 'Places', 'Broken.json'), '{ "id": ');
    fs.writeFileSync(path.join(dir, 'wiki', 'Places', 'Copy.json'), JSON.stringify(wikiFile('Places', 'Thornwick.json')));
    const r = await api('GET', '/api/wiki');
    assert.equal(r.status, 200);
    assert.equal(r.body.pages.length, 3);
    assert.deepEqual(r.body.problems.map((p) => p.file).sort(), [path.join('Places', 'Broken.json'), path.join('Places', 'Copy.json')]);
    assert.equal((await api('PATCH', '/api/wiki/' + thorn.id, { pencil: 'Rebuilt after the fire?' })).status, 200);
    assert.equal(wikiFile('Places', 'Thornwick.json').pencil, 'Rebuilt after the fire?');
    fs.rmSync(path.join(dir, 'wiki', 'Places', 'Broken.json'));
    fs.rmSync(path.join(dir, 'wiki', 'Places', 'Copy.json'));
  });

  await t.test('removing a page moves it and its pictures to the trash folder', async () => {
    const r = await api('POST', `/api/wiki/${mira.id}/trash`);
    assert.equal(r.status, 200);
    const folder = r.body.trashedTo.split(/[\\/]/).pop();
    assert.match(folder, / wiki Mira Vale$/);
    assert.deepEqual(ls('trash', folder), ['Mira Vale.json', 'pictures']);
    assert.deepEqual(ls('trash', folder, 'pictures', mira.id), ['Mira, portrait (2).png', 'Mira, portrait.png']);
    assert.equal((await api('GET', '/api/wiki/' + mira.id)).status, 404);
    assert.deepEqual(ls('wiki', 'People'), []);
  });
});

// A copy of the app in a folder of its own, to change the files of.
function copyOfApp(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-app-')), app = path.join(tmp, 'app');
  fs.cpSync(path.join(__dirname, '..'), app, { recursive: true, filter: (f) => !f.endsWith('tests') });
  fs.copyFileSync(path.join(__dirname, '..', '..', 'package.json'), path.join(tmp, 'package.json'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const change = (name, ...pairs) => { const f = path.join(app, ...name.split('/')); let s = fs.readFileSync(f, 'utf8'); for (const [a, b] of pairs) { assert.ok(s.includes(a), a); s = s.replace(a, () => b); } fs.writeFileSync(f, s); };
  return { app, library: path.join(tmp, 'library'), change };
}

test('the app goes on with its new files by itself, and as it was when they can’t be run', async (t) => {
  const { app, library, change } = copyOfApp(t), s = await require(path.join(app, 'server.js')).start({ port: 0, library });
  t.after(() => s.close());
  const ping = async () => (await (await fetch(s.url + '/api/ping')).json()), odd = async () => (await (await fetch(s.url + '/api/map/shapes', { method: 'POST', headers: { 'X-WPT': '1', 'Content-Type': 'application/json' }, body: '{"kind":"cheese"}' })).json()).error;
  assert.equal((await ping()).fresh, true);
  assert.equal(await odd(), 'That is not a kind of shape the map knows.');
  change('library.js', ['That is not a kind of shape the map knows.', 'No such shape.']);
  assert.equal((await fetch(s.url + '/')).status, 200);
  assert.equal(await odd(), 'No such shape.', 'opening the page is enough');
  change('library.js', ['No such shape.', 'No.'], ["'use strict';", "'use strict'; this isn’t code"]);
  const said = await ping();
  assert.equal(said.fresh, false);
  assert.match(said.trouble, /Unexpected|Invalid/);
  assert.equal(await odd(), 'No such shape.');
  change('library.js', [' this isn’t code', '']);
  assert.deepEqual([await ping(), await odd()], [{ app: 'writing-planning-tool', library: s.library, fresh: true }, 'No.']);
});

test('changes by a connector older than the app are refused', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-by-')), s = await start({ port: 0, library: dir });
  t.after(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const draw = (more) => fetch(s.url + '/api/map/shapes', { method: 'POST', headers: { 'X-WPT': '1', 'Content-Type': 'application/json', ...more }, body: JSON.stringify({ kind: 'river', level: 'world', pts: [[0, 0], [9, 9]] }) });
  const old = await draw({ 'X-WPT-By': 'claude' });
  assert.equal(old.status, 409);
  assert.match((await old.json()).error, /still using an older copy .* nothing was changed\. Ask the writer to quit the Claude app and open it again\./);
  assert.equal((await draw({ 'X-WPT-By': 'claude', 'X-WPT-Map': String(MAP_VERSION - 1) })).status, 409);
  assert.equal((await draw({ 'X-WPT-By': 'claude', 'X-WPT-Map': String(MAP_VERSION) })).status, 200);
  assert.equal((await draw({})).status, 200, 'the app itself is as new as its page');
});

test('started again, the app takes the place of an older copy of itself', async (t) => {
  const { app, library, change } = copyOfApp(t), kids = [];
  t.after(async () => { for (const k of kids) if (k.exitCode === null && k.signalCode === null) await new Promise((ok) => { k.once('exit', ok); k.kill(); }); });
  // Runs one of the app's programs till it says this: what it has said.
  const run = (file, args, till) => new Promise((ok, no) => {
    const k = spawn(process.execPath, [file, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let said = '';
    kids.push(k);
    const timer = setTimeout(() => no(new Error('It only said: ' + said)), 30000);
    for (const o of [k.stdout, k.stderr]) o.on('data', (d) => { said += d; if (till && till.test(said)) { clearTimeout(timer); ok({ said, k }); } });
    k.on('exit', () => { clearTimeout(timer); ok({ said, k }); });
  });
  const free = await start({ port: 0, library: path.join(library, 'none') }), args = ['--port', String(free.port), '--library', library], up = /running at (http:\S+)[^]*Close it to stop/;
  await free.close();
  const now = fs.readFileSync(path.join(app, 'server.js'), 'utf8'), server = path.join(app, 'server.js');
  // (one from before it said how it is, and took up its new files)
  change('server.js', ['library: lib.root, ...state() })', 'library: lib.root })'], ['if (!mine.changed()) return;', 'return;']);
  const old = await run(server, args, up), url = up.exec(old.said)[1];
  assert.equal(url, 'http://127.0.0.1:' + free.port);
  fs.writeFileSync(server, now);
  const next = await run(server, args, up);
  assert.match(next.said, /An older copy was still running\. This one has taken its place/);
  assert.equal(up.exec(next.said)[1], url, 'at the same address');
  assert.ok(old.k.exitCode !== null || old.k.signalCode !== null, 'the older one has stopped');
  assert.equal((await (await fetch(url + '/api/ping')).json()).fresh, true);
  const third = await run(server, args);
  assert.match(third.said, /^Writing Planning Tool is already running at http/, 'and one that’s as new isn’t started twice');
  assert.equal(third.k.exitCode, 0);
});
