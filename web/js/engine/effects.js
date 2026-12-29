// Filters, reverb, sidechain "pumping" and the final limiter.

/** Stereo low-pass or high-pass filter whose cutoff can move while it runs. */
export class Filter {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    this.reset();
  }

  reset() {
    this.state = [[0, 0, 0, 0], [0, 0, 0, 0]];
  }

  /** Filters `bus` in place, sweeping the cutoff from `f0` to `f1`. */
  sweep(bus, type, f0, f1, q = 0.8) {
    const length = bus[0].length;
    const step = 128;
    for (let start = 0; start < length; start += step) {
      const freq = f0 * (f1 / f0) ** (start / length);
      const w = (2 * Math.PI * Math.min(freq, this.sampleRate * 0.45)) / this.sampleRate;
      const cos = Math.cos(w);
      const alpha = Math.sin(w) / (2 * q);
      const a0 = 1 + alpha;
      const b1 = (type === 'lowpass' ? 1 - cos : -(1 + cos)) / a0;
      const b0 = Math.abs(b1) / 2;
      const a1 = (-2 * cos) / a0;
      const a2 = (1 - alpha) / a0;
      const end = Math.min(length, start + step);
      for (let ch = 0; ch < bus.length; ch++) {
        const x = bus[ch];
        const s = this.state[ch];
        let [x1, x2, y1, y2] = s;
        for (let i = start; i < end; i++) {
          const v = x[i];
          const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
          x2 = x1;
          x1 = v;
          y2 = y1;
          y1 = y;
          x[i] = y;
        }
        s[0] = x1; s[1] = x2; s[2] = y1; s[3] = y2;
      }
    }
  }
}

/** Freeverb-style reverb of a mono send; returns a stereo "wet" signal. */
export function reverb(input, sampleRate, room = 0.84, damp = 0.35) {
  const scale = sampleRate / 44100;
  return [0, 23].map((spread) => {
    const out = new Float32Array(input.length);
    for (const tune of [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]) {
      const line = new Float32Array(Math.round((tune + spread) * scale));
      let pos = 0;
      let store = 0;
      for (let i = 0; i < input.length; i++) {
        const v = line[pos];
        store = v * (1 - damp) + store * damp;
        line[pos] = input[i] * 0.03 + store * room + 1e-18;
        out[i] += v;
        if (++pos === line.length) pos = 0;
      }
    }
    for (const tune of [556, 441, 341, 225]) {
      const line = new Float32Array(Math.round((tune + spread) * scale));
      let pos = 0;
      for (let i = 0; i < out.length; i++) {
        const v = line[pos];
        const x = out[i];
        line[pos] = x + v * 0.5;
        out[i] = v - x;
        if (++pos === line.length) pos = 0;
      }
    }
    return out;
  });
}

/** Ducks the music on every kick so it "pumps" like a club track. */
export function sidechain(bus, hits, sampleRate, recover) {
  const length = bus[0].length;
  const gain = new Float32Array(length).fill(1);
  const attack = Math.round(sampleRate * 0.008);
  const release = Math.round(sampleRate * recover);
  for (const { at, depth } of hits) {
    for (let i = -attack; i < release; i++) {
      const n = at + i;
      if (n < 0 || n >= length) continue;
      const amount = i < 0 ? 1 + i / attack : (1 - i / release) ** 2;
      gain[n] = Math.min(gain[n], 1 - depth * amount);
    }
  }
  for (const x of bus) for (let i = 0; i < length; i++) x[i] *= gain[i];
}

/** Sets a consistent loudness, then holds every peak under the ceiling (no clipping). */
export function master(bus, sampleRate, targetRms = 0.19, ceiling = 0.89) {
  const [l, r] = bus;
  const n = l.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (l[i] * l[i] + r[i] * r[i]) / 2;
  const drive = Math.min(4, targetRms / Math.sqrt(sum / Math.max(1, n) + 1e-12));

  const look = Math.round(sampleRate * 0.004);
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const peak = Math.max(Math.abs(l[i]), Math.abs(r[i])) * drive;
    need[i] = peak > ceiling ? ceiling / peak : 1;
  }
  // Lowest gain needed in the next `look` samples, with a gentle release.
  const low = new Float32Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  let added = 0;
  const recover = 1 - Math.exp(-1 / (sampleRate * 0.12));
  let held = 1;
  for (let i = 0; i < n; i++) {
    for (; added < n && added <= i + look; added++) {
      while (tail > head && need[queue[tail - 1]] >= need[added]) tail--;
      queue[tail++] = added;
    }
    while (queue[head] < i) head++;
    held = Math.min(need[queue[head]], held + (1 - held) * recover);
    low[i] = held;
  }
  // Averaging those minima gives a smooth gain that is still low enough at every peak.
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += low[i];
    if (i > look) acc -= low[i - look - 1];
    const g = drive * (acc / Math.min(i + 1, look + 1));
    l[i] *= g;
    r[i] *= g;
  }
}
