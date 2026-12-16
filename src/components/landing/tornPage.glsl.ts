import { CRACK_Y } from "./pageLayout";

/** World size of the page; the camera sits 3 units away and the page is centred at the origin. */
export const PAGE_W = 1.52;
/** Distance from the page centre to the tear line, in world units (y up). */
export const PIVOT_Y = (0.5 - CRACK_Y) * PAGE_W;

const f = (n: number) => n.toFixed(4);

export const VERT = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

/**
 * A docs page as two torn pieces floating in space. Each piece is its own
 * plane, hinged at the tear line and pulled apart, so the halves separate in
 * depth as well as sideways. Left half of u_page is the page as it was, the
 * right half as it is now; the new text shows through the gap.
 */
export function makeFrag(particles: number): string {
  return `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D u_page;
uniform vec2 u_res;
uniform float u_time;
uniform float u_hit;
uniform float u_open;
uniform float u_tear;
uniform float u_gap;
uniform float u_ang;
uniform mat3 u_rot;
uniform vec3 u_c;
uniform vec2 u_ptr;
uniform vec2 u_click;
uniform vec2 u_shake;
uniform vec2 u_gapA;
uniform vec2 u_gapB;

const float W = ${f(PAGE_W)};
const float TV = ${f(CRACK_Y)};
const float PIV = ${f(PIVOT_Y)};
const float E = 0.02;
const float TH = 0.014;
const vec3 SIGNAL = vec3(1.0, 0.357, 0.122);
const vec3 TAPE = vec3(1.0, 0.824, 0.247);
const vec3 BONE = vec3(0.925, 0.906, 0.839);
const vec3 BG = vec3(0.043, 0.043, 0.039);

float g_pu = 0.5;

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float lnoise(float x) {
  float i = floor(x);
  return mix(hash(i), hash(i + 1.0), fract(x));
}
float jag(float u) {
  return (lnoise(u * 11.0 + 3.0) - 0.5) * 0.03 + (lnoise(u * 37.0 + 9.0) - 0.5) * 0.016 + (lnoise(u * 120.0) - 0.5) * 0.005;
}
float edgeTop(float u) { return TV - E + jag(u); }
float edgeBot(float u) { return TV + E + jag(u) * 0.8 + (lnoise(u * 29.0 + 50.0) - 0.5) * 0.012; }

vec3 pagePx(vec2 uv, float h) {
  return texture2D(u_page, vec2(clamp(uv.x, 0.002, 0.998) * 0.5 + h, clamp(uv.y, 0.0, 1.0))).rgb;
}

// Intersects the view ray with one piece; zb pushes the plane back to get the paper's thickness.
float hitPiece(vec3 o, vec3 d, float side, float zb, out vec2 uv) {
  float a = -side * u_ang;
  float c = cos(a);
  float s = sin(a);
  vec3 pv = vec3(0.0, PIV, 0.0);
  vec3 o2 = o - pv - vec3(0.0, side * u_gap, 0.0);
  o2 = vec3(o2.x, c * o2.y + s * o2.z, -s * o2.y + c * o2.z) + pv;
  vec3 d2 = vec3(d.x, c * d.y + s * d.z, -s * d.y + c * d.z);
  float t = (-zb - o2.z) / d2.z;
  vec2 q = o2.xy + t * d2.xy;
  uv = vec2(q.x / W + 0.5, 0.5 - q.y / W);
  float pull = u_tear * 0.045 * exp(-pow((uv.x - g_pu) * 3.2, 2.0)) + u_hit * 0.02;
  uv.y += side * pull;
  return t;
}
bool inTop(vec2 uv) { return uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < edgeTop(uv.x); }
bool inBot(vec2 uv) { return uv.x > 0.0 && uv.x < 1.0 && uv.y < 1.0 && uv.y > edgeBot(uv.x); }

void main() {
  float m = min(u_res.x, u_res.y);
  vec2 s = (gl_FragCoord.xy * 2.0 - u_res) / m;
  float t = u_time;
  float gy = (u_gapA.y + u_gapB.y) * 0.5;

  // Horizontal glitch bursts around the tear.
  float burst = step(0.93, hash(floor(t * 7.0))) * (0.5 + u_hit);
  s.x += (hash(floor(s.y * 28.0) + floor(t * 30.0)) - 0.5) * 0.05 * burst * exp(-abs(s.y - gy) * 5.0);
  s += u_shake;

  vec3 o = (vec3(0.0, 0.0, 3.0) - u_c) * u_rot;
  vec3 dpt = vec3(u_ptr, -3.0) * u_rot;
  vec3 pp = o + (-o.z / dpt.z) * dpt;
  vec2 puv = vec2(pp.x / W + 0.5, 0.5 - pp.y / W);
  g_pu = puv.x;
  float hl = u_tear * exp(-pow((puv.y - TV) * 7.0, 2.0));

  vec3 d = vec3(s, -3.0) * u_rot;
  vec3 p0 = o + (-o.z / d.z) * d;
  vec2 g = vec2(p0.x / W + 0.5, 0.5 - p0.y / W);

  vec2 uvT;
  vec2 uvB;
  float tT = hitPiece(o, d, 1.0, 0.0, uvT);
  float tB = hitPiece(o, d, -1.0, 0.0, uvB);
  bool hT = tT > 0.0 && inTop(uvT);
  bool hB = tB > 0.0 && inBot(uvB);
  float side = 0.0;
  vec2 uv = vec2(0.0);
  float tt = 1e9;
  if (hT) { side = 1.0; uv = uvT; tt = tT; }
  if (hB && tB < tt) { side = -1.0; uv = uvB; tt = tB; }

  vec3 col = BG;
  vec2 gc = (u_gapA + u_gapB) * 0.5;
  float flicker = 0.85 + 0.15 * sin(t * 13.0) * sin(t * 5.3);
  float heat = 0.45 + 0.7 * u_open + 0.9 * u_hit + 0.8 * hl;

  if (side != 0.0) {
    float e = side > 0.0 ? edgeTop(uv.x) : edgeBot(uv.x);
    float de = abs(uv.y - e);
    float fall = exp(-de * 16.0) * (0.4 + 0.6 * u_open + u_hit * 1.5);
    float bnd = floor(uv.y * 70.0);
    float gl = (hash(bnd * 3.1 + floor(t * 10.0)) - 0.5) * 0.035 * fall * step(0.78, hash(bnd + floor(t * 5.0))) * (1.0 + u_hit * 3.0);
    vec2 dpv = uv - puv;
    float bulge = exp(-dot(dpv, dpv) * 18.0) * u_tear;
    vec2 w = uv - dpv * bulge * 0.08;
    w.x += gl;
    float ca = (0.004 + 0.01 * u_hit + 0.004 * u_open) * fall;
    col = vec3(pagePx(w + vec2(ca, 0.0), 0.0).r, pagePx(w, 0.0).g, pagePx(w - vec2(ca, 0.0), 0.0).b);

    vec3 n = u_rot * vec3(0.0, side * sin(u_ang), cos(u_ang));
    col *= 0.82 + 0.4 * max(dot(n, normalize(vec3(-0.35, 0.55, 0.75))), 0.0);
    col += BONE * 0.07 * bulge;
    col *= mix(0.6, 1.0, smoothstep(0.0, 0.05, de));

    float fiber = hash(floor(uv.x * 420.0));
    float rimW = 0.004 + 0.007 * fiber;
    float rim = 1.0 - smoothstep(rimW * 0.5, rimW, de);
    col = mix(col, BONE * (0.72 + 0.28 * fiber), rim);
    col += (SIGNAL * 0.9 * exp(-de * 40.0) * heat + TAPE * 0.35 * exp(-de * 120.0) * heat) * (1.0 - rim) * flicker;

    float outer = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    col = mix(col, BONE * 0.55, 1.0 - smoothstep(0.0, 0.006, outer));
  } else {
    vec2 uvT2;
    vec2 uvB2;
    float tT2 = hitPiece(o, d, 1.0, TH, uvT2);
    float tB2 = hitPiece(o, d, -1.0, TH, uvB2);
    bool kT = tT2 > 0.0 && inTop(uvT2);
    bool kB = tB2 > 0.0 && inBot(uvB2);
    if (kT || kB) {
      // Paper thickness seen along the tilted edge.
      float sd = (kT && (!kB || tT2 < tB2)) ? 1.0 : -1.0;
      vec2 ev = sd > 0.0 ? uvT2 : uvB2;
      float de2 = abs(ev.y - (sd > 0.0 ? edgeTop(ev.x) : edgeBot(ev.x)));
      float fib = hash(floor(ev.x * 300.0));
      col = mix(vec3(0.2, 0.19, 0.165), BONE * (0.7 + 0.25 * fib), smoothstep(0.04, 0.0, de2));
      col += SIGNAL * exp(-de2 * 45.0) * heat * 0.6;
    } else if (uvT.x > 0.0 && uvT.x < 1.0 && uvB.x > 0.0 && uvB.x < 1.0 && uvT.y > 0.0 && uvB.y < 1.0 && tT > 0.0 && tB > 0.0) {
      // The gap: a dark void lit from the fault, with the changed line burning inside.
      float gd = max(min(uvT.y - edgeTop(uvT.x), edgeBot(uvB.x) - uvB.y), 0.0);
      float hot = exp(-gd * 30.0);
      col = vec3(0.03, 0.014, 0.008);
      col += SIGNAL * hot * heat * 0.8 * flicker;
      col += TAPE * pow(hot, 5.0) * 0.7;
      float bnd = floor(g.y * 90.0);
      float gl = (hash(bnd * 2.3 + floor(t * 9.0)) - 0.5) * 0.035 * step(0.82, hash(bnd + floor(t * 4.0))) * (0.5 + u_hit * 3.0);
      vec2 gg = g + vec2(gl, 0.0);
      float ca = 0.003 + 0.012 * u_hit;
      vec3 tx = vec3(pagePx(gg + vec2(ca, 0.0), 0.5).r, pagePx(gg, 0.5).g, pagePx(gg - vec2(ca, 0.0), 0.5).b);
      col = mix(col, tx, smoothstep(0.22, 0.4, dot(tx, vec3(0.299, 0.587, 0.114))) * 0.95);
    } else {
      // Space around the page: warm haze, a faint dot grid, the page's shadow and light leaking out of the tear.
      vec2 hz = (s - gc) * vec2(0.7, 1.0);
      col += SIGNAL * 0.07 * exp(-dot(hz, hz) * 1.1) * (0.6 + 0.5 * u_open + u_hit);
      vec2 gp = fract(s / 0.06) - 0.5;
      col += BONE * 0.03 * smoothstep(0.12, 0.06, length(gp));
      col += SIGNAL * 0.22 * exp(-abs(s.y - gy) * 9.0) * exp(-pow(s.x / 1.6, 2.0)) * (0.3 + 0.6 * u_open + 2.0 * u_hit) * flicker;
      vec2 q = abs(p0.xy - vec2(0.1, -0.14)) - vec2(W * 0.5 - 0.05);
      float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      col *= 1.0 - 0.85 * (1.0 - smoothstep(-0.05, 0.2, sd));
    }
  }

  col *= 1.0 - 0.04 * step(0.5, fract(gl_FragCoord.y / 3.0));
  col += BONE * 0.025 * smoothstep(0.02, 0.0, abs(gl_FragCoord.y / u_res.y - fract(t * 0.09)));
  col *= 1.0 + (hash(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) - 0.5) * 0.05;

  for (int i = 0; i < ${particles}; i++) {
    float fi = float(i);
    float ph = t * (0.25 + 0.4 * hash(fi * 3.1)) + hash(fi * 1.7);
    float life = fract(ph);
    float id = floor(ph) * 17.0 + fi * 5.3;
    float xr = mix(hash(id * 1.3), clamp(g_pu, 0.0, 1.0), step(0.55, hash(id * 9.1)) * u_tear);
    vec2 base = mix(u_gapA, u_gapB, xr);
    float dir = hash(id * 2.1) < 0.55 ? 1.0 : -1.0;
    float lift = (0.18 + 0.45 * hash(id * 3.7)) * (0.7 + 0.6 * u_open + 1.6 * u_hit);
    vec2 pos = base + vec2((hash(id * 5.0) - 0.5) * 0.35 * life + sin(ph * 6.0 + fi) * 0.015, dir * lift * life - 0.2 * life * life);
    float a = pow(1.0 - life, 1.6) * smoothstep(0.0, 0.05, life);
    vec2 dv = s - pos;
    if (i < 6) {
      float ang = ph * 5.0 + fi;
      vec2 r = vec2(cos(ang) * dv.x + sin(ang) * dv.y, -sin(ang) * dv.x + cos(ang) * dv.y);
      vec2 b = abs(r) - vec2(0.014, 0.008) * (0.7 + hash(id * 6.1));
      float fill = 1.0 - smoothstep(0.0, 0.003, length(max(b, 0.0)) + min(max(b.x, b.y), 0.0));
      col = mix(col, BONE * 0.8 + SIGNAL * 0.25 * (1.0 - life), fill * a);
    } else {
      float r = (0.004 + 0.007 * hash(id * 4.4)) * (1.0 - 0.5 * life) * (1.0 + u_hit);
      col += mix(TAPE, SIGNAL, life) * exp(-dot(dv, dv) / (r * r) * 1.5) * a * 1.2;
    }
  }

  float rd = length(s - u_click);
  col += SIGNAL * exp(-pow((rd - (1.0 - u_hit) * 1.4) * 12.0, 2.0)) * u_hit * 0.3;
  col += SIGNAL * u_hit * 0.08 + TAPE * u_hit * u_hit * 0.6 * exp(-abs(s.y - gy) * 14.0);
  col *= 1.0 - 0.3 * dot(s * 0.5, s * 0.5);
  gl_FragColor = vec4(col, 1.0);
}`;
}
