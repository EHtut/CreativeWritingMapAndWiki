/*
  Writing Planning Tool: the wiki, worked out.

  Plain functions for wiki pages that neither save nor draw anything, so the page (window.Wiki),
  the server and the tests in app/tests (through require()) all use the same code: the
  categories, reading the light formatting of a page's text, links between pages, finding a
  page's names in the chapters, the world timeline, and a few words on what an edit changed.

  A page's text is plain text with a little formatting:
    a blank line between paragraphs     ## A heading    ### A smaller heading
    - a list item                       *italics*       **bold**
    [[Mira Vale]] links to the page called Mira Vale, or with Mira Vale among its other names;
    [[Mira Vale|Mira]] links to the same page but shows "Mira".
    [[Mira Vale#Powers]] links to that section of her page (its heading, or Personality, Powers,
    Relationships, Timeline…), and [[#Powers]] to a section of the same page.
  The same links work in facts, relationships, the timeline and a page's other sections.
*/
'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Wiki = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // The categories, in the order the wiki lists them. facts are the ones a new page starts
  // with (empty, to fill in or remove). The folder in library/wiki is the name.
  const CATEGORIES = [
    { id: 'people', name: 'People', one: 'person', facts: ['Born', 'Race', 'Status', 'Eyes', 'Hair', 'Magic', 'Faction'], sections: ['personality', 'powers'] },
    { id: 'races', name: 'Races', one: 'race', facts: ['Homeland', 'Lifespan', 'Looks', 'Known for'] },
    { id: 'places', name: 'Places', one: 'place', facts: ['Region', 'Ruled by', 'Population', 'Known for'] },
    { id: 'magic', name: 'Magic', one: 'kind of magic', facts: ['Source', 'Cost', 'Limits', 'Who can use it'] },
    { id: 'factions', name: 'Factions', one: 'faction', facts: ['Leader', 'Founded', 'Based in', 'Wants'] },
    { id: 'items', name: 'Items', one: 'item', facts: ['Owner', 'Made by', 'What it does'] },
    { id: 'events', name: 'Events', one: 'event', facts: ['When', 'Where', 'Who was there', 'Outcome'] },
    { id: 'cultures', name: 'Cultures', one: 'culture', facts: ['Homeland', 'Language', 'Beliefs'] },
    { id: 'lore', name: 'Lore', one: 'piece of lore', facts: [] }
  ];
  const CATEGORY_IDS = CATEGORIES.map((c) => c.id);
  const category = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];

  // Sections a page can have besides its text, each written in the same formatting and shown
  // under its own heading after the text. A category's sections (People: both) are offered when
  // its pages are edited; any page can have them. id is the page's field.
  const SECTIONS = [
    { id: 'personality', name: 'Personality', hint: 'How they think, act and talk: their temper, habits, what they want and what they fear.' },
    { id: 'powers', name: 'Powers', hint: 'What they can do: magic, skills and gifts, and what each one costs or can’t do.' }
  ];

  // How names are compared: case, curly apostrophes and extra spaces don't matter.
  const norm = (s) => String(s == null ? '' : s).normalize('NFC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
  // "Oren (captain)" is also known as plain "Oren".
  const stripQualifier = (s) => String(s).replace(/\s*\([^()]*\)\s*$/, '').trim();
  // A section's name as it goes in an address: "Early life" is "early-life".
  const slug = (s) => norm(s).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'section';
  // A link's target in its two parts: "Mira Vale#Powers" is the page Mira Vale and its section
  // Powers. name is '' for a section of the same page; section is '' for the whole page.
  function splitLink(target) {
    const s = String(target), at = s.indexOf('#');
    return at < 0 ? { name: s.trim(), section: '' } : { name: s.slice(0, at).trim(), section: s.slice(at + 1).trim() };
  }

  /* ---------- Formatting ---------- */

  const LINK = '\\[\\[([^\\[\\]|\\n]+?)(?:\\|([^\\[\\]\\n]+?))?\\]\\]';
  const EMPHASIS = '|\\*\\*(?=\\S)([^\\n]*?\\S)\\*\\*|\\*(?=[^\\s*])([^\\n*]*?[^\\s*])\\*';

  // One line of text as a list of pieces: { type: 'text', text }, { type: 'link', target, text },
  // and { type: 'strong' | 'em', kids } (whose kids are text and links).
  function parseInline(text, linksOnly) {
    const re = new RegExp(LINK + (linksOnly ? '' : EMPHASIS), 'g');
    const s = String(text == null ? '' : text);
    const out = [];
    const addText = (t) => {
      if (!t) return;
      const last = out[out.length - 1];
      if (last && last.type === 'text') last.text += t;
      else out.push({ type: 'text', text: t });
    };
    let at = 0, m;
    while ((m = re.exec(s))) {
      addText(s.slice(at, m.index));
      if (m[1] !== undefined) {
        const target = m[1].trim();
        const shown = m[2] !== undefined ? m[2].trim() : '';
        const to = splitLink(target);
        if (target) out.push({ type: 'link', target, text: shown || (to.section ? (to.name ? to.name + ' § ' : '') + to.section : target) });
        else addText(m[0]);
      } else if (m[3] !== undefined) {
        out.push({ type: 'strong', kids: parseInline(m[3], true) });
      } else {
        out.push({ type: 'em', kids: parseInline(m[4], true) });
      }
      at = re.lastIndex;
    }
    addText(s.slice(at));
    return out;
  }

  // A page's text as blocks: { type: 'h', level: 2 | 3, inline }, { type: 'p', lines: [inline] }
  // and { type: 'ul', items: [inline] }.
  function parseBody(text) {
    const blocks = [];
    let para = null, list = null;
    for (const raw of String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n')) {
      const line = raw.trim();
      if (!line) {
        para = list = null;
        continue;
      }
      const hm = /^(#{1,3})\s+(.+)$/.exec(line);
      if (hm) {
        para = list = null;
        blocks.push({ type: 'h', level: hm[1].length === 3 ? 3 : 2, inline: parseInline(hm[2].trim()) });
        continue;
      }
      const lm = /^[-*•]\s+(.+)$/.exec(line);
      if (lm) {
        para = null;
        if (!list) blocks.push((list = { type: 'ul', items: [] }));
        list.items.push(parseInline(lm[1].trim()));
        continue;
      }
      list = null;
      if (!para) blocks.push((para = { type: 'p', lines: [] }));
      para.lines.push(parseInline(line));
    }
    return blocks;
  }

  function inlineText(nodes) {
    return nodes.map((n) => (n.type === 'text' || n.type === 'link' ? n.text : inlineText(n.kids))).join('');
  }

  // The text without its formatting.
  function plain(text) {
    return parseBody(text).map((b) =>
      b.type === 'h' ? inlineText(b.inline) : b.type === 'ul' ? b.items.map(inlineText).join('; ') : b.lines.map(inlineText).join(' ')
    ).join('\n\n');
  }

  // The start of a page's first paragraph, for lists of pages.
  function lead(page, max) {
    const first = parseBody(page.body).find((b) => b.type === 'p');
    const t = first ? first.lines.map(inlineText).join(' ') : '';
    return max && t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
  }

  /* ---------- Links between pages ---------- */

  // Every name that leads to a page: titles first, then other names, then titles without their
  // bracketed part. When two pages share a name, the first one has it.
  function nameIndex(pages) {
    const index = new Map();
    const add = (name, page) => {
      const k = norm(name);
      if (k && !index.has(k)) index.set(k, page);
    };
    for (const p of pages) add(p.title, p);
    for (const p of pages) for (const a of p.aliases || []) add(a, p);
    for (const p of pages) add(stripQualifier(p.title), p);
    return index;
  }

  // The page a link's target leads to (a page whose name has a # in it, or the page before the
  // #), or null.
  const resolve = (index, name) => index.get(norm(name)) || (String(name).includes('#') && index.get(norm(splitLink(name).name))) || null;

  function walkBlocks(blocks, visit) {
    const walk = (nodes) => {
      for (const n of nodes) {
        if (n.kids) walk(n.kids);
        else visit(n);
      }
    };
    for (const b of blocks) {
      if (b.type === 'h') walk(b.inline);
      else if (b.type === 'ul') b.items.forEach(walk);
      else b.lines.forEach(walk);
    }
  }

  // The names a page links to: its [[links]] anywhere on the page, and its relationships.
  function linkTargets(page) {
    const out = [];
    const visit = (n) => { if (n.type === 'link') out.push(n.target); };
    walkBlocks(parseBody(page.body), visit);
    for (const sec of SECTIONS) walkBlocks(parseBody(page[sec.id]), visit);
    walkBlocks(parseBody(page.pencil), visit);
    const line = (t) => walkBlocks([{ type: 'h', inline: parseInline(t) }], visit);
    for (const f of page.facts || []) line(f.value);
    for (const r of page.relations || []) {
      out.push(r.to);
      line(r.what);
    }
    for (const t of page.timeline || []) line(t.what);
    return out;
  }

  // The other pages that link to this one.
  function backlinks(pages, page, index) {
    index = index || nameIndex(pages);
    return pages.filter((p) => p.id !== page.id && linkTargets(p).some((t) => {
      const q = resolve(index, t);
      return q && q.id === page.id;
    }));
  }

  // Pages whose title or other names contain what was typed: whole matches first, then names
  // that start with it, then the rest; titles before other names.
  function findPages(pages, query) {
    const q = norm(query);
    if (!q) return [];
    const scored = [];
    for (const p of pages) {
      let best = 9;
      [p.title].concat(p.aliases || []).forEach((name, i) => {
        const n = norm(name);
        const at = n.indexOf(q);
        if (at < 0) return;
        const score = (n === q ? 0 : at === 0 ? 2 : 4) + (i ? 1 : 0);
        if (score < best) best = score;
      });
      if (best < 9) scored.push({ p, best });
    }
    return scored.sort((a, b) => a.best - b.best || a.p.title.localeCompare(b.p.title)).map((x) => x.p);
  }

  /* ---------- A page's names in the chapters ---------- */

  // The names to look for in the chapters: the title (without a bracketed part) and the other
  // names, longest first.
  function nameForms(page) {
    const seen = new Set(), out = [];
    for (const n of [page.title].concat(page.aliases || [])) {
      const s = stripQualifier(String(n || '')).replace(/\s+/g, ' ');
      const k = norm(s);
      if (s.length < 2 || seen.has(k)) continue;
      seen.add(k);
      out.push(s);
    }
    return out.sort((a, b) => b.length - a.length);
  }

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const looseName = (s) => escapeRe(s.normalize('NFC')).replace(/['’‘]/g, "['’‘]").replace(/ /g, '\\s+');

  // Finds the names as whole words, with their capitals as written ("Mira" but not "mirage" or
  // "mira"), a straight or curly apostrophe, and a capital or small "The" in front of a name
  // that starts with one ("the Burning of Thornwick"). Null when there's nothing to look for.
  function mentionRegex(names) {
    const alts = names.filter((n) => n && n.length >= 2).map((n) => {
      const m = /^(the|a|an)\s+(.+)$/i.exec(n);
      if (!m) return looseName(n);
      const art = m[1];
      return '[' + art[0].toUpperCase() + art[0].toLowerCase() + ']' + escapeRe(art.slice(1)) + '\\s+' + looseName(m[2]);
    });
    if (!alts.length) return null;
    return new RegExp('(?<![\\p{L}\\p{N}_])(?:' + alts.join('|') + ')(?![\\p{L}\\p{N}_])', 'gu');
  }

  function countMentions(text, re) {
    if (!re || !text) return 0;
    re.lastIndex = 0;
    let n = 0;
    while (re.exec(text)) n++;
    return n;
  }

  // Names the wiki has a page for, for leaving them out of the names spotted in the books: every
  // title and other name, and each word of the names of people (so "Mira" is covered by a page
  // for Mira Vale).
  function coveredNames(pages) {
    const out = new Set();
    for (const p of pages) {
      const names = [p.title, stripQualifier(p.title)].concat(p.aliases || []);
      for (const n of names) {
        out.add(norm(n));
        if (p.category === 'people') for (const w of stripQualifier(n).split(/\s+/)) if (w.length >= 2) out.add(norm(w));
      }
    }
    return out;
  }

  /* ---------- Timelines ---------- */

  // A page's timeline in order of year (rows without a year last, in the order they were written).
  function pageTimeline(page) {
    return (page.timeline || []).map((row, i) => ({ row, i }))
      .sort((a, b) => (a.row.year == null) - (b.row.year == null) || (a.row.year || 0) - (b.row.year || 0) || a.i - b.i)
      .map((x) => x.row);
  }

  // An event's words for telling whether two pages have the same one: no formatting, capitals
  // or punctuation ("Ada’s birth." and "[[Ada]]'s Birth" are the same).
  const eventKey = (what) => norm(inlineText(parseInline(what))).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  // Every page's timeline in one: by year, then by page title, then in each page's own order.
  // The same event on more than one page (the same year and words, and the same time of year,
  // or none given on one of them) is one row: { page, pages, row, i }, where pages are all the
  // pages it's on and page is the first of them. A time of year or a book given on only one of
  // them is kept.
  function worldTimeline(pages) {
    const rows = [];
    for (const p of pages) (p.timeline || []).forEach((row, i) => rows.push({ page: p, row, i }));
    rows.sort((a, b) => (a.row.year == null) - (b.row.year == null) || (a.row.year || 0) - (b.row.year || 0) ||
      a.page.title.localeCompare(b.page.title) || a.i - b.i);
    const out = [], byKey = new Map();
    for (const x of rows) {
      const k = (x.row.year == null ? '' : x.row.year) + '|' + eventKey(x.row.what);
      const when = String(x.row.when || '').trim();
      const same = (byKey.get(k) || []).find((y) => !y.row.when || !when || norm(y.row.when) === norm(when));
      if (same) {
        if (!same.pages.includes(x.page)) same.pages.push(x.page);
        if (!same.row.when && when) same.row = { ...same.row, when };
        if (!same.row.book && x.row.book) same.row = { ...same.row, book: x.row.book };
        continue;
      }
      const y = { page: x.page, pages: [x.page], row: { ...x.row, when }, i: x.i };
      out.push(y);
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(y);
    }
    return out;
  }

  /* ---------- What changed ---------- */

  function listWords(items, max) {
    max = max || items.length;
    const shown = items.slice(0, max);
    if (items.length > max) return shown.join(', ') + ' and ' + (items.length - max) + ' more';
    return shown.length < 2 ? shown.join('') : shown.slice(0, -1).join(', ') + ' and ' + shown[shown.length - 1];
  }

  function factMap(facts) {
    const m = new Map();
    for (const f of facts || []) if (!m.has(norm(f.label))) m.set(norm(f.label), f);
    return m;
  }

  // The names of facts whose value changed, was added or was removed.
  function factChanges(before, after) {
    const A = factMap(before), B = factMap(after), out = [];
    for (const [k, f] of B) {
      const old = A.get(k);
      if ((old ? old.value : '') !== f.value) out.push(f.label);
    }
    for (const [k, f] of A) if (!B.has(k) && f.value) out.push(f.label);
    return out;
  }

  // For each fact named in labels whose value changed (it had one before and has one now):
  // { fact, was, now }. These become the retcon notes kept on a page.
  function findRetcons(before, after, labels) {
    const A = factMap(before), B = factMap(after), out = [], done = new Set();
    for (const label of labels) {
      const k = norm(label);
      const old = A.get(k), cur = B.get(k);
      if (done.has(k) || !old || !cur || !old.value || !cur.value || old.value === cur.value) continue;
      done.add(k);
      out.push({ fact: cur.label, was: old.value, now: cur.value });
    }
    return out;
  }

  // What an edit changed, in a few words ("Eyes retconned, text changed"); '' when nothing did.
  function describeChange(before, after) {
    if (!before) return 'New page';
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const parts = [];
    if (before.title !== after.title) parts.push('renamed from “' + before.title + '”');
    if (before.category !== after.category) parts.push('moved to ' + category(after.category).name);
    if (before.status !== after.status) parts.push(after.status === 'canon' ? 'made canon' : 'pencilled in as a draft');
    const oldErrata = new Set((before.errata || []).map((e) => e.id));
    const newErrata = (after.errata || []).filter((e) => !oldErrata.has(e.id));
    if (newErrata.length) parts.push(listWords(Array.from(new Set(newErrata.map((e) => e.fact.toLowerCase())))) + ' retconned');
    const retconned = new Set(newErrata.map((e) => norm(e.fact)));
    const facts = factChanges(before.facts, after.facts).filter((l) => !retconned.has(norm(l))).map((l) => l.toLowerCase());
    if (facts.length) parts.push((facts.length === 1 ? 'fact changed: ' : 'facts changed: ') + listWords(facts, 3));
    else if (!newErrata.length && !same(before.facts, after.facts)) parts.push('facts rearranged');
    if (before.body !== after.body) parts.push('text changed');
    for (const sec of SECTIONS) if ((before[sec.id] || '') !== (after[sec.id] || '')) parts.push(sec.name.toLowerCase() + ' changed');
    if (before.pencil !== after.pencil) parts.push(after.pencil ? 'pencil notes changed' : 'pencil notes cleared');
    if (!same(before.aliases, after.aliases)) parts.push('other names changed');
    if (!same(before.relations, after.relations)) parts.push('relationships changed');
    if (!same(before.timeline, after.timeline)) parts.push('timeline changed');
    if (before.portrait !== after.portrait) parts.push(!after.portrait ? 'main picture removed' : before.portrait ? 'main picture changed' : 'main picture added');
    const files = (p) => (p.pictures || []).map((x) => x.file);
    const added = files(after).filter((f) => !files(before).includes(f)).length;
    const removed = files(before).filter((f) => !files(after).includes(f)).length;
    if (added) parts.push(added === 1 ? 'picture added' : added + ' pictures added');
    if (removed) parts.push(removed === 1 ? 'picture removed' : removed + ' pictures removed');
    if (!added && !removed && !same(before.pictures, after.pictures)) parts.push('pictures changed');
    const kept = new Set((after.errata || []).map((e) => e.id));
    const dropped = (before.errata || []).filter((e) => !kept.has(e.id)).length;
    if (dropped) parts.push(dropped === 1 ? 'a retcon note removed' : dropped + ' retcon notes removed');
    if (!parts.length) return '';
    const text = parts.length > 3 ? parts.slice(0, 3).join(', ') + ' and more' : parts.join(', ');
    return text[0].toUpperCase() + text.slice(1);
  }

  return {
    CATEGORIES, CATEGORY_IDS, category, SECTIONS, norm, slug, splitLink, parseInline, parseBody, inlineText, plain, lead,
    nameIndex, resolve, linkTargets, backlinks, findPages, nameForms, mentionRegex, countMentions, coveredNames,
    pageTimeline, worldTimeline, listWords, factChanges, findRetcons, describeChange
  };
});
