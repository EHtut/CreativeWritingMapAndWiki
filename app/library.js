'use strict';
/*
  Writing Planning Tool: the library on disk.

  Everything lives in plain files under one folder (library/ next to app/ unless you start the
  server with --library):

    library.json                    the series name
    books/<01 Title>/book.json      one book: title, number, parts, and chapters with their status
    books/<01 Title>/chapters/      one .txt file per chapter: paragraphs separated by a blank line,
                                    "* * *" between scenes
    books/<01 Title>/cover.jpg      the cover picture, if one was added
    planning.json                   ideas, scene cards and plot threads (see "Planning" below)
    wiki/<Category>/<Title>.json    one wiki page (see "The wiki" below)
    wiki/pictures/<page id>/        that page's pictures, under the names they had when added
    wiki/not-names.json             words you said aren't names, left out of the names spotted
                                    in the books: { "words": [...] }
    map/map.json                    the map: the worlds, what was sketched on each, pins, pencil
                                    notes and constellations (see "The map")
    map/scan.<png, jpg…>            the scan being traced over on the map, if one was added
    originals/<date and time>/      a copy of each imported file, saved as UTF-8 text
    history/<book id>/              earlier copies of book.json and covers, saved before each change
    history/planning/               earlier copies of planning.json, the newest 100
    history/wiki/<page id>/         earlier versions of a wiki page, the newest 200
    history/map/                    earlier copies of map.json (at most one a minute, the newest
                                    100) and the last 5 scans that were replaced or removed
    trash/<date and time> <folder>/ books and wiki pages that were removed
    backups.json                    where the backups go, and what's known of them (see backup.js)
    .bringing-back/                 what one that's being brought back needs meanwhile (likewise)

  Word and scene counts are worked out from the chapter files whenever they are asked for, so
  they never go out of date. Folder and file names follow the titles, and are renamed when a
  title changes (if Windows allows it at that moment); book.json always names the real file.
  A book can start empty (planned before it's written); imports can add chapters to it later.
*/
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const Parser = require('./public/parser.js');
const Plan = require('./public/plan.js');
const Wiki = require('./public/wiki.js');
const Search = require('./public/search.js');
const Atlas = require('./public/atlas.js');
const Folk = require('./public/folk.js');

const STATUSES = ['planned', 'draft', 'written', 'needs-proofreading', 'proofread'];
const KINDS = ['chapter', 'prologue', 'epilogue', 'interlude', 'afterword', 'foreword', 'preface', 'introduction',
  'coda', 'postscript', 'extra', 'part', 'opening'];
const COVER_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const COVER_RE = /^cover\.(jpg|jpeg|png|webp|gif)$/i;
const ID_RE = /^[a-z0-9]{4,24}$/;

class LibraryError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newId = () => crypto.randomBytes(5).toString('hex');

function stamp() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}`;
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
// A name Windows accepts for a file or folder.
function safeName(s, max) {
  let out = String(s).normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (out.length > max) out = out.slice(0, max).trim();
  out = out.replace(/[. ]+$/, '');
  if (!out) out = 'Untitled';
  if (RESERVED.test(out.split('.')[0])) out = '_' + out;
  return out;
}

function bookFolderName(book) {
  return safeName((book.number != null ? String(book.number).padStart(2, '0') + ' ' : '') + book.title, 80);
}

function chapterFileName(index, ch) {
  return safeName(String(index + 1).padStart(3, '0') + ' ' + Parser.labelFor(ch) + (ch.title ? ' - ' + ch.title : ''), 90) + '.txt';
}

async function exists(p) {
  try { await fsp.access(p); return true; } catch { return false; }
}

// Writes a file in one step, so a crash never leaves half a file. Retries for a moment when
// Windows (or OneDrive) briefly holds the old file open.
async function writeAtomic(file, data) {
  const tmp = file + '.tmp-' + crypto.randomBytes(4).toString('hex');
  await fsp.writeFile(tmp, data);
  for (let i = 0; ; i++) {
    try {
      await fsp.rename(tmp, file);
      return;
    } catch (e) {
      if (i >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) {
        await fsp.rm(tmp, { force: true });
        throw e;
      }
      await sleep(40 * (i + 1));
    }
  }
}

async function readJson(file) {
  return JSON.parse(await fsp.readFile(file, 'utf8'));
}

async function moveWithRetry(from, to) {
  for (let i = 0; ; i++) {
    try {
      await fsp.rename(from, to);
      return true;
    } catch (e) {
      if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) return false;
      await sleep(60 * (i + 1));
    }
  }
}

/* ---------- Checking what the app sends ---------- */

function check(cond, message) {
  if (!cond) throw new LibraryError(400, message);
}
const isText = (v, max) => typeof v === 'string' && v.length <= max;
const isNumberOrNull = (v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 9999);
const isId = (v) => typeof v === 'string' && ID_RE.test(v);

function cleanBookFields(b, partial) {
  const out = {};
  if (!partial || 'title' in b) {
    check(isText(b.title, 200) && b.title.trim(), 'A book needs a title (up to 200 characters).');
    out.title = b.title.trim();
  }
  if (!partial || 'number' in b) {
    check(b.number === undefined || isNumberOrNull(b.number), 'A book number must be a whole number or empty.');
    out.number = b.number === undefined ? null : b.number;
  }
  return out;
}

function cleanImportChapter(c) {
  check(c && typeof c === 'object', 'Each chapter must be an object.');
  check(KINDS.includes(c.kind), 'Unknown chapter kind: ' + String(c.kind).slice(0, 40));
  check(c.number === undefined || isNumberOrNull(c.number), 'A chapter number must be a whole number or empty.');
  check(c.name === undefined || isText(c.name, 200), 'A chapter name is too long.');
  check(c.title === undefined || isText(c.title, 300), 'A chapter title is too long (up to 300 characters).');
  check(isText(c.text, 5e6), 'Each chapter needs its text (up to 5 million characters).');
  check(c.status === undefined || STATUSES.includes(c.status), 'Unknown chapter status.');
  check(c.part == null || (typeof c.part === 'object' && isText(c.part.name, 200) && isText(c.part.title || '', 300)), 'A part needs a name.');
  return {
    kind: c.kind,
    number: c.number === undefined ? null : c.number,
    name: c.name || '',
    title: (c.title || '').trim(),
    text: Parser.normalise(c.text).replace(/\s+$/, '') + '\n',
    status: c.status || 'written',
    part: c.part ? { name: c.part.name.trim(), title: (c.part.title || '').trim() } : null
  };
}

/* ---------- Planning: what's kept for each idea, scene card and thread ---------- */

/*
  planning.json holds three lists:
    ideas     { id, text, note, book, state, created, changed, decided, wiki, wikiAt }
              book is a book id, or null for the whole series. state is open (in pencil),
              canon (decided, on the date in decided) or dropped. wiki is the id of the wiki
              page a canon idea was added to (on the date in wikiAt), or null.
    scenes    { id, title, book, chapter, when, pov, threads, summary, blocked, done, created, changed }
              A planned scene on an index card. chapter is the chapter number it's planned for;
              threads are thread ids; blocked is what has to be decided first; done is the date
              it was marked written. Cards are kept in their order within each book.
    threads   { id, name, colour, note, resolved, marks, created, changed }
              A plot thread. marks are the ids of the chapters it is on the page in.
*/
const IDEA_STATES = ['open', 'canon', 'dropped'];
const PLAN_LIMITS = { ideas: 5000, scenes: 5000, threads: 300, marks: 20000 };
const KEEP_PLAN_COPIES = 100;

const textField = (v) => (typeof v === 'string' ? v : '');
const dateField = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);

const normIdea = (x) => ({
  id: x.id, text: textField(x.text), note: textField(x.note), book: isId(x.book) ? x.book : null,
  state: IDEA_STATES.includes(x.state) ? x.state : 'open', created: dateField(x.created), changed: dateField(x.changed), decided: dateField(x.decided),
  wiki: isId(x.wiki) ? x.wiki : null, wikiAt: dateField(x.wikiAt)
});
const normScene = (x) => ({
  id: x.id, title: textField(x.title), book: isId(x.book) ? x.book : null, chapter: isNumberOrNull(x.chapter) ? x.chapter : null,
  when: textField(x.when), pov: textField(x.pov), threads: Array.isArray(x.threads) ? x.threads.filter(isId) : [],
  summary: textField(x.summary), blocked: textField(x.blocked), done: dateField(x.done), created: dateField(x.created), changed: dateField(x.changed)
});
const normThread = (x) => ({
  id: x.id, name: textField(x.name), colour: Plan.COLOURS.includes(x.colour) ? x.colour : Plan.COLOURS[0], note: textField(x.note),
  resolved: x.resolved === true, marks: Array.isArray(x.marks) ? x.marks.filter(isId) : [], created: dateField(x.created), changed: dateField(x.changed)
});

function cleanIdea(x, partial) {
  const has = (k) => !partial || k in x;
  const out = {};
  if (has('text')) {
    check(isText(x.text, 300) && x.text.trim(), 'An idea needs a few words (up to 300 characters).');
    out.text = x.text.trim();
  }
  if (has('note')) {
    check(x.note == null || isText(x.note, 5000), 'The note on an idea is too long (up to 5,000 characters).');
    out.note = (x.note || '').trim();
  }
  if (has('book')) {
    check(x.book == null || isId(x.book), 'That is not a book id.');
    out.book = x.book || null;
  }
  if (partial && 'state' in x) {
    check(IDEA_STATES.includes(x.state), 'An idea is open, canon or dropped.');
    out.state = x.state;
  }
  return out;
}

function cleanScene(x, partial) {
  const has = (k) => !partial || k in x;
  const out = {};
  if (has('title')) {
    check(isText(x.title, 200) && x.title.trim(), 'A scene card needs a title (up to 200 characters).');
    out.title = x.title.trim();
  }
  if (has('book')) {
    check(isId(x.book), 'A scene card needs a book.');
    out.book = x.book;
  }
  if (has('chapter')) {
    check(x.chapter == null || isNumberOrNull(x.chapter), 'A chapter number must be a whole number or empty.');
    out.chapter = x.chapter == null ? null : x.chapter;
  }
  for (const [k, max, what] of [['when', 100, 'When it happens'], ['pov', 100, 'The point of view'], ['blocked', 300, 'What it waits on'], ['summary', 10000, 'What happens']]) {
    if (!has(k)) continue;
    check(x[k] == null || isText(x[k], max), what + ' is too long (up to ' + max.toLocaleString('en') + ' characters).');
    out[k] = (x[k] || '').trim();
  }
  if (has('threads')) {
    check(x.threads == null || (Array.isArray(x.threads) && x.threads.length <= 100 && x.threads.every(isId)), 'The threads on a scene card must be a list of thread ids.');
    out.threads = Array.from(new Set(x.threads || []));
  }
  if (partial && 'done' in x) {
    check(typeof x.done === 'boolean', 'Written must be true or false.');
    out.done = x.done;
  }
  return out;
}

function cleanThread(x, partial) {
  const out = {};
  if (!partial || 'name' in x) {
    check(isText(x.name, 120) && x.name.trim(), 'A thread needs a name (up to 120 characters).');
    out.name = x.name.trim();
  }
  if (partial ? 'colour' in x : x.colour != null) {
    check(Plan.COLOURS.includes(x.colour), 'Unknown thread colour.');
    out.colour = x.colour;
  }
  if (!partial || 'note' in x) {
    check(x.note == null || isText(x.note, 2000), 'The note on a thread is too long (up to 2,000 characters).');
    out.note = (x.note || '').trim();
  }
  if (partial && 'resolved' in x) {
    check(typeof x.resolved === 'boolean', 'Wrapped up must be true or false.');
    out.resolved = x.resolved;
  }
  return out;
}

// Where a card goes among its book's cards: before the first card planned for a later chapter,
// or else after the book's last card.
function placeScene(list, card) {
  let at = -1;
  if (card.chapter != null) at = list.findIndex((s) => s.book === card.book && !s.done && s.chapter != null && s.chapter > card.chapter);
  if (at < 0) {
    let last = -1;
    list.forEach((s, i) => { if (s.book === card.book) last = i; });
    at = last >= 0 ? last + 1 : list.length;
  }
  list.splice(at, 0, card);
}

/* ---------- The wiki: what's kept for each page ---------- */

/*
  Each page is one file, wiki/<Category>/<Title>.json:
    { id, title, category, status, aliases, body, personality, powers, pencil, facts, relations,
      timeline, errata, portrait, pictures, created, changed, lastChange }
  status is canon, or draft for a page that's pencilled in. aliases are the page's other names.
  body is the page's text, personality and powers its sections of those names (Wiki.SECTIONS),
  and pencil its notes that aren't settled, all in the light formatting described in wiki.js. facts are { label, value }, relations { to, what } (to is another page's
  name) and timeline rows { year, when, what, book } (year is a whole number or null, when says
  more, book is a book id or null). errata are the retcon notes kept on the page:
  { id, fact, was, now, why, at }. portrait is the file name of the main picture and pictures are
  the others, { file, caption }, all in wiki/pictures/<page id>/. lastChange says in a few words
  what the latest change was.
*/
const WIKI_LIMITS = { pages: 10000, pictures: 300 };
const KEEP_PAGE_VERSIONS = 200;
const PICTURE_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };
const VERSION_RE = /^\d{8}-\d{6}-\d{3}$/;

const listField = (v) => (Array.isArray(v) ? v : []);
const shortText = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const isPictureName = (s) => typeof s === 'string' && s.length <= 120 && !s.startsWith('.') &&
  /^[^\\/:*?"<>|\u0000-\u001F]+\.(jpg|png|webp|gif|avif)$/i.test(s);
const isYear = (v) => Number.isInteger(v) && Math.abs(v) <= 1e9;

const normPage = (x) => ({
  id: x.id,
  title: textField(x.title).trim() || 'Untitled',
  category: Wiki.CATEGORY_IDS.includes(x.category) ? x.category : 'lore',
  status: x.status === 'draft' ? 'draft' : 'canon',
  aliases: listField(x.aliases).filter((a) => typeof a === 'string' && a.trim()).map((a) => a.trim()),
  body: textField(x.body),
  personality: textField(x.personality),
  powers: textField(x.powers),
  pencil: textField(x.pencil),
  facts: listField(x.facts).filter((f) => f && typeof f.label === 'string').map((f) => ({ label: f.label, value: textField(f.value) })),
  relations: listField(x.relations).filter((r) => r && typeof r.to === 'string').map((r) => ({ to: r.to, what: textField(r.what) })),
  timeline: listField(x.timeline).filter((r) => r && typeof r === 'object')
    .map((r) => ({ year: isYear(r.year) ? r.year : null, when: textField(r.when), what: textField(r.what), book: isId(r.book) ? r.book : null })),
  errata: listField(x.errata).filter((e) => e && typeof e.fact === 'string' && isId(e.id))
    .map((e) => ({ id: e.id, fact: e.fact, was: textField(e.was), now: textField(e.now), why: textField(e.why), at: dateField(e.at) })),
  portrait: isPictureName(x.portrait) ? x.portrait : null,
  pictures: listField(x.pictures).filter((p) => p && isPictureName(p.file)).map((p) => ({ file: p.file, caption: textField(p.caption) })),
  created: dateField(x.created), changed: dateField(x.changed), lastChange: textField(x.lastChange)
});

// Checks a page sent by the app. partial: only the fields sent are checked (an edit).
function cleanPage(x, partial) {
  const out = {};
  const text = (v) => String(v).replace(/\r\n?/g, '\n');
  if (!partial || 'title' in x) {
    check(isText(x.title, 200) && x.title.trim(), 'A page needs a title (up to 200 characters).');
    out.title = x.title.trim().replace(/\s+/g, ' ');
  }
  if (!partial || 'category' in x) {
    check(Wiki.CATEGORY_IDS.includes(x.category), 'Unknown wiki category.');
    out.category = x.category;
  }
  if ('status' in x) {
    check(x.status === 'canon' || x.status === 'draft', 'A page is canon or a draft.');
    out.status = x.status;
  }
  if ('aliases' in x) {
    check(Array.isArray(x.aliases) && x.aliases.length <= 30 && x.aliases.every((a) => isText(a, 120)), 'Up to 30 other names, each up to 120 characters.');
    const seen = new Set();
    out.aliases = [];
    for (const a of x.aliases) {
      const s = a.trim().replace(/\s+/g, ' ');
      if (s && !seen.has(Wiki.norm(s))) { seen.add(Wiki.norm(s)); out.aliases.push(s); }
    }
  }
  if ('body' in x) {
    check(isText(x.body, 200000), 'The text is too long (up to 200,000 characters).');
    out.body = text(x.body).replace(/\s+$/, '').replace(/^\s*\n/, '');
  }
  for (const sec of Wiki.SECTIONS) {
    if (!(sec.id in x)) continue;
    check(isText(x[sec.id], 100000), 'The ' + sec.name + ' section is too long (up to 100,000 characters).');
    out[sec.id] = text(x[sec.id]).replace(/\s+$/, '').replace(/^\s*\n/, '');
  }
  if ('pencil' in x) {
    check(isText(x.pencil, 10000), 'The pencil notes are too long (up to 10,000 characters).');
    out.pencil = text(x.pencil).trim();
  }
  if ('facts' in x) {
    check(Array.isArray(x.facts) && x.facts.length <= 100, 'A page can have up to 100 facts.');
    out.facts = x.facts.map((f) => {
      check(f && isText(f.label, 80) && f.label.trim(), 'Each fact needs a name of up to 80 characters, such as Born or Eyes.');
      check(f.value == null || isText(f.value, 2000), 'A fact is too long (up to 2,000 characters).');
      return { label: f.label.trim(), value: text(f.value || '').trim() };
    });
  }
  if ('relations' in x) {
    check(Array.isArray(x.relations) && x.relations.length <= 200, 'A page can have up to 200 relationships.');
    out.relations = x.relations.map((r) => {
      check(r && isText(r.to, 200) && r.to.trim(), 'Each relationship needs a name (up to 200 characters).');
      check(r.what == null || isText(r.what, 500), 'A relationship is too long (up to 500 characters).');
      return { to: r.to.trim(), what: (r.what || '').trim() };
    });
  }
  if ('timeline' in x) {
    check(Array.isArray(x.timeline) && x.timeline.length <= 500, 'A timeline can have up to 500 events.');
    out.timeline = x.timeline.map((r) => {
      check(r && isText(r.what, 1000) && r.what.trim(), 'Each event on the timeline needs to say what happened (up to 1,000 characters).');
      check(r.year == null || isYear(r.year), 'A year must be a whole number (it can be below zero).');
      check(r.when == null || isText(r.when, 100), 'The time of an event is too long (up to 100 characters).');
      check(r.book == null || isId(r.book), 'That is not a book id.');
      return { year: r.year == null ? null : r.year, when: (r.when || '').trim(), what: r.what.trim(), book: r.book || null };
    });
  }
  if ('errata' in x) {
    check(Array.isArray(x.errata) && x.errata.every(isId), 'The retcon notes to keep must be a list of ids.');
    out.errata = x.errata;
  }
  if ('retcons' in x) {
    check(Array.isArray(x.retcons) && x.retcons.length <= 100 &&
      x.retcons.every((r) => r && isText(r.fact, 80) && (r.why == null || isText(r.why, 1000))), 'Each retcon needs the name of its fact, and a reason of up to 1,000 characters.');
    out.retcons = x.retcons.map((r) => ({ fact: r.fact, why: (r.why || '').trim() }));
  }
  if ('portrait' in x) {
    check(x.portrait === null || isPictureName(x.portrait), 'That is not one of this page’s pictures.');
    out.portrait = x.portrait;
  }
  if ('pictures' in x) {
    check(Array.isArray(x.pictures) && x.pictures.length <= WIKI_LIMITS.pictures &&
      x.pictures.every((p) => p && isPictureName(p.file) && (p.caption == null || isText(p.caption, 500))), 'Those are not this page’s pictures.');
    out.pictures = x.pictures.map((p) => ({ file: p.file, caption: (p.caption || '').trim() }));
  }
  if ('keepOldTitle' in x) {
    check(typeof x.keepOldTitle === 'boolean', 'Keeping the old title must be true or false.');
    out.keepOldTitle = x.keepOldTitle;
  }
  if ('base' in x) {
    check(x.base === null || isText(x.base, 40), 'That is not a version of the page.');
    out.base = x.base;
  }
  return out;
}

// What kind of picture the bytes are (by their first bytes, not their name), or null.
function sniffPicture(buf) {
  const ascii = (a, b) => buf.subarray(a, b).toString('latin1');
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 6 && /^GIF8[79]a$/.test(ascii(0, 6))) return 'gif';
  if (buf.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (buf.length >= 12 && ascii(4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(8, 12))) return 'avif';
  return null;
}

// A name for a saved version of a page: the date and time, to the millisecond.
function versionStamp() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}`;
}

/*
  The map is one file, map/map.json: { version, shapes, pins, notes, worlds, constellations, scan }.
  shapes are what was sketched, what the map grew itself (terrain.js), or what Claude drew
  (connector.js), each inked by atlas.js (whose notes list their fields).
  pins put a wiki page on the map: { id, page, at: [x, y], year, route }. A person is at a pin's
  place from its year until the year of their next pin, and travels there during the year
  before, by road where roads join the two places (route 'road'), over the water where there's a
  way (route 'water') or straight across (route 'straight'). Anything else shows from its year on.
  A pin with no year is always there.
  notes are pencil notes: { id, at, text }.
  Shapes, pins and notes are each on one world, by its id (world). There is always the home
  world, whose id is 'home'.
  worlds are the planets and moons: { id, name, kind, parent, form, look, size, ver, page }.
  kind is planet or moon (a moon's parent is the planet it goes round). form is how the planet
  is drawn from its map: globe, flat (a flat earth) or islands (floating islands). look is the
  ground where nothing is drawn (WORLD_LOOKS), size 0 to 1, and ver its version, as for shapes.
  page links it to a wiki page, whose title is then its name. Each world has a map of its own.
  constellations are drawn in a world's night sky: { id, world, name, pts, links }. pts are
  stars, [longitude, latitude] on the sky in degrees, and links the lines between them, each a
  pair of indexes into pts.
  scan is the picture being traced over, if there is one: { file, w, h, opacity } (w and h are
  its size in pixels; the file is in map/ too).
  Every item also has created and changed, the times it was made and last changed.
  version is which version of all this the file was last saved by (MAP_VERSION). Two copies of the
  app, one older than the other, can be saving the same map: the one inside the Claude app, say,
  runs until that's quit, however often the app is updated. So what a file has that this version
  doesn't know is kept, and saved again as it was (KEPT); and what a copy from before version 2
  took out of it, by not doing that, is put back (heal).
*/
const MAP_VERSION = 4; // 2 brought countries, landmarks, buildings, colours, and lines put right; 3 kinds of trees; 4 waterways, shipping lanes, tunnels and sewers, going by water, names for a town's own buildings and for rooms, and who lives in a town and what's happened to it
const MAP_KEEPS = 2;   // from this one on, a copy of the app keeps what's in the file that it doesn't know
const MAP_LIMITS = { shapes: 5000, pins: 5000, notes: 2000, worlds: 200, constellations: 2000, points: 5000, stars: 200 };
const MAP_LISTS = ['shapes', 'pins', 'notes', 'worlds', 'constellations'];
const MAP_ONE = { shapes: 'shape', pins: 'pin', notes: 'note', worlds: 'world', constellations: 'constellation' };
const HOME_WORLD = 'home';
const WORLD_KINDS = ['planet', 'moon'];
const WORLD_FORMS = ['globe', 'flat', 'islands'];
const WORLD_LOOKS = ['sea', 'rock', 'ice', 'sand', 'ember', 'gas'];
const ROUTES = ['road', 'water', 'straight'];
const KEEP_MAP_COPIES = 100;
const KEEP_MAP_SCANS = 5;
const SCAN_RE = /^scan\.(png|jpg|gif|webp|avif)$/;

const isPoint = (p) => Array.isArray(p) && p.length === 2 &&
  p.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= -5000 && v <= 6000);
const pointOf = (p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
const isYearOrNull = (v) => v == null || isYear(v);
const defaultShapeName = Atlas.defaultName;
const defaultWorldName = (kind) => (kind === 'moon' ? 'New moon' : 'New planet');
const homeWorld = () => ({
  id: HOME_WORLD, name: 'The world', kind: 'planet', parent: null, form: 'globe', look: 'sea', size: 0.5, ver: 0, page: null, created: null, changed: null
});
// The world a new shape, pin, note or constellation goes on (the home world if none is said).
function worldField(x, out) {
  check(x.world == null || isId(x.world), 'That is not a world on the map.');
  out.world = x.world || HOME_WORLD;
}
const isSkyPoint = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v)) &&
  p[0] >= -360 && p[0] <= 720 && p[1] >= -90 && p[1] <= 90;
const skyPointOf = (p) => [Math.round((((p[0] % 360) + 360) % 360) * 100) / 100, Math.round(p[1] * 100) / 100];

const isOne = (all, v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(all, v);
const isGround = (v) => isOne(Atlas.GROUNDS, v), isTint = (v) => isOne(Atlas.TINTS, v);
// (what a landmark is, or a building, or what stands in the middle of a town: square for nothing)
const isMark = (kind, v) => (kind === 'landmark' ? isOne(Atlas.MARKS, v) : (kind === 'building' || Atlas.isTown({ kind })) && (isOne(Atlas.BUILDINGS, v) || (kind !== 'building' && v === 'square')));
// What's kept for a shape of a kind of the fields that only some kinds have, whatever was asked
// for: its ground, a country's colour, what a landmark or a building is, a forest's trees, whether a town has sewers. (f may
// have only some of them.)
const KIND_FIELDS = {
  terrain: (kind, v) => (!Atlas.GROUNDED.includes(kind) ? null : isGround(v) ? v : kind === 'terrain' ? 'plains' : null),
  tint: (kind, v) => (kind === 'country' && isTint(v) ? v : null),
  mark: (kind, v) => (isMark(kind, v) ? v : null),
  trees: (kind, v) => (kind === 'forest' && isOne(Atlas.TREES, v) ? v : null),
  sewers: (kind, v) => (Atlas.isTown({ kind }) && typeof v === 'boolean' ? v : null),
  people: (kind, v) => (Atlas.isTown({ kind }) && v && Folk.isPeople(v, isId) ? Folk.keptPeople(v) : null),
  mods: (kind, v) => (Atlas.isTown({ kind }) && v && Folk.isMods(v) ? Folk.keptMods(v) : null),
  trade: (kind, v) => (kind === 'building' && isTrade(v) ? v : null),
  rooms: (kind, v) => (kind === 'building' && isRooms(v) && Object.keys(v).length ? v : null)
};
// Who works in a house (home for nobody), and your names for the rooms in a building, by the rooms' keys (interiors.js).
const TRADES = ['home'].concat(require('./public/interiors.js')(Atlas.lib).TRADES), isTrade = (v) => TRADES.includes(v);
const isRooms = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= 100 && Object.entries(v).every(([k, name]) => /^(-1|0|1):[a-z]{2,12}\d{1,3}$/.test(k) && typeof name === 'string' && !!name.trim() && name.length <= 80);
// What's been redrawn of a shape's line (redraw in atlas.js).
const isLine = (pts, least) => Array.isArray(pts) && pts.length >= least && pts.length <= MAP_LIMITS.points && pts.every(isPoint);
const isRedrawn = (kind, r) => !!r && typeof r === 'object' && (Atlas.SETTLED.includes(kind) || isLine(r.from, 2)) && Array.isArray(r.strokes) && r.strokes.length > 0 && r.strokes.length <= 100 &&
  r.strokes.every((s) => s && typeof s === 'object' && isLine(s.pts, 2) && typeof s.px === 'number' && s.px > 0 && s.px <= 100 &&
    (Atlas.SETTLED.includes(kind) ? (s.gone == null || isLine(s.gone, 2)) && Number.isInteger(s.at) && s.at > 0 : isPoint(s.over) && [0, 1, -1].includes(s.tail)));
const redrawnOf = (kind, r) => (Atlas.SETTLED.includes(kind)
  ? { strokes: r.strokes.map((s) => ({ pts: s.pts.map(pointOf), gone: s.gone ? s.gone.map(pointOf) : null, px: s.px, at: s.at, add: !!s.add })) }
  : { from: r.from.map(pointOf), inked: !!r.inked, strokes: r.strokes.map((s) => ({ pts: s.pts.map(pointOf), over: pointOf(s.over), tail: s.tail, px: s.px })) });
function fitKind(kind, f) {
  for (const k in KIND_FIELDS) if (k in f) f[k] = KIND_FIELDS[k](kind, f[k]);
  return f;
}

// A shape as sent by the app. Once made, a shape's sketch, kind and place can't change (draw
// it again instead, or swap it: swapMapShapes); its name, slider, version, canon, wiki page,
// ground, colour, trees, years and what a landmark is can.
function cleanShape(x, partial) {
  const out = {};
  if (!partial) {
    worldField(x, out);
    const K = typeof x.kind === 'string' && Object.prototype.hasOwnProperty.call(Atlas.KINDS, x.kind) ? Atlas.KINDS[x.kind] : null;
    check(K, 'That is not a kind of shape the map knows.');
    out.kind = x.kind;
    check(x.level === 'world' || x.level === 'city', 'A shape goes on the world map or on a town’s street map (level world or city).');
    check(K.level === 'any' || K.level === x.level, 'A ' + K.name.toLowerCase() + ' goes on ' + (K.level === 'city' ? 'a town’s street map.' : 'the world map.'));
    out.level = x.level;
    check(x.level === 'world' ? x.town == null : isId(x.town), 'A shape on a street map needs the id of its town.');
    out.town = x.level === 'city' ? x.town : null;
    const closed = Atlas.closedFor(x.kind);
    out.closed = closed === null ? !!x.closed : closed;
    const least = out.closed ? 3 : 2;
    check(Array.isArray(x.pts) && x.pts.length >= least && x.pts.length <= MAP_LIMITS.points && x.pts.every(isPoint),
      'A shape needs its sketch: ' + least + ' to 5,000 points, each [x, y], on the map.');
    out.pts = x.pts.map(pointOf);
    // What the map grew itself (terrain.js), and what a land made realistic was grown from.
    check(x.gen == null || isId(x.gen), 'A shape the map grew says what grew it: a world, or a land’s id.');
    out.gen = x.gen || null;
    check(x.sketch == null || (out.kind === 'land' && Array.isArray(x.sketch) && x.sketch.length >= 3 && x.sketch.length <= MAP_LIMITS.points && x.sketch.every(isPoint)),
      'Only a land keeps the sketch it was grown from: 3 to 5,000 points, each [x, y], on the map.');
    out.sketch = x.sketch ? x.sketch.map(pointOf) : null;
    check(x.by == null || x.by === 'claude', 'A shape someone else drew says who: claude, or nothing.');
    out.by = x.by || null;
    check(x.market == null || (out.kind === 'city' && isPoint(x.market)), 'Only a city says where its market is: a place on the map, [x, y].');
    out.market = x.market ? pointOf(x.market) : null;
    check(x.redrawn == null || isRedrawn(x.kind, x.redrawn), 'What’s been redrawn of a shape is a list of strokes, each with the points of its line.');
    out.redrawn = x.redrawn ? redrawnOf(x.kind, x.redrawn) : null;
  }
  if (!partial || 'terrain' in x) {
    check(x.terrain == null || isGround(x.terrain), 'That is not a kind of ground the map knows.');
    out.terrain = x.terrain || null;
  }
  if (!partial || 'tint' in x) {
    check(x.tint == null || isTint(x.tint), 'That is not a colour the map has for a country.');
    out.tint = x.tint || null;
  }
  if (!partial || 'mark' in x) {
    check(x.mark == null || x.mark === 'square' || isOne(Atlas.MARKS, x.mark) || isOne(Atlas.BUILDINGS, x.mark), 'That is not a landmark or a building the map knows.');
    out.mark = x.mark || null;
  }
  if (!partial || 'trees' in x) {
    check(x.trees == null || isOne(Atlas.TREES, x.trees), 'That is not a kind of tree the map knows.');
    out.trees = x.trees || null;
  }
  if (!partial || 'sewers' in x) {
    check(x.sewers == null || typeof x.sewers === 'boolean', 'A town has sewers or it doesn’t: true, false, or null for what its size makes likely.');
    out.sewers = x.sewers == null ? null : x.sewers;
  }
  if (!partial || 'people' in x) {
    check(x.people == null || Folk.isPeople(x.people, isId), 'Who lives in a town: how many (count: a whole number, or null for what its size makes it), and its races, each with a name and its part of a hundred.');
    out.people = x.people ? Folk.keptPeople(x.people) : null;
  }
  if (!partial || 'mods' in x) {
    check(x.mods == null || Folk.isMods(x.mods), 'What’s happened to a town: each one of ' + Object.keys(Folk.MODS).join(', ') + ', with how much (1 to 3) and its first and last year, if any.');
    out.mods = x.mods ? Folk.keptMods(x.mods) : null;
  }
  if (!partial || 'trade' in x) {
    check(x.trade == null || isTrade(x.trade), 'That is not a trade the map knows.');
    out.trade = x.trade || null;
  }
  if (!partial || 'rooms' in x) {
    check(x.rooms == null || isRooms(x.rooms), 'The names of a building’s rooms go by the rooms’ keys, each up to 80 characters.');
    out.rooms = x.rooms && Object.keys(x.rooms).length ? Object.fromEntries(Object.entries(x.rooms).map(([k, name]) => [k, name.trim()])) : null;
  }
  if (!partial || 'name' in x) {
    check(x.name == null || isText(x.name, 120), 'A name can be up to 120 characters.');
    out.name = (x.name || '').trim();
  }
  if (!partial || 'amount' in x) {
    check(x.amount == null || (typeof x.amount === 'number' && x.amount >= 0 && x.amount <= 1), 'The slider goes from 0 to 1.');
    out.amount = x.amount == null ? 0.5 : Math.round(x.amount * 100) / 100;
  }
  if (!partial || 'ver' in x) {
    check(x.ver == null || (Number.isInteger(x.ver) && x.ver >= 0 && x.ver <= 1e6), 'A version is a whole number, 0 or more.');
    out.ver = x.ver || 0;
  }
  if (!partial || 'canon' in x) {
    check(x.canon == null || typeof x.canon === 'boolean', 'Canon is true or false.');
    out.canon = !!x.canon;
  }
  if (!partial || 'page' in x) {
    check(x.page == null || isId(x.page), 'That is not a wiki page id.');
    out.page = x.page || null;
  }
  for (const k of ['from', 'until']) {
    if (partial && !(k in x)) continue;
    check(isYearOrNull(x[k]), 'A year must be a whole number (it can be below zero).');
    out[k] = x[k] == null ? null : x[k];
  }
  return out;
}

function cleanPin(x, partial) {
  const out = {};
  if (!partial) worldField(x, out);
  if (!partial || 'page' in x) {
    check(isId(x.page), 'A pin needs the wiki page it’s for.');
    out.page = x.page;
  }
  if (!partial || 'at' in x) {
    check(isPoint(x.at), 'A pin needs a place on the map, [x, y].');
    out.at = pointOf(x.at);
  }
  if (!partial || 'year' in x) {
    check(isYearOrNull(x.year), 'A year must be a whole number (it can be below zero).');
    out.year = x.year == null ? null : x.year;
  }
  if (!partial || 'route' in x) {
    check(x.route == null || ROUTES.includes(x.route), 'Someone travels to a pin by road, by water or straight across (route road, water or straight).');
    out.route = x.route || 'road';
  }
  return out;
}

function cleanNote(x, partial) {
  const out = {};
  if (!partial) worldField(x, out);
  if (!partial || 'at' in x) {
    check(isPoint(x.at), 'A note needs a place on the map, [x, y].');
    out.at = pointOf(x.at);
  }
  if (!partial || 'text' in x) {
    check(isText(x.text, 1000) && x.text.trim(), 'A note needs some words (up to 1,000 characters).');
    out.text = x.text.trim();
  }
  return out;
}

// A planet or moon. Its kind can't change once made; a moon can go round another planet.
function cleanWorld(x, partial) {
  const out = {};
  if (!partial) {
    check(WORLD_KINDS.includes(x.kind), 'A world is a planet or a moon (kind planet or moon).');
    out.kind = x.kind;
  }
  if (!partial || 'parent' in x) {
    if (!partial) check(x.kind === 'moon' ? isId(x.parent) : x.parent == null, x.kind === 'moon' ? 'A moon needs the planet it goes round.' : 'A planet doesn’t go round another world.');
    else check(isId(x.parent), 'A moon needs the planet it goes round.');
    out.parent = x.parent || null;
  }
  if (!partial || 'name' in x) {
    check(x.name == null || isText(x.name, 120), 'A name can be up to 120 characters.');
    out.name = (x.name || '').trim();
  }
  if (!partial || 'form' in x) {
    check(x.form == null || WORLD_FORMS.includes(x.form), 'A world is drawn as a globe, a flat earth or floating islands (form globe, flat or islands).');
    out.form = x.form || 'globe';
  }
  if (!partial || 'look' in x) {
    check(x.look == null || WORLD_LOOKS.includes(x.look), 'That is not a look the map knows (' + WORLD_LOOKS.join(', ') + ').');
    out.look = x.look || (x.kind === 'moon' ? 'rock' : 'sea');
  }
  if (!partial || 'size' in x) {
    check(x.size == null || (typeof x.size === 'number' && x.size >= 0 && x.size <= 1), 'A world’s size goes from 0 to 1.');
    out.size = x.size == null ? 0.5 : Math.round(x.size * 100) / 100;
  }
  if (!partial || 'ver' in x) {
    check(x.ver == null || (Number.isInteger(x.ver) && x.ver >= 0 && x.ver <= 1e6), 'A version is a whole number, 0 or more.');
    out.ver = x.ver || 0;
  }
  if (!partial || 'page' in x) {
    check(x.page == null || isId(x.page), 'That is not a wiki page id.');
    out.page = x.page || null;
  }
  return out;
}

// A constellation: its stars and the lines between them.
function cleanConstellation(x, partial) {
  const out = {};
  if (!partial) worldField(x, out);
  if (!partial || 'name' in x) {
    check(x.name == null || isText(x.name, 120), 'A name can be up to 120 characters.');
    out.name = (x.name || '').trim();
  }
  if (!partial || 'pts' in x) {
    check(Array.isArray(x.pts) && x.pts.length >= 1 && x.pts.length <= MAP_LIMITS.stars && x.pts.every(isSkyPoint),
      'A constellation needs its stars: 1 to 200, each [longitude, latitude] on the sky.');
    out.pts = x.pts.map(skyPointOf);
  }
  if (!partial || 'links' in x) {
    const n = Array.isArray(x.pts) ? x.pts.length : Infinity;
    check(Array.isArray(x.links) && x.links.length <= MAP_LIMITS.stars * 2 && x.links.every((l) => Array.isArray(l) && l.length === 2 &&
      l.every((i) => Number.isInteger(i) && i >= 0 && i < n) && l[0] !== l[1]), 'A constellation’s lines each join two of its stars.');
    out.links = x.links.map((l) => [l[0], l[1]]);
  }
  return out;
}

const cleanMapItem = { shapes: cleanShape, pins: cleanPin, notes: cleanNote, worlds: cleanWorld, constellations: cleanConstellation };

// What the file has for an item (or for the whole map) that this version doesn't know: a kind of
// shape, a field, or a word for what a field says. It goes with the item under this key, which
// nothing but writeMap looks at.
const KEPT = Symbol('kept');
const keeping = (norm) => (x) => {
  const item = norm(x), kept = {};
  for (const k of Object.keys(x)) if (!(k in item) || (item[k] !== x[k] && (item[k] === null || typeof x[k] === 'string'))) kept[k] = x[k];
  if (Object.keys(kept).length) item[KEPT] = kept;
  return item;
};
// An item as it's saved.
const whole = (item) => (item[KEPT] ? { ...item, ...item[KEPT] } : item);

// Puts back what a copy of the app from before version 2 took out of the shapes it saved, by how
// they were (was, also from a file) when a later one last did. What it didn't know it left out: a
// kind of shape became a pencil sketch, and a field went, or was emptied. Says how many it put right.
const MAP_1_GROUNDED = ['terrain', 'region', 'land'];
function heal(shapes, was) {
  const before = new Map(was.map((x) => [x.id, x]));
  let n = 0;
  for (const x of shapes) {
    const w = before.get(x.id);
    if (!w || (x.kind !== w.kind && x.kind !== 'pencil')) continue; // (new since, or made into something else)
    const moved = JSON.stringify(x.pts) !== JSON.stringify(w.pts), back = Object.keys(w).filter((k) => !(k in x));
    if (x.kind !== w.kind) back.push('kind', 'closed', 'market', ...Object.keys(KIND_FIELDS));
    else if (!MAP_1_GROUNDED.includes(x.kind) && x.terrain == null) back.push('terrain');
    const lost = back.filter((k) => w[k] != null && w[k] !== x[k] && !(moved && ['redrawn', 'market'].includes(k)));
    for (const k of lost) x[k] = w[k];
    if (lost.length) n++;
  }
  return n;
}

// An item from map.json as the app expects it, whatever the file says (it can be edited by hand).
function normShape(x) {
  const kind = typeof x.kind === 'string' && Object.prototype.hasOwnProperty.call(Atlas.KINDS, x.kind) ? x.kind : 'pencil';
  const closed = Atlas.closedFor(kind);
  return {
    id: x.id, world: normWorldId(x.world), kind, name: typeof x.name === 'string' ? x.name : '',
    pts: Array.isArray(x.pts) ? x.pts.filter(isPoint) : [],
    gen: isId(x.gen) ? x.gen : null,
    sketch: kind === 'land' && Array.isArray(x.sketch) && x.sketch.filter(isPoint).length >= 3 ? x.sketch.filter(isPoint) : null,
    by: x.by === 'claude' ? 'claude' : null,
    ...fitKind(kind, { terrain: x.terrain, tint: x.tint, mark: x.mark, trees: x.trees, sewers: x.sewers, people: x.people, mods: x.mods, trade: x.trade, rooms: x.rooms }), market: kind === 'city' && isPoint(x.market) ? x.market : null,
    redrawn: isRedrawn(kind, x.redrawn) ? redrawnOf(kind, x.redrawn) : null, closed: closed === null ? !!x.closed : closed,
    level: x.level === 'city' ? 'city' : 'world', town: x.level === 'city' && isId(x.town) ? x.town : null,
    amount: typeof x.amount === 'number' && x.amount >= 0 && x.amount <= 1 ? x.amount : 0.5,
    ver: Number.isInteger(x.ver) && x.ver >= 0 ? x.ver : 0, canon: !!x.canon, page: isId(x.page) ? x.page : null,
    from: isYear(x.from) ? x.from : null, until: isYear(x.until) ? x.until : null,
    created: typeof x.created === 'string' ? x.created : null, changed: typeof x.changed === 'string' ? x.changed : null
  };
}
const normWorldId = (w) => (isId(w) ? w : HOME_WORLD);
const normPin = (x) => ({
  id: x.id, world: normWorldId(x.world), page: isId(x.page) ? x.page : null, at: isPoint(x.at) ? x.at : [0, 0], year: isYear(x.year) ? x.year : null,
  route: ROUTES.includes(x.route) ? x.route : 'road',
  created: typeof x.created === 'string' ? x.created : null, changed: typeof x.changed === 'string' ? x.changed : null
});
const normNote = (x) => ({
  id: x.id, world: normWorldId(x.world), at: isPoint(x.at) ? x.at : [0, 0], text: typeof x.text === 'string' ? x.text : '',
  created: typeof x.created === 'string' ? x.created : null, changed: typeof x.changed === 'string' ? x.changed : null
});
function normWorld(x) {
  const kind = WORLD_KINDS.includes(x.kind) && x.id !== HOME_WORLD ? x.kind : 'planet';
  return {
    id: x.id, name: typeof x.name === 'string' ? x.name : '', kind, parent: kind === 'moon' && isId(x.parent) ? x.parent : null,
    form: WORLD_FORMS.includes(x.form) ? x.form : 'globe', look: WORLD_LOOKS.includes(x.look) ? x.look : kind === 'moon' ? 'rock' : 'sea',
    size: typeof x.size === 'number' && x.size >= 0 && x.size <= 1 ? x.size : 0.5, ver: Number.isInteger(x.ver) && x.ver >= 0 ? x.ver : 0,
    page: isId(x.page) ? x.page : null,
    created: typeof x.created === 'string' ? x.created : null, changed: typeof x.changed === 'string' ? x.changed : null
  };
}
function normConstellation(x) {
  const pts = Array.isArray(x.pts) ? x.pts.filter(isSkyPoint).map(skyPointOf) : [];
  return {
    id: x.id, world: normWorldId(x.world), name: typeof x.name === 'string' ? x.name : '', pts,
    links: Array.isArray(x.links) ? x.links.filter((l) => Array.isArray(l) && l.length === 2 && l.every((i) => Number.isInteger(i) && i >= 0 && i < pts.length) && l[0] !== l[1]) : [],
    created: typeof x.created === 'string' ? x.created : null, changed: typeof x.changed === 'string' ? x.changed : null
  };
}
// The worlds as map.json lists them, with the home world always there (first) and every moon
// going round a planet that's there (or else it's a planet itself).
function normWorlds(list) {
  const worlds = list.map(keeping(normWorld));
  if (!worlds.some((w) => w.id === HOME_WORLD)) worlds.unshift(homeWorld());
  const planets = new Set(worlds.filter((w) => w.kind === 'planet').map((w) => w.id));
  for (const w of worlds) if (w.kind === 'moon' && !planets.has(w.parent)) { w.kind = 'planet'; w.parent = null; }
  return worlds;
}
const normScan = (s) => (s && typeof s === 'object' && typeof s.file === 'string' && SCAN_RE.test(s.file) &&
  Number.isInteger(s.w) && s.w > 0 && Number.isInteger(s.h) && s.h > 0
  ? { file: s.file, w: s.w, h: s.h, opacity: typeof s.opacity === 'number' && s.opacity >= 0 && s.opacity <= 1 ? s.opacity : 0.6, changed: typeof s.changed === 'string' ? s.changed : null }
  : null);

// The earliest and latest year among timeline rows, or null.
function yearSpan(rows) {
  let lo = null, hi = null;
  for (const r of rows) {
    if (r.year == null) continue;
    if (lo === null || r.year < lo) lo = r.year;
    if (hi === null || r.year > hi) hi = r.year;
  }
  return lo === null ? null : [lo, hi];
}

/* ---------- The library ---------- */

function createLibrary(root) {
  root = path.resolve(root);
  const booksDir = path.join(root, 'books');
  const statsCache = new Map();
  let queue = Promise.resolve();

  // Changes run one at a time, so two quick edits can't overwrite each other.
  function serial(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  }

  async function ensure() {
    await fsp.mkdir(booksDir, { recursive: true });
    const info = path.join(root, 'library.json');
    if (!(await exists(info))) await writeAtomic(info, JSON.stringify({ series: '' }, null, 2) + '\n');
  }

  async function info() {
    try {
      const j = await readJson(path.join(root, 'library.json'));
      return { series: typeof j.series === 'string' ? j.series : '' };
    } catch (e) {
      if (e.code === 'ENOENT') return { series: '' };
      throw new LibraryError(500, 'library.json could not be read: ' + e.message);
    }
  }

  function setSeries(series) {
    check(isText(series, 200), 'The series name is too long (up to 200 characters).');
    return serial(async () => {
      await ensure();
      const file = path.join(root, 'library.json');
      let j = {};
      try { j = await readJson(file); } catch { j = {}; }
      j.series = series.trim();
      await writeAtomic(file, JSON.stringify(j, null, 2) + '\n');
      return { series: j.series };
    });
  }

  // Every book folder with a readable book.json, plus a note about any that can't be read.
  async function scan() {
    let entries = [];
    try {
      entries = await fsp.readdir(booksDir, { withFileTypes: true });
    } catch (e) {
      if (e.code === 'ENOENT') return { books: [], problems: [] };
      throw e;
    }
    const books = [], problems = [], seen = new Set();
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const dir = path.join(booksDir, e.name);
      let book;
      try {
        book = await readJson(path.join(dir, 'book.json'));
      } catch (err) {
        if (err.code !== 'ENOENT') problems.push({ folder: e.name, message: 'book.json could not be read: ' + err.message });
        continue;
      }
      if (!book || !ID_RE.test(book.id) || !Array.isArray(book.chapters)) {
        problems.push({ folder: e.name, message: 'book.json is missing its id or chapter list.' });
        continue;
      }
      if (seen.has(book.id)) {
        problems.push({ folder: e.name, message: 'This folder has the same book id as another book folder (a copy?), so it is not shown.' });
        continue;
      }
      seen.add(book.id);
      book.parts = Array.isArray(book.parts) ? book.parts : [];
      books.push({ dir, folder: e.name, book });
    }
    return { books, problems };
  }

  async function find(id) {
    check(ID_RE.test(String(id)), 'That is not a book id.');
    const { books } = await scan();
    const entry = books.find((b) => b.book.id === id);
    if (!entry) throw new LibraryError(404, 'That book is not in the library (it may have been removed).');
    return entry;
  }

  async function chapterStats(dir, ch) {
    const file = path.join(dir, 'chapters', String(ch.file || ''));
    try {
      const st = await fsp.stat(file);
      const hit = statsCache.get(file);
      if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.stats;
      const stats = Parser.chapterStats(await fsp.readFile(file, 'utf8'));
      statsCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, stats });
      return stats;
    } catch (e) {
      if (e.code === 'ENOENT') return { words: 0, scenes: 0, firstLine: '', missing: true };
      throw e;
    }
  }

  async function coverOf(dir) {
    const names = await fsp.readdir(dir);
    const name = names.find((n) => COVER_RE.test(n));
    if (!name) return null;
    const st = await fsp.stat(path.join(dir, name));
    return { name, file: path.join(dir, name), version: Math.round(st.mtimeMs) };
  }

  async function summary(entry) {
    const { book, dir, folder } = entry;
    const chapters = [];
    for (const ch of book.chapters) {
      const s = await chapterStats(dir, ch);
      chapters.push({
        id: ch.id, kind: ch.kind, number: ch.number, name: ch.name || '', title: ch.title || '',
        part: ch.part || null, status: ch.status, label: Parser.labelFor(ch), file: ch.file,
        words: s.words, scenes: s.scenes, firstLine: s.firstLine, missing: !!s.missing
      });
    }
    const statusCounts = {};
    for (const c of chapters) statusCounts[c.status] = (statusCounts[c.status] || 0) + 1;
    const cover = await coverOf(dir);
    return {
      id: book.id, title: book.title, number: book.number == null ? null : book.number, folder,
      imported: book.imported || null, originals: book.originals || null, sources: book.sources || [],
      added: Array.isArray(book.added) ? book.added : [],
      cover: cover ? `/api/books/${book.id}/cover?v=${cover.version}` : null,
      parts: book.parts, chapters, statusCounts,
      words: chapters.reduce((a, c) => a + c.words, 0),
      scenes: chapters.reduce((a, c) => a + c.scenes, 0)
    };
  }

  function sortBooks(list) {
    return list.sort((a, b) => (a.number == null) - (b.number == null) || (a.number || 0) - (b.number || 0) ||
      a.title.localeCompare(b.title));
  }

  async function listBooks() {
    const { books, problems } = await scan();
    const out = [];
    for (const entry of books) {
      const s = await summary(entry);
      delete s.chapters;
      s.chapterCount = entry.book.chapters.length;
      out.push(s);
    }
    return { ...(await info()), books: sortBooks(out), problems };
  }

  async function getBook(id) {
    return summary(await find(id));
  }

  async function readChapter(id, cid) {
    const entry = await find(id);
    const s = await summary(entry);
    const i = s.chapters.findIndex((c) => c.id === cid);
    if (i < 0) throw new LibraryError(404, 'That chapter is not in this book.');
    const ch = s.chapters[i];
    let text = '';
    try {
      text = await fsp.readFile(path.join(entry.dir, 'chapters', ch.file), 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    const brief = (c) => (c ? { id: c.id, label: c.label, title: c.title } : null);
    return {
      book: { id: s.id, title: s.title, number: s.number },
      chapter: ch,
      part: ch.part ? s.parts.find((p) => p.id === ch.part) || null : null,
      text,
      position: i + 1,
      count: s.chapters.length,
      prev: brief(s.chapters[i - 1]),
      next: brief(s.chapters[i + 1])
    };
  }

  async function snapshot(bookId, file) {
    if (!(await exists(file))) return;
    const dir = path.join(root, 'history', bookId);
    await fsp.mkdir(dir, { recursive: true });
    await fsp.copyFile(file, path.join(dir, stamp() + ' ' + path.basename(file)));
  }

  async function saveBook(entry) {
    const file = path.join(entry.dir, 'book.json');
    await snapshot(entry.book.id, file);
    await writeAtomic(file, JSON.stringify(entry.book, null, 2) + '\n');
  }

  // Renames chapter files to match their titles. Files that can't be renamed keep their old
  // names; book.json records whichever name each file really has.
  async function tidyChapterFiles(entry) {
    const dir = path.join(entry.dir, 'chapters');
    const moves = [];
    entry.book.chapters.forEach((ch, i) => {
      const want = chapterFileName(i, ch);
      if (ch.file !== want) moves.push({ ch, want });
    });
    for (const m of moves) {
      const tmp = '~' + m.ch.id + '.txt';
      if (await moveWithRetry(path.join(dir, m.ch.file), path.join(dir, tmp))) { m.from = m.ch.file; m.ch.file = tmp; }
    }
    for (const m of moves) {
      if (m.ch.file !== '~' + m.ch.id + '.txt') continue;
      const target = path.join(dir, m.want);
      if (!(await exists(target)) && (await moveWithRetry(path.join(dir, m.ch.file), target))) m.ch.file = m.want;
      else if (await moveWithRetry(path.join(dir, m.ch.file), path.join(dir, m.from))) m.ch.file = m.from;
    }
    return moves.length > 0;
  }

  // Renames a book's folder to match its number and title, when nothing else has that name.
  async function tidyFolder(entry) {
    const want = bookFolderName(entry.book);
    if (want === entry.folder) return;
    const target = path.join(booksDir, want);
    if (want.toLowerCase() === entry.folder.toLowerCase()) {
      const tmp = path.join(booksDir, '~' + entry.book.id);
      if (await moveWithRetry(entry.dir, tmp)) {
        if (await moveWithRetry(tmp, target)) { entry.dir = target; entry.folder = want; } else await moveWithRetry(tmp, entry.dir);
      }
      return;
    }
    if (await exists(target)) return;
    if (await moveWithRetry(entry.dir, target)) { entry.dir = target; entry.folder = want; }
  }

  async function uniqueFolder(name) {
    let candidate = name;
    for (let n = 2; await exists(path.join(booksDir, candidate)); n++) candidate = name + ' (' + n + ')';
    return candidate;
  }

  // Writes new chapter files into a book's chapters folder and returns their book.json entries.
  // start is how many chapters the book has already. A part carries on from lastPart when the
  // first new chapter belongs to the same part; new parts are added to parts.
  async function writeChapters(dir, list, start, parts, lastPart) {
    await fsp.mkdir(path.join(dir, 'chapters'), { recursive: true });
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      let partId = null;
      if (c.part) {
        if (!lastPart || lastPart.name !== c.part.name || lastPart.title !== c.part.title) {
          lastPart = { id: newId(), name: c.part.name, title: c.part.title };
          parts.push(lastPart);
        }
        partId = lastPart.id;
      } else {
        lastPart = null;
      }
      const ch = { id: newId(), file: '', kind: c.kind, number: c.number, name: c.name, title: c.title, part: partId, status: c.status };
      const name = chapterFileName(start + i, ch);
      ch.file = name;
      for (let n = 2; await exists(path.join(dir, 'chapters', ch.file)); n++) ch.file = name.replace(/\.txt$/, ' (' + n + ').txt');
      await fsp.writeFile(path.join(dir, 'chapters', ch.file), c.text, 'utf8');
      out.push(ch);
    }
    return out;
  }

  // Adds books to the library. A book with "into" set to a book id adds its chapters to the end
  // of that book instead of making a new one (its title and number are then not needed).
  function importBooks(payload) {
    check(payload && Array.isArray(payload.books) && payload.books.length >= 1 && payload.books.length <= 50, 'Send between 1 and 50 books.');
    const books = payload.books.map((b) => {
      check(b && typeof b === 'object', 'Each book must be an object.');
      check(b.into == null || isId(b.into), 'That is not a book id.');
      const fields = b.into ? {} : cleanBookFields(b, false);
      check(Array.isArray(b.chapters) && b.chapters.length >= 1 && b.chapters.length <= 3000, 'Each book needs between 1 and 3000 chapters.');
      check(b.sources === undefined || (Array.isArray(b.sources) && b.sources.length <= 5000), 'Too many source files.');
      const sources = (b.sources || []).map((s) => {
        check(s && isText(s.path, 500) && s.path.trim() && isText(s.text, 5e7), 'Each source file needs a name and its text.');
        return { path: s.path, text: s.text };
      });
      return { ...fields, into: b.into || null, chapters: b.chapters.map(cleanImportChapter), sources };
    });
    return serial(async () => {
      await ensure();
      // Every book being added to has to be there before anything is written.
      const targets = new Map();
      for (const b of books) if (b.into && !targets.has(b.into)) targets.set(b.into, await find(b.into));
      const batch = stamp();
      const batchDir = path.join(root, 'originals', batch);
      const created = [];
      for (const b of books) {
        // The originals, under their own folder names, so nothing about the import is lost.
        for (const s of b.sources) {
          const rel = s.path.split(/[\\/]+/).filter((x) => x && x !== '.' && x !== '..').map((x) => safeName(x, 120));
          if (!rel.length) continue;
          const dest = path.join(batchDir, ...rel);
          await fsp.mkdir(path.dirname(dest), { recursive: true });
          await fsp.writeFile(dest, s.text, 'utf8');
        }
        const record = {
          at: new Date().toISOString(),
          originals: b.sources.length ? 'originals/' + batch : null,
          sources: b.sources.map((s) => s.path)
        };
        if (b.into) {
          const entry = targets.get(b.into);
          const book = entry.book;
          const lastCh = book.chapters[book.chapters.length - 1];
          const lastPart = lastCh && lastCh.part ? book.parts.find((p) => p.id === lastCh.part) || null : null;
          const chapters = await writeChapters(entry.dir, b.chapters, book.chapters.length, book.parts, lastPart);
          book.chapters.push(...chapters);
          if (!book.imported) Object.assign(book, { imported: record.at, originals: record.originals, sources: record.sources });
          else book.added = (Array.isArray(book.added) ? book.added : []).concat({ ...record, chapters: chapters.length });
          await saveBook(entry);
          created.push({ id: book.id, title: book.title, folder: entry.folder, added: chapters.length });
          continue;
        }
        const folder = await uniqueFolder(bookFolderName(b));
        const dir = path.join(booksDir, folder);
        const parts = [];
        const chapters = await writeChapters(dir, b.chapters, 0, parts, null);
        const book = {
          id: newId(),
          title: b.title,
          number: b.number,
          imported: record.at,
          originals: record.originals,
          sources: record.sources,
          parts,
          chapters
        };
        await writeAtomic(path.join(dir, 'book.json'), JSON.stringify(book, null, 2) + '\n');
        created.push({ id: book.id, title: book.title, folder });
      }
      return { books: created, originals: 'originals/' + batch };
    });
  }

  // A book with no chapters yet, for planning before it's written.
  function createBook(fields) {
    check(fields && typeof fields === 'object', 'Send the book as an object.');
    const f = cleanBookFields(fields, false);
    return serial(async () => {
      await ensure();
      const folder = await uniqueFolder(bookFolderName(f));
      const dir = path.join(booksDir, folder);
      await fsp.mkdir(path.join(dir, 'chapters'), { recursive: true });
      const book = { id: newId(), title: f.title, number: f.number, imported: null, originals: null, sources: [], parts: [], chapters: [] };
      await writeAtomic(path.join(dir, 'book.json'), JSON.stringify(book, null, 2) + '\n');
      return summary({ dir, folder, book });
    });
  }

  function updateBook(id, changes) {
    check(changes && typeof changes === 'object', 'Send the changes as an object.');
    const fields = cleanBookFields(changes, true);
    return serial(async () => {
      const entry = await find(id);
      Object.assign(entry.book, fields);
      await saveBook(entry);
      await tidyFolder(entry);
      return summary(entry);
    });
  }

  function updateChapter(id, cid, changes) {
    check(changes && typeof changes === 'object', 'Send the changes as an object.');
    check(changes.title === undefined || isText(changes.title, 300), 'A chapter title is too long (up to 300 characters).');
    check(changes.status === undefined || STATUSES.includes(changes.status), 'Unknown chapter status.');
    return serial(async () => {
      const entry = await find(id);
      const ch = entry.book.chapters.find((c) => c.id === cid);
      if (!ch) throw new LibraryError(404, 'That chapter is not in this book.');
      if (changes.title !== undefined) ch.title = changes.title.trim();
      if (changes.status !== undefined) ch.status = changes.status;
      await saveBook(entry);
      if (await tidyChapterFiles(entry)) await writeAtomic(path.join(entry.dir, 'book.json'), JSON.stringify(entry.book, null, 2) + '\n');
      const s = await summary(entry);
      return s.chapters.find((c) => c.id === cid);
    });
  }

  async function cover(id) {
    const entry = await find(id);
    const c = await coverOf(entry.dir);
    if (!c) throw new LibraryError(404, 'This book has no cover yet.');
    return c;
  }

  function setCover(id, buffer, type) {
    const ext = COVER_TYPES[String(type || '').split(';')[0].trim().toLowerCase()];
    check(ext, 'Covers can be JPEG, PNG, WebP or GIF pictures.');
    check(buffer && buffer.length > 0, 'The picture was empty.');
    return serial(async () => {
      const entry = await find(id);
      for (const n of await fsp.readdir(entry.dir)) {
        if (!COVER_RE.test(n)) continue;
        await snapshot(entry.book.id, path.join(entry.dir, n));
        await fsp.rm(path.join(entry.dir, n), { force: true });
      }
      await writeAtomic(path.join(entry.dir, 'cover.' + ext), buffer);
      return summary(entry);
    });
  }

  function removeCover(id) {
    return serial(async () => {
      const entry = await find(id);
      for (const n of await fsp.readdir(entry.dir)) {
        if (!COVER_RE.test(n)) continue;
        await snapshot(entry.book.id, path.join(entry.dir, n));
        await fsp.rm(path.join(entry.dir, n), { force: true });
      }
      return summary(entry);
    });
  }

  function trashBook(id) {
    return serial(async () => {
      const entry = await find(id);
      const trash = path.join(root, 'trash');
      await fsp.mkdir(trash, { recursive: true });
      const dest = path.join(trash, stamp() + ' ' + entry.folder);
      if (!(await moveWithRetry(entry.dir, dest)))
        throw new LibraryError(409, 'Windows would not move the book folder just now (a file in it may be open). Close it and try again.');
      return { trashedTo: path.relative(root, dest) };
    });
  }

  async function names(id) {
    const entry = await find(id);
    const texts = [];
    for (const ch of entry.book.chapters) {
      try {
        texts.push(await fsp.readFile(path.join(entry.dir, 'chapters', String(ch.file || '')), 'utf8'));
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
        texts.push('');
      }
    }
    return Parser.spotNames(texts, { limit: 60 }).map((n) => {
      const ch = entry.book.chapters[n.first];
      return { ...n, firstLabel: ch ? Parser.labelFor(ch) : '' };
    });
  }

  /* ---------- Planning ---------- */

  const planFile = path.join(root, 'planning.json');
  const now = () => new Date().toISOString();

  // planning.json, or an empty plan if there isn't one yet. A file that can't be read is an
  // error, never treated as empty, so a damaged plan is never saved over.
  async function readPlanning() {
    let j;
    try {
      j = await readJson(planFile);
    } catch (e) {
      if (e.code === 'ENOENT') return { ideas: [], scenes: [], threads: [] };
      throw new LibraryError(500, 'planning.json in the library folder could not be read (' + e.message + '). Nothing in Planning can be changed until it is fixed. ' +
        'Copies from before each change are in the history\\planning folder of the library.');
    }
    const list = (k) => (j && Array.isArray(j[k]) ? j[k].filter((x) => x && isId(x.id)) : []);
    return { ideas: list('ideas').map(normIdea), scenes: list('scenes').map(normScene), threads: list('threads').map(normThread) };
  }

  // Saves the plan, keeping the copy it replaces (the newest 100 copies are kept).
  async function writePlanning(data) {
    if (await exists(planFile)) {
      const dir = path.join(root, 'history', 'planning');
      await fsp.mkdir(dir, { recursive: true });
      await fsp.copyFile(planFile, path.join(dir, stamp() + ' planning.json'));
      const copies = (await fsp.readdir(dir)).filter((n) => n.endsWith(' planning.json')).sort();
      for (const n of copies.slice(0, Math.max(0, copies.length - KEEP_PLAN_COPIES))) await fsp.rm(path.join(dir, n), { force: true });
    }
    await writeAtomic(planFile, JSON.stringify({ version: 1, ideas: data.ideas, scenes: data.scenes, threads: data.threads }, null, 2) + '\n');
  }

  // One change to the plan: read it, change it, save it, in turn with every other change.
  // Answers with the whole plan, plus whatever the change adds (the item it made, say).
  function changePlan(fn) {
    return serial(async () => {
      const data = await readPlanning();
      const extra = (await fn(data)) || {};
      await ensure();
      await writePlanning(data);
      return { ideas: data.ideas, scenes: data.scenes, threads: data.threads, ...extra };
    });
  }

  function findItem(list, id, message) {
    const item = list.find((x) => x.id === id);
    if (!item) throw new LibraryError(404, message);
    return item;
  }

  async function needBook(id) {
    if (id == null) return;
    const { books } = await scan();
    if (!books.some((e) => e.book.id === id)) throw new LibraryError(404, 'That book is not in the library (it may have been removed).');
  }

  // Everything the planning page shows: the plan, each book's chapters, and the wiki's pages
  // (for adding canon ideas to them).
  async function planning() {
    const data = await readPlanning();
    const { books } = await scan();
    const list = [];
    for (const entry of books) {
      const s = await summary(entry);
      list.push({
        id: s.id, title: s.title, number: s.number,
        chapters: s.chapters.map((c) => ({ id: c.id, kind: c.kind, number: c.number, label: c.label, title: c.title, status: c.status, words: c.words, firstLine: c.firstLine }))
      });
    }
    const { pages } = await scanWiki();
    const wikiPages = pages.map((e) => ({ id: e.page.id, title: e.page.title, category: e.page.category, aliases: e.page.aliases })).sort(byTitle);
    return { series: (await info()).series, books: sortBooks(list), ...data, wikiPages };
  }

  function addIdea(fields) {
    check(fields && typeof fields === 'object', 'Send the idea as an object.');
    const f = cleanIdea(fields, false);
    return changePlan(async (data) => {
      check(data.ideas.length < PLAN_LIMITS.ideas, 'There are too many ideas to add another.');
      await needBook(f.book);
      const idea = { id: newId(), text: f.text, note: f.note, book: f.book, state: 'open', created: now(), changed: now(), decided: null, wiki: null, wikiAt: null };
      data.ideas.push(idea);
      return { item: idea };
    });
  }

  function updateIdea(id, changes) {
    check(changes && typeof changes === 'object', 'Send the changes as an object.');
    const f = cleanIdea(changes, true);
    return changePlan(async (data) => {
      const idea = findItem(data.ideas, id, 'That idea is not in the plan (it may have been deleted).');
      if ('book' in f && f.book !== idea.book) await needBook(f.book);
      if (f.state && f.state !== idea.state) idea.decided = f.state === 'open' ? null : now();
      Object.assign(idea, f, { changed: now() });
      return { item: idea };
    });
  }

  function deleteIdea(id) {
    return changePlan(async (data) => {
      const idea = findItem(data.ideas, id, 'That idea is not in the plan (it may have been deleted).');
      data.ideas.splice(data.ideas.indexOf(idea), 1);
    });
  }

  function addScene(fields) {
    check(fields && typeof fields === 'object', 'Send the scene card as an object.');
    const f = cleanScene(fields, false);
    return changePlan(async (data) => {
      check(data.scenes.length < PLAN_LIMITS.scenes, 'There are too many scene cards to add another.');
      await needBook(f.book);
      const known = new Set(data.threads.map((t) => t.id));
      const card = {
        id: newId(), title: f.title, book: f.book, chapter: f.chapter, when: f.when, pov: f.pov, threads: f.threads.filter((t) => known.has(t)),
        summary: f.summary, blocked: f.blocked, done: null, created: now(), changed: now()
      };
      placeScene(data.scenes, card);
      return { item: card };
    });
  }

  // Changes a scene card. Marking it written ({ done: true }) also puts its threads on the
  // ledger in the chapter it was planned for, if that chapter is in the book; the answer's
  // "placed" says which chapter that was (or is null).
  function updateScene(id, changes) {
    check(changes && typeof changes === 'object', 'Send the changes as an object.');
    const f = cleanScene(changes, true);
    return changePlan(async (data) => {
      const card = findItem(data.scenes, id, 'That scene card is not in the plan (it may have been deleted).');
      if ('book' in f && f.book !== card.book) await needBook(f.book);
      if (f.threads) {
        const known = new Set(data.threads.map((t) => t.id));
        f.threads = f.threads.filter((t) => known.has(t));
      }
      const done = f.done;
      delete f.done;
      const moved = ('chapter' in f && f.chapter !== card.chapter) || ('book' in f && f.book !== card.book) || (done === false && card.done);
      Object.assign(card, f, { changed: now() });
      let placed;
      if (done === true && !card.done) {
        card.done = now();
        placed = null;
        const entry = (await scan()).books.find((e) => e.book.id === card.book);
        const ch = entry ? Plan.chapterFor(entry.book.chapters, card.chapter) : null;
        if (ch) {
          for (const t of data.threads) {
            if (card.threads.includes(t.id) && !t.marks.includes(ch.id)) {
              t.marks.push(ch.id);
              t.changed = now();
            }
          }
          placed = { chapter: ch.id, label: Parser.labelFor(ch) };
        }
      } else if (done === false) {
        card.done = null;
      }
      if (moved) {
        data.scenes.splice(data.scenes.indexOf(card), 1);
        placeScene(data.scenes, card);
      }
      return placed === undefined ? { item: card } : { item: card, placed };
    });
  }

  // Moves a card up (by -1) or down (by 1) among its book's cards that aren't written yet.
  function moveScene(id, by) {
    check(by === -1 || by === 1, 'A card moves up (-1) or down (1).');
    return changePlan(async (data) => {
      const card = findItem(data.scenes, id, 'That scene card is not in the plan (it may have been deleted).');
      const places = [];
      data.scenes.forEach((s, i) => { if (s.book === card.book && !s.done) places.push(i); });
      const k = places.indexOf(data.scenes.indexOf(card));
      const j = k + by;
      if (k >= 0 && j >= 0 && j < places.length) {
        const a = places[k], b = places[j];
        [data.scenes[a], data.scenes[b]] = [data.scenes[b], data.scenes[a]];
      }
      return { item: card };
    });
  }

  function deleteScene(id) {
    return changePlan(async (data) => {
      const card = findItem(data.scenes, id, 'That scene card is not in the plan (it may have been deleted).');
      data.scenes.splice(data.scenes.indexOf(card), 1);
    });
  }

  function addThread(fields) {
    check(fields && typeof fields === 'object', 'Send the thread as an object.');
    const f = cleanThread(fields, false);
    return changePlan(async (data) => {
      check(data.threads.length < PLAN_LIMITS.threads, 'There are too many threads to add another.');
      const t = { id: newId(), name: f.name, colour: f.colour || Plan.nextColour(data.threads), note: f.note, resolved: false, marks: [], created: now(), changed: now() };
      data.threads.push(t);
      return { item: t };
    });
  }

  function updateThread(id, changes) {
    check(changes && typeof changes === 'object', 'Send the changes as an object.');
    const f = cleanThread(changes, true);
    return changePlan(async (data) => {
      const t = findItem(data.threads, id, 'That thread is not in the plan (it may have been deleted).');
      Object.assign(t, f, { changed: now() });
      return { item: t };
    });
  }

  // Deletes a thread, and takes it off every scene card.
  function deleteThread(id) {
    return changePlan(async (data) => {
      const t = findItem(data.threads, id, 'That thread is not in the plan (it may have been deleted).');
      data.threads.splice(data.threads.indexOf(t), 1);
      for (const s of data.scenes) s.threads = s.threads.filter((x) => x !== id);
    });
  }

  // Marks a thread as on the page in a chapter ({ book, chapter, on: true }), or takes the mark off.
  function markThread(id, m) {
    check(m && typeof m === 'object' && typeof m.on === 'boolean', 'Say whether the mark goes on or comes off.');
    check(isId(m.book) && isId(m.chapter), 'Say which book and chapter.');
    return changePlan(async (data) => {
      const t = findItem(data.threads, id, 'That thread is not in the plan (it may have been deleted).');
      const entry = await find(m.book);
      if (!entry.book.chapters.some((c) => c.id === m.chapter)) throw new LibraryError(404, 'That chapter is not in this book.');
      const has = t.marks.includes(m.chapter);
      if (m.on && !has) {
        check(t.marks.length < PLAN_LIMITS.marks, 'This thread has too many marks to add another.');
        t.marks.push(m.chapter);
      } else if (!m.on && has) {
        t.marks = t.marks.filter((x) => x !== m.chapter);
      }
      t.changed = now();
      return { item: t };
    });
  }

  /* ---------- The wiki ---------- */

  const wikiDir = path.join(root, 'wiki');
  const picturesDir = path.join(wikiDir, 'pictures');
  const pageCache = new Map();  // page file -> the page, as it was when the file last changed
  const textCache = new Map();  // chapter file -> its text, likewise
  let namesCache = null;        // the names spotted in all the books, until a chapter changes
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || a.title.localeCompare(b.title);
  const pageJson = (page) => JSON.stringify(page, null, 2) + '\n';

  // Every page in the wiki folder, plus a note about any file that can't be read. A page's file
  // is read again only when it changes.
  async function scanWiki() {
    let dirs;
    try {
      dirs = await fsp.readdir(wikiDir, { withFileTypes: true });
    } catch (e) {
      if (e.code === 'ENOENT') return { pages: [], problems: [] };
      throw e;
    }
    const pages = [], problems = [], seen = new Map();
    for (const d of dirs.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!d.isDirectory() || d.name.toLowerCase() === 'pictures') continue;
      const dir = path.join(wikiDir, d.name);
      for (const name of (await fsp.readdir(dir)).sort()) {
        if (!/\.json$/i.test(name)) continue;
        const file = path.join(dir, name);
        const where = path.join(d.name, name);
        let page;
        try {
          const st = await fsp.stat(file);
          if (!st.isFile()) continue;
          const hit = pageCache.get(file);
          if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
            page = hit.page;
          } else {
            const j = JSON.parse(await fsp.readFile(file, 'utf8'));
            if (!j || typeof j !== 'object' || !isId(j.id)) {
              problems.push({ file: where, message: 'It has no page id, so it isn’t a page the app made.' });
              continue;
            }
            page = normPage(j);
            pageCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, page });
          }
        } catch (err) {
          problems.push({ file: where, message: 'It could not be read (' + err.message + ').' });
          continue;
        }
        const twin = seen.get(page.id);
        if (twin) {
          // Two files with one page id: a copy. The one named after the page's title is the page.
          const copy = { file: where, message: 'It has the same page id as another page (a copy?), so it isn’t shown.' };
          const named = (f, p) => path.basename(f).toLowerCase() === (safeName(p.title, 100) + '.json').toLowerCase();
          if (named(file, page) && !named(twin.entry.file, twin.entry.page)) {
            problems.push({ ...copy, file: twin.where });
            twin.entry.file = file;
            twin.entry.page = page;
            twin.where = where;
          } else {
            problems.push(copy);
          }
          continue;
        }
        const entry = { file, page };
        seen.set(page.id, { entry, where });
        pages.push(entry);
      }
    }
    return { pages, problems };
  }

  function pageIn(pages, id) {
    check(isId(id), 'That is not a wiki page id.');
    const entry = pages.find((e) => e.page.id === id);
    if (!entry) throw new LibraryError(404, 'That page isn’t in the wiki (it may have been removed).');
    return entry;
  }

  async function findPage(id) {
    return pageIn((await scanWiki()).pages, id);
  }

  // Two pages can't share a title: links find pages by their titles.
  function titleIsFree(pages, title, id) {
    const other = pages.find((e) => e.page.id !== id && Wiki.norm(e.page.title) === Wiki.norm(title));
    if (other) {
      throw new LibraryError(409, 'There’s already a page called “' + other.page.title + '”. Add a word in brackets to tell them apart, such as “' +
        title + ' (person)” or “' + title + ' (place)”.');
    }
  }

  // The file a page should have, wiki/<Category>/<Title>.json, with a number added when another
  // file has that name. current is the page's file now, which doesn't count as taken.
  async function pageFileFor(page, current) {
    const dir = path.join(wikiDir, Wiki.category(page.category).name);
    await fsp.mkdir(dir, { recursive: true });
    const taken = new Set((await fsp.readdir(dir)).map((n) => n.toLowerCase()));
    if (current && path.dirname(current).toLowerCase() === dir.toLowerCase()) taken.delete(path.basename(current).toLowerCase());
    const base = safeName(page.title, 100);
    let name = base + '.json';
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = base + ' (' + n + ').json';
    return path.join(dir, name);
  }

  // The saved versions of a page, newest first (their names, without ".json").
  async function versionNames(id) {
    try {
      return (await fsp.readdir(path.join(root, 'history', 'wiki', id)))
        .filter((n) => n.endsWith('.json') && VERSION_RE.test(n.slice(0, -5))).map((n) => n.slice(0, -5)).sort().reverse();
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
  }

  // Keeps a copy of a page as it is before it changes (the newest 200 copies are kept).
  async function keepVersion(entry) {
    const dir = path.join(root, 'history', 'wiki', entry.page.id);
    await fsp.mkdir(dir, { recursive: true });
    let name = versionStamp();
    while (await exists(path.join(dir, name + '.json'))) {
      await sleep(2);
      name = versionStamp();
    }
    await fsp.copyFile(entry.file, path.join(dir, name + '.json'));
    for (const old of (await versionNames(entry.page.id)).slice(KEEP_PAGE_VERSIONS)) await fsp.rm(path.join(dir, old + '.json'), { force: true });
  }

  // Saves a page: a new one (entry is null), or a change to one, keeping the version it
  // replaces. The file then moves to match the page's title and category, if Windows allows it.
  async function savePage(entry, page) {
    const want = await pageFileFor(page, entry && entry.file);
    if (!entry) {
      await writeAtomic(want, pageJson(page));
      return want;
    }
    await keepVersion(entry);
    await writeAtomic(entry.file, pageJson(page));
    pageCache.delete(entry.file);
    if (want === entry.file) return want;
    if (want.toLowerCase() === entry.file.toLowerCase()) {
      const tmp = path.join(path.dirname(entry.file), '~' + page.id + '.json.tmp');
      if (!(await moveWithRetry(entry.file, tmp))) return entry.file;
      if (await moveWithRetry(tmp, want)) return want;
      await moveWithRetry(tmp, entry.file);
      return entry.file;
    }
    return (await moveWithRetry(entry.file, want)) ? want : entry.file;
  }

  // Dates a change and says in a few words what it was.
  function stampChange(before, page, change) {
    page.changed = now();
    page.lastChange = change || Wiki.describeChange(before, page) || 'Saved';
  }
  const sameContent = (a, b) => JSON.stringify({ ...a, changed: null, lastChange: null }) === JSON.stringify({ ...b, changed: null, lastChange: null });

  function newPage(f) {
    const cat = Wiki.category(f.category);
    return normPage({
      id: newId(), title: f.title, category: cat.id, status: f.status || 'canon', aliases: f.aliases || [],
      body: f.body || '', personality: f.personality || '', powers: f.powers || '', pencil: f.pencil || '', facts: f.facts || cat.facts.map((label) => ({ label, value: '' })),
      relations: f.relations || [], timeline: f.timeline || [], errata: [], portrait: null, pictures: [],
      created: now(), changed: now(), lastChange: 'New page'
    });
  }

  // Everything the wiki shows: the pages, the books (for timelines) and the ideas in Planning
  // (canon ones wait to be added to a page; open ones show on the pages they mention).
  async function wiki() {
    const { pages, problems } = await scanWiki();
    const { books } = await scan();
    let ideas = [];
    try {
      ideas = (await readPlanning()).ideas;
    } catch (e) {
      problems.push({ file: 'planning.json', message: e.message });
    }
    return {
      series: (await info()).series,
      pages: pages.map((e) => e.page).sort(byTitle),
      books: sortBooks(books.map((e) => ({ id: e.book.id, title: e.book.title, number: e.book.number == null ? null : e.book.number }))),
      ideas,
      problems
    };
  }

  // One page, how many versions of it there are (the page as it is now counts as one), and
  // where it is on the map (null if it isn't).
  async function getPage(id) {
    const { pages } = await scanWiki();
    const entry = pageIn(pages, id);
    return { page: entry.page, versions: 1 + (await versionNames(id)).length, map: await mapRefs(id, pages) };
  }

  // A new page. Its facts start as the ones its category suggests, empty, unless sent.
  function createPage(fields) {
    check(fields && typeof fields === 'object', 'Send the page as an object.');
    const f = cleanPage(fields, false);
    return serial(async () => {
      const { pages } = await scanWiki();
      check(pages.length < WIKI_LIMITS.pages, 'There are too many pages to add another.');
      titleIsFree(pages, f.title, null);
      const page = newPage(f);
      await savePage(null, page);
      return { page };
    });
  }

  // Changes a page. Besides the page's own fields, an edit can send:
  //   retcons: [{ fact, why }]  facts whose new value is a retcon, each kept as a note on the page
  //   errata: [ids]             which retcon notes to keep (the others come off)
  //   keepOldTitle: true        a new title keeps the old one among the other names
  //   base                      the page's "changed" time when the edit began: if the page has
  //                             changed since, the edit is refused (409) rather than undo that
  //                             change. Send null, or leave it out, to save over it anyway.
  function updatePage(id, changes) {
    check(changes && typeof changes === 'object', 'Send the changes as an object.');
    const f = cleanPage(changes, true);
    return serial(async () => {
      const { pages } = await scanWiki();
      const entry = pageIn(pages, id);
      const before = entry.page;
      if (f.base != null && f.base !== before.changed) {
        throw new LibraryError(409, 'This page changed after you started editing it (in another window, or when an idea was added to it), ' +
          'so saving now would undo that change. To see it, open the page in a new tab. To keep your version anyway, save again.');
      }
      if ('title' in f && Wiki.norm(f.title) !== Wiki.norm(before.title)) titleIsFree(pages, f.title, id);
      const page = structuredClone(before);
      for (const k of ['title', 'category', 'status', 'aliases', 'body', 'personality', 'powers', 'pencil', 'facts', 'relations', 'timeline', 'portrait', 'pictures']) {
        if (k in f) page[k] = f[k];
      }
      if (f.keepOldTitle && page.title !== before.title && !page.aliases.some((a) => Wiki.norm(a) === Wiki.norm(before.title))) page.aliases.push(before.title);
      page.aliases = page.aliases.filter((a) => Wiki.norm(a) !== Wiki.norm(page.title));
      if (f.errata) {
        const keep = new Set(f.errata);
        page.errata = page.errata.filter((e) => keep.has(e.id));
      }
      if (f.retcons && f.retcons.length) {
        const why = new Map(f.retcons.map((r) => [Wiki.norm(r.fact), r.why]));
        for (const r of Wiki.findRetcons(before.facts, page.facts, f.retcons.map((x) => x.fact))) {
          page.errata.push({ id: newId(), fact: r.fact, was: r.was, now: r.now, why: why.get(Wiki.norm(r.fact)) || '', at: now() });
        }
      }
      // A picture the page didn't have before has to be in its folder.
      const had = new Set([before.portrait].concat(before.pictures.map((p) => p.file)));
      for (const file of [page.portrait].concat(page.pictures.map((p) => p.file))) {
        if (file && !had.has(file) && !(await exists(path.join(picturesDir, id, file)))) {
          throw new LibraryError(400, 'The picture “' + file + '” isn’t in this page’s pictures folder.');
        }
      }
      if (sameContent(before, page)) return { page: before, unchanged: true };
      stampChange(before, page);
      await savePage(entry, page);
      return { page };
    });
  }

  // Moves a page into the trash folder, as trash/<date and time> wiki <Title>/ holding its file
  // and its pictures.
  function trashPage(id) {
    return serial(async () => {
      const entry = await findPage(id);
      const dest = path.join(root, 'trash', stamp() + ' wiki ' + safeName(entry.page.title, 80));
      await fsp.mkdir(dest, { recursive: true });
      if (!(await moveWithRetry(entry.file, path.join(dest, path.basename(entry.file))))) {
        await fsp.rmdir(dest).catch(() => {});
        throw new LibraryError(409, 'Windows would not move the page’s file just now (it may be open somewhere). Try again in a moment.');
      }
      pageCache.delete(entry.file);
      const pics = path.join(picturesDir, id);
      if (await exists(pics)) {
        await fsp.mkdir(path.join(dest, 'pictures'), { recursive: true });
        await moveWithRetry(pics, path.join(dest, 'pictures', id));
      }
      return { trashedTo: path.relative(root, dest) };
    });
  }

  // Adds a picture to a page, as its main picture (as: 'portrait') or with the others. name is
  // the picture's file name on your computer, which the saved copy keeps where it can.
  function addPicture(id, buffer, opts) {
    check(buffer && buffer.length > 0, 'The picture was empty.');
    const ext = sniffPicture(buffer);
    check(ext, 'Pictures can be JPEG, PNG, WebP, GIF or AVIF files.');
    const portrait = !!opts && opts.as === 'portrait';
    const base = safeName(String((opts && opts.name) || '').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/^[.\s]+/, '') || 'Picture', 80);
    return serial(async () => {
      const entry = await findPage(id);
      const before = entry.page;
      check(portrait || before.pictures.length < WIKI_LIMITS.pictures, 'This page has as many pictures as it can hold.');
      const dir = path.join(picturesDir, id);
      await fsp.mkdir(dir, { recursive: true });
      const taken = new Set((await fsp.readdir(dir)).map((n) => n.toLowerCase()));
      let name = base + '.' + ext;
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = base + ' (' + n + ').' + ext;
      await writeAtomic(path.join(dir, name), buffer);
      const page = structuredClone(before);
      if (portrait) page.portrait = name;
      else page.pictures.push({ file: name, caption: '' });
      stampChange(before, page);
      await savePage(entry, page);
      return { page, file: name };
    });
  }

  // A picture file of a page: where it is, and its type.
  async function picture(id, name) {
    check(isId(id) && isPictureName(name), 'That is not a picture of a wiki page.');
    const file = path.join(picturesDir, id, name);
    try {
      const st = await fsp.stat(file);
      if (!st.isFile()) throw Object.assign(new Error('not a file'), { code: 'ENOENT' });
      return { file, size: st.size, mtimeMs: st.mtimeMs, type: PICTURE_TYPES[name.split('.').pop().toLowerCase()] };
    } catch (e) {
      if (e.code === 'ENOENT') throw new LibraryError(404, 'That picture isn’t there (it may have been moved or removed).');
      throw e;
    }
  }

  // The versions of a page, newest first, starting with the page as it is now ("now").
  async function pageHistory(id) {
    const entry = await findPage(id);
    const dir = path.join(root, 'history', 'wiki', id);
    const versions = [{ version: 'now', at: entry.page.changed, change: entry.page.lastChange, title: entry.page.title }];
    for (const v of await versionNames(id)) {
      try {
        const p = normPage(await readJson(path.join(dir, v + '.json')));
        versions.push({ version: v, at: p.changed, change: p.lastChange, title: p.title });
      } catch (e) {
        versions.push({ version: v, at: null, change: '', title: '', broken: 'This copy could not be read (' + e.message + ').' });
      }
    }
    return { versions };
  }

  async function readVersion(id, v) {
    check(typeof v === 'string' && VERSION_RE.test(v), 'That is not a version of the page.');
    try {
      return normPage({ ...(await readJson(path.join(root, 'history', 'wiki', id, v + '.json'))), id });
    } catch (e) {
      if (e.code === 'ENOENT') throw new LibraryError(404, 'That version of the page isn’t kept any more.');
      throw new LibraryError(500, 'That version of the page could not be read (' + e.message + ').');
    }
  }

  // An earlier version of a page, with the page as it is now.
  async function pageVersion(id, v) {
    const entry = await findPage(id);
    return { page: await readVersion(id, v), current: entry.page };
  }

  // Makes an earlier version the page as it is now. The version it replaces is kept too.
  function restorePage(id, v) {
    check(typeof v === 'string' && VERSION_RE.test(v), 'That is not a version of the page.');
    return serial(async () => {
      const { pages } = await scanWiki();
      const entry = pageIn(pages, id);
      const old = await readVersion(id, v);
      if (Wiki.norm(old.title) !== Wiki.norm(entry.page.title)) titleIsFree(pages, old.title, id);
      const page = { ...old, id, created: entry.page.created };
      stampChange(entry.page, page, 'Restored an earlier version');
      await savePage(entry, page);
      return { page };
    });
  }

  // A chapter's text, read again only when its file changes.
  async function chapterText(dir, ch) {
    const file = path.join(dir, 'chapters', String(ch.file || ''));
    try {
      const st = await fsp.stat(file);
      const hit = textCache.get(file);
      if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.text;
      const text = await fsp.readFile(file, 'utf8');
      textCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, text });
      return text;
    } catch (e) {
      if (e.code === 'ENOENT' || e.code === 'EISDIR') return '';
      throw e;
    }
  }

  async function booksInOrder() {
    const { books } = await scan();
    return books.sort((a, b) => (a.book.number == null) - (b.book.number == null) || (a.book.number || 0) - (b.book.number || 0) ||
      a.book.title.localeCompare(b.book.title));
  }

  // The chapters a page's names turn up in, book by book, and the names looked for.
  async function mentions(id) {
    const entry = await findPage(id);
    const names = Wiki.nameForms(entry.page);
    const re = Wiki.mentionRegex(names);
    const books = [];
    for (const b of await booksInOrder()) {
      const chapters = [];
      for (const ch of b.book.chapters) {
        const count = re ? Wiki.countMentions(await chapterText(b.dir, ch), re) : 0;
        if (count) chapters.push({ id: ch.id, label: Parser.labelFor(ch), title: ch.title || '', count });
      }
      books.push({ id: b.book.id, title: b.book.title, number: b.book.number == null ? null : b.book.number, chapters });
    }
    return { names, books };
  }

  // The words you said aren't names (wiki/not-names.json), in order. A file that can't be read
  // is an error when changing the list (so it's never saved over), and an empty list otherwise.
  const notNamesFile = path.join(wikiDir, 'not-names.json');
  async function readNotNames(strict) {
    try {
      const j = await readJson(notNamesFile);
      const words = j && Array.isArray(j.words) ? j.words : null;
      if (!words) throw new Error('it has no list of words');
      return words.filter((w) => typeof w === 'string' && w.trim());
    } catch (e) {
      if (e.code === 'ENOENT' || !strict) return [];
      throw new LibraryError(500, 'not-names.json in the library’s wiki folder could not be read (' + e.message + '). Fix or remove it, then try again.');
    }
  }

  // Sets the words that aren't names. Answers with the names spotted in the books, as
  // unpagedNames does.
  function setNotNames(words) {
    check(Array.isArray(words) && words.length <= 5000 && words.every((w) => isText(w, 100)), 'Send the words that aren’t names as a list (up to 5,000, each up to 100 characters).');
    return serial(async () => {
      await readNotNames(true);
      const seen = new Set(), list = [];
      for (const w of words) {
        const t = w.trim().replace(/\s+/g, ' ');
        if (t && !seen.has(Wiki.norm(t))) { seen.add(Wiki.norm(t)); list.push(t); }
      }
      list.sort((a, b) => a.localeCompare(b));
      await fsp.mkdir(wikiDir, { recursive: true });
      await writeAtomic(notNamesFile, JSON.stringify({ words: list }, null, 2) + '\n');
      return unpagedNames();
    });
  }

  // Names that keep turning up across the books (found as on a book's page) that no wiki page
  // has yet, most-mentioned first, and the words you said aren't names (hidden).
  async function unpagedNames() {
    const texts = [], where = [];
    for (const b of await booksInOrder()) {
      for (const ch of b.book.chapters) {
        texts.push(await chapterText(b.dir, ch));
        where.push({ book: b.book, ch });
      }
    }
    const hash = crypto.createHash('sha1');
    for (const t of texts) hash.update(t).update('\u0000');
    const key = hash.digest('hex');
    if (!namesCache || namesCache.key !== key) namesCache = { key, names: Parser.spotNames(texts, { limit: 150 }) };
    const covered = Wiki.coveredNames((await scanWiki()).pages.map((e) => e.page));
    const hidden = await readNotNames(false);
    for (const w of hidden) covered.add(Wiki.norm(w));
    const names = namesCache.names.filter((n) => !covered.has(Wiki.norm(n.name))).slice(0, 60).map((n) => {
      const w = where[n.first];
      return {
        name: n.name, mentions: n.mentions, chapters: n.chapters, speaks: n.speaks,
        first: w ? { book: w.book.title, number: w.book.number == null ? null : w.book.number, label: Parser.labelFor(w.ch) } : null
      };
    });
    return { names, hidden };
  }

  // Adds a canon idea to the wiki: to a page that's there ({ page: id }) or a new one ({ title,
  // category }). The idea, and its note, go at the end of the page's text, and the idea keeps
  // the page's id. Answers with the page and the whole plan, like any change to the plan.
  function ideaToWiki(ideaId, target) {
    check(target && typeof target === 'object', 'Say which page the idea goes on.');
    check(target.page == null || isId(target.page), 'That is not a wiki page id.');
    const f = target.page ? null : cleanPage({ title: target.title, category: target.category }, false);
    return serial(async () => {
      const data = await readPlanning();
      const idea = findItem(data.ideas, ideaId, 'That idea is not in the plan (it may have been deleted).');
      check(idea.state === 'canon', 'Only canon ideas go into the wiki. Make this one canon first.');
      const { pages } = await scanWiki();
      const para = [idea.text, idea.note].map((t) => (t || '').trim()).filter(Boolean).join('\n\n');
      let entry = null, page;
      if (target.page) {
        entry = pageIn(pages, target.page);
        page = structuredClone(entry.page);
        page.body = page.body.trim() ? page.body.replace(/\s+$/, '') + '\n\n' + para : para;
        stampChange(entry.page, page, 'Canon idea added: “' + shortText(idea.text, 60) + '”');
      } else {
        check(pages.length < WIKI_LIMITS.pages, 'There are too many pages to add another.');
        titleIsFree(pages, f.title, null);
        page = newPage({ ...f, body: para });
        page.lastChange = 'New page, from a canon idea';
      }
      await ensure();
      await savePage(entry, page);
      Object.assign(idea, { wiki: page.id, wikiAt: now(), changed: now() });
      await writePlanning(data);
      return { page, item: idea, ideas: data.ideas, scenes: data.scenes, threads: data.threads };
    });
  }

  /* ---------- Search ---------- */

  const SEARCH_LIMIT = 200; // wiki results, and planning items, sent at most
  const EXCERPTS = 3;       // paragraphs sent for each chapter

  // A chapter's paragraphs, numbered as on the reading page (scene breaks count), and the same
  // paragraphs folded for searching. Kept with the chapter's text until its file changes.
  async function chapterParas(dir, ch) {
    const text = await chapterText(dir, ch);
    const hit = textCache.get(path.join(dir, 'chapters', String(ch.file || '')));
    const make = () => {
      const paras = Parser.splitParagraphs(text);
      return { paras, folded: paras.map(Search.fold) };
    };
    if (!hit || hit.text !== text) return make();
    return hit.search || (hit.search = make());
  }

  // A line of a page (a fact, a relationship, a timeline event) without its formatting.
  const flat = (t) => Wiki.inlineText(Wiki.parseInline(String(t == null ? '' : t)));
  const rowText = (r) => (r.year != null ? r.year + ': ' : '') + flat(r.what) + (r.when ? ' (' + flat(r.when) + ')' : '');

  // Everything a search finds (what can be typed is described in public/search.js): wiki pages
  // (with before: or after:, their timeline events instead; with opts.retcons, retconned facts
  // too), chapters with up to three of their paragraphs, and planning items. Each has a title
  // and an excerpt, with marks: [start, end] pairs of where the words are in them. cut says
  // where there was more than could be sent; notes are what couldn't be understood.
  async function search(query, opts) {
    check(typeof query === 'string' && query.length <= 500, 'A search can be up to 500 characters long.');
    const q = Search.parse(query);
    const out = { notes: q.notes.slice(), wiki: [], chapters: [], planning: [], cut: { wiki: false, planning: false } };
    if (q.empty || q.filters.none) return out;
    const f = q.filters;
    const m = Search.compile(q.words);
    const marks = (t) => (m ? m.ranges(Search.fold(t)) : []);
    const piece = (t, max) => Search.excerpt(t, marks(t), max);
    // Whether every word is in one of the texts.
    const covers = (texts) => {
      if (!m) return true;
      const got = new Array(m.size).fill(false);
      for (const t of texts) if (t) m.found(Search.fold(t)).forEach((x, i) => { if (x) got[i] = true; });
      return got.every(Boolean);
    };
    const part = (p) => !f.in || f.in.has(p);
    const kind = (k) => !f.type || f.type.has(k);
    const status = (s) => !f.status || f.status.has(s);
    const years = f.before != null || f.after != null;
    const inYears = (y) => y != null && (f.before == null || y < f.before) && (f.after == null || y > f.after);
    const books = await booksInOrder();
    const bookInfo = new Map(books.map((b) => [b.book.id, { id: b.book.id, title: b.book.title, number: b.book.number == null ? null : b.book.number }]));
    const book = (id) => (id ? bookInfo.get(id) || null : null);
    let inBook = null;
    if (f.book) {
      inBook = new Set(books.filter((b) => [...f.book].some((v) => Search.bookMatches(v, b.book))).map((b) => b.book.id));
      if (!inBook.size) {
        out.notes.push('No book matches ' + [...f.book].map((v) => '“book:' + v + '”').join(' or ') + '. Give a book’s number, such as book:2, or a word of its title.');
        return out;
      }
    }

    if (part('wiki')) {
      const hits = [];
      for (const { page: p } of (await scanWiki()).pages) {
        if (!kind(p.category)) continue;
        const info = { id: p.id, title: p.title, category: p.category, status: p.status };
        const names = [p.title].concat(p.aliases);
        if (years) {
          if (!status(p.status)) continue;
          for (const r of p.timeline) {
            if (!inYears(r.year) || (inBook && !inBook.has(r.book))) continue;
            const text = rowText(r);
            if (!covers(names.concat(text))) continue;
            hits.push({ kind: 'event', page: info, year: r.year, book: book(r.book), title: p.title, titleMarks: marks(p.title), excerpt: piece(text), score: 0 });
          }
          continue;
        }
        if (inBook) continue; // a page isn't in one book (its timeline events can be, with before: or after:)
        if (opts && opts.retcons && !f.status) {
          for (const e of p.errata) {
            if (!covers(names.concat(e.fact + ': ' + e.was))) continue;
            const title = p.title + ' · ' + e.fact;
            const show = 'Was “' + e.was + '”, now “' + e.now + '”.' + (e.why ? ' ' + e.why : '');
            hits.push({ kind: 'retcon', page: info, fact: e.fact, was: e.was, now: e.now, at: e.at || null, title, titleMarks: marks(title), excerpt: piece(show), score: -1 });
          }
        }
        // A canon page can be here for status:draft by its pencilled note.
        const pencilOnly = !status(p.status);
        if (pencilOnly && !(f.status.has('draft') && p.pencil)) continue;
        const fields = [
          ...p.aliases.map((a) => ({ text: a, show: 'Also called ' + a, alias: true })),
          ...p.facts.filter((x) => x.value).map((x) => ({ text: x.label + ': ' + flat(x.value) })),
          ...Wiki.plain(p.body).split('\n\n').map((t) => ({ text: t })),
          ...Wiki.SECTIONS.flatMap((sec) => Wiki.plain(p[sec.id]).split('\n\n').map((t) => ({ text: t, show: sec.name + ': ' + t }))),
          p.pencil ? { text: p.pencil, show: 'Pencilled in: ' + p.pencil, pencil: true } : null,
          ...p.relations.map((r) => ({ text: flat(r.to) + (r.what ? ': ' + flat(r.what) : '') })),
          ...p.timeline.map((r) => ({ text: rowText(r) })),
          ...p.pictures.filter((x) => x.caption).map((x) => ({ text: x.caption, show: 'Picture: ' + x.caption }))
        ].filter((x) => x && x.text.trim());
        if (!covers([p.title].concat(fields.map((x) => x.text)))) continue;
        const ft = Search.fold(p.title);
        const titleAll = !!m && m.all(ft);
        // The excerpt: the part of the page with the most of the words (its pencilled note, if
        // that's why it's here), or else the start of its text. Its other names come last, as
        // they say the least, and not at all when its title shows the words already.
        let best = pencilOnly ? fields.find((x) => x.pencil) : null, most = 0;
        if (!best && m) {
          for (const x of fields.filter((y) => !y.alias).concat(titleAll ? [] : fields.filter((y) => y.alias))) {
            const n = m.found(Search.fold(x.text)).filter(Boolean).length;
            if (n > most) {
              most = n;
              best = x;
            }
          }
        }
        const shown = best ? best.show || best.text : Wiki.lead(p);
        const score = !m ? 0 : (ft === q.words.map((w) => w.text).join(' ') ? 300 : 0) + (titleAll ? 200 : 0) +
          (p.aliases.some((a) => m.all(Search.fold(a))) ? 100 : 0) + most;
        hits.push({ kind: 'page', page: info, title: p.title, titleMarks: marks(p.title), excerpt: shown ? piece(shown) : null, score });
      }
      hits.sort((a, b) => b.score - a.score || (a.kind === 'event' && b.kind === 'event' ? a.year - b.year : 0) ||
        a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
      out.cut.wiki = hits.length > SEARCH_LIMIT;
      out.wiki = hits.slice(0, SEARCH_LIMIT).map(({ score, ...x }) => x);
    }

    if (part('chapters') && kind('chapter') && !years) {
      for (const b of books) {
        if (inBook && !inBook.has(b.book.id)) continue;
        for (const ch of b.book.chapters) {
          if (!status(ch.status)) continue;
          const title = Parser.labelFor(ch) + (ch.title ? ': ' + ch.title : '');
          const hit = { book: book(b.book.id), id: ch.id, status: ch.status, title, titleMarks: marks(title), count: 0, passages: 0, excerpts: [] };
          if (m) {
            const { paras, folded } = await chapterParas(b.dir, ch);
            for (let i = 0; i < paras.length; i++) {
              if (paras[i] === Parser.BREAK || !m.all(folded[i])) continue;
              const r = m.ranges(folded[i]);
              hit.passages++;
              hit.count += r.length;
              if (hit.excerpts.length < EXCERPTS) hit.excerpts.push({ p: i, ...Search.excerpt(paras[i], r, 240) });
            }
            if (!hit.passages && !m.all(Search.fold(title))) continue;
          }
          out.chapters.push(hit);
        }
      }
    }

    if (part('planning') && !years) {
      let data = null;
      try {
        data = await readPlanning();
      } catch (e) {
        out.notes.push('Planning couldn’t be searched: ' + e.message);
      }
      if (data) {
        const items = [];
        const IDEA_STATUS = { open: 'draft', canon: 'canon', dropped: 'dropped' };
        if (kind('idea')) {
          for (const state of IDEA_STATES) {
            for (const i of data.ideas) {
              if (i.state !== state || !status(IDEA_STATUS[i.state]) || (inBook && !inBook.has(i.book)) || !covers([i.text, i.note])) continue;
              items.push({ kind: 'idea', id: i.id, state: i.state, book: book(i.book), wiki: i.wiki || null, title: i.text, titleMarks: marks(i.text), excerpt: i.note ? piece(i.note) : null });
            }
          }
        }
        if (kind('scene')) {
          const at = new Map(books.map((b, n) => [b.book.id, n]));
          const cards = data.scenes.map((s, n) => ({ s, n }))
            .sort((a, b) => (at.has(a.s.book) ? at.get(a.s.book) : 1e9) - (at.has(b.s.book) ? at.get(b.s.book) : 1e9) || a.n - b.n);
          for (const { s } of cards) {
            if (!status(s.done ? 'written' : 'planned') || (inBook && !inBook.has(s.book))) continue;
            const more = [s.summary, s.blocked ? 'Waits on: ' + s.blocked : '', [s.when, s.pov].filter(Boolean).join(' · ')].filter(Boolean);
            if (!covers([s.title].concat(more))) continue;
            const best = (m && more.find((t) => m.found(Search.fold(t)).some(Boolean))) || s.summary;
            items.push({ kind: 'scene', id: s.id, book: book(s.book), chapter: s.chapter, done: !!s.done, title: s.title, titleMarks: marks(s.title), excerpt: best ? piece(best) : null });
          }
        }
        if (kind('thread') && !f.status && !inBook) {
          for (const t of data.threads) {
            if (!covers([t.name, t.note])) continue;
            items.push({ kind: 'thread', id: t.id, resolved: t.resolved, title: t.name, titleMarks: marks(t.name), excerpt: t.note ? piece(t.note) : null });
          }
        }
        out.cut.planning = items.length > SEARCH_LIMIT;
        out.planning = items.slice(0, SEARCH_LIMIT);
      }
    }
    return out;
  }

  // The retcon check: the retcon notes on the wiki's pages whose old wording a chapter may still
  // have. A sentence counts when it has a word of the old value that isn't in the new one, with
  // the fact's name in the same sentence (or, for names and numbers, the page's name: see
  // retconTerms in public/search.js). Up to six chapters for each note, in reading order, each
  // with up to two of its sentences; the newest note first. retcons counts every note there is.
  async function retconCheck(pages) {
    const known = pages.flatMap((p) => Wiki.nameForms(p).map(Search.fold));
    const notes = [];
    let retcons = 0;
    for (const p of pages) {
      for (const e of p.errata) {
        retcons++;
        const terms = Search.retconTerms(e, Wiki.nameForms(p), known);
        if (!terms) continue;
        notes.push({
          page: { id: p.id, title: p.title, category: p.category }, id: e.id, fact: e.fact, was: e.was, now: e.now,
          why: e.why || '', at: e.at || null, look: terms.old, chapters: [], more: 0, finder: Search.retconMatcher(terms)
        });
      }
    }
    if (notes.length) {
      for (const b of await booksInOrder()) {
        for (const ch of b.book.chapters) {
          const { paras, folded } = await chapterParas(b.dir, ch);
          for (const n of notes) {
            const quotes = [];
            let count = 0;
            for (let i = 0; i < paras.length; i++) {
              const found = Search.retconQuotes(paras[i], folded[i], n.finder);
              count += found.length;
              for (const x of found) if (quotes.length < 2) quotes.push({ p: i, ...x });
            }
            if (!count) continue;
            if (n.chapters.length >= 6) n.more++;
            else {
              n.chapters.push({
                book: { id: b.book.id, title: b.book.title, number: b.book.number == null ? null : b.book.number },
                id: ch.id, label: Parser.labelFor(ch), title: ch.title || '', count, quotes
              });
            }
          }
        }
      }
    }
    const errata = notes.filter((n) => n.chapters.length).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    return { retcons, errata: errata.map(({ finder, ...n }) => n) };
  }

  // What the search page shows before anything is typed: the retcon check, and things to try
  // (the two pages changed last, the latest year on the world timeline, a book's number).
  async function searchStart() {
    const pages = (await scanWiki()).pages.map((e) => e.page);
    const numbered = (await booksInOrder()).filter((b) => b.book.number != null);
    const years = pages.flatMap((p) => p.timeline.map((r) => r.year)).filter((y) => y != null);
    return {
      check: await retconCheck(pages),
      examples: {
        names: pages.slice().sort((a, b) => String(b.changed || '').localeCompare(String(a.changed || ''))).slice(0, 2).map((p) => p.title),
        year: years.length ? years.reduce((a, b) => Math.max(a, b)) : null,
        book: numbered.length ? String(numbered[Math.min(1, numbered.length - 1)].book.number) : null
      }
    };
  }

  /* ---------- The map ---------- */

  const mapDir = path.join(root, 'map');
  const mapFile = path.join(mapDir, 'map.json');
  const mapHistory = path.join(root, 'history', 'map');
  let lastMapCopy = 0;
  let sound = null, looked = ''; // the shapes when this version, or a later one, last saved them; and the newest copy looked at for that

  // Those shapes: as this copy of the app last read or saved them, or else from the newest of the
  // copies in history/map that was saved by this version or a later one (null when there's none).
  async function lastSound() {
    if (sound) return sound;
    const names = (await fsp.readdir(mapHistory).catch(() => [])).filter((n) => n.endsWith(' map.json')).sort().reverse();
    for (const n of names) {
      if (n <= looked) break;
      const file = path.join(mapHistory, n), fh = await fsp.open(file).catch(() => null);
      if (!fh) continue;
      const { buffer, bytesRead } = await fh.read(Buffer.alloc(80), 0, 80, 0).finally(() => fh.close()), said = /"version":\s*(\d+)/.exec(buffer.toString('utf8', 0, bytesRead));
      if (!said || Number(said[1]) < MAP_KEEPS) continue;
      const j = await readJson(file).catch(() => null);
      if (j && Array.isArray(j.shapes)) return (sound = j.shapes);
    }
    looked = names[0] || looked;
    return null;
  }

  // map.json, or an empty map if there isn't one yet. A file that can't be read is an error,
  // never treated as empty, so a damaged map is never saved over.
  async function readMap() {
    let j;
    try {
      j = await readJson(mapFile);
    } catch (e) {
      if (e.code === 'ENOENT') return { shapes: [], pins: [], notes: [], worlds: [homeWorld()], constellations: [], scan: null };
      throw new LibraryError(500, 'map.json in the library’s map folder could not be read (' + e.message + '). Nothing on the map can be changed until it is fixed. ' +
        'Copies from before changes are in the history\\map folder of the library.');
    }
    if (!j || typeof j !== 'object') j = {};
    const list = (k) => (Array.isArray(j[k]) ? j[k].filter((x) => x && typeof x === 'object' && isId(x.id)) : []), shapes = list('shapes');
    if (j.version >= MAP_KEEPS) sound = shapes;
    else {
      const was = await lastSound(), n = was ? heal(shapes, was) : 0;
      if (n) {
        console.log('  An older copy of the app saved the map without all of it: ' + n + (n === 1 ? ' thing was' : ' things were') + ' put right.');
        // (and it's saved so, unless the map has gone since)
        setTimeout(() => changeMap(async (now) => check(now.shapes.length, 'The map is empty.')).catch(() => {}), 50).unref();
      }
    }
    const data = {
      shapes: shapes.map(keeping(normShape)), pins: list('pins').map(keeping(normPin)), notes: list('notes').map(keeping(normNote)),
      worlds: normWorlds(list('worlds')), constellations: list('constellations').map(keeping(normConstellation)), scan: normScan(j.scan)
    };
    data[KEPT] = Object.fromEntries(Object.entries(j).filter(([k]) => !(k in data)));
    return data;
  }

  // Saves the map, first keeping a copy of the one it replaces (at most one copy a minute, so
  // dragging a slider doesn't make dozens; the newest 100 are kept). One item to a line.
  async function writeMap(data) {
    await fsp.mkdir(mapDir, { recursive: true });
    if (Date.now() - lastMapCopy > 60000 && (await exists(mapFile))) {
      await fsp.mkdir(mapHistory, { recursive: true });
      await fsp.copyFile(mapFile, path.join(mapHistory, stamp() + ' map.json'));
      lastMapCopy = Date.now();
      await keepNewest(mapHistory, ' map.json', KEEP_MAP_COPIES);
    }
    const lines = (items) => (items.length ? '[\n' + items.map((x) => '    ' + JSON.stringify(whole(x))).join(',\n') + '\n  ]' : '[]');
    const { version, ...more } = data[KEPT] || {};
    await writeAtomic(mapFile, '{\n  "version": ' + Math.max(MAP_VERSION, version || 0) + ',\n' + MAP_LISTS.map((k) => '  "' + k + '": ' + lines(data[k]) + ',\n').join('') +
      Object.keys(more).map((k) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(more[k]) + ',\n').join('') + '  "scan": ' + JSON.stringify(data.scan) + '\n}\n');
    sound = data.shapes.map(whole);
  }

  // Removes all but the newest keep files in dir whose names end with ending.
  async function keepNewest(dir, ending, keep) {
    const names = (await fsp.readdir(dir)).filter((n) => n.endsWith(ending)).sort();
    for (const n of names.slice(0, Math.max(0, names.length - keep))) await fsp.rm(path.join(dir, n), { force: true });
  }

  // One change to the map: read it, change it, save it, in turn with every other change.
  function changeMap(fn) {
    return serial(async () => {
      const data = await readMap();
      const out = await fn(data);
      await ensure();
      await writeMap(data);
      return out;
    });
  }

  // Everything the map page needs: the map, the wiki's pages (to pin and link, with the first
  // year on each page's timeline), and the years the world's timeline and each book cover.
  async function map() {
    const data = await readMap();
    const pages = (await scanWiki()).pages.map((e) => e.page).sort(byTitle);
    const rows = pages.flatMap((p) => p.timeline || []);
    const books = (await booksInOrder()).map((e) => ({
      id: e.book.id, title: e.book.title, number: e.book.number == null ? null : e.book.number,
      years: yearSpan(rows.filter((r) => r.book === e.book.id))
    }));
    return {
      ...data,
      pages: pages.map((p) => ({
        id: p.id, title: p.title, category: p.category, status: p.status, aliases: p.aliases, year: (yearSpan(p.timeline || []) || [null])[0], portrait: p.portrait || null,
        ...(p.category === 'races' ? { made: p.created || null } : {})
      })),
      books,
      years: yearSpan(rows)
    };
  }

  // Where a wiki page is on the map, for the page itself: the shapes linked to it, and its pins
  // with the place each is in. null when it isn't on the map (or the map can't be read).
  async function mapRefs(id, pages) {
    let data;
    try {
      data = await readMap();
    } catch {
      return null;
    }
    const titles = new Map(pages.map((e) => [e.page.id, e.page]));
    const worlds = new Map(data.worlds.map((w) => [w.id, w]));
    const shapes = data.shapes.filter((s) => s.page === id).map((s) => ({ id: s.id, kind: s.kind, level: s.level }));
    const pins = data.pins.filter((p) => p.page === id).map((p) => {
      const at = Atlas.placeAt(data.shapes.filter((s) => s.world === p.world), p.at);
      const w = p.world !== HOME_WORLD && worlds.get(p.world);
      const place = (at ? Atlas.nameOf(at, titles) : '') + (w ? (at ? ', on ' : 'on ') + ((w.page && titles.has(w.page) && titles.get(w.page).title) || w.name || defaultWorldName(w.kind)) : '');
      return { id: p.id, year: p.year, place };
    }).sort((a, b) => (a.year != null) - (b.year != null) || (a.year || 0) - (b.year || 0)); // a pin with no year is where they start
    const me = titles.get(id), race = me && me.category === 'races' ? raceRefs(me, data, titles) : null;
    return shapes.length || pins.length || race ? { shapes, pins, ...(race ? { race } : {}) } : null;
  }

  // Where a race lives, the most of them first (each { id, name, part, count } in ordinary times), and
  // the people whose Race it is. They're known by the page, or by any of its names.
  function raceRefs(me, data, titles) {
    const names = [me.title].concat(me.aliases || []).map(Wiki.norm), lives = [], isMe = (r) => (r.page ? r.page === me.id : names.includes(Wiki.norm(r.name)));
    for (const sh of data.shapes) {
      if (!Atlas.isTown(sh) || !sh.people || !sh.people.races.some(isMe)) continue;
      const { usual } = Folk.peopleOf(Object.assign({}, sh, { mods: null }), null), mine = Folk.racesOf(sh, usual).races.filter(isMe);
      if (mine.length) lives.push({ id: sh.id, name: Atlas.nameOf(sh, titles), part: mine.reduce((n, r) => n + r.part, 0), count: mine.reduce((n, r) => n + r.count, 0) });
    }
    const said = new RegExp('(^|[^\\p{L}])(' + names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')($|[^\\p{L}])', 'u');
    const kin = [...titles.values()].filter((p) => p.category === 'people' && (p.facts || []).some((f) => Wiki.norm(f.label) === 'race' && said.test(Wiki.norm(Wiki.inlineText(Wiki.parseInline(f.value))))));
    return { lives: lives.sort((a, b) => b.count - a.count), kin: kin.map((p) => ({ id: p.id, title: p.title })).sort((a, b) => a.title.localeCompare(b.title)) };
  }

  // A world the map has, or a 404.
  function worldOn(data, id) {
    const w = data.worlds.find((x) => x.id === id);
    if (!w) throw new LibraryError(404, 'That world isn’t on the map (it may have been erased).');
    return w;
  }

  // Every list of the map, empty: what deleteMapItem and restoreMapItems answer with.
  const noItems = () => Object.fromEntries(MAP_LISTS.map((k) => [k, []]));

  function addMapItem(list, fields) {
    check(fields && typeof fields === 'object', 'Send the ' + MAP_ONE[list] + ' as an object.');
    const f = cleanMapItem[list](fields, false);
    if (list === 'shapes') check(f.from == null || f.until == null || f.from <= f.until, 'The first year must come before the last.');
    return changeMap(async (data) => {
      check(data[list].length < MAP_LIMITS[list], 'There are too many ' + list + ' on the map to add another.');
      if (f.world) worldOn(data, f.world);
      if (list === 'shapes' && f.level === 'city') {
        if (!data.shapes.some((s) => s.id === f.town && Atlas.isTown(s) && s.world === f.world)) throw new LibraryError(404, 'That town isn’t on the map (it may have been erased).');
      }
      if (list === 'worlds' && f.kind === 'moon') check(worldOn(data, f.parent).kind === 'planet', 'A moon goes round a planet, not another moon.');
      if (list === 'shapes') fitKind(f.kind, f);
      if (list === 'shapes' && !f.name) f.name = defaultShapeName(f.kind);
      if (list === 'worlds' && !f.name) f.name = defaultWorldName(f.kind);
      if (list === 'constellations' && !f.name) f.name = 'Unnamed stars';
      if (f.page) await findPage(f.page);
      const item = { id: newId(), ...f, created: now(), changed: now() };
      data[list].push(item);
      return { item };
    });
  }

  function updateMapItem(list, id, changes) {
    check(changes && typeof changes === 'object', 'Send the changes as an object.');
    const f = cleanMapItem[list](changes, true);
    return changeMap(async (data) => {
      const item = data[list].find((x) => x.id === id);
      if (!item) throw new LibraryError(404, 'That ' + MAP_ONE[list] + ' isn’t on the map (it may have been erased).');
      if (f.page && f.page !== item.page) await findPage(f.page);
      if (list === 'shapes') {
        const from = 'from' in f ? f.from : item.from, until = 'until' in f ? f.until : item.until;
        check(from == null || until == null || from <= until, 'The first year must come before the last.');
        fitKind(item.kind, f);
      }
      if (list === 'worlds' && 'parent' in f) {
        check(item.kind === 'moon', 'Only a moon goes round another world.');
        check(f.parent !== item.id && worldOn(data, f.parent).kind === 'planet', 'A moon goes round a planet, not another moon.');
      }
      if (list === 'worlds' && 'name' in f && !f.name) f.name = defaultWorldName(item.kind);
      if (list === 'constellations') {
        const n = (f.pts || item.pts).length;
        check((f.links || item.links).every((l) => l[0] < n && l[1] < n), 'A constellation’s lines each join two of its stars.');
        if ('name' in f && !f.name) f.name = 'Unnamed stars';
      }
      Object.assign(item, f, { changed: now() });
      if (item[KEPT]) for (const k of Object.keys(f)) delete item[KEPT][k];
      return { item };
    });
  }

  // Erases an item. Erasing a town erases its street map too, and erasing a world erases its
  // map, its sky and its moons. Answers with what was erased, so the app can put it back
  // (restoreMapItems).
  function deleteMapItem(list, id) {
    return changeMap(async (data) => {
      const item = data[list].find((x) => x.id === id);
      if (!item) throw new LibraryError(404, 'That ' + MAP_ONE[list] + ' isn’t on the map (it may have been erased already).');
      check(!(list === 'worlds' && id === HOME_WORLD), 'The home world can’t be erased. Erase what’s drawn on it instead.');
      const removed = noItems();
      const take = (k, test) => {
        removed[k].push(...data[k].filter(test));
        data[k] = data[k].filter((x) => !test(x));
      };
      take(list, (x) => x === item);
      if (list === 'shapes' && Atlas.isTown(item)) take('shapes', (s) => s.town === item.id);
      if (list === 'worlds') {
        take('worlds', (w) => w.parent === item.id);
        const gone = new Set(removed.worlds.map((w) => w.id));
        for (const k of ['shapes', 'pins', 'notes', 'constellations']) take(k, (x) => gone.has(x.world));
      }
      return { removed };
    });
  }

  // Puts erased items back, keeping their ids, as deleteMapItem gave them ({ shapes, pins,
  // notes, worlds, constellations }). Anything whose id is on the map already is left alone,
  // and so is anything on a world that isn't there, a moon whose planet isn't there, and a
  // street-map shape whose town isn't there. Answers with what was put back.
  function restoreMapItems(body) {
    check(body && typeof body === 'object', 'Send what to put back as an object.');
    const back = {};
    for (const list of MAP_LISTS) {
      const arr = body[list] == null ? [] : body[list];
      check(Array.isArray(arr) && arr.length <= MAP_LIMITS[list], 'Send the ' + list + ' to put back as a list.');
      back[list] = arr.map((x) => {
        check(x && typeof x === 'object' && isId(x.id), 'Each thing to put back needs its id.');
        const f = cleanMapItem[list](x, false);
        if (list === 'shapes' && !f.name) f.name = defaultShapeName(f.kind);
        if (list === 'worlds' && !f.name) f.name = defaultWorldName(f.kind);
        if (list === 'constellations' && !f.name) f.name = 'Unnamed stars';
        return { id: x.id, ...f, created: isText(x.created, 40) ? x.created : now(), changed: now() };
      });
    }
    return changeMap(async (data) => {
      const put = noItems();
      // Worlds first (planets before their moons), then what's on them.
      back.worlds.sort((p, q) => (p.kind === 'moon') - (q.kind === 'moon'));
      for (const list of ['worlds', 'shapes', 'pins', 'notes', 'constellations']) {
        const have = new Set(data[list].map((x) => x.id));
        for (const item of back[list]) {
          if (have.has(item.id) || data[list].length >= MAP_LIMITS[list]) continue;
          if (list === 'worlds' && item.kind === 'moon' && !data.worlds.some((w) => w.id === item.parent && w.kind === 'planet')) continue;
          if (list !== 'worlds' && !data.worlds.some((w) => w.id === item.world)) continue;
          if (list === 'shapes' && item.level === 'city' && !data.shapes.some((s) => s.id === item.town && Atlas.isTown(s) && s.world === item.world)) continue;
          data[list].push(item);
          put[list].push(item);
          have.add(item.id);
        }
      }
      return put;
    });
  }

  // Changes a world's map in one go: how the map grows a world afresh (or wipes it and starts
  // over), grows a land from its sketch, how Claude draws (connector.js), and how any of these
  // is undone. body: { world, remove, removePins, removeNotes, wipe, add, pins, notes }:
  //   remove, removePins, removeNotes: the ids of shapes, pins and notes on that world to erase
  //     (a town takes its street map with it). wipe: true erases everything on the world
  //     instead: all its shapes, pins and notes.
  //   add: the shapes to put on it, each as addMapItem takes one; pins and notes the same.
  // Whatever's added keeps an id it brings if that id is free (once the erasing is done), as
  // restoreMapItems does, so a swap undoes by swapping back; and its place among the others, if
  // it's there already. Answers with { removed, added,
  // put }: removed as deleteMapItem answers it, added the shapes put on, and put { pins, notes }.
  function swapMapShapes(body) {
    check(body && typeof body === 'object', 'Send the swap as an object.');
    const world = body.world == null ? HOME_WORLD : body.world;
    check(isId(world), 'That is not a world on the map.');
    check(body.wipe == null || typeof body.wipe === 'boolean', 'Wipe is true or false.');
    const wipe = body.wipe === true;
    const ids = (k, list) => {
      const arr = body[k] == null ? [] : body[k];
      check(Array.isArray(arr) && arr.length <= MAP_LIMITS[list] && arr.every(isId), 'Send the ' + list + ' to erase as a list of their ids.');
      return new Set(arr);
    };
    const gone = { shapes: ids('remove', 'shapes'), pins: ids('removePins', 'pins'), notes: ids('removeNotes', 'notes') };
    const bring = {};
    for (const [k, list] of [['add', 'shapes'], ['pins', 'pins'], ['notes', 'notes']]) {
      const arr = body[k] == null ? [] : body[k];
      check(Array.isArray(arr) && arr.length <= MAP_LIMITS[list], 'Send the ' + list + ' to add as a list.');
      bring[list] = arr.map((x) => {
        check(x && typeof x === 'object', 'Send each ' + MAP_ONE[list] + ' to add as an object.');
        const f = cleanMapItem[list](x, false);
        check(f.world === world, 'Everything in a swap goes on the one world.');
        if (list === 'shapes') {
          check(f.from == null || f.until == null || f.from <= f.until, 'The first year must come before the last.');
          fitKind(f.kind, f);
          if (!f.name) f.name = defaultShapeName(f.kind);
        }
        return { id: isId(x.id) ? x.id : null, ...f, created: isText(x.created, 40) ? x.created : now(), changed: now() };
      });
    }
    return changeMap(async (data) => {
      worldOn(data, world);
      const hit = (list) => (x) => x.world === world && (wipe || gone[list].has(x.id));
      const towns = new Set(data.shapes.filter((s) => hit('shapes')(s) && Atlas.isTown(s)).map((s) => s.id));
      const out = { shapes: (s) => hit('shapes')(s) || (s.world === world && s.level === 'city' && towns.has(s.town)), pins: hit('pins'), notes: hit('notes') };
      const removed = noItems(), next = {};
      for (const list of ['shapes', 'pins', 'notes']) {
        removed[list] = data[list].filter(out[list]);
        const kept = data[list].filter((x) => !out[list](x));
        check(kept.length + bring[list].length <= MAP_LIMITS[list], 'There would be too many ' + list + ' on the map (' + MAP_LIMITS[list].toLocaleString('en') + ' at most).');
        const have = new Set(kept.map((x) => x.id));
        for (const it of bring[list]) {
          if (!it.id || have.has(it.id)) it.id = newId();
          have.add(it.id);
        }
        // (one that comes back in place of itself keeps its place in the list)
        const back = new Map(bring[list].map((x) => [x.id, x]));
        next[list] = data[list].flatMap((x) => {
          if (!out[list](x)) return [x];
          const b = back.get(x.id);
          back.delete(x.id);
          if (!b) return [];
          if (x[KEPT] && b.kind === x.kind) b[KEPT] = Object.fromEntries(Object.entries(x[KEPT]).filter(([k]) => k === 'kind' || !(k in b)));
          return [b];
        }).concat(...back.values());
      }
      const townIds = new Set(next.shapes.filter(Atlas.isTown).map((s) => s.id));
      for (const it of bring.shapes) if (it.level === 'city') check(townIds.has(it.town), 'A street map’s shape needs its town on the map too.');
      for (const list of ['shapes', 'pins', 'notes']) data[list] = next[list];
      return { removed, added: bring.shapes, put: { pins: bring.pins, notes: bring.notes } };
    });
  }

  // Makes many shapes canon in one go, or drafts again: { ids, canon }. One that is already, or
  // isn't on the map any more, is left alone. Answers with those that changed: { items: [{ id,
  // canon, changed }] }.
  function canonMapShapes(body) {
    check(body && typeof body === 'object', 'Send what to make canon as an object.');
    const { ids, canon } = body;
    check(Array.isArray(ids) && ids.length <= MAP_LIMITS.shapes && ids.every(isId), 'Send the shapes as a list of their ids.');
    check(typeof canon === 'boolean', 'Canon is true or false.');
    const want = new Set(ids);
    return changeMap(async (data) => {
      const items = data.shapes.filter((x) => want.has(x.id) && x.canon !== canon), at = now();
      for (const x of items) {
        Object.assign(x, { canon, changed: at });
        if (x[KEPT]) delete x[KEPT].canon;
      }
      return { items: items.map((x) => ({ id: x.id, canon, changed: at })) };
    });
  }

  // The scan being traced over: { file, size, mtimeMs, type }.
  async function mapScan() {
    const { scan } = await readMap();
    if (!scan) throw new LibraryError(404, 'There’s no scan on the map.');
    const file = path.join(mapDir, scan.file);
    try {
      const st = await fsp.stat(file);
      return { file, size: st.size, mtimeMs: st.mtimeMs, type: PICTURE_TYPES[scan.file.split('.').pop()] };
    } catch (e) {
      if (e.code === 'ENOENT') throw new LibraryError(404, 'The scan’s file isn’t in the library’s map folder (it may have been moved).');
      throw e;
    }
  }

  // A scan to trace over, replacing any there was. size is its width and height in pixels
  // (the app measures it), which places it on the map.
  function setMapScan(buffer, size) {
    const ext = buffer && buffer.length ? sniffPicture(buffer) : null;
    check(ext, 'A scan can be a JPEG, PNG, WebP, GIF or AVIF picture.');
    const okSize = (n) => Number.isInteger(n) && n > 0 && n <= 100000;
    check(size && okSize(size.w) && okSize(size.h), 'The picture’s size wasn’t sent.');
    return changeMap(async (data) => {
      await fsp.mkdir(mapDir, { recursive: true });
      if (data.scan) await retireScan(data.scan);
      const file = 'scan.' + ext;
      await writeAtomic(path.join(mapDir, file), buffer);
      data.scan = { file, w: size.w, h: size.h, opacity: data.scan ? data.scan.opacity : 0.6, changed: now() };
      return { scan: data.scan };
    });
  }

  function updateMapScan(changes) {
    check(changes && typeof changes.opacity === 'number' && changes.opacity >= 0 && changes.opacity <= 1, 'How strongly the scan shows goes from 0 to 1.');
    return changeMap(async (data) => {
      if (!data.scan) throw new LibraryError(404, 'There’s no scan on the map.');
      data.scan.opacity = Math.round(changes.opacity * 100) / 100;
      return { scan: data.scan };
    });
  }

  function removeMapScan() {
    return changeMap(async (data) => {
      if (data.scan) await retireScan(data.scan);
      data.scan = null;
      return { scan: null };
    });
  }

  // Moves a scan into history/map (the newest 5 are kept there).
  async function retireScan(scan) {
    const from = path.join(mapDir, scan.file);
    if (!(await exists(from))) return;
    await fsp.mkdir(mapHistory, { recursive: true });
    const to = path.join(mapHistory, stamp() + ' ' + scan.file);
    if (!(await moveWithRetry(from, to))) throw new LibraryError(409, 'Windows would not move the old scan just now (it may be open). Close it and try again.');
    const names = (await fsp.readdir(mapHistory)).filter((n) => / scan\.[a-z]+$/.test(n)).sort();
    for (const n of names.slice(0, Math.max(0, names.length - KEEP_MAP_SCANS))) await fsp.rm(path.join(mapHistory, n), { force: true });
  }

  /* ---------- For the backups ---------- */

  // How much there is of everything. unread names what can't be read, and chapters whose file
  // isn't there.
  async function counts() {
    const { books, problems } = await scan(), wiki = await scanWiki();
    const unread = [...problems.map((p) => 'books/' + p.folder), ...wiki.problems.map((p) => 'wiki/' + p.file.replace(/\\/g, '/'))];
    for (const { dir, folder, book } of books) {
      const there = new Set(await fsp.readdir(path.join(dir, 'chapters')).catch(() => []));
      for (const ch of book.chapters) if (!there.has(ch.file)) unread.push('books/' + folder + '/chapters/' + ch.file);
    }
    const [map, plan] = await Promise.all([[readMap, 'map/map.json'], [readPlanning, 'planning.json']].map(([read, file]) => read().catch(() => { unread.push(file); return null; })));
    return {
      books: books.length, chapters: books.reduce((n, e) => n + e.book.chapters.length, 0), pages: wiki.pages.length,
      shapes: map ? map.shapes.length : 0, plans: plan ? plan.ideas.length + plan.scenes.length + plan.threads.length : 0, unread
    };
  }

  // Forgets what it has read, once the files are others.
  function forget() {
    for (const cache of [statsCache, pageCache, textCache]) cache.clear();
    namesCache = sound = null;
    looked = '';
    lastMapCopy = 0;
  }

  return {
    root, turn: serial, counts, forget, ensure, info, setSeries, listBooks, getBook, readChapter, importBooks, createBook, updateBook, updateChapter,
    cover, setCover, removeCover, trashBook, names,
    planning, addIdea, updateIdea, deleteIdea, addScene, updateScene, moveScene, deleteScene,
    addThread, updateThread, deleteThread, markThread,
    wiki, getPage, createPage, updatePage, trashPage, addPicture, picture, pageHistory, pageVersion, restorePage,
    mentions, unpagedNames, setNotNames, ideaToWiki, search, searchStart,
    map, addMapItem, updateMapItem, deleteMapItem, restoreMapItems, swapMapShapes, canonMapShapes, mapScan, setMapScan, updateMapScan, removeMapScan
  };
}

module.exports = { createLibrary, LibraryError, MAP_VERSION, STATUSES, KINDS, safeName, chapterFileName, bookFolderName, sniffPicture, writeAtomic };
