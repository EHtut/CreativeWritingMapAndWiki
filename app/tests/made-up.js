// Made-up libraries with something of everything in them, and their backups, for the tests of those
// (backup.test.js and bring-back.test.js). They're in a throwaway folder, which goes at the end.
const { before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createLibrary } = require('../library.js');
const { createBackups } = require('../backup.js');

let top;
before(() => { top = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-backup-')); });
after(() => fs.rmSync(top, { recursive: true, force: true, maxRetries: 5 }));

let made = 0;
const place = (name) => { const d = path.join(top, ++made + ' ' + name); fs.mkdirSync(d); return d; };
const png = (size) => Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), crypto.randomBytes(size)]), PNG = png(1500000); // (more than it reads at a time)
const ring = (x, y, r) => Array.from({ length: 12 }, (_, i) => [x + r * Math.cos(i * Math.PI / 6), y + r * Math.sin(i * Math.PI / 6)]);

// Every file in a library and every empty folder, with what's in it.
function all(dir, rel = '', out = {}) {
  const names = fs.readdirSync(path.join(dir, rel)).filter((n) => rel || n !== 'backups.json');
  if (!names.length && rel) out[rel + '/'] = '';
  for (const n of names) {
    const r = rel ? rel + '/' + n : n, file = path.join(dir, r);
    if (fs.statSync(file).isDirectory()) all(dir, r, out);
    else out[r] = crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
  }
  return out;
}

// A library with some of everything in it.
async function library(name, picture = PNG) {
  const root = path.join(place(name || 'library'), 'library'), lib = createLibrary(root);
  await lib.ensure();
  await lib.setSeries('The Reaches');
  await lib.importBooks({ books: [1, 2].map((number) => ({
    title: ['The Ember Road', 'The Salt Bells'][number - 1], number,
    chapters: [{ kind: 'prologue', number: null, title: '', text: 'Smoke over Thornwick.', part: null }, { kind: 'chapter', number: 1, title: 'Salt and Ash', text: 'Mira ran.\n\n* * *\n\nOren followed her.', part: null }],
    sources: [{ path: 'Book ' + number + '.txt', text: 'Smoke over Thornwick.' }]
  })) });
  const page = await lib.createPage({ title: 'Mira', category: 'people' }), id = (page.page || page).id;
  await lib.createPage({ title: 'Écluse d’hiver', category: 'places' });
  await lib.addPicture(id, picture, { as: 'portrait', name: 'Mira at the docks.png' });
  await lib.updatePage(id, { body: 'She runs the ferry at Fairholt.' });
  await lib.addIdea({ text: 'The bells ring by themselves' });
  await lib.addMapItem('shapes', { level: 'world', kind: 'land', name: 'Fairholt', pts: ring(300, 300, 90) });
  fs.mkdirSync(path.join(root, 'wiki', 'Empty'));
  return { root, lib, page: id };
}

// And its backups, with a clock that can be moved on.
async function backups(name, picture) {
  const l = await library(name, picture), time = { now: new Date(2026, 4, 3, 10, 15) }, folder = path.join(path.dirname(l.root), 'Backups');
  const b = createBackups(l.lib, { clock: () => time.now });
  await b.choose(folder);
  return { ...l, b, time, folder, day: (n) => { time.now = new Date(2026, 4, 3 + n, 9, 0); }, there: () => fs.readdirSync(folder).sort() };
}

// Changes a bit of everything.
async function change({ lib, root, page }) {
  const { books } = await lib.listBooks();
  await lib.trashBook(books[0].id);
  await lib.updateBook(books[1].id, { title: 'the salt bells', number: 1 });
  await lib.updatePage(page, { title: 'Mira of the ferry', body: 'She sold the ferry.' });
  await lib.createPage({ title: 'Oren', category: 'people' });
  await lib.addMapItem('shapes', { level: 'world', kind: 'land', name: 'Halden', pts: ring(700, 300, 80) });
  await lib.addIdea({ text: 'Nobody rings them' });
  fs.rmdirSync(path.join(root, 'wiki', 'Empty'));
  fs.mkdirSync(path.join(root, 'wiki', 'Empty too'));
  // (a file and a folder that are called the same but for their capitals)
  const kept = path.join(root, 'originals', fs.readdirSync(path.join(root, 'originals'))[0]);
  fs.renameSync(path.join(kept, 'Book 1.txt'), path.join(kept, 'book 1.txt'));
  fs.renameSync(path.join(root, 'wiki', 'Places'), path.join(root, 'wiki', 'places'));
}

// Has one of the file system's functions do something else for a while.
async function instead(name, fn, run) {
  const was = fsp[name];
  fsp[name] = (...a) => fn(was.bind(fsp), ...a);
  try { return await run(); } finally { fsp[name] = was; }
}
const says = (re, status) => (e) => { assert.match(e.message, re); if (status) assert.equal(e.status, status); return true; };
const failing = (code, message) => Object.assign(new Error(code + ': ' + message), { code });

module.exports = { place, png, PNG, all, library, backups, change, instead, says, failing };
