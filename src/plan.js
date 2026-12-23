// Floor-plan geometry in real-world centimetres. Interior origin is the
// back-left corner; x runs right, y runs toward the open front.

import { CATALOG, itemSize } from './catalog.js';

const EPS = 1e-6;

/** The item's parameters in real cm, with defaults filled in. */
export function itemParams(item) {
  const def = CATALOG[item.type];
  const p = {};
  for (const prm of def.params) p[prm.key] = item.params?.[prm.key] ?? def.defaults[prm.key];
  return p;
}

function size(item) {
  const [w, d, h] = itemSize(item.type, itemParams(item));
  const rot = (((Number(item.rot) || 0) % 360) + 360) % 360;
  return rot % 180 ? { fw: d, fd: w, h } : { fw: w, fd: d, h };
}

/** Floor footprint {x0, y0, x1, y1}, or null for wall-mounted items. */
export function footprint(item) {
  const def = CATALOG[item.type];
  if (!def || def.placement !== 'floor') return null;
  const { fw, fd } = size(item);
  const x = item.x ?? 0, y = item.y ?? 0;
  return { x0: x, y0: y, x1: x + fw, y1: y + fd };
}

/** A wall piece's face on its wall: {wall, u0, u1, v0, v1} in cm along the wall and up from the floor, or null for floor pieces. */
export function wallSpan(item) {
  const def = CATALOG[item.type];
  if (!def || def.placement !== 'wall') return null;
  const [w, , h] = itemSize(item.type, itemParams(item));
  const pos = item.pos ?? 0, elev = item.elev ?? 0;
  return { wall: item.wall || 'back', u0: pos - w / 2, u1: pos + w / 2, v0: elev - h / 2, v1: elev + h / 2 };
}
const openingSpan = (o) => ({ wall: o.wall, u0: o.pos - o.width / 2, u1: o.pos + o.width / 2, v0: o.sill ?? 0, v1: (o.sill ?? 0) + o.height });
// a wall light's fitting: about this far (cm) round its centre
const LIGHT_HALF = 6;
const lightSpan = (l) => ({ wall: l.wall, u0: l.pos - LIGHT_HALF, u1: l.pos + LIGHT_HALF, v0: l.elev - LIGHT_HALF, v1: l.elev + LIGHT_HALF });
const spansMeet = (A, B) => A.wall === B.wall && A.u0 < B.u1 - EPS && B.u0 < A.u1 - EPS && A.v0 < B.v1 - EPS && B.v0 < A.v1 - EPS;
const boxesMeet = (A, B) => A.x0 < B.x1 - EPS && B.x0 < A.x1 - EPS && A.y0 < B.y1 - EPS && B.y0 < A.y1 - EPS;
/** Curtains hang over a window on purpose. */
const coversOnPurpose = (item) => CATALOG[item.type]?.tags?.includes('window');

/** Index pairs of pieces that overlap: floor pieces on the plan (flat ones like rugs are ignored) and wall pieces on their wall. */
export function collisions(kit) {
  const boxes = kit.items.map((it, i) => ({ i, f: footprint(it), solid: CATALOG[it.type] && size(it).h > 0 }))
    .filter((b) => b.f && b.solid);
  const out = [];
  for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
    if (boxesMeet(boxes[a].f, boxes[b].f)) out.push([boxes[a].i, boxes[b].i]);
  }
  const spans = kit.items.map((it, i) => ({ i, s: wallSpan(it) })).filter((x) => x.s);
  for (let a = 0; a < spans.length; a++) for (let b = a + 1; b < spans.length; b++) {
    if (spansMeet(spans[a].s, spans[b].s)) out.push([spans[a].i, spans[b].i]);
  }
  return out;
}

/** [item index, opening index] for each wall piece that hangs over a window or door (curtains don't count). */
export function coveredOpenings(kit) {
  const out = [];
  kit.items.forEach((it, i) => {
    const s = wallSpan(it);
    if (!s || coversOnPurpose(it)) return;
    (kit.openings || []).forEach((o, j) => { if (spansMeet(s, openingSpan(o))) out.push([i, j]); });
  });
  return out;
}

/** collisions() and coveredOpenings() as warnings for the Checks pill: [{ level, msg }]. */
export function placementWarnings(kit) {
  const name = (i) => kit.items[i].name || CATALOG[kit.items[i].type].label;
  const out = collisions(kit).map(([a, b]) => ({ level: 'warn', msg: `${name(a)} and ${name(b)[0].toLowerCase()}${name(b).slice(1)} overlap — move one of them.` }));
  for (const [i, j] of coveredOpenings(kit)) {
    const door = ['door', 'archdoor'].includes(kit.openings[j].kind);
    out.push({ level: 'warn', msg: `${name(i)} hangs over a ${door ? 'door' : 'window'} — move it along the wall or onto another wall.` });
  }
  return out;
}

/**
 * A clear spot for a wall piece: off windows, doors, wall lights and other
 * wall pieces, as near eye level (`elev` cm) and the middle of a wall as it
 * can be, the back wall first. {wall, pos, elev}, or null when no wall has room.
 */
export function findWallSpot(kit, item, { step = 5, elev = 150 } = {}) {
  const [w, , h] = itemSize(item.type, itemParams(item));
  const busy = [
    ...kit.items.filter((it) => it !== item).map(wallSpan).filter(Boolean),
    ...(coversOnPurpose(item) ? [] : (kit.openings || []).map(openingSpan)),
    ...(kit.lighting?.leds || []).filter((l) => l.mount === 'wall' && l.wall).map(lightSpan),
  ];
  return clearWallSpot(kit, w, h, busy, { step, elev });
}

/** The clear spot nearest eye level and a wall's middle for a w × h cm thing, off every `busy` span. */
function clearWallSpot(kit, w, h, busy, { step = 5, elev: want = 150, walls = ['back', 'left', 'right'] } = {}) {
  const H = kit.room.height;
  if (h > H + EPS) return null;
  const pref = Math.min(Math.max(want, h / 2), H - h / 2);
  let best = null;
  for (const wall of walls) {
    const penalty = wall === walls[0] ? 0 : 20;
    const len = wallLength(wall, kit.room);
    if (w > len + EPS) continue;
    const mine = busy.filter((b) => b.wall === wall);
    for (let v = h / 2; v <= H - h / 2 + EPS; v += step) {
      for (let u = w / 2; u <= len - w / 2 + EPS; u += step) {
        const cost = Math.abs(v - pref) + 0.25 * Math.abs(u - len / 2) + penalty;
        if (best && cost >= best.cost) continue;
        const s = { wall, u0: u - w / 2, u1: u + w / 2, v0: v - h / 2, v1: v + h / 2 };
        if (mine.some((b) => spansMeet(s, b))) continue;
        best = { cost, wall, pos: Math.round(u * 10) / 10, elev: Math.round(v * 10) / 10 };
      }
    }
  }
  return best && { wall: best.wall, pos: best.pos, elev: best.elev };
}

/**
 * Add window `o` (a new one) to the kit. Windows on its wall share the wall
 * evenly, as long as none of them then hangs over a wall piece or a wall
 * light; otherwise the new one goes on the clearest bit of wall (its own
 * wall first) and the others stay put. Returns { spread } (true when spaced evenly).
 */
export function addWindow(kit, o) {
  kit.openings.push(o);
  const wins = kit.openings.filter((x) => x.wall === o.wall && x.kind !== 'door' && x.kind !== 'archdoor');
  const before = wins.map((x) => x.pos);
  const covered = () => {
    const things = [
      ...kit.items.filter((it) => !coversOnPurpose(it)).map(wallSpan).filter(Boolean),
      ...(kit.lighting?.leds || []).filter((l) => l.mount === 'wall' && l.wall).map(lightSpan),
    ];
    const others = kit.openings.filter((x) => !wins.includes(x)).map(openingSpan);
    return wins.some((x) => [...things, ...others].some((t) => spansMeet(openingSpan(x), t)));
  };
  if (wins.length > 1) {
    spaceWindows(kit, o.wall);
    if (!covered()) return { spread: true };
    wins.forEach((x, i) => { x.pos = before[i]; });
  } else if (!covered()) return { spread: false };
  const busy = [
    ...kit.items.filter((it) => !coversOnPurpose(it)).map(wallSpan).filter(Boolean),
    ...kit.openings.filter((x) => x !== o).map(openingSpan),
    ...(kit.lighting?.leds || []).filter((l) => l.mount === 'wall' && l.wall).map(lightSpan),
  ];
  const walls = [o.wall, ...['back', 'left', 'right'].filter((w) => w !== o.wall)];
  const spot = clearWallSpot(kit, o.width, o.height, busy, { elev: (o.sill ?? 0) + o.height / 2, walls });
  if (spot) Object.assign(o, { wall: spot.wall, pos: spot.pos, sill: Math.round((spot.elev - o.height / 2) * 10) / 10 });
  else if (wins.length > 1) { spaceWindows(kit, o.wall); return { spread: true }; } // nowhere clear: share the wall as before
  return { spread: false };
}

/** `item` (a new piece, not yet in the kit) placed on a clear spot: on the floor or on a wall. Returns it. */
export function placeNewItem(kit, item) {
  if (CATALOG[item.type]?.placement === 'wall') {
    Object.assign(item, findWallSpot(kit, item) || { wall: 'back', pos: Math.round(kit.room.width / 2), elev: 150 });
  } else {
    Object.assign(item, { rot: item.rot ?? 0 }, findFreeSpot(kit, { ...item, x: 0, y: 0 }) || { x: 10, y: 10 });
  }
  return item;
}

/**
 * Copy kit.items[index] in after it, beside the original where there is room
 * (to its right, then in front, then the first clear spot), else 10 cm along.
 * Returns the copy's index.
 */
export function duplicateItem(kit, index) {
  const orig = kit.items[index];
  const copy = structuredClone(orig);
  kit.items.splice(index + 1, 0, copy);
  const j = index + 1;
  if (CATALOG[orig.type]?.placement === 'wall') {
    const s = wallSpan(orig), gap = 5;
    const clear = (pos) => {
      copy.pos = pos;
      const c = wallSpan(copy);
      return c.u0 >= -EPS && c.u1 <= wallLength(c.wall, kit.room) + EPS
        && !collisions(kit).some((p) => p.includes(j)) && !coveredOpenings(kit).some(([i]) => i === j);
    };
    const w = s.u1 - s.u0;
    if (!clear(orig.pos + w + gap) && !clear(orig.pos - w - gap)) {
      Object.assign(copy, findWallSpot(kit, copy) || { pos: (orig.pos ?? 0) + 10 });
    }
    return j;
  }
  const { fw, fd } = size(orig);
  const x = orig.x ?? 0, y = orig.y ?? 0, gap = 5;
  const tries = [[x + fw + gap, y], [x, y + fd + gap], [x - fw - gap, y], [x, y - fd - gap]];
  const inside = ([px, py]) => px >= -EPS && py >= -EPS && px + fw <= kit.room.width + EPS && py + fd <= kit.room.depth + EPS;
  const free = ([px, py]) => { copy.x = px; copy.y = py; return !collisions(kit).some((p) => p.includes(j)); };
  const spot = tries.find((p) => inside(p) && free(p)) || (() => { const f = findFreeSpot(kit, copy); return f && [f.x, f.y]; })();
  if (spot) [copy.x, copy.y] = spot;
  else moveItem(kit, j, x + 10, y + 10);
  return j;
}

export const snap = (v, step) => (step > 0 ? Math.round(v / step) * step : v);
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** Move a floor item, snapping to `step` cm and keeping it inside the room. */
export function moveItem(kit, index, x, y, { step = 0 } = {}) {
  const item = kit.items[index];
  const { fw, fd } = size(item);
  item.x = clamp(snap(x, step), 0, kit.room.width - fw);
  item.y = clamp(snap(y, step), 0, kit.room.depth - fd);
  return item;
}

/** Turn a floor item 90° about its centre, then keep it inside the room. */
export function rotateItem(kit, index, turns = 1) {
  const item = kit.items[index];
  const f = footprint(item);
  const cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2;
  item.rot = ((((Number(item.rot) || 0) + 90 * turns) % 360) + 360) % 360;
  const { fw, fd } = size(item);
  item.x = clamp(cx - fw / 2, 0, kit.room.width - fw);
  item.y = clamp(cy - fd / 2, 0, kit.room.depth - fd);
  return item;
}

/**
 * A free place for a new floor item: the first spot, scanning from the back
 * left on a `step` cm grid, where it sits inside the room and overlaps no
 * other solid piece. Returns {x, y}, or null when nothing fits.
 */
export function findFreeSpot(kit, item, { step = 5 } = {}) {
  const { fw, fd } = size(item);
  const others = kit.items.filter((it) => it !== item).map((it) => ({ f: footprint(it), h: CATALOG[it.type] ? size(it).h : 0 }))
    .filter((o) => o.f && o.h > 0).map((o) => o.f);
  const free = (x, y) => others.every((B) => !(x < B.x1 - EPS && B.x0 < x + fw - EPS && y < B.y1 - EPS && B.y0 < y + fd - EPS));
  for (let y = 0; y + fd <= kit.room.depth + EPS; y += step) {
    for (let x = 0; x + fw <= kit.room.width + EPS; x += step) if (free(x, y)) return { x, y };
  }
  return null;
}

export const wallLength = (wall, room) => (wall === 'back' ? room.width : room.depth);

/**
 * Space the windows on `wall` evenly along it (n windows at 1/(n+1), 2/(n+1)…
 * of its length, kept in their left-to-right order). Doors stay put. The app
 * does this when a window is added, so a new one never lands on another.
 */
export function spaceWindows(kit, wall) {
  const len = wallLength(wall, kit.room);
  const wins = kit.openings.filter((o) => o.wall === wall && o.kind !== 'door' && o.kind !== 'archdoor');
  [...wins].sort((a, b) => a.pos - b.pos).forEach((o, i) => { o.pos = Math.round((len * (i + 1)) / (wins.length + 1)); });
  return kit;
}

/** Slide something mounted on a wall (item, opening, light) to `pos`. */
export function slideOnWall(entity, pos, room, { width = 0, step = 0 } = {}) {
  const len = wallLength(entity.wall, room);
  entity.pos = clamp(snap(pos, step), width / 2, len - width / 2);
  return entity;
}

// ------------------------------------------------------------------ snapping
// Shared by the floor plan and the 3D move handles. Each axis snaps on its
// own: the piece's low edge, centre and high edge are tried against walls and
// other pieces' edges and centres; the nearest within `reach` cm wins, and
// otherwise the low edge (the centre, for things on a wall) goes to the
// `grid`. `free` (Alt, or snapping set to Off) skips all of it.
// Guides say what lined up, for drawing: {axis, at, from, to, kind}.

/** The best snap of a span [lo, lo + len] to targets on one axis, or null. */
function snapSpan(lo, len, targets, reach) {
  let best = null;
  for (const [k, off] of [[0, 0], [1, len / 2], [2, len]]) {
    for (const t of targets) {
      if (t.edges && !t.edges.includes(k)) continue;
      const d = t.at - (lo + off);
      if (Math.abs(d) <= reach + EPS && (!best || Math.abs(d) < Math.abs(best.d) - EPS)) best = { d, t };
    }
  }
  return best;
}

function snapAxis(lo, len, min, max, targets, { grid, reach, free, centred = false }) {
  if (free) return { v: clamp(lo, min, max - len), hit: null };
  const hit = reach > 0 ? snapSpan(lo, len, targets, reach) : null;
  const mid = centred ? len / 2 : 0;
  const v = hit ? lo + hit.d : snap(lo + mid - min, grid) + min - mid;
  const c = clamp(v, min, max - len);
  // the room's edge can push it off the line it snapped to: then nothing lined up
  return { v: c, hit: hit && Math.abs(c - v) < EPS ? hit : null };
}

/**
 * Snap a floor piece being moved to (x, y) cm (its back-left corner).
 * @returns {{x: number, y: number, guides: object[]}}
 */
export function snapFloorMove(kit, index, x, y, { grid = 5, reach = 3, free = false } = {}) {
  const item = kit.items[index];
  const { fw, fd } = size(item);
  const others = kit.items.map((it, i) => (i === index || !CATALOG[it.type] || size(it).h <= 0 ? null : footprint(it))).filter(Boolean);
  const tx = [{ at: 0, edges: [0], kind: 'wall' }, { at: kit.room.width, edges: [2], kind: 'wall' }];
  const ty = [{ at: 0, edges: [0], kind: 'wall' }, { at: kit.room.depth, edges: [2], kind: 'wall' }];
  for (const f of others) {
    for (const at of [f.x0, (f.x0 + f.x1) / 2, f.x1]) tx.push({ at, kind: 'piece', f });
    for (const at of [f.y0, (f.y0 + f.y1) / 2, f.y1]) ty.push({ at, kind: 'piece', f });
  }
  const opts = { grid, reach, free };
  const sx = snapAxis(x, fw, 0, kit.room.width, tx, opts);
  const sy = snapAxis(y, fd, 0, kit.room.depth, ty, opts);
  const guides = [];
  if (sx.hit) {
    const f = sx.hit.t.f;
    guides.push({ axis: 'x', at: sx.hit.t.at, kind: sx.hit.t.kind, from: Math.min(sy.v, f ? f.y0 : 0), to: Math.max(sy.v + fd, f ? f.y1 : kit.room.depth) });
  }
  if (sy.hit) {
    const f = sy.hit.t.f;
    guides.push({ axis: 'y', at: sy.hit.t.at, kind: sy.hit.t.kind, from: Math.min(sx.v, f ? f.x0 : 0), to: Math.max(sx.v + fw, f ? f.x1 : kit.room.width) });
  }
  return { x: sx.v, y: sy.v, guides };
}

/**
 * Snap something on a wall (a wall piece, an opening or a wall light) being
 * moved to centre `pos` along the wall and centre height `elev`, both cm.
 * `who` is {kind: 'item'|'opening'|'led', index}; w and h are its size on the
 * wall. Targets: the wall's ends, floor and top, and the edges and centres
 * of other pieces and openings on the same wall.
 * @returns {{pos: number, elev: number, guides: object[]}}
 */
export function snapWallMove(kit, who, pos, elev, { w = 0, h = 0, grid = 5, reach = 3, free = false } = {}) {
  const list = who.kind === 'opening' ? kit.openings : who.kind === 'led' ? kit.lighting?.leds || [] : kit.items;
  const me = list[who.index];
  const wall = me?.wall || 'back';
  const len = wallLength(wall, kit.room), top = kit.room.height;
  const spans = []; // [pos0, pos1, elev0, elev1] of the others on this wall
  kit.items.forEach((it, i) => {
    if ((who.kind === 'item' && i === who.index) || it.wall !== wall || CATALOG[it.type]?.placement !== 'wall') return;
    const [iw, , ih] = itemSize(it.type, itemParams(it));
    const p = it.pos ?? 0, e = it.elev ?? 0;
    spans.push([p - iw / 2, p + iw / 2, e - ih / 2, e + ih / 2]);
  });
  (kit.openings || []).forEach((o, i) => {
    if ((who.kind === 'opening' && i === who.index) || o.wall !== wall) return;
    const sill = o.sill ?? 0;
    spans.push([o.pos - o.width / 2, o.pos + o.width / 2, sill, sill + o.height]);
  });
  const tp = [{ at: 0, edges: [0], kind: 'wall' }, { at: len, edges: [2], kind: 'wall' }];
  const te = [{ at: 0, edges: [0], kind: 'wall' }, { at: top, edges: [2], kind: 'wall' }];
  for (const [p0, p1, e0, e1] of spans) {
    for (const at of [p0, (p0 + p1) / 2, p1]) tp.push({ at, kind: 'piece', span: [e0, e1] });
    for (const at of [e0, (e0 + e1) / 2, e1]) te.push({ at, kind: 'piece', span: [p0, p1] });
  }
  const opts = { grid, reach, free, centred: true };
  const sp = snapAxis(pos - w / 2, w, 0, len, tp, opts);
  const se = snapAxis(elev - h / 2, h, 0, top, te, opts);
  const guides = [];
  if (sp.hit) { const s0 = sp.hit.t.span || [0, top]; guides.push({ axis: 'pos', at: sp.hit.t.at, kind: sp.hit.t.kind, wall, from: Math.min(se.v, s0[0]), to: Math.max(se.v + h, s0[1]) }); }
  if (se.hit) { const s0 = se.hit.t.span || [0, len]; guides.push({ axis: 'elev', at: se.hit.t.at, kind: se.hit.t.kind, wall, from: Math.min(sp.v, s0[0]), to: Math.max(sp.v + w, s0[1]) }); }
  return { pos: sp.v + w / 2, elev: se.v + h / 2, guides };
}

/** A floor piece's turn after dragging a rotate handle by `delta` degrees: whole quarter turns only. */
export function snapRotation(rot, delta) {
  const turns = Math.round(delta / 90);
  return ((((Number(rot) || 0) + turns * 90) % 360) + 360) % 360;
}
