'use strict';
/*
  Writing Planning Tool: .zip files, for the backups (backup.js).

  Writes and reads the ordinary .zip that Windows, macOS and Linux open by themselves, with
  nothing beyond Node.js. The list of what's in a .zip comes at its end, so one that was cut
  short has no list and can't be taken for a whole one. Anything too big for the first kind of
  .zip (4 GB, or 65,535 files) is written the newer way (Zip64), which they all open too.
*/
const fsp = require('node:fs/promises');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const deflate = promisify(zlib.deflateRaw), inflate = promisify(zlib.inflateRaw);

const PIECE = 1024 * 1024;    // how much of a file is read at a time
const SQUEEZE = 64 * PIECE;   // files up to this big are made smaller, each in one go
const SMALL = /\.(png|jpe?g|webp|gif|avif|zip)$/i; // (and these are as small as they get)
const MAX32 = 0xffffffff, MAX16 = 0xffff;
const SIGNS = { file: 0x04034b50, listed: 0x02014b50, end: 0x06054b50, end64: 0x06064b50, find64: 0x07064b50 };
const FILETIME = 116444736000000000n; // 1970, counted as Windows does: in ten-millionths of a second since 1601

// A time as every .zip has it: by the clock on the wall, to two seconds.
function clock(ms) {
  const d = new Date(ms), year = Math.min(Math.max(d.getFullYear(), 1980), 2107);
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}
// An extra part of what's said of a file: its number, then what it holds.
function extra(id, numbers, before = 0) {
  const b = Buffer.alloc(4 + before + numbers.length * 8);
  b.writeUInt16LE(id, 0);
  b.writeUInt16LE(b.length - 4, 2);
  numbers.forEach((n, i) => b.writeBigUInt64LE(BigInt(n), 4 + before + i * 8));
  return b;
}
// The time in full, as Windows keeps it: changed, opened and made.
function fullTime(ms) {
  const t = BigInt(Math.round(ms * 10000)) + FILETIME, b = extra(0x000a, [t, t, t], 8);
  b.writeUInt16LE(1, 8);
  b.writeUInt16LE(24, 10);
  return b;
}

// Makes a .zip in a file that's open for writing (fh).
//   add(name, from, ms)  puts a file in it: from is a path or a Buffer, name has / between its
//                        folders (an empty folder ends with one), and ms is when it was changed.
//                        One with that name already is replaced.
//   drop(name)           leaves one out again
//   finish(comment)      writes the list of what's in it, which makes it a .zip
// files says what's in it so far, by name. onBytes hears of what's been read. (limit and many are
// where the newer way begins: the tests bring them down.)
function writeZip(fh, { onBytes = () => {}, limit = MAX32, many = MAX16 } = {}) {
  const files = new Map();
  let end = 0;

  async function put(b) {
    for (let n = 0; n < b.length;) n += (await fh.write(b, n, b.length - n, end + n)).bytesWritten;
    end += b.length;
  }

  function fileHead(f) {
    const more = f.big ? extra(1, [f.size, f.packed]) : Buffer.alloc(0), b = Buffer.alloc(30);
    const { time, date } = clock(f.ms);
    b.writeUInt32LE(SIGNS.file, 0);
    b.writeUInt16LE(f.big ? 45 : 20, 4);
    b.writeUInt16LE(0x0800, 6); // (its name is in UTF-8)
    b.writeUInt16LE(f.method, 8);
    b.writeUInt16LE(time, 10);
    b.writeUInt16LE(date, 12);
    b.writeUInt32LE(f.crc, 14);
    b.writeUInt32LE(f.big ? MAX32 : f.packed, 18);
    b.writeUInt32LE(f.big ? MAX32 : f.size, 22);
    b.writeUInt16LE(f.raw.length, 26);
    b.writeUInt16LE(more.length, 28);
    return Buffer.concat([b, f.raw, more]);
  }

  function listed(f) {
    const nums = [f.size, f.packed, f.at], far = nums.filter((n) => n >= limit), short = nums.map((n) => (n >= limit ? MAX32 : n));
    const more = Buffer.concat([far.length ? extra(1, far) : Buffer.alloc(0), fullTime(f.ms)]), b = Buffer.alloc(46);
    const { time, date } = clock(f.ms);
    b.writeUInt32LE(SIGNS.listed, 0);
    b.writeUInt16LE(far.length ? 45 : 20, 4);
    b.writeUInt16LE(far.length ? 45 : 20, 6);
    b.writeUInt16LE(0x0800, 8);
    b.writeUInt16LE(f.method, 10);
    b.writeUInt16LE(time, 12);
    b.writeUInt16LE(date, 14);
    b.writeUInt32LE(f.crc, 16);
    b.writeUInt32LE(short[1], 20);
    b.writeUInt32LE(short[0], 24);
    b.writeUInt16LE(f.raw.length, 28);
    b.writeUInt16LE(more.length, 30);
    b.writeUInt32LE(f.name.endsWith('/') ? 0x10 : 0, 38);
    b.writeUInt32LE(short[2], 42);
    return Buffer.concat([b, f.raw, more]);
  }

  async function add(name, from, ms) {
    const f = { name, raw: Buffer.from(name, 'utf8'), ms, method: 0, crc: 0, size: 0, packed: 0, at: end, big: false };
    const src = typeof from === 'string' ? await fsp.open(from) : null;
    try {
      const size = src ? (await src.stat()).size : from.length;
      if (!src || (size <= SQUEEZE && !SMALL.test(name))) {
        const all = src ? await src.readFile() : from, less = await deflate(all), data = less.length < all.length ? less : all;
        Object.assign(f, { method: data === less ? 8 : 0, crc: zlib.crc32(all), size: all.length, packed: data.length });
        f.big = f.size >= limit || f.packed >= limit;
        await put(Buffer.concat([fileHead(f), data]));
        onBytes(all.length);
      } else {
        // A piece at a time, however big it is. What's said of it is written first, and again
        // once that's known.
        f.big = size >= limit;
        await put(fileHead(f));
        const piece = Buffer.allocUnsafe(PIECE);
        for (;;) {
          const { bytesRead } = await src.read(piece, 0, PIECE, null);
          if (!bytesRead) break;
          const b = piece.subarray(0, bytesRead);
          f.crc = zlib.crc32(b, f.crc);
          f.size += bytesRead;
          await put(b);
          onBytes(bytesRead);
        }
        f.packed = f.size;
        if (f.size >= limit !== f.big) throw new Error(name + ' changed while it was being read');
        const head = fileHead(f);
        await fh.write(head, 0, head.length, f.at);
      }
    } catch (e) {
      end = f.at; // (the next one is written over what there is of it)
      throw e;
    } finally {
      if (src) await src.close();
    }
    files.set(name, f);
    return f;
  }

  async function finish(comment) {
    const from = end, list = Buffer.concat([...files.values()].map(listed)), n = files.size;
    await put(list);
    if (n >= many || from >= limit || list.length >= limit) {
      const b = Buffer.alloc(76), at = end;
      b.writeUInt32LE(SIGNS.end64, 0);
      b.writeBigUInt64LE(44n, 4);
      b.writeUInt16LE(45, 12);
      b.writeUInt16LE(45, 14);
      [n, n, list.length, from].forEach((v, i) => b.writeBigUInt64LE(BigInt(v), 24 + i * 8));
      b.writeUInt32LE(SIGNS.find64, 56);
      b.writeBigUInt64LE(BigInt(at), 64);
      b.writeUInt32LE(1, 72);
      await put(b);
    }
    const words = Buffer.from(comment || '', 'utf8'), b = Buffer.alloc(22);
    b.writeUInt32LE(SIGNS.end, 0);
    b.writeUInt16LE(n >= many ? MAX16 : n, 8);
    b.writeUInt16LE(n >= many ? MAX16 : n, 10);
    b.writeUInt32LE(list.length >= limit ? MAX32 : list.length, 12);
    b.writeUInt32LE(from >= limit ? MAX32 : from, 16);
    b.writeUInt16LE(words.length, 20);
    await put(Buffer.concat([b, words]));
    await fh.truncate(end); // (in case there was more written of one that failed)
  }

  return { files, add, drop: (name) => files.delete(name), finish };
}

/* ---------- Reading ---------- */

const NOT_ONE = 'it isn’t a whole .zip file';

// Reads n bytes from a place in a file, all of them.
async function bytes(fh, at, n) {
  const b = Buffer.allocUnsafe(n);
  for (let got = 0; got < n;) {
    const { bytesRead } = await fh.read(b, got, n - got, at + got);
    if (!bytesRead) throw new Error(NOT_ONE);
    got += bytesRead;
  }
  return b;
}

// What the end of a .zip says: its comment, and where its list is.
async function endOf(fh) {
  const { size } = await fh.stat(), n = Math.min(size, 22 + MAX16), tail = await bytes(fh, size - n, n);
  let i = n - 22;
  while (i >= 0 && !(tail.readUInt32LE(i) === SIGNS.end && i + 22 + tail.readUInt16LE(i + 20) === n)) i--;
  if (i < 0) throw new Error(NOT_ONE);
  const said = { comment: tail.toString('utf8', i + 22), count: tail.readUInt16LE(i + 10), length: tail.readUInt32LE(i + 12), from: tail.readUInt32LE(i + 16) };
  if (said.count === MAX16 || said.length === MAX32 || said.from === MAX32) {
    const where = size - n + i - 20, find = where >= 0 ? await bytes(fh, where, 20) : null;
    if (find && find.readUInt32LE(0) === SIGNS.find64) {
      const b = await bytes(fh, Number(find.readBigUInt64LE(8)), 56);
      if (b.readUInt32LE(0) !== SIGNS.end64) throw new Error(NOT_ONE);
      Object.assign(said, { count: Number(b.readBigUInt64LE(32)), length: Number(b.readBigUInt64LE(40)), from: Number(b.readBigUInt64LE(48)) });
    }
  }
  if (said.from + said.length > size) throw new Error(NOT_ONE);
  return said;
}

// A .zip's comment, without reading the rest of it.
async function commentOf(file) {
  const fh = await fsp.open(file);
  try {
    return (await endOf(fh)).comment;
  } finally {
    await fh.close();
  }
}

// Opens a .zip: { comment, files, read, close }. files are what's in it, by name: { name, size, crc,
// ms, … }. read(f, take) reads one and checks that it's just what was put in, giving take a
// piece of it at a time (the same Buffer may be used again for the next).
async function openZip(file) {
  const fh = await fsp.open(file);
  try {
    const end = await endOf(fh), list = await bytes(fh, end.from, end.length), files = new Map();
    let i = 0;
    for (let k = 0; k < end.count; k++) {
      if (i + 46 > list.length || list.readUInt32LE(i) !== SIGNS.listed) throw new Error(NOT_ONE);
      const [name, more, comment] = [28, 30, 32].map((o) => list.readUInt16LE(i + o));
      const f = {
        name: list.toString('utf8', i + 46, i + 46 + name), method: list.readUInt16LE(i + 10), crc: list.readUInt32LE(i + 16),
        packed: list.readUInt32LE(i + 20), size: list.readUInt32LE(i + 24), at: list.readUInt32LE(i + 42), ms: null
      };
      const time = list.readUInt16LE(i + 12), date = list.readUInt16LE(i + 14);
      f.ms = new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2).getTime();
      for (let j = i + 46 + name, stop = j + more; j + 4 <= stop;) {
        const id = list.readUInt16LE(j), n = list.readUInt16LE(j + 2), at = j + 4;
        if (id === 1) {
          let o = at;
          for (const k2 of ['size', 'packed', 'at']) if (f[k2] === MAX32 && o + 8 <= at + n) { f[k2] = Number(list.readBigUInt64LE(o)); o += 8; }
        } else if (id === 0x000a && n >= 32) f.ms = Number(list.readBigUInt64LE(at + 8) - FILETIME) / 10000;
        j = at + n;
      }
      files.set(f.name, f);
      i += 46 + name + more + comment;
    }

    async function read(f, take) {
      const head = await bytes(fh, f.at, 30), wrong = () => new Error('“' + f.name + '” in it is damaged');
      if (head.readUInt32LE(0) !== SIGNS.file) throw wrong();
      let at = f.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), crc = 0, size = 0;
      const got = async (b) => {
        crc = zlib.crc32(b, crc);
        size += b.length;
        if (take) await take(b);
      };
      if (f.method === 8) {
        const all = await inflate(await bytes(fh, at, f.packed), { maxOutputLength: Math.max(f.size, 1) }).catch(() => { throw wrong(); });
        await got(all);
      } else if (f.method === 0) {
        for (let left = f.packed; left > 0;) {
          const b = await bytes(fh, at, Math.min(left, PIECE));
          await got(b);
          at += b.length;
          left -= b.length;
        }
      } else throw new Error('“' + f.name + '” in it is packed in a way the app doesn’t know');
      if (crc !== f.crc || size !== f.size) throw wrong();
    }

    return { comment: end.comment, files, read, close: () => fh.close() };
  } catch (e) {
    await fh.close();
    throw e;
  }
}

module.exports = { writeZip, openZip, commentOf };
