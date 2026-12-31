// Draws one frame for any moment of the track. Live playback and MP4 export share this code.
import { fft, hann } from './engine/fft.js';
import { AUDIO_WIDTH, createWormhole } from './wormhole.js';

const SIZE = 2048;
const BANDS = 90;

export class Visualizer {
  constructor() {
    this.window = hann(SIZE);
    this.re = new Float32Array(SIZE);
    this.im = new Float32Array(SIZE);
    this.audio = new Uint8Array(AUDIO_WIDTH * 2);
    this.wormhole = createWormhole();
    this.track = null;
  }

  /** @param {{channels: Float32Array[], sampleRate: number, bpm: number, beats: number[], sections: object[], duration: number, title: string, styleName: string}} track */
  setTrack(track) {
    this.track = track;
  }

  dispose() {
    this.wormhole?.dispose();
  }

  // Left and right averaged as they are read: a separate mono copy would take tens of megabytes.
  sample(i) {
    const [left, right = left] = this.track.channels;
    return ((left[i] || 0) + (right[i] || 0)) / 2;
  }

  spectrum(t) {
    const { sampleRate } = this.track;
    const start = Math.floor(t * sampleRate) - SIZE / 2;
    for (let i = 0; i < SIZE; i++) {
      this.re[i] = this.sample(start + i) * this.window[i];
      this.im[i] = 0;
    }
    fft(this.re, this.im);
    const out = new Float32Array(BANDS);
    for (let b = 0; b < BANDS; b++) {
      // Logarithmic bands from 40 Hz to 14 kHz, matching how we hear pitch.
      const lo = Math.floor((40 * 350 ** (b / BANDS) * SIZE) / sampleRate);
      const hi = Math.max(lo + 1, Math.floor((40 * 350 ** ((b + 1) / BANDS) * SIZE) / sampleRate));
      let peak = 0;
      for (let k = lo; k < hi; k++) peak = Math.max(peak, Math.hypot(this.re[k], this.im[k]));
      const db = 20 * Math.log10(peak / (SIZE / 4) + 1e-9) + b * 0.18;
      out[b] = Math.min(1, Math.max(0, (db + 52) / 46));
    }
    return out;
  }

  // Which beat `t` is in, and how far through it (0 to 1).
  beatAt(t) {
    const { beats } = this.track;
    let lo = 0;
    let hi = beats.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (beats[mid] <= t) lo = mid;
      else hi = mid;
    }
    return { index: lo, phase: Math.min(1, Math.max(0, (t - beats[lo]) / (beats[hi] - beats[lo] || 1))) };
  }

  // How much of the last second was in a loud part (0 to 1), so colours glide instead of jumping.
  loudness(t) {
    let loud = 0;
    for (let i = 0; i < 8; i++) {
      const at = t - i * 0.14;
      if (this.track.sections.find((s) => at >= s.start && at < s.end)?.loud) loud++;
    }
    return loud / 8;
  }

  // Gathers what the picture reacts to at time `t`.
  listen(t) {
    if (!this.track) {
      for (let i = 0; i < AUDIO_WIDTH; i++) {
        this.audio[i] = 255 * (0.24 + 0.14 * Math.sin(t * 1.3 + i * 0.09) * Math.sin(t * 0.7 + i * 0.031));
        this.audio[AUDIO_WIDTH + i] = 128 + 14 * Math.sin(t * 2 + i * 0.12);
      }
      return { uFlow: t * 0.45, uBass: 0.2, uHigh: 0.15, uBeat: 1, uPunch: 0.12, uLoud: 0.22, uDim: 0.95 };
    }
    // Peaks fall away gradually rather than flickering.
    const now = this.spectrum(t);
    const earlier = this.spectrum(t - 0.05);
    const before = this.spectrum(t - 0.1);
    const bands = now.map((v, i) => Math.max(v, earlier[i] * 0.84, before[i] * 0.68));
    const average = (from, to) => bands.slice(from, to).reduce((s, v) => s + v, 0) / (to - from);
    const from = Math.floor(t * this.track.sampleRate);
    for (let i = 0; i < AUDIO_WIDTH; i++) {
      this.audio[i] = 255 * bands[Math.floor((i * BANDS) / AUDIO_WIDTH)];
      this.audio[AUDIO_WIDTH + i] = Math.max(0, Math.min(255, 128 + 127 * this.sample(from + i * 6)));
    }
    const bass = average(0, 14);
    const loud = this.loudness(t);
    const { index, phase } = this.beatAt(t);
    return {
      // Time flows steadily, with a surge on every beat.
      uFlow: t * 0.6 + (index + 1 - (1 - phase) ** 3) * 0.14,
      uBass: bass,
      uHigh: average(60, BANDS),
      uBeat: phase,
      uPunch: bass * (0.55 + loud * 0.45) * (0.35 + 0.65 * Math.exp(-phase * 4)),
      uLoud: loud,
      uDim: 1,
    };
  }

  draw(ctx, t) {
    const { width: w, height: h } = ctx.canvas;
    const values = this.listen(t);
    if (this.wormhole) {
      this.wormhole.draw(w, h, this.audio, values);
      ctx.drawImage(this.wormhole.canvas, 0, 0);
    } else {
      ctx.fillStyle = '#080414';
      ctx.fillRect(0, 0, w, h);
    }
    if (this.track) this.caption(ctx, t, values.uLoud);
    return values;
  }

  caption(ctx, t, loud) {
    const { width: w, height: h } = ctx.canvas;
    const u = h / 720;
    const { duration, bpm, title, styleName } = this.track;
    const hue = 195 + loud * 135;
    const shade = ctx.createLinearGradient(0, 0, 0, 130 * u);
    shade.addColorStop(0, 'rgba(2, 0, 8, 0.7)');
    shade.addColorStop(1, 'rgba(2, 0, 8, 0)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, 130 * u);

    ctx.save();
    ctx.textAlign = 'left';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 10 * u;
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${27 * u}px "Segoe UI", system-ui, sans-serif`;
    let name = title;
    while (name.length > 8 && ctx.measureText(name).width > w * 0.6) name = `${name.slice(0, -2).trimEnd()}…`;
    ctx.fillText(name, 34 * u, 48 * u);
    ctx.font = `600 ${14 * u}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = `hsl(${hue} 100% 78%)`;
    ctx.letterSpacing = `${3 * u}px`;
    ctx.fillText(`${this.track.original ? 'Original' : `${styleName} remix`} · ${Math.round(bpm)} BPM`.toUpperCase(), 35 * u, 74 * u);

    const done = (w * Math.min(t, duration)) / duration;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(0, h - 4 * u, w, 4 * u);
    ctx.shadowColor = `hsl(${hue} 100% 60%)`;
    ctx.shadowBlur = 14 * u;
    ctx.fillStyle = `hsl(${hue} 100% 68%)`;
    ctx.fillRect(0, h - 4 * u, done, 4 * u);
    ctx.restore();
  }
}
