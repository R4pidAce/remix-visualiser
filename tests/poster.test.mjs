import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSongArticle, rank, songNames } from '../web/js/covers.js';
import { paletteOf, sameArtwork, shapeOf } from '../web/js/poster.js';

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

test('the artist and song come from the file name before the file’s tags', () => {
  const tags = { artist: 'Music Lyrics channel', title: 'Black or White (Lyrics)' };
  assert.deepEqual(songNames('Michael Jackson – Black or White', tags), { artist: 'Michael Jackson', song: 'Black or White' });
  assert.deepEqual(songNames('track07', { artist: 'Toto', title: 'Africa' }), { artist: 'Toto', song: 'Africa' });
  assert.deepEqual(songNames('Jay-Z'), { artist: '', song: 'Jay-Z' });
});

test('the song’s single and studio album are preferred as cover art', () => {
  const group = (id, title, type, extra = {}) => ({ id, title, 'primary-type': type, ...extra });
  const singles = [group('remix', 'Africa (Remix)', 'Single', { score: 95 }), group('single', 'Africa', 'Single', { score: 100 })];
  const recordings = [{ score: 100, releases: [
    { 'release-group': group('album', 'Toto IV', 'Album') },
    { 'release-group': group('hits', 'Greatest Hits', 'Album', { 'secondary-types': ['Compilation'] }) },
  ] }];
  assert.deepEqual(rank('Africa', singles, recordings).map((g) => g.id), ['single', 'album', 'remix']);
});

test('only the article about that song by that artist gives a cover', () => {
  const names = { artist: 'The Boomtown Rats', song: "I Don't Like Mondays" };
  assert.ok(isSongArticle({ title: "I Don't Like Mondays", description: '1979 single by the Boomtown Rats' }, names));
  assert.ok(!isSongArticle({ title: 'The Boomtown Rats', description: 'Irish rock band' }, names));
  const africa = { artist: 'Toto', song: 'Africa' };
  assert.ok(isSongArticle({ title: 'Africa (song)', description: '1982 single by Toto' }, africa));
  assert.ok(!isSongArticle({ title: 'Africa', description: 'Continent' }, africa));
});

test('a sharper or brighter copy counts as the same artwork, a different cover does not', () => {
  const art = (fn) => new Uint8ClampedArray(Array.from({ length: 256 }, (_, i) => fn(i % 16, i >> 4)).flatMap((v) => [v, v, v, 255]));
  const original = art((x, y) => (x > y ? 200 : 40));
  assert.ok(sameArtwork(original, art((x, y) => (x > y ? 225 : 80) + ((x * 7 + y) % 9))));
  assert.ok(!sameArtwork(original, art((x) => (x > 8 ? 200 : 40))));
});

test('poster colours are taken from the cover, or silver when it is black and white', () => {
  const picture = (...colours) => new Uint8ClampedArray(colours.flatMap((c) => Array.from({ length: 50 }, () => [...c, 255]).flat()));
  const [quiet, , , loud] = paletteOf(picture([120, 0, 0], [40, 90, 255]));
  assert.ok(quiet[1] > quiet[3] && loud[3] > loud[1], 'quiet should be the darker red, loud the lighter blue');
  for (const [, r, g, b] of paletteOf(picture([20, 20, 20], [230, 230, 230]))) assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 50);
});
