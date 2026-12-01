// A project on disk: File → Export project saves one zip holding a folder
// named after the room, with kit.json (the design) and each picture of the
// custom pieces and stickers as a real image file under pictures/. File →
// Open takes that zip, the folder after unzipping it, the folder zipped up
// again by the computer (compressed), or an older single .json kit.
//
// Nothing here touches the page: the app reads the person's files into
// { name, data: Uint8Array } lists and hands them over.

import { makeZip } from '../zip.js';
import { slug } from './files.js';
import { FORMAT } from '../share.js';

const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' };
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const README = (folder) => `This is a mimimaker project.

  kit.json    the design
  pictures/   the pictures on your custom pieces and stickers

To open it again: in mimimaker, File → Open a file… and pick the zip, or
File → Open a folder… and pick the "${folder}" folder after unzipping it.
Keep kit.json and pictures/ together.
`;

/** The project for `kit` as { name, data } (a zip, ready to download). */
export function projectZip(kit) {
  const folder = slug(kit.name);
  const files = [];
  const images = {};
  for (const [id, img] of Object.entries(isObj(kit.images) ? kit.images : {})) {
    const m = typeof img?.src === 'string' && DATA_URL_RE.exec(img.src);
    if (!m) continue;
    const file = `pictures/${id}.${EXT[m[1]]}`;
    files.push({ name: `${folder}/${file}`, data: b64ToBytes(m[2]) });
    images[id] = { file, w: img.w, h: img.h, ...(typeof img.name === 'string' ? { name: img.name } : {}) };
  }
  const saved = { ...kit };
  if ('images' in kit) saved.images = images;
  files.unshift(
    { name: `${folder}/kit.json`, data: JSON.stringify(saved, null, 2) + '\n' },
    { name: `${folder}/README.txt`, data: README(folder) },
  );
  return { name: `${folder}.zip`, data: makeZip(files) };
}

/** Limits on what a zip may unpack to, so a wrong pick can't freeze the tab. */
export const ZIP_MAX_FILES = 2000;
export const ZIP_MAX_BYTES = 300 * 1024 * 1024;

async function inflateRaw(bytes) {
  let ds;
  try { ds = new DecompressionStream('deflate-raw'); } catch {
    throw new Error("this browser can't unpack compressed zips. Unzip it and use File → Open a folder… instead.");
  }
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The files in a zip (stored or deflated) as [{ name, data }]; folders left out. */
export async function readZip(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = buf.length - 22;
  const stop = Math.max(0, buf.length - 22 - 0xffff);
  while (eocd >= stop && dv.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < stop || buf.length < 22) throw new Error("That's not a zip file.");
  const count = dv.getUint16(eocd + 10, true);
  if (count > ZIP_MAX_FILES) throw new Error(`That zip holds more than ${ZIP_MAX_FILES} files, so it isn't a mimimaker project.`);
  let total = 0;
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('That zip file is damaged.');
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || name.startsWith('__MACOSX/')) continue;
    if (local + 30 > buf.length || dv.getUint32(local, true) !== 0x04034b50) throw new Error('That zip file is damaged.');
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = buf.subarray(start, start + compSize);
    if (method !== 0 && method !== 8) throw new Error(`${name} in that zip is packed in a way mimimaker can't read.`);
    const data = method === 0 ? raw.slice() : await inflateRaw(raw);
    total += data.length;
    if (total > ZIP_MAX_BYTES) throw new Error("That zip is too big to be a mimimaker project.");
    out.push({ name, data });
  }
  return out;
}

const looksLikeKit = (j) => j.format === FORMAT || isObj(j.room) || Array.isArray(j.items);
const depth = (name) => name.split('/').length;
const dirOf = (name) => name.slice(0, name.lastIndexOf('/') + 1);

/**
 * Find the kit in a project's files ({ name, data } with '/' paths) and put
 * its pictures back into it. Returns { kit (raw, to normalize), name (of the
 * file it came from), missing (picture files not found) }. Throws when no
 * file holds a kit. `single`: one .json the person picked on its own, opened
 * as a kit whatever it holds (as before projects were zips).
 */
export function kitFromProjectFiles(files, { single = false } = {}) {
  const dec = new TextDecoder();
  const jsons = files.filter((f) => single || /\.json$/i.test(f.name))
    .sort((a, b) => (/(^|\/)kit\.json$/i.test(b.name) - /(^|\/)kit\.json$/i.test(a.name)) || depth(a.name) - depth(b.name));
  let found = null, bad = null;
  for (const f of jsons) {
    try {
      const json = JSON.parse(dec.decode(f.data));
      // kit.json, or a file that looks like a kit (another JSON in a folder isn't one);
      // a single .json picked on its own opens as before
      if (isObj(json) && (single || /(^|\/)kit\.json$/i.test(f.name) || looksLikeKit(json))) { found = { file: f, json }; break; }
      bad ??= new Error("That file isn't a mimimaker kit.");
    } catch (err) { bad ??= err; }
  }
  if (!found) {
    if (bad && single) throw bad;
    throw new Error('There is no mimimaker kit (kit.json) in there.');
  }
  const { file, json } = found;
  const base = dirOf(file.name);
  const byPath = new Map(files.map((f) => [f.name, f]));
  const missing = [];
  // a gallery file keeps its kit under .kit
  const kit = json.format === FORMAT && isObj(json.kit) ? json.kit : json;
  if (isObj(kit.images)) {
    const images = {};
    for (const [id, img] of Object.entries(kit.images)) {
      if (!isObj(img) || typeof img.file !== 'string') { images[id] = img; continue; }
      const rel = img.file;
      const ext = (rel.match(/\.([a-z]+)$/i)?.[1] || '').toLowerCase();
      const safe = !rel.startsWith('/') && !rel.split(/[\\/]/).includes('..');
      const pic = safe && MIME[ext] ? byPath.get(base + rel) : null;
      if (!pic) { missing.push(rel); continue; }
      images[id] = { src: `data:${MIME[ext]};base64,${bytesToB64(pic.data)}`, w: img.w, h: img.h, ...(typeof img.name === 'string' ? { name: img.name } : {}) };
    }
    kit.images = images;
  }
  return { kit: json, name: file.name.slice(base.length), missing };
}
