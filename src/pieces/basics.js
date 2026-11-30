import { num, cnt, sel } from './params.js';
import { legLets, legParts, apronParts } from './legs.js';
import { handleParts } from './fronts.js';

// a top on four legs with aprons between them, the top a whole number of layers
const tableLets = { tt: 'max(1, round(max(mf * 0.5, h * 0.04) / t)) * t', ah: 'max(mf, h * 0.08)', ...legLets('w', 'd', 0.02, 'h - tt') };
const tableParts = (name) => [
  { kind: 'box', name, when: 'fits', size: ['w', 'd', 'tt'], faces: 'all', solid: true, at: [0, 0, 'h - tt'] },
  // too small for four legs: a top on two solid ends
  { kind: 'box', name, when: '!fits', size: ['w', 'd', 'h'], faces: ['top', 'left', 'right'], at: [0, 0, 0] },
  ...legParts('h - tt'),
  ...apronParts('h - tt', 'ah'),
];

export const BASICS = [
  {
    id: 'bookshelf', label: 'Bookshelf', theme: 'Basics', placement: 'floor', mat: 'board',
    tags: ['storage', 'books'], difficulty: 2,
    params: [num('w', 'Width', 10, 300), num('d', 'Depth', 10, 100), num('h', 'Height', 20, 300), cnt('shelves', 'Shelves', 0, 8)],
    defaults: { w: 80, d: 30, h: 180, shelves: 3 },
    components: [{
      kind: 'box', name: 'Bookshelf', size: ['w', 'd', 'h'], faces: ['bottom', 'top', 'left', 'right', 'back'],
      shelves: { even: 'round(shelves)', h: 'h' }, at: [0, 0, 0],
    }],
    note: 'Slide the shelves into their slots before closing the second side panel.',
  },
  {
    id: 'cabinet', label: 'Cabinet / dresser', theme: 'Basics', placement: 'floor', mat: 'board',
    tags: ['storage', 'drawers'], difficulty: 1,
    params: [num('w', 'Width', 10, 300), num('d', 'Depth', 10, 100), num('h', 'Height', 10, 250), sel('style', 'Front', ['drawers', 'doors', 'plain']), cnt('count', 'Drawers / doors', 1, 8)],
    defaults: { w: 90, d: 45, h: 85, style: 'drawers', count: 3 },
    components: [{
      kind: 'box', name: 'Cabinet', size: ['w', 'd', 'h'], faces: 'all', at: [0, 0, 0],
      scores: { front: [{ fronts: { style: 'style', count: 'round(count)', w: 'w', h: 'h' } }] },
    }, ...handleParts({ style: 'style', count: 'round(count)' })],
    note: 'Score lines on the front mark drawer or door gaps; glue the paper handles on centred on each drawer, or beside the edge where two doors meet.',
  },
  {
    id: 'table', label: 'Table', theme: 'Basics', placement: 'floor', mat: 'board',
    tags: ['table', 'dining'], difficulty: 1,
    params: [num('w', 'Width', 20, 300), num('d', 'Depth', 20, 200), num('h', 'Height', 20, 120)],
    defaults: { w: 120, d: 70, h: 75 },
    let: tableLets,
    components: tableParts('Table top'),
    note: 'Glue each leg’s layers into a post, then glue the legs into the corners under the top and the aprons between them. A very small table has two solid ends instead.',
  },
  {
    id: 'chair', label: 'Chair', theme: 'Basics', placement: 'floor', mat: 'board',
    tags: ['seating', 'dining'], difficulty: 1,
    params: [num('w', 'Width', 30, 120), num('d', 'Depth', 30, 120), num('seat', 'Seat height', 20, 70), num('back', 'Back height', 50, 140)],
    defaults: { w: 45, d: 45, seat: 45, back: 90 },
    // the backrest always rises well clear of the seat (at least 1.4 × its height)
    size: ['w', 'd', 'max(back, seat * 1.4)'],
    let: { bk: 'max(back, seat * 1.4)', st: 'max(1, round(max(mf * 0.5, seat * 0.06) / t)) * t', ...legLets('w', 'd - t', 0.02, 'seat - st') },
    components: [
      { kind: 'box', name: 'Seat', when: 'fits', size: ['w', 'd - t', 'st'], faces: 'all', solid: true, at: [0, 0, 'seat - st'] },
      // too small for legs: a seat on two solid sides
      { kind: 'box', name: 'Seat', when: '!fits', size: ['w', 'd - t', 'seat'], faces: ['top', 'left', 'right'], at: [0, 0, 0] },
      ...legParts('seat - st', 'w', 'd - t'),
      { kind: 'flat', name: 'Backrest', polys: [{ arch: [0, 0, 'w', 'bk - seat + st', 'min(w * 0.25, (bk - seat) * 0.5)'] }], plane: { upright: { y: 'd - t', z: 'seat - st' } } },
    ],
    note: 'Glue the legs under the seat’s corners (a very small chair has solid sides instead), then the backrest against the back edge of the seat.',
  },
  {
    id: 'bench', label: 'Bench / coffee table', theme: 'Basics', placement: 'floor', mat: 'board',
    tags: ['seating', 'table'], difficulty: 1,
    params: [num('w', 'Width', 20, 300), num('d', 'Depth', 15, 120), num('h', 'Height', 10, 80)],
    defaults: { w: 100, d: 40, h: 45 },
    let: tableLets,
    components: tableParts('Bench top'),
    note: 'Glue the legs into the corners under the top and the aprons between them. A very small bench has two solid ends instead.',
  },
  {
    id: 'desk', label: 'Desk', theme: 'Basics', placement: 'floor', mat: 'board',
    tags: ['table', 'work'], difficulty: 1,
    params: [num('w', 'Width', 30, 250), num('d', 'Depth', 20, 120), num('h', 'Height', 30, 120)],
    defaults: { w: 120, d: 60, h: 75 },
    // a drawer pedestal under the right end, between the aprons, when it is wide enough to box
    let: { ...tableLets, pw: 'w * 0.3', py: 'li + (lw + t) / 2' },
    components: [
      ...tableParts('Desk top'),
      {
        kind: 'box', name: 'Drawers', when: 'fits && pw >= 4 * t + mf', size: ['pw', 'd - 2 * py', 'h - tt'], faces: 'all', at: ['w - li - lw - pw', 'py', 0],
        scores: { front: [{ fronts: { style: "'drawers'", count: 3, w: 'pw', h: 'h - tt' } }] },
      },
    ],
    note: 'Glue the legs and aprons under the top, then slide the drawer box in against the right-hand legs and glue it.',
  },
];
