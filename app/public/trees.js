/*
  Writing Planning Tool: the kinds of trees that grow on the map.

  Every forest is made of trees of its own: oaks in mild country, firs up north and round the
  mountains, willows by the water, palms and jungle where it's hot. Each kind (TREES, below) has a
  few drawings, and says where it grows by itself.

  - woodOf() says what each tree of a forest is: mostly the kind you picked on the forest's card,
    or that its name says ("The Willow Woods"), or else the ones that suit the climate there;
  - inOrder() draws trees so that the nearer ones stand in front of those behind them.

  Plain functions, given atlas.js's geometry (L), for the map page and the tests alike. What a
  place is like is worked out in ground.js.
*/
'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Trees = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return (L) => {
    // The colours trees are filled with (--t-leaf and so on in app.css), the ones drawn over the
    // others last. (Bare ones are only lines, and snow has no lines round it.)
    const INKS = ['bare', 'leaf', 'needle', 'pale', 'lush', 'dry', 'amber', 'blossom', 'stem', 'cap', 'snow'];

    // The kinds of trees, in the order they're offered. Each has:
    //   name   what it's called on a forest's card
    //   words  the words in a forest's name that say it's of these (looked for in this order)
    //   grows  where it grows by itself: how warm it is there and how wet, both from 0 to 1.
    //          (Without it, it only grows where you pick it or a name says so.)
    //   water, sea  how much better it does beside a river or a lake, and by the sea
    //   among  what else stands here and there in a forest of these
    //   far    its shape from far off, on a globe: round, tall, point, flat, palm, bare or cap (and
    //          its colour there, when that isn't its main one)
    //   draw   its drawings: for each, what's filled with which colour (the first is its main
    //          one), on a grid 20 wide with its foot at 10, 22. Each is drawn the other way round
    //          as well, so two make four.
    const TREES = {
      oak: {
        name: 'Oak', words: 'oak|oaks|elm|elms', grows: [0.6, 0.64], among: 'beech birch', far: 'round',
        draw: [
          { leaf: 'M10 22L10 15.4M10 18.6L12.6 15.8M3.4 14.6C-.2 13.6 .2 9 3.4 8.4C3 4.2 7.8 2.6 10.2 4.8C13.2 2.2 18 4.6 16.8 8.6C20.2 9.6 19.8 14 16.2 14.6C14.2 16.8 11.4 16.2 10 15.2C8 16.8 5 16.6 3.4 14.6ZM10.4 11C9.2 12.2 7.4 12 6.6 10.4' },
          { leaf: 'M10 22L10.2 15M10 18.2L7.8 15.6M4.2 13.8C1 12.8 1.2 8.8 4 8C3.6 4.4 7.2 2.2 9.8 3.6C12.4 1.6 16.4 3.4 16 6.8C19 7.6 19.2 11.6 16.8 12.8C16 15.4 12.8 15.8 11 14.6C8.8 16 5.4 15.8 4.2 13.8ZM14.4 9.4C13.4 10.8 11.8 10.8 10.8 9.6' }
        ]
      },
      beech: {
        name: 'Beech', words: 'beech|beeches|linden|lindens|hazel|hazels', grows: [0.65, 0.5], among: 'oak birch', far: 'round',
        draw: [
          { leaf: 'M10 22L10 16M4.5 14C1 10 4.5 4 10 4C15.5 4 19 10 15.5 14C13.5 16.6 6.5 16.6 4.5 14Z' },
          { leaf: 'M10 22L10 15.4M5 13.2C2.2 8.8 5.4 2.8 10 2.8C14.6 2.8 17.8 8.8 15 13.2C13.2 15.8 6.8 15.8 5 13.2ZM15 8.2C15 10 14.4 11.6 13.2 12.8' }
        ]
      },
      birch: {
        name: 'Birch', words: 'birch|birches|silver|aspen|aspens', grows: [0.45, 0.62], among: 'fir oak', far: 'tall',
        draw: [
          { pale: 'M10 22L10 14.6M10 2C13.2 4.4 14.8 9.6 13.2 13C11.8 15 8.2 15 6.8 13C5.2 9.6 6.8 4.4 10 2ZM10 14.6L10 8.4M10 12L12 9.8M10 10.6L8.4 8.6' },
          { pale: 'M9.8 22C9.8 19 10.4 17 10.4 14.2M10.6 1.4C13.8 4.2 15.2 9.2 13.6 12.6C12.2 14.6 8.8 14.4 7.6 12.4C6.2 9 7.8 3.8 10.6 1.4ZM10.4 14.2L10.6 8M10.5 11.4L12.4 9.2' }
        ]
      },
      willow: {
        name: 'Willow', words: 'willow|willows|weeping', grows: [0.6, 0.9], water: 1.3, among: 'oak birch', far: 'round',
        draw: [
          { pale: 'M10 22L10 14.6M2 17.4C.8 9.4 4 3.2 10 3.2C16 3.2 19.2 9.4 18 17.4C16.6 17.6 15.8 16 15.4 13.4C15.4 16.6 14.6 18.8 13 19C11.900 17.8 11.6 16 11.6 13.8C10.8 14.8 9.2 14.8 8.4 13.8C8.4 16 8.1 17.8 7 19C5.4 18.8 4.6 16.6 4.6 13.4C4.200 16 3.4 17.6 2 17.4ZM6.6 11.4C6.400 9 7 7 8.4 5.8M11.600 5.8C13 7 13.600 9 13.4 11.4' }
        ]
      },
      cypress: {
        name: 'Cypress', words: 'cypress|cypresses|poplar|poplars', grows: [0.76, 0.36], among: 'oak pine', far: 'tall',
        draw: [
          { needle: 'M10 22L10 18.4M10 .6C12.6 5.4 13.6 12.4 12.4 16.8C11.4 19 8.6 19 7.6 16.8C6.4 12.4 7.4 5.4 10 .6ZM10.4 14.6C10.9 12 10.8 9 10 6' }
        ]
      },
      pine: {
        name: 'Pine', words: 'pine|pines|taiga|cedar|cedars', grows: [0.42, 0.36], among: 'fir birch', far: 'tall',
        draw: [
          { needle: 'M10 22L10 15.3M3 13.8C1.4 11.8 3.4 9.8 5.4 10.2C3.8 8.4 5.2 6.4 7 6.7C5.8 4.6 7.4 1.2 10 1.2C12.6 1.2 14.2 4.6 13 6.7C14.8 6.4 16.2 8.4 14.6 10.2C16.6 9.8 18.6 11.8 17 13.8C14.8 15.9 12 15.7 10 15.2C8 15.7 5.2 15.9 3 13.8ZM13 6.7C12.2 7.9 10.8 8.1 9.4 7.6M14.6 10.2C13.2 11.6 11 11.8 9 11.1' },
          { needle: 'M10 22L10.2 16.6M10.1 19.4L12.8 17M4.6 15.4C2.6 14 4 11.6 6 12C4.6 10.4 5.8 8.400 7.600 8.600C6.400 7 7 5.200 8.400 5.200C8 3 9.200 .8 10.600 .8C12.200 .8 13.200 3.200 12.600 5.200C14.200 5.400 14.600 7.400 13.400 8.800C15.200 8.800 16.200 10.800 14.800 12.200C16.800 12 17.800 14.400 16 15.600C13.800 17.200 11.800 17 10.200 16.600C8.400 17 6.200 16.800 4.600 15.400ZM12.600 5.200C11.800 6.200 10.800 6.200 9.800 5.800M13.400 8.800C12.200 10 10.400 10 9.200 9.500M14.800 12.200C13.400 13.600 11 13.600 9 12.900' }
        ]
      },
      fir: {
        name: 'Fir', words: 'fir|firs|spruce|spruces|evergreen|evergreens|redwood|redwoods', grows: [0.3, 0.6], among: 'pine birch', far: 'point',
        draw: [
          { needle: 'M10 22L10 19.8M10 1.2L13.6 7.4L12 7L15.6 13L13.6 12.6L17.2 19C12.6 20 7.4 20 2.8 19L6.4 12.6L4.4 13L8 7L6.4 7.4Z' },
          { needle: 'M10 22L10 20M10 .4L12.6 5.2L11.4 5L14 9.8L12.6 9.6L15.2 14.4L13.6 14.2L16.2 19.2C12.4 20.2 7.6 20.2 3.8 19.2L6.4 14.2L4.8 14.4L7.4 9.6L6 9.8L8.6 5L7.4 5.2Z' }
        ]
      },
      snowfir: {
        name: 'Snowy fir', words: 'snow|snows|snowy|frost|frosted|frozen|winter|ice|icy', grows: [0.07, 0.5], among: 'fir bare', far: 'point snow',
        draw: [
          {
            needle: 'M10 22L10 19.8M10 1.2L13.6 7.4L12 7L15.6 13L13.6 12.6L17.2 19C12.6 20 7.4 20 2.8 19L6.4 12.6L4.4 13L8 7L6.4 7.4Z',
            snow: 'M10 1.4L12.7 6C11.900 5.400 11.300 6.800 10.200 5.800C9.200 6.800 8.300 5.400 7.300 6ZM8.200 7.300L11.800 7.300L14.200 11.300C13 10.600 12.300 12.200 11 11.100C9.800 12.300 8.700 10.800 7.600 11.700C6.900 11 6.300 11.200 5.800 11.300ZM6.600 13L13.400 13L15.700 17C14.500 16.200 13.400 17.800 12 16.700C10.600 18 9.200 16.300 8 17.300C6.800 16.300 5.300 17.200 4.300 17Z'
          },
          {
            needle: 'M10 22L10 20M10 .4L12.6 5.2L11.4 5L14 9.8L12.6 9.6L15.2 14.4L13.6 14.2L16.2 19.2C12.4 20.2 7.6 20.2 3.8 19.2L6.4 14.2L4.8 14.4L7.4 9.6L6 9.8L8.6 5L7.4 5.2Z',
            snow: 'M10 .6L12 4.300C11.200 3.900 10.800 5 10 4.300C9.200 5 8.800 3.900 8 4.300ZM8.700 5.300L11.300 5.300L13.200 8.700C12.200 8.100 11.400 9.500 10.200 8.500C9 9.500 7.900 8.100 6.800 8.700ZM7.500 9.900L12.500 9.900L14.400 13.300C13.200 12.700 12.200 14.200 10.800 13.100C9.400 14.200 8.200 12.700 5.600 13.300ZM6.500 14.500L13.500 14.500L15.300 17.900C14 17.300 12.800 18.700 11.400 17.700C9.900 18.700 8.200 17.200 4.700 17.900Z'
          }
        ]
      },
      palm: {
        name: 'Palm', words: 'palm|palms|coconut|oasis', grows: [0.92, 0.34], water: 0.5, sea: 1.2, among: 'acacia jungle', far: 'palm',
        draw: [
          { lush: 'M8.2 22C8.6 17 9.6 12 11.4 7.6M11.4 7.6C8.6 4 4.2 4.4 1.8 9C5 7 8.4 6.8 11.4 7.6ZM11.4 7.6C14.4 4.4 18.2 5.6 19.6 10.2C17.2 8 14.4 7.4 11.4 7.6ZM11.4 7.6C10.6 3.6 7.6 1.4 4.6 2C7.6 3.4 9.8 5.2 11.4 7.6ZM11.4 7.6C12 3.6 14.8 1.2 17.8 2.2C15 3.4 13 5.2 11.4 7.6ZM11.4 7.6C8.6 8.6 6.8 10.6 6.4 13.4C8.2 11.2 9.8 9.4 11.4 7.6Z' },
          { lush: 'M10.400 22C10.200 17.600 9.800 13 9.200 8.800M9.200 8.800C6.800 5.600 2.800 6 .8 10.400C3.600 8.400 6.600 8 9.200 8.800ZM9.200 8.800C11.800 5.600 15.800 6.200 17.600 10.800C15 8.800 12 8.200 9.200 8.800ZM9.200 8.800C8.200 5 5.600 3 2.800 3.800C5.600 4.800 7.600 6.600 9.200 8.800ZM9.200 8.800C9.200 4.800 11.400 2.200 14.400 2.800C12 4.200 10.400 6.200 9.200 8.800ZM9.200 8.800C11.600 9.600 13.400 11.400 13.800 14.200C12 12.200 10.400 10.600 9.200 8.800Z' }
        ]
      },
      jungle: {
        name: 'Jungle', words: 'jungle|jungles|rainforest|rainforests|mangrove|mangroves', grows: [0.93, 0.76], among: 'palm', far: 'flat',
        draw: [
          { lush: 'M10 18L10 11.7M7.4 22L10 18M12.6 22L10 18M2 10.4C-.6 8 1.4 4.8 4.6 5.4C5.6 1.2 11 .4 12.8 3.4C16.2 1.8 20 4.6 18.8 8C19.8 9.8 17.8 11.6 15.6 10.8C13 12.2 7 12.2 5.2 11C4 11.4 2.8 11.2 2 10.4ZM5.4 11.2L5.4 15M15.2 11L15.2 16.4' },
          { lush: 'M10 18.400L10 13.400M7.800 22L10 18.400M12 22L10 18.400M10 17L13.600 13.200M3.400 12.200C.6 11 .8 7.400 3.800 7C3.400 3.400 7.400 1.200 10 3.200C12.600 .8 17 2.600 16.800 6.200C19.600 7 20 10.600 17.200 11.800C15.800 13.800 12.600 13.800 11.200 12.600C9 14 4.800 14 3.400 12.200ZM5 13L5 17.200' }
        ]
      },
      acacia: {
        name: 'Acacia', words: 'acacia|acacias|baobab|baobabs', grows: [0.86, 0.42], among: 'palm', far: 'flat',
        draw: [
          { dry: 'M10 22L10 15.6M10 15.6L5.4 10.1M10 15.6L14.8 10.1M10 17.4L10.8 10.3M.8 9.4C2 5.8 6.4 4.8 10 5C13.8 4.6 18 5.8 19.2 9.400C15 10.600 5 10.600 .8 9.400Z' },
          { dry: 'M9.600 22C10 19.600 10.200 18 10 16M10 16L6.200 12.400M10 16L13.200 9M1.200 12C2 9.400 5.200 8.800 7.600 9C9.800 9 11.400 10 11.800 12C8.600 13 4.400 13 1.200 12ZM7.600 7.800C8.400 5 11.800 4.200 14 4.400C16.800 4.400 18.800 5.600 19.200 7.800C15.800 8.900 10.800 8.900 7.600 7.800Z' }
        ]
      },
      autumn: {
        name: 'Autumn leaves', words: 'autumn|amber|maple|maples|golden|gold|russet|copper|crimson|red', among: 'oak birch', far: 'round',
        draw: [
          { amber: 'M10 22L10 15.4M10 18.6L12.6 15.8M3.4 14.6C-.2 13.6 .2 9 3.4 8.4C3 4.2 7.8 2.6 10.2 4.8C13.2 2.2 18 4.6 16.8 8.6C20.2 9.6 19.8 14 16.2 14.6C14.2 16.8 11.4 16.2 10 15.2C8 16.8 5 16.6 3.4 14.6ZM10.4 11C9.2 12.2 7.4 12 6.6 10.4' },
          { amber: 'M10 22L10 15.4M5 13.2C2.2 8.8 5.4 2.8 10 2.8C14.6 2.8 17.8 8.8 15 13.2C13.2 15.8 6.8 15.8 5 13.2ZM15 8.2C15 10 14.4 11.6 13.2 12.8' }
        ]
      },
      blossom: {
        name: 'Blossom', words: 'blossom|blossoms|cherry|petal|petals|bloom|blooming|plum|rose|roses|flower|flowers|orchard', among: 'beech', far: 'round',
        draw: [
          { blossom: 'M10 22C10.6 20 9.4 18 10 15.4M10 18.4L13 15.200M2.8 13.8C.4 11.4 2 8.2 4.4 8C4.2 4.6 8 2.8 10.4 4.6C13.2 3 16.6 5 16 8.2C18.8 8.6 19.6 12.2 17.2 13.8C15.6 15.8 12.8 15.6 11.6 14.4C9.6 16.2 6.6 15.8 5.6 14.4C4.6 14.8 3.4 14.6 2.8 13.8ZM7 9.6L7.8 9.600M12.4 8L13.200 8M9.800 11.8L10.6 11.8M14.6 11.4L15.4 11.4' }
        ]
      },
      bare: {
        name: 'Dead trees', words: 'dead|withered|blighted|rotting|bare|bone|bones|haunted|cursed|charred|burnt|scorched|ash|ashes|ashen|thorn|thorns', among: 'pine', far: 'bare',
        draw: [
          { bare: 'M10 22L10 10.4M10 16.4L5.4 11M10 14L14.8 8.4M10 10.4L7.4 4.4M10 10.4L12.2 3.4M7.4 13.4L3.4 12.8M12.8 10.8L16.8 11.2M8.4 6.8L5.2 5.8M13.6 9.8L13.8 6' },
          { bare: 'M9.800 22L10.600 12M10.200 17L14.800 12.800M10.600 12L6.400 6.600M10.600 12L13 5M12.600 14.800L16.600 15M7.800 8.400L3.600 8.200M11.900 8.200L15.800 6.600M10.400 14.600L6.600 12.600' }
        ]
      },
      mushroom: {
        name: 'Mushrooms', words: 'mushroom|mushrooms|toadstool|toadstools|fungal|fungus|spore|spores', among: '', far: 'cap',
        draw: [
          {
            cap: 'M1.2 12C1.4 5.8 5.6 2.8 10 2.8C14.4 2.8 18.6 5.8 18.8 12C13.2 13.8 6.8 13.8 1.2 12Z',
            stem: 'M8.4 22C9 18.6 8.9 15.6 8.2 12.4L11.8 12.4C11.1 15.6 11 18.6 11.6 22Z',
            snow: 'M5 9.4C5 7.2 8 7.2 8 9.4C8 11.200 5 11.200 5 9.4ZM11.200 6.8C11.200 5 13.800 5 13.8 6.8C13.8 8.400 11.200 8.400 11.200 6.8ZM13.400 10.800C13.400 9.200 15.800 9.200 15.800 10.800C15.800 12 13.400 12 13.400 10.800Z'
          },
          {
            cap: 'M3.800 9.800C4 4.400 7.400 1.200 11.400 1.200C15.400 1.200 18.800 4.400 19 9.800C14.200 11.400 8.600 11.400 3.800 9.800ZM.6 17C.8 14 2.600 12.600 4.600 12.600C6.600 12.600 8.200 14 8.400 17C6 17.800 3 17.800 .6 17Z',
            stem: 'M10.200 22C10.700 18 10.600 14 10 10.400L13 10.400C12.400 14 12.300 18 12.800 22ZM3.900 22C4.100 20.600 4.100 19 3.900 17.400L5.300 17.400C5.100 19 5.100 20.600 5.300 22Z',
            snow: 'M7 7.200C7 5.200 9.800 5.200 9.800 7.200C9.800 8.800 7 8.800 7 7.200ZM12.600 4.600C12.600 3 15 3 15 4.600C15 6 12.600 6 12.600 4.600Z'
          }
        ]
      }
    };

    // A drawing as L.glyph has them, and the other way round.
    const read = (d) => d.match(/[MLCZ][^MLCZ]*/g).map((c) => [c[0]].concat((c.slice(1).match(/-?(\d+\.?\d*|\.\d+)/g) || []).map(Number)));
    const turned = (g) => g.map((c) => c.map((v, i) => (i % 2 ? 20 - v : v)));
    // The drawings of each kind: [[[ink, drawing], ...], ...]. And how far they reach to a side of
    // the foot, and up.
    const DRAWN = {};
    for (const [id, t] of Object.entries(TREES)) {
      DRAWN[id] = t.draw.map((by) => INKS.filter((ink) => by[ink]).map((ink) => [ink, read(by[ink])])).flatMap((parts) => [parts, parts.map(([ink, g]) => [ink, turned(g)])]);
      const all = DRAWN[id].flatMap((parts) => parts.flatMap(([, g]) => g.flatMap((c) => c.slice(1).reduce((out, v, i, a) => (i % 2 ? out : out.concat([[v, a[i + 1]]])), []))));
      t.ink = Object.keys(t.draw[0])[0];
      t.wide = Math.max(...all.map(([x]) => Math.abs(x - 10)));
      t.high = 22 - Math.min(...all.map(([, y]) => y));
    }

    /* ---------- What a forest is made of ---------- */

    // The kind a forest's name says it's of, or null. (A name can say two: the dead pines are dead,
    // and the golden oaks golden. These are looked for in this order. Oakwood is as good as oak wood.)
    const SAID = ['mushroom', 'bare', 'snowfir', 'fir', 'pine', 'cypress', 'palm', 'jungle', 'acacia', 'willow', 'blossom', 'autumn', 'birch', 'beech', 'oak']
      .map((id) => [id, new RegExp('\\b(' + TREES[id].words + ')(wood|woods)?\\b', 'i')]);
    const treeNamed = (name) => { const hit = name && SAID.find(([, re]) => re.test(name)); return hit ? hit[0] : null; };

    const KINDS = Object.keys(TREES), WILD = KINDS.filter((id) => TREES[id].grows);
    let noise = null;
    // How well a kind does at a place (0: just right for it; the lower, the worse).
    const fits = (t, at) => (t.grows ? -(((at.warm - t.grows[0]) / 0.15) ** 2) - ((at.wet - t.grows[1]) / 0.25) ** 2 + (t.water || 0) * at.water + (t.sea || 0) * at.sea : -1);

    // What each tree of a forest is: [[kind, which of its drawings], ...], in the order of items
    // (its trees, each [x, y, size]). like(p) says what a place is like: { warm, wet, water, sea,
    // ash } (how warm and how wet, how near a river or a lake and the sea are, all from 0 to 1, and
    // whether it's burnt). Every forest likes some kinds more than others, and each kind stands
    // together with more of its own. The same forest is always made of the same trees.
    function woodOf(sh, items, like) {
      const N = noise || (noise = L.noise3(L.hash('trees'))), own = TREES[sh.trees] ? sh.trees : treeNamed(sh.name);
      const likes = KINDS.map((id) => (L.hash(sh.id + '#' + (sh.ver || 0) + id) % 1000) / 1000);
      return items.map(([x, y]) => {
        const at = like([x, y]), h = L.hash(Math.round(x * 8) + ',' + Math.round(y * 8)), luck = (i) => ((h >>> (i % 20)) & 255) / 255;
        const best = (ids) => {
          let top = ids[0], most = -Infinity;
          for (const id of ids) {
            const i = KINDS.indexOf(id), s = fits(TREES[id], at) + 1.5 * likes[i] + 1.1 * N(x / 46, y / 46, i * 5.3) + 0.35 * luck(i);
            if (s > most) { most = s; top = id; }
          }
          return top;
        };
        const among = own ? TREES[own].among.split(' ').filter(Boolean) : [];
        const id = !own ? (at.ash ? 'bare' : best(WILD)) : among.length && luck(3) < 0.13 ? best(among) : own;
        return [id, (h >>> 11) % DRAWN[id].length];
      });
    }
    // What a wood is made of (from woodOf): [[kind, how much of it, from 0 to 1], ...], the most first.
    function mixOf(wood) {
      const n = new Map();
      for (const [id] of wood) n.set(id, (n.get(id) || 0) + 1);
      return [...n].sort((a, b) => b[1] - a[1]).map(([id, m]) => [id, m / wood.length]);
    }

    // Trees ([x, y, size, kind, drawing] each, with its foot at x, y) as SVG paths, in the order to
    // draw them: [{ ink, d }]. One that stands in front of another is drawn after it, and those that
    // don't touch are drawn together.
    function inOrder(list) {
      const ranks = [], at = [], all = list.slice().sort((a, b) => a[1] - b[1]);
      all.forEach(([x, y, s, id, n], i) => {
        const wide = TREES[id].wide * s, top = y - TREES[id].high * s;
        let rank = 0;
        for (let j = i - 1; j >= 0 && all[j][1] > top; j--) if (at[j].rank >= rank && Math.abs(at[j].x - x) < (at[j].wide + wide) * 0.88) rank = at[j].rank + 1;
        at.push({ x, wide, rank });
        const by = ranks[rank] || (ranks[rank] = {});
        for (const [ink, g] of DRAWN[id][n]) by[ink] = (by[ink] || '') + L.glyph(g, 10, 22, x, y, s);
      });
      return ranks.flatMap((by) => INKS.filter((ink) => by[ink]).map((ink) => ({ ink, d: by[ink] })));
    }

    return { TREES, INKS, DRAWN, treeNamed, woodOf, mixOf, inOrder };
  };
});
