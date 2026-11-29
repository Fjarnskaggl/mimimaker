// A share link is written by whoever sent it, so decoding one has limits: a
// link far longer than any kit, or one that inflates to far more than a kit
// (a "deflate bomb"), is refused without filling the tab's memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { encodeKit, decodeKit, MAX_LINK_CHARS, MAX_KIT_BYTES } from '../src/share.js';
import { defaultKit } from '../src/catalog.js';

const b64url = (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function deflateRaw(bytes) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw')));
  return new Uint8Array(await out.arrayBuffer());
}

test('limits leave plenty of room: every gallery kit and the default kit round-trip', async () => {
  const dir = new URL('../kits/', import.meta.url);
  const kits = [defaultKit(), ...readdirSync(dir).filter((f) => f.endsWith('.kit.json')).map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')).kit)];
  for (const kit of kits) {
    const link = await encodeKit(kit);
    assert.ok(link.length * 50 < MAX_LINK_CHARS, 'links are far under the limit');
    assert.ok(JSON.stringify(kit).length * 50 < MAX_KIT_BYTES, 'kits are far under the limit');
    assert.equal((await decodeKit(link)).name, kit.name);
  }
});

test('a deflate bomb is refused, and decoding stops early instead of inflating it all', async () => {
  const huge = new Uint8Array(64 * 1024 * 1024).fill(0x20); // 64 MB of spaces: a few dozen KB compressed
  const link = 'z' + b64url(await deflateRaw(huge));
  assert.ok(link.length < MAX_LINK_CHARS, 'small enough to look like a link');
  const t0 = performance.now();
  await assert.rejects(decodeKit(link), /too large/i);
  assert.ok(performance.now() - t0 < 2000, 'stops early');
});

test('a link longer than any kit could need is refused before decoding', async () => {
  await assert.rejects(decodeKit('j' + 'A'.repeat(MAX_LINK_CHARS)), /too large/i);
  await assert.rejects(decodeKit('z' + 'A'.repeat(MAX_LINK_CHARS)), /too large/i);
});

test('a plain-JSON link over the kit limit is refused', async () => {
  const big = new TextEncoder().encode(JSON.stringify({ name: 'x'.repeat(MAX_KIT_BYTES) }));
  await assert.rejects(decodeKit('j' + b64url(big)), /too large/i);
});
