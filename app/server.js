#!/usr/bin/env node
'use strict';
/*
  Writing Planning Tool: the local server.

  Serves the app from app/public and reads and writes the library (see library.js). It listens
  on 127.0.0.1 only, so nothing outside this computer can reach it, and it needs nothing beyond
  Node.js itself.

  Start it with "Start Writing Planning Tool.cmd", or:  node app/server.js --open
  Options:  --port 4747   --library <folder>   --open (opens the browser once it's running)

  When the app's own files change while it runs, it loads them again by itself (freshen, below,
  and fresh.js), so it never needs starting again. A copy too old to do that is stopped by the next
  one started, which takes its place.
*/
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { exec, execFile } = require('node:child_process');
const { createLibrary, LibraryError, MAP_VERSION } = require('./library.js');
const { createBackups } = require('./backup.js');
const { watch } = require('./fresh.js');

const APP_ID = 'writing-planning-tool';
const PUBLIC = path.join(__dirname, 'public');
const DEFAULT_PORT = 4747;
const MB = 1024 * 1024;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};
const COVER_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };

const files = watch();  // the app's files, as this copy of them was loaded
const PATIENCE = 10000; // how long new files wait for what's being done to finish (ms)

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' blob: data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ');

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(body);
}

function sendJson(res, status, data) {
  send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new LibraryError(413, 'That is too much to send at once (the limit is ' + Math.round(limit / MB) + ' MB).'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req, limit) {
  const buf = await readBody(req, limit);
  try {
    return JSON.parse(buf.toString('utf8') || '{}');
  } catch {
    throw new LibraryError(400, 'The app sent something that is not valid JSON.');
  }
}

async function serveStatic(res, urlPath) {
  const name = urlPath === '/' ? 'index.html' : urlPath.slice(1);
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name)) return send(res, 404, 'Not found');
  const file = path.join(PUBLIC, name);
  let data;
  try {
    data = await fsp.readFile(file);
  } catch {
    return send(res, 404, 'Not found');
  }
  const type = TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache' };
  if (type.startsWith('text/html')) {
    headers['Content-Security-Policy'] = CSP;
    headers['Referrer-Policy'] = 'no-referrer';
  }
  send(res, 200, data, headers);
}

// Answers what's asked of the app. changes are the map's latest changes, oldest first: { n (how
// many there have been), list: [{ n, tab, by, note }] }. tab is the window that made it (X-WPT-Tab),
// by is claude for a change Claude made through the connector (X-WPT-By) and app otherwise, and
// note says what Claude did, in a few words (X-WPT-Note). The map page asks for those since it last
// looked, to show what changed elsewhere as it happens. state() says how the app's files are:
// { fresh (whether what's running is what's in them), trouble (why it isn't, if they can't be run) }.
function createApp(lib, getPort, changes, state) {
  const backups = createBackups(lib);

  function noteChange(req) {
    const by = req.headers['x-wpt-by'] === 'claude' ? 'claude' : 'app';
    let note = '';
    if (by === 'claude') {
      try { note = decodeURIComponent(String(req.headers['x-wpt-note'] || '')).slice(0, 300); } catch { /* an unreadable note: none */ }
    }
    changes.n++;
    changes.list.push({ n: changes.n, tab: String(req.headers['x-wpt-tab'] || '').slice(0, 40), by, note });
    if (changes.list.length > 50) changes.list.shift();
  }

  const routes = [
    ['GET', /^\/api\/ping$/, async () => ({ app: APP_ID, library: lib.root, ...state() })],
    ['GET', /^\/api\/library$/, async () => lib.listBooks()],
    ['PATCH', /^\/api\/library$/, async (req) => lib.setSeries((await readJsonBody(req, MB)).series)],
    ['POST', /^\/api\/import$/, async (req) => lib.importBooks(await readJsonBody(req, 400 * MB))],
    ['POST', /^\/api\/books$/, async (req) => lib.createBook(await readJsonBody(req, MB))],
    ['GET', /^\/api\/books\/([a-z0-9]+)$/, async (req, m) => lib.getBook(m[1])],
    ['PATCH', /^\/api\/books\/([a-z0-9]+)$/, async (req, m) => lib.updateBook(m[1], await readJsonBody(req, MB))],
    ['POST', /^\/api\/books\/([a-z0-9]+)\/trash$/, async (req, m) => lib.trashBook(m[1])],
    ['GET', /^\/api\/books\/([a-z0-9]+)\/names$/, async (req, m) => ({ names: await lib.names(m[1]) })],
    ['GET', /^\/api\/books\/([a-z0-9]+)\/cover$/, async (req, m) => {
      const c = await lib.cover(m[1]);
      return { raw: await fsp.readFile(c.file), type: COVER_TYPES[path.extname(c.name).toLowerCase()] || 'application/octet-stream' };
    }],
    ['PUT', /^\/api\/books\/([a-z0-9]+)\/cover$/, async (req, m) => lib.setCover(m[1], await readBody(req, 40 * MB), req.headers['content-type'])],
    ['DELETE', /^\/api\/books\/([a-z0-9]+)\/cover$/, async (req, m) => lib.removeCover(m[1])],
    ['GET', /^\/api\/books\/([a-z0-9]+)\/chapters\/([a-z0-9]+)$/, async (req, m) => lib.readChapter(m[1], m[2])],
    ['PATCH', /^\/api\/books\/([a-z0-9]+)\/chapters\/([a-z0-9]+)$/, async (req, m) => lib.updateChapter(m[1], m[2], await readJsonBody(req, MB))],
    ['GET', /^\/api\/planning$/, async () => lib.planning()],
    ['POST', /^\/api\/planning\/ideas$/, async (req) => lib.addIdea(await readJsonBody(req, MB))],
    ['PATCH', /^\/api\/planning\/ideas\/([a-z0-9]+)$/, async (req, m) => lib.updateIdea(m[1], await readJsonBody(req, MB))],
    ['DELETE', /^\/api\/planning\/ideas\/([a-z0-9]+)$/, async (req, m) => lib.deleteIdea(m[1])],
    ['POST', /^\/api\/planning\/scenes$/, async (req) => lib.addScene(await readJsonBody(req, MB))],
    ['PATCH', /^\/api\/planning\/scenes\/([a-z0-9]+)$/, async (req, m) => lib.updateScene(m[1], await readJsonBody(req, MB))],
    ['POST', /^\/api\/planning\/scenes\/([a-z0-9]+)\/move$/, async (req, m) => lib.moveScene(m[1], (await readJsonBody(req, MB)).by)],
    ['DELETE', /^\/api\/planning\/scenes\/([a-z0-9]+)$/, async (req, m) => lib.deleteScene(m[1])],
    ['POST', /^\/api\/planning\/threads$/, async (req) => lib.addThread(await readJsonBody(req, MB))],
    ['PATCH', /^\/api\/planning\/threads\/([a-z0-9]+)$/, async (req, m) => lib.updateThread(m[1], await readJsonBody(req, MB))],
    ['DELETE', /^\/api\/planning\/threads\/([a-z0-9]+)$/, async (req, m) => lib.deleteThread(m[1])],
    ['POST', /^\/api\/planning\/threads\/([a-z0-9]+)\/marks$/, async (req, m) => lib.markThread(m[1], await readJsonBody(req, MB))],
    ['POST', /^\/api\/planning\/ideas\/([a-z0-9]+)\/wiki$/, async (req, m) => lib.ideaToWiki(m[1], await readJsonBody(req, MB))],
    ['GET', /^\/api\/search$/, async (req, m, url) => lib.search(url.searchParams.get('q') || '', { retcons: url.searchParams.get('retcons') === '1' })],
    ['GET', /^\/api\/search\/start$/, async () => lib.searchStart()],
    ['GET', /^\/api\/map$/, async () => ({ ...(await lib.map()), change: changes.n })],
    ['GET', /^\/api\/map\/changes$/, async (req, m, url) => {
      const since = Number(url.searchParams.get('since')) || 0;
      return { n: changes.n, changes: changes.list.filter((c) => c.n > since) };
    }],
    ['POST', /^\/api\/map\/(shapes|pins|notes|worlds|constellations)$/, async (req, m) => lib.addMapItem(m[1], await readJsonBody(req, 4 * MB))],
    ['PATCH', /^\/api\/map\/(shapes|pins|notes|worlds|constellations)\/([a-z0-9]+)$/, async (req, m) => lib.updateMapItem(m[1], m[2], await readJsonBody(req, MB))],
    ['DELETE', /^\/api\/map\/(shapes|pins|notes|worlds|constellations)\/([a-z0-9]+)$/, async (req, m) => lib.deleteMapItem(m[1], m[2])],
    ['POST', /^\/api\/map\/restore$/, async (req) => lib.restoreMapItems(await readJsonBody(req, 32 * MB))],
    ['POST', /^\/api\/map\/swap$/, async (req) => lib.swapMapShapes(await readJsonBody(req, 32 * MB))],
    ['POST', /^\/api\/map\/canon$/, async (req) => lib.canonMapShapes(await readJsonBody(req, 4 * MB))],
    ['GET', /^\/api\/map\/scan$/, async (req) => {
      const s = await lib.mapScan();
      const etag = '"' + s.size + '-' + Math.round(s.mtimeMs) + '"';
      if (req.headers['if-none-match'] === etag) return { notModified: true, etag };
      return { raw: await fsp.readFile(s.file), type: s.type, etag };
    }],
    ['PUT', /^\/api\/map\/scan$/, async (req, m, url) =>
      lib.setMapScan(await readBody(req, 40 * MB), { w: Number(url.searchParams.get('w')), h: Number(url.searchParams.get('h')) })],
    ['PATCH', /^\/api\/map\/scan$/, async (req) => lib.updateMapScan(await readJsonBody(req, MB))],
    ['DELETE', /^\/api\/map\/scan$/, async () => lib.removeMapScan()],
    ['GET', /^\/api\/wiki$/, async () => lib.wiki()],
    ['POST', /^\/api\/wiki$/, async (req) => lib.createPage(await readJsonBody(req, MB))],
    ['GET', /^\/api\/wiki\/names$/, async () => lib.unpagedNames()],
    ['PUT', /^\/api\/wiki\/names\/hidden$/, async (req) => lib.setNotNames((await readJsonBody(req, MB)).words)],
    ['GET', /^\/api\/wiki\/([a-z0-9]+)$/, async (req, m) => lib.getPage(m[1])],
    ['PATCH', /^\/api\/wiki\/([a-z0-9]+)$/, async (req, m) => lib.updatePage(m[1], await readJsonBody(req, 2 * MB))],
    ['POST', /^\/api\/wiki\/([a-z0-9]+)\/trash$/, async (req, m) => lib.trashPage(m[1])],
    ['GET', /^\/api\/wiki\/([a-z0-9]+)\/mentions$/, async (req, m) => lib.mentions(m[1])],
    ['GET', /^\/api\/wiki\/([a-z0-9]+)\/history$/, async (req, m) => lib.pageHistory(m[1])],
    ['GET', /^\/api\/wiki\/([a-z0-9]+)\/history\/([0-9-]+)$/, async (req, m) => lib.pageVersion(m[1], m[2])],
    ['POST', /^\/api\/wiki\/([a-z0-9]+)\/restore$/, async (req, m) => lib.restorePage(m[1], (await readJsonBody(req, MB)).version)],
    ['POST', /^\/api\/wiki\/([a-z0-9]+)\/pictures$/, async (req, m, url) => {
      let name = '';
      try { name = decodeURIComponent(String(req.headers['x-file-name'] || '')); } catch { /* an unreadable name: a plain one is used */ }
      return lib.addPicture(m[1], await readBody(req, 40 * MB), { as: url.searchParams.get('as'), name });
    }],
    ['GET', /^\/api\/wiki\/([a-z0-9]+)\/pictures\/([^/]+)$/, async (req, m) => {
      let name;
      try { name = decodeURIComponent(m[2]); } catch { name = ''; }
      const p = await lib.picture(m[1], name);
      // Pictures are never changed in place (a new one gets a new name), so a copy the browser
      // already has is still good.
      const etag = '"' + p.size + '-' + Math.round(p.mtimeMs) + '"';
      if (req.headers['if-none-match'] === etag) return { notModified: true, etag };
      return { raw: await fsp.readFile(p.file), type: p.type, etag };
    }],
    ['GET', /^\/api\/backups$/, async () => backups.overview()],
    ['POST', /^\/api\/backups$/, async () => backups.make()],
    ['GET', /^\/api\/backups\/status$/, async () => backups.status()],
    ['GET', /^\/api\/backups\/places$/, async () => backups.places()],
    ['PUT', /^\/api\/backups\/folder$/, async (req) => backups.choose((await readJsonBody(req, MB)).folder)],
    ['POST', /^\/api\/backups\/open$/, async () => backups.open()],
    ['POST', /^\/api\/backups\/bring-back$/, async (req) => {
      const done = await backups.bringBack((await readJsonBody(req, MB)).file);
      noteChange(req); // (the map is another one too)
      return done;
    }]
  ];

  return async function handle(req, res) {
    const port = getPort();
    const host = String(req.headers.host || '').toLowerCase();
    // Only pages from this server may talk to it. This blocks other websites from reaching it
    // through the browser (including by renaming themselves to look local).
    if (![`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host)) return send(res, 421, 'Wrong address');
    let url;
    try {
      url = new URL(req.url, `http://${host}`);
    } catch {
      return send(res, 400, 'Bad address');
    }
    const write = !['GET', 'HEAD'].includes(req.method);
    if (write) {
      const origin = req.headers.origin;
      if (req.headers['x-wpt'] !== '1' || (origin && origin !== `http://${host}`)) return sendJson(res, 403, { error: 'Changes must come from the app itself.' });
      // (an older connector would leave out of what it changes all it doesn't know of the map)
      if (req.headers['x-wpt-by'] === 'claude' && !(Number(req.headers['x-wpt-map']) >= MAP_VERSION)) return sendJson(res, 409, { error: 'The Claude app is still using an older copy of the Writing Planning Tool, so nothing was changed. Ask the writer to quit the Claude app and open it again.' });
    }
    try {
      if (url.pathname.startsWith('/api/')) {
        for (const [method, re, fn] of routes) {
          const m = re.exec(url.pathname);
          if (!m || method !== req.method) continue;
          if (!/^\/api\/(ping|backups\/status)$/.test(url.pathname)) await backups.calm();
          backups.look();
          const out = await fn(req, m, url);
          if (write && url.pathname.startsWith('/api/map/')) noteChange(req);
          const tag = out && out.etag ? { ETag: out.etag } : {};
          if (out && out.notModified) return send(res, 304, undefined, { 'Cache-Control': 'no-cache', ...tag });
          if (out && Buffer.isBuffer(out.raw)) return send(res, 200, out.raw, { 'Content-Type': out.type, 'Cache-Control': 'no-cache', ...tag });
          return sendJson(res, 200, out);
        }
        return sendJson(res, 404, { error: 'There is nothing at ' + url.pathname });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Not allowed');
      return serveStatic(res, url.pathname);
    } catch (e) {
      if (e instanceof LibraryError) return sendJson(res, e.status, { error: e.message });
      console.error(e);
      return sendJson(res, 500, { error: 'Something went wrong on the server: ' + e.message });
    }
  };
}

// Starts the server. Resolves to { server, port, url, close }.
async function start({ port = DEFAULT_PORT, library, host = '127.0.0.1' } = {}) {
  const root = library || path.join(__dirname, '..', 'library'), changes = { n: 0, list: [] };
  const lib = createLibrary(root);
  await lib.ensure();
  let actualPort = port, mine = files, trouble = '', busy = 0, turning = null;
  const waiting = [], state = () => (trouble ? { fresh: false, trouble } : { fresh: true });
  let handle = createApp(lib, () => actualPort, changes, state);

  // The app's files can change while it runs. The pages are read from disk each time, so the
  // server has to keep up with them: before it answers for a page (or says how it is), it looks
  // whether its own files are still what it loaded, and if not loads them again, once everything
  // being done is done. Files that can't be run are left alone, and it goes on as it was.
  async function freshen() {
    if (!mine.changed()) return;
    const late = Date.now() + PATIENCE;
    while (busy) {
      if (Date.now() > late) return; // (something's taking its time: at the next page, then)
      await new Promise((ok) => { waiting.push(ok); setTimeout(ok, 250); });
    }
    try {
      const next = mine.again(__filename), lib2 = next.createLibrary(root);
      await lib2.ensure();
      handle = next.createApp(lib2, () => actualPort, changes, state);
      mine = next.files;
      trouble = '';
      console.log('  The app was updated, and is running the new version.');
    } catch (e) {
      trouble = String((e && e.message) || e).split('\n')[0].slice(0, 300);
      console.error('  The app was updated, but the new version can’t be run:', e);
    }
  }

  const server = http.createServer(async (req, res) => {
    if (!turning && /^\/(index\.html|api\/ping)?(\?|$)/.test(req.url)) turning = freshen().finally(() => { turning = null; });
    if (turning) await turning;
    busy++;
    try {
      await handle(req, res);
    } finally {
      busy--;
      if (!busy) for (const ok of waiting.splice(0)) ok();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  actualPort = server.address().port;
  const url = `http://127.0.0.1:${actualPort}`;
  return { server, port: actualPort, url, library: lib.root, close: () => new Promise((r) => server.close(() => r())) };
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

// What the app running at a port says of itself (/api/ping), or null when it isn't there.
async function running(port, wait) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(wait || 800) }), said = await r.json();
    return said.app === APP_ID ? said : null;
  } catch {
    return null;
  }
}

const run = (file, args) => new Promise((ok) => execFile(file, args, { windowsHide: true, timeout: 15000 }, (e, out) => ok(e ? '' : String(out))));
// Stops an older copy of the app that's listening at a port, so that this one can take its place:
// true once it's gone. It has to be this app, started as it always is: not the one inside the
// Claude app, which runs as long as that does ('claude' is returned for it).
async function stopOlder(port) {
  const win = process.platform === 'win32';
  const pid = win ? (await run('netstat', ['-ano', '-p', 'TCP'])).split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((c) => c[1] === '127.0.0.1:' + port && /^0\.0\.0\.0:0$/.test(c[2])).map((c) => Number(c[4]))[0]
    : Number((await run('lsof', ['-ti', 'tcp@127.0.0.1:' + port, '-s', 'tcp:listen'])).trim().split('\n')[0]);
  if (!pid || pid === process.pid) return false;
  const how = win ? await run('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`]) : await run('ps', ['-p', String(pid), '-o', 'command=']);
  if (/connector\.js/.test(how)) return 'claude';
  if (!/server\.js/.test(how)) return false;
  try { process.kill(pid); } catch { return false; }
  for (let i = 0; i < 40; i++) {
    if (!(await running(port, 300))) return true;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  return false;
}

const samePath = (a, b) => { const p = [a, b].map((x) => path.resolve(String(x || ''))); return process.platform === 'win32' ? p[0].toLowerCase() === p[1].toLowerCase() : p[0] === p[1]; };

async function cli() {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const port = parseInt(opt('--port') || process.env.WPT_PORT || DEFAULT_PORT, 10);
  const library = path.resolve(opt('--library') || process.env.WPT_LIBRARY || path.join(__dirname, '..', 'library'));
  const open = args.includes('--open');

  // Started twice? Use the one that's running rather than opening the library a second time,
  // unless it's an older copy that can't bring itself up to date: this one takes its place.
  const ports = Array.from({ length: 20 }, (_, i) => port + i), all = await Promise.all(ports.map((p) => running(p, 3000)));
  const here = ports.map((p, i) => ({ p, said: all[i] })).filter(({ said }) => said && samePath(said.library, library));
  const up = here.find(({ said }) => said.fresh === true || said.trouble);
  if (up) {
    const url = `http://127.0.0.1:${up.p}`;
    console.log('Writing Planning Tool is already running at ' + url);
    if (open) openBrowser(url);
    return;
  }
  for (const { p } of here) {
    const gone = await stopOlder(p);
    console.log('');
    if (gone === true) console.log('  An older copy was still running. This one has taken its place, so you can close the other window.');
    else if (gone === 'claude') console.log('  The Claude app is still using an older copy. Quit the Claude app and open it again before Claude draws on your map.');
    else {
      console.log(`  An older copy of Writing Planning Tool is still running at http://127.0.0.1:${p}`);
      console.log('  Close its window (it looks like this one), then start this again.');
      console.log('');
      process.exitCode = 1;
      return;
    }
  }

  for (const p of ports) {
    try {
      const s = await start({ port: p, library });
      console.log('');
      console.log('  Writing Planning Tool is running at ' + s.url);
      console.log('  Your books are saved in ' + s.library);
      console.log('');
      console.log('  Keep this window open while you work. Close it to stop.');
      console.log('');
      if (open) openBrowser(s.url);
      const stop = () => s.close().then(() => process.exit(0));
      process.on('SIGINT', stop);
      process.on('SIGTERM', stop);
      return;
    } catch (e) {
      if (e.code !== 'EADDRINUSE') throw e;
    }
  }
  console.error('Could not find a free port between ' + port + ' and ' + (port + 19) + '.');
  process.exitCode = 1;
}

if (require.main === module) {
  cli().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}

module.exports = { start, createApp, createLibrary, files, running, samePath, APP_ID };
