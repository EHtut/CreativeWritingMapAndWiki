/*
  Writing Planning Tool: planning, worked out.

  The plot-thread ledger and the notes beside it, from the books' chapters, the scene cards and
  the threads. Plain functions that neither save nor draw anything, so the page (window.Plan),
  the server and the tests in app/tests (through require()) all use the same code.

  Words used here:
  - A thread is "on the page" in a chapter when you've marked that chapter for it.
  - It is "planned" for a chapter when a scene card that isn't written yet is for that chapter
    and lists the thread.
  - A column is one chapter of a book in the ledger, or a chapter that scene cards are planned
    for but that isn't in the book yet.
*/
'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Plan = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // Thread colours. The page has a light-page and a dark-page shade of each (--t-<name>).
  const COLOURS = ['red', 'blue', 'gilt', 'green', 'violet', 'teal', 'orange', 'rose'];
  const COLOUR_NAMES = { red: 'Red', blue: 'Blue', gilt: 'Gold', green: 'Green', violet: 'Violet', teal: 'Teal', orange: 'Orange', rose: 'Rose' };
  const BACK_MATTER = new Set(['epilogue', 'afterword', 'postscript', 'coda', 'extra']);
  const SHORT = { prologue: 'Pro', epilogue: 'Epi', interlude: 'Int', afterword: 'Aft', foreword: 'Fwd', preface: 'Pre',
    introduction: 'Intro', coda: 'Coda', postscript: 'PS', opening: 'Op', part: 'Part' };

  const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

  // The number a writer would call each chapter: its heading number ("Chapter 12" is 12), or,
  // in a book whose chapters have no numbers, its place among the chapters. Prologues,
  // interludes and the like get null.
  function chapterNumbers(chapters) {
    const numbered = chapters.some((c) => c.kind === 'chapter' && c.number != null);
    let n = 0;
    return chapters.map((c) => {
      if (c.kind !== 'chapter') return null;
      n++;
      return numbered ? (c.number != null ? c.number : null) : n;
    });
  }

  // The chapter of a book that a scene card's chapter number points at, or null.
  function chapterFor(chapters, number) {
    if (number == null) return null;
    const i = chapterNumbers(chapters).indexOf(number);
    return i < 0 ? null : chapters[i];
  }

  // The ledger's columns for one book: its chapters in order, plus a column for each chapter
  // that scene cards are planned for but that isn't in the book yet, put in by its number
  // (after chapter 20 and before the epilogue, say).
  function bookColumns(book, scenes) {
    const nums = chapterNumbers(book.chapters);
    const cols = book.chapters.map((c, i) => ({ key: c.id, chapter: c, number: nums[i] }));
    const have = new Set(nums.filter((n) => n != null));
    const wanted = new Set();
    for (const s of scenes) {
      if (s.book === book.id && !s.done && s.chapter != null && !have.has(s.chapter)) wanted.add(s.chapter);
    }
    for (const n of Array.from(wanted).sort((a, b) => a - b)) {
      let at = cols.findIndex((c) => c.number != null && c.number > n);
      if (at < 0) {
        let last = -1;
        cols.forEach((c, i) => { if (c.number != null) last = i; });
        if (last >= 0) at = last + 1;
        else {
          at = cols.findIndex((c) => c.chapter && BACK_MATTER.has(c.chapter.kind));
          if (at < 0) at = cols.length;
        }
      }
      cols.splice(at, 0, { key: 'n' + n, chapter: null, number: n });
    }
    return cols;
  }

  // What a column is called: "Chapter 12", "Prologue", or "Chapter 13" for a planned one.
  function columnName(col) {
    if (col.number != null) return 'Chapter ' + col.number;
    return col.chapter.label || 'Chapter';
  }

  // The same, inside a sentence: "chapter 12", "the prologue".
  function columnInText(col) {
    if (col.number != null) return 'chapter ' + col.number;
    return 'the ' + (col.chapter.label || 'chapter').toLowerCase();
  }

  // A column's heading in the ledger, short enough for a narrow column: "12", "Pro", "Int2".
  function columnShort(col) {
    if (col.number != null) return String(col.number);
    const c = col.chapter;
    if (c.kind === 'chapter') return '·';
    const base = SHORT[c.kind] || String(c.label || '?').slice(0, 3);
    return c.number != null ? base + c.number : base;
  }

  // Where one thread is in one book, column by column: 2 on the page, 1 planned, 0 not there.
  function threadCells(thread, bookId, cols, scenes) {
    const marks = new Set(thread.marks || []);
    const planned = new Set();
    for (const s of scenes) {
      if (s.book !== bookId || s.done || s.chapter == null || !(s.threads || []).includes(thread.id)) continue;
      planned.add(s.chapter);
    }
    return cols.map((c) => (c.chapter && marks.has(c.chapter.id) ? 2 : c.number != null && planned.has(c.number) ? 1 : 0));
  }

  // How many written chapters can go by without a thread before its note asks after it.
  const quietAfter = (chapterCount) => Math.max(3, Math.round(chapterCount / 5));

  // A short note on one thread in one book. earlier: whether it's on the page in an earlier
  // book. tone is 'warn' for a gap worth a look, 'done' for a wrapped-up thread, '' otherwise.
  function bookNote(thread, cells, cols, earlier) {
    const onPage = [], planned = [];
    cells.forEach((v, i) => {
      if (v === 2) onPage.push(i);
      else if (v === 1) planned.push(i);
    });
    if (thread.resolved) {
      return { text: onPage.length ? 'Wrapped up. Last on the page in ' + columnInText(cols[onPage[onPage.length - 1]]) : 'Wrapped up', tone: 'done' };
    }
    if (!onPage.length && !planned.length) return { text: earlier ? 'Not in this book yet' : 'Not on the page yet', tone: '' };
    if (!onPage.length) return { text: 'Planned from ' + columnInText(cols[planned[0]]), tone: '' };
    const last = onPage[onPage.length - 1];
    const written = cols.filter((c) => c.chapter).length;
    let gap = 0;
    for (let i = last + 1; i < cols.length; i++) if (cols[i].chapter) gap++;
    if (gap >= quietAfter(written)) {
      const next = planned.find((i) => i > last);
      return next != null
        ? { text: 'Quiet since ' + columnInText(cols[last]) + ', planned again for ' + columnInText(cols[next]), tone: '' }
        : { text: 'Quiet since ' + columnInText(cols[last]), tone: 'warn' };
    }
    return { text: 'On the page in ' + count(onPage.length, 'chapter') + (planned.length ? ', planned for ' + planned.length + ' more' : ''), tone: '' };
  }

  // Whether a thread has a row in a book's ledger: every thread does, except a wrapped-up one
  // with nothing in that book.
  const showsIn = (thread, cells) => !thread.resolved || cells.some((v) => v > 0);

  // One thread across the whole series, book by book: the chapters it's on the page in and the
  // scene cards that plan it. state: 2 on the page, 1 only planned, 0 neither.
  function seriesCells(thread, books, scenes) {
    const marks = new Set(thread.marks || []);
    return books.map((b) => {
      const onPage = b.chapters.filter((c) => marks.has(c.id)).length;
      const planned = scenes.filter((s) => s.book === b.id && !s.done && (s.threads || []).includes(thread.id)).length;
      return { onPage, planned, state: onPage ? 2 : planned ? 1 : 0 };
    });
  }

  // "Book 2", or the title for a book without a number.
  const bookShort = (b) => (b.number != null ? 'Book ' + b.number : '“' + b.title + '”');

  // A short note on one thread across the series, with the same tones as bookNote.
  function seriesNote(thread, cells, books) {
    const inBooks = [];
    cells.forEach((c, i) => { if (c.onPage) inBooks.push(i); });
    if (thread.resolved) return { text: inBooks.length ? 'Wrapped up in ' + bookShort(books[inBooks[inBooks.length - 1]]) : 'Wrapped up', tone: 'done' };
    if (!inBooks.length) {
      const p = cells.findIndex((c) => c.planned);
      return { text: p >= 0 ? 'Planned in ' + bookShort(books[p]) : 'Not on the page yet', tone: '' };
    }
    const last = inBooks[inBooks.length - 1];
    let since = 0;
    for (let i = last + 1; i < books.length; i++) if (books[i].chapters.length) since++;
    if (since >= 2) {
      const next = cells.findIndex((c, i) => i > last && c.planned);
      return next >= 0
        ? { text: 'Quiet since ' + bookShort(books[last]) + ', planned again in ' + bookShort(books[next]), tone: '' }
        : { text: 'Quiet since ' + bookShort(books[last]), tone: 'warn' };
    }
    if (inBooks.length === 1) return { text: 'In ' + bookShort(books[last]), tone: '' };
    return { text: 'In ' + inBooks.length + ' books, ' + bookShort(books[inBooks[0]]) + ' to ' + bookShort(books[last]), tone: '' };
  }

  // Threads in the order they first come up in the series: first on the page, then threads
  // that are only planned, then ones that aren't anywhere yet, each in the order they were made.
  function threadOrder(threads, books, scenes) {
    const where = new Map();
    books.forEach((b, bi) => b.chapters.forEach((c, ci) => where.set(c.id, [bi, ci])));
    const bookAt = new Map(books.map((b, i) => [b.id, i]));
    const keyOf = (t, i) => {
      let best = null;
      for (const m of t.marks || []) {
        const p = where.get(m);
        if (p && (!best || p[0] < best[0] || (p[0] === best[0] && p[1] < best[1]))) best = p;
      }
      if (best) return [0, best[0], best[1], i];
      for (const s of scenes) {
        if (s.done || !(s.threads || []).includes(t.id) || !bookAt.has(s.book)) continue;
        const p = [bookAt.get(s.book), s.chapter != null ? s.chapter : 1e9];
        if (!best || p[0] < best[0] || (p[0] === best[0] && p[1] < best[1])) best = p;
      }
      if (best) return [1, best[0], best[1], i];
      return [2, 0, 0, i];
    };
    const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3];
    return threads.map((t, i) => ({ t, k: keyOf(t, i) })).sort((a, b) => cmp(a.k, b.k)).map((x) => x.t);
  }

  // The first colour no thread has yet, or else the one used least.
  function nextColour(threads) {
    const used = new Map(COLOURS.map((c) => [c, 0]));
    for (const t of threads) if (used.has(t.colour)) used.set(t.colour, used.get(t.colour) + 1);
    let best = COLOURS[0];
    for (const c of COLOURS) if (used.get(c) < used.get(best)) best = c;
    return best;
  }

  return {
    COLOURS, COLOUR_NAMES, chapterNumbers, chapterFor, bookColumns, columnName, columnInText, columnShort, threadCells,
    quietAfter, bookNote, showsIn, seriesCells, bookShort, seriesNote, threadOrder, nextColour
  };
});
