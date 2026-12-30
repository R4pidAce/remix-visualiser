// Finds tempo, beat grid, bar loudness and the bass note of each bar.
import { fft, hann } from './fft.js';

const FRAME = 1024;
const HOP = 512;
// Where a hit sits within the frame that first notices it (measured against songs with known beats).
const HIT_AT = FRAME / 2;

const BANDS = 40;

export function mono(channels) {
  if (channels.length === 1) return channels[0];
  const [l, r] = channels;
  const out = new Float32Array(l.length);
  for (let i = 0; i < out.length; i++) out[i] = (l[i] + r[i]) * 0.5;
  return out;
}

/**
 * Onset strength per frame: how suddenly new energy appears (all pitches, and bass only).
 * Pitches are grouped the way hearing groups them, so hiss and cymbals don't drown out notes and drums.
 */
function onsets(x, sampleRate) {
  const frames = Math.max(1, Math.floor((x.length - FRAME) / HOP) + 1);
  const win = hann(FRAME);
  const re = new Float32Array(FRAME);
  const im = new Float32Array(FRAME);
  const mel = (hz) => 2595 * Math.log10(1 + hz / 700);
  const edges = Array.from({ length: BANDS + 2 }, (_, i) => {
    const hz = 700 * (10 ** ((mel(30) + (i / (BANDS + 1)) * (mel(11000) - mel(30))) / 2595) - 1);
    return Math.max(1, Math.round((hz * FRAME) / sampleRate));
  });
  const prev = new Float32Array(BANDS);
  const all = new Float32Array(frames);
  const low = new Float32Array(frames);
  const thump = new Float32Array(frames);
  const thumpBins = Math.ceil((150 * FRAME) / sampleRate);
  let bass = 0;
  // A snare is a drum "body" and a burst of hiss at the same moment.
  const snare = new Float32Array(frames);
  const bodyFrom = Math.floor((170 * FRAME) / sampleRate);
  const bodyTo = Math.ceil((400 * FRAME) / sampleRate);
  const hissFrom = Math.floor((1500 * FRAME) / sampleRate);
  const hissTo = Math.min(FRAME / 2, Math.ceil((9000 * FRAME) / sampleRate));
  const hissBefore = new Float32Array(FRAME / 2);
  let body = 0;
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < FRAME; i++) {
      re[i] = (x[f * HOP + i] || 0) * win[i];
      im[i] = 0;
    }
    fft(re, im);
    // How much low-end force is added: unlike `low`, faint clicks from other instruments barely register.
    let force = 0;
    for (let k = 1; k <= thumpBins; k++) force += re[k] * re[k] + im[k] * im[k];
    force = Math.sqrt(force);
    thump[f] = Math.max(0, force - bass);
    bass = force;
    let tone = 0;
    for (let k = bodyFrom; k <= bodyTo; k++) tone += Math.hypot(re[k], im[k]);
    let hiss = 0;
    for (let k = hissFrom; k < hissTo; k++) {
      // Gentle compression, so that the faint clicks of other instruments stay faint.
      const loudness = Math.log10(1 + Math.hypot(re[k], im[k]));
      hiss += Math.max(0, loudness - hissBefore[k]);
      hissBefore[k] = loudness;
    }
    snare[f] = Math.sqrt(Math.max(0, tone - body) * (hiss / (hissTo - hissFrom)));
    body = tone;
    for (let b = 0; b < BANDS; b++) {
      let power = 0;
      for (let k = edges[b]; k <= Math.max(edges[b], edges[b + 2] - 1); k++) power += re[k] * re[k] + im[k] * im[k];
      const loudness = Math.log10(1 + 100 * power);
      const rise = Math.max(0, loudness - prev[b]);
      prev[b] = loudness;
      all[f] += rise;
      if ((edges[b + 1] * sampleRate) / FRAME < 180) low[f] += rise;
    }
  }
  return { all: sharpen(all), low: sharpen(low), thump: sharpen(thump), snare: sharpen(snare) };
}

// Removes the slowly changing background so only the peaks remain.
function sharpen(env) {
  const radius = 40;
  const out = new Float32Array(env.length);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < radius && i < env.length; i++) { sum += env[i]; count++; }
  for (let i = 0; i < env.length; i++) {
    if (i + radius < env.length) { sum += env[i + radius]; count++; }
    if (i - radius - 1 >= 0) { sum -= env[i - radius - 1]; count--; }
    out[i] = Math.max(0, env[i] - sum / count);
  }
  return out;
}

const at = (env, pos) => {
  const i = Math.floor(pos);
  if (i < 0 || i + 1 >= env.length) return 0;
  return env[i] + (env[i + 1] - env[i]) * (pos - i);
};

/** Tempo from how regularly the onsets repeat, then fine-tuned by fitting a beat grid to the song. */
function tempo(env, fps) {
  let mean = 0;
  for (const v of env) mean += v / env.length;
  const repeats = new Float32Array(Math.ceil((fps * 60 * 4) / 65) + 2);
  for (let lag = 0; lag < repeats.length; lag++) {
    let s = 0;
    for (let i = 0; i + lag < env.length; i++) s += (env[i] - mean) * (env[i + lag] - mean);
    repeats[lag] = s / Math.max(1, env.length - lag);
  }
  // A real beat also repeats every two and four beats. The preference for mid tempos is deliberately
  // weak, so that it only settles near ties.
  let best = 0;
  let rough = 120;
  for (let bpm = 65; bpm <= 185; bpm += 0.5) {
    const lag = (fps * 60) / bpm;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 1.4) ** 2);
    const score = (at(repeats, lag) + at(repeats, 2 * lag) + at(repeats, 4 * lag)) * prior;
    if (score > best) { best = score; rough = bpm; }
  }
  if (!best) return { bpm: 120, phase: 0 };

  let fit = { score: -1, bpm: rough, phase: 0 };
  for (let step = -60; step <= 60; step++) {
    const bpm = rough * (1 + step * 0.0005);
    const period = (fps * 60) / bpm;
    for (let phase = 0; phase < period; phase += 0.5) {
      let s = 0;
      for (let p = phase; p < env.length; p += period) s += at(env, p);
      s /= (env.length - phase) / period;
      if (s > fit.score) fit = { score: s, bpm, phase };
    }
  }
  return fit;
}

// Strongest pitch class in the bass/low-mid range of one bar (0 = C).
function rootNote(x, sampleRate, start, end) {
  const size = 8192;
  const win = hann(size);
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  const chroma = new Float32Array(12);
  for (let pos = start; pos + size / 2 < end; pos += size) {
    for (let i = 0; i < size; i++) {
      re[i] = (x[pos + i] || 0) * win[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let k = Math.floor((45 * size) / sampleRate); k < (600 * size) / sampleRate; k++) {
      const freq = (k * sampleRate) / size;
      const pc = ((Math.round(12 * Math.log2(freq / 440)) + 9) % 12 + 12) % 12;
      chroma[pc] += Math.hypot(re[k], im[k]) * (freq < 250 ? 2 : 1);
    }
  }
  let note = 0;
  let total = 0;
  for (let i = 0; i < 12; i++) {
    total += chroma[i];
    if (chroma[i] > chroma[note]) note = i;
  }
  return { note, clear: total > 0 && chroma[note] > (total / 12) * 1.6 };
}

/** Follows the song's own beats, so added drums stay in time even if the tempo drifts a little. */
function trackBeats(env, period) {
  let mean = 0;
  for (const v of env) mean += v / env.length;
  let spread = 0;
  for (const v of env) spread += (v - mean) ** 2 / env.length;
  const scale = Math.sqrt(spread) || 1;

  // Dynamic programming: the best chain of loud moments that are about one beat apart.
  const score = new Float64Array(env.length);
  const back = new Int32Array(env.length).fill(-1);
  const near = Math.round(period / 2);
  const far = Math.round(period * 2);
  for (let t = 0; t < env.length; t++) {
    let best = 0;
    for (let d = near; d <= far && d <= t; d++) {
      const value = score[t - d] - 200 * Math.log(d / period) ** 2;
      if (value > best) { best = value; back[t] = t - d; }
    }
    score[t] = env[t] / scale + best;
  }
  let end = Math.max(0, env.length - far);
  for (let t = end; t < env.length; t++) if (score[t] > score[end]) end = t;
  const frames = [];
  for (let t = end; t >= 0; t = back[t]) frames.unshift(t);
  return frames;
}

// Fits a straight line through each beat's neighbours, removing jitter but keeping slow tempo changes.
function smooth(times) {
  return times.map((time, i) => {
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let j = Math.max(0, i - 8); j <= Math.min(times.length - 1, i + 8); j++) {
      const x = j - i;
      n++; sx += x; sy += times[j]; sxx += x * x; sxy += x * times[j];
    }
    const det = n * sxx - sx * sx;
    return det ? (sy * sxx - sx * sxy) / det : time;
  });
}

/**
 * The clearest hits (in seconds), strongest first choice, never closer than `gap`.
 * `minShare` also ignores hits much weaker than the song's strongest ones.
 */
function findHits(env, toTime, gap = 0.19, minShare = 0) {
  let mean = 0;
  for (const v of env) mean += v / env.length;
  let spread = 0;
  for (const v of env) spread += (v - mean) ** 2 / env.length;
  let floor = mean + Math.sqrt(spread);

  const peaks = [];
  for (let i = 1; i < env.length - 1; i++) {
    if (env[i] > floor && env[i] >= env[i - 1] && env[i] > env[i + 1]) peaks.push(i);
  }
  peaks.sort((a, b) => env[b] - env[a]);
  floor = Math.max(floor, (env[peaks[Math.floor(peaks.length * 0.05)]] || 0) * minShare);
  const chosen = [];
  for (const peak of peaks) {
    if (env[peak] < floor) break;
    const time = toTime(peak);
    if (chosen.every((t) => Math.abs(t - time) >= gap)) chosen.push(time);
  }
  return chosen.sort((a, b) => a - b);
}

// Scales an envelope so that its strong peaks are 1.
function levelled(env) {
  const top = Float32Array.from(env).sort()[Math.floor(env.length * 0.98)] || 1;
  return env.map((v) => Math.min(1, v / top));
}

/**
 * Most records keep a strict tempo. For those, one fixed grid is far more reliable than following the
 * beats one at a time, which can slip onto the off-beat for whole verses.
 * Returns the grid in frames (`period` and `phase`), or `null` if the song's tempo wanders.
 */
function steadyGrid(pulse, snare, fps, bpm) {
  // Allow a hit to be a frame early or late.
  const soft = pulse.map((v, i) => Math.max(v, 0.7 * (pulse[i - 1] || 0), 0.7 * (pulse[i + 1] || 0)));
  const mean = (env, period, phase, from, to) => {
    let sum = 0;
    let count = 0;
    for (let p = phase + Math.ceil((from - phase) / period) * period; p < to; p += period) {
      sum += at(env, p);
      count++;
    }
    return count ? sum / count : 0;
  };

  let best = { score: 0, period: (fps * 60) / bpm, phase: 0 };
  for (let step = -300; step <= 300; step++) {
    const period = (fps * 60) / (bpm * (1 + step * 0.00005));
    for (let phase = 0; phase < period; phase++) {
      const score = mean(soft, period, phase, 0, soft.length);
      if (score > best.score) best = { score, period, phase };
    }
  }

  // Steady means every stretch of the song lines up with the same grid (on the beat or half-way between).
  const { period, phase } = best;
  const window = Math.round(fps * 16);
  const half = period / 2;
  let checked = 0;
  let fitting = 0;
  for (let from = 0; from + window / 2 < soft.length; from += window) {
    let top = { score: 0, shift: 0 };
    for (let shift = -Math.floor(half / 2); shift < half / 2; shift++) {
      const score = mean(soft, half, phase + shift, from, from + window);
      if (score > top.score) top = { score, shift };
    }
    if (top.score < best.score * 0.2) continue; // too quiet to judge
    checked++;
    if (Math.abs(top.shift) / fps < 0.04) fitting++;
  }
  if (!checked || fitting < checked * 0.8) return null;

  // Which of the two is the beat? Bass lines and kicks are often syncopated, but a snare rarely sits in
  // the gaps. So switch if the other choice has a clearly better snare on every other beat (2 and 4).
  const current = backbeatOf(snare, period, phase);
  const other = backbeatOf(snare, period, phase + half);
  const swap = other.strength > current.strength * 1.1 && other.contrast > 1.15;
  return { period, phase: swap ? (phase + half) % period : phase };
}

// How strongly, and how alternately, the snare hits every other beat of a grid.
function backbeatOf(snare, period, start) {
  const sums = [0, 0];
  const counts = [0, 0];
  for (let k = 0, p = start % period; p < snare.length; k++, p += period) {
    let value = 0;
    for (let i = Math.round(p) - 2; i <= Math.round(p) + 2; i++) value = Math.max(value, snare[i] || 0);
    sums[k % 2] += value;
    counts[k % 2]++;
  }
  const [a, b] = [sums[0] / (counts[0] || 1), sums[1] / (counts[1] || 1)];
  return { strength: Math.max(a, b), contrast: Math.max(a, b) / (Math.min(a, b) || 1e-9) };
}

/** Reads the song: its own tempo, where its beats, bars and kicks are, and each bar's loudness and note. */
export function analyze(channels, sampleRate) {
  const x = mono(channels);
  const fps = sampleRate / HOP;
  const duration = x.length / sampleRate;
  const { all, low, thump, snare } = onsets(x, sampleRate);
  // Kicks mark the beat more reliably than hats (which often play between beats), so bass counts extra.
  const level = (env) => env.reduce((s, v) => s + v, 0) / env.length || 1;
  const [a, l] = [level(all), level(low)];
  const pulse = all.map((v, i) => v / a + (2 * low[i]) / l);

  // Some songs can be counted twice as fast or slow; keep the count in the range people tap along to.
  let { bpm } = tempo(pulse, fps);
  while (bpm < 70) bpm *= 2;
  while (bpm >= 165) bpm /= 2;

  // How strong the onsets are right around a moment in the song.
  const strength = (env, time) => {
    const frame = Math.round((time * sampleRate - HIT_AT) / HOP);
    let peak = 0;
    for (let f = Math.max(0, frame - 2); f <= Math.min(env.length - 1, frame + 2); f++) peak = Math.max(peak, env[f]);
    return peak;
  };

  const toTime = (frame) => (frame * HOP + HIT_AT) / sampleRate;
  const track = () => smooth(trackBeats(pulse, (fps * 60) / bpm).map(toTime));
  let beats = track();
  // A fast song can look half as fast. It really is fast if kicks also land halfway between those beats.
  if (bpm < 90 && beats.length > 2) {
    const kicksAt = (times) => times.reduce((sum, time) => sum + strength(low, time), 0) / times.length;
    const between = beats.slice(1).map((time, i) => (time + beats[i]) / 2);
    if (kicksAt(between) > 0.6 * kicksAt(beats)) {
      bpm *= 2;
      beats = track();
    }
  }
  if (!beats.length) beats.push(0);

  const backbeat = levelled(snare);
  const grid = steadyGrid(pulse, backbeat, fps, bpm);
  if (grid) {
    bpm = (fps * 60) / grid.period;
    beats = [];
    for (let p = grid.phase; toTime(p) < duration + 60 / bpm; p += grid.period) beats.push(toTime(p));
  }
  // Extend the beats to cover the whole song, including any quiet start and end.
  const gap = (from, to) => (to > from ? (beats[to] - beats[from]) / (to - from) : 60 / bpm);
  const opening = gap(0, Math.min(8, beats.length - 1));
  while (beats[0] - opening >= -0.03) beats.unshift(beats[0] - opening);
  const closing = gap(Math.max(0, beats.length - 9), beats.length - 1);
  while (beats[beats.length - 1] < duration) beats.push(beats[beats.length - 1] + closing);

  // Claps go on beats 2 and 4, so if the song's snare clearly favours every other beat, the bar starts
  // one beat before those.
  const snares = [0, 1].map((parity) => beats.reduce((sum, time, i) => sum + (i % 2 === parity ? strength(backbeat, time) : 0), 0));
  const allowed = (d) => snares[d % 2] <= snares[1 - (d % 2)] * 1.25;

  // The downbeat is usually the beat of the four with the most bass and new content.
  let downbeat = 0;
  let bestScore = -1;
  for (let d = 0; d < 4; d++) {
    if (!allowed(d)) continue;
    let s = 0;
    for (let i = d; i < beats.length; i += 4) s += strength(low, beats[i]) * 2 + strength(all, beats[i]);
    if (s > bestScore * 1.02) { bestScore = s; downbeat = d; }
  }

  // Bars start on every fourth beat; the first one may be a partial "pick-up" bar.
  const bars = [];
  for (let beat = downbeat ? downbeat - 4 : 0; beat < beats.length - 1; beat += 4) {
    const start = Math.floor(Math.max(0, beats[Math.max(0, beat)]) * sampleRate);
    const end = Math.min(x.length, Math.floor((beats[Math.min(beats.length - 1, beat + 4)]) * sampleRate));
    if (start >= x.length) break;
    let sum = 0;
    for (let n = start; n < end; n++) sum += x[n] * x[n];
    bars.push({ beat, energy: Math.sqrt(sum / Math.max(1, end - start)), ...rootNote(x, sampleRate, start, end) });
  }
  return { bpm, beats, downbeat, bars, duration, hits: findHits(pulse, toTime), kicks: findHits(thump, toTime, 0.12, 0.25) };
}
