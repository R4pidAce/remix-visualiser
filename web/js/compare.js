// The untouched song, laid out so it can be swapped with the remix at the same spot.

// Turns the original up or down to the remix's loudness (without clipping), so the comparison is fair.
export function matchLoudness(original, remix) {
  const measure = (channels) => {
    let sum = 0;
    let peak = 0;
    let count = 0;
    for (const x of channels) {
      for (let i = 0; i < x.length; i++) {
        sum += x[i] * x[i];
        peak = Math.max(peak, Math.abs(x[i]));
      }
      count += x.length;
    }
    return { rms: Math.sqrt(sum / count), peak };
  };
  const from = measure(original);
  if (!from.rms) return original;
  const gain = Math.min(measure(remix).rms / from.rms, 0.98 / from.peak);
  return original.map((x) => x.map((v) => v * gain));
}

/** Describes `song` like a finished remix, using what `track` (its remix) found out about it. */
export function originalOf(song, track) {
  const { speed } = track.settings;
  const duration = song.channels[0].length / song.sampleRate;
  return {
    original: true,
    channels: matchLoudness(song.channels, track.channels),
    sampleRate: song.sampleRate,
    duration,
    title: track.title,
    styleName: 'Original',
    bpm: track.originalBpm,
    // The remix's timings are for its own speed; scale them back to the song's.
    beats: track.beats.map((t) => t * speed),
    sections: track.sections.map((s) => ({ loud: s.loud, start: s.start * speed, end: Math.min(duration, s.end * speed) })),
  };
}

/** The same moment of the song, moved from one speed to another. */
export const samePlace = (time, fromSpeed, toSpeed) => (time * fromSpeed) / toSpeed;
