// Tests for app/public/plan.js: the plot-thread ledger and its notes.
// Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Plan = require('../public/plan.js');

const ch = (id, kind, number, label) => ({ id, kind, number, label: label || (kind === 'chapter' ? 'Chapter' + (number != null ? ' ' + number : '') : kind) });
const book = {
  id: 'b1',
  chapters: [ch('p', 'prologue', null, 'Prologue'), ch('c1', 'chapter', 1), ch('c2', 'chapter', 2), ch('c3', 'chapter', 3),
    ch('c4', 'chapter', 4), ch('c5', 'chapter', 5), ch('e', 'epilogue', null, 'Epilogue')]
};
const card = (over) => Object.assign({ id: 's' + Math.random(), book: 'b1', chapter: null, threads: [], done: null }, over);

test('chapter numbers come from headings, or from order when a book has none', () => {
  assert.deepEqual(Plan.chapterNumbers(book.chapters), [null, 1, 2, 3, 4, 5, null]);
  const titled = [ch('a', 'prologue', null), ch('b', 'chapter', null), ch('c', 'chapter', null)];
  assert.deepEqual(Plan.chapterNumbers(titled), [null, 1, 2]);
  assert.equal(Plan.chapterFor(titled, 2).id, 'c');
  assert.equal(Plan.chapterFor(book.chapters, 4).id, 'c4');
  assert.equal(Plan.chapterFor(book.chapters, 9), null);
  assert.equal(Plan.chapterFor(book.chapters, null), null);
});

test('planned chapters get columns in the right place', () => {
  const cols = Plan.bookColumns(book, [card({ chapter: 7 }), card({ chapter: 6 }), card({ chapter: 3 }), card({ chapter: 8, done: '2026-12-20' }), card({ chapter: 9, book: 'other' })]);
  assert.deepEqual(cols.map((c) => c.key), ['p', 'c1', 'c2', 'c3', 'c4', 'c5', 'n6', 'n7', 'e']);
  assert.deepEqual(cols.map(Plan.columnShort), ['Pro', '1', '2', '3', '4', '5', '6', '7', 'Epi']);
  assert.equal(Plan.columnName(cols[7]), 'Chapter 7');
  assert.equal(Plan.columnInText(cols[0]), 'the prologue');
  const gap = Plan.bookColumns({ id: 'b1', chapters: [ch('a', 'chapter', 1), ch('b', 'chapter', 4)] }, [card({ chapter: 2 })]);
  assert.deepEqual(gap.map((c) => c.key), ['a', 'n2', 'b']);
  const empty = Plan.bookColumns({ id: 'b1', chapters: [] }, [card({ chapter: 2 }), card({ chapter: 1 })]);
  assert.deepEqual(empty.map((c) => c.key), ['n1', 'n2']);
});

test('cells show where a thread is on the page and where it is planned', () => {
  const t = { id: 't1', marks: ['c1', 'c3', 'gone'] };
  const scenes = [card({ chapter: 6, threads: ['t1'] }), card({ chapter: 3, threads: ['t1'] }), card({ chapter: 5, threads: ['t1'], done: '2026-12-20' })];
  const cols = Plan.bookColumns(book, scenes);
  assert.deepEqual(Plan.threadCells(t, 'b1', cols, scenes), [0, 2, 0, 2, 0, 0, 1, 0]);
});

test('notes ask after a thread that has gone quiet', () => {
  const many = { id: 'b1', chapters: Array.from({ length: 10 }, (_, i) => ch('c' + (i + 1), 'chapter', i + 1)) };
  const cols = Plan.bookColumns(many, []);
  const cells = (marks) => Plan.threadCells({ id: 't', marks }, 'b1', cols, []);
  assert.deepEqual(Plan.bookNote({}, cells(['c1', 'c2']), cols, false), { text: 'Quiet since chapter 2', tone: 'warn' });
  assert.deepEqual(Plan.bookNote({}, cells(['c1', 'c8']), cols, false), { text: 'On the page in 2 chapters', tone: '' });
  assert.deepEqual(Plan.bookNote({ resolved: true }, cells(['c1', 'c2']), cols, false), { text: 'Wrapped up. Last on the page in chapter 2', tone: 'done' });
  assert.deepEqual(Plan.bookNote({}, cells([]), cols, true), { text: 'Not in this book yet', tone: '' });
  assert.deepEqual(Plan.bookNote({}, cells([]), cols, false), { text: 'Not on the page yet', tone: '' });
  const scenes = [card({ chapter: 12, threads: ['t'] })];
  const cols2 = Plan.bookColumns(many, scenes);
  const c2 = Plan.threadCells({ id: 't', marks: ['c2'] }, 'b1', cols2, scenes);
  assert.deepEqual(Plan.bookNote({}, c2, cols2, false), { text: 'Quiet since chapter 2, planned again for chapter 12', tone: '' });
  const c3 = Plan.threadCells({ id: 't', marks: [] }, 'b1', cols2, scenes);
  assert.deepEqual(Plan.bookNote({}, c3, cols2, false), { text: 'Planned from chapter 12', tone: '' });
  assert.equal(Plan.quietAfter(40), 8);
  assert.equal(Plan.showsIn({ resolved: true }, [0, 0]), false);
  assert.equal(Plan.showsIn({ resolved: true }, [0, 2]), true);
  assert.equal(Plan.showsIn({}, [0, 0]), true);
});

test('across the series, threads are counted book by book', () => {
  const books = [
    { id: 'a', number: 1, title: 'One', chapters: [ch('a1', 'chapter', 1), ch('a2', 'chapter', 2)] },
    { id: 'b', number: 2, title: 'Two', chapters: [ch('b1', 'chapter', 1)] },
    { id: 'c', number: 3, title: 'Three', chapters: [ch('c1', 'chapter', 1)] },
    { id: 'd', number: null, title: 'Four', chapters: [] }
  ];
  const t = { id: 't', marks: ['a1', 'a2'] };
  const scenes = [card({ book: 'd', threads: ['t'] })];
  const cells = Plan.seriesCells(t, books, scenes);
  assert.deepEqual(cells.map((c) => c.state), [2, 0, 0, 1]);
  assert.equal(cells[0].onPage, 2);
  assert.deepEqual(Plan.seriesNote(t, cells, books), { text: 'Quiet since Book 1, planned again in “Four”', tone: '' });
  const quiet = Plan.seriesCells(t, books, []);
  assert.deepEqual(Plan.seriesNote(t, quiet, books), { text: 'Quiet since Book 1', tone: 'warn' });
  const both = Plan.seriesCells({ id: 't', marks: ['a1', 'c1'] }, books, []);
  assert.deepEqual(Plan.seriesNote({}, both, books), { text: 'In 2 books, Book 1 to Book 3', tone: '' });
  assert.deepEqual(Plan.seriesNote({ resolved: true }, both, books), { text: 'Wrapped up in Book 3', tone: 'done' });
});

test('threads are listed in the order they come up', () => {
  const books = [{ id: 'a', chapters: [ch('a1', 'chapter', 1), ch('a2', 'chapter', 2)] }, { id: 'b', chapters: [ch('b1', 'chapter', 1)] }];
  const threads = [{ id: 'none', marks: [] }, { id: 'late', marks: ['b1'] }, { id: 'planned', marks: [] }, { id: 'early', marks: ['a2', 'b1'] }, { id: 'first', marks: ['a1'] }];
  const scenes = [card({ book: 'b', chapter: 4, threads: ['planned'] })];
  assert.deepEqual(Plan.threadOrder(threads, books, scenes).map((t) => t.id), ['first', 'early', 'late', 'planned', 'none']);
});

test('new threads get a colour nobody has yet', () => {
  assert.equal(Plan.nextColour([]), 'red');
  assert.equal(Plan.nextColour([{ colour: 'red' }, { colour: 'blue' }]), 'gilt');
  const all = Plan.COLOURS.map((c) => ({ colour: c }));
  assert.equal(Plan.nextColour(all.concat({ colour: 'red' })), 'blue');
});
