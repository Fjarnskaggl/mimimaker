// The GitHub workflows: every action is pinned to a commit (a tag can be moved
// to other code; pages.yml can write the live site), and the deploy runs the
// browser tests too, so a push straight to main can't publish a broken app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../.github/workflows/', import.meta.url);
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
const read = (f) => readFileSync(new URL(f, dir), 'utf8');

test('every action is pinned to a full commit SHA, with its version in a comment', () => {
  assert.ok(files.length >= 2);
  for (const f of files) {
    const uses = [...read(f).matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)(.*)$/gm)];
    assert.ok(uses.length, `${f} uses actions`);
    for (const [, ref, rest] of uses) {
      assert.match(ref, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `${f}: ${ref} is pinned to a commit`);
      assert.match(rest, /#\s*v\d+\.\d+\.\d+/, `${f}: ${ref} says which version it is`);
    }
  }
});

test('the Pages deploy runs the unit and browser tests before it assembles the site', () => {
  const pages = read('pages.yml');
  const at = (s) => pages.indexOf(s);
  assert.ok(at('npm test') > 0, 'unit tests');
  assert.ok(at('npm run test:e2e') > 0, 'browser tests');
  assert.ok(at('npm run test:e2e') < at('Assemble site'), 'before the site is built');
  assert.match(pages, /node scripts\/build-single\.js _site\/index\.html/, 'the build, which copies vendor/ next to the page');
});
