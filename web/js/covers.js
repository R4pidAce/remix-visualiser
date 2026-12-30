// Cover art for posters: from the song file itself, or looked up by name on Wikipedia and in the open
// MusicBrainz database with its Cover Art Archive. Only the artist and song name are ever sent.
import { ALL_FORMATS, BlobSource, Input } from 'mediabunny';

const SEARCH = 'https://musicbrainz.org/ws/2';
const ART = 'https://coverartarchive.org/release-group';
const MOST = 5;

/** Splits "Artist - Song". Falls back to the file's own tags, which video downloads often get wrong. */
export function songNames(name, tags = {}) {
  const parts = name.split(/\s+[-–—]\s+/);
  if (parts.length > 1) return { artist: parts[0].trim(), song: parts.slice(1).join(' - ').trim() };
  if (tags.artist && tags.title) return { artist: tags.artist, song: tags.title };
  return { artist: '', song: name };
}

/** The tags and embedded picture of a song file, if it has any. */
export async function readTags(file) {
  try {
    const tags = await new Input({ source: new BlobSource(file), formats: ALL_FORMATS }).getMetadataTags();
    const image = tags.images?.find((i) => i.kind === 'coverFront') ?? tags.images?.[0];
    return { artist: tags.artist, title: tags.title, cover: image ? new Blob([image.data], { type: image.mimeType }) : null };
  } catch {
    return { cover: null };
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Ignores case, accents and punctuation, so "I Don’t Like Mondays" matches "i don't like mondays".
const plain = (text) => text.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

async function ask(path, query, signal) {
  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted();
    const response = await fetch(`${SEARCH}/${path}?fmt=json&limit=15&query=${encodeURIComponent(query)}`, { signal });
    if (response.ok) return response.json();
    // The free database turns requests away when it's busy; it asks for about a second between tries.
    if (response.status !== 503 || attempt === 6) throw new Error('The cover database is busy. Tap Search to try again.');
    await wait(Math.min(4000, 1200 * attempt));
  }
}

/** Releases that could be the song's cover, the most likely first: its single, then its album. */
export function rank(song, singles, recordings) {
  const found = new Map();
  const add = (group, score) => {
    if (!group?.id || (found.get(group.id)?.score ?? -1) >= score) return;
    found.set(group.id, { id: group.id, title: group.title, type: group['primary-type'] || 'Release', score });
  };
  for (const group of singles) {
    if (group.score < 80) continue;
    add(group, (plain(group.title) === plain(song) ? 6 : 2) + (group['primary-type'] === 'Single' ? 2 : 0));
  }
  for (const recording of recordings) {
    if (recording.score < 90) continue;
    for (const release of recording.releases || []) {
      const group = release['release-group'];
      // Studio albums only: compilations and live records rarely show the song's own artwork.
      if (group?.['primary-type'] === 'Album' && !group['secondary-types']?.length) add(group, 7);
    }
  }
  return [...found.values()].sort((a, b) => b.score - a.score);
}

/** Wikipedia's article about the song usually shows its single cover: quick and dependable, but small. */
export function isSongArticle({ title = '', description = '' }, { artist, song }) {
  const by = plain(artist.replace(/^the\s+/i, ''));
  return plain(title.replace(/\s*\([^)]*\)$/, '')) === plain(song) && /\b(song|single)\b/i.test(description) && plain(description).includes(by);
}

async function fromWikipedia(names, signal) {
  const query = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: `${names.song} ${names.artist} song`,
    gsrlimit: '6', prop: 'pageimages|description', piprop: 'thumbnail', pithumbsize: '1200', pilicense: 'any',
  });
  const response = await fetch(`https://en.wikipedia.org/w/api.php?${query}`, { signal });
  const pages = Object.values((await response.json()).query?.pages ?? {}).sort((a, b) => a.index - b.index);
  const page = pages.find((p) => p.thumbnail && isSongArticle(p, names));
  if (!page) return null;
  const image = await fetch(page.thumbnail.source, { signal });
  return image.ok ? { blob: await image.blob(), label: `Wikipedia: ${page.title}`, priority: 2 } : null;
}

/**
 * Looks the song up and hands each cover to `onCover` as it arrives. A higher `priority` means a more
 * trustworthy choice. Returns how many were found.
 */
export async function findCovers(names, onCover, signal) {
  let count = 0;
  const quick = await fromWikipedia(names, signal).catch((err) => {
    if (signal.aborted) throw err;
    return null;
  });
  if (quick) {
    onCover(quick);
    count++;
  }

  const { artist, song } = names;
  const quoted = (text) => `"${text.replace(/["\\]/g, ' ')}"`;
  const by = artist ? ` AND artist:${quoted(artist)}` : '';
  try {
    const singles = (await ask('release-group/', `releasegroup:${quoted(song)}${by}`, signal))['release-groups'] || [];
    await wait(1100);
    const recordings = (await ask('recording/', `recording:${quoted(song)}${by}`, signal).catch((err) => {
      if (signal.aborted) throw err;
      return {};
    })).recordings || [];

    let sharp = 0;
    for (const group of rank(song, singles, recordings)) {
      if (sharp === MOST) break;
      const response = await fetch(`${ART}/${group.id}/front-1200`, { signal }).catch(() => null);
      signal.throwIfAborted();
      if (!response?.ok) continue; // many releases have no picture
      onCover({ blob: await response.blob(), label: `${group.type}: ${group.title}`, priority: 1 });
      sharp++;
      count++;
    }
  } catch (err) {
    // With Wikipedia's picture already in hand, a busy database doesn't matter.
    if (signal.aborted || !count) throw err;
  }
  return count;
}
