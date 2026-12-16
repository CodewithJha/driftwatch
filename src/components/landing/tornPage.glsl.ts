export const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

// Left half of u_page is the page as it was, the right half as it is now.
export const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform sampler2D u_page;
uniform vec2 u_res;
uniform vec2 u_pointer;
uniform vec2 u_click;
uniform float u_time;
uniform float u_tear;
uniform float u_hit;
uniform float u_crackY;

const vec3 SIGNAL = vec3(1.0, 0.357, 0.122);
const vec3 TAPE = vec3(1.0, 0.824, 0.247);
const vec3 BONE = vec3(0.925, 0.906, 0.839);

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float vnoise(float x) {
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash(i), hash(i + 1.0), f);
}
vec3 page(vec2 p, float half_) {
  return texture2D(u_page, vec2(clamp(p.x, 0.002, 0.998) * 0.5 + half_, clamp(p.y, 0.0, 1.0))).rgb;
}

void main() {
  vec2 uv = v_uv;
  float asp = u_res.x / u_res.y;
  float t = u_time;

  uv.x += sin(uv.y * 5.0 + t * 0.9) * 0.004 + sin(uv.y * 13.0 - t * 1.7) * 0.0015;
  uv.y += sin(uv.x * 4.0 + t * 0.7) * 0.004;

  vec2 dp = (uv - u_pointer) * vec2(asp, 1.0);
  float pull = exp(-dot(dp, dp) * 14.0) * u_tear;
  uv -= (uv - u_pointer) * pull * 0.07;

  vec2 dc = (v_uv - u_click) * vec2(asp, 1.0);
  float rd = length(dc);
  float ring = exp(-pow((rd - (1.0 - u_hit) * 1.1) * 14.0, 2.0)) * u_hit;
  uv += dc / (rd + 0.001) * ring * 0.03 * vec2(1.0 / asp, 1.0);

  float cy = u_crackY + (u_pointer.y - u_crackY) * 0.35 * u_tear;
  float dy = uv.y - cy;
  float energy = 0.45 + u_tear * 0.9 + u_hit * 2.2 + 0.15 * sin(t * 1.3);
  float range = 0.1 + 0.08 * energy;
  float fall = clamp(1.0 - abs(dy) / range, 0.0, 1.0);
  float band = floor(dy * 45.0);
  float tick = floor(t * 9.0);
  uv.x += (hash(band * 3.1 + tick) - 0.5) * 0.07 * fall * fall * energy * (1.0 + u_hit * 3.0);

  float zig = (vnoise(uv.x * 9.0 + t * 0.3) - 0.5) * 0.03 + (vnoise(uv.x * 40.0) - 0.5) * 0.008;
  float w = 0.012 + 0.03 * energy;
  float d = abs(dy + zig) - w;

  vec2 ca = vec2(0.006 + 0.01 * u_hit, 0.0) * fall;
  vec3 base = vec3(page(uv + ca, 0.0).r, page(uv, 0.0).g, page(uv - ca, 0.0).b);
  vec3 inner = page(uv, 0.5) * 1.1;
  inner += SIGNAL * 0.1 * (sin(uv.y * 400.0 + t * 20.0) * 0.5 + 0.5);

  float inside = 1.0 - smoothstep(0.0, 0.003, d);
  float glow = exp(-max(d, 0.0) * 55.0);
  float rim = (1.0 - smoothstep(0.002, 0.006, d)) * step(0.0, d);

  vec3 col = mix(base, inner, inside);
  col += SIGNAL * glow * (1.0 - inside) * 0.5;
  col = mix(col, TAPE, rim);
  col += SIGNAL * (u_hit * 0.12 * fall + ring * 0.3);
  col += BONE * 0.05 * step(0.92, fract(dy * 45.0)) * fall;
  col += BONE * 0.035 * smoothstep(0.012, 0.0, abs(v_uv.y - fract(t * 0.11)));

  vec2 vg = v_uv - 0.5;
  col *= 1.0 - 0.5 * dot(vg, vg);
  gl_FragColor = vec4(col, 1.0);
}`;
