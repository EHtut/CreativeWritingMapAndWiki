// Tests for bringing a backup back (app/backup.js). Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { writeZip } = require('../zip.js');
const { createLibrary } = require('../library.js');
const { createBackups } = require('../backup.js');
const { place, png, PNG, all, library, backups, change, instead, says, failing } = require('./made-up.js');

test('bringing one back makes the library just as it was, and it can be undone the same way', async () => {
  const t = await backups(), was = all(t.root), first = await t.b.make();
  await change(t);
  const later = all(t.root), books = (await t.lib.listBooks()).books.map((b) => b.title);
  assert.deepEqual(books, ['the salt bells']);
  t.day(1);
  const r = await t.b.bringBack(first.file);
  assert.deepEqual(all(t.root), was);
  assert.deepEqual((await t.lib.listBooks()).books.map((b) => b.title), ['The Ember Road', 'The Salt Bells'], 'and the app knows');
  assert.match((await t.lib.getPage(t.page)).page.body, /runs the ferry/);
  assert.equal((await t.lib.map()).shapes.length, 1);
  assert.ok(!fs.existsSync(path.join(t.root, '.bringing-back')));
  assert.equal(r.back.file, first.file);
  const o = await t.b.overview();
  assert.deepEqual([o.backups[0].file, o.backups[0].why, o.backups[0].books], [r.was.file, 'before', 1]);
  assert.equal(o.changed, false, 'what there is now is in one of them');
  t.day(2);
  assert.equal(await t.b.daily(), null);

  await t.b.bringBack(r.was.file);
  assert.deepEqual(all(t.root), later);
  assert.deepEqual((await t.lib.listBooks()).books.map((b) => b.title), books);
});

test('a damaged one isn’t brought back, nor one that isn’t there or has odd names in it', async () => {
  const t = await backups(), b = await t.b.make(), file = path.join(t.folder, b.file), good = fs.readFileSync(file), was = all(t.root);
  const bent = Buffer.from(good);
  bent[bent.indexOf(PNG.subarray(700000, 700040))] ^= 1;
  fs.writeFileSync(file, bent);
  await assert.rejects(t.b.bringBack(b.file), says(/^That backup is damaged \(“library\/.*\.png” in it is damaged\), so nothing was changed/, 409));
  await assert.rejects(t.b.bringBack('Writing backup 2001-01-01 at 01.01.zip'), says(/isn’t in the folder any more/, 404));
  await assert.rejects(t.b.bringBack('../' + b.file), says(/isn’t in the folder any more/, 404));
  const said = JSON.stringify({ app: 'writing-planning-tool', at: new Date().toISOString() });
  for (const [name, re] of [['library/../../out.txt', /a name the app can’t use/], ['library/books//x.txt', /a name the app can’t use/], ['library/a\\..\\..\\out.txt', /a name the app can’t use/], ['notes.txt', /There’s no library in that backup/]]) {
    const fh = await fsp.open(path.join(t.folder, 'Odd.zip'), 'w'), z = writeZip(fh);
    await z.add(name, Buffer.from('x'), Date.now());
    await z.finish(said);
    await fh.close();
    await assert.rejects(t.b.bringBack('Odd.zip'), re);
  }
  assert.deepEqual(all(t.root), was);
  assert.ok(!t.there().some((n) => n !== b.file && n !== 'Odd.zip'));
});

test('when everything can’t be backed up first, nothing is replaced', async () => {
  const t = await backups(), b = await t.b.make();
  await change(t);
  const was = all(t.root);
  await instead('statfs', async () => ({ bavail: 0, bsize: 4096 }), () => assert.rejects(t.b.bringBack(b.file), says(/^Nothing was changed, as your library couldn’t be backed up first\. There isn’t enough room/, 507)));
  assert.deepEqual(all(t.root), was);
});

test('when a file can’t be replaced, all of them go back to how they were', async () => {
  const t = await backups('library', png(3000)), b = await t.b.make();
  await change(t);
  const was = all(t.root), moves = [];
  // How many moves it takes when nothing's wrong
  const copy = path.join(place('copy'), 'library');
  fs.cpSync(t.root, copy, { recursive: true });
  await instead('rename', (rename, from, to) => { if (/bringing-back.(new|old)/.test(from + to)) moves.push(to); return rename(from, to); }, () => createBackups(createLibrary(copy)).bringBack(b.file));
  assert.ok(moves.length > 15);
  for (const at of [1, 4, Math.round(moves.length / 2), moves.length]) {
    let n = 0;
    await instead('rename', (rename, from, to) => {
      if (/bringing-back.(new|old)/.test(from + to) && ++n === at) throw Object.assign(failing('EIO', 'i/o error'), { path: from, dest: to });
      return rename(from, to);
    }, () => assert.rejects(t.b.bringBack(b.file), says(/^Nothing was brought back, and your library is as it was\. “.+” couldn’t be replaced/, 409)));
    assert.deepEqual(all(t.root), was, 'stopped at move ' + at);
    assert.ok(!fs.existsSync(path.join(t.root, '.bringing-back')));
  }
  await t.b.calm(); // (nothing's left to be seen to)
});

test('when the computer stops halfway, the next start sees to the rest', async () => {
  const t = await backups('library', png(3000)), good = all(t.root), b = await t.b.make();
  await change(t);
  const was = all(t.root), doing = process[Symbol.for('writing-planning-tool backups')], tries = new Map();
  // Everything stops at one of the moves, and then another copy of the app is started. bad is a move
  // that fails before that, if there's one: then it stops while it's putting everything back. What
  // was decided is what's done: the first move is the plan for bringing it back, and the one after
  // one that fails is the plan for putting it back. Answers whether it got that far.
  async function stopAt(at, bad) {
    const root = path.join(place('stopped'), 'library');
    fs.cpSync(t.root, root, { recursive: true, preserveTimestamps: true });
    const first = createBackups(createLibrary(root));
    await first.calm();
    let n = 0, over, running;
    const stopped = await new Promise((ok) => {
      tries.set(root, () => {
        n++;
        if (n === at) { ok(true); return new Promise((_, no) => { over = no; }); }
        return n === bad ? Promise.reject(failing('EIO', 'i/o error')) : null;
      });
      running = first.bringBack(b.file).catch(() => {}).then(() => ok(false));
    });
    if (!stopped) return false;
    doing.delete(path.resolve(root));
    tries.delete(root);
    const lib = createLibrary(root), next = createBackups(lib);
    await lib.ensure();
    await next.calm();
    assert.ok(!fs.existsSync(path.join(root, '.bringing-back')));
    assert.deepEqual(all(root), at === 1 || at > bad + 1 ? was : good, 'stopped at move ' + at + (bad ? ', after ' + bad + ' failed' : ''));
    assert.deepEqual((await lib.counts()).unread, []);
    over(failing('EIO', 'over')); // (so that the one that stopped closes what it had open)
    await running;
    return true;
  }
  const log = console.log;
  console.log = () => {}; // (each says what it put right)
  try {
    await instead('rename', (rename, from, to) => (/bringing-back/.test(from + to) && tries.get([...tries.keys()].find((r) => from.startsWith(r + path.sep)))?.()) || rename(from, to), async () => {
      const on = await Promise.all(Array.from({ length: 60 }, (_, i) => stopAt(i + 1)));
      assert.ok(on.lastIndexOf(true) > 15 && !on.at(-1), 'every one of them was tried: ' + on.lastIndexOf(true));
      const back = await Promise.all(Array.from({ length: 30 }, (_, i) => stopAt(i + 13, 12)));
      assert.ok(back.lastIndexOf(true) > 5 && !back.at(-1), 'and every one of putting them back: ' + back.lastIndexOf(true));
    });
  } finally {
    console.log = log;
  }
});

test('nothing is asked of a library while its files change places, or are still out of place', async () => {
  const t = await backups(), b = await t.b.make();
  await change(t);
  let asked = null, n = 0;
  await instead('rename', async (rename, from, to) => {
    if (/bringing-back.(new|old)/.test(from + to) && ++n === 5) { let calm = false; const c = t.b.calm().then(() => { calm = true; }); await new Promise((ok) => setTimeout(ok, 60)); asked = calm; c.catch(() => {}); }
    return rename(from, to);
  }, () => t.b.bringBack(b.file));
  assert.equal(asked, false);

  // One that can't be put back either: nothing is done with the library until it can
  await change(t).catch(() => {});
  const was = all(t.root);
  let stuck = true, m = 0;
  await instead('rename', (rename, from, to) => {
    if (/bringing-back.(new|old)/.test(from + to) && ++m > 6 && stuck) throw Object.assign(failing('EIO', 'i/o error'), { path: from, dest: to });
    return rename(from, to);
  }, async () => {
    await assert.rejects(t.b.bringBack(b.file), says(/not every file is where it was yet/, 500));
    await assert.rejects(t.b.calm(), says(/not every file is in its place yet/, 503));
    stuck = false;
    await t.b.calm();
  });
  assert.deepEqual(all(t.root), was);
});

test('on another computer, the backups that are there can be brought back, and go on', async () => {
  const t = await backups(), was = all(t.root), b = await t.b.make(), root = path.join(place('new computer'), 'library'), lib = createLibrary(root), other = createBackups(lib);
  await lib.ensure();
  const o = await other.choose(t.folder);
  assert.deepEqual(o.backups.map((x) => [x.file, x.mine]), [[b.file, false]]);
  assert.equal(o.last, null);
  await other.bringBack(b.file);
  assert.deepEqual(all(root), was);
  assert.deepEqual((await other.overview()).backups.find((x) => x.file === b.file).mine, true);
});
