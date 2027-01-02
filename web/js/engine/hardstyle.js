// Hardstyle that keeps the song in front: quiet breakdowns, a short build-up with a snare roll and a
// riser, then a drop with a distorted kick on every beat where the chorus comes in.
// The song underneath still plays straight through; only its tone and what is added on top change.
import { Filter } from './effects.js';
import { readHarmony } from './harmony.js';
import { mono } from './analyze.js';
import { crash, euphoricKick, mixIn, mixStereo, riser, supersaw } from './synth.js';

const DROP = 8; // bars
const BUILD = 4;
const INTRO = 8; // bars left alone at the start of a song

// How alike the tunes of two eight-bar stretches are (1 = identical).
function likeness(shapes, i, j) {
  let sum = 0;
  for (let k = 0; k < DROP; k++) {
    const a = shapes[i + k];
    const b = shapes[j + k];
    for (let n = 0; n < a.length; n++) sum += a[n] * b[n];
  }
  return sum / (DROP * 8);
}

/**
 * The bars where drops start. A chorus is the part of a song that is both loud and keeps coming back,
 * so this takes the stretch that best fits that, along with its repeats.
 */
export function findDrops(bars, shapes) {
  const last = bars.length - DROP;
  const first = Math.min(INTRO, last);
  if (first < BUILD) return [];
  const loudness = (i, count) => bars.slice(i, i + count).reduce((s, b) => s + b.energy, 0);
  let best = null;
  for (let i = first; i <= last; i++) {
    const others = [];
    // Drops are kept a phrase apart, so that there is always a breakdown between them.
    for (let j = first; j <= last; j++) if (Math.abs(i - j) >= 2 * DROP) others.push({ at: j, like: likeness(shapes, i, j) });
    others.sort((a, b) => b.like - a.like);
    const repeats = [];
    for (const other of others) {
      if (other.like < Math.max(0.25, others[0].like * 0.7)) break;
      if (repeats.every((r) => Math.abs(r.at - other.at) >= 2 * DROP)) repeats.push(other);
    }
    const strength = repeats.slice(0, 2).reduce((s, r) => s + r.like, 0) / 2;
    const score = (0.1 + strength) * loudness(i, DROP) ** 2;
    if (!best || score > best.score) best = { score, at: [i, ...repeats.slice(0, 3).map((r) => r.at)] };
  }
  // The tunes alone can be a bar out. Move all the drops together to where the song steps up in loudness.
  const rise = (move) => best.at.reduce((s, k) => s + loudness(k + move, 4) - loudness(k + move - 4, 4), 0);
  let move = 0;
  for (const m of [-1, 1]) if (best.at.every((k) => k + m >= first && k + m <= last) && rise(m) > rise(move)) move = m;
  return best.at.map((k) => k + move).sort((a, b) => a - b);
}

/** Labels every bar 'break', 'build' or 'drop'. */
export function arrange(bars, shapes, levels) {
  const plan = bars.map(() => 'break');
  for (const start of findDrops(bars, shapes)) {
    for (let k = start - BUILD; k < start; k++) if (plan[k] === 'break') plan[k] = 'build';
    for (let k = start; k < start + DROP; k++) if (levels[k] !== 'none') plan[k] = 'drop';
  }
  return plan;
}

const midiToHz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/**
 * Adds the hardstyle arrangement to `music` (the song) and `beatBus` (kicks and drums).
 * @returns the plan of parts, and where the kicks landed for the pumping
 */
export function hardstyle({ song, info, levels, timeOf, factor, pitch, sampleRate, songLength, music, beatBus, kit, settings }) {
  const { bars } = info;
  const { chords, shapes, tuning } = readHarmony(mono(song.channels), sampleRate, info.beats, bars);
  const plan = arrange(bars, shapes, levels);
  // The synths follow the recording's own pitch, including any change of speed.
  const shift = pitch * 2 ** (tuning / 12);
  const at = (beat) => Math.round(timeOf(beat) * sampleRate);
  const seconds = (from, to) => Math.max(0.05, timeOf(to) - timeOf(from));
  const inside = (pos) => pos >= 0 && pos < songLength;
  const made = new Map();
  const cached = (key, make) => {
    if (!made.has(key)) made.set(key, make());
    return made.get(key);
  };
  const ducks = [];
  const kickTimes = [];

  // First shape the song's own sound: make room for the kick in the drop, and thin it a little in the
  // build-up. The singer's range is left alone.
  bars.forEach((bar, k) => {
    if (plan[k] === 'break') return;
    const from = Math.max(0, at(bar.beat));
    const to = Math.min(songLength, at(bar.beat + 4));
    if (to <= from) return;
    const part = music.map((x) => x.subarray(from, to));
    if (plan[k] === 'drop') new Filter(sampleRate).sweep(part, 'highpass', 110, 110, 0.7);
    else {
      let first = k;
      while (first > 0 && plan[first - 1] === 'build') first--;
      let last = k;
      while (plan[last + 1] === 'build') last++;
      const progress = (i) => 60 * 5 ** (i / (last - first + 1));
      new Filter(sampleRate).sweep(part, 'highpass', progress(k - first), progress(k - first + 1), 0.7);
    }
  });

  let build = 0; // bars into the current build-up
  bars.forEach((bar, k) => {
    const part = plan[k];
    const chord = chords[k];
    const hit = (beat, fn) => {
      const pos = at(beat);
      if (beat >= 0 && inside(pos)) fn(pos);
    };
    const drum = (sound, beat, gain) => hit(beat, (pos) => mixIn(beatBus, sound, pos, gain * settings.drums));

    // Soft chords behind the song, only if asked for.
    if (settings.lead > 0) {
      const root = 55 + ((chord[0] - 55) % 12 + 12) % 12; // from G3 up
      const notes = chord.map((note) => root + ((note - chord[0] + 12) % 12));
      const length = seconds(bar.beat, bar.beat + 4);
      hit(bar.beat, (pos) => {
        const pad = cached(`pad ${notes} ${length.toFixed(1)}`, () => supersaw(sampleRate, notes.map((n) => midiToHz(n) * shift), length, 0.25));
        mixStereo(music, pad, pos, 0.2 * settings.lead);
      });
    }

    build = part === 'build' ? build + 1 : 0;
    if (part === 'drop') {
      // The kick's tail is tuned to the chord, in the lowest octave a speaker can still carry.
      let low = 32.703 * 2 ** (chord[0] / 12) * shift;
      while (low < 43) low *= 2;
      while (low >= 86) low /= 2;
      const beatLength = seconds(bar.beat, bar.beat + 4) / 4 / factor;
      for (let b = 0; b < 4 - 0.01; b += 1 / factor) {
        const length = beatLength * 0.55;
        const kick = cached(`kick ${low.toFixed(1)} ${length.toFixed(2)}`, () => euphoricKick(sampleRate, low, length));
        hit(bar.beat + b, (pos) => {
          mixIn(beatBus, kick, pos, 0.12 * settings.drums);
          kickTimes.push(pos / sampleRate);
          if (settings.pump > 0) ducks.push({ at: pos, depth: settings.pump });
        });
      }
      for (let b = 1 / factor; b < 4; b += 2 / factor) drum(kit.clap, bar.beat + b, 0.09);
      if (plan[k - 1] !== 'drop') drum(cached('crash', () => crash(sampleRate)), bar.beat, 0.12);
      return;
    }

    if (part !== 'build') return;
    let total = build;
    while (plan[k + total - build + 1] === 'build') total++;
    const left = total - build; // build-up bars still to come after this one
    // The roll speeds up from quarters to eighths, with the last beat left empty.
    const step = left >= 2 ? 1 : 0.5;
    for (let b = 0; b < (left === 0 ? 3 : 4); b += step) {
      drum(kit.snare, bar.beat + b, 0.03 + 0.06 * ((build - 1 + b / 4) / total));
    }
    if (left === Math.min(1, total - 1)) {
      const length = seconds(bar.beat, bar.beat + 4 * (left + 1) - 1);
      hit(bar.beat, (pos) => mixStereo(music, cached(`riser ${length.toFixed(1)}`, () => riser(sampleRate, length)), pos, 0.08 * settings.drums));
    }
  });
  return { plan, ducks, kickTimes };
}
