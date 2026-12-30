// The song as a picture: it runs clockwise from 12 o'clock, loud parts reach further out and glow warmer,
// bass pushes inward and every beat is marked round the edge. The same remix always draws the same poster.
import { random } from './engine/synth.js';

const WIDTH = 2400;
const HEIGHT = 3200;
const SLICES = 600;

// Spreads a song's loudness over 0..1. Modern records are squashed flat, so the quietest and loudest
// few percent set the ends of the scale.
function spread(values) {
  const sorted = Float32Array.from(values).sort();
  const low = sorted[Math.floor(sorted.length * 0.04)];
  const high = sorted[Math.floor(sorted.length * 0.97)];
  return values.map((v) => (high - low > 1e-4 ? Math.min(1, Math.max(0, (v - low) / (high - low))) : 0.5));
}

/** How loud and how bassy each slice of the song is, both from 0 to 1. */
export function shapeOf(channels, sampleRate, slices = SLICES) {
  const [left, right = left] = channels;
  const loud = new Float32Array(slices);
  const bass = new Float32Array(slices);
  const smooth = 1 - Math.exp((-2 * Math.PI * 140) / sampleRate); // keeps what's below about 140 Hz
  let low = 0;
  for (let s = 0; s < slices; s++) {
    const from = Math.floor((s * left.length) / slices);
    const to = Math.floor(((s + 1) * left.length) / slices);
    let all = 0;
    let deep = 0;
    for (let i = from; i < to; i++) {
      const v = (left[i] + right[i]) / 2;
      low += smooth * (v - low);
      all += v * v;
      deep += low * low;
    }
    const count = Math.max(1, to - from);
    loud[s] = Math.sqrt(all / count);
    bass[s] = Math.sqrt(deep / count);
  }
  // A second or two either side, so verses and choruses show as bands rather than every beat jittering.
  const reach = Math.round(slices / 150);
  const sections = loud.map((_, i) => {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - reach); j <= Math.min(slices - 1, i + reach); j++, count++) sum += loud[j];
    return sum / count;
  });
  return { loud: spread(sections), bass: spread(bass), detail: spread(loud) };
}

// Quiet is blue, then violet, pink and gold.
const STOPS = [[0, 56, 130, 255], [0.35, 122, 92, 255], [0.65, 255, 62, 165], [1, 255, 204, 92]];

function colour(level, alpha = 1) {
  const i = Math.max(1, STOPS.findIndex((s) => s[0] >= level));
  const [a, b] = [STOPS[i - 1], STOPS[i]];
  const mix = (level - a[0]) / (b[0] - a[0]);
  const part = (k) => Math.round(a[k] + (b[k] - a[k]) * mix);
  return `rgba(${part(1)}, ${part(2)}, ${part(3)}, ${alpha})`;
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// The title on at most two lines, shrunk until it fits.
function titleLines(ctx, title, width) {
  for (let size = 128; ; size -= 8) {
    ctx.font = `700 ${size}px "Segoe UI", system-ui, sans-serif`;
    const lines = [''];
    for (const word of title.split(/\s+/)) {
      const joined = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
      if (!lines[lines.length - 1] || ctx.measureText(joined).width <= width) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    if ((lines.length <= 2 && lines.every((l) => ctx.measureText(l).width <= width)) || size <= 64) {
      return { size, lines: lines.slice(0, 2) };
    }
  }
}

export function drawPoster(canvas, track) {
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d', { alpha: false });
  const { duration, title, styleName, bpm, beats } = track;
  const { loud, bass, detail } = shapeOf(track.channels, track.sampleRate);
  const cx = WIDTH / 2;
  const cy = 1270;
  const angle = (part) => part * Math.PI * 2 - Math.PI / 2;
  const at = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  const line = (a, from, to, style, width) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(...at(a, from));
    ctx.lineTo(...at(a, to));
    ctx.stroke();
  };
  const average = loud.reduce((s, v) => s + v, 0) / loud.length;

  // Night sky, tinted by the song.
  ctx.fillStyle = '#06040f';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const sky = ctx.createRadialGradient(cx, cy, 0, cx, cy, 2000);
  sky.addColorStop(0, colour(average, 0.3));
  sky.addColorStop(0.55, 'rgba(36, 14, 74, 0.35)');
  sky.addColorStop(1, 'rgba(6, 4, 15, 0)');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const seed = [...`${title}|${styleName}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, Math.round(duration * 1000));
  const rnd = random(seed);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(226, 222, 255, ${0.1 + rnd() ** 3 * 0.8})`;
    ctx.beginPath();
    ctx.arc(rnd() * WIDTH, rnd() * HEIGHT, 0.8 + rnd() ** 4 * 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Loudness reaching out, bass reaching in.
  const base = 470;
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < loud.length; i++) {
    const a = angle((i + 0.5) / loud.length);
    const level = loud[i];
    const end = base + 30 + (level ** 1.5 * 0.8 + detail[i] * 0.2) * 500;
    line(a, base, end, colour(level, 0.13), 17);
    line(a, base, end, colour(level, 0.92), 3.4);
    ctx.fillStyle = colour(level);
    ctx.beginPath();
    ctx.arc(...at(a, end + 12), 2.4 + level * 2.6, 0, Math.PI * 2);
    ctx.fill();
    line(a, base - 22, base - 26 - bass[i] ** 2 * 190, colour(bass[i] * 0.6, 0.55), 2.6);
  }

  // Beats round the edge, with a longer mark at the start of each bar.
  beats.forEach((t, i) => {
    if (t < 0 || t > duration) return;
    const bar = i % 4 === track.downbeat % 4;
    line(angle(t / duration), 1062, bar ? 1100 : 1080, `rgba(214, 206, 255, ${bar ? 0.75 : 0.35})`, bar ? 3 : 2);
  });
  ctx.globalCompositeOperation = 'source-over';

  // The start of the song.
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 1112);
  ctx.lineTo(cx - 17, cy - 1144);
  ctx.lineTo(cx + 17, cy - 1144);
  ctx.fill();

  // Centre: a ring and the speed.
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, 250);
  core.addColorStop(0, colour(average, 0.55));
  core.addColorStop(1, 'rgba(6, 4, 15, 0)');
  ctx.fillStyle = core;
  ctx.fillRect(cx - 250, cy - 250, 500, 500);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 250, 0, Math.PI * 2);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = '700 170px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(String(Math.round(bpm)), cx, cy + 45);
  ctx.font = '600 44px "Segoe UI", system-ui, sans-serif';
  ctx.letterSpacing = '14px';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.fillText('BPM', cx + 7, cy + 120);

  // Words underneath.
  ctx.letterSpacing = '0px';
  const { size, lines } = titleLines(ctx, title, WIDTH - 300);
  ctx.fillStyle = '#fff';
  lines.forEach((text, i) => ctx.fillText(text, cx, 2610 + i * size * 1.18, WIDTH - 300));
  const under = 2610 + (lines.length - 1) * size * 1.18;
  ctx.font = '600 54px "Segoe UI", system-ui, sans-serif';
  ctx.letterSpacing = '12px';
  ctx.fillStyle = colour(0.65);
  ctx.fillText(`${styleName} remix · ${clock(duration)}`.toUpperCase(), cx, under + 130);

  // What the colours mean.
  const key = ctx.createLinearGradient(cx - 320, 0, cx + 320, 0);
  for (const [stop] of STOPS) key.addColorStop(stop, colour(stop));
  ctx.fillStyle = key;
  ctx.fillRect(cx - 320, under + 230, 640, 10);
  ctx.font = '500 36px "Segoe UI", system-ui, sans-serif';
  ctx.letterSpacing = '4px';
  ctx.fillStyle = 'rgba(214, 206, 255, 0.65)';
  ctx.textAlign = 'right';
  ctx.fillText('QUIET', cx - 350, under + 248);
  ctx.textAlign = 'left';
  ctx.fillText('LOUD', cx + 350, under + 248);
  ctx.textAlign = 'center';
  ctx.fillText('remixvisualiser.com', cx, HEIGHT - 90);
}

/** The poster for a finished remix, as a PNG file. */
export function makePoster(track) {
  const canvas = document.createElement('canvas');
  drawPoster(canvas, track);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This device could not create the picture.'))), 'image/png');
  });
}
