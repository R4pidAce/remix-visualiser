import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchLoudness, originalOf, samePlace } from '../web/js/compare.js';

const tone = (level) => new Float32Array(4410).map((_, i) => Math.sin(i / 10) * level);
const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('the original is compared at the remix’s loudness without clipping', () => {
  const [matched] = matchLoudness([tone(0.1)], [tone(0.4)]);
  assert.ok(Math.abs(rms(matched) - rms(tone(0.4))) < 1e-4);
  // A spiky original can't be turned up that far.
  const spiky = tone(0.1);
  spiky[5] = 0.7;
  assert.ok(peak(matchLoudness([spiky], [tone(0.9)])[0]) <= 0.981);
});

test('switching keeps the same moment of the song, whatever the remix’s speed', () => {
  assert.equal(samePlace(30, 1, 1.25), 24); // 30 s into the song is 24 s into a faster remix
  assert.equal(samePlace(24, 1.25, 1), 30);

  const song = { channels: [tone(0.2)], sampleRate: 100 };
  const track = {
    settings: { speed: 1.25 }, channels: [tone(0.2)], title: 't', originalBpm: 100, beats: [0, 0.48, 0.96],
    sections: [{ loud: true, start: 0, end: 40 }],
  };
  const original = originalOf(song, track);
  assert.deepEqual(original.beats.map((b) => +b.toFixed(2)), [0, 0.6, 1.2]);
  assert.equal(original.duration, 44.1);
  assert.equal(original.sections[0].end, 44.1);
  assert.equal(original.bpm, 100);
});
