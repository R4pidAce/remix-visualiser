// The song as a picture: it runs clockwise from 12 o'clock, loud parts reach further out and glow brighter,
// and every beat is marked round the edge. With cover art, the cover sits in the middle and lends its
// colours; without it, the bass pushes inward around the speed.
import { random } from './engine/synth.js';

const WIDTH = 2400;
const HEIGHT = 3200;
const SLICES = 600;
const CX = WIDTH / 2;
const CY = 1260;
const BASE = 470; // radius the spikes grow from
const ART = 440;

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

// Colour stops from quiet to loud: blue, violet, pink and gold.
const NIGHT = [[0, 56, 130, 255], [0.35, 122, 92, 255], [0.65, 255, 62, 165], [1, 255, 204, 92]];

function toHsl(r, g, b) {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const top = max * 255;
  const h = top === r ? (g - b) / (255 * d) : top === g ? 2 + (b - r) / (255 * d) : 4 + (r - g) / (255 * d);
  return [(h * 60 + 360) % 360, Math.min(1, s), l];
}

function toRgb(h, s, l) {
  const part = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [part(0), part(8), part(4)];
}

/** Colour stops made from a picture's strongest colours, brightened to show on a dark background. */
export function paletteOf(pixels) {
  const bins = Array.from({ length: 12 }, () => ({ weight: 0, x: 0, y: 0, light: 0 }));
  let total = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const [h, s, l] = toHsl(pixels[i], pixels[i + 1], pixels[i + 2]);
    const weight = s * (1 - Math.abs(2 * l - 1)); // how colourful it looks
    if (weight < 0.18) continue;
    const bin = bins[Math.floor(h / 30) % 12];
    bin.weight += weight;
    bin.x += Math.cos((h * Math.PI) / 180) * weight;
    bin.y += Math.sin((h * Math.PI) / 180) * weight;
    bin.light += l * weight;
    total += weight;
  }
  // A black and white cover gets silvery colours to match.
  if (total < (pixels.length / 4) * 0.02) return [[0, 110, 122, 160], [0.35, 150, 160, 196], [0.65, 208, 214, 236], [1, 255, 255, 255]];

  const picked = [];
  for (const bin of [...bins].sort((a, b) => b.weight - a.weight)) {
    if (bin.weight < total * 0.06 || picked.length === 3) break;
    const hue = ((Math.atan2(bin.y, bin.x) * 180) / Math.PI + 360) % 360;
    if (picked.every((p) => Math.abs(((hue - p.hue + 540) % 360) - 180) > 35)) picked.push({ hue, light: bin.light / bin.weight });
  }
  picked.sort((a, b) => a.light - b.light); // the cover's darker colour marks the quiet parts
  const [a, b = { hue: a.hue + 25 }, c = { hue: b.hue + 20 }] = picked;
  return [[0, a.hue, 0.54], [0.35, a.hue + 10, 0.62], [0.65, b.hue, 0.64], [1, c.hue, 0.76]]
    .map(([at, hue, light]) => [at, ...toRgb((hue + 360) % 360, 0.9, light)]);
}

/** Whether two pictures (RGBA pixels of the same size) show the same artwork, give or take print quality. */
export function sameArtwork(a, b) {
  const greys = (pixels) => {
    const out = [];
    for (let i = 0; i < pixels.length; i += 4) out.push(0.3 * pixels[i] + 0.6 * pixels[i + 1] + 0.1 * pixels[i + 2]);
    const mean = out.reduce((s, v) => s + v, 0) / out.length;
    const spreadOf = Math.sqrt(out.reduce((s, v) => s + (v - mean) ** 2, 0) / out.length) || 1;
    return out.map((v) => (v - mean) / spreadOf); // ignores differences in brightness and contrast
  };
  const [x, y] = [greys(a), greys(b)];
  return x.reduce((s, v, i) => s + v * y[i], 0) / x.length > 0.75;
}

function colourFrom(stops) {
  return (level, alpha = 1) => {
    const i = Math.max(1, stops.findIndex((s) => s[0] >= level));
    const [a, b] = [stops[i - 1], stops[i]];
    const mix = (level - a[0]) / (b[0] - a[0]);
    const part = (k) => Math.round(a[k] + (b[k] - a[k]) * mix);
    return `rgba(${part(1)}, ${part(2)}, ${part(3)}, ${alpha})`;
  };
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// The middle square of a picture, drawn at any size.
function drawSquare(ctx, image, x, y, size) {
  const side = Math.min(image.width, image.height);
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, x, y, size, size);
}

// A heavy blur by shrinking and growing again (canvas blur filters don't work on every phone).
function blurred(image) {
  let source = image;
  for (const size of [20, 80, 320]) {
    const step = document.createElement('canvas');
    step.width = step.height = size;
    const ctx = step.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    drawSquare(ctx, source, 0, 0, size);
    source = step;
  }
  return source;
}

// The title on at most two lines, shrunk until it fits.
function titleLines(ctx, title, width) {
  for (let size = 136; ; size -= 8) {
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

/**
 * @param {object} track the finished remix
 * @param {{artist?: string, song?: string, cover?: ImageBitmap|null}} [look]
 */
export function drawPoster(canvas, track, { artist = '', song = track.title, cover = null } = {}) {
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingQuality = 'high';
  const { duration, styleName, bpm, beats } = track;
  const { loud, bass, detail } = shapeOf(track.channels, track.sampleRate);
  const average = loud.reduce((s, v) => s + v, 0) / loud.length;

  let stops = NIGHT;
  if (cover) {
    const sample = document.createElement('canvas');
    sample.width = sample.height = 48;
    const small = sample.getContext('2d', { willReadFrequently: true });
    drawSquare(small, cover, 0, 0, 48);
    stops = paletteOf(small.getImageData(0, 0, 48, 48).data);
  }
  const colour = colourFrom(stops);

  const angle = (part) => part * Math.PI * 2 - Math.PI / 2;
  const at = (a, r) => [CX + Math.cos(a) * r, CY + Math.sin(a) * r];
  const line = (a, from, to, style, width) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(...at(a, from));
    ctx.lineTo(...at(a, to));
    ctx.stroke();
  };
  const circle = (r) => {
    ctx.beginPath();
    ctx.arc(CX, CY, r, 0, Math.PI * 2);
  };
  const glow = (inner, outer, ...colours) => {
    const g = ctx.createRadialGradient(CX, CY, inner, CX, CY, outer);
    colours.forEach((c, i) => g.addColorStop(i / (colours.length - 1), c));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  };

  // Background: the cover, blurred and dimmed, or a night sky tinted by the song.
  ctx.fillStyle = '#06040f';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (cover) {
    ctx.drawImage(blurred(cover), (WIDTH - HEIGHT) / 2, 0, HEIGHT, HEIGHT);
    ctx.fillStyle = 'rgba(5, 3, 14, 0.66)';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    glow(500, 2100, 'rgba(5, 3, 14, 0)', 'rgba(5, 3, 14, 0.72)');
  } else {
    glow(0, 2000, colour(average, 0.3), 'rgba(36, 14, 74, 0.35)', 'rgba(6, 4, 15, 0)');
  }
  const seed = [...`${track.title}|${styleName}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, Math.round(duration * 1000));
  const rnd = random(seed);
  for (let i = 0; i < (cover ? 450 : 900); i++) {
    ctx.fillStyle = `rgba(226, 222, 255, ${0.1 + rnd() ** 3 * 0.8})`;
    ctx.beginPath();
    ctx.arc(rnd() * WIDTH, rnd() * HEIGHT, 0.8 + rnd() ** 4 * 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // A shadow behind the circle keeps it clear of a busy cover.
  if (cover) glow(ART, 1150, 'rgba(4, 2, 12, 0.7)', 'rgba(4, 2, 12, 0)');

  // Loudness reaching out (and, without a cover, bass reaching in).
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < loud.length; i++) {
    const a = angle((i + 0.5) / loud.length);
    const level = loud[i];
    const end = BASE + 30 + (level ** 1.5 * 0.8 + detail[i] * 0.2) * 500;
    line(a, BASE, end, colour(level, 0.13), 17);
    line(a, BASE, end, colour(level, 0.92), 3.4);
    ctx.fillStyle = colour(level);
    ctx.beginPath();
    ctx.arc(...at(a, end + 12), 2.4 + level * 2.6, 0, Math.PI * 2);
    ctx.fill();
    if (!cover) line(a, BASE - 22, BASE - 26 - bass[i] ** 2 * 190, colour(bass[i] * 0.6, 0.55), 2.6);
  }

  // Beats round the edge, with a longer mark at the start of each bar.
  beats.forEach((t, i) => {
    if (t < 0 || t > duration) return;
    const bar = i % 4 === (track.downbeat ?? 0) % 4;
    line(angle(t / duration), 1062, bar ? 1100 : 1080, `rgba(230, 224, 255, ${bar ? 0.75 : 0.35})`, bar ? 3 : 2);
  });
  ctx.globalCompositeOperation = 'source-over';

  // The start of the song.
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(CX, CY - 1112);
  ctx.lineTo(CX - 17, CY - 1144);
  ctx.lineTo(CX + 17, CY - 1144);
  ctx.fill();

  ctx.textAlign = 'center';
  if (cover) {
    ctx.save();
    ctx.shadowColor = colour(0.65, 0.9);
    ctx.shadowBlur = 90;
    circle(ART);
    ctx.fillStyle = '#06040f';
    ctx.fill();
    ctx.restore();
    ctx.save();
    circle(ART);
    ctx.clip();
    drawSquare(ctx, cover, CX - ART, CY - ART, ART * 2);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 7;
    circle(ART);
    ctx.stroke();
  } else {
    glow(0, 250, colour(average, 0.55), 'rgba(6, 4, 15, 0)');
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 3;
    circle(250);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '700 170px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(String(Math.round(bpm)), CX, CY + 45);
    ctx.font = '600 44px "Segoe UI", system-ui, sans-serif';
    ctx.letterSpacing = '14px';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.fillText('BPM', CX + 7, CY + 120);
  }

  // Words underneath: artist, song, then how it was remixed.
  let y = 2520;
  if (artist) {
    ctx.font = '600 58px "Segoe UI", system-ui, sans-serif';
    ctx.letterSpacing = '16px';
    ctx.fillStyle = colour(0.82);
    ctx.fillText(artist.toUpperCase(), CX, y, WIDTH - 300);
    y += 150;
  } else {
    y += 90;
  }
  ctx.letterSpacing = '0px';
  const { size, lines } = titleLines(ctx, song, WIDTH - 300);
  ctx.fillStyle = '#fff';
  lines.forEach((text, i) => ctx.fillText(text, CX, y + i * size * 1.15, WIDTH - 300));
  y += (lines.length - 1) * size * 1.15 + 120;
  ctx.font = '600 48px "Segoe UI", system-ui, sans-serif';
  ctx.letterSpacing = '10px';
  ctx.fillStyle = 'rgba(232, 228, 255, 0.82)';
  ctx.fillText(`${styleName} remix${cover ? ` · ${Math.round(bpm)} BPM` : ''} · ${clock(duration)}`.toUpperCase(), CX, y, WIDTH - 260);

  // What the colours mean.
  y += 100;
  const key = ctx.createLinearGradient(CX - 320, 0, CX + 320, 0);
  for (const [stop] of stops) key.addColorStop(stop, colour(stop));
  ctx.fillStyle = key;
  ctx.fillRect(CX - 320, y, 640, 10);
  ctx.font = '500 36px "Segoe UI", system-ui, sans-serif';
  ctx.letterSpacing = '4px';
  ctx.fillStyle = 'rgba(214, 206, 255, 0.65)';
  ctx.textAlign = 'right';
  ctx.fillText('QUIET', CX - 350, y + 18);
  ctx.textAlign = 'left';
  ctx.fillText('LOUD', CX + 350, y + 18);
  ctx.textAlign = 'center';
  ctx.fillText('remixvisualiser.com', CX, HEIGHT - 90);
}

/** The poster for a finished remix, as a JPEG file. */
export function makePoster(track, look) {
  const canvas = document.createElement('canvas');
  drawPoster(canvas, track, look);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This device could not create the picture.'))), 'image/jpeg', 0.93);
  });
}
