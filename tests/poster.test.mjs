import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shapeOf } from '../web/js/poster.js';

const RATE = 8000;
const mean = (values) => values.reduce((s, v) => s + v, 0) / values.length;

test('the poster shows where a song is quiet, loud and bassy, even when the difference is small', () => {
  // Quiet high notes, then slightly louder high notes, then bass at that same louder level.
  const x = new Float32Array(RATE * 30).map((_, i) => {
    const part = Math.floor(i / (RATE * 10));
    return Math.sin((2 * Math.PI * (part === 2 ? 60 : 1500) * i) / RATE) * (part === 0 ? 0.4 : 0.5);
  });
  const { loud, bass } = shapeOf([x], RATE, 30);
  assert.ok(mean(loud.slice(0, 10)) < 0.1 && mean(loud.slice(10, 20)) > 0.9, 'loudness is not spread out');
  assert.ok(mean(bass.slice(0, 20)) < 0.1 && mean(bass.slice(21)) > 0.9, 'bass is not picked out');
});

test('a silent or completely even song still draws', () => {
  const { loud, bass } = shapeOf([new Float32Array(RATE)], RATE, 10);
  assert.ok([...loud, ...bass].every((v) => v === 0.5));
});
