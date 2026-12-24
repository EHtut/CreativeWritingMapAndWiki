/*
  Writing Planning Tool: the app in the browser.

  The part of the address after # picks the page:
    #/                       the shelf: every book in the library
    #/book/<id>              one book: its chapters and their status, and names that keep turning up
    #/read/<id>/<chapter>    reading a chapter
    #/plan/<id>              planning one book: ideas, scene cards, chapters in progress, and the
                             plot-thread ledger (#/plan/all for the whole series)
    #/import                 bringing in text files: split into chapters here, checked, then saved
    #/wiki                   the wiki's front page: its categories, canon ideas waiting for a page,
                             and names in the books that have no page
    #/wiki/c/<category>      the pages in one category (people, places, magic, …)
    #/wiki/timeline          every page's timeline events together, by year
    #/wiki/page/<id>         a wiki page: its text, facts and retcon notes, pictures, timeline,
                             the chapters it turns up in, and what links to it
    #/wiki/page/<id>/edit    editing it (what's typed is kept in this browser until it's saved)
    #/wiki/page/<id>/history[/<version>]   its earlier versions, and one of them, to bring back
    #/map                    the map, drawn by map-page.js (?shape=<id> or ?pin=<id> shows one;
                             ?pinPage=<page id> gets ready to pin that wiki page)
    #/search?q=<search>      searching everything: the wiki, the chapters and planning, with the
                             retcon check beside it (&show=wiki, chapters or planning shows one
                             part; &retcons=1 includes retconned facts)
    #/backups                making a backup now, where they go, and bringing one back (backups.js,
                             which also has the line about them under every page)
  A page opened from a search has ?find=<search> on the end of its address (and &p= for a
  chapter's paragraph, &item= for a planning item), and the search's words are marked on it.

  Everything is saved by the local server (server.js), which keeps the library as plain files.
  Finding chapters and scenes is done by Parser (parser.js), the ledger is worked out by Plan
  (plan.js), the wiki's formatting, links and timelines by Wiki (wiki.js), and what a search
  finds by Search (search.js); the server and its tests use all four too. The map is inked by
  Atlas (atlas.js), which the server uses as well, and its page is map-page.js. That one and
  backups.js reach this file's helpers through window.App (set up near the end).
*/
'use strict';
(function () {
  const P = window.Parser;
  const view = document.getElementById('view');

  const STATUSES = [
    ['planned', 'Planned'],
    ['draft', 'Draft'],
    ['written', 'Written'],
    ['needs-proofreading', 'Needs proofreading'],
    ['proofread', 'Proofread']
  ];
  const STATUS_NAME = Object.fromEntries(STATUSES);
  // The order of the coloured status bar and its key: finished work first.
  const BAR_ORDER = ['proofread', 'written', 'needs-proofreading', 'draft', 'planned'];

  let library = null;     // the last answer from /api/library: series name and books
  let libraryRoot = '';   // the library folder on this computer
  let renderId = 0;       // goes up with every page drawn, so a slow answer can't draw over a newer page
  let freshPage = false;  // true after moving to another page: the next draw starts at the top

  /* ---------- Small helpers ---------- */

  const BOOL_PROPS = new Set(['checked', 'disabled', 'hidden', 'open', 'required', 'multiple', 'selected']);

  // h('a', { href: '#/', class: 'btn', onclick: fn }, 'text', child, [more children]) makes an element.
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    let value;
    for (const k in props || {}) {
      const v = props[k];
      if (BOOL_PROPS.has(k)) el[k] = !!v;
      else if (v == null || v === false) continue;
      else if (k === 'value') value = v;
      else if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    append(el, kids);
    if (value !== undefined) el.value = value; // after the children, so a <select> has its options
    return el;
  }

  function append(el, kids) {
    for (const k of kids) {
      if (k == null || k === false) continue;
      if (Array.isArray(k)) append(el, k);
      else el.append(k instanceof Node ? k : String(k));
    }
    return el;
  }

  // Empties an element and fills it again (nested lists and nulls are fine, as with h).
  function fillEl(el, ...kids) {
    el.replaceChildren();
    return append(el, kids);
  }

  const ICONS = {
    pen: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
    up: 'M12 19V5M6 11l6-6 6 6',
    down: 'M12 5v14M6 13l6 6 6-6',
    join: 'M5 4h14M12 20V9M7 13l5-5 5 5',
    eye: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    x: 'M6 6l12 12M18 6L6 18',
    plus: 'M12 5v14M5 12h14',
    years: 'M3 12h18M7 8v8M12 6v12M17 9v6'
  };

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  function iconButton(name, label, onclick, props) {
    return h('button', Object.assign({ type: 'button', class: 'icon-btn', 'aria-label': label, title: label, onclick }, props), icon(name));
  }

  const fmt = (n) => Number(n || 0).toLocaleString();
  const plural = (n, one, many) => fmt(n) + ' ' + (n === 1 ? one : many || one + 's');
  const listOf = (items, max) =>
    items.length <= max ? items.join(', ') : items.slice(0, max).join(', ') + ' and ' + (items.length - max) + ' more';
  const hasFiles = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  // "Book 2: Ashfen", or just the title for a book without a number.
  const bookName = (b) => (b.number != null ? 'Book ' + b.number + ': ' : '') + b.title;
  const shorten = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
  const dayText = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  // "12" for Chapter 12; the full label for anything else ("Prologue", "Interlude 2", "Glossary").
  const shortLabel = (c) => (c.kind === 'chapter' && c.number != null ? String(c.number) : c.label);
  const labelCell = (c) => h('td', { class: c.kind === 'chapter' && c.number != null ? 'lbl n' : 'lbl' }, shortLabel(c));

  let toastTimer = 0;
  function toast(message, ms) {
    const t = document.getElementById('toast');
    t.textContent = message;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || 4500);
  }

  // This window, to the server: each change it sends says it came from here, so the map can tell
  // a change made elsewhere (another window, or Claude through the connector) from its own.
  const TAB = Math.random().toString(36).slice(2, 12);

  // Talks to the local server. Throws an Error whose message can be shown as it is (and whose
  // status is the server's answer code).
  async function api(method, url, body, type, headers) {
    const opts = { method, headers: Object.assign({}, headers) };
    if (method !== 'GET') { opts.headers['X-WPT'] = '1'; opts.headers['X-WPT-Tab'] = TAB; }
    if (body !== undefined) {
      opts.headers['Content-Type'] = type || 'application/json';
      opts.body = type ? body : JSON.stringify(body);
    }
    let r;
    try {
      r = await fetch(url, opts);
    } catch {
      throw new Error('The app can’t reach its server. Is the Writing Planning Tool window still open? If you closed it, start the app again.');
    }
    let data = null;
    try { data = await r.json(); } catch { /* an empty or non-JSON answer */ }
    if (!r.ok) throw Object.assign(new Error((data && data.error) || 'The server could not do that (error ' + r.status + ').'), { status: r.status });
    return data;
  }

  function setTitle(t) {
    document.title = t ? t + ' · Writing Planning Tool' : 'Writing Planning Tool';
  }

  function setBrand(series) {
    document.getElementById('brand-name').textContent = series || 'Writing Planning Tool';
  }

  async function loadLibrary() {
    library = await api('GET', '/api/library');
    setBrand(library.series);
    return library;
  }

  // Puts a page on screen. A page you've just moved to starts at the top, focused, so screen
  // readers announce it.
  function paint(...nodes) {
    view.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false && n !== ''));
    if (freshPage) {
      freshPage = false;
      window.scrollTo(0, 0);
      view.focus({ preventScroll: true });
    }
  }

  function failed(rid, e) {
    if (rid !== renderId) return;
    const wiki = location.hash.startsWith('#/wiki');
    paint(
      h('div', { class: 'note note-red' }, e.message),
      h('div', { class: 'row', style: 'margin-top:14px' },
        h('button', { type: 'button', class: 'btn', onclick: () => route() }, 'Try again'),
        wiki ? h('a', { class: 'btn', href: '#/wiki' }, 'Back to the wiki') : h('a', { class: 'btn', href: '#/' }, 'Back to the shelf')));
  }

  /* ---------- Status: tags, the coloured bar, the drop-down ---------- */

  function statusSummary(counts) {
    const parts = BAR_ORDER.filter((s) => counts[s]).map((s) => counts[s] + ' ' + STATUS_NAME[s].toLowerCase());
    return parts.length ? parts.join(' · ') : 'No chapters';
  }

  function statusBar(counts) {
    const bar = h('div', { class: 'sbar', role: 'img', 'aria-label': 'Chapters: ' + statusSummary(counts) });
    for (const s of BAR_ORDER) if (counts[s]) bar.append(h('span', { class: 'k-' + s, style: 'flex:' + counts[s] }));
    return bar;
  }

  function statusKey() {
    return h('div', { class: 'legend', 'aria-hidden': 'true' },
      BAR_ORDER.map((s) => h('span', null, h('i', { class: 'k-' + s }), STATUS_NAME[s])));
  }

  // A drop-down for a chapter's status, coloured like its tag. save(status) returns a promise;
  // if it fails, the drop-down goes back to what it was.
  function statusSelect(value, label, save) {
    const sel = h('select', { class: 'status-select c-' + value, 'aria-label': label, value },
      STATUSES.map(([v, name]) => h('option', { value: v }, name)));
    sel.addEventListener('change', async () => {
      const next = sel.value;
      sel.className = 'status-select c-' + next;
      try {
        await save(next);
        value = next;
      } catch (e) {
        sel.value = value;
        sel.className = 'status-select c-' + value;
        toast(e.message);
      }
    });
    return sel;
  }

  /* ---------- Covers ---------- */

  // A book's cover, or a plain cloth one with its title. Dropping a picture on it sets the cover.
  function cover(b, href) {
    const inner = b.cover
      ? h('img', { src: b.cover, alt: href ? '' : 'Cover of ' + b.title })
      : h('div', { class: 'cover-blank' },
        b.number != null ? h('span', { class: 'ord' }, 'Book ' + b.number) : null,
        h('span', { class: 'ttl' }, b.title));
    const box = href
      ? h('a', { class: 'cover cover-link', href, tabindex: '-1', 'aria-hidden': 'true' }, inner)
      : h('div', { class: 'cover' }, inner);
    box.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      box.classList.add('is-drop');
    });
    box.addEventListener('dragleave', () => box.classList.remove('is-drop'));
    box.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      box.classList.remove('is-drop');
      const pic = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
      if (pic) setCover(b, pic);
      else toast('Drop a picture (JPEG, PNG, WebP or GIF) to use it as the cover.');
    });
    return box;
  }

  async function setCover(b, file) {
    try {
      await api('PUT', '/api/books/' + b.id + '/cover', file, file.type || 'application/octet-stream');
      toast('Cover saved for “' + b.title + '”.');
      route();
    } catch (e) {
      toast(e.message);
    }
  }

  /* ---------- The shelf ---------- */

  async function showShelf() {
    const rid = ++renderId;
    setTitle('');
    let lib;
    try {
      lib = await loadLibrary();
    } catch (e) {
      return failed(rid, e);
    }
    if (rid !== renderId) return;
    const books = lib.books;
    const words = books.reduce((a, b) => a + b.words, 0);
    const chapters = books.reduce((a, b) => a + b.chapterCount, 0);
    paint(
      h('div', { class: 'head' },
        h('div', null,
          h('p', { class: 'kicker' }, 'The series'),
          seriesName(lib.series),
          books.length ? h('p', { class: 'sub' }, [plural(books.length, 'book'), plural(chapters, 'chapter'), plural(words, 'word')].join(' · ')) : null),
        h('a', { class: 'btn btn-p', href: '#/import' }, 'Import books')),
      lib.problems.length
        ? h('div', { class: 'note note-red', style: 'margin-top:18px' },
          'Some folders in the library could not be read:',
          h('ul', null, lib.problems.map((p) => h('li', null, p.folder + ': ' + p.message))))
        : null,
      books.length ? [h('div', { class: 'shelf' }, books.map(spine)), statusKey()] : emptyShelf(),
      libraryRoot
        ? h('p', { class: 'small', style: 'margin-top:34px' },
          'Your library is saved on this computer in ' + libraryRoot + '.' + (books.length ? ' Drop a picture on a book to give it a cover.' : ''))
        : null);
  }

  function spine(b) {
    const href = '#/book/' + b.id;
    return h('div', { class: 'spine' },
      cover(b, href),
      h('a', { class: 'title', href }, b.title),
      h('p', { class: 'small' }, [b.number != null ? 'Book ' + b.number : null,
        b.chapterCount ? plural(b.chapterCount, 'chapter') : 'Nothing written yet', b.chapterCount ? plural(b.words, 'word') : null].filter(Boolean).join(' · ')),
      statusBar(b.statusCounts));
  }

  function emptyShelf() {
    return h('div', { class: 'empty' },
      h('h2', { class: 'h2' }, 'No books on the shelf yet'),
      h('p', null, 'Bring in the books you’ve already written. Drop in their text files and the app finds the chapters and scenes for you to check before anything is saved. Your own files are never changed.'),
      h('div', { class: 'row' }, h('a', { class: 'btn btn-p', href: '#/import' }, 'Import books')));
  }

  function seriesName(series) {
    const box = h('div', { class: 'title-edit' });
    const show = (focus) => {
      box.replaceChildren(
        h('h1', { class: 'h1' + (series ? '' : ' muted') }, series || 'Your series'),
        iconButton('pen', 'Rename the series', edit));
      if (focus) box.querySelector('button').focus();
    };
    const edit = () => {
      const input = h('input', { class: 'field title-field', value: series, maxlength: '200', 'aria-label': 'Series name', placeholder: 'The name of your series' });
      box.replaceChildren(h('form', {
        class: 'inline-form',
        onsubmit: async (e) => {
          e.preventDefault();
          try {
            series = (await api('PATCH', '/api/library', { series: input.value })).series;
            setBrand(series);
            show(true);
          } catch (err) {
            toast(err.message);
          }
        }
      },
      input,
      h('button', { class: 'btn btn-p' }, 'Save'),
      h('button', { type: 'button', class: 'btn', onclick: () => show(true) }, 'Cancel')));
      input.focus();
      input.select();
    };
    show(false);
    return box;
  }

  /* ---------- One book ---------- */

  async function showBook(id) {
    const rid = ++renderId;
    let b;
    try {
      b = await api('GET', '/api/books/' + id);
    } catch (e) {
      return failed(rid, e);
    }
    if (rid !== renderId) return;
    setTitle(b.title);
    const counts = h('div', { class: 'counts' });
    const showCounts = () => {
      const sc = {};
      for (const c of b.chapters) sc[c.status] = (sc[c.status] || 0) + 1;
      counts.replaceChildren(statusBar(sc), h('p', { class: 'small', style: 'margin-top:6px' }, statusSummary(sc)));
    };
    showCounts();
    const first = b.chapters[0];
    const names = h('div');
    paint(
      h('a', { class: 'back', href: '#/' }, '← All books'),
      h('div', { class: 'book-head' },
        h('div', { class: 'cover-col' }, cover(b, null), coverButtons(b)),
        h('div', { class: 'info' },
          bookTitle(b),
          h('p', { class: 'sub' }, first ? [plural(b.words, 'word'), plural(b.chapters.length, 'chapter'), plural(b.scenes, 'scene')].join(' · ') : 'Planned. Nothing written yet.'),
          counts,
          h('div', { class: 'row' },
            first ? h('a', { class: 'btn btn-p', href: '#/read/' + b.id + '/' + first.id }, 'Start reading') : null,
            h('a', { class: first ? 'btn' : 'btn btn-p', href: '#/plan/' + b.id }, 'Plan this book')),
          bookFacts(b))),
      h('section', { class: 'section' },
        h('div', { class: 'head' },
          h('h2', { class: 'h2' }, 'Chapters'),
          first ? h('p', { class: 'small' }, 'Click a title to read the chapter. A status change is saved straight away.') : null),
        first
          ? chapterTable(b, showCounts)
          : h('div', { class: 'note note-plain', style: 'max-width:640px' },
            'No chapters yet. When some are written, open Import, drop in the files and choose this book under “Add to”.')),
      first
        ? h('section', { class: 'section' },
          h('h2', { class: 'h2' }, 'Names that keep turning up'),
          h('p', { class: 'small', style: 'max-width:780px;margin-top:6px' },
            'Capitalised words that appear again and again in the middle of sentences, most-mentioned first. It’s a rough guess, not a cast list: places and other names turn up too, and nothing here is saved.'),
          names)
        : null,
      removeBook(b));
    if (first) showNames(b, names, rid);
  }

  function coverButtons(b) {
    const pick = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', hidden: true });
    pick.addEventListener('change', () => {
      if (pick.files[0]) setCover(b, pick.files[0]);
    });
    const remove = async () => {
      try {
        await api('DELETE', '/api/books/' + b.id + '/cover');
        toast('Cover removed. A copy of the picture is kept in the library’s history folder.');
        route();
      } catch (e) {
        toast(e.message);
      }
    };
    return h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-s', onclick: () => pick.click() }, b.cover ? 'Change cover' : 'Add a cover'),
      b.cover ? h('button', { type: 'button', class: 'btn btn-s', onclick: remove }, 'Remove cover') : null,
      pick);
  }

  function bookTitle(b) {
    const box = h('div');
    const show = (focus) => {
      box.replaceChildren(
        h('p', { class: 'kicker' }, b.number != null ? 'Book ' + b.number : 'A book of the series'),
        h('div', { class: 'title-edit' },
          h('h1', { class: 'h1' }, b.title),
          iconButton('pen', 'Change the title or book number', edit)));
      if (focus) box.querySelector('button').focus();
    };
    const edit = () => {
      const title = h('input', { class: 'field title-field', value: b.title, maxlength: '200' });
      const num = h('input', { class: 'field field-num', type: 'number', min: '0', max: '9999', step: '1', value: b.number != null ? String(b.number) : '' });
      box.replaceChildren(h('form', {
        class: 'inline-form',
        onsubmit: async (e) => {
          e.preventDefault();
          const t = title.value.trim();
          const n = num.value.trim() === '' ? null : Number(num.value);
          if (!t) {
            toast('A book needs a title.');
            return title.focus();
          }
          if (n != null && !(Number.isInteger(n) && n >= 0 && n <= 9999)) {
            toast('The book number has to be a whole number.');
            return num.focus();
          }
          try {
            await api('PATCH', '/api/books/' + b.id, { title: t, number: n });
            toast('Saved.');
            route();
          } catch (err) {
            toast(err.message);
          }
        }
      },
      h('label', { class: 'label' }, 'Title', title),
      h('label', { class: 'label narrow' }, 'Book number', num),
      h('button', { class: 'btn btn-p' }, 'Save'),
      h('button', { type: 'button', class: 'btn', onclick: () => show(true) }, 'Cancel')));
      title.focus();
    };
    show(false);
    return box;
  }

  function bookFacts(b) {
    const sep = libraryRoot.includes('\\') ? '\\' : '/';
    const where = (rel) => (libraryRoot || 'library') + sep + rel.split('/').join(sep);
    const fact = (term, value) => [h('dt', null, term), h('dd', null, value)];
    const when = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });
    return h('dl', { class: 'dl' },
      fact('Saved in', where('books/' + b.folder)),
      b.imported ? fact('Imported', when(b.imported)) : null,
      b.sources.length ? fact(b.sources.length === 1 ? 'Original file' : 'Original files', listOf(b.sources, 3)) : null,
      b.originals ? fact('Copies kept in', where(b.originals)) : null,
      b.added.length
        ? fact('Chapters added', h('ul', { class: 'plain' }, b.added.map((a) => h('li', null,
          when(a.at) + ': ' + plural(a.chapters, 'chapter') + (a.sources.length ? ' from ' + listOf(a.sources, 3) : '') +
          (a.originals ? ' (copies in ' + where(a.originals) + ')' : '')))))
        : null);
  }

  function chapterTable(b, onStatus) {
    const parts = new Map(b.parts.map((p) => [p.id, p]));
    const body = h('tbody');
    let part = null;
    for (const c of b.chapters) {
      if (c.part !== part) {
        part = c.part;
        const p = parts.get(part);
        if (p) body.append(h('tr', { class: 'part-row' }, h('th', { colspan: '5', scope: 'colgroup' }, p.name + (p.title ? ': ' + p.title : ''))));
      }
      body.append(chapterRow(b, c, onStatus));
    }
    return h('div', { class: 'table-wrap' }, h('table', { class: 't' },
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }, 'Chapter'),
        h('th', { scope: 'col' }, 'Title'),
        h('th', { scope: 'col' }, 'Status'),
        h('th', { scope: 'col', class: 'num' }, 'Words'),
        h('th', { scope: 'col', class: 'num' }, 'Scenes'))),
      body,
      h('tfoot', null, h('tr', null,
        h('th', { scope: 'row', colspan: '3' }, 'Whole book'),
        h('td', { class: 'num' }, fmt(b.words)),
        h('td', { class: 'num' }, fmt(b.scenes))))));
  }

  function chapterRow(b, c, onStatus) {
    const href = '#/read/' + b.id + '/' + c.id;
    const cell = h('td');
    const show = (focus) => {
      cell.replaceChildren(h('div', { class: 'title-cell' },
        c.title
          ? h('a', { href }, c.title)
          : h('a', { href, class: 'untitled', title: c.firstLine || null }, c.firstLine || 'Untitled'),
        c.missing ? h('span', { class: 'chip c-needs-proofreading' }, 'File missing') : null,
        iconButton('pen', 'Rename ' + c.label, edit)));
      if (focus) cell.querySelector('button').focus();
    };
    const edit = () => {
      const input = h('input', { class: 'field', value: c.title, maxlength: '300', 'aria-label': 'Title of ' + c.label, placeholder: 'No title' });
      let done = false;
      const finish = async (save, focus) => {
        if (done) return;
        done = true;
        const t = input.value.trim();
        if (save && t !== c.title) {
          try {
            c.title = (await api('PATCH', '/api/books/' + b.id + '/chapters/' + c.id, { title: t })).title;
          } catch (e) {
            toast(e.message);
          }
        }
        show(focus);
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(true, true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(false, true);
        }
      });
      input.addEventListener('blur', () => finish(true, false));
      cell.replaceChildren(h('div', { class: 'title-cell' }, input));
      input.focus();
      input.select();
    };
    show(false);
    return h('tr', null,
      labelCell(c),
      cell,
      h('td', null, statusSelect(c.status, 'Status of ' + c.label, async (s) => {
        await api('PATCH', '/api/books/' + b.id + '/chapters/' + c.id, { status: s });
        c.status = s;
        onStatus();
      })),
      h('td', { class: 'num' }, fmt(c.words)),
      h('td', { class: 'num' }, fmt(c.scenes)));
  }

  async function showNames(b, box, rid) {
    box.replaceChildren(h('p', { class: 'small' }, 'Looking…'));
    let r;
    try {
      r = await api('GET', '/api/books/' + b.id + '/names');
    } catch (e) {
      if (rid === renderId) box.replaceChildren(h('p', { class: 'small' }, 'Couldn’t look for names: ' + e.message));
      return;
    }
    if (rid !== renderId) return;
    if (!r.names.length) return box.replaceChildren(h('p', { class: 'small' }, 'No names stood out in this book.'));
    box.replaceChildren(h('ul', { class: 'names' }, r.names.map((n) => h('li', {
      class: n.speaks ? 'speaks' : null,
      title: plural(n.mentions, 'mention') + ' in ' + plural(n.chapters, 'chapter') + ', first in ' + n.firstLabel +
        (n.speaks ? '. Speaks in dialogue ' + plural(n.speaks, 'time') + '.' : '.')
    }, n.name, h('span', null, fmt(n.mentions))))));
  }

  function removeBook(b) {
    const box = h('section', { class: 'section' });
    const idle = (focus) => {
      box.replaceChildren(h('button', { type: 'button', class: 'btn btn-red', onclick: ask }, 'Remove this book…'));
      if (focus) box.querySelector('button').focus();
    };
    const ask = () => {
      const keep = h('button', { type: 'button', class: 'btn', onclick: () => idle(true) }, 'Keep it');
      box.replaceChildren(h('div', { class: 'note note-red' },
        h('p', null, 'Take “' + b.title + '” off the shelf? Its folder moves into the library’s trash folder, so nothing is deleted. To bring it back, move the folder from trash back into books.'),
        h('div', { class: 'row', style: 'margin-top:12px' },
          h('button', { type: 'button', class: 'btn btn-red', onclick: remove }, 'Move to trash'),
          keep)));
      keep.focus();
    };
    const remove = async () => {
      try {
        await api('POST', '/api/books/' + b.id + '/trash');
        toast('“' + b.title + '” is in the trash folder now.');
        location.hash = '#/';
      } catch (e) {
        toast(e.message);
      }
    };
    idle(false);
    return box;
  }

  /* ---------- Reading ---------- */

  // A chapter's stored text as paragraphs, with "* * *" lines as scene breaks. Each paragraph
  // has its number (data-p, counting scene breaks), so a search can point at it.
  function prose(text) {
    const out = [];
    let first = true;
    P.splitParagraphs(text).forEach((para, n) => {
      if (para === P.BREAK) {
        out.push(h('hr', { class: 'scene-break' }));
        first = true;
        return;
      }
      const p = h('p', { class: first ? 'first' : null, 'data-p': n });
      para.split('\n').forEach((line, i) => {
        if (i) p.append(h('br'));
        p.append(line);
      });
      out.push(p);
      first = false;
    });
    return out.length ? out : [h('p', { class: 'first muted' }, 'There’s no text in this chapter yet.')];
  }

  // params: find, a search whose words to mark, and p, the paragraph to start at.
  async function showReader(bookId, cid, params) {
    const rid = ++renderId;
    let r;
    try {
      r = await api('GET', '/api/books/' + bookId + '/chapters/' + cid);
    } catch (e) {
      return failed(rid, e);
    }
    if (rid !== renderId) return;
    const c = r.chapter;
    const partName = r.part ? r.part.name + (r.part.title ? ': ' + r.part.title : '') : '';
    setTitle((c.title || c.label) + ' · ' + r.book.title);
    const link = (x, rel, caps) => h('a', { class: rel, rel, href: '#/read/' + r.book.id + '/' + x.id },
      h('span', { class: 'caps' }, caps),
      h('span', null, x.label + (x.title ? ': ' + x.title : '')));
    paint(
      h('div', { class: 'reader-top' },
        h('a', { class: 'back', href: '#/book/' + r.book.id }, '← ' + r.book.title),
        h('div', { class: 'row' },
          h('span', { class: 'small' }, [r.position + ' of ' + r.count, plural(c.words, 'word'), plural(c.scenes, 'scene')].join(' · ')),
          statusSelect(c.status, 'Status of this chapter', (s) => api('PATCH', '/api/books/' + r.book.id + '/chapters/' + c.id, { status: s })))),
      c.missing ? h('div', { class: 'note note-red', style: 'margin-top:16px' }, 'This chapter’s file is missing from the book’s chapters folder: ' + c.file) : null,
      h('article', { class: 'reader' },
        h('header', null,
          h('p', { class: 'kicker' }, c.title ? [partName, c.label].filter(Boolean).join(' · ') : partName || r.book.title),
          h('h1', { class: 'h1' }, c.title || c.label)),
        prose(r.text)),
      h('nav', { class: 'reader-nav', 'aria-label': 'Other chapters' },
        r.prev ? link(r.prev, 'prev', '← Previous') : null,
        r.next ? link(r.next, 'next', 'Next →') : null));
    const find = params && params.get('find');
    if (find) showFound(view.querySelector('.reader'), find, (bar) => view.querySelector('.reader-top').after(bar), params.get('p'));
  }

  // The left and right arrow keys turn the page while reading.
  document.addEventListener('keydown', (e) => {
    if (!location.hash.startsWith('#/read/') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (/^(input|select|textarea|button)$/i.test(document.activeElement.tagName)) return;
    const rel = e.key === 'ArrowLeft' ? 'prev' : e.key === 'ArrowRight' ? 'next' : null;
    const a = rel && view.querySelector('a[rel="' + rel + '"]');
    if (a) {
      e.preventDefault();
      location.hash = a.getAttribute('href');
    }
  });

  /* ---------- Dialog boxes ---------- */

  let dialogCount = 0;

  // A labelled field, with an optional hint under it (read out after the field's name).
  function field(label, control, hint) {
    if (!hint) return h('label', { class: 'label' }, label, control);
    const id = 'hint-' + (++dialogCount);
    control.setAttribute('aria-describedby', id);
    return h('div', { class: 'fld' }, h('label', { class: 'label' }, label, control), h('span', { class: 'hint', id }, hint));
  }

  // A form in a dialog box. save() does the work and returns the data-key of what to focus once
  // the box has closed; if it fails, the box stays open and says why. remove: { label,
  // question, run, confirm } adds a button that asks before deleting (confirm labels the button
  // that does it: Delete, unless said). returnKey is focused when nothing
  // better is left (after a cancel, the button that opened the box is). wide makes a bigger box
  // (for a picture); noCancel leaves out the Cancel button, for a box with nothing to cancel.
  // Answers with close(key), and run(fn), which does fn as the Save button would.
  function formDialog({ title, fields, saveLabel, save, remove, returnKey, wide, noCancel }) {
    const id = 'dlg-' + (++dialogCount);
    const opener = document.activeElement;
    let after = null;
    let busy = false;
    const err = h('p', { class: 'note note-red', role: 'alert', hidden: true });
    const status = h('span', { class: 'small dlg-status', role: 'status' });
    const foot = h('div', { class: 'dlg-foot' });
    // While a save is under way the buttons stay where they are (disabling one would drop the
    // keyboard focus out of the box); a second press is ignored, and the box says it's saving,
    // which can take a moment when the library is in a synced folder.
    const run = async (fn) => {
      if (busy) return;
      busy = true;
      err.hidden = true;
      form.setAttribute('aria-busy', 'true');
      status.textContent = 'Saving…';
      try {
        after = await fn();
        dlg.close();
      } catch (e) {
        err.textContent = e.message;
        err.hidden = false;
      } finally {
        busy = false;
        form.removeAttribute('aria-busy');
        status.textContent = '';
      }
    };
    const idle = (focusRemove) => {
      foot.replaceChildren(
        remove ? h('button', { type: 'button', class: 'btn btn-red', onclick: ask }, remove.label) : h('span'),
        h('div', { class: 'row' },
          status,
          noCancel ? null : h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
          h('button', { class: 'btn btn-p' }, saveLabel || 'Save')));
      if (focusRemove) foot.querySelector('.btn-red').focus();
    };
    const ask = () => {
      const keep = h('button', { type: 'button', class: 'btn', onclick: () => idle(true) }, 'Keep it');
      foot.replaceChildren(h('div', { class: 'note note-red dlg-ask' },
        h('p', null, remove.question),
        h('div', { class: 'row', style: 'margin-top:10px' },
          h('button', { type: 'button', class: 'btn btn-red', onclick: () => run(remove.run) }, remove.confirm || 'Delete'),
          keep,
          status)));
      keep.focus();
    };
    const form = h('form', { class: 'dlg-form', onsubmit: (e) => { e.preventDefault(); run(save); } },
      h('h2', { class: 'h2', id }, title), fields, err, foot);
    const dlg = h('dialog', { class: 'dlg' + (wide ? ' dlg-wide' : ''), 'aria-labelledby': id }, form);
    idle(false);
    dlg.addEventListener('close', () => {
      dlg.remove();
      const find = (key) => (key ? view.querySelector('[data-key="' + CSS.escape(key) + '"]') : null);
      const el = find(after) || (opener && opener.isConnected && opener !== document.body ? opener : null) || find(returnKey);
      if (el) el.focus();
    });
    (document.querySelector('.bk') || document.body).append(dlg);
    dlg.showModal();
    const first = form.querySelector('input:not([type="checkbox"]):not([type="radio"]):not(:disabled), textarea, select:not(:disabled)');
    if (first) first.focus();
    return {
      close: (key) => { after = key || null; dlg.close(); },
      run
    };
  }

  /* ---------- Planning ---------- */

  // What's on the planning page: the answer from /api/planning, the book being planned (or
  // 'all'), and which of the folded-away lists are open.
  const C = window.Plan;
  const plan = { data: null, view: 'all', els: null, showIdeas: false, showDone: false, showWrapped: false, cursor: null, order: null };
  const IN_PROGRESS = ['draft', 'needs-proofreading'];

  const currentBook = () => (plan.data && plan.view !== 'all' ? plan.data.books.find((b) => b.id === plan.view) || null : null);
  const bookById = (id) => (plan.data && plan.data.books.find((b) => b.id === id)) || null;
  const swatch = (colour) => h('i', { class: 'sw', style: '--c: var(--t-' + colour + ')', 'aria-hidden': 'true' });
  const colHead = (id, title, sub) => h('div', { class: 'pcol-head' }, h('h2', { class: 'h2', id }, title), h('span', { class: 'small' }, sub));

  function savedView() {
    try { return localStorage.getItem('wpt-plan-view'); } catch { return null; }
  }
  function saveView(v) {
    try { localStorage.setItem('wpt-plan-view', v); } catch { /* not kept: the newest book is shown next time */ }
  }

  // params: item ("idea-<id>", "card-<id>" or "thread-<id>") to show, found by find, a search.
  async function showPlanning(want, params) {
    const rid = ++renderId;
    setTitle('Planning');
    let d;
    try {
      d = await api('GET', '/api/planning');
    } catch (e) {
      return failed(rid, e);
    }
    if (rid !== renderId) return;
    setBrand(d.series);
    const known = (v) => v === 'all' || d.books.some((b) => b.id === v);
    if (!want || !known(want)) {
      // The book planned last time, or else the newest book.
      const saved = savedView();
      location.replace('#/plan/' + (saved && known(saved) ? saved : d.books.length ? d.books[d.books.length - 1].id : 'all'));
      return;
    }
    saveView(want);
    Object.assign(plan, { data: d, view: want, cursor: null, order: null });
    const book = currentBook();
    setTitle(book ? 'Planning · ' + book.title : 'Planning · The whole series');
    plan.els = {
      note: h('p', { class: 'small picker-note' }),
      ideas: h('section', { class: 'pcol', 'aria-labelledby': 'ideas-h' }),
      scenes: h('section', { class: 'pcol', 'aria-labelledby': 'scenes-h' }),
      written: h('section', { class: 'pcol', 'aria-labelledby': 'written-h' }),
      ledger: h('section', { class: 'ledger-box', 'aria-labelledby': 'threads-h' })
    };
    paint(
      h('div', { class: 'head' },
        h('div', { style: 'max-width:640px' },
          h('h1', { class: 'h1' }, 'Planning'),
          h('p', { class: 'sub' }, 'Nothing here is canon until you say so. Ideas stay in pencil, scenes wait on index cards, and the ledger shows where each plot thread is on the page.')),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn', 'data-key': 'new-card', onclick: () => sceneDialog(null) }, 'New scene card'),
          h('button', { type: 'button', class: 'btn btn-p', 'data-key': 'new-idea', onclick: () => ideaDialog(null) }, 'New idea'))),
      h('div', { class: 'picker' },
        h('nav', { class: 'pills', 'aria-label': 'Which book to plan' },
          d.books.map((b) => h('a', { class: 'pill', href: '#/plan/' + b.id, title: bookName(b), 'aria-current': plan.view === b.id ? 'page' : null }, bookName(b))),
          h('a', { class: 'pill', href: '#/plan/all', 'aria-current': plan.view === 'all' ? 'page' : null }, 'Whole series')),
        h('button', { type: 'button', class: 'btn btn-s', 'data-key': 'new-book', onclick: newBookDialog }, 'Plan a new book')),
      plan.els.note,
      h('div', { class: 'pcols' }, plan.els.ideas, plan.els.scenes, plan.els.written),
      plan.els.ledger);
    fillPlanning();
    if (params && params.get('item')) foundInPlan(params.get('item'), params.get('find'));
  }

  // Draws the columns and the ledger again from plan.data. The keyboard focus stays on the same
  // control (found by its data-key), or goes to the first of focusKeys that is there.
  function fillPlanning(focusKeys) {
    const els = plan.els;
    if (!els || !els.ideas.isConnected) return;
    const active = document.activeElement;
    const keys = [].concat(focusKeys || (view.contains(active) && active.dataset && active.dataset.key) || []);
    drawPlanNote();
    drawIdeas();
    drawScenes();
    drawWritten();
    drawLedger();
    for (const key of keys) {
      const el = view.querySelector('[data-key="' + CSS.escape(key) + '"]');
      if (el && !el.disabled) {
        el.focus();
        break;
      }
    }
  }

  // Saves a change to the plan and draws the page again with the plan the server sends back.
  async function planChange(method, url, body, focusKeys) {
    const r = await api(method, url, body);
    if (plan.data) Object.assign(plan.data, { ideas: r.ideas, scenes: r.scenes, threads: r.threads });
    fillPlanning(focusKeys);
    return r;
  }

  // The data-key of the same control on the next item in a list (or the one before), for
  // when an item leaves the list.
  function neighbourKey(key, suffix) {
    const el = view.querySelector('[data-key="' + CSS.escape(key) + '"]');
    const item = el && el.closest('article');
    for (const sib of item ? [item.nextElementSibling, item.previousElementSibling] : []) {
      const b = sib && sib.querySelector('[data-key$="' + suffix + '"]');
      if (b) return b.dataset.key;
    }
    return null;
  }

  function drawPlanNote() {
    const d = plan.data, book = currentBook();
    const ideas = d.ideas.filter((i) => i.state === 'open' && (!book || i.book === book.id || i.book == null)).length;
    const cards = d.scenes.filter((s) => !s.done && (!book || s.book === book.id)).length;
    const first = book
      ? [book.title, book.chapters.length ? plural(book.chapters.length, 'chapter') + ' in the book' : 'nothing written yet']
      : [plural(d.books.length, 'book'), plural(d.threads.length, 'plot thread')];
    plan.els.note.textContent = first.concat(plural(cards, 'scene card') + ' planned', plural(ideas, 'open idea')).join(' · ');
  }

  /* Ideas, in pencil */

  function drawIdeas() {
    const d = plan.data, book = currentBook();
    const newest = (a, b) => String(b.created || '').localeCompare(String(a.created || ''));
    const mine = d.ideas.filter((i) => !book || i.book === book.id || i.book == null).sort(newest);
    const open = mine.filter((i) => i.state === 'open');
    const closed = mine.filter((i) => i.state !== 'open');
    const shown = plan.showIdeas ? open.concat(closed) : open;
    fillEl(plan.els.ideas,
      colHead('ideas-h', 'Ideas', 'In pencil, not canon'),
      shown.length
        ? h('div', { class: 'stack' }, shown.map(slip))
        : h('p', { class: 'pcol-empty' }, book ? 'No ideas for this book yet. Ideas for the whole series show here too.' : 'No ideas yet. Jot one down with “New idea”.'),
      closed.length
        ? h('button', {
          type: 'button', class: 'link-btn', 'data-key': 'more-ideas', 'aria-expanded': String(plan.showIdeas),
          onclick: () => { plan.showIdeas = !plan.showIdeas; fillPlanning('more-ideas'); }
        }, plan.showIdeas ? 'Hide canon and dropped ideas' : 'Show canon and dropped ideas (' + closed.length + ')')
        : null);
  }

  function slip(i) {
    const book = currentBook();
    const k = 'idea-' + i.id;
    const owner = i.book ? bookById(i.book) : null;
    const tag = i.book == null ? (book ? 'For the whole series' : 'Whole series') : book ? null : owner ? bookName(owner) : 'A book no longer on the shelf';
    const what = shorten(i.text, 60);
    const page = i.wiki ? (plan.data.wikiPages || []).find((p) => p.id === i.wiki) : null;
    return h('article', { class: 'slip is-' + i.state },
      h('p', { class: 'pencil' }, i.text),
      i.note ? h('p', { class: 'slip-note' }, i.note) : null,
      tag ? h('p', { class: 'slip-tag' }, tag) : null,
      i.state === 'canon' ? h('p', { class: 'slip-state' }, 'Canon since ' + dayText(i.decided)) : null,
      i.state === 'dropped' ? h('p', { class: 'slip-state' }, 'Dropped on ' + dayText(i.decided)) : null,
      page ? h('p', { class: 'slip-wiki' }, 'On the wiki page ', h('a', { href: '#/wiki/page/' + page.id, 'data-key': k + '-page' }, page.title)) : null,
      h('div', { class: 'row acts' },
        i.state === 'open'
          ? [h('button', { type: 'button', class: 'btn btn-s btn-gilt', 'data-key': k + '-canon', 'aria-label': 'Make it canon: ' + what, onclick: () => ideaState(i, 'canon') }, 'Make it canon'),
            h('button', { type: 'button', class: 'btn btn-s', 'data-key': k + '-drop', 'aria-label': 'Drop: ' + what, onclick: () => ideaState(i, 'dropped') }, 'Drop')]
          : [i.state === 'canon' && !page
            ? h('button', { type: 'button', class: 'btn btn-s btn-gilt', 'data-key': k + '-wiki', 'aria-label': 'Add to the wiki: ' + what, 'aria-haspopup': 'dialog', onclick: () => planIdeaToWiki(i) }, 'Add to the wiki')
            : null,
          h('button', { type: 'button', class: 'btn btn-s', 'data-key': k + '-open', 'aria-label': 'Back in pencil: ' + what, onclick: () => ideaState(i, 'open') }, 'Back in pencil')],
        iconButton('pen', 'Edit the idea: ' + what, () => ideaDialog(i), { 'data-key': k + '-edit', 'aria-haspopup': 'dialog' })));
  }

  async function ideaState(i, state) {
    const k = 'idea-' + i.id;
    const leaves = state !== 'open' && !plan.showIdeas;
    const focus = leaves ? [neighbourKey(k + '-canon', '-canon'), 'new-idea'].filter(Boolean) : [k + (state === 'open' ? '-canon' : '-open')];
    try {
      await planChange('PATCH', '/api/planning/ideas/' + i.id, { state }, focus);
      if (state === 'canon') toast('“' + shorten(i.text, 60) + '” is canon now. It waits with the canon ideas, and on the wiki’s front page, to be added to a wiki page.', 8000);
      else if (state === 'dropped') toast('Dropped. It’s kept with the canon and dropped ideas.');
      else toast('Back in pencil.');
    } catch (e) {
      toast(e.message);
    }
  }

  function planIdeaToWiki(i) {
    ideaWikiDialog(i, plan.data.wikiPages || [], (r) => {
      const pages = plan.data.wikiPages || (plan.data.wikiPages = []);
      if (!pages.some((p) => p.id === r.page.id)) pages.push({ id: r.page.id, title: r.page.title, category: r.page.category, aliases: r.page.aliases });
      Object.assign(plan.data, { ideas: r.ideas, scenes: r.scenes, threads: r.threads });
      fillPlanning();
      toast('Added to the wiki page “' + r.page.title + '”.');
      return 'idea-' + i.id + '-page';
    });
  }

  function ideaDialog(idea) {
    const d = plan.data, book = currentBook();
    const text = h('input', { class: 'field', required: true, maxlength: '300', autocomplete: 'off', value: idea ? idea.text : '' });
    const note = h('textarea', { class: 'field area', rows: '4', maxlength: '5000', value: idea ? idea.note : '' });
    const owner = idea ? idea.book : book ? book.id : null;
    const forSel = h('select', { class: 'field' },
      h('option', { value: '' }, 'The whole series'),
      d.books.map((b) => h('option', { value: b.id }, bookName(b))),
      owner && !bookById(owner) ? h('option', { value: owner }, 'A book no longer on the shelf') : null);
    forSel.value = owner || '';
    formDialog({
      title: idea ? 'Edit the idea' : 'New idea',
      fields: h('div', { class: 'dlg-fields' },
        field('The idea', text, 'A line or two. It stays in pencil until you make it canon.'),
        field('More about it', note),
        field('For', forSel)),
      saveLabel: idea ? 'Save' : 'Add the idea',
      save: async () => {
        const body = { text: text.value, note: note.value, book: forSel.value || null };
        const r = idea
          ? await planChange('PATCH', '/api/planning/ideas/' + idea.id, body)
          : await planChange('POST', '/api/planning/ideas', body);
        const key = 'idea-' + r.item.id + '-edit';
        if (!view.querySelector('[data-key="' + key + '"]')) {
          const b = r.item.book && bookById(r.item.book);
          toast('Saved with the ideas for ' + (b ? bookName(b) : 'the whole series') + '.');
        }
        return key;
      },
      remove: idea
        ? { label: 'Delete', question: 'Delete this idea for good? A copy stays in the library’s history folder.', run: async () => { await planChange('DELETE', '/api/planning/ideas/' + idea.id); return 'new-idea'; } }
        : null,
      returnKey: 'new-idea'
    });
  }

  /* Scene cards */

  function drawScenes() {
    const d = plan.data, book = currentBook();
    const groups = [];
    if (book) groups.push({ book, cards: d.scenes.filter((s) => s.book === book.id && !s.done) });
    else {
      for (const b of d.books) {
        const cards = d.scenes.filter((s) => s.book === b.id && !s.done);
        if (cards.length) groups.push({ book: b, cards });
      }
      const lost = d.scenes.filter((s) => !s.done && !bookById(s.book));
      if (lost.length) groups.push({ book: null, cards: lost });
    }
    const done = d.scenes.filter((s) => s.done && (!book || s.book === book.id));
    const empty = !d.books.length
      ? 'Scene cards belong to a book. Plan a new book, or import the ones you’ve written.'
      : book ? 'No scenes planned for this book yet. Add one with “New scene card”.' : 'No scenes planned yet.';
    fillEl(plan.els.scenes,
      colHead('scenes-h', 'Planned scenes', 'Index cards'),
      groups.some((g) => g.cards.length)
        ? groups.map((g) => [
          book ? null : h('h3', { class: 'grp' }, g.book ? bookName(g.book) : 'Books no longer on the shelf'),
          h('div', { class: 'stack' }, g.cards.map((s, i) => sceneCard(s, i, g.cards.length)))])
        : h('p', { class: 'pcol-empty' }, empty),
      done.length
        ? h('button', {
          type: 'button', class: 'link-btn', 'data-key': 'more-cards', 'aria-expanded': String(plan.showDone),
          onclick: () => { plan.showDone = !plan.showDone; fillPlanning('more-cards'); }
        }, plan.showDone ? 'Hide the cards marked written' : 'Show the cards marked written (' + done.length + ')')
        : null,
      plan.showDone && done.length ? h('div', { class: 'stack' }, done.map((s) => sceneCard(s, 0, 1))) : null);
  }

  function sceneCard(s, i, n) {
    const d = plan.data;
    const k = 'card-' + s.id;
    const threads = s.threads.map((id) => d.threads.find((t) => t.id === id)).filter(Boolean);
    const what = '“' + shorten(s.title, 50) + '”';
    return h('article', { class: 'icard' + (s.done ? ' is-done' : '') },
      h('p', { class: 'ic-top' }, [s.chapter != null ? 'Chapter ' + s.chapter : 'No chapter yet', s.when, s.pov].filter(Boolean).join(' · ')),
      h('h3', { class: 'ic-title' }, s.title),
      s.summary ? h('p', { class: 'ic-sum' }, s.summary) : null,
      threads.length ? h('ul', { class: 'ic-threads', 'aria-label': 'Plot threads' }, threads.map((t) => h('li', null, swatch(t.colour), t.name))) : null,
      s.blocked ? h('p', { class: 'ic-blocked' }, 'Blocked: ' + s.blocked) : null,
      s.done ? h('p', { class: 'ic-done' }, 'Written ' + dayText(s.done)) : null,
      h('div', { class: 'row acts' },
        s.done
          ? h('button', { type: 'button', class: 'btn btn-s', 'data-key': k + '-undone', 'aria-label': 'Back to planned: ' + what, onclick: () => cardDone(s, false) }, 'Back to planned')
          : h('button', { type: 'button', class: 'btn btn-s', 'data-key': k + '-done', 'aria-label': 'Mark written: ' + what, onclick: () => cardDone(s, true) }, 'Mark written'),
        iconButton('pen', 'Edit ' + what, () => sceneDialog(s), { 'data-key': k + '-edit', 'aria-haspopup': 'dialog' }),
        s.done ? null : iconButton('up', 'Move ' + what + ' up', () => moveCard(s, -1), { 'data-key': k + '-up', disabled: i === 0 }),
        s.done ? null : iconButton('down', 'Move ' + what + ' down', () => moveCard(s, 1), { 'data-key': k + '-down', disabled: i === n - 1 })));
  }

  async function moveCard(s, by) {
    const k = 'card-' + s.id;
    try {
      await planChange('POST', '/api/planning/scenes/' + s.id + '/move', { by }, by < 0 ? [k + '-up', k + '-down'] : [k + '-down', k + '-up']);
    } catch (e) {
      toast(e.message);
    }
  }

  async function cardDone(s, done) {
    const k = 'card-' + s.id;
    const focus = done
      ? [plan.showDone ? k + '-undone' : null, neighbourKey(k + '-done', '-done'), 'new-card'].filter(Boolean)
      : [k + '-done'];
    try {
      const r = await planChange('PATCH', '/api/planning/scenes/' + s.id, { done }, focus);
      if (!done) toast('Back with the planned scenes.');
      else if (r.placed) toast(s.threads.length ? 'Marked written. Its threads are on the ledger in chapter ' + s.chapter + '.' : 'Marked written.');
      else if (s.chapter != null) toast('Marked written. Chapter ' + s.chapter + ' isn’t in the book yet, so its threads aren’t on the ledger. Mark them there once the chapter is in.', 8000);
      else toast('Marked written. It has no chapter number, so its threads aren’t on the ledger.', 7000);
    } catch (e) {
      toast(e.message);
    }
  }

  function sceneDialog(card) {
    const d = plan.data, book = currentBook();
    if (!d.books.length) return toast('Scene cards belong to a book. Plan a new book first, or import one.');
    const title = h('input', { class: 'field', required: true, maxlength: '200', autocomplete: 'off', value: card ? card.title : '' });
    const owner = card ? card.book : book ? book.id : d.books[d.books.length - 1].id;
    const bookSel = h('select', { class: 'field' },
      d.books.map((b) => h('option', { value: b.id }, bookName(b))),
      card && !bookById(card.book) ? h('option', { value: card.book }, 'A book no longer on the shelf') : null);
    bookSel.value = owner;
    const chapter = h('input', { class: 'field field-num', type: 'number', min: '0', max: '9999', step: '1', value: card && card.chapter != null ? String(card.chapter) : '' });
    const when = h('input', { class: 'field', maxlength: '100', autocomplete: 'off', placeholder: 'e.g. 3A 410, early spring', value: card ? card.when : '' });
    const pov = h('input', { class: 'field', maxlength: '100', autocomplete: 'off', value: card ? card.pov : '' });
    const summary = h('textarea', { class: 'field area', rows: '5', maxlength: '10000', value: card ? card.summary : '' });
    const blocked = h('input', { class: 'field', maxlength: '300', autocomplete: 'off', value: card ? card.blocked : '' });
    const picked = new Set(card ? card.threads : []);
    const boxes = threadsInOrder().map((t) =>
      h('label', { class: 'check tcheck' }, h('input', { type: 'checkbox', value: t.id, checked: picked.has(t.id) }), swatch(t.colour), t.name));
    formDialog({
      title: card ? 'Edit the scene card' : 'New scene card',
      fields: h('div', { class: 'dlg-fields' },
        field('Scene', title, 'What happens, in a few words.'),
        h('div', { class: 'dlg-pair' }, field('Book', bookSel), field('Chapter', chapter, 'The chapter it’s for, if you know.')),
        h('div', { class: 'dlg-pair' }, field('When, in the story', when), field('Point of view', pov)),
        h('fieldset', { class: 'tset' },
          h('legend', { class: 'label' }, 'Plot threads it moves along'),
          boxes.length ? h('div', { class: 'tlist' }, boxes) : h('p', { class: 'small' }, 'No plot threads yet. Add them under Plot threads, below the columns.')),
        field('What happens', summary),
        field('Blocked by', blocked, 'Anything you have to decide before you can write it. It shows in red on the card.')),
      saveLabel: card ? 'Save' : 'Add the card',
      save: async () => {
        const n = chapter.value.trim();
        const body = {
          title: title.value, book: bookSel.value, chapter: n === '' ? null : Number(n), when: when.value, pov: pov.value,
          summary: summary.value, blocked: blocked.value,
          threads: boxes.map((b) => b.querySelector('input')).filter((x) => x.checked).map((x) => x.value)
        };
        const r = card
          ? await planChange('PATCH', '/api/planning/scenes/' + card.id, body)
          : await planChange('POST', '/api/planning/scenes', body);
        const key = 'card-' + r.item.id + '-edit';
        if (!view.querySelector('[data-key="' + key + '"]')) {
          const b = bookById(r.item.book);
          toast('Saved with the scene cards for ' + (b ? bookName(b) : 'its book') + '.');
        }
        return key;
      },
      remove: card
        ? { label: 'Delete', question: 'Delete this scene card for good? A copy stays in the library’s history folder.', run: async () => { await planChange('DELETE', '/api/planning/scenes/' + card.id); return 'new-card'; } }
        : null,
      returnKey: 'new-card'
    });
  }

  function newBookDialog() {
    const d = plan.data;
    const top = d.books.reduce((m, b) => (b.number != null && b.number > m ? b.number : m), 0);
    const title = h('input', { class: 'field title-field', required: true, maxlength: '200', autocomplete: 'off' });
    const num = h('input', { class: 'field field-num', type: 'number', min: '0', max: '9999', step: '1', value: d.books.some((b) => b.number != null) ? String(top + 1) : '' });
    formDialog({
      title: 'Plan a new book',
      fields: h('div', { class: 'dlg-fields' },
        h('p', { class: 'small' }, 'It goes on the shelf with no chapters yet. When some are written, import them and choose this book under “Add to”, so they join its plans.'),
        h('div', { class: 'dlg-pair' }, field('Title', title), field('Book number', num))),
      saveLabel: 'Add the book',
      save: async () => {
        const n = num.value.trim();
        const b = await api('POST', '/api/books', { title: title.value, number: n === '' ? null : Number(n) });
        toast('“' + b.title + '” is on the shelf, ready to plan.');
        location.hash = '#/plan/' + b.id;
        return null;
      },
      returnKey: 'new-book'
    });
  }

  /* Chapters in progress */

  function drawWritten() {
    const d = plan.data, book = currentBook();
    const parts = [];
    for (const b of book ? [book] : d.books) {
      const nums = C.chapterNumbers(b.chapters);
      const busy = b.chapters.map((c, i) => ({ c, name: C.columnName({ chapter: c, number: nums[i] }) })).filter((x) => IN_PROGRESS.includes(x.c.status));
      if (!busy.length) continue;
      if (!book) parts.push(h('h3', { class: 'grp' }, bookName(b)));
      parts.push(h('div', { class: 'stack' }, busy.map((x) => h('a', { class: 'icard wcard', href: '#/read/' + b.id + '/' + x.c.id },
        h('span', { class: 'ic-top' }, x.name + ' · ' + plural(x.c.words, 'word')),
        h('span', { class: 'ic-title' + (x.c.title ? '' : ' untitled') }, x.c.title || x.c.firstLine || 'Untitled'),
        h('span', { class: 'chip c-' + x.c.status }, STATUS_NAME[x.c.status])))));
    }
    let foot = null;
    if (book && !book.chapters.length) {
      foot = h('p', { class: 'pcol-empty' }, 'Nothing written yet. When some chapters are, open ', h('a', { href: '#/import' }, 'Import'), ', drop in the files and choose this book under “Add to”.');
    } else if (book) {
      const rest = {};
      for (const c of book.chapters) if (!IN_PROGRESS.includes(c.status)) rest[c.status] = (rest[c.status] || 0) + 1;
      const n = Object.keys(rest).length;
      foot = h('p', { class: parts.length ? 'small pcol-foot' : 'pcol-empty' },
        n ? (parts.length ? 'The rest: ' : 'Nothing in progress: ') + statusSummary(rest) + '. ' : '',
        h('a', { href: '#/book/' + book.id }, 'All the chapters'));
    } else if (!parts.length) {
      foot = h('p', { class: 'pcol-empty' }, d.books.length ? 'No chapters in progress. Chapters marked draft or needs proofreading show here.' : 'No books yet.');
    }
    fillEl(plan.els.written, colHead('written-h', 'Written', 'Still in progress'), parts, foot);
  }

  /* The plot-thread ledger */

  // The threads in the ledger's order: by where each first comes in, worked out when the page
  // opens and then kept, so a row doesn't jump away when you mark it. A new thread goes at the
  // bottom until the next time the page opens.
  function threadsInOrder() {
    const d = plan.data;
    if (!plan.order) plan.order = C.threadOrder(d.threads, d.books, d.scenes).map((t) => t.id);
    const known = new Set(plan.order);
    for (const t of d.threads) if (!known.has(t.id)) plan.order.push(t.id);
    const byId = new Map(d.threads.map((t) => [t.id, t]));
    return plan.order.map((id) => byId.get(id)).filter(Boolean);
  }

  function drawLedger() {
    const d = plan.data, book = currentBook();
    const head = h('div', { class: 'head ledger-head' },
      h('div', null,
        h('h2', { class: 'h2', id: 'threads-h' }, 'Plot threads across ' + (book ? book.title : 'the series')),
        h('p', { class: 'small' }, book
          ? 'Solid: on the page in that chapter. Outlined: planned there on a scene card. Click a square to mark a chapter (or use the arrow keys and Space).'
          : 'Each square counts the chapters of a book a thread is on the page in. Outlined: only planned there so far. Open a book to mark its chapters.')),
      h('button', { type: 'button', class: 'btn btn-s', 'data-key': 'new-thread', 'aria-haspopup': 'dialog', onclick: () => threadDialog(null) }, 'New thread'));
    if (!d.threads.length) {
      return fillEl(plan.els.ledger, head,
        h('p', { class: 'pcol-empty', style: 'margin-top:12px' }, 'No plot threads yet. Add the ones you want to keep track of, then mark the chapters each one is on the page in, and the gaps show at a glance.'));
    }
    const order = threadsInOrder();
    const rows = [];
    let cols, hidden = 0;
    if (book) {
      cols = C.bookColumns(book, d.scenes);
      const earlier = new Set(d.books.slice(0, d.books.indexOf(book)).flatMap((b) => b.chapters.map((c) => c.id)));
      for (const t of order) {
        const cells = C.threadCells(t, book.id, cols, d.scenes);
        if (!C.showsIn(t, cells)) {
          hidden++;
          if (!plan.showWrapped) continue;
        }
        rows.push({ t, cells, note: C.bookNote(t, cells, cols, t.marks.some((m) => earlier.has(m))) });
      }
    } else {
      cols = d.books;
      for (const t of order) {
        const cells = C.seriesCells(t, d.books, d.scenes);
        rows.push({ t, cells, note: C.seriesNote(t, cells, d.books) });
      }
    }
    const colTitle = (c) => (book
      ? C.columnName(c) + (c.chapter ? (c.chapter.title ? ': ' + c.chapter.title : '') : ' (not in the book yet)')
      : bookName(c));
    const colShort = (c) => (book ? C.columnShort(c) : c.number != null ? String(c.number) : shorten(c.title, 6));
    const table = h('table', { class: 'ledger' + (book ? '' : ' is-series'), style: 'min-width:' + (420 + cols.length * (book ? 28 : 60)) + 'px' },
      h('thead', null, h('tr', null,
        h('th', { scope: 'col', class: 'lg-name' }, 'Thread'),
        cols.map((c) => h('th', { scope: 'col', class: 'lg-col' + (book && !c.chapter ? ' is-slot' : ''), title: colTitle(c) },
          h('span', { 'aria-hidden': 'true' }, colShort(c)),
          h('span', { class: 'visually-hidden' }, colTitle(c)))),
        h('th', { scope: 'col', class: 'lg-note' }, 'Note'))),
      h('tbody', null, rows.map((r, ri) => h('tr', { class: r.t.resolved ? 'is-wrapped' : null },
        h('th', { scope: 'row', class: 'lg-name' },
          h('button', {
            type: 'button', class: 'lg-thread', 'data-key': 'thread-' + r.t.id, 'data-r': ri, 'data-c': '-1', tabindex: '-1',
            'aria-haspopup': 'dialog', title: r.t.name + (r.t.note ? ': ' + r.t.note : ''), onclick: () => threadDialog(r.t)
          }, swatch(r.t.colour), h('span', { class: 'nm' }, r.t.name))),
        r.cells.map((v, ci) => h('td', null, book ? markCell(r, ri, cols[ci], ci, v, book) : bookCell(r, ri, cols[ci], ci, v))),
        h('td', { class: 'lg-note' + (r.note.tone ? ' is-' + r.note.tone : '') }, r.note.text)))));
    const cursor = (plan.cursor && table.querySelector('[data-key="' + CSS.escape(plan.cursor) + '"]')) ||
      table.querySelector('[data-r="0"][data-c="0"]') || table.querySelector('[data-r="0"]');
    if (cursor) cursor.tabIndex = 0;
    table.addEventListener('keydown', (e) => ledgerKeys(e, table, rows.length, cols.length));
    table.addEventListener('focusin', (e) => {
      const el = e.target.closest('[data-r]');
      if (el) setCursor(table, el);
    });
    fillEl(plan.els.ledger, head,
      book && !cols.length ? h('p', { class: 'small', style: 'margin-top:12px' }, 'This book has no chapters yet. Scene cards with a chapter number add planned columns here.') : null,
      rows.length ? h('div', { class: 'ledger-wrap' }, table) : null,
      hidden
        ? h('button', {
          type: 'button', class: 'link-btn', 'data-key': 'more-threads', 'aria-expanded': String(plan.showWrapped),
          onclick: () => { plan.showWrapped = !plan.showWrapped; fillPlanning('more-threads'); }
        }, plan.showWrapped ? 'Hide wrapped-up threads that aren’t in this book' : 'Show wrapped-up threads that aren’t in this book (' + hidden + ')')
        : null);
  }

  // A square in a book's ledger: a button that marks the chapter for the thread, or takes the
  // mark off. Columns for chapters that aren't in the book yet can't be marked.
  function markCell(r, ri, col, ci, v, book) {
    const where = r.t.name + ' in ' + C.columnInText(col);
    const props = {
      type: 'button', class: 'lg-cell s' + v + (col.chapter ? '' : ' is-slot'), style: '--c: var(--t-' + r.t.colour + ')',
      'data-key': 'cell-' + r.t.id + '-' + col.key, 'data-r': ri, 'data-c': ci, tabindex: '-1'
    };
    if (!col.chapter) {
      return h('button', Object.assign(props, {
        'aria-disabled': 'true',
        'aria-label': where + ', not in the book yet' + (v === 1 ? ', planned on a scene card' : ''),
        onclick: () => toast(C.columnName(col) + ' isn’t in the book yet, so it can’t be marked. Its outlined squares come from scene cards.')
      }));
    }
    return h('button', Object.assign(props, {
      'aria-pressed': String(v === 2),
      'aria-label': where + (v === 1 ? ', planned on a scene card' : ''),
      onclick: (e) => toggleMark(r.t, book, col, e.currentTarget)
    }));
  }

  // A square in the series ledger: how many chapters of that book the thread is on the page in.
  // It opens that book's planning.
  function bookCell(r, ri, b, ci, c) {
    const said = [];
    if (c.onPage) said.push('on the page in ' + plural(c.onPage, 'chapter'));
    if (c.planned) said.push('planned on ' + plural(c.planned, 'scene card'));
    return h('button', {
      type: 'button', class: 'lg-cell is-count s' + c.state, style: '--c: var(--t-' + r.t.colour + ')',
      'data-key': 'cell-' + r.t.id + '-' + b.id, 'data-r': ri, 'data-c': ci, tabindex: '-1',
      'aria-label': r.t.name + ' in ' + bookName(b) + ': ' + (said.join(', ') || 'not there') + '. Opens that book’s planning.',
      onclick: () => { location.hash = '#/plan/' + b.id; }
    }, c.onPage ? String(c.onPage) : '');
  }

  async function toggleMark(t, book, col, btn) {
    const on = btn.getAttribute('aria-pressed') !== 'true';
    const key = btn.dataset.key;
    plan.cursor = key;
    btn.setAttribute('aria-pressed', String(on));
    btn.className = btn.className.replace(/\bs[012]\b/, on ? 's2' : 's0');
    try {
      await planChange('POST', '/api/planning/threads/' + t.id + '/marks', { book: book.id, chapter: col.chapter.id, on }, key);
    } catch (e) {
      toast(e.message);
      fillPlanning(key);
    }
  }

  // The ledger is one stop for the Tab key; the arrow keys move around it (Home and End go to
  // the ends of a row, and with Ctrl to the corners).
  function setCursor(table, el) {
    for (const x of table.querySelectorAll('[data-r][tabindex="0"]')) if (x !== el) x.tabIndex = -1;
    el.tabIndex = 0;
    plan.cursor = el.dataset.key;
  }

  function ledgerKeys(e, table, nRows, nCols) {
    const el = e.target.closest('[data-r]');
    if (!el || e.altKey || e.metaKey) return;
    let r = Number(el.dataset.r), c = Number(el.dataset.c);
    switch (e.key) {
      case 'ArrowRight': c = Math.min(nCols - 1, c + 1); break;
      case 'ArrowLeft': c = Math.max(-1, c - 1); break;
      case 'ArrowDown': r = Math.min(nRows - 1, r + 1); break;
      case 'ArrowUp': r = Math.max(0, r - 1); break;
      case 'Home': c = -1; if (e.ctrlKey) r = 0; break;
      case 'End': c = nCols - 1; if (e.ctrlKey) r = nRows - 1; break;
      default: return;
    }
    e.preventDefault();
    const next = table.querySelector('[data-r="' + r + '"][data-c="' + c + '"]');
    if (!next) return;
    setCursor(table, next);
    next.focus();
    next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function threadDialog(t) {
    const d = plan.data;
    const name = h('input', { class: 'field', required: true, maxlength: '120', autocomplete: 'off', value: t ? t.name : '' });
    const note = h('textarea', { class: 'field area', rows: '3', maxlength: '2000', value: t ? t.note : '' });
    const current = t ? t.colour : C.nextColour(d.threads);
    const colours = h('div', { class: 'swatches' }, C.COLOURS.map((c) => h('label', { class: 'swatch-pick', title: C.COLOUR_NAMES[c] },
      h('input', { type: 'radio', name: 'colour', value: c, checked: c === current }),
      h('i', { class: 'sw', style: '--c: var(--t-' + c + ')', 'aria-hidden': 'true' }),
      h('span', { class: 'visually-hidden' }, C.COLOUR_NAMES[c]))));
    const wrapped = t ? h('input', { type: 'checkbox', checked: t.resolved }) : null;
    formDialog({
      title: t ? 'Edit the thread' : 'New plot thread',
      fields: h('div', { class: 'dlg-fields' },
        field('Name', name, 'A plot line, a mystery, a promise to the reader: anything you want to keep track of.'),
        h('fieldset', { class: 'tset' }, h('legend', { class: 'label' }, 'Colour'), colours),
        field('What it’s about', note),
        wrapped ? h('label', { class: 'check' }, wrapped, 'Wrapped up: the thread has ended, so the ledger stops asking after gaps') : null),
      saveLabel: t ? 'Save' : 'Add the thread',
      save: async () => {
        const body = { name: name.value, note: note.value, colour: colours.querySelector('input:checked').value };
        if (wrapped) body.resolved = wrapped.checked;
        const r = t
          ? await planChange('PATCH', '/api/planning/threads/' + t.id, body)
          : await planChange('POST', '/api/planning/threads', body);
        return 'thread-' + r.item.id;
      },
      remove: t
        ? { label: 'Delete', question: 'Delete “' + t.name + '”? It comes off the ledger and every scene card. A copy stays in the library’s history folder.', run: async () => { await planChange('DELETE', '/api/planning/threads/' + t.id); return 'new-thread'; } }
        : null,
      returnKey: 'new-thread'
    });
  }

  /* ---------- The wiki ---------- */

  // The wiki's pages, the books and the ideas in Planning, as the server last sent them, with an
  // index of every name that leads to a page. page is the page on screen, for pasting pictures.
  const W = window.Wiki;
  const wk = { data: null, index: new Map(), byId: new Map(), page: null };
  let editing = null; // the edit page while it's open: { flush } keeps what's typed

  async function loadWiki() {
    const d = await api('GET', '/api/wiki');
    wk.data = d;
    wk.index = W.nameIndex(d.pages);
    wk.byId = new Map(d.pages.map((p) => [p.id, p]));
    wk.page = null;
    setBrand(d.series);
    return d;
  }

  const pageHref = (p) => '#/wiki/page/' + p.id;
  const pictureUrl = (p, file) => '/api/wiki/' + p.id + '/pictures/' + encodeURIComponent(file);
  const catName = (id) => W.category(id).name;
  const wikiBook = (id) => (id && wk.data && wk.data.books.find((b) => b.id === id)) || null;
  const whenText = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const PICTURE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif';

  function focusKey(key) {
    const el = key && view.querySelector('[data-key="' + CSS.escape(key) + '"]');
    if (el) el.focus();
  }

  // Formatted text (see wiki.js) as page content. A link to a page that isn't there yet is a
  // button that offers to make it. A link to a section ([[Mira Vale#Powers]]) opens the page
  // there; one to a section of the page being read ([[#Powers]]) jumps to it.
  function inlineNodes(nodes) {
    return nodes.map((n) => {
      if (n.type === 'text') return n.text;
      if (n.type === 'strong') return h('strong', null, inlineNodes(n.kids));
      if (n.type === 'em') return h('em', null, inlineNodes(n.kids));
      const whole = wk.index && wk.index.get(W.norm(n.target));
      const to = whole ? { name: n.target, section: '' } : W.splitLink(n.target);
      if (!to.name && !wk.page) return n.text;
      const p = whole || (to.name ? W.resolve(wk.index, to.name) : wk.page);
      if (p) {
        const s = to.section ? W.slug(to.section) : '';
        const a = h('a', {
          class: 'wlink', href: pageHref(p) + (s ? '?s=' + encodeURIComponent(s) : ''),
          title: n.text !== p.title ? p.title + (to.section ? ' § ' + to.section : '') : null
        }, n.text);
        if (s && wk.page && p.id === wk.page.id) a.addEventListener('click', (e) => { if (!plainClick(e)) return; e.preventDefault(); jumpToSection(s); });
        return a;
      }
      return h('button', {
        type: 'button', class: 'wlink is-missing', title: 'There’s no page called “' + to.name + '” yet. Click to make it.',
        onclick: () => newPageDialog({ title: to.name })
      }, n.text);
    });
  }
  const plainClick = (e) => !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button);
  const richLine = (text) => inlineNodes(W.parseInline(text));
  const linkTo = (name) => inlineNodes([{ type: 'link', target: name, text: name }]);

  // secs, when given, is the page's list of sections (see sectionList): each heading gets an
  // id and goes in the page's contents. sub: the text is in a section of its own (Personality),
  // so its headings are a level down.
  function richText(text, dropcap, secs, sub) {
    return W.parseBody(text).map((b, i) => {
      if (b.type === 'h') {
        const level = sub ? 3 : b.level;
        return h(level === 3 ? 'h3' : 'h2', {
          class: 'wh' + level, id: secs ? secs.add(W.inlineText(b.inline), level === 3 ? 2 : 1) : null, tabindex: secs ? '-1' : null
        }, inlineNodes(b.inline));
      }
      if (b.type === 'ul') return h('ul', { class: 'wul' }, b.items.map((it) => h('li', null, inlineNodes(it))));
      const p = h('p', dropcap && i === 0 ? { class: 'dropcap' } : null);
      b.lines.forEach((line, k) => {
        if (k) p.append(h('br'));
        append(p, inlineNodes(line));
      });
      return p;
    });
  }

  // The wiki's pages: its index on the left, then the page itself.
  function wikiPaint(here, ...main) {
    paint(h('div', { class: 'wiki' }, wikiNav(here), h('div', { class: 'wiki-main' }, main)));
  }

  function wikiNav(here) {
    const d = wk.data;
    const counts = {};
    for (const p of d.pages) counts[p.category] = (counts[p.category] || 0) + 1;
    const find = h('input', { class: 'field', type: 'search', placeholder: 'Find a page', 'aria-label': 'Find a page by its name', autocomplete: 'off', 'data-key': 'wiki-find' });
    const results = h('div', { class: 'wfind', hidden: true });
    const show = () => {
      const q = find.value.trim();
      results.hidden = !q;
      if (!q) return;
      const hits = W.findPages(d.pages, q).slice(0, 8);
      fillEl(results,
        hits.length
          ? h('ul', { class: 'plain' }, hits.map((p) => h('li', null, h('a', { href: pageHref(p) }, p.title), ' ', h('span', { class: 'small' }, catName(p.category)))))
          : h('p', { class: 'small' }, 'No page has that name.'),
        hits.some((p) => W.norm(p.title) === W.norm(q)) ? null
          : h('button', { type: 'button', class: 'link-btn', 'aria-haspopup': 'dialog', onclick: () => newPageDialog({ title: q }) }, 'Make a page called “' + shorten(q, 40) + '”'));
    };
    find.addEventListener('input', show);
    find.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const a = results.querySelector('a');
        if (a) location.hash = a.getAttribute('href');
        else if (find.value.trim()) newPageDialog({ title: find.value.trim() });
      }
    });
    const recent = d.pages.filter((p) => p.changed).sort((a, b) => b.changed.localeCompare(a.changed)).slice(0, 5);
    return h('nav', { class: 'wnav', 'aria-label': 'Wiki' },
      h('a', { class: 'wnav-title', href: '#/wiki', 'aria-current': here.home ? 'page' : null }, 'Your wiki'),
      h('div', { class: 'wnav-find' }, find, results),
      h('ul', { class: 'wcats plain' },
        W.CATEGORIES.map((c) => h('li', null, h('a', { class: 'wcat', href: '#/wiki/c/' + c.id, 'aria-current': here.cat === c.id ? (here.list ? 'page' : 'true') : null },
          h('span', null, c.name), h('span', { class: 'leader', 'aria-hidden': 'true' }), h('span', { class: 'n' }, fmt(counts[c.id] || 0))))),
        h('li', null, h('a', { class: 'wcat wtl', href: '#/wiki/timeline', 'aria-current': here.timeline ? 'page' : null }, icon('years'), 'World timeline'))),
      recent.length
        ? h('div', { class: 'wrecent' },
          h('h2', { class: 'h2 wnav-h' }, 'Recently changed'),
          h('ul', { class: 'plain' }, recent.map((p) => h('li', null,
            h('a', { href: pageHref(p) }, p.title),
            h('span', { class: 'small' }, dayText(p.changed) + (p.lastChange ? ' · ' + p.lastChange : ''))))))
        : null);
  }

  function problemsNote(problems) {
    if (!problems.length) return null;
    return h('div', { class: 'note note-red', style: 'margin-top:18px' },
      'Some files in the library’s wiki folder could not be used:',
      h('ul', null, problems.map((p) => h('li', null, p.file + ': ' + p.message))));
  }

  /* The wiki's front page */

  async function showWikiHome() {
    const rid = ++renderId;
    setTitle('Wiki');
    let d;
    try {
      d = await loadWiki();
    } catch (e) {
      return failed(rid, e);
    }
    if (rid !== renderId) return;
    const drafts = d.pages.filter((p) => p.status === 'draft').length;
    const waiting = d.ideas.filter((i) => i.state === 'canon' && !(i.wiki && wk.byId.has(i.wiki)));
    const names = h('div');
    wikiPaint({ home: true },
      h('div', { class: 'head' },
        h('div', { style: 'max-width:640px' },
          h('h1', { class: 'h1' }, 'The wiki'),
          h('p', { class: 'sub' }, d.pages.length
            ? [plural(d.pages.length, 'page'), drafts ? plural(drafts, 'draft') + ' in pencil' : null].filter(Boolean).join(' · ')
            : 'Canon for the series: who’s who, where things are, how the magic works.')),
        h('button', { type: 'button', class: 'btn btn-p', 'data-key': 'new-page', 'aria-haspopup': 'dialog', onclick: () => newPageDialog({}) }, 'New page')),
      problemsNote(d.problems),
      d.pages.length
        ? h('div', { class: 'wcat-cards' }, W.CATEGORIES.map((c) => categoryCard(c, d.pages.filter((p) => p.category === c.id))))
        : h('div', { class: 'empty' },
          h('h2', { class: 'h2' }, 'No pages yet'),
          h('p', null, 'Make a page for each person, place, kind of magic and anything else you need to keep straight. Facts, retcons and pictures live on the page, and every version of it is kept, so nothing you change is lost.'),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn btn-p', 'aria-haspopup': 'dialog', onclick: () => newPageDialog({}) }, 'Make the first page'))),
      waiting.length
        ? h('section', { class: 'section', 'aria-labelledby': 'waiting-h' },
          h('h2', { class: 'h2', id: 'waiting-h' }, 'Canon ideas waiting for a page'),
          h('p', { class: 'small', style: 'margin-top:4px;max-width:720px' }, 'Ideas you made canon in Planning. Add each one to the page it belongs on, or start a page with it.'),
          h('div', { class: 'wslips' }, waiting.map((i) => h('article', { class: 'slip is-canon' },
            h('p', { class: 'pencil' }, i.text),
            i.note ? h('p', { class: 'slip-note' }, i.note) : null,
            h('p', { class: 'slip-state' }, 'Canon since ' + dayText(i.decided)),
            h('div', { class: 'row acts' }, h('button', {
              type: 'button', class: 'btn btn-s btn-gilt', 'data-key': 'waiting-' + i.id, 'aria-haspopup': 'dialog',
              'aria-label': 'Add to the wiki: ' + shorten(i.text, 60),
              onclick: () => ideaWikiDialog(i, d.pages, async (r) => {
                toast('Added to the wiki page “' + r.page.title + '”.');
                await showWikiHome();
                return 'new-page';
              })
            }, 'Add to the wiki'))))))
        : null,
      h('section', { class: 'section', 'aria-labelledby': 'unnamed-h' },
        h('h2', { class: 'h2', id: 'unnamed-h' }, 'Names in your books with no page yet'),
        h('p', { class: 'small', style: 'margin-top:4px;max-width:720px' },
          'Capitalised words that keep turning up in the middle of sentences, across all the books, most-mentioned first. It’s a rough guess: places and other names turn up too. Click one to make its page, or × if it isn’t a name.'),
        names));
    loadUnpagedNames(names, rid);
  }

  function categoryCard(c, pages) {
    const shown = pages.slice(0, 6);
    return h('section', { class: 'wcat-card', 'aria-label': c.name },
      h('div', { class: 'wcat-card-h' }, h('a', { href: '#/wiki/c/' + c.id }, c.name), h('span', { class: 'small' }, fmt(pages.length))),
      shown.length
        ? h('ul', { class: 'plain' }, shown.map((p) => h('li', null, h('a', { href: pageHref(p) }, p.title))),
          pages.length > shown.length ? h('li', null, h('a', { class: 'small', href: '#/wiki/c/' + c.id }, 'and ' + (pages.length - shown.length) + ' more')) : null)
        : h('p', { class: 'small' }, 'None yet.'));
  }

  async function loadUnpagedNames(box, rid) {
    fillEl(box, h('p', { class: 'small', style: 'margin-top:10px' }, 'Looking through the books…'));
    let r;
    try {
      r = await api('GET', '/api/wiki/names');
    } catch (e) {
      if (rid === renderId) fillEl(box, h('p', { class: 'small', style: 'margin-top:10px' }, 'Couldn’t look for names: ' + e.message));
      return;
    }
    if (rid === renderId) drawUnpagedNames(box, r, rid);
  }

  // The names, each with a button that makes its page and one that says it isn't a name; then
  // the words you said aren't names, any of which can be put back.
  function drawUnpagedNames(box, r, rid, focus) {
    const hidden = r.hidden || [];
    const setHidden = async (words, said, next) => {
      try {
        const out = await api('PUT', '/api/wiki/names/hidden', { words });
        if (rid !== renderId) return;
        drawUnpagedNames(box, out, rid, next);
        toast(said);
      } catch (e) {
        toast(e.message);
      }
    };
    const names = r.names.map((n, i) => {
      const first = n.first ? (n.first.number != null ? 'Book ' + n.first.number : n.first.book) + ', ' + n.first.label : '';
      const next = (r.names[i + 1] || r.names[i - 1] || {}).name;
      return h('li', { class: 'name-chip' + (n.speaks ? ' speaks' : '') },
        h('button', {
          type: 'button', 'aria-haspopup': 'dialog', 'data-key': 'name-' + n.name,
          title: plural(n.mentions, 'mention') + ' in ' + plural(n.chapters, 'chapter') + (first ? ', first in ' + first : '') +
            (n.speaks ? '. Speaks in dialogue ' + plural(n.speaks, 'time') + '.' : '.'),
          onclick: () => newPageDialog({ title: n.name, category: n.speaks ? 'people' : null })
        }, n.name, h('span', null, fmt(n.mentions))),
        h('button', {
          type: 'button', class: 'name-x', 'aria-label': 'Not a name: ' + n.name, title: 'Not a name',
          onclick: () => setHidden(hidden.concat(n.name), '“' + n.name + '” won’t be listed again.', next ? 'name-' + next : 'names-back')
        }, '×'));
    });
    fillEl(box,
      names.length
        ? h('ul', { class: 'names names-btns' }, names)
        : h('p', { class: 'small', style: 'margin-top:10px' }, wk.data.books.length
          ? 'Every name that stands out in the books has a page.'
          : 'Import your books, and the names that keep turning up in them show here.'),
      hidden.length
        ? h('p', { class: 'small names-hidden' }, 'Not names: ',
          hidden.map((w, i) => [i ? ', ' : '', h('button', {
            type: 'button', class: 'link-btn', 'data-key': i ? null : 'names-back', 'aria-label': 'Put “' + w + '” back in the list',
            onclick: () => setHidden(hidden.filter((x) => x !== w), '“' + w + '” is back in the list.', 'name-' + w)
          }, w)]),
          '. Click one to put it back.')
        : null);
    if (focus) {
      const el = box.querySelector('[data-key="' + CSS.escape(focus) + '"]');
      if (el) el.focus();
    }
  }

  /* A category, and the world timeline */

  async function showWikiCategory(cid) {
    const rid = ++renderId;
    const cat = W.CATEGORIES.find((c) => c.id === cid);
    if (!cat) return location.replace('#/wiki');
    setTitle(cat.name + ' · Wiki');
    let d;
    try {
      d = await loadWiki();
    } catch (e) {
      return failed(rid, e);
    }
    if (rid !== renderId) return;
    const pages = d.pages.filter((p) => p.category === cid);
    wikiPaint({ cat: cid, list: true },
      h('div', { class: 'head' },
        h('div', null,
          h('p', { class: 'kicker' }, 'The wiki'),
          h('h1', { class: 'h1' }, cat.name),
          h('p', { class: 'sub' }, plural(pages.length, 'page'))),
        h('button', { type: 'button', class: 'btn btn-p', 'data-key': 'new-page', 'aria-haspopup': 'dialog', onclick: () => newPageDialog({ category: cid }) }, 'New page')),
      pages.length
        ? h('ul', { class: 'wrows plain' }, pages.map(pageRow))
        : h('p', { class: 'pcol-empty', style: 'margin-top:18px;max-width:560px' }, 'No pages here yet. Make one with “New page”.'));
  }

  function pageRow(p) {
    const initial = (p.title.match(/\p{L}|\p{N}/u) || ['?'])[0].toUpperCase();
    return h('li', { class: 'wrow' },
      h('a', { class: 'wthumb', href: pageHref(p), tabindex: '-1', 'aria-hidden': 'true' },
        p.portrait ? h('img', { src: pictureUrl(p, p.portrait), alt: '', loading: 'lazy' }) : initial),
      h('div', { class: 'wrow-main' },
        h('div', { class: 'row' },
          h('a', { class: 'wrow-title', href: pageHref(p) }, p.title),
          p.status === 'draft' ? h('span', { class: 'chip c-draft' }, 'Draft') : null),
        p.aliases.length ? h('p', { class: 'small' }, 'Also ' + listOf(p.aliases, 4)) : null,
        h('p', { class: 'wrow-lead' }, W.lead(p, 180) || h('span', { class: 'muted' }, 'Nothing written yet.'))));
  }

  async function showWikiTimeline() {
    const rid = ++renderId;
    setTitle('World timeline · Wiki');
    let d;
    try {
      d = await loadWiki();
    } catch (e) {
      return failed(rid, e);
    }
    if (rid !== renderId) return;
    const rows = W.worldTimeline(d.pages);
    wikiPaint({ timeline: true },
      h('div', { style: 'max-width:720px' },
        h('p', { class: 'kicker' }, 'The wiki'),
        h('h1', { class: 'h1' }, 'World timeline'),
        h('p', { class: 'sub' }, 'Every event on every page’s timeline, by year. Events are added on a page, under Timeline when you edit it.')),
      rows.length
        ? timelineList(rows.map((x) => ({ row: x.row, pages: x.pages })))
        : h('p', { class: 'pcol-empty', style: 'margin-top:18px;max-width:560px' }, 'No events yet.'));
  }

  // Timeline rows: the year (shown once for a run of the same year), what happened, and the
  // book. pages, when given, are the pages each row is from (more than one when they share it).
  function timelineList(items) {
    let last;
    return h('ol', { class: 'wtimeline plain' }, items.map(({ row, pages }) => {
      const year = row.year == null ? '—' : String(row.year);
      const repeat = year === last;
      last = year;
      const b = wikiBook(row.book);
      return h('li', { class: 'wt-row' },
        h('span', { class: 'wt-year' + (row.year == null ? ' is-none' : '') },
          repeat ? h('span', { class: 'visually-hidden' }, year) : year),
        h('span', { class: 'wt-what' },
          richLine(row.what),
          row.when ? h('span', { class: 'wt-when' }, ' · ' + row.when) : null,
          pages ? h('span', { class: 'wt-page' }, pages.map((q, k) => [k ? ' · ' : '', h('a', { href: pageHref(q) }, q.title)])) : null),
        h('span', { class: 'small wt-book' }, b ? bookName(b) : ''));
    }));
  }

  /* One page */

  // key: the data-key of what to focus. params: find, a search whose words to mark.
  async function showWikiPage(id, key, params) {
    const rid = ++renderId;
    let d, info;
    try {
      [d, info] = await Promise.all([loadWiki(), api('GET', '/api/wiki/' + id)]);
    } catch (e) {
      return failed(rid, e);
    }
    if (rid !== renderId) return;
    const p = info.page;
    wk.page = p;
    setTitle(p.title + ' · Wiki');
    const links = W.backlinks(d.pages, p, wk.index);
    const appears = h('div', { class: 'appears' }, h('p', { class: 'small' }, 'Looking through the chapters…'));
    // The page's parts in the order they're shown, so its sections are listed in that order.
    const secs = sectionList();
    const text = pageText(p, true, secs);
    const rels = relationsSection(p, secs);
    const events = pageTimelineSection(p, secs);
    const appearsSec = wsec(secs, 'Appears in', appears);
    const gallery = gallerySection(p, secs);
    const ideas = ideasNote(p, d);
    const linksSec = wsec(secs, 'What links here',
      links.length
        ? h('ul', { class: 'wlinks plain' }, links.map((q) => h('li', null, h('a', { href: pageHref(q) }, q.title), ' ', h('span', { class: 'small' }, catName(q.category)))))
        : h('p', { class: 'small' }, 'No other page links here yet. A link is a name in double square brackets, such as [[' + p.title + ']], or [[' + p.title + '#Timeline]] for one of its sections.'));
    const linksAt = linksSec.querySelector('.wsec-h').id.slice(2);
    // The contents: at the top of the page, and on a wide screen beside it too, kept in view
    // once the one at the top has scrolled away.
    const many = secs.list.length >= 4;
    const toc = many ? contentsBox(p, secs.list, 'wtoc-top') : null;
    const tocSide = many ? contentsBox(p, secs.list, 'wtoc-side') : null;
    wikiPaint({ cat: p.category },
      h('div', { class: 'wpage' },
        h('article', { class: 'warticle', 'aria-labelledby': 'page-h' },
          pageHead(p),
          h('div', { class: 'row wactions' },
            h('a', { class: 'btn btn-p', href: pageHref(p) + '/edit', 'data-key': 'edit' }, 'Edit'),
            h('a', { class: 'btn', href: pageHref(p) + '/history' }, 'History (' + plural(info.versions, 'version') + ')'),
            h('button', { type: 'button', class: 'btn', onclick: () => jumpToSection(linksAt) }, 'What links here (' + links.length + ')')),
          toc, text, rels, events, appearsSec, gallery, ideas, linksSec),
        h('aside', { class: 'wside', 'aria-label': 'Facts about ' + p.title }, factsBox(p, false), p.category === 'races' ? raceBox(info.map && info.map.race) : null, mapBox(p, info.map), tocSide)));
    if (toc) keepContentsInView(toc, tocSide, rid);
    focusKey(key);
    const find = params && params.get('find');
    if (find) showFound(view.querySelector('.wpage'), find, (bar) => view.querySelector('.wiki-main').prepend(bar));
    // Opened at a section (?s=): it's jumped to now, and again once the chapters it turns up in
    // are listed (which moves what's below them), unless the page has been scrolled since.
    const want = params && params.get('s');
    const at = want && jumpToSection(want, true) ? window.scrollY : null;
    loadMentions(p, appears, rid).then(() => {
      if (at != null && rid === renderId && Math.abs(window.scrollY - at) < 4) jumpToSection(want, true);
    });
  }

  // The sections of the page being drawn, for its contents: each heading added gets an id from
  // its name ("s-early-life", and "s-early-life-2" for a second one of that name). level is 1
  // for a section, 2 for one inside it.
  function sectionList() {
    const used = new Set(), list = [];
    return {
      list,
      add(text, level) {
        const base = W.slug(text);
        let s = base, k = 2;
        while (used.has(s)) s = base + '-' + k++;
        used.add(s);
        list.push({ s, text, level });
        return 's-' + s;
      }
    };
  }

  // A section of a page under its heading.
  function wsec(secs, name, ...kids) {
    const head = h('h2', { class: 'wsec-h', id: secs.add(name, 1), tabindex: '-1' }, name);
    return h('section', { class: 'wsec', 'aria-labelledby': head.id }, head, kids);
  }

  // The page's contents: a link to each of its sections, which jumps there (opened in a new tab,
  // it's the page's address with ?s= and the section on the end).
  function contentsBox(p, list, cls) {
    const items = [];
    let sub = null;
    for (const x of list) {
      const a = h('a', { href: pageHref(p) + '?s=' + encodeURIComponent(x.s) }, x.text);
      a.addEventListener('click', (e) => {
        if (!plainClick(e)) return;
        e.preventDefault();
        jumpToSection(x.s);
      });
      if (x.level > 1 && items.length) {
        if (!sub) items[items.length - 1].append((sub = h('ol', { class: 'plain' })));
        sub.append(h('li', null, a));
      } else {
        sub = null;
        items.push(h('li', null, a));
      }
    }
    return h('nav', { class: 'wtoc ' + cls, 'aria-label': 'Contents' + (cls === 'wtoc-side' ? ' (beside the page)' : '') },
      h('p', { class: 'wtoc-h' }, 'Contents'),
      h('ol', { class: 'wtoc-list plain' }, items));
  }

  // The contents beside the page shows once the contents at the top are out of sight.
  function keepContentsInView(top, side, rid) {
    if (!('IntersectionObserver' in window)) return;
    const seen = new IntersectionObserver(([e]) => {
      if (rid !== renderId) return seen.disconnect();
      side.classList.toggle('is-shown', !e.isIntersecting && e.boundingClientRect.top < 0);
    });
    seen.observe(top);
  }

  // Scrolls to a section of the page on screen (by its name in the address, such as
  // "early-life"), and puts it in the address so the page opens there again. quiet: just
  // scroll (the address has it already). Answers whether the section is there.
  function jumpToSection(s, quiet) {
    const el = document.getElementById('s-' + s);
    if (!el) return false;
    const smooth = !quiet && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
    el.focus({ preventScroll: true });
    el.classList.remove('is-jumped');
    void el.offsetWidth;
    el.classList.add('is-jumped');
    if (!quiet) {
      const hash = location.hash, cut = hash.indexOf('?');
      const params = new URLSearchParams(cut < 0 ? '' : hash.slice(cut + 1));
      params.set('s', s);
      history.replaceState(history.state, '', (cut < 0 ? hash : hash.slice(0, cut)) + '?' + params);
    }
    return true;
  }

  function pageHead(p, old) {
    return [
      h('p', { class: 'wkicker' }, old ? catName(p.category) : h('a', { href: '#/wiki/c/' + p.category }, catName(p.category))),
      h('div', { class: 'wtitle' },
        h('h1', { class: 'h1 wh1', id: 'page-h' }, p.title),
        p.status === 'draft' ? h('span', { class: 'chip c-draft' }, 'Draft') : h('span', { class: 'chip c-canon' }, 'Canon')),
      p.aliases.length ? h('p', { class: 'sub' }, 'Also called ' + listOf(p.aliases, 8)) : null
    ];
  }

  // The page's text, then its other sections (Personality, Powers) that have something in them,
  // then its pencilled-in notes.
  function pageText(p, live, secs) {
    let pencilHead = null;
    return [
      p.body.trim()
        ? h('div', { class: 'wbody' }, richText(p.body, true, secs))
        : h('p', { class: 'wbody wbody-empty' }, 'Nothing written on this page yet.', live ? [' ', h('a', { href: pageHref(p) + '/edit' }, 'Write it')] : null),
      W.SECTIONS.filter((sec) => (p[sec.id] || '').trim()).map((sec) =>
        wsec(secs, sec.name, h('div', { class: 'wbody wsec-body' }, richText(p[sec.id], false, secs, true)))),
      p.pencil
        ? h('div', { class: 'wpencil', role: 'region', 'aria-labelledby': (pencilHead = secs.add('Pencilled in', 1)) },
          h('div', { class: 'row', id: pencilHead, tabindex: '-1' }, h('span', { class: 'chip c-draft' }, 'Draft'), h('span', { class: 'small' }, 'Pencilled in, not settled.')),
          h('div', { class: 'wpencil-text' }, richText(p.pencil)))
        : null
    ];
  }

  function relationsSection(p, secs) {
    if (!p.relations.length) return null;
    return wsec(secs, 'Relationships',
      h('ul', { class: 'wrels plain' }, p.relations.map((r) => h('li', null,
        h('span', { class: 'wrel-to' }, linkTo(r.to)),
        r.what ? h('span', { class: 'wrel-what' }, richLine(r.what)) : null))));
  }

  function pageTimelineSection(p, secs) {
    if (!p.timeline.length) return null;
    return wsec(secs, 'Timeline', timelineList(W.pageTimeline(p).map((row) => ({ row }))));
  }

  // Where the page's names turn up in the chapters, found by the server.
  async function loadMentions(p, box, rid) {
    let r;
    try {
      r = await api('GET', '/api/wiki/' + p.id + '/mentions');
    } catch (e) {
      if (rid === renderId) fillEl(box, h('p', { class: 'small' }, 'Couldn’t look through the chapters: ' + e.message));
      return;
    }
    if (rid !== renderId) return;
    const quoted = W.listWords(r.names.map((n) => '“' + n + '”')).replace(/ and ([^ ]+)$/, ' or $1');
    const found = r.books.filter((b) => b.chapters.length);
    const total = found.reduce((a, b) => a + b.chapters.length, 0);
    if (!r.books.length) return fillEl(box, h('p', { class: 'small' }, 'There are no books on the shelf yet.'));
    if (!total) {
      return fillEl(box, h('p', { class: 'small' }, 'No chapter mentions ' + (quoted || 'this page') +
        '. If the books call it something else, add that under Other names when you edit the page.'));
    }
    const missing = r.books.filter((b) => !b.chapters.length);
    const first = found[0];
    fillEl(box,
      h('p', { class: 'small' }, 'Mentioned in ' + plural(total, 'chapter') + (found.length > 1 ? ' across ' + plural(found.length, 'book') : '') +
        ', first in ' + bookName(first) + ', ' + first.chapters[0].label + '. Looking for ' + quoted + ', with their capitals.'),
      found.map((b) => [
        h('h3', { class: 'appears-book' }, bookName(b)),
        h('div', { class: 'wchaps' }, b.chapters.map((c) => h('a', {
          class: 'wchap', href: '#/read/' + b.id + '/' + c.id, title: plural(c.count, 'mention')
        }, h('span', { class: 'wchap-l' }, c.label), c.title ? h('span', null, c.title) : null,
        h('span', { class: 'n' }, fmt(c.count), h('span', { class: 'visually-hidden' }, c.count === 1 ? ' mention' : ' mentions')))))]),
      missing.length ? h('p', { class: 'small', style: 'margin-top:10px' }, 'Not in ' + W.listWords(missing.map(bookName)) + '.') : null);
  }

  function ideasNote(p, d) {
    const re = W.mentionRegex(W.nameForms(p));
    const open = re ? d.ideas.filter((i) => i.state === 'open' && (W.countMentions(i.text, re) || W.countMentions(i.note, re))) : [];
    if (!open.length) return null;
    return h('p', { class: 'small wideas' },
      (open.length === 1 ? '1 idea that mentions ' + p.title + ' is' : open.length + ' ideas that mention ' + p.title + ' are') + ' in Planning, not canon yet: ',
      open.slice(0, 3).map((i, k) => [k ? '; ' : '', h('a', { href: '#/plan/' + (i.book || 'all') }, shorten(i.text, 80))]),
      open.length > 3 ? ' and ' + (open.length - 3) + ' more.' : '.');
  }

  /* Facts, the picture plate and retcon notes */

  function factsBox(p, old) {
    const facts = p.facts.filter((f) => f.value.trim());
    const errata = p.errata.slice().sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    const byFact = new Map();
    for (const e of errata) {
      const k = W.norm(e.fact);
      if (!byFact.has(k)) byFact.set(k, []);
      byFact.get(k).push(e);
    }
    const shown = new Set(facts.map((f) => W.norm(f.label)));
    const orphans = errata.filter((e) => !shown.has(W.norm(e.fact)));
    return h('section', { class: 'wfacts-box' },
      plate(p, old),
      facts.length
        ? h('dl', { class: 'wfacts' }, facts.map((f) => {
          const list = byFact.get(W.norm(f.label));
          return [h('dt', null, f.label), h('dd', null, richLine(f.value), list ? errataNote(list) : null)];
        }))
        : h('p', { class: 'small wfacts-empty' }, old ? 'No facts.' : 'No facts yet. Add them when you edit the page.'),
      orphans.length
        ? h('div', { class: 'wfacts-more' }, h('p', { class: 'small' }, 'Retcons to facts no longer on the page:'), errataNote(orphans))
        : null);
  }

  // Where a race lives (from the cities on the map), and who's one of them.
  function raceBox(race) {
    const F = window.Folk, lives = race ? race.lives : [], kin = race ? race.kin : [], all = lives.reduce((n, x) => n + x.count, 0);
    return h('section', { class: 'wmap-box', 'aria-labelledby': 'wrace-h' },
      h('h2', { class: 'wmap-h', id: 'wrace-h' }, 'Where they live'),
      lives.length ? h('ul', { class: 'wmap-list plain' }, lives.map((x) => h('li', null, h('a', { href: '#/map?shape=' + x.id }, x.name), h('span', { class: 'small wrace-n' }, x.part + '% of it, about ' + F.say(x.count)))))
        : h('p', { class: 'small' }, 'Nowhere yet. Pick a city on the map, and add them to its people.'),
      lives.length > 1 ? h('p', { class: 'small' }, 'About ' + F.say(F.roughly(all)) + ' in the cities on the map.') : null,
      kin.length ? [h('h3', { class: 'wrace-h3' }, 'Who’s one of them'), h('ul', { class: 'wmap-list plain' }, kin.map((p) => h('li', null, h('a', { href: '#/wiki/page/' + p.id }, p.title))))] : null);
  }

  // Where the page is on the map: the shapes linked to it and its pins (a person's in year
  // order, their journey), each showing that place on the map, and a button to pin it.
  function mapBox(p, refs) {
    const person = p.category === 'people';
    const K = window.Atlas.KINDS;
    const drawnAs = (kind) => (kind === 'land' || kind === 'mountains' ? '' : 'a ') + K[kind].name.toLowerCase();
    const items = [];
    for (const s of refs ? refs.shapes : []) {
      items.push(h('li', null, h('a', { href: '#/map?shape=' + s.id }, 'Drawn as ' + drawnAs(s.kind) + (s.level === 'city' ? ' on a street map' : ''))));
    }
    for (const q of refs ? refs.pins : []) {
      const when = q.year != null ? q.year + ': ' : person && refs.pins.length > 1 ? 'From the start: ' : '';
      items.push(h('li', null, h('a', { href: '#/map?pin=' + q.id }, when + (q.place || 'a pin, not in a named place'))));
    }
    const drawn = refs && refs.shapes.length;
    return h('section', { class: 'wmap-box', 'aria-labelledby': 'wmap-h' },
      h('h2', { class: 'wmap-h', id: 'wmap-h' }, 'On the map'),
      items.length ? h('ul', { class: 'wmap-list plain' }, items) : h('p', { class: 'small' }, 'Not on the map yet.'),
      p.category === 'places' && !drawn ? h('p', { class: 'small wmap-tip' }, 'To draw it, sketch it on the map and link it to this page there.') : null,
      h('a', { class: 'btn btn-s', href: '#/map?pinPage=' + p.id }, person && refs && refs.pins.length ? 'Pin them somewhere else' : 'Pin it on the map'));
  }

  // Under a fact: when it was last retconned, and a button that shows the erratum slip.
  function errataNote(list) {
    const flat = (s) => W.inlineText(W.parseInline(s));
    const latest = list[0];
    const many = list.length > 1;
    const slip = h('div', { class: 'erratum', hidden: true },
      list.map((e) => h('div', { class: 'erratum-one' },
        h('p', { class: 'erratum-h' }, 'Erratum', e.at ? h('span', { class: 'erratum-date' }, ', ' + dayText(e.at)) : null),
        h('p', { class: 'erratum-text' }, e.fact + ': for ', h('s', null, flat(e.was)), ' read ' + flat(e.now) + '.'),
        e.why ? h('p', { class: 'erratum-why' }, 'Why: ' + e.why) : null)),
      h('p', { class: 'small erratum-foot' }, 'The old wording stays in the page’s history.'));
    const label = (open) => (open ? 'Hide ' : 'See ') + (many ? 'the errata (' + list.length + ')' : 'the erratum');
    const btn = h('button', { type: 'button', class: 'link-btn erratum-btn', 'aria-expanded': 'false' }, label(false));
    btn.addEventListener('click', () => {
      slip.hidden = !slip.hidden;
      btn.setAttribute('aria-expanded', String(!slip.hidden));
      btn.textContent = label(!slip.hidden);
    });
    return h('div', { class: 'erratum-wrap' },
      h('span', { class: 'retcon' }, 'Retconned from ', h('s', null, flat(latest.was)), latest.at ? ' on ' + dayText(latest.at) : ''),
      btn, slip);
  }

  // The page's main picture in a gilt frame. Click to see it full size (or to add one when
  // there's none); drop a picture on it, or select it and paste, to change it.
  function plate(p, old) {
    const img = p.portrait ? h('img', { src: pictureUrl(p, p.portrait), alt: old ? 'Picture of ' + p.title : '' }) : null;
    let frame;
    if (old) {
      frame = h('div', { class: 'plate-frame' + (img ? '' : ' is-empty') }, img || h('span', { class: 'plate-empty' }, 'No picture'));
    } else {
      frame = h('button', {
        type: 'button', class: 'plate-frame' + (img ? '' : ' is-empty'), 'data-key': 'plate', 'data-paste': 'portrait',
        'aria-label': img ? 'Picture of ' + p.title + '. Open it full size' : 'Add a picture of ' + p.title,
        'aria-haspopup': img ? 'dialog' : null,
        onclick: () => (p.portrait ? openPicture(p, p.portrait, true) : pickPictures(p, 'portrait', 'plate'))
      }, img || h('span', { class: 'plate-empty' }, icon('plus'), 'Add a picture'));
      dropTarget(frame, (files) => uploadPictures(p, files, 'portrait', 'plate'));
    }
    if (img) img.addEventListener('error', () => img.replaceWith(h('span', { class: 'plate-empty' }, 'The picture file isn’t there any more')), { once: true });
    return h('div', { class: 'plate' },
      h('div', { class: 'plate-mat' }, frame),
      h('p', { class: 'plate-name' }, p.title),
      old ? null : h('p', { class: 'small plate-hint' }, img ? 'Drop a picture on it, or select it and paste, to change it.' : 'Drop a picture on the plate, or select it and paste.'));
  }

  function gallerySection(p, secs) {
    const add = h('button', {
      type: 'button', class: 'gadd', 'data-key': 'gallery-add', 'data-paste': 'gallery',
      onclick: () => pickPictures(p, 'gallery', 'gallery-add')
    }, icon('plus'), h('span', null, 'Add pictures'), h('span', { class: 'visually-hidden' }, ' (or drop them here, or select this and paste)'));
    dropTarget(add, (files) => uploadPictures(p, files, 'gallery', 'gallery-add'));
    return wsec(secs, 'More pictures',
      h('div', { class: 'gallery' },
        p.pictures.map((x) => {
          const img = h('img', { src: pictureUrl(p, x.file), alt: '', loading: 'lazy' });
          const b = h('button', {
            type: 'button', class: 'gthumb', 'data-key': 'pic-' + x.file, 'aria-haspopup': 'dialog',
            'aria-label': (x.caption || x.file.replace(/\.[a-z0-9]+$/i, '')) + '. Open it', title: x.caption || null,
            onclick: () => openPicture(p, x.file, false)
          }, img);
          img.addEventListener('error', () => img.replaceWith(h('span', { class: 'small' }, 'Missing')), { once: true });
          return b;
        }),
        add));
  }

  function dropTarget(el, onFiles) {
    el.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
      el.classList.add('is-drop');
    });
    el.addEventListener('dragleave', () => el.classList.remove('is-drop'));
    el.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('is-drop');
      onFiles(e.dataTransfer.files);
    });
  }

  function pickPictures(p, as, key) {
    const input = h('input', { type: 'file', accept: PICTURE_ACCEPT, multiple: as !== 'portrait' });
    input.addEventListener('change', () => {
      if (input.files.length) uploadPictures(p, input.files, as, key);
    });
    input.click();
  }

  // Saves pictures on the page: the first one as its main picture (as: 'portrait'), or all of
  // them with its other pictures. Then draws the page again, focused on key.
  async function uploadPictures(p, files, as, key) {
    const list = Array.from(files).filter((f) => /^image\/(jpeg|png|webp|gif|avif)$/.test(f.type) || /\.(jpe?g|png|webp|gif|avif)$/i.test(f.name || ''));
    if (!list.length) return toast('That isn’t a picture the wiki can keep. Use a JPEG, PNG, WebP, GIF or AVIF file.');
    const pics = as === 'portrait' ? list.slice(0, 1) : list;
    toast(pics.length === 1 ? 'Adding the picture…' : 'Adding ' + pics.length + ' pictures…', 120000);
    let added = 0;
    try {
      for (const f of pics) {
        await api('POST', '/api/wiki/' + p.id + '/pictures' + (as === 'portrait' ? '?as=portrait' : ''), f, f.type || 'application/octet-stream',
          { 'X-File-Name': encodeURIComponent(f.name || 'Picture') });
        added++;
      }
      toast(as === 'portrait' ? 'Picture saved.' : added === 1 ? 'Picture added.' : added + ' pictures added.');
    } catch (e) {
      toast((added ? plural(added, 'picture') + ' added, then: ' : '') + e.message, 9000);
    }
    if (location.hash.split('?')[0] === pageHref(p)) await showWikiPage(p.id, key);
  }

  // A picture full size: its caption, using it as the main picture, and taking it off the page.
  function openPicture(p, file, isPortrait) {
    const pic = isPortrait ? { file, caption: '' } : p.pictures.find((x) => x.file === file);
    if (!pic) return;
    const caption = isPortrait ? null : h('input', { class: 'field', maxlength: '500', autocomplete: 'off', value: pic.caption, placeholder: 'What it shows, or where it came from' });
    const again = async (key) => {
      await showWikiPage(p.id);
      return key;
    };
    const box = formDialog({
      title: isPortrait ? 'Picture of ' + p.title : pic.caption || 'A picture of ' + p.title,
      wide: true,
      noCancel: isPortrait,
      fields: h('div', { class: 'dlg-fields' },
        h('figure', { class: 'pic-view' }, h('img', { src: pictureUrl(p, file), alt: pic.caption || 'Picture of ' + p.title })),
        caption ? field('Caption', caption) : null,
        h('div', { class: 'row' },
          isPortrait
            ? h('button', { type: 'button', class: 'btn', onclick: () => { box.close('plate'); pickPictures(p, 'portrait', 'plate'); } }, 'Change the picture')
            : h('button', {
              type: 'button', class: 'btn', onclick: () => box.run(async () => {
                // Swaps places with the main picture, if there is one.
                const pictures = p.pictures.flatMap((x) => (x.file === file ? (p.portrait ? [{ file: p.portrait, caption: '' }] : []) : [x]));
                await api('PATCH', '/api/wiki/' + p.id, { portrait: file, pictures });
                toast('That’s the main picture now.');
                return again('plate');
              })
            }, 'Use as the main picture'),
          h('a', { class: 'btn', href: pictureUrl(p, file), target: '_blank', rel: 'noopener' }, 'Open in a new tab')),
        h('p', { class: 'small' }, 'Saved as ' + file + ' in the library’s wiki\\pictures folder.')),
      saveLabel: isPortrait ? 'Close' : 'Save',
      save: async () => {
        if (!caption || caption.value.trim() === pic.caption) return isPortrait ? 'plate' : 'pic-' + file;
        await api('PATCH', '/api/wiki/' + p.id, { pictures: p.pictures.map((x) => (x.file === file ? { file, caption: caption.value.trim() } : x)) });
        return again('pic-' + file);
      },
      remove: {
        label: 'Take it off the page',
        confirm: 'Take it off',
        question: 'Take this picture off the page? The file stays in the library, and the page’s history can bring it back.',
        run: async () => {
          await api('PATCH', '/api/wiki/' + p.id, isPortrait ? { portrait: null } : { pictures: p.pictures.filter((x) => x.file !== file) });
          toast('Picture taken off the page.');
          return again(isPortrait ? 'plate' : 'gallery-add');
        }
      },
      returnKey: isPortrait ? 'plate' : 'gallery-add'
    });
  }

  // Pasting a picture while the picture plate or "Add pictures" is selected adds it there.
  document.addEventListener('paste', (e) => {
    const el = document.activeElement;
    const as = el && el.dataset ? el.dataset.paste : null;
    if (!as || !wk.page || !view.contains(el)) return;
    const files = Array.from((e.clipboardData && e.clipboardData.files) || []);
    e.preventDefault();
    if (!files.length) return toast('There’s no picture to paste. Copy one first (in a browser or most programs: right-click the picture, then Copy image).', 7000);
    uploadPictures(wk.page, files, as, el.dataset.key);
  });

  /* Making a page, and adding canon ideas to one */

  function newPageDialog(opts) {
    const title = h('input', { class: 'field title-field', required: true, maxlength: '200', autocomplete: 'off', value: opts.title || '' });
    const cat = h('select', { class: 'field' }, W.CATEGORIES.map((c) => h('option', { value: c.id }, c.name)));
    cat.value = opts.category || 'people';
    const n = ++dialogCount;
    const canon = h('input', { type: 'radio', name: 'np-' + n, value: 'canon', checked: true });
    const draft = h('input', { type: 'radio', name: 'np-' + n, value: 'draft' });
    formDialog({
      title: 'New wiki page',
      fields: h('div', { class: 'dlg-fields' },
        h('div', { class: 'dlg-pair' }, field('Title', title, 'The name the books use most. Other names can be added after.'), field('Category', cat)),
        h('fieldset', { class: 'tset' },
          h('legend', { class: 'label' }, 'Is it settled?'),
          h('label', { class: 'check' }, canon, 'Canon: it’s true in the books'),
          h('label', { class: 'check' }, draft, 'A draft: pencilled in, not settled yet'))),
      saveLabel: 'Make the page',
      save: async () => {
        const r = await api('POST', '/api/wiki', { title: title.value, category: cat.value, status: draft.checked ? 'draft' : 'canon' });
        location.hash = pageHref(r.page) + '/edit';
        return null;
      },
      returnKey: 'new-page'
    });
  }

  // Puts a canon idea on a wiki page: one that's there, or a new one. pages are the wiki's
  // pages ({ id, title, category, aliases }); done(answer) runs once it's saved and returns the data-key
  // to focus.
  function ideaWikiDialog(idea, pages, done) {
    const n = ++dialogCount;
    const there = h('input', { type: 'radio', name: 'iw-' + n, value: 'page', checked: pages.length > 0, disabled: !pages.length });
    const fresh = h('input', { type: 'radio', name: 'iw-' + n, value: 'new', checked: !pages.length });
    const pick = h('select', { class: 'field', 'aria-label': 'The page it goes on' },
      W.CATEGORIES.map((c) => {
        const list = pages.filter((p) => p.category === c.id);
        return list.length ? h('optgroup', { label: c.name }, list.map((p) => h('option', { value: p.id }, p.title))) : null;
      }));
    // Starts on a page whose name the idea mentions, if there is one.
    const guess = pages.find((p) => {
      const re = W.mentionRegex(W.nameForms(p));
      return W.countMentions(idea.text, re) || W.countMentions(idea.note, re);
    });
    if (guess) pick.value = guess.id;
    const title = h('input', { class: 'field', maxlength: '200', autocomplete: 'off' });
    const cat = h('select', { class: 'field' }, W.CATEGORIES.map((c) => h('option', { value: c.id }, c.name)));
    const sync = () => {
      pick.disabled = !there.checked;
      title.disabled = cat.disabled = !fresh.checked;
    };
    there.addEventListener('change', sync);
    fresh.addEventListener('change', sync);
    sync();
    formDialog({
      title: 'Add to the wiki',
      fields: h('div', { class: 'dlg-fields' },
        h('div', { class: 'slip is-canon' }, h('p', { class: 'pencil' }, idea.text), idea.note ? h('p', { class: 'slip-note' }, idea.note) : null),
        h('fieldset', { class: 'tset' },
          h('legend', { class: 'label' }, 'Where it goes'),
          h('label', { class: 'check' }, there, pages.length ? 'On a page that’s there' : 'On a page that’s there (the wiki has none yet)'),
          pages.length ? h('div', { class: 'indent' }, pick) : null,
          h('label', { class: 'check' }, fresh, 'On a new page'),
          h('div', { class: 'indent dlg-pair' }, field('Title', title), field('Category', cat))),
        h('p', { class: 'small' }, 'It goes at the end of the page’s text, as a paragraph of its own, for you to fit in. The idea stays in Planning with a link to the page.')),
      saveLabel: 'Add it',
      save: async () => {
        const target = there.checked ? { page: pick.value } : { title: title.value, category: cat.value };
        return done(await api('POST', '/api/planning/ideas/' + idea.id + '/wiki', target));
      }
    });
    if (!pages.length) title.focus();
  }

  /* Editing a page */

  // What's typed on the edit page is kept in this browser as you go, so leaving the page or
  // closing the browser doesn't lose it; the next time you edit the page, it offers it back.
  const draftKey = (id) => 'wpt-wiki-draft-' + id;
  function readDraft(id) {
    try { return JSON.parse(localStorage.getItem(draftKey(id)) || 'null'); } catch { return null; }
  }
  function clearDraft(id) {
    try { localStorage.removeItem(draftKey(id)); } catch { /* storage blocked: nothing was kept */ }
  }

  // The edit page's fields, as plain values (the shape kept in a draft).
  function editState(p) {
    return {
      title: p.title, category: p.category, status: p.status, aliases: p.aliases.join(', '), body: p.body,
      ...Object.fromEntries(W.SECTIONS.map((sec) => [sec.id, p[sec.id] || ''])),
      pencil: p.pencil,
      facts: p.facts.map((f) => ({ label: f.label, value: f.value, orig: { label: f.label, value: f.value }, retcon: false, why: '' })),
      relations: p.relations.map((r) => ({ to: r.to, what: r.what })),
      timeline: p.timeline.map((t) => ({ year: t.year == null ? '' : String(t.year), when: t.when, what: t.what, book: t.book || '' })),
      errata: p.errata.map((e) => e.id),
      keepOldTitle: true
    };
  }

  async function showWikiEdit(id) {
    const rid = ++renderId;
    let d, info;
    try {
      [d, info] = await Promise.all([loadWiki(), api('GET', '/api/wiki/' + id)]);
    } catch (e) {
      return failed(rid, e);
    }
    if (rid !== renderId) return;
    const p = info.page;
    setTitle('Editing ' + p.title + ' · Wiki');
    const form = editForm(p, d, removePage(p));
    const draft = readDraft(id);
    let offer = null;
    if (draft && draft.state && JSON.stringify(draft.state) !== JSON.stringify(editState(p))) {
      const changedSince = draft.base !== p.changed;
      offer = h('div', { class: 'note wdraft', role: 'region', 'aria-label': 'Changes that weren’t saved' },
        h('p', null, 'You were editing this page' + (draft.at ? ' on ' + whenText(draft.at) : '') + ' and didn’t save. ' +
          (changedSince ? 'The page has changed since then: bringing your changes back replaces that version when you save (it stays in History).' : 'Bring those changes back?')),
        h('div', { class: 'row', style: 'margin-top:10px' },
          h('button', { type: 'button', class: 'btn btn-p', onclick: () => { form.load(draft.state); offer.remove(); form.focusFirst(); } }, 'Bring them back'),
          h('button', { type: 'button', class: 'btn', onclick: () => { clearDraft(id); offer.remove(); form.focusFirst(); } }, 'Throw them away')));
    }
    paint(h('div', { class: 'wedit' },
      h('a', { class: 'back', href: pageHref(p) }, '← ' + p.title),
      h('h1', { class: 'h1' }, 'Editing ' + p.title),
      offer,
      form.el));
  }

  function editForm(p, d, more) {
    const n = ++dialogCount;
    // closed: the form was saved, cancelled or left. A last "change" event from its fields
    // (Chrome sends one as they leave the page) must not keep a draft after that.
    let dirty = false, busy = false, closed = false, timer = 0, base = p.changed;
    const title = h('input', { class: 'field title-field', required: true, maxlength: '200', autocomplete: 'off' });
    const cat = h('select', { class: 'field' }, W.CATEGORIES.map((c) => h('option', { value: c.id }, c.name)));
    const canon = h('input', { type: 'radio', name: 'ed-' + n, value: 'canon' });
    const draft = h('input', { type: 'radio', name: 'ed-' + n, value: 'draft' });
    const aliases = h('input', { class: 'field', maxlength: '4000', autocomplete: 'off', placeholder: 'e.g. Mira, the Ember Girl' });
    const keepOld = h('input', { type: 'checkbox' });
    const keepOldText = h('span');
    const keepOldRow = h('label', { class: 'check', hidden: true }, keepOld, keepOldText);
    const body = h('textarea', { class: 'field area wedit-body', rows: '16', maxlength: '200000', spellcheck: 'true' });
    const pencil = h('textarea', { class: 'field area wedit-pencil', rows: '3', maxlength: '10000' });
    // The page's other sections: those of its category show, and the rest can be added.
    const secEdits = W.SECTIONS.map((sec) => {
      const area = h('textarea', { class: 'field area wedit-text2', rows: '7', maxlength: '100000', spellcheck: 'true', id: 'w' + sec.id + '-' + n });
      return { sec, area, added: false, box: null };
    });
    const addSecs = h('p', { class: 'wedit-addsec' });
    function showSections() {
      const own = W.category(cat.value).sections || [];
      const more = [];
      for (const x of secEdits) {
        x.box.hidden = !(own.includes(x.sec.id) || x.added || x.area.value.trim());
        if (x.box.hidden) more.push(x);
      }
      addSecs.hidden = !more.length;
      fillEl(addSecs, 'Add a section: ', more.map((x, i) => [i ? ', ' : '', h('button', {
        type: 'button', class: 'link-btn', onclick: () => { x.added = true; showSections(); x.area.focus(); }
      }, x.sec.name)]));
    }
    cat.addEventListener('change', showSections);
    const names = h('datalist', { id: 'wiki-names-' + n }, d.pages.filter((x) => x.id !== p.id).map((x) => h('option', { value: x.title })));
    const facts = rowList(factRow, 'Add a fact');
    const relations = rowList((v, remove) => relationRow(v, remove, names.id), 'Add a relationship');
    const timeline = rowList((v, remove) => eventRow(v, remove, d.books), 'Add an event');
    const errataBox = h('div');
    const err = h('div', { role: 'alert' });
    const status = h('span', { class: 'small', role: 'status' });

    const showKeepOld = () => {
      const changed = W.norm(title.value) !== W.norm(p.title) && title.value.trim();
      keepOldRow.hidden = !changed;
      keepOldText.textContent = 'Keep “' + p.title + '” as another name, so links to it still work';
    };
    title.addEventListener('input', showKeepOld);

    function drawErrata(keep) {
      if (!p.errata.length) return fillEl(errataBox);
      fillEl(errataBox, h('fieldset', { class: 'tset wedit-sec' },
        h('legend', { class: 'wedit-h' }, 'Retcon notes'),
        h('p', { class: 'hint' }, 'Shown under the facts they changed. Untick one to take it off the page; it stays in History.'),
        p.errata.map((e) => h('label', { class: 'check' },
          h('input', { type: 'checkbox', value: e.id, checked: keep.includes(e.id) }),
          e.fact + ': “' + e.was + '” became “' + e.now + '”' + (e.at ? ' (' + dayText(e.at) + ')' : '')))));
    }

    function load(s) {
      title.value = s.title;
      cat.value = s.category;
      canon.checked = s.status !== 'draft';
      draft.checked = s.status === 'draft';
      aliases.value = s.aliases;
      body.value = s.body;
      for (const x of secEdits) {
        x.area.value = s[x.sec.id] || '';
        x.added = false;
      }
      showSections();
      pencil.value = s.pencil;
      keepOld.checked = s.keepOldTitle !== false;
      facts.set(s.facts);
      relations.set(s.relations);
      timeline.set(s.timeline);
      drawErrata(s.errata || []);
      showKeepOld();
      err.replaceChildren();
    }

    function state() {
      return {
        title: title.value, category: cat.value, status: draft.checked ? 'draft' : 'canon', aliases: aliases.value, body: body.value,
        ...Object.fromEntries(secEdits.map((x) => [x.sec.id, x.area.value])),
        pencil: pencil.value,
        facts: facts.get(), relations: relations.get(), timeline: timeline.get(),
        errata: Array.from(errataBox.querySelectorAll('input:checked')).map((x) => x.value),
        keepOldTitle: keepOld.checked
      };
    }

    // Keeps what's typed in this browser. Answers false if that failed (storage full or blocked).
    const keepDraft = () => {
      clearTimeout(timer);
      if (!dirty || closed) return true;
      try {
        localStorage.setItem(draftKey(p.id), JSON.stringify({ at: new Date().toISOString(), base: p.changed, state: state() }));
        return true;
      } catch {
        return false;
      }
    };
    const touched = () => {
      if (closed) return;
      dirty = true;
      clearTimeout(timer);
      timer = setTimeout(keepDraft, 400);
    };
    const close = () => {
      closed = true;
      clearTimeout(timer);
    };
    facts.onChange = relations.onChange = timeline.onChange = touched;

    // Says what stopped the save, just above the Save button, and brings it into view.
    function showError(message, focusEl) {
      fillEl(err, h('div', { class: 'note note-red' }, h('p', null, message)));
      if (focusEl) return focusEl.focus();
      err.scrollIntoView({ block: 'center' });
    }

    // The page was saved by someone else (another window, or a canon idea added to it) since
    // this edit began.
    function showConflict() {
      const force = h('button', { type: 'button', class: 'btn btn-red', onclick: () => save(true) }, 'Save mine anyway');
      fillEl(err, h('div', { class: 'note note-red' },
        h('p', null, 'This page changed after you started editing it (in another window, or when a canon idea was added to it). ' +
          'Saving yours now would replace that change. Either way nothing is lost: the version yours replaces stays in the page’s History.'),
        h('div', { class: 'row', style: 'margin-top:10px' },
          force,
          h('a', { class: 'btn', href: pageHref(p), target: '_blank', rel: 'noopener' }, 'See the page as it is now (in a new tab)'))));
      force.focus({ preventScroll: true });
      err.scrollIntoView({ block: 'center' });
    }

    async function save(force) {
      if (busy) return;
      const s = state();
      err.replaceChildren();
      if (!s.title.trim()) return showError('The page needs a title.', title);
      const factRows = s.facts.filter((f) => f.label || f.value);
      if (factRows.some((f) => !f.label)) return showError('Each fact needs a name, such as Born or Eyes.');
      const rels = s.relations.filter((r) => r.to || r.what);
      if (rels.some((r) => !r.to)) return showError('Each relationship needs the name of who or what it’s with.');
      const events = s.timeline.filter((t) => t.what || t.year || t.when || t.book);
      if (events.some((t) => !t.what)) return showError('Each event on the timeline needs to say what happened.');
      if (events.some((t) => t.year !== '' && !/^-?\d+$/.test(t.year))) return showError('A year has to be a whole number, such as 389 (or -12 for a year before your calendar starts).');
      const changes = {
        base: force ? null : base,
        title: s.title, category: s.category, status: s.status,
        aliases: s.aliases.split(',').map((a) => a.trim()).filter(Boolean),
        body: s.body, pencil: s.pencil,
        ...Object.fromEntries(W.SECTIONS.map((sec) => [sec.id, s[sec.id] || ''])),
        facts: factRows.map((f) => ({ label: f.label, value: f.value })),
        relations: rels.map((r) => ({ to: r.to, what: r.what })),
        timeline: events.map((t) => ({ year: t.year === '' ? null : Number(t.year), when: t.when, what: t.what, book: t.book || null })),
        errata: s.errata,
        retcons: factRows.filter((f) => f.retcon).map((f) => ({ fact: f.label, why: f.why })),
        keepOldTitle: s.keepOldTitle
      };
      busy = true;
      form.setAttribute('aria-busy', 'true');
      status.textContent = 'Saving…';
      try {
        const r = await api('PATCH', '/api/wiki/' + p.id, changes);
        close();
        clearDraft(p.id);
        editing = null;
        toast(r.unchanged ? 'Nothing had changed.' : 'Saved. ' + (r.page.lastChange || '') + '.');
        location.hash = pageHref(p);
      } catch (e) {
        if (e.status === 409 && /changed after you started/.test(e.message)) showConflict();
        else showError(e.message);
      } finally {
        busy = false;
        form.removeAttribute('aria-busy');
        status.textContent = '';
      }
    }

    const foot = h('div', { class: 'sticky-foot' });
    const idleFoot = () => fillEl(foot,
      h('span', { class: 'small' }, 'What you type is kept in this browser until you save.'),
      h('div', { class: 'row' }, status,
        h('button', { type: 'button', class: 'btn', onclick: cancel }, 'Cancel'),
        h('button', { class: 'btn btn-p' }, 'Save the page')));
    function cancel() {
      if (!dirty) return leave();
      const keep = h('button', { type: 'button', class: 'btn', onclick: () => { idleFoot(); foot.querySelector('.btn-p').focus(); } }, 'Keep editing');
      fillEl(foot, h('span', { class: 'small' }, 'Throw away your changes to this page?'),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn btn-red', onclick: () => { clearDraft(p.id); dirty = false; leave(); } }, 'Throw them away'),
          keep));
      keep.focus();
    }
    function leave() {
      close();
      editing = null;
      location.hash = pageHref(p);
    }
    idleFoot();

    const section = (label, hint, ...kids) => h('section', { class: 'wedit-sec' }, h('h2', { class: 'wedit-h' }, label), hint ? h('p', { class: 'hint' }, hint) : null, kids);
    const form = h('form', {
      class: 'wedit-form', novalidate: true,
      onsubmit: (e) => { e.preventDefault(); save(false); },
      oninput: touched,
      onchange: touched,
      onkeydown: (e) => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
          e.preventDefault();
          save(false);
        }
      }
    },
    h('div', { class: 'dlg-pair wedit-top' }, field('Title', title), field('Category', cat)),
    keepOldRow,
    h('fieldset', { class: 'tset' },
      h('legend', { class: 'label' }, 'Is it settled?'),
      h('div', { class: 'row' },
        h('label', { class: 'check' }, canon, 'Canon: it’s true in the books'),
        h('label', { class: 'check' }, draft, 'A draft: pencilled in, not settled yet'))),
    field('Other names', aliases, 'Separated by commas. Links can use them, and the app looks for them in the chapters too.'),
    section('Text', null,
      h('p', { class: 'hint' }, 'A blank line starts a new paragraph. [[Name]] links to another page; [[Name|other words]] links with other words showing, ',
        'and [[Name#Powers]] to a section of it. ## starts a heading (it goes in the page’s contents), “- ” a list item. *Italics*, **bold**.'),
      h('label', { class: 'visually-hidden', for: 'wtext-' + n }, 'Text'),
      Object.assign(body, { id: 'wtext-' + n })),
    secEdits.map((x) => (x.box = section(x.sec.name, x.sec.hint + ' Written like the text; leave it empty and it isn’t shown.',
      h('label', { class: 'visually-hidden', for: x.area.id }, x.sec.name), x.area))),
    addSecs,
    section('Pencilled in', 'Notes that aren’t settled yet. They show apart from the text, in pencil, as not canon.',
      h('label', { class: 'visually-hidden', for: 'wpencil-' + n }, 'Pencilled in'),
      Object.assign(pencil, { id: 'wpencil-' + n })),
    section('Facts', 'Shown beside the text, under the picture. Change a fact’s value and you can keep the change as a retcon note on the page.', facts.el),
    section('Relationships', 'Who or what this is tied to. A name that has a page becomes a link to it.', relations.el, names),
    section('Timeline', 'Events with a year are on the world timeline too, in order. Write years the same way on every page.', timeline.el),
    errataBox,
    more,
    err,
    foot);
    load(editState(p));
    editing = { flush: keepDraft, close };
    return {
      el: form,
      load: (s) => { load(s); dirty = true; keepDraft(); },
      focusFirst: () => title.focus()
    };
  }

  // Rows of fields in the edit form (facts, relationships, timeline events). make(values,
  // remove) answers { el, get } for one row.
  function rowList(make, addLabel) {
    const box = h('div', { class: 'erows' });
    let rows = [];
    const list = {
      onChange: () => {},
      el: null,
      set(values) {
        rows = [];
        box.replaceChildren();
        for (const v of values) add(v, false);
      },
      get: () => rows.map((r) => r.get())
    };
    function add(values, focus) {
      const row = make(values || {}, () => remove(row));
      rows.push(row);
      box.append(row.el);
      if (focus) {
        row.el.querySelector('input, select').focus();
        list.onChange();
      }
    }
    function remove(row) {
      const i = rows.indexOf(row);
      rows.splice(i, 1);
      row.el.remove();
      const next = rows[i] || rows[i - 1];
      (next ? next.el.querySelector('.icon-btn') : addBtn).focus();
      list.onChange();
    }
    const addBtn = h('button', { type: 'button', class: 'btn btn-s', onclick: () => add(null, true) }, icon('plus'), addLabel);
    list.el = h('div', null, box, addBtn);
    return list;
  }

  // A fact. When its value differs from the saved one, it offers to keep the change as a retcon.
  function factRow(v, remove) {
    const orig = v.orig || null;
    const label = h('input', { class: 'field erow-label', maxlength: '80', autocomplete: 'off', value: v.label || '', placeholder: 'e.g. Eyes', 'aria-label': 'Fact' });
    const value = h('input', { class: 'field erow-value', maxlength: '2000', autocomplete: 'off', value: v.value || '', 'aria-label': 'Value' });
    const retcon = h('input', { type: 'checkbox', checked: !!v.retcon });
    const why = h('input', { class: 'field', maxlength: '1000', autocomplete: 'off', value: v.why || '', placeholder: 'Why it changed (if you like)', 'aria-label': 'Why it changed' });
    const whyRow = h('div', { class: 'retcon-why' }, why);
    const was = h('span');
    const note = h('div', { class: 'retcon-box' },
      h('p', { class: 'small' }, was),
      h('label', { class: 'check' }, retcon, 'It’s a retcon: show the change on the page'),
      whyRow);
    const changed = () => !!orig && !!orig.value && W.norm(label.value) === W.norm(orig.label) && !!value.value.trim() && value.value.trim() !== orig.value;
    const update = () => {
      note.hidden = !changed();
      whyRow.hidden = !retcon.checked;
      was.textContent = orig ? 'It was “' + orig.value + '”.' : '';
      value.setAttribute('aria-label', label.value.trim() ? label.value.trim() : 'Value');
    };
    label.addEventListener('input', update);
    value.addEventListener('input', update);
    retcon.addEventListener('change', update);
    update();
    return {
      el: h('div', { class: 'erow' }, label, value, iconButton('x', 'Remove this fact', remove), note),
      get: () => ({ label: label.value.trim(), value: value.value.trim(), orig, retcon: retcon.checked && changed(), why: why.value.trim() })
    };
  }

  function relationRow(v, remove, listId) {
    const to = h('input', { class: 'field erow-label', maxlength: '200', autocomplete: 'off', list: listId, value: v.to || '', placeholder: 'A name', 'aria-label': 'Who or what' });
    const what = h('input', { class: 'field erow-value', maxlength: '500', autocomplete: 'off', value: v.what || '', placeholder: 'e.g. Mentor, then enemy from 409', 'aria-label': 'How they’re tied' });
    return {
      el: h('div', { class: 'erow' }, to, what, iconButton('x', 'Remove this relationship', remove)),
      get: () => ({ to: to.value.trim(), what: what.value.trim() })
    };
  }

  function eventRow(v, remove, books) {
    const year = h('input', { class: 'field erow-year', type: 'text', inputmode: 'numeric', maxlength: '11', autocomplete: 'off', value: v.year || '', placeholder: 'Year', 'aria-label': 'Year' });
    const what = h('input', { class: 'field erow-value', maxlength: '1000', autocomplete: 'off', value: v.what || '', placeholder: 'What happened', 'aria-label': 'What happened' });
    const when = h('input', { class: 'field erow-when', maxlength: '100', autocomplete: 'off', value: v.when || '', placeholder: 'e.g. early spring', 'aria-label': 'More about when' });
    const book = h('select', { class: 'field erow-book', 'aria-label': 'In which book' },
      h('option', { value: '' }, 'No book'),
      books.map((b) => h('option', { value: b.id }, bookName(b))),
      v.book && !books.some((b) => b.id === v.book) ? h('option', { value: v.book }, 'A book no longer on the shelf') : null);
    book.value = v.book || '';
    return {
      el: h('div', { class: 'erow erow-event' }, year, what, when, book, iconButton('x', 'Remove this event', remove)),
      get: () => ({ year: year.value.trim(), when: when.value.trim(), what: what.value.trim(), book: book.value })
    };
  }

  function removePage(p) {
    const box = h('section', { class: 'section' });
    const idle = (focus) => {
      fillEl(box, h('button', { type: 'button', class: 'btn btn-red', onclick: ask }, 'Remove this page…'));
      if (focus) box.querySelector('button').focus();
    };
    const ask = () => {
      const keep = h('button', { type: 'button', class: 'btn', onclick: () => idle(true) }, 'Keep it');
      fillEl(box, h('div', { class: 'note note-red', style: 'max-width:720px' },
        h('p', null, 'Take “' + p.title + '” out of the wiki? Its file and pictures move into the library’s trash folder, so nothing is deleted, and its history is kept.'),
        h('div', { class: 'row', style: 'margin-top:12px' },
          h('button', { type: 'button', class: 'btn btn-red', onclick: remove }, 'Move to trash'),
          keep)));
      keep.focus();
    };
    const remove = async () => {
      try {
        await api('POST', '/api/wiki/' + p.id + '/trash');
        if (editing) editing.close();
        editing = null;
        clearDraft(p.id);
        toast('“' + p.title + '” is in the trash folder now.');
        location.hash = '#/wiki/c/' + p.category;
      } catch (e) {
        toast(e.message);
      }
    };
    idle(false);
    return box;
  }

  /* History */

  async function showWikiHistory(id) {
    const rid = ++renderId;
    let d, r;
    try {
      [d, r] = await Promise.all([loadWiki(), api('GET', '/api/wiki/' + id + '/history')]);
    } catch (e) {
      return failed(rid, e);
    }
    if (rid !== renderId) return;
    const p = wk.byId.get(id);
    if (!p) return failed(rid, new Error('That page isn’t in the wiki (it may have been removed).'));
    setTitle('History of ' + p.title + ' · Wiki');
    wikiPaint({ cat: p.category },
      h('a', { class: 'back', href: pageHref(p) }, '← ' + p.title),
      h('h1', { class: 'h1' }, 'History of ' + p.title),
      h('p', { class: 'sub', style: 'max-width:640px' }, 'Every version of the page, newest first, with the change that made it. The newest 200 are kept. Open one to read it, or to bring it back.'),
      h('ol', { class: 'whist plain' }, r.versions.map((v) => h('li', { class: 'whist-row' },
        h('div', { class: 'whist-when' }, v.version === 'now' ? 'Now' : whenText(v.at) || 'Date unknown'),
        h('div', { class: 'whist-what' },
          v.broken ? h('span', { class: 'small' }, v.broken) : v.change || 'Saved',
          v.title && v.title !== p.title ? h('span', { class: 'small' }, ' · then called “' + v.title + '”') : null),
        h('div', null, v.broken ? null : v.version === 'now'
          ? h('a', { class: 'btn btn-s', href: pageHref(p) }, 'Open')
          : h('a', { class: 'btn btn-s', href: pageHref(p) + '/history/' + v.version, 'aria-label': 'Open the version from ' + whenText(v.at) }, 'Open'))))));
  }

  async function showWikiVersion(id, v) {
    const rid = ++renderId;
    let r;
    try {
      [, r] = await Promise.all([loadWiki(), api('GET', '/api/wiki/' + id + '/history/' + v)]);
    } catch (e) {
      return failed(rid, e);
    }
    if (rid !== renderId) return;
    const old = r.page, cur = r.current;
    const secs = sectionList();
    setTitle(old.title + ' (an earlier version) · Wiki');
    const actions = h('div', { class: 'row', style: 'margin-top:10px' });
    const idle = (focus) => {
      fillEl(actions,
        h('button', { type: 'button', class: 'btn btn-p', onclick: ask }, 'Bring this version back'),
        h('a', { class: 'btn', href: pageHref(cur) }, 'See the page as it is now'));
      if (focus) actions.querySelector('button').focus();
    };
    const ask = () => {
      const keep = h('button', { type: 'button', class: 'btn', onclick: () => idle(true) }, 'Not now');
      fillEl(actions,
        h('span', null, 'Make this the page as it is now? The version it replaces is kept in History too.'),
        h('button', { type: 'button', class: 'btn btn-p', onclick: restore }, 'Bring it back'),
        keep);
      keep.focus();
    };
    const restore = async () => {
      try {
        await api('POST', '/api/wiki/' + id + '/restore', { version: v });
        toast('Brought back. The version it replaced is in History.');
        location.hash = pageHref(cur);
      } catch (e) {
        toast(e.message);
      }
    };
    idle(false);
    wikiPaint({ cat: cur.category },
      h('a', { class: 'back', href: pageHref(cur) + '/history' }, '← History of ' + cur.title),
      h('div', { class: 'note wversion' },
        h('p', null, 'An earlier version of the page' + (old.changed ? ', as it was from ' + whenText(old.changed) : '') +
          (old.lastChange ? ' (' + old.lastChange.charAt(0).toLowerCase() + old.lastChange.slice(1) + ')' : '') + '. Nothing here can be changed.'),
        actions),
      h('div', { class: 'wpage' },
        h('article', { class: 'warticle', 'aria-labelledby': 'page-h' },
          pageHead(old, true),
          pageText(old, false, secs),
          relationsSection(old, secs),
          pageTimelineSection(old, secs),
          old.pictures.length
            ? wsec(secs, 'More pictures',
              h('div', { class: 'gallery' }, old.pictures.map((x) => h('div', { class: 'gthumb' }, h('img', { src: pictureUrl(old, x.file), alt: x.caption || '', loading: 'lazy' })))))
            : null),
        h('aside', { class: 'wside', 'aria-label': 'Facts about ' + old.title }, factsBox(old, true))));
  }

  /* ---------- Importing ---------- */

  // What's on the import page. It stays while you look at other pages, until it's saved or
  // you start over.
  const imp = { files: [], skipped: [], mode: 'auto', books: [], busy: false, foot: null };
  const TEXT_FILE = /\.(txt|text|md|markdown)$/i;
  const WORD_FILE = /\.(docx?|rtf|odt|pages)$/i;
  const ARRANGEMENTS = [
    ['auto', 'Work it out for me'],
    ['books', 'Each file is a whole book'],
    ['chapters', 'Each file is a chapter'],
    ['single', 'Everything is one book']
  ];
  const RULES = [
    ['auto', 'Work it out'],
    ['keyword', 'Headings like “Chapter 3”'],
    ['markdown', '# headings'],
    ['numbered', 'Numbered lines (1, 2, 3…)'],
    ['none', 'Don’t split the files']
  ];

  function showImport() {
    ++renderId;
    setTitle('Import');
    drawImport();
    // The books already on the shelf, for "Add to" and for spotting a book imported twice.
    loadLibrary().then(() => imp.books.forEach((bk) => {
      if (bk.el && bk.el.isConnected) redrawCard(bk);
    })).catch(() => {});
  }

  function drawImport() {
    imp.foot = null;
    const intro = [
      h('h1', { class: 'h1' }, 'Import books'),
      h('p', { class: 'sub' }, 'Bring in the books you’ve already written. Nothing is saved until you press the button at the bottom, and your own files are never changed.')
    ];
    if (!imp.files.length) return paint(intro, dropZone(), skippedNote(), howItWorks());
    paint(intro, dropZone(), skippedNote(), arrangement(), imp.books.map(bookCard), importFoot());
  }

  function dropZone() {
    const pick = h('input', { type: 'file', multiple: true, accept: '.txt,.text,.md,.markdown,text/plain,text/markdown', hidden: true });
    const pickFolder = h('input', { type: 'file', multiple: true, webkitdirectory: true, hidden: true });
    pick.addEventListener('change', () => {
      takeFiles(Array.from(pick.files).map((file) => ({ file, path: file.name })));
      pick.value = '';
    });
    pickFolder.addEventListener('change', () => {
      takeFiles(Array.from(pickFolder.files).map((file) => ({ file, path: file.webkitRelativePath || file.name })));
      pickFolder.value = '';
    });
    const zone = h('div', { class: 'drop' },
      h('h2', { class: 'h2' }, imp.files.length ? 'Add more files' : 'Drop your book files here'),
      h('p', null, 'Text files (.txt or .md), or whole folders of them. They’re read here on your computer.'),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-p', onclick: () => pick.click() }, 'Choose files'),
        h('button', { type: 'button', class: 'btn', onclick: () => pickFolder.click() }, 'Choose a folder')),
      pick, pickFolder);
    zone.addEventListener('dragover', (e) => {
      if (hasFiles(e)) zone.classList.add('is-over');
    });
    zone.addEventListener('dragleave', (e) => {
      if (!zone.contains(e.relatedTarget)) zone.classList.remove('is-over');
    });
    return zone; // the drop itself is caught for the whole window, below
  }

  function howItWorks() {
    return h('ul', { class: 'how' },
      h('li', null, 'One file per book, a folder of chapter files for each book, or a mix: the app works out which is which, and you can change it.'),
      h('li', null, 'Chapters are found from headings such as “Chapter 12”, “Prologue”, “Part Two” or “# A Title”. Scene breaks are lines such as *** or #, or a wider gap between paragraphs.'),
      h('li', null, 'You see every book and chapter before anything is saved, and can fix titles, join chapters that were split by mistake, or leave some out.'),
      h('li', null, 'Word files: in Word, choose File › Save As, pick “Plain Text (.txt)” and, if it asks, “Unicode (UTF-8)”. Then add the .txt file.'),
      h('li', null, 'A copy of every imported file is kept in the library’s originals folder.'));
  }

  function skippedNote() {
    if (!imp.skipped.length) return null;
    const word = imp.skipped.some((p) => WORD_FILE.test(p));
    return h('div', { class: 'note', style: 'margin-top:16px' },
      word ? h('p', null, 'Word files can’t be read directly. In Word, choose File › Save As, pick “Plain Text (.txt)” and, if it asks, “Unicode (UTF-8)”. Then add the .txt file.') : null,
      h('p', null, 'Left out: ' + listOf(imp.skipped, 8) + '.'));
  }

  // The files in a drop, including everything inside dropped folders. The folder entries have to
  // be collected straight away, while the drop is still happening.
  function filesFromDrop(dt) {
    const entries = Array.from(dt.items || [])
      .map((i) => (i.kind === 'file' && i.webkitGetAsEntry ? i.webkitGetAsEntry() : null))
      .filter(Boolean);
    if (!entries.length) return Promise.resolve(Array.from(dt.files || []).map((file) => ({ file, path: file.name })));
    const out = [];
    const walk = async (entry, prefix) => {
      if (entry.isFile) {
        const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
        out.push({ file, path: prefix + entry.name });
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        for (;;) {
          const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
          if (!batch.length) break;
          for (const e of batch) await walk(e, prefix + entry.name + '/');
        }
      }
    };
    return (async () => {
      for (const e of entries) await walk(e, '');
      return out;
    })();
  }

  async function takeFiles(list) {
    if (!list.length) return;
    const known = new Set(imp.files.map((f) => f.path));
    const skipped = [];
    let added = 0;
    for (const { file, path } of list) {
      const name = path.split('/').pop();
      if (name.startsWith('.') || name.startsWith('~$') || /^(desktop\.ini|thumbs\.db)$/i.test(name)) continue;
      if (!TEXT_FILE.test(name)) {
        skipped.push(path);
        continue;
      }
      if (known.has(path)) continue;
      if (file.size > 50 * 1024 * 1024) {
        skipped.push(path + ' (over 50 MB)');
        continue;
      }
      let decoded;
      try {
        decoded = P.decode(new Uint8Array(await file.arrayBuffer()));
      } catch {
        skipped.push(path + ' (could not be read)');
        continue;
      }
      if (!P.countWords(decoded.text)) {
        skipped.push(path + ' (empty)');
        continue;
      }
      imp.files.push({ path, name, text: decoded.text, encoding: decoded.encoding });
      known.add(path);
      added++;
    }
    imp.skipped = Array.from(new Set(imp.skipped.concat(skipped)));
    if (added) sortIntoBooks();
    if (location.hash !== '#/import') {
      if (!added) return toast('Only text files (.txt or .md) can be imported.');
      location.hash = '#/import';
    } else {
      drawImport();
    }
    if (added) toast('Read ' + plural(added, 'file') + '. Check the books below, then add them to the library.');
    else if (skipped.length) toast('Only text files (.txt or .md) can be imported.');
  }

  // Sorts the files into books (this resets any changes made on the page).
  function sortIntoBooks() {
    imp.books = P.planImport(imp.files, imp.mode).map((g) => {
      const bk = { title: g.title, number: g.number, files: g.files, rule: 'auto', keepFront: 'auto', status: 'written', include: true, open: false };
      build(bk);
      return bk;
    });
    imp.books.sort((a, b) => (a.number == null) - (b.number == null) || (a.number || 0) - (b.number || 0) || P.naturalCompare(a.title, b.title));
  }

  // Splits one book's files into chapters (this resets changes made to its chapters).
  function build(bk) {
    bk.result = P.buildBook(bk.files, { rule: bk.rule, keepFront: bk.keepFront });
    bk.chapters = bk.result.chapters.map((c) => Object.assign({}, c, { include: true }));
    bk.edited = false;
    bk.reading = null;
  }

  function arrangement() {
    return h('div', { class: 'opts', style: 'margin-top:26px' },
      h('label', { class: 'label' }, 'How the files fit together',
        h('select', {
          class: 'field',
          'data-key': 'mode',
          value: imp.mode,
          onchange: (e) => {
            imp.mode = e.target.value;
            sortIntoBooks();
            drawImport();
            view.querySelector('[data-key="mode"]').focus();
          }
        }, ARRANGEMENTS.map(([v, t]) => h('option', { value: v }, t)))),
      h('p', { class: 'small grow' }, plural(imp.files.length, 'file') + ' read, making ' + plural(imp.books.length, 'book') + '. Changing how the files fit together starts the checking over.'));
  }

  function bookCard(bk) {
    bk.el = h('section', { class: 'card' + (bk.include ? '' : ' is-off'), 'aria-label': 'Book: ' + (bk.title || 'untitled') });
    bk.el.replaceChildren(...cardParts(bk));
    return bk.el;
  }

  // Draws a book's card again, keeping the keyboard focus on the same control where it can.
  function redrawCard(bk, focusKey, altKey) {
    const active = document.activeElement;
    const key = focusKey || (bk.el.contains(active) && active.dataset ? active.dataset.key : null);
    bk.el.className = 'card' + (bk.include ? '' : ' is-off');
    bk.el.replaceChildren(...cardParts(bk));
    updateFoot();
    let el = key && bk.el.querySelector('[data-key="' + key + '"]');
    if ((!el || el.disabled) && altKey) el = bk.el.querySelector('[data-key="' + altKey + '"]');
    if (el && !el.disabled) el.focus();
  }

  function cardParts(bk) {
    const r = bk.result;
    const select = (key, label, value, options, onchange) => h('label', { class: 'label' }, label,
      h('select', { class: 'field', 'data-key': key, value, onchange: (e) => onchange(e.target.value) },
        options.map(([v, t]) => h('option', { value: v }, t))));
    bk.dupEl = h('div');
    bk.sumEl = h('p', { class: 'sub' });
    const shelf = library ? library.books : [];
    if (bk.into && library && !shelf.some((b) => b.id === bk.into)) bk.into = null; // that book has gone
    const parts = [
      h('div', { class: 'card-head' },
        h('label', { class: 'check' },
          h('input', {
            type: 'checkbox',
            checked: bk.include,
            'data-key': 'include',
            onchange: (e) => {
              bk.include = e.target.checked;
              bk.el.classList.toggle('is-off', !bk.include);
              updateFoot();
            }
          }),
          bk.into ? 'Add these chapters' : 'Add this book'),
        shelf.length
          ? h('label', { class: 'label' }, 'Add to',
            h('select', {
              class: 'field',
              'data-key': 'into',
              value: bk.into || '',
              onchange: (e) => setInto(bk, e.target.value || null)
            },
            h('option', { value: '' }, 'A new book'),
            shelf.map((b) => h('option', { value: b.id }, bookName(b) + (b.chapterCount ? ' (' + plural(b.chapterCount, 'chapter') + ')' : ' (nothing written yet)')))))
          : null,
        bk.into ? null : [
          h('label', { class: 'label grow' }, 'Title',
            h('input', {
              class: 'field title-field',
              value: bk.title,
              maxlength: '200',
              'data-key': 'title',
              oninput: (e) => {
                bk.title = e.target.value;
                showDuplicate(bk);
                updateFoot();
              }
            })),
          h('label', { class: 'label narrow' }, 'Book number',
            h('input', {
              class: 'field field-num',
              type: 'number',
              min: '0',
              max: '9999',
              step: '1',
              value: bk.number != null ? String(bk.number) : '',
              'data-key': 'number',
              oninput: (e) => {
                const v = e.target.value.trim();
                bk.number = v === '' ? null : Number(v);
              }
            }))]),
      bk.dupEl,
      bk.sumEl,
      h('div', { class: 'opts' },
        select('rule', 'Find chapters by', bk.rule, RULES, (v) => {
          bk.rule = v;
          build(bk);
          redrawCard(bk);
        }),
        r.frontWords
          ? select('front', 'Text before the first chapter (' + plural(r.frontWords, 'word') + ')', bk.keepFront,
            [['auto', 'Work it out (keep it if it reads like story)'], ['keep', 'Keep it, as an opening'], ['drop', 'Leave it out']],
            (v) => {
              bk.keepFront = v;
              build(bk);
              redrawCard(bk);
            })
          : null,
        select('status', 'Mark every chapter as', bk.status, STATUSES, (v) => { bk.status = v; })),
      r.warnings.length ? h('div', { class: 'note', style: 'margin-top:12px' }, h('ul', null, r.warnings.map((w) => h('li', null, w)))) : null,
      fileList(bk),
      chapterList(bk)
    ];
    showDuplicate(bk);
    showSummary(bk);
    return parts.filter(Boolean);
  }

  function showSummary(bk) {
    const kept = bk.chapters.filter((c) => c.include);
    const left = bk.chapters.length - kept.length;
    bk.sumEl.textContent = [
      plural(kept.length, 'chapter') + (left ? ' (' + left + ' left out)' : ''),
      plural(kept.reduce((a, c) => a + c.words, 0), 'word'),
      plural(kept.reduce((a, c) => a + c.scenes, 0), 'scene')
    ].join(' · ') + '. ' + bk.result.ruleNote;
  }

  // Chapters can go into a book that's already on the shelf (id), or make a new book (null).
  function setInto(bk, id) {
    bk.into = id;
    redrawCard(bk, 'into');
    loadTarget(bk);
  }

  // The chapters already in the book being added to, to say where the new ones go.
  async function loadTarget(bk) {
    if (!bk.into || (bk.target && bk.target.id === bk.into)) return;
    try {
      const b = await api('GET', '/api/books/' + bk.into);
      bk.target = { id: b.id, chapters: b.chapters.map((c) => ({ label: c.label, title: c.title })) };
      showDuplicate(bk);
    } catch { /* the note just says less */ }
  }

  // Under the title: a warning when a book of that name is on the shelf already, or, when the
  // chapters are going into a book, where they'll go and whether some seem to be there already.
  function showDuplicate(bk) {
    if (!bk.dupEl) return;
    if (bk.into) return showTarget(bk);
    const t = bk.title.trim().toLowerCase();
    const same = library && t && library.books.find((b) => b.title.trim().toLowerCase() === t);
    if (!same) return bk.dupEl.replaceChildren();
    bk.dupEl.replaceChildren(h('div', { class: 'note', style: 'margin-top:10px' },
      h('p', null, same.chapterCount
        ? 'There’s already a book called “' + same.title + '” on the shelf. Adding this one makes a second copy. If these are new chapters for it, add them to it instead; if it’s the same book, untick “Add this book”.'
        : 'You’re planning a book called “' + same.title + '”. Add these chapters to it, so they join its plans.'),
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { type: 'button', class: 'btn btn-s', 'data-key': 'use-same', onclick: () => setInto(bk, same.id) }, 'Add these chapters to “' + shorten(same.title, 40) + '”'))));
  }

  function showTarget(bk) {
    const b = library && library.books.find((x) => x.id === bk.into);
    if (!b) return bk.dupEl.replaceChildren();
    const t = bk.target && bk.target.id === b.id ? bk.target : null;
    const lines = [];
    let twice = [];
    if (!b.chapterCount) lines.push('They’ll be the first chapters of “' + b.title + '”.');
    else if (!t) lines.push('They go after the last chapter of “' + b.title + '”.');
    else {
      const last = t.chapters[t.chapters.length - 1];
      lines.push('They go after ' + last.label + (last.title ? ': ' + last.title : '') + ', the last chapter of “' + b.title + '” now.');
      const have = new Set(t.chapters.map((c) => c.label));
      twice = bk.chapters.filter((c) => c.include && c.label !== 'Chapter' && have.has(c.label)).map((c) => c.label);
      if (twice.length === 1) lines.push(twice[0] + ' is already in the book. Adding it again makes a second copy, so untick it below if it’s the same chapter.');
      else if (twice.length) lines.push(listOf(twice, 5) + ' are already in the book. Adding them again makes second copies, so untick them below if they’re the same chapters.');
    }
    bk.dupEl.replaceChildren(h('div', { class: twice.length ? 'note' : 'note note-plain', style: 'margin-top:10px' }, lines.map((l) => h('p', null, l))));
  }

  function fileList(bk) {
    const f = bk.files;
    if (f.length === 1) return h('p', { class: 'small', style: 'margin-top:8px' }, 'From ' + f[0].path + (f[0].encoding !== 'UTF-8' ? ' (' + f[0].encoding + ')' : ''));
    return h('details', { style: 'margin-top:8px' },
      h('summary', null, 'From ' + plural(f.length, 'file') + ', in this order'),
      h('ol', { class: 'files-list' }, f.map((x) => h('li', null, x.path))));
  }

  function chapterList(bk) {
    const det = h('details', { class: 'preview', open: bk.open });
    det.append(h('summary', null, 'Check the chapters one by one'));
    const fill = () => {
      if (det.open && det.childElementCount === 1) det.append(chapterGrid(bk));
    };
    det.addEventListener('toggle', () => {
      bk.open = det.open;
      fill();
    });
    fill();
    return det;
  }

  function chapterGrid(bk) {
    const body = h('tbody');
    let part = null;
    bk.chapters.forEach((c, i) => {
      const key = c.part ? c.part.name + '\u0000' + c.part.title : null;
      if (key !== part) {
        part = key;
        if (c.part) body.append(h('tr', { class: 'part-row' }, h('th', { colspan: '7', scope: 'colgroup' }, c.part.name + (c.part.title ? ': ' + c.part.title : ''))));
      }
      body.append(importRow(bk, c, i));
      if (bk.reading === i) {
        body.append(h('tr', { class: 'text-row' }, h('td', { colspan: '7' },
          h('div', { class: 'text-box', tabindex: '0', role: 'region', 'aria-label': 'Text of ' + c.label }, prose(c.text)))));
      }
    });
    const reset = () => {
      build(bk);
      redrawCard(bk, 'rule');
      toast('The chapters of “' + bk.title + '” are back to how they were found.');
    };
    return h('div', null,
      bk.edited ? h('div', { class: 'row', style: 'margin:10px 0 4px' }, h('button', { type: 'button', class: 'btn btn-s', 'data-key': 'reset', onclick: reset }, 'Undo my changes to these chapters')) : null,
      h('div', { class: 'table-wrap' }, h('table', { class: 't t-import' },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, h('span', { class: 'visually-hidden' }, 'Add')),
          h('th', { scope: 'col' }, 'Chapter'),
          h('th', { scope: 'col' }, 'Title'),
          h('th', { scope: 'col', class: 'num' }, 'Words'),
          h('th', { scope: 'col', class: 'num' }, 'Scenes'),
          h('th', { scope: 'col', class: 'first' }, 'Starts with'),
          h('th', { scope: 'col' }, h('span', { class: 'visually-hidden' }, 'Changes')))),
        body)));
  }

  function importRow(bk, c, i) {
    const tr = h('tr', { class: c.include ? null : 'is-off' },
      h('td', null, h('input', {
        type: 'checkbox',
        checked: c.include,
        'data-key': 'inc-' + i,
        'aria-label': 'Add ' + c.label,
        onchange: (e) => {
          c.include = e.target.checked;
          tr.classList.toggle('is-off', !c.include);
          showSummary(bk);
          if (bk.into) showDuplicate(bk);
          updateFoot();
        }
      })),
      labelCell(c),
      h('td', null, h('input', {
        class: 'field',
        value: c.title,
        maxlength: '300',
        placeholder: 'No title',
        'data-key': 'title-' + i,
        'aria-label': 'Title of ' + c.label,
        oninput: (e) => { c.title = e.target.value; }
      })),
      h('td', { class: 'num' }, fmt(c.words)),
      h('td', { class: 'num' }, fmt(c.scenes)),
      h('td', { class: 'first' }, c.firstLine),
      h('td', { class: 'acts' },
        iconButton('eye', 'Show the text of ' + c.label, () => {
          bk.reading = bk.reading === i ? null : i;
          redrawCard(bk, 'read-' + i);
        }, { 'data-key': 'read-' + i, 'aria-pressed': bk.reading === i ? 'true' : 'false' }),
        iconButton('join', 'Join ' + c.label + ' onto the chapter above', () => join(bk, i), { 'data-key': 'join-' + i, disabled: i === 0 }),
        iconButton('up', 'Move ' + c.label + ' up', () => move(bk, i, -1), { 'data-key': 'up-' + i, disabled: i === 0 }),
        iconButton('down', 'Move ' + c.label + ' down', () => move(bk, i, 1), { 'data-key': 'down-' + i, disabled: i === bk.chapters.length - 1 })));
    return tr;
  }

  // Joins a chapter onto the one before it, with its heading put back as ordinary text.
  function join(bk, i) {
    const prev = bk.chapters[i - 1];
    const cur = bk.chapters[i];
    const text = [prev.text, cur.raw, cur.text].filter((s) => s && s.trim()).join('\n\n');
    Object.assign(prev, P.chapterStats(text), { text });
    bk.chapters.splice(i, 1);
    bk.edited = true;
    bk.reading = null;
    redrawCard(bk, 'title-' + (i - 1));
    toast(cur.label + ' is now part of ' + prev.label + '.');
  }

  function move(bk, i, d) {
    const j = i + d;
    [bk.chapters[i], bk.chapters[j]] = [bk.chapters[j], bk.chapters[i]];
    bk.edited = true;
    bk.reading = null;
    redrawCard(bk, (d < 0 ? 'up-' : 'down-') + j, (d < 0 ? 'down-' : 'up-') + j);
  }

  function importFoot() {
    imp.foot = h('div', { class: 'sticky-foot' });
    updateFoot();
    return imp.foot;
  }

  function updateFoot() {
    if (!imp.foot) return;
    const books = imp.books.filter((b) => b.include);
    const chapters = books.flatMap((b) => b.chapters.filter((c) => c.include));
    const words = chapters.reduce((a, c) => a + c.words, 0);
    const blocked = books.some((b) => (!b.into && !b.title.trim()) || !b.chapters.some((c) => c.include));
    const fresh = books.filter((b) => !b.into).length;
    const into = books.length - fresh;
    const label = !into ? 'Add ' + plural(fresh, 'book') + ' to the library'
      : !fresh ? 'Add the chapters'
        : 'Add ' + plural(fresh, 'new book') + ' and the chapters';
    const sums = [fresh ? plural(fresh, 'new book') : null, into ? 'adding to ' + plural(into, 'book') + ' on the shelf' : null,
      plural(chapters.length, 'chapter'), plural(words, 'word')].filter(Boolean).join(' · ');
    imp.foot.replaceChildren(
      h('p', { class: 'small' },
        books.length ? sums.charAt(0).toUpperCase() + sums.slice(1) : 'No books ticked.',
        blocked ? ' Every new book needs a title, and every book at least one chapter.' : ''),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn', onclick: startOver, disabled: imp.busy }, 'Start over'),
        h('button', { type: 'button', class: 'btn btn-p', onclick: doImport, disabled: imp.busy || !books.length || blocked },
          imp.busy ? 'Adding…' : label)));
  }

  function startOver() {
    Object.assign(imp, { files: [], skipped: [], mode: 'auto', books: [], busy: false, foot: null });
    drawImport();
  }

  async function doImport() {
    const books = imp.books.filter((b) => b.include);
    const badNumber = books.find((b) => !b.into && b.number != null && !(Number.isInteger(b.number) && b.number >= 0 && b.number <= 9999));
    if (badNumber) return toast('The book number for “' + badNumber.title + '” has to be a whole number.');
    const payload = {
      books: books.map((b) => ({
        into: b.into || undefined,
        title: b.title.trim(),
        number: b.number,
        chapters: b.chapters.filter((c) => c.include).map((c) => ({
          kind: c.kind, number: c.number, name: c.name || '', title: c.title.trim(), part: c.part, text: c.text, status: b.status
        })),
        sources: b.files.map((f) => ({ path: f.path, text: f.text }))
      }))
    };
    imp.busy = true;
    updateFoot();
    try {
      const r = await api('POST', '/api/import', payload);
      Object.assign(imp, { files: [], skipped: [], mode: 'auto', books: [], busy: false, foot: null });
      const added = r.books.filter((x) => x.added != null);
      const made = r.books.length - added.length;
      toast([made ? 'Added ' + plural(made, 'book') + ' to the library' : null]
        .concat(added.map((x) => plural(x.added, 'chapter') + ' added to “' + x.title + '”')).filter(Boolean).join('. ') + '.', 7000);
      location.hash = !made && added.length === 1 ? '#/book/' + added[0].id : '#/';
    } catch (e) {
      imp.busy = false;
      updateFoot();
      toast(e.message, 9000);
    }
  }

  // Text files dropped anywhere in the app go to the import page; dropping elsewhere than a
  // cover never makes the browser open the file instead.
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    document.querySelectorAll('.drop.is-over').forEach((z) => z.classList.remove('is-over'));
    filesFromDrop(e.dataTransfer).then(takeFiles).catch((err) => toast('Those files could not be read: ' + err.message));
  });
  window.addEventListener('beforeunload', (e) => {
    if (imp.files.length && !imp.busy) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  /* ---------- Search ---------- */

  const S = window.Search;
  const searchBox = document.getElementById('search');
  // The search page: what's searched for, which part of the results shows, whether retconned
  // facts are included, the last answer, the retcon check and examples (start), and the parts
  // of the page they're drawn in.
  const srch = { q: '', show: 'all', retcons: false, seq: 0, answer: null, start: null, allChecks: false, els: null, fromBox: false };
  const PARTS = ['wiki', 'chapters', 'planning'];
  const upFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // The address of a search.
  function searchHref(q, show, retcons) {
    const p = new URLSearchParams();
    if (q && q.trim()) p.set('q', q.trim());
    if (show && show !== 'all') p.set('show', show);
    if (retcons) p.set('retcons', '1');
    const s = p.toString();
    return '#/search' + (s ? '?' + s : '');
  }

  // The address of a page opened from the search, which marks the search's words on it.
  function foundHref(base, more) {
    const p = new URLSearchParams({ find: srch.q.trim() });
    for (const k in more || {}) if (more[k] != null) p.set(k, more[k]);
    return base + '?' + p.toString();
  }

  // Text with the parts at marks ([start, end] pairs) marked.
  function marked(text, marks) {
    const out = [];
    let at = 0;
    for (const [a, b] of marks || []) {
      if (a < at || b > text.length) continue;
      if (a > at) out.push(text.slice(at, a));
      out.push(h('mark', null, text.slice(a, b)));
      at = b;
    }
    if (at < text.length) out.push(text.slice(at));
    return out;
  }

  let typing = 0;
  // Searches for q: on the search page in place (the address changes without adding a step to
  // go back through), and from anywhere else by going to the search page.
  function searchFor(q) {
    clearTimeout(typing);
    if (!location.hash.startsWith('#/search')) {
      if (q.trim()) {
        srch.fromBox = true;
        location.hash = searchHref(q, 'all', srch.retcons);
      }
      return;
    }
    if (q === srch.q && srch.els && srch.els.results.isConnected) return;
    srch.q = q;
    history.replaceState(null, '', searchHref(q, srch.show, srch.retcons));
    runSearch();
  }

  // Puts q in the search box and searches for it.
  function goSearch(q) {
    searchBox.value = q;
    searchBox.focus();
    searchFor(q);
  }

  // Adds a filter, or a word in quotes, to what's in the search box.
  function addToSearch(code) {
    const v = searchBox.value.trim();
    goSearch(v.split(/\s+/).includes(code) ? v : (v ? v + ' ' : '') + code);
  }

  searchBox.addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(() => searchFor(searchBox.value), 250);
  });
  searchBox.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    searchFor(searchBox.value);
  });
  // "/" anywhere but in a field goes to the search box.
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const a = document.activeElement;
    if (a && (/^(input|select|textarea)$/i.test(a.tagName) || a.isContentEditable)) return;
    if (document.querySelector('dialog[open]')) return;
    e.preventDefault();
    searchBox.focus();
    searchBox.select();
  });

  // The search page: what was found, grouped by where it lives, with the retcon check and the
  // ways to narrow a search beside it. What's searched for is typed in the box at the top.
  function showSearch(params) {
    ++renderId; // nothing still loading for another page can draw over this one
    srch.q = params.get('q') || '';
    srch.show = PARTS.includes(params.get('show')) ? params.get('show') : 'all';
    srch.retcons = params.get('retcons') === '1';
    // Arrived here by typing in the box on another page? Then whoever is typing stays in the box,
    // and what's in it now (it may have more in it than the address) is what's searched for.
    const typingHere = srch.fromBox && document.activeElement === searchBox;
    srch.fromBox = false;
    if (typingHere) {
      freshPage = false;
      if (searchBox.value !== srch.q) {
        srch.q = searchBox.value;
        history.replaceState(null, '', searchHref(srch.q, srch.show, srch.retcons));
      }
    } else {
      clearTimeout(typing);
      searchBox.value = srch.q;
    }
    const els = srch.els = {
      head: h('h1', { class: 'h1 search-h' }),
      bar: h('div', { class: 'search-bar' }),
      notes: h('div', { class: 'search-notes' }),
      results: h('div', { class: 'search-results' }),
      status: h('p', { class: 'visually-hidden', role: 'status' }),
      check: h('section', { class: 'rcheck', 'aria-labelledby': 'rcheck-h' }),
      tips: h('section', { class: 'stips', 'aria-labelledby': 'stips-h' })
    };
    paint(h('div', { class: 'search' },
      h('div', { class: 'search-main' }, els.head, els.bar, els.notes, els.results, els.status),
      h('aside', { class: 'search-side', 'aria-label': 'Retcon check and search tips' }, els.check, els.tips)));
    if (typingHere) window.scrollTo(0, 0);
    else if (!srch.q.trim()) searchBox.focus();
    drawCheck();
    drawTips();
    loadSearchStart(els);
    runSearch();
  }

  // Asks the server what the search finds, and draws it. An answer that comes back after a
  // newer search was started is dropped.
  async function runSearch() {
    const els = srch.els;
    if (!els || !els.results.isConnected) return;
    const seq = ++srch.seq;
    const q = srch.q.trim();
    setTitle(q ? q + ' · Search' : 'Search');
    if (S.parse(q).empty) {
      srch.answer = null;
      drawResults();
      return;
    }
    let r;
    try {
      r = await api('GET', '/api/search?q=' + encodeURIComponent(q) + (srch.retcons ? '&retcons=1' : ''));
    } catch (e) {
      if (seq !== srch.seq || !els.results.isConnected) return;
      srch.answer = null;
      fillEl(els.head, 'Search');
      fillEl(els.bar);
      fillEl(els.notes);
      fillEl(els.results, h('div', { class: 'note note-red' }, e.message));
      return;
    }
    if (seq !== srch.seq || !els.results.isConnected) return;
    srch.answer = r;
    drawResults();
  }

  function drawResults() {
    const els = srch.els, r = srch.answer, q = srch.q.trim();
    if (!r) {
      fillEl(els.head, 'Search your whole world');
      fillEl(els.bar);
      fillEl(els.notes);
      fillEl(els.results, h('p', { class: 'search-empty' }, 'Type a name, a place, a word from a chapter or a fact into the box at the top. What it finds shows here as you type.'));
      els.status.textContent = '';
      return;
    }
    const n = { wiki: r.wiki.length, chapters: r.chapters.length, planning: r.planning.length };
    const total = n.wiki + n.chapters + n.planning;
    fillEl(els.head,
      total ? [h('span', { class: 'n' }, fmt(total)), total === 1 ? ' result for ' : ' results for '] : 'Nothing found for ',
      h('span', { class: 'search-q' }, '“' + q + '”'));
    const chip = (k, label, count) => h('button', {
      type: 'button', class: 'schip', 'data-show': k, 'aria-pressed': String(srch.show === k), onclick: () => showPart(k)
    }, label, h('span', { class: 'schip-n' }, fmt(count)));
    fillEl(els.bar,
      h('div', { class: 'schips', role: 'group', 'aria-label': 'Show' },
        chip('all', 'All', total), chip('wiki', 'Wiki', n.wiki), chip('chapters', 'Chapters', n.chapters), chip('planning', 'Planning', n.planning)),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: srch.retcons, onchange: (e) => setRetcons(e.target.checked) }),
        'Include retconned facts'));
    fillEl(els.notes, r.notes.map((t) => h('p', { class: 'note' }, t)));
    const shows = (k) => srch.show === 'all' || srch.show === k;
    const groups = [
      shows('wiki') && n.wiki ? resultGroup('wiki', 'Wiki', n.wiki, r.cut.wiki, r.wiki.map(wikiHit)) : null,
      shows('chapters') && n.chapters ? resultGroup('chapters', 'Chapters', n.chapters, false, chapterHits(r.chapters)) : null,
      shows('planning') && n.planning ? resultGroup('planning', 'Planning', n.planning, r.cut.planning, r.planning.map(planHit)) : null
    ].filter(Boolean);
    fillEl(els.results, groups.length ? groups
      : total ? h('p', { class: 'search-empty' }, 'Nothing in this part. Choose All to see the rest.')
        : r.notes.length ? null
          : h('p', { class: 'search-empty' }, 'Nothing in the wiki, the chapters or planning matches. Words are found from their start, so “thorn” finds Thornwick, and words in quotes only as whole words.'));
    els.status.textContent = total ? plural(total, 'result') : 'Nothing found';
  }

  function showPart(k) {
    srch.show = k;
    history.replaceState(null, '', searchHref(srch.q, k, srch.retcons));
    drawResults();
    const b = srch.els.bar.querySelector('[data-show="' + k + '"]');
    if (b) b.focus();
  }

  async function setRetcons(on) {
    srch.retcons = on;
    history.replaceState(null, '', searchHref(srch.q, srch.show, on));
    await runSearch();
    const box = srch.els && srch.els.bar.querySelector('input[type="checkbox"]');
    if (box) box.focus();
  }

  function resultGroup(k, name, count, cut, items) {
    return h('section', { class: 'sgroup', 'aria-labelledby': 'sg-' + k },
      h('h2', { class: 'sgroup-h', id: 'sg-' + k }, name, h('span', { class: 'sgroup-n' }, fmt(count))),
      items,
      cut ? h('p', { class: 'small' }, 'Only the first ' + fmt(count) + ' are shown. Add a word or a filter to narrow it down.') : null);
  }

  // One result: its title and what it is on a line, and an excerpt under them.
  function hitLink(href, x, sub, red) {
    return h('a', { class: 'hit', href },
      h('span', { class: 'hit-top' },
        h('span', { class: 'hit-title' }, marked(x.title, x.titleMarks)),
        h('span', { class: 'hit-sub' + (red ? ' is-red' : '') }, sub)),
      x.excerpt ? h('span', { class: 'hit-text' }, marked(x.excerpt.text, x.excerpt.marks)) : null);
  }

  function wikiHit(x) {
    const href = foundHref('#/wiki/page/' + x.page.id);
    if (x.kind === 'event') return hitLink(href, x, ['On the timeline', x.year, x.book ? bookName(x.book) : null].filter((v) => v != null).join(' · '));
    if (x.kind === 'retcon') return hitLink(href, x, 'Retconned' + (x.at ? ' on ' + dayText(x.at) : ''), true);
    return hitLink(href, x, upFirst(W.category(x.page.category).one) + ', ' + (x.page.status === 'draft' ? 'draft' : 'canon'));
  }

  function planHit(x) {
    let sub, item;
    if (x.kind === 'idea') {
      sub = ['Idea, ' + (x.state === 'open' ? 'in pencil' : x.state), x.book ? bookName(x.book) : 'Whole series'].join(' · ');
      item = 'idea-' + x.id;
    } else if (x.kind === 'scene') {
      sub = ['Scene card', x.book ? bookName(x.book) : null, x.chapter != null ? 'Chapter ' + x.chapter : null, x.done ? 'Written' : null].filter(Boolean).join(' · ');
      item = 'card-' + x.id;
    } else {
      sub = 'Plot thread' + (x.resolved ? ' · Wrapped up' : '');
      item = 'thread-' + x.id;
    }
    const view = x.kind !== 'thread' && x.book ? x.book.id : 'all';
    return hitLink(foundHref('#/plan/' + view, { item }), x, sub);
  }

  // The paragraphs the retcon check found old wording in, by "chapter id:paragraph number".
  function retconFlags() {
    const out = new Map();
    const c = srch.start && srch.start.check;
    for (const e of (c && c.errata) || []) for (const ch of e.chapters) for (const q of ch.quotes) out.set(ch.id + ':' + q.p, e);
    return out;
  }

  // The chapters found, under their books, each with up to three of its paragraphs.
  function chapterHits(list) {
    const words = S.parse(srch.q).words.length;
    const flags = retconFlags();
    const out = [];
    let book = null;
    for (const c of list) {
      if (!book || book.id !== c.book.id) {
        book = c.book;
        out.push(h('h3', { class: 'sgroup-book' }, bookName(book)));
      }
      const base = '#/read/' + c.book.id + '/' + c.id;
      const sub = !words ? STATUS_NAME[c.status] || '' : !c.passages ? 'In its title' : words === 1 ? plural(c.count, 'mention') : plural(c.passages, 'passage');
      out.push(h('div', { class: 'hit hit-ch' },
        h('a', { class: 'hit-top', href: foundHref(base) },
          h('span', { class: 'hit-title' }, marked(c.title, c.titleMarks)),
          h('span', { class: 'hit-sub' }, sub)),
        c.excerpts.map((e) => {
          const flag = flags.get(c.id + ':' + e.p);
          return h('a', { class: 'hit-text hit-para', href: foundHref(base, { p: e.p }) },
            marked(e.text, e.marks),
            flag ? h('span', { class: 'hit-flag' }, 'Retcon check: ' + flag.page.title + '’s ' + flag.fact.toLowerCase() + ' became “' + flag.now + '”') : null);
        }),
        c.passages > c.excerpts.length
          ? h('a', { class: 'hit-more', href: foundHref(base) }, plural(c.passages - c.excerpts.length, 'more passage') + ' in this chapter')
          : null));
    }
    return out;
  }

  // The retcon check and the examples to try, drawn again once they're in.
  async function loadSearchStart(els) {
    let d;
    try {
      d = await api('GET', '/api/search/start');
    } catch (e) {
      if (els === srch.els && els.check.isConnected && !srch.start) fillEl(els.check, checkHead(), h('p', null, e.message));
      return;
    }
    srch.start = d;
    if (els !== srch.els || !els.check.isConnected) return;
    drawCheck();
    drawTips();
    // The chapters found can show which of their paragraphs the check is about.
    const busy = els.bar.contains(document.activeElement) || els.results.contains(document.activeElement);
    if (srch.answer && srch.answer.chapters.length && !busy) drawResults();
  }

  const checkHead = () => h('h2', { class: 'side-h rcheck-h', id: 'rcheck-h' }, 'Retcon check');

  // Retconned facts whose old wording chapters may still have.
  function drawCheck() {
    const box = srch.els.check;
    const c = srch.start && srch.start.check;
    if (!c) return fillEl(box, checkHead(), h('p', { class: 'small' }, 'Looking through the chapters…'));
    if (!c.retcons) return fillEl(box, checkHead(), h('p', { class: 'small' }, 'When you change a fact on a wiki page and keep the change as a retcon, chapters that may still have the old wording show here.'));
    if (!c.errata.length) return fillEl(box, checkHead(), h('p', { class: 'small' }, 'Checked ' + plural(c.retcons, 'retcon') + ': no chapter seems to still have the old wording.'));
    const shown = srch.allChecks ? c.errata : c.errata.slice(0, 3);
    fillEl(box, checkHead(), shown.map(retconNote),
      c.errata.length > 3
        ? h('button', {
          type: 'button', class: 'link-btn rcheck-more', 'aria-expanded': String(srch.allChecks),
          onclick: () => {
            srch.allChecks = !srch.allChecks;
            drawCheck();
            box.querySelector('.rcheck-more').focus();
          }
        }, srch.allChecks ? 'Show fewer' : 'Show ' + (c.errata.length - 3) + ' more')
        : null);
  }

  function retconNote(e) {
    const n = e.chapters.length + e.more;
    const q = e.look.map((w) => '"' + w + '"').join(' ');
    return h('div', { class: 'rnote' },
      h('p', null,
        h('a', { href: '#/wiki/page/' + e.page.id }, e.page.title),
        ' · ' + e.fact + ': “' + e.was + '” became “' + e.now + '”' + (e.at ? ' on ' + dayText(e.at) : '') + '. ' +
        (n === 1 ? 'One chapter' : plural(n, 'chapter')) + ' may still say ' + (e.look.length === 1 ? '“' + e.look[0] + '”' : 'the old “' + e.was + '”') + ':'),
      h('ul', { class: 'rnote-list plain' }, e.chapters.map((c) => h('li', null,
        h('a', { href: '#/read/' + c.book.id + '/' + c.id + '?' + new URLSearchParams({ find: q, p: c.quotes[0].p }) },
          h('span', { class: 'rnote-where' }, (c.book.number != null ? 'Book ' + c.book.number + ', ' : '') + c.label),
          h('span', { class: 'rnote-quote' }, marked(c.quotes[0].text, c.quotes[0].marks)))))),
      e.more ? h('p', { class: 'small' }, 'And ' + plural(e.more, 'more chapter') + '.') : null,
      h('button', { type: 'button', class: 'btn btn-s btn-red', onclick: () => goSearch(q) }, 'Search for ' + e.look.map((w) => '“' + w + '”').join(' ')));
  }

  // What can be typed to narrow a search; a click adds it to the box.
  function drawTips() {
    const ex = (srch.start && srch.start.examples) || { names: [], year: null, book: null };
    const word = ex.names.length ? ex.names[0].split(/\s+/)[0] : null;
    const tip = (code, what) => [
      h('button', { type: 'button', class: 'tip', title: 'Add ' + code + ' to the search', onclick: () => addToSearch(code) }, code),
      h('span', null, what)];
    fillEl(srch.els.tips,
      h('h2', { class: 'side-h', id: 'stips-h' }, 'Narrow it down'),
      h('div', { class: 'tips' },
        word ? tip('"' + word + '"', 'In quotes: only that whole word') : null,
        tip('type:person', 'Only people (or place, magic, faction, item, event, culture, lore, idea, scene, thread, chapter)'),
        tip('in:chapters', 'Only your chapters (or in:wiki, in:planning)'),
        tip('status:draft', 'Ideas in pencil, draft pages and chapters, pencilled notes'),
        tip('before:' + (ex.year != null ? ex.year : 400), 'Timeline events before that year (or after:)'),
        ex.book ? tip('book:' + ex.book, 'Only that book') : null),
      ex.names.length
        ? h('p', { class: 'tips-try' }, 'Try', ex.names.map((name) => h('button', { type: 'button', class: 'link-btn', onclick: () => goSearch(name) }, name)))
        : null);
  }

  /* ---------- Marking what a search found ---------- */

  // Marks the words of a search in the text under root (leaving buttons and fields alone).
  // Answers with the marks, in order.
  function markWords(root, words) {
    const m = S.compile(words);
    if (!m || !root) return [];
    const skip = 'button, input, select, textarea, mark, script, style, .findbar';
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && n.parentElement.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const marks = [];
    for (const node of nodes) {
      const text = node.nodeValue;
      const found = m.ranges(S.fold(text));
      if (!found.length) continue;
      const frag = document.createDocumentFragment();
      let at = 0;
      for (const [a, b] of found) {
        if (a > at) frag.append(text.slice(at, a));
        const mk = h('mark', { class: 'found' }, text.slice(a, b));
        marks.push(mk);
        frag.append(mk);
        at = b;
      }
      if (at < text.length) frag.append(text.slice(at));
      node.replaceWith(frag);
    }
    return marks;
  }

  // Marks a search's words on a page opened from it (find is the search), with a bar at the top
  // to go from one mark to the next and back to the search. place(bar) puts the bar on the page;
  // para is the number of a paragraph (data-p) to start at.
  function showFound(root, find, place, para) {
    const words = S.parse(find).words;
    if (!root || !words.length) return;
    const marks = markWords(root, words);
    const what = words.map((w) => (w.exact ? '"' + w.text + '"' : w.text)).join(' ');
    const at = h('span', { class: 'findbar-at', 'aria-live': 'polite' });
    let current = -1;
    const go = (i) => {
      if (current >= 0) marks[current].classList.remove('is-current');
      current = (i + marks.length) % marks.length;
      marks[current].classList.add('is-current');
      marks[current].scrollIntoView({ block: 'center' });
      at.textContent = (current + 1) + ' of ' + marks.length;
    };
    const bar = h('div', { class: 'findbar', role: 'region', 'aria-label': 'Marked from the search' },
      h('span', { class: 'findbar-what' }, marks.length ? 'Marked: ' : 'Not found on this page: ', h('strong', null, what)),
      marks.length
        ? [at,
          h('button', { type: 'button', class: 'btn btn-s', onclick: () => go(current - 1) }, 'Previous'),
          h('button', { type: 'button', class: 'btn btn-s', onclick: () => go(current + 1) }, 'Next')]
        : null,
      h('a', { class: 'btn btn-s', href: searchHref(find, 'all', srch.retcons) }, 'Back to the search'),
      marks.length
        ? h('button', {
          type: 'button', class: 'link-btn', onclick: () => {
            for (const mk of marks) mk.replaceWith(mk.textContent);
            root.normalize();
            bar.remove();
            view.focus({ preventScroll: true });
          }
        }, 'Clear the marks')
        : null);
    place(bar);
    if (!marks.length) return;
    let first = 0;
    if (para != null) {
      const p = root.querySelector('[data-p="' + CSS.escape(String(para)) + '"]');
      const i = p ? marks.findIndex((mk) => p.contains(mk)) : -1;
      if (i >= 0) first = i;
    }
    go(first);
  }

  // Shows a planning item a search found: unfolded if it was folded away, in view and outlined,
  // with the search's words marked in it and its edit button focused.
  function foundInPlan(item, find) {
    const m = /^(idea|card|thread)-([a-z0-9]+)$/.exec(item || '');
    if (!m) return;
    const key = m[1] === 'thread' ? m[0] : m[0] + '-edit';
    const look = () => view.querySelector('[data-key="' + CSS.escape(key) + '"]');
    let btn = look();
    if (!btn) {
      if (m[1] === 'idea') plan.showIdeas = true;
      else if (m[1] === 'card') plan.showDone = true;
      else plan.showWrapped = true;
      fillPlanning();
      btn = look();
    }
    if (!btn) return toast('That item isn’t in planning any more.');
    const box = btn.closest('.slip, .icard, tr') || btn;
    box.classList.add('is-found');
    if (find) markWords(box, S.parse(find).words);
    box.scrollIntoView({ block: 'center' });
    btn.focus({ preventScroll: true });
  }

  /* ---------- Light and dark pages ---------- */

  const themeBtn = document.getElementById('theme-btn');
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const currentTheme = () => document.documentElement.dataset.theme || (darkQuery.matches ? 'dark' : 'light');
  function showTheme() {
    const dark = currentTheme() === 'dark';
    const label = dark ? 'Switch to light pages' : 'Switch to dark pages';
    themeBtn.classList.toggle('is-dark', dark);
    themeBtn.setAttribute('aria-label', label);
    themeBtn.title = label;
  }
  // Switching to whatever the computer is set to goes back to following the computer.
  themeBtn.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    const follow = next === (darkQuery.matches ? 'dark' : 'light');
    try {
      if (follow) localStorage.removeItem('wpt-theme');
      else localStorage.setItem('wpt-theme', next);
    } catch { /* storage blocked: the choice lasts until the page is closed */ }
    if (follow) delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
    showTheme();
  });
  darkQuery.addEventListener('change', showTheme);
  showTheme();

  /* ---------- Pages ---------- */

  function route() {
    const hash = location.hash || '#/';
    const cut = hash.indexOf('?');
    const where = cut < 0 ? hash : hash.slice(0, cut);
    const params = new URLSearchParams(cut < 0 ? '' : hash.slice(cut + 1));
    const section = where.startsWith('#/search') ? 'search' : where.startsWith('#/import') ? 'import' : where.startsWith('#/plan') ? 'planning' :
      where.startsWith('#/wiki') ? 'wiki' : where.startsWith('#/map') ? 'map' : where === '#/backups' ? '' : 'books';
    document.querySelectorAll('.tabs .tab').forEach((a) => {
      if (a.dataset.tab !== section) a.removeAttribute('aria-current');
      else a.setAttribute('aria-current', where === '#/' || where === '#/import' || where === '#/wiki' || section === 'planning' || section === 'map' ? 'page' : 'true');
    });
    // The search box shows a search on the search page only (unless it's being typed in).
    if (section !== 'search' && document.activeElement !== searchBox) searchBox.value = '';
    let m;
    if (where === '#/' || where === '#') return showShelf();
    if (where === '#/search') return showSearch(params);
    if (where === '#/import') return showImport();
    if (where === '#/map') {
      if (window.MapPage) return window.MapPage.show(params);
      return failed(++renderId, new Error('The map’s script didn’t load (app/public/map-page.js). Reload the page to try again.'));
    }
    if (where === '#/backups' && window.BackupsPage) return window.BackupsPage.show();
    if ((m = /^#\/plan(?:\/([a-z0-9]+))?$/.exec(where))) return showPlanning(m[1] || null, params);
    if ((m = /^#\/book\/([a-z0-9]+)$/.exec(where))) return showBook(m[1]);
    if ((m = /^#\/read\/([a-z0-9]+)\/([a-z0-9]+)$/.exec(where))) return showReader(m[1], m[2], params);
    if (where === '#/wiki') return showWikiHome();
    if (where === '#/wiki/timeline') return showWikiTimeline();
    if ((m = /^#\/wiki\/c\/([a-z]+)$/.exec(where))) return showWikiCategory(m[1]);
    if ((m = /^#\/wiki\/page\/([a-z0-9]+)$/.exec(where))) return showWikiPage(m[1], null, params);
    if ((m = /^#\/wiki\/page\/([a-z0-9]+)\/edit$/.exec(where))) return showWikiEdit(m[1]);
    if ((m = /^#\/wiki\/page\/([a-z0-9]+)\/history$/.exec(where))) return showWikiHistory(m[1]);
    if ((m = /^#\/wiki\/page\/([a-z0-9]+)\/history\/(\d{8}-\d{6}-\d{3})$/.exec(where))) return showWikiVersion(m[1], m[2]);
    location.replace(section === 'wiki' ? '#/wiki' : '#/');
  }

  window.addEventListener('hashchange', () => {
    // Leaving the edit page keeps what was typed, to be offered back next time.
    if (editing) {
      editing.flush();
      editing.close();
      editing = null;
    }
    leavePage();
    wk.page = null;
    freshPage = true;
    route();
  });
  window.addEventListener('beforeunload', (e) => {
    if (editing && !editing.flush()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('pagehide', leavePage);

  /* ---------- For the pages kept in their own files (map-page.js, backups.js) ---------- */

  // A page drawn by another file asks to hear when it's left (to save what's waiting and stop
  // what's running).
  let leaveHook = null;
  function leavePage() {
    const fn = leaveHook;
    leaveHook = null;
    if (fn) fn();
  }
  window.App = {
    h, api, paint, setTitle, toast, failed, bookName, tab: TAB,
    begin: () => ++renderId,                // call before drawing a page: returns its number
    current: (rid) => rid === renderId,     // still the page on screen?
    onLeave: (fn) => { leaveHook = fn; }
  };

  // The app's server takes up its new files by itself when the app is updated. One from before it
  // could do that doesn't know what's new in these pages, and new files can turn out not to run:
  // then a line at the top says so.
  function checkFresh(p) {
    const said = document.getElementById('restart');
    if (p.fresh && said) said.remove();
    if (p.fresh || said) return;
    document.querySelector('.page').before(h('p', { id: 'restart', class: 'restart', role: 'status' },
      p.trouble ? 'The app was updated, but its new files can’t be run, so it goes on with the old ones. What’s wrong: ' + p.trouble
        : 'The app has been updated. To finish, double-click “Start Writing Planning Tool” again. The new copy takes the old one’s place. (Closing this page and opening it again isn’t enough: the app goes on running without it.)'));
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && document.getElementById('restart')) api('GET', '/api/ping').then(checkFresh).catch(() => {});
  });

  // The first page is drawn once the server has answered and the scripts after this one (the
  // map's, the backups') have run, which they all have by DOMContentLoaded.
  const scriptsRun = new Promise((ok) => document.addEventListener('DOMContentLoaded', ok, { once: true }));
  Promise.all([api('GET', '/api/ping').then((p) => { libraryRoot = p.library || ''; checkFresh(p); }).catch(() => {}), scriptsRun])
    .then(() => {
      freshPage = true;
      route();
    });
})();
