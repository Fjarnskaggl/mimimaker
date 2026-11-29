// The local dev server (`npm start`) serves the project folder and nothing
// else, survives a malformed URL, and only listens on this computer.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import net from 'node:net';

const SERVE = fileURLToPath(new URL('../scripts/serve.js', import.meta.url));
let dir, child, port, out = '';

const freePort = () => new Promise((res, rej) => {
  const s = net.createServer().on('error', rej).listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
/** A raw GET, so the path reaches the server exactly as written. */
const get = (path, host = '127.0.0.1') => new Promise((res, rej) => {
  const req = http.request({ host, port, path, method: 'GET', timeout: 2000 }, (r) => {
    let body = '';
    r.on('data', (c) => { body += c; });
    r.on('end', () => res({ status: r.statusCode, body }));
  });
  req.on('error', rej).on('timeout', () => req.destroy(new Error('timeout')));
  req.end();
});

before(async () => {
  // a copy of the server in its own folder, with a "secret" folder beside it
  // whose name starts with the site folder's name
  dir = mkdtempSync(join(tmpdir(), 'serve-test-'));
  mkdirSync(join(dir, 'site', 'scripts'), { recursive: true });
  mkdirSync(join(dir, 'site-secret'));
  copyFileSync(SERVE, join(dir, 'site', 'scripts', 'serve.js'));
  writeFileSync(join(dir, 'site', 'package.json'), '{"type":"module"}');
  writeFileSync(join(dir, 'site', 'index.html'), '<p>home</p>');
  writeFileSync(join(dir, 'site-secret', 'key.txt'), 'SECRET');
  port = await freePort();
  child = spawn(process.execPath, [join(dir, 'site', 'scripts', 'serve.js')], { env: { ...process.env, PORT: String(port), HOST: '' }, stdio: ['ignore', 'pipe', 'ignore'] });
  child.stdout.on('data', (c) => { out += c; });
  for (let i = 0; i < 100; i++) {
    try { await get('/'); return; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  throw new Error('dev server did not start');
});
after(() => { child?.kill(); if (dir) rmSync(dir, { recursive: true, force: true }); });

test('serves the project folder', async () => {
  assert.deepEqual(await get('/'), { status: 200, body: '<p>home</p>' });
  assert.equal((await get('/index.html')).status, 200);
  assert.equal((await get('/nope.js')).status, 404);
});

test('never serves a folder beside the project, even one whose name starts the same', async () => {
  for (const path of ['/..%2Fsite-secret%2Fkey.txt', '/%2E%2E%2Fsite-secret%2Fkey.txt', '/..%5Csite-secret%5Ckey.txt', '/%2e%2e/site-secret/key.txt']) {
    const r = await get(path);
    assert.notEqual(r.status, 200, path);
    assert.doesNotMatch(r.body, /SECRET/, path);
  }
});

test('a malformed URL gets a 400, and the server keeps running', async () => {
  assert.equal((await get('/%E0%A4%A')).status, 400);
  assert.equal((await get('/%')).status, 400);
  assert.equal((await get('/')).status, 200, 'still up');
});

test('listens on this computer only (127.0.0.1, not every address)', async (t) => {
  // the server says where it really listens (server.address())
  for (let i = 0; i < 40 && !/listening on/.test(out); i++) await new Promise((r) => setTimeout(r, 25));
  assert.match(out, /listening on 127\.0\.0\.1:\d+/, out);
  // a server listening on every address also answers on IPv6 loopback (::1);
  // one bound to 127.0.0.1 doesn't, so ::1 tells the two apart wherever IPv6 is on
  const v6 = await new Promise((res) => {
    const probe = net.createServer().once('error', () => res(false)).listen(0, '::1', () => probe.close(() => res(true)));
  });
  if (!v6) { t.skip('no IPv6 loopback here'); return; }
  await assert.rejects(get('/', '::1'), 'not listening on every address');
  const lan = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal);
  if (lan) await assert.rejects(get('/', lan.address), 'not reachable from the local network');
});
