// The app needs no CDN: three.js and the web fonts ship in vendor/ and load
// relative to the page, so a copy runs offline, from a subfolder, or on any
// static host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { THREE_URL, THREE_INTEGRITY, integrityFor } from '../src/render/three-loader.js';

const read = (f) => readFileSync(f, 'utf8');

test('index.html loads no stylesheet or script from another site', () => {
  const html = read('index.html');
  const refs = [...html.matchAll(/<(?:link|script)\b[^>]*\b(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.includes('vendor/fonts/fonts.css'), 'the fonts come from vendor/');
  assert.deepEqual(refs.filter((r) => /^(https?:)?\/\//.test(r)), []);
  assert.deepEqual(refs.filter((r) => r.startsWith('/')), [], 'no root-absolute paths, so a subfolder works');
});

test('three.js is the vendored file, relative to the page, and matches its pinned hash', () => {
  assert.equal(THREE_URL, 'vendor/three/three.min.js');
  const hash = createHash('sha512').update(readFileSync(THREE_URL)).digest('base64');
  assert.equal(`sha512-${hash}`, THREE_INTEGRITY);
});

test('the hash is checked over http(s) but not from file://, where browsers would block the file', () => {
  assert.equal(integrityFor(THREE_URL, 'https:'), THREE_INTEGRITY);
  assert.equal(integrityFor(THREE_URL, 'http:'), THREE_INTEGRITY);
  assert.equal(integrityFor(THREE_URL, 'file:'), '');
  assert.equal(integrityFor('other/three.js', 'https:'), '', 'a custom URL brings its own hash');
});

test('fonts.css covers the app fonts and every file it names exists', () => {
  const css = read('vendor/fonts/fonts.css');
  for (const family of ['Bricolage Grotesque', 'Figtree', 'IBM Plex Mono']) {
    assert.ok(css.includes(`font-family: '${family}'`), family);
    assert.ok(read('styles.css').includes(family), `styles.css uses ${family}`);
  }
  const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 3);
  for (const u of urls) {
    assert.doesNotMatch(u, /^(https?:)?\/\//, 'no remote font files');
    assert.ok(existsSync(join('vendor/fonts', u)), u);
  }
  assert.ok(existsSync('vendor/fonts/OFL.txt') && existsSync('vendor/three/LICENSE'), 'licences ship with the files');
});

test('the single-file build copies vendor/ next to the page', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mimi-offline-'));
  execFileSync(process.execPath, ['scripts/build-single.js', join(dir, 'index.html')], { stdio: 'pipe' });
  assert.match(read(join(dir, 'index.html')), /<link rel="stylesheet" href="vendor\/fonts\/fonts\.css">/);
  assert.doesNotMatch(read(join(dir, 'index.html')), /fonts\.googleapis|cdnjs/);
  assert.ok(existsSync(join(dir, 'vendor/three/three.min.js')));
  assert.ok(existsSync(join(dir, 'vendor/fonts/fonts.css')));
});
