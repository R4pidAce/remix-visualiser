// The jazz band: swing drums with brushes, a walking upright bass and electric piano chords.
// Every sound is built from maths, so no samples are needed.
import { mixIn, random } from './synth.js';

const TAU = Math.PI * 2;
// Where the off-beat falls within a beat: two thirds of the way, which is what makes it swing.
const SWING = 2 / 3;

// Scales a sound so its loudest point is 1, with a short fade at the end so it never clicks.
function finish(out, sampleRate) {
  const fade = Math.min(out.length, Math.round(sampleRate * 0.03));
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  return peak ? out.map((v) => v / peak) : out;
}

// A plucked string (Karplus-Strong) with some extra low body: an upright bass.
function bassString(sampleRate, freq, seconds, rnd) {
  const out = new Float32Array(Math.ceil(seconds * sampleRate));
  const period = Math.max(2, Math.round(sampleRate / freq - 0.5));
  const string = new Float32Array(period);
  let soft = 0;
  for (let i = 0; i < period; i++) {
    soft += 0.18 * (rnd() * 2 - 1 - soft); // a finger, not a pick: the pluck is dull
    string[i] = soft + 0.35 * Math.sin((TAU * i) / period);
  }
  const keep = 0.001 ** (1 / (freq * 1.8));
  let p = 0;
  for (let i = 0; i < out.length; i++) {
    const next = (p + 1) % period;
    const v = string[p];
    string[p] = keep * 0.5 * (v + string[next]);
    p = next;
    const t = i / sampleRate;
    out[i] = (v + 0.45 * Math.sin(TAU * freq * t) * Math.exp(-t * 3)) * Math.min(1, t * 250);
  }
  return finish(out, sampleRate);
}

// An electric piano (FM synthesis), like a Fender Rhodes.
function pianoKey(sampleRate, freq, seconds) {
  const out = new Float32Array(Math.ceil((seconds + 0.12) * sampleRate));
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    const w = TAU * freq * t;
    const bright = 1.3 * Math.exp(-t * 5) + 0.2;
    const tone = Math.sin(w + bright * Math.sin(w)) + 0.2 * Math.sin(2 * w) * Math.exp(-t * 5)
      + 0.06 * Math.sin(7.1 * w) * Math.exp(-t * 28);
    const release = t > seconds ? Math.exp(-(t - seconds) * 40) : 1;
    out[i] = tone * Math.min(1, t * 300) * Math.exp(-t * 1.7) * release;
  }
  return finish(out, sampleRate);
}

function kit(sampleRate) {
  const rnd = random(21);
  const noise = () => rnd() * 2 - 1;
  const make = (seconds, fn) => {
    const out = new Float32Array(Math.ceil(seconds * sampleRate));
    for (let i = 0; i < out.length; i++) out[i] = fn(i / sampleRate);
    return finish(out, sampleRate);
  };

  // A cymbal is dozens of unrelated high tones dying away at different speeds, plus the tick of the stick.
  const tones = Array.from({ length: 48 }, () => ({
    w: TAU * (2500 + 9000 * rnd() ** 1.4), level: rnd() ** 2, decay: 1.6 + rnd() * 3.5, phase: rnd() * TAU,
  }));
  let last = 0;
  const hiss = () => {
    const n = noise();
    const high = n - last;
    last = n;
    return high;
  };
  const ride = make(1.6, (t) => {
    let wash = 0;
    for (const s of tones) wash += s.level * Math.exp(-t * s.decay) * Math.sin(s.w * t + s.phase);
    return wash * 0.12 + Math.sin(TAU * 3400 * t) * 0.25 * Math.exp(-t * 7) + hiss() * (0.35 * Math.exp(-t * 180) + 0.05 * Math.exp(-t * 4));
  });
  let low = 0;
  let band = 0;
  const brush = make(0.35, (t) => {
    const f = 2 * Math.sin((Math.PI * 2400) / sampleRate);
    low += f * band;
    const high = noise() - low - 0.9 * band;
    band += f * high;
    return band * Math.min(1, t * 28) * Math.exp(-t * 13);
  });
  const hat = make(0.09, (t) => hiss() * Math.exp(-t * 55));
  let turn = 0;
  const kick = make(0.28, (t) => {
    turn += (TAU * (48 + 40 * Math.exp(-t * 40))) / sampleRate;
    return Math.sin(turn) * Math.exp(-t * 14) * Math.min(1, t * 300);
  });
  return { ride, brush, hat, kick };
}

// Jazz chords leave the root to the bass and add colour notes: [steps above the root].
function voicing(chord, key) {
  const step = (chord.root - (key.minor ? (key.root + 3) % 12 : key.root) + 12) % 12;
  if (chord.minor) return [3, 10, 14]; // minor 7th + 9th
  if (step === 7 || (key.minor && step === 4)) return [4, 10, 14]; // the "tension" chord: dominant 9th
  if (step === 5) return [4, 11, 14]; // major 7th + 9th
  return [4, 9, 14]; // 6/9
}

// Piano rhythms over four beats: [beat, length in beats].
const COMPING = [
  [[0, 1.2], [1 + SWING, 0.5]],
  [[SWING, 0.6], [2 + SWING, 0.5]],
  [[0, 2.4]],
  [[1 + SWING, 0.5], [3, 0.5]],
];

/**
 * Plays the band along the song. `room` gets the drums and piano (so they share the reverb) and `dry`
 * gets the bass. A level of 0 leaves that player out.
 */
export function playJazz({ sampleRate, bars, chords, key, levels, timeOf, songLength, factor, pitch, room, dry, drums, bass, piano }) {
  const rnd = random(bars.length + 5);
  const sounds = kit(sampleRate);
  const cache = new Map();
  const cached = (id, make) => {
    if (!cache.has(id)) cache.set(id, make());
    return cache.get(id);
  };
  const hz = (midi) => 440 * 2 ** ((midi - 69) / 12) * pitch;

  bars.forEach((bar, k) => {
    if (levels[k] === 'none') return;
    const full = levels[k] === 'full';
    const chord = chords[k];
    const next = chords[k + 1] ?? chord;
    const felt = 4 * factor; // beats the band counts in this bar of the song
    const first = k * felt;
    const beatSeconds = (timeOf(bar.beat + 4) - timeOf(bar.beat)) / felt;

    // Puts a sound at `b` band-beats into the song, nudged a few milliseconds like a human player.
    const place = (bus, sound, b, gain, pan = 0) => {
      const time = timeOf(bar.beat + (b - first) / factor) + (rnd() - 0.5) * 0.012;
      const pos = Math.round(time * sampleRate);
      if (pos >= 0 && pos < songLength) mixIn(bus, sound, pos, gain * (0.9 + rnd() * 0.2), pan);
    };
    // The beats of a four-beat pattern that fall within this bar.
    const within = (offset) => {
      const list = [];
      for (let b = Math.floor((first - offset) / 4) * 4 + offset; b < first + felt - 1e-6; b += 4) {
        if (b >= first - 1e-6) list.push(b);
      }
      return list;
    };

    if (drums > 0) {
      // "Spang-a-lang": the ride pattern at the heart of swing, leaning on beats 2 and 4.
      for (const [beat, gain] of [[0, 0.14], [1, 0.19], [1 + SWING, 0.1], [2, 0.14], [3, 0.19], [3 + SWING, 0.1]]) {
        for (const b of within(beat)) place(room, sounds.ride, b, gain * drums, 0.3);
      }
      for (const beat of [1, 3]) {
        for (const b of within(beat)) {
          place(room, sounds.hat, b, 0.07 * drums, -0.3);
          if (full) place(room, sounds.brush, b, 0.26 * drums, -0.1);
        }
      }
      if (full) for (const beat of [0, 1, 2, 3]) for (const b of within(beat)) place(dry, sounds.kick, b, 0.16 * drums);

      // The brush swishing in circles on the snare, swelling once a beat.
      const from = Math.round(timeOf(bar.beat) * sampleRate);
      const to = Math.min(songLength, Math.round(timeOf(bar.beat + 4) * sampleRate));
      let smooth = 0;
      let slow = 0;
      for (let n = Math.max(0, from); n < to; n++) {
        smooth += 0.35 * (rnd() * 2 - 1 - smooth);
        slow += 0.08 * (smooth - slow);
        const swell = 0.35 + 0.65 * Math.sin((Math.PI * ((n - from) / sampleRate)) / beatSeconds) ** 2;
        const v = (smooth - slow) * swell * 0.05 * drums;
        room[0][n] += v;
        room[1][n] += v * 0.8;
      }
    }

    if (bass > 0) {
      // Walking bass: chord notes on the beat, then a half step into the next chord.
      const root = 28 + ((chord.root + 8) % 12); // between a low E and the D# above
      const third = root + (chord.minor ? 3 : 4);
      const target = 28 + ((next.root + 8) % 12);
      const approach = target + (rnd() < 0.5 ? -1 : 1);
      const up = [root, third, root + 7, approach];
      const down = [root + 12, root + 7, third, approach];
      const line = felt === 2 ? [root, root + 7] : (k % 2 ? down : up);
      for (let i = 0; i < felt; i++) {
        const midi = line[i % line.length];
        const seconds = Math.min(2, beatSeconds * 0.96);
        const note = cached(`b${midi}:${seconds.toFixed(2)}`, () => bassString(sampleRate, hz(midi), seconds, rnd));
        place(dry, note, first + i, 0.3 * bass);
      }
    }

    if (piano > 0) {
      const notes = voicing(chord, key).map((step) => {
        let midi = 48 + chord.root + step;
        while (midi > 72) midi -= 12;
        while (midi < 53) midi += 12;
        return midi;
      });
      const rhythm = COMPING[full ? Math.floor(rnd() * COMPING.length) : 2];
      for (const [beat, length] of rhythm) {
        for (const b of within(beat)) {
          const seconds = Math.min(2.5, Math.max(0.12, length * beatSeconds));
          notes.forEach((midi, i) => {
            const tone = cached(`p${midi}:${seconds.toFixed(2)}`, () => pianoKey(sampleRate, hz(midi), seconds));
            place(room, tone, b + i * 0.012, 0.13 * piano, -0.25 + i * 0.12);
          });
        }
      }
    }
  });
}
