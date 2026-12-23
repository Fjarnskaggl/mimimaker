// Bring a room's contents into a room of another size: furniture, wall
// pieces, windows and doors, lights and the power box. Used when a book-nook
// shell (whose inside becomes the room) is switched on, resized or off, so
// nothing is left hanging outside the walls.
//
// Positions keep their share of the free space on each axis: a piece against
// a wall stays against it, one in the middle stays in the middle. A piece
// that ends up in another's space moves to the nearest free spot; what is
// bigger than the new room, or finds no free spot, is taken out and listed.
// All sizes are real-world cm, as in kit.room.

import { CATALOG } from '../catalog.js';
import { itemParams, footprint, wallSpan } from '../plan.js';
import { itemSize } from '../catalog.js';

const EPS = 1e-6;
const WALL_LEN = (wall, room) => (wall === 'back' ? room.width : room.depth);
/** An opening keeps this much wall (cm) at each end and above it. */
const OPENING_EDGE = 5;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
/** Map `lo` (the low edge of a span `len` long) from [0, A] into [0, B], keeping its share of the free space. */
function share(lo, len, A, B) {
  if (A - len <= EPS) return clamp((B - len) / 2, 0, B - len);
  return clamp((lo * (B - len)) / (A - len), 0, B - len);
}
/** The same for a point. */
const point = (v, A, B) => clamp(A > EPS ? (v * B) / A : B / 2, 0, B);
const round = (v) => Math.round(v * 10) / 10;

function sizeOf(item) {
  const [w, d, h] = itemSize(item.type, itemParams(item));
  const rot = (((Number(item.rot) || 0) % 360) + 360) % 360;
  return rot % 180 ? { fw: d, fd: w, w, d, h } : { fw: w, fd: d, w, d, h };
}

const boxHit = (A, B) => A.x0 < B.x1 - EPS && B.x0 < A.x1 - EPS && A.y0 < B.y1 - EPS && B.y0 < A.y1 - EPS;

/** Plain-language names for the toast. */
const itemName = (item) => (CATALOG[item.type]?.label || item.type).toLowerCase();
const openingName = (o) => `${o.wall} wall ${{ door: 'door', archdoor: 'arched door', arch: 'arched window', round: 'round window' }[o.kind] || 'window'}`;

/**
 * Move `kit`'s contents from room `from` into room `to` (both { width, depth,
 * height } in cm), in place. Returns { removed: [names], moved: count }.
 */
export function refitContents(kit, from, to) {
  const removed = [];
  let moved = 0;
  const same = ['width', 'depth', 'height'].every((k) => Math.abs((from[k] || 0) - (to[k] || 0)) < EPS);
  if (same) return { removed, moved };
  const touch = (o, k, v) => { const r = round(v); if (o[k] !== r) { o[k] = r; moved++; } };

  // ------------------------------------------------------------ furniture
  const items = kit.items || [];
  // a light on the floor or ceiling over a piece (a floor lamp's bulb) goes where the piece goes
  const riders = (kit.lighting?.leds || []).filter((l) => (l.mount === 'floor' || l.mount === 'ceiling') && Number.isFinite(l.x) && Number.isFinite(l.y)).map((led) => {
    let best = null;
    for (const it of items) {
      const f = footprint(it);
      if (!f || !(led.x >= f.x0 - EPS && led.x <= f.x1 + EPS && led.y >= f.y0 - EPS && led.y <= f.y1 + EPS)) continue;
      const area = (f.x1 - f.x0) * (f.y1 - f.y0);
      if (!best || area < best.area) best = { it, area, dx: led.x - f.x0, dy: led.y - f.y0 };
    }
    return best && { led, ...best };
  }).filter(Boolean);
  // curtains and other window dressing hang over their window on purpose: they go where it goes
  const dressing = new Map();
  for (const it of items) {
    if (!CATALOG[it.type]?.tags?.includes('window') || CATALOG[it.type].placement !== 'wall') continue;
    const w = sizeOf(it).w;
    const o = (kit.openings || []).find((q) => q.wall === it.wall && Math.abs((it.pos ?? 0) - q.pos) < (q.width + w) / 2 - EPS);
    if (o) dressing.set(it, { o, dp: (it.pos ?? 0) - o.pos, de: (it.elev ?? 0) - ((o.kind === 'door' || o.kind === 'archdoor') ? 0 : Number(o.sill) || 0) });
  }
  const solid = (it) => CATALOG[it.type] && sizeOf(it).h > 0 && CATALOG[it.type].placement === 'floor';
  const before = items.map((it) => footprint(it));
  const hung = new Map(items.map((it) => [it, wallSpan(it)])); // where wall pieces hung before
  const keep = [];
  const placed = []; // footprints of solid floor pieces already in the new room
  items.forEach((it, i) => {
    const def = CATALOG[it.type];
    if (!def) { keep.push(it); return; }
    const sz = sizeOf(it);
    if (def.placement === 'wall' && dressing.has(it)) { // placed with its window below
      if (sz.w > WALL_LEN(it.wall, to) + EPS || sz.h > to.height + EPS) { removed.push(itemName(it)); return; }
      keep.push(it);
      return;
    }
    if (def.placement === 'wall') {
      const L0 = WALL_LEN(it.wall, from), L1 = WALL_LEN(it.wall, to);
      if (sz.w > L1 + EPS || sz.h > to.height + EPS) { removed.push(itemName(it)); return; }
      touch(it, 'pos', share((it.pos ?? 0) - sz.w / 2, sz.w, L0, L1) + sz.w / 2);
      touch(it, 'elev', share((it.elev ?? 0) - sz.h / 2, sz.h, from.height, to.height) + sz.h / 2);
      keep.push(it);
      return;
    }
    if (sz.fw > to.width + EPS || sz.fd > to.depth + EPS || sz.h > to.height + EPS) { removed.push(itemName(it)); return; }
    touch(it, 'x', share(it.x ?? 0, sz.fw, from.width, to.width));
    touch(it, 'y', share(it.y ?? 0, sz.fd, from.depth, to.depth));
    if (solid(it)) {
      // pieces that overlapped before (a chair tucked under a table) may still
      const overlappedBefore = new Set(items.map((o, j) => (j !== i && before[j] && before[i] && boxHit(before[i], before[j]) ? o : null)).filter(Boolean));
      const others = placed.filter((p) => !overlappedBefore.has(p.item)).map((p) => p.box);
      const free = (x, y) => others.every((B) => !boxHit({ x0: x, y0: y, x1: x + sz.fw, y1: y + sz.fd }, B));
      if (!free(it.x, it.y)) {
        let best = null;
        for (let y = 0; y + sz.fd <= to.depth + EPS; y += 2.5) for (let x = 0; x + sz.fw <= to.width + EPS; x += 2.5) {
          if (!free(x, y)) continue;
          const d = Math.hypot(x - it.x, y - it.y);
          if (!best || d < best.d) best = { x, y, d };
        }
        if (!best) { removed.push(itemName(it)); return; }
        touch(it, 'x', best.x);
        touch(it, 'y', best.y);
      }
      placed.push({ item: it, box: footprint(it) });
    }
    keep.push(it);
  });
  if (kit.items) kit.items = keep;

  // ------------------------------------------------------ windows and doors
  const kept = [];
  for (const o of kit.openings || []) {
    const L0 = WALL_LEN(o.wall, from), L1 = WALL_LEN(o.wall, to);
    const door = o.kind === 'door' || o.kind === 'archdoor';
    const w = Number(o.width) || 0, h = Number(o.height) || 0;
    const sill = door ? 0 : Number(o.sill) || 0;
    if (w > L1 - 2 * OPENING_EDGE + EPS || (door ? h : h + OPENING_EDGE) > to.height - OPENING_EDGE + EPS) { removed.push(openingName(o)); continue; }
    touch(o, 'pos', OPENING_EDGE + share((o.pos ?? 0) - w / 2 - OPENING_EDGE, w, L0 - 2 * OPENING_EDGE, L1 - 2 * OPENING_EDGE) + w / 2);
    if (!door) touch(o, 'sill', OPENING_EDGE + share(sill - OPENING_EDGE, h, from.height - 2 * OPENING_EDGE, to.height - 2 * OPENING_EDGE));
    // two openings that now run into each other: the later one goes
    const span = (q) => [q.pos - q.width / 2, q.pos + q.width / 2];
    const [a0, a1] = span(o);
    if (kept.some((q) => q.wall === o.wall && span(q)[0] < a1 + 2 && a0 < span(q)[1] + 2)) { removed.push(openingName(o)); continue; }
    kept.push(o);
  }
  if (kit.openings) kit.openings = kept;

  for (const [it, { o, dp, de }] of dressing) {
    if (!kit.items?.includes(it)) continue;
    const sz = sizeOf(it), len = WALL_LEN(it.wall, to);
    if (!kept.includes(o)) { // its window went: it keeps its share of the wall, like any wall piece
      touch(it, 'pos', share((it.pos ?? 0) - sz.w / 2, sz.w, WALL_LEN(it.wall, from), len) + sz.w / 2);
      touch(it, 'elev', share((it.elev ?? 0) - sz.h / 2, sz.h, from.height, to.height) + sz.h / 2);
      continue;
    }
    const sill = (o.kind === 'door' || o.kind === 'archdoor') ? 0 : Number(o.sill) || 0;
    touch(it, 'pos', clamp(o.pos + dp, sz.w / 2, len - sz.w / 2));
    touch(it, 'elev', clamp(sill + de, sz.h / 2, to.height - sz.h / 2));
  }

  // a picture or shelf that now hangs over a window, a door or another wall piece
  // slides along its wall, or up or down it when the wall is full there, or comes down
  const covers = (it, pos, sz, elev = it.elev) => kept.some((o) => {
    if (o.wall !== it.wall) return false;
    const door = o.kind === 'door' || o.kind === 'archdoor';
    const z0 = door ? 0 : o.sill, z1 = z0 + o.height;
    return Math.abs(pos - o.pos) < (o.width + sz.w) / 2 - EPS && elev - sz.h / 2 < z1 - EPS && z0 < elev + sz.h / 2 - EPS;
  });
  const wallsMeet = (a, b) => a.wall === b.wall && a.u0 < b.u1 - EPS && b.u0 < a.u1 - EPS && a.v0 < b.v1 - EPS && b.v0 < a.v1 - EPS;
  if (kit.items) {
    const settled = kit.items.filter((it) => dressing.has(it)); // curtains stay with their window
    kit.items = kit.items.filter((it) => {
      if (CATALOG[it.type]?.placement !== 'wall' || dressing.has(it)) return true;
      const sz = sizeOf(it);
      // pieces that overlapped before (put there on purpose) may still
      const others = settled.filter((o) => !wallsMeet(hung.get(o), hung.get(it))).map(wallSpan);
      const free = (pos, elev) => !covers(it, pos, sz, elev) && !others.some((o) => wallsMeet(o, { wall: it.wall || 'back', u0: pos - sz.w / 2, u1: pos + sz.w / 2, v0: elev - sz.h / 2, v1: elev + sz.h / 2 }));
      if (!free(it.pos, it.elev)) {
        const spots = (from, half, max) => { const out = [from]; for (let v = half; v <= max - half + EPS; v += 2.5) out.push(v); return out; };
        let best = null;
        for (const elev of spots(it.elev, sz.h / 2, to.height)) for (const pos of spots(it.pos, sz.w / 2, WALL_LEN(it.wall, to))) {
          const d = Math.abs(pos - it.pos) + (elev === it.elev ? 0 : 1000 + Math.abs(elev - it.elev)); // along the wall first
          if ((!best || d < best.d) && free(pos, elev)) best = { pos, elev, d };
        }
        if (!best) { removed.push(itemName(it)); return false; }
        touch(it, 'pos', best.pos);
        touch(it, 'elev', best.elev);
      }
      settled.push(it);
      return true;
    });
  }

  // ------------------------------------------------------------------ lights
  const L = kit.lighting;
  const ridden = new Map(riders.filter((r) => keep.includes(r.it)).map((r) => [r.led, r]));
  const inOpening = (wall, pos, elev, pad) => kept.find((o) => o.wall === wall && Math.abs(pos - o.pos) < o.width / 2 + pad
    && elev > ((o.kind === 'door' || o.kind === 'archdoor') ? 0 : o.sill) - pad && elev < ((o.kind === 'door' || o.kind === 'archdoor') ? 0 : o.sill) + o.height + pad);
  for (const led of L?.leds || []) {
    const r = ridden.get(led);
    if (r) {
      const f = footprint(r.it);
      touch(led, 'x', clamp(f.x0 + r.dx, 0, to.width));
      touch(led, 'y', clamp(f.y0 + r.dy, 0, to.depth));
    } else if (led.mount === 'ceiling' || led.mount === 'floor') {
      if (Number.isFinite(led.x)) touch(led, 'x', point(led.x, from.width, to.width));
      if (Number.isFinite(led.y)) touch(led, 'y', point(led.y, from.depth, to.depth));
    } else {
      const wall = led.wall || 'back';
      if (Number.isFinite(led.pos)) touch(led, 'pos', point(led.pos, WALL_LEN(wall, from), WALL_LEN(wall, to)));
      if (Number.isFinite(led.elev)) touch(led, 'elev', point(led.elev, from.height, to.height));
      // a wall light that landed in a window or door moves beside it
      const o = Number.isFinite(led.pos) && Number.isFinite(led.elev) && inOpening(wall, led.pos, led.elev, 3);
      if (o) {
        const len = WALL_LEN(wall, to);
        const top = ((o.kind === 'door' || o.kind === 'archdoor') ? 0 : o.sill) + o.height;
        const spots = [[o.pos - o.width / 2 - 10, led.elev], [o.pos + o.width / 2 + 10, led.elev], [led.pos, top + 10]]
          .filter(([p, e]) => p >= 3 && p <= len - 3 && e <= to.height - 3 && !inOpening(wall, p, e, 3));
        const far = ([p, e]) => Math.hypot(p - led.pos, e - led.elev);
        spots.sort((a, b) => far(a) - far(b));
        if (spots.length) { touch(led, 'pos', spots[0][0]); touch(led, 'elev', spots[0][1]); }
      }
    }
  }
  const pw = L?.power;
  // (a box already off its wall is left for the Power fields' own warning)
  if (pw && pw.wall && pw.pos >= 0 && pw.pos <= WALL_LEN(pw.wall, from) && pw.elev >= 0 && pw.elev <= from.height) {
    touch(pw, 'pos', point(pw.pos, WALL_LEN(pw.wall, from), WALL_LEN(pw.wall, to)));
    touch(pw, 'elev', point(pw.elev, from.height, to.height));
  }
  return { removed, moved };
}

/** "the sofa, the rug and the left wall door" */
export function listNames(names) {
  const counts = new Map();
  for (const n of names) counts.set(n, (counts.get(n) || 0) + 1);
  const parts = [...counts].map(([n, c]) => (c > 1 ? `${c} × ${n}` : `the ${n}`));
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] || '';
}
