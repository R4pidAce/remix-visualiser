// Drum and effect sounds are generated from maths, so no sample files (or their licences) are needed.

/** Seeded random numbers: the same song and style always give the same remix. */
export function random(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;

function render(sampleRate, seconds, fn) {
  const out = new Float32Array(Math.ceil(seconds * sampleRate));
  for (let i = 0; i < out.length; i++) out[i] = fn(i / sampleRate, i);
  // A tiny fade at the end so the sound never clicks off.
  const fade = Math.min(out.length, 200);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return out;
}

export function drumKit(sampleRate) {
  const rnd = random(7);
  const noise = () => rnd() * 2 - 1;
  // High-passed noise: the basis of hats and claps.
  const bright = () => {
    let last = 0;
    return (amount) => {
      const n = noise();
      const v = n - last * amount;
      last = n;
      return v * 0.5;
    };
  };

  let phase = 0;
  const kick = render(sampleRate, 0.42, (t) => {
    phase += (TAU * (46 + 120 * Math.exp(-t * 32))) / sampleRate;
    return Math.tanh(Math.sin(phase) * Math.exp(-t * 8) * 1.8) + noise() * Math.exp(-t * 600) * 0.3;
  });
  const h1 = bright();
  const snare = render(sampleRate, 0.3, (t) =>
    Math.sin(TAU * 185 * t) * Math.exp(-t * 28) * 0.7 + h1(0.6) * Math.exp(-t * 18) * 1.1);
  const h2 = bright();
  const clap = render(sampleRate, 0.3, (t) => {
    const burst = t < 0.03 ? Math.exp(-(t % 0.01) * 300) : Math.exp(-(t - 0.03) * 20);
    return h2(0.9) * burst;
  });
  const h3 = bright();
  const hat = render(sampleRate, 0.07, (t) => h3(1) * Math.exp(-t * 80));
  const h4 = bright();
  const openHat = render(sampleRate, 0.3, (t) => h4(1) * Math.exp(-t * 12));
  return { kick, snare, clap, hat, openHat };
}

/** One bass note. `long` gives a sliding, slowly fading 808; otherwise a short round pluck. */
export function bassNote(sampleRate, freq, seconds, long) {
  let phase = 0;
  return render(sampleRate, seconds, (t) => {
    const f = long ? freq * (1 + 0.5 * Math.exp(-t * 30)) : freq;
    phase += (TAU * f) / sampleRate;
    const tone = Math.sin(phase) + 0.25 * Math.sin(phase * 2) + 0.08 * Math.sin(phase * 3);
    const env = Math.min(1, t * 300) * Math.exp(-t * (long ? 1.8 : 3)) * Math.min(1, (seconds - t) * 80);
    return Math.tanh(tone * 1.3) * env;
  });
}

/** A hardstyle kick: a sharp "tok" that drops into a long, distorted tail at the note's pitch. */
export function euphoricKick(sampleRate, freq, seconds) {
  const rnd = random(11);
  let phase = 0;
  let soft = 0;
  return render(sampleRate, seconds, (t) => {
    phase += (TAU * (freq + 180 * Math.exp(-t * 28) + 800 * Math.exp(-t * 200))) / sampleRate;
    const body = Math.tanh(Math.sin(phase) * 5 + 0.6 * Math.sin(phase * 2) * Math.exp(-t * 3));
    // Driving it a second time with a higher harmonic gives the "bark".
    const bark = Math.tanh(body * 1.8 + 0.35 * Math.sin(phase * 3));
    // Duller as it rings on.
    soft += (0.2 + 0.6 * Math.exp(-t * 9)) * (bark - soft);
    const tok = (rnd() * 2 - 1) * Math.exp(-t * 420) * 0.5;
    const env = Math.min(1, t * 3000) * Math.min(1, (seconds - t) * 40) * (0.8 + 0.2 * Math.exp(-t * 7));
    return soft * env + tok;
  });
}

/** The off-beat "reverse bass": a distorted note that swells up into the next kick. */
export function reverseBass(sampleRate, freq, seconds) {
  let phase = 0;
  return render(sampleRate, seconds, (t) => {
    phase += (TAU * freq) / sampleRate;
    const tone = Math.tanh((Math.sin(phase) + 0.4 * Math.sin(phase * 2)) * 4);
    return tone * (t / seconds) ** 1.6 * Math.min(1, (seconds - t) * 200);
  });
}

// Seven slightly out-of-tune sawtooth waves per note make the wide "supersaw" sound.
const DETUNE = [-0.017, -0.011, -0.005, 0, 0.006, 0.012, 0.018];

/** A stereo chord (or note) of supersaws, as [left, right]. */
export function supersaw(sampleRate, freqs, seconds, attack = 0.005) {
  const length = Math.ceil(seconds * sampleRate);
  const out = [new Float32Array(length), new Float32Array(length)];
  const rnd = random(5);
  for (const freq of freqs) {
    DETUNE.forEach((detune, voice) => {
      const step = (freq * (1 + detune)) / sampleRate;
      let p = rnd();
      const near = out[voice % 2];
      const far = out[1 - (voice % 2)];
      for (let i = 0; i < length; i++) {
        let v = 2 * p - 1;
        // Rounds off the jump in the wave, which would otherwise sound harsh.
        if (p < step) { const x = p / step; v -= x + x - x * x - 1; }
        else if (p > 1 - step) { const x = (p - 1) / step; v -= x * x + x + x + 1; }
        near[i] += v;
        far[i] += v * 0.35;
        p += step;
        if (p >= 1) p -= 1;
      }
    });
  }
  const level = 1 / (freqs.length * 4);
  for (const x of out) {
    for (let i = 0; i < length; i++) {
      x[i] *= level * Math.min(1, i / (attack * sampleRate)) * Math.min(1, (length - i) / (0.03 * sampleRate));
    }
  }
  return out;
}

/** Rising noise and a climbing tone that wind up the tension before a drop. */
export function riser(sampleRate, seconds) {
  const rnd = random(23);
  let last = 0;
  let phase = 0;
  const make = (t) => {
    const k = t / seconds;
    const noise = rnd() * 2 - 1;
    const hiss = noise - last * (0.3 + 0.68 * k);
    last = noise;
    phase += (TAU * 220 * 4 ** k) / sampleRate;
    return (hiss * 0.5 + Math.sin(phase) * 0.25) * k * k;
  };
  const left = render(sampleRate, seconds, make);
  return [left, left];
}

/** A crash cymbal for the first beat of a drop. */
export function crash(sampleRate) {
  const rnd = random(31);
  let last = 0;
  return render(sampleRate, 1.6, (t) => {
    const noise = rnd() * 2 - 1;
    const bright = (noise - last * 0.8) * 0.5;
    last = noise;
    return bright * Math.exp(-t * 2.6);
  });
}

/** Adds a stereo sound into a stereo bus. */
export function mixStereo(bus, sound, at, gain) {
  for (let ch = 0; ch < 2; ch++) {
    const from = sound[ch];
    const to = bus[ch];
    for (let i = Math.max(0, -at); i < from.length && at + i < to.length; i++) to[at + i] += from[i] * gain;
  }
}

/** Adds a sound into a stereo bus. `pan` runs from -1 (left) to 1 (right). */
export function mixIn(bus, sound, at, gain, pan = 0) {
  const gl = gain * Math.min(1, 1 - pan);
  const gr = gain * Math.min(1, 1 + pan);
  const [l, r] = bus;
  for (let i = Math.max(0, -at); i < sound.length && at + i < l.length; i++) {
    l[at + i] += sound[i] * gl;
    r[at + i] += sound[i] * gr;
  }
}
