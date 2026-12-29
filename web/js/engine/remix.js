// Puts it together: the song plays through once, in its original order, with the style's speed,
// drums, bass and effects laid on top. Nothing is cut up, repeated or moved.
import { analyze, mono } from './analyze.js';
import { findChords } from './chords.js';
import { Filter, master, reverb, sidechain } from './effects.js';
import { removeDrums } from './hpss.js';
import { playJazz } from './jazz.js';
import { resample, timeStretch } from './stretch.js';
import { STYLES, autoStyle } from './styles.js';
import { bassNote, drumKit, mixIn, random } from './synth.js';

const GAINS = { kick: 0.75, snare: 0.5, clap: 0.5, hat: 0.2, openHat: 0.2 };
const PANS = { hat: 0.25, openHat: -0.25 };

// Time of a (possibly fractional) beat number, given the time of every whole beat.
function beatClock(beats) {
  const last = beats.length - 1;
  return (beat) => {
    const i = Math.min(last - 1, Math.max(0, Math.floor(beat)));
    return beats[i] + (beat - i) * (beats[i + 1] - beats[i]);
  };
}

// Stereo copy with a steady loudness, so added drums sit at the same level on every song.
function prepare(channels) {
  const pair = [channels[0], channels[1] || channels[0]];
  let sum = 0;
  for (const x of pair) for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
  const gain = Math.min(6, 0.15 / Math.sqrt(sum / (pair[0].length * 2) + 1e-12));
  return pair.map((x) => x.map((v) => v * gain));
}

// How busy the drums are in each bar: judged over four bars at a time so they don't flicker.
function intensity(bars) {
  const sorted = bars.map((b) => b.energy).sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.8)] || 0;
  return bars.map((bar, i) => {
    const group = bars.slice(i - (i % 4), i - (i % 4) + 4);
    const energy = group.reduce((s, b) => s + b.energy, 0) / group.length;
    if (bar.energy < loud * 0.12) return 'none';
    return energy < loud * 0.75 ? 'light' : 'full';
  });
}

// The song's own kicks as beat numbers (e.g. 6.5 is halfway after beat 6), snapped to quarter beats.
function songKicks({ kicks, beats }) {
  const found = new Set();
  let i = 0;
  for (const time of kicks) {
    while (i < beats.length - 2 && beats[i + 1] <= time) i++;
    const length = beats[i + 1] - beats[i];
    const exact = i + (time - beats[i]) / length;
    const snapped = Math.round(exact * 4) / 4;
    // A hit far from any quarter beat is more likely noise than a drum.
    if (Math.abs(exact - snapped) * length < 0.05) found.add(snapped);
  }
  return [...found].sort((a, b) => a - b);
}

// Drummed songs repeat their kick rhythm bar after bar. Songs led by piano or voice don't, and following
// their low notes would scatter the added drums all over the place.
function steadyKicks(bars, kickBeats) {
  let total = 0;
  let count = 0;
  let previous = null;
  for (const bar of bars) {
    const now = new Set(kickBeats.filter((b) => b >= bar.beat && b < bar.beat + 4).map((b) => b - bar.beat));
    if (previous && (previous.size || now.size)) {
      const shared = [...now].filter((b) => previous.has(b)).length;
      total += shared / (previous.size + now.size - shared);
      count++;
    }
    previous = now;
  }
  // It also takes more than the odd low note per bar to be a drum beat.
  return count > 0 && total / count >= 0.5 && kickBeats.length >= bars.length * 1.5;
}

// How many times faster than the song's beat the added drums go, and where claps fall within a bar.
const DRUM_SPEEDS = {
  half: { factor: 0.5, back: [2] },
  normal: { factor: 1, back: [1, 3] },
  double: { factor: 2, back: [0.5, 1.5, 2.5, 3.5] },
};

/**
 * @param {{channels: Float32Array[], sampleRate: number}} song
 * @param {string} styleId a key of STYLES, or "auto"
 * @param {object} [custom] sound settings that replace the style's own (see `defaults` in styles.js)
 */
export function remix({ channels, sampleRate }, styleId = 'auto', custom = {}, progress = () => {}) {
  if (!channels?.length || channels[0].length < sampleRate * 5) {
    throw new Error('That audio is too short. Please use at least 5 seconds of music.');
  }
  progress(0.05, 'Listening for the beat');
  const info = analyze(channels, sampleRate);
  const auto = !STYLES[styleId];
  const id = auto ? autoStyle(info.bpm) : styleId;
  const style = STYLES[id];
  // Auto keeps the song at its own speed.
  const settings = { ...style.defaults(), ...(auto ? { speed: 1, keepPitch: true } : {}), ...custom };
  const { speed } = settings;

  progress(0.35, 'Changing the speed');
  let prepared = prepare(channels);
  if (style.jazz) {
    progress(0.2, 'Taking out the old drums');
    prepared = removeDrums(prepared);
  }
  // Piano and jazz bass need to know the chords; they're read from the song before it is changed.
  let harmony = null;
  if (style.jazz || settings.piano > 0) {
    progress(0.3, 'Finding the chords');
    harmony = findChords(mono(prepared), sampleRate, info.bars, beatClock(info.beats));
  }
  progress(0.4, 'Changing the speed');
  const source = settings.keepPitch
    ? timeStretch(prepared, speed, info.hits.map((t) => Math.round(t * sampleRate)))
    : resample(prepared, speed);
  const pitch = settings.keepPitch ? 1 : speed;
  const songLength = source[0].length;
  const total = songLength + Math.round(sampleRate * (settings.reverb > 0 ? 2 : 0.1));
  const stereo = () => [new Float32Array(total), new Float32Array(total)];
  const music = stereo();
  const beatBus = stereo();
  source.forEach((x, ch) => music[ch].set(x.subarray(0, total)));
  if (style.jazz) {
    // Make room under the song for the upright bass, and let the band be heard.
    new Filter(sampleRate).sweep(music, 'highpass', 140, 140, 0.7);
    for (const x of music) for (let i = 0; i < total; i++) x[i] *= 0.72;
  }

  progress(0.65, style.jazz ? 'Bringing in the band' : 'Adding drums and bass');
  const beats = info.beats.map((t) => t / speed);
  // Time of a (possibly fractional) beat number, following the song's own beats.
  const timeOf = beatClock(beats);
  const at = (beat) => Math.round(timeOf(beat) * sampleRate);
  const kit = drumKit(sampleRate);
  const rnd = random(info.bars.length + 1);
  const ducks = [];
  const kickTimes = [];
  const levels = intensity(info.bars);
  const kickBeats = songKicks(info);
  const followed = !!style.follow && settings.followSong && steadyKicks(info.bars, kickBeats);
  // A quick song without clear drums usually feels half as fast as it counts.
  const drumSpeed = DRUM_SPEEDS[settings.drumSpeed] ? settings.drumSpeed : (!followed && info.bpm >= 135 ? 'half' : 'normal');
  const { factor, back } = DRUM_SPEEDS[drumSpeed];
  // How many of the song's beats one bar-long drum pattern covers.
  const span = style.span(info.bpm * factor) / factor;
  const hasHit = (beat) => {
    const time = info.beats[Math.floor(beat)];
    if (time === undefined) return false;
    const exact = time + (beat % 1) * ((info.beats[Math.floor(beat) + 1] ?? time) - time);
    return info.hits.some((t) => Math.abs(t - exact) < 0.06);
  };

  // Notes are counted in semitones from the lowest C, kept between a low E and the D# above it.
  const lowest = (note) => note + (note < 4 ? 12 : 0);
  // Shifted along with the pitch of tape-style speed changes.
  const bassFreq = (semitones) => 32.703 * 2 ** (semitones / 12) * pitch;
  const band = (parts) => playJazz({
    sampleRate, bars: info.bars, ...harmony, levels, timeOf, songLength, factor, pitch, room: music, dry: beatBus, ...parts,
  });

  // Jazz replaces the drum patterns and bass with its own band.
  if (style.jazz) band({ drums: settings.drums, bass: settings.bass, piano: settings.piano });
  else if (settings.piano > 0) band({ drums: 0, bass: 0, piano: settings.piano });

  (style.jazz ? [] : info.bars).forEach((bar, k) => {
    const level = levels[k];
    if (level === 'none') return;
    const hitAt = (beat, fn) => {
      const pos = at(beat);
      if (beat >= 0 && pos >= 0 && pos < songLength) fn(pos);
    };
    // Plays a pattern covering `beats` beats of the song, lined up with its bars.
    const play = (pattern, beats, fn) => {
      const offset = (((k * 4) % beats) + beats) % beats;
      for (let s = 0; s < pattern.length; s++) {
        if (pattern[s] !== 'x') continue;
        const swing = style.swing && pattern.length === 16 && s % 4 === 2 ? style.swing / 4 / factor : 0;
        for (let b = (s * beats) / pattern.length - offset; b < 4; b += beats) {
          if (b >= 0) hitAt(bar.beat + b + swing, fn);
        }
      }
    };
    const drum = (name, pos) => {
      const gain = GAINS[name] * settings.drums * (style.drumGain ?? 1) * (0.92 + rnd() * 0.16);
      mixIn(beatBus, kit[name], pos, gain, PANS[name] || 0);
      if (name === 'kick') kickTimes.push(pos / sampleRate);
    };
    const kicks = kickBeats.filter((b) => b >= bar.beat && b < bar.beat + 4);

    // The pumping follows the song's steady beat, whatever rhythm the added drums play.
    if (settings.pump > 0) play('x...x...x...x...', 4 / factor, (pos) => ducks.push({ at: pos, depth: settings.pump }));

    if (settings.drums > 0) {
      if (followed) {
        for (const beat of kicks) hitAt(beat, (pos) => drum('kick', pos));
        if (level === 'full') {
          for (const b of back) if (hasHit(bar.beat + b)) hitAt(bar.beat + b, (pos) => drum(style.follow.back, pos));
          play(style.follow.hats, 4 / factor, (pos) => drum(style.follow.hat, pos));
        }
      } else {
        for (const [name, pattern] of Object.entries(style.drums[level])) play(pattern, span, (pos) => drum(name, pos));
      }
    }

    // Bass only joins the louder parts, following each bar's note. It sits with the drums, outside the
    // pumping and reverb, so that every note starts cleanly on time.
    if (level === 'full' && settings.bass > 0 && bar.clear) {
      const seconds = (style.bassLength / factor) * Math.max(0.2, timeOf(bar.beat + 4) - timeOf(bar.beat));
      const note = bassNote(sampleRate, bassFreq(lowest(bar.note)), seconds, style.longBass);
      const addBass = (pos) => mixIn(beatBus, note, pos, 0.3 * settings.bass);
      if (followed) for (const beat of kicks) hitAt(beat, addBass);
      else play(style.bass, span, addBass);
    }
  });

  progress(0.8, 'Mixing');
  const bpm = info.bpm * speed;
  if (ducks.length) sidechain(music, ducks, sampleRate, Math.min(0.32, 36 / bpm));
  if (settings.reverb > 0) {
    const send = new Float32Array(total);
    for (let i = 0; i < total; i++) send[i] = (music[0][i] + music[1][i]) * 0.5 * settings.reverb * 0.6;
    const wet = reverb(send, sampleRate, 0.82 + settings.reverb * 0.08);
    for (let ch = 0; ch < 2; ch++) for (let i = 0; i < total; i++) music[ch][i] += wet[ch][i];
  }
  for (let ch = 0; ch < 2; ch++) for (let i = 0; i < total; i++) music[ch][i] += beatBus[ch][i];
  if (settings.muffle > 0) {
    // 0 leaves the sound open; 1 closes a low-pass filter down to 1.5 kHz.
    const cutoff = 20000 * (1500 / 20000) ** settings.muffle;
    new Filter(sampleRate).sweep(music, 'lowpass', cutoff, cutoff, 0.7);
  }
  if (settings.crackle) {
    let hiss = 0;
    for (let i = 0; i < total; i++) {
      hiss = hiss * 0.6 + (rnd() - 0.5) * 0.004;
      const pop = rnd() < 0.00012 ? (rnd() - 0.5) * 0.12 : 0;
      music[0][i] += hiss + pop;
      music[1][i] += hiss + pop * 0.6;
    }
  }

  progress(0.92, 'Mastering');
  master(music, sampleRate);
  const fadeOut = Math.min(total, Math.round(sampleRate * 0.1));
  for (const x of music) for (let i = 0; i < fadeOut; i++) x[total - 1 - i] *= i / fadeOut;

  // Loud and calm stretches, used to colour the visualiser.
  const sections = [{ loud: levels[0] === 'full', start: 0 }];
  info.bars.forEach((bar, k) => {
    const loud = levels[k] === 'full';
    const current = sections[sections.length - 1];
    if (loud !== current.loud) sections.push({ loud, start: timeOf(bar.beat) });
  });
  sections.forEach((s, i) => { s.end = sections[i + 1]?.start ?? total / sampleRate; });

  progress(1, 'Done');
  return {
    channels: music,
    sampleRate,
    style: id,
    styleName: style.name,
    settings,
    originalBpm: info.bpm,
    bpm,
    beats,
    kickTimes,
    followed,
    drumSpeed,
    key: harmony?.key ?? null,
    sections,
    duration: total / sampleRate,
  };
}
