import { num, sel } from './params.js';

export const DECOR = [
  {
    id: 'rug', label: 'Rug', theme: 'Decor', placement: 'floor', mat: 'fabric',
    tags: ['textile', 'floor'], difficulty: 1,
    params: [num('w', 'Width', 10, 400), num('d', 'Depth', 10, 400), sel('shape', 'Shape', ['oval', 'rect', 'round'])],
    defaults: { w: 140, d: 90, shape: 'oval' },
    size: ['w', "shape == 'round' ? w : d", 0],
    components: [{
      kind: 'flat', name: 'Rug', plane: { floor: { z: 0.05 } }, surface: true,
      polys: [
        { when: "shape == 'rect'", rect: [0, 0, 'w', 'd'] },
        { when: "shape == 'round'", ellipse: ['w / 2', 'w / 2', 'w / 2', 'w / 2', 64] },
        { when: "shape != 'rect' && shape != 'round'", ellipse: ['w / 2', 'd / 2', 'w / 2', 'd / 2', 64] },
      ],
    }],
  },
  {
    id: 'plant', label: 'Potted plant', theme: 'Decor', placement: 'floor', mat: 'card',
    tags: ['plant', 'green'], difficulty: 2,
    params: [num('w', 'Pot width', 10, 60), num('h', 'Pot height', 10, 60), num('leaf', 'Plant height', 20, 150)],
    defaults: { w: 30, h: 30, leaf: 70 },
    // the leaves spread 1.8 × the pot's width, so that is the plan's width
    size: ['w * 1.8', 'w', 'h + max(1, leaf * 0.05) + leaf * 0.9'],
    let: { lw: 'w * 1.8', px: '(lw - w) / 2', sw: 'max(mf, w * 0.12)', gap: 'max(1, leaf * 0.05)', slot: 'max(1.5, t + 0.3)' },
    components: [
      { kind: 'box', name: 'Pot', when: '!board || w - sw - 0.4 >= 2 * mf + 0.1', size: ['w', 'w', 'h'], faces: 'all', at: ['px', 0, 0], holes: { top: [{ rect: ['(w - sw) / 2 - 0.2', '(w + t - slot) / 2', 'sw + 0.4', 'slot'] }] } },
      // a board pot too narrow to keep a cuttable rim round the stem's slot is a laminated block, slot and all
      { kind: 'box', name: 'Pot', when: 'board && w - sw - 0.4 < 2 * mf + 0.1', solid: true, size: ['w', 'w', 'h'], faces: 'all', at: ['px', 0, 0], holes: { top: [{ rect: ['(w - sw) / 2 - 0.2', '(w + t - slot) / 2', 'sw + 0.4', 'slot'] }] } },
      { kind: 'flat', name: 'Leaves', paint: "'leaf'", polys: [{ plant: ['lw', 'leaf', 3.5, 'sw', 'h - t + gap'] }], plane: { upright: { x: 0, y: 'w / 2', z: 't' } } },
    ],
    note: 'Fold up the pot (its top is the soil), push the stem down through the slot until it stands on the pot floor, and glue it. Dab glue and coffee grounds on top for soil.',
  },
  {
    id: 'frame', label: 'Picture frame', theme: 'Decor', placement: 'wall', mat: 'card',
    tags: ['art', 'wall-mounted'], difficulty: 1,
    params: [num('w', 'Width', 5, 200), num('h', 'Height', 5, 200), num('border', 'Border', 1, 30)],
    defaults: { w: 40, h: 50, border: 5 },
    size: ['w', 0, 'h'],
    let: { W: 'max(w, mf)', H: 'max(h, mf)', b: 'max(mf, min(border, W / 2 - 0.5, H / 2 - 0.5))' },
    components: [
      { kind: 'flat', name: 'Picture', paint: "'print'", when: 'W - 2 * b >= mf && H - 2 * b >= mf', polys: [{ rect: ['b', 'b', 'W - 2 * b', 'H - 2 * b'] }], wall: true, surface: true },
      { kind: 'flat', name: 'Frame', polys: [{ rect: [0, 0, 'W', 'H'] }, { when: 'W - 2 * b >= mf && H - 2 * b >= mf', rect: ['b', 'b', 'W - 2 * b', 'H - 2 * b'] }], wall: true, surface: true },
    ],
    note: 'Glue the picture (a print cut to the opening) on the wall and the frame over it.',
  },
  {
    id: 'mirror', label: 'Round mirror / clock', theme: 'Decor', placement: 'wall', mat: 'card',
    tags: ['clock', 'wall-mounted'], difficulty: 1,
    params: [num('w', 'Diameter', 5, 150), num('border', 'Rim', 1, 20)],
    defaults: { w: 45, border: 4 },
    size: ['w', 0, 'w'],
    let: { r: 'max(w, mf) / 2', b: 'max(mf * 1.01, min(border, r - 0.5))' },
    components: [
      { kind: 'flat', name: 'Mirror', paint: "'mirror'", when: 'r - b >= mf / 2', polys: [{ ellipse: ['r', 'r', 'r - b', 'r - b', 64] }], wall: true, surface: true },
      { kind: 'flat', name: 'Mirror rim', polys: [{ ellipse: ['r', 'r', 'r', 'r', 64] }, { when: 'r - b >= mf / 2', ellipse: ['r', 'r', 'r - b', 'r - b', 64] }], wall: true, surface: true },
    ],
    note: 'Cut the mirror from mirror card (or a printed clock face), glue it on the wall and the rim round it.',
  },
  {
    id: 'tv', label: 'Wall TV', theme: 'Decor', placement: 'wall', mat: 'card',
    tags: ['media', 'wall-mounted'], difficulty: 1,
    params: [num('w', 'Width', 40, 200), num('h', 'Height', 25, 120)],
    defaults: { w: 100, h: 60 },
    size: ['w', 0, 'h'],
    let: { b: 'max(1, min(w, h) * 0.05)' },
    components: [{ kind: 'flat', name: 'TV', paint: "'screen'", polys: [{ rect: [0, 0, 'w', 'h'] }], scores: [{ rect: ['b', 'b', 'w - 2 * b', 'h - 2 * b'] }], wall: true, surface: true }],
    note: 'Glue a printed screen inside the score line, or leave it plain black.',
  },
  {
    id: 'curtains', label: 'Curtains', theme: 'Decor', placement: 'wall', mat: 'card',
    tags: ['textile', 'window'], difficulty: 1,
    params: [num('w', 'Window width', 30, 250), num('h', 'Drop', 40, 250)],
    defaults: { w: 110, h: 150 },
    size: ['w', 0, 'h'],
    let: { pw: 'w * 0.3' },
    components: [
      { kind: 'flat', name: 'Left curtain', polys: [{ drape: [0, 'pw', 'h'] }], wall: true, surface: true },
      { kind: 'flat', name: 'Right curtain', polys: [{ drape: ['w - pw', 'pw', 'h'] }], wall: true, surface: true },
    ],
    note: 'Centre the curtains on a window; fabric-backed paper or thin felt drapes nicely.',
  },
  {
    id: 'coatrack', label: 'Hall coat stand', theme: 'Decor', placement: 'floor', mat: 'board',
    tags: ['clothes', 'hall'], difficulty: 1,
    params: [num('w', 'Spread', 30, 70), num('h', 'Height', 150, 200)],
    defaults: { w: 45, h: 175 },
    // the base is never smaller than the knife can slot (10.4 mm square): the
    // plan size allows for it, and the stand is centred over it
    size: ['max(w, 10.4)', 'max(w * 0.6, 10.4)', 'h'],
    let: { p: 'max(4, mf, w * 0.1)', b: 'max(w * 0.6, p + 2 * mf + 0.4)', WW: 'max(w, b)', c: 'w / 2', q: 'p / 2', h1: 'h * 0.78', rise: 'w * 0.2', bh: 'max(2 * t, round(max(3, h * 0.03) / t) * t)' },
    components: [
      { kind: 'box', name: 'Base', size: ['b', 'b', 'bh'], faces: 'all', at: ['(WW - b) / 2', 0, 0], holes: { top: [{ rect: ['b / 2 - q - 0.2', '(b - t) / 2 - 0.15', 'p + 0.4', 't + 0.3'] }] } },
      {
        kind: 'flat', name: 'Stand', plane: { upright: { x: '(WW - w) / 2', y: '(b - t) / 2', z: 't' } },
        polys: [{ poly: [
          ['c - q', 0], ['c + q', 0], ['c + q', 'h1'], ['w', 'h1 + rise'], ['w', 'h1 + rise + p'], ['c + q', 'h1 + p'],
          ['c + q', 'h - t'], ['c - q', 'h - t'], ['c - q', 'h1 + p'], [0, 'h1 + rise + p'], [0, 'h1 + rise'], ['c - q', 'h1'],
        ] }],
      },
    ],
    note: 'Glue the base box together, push the stand down through the slot in its top until it stands on the base floor, and glue it upright.',
  },
  {
    id: 'wallclock', label: 'Wall clock', theme: 'Decor', placement: 'wall', mat: 'card',
    tags: ['clock', 'wall-mounted'], difficulty: 1,
    params: [num('w', 'Diameter', 10, 60), { key: 'hour', label: 'Hour', type: 'number', min: 1, max: 12, step: 1 }, { key: 'minute', label: 'Minutes', type: 'number', min: 0, max: 55, step: 5 }],
    defaults: { w: 30, hour: 10, minute: 10 },
    size: ['w', 0, 'w'],
    let: {
      r: 'w / 2', in: 'r * 0.78', out: 'r * 0.9',
      ah: 'PI / 2 - ((hour % 12) + minute / 60) * PI / 6', am: 'PI / 2 - minute * PI / 30',
    },
    components: [{
      kind: 'flat', name: 'Clock face', wall: true, surface: true,
      polys: [{ circle: ['r', 'r', 'r', 64] }],
      scores: [
        { repeat: 12, as: 'k', let: { a: 'k * PI / 6' }, each: { line: [['r + cos(a) * in', 'r + sin(a) * in'], ['r + cos(a) * out', 'r + sin(a) * out']] } },
        { line: [['r', 'r'], ['r + cos(ah) * r * 0.5', 'r + sin(ah) * r * 0.5']] },
        { line: [['r', 'r'], ['r + cos(am) * r * 0.72', 'r + sin(am) * r * 0.72']] },
      ],
    }],
    note: 'The score lines mark the hour ticks and hands — trace them with a fine black pen, or set the time you like before cutting.',
  },
  {
    id: 'pottedtree', label: 'Potted tree', theme: 'Decor', placement: 'floor', mat: 'card',
    tags: ['plant', 'green'], difficulty: 2,
    params: [num('p', 'Pot width', 15, 50), num('ph', 'Pot height', 15, 50), num('h', 'Tree height', 80, 220), num('cw', 'Crown width', 40, 120)],
    defaults: { p: 30, ph: 28, h: 160, cw: 70 },
    size: ['max(cw, p)', 'max(cw, p)', 'h'],
    let: { tw: 'max(3, mf, p * 0.15)', P: 'board ? max(p, tw + 0.4 + 2 * (mf + t)) : p', W: 'max(cw, P)', ch: 'h * 0.55', sl: 'max(1.5, t + 0.3)' },
    components: [
      { kind: 'box', name: 'Pot', size: ['P', 'P', 'ph'], faces: 'all', at: ['(W - P) / 2', '(W - P) / 2', 0], holes: { top: [{ rect: ['(P - tw) / 2 - 0.2', '(P - sl) / 2', 'tw + 0.4', 'sl'] }] } },
      { kind: 'flat', name: 'Crown A', paint: "'leaf'", plane: { upright: { x: '(W - cw) / 2', y: '(W - t) / 2', z: 't' } }, polys: [{ plant: ['cw', 'ch', 4, 'tw', 'h - ch - t', 'sl', 'mf'] }] },
      { kind: 'flat', name: 'Crown B', paint: "'fern'", plane: { custom: { o: ['(W - t) / 2', '(W - cw) / 2', 'h - ch'], U: [0, 1, 0], V: [0, 0, 1], n: [-1, 0, 0] } }, polys: [{ plant: ['cw', 'ch', 4, 0, 0, '-sl', 'mf'] }] },
    ],
    note: 'Crown A carries the trunk and has a slit from the top; crown B has a slit from the bottom. Fold up the pot (its top is the soil), push the trunk down through the slot until it stands on the pot floor and glue it, then slide crown B down onto crown A so the slits lock crosswise.',
  },
  {
    id: 'planter', label: 'Garden planter', theme: 'Decor', placement: 'floor', mat: 'board',
    tags: ['plant', 'garden', 'green'], difficulty: 1,
    params: [num('w', 'Length', 30, 150), num('d', 'Width', 25, 50), num('h', 'Height', 20, 60), num('leaf', 'Plant height', 20, 80)],
    defaults: { w: 80, d: 30, h: 35, leaf: 40 },
    size: ['w', 'd', 'h + max(1, leaf * 0.05) + leaf * 0.9'],
    let: { sw: 'max(3, min(w * 0.5, w - 2 * t - 8))', gap: 'max(1, leaf * 0.05)', slot: 't + 0.3' },
    components: [
      {
        kind: 'box', name: 'Planter', size: ['w', 'd', 'h'], faces: 'all', at: [0, 0, 0],
        scores: { front: [{ repeat: 2, as: 'k', each: { line: [['t + 0.6', 'h * (k + 1) / 3'], ['w - t - 0.6', 'h * (k + 1) / 3']] } }] },
        holes: { top: [{ rect: ['(w - sw) / 2 - 0.2', '(d - slot) / 2', 'sw + 0.4', 'slot'] }] },
      },
      { kind: 'flat', name: 'Greenery', paint: "'leaf'", plane: { upright: { y: '(d - t) / 2', z: 't' } }, polys: [{ plant: ['w', 'leaf', 3.5, 'sw', 'h - t + gap'] }] },
    ],
    note: 'The score lines read as planks and the top is the soil. Push the greenery’s stem through the slot until it stands on the trough floor and glue it; crumbled cork on top looks like soil.',
  },
];
