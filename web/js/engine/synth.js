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

/** A hardstyle kick: a sharp punch that drops into a heavily distorted tail at the note's pitch. */
export function hardKick(sampleRate, freq, seconds) {
  const rnd = random(11);
  let phase = 0;
  return render(sampleRate, seconds, (t) => {
    phase += (TAU * (freq + 260 * Math.exp(-t * 38))) / sampleRate;
    const body = Math.tanh(Math.sin(phase) * (3 + 9 * Math.exp(-t * 4)));
    // Driving it a second time, with a higher harmonic mixed in, adds the growl.
    const growl = Math.tanh(body * 1.6 + Math.sin(phase * 3) * 0.7 * Math.exp(-t * 7));
    const click = (rnd() * 2 - 1) * Math.exp(-t * 500) * 0.4;
    const env = Math.min(1, t * 2000) * Math.min(1, (seconds - t) * 60) * (0.75 + 0.25 * Math.exp(-t * 6));
    return growl * env + click;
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
