/*
  Writing Planning Tool: the map on paper.

  Makes a picture of what the map page has drawn, for a PNG or a PDF: paint() draws the shapes of an
  SVG on a canvas, words() a piece of lettering, and disc() something round (a town's dot, a face),
  each as the page's styles have it, so the look of the map stays where it is, in app.css. (The page
  could make a picture of its SVG by itself, but not one with the map's own lettering in it.) The map
  page lays the map out for the paper and has it painted (map-page.js, "The map on paper").

  The rest is plain sums, for the map page and the tests in app/tests: what a sheet shows (around)
  and how big it can be (sheets), a PDF with a picture on its page (pdf), and what a file can be
  called (fileName).
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Paper = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const num = (v) => parseFloat(v) || 0;

  /* ---------- The sheet ---------- */

  const LONG = 2.1, TALL = 1.4; // how much wider than it's high a sheet can be, and how much higher than it's wide

  // The part of a map to show on a sheet: a box round bb ([x0, y0, x1, y1], in map units) with
  // room on every side of it, not too long or too tall, no smaller than least ([w, h]), and no
  // further than the map's edges.
  function around(bb, room, edges, least) {
    let [x0, y0, x1, y1] = [bb[0] - room, bb[1] - room, bb[2] + room, bb[3] + room];
    const wide = x1 - x0, high = y1 - y0, w = Math.max(wide, high / TALL, least ? least[0] : 0), h = Math.max(high, wide / LONG, least ? least[1] : 0);
    [x0, x1] = [x0 - (w - wide) / 2, x1 + (w - wide) / 2];
    [y0, y1] = [y0 - (h - high) / 2, y1 + (h - high) / 2];
    // (past an edge, it's moved back in, or stops there if there's more of it than map)
    const inside = (a, b, lo, hi) => { const by = Math.max(0, lo - a) - Math.max(0, b - hi); return [Math.max(lo, a + by), Math.min(hi, b + by)]; };
    if (edges) { [x0, x1] = inside(x0, x1, edges[0], edges[2]); [y0, y1] = inside(y0, y1, edges[1], edges[3]); }
    return [x0, y0, x1, y1];
  }

  // The sheets that could show a box of the map, the smallest first: [{ k (the page's pixels to a
  // unit of the map), w, h (in those pixels), fine (how many of the picture's own there are to each) }].
  // The bigger the sheet, the smaller the names on it are beside the map, and the more of them have
  // room. k stays between least and most.
  const ROOMS = [2.6e6, 4e6, 6e6], DOTS = 24e6;
  function sheets(box, least, most) {
    const bw = box[2] - box[0], bh = box[3] - box[1], out = [];
    for (const room of ROOMS) {
      const k = Math.max(least, Math.min(most, Math.sqrt(room / (bw * bh)))), w = Math.round(bw * k), h = Math.round(bh * k);
      if (!out.length || w > out[out.length - 1].w) out.push({ k: w / bw, w, h, fine: fineFor(w, h) });
    }
    return out;
  }
  const fineFor = (w, h) => Math.max(1.5, Math.min(5, Math.sqrt(DOTS / (w * h))));

  // A name for a file, on any computer: without what can't be in one.
  function fileName(name) {
    const plain = String(name || '').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '');
    return !plain ? 'Map' : /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(plain) ? plain + ' map' : plain;
  }

  /* ---------- A PDF ---------- */

  const POINT = 0.5; // how many points (72 to an inch) one of the page's pixels takes up on paper

  // A PDF of one page, as big as the picture on it: jpeg is the picture (a Uint8Array), of w by h
  // points, and wide and high are the page's pixels. Answers with a Uint8Array.
  function pdf(jpeg, { w, h, wide, high, title }) {
    const parts = [], at = [], text = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    let size = 0;
    const put = (x) => { const b = typeof x === 'string' ? text(x) : x; parts.push(b); size += b.length; };
    const object = (dict, stream) => {
      at.push(size);
      put(at.length + ' 0 obj\n' + dict + '\n');
      if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); }
      put('endobj\n');
    };
    const W = (wide * POINT).toFixed(2), H = (high * POINT).toFixed(2), draw = text('q ' + W + ' 0 0 ' + H + ' 0 0 cm /Map Do Q');
    const said = 'FEFF' + Array.from({ length: title.length }, (_, i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase();
    put('%PDF-1.4\n');
    put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // (says there's more than text in the file)
    object('<< /Type /Catalog /Pages 2 0 R >>');
    object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    object('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /Map 4 0 R >> >> /Contents 5 0 R >>');
    object('<< /Type /XObject /Subtype /Image /Width ' + w + ' /Height ' + h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>', jpeg);
    object('<< /Length ' + draw.length + ' >>', draw);
    object('<< /Title <' + said + '> /Creator (Writing Planning Tool) >>');
    const table = size;
    put('xref\n0 ' + (at.length + 1) + '\n0000000000 65535 f \n' + at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join(''));
    put('trailer\n<< /Size ' + (at.length + 1) + ' /Root 1 0 R /Info 6 0 R >>\nstartxref\n' + table + '\n%%EOF\n');
    const out = new Uint8Array(size);
    let n = 0;
    for (const p of parts) { out.set(p, n); n += p.length; }
    return out;
  }

  /* ---------- Painting ---------- */

  // A colour as the browser gives it, fainter: rgb(…), rgba(…) or color(srgb …).
  function faded(color, by) {
    const n = (color.match(/-?[\d.]+(e-?\d+)?%?/g) || []).map(num), srgb = /^color\(/.test(color), c = n.slice(0, 3).map((v) => Math.round(srgb ? v * 255 : v));
    return 'rgba(' + c.join(',') + ',' + (n.length > 3 ? n[3] : 1) * by + ')';
  }
  // The shadows of a box or of letters, as { color, x, y, blur }.
  const shadowsOf = (css) => (!css || css === 'none' ? [] : css.split(/,(?![^(]*\))/).map((s) => {
    const color = (/[a-z]+\([^)]*\)|#[0-9a-f]+/i.exec(s) || ['#000'])[0], [x, y, blur] = s.replace(color, '').trim().split(/\s+/).map(num);
    return { color, x, y, blur: blur || 0 };
  }));
  const fontOf = (cs) => cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
  // Draws only the shadow of something: draw is given a canvas that's a long way off to one side.
  function shade(ctx, { color, x, y, blur }, draw) {
    const m = ctx.getTransform(), s = Math.hypot(m.a, m.b), AWAY = 40000;
    ctx.save();
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e - AWAY, m.f);
    Object.assign(ctx, { fillStyle: '#000', shadowColor: color, shadowOffsetX: AWAY + x * s, shadowOffsetY: y * s, shadowBlur: blur * s }); // (a see-through fill would have a see-through shadow)
    draw();
    ctx.restore();
  }

  // The outline of one of an SVG's shapes.
  function outline(el, find) {
    const n = (k) => num(el.getAttribute(k)), p = new Path2D();
    switch (el.localName) {
      case 'path': { const d = el.getAttribute('d'); return d ? new Path2D(d) : null; }
      case 'use': { const to = find(el.getAttribute('href')); return to ? outline(to, find) : null; }
      case 'rect': p.rect(n('x'), n('y'), n('width'), n('height')); return p;
      case 'circle': p.arc(n('cx'), n('cy'), n('r'), 0, Math.PI * 2); return p;
      case 'ellipse': p.ellipse(n('cx'), n('cy'), n('rx'), n('ry'), 0, 0, Math.PI * 2); return p;
      default: return null;
    }
  }
  const NOTHING = new Set(['defs', 'clipPath', 'linearGradient', 'filter', 'style', 'title']);

  // Draws one of an SVG's elements, and what's in it. m takes its units to the page's pixels.
  function draw(ctx, el, m, find, pictures) {
    if (NOTHING.has(el.localName)) return;
    const cs = getComputedStyle(el), faint = cs.opacity === '' ? 1 : num(cs.opacity);
    if (cs.display === 'none' || faint < 0.002) return;
    const own = el.transform && el.transform.baseVal.numberOfItems ? el.transform.baseVal.consolidate().matrix : null;
    if (own) m = m.multiply(new DOMMatrix([own.a, own.b, own.c, own.d, own.e, own.f]));
    if (el.localName === 'g') {
      if (!el.children.length) return;
      ctx.save();
      const clip = find(cs.clipPath);
      if (clip) {
        const by = new Path2D();
        let rule = 'nonzero';
        for (const c of clip.children) { const p = outline(c, find); if (p) by.addPath(p, m); rule = getComputedStyle(c).clipRule || rule; }
        ctx.clip(by, rule);
      }
      const all = (c) => { for (const kid of el.children) draw(c, kid, m, find, pictures); };
      if (faint > 0.998) all(ctx);
      else {
        // (a group that's see-through is drawn on a sheet of its own first, or what's in it would show through itself)
        const over = document.createElement('canvas'), c = over.getContext('2d');
        over.width = ctx.canvas.width;
        over.height = ctx.canvas.height;
        c.setTransform(ctx.getTransform());
        all(c);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = faint;
        ctx.drawImage(over, 0, 0);
        over.width = over.height = 0;
      }
      ctx.restore();
      return;
    }
    if (cs.visibility !== 'visible') return;
    const inUnits = (f) => { ctx.save(); ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f); f(); ctx.restore(); }, n = (k) => num(el.getAttribute(k));
    if (el.localName === 'image') {
      const pic = pictures && pictures.get(el);
      if (pic) inUnits(() => { ctx.globalAlpha = faint; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(pic, n('x'), n('y'), n('width'), n('height')); });
      return;
    }
    if (el.localName === 'text') {
      inUnits(() => { ctx.globalAlpha = faint; ctx.font = fontOf(cs); ctx.fillStyle = cs.fill; ctx.textAlign = cs.textAnchor === 'middle' ? 'center' : 'left'; ctx.fillText(el.textContent, n('x'), n('y')); });
      return;
    }
    const path = outline(el, find);
    if (!path) return;
    const flat = new Path2D();
    flat.addPath(path, m);
    if (cs.fill !== 'none') {
      const grad = /^url/.test(cs.fill) ? find(cs.fill) : null;
      ctx.globalAlpha = faint * num(cs.fillOpacity);
      if (grad) inUnits(() => {
        const b = el.getBBox(), g = (k) => num(grad.getAttribute(k)), run = ctx.createLinearGradient(b.x + b.width * g('x1'), b.y + b.height * g('y1'), b.x + b.width * g('x2'), b.y + b.height * g('y2'));
        for (const st of grad.children) { const sc = getComputedStyle(st); run.addColorStop(num(st.getAttribute('offset')), faded(sc.stopColor, num(sc.stopOpacity))); }
        ctx.fillStyle = run;
        ctx.fill(path, cs.fillRule);
      });
      else { ctx.fillStyle = cs.fill; ctx.fill(flat, cs.fillRule); }
    }
    const wide = num(cs.strokeWidth);
    if (cs.stroke !== 'none' && wide > 0) {
      const line = el.localName === 'use' ? find(el.getAttribute('href')) : el, set = () => {
        Object.assign(ctx, { globalAlpha: faint * num(cs.strokeOpacity), strokeStyle: cs.stroke, lineWidth: wide, lineCap: cs.strokeLinecap, lineJoin: cs.strokeLinejoin, miterLimit: num(cs.strokeMiterlimit) || 4 });
        ctx.setLineDash(cs.strokeDasharray === 'none' ? [] : cs.strokeDasharray.split(/[\s,]+/).map(num));
      };
      // (a line is as wide as it says in the page's pixels, or else in the map's units)
      if (line && line.getAttribute('vector-effect') === 'non-scaling-stroke') { set(); ctx.stroke(flat); }
      else inUnits(() => { set(); ctx.stroke(path); });
    }
  }

  // Draws an SVG on the page, from its top left corner on. pictures says what each of its <image>s
  // shows (a canvas or a picture that's come in).
  function paint(ctx, svg, pictures) {
    const vb = svg.viewBox.baseVal, cs = getComputedStyle(svg), w = num(cs.width), h = num(cs.height);
    const m = vb && vb.width ? new DOMMatrix([w / vb.width, 0, 0, h / vb.height, -vb.x * w / vb.width, -vb.y * h / vb.height]) : new DOMMatrix();
    const find = (url) => { const id = /#([^")]+)/.exec(url || ''); return id ? svg.querySelector('[id="' + id[1] + '"]') : null; };
    ctx.save();
    for (const el of svg.children) draw(ctx, el, m, find, pictures);
    ctx.restore();
  }

  // Letters an element's words as the page's styles have them, about a point: the middle of them, or
  // (from: 'left') the middle of their left edge. turn is in degrees.
  function words(ctx, el, x, y, { turn, from } = {}) {
    const cs = getComputedStyle(el), lines = /^pre/.test(cs.whiteSpace) ? el.textContent.split('\n') : [el.textContent.replace(/\s+/g, ' ').trim()], size = num(cs.fontSize), high = num(cs.lineHeight) || size, gap = num(cs.letterSpacing);
    ctx.save();
    ctx.translate(x, y);
    if (turn) ctx.rotate(turn * Math.PI / 180);
    ctx.font = fontOf(cs);
    const spaced = 'letterSpacing' in ctx;
    if (spaced) ctx.letterSpacing = gap + 'px';
    const box = ctx.measureText('x'), up = box.fontBoundingBoxAscent, down = box.fontBoundingBoxDescent;
    const wides = lines.map((t) => (spaced ? ctx.measureText(t).width : ctx.measureText(t).width + gap * t.length)), wide = Math.max(...wides);
    const all = () => lines.forEach((t, i) => {
      let lx = (from === 'left' ? 0 : -wide / 2) + (cs.textAlign === 'center' ? (wide - wides[i]) / 2 : cs.textAlign === 'right' ? wide - wides[i] : 0);
      const ly = -lines.length * high / 2 + i * high + (high - up - down) / 2 + up;
      if (spaced || !gap) ctx.fillText(t, lx, ly);
      else for (const ch of t) { ctx.fillText(ch, lx, ly); lx += ctx.measureText(ch).width + gap; }
    });
    for (const s of shadowsOf(cs.textShadow).reverse()) shade(ctx, s, all);
    ctx.fillStyle = cs.color;
    all();
    ctx.restore();
    return wide;
  }

  // Draws a round element (or a part of one: '::after') about a point: its shadow, its middle and
  // its ring. pic, if it's come in, is what its <img> shows, which fills it.
  function disc(ctx, el, x, y, { part, pic } = {}) {
    const cs = getComputedStyle(el, part), r = num(cs.width) / 2, ring = num(cs.borderTopWidth), img = pic && el.querySelector('img');
    const round = (rr) => { ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); };
    for (const s of shadowsOf(cs.boxShadow)) shade(ctx, s, () => { round(r); ctx.fill(); });
    ctx.fillStyle = cs.backgroundColor;
    round(r - ring / 2);
    ctx.fill();
    if (img) {
      // (as object-fit: cover does)
      const [px, py] = getComputedStyle(img).objectPosition.split(' ').map((v) => num(v) / 100), w = pic.naturalWidth, h = pic.naturalHeight, d = (r - ring) * 2, s = Math.min(w, h);
      ctx.save();
      round(r - ring);
      ctx.clip();
      ctx.imageSmoothingQuality = 'high';
      if (s) ctx.drawImage(pic, (w - s) * px, (h - s) * py, s, s, x - d / 2, y - d / 2, d, d);
      ctx.restore();
    }
    if (ring) { ctx.strokeStyle = cs.borderTopColor; ctx.lineWidth = ring; round(r - ring / 2); ctx.stroke(); }
  }

  return { around, sheets, fineFor, fileName, pdf, paint, words, disc };
});
