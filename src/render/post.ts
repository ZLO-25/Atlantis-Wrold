/** Screen-space chain: volumetric light + ambient occlusion at half size, temporal upsampling to full size, bloom, lens and film. */
import * as THREE from 'three';
import { COMMON, FS_TRI } from './glsl';
import type { MaterialKit, Uniforms } from './materials';

const VOL_FS = /* glsl */ `
${COMMON}
uniform sampler2D uDepth;
uniform mat4 uInvVP;
uniform vec2 uHalf;
in vec2 vUv;
out vec4 oCol;
vec3 world(vec2 uv) {
  float d = textureLod(uDepth, uv, 0.0).r;
  vec4 q = uInvVP * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
  return q.xyz / q.w;
}
float occ(vec3 p, vec3 n, float seed, float dist) {
  float s = 0.0, rad = clamp(1.5 / dist, 0.006, 0.20);
  for (int i = 0; i < AO_TAPS; i++) {
    float a = seed * 6.2832 + float(i) * 2.39996, r = rad * (float(i) + 0.6) / float(AO_TAPS);
    vec3 q = world(vUv + vec2(cos(a) * uHalf.y / uHalf.x, sin(a)) * r) - p;
    float d2 = dot(q, q);
    s += max(0.0, dot(q, n) - 0.035 - dist * 0.0012) / (d2 + 0.05) * smoothstep(7.0, 0.5, d2);
  }
  return clamp(1.0 - s * 1.55 / float(AO_TAPS), 0.0, 1.0);
}
void main() {
  vec2 at = vUv - 0.5 / vec2(textureSize(uDepth, 0));       // the full-size pixel that speaks for this half-size one, never the seam between four
  float z = textureLod(uDepth, at, 0.0).r;
  vec3 p = world(at), r = p - uCam;
  float dist = length(r), seed = ign(gl_FragCoord.xy + 5.588238 * uFrame);
  vec3 d = r / dist;
  float ao = 1.0;
  if (z < 0.99999 && dist < 90.0) {
    vec2 e = 1.0 / uHalf;
    vec3 dx1 = world(at + vec2(e.x, 0.0)) - p, dx2 = p - world(at - vec2(e.x, 0.0));
    vec3 dy1 = world(at + vec2(0.0, e.y)) - p, dy2 = p - world(at - vec2(0.0, e.y));
    vec3 n = normalize(cross(dot(dx1, dx1) < dot(dx2, dx2) ? dx1 : dx2, dot(dy1, dy1) < dot(dy2, dy2) ? dy1 : dy2));
    ao = mix(1.0, occ(p, n, seed, dist), exp(-dist * 0.022));
  }
  // shafts: sunlight chopped up by waves and buildings, plus halos of the glow field
  float far = min(dist, 150.0), m = max(dot(d, uSun), 0.0);
  float ph = 0.16 + 0.75 * pow(m, 4.0) + 1.0 * pow(m, 24.0);
  vec3 sum = vec3(0.0);
  float prev = 0.0, wk = fract(uTime / 9.0) * 32.0, wf = fract(wk);
  wk = floor(wk);
  vec4 q0 = uShadowM * vec4(uCam, 1.0), q1 = uShadowM * vec4(uCam + d, 1.0) - q0;
  for (int i = 0; i < VOL_STEPS; i++) {
    float k = (float(i) + seed) / float(VOL_STEPS), t = far * pow(k, 1.55);
    float dt = t - prev;
    prev = t;
    vec3 x = uCam + d * t;
    if (x.y > SURF) break;
    vec3 s = (q0 + q1 * t).xyz * 0.5 + 0.5;
    float lit = 1.0;
    if (all(greaterThan(s.xy, vec2(0.002))) && all(lessThan(s.xy, vec2(0.998)))) lit = texture(uShadow, vec3(s.xy, s.z - 0.0006));
    vec2 uv = causUv(x) * 0.42;
    float c = mix(textureLod(uCaustics, vec3(uv, wk), 2.9).r, textureLod(uCaustics, vec3(uv, mod(wk + 1.0, 32.0)), 2.9).r, wf);
    c = c * c * 6.0 * (0.20 + 1.35 * smoothstep(0.18, 0.62, textureLod(uCaustics, vec3(uv * 0.23 + 0.31, mod(wk + 9.0, 32.0)), 3.6).r * 1.6));   // swell gathers the shafts into uneven bundles
    vec3 e = uSunCol * vec3(0.30, 0.80, 1.12) * daylight(x.y) * max(0.0, lit * c - 0.42) * ph * 0.0088 * (1.0 - uDark);
    e += glowVol(x) * (x.y < -20.0 ? 0.0036 : 0.0085);
    float cone = smoothstep(0.86, 0.985, dot(d, uFwd));
    e += uLamp.rgb * uLamp.w * cone * 0.0011 / (1.0 + t * t * 0.02);
    if (uSonar.w > 0.0) { float w = distance(x, uSonar.xyz) - uSonar.w; e += vec3(0.05, 0.5, 0.65) * exp(-w * w * 0.12) * 0.020 * exp(-uSonar.w * 0.014); }
    for (int j = 0; j < 4; j++) {
      vec4 l = uPL[j * 2];
      float d2 = dot(l.xyz - x, l.xyz - x);
      e += uPL[j * 2 + 1].rgb * 0.0052 / (1.0 + d2 * 0.16) * step(d2, l.w * l.w);
    }
    sum += e * exp(-SIGMA * t) * dt;
  }
  // halo of the burning core: light scattered along the ray, in closed form
  vec3 k = vec3(0.0, 14.2, 0.0) - uCam;
  float b = dot(k, d), h = sqrt(max(dot(k, k) - b * b, 0.0) + 14.0);
  if (h < 40.0) sum += mix(vec3(1.0, 0.31, 0.045), vec3(0.12, 0.62, 0.80), uAwake) * 1.0 * (atan((min(dist, 150.0) - b) / h) + atan(b / h)) / h * exp(-SIGMA * max(b, 0.0) * 0.5) * smoothstep(40.0, 8.0, h);
  oCol = vec4(sum, ao);
}`;

const BLUR_FS = /* glsl */ `
precision highp float;
uniform sampler2D uSrc, uDepth;
uniform vec2 uDir;
uniform vec2 uNF;
in vec2 vUv;
out vec4 oCol;
float lin(float d) { return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
void main() {
  vec2 h = 0.5 / vec2(textureSize(uDepth, 0));
  float z = lin(textureLod(uDepth, vUv - h, 0.0).r), w = 0.0;
  vec4 s = vec4(0.0);
  for (int i = -4; i <= 4; i++) {
    vec2 q = vUv + uDir * float(i);      // whole steps: in-between ones would mix an animal with the water behind it
    float dz = abs(lin(textureLod(uDepth, q - h, 0.0).r) - z);
    float k = exp(-float(i * i) * 0.12) * exp(-dz / (0.05 * z + 0.05));
    s += textureLod(uSrc, q, 0.0) * k;
    w += k;
  }
  oCol = s / max(w, 1e-4);
}`;

const DOWN_FS = /* glsl */ `
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uPx;
uniform float uFirst;
in vec2 vUv;
out vec4 oCol;
vec3 s(float x, float y) { return min(textureLod(uSrc, vUv + uPx * vec2(x, y), 0.0).rgb, vec3(40.0)); }
void main() {
  vec3 a = s(-2.0, 2.0) + s(2.0, 2.0) + s(-2.0, -2.0) + s(2.0, -2.0);
  vec3 b = s(0.0, 2.0) + s(-2.0, 0.0) + s(2.0, 0.0) + s(0.0, -2.0);
  vec3 c = s(-1.0, 1.0) + s(1.0, 1.0) + s(-1.0, -1.0) + s(1.0, -1.0);
  vec3 r = s(0.0, 0.0) * 0.125 + a * 0.03125 + b * 0.0625 + c * 0.125;
  if (uFirst > 0.5) {
    float l = max(r.r, max(r.g, r.b));
    r *= max(l - 0.85, 0.0) / max(l, 1e-4) + 0.02;
    r /= 1.0 + l * 0.05;
  }
  oCol = vec4(r, 1.0);
}`;
const UP_FS = /* glsl */ `
precision highp float;
uniform sampler2D uSrc, uAdd;
uniform vec2 uPx;
in vec2 vUv;
out vec4 oCol;
void main() {
  vec3 r = vec3(0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
    r += textureLod(uSrc, vUv + uPx * vec2(x, y), 0.0).rgb * float((2 - abs(x)) * (2 - abs(y))) / 16.0;
  oCol = vec4(r * 0.82 + textureLod(uAdd, vUv, 0.0).rgb, 1.0);
}`;

/** Scene, occlusion and shafts become one picture; alpha carries the distance along the view axis. */
const COMP_FS = /* glsl */ `
precision highp float;
uniform sampler2D uHdr, uVol, uDepth;
uniform vec2 uHalf, uNF;
in vec2 vUv;
out vec4 oCol;
float lin(float d) { return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
void main() {
  float z = lin(texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r);
  vec2 h = 0.5 / vec2(textureSize(uDepth, 0)), p = (vUv + h) * uHalf - 0.5, i = floor(p), f = p - i;   // depth-aware upsampling keeps halos off silhouettes
  vec4 s = vec4(0.0);
  float w = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(k & 1, k >> 1), q = (i + o + 0.5) / uHalf;
    float b = mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y);
    float g = b / (0.02 + abs(lin(textureLod(uDepth, q - h, 0.0).r) - z) / z) + 1e-5;
    s += textureLod(uVol, q, 0.0) * g;
    w += g;
  }
  if (w < 9.0) {                 // a silhouette: none of the four lies on this surface, so look one ring further out
    for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) {
      vec2 o = vec2(x, y), q = (i + o + 0.5) / uHalf, d = o - f;
      float r = abs(lin(textureLod(uDepth, q - h, 0.0).r) - z) / z;
      float g = 40.0 * exp(-dot(d, d) * 0.8) * step(r, 0.12);
      s += textureLod(uVol, q, 0.0) * g;
      w += g;
    }
  }
  s /= w;
  vec3 c = texelFetch(uHdr, ivec2(gl_FragCoord.xy), 0).rgb * s.a + s.rgb;
  oCol = vec4(clamp(c, 0.0, 60.0), z);
}`;

/** Each frame is drawn smaller and nudged by a fraction of a pixel; here the frames add up to one sharp, calm picture. */
const TAA_FS = /* glsl */ `
precision highp float;
uniform sampler2D uCur, uHist, uVel, uDepth;
uniform vec2 uIn, uOut, uJit;
uniform mat4 uInvVP, uPrevVP;
uniform float uKeep, uLong;
in vec2 vUv;
out vec4 oCol;
vec3 enc(vec3 c) { c /= 1.0 + max(c.r, max(c.g, c.b)); return vec3(dot(c, vec3(0.25, 0.5, 0.25)), 0.5 * (c.r - c.b), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 dec(vec3 y) { vec3 c = vec3(y.x + y.y - y.z, y.x + y.z, y.x - y.y - y.z); c = max(c, 0.0); return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.012); }
vec4 past(vec2 uv) {            // five-tap Catmull-Rom: resampling must not soften the picture
  vec2 p = uv * uOut, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (c - 1.0) / uOut, t3 = (c + 2.0) / uOut, t12 = (c + w2 / w12) / uOut;
  vec4 r = textureLod(uHist, vec2(t12.x, t0.y), 0.0) * (w12.x * w0.y) + textureLod(uHist, vec2(t0.x, t12.y), 0.0) * (w0.x * w12.y) + textureLod(uHist, t12, 0.0) * (w12.x * w12.y)
         + textureLod(uHist, vec2(t3.x, t12.y), 0.0) * (w3.x * w12.y) + textureLod(uHist, vec2(t12.x, t3.y), 0.0) * (w12.x * w3.y);
  float w = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return vec4(max(r.rgb / w, 0.0), textureLod(uHist, uv, 0.0).a);
}
void main() {
  vec2 p = (vUv + uJit) * uIn;
  ivec2 ip = ivec2(floor(p)), top = ivec2(uIn) - 1, near = ip;
  vec3 m1 = vec3(0.0), m2 = vec3(0.0), sum = vec3(0.0), lo = vec3(9.0), hi = vec3(-9.0);
  float ws = 0.0, zmin = 2.0, best = 9.0;
  vec2 k = uOut / uIn;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(ip + ivec2(x, y), ivec2(0), top);
    vec3 c = enc(texelFetch(uCur, q, 0).rgb);
    vec2 d = vec2(ip + ivec2(x, y)) + 0.5 - p;
    float d2 = dot(d, d), w = exp(-2.2 * d2);
    sum += c * w; ws += w;
    m1 += c; m2 += c * c;
    lo = min(lo, c); hi = max(hi, c);
    best = min(best, dot(d * k, d * k));
    float z = texelFetch(uDepth, q, 0).r;
    if (z < zmin) { zmin = z; near = q; }
  }
  vec3 cur = sum / ws;
  m1 /= 9.0;
  vec3 sd = sqrt(max(m2 / 9.0 - m1 * m1, 0.0));
  // where was this spot one frame ago?
  vec2 nuv = (vec2(near) + 0.5) / uIn;
  vec4 wp = uInvVP * vec4(vec3(nuv, zmin) * 2.0 - 1.0, 1.0);
  vec4 pp = uPrevVP * vec4(wp.xyz / wp.w, 1.0);
  vec2 mv = pp.xy / pp.w * 0.5 + 0.5 - (nuv - uJit) + texelFetch(uVel, near, 0).xy;
  vec2 huv = vUv + mv;
  float keep = uKeep * step(0.0, huv.x) * step(huv.x, 1.0) * step(0.0, huv.y) * step(huv.y, 1.0);
  vec4 h = past(huv);
  vec3 hc = enc(h.rgb);
  float n = h.a * 64.0 * keep, px = length(mv * uOut);
  vec3 a = max(lo, m1 - sd * uLong), b = min(hi, m1 + sd * uLong);
  float trust = mix(0.95, 0.35, clamp(px * 0.12, 0.0, 1.0));   // slow pictures may keep the in-between colours that make an edge smooth
  a = mix(a, lo, trust); b = mix(b, hi, trust);
  // pull the old colour toward the box of its new neighbours instead of cutting it off per channel
  vec3 mid = 0.5 * (a + b), ext = 0.5 * (b - a) + 1e-4, off = hc - mid, u = abs(off / ext);
  float over = max(u.x, max(u.y, u.z));
  if (over > 1.0) { hc = mid + off / over; n *= mix(1.0, 0.55, clamp(over - 1.0, 0.0, 1.0)); }
  float conf = exp(-best * 1.1);
  float cap = mix(26.0, 9.0, clamp(px * 0.05, 0.0, 1.0));
  float w = max(mix(0.35, 1.0, conf) / (n + 1.0), conf / cap);
  vec3 o = mix(hc, cur, keep > 0.5 ? clamp(w, 0.0, 1.0) : 1.0);
  oCol = vec4(dec(o), min(n + conf, 60.0) / 64.0);
}`;

/** Depth of field: half-size gather, bright discs, sharp things never bleed outward. */
const COC_FS = /* glsl */ `
precision highp float;
uniform sampler2D uSrc, uCur;
uniform vec2 uLens, uPx;
in vec2 vUv;
out vec4 oCol;
void main() {
  float z = textureLod(uCur, vUv, 0.0).a;
  vec3 c = vec3(0.0);
  float w = 0.0;
  for (int i = 0; i < 4; i++) {                    // a fish and the water behind it must not share a sample
    vec2 q = vUv + uPx * (vec2(i & 1, i >> 1) - 0.5);
    float k = 1.0 / (0.03 + abs(textureLod(uCur, q, 0.0).a - z) / z);
    c += min(textureLod(uSrc, q, 0.0).rgb, vec3(12.0)) * k;
    w += k;
  }
  oCol = vec4(c / w, clamp(uLens.y * (z - uLens.x) / max(z, 0.05), -0.016, 0.016));
}`;
const BOKEH_FS = /* glsl */ `
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uPx;
in vec2 vUv;
out vec4 oCol;
void main() {
  vec4 c0 = textureLod(uSrc, vUv, 0.0);
  float mine = abs(c0.a), asp = uPx.x / uPx.y, n = 1.0, widest = mine, near = max(-c0.a, 0.0);
  vec3 s = c0.rgb;
  for (int i = 0; i < 44; i++) {
    float r = 0.016 * sqrt((float(i) + 0.5) / 44.0), a = float(i) * 2.39996;
    vec4 t = textureLod(uSrc, vUv + vec2(cos(a) * asp, sin(a)) * r, 0.0);
    float cc = abs(t.a);
    if (t.a > c0.a) cc = min(cc, mine * 2.0);
    float m = smoothstep(r - 0.0012, r + 0.0012, cc);
    s += mix(s / n, t.rgb, m);
    n += 1.0;
    if (t.a < 0.0) { widest = max(widest, cc * m); near = max(near, cc * m); }
  }
  oCol = vec4(s / n, smoothstep(0.0006, 0.0030, widest) * (near > 0.0008 ? -1.0 : 1.0));      // below zero: something close to the lens spreads over this spot
}`;

const FINAL_FS = /* glsl */ `
precision highp float;
uniform sampler2D uHdr, uBloom, uBokeh, uCur;
uniform vec2 uOut, uLens;
uniform float uTime, uExpo, uGrain, uBlack, uHurt, uAwake;
uniform vec3 uTintLo, uTintHi;
in vec2 vUv;
out vec4 oCol;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 aces(vec3 c) {
  const mat3 A = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  c = A * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(B * c, 0.0, 1.0);
}
vec3 px(vec2 uv) { return textureLod(uHdr, uv, 0.0).rgb; }
float soft(vec2 uv) { float z = textureLod(uCur, uv, 0.0).a; return smoothstep(0.0006, 0.0030, abs(uLens.y * (z - uLens.x) / max(z, 0.05))); }
void main() {
  vec2 c = vUv - 0.5, e = 1.0 / uOut;
  float r2 = dot(c, c);
  vec2 ca = c * r2 * 0.0042;               // faint colour fringe of a dive mask
  vec3 mid = px(vUv);
  vec3 hdr = vec3(px(vUv + ca).r, mid.g, px(vUv - ca).b);
  // contrast-aware sharpening gives back what averaging takes away
  vec3 a = px(vUv + vec2(e.x, 0.0)), b = px(vUv - vec2(e.x, 0.0)), d = px(vUv + vec2(0.0, e.y)), f = px(vUv - vec2(0.0, e.y));
  vec3 mn = min(mid, min(min(a, b), min(d, f))), mx = max(mid, max(max(a, b), max(d, f)));
  vec3 amp = sqrt(clamp(min(mn, 2.0 - mx) / max(mx, 1e-3), 0.0, 1.0)), w = -amp * 0.105;
  hdr += clamp(((a + b + d + f) * w + mid) / (1.0 + 4.0 * w), mn * 0.97, mx * 1.02) - mid;      // never past its neighbours, so no halos
  hdr = max(hdr, 0.0);
  if (uLens.y > 0.0) {
    // the blurred picture is half as fine: every pixel takes it only from neighbours that are as sharp or as soft as itself
    float own = min(soft(vUv), min(min(soft(vUv + vec2(e.x, 0.0)), soft(vUv - vec2(e.x, 0.0))), min(soft(vUv + vec2(0.0, e.y)), soft(vUv - vec2(0.0, e.y)))));
    ivec2 hs = textureSize(uBokeh, 0);
    vec2 q = vUv * vec2(hs) - 0.5, i = floor(q), g = q - i;
    vec4 k = vec4(0.0), pl = vec4(0.0);
    float kw = 0.0, near = 0.0;
    for (int j = 0; j < 4; j++) {
      ivec2 o = ivec2(j & 1, j >> 1);
      vec4 s = texelFetch(uBokeh, clamp(ivec2(i) + o, ivec2(0), hs - 1), 0);
      float b2 = (o.x == 1 ? g.x : 1.0 - g.x) * (o.y == 1 ? g.y : 1.0 - g.y);
      near += b2 * step(s.a, -0.001);
      s.a = abs(s.a);
      pl += s * b2;
      float m = b2 * (0.02 + exp(-9.0 * abs(s.a - own))) + 1e-5;
      k += s * m;
      kw += m;
    }
    k /= kw;
    k.a = max(k.a, own);
    k = mix(k, pl, smoothstep(0.0, 0.3, near));    // what is close and soft has no edge at all: let it run out over the rest
    hdr = mix(hdr, k.rgb, k.a);
  }
  vec3 col = hdr + textureLod(uBloom, vUv, 0.0).rgb * 0.085;
  col *= uExpo * (1.0 - r2 * 0.75);
  col = aces(col);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col * uTintLo, col * uTintHi, smoothstep(0.0, 0.8, l));
  col = mix(vec3(l), col, 1.10);
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  col = mix(col, col * vec3(0.95, 0.35, 0.35), uHurt * smoothstep(0.05, 0.42, r2));
  col *= 1.0 - uBlack * smoothstep(0.62 - uBlack * 0.62, 0.75 - uBlack * 0.45, length(c));
  col += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * uGrain * (1.0 - 0.6 * l);
  oCol = vec4(col, 1.0);
}`;

const rt = (w: number, h: number): THREE.WebGLRenderTarget => {
  const t = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  t.texture.generateMipmaps = false;
  return t;
};
const halton = (i: number, b: number): number => {
  let f = 1;
  let r = 0;
  for (let k = i; k > 0; k = Math.floor(k / b)) {
    f /= b;
    r += f * (k % b);
  }
  return r;
};

type Pass = 'vol' | 'blur' | 'comp' | 'taa' | 'down' | 'up' | 'coc' | 'bokeh' | 'fin';

export class PostChain {
  readonly u: Uniforms;
  private readonly tri: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.Camera();
  private readonly m: Record<Pass, THREE.RawShaderMaterial>;
  hdr!: THREE.WebGLRenderTarget;
  private volA!: THREE.WebGLRenderTarget;
  private volB!: THREE.WebGLRenderTarget;
  private comp!: THREE.WebGLRenderTarget;
  private hist: THREE.WebGLRenderTarget[] = [];
  private lens: THREE.WebGLRenderTarget[] = [];
  private downs: THREE.WebGLRenderTarget[] = [];
  private ups: THREE.WebGLRenderTarget[] = [];
  private w = 0;
  private h = 0;
  private ow = 0;
  private oh = 0;
  private step = 0;
  private fresh = true;

  constructor(private readonly gl: THREE.WebGLRenderer, kit: MaterialKit, invVP: THREE.IUniform, prevVP: THREE.IUniform) {
    const v2 = (): THREE.IUniform => ({ value: new THREE.Vector2() });
    const tx = (): THREE.IUniform => ({ value: null });
    this.u = {
      uDepth: tx(), uSrc: tx(), uAdd: tx(), uHdr: tx(), uVol: tx(), uBloom: tx(), uCur: tx(), uHist: tx(), uVel: tx(), uBokeh: tx(),
      uHalf: v2(), uNF: v2(), uDir: v2(), uPx: v2(), uIn: v2(), uOut: v2(), uJit: v2(), uLens: v2(), uFirst: { value: 0 }, uKeep: { value: 0 }, uLong: { value: 1.25 },
      uExpo: { value: 1 }, uGrain: { value: 0.022 }, uBlack: { value: 0 }, uHurt: { value: 0 }, uTintLo: { value: new THREE.Vector3(0.90, 1.0, 1.08) }, uTintHi: { value: new THREE.Vector3(1.03, 1.0, 0.98) },
      uTime: kit.shared.uTime, uAwake: kit.shared.uAwake, uInvVP: invVP, uPrevVP: prevVP,
    };
    const flat = (fs: string): THREE.RawShaderMaterial => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FS_TRI, fragmentShader: fs, uniforms: this.u, depthTest: false, depthWrite: false });
    const vol = kit.make(FS_TRI, VOL_FS, { uniforms: { uDepth: this.u.uDepth, uInvVP: invVP, uHalf: this.u.uHalf }, single: true });
    vol.depthTest = false;
    vol.depthWrite = false;
    this.m = { vol, blur: flat(BLUR_FS), comp: flat(COMP_FS), taa: flat(TAA_FS), down: flat(DOWN_FS), up: flat(UP_FS), coc: flat(COC_FS), bokeh: flat(BOKEH_FS), fin: flat(FINAL_FS) };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.tri = new THREE.Mesh(g, this.m.fin);
    this.tri.frustumCulled = false;
    this.scene.add(this.tri);
  }

  /** Render size w x h, picture size ow x oh. Only the picture size owns the accumulated frames. */
  resize(w: number, h: number, ow: number, oh: number): void {
    if (!this.hdr || this.w !== w || this.h !== h) {
      this.w = w;
      this.h = h;
      this.hdr?.depthTexture?.dispose();
      for (const t of [this.hdr, this.volA, this.volB, this.comp]) t?.dispose();
      const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
      depth.minFilter = depth.magFilter = THREE.NearestFilter;
      this.hdr = new THREE.WebGLRenderTarget(w, h, { count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthTexture: depth, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      this.hdr.textures[1].format = THREE.RGFormat;
      this.volA = rt(w >> 1, h >> 1);
      this.volB = rt(w >> 1, h >> 1);
      this.comp = rt(w, h);
      this.u.uHalf.value.set(w >> 1, h >> 1);
      this.u.uIn.value.set(w, h);
    }
    if (this.ow === ow && this.oh === oh) return;
    this.ow = ow;
    this.oh = oh;
    for (const t of [...this.hist, ...this.downs, ...this.ups, ...this.lens]) t.dispose();
    this.hist = [rt(ow, oh), rt(ow, oh)];
    this.lens = [];
    this.downs = [];
    this.ups = [];
    for (let i = 1; i <= 6; i++) {
      this.downs.push(rt(ow >> i, oh >> i));
      if (i < 6) this.ups.push(rt(ow >> i, oh >> i));
    }
    this.u.uOut.value.set(ow, oh);
    this.fresh = true;
  }

  /** Forget earlier frames: the camera jumped. */
  cut(): void {
    this.fresh = true;
  }

  /** Sub-pixel offset of this frame in clip space; call once per frame before drawing. */
  nudge(out: THREE.Vector2): void {
    const n = Math.min(32, Math.max(8, Math.ceil((8 * this.ow * this.oh) / (this.w * this.h))));
    this.step = (this.step + 1) % n;
    out.set((halton(this.step + 1, 2) - 0.5) / this.w, (halton(this.step + 1, 3) - 0.5) / this.h);
    this.u.uJit.value.copy(out);
    out.multiplyScalar(2);
  }

  private pass(k: Pass, target: THREE.WebGLRenderTarget | null): void {
    this.tri.material = this.m[k];
    this.gl.setRenderTarget(target);
    this.gl.render(this.scene, this.cam);
  }

  run(near: number, far: number, out: THREE.WebGLRenderTarget | null): void {
    const u = this.u;
    u.uDepth.value = this.hdr.depthTexture;
    u.uNF.value.set(near, far);
    this.pass('vol', this.volA);
    u.uSrc.value = this.volA.texture;
    u.uDir.value.set(1 / this.volA.width, 0);
    this.pass('blur', this.volB);
    u.uSrc.value = this.volB.texture;
    u.uDir.value.set(0, 1 / this.volA.height);
    this.pass('blur', this.volA);
    u.uHdr.value = this.hdr.textures[0];
    u.uVol.value = this.volA.texture;
    this.pass('comp', this.comp);

    const [prev, now] = this.hist;
    u.uCur.value = this.comp.texture;
    u.uVel.value = this.hdr.textures[1];
    u.uHist.value = prev.texture;
    u.uKeep.value = this.fresh ? 0 : 1;
    this.fresh = false;
    this.pass('taa', now);
    this.hist = [now, prev];

    let src: THREE.WebGLRenderTarget = now;
    this.downs.forEach((d, i) => {
      u.uSrc.value = src.texture;
      u.uPx.value.set(1 / src.width, 1 / src.height);
      u.uFirst.value = i === 0 ? 1 : 0;
      this.pass('down', d);
      src = d;
    });
    for (let i = this.ups.length - 1; i >= 0; i--) {
      u.uSrc.value = src.texture;
      u.uPx.value.set(1 / src.width, 1 / src.height);
      u.uAdd.value = this.downs[i].texture;
      this.pass('up', this.ups[i]);
      src = this.ups[i];
    }
    if (u.uLens.value.y > 0) {
      if (!this.lens.length) this.lens = [rt(this.ow >> 1, this.oh >> 1), rt(this.ow >> 1, this.oh >> 1)];
      u.uSrc.value = now.texture;
      u.uPx.value.set(1 / this.ow, 1 / this.oh);
      this.pass('coc', this.lens[0]);
      u.uSrc.value = this.lens[0].texture;
      u.uPx.value.set(2 / this.ow, 2 / this.oh);
      this.pass('bokeh', this.lens[1]);
      u.uBokeh.value = this.lens[1].texture;
    }
    u.uHdr.value = now.texture;
    u.uBloom.value = src.texture;
    this.pass('fin', out);
  }
}
