// The page background: a night sky with drifting nebula clouds, aurora ribbons and stars, which
// gently pulses and warms with the music.
import { useShader } from './wormhole.js';

const FRAGMENT = `#version 300 es
precision highp float;
out vec4 colour;
uniform vec2 uSize;
uniform float uTime, uBass, uPunch, uLoud, uScroll;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float sum = 0.0, size = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += size * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + vec2(1.7, 9.2);
    size *= 0.5;
  }
  return sum;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize.y;
  vec2 p = uv - vec2(uSize.x / uSize.y, 1.0) * 0.5;
  vec3 col = mix(vec3(0.012, 0.006, 0.035), vec3(0.035, 0.016, 0.085), uv.y);

  // Nebula: noise bent by more noise, drifting slowly (and a little as you scroll).
  vec2 drift = vec2(uTime * 0.008, uScroll * 0.25);
  vec2 bend = vec2(fbm(p * 1.4 + drift), fbm(p * 1.4 - drift + vec2(5.2, 1.3)));
  float cloud = fbm(p * 1.9 + bend * 2.2 + drift * 0.5);
  vec3 deep = mix(vec3(0.17, 0.07, 0.55), vec3(0.45, 0.04, 0.42), uLoud);
  vec3 hot = mix(vec3(0.03, 0.42, 0.62), vec3(0.80, 0.30, 0.12), uLoud);
  col += deep * smoothstep(0.36, 0.85, cloud) * (0.55 + bend.x * 0.5);
  col += hot * pow(smoothstep(0.48, 0.86, fbm(p * 2.8 + bend * 3.0 - drift)), 2.0) * 0.4;
  col *= 0.75 + 0.5 * smoothstep(0.2, 0.8, fbm(p * 4.0 + bend)); // dark dust lanes

  // Aurora ribbons with fine upright rays.
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float y = 0.34 - f * 0.27 + 0.085 * sin(p.x * (1.7 + f * 0.6) + uTime * (0.09 + 0.03 * f) + f * 2.3)
            + 0.14 * (fbm(vec2(p.x * 1.6 + uTime * 0.035, f * 4.0)) - 0.5);
    float d = p.y - y;
    float band = exp(-d * d * (d > 0.0 ? 55.0 : 1400.0));
    float rays = 0.35 + 0.65 * noise(vec2(p.x * 46.0 + f * 9.0 + sin(uTime * 0.2), uTime * 0.25)) * noise(vec2(p.x * 13.0 - uTime * 0.1, f));
    vec3 tint = i == 0 ? mix(vec3(0.10, 0.85, 0.95), vec3(1.0, 0.55, 0.20), uLoud)
              : i == 1 ? mix(vec3(0.45, 0.30, 1.00), vec3(1.0, 0.15, 0.55), uLoud)
              : mix(vec3(0.85, 0.20, 0.75), vec3(0.55, 0.20, 1.00), uLoud);
    col += tint * band * rays * (0.17 + uBass * 0.16 + uPunch * 0.12);
  }

  // Three layers of twinkling stars; the nearest drift fastest.
  for (int layer = 0; layer < 3; layer++) {
    float l = float(layer);
    float cells = 26.0 - l * 7.0;
    vec2 g = (uv + vec2(uTime * 0.0016 * (l + 1.0), uScroll * 0.06 * (l + 1.0))) * cells;
    vec2 id = floor(g);
    float h = hash(id + l * 17.0);
    if (h < 0.74) continue;
    vec2 offset = vec2(hash(id + 3.1), hash(id + 7.7)) * 0.7 - 0.35;
    vec2 at = fract(g) - 0.5 - offset;
    float radius = (0.6 + l * 0.45) * (0.6 + hash(id + 11.0)) * cells / uSize.y;
    float twinkle = 0.55 + 0.45 * sin(uTime * (0.6 + 2.5 * hash(id + 5.0)) + h * 40.0);
    float glow = exp(-dot(at, at) / (radius * radius));
    // The brightest get a soft cross-shaped flare.
    if (h > 0.985) glow += 0.35 * exp(-abs(at.x) / radius * 1.6) * exp(-abs(at.y) / radius * 0.14)
                         + 0.35 * exp(-abs(at.y) / radius * 1.6) * exp(-abs(at.x) / radius * 0.14);
    col += mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.82, 0.9), hash(id + 9.0)) * glow * twinkle * (0.55 + l * 0.2 + uPunch * 0.6);
  }

  col *= 1.0 - 0.45 * smoothstep(0.45, 1.25, length(p * vec2(0.75, 1.0)));
  col = col / (1.0 + col * 0.35);
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  colour = vec4(col, 1.0);
}`;

/** Animates `canvas` as the page background. Returns a function to call every frame with the music's levels. */
export function createBackdrop(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
  const program = gl && useShader(gl, FRAGMENT);
  if (!program) {
    canvas.remove();
    return () => {};
  }
  const uniform = Object.fromEntries(
    ['uSize', 'uTime', 'uBass', 'uPunch', 'uLoud', 'uScroll'].map((name) => [name, gl.getUniformLocation(program, name)]),
  );
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const level = { uBass: 0, uPunch: 0, uLoud: 0 };
  let drawnAt = -1000;

  return (music) => {
    const now = performance.now();
    // Half the frame rate is plenty for something this slow, and leaves power for the visualiser.
    if (now - drawnAt < 32 || document.fullscreenElement) return;
    // Very large screens are drawn smaller and scaled up.
    const scale = Math.min(1, 1600 / innerWidth);
    const width = Math.round(innerWidth * scale);
    const height = Math.round(canvas.clientHeight * scale);
    const resized = canvas.width !== width || canvas.height !== height;
    if (still && !resized) return;
    drawnAt = now;
    if (resized) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    // Eased, so the sky breathes with the music instead of flashing.
    level.uBass += (music.uBass - level.uBass) * 0.15;
    level.uPunch += (music.uPunch - level.uPunch) * 0.3;
    level.uLoud += (music.uLoud - level.uLoud) * 0.05;
    gl.uniform2f(uniform.uSize, width, height);
    gl.uniform1f(uniform.uTime, still ? 40 : now / 1000);
    gl.uniform1f(uniform.uScroll, still ? 0 : scrollY / innerHeight);
    for (const [name, value] of Object.entries(level)) gl.uniform1f(uniform[name], value);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
