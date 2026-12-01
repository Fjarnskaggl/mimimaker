// WebGL viewer (three.js r128): real depth buffer, soft sun shadows, and a
// night mode lit by point lights at the LEDs. Rendering is on demand (no
// animation loop), so an idle preview costs nothing.

import { cameraDirection, cameraPose, sceneBounds, ledLights, layerOffset, faceThickness, extrudeFace, windowLights } from './scene.js';
import { textureSVG } from '../textures/index.js';
import { textureFrame } from '../textures/look.js';
import { stickerSurfaces } from '../preview3d.js';
import { stickerImageRects } from '../export/stickers.js';

const FOV = 35;
const SUN_DIR = [-0.15, -1, 1.4]; // key light from the open front, like a display lamp
const DAY = { hemi: 0.7, sun: 0.65, sky: 0xfff6ea, ground: 0x9a8878, sunColor: 0xfff1dc };
const NIGHT = { hemi: 0.1, sun: 0.06, sky: 0x8090c0, ground: 0x202028, sunColor: 0x9fb0e0 };
const MOON = { light: 0xa9c4ff, glow: 0x7f97c8 }; // window light at night
export const SELECT_TINT = 0x08143e; // emissive tint on the selected piece: a breath of blue ballpoint
export const HOVER_TINT = 0x040a22; // fainter tint on the piece under the pointer
export const SELECT_NIGHT = 0xa9baff; // the light ballpoint, for the dark night stage in either theme
const SELECT_DAY = 0x2340a8; // the ballpoint (--select, light theme), when no stylesheet says otherwise

/**
 * The selection ink for outlines and light rings: the stage's --select (blue
 * ballpoint by day, the light ballpoint on the dark theme's stage), and the
 * light ballpoint at night, when the stage is dark in both themes.
 */
export function selectInk(el, night) {
  if (night) return SELECT_NIGHT;
  const v = el && typeof globalThis.getComputedStyle === 'function' ? globalThis.getComputedStyle(el).getPropertyValue('--select').trim() : '';
  const m = /^#([0-9a-f]{6})$/i.exec(v);
  return m ? parseInt(m[1], 16) : SELECT_DAY;
}

/** How brightly a lit lampshade (face.lit, its light's colour) glows at night: the colour, dimmed. */
export function litGlow(hex, k = 0.6) {
  const n = parseInt(String(hex).slice(1), 16);
  return [16, 8, 0].reduce((sum, sh) => sum + (Math.round(((n >> sh) & 255) * k) << sh), 0);
}

/**
 * The material for a light's glow (bulb or halo): unlit, and drawn from both
 * sides. A ceiling light's disc faces down while the camera looks from
 * above, so a one-sided glow would never show (nor be clickable).
 */
export function glowMaterialParams(face, THREE) {
  return { color: face.color, transparent: face.opacity < 1, opacity: face.opacity, depthWrite: face.opacity >= 1, side: THREE.DoubleSide };
}

/**
 * BufferGeometry for one compiler face: board panels become solids with real
 * thickness (outline and holes extruded behind the face); overlays stay flat,
 * lifted a hair off their wall.
 */
function faceGeometry(THREE, face, texSize = 0) {
  const triangulate = (contour, holes) => THREE.ShapeUtils.triangulateShape(
    contour.map(([u, v]) => new THREE.Vector2(u, v)),
    holes.map((h) => h.map(([u, v]) => new THREE.Vector2(u, v))),
  );
  const { positions, normals } = extrudeFace(face, faceThickness(face), triangulate, { lift: layerOffset(face.layer) });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (texSize > 0) {
    // sheet mm along the face's texture axes; canvas y runs down, texture v up
    const { uv } = textureFrame(face);
    const uvs = [];
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y] = uv([positions[i], positions[i + 1], positions[i + 2]]);
      uvs.push(x / texSize, 1 - y / texSize);
    }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  }
  return g;
}

const SCORE_INK = 0x34261a; // score lines: thin and dark, like a pencilled gap
const SCORE_OPACITY = 0.75;
const SCORE_LIFT = 0.12; // mm off the board, so the depth test doesn't flicker between them

/**
 * Score lines (drawer and door gaps, keys, cushion splits) as LineSegments,
 * one per piece, a hair off the surface they are on: board fronts carry
 * `scores`, the far side of a board `backScores`. A wall decoration's lines
 * (layer < 2) get a group of their own per facing, to hide with its wall.
 */
export function scoreLines(THREE, faces) {
  const groups = new Map();
  for (const face of faces) {
    if (face.glow || (!face.scores?.length && !face.backScores?.length)) continue;
    const n = face.n, lift = layerOffset(face.layer);
    const key = face.layer < 2 ? `${face.item}|${n.join(',')}` : `${face.item}`;
    if (!groups.has(key)) groups.set(key, { item: face.item, normal: face.layer < 2 ? n : null, pos: [] });
    const pos = groups.get(key).pos;
    for (const [lines, side] of [[face.scores, 1], [face.backScores, -1]]) {
      const d = (k) => n[k] * (lift + side * SCORE_LIFT);
      for (const line of lines || []) {
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1], b = line[i];
          pos.push(a[0] + d(0), a[1] + d(1), a[2] + d(2), b[0] + d(0), b[1] + d(1), b[2] + d(2));
        }
      }
    }
  }
  return [...groups.values()].filter((g) => g.pos.length).map((g) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
    const mesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: SCORE_INK, transparent: true, opacity: SCORE_OPACITY }));
    return { face: { item: g.item }, mesh, normal: g.normal };
  });
}

/**
 * What a face's mesh is made from: its outline, facing, thickness, layer and
 * look (not which piece it belongs to, so a piece further down the list keeps
 * its meshes when one before it goes). Equal keys make identical meshes.
 */
export function faceKey(face, look = '') {
  // two FNV-1a streams over the numbers (as 32-bit words): 64 bits, so two different outlines don't share a key
  let h = 0x811c9dc5, g = 0x01000193;
  const mix = (v) => { const w = Math.round(v * 1e4) | 0; h = Math.imul(h ^ w, 16777619); g = Math.imul(g ^ w, 0x5bd1e995) ^ (g >>> 15); };
  for (const poly of face.polys) { mix(poly.length); for (const p of poly) { mix(p[0]); mix(p[1]); mix(p[2]); } }
  for (const v of face.n) mix(v);
  return [h >>> 0, g >>> 0, face.polys.length, face.layer, face.thickness ?? '', face.color, face.opacity, face.cull ? 1 : 0,
    face.material || '', face.print ? 1 : 0, face.paint ? 1 : 0, face.lit || '', face.glow ? 1 : 0, face.led != null ? 1 : 0, look].join('|');
}

export function createViewer(THREE) {
  const canvas = document.createElement('canvas');
  canvas.className = 't6-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block'; // cursor: styles.css
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Shadows only change when the scene or its lights do, not with the camera:
  // draw them on a rebuild or a day/night switch, and reuse them while orbiting.
  renderer.shadowMap.autoUpdate = false;
  let shadowPasses = 0, frames = 0, builds = 0, meshesMade = 0;
  const shadowRender = renderer.shadowMap.render.bind(renderer.shadowMap);
  renderer.shadowMap.render = (...args) => {
    const due = renderer.shadowMap.needsUpdate;
    shadowRender(...args);
    if (due && !renderer.shadowMap.needsUpdate) shadowPasses++; // three drew them (it clears the flag)
  };
  // a restored context comes back with empty shadow maps
  canvas.addEventListener('webglcontextrestored', () => { renderer.shadowMap.needsUpdate = true; });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1000);
  camera.up.set(0, 0, 1);
  const hemi = new THREE.HemisphereLight(DAY.sky, DAY.ground, DAY.hemi);
  hemi.position.set(0, 0, 1);
  const sun = new THREE.DirectionalLight(DAY.sunColor, DAY.sun);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.4;
  scene.add(hemi, sun, sun.target);

  const model = new THREE.Group();
  const leds = new THREE.Group();
  const windows = new THREE.Group(); // moonlight through each window, at night
  scene.add(model, leds, windows);

  let faces = null, bounds = sceneBounds([]), view = {}, entries = [], ledData = [];
  let scoreGroups = []; // { face: { item }, mesh: LineSegments, normal }: a piece's score lines, one draw call each
  let stickerEntries = []; // { face: { item }, mesh }: a custom piece's stickers, a hair off their faces
  const stickerTextures = new Map(); // sticker look key -> { texture, ready }; kept across rebuilds
  const stickerPics = new Map(); // picture src -> { img, ready, waiting: [draw…] }
  let lookKey = '';
  let litNight = null; // the lighting the shadow maps were drawn for
  const litStates = new Set(); // day and/or night, once shown: programs worth keeping warm
  let retired = []; // the last scene's meshes, freed after the new scene's first frame
  let selectedItem = null;
  let hoverItem = null;
  let selectedLed = null;
  const raycaster = new THREE.Raycaster();
  const textures = new Map(); // spec key -> { id, texture, ready }; kept across rebuilds
  let used = new Set(), texturesMade = 0, repaint = 0;
  let disposed = false; // once closed, nothing draws: a late image or scene would use a dead context
  const pendingImages = new Set();
  const raf = globalThis.requestAnimationFrame ? (f) => globalThis.requestAnimationFrame(f) : (f) => setTimeout(f, 16);
  const cancelRaf = globalThis.cancelAnimationFrame ? (id) => globalThis.cancelAnimationFrame(id) : (id) => clearTimeout(id);
  // texture images land one by one: repaint once per frame, not once per image
  const repaintSoon = () => {
    if (repaint || disposed) return;
    repaint = raf(() => { repaint = 0; if (faces) render(); });
  };

  // One texture image per spec, big enough to cover any face without repeating,
  // rasterised from the same SVG that would be printed.
  function textureFor(spec, scale, sizeMm, fallback) {
    const key = JSON.stringify([spec.id, spec.params, spec.seed, scale, sizeMm]);
    used.add(key);
    if (textures.has(key)) return textures.get(key);
    texturesMade++;
    const px = Math.min(2048, Math.max(512, Math.round(sizeMm * 8)));
    const cnv = document.createElement('canvas');
    cnv.width = cnv.height = px;
    const ctx = cnv.getContext('2d');
    ctx.fillStyle = fallback;
    ctx.fillRect(0, 0, px, px);
    const texture = new THREE.CanvasTexture(cnv);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const entry = { id: spec.id, texture, ready: false, key };
    const img = new Image();
    pendingImages.add(img);
    img.onload = () => {
      pendingImages.delete(img);
      if (disposed) return;
      ctx.drawImage(img, 0, 0, px, px);
      texture.needsUpdate = true;
      entry.ready = true;
      repaintSoon();
    };
    img.onerror = () => { pendingImages.delete(img); entry.ready = true; entry.failed = true; };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(textureSVG(spec.id, { width: sizeMm, height: sizeMm, scale, seed: spec.seed, params: spec.params }));
    textures.set(key, entry);
    return entry;
  }
  let size = [0, 0];

  // ------------------------------------------------------------ stickers
  // A sticker is drawn as it prints (white paper, the picture filled, fitted,
  // repeated or cropped as on the sheet) on a canvas, and laid on its faces
  // as a thin mesh whose UVs come from the sticker's frame (preview3d.js).
  const STICKER_LIFT = 0.12; // mm off the face, as a sticker's thickness
  function picture(src, draw) {
    let p = stickerPics.get(src);
    if (!p) {
      p = { img: new Image(), ready: false, waiting: [] };
      stickerPics.set(src, p);
      pendingImages.add(p.img);
      p.img.onload = () => { pendingImages.delete(p.img); p.ready = true; if (disposed) return; for (const f of p.waiting.splice(0)) f(p.img); repaintSoon(); };
      p.img.onerror = () => { pendingImages.delete(p.img); p.ready = true; p.failed = true; for (const f of p.waiting.splice(0)) f(null); repaintSoon(); };
      p.img.src = src;
    }
    if (p.ready) draw(p.failed ? null : p.img); else p.waiting.push(draw);
    return p;
  }
  function stickerTexture(s, im, W, H) {
    const key = JSON.stringify([s.image, im.src.length, s.fit, s.zoom, s.x, s.y, s.crop, +W.toFixed(2), +H.toFixed(2)]);
    usedStickers.add(key);
    if (stickerTextures.has(key)) return stickerTextures.get(key);
    const k = Math.min(8, 1024 / Math.max(W, H, 1));
    const cnv = document.createElement('canvas');
    cnv.width = Math.max(2, Math.round(W * k)); cnv.height = Math.max(2, Math.round(H * k));
    const g = cnv.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, cnv.width, cnv.height);
    const texture = new THREE.CanvasTexture(cnv);
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const entry = { texture, ready: false };
    stickerTextures.set(key, entry);
    picture(im.src, (img) => { // null: it wouldn't load, and the sticker stays plain paper
      if (img) for (const r of stickerImageRects({ ...s, w: W, h: H }, im)) g.drawImage(img, r.x * k, r.y * k, r.w * k, r.h * k);
      texture.needsUpdate = true;
      entry.ready = true;
    });
    return entry;
  }
  let usedStickers = new Set();
  function buildStickers(opts) {
    usedStickers = new Set();
    const byId = new Map((opts.stickers || []).map((st) => [st.id, st]));
    for (const sf of stickerSurfaces(faces, opts.stickers, opts.images)) {
      const st = byId.get(sf.id), im = opts.images[st.image], { u, v, off, w: W, h: H } = sf.fr, n = sf.n;
      const tex = stickerTexture(st, im, W, H);
      const flat = (p) => new THREE.Vector2(p[0] * u[0] + p[1] * u[1] + p[2] * u[2], p[0] * v[0] + p[1] * v[1] + p[2] * v[2]);
      const [outer, ...holes] = sf.rings;
      const tris = THREE.ShapeUtils.triangulateShape(outer.map(flat), holes.map((r) => r.map(flat)));
      const all = sf.rings.flat(), positions = [], normals = [], uvs = [];
      for (const tri of tris) for (const i of tri) {
        const P = all[i];
        positions.push(P[0] + n[0] * STICKER_LIFT, P[1] + n[1] * STICKER_LIFT, P[2] + n[2] * STICKER_LIFT);
        normals.push(...n);
        const x = P[0] * u[0] + P[1] * u[1] + P[2] * u[2] - off[0], y = off[1] - (P[0] * v[0] + P[1] * v[1] + P[2] * v[2]);
        uvs.push(x / W, 1 - y / H);
      }
      if (!positions.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        map: tex.texture, roughness: 0.6, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
      }));
      mesh.receiveShadow = true;
      model.add(mesh);
      stickerEntries.push({ face: { item: sf.item }, mesh, texture: tex });
    }
    for (const [key, t] of stickerTextures) if (!usedStickers.has(key)) { t.texture.dispose(); stickerTextures.delete(key); }
  }

  // Free GPU resources. Freeing a material frees its shader program once no
  // other material uses it, so a rebuild frees the old scene only after the
  // new one has drawn (and so taken over the same programs): recompiling them
  // costs ~50 ms per edit.
  function free(list) {
    for (const o of list) { o.geometry?.dispose(); o.material?.dispose(); o.shadow?.map?.dispose(); }
  }
  function freeRetired(warm = false) {
    if (warm && retired.length && litStates.size > 1) {
      // the old materials also hold programs for the other lighting (night's
      // LED and window lights); let the new ones take those over too
      const flip = () => { leds.visible = !leds.visible; windows.visible = !windows.visible; };
      // (lines, the score lines and light rings, are unlit and draw with one
      // program by day and night, but compile() would key them by the lights
      // and build another that nothing uses)
      const lines = [...scoreGroups.map((g) => g.mesh), ...entries.map((e) => e.ring).filter(Boolean)];
      if (lines.length) model.remove(...lines);
      flip();
      renderer.compile(scene, camera);
      flip();
      if (lines.length) model.add(...lines);
    }
    free(retired);
    retired = [];
  }
  function clear(keepTextures = false) {
    const old = [...entries.flatMap((e) => [e.mesh, e.ring, e.edge].filter(Boolean)), ...scoreGroups.map((g) => g.mesh), ...stickerEntries.map((e) => e.mesh), ...windows.children];
    if (!keepTextures) {
      for (const t of textures.values()) t.texture.dispose();
      textures.clear();
      for (const t of stickerTextures.values()) t.texture.dispose();
      stickerTextures.clear();
    }
    model.clear();
    leds.clear();
    windows.clear();
    entries = [];
    scoreGroups = [];
    stickerEntries = [];
    return old;
  }

  function build(next, opts) {
    freeRetired();
    // meshes of faces that come back unchanged are kept (most of an edit is
    // the rest of the room): no new geometry, material or GPU upload for them
    const spare = new Map();
    for (const e of entries) if (e.key) { if (!spare.has(e.key)) spare.set(e.key, []); spare.get(e.key).push(e); }
    const kept = new Set();
    retired = clear(true); // texture images carry over: re-rasterising them is the slow part of a rebuild
    builds++;
    renderer.shadowMap.needsUpdate = true;
    used = new Set();
    faces = next;
    bounds = sceneBounds(faces);
    const texSize = Math.ceil(Math.max(...bounds.max.map((v, i) => v - bounds.min[i]), 10));
    for (const face of faces) {
      if (!face.polys.length || face.polys[0].length < 3) continue;
      const glow = face.glow;
      const spec = !glow && opts.textureOf ? opts.textureOf(face) : null;
      // raw material finishes repeat on a small tile; printed patterns span the scene
      const size = spec?.tile > 0 ? spec.tile : texSize;
      const tex = spec ? textureFor(spec, opts.scale || 12, size, face.color) : null;
      const key = faceKey(face, tex ? `${tex.key}|${size}` : '');
      const old = key && spare.get(key)?.pop();
      if (old) {
        old.mesh.position.set(0, 0, 0); old.mesh.rotation.set(0, 0, 0); // drop a drag preview
        model.add(old.mesh);
        kept.add(old.mesh);
        if (old.edge) kept.add(old.edge);
        if (old.ring) { model.add(old.ring); kept.add(old.ring); }
        entries.push({ face, mesh: old.mesh, solid: old.solid, texture: tex, key, edge: old.edge, ring: old.ring });
        continue;
      }
      meshesMade++;
      const material = glow
        ? new THREE.MeshBasicMaterial(glowMaterialParams(face, THREE))
        : new THREE.MeshStandardMaterial({
          color: tex ? 0xffffff : face.color, map: tex ? tex.texture : null, roughness: 0.88, metalness: 0,
          side: face.cull || faceThickness(face) > 0 ? THREE.FrontSide : THREE.DoubleSide,
        });
      const mesh = new THREE.Mesh(faceGeometry(THREE, face, tex ? size : 0), material);
      mesh.castShadow = !glow;
      mesh.receiveShadow = !glow;
      model.add(mesh);
      const entry = { face, mesh, solid: faceThickness(face) > 0, texture: tex, key };
      if (glow && face.led != null && face.opacity < 1) {
        // a ring round the light's glow, shown while that light is selected
        const n = face.n, pts = face.polys[0].map((p) => new THREE.Vector3(p[0] + n[0] * 0.3, p[1] + n[1] * 0.3, p[2] + n[2] * 0.3));
        entry.ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: SELECT_DAY, depthTest: false }));
        entry.ring.renderOrder = 10;
        entry.ring.visible = false;
        model.add(entry.ring);
      }
      entries.push(entry);
    }
    retired = retired.filter((o) => !kept.has(o));
    for (const [key, t] of textures) if (!used.has(key)) { t.texture.dispose(); textures.delete(key); }
    scoreGroups = scoreLines(THREE, faces);
    buildStickers(opts);
    for (const g of scoreGroups) model.add(g.mesh);
    ledData = ledLights(faces);
    // several LEDs share the room: keep the total roughly constant so it doesn't blow out
    const strength = Math.max(0.6, Math.min(1.6, 2.2 / Math.sqrt(ledData.length || 1)));
    for (const L of ledData) {
      const light = new THREE.PointLight(L.color, strength, bounds.radius * 1.6, 2);
      light.position.set(...L.position);
      leds.add(light);
    }
    // moonlight: a soft spot from outside and above each window, so the wall
    // casts the window's shape into the room, plus a glow behind the opening
    for (const W of windowLights(faces)) {
      const n = W.normal, size = Math.max(W.width, W.height);
      const from = W.center.map((c, i) => c - n[i] * size * 2.2 + (i === 2 ? size * 1.2 : 0));
      const to = W.center.map((c, i) => c + n[i] * size * 2 - (i === 2 ? size * 1.4 : 0));
      const spot = new THREE.SpotLight(MOON.light, 1.5, size * 14, Math.PI / 5, 0.6, 1);
      spot.position.set(...from);
      spot.target.position.set(...to);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.bias = -0.0005;
      Object.assign(spot.shadow.camera, { near: size * 0.5, far: size * 14 });
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(W.width * 1.3, W.height * 1.3), new THREE.MeshBasicMaterial({ color: MOON.glow, side: THREE.DoubleSide })); // double-sided like the lights' glows: one shared program, so night needs no new one
      glow.position.set(...W.center.map((c, i) => c - n[i] * 4)); // just behind the board
      glow.up.set(0, 0, 1);
      glow.lookAt(...W.center);
      glow.userData.wallNormal = n;
      windows.add(spot, spot.target, glow);
    }
    // sun shadow camera hugs the model
    const r = bounds.radius;
    const sd = SUN_DIR.map((v) => v / Math.hypot(...SUN_DIR));
    sun.position.set(...bounds.center.map((c, i) => c + sd[i] * r * 2));
    sun.target.position.set(...bounds.center);
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: r * 0.2, far: r * 4 });
    sun.shadow.camera.updateProjectionMatrix();
  }

  /**
   * Edges drawn round the selected piece in the selection ink: the emissive
   * tint alone barely shows on pale pieces. Made on first use, as a child of
   * the mesh so a drag preview carries it along.
   */
  function outline(entry, on, ink, opacity = 1) {
    if (!on && !entry.edge) return;
    if (!entry.edge) {
      entry.edge = new THREE.LineSegments(new THREE.EdgesGeometry(entry.mesh.geometry, 30), new THREE.LineBasicMaterial({ color: SELECT_DAY }));
      entry.mesh.add(entry.edge);
    }
    entry.edge.visible = on;
    entry.edge.material.color.setHex(ink);
    entry.edge.material.transparent = opacity < 1; // a see-through piece gets a see-through outline
    entry.edge.material.opacity = opacity;
  }

  function applyView() {
    const night = !!view.night;
    if (night !== litNight) { litNight = night; litStates.add(night); renderer.shadowMap.needsUpdate = true; } // window lights cast shadows at night
    const L = night ? NIGHT : DAY;
    hemi.color.set(L.sky); hemi.groundColor.set(L.ground); hemi.intensity = L.hemi;
    sun.color.set(L.sunColor); sun.intensity = L.sun;
    leds.visible = night;
    windows.visible = night;
    const camDir = cameraDirection(view);
    for (const o of windows.children) {
      const n = o.userData.wallNormal; // hide a window's glow when its wall is ghosted
      if (n) o.visible = n[0] * camDir[0] + n[1] * camDir[1] + n[2] * camDir[2] >= -1e-6;
    }
    // walls seen from outside are ghosted, as in the SVG preview, so they never hide the room
    const cam = cameraDirection(view);
    if (dayInk == null) dayInk = selectInk(canvas.parentElement || canvas, false); // cached: read again when the theme changes
    const ink = night ? SELECT_NIGHT : dayInk;
    for (const entry of entries) {
      const { face, mesh, ring } = entry;
      const m = mesh.material;
      if (ring) {
        ring.visible = selectedLed != null && face.led === selectedLed;
        ring.material.color.setHex(ink);
      }
      if (face.glow) {
        m.blending = night && face.opacity < 1 ? THREE.AdditiveBlending : THREE.NormalBlending;
        m.opacity = night && face.opacity < 1 ? 0.6 : face.opacity;
        continue;
      }
      const facing = face.n[0] * cam[0] + face.n[1] * cam[1] + face.n[2] * cam[2];
      const ghost = face.layer < 2 && facing < -1e-6;
      const opacity = ghost ? (face.layer === 0 ? 0.12 : 0.06) : face.opacity;
      // a transparency flip moves the mesh between render lists; nothing here
      // needs a new program, so don't flag the material (that re-keys it every frame)
      m.transparent = opacity < 1;
      m.opacity = opacity;
      // a ghosted wall's piece stays ghosted: no hard outline across the room
      outline(entry, face.item != null && face.item === selectedItem && !ghost && opacity > 0, ink, opacity);
      // the selected piece glows softly so you can see what the inspector shows
      if (m.emissive) {
        const tint = face.item == null ? 0 : face.item === selectedItem ? SELECT_TINT : face.item === hoverItem ? HOVER_TINT : 0;
        m.emissive.setHex(tint || (night && face.lit ? litGlow(face.lit) : 0)); // a lamp's shade glows with its light at night
      }
      m.depthWrite = opacity >= 1;
      mesh.visible = opacity > 0;
    }
    // a wall decoration's lines hide with its ghosted wall
    for (const g of scoreGroups) g.mesh.visible = !g.normal || g.normal[0] * cam[0] + g.normal[1] * cam[1] + g.normal[2] * cam[2] >= -1e-6;
    const w = canvas.clientWidth || canvas.parentElement?.clientWidth || 600;
    const h = canvas.clientHeight || canvas.parentElement?.clientHeight || 400;
    if (w !== size[0] || h !== size[1]) { renderer.setSize(w, h, false); size = [w, h]; }
    const pose = cameraPose(bounds, view, { fov: FOV, aspect: w / h });
    camera.aspect = w / h;
    camera.near = pose.near; camera.far = pose.far;
    camera.position.set(...pose.position);
    camera.lookAt(...pose.target);
    camera.updateProjectionMatrix();
  }

  function render() {
    if (disposed) return;
    applyView();
    renderer.render(scene, camera);
    frames++;
    if (retired.length) freeRetired(true); // the new scene now holds the programs
  }

  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (faces) render(); }) : null;
  // the selection ink follows the light/dark theme: forget it and redraw when the theme flips
  let dayInk = null;
  const scheme = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
  const onScheme = () => { dayInk = null; if (faces) render(); };
  scheme?.addEventListener?.('change', onScheme);

  return {
    canvas,
    /**
     * Show `faces` from `view` ({yaw, pitch, zoom, night}). opts.textureOf(face)
     * returns a texture spec or null; opts.lookKey changes when the look does.
     * Rebuilds only when the faces or the look change.
     */
    update(nextFaces, nextView, opts = {}) {
      if (disposed) return;
      const key = opts.lookKey || '';
      if (nextFaces !== faces || key !== lookKey) { lookKey = key; build(nextFaces, opts); }
      else for (const e of [...entries, ...scoreGroups, ...stickerEntries]) if (e.mesh.position.lengthSq() || e.mesh.rotation.z) { e.mesh.position.set(0, 0, 0); e.mesh.rotation.set(0, 0, 0); } // drop a drag preview
      view = { ...nextView };
      selectedItem = view.sel?.kind === 'item' ? view.sel.index : null;
      selectedLed = view.sel?.kind === 'led' ? view.sel.index : null;
      render();
    },
    /** Tint the piece under the pointer (item index, or null for none) and redraw if it changed. */
    hover(item) {
      item = item ?? null;
      if (item === hoverItem) return;
      hoverItem = item;
      if (faces) render();
    },
    mount(parent) {
      if (canvas.parentElement !== parent) parent.appendChild(canvas);
      resize?.disconnect();
      resize?.observe(parent);
    },
    /**
     * What is under a screen point (client px): the index of the piece
     * (kind "item") or light (kind "led") hit first, or null when the first
     * thing hit is something else or nothing. Ghosted walls are see-through,
     * so they don't block a pick; for lights, the glow round a bulb counts.
     */
    pick(clientX, clientY, kind = 'item') {
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const led = kind === 'led';
      const targets = entries.filter((e) => e.mesh.visible && (led && e.face.glow ? e.face.led != null : !e.face.glow && e.mesh.material.opacity >= 1)).map((e) => e.mesh);
      const hit = raycaster.intersectObjects(targets, false)[0];
      if (!hit) return null;
      const face = entries.find((e) => e.mesh === hit.object)?.face;
      return (led ? face?.led : face?.item) ?? null;
    },
    /** A client point where piece (or light) `index` is the front-most thing (for tests and tours), or null. */
    pointFor(index, kind = 'item') {
      const r = canvas.getBoundingClientRect();
      const v = new THREE.Vector3();
      const key = kind === 'led' ? 'led' : 'item';
      for (const { face, mesh } of entries) {
        if (face[key] !== index || !mesh.visible) continue;
        const pts = face.polys[0];
        const c = pts.reduce((s, p) => s.map((x, i) => x + p[i] / pts.length), [0, 0, 0]);
        v.set(...c).project(camera);
        const x = r.left + ((v.x + 1) / 2) * r.width, y = r.top + ((1 - v.y) / 2) * r.height;
        if (this.pick(x, y, kind) === index) return { x, y };
      }
      return null;
    },
    /**
     * Work counters for performance budgets (deterministic, unlike timings):
     * scene builds, frames drawn, shadow-map passes, and the ids and
     * material names of the shader programs alive now.
     */
    stats() {
      return { builds, frames, shadowPasses, meshes: entries.length, meshesMade, programs: renderer.info.programs.map((p) => p.id), programNames: renderer.info.programs.map((p) => p.name) };
    },
    /** Where a world point (model mm) lands on screen, in client px. */
    project(p) {
      const r = canvas.getBoundingClientRect();
      const v = new THREE.Vector3(...p).project(camera);
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },
    /**
     * Show piece `item` moved while it's being dragged, without a rebuild:
     * turned `turns` quarter turns about `centre` (world mm), then shifted by
     * `offset`. null puts every piece back.
     */
    previewItem(item, xf) {
      let moved = false;
      for (const e of [...entries, ...scoreGroups, ...stickerEntries]) {
        if (xf && e.face.item === item) {
          moved = true;
          const th = ((xf.turns || 0) * Math.PI) / 2, c = xf.centre || [0, 0, 0], o = xf.offset || [0, 0, 0];
          const cs = Math.cos(th), sn = Math.sin(th);
          e.mesh.rotation.set(0, 0, th);
          e.mesh.position.set(c[0] - (cs * c[0] - sn * c[1]) + o[0], c[1] - (sn * c[0] + cs * c[1]) + o[1], o[2]);
        } else if (e.mesh.position.lengthSq() || e.mesh.rotation.z) {
          e.mesh.position.set(0, 0, 0);
          e.mesh.rotation.set(0, 0, 0);
          moved = true;
        }
      }
      if (moved) renderer.shadowMap.needsUpdate = true; // the piece's shadow moves with it
      if (faces) render();
    },
    /** What the viewer last drew with, without rendering (cheap, for tests). */
    shown() {
      const outlined = [...new Set(entries.filter((e) => e.edge?.visible && e.mesh.visible).map((e) => e.face.item))];
      return { selected: selectedItem, selectedLed, hovered: hoverItem, zoom: view.zoom || 1, night: !!view.night, outlined, stickers: stickerEntries.length, stickersReady: stickerEntries.every((e) => e.texture.ready) };
    },
    /** Render now and read back the pixels — for tests and thumbnails. */
    sample() {
      render();
      const gl = renderer.getContext();
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      const px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let lit = 0, sum = 0, max = 0, hash = 2166136261;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] === 0) continue;
        lit++;
        sum += (px[i] + px[i + 1] + px[i + 2]) / 3;
        max = Math.max(max, px[i], px[i + 1], px[i + 2]);
        if ((i >> 2) % 7 === 0) hash = Math.imul(hash ^ (px[i] ^ (px[i + 1] << 8) ^ (px[i + 2] << 16)), 16777619) >>> 0;
      }
      return {
        lit: lit / (W * H), mean: lit ? sum / lit : 0, max, hash,
        textured: entries.filter((e) => e.texture).length,
        untextured: entries.filter((e) => !e.texture && !e.face.glow).length,
        texturesMade,
        textures: [...new Set(entries.filter((e) => e.texture).map((e) => e.texture.id))].sort(),
        texturesReady: [...textures.values()].every((t) => t.ready),
        scoreObjects: scoreGroups.length, scoreSegments: scoreGroups.reduce((n, g) => n + g.mesh.geometry.getAttribute('position').count / 2, 0),
        stickers: stickerEntries.length, stickersReady: stickerEntries.every((e) => e.texture.ready),
        meshes: entries.length, solids: entries.filter((e) => e.solid).length, flat: entries.filter((e) => !e.solid).length, pointLights: leds.visible ? leds.children.length : 0,
        shadows: renderer.shadowMap.enabled && sun.castShadow,
        selected: selectedItem,
        hovered: hoverItem,
        zoom: view.zoom || 1,
        windowLights: windows.visible ? windows.children.filter((o) => o.isSpotLight).length : 0,
        windowShadows: windows.children.filter((o) => o.isSpotLight).every((o) => o.castShadow),
      };
    },
    /**
     * Orbit once round the room, rendering `frames` frames back to back, and
     * report the cost of a frame: fps, draw calls and triangles (an orbit
     * reuses the shadow maps, so no shadow pass) and how many lights cast
     * shadows. Leaves the view as it was.
     */
    bench({ frames = 60 } = {}) {
      frames = Math.max(1, Math.floor(frames) || 1);
      const saved = view;
      const gl = renderer.getContext();
      const px = new Uint8Array(4);
      let calls = 0, triangles = 0, shadowLights = 0;
      const yaw0 = Number(saved.yaw) || 0;
      render();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // warm up and sync
      // three resets info per render() (and after a shadow pass, when there is
      // one), so reset by hand once per frame
      const autoReset = renderer.info.autoReset;
      renderer.info.autoReset = false;
      let ms;
      try {
        const t0 = performance.now();
        for (let i = 0; i < frames; i++) {
          view = { ...saved, yaw: yaw0 + (360 * i) / frames };
          renderer.info.reset();
          render();
          calls = Math.max(calls, renderer.info.render.calls);
          triangles = Math.max(triangles, renderer.info.render.triangles);
          let lights = 0;
          scene.traverseVisible((o) => { if (o.isLight && o.castShadow) lights++; });
          shadowLights = Math.max(shadowLights, lights);
        }
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // wait for the GPU
        ms = (performance.now() - t0) / frames;
      } finally {
        renderer.info.autoReset = autoReset;
        view = saved;
        render();
      }
      return {
        frames, msPerFrame: ms, fps: 1000 / ms, calls, triangles, shadowLights,
        pixelRatio: renderer.getPixelRatio(), yawSpan: (360 * (frames - 1)) / frames,
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (repaint) { cancelRaf(repaint); repaint = 0; }
      for (const img of pendingImages) { img.onload = img.onerror = null; }
      pendingImages.clear();
      resize?.disconnect();
      scheme?.removeEventListener?.('change', onScheme);
      freeRetired();
      free(clear());
      renderer.dispose();
      renderer.forceContextLoss?.();
      canvas.remove();
      faces = null;
    },
  };
}
