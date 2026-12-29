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
  // Jazz sounds: a shimmering ride cymbal and a soft brush swept across the snare.
  const h5 = bright();
  const ride = render(sampleRate, 1.2, (t) => {
    const ping = [2870, 3960, 5230, 7410].reduce((sum, f) => sum + Math.sin(TAU * f * t), 0);
    return (ping * 0.12 + h5(1) * 0.35) * Math.exp(-t * 3.5) * Math.min(1, t * 900);
  });
  const h6 = bright();
  const brush = render(sampleRate, 0.35, (t) => h6(0.7) * Math.min(1, t * 30) * Math.exp(-t * 11));
  return { kick, feather: kick, snare, clap, hat, openHat, ride, brush };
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
