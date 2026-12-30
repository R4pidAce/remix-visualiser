// Tiny local web server: `node serve.js --open` starts the app and opens it in your browser.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { exec } from 'node:child_process';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeInbox, openInbox, takeSong } from './phone.js';

const root = join(dirname(fileURLToPath(import.meta.url)), 'web');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};

// The app's own calls for "send from your phone". The custom header and host check stop other
// websites open in your browser from opening the upload page behind your back.
async function phoneApi(req, res, url) {
  if (req.headers['x-remix'] !== '1' || !/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host || '')) {
    res.writeHead(403).end();
    return;
  }
  const json = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  if (url.pathname === '/api/phone' && req.method === 'POST') {
    try {
      json(200, await openInbox());
    } catch (err) {
      json(500, { error: err.message });
    }
  } else if (url.pathname === '/api/phone' && req.method === 'DELETE') {
    closeInbox();
    res.writeHead(204).end();
  } else if (url.pathname === '/api/phone/song' && req.method === 'GET') {
    const song = await takeSong(url.searchParams.get('k'));
    if (song === undefined) res.writeHead(410).end();
    else if (song === null) res.writeHead(204).end();
    else res.writeHead(200, { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(song.name) }).end(song.data);
  } else {
    res.writeHead(404).end();
  }
}

function handle(req, res) {
  let url;
  let path;
  try {
    url = new URL(req.url, 'http://localhost');
    path = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (path.startsWith('/api/')) {
    phoneApi(req, res, url);
    return;
  }
  const file = resolve(root, '.' + (path.endsWith('/') ? path + 'index.html' : path));
  try {
    if (!file.startsWith(root + sep) || !statSync(file).isFile()) throw new Error('not found');
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    return;
  }
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(res);
}

function listen(port) {
  const server = createServer(handle);
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && port < 8320) listen(port + 1);
    else throw err;
  });
  server.listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${port}/`;
    console.log(`Remix Visualiser is running at ${url}\nKeep this window open. Close it to stop.`);
    if (process.argv.includes('--open')) {
      const opener = process.platform === 'win32' ? 'start ""' : process.platform === 'darwin' ? 'open' : 'xdg-open';
      exec(`${opener} ${url}`);
    }
  });
}

listen(Number(process.env.PORT) || 8300);
