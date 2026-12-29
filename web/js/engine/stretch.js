// Changing speed, either tape-style (pitch follows) or keeping the original pitch.

/** Tape-style speed change: faster also sounds higher. */
export function resample(channels, speed) {
  if (speed === 1) return channels;
  return channels.map((x) => {
    const out = new Float32Array(Math.floor(x.length / speed));
    const last = x.length - 1;
    for (let n = 0; n < out.length; n++) {
      const pos = n * speed;
      const i = Math.floor(pos);
      const t = pos - i;
      const a = x[Math.max(0, i - 1)];
      const b = x[i];
      const c = x[Math.min(last, i + 1)];
      const d = x[Math.min(last, i + 2)];
      out[n] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    }
    return out;
  });
}

/**
 * Speed change that keeps the pitch (WSOLA): overlapping slices are re-spaced, and each one is
 * nudged so that it lines up with the waveform before it.
 *
 * `hits` are sample positions of drum and bass hits. The audio around each one is copied unchanged to
 * exactly `position / speed`, so no hit is doubled, dropped or shifted; only the gaps are stretched.
 */
export function timeStretch(channels, speed, hits = []) {
  if (Math.abs(speed - 1) < 0.005) return channels;
  const size = 2048;
  const hop = size / 2;
  const reach = 600;
  const length = channels[0].length;
  const outLength = Math.floor(length / speed);
  const out = channels.map(() => new Float32Array(outLength));
  const guide = channels.length > 1 ? channels[0].map((v, i) => (v + channels[1][i]) * 0.5) : channels[0];
  const win = new Float32Array(size);
  for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);

  // Time map from output to input positions: straight copies around the hits, stretched in between.
  const points = [{ out: 0, in: 0 }];
  for (const hit of hits) {
    const at = hit / speed;
    const last = points[points.length - 1];
    if (at - size <= last.out || hit - size <= last.in || at + size >= outLength || hit + size >= length) continue;
    points.push({ out: at - size, in: hit - size }, { out: at + size, in: hit + size, locked: true });
  }
  points.push({ out: outLength, in: length });

  let segment = 1;
  const lookup = (position) => {
    while (segment < points.length - 1 && position > points[segment].out) segment++;
    while (segment > 1 && position <= points[segment - 1].out) segment--;
    const a = points[segment - 1];
    const b = points[segment];
    return { in: a.in + ((position - a.out) * (b.in - a.in)) / (b.out - a.out), locked: !!b.locked };
  };
  // Where slice number `k` is taken from, if it is left exactly where the time map puts it.
  const place = (k) => {
    const centre = lookup(k * hop + hop);
    return { start: Math.max(0, Math.round(centre.in) - hop), locked: centre.locked };
  };

  const similarity = (a, b, stride) => {
    let s = 0;
    let e = 1e-9;
    for (let i = 0; i < hop; i += stride) {
      const v = guide[a + i] || 0;
      s += v * (guide[b + i] || 0);
      e += v * v;
    }
    return s / Math.sqrt(e);
  };

  let previous = 0;
  for (let k = 0; k * hop < outLength; k++) {
    const { start: ideal, locked } = place(k);
    const next = place(k + 1);
    let pick = ideal;
    if (k > 0 && !locked) {
      const target = previous + hop; // what would have followed naturally
      // Just before a hit, the slice must also lead smoothly into the unchanged part.
      const score = (c, stride) =>
        similarity(c, target, stride) + (next.locked ? similarity(c + hop, next.start, stride) : 0);
      let best = -Infinity;
      for (let c = Math.max(0, ideal - reach); c <= ideal + reach; c += 8) {
        const s = score(c, 4);
        if (s > best) { best = s; pick = c; }
      }
      const coarse = pick;
      best = -Infinity;
      for (let c = Math.max(0, coarse - 7); c <= coarse + 7; c++) {
        const s = score(c, 2);
        if (s > best) { best = s; pick = c; }
      }
    }
    previous = pick;
    const at = k * hop;
    for (let ch = 0; ch < channels.length; ch++) {
      const src = channels[ch];
      const dst = out[ch];
      for (let i = 0; i < size && at + i < outLength; i++) {
        const gain = k === 0 && i < hop ? 1 : win[i];
        dst[at + i] += (src[pick + i] || 0) * gain;
      }
    }
  }
  return out;
}
