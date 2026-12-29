// Runs the remix engine off the main thread so the page stays smooth.
import { remix } from './engine/remix.js';

self.onmessage = ({ data }) => {
  try {
    const result = remix(data.song, data.style, data.settings, (value, text) => self.postMessage({ type: 'progress', value, text }));
    self.postMessage({ type: 'done', result }, result.channels.map((c) => c.buffer));
  } catch (err) {
    console.error(err);
    // A programming error (rather than a problem with the song): say where, so it can be tracked down.
    const bug = err instanceof TypeError || err instanceof ReferenceError;
    const where = String(err.stack).match(/([\w-]+\.js:\d+)/)?.[1] ?? 'unknown';
    const message = bug
      ? `Something went wrong while remixing. Refresh the page (Ctrl+F5) and try again. (${err.message}, ${where})`
      : err.message;
    self.postMessage({ type: 'error', message });
  }
};
