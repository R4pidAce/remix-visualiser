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
  hardstyle: {
    name: 'Hardstyle', blurb: 'Distorted kicks and reverse bass',
    follow: { back: 'clap', hat: 'openHat', hats: OFFBEATS }, span: bar,
    drums: {
      full: { kick: 'x...x...x...x...', clap: '....x.......x...', openHat: OFFBEATS },
      light: { kick: 'x...x...x...x...', openHat: OFFBEATS },
    },
    // A distorted kick tuned to each bar's note, a swelling bass between kicks, and the song's own
    // low end cut away to make room for them.
    hard: true, lowCut: 130, bass: OFFBEATS,
    // Songs are sped up towards 150 BPM. Very slow ones get two kicks to each of their beats instead.
    defaults: (bpm = 115) => {
      const double = bpm < 88;
      const speed = Math.min(1.35, Math.max(1, 150 / (double ? bpm * 2 : bpm)));
      return settings({
        speed: Math.round(speed * 100) / 100, followSong: false, drumSpeed: double ? 'double' : 'normal', bass: 0.8, pump: 0.8,
      });
    },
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
};

/** Auto suits the style to how fast the song is (and always keeps the song's own speed). */
export function autoStyle(bpm) {
  return bpm < 95 ? 'lofi' : 'club';
}
