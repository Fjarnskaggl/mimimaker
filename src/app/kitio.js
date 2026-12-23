// Loading, saving and cleaning a kit. A kit can come from this browser's
// storage, a share link, an opened file or the gallery, so everything that
// opens one goes through normalizeKit.

import { sanitizeKit, shellPlaces, kitFull as kitFullOf } from '../kit.js';
import { defaultKit, syncCustomPieces } from '../catalog.js';
import { DEFAULT_MATERIALS, withMaterialDefaults } from '../materials.js';
import { withoutImages } from '../pieces/custom.js';
import { normalizeLighting } from '../lighting.js';

/** Why `kit` can't take another piece or light, or null (see kitFull in kit.js); here for the views. */
export const kitFull = (kit, what) => kitFullOf(kit, what);

export const STORE_KEY = 'mimimaker.kit.v1';

/** What opening something that isn't a kit says (a file whose JSON is null, a list, a number…). */
export const NOT_A_KIT = "That file isn't a mimimaker kit.";
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** A random id for a new room (its build progress is saved under it). */
export function newKitId() {
  try { return [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join(''); } catch { return Math.random().toString(36).slice(2) + Date.now().toString(36); }
}

/** Make `target` hold exactly `source`'s own fields, keeping the same object. */
export function replaceInPlace(target, source) {
  for (const k of Object.keys(target)) if (!Object.hasOwn(source, k)) delete target[k];
  Object.assign(target, source);
}

/** A complete, safe copy of `k`: defaults filled in, unsafe values dropped, materials and lighting cleaned. */
export function normalizeKit(k) {
  if (!isObj(k)) throw new Error(NOT_A_KIT);
  const base = defaultKit();
  // a kit can come from a link, a file or the gallery: fix or drop values that aren't safe to use
  const out = sanitizeKit({ ...base, ...k, room: { ...base.room, ...(isObj(k.room) ? k.room : {}) } });
  // a stable id for this room, kept across renames: build progress is saved under it.
  // A room from before ids remembers its name so its old build progress can move over.
  if (typeof out.id !== 'string' || !out.id) { out.id = newKitId(); if (out.name) out.progressName = out.name; }
  if (!Array.isArray(out.materials) || !out.materials.length) out.materials = structuredClone(DEFAULT_MATERIALS);
  out.materials = out.materials.map(withMaterialDefaults);
  if (!Array.isArray(out.openings)) out.openings = [];
  if (!Array.isArray(out.items)) out.items = [];
  syncCustomPieces(out.customPieces || []); // this kit's own pieces, and no other kit's, in the catalogue
  out.lighting = normalizeLighting(k.lighting || {}, shellPlaces(out)); // keeps the cable cover across undo, reload and files; a shell's room bounds its lights
  return out;
}

/** The kit saved in this browser, or null (none, junk, or storage unavailable). */
export function loadKit() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    return normalizeKit(JSON.parse(raw));
  } catch { return null; }
}

/** Keep the kit in this browser; false when it couldn't (no storage, or full: pictures are big). */
export function saveKit(kit) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(kit)); return true; } catch { return false; }
}

/**
 * keep(kit): save the kit in this browser after an edit. Pictures are big, so
 * when it won't fit it is kept without them; `say` is told once when that
 * starts, and once if the design itself can't be kept.
 */
export function createKeeper(say) {
  let saidPictures = false, saidAll = false;
  return (kit) => {
    if (saveKit(kit)) return;
    if (Object.keys(kit.images || {}).length && saveKit(withoutImages(kit))) {
      if (!saidPictures) say('This browser has no room for your pictures: it keeps the kit without them. Use File → Export project to keep them.');
      saidPictures = true;
      return;
    }
    if (!saidAll) say("This browser isn't saving your design, so closing the tab would lose it. Use File → Export project to keep it.");
    saidAll = true;
  };
}
