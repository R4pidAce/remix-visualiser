import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../web/js/engine/analyze.js';
import { arrange, findDrops } from '../web/js/engine/hardstyle.js';
import { readHarmony } from '../web/js/engine/harmony.js';
import { remix } from '../web/js/engine/remix.js';
import { timeStretch } from '../web/js/engine/stretch.js';
import { STYLES } from '../web/js/engine/styles.js';
import { makeSong } from './song.js';

const RATE = 44100;
// Settings that leave the song's own sound untouched.
const PLAIN = { speed: 1, drums: 0, bass: 0, reverb: 0, pump: 0, muffle: 0, crackle: false };

const nearest = (list, time) => list.reduce((best, v) => Math.min(best, Math.abs(v - time)), Infinity);

// How alike two signals are, from -1 to 1.
function likeness(a, b, from, to) {
  let ab = 0, aa = 0, bb = 0;
  for (let i = from; i < to; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return ab / Math.sqrt(aa * bb + 1e-12);
}

test('finds the tempo, beats and downbeat of a song', () => {
  for (const [bpm, lead] of [[75, 0.2], [92, 0.3], [124, 0.55], [150, 0.1]]) {
    const info = analyze(makeSong({ bpm, bars: 16, lead }).channels, RATE);
    const beat = 60 / bpm;
    assert.ok(Math.abs(info.bpm - bpm) < bpm * 0.004, `tempo ${info.bpm} for ${bpm}`);
    for (let k = 0; k < 60; k++) assert.ok(nearest(info.beats, lead + k * beat) < 0.04, `beat ${k} at ${bpm}`);
    const fromBar = (((info.beats[info.downbeat] - lead) % (4 * beat)) + 4 * beat) % (4 * beat);
    assert.ok(Math.min(fromBar, 4 * beat - fromBar) < 0.04, `downbeat ${info.beats[info.downbeat]} for ${lead}`);
  }
});

test('the beat follows the snare even when the bass plays between the beats', () => {
  const bpm = 115;
  const beat = 60 / bpm;
  const x = new Float32Array(Math.round(RATE * beat * 96));
  let seed = 9;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 1073741823) - 1;
  const add = (time, seconds, fn) => {
    const from = Math.round(time * RATE);
    for (let i = 0; i < seconds * RATE && from + i < x.length; i++) x[from + i] += fn(i / RATE);
  };
  for (let k = 0; k < 95; k++) {
    const time = 0.15 + k * beat;
    // Loud bass between the beats, a quiet hat on them, and a snare on beats 2 and 4.
    add(time + beat / 2, 0.22, (t) => Math.sin(2 * Math.PI * 65 * t) * Math.exp(-t * 12) * 0.8);
    add(time, 0.03, (t) => noise() * Math.exp(-t * 200) * 0.1);
    if (k % 2) add(time, 0.18, (t) => (noise() * 0.3 + Math.sin(2 * Math.PI * 220 * t) * 0.3) * Math.exp(-t * 25));
  }
  const info = analyze([x], RATE);
  const stray = info.beats.filter((t) => t > 0.1 && t < 0.15 + 94 * beat && Math.abs((t - 0.15) / beat - Math.round((t - 0.15) / beat)) * beat > 0.03);
  assert.equal(stray.length, 0, `${stray.length} of ${info.beats.length} beats are off the beat`);
  assert.equal((Math.round((info.beats[info.downbeat] - 0.15) / beat) + 400) % 2, 0, 'claps would miss the snare');
});

test('follows a song whose tempo drifts', () => {
  const song = makeSong({ bpm: 116, endBpm: 124, bars: 32, lead: 0.2 });
  const info = analyze(song.channels, RATE);
  const off = song.beats.filter((t) => nearest(info.beats, t) > 0.04);
  assert.equal(off.length, 0, `${off.length} of ${song.beats.length} beats missed`);
});

test('time-stretching changes length but not pitch', () => {
  const tone = new Float32Array(RATE * 2).map((_, i) => Math.sin((2 * Math.PI * 440 * i) / RATE) * 0.5);
  const [out] = timeStretch([tone], 1.25);
  assert.equal(out.length, Math.floor(tone.length / 1.25));
  let crossings = 0;
  for (let i = 1; i < out.length; i++) if (out[i - 1] < 0 && out[i] >= 0) crossings++;
  assert.ok(Math.abs(crossings / (out.length / RATE) - 440) < 4);
});

test('a speed change keeps every hit single and on time', () => {
  const song = makeSong({ bpm: 100, bars: 16, lead: 0.25 });
  // A sharp click on each beat makes the hits easy to find again afterwards.
  for (const t of song.beats) {
    const at = Math.round(t * RATE);
    for (const x of song.channels) for (let i = 0; i < 60; i++) x[at + i] += i % 2 ? -1.5 : 1.5;
  }
  const hits = analyze(song.channels, RATE).hits.map((t) => Math.round(t * RATE));
  for (const speed of [0.7, 0.8, 0.92, 1.1, 1.25, 1.4]) {
    const [out] = timeStretch(song.channels, speed, hits);
    const found = [];
    for (let i = 2; i < out.length; i++) {
      const sharp = Math.abs(out[i] - 2 * out[i - 1] + out[i - 2]) > 3;
      if (sharp && (!found.length || i - found.at(-1) > RATE * 0.02)) found.push(i);
    }
    assert.equal(found.length, song.beats.length, `hits heard at speed ${speed}`);
    found.forEach((at, k) => {
      const late = (at / RATE - song.beats[k] / speed) * 1000;
      assert.ok(Math.abs(late) < 6, `beat ${k} is ${late.toFixed(1)} ms off at speed ${speed}`);
    });
  }
});

test('reads the song’s own tempo, and puts kicks where its drums hit', () => {
  // Kicks on beat 1 and halfway through beat 3 only.
  const song = makeSong({ bpm: 104, bars: 24, lead: 0.3, kickBeats: [0, 2.5] });
  const out = remix(song);
  assert.ok(Math.abs(out.originalBpm - 104) < 0.5, `tempo ${out.originalBpm}`);
  assert.equal(out.followed, true);
  assert.equal(out.settings.speed, 1);
  assert.ok(Math.abs(out.bpm - out.originalBpm) < 1e-9);
  const near = (list, t) => nearest(list, t) < 0.03;
  const stray = out.kickTimes.filter((t) => !near(song.kicks, t));
  const missed = song.kicks.filter((t) => !near(out.kickTimes, t));
  assert.ok(out.kickTimes.length > 30, `${out.kickTimes.length} kicks added`);
  assert.ok(stray.length <= 2, `${stray.length} added kicks where the song has none`);
  assert.ok(missed.length <= 3, `${missed.length} of the song's kicks not followed`);
});

test('a quick song without steady drums gets an even, half-time beat', () => {
  const song = makeSong({ bpm: 146, bars: 32, lead: 0.2, kickBeats: [] });
  const out = remix(song, 'club');
  // Counting it at 73 or at 146 are both fair; either way the kicks should land every other beat of 146.
  assert.ok([73, 146].some((bpm) => Math.abs(out.originalBpm - bpm) < 1), `tempo ${out.originalBpm}`);
  assert.equal(out.followed, false);
  const gaps = out.kickTimes.slice(1).map((t, i) => t - out.kickTimes[i]);
  const even = gaps.filter((g) => Math.abs(g - 120 / 146) < 0.04).length;
  assert.ok(even > gaps.length * 0.95, `${even} of ${gaps.length} kicks evenly half-time`);
  assert.equal(remix(song, 'club', { drumSpeed: 'double' }).drumSpeed, 'double');
});

test('the song plays through once in its original order', () => {
  const song = makeSong({ bpm: 118, bars: 32 });
  const out = remix(song, 'club', PLAIN);
  const input = song.channels[0];
  assert.ok(Math.abs(out.duration - input.length / RATE) < 0.2);
  // Every five-second stretch is still the same music at the same moment.
  for (let from = 0; from + RATE * 5 < input.length - RATE; from += RATE * 5) {
    assert.ok(likeness(input, out.channels[0], from, from + RATE * 5) > 0.97, `changed at ${from / RATE}s`);
  }
});

test('every style keeps the whole song and never clips', () => {
  const song = makeSong({ bpm: 118, bars: 32 });
  const length = song.channels[0].length / RATE;
  for (const id of Object.keys(STYLES)) {
    const out = remix(song, id);
    assert.equal(out.style, id);
    let peak = 0;
    let bad = 0;
    for (const x of out.channels) {
      for (const v of x) {
        if (!Number.isFinite(v)) bad++;
        peak = Math.max(peak, Math.abs(v));
      }
    }
    assert.equal(bad, 0);
    assert.ok(peak > 0.3 && peak <= 0.9, `${id} peak ${peak}`);
    const tail = out.duration - length / out.settings.speed;
    assert.ok(tail > -0.1 && tail < 2.1, `${id} is ${out.duration}s`);
  }
});

test('hardstyle puts a kick on every beat of its drops at close to 150 BPM', () => {
  for (const [bpm, expected, drumSpeed] of [[118, 150, 'normal'], [146, 150, 'normal'], [76, 152, 'double']]) {
    const out = remix(makeSong({ bpm, bars: 24, lead: 0.2 }), 'hardstyle');
    assert.equal(out.drumSpeed, drumSpeed);
    assert.equal(out.settings.keepPitch, false);
    const times = [...out.kickTimes].sort((a, b) => a - b);
    // The long gaps are the breakdowns.
    const gaps = times.slice(1).map((t, i) => t - times[i]).filter((g) => g < 1);
    const even = gaps.filter((g) => Math.abs(g - 60 / expected) < 0.012).length;
    assert.ok(gaps.length > 30 && even > gaps.length * 0.95, `${even} of ${gaps.length} kicks at ${expected} for a ${bpm} BPM song`);
    assert.ok(out.sections.some((s) => s.loud) && !out.sections[0].loud, 'it should open with a breakdown, then drop');
  }
  // A song too slow to reach it without sounding silly is only sped up so far.
  assert.equal(STYLES.hardstyle.defaults(92).speed, 1.35);
});

test('hardstyle drops come in where the chorus does', () => {
  // A stand-in for each bar's tune: every verse is new, and the loud chorus comes back unchanged.
  const tune = (seed) => {
    let state = seed;
    return Float32Array.from({ length: 96 }, () => {
      state = (state * 48271) % 2147483647;
      return state / 2147483647 - 0.5;
    });
  };
  const chorus = (k) => (k >= 13 && k < 21) || (k >= 37 && k < 45);
  const bars = Array.from({ length: 56 }, (_, k) => ({ energy: chorus(k) ? 1 : 0.7 }));
  const shapes = bars.map((_, k) => tune(chorus(k) ? (k >= 37 ? k - 24 : k) : 100 + k));
  assert.deepEqual(findDrops(bars, shapes), [13, 37]);

  const plan = arrange(bars, shapes, bars.map(() => 'full'));
  const part = (from, to) => [...new Set(plan.slice(from, to))].join();
  assert.deepEqual([part(0, 9), part(9, 13), part(13, 21), part(21, 33), part(33, 37), part(37, 45), part(45, 56)],
    ['break', 'build', 'drop', 'break', 'build', 'drop', 'break']);
});

test('reads the key and chords of a song, so that synths play in tune', () => {
  // Bars of C, F, G and C chords, two beats to the second.
  const chords = [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67]];
  const x = new Float32Array(RATE * 8);
  for (let i = 0; i < x.length; i++) {
    for (const midi of chords[Math.floor(i / (RATE * 2))]) x[i] += 0.2 * Math.sin((2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) * i) / RATE);
  }
  const beats = Array.from({ length: 17 }, (_, i) => i * 0.5);
  const harmony = readHarmony(x, RATE, beats, [0, 4, 8, 12].map((beat) => ({ beat })));
  assert.deepEqual([harmony.key.tonic, harmony.key.mode], [0, 'major']);
  assert.deepEqual(harmony.chords.map((c) => c[0]), [0, 5, 7, 0]);
  assert.ok(Math.abs(harmony.tuning) < 0.05, `tuning ${harmony.tuning}`);
});

test('chosen settings replace the style’s own, and very short audio is refused', () => {
  const out = remix(makeSong({ bpm: 124, bars: 16 }), 'auto', { speed: 1.2, reverb: 0 });
  assert.equal(out.style, 'club');
  assert.equal(out.settings.speed, 1.2);
  assert.equal(out.settings.reverb, 0);
  assert.ok(Math.abs(out.bpm - 148.8) < 1);  assert.throws(() => remix({ channels: [new Float32Array(RATE)], sampleRate: RATE }), /too short/);
});
