// Tests for app/public/paper.js: what a sheet of the map shows, how big it is, what its file is
// called, and the PDF it's saved in. (Painting needs a browser.) Run with: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../public/paper.js');

const near = (a, b, by = 1e-6) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= by, `${a} is not ${b}`));

test('a sheet shows what it’s of in the middle, with room round it, and never past the map’s edges', () => {
  const edges = [-1000, -500, 1000, 500];
  near(P.around([0, 0, 100, 80], 10, edges), [-10, -10, 110, 90]);
  // Not too long, and not too tall.
  let [x0, y0, x1, y1] = P.around([0, 0, 400, 10], 10, edges);
  assert.ok((x1 - x0) / (y1 - y0) <= 2.1 + 1e-9 && x0 === -10 && Math.abs((y0 + y1) / 2 - 5) < 1e-9, 'a long one has more above and below it');
  [x0, y0, x1, y1] = P.around([0, 0, 10, 300], 10, edges);
  assert.ok((y1 - y0) / (x1 - x0) <= 1.4 + 1e-9 && y0 === -10 && Math.abs((x0 + x1) / 2 - 5) < 1e-9, 'and a tall one more on either side');
  // Something tiny has a good deal of the map round it.
  near(P.around([0, 0, 2, 2], 1, edges, [60, 40]), [-29, -19, 31, 21]);
  // By an edge it's moved in, as big as before; and there's never more of it than of the map.
  near(P.around([950, 400, 995, 440], 10, edges, [200, 120]), [800, 360, 1000, 480]);
  near(P.around([950, 460, 995, 495], 10, edges, [200, 120]), [800, 380, 1000, 500]);
  near(P.around([-990, -490, 990, 490], 50, edges), edges);
});

test('a sheet can be a few sizes, for names that need the room, and is always sharp enough to print', () => {
  const box = [0, 0, 200, 100], sizes = P.sheets(box, 0.9, 60);
  assert.equal(sizes.length, 3);
  for (const [i, s] of sizes.entries()) {
    assert.ok(Math.abs(s.w / s.h - 2) < 0.01, 'it’s the shape of the box');
    assert.ok(Math.abs(s.k * 200 - s.w) < 1e-6);
    assert.ok(!i || s.w > sizes[i - 1].w, 'the smallest first');
    assert.ok(s.fine >= 1.5 && s.fine <= 5 && s.w * s.h * s.fine ** 2 < 26e6, 'and no more points than a browser can make a picture of');
  }
  // Nothing's drawn closer up, or from further off, than it can be: then there's only one size.
  assert.deepEqual(P.sheets(box, 0.9, 4).map((s) => [s.k, s.w, s.h]), [[4, 800, 400]]);
  assert.deepEqual(P.sheets([0, 0, 4000, 2000], 0.9, 4).map((s) => [s.k, s.w, s.h]), [[0.9, 3600, 1800]]);
  assert.equal(P.fineFor(300, 200), 5);
  assert.equal(P.fineFor(9000, 6000), 1.5);
});

test('a picture’s file can be called anything a file can', () => {
  assert.equal(P.fileName('The Reaches'), 'The Reaches');
  assert.equal(P.fileName('Thornwick: “Ash” / Lane?, year 214'), 'Thornwick “Ash” Lane , year 214');
  assert.equal(P.fileName('  Größe \t Straße. . '), 'Größe Straße');
  assert.equal(P.fileName('???'), 'Map');
  assert.equal(P.fileName(''), 'Map');
  assert.equal(P.fileName(null), 'Map');
  assert.equal(P.fileName('CON'), 'CON map', 'Windows keeps this one for itself');
  assert.equal(P.fileName('Constance'), 'Constance');
  assert.ok(P.fileName('x'.repeat(300)).length <= 100);
});

test('a PDF is one page round its picture, and says where each part of it is', () => {
  const jpeg = Uint8Array.from({ length: 5000 }, (_, i) => (i * 37) % 256), title = 'Größe (a map) \\ 地図';
  const file = Buffer.from(P.pdf(jpeg, { w: 900, h: 600, wide: 300, high: 200, title })), text = file.toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n') && text.endsWith('%%EOF\n'));
  // The table at the end points at itself, and at each object.
  const table = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)[1]);
  assert.equal(text.slice(table, table + 5), 'xref\n');
  const rows = text.slice(table).split('\n').slice(2, 9);
  assert.ok(rows.every((r) => r.length === 19), 'every row is 20 bytes with its line’s end');
  assert.equal(rows[0], '0000000000 65535 f ');
  rows.slice(1).forEach((r, i) => assert.equal(text.slice(Number(r.slice(0, 10))).split('\n')[0], i + 1 + ' 0 obj'));
  assert.match(text, /\/Size 7 \/Root 1 0 R \/Info 6 0 R/);
  // Each stream is as long as it says, and the picture's in it whole.
  for (const m of text.matchAll(/\/Length (\d+) >>\nstream\n/g)) {
    const from = m.index + m[0].length;
    assert.equal(text.slice(from + Number(m[1]), from + Number(m[1]) + 11), '\nendstream\n');
  }
  const at = text.indexOf('/DCTDecode'), from = text.indexOf('stream\n', at) + 7;
  assert.ok(file.subarray(from, from + jpeg.length).equals(Buffer.from(jpeg)));
  // The page is the picture's size, half a point to each of the page's pixels.
  assert.match(text, /\/MediaBox \[0 0 150\.00 100\.00\]/);
  assert.match(text, /q 150\.00 0 0 100\.00 0 0 cm \/Map Do Q/);
  assert.match(text, /\/Width 900 \/Height 600/);
  // The title can have any letters in it.
  const said = Buffer.from(/\/Title <([0-9A-F]+)>/.exec(text)[1], 'hex');
  assert.equal(said.subarray(2).swap16().toString('utf16le'), title);
  assert.deepEqual([...said.subarray(0, 2)], [0xfe, 0xff]);
});
