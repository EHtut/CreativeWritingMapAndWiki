// Tests for making backups (app/backup.js) and the .zip files they are (app/zip.js).
// Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { writeZip, openZip, commentOf } = require('../zip.js');
const { createLibrary } = require('../library.js');
const { createBackups, spare } = require('../backup.js');
const { place, PNG, all, library, backups, change, instead, says, failing } = require('./made-up.js');

/* ---------- .zip files ---------- */

test('a .zip reads back as what went in, and other programs open it', async () => {
  const dir = place('zip'), what = { 'library/a.txt': Buffer.from('Salt and ash. '.repeat(500)), 'library/Écluse d’hiver/ü.png': PNG, 'library/nothing.txt': Buffer.alloc(0), 'library/an empty folder/': Buffer.alloc(0) };
  const src = path.join(dir, 'src.png');
  fs.writeFileSync(src, PNG);
  for (const [name, opts] of [['ordinary', {}], ['the newer kind', { limit: 4096, many: 2 }]]) {
    const file = path.join(dir, name + '.zip'), fh = await fsp.open(file, 'w'), z = writeZip(fh, opts), ms = new Date(2026, 1, 3, 4, 5, 6, 789).getTime();
    await z.add('library/a.txt', Buffer.from('an older one'), ms);
    await z.add('library/left out.txt', Buffer.from('not this'), ms);
    for (const [n, b] of Object.entries(what)) await z.add(n, n.endsWith('.png') ? src : b, ms);
    z.drop('library/left out.txt');
    await z.finish('Said of it: ü');
    await fh.close();
    assert.equal(await commentOf(file), 'Said of it: ü');
    const zip = await openZip(file), got = {};
    for (const f of zip.files.values()) {
      const parts = [];
      await zip.read(f, (b) => parts.push(Buffer.from(b)));
      got[f.name] = Buffer.concat(parts);
      assert.equal(f.ms, ms, 'when it was changed, to the millisecond');
    }
    await zip.close();
    assert.deepEqual(Object.keys(got).sort(), Object.keys(what).sort());
    for (const n in what) assert.ok(got[n].equals(what[n]), n);

    const out = path.join(dir, name), windows = process.platform === 'win32';
    fs.mkdirSync(out);
    try {
      execFileSync(windows ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'unzip', windows ? ['-xf', file, '-C', out] : ['-q', file, '-d', out], { stdio: 'ignore' });
    } catch (e) {
      if (e.code === 'ENOENT') continue; // (there's no such program here)
      throw e;
    }
    assert.ok(fs.readFileSync(path.join(out, 'library', 'Écluse d’hiver', 'ü.png')).equals(PNG));
    assert.ok(fs.readFileSync(path.join(out, 'library', 'a.txt')).equals(what['library/a.txt']));
    assert.deepEqual(fs.readdirSync(path.join(out, 'library')).sort(), ['a.txt', 'an empty folder', 'nothing.txt', 'Écluse d’hiver'].sort());
  }
});

test('a .zip that was cut short or damaged is found out', async () => {
  const dir = place('bad zip'), file = path.join(dir, 'a.zip'), fh = await fsp.open(file, 'w'), z = writeZip(fh);
  await z.add('one.png', PNG, Date.now());
  await z.finish('');
  await fh.close();
  const whole = fs.readFileSync(file);
  fs.writeFileSync(file, whole.subarray(0, whole.length - 30));
  await assert.rejects(openZip(file), /isn’t a whole .zip file/);
  const bent = Buffer.from(whole);
  bent[700000] ^= 1;
  fs.writeFileSync(file, bent);
  const zip = await openZip(file);
  await assert.rejects(zip.read(zip.files.get('one.png')), /“one.png” in it is damaged/);
  await zip.close();
});

/* ---------- Making one ---------- */

test('a backup is everything in the library, in one dated .zip', async () => {
  const t = await backups(), was = all(t.root), b = await t.b.make();
  assert.equal(b.file, 'Writing backup 2026-05-03 at 10.15.zip');
  assert.deepEqual(t.there(), [b.file], 'and nothing else is left there');
  assert.deepEqual([b.books, b.chapters, b.pages, b.shapes, b.unread], [2, 4, 2, 1, []]);
  assert.deepEqual(all(t.root), was, 'the library is as it was');

  const zip = await openZip(path.join(t.folder, b.file)), got = {};
  let about = '';
  for (const f of zip.files.values()) {
    const sum = crypto.createHash('sha1');
    await zip.read(f, (d) => { sum.update(d); if (!f.name.startsWith('library/')) about += d; });
    if (f.name.startsWith('library/')) got[f.name.slice(8)] = f.name.endsWith('/') ? '' : sum.digest('hex');
  }
  await zip.close();
  assert.deepEqual(got, was);
  assert.match(about, /2 books \(4 chapters\), 2 wiki pages, 1 shape on the map/);
  assert.match(about, /To bring it back by hand/);
  assert.match(zip.comment, /^A backup of a Writing Planning Tool library, made on 2026-05-03\.\n\{/);

  const again = await t.b.make();
  assert.equal(again.file, 'Writing backup 2026-05-03 at 10.15 (2).zip', 'one made in the same minute doesn’t replace it');
  const o = await t.b.overview();
  assert.deepEqual(o.backups.map((x) => [x.file, x.mine]).sort(), [[again.file, true], [b.file, true]].sort());
  assert.equal(o.changed, false);
  await t.lib.addIdea({ text: 'New since' });
  assert.equal((await t.b.overview()).changed, true);
});

test('what’s changed while a backup is being made is in it, all of it', async () => {
  const l = await library(), folder = path.join(path.dirname(l.root), 'Backups');
  // (the changes come after everything was copied, and before the last look at what changed since)
  const lib = { ...l.lib, turn: async (fn) => { await change(l); return l.lib.turn(fn); } }, b = createBackups(l.lib);
  await b.choose(folder);
  const made = await createBackups(lib).make(), now = all(l.root), zip = await openZip(path.join(folder, made.file)), got = {};
  for (const f of zip.files.values()) {
    const sum = crypto.createHash('sha1');
    await zip.read(f, (d) => sum.update(d));
    if (f.name.startsWith('library/')) got[f.name.slice(8)] = f.name.endsWith('/') ? '' : sum.digest('hex');
  }
  await zip.close();
  assert.deepEqual(got, now);
  assert.deepEqual([made.books, made.pages, made.shapes, made.unread], [1, 3, 2, []]);
});

test('one asked for while another’s being made is that one', async () => {
  const t = await backups(), [a, b] = await Promise.all([t.b.make(), t.b.make()]);
  assert.equal(a.file, b.file);
  assert.equal(t.there().length, 1);
});

test('what can’t be read is said, and chapters whose file is gone', async () => {
  const t = await backups(), dir = path.join(t.root, 'books', '01 The Ember Road', 'chapters'), [first] = fs.readdirSync(dir);
  fs.rmSync(path.join(dir, first));
  fs.writeFileSync(path.join(t.root, 'map', 'map.json'), '{ half a ma');
  const b = await t.b.make();
  assert.deepEqual(b.unread, ['books/01 The Ember Road/chapters/' + first, 'map/map.json']);
});

/* ---------- When it can't be made ---------- */

test('when a backup can’t be made, it says why, leaves nothing behind, and tries again', async () => {
  const t = await backups(), good = await t.b.make(), wrong = async (re) => {
    await assert.rejects(t.b.make(), says(re));
    const s = await t.b.status();
    assert.match(s.trouble.message, re);
    assert.equal(s.last.at, good.at, 'the last good one is still known');
    assert.match((await createBackups(t.lib).status()).trouble.message, re, 'and it’s still said when the app is started again');
  };
  const slow = (write) => (open, file, ...a) => open(file, ...a).then((fh) => {
    if (/Unfinished backup/.test(file) && a[0] === 'wx') { const w = fh.write.bind(fh); fh.write = (...b) => write(w, ...b); }
    return fh;
  });

  fs.renameSync(t.folder, t.folder + ' away');
  await wrong(/^The backup folder isn’t there any more/);
  assert.ok(!fs.existsSync(t.folder), 'it isn’t made again: the drive may be another one');
  fs.renameSync(t.folder + ' away', t.folder);

  await instead('statfs', async () => ({ bavail: 10, bsize: 4096 }), () => wrong(/^There isn’t enough room on .* for a backup: it needs about \d+ MB, and 1 MB is free\.$/));
  await instead('open', slow(async () => { throw Object.assign(failing('ENOSPC', 'no space left on device, write'), { syscall: 'write' }); }), () => wrong(/^There isn’t enough room left on /));
  await instead('open', async (open, file, ...a) => { if (a[0] === 'wx') throw failing('EPERM', 'operation not permitted'); return open(file, ...a); }, () => wrong(/^The app isn’t allowed to save in the backup folder/));
  await instead('open', async (open, file, ...a) => { if (/001 Prologue\.txt$/.test(file)) throw failing('EBUSY', 'resource busy or locked'); return open(file, ...a); },
    () => wrong(/^“books\/01 The Ember Road\/chapters\/001 Prologue\.txt” in the library couldn’t be read\./));
  let n = 0; // (a drive that doesn't keep what it's given)
  await instead('open', slow((write, b, ...a) => { if (b.length > 500000 && !n++) { b = Buffer.from(b); b[499999] ^= 4; } return write(b, ...a); }),
    () => wrong(/^The backup was read back and wasn’t right \(“library\/.*\.png” in it is damaged\), so it wasn’t kept/));
  assert.deepEqual(t.there(), [good.file]);

  // It's made as soon as it can be, even though there's one from today
  await t.lib.addIdea({ text: 'Something new' });
  assert.ok(await t.b.daily());
  assert.equal((await t.b.status()).trouble, null);
  assert.equal(t.there().length, 2);
});

test('what’s left of one that was cut short goes, once it’s an hour old', async () => {
  const t = await backups(), old = path.join(t.folder, 'Unfinished backup 0011aabb.tmp'), young = path.join(t.folder, 'Unfinished backup 0011aabc.tmp'), theirs = path.join(t.folder, 'Mine.tmp');
  for (const f of [old, young, theirs]) fs.writeFileSync(f, 'half');
  for (const f of [old, theirs]) fs.utimesSync(f, new Date(Date.now() - 2 * 3600000), new Date(Date.now() - 2 * 3600000));
  await t.b.make();
  assert.deepEqual([old, young, theirs].map((f) => fs.existsSync(f)), [false, true, true]);
});

/* ---------- One a day, and which are kept ---------- */

test('one is made by itself each day something has changed', async () => {
  const t = await backups();
  assert.equal((await t.b.daily()).why, 'daily');
  await t.lib.addIdea({ text: 'More, the same day' });
  assert.equal(await t.b.daily(), null, 'one a day');
  t.day(1);
  assert.ok(await t.b.daily(), 'what was done later that day is in the next one');
  t.day(2);
  assert.equal(await t.b.daily(), null, 'nothing has changed');
  await t.lib.addIdea({ text: 'And more' });
  assert.equal((await t.b.daily()).file, 'Writing backup 2026-05-05 at 09.00.zip');
  t.day(3);
  fs.rmSync(path.join(t.folder, 'Writing backup 2026-05-05 at 09.00.zip'));
  assert.ok(await t.b.daily(), 'the last one was deleted, so what’s in it isn’t backed up');

  const root = path.join(place('blank'), 'library'), lib = createLibrary(root), b = createBackups(lib);
  await lib.ensure();
  assert.equal(await b.daily(), null, 'nowhere to put it');
  await b.choose(path.join(path.dirname(root), 'Backups'));
  assert.equal(await b.daily(), null, 'nothing to back up');
});

test('the ones that are kept: the newest, one a day, one a month, and a whole one', () => {
  const at = (...d) => new Date(...d).toISOString(), one = (when, more) => ({ file: when, at: when, chapters: 60, pages: 40, unread: [], ...more });
  // Two a day, for 400 days
  const list = Array.from({ length: 400 }, (_, i) => [9, 20].map((h) => one(at(2026, 4, 3 - i, h)))).flat(), gone = new Set(spare(list).map((b) => b.at)), newestFirst = (l) => l.map((b) => b.at).sort().reverse(), kept = newestFirst(list.filter((b) => !gone.has(b.at)));
  assert.deepEqual(kept.slice(0, 10), newestFirst(list).slice(0, 10), 'the newest 10');
  for (let i = 0; i < 14; i++) assert.ok(kept.includes(at(2026, 4, 3 - i, 20)), 'the last of day ' + i);
  for (let m = 0; m < 12; m++) assert.ok(kept.includes(at(2026, 4 - m, 1, 9)), 'the first of month ' + m);
  assert.equal(kept.length, 5 + 14 + 12 - 1); // (the newest 10 are of 5 days, 5 of them the last of their day; and May began in the last 14)

  assert.deepEqual(spare([]), []);
  assert.deepEqual(spare(list.slice(0, 10)), []);
  // Much was lost, and nobody saw it: what there was before is kept however old it gets
  const lost = list.map((b, i) => (i < 790 ? { ...b, chapters: 3 } : b));
  assert.ok(!spare(lost).some((b) => b.at === newestFirst(lost.filter((x) => x.chapters === 60))[0]));
  // ...and so is the last one that could all be read
  const torn = list.map((b, i) => (i < 780 ? { ...b, chapters: 61, unread: ['map/map.json'] } : b)), whole = newestFirst(torn.filter((b) => !b.unread.length))[0];
  assert.ok(!spare(torn).some((b) => b.at === whole));
});

test('old ones are cleared away, but nothing that isn’t this library’s, or was renamed', async () => {
  const t = await backups(), other = await backups('another');
  await t.b.make();
  await other.b.make();
  fs.copyFileSync(path.join(other.folder, other.there()[0]), path.join(t.folder, 'Writing backup 2020-01-01 at 01.01.zip'));
  fs.renameSync(path.join(t.folder, 'Writing backup 2026-05-03 at 10.15.zip'), path.join(t.folder, 'Before the big change.zip'));
  fs.writeFileSync(path.join(t.folder, 'Holiday.zip'), 'something else');
  fs.writeFileSync(path.join(t.folder, 'Writing backup 2019-01-01 at 01.01.zip'), 'one that can’t be read');
  for (let i = 1; i < 30; i++) {
    t.day(i);
    await t.lib.addIdea({ text: 'Day ' + i });
    await t.b.daily();
  }
  const there = t.there();
  for (const n of ['Before the big change.zip', 'Holiday.zip', 'Writing backup 2019-01-01 at 01.01.zip', 'Writing backup 2020-01-01 at 01.01.zip']) assert.ok(there.includes(n), n);
  // 14 days, and May's first (the renamed one doesn't count) and June's
  assert.deepEqual(there.filter((n) => /2026/.test(n)).map((n) => n.slice(15, 25)), ['2026-05-04', ...Array.from({ length: 14 }, (_, i) => new Date(Date.UTC(2026, 4, 19 + i)).toISOString().slice(0, 10))]);
  const o = await t.b.overview();
  assert.ok(o.backups.some((b) => b.file === 'Before the big change.zip' && b.mine));
  assert.ok(o.backups.some((b) => b.file === 'Writing backup 2020-01-01 at 01.01.zip' && !b.mine));
  assert.ok(!o.backups.some((b) => b.file === 'Holiday.zip'));
  assert.deepEqual(o.backups.at(-1), { file: 'Writing backup 2019-01-01 at 01.01.zip', size: 24, broken: true, mine: false });
});
