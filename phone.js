// "Send from your phone": a temporary upload page on your Wi-Fi network that hands one song to the app.
// It only runs while the app is showing the QR code, and only accepts the secret key inside that code.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';

const MAX_BYTES = 150 * 1024 * 1024;
const IDLE_MS = 10 * 60 * 1000;
const page = readFileSync(new URL('./phone.html', import.meta.url));
const VIRTUAL = /vethernet|virtual|vmware|hyper-v|wsl|loopback|tailscale|zerotier|vpn|tap|docker/i;

/** This computer's addresses on the local network, most likely Wi-Fi/Ethernet one first. */
export function lanAddresses(interfaces = networkInterfaces()) {
  const rank = ({ name, address }) =>
    (VIRTUAL.test(name) ? 8 : 0) + (/^169\.254\./.test(address) ? 16 : 0) +
    (/wi-?fi|wlan|ethernet|^en|^eth/i.test(name) ? 0 : 2) + (/^192\.168\./.test(address) ? 0 : 1);
  return Object.entries(interfaces)
    .flatMap(([name, list]) => list.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, address: a.address })))
    .sort((a, b) => rank(a) - rank(b))
    .map((a) => a.address);
}

let session = null;

export function closeInbox() {
  if (!session) return;
  clearTimeout(session.timer);
  session.server.close();
  session.server.closeAllConnections();
  session.waiting?.();
  session = null;
}

function received(current, file) {
  current.file = file;
  current.waiting?.();
}

function handle(current, req, res) {
  const url = new URL(req.url, 'http://phone');
  if (url.searchParams.get('k') !== current.token) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('This link has expired. Scan the new code.');
    return;
  }
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(page);
    return;
  }
  if (req.method !== 'POST' || url.pathname !== '/upload') {
    res.writeHead(404).end();
    return;
  }
  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size <= MAX_BYTES) chunks.push(chunk);
  });
  req.on('end', () => {
    if (size === 0 || size > MAX_BYTES) {
      res.writeHead(413).end();
      return;
    }
    res.writeHead(200).end('ok');
    received(current, { name: url.searchParams.get('name') || 'song.mp3', data: Buffer.concat(chunks) });
  });
}

/** Opens the upload page and resolves with the link for the QR code. */
export function openInbox({ port = 8310, host = lanAddresses()[0] } = {}) {
  closeInbox();
  if (!host) return Promise.reject(new Error('This computer is not connected to a network. Connect to Wi-Fi and try again.'));
  const current = { token: randomBytes(12).toString('hex'), file: null, waiting: null };
  current.server = createServer((req, res) => handle(current, req, res));
  session = current;
  return new Promise((resolve, reject) => {
    let next = port;
    current.server.on('error', (err) => {
      if (err.code === 'EADDRINUSE' && next < port + 20) current.server.listen(++next, '0.0.0.0');
      else reject(err);
    });
    current.server.on('listening', () => {
      current.timer = setTimeout(closeInbox, IDLE_MS);
      resolve({ token: current.token, url: `http://${host}:${current.server.address().port}/?k=${current.token}` });
    });
    current.server.listen(next, '0.0.0.0');
  });
}

/**
 * Waits for the phone's song. Resolves with the file, `null` if nothing has arrived yet,
 * or `undefined` if this upload session is over.
 */
export function takeSong(token, waitMs = 20000) {
  const current = session;
  if (!current || current.token !== token) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let timer = null;
    const finish = () => {
      clearTimeout(timer);
      current.waiting = null;
      if (current.file) {
        const file = current.file;
        current.file = null;
        resolve(file);
        if (session === current) closeInbox();
      } else {
        resolve(session === current ? null : undefined);
      }
    };
    if (current.file) return finish();
    current.waiting?.();
    current.waiting = finish;
    timer = setTimeout(finish, waitMs);
  });
}
