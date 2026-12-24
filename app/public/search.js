/*
  Writing Planning Tool: search, worked out.

  Plain functions that neither save nor draw anything, so the page (window.Search), the server
  and the tests in app/tests (through require()) all use the same code: reading what was typed
  into the search box, finding it in a piece of text, cutting a short excerpt around what was
  found, and the retcon check's guess at sentences that still have a fact's old wording.

  What can be typed is described in README.md, under Search. The filters and the words they
  take are FILTERS, TYPES, PARTS and STATUSES below; capitals, accents, curly quotes and dashes
  never matter (fold).
*/
'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Search = api;
})(typeof self !== 'undefined' ? self : this, function () {
  /* ---------- Folding ---------- */

  // Characters searched as another: curly quotes and apostrophes, and dashes.
  const SAME = {
    '\u2018': "'", '\u2019': "'", '\u201a': "'", '\u201b': "'", '\u02bc': "'", '\u2032': "'",
    '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u201f': '"', '\u00ab': '"', '\u00bb': '"', '\u2033': '"',
    '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2013': '-', '\u2014': '-', '\u2015': '-', '\u2212': '-'
  };
  const ASCII = new Uint16Array(128);
  for (let c = 0; c < 128; c++) ASCII[c] = c >= 65 && c <= 90 ? c + 32 : c >= 9 && c <= 13 ? 32 : c;
  const units = new Map();
  function foldUnit(c) {
    if (c >= 0xd800 && c <= 0xdfff) return c; // half of an emoji or a rare letter: kept as it is
    let v = units.get(c);
    if (v === undefined) {
      const ch = String.fromCharCode(c);
      if (SAME[ch]) v = SAME[ch].charCodeAt(0);
      else if (/\s/.test(ch)) v = 32;
      else {
        const d = ch.normalize('NFD');
        const base = d.length > 1 && /^\P{M}\p{M}+$/u.test(d) ? d[0] : ch;
        const low = base.toLowerCase();
        v = (low.length === 1 ? low : base).charCodeAt(0);
      }
      units.set(c, v);
    }
    return v;
  }

  // Text as it's searched: lower case, without accents, with straight quotes, plain hyphens and
  // plain spaces. Every character becomes exactly one, so a place found in the folded text is
  // the same place in the text itself.
  function fold(s) {
    s = String(s == null ? '' : s);
    const n = s.length;
    const out = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      const c = s.charCodeAt(i);
      out[i] = c < 128 ? ASCII[c] : foldUnit(c);
    }
    let r = '';
    for (let i = 0; i < n; i += 4096) r += String.fromCharCode.apply(null, out.subarray(i, Math.min(n, i + 4096)));
    return r;
  }

  /* ---------- Reading what was typed ---------- */

  const FILTERS = ['type', 'in', 'status', 'before', 'after', 'book'];
  // The words for each kind of thing: the wiki's categories, then planning, then chapters.
  const TYPES = {
    people: ['person', 'people', 'character', 'characters'],
    races: ['race', 'races', 'species'],
    places: ['place', 'places', 'location', 'locations', 'city', 'cities', 'town', 'towns'],
    magic: ['magic', 'magics', 'spell', 'spells'],
    factions: ['faction', 'factions', 'group', 'groups'],
    items: ['item', 'items', 'object', 'objects', 'thing', 'things'],
    events: ['event', 'events'],
    cultures: ['culture', 'cultures'],
    lore: ['lore'],
    idea: ['idea', 'ideas'],
    scene: ['scene', 'scenes', 'card', 'cards'],
    thread: ['thread', 'threads'],
    chapter: ['chapter', 'chapters']
  };
  const PARTS = {
    chapters: ['chapters', 'chapter', 'books', 'book', 'manuscript'],
    wiki: ['wiki', 'pages', 'page'],
    planning: ['planning', 'plan', 'plans']
  };
  const STATUSES = {
    draft: ['draft', 'drafts', 'pencil', 'pencilled', 'penciled', 'open'],
    canon: ['canon'],
    dropped: ['dropped'],
    planned: ['planned'],
    written: ['written'],
    'needs-proofreading': ['proofreading', 'needs-proofreading', 'unproofread'],
    proofread: ['proofread']
  };
  const lookup = (table, word) => Object.keys(table).find((k) => table[k].includes(word)) || null;

  // What was typed, read: { words, filters, notes, empty }. words are { text, exact }, with
  // text folded; exact words were in quotes. filters has a Set for type, in, status and book
  // (null when not given), a number for before and after, and none: true when a filter can't
  // match anything. notes say, a sentence each, what couldn't be understood. A filter with
  // nothing after its colon yet is left out (it's still being typed).
  function parse(query) {
    const s = String(query == null ? '' : query);
    const words = [], notes = [];
    const filters = { type: null, in: null, status: null, book: null, before: null, after: null, none: false };
    const add = (key, v) => (filters[key] || (filters[key] = new Set())).add(v);
    const wrong = (note) => {
      filters.none = true;
      if (!notes.includes(note)) notes.push(note);
    };
    const re = /([A-Za-z]+):(?:"([^"]*)"?|“([^”]*)”?|(\S*))|"([^"]*)"?|“([^”]*)”?|(\S+)/g;
    let m;
    while ((m = re.exec(s))) {
      const key = m[1] !== undefined ? m[1].toLowerCase() : null;
      if (key && FILTERS.includes(key)) {
        const raw = (m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4]).trim();
        const v = fold(raw).replace(/\s+/g, ' ').trim();
        if (!v) continue;
        if (key === 'type') {
          const t = lookup(TYPES, v);
          if (t) add('type', t);
          else wrong('“type:' + raw + '” isn’t a kind of thing to search for. Try type:person, place, magic, faction, item, event, culture, lore, idea, scene, thread or chapter.');
        } else if (key === 'in') {
          const p = lookup(PARTS, v);
          if (p) add('in', p);
          else wrong('“in:' + raw + '” isn’t a part of the library. Search in:chapters, in:wiki or in:planning.');
        } else if (key === 'status') {
          const st = lookup(STATUSES, v);
          if (st) add('status', st);
          else wrong('“status:' + raw + '” isn’t a status. Try status:draft, canon, dropped, planned, written, proofreading or proofread.');
        } else if (key === 'before' || key === 'after') {
          if (!/^-?\d{1,9}$/.test(v)) wrong('“' + key + ':' + raw + '” needs a year as a whole number, such as ' + key + ':409.');
          else if (key === 'before') filters.before = filters.before == null ? Number(v) : Math.min(filters.before, Number(v));
          else filters.after = filters.after == null ? Number(v) : Math.max(filters.after, Number(v));
        } else {
          add('book', v);
        }
        continue;
      }
      const exact = m[5] !== undefined || m[6] !== undefined;
      let text = fold(exact ? (m[5] !== undefined ? m[5] : m[6]) : m[0]).replace(/\s+/g, ' ').trim();
      if (!exact) text = text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      if (text && !words.some((w) => w.text === text && w.exact === exact)) words.push({ text, exact });
    }
    const filtered = filters.none || FILTERS.some((k) => filters[k] != null);
    return { words, filters, notes, empty: !words.length && !filtered };
  }

  /* ---------- Finding ---------- */

  const WORD = '[\\p{L}\\p{N}]';
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A word's pattern in folded text: from the start of a word, and for exact words to its end.
  const pattern = (w) => '(?<!' + WORD + ')' + w.text.split(' ').map(escapeRe).join('\\s+') + (w.exact ? '(?!' + WORD + ')' : '');

  // Finds the words of a search in folded text, or answers null when there are no words.
  function compile(words) {
    if (!words || !words.length) return null;
    const each = words.map((w) => new RegExp(pattern(w), 'u'));
    // The longest first, so "thornwick" wins over "thorn" where both fit.
    const any = new RegExp(words.slice().sort((a, b) => b.text.length - a.text.length).map(pattern).join('|'), 'gu');
    return {
      size: words.length,
      // Which of the words are in the text: a true or false for each.
      found: (f) => each.map((re) => re.test(f)),
      // Whether every word is in the text.
      all: (f) => each.every((re) => re.test(f)),
      // Where the words are: [start, end] pairs in order, up to limit of them.
      ranges(f, limit) {
        const out = [];
        any.lastIndex = 0;
        let m;
        while ((!limit || out.length < limit) && (m = any.exec(f))) out.push([m.index, m.index + m[0].length]);
        return out;
      }
    };
  }

  // A short piece of a text around the first place something was found ({ text, marks }, the
  // marks being [start, end] pairs in the piece), cut at spaces, with … where it was cut. Line
  // breaks become spaces. ranges are where things were found in the text (from compile).
  function excerpt(text, ranges, max) {
    const s = String(text == null ? '' : text).replace(/\s/g, ' ');
    const size = max || 200;
    const first = ranges && ranges.length ? ranges[0] : null;
    let start = 0, end = s.length;
    if (end > size) {
      start = first ? Math.max(0, first[0] - Math.round(size / 3)) : 0;
      end = Math.min(s.length, start + size);
      start = Math.max(0, end - size);
      if (start > 0) {
        const sp = s.indexOf(' ', start);
        if (sp >= 0 && sp - start < 30 && (!first || sp < first[0])) start = sp + 1;
      }
      if (end < s.length) {
        const sp = s.lastIndexOf(' ', end);
        if (sp > start && end - sp < 30 && (!first || sp >= first[1])) end = sp;
      }
    }
    while (start < end && s[start] === ' ') start++;
    while (end > start && s[end - 1] === ' ') end--;
    const lead = s.slice(0, start).trim() ? '…' : '';
    const shift = lead.length - start;
    return {
      text: lead + s.slice(start, end) + (s.slice(end).trim() ? '…' : ''),
      marks: (ranges || []).filter((r) => r[0] >= start && r[1] <= end).map((r) => [r[0] + shift, r[1] + shift])
    };
  }

  // Whether book:value means this book ({ title, number }): its number, or words of its title.
  function bookMatches(value, book) {
    const v = fold(value).replace(/\s+/g, ' ').trim();
    if (!v) return false;
    if (/^\d+$/.test(v)) return book.number != null && book.number === Number(v);
    return compile([{ text: v, exact: false }]).all(fold(book.title));
  }

  /* ---------- The retcon check ---------- */

  const COMMON = new Set(('a about after again all also an and any are as at be because been before being but by can could ' +
    'did do does down during each even ever for from had has have he her here hers him his how i if in into is it its just ' +
    'like made make many me more most much my no nor not now of off on once one only or other our out over own same she ' +
    'should so some such than that the their them then there these they this those through to too under until up upon very ' +
    'was we were what when where which while who whom why will with would yet you your').split(' '));

  // The words of a text: { word (folded), capital (it starts with a capital letter), first (it
  // starts the text, or a part of it after a comma, a bracket and so on) }.
  function wordsIn(text) {
    const s = String(text == null ? '' : text);
    const out = [];
    const re = /[\p{L}\p{N}](?:[\p{L}\p{N}'’-]*[\p{L}\p{N}])?/gu;
    let m, last = 0;
    while ((m = re.exec(s))) {
      out.push({ word: fold(m[0]), capital: /^\p{Lu}/u.test(m[0]), first: !out.length || /[,;:()/\-–—.!?]/.test(s.slice(last, m.index)) });
      last = m.index + m[0].length;
    }
    return out;
  }

  // What the retcon check looks for, for one retcon note ({ fact, was, now }): old, the words of
  // the old value that aren't in the new one, and near, what has to be in the same sentence for
  // it to count. near is the fact's name, as the start of a word ("eye" for Eyes); for a number
  // or a name (a capital in the middle of the value, or a name in known, every page's names
  // folded) it's the page's names too (names, as nameForms gives them). null when there's
  // nothing to look for: every word of the old value is still in the new one.
  function retconTerms(note, names, known) {
    const spaced = (s) => ' ' + fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
    // "grey-green" keeps "grey" and "green" too.
    const now = new Set(wordsIn(note.now).flatMap((w) => [w.word].concat(w.word.split(/['-]/))));
    const label = [];
    for (const w of wordsIn(note.fact)) {
      if (w.word.length < 3 || COMMON.has(w.word)) continue;
      const stem = w.word.length > 3 && /[^s]s$/.test(w.word) ? w.word.slice(0, -1) : w.word;
      if (!label.includes(stem)) label.push(stem);
    }
    const own = new Set();
    for (const n of names || []) for (const w of wordsIn(n)) own.add(w.word);
    const was = spaced(note.was);
    const named = new Set();
    for (const k of known || []) {
      const n = spaced(k);
      if (n.trim() && was.includes(n)) for (const w of n.trim().split(' ')) named.add(w);
    }
    const old = [];
    let specific = false;
    for (const w of wordsIn(note.was)) {
      const digit = /\p{N}/u.test(w.word);
      if (now.has(w.word) || COMMON.has(w.word) || old.includes(w.word) || (w.word.length < 3 && !digit)) continue;
      // The fact's own name, or the page's, isn't evidence of the old value.
      if (label.some((l) => w.word.startsWith(l)) || own.has(w.word)) continue;
      old.push(w.word);
      if (digit || named.has(w.word) || (w.capital && !w.first)) specific = true;
    }
    if (!old.length) return null;
    const near = label.map((text) => ({ text, exact: false }));
    if (specific) {
      for (const n of names || []) {
        const text = fold(n).replace(/\s+/g, ' ').trim();
        if (text && !near.some((x) => x.text === text)) near.push({ text, exact: true });
      }
    }
    return near.length ? { old, near } : null;
  }

  // The finders for retconQuotes, from what retconTerms answered.
  function retconMatcher(terms) {
    return { old: compile(terms.old.map((text) => ({ text, exact: true }))), near: compile(terms.near) };
  }

  // Where each sentence of a text starts and ends: [start, end] pairs.
  function sentences(text) {
    const out = [];
    const re = /[^.!?…]*[.!?…]+["')\]]*|[^.!?…]+$/g;
    let m;
    while ((m = re.exec(text))) out.push([m.index, m.index + m[0].length]);
    return out;
  }

  // The sentences of a paragraph that have an old word with something near it (see
  // retconTerms), as excerpts with the old words marked: up to limit of them.
  function retconQuotes(text, folded, matcher, limit) {
    if (!matcher.old.ranges(folded, 1).length) return [];
    const out = [];
    for (const [a, b] of sentences(folded)) {
      const f = folded.slice(a, b);
      const r = matcher.old.ranges(f);
      if (!r.length || !matcher.near.ranges(f, 1).length) continue;
      out.push(excerpt(text.slice(a, b), r, 180));
      if (limit && out.length >= limit) break;
    }
    return out;
  }

  return {
    FILTERS, TYPES, PARTS, STATUSES, fold, parse, compile, excerpt, bookMatches,
    wordsIn, retconTerms, retconMatcher, sentences, retconQuotes
  };
});
