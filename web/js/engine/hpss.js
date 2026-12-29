// Takes most of the drums out of a song ("harmonic/percussive separation"): notes and voices stay put
// from one moment to the next, drum hits are short bursts across many pitches.
import { fft, hann } from './fft.js';

const SIZE = 2048;
const HOP = SIZE / 2;

// Median of each value's neighbourhood, kept in a small sorted list as it slides along.
function median(values, out, radius) {
  const sorted = new Float32Array(radius * 2 + 1);
  let size = 0;
  const insert = (v) => {
    let i = size++;
    while (i > 0 && sorted[i - 1] > v) { sorted[i] = sorted[i - 1]; i--; }
    sorted[i] = v;
  };
  const remove = (v) => {
    let i = 0;
    while (sorted[i] !== v) i++;
    for (; i < size - 1; i++) sorted[i] = sorted[i + 1];
    size--;
  };
  for (let i = 0; i <= radius && i < values.length; i++) insert(values[i]);
  for (let i = 0; i < values.length; i++) {
    out[i] = sorted[size >> 1];
    if (i - radius >= 0) remove(values[i - radius]);
    if (i + radius + 1 < values.length) insert(values[i + radius + 1]);
  }
}

/** Returns copies of the two channels with the drums turned down. */
export function removeDrums([left, right]) {
  const length = left.length;
  const frames = Math.ceil(length / HOP) + 1;
  const bins = SIZE / 2 + 1;
  const window = hann(SIZE).map(Math.sqrt);
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  // Both channels go through one transform: left as the real part, right as the imaginary part.
  const transform = (frame) => {
    const start = (frame - 1) * HOP;
    for (let i = 0; i < SIZE; i++) {
      re[i] = (left[start + i] || 0) * window[i];
      im[i] = (right[start + i] || 0) * window[i];
    }
    fft(re, im);
  };

  const loudness = new Float32Array(frames * bins);
  for (let f = 0; f < frames; f++) {
    transform(f);
    for (let k = 0; k < bins; k++) {
      const m = (SIZE - k) % SIZE;
      loudness[f * bins + k] = Math.hypot(re[k], im[k]) + Math.hypot(re[m], im[m]);
    }
  }
  // Steady over time = notes; spread across pitches = drums.
  const steady = new Float32Array(frames * bins);
  const spread = new Float32Array(frames * bins);
  const line = new Float32Array(frames);
  const smooth = new Float32Array(frames);
  for (let k = 0; k < bins; k++) {
    for (let f = 0; f < frames; f++) line[f] = loudness[f * bins + k];
    median(line, smooth, 4);
    for (let f = 0; f < frames; f++) steady[f * bins + k] = smooth[f];
  }
  for (let f = 0; f < frames; f++) {
    median(loudness.subarray(f * bins, (f + 1) * bins), spread.subarray(f * bins, (f + 1) * bins), 8);
  }

  const outL = new Float32Array(length);
  const outR = new Float32Array(length);
  for (let f = 0; f < frames; f++) {
    transform(f);
    for (let k = 0; k < SIZE; k++) {
      const at = f * bins + (k < bins ? k : SIZE - k);
      const s = steady[at] ** 2;
      const keep = 0.08 + 0.92 * (s / (s + spread[at] ** 2 + 1e-12));
      re[k] *= keep;
      im[k] *= -keep;
    }
    fft(re, im); // with the flipped sign above, this is the inverse transform
    const start = (f - 1) * HOP;
    for (let i = 0; i < SIZE; i++) {
      const n = start + i;
      if (n < 0 || n >= length) continue;
      outL[n] += (re[i] / SIZE) * window[i];
      outR[n] -= (im[i] / SIZE) * window[i];
    }
  }
  return [outL, outR];
}
