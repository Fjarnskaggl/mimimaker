// The piece builder's part of the app: opening it in the drawer, checking
// and previewing a draft, and saving or deleting a piece of the person's own.
// The builder (src/ui/builder.js) edits a draft; checking and previewing it
// compiles a one-piece kit with the draft under a stand-in id, so the saved
// piece in the catalogue is left alone until Save.

import { CATALOG, defaultMaterialFor, syncCustomPieces } from '../catalog.js';
import { compileKit } from '../kit.js';
import { placeNewItem } from '../plan.js';
import { renderScene } from '../preview3d.js';
import { CUSTOM_THEME, MAX_CUSTOM_PIECES, MAX_IMAGES, customSizeKeys, usedImages } from '../pieces/custom.js';
import { pieceBuilder } from '../ui/builder.js';

export function createBuilderWiring({ getKit, view, drawerWith, openDrawer, closeDrawer, addPiece, restructured, toast, undoToast, forgetThumbs }) {
  const DRAFT_ID = 'custom-zzbuilderdraft';
  function withDraft(draft, images, fn) {
    const stand = { ...structuredClone(draft), id: DRAFT_ID };
    syncCustomPieces([...(getKit().customPieces || []), stand]);
    try {
      const def = CATALOG[DRAFT_ID];
      const material = defaultMaterialFor(def, getKit().materials);
      const big = { ...getKit().room, width: 1500, depth: 1500, height: 1500, ceiling: false, wallpaper: { enabled: false, material: 'paper' }, floor: { enabled: false, material: 'card65' } };
      const c = compileKit({ ...getKit(), shell: null, room: big, openings: [], lighting: { enabled: false }, images, customPieces: [stand], items: [{ type: DRAFT_ID, params: { ...def.defaults }, material, x: 0, y: 0, rot: 0, wall: 'back', pos: 750, elev: 400 }] });
      return fn(c, def);
    } finally { syncCustomPieces(getKit().customPieces || []); }
  }
  function draftCheck(draft, images) {
    return withDraft(draft, images, (c, def) => {
      const g = c.groups.find((x) => x.title === def.label);
      return { parts: g?.parts.length || 0, warnings: def.label ? c.warnings.filter((w) => w.level !== 'info' && w.msg.includes(def.label)) : [].map((w) => w.msg) };
    });
  }
  const draftPreview = (draft, images) => withDraft(draft, images, (c) => renderScene(c.faces3d.filter((f) => f.item === 0), { yaw: -28, pitch: 22, stickers: c.stickers, images }));

  /** Open the builder: a new piece, or `piece` (sized as the item at `itemIndex`, when edited from one). */
  function openBuilder({ piece = null, itemIndex = null } = {}) {
    const item = itemIndex != null ? getKit().items[itemIndex] : null;
    drawerWith(piece ? 'Edit your piece' : 'Piece builder', pieceBuilder({
      kit: getKit(), piece, size: item?.params || null, check: draftCheck, preview: draftPreview,
      onSave: (draft, images, { add }) => saveCustomPiece(draft, images, { add, item }),
      onDelete: deleteCustomPiece,
      onBack: () => { view.theme = CUSTOM_THEME; openDrawer(); },
    }));
    document.querySelector('#builder [role=tab][aria-selected=true]')?.focus();
  }
  function saveCustomPiece(draft, images, { add, item }) {
    const k = getKit();
    k.customPieces ||= [];
    const i = k.customPieces.findIndex((c) => c.id === draft.id);
    if (i < 0 && k.customPieces.length >= MAX_CUSTOM_PIECES) { toast(`A kit can keep ${MAX_CUSTOM_PIECES} pieces of your own. Delete one to make room.`); return; }
    const pool = { ...(k.images || {}), ...images };
    const old = i >= 0 ? k.customPieces[i] : null;
    const pieces = i >= 0 ? k.customPieces.map((c, j) => (j === i ? draft : c)) : [...k.customPieces, draft];
    const keep = usedImages(pieces, pool, k.items);
    if (Object.keys(keep).length > MAX_IMAGES) { toast(`A kit can keep ${MAX_IMAGES} pictures. Take a sticker off another piece first.`); return; }
    k.customPieces = pieces;
    k.images = keep;
    syncCustomPieces(k.customPieces);
    forgetThumbs(draft.id);
    if (old) {
      // copies in the room follow the new size: the one edited from, any still at the old size, and all when the sizes changed kind
      const keys = customSizeKeys(draft), sameKeys = customSizeKeys(old).join() === keys.join();
      const moved = old.placement !== draft.placement;
      for (const [n, it] of k.items.entries()) {
        if (it.type !== draft.id) continue;
        it.params ||= {};
        for (const key of keys) if (!sameKeys || it === item || it.params[key] == null || it.params[key] === old[key]) it.params[key] = draft[key];
        if (!sameKeys) for (const key of Object.keys(it.params)) if (!keys.includes(key)) delete it.params[key];
        // moved between wall and floor: placed again, where a new one would go
        if (moved) k.items[n] = placeNewItem({ ...k, items: k.items.filter((x) => x !== it) }, { type: it.type, params: it.params, material: it.material, ...(it.name ? { name: it.name } : {}) });
      }
    }
    if (add) { closeDrawer(); addPiece(draft.id); return; }
    if (old) { closeDrawer(); restructured(); toast(`Saved your changes to ${draft.label}.`); return; }
    view.theme = CUSTOM_THEME;
    restructured();
    openDrawer();
    toast(`Saved ${draft.label} to My pieces.`);
  }
  function deleteCustomPiece(id) {
    const k = getKit();
    const cp = k.customPieces?.find((c) => c.id === id);
    if (!cp) return;
    const n = k.items.filter((it) => it.type === id).length;
    k.items = k.items.filter((it) => it.type !== id);
    k.customPieces = k.customPieces.filter((c) => c.id !== id);
    k.images = usedImages(k.customPieces, k.images || {}, k.items);
    view.sel = null;
    closeDrawer();
    restructured();
    undoToast(`Deleted ${cp.label}${n ? ` and ${n === 1 ? 'its copy' : `its ${n} copies`} in the room` : ''}.`);
  }
  return { openBuilder, saveCustomPiece, deleteCustomPiece };
}
