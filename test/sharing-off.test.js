// Sharing is on hold until it is planned properly: the header has no Share
// button and the File menu no Creator bundle or gallery submission. The code
// stays, hidden, so it can come back. Saving goes through File → Export
// project (.zip), and File → Open takes the zip, its unzipped folder or a .json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const tag = (id) => (html.match(new RegExp(`<[a-z]+[^>]*id="${id}"[^>]*>`)) || [''])[0];

test('the Share button, Creator bundle and gallery submission are hidden, not deleted', () => {
  for (const id of ['btn-share', 'btn-bundle', 'btn-submit']) {
    assert.ok(tag(id), `#${id} is still in the page`);
    assert.match(tag(id), /\shidden[\s>]/, `#${id} is hidden`);
  }
});

test('the File menu exports the project as a zip and opens a zip, a folder or a .json', () => {
  assert.match(html, /id="btn-save"[^>]*>[^<]*Export project/);
  assert.match(tag('file-open'), /accept="[^"]*\.zip/);
  assert.match(tag('file-open'), /accept="[^"]*\.json/);
  assert.match(tag('folder-open'), /webkitdirectory/);
  assert.match(html, /for="folder-open"[^>]*>[^<]*Open a folder/);
});

test('messages point to File → Export project, not the old Save as a file', () => {
  for (const f of ['../src/app.js', '../src/share.js']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /Save as a file/, f);
  }
});
