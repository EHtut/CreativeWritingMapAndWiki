/*
  Writing Planning Tool: what's inside a building.

  Zoom all the way in on a building and its roof gives way to its rooms. inside() lays them out: a
  great building's from the plan of its kind (PLANS), which fits the wings places.js gives it, and a
  house's by its size, with the trade of whoever lives there. Then doors go between the rooms, so
  that every one can be reached, windows into the outer walls, and into each room what belongs in
  it (ROOMS, FURNISH), clear of its doors. It's grown from the building's seed, so it's always the same.

  Lengths are in map units, in the building's own frame: x along its front, y from its back to its
  front, 0, 0 in its middle. What comes out is on the map.

  Plain functions, given atlas.js's geometry (L), for the map page and the tests alike.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Interiors = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return (L) => {
    // The kinds of room: what it's called, its floor, what it is to its neighbours (* for one you go
    // through to others, + for one that's open to them), and what stands in it.
    const ROOMS = {};
    for (const line of `living|Living room|wood|*|hearth rug table shelves chest
parlour|Parlour|wood|*|hearth rug roundtable shelves
passage|Passage|wood|*|
landing|Landing|wood|*|chest
kitchen|Kitchen|stone||oven table shelves barrels sacks
larder|Larder|stone||shelves barrels sacks
bed|Bedchamber|wood||doublebed chest wardrobe rug
beds|Children’s room|wood||bed bed chest
study|Study|wood||desk shelves shelves rug
gallery|Long gallery|wood|*|hearth rug bench shelves chest
store|Store|earth||crates barrels sacks shelves
cellar|Cellar|stone|*|barrels crates barrels shelves
loft|Loft|wood||sacks crates chest
bakery|Bakery|stone|*|oven oven counter table sacks
weaver|Weaver’s shop|wood|*|loom loom shelves chest
potter|Pottery|stone|*|oven wheel wheel shelves
cooper|Cooperage|wood|*|bench barrels barrels crates
butcher|Butcher’s shop|stone|*|counter table rack
apothecary|Apothecary|wood|*|counter shelves shelves stills
tailor|Tailor’s shop|wood|*|table rack chest shelves
cobbler|Cobbler’s shop|wood|*|bench shelves rack
joiner|Joiner’s shop|wood|*|bench bench crates
chandler|Candlemaker’s shop|stone|*|vats table rack
scribe|Scribe’s office|wood|*|desk desk shelves
grocer|General store|wood|*|counter shelves crates barrels
great|Great hall|stone|*|hearth pillars longtable longtable
throne|Throne room|stone|*|throne pillars
lord|Great chamber|wood||bigbed hearth wardrobe desk rug
solar|Solar|wood||hearth rug roundtable shelves
guard|Guardroom|stone|*|rack table bed
armoury|Armoury|stone||rack rack rack chest
gaol|Cell|stone||cot
chapel|Chapel|stone||altar pews
porch|Porch|stone|*|
foyer|Entrance hall|stone|*|flight
nave|Nave|stone|*|pews
crossing|Crossing|stone|*+|
chancel|Chancel|stone|+|altar
vestry|Vestry|wood||wardrobe chest table
bells|Belfry|wood||bell bell
crypt|Crypt|stone|*|tombs
tomb|Tomb|stone||tombs
class|Lecture room|wood||lectern desks
stacks|Book stacks|wood|*|stacks
reading|Reading room|wood|*+|ringtable
council|Council chamber|wood|*|hearth bigtable shelves
court|Courtroom|wood|*|judge pews
office|Office|wood||desk shelves chest
archive|Archive|stone||stacks
counting|Counting house|wood||desk chest shelves chest
trade|Trading floor|stone|*|pillars booths
stall|Stall|wood||booths
dorm|Dormitory|wood|*|bunks
mess|Dining hall|stone|*|hearth longtable longtable
fighters|Fighters’ room|stone||rack bench cot
beasts|Beast pens|earth||pens
stage|Stage|wood|+|
dress|Dressing room|wood||table wardrobe rack
tap|Taproom|wood|*|bar hearth roundtable roundtable roundtable
guest|Guest room|wood||bed chest desk
ward|Ward|stone|*|bunks
herbs|Herb room|wood||stills shelves shelves table
smithy|Smithy|stone|*|forge anvil anvil trough rack
goods|Storehouse|wood|*|crates crates barrels crates sacks
pens|Stalls|earth|*|pens
tack|Tack room|wood||rack shelves chest
hay|Hay store|earth||sacks sacks crates
pool|Great pool|tile|*|pool
hot|Hot room|tile||pool
cold|Cold plunge|tile||pool
robe|Changing room|tile|*|bench bench shelves
rest|Resting room|tile||bed bed rug
furnace|Furnace|stone||oven sacks barrels
round|Tower room|stone|*|spiral hearth table shelves chest desk rack
obs|Observatory|wood|*|spiral glass desk
stair|Stairs|stone|*|steps
turret|Turret|stone||spiral
walk|Passage|stone|*|
wine|Wine cellar|stone||barrels barrels barrels crates
treasury|Treasury|stone||chest chest chest shelves
seats|Seats|wood||
pit|Arena floor|sand|*|`.split('\n')) { const [id, name, floor, way, set] = line.split('|'); ROOMS[id] = { name, floor, through: way.includes('*'), open: way.includes('+'), set: set ? set.split(' ') : [] }; }

    // The floors of the great buildings: the ground floor / the one above / the cellar, each a list of
    // rooms: what it is, and x, y, how wide and how deep, or x, y and r for a round one. They're in a
    // box from -50 to 50 each way, as the wings in places.js are, with the front at the bottom. ! is
    // the room with the front door, in its front wall, and < one with it in its left wall. =
    // before the first room is for a kind that's the same on both sides, so it can be the other way round.
    const PLANS = {
      castle: '=!great -6 0 30 20|kitchen 15 0 12 20|chapel -14 -18 14 16|armoury 0 -18 14 16|store 14 -18 14 16|walk 0 -42 84 7|walk -42 0 7 84|walk 42 0 7 84|walk -26 42 32 7|walk 26 42 32 7|turret -21 -26 6|turret 21 -26 6|turret -21 10 6|turret 21 10 6|guard -42 -42 11|guard 42 -42 11|guard -42 42 11|gaol 42 42 11|guard -11 42 7|guard 11 42 7/lord -10 0 22 20|solar 11 0 20 20|bed -14 -18 14 16|landing 0 -18 14 16|office 14 -18 14 16|turret -21 -26 6|turret 21 -26 6|turret -21 10 6|turret 21 10 6|round -42 -42 11|round 42 -42 11|round -42 42 11|round 42 42 11/walk 0 -7 42 6|gaol -15.75 3 10.5 14|gaol -5.25 3 10.5 14|gaol 5.25 3 10.5 14|gaol 15.75 3 10.5 14|wine -10.5 -18 21 16|treasury 10.5 -18 21 16|turret -21 -26 6',
      palace: '=!throne 0 -20 26 44|council -22 -28 18 28|mess 22 -28 18 28|study -40 -28 18 28|kitchen 40 -28 18 28|stair -40 -8 18 12|guest -40 12.25 18 28.5|guest -40 37.75 18 22.5|guard 40 -1 18 26|dorm 40 21 18 18|store 40 39.5 18 19/solar 0 -9 26 22|lord 0 -31 26 22|bed -22 -28 18 28|bed 22 -28 18 28|landing -40 -28 18 28|study 40 -28 18 28|stair -40 -8 18 12|bed -40 12.25 18 28.5|bed -40 37.75 18 22.5|dorm 40 8 18 44|loft 40 39.5 18 19/cellar 0 -28 26 28|wine -22 -28 18 28|treasury 22 -28 18 28|store -40 -28 18 28|stair -40 -8 18 12',
      manor: '=!great 0 -6 42 34|kitchen -34 -28 26 28|larder -34 -7 26 14|dorm -34 21 26 42|study 34 -28 26 28|stair 34 -7 26 14|parlour 34 21 26 42/gallery 0 -6 42 34|bed -34 -28 26 28|landing -34 -7 26 14|bed -34 21 26 42|bed 34 -28 26 28|stair 34 -7 26 14|lord 34 21 26 42/stair 34 -7 26 14|wine 34 -28 26 28|cellar 34 21 26 42',
      temple: '<porch -41 0 16 48|nave -14 0 38 34|crossing 16 0 22 34|chapel 16 -30.5 22 27|vestry 16 30.5 22 27|chancel 34 0 17/bells -41 0 16 48/crypt -14 0 38 34|crypt 16 0 22 34|tomb 34 0 17',
      academy: '=class -36 -38 24 24|class -12 -38 24 24|class 12 -38 24 24|class 36 -38 24 24|stacks -38 0 20 52|mess 38 0 20 52|office -39 38 18 24|guard -21 38 18 24|store 21 38 18 24|kitchen 39 38 18 24|!round 0 40 14/dorm -24 -38 48 24|dorm 24 -38 48 24|study -38 -13 20 26|study -38 13 20 26|herbs 38 -13 20 26|office 38 13 20 26|bed -39 38 18 24|bed -21 38 18 24|bed 21 38 18 24|bed 39 38 18 24|obs 0 40 14/archive -21 38 18 24|store 21 38 18 24|round 0 40 14',
      library: '=stacks -32.5 -26 25 36|stacks -32.5 10 25 36|stacks 32.5 -26 25 36|archive 32.5 10 25 36|walk 0 -8 40 72|!foyer 0 36.5 48 17|reading 0 -8 26/stacks -32.5 -8 25 72|office 32.5 -26 25 36|study 32.5 10 25 36|walk 0 -8 40 72|stair 0 36.5 48 17/archive -32.5 -8 25 72|archive 32.5 -8 25 72|walk 0 -8 40 72|stair 0 36.5 48 17',
      hall: '=!foyer 0 35 26 24|council 0 -8 44 62|office -35 -23.5 26 31|counting -35 7.5 26 31|archive 35 -23.5 26 31|guard 35 7.5 26 31/stair 0 35 26 24|court 0 -8 44 62|office -35 -23.5 26 31|study -35 7.5 26 31|office 35 -23.5 26 31|study 35 7.5 26 31/stair 0 35 26 24|walk 0 8 44 30|archive 0 -23 44 32|gaol -35 -23.5 26 31|gaol -35 7.5 26 31|gaol 35 -23.5 26 31|gaol 35 7.5 26 31',
      guild: '!trade -28 14 38 66|office -28 -33 38 28|stair -3 -28 12 38|great 25.5 -28 45 38/guest -28 30.5 38 33|guest -28 -2.5 38 33|office -28 -33 38 28|stair -3 -28 12 38|council 25.5 -28 45 38/stair -3 -28 12 38|treasury -28 -28 38 38|wine 25.5 -28 45 38',
      market: '=!trade 0 0 94 40|stall -38 -40 13 13|stall -19 -40 13 13|stall 0 -40 13 13|stall 19 -40 13 13|stall 38 -40 13 13|stall -38 40 13 13|stall -19 40 13 13|stall 0 40 13 13|stall 19 40 13 13|stall 38 40 13 13/counting -31.5 0 31 40|landing 0 0 32 40|goods 31.5 0 31 40/goods -23.5 0 47 40|store 23.5 0 47 40',
      barracks: '=!mess -20 -38 56 20|office 19 -38 22 20|armoury 39 -38 18 20|dorm -40 -9.5 16 37|dorm -40 27.5 16 37|guard 40 -9.5 16 37|dorm 40 27.5 16 37/dorm -20 -38 56 20|study 19 -38 22 20|bed 39 -38 18 20|dorm -40 9 16 74|dorm 40 9 16 74/gaol -34 -38 28 20|walk -13 -38 14 20|store 1 -38 14 20',
      arena: '!pit 0 0 48 44//walk 0 0 10 40|beasts -14 0 18 40|fighters 14 0 18 40',
      theatre: 'stage 0 24 44 16|dress -29.5 24 15 16|store 29.5 24 15 16|!foyer 0 38 74 12/dress -18.5 30 37 28|loft 18.5 30 37 28',
      inn: 'stair -43 -26 10 38|!tap -14 -26 48 38|kitchen 21 -26 22 38|larder 39 -13.5 14 13|guest 32 6.75 28 27.5|guest 32 34.25 28 27.5|pens -32 36 26 18/stair -43 -26 10 38|landing -14 -11 48 8|guest -30 -30 16 30|guest -14 -30 16 30|guest 2 -30 16 30|bed 21 -26 22 38|loft 39 -13.5 14 13|guest 32 6.75 28 27.5|guest 32 34.25 28 27.5/stair -43 -26 10 38|wine -14 -26 48 38',
      infirmary: '=chapel 0 -33.5 26 25|crossing 0 -8 26 26|!foyer 0 25.5 26 41|ward -30.5 -8 35 26|ward 30.5 -8 35 26|dorm -38 24 18 38|herbs 38 24 18 38/office 0 -33.5 26 25|landing 0 -8 26 26|stair 0 25.5 26 41|ward -30.5 -8 35 26|ward 30.5 -8 35 26|bed -38 24 18 38|study 38 24 18 38/stair 0 25.5 26 41|crypt 0 -8 26 26|store -30.5 -8 35 26',
      prison: '=walk 0 -45 96 7|walk -45 0 7 96|walk 45 0 7 96|guard -28 45 40 7|office 28 45 40 7|passage -24.5 -6 17 5|gaol -28.75 2.5 8.5 12|gaol -20.25 2.5 8.5 12|passage 24.5 -6 17 5|gaol 28.75 2.5 8.5 12|gaol 20.25 2.5 8.5 12|passage -6 -24.5 5 17|gaol 2.5 -28.75 12 8.5|gaol 2.5 -20.25 12 8.5|passage -6 24.5 5 17|gaol 2.5 28.75 12 8.5|gaol 2.5 20.25 12 8.5|!guard 0 0 17//passage 0 0 66 5|gaol -24.75 -5.5 16.5 6|gaol -8.25 -5.5 16.5 6|gaol 8.25 -5.5 16.5 6|gaol 24.75 -5.5 16.5 6|gaol -24.75 5.5 16.5 6|gaol -8.25 5.5 16.5 6|gaol 8.25 5.5 16.5 6|gaol 24.75 5.5 16.5 6',
      forge: '!smithy -16 6 60 58|store -31 -33 30 20|bed -1 -33 30 20|goods 34 14 28 42',
      warehouse: '=goods -16 -34 64 26|office 32 -34 32 26|goods -24 0 48 26|goods 24 0 48 26|!goods 0 34 96 26/loft 0 -34 96 26|loft 0 0 96 26|loft 0 34 96 26',
      stables: '!pens 8.5 -30 81 34|tack -40.5 -30 17 34|hay -40 14.5 17 55/loft 8.5 -30 81 34|bed -40.5 -30 17 34',
      baths: '=walk 0 -24.5 40 21|pool 0 0.5 40 29|!robe 0 25 40 20|cold -34 -10 28 50|rest -34 25 28 20|pool 34 -10 28 50|furnace 34 25 28 20|hot 0 -34 20',
      tower: '!porch 0 36 34 18|round 0 -6 38/obs 0 -6 38/cellar 0 -6 38',
      graves: 'tomb 24 -22 32 26|!porch 24 -3 12 12//crypt 24 -22 32 26',
      other: '=!foyer 0 20 32 40|great 0 -20 32 40|parlour -32 20 32 40|kitchen -32 -20 32 40|office 32 20 32 40|store 32 -20 32 40/stair 0 20 32 40|study 0 -20 32 40|bed -32 20 32 40|bed -32 -20 32 40|bed 32 20 32 40|loft 32 -20 32 40'
    };
    const TRADES = ['bakery', 'weaver', 'potter', 'cooper', 'butcher', 'apothecary', 'tailor', 'cobbler', 'joiner', 'chandler', 'scribe', 'grocer'];
    const FLOORS = { 1: 'Upstairs', 0: 'Ground floor', '-1': 'Cellar' };

    // The floors there are in a building, the highest first, and the rooms of each: [{ kind, x0, y0,
    // x1, y1, r (a round one, about its middle), door }].
    function layout(b) {
      const rnd = L.rng((b.seed ^ 0x6d2b79f5) >>> 0), out = new Map();
      if (PLANS[b.type]) {
        const [first, ...rest] = PLANS[b.type].replace(/^=/, '').split('/'), flip = PLANS[b.type][0] === '=' && rnd() < 0.5 ? -1 : 1, least = Math.min(b.w, b.d);
        [first, ...rest].forEach((list, i) => {
          if (!list) return;
          out.set([0, 1, -1][i], list.split('|').map((x) => {
            const [name, ...n] = x.split(' '), [cx, cy, a, h] = n.map(Number), X = cx * flip / 100 * b.w, Y = cy / 100 * b.d, kind = name.replace(/^[!<]/, ''), door = name[0] === '!' ? 'front' : name[0] === '<' ? 'left' : null;
            if (h == null) { const r = a / 100 * least; return { kind, r, x0: X - r, y0: Y - r, x1: X + r, y1: Y + r, door }; }
            return { kind, x0: X - a / 200 * b.w, y0: Y - h / 200 * b.d, x1: X + a / 200 * b.w, y1: Y + h / 200 * b.d, door };
          }));
        });
        return out;
      }
      // A house: a shop or a living room in front, with the kitchen and the rest behind or beside it,
      // on both sides of a passage if there's room for one, and bedchambers upstairs.
      const { w, d } = b, size = w * d, X = w / 2, Y = d / 2, wide = w > 0.72 && size > 0.5, two = rnd() < (size > 0.35 ? 0.85 : 0.5), under = rnd() < 0.4, flip = rnd() < 0.5 ? -1 : 1, could = rnd() < 0.42 ? TRADES[Math.floor(rnd() * TRADES.length)] : null;
      const shop = TRADES.includes(b.trade) ? b.trade : b.trade === 'home' ? null : could; // (what you've said it is, or else what it is anyway)
      const pw = L.clamp(w * 0.2, 0.15, 0.22), px = (rnd() - 0.5) * w * 0.16, by = (rnd() - 0.4) * d * 0.16;
      const R = (kind, x0, y0, x1, y1, door) => (flip < 0 ? { kind, x0: -x1, x1: -x0, y0, y1, door } : { kind, x0, x1, y0, y1, door });
      const pick = (...list) => list[Math.floor(rnd() * list.length)];
      if (wide) {
        const l = px - pw / 2, r = px + pw / 2, back = by + d * 0.04;
        const deep = (x0, x1, y0, y1, a, c) => (x1 - x0 > 0.46 ? [R(a, x0, y0, (x0 + x1) / 2, y1), R(c, (x0 + x1) / 2, y0, x1, y1)] : [R(a, x0, y0, x1, y1)]);
        out.set(0, [R('passage', l, back, r, Y, 'front'), R('stair', l, -Y, r, back), R(shop || 'living', -X, by, l, Y), R('kitchen', -X, -Y, l, by), R(shop ? 'parlour' : pick('parlour', 'study'), r, by, X, Y)].concat(deep(r, X, -Y, by, pick('larder', 'store'), 'bed')));
        if (two) out.set(1, [R('landing', l, back, r, Y), R('stair', l, -Y, r, back), R('bed', -X, by, l, Y), R(pick('beds', 'bed'), -X, -Y, l, by), R('bed', r, by, X, Y), R(pick('loft', 'beds', 'study'), r, -Y, X, by)]);
        if (under) out.set(-1, [R('stair', l, -Y, r, back), R('cellar', -X, -Y, l, Y)]);
      } else {
        const cut = w * (0.12 + (rnd() - 0.5) * 0.1), back = -Y + d * (0.4 + rnd() * 0.08), sw = Math.min(0.15, w * 0.3);
        out.set(0, [R(shop || 'living', -X, back, X, Y, 'front')].concat(two || under ? [R('stair', X - sw, -Y, X, back)] : []).concat(size > 0.3 ? [R('kitchen', -X, -Y, cut - sw / 2, back), R(pick('larder', 'store', shop ? 'living' : 'bed'), cut - sw / 2, -Y, two || under ? X - sw : X, back)] : [R(two ? 'kitchen' : 'bed', -X, -Y, two || under ? X - sw : X, back)]));
        if (two) out.set(1, [R('stair', X - sw, -Y, X, back), R('bed', -X, back, X, Y)].concat([R(pick('beds', 'loft'), -X, -Y, X - sw, back)]));
        if (under) out.set(-1, [R('stair', X - sw, -Y, X, back), R('cellar', -X, -Y, X - sw, back)]);
      }
      return out;
    }

    /* ---------- Doors ---------- */

    // The ways there could be between two rooms: [{ at, way (across the wall), long (how much wall they share) }].
    function between(a, b, eps) {
      if (a.r && b.r) return null;
      if (a.r || b.r) {
        const [o, k] = a.r ? [a, b] : [b, a], c = [(o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2], m = [(k.x0 + k.x1) / 2, (k.y0 + k.y1) / 2], ang = Math.atan2(m[1] - c[1], m[0] - c[0]);
        for (const t of [Math.round(ang / (Math.PI / 2)) * Math.PI / 2, ang, 0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
          const p = [c[0] + Math.cos(t) * o.r * 1.12, c[1] + Math.sin(t) * o.r * 1.12];
          if (p[0] > k.x0 && p[0] < k.x1 && p[1] > k.y0 && p[1] < k.y1) return { at: [c[0] + Math.cos(t) * o.r, c[1] + Math.sin(t) * o.r], way: t, long: Math.min(o.r, k.x1 - k.x0, k.y1 - k.y0) };
        }
        return null;
      }
      const lap = (p0, p1, q0, q1) => [Math.max(p0, q0), Math.min(p1, q1)], [y0, y1] = lap(a.y0, a.y1, b.y0, b.y1), [x0, x1] = lap(a.x0, a.x1, b.x0, b.x1);
      for (const x of [[a.x1, b.x0], [a.x0, b.x1]]) if (Math.abs(x[0] - x[1]) < eps && y1 > y0) return { at: [x[0], (y0 + y1) / 2], way: 0, long: y1 - y0, line: 'y' };
      for (const y of [[a.y1, b.y0], [a.y0, b.y1]]) if (Math.abs(y[0] - y[1]) < eps && x1 > x0) return { at: [(x0 + x1) / 2, y[0]], way: Math.PI / 2, long: x1 - x0, line: 'x' };
      return null;
    }
    const inRoom = (o, x, y) => (o.r ? Math.hypot(x - (o.x0 + o.x1) / 2, y - (o.y0 + o.y1) / 2) < o.r : x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1);

    // The doors of a floor: [{ at, way, wide, out (whether it's to the outside), open }].
    function doorsOf(rooms, ground, wide, rnd, eps, small) {
      const ways = [], doors = [], K = (i) => ROOMS[rooms[i].kind];
      rooms.forEach((a, i) => rooms.forEach((b, j) => {
        const w = j > i && between(a, b, eps);
        if (!w || w.long < wide * 1.5) return;
        const shut = [i, j].filter((k) => !K(k).through).length;
        ways.push(Object.assign(w, { i, j, cost: shut * 2 + (K(i).open || K(j).open ? -3 : 0) + rnd() * 0.8 }));
      }));
      const put = (w) => {
        const open = K(w.i).open || K(w.j).open, slack = w.long / 2 - wide * 0.9, off = open || w.long < wide * 3 ? 0 : (rnd() - 0.5) * 2 * slack * 0.55, at = w.line === 'y' ? [w.at[0], w.at[1] + off] : w.line === 'x' ? [w.at[0] + off, w.at[1]] : w.at;
        const round = rooms[w.i].r || rooms[w.j].r || 0, a = open ? Math.max(wide, w.long * 0.72) : wide;
        doors.push({ at, way: w.way, wide: a, open, rooms: [w.i, w.j], bulge: round ? round - Math.sqrt(Math.max(0, round * round - a * a / 4)) : 0 });
      };
      // Out of doors: through its front wall, or whichever outer wall looks to the middle.
      const outside = (i, side) => {
        const o = rooms[i], mx = (o.x0 + o.x1) / 2, my = (o.y0 + o.y1) / 2, all = o.r
          ? [0, 1, 2, 3].map((k) => { const t = k * Math.PI / 2; return { at: [mx + Math.cos(t) * o.r, my + Math.sin(t) * o.r], way: t }; })
          : [{ at: [o.x1, my], way: 0 }, { at: [mx, o.y1], way: Math.PI / 2 }, { at: [o.x0, my], way: Math.PI }, { at: [mx, o.y0], way: -Math.PI / 2 }];
        const clear = all.filter((e) => !rooms.some((q, j) => j !== i && inRoom(q, e.at[0] + Math.cos(e.way) * eps * 3, e.at[1] + Math.sin(e.way) * eps * 3)));
        const want = side === 'left' ? Math.PI : side ? Math.PI / 2 : Math.atan2(-my, -mx), best = clear.sort((p, q) => Math.cos(q.way - want) - Math.cos(p.way - want))[0];
        if (best) doors.push({ at: best.at, way: best.way, wide: side && !small ? wide * 1.35 : wide, out: true, rooms: [i, -1] });
      };
      // Every room's reached from the front door, the shortest way there is through halls and passages.
      const seen = new Set(), from = (i) => {
        seen.add(i);
        for (;;) {
          const w = ways.filter((q) => seen.has(q.i) !== seen.has(q.j)).sort((p, q) => p.cost - q.cost)[0];
          if (!w) return;
          w.used = true; put(w); seen.add(w.i); seen.add(w.j);
        }
      };
      const main = Math.max(0, rooms.findIndex((o) => o.door)), start = rooms[main].door ? main : Math.max(0, rooms.findIndex((o) => /stair|landing|round|obs|walk/.test(o.kind)));
      if (ground && rooms[main].door) outside(main, rooms[main].door);
      from(start);
      for (let i = 0; i < rooms.length; i++) if (!seen.has(i)) { if (ground) outside(i); from(i); }
      for (const w of ways) if (!w.used && (K(w.i).open || K(w.j).open || (K(w.i).through && K(w.j).through && rnd() < 0.35))) put(w);
      return doors;
    }

    /* ---------- What stands in a room ---------- */

    // Each puts something in a room, given a pen for it (penFor): wall(long, deep, draw) finds a place
    // against a wall, mid(long, deep, draw) one in the middle, and draw gets a pen whose x runs along
    // the wall and whose y comes away from it, both from its own middle. s is about as big as a person is.
    const FURNISH = {
      hearth: (p, s) => p.wall(2.6 * s, 0.9 * s, (q) => { q.box('stone', 0, 0.45 * s, 2.6 * s, 0.9 * s); q.box('fire', 0, 0.5 * s, 1.3 * s, 0.55 * s); }),
      oven: (p, s) => p.wall(1.9 * s, 1.7 * s, (q) => { q.box('stone', 0, 0.8 * s, 1.9 * s, 1.6 * s); q.ring('fire', 0, 0.95 * s, 0.42 * s); }),
      forge: (p, s) => p.wall(3.4 * s, 1.8 * s, (q) => { q.box('stone', 0, 0.9 * s, 3.4 * s, 1.8 * s); q.box('fire', 0, 1 * s, 1.6 * s, 0.9 * s); q.line([-1.7 * s, 0.4 * s], [1.7 * s, 0.4 * s]); }),
      table: (p, s) => p.mid(2.6 * s, 2.7 * s, (q, k) => { q.box('wood', 0, 0, 2.6 * s * k, 1.1 * s); for (const y of [-0.95, 0.95]) for (const x of [-0.7, 0.7]) q.ring('wood', x * s * k, y * s, 0.27 * s); }),
      roundtable: (p, s) => p.mid(2.6 * s, 2.6 * s, (q) => { q.ring('wood', 0, 0, 0.72 * s); for (let i = 0; i < 4; i++) q.ring('wood', Math.cos(i * 1.571 + 0.6) * 1.12 * s, Math.sin(i * 1.571 + 0.6) * 1.12 * s, 0.25 * s); }),
      bigtable: (p, s) => p.fill((q, w, h) => { const a = Math.min(w * 0.3, 7 * s), c = Math.min(h * 0.26, a, 4 * s), n = 12; q.oval('wood', 0, 0, a, c); for (let i = 0; i < n; i++) q.ring('wood', Math.cos(i * 6.283 / n) * (a + 0.6 * s), Math.sin(i * 6.283 / n) * (c + 0.6 * s), 0.3 * s); }),
      ringtable: (p, s) => p.fill((q, w, h) => { const r = Math.min(w, h) / 2; for (const u of [0.72, 0.6]) q.ring('line', 0, 0, r * u); for (let i = 0; i < 16; i++) q.ring('wood', Math.cos(i * 0.3927) * r * 0.5, Math.sin(i * 0.3927) * r * 0.5, 0.26 * s); q.ring('stone', 0, 0, r * 0.14); }),
      longtable: (p, s) => p.mid(Math.max(4 * s, p.long * 0.5), 2.6 * s, (q, k, w) => { q.box('wood', 0, 0, w, 1.1 * s); for (const y of [-0.92, 0.92]) q.box('wood', 0, y * s, w * 0.94, 0.4 * s); }),
      counter: (p, s) => p.mid(3.4 * s, 1.5 * s, (q, k, w) => q.box('wood', 0, 0, w, 0.7 * s)),
      bar: (p, s) => p.wall(4.6 * s, 2 * s, (q, k, w) => { q.box('wood', 0, 1.6 * s, w, 0.7 * s); q.box('wood', 0, 0.25 * s, w, 0.5 * s); for (let x = -w / 2 + 0.6 * s; x < w / 2 - 0.3 * s; x += 0.9 * s) q.ring('wood', x, 0.25 * s, 0.2 * s); }),
      bench: (p, s) => p.wall(3 * s, 0.9 * s, (q, k, w) => { q.box('wood', 0, 0.45 * s, w, 0.8 * s); q.line([-w / 2 + 0.3 * s, 0.3 * s], [w / 2 - 0.9 * s, 0.6 * s]); }),
      desk: (p, s) => p.wall(1.9 * s, 1.6 * s, (q) => { q.box('wood', 0, 0.45 * s, 1.9 * s, 0.9 * s); q.box('paper', -0.3 * s, 0.45 * s, 0.6 * s, 0.45 * s); q.ring('wood', 0, 1.25 * s, 0.28 * s); }),
      shelves: (p, s) => p.wall(3 * s, 0.55 * s, (q, k, w) => { q.box('wood', 0, 0.27 * s, w, 0.5 * s); for (let x = -w / 2 + 0.6 * s; x < w / 2 - 0.2 * s; x += 0.6 * s) q.line([x, 0.04 * s], [x, 0.5 * s]); }),
      stacks: (p, s) => p.fill((q, w, h) => { const n = Math.max(1, Math.floor((w - 0.8 * s) / (1.7 * s))), gap = w / n; for (let i = 0; i < n; i++) { const x = -w / 2 + gap * (i + 0.5); q.box('wood', x, 0, 0.6 * s, h - 2.4 * s); q.line([x, -h / 2 + 1.2 * s], [x, h / 2 - 1.2 * s]); } }),
      chest: (p, s) => p.wall(1.3 * s, 0.85 * s, (q) => { q.box('wood', 0, 0.42 * s, 1.3 * s, 0.8 * s); q.line([-0.65 * s, 0.3 * s], [0.65 * s, 0.3 * s]); }),
      wardrobe: (p, s) => p.wall(1.9 * s, 0.8 * s, (q) => { q.box('wood', 0, 0.4 * s, 1.9 * s, 0.78 * s); q.line([0, 0], [0, 0.78 * s]); }),
      bed: (p, s) => p.wall(1.3 * s, 2.4 * s, (q) => bedAt(q, s, 0, 1.3)),
      cot: (p, s) => p.wall(1.1 * s, 2.2 * s, (q) => bedAt(q, s, 0, 1)),
      doublebed: (p, s) => p.wall(2.1 * s, 2.5 * s, (q) => bedAt(q, s, 0, 2.1)),
      bigbed: (p, s) => p.wall(2.8 * s, 3 * s, (q) => { bedAt(q, s, 0, 2.6); for (const x of [-1.35, 1.35]) for (const y of [0.15, 2.5]) q.ring('wood', x * s, y * s, 0.16 * s); }),
      bunks: (p, s) => p.rows((q, w, h) => { const n = Math.max(1, Math.floor(w / (1.9 * s))), gap = w / n; for (let i = 0; i < n; i++) { const x = -w / 2 + gap * (i + 0.5); if (q.free(x, 1.2 * s, 1.2 * s, 2.3 * s)) bedAt(q, s, x, 1.15); } }),
      rug: (p, s) => p.mid(2.2 * s, 1.6 * s, (q) => { q.box('cloth', 0, 0, 2.2 * s, 1.5 * s); q.box('line', 0, 0, 1.8 * s, 1.1 * s); }),
      barrels: (p, s) => p.wall(2.4 * s, 1.8 * s, (q) => { for (const [x, y] of [[-0.75, 0.45], [0.1, 0.45], [0.95, 0.45], [-0.3, 1.25], [0.55, 1.25]]) { q.ring('wood', x * s, y * s, 0.4 * s); q.ring('line', x * s, y * s, 0.25 * s); } }),
      crates: (p, s) => p.wall(2.4 * s, 1.9 * s, (q) => { for (const [x, y, w] of [[-0.6, 0.55, 1], [0.6, 0.5, 0.9], [-0.35, 1.45, 0.8]]) { q.box('wood', x * s, y * s, w * s, w * s); q.line([(x - w / 2) * s, (y - w / 2) * s], [(x + w / 2) * s, (y + w / 2) * s]); } }),
      sacks: (p, s) => p.wall(1.8 * s, 1.3 * s, (q) => { for (const [x, y] of [[-0.5, 0.4], [0.35, 0.36], [-0.05, 0.95]]) q.oval('cloth', x * s, y * s, 0.42 * s, 0.32 * s); }),
      rack: (p, s) => p.wall(2.4 * s, 0.6 * s, (q, k, w) => { q.box('wood', 0, 0.15 * s, w, 0.3 * s); for (let x = -w / 2 + 0.3 * s; x < w / 2; x += 0.5 * s) q.line([x, 0.1 * s], [x + 0.12 * s, 0.75 * s]); }),
      loom: (p, s) => p.wall(1.9 * s, 1.9 * s, (q) => { q.box('wood', 0, 0.95 * s, 1.8 * s, 1.7 * s); for (const y of [0.4, 0.65, 0.9, 1.15, 1.4]) q.line([-0.7 * s, y * s], [0.7 * s, y * s]); q.ring('wood', 0, 2.1 * s, 0.25 * s); }),
      wheel: (p, s) => p.mid(1.5 * s, 1.5 * s, (q) => { q.ring('stone', 0, 0, 0.6 * s); q.ring('cloth', 0, 0, 0.26 * s); }),
      vats: (p, s) => p.wall(3 * s, 1.4 * s, (q) => { for (const x of [-0.8, 0.8]) { q.ring('stone', x * s, 0.7 * s, 0.65 * s); q.ring('water', x * s, 0.7 * s, 0.45 * s); } }),
      stills: (p, s) => p.wall(2.6 * s, 0.9 * s, (q) => { q.box('wood', 0, 0.45 * s, 2.6 * s, 0.9 * s); for (const [x, r] of [[-0.9, 0.24], [-0.3, 0.16], [0.3, 0.28], [0.95, 0.18]]) q.ring('water', x * s, 0.45 * s, r * s); }),
      anvil: (p, s) => p.mid(1.5 * s, 1.5 * s, (q) => { q.ring('wood', 0, 0, 0.5 * s); q.box('stone', 0, 0, 1 * s, 0.36 * s); }),
      trough: (p, s) => p.wall(2.2 * s, 0.9 * s, (q) => { q.box('wood', 0, 0.45 * s, 2.2 * s, 0.8 * s); q.box('water', 0, 0.45 * s, 1.9 * s, 0.5 * s); }),
      booths: (p, s) => p.fill((q, w, h) => { const n = Math.max(1, Math.floor(w / (3.6 * s))), m = Math.max(1, Math.floor(h / (3.4 * s))); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const x = -w / 2 + w / n * (i + 0.5), y = -h / 2 + h / m * (j + 0.5); if (q.free(x, y, 2 * s, 1.2 * s)) { q.box((i + j) % 2 ? 'cloth' : 'wood', x, y, 1.9 * s, 1 * s); q.line([x - 0.95 * s, y], [x + 0.95 * s, y]); } } }),
      pillars: (p, s) => p.fill((q, w, h) => { const n = Math.floor(w / (3.4 * s)); if (h > 5 * s) for (let i = 0; i < n; i++) for (const y of [-1, 1]) { const x = -w / 2 + w / n * (i + 0.5), Y = y * (h / 2 - 0.9 * s); if (q.free(x, Y, 0.8 * s, 0.8 * s)) q.ring('stone', x, Y, 0.36 * s); } }, true),
      throne: (p, s) => p.head((q, w, h) => { q.box('stone', 0, 1.5 * s, Math.min(w, 6 * s), 3 * s); q.box('line', 0, 1.2 * s, Math.min(w, 6 * s) * 0.8, 2.2 * s); q.box('cloth', 0, h * 0.5 + 1 * s, 1.5 * s, h - 2.4 * s); q.box('wood', 0, 1 * s, 1.3 * s, 1.1 * s); q.box('cloth', 0, 1.1 * s, 0.8 * s, 0.7 * s); }),
      altar: (p, s) => p.head((q, w, h) => { const a = Math.min(w * 0.8, 5 * s); q.box('stone', 0, 1 * s, a, 1.9 * s); q.box('cloth', 0, 0.85 * s, a * 0.55, 0.9 * s); for (const x of [-1, 1]) q.ring('fire', x * a * 0.36, 0.85 * s, 0.18 * s); }),
      judge: (p, s) => p.head((q, w) => { const a = Math.min(w * 0.7, 8 * s); q.box('stone', 0, 1.1 * s, a, 2.1 * s); q.box('wood', 0, 1.4 * s, a * 0.8, 0.7 * s); q.ring('wood', 0, 0.55 * s, 0.35 * s); }),
      pews: (p, s) => p.face((q, w, h) => { const from = -h / 2 + Math.min(h * 0.3, 4 * s), a = (w - 1.6 * s) / 2 - 0.5 * s; if (a > 0.6 * s) for (let y = from; y < h / 2 - 0.9 * s; y += 1.15 * s) for (const x of [-1, 1]) { const X = x * (0.8 * s + a / 2); if (q.free(X, y, a, 0.5 * s)) q.box('wood', X, y, a, 0.45 * s); } }),
      desks: (p, s) => p.face((q, w, h) => { const n = Math.max(1, Math.floor(w / (2 * s))); for (let y = -h / 2 + 3 * s; y < h / 2 - 0.8 * s; y += 1.7 * s) for (let i = 0; i < n; i++) { const x = -w / 2 + w / n * (i + 0.5); if (q.free(x, y, 1.3 * s, 0.7 * s)) { q.box('wood', x, y, 1.2 * s, 0.55 * s); q.ring('wood', x, y + 0.62 * s, 0.22 * s); } } }),
      lectern: (p, s) => p.head((q) => { q.box('wood', 0, 1.1 * s, 1.7 * s, 0.8 * s); q.ring('wood', 0, 0.4 * s, 0.24 * s); }),
      pens: (p, s) => p.rows((q, w, h) => { const n = Math.max(1, Math.floor(w / (2.3 * s))), gap = w / n; for (let i = 0; i <= n; i++) q.line([-w / 2 + gap * i, 0], [-w / 2 + gap * i, 2.6 * s]); for (let i = 0; i < n; i++) { const x = -w / 2 + gap * (i + 0.5); q.box('wood', x, 0.25 * s, gap * 0.6, 0.45 * s); for (const u of [-0.25, 0, 0.25]) q.line([x + u * gap - 0.12 * s, (1.5 + u) * s], [x + u * gap + 0.14 * s, (1.3 + u) * s]); } }),
      pool: (p, s) => p.fill((q, w, h, r) => { if (r) { q.ring('stone', 0, 0, r * 0.7); q.ring('water', 0, 0, r * 0.6); return; } q.box('stone', 0, 0, w - 2 * s, h - 2 * s); q.box('water', 0, 0, w - 2.7 * s, h - 2.7 * s); q.box('line', 0, 0, w - 3.6 * s, h - 3.6 * s); }),
      tombs: (p, s) => p.fill((q, w, h) => { const n = Math.max(1, Math.floor(w / (2.6 * s))), m = Math.max(1, Math.floor(h / (3.6 * s))); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const x = -w / 2 + w / n * (i + 0.5), y = -h / 2 + h / m * (j + 0.5); if (q.free(x, y, 1.2 * s, 2.4 * s)) { q.box('stone', x, y, 1.1 * s, 2.3 * s); q.box('line', x, y, 0.75 * s, 1.9 * s); } } }),
      bell: (p, s) => p.mid(2.4 * s, 2.4 * s, (q) => { q.ring('stone', 0, 0, 1 * s); q.ring('line', 0, 0, 0.7 * s); q.line([-1.3 * s, 0], [1.3 * s, 0]); }),
      glass: (p, s) => p.fill((q, w, h, r) => { const a = (r || Math.min(w, h) / 2) * 0.42; q.ring('line', 0, 0, a); q.ring('stone', 0, 0, a * 0.3); q.box('wood', a * 0.25, 0, a * 1.7, a * 0.24); }),
      spiral: (p, s) => p.fill((q, w, h, r) => { const R = r || Math.min(w, h) / 2, a = Math.min(R * 0.8, 1.7 * s), off = r && R > 3 * a ? R - a * 1.15 : 0; q.ring('stone', 0, -off, a); for (let i = 0; i < 12; i++) q.line([Math.cos(i * 0.5236) * a * 0.2, -off + Math.sin(i * 0.5236) * a * 0.2], [Math.cos(i * 0.5236) * a, -off + Math.sin(i * 0.5236) * a]); q.ring('wood', 0, -off, a * 0.2); q.keep(0, -off, a * 2, a * 2); }),
      steps: (p, s) => p.fill((q, w, h) => { const across = w >= h, long = Math.min(across ? w : h, 9 * s) * 0.86, deep = Math.min(across ? h : w, 3 * s) * 0.9, n = Math.max(5, Math.round(long / (0.42 * s))), at = (u, v) => (across ? [u, v] : [v, u]); q.box('stone', 0, 0, across ? long : deep, across ? deep : long); for (let i = 1; i < n; i++) { const u = -long / 2 + long * i / n; q.line(at(u, -deep / 2), at(u, deep / 2)); } q.line(at(-long * 0.36, 0), at(long * 0.36, 0)); q.line(at(long * 0.26, -deep * 0.16), at(long * 0.36, 0), at(long * 0.26, deep * 0.16)); }),
      flight: (p, s) => p.wall(4.6 * s, 1.7 * s, (q) => { q.box('stone', 0, 0.85 * s, 4.6 * s, 1.6 * s); for (let x = -1.9; x < 2.2; x += 0.42) q.line([x * s, 0.05 * s], [x * s, 1.65 * s]); })
    };
    const bedAt = (q, s, x, w) => { q.box('wood', x, 1.2 * s, w * s, 2.3 * s); q.box('cloth', x, 1.55 * s, w * s * 0.88, 1.45 * s); for (const u of w > 1.6 ? [-0.24, 0.24] : [0]) q.box('paper', x + u * w * s, 0.45 * s, w * s * (w > 1.6 ? 0.38 : 0.66), 0.45 * s); };

    // The pen for one room: where things have been put, and where its doors are, is kept clear.
    function penFor(o, doors, s, rnd, ink) {
      const cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2, w = o.x1 - o.x0, h = o.y1 - o.y0, r = o.r, taken = doors.map((d) => { const u = Math.max(d.wide * 0.62, s * 0.8); return [d.at[0] - u, d.at[1] - u, d.at[0] + u, d.at[1] + u]; });
      const fits = (b, own) => (r ? [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].every(([x, y]) => Math.hypot(x - cx, y - cy) < r * 1.02) : b[0] > o.x0 - 1e-6 && b[1] > o.y0 - 1e-6 && b[2] < o.x1 + 1e-6 && b[3] < o.y1 + 1e-6) &&
        !taken.some((t) => t !== own && b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
      // A pen at (x, y), whose x axis is (a, b): turned a quarter round at a time.
      const pen = (x, y, a, b) => {
        const at = (u, v) => [x + u * a - v * b, y + u * b + v * a], span = (u, v, uw, vh) => { const [px, py] = at(u, v), W = Math.abs(a) > 0.5 ? uw : vh, H = Math.abs(a) > 0.5 ? vh : uw; return [px - W / 2, py - H / 2, px + W / 2, py + H / 2]; };
        return {
          box: (what, u, v, uw, vh) => { if (uw > 0 && vh > 0) ink(what, [at(u - uw / 2, v - vh / 2), at(u + uw / 2, v - vh / 2), at(u + uw / 2, v + vh / 2), at(u - uw / 2, v + vh / 2)], true); },
          oval: (what, u, v, a1, b1) => ink(what, Array.from({ length: 20 }, (_, i) => at(u + Math.cos(i * Math.PI / 10) * a1, v + Math.sin(i * Math.PI / 10) * b1)), true),
          ring: (what, u, v, rad) => ink(what, { at: at(u, v), r: rad }),
          line: (...pts) => ink('line', pts.map(([u, v]) => at(u, v)), false),
          free: (u, v, uw, vh) => fits(span(u, v, uw, vh)), keep: (u, v, uw, vh) => taken.push(span(u, v, uw, vh)), span
        };
      };
      const SIDES = [[cx, o.y0, 1, 0, w], [o.x1, cy, 0, 1, h], [cx, o.y1, -1, 0, w], [o.x0, cy, 0, -1, h]]; // (the middle of each wall, the way along it, and how long it is)
      const side = (k) => { const [x, y, a, b, l] = SIDES[k]; return { q: pen(x, y, a, b), l, deep: k % 2 ? w : h }; };
      const nearDoor = (k) => doors.some((d) => { const [x, y] = SIDES[k]; return k % 2 ? Math.abs(d.at[0] - x) < s : Math.abs(d.at[1] - y) < s; });
      // (the wall across from the door, for what a room looks to)
      const far = () => { const d = doors[0]; if (!d) return w > h ? 3 : 0; const list = [0, 1, 2, 3].sort((p, q) => { const m = (k) => Math.hypot(SIDES[k][0] - d.at[0], SIDES[k][1] - d.at[1]); return m(q) - m(p); }); const ends = w > h * 1.25 ? [1, 3] : h > w * 1.25 ? [0, 2] : [0, 1, 2, 3]; return list.find((k) => ends.includes(k) && !nearDoor(k)) ?? list.find((k) => ends.includes(k)); };
      let front = null;
      const turned = (k) => { const { q, l, deep } = side(k); return { q, w: l, h: deep }; };
      return {
        long: Math.max(w, h),
        // Where a name goes: in the middle, or as near to it as there's nothing standing.
        clear(long, deep) {
          const over = (x, y) => taken.reduce((n, b) => n + Math.max(0, Math.min(b[2], x + long / 2) - Math.max(b[0], x - long / 2)) * Math.max(0, Math.min(b[3], y + deep / 2) - Math.max(b[1], y - deep / 2)), 0) / (long * deep);
          return [0, -0.12, 0.12, -0.22, 0.22, -0.3, 0.3].map((v) => ({ at: [cx, cy + v * h], cost: over(cx, cy + v * h) + Math.abs(v) * 0.5 })).sort((p, q) => p.cost - q.cost)[0].at;
        },
        wall(long, deep, draw) {
          if (r) { // (in a round room, standing out from the wall)
            const t0 = Math.floor(rnd() * 4);
            for (let i = 0; i < 4; i++) { const [a, b] = [[1, 0], [0, 1], [-1, 0], [0, -1]][(t0 + i) % 4], off = Math.sqrt(Math.max(0, r * r - long * long / 4)) * 0.97, q = pen(cx + b * off, cy - a * off, a, b); if (off > deep && q.free(0, deep / 2, long, deep * 0.96)) { q.keep(0, deep / 2, long, deep); draw(q, 1, long); return true; } }
            return false;
          }
          const order = [0, 1, 2, 3].map((k) => [rnd() + (SIDES[k][4] < long ? 2 : 0), k]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
          for (const cut of [1, 0.7]) for (const k of order) {
            const { q, l, deep: room } = side(k), wide = long * cut;
            if (wide > l - 0.1 * s || deep > room * 0.62 || (cut < 1 && long < 2.3 * s)) continue;
            const slack = (l - wide) / 2 - 0.05 * s;
            for (const u of [rnd() < 0.5 ? -1 : 1, 0].flatMap((v) => (v ? [v, -v, v * 0.5, -v * 0.5] : [0]))) if (q.free(u * slack, deep / 2 + 0.01 * s, wide, deep)) { q.keep(u * slack, deep / 2, wide, deep); draw(shifted(q, u * slack), cut, wide); return true; }
          }
          return false;
        },
        mid(long, deep, draw) {
          const across = w >= h;
          for (const cut of [1, 0.75]) for (const [u, v] of [[0, 0], [-0.25, 0], [0.25, 0], [0, 0.25], [0, -0.25], [-0.27, -0.25], [0.27, 0.25], [0.27, -0.25], [-0.27, 0.25]]) {
            const q = pen(cx + u * w, cy + v * h, across ? 1 : 0, across ? 0 : 1), wide = Math.min(long * cut, (across ? w : h) * 0.86);
            if (wide > 0.6 * long * cut && q.free(0, 0, wide, deep)) { q.keep(0, 0, wide + 0.3 * s, deep + 0.3 * s); draw(q, wide / long, wide); return true; }
          }
          return false;
        },
        // The whole of the room, its longer way along x; along both of its long walls; at the end across
        // from its door; and facing that end.
        fill(draw, beside) { const across = w >= h || r, q = pen(cx, cy, across ? 1 : 0, across ? 0 : 1); draw(q, across ? w : h, across ? h : w, r); if (!beside) q.keep(0, 0, 1e-3, 1e-3); },
        rows(draw) { for (const k of w >= h ? [0, 2] : [1, 3]) { const { q, l, deep } = side(k); if (k < 2 || deep > 6.4 * s) draw(q, l, deep); } },
        head(draw) { front = far(); const { q, w: a, h: b } = turned(front); draw(q, a, b); q.keep(0, 1.4 * s, Math.min(a, 6 * s), 2.8 * s); },
        face(draw) { const k = front == null ? far() : front, { l, deep } = side(k), [, , a, b] = SIDES[k]; draw(pen(cx, cy, a, b), l, deep); }
      };
    }
    const shifted = (q, du) => ({ box: (what, u, v, a, b) => q.box(what, u + du, v, a, b), oval: (what, u, v, a, b) => q.oval(what, u + du, v, a, b), ring: (what, u, v, r) => q.ring(what, u + du, v, r), line: (...pts) => q.line(...pts.map(([u, v]) => [u + du, v])), free: (u, v, a, b) => q.free(u + du, v, a, b) });

    /* ---------- A floor, drawn ---------- */

    const PARTS = ['wood', 'stone', 'tile', 'earth', 'sand'];
    // A floor of a building ({ type (one of places.js's, or house), at, w, d, ang, seed }): null if it hasn't
    // that one, or { floors (which it has, the highest first), rooms ([{ key, kind, name, at (its middle),
    // wide (how much room there is across it), deep }]), and SVG paths: wallD, floorD (by what
    // they're made of: PARTS), grainD (the lines on them), roundWallD and roundD (the round rooms, over those), doorD (the
    // openings), leafD (the doors), windowD, and what stands in the rooms (setD, by what it's made of) and lineD }.
    function inside(b, floor) {
      const all = layout(b), rooms = all.get(floor), floors = [...all.keys()].sort((p, q) => q - p);
      if (!rooms) return null;
      const least = Math.min(b.w, b.d), s = L.clamp(0.034 + 0.0125 * least, 0.04, 0.082), T = L.clamp(least * 0.028, 0.018, 0.085), t = T * 0.6, eps = 1e-3 * Math.max(b.w, b.d), rnd = L.rng((b.seed ^ (0x9e3779b9 * (floor + 2))) >>> 0);
      const ca = Math.cos(b.ang), sa = Math.sin(b.ang), f = (v) => v.toFixed(4), on = ([x, y]) => [b.at[0] + x * ca - y * sa, b.at[1] + x * sa + y * ca], path = (pts, closed) => L.pathOf(pts.map(on), closed, f), rect = (x0, y0, x1, y1) => path([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true), circle = (c, r) => L.circ(on(c), r, f);
      const out = { floors, rooms: [], wallD: '', floorD: {}, roundWallD: '', roundD: {}, grainD: '', roundGrainD: '', doorD: '', leafD: '', windowD: '', setD: {}, lineD: '' };
      const doors = doorsOf(rooms, floor === 0, s * 1.75, rnd, eps, !PLANS[b.type]);
      const ink = (what, pts, closed) => { const d = Array.isArray(pts) ? path(pts, closed) : circle(pts.at, pts.r); if (what === 'line') out.lineD += d; else out.setD[what] = (out.setD[what] || '') + d; };
      const names = new Map();
      // The floor of each room, inside its walls: half a wall in from a room next to it, a whole one from outside.
      const within = rooms.map((o, i) => {
        if (o.r) return { x0: o.x0 + t, y0: o.y0 + t, x1: o.x1 - t, y1: o.y1 - t, r: o.r - t };
        const next = (x, y, dx, dy) => [0.12, 0.3, 0.5, 0.7, 0.88].some((u) => rooms.some((q, j) => j !== i && !q.r && inRoom(q, x + dx * u, y + dy * u)));
        const w = o.x1 - o.x0, h = o.y1 - o.y0, e = eps * 3;
        return { x0: o.x0 + (next(o.x0 - e, o.y0, 0, h) ? t / 2 : T), x1: o.x1 - (next(o.x1 + e, o.y0, 0, h) ? t / 2 : T), y0: o.y0 + (next(o.x0, o.y0 - e, w, 0) ? t / 2 : T), y1: o.y1 - (next(o.x0, o.y1 + e, w, 0) ? t / 2 : T) };
      });
      rooms.forEach((o, i) => {
        const k = ROOMS[o.kind], q = within[i], w = q.x1 - q.x0, h = q.y1 - q.y0, mid = [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2], mine = doors.filter((x) => x.rooms.includes(i));
        if (o.r) { out.roundWallD += circle(mid, o.r); out.roundD[k.floor] = (out.roundD[k.floor] || '') + circle(mid, q.r); }
        else { out.wallD += rect(o.x0, o.y0, o.x1, o.y1); out.floorD[k.floor] = (out.floorD[k.floor] || '') + rect(q.x0, q.y0, q.x1, q.y1); }
        // Boards, flags and tiles.
        const grain = (x0, y0, x1, y1) => {
          if (o.r) { const cut = (v, c, m) => { const e = Math.sqrt(Math.max(0, q.r * q.r - (v - c) * (v - c))); return [m - e, m + e]; }; if (x0 === x1) [y0, y1] = cut(x0, mid[0], mid[1]); else [x0, x1] = cut(y0, mid[1], mid[0]); }
          out[o.r ? 'roundGrainD' : 'grainD'] += path([[x0, y0], [x1, y1]], false);
        };
        const across = w >= h, step = (k.floor === 'wood' ? 0.55 : k.floor === 'tile' ? 0.7 : 1.15) * s;
        if (k.floor === 'wood') for (let v = (across ? q.y0 : q.x0) + step; v < (across ? q.y1 : q.x1) - step * 0.3; v += step) { if (across) grain(q.x0, v, q.x1, v); else grain(v, q.y0, v, q.y1); }
        else if (k.floor === 'tile' || k.floor === 'stone') { for (let v = q.y0 + step; v < q.y1 - step * 0.3; v += step) grain(q.x0, v, q.x1, v); for (let v = q.x0 + step; v < q.x1 - step * 0.3; v += step) grain(v, q.y0, v, q.y1); }
        const pen = penFor(q, mine, s, L.rng((b.seed ^ L.hash(floor + ':' + i + o.kind)) >>> 0), ink);
        for (const what of k.set) FURNISH[what](pen, s);
        // (a big room has more of what stands along its walls)
        for (let more = w * h / (s * s); more > 100 && !o.r; more -= 110) for (const what of k.set) if (/^(shelves|chest|table|crates|barrels|sacks|bench|rack|loom|bed|desk)$/.test(what)) FURNISH[what](pen, s);
        // Windows, along the outer walls.
        if (floor >= 0 && !o.r && !['walk', 'gaol', 'treasury', 'passage'].includes(o.kind)) for (const [x, y, dx, dy, l, nx, ny] of [[o.x0, o.y0, 1, 0, o.x1 - o.x0, 0, -1], [o.x0, o.y1, 1, 0, o.x1 - o.x0, 0, 1], [o.x0, o.y0, 0, 1, o.y1 - o.y0, -1, 0], [o.x1, o.y0, 0, 1, o.y1 - o.y0, 1, 0]]) {
          const n = L.clamp(Math.round(l / (5 * s)), 1, 12), a = 0.85 * s;
          if (l < 3.4 * s) continue;
          for (let j = 0; j < n; j++) {
            const u = l * (j + 0.5) / n, X = x + dx * u, Y = y + dy * u;
            if (rooms.some((z, m) => m !== i && inRoom(z, X + nx * eps * 4, Y + ny * eps * 4)) || rooms.some((z) => z.r && inRoom(z, X, Y)) || doors.some((e) => Math.hypot(e.at[0] - X, e.at[1] - Y) < e.wide / 2 + a * 1.2)) continue;
            const m0 = [X - nx * T * 0.28, Y - ny * T * 0.28], m1 = [X - nx * T * 0.72, Y - ny * T * 0.72];
            out.windowD += path([[m0[0] - dx * a, m0[1] - dy * a], [m0[0] + dx * a, m0[1] + dy * a], [m1[0] + dx * a, m1[1] + dy * a], [m1[0] - dx * a, m1[1] - dy * a]], true);
          }
        }
        // (rooms of one kind are told apart by their number, from the back to the front)
        const no = (names.get(o.kind) || 0) + 1, turn = Math.abs(Math.cos(b.ang)), rise = Math.abs(Math.sin(b.ang));
        names.set(o.kind, no);
        if (!['walk', 'turret', 'stair', 'passage', 'crossing', 'stall'].includes(o.kind)) out.rooms.push({ key: floor + ':' + o.kind + no, kind: o.kind, floor: k.floor, name: k.name, at: on(pen.clear(Math.min(w * 0.7, 5 * s), 1.4 * s)), wide: o.r ? q.r * 1.8 : Math.min(w / Math.max(turn, 1e-6), h / Math.max(rise, 1e-6)), deep: o.r ? q.r * 1.8 : Math.min(h / Math.max(turn, 1e-6), w / Math.max(rise, 1e-6)) });
      });
      for (const e of doors) {
        const x = Math.cos(e.way), y = Math.sin(e.way), a = e.wide / 2, T2 = (e.out ? T : t) * 0.62 + eps + (e.bulge || 0), back = e.out ? T * 0.5 : 0, at = (u, v) => [e.at[0] - x * back + x * v - y * u, e.at[1] - y * back + y * v + x * u];
        out.doorD += path([at(-a, -T2), at(a, -T2), at(a, T2), at(-a, T2)], true);
        if (!e.open) for (const h of e.wide > s * 2 ? [-1, 1] : [1]) { const len = e.wide > s * 2 ? a : a * 2, swing = Array.from({ length: 7 }, (_, i) => { const r = i / 6 * 1.25; return at(h * a - h * len * Math.cos(r), -len * Math.sin(r)); }); out.leafD += path([at(h * a, 0), swing[6]], false); }
      }
      // The seats round an arena, and in a theatre.
      const oval = (rx, ry, y, from, to) => path(Array.from({ length: 49 }, (_, i) => { const a = L.lerp(from, to, i / 48); return [Math.cos(a) * rx, y + Math.sin(a) * ry]; }), true);
      if (b.type === 'arena' && floor === 0) { Object.assign(out, { wallD: oval(b.w * 0.255, b.d * 0.24, 0, 0, Math.PI * 1.96), floorD: { sand: oval(b.w * 0.24, b.d * 0.22, 0, 0, Math.PI * 1.96) }, windowD: '', doorD: '', leafD: '' }); for (const u of [0.96, 0.88, 0.8, 0.72, 0.64, 0.56]) out.lineD += path(Array.from({ length: 48 }, (_, i) => [Math.cos(i * Math.PI / 24) * b.w * u / 2, Math.sin(i * Math.PI / 24) * b.d * (u - 0.02) / 2]), true); }
      if (b.type === 'theatre' && floor === 0) {
        out.wallD += oval(b.w * 0.48, b.d * 0.62, 0.15 * b.d, Math.PI, Math.PI * 2);
        out.floorD.wood += oval(b.w * 0.48 - T, b.d * 0.62 - T, 0.15 * b.d, Math.PI, Math.PI * 2);
        out.rooms.push({ key: '0:seats1', kind: 'seats', floor: 'wood', name: ROOMS.seats.name, at: on([0, -0.02 * b.d]), wide: b.w * 0.5, deep: b.d * 0.2 });
      }
      if (b.type === 'theatre' && floor === 0) for (const u of [0.9, 0.78, 0.66, 0.54, 0.42]) out.lineD += path(Array.from({ length: 25 }, (_, i) => { const a = Math.PI + i * Math.PI / 24; return [Math.cos(a) * b.w * 0.48 * u, 0.14 * b.d + Math.sin(a) * b.d * 0.6 * u]; }), false);
      return out;
    }

    return { ROOMS, PLANS, TRADES, FLOORS, PARTS, FURNISH, layout, inside };
  };
});
