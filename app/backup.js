'use strict';
/*
  Writing Planning Tool: backups.

  A backup is one .zip with everything in the library folder as it was at one moment. It opens
  without the app. It goes in a folder chosen on the Backups page, and is named after when it was
  made:

    Writing backup 2026-12-23 at 21.45.zip
      About this backup.txt         what it is, and how to bring it back by hand
      library/…                     every file in the library, as it was

  What's in it, counted, is also in the .zip's own comment (its first line in words, then as
  JSON), so listing the backups takes no more than a look at the end of each.

  Making one (make): everything is copied into "Unfinished backup ….tmp" while the app goes on
  saving. Then changes wait a moment while whatever changed meanwhile is copied again, so that
  everything in it belongs together. It's read back from start to end, and only when every file
  is there and right does it get its real name. Last, the backups there's no more need for go
  (spare). One is made by itself on each day the app is used, if anything has changed since the
  last one (look).

  Bringing one back (bringBack): it's read through first, and the library as it is now is backed
  up. Then what's different in it is unpacked next to the library's files, in .bringing-back/new,
  and only when all of that is there do the files change places, the old ones going to
  .bringing-back/old. If one of them can't be moved, all go back to where they were. plan.json in
  there says what's to move, so if the computer stops halfway, the next start sees to the rest
  (recover).

  backups.json in the library says where its backups go and what's known of them:
    { id, folder, known, trouble }
  id tells this library's backups from another's in the same folder. known is what the backups'
  comments say, so that they needn't be looked at again (the folder can be on a slow drive, or
  kept in the cloud until it's asked for). trouble is what went wrong last, until one is made.
  That file is about this computer, not part of the writing: it isn't in the backups, and stays
  as it is when one is brought back.
*/
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { writeZip, openZip, commentOf } = require('./zip.js');
const { LibraryError, writeAtomic } = require('./library.js');

const APP = path.join(__dirname, '..');
const FOLDER = 'Writing Planning Tool backups';  // what a folder for them is called, unless you say
const SETTINGS = 'backups.json', BRINGING = '.bringing-back';
const INSIDE = 'library/', ABOUT = 'About this backup.txt';
const NAMED = /^Writing backup \d{4}-\d\d-\d\d at \d\d\.\d\d( \(\d+\))?\.zip$/;
const UNFINISHED = /^Unfinished backup [0-9a-f]+\.tmp$/;
const KEEP = { newest: 10, days: 14, months: 12 };
const LOOK = 10 * 60 * 1000;   // how often it looks whether it's time for one, while the app is used
const WAIT = 3000;             // and how long after a page was asked for, so as not to be in its way
const MB = 1024 * 1024, ROOM = 100 * MB; // what's to be left free on a drive
const WINDOWS = process.platform === 'win32';

// What's being done to each library's backups: { what, done, of, promise }, by its folder. It's
// kept here and not with this code, which can be loaded again in the middle of it (fresh.js).
const DOING = process[Symbol.for('writing-planning-tool backups')] ||= new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isDir = async (p) => { try { return (await fsp.stat(p)).isDirectory(); } catch { return false; } };
const isThere = (p) => fsp.stat(p).then(() => true, (e) => { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return false; throw e; });
const say = (n) => (n >= 1024 * MB ? (n / 1024 / MB).toFixed(1) + ' GB' : Math.max(1, Math.round(n / MB)) + ' MB');
const two = (n) => String(n).padStart(2, '0');
const dayOf = (at) => { const d = new Date(at); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); };
const driveOf = (folder) => (/^[a-z]:/i.test(folder) ? 'drive ' + folder[0].toUpperCase() + ':' : folder.startsWith('\\\\') ? 'that network folder' : 'that drive');
const within = (p, dir) => { const r = path.relative(dir, p); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); };
const plural = (n, one) => n.toLocaleString() + ' ' + one + (n === 1 ? '' : 's');

/* ---------- What's in the library ---------- */

// Every file in the library, by its path with / between folders: { size, ms }, and how much it is
// altogether. A folder with nothing in it is there too, its path ending in /. What's being saved
// at this moment isn't, nor what's only for the backups.
async function everything(root) {
  const found = [];
  const unreadable = (what) => (e) => { // (one that has gone since is no trouble)
    if (e.code === 'ENOENT' && what) return null;
    throw new LibraryError(503, (what ? '“' + what + '” in the library' : 'The library') + ' couldn’t be read. (' + e.message + ')');
  };
  async function look(dir, rel) {
    const names = await fsp.readdir(dir).catch(unreadable(rel));
    if (!names) return;
    let n = 0;
    await Promise.all(names.map(async (name) => {
      if ((!rel && (name === SETTINGS || name === BRINGING)) || /\.tmp-[0-9a-f]{8}$/.test(name)) return;
      const st = await fsp.stat(path.join(dir, name)).catch(unreadable(rel + name));
      if (!st) return;
      n++;
      if (st.isDirectory()) await look(path.join(dir, name), rel + name + '/');
      else if (st.isFile()) found.push([rel + name, { size: st.size, ms: st.mtimeMs }]);
    }));
    if (!n && rel) found.push([rel, { size: 0, ms: 0 }]);
  }
  await look(root, '');
  const all = new Map(found.sort(([a], [b]) => (a < b ? -1 : 1)));
  return { all, bytes: found.reduce((sum, [, f]) => sum + f.size, 0) };
}

// All of that in one word, which is another one as soon as anything in the library changes.
function printOf(all) {
  const sum = crypto.createHash('sha1');
  for (const [p, f] of all) sum.update(p + '|' + f.size + '|' + Math.round(f.ms / 1000) + '\n');
  return sum.digest('hex');
}

/* ---------- Which backups to keep ---------- */

// The ones there's no more need for, of one library's backups. Kept are the newest 10, the last of
// each of the last 14 days that have any, and the first of each of the last 12 months; and always
// the newest in which everything could be read, and the one with the most chapters and wiki pages,
// so that if much of the library is lost without anyone noticing, a whole one is still there.
function spare(backups) {
  const list = backups.slice().sort((a, b) => (a.at < b.at ? 1 : -1)), keep = new Set(list.slice(0, KEEP.newest));
  const days = new Map(), months = new Map();
  for (const b of list) {
    const day = dayOf(b.at);
    if (!days.has(day)) days.set(day, b);
    months.set(day.slice(0, 7), b);
  }
  for (const [by, n] of [[days, KEEP.days], [months, KEEP.months]]) for (const b of [...by.values()].slice(0, n)) keep.add(b);
  keep.add(list.find((b) => !(b.unread || []).length));
  const much = (b) => (b.chapters || 0) + (b.pages || 0);
  keep.add(list.reduce((most, b) => (much(b) > much(most) ? b : most), list[0]));
  return list.filter((b) => !keep.has(b));
}

/* ---------- Words ---------- */

// What a backup's text file says.
function aboutText(b) {
  const at = new Date(b.at), when = at.toLocaleDateString(undefined, { dateStyle: 'long' }) + ' at ' + at.toLocaleTimeString(undefined, { timeStyle: 'short' });
  return [
    'This is a backup of everything in your Writing Planning Tool, made on ' + when + '.',
    '',
    'In it: ' + [plural(b.books, 'book') + ' (' + plural(b.chapters, 'chapter') + ')', plural(b.pages, 'wiki page'), plural(b.shapes, 'shape') + ' on the map'].join(', ') + ', and your Planning.',
    '',
    'It’s all in the folder called “library”, as plain files you can open yourself. Your chapters are text files, in the “books” folder inside it.',
    '',
    'To bring it back in the app: open the app, click the line about backups at the bottom of the page, find this date in the list, and press “Bring back”.',
    '',
    'To bring it back by hand: close the app. In the app’s folder, give the “library” folder another name, so that you still have it. Then copy the “library” folder from this .zip file to where that one was, and start the app.',
    ''
  ].join(WINDOWS ? '\r\n' : '\n');
}

// What went wrong with a file, in plain words. folder is where the backups go.
function plain(e, folder) {
  if (e instanceof LibraryError) return e;
  if (e.code === 'ENOSPC' || e.code === 'EDQUOT') return new LibraryError(507, 'There isn’t enough room left on ' + driveOf(folder) + ' for a backup.');
  if (['EACCES', 'EPERM', 'EROFS'].includes(e.code)) return new LibraryError(503, 'The app isn’t allowed to save in the backup folder (' + folder + ').');
  if (['ENOENT', 'ENOTDIR', 'ENODEV', 'ENXIO', 'EIO', 'UNKNOWN'].includes(e.code)) return new LibraryError(503, 'The backup folder can’t be reached just now (' + folder + ').');
  return new LibraryError(500, 'The backup couldn’t be made: ' + e.message);
}

// Moves a file, to where there may be another. Windows can hold one for a moment (for a virus
// scanner, say, or OneDrive), so it's tried for a few seconds.
async function move(from, to) {
  for (let i = 1; ; i++) {
    try {
      return await fsp.rename(from, to);
    } catch (e) {
      if (i > 12 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      await sleep(40 * i);
    }
  }
}

// Writes a file, and waits until it's on the disk itself.
async function writeSure(file, data) {
  const fh = await fsp.open(file + '.tmp', 'w');
  try {
    await fh.writeFile(data);
    await fh.sync();
  } finally {
    await fh.close();
  }
  await move(file + '.tmp', file);
}

const run = (file, args) => new Promise((ok) => execFile(file, args, { windowsHide: true, timeout: 15000 }, (e, out) => ok(e ? '' : String(out))));

/* ---------- One library's backups ---------- */

// clock says what time it is (the tests have days go by with it).
function createBackups(lib, { clock = () => new Date() } = {}) {
  const root = lib.root, file = path.join(root, SETTINGS);
  let saving = Promise.resolve(), trouble = null, next = 0;
  let moving = null, settled = false, settling = null; // (see "Bringing one back")
  let clouded = { folder: null, at: 0, is: null };      // what Windows last said of OneDrive (cloud)

  // What backups.json says. When it can't be read just now, that's an error only if it's to be
  // saved again (strict): what it says would be lost.
  async function settings(strict) {
    let s = {};
    try {
      s = JSON.parse(await fsp.readFile(file, 'utf8')) || {};
    } catch (e) {
      if (strict && e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e;
    }
    return {
      id: typeof s.id === 'string' ? s.id : null, folder: typeof s.folder === 'string' ? s.folder : null,
      known: Array.isArray(s.known) ? s.known.filter((b) => b && typeof b.file === 'string') : [],
      trouble: s.trouble && typeof s.trouble.message === 'string' ? s.trouble : null
    };
  }
  // Changes it, one change at a time.
  function save(change) {
    const done = saving.then(async () => {
      const s = await settings(true);
      change(s);
      await writeAtomic(file, JSON.stringify(s, null, 2) + '\n');
      return s;
    });
    saving = done.catch(() => {});
    return done;
  }
  const byTime = (a, b) => (a.at < b.at ? 1 : -1);
  const ours = (s) => s.known.filter((b) => b.at && b.library === s.id).sort(byTime);

  // Remembers what went wrong, for the app to say, and answers with it in plain words.
  async function wrong(e, folder) {
    const said = plain(e, folder);
    trouble = { at: clock().toISOString(), message: said.message };
    await save((s) => { s.trouble = trouble; }).catch(() => {});
    return said;
  }
  const right = () => { trouble = null; return save((s) => { s.trouble = null; }); };

  // Does one thing with the backups at a time. Someone who asks for a backup while one is being
  // made gets that one.
  async function alone(what, fn) {
    for (let j; (j = DOING.get(root));) {
      if (what === 'backup' && j.what === what) return j.promise;
      await j.promise.catch(() => {});
    }
    const job = { what, done: 0, of: 0 };
    job.promise = fn(job).finally(() => DOING.delete(root));
    DOING.set(root, job);
    return job.promise;
  }

  /* Making one */

  // The folder has to be there. When it isn't, it's not made again: it may be on another USB stick
  // than the one that's plugged in.
  async function reach(folder) {
    if (await isDir(folder)) return;
    const drive = driveOf(folder);
    throw new LibraryError(503, (await isDir(path.parse(folder).root)) ? 'The backup folder isn’t there any more (' + folder + ').'
      : drive[0].toUpperCase() + drive.slice(1) + ' isn’t there. If it’s one you unplug, plug it in.');
  }
  async function room(folder, need, what) {
    const s = await fsp.statfs(folder).catch(() => null), free = s ? s.bavail * s.bsize : Infinity;
    if (free < need + ROOM) throw new LibraryError(507, 'There isn’t enough room on ' + driveOf(folder) + ' for ' + what + ': it needs about ' + say(need + ROOM) + ', and ' + say(free) + ' is free.');
  }

  // Reads a backup from start to end: every file in it has to be right, and if all is given, it has
  // to have just those.
  async function proof(at, all, job) {
    const zip = await openZip(at);
    try {
      const got = [...zip.files.values()].filter((f) => f.name.startsWith(INSIDE));
      if (all && (got.length !== all.size || got.some((f) => (all.get(f.name.slice(INSIDE.length)) || {}).size !== f.size))) throw new Error('not everything is in it');
      for (const f of zip.files.values()) await zip.read(f, (b) => { job.done += b.length; });
    } finally {
      await zip.close();
    }
  }

  // Makes a backup, and answers with what's known of it. why is daily, asked, or before (one's
  // brought back). held: changes are waiting already.
  async function make(why, job, held) {
    const s = await settings();
    if (!s.folder) throw new LibraryError(409, 'Choose where the backups go first.');
    const folder = s.folder, tmp = path.join(folder, 'Unfinished backup ' + crypto.randomBytes(4).toString('hex') + '.tmp');
    let fh = null;
    try {
      await reach(folder);
      const first = await everything(root);
      await room(folder, first.bytes, 'a backup');
      // (what's left of one that was cut short)
      for (const n of await fsp.readdir(folder)) {
        const old = path.join(folder, n);
        if (UNFINISHED.test(n) && Date.now() - (await fsp.stat(old).catch(() => ({ mtimeMs: Infinity }))).mtimeMs > 3600000) await fsp.rm(old, { force: true }).catch(() => {});
      }
      job.of += first.bytes * 2;
      fh = await fsp.open(tmp, 'wx');
      const zip = writeZip(fh, { onBytes: (n) => { job.done += n; } }), had = new Map();
      const copy = async (p, f) => {
        had.delete(p);
        try {
          const z = await zip.add(INSIDE + p, p.endsWith('/') ? Buffer.alloc(0) : path.join(root, ...p.split('/')), f.ms || Date.now());
          if (z.size === f.size) had.set(p, f);
        } catch (e) {
          if (e.code === 'ENOENT') return; // (it's gone since: the next look sees that)
          if (e.syscall === 'write' || e.code === 'ENOSPC') throw e;
          throw new LibraryError(503, '“' + p + '” in the library couldn’t be read. It may be open in another program. (' + e.message + ')');
        }
      };
      for (const [p, f] of first.all) await copy(p, f);
      const { all, counts } = await (held ? (fn) => fn() : lib.turn)(async () => {
        for (let i = 0; i < 6; i++) {
          const { all } = await everything(root);
          let same = true;
          for (const p of [...zip.files.keys()]) if (!all.has(p.slice(INSIDE.length))) { zip.drop(p); had.delete(p.slice(INSIDE.length)); }
          for (const [p, f] of all) {
            const h = had.get(p);
            if (h && h.size === f.size && h.ms === f.ms) continue;
            same = false;
            await copy(p, f);
          }
          if (same) return { all, counts: await lib.counts() };
        }
        throw new LibraryError(503, 'The files in the library kept changing while they were being copied.');
      });
      const at = clock(), about = {
        app: 'writing-planning-tool', backup: 1, library: s.id, at: at.toISOString(), why, print: printOf(all),
        files: [...all.keys()].filter((p) => !p.endsWith('/')).length, bytes: [...all.values()].reduce((sum, f) => sum + f.size, 0), ...counts, unread: counts.unread.slice(0, 20)
      };
      await zip.add(ABOUT, Buffer.from('\ufeff' + aboutText(about), 'utf8'), at.getTime());
      await zip.finish('A backup of a Writing Planning Tool library, made on ' + dayOf(at) + '.\n' + JSON.stringify(about));
      await fh.sync();
      const { size } = await fh.stat();
      await fh.close();
      fh = null;
      await proof(tmp, all, job).catch((e) => {
        throw new LibraryError(500, 'The backup was read back and wasn’t right (' + e.message + '), so it wasn’t kept. If this goes on, ' + driveOf(folder) + ' may be failing.');
      });
      const name = 'Writing backup ' + dayOf(at) + ' at ' + two(at.getHours()) + '.' + two(at.getMinutes()), taken = new Set((await fsp.readdir(folder)).map((n) => n.toLowerCase()));
      let real = name + '.zip';
      for (let n = 2; taken.has(real.toLowerCase()); n++) real = name + ' (' + n + ').zip';
      await move(tmp, path.join(folder, real));
      const made = { file: real, size, ...about };
      trouble = null;
      await save((x) => { x.known = [made, ...x.known.filter((b) => b.file !== real)]; x.trouble = null; });
      if (why !== 'before') await thin().catch((e) => console.error('  Old backups couldn’t be cleared away:', e.message));
      return { ...made, zipped: zip.files };
    } catch (e) {
      if (fh) await fh.close().catch(() => {});
      await fsp.rm(tmp, { force: true }).catch(() => {});
      throw await wrong(e, folder);
    }
  }

  // Takes away the backups there's no more need for: only this library's, and only those that still
  // have the names they were given.
  async function thin() {
    const s = await settings(), gone = new Set();
    for (const b of spare((await list()).filter((x) => x.at && x.library === s.id && NAMED.test(x.file)))) {
      await fsp.rm(path.join(s.folder, b.file)).then(() => gone.add(b.file), () => {}); // (one that's in use: next time)
    }
    if (gone.size) await save((x) => { x.known = x.known.filter((b) => !gone.has(b.file)); });
  }

  /* What there is */

  // The backups in the folder, the newest first: what's known of each, { file, size, broken } for
  // one that can't be read. Other .zip files are left out.
  async function list() {
    const s = await settings(), known = new Map(s.known.map((b) => [b.file, b])), out = [];
    for (const name of await fsp.readdir(s.folder)) {
      if (!/\.zip$/i.test(name)) continue;
      const at = path.join(s.folder, name), st = await fsp.stat(at).catch(() => null);
      if (!st || !st.isFile()) continue;
      const k = known.get(name);
      if (k && k.size === st.size && !k.broken) { out.push(k); continue; }
      let b = { file: name, size: st.size, other: true };
      try {
        const said = JSON.parse(/\{[^]*\}/.exec(await commentOf(at)) || 'null');
        if (said && said.app === 'writing-planning-tool' && !Number.isNaN(Date.parse(said.at))) b = { ...said, file: name, size: st.size };
      } catch {
        if (NAMED.test(name)) b = { file: name, size: st.size, broken: true };
      }
      out.push(b);
    }
    if (JSON.stringify(out) !== JSON.stringify(s.known)) await save((x) => { if (x.folder === s.folder) x.known = out; }).catch(() => {});
    return out.filter((b) => !b.other).sort((a, b) => (!a.at - !b.at) || byTime(a, b));
  }

  // In a few words, for the line at the bottom of every page. It doesn't look in the folder.
  async function status() {
    const s = await settings(), last = ours(s)[0], j = DOING.get(root);
    if (clouded.folder !== s.folder || Date.now() - clouded.at > LOOK) clouded = { folder: s.folder, at: Date.now(), is: s.folder ? await cloud(s.folder) : null };
    return {
      folder: s.folder, last: last ? { at: last.at, why: last.why } : null, trouble: trouble || s.trouble, cloud: clouded.is,
      going: j ? { what: j.what, part: j.of ? Math.min(1, j.done / j.of) : 0 } : null
    };
  }

  // Everything the Backups page shows.
  async function overview() {
    const s = await settings(), there = !!s.folder && (await isDir(s.folder)), backups = there ? await list() : ours(s);
    const print = printOf((await everything(root)).all);
    clouded.at = 0; // (it's asked again)
    return {
      ...(await status()), there, changed: !backups.some((b) => b.print === print),
      backups: backups.map(({ print, app, backup, library, ...b }) => ({ ...b, mine: library === s.id })),
      now: await lib.counts(), same: !!s.folder && path.parse(s.folder).root.toLowerCase() === path.parse(root).root.toLowerCase()
    };
  }

  // Whether a folder is in OneDrive: null when it isn't, 'off' when it is but Windows has no OneDrive
  // to keep in step with the cloud (it isn't signed in), and 'on' otherwise.
  async function cloud(folder) {
    const one = [process.env.OneDrive, process.env.OneDriveConsumer, process.env.OneDriveCommercial].filter(Boolean);
    if (!WINDOWS || !one.some((d) => within(folder, d))) return null;
    const synced = await run('reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\SyncRootManager']);
    return /\\OneDrive!/i.test(synced) ? 'on' : 'off';
  }

  // Places the backups could go: { folder, name, free, away (not on the library's drive), cloud,
  // found (how many backups are there already) }, the best first.
  async function places() {
    const home = os.homedir(), here = path.parse(root).root.toLowerCase(), out = [];
    const elsewhere = (dir) => path.parse(dir).root.toLowerCase() !== here;
    const add = async (dir, name, away = elsewhere(dir), free) => {
      const folder = path.join(dir, FOLDER), st = free == null ? await fsp.statfs(dir).catch(() => null) : null;
      const names = await fsp.readdir(folder).catch(() => []);
      out.push({ folder, name, away, free: free == null ? (st ? st.bavail * st.bsize : null) : free, cloud: await cloud(folder), found: names.filter((n) => NAMED.test(n)).length });
    };
    if (WINDOWS) {
      // (asked of Windows, as a network drive that's away can take half a minute to say so)
      const said = await run('powershell.exe', ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8;$p=@{};Get-CimInstance Win32_LogicalDiskToPartition|%{$p[$_.Dependent.DeviceID]=$_.Antecedent.DeviceID -replace \',.*\'};' +
        'ConvertTo-Json -Compress @(Get-CimInstance Win32_LogicalDisk -Filter \'DriveType=2 or DriveType=3\'|?{$_.Size}|%{@{at=$_.DeviceID;usb=$_.DriveType -eq 2;free=$_.FreeSpace;name=$_.VolumeName;disk=$p[$_.DeviceID]}})']);
      let drives = [];
      try { drives = JSON.parse(said); } catch { /* Windows didn't say: then there's just the home folder */ }
      const own = drives.find((d) => d.at.toLowerCase() + '\\' === here);
      for (const d of drives) if (d !== own) await add(d.at + '\\', (d.name ? d.name + ' (' + d.at + ')' : 'Drive ' + d.at) + (d.usb ? ', a USB drive' : ''), !own || d.disk !== own.disk, d.free);
    } else {
      for (const dir of ['/Volumes', '/media/' + os.userInfo().username, '/run/media/' + os.userInfo().username]) {
        for (const n of await fsp.readdir(dir).catch(() => [])) if (path.resolve(await fsp.realpath(path.join(dir, n)).catch(() => '/')) !== '/') await add(path.join(dir, n), n, true);
      }
    }
    if (process.env.OneDrive && WINDOWS) await add(process.env.OneDrive, 'OneDrive');
    await add(home, 'Your own folder on this computer');
    const safe = (p) => p.away || p.cloud === 'on', much = (p) => Math.round((p.free || 0) / 1024 / MB);
    return { places: out.sort((a, b) => (b.found - a.found) || (safe(b) - safe(a)) || (much(b) - much(a))) };
  }

  // Sets where they go. The folder is made if need be, and has to let the app save in it.
  async function choose(folder) {
    if (typeof folder !== 'string' || folder.length > 400) throw new LibraryError(400, 'Send the folder as text.');
    const said = folder.trim().replace(/^"(.*)"$/, '$1'); // (as Windows copies one)
    if (!path.isAbsolute(said) || (WINDOWS && !/^([a-z]:[\\/]|\\\\)/i.test(said))) throw new LibraryError(400, 'Give the whole path of the folder, such as ' + (WINDOWS ? 'D:\\' : '/Volumes/My drive/') + FOLDER + '.');
    let f = path.resolve(said);
    if (f === path.parse(f).root) f = path.join(f, FOLDER);
    if (within(f, root) || within(f, APP)) throw new LibraryError(400, 'Choose a folder outside the app’s own: if something happened to that one, the backups in it would be lost too.');
    return alone('choosing', async () => {
      try {
        await fsp.mkdir(f, { recursive: true });
        const t = path.join(f, 'Unfinished backup ' + crypto.randomBytes(4).toString('hex') + '.tmp');
        await fsp.writeFile(t, '');
        await fsp.rm(t);
      } catch (e) {
        throw await reach(path.parse(f).root).then(() => plain(e, f), (away) => away);
      }
      trouble = null;
      await save((s) => {
        s.id = s.id || crypto.randomBytes(5).toString('hex');
        if (s.folder !== f) Object.assign(s, { folder: f, known: [] });
        s.trouble = null;
      });
      next = 0;
      return overview();
    });
  }

  // Opens the folder in Explorer (or Finder).
  async function open() {
    const { folder } = await settings();
    if (!folder) throw new LibraryError(409, 'Choose where the backups go first.');
    await reach(folder);
    spawn(WINDOWS ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open', [folder], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
    return {};
  }

  /* One a day, by itself */

  // Makes today's, if there's something new to back up. null when there's no need.
  async function daily() {
    const s = await settings(), failing = trouble || s.trouble;
    if (!s.folder || DOING.has(root)) return null;
    try {
      const there = await isDir(s.folder), mine = (there ? await list() : ours(s)).filter((b) => b.at && b.library === s.id);
      if (!failing && mine.some((b) => dayOf(b.at) === dayOf(clock()))) return null;
      const print = printOf((await everything(root)).all);
      if (mine.some((b) => b.print === print)) { // (an older one, if that was brought back)
        if (failing && there) await right();
        return null;
      }
      const c = await lib.counts();
      if (!c.books && !c.pages && !c.shapes && !c.plans && !c.unread.length) return null; // (an empty library is no work to keep)
    } catch (e) {
      throw await wrong(e, s.folder);
    }
    return alone('backup', (job) => make('daily', job));
  }
  // Called whenever the app is used: every so often it sees whether it's time for one.
  function look() {
    if (Date.now() < next || DOING.has(root)) return;
    next = Date.now() + LOOK;
    setTimeout(() => daily().catch((e) => console.error('  Today’s backup couldn’t be made: ' + e.message)), WAIT).unref();
  }

  /* Bringing one back */

  const hold = path.join(root, BRINGING), planFile = path.join(hold, 'plan.json');
  const at = (dir, p) => path.join(dir, ...p.split('/'));
  const fresh = (p) => at(path.join(hold, 'new'), p), old = (p) => at(path.join(hold, 'old'), p), home = (p) => at(root, p);
  const shift = async (from, to) => { await fsp.mkdir(path.dirname(to), { recursive: true }); await move(from, to); };
  // Takes away the folders those files were in, as far as there's nothing left in them.
  async function tidy(paths) {
    const dirs = new Set();
    for (const p of paths) for (let d = path.posix.dirname(p); d !== '.'; d = path.posix.dirname(d)) dirs.add(d);
    for (const d of [...dirs].sort((a, b) => b.length - a.length)) await fsp.rmdir(home(d)).catch(() => {});
  }

  // plan: put are the files that come from new, take the ones that go to old (one that's replaced is
  // in both), dirs and undirs the empty folders to make and to take away. Both of these can stop
  // anywhere and be done again from the start: as long as plan.json is there, nothing is deleted
  // that isn't somewhere else too.
  async function onward({ put, take, dirs, undirs }) {
    for (const p of take) if (!(await isThere(old(p))) && (await isThere(home(p)))) await shift(home(p), old(p));
    await tidy(take);
    for (const d of undirs) await fsp.rmdir(home(d)).catch(() => {});
    for (const p of put) if (await isThere(fresh(p))) await shift(fresh(p), home(p));
    for (const d of dirs) await fsp.mkdir(home(d), { recursive: true });
  }
  async function backward({ put, take, dirs, undirs }) {
    const key = (p) => (process.platform === 'linux' ? p : p.toLowerCase()), taken = new Set(take.map(key));
    // (what came from new goes, unless the old one has taken its place again already)
    for (const p of put) if (!(await isThere(fresh(p))) && (!taken.has(key(p)) || (await isThere(old(p))))) await fsp.rm(home(p), { force: true });
    await tidy(put);
    for (const d of dirs) await fsp.rmdir(home(d)).catch(() => {});
    for (const p of take) if (await isThere(old(p))) await shift(old(p), home(p));
    for (const d of undirs) await fsp.mkdir(home(d), { recursive: true });
  }
  // (plan.json goes first: from then on it's done, whatever's left of the rest)
  async function clear() {
    await fsp.rm(planFile, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    await fsp.rm(hold, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  }

  // Which of the library's files an error is about, if it's about one.
  const placeOf = (e) => [e.path, e.dest].map((p) => p && path.relative(root, p)).find((p) => p && !p.startsWith(BRINGING) && !p.startsWith('..'));

  // Has the library's files change places as plan says, or none of them. was is the backup made just before.
  async function carryOut(plan, was) {
    try {
      await onward(plan);
    } catch (e) {
      try {
        await writeSure(planFile, JSON.stringify({ way: 'back', ...plan }));
        await backward(plan);
        await clear();
      } catch (e2) {
        settled = false; // (calm sees to it)
        const p = placeOf(e2);
        throw new LibraryError(500, 'It couldn’t be brought back, and not every file is where it was yet' + (p ? ': “' + p + '” may be open in another program. Close it' : ' (' + e2.message + '). Close other programs that use the library folder') + ', then open the app’s page again, which puts them right. Everything as it was is also in the backup “' + was + '”.');
      }
      const p = placeOf(e);
      throw new LibraryError(409, 'Nothing was brought back, and your library is as it was. ' + (p ? '“' + p + '” couldn’t be replaced: it may be open in another program. Close it, then try again.' : 'Something went wrong (' + e.message + '). Try again in a moment.'));
    }
    await clear().catch(() => { settled = false; }); // (likewise)
  }

  // What was being brought back when the computer or the app stopped is seen to at the next start.
  async function recover() {
    const j = DOING.get(root);
    if (j && j.what === 'bringing') await j.promise.catch(() => {});
    if (await isThere(hold)) {
      const plan = await fsp.readFile(planFile, 'utf8').then(JSON.parse, (e) => { if (e.code !== 'ENOENT') throw e; });
      if (plan) await lib.turn(() => (plan.way === 'back' ? backward(plan) : onward(plan)));
      await clear();
      lib.forget();
      if (plan) console.log('  A backup was being brought back when the app stopped. ' + (plan.way === 'back' ? 'The library is as it was before.' : 'It’s all there now.'));
    }
    settled = true;
  }
  // For everything the app is asked: waits until no files are changing places. When some are still
  // out of place, nothing else is done with the library until they aren't.
  async function calm() {
    if (moving) await moving.catch(() => {});
    if (settled) return;
    settling ||= recover().finally(() => { settling = null; });
    await settling.catch((e) => {
      const p = placeOf(e);
      throw new LibraryError(503, 'A backup was being brought back, and not every file is in its place yet. ' +
        (p ? '“' + p + '” may be open in another program: close it, then try again.' : 'Try again in a moment. (' + e.message + ')'));
    });
  }
  calm().catch((e) => console.error('  ' + e.message));

  // Brings the library back to how it was in a backup, and answers with that one and with the one made
  // of the library as it was just before.
  function bringBack(name) {
    return alone('bringing', async (job) => {
      const s = await settings();
      if (!s.folder) throw new LibraryError(409, 'Choose where the backups go first.');
      await reach(s.folder);
      const b = (await list()).find((x) => x.file === name && !x.broken);
      if (!b) throw new LibraryError(404, 'That backup isn’t in the folder any more, or it can’t be read.');
      const file = path.join(s.folder, b.file);
      job.of = (b.bytes || 0) * 2;
      await proof(file, null, job).catch((e) => { throw new LibraryError(409, 'That backup is damaged (' + e.message + '), so nothing was changed. Bring back another one.'); });
      const zip = await openZip(file);
      try {
        const want = new Map([...zip.files.values()].filter((f) => f.name.startsWith(INSIDE) && f.name !== INSIDE).map((f) => [f.name.slice(INSIDE.length), f]));
        for (const p of want.keys()) {
          const parts = p.replace(/\/$/, '').split('/');
          if (parts.some((x) => !x || x === '.' || x === '..' || /[\\\u0000]/.test(x) || (WINDOWS && x.includes(':')))) throw new LibraryError(409, 'That backup has a file with a name the app can’t use (' + p + '), so nothing was changed.');
        }
        if (!want.has('library.json')) throw new LibraryError(409, 'There’s no library in that backup, so nothing was changed.');
        return await lib.turn(async () => {
          const was = await make('before', job, true).catch((e) => { throw new LibraryError(e.status, 'Nothing was changed, as your library couldn’t be backed up first. ' + e.message); });
          const now = new Map([...was.zipped.values()].filter((f) => f.name.startsWith(INSIDE)).map((f) => [f.name.slice(INSIDE.length), f]));
          const isFile = (p) => !p.endsWith('/'), same = (p) => { const a = now.get(p), z = want.get(p); return !!a && !!z && a.size === z.size && a.crc === z.crc; };
          const plan = {
            put: [...want.keys()].filter((p) => isFile(p) && !same(p)), take: [...now.keys()].filter((p) => isFile(p) && !same(p)),
            dirs: [...want.keys()].filter((p) => !isFile(p) && !now.has(p)), undirs: [...now.keys()].filter((p) => !isFile(p) && !want.has(p))
          };
          await clear();
          try {
            await room(root, plan.put.reduce((sum, p) => sum + want.get(p).size, 0), 'the files that are coming back');
            for (const p of plan.put) {
              const f = want.get(p), to = fresh(p);
              await fsp.mkdir(path.dirname(to), { recursive: true });
              const fh = await fsp.open(to, 'w');
              try {
                await zip.read(f, async (d) => { await fh.writeFile(d); job.done += d.length; });
                await fh.sync();
              } finally {
                await fh.close();
              }
              await fsp.utimes(to, f.ms / 1000, f.ms / 1000);
            }
            await fsp.mkdir(hold, { recursive: true });
            await writeSure(planFile, JSON.stringify({ way: 'on', ...plan }));
          } catch (e) {
            await clear();
            throw e instanceof LibraryError ? e : new LibraryError(500, 'It couldn’t be brought back (' + e.message + '). Your library is as it was.');
          }
          // (pages asked for meanwhile wait, so as not to show some of each)
          moving = carryOut(plan, was.file).finally(() => { moving = null; lib.forget(); });
          await moving;
          await lib.ensure();
          await save((x) => { if (b.library) x.id = b.library; }).catch(() => {});
          return { back: { file: b.file, at: b.at }, was: { file: was.file, at: was.at }, changed: plan.put.length + plan.take.filter((p) => !want.has(p)).length };
        });
      } finally {
        await zip.close();
      }
    });
  }

  return {
    status, overview, places, choose, open, look, daily, bringBack,
    make: () => alone('backup', (job) => make('asked', job)).then(({ zipped, ...b }) => b),
    calm
  };
}

module.exports = { createBackups, spare, everything, FOLDER };
