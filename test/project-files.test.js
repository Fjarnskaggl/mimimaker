// Saving a project as a zip and opening it again: from the zip, from the zip
// unzipped into a folder (and zipped again by the computer, which compresses
// it), or from an older .json kit. Pictures (custom pieces, stickers) travel
// as real image files beside kit.json, not inside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { projectZip, readZip, kitFromProjectFiles } from '../src/app/project.js';
import { normalizeKit } from '../src/app/kitio.js';
import { defaultKit } from '../src/catalog.js';
import { newCustomPiece } from '../src/pieces/custom.js';
import { makeZip } from '../src/zip.js';

// a real 1×1 PNG and a few JPEG bytes
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const JPG_B64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==';

function kitWithPictures() {
  const kit = normalizeKit({ ...defaultKit(), name: 'Tiny Café' });
  const cp = newCustomPiece('block', { label: 'Crate' });
  cp.stickers.front = { image: 'img-front', fit: 'fill', zoom: 1, x: 0.5, y: 0.5 };
  cp.stickers.top = { image: 'img-top', fit: 'fit', zoom: 1, x: 0.5, y: 0.5 };
  kit.images = {
    'img-front': { src: `data:image/png;base64,${PNG_B64}`, w: 1, h: 1, name: "Grandma's cat" },
    'img-top': { src: `data:image/jpeg;base64,${JPG_B64}`, w: 2, h: 3 },
  };
  kit.customPieces = [cp];
  return normalizeKit(kit);
}

const bytes = (b64) => new Uint8Array(Buffer.from(b64, 'base64'));
const byName = (files) => Object.fromEntries(files.map((f) => [f.name, f.data]));

test('projectZip: a folder named after the room, with kit.json and each picture as an image file', async () => {
  const kit = kitWithPictures();
  const { name, data } = projectZip(kit);
  assert.equal(name, 'tiny-caf.zip');
  const files = byName(await readZip(data));
  assert.ok(files['tiny-caf/kit.json'], 'kit.json inside the room folder');
  assert.deepEqual(files['tiny-caf/pictures/img-front.png'], bytes(PNG_B64));
  assert.deepEqual(files['tiny-caf/pictures/img-top.jpg'], bytes(JPG_B64));
  assert.ok(files['tiny-caf/README.txt'], 'a note on how to open it again');
  const saved = JSON.parse(new TextDecoder().decode(files['tiny-caf/kit.json']));
  // kit.json names the picture files instead of holding the pictures
  assert.deepEqual(saved.images['img-front'], { file: 'pictures/img-front.png', w: 1, h: 1, name: "Grandma's cat" });
  assert.equal(JSON.stringify(saved).includes('base64'), false);
  // the kit on screen is untouched
  assert.match(kit.images['img-front'].src, /^data:image\/png;base64,/);
});

test('a saved zip opens as the same kit, pictures included', async () => {
  const kit = kitWithPictures();
  const { kit: raw, missing } = kitFromProjectFiles(await readZip(projectZip(kit).data));
  assert.deepEqual(missing, []);
  assert.deepEqual(normalizeKit(raw), kit);
});

test('an unzipped folder opens: files with their paths, kit.json found under the folder', async () => {
  const kit = kitWithPictures();
  const files = (await readZip(projectZip(kit).data)).map((f) => ({ name: `Downloads/${f.name}`, data: f.data }));
  const { kit: raw, missing } = kitFromProjectFiles(files);
  assert.deepEqual(missing, []);
  assert.deepEqual(normalizeKit(raw), kit);
});

test('a folder zipped again by the computer (compressed) opens too', async () => {
  const kit = kitWithPictures();
  const plain = await readZip(projectZip(kit).data);
  const deflated = deflatedZip(plain);
  const back = await readZip(deflated);
  assert.deepEqual(byName(back), byName(plain));
  assert.deepEqual(normalizeKit(kitFromProjectFiles(back).kit), kit);
});

test('a missing picture file is reported, and the rest still opens', async () => {
  const kit = kitWithPictures();
  const files = (await readZip(projectZip(kit).data)).filter((f) => !f.name.endsWith('img-top.jpg'));
  const { kit: raw, missing } = kitFromProjectFiles(files);
  assert.deepEqual(missing, ['pictures/img-top.jpg']);
  const opened = normalizeKit(raw);
  assert.ok(opened.images['img-front']);
  assert.equal(opened.images['img-top'], undefined);
  assert.equal(opened.customPieces[0].stickers.top, undefined, 'the sticker without its picture is dropped');
  assert.ok(opened.customPieces[0].stickers.front);
});

test('an old single-file kit (pictures inside the JSON) still opens, alone or in a zip', async () => {
  const kit = kitWithPictures();
  const json = new TextEncoder().encode(JSON.stringify(kit));
  assert.deepEqual(normalizeKit(kitFromProjectFiles([{ name: 'tiny.json', data: json }]).kit), kit);
  const zipped = await readZip(makeZip([{ name: 'tiny.json', data: json }]));
  assert.deepEqual(normalizeKit(kitFromProjectFiles(zipped).kit), kit);
});

test('a picture path cannot reach outside the project folder', async () => {
  const kit = kitWithPictures();
  const files = await readZip(projectZip(kit).data);
  const j = files.find((f) => f.name.endsWith('kit.json'));
  const saved = JSON.parse(new TextDecoder().decode(j.data));
  saved.images['img-front'].file = '../secret.png';
  j.data = new TextEncoder().encode(JSON.stringify(saved));
  files.push({ name: 'secret.png', data: bytes(PNG_B64) });
  const { kit: raw, missing } = kitFromProjectFiles(files);
  assert.deepEqual(missing, ['../secret.png']);
  assert.equal(normalizeKit(raw).images['img-front'], undefined);
});

test('no kit in the files: a clear error', async () => {
  assert.throws(() => kitFromProjectFiles([{ name: 'photo.png', data: bytes(PNG_B64) }]), /no mimimaker kit/i);
  await assert.rejects(readZip(new Uint8Array([1, 2, 3, 4])), /not a zip/i);
});

/** A zip like the ones Windows, macOS and Linux make: every entry deflated. */
function deflatedZip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const comp = deflateRawSync(f.data);
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(f.data.length, 22); local.writeUInt16LE(name.length, 26);
    parts.push(local, name, comp);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(0x0800, 8); cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(f.data.length, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += 30 + name.length + comp.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cdBuf, end]));
}
function crc32(b) {
  let c = ~0;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
  return ~c >>> 0;
}

test('a picture keeps its name through export and open', async () => {
  const kit = kitWithPictures();
  const opened = normalizeKit(kitFromProjectFiles(await readZip(projectZip(kit).data)).kit);
  assert.equal(opened.images['img-front'].name, "Grandma's cat");
});

test('a folder or zip without kit.json does not open some other JSON as a blank room', async () => {
  const json = (o) => new TextEncoder().encode(JSON.stringify(o));
  assert.throws(() => kitFromProjectFiles([
    { name: 'app/package.json', data: json({ name: 'app', version: '1.0.0' }) },
    { name: 'app/tsconfig.json', data: json({ compilerOptions: {} }) },
  ]), /no mimimaker kit/i);
  // a kit saved under another name still opens when it looks like a kit
  const kit = kitWithPictures();
  const found = kitFromProjectFiles([
    { name: 'stuff/package.json', data: json({ name: 'x' }) },
    { name: 'stuff/my-room.json', data: json(kit) },
  ]);
  assert.equal(found.kit.name, 'Tiny Café');
});

test('pictures go back into a gallery file only when it is the gallery format', async () => {
  const kit = kitWithPictures();
  const files = await readZip(projectZip(kit).data);
  const j = files.find((f) => f.name.endsWith('kit.json'));
  const inner = JSON.parse(new TextDecoder().decode(j.data));
  j.data = new TextEncoder().encode(JSON.stringify({ format: 'mimimaker-kit', version: 1, meta: {}, kit: inner }));
  const { kit: raw, missing } = kitFromProjectFiles(files);
  assert.deepEqual(missing, []);
  assert.match(raw.kit.images['img-front'].src, /^data:image\/png/);
  // some other wrapper is not unwrapped: its pictures are its own business
  j.data = new TextEncoder().encode(JSON.stringify({ format: 'other', kit: inner, room: {} }));
  const other = kitFromProjectFiles(files).kit;
  assert.equal(other.kit.images['img-front'].src, undefined);
});
