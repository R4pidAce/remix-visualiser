// Works out the song's key and a chord for every bar, so added piano and bass play the right notes.
import { fft, hann } from './fft.js';

const SIZE = 8192;
// How often each step of a major and a minor scale tends to be heard (Krumhansl's key profiles).
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

// How much of each of the 12 notes (0 = C) sounds between two sample positions.
function chroma(x, sampleRate, start, end, window, re, im) {
  const out = new Float32Array(12);
  const size = new Float32Array(SIZE / 2);
  const low = Math.ceil((55 * SIZE) / sampleRate);
  const high = Math.floor((2000 * SIZE) / sampleRate);
  for (let pos = start; pos < end - SIZE / 4; pos += SIZE / 2) {
    for (let i = 0; i < SIZE; i++) {
      re[i] = (x[pos + i] || 0) * window[i];
      im[i] = 0;
    }
    fft(re, im);
    let loudest = 0;
    for (let k = low - 1; k <= high + 1; k++) {
      size[k] = Math.hypot(re[k], im[k]);
      loudest = Math.max(loudest, size[k]);
    }
    for (let k = low; k <= high; k++) {
      // Only clear peaks count, each at its exact pitch, so low notes don't smear into their neighbours.
      if (size[k] <= size[k - 1] || size[k] < size[k + 1] || size[k] < loudest * 0.04) continue;
      const lean = (0.5 * (size[k - 1] - size[k + 1])) / (size[k - 1] - 2 * size[k] + size[k + 1]);
      const note = ((Math.round(12 * Math.log2(((k + lean) * sampleRate) / SIZE / 440)) + 9) % 12 + 12) % 12;
      out[note] += Math.sqrt(size[k]);
    }
  }
  return out;
}

function findKey(total) {
  const mean = total.reduce((s, v) => s + v, 0) / 12;
  let best = { score: -Infinity };
  for (const [minor, profile] of [[false, MAJOR], [true, MINOR]]) {
    const average = profile.reduce((s, v) => s + v, 0) / 12;
    for (let root = 0; root < 12; root++) {
      let score = 0;
      let spread = 0;
      for (let i = 0; i < 12; i++) {
        const p = profile[i] - average;
        score += (total[(root + i) % 12] - mean) * p;
        spread += p * p;
      }
      score /= Math.sqrt(spread);
      if (score > best.score) best = { root, minor, score };
    }
  }
  return best;
}

// The chords that naturally belong to a key: they are preferred, so wrong notes are rare.
function chordsInKey({ root, minor }) {
  const home = minor ? (root + 3) % 12 : root; // the major key with the same notes
  const list = [[0, false], [2, true], [4, true], [5, false], [7, false], [9, true]]
    .map(([step, isMinor]) => `${(home + step) % 12}:${isMinor}`);
  if (minor) list.push(`${(root + 7) % 12}:false`);
  return new Set(list);
}

/** `bars` come from `analyze`; `timeOf(beat)` gives a beat's time in seconds in the signal `x`. */
export function findChords(x, sampleRate, bars, timeOf) {
  const window = hann(SIZE);
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  const notes = bars.map((bar) => chroma(x, sampleRate, Math.max(0, Math.floor(timeOf(bar.beat) * sampleRate)),
    Math.floor(timeOf(bar.beat + 4) * sampleRate), window, re, im));
  const total = new Float32Array(12);
  for (const c of notes) for (let i = 0; i < 12; i++) total[i] += c[i];
  const key = findKey(total);
  const inKey = chordsInKey(key);

  let previous = { root: key.root, minor: key.minor };
  const chords = notes.map((c, k) => {
    const sum = c.reduce((s, v) => s + v, 0);
    if (!sum) return previous;
    const score = ({ root, minor }) =>
      (c[root] + 0.9 * c[(root + (minor ? 3 : 4)) % 12] + 0.7 * c[(root + 7) % 12]) / sum +
      (inKey.has(`${root}:${minor}`) ? 0.05 : 0) + (bars[k].clear && bars[k].note === root ? 0.03 : 0);
    let best = previous;
    let bestScore = score(previous) + 0.012; // don't change chord over a hair's difference
    for (let root = 0; root < 12; root++) {
      for (const minor of [false, true]) {
        const s = score({ root, minor });
        if (s > bestScore) { best = { root, minor }; bestScore = s; }
      }
    }
    previous = best;
    return best;
  });
  return { key, chords };
}
