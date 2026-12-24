// Tests for the backups as the app's pages ask for them (/api/backups), against a throwaway library.
// Run with: npm test (or node --test "app/tests/*.test.js")
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { start } = require('../server.js');

test('the app: choosing where, one by itself, now, and back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpt-backup-app-')), root = path.join(dir, 'library'), folder = path.join(dir, 'Backups'), srv = await start({ port: 0, library: root });
  const api = async (method, url, body, headers) => {
    const r = await fetch(srv.url + url, { method, headers: method === 'GET' ? {} : { 'x-wpt': '1', ...headers }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  try {
    assert.deepEqual((await api('GET', '/api/backups/status')).body, { folder: null, last: null, trouble: null, cloud: null, going: null });
    assert.equal((await api('POST', '/api/backups')).status, 409, 'nowhere to put it yet');
    for (const [f, re] of [['Backups', /whole path/], [path.join(root, 'in it'), /outside the app’s own/], [path.join(__dirname, 'here'), /outside the app’s own/], [7, /as text/]]) {
      const r = await api('PUT', '/api/backups/folder', { folder: f });
      assert.equal(r.status, 400);
      assert.match(r.body.error, re);
    }
    assert.ok(!fs.existsSync(path.join(root, 'backups.json')));
    assert.equal((await api('POST', '/api/backups', undefined, { 'x-wpt': '' })).status, 403, 'only the app itself can ask');
    await api('POST', '/api/books', { title: 'The Ember Road', number: 1 });
    const o = await api('PUT', '/api/backups/folder', { folder: '"' + folder + '"' });
    assert.equal(o.status, 200);
    assert.deepEqual([o.body.folder, o.body.there, o.body.changed, o.body.backups, o.body.now.books], [folder, true, true, [], 1]);

    // The first one comes by itself, soon after
    let s;
    for (let i = 0; i < 100 && !(s = (await api('GET', '/api/backups/status')).body).last; i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.equal(s.last.why, 'daily');

    const shape = (await api('POST', '/api/map/shapes', { level: 'world', kind: 'land', name: 'Fairholt', pts: [[200, 200], [400, 210], [390, 380], [220, 400]] })).body.item, n = (await api('GET', '/api/map/changes?since=0')).body.n;
    const b = await api('POST', '/api/backups');
    assert.deepEqual([b.status, b.body.shapes, b.body.why], [200, 1, 'asked']);
    await api('DELETE', '/api/map/shapes/' + shape.id);
    assert.equal((await api('GET', '/api/map')).body.shapes.length, 0);
    const back = await api('POST', '/api/backups/bring-back', { file: b.body.file });
    assert.equal(back.status, 200);
    assert.equal((await api('GET', '/api/map')).body.shapes[0].name, 'Fairholt');
    assert.equal((await api('GET', '/api/map/changes?since=0')).body.n, n + 2, 'and a map that’s open hears of it');
    assert.deepEqual((await api('GET', '/api/backups')).body.backups.map((x) => x.why), ['before', 'asked', 'daily']);
    assert.deepEqual(Object.keys((await api('GET', '/api/ping')).body), ['app', 'library', 'fresh']);
  } finally {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
