// Reads the song's harmony: its key, a chord for each bar and the main note of each half beat, so
// that added synths play in tune with it. Pitches are classes from 0 (C) to 11 (B).
import { fft, hann } from './fft.js';

// How strongly each step of the scale is felt in major and minor keys (Krumhansl and Kessler).
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

// The notes (as exact semitone numbers above C) sounding between two samples, with their strengths.
// Only peaks in the spectrum are notes; the rest is drums and noise.
function peakReader(x, sampleRate, size) {
  const win = hann(size);
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  const level = new Float32Array(size / 2);
  return (start, end, low, high, found) => {
    const from = Math.max(0, start);
    for (let pos = from; pos === from || pos + size / 2 < end; pos += size) {
      for (let i = 0; i < size; i++) {
        re[i] = (x[pos + i] || 0) * win[i];
        im[i] = 0;
      }
      fft(re, im);
      const first = Math.max(2, Math.floor((low * size) / sampleRate));
      const last = Math.ceil((high * size) / sampleRate);
      for (let k = first - 1; k <= last + 1; k++) level[k] = Math.hypot(re[k], im[k]);
      for (let k = first; k <= last; k++) {
        const [a, b, c] = [level[k - 1], level[k], level[k + 1]];
        if (b <= 0 || b < a || b < c) continue;
        // The true pitch usually lies between two of the analyser's steps.
        const between = a - 2 * b + c ? (0.5 * (a - c)) / (a - 2 * b + c) : 0;
        found(12 * Math.log2(((k + between) * sampleRate) / size / 440) + 9, b);
      }
    }
  };
}

const wrap = (note) => ((note % 12) + 12) % 12;

function findKey(chroma) {
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  let best = { score: -Infinity, tonic: 0, mode: 'minor' };
  for (const [mode, profile] of [['major', MAJOR], ['minor', MINOR]]) {
    for (let tonic = 0; tonic < 12; tonic++) {
      const turned = profile.map((_, i) => profile[wrap(i - tonic)]);
      const [a, b] = [mean(chroma), mean(turned)];
      let top = 0;
      let x = 0;
      let y = 0;
      for (let i = 0; i < 12; i++) {
        top += (chroma[i] - a) * (turned[i] - b);
        x += (chroma[i] - a) ** 2;
        y += (turned[i] - b) ** 2;
      }
      const score = top / Math.sqrt(x * y || 1);
      if (score > best.score) best = { score, tonic, mode };
    }
  }
  return best;
}

/**
 * @param {Float32Array} x the song in mono
 * @param {number[]} beats beat times in seconds
 * @param {{beat: number}[]} bars
 * @returns {{key: object, tuning: number, chords: number[][], melody: (number|null)[][]}}
 *   `tuning` is how far (in semitones) the recording sits from concert pitch. Each bar has a chord
 *   (root first; without a third when major or minor can't be told) and eight half-beat notes.
 */
export function readHarmony(x, sampleRate, beats, bars) {
  const sampleAt = (beat) => {
    const i = Math.min(beats.length - 2, Math.max(0, Math.floor(beat)));
    return Math.round((beats[i] + (beat - i) * (beats[i + 1] - beats[i])) * sampleRate);
  };
  const slow = peakReader(x, sampleRate, 8192);
  const heard = bars.map((bar) => {
    const notes = [];
    slow(sampleAt(bar.beat), sampleAt(bar.beat + 4), 100, 1500, (note, size) => notes.push([note, size]));
    return notes;
  });
  // The average distance of all the notes from the nearest semitone, taken round a circle.
  let sin = 0;
  let cos = 0;
  for (const notes of heard) {
    for (const [note, size] of notes) {
      sin += size * Math.sin(2 * Math.PI * note);
      cos += size * Math.cos(2 * Math.PI * note);
    }
  }
  const tuning = Math.atan2(sin, cos) / (2 * Math.PI);
  const pitchClass = (note) => wrap(Math.round(note - tuning));

  const spans = heard.map((notes) => {
    const chroma = new Float32Array(12);
    for (const [note, size] of notes) chroma[pitchClass(note)] += size;
    return chroma;
  });
  const whole = new Float32Array(12);
  for (const chroma of spans) chroma.forEach((v, i) => { whole[i] += v; });
  const key = findKey(whole);
  const scale = new Set(SCALES[key.mode].map((step) => (key.tonic + step) % 12));

  const chords = spans.map((chroma) => {
    const score = (root) => (chroma[root] * 1.5 + chroma[(root + 7) % 12] + Math.max(chroma[(root + 3) % 12], chroma[(root + 4) % 12]) * 0.6)
      * (scale.has(root) ? 1.1 : 1);
    let root = key.tonic;
    for (let n = 0; n < 12; n++) if (score(n) > score(root)) root = n;
    const minor = (root + 3) % 12;
    const major = (root + 4) % 12;
    const chord = [root, (root + 7) % 12];
    // A wrong third sounds sour, so only add it when the song clearly has one.
    if (chroma[major] > chroma[minor] * 1.4) chord.splice(1, 0, major);
    else if (chroma[minor] > chroma[major] * 1.4) chord.splice(1, 0, minor);
    return chord;
  });

  const quick = peakReader(x, sampleRate, 4096);
  let previous = null;
  const melody = bars.map((bar, k) => Array.from({ length: 8 }, (_, h) => {
    const chroma = new Float32Array(12);
    quick(sampleAt(bar.beat + h / 2), sampleAt(bar.beat + (h + 1) / 2), 250, 1200, (note, size) => { chroma[pitchClass(note)] += size; });
    // Notes of the chord and key, and the note just played, get the benefit of the doubt.
    const score = (n) => chroma[n] * (chords[k].includes(n) ? 1.35 : 1) * (scale.has(n) ? 1.2 : 1) * (n === previous ? 1.15 : 1);
    let note = chords[k][0];
    for (let n = 0; n < 12; n++) if (score(n) > score(note)) note = n;
    previous = chroma[note] > 0.5 ? note : null;
    return previous;
  }));
  return { key, tuning, chords, melody };
}
