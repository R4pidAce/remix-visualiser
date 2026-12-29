// A small synthetic song with a known tempo, chords that change every bar, and louder "choruses".
// `endBpm` lets the tempo drift gradually, like a live band. `kickBeats` is the kick rhythm within a bar.
export function makeSong({ bpm = 100, endBpm = bpm, bars = 32, lead = 0, kickBeats = [0, 1, 2, 3], sampleRate = 44100 } = {}) {
  const tempoAt = (i) => bpm + ((endBpm - bpm) * i) / (bars * 4);
  const beats = [];
  const kicks = [];
  for (let i = 0, t = lead; i < bars * 4; t += 60 / tempoAt(i), i++) beats.push(t);
  const length = Math.ceil((beats[beats.length - 1] + 60 / endBpm + 0.5) * sampleRate);
  const x = new Float32Array(length);
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const roots = [110, 87.31, 130.81, 98];
  const add = (start, seconds, fn) => {
    const from = Math.round(start * sampleRate);
    for (let i = 0; i < seconds * sampleRate && from + i < length; i++) x[from + i] += fn(i / sampleRate);
  };

  for (let bar = 0; bar < bars; bar++) {
    const t0 = beats[bar * 4];
    const beat = 60 / tempoAt(bar * 4);
    const chorus = Math.floor(bar / 8) % 2 === 1;
    const root = roots[bar % 4];
    for (const ratio of [1, 2, 2.5198, 2.9966]) {
      add(t0, 4 * beat, (t) => Math.sin(2 * Math.PI * root * ratio * t) * (chorus ? 0.09 : 0.04) * Math.min(1, t * 50));
    }
    for (const k of kickBeats) {
      const at = beats[bar * 4 + Math.floor(k)] + (k % 1) * beat;
      const accent = k === 0 ? 0.8 : 0.45;
      kicks.push(at);
      add(at, 0.25, (t) => Math.sin(2 * Math.PI * (50 + 60 * Math.exp(-t * 30)) * t) * Math.exp(-t * 14) * accent);
    }
    for (let b = 0; b < 4; b++) {
      const at = beats[bar * 4 + b];
      add(at + beat / 2, 0.05, (t) => noise() * Math.exp(-t * 90) * 0.12);
      add(at, beat * 0.8, (t) =>
        Math.sin(2 * Math.PI * root * (chorus ? 6 : 4) * (b % 2 ? 1.125 : 1) * t) * Math.exp(-t * 6) * (chorus ? 0.2 : 0.08));
    }
  }
  return { channels: [x, x.slice()], sampleRate, beats, kicks };
}

/** Encodes a song as a 16-bit WAV file. */
export function toWav({ channels, sampleRate }) {
  const frames = channels[0].length;
  const out = Buffer.alloc(44 + frames * 4);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + frames * 4, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(2, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 4, 28);
  out.writeUInt16LE(4, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < 2; ch++) {
      out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, channels[ch][i])) * 32767), 44 + i * 4 + ch * 2);
    }
  }
  return out;
}
