// Hardstyle the way the big pop remixes do it: quiet breakdowns, a build-up with a snare roll and a
// riser, then a drop with a distorted kick on every beat and a wide synth lead playing the tune.
// The song underneath still plays straight through; only its tone and what is added on top change.
import { Filter } from './effects.js';
import { readHarmony } from './harmony.js';
import { mono } from './analyze.js';
import { crash, euphoricKick, mixIn, mixStereo, reverseBass, riser, supersaw } from './synth.js';

const PHRASE = 8; // bars

/** Labels every bar 'break', 'build' or 'drop', a phrase at a time, following how loud the song is. */
export function arrange(bars, levels) {
  const energy = [];
  for (let i = 0; i < bars.length; i += PHRASE) {
    const phrase = bars.slice(i, i + PHRASE);
    energy.push(phrase.reduce((s, b) => s + b.energy, 0) / phrase.length);
  }
  const middle = [...energy].sort((a, b) => a - b)[energy.length >> 1];
  let run = 0; // drops in a row, or (negative) breakdowns in a row
  const drops = energy.map((value, i) => {
    let drop = value >= middle * 0.92;
    // A short intro and then straight to the first drop; after that, never too long without a change.
    if (i === 0) drop = energy.length === 1;
    else if (i === 1) drop = true;
    else if (drop && run >= 2) drop = false;
    else if (!drop && run < 0) drop = true;
    if (i === energy.length - 1 && i > 1 && bars.length - i * PHRASE < 4) drop = false;
    run = drop ? Math.max(0, run) + 1 : Math.min(0, run) - 1;
    return drop;
  });
  return bars.map((_, k) => {
    const i = Math.floor(k / PHRASE);
    if (drops[i]) return levels[k] === 'none' ? 'break' : 'drop';
    const left = Math.min(bars.length, (i + 1) * PHRASE) - k;
    return drops[i + 1] && left <= 4 ? 'build' : 'break';
  });
}

const midiToHz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/**
 * Adds the hardstyle arrangement to `music` (the song) and `beatBus` (kicks and drums).
 * @returns the plan of parts, and where the kicks landed for the pumping
 */
export function hardstyle({ song, info, levels, timeOf, factor, pitch, sampleRate, songLength, music, beatBus, kit, settings }) {
  const { bars } = info;
  const plan = arrange(bars, levels);
  const { chords, melody, tuning } = readHarmony(mono(song.channels), sampleRate, info.beats, bars);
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

  // First shape the song's own sound: lose its bass under the drop, and thin it out in the build-up.
  bars.forEach((bar, k) => {
    if (plan[k] === 'break') return;
    const from = Math.max(0, at(bar.beat));
    const to = Math.min(songLength, at(bar.beat + 4));
    if (to <= from) return;
    const part = music.map((x) => x.subarray(from, to));
    if (plan[k] === 'drop') new Filter(sampleRate).sweep(part, 'highpass', 150, 150, 0.7);
    else {
      let first = k;
      while (first > 0 && plan[first - 1] === 'build') first--;
      let last = k;
      while (plan[last + 1] === 'build') last++;
      const progress = (i) => 120 * 8 ** (i / (last - first + 1));
      new Filter(sampleRate).sweep(part, 'highpass', progress(k - first), progress(k - first + 1), 0.9);
      // The moment of quiet before the drop.
      if (k === last) {
        const gap = Math.max(from, at(bar.beat + 3));
        for (const x of music) for (let i = gap; i < to; i++) x[i] *= 0.15;
      }
    }
  });

  let build = 0; // bars into the current build-up
  bars.forEach((bar, k) => {
    const part = plan[k];
    const chord = chords[k];
    const root = 55 + ((chord[0] - 55) % 12 + 12) % 12; // from G3 up
    const notes = chord.map((note) => root + ((note - chord[0] + 12) % 12));
    notes.push(root + 12);
    const freqs = notes.map((n) => midiToHz(n) * shift);
    const hit = (beat, fn) => {
      const pos = at(beat);
      if (beat >= 0 && inside(pos)) fn(pos);
    };
    const pad = (beat, length, gain, attack) => hit(beat, (pos) => {
      const sound = cached(`pad ${notes} ${length.toFixed(1)} ${attack}`, () => supersaw(sampleRate, freqs, length, attack));
      mixStereo(music, sound, pos, gain * settings.lead);
    });
    const drum = (sound, beat, gain, pan = 0) => hit(beat, (pos) => mixIn(beatBus, sound, pos, gain * settings.drums, pan));

    build = part === 'build' ? build + 1 : 0;
    if (part === 'drop') {
      // The kick's tail is tuned to the chord, in the lowest octave a speaker can still carry.
      let low = 32.703 * 2 ** (chord[0] / 12) * shift;
      while (low < 43) low *= 2;
      while (low >= 86) low /= 2;
      const beatLength = seconds(bar.beat, bar.beat + 4) / 4 / factor;
      for (let b = 0; b < 4 - 0.01; b += 1 / factor) {
        const length = beatLength * 0.94;
        const kick = cached(`kick ${low.toFixed(1)} ${length.toFixed(2)}`, () => euphoricKick(sampleRate, low, length));
        hit(bar.beat + b, (pos) => {
          mixIn(beatBus, kick, pos, 0.4 * settings.drums);
          kickTimes.push(pos / sampleRate);
          if (settings.pump > 0) ducks.push({ at: pos, depth: settings.pump });
        });
        const swell = cached(`swell ${low.toFixed(1)} ${length.toFixed(2)}`, () => reverseBass(sampleRate, low, beatLength * 0.38));
        hit(bar.beat + b + 0.6 / factor, (pos) => mixIn(beatBus, swell, pos, 0.2 * settings.bass));
        drum(kit.openHat, bar.beat + b + 0.5 / factor, 0.13, -0.25);
      }
      for (let b = 1 / factor; b < 4; b += 2 / factor) drum(kit.clap, bar.beat + b, 0.32);
      if (plan[k - 1] !== 'drop') {
        drum(cached('crash', () => crash(sampleRate)), bar.beat, 0.4);
      }
      if (settings.lead <= 0) return;
      pad(bar.beat, seconds(bar.beat, bar.beat + 4), 0.4, 0.005);
      // The lead plays the song's own notes, holding a note that repeats.
      for (let h = 0; h < 8;) {
        const note = melody[k][h] ?? chord[(h >> 1) % chord.length];
        let end = h + 1;
        while (end < 8 && end - h < 2 && melody[k][end] === note) end++;
        const length = seconds(bar.beat + h / 2, bar.beat + end / 2) * 0.95;
        const lead = cached(`lead ${note} ${length.toFixed(2)}`, () => {
          const freq = midiToHz(72 + note) * shift;
          return supersaw(sampleRate, [freq, freq / 2], length, 0.004);
        });
        hit(bar.beat + h / 2, (pos) => mixStereo(music, lead, pos, 1.05 * settings.lead));
        h = end;
      }
      return;
    }

    pad(bar.beat, seconds(bar.beat, bar.beat + 4), part === 'build' ? 0.3 : 0.2, 0.25);
    if (part !== 'build') return;
    let total = build;
    while (plan[k + total - build + 1] === 'build') total++;
    const left = total - build; // build-up bars still to come after this one
    // The roll speeds up: quarters, then eighths, then sixteenths, with the last beat left empty.
    const step = left >= 2 ? 1 : left === 1 ? 0.5 : 0.25;
    for (let b = 0; b < (left === 0 ? 3 : 4); b += step) {
      drum(kit.snare, bar.beat + b, 0.16 + 0.24 * ((build - 1 + b / 4) / total));
    }
    if (left === Math.min(1, total - 1)) {
      const length = seconds(bar.beat, bar.beat + 4 * (left + 1) - 1);
      hit(bar.beat, (pos) => mixStereo(music, cached(`riser ${length.toFixed(1)}`, () => riser(sampleRate, length)), pos, 0.28 * settings.drums));
    }
  });
  return { plan, ducks, kickTimes };
}
