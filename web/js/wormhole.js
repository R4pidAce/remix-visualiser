// The picture itself: a fragment shader that draws a glowing wormhole which reacts to the music.
// Everything is computed from its inputs, so the same moment always gives the same frame.

const VERTEX = `#version 300 es
void main() {
  // One triangle big enough to cover the whole picture.
  gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
out vec4 colour;
uniform vec2 uSize;
uniform float uFlow, uBass, uHigh, uBeat, uPunch, uLoud, uDim;
uniform sampler2D uAudio; // top row: spectrum, bottom row: waveform

const float PI = 3.14159265;

float hash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float hash3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float sum = 0.0, size = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += size * noise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    size *= 0.5;
  }
  return sum;
}

// Cool blues and cyan in calm parts; magenta and gold when the song gets loud.
vec3 ramp(float x) {
  vec3 a = mix(vec3(0.06, 0.03, 0.30), vec3(0.24, 0.01, 0.28), uLoud);
  vec3 b = mix(vec3(0.28, 0.16, 0.95), vec3(0.95, 0.07, 0.50), uLoud);
  vec3 c = mix(vec3(0.10, 0.88, 1.00), vec3(1.00, 0.60, 0.16), uLoud);
  return x < 0.5 ? mix(a, b, x * 2.0) : mix(b, c, x * 2.0 - 1.0);
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uSize) / uSize.y;
  float r = length(p);
  float a = atan(p.y, p.x);

  // The wormhole: clouds wound into a spiral that tightens and pours into the middle.
  float depth = 0.26 / (r + 0.05);
  float swirl = a + depth * 0.9 + 1.7 * log(r + 0.06) + uFlow * 0.22;
  vec3 q = vec3(cos(swirl) * 1.5, sin(swirl) * 1.5, depth * 1.1 - uFlow * 0.55);
  float n = fbm(q);
  float m = fbm(q * 2.0 + vec3(n * 2.4, n * 1.8, 0.0));
  float arms = pow(0.5 + 0.5 * sin(swirl * 4.0 + n * 5.0), 4.0);
  float fade = smoothstep(0.06, 0.34, r) * (1.0 - 0.6 * smoothstep(0.45, 1.05, r));
  float cloud = smoothstep(0.38, 0.82, m) * 0.85 + arms * m * m * 1.6;
  vec3 col = ramp(clamp(n * 1.5 - 0.3 + arms * 0.25, 0.0, 1.0)) * cloud * fade * (0.7 + uPunch * 0.9);
  col += ramp(0.95) * pow(max(0.0, m - 0.56) * 2.6, 3.0) * fade * (0.5 + uHigh * 2.0);
  col += ramp(0.5) * arms * smoothstep(0.5, 0.75, n) * fade * 0.25;

  // Stars with bright heads and fading tails, spiralling in on three layers.
  for (int layer = 0; layer < 3; layer++) {
    float l = float(layer);
    float count = 80.0 + l * 55.0;
    float around = (a + 0.55 * log(r + 0.06) + uFlow * (0.05 + 0.02 * l)) / (2.0 * PI) * count;
    float h = hash2(vec2(mod(floor(around), count), l * 7.0 + 3.0));
    if (h < 0.4) continue;
    float far = fract(h * 13.1 - uFlow * (0.07 + 0.035 * l) * (0.5 + h));
    float at = 0.07 + far * far * 1.1;
    float streak = (0.006 + 0.13 * far * far * fract(h * 7.3)) * (0.6 + uPunch * 1.6);
    float tail = clamp((r - at) / streak, 0.0, 1.0);
    float along = max(0.0, abs(r - at - streak * 0.5) - streak * 0.5);
    float across = abs(fract(around) - 0.5) / count * 2.0 * PI * r;
    float d = length(vec2(along, across));
    float width = 0.0008 + 0.0022 * fract(h * 31.7) * (1.0 - tail);
    float head = exp(-length(vec2(r - at, across)) * 380.0);
    float shine = smoothstep(0.0, 0.25, far) * (1.0 - smoothstep(0.85, 1.0, far));
    col += mix(vec3(0.85, 0.92, 1.0), ramp(h), 0.5) * (smoothstep(width, 0.0, d) * (1.0 - tail * 0.9) + head * 0.7) * shine;
  }

  // The core, with the spectrum standing around it.
  float core = 0.165 + uBass * 0.022 + uPunch * 0.016;
  col *= 1.0 - 0.9 * smoothstep(core + 0.03, core - 0.02, r);
  float side = abs(atan(p.x, -p.y)) / PI; // 0 at the bottom, 1 at the top, mirrored left and right
  float bar = (floor(side * 90.0) + 0.5) / 90.0;
  float level = texture(uAudio, vec2(bar, 0.25)).r;
  float reach = 0.004 + pow(level, 1.8) * 0.19;
  float out_ = r - core - 0.014;
  float d = length(vec2(max(0.0, abs(side - bar) * PI * r - 0.0019), max(0.0, max(-out_, out_ - reach))));
  vec3 barColour = ramp(0.3 + bar * 0.7) + 0.22;
  col += barColour * (smoothstep(0.0024, 0.0, d) * (0.6 + level) + exp(-d * 110.0) * 0.22 * level);

  col += ramp(0.6) * exp(-r * r / (core * core * 0.22)) * (0.18 + uPunch * 0.85);
  float rim = abs(r - core);
  col += (ramp(0.9) + 0.25) * exp(-rim * 240.0) * 0.85 + ramp(0.7) * exp(-rim * 24.0) * (0.2 + uPunch * 0.55);

  float wave = texture(uAudio, vec2(side, 0.75)).r * 2.0 - 1.0;
  float line = abs(r - core * (0.72 + wave * 0.24));
  col += mix(vec3(1.0), ramp(0.85), 0.35) * (exp(-line * 420.0) * 0.75 + exp(-line * 60.0) * 0.1);

  // A shockwave leaves the core on every beat.
  float shock = abs(r - core - uBeat * 0.8);
  col += ramp(0.8) * (exp(-shock * 70.0) + exp(-shock * 14.0) * 0.25) * pow(1.0 - uBeat, 2.5) * uPunch * 1.3;

  // Finish: darkened edges, soft highlight roll-off and a little dither to stop colour banding.
  col *= 1.0 - 0.72 * smoothstep(0.5, 1.15, length(p * vec2(0.82, 1.1)));
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col += (hash2(gl_FragCoord.xy) - 0.5) / 255.0;
  colour = vec4(col * uDim, 1.0);
}`;

export const AUDIO_WIDTH = 256;

/** Compiles the full-screen shader `fragment` and makes it current. Returns `null` if it won't build. */
export function useShader(gl, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error('Shader:', gl.getAttachedShaders(program).map((s) => gl.getShaderInfoLog(s)).join('\n'));
    return null;
  }
  gl.useProgram(program);
  return program;
}

/** Draws the wormhole on its own WebGL canvas, or returns `null` if the browser can't. */
export function createWormhole() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!gl) return null;
  const program = useShader(gl, FRAGMENT);
  if (!program) return null;

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);

  const uniforms = new Map();
  const location = (name) => {
    if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name));
    return uniforms.get(name);
  };

  return {
    canvas,
    /** `audio` holds two rows of AUDIO_WIDTH bytes: the spectrum, then the waveform. */
    draw(width, height, audio, values) {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, AUDIO_WIDTH, 2, 0, gl.RED, gl.UNSIGNED_BYTE, audio);
      gl.uniform2f(location('uSize'), width, height);
      for (const [name, value] of Object.entries(values)) gl.uniform1f(location(name), value);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
