// The "send from your phone" side of the app: shows the QR code and waits for the song.
import qrcode from '../vendor/qrcode.mjs';

const HEADERS = { 'x-remix': '1' };
const UNAVAILABLE = 'Sending from a phone works when the app is started with start.bat.';

export function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 6, margin: 12, scalable: true });
}

/**
 * Opens an upload link, then waits for the phone. Returns a function that cancels.
 * @param {{onLink: (url: string) => void, onFile: (file: File) => void, onError: (message: string) => void}} handlers
 */
export function receiveFromPhone({ onLink, onFile, onError }) {
  const controller = new AbortController();
  const { signal } = controller;
  let received = false;

  (async () => {
    const opened = await fetch('/api/phone', { method: 'POST', headers: HEADERS, signal });
    const link = await opened.json().catch(() => null);
    if (!opened.ok || !link?.url) throw new Error(link?.error || UNAVAILABLE);
    onLink(link.url);
    for (;;) {
      const res = await fetch(`/api/phone/song?k=${link.token}`, { headers: HEADERS, signal });
      if (res.status === 204) continue;
      if (res.status === 410) throw new Error('The code has expired. Go back and choose your phone again.');
      if (!res.ok) throw new Error(UNAVAILABLE);
      const name = decodeURIComponent(res.headers.get('x-file-name') || 'song');
      const data = await res.blob();
      signal.throwIfAborted();
      received = true;
      onFile(new File([data], name));
      return;
    }
  })().catch((err) => {
    if (!signal.aborted) onError(err instanceof TypeError ? 'The app has stopped. Start it again with start.bat.' : err.message);
  });

  return () => {
    controller.abort();
    if (!received) fetch('/api/phone', { method: 'DELETE', headers: HEADERS }).catch(() => {});
  };
}
