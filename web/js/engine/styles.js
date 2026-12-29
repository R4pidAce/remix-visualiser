// The remix styles. Each one is a starting point for the sound controls; none of them changes the song's order.

// `drums` and `bass` are levels (1 = the style's normal volume); the other settings run from 0 to 1.
const settings = (values) => ({
  speed: 1, keepPitch: true, followSong: true, drumSpeed: 'auto', drums: 1, bass: 0.7, reverb: 0.1, pump: 0, muffle: 0, crackle: false, ...values,
});

// With `followSong` on, kicks go where the song's own kicks are, `back` answers on beats 2 and 4 where the
// song has a hit there, and `hats` fill in along the song's beat.
//
// With it off, the fixed `drums` patterns are used (`full` in louder parts, `light` in quieter ones). Each
// character is an equal slice of a pattern that covers `span(bpm)` beats of the song.
const FOUR = {
  full: { kick: 'x...x...x...x...', clap: '....x.......x...', openHat: '..x...x...x...x.', hat: 'xx.xxx.xxx.xxx.x' },
  light: { kick: 'x...x...x...x...', hat: '..x...x...x...x.' },
};
const BOOM_BAP = {
  full: { kick: 'x......x..x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  light: { kick: 'x.........x.....', hat: 'x.x.x.x.x.x.x.x.' },
};
const EIGHTHS = 'x.x.x.x.x.x.x.x.';
const OFFBEATS = '..x...x...x...x.';
const bar = () => 4;

export const STYLES = {
  club: {
    name: 'Club Banger', blurb: 'Punchy kicks, claps and pumping bass',
    follow: { back: 'clap', hat: 'openHat', hats: OFFBEATS }, drums: FOUR, span: bar,
    bass: OFFBEATS, bassLength: 0.11,
    defaults: () => settings({ pump: 0.5 }),
  },
  dnb: {
    name: 'Drum & Bass', blurb: 'Snappy snares and busy hats',
    follow: { back: 'snare', hat: 'hat', hats: 'x.xxx.xxx.xxx.xx' },
    // The classic pattern is twice as busy as the beat, so faster songs stretch it over two bars.
    span: (bpm) => (bpm >= 110 ? 8 : 4),
    drums: {
      full: { kick: 'x.........x.....x.........x.....', snare: '....x.......x.......x.......x...', hat: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.' },
      light: { snare: '............x...............x...', hat: 'x...x...x...x...x...x...x...x...' },
    },
    bass: 'x.......x.......', bassLength: 0.45, longBass: true,
    defaults: () => settings({ pump: 0.3 }),
  },
  trap: {
    name: 'Trap', blurb: 'Claps, rolling hats and long 808s',
    follow: { back: 'clap', hat: 'hat', hats: 'x.x.x.x.x.x.xxxx' },
    span: (bpm) => (bpm < 100 ? 2 : 4),
    drums: {
      full: { kick: 'x......x..x.....', clap: '........x.......', hat: 'x.x.x.x.x.x.xxxxx.x.x.x.x.xxx.x.' },
      light: { clap: '........x.......', hat: EIGHTHS },
    },
    bass: 'x......x..x.....', bassLength: 0.3, longBass: true,
    defaults: () => settings({ pump: 0.3 }),
  },
  lofi: {
    name: 'Lo-fi Chill', blurb: 'Slower and warmer, with vinyl crackle',
    follow: { back: 'snare', hat: 'hat', hats: EIGHTHS }, drums: BOOM_BAP, span: bar,
    drumGain: 0.7, swing: 0.16, bass: 'x.......x.......', bassLength: 0.35,
    defaults: () => settings({ speed: 0.9, keepPitch: false, pump: 0.2, muffle: 0.5, crackle: true }),
  },
  nightcore: {
    name: 'Nightcore', blurb: 'Sped up and pitched up',
    follow: { back: 'clap', hat: 'openHat', hats: OFFBEATS }, drums: FOUR, span: bar,
    drumGain: 0.8, bass: OFFBEATS, bassLength: 0.08,
    defaults: () => settings({ speed: 1.25, keepPitch: false, pump: 0.35 }),
  },
  slowed: {
    name: 'Slowed + Reverb', blurb: 'Dreamy, deep and spacious',
    follow: { back: 'snare', hat: 'hat', hats: EIGHTHS }, drums: BOOM_BAP, span: bar,
    drumGain: 0.7, bass: 'x.......x.......', bassLength: 0.35,
    defaults: () => settings({ speed: 0.82, keepPitch: false, drums: 0, bass: 0, reverb: 0.75, muffle: 0.35 }),
  },
  // Jazz keeps its own swinging pattern (it has no `follow`), with a bass line that walks under your song.
  jazz: {
    name: 'Jazz', blurb: 'Swinging ride, brushes and a walking bass',
    span: bar, swing: 0.4, walking: true,
    drums: {
      full: { ride: 'x...x.x.x...x.x.', hat: '....x.......x...', brush: '....x.......x...', feather: 'x...x...x...x...' },
      light: { ride: 'x...x.x.x...x.x.', hat: '....x.......x...' },
    },
    defaults: () => settings({ followSong: false, bass: 0.85, reverb: 0.28, muffle: 0.15, crackle: true }),
  },
};

/** Auto suits the style to how fast the song is (and always keeps the song's own speed). */
export function autoStyle(bpm) {
  return bpm < 95 ? 'lofi' : 'club';
}
