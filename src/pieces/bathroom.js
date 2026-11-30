import { num } from './params.js';
import { handleParts } from './fronts.js';

export const BATHROOM = [
  {
    id: 'bathtub', label: 'Bathtub', theme: 'Bathroom', placement: 'floor', mat: 'board',
    tags: ['water'], difficulty: 1,
    params: [num('w', 'Length', 100, 200), num('d', 'Width', 55, 100), num('h', 'Height', 40, 70)],
    defaults: { w: 170, d: 75, h: 55 },
    // the rim lies on top of the walls, its oval opening leaving wide corners
    let: { rw: 'max(mf + t, min(w, d) * 0.1)' },
    components: [
      { kind: 'box', name: 'Bathtub', paint: "'white'", size: ['w', 'd', 'h - t'], faces: ['bottom', 'front', 'back', 'left', 'right'], at: [0, 0, 0] },
      {
        kind: 'flat', name: 'Rim', paint: "'white'", plane: { floor: { z: 'h' } },
        polys: [{ rect: [0, 0, 'w', 'd'] }, { ellipse: ['w / 2', 'd / 2', 'w / 2 - rw', 'd / 2 - rw', 48] }],
      },
    ],
    note: 'Glue the rim on top of the walls. A layer of clear glue in the bottom makes convincing water.',
  },
  {
    id: 'vanity', label: 'Vanity', theme: 'Bathroom', placement: 'floor', mat: 'board',
    tags: ['water', 'storage'], difficulty: 2,
    params: [num('w', 'Width', 40, 160), num('d', 'Depth', 30, 60), num('h', 'Height', 60, 100)],
    defaults: { w: 80, d: 45, h: 85 },
    // the basin fits inside the oval hole and hangs from an oval rim on top
    let: { rx: 'min(w * 0.25, w / 2 - t - mf)', ry: 'min(d * 0.22, d / 2 - t - mf)', ba: 'rx - 0.3', bb: 'ry - 0.3', bdp: 'board ? max(1, round(h * 0.15 / t)) * t : h * 0.15', rm: 'max(mf, t)', ri: 'mf / 2' },
    components: [{
      kind: 'box', name: 'Vanity', size: ['w', 'd', 'h'], faces: 'all', at: [0, 0, 0],
      scores: { front: [{ fronts: { style: "'doors'", count: 2, w: 'w', h: 'h' } }] },
      holes: { top: [{ ellipse: ['w / 2', 'd * 0.5', 'rx', 'ry', 32] }] },
    },
    // an oval basin block (a strip and caps in card, a stack in board) dropped into the hole
    { kind: 'prism', name: 'Basin', paint: "'white'", outline: { ellipse: ['w / 2', 'd / 2', 'ba', 'bb', 40] }, h: 'bdp', at: [0, 0, 'h - bdp'] },
    {
      kind: 'flat', name: 'Basin rim', paint: "'white'", plane: { floor: { z: 'h + t' } },
      polys: [{ ellipse: ['w / 2', 'd / 2', 'rx + rm', 'ry + rm', 48] }, { ellipse: ['w / 2', 'd / 2', 'ba - ri', 'bb - ri', 48] }],
    },
    ...handleParts({ style: "'doors'", count: 2 })],
    note: 'Drop the basin box in through the oval hole and glue the rim on the top round it.',
  },
  {
    id: 'toilet', label: 'Toilet', theme: 'Bathroom', placement: 'floor', mat: 'card',
    tags: ['water'], difficulty: 2,
    params: [num('w', 'Width', 30, 50), num('d', 'Depth', 50, 80), num('h', 'Height', 60, 90)],
    defaults: { w: 40, d: 68, h: 78 },
    size: ['w', 'd', 'h'],
    // an oval bowl in front of the tank, a seat ring on it and the lid standing up against the tank
    let: {
      tank: 'd * 0.28', seat: 'h * 0.52', bw: 'w * 0.9', bd: 'd - tank', bx: '(w - bw) / 2',
      bh: 'board ? max(1, round((seat - t) / t)) * t : seat - t', sr: 'max(mf * 1.6, bw * 0.16)',
      lw: 'bw * 0.8', lh: 'min(h - bh - t, bd * 0.75)',
    },
    components: [
      { kind: 'prism', name: 'Bowl', paint: "'white'", outline: { ellipse: ['bw / 2', 'bd / 2', 'bw / 2', 'bd / 2', 40] }, h: 'bh', at: ['bx', 0, 0] },
      {
        kind: 'flat', name: 'Seat', paint: "'white'", plane: { floor: { z: 'bh + t' } }, at: ['bx', 0, 0],
        polys: [{ ellipse: ['bw / 2', 'bd / 2', 'bw / 2', 'bd / 2', 40] }, { ellipse: ['bw / 2', 'bd / 2', 'bw / 2 - sr', 'bd / 2 - sr', 40] }],
      },
      { kind: 'flat', name: 'Lid', paint: "'white'", plane: { upright: { x: '(w - lw) / 2', y: 'bd - t', z: 'bh + t' } }, polys: [{ arch: [0, 0, 'lw', 'lh'] }] },
      { kind: 'box', name: 'Tank', paint: "'white'", size: ['w', 'tank', 'h'], faces: 'all', at: [0, 'bd', 0] },
    ],
    note: 'Fold the tank and stand it against the wall, glue the bowl in front of it, the seat ring on the bowl and the lid standing up against the tank.',
  },
  {
    id: 'bathcabinet', label: 'Mirror cabinet', theme: 'Bathroom', placement: 'wall', mat: 'board',
    tags: ['water', 'storage', 'wall-mounted'], difficulty: 2,
    params: [num('w', 'Width', 30, 100), num('d', 'Depth', 10, 25), num('h', 'Height', 40, 90), { key: 'count', label: 'Doors', type: 'number', min: 1, max: 2, step: 1 }],
    defaults: { w: 60, d: 15, h: 60, count: 1 },
    let: { b: 'max(t + 1.5, min(w, h) * 0.08)' },
    components: [{
      kind: 'box', name: 'Mirror cabinet', size: ['w', 'd', 'h'], faces: 'all', at: [0, 0, 0],
      scores: { front: [{ fronts: { style: "'doors'", count: 'round(count)', w: 'w', h: 'h' } }, { rect: ['b', 'b', 'w - 2 * b', 'h - 2 * b'] }] },
    }],
    note: 'Glue mirror card (or silver foil card) inside the scored outline, then hang it above the vanity with its back flat on the wall.',
  },
];
