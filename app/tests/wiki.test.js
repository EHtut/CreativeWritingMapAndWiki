// Tests for app/public/wiki.js: formatting, links, names in the chapters, timelines and changes.
// Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const W = require('../public/wiki.js');

const page = (id, title, more) => Object.assign({
  id, title, category: 'people', status: 'canon', aliases: [], body: '', pencil: '', facts: [], relations: [], timeline: [],
  errata: [], portrait: null, pictures: []
}, more);

test('text formatting: links, emphasis, headings and lists', () => {
  assert.deepEqual(W.parseInline('An emberbinder from [[Thornwick]], sworn to the [[Ashen Wardens|Wardens]].'), [
    { type: 'text', text: 'An emberbinder from ' },
    { type: 'link', target: 'Thornwick', text: 'Thornwick' },
    { type: 'text', text: ', sworn to the ' },
    { type: 'link', target: 'Ashen Wardens', text: 'Wardens' },
    { type: 'text', text: '.' }
  ]);
  assert.deepEqual(W.parseInline('*The Ember Road* and **[[Mira]]**'), [
    { type: 'em', kids: [{ type: 'text', text: 'The Ember Road' }] },
    { type: 'text', text: ' and ' },
    { type: 'strong', kids: [{ type: 'link', target: 'Mira', text: 'Mira' }] }
  ]);
  // Stray asterisks and brackets stay as they are.
  for (const s of ['2 * 3 * 4', 'a lone * star', '[[ ]] and [[]]', 'Mira* said']) {
    assert.deepEqual(W.parseInline(s), [{ type: 'text', text: s }]);
  }
  const blocks = W.parseBody('First line\nsecond line\n\n## Early life\n- Born in [[Thornwick]]\n- *Apprenticed*\nAfter the list\n\n### Notes');
  assert.deepEqual(blocks.map((b) => b.type), ['p', 'h', 'ul', 'p', 'h']);
  assert.equal(blocks[0].lines.length, 2);
  assert.equal(blocks[1].level, 2);
  assert.equal(blocks[2].items.length, 2);
  assert.equal(blocks[4].level, 3);
  assert.equal(W.plain('Born in [[Thornwick|the town]], *quietly*.\n\n## Later'), 'Born in the town, quietly.\n\nLater');
  assert.equal(W.lead(page('a', 'A', { body: '## Heading\n\nAn emberbinder from [[Thornwick]] who survived.' }), 20), 'An emberbinder from…');
  assert.equal(W.lead(page('a', 'A'), 20), '');
});

test('links find pages by title, other names, or the title without its bracketed part', () => {
  const mira = page('m1', 'Mira Vale', { aliases: ['Mira', 'the Ember Girl'] });
  const oren = page('o1', 'Oren (captain)', { body: 'Trained [[mira]], then turned on her.' });
  const thorn = page('t1', 'Thornwick', { category: 'places', relations: [{ to: 'Mira Vale', what: 'Her home town' }] });
  const other = page('x1', 'Mira', { body: 'A second page with the name.' });
  const index = W.nameIndex([mira, oren, thorn, other]);
  assert.equal(W.resolve(index, 'Mira Vale').id, 'm1');
  assert.equal(W.resolve(index, 'THE EMBER GIRL').id, 'm1');
  assert.equal(W.resolve(index, 'Oren').id, 'o1');
  assert.equal(W.resolve(index, '  oren  (captain) ').id, 'o1');
  assert.equal(W.resolve(index, 'Mira').id, 'x1', 'a title comes before another page’s other name');
  assert.equal(W.resolve(index, 'Saltmere'), null);
  assert.deepEqual(W.linkTargets(thorn), ['Mira Vale']);
  assert.deepEqual(W.backlinks([mira, oren, thorn], mira).map((p) => p.id), ['o1', 't1']);
  assert.deepEqual(W.findPages([mira, oren, thorn, other], 'mir').map((p) => p.id), ['x1', 'm1']);
  assert.deepEqual(W.findPages([mira, oren, thorn], 'ember').map((p) => p.id), ['m1']);
  assert.deepEqual(W.findPages([mira], '  '), []);
});

test('a page’s names are found as whole words, with their capitals', () => {
  const mira = page('m1', 'Mira Vale (the binder)', { aliases: ['Mira', 'Mira Vale', 'O’Hara'] });
  assert.deepEqual(W.nameForms(mira), ['Mira Vale', 'O’Hara', 'Mira']);
  const re = W.mentionRegex(W.nameForms(mira));
  const text = 'Mira ran. Mira Vale walked.\nMira\nVale again. Miranda laughed, mira whispered, Mira’s knife, O\'Hara came, _Mira_ and 2Mira.';
  assert.equal(W.countMentions(text, re), 5);
  const event = W.mentionRegex(W.nameForms(page('e1', 'The Burning of Thornwick')));
  assert.equal(W.countMentions('The Burning of Thornwick began; after the Burning of Thornwick, Burning of Thornwick.', event), 2);
  assert.equal(W.mentionRegex([]), null);
  assert.equal(W.countMentions('anything', null), 0);
  const covered = W.coveredNames([mira, page('t1', 'Ashen Wardens', { category: 'factions' })]);
  assert.ok(covered.has('mira') && covered.has('vale') && covered.has('ashen wardens'));
  assert.ok(!covered.has('ashen'), 'only the names of people are covered word by word');
});

test('timelines go by year, with undated events last', () => {
  const a = page('a', 'Mira', { timeline: [{ year: 409, when: '', what: 'Thornwick burns', book: null }, { year: null, when: '', what: 'Some day', book: null }, { year: 389, when: 'spring', what: 'Born', book: null }] });
  const b = page('b', 'Oren', { timeline: [{ year: 409, when: '', what: 'Blames Mira', book: null }, { year: -12, when: '', what: 'Before the reckoning', book: null }] });
  assert.deepEqual(W.pageTimeline(a).map((r) => r.what), ['Born', 'Thornwick burns', 'Some day']);
  assert.deepEqual(W.worldTimeline([b, a]).map((x) => x.row.what), ['Before the reckoning', 'Born', 'Thornwick burns', 'Blames Mira', 'Some day']);
});

test('the same event on two pages is one row on the world timeline', () => {
  const ada = page('a', 'Ada Haldane', { timeline: [
    { year: 412, when: 'Early Spring', what: 'Ada’s Birth', book: null },
    { year: 421, when: '', what: 'Move to the Farwoods', book: null }] });
  const halden = page('k', 'Halden', { timeline: [
    { year: 412, when: 'early spring', what: "[[Ada Haldane|Ada]]'s birth.", book: 'b1' },
    { year: 421, when: 'Summer', what: 'Move to the Farwoods', book: null },
    { year: 431, when: 'Winter', what: 'Move to the Farwoods', book: null }] });
  const ostermoor = page('c', 'Ostermoor', { timeline: [
    { year: 412, when: 'Early Spring', what: 'Birth of Ada Haldane and Death of Agatha', book: null },
    { year: 421, when: 'Autumn', what: 'Move to the Farwoods', book: null }] });
  const rows = W.worldTimeline([ostermoor, halden, ada]);
  const show = (x) => [x.row.year, x.row.what, x.row.when, x.row.book, x.pages.map((p) => p.title).join(' · ')];
  assert.deepEqual(rows.map(show), [
    [412, 'Ada’s Birth', 'Early Spring', 'b1', 'Ada Haldane · Halden'],
    [412, 'Birth of Ada Haldane and Death of Agatha', 'Early Spring', null, 'Ostermoor'],
    // A time of year given on one page only is kept; a different one is a different event.
    [421, 'Move to the Farwoods', 'Summer', null, 'Ada Haldane · Halden'],
    [421, 'Move to the Farwoods', 'Autumn', null, 'Ostermoor'],
    [431, 'Move to the Farwoods', 'Winter', null, 'Halden']
  ]);
  assert.equal(rows[0].page, ada);
});

test('sections: links to them, their names in addresses, and what links from them', () => {
  assert.deepEqual(W.parseInline('See [[Mira Vale#Powers]], [[#Early life]] and [[Mira Vale#Powers|her gifts]].').filter((n) => n.type === 'link'), [
    { type: 'link', target: 'Mira Vale#Powers', text: 'Mira Vale § Powers' },
    { type: 'link', target: '#Early life', text: 'Early life' },
    { type: 'link', target: 'Mira Vale#Powers', text: 'her gifts' }
  ]);
  assert.deepEqual(W.splitLink('Mira Vale#Powers'), { name: 'Mira Vale', section: 'Powers' });
  assert.deepEqual(W.splitLink('Mira Vale'), { name: 'Mira Vale', section: '' });
  assert.equal(W.slug('  Early Life, and After! '), 'early-life-and-after');
  assert.equal(W.slug('Ærin’s “Flame”'), 'ærin-s-flame');
  assert.equal(W.slug('!!!'), 'section');
  const mira = page('m', 'Mira Vale');
  const book2 = page('b', 'Book #2', { category: 'lore' });
  const oren = page('o', 'Oren', { personality: 'Wary of [[Mira Vale#Personality|Mira]].', powers: '## Fire\nLearned from [[Book #2]].' });
  const index = W.nameIndex([mira, book2, oren]);
  assert.equal(W.resolve(index, 'Mira Vale#Powers'), mira);
  assert.equal(W.resolve(index, 'book #2'), book2, 'a title with a # in it is still found');
  assert.equal(W.resolve(index, '#Powers'), null);
  assert.deepEqual(W.backlinks([mira, book2, oren], mira, index), [oren], 'links in Personality count');
  assert.deepEqual(W.backlinks([mira, book2, oren], book2, index), [oren], 'and in Powers');
  assert.equal(W.describeChange(oren, Object.assign({}, oren, { powers: '' })), 'Powers changed');
  assert.deepEqual(W.category('people').sections, ['personality', 'powers']);
  assert.deepEqual(W.SECTIONS.map((s) => s.name), ['Personality', 'Powers']);
});

test('retcons and what changed', () => {
  const before = page('m', 'Mira Vale', { facts: [{ label: 'Eyes', value: 'green' }, { label: 'Hair', value: 'black' }, { label: 'Born', value: '' }] });
  const after = page('m', 'Mira Vale', { facts: [{ label: 'eyes', value: 'grey' }, { label: 'Hair', value: 'black, cut short' }, { label: 'Born', value: '389' }] });
  assert.deepEqual(W.findRetcons(before.facts, after.facts, ['Eyes', 'Born', 'Missing']), [{ fact: 'eyes', was: 'green', now: 'grey' }]);
  assert.deepEqual(W.factChanges(before.facts, after.facts), ['eyes', 'Hair', 'Born']);
  after.errata = [{ id: 'e1', fact: 'eyes', was: 'green', now: 'grey', why: '', at: null }];
  assert.equal(W.describeChange(before, after), 'Eyes retconned, facts changed: hair and born');
  assert.equal(W.describeChange(null, after), 'New page');
  assert.equal(W.describeChange(before, before), '');
  const renamed = Object.assign({}, before, { title: 'Mira Vael', category: 'places', body: 'New text', portrait: 'a.png', pictures: [{ file: 'b.png', caption: '' }] });
  assert.equal(W.describeChange(before, renamed), 'Renamed from “Mira Vale”, moved to Places, text changed and more');
  assert.equal(W.describeChange(before, Object.assign({}, before, { portrait: 'a.png' })), 'Main picture added');
  assert.equal(W.describeChange(Object.assign({}, before, { errata: after.errata }), before), 'A retcon note removed');
  assert.equal(W.listWords(['a', 'b', 'c', 'd'], 2), 'a, b and 2 more');
});
