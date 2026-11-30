import { num, cnt } from './params.js';
import { handleParts } from './fronts.js';

const doorsFront = (count) => ({ fronts: { style: "'doors'", count, w: 'w', h: 'h' } });

export const KITCHEN = [
  {
    id: 'counter', label: 'Base cabinet', theme: 'Kitchen', placement: 'floor', mat: 'board',
    tags: ['storage', 'cooking'], difficulty: 1,
    params: [num('w', 'Width', 30, 300), num('d', 'Depth', 40, 80), num('h', 'Height', 70, 110), cnt('count', 'Doors', 1, 6)],
    defaults: { w: 100, d: 60, h: 90, count: 2 },
    components: [{ kind: 'box', name: 'Base cabinet', size: ['w', 'd', 'h'], faces: 'all', at: [0, 0, 0], scores: { front: [doorsFront('round(count)')], top: [] } }, ...handleParts({ style: "'doors'", count: 'round(count)' })],
  },
  {
    id: 'sink', label: 'Sink unit', theme: 'Kitchen', placement: 'floor', mat: 'board',
    tags: ['water', 'cooking'], difficulty: 2,
    params: [num('w', 'Width', 50, 200), num('d', 'Depth', 40, 80), num('h', 'Height', 70, 110)],
    defaults: { w: 80, d: 60, h: 90 },
    // a steel basin box drops in through the hole (inset from its rounded
    // corners) and hangs from a rim glued on the top round it
    let: {
      mx: 'max(w * 0.22, t + mf)', my: 'max(d * 0.25, t + mf)', r: 'min(w, d) * 0.08', q: 'r * 0.35 + 0.2',
      bw: 'w - 2 * mx - 2 * q', bd: 'd - 2 * my - 2 * q', bdp: 'max(h * 0.2, 2 * t + mf)', rm: 'max(mf, t)', ri: 'mf / 2',
    },
    components: [{
      kind: 'box', name: 'Sink unit', size: ['w', 'd', 'h'], faces: 'all', at: [0, 0, 0], scores: { front: [doorsFront(2)] },
      holes: { top: [{ arch: ['mx', 'my', 'w - 2 * mx', 'd - 2 * my', 'min(w, d) * 0.08'] }] },
    },
    { kind: 'box', name: 'Basin', paint: "'steel'", when: 'min(bw, bd) >= 2 * t + mf + 2 * ri', size: ['bw', 'bd', 'bdp'], faces: ['bottom', 'front', 'back', 'left', 'right'], at: ['mx + q', 'my + q', 'h - bdp'] },
    {
      kind: 'flat', name: 'Basin rim', paint: "'steel'", when: 'min(bw, bd) >= 2 * t + mf + 2 * ri', plane: { floor: { z: 'h + t' } },
      polys: [{ arch: ['mx - rm', 'my - rm', 'w - 2 * mx + 2 * rm', 'd - 2 * my + 2 * rm', 'r + rm'] }, { rect: ['mx + q + ri', 'my + q + ri', 'bw - 2 * ri', 'bd - 2 * ri'] }],
    },
    ...handleParts({ style: "'doors'", count: 2 })],
    note: 'Drop the basin box in through the hole, glue the rim on the top round it, and bend a paperclip for the tap.',
  },
  {
    id: 'stove', label: 'Stove', theme: 'Kitchen', placement: 'floor', mat: 'board',
    tags: ['cooking', 'appliance'], difficulty: 1,
    params: [num('w', 'Width', 45, 120), num('d', 'Depth', 45, 80), num('h', 'Height', 70, 110)],
    defaults: { w: 60, d: 60, h: 90 },
    let: { r: 'min(w, d) * 0.14' },
    components: [
      { repeat: 4, as: 'k', each: { kind: 'flat', name: 'Burner {k + 1}', material: 'paper', paint: "'black'", plane: { floor: { z: 'h' } }, polys: [{ circle: ['w * (k % 2 == 0 ? 0.3 : 0.7)', 'd * (k < 2 ? 0.3 : 0.7)', 'r', 32] }] } },
      {
      kind: 'box', name: 'Stove', size: ['w', 'd', 'h'], faces: 'all', at: [0, 0, 0],
      scores: {
        top: [
          { circle: ['w * 0.3', 'd * 0.3', 'r'] }, { circle: ['w * 0.7', 'd * 0.3', 'r'] },
          { circle: ['w * 0.3', 'd * 0.7', 'r'] }, { circle: ['w * 0.7', 'd * 0.7', 'r'] },
        ],
        front: [{ rect: ['w * 0.12', 'h * 0.12', 'w * 0.76', 'h * 0.58'] }, { line: [['t + 0.6', 'h * 0.8'], ['w - t - 0.6', 'h * 0.8']] }],
      },
    }],
    note: 'Glue the four burner discs on the scored circles; the score lines on the front mark the oven door.',
  },
  {
    id: 'fridge', label: 'Fridge', theme: 'Kitchen', placement: 'floor', mat: 'board',
    tags: ['cooking', 'appliance'], difficulty: 1,
    params: [num('w', 'Width', 45, 100), num('d', 'Depth', 45, 80), num('h', 'Height', 80, 210)],
    defaults: { w: 70, d: 65, h: 180 },
    components: [{
      kind: 'box', name: 'Fridge', size: ['w', 'd', 'h'], faces: 'all', at: [0, 0, 0],
      scores: { front: [
        { line: [['t + 0.6', 'h * 0.64'], ['w - t - 0.6', 'h * 0.64']] },
        { line: [['w * 0.85', 'h * 0.5'], ['w * 0.85', 'h * 0.6']] },
        { line: [['w * 0.85', 'h * 0.68'], ['w * 0.85', 'h * 0.78']] },
      ] },
    }],
  },
  {
    id: 'uppercabinet', label: 'Wall cabinet', theme: 'Kitchen', placement: 'wall', mat: 'board',
    tags: ['storage', 'wall-mounted'], difficulty: 2,
    params: [num('w', 'Width', 30, 200), num('d', 'Depth', 20, 45), num('h', 'Height', 30, 100), cnt('count', 'Doors', 1, 4)],
    defaults: { w: 80, d: 35, h: 70, count: 2 },
    components: [{ kind: 'box', name: 'Wall cabinet', size: ['w', 'd', 'h'], faces: 'all', at: [0, 0, 0], scores: { front: [doorsFront('round(count)')] } }],
    note: 'Glue it to the wall with its back flat against the wallpaper; hold it for a minute while the glue grabs.',
  },
  {
    id: 'wallshelf', label: 'Open wall shelf', theme: 'Kitchen', placement: 'wall', mat: 'board',
    tags: ['storage', 'wall-mounted'], difficulty: 2,
    params: [num('w', 'Width', 30, 200), num('d', 'Depth', 10, 40), num('h', 'Height', 20, 100), cnt('shelves', 'Shelves', 0, 4)],
    defaults: { w: 80, d: 30, h: 60, shelves: 1 },
    components: [{ kind: 'box', name: 'Wall shelf', size: ['w', 'd', 'h'], faces: ['bottom', 'top', 'left', 'right', 'back'], shelves: { even: 'round(shelves)', h: 'h' }, at: [0, 0, 0] }],
  },
  {
    id: 'island', label: 'Kitchen island', theme: 'Kitchen', placement: 'floor', mat: 'board',
    tags: ['cooking', 'storage', 'dining'], difficulty: 2,
    params: [num('w', 'Width', 80, 240), num('d', 'Depth', 50, 120), num('h', 'Height', 85, 100), num('over', 'Seating overhang', 0, 40), cnt('count', 'Doors', 1, 6)],
    defaults: { w: 140, d: 80, h: 90, over: 25, count: 3 },
    // the seating overhang never takes more than 40% of the depth
    let: { top: 'max(2 * t, 3, h * 0.04)', ov: 'min(over, d * 0.4)' },
    components: [
      { kind: 'box', name: 'Island', size: ['w', 'd - ov', 'h - top'], faces: 'all', at: [0, 0, 0], scores: { front: [doorsFront('round(count)')] } },
      { kind: 'box', name: 'Worktop', size: ['w', 'd', 'top'], faces: 'all', at: [0, 0, 'h - top'] },
      ...handleParts({ style: "'doors'", count: 'round(count)', H: 'h - top' }),
    ],
    note: 'Glue the worktop flush with the door side so the overhang sticks out at the back; slide bar stools under it.',
  },
];
