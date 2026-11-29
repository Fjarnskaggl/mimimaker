// app.js split, part D: the Wiring, Make and Build screens, the Start dialog,
// share links and file downloads live in their own modules, which never
// import app.js back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

const MODULES = {
  'app/files.js': { exports: ['download', 'slug', 'inArtifact'] },
  'views/wiring.js': { exports: ['renderWiring'] },
  'views/build.js': { exports: ['renderBuild'] },
  'views/make.js': { exports: ['createMakeView'], has: ['renderCalibration', 'materialsPanel', 'renderMake', 'exportZip'] },
  'views/start.js': { exports: ['createStart'], has: ['freshRoom', 'replaceKit', 'buildStart', 'openStart'] },
  'app/share.js': { exports: ['createSharing'], has: ['shareLink', 'openSharedHash'] },
};

test('the screens, Start, share links and downloads have their own modules, none importing app.js', () => {
  for (const [file, { exports, has = [] }] of Object.entries(MODULES)) {
    const mod = src(file);
    for (const name of exports) assert.match(mod, new RegExp(`^export (async )?(function|const) ${name}\\b`, 'm'), `${file} exports ${name}`);
    for (const name of has) assert.match(mod, new RegExp(`(async )?function ${name}\\(`), `${name} is in ${file}`);
    assert.doesNotMatch(mod, /from '\.{1,2}\/(\.\.\/)?app\.js'/, `${file} doesn't import app.js`);
    assert.doesNotMatch(mod, /(^|[^\w.$])kit\s*=[^=]/m, `${file} never reassigns the app's kit (it calls setKit)`);
  }
});

test('app.js uses the modules instead of keeping its own copies', () => {
  const app = src('app.js');
  for (const name of ['renderWiring', 'renderCalibration', 'materialsPanel', 'renderMake', 'renderBuild', 'exportZip', 'shareLink', 'freshRoom', 'replaceKit', 'buildStart', 'openStart', 'openSharedHash', 'download']) {
    assert.doesNotMatch(app, new RegExp(`^(async )?function ${name}\\(`, 'm'), `app.js no longer defines ${name}`);
  }
  assert.doesNotMatch(app, /^const slug = /m);
  for (const m of ['./app/files.js', './views/wiring.js', './views/build.js', './views/make.js', './views/start.js', './app/share.js']) {
    assert.match(app, new RegExp(`from '${m.replace(/[.\/]/g, (c) => `\\${c}`)}'`), `app.js imports ${m}`);
  }
  assert.ok(app.split('\n').length < 560, `app.js is down to the state, update, header, drawer, stage and init (${app.split('\n').length} lines)`);
});

test('slug: a file-name-safe name for a kit', async () => {
  const { slug } = await import('../src/app/files.js');
  assert.equal(slug('Tiny Tea Room'), 'tiny-tea-room');
  assert.equal(slug('  Café & Co. #2!  '), 'caf-co-2');
  assert.equal(slug(''), 'kit');
  assert.equal(slug(undefined), 'kit');
  assert.equal(slug('***'), 'kit');
});
