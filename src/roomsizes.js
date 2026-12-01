// Standard room box sizes, taken from the finished sizes of real DIY
// miniature house and book nook kits (Rolife and similar, 1:24), and the
// limits a room box can be resized within.
//
// Presets are the size of the finished box on the table (model mm, outside:
// W across the open front, D from the front to the back wall's outer face,
// H from the floor's underside to the top of the ceiling). The room itself is
// stored in real-world cm (kit.room), so a preset becomes a room size through
// the kit's scale and board thickness.

import { refitContents } from './shells/refit.js';

/** Real kits each preset is sized after (outside sizes as sold, W × D × H). */
export const ROOM_PRESETS = [
  { id: 'compact', name: 'Small room box', w: 160, d: 160, h: 150, like: 'Rolife Super Creator rooms, e.g. Sweet Dream Bedroom (16.3 × 16.3 × 15.2 cm)' },
  { id: 'standard', name: 'Standard room box', w: 210, d: 185, h: 180, like: 'Rolife DIY house rooms, e.g. Catherine’s Living Room (21.2 × 18.5 × 17.8 cm)' },
  { id: 'large', name: 'Large room box', w: 245, d: 190, h: 190, like: 'Rolife Dreamy Garden House (24.5 × 19 × 19 cm)' },
  { id: 'shop', name: 'Shop front', w: 250, d: 150, h: 195, like: 'Rolife No. 17 Café (25 × 15 × 19.5 cm)' },
  { id: 'loft', name: 'Tall loft', w: 230, d: 160, h: 260, like: 'Rolife Dora’s Loft (23 × 16 × 26 cm)' },
  { id: 'nook', name: 'Book nook size', w: 110, d: 200, h: 230, like: 'Rolife book nooks, e.g. Bookstore (11.5 × 20 × 22 cm) and Magic House (11 × 18 × 24 cm)' },
];

/** How far a room box can be resized: its finished outside size, model mm. */
export const SIZE_LIMITS = { w: [80, 300], d: [60, 300], h: [80, 300] }; // a 30 cm box still cuts on a 12 × 12 in mat

const ROOM_RANGE = [20, 1000]; // cm, as kit.js keeps any room
const KEYS = [['w', 'width'], ['d', 'depth'], ['h', 'height']];
const round1 = (v) => Math.round(v * 10) / 10;

/** Board thickness of the room box (mm). */
function boardOf(kit) {
  return kit.materials?.find((m) => m.id === kit.room?.material)?.thickness ?? 2;
}

/** Is the room open up to its gable roof, with no ceiling? (as compileKit decides) */
export function openToRoof(kit) {
  const m = kit.materials?.find((x) => x.id === kit.room?.material);
  return !kit.shell && kit.room?.ceiling === false && kit.room?.roof?.type === 'gable' && m?.kind === 'board';
}

/** Boards each way: two sides across, the back wall in depth, the floor and the ceiling up (no ceiling under an open roof). */
const walls = (kit, t) => ({ w: 2 * t, d: t, h: openToRoof(kit) ? t : 2 * t });

/** The finished outside size (mm) of the kit's room box, roof aside: { w, d, h }. */
export function finishedSize(kit) {
  const s = 10 / kit.scale, t = boardOf(kit), add = walls(kit, t);
  return Object.fromEntries(KEYS.map(([k, rk]) => [k, kit.room[rk] * s + add[k]]));
}

/** The room (real cm: { width, depth, height }) that makes a box of outside size `mm` ({ w, d, h }). */
export function roomForSize(kit, mm) {
  const per = kit.scale / 10, t = boardOf(kit), add = walls(kit, t);
  return Object.fromEntries(KEYS.map(([k, rk]) => [rk, Math.min(ROOM_RANGE[1], Math.max(ROOM_RANGE[0], round1((mm[k] - add[k]) * per)))]));
}

/** The real-cm range each room size can take at the kit's scale: { width: [lo, hi], depth, height }. */
export function roomLimits(kit) {
  const lo = roomForSize(kit, { w: SIZE_LIMITS.w[0], d: SIZE_LIMITS.d[0], h: SIZE_LIMITS.h[0] });
  const hi = roomForSize(kit, { w: SIZE_LIMITS.w[1], d: SIZE_LIMITS.d[1], h: SIZE_LIMITS.h[1] });
  return Object.fromEntries(KEYS.map(([, rk]) => [rk, [Math.ceil(lo[rk]), Math.floor(hi[rk])]]));
}

/** The preset the room box is sized to now (within half a millimetre), or null. */
export function currentPreset(kit) {
  const now = finishedSize(kit);
  return ROOM_PRESETS.find((p) => KEYS.every(([k]) => Math.abs(now[k] - p[k]) < 0.5)) || null;
}

/**
 * Resize `kit`'s room (in place) to `to` (real cm { width, depth, height }),
 * bringing its contents along. Across and in depth pieces keep their share of
 * the free floor. A taller room leaves windows, shelves and lights at their
 * height from the floor; a lower one brings them down with it, each keeping
 * its share of the wall. Returns { removed: [names], moved }.
 */
export function resizeRoom(kit, to) {
  const from = { width: kit.room.width, depth: kit.room.depth, height: kit.room.height };
  const mid = { width: to.width, depth: to.depth, height: from.height };
  const a = refitContents(kit, from, mid);
  // a lower room brings what's up the walls down with it; a taller one leaves it where it is
  const b = to.height < from.height ? refitContents(kit, mid, to) : { removed: [], moved: 0 };
  Object.assign(kit.room, { width: to.width, depth: to.depth, height: to.height });
  return { removed: [...a.removed, ...b.removed], moved: a.moved + b.moved };
}

/** Resize `kit`'s room box to preset `id`; see resizeRoom. */
export function applyPreset(kit, id) {
  const p = ROOM_PRESETS.find((x) => x.id === id);
  if (!p) return { removed: [], moved: 0 };
  return resizeRoom(kit, roomForSize(kit, p));
}

/**
 * Set `kit`'s scale (in place). Where the room box would then be bigger than
 * the resize limits (too big to cut), it is brought back: a standard size box
 * stays that kit size at the new scale, any other room comes down to the
 * largest box allowed, its contents brought along. A shell sizes its own room,
 * so it is left alone. Returns { removed: [names], kept: preset id or null }.
 */
export function setScale(kit, scale) {
  const was = kit.shell ? null : currentPreset(kit);
  kit.scale = scale;
  if (kit.shell) return { removed: [], kept: null };
  const now = finishedSize(kit);
  if (KEYS.every(([k]) => now[k] <= SIZE_LIMITS[k][1] + 0.5)) return { removed: [], kept: null };
  const target = was || Object.fromEntries(KEYS.map(([k]) => [k, Math.min(now[k], SIZE_LIMITS[k][1])]));
  const { removed } = resizeRoom(kit, roomForSize(kit, target));
  return { removed, kept: was?.id ?? null };
}
