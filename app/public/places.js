/*
  Writing Planning Tool: the places on a map that have a picture of their own.

  - Landmarks, on the world's map: a cave, a ruin, a lone tower. Each is drawn as a small picture
    of what it is (MARKS), about the same size on the screen however far in you are.
  - Buildings, on a town's street map: a castle, an academy, a temple. Each is drawn from above,
    as its walls and wings stand (BUILDINGS), as big as the loop you drew for it.

  Both can be told from a name ("Oswin's Cave", "Halden Academy"). Plain functions, given
  atlas.js's geometry (L), for the map page and the tests alike.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Places = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return (L) => {
    /* ---------- Landmarks ---------- */

    // What a landmark can be. Each has its name, the words in a place's name that say it's that
    // (looked for in this order), its picture (on a 24 by 24 grid, its foot at 12, 20.5), and the
    // parts of that which are dark.
    const MARKS = {
      ruins: { name: 'Ruins', words: 'ruin|ruins|ruined|remains|wreckage', icon: 'M5 20.5V9l1.6-2 1.4 1.4L9.500 7v13.500zM14 20.500v-6.500l1.600 1.300L18.500 13v7.500zM3 20.500h18M4.400 11.500h5.700' },
      castle: { name: 'Castle', words: 'castle|castles|fort|fortress|keep|citadel|stronghold|palace|garrison', icon: 'M4 20.500V8h2v1.700h2V8h1.500V4.500h1.700v1.500h1.600V4.500h1.700V8H16v1.700h2V8h2v12.500z', dark: 'M10.200 20.500v-3.700a1.800 1.800 0 0 1 3.600 0v3.700z' },
      tower: { name: 'Tower', words: 'tower|towers|spire|spires|watchtower|turret', icon: 'M8.500 20.500l.9-11.500H7.500V4.500h2v1.700h1.600V4.500h1.800v1.700h1.600V4.500h2V9h-1.900l.9 11.500z', dark: 'M11.200 16v-3.200a.8.8 0 0 1 1.600 0V16z' },
      temple: { name: 'Temple', words: 'temple|temples|church|cathedral|abbey|monastery|chapel|sanctuary|convent|priory', icon: 'M3 9.500L12 4l9 5.500zM5 9.500h14V18H5zM3.500 18h17v2.500h-17zM8.500 9.500V18M15.500 9.500V18', dark: 'M10.500 18v-5h3v5z' },
      shrine: { name: 'Shrine', words: 'shrine|shrines|altar', icon: 'M5.500 10L12 4.500 18.500 10zM7.500 10h9v7h-9zM10.500 17h3v3.500h-3zM7.500 20.500h9', dark: 'M10.400 17v-3a1.600 1.600 0 0 1 3.200 0v3z' },
      lighthouse: { name: 'Lighthouse', words: 'lighthouse|beacon', icon: 'M8.500 20.500L9.800 10h4.400l1.300 10.500zM9.300 10V6.500h5.400V10zM9.300 6.500L12 3.800l2.700 2.700M3 4.500l3.700 1.700M3 11l3.700-1.500M21 4.500l-3.700 1.700M21 11l-3.700-1.500M9.300 14.500h5.400' },
      cave: { name: 'Cave', words: 'cave|caves|cavern|caverns|grotto|den|lair|burrow|hollow', icon: 'M2.500 20.500C3 13 5.500 10.500 8 9c1-3 5-4.500 7.500-1.500 3.500 1.500 5.500 6 6 13z', dark: 'M8 20.500c0-5 1.500-8 4-8s4.200 3 4.200 8z' },
      mine: { name: 'Mine', words: 'mine|mines|quarry|pit|pits|dig', icon: 'M5.500 20.500L15.500 8M18.500 20.500L8.500 8M10.500 4.200c5 .3 9 3.500 10.200 8.300-2.300-3.200-5.700-5.300-9.700-6zM13.500 4.200c-5 .3-9 3.500-10.200 8.300 2.300-3.200 5.700-5.300 9.700-6z' },
      stones: { name: 'Standing stones', words: 'stones|henge|menhir|megalith|circle', icon: 'M3.500 20.500l.7-9 2.600-1.200 1.500 10.200zM9.500 20.500V6.800l2.300-2 2.500 1.400.6 14.300zM16.500 20.500l.4-8 2.200-1.200 1.700 9.200zM2.500 20.500h19' },
      graves: { name: 'Graves', words: 'grave|graves|graveyard|cemetery|tomb|tombs|crypt|crypts|barrow|barrows|mausoleum|catacombs', icon: 'M7 20.500V10a5 5 0 0 1 10 0v10.500zM3.500 20.500h17M12 9v6M9.800 11.200h4.400' },
      monument: { name: 'Monument', words: 'monument|statue|statues|obelisk|memorial|pillar|pillars|colossus', icon: 'M9.800 17.500l.9-11.500L12 3.800 13.300 6l.9 11.500zM7.500 17.500h9v3h-9z' },
      gate: { name: 'Gate', words: 'gate|gates|gateway|portal|portals|arch|door', icon: 'M4.500 20.500V11.500a7.500 7.500 0 0 1 15 0v9H16v-9a4 4 0 0 0-8 0v9z', dark: 'M8 20.500v-9a4 4 0 0 1 8 0v9z' },
      bridge: { name: 'Bridge', words: 'bridge|bridges|crossing|causeway|ford', icon: 'M2.500 11.500c5.500-4.500 13.500-4.500 19 0V16h-3.200c-1-3-3.300-4.300-6.300-4.300S6.700 13 5.700 16H2.500zM3 19.500c1.500-1.200 3 1.200 4.500 0s3 1.200 4.500 0 3 1.200 4.500 0 3 1.200 4.500 0' },
      waterfall: { name: 'Waterfall', words: 'falls|waterfall|waterfalls|cascade|cascades|cataract', icon: 'M2.500 8.500l2.500-3h4l-.5 5 .8 5.500-2.800 2h-4zM21.500 8.500l-2.500-3h-4l.5 5-.8 5.500 2.800 2h4zM10.700 5.500c-.6 4 .6 7 0 11M13.300 5.500c.6 4-.6 7 0 11M12 7v9M8.500 20.500c.8-1.800 2.500-1.800 3.500-.4 1-1.400 2.700-1.400 3.500.4' },
      tree: { name: 'Great tree', words: 'tree|oak|elm|yew|ash tree|willow', icon: 'M10.500 20.500c.7-2 .8-4 .6-6.500H8.500C5 14.500 3 11.500 4.700 9 4 6 7 3.800 9.300 5c1.300-2.300 5-2.300 6 .2 3-.6 5 2.300 3.900 4.800 1 2.500-1 4.500-4 4h-2.200c-.2 2.500 0 4.500.8 6.500zM8 20.500h8.500' },
      mill: { name: 'Mill', words: 'mill|windmill|watermill', icon: 'M8.500 20.500l1.200-10h4.600l1.200 10zM9.700 10.500L12 7.500l2.300 3zM12 9.500L5.500 3.800M12 9.500l6.500-5.700M12 9.500l-6 6M12 9.500l6 6M4.400 5.200l2.300-2.600M17.300 2.600l2.300 2.600M4.900 14.300l2.300 2.400M16.800 16.700l2.300-2.400' },
      inn: { name: 'Inn', words: 'inn|tavern|lodge|waystation|alehouse', icon: 'M2.500 11.500L9 5.500l6.500 6zM4 11.500h10v9H4zM14 8.500h6.500M18.500 8.500v2M16.700 10.500h3.700v4h-3.700z', dark: 'M7.500 20.500v-5h3v5z' },
      camp: { name: 'Camp', words: 'camp|camps|encampment|outpost|tents', icon: 'M2.500 20.500L12 6l9.500 14.500zM12 6l-1.300-2M12 6l1.300-2', dark: 'M9 20.500l3-7 3 7z' },
      wreck: { name: 'Shipwreck', words: 'wreck|shipwreck', icon: 'M3 12.500c1.800 5 4.500 7 9 7 4 0 7-2 9-6.500zM9 13L11.500 4M10.300 8.500l5.700 3M14 13.500l-1 5.500M7.500 13.200l1.700 5.300M2.500 21.500c1.500-1 3 1 4.500 0s3 1 4.500 0 3 1 4.500 0 3 1 4.500 0' },
      other: { name: 'Something else', words: '', icon: 'M12 5l2.200 4.900 5.300.6-3.900 3.600 1.100 5.200L12 16.700l-4.700 2.600 1.100-5.200-3.900-3.600 5.300-.6z' }
    };

    /* ---------- Buildings ---------- */

    // What a building can be. Each has its name, the words in a building's name that say it's
    // that (looked for in this order), how much longer it is than it's deep (long), where in a
    // city the map puts one of its own (near: by the wall, a gate or the water, in the middle or out
    // at the edge; anywhere, when it doesn't say), and how it stands, in a box from -50 to 50 each
    // way with its front at the bottom (plan):
    //   r x y w h   a wing (its middle, and how long and deep it is)
    //   o x y r     something round (r as part of the box's shorter side)
    //   e w h W H   an oval ring, w by h inside and W by H outside
    //   p x y x y…  any other shape, by its corners
    //   g x y w h   a garden, or a green in a court
    //   i x y x y   a line of ink: steps, a roof's ridge, a path
    //   c x y r     a ring of ink: a dome, a pool
    const BUILDINGS = {
      castle: { name: 'Castle', words: 'castle|citadel|fort|fortress|keep|stronghold', long: 1, near: 'wall', plan: 'r 0 -42 84 7|r -42 0 7 84|r 42 0 7 84|r -26 42 32 7|r 26 42 32 7|o -42 -42 11|o 42 -42 11|o -42 42 11|o 42 42 11|o -11 42 7|o 11 42 7|r 0 -8 42 36|o -21 -26 6|o 21 -26 6|o -21 10 6|o 21 10 6|i -10 -8 10 -8|i -21 -26 -10 -8|i -21 10 -10 -8|i 21 -26 10 -8|i 21 10 10 -8' },
      palace: { name: 'Palace', words: 'palace|royal', long: 1.5, plan: 'r 0 -28 98 28|r -40 12 18 74|r 40 12 18 74|r 0 -20 26 44|o 0 -28 12|c 0 -28 7|g 0 25 44 40|i -31 -28 -14 -28|i 14 -28 31 -28|i -40 -14 -40 44|i 40 -14 40 44' },
      manor: { name: 'Manor', words: 'manor|estate|mansion|villa|house', long: 1.35, plan: 'r -34 0 26 84|r 34 0 26 84|r 0 -6 50 34|g 0 -36 34 18|g 0 32 34 28|i -34 -34 -34 34|i 34 -34 34 34|i -30 -6 30 -6' },
      temple: { name: 'Temple', words: 'temple|church|cathedral|abbey|chapel|sanctuary|basilica|monastery|shrine|minster', long: 1.55, near: 'middle', plan: 'r -4 0 78 34|r 16 0 22 88|o 34 0 17|r -41 0 16 48|i -48 0 44 0|i 16 -40 16 40|c 16 0 8' },
      academy: { name: 'Academy', words: 'academy|school|college|university|lyceum|conservatory', long: 1.15, plan: 'r 0 -38 96 24|r 0 38 96 24|r -38 0 20 84|r 38 0 20 84|g 0 0 44 40|o 0 40 14|c 0 40 8|i -38 -38 38 -38|i -38 38 -14 38|i 14 38 38 38|i -38 -38 -38 38|i 38 -38 38 38|i 0 -20 0 20|i -22 0 22 0' },
      library: { name: 'Library', words: 'library|archive|archives|athenaeum', long: 1.3, near: 'middle', plan: 'r 0 -8 90 72|r 0 36 48 18|o 0 -8 26|c 0 -8 26|c 0 -8 17|i -20 30 -20 44|i -10 30 -10 44|i 0 30 0 44|i 10 30 10 44|i 20 30 20 44|i -45 -8 -22 -8|i 22 -8 45 -8' },
      hall: { name: 'Town hall', words: 'town hall|hall|council|senate|courthouse|court', long: 1.55, near: 'middle', plan: 'r 0 -8 96 62|r 0 30 26 34|c 0 32 8|i -30 -8 30 -8|i -48 -39 -30 -8|i -48 23 -30 -8|i 48 -39 30 -8|i 48 23 30 -8' },
      guild: { name: 'Guildhall', words: 'guild|guildhall|company', long: 1.2, near: 'middle', plan: 'r -28 0 38 94|r 16 -28 64 38|g 20 22 50 36|i -28 -28 -28 34|i -28 -28 34 -28' },
      market: { name: 'Market hall', words: 'market|bazaar|exchange|emporium', long: 1.7, near: 'middle', plan: 'r 0 0 94 40|r -38 -40 13 13|r -19 -40 13 13|r 0 -40 13 13|r 19 -40 13 13|r 38 -40 13 13|r -38 40 13 13|r -19 40 13 13|r 0 40 13 13|r 19 40 13 13|r 38 40 13 13|i -34 0 34 0|i -47 -20 -34 0|i -47 20 -34 0|i 47 -20 34 0|i 47 20 34 0' },
      barracks: { name: 'Barracks', words: 'barracks|garrison|watch|guard|guardhouse|armoury|armory', long: 1.3, near: 'gate', plan: 'r 0 -38 96 20|r -40 8 16 76|r 40 8 16 76|i -40 -38 40 -38|i -40 -26 -40 42|i 40 -26 40 42|i -22 -14 22 -14|i 22 -14 22 34|i 22 34 -22 34|i -22 34 -22 -14' },
      arena: { name: 'Arena', words: 'arena|colosseum|coliseum|amphitheatre|amphitheater|stadium|pit', long: 1.3, near: 'edge', plan: 'e 48 44 96 96|i 0 -48 0 -23|i 0 48 0 23|i -48 0 -25 0|i 48 0 25 0|i -34 -34 -17 -16|i 34 -34 17 -16|i -34 34 -17 16|i 34 34 17 16' },
      theatre: { name: 'Theatre', words: 'theatre|theater|playhouse|opera', long: 1.25, near: 'edge', plan: 'p -48 14 -46 -6 -40 -22 -29 -36 -15 -45 0 -48 15 -45 29 -36 40 -22 46 -6 48 14|r 0 30 74 28|i -30 12 -26 -10|i -26 -10 -14 -24|i -14 -24 0 -29|i 0 -29 14 -24|i 14 -24 26 -10|i 26 -10 30 12|i -16 12 -12 -4|i -12 -4 0 -11|i 0 -11 12 -4|i 12 -4 16 12|i -30 30 30 30' },
      inn: { name: 'Inn', words: 'inn|tavern|alehouse|pub|hostel|lodge', long: 1.2, plan: 'r -8 -26 80 38|r 32 14 28 68|r -32 36 26 18|i -36 -26 32 -26|i 32 -26 32 40' },
      infirmary: { name: 'Infirmary', words: 'infirmary|hospital|hospice|healers|healer|healing', long: 1.25, near: 'edge', plan: 'r 0 -8 96 26|r 0 0 26 92|r -38 14 18 58|r 38 14 18 58|i -40 -8 40 -8|i 0 -38 0 38|i -38 -8 -38 36|i 38 -8 38 36' },
      prison: { name: 'Prison', words: 'prison|gaol|jail|dungeon|dungeons|cells', long: 1.05, near: 'wall', plan: 'r 0 -45 96 7|r -45 0 7 96|r 45 0 7 96|r -28 45 40 7|r 28 45 40 7|r 0 0 66 17|r 0 0 17 66|o 0 0 17|c 0 0 9' },
      forge: { name: 'Forge', words: 'forge|smithy|smith|smiths|foundry|workshop|workshops', long: 1.3, near: 'gate', plan: 'r -16 -4 60 78|r 34 14 28 42|c -30 -24 7|c -4 -24 7|i -16 -10 -16 34|i 34 -4 34 32' },
      warehouse: { name: 'Warehouses', words: 'warehouse|warehouses|granary|storehouse|storehouses|depot|stores', long: 1.4, near: 'water', plan: 'r 0 -34 96 26|r 0 0 96 26|r 0 34 96 26|i -44 -34 44 -34|i -44 0 44 0|i -44 34 44 34' },
      stables: { name: 'Stables', words: 'stables|stable|mews|kennels', long: 1.7, near: 'gate', plan: 'r 0 -30 98 34|r -40 14 17 56|i -44 -30 44 -30|i -40 -20 -40 38|i -24 -6 48 -6|i 48 -6 48 44|i 48 44 -24 44' },
      baths: { name: 'Bathhouse', words: 'bathhouse|baths|bath|springs|pools', long: 1.3, near: 'water', plan: 'r 0 0 96 70|o 0 -34 20|c -24 4 17|c 24 4 17|i -7 4 7 4' },
      tower: { name: 'Tower', words: 'tower|spire|observatory|belfry|minaret', long: 1, plan: 'r 0 28 34 34|o 0 -6 38|c 0 -6 25|c 0 -6 10' },
      graves: { name: 'Graveyard', words: 'graveyard|cemetery|crypt|crypts|mausoleum|tomb|tombs|graves', long: 1.3, plan: 'g 0 0 98 98|r 24 -22 32 26|r 24 -4 12 14|i -36 -36 -36 -24|i -18 -36 -18 -24|i 0 -36 0 -24|i -36 -8 -36 4|i -18 -8 -18 4|i 0 -8 0 4|i -36 20 -36 32|i -18 20 -18 32|i 0 20 0 32|i 18 20 18 32|i 36 20 36 32' },
      house: { name: 'House', words: 'cottage|hovel|home|farmhouse', long: 1.15, plan: 'r 0 0 96 94|i -20 0 20 0|i -48 -47 -20 0|i -48 47 -20 0|i 48 -47 20 0|i 48 47 20 0' },
      other: { name: 'Something else', words: '', long: 1.35, plan: 'r 0 0 96 80|i -22 0 22 0|i -48 -40 -22 0|i -48 40 -22 0|i 48 -40 22 0|i 48 40 22 0' }
    };
    for (const id in BUILDINGS) BUILDINGS[id].plan = BUILDINGS[id].plan.split('|').map((x) => { const [what, ...n] = x.split(' '); return [what].concat(n.map(Number)); });

    // A building as it stands: { at (its middle), w, d (how long and deep it is), ang (how it's
    // turned) } on the map, as { solid, ink, shade, green } (SVG paths: its walls and wings, the
    // lines on them, the sides of its roofs that are away from the light, its gardens), ring (its
    // corners) and r (from its middle to them). f writes a number.
    function standing(type, { at, w, d, ang }, f) {
      const ca = Math.cos(ang), sa = Math.sin(ang), least = Math.min(w, d), out = { solid: '', ink: '', shade: '', green: '', ring: L.rect(at, w, d, ang), r: Math.hypot(w, d) / 2 };
      const put = (x, y) => { const X = x / 100 * w, Y = y / 100 * d; return [at[0] + X * ca - Y * sa, at[1] + X * sa + Y * ca]; };
      const oval = (x, y, rx, ry, back) => Array.from({ length: 24 }, (_, i) => { const t = (back ? -i : i) * Math.PI / 12, X = x / 100 * w + Math.cos(t) * rx, Y = y / 100 * d + Math.sin(t) * ry; return [at[0] + X * ca - Y * sa, at[1] + X * sa + Y * ca]; });
      const box = (x, y, bw, bh) => [put(x - bw / 2, y - bh / 2), put(x + bw / 2, y - bh / 2), put(x + bw / 2, y + bh / 2), put(x - bw / 2, y + bh / 2)];
      // (the half of something round that's away from the light, or towards it)
      const half = (pts, m, lit) => pts.filter((p) => ((p[0] - m[0]) * L.LIGHT[0] + (p[1] - m[1]) * L.LIGHT[1] > 0) === lit), from = (arc) => { const i = arc.findIndex((p, k) => k && L.dist(p, arc[k - 1]) > least / 6); return i < 0 ? arc : arc.slice(i).concat(arc.slice(0, i)); };
      // (every solid part goes round the same way, so that where two overlap they're one)
      for (const [what, ...n] of BUILDINGS[type].plan) {
        if (what === 'r') {
          const k = box(...n);
          out.solid += L.pathOf(k, true, f);
          out.shade += L.hipped(put(n[0], n[1]), n[2] / 100 * w, n[3] / 100 * d, ang, k).dark.map((l) => L.pathOf(l, true, f)).join('');
        } else if (what === 'o') {
          const k = oval(n[0], n[1], n[2] / 100 * least, n[2] / 100 * least);
          out.solid += L.pathOf(k, true, f);
          out.shade += L.pathOf(half(k, put(n[0], n[1]), false), true, f);
        } else if (what === 'e') {
          const k = oval(0, 0, n[2] / 200 * w, n[3] / 200 * d), hole = oval(0, 0, n[0] / 200 * w, n[1] / 200 * d, true);
          out.solid += L.pathOf(k, true, f) + L.pathOf(hole, true, f);
          out.shade += L.pathOf(from(half(k, at, true)).concat(from(half(hole, at, true))), true, f); // (its seats slope in to the middle)
        }
        else if (what === 'p') out.solid += L.pathOf(Array.from({ length: n.length / 2 }, (_, i) => put(n[i * 2], n[i * 2 + 1])), true, f);
        else if (what === 'g') out.green += L.pathOf(box(...n), true, f);
        else if (what === 'i') out.ink += L.pathOf([put(n[0], n[1]), put(n[2], n[3])], false, f);
        else if (what === 'c') out.ink += L.pathOf(oval(n[0], n[1], n[2] / 100 * least, n[2] / 100 * least), true, f);
      }
      return out;
    }

    // The box that goes round an outline most closely, turned as it lies: { at, w, d (w the longer), ang }.
    function boxRound(pts) {
      let best = null;
      for (let i = 0; i < 45; i++) {
        const ang = i * Math.PI / 90, ca = Math.cos(ang), sa = Math.sin(ang), bb = L.bbox(pts.map((p) => [p[0] * ca + p[1] * sa, p[1] * ca - p[0] * sa])), w = bb[2] - bb[0], d = bb[3] - bb[1];
        if (best && w * d >= best.w * best.d * 0.999) continue;
        const x = (bb[0] + bb[2]) / 2, y = (bb[1] + bb[3]) / 2;
        best = { at: [x * ca - y * sa, x * sa + y * ca], w, d, ang };
      }
      return best.w >= best.d ? best : Object.assign(best, { w: best.d, d: best.w, ang: best.ang + Math.PI / 2 });
    }
    // The biggest that kind of building that fits a box, near enough its own shape, and at least so long.
    function fitted(type, box, least) {
      const { long } = BUILDINGS[type], is = box.w / box.d, want = L.clamp(is, long * 0.75, long * 1.35);
      let w = is > want ? box.d * want : box.w, d = w / want;
      if (w < least) { d *= least / w; w = least; }
      return Object.assign({}, box, { w, d });
    }

    /* ---------- What a name says ---------- */

    const told = (kinds) => Object.keys(kinds).filter((id) => kinds[id].words).map((id) => [id, new RegExp('\\b(' + kinds[id].words + ')\\b', 'i')]);
    const markWords = told(MARKS), buildingWords = told(BUILDINGS), said = (words, name) => { const hit = name && words.find(([, re]) => re.test(name)); return hit ? hit[0] : null; };

    return { MARKS, BUILDINGS, standing, boxRound, fitted, markNamed: (name) => said(markWords, name), buildingNamed: (name) => said(buildingWords, name) };
  };
});
