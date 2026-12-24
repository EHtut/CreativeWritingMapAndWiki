/*
  Writing Planning Tool: backups, in the browser.

  The Backups page (#/backups): making one now, where they go, and bringing one back. And on every
  page the quiet line under it, which says when the last one was made, and a warning over it while
  they can't be made. The app's server does the work (backup.js), and is asked how it's going
  every minute, or more often while there's one being made or brought back.
*/
'use strict';
(function () {
  const { h, api, paint, setTitle, toast, failed, begin, current, onLeave } = window.App;
  const DONE = 'wpt-brought-back'; // what was brought back, for after the page has loaded again
  const FEW = 12;                  // how many are listed until you ask for all
  let said = null;                 // what the server last said of them (/api/backups/status)
  let on = null;                   // the Backups page, while it's the one on screen

  const fmt = (n) => Number(n || 0).toLocaleString();
  const plural = (n, one) => fmt(n) + ' ' + one + (n === 1 ? '' : 's');
  const capital = (s) => s[0].toUpperCase() + s.slice(1);
  const size = (n) => (n >= 1e9 ? (n / 1e9).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB');
  const button = (label, onclick, cls, props) => h('button', Object.assign({ type: 'button', class: 'btn' + (cls ? ' ' + cls : ''), onclick }, props), label);
  // "today at 21:45", "yesterday at 9:10", "on Monday 21 December at 18:30"
  function when(iso) {
    const d = new Date(iso), now = new Date(), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()), ago = Math.round((day(now) - day(d)) / 864e5);
    const date = d.toLocaleDateString(undefined, { weekday: ago > 1 && ago < 7 ? 'long' : undefined, day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
    return (ago === 0 ? 'today' : ago === 1 ? 'yesterday' : 'on ' + date) + ' at ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  const going = (g) => (g.what === 'bringing' ? 'Bringing a backup back' : 'Backing up') + '… ' + Math.floor(g.part * 100) + '%';

  /* ---------- On every page ---------- */

  function drawLine() {
    const line = document.getElementById('backed'), s = said, busy = s.going && s.going.what !== 'choosing';
    line.textContent = busy ? going(s.going) : !s.folder ? 'Your work isn’t backed up yet. Choose where backups go' : !s.last ? 'No backup has been made yet'
      : 'Backed up ' + when(s.last.at) + (s.cloud === 'off' ? ', but only on this PC: OneDrive doesn’t seem to be signed in' : '');
    let warn = document.getElementById('backup-trouble');
    if (!s.trouble || location.hash === '#/backups') return warn && warn.remove();
    if (!warn) {
      warn = h('p', { id: 'backup-trouble', class: 'restart', role: 'status' });
      document.querySelector('.page').before(warn);
    }
    warn.replaceChildren('Backups aren’t working. ' + s.trouble.message + ' ' + (s.last ? 'The last one was made ' + when(s.last.at) + '. ' : ''), h('a', { href: '#/backups' }, 'See backups'));
  }

  function take(s) {
    const was = said;
    said = s;
    drawLine();
    if (!on) return;
    if (s.going) drawGoing();
    else if (was && (was.going || JSON.stringify(was) !== JSON.stringify(s))) load();
  }

  let timer = 0;
  async function check() {
    clearTimeout(timer);
    const s = await api('GET', '/api/backups/status').catch(() => null); // (null when the server's away, or older than this page)
    if (s) take(s);
    clearTimeout(timer);
    timer = setTimeout(check, s && s.going ? 500 : 60000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  window.addEventListener('hashchange', check);
  check();

  /* ---------- The page ---------- */

  async function show() {
    const rid = begin();
    setTitle('Backups');
    let d;
    try {
      d = await api('GET', '/api/backups');
    } catch (e) {
      return failed(rid, e);
    }
    if (!current(rid)) return;
    on = { d, all: false, asking: null, moving: false, places: null, wrong: '', done: null };
    onLeave(() => { on = null; });
    try {
      on.done = JSON.parse(sessionStorage.getItem(DONE));
      sessionStorage.removeItem(DONE);
    } catch { /* storage blocked: it's brought back all the same */ }
    draw();
  }

  // Asks again how things are, and shows it.
  async function load(focus) {
    const page = on, d = await api('GET', '/api/backups').catch(() => null);
    if (!d || !page || on !== page) return;
    page.d = d;
    draw(focus);
  }

  function draw(focus) {
    const { d } = on;
    paint(
      h('h1', { class: 'h1' }, 'Backups'),
      h('p', { class: 'sub bwide' }, 'A backup is a copy of everything you’ve made here: your books, the wiki and its pictures, Planning and the map. One is made by itself on each day you use the app, if anything has changed since the last one.'),
      on.done ? h('p', { class: 'note note-plain bwide', role: 'status', style: 'margin-top:18px' },
        'Everything is as it was ' + when(on.done.back) + ' again. What you had until just now is backed up too: it’s the one from ' + when(on.done.was).replace(/^on /, '') + ', at the top of the list below.') : null,
      d.folder ? [state(), where(), list()] : chooser());
    if (d.going || (said && said.going)) drawGoing();
    const el = focus && document.querySelector('[data-key="' + focus + '"]');
    if (el) el.focus();
  }

  /* When the last one was made, and making one now */

  function state() {
    const { d } = on, last = d.last;
    return h('section', { class: 'bstate' },
      h('div', { class: 'head' },
        h('div', null,
          h('p', { class: 'h2', id: 'bstate' }, last ? 'Backed up ' + when(last.at) : 'No backup has been made yet'),
          h('p', { class: 'sub' }, !last ? 'The first one is made as soon as there’s something to back up.' : d.changed ? 'What you’ve done since then isn’t in it yet.' : 'Everything you have now is backed up.')),
        button('Back up now', make, 'btn-p', { 'data-key': 'make' })),
      h('div', { class: 'sbar bbar', id: 'bbar', role: 'progressbar', 'aria-label': 'How far it is', hidden: true }, h('span', { class: 'k-proofread' })),
      on.wrong || (d.trouble && d.there) ? h('p', { class: 'note note-red', role: 'alert' }, on.wrong || d.trouble.message) : null);
  }

  // While one's being made or brought back: how far it is.
  function drawGoing() {
    const g = said && said.going, bar = document.getElementById('bbar'), line = document.getElementById('bstate');
    if (!g || !bar || g.what === 'choosing') return;
    bar.hidden = false;
    bar.setAttribute('aria-valuenow', Math.floor(g.part * 100));
    bar.firstChild.style.width = g.part * 100 + '%';
    line.textContent = going(g);
    document.querySelectorAll('#view .btn').forEach((b) => { b.disabled = true; });
  }

  // Does something that takes a while, and shows how it's going meanwhile.
  async function doing(what, fn) {
    on.wrong = '';
    on.done = null;
    said = Object.assign({}, said, { going: { what, part: 0 } });
    drawLine();
    drawGoing();
    const answer = fn();
    setTimeout(check, 150);
    try {
      return await answer;
    } finally {
      await check();
    }
  }

  async function make() {
    const page = on;
    try {
      await doing('backup', () => api('POST', '/api/backups'));
      toast('Backed up.');
    } catch (e) {
      if (on === page) page.wrong = e.message;
      else toast(e.message);
    }
    if (on === page) load('make');
  }

  /* Where they go */

  function where() {
    const { d } = on;
    const note = !d.there ? ['note-red', 'This folder can’t be reached just now. If it’s on a drive you unplug, plug that in. Or choose another place.']
      : d.cloud === 'off' ? ['', 'OneDrive doesn’t seem to be signed in on this PC. Until it is, these backups are only on this PC' + (d.same ? ', on the same drive as your library: if that drive fails, both are gone.' : '.') + ' To sign in, open OneDrive from the Start menu. Or choose another place for them.']
        : d.same && d.cloud !== 'on' ? ['note-plain', 'This is on the same drive as your library. That helps when something is deleted by mistake, but if the drive fails, both are gone. A USB drive or another disk is safer.'] : null;
    return h('section', { class: 'section' },
      h('h2', { class: 'h2' }, 'Where they go'),
      h('p', { class: 'bpath' }, d.folder),
      note ? h('p', { class: 'note bwide ' + note[0] }, note[1]) : null,
      h('div', { class: 'row', style: 'margin-top:12px' },
        d.there ? button('Open the folder', () => api('POST', '/api/backups/open').catch((e) => toast(e.message))) : null,
        on.moving ? null : button('Choose another place…', () => { on.moving = true; draw('places'); }, '', { 'data-key': 'move' })),
      on.moving ? chooser() : null);
  }

  // The places there are. They're looked for once it's asked.
  function chooser() {
    const page = on, first = !page.d.folder, box = h('div', { class: 'bplaces', 'data-key': 'places', tabindex: '-1' });
    const field = h('input', { class: 'field', maxlength: '400', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Another folder', placeholder: 'Another folder: its whole path, as at the top of its window' });
    const err = h('p', { class: 'note note-red bwide', role: 'alert', hidden: true });
    const use = async (folder) => {
      let d;
      try {
        d = await api('PUT', '/api/backups/folder', { folder });
      } catch (e) {
        err.textContent = e.message;
        err.hidden = false;
        return;
      }
      if (on !== page) return check();
      Object.assign(page, { d, moving: false, wrong: '' });
      draw('make');
      const n = d.now, today = d.backups.some((b) => b.mine && b.at && !d.changed);
      if (!today && (n.books || n.pages || n.shapes || n.plans)) make();
      else check();
    };
    const row = (p) => h('li', { class: 'bplace' },
      h('div', null,
        h('p', { class: 'bplace-name' }, p.name, p.free == null ? null : h('span', { class: 'small' }, ' · ' + size(p.free) + ' free')),
        h('p', { class: 'small' }, p.found ? h('strong', null, plural(p.found, 'backup') + (p.found === 1 ? ' is' : ' are') + ' there already. ') : null,
          p.cloud === 'on' ? 'OneDrive keeps a copy in the cloud, so they’re safe if this computer is lost.'
            : p.cloud === 'off' ? 'OneDrive doesn’t seem to be signed in on this PC, so they’d be only on this PC until it is.'
              : p.away ? 'Not on the disk your library is on, so they’re safe if that one fails.'
                : 'On the same disk as your library. That helps when something is deleted by mistake, but not if the disk fails.'),
        h('p', { class: 'small bpath' }, p.folder)),
      button('Use this', () => use(p.folder), '', { 'aria-label': 'Use ' + p.name, disabled: p.folder === page.d.folder && page.d.there }));
    const fill = () => box.replaceChildren(
      h('ul', { class: 'plain' }, page.places.map(row)),
      h('form', { class: 'inline-form', onsubmit: (e) => { e.preventDefault(); if (field.value.trim()) use(field.value); } }, field, h('button', { type: 'submit', class: 'btn' }, 'Use this folder'),
        first ? null : button('Keep it where it is', () => { page.moving = false; draw('move'); })),
      err);
    if (page.places) fill();
    else {
      box.append(h('p', { class: 'loading' }, 'Looking at your drives…'));
      api('GET', '/api/backups/places').then((r) => { page.places = r.places; }, () => { page.places = []; }).then(fill);
    }
    return h('section', { class: first ? 'section' : 'bmove' },
      first ? h('h2', { class: 'h2' }, 'Where should they go?') : h('p', { class: 'small bwide' }, 'The backups you have stay where they are. New ones go to the place you choose.'), box);
  }

  /* The ones there are, and bringing one back */

  const inIt = (b) => [plural(b.books, 'book'), plural(b.chapters, 'chapter'), plural(b.pages, 'wiki page'), plural(b.shapes, 'shape') + ' on the map'].join(' · ');

  function list() {
    const { d } = on, rows = on.all ? d.backups : d.backups.slice(0, FEW), rest = d.backups.length - rows.length;
    if (!d.backups.length) return null;
    return h('section', { class: 'section' },
      h('h2', { class: 'h2' }, 'Bring one back'),
      h('p', { class: 'sub bwide' }, 'This makes everything here as it was when the backup was made. You can also open the folder and look inside a backup without the app: each is a .zip file with your chapters and all the rest as plain files.'),
      h('ol', { class: 'whist plain blist' }, rows.map((b) => h('li', null,
        h('div', { class: 'whist-row' },
          h('div', { class: 'whist-when' }, b.at ? capital(when(b.at).replace(/^on /, '')) : b.file),
          h('div', { class: 'whist-what' }, b.at ? inIt(b) : 'This one can’t be read: it’s damaged, or not all of it is here yet.',
            b.why === 'before' ? h('p', { class: 'small' }, 'Made just before another one was brought back') : null,
            b.at && !b.mine ? h('p', { class: 'small' }, 'From another library') : null,
            b.unread && b.unread.length ? h('p', { class: 'small bamber' }, 'The app couldn’t read all of it even then: ' + b.unread.slice(0, 3).join(', ') + (b.unread.length > 3 ? ' and more' : '')) : null),
          h('div', null, b.at ? button('Bring back…', () => { on.asking = b.file; draw('keep'); }, 'btn-s', { 'aria-label': 'Bring back the one from ' + when(b.at).replace(/^on /, ''), 'data-key': 'ask ' + b.file.replace(/["\\]/g, ''), disabled: !d.there, hidden: on.asking === b.file }) : null)),
        on.asking === b.file ? ask(b) : null))),
      rest > 0 ? button('Show ' + (rest === 1 ? 'the older one' : 'the ' + rest + ' older ones'), () => { on.all = true; draw(); }, 'btn-s', { style: 'margin-top:12px' }) : null,
      h('p', { class: 'small bwide', style: 'margin-top:16px' }, 'The app keeps the newest 10, one for each of the last 14 days, and one for each of the last 12 months, and clears the others away. To keep one for good, give its file another name.'));
  }

  function ask(b) {
    const { d } = on, page = on, back = () => { on.asking = null; draw('ask ' + b.file.replace(/["\\]/g, '')); };
    const line = (name, k) => h('tr', { class: b[k] === d.now[k] ? 'is-same' : null }, h('th', { scope: 'row' }, name), h('td', { class: 'num' }, fmt(b[k])), h('td', { class: 'num' }, fmt(d.now[k])));
    const err = h('p', { role: 'alert', class: 'bask-err', hidden: true });
    const bring = async () => {
      let r;
      try {
        r = await doing('bringing', () => api('POST', '/api/backups/bring-back', { file: b.file }));
      } catch (e) {
        if (on !== page) return toast(e.message);
        await load();
        const p = document.querySelector('.bask-err');
        if (p) { p.textContent = e.message; p.hidden = false; }
        return;
      }
      // Every page is about other files now, so all of it is loaded again.
      try { sessionStorage.setItem(DONE, JSON.stringify({ back: r.back.at, was: r.was.at })); } catch { /* storage blocked: it isn't said, that's all */ }
      location.hash = '#/backups';
      location.reload();
    };
    return h('div', { class: 'note note-red bask' },
      h('p', null, h('strong', null, 'Make everything as it was ' + when(b.at) + '?'), ' All your books, the whole wiki, Planning and the map are replaced by what’s in this backup. What you’ve added or changed since then isn’t in it.'),
      h('table', { class: 't bcount' }, h('thead', null, h('tr', null, h('td'), h('th', { scope: 'col', class: 'num' }, 'Then'), h('th', { scope: 'col', class: 'num' }, 'Now'))),
        h('tbody', null, line('Books', 'books'), line('Chapters', 'chapters'), line('Wiki pages', 'pages'), line('Shapes on the map', 'shapes'))),
      h('p', null, 'First, everything as it is now is backed up too. So if you change your mind, you can bring that back in the same way.'),
      err,
      h('div', { class: 'row', style: 'margin-top:12px' }, button('Bring it back', bring, 'btn-red'), button('Keep everything as it is', back, '', { 'data-key': 'keep' })));
  }

  window.BackupsPage = { show };
})();
