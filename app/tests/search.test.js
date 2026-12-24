// Tests for app/public/search.js, and the search the server does with it, against a throwaway
// library folder. Run with: npm test (or node --test "app/tests/*.test.js")
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const S = require('../public/search.js');
const { start } = require('../server.js');

const words = (q) => S.parse(q).words;
const found = (q, text) => {
  const m = S.compile(words(q));
  const f = S.fold(text);
  return m.ranges(f).map(([a, b]) => text.slice(a, b));
};

test('folding ignores capitals, accents, curly quotes and dashes, and keeps every place', () => {
  const text = 'Mira’s CAFÉ — “Grey”\nİ';
  assert.equal(S.fold(text), 'mira\'s cafe - "grey" i');
  assert.equal(S.fold(text).length, text.length);
  assert.equal(S.fold('🔥 Ember').length, '🔥 Ember'.length);
});

test('a search is read into words, exact words and filters', () => {
  const q = S.parse('Thorn "green eyes" “river glass” Mira, type:person type:places in:wiki status:pencil before:409 before:500 book:"ember road" type:');
  assert.deepEqual(q.words, [
    { text: 'thorn', exact: false }, { text: 'green eyes', exact: true }, { text: 'river glass', exact: true }, { text: 'mira', exact: false }]);
  assert.deepEqual([...q.filters.type], ['people', 'places']);
  assert.deepEqual([...q.filters.in], ['wiki']);
  assert.deepEqual([...q.filters.status], ['draft']);
  assert.deepEqual([...q.filters.book], ['ember road']);
  assert.equal(q.filters.before, 409);
  assert.deepEqual([q.filters.none, q.notes, q.empty], [false, [], false]);
  const bad = S.parse('type:dragon after:soon');
  assert.equal(bad.filters.none, true);
  assert.equal(bad.notes.length, 2);
  assert.match(bad.notes[0], /“type:dragon” isn’t a kind of thing/);
  assert.equal(S.parse('  ').empty, true);
  assert.equal(S.parse('status:canon').empty, false);
  assert.deepEqual(words('note:this'), [{ text: 'note:this', exact: false }]);
});

test('words are found from the start of a word, exact ones whole', () => {
  assert.deepEqual(found('thorn', 'Thornwick, thorns and washthorn.'), ['Thorn', 'thorn']);
  assert.deepEqual(found('"mira"', 'Mira, Mira’s knife, Miranda.'), ['Mira', 'Mira']);
  assert.deepEqual(found('mira', 'Mira and Miranda.'), ['Mira', 'Mira']);
  assert.deepEqual(found('"green eyes"', 'green eyes, green\neyes, greener eyes'), ['green eyes', 'green\neyes']);
  assert.deepEqual(found('thorn thornwick', 'Thornwick'), ['Thornwick']);
  const m = S.compile(words('mira oren'));
  assert.deepEqual(m.found(S.fold('Mira ran.')), [true, false]);
  assert.equal(m.all(S.fold('Oren and Mira')), true);
  assert.equal(S.compile([]), null);
});

test('an excerpt is cut at spaces around the first place found', () => {
  const text = 'Word '.repeat(60) + 'the bells of Thornwick rang ' + 'more '.repeat(60);
  const m = S.compile(words('thornwick'));
  const e = S.excerpt(text, m.ranges(S.fold(text)), 100);
  assert.ok(e.text.startsWith('…Word') && e.text.endsWith('more…'), e.text);
  assert.ok(e.text.length <= 102);
  assert.equal(e.text.slice(e.marks[0][0], e.marks[0][1]), 'Thornwick');
  assert.deepEqual(S.excerpt('Short\ntext', [[0, 5]]), { text: 'Short text', marks: [[0, 5]] });
});

test('a book is chosen by its number or a word of its title', () => {
  const book = { title: 'The Ember Road', number: 2 };
  assert.ok(S.bookMatches('2', book) && S.bookMatches('ember', book) && S.bookMatches('Ember Road', book));
  assert.ok(!S.bookMatches('1', book) && !S.bookMatches('mber', book) && !S.bookMatches('', book));
});

test('the retcon check looks for the old words near the fact’s name, or the page’s', () => {
  const names = ['Mira Vale', 'Mira'];
  assert.deepEqual(S.retconTerms({ fact: 'Eyes', was: 'Green', now: 'Grey' }, names, []),
    { old: ['green'], near: [{ text: 'eye', exact: false }] });
  // Names and numbers can be near the page's name instead.
  assert.deepEqual(S.retconTerms({ fact: 'Faction', was: 'Ashen Wardens', now: 'Iron Circle' }, names, ['ashen wardens']).near.map((x) => x.text),
    ['faction', 'mira vale', 'mira']);
  assert.deepEqual(S.retconTerms({ fact: 'Born', was: '3A 389, Thornwick', now: '3A 390, Thornwick' }, names, []).old, ['389']);
  // The fact's own name isn't evidence, and nothing is looked for when every old word is kept.
  assert.deepEqual(S.retconTerms({ fact: 'Eyes', was: 'Green eyes', now: 'Grey' }, names, []).old, ['green']);
  assert.equal(S.retconTerms({ fact: 'Eyes', was: 'Grey', now: 'Grey-green' }, names, []), null);
  assert.equal(S.retconTerms({ fact: 'Hair', was: 'Black', now: 'black' }, names, []), null);
  const para = 'He saw her green eyes. The green fields rolled on. Her eyes, green as river glass, did not leave the water.';
  const quotes = S.retconQuotes(para, S.fold(para), S.retconMatcher(S.retconTerms({ fact: 'Eyes', was: 'Green', now: 'Grey' }, names, [])));
  assert.deepEqual(quotes.map((q) => q.text), ['He saw her green eyes.', 'Her eyes, green as river glass, did not leave the water.']);
  assert.equal(quotes[1].text.slice(quotes[1].marks[0][0], quotes[1].marks[0][1]), 'green');
});

test('the server searches chapters, the wiki and planning', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-search-'));
  const srv = await start({ port: 0, library: dir });
  t.after(async () => {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const api = async (method, url, body) => {
    const opts = { method, headers: {} };
    if (method !== 'GET') opts.headers['x-wpt'] = '1';
    if (body !== undefined) {
      opts.body = JSON.stringify(body);
      opts.headers['content-type'] = 'application/json';
    }
    const r = await fetch(srv.url + url, opts);
    return { status: r.status, body: await r.json() };
  };
  const search = async (q, more) => (await api('GET', '/api/search?q=' + encodeURIComponent(q) + (more || ''))).body;

  const books = (await api('POST', '/api/import', { books: [
    { title: 'The Ember Road', number: 1, chapters: [
      { kind: 'chapter', number: 1, title: 'Salt and Ash', part: null,
        text: 'The road to Thornwick ran white with dust.\n\n* * *\n\nMira walked it anyway. Miranda did not.' },
      { kind: 'chapter', number: 2, title: 'Thornwick Burns', part: null,
        text: 'The bells of Thornwick started before the smoke did. Thornwick burned.\n\nHe saw her green eyes and said nothing.' }] },
    { title: 'Ashfen', number: 2, chapters: [
      { kind: 'chapter', number: 1, title: 'The Fen Road', part: null, text: 'Mira remembered Thornwick.' }] }] })).body.books;
  const [ember, ashfen] = books;
  const ch = (await api('GET', '/api/books/' + ember.id)).body.chapters;
  await api('PATCH', `/api/books/${ember.id}/chapters/${ch[0].id}`, { status: 'draft' });

  let mira = (await api('POST', '/api/wiki', { title: 'Mira Vale', category: 'people' })).body.page;
  mira = (await api('PATCH', '/api/wiki/' + mira.id, {
    aliases: ['Mira'], body: 'An emberbinder from [[Thornwick]].', pencil: 'A second, hidden binding?',
    facts: [{ label: 'Eyes', value: 'green' }], timeline: [{ year: 389, what: 'Born in Thornwick' }, { year: 409, what: 'Survives the fire', book: ember.id }]
  })).body.page;
  mira = (await api('PATCH', '/api/wiki/' + mira.id, { base: mira.changed, facts: [{ label: 'Eyes', value: 'grey' }], retcons: [{ fact: 'Eyes', why: 'Her mother’s line.' }] })).body.page;
  const thorn = (await api('POST', '/api/wiki', { title: 'Thornwick', category: 'places', status: 'draft' })).body.page;
  const idea = (await api('POST', '/api/planning/ideas', { text: 'Rebuild Thornwick in book two?', note: 'As a fortress.', book: ashfen.id })).body.item;
  await api('POST', '/api/planning/ideas', { text: 'What if Mira is the king’s daughter?' });
  await api('POST', '/api/planning/scenes', { title: 'The bells', book: ember.id, chapter: 2, summary: 'Thornwick wakes to the fire.' });
  await api('POST', '/api/planning/threads', { name: 'The fire’s cause', note: 'Who set Thornwick alight?' });

  await t.test('finds a word everywhere, the page called it first', async () => {
    const r = await search('thornwick');
    assert.deepEqual(r.wiki.map((x) => x.title), ['Thornwick', 'Mira Vale']);
    assert.equal(r.wiki[1].excerpt.text, 'An emberbinder from Thornwick.');
    assert.deepEqual(r.wiki[1].excerpt.marks, [[20, 29]]);
    assert.deepEqual(r.chapters.map((c) => [c.book.number, c.title, c.count, c.passages]),
      [[1, 'Chapter 1: Salt and Ash', 1, 1], [1, 'Chapter 2: Thornwick Burns', 2, 1], [2, 'Chapter 1: The Fen Road', 1, 1]]);
    assert.deepEqual(r.chapters[1].titleMarks, [[11, 20]]);
    assert.deepEqual(r.planning.map((x) => x.kind), ['idea', 'scene', 'thread']);
    assert.deepEqual(r.notes, []);
  });

  await t.test('numbers paragraphs as the reading page does, scene breaks included', async () => {
    const r = await search('"mira"');
    const salt = r.chapters.find((c) => c.id === ch[0].id);
    assert.deepEqual(salt.excerpts.map((e) => e.p), [2]);
    assert.equal(salt.count, 1, 'Miranda isn’t the whole word Mira');
    assert.equal((await search('mira')).chapters.find((c) => c.id === ch[0].id).count, 2);
  });

  await t.test('a page whose title has the words shows the start of its text, not its other names', async () => {
    assert.equal((await search('mira')).wiki[0].excerpt.text, 'An emberbinder from Thornwick.');
    assert.equal((await search('"mira" emberbinder')).wiki[0].excerpt.text, 'An emberbinder from Thornwick.');
  });

  await t.test('every word has to be in the same paragraph', async () => {
    const r = await search('mira dust');
    assert.deepEqual(r.chapters, []);
    assert.deepEqual((await search('bells smoke')).chapters.map((c) => c.count), [2]);
  });

  await t.test('filters narrow it down', async () => {
    let r = await search('type:person');
    assert.deepEqual([r.wiki.map((x) => x.title), r.chapters.length, r.planning.length], [['Mira Vale'], 0, 0]);
    r = await search('thornwick in:chapters book:ashfen');
    assert.deepEqual([r.wiki.length, r.chapters.map((c) => c.title), r.planning.length], [0, ['Chapter 1: The Fen Road'], 0]);
    r = await search('status:draft');
    assert.deepEqual(r.wiki.map((x) => [x.title, x.excerpt && x.excerpt.text]), [['Mira Vale', 'Pencilled in: A second, hidden binding?'], ['Thornwick', null]]);
    assert.deepEqual(r.chapters.map((c) => c.id), [ch[0].id]);
    assert.deepEqual(r.planning.map((x) => x.title), ['Rebuild Thornwick in book two?', 'What if Mira is the king’s daughter?']);
    r = await search('thornwick book:2');
    assert.deepEqual(r.planning.map((x) => x.id), [idea.id]);
    r = await search('before:400');
    assert.deepEqual(r.wiki.map((x) => [x.kind, x.year, x.excerpt.text]), [['event', 389, '389: Born in Thornwick']]);
    r = await search('after:400 book:1');
    assert.deepEqual(r.wiki.map((x) => [x.year, x.book.title]), [[409, 'The Ember Road']]);
    r = await search('type:dragon');
    assert.deepEqual([r.wiki.length, r.chapters.length, r.planning.length, r.notes.length], [0, 0, 0, 1]);
    r = await search('book:9');
    assert.match(r.notes[0], /No book matches “book:9”/);
  });

  await t.test('retconned facts are found only when asked for', async () => {
    assert.deepEqual((await search('green')).wiki, []);
    const r = await search('green', '&retcons=1');
    assert.deepEqual(r.wiki.map((x) => [x.kind, x.title, x.excerpt.text]), [['retcon', 'Mira Vale · Eyes', 'Was “green”, now “grey”. Her mother’s line.']]);
  });

  await t.test('the retcon check finds a chapter that still has the old wording', async () => {
    const r = (await api('GET', '/api/search/start')).body;
    assert.equal(r.check.retcons, 1);
    const e = r.check.errata[0];
    assert.deepEqual([e.page.title, e.fact, e.was, e.now, e.look], ['Mira Vale', 'Eyes', 'green', 'grey', ['green']]);
    assert.deepEqual(e.chapters.map((c) => [c.label, c.count, c.quotes[0].p, c.quotes[0].text]),
      [['Chapter 2', 1, 1, 'He saw her green eyes and said nothing.']]);
    assert.deepEqual(r.examples, { names: ['Thornwick', 'Mira Vale'], year: 409, book: '2' });
  });

  await t.test('a search is checked', async () => {
    assert.equal((await api('GET', '/api/search?q=' + 'x'.repeat(501))).status, 400);
    assert.deepEqual(await search(''), { notes: [], wiki: [], chapters: [], planning: [], cut: { wiki: false, planning: false } });
  });
});
