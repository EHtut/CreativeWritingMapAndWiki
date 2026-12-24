// Tests for app/public/parser.js. Run with: npm test (or node --test "app/tests/*.test.js")
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../public/parser.js');

/* ---------- Sample prose ---------- */

const WORDS = ('the wind pulled at her coat as she walked along the old road toward the river where the boats ' +
  'waited in the grey light of morning and nobody spoke of the fire').split(' ');
function sentence(i, n) {
  const w = [];
  for (let k = 0; k < n; k++) w.push(WORDS[(i * 7 + k * 3) % WORDS.length]);
  const s = w.join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}
// One paragraph of about 30 words.
function para(i, sentences = 3) {
  return Array.from({ length: sentences }, (_, k) => sentence(i + k, 8 + ((i + k) % 5))).join(' ');
}
function paras(start, count) {
  return Array.from({ length: count }, (_, k) => para(start + k));
}
function wrap(text, width = 70) {
  const lines = [];
  let line = '';
  for (const w of text.split(' ')) {
    if (line && (line + ' ' + w).length > width) { lines.push(line); line = w; } else line = line ? line + ' ' + w : w;
  }
  if (line) lines.push(line);
  return lines.join('\n');
}
const summary = (chs) => chs.map((c) => [c.label, c.title, c.scenes]);

/* ---------- Headings ---------- */

test('chapter headings, titles on the next line, and *** scene breaks', () => {
  const text = [
    'The Ember Road', '',
    'Chapter 1: Salt and Ash', '', ...paras(1, 2).join('\n\n').split('\n'), '', '* * *', '', para(3), '',
    'Chapter 2', '', 'The Vale Road', '', para(4), '', para(5), '',
    'CHAPTER THREE - THORNWICK BURNS', '', para(6), '', '***', '', para(7), '', '#', '', para(8), '',
    'Epilogue', '', para(9)
  ].join('\n');
  const r = P.parseText(text);
  assert.equal(r.rule, 'keyword');
  assert.equal(r.format, 'blank');
  assert.deepEqual(summary(r.chapters), [
    ['Chapter 1', 'Salt and Ash', 2],
    ['Chapter 2', 'The Vale Road', 1],
    ['Chapter 3', 'Thornwick Burns', 3],
    ['Epilogue', '', 1]
  ]);
  assert.equal(r.front.words, 3);
  assert.equal(r.chapters[0].text.split('\n\n').length, 4); // two paragraphs, a break, one paragraph
  assert.ok(r.chapters[0].text.includes('\n\n* * *\n\n'));
  assert.equal(r.chapters[1].raw, 'Chapter 2\n\nThe Vale Road');
});

test('prose that starts with heading words is not a heading', () => {
  const text = [
    'Chapter 1', '', para(1), '',
    'Chapter two was worse than the first, she thought.', '',
    'Part of me wanted to stay.', '',
    'Prologue over, they went in.', '',
    'Contents of the chest: a sword and a map.', '',
    'Chapter 2', '', para(2)
  ].join('\n');
  const r = P.parseText(text);
  assert.deepEqual(r.chapters.map((c) => c.label), ['Chapter 1', 'Chapter 2']);
  assert.ok(r.chapters[0].text.includes('Chapter two was worse'));
  assert.ok(r.chapters[0].text.includes('Part of me wanted'));
});

test('matchKeyword reads numbers in figures, words and roman numerals', () => {
  assert.deepEqual(P.matchKeyword('Chapter 12'), { kind: 'chapter', number: 12, title: '' });
  assert.deepEqual(P.matchKeyword('CHAPTER XII: THE FIRE'), { kind: 'chapter', number: 12, title: 'The Fire' });
  assert.deepEqual(P.matchKeyword('Chapter Twenty-One — The Long Night'), { kind: 'chapter', number: 21, title: 'The Long Night' });
  assert.deepEqual(P.matchKeyword('Ch. 4'), { kind: 'chapter', number: 4, title: '' });
  assert.deepEqual(P.matchKeyword('Chapter 3 The Fire'), { kind: 'chapter', number: 3, title: 'The Fire' });
  assert.deepEqual(P.matchKeyword('Interlude II: The Fens'), { kind: 'interlude', number: 2, title: 'The Fens' });
  assert.deepEqual(P.matchKeyword('Acknowledgments'), { kind: 'extra', number: null, name: 'Acknowledgments', title: '' });
  assert.equal(P.matchKeyword('Chapter 1 begins with a storm'), null);
  assert.equal(P.matchKeyword('Chapter and verse, she said.'), null);
});

test('one paragraph per line, with a blank line as the scene break', () => {
  const lines = ['Prologue', ...paras(1, 3), '', ...paras(4, 2), 'Chapter 1', 'The Fire', ...paras(6, 4), 'Chapter 2', ...paras(10, 3)];
  const r = P.parseText(lines.join('\n'));
  assert.equal(r.format, 'line');
  assert.deepEqual(summary(r.chapters), [['Prologue', '', 2], ['Chapter 1', 'The Fire', 1], ['Chapter 2', '', 1]]);
  assert.equal(r.chapters[1].text.split('\n\n').length, 4);
});

test('hard-wrapped text is joined back into paragraphs', () => {
  const chunk = (start) => paras(start, 3).map((p) => wrap(p + ' ' + para(start + 50))).join('\n\n');
  const text = ['CHAPTER I', '', 'THE FIRE', '', chunk(1), '', '', 'CHAPTER II', '', 'THE ROAD', '', chunk(5), '', 'CHAPTER III', '', chunk(9)].join('\n');
  const r = P.parseText(text);
  assert.equal(r.format, 'wrapped');
  assert.deepEqual(summary(r.chapters), [['Chapter 1', 'The Fire', 1], ['Chapter 2', 'The Road', 1], ['Chapter 3', '', 1]]);
  const first = r.chapters[0].text.split('\n\n');
  assert.equal(first.length, 3);
  assert.ok(!first[0].includes('\n'));
  assert.ok(first[0].length > 200);
});

test('hard-wrapped text with indented paragraphs and no blank lines', () => {
  const body = (start) => paras(start, 4).map((p) => '    ' + wrap(p + ' ' + para(start + 30))).join('\n');
  const text = ['CHAPTER 1', body(1), 'CHAPTER 2', body(6), 'CHAPTER 3', body(11)].join('\n');
  const r = P.parseText(text);
  assert.equal(r.format, 'wrapped');
  assert.equal(r.chapters.length, 3);
  assert.equal(r.chapters[0].text.split('\n\n').length, 4);
});

test('markdown headings, with a single top heading taken as the book title', () => {
  const text = ['# The Ember Road', '', '## The Fire', '', para(1), '', '## The Road', '', para(2), '', '## The River', '', para(3)].join('\n');
  const r = P.parseText(text);
  assert.equal(r.rule, 'markdown');
  assert.deepEqual(summary(r.chapters), [['Chapter', 'The Fire', 1], ['Chapter', 'The Road', 1], ['Chapter', 'The River', 1]]);
});

test('markdown with parts above chapters, and a Prologue among plain headings', () => {
  const a = P.parseText(['# Part One', '', '## Chapter 1', '', para(1), '', '## Chapter 2', '', para(2), '', '# Part Two', '', '## Chapter 3', '', para(3)].join('\n'));
  assert.deepEqual(a.chapters.map((c) => [c.label, c.part && c.part.name]), [['Chapter 1', 'Part One'], ['Chapter 2', 'Part One'], ['Chapter 3', 'Part Two']]);
  const b = P.parseText(['# Prologue', '', para(1), '', '# The Fire', '', para(2), '', '# The Road', '', para(3)].join('\n'));
  assert.deepEqual(b.chapters.map((c) => [c.label, c.title]), [['Prologue', ''], ['Chapter', 'The Fire'], ['Chapter', 'The Road']]);
});

test('numbered lines, with or without titles, and a Prologue before them', () => {
  const a = P.parseText(['1', '', para(1), '', '2', '', para(2), '', '3', '', para(3)].join('\n'));
  assert.equal(a.rule, 'numbered');
  assert.deepEqual(a.chapters.map((c) => c.label), ['Chapter 1', 'Chapter 2', 'Chapter 3']);
  const b = P.parseText(['1. The Fire', '', para(1), '', '2. The Road', '', para(2)].join('\n'));
  assert.deepEqual(summary(b.chapters), [['Chapter 1', 'The Fire', 1], ['Chapter 2', 'The Road', 1]]);
  const c = P.parseText(['Prologue', '', para(1), '', '1', '', para(2), '', '2', '', para(3)].join('\n'));
  assert.deepEqual(c.chapters.map((x) => x.label), ['Prologue', 'Chapter 1', 'Chapter 2']);
});

test('a table of contents is skipped', () => {
  const text = [
    'The Ember Road', '', 'Contents', '', 'Chapter 1: The Fire', 'Chapter 2: The Road', 'Chapter 3: The River', '',
    'Chapter 1: The Fire', '', para(1), '', 'Chapter 2: The Road', '', para(2), '', 'Chapter 3: The River', '', para(3)
  ].join('\n');
  const r = P.parseText(text);
  assert.deepEqual(summary(r.chapters), [['Chapter 1', 'The Fire', 1], ['Chapter 2', 'The Road', 1], ['Chapter 3', 'The River', 1]]);
});

test('parts group chapters, keep their epigraphs, and a lone top part is the book title', () => {
  const text = [
    'Book One: The Ember Road', '',
    'Part One', '', 'The Burning', '', '“Fire remembers.”', '',
    'Chapter 1', '', para(1), '', 'Chapter 2', '', para(2), '',
    'Part Two', '', 'Chapter 3', '', para(3)
  ].join('\n');
  const r = P.parseText(text);
  assert.deepEqual(r.chapters.map((c) => [c.label, c.part.name, c.part.title]), [
    ['Chapter 1', 'Part One', 'The Burning'], ['Chapter 2', 'Part One', 'The Burning'], ['Chapter 3', 'Part Two', '']
  ]);
  assert.ok(r.chapters[0].text.startsWith('“Fire remembers.”\n\n* * *'));
  // "Book One: The Ember Road" is not a part when it is the only one, and only parts in a file become chapters.
  const lone = P.parseText(['Book One: The Ember Road', '', 'Chapter 1', '', para(1), '', 'Chapter 2', '', para(2)].join('\n'));
  assert.deepEqual(lone.chapters.map((c) => c.part), [null, null]);
  const onlyParts = P.parseText(['Part One', '', para(1), '', 'Part Two', '', para(2)].join('\n'));
  assert.deepEqual(onlyParts.chapters.map((c) => c.label), ['Part One', 'Part Two']);
});

test('dedications stay in the front matter and back matter becomes its own entry', () => {
  const text = ['Dedication', '', 'For my mother.', '', 'Chapter 1', '', para(1), '', 'Chapter 2', '', para(2), '',
    'Acknowledgments', '', 'Thanks to everyone who read the early drafts.'].join('\n');
  const r = P.parseText(text);
  assert.deepEqual(r.chapters.map((c) => c.label), ['Chapter 1', 'Chapter 2', 'Acknowledgments']);
  assert.equal(r.chapters[2].kind, 'extra');
  assert.equal(r.front.words, 4);
});

test('double blank lines mark scenes when single blank lines separate paragraphs', () => {
  const text = ['Chapter 1', '', para(1), '', para(2), '', '', para(3), '', para(4), '', para(5), '', para(6)].join('\n');
  const r = P.parseText(text);
  assert.equal(r.chapters[0].scenes, 2);
});

test('the "Find chapters by" setting can force a rule', () => {
  const text = ['Chapter 1', '', para(1), '', '# Notes', '', para(2), '', 'Chapter 2', '', para(3)].join('\n');
  assert.equal(P.parseText(text, { rule: 'keyword' }).chapters.length, 2);
  assert.equal(P.parseText(text, { rule: 'markdown' }).chapters.length, 1);
  assert.equal(P.parseText(text, { rule: 'none' }).chapters.length, 0);
});

/* ---------- Bytes and names ---------- */

test('decode handles UTF-8, UTF-16 and older Windows text', () => {
  const utf8 = new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from('Mira’s road', 'utf8')]);
  assert.deepEqual(P.decode(utf8), { text: 'Mira’s road', encoding: 'UTF-8' });
  const utf16 = new Uint8Array([0xff, 0xfe, ...Buffer.from('Chapter 1', 'utf16le')]);
  assert.deepEqual(P.decode(utf16), { text: 'Chapter 1', encoding: 'UTF-16' });
  const cp1252 = new Uint8Array([0x93, 0x52, 0x75, 0x6e, 0x94, 0x20, 0x63, 0x61, 0x66, 0xe9]);
  assert.deepEqual(P.decode(cp1252), { text: '“Run” café', encoding: 'Windows-1252' });
});

test('nameInfo reads book numbers and titles from names', () => {
  assert.deepEqual(P.nameInfo('Book 2 - Ashfen.txt'), { number: 2, title: 'Ashfen' });
  assert.deepEqual(P.nameInfo('01_the_long_road.txt'), { number: 1, title: 'The Long Road' });
  assert.deepEqual(P.nameInfo('The Ember Road (Book 1).txt'), { number: 1, title: 'The Ember Road' });
  assert.deepEqual(P.nameInfo('Book One: The Ember Road'), { number: 1, title: 'The Ember Road' });
  assert.deepEqual(P.nameInfo('Book of Ashes.txt'), { number: null, title: 'Book of Ashes' });
});

test('chapterNameInfo reads chapter files', () => {
  assert.deepEqual(P.chapterNameInfo('Chapter 03 - The Fire.txt'), { kind: 'chapter', number: 3, title: 'The Fire' });
  assert.deepEqual(P.chapterNameInfo('Ember Road ch 7.txt'), { kind: 'chapter', number: 7, title: '' });
  assert.equal(P.chapterNameInfo('00 Prologue.txt').kind, 'prologue');
  assert.deepEqual(P.chapterNameInfo('12.txt'), { kind: 'chapter', number: 12, title: '' });
  assert.deepEqual(P.chapterNameInfo('04 - Saltmere.txt'), { kind: 'chapter', number: 4, title: 'Saltmere' });
});

test('labelFor', () => {
  assert.equal(P.labelFor({ kind: 'chapter', number: 3 }), 'Chapter 3');
  assert.equal(P.labelFor({ kind: 'chapter', number: null }), 'Chapter');
  assert.equal(P.labelFor({ kind: 'interlude', number: 2 }), 'Interlude 2');
  assert.equal(P.labelFor({ kind: 'extra', name: 'Glossary' }), 'Glossary');
  assert.equal(P.labelFor({ kind: 'opening' }), 'Opening');
});

/* ---------- Books and imports ---------- */

const file = (path, text, encoding = 'UTF-8') => ({ path, name: path.split('/').pop(), text, encoding });

test('a folder of chapter files becomes one book, in chapter order', () => {
  const files = ['Chapter Ten', 'Chapter Two', 'Chapter One', 'Prologue', 'Chapter Three'].map((n, i) =>
    file('Book 1 - The Ember Road/' + n + '.txt', 'The heading is in the file name\n\n' + para(i)));
  const plan = P.planImport(files);
  assert.equal(plan.length, 1);
  assert.deepEqual([plan[0].number, plan[0].title], [1, 'The Ember Road']);
  assert.deepEqual(plan[0].files.map((f) => f.name), ['Prologue.txt', 'Chapter One.txt', 'Chapter Two.txt', 'Chapter Three.txt', 'Chapter Ten.txt']);
  const book = P.buildBook(plan[0].files);
  assert.deepEqual(book.chapters.map((c) => [c.label, c.title]), [
    ['Prologue', 'The heading is in the file name'], ['Chapter 1', 'The heading is in the file name'],
    ['Chapter 2', 'The heading is in the file name'], ['Chapter 3', 'The heading is in the file name'],
    ['Chapter 10', 'The heading is in the file name']
  ]);
  assert.ok(book.warnings.some((w) => w.includes('jump from 3 to 10')));
});

test('whole-book files become separate books', () => {
  const book = (n) => ['Chapter 1', '', para(n), '', 'Chapter 2', '', para(n + 1)].join('\n');
  const plan = P.planImport([file('Books/02 Ashfen.txt', book(1)), file('Books/01 The Ember Road.txt', book(3))]);
  assert.deepEqual(plan.map((b) => [b.number, b.title, b.files.length]), [[1, 'The Ember Road', 1], [2, 'Ashfen', 1]]);
});

test('chapter files from two books in one folder are split by name', () => {
  const files = [];
  for (let i = 1; i <= 3; i++) {
    files.push(file('drafts/Ember Road ch ' + i + '.txt', para(i)));
    files.push(file('drafts/Ashfen ch ' + i + '.txt', para(i + 10)));
  }
  const plan = P.planImport(files);
  assert.deepEqual(plan.map((b) => [b.title, b.files.length]).sort(), [['Ashfen', 3], ['Ember Road', 3]]);
  assert.deepEqual(P.planImport(files, 'single').length, 1);
  assert.deepEqual(P.planImport(files, 'books').length, 6);
});

test('a manuscript saved across several files is one book', () => {
  const run = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => 'Chapter ' + (from + k) + '\n\n' + paras(from + k, 3).join('\n\n')).join('\n\n');
  const plan = P.planImport([file('Ember Road 11-15.txt', run(11, 15)), file('Ember Road 1-10.txt', run(1, 10))]);
  assert.equal(plan.length, 1);
  assert.deepEqual(plan[0].files.map((f) => f.name), ['Ember Road 1-10.txt', 'Ember Road 11-15.txt']);
  assert.equal(P.buildBook(plan[0].files).chapters.length, 15);
  // Two books whose names say so stay apart, even when the numbering runs on.
  const two = P.planImport([file('Book 1.txt', run(1, 10)), file('Book 2.txt', run(11, 15))]);
  assert.deepEqual(two.map((b) => [b.title, b.number]), [['Book 1', 1], ['Book 2', 2]]);
});

test('a whole book among chapter files becomes a book of its own', () => {
  const chapter = (n) => 'Chapter ' + n + '\n\n' + paras(n, 300).join('\n\n');
  const whole = file('Writing/Book 1 - The Ember Road.txt', [1, 2, 3, 4, 5].map(chapter).join('\n\n'));
  const loose = [1, 2, 3, 4].map((n) => file('Writing/Book 2 ch ' + n + '.txt', paras(n, 3).join('\n\n')));
  const plan = P.planImport([whole, ...loose]);
  assert.deepEqual(plan.map((b) => [b.number, b.files.length]).sort(), [[1, 1], [2, 4]]);
});

test('a file of several chapters next to another book’s chapter files is its own book', () => {
  const ember = file('The Ember Road.txt', [1, 2, 3].map((n) => 'Chapter ' + n + '\n\n' + para(n)).join('\n\n'));
  const ashfen = ['Ashfen ch 2.txt', 'Ashfen Prologue.txt', 'Ashfen ch 1.txt', 'Ashfen ch 3.txt'].map((n, i) => file(n, para(i + 10)));
  const plan = P.planImport([ember, ...ashfen]);
  assert.deepEqual(plan.map((b) => [b.title, b.files.map((f) => f.name)]).sort(), [
    ['Ashfen', ['Ashfen Prologue.txt', 'Ashfen ch 1.txt', 'Ashfen ch 2.txt', 'Ashfen ch 3.txt']],
    ['The Ember Road', ['The Ember Road.txt']]
  ]);
  assert.equal(P.planImport([ember, ...ashfen], 'chapters').length, 1);
});

test('text before the first chapter is kept when it reads like prose', () => {
  const long = Array.from({ length: 12 }, (_, i) => para(i)).join('\n\n');
  const f = file('book.txt', long + '\n\nChapter 1\n\n' + para(20) + '\n\nChapter 2\n\n' + para(21));
  const auto = P.buildBook([f]);
  assert.equal(auto.chapters[0].label, 'Opening');
  assert.ok(auto.frontKept);
  const dropped = P.buildBook([f], { keepFront: 'drop' });
  assert.equal(dropped.chapters[0].label, 'Chapter 1');
  assert.ok(dropped.frontWords > 300);
});

test('buildBook does not let edits leak into its cache', () => {
  const f = file('book.txt', ['Chapter 1', '', para(1), '', 'Chapter 2', '', para(2)].join('\n'));
  const a = P.buildBook([f]);
  a.chapters[0].title = 'Changed';
  const b = P.buildBook([f]);
  assert.equal(b.chapters[0].title, '');
});

test('chapterStats counts words and scenes', () => {
  assert.deepEqual(P.chapterStats('One two three.\n\n* * *\n\nFour five.'), { words: 5, scenes: 2, firstLine: 'One two three.' });
  assert.equal(P.countWords('Don’t stop—well-known words, 12 of them'), 7);
});

test('spotNames finds repeated names and who speaks', () => {
  const ch1 = ['“Run,” Mira said. She followed Oren to Saltmere.', 'Later Mira and Oren reached the docks of Saltmere.',
    'The tide turned while Mira watched.'].join('\n\n');
  const ch2 = ['“Stay,” said Oren. The boats left Saltmere at dawn.', 'Then Mira went home. The fire burned low.'].join('\n\n');
  const names = P.spotNames([ch1, ch2]);
  const byName = Object.fromEntries(names.map((n) => [n.name, n]));
  assert.deepEqual(Object.keys(byName).sort(), ['Mira', 'Oren', 'Saltmere']);
  assert.equal(byName.Mira.speaks, 1);
  assert.equal(byName.Oren.speaks, 1);
  assert.equal(byName.Saltmere.chapters, 2);
  // Pronouns and the like aren't names, however often they "speak" after dialogue.
  const chatty = Array.from({ length: 6 }, () => '“Wait,” She said. “Now,” He asked, and Mister Oren said, “Oops,” Mommy cried. The IDs, the IDs.').join('\n\n');
  const found = P.spotNames([chatty, chatty]).map((n) => n.name);
  assert.deepEqual(found, ['Oren']);
});
