/*
  Writing Planning Tool: the manuscript parser.

  Turns plain-text manuscripts into books, chapters and scenes using fixed rules (no AI), and
  spots names that might be characters or places. It runs in the browser as window.Parser and
  in Node through require(), so the server and the tests in app/tests use the same code.

  What it recognises:
  - Chapter headings on a line of their own: "Chapter 12", "Chapter Twelve", "CHAPTER XII: The
    Fire", "Ch. 4", "Prologue", "Interlude 2", "# The Fire", "12", "12. The Fire", and back
    matter such as "Acknowledgments" or "Glossary".
  - Part headings ("Part One", "Book Two: The Fens"), which group the chapters after them.
  - A chapter title on the line after its heading ("Chapter 3", then "The Fire").
  - Scene breaks: lines such as "***", "* * *", "#", "~~~" or "---", or a longer run of blank
    lines where the file uses no symbols.
  - Tables of contents (three or more headings in a row with almost no text between them),
    which are skipped.
  - Three layouts: blank lines between paragraphs, one paragraph per line, and hard-wrapped
    lines, which are joined back into paragraphs.

  Chapter text comes out as paragraphs separated by a blank line, with "* * *" between scenes.
*/
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Parser = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BREAK = '* * *';

  /* ---------- Reading bytes ---------- */

  // Works out the text encoding of a file's bytes and returns { text, encoding }.
  function decode(bytes) {
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
      return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'UTF-8' };
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe)
      return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'UTF-16' };
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff)
      return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'UTF-16' };
    const n = Math.min(bytes.length, 4000);
    let zeros = 0;
    for (let i = 1; i < n; i += 2) if (bytes[i] === 0) zeros++;
    if (n >= 20 && zeros > (n / 2) * 0.3)
      return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'UTF-16' };
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' };
    } catch (e) {
      return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'Windows-1252' };
    }
  }

  function normalise(text) {
    return String(text)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\u2028\u2029\f\v]/g, '\n')
      .replace(/[\u200B\u2060\uFEFF]/g, '');
  }

  /* ---------- Words and numbers ---------- */

  const WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
  function countWords(s) {
    const m = String(s).match(WORD_RE);
    return m ? m.length : 0;
  }

  const ONES = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

  function wordNumber(s) {
    const parts = String(s).toLowerCase().split(/[\s-]+/).filter(Boolean);
    if (!parts.length) return null;
    let total = 0;
    for (const p of parts) {
      if (p === 'and') continue;
      const o = ONES.indexOf(p);
      if (o >= 0) { total += o + 1; continue; }
      const t = TENS.indexOf(p);
      if (t >= 0) { total += (t + 2) * 10; continue; }
      if (p === 'hundred') { total = (total || 1) * 100; continue; }
      return null;
    }
    return total || null;
  }

  const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  function toRoman(n) {
    let out = '';
    for (const [v, r] of ROMAN) while (n >= v) { out += r; n -= v; }
    return out;
  }
  function romanNumber(s) {
    const t = String(s).toUpperCase();
    if (!/^[IVXLCDM]+$/.test(t)) return null;
    const map = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
    let total = 0;
    for (let i = 0; i < t.length; i++) {
      const a = map[t[i]], b = map[t[i + 1]] || 0;
      total += a < b ? -a : a;
    }
    return total > 0 && total < 4000 && toRoman(total) === t ? total : null;
  }
  function parseNumber(s) {
    s = String(s).trim();
    if (/^\d{1,4}$/.test(s)) return parseInt(s, 10);
    const r = romanNumber(s);
    return r != null ? r : wordNumber(s);
  }

  /* ---------- Titles, labels and names ---------- */

  const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in', 'into', 'nor', 'of', 'on',
    'or', 'over', 'the', 'to', 'with']);
  function titleCase(s) {
    return String(s).replace(/[\p{L}\p{N}'’]+/gu, (w, i) =>
      (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)));
  }

  // Strips ornaments around a heading: "~ Chapter 1 ~", "**Chapter 1**", "— 1 —".
  function stripDecor(s) {
    return String(s)
      .replace(/^[\s~*•·◆♦❖⁂§=_✦✧★☆❦❧\-–—]+/u, '')
      .replace(/[\s~*•·◆♦❖⁂§=_✦✧★☆❦❧\-–—]+$/u, '');
  }

  // Tidies a heading's title: trims separators, and calms down ALL CAPS.
  function cleanTitle(t) {
    t = String(t || '').trim().replace(/^[\s:.\-–—)\]]+/, '').replace(/[\s:\-–—]+$/, '').trim();
    if (/\p{L}/u.test(t) && t === t.toUpperCase()) t = titleCase(t.toLowerCase());
    return t;
  }

  // A short line with no closing punctuation, such as "The Fire".
  function isTitleLike(t) {
    t = String(t).trim();
    if (!t || t.length > 60 || t.includes('\n')) return false;
    if (/[.!?,;:…"”’'»)\]]$/.test(t)) return false;
    if (!/^[\p{Lu}\p{N}]/u.test(t)) return false;
    return countWords(t) <= 8;
  }

  // The label shown for a chapter: "Chapter 3", "Prologue", "Interlude 2", "Acknowledgments".
  function labelFor(ch) {
    if (!ch.kind || ch.kind === 'chapter') return ch.number != null ? 'Chapter ' + ch.number : 'Chapter';
    if (ch.name) return ch.name;
    const base = ch.kind === 'opening' ? 'Opening' : titleCase(ch.kind);
    return ch.number != null ? base + ' ' + ch.number : base;
  }

  function cleanFileName(name) {
    let s = String(name).split('/').pop().replace(/\.[^.]+$/, '');
    s = s.replace(/_+/g, ' ');
    if (!/\s/.test(s) && /-/.test(s)) s = s.replace(/-+/g, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }

  // Reads a book number and title out of a file or folder name:
  // "Book 2 - Ashfen.txt" gives 2 and "Ashfen"; "01_the_long_road.txt" gives 1 and "The Long Road".
  function nameInfo(name) {
    let s = cleanFileName(name);
    let number = null;
    let m = /^(?:book|vol\.?|volume)\s*#?\s*([a-z0-9]+(?:-[a-z]+)?)(?=$|[\s:.\-–—,)\]])\s*[:.\-–—,)\]]*\s*(.*)$/i.exec(s);
    if (m && parseNumber(m[1]) != null) {
      number = parseNumber(m[1]);
      s = m[2] || '';
    } else if ((m = /^(\d{1,3})(?:\s*[-–—:.)]\s*|\s+)(.+)$/.exec(s))) {
      number = parseInt(m[1], 10);
      s = m[2];
    } else if ((m = /\s*[(\[]?\b(?:book|vol\.?|volume)\s*#?\s*(\d{1,3})\b[)\]]?\s*/i.exec(s)) && m.index > 0) {
      number = parseInt(m[1], 10);
      s = (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length))
        .replace(/^[\s\-–—:,]+|[\s\-–—:,]+$/g, '').replace(/\s+/g, ' ');
    }
    s = s.trim();
    if (s === s.toLowerCase() && /\p{L}/u.test(s)) s = titleCase(s);
    return { number, title: s };
  }

  /* ---------- Recognising lines ---------- */

  const END = '(?=$|[\\s:.\\-–—)\\]])';
  const SPECIAL_RE = /^(prologue|epilogue|interlude|afterword|foreword|preface|introduction|coda|postscript)(?=$|[\s:.\-–—)\]])(?:\s+(\d{1,3}|[ivxlc]{1,7}|one|two|three|four|five|six|seven|eight|nine|ten)(?=$|[\s:.\-–—)\]]))?\s*([:.\-–—)\]]*)\s*(.*)$/i;
  const EXTRA_RE = /^(acknowledge?ments|about the authors?|author['’]s note|(?:a )?note from the author|glossary|dramatis personae|(?:cast|list) of characters|dedication|(?:table of )?contents|pronunciation guide|appendix(?:\s+(?:[a-z]|\d{1,2}|[ivx]{1,4})(?=$|[\s:.\-–—)\]]))?|bonus chapter|also by)(?=$|[\s:.\-–—)\]])\s*([:.\-–—)\]]*)\s*(.*)$/i;
  const PART_RE = /^(part|book|act|volume)\s+([a-z0-9]+(?:-[a-z]+)?)(?=$|[\s:.\-–—)\]])\s*([:.\-–—)\]]*)\s*(.*)$/i;
  const CHAPTER_NUM_RE = new RegExp('^(\\d{1,4}|[ivxlcdm]{1,9})' + END + '\\s*([:.\\-–—)\\]]*)\\s*(.*)$', 'i');

  // "Chapter 12: The Fire", "CHAPTER TWELVE", "Ch. 4", "Prologue", "Acknowledgments". Returns null
  // for ordinary prose such as "Chapter two was worse than the first."
  function matchKeyword(text) {
    let m = /^(chapter|chap\.|ch\.)(?:\s+|(?=\d))(.*)$/i.exec(text);
    if (m) {
      const rest = m[2].trim();
      if (!rest) return null;
      let num = null, sep = '', title = '';
      const mm = CHAPTER_NUM_RE.exec(rest);
      if (mm && parseNumber(mm[1]) != null) {
        num = parseNumber(mm[1]); sep = mm[2]; title = mm[3];
      } else {
        const words = rest.split(/\s+/);
        for (let k = Math.min(5, words.length); k >= 1 && num == null; k--) {
          const head = words.slice(0, k).join(' ');
          const n = wordNumber(head.replace(/[:.\-–—)\]]+$/, ''));
          if (n != null) {
            num = n;
            const sm = /([:.\-–—)\]]+)$/.exec(head);
            sep = sm ? sm[1] : '';
            title = words.slice(k).join(' ');
          }
        }
        if (num == null) return null;
      }
      title = title.replace(/^[\s:.\-–—)\]]+/, (s) => { sep += s.trim(); return ''; });
      if (title && !sep && /^\p{Ll}/u.test(title)) return null;
      return { kind: 'chapter', number: num, title: cleanTitle(title) };
    }
    m = SPECIAL_RE.exec(text);
    if (m) {
      if (m[4] && !m[3] && /^\p{Ll}/u.test(m[4])) return null;
      return { kind: m[1].toLowerCase(), number: m[2] ? parseNumber(m[2]) : null, title: cleanTitle(m[4]) };
    }
    m = EXTRA_RE.exec(text);
    if (m) {
      if (m[3] && !m[2] && /^\p{Ll}/u.test(m[3])) return null;
      return { kind: 'extra', number: null, name: cleanTitle(m[1]), title: cleanTitle(m[3]) };
    }
    return null;
  }

  // "Part One", "Part II: The Burning", "Book Three", "Act 2".
  function matchPart(text) {
    const m = PART_RE.exec(text);
    if (!m) return null;
    const n = parseNumber(m[2]);
    if (n == null) return null;
    if (m[4] && !m[3] && /^\p{Ll}/u.test(m[4])) return null;
    return { kind: 'part', number: n, title: cleanTitle(m[4]), name: titleCase(m[1].toLowerCase()) + ' ' + titleCase(m[2].toLowerCase()) };
  }

  const MD_RE = /^(#{1,6})\s+(.+?)\s*#*$/;
  const NUM_ONLY_RE = /^(\d{1,3}|[IVXLC]{1,7})\.?$/;
  const NUM_TITLE_RE = /^(?:(\d{1,3})(?:\s*[.:)]\s*|\s+[-–—]\s+|\s+)|([IVXLC]{1,7})(?:\s*[.:)]\s+|\s+[-–—]\s+))(\p{Lu}.{0,70})$/u;
  const BREAK_RE = /^(?:[*#~•·◦∙◇◆♦❖⁂§=+_✦✧★☆❦❧✻✼\-–—]\s*){1,15}$/u;
  const BREAK_WORDS_RE = /^(?:o0o|ooo|xxx|\[\s*scene break\s*\])$/i;
  function isBreak(t) {
    return BREAK_RE.test(t) || BREAK_WORDS_RE.test(t);
  }

  /* ---------- The file's layout ---------- */

  // format 'blank': blank lines between paragraphs. 'line': one paragraph per line.
  // 'wrapped': fixed-width lines (as in old plain-text exports), joined back into paragraphs.
  // blanks: whether blank lines separate paragraphs at all.
  function analyse(lines) {
    let blank = 0, indented = 0;
    const lens = [];
    for (const l of lines) {
      const t = l.trim();
      if (!t) { blank++; continue; }
      lens.push(t.length);
      if (/^(?: {2,}|\t)\S/.test(l)) indented++;
    }
    const nonEmpty = lens.length;
    if (!nonEmpty) return { format: 'blank', blanks: false, nonEmpty: 0 };
    const blankRatio = blank / nonEmpty;
    const sorted = lens.slice().sort((a, b) => a - b);
    const long = sorted.filter((n) => n >= 40);
    const p90 = sorted[Math.floor(sorted.length * 0.9)] || 0;
    const longMid = long[Math.floor(long.length / 2)] || 0;
    const longP90 = long[Math.floor(long.length * 0.9)] || 0;
    const evenWidth = nonEmpty >= 20 && p90 <= 100 && long.length >= nonEmpty * 0.5 && longP90 - longMid <= 15;
    const blanks = blankRatio >= 0.05;
    let format;
    if (evenWidth && (blanks || indented >= nonEmpty * 0.1)) format = 'wrapped';
    else if (blankRatio >= 0.4) format = 'blank';
    else format = 'line';
    return { format, blanks, nonEmpty };
  }

  function lineMode(an) {
    return an.format === 'line' || (an.format === 'wrapped' && !an.blanks);
  }

  // How the file marks scene breaks: { kind: 'symbols' } for *** and friends,
  // { kind: 'blank', min } for runs of at least min blank lines, or { kind: 'none' }.
  function detectBreaks(lines, an) {
    let symbols = 0, run = 0, seenText = false;
    const runs = [];
    for (const l of lines) {
      const t = l.trim();
      if (!t) { run++; continue; }
      if (seenText && run) runs.push(run);
      run = 0;
      seenText = true;
      if (isBreak(t)) symbols++;
    }
    if (symbols) return { kind: 'symbols', min: 0 };
    if (!runs.length) return { kind: 'none', min: 0 };
    if (lineMode(an))
      return runs.length <= Math.max(2, an.nonEmpty * 0.1) ? { kind: 'blank', min: 1 } : { kind: 'none', min: 0 };
    // Blank lines separate paragraphs here: the usual gap is the most common run, and a longer gap is a scene break.
    const counts = {};
    runs.forEach((r) => { counts[r] = (counts[r] || 0) + 1; });
    const base = Number(Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a - b)[0]);
    const longer = runs.filter((r) => r > base).length;
    return longer && longer <= runs.length * 0.3 ? { kind: 'blank', min: base + 1 } : { kind: 'none', min: 0 };
  }

  /* ---------- Headings ---------- */

  function standsAlone(lines, i, an) {
    if (lineMode(an) || i === 0) return true;
    const prev = lines[i - 1].trim();
    return !prev || isBreak(prev);
  }

  // Heading candidates. A line counts if it starts a paragraph, or if the line above it was a
  // candidate too (as in a contents list, or "Part One" directly above "Chapter 1").
  function findHeadings(lines, an) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i].trim();
      const afterHeading = out.length && out[out.length - 1].line === i - 1;
      if (!raw || raw.length > 100 || isBreak(raw) || !(afterHeading || standsAlone(lines, i, an))) continue;
      const md = MD_RE.exec(raw);
      const text = stripDecor(md ? md[2] : raw);
      if (!text) continue;
      const base = { line: i, md: md ? md[1].length : 0 };
      const kw = matchKeyword(text);
      if (kw) { out.push(Object.assign(base, { type: 'keyword' }, kw)); continue; }
      const part = matchPart(text);
      if (part) { out.push(Object.assign(base, { type: 'part' }, part)); continue; }
      if (md) { out.push(Object.assign(base, { type: 'markdown', kind: 'chapter', number: null, title: cleanTitle(text) })); continue; }
      let nm = NUM_ONLY_RE.exec(text);
      if (nm) {
        const n = parseNumber(nm[1]);
        if (n != null) out.push(Object.assign(base, { type: 'numbered', kind: 'chapter', number: n, title: '' }));
        continue;
      }
      nm = NUM_TITLE_RE.exec(text);
      if (nm && !/[.!?,;:…"”’'»]$/.test(nm[3]) && countWords(nm[3]) <= 10) {
        const n = parseNumber(nm[1] || nm[2]);
        if (n != null) out.push(Object.assign(base, { type: 'numbered', kind: 'chapter', number: n, title: cleanTitle(nm[3]) }));
      }
    }
    return out;
  }

  function isSequence(ns) {
    if (ns[0] !== 1) return false;
    let ok = 0;
    for (let i = 1; i < ns.length; i++) if (ns[i] === ns[i - 1] + 1 || ns[i] === 1) ok++;
    return ok >= (ns.length - 1) * 0.8;
  }

  function byLine(list) {
    return list.slice().sort((a, b) => a.line - b.line);
  }

  // Markdown files: chapters are the level that carries "Chapter" headings, or else the most
  // common level. Plain headings above that level become parts.
  function markdownHeads(md) {
    if (!md.length) return [];
    const kwc = md.filter((c) => c.type === 'keyword' && c.kind !== 'extra');
    const pool = kwc.length ? kwc : md;
    const counts = {};
    pool.forEach((c) => { counts[c.md] = (counts[c.md] || 0) + 1; });
    const level = Number(Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a - b)[0]);
    return md.filter((c) => c.md <= level).map((c) => {
      if (c.md < level && (c.type === 'markdown' || c.type === 'part'))
        return Object.assign({}, c, { type: 'part', kind: 'part', name: c.type === 'part' ? c.name : c.title, title: c.type === 'part' ? c.title : '' });
      return c;
    });
  }

  // Picks which kind of heading splits this file. rule: 'auto', 'keyword', 'markdown', 'numbered' or 'none'.
  function chooseHeads(cands, rule) {
    if (rule === 'none') return { rule: 'none', heads: [] };
    const kw = cands.filter((c) => c.type === 'keyword' || c.type === 'part');
    const kwChapters = kw.filter((c) => c.kind !== 'part' && c.kind !== 'extra');
    const md = cands.filter((c) => c.md);
    const nums = cands.filter((c) => c.type === 'numbered');
    const numsOk = nums.length >= 2 && isSequence(nums.map((c) => c.number));
    if (rule === 'markdown' || (rule === 'auto' && md.length >= 2 && md.length >= kwChapters.filter((c) => !c.md).length))
      return { rule: 'markdown', heads: markdownHeads(md) };
    if (rule === 'keyword' || (rule === 'auto' && (kwChapters.length || kw.filter((c) => c.kind === 'part').length >= 2)))
      return { rule: 'keyword', heads: byLine(kw.concat(rule === 'auto' && numsOk ? nums : [])) };
    if (rule === 'numbered' || (rule === 'auto' && numsOk))
      return { rule: 'numbered', heads: byLine(nums.concat(kw.filter((c) => c.kind === 'extra' || c.kind === 'part'))) };
    return { rule: 'none', heads: [] };
  }

  // Three or more headings in a row with almost no text between them are a table of contents.
  function dropContents(heads, lines) {
    const n = heads.length;
    const short = heads.map((h, i) => i + 1 < n && countWords(lines.slice(h.line + 1, heads[i + 1].line).join(' ')) < 15);
    const keep = heads.map(() => true);
    for (let i = 0; i < n;) {
      if (!short[i]) { i++; continue; }
      let j = i;
      while (j < n && short[j]) j++;
      if (j - i >= 3) for (let k = i; k < j; k++) keep[k] = false;
      i = j;
    }
    // A part heading stays when the chapter heading after it stays.
    for (let i = 0; i < n; i++) {
      if (heads[i].kind !== 'part') continue;
      let j = i + 1;
      while (j < n && heads[j].kind === 'part') j++;
      keep[i] = j >= n || keep[j];
    }
    return heads.filter((h, i) => keep[i]);
  }

  function tidyHeads(heads) {
    const isChapter = (h) => h.kind !== 'part' && h.kind !== 'extra';
    const first = heads.findIndex(isChapter);
    // Dedications and contents pages before the first chapter belong to the front matter.
    if (first > 0) heads = heads.filter((h, i) => i >= first || h.kind !== 'extra');
    const parts = heads.filter((h) => h.kind === 'part');
    const others = heads.filter((h) => h.kind !== 'part');
    if (others.length) {
      // One part heading above every chapter is usually the book's own title.
      if (parts.length === 1 && parts[0].line < others[0].line) heads = others;
      return heads;
    }
    if (parts.length >= 2) return parts.map((h) => Object.assign({}, h, { asChapter: true }));
    return [];
  }

  // "Chapter 3" followed by "The Fire" on its own line: the second line is the title.
  function takeTitleLine(lines, head, endLine, an) {
    if (head.title) return;
    let j = head.line + 1;
    while (j < endLine && !lines[j].trim()) j++;
    if (j >= endLine || j - head.line > 4) return;
    const t = lines[j].trim();
    if (isBreak(t) || !isTitleLike(stripDecor(t))) return;
    let k = j + 1;
    if (lineMode(an)) {
      while (k < endLine && !lines[k].trim()) k++;
      if (k >= endLine) return;
    } else if (k < endLine && lines[k].trim()) return;
    head.title = cleanTitle(stripDecor(t));
    head.titleLine = j;
  }

  /* ---------- Paragraphs and scenes ---------- */

  function tidyBreaks(paras) {
    const out = [];
    for (const p of paras) {
      if (p === BREAK && (!out.length || out[out.length - 1] === BREAK)) continue;
      out.push(p);
    }
    while (out.length && out[out.length - 1] === BREAK) out.pop();
    return out;
  }

  function toParagraphs(lines, an, brk) {
    const out = [];
    let buf = [], blankRun = 0;
    const joiner = an.format === 'wrapped' ? ' ' : '\n';
    const flush = () => {
      if (buf.length) out.push(buf.map((l) => l.trim()).join(joiner));
      buf = [];
    };
    for (const raw of lines) {
      const t = raw.trim();
      if (!t) { blankRun++; continue; }
      if (blankRun) {
        flush();
        if (brk.kind === 'blank' && blankRun >= brk.min) out.push(BREAK);
        blankRun = 0;
      }
      if (isBreak(t)) { flush(); out.push(BREAK); continue; }
      if (an.format === 'line') { out.push(t); continue; }
      if (an.format === 'wrapped' && buf.length && /^(?: {2,}|\t)/.test(raw)) flush();
      buf.push(raw);
    }
    flush();
    return tidyBreaks(out);
  }

  function splitParagraphs(text) {
    return String(text).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  }

  function firstWords(body) {
    const flat = (body[0] || '').replace(/\s+/g, ' ').trim();
    return flat.length > 90 ? flat.slice(0, 88).replace(/\s+\S*$/, '') + '…' : flat;
  }

  // Word count, scene count and opening words of a chapter's stored text.
  function chapterStats(text) {
    const paras = splitParagraphs(text);
    const body = paras.filter((p) => p !== BREAK);
    const words = countWords(body.join('\n'));
    return { words, scenes: words ? paras.filter((p) => p === BREAK).length + 1 : 0, firstLine: firstWords(body) };
  }

  function makeChapter(head, paras, part, raw) {
    const tidy = tidyBreaks(paras);
    const text = tidy.join('\n\n');
    const ch = {
      kind: head.kind || 'chapter',
      number: head.number != null ? head.number : null,
      name: head.kind === 'extra' || head.kind === 'part' ? (head.name || '') : '',
      title: head.title || '',
      part: part ? { name: part.name, title: part.title } : null,
      raw: raw || '',
      text
    };
    ch.label = labelFor(ch);
    return Object.assign(ch, chapterStats(text));
  }

  /* ---------- One file ---------- */

  // Splits one manuscript's text. Returns the layout found, the rule used, the text before the
  // first chapter (front), and the chapters.
  function parseText(input, opts) {
    const rule = (opts && opts.rule) || 'auto';
    const lines = normalise(input).split('\n');
    const an = analyse(lines);
    const picked = chooseHeads(findHeadings(lines, an), rule);
    const heads = tidyHeads(dropContents(picked.heads, lines));
    for (let h = 0; h < heads.length; h++)
      takeTitleLine(lines, heads[h], h + 1 < heads.length ? heads[h + 1].line : lines.length, an);
    const brk = detectBreaks(lines, an);
    const frontParas = toParagraphs(lines.slice(0, heads.length ? heads[0].line : lines.length), an, brk);
    const chapters = [];
    let part = null, pending = [];
    for (let h = 0; h < heads.length; h++) {
      const head = heads[h];
      const start = (head.titleLine != null ? head.titleLine : head.line) + 1;
      const end = h + 1 < heads.length ? heads[h + 1].line : lines.length;
      const paras = toParagraphs(lines.slice(start, end), an, brk);
      const raw = lines.slice(head.line, start).map((l) => l.trim()).filter(Boolean).join('\n\n');
      if (head.kind === 'part' && !head.asChapter) {
        part = { name: head.name, title: head.title || '' };
        if (paras.length) pending = pending.concat(paras, [BREAK]);
        continue;
      }
      chapters.push(makeChapter(head, pending.concat(paras), head.asChapter ? null : part, raw));
      pending = [];
    }
    // A part heading at the very end with text under it but no chapters becomes a chapter itself.
    if (tidyBreaks(pending).length)
      chapters.push(makeChapter({ kind: 'part', name: part.name, title: part.title }, pending, null, ''));
    const frontBody = frontParas.filter((p) => p !== BREAK);
    return {
      format: an.format,
      rule: chapters.length ? picked.rule : 'none',
      breaks: brk.kind,
      front: {
        paras: frontParas,
        words: countWords(frontBody.join('\n')),
        prose: frontBody.reduce((a, p) => { const w = countWords(p); return a + (w >= 12 ? w : 0); }, 0)
      },
      chapters
    };
  }

  /* ---------- A whole book ---------- */

  const SPECIAL_ANYWHERE_RE = /\b(prologue|epilogue|interlude|afterword|foreword|preface|introduction|coda|postscript)\b/i;

  // What a chapter file's name says about it: "Chapter 03 - The Fire.txt", "00 Prologue.txt", "12.txt".
  function chapterNameInfo(name) {
    const clean = cleanFileName(name);
    const kw = matchKeyword(clean);
    if (kw) return kw;
    let m = /\b(?:chapter|chap|ch)\.?\s*(\d{1,4}|[ivxlc]{1,7}\b|[a-z]+(?:-[a-z]+)?)\s*[-–—:.,)]*\s*(.*)$/i.exec(clean);
    if (m && parseNumber(m[1]) != null) return { kind: 'chapter', number: parseNumber(m[1]), title: cleanTitle(m[2]) };
    m = SPECIAL_ANYWHERE_RE.exec(clean);
    if (m) return { kind: m[1].toLowerCase(), number: null, title: '' };
    if (/^\d{1,4}$/.test(clean)) return { kind: 'chapter', number: parseInt(clean, 10), title: '' };
    const info = nameInfo(name);
    return { kind: 'chapter', number: info.number, title: info.title };
  }

  function cachedParse(file, rule) {
    if (!file._parsed) Object.defineProperty(file, '_parsed', { value: {}, enumerable: false, writable: true });
    if (!file._parsed[rule]) file._parsed[rule] = parseText(file.text, { rule });
    return file._parsed[rule];
  }

  // A file with no headings at all comes in as one chapter, named from the file or its first line.
  function chapterFromFile(f, p) {
    let paras = p.front.paras;
    const info = chapterNameInfo(f.name);
    let title = info.title || '', raw = '';
    if (paras.length > 1 && paras[0] !== BREAK && isTitleLike(paras[0])) {
      raw = paras[0];
      title = cleanTitle(paras[0]);
      paras = paras.slice(1);
    }
    return makeChapter({ kind: info.kind, number: info.number, name: info.name, title }, paras, null, raw);
  }

  const RULE_NOTES = {
    keyword: 'Chapters were found from headings such as “Chapter 3” or “Prologue”.',
    markdown: 'Chapters were found from # headings.',
    numbered: 'Chapters were found from numbered lines.',
    files: 'Each file without headings is one chapter.',
    none: 'No chapter headings were found.'
  };

  // Builds one book from its files (already in reading order).
  // opts.rule: how to find chapters; opts.keepFront: 'auto' | 'keep' | 'drop' for text before the first chapter.
  function buildBook(files, opts) {
    const rule = (opts && opts.rule) || 'auto';
    const keepFront = (opts && opts.keepFront) || 'auto';
    const chapters = [], warnings = [], rules = [];
    let frontWords = 0, frontKept = false;
    for (const f of files) {
      const p = cachedParse(f, rule);
      if (f.encoding === 'Windows-1252')
        warnings.push('“' + f.name + '” was saved in an older Windows format. Check that quotes and accented letters look right.');
      if (!p.chapters.length) {
        const r = files.length > 1 ? 'files' : 'none';
        if (!rules.includes(r)) rules.push(r);
        if (files.length === 1 && p.front.words > 0)
          warnings.push('No chapter headings found, so the whole file came in as one chapter. If it has headings, try a different “Find chapters by” setting.');
        chapters.push(chapterFromFile(f, p));
        continue;
      }
      if (!rules.includes(p.rule)) rules.push(p.rule);
      const copies = p.chapters.map((c) => Object.assign({}, c, { part: c.part ? Object.assign({}, c.part) : null }));
      if (p.front.words) {
        frontWords += p.front.words;
        if (keepFront === 'keep' || (keepFront === 'auto' && p.front.prose >= 300)) {
          frontKept = true;
          if (copies.length === 1) {
            const c = copies[0];
            copies[0] = makeChapter(c, p.front.paras.concat([BREAK], splitParagraphs(c.text)), c.part, c.raw);
          } else {
            copies.unshift(makeChapter({ kind: 'opening' }, p.front.paras, null, ''));
          }
        }
      }
      chapters.push.apply(chapters, copies);
    }

    // Chapter numbers that repeat or skip (numbering that starts again at 1, as in a new part, is fine).
    const numbered = chapters.filter((c) => c.kind === 'chapter' && c.number != null);
    const numberNotes = [];
    for (let i = 1; i < numbered.length && numberNotes.length < 3; i++) {
      const a = numbered[i - 1].number, b = numbered[i].number;
      if (b === a) numberNotes.push('Chapter ' + b + ' appears twice.');
      else if (b !== a + 1 && b !== 1) numberNotes.push('Chapter numbers jump from ' + a + ' to ' + b + '.');
    }
    warnings.push.apply(warnings, numberNotes);
    for (const c of chapters) {
      if (c.words > 25000) {
        warnings.push(c.label + ' is ' + c.words.toLocaleString('en-US') + ' words long. If it should be several chapters, try a different “Find chapters by” setting.');
        break;
      }
    }
    return {
      chapters,
      warnings,
      ruleNote: rules.map((r) => RULE_NOTES[r]).join(' '),
      frontWords,
      frontKept,
      words: chapters.reduce((a, c) => a + c.words, 0),
      scenes: chapters.reduce((a, c) => a + c.scenes, 0)
    };
  }

  /* ---------- Grouping files into books ---------- */

  function naturalCompare(a, b) {
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  }

  function pathOf(f) {
    return String(f.path || f.name);
  }

  function folderOf(f) {
    const parts = pathOf(f).split('/');
    return parts.length > 1 ? parts.slice(0, -1).join('/') : '';
  }

  function commonTitle(files) {
    const names = files.map((f) => cleanFileName(f.name));
    let p = names[0] || '';
    for (const n of names) {
      let i = 0;
      while (i < p.length && i < n.length && p[i].toLowerCase() === n[i].toLowerCase()) i++;
      p = p.slice(0, i);
    }
    const tail = /(?:\b(?:chapter|chap|ch|part)\b|[\s\d._:–—-])+$/i;
    // "Book 2 ch 1", "Book 2 ch 2"…: keep the book number before trimming the chapter part away.
    if (/^(?:book|vol\.?|volume)\s*#?\s*\d/i.test(p)) {
      const info = nameInfo(p);
      if (info.number != null) {
        const rest = info.title.replace(tail, '').trim();
        return { number: info.number, title: rest.length >= 3 ? nameInfo(rest).title : '' };
      }
    }
    p = p.replace(tail, '').trim();
    return p.length >= 3 ? nameInfo(p) : { title: '', number: null };
  }

  // Files from one book share a name apart from their chapter numbers: "Ember Road ch 3".
  function bookKey(name) {
    const clean = cleanFileName(name);
    const bm = /^(?:book|vol\.?|volume)\s*#?\s*(\d{1,3}|[a-z]+)\b/i.exec(clean);
    if (bm && parseNumber(bm[1]) != null) return 'book ' + parseNumber(bm[1]);
    return clean.toLowerCase()
      .replace(/\b(?:chapter|chap|ch|part|pt|prologue|epilogue|interlude|scene)\b/g, ' ')
      .replace(/[\d\s._:()\[\]#–—-]+/g, ' ')
      .trim();
  }

  const FRONT_KINDS = new Set(['foreword', 'preface', 'introduction', 'prologue']);

  // Chapter files in reading order: by chapter number when every file has a different one,
  // otherwise by name (with 2 before 10).
  function sortChapterFiles(list) {
    const natural = list.slice().sort((a, b) => naturalCompare(pathOf(a), pathOf(b)));
    const keys = new Map(natural.map((f) => {
      let { kind, number } = chapterNameInfo(f.name);
      if (number == null && kind === 'chapter') {
        const first = cachedParse(f, 'auto').chapters[0];
        if (first) { kind = first.kind; number = first.number; }
      }
      const rank = FRONT_KINDS.has(kind) ? 0 : kind === 'chapter' || kind === 'part' ? 1 : 2;
      return [f, { rank, number }];
    }));
    const mid = natural.filter((f) => keys.get(f).rank === 1).map((f) => keys.get(f).number);
    if (mid.some((n) => n == null) || new Set(mid).size !== mid.length) return natural;
    return natural.slice().sort((a, b) => {
      const ka = keys.get(a), kb = keys.get(b);
      return ka.rank - kb.rank || (ka.number || 0) - (kb.number || 0) || naturalCompare(pathOf(a), pathOf(b));
    });
  }

  function chapterLike(f) {
    const p = cachedParse(f, 'auto');
    return p.chapters.length <= 1 && countWords(f.text) < 25000;
  }

  function bookFrom(list, info) {
    const number = info.number != null ? info.number : null;
    return { title: info.title || (number != null ? 'Book ' + number : 'New book'), number, files: list };
  }

  // A file that is plainly a whole book: plenty of chapters and novel length.
  function wholeBook(f) {
    return cachedParse(f, 'auto').chapters.filter((c) => c.kind === 'chapter').length >= 5 && countWords(f.text) >= 40000;
  }

  // One manuscript saved across several files ("Ember Road 1-10", "Ember Road 11-20"): the files
  // share a name apart from their numbers, and each file's chapters carry on from the last file's.
  function carriesOn(list) {
    if (new Set(list.map((f) => bookKey(f.name))).size > 1) return false;
    const runs = [];
    for (const f of list) {
      const nums = cachedParse(f, 'auto').chapters.filter((c) => c.kind === 'chapter' && c.number != null).map((c) => c.number);
      if (nums.length) runs.push(nums);
      else if (!chapterLike(f)) return false;
    }
    if (runs.length < 2) return false;
    for (let i = 1; i < runs.length; i++) if (runs[i][0] !== runs[i - 1][runs[i - 1].length - 1] + 1) return false;
    return true;
  }

  // Groups files into books. mode: 'auto'; 'books' (each file is a whole book); 'chapters'
  // (each file is a chapter, one book per folder); 'single' (everything is one book).
  function planImport(files, mode) {
    mode = mode || 'auto';
    const sorted = files.slice().sort((a, b) => naturalCompare(pathOf(a), pathOf(b)));
    if (!sorted.length) return [];
    if (mode === 'single') {
      const folders = new Set(sorted.map(folderOf));
      const only = folders.size === 1 ? [...folders][0] : '';
      return [bookFrom(sortChapterFiles(sorted), only ? nameInfo(only.split('/').pop()) : commonTitle(sorted))];
    }
    const groups = new Map();
    for (const f of sorted) {
      const folder = folderOf(f);
      if (!groups.has(folder)) groups.set(folder, []);
      groups.get(folder).push(f);
    }
    const plan = [];
    for (const [folder, all] of groups) {
      let list = all, asChapters;
      if (list.length === 1 || mode === 'books') asChapters = false;
      else if (mode === 'chapters') asChapters = true;
      else if (carriesOn(sortChapterFiles(list))) asChapters = true;
      else {
        // Whole books sitting among chapter files go off on their own.
        const whole = list.filter(wholeBook);
        if (whole.length && whole.length < list.length) {
          for (const f of whole) plan.push(bookFrom([f], nameInfo(f.name)));
          list = list.filter((f) => !whole.includes(f));
        }
        asChapters = list.length > 1 && list.filter(chapterLike).length >= list.length * 0.7;
      }
      if (!asChapters) {
        for (const f of list) plan.push(bookFrom([f], nameInfo(f.name)));
        continue;
      }
      const clusters = new Map();
      for (const f of list) {
        const k = bookKey(f.name);
        if (!clusters.has(k)) clusters.set(k, []);
        clusters.get(k).push(f);
      }
      // A file of several chapters whose name matches no other file is a book of its own.
      if (mode === 'auto') {
        for (const [k, g] of clusters) {
          if (clusters.size > 1 && g.length === 1 && !chapterLike(g[0])) {
            plan.push(bookFrom(g, nameInfo(g[0].name)));
            clusters.delete(k);
          }
        }
        const left = [...clusters.values()].flat();
        if (left.length !== list.length) list = left;
      }
      const byName = [...clusters.values()];
      if (byName.length > 1 && byName.every((g) => g.length >= 2)) {
        for (const g of byName) plan.push(bookFrom(sortChapterFiles(g), commonTitle(g)));
      } else {
        // Named after its folder, unless the folder also held other books: then after the files.
        let info = list === all && folder ? nameInfo(folder.split('/').pop()) : commonTitle(list);
        if (!info.title && info.number == null && folder) info = nameInfo(folder.split('/').pop());
        plan.push(bookFrom(sortChapterFiles(list), info));
      }
    }
    return plan;
  }

  /* ---------- Names ---------- */

  // Capitalised words that are never names, however often they turn up mid-sentence (as they do
  // after dialogue: "Wait," She said). Words are compared as written, after nameToken.
  const NAME_STOP = new Set(('I’m I’ll I’ve I’d I\'m I\'ll I\'ve I\'d Mr Mrs Ms Miss Dr Sir Madam Lord Lady King Queen Prince ' +
    'Princess Captain Master Mistress Father Mother God Gods Oh Ah Yes No Okay Hey Well Chapter Prologue Epilogue Part ' +
    'Book Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August ' +
    'September October November December ' +
    // pronouns and the like
    'She He It They We You Me Us Him Her Hers His Its Our Ours Their Theirs Them My Mine Your Yours Myself Yourself ' +
    'Herself Himself Itself Ourselves Themselves Yourselves One Someone Somebody Something Anyone Anybody Anything ' +
    'Everyone Everybody Everything Nobody Nothing None No-one Whoever Whatever ' +
    // little words that start sentences and dialogue
    'The An And But Or Nor So Yet For If Then Than Now Here There This That These Those What Who Whom Whose Which Why ' +
    'How When Where While Though Although Because Since Until Unless After Before Once Still Just Even Also Only Maybe ' +
    'Perhaps Not Never Always Again Too Very Really Please Thanks Thank Sorry Hello Hi Bye Goodbye Good Great Fine Sure ' +
    'Right Wait Stop Look Listen Come Go Let Get Don’t Don\'t Can’t Can\'t Won’t Won\'t Didn’t Didn\'t Isn’t Isn\'t ' +
    'It’s It\'s That’s That\'s What’s What\'s There’s There\'s Let’s Let\'s All Both Each Every Some Any Many Much Most ' +
    'More Few Such Another Other Same With Without From Into Onto Upon About Above Below Under Over Through Across Around ' +
    'Behind Between Beyond During Inside Outside Toward Towards Within At By In On Of To Up As Is Was Be ' +
    // exclamations, and what people call each other
    'Oops Ugh Huh Um Uh Hmm Mmm Wow Whoa Ow Ouch Ha Haha Aha Damn Hell Alright Ok Mister Missus Mom Mum Dad Mommy Mummy ' +
    'Daddy Mama Papa Ma Pa Grandma Grandpa Granny Sis Bro Kid Boy Girl Man Woman Lad Lass Dear Darling Honey Sweetie ' +
    'Brother Sister Son Daughter Uncle Aunt Auntie Cousin Friend Buddy Boss Sire Majesty Highness Lordship Ladyship').split(' '));
  const SPEECH = 'said|says|asked|asks|replied|whispered|shouted|muttered|called|answered|cried|snapped|added|murmured|' +
    'yelled|laughed|growled|hissed|sighed|told|began|continued|demanded|admitted|insisted|offered|agreed|warned|breathed';
  const SPEAKER_RES = [
    new RegExp('[,!?…—–-][”"’]\\s*(?:' + SPEECH + ')\\s+(\\p{Lu}[\\p{L}’\'-]+)', 'gu'),
    new RegExp('[,!?…—–-][”"’]\\s*(\\p{Lu}[\\p{L}’\'-]+)\\s+(?:' + SPEECH + ')(?!\\p{L})', 'gu')
  ];

  function nameToken(w) {
    return w.replace(/['’]s$/u, '').replace(/-\p{Ll}.*$/u, '').replace(/['’\-]+$/u, '');
  }

  // Capitalised words that keep turning up mid-sentence across a book's chapters. These are
  // guesses: characters and places mixed together, with ordinary capitalised words filtered out.
  // texts: one string per chapter. Returns [{ name, mentions, chapters, first, speaks }].
  function spotNames(texts, opts) {
    const limit = (opts && opts.limit) || 60;
    const stats = new Map();
    const lower = new Map();
    texts.forEach((text, ci) => {
      for (const para of splitParagraphs(text)) {
        if (para === BREAK) continue;
        const re = /\p{L}[\p{L}'’\-]*/gu;
        let m;
        while ((m = re.exec(para))) {
          const w = nameToken(m[0]);
          if (w.length < 2) continue;
          if (w[0] === w[0].toLowerCase()) {
            const k = w.toLowerCase();
            lower.set(k, (lower.get(k) || 0) + 1);
            continue;
          }
          if (w === w.toUpperCase() || /^\p{Lu}{2,}s$/u.test(w)) continue; // shouting, and IDs
          let i = m.index - 1;
          while (i >= 0 && /[\s"“”'‘’(\[]/u.test(para[i])) i--;
          const sentenceStart = i < 0 || /[.!?…:;—–]/.test(para[i]);
          let s = stats.get(w);
          if (!s) { s = { mentions: 0, mid: 0, chapters: new Set(), first: ci, speaks: 0 }; stats.set(w, s); }
          s.mentions++;
          if (!sentenceStart) s.mid++;
          s.chapters.add(ci);
        }
        for (const sre of SPEAKER_RES) {
          sre.lastIndex = 0;
          let mm;
          while ((mm = sre.exec(para))) {
            const s = stats.get(nameToken(mm[1]));
            if (s) s.speaks++;
          }
        }
      }
    });
    const out = [];
    for (const [name, s] of stats) {
      if (NAME_STOP.has(name) || s.mid < 2) continue;
      const lc = lower.get(name.toLowerCase()) || 0;
      if (lc > s.mentions * 0.1 && s.speaks < 2) continue;
      out.push({ name, mentions: s.mentions, chapters: s.chapters.size, first: s.first, speaks: s.speaks });
    }
    out.sort((a, b) => b.mentions - a.mentions || a.name.localeCompare(b.name));
    return out.slice(0, limit);
  }

  return {
    BREAK, decode, normalise, analyse, countWords, parseNumber, titleCase, nameInfo, labelFor, isBreak, isTitleLike,
    matchKeyword, chapterNameInfo, parseText, buildBook, planImport, naturalCompare, splitParagraphs,
    chapterStats, spotNames
  };
});
