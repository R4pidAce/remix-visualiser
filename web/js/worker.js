// Runs the remix engine off the main thread so the page stays smooth.
import { remix } from './engine/remix.js';

self.onmessage = ({ data }) => {
  try {
    const result = remix(data.song, data.style, data.settings, (value, text) => self.postMessage({ type: 'progress', value, text }));
    self.postMessage({ type: 'done', result }, result.channels.map((c) => c.buffer));
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message });
  }
};
