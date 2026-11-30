import { num, cnt } from './params.js';
import { legLets, legParts } from './legs.js';
import { handleParts } from './fronts.js';

const drawerBox = (name, style) => [{
  kind: 'box', name, size: ['w', 'd', 'h'], faces: 'all', at: [0, 0, 0],
  scores: { front: [{ fronts: { style: `'${style}'`, count: 'round(count)', w: 'w', h: 'h' } }] },
}, ...handleParts({ style: `'${style}'`, count: 'round(count)' })];

export const BEDROOM = [
  {
    id: 'bed', label: 'Bed', theme: 'Bedroom', placement: 'floor', mat: 'board',
    tags: ['sleep'], difficulty: 1,
    params: [num('w', 'Width', 60, 220), num('d', 'Length', 120, 240), num('h', 'Base height', 15, 80), num('head', 'Headboard height', 40, 160)],
    defaults: { w: 140, d: 200, h: 45, head: 100 },
    // the headboard always stands clear above the base (at least 1.5 × its height)
    size: ['w', 'd', 'max(head, h * 1.5)'],
    // legs, a frame on them and a mattress on the frame, its top at the base
    // height (frame and mattress whole layers in board, so they stack flush); one pillow on a narrow bed, two on a wide one
    let: {
      hb: 'max(head, h * 1.5)', ...legLets('w', 'd - t', 0, 'h * 0.3'),
      lg: 'fits ? h * 0.3 : 0', fh: 'board ? max(1, round((fits ? h * 0.3 : h * 0.6) / t)) * t : fits ? h * 0.3 : h * 0.6', mi: 'min(w, d) * 0.015', mz: 'lg + fh', mh: 'board ? max(1, floor((h - lg - fh) / t + 0.01)) * t : h - lg - fh',
      np: 'w > d * 0.6 ? 2 : 1', pd: 'd * 0.14', ph: 'ceil(max(mf, h * 0.18) / t - 0.01) * t', pw: '(w - 2 * mi) / (w > d * 0.6 ? 2 : 1)',
    },
    components: [
      { kind: 'box', name: 'Bed frame', size: ['w', 'd - t', 'fh'], faces: 'all', at: [0, 0, 'lg'] },
      ...legParts('lg', 'w', 'd - t'),
      { kind: 'box', name: 'Mattress', paint: "'linen'", size: ['w - 2 * mi', 'd - t - mi', 'mh'], faces: 'all', at: ['mi', 'mi', 'mz'] },
      {
        repeat: 'np', as: 'k', each: {
          kind: 'box', name: 'Pillow {k + 1}', paint: "'white'", size: ['pw * 0.84', 'pd', 'ph'], faces: 'all', solid: true,
          at: ['mi + k * pw + pw * 0.08', 'd - t - pd - mi * 2', 'mz + mh'],
        },
      },
      { kind: 'flat', name: 'Headboard', polys: [{ arch: [0, 0, 'w', 'hb', 'min(w * 0.12, hb * 0.3)'] }], plane: { upright: { y: 'd - t' } } },
    ],
    note: 'Glue the legs under the frame’s corners, the mattress on the frame and the headboard flat against the back of both, bottom edges flush. Glue the pillows at the head. A felt rectangle makes a quick blanket.',
  },
  {
    id: 'nightstand', label: 'Nightstand', theme: 'Bedroom', placement: 'floor', mat: 'board',
    tags: ['storage', 'drawers', 'sleep'], difficulty: 1,
    params: [num('w', 'Width', 10, 120), num('d', 'Depth', 10, 80), num('h', 'Height', 10, 120), cnt('count', 'Drawers', 1, 4)],
    defaults: { w: 45, d: 40, h: 55, count: 2 },
    components: drawerBox('Nightstand', 'drawers'),
  },
  {
    id: 'dresser', label: 'Chest of drawers', theme: 'Bedroom', placement: 'floor', mat: 'board',
    tags: ['storage', 'drawers'], difficulty: 1,
    params: [num('w', 'Width', 40, 200), num('d', 'Depth', 25, 70), num('h', 'Height', 40, 140), cnt('count', 'Drawers', 2, 7)],
    defaults: { w: 100, d: 45, h: 95, count: 4 },
    components: drawerBox('Dresser', 'drawers'),
  },
  {
    id: 'wardrobe', label: 'Wardrobe', theme: 'Bedroom', placement: 'floor', mat: 'board',
    tags: ['storage', 'clothes'], difficulty: 1,
    params: [num('w', 'Width', 30, 300), num('d', 'Depth', 20, 100), num('h', 'Height', 60, 280), cnt('count', 'Doors', 1, 4)],
    defaults: { w: 100, d: 60, h: 200, count: 2 },
    components: drawerBox('Wardrobe', 'doors'),
  },
  {
    id: 'bunkbed', label: 'Bunk bed', theme: 'Bedroom', placement: 'floor', mat: 'board',
    tags: ['sleep', 'kids'], difficulty: 3,
    params: [num('w', 'Width', 70, 140), num('d', 'Length', 160, 220), num('h', 'Lower deck height', 20, 50), num('H', 'Total height', 120, 200), num('deck', 'Deck thickness', 10, 30)],
    defaults: { w: 90, d: 200, h: 35, H: 160, deck: 20 },
    // Whatever the sliders say, the upper deck clears the lower by a quarter of
    // the bed's length (room to sit up), and the ends stand 15% of the length
    // above the top deck, so the bed grows taller than H when it must. `top`
    // is that height; the plan size (which sees only the sliders) repeats it.
    size: ['w', 'd', 'max(H, max(H * 0.55, h + d * 0.25) + deck + d * 0.15)'],
    let: {
      rail: 'max(3, w * 0.08)', up: 'max(H * 0.55, h + d * 0.25)', top: 'max(H, up + deck + d * 0.15)', dd: 'd - 2 * t',
      gh: 'min(max(mf, d * 0.08), top - up - deck - rail)',
    },
    components: [
      { kind: 'box', name: 'Lower deck', size: ['w', 'dd', 'h'], faces: 'all', at: [0, 't', 0] },
      { kind: 'box', name: 'Upper deck', size: ['w', 'dd', 'deck'], faces: 'all', at: [0, 't', 'up'] },
      {
        repeat: 2, as: 'k', each: {
          kind: 'flat', name: "{k == 0 ? 'Foot end' : 'Head end'}", plane: { upright: { y: 'k * (d - t)' } },
          polys: [
            { rect: [0, 0, 'w', 'top'] },
            { rect: ['rail', 'h', 'w - 2 * rail', 'up - h'] },
            { rect: ['rail', 'up + deck', 'w - 2 * rail', 'top - up - deck - rail'] },
          ],
        },
      },
      {
        // guard rails along both long sides of the top bunk, on its edges between the ends
        repeat: 2, as: 'k', each: {
          kind: 'flat', name: "{k == 0 ? 'Left' : 'Right'} guard rail",
          plane: { custom: { o: ['k == 0 ? 0 : w', 't', 'up + deck'], U: [0, 1, 0], V: [0, 0, 1], n: ['k == 0 ? -1 : 1', 0, 0] } },
          polys: [{ rect: [0, 0, 'dd', 'gh'] }],
        },
      },
    ],
    note: 'Glue both decks to one end panel first, check they are square, then add the other end. Glue the guard rails along the edges of the top bunk, between the ends. Lean a library ladder against the side to climb up.',
  },
  {
    id: 'dressingtable', label: 'Dressing table', theme: 'Bedroom', placement: 'floor', mat: 'board',
    tags: ['clothes', 'mirror'], difficulty: 2,
    params: [num('w', 'Width', 60, 140), num('d', 'Depth', 30, 55), num('h', 'Height', 65, 80), num('mh', 'Mirror height', 30, 80)],
    defaults: { w: 100, d: 45, h: 75, mh: 55 },
    size: ['w', 'd', 'h + mh'],
    let: { mw: 'w * 0.6', b: 'max(3.2, mw * 0.06)' },
    components: [
      { kind: 'box', name: 'Dressing table', size: ['w', 'd', 'h'], faces: ['top', 'left', 'right', 'back'], at: [0, 0, 0] },
      {
        kind: 'flat', name: 'Mirror frame', plane: { upright: { y: 'd - t', z: 'h' } },
        polys: [{ arch: ['(w - mw) / 2', 0, 'mw', 'mh'] }, { arch: ['(w - mw) / 2 + b', 'b', 'mw - 2 * b', 'mh - 2 * b'] }],
      },
      { kind: 'flat', name: 'Mirror', paint: "'mirror'", material: 'paper', when: 'mw - 2 * b >= mf && mh - 2 * b >= mf', plane: { upright: { y: 'd - t', z: 'h' } }, polys: [{ arch: ['(w - mw) / 2 + b', 'b', 'mw - 2 * b', 'mh - 2 * b'] }] },
    ],
    note: 'Cut the mirror from mirror card to fit the frame’s opening, and glue the frame upright along the back edge of the top. A bead and a scrap of lace make a tiny jewellery box.',
  },
  {
    id: 'crib', label: 'Crib', theme: 'Bedroom', placement: 'floor', mat: 'board',
    tags: ['sleep', 'kids'], difficulty: 3,
    params: [num('w', 'Length', 60, 130), num('d', 'Width', 40, 70), num('h', 'Height', 60, 100), cnt('slats', 'Slats per side', 2, 6)],
    defaults: { w: 100, d: 55, h: 85, slats: 4 },
    let: {
      r: 'max(3, h * 0.1)', inner: 'w - 2 * t - 2 * r', n: 'max(1, min(round(slats), floor((inner - 3) / 6)))', sw: 'inner / (2 * n + 1)',
      bz: 'h * 0.35', bh: 'max(3, 2 * t, h * 0.06)',
    },
    components: [
      { kind: 'box', name: 'Mattress base', size: ['w - 2 * t', 'd - 2 * t', 'bh'], faces: 'all', at: ['t', 't', 'bz'] },
      {
        repeat: 2, as: 's', each: {
          kind: 'flat', name: "Side {s == 0 ? 'front' : 'back'}", plane: { upright: { x: 't', y: 's * (d - t)' } },
          polys: [{ rect: [0, 0, 'w - 2 * t', 'h'] }, { repeat: 'n + 1', as: 'k', each: { rect: ['r + 2 * k * sw', 'r', 'sw', 'h - 2 * r'] } }],
        },
      },
      {
        repeat: 2, as: 'e', each: {
          kind: 'flat', name: "End {e == 0 ? 'left' : 'right'}",
          plane: { custom: { o: ['e * w', 0, 0], U: [0, 1, 0], V: [0, 0, 1], n: ['e == 0 ? -1 : 1', 0, 0] } },
          polys: [{ rect: [0, 0, 'd', 'h'] }],
        },
      },
    ],
    note: 'Glue the mattress base between the two ends about a third of the way up, then glue the slatted sides between the ends, against the mattress base. Slats are never narrower than the knife cuts cleanly, so a small crib has fewer. A folded felt square makes the blanket.',
  },
];
