/*
  Writing Planning Tool: the map page (#/map).

  The map is drawn in SVG from what atlas.js inks, with its names, pins and notes laid over it
  as ordinary text so they stay sharp at any zoom. The names go where names.js finds them room,
  and one that has none waits until you zoom in. The camera is { x, y, z }: the point in the
  middle of the view and the zoom (at 1 the view is 1,000 units across: the whole map of a flat
  earth or floating islands, or the middle of a globe's, which is the whole world unrolled and
  wider; a town's street map fades in between zoom 3 and 9).

  Below zoom 1 is space, drawn on a canvas by space.js: the map curls into its world (a globe,
  a flat earth or floating islands, as the world says) as the zoom goes down to 0.72, then the
  world shrinks among its moons, and further out the sun and the other planets come in. In space
  the camera's x, y is the point of the map the world faces, so a drag spins it. Each world (the
  home world, and every planet and moon added) has a map of its own: M.world is the one shown.
  The night sky over a world (M.sky) is drawn on the same canvas.

  Two kinds of area say what a stretch of the map is: a region is a piece of the land itself (a
  valley, a great wood), and a country is who rules it: its borders are lined in its colour, and its
  land takes the colour while it's selected.
  A landmark is a place with a picture and a name, and no streets. On a town's street map there are
  districts, and buildings, each drawn from above as what it is.

  A border, a coast or any other line can be put right once it's drawn (Redraw, on its card, or by
  sketching over it): what you draw over a part of it takes that part's place (redraw in atlas.js).

  Tools: move (drag to pan, click something or its name to select it, drag a pin or note to move
  it), sketch, pin (put a wiki page on the map), note (a pencil note) and erase. People are pawns
  with their portraits from the wiki: click a face to open the page, drag it to move the pin. Those
  in the same place stand together, as crowds.js has them, so that a crowd is tidy.
  Every change is saved at once through the server (/api/map/...); an erase can be undone for a
  few seconds from the note at the bottom of the map.

  The map can grow land itself (terrain.js): a whole world's (Grow a world, in the toolbar, which
  can also wipe the world's map and start over, or grow only the land at a globe's poles), or a real coast, rivers and mountains for a
  land from its sketch (Make it realistic, on the land's card). What grows is ordinary shapes,
  swapped in all at once (/api/map/swap), which the note at the bottom can swap back.

  What's drawn is a draft until it's made canon: by itself, on its card, or many things at once
  (Make canon…), by their sort and the place they're in.

  Save a picture… gives you the map as a file. It lays a second copy of the map out off the screen,
  as big as the sheet of paper it's for, and has that painted (paper.js) as a PNG or a PDF.

  Changes made elsewhere, in another window or by Claude through the connector (connector.js),
  show as they happen: every two seconds the page asks the server what changed since it last
  looked (/api/map/changes), and loads the map again if anything did.

  The address can say what to show: #/map?shape=<id> or ?pin=<id> shows that shape or pin (on
  its own world), and ?pinPage=<page id> gets the pin tool ready to pin that wiki page.

  What's drawn of the coasts and other lines is only what shows (trim.js, fitWindow below): drawn in
  full, they make a big map lag as it's moved.

  It uses the app's helpers through window.App (set up in app.js).
*/
'use strict';
(function () {
  const App = window.App;
  const h = App.h;
  const A = window.Atlas;
  const S = window.Space;
  const N = window.Names;
  const T = window.Terrain;
  const Gr = window.Ground;
  const Tr = window.Trim;
  const Paper = window.Paper;
  const Crowds = window.Crowds;
  const In = window.Interiors(window.Atlas.lib);
  const L = A.lib;
  const K = A.KINDS;
  const NS = 'http://www.w3.org/2000/svg';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  const TOOLS = [
    ['move', 'Move and select', 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3'],
    ['sketch', 'Sketch a shape', 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3'],
    ['pin', 'Pin someone or something from the wiki', 'M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11zM12 8.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z'],
    ['note', 'Write a pencil note', 'M5 4h11l3 3v13H5zM8 10h8M8 14h5'],
    ['erase', 'Erase', 'M8 20h11M5 15l9-9 5 5-7 7H9z']
  ];
  const LAYERS = [
    ['ground', 'Ground colours'],
    ['countries', 'Countries'],
    ['cities', 'Towns, landmarks and street maps'],
    ['people', 'People and journeys'],
    ['events', 'Events and other pins'],
    ['borders', 'Borders, rivers and roads'],
    ['lanes', 'Shipping lanes'],
    ['under', 'What’s underground'],
    ['notes', 'Your pencil notes'],
    ['sketch', 'Your sketch lines']
  ];
  const LAYER_DEFAULTS = { ground: true, countries: true, cities: true, people: true, events: true, borders: true, lanes: true, under: false, notes: true, sketch: false };
  // Each person's pin and journey colour, chosen by their page id.
  const INKS = ['--t-red', '--t-blue', '--t-green', '--t-violet', '--t-orange', '--t-teal', '--t-rose', '--t-gilt'];
  // The map's index, by kind.
  const INDEX = [['country', 'Countries'], ['city', 'Cities'], ['town', 'Towns'], ['landmark', 'Landmarks'], ['region', 'Regions'], ['land', 'Lands'], ['terrain', 'Terrain'], ['forest', 'Forests'], ['marsh', 'Marshes'], ['lake', 'Lakes'],
    ['mountains', 'Mountains'], ['river', 'Rivers'], ['waterway', 'Waterways'], ['shipping', 'Shipping lanes'], ['road', 'Roads'], ['tunnel', 'Tunnels'], ['border', 'Borders'], ['pencil', 'Pencil sketches']];
  // The kinds whose inking has chance in it, so "Another version" changes them.
  const REROLL = new Set(['land', 'lake', 'river', 'road', 'border', 'forest', 'marsh', 'mountains', 'town', 'city']);
  const SPACE_ICON = 'M12 4.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM3 15.5c-2 2.6 1.2 3.6 6.2 2.2M21 8.5c2-2.6-1.2-3.6-6.2-2.2';
  const SKY_ICON = 'M12 3l1.8 5.4H19l-4.4 3.2 1.7 5.4-4.3-3.3-4.3 3.3 1.7-5.4L5 8.4h5.2zM4 20h16';
  const UNDER_ICON = 'M3 7h18M6.500 7l-2 3M12.500 7l-2 3M18.500 7l-2 3M7 21v-3a5 5 0 0 1 10 0v3M3 21h18';
  const FORMS = [
    ['globe', 'Globe', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c-3 3-3 15 0 18M12 3c3 3 3 15 0 18'],
    ['flat', 'Flat earth', 'M2 10c0-2.2 4.5-4 10-4s10 1.8 10 4-4.5 4-10 4-10-1.8-10-4zM2 10v3c0 2.2 4.5 4 10 4s10-1.8 10-4v-3M7 16.5v3M12 17v4M17 16.5v3'],
    ['islands', 'Floating islands', 'M3 8c2-2 6-2 8 0-1 3-2 5-4 7-2-2-3-4-4-7zM13 6c2-1.5 6-1.5 8 0-1 2.5-2 4-4 5.5-2-1.5-3-3-4-5.5zM7 15v4M17 11.5v3']
  ];
  const SKY_TOOLS = [
    ['look', 'Look around', TOOLS[0][2]],
    ['draw', 'Draw a constellation', 'M5 18l4-8 6 3 4-8M3.6 18a1.4 1.4 0 1 0 2.8 0 1.4 1.4 0 1 0-2.8 0M7.6 10a1.4 1.4 0 1 0 2.8 0 1.4 1.4 0 1 0-2.8 0M13.6 13a1.4 1.4 0 1 0 2.8 0 1.4 1.4 0 1 0-2.8 0M17.6 5a1.4 1.4 0 1 0 2.8 0 1.4 1.4 0 1 0-2.8 0'],
    ['erase', 'Erase stars you drew', TOOLS[4][2]]
  ];
  const GROW_ICON = 'M2 19l6-9 4 5 3-4 7 8zM17 2.5v5M14.5 5h5';
  const BACK_ICON = 'M12 4v11M7 10l5 5 5-5M4 20h16';
  const MAP_LABEL = 'The map. Arrow keys move it, plus and minus zoom, Escape drops an unfinished sketch, Delete erases what’s selected.';
  const MAP_LISTS = ['shapes', 'pins', 'notes', 'worlds', 'constellations'];
  const ZM = 0.97; // below this zoom the map is drawn on its world, on the canvas
  const ROUND = 0.72; // and by this zoom the world is round
  const MET = (ZM + ROUND) / 2; // (halfway there, the edges of a globe's map have met: ROLLED in space.js)
  const DEG = Math.PI / 180;
  const GRAIN = { light: [0.30, 0.22, 0.12, 0.20], dark: [0.93, 0.87, 0.74, 0.09] }; // the specks in the paper: their colour (as filters have it), and how strong they are at most
  const OPENS = { house: [150, 235], great: [230, 360] }; // how many pixels across a building is when its roof starts to give way to its rooms, and when it's gone
  // The outlines on a street map that are as wide as they're drawn on the ground, and the ways and walls with what's inside their edges (how wide each is in app.css).
  const EDGED = [['plazaLine', 0.16], ['garden', 0.06], ['greatEdge', 0.17], ['greatInk', 0.07], ['tower', 0.08], ['fence', 0.17]], WAYS = [['laneIn', 0.36, 0.24], ['ustIn', 0.62, 0.46], ['canalIn', 0.95, 0.8], ['wallIn', 0.42, 0.28], ['bridgeIn', 0.24, 0.13]];
  // (the paths scars.js fills, each with a class of its own, and one for how wide a wash it is)
  const scarPaths = (keys) => keys.map((k) => { const wash = /^(snow|ash|bare|curse|fade)\d+$/.exec(k); return M.el['scar-' + k] = s('path', { class: 's-' + (wash ? wash[1] : k) }); });
  // What's happened to a town: a picture for each (folk.js, MODS), on its card and beside its name on the map.
  const MOD_ICON = {
    war: 'M5 5l11.500 11.500M19 5L7.500 16.500M4.500 15l4.500 4.500M19.500 15L15 19.500M5.500 18.500L4 20M18.500 18.500L20 20', siege: 'M3 19h18M6 19l6-10 6 10M12 9V4l4 1.500-4 1.500M12 19v-4',
    occupied: 'M7 21V3M7 4h11l-3 4 3 4H7', fire: 'M12 3c1 4 5 5.500 5 10.500a5 5 0 0 1-10 0c0-2 1-3 2-4 .500 1.500 1 2 2 2.500C11.500 9 10.500 6 12 3z', plague: 'M6 21V9.500a6 6 0 0 1 12 0V21zM12 9v8M9 12h6',
    famine: 'M12 21V9M12 9c-3 0-4-2-4-4.500M12 13c3 0 4-2 4-4.500M12 17c-3 0-5-2-5-4.500M16 8.500c2 0 3 1 3 3', flood: 'M3 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 14c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 19c2-2 4-2 6 0s4 2 6 0 4-2 6 0',
    winter: 'M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M9.500 4.500L12 7l2.500-2.500M9.500 19.500L12 17l2.500 2.500', refugees: 'M2.500 19h19M4 19l5-9 5 9M12.500 16.500L16 11l4.500 8M9 19v-3.500', boom: 'M4 18l5-6 4 3 7-9M15 6h5v5',
    festival: 'M3 6c6 4 12 4 18 0M5.500 7.500l1 5.500 3-4M10.500 9l1.500 5.500L14.500 9M16.500 8.500l2 4.500 1.500-6', rebuilding: 'M5 21V4M19 21V4M5 9h14M5 15h14M5 15l14-6M3 21h18', abandoned: 'M4 21V11l4-4 2 3 2-5 8 6v10M10 21v-5h3v5M2.500 21h19', cursed: 'M3 12c5-6.500 13-6.500 18 0-5 6.500-13 6.500-18 0zM12 9v6'
  };
  const modIcon = (id) => s('svg', { viewBox: '0 0 24 24', class: 'mod-i', 'aria-hidden': 'true' }, s('path', { d: MOD_ICON[id], fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  // The same in a row, in a frame, to go under its dot on the world map.
  const modsBadge = (ids) => s('svg', { class: 'tmods', viewBox: '0 0 ' + (ids.length * 15 + 5) + ' 18', width: ids.length * 15 + 5, height: 18, 'aria-hidden': 'true' }, s('rect', { x: 0.5, y: 0.5, width: ids.length * 15 + 4, height: 17, rx: 8.5 }), ids.map((id, i) => s('path', { d: MOD_ICON[id], class: window.Folk.isWoe(id) ? 'is-woe' : null, transform: 'translate(' + (3 + i * 15) + ' 2.2) scale(.57)' })));
  const EVENT_ICON = 'M8 1l6 7-6 7-6-7z';
  const OTHER_ICON = 'M4 4h8v8H4z';
  // A number for each street map atlas.js hands back, to tell when one has changed.
  const planIds = new WeakMap();
  let planSerial = 0;

  let M = null; // the map on screen

  /* ---------- Small helpers ---------- */

  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(NS, tag);
    for (const k in attrs || {}) if (attrs[k] != null && attrs[k] !== false) el.setAttribute(k, attrs[k]);
    for (const kid of kids.flat()) if (kid) el.append(kid);
    return el;
  }
  const svgIcon = (d) => s('svg', { width: 20, height: 20, viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'ic' }, s('path', { d }));
  // A landmark's picture, as if cut out of paper.
  const markIcon = (mark) => { const { icon, dark } = A.MARKS[mark]; return s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'mk' }, s('path', { d: icon, class: 'mk-edge' }), s('path', { d: icon }), dark ? s('path', { d: dark, class: 'mk-dark' }) : null); };
  // A building from above, as it stands on a street map (square is an open one, with nothing on it).
  const buildingIcon = (type) => {
    const st = type === 'square' ? { green: '', solid: '', ink: L.circ([12, 12], 8) } : A.standing(type, { at: [12, 12], w: 21, d: 21 / A.BUILDINGS[type].long, ang: 0 }, L.f2);
    return s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'mk hall' + (type === 'square' ? ' is-open' : '') }, s('path', { d: st.green, class: 'hall-green' }), s('path', { d: st.solid, class: 'hall-edge' }), s('path', { d: st.solid }), s('path', { d: st.ink, class: 'hall-ink' }));
  };
  // A tree of a kind, as it's drawn on the map.
  const treeIcon = (id) => s('svg', { viewBox: '-1 -1 22 24', 'aria-hidden': 'true', class: 'tk' }, ...A.DRAWN[id][0].map(([ink, g]) => s('path', { d: L.glyph(g, 0, 0, 0, 0, 1), class: 't-' + ink })));
  // Empties an element and fills it again (nested lists and nulls are fine, as with App.h).
  const fill = (el, ...kids) => {
    el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
    return el;
  };
  // A year in a heading, in the reading face (IM Fell's 1 looks like an i).
  const yearSpan = (y) => h('span', { class: 'n' }, String(y));
  const keep = {
    get(store, k, d) { try { const v = store.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(store, k, v) { try { store.setItem(k, JSON.stringify(v)); } catch { /* storage blocked: not kept */ } }
  };
  const inkOf = (pageId) => 'var(' + INKS[L.hash(pageId) % INKS.length] + ')';
  const initialOf = (t) => (Array.from(String(t).trim())[0] || '?').toUpperCase();
  // The name a new shape gets (as the server gives it), which the map doesn't letter.
  const defaultName = A.defaultName;
  const hasOwnName = A.ownName;
  // (terrain with no name of its own goes by what ground it is)
  const nameOf = (sh) => { const name = A.nameOf(sh, M.pages) || defaultName(sh.kind); return sh.kind === 'terrain' && sh.terrain && name === defaultName('terrain') ? A.GROUNDS[sh.terrain].name : name; };
  const shapeById = (id) => M.data.shapes.find((x) => x.id === id) || null;
  const pinById = (id) => M.data.pins.find((x) => x.id === id) || null;
  const noteById = (id) => M.data.notes.find((x) => x.id === id) || null;
  const isPerson = (page) => !!page && page.category === 'people';
  // A year typed in a number field: a whole number, null when empty, undefined when it isn't one.
  const yearIn = (input) => {
    if (input.validity && input.validity.badInput) return undefined;
    const t = input.value.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isInteger(n) && Math.abs(n) <= 1e6 ? n : undefined;
  };
  const badYear = () => App.toast('A year is a whole number, like 409.');
  const HOME_ID = 'home';
  const worldName = (w) => {
    if (!w) return 'A lost world';
    const pg = w.page && M.pages.get(w.page);
    return pg ? pg.title : w.name || (w.kind === 'moon' ? 'New moon' : 'New planet');
  };
  const onWorld = (x) => (x.world || HOME_ID) === M.world;
  const inSpace = () => M.cam.z < 1;
  const portraitOf = (page) => (page && page.portrait ? '/api/wiki/' + page.id + '/pictures/' + encodeURIComponent(page.portrait) : null);
  const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

  /* ---------- Opening and leaving ---------- */

  async function show(params) {
    const rid = App.begin();
    App.setTitle('Map');
    let data;
    try {
      data = await App.api('GET', '/api/map');
    } catch (e) {
      return App.failed(rid, e);
    }
    if (!App.current(rid)) return;
    leave();
    if (worked.cache.size > data.shapes.length * 6 + 400) for (const m of Object.values(worked)) m.clear(); // (mostly of shapes long gone)
    const worlds = new Map(data.worlds.map((w) => [w.id, w])), was = keep.get(sessionStorage, 'wpt-map-world', HOME_ID);
    M = {
      data, pages: new Map(data.pages.map((p) => [p.id, p])), worlds, world: worlds.has(was) ? was : HOME_ID,
      cams: keep.get(sessionStorage, 'wpt-map-cams', {}), spins: keep.get(localStorage, 'wpt-map-spins', {}),
      sky: null, flight: null, yearF: null, net: null, routes: new Map(), worldCache: new Map(), wWorld: null, decor: new Map(), isles: new WeakMap(),
      t0: performance.now(), spaceSpots: [], hoverWorld: null, overName: false, others: null, colors: null, colorKey: '', dpr: 1, camKey: '', mode: '', starSky: null, ctx: null,
      cam: keep.get(sessionStorage, 'wpt-map-cam', A.HOME), box: { w: 940, h: 760 },
      tool: data.shapes.length ? 'move' : 'sketch', sel: null, pending: null, panel: null, armed: null,
      year: null, span: null, layers: Object.assign({}, LAYER_DEFAULTS, keep.get(localStorage, 'wpt-map-layers', {}), { under: false }), // (you never start out underground)
      cache: worked.cache, plans: worked.plans, W: null, vis: [], ruins: new Set(), mapLand: null, win: null, nations: [], gl: null, planKey: '',
      grounds: worked.grounds, painted: null, groundWait: 0, groundUrl: null, groundTurn: 0, peakEls: [], slopes: new WeakMap(), slopeKey: '',
      ptr: null, touches: new Map(), pinch: null, frame: 0, need: new Set(), flying: 0, toastTimer: 0, playing: 0, saveTimers: new Map(),
      pinSpots: [], crowd: null, faceEls: new Map(), noteEls: new Map(), townEls: new Map(), markEls: new Map(), open: new Set(), here: null,
      floor: 0, insides: new Map(), inNow: { key: '', list: [], here: null }, names: null, nameEls: new Map(), forms: new Map(), spans: new WeakMap(), ink: null, faces: null, ruler: document.createElement('canvas').getContext('2d'), tk: '', tEl: null, el: {}, observer: null, themes: null,
      seen: data.change || 0, checking: false, watch: 0
    };
    M.cam = clampCam(M.cam);
    findYears();
    App.paint(build());
    App.onLeave(leave);
    start(params);
  }

  // The ground and the canvas are painted in the page's colours, so they're painted again when it
  // turns light or dark.
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)'), onTheme = () => redraw();

  // What's been worked out of the shapes (the worlds inked, the towns' street maps, the ground).
  // It's kept when you leave the map, so that coming back is quick: each part of it is kept with
  // what it was made from, and made again if that's changed.
  const worked = { cache: new Map(), plans: new Map(), grounds: new Map() };

  // Closes the map: sends what's waiting to be saved and stops anything still running.
  function leave() {
    if (!M) return;
    for (const run of Array.from(M.saveTimers.values())) { clearTimeout(run.timer); run(); }
    stopFly();
    cancelAnimationFrame(M.playing);
    clearTimeout(M.toastTimer);
    clearTimeout(M.groundWait);
    clearInterval(M.watch);
    if (M.frame) cancelAnimationFrame(M.frame);
    if (M.observer) M.observer.disconnect();
    if (M.themes) M.themes.disconnect();
    darkQuery.removeEventListener('change', onTheme);
    document.fonts.removeEventListener('loadingdone', onFonts);
    if (M.groundUrl) URL.revokeObjectURL(M.groundUrl);
    M = null;
  }

  // Once the map is on the page: measures it, draws it, and does what the address asks.
  function start(params) {
    const box = M.el.box;
    M.box = { w: box.clientWidth || 940, h: box.clientHeight || 760 };
    M.cam = clampCam(M.cam);
    M.observer = new ResizeObserver(() => {
      if (!M || !box.isConnected) return;
      const w = box.clientWidth, ht = box.clientHeight;
      if (w > 50 && ht > 50 && (w !== M.box.w || ht !== M.box.h)) {
        // The top of the view stays put: the map grows and shrinks at the bottom.
        const top = view().vy;
        M.box = { w, h: ht };
        sizeCanvas();
        M.cam = inSpace() ? clampCam(M.cam) : clampCam({ x: M.cam.x, y: top + (1000 / M.cam.z) * ht / w / 2, z: M.cam.z });
        redraw();
      }
    });
    M.observer.observe(box);
    M.themes = new MutationObserver(onTheme);
    M.themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    darkQuery.addEventListener('change', onTheme);
    document.fonts.addEventListener('loadingdone', onFonts);
    sizeCanvas();
    setTool(M.tool);
    M.need = new Set(['world', 'side', 'time']);
    frame();
    M.watch = setInterval(checkChanges, 2000);
    const shapeId = params.get('shape'), pinId = params.get('pin'), pinPage = params.get('pinPage');
    const target = (shapeId && shapeById(shapeId)) || (pinId && pinById(pinId));
    if (target && target.world !== M.world && M.worlds.has(target.world)) setWorld(target.world);
    if (shapeId && shapeById(shapeId)) {
      const sh = shapeById(shapeId);
      if (A.alive(sh, M.year) === 'no') setYear(sh.from != null ? sh.from : sh.until);
      select('shapes', shapeId);
      showShape(sh);
    } else if (pinId && pinById(pinId)) {
      const pin = pinById(pinId);
      yearForPin(pin);
      select('pins', pinId);
      flyTo({ x: pin.at[0], y: pin.at[1], z: Math.max(M.cam.z, 2.2) });
    } else if (pinPage && M.pages.has(pinPage)) {
      arm(pinPage);
    }
    if (shapeId || pinId || pinPage) history.replaceState(null, '', '#/map');
  }

  /* ---------- The page ---------- */

  function build() {
    const el = M.el;
    // Strokes that stay the same width on screen, and (pz) strokes drawn in map units, which
    // grow as you zoom in (a street map's walls and streets).
    const p = (key, attrs) => (el[key] = s('path', Object.assign({ 'vector-effect': 'non-scaling-stroke' }, attrs)));
    const pz = (key, attrs) => (el[key] = s('path', attrs));
    el.svg = s('svg', { class: 'mapsvg', tabindex: '0', role: 'application', 'aria-roledescription': 'map', preserveAspectRatio: 'none', 'aria-label': MAP_LABEL },
    s('defs', null, p('land', { id: 'atlas-land' }), p('shore', { id: 'atlas-shore' }), p('river', { id: 'atlas-rivers' }), s('clipPath', { id: 'atlas-ashore' }, s('use', { href: '#atlas-land' })),
      // (a mountain fades out at its foot, so that it stands on the ground rather than on an edge)
      ...['rock', 'shade'].map((k) => s('linearGradient', { id: 'atlas-' + k, x1: 0, y1: 0, x2: 0, y2: 1 }, ...[[0, 1], [0.6, 1], [1, 0]].map(([at, o]) => s('stop', { class: 'm-' + k, offset: at, 'stop-opacity': o }))))),
    s('rect', { class: 'm-sea', x: -5000, y: -5000, width: 12000, height: 12000 }),
    ...[1, 2, 3, 4, 5, 6].map((n) => s('use', { href: '#atlas-shore', class: 'm-rip' + n })),
    s('use', { href: '#atlas-land', class: 'm-landfill' }),
    // The ground in its colours (a picture, stretched over the lands), or without them washes
    // for the forests and marshes.
    el.gGround = s('g', { 'clip-path': 'url(#atlas-ashore)' }, el.ground = s('image', { class: 'm-ground', preserveAspectRatio: 'none', visibility: 'hidden' })),
    el.scan = s('image', { class: 'm-scan', preserveAspectRatio: 'none', visibility: 'hidden' }),
    el.gWash = s('g', null, p('forestWash', { class: 'm-fwash' }), p('marshWash', { class: 'm-mwash' })),
    el.gCountry = s('g'),
    // (a city's paving stops at the shore)
    el.gCity = s('g', { 'clip-path': 'url(#atlas-ashore)' }, p('city', { class: 'm-city' })),
    p('slope', { class: 'm-slope' }),
    // Mountains go under all that's drawn on them: towns, roads, borders, the rivers off them.
    el.gPeaks = s('g'),
    // A river's banks go under the lakes and the line of the coast, and stop at it; the water
    // in it goes over both, so its mouth is open.
    el.gRivers = s('g', { 'clip-path': 'url(#atlas-ashore)' }, s('use', { href: '#atlas-rivers', class: 'm-riv' }), p('dug', { class: 'm-dug' }), pz('basin', { class: 'm-basin' })),
    p('lake', { class: 'm-lake' }), p('lakeRip', { class: 'm-lakerip' }),
    p('coast', { class: 'm-coast' }),
    el.gRiverIn = s('g', null, s('use', { href: '#atlas-rivers', class: 'm-rivin' })),
    // (a waterway is water between two even banks however far off it's seen)
    el.gDugIn = s('g', null, pz('basinIn', { class: 'm-basinin' }), p('dugIn', { class: 'm-dugin' }), p('lock', { class: 'm-lock' })),
    el.gLanes = s('g', null, p('sealane', { class: 'm-sealane' })),
    // The edges of every road, street and lane, and of the open middle of town, go under all of their
    // middles, so that they open into each other where they meet.
    el.gPlan1 = s('g', null, pz('track', { class: 'm-trail' }), pz('grounds', { class: 'm-grounds' }), pz('canal', { class: 'm-canal' }), pz('canalIn', { class: 'm-canalin' }),
      pz('lane', { class: 'm-lane' }), pz('ust', { class: 'm-ust' }), pz('plazaLine', { class: 'm-plazaline' })),
    el.gTunnels = s('g', null, p('tunnel', { class: 'm-tunnel' }), p('tunnelIn', { class: 'm-tunnelin' })),
    el.gRoads = s('g', null, p('road', { class: 'm-road' })),
    el.gPlanIn = s('g', null, pz('laneIn', { class: 'm-lanein' }), pz('ustIn', { class: 'm-ustin' })),
    el.gRoadIn = s('g', null, p('roadIn', { class: 'm-roadin' }), p('border', { class: 'm-border' })),
    el.gPlan2 = s('g', null, pz('bridge', { class: 'm-bridge' }), pz('bridgeIn', { class: 'm-bridgein' }), pz('plaza', { class: 'm-plaza' }), pz('garden', { class: 'm-garden' }), pz('grove', { class: 'm-grove' }), pz('groveShade', { class: 'm-dusk' }), el.gScarLow = s('g', { class: 'm-scars' }, scarPaths(A.SCARS.LOW)), pz('house', { class: 'm-house' }), pz('houseShade', { class: 'm-dusk' }), p('roof', { class: 'm-roof' }),
      pz('greatEdge', { class: 'm-greatedge' }), pz('great', { class: 'm-great' }), pz('greatShade', { class: 'm-dusk' }), pz('greatInk', { class: 'm-greatink' }), p('ward', { class: 'm-ward' }), p('ruin', { class: 'm-ruin' }), pz('fence', { class: 'm-fence' }), pz('wall', { class: 'm-wall' }), pz('wallIn', { class: 'm-wallin' }), pz('tower', { class: 'm-tower' })),
    el.gScarTop = s('g', { class: 'm-scars' }, scarPaths(A.SCARS.TOP)), el.gIn = s('g', { class: 'm-in' }),
    el.gGlyph = s('g', null, p('mark', { class: 'm-mark' }), p('home', { class: 'm-home' }), p('homeRuin', { class: 'm-home is-ruin' }), p('tuft', { class: 'm-tuft' }), el.gTrees = s('g'), p('ship', { class: 'm-ship' })),
    p('below', { class: 'm-below' }),
    // Underground: a sheet of the map's paper laid over it all, see-through, with what's down there
    // drawn on it (drawUnder).
    el.veil = s('rect', { class: 'm-veil', x: -5000, y: -5000, width: 12000, height: 12000, visibility: 'hidden' }),
    el.gUnder = s('g', { visibility: 'hidden' }, A.PIPES.map((_, i) => p('pipe' + i, { class: 'm-pipe' })), p('sewer', { class: 'm-pipe' }), p('pass', { class: 'm-pass' }),
      A.PIPES.map((_, i) => p('pipeIn' + i, { class: 'm-pipein' })), p('sewerIn', { class: 'm-pipein' }), p('passIn', { class: 'm-passin' }), p('flow', { class: 'm-flow' }), p('grate', { class: 'm-grate' }), p('fall', { class: 'm-fall' })),
    el.gStairs = s('g', null, p('stair', { class: 'm-stair' }), p('step', { class: 'm-step' })),
    p('mouth', { class: 'm-mouth' }),
    p('regionLine', { class: 'm-region' }),
    el.gSketch = s('g', null, p('sketch', { class: 'm-sketch' })),
    p('pencil', { class: 'm-pencil' }),
    el.gJourney = s('g'),
    p('selLine', { class: 'm-sel' }),
    p('pend', { class: 'm-pend' }),
    p('draft', { class: 'm-draft' }));

    el.svg.addEventListener('pointerdown', onDown);
    el.svg.addEventListener('pointermove', onMove);
    el.svg.addEventListener('pointerup', (e) => onUp(e, false));
    el.svg.addEventListener('pointercancel', (e) => onUp(e, true));
    el.svg.addEventListener('lostpointercapture', (e) => onUp(e, true));
    el.svg.addEventListener('dblclick', onDouble);
    el.svg.addEventListener('keydown', onKey);
    el.svg.addEventListener('wheel', onWheel, { passive: false });

    // Paper grain over the map: dark specks on light pages, pale ones on dark (app.css picks).
    const grainFilter = (id, [r, g, b, a]) => s('filter', { id, x: 0, y: 0, width: '100%', height: '100%' },
      s('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.8', numOctaves: '3', seed: '4' }),
      s('feColorMatrix', { type: 'matrix', values: [0, 0, 0, 0, r, 0, 0, 0, 0, g, 0, 0, 0, 0, b, 0, 0, 0, a, 0].join(' ') }));
    const grain = s('svg', { class: 'map-grain', 'aria-hidden': 'true' },
      s('defs', null, grainFilter('grainD', GRAIN.light), grainFilter('grainN', GRAIN.dark)),
      s('rect', { class: 'gd', width: '100%', height: '100%', filter: 'url(#grainD)' }),
      s('rect', { class: 'gn', width: '100%', height: '100%', filter: 'url(#grainN)' }));

    el.words = h('div', { class: 'ov', 'aria-hidden': 'true' }, el.names = h('div', { class: 'ov' }));
    el.townLayer = h('div', { class: 'ov' });
    el.crowd = h('div', { class: 'ov', 'aria-hidden': 'true' }, el.stands = h('div', { class: 'ov' }), el.faces = h('div', { class: 'ov' }));
    el.scale = h('div', { class: 'lb scale-text' });
    el.scaleBar = s('svg', { height: 12, class: 'scale-bar' }, el.scalePath = s('path'));
    // The map's tools (in space only moving and zooming are left; the sky has tools of its own).
    const tb = (cls, label, d, onclick) => h('button', { type: 'button', class: 'tb ' + cls, 'aria-label': label, title: label, onclick }, svgIcon(d));
    el.tools = h('div', { role: 'toolbar', 'aria-label': 'Map tools', 'aria-orientation': 'vertical', class: 'panel map-tools' },
      TOOLS.map(([id, label, d]) => (el['tool_' + id] = h('button', {
        type: 'button', class: 'tb ' + (id === 'move' ? 'tb-map' : 'tb-draw'), 'aria-label': label, title: label, 'aria-pressed': 'false', onclick: () => setTool(id)
      }, svgIcon(d)))),
      SKY_TOOLS.map(([id, label, d]) => (el['sky_' + id] = h('button', {
        type: 'button', class: 'tb tb-sky', 'aria-label': label, title: label, 'aria-pressed': 'false', onclick: () => setSkyTool(id)
      }, svgIcon(d)))),
      h('div', { class: 'tb-rule', 'aria-hidden': 'true' }),
      tb('', 'Zoom in', 'M12 5v14M5 12h14', () => zoomBy(1.8)),
      tb('', 'Zoom out', 'M5 12h14', () => zoomBy(1 / 1.8)),
      el.homeBtn = tb('tb-map', 'Show the whole map', 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', () => flyTo(A.HOME)),
      el.growBtn = tb('tb-draw', 'Grow a world', GROW_ICON, openGrow),
      h('div', { class: 'tb-rule tb-map', 'aria-hidden': 'true' }),
      tb('tb-map', 'Out to space', SPACE_ICON, toSpace),
      tb('tb-map', 'Look up at the night sky', SKY_ICON, openSky),
      el.underBtn = tb('tb-map', 'See what’s underground', UNDER_ICON, () => setUnder(!M.layers.under)),
      tb('tb-sky', 'Back to the map', BACK_ICON, closeSky));
    el.underBtn.setAttribute('aria-pressed', 'false');
    el.canvas = h('canvas', { class: 'map-canvas', 'aria-hidden': 'true', hidden: true });
    el.probe = h('span', { class: 'map-probe', 'aria-hidden': 'true' });
    M.ctx = el.canvas.getContext('2d');
    el.crumbs = h('nav', { 'aria-label': 'Map level', class: 'panel crumbs' });
    el.floors = h('div', { class: 'panel map-floors', role: 'group', 'aria-label': 'Which floor', hidden: true }, [1, 0, -1].map((n) => h('button', { type: 'button', 'data-floor': String(n), 'aria-pressed': 'false', onclick: () => { M.floor = Math.max(0, n); setUnder(n < 0); } }, In.FLOORS[n])));
    el.hint = h('div', { class: 'panel map-hint' });
    el.toast = h('div', { class: 'map-toast', role: 'status', hidden: true });
    el.box = h('div', { class: 'mapbox' },
      el.svg, grain, el.words, el.townLayer, el.crowd, el.canvas, el.probe,
      h('div', { class: 'map-plate', 'aria-hidden': 'true' }),
      h('div', { class: 'compass', 'aria-hidden': 'true' },
        s('svg', { width: 62, height: 78, viewBox: '0 0 62 78' },
          s('circle', { cx: 31, cy: 46, r: 29 }), s('circle', { cx: 31, cy: 46, r: 23, class: 'thin' }),
          s('path', { d: 'M31 13v66M-2 46h66', class: 'thin' }), s('path', { d: 'M31 18l7 28-7-6-7 6z', class: 'solid' }),
          s('text', { x: 31, y: 11 }, 'N')),
        h('div', { class: 'scale' }, el.scale, el.scaleBar)),
      el.tools, el.crumbs, el.floors, el.hint, el.toast);

    el.side = h('aside', { class: 'atlas-side', 'aria-label': 'About the map' },
      el.layers = h('section', { 'aria-labelledby': 'layers-h' }),
      el.card = h('section', { class: 'selcard', 'aria-labelledby': 'sel-h' }),
      el.people = h('section', { 'aria-labelledby': 'who-h' }),
      el.index = h('section', { class: 'map-index', 'aria-label': 'Everything on the map' }));
    el.time = h('section', { class: 'atlas-time', 'aria-label': 'World time' });
    return h('div', { class: 'atlas' },
      h('h1', { class: 'visually-hidden' }, 'Map'),
      h('div', { class: 'atlas-top' }, el.box, el.side),
      el.time);
  }

  /* ---------- Drawing, a frame at a time ---------- */

  // Asks for parts to be drawn again at the next frame: world (the shapes), sel (the
  // selection), pins, side (the panel beside the map) and time (the year strip). What moves
  // with the view is drawn every frame.
  function redraw(...parts) {
    if (!M) return;
    for (const part of parts) M.need.add(part);
    if (!M.frame) M.frame = requestAnimationFrame(frame);
  }

  function frame() {
    if (!M) return;
    if (M.frame) { cancelAnimationFrame(M.frame); M.frame = 0; }
    const need = M.need;
    M.need = new Set();
    if (need.has('world')) drawWorld();
    if (need.has('world') && M.panel && M.panel.fresh) M.panel.fresh();
    if (need.has('world') || need.has('sel')) drawSel();
    if (need.has('world') || need.has('pins')) drawJourneys();
    drawView();
    if (need.has('side')) drawSide();
    if (need.has('time')) drawTime();
    // Space keeps moving (the moons go round); the sky only while it turns through the night.
    const moving = M.mode === 'space' || (M.mode === 'sky' && M.sky.turn);
    if (!M.frame && (M.flight || (moving && !reduced.matches))) M.frame = requestAnimationFrame(frame);
  }

  const view = () => {
    const vw = M.paper ? M.paper.wide : 1000 / M.cam.z, vh = vw * M.box.h / M.box.w;
    return { vw, vh, vx: M.cam.x - vw / 2, vy: M.cam.y - vh / 2 };
  };
  // Keeps the view on the map (and, out in space, between the world close up and all the
  // worlds at once). A globe's map is the whole world unrolled, edge to edge; out in space the
  // globe can be turned to any side, so the point of its map in the middle can be anywhere on
  // it (round the back, past an edge, is the other edge); coming back in, the view comes round
  // to the map.
  function clampCam(cam) {
    const globe = isGlobe(M.world), B = globe ? S.GLOBE : A.BOUNDS;
    const z = L.clamp(Number(cam && cam.z) || 1, zMinNow(), A.MAX_ZOOM), vw = 1000 / Math.max(z, 1), vh = vw * M.box.h / M.box.w;
    let x = Number(cam && cam.x), y = Number(cam && cam.y);
    if (!Number.isFinite(x)) x = A.HOME.x;
    if (!Number.isFinite(y)) y = A.HOME.y;
    if (globe) y = L.clamp(y, B.y0, B.y1);
    const bx = vw >= B.x1 - B.x0 ? (B.x0 + B.x1) / 2 : L.clamp(x, B.x0 + vw / 2, B.x1 - vw / 2);
    const by = vh >= B.y1 - B.y0 ? (B.y0 + B.y1) / 2 : L.clamp(y, B.y0 + vh / 2, B.y1 - vh / 2);
    // Flat, the map stops at its edges; curling into a globe, the view goes on round the back,
    // where the edges meet, and once they've met, up to the poles.
    if (z >= 1 || !globe) return { x: bx, y: by, z };
    const f = L.smooth(ROUND, 1, z), up = Math.min(vh, B.y1 - B.y0) / 2 * L.smooth(ROUND, MET, z);
    return { x: S.wrapX(x + (bx - x) * f), y: L.clamp(y, B.y0 + up, B.y1 - up), z };
  }
  const isGlobe = (id) => { const wd = M.worlds.get(id); return !wd || (wd.form || 'globe') === 'globe'; };
  // How far into the street maps the view is: 0 at zoom 3 or less, 1 at zoom 9 or more.
  const planT = (z) => L.smooth(0, 1, (Math.log(z) - Math.log(3)) / (Math.log(9) - Math.log(3)));
  const toWorld = (cx, cy, rect) => {
    const v = view();
    return [v.vx + (cx - rect.left) / rect.width * v.vw, v.vy + (cy - rect.top) / rect.height * v.vh];
  };
  const toBox = (q) => { const v = view(); return [(q[0] - v.vx) / v.vw * M.box.w, (q[1] - v.vy) / v.vh * M.box.h]; };
  const setD = (key, d) => { if (M.el[key].getAttribute('d') !== d) M.el[key].setAttribute('d', d); };
  const planId = (P) => { let n = planIds.get(P); if (!n) { n = ++planSerial; planIds.set(P, n); } return n; };

  // Inks the shapes on the map in this year. A shape linked to a wiki page goes by its title.
  function drawWorld() {
    const vis = [], ruins = new Set();
    for (const sh of M.data.shapes) {
      if (!onWorld(sh)) continue;
      const state = A.alive(sh, M.year);
      if (state === 'no' || sh.pts.length < 2) continue;
      if (state === 'ruin') ruins.add(sh.id);
      const page = sh.page && M.pages.get(sh.page);
      vis.push(page ? Object.assign({}, sh, { name: page.title }) : sh);
    }
    M.vis = vis;
    M.ruins = ruins;
    const W = M.W = A.world(vis, M.cache, M.worlds.get(M.world) || {});
    M.wWorld = M.world;
    M.gl = null;
    M.planKey = '';
    M.net = null;
    M.routes.clear();
    M.worldCache.clear();
    // The largest named land names the whole map (at the top of the map, not on it).
    let area = 0;
    M.mapLand = null;
    for (const g of W.lands) {
      const a = Math.abs(L.area(g.sh.pts));
      if (hasOwnName(g.sh) && a > area) { area = a; M.mapLand = g.sh; }
    }
    M.win = null; // (what's drawn of them is up to the view: fitWindow)
    planAhead();
    setD('pencil', W.pencils.map((g) => L.pathOf(g.pts, g.closed)).join('') +
      W.cityShapes.filter((x) => x.kind === 'pencil').map((x) => L.pathOf(x.pts, x.closed, L.f2)).join(''));
    drawCountries();
    drawPeaks();
    drawScan();
  }

  // A big town's streets take a moment to work out, so it's done ahead of time, a town at a time,
  // while nothing else is going on: zooming in to it then doesn't stop to wait for them.
  function planAhead() {
    const here = M, W = M.W, todo = W.towns.slice().sort((p, q) => q.r - p.r), idle = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 50 }), 200));
    const next = (left) => {
      if (M !== here || M.W !== W || !todo.length) return;
      if (left.timeRemaining() > 30) A.plan(todo.shift(), W, M.plans);
      idle(next);
    };
    idle(next);
  }

  // The countries: each one's colour along its border on land, on its own side, and the border
  // itself where you haven't drawn one along it. All its land is lit up while it's picked (drawSel).
  // (fitWindow draws their lines.)
  function drawCountries() {
    const path = (cls) => s('path', { class: cls, 'vector-effect': 'non-scaling-stroke' });
    M.nations = M.W.countries.map((g, i) => ({ g, clip: s('path', { 'clip-rule': 'evenodd' }), land: path('m-country'), band: path('m-within'), inland: path('m-inland'), front: path('m-front'), id: 'atlas-country' + i }));
    M.el.gCountry.replaceChildren(...M.nations.map((x) => (x.el = s('g', { style: '--tint:var(--c-' + x.g.tint + ')' }, s('clipPath', { id: x.id }, x.clip), x.land, s('g', { 'clip-path': 'url(#' + x.id + ')' }, x.band, x.inland), x.front))));
  }

  // The coasts, rivers, roads, borders and areas, as lines to draw: only what's in a window a
  // little wider than the view, and no finer than the screen can show (trim.js). They're made
  // again when the view leaves the window, or has zoomed far enough to need more of them or less.
  // (All of them in full, at every step of a drag, is what makes a big map lag.)
  function fitWindow(v, k) {
    const W = M.W, lay = M.layers, was = M.win, size = Tr.sizeOf(M.paper ? k * M.paper.fine : k), edge = 26 / k; // (half as wide as the widest line, and a little more)
    const plain = !lay.ground, sketch = lay.sketch;
    if (was && was.W === W && was.size === size && was.plain === plain && was.sketch === sketch && v.vx - edge >= was.box[0] && v.vy - edge >= was.box[1] && v.vx + v.vw + edge <= was.box[2] && v.vy + v.vh + edge <= was.box[3]) return;
    const pad = (M.paper ? 0 : Math.max(v.vw, v.vh) * 0.3) + edge, w = Tr.frame([v.vx - pad, v.vy - pad, v.vx + v.vw + pad, v.vy + v.vh + pad], size), rough = Object.assign({}, w, { fine: 1 / w.k, curved: false }), angular = Object.assign({}, w, { curved: false });
    M.win = { W, plain, sketch, size, box: w.box, w, angular };
    drawSelLine();
    const closed = (pts) => ({ pts, closed: true }), line = (pts) => ({ pts, closed: false }), rings = (g) => g.rings || [g.poly];
    setD('land', Tr.areas(W.lands.map((g) => g.poly), w));
    setD('coast', Tr.lines(W.coasts.list, w));
    setD('shore', Tr.lines(W.coasts.list, rough)); // (the ripples round it, which are wide and faint, and your sketch lines, can be a little rougher)
    setD('forestWash', plain ? Tr.areas(W.forests.flatMap(rings), w) : '');
    setD('marshWash', plain ? Tr.areas(W.marshes.flatMap(rings), w) : '');
    setD('lake', Tr.areas(W.lakes.map((g) => g.poly), w));
    setD('lakeRip', Tr.lines(W.lakes.map((g) => closed(g.rip)), w));
    const dug = W.rivers.filter((g) => g.dug), ends = dug.flatMap((g) => (g.dry || []).flatMap((on, i) => (on ? [line(endOf(g.pts, i, 1.9))] : [])));
    setD('river', Tr.areas(W.rivers.filter((g) => !g.dug).map((g) => g.poly), w));
    for (const key of ['dug', 'dugIn']) setD(key, Tr.lines(dug.map((g) => line(g.pts)), w));
    for (const key of ['basin', 'basinIn']) setD(key, Tr.lines(ends, w));
    // (a lock's gates are a chevron across it)
    setD('lock', dug.flatMap((g) => g.locks).filter((o) => L.inBB(o.at, w.box, 2)).map(({ at: [x, y], way: [a, b] }) => { const r = A.WIDE / 2; return L.pathOf([[x - a * 0.35 - b * r, y - b * 0.35 + a * r], [x + a * 0.25, y + b * 0.25], [x - a * 0.35 + b * r, y - b * 0.35 - a * r]], false, w.f); }).join(''));
    setD('sealane', Tr.dashed(W.lanes.flatMap((g) => g.parts.map(line)), w));
    for (const key of ['tunnel', 'tunnelIn']) setD(key, Tr.dashed(W.tunnels.map((g) => line(g.pts)), w));
    setD('below', Tr.dashed(W.passages.map((g) => line(g.pts)), w));
    const roads = Tr.dashed(W.roads.flatMap((g) => g.parts.map(line)), w);
    setD('road', roads); setD('roadIn', roads);
    setD('city', Tr.areas(W.towns.filter((tw) => tw.ring).map((tw) => tw.ring), angular));
    setD('border', Tr.dashed(W.borders.map((g) => line(g.pts)), w));
    setD('regionLine', Tr.dashed(W.regions.flatMap(rings).map(closed), w));
    setD('sketch', sketch ? Tr.dashed(M.vis, rough) : '');
    for (const { g, clip, land, band, inland, front } of M.nations) {
      const d = Tr.areas(rings(g), w);
      clip.setAttribute('d', d);
      land.setAttribute('d', d);
      band.setAttribute('d', Tr.lines(rings(g).map(closed), rough));
      inland.setAttribute('d', Tr.lines(g.inland.map(line), w));
      front.setAttribute('d', Tr.dashed(g.front.map(line), w));
    }
  }

  // The last stretch of a line, so long, from its first end (0) or its other one (1).
  function endOf(pts, end, long) {
    const cum = L.cum(pts), all = cum[cum.length - 1] || 1, f = Math.min(1, long / all);
    return end ? [L.along(pts, 1 - f)].concat(pts.filter((p, i) => cum[i] > all * (1 - f))) : pts.filter((p, i) => cum[i] < all * f).concat([L.along(pts, f)]);
  }

  // The mouths of the tunnels: a small dark arch each, about the same size on the screen on the whole
  // map (it stands, as the mountains do), and as wide as the tunnel on the street maps (it's seen from above).
  function drawMouths(z, k, t) {
    const key = [Math.round(Math.log2(k) * 24), t > 0.5].join();
    if (M.mouths && M.mouths.W === M.W && M.mouths.key === key) return;
    M.mouths = { W: M.W, key };
    const r = Math.max(4.6 * nameScale(z), 0.31 * k) / k, f = (v) => v.toFixed(3);
    setD('mouth', M.W.tunnels.flatMap((g) => g.mouths).map(({ at: [x, y], way: [a, b] }) => (t > 0.5
      ? 'M' + f(x - b * r) + ' ' + f(y + a * r) + 'A' + f(r) + ' ' + f(r) + ' 0 0 0 ' + f(x + b * r) + ' ' + f(y - a * r) + 'Z'
      : 'M' + f(x - r) + ' ' + f(y + r * 0.7) + 'V' + f(y - r * 0.2) + 'A' + f(r) + ' ' + f(r) + ' 0 0 1 ' + f(x + r) + ' ' + f(y - r * 0.2) + 'V' + f(y + r * 0.7) + 'Z')).join(''));
  }

  // What's underground: the tunnels, and under the towns in view their sewers and what you've drawn
  // there, on a see-through sheet over the map while you're looking at it (setUnder). While you
  // aren't, what you drew there is only dashed, with the stairs down to it.
  function drawUnder(plans, k, t) {
    const el = M.el, W = M.W, low = M.layers.under, shown = (g, on) => g.setAttribute('visibility', on ? 'visible' : 'hidden'), before = low ? el.gUnder : el.gRoads;
    if (el.gTunnels.nextSibling !== before) before.before(el.gTunnels);
    el.gTunnels.classList.toggle('is-low', low);
    shown(el.veil, low);
    shown(el.gUnder, low && t > 0.01);
    shown(el.gStairs, t > 0.01);
    shown(el.below, !low && t > 0.01);
    if (t < 0.01) return;
    const all = plans.filter(([tw]) => low || W.passages.some((g) => g.sh.town === tw.id)).map(([tw]) => A.under(tw, W, M.plans)), key = low + '|' + all.map(planId).join();
    if (M.underKey !== key) {
      M.underKey = key;
      const of = (part) => all.map((U) => U[part]).join('');
      setD('stair', of(low ? 'stairD' : 'stairOutD'));
      setD('step', of(low ? 'stepD' : 'stepOutD'));
      A.PIPES.forEach((_, i) => { const d = low ? all.map((U) => U.pipes[i]).join('') : ''; setD('pipe' + i, d); setD('pipeIn' + i, d); });
      for (const [part, ...keys] of [['sewerD', 'sewer', 'sewerIn'], ['passD', 'pass', 'passIn'], ['flowD', 'flow'], ['grateD', 'grate'], ['fallD', 'fall']]) for (const key of keys) setD(key, low ? of(part) : '');
    }
    for (const g of [el.gUnder, el.gStairs, el.below]) g.style.opacity = L.f2(t);
    // (each as wide as it is, with its two walls a line each; from further off, only a line)
    const wide = (name, w, least) => { el[name].style.strokeWidth = L.f2(Math.max(least, w * k + 1.8)) + 'px'; el[name === 'pass' ? 'passIn' : name.replace(/^([a-z]+)/, '$1In')].style.strokeWidth = L.f2(w * k < 1.1 ? 0 : w * k - 0.4) + 'px'; };
    A.PIPES.forEach((w, i) => wide('pipe' + i, w, [0.9, 1.3, 1.8, 2.4][i]));
    wide('sewer', 0.36, 1.8);
    wide('pass', 0.3, 1.8);
    el.pipe0.style.opacity = el.pipeIn0.style.opacity = L.f2(L.smooth(4, 9, 1.0 * k));
    const near = L.smooth(12, 22, k);
    for (const name of ['flow', 'grate']) { shown(el[name], low && near > 0.01); el[name].style.opacity = L.f2(near); }
  }
  // Every building of a town, as interiors.js has them: { key, type, at, w, d, ang, seed, sh (the shape,
  // for one you drew, or named), given (you've only named it) }. What's in one goes by the place it
  // stands, so it's always the same.
  const buildingsOf = new WeakMap();
  function buildingsIn(tw, P) {
    let list = buildingsOf.get(P);
    if (!list) {
      const of = (o, type) => { const at = L.f2(o.at[0]) + ',' + L.f2(o.at[1]); return { spot: at, key: tw.id + ':' + at + ':' + type + (o.sh ? ':' + o.sh.id : ''), tw, type, at: o.at, w: o.w, d: o.d, ang: o.ang, seed: o.sh ? A.seedOf(o.sh) : L.hash(tw.id + '|' + at), place: tw.id + '|' + at, sh: o.sh || null, given: false, r: Math.hypot(o.w, o.d) / 2 }; };
      list = P.builds.map((o) => of(o, o.type)).concat(P.homes.map((o) => of(o, 'house')));
      buildingsOf.set(P, list);
    }
    if (list.W !== M.W) { list.W = M.W; nameThem(tw, list); }
    return list;
  }
  // Which of them you've named. A great one is the one of its kind, wherever that is now; a house is the
  // nearest one to where it was. lost: those with nothing standing there since the town was laid out again.
  function nameThem(tw, list) {
    for (const b of list) if (b.given) { b.sh = null; b.given = false; }
    list.lost = [];
    for (const sh of M.W.named) {
      if (sh.town !== tw.id) continue;
      const type = A.buildingOf(sh), c = L.centroid(sh.pts);
      let best = null, far = type === 'house' ? 3 : Infinity;
      for (const b of list) if (!b.sh && b.type === type) { const d = L.dist(c, b.at); if (d < far) { far = d; best = b; } }
      if (best) { best.sh = sh; best.given = true; } else list.lost.push(sh);
    }
  }
  // One as interiors.js needs it, with what you've said of it; what it goes by in the cache; a room's name.
  const asBuilt = (b) => (b.sh ? Object.assign({}, b, { trade: b.sh.trade, seed: b.given ? (b.sh.ver ? L.hash(b.place + ':' + b.sh.ver) : b.seed) : A.seedOf(b.sh) }) : b);
  const insideKey = (b) => b.key + (b.sh ? '|' + (b.sh.ver || 0) + (b.sh.trade || '') : '');
  const roomName = (b, r) => (b.sh && b.sh.rooms && b.sh.rooms[r.key]) || r.name;
  // One by its key, in view or not; and the one a shape is.
  const buildingsAt = (id) => { const tw = M.W && M.W.towns.find((x) => x.id === id); return tw ? buildingsIn(tw, A.plan(tw, M.W, M.plans)) : []; };
  const ownBy = (key) => buildingsAt(key.split(':')[0]).find((b) => b.key === key) || null;
  const builtAs = (sh) => (sh.kind === 'building' && sh.town ? buildingsAt(sh.town).find((b) => b.sh && b.sh.id === sh.id) || null : null);
  // The first thing you say of one of a town's own buildings is kept as a shape of yours that says which one it is.
  async function keepOwn(b, changes) {
    if (b.sh) { await save('shapes', b.sh.id, changes); return redraw('world', 'side'); }
    if (b.keeping) return;
    b.keeping = true;
    try {
      const r = await App.api('POST', '/api/map/shapes', Object.assign({ world: M.world, kind: 'building', level: 'city', town: b.tw.id, gen: b.tw.id, pts: A.round(L.rect(b.at, b.w, b.d, b.ang)), closed: true, mark: b.type, canon: false }, changes));
      if (!M) return;
      M.data.shapes.push(r.item);
      if (M.sel && M.sel.list === 'own' && M.sel.id === b.key) M.sel = { list: 'shapes', id: r.item.id };
      redraw('world', 'sel', 'side');
    } catch (e) {
      App.toast(e.message);
    } finally { b.keeping = false; }
  }
  // (fallen: only the footings of its walls are left; wet: water stands on its floors)
  const paintInside = (I, b, floor, state) => {
    const p = (d, cls) => (d ? s('path', { d, class: cls, 'vector-effect': 'non-scaling-stroke' }) : null), floors = (o) => In.PARTS.map((m) => p(o[m], 'in-' + m));
    // (on the ground floor, all of the building is wall but its rooms)
    const solid = floor === 0 && b.type !== 'house' && b.type !== 'arena' ? A.standing(b.type, b, (n) => n.toFixed(4)).solid : '';
    const all = (o) => In.PARTS.map((m) => o[m] || '').join('');
    if (state === 'fallen') return s('g', { class: 'is-fallen' }, p(I.wallD + all(I.floorD) + I.doorD, 'in-wall'));
    return s('g', null, p(solid + I.wallD, 'in-wall'), floors(I.floorD), p(I.grainD, 'in-grain'), p(I.roundWallD, 'in-wall'), floors(I.roundD), p(I.roundGrainD, 'in-grain'), p(I.doorD, 'in-stone'), state === 'wet' ? s('g', { class: 'in-flood' }, [all(I.floorD), all(I.roundD), I.doorD].map((d) => p(d, 'in-water'))) : null, p(I.windowD, 'in-window'), p(I.leafD, 'in-leaf'), Object.entries(I.setD).map(([m, d]) => p(d, 'in-set in-set-' + m)), p(I.lineD, 'in-line'));
  };
  // The rooms of the buildings that are big enough on the screen, on the floor you're looking at (the
  // cellars, while you're looking underground): each over its roof, which gives way to it.
  function drawInsides(plans, v, k) {
    const el = M.el, low = M.layers.under, floor = low ? -1 : M.floor, before = low ? el.gStairs : el.veil, seen = new Set(), list = [];
    if (el.gIn.nextSibling !== before) before.before(el.gIn);
    if (k > 60) for (const [tw, P] of plans) if (!M.ruins.has(tw.id)) for (const b of buildingsIn(tw, P)) {
      const px = Math.min(b.w, b.d) * k, [from, to] = OPENS[b.type === 'house' ? 'house' : 'great'];
      if (px < from || Math.abs(b.at[0] - M.cam.x) > v.vw / 2 + b.r || Math.abs(b.at[1] - M.cam.y) > v.vh / 2 + b.r) continue;
      const hurt = floor >= 0 && modsOf(tw).length ? A.scars(tw, M.W, M.plans, modsOf(tw)) : null, state = !hurt ? '' : hurt.down.has(b.spot) ? 'fallen' : floor === 0 && hurt.flooded && hurt.flooded(b.at) ? 'wet' : '', key = insideKey(b) + '|' + floor + state;
      let g = M.insides.get(key);
      if (!g) {
        // (of one that's fallen there's nothing left upstairs, and on the ground floor only the rooms you've named are called anything)
        let I = state === 'fallen' && floor > 0 ? null : In.inside(asBuilt(b), floor);
        if (I && state === 'fallen') I = Object.assign({}, I, { rooms: I.rooms.filter((r) => b.sh && b.sh.rooms && b.sh.rooms[r.key]) });
        M.insides.set(key, g = { b, I, state, el: I && paintInside(I, b, floor, state) });
        if (g.el) el.gIn.append(g.el);
      }
      const op = L.smooth(from, to, px);
      if (g.el) g.el.style.opacity = L.f2(op);
      seen.add(key);
      if (op > 0.5) list.push(g);
    }
    for (const [key, g] of M.insides) if (!seen.has(key)) { if (g.el) g.el.remove(); M.insides.delete(key); }
    // (the one you're in is the one in the middle of the view)
    const here = list.map((g) => ({ g, d: Math.hypot(g.b.at[0] - M.cam.x, g.b.at[1] - M.cam.y) - Math.min(g.b.w, g.b.d) / 2 })).filter((o) => o.d < v.vw * 0.12).sort((p, q) => p.d - q.d)[0];
    M.inNow = { key: list.map((g) => insideKey(g.b) + g.state + (g.b.sh && g.b.sh.rooms ? JSON.stringify(g.b.sh.rooms) : '')).join() + '|' + floor, list, here: here ? here.g.b : null };
    if (el.floors.hidden === list.length > 0) el.floors.hidden = !list.length;
    for (const b of el.floors.children) b.setAttribute('aria-pressed', String(Number(b.dataset.floor) === floor));
  }
  const isNamed = (sh) => hasOwnName(sh) || !!(sh.page && M.pages.has(sh.page));
  // What a building's called: your name for it, or what it is (a house, by who works there).
  function buildingName(b) {
    if (b.sh && isNamed(b.sh)) return nameOf(b.sh);
    if (b.type !== 'house') return A.BUILDINGS[b.type].name;
    const front = (In.layout(asBuilt(b)).get(0) || []).find((o) => In.TRADES.includes(o.kind));
    return front ? In.ROOMS[front.kind].name : 'A house';
  }
  // The building at a point of a street map, if the map's close enough to tell; and into it, so that it fills the view.
  function buildingAt(q) {
    if (M.cam.z < 9 || !M.layers.cities) return null;
    const k = M.box.w / view().vw;
    for (const [tw, P] of plansIn(view(), 1)) { const b = buildingsIn(tw, P).find((o) => Math.min(o.w, o.d) * k > (o.type === 'house' ? 20 : 12) && L.dist(q, o.at) < o.r && L.inPoly(q, L.rect(o.at, o.w, o.d, o.ang))); if (b) return b; }
    return null;
  }
  function flyInto(b) {
    const v = view(), bb = L.bbox(L.rect(b.at, b.w, b.d, b.ang)), z = Math.min(1000 / ((bb[2] - bb[0]) * 1.35), 1000 * (v.vh / v.vw) / ((bb[3] - bb[1]) * 1.45));
    flyTo({ x: b.at[0], y: b.at[1], z: L.clamp(z, 9, A.MAX_ZOOM) });
  }
  // Looks underground, or comes back up.
  function setUnder(on) {
    M.layers.under = on;
    M.el.underBtn.setAttribute('aria-pressed', String(on));
    M.el.box.classList.toggle('is-under', on);
    redraw('side');
  }

  // The mountains, the furthest first, so that each stands in front of those behind it. They're
  // placed and sized as the map is drawn (drawPlate).
  function drawPeaks() {
    const path = (pts, closed) => L.pathOf(pts, closed, L.f2), ink = (d, cls) => s('path', { d, class: cls, 'vector-effect': 'non-scaling-stroke' });
    M.peakEls = A.peaksOf(M.W).map((pk) => [s('g', null, ink(path(pk.line, true), 'm-mtnfill'), ink(path(pk.shade, true), 'm-mtnshade'), ink(path(pk.line), 'm-mtn'), ink(pk.strokes.map((q) => path(q)).join(''), 'm-hatch')), pk]);
    M.el.gPeaks.replaceChildren(...M.peakEls.map(([g]) => g));
  }

  // The trees (as inOrder in trees.js has them), a path for each lot of them.
  function drawTrees(lots) {
    const g = M.el.gTrees;
    while (g.childNodes.length > lots.length) g.lastChild.remove();
    lots.forEach(({ ink, d }, i) => {
      const el = g.childNodes[i] || g.appendChild(s('path', { 'vector-effect': 'non-scaling-stroke' }));
      el.setAttribute('class', 'm-tree t-' + ink);
      el.setAttribute('d', d);
    });
  }
  // What the forests on a world's map are made of (woods in ground.js).
  const woodsOf = (id, W) => Gr.woods(W, M.worlds.get(id));

  // The ground under a world's map (ground.js), or null while its colours are off.
  function groundOf(id, W) {
    if (!M.layers.ground || !W) return null;
    if (!M.grounds.has(id)) M.grounds.set(id, new Map());
    return Gr.ground(W, M.worlds.get(id), M.grounds.get(id));
  }
  // Paints the ground, when the map, the colours or the layer has changed. (While a slider's
  // being dragged it waits for a pause, as it takes a moment.)
  function drawGround() {
    const el = M.el, C = colors(), was = M.painted, now = performance.now();
    if (was && was.W === M.W && was.C === C && was.on === M.layers.ground) return;
    clearTimeout(M.groundWait);
    if (was && was.world === M.world && was.on === M.layers.ground && was.C === C && now - was.at < 260) { M.groundWait = setTimeout(() => redraw(), 200); return; }
    const G = groundOf(M.world, M.W);
    M.painted = { W: M.W, C, on: M.layers.ground, world: M.world, G, at: now, key: was && was.key };
    el.box.classList.toggle('is-plain', !M.layers.ground);
    el.gWash.setAttribute('visibility', G ? 'hidden' : 'visible');
    M.gl = null; // (its marks are drawn with the trees)
    if (!G) { el.ground.setAttribute('visibility', 'hidden'); M.painted.key = null; return; }
    if (was && was.key === G && was.C === C) { el.ground.setAttribute('visibility', 'visible'); return; }
    M.painted.key = G;
    const pen = groundPicture(G, C), big = pen.canvas, place = () => {
      const [x0, y0, x1, y1] = G.box;
      for (const [k, v] of [['x', x0], ['y', y0], ['width', x1 - x0], ['height', y1 - y0]]) el.ground.setAttribute(k, L.f2(v));
      el.ground.setAttribute('visibility', 'visible');
    };
    if (M.paper) { M.paper.pics.set(el.ground, big); place(); return; }
    const url = URL.createObjectURL(bitmapOf(pen.getImageData(0, 0, big.width, big.height))), img = new Image(), here = M, turn = ++M.groundTurn;
    const show = () => {
      if (M !== here || M.groundTurn !== turn || M.painted.key !== G) { URL.revokeObjectURL(url); return; }
      if (M.groundUrl) URL.revokeObjectURL(M.groundUrl);
      M.groundUrl = url;
      place();
      el.ground.setAttribute('href', url);
    };
    img.src = url;
    img.decode().then(show, show); // (so that the old one stays until the new one's ready to show)
  }
  // The ground painted in these colours, on a canvas (answers with its context). It has a point for
  // every few units of the map, so it's painted finer, and those run together: drawn as it is,
  // they'd show close up.
  const FINER = 3;
  function groundPicture(G, C) {
    const pic = G.paint(C.ground), k = FINER, cv = document.createElement('canvas'), big = document.createElement('canvas'), pen = big.getContext('2d', { willReadFrequently: true });
    cv.width = pic.width;
    cv.height = pic.height;
    cv.getContext('2d').putImageData(new ImageData(pic.data, pic.width, pic.height), 0, 0);
    big.width = pic.width * k;
    big.height = pic.height * k;
    pen.imageSmoothingQuality = 'high';
    pen.filter = 'blur(' + 0.62 * k + 'px)';
    pen.drawImage(cv, 0, 0, big.width, big.height);
    return pen;
  }
  // A picture as a file: a bitmap, with its points as they are. (A canvas can make a PNG of itself,
  // but it waits for the page to be idle first, for up to two seconds.)
  function bitmapOf({ width, height, data }) {
    const HEAD = 122, v = new DataView(new ArrayBuffer(HEAD)), put = (at, n) => v.setInt32(at, n | 0, true);
    v.setUint16(0, 0x424d); // BM
    put(2, HEAD + data.length);
    put(10, HEAD);
    put(14, 108); // (what follows says which bits of a point are red, green, blue and alpha)
    put(18, width);
    put(22, -height); // (from the top down)
    v.setUint16(26, 1, true);
    v.setUint16(28, 32, true);
    put(30, 3);
    put(34, data.length);
    [0xff, 0xff00, 0xff0000, 0xff000000].forEach((bits, i) => put(54 + i * 4, bits));
    put(70, 0x73524742); // sRGB
    return new Blob([v, data], { type: 'image/bmp' });
  }

  // The scan being traced over, fitted to the plate.
  function drawScan() {
    const sc = M.world === HOME_ID ? M.data.scan : null, img = M.el.scan;
    if (!sc) { img.setAttribute('visibility', 'hidden'); img.removeAttribute('href'); return; }
    const k = Math.min(1000 / sc.w, 1100 / sc.h), w = sc.w * k, ht = sc.h * k;
    img.setAttribute('x', L.f2(500 - w / 2));
    img.setAttribute('y', L.f2(310 - ht / 2));
    img.setAttribute('width', L.f2(w));
    img.setAttribute('height', L.f2(ht));
    const href = '/api/map/scan?v=' + encodeURIComponent(sc.changed || '');
    if (img.getAttribute('href') !== href) img.setAttribute('href', href);
    img.setAttribute('visibility', 'visible');
    img.style.opacity = sc.opacity;
  }

  // The dashed gilt outline round the selected shape.
  function drawSel() {
    const sh = M.sel && M.sel.list === 'shapes' ? M.vis.find((x) => x.id === M.sel.id) : null, closed = (pts) => ({ pts, closed: true });
    const own = M.sel && M.W && (M.sel.list === 'own' ? ownBy(M.sel.id) : sh && A.isGiven(sh) ? builtAs(sh) : null);
    let lines = [], sharp = [];
    if (own) { const out = own.type === 'house' ? 0.08 : 0.24; sharp = [closed(L.rect(own.at, own.w + out, own.d + out, own.ang))]; } else if (sh && M.W) {
      const W = M.W, pick = (arr) => arr.find((g) => g.sh.id === sh.id);
      const area = pick(W.lands) || pick(W.lakes) || pick(W.forests) || pick(W.marshes) || pick(W.regions) || pick(W.countries) || pick(W.terrains) || pick(W.districts), stands = pick(W.buildings);
      const runs = W.rivers.concat(W.roads, W.tunnels, W.passages, W.borders, W.lanes.flatMap((g) => g.parts.map((pts) => ({ sh: g.sh, pts })))).filter((g) => g.sh.id === sh.id); // (a river can be in pieces)
      const mt = pick(W.mountains);
      if (M.fix && M.fix.id === sh.id) sharp = A.shownOf(W, sh);
      else if (area) lines = (area.rings || [area.poly]).map(closed);
      else if (stands) sharp = [closed(L.rect(stands.at, stands.w + 0.5, stands.d + 0.5, stands.ang))];
      else if (runs.length) lines = runs;
      else if (mt) lines = [{ pts: mt.line }];
      else if (sh.kind === 'city' || sh.kind === 'wall') sharp = A.shownOf(W, sh);
      else if (!A.isTown(sh) && sh.kind !== 'landmark') sharp = [sh]; // (a dot or a picture is ringed itself)
    }
    M.selLines = { lines, sharp };
    drawSelLine();
    for (const x of M.nations) x.el.classList.toggle('is-picked', !!sh && x.g.sh.id === sh.id);
    M.el.svg.classList.toggle('is-fix', !!M.fix);
  }
  const drawSelLine = () => { if (M.win && M.selLines) setD('selLine', Tr.dashed(M.selLines.lines, M.win.w) + Tr.dashed(M.selLines.sharp, M.win.angular)); };

  // Each person's journey on this world: a dotted line from pin to pin in year order (along
  // the roads, where they go by road), fainter after where they are this year.
  function drawJourneys() {
    const g = M.el.gJourney;
    g.replaceChildren();
    for (const [pageId, stops] of personStops()) {
      if (stops.length < 2) continue;
      const here = whereIn(stops), i = here ? stops.indexOf(here) : -1, ink = 'stroke:' + inkOf(pageId), past = [], next = [];
      for (let j = 1; j < stops.length; j++) {
        if (!onWorld(stops[j - 1]) || !onWorld(stops[j])) continue;
        (j <= i ? past : next).push(L.pathOf(legPath(stops[j - 1], stops[j]), false, L.f2));
      }
      if (past.length) g.append(s('path', { d: past.join(''), 'vector-effect': 'non-scaling-stroke', class: 'm-journey', style: ink }));
      if (next.length) g.append(s('path', { d: next.join(''), 'vector-effect': 'non-scaling-stroke', class: 'm-journey is-later', style: ink }));
    }
  }

  // The way from one of someone's pins to their next: along the roads where the next pin says
  // they go by road and the map has a road between the two, over the water where it says they go by
  // that and there's any, else straight across.
  function legPath(a, b) {
    const by = b.route || 'road';
    if (by === 'straight' || !M.W || (by === 'road' && !M.W.roads.length)) return [a.at, b.at];
    if (by === 'road' && !M.net) M.net = A.roadNet(M.W);
    const key = by + ':' + a.at.join(',') + '>' + b.at.join(',');
    let way = M.routes.get(key);
    if (way === undefined) { way = by === 'water' ? A.voyage(M.W, a.at, b.at) : A.route(M.net, a.at, b.at); M.routes.set(key, way); }
    return way || [a.at, b.at];
  }

  // Everything that moves with the camera: the map, and below zoom 1 the canvas over it (the
  // map on its world, out in space), or the night sky.
  function drawView() {
    const el = M.el, z = M.cam.z, mode = M.sky ? 'sky' : z < 1 ? 'space' : 'map';
    if (mode !== M.mode) { M.mode = mode; modeChanged(); }
    const a = M.sky ? 1 : L.smooth(1, ZM, z), out = a > 0.999, rest = String(L.f2(1 - a));
    if (el.box.classList.contains('is-out') !== out) el.box.classList.toggle('is-out', out);
    el.canvas.hidden = a < 0.001;
    el.canvas.style.opacity = String(L.f2(a));
    el.svg.style.opacity = rest;
    el.words.style.opacity = rest;
    el.townLayer.style.opacity = rest;
    el.crowd.style.opacity = rest;
    if (!out) drawPlate();
    if (a >= 0.001) { if (M.sky) drawSkyNow(); else drawSpace(); }
    el.svg.style.cursor = cursorNow();
    drawCrumbs();
    drawHint();
    const fine = (n) => Number(n.toFixed(5)), camKey = M.world + '|' + fine(M.cam.x) + '|' + fine(M.cam.y) + '|' + L.f2(M.cam.z);
    if (camKey !== M.camKey) {
      M.camKey = camKey;
      keep.set(sessionStorage, 'wpt-map-cam', { x: fine(M.cam.x), y: fine(M.cam.y), z: L.f2(M.cam.z) });
    }
  }

  // The map itself, in SVG.
  function drawPlate() {
    const el = M.el, v = view(), z = M.cam.z, k = M.box.w / v.vw, t = planT(z), lay = M.layers, W = M.W;
    el.svg.setAttribute('viewBox', [v.vx, v.vy, v.vw, v.vh].map((n) => n.toFixed(4)).join(' ')); // (to a hundredth of a pixel, close up, or the map would shake as it moves)
    fitWindow(v, k);
    drawGround();

    // Rivers and roads widen as you zoom in: a river's banks show, and roads become streets.
    const width = (key, w) => { el[key].style.strokeWidth = L.f2(Math.max(0, w)) + 'px'; };
    width('gRivers', L.lerp(1.1, 2.4, L.smooth(1.4, 7, z)));
    el.gRiverIn.style.opacity = String(L.f2(L.smooth(4, 10, 1.4 * k)));
    width('dug', Math.max(3.3, A.WIDE * k + 2.2));
    width('dugIn', Math.max(1.3, A.WIDE * k));
    el.basin.style.strokeWidth = L.f2(A.WIDE * 1.9 + 2.2 / k);
    el.lock.style.opacity = L.f2(L.smooth(3, 8, z));
    width('tunnel', Math.max(3.4, 0.62 * k));
    width('tunnelIn', Math.max(1.6, 0.62 * k - 2.4));
    drawMouths(z, k, t);
    const roadPx = Math.max(1.4, 0.62 * k), street = roadPx > 4;
    width('road', roadPx);
    el.road.style.stroke = street ? 'var(--map-ink)' : 'var(--road)';
    el.road.style.strokeDasharray = street ? 'none' : '6 5';
    width('roadIn', 0.46 * k);
    el.roadIn.style.opacity = street ? '1' : '0';
    const shown = (g, on) => g.setAttribute('visibility', on ? 'visible' : 'hidden');
    shown(el.gRivers, lay.borders);
    shown(el.gRiverIn, lay.borders);
    shown(el.gDugIn, lay.borders);
    shown(el.gLanes, lay.lanes);
    shown(el.gTunnels, lay.borders);
    shown(el.mouth, lay.borders);
    shown(el.gRoads, lay.borders);
    shown(el.gRoadIn, lay.borders);
    shown(el.gSketch, lay.sketch);
    shown(el.gJourney, lay.people);
    el.gJourney.style.opacity = L.f2(1 - 0.65 * t);
    const selShape = M.sel && M.sel.list === 'shapes' ? shapeById(M.sel.id) : null;
    shown(el.regionLine, M.tool === 'sketch' || (selShape && selShape.kind === 'region') || (M.paper && W.regions.some((g) => g.sh.id === M.paper.of)));
    // The countries' colours grow fainter as the street maps come in.
    shown(el.gCountry, lay.countries);
    el.gCountry.style.opacity = L.f2(L.lerp(1, 0.45, t));
    el.gCountry.style.setProperty('--band', L.f1(L.lerp(16, 44, L.smooth(1, 7, z))) + 'px'); // (half of it is outside, where it doesn't show)

    const pct = (q) => [(q[0] - v.vx) / v.vw * 100, (q[1] - v.vy) / v.vh * 100];
    const inView = (q, m) => q[0] > -m && q[0] < 100 + m && q[1] > -m && q[1] < 100 + m;
    const plans = plansIn(v, t);
    const planKey = plans.map(([tw, P]) => tw.id + ':' + planId(P) + (M.ruins.has(tw.id) ? '!' : '') + modsOf(tw).map((m) => m.id + m.much).join('')).join(',');
    const out = pinsOut(k);
    drawInsides(plans, v, k);
    layNames(z, k, t, plans, planKey, out);

    // Trees, tufts and mountains fade out as the street maps come in, and there mountains are seen
    // from above, by the strokes down their slopes. No tree is drawn under a name.
    const glyphOp = 1 - L.smooth(3, 6, z), slopeOp = L.smooth(3.4, 7, z);
    shown(el.slope, slopeOp > 0.01);
    shown(el.gCity, lay.cities);
    el.city.style.fillOpacity = L.f2(L.lerp(0.42, 0.22, slopeOp));
    if (slopeOp > 0.01) {
      el.slope.style.opacity = L.f2(slopeOp * L.lerp(0.62, 0.4, L.smooth(8, 20, z)));
      const near = M.peakEls.filter(([, pk]) => { const e = A.footprint(pk); return e.c[0] + e.rx > v.vx && e.c[0] - e.rx < v.vx + v.vw && e.c[1] + e.ry > v.vy && e.c[1] - e.ry < v.vy + v.vh; });
      const key = W.ctxSig + near.map(([, pk]) => pk.at).join('|');
      if (M.slopeKey !== key) { M.slopeKey = key; setD('slope', near.map(([, pk]) => A.slopes(W, pk, M.slopes)).join('')); }
    }
    if (glyphOp > 0.01) {
      const zq = Math.round(z * 50) / 50;
      if (!M.gl || M.gl.zq !== zq || M.gl.names !== M.names || M.gl.cities !== lay.cities || M.gl.lanes !== lay.lanes || M.gl.win !== M.win) {
        const g = A.glyphs(W, zq, M.names.clear, M.win.box, woodsOf(M.world, W));
        M.gl = { zq, names: M.names, cities: lay.cities, lanes: lay.lanes, win: M.win };
        setD('ship', lay.lanes ? W.lanes.map((x) => (x.ship ? A.shipAt(x.ship.at, x.ship.way, shipPx(z) / 24 / k) : '')).join('') : '');
        drawTrees(g.trees); setD('tuft', g.tuft);
        const homes = (ruined) => (lay.cities ? Array.from(g.homes, ([id, d]) => (M.ruins.has(id) === ruined ? d : '')).join('') : '');
        setD('home', homes(false)); setD('homeRuin', homes(true));
        setD('mark', M.painted.G ? Gr.markPath(M.painted.G.marks(M.W), zq, M.names.clear, M.win.box) : '');
        const f = A.peakScale(zq);
        for (const [g1, pk] of M.peakEls) { const q = A.footOf(pk, f); g1.setAttribute('transform', 'translate(' + L.f2(q[0]) + ' ' + L.f2(q[1]) + ') scale(' + f.toFixed(4) + ')'); }
      }
      for (const g of [el.gGlyph, el.gPeaks]) { shown(g, true); g.style.opacity = L.f2(glyphOp); }
    } else for (const g of [el.gGlyph, el.gPeaks]) shown(g, false);

    // The street maps of the towns in view.
    if (planKey !== M.planKey) {
      M.planKey = planKey;
      // (which part of a street map goes in each layer; of a ruined town, only the outlines of what stood there)
      const all = (part) => plans.map(([, P]) => P[part]).join(''), stands = (part) => plans.map(([tw, P]) => (M.ruins.has(tw.id) ? '' : P[part])).join('');
      for (const [part, ...keys] of [['wallD', 'wall', 'wallIn'], ['fenceD', 'fence'], ['towerD', 'tower'], ['laneD', 'lane', 'laneIn'], ['ustreetD', 'ust', 'ustIn'], ['canalD', 'canal'], ['canalInD', 'canalIn'], ['groundsD', 'grounds'], ['plazaD', 'plaza', 'plazaLine'], ['gardenD', 'garden'], ['groveD', 'grove'], ['groveShadeD', 'groveShade'], ['bridgeD', 'bridge', 'bridgeIn'], ['trackD', 'track'], ['districtD', 'ward']]) for (const key of keys) setD(key, all(part));
      for (const [part, ...keys] of [['houseD', 'house'], ['roofD', 'roof'], ['shadeD', 'houseShade'], ['greatD', 'great', 'greatEdge'], ['greatInkD', 'greatInk'], ['greatShadeD', 'greatShade']]) for (const key of keys) setD(key, stands(part));
      const hurt = plans.filter(([tw]) => modsOf(tw).length && !M.ruins.has(tw.id)).map(([tw]) => A.scars(tw, M.W, M.plans, modsOf(tw)));
      for (const k of A.SCARS.LOW.concat(A.SCARS.TOP)) setD('scar-' + k, hurt.map((x) => x[k]).join(''));
      setD('ruin', plans.map(([tw, P]) => (M.ruins.has(tw.id) ? P.houseD + P.greatD : '')).join(''));
    }
    for (const g of [el.gPlan1, el.gPlanIn, el.gPlan2, el.gScarTop]) {
      shown(g, plans.length > 0);
      g.style.opacity = L.f2(t);
    }
    drawUnder(plans, k, t);
    // (right up close, what's drawn as wide as it is on the ground keeps the edge it has from further off)
    for (const g of [el.gScarLow, el.gScarTop]) g.style.setProperty('--hold', Math.min(1, 37 / k).toFixed(3));
    el.gScarTop.style.setProperty('--near', (1 - L.smooth(95, 160, k)).toFixed(2)); // (flags, lamps and banners, which stand for more than they are, give way to the rooms)
    const hold = Math.min(1, 37 / k), wide = (key, w) => { el[key].style.strokeWidth = hold < 1 ? w.toFixed(4) : ''; };
    for (const [key, w] of EDGED) wide(key, w * hold);
    for (const [key, all, inner] of WAYS) wide(key, all - (all - inner) * hold);
    // Close in, the houses show their roofs.
    const roofs = L.smooth(26, 52, z);
    shown(el.roof, roofs > 0.01);
    el.roof.style.opacity = L.f2(roofs);

    drawNames(pct);
    drawNotes(pct, inView, L.f1(24 * nameScale(z)));
    drawPins(pct, inView, out.pins, L.f1(16 * nameScale(z)));
    drawTowns(pct, inView, t);
    drawMarks(pct, inView);
    drawCrowd(pct, inView, out.crowd, k);
    drawPanels();

    // The scale bar: leagues on the world map, paces on a street map.
    const leagues = t < 0.5, unitPx = (leagues ? 2.4 * k : k / 42) / (M.paper ? M.paper.big : 1);
    const nice = leagues ? [5, 10, 25, 50, 100, 200] : [5, 10, 25, 50, 100, 200, 500, 1000, 2000];
    let sv = nice[0];
    for (const n of nice) if (n * unitPx <= 150) sv = n;
    const sw = Math.max(20, sv * unitPx);
    el.scale.textContent = sv.toLocaleString() + (leagues ? ' leagues' : ' paces');
    el.scaleBar.setAttribute('width', Math.ceil(sw) + 2);
    el.scalePath.setAttribute('d', 'M1 6H' + L.f1(sw + 1) + 'M1 0v12M' + L.f1(sw / 2 + 1) + ' 2v8M' + L.f1(sw + 1) + ' 0v12');

    // Where you are: the whole map, or a town's street map.
    M.here = t > 0.5 ? A.townOn(W, [M.cam.x, M.cam.y]) : null;
    const lb = el.card.querySelector('[data-look-in]');
    if (lb) lb.textContent = M.inNow.here && M.inNow.here.key === lb.dataset.lookIn ? 'Back to the street map' : 'Look inside';
    const zb = el.card.querySelector('[data-zoom-town]');
    if (zb) { const label = zoomLabel(zb.dataset.zoomTown); if (zb.textContent !== label) zb.textContent = label; }
  }

  // What's happened to a town by the year you're looking at.
  const modsOf = (tw) => window.Folk.modsIn(tw.sh, M.year);
  // The street maps of the towns in view: [[town, its street map]].
  const plansIn = (v, t) => (t > 0.01 && M.layers.cities ? M.W.towns.filter((tw) => {
    const R = tw.ring ? 14 : tw.r * 1.2;
    return !(tw.bb[2] + R < v.vx || tw.bb[0] - R > v.vx + v.vw || tw.bb[3] + R < v.vy || tw.bb[1] - R > v.vy + v.vh);
  }).map((tw) => [tw, A.plan(tw, M.W, M.plans)]) : []);

  // Where you are, at the top of the map: the world, its map (named by its largest land) and
  // the town whose street map is in view; out in space, the world; under the sky, the sky.
  function drawCrumbs() {
    const el = M.el, wn = worldName(M.worlds.get(M.world)), sep = () => h('span', { 'aria-hidden': 'true', class: 'sep' }, '/');
    // Zoom 1 shows all of a flat map, but only the middle of a globe's (the whole world unrolled).
    const home = isGlobe(M.world) ? 'Back to the middle of the map' : 'Show the whole map';
    let key, parts;
    if (M.mode === 'sky') {
      key = 'sky|' + wn;
      parts = () => [h('button', { type: 'button', title: 'Back to the map', onclick: closeSky }, wn), sep(), h('span', { class: 'here', 'aria-current': 'location' }, 'The night sky')];
    } else if (M.mode === 'space') {
      key = 'space|' + wn;
      parts = () => [h('button', { type: 'button', title: 'Out among all the worlds', onclick: () => flyTo({ x: M.cam.x, y: M.cam.y, z: zMinNow() }) }, 'Space'), sep(),
        h('button', { type: 'button', title: 'Down to the map of ' + wn, onclick: () => flyTo(A.HOME), 'aria-current': 'location' }, wn)];
    } else {
      const here = M.here, top = M.mapLand ? M.mapLand.name : 'The whole map', room = here && M.inNow.here, called = room && buildingName(room);
      key = 'map|' + wn + '|' + top + '|' + home + '|' + (here ? here.id + ':' + here.sh.name : '') + (room ? '|' + room.key + called : '');
      parts = () => [h('button', { type: 'button', title: 'Out to space, to see ' + wn + ' whole', onclick: toSpace }, wn), sep(),
        h('button', { type: 'button', title: home, onclick: () => flyTo(A.HOME), 'aria-current': here ? null : 'location' }, top),
        !here ? null : room ? [sep(), h('button', { type: 'button', title: 'Back out to its street map', onclick: () => flyTown(here.id) }, here.sh.name), sep(), h('span', { class: 'here', 'aria-current': 'location' }, called)]
          : [sep(), h('span', { class: 'here', 'aria-current': 'location' }, here.sh.name + ', street map')]];
    }
    if (el.homeBtn.title !== home) { el.homeBtn.title = home; el.homeBtn.setAttribute('aria-label', home); }
    if (el.crumbs.dataset.key !== key) {
      el.crumbs.dataset.key = key;
      fill(el.crumbs, parts());
    }
  }

  const cursorNow = () => {
    const dragging = !!(M.ptr && M.ptr.moved);
    if (M.mode === 'sky') return M.sky.tool === 'draw' ? 'crosshair' : M.sky.tool === 'erase' ? 'pointer' : dragging ? 'grabbing' : 'grab';
    if (M.mode === 'space') return dragging ? 'grabbing' : M.hoverWorld ? 'pointer' : 'grab';
    return dragging && M.tool === 'move' ? 'grabbing' : M.tool === 'move' ? (M.overName ? 'pointer' : 'grab') : M.tool === 'erase' ? 'pointer' : 'crosshair';
  };

  // Out to space or up to the sky, or back to the map: the tools and the panel beside the map
  // change with it.
  function modeChanged() {
    const box = M.el.box, mode = M.mode;
    box.classList.toggle('is-space', mode === 'space');
    box.classList.toggle('is-sky', mode === 'sky');
    if (M.panel && ((mode === 'sky') !== (M.panel.type === 'stars') || (mode !== 'map' && /^(canon|picture)$/.test(M.panel.type)))) closePanel();
    M.hoverWorld = null;
    M.el.svg.setAttribute('aria-label', mode === 'sky' ? 'The night sky. Arrow keys look around, plus and minus zoom, Escape goes back to the map.'
      : mode === 'space' ? 'Space. Arrow keys turn the world in front of you, plus and minus zoom.' : MAP_LABEL);
    if (mode === 'map' && M.fixAfter) { const m = M, id = M.fixAfter; M.fixAfter = null; setTimeout(() => { if (M === m && shapeById(id)) startFix(shapeById(id)); }, 0); }
    redraw('side');
  }

  /* ---------- The names on the map ---------- */

  // Names grow a little as you zoom in, but far less than the map.
  const nameScale = (z) => Math.pow(z, 0.12);
  // How a name is lettered: in the map's old book face, slanted or upright. size is in pixels,
  // and gap the space between its letters (in ems). lettered does it for a shape: canon in
  // ink (or a colour of its own), and a draft paler, in pencil.
  const inkName = (size, gap, color, upright) => ({ face: upright ? 'serif' : 'italic', size, gap, color: color || 'var(--map-label)' });
  const lettered = (canon, size, gap, color, upright) => inkName(size, gap, canon ? color : 'var(--map-name)', upright);
  const FACES = { hand: ['500', '--hand'], serif: ['400', '--serif'], italic: ['italic 400', '--serif'] }; // (your notes on the map are in your hand)

  // (a canvas can't read custom properties, so a hidden probe on the map resolves the fonts)
  const familyOf = (name) => { const { probe } = M.el; probe.style.fontFamily = 'var(' + name + ')'; return getComputedStyle(probe).fontFamily; };

  // A name's forms, in one line and in two (names.js), with their widths in ems.
  function formsOf(text, st) {
    const key = st.face + '|' + st.gap + '|' + text;
    let fs = M.forms.get(key);
    if (!fs) {
      if (!M.faces) M.faces = { '--hand': familyOf('--hand'), '--serif': familyOf('--serif') };
      const [weight, family] = FACES[st.face];
      M.ruler.font = weight + ' 100px ' + M.faces[family];
      fs = N.forms(text, (line) => M.ruler.measureText(line).width / 100 + st.gap * line.length);
      M.forms.set(key, fs);
    }
    return fs;
  }
  // The map's own fonts have come in: names are another width in them.
  function onFonts() {
    if (!M) return;
    M.forms.clear();
    M.names = null;
    redraw();
  }

  // Everything on the map with a name, at this zoom: [{ id, of, rank, spots (as names.js has
  // them; one that's turned with its line has a rot, in degrees), st (how it's lettered), forms,
  // rot (set for a name that's turned), pin (whether it's a pin's), pick (what a click on it
  // picks, as { list, id }), sizes (how big it can be, of what it would be: [1] when not given) }].
  // The names are the world map's until the street maps have come in half way, and then the street
  // maps' own.
  function namesNow(z, k, city, plans, { pins, crowd }) {
    const W = M.W, out = [], ws = nameScale(z);
    // (on a sheet of paper, a name goes only where some of what it names is on the sheet too)
    const sheet = view(), inside = ([x, y]) => x > sheet.vx && x < sheet.vx + sheet.vw && y > sheet.vy && y < sheet.vy + sheet.vh, onSheet = (q) => !M.paper || M.paper.of === 'view' || inside(q);
    const add = (id, text, st, rank, spots, more) => {
      const fs = more && more.rot != null ? formsOf(text, st).slice(0, 1) : formsOf(text, st), sizes = more && more.sizes || [1];
      out.push(Object.assign({
        id, st, rank, forms: fs, pick: { list: 'shapes', id },
        spots: sizes.flatMap((u) => fs.flatMap((f, i) => spots(f.w * st.size * u, f.lines * st.size * u).map((sp) => Object.assign(sp, { form: i, line: st.size * u, key: sp.key + (i ? '/2' : '') + (u < 1 ? '*' + u : ''), cost: sp.cost + i * 1.2 + (1 - u) * 14 })))).filter((sp) => onSheet(sp.at))
      }, more));
    };
    const span = (g) => { let sp = M.spans.get(g.poly); if (!sp) { sp = N.stretches(g); M.spans.set(g.poly, sp); } return sp; };
    const nameMarks = () => {
      for (const g of marksNow()) if (hasOwnName(g.sh)) add(g.id, g.sh.name, landmarkName(g, ws), 46 + (g.sh.canon ? 5 : 0) + g.size, (w, ht) => N.beside(g.c, w, ht, markPx(g) / 2 - 1));
    };
    // (on paper there's no pointing at a face to see whose it is, so each has its name beside it)
    if (M.paper) for (const c of crowd) for (const f of c.faces) add('pin:' + f.id, f.x.page.title, personName(z), Infinity, (w, ht) => (ht > personName(z).size + 0.01 ? [] : [{ key: 'f', at: c.at, dx: f.dx + f.side * (c.size / 2 + Crowds.BESIDE + w / 2), dy: f.dy, w, h: ht, cost: 0 }]), { pin: true, pick: null });
    for (const x of pins) {
      add('pin:' + x.pin.id, x.page.title, inkName(16 * ws, 0, x.now ? 'var(--red)' : 'var(--map-ink)'), 40 + (x.now ? 5 : 0), (w, ht) => N.beside(x.at, w, ht, 8), { pin: true, pick: { list: 'pins', id: x.pin.id } });
    }
    if (city) {
      const fz = L.clamp(Math.pow(z / 21.7, 0.7), 0.62, 1.3), close = z > 9.5, small = (size) => Math.max(11.5, size * fz); // (never too small to read)
      // (and in a building, what each room is, where there's room to say so)
      for (const { b, I } of M.inNow.list) if (I) for (const r of I.rooms) {
        const st = inkName(L.clamp(Math.min(r.deep, r.wide) * k * 0.12, 12, 19), 0.01, 'var(--map-ink)', true);
        add('room:' + b.key + r.key, roomName(b, r), st, 70, (w, ht) => (w > r.wide * k || ht > r.deep * k * 0.9 ? [] : [{ key: 'c', at: r.at, dx: 0, dy: 0, w, h: ht, cost: 0 }]), { of: b.tw.id, low: true, floor: r.floor, pick: b.sh ? { list: 'shapes', id: b.sh.id } : { list: 'own', id: b.key } });
      }
      // (the town's own buildings: those you've named, and close up, what the great ones are)
      if (close) for (const [tw, P] of plans) {
        const list = buildingsIn(tw, P), spots = ([x0, y0, x1, y1]) => (w, ht) => [
          { key: 'b', at: [(x0 + x1) / 2, y1], dx: 0, dy: ht / 2 + 3, w, h: ht, cost: 0 }, { key: 't', at: [(x0 + x1) / 2, y0], dx: 0, dy: -ht / 2 - 3, w, h: ht, cost: 0.6 },
          { key: 'r', at: [x1, (y0 + y1) / 2], dx: w / 2 + 6, dy: 0, w, h: ht, cost: 1.2 }, { key: 'l', at: [x0, (y0 + y1) / 2], dx: -w / 2 - 6, dy: 0, w, h: ht, cost: 1.6 }];
        for (const b of list) {
          if (b.given ? !isNamed(b.sh) : b.sh || b.type === 'house' || Math.min(b.w, b.d) * k < 44) continue;
          const box = spots(L.bbox(L.rect(b.at, b.w, b.d, b.ang)));
          if (b.given) add(b.sh.id, nameOf(b.sh), lettered(b.sh.canon, Math.max(14, 18 * fz), 0.02, 'var(--map-ink)', true), 58, box, { of: tw.id, pick: { list: 'shapes', id: b.sh.id } });
          else add('own:' + b.key, A.BUILDINGS[b.type].name, inkName(small(14), 0.02, 'var(--map-ink)'), 40, box, { of: tw.id, pick: { list: 'own', id: b.key } });
        }
        for (const sh of list.lost) if (isNamed(sh)) add(sh.id, nameOf(sh), lettered(sh.canon, small(15), 0.02, 'var(--map-ink)', true), 46, spots(L.bbox(sh.pts)), { of: tw.id, pick: { list: 'shapes', id: sh.id } });
      }
      // (underground, the names of what you've drawn there, along it)
      if (M.layers.under) for (const g of W.passages.concat(W.tunnels)) if (hasOwnName(g.sh)) { const st = lettered(g.sh.canon, small(15), 0.06, 'var(--map-ink)', true); add(g.sh.id, g.sh.name, st, 95, (w, ht) => (ht > st.size + 0.01 ? [] : N.along(g.pts, k, w, ht, 5)), { low: true, of: g.sh.town }); }
      for (const [tw, P] of plans) {
        P.labels.forEach((lb, i) => {
          const id = tw.id + ':' + i, at = lb.at, more = { of: tw.id, pick: lb.id ? { list: 'shapes', id: lb.id } : null };
          // (turned with its line, a name fills a wider or a taller box)
          const turned = (p, rot, w, ht) => {
            const a = (rot || 0) * Math.PI / 180, c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
            return { key: '', at: p, dx: 0, dy: 0, w: w * c + ht * sn, h: w * sn + ht * c, cost: 0, rot };
          };
          const still = (w, ht) => [turned(at, lb.rot, w, ht)];
          if (lb.type === 'title') {
            if (titled(lb.text)) return;
            // Above the town, or else below it or to a side, and as big as that has room for.
            const [x0, y0, x1, y1] = lb.box, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, text = lb.text + (M.ruins.has(tw.id) ? ' (ruins)' : ''), st = inkName(1, 0.16, null, true);
            const size = st.size = Math.max(30 * fz, Math.min(60, (x1 - x0) * k * 0.42 / formsOf(text, st)[0].w));
            add(id, text, st, 90 + tw.r / 100, (w, ht) => [
              { key: 't', at: [mx, y0], dx: 0, dy: (size - ht) / 2, w, h: ht, cost: 0 }, { key: 'b', at: [mx, y1], dx: 0, dy: (ht - size) / 2, w, h: ht, cost: 2 },
              { key: 'r', at: [x1, my], dx: w / 2, dy: 0, w, h: ht, cost: 4 }, { key: 'l', at: [x0, my], dx: -w / 2, dy: 0, w, h: ht, cost: 4.5 }], more);
          } else if (lb.type === 'district') {
            const dsh = shapeById(lb.id);
            if (dsh && !hasOwnName(dsh) && !(dsh.page && M.pages.has(dsh.page))) return; // a placeholder name isn't lettered
            // Lettered across it, as big as it has room for; a small one's comes in with the streets.
            const sp = span(lb.area), wide = Math.max(0, ...sp.rows.map((r) => r.x1 - r.x0)) * k, tall = (sp.bb[3] - sp.bb[1]) * k;
            if (!close && wide < 110) return;
            const text = lb.text.toUpperCase(), st = lettered(!lb.draft, 1, 0.14, 'var(--map-ink)', true);
            st.size = L.clamp(Math.max(...formsOf(text, st).map((f) => Math.min(wide * 0.66 / f.w, tall * 0.4 / f.lines))), 18, 31);
            add(id, text, st, 62 + (lb.draft ? 0 : 2) + st.size / 12, (w, ht) => N.inArea(sp, k, w, ht, true), more);
          } else if (!close) {
            // (the other words come in once the streets do)
          } else if (lb.type === 'building') {
            // Under it, or else above it or beside it. One that's only called what it is, is smaller.
            const [x0, y0, x1, y1] = lb.box, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
            add(id, lb.text, !lb.own ? inkName(small(15), 0.02, 'var(--map-ink)') : lettered(!lb.draft, Math.max(14, 18 * fz), 0.02, 'var(--map-ink)', true), lb.own ? 58 : 48, (w, ht) => [
              { key: 'b', at: [mx, y1], dx: 0, dy: ht / 2 + 3, w, h: ht, cost: 0 }, { key: 't', at: [mx, y0], dx: 0, dy: -ht / 2 - 3, w, h: ht, cost: 0.6 },
              { key: 'r', at: [x1, my], dx: w / 2 + 6, dy: 0, w, h: ht, cost: 1.2 }, { key: 'l', at: [x0, my], dx: -w / 2 - 6, dy: 0, w, h: ht, cost: 1.6 }], more);
          } else if (lb.type === 'water') add(id, lb.text, inkName(small(14), 0.1, 'var(--river)'), 20, still, Object.assign(more, { rot: lb.rot }));
          else if (lb.type === 'road') {
            add(id, lb.text, inkName(small(13), 0.04, 'var(--ink-2)'), 25, (w, ht) => lb.spots.map((s, j) => Object.assign(turned(s.at, s.rot, w, ht), { key: 's' + j, cost: s.cost })), Object.assign(more, { rot: lb.rot }));
          }
        });
      }
      nameMarks();
      return out;
    }
    const named = (list, rank, size, gap, spots) => {
      for (const g of list) {
        if (!hasOwnName(g.sh) || titled(g.sh.name)) continue; // a placeholder name isn't lettered
        const big = L.clamp((g.bb[2] - g.bb[0] + g.bb[3] - g.bb[1]) / 120, 0, 9);
        add(g.sh.id, g.sh.name, lettered(g.sh.canon, size * ws, g.side === 'sea' ? gap * 0.67 : gap), rank + big, (w, ht) => spots(g, w, ht));
      }
    };
    const across = (outside) => (g, w, ht) => N.inArea(span(g), k, w, ht, outside && onSheet(g.bb) && onSheet(g.bb.slice(2)));
    named(W.lands.filter((g) => (M.paper && M.paper.of !== 'view') || g.sh !== M.mapLand), 80, 16, 0.12, across(true));
    named(W.regions, 70, 22, 0.3, across(false));
    // (a country's name is in capitals, in its own colour, and bigger the more land it has)
    if (M.layers.countries) for (const g of W.countries) {
      if (!hasOwnName(g.sh)) continue;
      const big = L.clamp(12 + Math.sqrt(Math.abs(L.area(g.poly))) / 12, 16, 32) * ws, st = inkName(big, 0.2, 'color-mix(in srgb,var(--c-' + g.tint + ') 58%,var(--map-' + (g.sh.canon ? 'ink' : 'name') + '))', true);
      add(g.sh.id, g.sh.name.toUpperCase(), st, 74 + L.clamp(big / 6, 0, 5), (w, ht) => across(false)(g, w, ht), { sizes: [1, 0.8, 0.64].filter((u, i) => !i || big * u > 13.5) });
    }
    named(W.mountains, 32, 16, 0.12, (g, w, ht) => N.byRange(g, k, w, ht, g.H * Math.pow(z, -0.45) * k));
    named(W.lakes, 31, 14, 0.08, (g, w, ht) => N.byLake(g, k, w, ht));
    // (a river's name, a waterway's and a shipping lane's run along it, on the longest stretch of it there is)
    const longest = (list) => list.filter((g) => !list.some((o) => o.sh === g.sh && o !== g && (o.long > g.long || (o.long === g.long && o.i < g.i))));
    const waters = longest((M.layers.borders ? W.rivers.concat(W.tunnels) : []).map((g, i) => ({ sh: g.sh, pts: g.pts, long: L.cum(g.pts).pop(), i }))).concat(longest((M.layers.lanes ? W.lanes : []).flatMap((g) => g.parts.map((pts, i) => ({ sh: g.sh, pts, long: L.cum(pts).pop(), i })))));
    for (const g of waters) {
      if (!hasOwnName(g.sh)) continue;
      const sea = g.sh.kind === 'shipping', low = g.sh.kind === 'tunnel';
      add(g.sh.id, g.sh.name, lettered(g.sh.canon, (sea ? 15 : 14) * ws, 0.1, low ? 'var(--map-label)' : 'var(--river)'), (sea ? 36 : low && M.layers.under ? 95 : 29) + Math.min(4, g.long / 100), (w, ht) => (ht > (sea ? 15 : 14) * ws + 0.01 ? [] : N.along(g.pts, k, w, ht, 4)), { low });
    }
    named(W.forests.concat(W.marshes, M.layers.ground ? W.terrains : []), 30, 16, 0.12, across(true));
    if (M.layers.cities) {
      for (const tw of W.towns) {
        add(tw.id, townSaid(tw), townName(tw, ws), 50 + (tw.ring ? 12 : 0) + (tw.sh.canon ? 5 : 0) + Math.min(4, tw.r / 10), (w, ht) => N.beside(tw.c, w, ht, dotOf(tw)));
      }
    }
    nameMarks();
    return out;
  }

  // Inside the frame of the sheet of paper, in pixels on the map: [left, top, right, bottom].
  function sheetEdges(k) {
    const v = view(), IN = 17 * M.paper.big;
    return [v.vx * k + IN, v.vy * k + IN, (v.vx + v.vw) * k - IN, (v.vy + v.vh) * k - IN];
  }

  // How a town's name is lettered, and what it says; a landmark's; and that of someone on the map, on paper.
  function townName(tw, ws) {
    const st = lettered(tw.sh.canon, 19 * ws * (tw.ring ? 1 + Math.min(0.5, tw.r / 60) : 1), 0.01, 'var(--map-ink)', true);
    if (M.ruins.has(tw.id)) st.color = 'var(--red)';
    return st;
  }
  const townSaid = (tw) => tw.sh.name + (M.ruins.has(tw.id) ? ' (ruins)' : '');
  const landmarkName = (g, ws) => lettered(g.sh.canon, 17 * ws, 0.01, 'var(--map-ink)');
  const personName = (z) => inkName(15 * nameScale(z), 0.01, 'var(--map-ink)', true);

  // Whether it's what a sheet of paper is called, at the top of it.
  const titled = (name) => !!M.paper && M.paper.title.toLowerCase() === String(name).trim().toLowerCase();

  // How big a town's dot is, from its middle to its edge.
  const dotOf = (tw) => (tw.ring ? 10 : 8);
  // What's marked under a town's dot of what's happened to it by the year you're looking at (three at most, the worst
  // first), and the box that fills, in pixels from the dot's middle: under it, or over it where another town's dot is under it.
  const badgeOf = (tw) => (M.ruins.has(tw.id) ? [] : modsOf(tw).slice().sort((a, b) => b.much - a.much).slice(0, 3).map((m) => m.id));
  const badgeBox = (tw) => {
    const n = badgeOf(tw).length, w = n * 7.5 + 2.5, y = dotOf(tw) + 2, k = M.box.w / view().vw;
    if (!n) return null;
    const up = M.W.towns.some((o) => { const x = Math.abs(o.c[0] - tw.c[0]) * k, d = (o.c[1] - tw.c[1]) * k; return o !== tw && x < w + 9 && d > 0 && d < y + 26; });
    return up ? [-w, -y - 18, w, -y] : [-w, y, w, y + 18];
  };
  // How wide a ship on a shipping lane is, in pixels.
  const shipPx = (z) => 23 * nameScale(z);
  // The landmarks to draw. Their pictures stay about the same size on the screen (markPx: how
  // wide, in pixels).
  const marksNow = () => (M.layers.cities ? M.W.landmarks : []);
  const markPx = (g) => 27 * g.size * nameScale(M.cam.z);

  // Finds the names their places again, when the zoom, or what's on the map or picked, has
  // changed. M.names: { items (id to what namesNow gave), at (id to where names.js put it, for
  // those that have room), clear (the boxes they and the landmarks fill, in map units, where no
  // tree is drawn),
  // fresh (the ones that weren't there before) }.
  function layNames(z, k, t, plans, planKey, out) {
    const { pins, crowd } = out;
    const W = M.W, was = M.names, lay = M.layers, city = t >= 0.5;
    const sel = M.sel && (M.sel.list === 'pins' ? 'pin:' : '') + M.sel.id, notes = lay.notes ? M.data.notes.filter(onWorld) : [];
    // (a little zooming moves no names; the map carries them along)
    const key = [Math.round(Math.log2(k) * 24), M.box.w, city && planKey, city && z > 9.5, lay.cities && (city || W.towns.map((tw) => badgeOf(tw).length).join('')), lay.lanes, lay.borders, lay.under, sel, M.inNow.key,
      pins.map((x) => x.pin.id + '@' + x.at + (x.now ? '!' : '')), M.crowd && M.crowd.key, notes.map((n) => n.at + n.text)].join('|');
    if (was && was.W === W && (was.key === key || (M.ptr && M.ptr.drag))) return; // (nor does dragging a pin about)
    const items = namesNow(z, k, city, plans, out), blocks = [], at = (q, x0, y0, x1, y1, of) => blocks.push({ box: [q[0] * k + x0, q[1] * k + y0, q[0] * k + x1, q[1] * k + y1], of });
    // (a town's dot, or on the street maps its houses)
    if (!city && lay.cities) for (const tw of W.towns) { const r = dotOf(tw), b = badgeBox(tw); at(tw.c, -r, -r, r, r, tw.id); if (b) at(tw.c, ...b); }
    const marks = marksNow().map((g) => ({ c: g.c, id: g.id, r: markPx(g) / 2 }));
    for (const { c, id, r } of marks) at(c, -r, -r, r, r, id);
    if (!city && lay.lanes) for (const g of W.lanes) if (g.ship) { const px = shipPx(z); at(g.ship.at, -px * 0.42, -px * 0.75, px * 0.42, px * 0.08); }
    if (city) for (const [{ bb, id }] of plans) { const w = (bb[2] - bb[0]) * 0.4 * k, ht = (bb[3] - bb[1]) * 0.3 * k; at([(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2], -w, -ht, w, ht, id); }
    for (const x of pins) at(x.at, -8, -8, 8, 8, 'pin:' + x.pin.id);
    for (const c of crowd) {
      if (c.going) continue;
      c.boxes.forEach(([x0, y0, x1, y1], i) => at(c.at, x0 - 2, y0 - 2, x1 + 2, y1 + 2, M.paper ? 'pin:' + c.faces[i].id : undefined));
      for (const st of c.stands) { const [x0, y0, x1, y1] = standLine(c, st, k); at(c.at, Math.min(x0, x1) - 2, y1, Math.max(x0, x1) + 2, y0); if (!st.r) at(c.at, x0 - 6, y0 - 3, x0 + 6, y0 + 4); }
    }
    for (const n of notes) {
      const size = 24 * nameScale(z), w = formsOf(n.text, { face: 'hand', gap: 0 })[0].w * size;
      at(n.at, 0, -size * 0.7 - w * 0.07, w, size * 0.3);
    }
    if (M.paper && M.paper.of !== 'view') {
      // (no name's cut off by the edge of the paper)
      const FAR = 1e6, [x0, y0, x1, y1] = sheetEdges(k);
      for (const box of [[-FAR, -FAR, x0, FAR], [x1, -FAR, FAR, FAR], [-FAR, -FAR, FAR, y0], [-FAR, y1, FAR, FAR]]) blocks.push({ box });
    }
    if (!M.ink || M.ink.of !== W) M.ink = { of: W, under: N.inkOf(W) };
    const placed = N.lay(items, {
      k, blocks, must: sel, was: was && was.world === M.world ? was.at : null, stay: M.paper && 100, under: city ? null : M.ink.under,
      peaks: !city && z < 4 ? A.peaks(W, z).map((b) => ({ box: b.map((n) => n * k) })) : [],
      halls: city ? plans.flatMap(([, P]) => P.halls.map((b) => ({ box: b.map((n) => n * k) }))) : []
    });
    // Over water or land: the edge round its letters is the colour of what's under most of it.
    const byId = new Map(items.map((x) => [x.id, x])), G = M.painted && M.painted.G;
    for (const [id, p] of placed) {
      const on = [0.5, 0.3, 0.7, 0.1, 0.9].map((u) => [L.lerp(p.box[0], p.box[2], u) / k, (p.box[1] + p.box[3]) / 2 / k]).filter(W.ctx.onLand), x = byId.get(id);
      x.sea = on.length < 3;
      x.ground = !x.sea && G ? G.at(on[0]) : null;
    }
    M.names = {
      W, key, world: M.world, items: byId, at: placed,
      clear: Array.from(placed.values(), (p) => [(p.box[0] - 3) / k, (p.box[1] - 1) / k, (p.box[2] + 3) / k, (p.box[3] + 1) / k]).concat(marks.map(({ c, r }) => [c[0] - r / k, c[1] - r / k, c[0] + r / k, c[1] + r / k])),
      fresh: new Set(was && was.world === M.world ? Array.from(placed.keys()).filter((id) => !was.at.has(id) || was.at.get(id).spot.key !== placed.get(id).spot.key) : [])
    };
  }

  // Draws the names where they've been put (a pin's is drawn with it). One that comes in, or
  // moves to another place, fades in there.
  const appear = (d) => { if (!reduced.matches) d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' }); };
  function drawNames(pct) {
    const { items, at, fresh } = M.names;
    for (const [id, d] of M.nameEls) if (!at.has(id)) { d.remove(); M.nameEls.delete(id); }
    for (const [id, { spot }] of at) {
      const x = items.get(id);
      if (x.pin) continue;
      const q = pct(spot.at), px = q[0] / 100 * M.box.w + spot.dx, py = q[1] / 100 * M.box.h + spot.dy;
      let d = M.nameEls.get(id);
      if (Math.abs(px - M.box.w / 2) > (M.box.w + spot.w) / 2 + 10 || Math.abs(py - M.box.h / 2) > (M.box.h + spot.h) / 2 + 10) { if (d) d.hidden = true; continue; }
      if (!d) { d = document.createElement('div'); M.el.names.append(d); M.nameEls.set(id, d); }
      d.hidden = false;
      letter(d, x, spot, 'lb nm');
      d.style.left = L.f2(q[0]) + '%';
      d.style.top = L.f2(q[1]) + '%';
      if (fresh.has(id)) appear(d);
    }
    fresh.clear();
  }
  // Letters a name in an element, set about the point it's placed from.
  function letter(d, x, spot, cls) {
    const { st } = x, [weight, family] = FACES[st.face], text = x.forms[spot.form].text;
    if (d.textContent !== text) d.textContent = text;
    d.className = cls + (x.sea ? ' lb-sea' : '') + (x.low ? ' is-low' : '');
    d.style.cssText = (x.floor ? '--edge:var(--in-' + x.floor + ');' : x.ground ? '--edge:color-mix(in srgb,var(--g-' + x.ground + ') 50%,var(--land));' : '') + 'font:' + weight + ' ' + L.f1(spot.line) + 'px/1 var(' + family + ');letter-spacing:' + st.gap + 'em;color:' + st.color + ';text-align:' + (Math.abs(spot.dx) < spot.w / 4 ? 'center' : spot.dx > 0 ? 'left' : 'right') +
      ';transform:translate(calc(-50% + ' + L.f1(spot.dx) + 'px),calc(-50% + ' + L.f1(spot.dy) + 'px))' + (spot.rot ? ' rotate(' + L.f1(spot.rot) + 'deg)' : '');
  }

  function drawNotes(pct, inView, size) {
    const box = M.el.words;
    for (const n of M.data.notes) {
      const q = pct(n.at);
      let d = M.noteEls.get(n.id);
      if (!M.layers.notes || !onWorld(n) || !inView(q, 30)) { if (d) d.hidden = true; continue; }
      if (!d) { d = Object.assign(document.createElement('div'), { className: 'lb lb-note' }); box.append(d); M.noteEls.set(n.id, d); }
      d.hidden = false;
      if (d.textContent !== n.text) d.textContent = n.text;
      d.classList.toggle('is-picked', !!(M.sel && M.sel.list === 'notes' && M.sel.id === n.id));
      d.style.cssText = 'left:' + L.f2(q[0]) + '%;top:' + L.f2(q[1]) + '%;font-size:' + size + 'px';
    }
    for (const [id, d] of M.noteEls) if (!noteById(id)) { d.remove(); M.noteEls.delete(id); }
  }

  /* ---------- Pins ---------- */

  // Each person's pins in year order (a pin with no year comes first: it's where they start).
  function personStops() {
    const by = new Map();
    for (const q of M.data.pins) {
      if (!isPerson(M.pages.get(q.page))) continue;
      if (!by.has(q.page)) by.set(q.page, []);
      by.get(q.page).push(q);
    }
    for (const list of by.values()) list.sort((a, b) => (a.year != null) - (b.year != null) || (a.year || 0) - (b.year || 0));
    return by;
  }
  // Where a person is in the map's year: their last pin from that year or before.
  function whereIn(stops) {
    if (M.year == null) return stops[stops.length - 1] || null;
    let here = null;
    for (const q of stops) if (q.year == null || q.year <= M.year) here = q;
    return here;
  }
  // The year a pin (other than a person's) shows from: its own, or its page's first year.
  const pinYear = (q) => (q.year != null ? q.year : (M.pages.get(q.page) || {}).year);

  // Moves the year to one where a pin shows: a person's pin until their next one, any other
  // from its year on.
  function yearForPin(q) {
    if (M.year == null || !M.span) return;
    if (isPerson(M.pages.get(q.page))) {
      if (whereIn(personStops().get(q.page) || []) !== q) setYear(q.year != null ? q.year : M.span[0]);
    } else {
      const y = pinYear(q);
      if (y != null && y > M.year) setYear(y);
    }
  }

  // What's pinned on this world this year: people where they are (or on their way to their
  // next place, to, while the years play), everything else from its year on.
  function pinsNow() {
    const out = [];
    for (const [pageId, stops] of personStops()) {
      const here = whereIn(stops);
      if (!here || !onWorld(here)) continue;
      const at = travelAt(stops, here);
      out.push({ pin: here, page: M.pages.get(pageId), type: 'person', at, to: at === here.at ? null : stops[stops.indexOf(here) + 1].at });
    }
    for (const q of M.data.pins) {
      const page = M.pages.get(q.page);
      if (!page || isPerson(page) || !onWorld(q)) continue;
      const y = pinYear(q);
      if (M.year != null && y != null && y > M.year) continue;
      out.push({ pin: q, page, type: page.category === 'events' ? 'event' : 'other', at: q.at });
    }
    return out;
  }

  // Where someone is while the years play: on the way to their next place during the year
  // before they get there.
  function travelAt(stops, here) {
    if (!M.playing || M.year == null) return here.at;
    const next = stops[stops.indexOf(here) + 1];
    if (!next || next.year == null || next.year - 1 !== M.year || !onWorld(next)) return here.at;
    const u = L.clamp(M.yearF - M.year, 0, 1);
    return u > 0 ? L.along(legPath(here, next), ease(u)) : here.at;
  }

  // The pins that show, of the layers that are on: { pins (everything's but people's, with whether
  // an event is this year's: now), crowd (the people, in the companies crowds.js puts them in:
  // everyone at about the same place together) }. A company is as Crowds.lay() has it, but that its
  // faces are [{ id, x (of pinsNow()), dx, dy, side }]. Those on the road (going) are with whoever set
  // out with them for the same place, and somebody being dragged about is alone.
  function pinsOut(k) {
    const v = view(), onSheet = ({ at: [x, y] }) => !M.paper || M.paper.of === 'view' || (x > v.vx && x < v.vx + v.vw && y > v.vy && y < v.vy + v.vh);
    const all = pinsNow(), pins = M.layers.events ? all.filter((x) => x.type !== 'person') : [], people = M.layers.people ? all.filter((x) => x.type === 'person' && onSheet(x)) : [];
    for (const x of pins) x.now = x.type === 'event' && pinYear(x.pin) === M.year;
    const held = M.ptr && M.ptr.moved && M.ptr.drag ? M.ptr.drag.id : null, goes = (x) => !!x.to || x.pin.id === held, by = new Map(people.map((x) => [x.pin.id, x]));
    const still = people.filter((x) => !goes(x)), city = planT(M.cam.z) >= 0.5, key = [Math.round(Math.log2(k) * 24), city, M.layers.cities, still.map((x) => x.pin.id + '@' + x.at), pins.map((x) => x.at)].join('|');
    if (!M.crowd || M.crowd.W !== M.W || M.crowd.key !== key) {
      // (what's best left in sight: the towns' dots, the landmarks and the other pins)
      const ws = nameScale(M.cam.z), roomFor = (text, st, r) => () => formsOf(text, st).flatMap((f, i) => N.beside([0, 0], f.w * st.size, f.lines * st.size, r).map((sp) => ({ box: [sp.dx - sp.w / 2, sp.dy - sp.h / 2, sp.dx + sp.w / 2, sp.dy + sp.h / 2], cost: sp.cost + i * 1.2 })));
      const marks = (city || !M.layers.cities ? [] : M.W.towns.map((tw) => ({ id: tw.id, at: tw.c, r: dotOf(tw), names: roomFor(townSaid(tw), townName(tw, ws), dotOf(tw)) })))
        .concat(marksNow().map((g) => ({ id: g.id, at: g.c, r: markPx(g) / 2, names: hasOwnName(g.sh) ? roomFor(g.sh.name, landmarkName(g, ws), markPx(g) / 2 - 1) : null })), pins.map((x) => ({ id: x.pin.id, at: x.at, r: 8 })));
      const st = personName(M.cam.z), was = M.crowd && M.crowd.world === M.world ? M.crowd.was : null;
      M.crowd = Object.assign({ W: M.W, key, world: M.world }, Crowds.lay(still.map((x) => ({ id: x.pin.id, at: x.at, w: M.paper ? formsOf(x.page.title, st)[0].w * st.size : 0 })), { k, marks, was, list: !!M.paper, sheet: M.paper ? sheetEdges(k) : null }));
    }
    const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * k < 24, parties = [];
    for (const x of people.filter(goes)) {
      const party = x.to && parties.find(([o]) => o.to && near(o.pin.at, x.pin.at) && near(o.to, x.to));
      if (party) party.push(x);
      else parties.push([x]);
    }
    const going = parties.flatMap((party) => Crowds.lay(party.map((x) => ({ id: x.pin.id, at: x.at })), { k }).list.map((c) => Object.assign(c, { going: true })));
    return { pins, crowd: M.crowd.list.concat(going).map((c) => Object.assign({}, c, { faces: c.faces.map((f) => ({ id: f.id, x: by.get(f.id), dx: f.x, dy: f.y, side: f.side })) })) };
  }

  // One of a company's stands, from its place up to the faces: [x0, y0, x1, y1], in pixels from the
  // point the company's placed from.
  function standLine(c, st, k) {
    const x = (st.at[0] - c.at[0]) * k;
    return [x, (st.at[1] - c.at[1]) * k - st.r, L.clamp(x, c.dx - c.foot, c.dx + c.foot), c.dy];
  }

  function drawPins(pct, inView, shown, size) {
    const box = M.el.words, spots = [];
    let pool = box.querySelectorAll(':scope > .mpin');
    for (let i = pool.length; i < shown.length; i++) box.append(Object.assign(document.createElement('div'), { className: 'mpin' }));
    pool = box.querySelectorAll(':scope > .mpin');
    pool.forEach((d, i) => {
      const x = shown[i], q = x ? pct(x.at) : null;
      if (!x || !inView(q, 5)) { d.hidden = true; return; }
      d.hidden = false;
      const picked = !!(M.sel && M.sel.list === 'pins' && M.sel.id === x.pin.id), now = x.now;
      const key = [x.pin.id, x.type, x.page.title, picked, now].join('|');
      if (d.dataset.key !== key) {
        d.dataset.key = key;
        d.replaceChildren(s('svg', { width: 16, height: 16, viewBox: '0 0 16 16', class: 'mpin-icon' + (now ? ' is-now' : '') + (picked ? ' is-picked' : '') },
          s('path', { d: x.type === 'event' ? EVENT_ICON : OTHER_ICON })),
        h('span', null, x.page.title));
      }
      d.style.cssText = 'left:' + L.f2(q[0]) + '%;top:' + L.f2(q[1]) + '%;font-size:' + size + 'px';
      // Its name, beside it where there's room (names.js).
      const id = 'pin:' + x.pin.id, nm = M.names.at.get(id), label = d.lastChild;
      label.hidden = !nm;
      if (nm) letter(label, M.names.items.get(id), nm.spot, 'lb nm mpin-label');
      spots.push({ id: x.pin.id, x: q[0] / 100 * M.box.w, y: q[1] / 100 * M.box.h, r: 11 });
    });
    M.pinSpots = spots;
  }

  // Draws everyone on the map as pawns: each company's stands, and over them their faces (the
  // person's portrait from the wiki, or their initial), ringed in their colours. Clicking a face
  // opens their page; dragging it moves the pin. As people gather and part, faces glide to their new
  // spots.
  function drawCrowd(pct, inView, crowd, k) {
    const { stands, faces } = M.el, seen = new Set(), px = (at) => { const q = pct(at); return [q[0] / 100 * M.box.w, q[1] / 100 * M.box.h]; };
    crowd.forEach((c, i) => {
      const q = pct(c.at), shown = inView(q, 16);
      let d = stands.children[i];
      if (!d) stands.append(d = h('div', { class: 'mpin' }, s('svg', { width: 2, height: 2, class: 'stand' }, s('path', { class: 'edge' }), s('path'), s('path', { class: 'feet' }))));
      d.hidden = !shown;
      if (shown) {
        const lines = c.stands.map((st) => standLine(c, st, k)), key = c.faces.map((f) => f.id).join(' ') + c.dx + ' ' + c.dy, [edge, line, feet] = d.firstChild.children;
        const up = lines.map(([x0, y0, x1, y1]) => 'M' + L.f1(x0) + ' ' + L.f1(y0) + 'L' + L.f1(x1) + ' ' + L.f1(y1 - c.size / 2)).join('');
        if (line.getAttribute('d') !== up) for (const e of [edge, line]) e.setAttribute('d', up);
        // (a stand on a town's dot, or a landmark, needs no foot)
        feet.setAttribute('d', lines.map(([x0, y0], j) => (c.stands[j].r ? '' : 'M' + L.f1(x0 - 5.5) + ' ' + L.f1(y0) + 'a5.5 2.4 0 1 0 11 0a5.5 2.4 0 1 0 -11 0z')).join(''));
        d.style.cssText = 'left:' + L.f2(q[0]) + '%;top:' + L.f2(q[1]) + '%' + (c.faces.length === 1 ? ';--pawn:' + inkOf(c.faces[0].x.page.id) : '');
        if (d.dataset.key !== key) { if (d.dataset.key && !c.going && !M.paper) appear(d); d.dataset.key = key; }
      }
      for (const { id, x, dx, dy } of c.faces) {
        let el = M.faceEls.get(id);
        if (!shown) { if (el) { el.d.hidden = true; el.was = null; } seen.add(id); continue; }
        seen.add(id);
        const picked = !!(M.sel && M.sel.list === 'pins' && M.sel.id === id), face = portraitOf(x.page), key = [x.page.id, x.page.title, face].join('|');
        if (!el || el.key !== key) {
          if (el) el.d.remove();
          const head = h('a', { class: 'pawn' + (face ? '' : ' no-face'), href: '#/wiki/page/' + x.page.id, tabindex: '-1', draggable: 'false', title: x.page.title + ': open the wiki page' },
            face ? h('img', { src: face, alt: '', draggable: 'false' }) : h('span', null, initialOf(x.page.title)));
          head.addEventListener('pointerdown', (e) => faceDown(e, id));
          head.addEventListener('click', (e) => { if (e.detail) e.preventDefault(); }); // a click is handled by the map, a drag mustn't follow the link
          M.faceEls.set(id, el = { key, was: null, d: h('div', { class: 'face' }, head, h('span', { class: 'pawn-name' }, x.page.title)) });
          faces.append(el.d);
        }
        el.d.hidden = false;
        el.d.classList.toggle('is-picked', picked);
        el.d.classList.toggle('is-going', !!c.going);
        el.d.style.cssText = 'left:calc(' + L.f2(q[0]) + '% + ' + L.f1(dx) + 'px);top:calc(' + L.f2(q[1]) + '% + ' + L.f1(dy) + 'px);--s:' + c.size + 'px;--up:' + L.f2(38 / c.size) + ';--pawn:' + inkOf(x.page.id);
        const was = el.was;
        el.was = { at: c.at, dx, dy };
        // (someone on their way glides only when they set out or arrive: the way itself is drawn step by step)
        if (was && !M.paper && !reduced.matches && (was.dx !== dx || was.dy !== dy || !c.going && (was.at[0] !== c.at[0] || was.at[1] !== c.at[1]))) {
          const a = px(was.at), b = px(c.at), mx = a[0] + was.dx - b[0] - dx, my = a[1] + was.dy - b[1] - dy;
          if (Math.hypot(mx, my) > 1) el.d.animate([{ transform: 'translate(' + L.f1(mx) + 'px,' + L.f1(my) + 'px)' }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
        }
      }
      // The foot of a stand picks the pin it's of, as a face does (one on a town's dot has none).
      if (shown) for (const st of c.stands) if (!st.r) for (const f of c.faces) if (st.ids.includes(f.id)) { const p = px(f.x.at); M.pinSpots.push({ id: f.id, x: p[0], y: p[1] - 1, r: 9 }); }
    });
    for (let i = crowd.length; i < stands.children.length; i++) stands.children[i].hidden = true;
    for (const [id, el] of M.faceEls) if (!seen.has(id)) { el.d.remove(); M.faceEls.delete(id); }
  }

  /* ---------- Towns ---------- */

  // The towns' dots. They're buttons for the keyboard; the mouse reaches them through the map
  // underneath (so a drag can start on a town).
  function drawTowns(pct, inView, t) {
    const op = 1 - t, seen = new Set();
    if (M.layers.cities && op > 0.02) {
      for (const tw of M.W.towns) {
        const q = pct(tw.c);
        if (!inView(q, 10)) continue;
        seen.add(tw.id);
        let btn = M.townEls.get(tw.id);
        if (!btn) {
          const id = tw.id;
          btn = h('button', { type: 'button', class: 'town', onclick: () => townKey(id) }, h('span', { class: 'tdot' }));
          M.el.townLayer.append(btn);
          M.townEls.set(tw.id, btn);
        }
        const ruined = M.ruins.has(tw.id), picked = !!(M.sel && M.sel.list === 'shapes' && M.sel.id === tw.id);
        const name = tw.sh.name + (ruined ? ' (ruins)' : '');
        const mods = badgeOf(tw), was = btn.children[1], said = name + (tw.ring ? ', city' : ', town') + mods.map((id) => ', ' + window.Folk.MODS[id].name.toLowerCase()).join('');
        if ((btn.dataset.mods || '') !== mods.join()) { if (was) was.remove(); if (mods.length) btn.append(modsBadge(mods)); btn.dataset.mods = mods.join(); }
        if (mods.length) btn.children[1].style.top = 'calc(50% + ' + badgeBox(tw)[1] + 'px)';
        if (btn.getAttribute('aria-label') !== said) btn.setAttribute('aria-label', said);
        btn.setAttribute('aria-pressed', picked ? 'true' : 'false');
        btn.style.cssText = 'left:' + L.f2(q[0]) + '%;top:' + L.f2(q[1]) + '%;opacity:' + L.f2(op);
        btn.tabIndex = op > 0.35 ? 0 : -1;
        btn.firstChild.className = 'tdot' + (tw.ring ? ' is-city' : '') + (ruined ? ' is-ruin' : '') + (picked ? ' is-picked' : '');
      }
    }
    for (const [id, btn] of M.townEls) {
      if (seen.has(id)) continue;
      if (btn.contains(document.activeElement)) { btn.style.opacity = '0'; continue; } // keep the focus where it is
      btn.remove();
      M.townEls.delete(id);
    }
  }

  // The landmarks, each a picture of what it is: buttons, like the towns' dots.
  function drawMarks(pct, inView) {
    const seen = new Set();
    for (const g of marksNow()) {
      const q = pct(g.c), id = g.id;
      if (!inView(q, 5)) continue;
      seen.add(id);
      let btn = M.markEls.get(id);
      if (!btn) {
        btn = h('button', { type: 'button', class: 'town', onclick: () => markKey(id) });
        M.el.townLayer.append(btn);
        M.markEls.set(id, btn);
      }
      if (btn.dataset.mark !== g.mark) { btn.dataset.mark = g.mark; btn.replaceChildren(markIcon(g.mark)); }
      const picked = !!(M.sel && M.sel.list === 'shapes' && M.sel.id === id), said = nameOf(g.sh) + ', ' + markName(g.mark);
      if (btn.getAttribute('aria-label') !== said) btn.setAttribute('aria-label', said);
      btn.setAttribute('aria-pressed', picked ? 'true' : 'false');
      btn.classList.toggle('is-picked', picked);
      btn.style.cssText = 'left:' + L.f2(q[0]) + '%;top:' + L.f2(q[1]) + '%;--mark:' + L.f1(markPx(g)) + 'px';
    }
    for (const [id, btn] of M.markEls) if (!seen.has(id)) { btn.remove(); M.markEls.delete(id); }
  }
  // What a kind of landmark is called, in a sentence.
  const markName = (mark) => (mark === 'other' ? 'landmark' : A.MARKS[mark].name.toLowerCase());

  // Enter on a landmark's picture or a town's dot does what a click on it would with the tool in
  // hand.
  function markKey(id) {
    const g = marksNow().find((x) => x.id === id);
    if (!g) return;
    if (M.tool === 'erase') eraseItem('shapes', id);
    else if (M.tool === 'pin') openPin(g.c);
    else if (M.tool === 'note') openNote([g.c[0] + 20 / M.cam.z, g.c[1]]);
    else select('shapes', id);
  }
  function townKey(id) {
    const tw = M.W.towns.find((x) => x.id === id);
    if (!tw) return;
    if (M.tool === 'erase') eraseItem('shapes', id);
    else if (M.tool === 'pin') openPin([tw.c[0], tw.c[1] + Math.min(tw.r * 0.3, 4)]);
    else if (M.tool === 'note') openNote([tw.bb[2] + 4, tw.c[1]]);
    else select('shapes', id);
  }

  function flyTown(id) {
    const tw = M.W && M.W.towns.find((x) => x.id === id);
    if (!tw) return;
    const [x0, y0, x1, y1] = tw.bb, z = Math.min(1000 / ((x1 - x0) * 1.8), 1000 * M.box.h / M.box.w / ((y1 - y0) * 1.4));
    // (a city too big to be all in view close up is seen from its middle)
    flyTo({ x: z < 9 ? tw.c[0] : (x0 + x1) / 2, y: z < 9 ? tw.c[1] : (y0 + y1) / 2, z: L.clamp(z, 9, A.MAX_ZOOM) });
  }
  const zoomedInto = (id) => !!(M.here && M.here.id === id);
  const zoomLabel = (id) => (zoomedInto(id) ? 'Back to the whole map' : 'Zoom into the street map');

  // Flies the view to fit a shape.
  function showShape(sh) {
    if (A.isTown(sh)) return flyTown(sh.id);
    if (sh.kind === 'landmark') { const c = A.landmarkOf(sh).c; return flyTo({ x: c[0], y: c[1], z: Math.max(M.cam.z, 3) }); }
    const bb = L.bbox(sh.pts), bw = Math.max(bb[2] - bb[0], 1), bh = Math.max(bb[3] - bb[1], 1);
    const z = Math.min(1000 / (bw * 1.6), (1000 * M.box.h / M.box.w) / (bh * 1.6));
    flyTo({ x: (bb[0] + bb[2]) / 2, y: (bb[1] + bb[3]) / 2, z: L.clamp(z, 1, A.MAX_ZOOM) });
  }

  /* ---------- Moving the view ---------- */

  // The view zoomed by f, keeping the point at fx, fy (0 to 1 across the box) where it is (in
  // space, zooming about the middle).
  function zoomTarget(fx, fy, f) {
    const z = L.clamp(M.cam.z * f, zMinNow(), A.MAX_ZOOM);
    if (z < 1 || M.cam.z < 1) return clampCam({ x: M.cam.x, y: M.cam.y, z });
    const v = view(), wx = v.vx + fx * v.vw, wy = v.vy + fy * v.vh, vw = 1000 / z, vh = vw * M.box.h / M.box.w;
    return clampCam({ x: wx - fx * vw + vw / 2, y: wy - fy * vh + vh / 2, z });
  }
  function setCam(cam) {
    M.cam = clampCam(cam);
    redraw();
  }
  function stopFly() {
    if (M && M.flying) { cancelAnimationFrame(M.flying); M.flying = 0; }
  }
  // Glides to a view (or jumps there, when the computer is set to reduce motion).
  function flyTo(target) {
    stopFly();
    const from = Object.assign({}, M.cam), to = clampCam(target);
    if (reduced.matches) return setCam(to);
    const t0 = performance.now(), dur = 720;
    const step = () => {
      if (!M) return;
      const u = Math.min(1, (performance.now() - t0) / dur), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      const z = Math.exp(Math.log(from.z) + (Math.log(to.z) - Math.log(from.z)) * e);
      // The point in the middle moves so that it keeps pace with the zoom.
      const k = Math.abs(to.z - from.z) < 1e-6 ? e : (1 / z - 1 / from.z) / (1 / to.z - 1 / from.z);
      setCam({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z });
      M.flying = u < 1 ? requestAnimationFrame(step) : 0;
    };
    M.flying = requestAnimationFrame(step);
  }

  function onWheel(e) {
    e.preventDefault();
    stopFly();
    const rect = M.el.svg.getBoundingClientRect();
    if (!rect.width) return;
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    if (M.sky) { M.sky.fov = L.clamp(M.sky.fov * Math.exp(dy * 0.0012), 20, 150); keepSky(); redraw(); return; }
    if (M.flight) return;
    setCam(zoomTarget((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height, Math.exp(-dy * 0.0016)));
  }

  // The zoom buttons: the map's zoom, or how wide the sky is.
  function zoomBy(f) {
    if (M.sky) { M.sky.fov = L.clamp(M.sky.fov / f, 20, 150); keepSky(); redraw(); return; }
    if (!M.flight) flyTo(zoomTarget(0.5, 0.5, f));
  }

  function onKey(e) {
    if (M.sky) return skyKey(e);
    if (M.mode === 'space') return spaceKey(e);
    const k = e.key;
    if (k === 'Escape') {
      if (M.fix) endFix();
      else if (M.pending || M.panel) closePanel();
      else if (M.armed) { arm(null); setTool('move'); }
      else if (M.sel) select(null);
      return;
    }
    if ((k === 'Delete' || k === 'Backspace') && M.sel) { e.preventDefault(); if (M.sel.list !== 'own') eraseItem(M.sel.list, M.sel.id); return; }
    const pan = (dx, dy) => { e.preventDefault(); stopFly(); const v = view(); setCam({ x: M.cam.x + dx * v.vw, y: M.cam.y + dy * v.vh, z: M.cam.z }); };
    if (k === 'ArrowLeft') pan(-0.15, 0);
    else if (k === 'ArrowRight') pan(0.15, 0);
    else if (k === 'ArrowUp') pan(0, -0.15);
    else if (k === 'ArrowDown') pan(0, 0.15);
    else if (k === '+' || k === '=') { e.preventDefault(); flyTo(zoomTarget(0.5, 0.5, 1.8)); }
    else if (k === '-' || k === '_') { e.preventDefault(); flyTo(zoomTarget(0.5, 0.5, 1 / 1.8)); }
  }

  /* ---------- Pointing and drawing ---------- */

  // Two fingers on a touch screen pinch to zoom and move the map. The second finger drops
  // whatever the first one started (a stroke, or a pin being dragged).
  function onTouchDown(e) {
    M.touches.set(e.pointerId, [e.clientX, e.clientY]);
    try { M.el.svg.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    if (M.touches.size !== 2) return M.touches.size > 2;
    const p = M.ptr;
    if (p) {
      M.ptr = null;
      if (p.tool === 'sketch') setD('draft', '');
      if (p.drag) { p.drag.item.at = p.drag.from; redraw('pins'); }
    }
    stopFly();
    const [a, b] = [...M.touches.values()];
    M.pinch = { d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m0: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cam0: Object.assign({}, M.cam), fov0: M.sky ? M.sky.fov : 0, rect: M.el.svg.getBoundingClientRect() };
    return true;
  }
  function onPinch() {
    const pn = M.pinch, [a, b] = [...M.touches.values()], r = pn.rect;
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (M.sky) { M.sky.fov = L.clamp(pn.fov0 * pn.d0 / d, 20, 150); redraw(); return; }
    if (M.flight) return;
    if (pn.cam0.z < 1 || pn.cam0.z * d / pn.d0 < 1) { setCam({ x: pn.cam0.x, y: pn.cam0.y, z: pn.cam0.z * d / pn.d0 }); return; }
    // The point of the map that was between the fingers stays between them.
    const w0 = 1000 / pn.cam0.z, h0 = w0 * r.height / r.width;
    const wx = pn.cam0.x - w0 / 2 + (pn.m0[0] - r.left) / r.width * w0, wy = pn.cam0.y - h0 / 2 + (pn.m0[1] - r.top) / r.height * h0;
    const z = L.clamp(pn.cam0.z * d / pn.d0, 1, A.MAX_ZOOM), vw = 1000 / z, vh = vw * r.height / r.width;
    setCam({ x: wx + (0.5 - (m[0] - r.left) / r.width) * vw, y: wy + (0.5 - (m[1] - r.top) / r.height) * vh, z });
  }

  // A press on the map (or on a pawn's face, with its pin's id).
  function onDown(e, face) {
    if (e.pointerType === 'touch' && onTouchDown(e)) return;
    if (M.ptr || M.pinch || (e.button !== undefined && e.button !== 0)) return;
    if (M.sky) return skyDown(e);
    if (M.mode === 'space') return spaceDown(e);
    if (!M.W) return;
    stopFly();
    const rect = M.el.svg.getBoundingClientRect();
    M.ptr = { id: e.pointerId, sx: e.clientX, sy: e.clientY, rect, tool: face ? 'move' : M.tool, moved: false, cam0: Object.assign({}, M.cam), w0: toWorld(e.clientX, e.clientY, rect), face: face || null };
    try { M.el.svg.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    if (face) {
      const item = pinById(face);
      if (item && !M.playing && M.tool !== 'erase') M.ptr.drag = { list: 'pins', id: face, item, from: item.at.slice() };
    } else if (M.tool === 'sketch') {
      M.ptr.pts = [M.ptr.w0];
      if (M.pending) closePanel();
    } else if (M.tool === 'move') {
      const hit = overlayHit(e.clientX, e.clientY);
      const item = hit && (hit.list === 'pins' ? pinById(hit.id) : noteById(hit.id));
      if (item) M.ptr.drag = { list: hit.list, id: hit.id, item, from: item.at.slice() };
    }
  }

  function onMove(e) {
    if (!M) return;
    if (M.touches.has(e.pointerId)) M.touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (M.pinch) { if (M.touches.size === 2) onPinch(); return; }
    if (M.sky) return skyMove(e);
    if (M.mode === 'space') return spaceMove(e);
    const p = M.ptr;
    if (!p || p.id !== e.pointerId) {
      const over = !p && M.tool === 'move' && e.pointerType === 'mouse' && !!nameHit(e.clientX, e.clientY);
      if (over !== M.overName) { M.overName = over; M.el.svg.style.cursor = cursorNow(); }
      return;
    }
    const dx = e.clientX - p.sx, dy = e.clientY - p.sy;
    if (!p.moved && Math.hypot(dx, dy) > 4) p.moved = true;
    if (p.tool === 'move' && p.moved) {
      if (p.drag) {
        p.drag.item.at = A.round([toWorld(e.clientX, e.clientY, p.rect)])[0];
        redraw('pins');
      } else {
        const v0 = 1000 / p.cam0.z, h0 = v0 * M.box.h / M.box.w;
        setCam({ x: p.cam0.x - dx * v0 / p.rect.width, y: p.cam0.y - dy * h0 / p.rect.height, z: p.cam0.z });
      }
    } else if (p.tool === 'sketch' && p.pts) {
      const w = toWorld(e.clientX, e.clientY, p.rect), last = p.pts[p.pts.length - 1], upp = view().vw / p.rect.width;
      if (Math.hypot(w[0] - last[0], w[1] - last[1]) > 2.5 * upp) {
        p.pts.push(w);
        setD('draft', L.pathOf(p.pts, false, L.f2));
      }
    }
  }

  function onUp(e, cancelled) {
    if (!M) return;
    M.touches.delete(e.pointerId);
    // After a pinch, the finger left on the screen does nothing until it's lifted.
    if (M.pinch) { if (!M.touches.size) M.pinch = null; return; }
    const p = M.ptr;
    if (!p || p.id !== e.pointerId) return;
    M.ptr = null;
    if (p.sky) return skyUp(e, p, cancelled);
    if (p.space) return spaceUp(e, p, cancelled);
    if (p.tool === 'sketch') {
      setD('draft', '');
      if (!cancelled) finishSketch(p);
      return;
    }
    if (p.drag && p.moved) {
      if (cancelled) p.drag.item.at = p.drag.from;
      else save(p.drag.list, p.drag.id, { at: p.drag.item.at });
      redraw('pins');
      return;
    }
    if (p.moved || cancelled) { redraw(); return; }
    if (p.face) {
      // A click on a pawn's face: its wiki page (the pin tool picks it, the eraser erases it).
      const pin = pinById(p.face);
      if (!pin) return;
      if (M.tool === 'erase') eraseItem('pins', pin.id);
      else if (M.tool === 'pin' && !M.armed) select('pins', pin.id);
      else location.hash = '#/wiki/page/' + pin.page;
      return;
    }
    const hits = hitsAt(e.clientX, e.clientY, p.w0), hit = hits[0];
    if (M.tool === 'erase') { if (hit && hit.list === 'own') App.toast('The town built that one itself. Draw something over it, and it makes way.'); else if (hit) eraseItem(hit.list, hit.id); return; }
    if (M.tool === 'pin') { if (!M.armed && hit && hit.list === 'pins') select('pins', hit.id); else openPin(p.w0); return; }
    if (M.tool === 'note') { if (hit && hit.list === 'notes') select('notes', hit.id); else openNote(p.w0); return; }
    if (hit) select(hit.list, hit.id, hits);
    else select(null);
  }

  function onDouble(e) {
    if (M.sky) return skyDouble(e);
    if (M.mode === 'space') return spaceDouble(e);
    if (M.tool !== 'move' || !M.W) return;
    const rect = M.el.svg.getBoundingClientRect(), w = toWorld(e.clientX, e.clientY, rect);
    const hit = planT(M.cam.z) < 0.5 ? hitsAt(e.clientX, e.clientY, w).find((x) => x.list === 'shapes') : null;
    const sh = hit ? shapeById(hit.id) : null;
    if (sh && A.isTown(sh)) { select('shapes', sh.id); flyTown(sh.id); return; }
    const b = buildingAt(w);
    if (b) return flyInto(b);
    flyTo(zoomTarget((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height, 2.5));
  }

  // A press on a pawn's face goes to the map, as a press on that pin.
  function faceDown(e, pinId) {
    if (!M || (e.button !== undefined && e.button !== 0 && e.pointerType !== 'touch')) return;
    e.preventDefault();
    e.stopPropagation();
    M.el.svg.focus({ preventScroll: true });
    onDown(e, pinId);
  }

  // A pin or note under the pointer (they're drawn over the map, so they come first).
  function overlayHit(cx, cy) {
    const rect = M.el.box.getBoundingClientRect(), x = cx - rect.left, y = cy - rect.top;
    let best = null, bestD = Infinity;
    for (const sp of M.pinSpots) {
      const d = Math.hypot(x - sp.x, y - sp.y);
      if (d < sp.r && d < bestD) { bestD = d; best = { list: 'pins', id: sp.id }; }
    }
    if (best) return best;
    for (const [id, el] of M.noteEls) {
      if (el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (cx >= r.left - 4 && cx <= r.right + 4 && cy >= r.top - 4 && cy <= r.bottom + 4) return { list: 'notes', id };
    }
    return null;
  }

  // What's named by the name under the pointer: { list, id }, or null.
  function nameHit(cx, cy) {
    if (!M.names) return null;
    const rect = M.el.box.getBoundingClientRect();
    for (const [id, { spot }] of M.names.at) {
      const { pick, forms, st } = M.names.items.get(id);
      if (!pick) continue;
      // (measured along the name and across it, as it may be turned)
      const q = toBox(spot.at), x = cx - rect.left - q[0] - spot.dx, y = cy - rect.top - q[1] - spot.dy, f = forms[spot.form];
      const a = (spot.rot || 0) * Math.PI / 180, c = Math.cos(a), s1 = Math.sin(a);
      if (Math.abs(x * c + y * s1) < f.w * st.size / 2 + 4 && Math.abs(y * c - x * s1) < f.lines * st.size / 2 + 3) return pick;
    }
    return null;
  }

  // Everything a click on the map could mean, the likeliest first: [{ list, id }]. A pin or a
  // note, then whatever has its name there, then the shapes there (shapesAt in atlas.js).
  function hitsAt(cx, cy, w) {
    const upp = view().vw / M.box.w, city = planT(M.cam.z) > 0.5, out = [];
    const add = (x) => { if (x && !out.some((y) => y.list === x.list && y.id === x.id)) out.push(x); };
    add(overlayHit(cx, cy));
    // (right on a town's dot or a landmark it's that, whatever is lettered up against it)
    const dot = !city && M.layers.cities && M.W.towns.find((tw) => { const b = badgeBox(tw); return L.dist(w, tw.c) < dotOf(tw) * upp || b && L.inBB([(w[0] - tw.c[0]) / upp, (w[1] - tw.c[1]) / upp], b, 1); }) || marksNow().find((g) => L.dist(w, g.c) < markPx(g) * 0.5 * upp);
    if (dot) add({ list: 'shapes', id: dot.id });
    add(nameHit(cx, cy));
    // (one of the town's own buildings, over the district and the town it's in)
    const b = city ? buildingAt(w) : null, own = () => { if (b) add(b.sh ? { list: 'shapes', id: b.sh.id } : { list: 'own', id: b.key }); };
    const reach = (x) => (x.sh.kind === 'landmark' ? markPx(x) * 0.65 * upp : city ? x.r : Math.max(x.r * 0.8, 16 * upp));
    for (const sh of A.shapesAt(M.W, w, { tol: 7 * upp, city, reach, towns: M.layers.cities, lines: M.layers.borders, lanes: M.layers.lanes, under: M.layers.under, countries: M.layers.countries })) {
      if (A.isTown(sh) || sh.kind === 'district') own();
      add({ list: 'shapes', id: sh.id });
    }
    own();
    return out;
  }

  // A finished stroke: too short is a click; a loop that comes back near its start is an area.
  // Drawn close up inside a town, it goes on that town's street map.
  function finishSketch(p) {
    const pts = p.pts || [];
    if (pts.length < 3) return;
    const upp = view().vw / p.rect.width, len = L.cum(pts)[pts.length - 1];
    if (len < 14 * upp) return;
    const closed = len > 40 * upp && L.dist(pts[0], pts[pts.length - 1]) < Math.max(18 * upp, len * 0.18);
    if (closed && L.dist(pts[0], pts[pts.length - 1]) < 3 * upp) pts.pop();
    if (M.fix) return fixStroke(M.fix.id, A.round(pts), closed, upp);
    const tw = planT(M.cam.z) > 0.5 ? A.townOn(M.W, L.centroid(pts)) : null;
    M.pending = { pts: A.round(pts), closed, level: tw ? 'city' : 'world', town: tw ? tw.id : null, upp };
    openChooser();
  }

  /* ---------- The panels on the map ---------- */

  function closePanel() {
    if (M.panel) M.panel.el.remove();
    M.panel = null;
    if (M.pending) { M.pending = null; setD('pend', ''); }
    if (M.fix) { M.fix = null; redraw('sel', 'side'); }
    redraw();
  }
  // Escape in a panel closes it and goes back to the map.
  const panelKeys = (el) => el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    closePanel();
    M.el.svg.focus({ preventScroll: true });
  });

  // "What is this?": the kinds a finished sketch can become.
  function openChooser() {
    const pd = M.pending;
    if (M.panel) M.panel.el.remove();
    const sug = A.suggest(Object.assign({}, pd, { under: M.layers.under }), M.W);
    const tw = pd.town ? M.W.towns.find((x) => x.id === pd.town) : null;
    const note = pd.level === 'city' ? 'Inside ' + (tw ? tw.sh.name : 'the town') + '. It joins the street map.'
      : pd.closed ? 'A closed shape. The map can grow it into any of these. A region is a stretch of land, like a valley. A country is who rules it: its colour lies over the land.' : 'An open line. The map can ink it as any of these.';
    let first = null;
    // (an open line that starts and ends on one that's there may be a better part of that)
    const on = pd.closed ? [] : A.edgesBy(M.W, M.vis.filter((x) => (pd.level === 'city' ? x.town === pd.town || x.id === pd.town : x.level !== 'city') && !(x.kind === 'country' ? !M.layers.countries : /^(region|border)$/.test(x.kind) && !M.layers.borders)), pd.pts, pd.upp).slice(0, 3);
    const el = h('section', { class: 'panel chooser', 'aria-labelledby': 'ch-h' },
      h('h2', { id: 'ch-h' }, 'What is this?'),
      h('p', { class: 'ch-note' }, note),
      h('div', { class: 'kinds' }, sug.list.map((kd) => {
        const b = h('button', { type: 'button', class: 'kind' + (kd === sug.sug ? ' is-sug' : ''), 'aria-describedby': kd === sug.sug ? 'ch-sug' : null, onclick: () => choose(kd) },
          svgIcon(K[kd].icon), h('span', null, K[kd].name));
        if (kd === sug.sug) first = b;
        return b;
      })),
      h('p', { id: 'ch-sug', class: 'ch-sug' }, 'Suggested: ' + K[sug.sug].name.toLowerCase() + (sug.why ? ', ' + sug.why : '') + '.'),
      on.length ? h('div', { class: 'ch-fix' }, h('p', { class: 'small' }, 'Or it’s where part of a line should go:'),
        on.map((x) => h('button', { type: 'button', class: 'btn', onclick: () => { const { pts, upp } = pd; closePanel(); M.el.svg.focus({ preventScroll: true }); select('shapes', x.id); fixStroke(x.id, pts, false, upp); } }, 'Redraw ' + edgeOf(shapeById(x.id))))) : null,
      h('div', { class: 'ch-more' },
        h('button', { type: 'button', class: 'btn', onclick: () => choose('pencil') }, 'Leave it in pencil'),
        h('button', { type: 'button', class: 'btn', onclick: () => { closePanel(); M.el.svg.focus({ preventScroll: true }); } }, 'Erase')));
    panelKeys(el);
    M.panel = { type: 'kinds', el };
    M.el.box.append(el);
    setD('pend', L.pathOf(pd.pts, pd.closed, L.f2));
    M.el.pend.classList.toggle('is-closed', pd.closed);
    drawPanels();
    if (first) first.focus({ preventScroll: true });
    redraw();
  }

  // For terrain, which kind of ground it is, and for a landmark or a building, what it is.
  function askWhich(title, picks) {
    const pn = M.panel;
    pn.el.replaceChildren(h('h2', { id: 'ch-h' }, title), picks, h('div', { class: 'ch-more' }, h('button', { type: 'button', class: 'btn', onclick: openChooser }, 'Back')));
    drawPanels();
    pn.el.querySelector('.ground').focus({ preventScroll: true });
  }

  // Makes the sketch into something: kind, and for terrain, landmarks and buildings, which.
  async function choose(kind, which) {
    const pd = M.pending;
    if (!pd) return;
    if (kind === 'terrain' && !which) return askWhich('What’s the ground?', groundPicks(null, (id) => choose(kind, id)));
    if (kind === 'landmark' && !which) return askWhich('What’s there?', markPicks(null, (id) => choose(kind, id)));
    if (kind === 'building' && !which) return askWhich('What building is it?', buildingPicks(null, (id) => choose(kind, id)));
    if (kind === 'city') { closePanel(); M.el.svg.focus({ preventScroll: true }); return makeCity(pd.pts, townsIn(pd.pts)[0]); }
    const body = { world: M.world, kind, level: pd.level, town: pd.town, pts: pd.pts, closed: pd.closed, canon: false };
    if (kind === 'terrain') body.terrain = which;
    if (kind === 'building') body.mark = which;
    // (a landmark's picture is as big as the loop round it was, within reason)
    if (kind === 'landmark') Object.assign(body, { mark: which, amount: L.f2(L.clamp((Math.sqrt(Math.abs(L.area(pd.pts))) * M.box.w / view().vw - 14) / 90, 0.15, 1)) });
    closePanel();
    M.el.svg.focus({ preventScroll: true });
    try {
      const r = await App.api('POST', '/api/map/shapes', body);
      if (!M) return;
      M.data.shapes.push(r.item);
      findYears();
      select('shapes', r.item.id);
      if (pd.level === 'city' && A.UNDER.includes(kind)) setUnder(true); // (what you drew is down there)
      redraw('world', 'side', 'time');
    } catch (e) {
      App.toast(e.message);
    }
  }

  /* ---------- Putting a line right ---------- */

  // What a shape's line is called: "The Heron Lands’ border", "the river’s course", "the wall".
  function edgeOf(sh) {
    const name = describe('shapes', sh), word = A.EDGES[sh.kind];
    return word === 'line' || word === 'way' ? (hasOwnName(sh) || sh.page ? name : sh.kind === 'border' ? 'the border line' : name) : name + (/s$/.test(name) ? '’ ' : '’s ') + word;
  }
  const fixLabel = (sh) => (/^(line|way)$/.test(A.EDGES[sh.kind]) ? 'Redraw part of it' : 'Redraw its ' + A.EDGES[sh.kind]);
  const fixHint = (sh) => 'Draw the wrong part again, starting and ending on the line. ' + (sh.closed ? 'A loop over its edge adds what’s outside, or cuts a piece off if it’s mostly inside.' : 'Or end somewhere else, to give it another end.');
  // Takes up the pencil to put a shape's line right: each stroke over it takes the place of the
  // part it was drawn over, till it's done.
  function startFix(sh) {
    if (M.mode === 'space') { M.fixAfter = sh.id; return showShape(sh); } // (down to the map first)
    if (M.panel) closePanel();
    setTool('sketch');
    const el = h('section', { class: 'panel chooser fix-panel', 'aria-labelledby': 'fix-h' },
      h('h2', { id: 'fix-h' }, fixLabel(sh)),
      h('button', { type: 'button', class: 'btn btn-p', 'data-focus': 'fix-done', onclick: endFix }, 'Done'),
      h('p', { class: 'ch-note' }, fixHint(sh)));
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); endFix(); } });
    M.fix = { id: sh.id };
    M.panel = { type: 'fix', el };
    M.el.box.append(el);
    drawPanels();
    M.el.svg.focus({ preventScroll: true });
    redraw('sel', 'side');
  }
  function endFix() {
    closePanel();
    setTool('move');
    M.el.svg.focus({ preventScroll: true });
  }
  // A stroke over a shape's line: works out what it does (redraw in atlas.js), and saves that.
  async function fixStroke(id, pts, loop, upp) {
    const m = M;
    setD('pend', L.pathOf(pts, loop, L.f2));
    m.el.pend.classList.remove('is-closed');
    await m.fixing; // (the one before it, if that's still being saved)
    await new Promise((ok) => setTimeout(ok, 0)); // (so the stroke shows while it's worked out)
    if (M !== m) return;
    const sh = M.vis.find((x) => x.id === id), got = sh && A.redraw(M.W, sh, pts, loop, upp);
    if (!got) { setD('pend', ''); if (sh) showToast(loop ? 'That loop isn’t on ' + edgeOf(sh) + '. Draw it over the edge: it adds what’s outside, or cuts a piece off if it’s mostly inside.' : 'That doesn’t start and end on ' + edgeOf(sh) + '. Start on the line, draw where it should go, and come back to it.'); return; }
    const by = new Map(got.changes.map((c) => [c.id, c])), add = got.changes.map((c) => Object.assign(A.fieldsOf(shapeById(c.id)), { pts: c.pts, redrawn: c.redrawn }));
    for (const x of M.data.shapes) if (x.town && by.has(x.town) && !by.has(x.id)) add.push(A.fieldsOf(x)); // (a city keeps its street map)
    m.fixing = swapShapes({ remove: got.changes.map((c) => c.id), add }, 'Redrew ' + edgeOf(sh) + (got.changes.some((c) => c.id !== id && !c.still) ? ', and what shares it there.' : '.'), id);
    await m.fixing;
    if (M === m && !M.pending) setD('pend', '');
  }

  /* ---------- Towns and cities ---------- */

  const Said = (sh) => { const d = describe('shapes', sh); return d[0].toUpperCase() + d.slice(1); };
  // The towns an outline goes round, the likeliest to be what it's the outline of first: a city,
  // or else the town nearest its middle.
  function townsIn(pts) {
    const c = L.centroid(pts);
    return M.W.towns.filter((tw) => L.inPoly(tw.c, pts)).sort((p, q) => !!q.ring - !!p.ring || L.dist(p.c, c) - L.dist(q.c, c)).map((tw) => shapeById(tw.id));
  }
  // Swaps a town for itself with other fields (its kind, its outline). It keeps its name, wiki
  // page, years and street map, and it's undone in one.
  async function remakeTown(sh, fields, told, region) {
    const streets = M.data.shapes.filter((x) => x.town === sh.id).map(A.fieldsOf);
    const r = await swapShapes({ remove: [sh.id].concat(region ? region.id : []), add: [Object.assign(A.fieldsOf(sh), fields)].concat(streets) }, told, sh.id);
    if (r) select('shapes', sh.id);
  }
  // Swaps a shape for itself as another kind (a region for a country, a town for a landmark). It
  // keeps its name, wiki page and years, and it's undone in one.
  async function remakeAs(sh, kind, more) {
    const put = sh.redrawn && !A.SETTLED.includes(kind) ? { pts: outlineOf(sh), redrawn: null } : {};
    const r = await swapShapes({ remove: [sh.id], add: [Object.assign(A.fieldsOf(sh), { kind, name: hasOwnName(sh) ? sh.name : '' }, put, more)] }, Said(sh) + ' is a ' + K[kind].name.toLowerCase() + ' now.', sh.id);
    if (r) select('shapes', sh.id);
  }
  // An area's outline, to make something else of it: your sketch, or once you've put part of its
  // edge right, the edge as it shows.
  function outlineOf(sh) {
    const rings = sh.redrawn ? A.shownOf(M.W, sh).map((l) => l.pts) : [], size = (r) => Math.abs(L.area(r));
    if (!rings.length) return sh.pts;
    const ring = rings.reduce((a, b) => (size(b) > size(a) ? b : a));
    return A.round(L.simplify(ring, Math.sqrt(size(ring)) * 0.003, true));
  }
  // Makes a city that fills an outline: the town in it, if there's one, grown to that size, or a
  // new one. region is a region that's to be the city, and goes.
  async function makeCity(pts, town, region) {
    const from = region && !hasOwnName(region) ? null : region;
    if (town) {
      const more = { kind: 'city', closed: true, pts: A.round(pts), market: A.round([M.W.towns.find((tw) => tw.id === town.id).c])[0], by: region ? region.by || null : null, redrawn: null };
      if (from && !town.page && !hasOwnName(town)) Object.assign(more, { name: from.name, page: from.page || null });
      return remakeTown(town, more, Said(town) + (town.kind === 'city' ? ' now fills that outline.' : ' grew into a city.'), region);
    }
    const base = from ? A.fieldsOf(from) : { world: M.world, level: 'world', amount: 0.5 };
    const r = await swapShapes({ remove: region ? [region.id] : [], add: [Object.assign(base, { id: null, kind: 'city', closed: true, pts: A.round(pts), terrain: null, redrawn: null })] },
      from ? nameOf(from) + ' is a city now.' : 'Built a city.', region && region.id);
    if (r) select('shapes', r.added[0].id);
  }
  // How big a town is, on a slider, from the smallest one to the biggest.
  function sizeSlider(sh) {
    const tw = M.W && M.W.towns.find((x) => x.id === sh.id);
    if (!tw) return null;
    const [lo, hi] = A.SIZES[sh.kind], now = L.clamp(Math.log(tw.r0 / lo) / Math.log(hi / lo) * 100, 0, 100);
    const made = (v) => A.remade(M.W, tw, sh.kind, lo * Math.pow(hi / lo, v / 100));
    // (its outline shows how big it would be, till it's let go)
    return h('label', { class: 'sel-field' }, 'How big', h('input', {
      type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(now)), 'data-focus': 'size',
      oninput: (e) => setD('selLine', L.pathOf(L.catmull(made(Number(e.target.value)).pts, true, 1), true, L.f2)),
      onchange: (e) => { const v = Number(e.target.value); remakeTown(sh, made(v), 'Made ' + describe('shapes', sh) + (v > now ? ' bigger.' : ' smaller.')); }
    }));
  }

  /* ---------- Who lives in a town, and what's happened to it (folk.js) ---------- */

  // The wiki's races as they were made, and then the ones you've only named on the map: each has the
  // same colour wherever it lives, as far as the colours go.
  function racesKnown() {
    const all = [...M.pages.values()].filter((p) => p.category === 'races').sort((a, b) => String(a.made).localeCompare(String(b.made))).map((p) => ({ page: p, name: p.title }));
    for (const sh of M.data.shapes) for (const r of (sh.people && sh.people.races) || []) if (!racePage(r) && !all.some((x) => !x.page && sameName(x.name, r.name))) all.push({ page: null, name: r.name });
    return all;
  }
  const sameName = (a, b) => window.Wiki.norm(a) === window.Wiki.norm(b);
  const racePage = (r) => (r.page && M.pages.get(r.page)) || [...M.pages.values()].find((p) => p.category === 'races' && (sameName(p.title, r.name) || p.aliases.some((a) => sameName(a, r.name)))) || null;
  const raceName = (r) => { const p = racePage(r); return p ? p.title : r.name; };
  function raceHue(r, known) {
    const p = racePage(r), i = known.findIndex((x) => (p ? x.page && x.page.id === p.id : !x.page && sameName(x.name, r.name)));
    return i >= 0 && i < 8 ? 'var(--race-' + (i + 1) + ')' : 'var(--race-more)';
  }

  function peopleBlock(sh) {
    const F = window.Folk, p = F.peopleOf(sh, M.year), who = F.racesOf(sh, p.now), known = racesKnown(), mine = (sh.people && sh.people.races) || [], part = (v) => (Number.isInteger(v) ? v : v.toFixed(1)) + '%';
    const set = (more) => save('shapes', sh.id, { people: Object.assign({ count: sh.people ? sh.people.count : null, races: mine }, more) }).then(() => redraw('side'));
    const seg = (color, name, r) => h('span', { style: 'flex:' + Math.max(r.part, 0.6) + ' 0 0;background:' + color, title: name + ': ' + part(r.part) + ', about ' + F.say(r.count) });
    const add = (name) => {
      const said = name.trim();
      if (!said || mine.some((r) => sameName(raceName(r), said))) return;
      // (it takes what's left, or some of the biggest share)
      const page = racePage({ name: said }), rest = 100 - mine.reduce((n, r) => n + r.part, 0), races = mine.map((r) => Object.assign({}, r));
      if (rest < 1 && races.length) { const big = races.reduce((a, b) => (b.part > a.part ? b : a)); big.part = Math.max(1, big.part - 10); }
      set({ races: races.concat({ page: page ? page.id : null, name: page ? page.title : said, part: rest >= 1 ? Math.round(rest) : 10 }) });
    };
    const field = h('input', { class: 'field', type: 'text', list: 'race-names', maxlength: '120', placeholder: mine.length ? 'Another race' : 'Which race lives here?', 'aria-label': 'Add a race', 'data-focus': 'race-new',
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); add(e.target.value); } } });
    return h('section', { class: 'folk', 'aria-labelledby': 'folk-h' },
      h('h3', { class: 'folk-h', id: 'folk-h' }, 'People'),
      h('p', { class: 'folk-n' }, h('strong', null, (p.given && !p.mods.length ? '' : 'About ') + F.say(p.now)), h('span', { class: 'muted' }, p.mods.length ? (M.year != null ? ' in ' + M.year : ' now') + ', ' + (p.given ? '' : 'about ') + F.say(p.usual) + ' in ordinary times' : p.given ? ', as you said' : ', from its size')),
      who.races.length ? h('div', { class: 'folk-bar', role: 'img', 'aria-label': who.races.map((r) => raceName(r) + ' ' + part(r.part)).concat(who.others ? ['others ' + part(who.others.part)] : []).join(', ') },
        who.races.map((r) => seg(raceHue(r, known), raceName(r), r)), who.others ? seg('var(--race-more)', 'Others', who.others) : null) : null,
      mine.length ? h('ul', { class: 'folk-list plain' }, mine.map((r, i) => {
        const page = racePage(r), shown = who.races.find((x) => x.name === r.name);
        return h('li', null, h('span', { class: 'sw', style: 'background:' + raceHue(r, known), 'aria-hidden': 'true' }),
          h('span', { class: 'folk-who' }, page ? h('a', { href: '#/wiki/page/' + page.id }, page.title) : r.name, h('span', { class: 'muted' }, 'about ' + F.say(shown ? shown.count : 0)),
            page ? null : h('button', { type: 'button', class: 'linkish', title: 'Make a page for them in the wiki’s Races', onclick: () => pageForRace(r.name) }, 'Make a page')),
          h('input', { class: 'field', type: 'number', min: '0', max: '100', step: 'any', value: String(r.part), 'aria-label': 'What part of a hundred are ' + raceName(r), 'data-focus': 'race-' + i,
            onchange: (e) => { const v = Number(e.target.value); if (e.target.value === '' || !(v >= 0 && v <= 100)) { e.target.value = String(r.part); return App.toast('A share goes from 0 to 100.'); } set({ races: mine.map((x, j) => (j === i ? Object.assign({}, x, { part: v }) : x)) }); } }), h('span', { class: 'muted', 'aria-hidden': 'true' }, '%'),
          h('button', { type: 'button', class: 'folk-x', 'aria-label': 'Take ' + raceName(r) + ' off the list', onclick: () => set({ races: mine.filter((x, j) => j !== i) }) }, '×'));
      }), who.others ? h('li', null, h('span', { class: 'sw', style: 'background:var(--race-more)', 'aria-hidden': 'true' }), h('span', { class: 'folk-who' }, 'Others', h('span', { class: 'muted' }, 'about ' + F.say(who.others.count))), h('span', { class: 'folk-rest' }, part(who.others.part))) : null) : null,
      who.over ? h('p', { class: 'small' }, 'These come to ' + part(who.over) + ', so each counts as its share of that.') : null,
      h('div', { class: 'folk-add' }, field, h('button', { type: 'button', class: 'btn btn-s', onclick: () => add(field.value) }, 'Add')),
      h('datalist', { id: 'race-names' }, known.filter((x) => !mine.some((r) => sameName(raceName(r), x.name))).map((x) => h('option', { value: x.name }))),
      h('label', { class: 'sel-field' }, 'How many, in ordinary times', h('input', { class: 'field', type: 'number', min: '0', step: '1', value: p.given ? String(p.usual) : '', placeholder: 'About ' + F.say(F.fromSize(sh)) + ', by its size', 'data-focus': 'folk-count',
        onchange: (e) => { const v = e.target.value.trim(); if (v !== '' && !(Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 1e9)) { e.target.value = p.given ? String(p.usual) : ''; return App.toast('Give a whole number, or leave it empty to go by its size.'); } set({ count: v === '' ? null : Number(v) }); } })));
  }
  async function pageForRace(name) {
    try {
      await App.api('POST', '/api/wiki', { title: name, category: 'races' });
      if (!M) return;
      await reload();
      App.toast(name + ' has a page in the wiki’s Races now.');
    } catch (e) { App.toast(e.message); }
  }

  function modsBlock(sh) {
    const F = window.Folk, mine = sh.mods || [], on = new Set(F.modsIn(sh, M.year)), set = (mods) => save('shapes', sh.id, { mods: mods.length ? mods : null }).then(() => { findYears(); redraw('world', 'side', 'time'); });
    const change = (i, more) => set(mine.map((m, j) => (j === i ? Object.assign({}, m, more) : m)));
    const year = (m, i, key, label) => h('input', { class: 'field', type: 'number', step: '1', placeholder: label, 'aria-label': F.MODS[m.id].name + ', ' + label.toLowerCase(), value: m[key] == null ? '' : String(m[key]), 'data-focus': 'mod-' + i + key,
      onchange: (e) => { const v = yearIn(e.target); if (v === undefined) return badYear(); change(i, { [key]: v }); } });
    return h('section', { class: 'folk', 'aria-labelledby': 'mods-h' },
      h('h3', { class: 'folk-h', id: 'mods-h' }, 'What’s happened to it'),
      mine.length ? h('ul', { class: 'folk-mods plain' }, mine.map((m, i) => h('li', { class: on.has(m) ? null : 'is-past' },
        h('div', { class: 'mod-h' }, modIcon(m.id), h('span', { class: 'mod-n' }, F.MODS[m.id].name), h('select', { class: 'field', 'aria-label': 'How much', 'data-focus': 'mod-' + i + 'much', onchange: (e) => change(i, { much: Number(e.target.value) }) },
          [1, 2, 3].map((n) => h('option', { value: String(n), selected: n === (m.much || 2) }, F.muchWords(m.id)[n]))), h('button', { type: 'button', class: 'folk-x', 'aria-label': 'Take off ' + F.MODS[m.id].name, onclick: () => set(mine.filter((x, j) => j !== i)) }, '×')),
        h('div', { class: 'mod-y' }, year(m, i, 'from', 'From'), h('span', { class: 'muted', 'aria-hidden': 'true' }, 'to'), year(m, i, 'until', 'Until'))))) : null,
      pickList('mods', mine.length ? 'Something else' : 'Nothing out of the ordinary', null, h('div', { class: 'grounds' }, Object.keys(F.MODS).map((id) => h('button', { type: 'button', class: 'ground', title: F.MODS[id].does, 'data-focus': 'mods-' + id,
        onclick: () => { M.open.delete('mods'); set(mine.concat({ id, much: 2, from: null, until: null })); } }, modIcon(id), h('span', null, F.MODS[id].name))))));
  }

  // The pin panel: which wiki page to pin here, and from which year.
  function openPin(at) {
    if (M.armed) {
      const page = M.pages.get(M.armed);
      const first = !M.data.pins.some((q) => q.page === M.armed);
      return placePin(M.armed, at, isPerson(page) && !first ? M.year : null);
    }
    const Wk = window.Wiki;
    if (M.panel) closePanel();
    const list = h('div', { class: 'pin-list' });
    const fresh = h('div', { class: 'pin-new', hidden: true });
    const year = h('input', { class: 'field', type: 'number', step: '1', value: M.year == null ? '' : String(M.year), 'aria-describedby': 'pin-yh' });
    const cat = h('select', { class: 'field', 'aria-label': 'What kind of page' }, Wk.CATEGORIES.map((c) => h('option', { value: c.id }, c.one[0].toUpperCase() + c.one.slice(1))));
    const go = (pageId) => {
      const y = yearIn(year);
      if (y === undefined) return badYear();
      placePin(pageId, at, y);
    };
    const find = h('input', {
      class: 'field', type: 'search', placeholder: 'A name from the wiki', autocomplete: 'off', spellcheck: 'false',
      oninput: () => fill(),
      onkeydown: (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const b = list.querySelector('button') || (!fresh.hidden && fresh.querySelector('.btn-p'));
        if (b) b.click();
      }
    });
    function fill() {
      const q = Wk.norm(find.value), typed = find.value.trim();
      const order = ['people', 'events', 'places'];
      const rank = (pg) => { const i = order.indexOf(pg.category); return i < 0 ? 3 : i; };
      const hits = M.data.pages.filter((pg) => !q || Wk.norm(pg.title).includes(q) || (pg.aliases || []).some((a) => Wk.norm(a).includes(q)))
        .sort((a, b) => (q ? Wk.norm(b.title).startsWith(q) - Wk.norm(a.title).startsWith(q) : 0) || rank(a) - rank(b) || a.title.localeCompare(b.title))
        .slice(0, 8);
      list.replaceChildren(...hits.map((pg) => h('button', { type: 'button', class: 'pin-hit', onclick: () => go(pg.id) },
        h('span', { class: 'pin-dot', style: isPerson(pg) ? 'background:' + inkOf(pg.id) : null }, isPerson(pg) ? initialOf(pg.title) : ''),
        h('span', { class: 'pin-title' }, pg.title), h('span', { class: 'pin-cat' }, Wk.category(pg.category).one))));
      if (!hits.length && !typed) list.replaceChildren(h('p', { class: 'small' }, 'The wiki has no pages yet. Type a name to start one.'));
      fresh.hidden = !typed || M.data.pages.some((pg) => Wk.norm(pg.title) === q);
      if (!fresh.hidden) {
        fresh.replaceChildren(
          h('p', { class: 'small' }, 'No page is called “' + typed + '” yet. Start one:'),
          h('div', { class: 'row' }, cat, h('button', { type: 'button', class: 'btn btn-p', onclick: () => {
            const y = yearIn(year);
            if (y === undefined) return badYear();
            startAndPin(typed, cat.value, at, y);
          } }, 'Start it and pin it')));
      }
    }
    const el = h('section', { class: 'panel chooser pin-panel', 'aria-labelledby': 'pin-h' },
      h('h2', { id: 'pin-h' }, 'Pin to the map'),
      h('label', { class: 'pin-field' }, 'Who or what is here?', find),
      list, fresh,
      h('label', { class: 'pin-field' }, 'In the year', year),
      h('p', { id: 'pin-yh', class: 'small pin-yh' }, 'Someone stays here until their next pin. Empty: from the start.'),
      h('div', { class: 'ch-more' }, h('button', { type: 'button', class: 'btn', onclick: () => { closePanel(); M.el.svg.focus({ preventScroll: true }); } }, 'Cancel')));
    panelKeys(el);
    M.panel = { type: 'pin', el, at };
    M.el.box.append(el);
    fill();
    drawPanels();
    find.focus({ preventScroll: true });
    redraw();
  }

  async function startAndPin(title, category, at, year) {
    try {
      const r = await App.api('POST', '/api/wiki', { title, category });
      if (!M) return;
      addPage(r.page);
      await placePin(r.page.id, at, year);
    } catch (e) {
      App.toast(e.message);
    }
  }

  function addPage(page) {
    const pg = { id: page.id, title: page.title, category: page.category, status: page.status, aliases: page.aliases || [], year: null };
    M.data.pages.push(pg);
    M.data.pages.sort((a, b) => a.title.localeCompare(b.title));
    M.pages.set(pg.id, pg);
  }

  async function placePin(pageId, at, year) {
    const wasArmed = !!M.armed;
    closePanel();
    try {
      const r = await App.api('POST', '/api/map/pins', { world: M.world, page: pageId, at: A.round([at])[0], year });
      if (!M) return;
      M.data.pins.push(r.item);
      if (wasArmed) { M.armed = null; setTool('move'); }
      findYears();
      select('pins', r.item.id);
      redraw('pins', 'side', 'time');
      M.el.svg.focus({ preventScroll: true });
    } catch (e) {
      App.toast(e.message);
    }
  }

  // Gets the pin tool ready to put one page on the map with a click (or stops, with null).
  function arm(pageId) {
    M.armed = pageId;
    if (pageId) {
      setTool('pin', true);
      const page = M.pages.get(pageId);
      App.toast('Click the map where ' + page.title + ' is.', 6000);
    }
    redraw('side');
  }

  // A new pencil note.
  function openNote(at) {
    if (M.panel) closePanel();
    const text = h('textarea', { class: 'field note-field', rows: '3', 'aria-label': 'The note', maxlength: '1000' });
    const done = async () => {
      const words = text.value.trim();
      closePanel();
      M.el.svg.focus({ preventScroll: true });
      if (!words) return;
      try {
        const r = await App.api('POST', '/api/map/notes', { world: M.world, at: A.round([at])[0], text: words });
        if (!M) return;
        M.data.notes.push(r.item);
        select('notes', r.item.id);
      } catch (e) {
        App.toast(e.message);
      }
    };
    text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(); } });
    const el = h('section', { class: 'panel chooser note-panel', 'aria-labelledby': 'note-h' },
      h('h2', { id: 'note-h' }, 'A pencil note'),
      text,
      h('p', { class: 'small' }, 'Enter keeps it; Shift and Enter starts a new line.'),
      h('div', { class: 'ch-more' }, h('button', { type: 'button', class: 'btn btn-p', onclick: done }, 'Keep it'),
        h('button', { type: 'button', class: 'btn', onclick: () => { closePanel(); M.el.svg.focus({ preventScroll: true }); } }, 'Cancel')));
    panelKeys(el);
    M.panel = { type: 'note', el, at };
    M.el.box.append(el);
    drawPanels();
    text.focus({ preventScroll: true });
    redraw();
  }

  // Keeps the open panel beside what it's about as the map moves.
  function drawPanels() {
    const pn = M.panel;
    if (!pn) return;
    const el = pn.el, PW = el.offsetWidth || 252, PH = el.offsetHeight || 300, bw = M.box.w, bh = M.box.h;
    let x, y;
    if (pn.type === 'stars') {
      x = pn.xy[0] + 28;
      if (x + PW > bw - 12) x = pn.xy[0] - PW - 28;
      y = pn.xy[1] - 40;
    } else if (/^(grow|fix|canon|picture)$/.test(pn.type)) {
      // beside the tools, at the top (clear of the note at the bottom, with its Undo)
      x = 84;
      y = 12;
    } else if (pn.type === 'kinds' && M.pending) {
      const bb = L.bbox(M.pending.pts), a = toBox([bb[0], bb[1]]), b = toBox([bb[2], bb[3]]);
      x = a[0] - PW - 14;
      if (x < 84) { x = b[0] + 14; if (x + PW > bw - 12) x = Math.max(84, Math.min(bw - PW - 12, (a[0] + b[0]) / 2 - PW / 2)); }
      y = a[1] - 30;
    } else {
      const q = toBox(pn.at);
      x = q[0] + 18;
      if (x + PW > bw - 12) x = q[0] - PW - 18;
      y = q[1] - 40;
    }
    x = L.clamp(x, 12, Math.max(12, bw - PW - 12));
    y = L.clamp(y, 12, Math.max(12, bh - PH - 12));
    el.style.left = Math.round(x) + 'px';
    el.style.top = Math.round(y) + 'px';
  }

  function drawHint() {
    const hint = M.el.hint;
    let text;
    if (M.mode === 'sky') {
      const sk = M.sky;
      text = sk.tool === 'draw' ? (sk.draft && sk.draft.pts.length ? 'Click the next star. Enter or a double-click finishes; Backspace takes the last one back; Escape drops them.' : 'Click from star to star. Drag to look around.')
        : sk.tool === 'erase' ? 'Click a constellation to erase it. You can undo.' : 'Drag to look around. Scroll to see more or less of the sky.';
    } else if (M.mode === 'space') {
      text = M.flight ? 'Flying to ' + worldName(M.worlds.get(M.flight.b)) + '…'
        : M.cam.z > ROUND ? 'Zoom out to see the whole world, in to go back to the map.'
          : 'Drag to turn ' + worldName(M.worlds.get(M.world)) + '. Click another world to fly to it; double-click to land on its map.';
    } else if (M.fix) text = fixHint(shapeById(M.fix.id)); // (on a phone it's in the panel instead)
    else if (M.tool === 'sketch') text = M.pending ? 'Say what you drew, or draw again.' : 'Draw with the pencil. Close the loop for an area, leave it open for a line.';
    else if (M.tool === 'erase') text = 'Click something to erase it. You can undo.';
    else if (M.tool === 'pin') {
      const page = M.armed && M.pages.get(M.armed);
      text = page ? 'Click where ' + page.title + ' is' + (M.year != null && isPerson(page) && M.data.pins.some((q) => q.page === page.id) ? ' in ' + M.year : '') + '. Escape stops.'
        : 'Click the map to pin someone or something from the wiki.';
    } else if (M.tool === 'note') text = 'Click the map to write a pencil note.';
    else if (M.here && M.inNow.list.length) text = 'Click a building to name it or its rooms. Zoom out for the streets.';
    else if (M.here) text = M.layers.under ? 'What’s under the streets. Zoom in on a building for its cellar.' : 'Double-click a building to see its rooms. Click it to name it.';
    else text = 'Drag to move, scroll to zoom. Click something, or its name, to select it. Double-click a town to see its streets.';
    if (hint.textContent !== text) hint.textContent = text;
    hint.hidden = !M.el.toast.hidden;
  }

  /* ---------- Selecting, saving and erasing ---------- */

  function setTool(id, keepArmed) {
    if (!keepArmed) M.armed = null;
    if (M.mode === 'space' && id !== 'move') return;
    M.tool = id;
    for (const [t] of TOOLS) M.el['tool_' + t].setAttribute('aria-pressed', t === id ? 'true' : 'false');
    if (M.panel && (M.panel.type === 'kinds' ? id !== 'sketch' : id !== M.panel.type)) closePanel();
    redraw();
  }

  // Selects something on the map, and shows its card. others is all that was where you clicked
  // (from hitsAt), which the card offers too.
  function select(list, id, others) {
    M.sel = list ? { list, id } : null;
    M.others = others || null;
    M.showCard = !!list;
    if (M.fix && !(list === 'shapes' && id === M.fix.id)) endFix();
    redraw('sel', 'side', 'pins');
  }

  // Saves changes to an item and takes in the server's answer (except for a field with a
  // newer change still waiting to be sent). A failed save says why and reloads the map.
  async function save(list, id, changes) {
    try {
      const r = await App.api('PATCH', '/api/map/' + list + '/' + id, changes);
      if (!M) return null;
      const item = M.data[list].find((x) => x.id === id);
      if (!item) return null;
      if (Object.keys(changes).some((k) => !(k in r.item))) App.toast('That wasn’t kept: the app that’s running is older than this page. Double-click “Start Writing Planning Tool” again, then change it once more.');
      for (const k of Object.keys(r.item)) if (!M.saveTimers.has(list + ':' + id + ':' + k)) item[k] = r.item[k];
      return item;
    } catch (e) {
      App.toast(e.message);
      await reload();
      return null;
    }
  }

  // Saves a field a moment after the last keystroke (key is list:id:field); read() gives the
  // value to send.
  function saveSoon(key, read) {
    const was = M.saveTimers.get(key);
    if (was) clearTimeout(was.timer);
    const [list, id, field] = key.split(':');
    const run = () => { if (M) M.saveTimers.delete(key); save(list, id, { [field]: read() }); };
    run.timer = setTimeout(run, 700);
    M.saveTimers.set(key, run);
  }
  function saveNow(key) {
    const run = M && M.saveTimers.get(key);
    if (run) { clearTimeout(run.timer); run(); }
  }

  async function reload() {
    try {
      const data = await App.api('GET', '/api/map');
      if (!M) return;
      // Shapes changed since they were inked are inked again.
      const was = new Map(M.data.shapes.map((x) => [x.id, x.changed]));
      for (const x of data.shapes) if (was.get(x.id) !== x.changed) M.cache.delete(x.id);
      M.worldCache.clear();
      M.seen = data.change || 0;
      M.data = data;
      M.pages = new Map(data.pages.map((pg) => [pg.id, pg]));
      M.worlds = new Map(data.worlds.map((w) => [w.id, w]));
      if (!M.worlds.has(M.world)) setWorld(HOME_ID);
      if (M.sel && M.sel.list !== 'own' && !M.data[M.sel.list].some((x) => x.id === M.sel.id)) M.sel = null;
      if (M.fix && !shapeById(M.fix.id)) endFix();
      if (M.sky && M.sky.sel && !M.data.constellations.some((x) => x.id === M.sky.sel)) M.sky.sel = null;
      findYears();
      redraw('world', 'sel', 'pins', 'side', 'time');
    } catch (e) {
      App.toast(e.message);
    }
  }

  // Changes made elsewhere (in another window, or by Claude through the connector) show as they
  // happen: every two seconds while the map is on screen, it asks the server what changed since
  // it last looked, and loads the map again if anything did. What Claude did is said at the
  // bottom of the map.
  async function checkChanges() {
    const m = M;
    if (!m || m.checking || document.hidden) return;
    m.checking = true;
    try {
      const r = await App.api('GET', '/api/map/changes?since=' + m.seen);
      if (M !== m) return;
      // (a number lower than last time: the server was started again, and the map may have changed)
      const theirs = r.n < m.seen ? [{ by: 'app', note: '' }] : r.changes.filter((c) => c.tab !== App.tab);
      if (!theirs.length) { m.seen = r.n; return; }
      if (busy()) return; // in the middle of something: look again in a moment
      await reload();
      if (M !== m) return;
      const said = theirs.filter((c) => c.by === 'claude' && c.note).map((c) => c.note);
      if (said.length) showToast('Claude ' + said[said.length - 1] + (said.length > 1 ? ' (and made ' + (said.length === 2 ? 'one more change' : said.length - 1 + ' more changes') + ')' : '') + '.');
    } catch {
      /* the server isn't answering: look again in a moment */
    } finally {
      m.checking = false;
    }
  }
  // Whether you're in the middle of something a fresh map would get in the way of: typing in a
  // box beside the map, sketching, or dragging.
  function busy() {
    const a = document.activeElement;
    const typing = !!a && !!a.closest && !!a.closest('.atlas') && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && /^(text|search|number|url)$/.test(a.type)));
    return typing || !!M.ptr || !!M.pending;
  }

  function describe(list, item) {
    if (list === 'worlds') return worldName(item);
    if (list === 'constellations') return item.name && item.name !== 'Unnamed stars' ? item.name : 'the stars you drew';
    if (list === 'shapes') return hasOwnName(item) || (item.page && M.pages.has(item.page)) ? nameOf(item) : 'the ' + K[item.kind].name.toLowerCase();
    if (list === 'pins') { const pg = M.pages.get(item.page); return pg ? 'the pin for ' + pg.title : 'the pin'; }
    return 'the note';
  }

  async function eraseItem(list, id) {
    const item = M.data[list].find((x) => x.id === id);
    if (!item) return;
    const fromSide = M.el.side.contains(document.activeElement) || M.el.townLayer.contains(document.activeElement);
    try {
      const r = await App.api('DELETE', '/api/map/' + list + '/' + id);
      if (!M) return;
      forget(r.removed);
      if (fromSide) M.el.svg.focus({ preventScroll: true });
      let more = list === 'shapes' && r.removed.shapes.length > 1 ? ' and its street map' : '';
      if (list === 'worlds') {
        const moons = r.removed.worlds.length - 1, drawn = ['shapes', 'pins', 'notes', 'constellations'].reduce((n, k) => n + r.removed[k].length, 0);
        more = (moons ? (moons === 1 ? ' and its moon' : ' and its ' + moons + ' moons') : '') + (drawn ? ', with all that was on ' + (moons ? 'them' : 'it') : '');
      }
      showToast('Erased ' + describe(list, item) + more + '.', async () => {
        try {
          const back = await App.api('POST', '/api/map/restore', r.removed);
          if (!M) return;
          for (const k of MAP_LISTS) M.data[k].push(...(back[k] || []));
          M.worlds = new Map(M.data.worlds.map((w) => [w.id, w]));
          M.worldCache.clear();
          findYears();
          if (list === 'constellations' && M.sky && back[list].some((x) => x.id === id)) M.sky.sel = id;
          else if (list !== 'worlds' && back[list].some((x) => x.id === id) && (back[list].find((x) => x.id === id).world || HOME_ID) === M.world) select(list, id);
          redraw('world', 'pins', 'side', 'time');
        } catch (e) {
          App.toast(e.message);
        }
      });
    } catch (e) {
      App.toast(e.message);
    }
  }

  function forget(removed) {
    for (const k of MAP_LISTS) {
      const gone = new Set((removed[k] || []).map((x) => x.id));
      if (!gone.size) continue;
      M.data[k] = M.data[k].filter((x) => !gone.has(x.id));
      if (M.sel && M.sel.list === k && gone.has(M.sel.id)) M.sel = null;
      if (k === 'constellations' && M.sky && gone.has(M.sky.sel)) M.sky.sel = null;
    }
    M.worlds = new Map(M.data.worlds.map((w) => [w.id, w]));
    M.worldCache.clear();
    if (!M.worlds.has(M.world)) {
      // The world in view is gone: back to its planet (for a moon), or home.
      const was = (removed.worlds || []).find((w) => w.id === M.world), to = was && was.parent && M.worlds.has(was.parent) ? was.parent : HOME_ID;
      if (M.flight) M.flight = null;
      setWorld(to, Object.assign({}, M.cams[to] || A.HOME, { z: Math.min(M.cam.z, fitZ(to)) }));
    }
    findYears();
    redraw('world', 'sel', 'pins', 'side', 'time');
  }

  // The note at the bottom of the map, with an Undo button for a few seconds.
  function showToast(text, undo) {
    const t = M.el.toast;
    fill(t, h('span', null, text), undo ? h('button', { type: 'button', onclick: () => { hideToast(); M.el.svg.focus({ preventScroll: true }); undo(); } }, 'Undo') : null);
    t.hidden = false;
    clearTimeout(M.toastTimer);
    M.toastTimer = setTimeout(hideToast, M.fix ? 45000 : 10000); // (longer while a line's being put right: it takes a look to tell)
    drawHint();
  }
  function hideToast() {
    if (!M) return;
    M.el.toast.hidden = true;
    drawHint();
  }

  /* ---------- Years ---------- */

  // The years the strip covers: the wiki's timelines, the pins, and the shapes' first and last
  // years (and the year after a last one, to see what's left of it).
  function findYears() {
    const ys = [];
    if (M.data.years) ys.push(M.data.years[0], M.data.years[1]);
    for (const q of M.data.pins) if (q.year != null) ys.push(q.year);
    for (const sh of M.data.shapes) for (const x of [sh].concat(sh.mods || [])) { if (x.from != null) ys.push(x.from); if (x.until != null) ys.push(x.until + 1); }
    if (!ys.length) { M.span = null; M.year = null; return; }
    let lo = Math.min(...ys), hi = Math.max(...ys);
    if (lo === hi) { lo -= 1; hi += 1; }
    M.span = [lo, hi];
    const kept = keep.get(localStorage, 'wpt-map-year', null);
    const want = M.year != null ? M.year : Number.isInteger(kept) ? kept : hi;
    M.year = L.clamp(want, lo, hi);
    if (!M.playing) M.yearF = M.year;
  }

  function setYear(y) {
    if (!M.span || !Number.isFinite(y)) return;
    const next = L.clamp(Math.round(y), M.span[0], M.span[1]);
    keep.set(localStorage, 'wpt-map-year', next);
    if (!M.playing) M.yearF = next;
    if (next === M.year) return;
    M.year = next;
    redraw('world', 'sel', 'pins', 'side', 'time');
  }

  // Plays the years from the first. A year where someone sets out for their next place goes
  // by slowly enough to watch them travel; the others go by quickly.
  function play() {
    if (M.playing) { stopPlay(); return; }
    const [lo, hi] = M.span, base = L.clamp(20000 / (hi - lo + 1), 140, 1600), busy = travelYears();
    setYear(lo);
    M.yearF = lo;
    let last = performance.now();
    const step = (now) => {
      if (!M || !M.playing) return;
      const ms = busy.has(Math.floor(M.yearF)) ? Math.max(1300, base) : base;
      M.yearF += Math.min(100, Math.max(0, now - last)) / ms;
      last = now;
      if (M.yearF >= hi) {
        M.playing = 0;
        M.yearF = hi;
        setYear(hi);
        redraw('time', 'pins');
        return;
      }
      if (Math.floor(M.yearF) !== M.year) setYear(Math.floor(M.yearF));
      redraw('pins');
      M.playing = requestAnimationFrame(step);
    };
    M.playing = requestAnimationFrame(step);
    redraw('time');
  }
  function stopPlay() {
    cancelAnimationFrame(M.playing);
    M.playing = 0;
    M.yearF = M.year;
    redraw('time', 'pins');
  }
  // The years in which someone on this world sets out for their next place on it.
  function travelYears() {
    const out = new Set();
    for (const stops of personStops().values()) {
      for (let i = 1; i < stops.length; i++) if (stops[i].year != null && onWorld(stops[i - 1]) && onWorld(stops[i])) out.add(stops[i].year - 1);
    }
    return out;
  }

  // The strip under the map: the year, a slider through the years, the events pinned on the
  // map, and the books by the years they cover. It's built again only when those change, so a
  // drag on the slider isn't interrupted.
  function drawTime() {
    const el = M.el.time;
    if (!M.span) {
      if (M.tk !== 'none') {
        M.tk = 'none';
        M.tEl = null;
        el.replaceChildren(h('div', { class: 'at-now' }, h('div', { class: 'small' }, 'World time')),
          h('p', { class: 'small at-empty' }, 'No years yet. Give years to the timelines on your wiki pages, to your pins or to the shapes here, and you can move through them: the map shows each year as it was.'));
      }
      return;
    }
    const [lo, hi] = M.span, span = Math.max(1, hi - lo), pos = (v) => (v - lo) / span * 100;
    const books = M.data.books.filter((b) => b.years);
    const evs = M.data.pins.map((q) => ({ y: pinYear(q), page: M.pages.get(q.page) }))
      .filter((x) => x.page && x.page.category === 'events' && x.y != null).sort((a, b) => a.y - b.y);
    const key = JSON.stringify([lo, hi, books.map((b) => [b.id, b.title, b.number, b.years]), evs.map((x) => [x.y, x.page.title])]);
    if (M.tk !== key) {
      M.tk = key;
      const t = M.tEl = { ticks: [], bars: [] };
      t.year = h('div', { class: 'at-year' });
      t.book = h('div', { class: 'small' });
      t.slider = h('input', { type: 'range', min: String(lo), max: String(hi), step: '1', 'aria-label': 'World year', oninput: (e) => setYear(Number(e.target.value)) });
      let last = -100;
      for (const x of evs) {
        const at = pos(x.y);
        if (at - last < 16 || at < 6 || at > 94) continue;
        last = at;
        const tick = h('span', { class: 'at-tick', style: 'left:' + L.f2(at) + '%' }, x.y + ', ' + x.page.title);
        tick.dataset.year = x.y;
        t.ticks.push(tick);
      }
      // Books side by side, or one above another where their years overlap.
      const lanes = [];
      for (const b of books) {
        const a = pos(b.years[0]), w = Math.max(1.5, pos(b.years[1]) - a);
        let lane = lanes.findIndex((end) => end <= a);
        if (lane < 0) { lane = lanes.length; lanes.push(0); }
        lanes[lane] = a + w + 0.5;
        const label = App.bookName(b) + ', ' + b.years[0] + (b.years[1] !== b.years[0] ? ' to ' + b.years[1] : '');
        const bar = h('a', { class: 'at-book', href: '#/book/' + b.id, title: label, style: 'left:' + L.f2(a) + '%;width:' + L.f2(Math.min(w, 100 - a)) + '%;top:' + lane * 30 + 'px' }, label);
        bar.dataset.lo = b.years[0];
        bar.dataset.hi = b.years[1];
        t.bars.push(bar);
      }
      t.play = h('button', { type: 'button', class: 'btn btn-p at-play', onclick: play });
      el.replaceChildren(
        h('div', { class: 'at-now' }, h('div', { class: 'small' }, 'World time'), t.year, t.book),
        h('div', { class: 'at-track' }, t.slider,
          h('div', { class: 'at-ticks' }, h('span', { style: 'left:0' }, String(lo)), t.ticks, h('span', { class: 'at-end' }, String(hi))),
          t.bars.length ? h('div', { class: 'at-books', style: 'height:' + (lanes.length * 30) + 'px' }, t.bars) : null),
        t.play);
    }
    const t = M.tEl, y = M.year;
    t.year.textContent = String(y);
    if (Number(t.slider.value) !== y) t.slider.value = String(y);
    t.slider.setAttribute('aria-valuetext', String(y));
    const now = books.find((b) => y >= b.years[0] && y <= b.years[1]);
    const prev = books.filter((b) => b.years[1] < y).pop(), next = books.find((b) => b.years[0] > y);
    t.book.textContent = now ? App.bookName(now) : prev && next ? 'Between ' + App.bookName(prev) + ' and ' + App.bookName(next)
      : next ? 'Before ' + App.bookName(next) : prev ? 'After ' + App.bookName(prev) : '';
    t.book.classList.toggle('is-gilt', !!now);
    t.ticks.forEach((x) => x.classList.toggle('is-now', Number(x.dataset.year) === y));
    t.bars.forEach((b) => b.classList.toggle('is-now', y >= Number(b.dataset.lo) && y <= Number(b.dataset.hi)));
    t.play.textContent = M.playing ? 'Stop' : 'Play ' + lo + ' to ' + hi;
  }

  /* ---------- Beside the map ---------- */

  // Draws the side panel again, keeping the focus where it was (by data-focus).
  function drawSide() {
    const active = document.activeElement;
    const key = active && M.el.side.contains(active) ? active.getAttribute('data-focus') : null;
    const range = key && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
    M.el.people.hidden = M.mode === 'sky';
    M.el.index.setAttribute('aria-label', M.mode === 'sky' ? 'The constellations' : M.mode === 'space' ? 'The worlds' : 'Everything on the map');
    if (M.mode === 'sky') drawSkySide();
    else if (M.mode === 'space') drawSpaceSide();
    else {
      drawLayers();
      drawCard();
      drawPeople();
      drawIndex();
    }
    // On a wide screen the side panel scrolls: bring a new selection's card into it.
    const side = M.el.side;
    if (M.showCard && side.scrollHeight > side.clientHeight + 1) {
      const sr = side.getBoundingClientRect(), cr = M.el.card.getBoundingClientRect();
      if (cr.top < sr.top || cr.top > sr.bottom - 120) side.scrollTop += cr.top - sr.top - 12;
    }
    M.showCard = false;
    if (!key) return;
    const again = M.el.side.querySelector('[data-focus="' + key + '"]');
    if (!again) return;
    again.focus({ preventScroll: true });
    if (range) try { again.setSelectionRange(range[0], range[1]); } catch { /* not a text field */ }
  }

  function drawLayers() {
    const sc = M.data.scan, home = M.world === HOME_ID;
    fill(M.el.layers,
      h('h2', { id: 'layers-h', class: 'h2' }, 'Layers'),
      LAYERS.map(([id, label]) => h('label', { class: 'layer' },
        h('input', { type: 'checkbox', checked: !!M.layers[id], 'data-focus': 'layer-' + id, onchange: () => {
          if (id === 'under') return setUnder(!M.layers.under);
          M.layers[id] = !M.layers[id];
          keep.set(localStorage, 'wpt-map-layers', M.layers);
          redraw('pins');
        } }), label)),
      home ? h('div', { class: 'scan-row' }, sc ? [
        h('label', { class: 'scan-op' }, 'The scan you’re tracing, faded', h('input', {
          type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(sc.opacity * 100)), 'data-focus': 'scan-op',
          oninput: (e) => { sc.opacity = Number(e.target.value) / 100; drawScan(); },
          onchange: (e) => saveScan(Number(e.target.value) / 100)
        })),
        h('button', { type: 'button', class: 'btn btn-s', 'data-focus': 'scan-new', onclick: pickScan }, 'Another scan'),
        h('button', { type: 'button', class: 'btn btn-s', 'data-focus': 'scan-off', onclick: removeScan }, 'Take it away')
      ] : [
        h('span', null, 'Base map: sketched here'),
        h('button', { type: 'button', class: 'btn btn-s', 'data-focus': 'scan-new', title: 'Put a picture of a map under this one, to draw over', onclick: pickScan }, 'Trace over a scan')
      ]) : null,
      mapActs());
  }

  // What can be done with the whole map.
  function mapActs() {
    const mine = M.data.shapes.filter(onWorld), drafts = mine.filter((x) => !x.canon).length;
    if (!mine.length) return null;
    return h('div', { class: 'map-acts' },
      h('button', { type: 'button', class: 'btn btn-s', 'data-focus': 'canon-many', title: 'Make everything on this map canon at once, or as much of it as you like', onclick: () => openCanon() }, 'Make canon…'),
      h('button', { type: 'button', class: 'btn btn-s', 'data-focus': 'picture', title: 'Save this map, or a city, a town or a country on it, as a PNG or a PDF', onclick: openPicture }, 'Save a picture…'),
      h('p', { class: 'small' }, drafts ? drafts.toLocaleString() + (drafts === 1 ? ' draft' : ' drafts') + ' on this map' : 'Everything on this map is canon'));
  }

  function pickScan() {
    const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif' });
    input.addEventListener('change', () => { if (input.files[0]) uploadScan(input.files[0]); });
    input.click();
  }

  async function uploadScan(file) {
    try {
      const url = URL.createObjectURL(file);
      const size = await new Promise((ok, no) => {
        const img = new Image();
        img.onload = () => ok([img.naturalWidth, img.naturalHeight]);
        img.onerror = () => no(new Error('That file isn’t a picture this browser can open (a PNG, JPEG, WebP, GIF or AVIF).'));
        img.src = url;
      }).finally(() => URL.revokeObjectURL(url));
      const r = await App.api('PUT', '/api/map/scan?w=' + size[0] + '&h=' + size[1], file, file.type || 'application/octet-stream');
      if (!M) return;
      M.data.scan = r.scan;
      drawScan();
      redraw('side');
      App.toast('The scan is under the map. Sketch over it, then fade it with the slider under Layers.', 7000);
    } catch (e) {
      App.toast(e.message);
    }
  }

  async function saveScan(opacity) {
    try {
      const r = await App.api('PATCH', '/api/map/scan', { opacity });
      if (M) M.data.scan = r.scan;
    } catch (e) {
      App.toast(e.message);
    }
  }

  async function removeScan() {
    try {
      await App.api('DELETE', '/api/map/scan');
      if (!M) return;
      M.data.scan = null;
      drawScan();
      redraw('side');
      App.toast('The scan is off the map. A copy is kept in the library’s history\\map folder.', 6000);
    } catch (e) {
      App.toast(e.message);
    }
  }

  function drawCard() {
    const card = M.el.card, own = M.sel && M.sel.list === 'own' ? ownBy(M.sel.id) : null;
    if (own && own.sh) M.sel = { list: 'shapes', id: own.sh.id }; // (named since)
    else if (own) return card.replaceChildren(...ownCard(own));
    const sel = M.sel, item = sel && sel.list !== 'own' ? M.data[sel.list].find((x) => x.id === sel.id) : null;
    if (!item) {
      card.replaceChildren(
        h('h2', { id: 'sel-h', class: 'h2' }, 'Sketch, then say what it is'),
        h('p', { class: 'small' }, 'Pick the pencil and draw. Close the loop for an area, leave it open for a line. The map inks it for you: trees for a forest, a ragged shore for land, streets for a town. The same sketch always gives the same map, until you ask for another version.'),
        h('p', { class: 'small sel-more' }, 'Zoom into a town (or double-click it) to draw on its street map. The pin puts people, events and places from the wiki on the map, and the strip under the map moves through the years.'));
      return;
    }
    if (sel.list === 'shapes') card.replaceChildren(...shapeCard(item));
    else if (sel.list === 'pins') card.replaceChildren(...pinCard(item));
    else card.replaceChildren(...noteCard(item));
  }

  // What else was where you clicked: what this lies in, or on, or under.
  function alsoHere(but) {
    const also = (M.others || []).filter((x) => x.list === 'shapes' && x.id !== but).map((x) => shapeById(x.id)).filter(Boolean).slice(0, 6);
    return also.length ? h('p', { class: 'sel-also' }, h('span', { class: 'muted' }, 'Also here:'), also.map((o, i) => h('button', {
      type: 'button', class: 'linkish', 'data-focus': 'also-' + i, onclick: () => select('shapes', o.id, M.others)
    }, nameOf(o), hasOwnName(o) ? h('span', { class: 'muted' }, ' (' + K[o.kind].name.toLowerCase() + ')') : null))) : null;
  }
  // The card of one of a town's own buildings: naming it, or saying anything else of it, makes it yours.
  function ownCard(b) {
    const what = buildingName(b), name = h('input', {
      class: 'field', type: 'text', maxlength: '120', placeholder: 'Give it a name', value: M.sel.typed || '', 'data-focus': 'name',
      oninput: (e) => { M.sel.typed = e.target.value; M.el.card.querySelector('#sel-h').textContent = e.target.value.trim() || what; },
      onchange: (e) => { if (e.target.value.trim()) keepOwn(b, { name: e.target.value.trim() }); }
    });
    return [
      h('div', { class: 'sel-head' }, h('h2', { id: 'sel-h' }, M.sel.typed && M.sel.typed.trim() || what)),
      h('p', { class: 'sel-kind' }, 'One of the buildings the map gave ' + nameOf(shapeById(b.tw.id)) + '.'),
      alsoHere(), h('label', { class: 'sel-field' }, 'Name', name),
      h('p', { class: 'small' }, 'Naming it moves nothing: the streets stay as they are.'),
      whatPicks(b, null), roomFields(b), lookIn(b)
    ].filter(Boolean);
  }
  // What a building is: for a house, who works there, too. One of the town's own that's to be another kind of building is built anew in its place, as one you drew.
  function whatPicks(b, sh) {
    const house = b.type === 'house', front = house ? (In.layout(asBuilt(b)).get(0) || []).find((o) => In.TRADES.includes(o.kind)) : null, trade = front ? front.kind : 'home';
    const list = (house ? [['home', 'A home']].concat(In.TRADES.map((id) => [id, In.ROOMS[id].name])).map(([id, name]) => ['trade:' + id, name]) : []).concat(Object.keys(A.BUILDINGS).filter((id) => id !== 'house' || !house).map((id) => [id, A.BUILDINGS[id].name]));
    const pick = async (id) => {
      if (id.startsWith('trade:')) return keepOwn(b, { trade: id.slice(6) });
      if (id === b.type) return;
      if (sh && !b.given) { await save('shapes', sh.id, { mark: id }); return redraw('world', 'side'); }
      const pts = A.round(L.rect(b.at, b.w, b.d, b.ang));
      if (sh) return remakeAs(sh, 'building', { gen: null, mark: id, trade: null, rooms: null, pts });
      return keepOwn(b, { gen: null, mark: id });
    };
    return pickList('mark', 'What it is', [buildingIcon(b.type), h('span', null, house ? (front ? In.ROOMS[trade].name : 'A home') : A.BUILDINGS[b.type].name)], picks('building', list, house ? 'trade:' + trade : b.type, pick, (id) => buildingIcon(id.startsWith('trade:') ? 'house' : id)));
  }
  // The names of the rooms on the floor you're looking at, each yours to change.
  function roomFields(b) {
    const floor = M.layers.under ? -1 : M.floor, I = In.inside(asBuilt(b), floor);
    if (!I) return null;
    return h('details', { class: 'sel-ground sel-rooms', open: M.open.has('rooms'), ontoggle: (e) => { if (M) M.open[e.currentTarget.open ? 'add' : 'delete']('rooms'); } },
      h('summary', { 'data-focus': 'rooms-open' }, h('span', { class: 'muted' }, 'Its rooms'), h('span', null, In.FLOORS[floor])),
      I.rooms.map((r) => h('input', {
        class: 'field', type: 'text', maxlength: '80', placeholder: r.name, 'aria-label': r.name + ', its name', value: (b.sh && b.sh.rooms && b.sh.rooms[r.key]) || '', 'data-focus': 'room-' + r.key,
        onchange: (e) => { const rooms = Object.assign({}, b.sh && b.sh.rooms), to = e.target.value.trim(); if (to) rooms[r.key] = to; else delete rooms[r.key]; keepOwn(b, { rooms: Object.keys(rooms).length ? rooms : null }); }
      })));
  }
  const isInside = (b) => !!M.inNow.here && M.inNow.here.key === b.key;
  const lookIn = (b) => h('button', { type: 'button', class: 'btn btn-p sel-zoom', 'data-look-in': b.key, 'data-focus': 'look-in', onclick: () => (isInside(b) ? flyTown(b.tw.id) : flyInto(b)) }, isInside(b) ? 'Back to the street map' : 'Look inside');

  function shapeCard(sh) {
    const built = builtAs(sh), given = A.isGiven(sh);
    const page = sh.page && M.pages.get(sh.page);
    const town = sh.town ? shapeById(sh.town) : null;
    const state = A.alive(sh, M.year);
    const land = sh.kind === 'land' && sh.level === 'world', grewWith = sh.gen && sh.gen !== 'world' && sh.gen !== 'poles' ? shapeById(sh.gen) : null;
    const claude = sh.by === 'claude', mark = sh.kind === 'landmark' ? A.landmarkOf(sh).mark : null, stands = sh.kind === 'building' ? A.buildingOf(sh) : null, setMark = (id) => save('shapes', sh.id, { mark: id }).then(() => redraw('world', 'side'));
    const how = given ? ', one of the buildings the map gave ' + nameOf(town) : grewWith ? ', grown with ' + nameOf(grewWith) : sh.gen ? (claude ? ', grown by the map for Claude' : ', grown by the map')
      : sh.sketch ? (claude ? ', grown from Claude’s sketch' : ', grown from your sketch') : claude ? ', drawn by Claude' : '';
    const out = [
      h('div', { class: 'sel-head' }, h('h2', { id: 'sel-h' }, nameOf(sh)), h('span', { class: 'chip ' + (sh.canon ? 'c-canon' : 'c-draft') }, sh.canon ? 'Canon' : 'Draft')),
      h('p', { class: 'sel-kind' }, (mark && mark !== 'other' ? A.MARKS[mark].name + ', a landmark' : stands && stands !== 'other' ? A.BUILDINGS[stands].name : K[sh.kind].name) + how + (town && !given ? ', on the street map of ' + nameOf(town) : '') +
        (state === 'ruin' ? '. In ruins in ' + M.year : state === 'no' ? '. Not on the map in ' + M.year : ''))
    ];
    const also = alsoHere(sh.id);
    if (also) out.push(also);
    if (page) {
      out.push(h('p', { class: 'sel-named' }, 'Named by its wiki page. To rename it, rename ', h('a', { href: '#/wiki/page/' + page.id }, page.title), '.'));
    } else {
      const key = 'shapes:' + sh.id + ':name';
      out.push(h('label', { class: 'sel-field' }, 'Name', h('input', {
        class: 'field', type: 'text', value: sh.name, maxlength: '120', 'data-focus': 'name',
        oninput: (e) => {
          const input = e.target;
          if (!input.value.trim()) return;
          sh.name = input.value;
          const head = M.el.card.querySelector('#sel-h');
          if (head) head.textContent = input.value.trim();
          redraw('world');
          saveSoon(key, () => input.value.trim() || sh.name);
        },
        onchange: () => saveNow(key),
        onkeydown: (e) => { if (e.key === 'Enter') { saveNow(key); redraw('side'); } }
      })));
    }
    if (K[sh.kind].amount) {
      out.push(h('label', { class: 'sel-field' }, K[sh.kind].amount, h('input', {
        type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(A.amountOf(sh) * 100)), 'data-focus': 'amount',
        oninput: (e) => { sh.amount = Number(e.target.value) / 100; redraw('world', 'sel'); },
        onchange: (e) => save('shapes', sh.id, { amount: Number(e.target.value) / 100 })
      })));
    }
    if (A.isTown(sh) && state !== 'no') out.push(sizeSlider(sh), peopleBlock(sh), modsBlock(sh));
    if (sh.level === 'world' && A.GROUNDED.includes(sh.kind)) {
      const said = A.groundNamed(sh.name), set = (id) => save('shapes', sh.id, { terrain: id }).then(() => redraw('world', 'side'));
      const auto = sh.kind === 'terrain' ? null : said ? A.GROUNDS[said].name.toLowerCase() + ', from its name' : sh.kind === 'forest' || sh.kind === 'marsh' ? 'what grows there' : 'from the climate there';
      out.push(pickList('ground', 'Ground', [swatch(sh.terrain || said), h('span', null, sh.terrain ? A.GROUNDS[sh.terrain].name : said ? A.GROUNDS[said].name : 'Automatic')], groundPicks(sh.terrain || null, set, auto)));
    }
    if (sh.kind === 'forest') {
      const said = A.treeNamed(sh.name), wood = M.W && woodsOf(M.world, M.W).get(sh.id), mix = wood ? A.mixOf(wood) : [], named = (id) => A.TREES[id].name, now = sh.trees || said;
      const most = mix.length ? mix.filter(([, m], i) => !i || m > 0.2).slice(0, 2).map(([id]) => named(id).toLowerCase()).join(' and ') : '';
      out.push(pickList('trees', 'Trees', [treeIcon(now || (mix[0] || ['beech'])[0]), h('span', null, now ? named(now) : 'Automatic', !now && most ? h('span', { class: 'muted' }, ' (' + most + ')') : null)],
        treePicks(sh.trees || null, (id) => save('shapes', sh.id, { trees: id }).then(() => redraw('world', 'side')), said ? named(said).toLowerCase() + ', from its name' : 'what grows there')));
    }
    if (sh.kind === 'country') {
      const g = M.W && M.W.countries.find((x) => x.sh.id === sh.id), now = sh.tint || (g && g.tint), set = (id) => save('shapes', sh.id, { tint: id }).then(() => redraw('world', 'side'));
      out.push(pickList('tint', 'Colour', [now ? swatch(now, 'c') : null, h('span', null, sh.tint ? A.TINTS[sh.tint] : 'Automatic')], picks('tint', Object.entries(A.TINTS), sh.tint || null, set, (id) => swatch(id, 'c'), 'unlike its neighbours’')));
    }
    if (mark) out.push(pickList('mark', 'What it is', [markIcon(mark), h('span', null, A.MARKS[mark].name)], markPicks(mark, setMark)));
    if (built) out.push(whatPicks(built, sh), roomFields(built));
    else if (stands && !given) out.push(pickList('mark', 'What it is', [buildingIcon(stands), h('span', null, A.BUILDINGS[stands].name)], buildingPicks(stands, setMark)));
    else if (given) out.push(h('p', { class: 'small' }, 'The town’s been laid out again since, and nothing stands here now.'));
    const tw = A.isTown(sh) && M.W ? M.W.towns.find((x) => x.id === sh.id) : null, asCity = sh.kind === 'region' && sh.closed && Math.abs(L.area(sh.pts)) < 5000;
    if (tw) {
      const now = A.heartIn(tw), named = (id) => (id === 'square' ? 'Open square' : A.BUILDINGS[id].name), left = A.heartIn(Object.assign({}, tw, { sh: Object.assign({}, sh, { mark: null }) }));
      out.push(pickList('heart', 'In the middle', [buildingIcon(now), h('span', null, named(now))], buildingPicks(sh.mark || null, setMark, named(left).toLowerCase())));
      if (M.layers.under) {
        const likely = A.drained(Object.assign({}, tw, { sh: Object.assign({}, sh, { sewers: null }) }));
        out.push(h('label', { class: 'sel-field' }, 'Sewers', h('select', {
          class: 'field', 'data-focus': 'sewers', onchange: (e) => save('shapes', sh.id, { sewers: { yes: true, no: false }[e.target.value] ?? null }).then(() => redraw('world', 'side'))
        }, [['', (likely ? 'Yes' : 'None') + ', for its size'], ['yes', 'Yes'], ['no', 'None']].map(([v, text]) => h('option', { value: v, selected: v === (sh.sewers == null ? '' : sh.sewers ? 'yes' : 'no') }, text)))));
      }
    }
    out.push(h('div', { class: 'row sel-actions' },
      tw && !tw.ring ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'to-city', title: 'Grow it into a city that fills an outline, as big as you like', onclick: () => remakeTown(sh, A.remade(M.W, tw, 'city'), Said(sh) + ' grew into a city.')
      }, 'Make it a city') : tw ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'to-town', title: 'A small round town, where the middle of it is', onclick: () => remakeTown(sh, A.remade(M.W, tw, 'town'), Said(sh) + ' is a town now.')
      }, 'Make it a town') : asCity ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'to-city', title: 'Build a city that fills it', onclick: () => { const pts = outlineOf(sh); makeCity(pts, townsIn(pts)[0], sh); }
      }, 'Make it a city') : null,
      sh.kind === 'region' ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'to-country', title: 'A country is who rules the land: its border and its colour lie over the ground', onclick: () => remakeAs(sh, 'country')
      }, 'Make it a country') : sh.kind === 'country' ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'to-region', title: 'A region is a stretch of land, whoever rules it', onclick: () => remakeAs(sh, 'region')
      }, 'Make it a region') : null,
      // (a town with a street map drawn on it stays a town)
      tw && !tw.ring && !M.data.shapes.some((x) => x.town === sh.id) ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'to-landmark', title: 'A place with a picture and a name, and no streets', onclick: () => remakeAs(sh, 'landmark', { amount: 0.5 })
      }, 'Make it a landmark') : mark && sh.level === 'world' ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'to-town', title: 'A small round town, with streets of its own', onclick: () => remakeAs(sh, 'town', { amount: 0.5, pts: A.ringAt(A.landmarkOf(sh).c, 4) })
      }, 'Make it a town') : null,
      // (a small district, and one that has a building's name, could be that building)
      sh.kind === 'square' || (sh.kind === 'district' && (Math.abs(L.area(sh.pts)) < 60 || A.buildingNamed(sh.name))) ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'to-building', title: 'One great building, drawn from above', onclick: () => remakeAs(sh, 'building')
      }, 'Make it a building') : given && !built ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'to-built', title: 'As one you drew, and the houses round it make way', onclick: () => remakeAs(sh, 'building', { gen: null })
      }, 'Build it here') : stands && !given ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'to-district', title: 'A part of the town, with streets and houses of its own', onclick: () => remakeAs(sh, 'district')
      }, 'Make it a district') : null,
      land && !sh.gen && !sh.sketch ? h('button', {
        type: 'button', class: 'btn btn-p', 'data-focus': 'grow-land', title: 'Grow a real coast from your sketch, with islands off it, and rivers, lakes, mountains and forests on it', onclick: () => growLand(sh, false)
      }, 'Make it realistic') : null,
      A.EDGES[sh.kind] && state !== 'no' && !given ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'fix', title: 'Draw a part of it again, and the rest stays as it is', onclick: () => (M.fix ? endFix() : startFix(sh))
      }, M.fix ? 'Done redrawing' : fixLabel(sh)) : null,
      REROLL.has(sh.kind) ? h('button', { type: 'button', class: 'btn', 'data-focus': 'reroll', onclick: () => (land && sh.sketch ? growLand(sh, true) : reroll(sh)) }, 'Another version') : null,
      built ? h('button', { type: 'button', class: 'btn', 'data-focus': 'reroll', title: 'Other rooms, or the same with other things in them', onclick: () => save('shapes', sh.id, { ver: (sh.ver || 0) + 1 }).then(() => redraw('world', 'side')) }, 'Another inside') : null,
      land && sh.sketch ? h('button', { type: 'button', class: 'btn', 'data-focus': 'unsketch', onclick: () => ungrowLand(sh) }, claude ? 'Back to Claude’s sketch' : 'Back to my sketch') : null,
      h('button', { type: 'button', class: 'btn', 'data-focus': 'canon', onclick: () => save('shapes', sh.id, { canon: !sh.canon }).then(() => redraw('world', 'side')) }, sh.canon ? 'Make it a draft' : 'Make canon'),
      M.W && HOLDS.test(sh.kind) && heldBy(sh).some((x) => x.id !== sh.id && !x.canon) ? h('button', {
        type: 'button', class: 'btn', 'data-focus': 'canon-in', title: withAll(sh) + ', at once', onclick: () => openCanon(sh.id)
      }, 'Make all in it canon…') : null,
      h('button', { type: 'button', class: 'btn btn-red', onclick: () => eraseItem('shapes', sh.id) }, given ? 'Forget its name' : 'Erase')));
    if (built) out.push(lookIn(built));
    if (A.isTown(sh)) {
      out.push(h('button', {
        type: 'button', class: 'btn btn-p sel-zoom', 'data-zoom-town': sh.id, 'data-focus': 'zoom',
        onclick: () => (zoomedInto(sh.id) ? flyTo(A.HOME) : flyTown(sh.id))
      }, zoomLabel(sh.id)));
      const beside = tw ? [...new Set(tw.shared.map((x) => x.id))].map(shapeById).filter(Boolean).map(nameOf) : [];
      if (beside.length) out.push(h('p', { class: 'sel-who' }, 'Shares a wall with ' + beside.join(' and ') + '.'));
      const here = [];
      for (const [pageId, stops] of personStops()) {
        const at = whereIn(stops), place = at && onWorld(at) && A.placeAt(M.vis, at.at);
        if (place && place.id === sh.id) here.push(M.pages.get(pageId).title);
      }
      if (here.length) out.push(h('p', { class: 'sel-who' }, (M.year != null ? 'Here in ' + M.year + ': ' : 'Here: ') + here.join(', ')));
    }
    // Its years: a town after its last year is shown in ruins; anything else leaves the map.
    const yearField = (key, label) => h('label', { class: 'sel-year' }, label, h('input', {
      class: 'field', type: 'number', step: '1', value: sh[key] == null ? '' : String(sh[key]), 'data-focus': key,
      onchange: async (e) => {
        const v = yearIn(e.target);
        if (v === undefined) return badYear();
        if (await save('shapes', sh.id, { [key]: v })) { findYears(); redraw('world', 'sel', 'side', 'time'); }
      }
    }));
    out.push(h('div', { class: 'sel-years' }, yearField('from', 'First year'), yearField('until', 'Last year')),
      h('p', { class: 'small' }, A.isTown(sh) ? 'Empty for always. After its last year, a ' + sh.kind + ' is shown in ruins.' : given ? 'Empty for always. Outside its years it goes without its name.' : 'Empty for always. Outside its years it’s off the map.'));
    if (sh.kind !== 'pencil') out.push(wikiLink(sh, page));
    return out;
  }

  // A row on the card that opens into a list to pick from: what it is (key keeps it open while the
  // card is drawn again), what's picked now, and the picks.
  const pickList = (key, label, now, list) => h('details', { class: 'sel-ground', open: M.open.has(key), ontoggle: (e) => { if (M) M.open[e.currentTarget.open ? 'add' : 'delete'](key); } },
    h('summary', { 'data-focus': key + '-open' }, h('span', { class: 'muted' }, label), now), list);
  // Things to pick one of, each beside its picture. all: [[id, name]]; now is the one picked, and
  // auto, when it can be left to the map (null), what the map makes it. set names the list.
  function picks(set, all, now, pick, picture, auto) {
    const one = (id, name, more) => h('button', {
      type: 'button', class: 'ground' + (more ? ' is-auto' : ''), 'aria-pressed': now === id ? 'true' : 'false', 'data-focus': set + '-' + (id || 'auto'), onclick: () => pick(id)
    }, picture(id), h('span', null, name, more ? h('span', { class: 'muted' }, ' ' + more) : null));
    // (a soft hyphen, where a long name may be broken: Ware-houses, on the narrow card at the side)
    return h('div', { class: 'grounds' }, auto ? one(null, 'Automatic', '(' + auto + ')') : null, all.map(([id, name]) => one(id, name.replace(/([a-z]{3})(house|yard|maker|cary|age\b)/, '$1\u00ad$2'))));
  }
  // (a dot of a kind of ground's colour, or with set c, a country's)
  const swatch = (id, set) => h('span', { class: 'sw' + (id ? '' : ' sw-auto' + (set || '')), style: id ? 'background:var(--' + (set || 'g') + '-' + id + ')' : null, 'aria-hidden': 'true' });
  const groundPicks = (now, pick, auto) => picks('ground', Object.keys(A.GROUNDS).map((id) => [id, A.GROUNDS[id].name]), now, pick, (id) => swatch(id), auto);
  const treePicks = (now, pick, auto) => picks('trees', Object.keys(A.TREES).map((id) => [id, A.TREES[id].name]), now, pick, (id) => treeIcon(id || 'beech'), auto);
  const markPicks = (now, pick) => picks('mark', Object.keys(A.MARKS).map((id) => [id, A.MARKS[id].name]), now, pick, markIcon);
  // (auto: for the middle of a town, which can be left open too)
  const buildingPicks = (now, pick, auto) => picks('building', Object.keys(A.BUILDINGS).filter((id) => !auto || id !== 'other').map((id) => [id, A.BUILDINGS[id].name]).concat(auto ? [['square', 'Open square']] : []), now, pick, (id) => buildingIcon(id || auto && 'other'), auto);

  // The wiki page a shape is linked to, or ways to link one.
  function wikiLink(sh, page) {
    const Wk = window.Wiki;
    const relink = (changes) => save('shapes', sh.id, changes).then(() => redraw('world', 'side'));
    if (page) {
      return h('div', { class: 'sel-wiki' }, h('span', { class: 'small' }, 'Wiki page:'), h('a', { href: '#/wiki/page/' + page.id }, page.title),
        h('button', { type: 'button', class: 'btn btn-s', 'data-focus': 'unlink', title: 'It keeps the page’s title as its name', onclick: () => relink({ page: null, name: page.title }) }, 'Unlink'));
    }
    const own = hasOwnName(sh) ? Wk.norm(sh.name) : '';
    const same = own && M.data.pages.find((pg) => Wk.norm(pg.title) === own || (pg.aliases || []).some((a) => Wk.norm(a) === own));
    const startPage = async () => {
      try {
        const r = await App.api('POST', '/api/wiki', { title: sh.name, category: 'places', status: sh.canon ? 'canon' : 'draft' });
        if (!M) return;
        addPage(r.page);
        await relink({ page: r.page.id });
        App.toast('Started the wiki page “' + r.page.title + '”, linked to this ' + K[sh.kind].name.toLowerCase() + '.');
      } catch (e) {
        App.toast(e.message);
      }
    };
    const groups = Wk.CATEGORIES.map((c) => {
      const pages = M.data.pages.filter((pg) => pg.category === c.id);
      return pages.length ? h('optgroup', { label: c.name }, pages.map((pg) => h('option', { value: pg.id }, pg.title))) : null;
    });
    return h('div', { class: 'sel-wiki' },
      same ? h('button', { type: 'button', class: 'btn btn-s btn-gilt', 'data-focus': 'link-same', onclick: () => relink({ page: same.id }) }, 'Link to the wiki page “' + same.title + '”') : null,
      !same && own ? h('button', { type: 'button', class: 'btn btn-s', 'data-focus': 'start-page', onclick: startPage }, 'Start a wiki page for it') : null,
      M.data.pages.length ? h('select', { class: 'field', 'aria-label': 'Link it to a wiki page', 'data-focus': 'link', onchange: (e) => { if (e.target.value) relink({ page: e.target.value }); } },
        h('option', { value: '' }, 'Link it to a wiki page…'), groups) : null);
  }

  async function reroll(sh) {
    const was = sh.ver || 0;
    const item = await save('shapes', sh.id, { ver: was + 1 });
    if (!item) return;
    redraw('world', 'sel', 'side');
    showToast('Inked another version of ' + describe('shapes', item) + '.', async () => {
      if (await save('shapes', sh.id, { ver: was })) redraw('world', 'sel', 'side');
    });
  }

  /* ---------- Making many of them canon ---------- */

  // The sorts of thing on a map, to make canon a sort at a time.
  const SORTS = [
    ['land', 'Lands, mountains, rivers and forests', /^(land|mountains|lake|river|forest|marsh|terrain)$/],
    ['rule', 'Countries, regions and borders', /^(country|region|border)$/],
    ['place', 'Cities, towns and landmarks', /^(city|town|landmark)$/],
    ['road', 'Roads, tunnels, waterways and shipping lanes', /^(road|tunnel|waterway|shipping)$/],
    ['street', 'What’s on the street maps', null],
    ['pencil', 'What you left in pencil', /^pencil$/]
  ];
  const sortOf = (x) => (x.kind === 'pencil' ? 'pencil' : x.level === 'city' ? 'street' : (SORTS.find((s) => s[2] && s[2].test(x.kind)) || SORTS[0])[0]);
  // The kinds that have other things in them.
  const HOLDS = /^(land|country|region|city|town)$/;
  const heldBy = (sh) => A.holds(M.W, sh, M.data.shapes.filter(onWorld));
  const withAll = (sh) => nameOf(sh) + (sh.kind === 'town' ? ' and its street map' : ' and all that’s in it');

  // "Make canon…": everything on the map on show, or everything in one place on it (id), all at
  // once, but for the sorts of thing you leave out. It can make them drafts again too.
  function openCanon(id) {
    if (M.panel) closePanel();
    const off = new Set(['pencil']), picked = M.sel && M.sel.list === 'shapes' ? M.sel.id : null, here = M.here ? M.here.id : null;
    const places = [...new Set([id, here, picked])].filter((x) => x && shapeById(x) && HOLDS.test(shapeById(x).kind));
    let of = id || here || '';
    const el = h('section', { class: 'panel chooser canon-panel', 'aria-labelledby': 'cn-h' });
    const draw = (focus) => {
      const sh = of ? shapeById(of) : null, all = sh ? heldBy(sh) : M.data.shapes.filter(onWorld);
      const sorts = SORTS.map(([k, label]) => ({ k, label, list: all.filter((x) => sortOf(x) === k) })).filter((s) => s.list.length);
      const on = sorts.filter((s) => !off.has(s.k)).flatMap((s) => s.list), drafts = on.filter((x) => !x.canon), canon = on.filter((x) => x.canon);
      const was = focus || (el.contains(document.activeElement) ? document.activeElement.getAttribute('data-focus') : null);
      fill(el,
        h('h2', { id: 'cn-h' }, 'Make it canon'),
        h('p', { class: 'ch-note' }, 'Canon is settled: Claude can see it but can’t change or erase it, and growing a world leaves it as it is. You can still change it yourself.'),
        places.length ? h('label', { class: 'pin-field' }, 'What', h('select', { class: 'field', 'data-focus': 'canon-of', onchange: (e) => { of = e.target.value; draw(); } },
          [''].concat(places.filter(shapeById)).map((x) => h('option', { value: x, selected: x === of }, x ? withAll(shapeById(x)) : 'Everything on this map')))) : null,
        h('div', { class: 'canon-sorts' }, sorts.map(({ k, label, list }) => {
          const n = list.filter((x) => !x.canon).length;
          return h('label', { class: 'layer' }, h('input', { type: 'checkbox', checked: !off.has(k), 'data-focus': 'canon-' + k, onchange: (e) => { if (e.target.checked) off.delete(k); else off.add(k); draw(); } }),
            h('span', null, label), h('span', { class: 'canon-n' }, n ? n.toLocaleString() : 'canon'));
        })),
        h('div', { class: 'ch-more' },
          h('button', { type: 'button', class: 'btn btn-p', 'data-focus': 'canon-go', disabled: !drafts.length, onclick: () => makeCanon(drafts, true) },
            drafts.length > 1 ? 'Make ' + drafts.length.toLocaleString() + ' canon' : drafts.length ? 'Make it canon' : canon.length ? 'All canon' : 'Nothing ticked'),
          h('button', { type: 'button', class: 'btn', onclick: () => { closePanel(); M.el.svg.focus({ preventScroll: true }); } }, 'Close')),
        canon.length ? h('div', { class: 'canon-back' },
          h('p', { class: 'small' }, (canon.length === 1 ? 'One of these is' : canon.length.toLocaleString() + ' of these are') + ' canon already.'),
          h('button', { type: 'button', class: 'btn', 'data-focus': 'canon-undo', onclick: () => makeCanon(canon, false) }, canon.length === 1 ? 'Make it a draft again' : 'Make them drafts again')) : null);
      const again = was && el.querySelector('[data-focus="' + was + '"]:not(:disabled)');
      if (again) again.focus({ preventScroll: true });
    };
    draw();
    panelKeys(el);
    M.panel = { type: 'canon', el, fresh: () => draw() };
    M.el.box.append(el);
    drawPanels();
    const first = el.querySelector('[data-focus="canon-go"]:not(:disabled)') || el.querySelector('button');
    first.focus({ preventScroll: true });
  }

  // Makes these shapes canon, or drafts again, with a note that puts them back.
  async function makeCanon(list, canon) {
    const told = list.length === 1 ? Said(list[0]) + (canon ? ' is canon now.' : ' is a draft again.')
      : 'Made ' + list.length.toLocaleString() + (canon ? ' things canon.' : ' things drafts again.');
    const send = async (ids, to) => {
      const r = await App.api('POST', '/api/map/canon', { ids, canon: to });
      if (!M) return null;
      const by = new Map(r.items.map((x) => [x.id, x]));
      for (const x of M.data.shapes) if (by.has(x.id)) Object.assign(x, by.get(x.id));
      redraw('world', 'side');
      return r.items.map((x) => x.id);
    };
    try {
      const done = await send(list.map((x) => x.id), canon);
      if (!done) return;
      closePanel();
      M.el.svg.focus({ preventScroll: true });
      showToast(told, () => send(done, !canon).catch((e) => App.toast(e.message)));
    } catch (e) {
      App.toast(e.message);
    }
  }

  /* ---------- The map on paper: a picture of it, to print or to show someone ---------- */

  const SCREEN = 1155; // about how wide the map is on a screen, in pixels (what's drawn at each zoom, and how big, was made for that)
  // What a picture of the map can be of, besides all of it: [{ id, name, kind, bb }], by name.
  const placesOn = (W) => W.towns.concat([W.lands, W.countries, W.regions].flatMap((list) => list.filter((g) => hasOwnName(g.sh))))
    .map((g) => ({ id: g.sh.id, name: g.sh.name, kind: g.sh.kind, bb: g.bb })).sort((a, b) => a.name.localeCompare(b.name));

  // The sheet for a picture of one of those places (its id), of what's on the screen ('view'), or of
  // the whole map (''): { bb (the box round that place), box (the part of the map it shows), sizes
  // (what it could be, the smallest first: [{ w, h (in the page's pixels), z (the zoom it's drawn as
  // if at), fine (how many of the picture's own pixels there are to each of the page's) }]) }.
  function sheetOf(of) {
    if (of === 'view') {
      const v = view(), { w, h: high } = M.box;
      return { bb: null, box: [v.vx, v.vy, v.vx + v.vw, v.vy + v.vh], sizes: [{ w, h: high, z: M.cam.z, fine: Paper.fineFor(w, high) }] };
    }
    const B = isGlobe(M.world) ? S.GLOBE : A.BOUNDS, place = placesOn(M.W).find((x) => x.id === of), town = place && A.isTown(place);
    const all = place ? [] : M.vis.filter((sh) => sh.level !== 'city').flatMap((sh) => sh.pts).concat(M.data.pins.concat(M.data.notes).filter(onWorld).map((x) => x.at));
    const bb = place ? place.bb : all.length ? L.bbox(all) : [0, 0, 1000, 620];
    // (a town is drawn close up enough for all the words on its street map, and anything else from
    // far enough away that none of the streets show)
    const [room, least, most] = town ? [2.5 + Math.max(bb[2] - bb[0], bb[3] - bb[1]) * 0.14, 12, 60] : [30, 0.9, 3.3];
    const box = Paper.around(bb, room, [B.x0, B.y0, B.x1, B.y1], [900 / most, 640 / most]);
    return { bb, box, sizes: Paper.sheets(box, least, most).map(({ k, w, h: high, fine }) => ({ w, h: high, z: k * 1000 / SCREEN, fine })) };
  }
  // The names that found no room on the sheet, the most important first: of what's in bb, the place
  // it's a picture of (what's round it is cut off by the edges, and so are some of its names).
  function noRoom(bb) {
    const { items, at } = M.names, name = (id) => (M.vis.find((sh) => sh.id === id) || {}).name;
    return Array.from(items.values()).filter((x) => x.spots.length && !at.has(x.id) && x.spots.every((sp) => L.inBB(sp.at, bb, 0))).sort((a, b) => b.rank - a.rank).map((x) => name(x.id) || x.forms[0].text);
  }

  // Draws a sheet (sheetOf) of the map, on light paper or dark, with a title at the top if there is
  // one. It's laid out as the map on the screen is, by the same code, on a second map with the same
  // shapes on it, which is gone again before the screen's next drawn. pics are the pictures
  // it needs that aren't the map's own (faces, the scan), by address. Answers { canvas, wide, high
  // (the sheet's size in the page's pixels), waiting (the names it had no room for) }.
  function onPaper(of, title, dark, pics) {
    const was = M, { bb, box, sizes } = sheetOf(of);
    M = Object.assign({}, was, {
      paper: { of, title, fine: 1, big: 1, wide: box[2] - box[0], pics: new Map() }, cam: { x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, z: 1 },
      layers: was.W.towns.some((tw) => tw.id === of) ? Object.assign({}, was.layers, { cities: true }) : was.layers,
      tool: 'move', sel: null, selLines: null, panel: null, pending: null, fix: null, ptr: null, playing: 0,
      names: of === 'view' && was.names ? Object.assign({}, was.names, { key: '' }) : null, // (what's on the screen has its names where they are there)
      el: {}, W: null, win: null, gl: null, net: null, painted: null, nations: [], peakEls: [], planKey: '', slopeKey: '', colors: null, colorKey: '',
      crowd: null, faceEls: new Map(), routes: new Map(), worldCache: new Map(), nameEls: new Map(), noteEls: new Map(), townEls: new Map(), markEls: new Map(), insides: new Map(), inNow: { key: '', list: [], here: null }, need: new Set()
    });
    let sheet = null;
    try {
      build();
      const el = M.el;
      el.box.replaceChildren(el.svg, el.words, el.townLayer, el.crowd, el.probe, el.box.querySelector('.map-plate'), el.box.querySelector('.compass'));
      sheet = h('div', { class: 'atlas map-paper', 'aria-hidden': 'true', style: 'color-scheme:' + (dark ? 'dark' : 'light') }, el.box, title ? el.title = h('div', { class: 'sheet-title' }, title) : null);
      was.el.box.closest('.atlas').after(sheet);
      drawWorld();
      drawJourneys();
      for (const x of M.nations) x.el.classList.toggle('is-picked', x.g.sh.id === of);
      // As small as it can be with room for nearly every name.
      for (const { w, h: high, z, fine } of sizes) {
        M.box = { w, h: high };
        M.cam.z = z;
        M.paper.fine = fine;
        if (of !== 'view') M.paper.big = L.clamp(Math.sqrt(w * high) / 1300, 1, 2.4); // (how much bigger its frame, compass and title are than the screen's)
        if (sizes.length === 1) break;
        const v = view(), k = w / v.vw, t = planT(z);
        layNames(z, k, t, plansIn(v, t), '', pinsOut(k));
        if (noRoom(bb).length <= M.names.at.size * 0.05) break;
      }
      sheet.style.width = M.box.w + 'px';
      sheet.style.height = M.box.h + 'px';
      drawPlate();
      M.paper.pics.set(el.scan, pics.get(el.scan.getAttribute('href')));
      return Object.assign(paintSheet(pics), { waiting: bb ? noRoom(bb) : [] });
    } finally {
      if (sheet) sheet.remove();
      M = was;
    }
  }

  // Paints the sheet that's laid out (paper.js), a layer at a time, as they lie on the screen.
  function paintSheet(pics) {
    const { el, paper, box: { w, h: high } } = M, { title, fine, big } = paper, C = colors(), v = view(), k = w / v.vw;
    const size = 42 * big, side = title ? Math.round(26 * big) : 0, top = title ? Math.round(80 * big) : 0, wide = w + side * 2, all = high + top + side;
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d'), color = (c) => { el.probe.style.color = c; return getComputedStyle(el.probe).color; };
    canvas.width = Math.round(wide * fine);
    canvas.height = Math.round(all * fine);
    ctx.scale(canvas.width / wide, canvas.height / all);
    if (title) {
      ctx.fillStyle = color('var(--page)');
      ctx.fillRect(0, 0, wide, all);
      el.title.style.fontSize = size + 'px';
      el.title.style.fontSize = size * Math.min(1, w / el.title.offsetWidth) + 'px';
      Paper.words(ctx, el.title, wide / 2, top / 2);
    }
    const base = el.box.getBoundingClientRect(), where = (x) => { const r = x.getBoundingClientRect(); return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height, mid: [r.left - base.left + r.width / 2, r.top - base.top + r.height / 2] }; };
    const spot = (q) => [(q[0] - v.vx) * k, (q[1] - v.vy) * k], num = parseFloat;
    const picture = (svg) => { const at = where(svg); ctx.save(); ctx.translate(at.x, at.y); Paper.paint(ctx, svg); ctx.restore(); };
    const name = (d, { spot: sp }) => { const [x, y] = spot(sp.at); Paper.words(ctx, d, x + sp.dx, y + sp.dy, { turn: sp.rot }); };

    ctx.save();
    ctx.translate(side, top);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, high);
    ctx.clip();
    ctx.fillStyle = C.sea;
    ctx.fillRect(0, 0, w, high);
    Paper.paint(ctx, el.svg, paper.pics);
    // The grain of the paper, without its specks: they'd make the file many times as big.
    const [r, g, b, a] = C.dark ? GRAIN.dark : GRAIN.light;
    ctx.fillStyle = 'rgba(' + [r, g, b].map((c) => Math.round(255 * (1.055 * Math.pow(c, 1 / 2.4) - 0.055))) + ',' + a / 2 + ')';
    ctx.fillRect(0, 0, w, high);

    // The names, your notes and the pins.
    for (const [id, d] of M.nameEls) if (!d.hidden) name(d, M.names.at.get(id));
    for (const n of M.data.notes) {
      const d = M.noteEls.get(n.id), at = spot(n.at);
      if (d && !d.hidden) Paper.words(ctx, d, at[0], at[1] - num(getComputedStyle(d).fontSize) * 0.2, { turn: -4, from: 'left' });
    }
    const pins = el.words.querySelectorAll(':scope > .mpin'), out = pinsOut(k);
    out.pins.forEach((x, i) => {
      if (pins[i].hidden) return;
      picture(pins[i].firstChild);
      const nm = M.names.at.get('pin:' + x.pin.id);
      if (nm) name(pins[i].lastChild, nm);
    });

    // The towns' dots and the landmarks' pictures.
    for (const btn of M.townEls.values()) {
      const dot = btn.firstChild, at = where(dot).mid;
      ctx.globalAlpha = num(btn.style.opacity);
      Paper.disc(ctx, dot, at[0], at[1]);
      Paper.disc(ctx, dot, at[0], at[1], { part: '::after' });
      if (btn.children[1]) picture(btn.children[1]);
      ctx.globalAlpha = 1;
    }
    for (const btn of M.markEls.values()) picture(btn.firstChild);

    // The people over them: their stands, their faces, and their names beside these.
    for (const d of el.stands.children) if (!d.hidden) picture(d.firstChild);
    for (const f of out.crowd.flatMap((c) => c.faces)) {
      const { d } = M.faceEls.get(f.id) || {}, id = 'pin:' + f.id, nm = M.names.at.get(id);
      if (!d || d.hidden) continue;
      const [head, label] = d.children, at = where(head).mid, face = pics.get(portraitOf(f.x.page));
      if (!face) { head.classList.add('no-face'); fill(head, h('span', null, initialOf(f.x.page.title))); }
      Paper.disc(ctx, head, at[0], at[1], { pic: face });
      if (!face) Paper.words(ctx, head.firstChild, at[0], at[1]);
      if (nm) { letter(label, M.names.items.get(id), nm.spot, 'lb nm'); name(label, nm); }
    }

    // The compass and the scale go in the emptiest corner, or somewhere emptier up the sides (of
    // what's on the screen, where they are there), and the frame's drawn round it all.
    const plate = el.box.querySelector('.map-plate'), ps = getComputedStyle(plate), inset = where(plate).x + 0.5;
    ctx.strokeStyle = ps.borderTopColor;
    ctx.lineWidth = big;
    for (const i of [inset * big, (inset - num(ps.outlineOffset) - 1) * big]) ctx.strokeRect(i, i, w - i * 2, high - i * 2);
    const compass = el.box.querySelector('.compass'), cp = where(compass), low = high - cp.y - cp.h, right = w - (cp.x + cp.w) * big, down = high - (low + cp.h) * big;
    const spots = paper.of === 'view' ? [[cp.x, cp.y]] : [0, 1, 0.15, 0.3, 0.45, 0.6, 0.75, 0.87].flatMap((f) => [[cp.x * big, L.lerp(down, low * big, f)], [right, L.lerp(down, low * big, f)]]), busy = spots.map(([x, y], i) => {
      if (spots.length === 1) return 0;
      // (how much there is there: how unlike the points beside them the points of the picture are)
      const small = document.createElement('canvas'), pen = small.getContext('2d', { willReadFrequently: true }), wd = small.width = 150, ht = small.height = 50, m = ctx.getTransform();
      pen.drawImage(canvas, m.e + (x - 8) * m.a, m.f + (y - 8) * m.d, (cp.w * big + 16) * m.a, (cp.h * big + 16) * m.d, 0, 0, wd, ht);
      const d = pen.getImageData(0, 0, wd, ht).data;
      let sum = i < 4 ? i * 300 : 12000 + i * 300; // (of two alike, the first, and a corner sooner than a side)
      for (let j = 0; j < d.length - wd * 4; j += 4) for (let c = j; c < j + 3; c++) sum += Math.abs(d[c] - d[c + 4]) + Math.abs(d[c] - d[c + wd * 4]);
      return sum;
    }), at = spots[busy.indexOf(Math.min(...busy))];
    ctx.translate(at[0], at[1]);
    ctx.scale(big, big);
    ctx.translate(-cp.x, -cp.y);
    picture(compass.querySelector('svg'));
    picture(el.scaleBar);
    const said = where(el.scale);
    Paper.words(ctx, el.scale, said.x, said.mid[1], { from: 'left' });
    ctx.restore();
    if (title) { ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5 * big; ctx.strokeRect(-0.75 * big, -0.75 * big, w + 1.5 * big, high + 1.5 * big); }
    ctx.restore();
    return { canvas, wide, high: all };
  }

  // Makes the picture, and gives it to the browser to save as a file. Answers { file (its name),
  // waiting (the names it had no room for) }.
  async function savePicture(of, title, dark, type) {
    const here = M, pics = new Map(), called = (title || placeName(of)) + (M.year != null && M.span && M.year !== M.span[1] ? ', year ' + M.year : ''), file = Paper.fileName(called) + '.' + type;
    await Promise.all([M.el.scan.getAttribute('href'), ...pinsNow().filter((x) => x.type === 'person').map((x) => portraitOf(x.page))].filter(Boolean).map(async (src) => {
      const img = new Image();
      img.src = src;
      try { await img.decode(); pics.set(src, img); } catch { /* it's drawn without it */ }
    }).concat([...Object.values(FACES), ['600', '--sans']].map(([weight, family]) => document.fonts.load(weight + ' 20px ' + familyOf(family)).catch(() => {}))));
    if (M !== here) return null;
    const { canvas, wide, high, waiting } = onPaper(of, title, dark, pics), { width: w, height: ht } = canvas;
    const picture = await new Promise((done, no) => canvas.toBlob((b) => (b ? done(b) : no(new Error('That picture is too big for this browser to make.'))), type === 'pdf' ? 'image/jpeg' : 'image/png', 0.94));
    canvas.width = canvas.height = 0; // (it takes a lot of memory, which is free again at once)
    const url = URL.createObjectURL(type === 'pdf' ? new Blob([Paper.pdf(new Uint8Array(await picture.arrayBuffer()), { w, h: ht, wide, high, title: called })], { type: 'application/pdf' }) : picture);
    h('a', { href: url, download: file }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return { file, waiting };
  }
  // What a picture's of: the place, or else the world.
  const placeName = (of) => {
    const place = placesOn(M.W).find((x) => x.id === of);
    return place ? place.name : of === 'view' && M.here ? M.here.sh.name : worldName(M.worlds.get(M.world));
  };

  // "Save a picture…": all of the map, what's on the screen, or one place on it, as a file.
  function openPicture() {
    if (M.panel) closePanel();
    const picked = M.sel && M.sel.list === 'shapes' ? M.sel.id : null, first = [M.here && M.here.id, picked].find((id) => id && placesOn(M.W).some((x) => x.id === id));
    let busy = false;
    const what = h('select', { class: 'field', 'data-focus': 'pic-of', onchange: () => { title.value = titleOf(what.value); } }), titleOf = (of) => (of === 'view' ? '' : placeName(of));
    const title = h('input', { class: 'field', type: 'text', maxlength: '80', autocomplete: 'off', spellcheck: 'false', placeholder: 'No title, just the map' });
    const paper = h('select', { class: 'field' }, h('option', { value: 'light' }, 'Light'), h('option', { value: 'dark' }, 'Dark'));
    const told = h('p', { class: 'small pic-told', role: 'status' });
    const list = (of) => {
      const places = placesOn(M.W), group = (label, towns) => { const some = places.filter((x) => A.isTown(x) === towns); return some.length ? h('optgroup', { label }, some.map((x) => h('option', { value: x.id }, towns ? x.name : x.name + ' (' + K[x.kind].name.toLowerCase() + ')'))) : null; };
      fill(what, h('option', { value: '' }, 'The whole map'), h('option', { value: 'view' }, 'What’s on the screen now'), group('Cities and towns', true), group('Lands, countries and regions', false));
      what.value = of === 'view' || places.some((x) => x.id === of) ? of : '';
    };
    const save = async (type) => {
      if (busy) return;
      busy = true;
      told.textContent = 'Drawing it…';
      for (const b of go) b.disabled = true;
      await new Promise((then) => requestAnimationFrame(() => setTimeout(then))); // (so that it says so first: the page stands still while it's drawn)
      let said = '';
      try {
        const saved = M && await savePicture(what.value, title.value.trim(), paper.value === 'dark', type), left = saved ? saved.waiting : [];
        if (saved) said = 'Saved ' + saved.file + '. It’s with your downloads.' + (left.length ? ' There was no room on it for ' + (left.length > 3 ? left.length + ' of the names, ' + left.slice(0, 2).join(' and ') + ' among them' : left.slice(0, -1).join(', ') + (left.length > 1 ? ' and ' : '') + left[left.length - 1]) + '. A picture of only part of the map has more.' : '');
      } catch (e) {
        App.toast(e.message);
      }
      busy = false;
      told.textContent = said;
      for (const b of go) b.disabled = false;
    };
    const go = [h('button', { type: 'button', class: 'btn btn-p', 'data-focus': 'pic-png', onclick: () => save('png') }, 'Save as PNG'), h('button', { type: 'button', class: 'btn btn-p', 'data-focus': 'pic-pdf', onclick: () => save('pdf') }, 'Save as PDF')];
    list(first || '');
    title.value = titleOf(what.value);
    paper.value = colors().dark ? 'dark' : 'light';
    const el = h('section', { class: 'panel chooser picture-panel', 'aria-labelledby': 'pc-h' },
      h('h2', { id: 'pc-h' }, 'Save a picture'),
      h('p', { class: 'ch-note' }, 'The map as a file, to print or to show someone. It has the layers you’ve ticked' + (M.year != null ? ', in the year on the strip below' : '') + '.'),
      h('label', { class: 'pin-field' }, 'Of', what),
      h('label', { class: 'pin-field' }, 'Title', title),
      h('label', { class: 'pin-field' }, 'Paper', paper),
      told,
      h('div', { class: 'ch-more' }, go, h('button', { type: 'button', class: 'btn', onclick: () => { closePanel(); M.el.svg.focus({ preventScroll: true }); } }, 'Close')));
    panelKeys(el);
    M.panel = { type: 'picture', el, fresh: () => { const of = what.value; list(of); if (what.value !== of) title.value = titleOf(what.value); } }; // (the place may have been erased)
    M.el.box.append(el);
    drawPanels();
    what.focus({ preventScroll: true });
  }

  /* ---------- Land the map grows (terrain.js) ---------- */

  // A shape the map grew that hasn't been made part of the story (atlas.js): growing again
  // replaces these, and the index counts them rather than listing each.
  const untouched = A.untouched;

  // Swaps shapes (and pins and notes) on the world on show for others, all at once, with a note
  // at the bottom that swaps them back. body is the swap, as /api/map/swap takes it, but for its
  // world. focus is a shape to select again after an undo.
  async function swapShapes(body, told, focus) {
    const wid = M.world;
    try {
      const r = await App.api('POST', '/api/map/swap', Object.assign({}, body, { world: wid }));
      if (!M) return null;
      applySwap(r);
      showToast(told, async () => {
        try {
          const back = await App.api('POST', '/api/map/swap', T.unswap(wid, r));
          if (!M) return;
          applySwap(back);
          if (focus && wid === M.world && back.added.some((x) => x.id === focus)) select('shapes', focus);
        } catch (e) {
          App.toast(e.message);
        }
      });
      return r;
    } catch (e) {
      App.toast(e.message);
      return null;
    }
  }
  function applySwap(r) {
    for (const k of ['shapes', 'pins', 'notes']) {
      const gone = new Set(r.removed[k].map((x) => x.id)), back = new Map((k === 'shapes' ? r.added : r.put[k]).map((x) => [x.id, x]));
      if (k === 'shapes') for (const id of gone) if (!back.has(id)) M.cache.delete(id);
      // (one that comes back in place of itself keeps its place in the list)
      M.data[k] = M.data[k].flatMap((x) => { if (!gone.has(x.id)) return [x]; const b = back.get(x.id); back.delete(x.id); return b ? [b] : []; }).concat(...back.values());
      if (M.sel && M.sel.list === k && !M.data[k].some((x) => x.id === M.sel.id)) M.sel = null;
    }
    M.worldCache.clear();
    findYears();
    redraw('world', 'sel', 'pins', 'side', 'time');
  }

  // "Grow a world": the map grows land over the world on show, in place of what it grew before;
  // or, to start over, in place of everything on it.
  function openGrow() {
    if (M.panel) closePanel();
    const wd = M.worlds.get(M.world), form = (wd && wd.form) || 'globe';
    const st = Object.assign({ land: 0.4, parts: 0.4, polar: 0.35, fill: true }, keep.get(localStorage, 'wpt-map-grow', {}));
    const remember = () => keep.set(localStorage, 'wpt-map-grow', st);
    const slider = (label, k, focus) => h('label', { class: 'pin-field' }, label, h('input', {
      type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(st[k] * 100)), 'data-focus': focus,
      oninput: (e) => { st[k] = Number(e.target.value) / 100; remember(); }
    }));
    const where = form === 'flat' ? 'the flat earth, out to its rim' : form === 'islands' ? 'a flock of floating islands' : 'the whole globe';
    const note = h('p', { class: 'small grow-keep' }, growNote());
    const over = h('div', { class: 'grow-over' });
    let el = null, go = null, poleBtn = null, asking = false, warned = '';
    const focusOn = (key) => { const b = el.querySelector('[data-focus="' + key + '"]'); if (b) b.focus({ preventScroll: true }); };
    // Says what's on the map now: after growing, and after any other change (an undo, or
    // Claude's), through frame().
    const fresh = () => {
      const label = grownHere() ? 'Grow another' : 'Grow it', said = growNote();
      if (go.textContent !== label) go.textContent = label;
      if (poleBtn) poleBtn.textContent = polesHere() ? 'Grow other poles' : 'Grow the poles';
      if (note.textContent !== said) note.textContent = said;
      if ((wipeNote() || '') !== warned) showOver(asking);
    };
    // Grows (wipe: in place of everything on the map; poles: only those), then says what's there now.
    const run = async (wipe, poles) => {
      for (const b of el.querySelectorAll('button')) b.disabled = true;
      await (poles ? growPoles(st) : growWorld(st, wipe));
      if (!M) return;
      for (const b of el.querySelectorAll('button')) b.disabled = false;
      showOver(false);
      fresh();
      if (M.panel && M.panel.el === el) focusOn(poles ? 'grow-poles' : 'grow-go');
    };
    // Starting over: the first press says what would go, the second wipes the map and grows.
    const showOver = (ask) => {
      const what = wipeNote();
      asking = !!ask && !!what;
      warned = what || '';
      if (!what) { fill(over); return; }
      fill(over, ask
        ? [h('p', { class: 'small grow-warn' }, what),
          h('div', { class: 'row' },
            h('button', { type: 'button', class: 'btn btn-red', 'data-focus': 'grow-wipe', onclick: () => run(true) }, 'Wipe it and grow'),
            h('button', { type: 'button', class: 'btn', onclick: () => { showOver(false); focusOn('grow-over'); } }, 'Keep it'))]
        : [h('p', { class: 'small' }, 'Or start over: wipe everything on this map and grow a new world in its place.'),
          h('button', { type: 'button', class: 'btn', 'data-focus': 'grow-over', onclick: () => { showOver(true); focusOn('grow-wipe'); } }, 'Start over…')]);
    };
    el = h('section', { class: 'panel chooser grow-panel', 'aria-labelledby': 'gr-h' },
      h('h2', { id: 'gr-h' }, 'Grow a world'),
      h('p', { class: 'ch-note' }, 'The map grows land over ' + where + ': coasts with bays and islands, mountains where the land is pushed up, rivers running down to the sea, lakes, forests and marshes.'),
      slider('How much land', 'land', 'grow-land-amount'),
      slider(form === 'islands' ? 'A few big islands, or many small ones' : 'One great land, or many islands', 'parts', 'grow-parts'),
      h('label', { class: 'layer grow-fill' }, h('input', { type: 'checkbox', checked: st.fill, 'data-focus': 'grow-fill', onchange: (e) => { st.fill = e.target.checked; remember(); } }), 'Rivers, lakes, mountains and forests too'),
      note,
      h('div', { class: 'ch-more' },
        go = h('button', { type: 'button', class: 'btn btn-p', 'data-focus': 'grow-go', onclick: () => run(false) }, grownHere() ? 'Grow another' : 'Grow it'),
        h('button', { type: 'button', class: 'btn', onclick: () => { closePanel(); M.el.svg.focus({ preventScroll: true }); } }, 'Close')),
      form === 'globe' ? h('div', { class: 'grow-poles' },
        h('p', { class: 'small' }, 'Or only its poles: land over the top and the bottom of the world, right round. (You can draw your own too: land that comes up to the top or bottom edge of the map closes over the pole.)'),
        slider('How far they reach', 'polar', 'grow-polar'),
        poleBtn = h('button', { type: 'button', class: 'btn', 'data-focus': 'grow-poles', onclick: () => run(false, true) }, polesHere() ? 'Grow other poles' : 'Grow the poles')) : null,
      over);
    showOver(false);
    panelKeys(el);
    M.panel = { type: 'grow', el, fresh };
    M.el.box.append(el);
    drawPanels();
    go.focus({ preventScroll: true });
  }
  const grownHere = () => M.data.shapes.some((x) => onWorld(x) && x.gen === 'world'), polesHere = () => M.data.shapes.some((x) => onWorld(x) && x.gen === 'poles' && untouched(x));
  function growNote() {
    const mine = M.data.shapes.filter((x) => onWorld(x) && x.level !== 'city');
    const drawn = mine.some((x) => x.kind === 'land' && x.gen !== 'world'), grown = grownHere();
    return (drawn ? 'The lands you drew stay as they are, and the new land keeps clear of them.' : 'What you’ve drawn stays.') +
      (grown ? ' It grows over what it grew before, except anything you’ve named, linked to the wiki, given years or made canon, and the land under that, or under a town, pin or note.' : '');
  }

  // What starting over would erase, in words, or null when the map has nothing on it.
  function wipeNote() {
    const mine = M.data.shapes.filter(onWorld), top = mine.filter((x) => x.level !== 'city');
    const count = (k) => top.filter((x) => x.kind === k).length;
    const lands = count('land'), towns = count('town') + count('city'), rest = top.length - lands - towns;
    const pins = M.data.pins.filter(onWorld).length, notes = M.data.notes.filter(onWorld).length;
    const parts = [];
    if (lands) parts.push(lands === 1 ? 'a land' : lands + ' lands');
    if (towns) parts.push((towns === 1 ? 'a town' : towns + ' towns') + (mine.length > top.length ? (towns === 1 ? ' with its street map' : ' with their street maps') : ''));
    if (rest) parts.push(rest === 1 ? 'one other shape' : rest + ' other shapes');
    if (pins) parts.push(pins === 1 ? 'a pin' : pins + ' pins');
    if (notes) parts.push(notes === 1 ? 'a note' : notes + ' notes');
    if (!parts.length) return null;
    return 'This erases everything on this map: ' + (parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0]) +
      '. Your wiki and books stay as they are, and you can undo it straight after.';
  }

  // Grows a world on the map on show (wipe: in place of everything on it).
  async function growWorld(st, wipe) {
    const wid = M.world, wd = M.worlds.get(wid), form = (wd && wd.form) || 'globe';
    const s = T.worldSwap({ world: wid, form, shapes: M.data.shapes, pins: M.data.pins, notes: M.data.notes, seed: (Math.random() * 4294967296) >>> 0, land: st.land, parts: st.parts, fill: st.fill, wipe });
    const stayed = s.kept ? ' Kept ' + (s.kept === 1 ? 'a land' : s.kept + ' lands') + ' it grew before, with what you’ve made of ' + (s.kept === 1 ? 'it' : 'them') + '.' : '';
    await swapShapes({ remove: s.remove, add: s.add, wipe: !!wipe }, (wipe ? 'Wiped the map and grew ' : 'Grew ') + T.tally(s.grown.shapes) + '.' + stayed);
  }

  // Grows land over both poles of the globe on show, in place of what it grew there before.
  async function growPoles(st) {
    const s = T.polesSwap({ world: M.world, shapes: M.data.shapes, seed: (Math.random() * 4294967296) >>> 0, reach: L.lerp(5, 34, st.polar) });
    await swapShapes({ remove: s.remove, add: s.add }, 'Grew land over both poles, at the top and bottom of the map. Zoom out to see them on the globe.');
  }

  // "Make it realistic" (or, again, another version of it): a land grown from its sketch, with
  // islands off it and what's on it. Its sketch is kept, to grow it again or go back to.
  async function growLand(sh, again) {
    const s = T.landSwap({ land: sh, shapes: M.data.shapes, again });
    const grew = s.isles || s.shapes.length ? ', with ' + T.tally(new Array(s.isles).fill({ kind: 'land' }).concat(s.shapes), true) : '';
    const from = sh.by === 'claude' ? ' from Claude’s sketch' : ' from your sketch';
    await swapShapes({ remove: s.remove, add: s.add }, (again ? 'Grew another version of ' : 'Grew ') + describe('shapes', sh) + (again ? '' : from) + grew + '.', sh.id);
  }

  // "Back to my sketch": the land as drawn, without what grew with it (unless it's been made part
  // of the story).
  async function ungrowLand(sh) {
    const s = T.sketchSwap({ land: sh, shapes: M.data.shapes });
    await swapShapes({ remove: s.remove, add: s.add }, 'Put ' + describe('shapes', sh) + ' back to ' + (sh.by === 'claude' ? 'Claude’s sketch' : 'your sketch') + (s.gone ? ', without what grew with it' : '') + '.', sh.id);
  }

  function pinCard(pin) {
    const Wk = window.Wiki;
    const page = M.pages.get(pin.page);
    if (!page) {
      return [h('h2', { id: 'sel-h', class: 'h2' }, 'A pin for a removed page'),
        h('p', { class: 'small' }, 'Its wiki page was removed (it’s in the library’s trash folder), so the pin isn’t shown.'),
        h('div', { class: 'row sel-actions' }, h('button', { type: 'button', class: 'btn btn-red', onclick: () => eraseItem('pins', pin.id) }, 'Erase the pin'))];
    }
    const person = isPerson(page), where = A.placeAt(M.vis, pin.at);
    const out = [
      h('div', { class: 'sel-head' }, h('h2', { id: 'sel-h' }, page.title), h('span', { class: 'chip c-plain' }, Wk.category(page.category).one)),
      h('p', { class: 'sel-kind' }, where ? 'In ' + nameOf(where) : 'Not in a named place', ' · ', h('a', { href: '#/wiki/page/' + page.id }, 'Open the wiki page')),
      h('label', { class: 'sel-field' }, person ? 'Here from the year' : 'The year', h('input', {
        class: 'field', type: 'number', step: '1', value: pin.year == null ? '' : String(pin.year), 'data-focus': 'pin-year',
        placeholder: !person && page.year != null ? page.year + ', from its timeline' : '',
        onchange: async (e) => {
          const v = yearIn(e.target);
          if (v === undefined) return badYear();
          if (await save('pins', pin.id, { year: v })) { findYears(); redraw('pins', 'side', 'time'); }
        }
      })),
      h('p', { class: 'small' }, person ? 'They’re here until the year of their next pin. Empty: from the start.'
        : page.year != null ? 'Empty: from the first year on its wiki page’s timeline.' : 'Empty: always.')
    ];
    if (person) {
      const stops = personStops().get(page.id) || [], prev = stops[stops.indexOf(pin) - 1];
      if (prev && (prev.world || HOME_ID) === (pin.world || HOME_ID)) {
        const from = A.placeAt(inked(prev.world || HOME_ID).vis, prev.at);
        out.push(h('div', { class: 'sel-field' }, 'How they get here' + (from ? ' from ' + nameOf(from) : ''),
          h('div', { class: 'seg', role: 'group', 'aria-label': 'How they get here' }, [['road', 'By road'], ['water', 'By water'], ['straight', 'Straight across']].map(([v, label]) => h('button', {
            type: 'button', class: 'seg-b', 'aria-pressed': (pin.route || 'road') === v ? 'true' : 'false', 'data-focus': 'route-' + v,
            onclick: () => { pin.route = v; redraw('pins', 'side'); save('pins', pin.id, { route: v }).then(() => redraw('pins')); }
          }, label)))),
        h('p', { class: 'small' }, 'When the years play, they set out the year before they arrive, along the roads or over the water where there’s a way.'));
      }
      out.push(h('div', { class: 'row sel-actions' },
        h('button', { type: 'button', class: 'btn', 'data-focus': 'pin-move', onclick: () => arm(page.id) }, 'Pin them somewhere else'),
        h('button', { type: 'button', class: 'btn btn-red', onclick: () => eraseItem('pins', pin.id) }, 'Erase this pin')));
      if (stops.length > 1) {
        out.push(h('div', { class: 'stops' }, h('p', { class: 'small' }, 'Their pins, in order:'),
          h('ol', null, stops.map((q) => {
            const wid = q.world || HOME_ID, at = A.placeAt(inked(wid).vis, q.at), there = wid !== M.world ? ', on ' + worldName(M.worlds.get(wid)) : '';
            return h('li', null, h('button', {
              type: 'button', class: 'linkish', 'aria-current': q.id === pin.id ? 'true' : null, 'data-focus': 'stop-' + q.id,
              onclick: () => goToPin(q, M.cam.z)
            }, (q.year == null ? 'From the start' : String(q.year)) + ': ' + (at ? nameOf(at) : 'not in a named place') + there));
          }))));
      }
    } else {
      out.push(h('div', { class: 'row sel-actions' }, h('button', { type: 'button', class: 'btn btn-red', onclick: () => eraseItem('pins', pin.id) }, 'Erase the pin')));
    }
    return out;
  }

  function noteCard(note) {
    const key = 'notes:' + note.id + ':text';
    return [
      h('div', { class: 'sel-head' }, h('h2', { id: 'sel-h' }, 'A pencil note')),
      h('label', { class: 'sel-field' }, 'The note', h('textarea', {
        class: 'field note-field', rows: '3', maxlength: '1000', 'data-focus': 'note',
        oninput: (e) => {
          const input = e.target;
          if (!input.value.trim()) return;
          note.text = input.value;
          redraw();
          saveSoon(key, () => input.value.trim() || note.text);
        },
        onchange: () => saveNow(key)
      }, note.text)),
      h('p', { class: 'small' }, 'To move it, drag it on the map with the move tool.'),
      h('div', { class: 'row sel-actions' }, h('button', { type: 'button', class: 'btn btn-red', onclick: () => eraseItem('notes', note.id) }, 'Erase the note'))
    ];
  }

  function drawPeople() {
    const box = M.el.people, stops = personStops();
    const title = M.year != null ? ['Where everyone is in ', yearSpan(M.year)] : 'Where everyone is';
    if (!stops.size) {
      box.replaceChildren(h('h2', { id: 'who-h', class: 'h2' }, title),
        h('p', { class: 'small' }, 'Pin people from the wiki with the pin tool, one pin for each place they go, and this shows where everyone is in any year.'));
      return;
    }
    const rows = [];
    for (const [pageId, list] of [...stops].sort((a, b) => M.pages.get(a[0]).title.localeCompare(M.pages.get(b[0]).title))) {
      const page = M.pages.get(pageId), here = whereIn(list), wid = here ? here.world || HOME_ID : null;
      const at = here ? A.placeAt(inked(wid).vis, here.at) : null, face = portraitOf(page);
      const place = here ? (at ? nameOf(at) : 'Not in a named place') + (wid !== M.world ? ', on ' + worldName(M.worlds.get(wid)) : '') : 'Not on the map yet';
      rows.push(h('li', { class: 'who' },
        h('a', { class: 'who-dot' + (face ? ' has-face' : ''), href: '#/wiki/page/' + pageId, title: page.title + ': open the wiki page', style: (face ? 'border-color:' : 'background:') + inkOf(pageId), 'data-focus': 'who-page-' + pageId },
          face ? h('img', { src: face, alt: page.title + ', wiki page' }) : h('span', { class: 'visually-hidden' }, page.title + ', wiki page'), face ? null : h('span', { 'aria-hidden': 'true' }, initialOf(page.title))),
        h('button', { type: 'button', class: 'linkish who-name', disabled: !here, 'data-focus': 'who-' + pageId, onclick: () => goToPin(here, Math.max(M.cam.z, 2)) }, page.title),
        h('span', { class: 'who-place' + (here ? '' : ' muted') }, place)));
    }
    box.replaceChildren(h('h2', { id: 'who-h', class: 'h2' }, title), h('ul', { class: 'who-list' }, rows));
  }

  // Everything on this world's map by kind, to find it and fly to it.
  function drawIndex() {
    const box = M.el.index;
    const all = M.data.shapes.filter((x) => x.level !== 'city' && onWorld(x));
    const world = all.filter((x) => !untouched(x)), grown = all.length - world.length;
    const pins = M.data.pins.filter((q) => { const pg = M.pages.get(q.page); return pg && !isPerson(pg) && onWorld(q); });
    const notes = M.data.notes.filter(onWorld);
    const lost = M.data.pins.filter((q) => !M.pages.has(q.page));
    const count = all.length + pins.length + notes.length;
    if (!count && !lost.length) { box.replaceChildren(); return; }
    const was = box.querySelector('details');
    const item = (label, focus, onclick, extra) => h('li', null, h('button', { type: 'button', class: 'linkish', 'data-focus': focus, onclick }, label, extra || null));
    const group = (title, items) => (items.length ? h('div', { class: 'ix-group' }, h('h3', { class: 'caps' }, title), h('ul', null, items)) : null);
    const goShape = (sh) => () => {
      if (A.alive(sh, M.year) === 'no') setYear(sh.from != null ? sh.from : sh.until);
      select('shapes', sh.id);
      showShape(sh);
    };
    box.replaceChildren(h('details', { open: was ? was.open : false },
      h('summary', null, 'Everything on the map (' + count + ')'),
      INDEX.map(([kind, title]) => group(title, world.filter((x) => x.kind === kind).sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
        .map((sh) => item(nameOf(sh), 'ix-' + sh.id, goShape(sh), sh.canon ? null : h('span', { class: 'muted' }, ' (draft)'))))),
      grown ? h('div', { class: 'ix-group' }, h('h3', { class: 'caps' }, 'Grown by the map'),
        h('p', { class: 'small' }, (grown === 1 ? 'One more shape' : grown + ' more shapes') + ' the map grew. Name one, or link it to the wiki, and it’s listed here.')) : null,
      group('Pins', pins.map((q) => ({ q, pg: M.pages.get(q.page), y: pinYear(q) })).sort((a, b) => (a.y == null ? -1e9 : a.y) - (b.y == null ? -1e9 : b.y) || a.pg.title.localeCompare(b.pg.title))
        .map((x) => item((x.y != null ? x.y + ': ' : '') + x.pg.title, 'ix-' + x.q.id, () => {
          yearForPin(x.q);
          select('pins', x.q.id);
          flyTo({ x: x.q.at[0], y: x.q.at[1], z: M.cam.z });
        }))),
      group('Pencil notes', notes.map((n) => item(n.text.length > 60 ? n.text.slice(0, 59) + '…' : n.text, 'ix-' + n.id, () => {
        select('notes', n.id);
        flyTo({ x: n.at[0], y: n.at[1], z: M.cam.z });
      }))),
      lost.length ? h('div', { class: 'ix-group' }, h('h3', { class: 'caps' }, 'Pins for removed pages'),
        h('p', { class: 'small' }, lost.length === 1 ? 'One pin is for a wiki page that was removed, so it isn’t shown.' : lost.length + ' pins are for wiki pages that were removed, so they aren’t shown.'),
        h('button', { type: 'button', class: 'btn btn-s', 'data-focus': 'ix-lost', onclick: () => goToPin(lost[0], M.cam.z) }, lost.length === 1 ? 'Show it' : 'Show the first')) : null));
  }

  // Shows a pin, on whichever world it's on, in a year it's there.
  function goToPin(q, z) {
    const wid = q.world || HOME_ID;
    if (M.sky) closeSky();
    if (wid !== M.world) setWorld(wid, { x: q.at[0], y: q.at[1], z: Math.max(z, 1) });
    yearForPin(q);
    select('pins', q.id);
    flyTo({ x: q.at[0], y: q.at[1], z: Math.max(z, 1) });
  }

  /* ---------- Space: the worlds round the sun ---------- */

  // The map's colours for the canvas. Custom properties made with light-dark() can't be read
  // as colours, so a hidden probe inside the map resolves each one (again when the theme
  // changes).
  function colors() {
    const key = (document.documentElement.dataset.theme || '') + (darkQuery.matches ? 'd' : 'l');
    if (M.colors && M.colorKey === key) return M.colors;
    const probe = M.el.probe, get = (v) => { probe.style.color = v; return getComputedStyle(probe).color; };
    probe.style.fontFamily = 'var(--serif)';
    const isDark = get('light-dark(#000, #fff)') !== 'rgb(0, 0, 0)';
    M.colorKey = key;
    M.colors = {
      dark: isDark, sea: get('var(--sea)'), seaLine: get('var(--sea-line)'), land: get('var(--land)'), coast: get('var(--coast)'),
      ink: get('var(--map-ink)'), glyph: get('var(--glyph)'), mapInk: get('var(--map-ink)'), label: get('var(--map-label)'), river: get('var(--river)'), road: get('var(--road)'),
      border: get('var(--border-line)'), tints: Object.fromEntries(Object.keys(A.TINTS).map((id) => [id, get('var(--c-' + id + ')')])), fronts: Object.fromEntries(Object.keys(A.TINTS).map((id) => [id, get('color-mix(in srgb,var(--c-' + id + ') 72%,var(--map-ink))')])), home: get('var(--home)'), homeInk: get('var(--home-ink)'), city: get('var(--city)'), paving: get('var(--paving)'), cityInk: get('var(--city-ink)'), forestWash: get('var(--forest-wash)'),
      marshWash: get('var(--marsh-wash)'), ground: Object.fromEntries(Gr.IDS.concat('shore').map((id) => [id, get('var(--g-' + id + ')').match(/[\d.]+/g).slice(0, 3).map(Number)])), trees: Object.fromEntries(A.INKS.map((ink) => [ink, get('var(--t-' + ink + ')')])), rock: get('var(--rock)'), rockShade: get('var(--rock-shade)'), gilt: get('var(--gilt)'), rim: isDark ? 'rgba(255,240,210,0.3)' : 'rgba(30,20,10,0.5)',
      air: 'rgba(150,195,235,A)', space: ['#090b14', '#161b2c'], serif: getComputedStyle(probe).fontFamily
    };
    return M.colors;
  }

  function sizeCanvas() {
    const cv = M.el.canvas, dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(M.box.w * dpr)), ht = Math.max(1, Math.round(M.box.h * dpr));
    if (cv.width !== w || cv.height !== ht) { cv.width = w; cv.height = ht; }
    M.dpr = dpr;
  }

  // Seconds on the clock the moons and planets go round by (stopped when the computer is set
  // to reduce motion).
  const spaceTime = () => (reduced.matches ? 0 : (performance.now() - M.t0) / 1000);

  // The view of space with world id in front, at zoom z: the point of space in the middle and
  // the pixels to a unit of space. Zooming out, the view draws back from the world until all
  // the worlds and the sun are in it, at zMin.
  function spaceView(lay, id, z) {
    const p = lay.worlds.get(id) || lay.worlds.get(HOME_ID), w = M.box.w, ht = M.box.h;
    const zMin = Math.min((w / 2 - 24) / lay.ex, (ht / 2 - 24) / lay.ey) * p.s * 1000 / w;
    const u = L.smooth(zMin * 3.5, zMin * 1.15, z);
    return { c: [p.x * (1 - u), p.y * (1 - u)], pps: (w / 1000) * z / p.s, zMin };
  }
  const zMinNow = () => spaceView(S.layout(M.data.worlds, 0), M.world, 1).zMin;
  // The zoom at which a world is seen whole, with room round it: a flat earth reaches further
  // than a globe, and floating islands as far as the islands drawn on it.
  function fitZ(id) {
    const wd = M.worlds.get(id) || {};
    let ext = S.extentOf(wd);
    if (wd.form === 'islands') {
      const lands = inked(id).W.lands;
      if (lands.length) {
        let far = 0;
        for (const g of lands) for (const p of g.poly) far = Math.max(far, Math.hypot(p[0] - S.CX, p[1] - S.CY));
        ext = L.clamp(far * 1.15, 260, S.ISLES);
      }
    }
    return 0.55 * Math.min(1, S.R * 1.3 / ext);
  }

  // Part way (e, 0 to 1) through a flight from one world to another: drawing back far enough
  // to see both, then in again.
  function flightView(lay, f, e) {
    const a = spaceView(lay, f.a, f.za), b = spaceView(lay, f.b, f.zb), d = Math.hypot(b.c[0] - a.c[0], b.c[1] - a.c[1]);
    const la = Math.log(a.pps), lb = Math.log(b.pps), fit = Math.log(Math.min(M.box.w, M.box.h) * 0.7 / Math.max(d, 1));
    const dip = Math.max(0, Math.min(la, lb) - fit);
    return { c: [a.c[0] + (b.c[0] - a.c[0]) * e, a.c[1] + (b.c[1] - a.c[1]) * e], pps: Math.exp(la + (lb - la) * e - dip * 4 * e * (1 - e)) };
  }

  // A world's shapes this year, and the map inked from them (the world in view's are inked
  // already).
  function inked(id) {
    if (id === M.wWorld && M.W) return { vis: M.vis, W: M.W };
    let hit = M.worldCache.get(id);
    if (!hit) {
      const vis = [];
      for (const sh of M.data.shapes) {
        if ((sh.world || HOME_ID) !== id || sh.pts.length < 2 || A.alive(sh, M.year) === 'no') continue;
        const page = sh.page && M.pages.get(sh.page);
        vis.push(page ? Object.assign({}, sh, { name: page.title }) : sh);
      }
      hit = { vis, W: A.world(vis, M.cache, M.worlds.get(id) || {}) };
      M.worldCache.set(id, hit);
    }
    return hit;
  }
  function decorOf(wd) {
    const key = wd.id + '|' + wd.look + '|' + (wd.ver || 0) + '|' + (wd.form || 'globe');
    let d = M.decor.get(key);
    if (!d) { d = S.decor(wd); M.decor.set(key, d); }
    return d;
  }
  function islesOf(wd, W) {
    let hit = M.isles.get(W);
    if (!hit || hit.id !== wd.id || hit.ver !== (wd.ver || 0)) { hit = { id: wd.id, ver: wd.ver || 0, list: S.isles(W, wd) }; M.isles.set(W, hit); }
    return hit.list;
  }
  const lookColor = (wd) => { const lk = S.lookOf(wd); return lk.base ? lk.base[colors().dark ? 1 : 0] : 'var(--sea)'; };

  // How a world is turned: where a globe faces (for the world in view, the point of its map
  // in the middle of the view), or how far a flat world is turned and tipped towards you.
  function spinOf(wd) {
    if ((wd.form || 'globe') === 'globe') {
      const c = wd.id === M.world ? M.cam : M.cams[wd.id] || A.HOME, f = S.facing(c.x, c.y);
      return { lon: f[0], lat: f[1] };
    }
    const sp = M.spins[wd.id];
    return sp && Number.isFinite(sp.th) && Number.isFinite(sp.el) ? sp : { th: -0.45, el: 0.66 };
  }
  const keepSpins = () => keep.set(localStorage, 'wpt-map-spins', M.spins);

  // Space on the canvas: the sun, the planets round it and the moons round them, far ones
  // first. Just out from the map (down to zoom ROUND), the map curls into its world.
  function drawSpace() {
    const ctx = M.ctx, w = M.box.w, ht = M.box.h, C = colors(), t = spaceTime(), kRef = w / 1000;
    ctx.setTransform(M.dpr, 0, 0, M.dpr, 0, 0);
    const lay = S.layout(M.data.worlds, t);
    let cam = null, m = 1;
    if (M.flight) {
      const f = M.flight, u = Math.min(1, (performance.now() - f.t0) / f.dur);
      if (u >= 1) finishFlight();
      else cam = flightView(lay, f, ease(u));
    }
    if (!cam) { cam = spaceView(lay, M.world, M.cam.z); m = L.smooth(ZM, ROUND, M.cam.z); }
    const bx = w / 2, by = ht / 2, at = (x, y) => [bx + (x - cam.c[0]) * cam.pps, by + (y - cam.c[1]) * cam.pps];
    S.drawSpaceBack(ctx, w, ht, C, [-cam.c[0] * cam.pps * 0.03, -cam.c[1] * cam.pps * 0.03]);
    const sun = at(0, 0), items = [];
    // The orbits, faintly, once the view has drawn back from the world.
    const front = lay.worlds.get(M.world), frontPx = front ? front.ext * cam.pps : 0;
    const orbitA = M.flight ? 0.18 : 0.22 * L.smooth(ht * 0.3, ht * 0.1, frontPx);
    if (orbitA > 0.01) {
      ctx.save();
      ctx.strokeStyle = C.gilt;
      ctx.globalAlpha = orbitA;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 6]);
      for (const p of lay.worlds.values()) {
        const c = at(p.centre[0], p.centre[1]), rx = p.orbit * cam.pps;
        if (rx < 8 || rx > w * 40) continue;
        ctx.beginPath();
        ctx.ellipse(c[0], c[1], rx, rx * S.TILT, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    items.push({ y: 0, draw: () => S.drawSun(ctx, sun[0], sun[1], S.SUN * cam.pps, C, t) });
    M.spaceSpots = [];
    for (const wd of M.data.worlds) {
      const p = lay.worlds.get(wd.id);
      if (!p) continue;
      const q = at(p.x, p.y), k = cam.pps * p.s, isFront = wd.id === M.world && !M.flight, mm = isFront ? m : 1, form = wd.form || 'globe', sp = spinOf(wd);
      const tip = form === 'globe' ? Math.PI / 2 : Math.PI / 2 + (sp.el - Math.PI / 2) * mm;
      const a = (form === 'globe' ? S.R : form === 'flat' ? S.DISC : S.ISLES) * k;
      const b = form === 'globe' ? a : a * Math.sin(tip) + (form === 'flat' ? S.RIM : 260) * k * Math.cos(tip);
      if (mm >= 1 && (q[0] + a < -40 || q[0] - a > w + 40 || q[1] + b < -40 || q[1] - b > ht + 40)) continue;
      items.push({
        y: isFront && mm < 1 ? Infinity : p.y,
        draw: () => {
          const W = inked(wd.id).W, G = groundOf(wd.id, W), size = Math.max(a, b), lx = sun[0] - q[0], ly = sun[1] - q[1], ll = Math.hypot(lx, ly) || 1;
          S.drawWorld(ctx, {
            world: wd, W, ground: G && G.patches(), woods: size > 90 && W ? woodsOf(wd.id, W) : null, decor: decorOf(wd), isles: form === 'islands' ? islesOf(wd, W) : null, C, cx: q[0], cy: q[1], k, m: mm, spin: sp,
            bx, by, camx: M.cam.x, camy: M.cam.y, t, light: [lx / ll, ly / ll], detail: size > 260 ? 3 : size > 90 ? 2 : size > 14 ? 1 : 0,
            px: L.clamp(Math.sqrt(k / kRef), 0.35, 1), kRef, layers: M.layers, picked: M.sel && M.sel.list === 'shapes' ? M.sel.id : null, sea: isFront ? 1 - mm : 0
          });
          // Its name under it (nearer worlds, drawn later, cover it), until it fills the view.
          const op = mm >= 1 ? L.smooth(ht * 0.42, ht * 0.2, size) * (wd.kind === 'moon' ? L.smooth(45, 85, p.orbit * cam.pps) : 1) : 0;
          if (op < 0.02) return;
          ctx.globalAlpha = op;
          S.label(ctx, worldName(wd), q[0], q[1] + b + 22, 'italic 400 17px ' + C.serif, wd.id === M.world ? '#f3dc9e' : '#d2b77c', 'rgba(9,11,20,0.9)');
          ctx.globalAlpha = 1;
        }
      });
      M.spaceSpots.push({ id: wd.id, x: q[0], y: q[1], a: Math.max(a, 12), b: Math.max(b, 12), depth: p.y });
    }
    items.sort((i, j) => i.y - j.y);
    for (const it of items) it.draw();
  }

  // The world under a point of the map box (the nearest, where they overlap).
  function spaceHit(x, y) {
    let best = null;
    for (const sp of M.spaceSpots) {
      const dx = (x - sp.x) / sp.a, dy = (y - sp.y) / sp.b;
      if (dx * dx + dy * dy <= 1 && (!best || sp.depth > best.depth)) best = sp;
    }
    return best ? best.id : null;
  }

  // Flies across space to another world (and down onto its map, with dive).
  function focusWorld(id, dive) {
    if (!M.worlds.has(id)) return;
    stopFly();
    if (M.sky) closeSky();
    if (M.flight) {
      if (M.flight.b === id) M.flight.dive = M.flight.dive || !!dive;
      return;
    }
    if (id === M.world) {
      flyTo({ x: M.cam.x, y: M.cam.y, z: dive ? 1 : Math.min(M.cam.z, fitZ(id)) });
      return;
    }
    if (reduced.matches || M.cam.z >= 1) {
      setWorld(id, Object.assign({}, M.cams[id] || A.HOME, { z: dive ? 1 : fitZ(id) }));
      return;
    }
    M.flight = { a: M.world, b: id, za: M.cam.z, zb: fitZ(id), t0: performance.now(), dur: 1600, dive: !!dive };
    redraw('side');
  }
  function finishFlight() {
    const f = M.flight;
    M.flight = null;
    setWorld(f.b, Object.assign({}, M.cams[f.b] || A.HOME, { z: f.zb }));
    if (f.dive) flyTo({ x: M.cam.x, y: M.cam.y, z: 1 });
  }

  // Shows another world's map: where you last were on it, or the whole of it.
  function setWorld(id, cam) {
    if (!M.worlds.has(id)) id = HOME_ID;
    if (id === M.world) {
      if (cam) M.cam = clampCam(cam);
      redraw();
      return;
    }
    M.cams[M.world] = { x: L.f2(M.cam.x), y: L.f2(M.cam.y), z: L.f2(M.cam.z) };
    M.world = id;
    M.cam = clampCam(cam || M.cams[id] || A.HOME);
    keep.set(sessionStorage, 'wpt-map-cams', M.cams);
    keep.set(sessionStorage, 'wpt-map-world', id);
    M.sel = null;
    if (M.panel) closePanel();
    M.armed = null;
    M.here = null;
    M.gl = null;
    M.planKey = '';
    for (const btn of M.townEls.values()) btn.remove();
    M.townEls.clear();
    for (const d of M.noteEls.values()) d.remove();
    M.noteEls.clear();
    if (M.sky) { M.sky.sel = null; M.sky.draft = null; M.sky.edit = null; }
    redraw('world', 'sel', 'pins', 'side', 'time');
  }

  function toSpace() {
    if (M.sky) closeSky();
    if (!M.flight) flyTo({ x: M.cam.x, y: M.cam.y, z: M.cam.z < 1 ? zMinNow() : fitZ(M.world) });
  }

  function spaceDown(e) {
    stopFly();
    if (M.flight) return;
    M.ptr = { id: e.pointerId, sx: e.clientX, sy: e.clientY, space: true, moved: false, spin0: Object.assign({}, spinOf(M.worlds.get(M.world))) };
    try { M.el.svg.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
  }
  function spaceMove(e) {
    const p = M.ptr;
    if (!p || p.id !== e.pointerId) {
      if (e.pointerType === 'mouse' && !M.flight) {
        const rect = M.el.box.getBoundingClientRect(), hit = spaceHit(e.clientX - rect.left, e.clientY - rect.top);
        M.hoverWorld = hit && hit !== M.world ? hit : null;
        if (reduced.matches) redraw();
      }
      return;
    }
    const dx = e.clientX - p.sx, dy = e.clientY - p.sy;
    if (!p.moved && Math.hypot(dx, dy) > 4) p.moved = true;
    if (p.moved) spin(p.spin0, dx, dy);
  }
  // Turns the world in front: a globe as if the drag held its surface; a flat world round its
  // middle (dragging across) and tipped towards you or away (up and down).
  function spin(from, dx, dy) {
    const wd = M.worlds.get(M.world);
    if ((wd.form || 'globe') === 'globe') {
      const Rp = Math.max(60, S.R * (M.box.w / 1000) * M.cam.z), q = S.facingPoint(from.lon - dx / Rp, L.clamp(from.lat + dy / Rp, -1.5, 1.5));
      setCam({ x: q[0], y: q[1], z: M.cam.z });
    } else {
      M.spins[wd.id] = { th: from.th + dx * 0.005, el: L.clamp(from.el + dy * 0.004, 0.17, Math.PI / 2) };
      redraw();
    }
  }
  function spaceUp(e, p, cancelled) {
    if (p.moved) { keepSpins(); redraw(); return; }
    if (cancelled) return;
    const rect = M.el.box.getBoundingClientRect(), hit = spaceHit(e.clientX - rect.left, e.clientY - rect.top);
    if (hit && hit !== M.world) focusWorld(hit);
  }
  function spaceDouble(e) {
    const rect = M.el.box.getBoundingClientRect(), hit = spaceHit(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) focusWorld(hit, true);
  }
  function spaceKey(e) {
    const k = e.key, from = spinOf(M.worlds.get(M.world));
    const turn = (dx, dy) => { e.preventDefault(); stopFly(); if (!M.flight) { spin(from, dx, dy); keepSpins(); } };
    if (k === 'ArrowLeft') turn(70, 0);
    else if (k === 'ArrowRight') turn(-70, 0);
    else if (k === 'ArrowUp') turn(0, 70);
    else if (k === 'ArrowDown') turn(0, -70);
    else if (k === '+' || k === '=') { e.preventDefault(); zoomBy(1.8); }
    else if (k === '-' || k === '_') { e.preventDefault(); zoomBy(1 / 1.8); }
  }

  /* ---------- Beside space: the world in front, and all the worlds ---------- */

  function drawSpaceSide() {
    fill(M.el.layers, h('h2', { id: 'layers-h', class: 'h2' }, 'Out in space'),
      h('p', { class: 'small' }, 'Each world has a map of its own. Drag to turn the one in front of you, click another to fly to it, and double-click one (or zoom in) to land on its map.'));
    fill(M.el.card, worldCard(M.worlds.get(M.world)));
    drawPeople();
    drawWorldList();
  }

  function worldCard(wd) {
    const page = wd.page && M.pages.get(wd.page), home = wd.id === HOME_ID, parent = wd.parent && M.worlds.get(wd.parent);
    const moons = M.data.worlds.filter((x) => x.kind === 'moon' && x.parent === wd.id);
    const out = [
      h('div', { class: 'sel-head' }, h('h2', { id: 'sel-h' }, worldName(wd)), h('span', { class: 'chip c-plain' }, home ? 'Home world' : wd.kind === 'moon' ? 'Moon' : 'Planet')),
      h('p', { class: 'sel-kind' }, (home ? 'The world your map began on.' : wd.kind === 'moon' ? 'A moon of ' + worldName(parent) + '.' : 'A planet of its own, round the same sun.') +
        (moons.length ? (moons.length === 1 ? ' It has a moon.' : ' It has ' + moons.length + ' moons.') : ''))
    ];
    if (page) out.push(h('p', { class: 'sel-named' }, 'Named by its wiki page. To rename it, rename ', h('a', { href: '#/wiki/page/' + page.id }, page.title), '.'));
    else {
      const key = 'worlds:' + wd.id + ':name';
      out.push(h('label', { class: 'sel-field' }, 'Name', h('input', {
        class: 'field', type: 'text', value: wd.name, maxlength: '120', 'data-focus': 'world-name',
        oninput: (e) => {
          const input = e.target;
          if (!input.value.trim()) return;
          wd.name = input.value;
          const head = M.el.card.querySelector('#sel-h');
          if (head) head.textContent = input.value.trim();
          saveSoon(key, () => input.value.trim() || wd.name);
        },
        onchange: () => saveNow(key),
        onkeydown: (e) => { if (e.key === 'Enter') { saveNow(key); redraw('side'); } }
      })));
    }
    out.push(h('div', { class: 'sel-field' }, 'Its shape', h('div', { class: 'forms', role: 'group', 'aria-label': 'Its shape' }, FORMS.map(([id, label, d]) => h('button', {
      type: 'button', class: 'form-b', 'aria-pressed': (wd.form || 'globe') === id ? 'true' : 'false', 'data-focus': 'form-' + id, onclick: () => setWorldField(wd, { form: id })
    }, svgIcon(d), h('span', null, label))))),
    h('label', { class: 'sel-field' }, 'Where nothing is drawn, it’s', h('select', { class: 'field', value: wd.look || 'sea', 'data-focus': 'world-look', onchange: (e) => setWorldField(wd, { look: e.target.value }) },
      Object.keys(S.LOOKS).map((k) => h('option', { value: k }, S.LOOKS[k].name)))),
    h('label', { class: 'sel-field' }, 'How big it is, next to the others', h('input', {
      type: 'range', min: '0', max: '100', step: '1', value: String(Math.round((wd.size == null ? 0.5 : wd.size) * 100)), 'data-focus': 'world-size',
      oninput: (e) => { wd.size = Number(e.target.value) / 100; redraw(); },
      onchange: (e) => setWorldField(wd, { size: Number(e.target.value) / 100 })
    })));
    if (wd.kind === 'moon') {
      out.push(h('label', { class: 'sel-field' }, 'It goes round', h('select', { class: 'field', value: wd.parent, 'data-focus': 'world-parent', onchange: (e) => setWorldField(wd, { parent: e.target.value }) },
        M.data.worlds.filter((x) => x.kind !== 'moon').map((p) => h('option', { value: p.id }, worldName(p))))));
    }
    out.push(h('div', { class: 'row sel-actions' },
      h('button', { type: 'button', class: 'btn btn-p', 'data-focus': 'world-land', onclick: () => flyTo(A.HOME) }, 'Down to its map'),
      h('button', { type: 'button', class: 'btn', 'data-focus': 'world-ver', title: 'Other craters, cracks, dunes or storms, and other islands', onclick: () => rerollWorld(wd) }, 'Another version'),
      home ? null : h('button', { type: 'button', class: 'btn btn-red', onclick: () => eraseItem('worlds', wd.id) }, 'Erase')),
    worldWiki(wd, page));
    return out;
  }

  // The wiki page a world is linked to, or ways to link one.
  function worldWiki(wd, page) {
    const Wk = window.Wiki, relink = (changes) => setWorldField(wd, changes);
    if (page) {
      return h('div', { class: 'sel-wiki' }, h('span', { class: 'small' }, 'Wiki page:'), h('a', { href: '#/wiki/page/' + page.id }, page.title),
        h('button', { type: 'button', class: 'btn btn-s', 'data-focus': 'world-unlink', title: 'It keeps the page’s title as its name', onclick: () => relink({ page: null, name: page.title }) }, 'Unlink'));
    }
    const own = wd.name && wd.name !== (wd.kind === 'moon' ? 'New moon' : 'New planet') ? Wk.norm(wd.name) : '';
    const same = own && M.data.pages.find((pg) => Wk.norm(pg.title) === own || (pg.aliases || []).some((a) => Wk.norm(a) === own));
    const startPage = async () => {
      try {
        const r = await App.api('POST', '/api/wiki', { title: wd.name, category: 'places' });
        if (!M) return;
        addPage(r.page);
        await relink({ page: r.page.id });
        App.toast('Started the wiki page “' + r.page.title + '”, linked to this ' + (wd.kind === 'moon' ? 'moon' : 'world') + '.');
      } catch (e) {
        App.toast(e.message);
      }
    };
    const groups = Wk.CATEGORIES.map((c) => {
      const pages = M.data.pages.filter((pg) => pg.category === c.id);
      return pages.length ? h('optgroup', { label: c.name }, pages.map((pg) => h('option', { value: pg.id }, pg.title))) : null;
    });
    return h('div', { class: 'sel-wiki' },
      same ? h('button', { type: 'button', class: 'btn btn-s btn-gilt', 'data-focus': 'world-link-same', onclick: () => relink({ page: same.id }) }, 'Link to the wiki page “' + same.title + '”') : null,
      !same && own ? h('button', { type: 'button', class: 'btn btn-s', 'data-focus': 'world-start-page', onclick: startPage }, 'Start a wiki page for it') : null,
      M.data.pages.length ? h('select', { class: 'field', 'aria-label': 'Link it to a wiki page', 'data-focus': 'world-link', onchange: (e) => { if (e.target.value) relink({ page: e.target.value }); } },
        h('option', { value: '' }, 'Link it to a wiki page…'), groups) : null);
  }

  async function setWorldField(wd, changes) {
    Object.assign(wd, changes);
    if ('form' in changes && wd.id === M.world) M.cam = clampCam(M.cam);
    redraw('side');
    await save('worlds', wd.id, changes);
    redraw('side');
  }

  async function rerollWorld(wd) {
    const was = wd.ver || 0;
    const item = await save('worlds', wd.id, { ver: was + 1 });
    if (!item) return;
    redraw('side');
    showToast('Made another version of ' + worldName(item) + '.', async () => {
      if (await save('worlds', wd.id, { ver: was })) redraw('side');
    });
  }

  function drawWorldList() {
    const focused = M.worlds.get(M.world), planet = focused.kind === 'moon' ? M.worlds.get(focused.parent) || focused : focused;
    const go = (wd) => h('button', { type: 'button', class: 'linkish world-go', 'aria-current': wd.id === M.world ? 'true' : null, 'data-focus': 'wl-' + wd.id, onclick: () => focusWorld(wd.id) },
      h('span', { class: 'world-dot', style: 'background:' + lookColor(wd), 'aria-hidden': 'true' }), worldName(wd));
    fill(M.el.index, h('h2', { class: 'h2' }, 'The worlds'),
      h('ul', { class: 'world-list' }, M.data.worlds.filter((x) => x.kind !== 'moon').map((p) => {
        const moons = M.data.worlds.filter((x) => x.kind === 'moon' && x.parent === p.id);
        return h('li', null, go(p), moons.length ? h('ul', null, moons.map((mn) => h('li', null, go(mn)))) : null);
      })),
      h('div', { class: 'row world-add' },
        h('button', { type: 'button', class: 'btn', 'data-focus': 'add-moon', onclick: () => addWorld('moon', planet.id) }, 'Add a moon to ' + worldName(planet)),
        h('button', { type: 'button', class: 'btn', 'data-focus': 'add-planet', onclick: () => addWorld('planet') }, 'Add a planet')));
  }

  async function addWorld(kind, parent) {
    try {
      const r = await App.api('POST', '/api/map/worlds', kind === 'moon' ? { kind, parent } : { kind });
      if (!M) return;
      M.data.worlds.push(r.item);
      M.worlds.set(r.item.id, r.item);
      focusWorld(r.item.id);
      redraw('side');
    } catch (e) {
      App.toast(e.message);
    }
  }

  /* ---------- The night sky ---------- */

  function openSky() {
    if (M.sky) return;
    stopFly();
    M.flight = null;
    if (M.panel) closePanel();
    const kept = keep.get(localStorage, 'wpt-map-sky', {}), num = (v, d) => (Number.isFinite(v) ? v : d);
    M.sky = { az: num(kept.az, 180), alt: L.clamp(num(kept.alt, 38), 3, 89), fov: num(kept.fov, 100), hour: num(kept.hour, 0), turn: false, tool: 'look', draft: null, edit: null, sel: null, mouse: null, hit: null, view: null, last: 0 };
    if (!Number.isFinite(kept.hour)) {
      const big = othersFrom(M.world).sort((a, b) => b.size - a.size)[0];
      if (big) lookToward(big.ra, big.dec);
    }
    setSkyTool('look');
    redraw('side');
    M.el.svg.focus({ preventScroll: true });
  }
  function closeSky() {
    if (!M.sky) return;
    keepSky();
    if (M.panel) closePanel();
    M.sky = null;
    redraw('side');
    M.el.svg.focus({ preventScroll: true });
  }
  function keepSky() {
    const sk = M && M.sky;
    if (sk) keep.set(localStorage, 'wpt-map-sky', { az: L.f1(sk.az), alt: L.f1(sk.alt), fov: L.f1(sk.fov), hour: L.f1(sk.hour) });
  }
  // Looking round, drawing stars or erasing them. Leaving the drawing finishes it.
  function setSkyTool(id) {
    const sk = M.sky;
    if (!sk) return;
    if (sk.tool === 'draw' && id !== 'draw' && sk.draft) {
      if (sk.edit || sk.draft.pts.length >= 2) finishDraft();
      else sk.draft = null;
    }
    // Drawing starts a new constellation (unless one is being added to), so none is picked.
    if (id === 'draw' && !sk.edit && sk.sel) { sk.sel = null; redraw('side'); }
    sk.tool = id;
    for (const [t] of SKY_TOOLS) M.el['sky_' + t].setAttribute('aria-pressed', t === id ? 'true' : 'false');
    redraw();
  }
  const starSky = () => M.starSky || (M.starSky = S.stars(L.hash('the far stars')));
  const consHere = () => M.data.constellations.filter((c) => (c.world || HOME_ID) === M.world);

  // The other worlds seen from this one, among the stars: along the band the planets keep to,
  // as big as they look from here, and lit as much as the sun lights the side facing here.
  function othersFrom(id) {
    const lay = S.layout(M.data.worlds, spaceTime()), me = lay.worlds.get(id), out = [], eps = 23.4 * DEG;
    if (!me) return out;
    for (const wd of M.data.worlds) {
      const p = lay.worlds.get(wd.id);
      if (wd.id === id || !p) continue;
      const dx = p.x - me.x, dy = (p.y - me.y) / S.TILT, d = Math.hypot(dx, dy) || 1;
      const lam = Math.atan2(dy, dx), beta = ((L.hash(wd.id + '#tilt') % 1000) / 1000 - 0.5) * 0.16;
      const dec = Math.asin(L.clamp(Math.sin(beta) * Math.cos(eps) + Math.cos(beta) * Math.sin(eps) * Math.sin(lam), -1, 1));
      const ra = Math.atan2(Math.sin(lam) * Math.cos(eps) - Math.tan(beta) * Math.sin(eps), Math.cos(lam));
      const sx = -p.x, sy = -p.y / S.TILT, sl = Math.hypot(sx, sy) || 1, cosA = (sx * -dx + sy * -dy) / (sl * d);
      out.push({ id: wd.id, name: worldName(wd), look: wd.look, ra: (ra / DEG + 360) % 360, dec: dec / DEG, size: L.clamp(2 * Math.atan(p.ext / d) / DEG * 0.3, 0.35, 10), lit: (1 + cosA) / 2 });
    }
    return out;
  }

  function drawSkyNow() {
    const sk = M.sky, now = performance.now();
    if (sk.turn && !reduced.matches) { if (sk.last) sk.hour = (sk.hour + (now - sk.last) / 1000 * 3) % 360; sk.last = now; } else sk.last = 0;
    M.ctx.setTransform(M.dpr, 0, 0, M.dpr, 0, 0);
    const V = sk.view = S.skyView({ az: sk.az, alt: sk.alt, fov: sk.fov, w: M.box.w, h: M.box.h, hour: sk.hour });
    sk.hit = S.drawSky(M.ctx, {
      view: V, sky: starSky(), seed: (L.hash(M.world) % 1000) / 100, constellations: consHere().filter((c) => c.id !== sk.edit), sel: sk.sel,
      draft: sk.draft, mouse: sk.tool === 'draw' ? sk.mouse : null, others: othersFrom(M.world), C: colors()
    });
    const hr = M.el.hour, hv = Math.round(sk.hour) % 360;
    if (hr && hr.isConnected && document.activeElement !== hr && Number(hr.value) !== hv) hr.value = String(hv);
  }

  function skyDown(e) {
    M.ptr = { id: e.pointerId, sx: e.clientX, sy: e.clientY, sky: true, moved: false, az0: M.sky.az, alt0: M.sky.alt };
    try { M.el.svg.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
  }
  // Dragging the sky looks round it (the stars stay under the pointer, about).
  function skyMove(e) {
    const sk = M.sky, rect = M.el.box.getBoundingClientRect(), p = M.ptr;
    sk.mouse = [e.clientX - rect.left, e.clientY - rect.top];
    if (!p || p.id !== e.pointerId) { if (sk.draft) redraw(); return; }
    const dx = e.clientX - p.sx, dy = e.clientY - p.sy;
    if (!p.moved && Math.hypot(dx, dy) > 4) p.moved = true;
    if (!p.moved || !sk.view) return;
    const dpp = 1 / sk.view.scale / DEG;
    sk.az = ((p.az0 - dx * dpp) % 360 + 360) % 360;
    sk.alt = L.clamp(p.alt0 + dy * dpp, 3, 89);
    redraw();
  }
  function skyUp(e, p, cancelled) {
    if (p.moved) { keepSky(); redraw(); return; }
    if (cancelled) return;
    const sk = M.sky, rect = M.el.box.getBoundingClientRect(), x = e.clientX - rect.left, y = e.clientY - rect.top;
    if (sk.tool === 'draw') { addDraftPoint(x, y); return; }
    const hit = conHit(x, y);
    if (sk.tool === 'erase') { if (hit) eraseItem('constellations', hit); return; }
    if (hit !== sk.sel) { sk.sel = hit; redraw('side'); }
  }
  function skyDouble() {
    if (M.sky.tool === 'draw') finishDraft();
  }
  function skyKey(e) {
    const sk = M.sky, k = e.key;
    if (k === 'Escape') {
      e.preventDefault();
      if (M.panel) closePanel();
      else if (sk.draft) { sk.draft = null; sk.edit = null; redraw('side'); }
      else if (sk.sel) { sk.sel = null; redraw('side'); }
      else closeSky();
      return;
    }
    if (sk.draft && (k === 'Backspace' || k === 'Delete')) { e.preventDefault(); dropLast(); return; }
    if (sk.draft && k === 'Enter') { e.preventDefault(); finishDraft(); return; }
    if (sk.sel && (k === 'Backspace' || k === 'Delete')) { e.preventDefault(); eraseItem('constellations', sk.sel); return; }
    const look = (daz, dalt) => { e.preventDefault(); sk.az = ((sk.az + daz) % 360 + 360) % 360; sk.alt = L.clamp(sk.alt + dalt, 3, 89); keepSky(); redraw(); };
    const st = sk.fov / 8;
    if (k === 'ArrowLeft') look(-st, 0);
    else if (k === 'ArrowRight') look(st, 0);
    else if (k === 'ArrowUp') look(0, st);
    else if (k === 'ArrowDown') look(0, -st);
    else if (k === '+' || k === '=') { e.preventDefault(); zoomBy(1.4); }
    else if (k === '-' || k === '_') { e.preventDefault(); zoomBy(1 / 1.4); }
  }

  // A click while drawing stars joins the last star to the one clicked: one already in the
  // drawing, a star of the sky, or a new star just where you click.
  function addDraftPoint(x, y) {
    const sk = M.sky, V = sk.view;
    if (!V) return;
    const d = sk.draft || (sk.draft = { pts: [], links: [], last: null, steps: [] });
    let idx = -1, bd = 12, added = false, link = null;
    d.pts.forEach((p, i) => {
      const q = V.screen(V.local(p[0], p[1]));
      if (!q[2]) return;
      const dd = Math.hypot(q[0] - x, q[1] - y);
      if (dd < bd) { bd = dd; idx = i; }
    });
    if (idx < 0) {
      if (d.pts.length >= 200) { App.toast('A constellation can have up to 200 stars.'); return; }
      let best = null, score = 14;
      for (const st of sk.hit ? sk.hit.stars : []) {
        const sc = Math.hypot(st[0] - x, st[1] - y) - st[4] * 6;
        if (sc < score) { score = sc; best = st; }
      }
      const at = best ? [best[2], best[3]] : V.toSky(V.direction(x, y));
      d.pts.push([Math.round(at[0] * 100) / 100, Math.round(at[1] * 100) / 100]);
      idx = d.pts.length - 1;
      added = true;
    }
    if (d.last != null && d.last !== idx && !d.links.some(([a, b]) => (a === d.last && b === idx) || (a === idx && b === d.last))) {
      if (d.links.length >= 400) App.toast('A constellation can have up to 400 lines.');
      else { link = [d.last, idx]; d.links.push(link); }
    }
    d.steps.push({ added, link, last: d.last });
    d.last = idx;
    redraw();
  }
  // Backspace while drawing: takes back the last click.
  function dropLast() {
    const sk = M.sky, d = sk.draft, st = d && d.steps.pop();
    if (!st) { if (d && !sk.edit) sk.draft = null; redraw(); return; }
    if (st.link) d.links.pop();
    if (st.added) d.pts.pop();
    d.last = st.last;
    if (!d.pts.length && !sk.edit) sk.draft = null;
    redraw();
  }
  async function finishDraft() {
    const sk = M.sky, d = sk && sk.draft;
    if (!d) return;
    if (sk.edit) {
      const id = sk.edit, c = M.data.constellations.find((x) => x.id === id);
      sk.draft = null;
      sk.edit = null;
      sk.sel = id;
      if (sk.tool === 'draw') setSkyTool('look');
      if (c && d.pts.length) {
        c.pts = d.pts;
        c.links = d.links;
        await save('constellations', id, { pts: d.pts, links: d.links });
      }
      redraw('side');
      return;
    }
    if (d.pts.length < 2) { sk.draft = null; redraw(); return; }
    openStarsPanel();
  }
  // Where a panel about the stars being drawn goes: beside them.
  function draftSpot() {
    const sk = M.sky, V = sk.view, d = sk.draft, xs = [];
    if (V && d) for (const p of d.pts) { const q = V.screen(V.local(p[0], p[1])); if (q[2]) xs.push([q[0], q[1]]); }
    if (!xs.length) return [M.box.w / 2, M.box.h / 2];
    return [Math.max(...xs.map((q) => q[0])), xs.reduce((n, q) => n + q[1], 0) / xs.length];
  }
  function openStarsPanel() {
    const d = M.sky.draft;
    if (M.panel) closePanel();
    const name = h('input', { class: 'field', type: 'text', maxlength: '120', placeholder: 'Unnamed stars' });
    const keepIt = async () => {
      const nm = name.value.trim();
      closePanel();
      M.el.svg.focus({ preventScroll: true });
      try {
        const r = await App.api('POST', '/api/map/constellations', { world: M.world, name: nm, pts: d.pts, links: d.links });
        if (!M) return;
        M.data.constellations.push(r.item);
        if (M.sky) {
          if (M.sky.draft === d) M.sky.draft = null;
          M.sky.sel = r.item.id;
          setSkyTool('look');
        }
        redraw('side');
      } catch (e) {
        App.toast(e.message);
      }
    };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); keepIt(); } });
    const el = h('section', { class: 'panel chooser', 'aria-labelledby': 'stars-h' },
      h('h2', { id: 'stars-h' }, 'Name these stars'),
      h('label', { class: 'pin-field' }, 'The constellation’s name', name),
      h('div', { class: 'ch-more' }, h('button', { type: 'button', class: 'btn btn-p', onclick: keepIt }, 'Keep them'),
        h('button', { type: 'button', class: 'btn', onclick: () => { closePanel(); M.el.svg.focus({ preventScroll: true }); } }, 'Keep drawing')));
    panelKeys(el);
    M.panel = { type: 'stars', el, xy: draftSpot() };
    M.el.box.append(el);
    drawPanels();
    name.focus({ preventScroll: true });
  }

  // The constellation under a point of the map box: its name, a star or a line of it.
  function conHit(x, y) {
    let best = null, bd = 12;
    for (const c of M.sky.hit ? M.sky.hit.cons : []) {
      if (c.at && Math.abs(c.at[0] - x) < 60 && Math.abs(c.at[1] - y) < 14) return c.id;
      for (const q of c.qs) {
        if (!q[2]) continue;
        const d = Math.hypot(q[0] - x, q[1] - y);
        if (d < bd) { bd = d; best = c.id; }
      }
      for (const [a, b] of c.links) {
        const qa = c.qs[a], qb = c.qs[b];
        if (!qa || !qb || !qa[2] || !qb[2]) continue;
        const d = L.segDist([x, y], qa, qb);
        if (d < Math.min(bd, 7)) { bd = d; best = c.id; }
      }
    }
    return best;
  }

  function drawSkySide() {
    const sk = M.sky, cons = consHere(), sel = sk.sel && cons.find((c) => c.id === sk.sel);
    M.el.hour = h('input', {
      type: 'range', min: '0', max: '359', step: '1', value: String(Math.round(sk.hour) % 360), 'data-focus': 'sky-hour',
      oninput: (e) => {
        sk.hour = Number(e.target.value);
        if (sk.turn) { sk.turn = false; const t = M.el.side.querySelector('[data-focus="sky-turn"]'); if (t) t.checked = false; }
        redraw();
      },
      onchange: keepSky
    });
    fill(M.el.layers, h('h2', { id: 'layers-h', class: 'h2' }, 'The sky over ' + worldName(M.worlds.get(M.world))),
      h('label', { class: 'layer' }, h('input', { type: 'checkbox', checked: sk.turn, 'data-focus': 'sky-turn', onchange: (e) => { sk.turn = e.target.checked; sk.last = 0; redraw(); } }), 'Turn the sky through the night'),
      h('label', { class: 'sel-field' }, 'The hour of the night', M.el.hour));
    fill(M.el.card, sel ? constellationCard(sel) : [
      h('h2', { id: 'sel-h', class: 'h2' }, 'Draw your own stars'),
      h('p', { class: 'small' }, 'Pick “Draw a constellation” (the second tool) and click from star to star; click a star you’ve already joined to carry on from it. Enter or a double-click finishes, and you name it. Each world keeps its own constellations, and they turn with its sky.')]);
    const others = othersFrom(M.world).sort((a, b) => b.size - a.size);
    fill(M.el.index,
      others.length ? [h('h2', { class: 'h2' }, 'Other worlds in its sky'),
        h('ul', { class: 'world-list' }, others.map((ow) => h('li', null, h('button', {
          type: 'button', class: 'linkish world-go', 'data-focus': 'sky-w-' + ow.id, title: 'Turn to look at ' + ow.name, onclick: () => { lookToward(ow.ra, ow.dec); redraw('side'); }
        }, h('span', { class: 'world-dot', style: 'background:' + lookColor(M.worlds.get(ow.id)), 'aria-hidden': 'true' }), ow.name))))] : null,
      cons.length ? [h('h2', { class: 'h2 con-h' }, 'Its constellations'),
        h('ul', { class: 'world-list' }, cons.map((c) => h('li', null, h('button', { type: 'button', class: 'linkish', 'aria-current': c.id === sk.sel ? 'true' : null, 'data-focus': 'con-' + c.id, onclick: () => lookAt(c) }, c.name))))] : null);
  }

  function constellationCard(c) {
    const key = 'constellations:' + c.id + ':name';
    return [
      h('div', { class: 'sel-head' }, h('h2', { id: 'sel-h' }, c.name), h('span', { class: 'chip c-plain' }, c.pts.length === 1 ? 'One star' : c.pts.length + ' stars')),
      h('label', { class: 'sel-field' }, 'Name', h('input', {
        class: 'field', type: 'text', value: c.name, maxlength: '120', 'data-focus': 'con-name',
        oninput: (e) => {
          const input = e.target;
          if (!input.value.trim()) return;
          c.name = input.value;
          const head = M.el.card.querySelector('#sel-h');
          if (head) head.textContent = input.value.trim();
          redraw();
          saveSoon(key, () => input.value.trim() || c.name);
        },
        onchange: () => saveNow(key),
        onkeydown: (e) => { if (e.key === 'Enter') { saveNow(key); redraw('side'); } }
      })),
      h('div', { class: 'row sel-actions' },
        h('button', { type: 'button', class: 'btn', 'data-focus': 'con-more', onclick: () => extendCon(c) }, 'Add stars to it'),
        h('button', { type: 'button', class: 'btn btn-red', onclick: () => eraseItem('constellations', c.id) }, 'Erase'))
    ];
  }

  // Turns to look at a point of the sky (ra, dec), turning the sky to the hour it's highest if
  // it's down.
  function lookToward(ra, dec) {
    const sk = M.sky, view = () => S.skyView({ az: sk.az, alt: sk.alt, fov: sk.fov, w: M.box.w, h: M.box.h, hour: sk.hour });
    let V = view(), aa = V.altAz(V.local(ra, dec));
    if (aa[1] < 8) {
      sk.hour = ((ra % 360) + 360) % 360;
      V = view();
      aa = V.altAz(V.local(ra, dec));
    }
    sk.az = (aa[0] + 360) % 360;
    sk.alt = L.clamp(aa[1], 5, 85);
    keepSky();
  }
  // Turns to look at a constellation.
  function lookAt(c) {
    let x = 0, y = 0, z = 0;
    for (const p of c.pts) { const v = S.skyVec(p[0], p[1]); x += v[0]; y += v[1]; z += v[2]; }
    const mid = S.skyOf([x, y, z]);
    lookToward(mid[0], mid[1]);
    M.sky.sel = c.id;
    redraw('side');
  }

  function extendCon(c) {
    const sk = M.sky;
    sk.draft = { pts: c.pts.map((p) => p.slice()), links: c.links.map((l) => l.slice()), last: null, steps: [] };
    sk.edit = c.id;
    sk.sel = c.id;
    setSkyTool('draw');
    redraw('side');
  }

  window.MapPage = { show, leave };
})();
