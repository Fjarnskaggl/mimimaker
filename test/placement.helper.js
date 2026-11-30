// Placement checks for a kit's furniture, from the compiled 3D model: every
// piece inside the room, no two solid pieces in the same space, and the floor
// in front of each door (its swing) left clear. Used by the room-type and
// gallery-kit tests; returns readable problems ([] when all is well).
import { compileKit } from '../src/kit.js';
import { CATALOG } from '../src/catalog.js';

const TOL = 0.3; // mm: less than this counts as touching
const SWING = 0.5;

function boxesOf(compiled) {
  const boxes = new Map();
  for (const f of compiled.faces3d) {
    if (f.item == null || f.glow) continue;
    const b = boxes.get(f.item) || { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
    const th = f.thickness || 0;
    for (const r of f.polys) for (const p of r) for (const s of [0, -th]) for (let i = 0; i < 3; i++) {
      const v = p[i] + f.n[i] * s;
      b.lo[i] = Math.min(b.lo[i], v); b.hi[i] = Math.max(b.hi[i], v);
    }
    boxes.set(f.item, b);
  }
  return boxes;
}

const overlap = (A, B) => [0, 1, 2].map((i) => Math.min(A.hi[i], B.hi[i]) - Math.max(A.lo[i], B.lo[i]));

/** Flat pieces lie on the floor under others (rugs): they overlap by design. */
const flat = (item) => item.type === 'rug' || CATALOG[item.type]?.flat;

export function placementProblems(kit) {
  const c = compileKit(structuredClone(kit));
  const k = c.kit || kit;
  const s = 10 / kit.scale;
  const mat = kit.materials.find((m) => m.id === kit.room.material);
  const t = mat.thickness;
  const W = kit.room.width * s + 2 * t, D = kit.room.depth * s + t;
  const H = kit.room.height * s + t;
  const boxes = boxesOf(c);
  const out = [];
  const name = (i) => `item ${i} (${kit.items[i].type})`;
  for (const [i, b] of boxes) {
    const poke = Math.max(t - b.lo[0], b.hi[0] - (W - t), -b.lo[1], b.hi[1] - (D - t), t - b.lo[2], kit.room.ceiling ? b.hi[2] - H : 0);
    if (poke > TOL) out.push(`${name(i)} goes ${poke.toFixed(2)} mm into a wall, the floor or the ceiling`);
  }
  const ids = [...boxes.keys()].filter((i) => !flat(kit.items[i]));
  for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
    const o = overlap(boxes.get(ids[a]), boxes.get(ids[b]));
    if (o.every((v) => v > TOL)) out.push(`${name(ids[a])} and ${name(ids[b])} share ${o.map((v) => v.toFixed(1)).join(' × ')} mm of space`);
  }
  // a door's swing: the floor in front of it, half as deep as the door is
  // wide (walking room through it; nothing stands in the doorway)
  for (const o of k.openings || kit.openings || []) {
    if (o.kind !== 'door' && o.kind !== 'archdoor') continue;
    const w = o.width * s;
    const u0 = o.pos * s - w / 2, u1 = o.pos * s + w / 2, d = w * SWING;
    const zone = o.wall === 'back' ? { lo: [t + u0, D - t - d, t], hi: [t + u1, D - t, t + o.height * s] }
      : o.wall === 'left' ? { lo: [t, u0, t], hi: [t + d, u1, t + o.height * s] }
        : { lo: [W - t - d, u0, t], hi: [W - t, u1, t + o.height * s] };
    for (const i of ids) {
      if (kit.items[i].wall) continue; // hung on a wall above the door's reach
      const ov = overlap(boxes.get(i), zone);
      if (ov.every((v) => v > TOL)) out.push(`${name(i)} stands in the swing of the ${o.wall} ${o.kind} (${ov.map((v) => v.toFixed(1)).join(" × ")} mm)`);
    }
  }
  return out;
}
