// Zero-dependency static file server for local development: `npm start`.
// It serves this project folder only, and listens on this computer only
// (set HOST=0.0.0.0 to try the app from a phone on the same network).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const port = Number(process.env.PORT) || 5173;
const host = process.env.HOST || '127.0.0.1';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

/** The file a URL path names inside root, or null if it would leave root. */
function fileFor(pathname) {
  const path = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  const rel = relative(root, path);
  const outside = rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel);
  return rel && !outside ? join(root, rel) : null;
}

const server = createServer(async (req, res) => {
  let path;
  try {
    path = fileFor(decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  } catch {
    res.writeHead(400).end('bad request'); // a malformed %-escape
    return;
  }
  if (!path) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': `${types[extname(path)] || 'application/octet-stream'}; charset=utf-8` }).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
server.listen(port, host, () => {
  const a = server.address();
  console.log(`mimimaker running at http://localhost:${a.port} (listening on ${a.address}:${a.port})`);
});
