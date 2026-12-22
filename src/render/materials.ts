/** Surface shaders for every family of meshes. Geometry comes from tools/blender, see kit.py for the vertex colour slots. */
import * as THREE from 'three';
import { COMMON, TEXTURING } from './glsl';

export type Uniforms = Record<string, THREE.IUniform>;

/** Per-instance data: rows of a 3x4 matrix plus four free numbers. */
const INST = /* glsl */ `
in vec4 iA, iB, iC, iD;
in vec4 aCol;
mat3 instRot() { return mat3(iA.x, iB.x, iC.x, iA.y, iB.y, iC.y, iA.z, iB.z, iC.z); }
vec3 instPos(vec3 p) { vec4 q = vec4(p, 1.0); return vec3(dot(iA, q), dot(iB, q), dot(iC, q)); }
`;

const SOLID_VS = /* glsl */ `
${COMMON}
${INST}
uniform mat4 uVP;
out vec3 vP, vO;
out vec3 vN, vON;
out vec4 vC;
out vec2 vUv;
flat out vec4 vI;
flat out mat3 vR;
invariant gl_Position;
in vec2 uv;
in vec3 position, normal;
void main() {
  mat3 M = instRot();
  float s = length(M[0]);
  vR = M / s;
  vP = instPos(position);
  #ifdef BOB
    vP.y += sin(uTime * 0.35 + iD.x * 40.0) * 0.6;
  #endif
  vON = normal;
  vN = vR * normal;
  vO = position * s + iD.x * vec3(37.0, 11.0, 23.0);
  vC = aCol;
  vUv = uv;
  vI = iD;
  gl_Position = uVP * vec4(vP, 1.0);
}`;

/** Depth first: hidden stone never reaches the expensive shader. Must repeat SOLID_VS's arithmetic exactly. */
const PRE_VS = /* glsl */ `
${COMMON}
${INST}
uniform mat4 uVP;
invariant gl_Position;
in vec3 position;
void main() {
  vec3 p = instPos(position);
  gl_Position = uVP * vec4(p, 1.0);
}`;

const SOLID_FS = /* glsl */ `
${COMMON}
${TEXTURING}
uniform float uLayer, uTile;
uniform vec3 uTint;
uniform vec4 uCover;           // algae, crust, sediment, roughness
uniform sampler2DArray uRelief;
#ifdef CRYSTAL
#if HQ == 2
#define CELLS 2
#else
#define CELLS 1
#endif
/** Nearest cell id and distance to the wall between the two nearest: flat planes, the way quartz breaks. */
vec2 cells(vec3 p) {
  vec3 b = floor(p - 0.5);
  float d1 = 9.0, d2 = 9.0, id = 0.0;
  for (int i = 0; i < 8; i++) {
    vec3 c = b + vec3(i & 1, (i >> 1) & 1, i >> 2);
    float h = h31(c + 0.5);
    vec3 r = c + 0.5 + (vec3(h, fract(h * 57.31), fract(h * 113.7)) - 0.5) * 0.9 - p;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = h; } else d2 = min(d2, d);
  }
  return vec2(id * 91.0, sqrt(d2) - sqrt(d1));
}
#endif
in vec3 vP, vO, vN, vON;
in vec4 vC;
in vec2 vUv;
flat in vec4 vI;               // seed, hue, growth, glow gain
flat in mat3 vR;
out vec4 oCol;
void main() {
  vec3 on = normalize(vON);
  vec3 wn = normalize(vN);
  Tex t = biplanar(vO, on, uLayer, uTile);
  float ao = vC.r;
  #ifdef CARVED                 // dressed marble: the chisel work must read before the weathering does
  t.n = normalize(mix(on, t.n, 0.45));
  t.c = mix(vec3(0.31, 0.28, 0.21), t.c, 0.45);
  ao *= 0.35 + 0.65 * ao;
  #endif
  vec3 alb = t.c * uTint * (0.82 + 0.36 * h11(vI.x * 7.13));
  float macro = vnoise(vO * 0.23) * 0.6 + vnoise(vO * 0.9) * 0.4;
  alb *= 0.72 + 0.56 * macro;
  float rough = uCover.w + (t.h - 0.5) * 0.25, metal = 0.0, wet = 1.0;
  vec3 n = t.n, emi = vec3(0.0);
  // carved bands
  float rowf = vC.a * 8.0;
  float carve = 0.0, glyph = 0.0;
  if (rowf > 0.55) {
    float row = floor(rowf + 0.5) - 1.0;
    vec3 rl = texture(uRelief, vec3(vUv.x, clamp(vUv.y, 0.01, 0.99), row)).rgb;
    vec3 dp1 = dFdx(vO), dp2 = dFdy(vO);
    vec2 du1 = dFdx(vUv), du2 = dFdy(vUv);
    vec3 p2 = cross(dp2, on), p1 = cross(on, dp1);
    vec3 T = p2 * du1.x + p1 * du2.x, B = p2 * du1.y + p1 * du2.y;
    float inv = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-9));
    vec2 k = (rl.xy * 2.0 - 1.0) * 1.5;
    n = normalize(n + (T * k.x + B * k.y) * inv);
    if (abs(row - 1.0) < 0.5) glyph = rl.z; else carve = rl.z;
    ao *= 1.0 - 0.45 * carve;
  }
  // orichalcum with verdigris in the hollows
  float mt = vC.g;
  if (mt > 0.02) {
    Tex b = biplanar(vO, on, 6.0, 3.0);
    float pat = sat(smoothstep(0.38, 0.72, b.h * 0.42 + (1.0 - ao) * 0.95 + macro * 0.42 - 0.14) * (1.0 - 0.75 * uAwake));
    vec3 mc = mix(vec3(1.0, 0.58, 0.22) * (0.75 + 0.75 * b.c.r), vec3(0.11, 0.31, 0.25) * (0.6 + b.c.g), pat);
    alb = mix(alb, mc, mt);
    n = normalize(mix(n, mix(on, b.n, 0.30 + 0.70 * pat), mt));      // polished where bare, pitted where it has turned green
    rough = mix(rough, mix(0.20 + 0.20 * b.h, 0.85, pat), mt);
    metal = mt * (1.0 - pat);
  }
  vec3 N = normalize(vR * n);
  // life: algae where light falls, coralline crust in the shade, sand on the ledges
  float n1 = vnoise(vP * 0.55 + 7.0), n2 = vnoise(vP * 2.3);
  float up = wn.y;
  float grow = vI.z;
  float ground = vP.y - groundAt(vP.xz);
  #if HQ > 0
  float alg = smoothstep(0.52, 0.86, up * 0.34 + n1 * 0.62 + n2 * 0.20 + t.h * 0.12 + grow * uCover.x - mt * 0.35);
  if (alg > 0.01) {
    Tex g = biplanar(vP, wn, 4.0, 2.4);
    float k = sat(alg * 1.5 - (1.0 - g.h) * 0.5);
    alb = mix(alb, g.c * mix(vec3(0.85, 1.0, 0.75), vec3(1.05, 0.85, 0.6), n2), k * 0.92);
    N = normalize(mix(N, g.n, k * 0.9));
    rough = mix(rough, 0.95, k);
    metal *= 1.0 - k;
  }
  float cru = smoothstep(0.60, 0.88, (1.0 - up) * 0.16 + (1.0 - n1) * 0.50 + n2 * 0.30 + (1.0 - ao) * 0.22 + grow * uCover.y - mt * 0.3);
  if (cru > 0.01) {
    Tex g = biplanar(vP, wn, 5.0, 2.2);
    float k = sat(cru * 1.4 - (1.0 - g.h) * 0.4);
    alb = mix(alb, g.c, k * 0.85);
    N = normalize(mix(N, g.n, k * 0.8));
    rough = mix(rough, 0.9, k);
    metal *= 1.0 - k;
  }
  #else
  alb = mix(alb, vec3(0.10, 0.15, 0.07), smoothstep(0.60, 0.95, up * 0.34 + n1 * 0.7 + n2 * 0.2 + grow * uCover.x) * 0.7);
  #endif
  float sed = smoothstep(0.62, 0.90, up + (n2 - 0.5) * 0.35 + (t.h - 0.5) * -0.35) * uCover.z * smoothstep(0.38, 0.70, n1 * 0.8 + n2 * 0.25 + 0.06);
  sed = max(sed, smoothstep(0.75, 0.05, ground + (n2 - 0.5) * 0.9 - max(up, 0.0) * 0.25));
  if (sed > 0.01) {
    Tex g = planar(vP.xz / 4.6, 2.0);
    sed = sat(sed * 1.3 - t.h * 0.25);
    alb = mix(alb, g.c * 0.92, sed);
    N = normalize(mix(N, normalize(vec3(wn.x + g.n.x * 0.7, max(wn.y, 0.3), wn.z + g.n.z * 0.7)), sed));
    rough = mix(rough, 0.95, sed);
    metal *= 1.0 - sed;
  }
  // light held inside the stone
  float pulse = 0.72 + 0.28 * sin(uTime * 0.9 - length(vP.xz) * 0.12 + vI.x * 6.0);
  vec3 hc = hue(vI.y);
  emi += hc * glyph * (1.7 + 2.6 * uAwake) * pulse * (0.35 + vI.w) * (1.0 - sed);
  #ifdef CRYSTAL
    float g = vC.b;
    // the rock at the root catches the light of the stone it carries
    vec3 at = vO - vI.x * vec3(37.0, 11.0, 23.0);
    emi += (1.0 - g) * alb * hc * vI.w * 0.9 * exp(-dot(at, at) * 0.05);
    if (g > 0.05) {
      vec3 V = normalize(uCam - vP);
      float f = pow(1.0 - abs(dot(wn, V)), 2.2);
      // look into the stone: broken planes at two depths, haze at the root, water shining through
      vec3 rd = refract(-V, wn, 0.72);
      vec3 pale = mix(hc, vec3(0.80, 0.94, 1.0), 0.42);
      vec3 thru = (waterCol(rd, vP.y) * (1.0 - uDark) * 1.15 + glowVol(vP + rd * 3.0)) * mix(vec3(1.0), hc, 0.78);
      float tall = max(vO.y - vI.x * 11.0, 0.0);
      float root = exp(-tall * 0.45);
      vec3 body = vec3(0.0);
      float veil = 0.0;
      for (int i = 0; i < CELLS; i++) {
        float k = float(i);
        vec3 q = vO + rd * (0.35 + 1.6 * k);
        vec2 cl = cells(q * vec3(1.0, 0.30, 1.0) * (0.66 - 0.26 * k));
        float face = 0.5 + 0.5 * dot(normalize(vec3(h11(cl.x), h11(cl.x + 3.1), h11(cl.x + 7.7)) - 0.5), -rd);
        body += (hc * 0.75 * pow(face, 4.0) + pale * 0.8 * smoothstep(0.95, 1.0, face)) * (1.0 - 0.35 * k);
        veil += pow(vnoise(q * vec3(1.5, 0.55, 1.5) + vnoise(q * 3.7) * 0.5), 4.0) * (1.3 - 0.4 * k);
      }
      body = body * 0.34 + mix(hc, pale, 0.35) * veil * 0.85 + hc * (0.045 + 0.30 * root) + pale * f * 0.85;
      // every facet takes its own light: one side burns, the next sinks into its colour
      float lit = dot(wn, normalize(uSun + vec3(0.0, -0.35, 0.0))) * 0.5 + 0.5;
      float facet = 0.38 + 1.25 * lit * lit + 0.45 * (h11(dot(floor(wn * 5.0 + 0.5), vec3(1.7, 3.1, 5.3))) - 0.5);
      body *= facet;
      thru *= 0.55 + 0.6 * facet;
      body += pale * pow(sat(dot(reflect(-V, wn), uSun)), 24.0) * 2.2 * (1.0 - uDark);
      body += (waterCol(reflect(-V, wn), vP.y) * (1.0 - uDark) + glowVol(vP + wn * 2.0)) * (0.05 + 0.9 * f);
      alb = mix(alb, hc * 0.05, g);
      N = normalize(mix(N, wn, g));
      rough = mix(rough, 0.10, g);
      ao = mix(ao, 1.0, g * 0.7);
      emi += g * (body * vI.w * (0.75 + 0.25 * pulse + 0.7 * uAwake) * (0.85 - 0.25 * uDark) + thru * (0.62 - 0.30 * root) * (1.0 - 0.6 * f));
    }
  #endif
  Surf s = Surf(vP, N, max(alb, 0.0), emi, clamp(rough, 0.08, 1.0), metal, ao, 0.0);
  oCol = vec4(fog(shade(s), vP), 1.0);
}`;

/* ------------------------------------------------------------------ reef plants and corals */
const FLORA_VS = /* glsl */ `
${COMMON}
${INST}
uniform mat4 uVP;
uniform vec2 uSway;          // amplitude at the tip, frequency
uniform vec3 uDiver;
in vec3 position, normal;
out vec3 vP, vN, vO;
out vec4 vC;
flat out vec4 vI;
void main() {
  mat3 M = instRot();
  float s = length(M[0]);
  vec3 p = instPos(position);
  float w = aCol.a;
  if (w > 0.002 && uSway.x > 0.0) {
    float k = w * w * 0.6 + w * 0.4, ph = dot(p.xz, vec2(0.11, 0.17)) + iD.x * 6.0;
    vec3 off = vec3(sin(uTime * uSway.y + ph + w * 2.2) + 0.45 * sin(uTime * uSway.y * 2.3 + ph * 2.0 + w * 5.0), 0.0,
                    cos(uTime * uSway.y * 0.83 + ph * 1.3 + w * 2.0));
    off.xz += vec2(0.9, 0.5);                    // steady set of the current
    vec3 away = p - uDiver;
    float d = length(away);
    off += normalize(away * vec3(1.0, 0.2, 1.0) + 1e-4) * 3.5 * smoothstep(3.5, 0.6, d);
    p += off * uSway.x * k * s;
    p.y -= dot(off.xz, off.xz) * uSway.x * 0.10 * k * s;
  }
  vP = p;
  vN = (M / s) * normal;
  vO = position * s + iD.x * 19.0;
  vC = aCol;
  vI = iD;
  gl_Position = uVP * vec4(p, 1.0);
}`;

const FLORA_FS = /* glsl */ `
${COMMON}
${TEXTURING}
uniform vec4 uFlora;         // leafiness, polyp strength, translucency, fluorescence
in vec3 vP, vN, vO;
in vec4 vC;
flat in vec4 vI;             // seed, palette, scale, glow
out vec4 oCol;
void pal(float k, out vec3 a, out vec3 b) {
  // base and tip colours of common reef builders
  if (k < 0.5) { a = vec3(0.30, 0.17, 0.08); b = vec3(0.72, 0.55, 0.30); }
  else if (k < 1.5) { a = vec3(0.30, 0.09, 0.16); b = vec3(0.90, 0.38, 0.52); }
  else if (k < 2.5) { a = vec3(0.16, 0.10, 0.34); b = vec3(0.58, 0.48, 0.95); }
  else if (k < 3.5) { a = vec3(0.13, 0.15, 0.07); b = vec3(0.46, 0.54, 0.27); }
  else if (k < 4.5) { a = vec3(0.42, 0.14, 0.04); b = vec3(1.0, 0.52, 0.16); }
  else if (k < 5.5) { a = vec3(0.45, 0.28, 0.04); b = vec3(0.98, 0.78, 0.22); }
  else if (k < 6.5) { a = vec3(0.34, 0.03, 0.04); b = vec3(0.86, 0.13, 0.12); }
  else if (k < 7.5) { a = vec3(0.035, 0.075, 0.020); b = vec3(0.16, 0.26, 0.06); }   // seagrass
  else if (k < 8.5) { a = vec3(0.10, 0.075, 0.020); b = vec3(0.30, 0.24, 0.055); }   // kelp
  else { a = vec3(0.05, 0.16, 0.22); b = vec3(0.35, 0.85, 0.95); }
}
void main() {
  vec3 n = normalize(vN), V = normalize(uCam - vP);
  if (uFlora.x > 0.5 && dot(n, V) < 0.0) n = -n;
  vec3 a, b;
  pal(vI.y, a, b);
  float g = vC.g;
  vec3 alb = mix(a, b, smoothstep(0.05, 1.0, g + (vnoise(vO * 3.0) - 0.5) * 0.35)) * (0.78 + 0.44 * h11(vI.x * 3.7));
  float rough = 0.75, h = 0.5;
  if (uFlora.y > 0.0) {
    Tex t = biplanar(vO, n, 8.0, 0.55);
    n = normalize(mix(n, t.n, uFlora.y));
    alb *= 0.55 + 0.9 * t.c;
    h = t.h;
    rough = 0.62 + 0.3 * h;
  }
  float up = n.y;
  alb = mix(alb, vec3(0.17, 0.16, 0.10), 0.45 * smoothstep(0.55, 0.9, vnoise(vP * 1.7) + (1.0 - g) * 0.25) * (1.0 - uFlora.x));
  Surf s = Surf(vP, n, alb, vec3(0.0), rough, 0.0, vC.r, 0.35 + 0.35 * uFlora.x);
  vec3 c = shade(s);
  // light leaking through thin tissue
  float back = pow(sat(dot(-V, uSun) * 0.6 + 0.4), 3.0) * uFlora.z;
  c += alb * uSunCol * daylight(vP.y) * back * (0.35 + 0.65 * vC.r) * (0.4 + g) * (1.0 - uDark);
  // fluorescent proteins answer blue light with their own colour
  c += b * b * uFlora.w * smoothstep(0.55, 1.0, g) * (0.045 + 0.22 * h * uDark);
  c += hue(0.72 + 0.16 * h11(vI.x)) * vC.b * vI.w * (0.8 + 0.3 * sin(uTime * 1.3 + vI.x * 9.0));
  oCol = vec4(fog(c, vP), 1.0);
}`;

/* ------------------------------------------------------------------ animals */
const FAUNA_VS = /* glsl */ `
${COMMON}
in vec3 position, normal;
in vec2 uv;
in vec4 aCol;
#ifdef FISH
in vec4 iP;                  // position, scale
in vec4 iQ;                  // heading, swim phase
in vec4 iD;                  // bend, species tint, seed, burst
#else
uniform mat4 uModel;
uniform vec4 uAnim;          // phase, amplitude, turn, pitch
#endif
uniform mat4 uVP;
out vec3 vP, vN, vO;
out vec2 vUv;
out vec4 vC;
flat out vec4 vI;
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
void main() {
  vec3 p = position, n = normal;
  vC = aCol;
  vUv = uv;
  vO = position;
  #ifdef FISH
    // travelling wave, growing toward the tail; the body also leans into turns
    float len = uLen, s = 0.5 - p.z / len;
    float amp = (0.018 + 0.115 * s * s) * len * (0.7 + iD.w * 0.8);
    float ph = iQ.w - s * 4.6;
    float dx = sin(ph) * amp + iD.x * (s - 0.35) * (s - 0.35) * len * 0.9;
    float slope = (cos(ph) * -4.6 * amp + sin(ph) * 0.23 * s * len) / len + iD.x * (s - 0.35) * 1.8;
    p.x += dx;
    n.x += n.z * slope;
    if (aCol.g > 0.1 && aCol.g < 0.35 && abs(position.x) > 0.012 * len) p.y += sin(iQ.w * 0.5 + 1.0) * abs(position.x) * 0.35;
    vec3 f = normalize(iQ.xyz);
    vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), f));
    vec3 u = cross(f, r);
    float bank = iD.x * 0.9;
    vec3 r2 = r * cos(bank) + u * sin(bank), u2 = u * cos(bank) - r * sin(bank);
    vP = iP.xyz + (r2 * p.x + u2 * p.y + f * p.z) * iP.w;
    vN = normalize(r2 * n.x + u2 * n.y + f * n.z);
    vI = iD;
  #else
    float ph = uAnim.x;
    #if KIND == 0                                // shark: lateral wave
      float w = aCol.a, a = sin(ph - w * 2.6) * 0.17 * w * uAnim.y + uAnim.z * w * 0.5;
      p.xz = rot(p.xz, a);
      p.x += sin(ph - w * 3.4) * 0.34 * w * w * uAnim.y;
      n.xz = rot(n.xz, a);
    #elif KIND == 1                              // manta: wings beat, tips lag behind
      float w = aCol.a, b = ph - w * 1.15;
      p.y += (sin(b) * 0.95 * w * w + 0.18 * w) * uAnim.y;
      p.x *= 1.0 - 0.11 * w * w * abs(sin(b));
      n.x -= sign(position.x) * cos(b) * 0.05 + sign(position.x) * sin(b) * 0.65 * w * uAnim.y;
    #elif KIND == 2                              // whale: slow vertical wave, long flippers
      float w = aCol.a;
      p.y += sin(ph - w * 2.2) * 1.35 * w * w * uAnim.y;
      float f = aCol.b;
      p.y += sin(ph * 0.5 + 1.0) * 1.1 * f * f;
      p.z -= f * f * (0.5 + 0.4 * sin(ph * 0.5));
    #elif KIND == 3                              // turtle: front flippers row
      float w = aCol.a, sd = sign(position.x);
      bool front = position.z > 0.0;
      p.y += sin(ph) * w * (front ? 0.42 : 0.10);
      p.z += cos(ph) * w * (front ? 0.24 : 0.05) - w * (front ? 0.10 : 0.0);
    #elif KIND == 4                              // jelly: bell squeezes, arms trail
      float beat = pow(0.5 + 0.5 * sin(ph), 2.0), part = aCol.g, w = aCol.a;
      if (part < 0.1 || part > 0.7) {
        float rim = smoothstep(0.1, 0.5, length(position.xz));
        p.xz *= 1.0 + (0.10 - 0.26 * beat) * rim;
        p.y += (0.05 - 0.10 * beat) * (rim - 0.4) + 0.02 * beat;
      } else {
        p.xz *= 1.0 - 0.20 * beat * (1.0 - w);
        p.x += sin(uTime * 0.9 + w * 5.0 + position.z * 9.0) * 0.12 * w * w;
        p.z += cos(uTime * 0.7 + w * 4.0 + position.x * 9.0) * 0.12 * w * w;
        p.y -= 0.06 * beat * w;
      }
    #endif
    vP = (uModel * vec4(p, 1.0)).xyz;
    vN = normalize(mat3(uModel) * n);
    vI = vec4(0.0);
  #endif
  gl_Position = uVP * vec4(vP, 1.0);
}`;

const FAUNA_FS = /* glsl */ `
${COMMON}
${TEXTURING}
in vec3 vP, vN, vO;
in vec2 vUv;
in vec4 vC;
flat in vec4 vI;
uniform float uSpecies, uFade;
out vec4 oCol;
float band(float x, float c, float w) { return smoothstep(w, w * 0.55, abs(x - c)); }
void fishSkin(int k, vec2 q, float fin, out vec3 c, out float rough, out float shine) {
  float s = q.x, h = q.y;
  rough = 0.34; shine = 0.5;
  if (k == 0) {                                    // blue tang
    c = vec3(0.022, 0.085, 0.42);
    float pal = band(h + 0.30 * sin(s * 3.6 + 0.3), 0.86, 0.13) * smoothstep(0.12, 0.25, s) * smoothstep(1.0, 0.78, s);
    pal = max(pal, band(length((q - vec2(0.42, 0.52)) * vec2(1.0, 0.8)), 0.24, 0.05) * step(0.2, s));
    c = mix(c, vec3(0.006, 0.008, 0.03), pal);
    c = mix(c, vec3(0.95, 0.72, 0.05), smoothstep(0.97, 0.99, s) * step(0.5, fin));
  } else if (k == 1) {                             // emperor angelfish
    float l = sin((h * 1.0 + s * 0.22) * 58.0);
    c = mix(vec3(0.03, 0.09, 0.42), vec3(0.95, 0.75, 0.10), smoothstep(-0.1, 0.35, l));
    c = mix(c, vec3(0.80, 0.86, 0.92), smoothstep(0.17, 0.10, s));
    c = mix(c, vec3(0.01, 0.012, 0.05), band(s, 0.17, 0.045) + band(s, 0.30, 0.05) * smoothstep(0.65, 0.3, h));
    c = mix(c, vec3(0.98, 0.70, 0.08), smoothstep(0.96, 0.99, s) * step(0.5, fin));
  } else if (k == 2) {                             // butterflyfish
    c = mix(vec3(0.88, 0.62, 0.04), vec3(0.86, 0.87, 0.82), smoothstep(0.78, 0.55, s + (h - 0.5) * 0.35));
    c = mix(c, vec3(0.02), band(s - (h - 0.5) * 0.10, 0.20, 0.060));
    c *= 1.0 - 0.45 * smoothstep(0.55, 0.95, sin((s + abs(h - 0.5) * 0.9) * 44.0)) * smoothstep(0.27, 0.33, s) * step(fin, 0.5);
    if (fin > 0.5) c = mix(c, vec3(0.90, 0.60, 0.03), 0.8);
    c = mix(c, vec3(0.02), band(length(q - vec2(0.80, 0.80)), 0.0, 0.07));
  } else if (k == 3) {                             // anthias
    c = mix(vec3(1.0, 0.36, 0.10), vec3(0.95, 0.22, 0.45), smoothstep(0.2, 0.8, h));
    c = mix(c, vec3(0.65, 0.25, 0.85), band(h - s * 0.4, 0.42, 0.05) * smoothstep(0.35, 0.1, s));
  } else if (k == 4 || k == 5) {                   // jack, sardine: silver mirror with a dark back
    c = mix(vec3(0.48, 0.55, 0.58), vec3(0.045, 0.13, 0.17), smoothstep(0.48, 0.80, h));
    c = mix(c, k == 4 ? vec3(0.70, 0.62, 0.25) : vec3(0.10, 0.30, 0.42), band(h, 0.64, 0.035) * 0.7);
    rough = 0.20; shine = 1.0;
  } else if (k == 6) {                             // lanternfish
    c = mix(vec3(0.10, 0.12, 0.16), vec3(0.02, 0.03, 0.05), h);
    rough = 0.28; shine = 0.8;
  } else {                                         // grouper
    float sp = smoothstep(0.62, 0.70, vnoise(vec3(q * vec2(34.0, 22.0), 3.0)));
    c = mix(vec3(0.30, 0.15, 0.08), vec3(0.72, 0.42, 0.24), sp);
    c = mix(c, c * 0.45, 0.5 + 0.5 * sin(s * 26.0));
    rough = 0.55; shine = 0.25;
  }
  c = mix(c, c * 1.25 + 0.06, smoothstep(0.35, 0.05, h) * 0.5 * step(fin, 0.5));
}
void main() {
  vec3 n = normalize(vN), V = normalize(uCam - vP);
  if (!gl_FrontFacing) n = -n;                      // fins are single sheets
  n = normalize(n - V * min(dot(n, V) - 0.06, 0.0)); // edge samples may point away from the eye
  float part = vC.g, fin = step(0.12, part) * step(part, 0.37), eye = step(0.37, part);
  vec3 alb, emi = vec3(0.0);
  float rough = 0.5, shine = 0.0, wrap = 0.25;
  #ifdef FISH
    int k = int(uSpecies + 0.5);
    fishSkin(k, vUv, fin, alb, rough, shine);
    float sc = sin(vUv.x * 150.0) * sin(vUv.y * 74.0 + step(0.0, sin(vUv.x * 150.0)) * 1.57);
    alb *= 0.92 + 0.10 * sc * (1.0 - fin) * exp(-fwidth(vUv.x) * 90.0);
    alb *= 0.85 + 0.3 * vI.z;
    if (k == 6) emi = vec3(0.12, 0.75, 1.0) * vC.b * 2.4 * (0.6 + 0.4 * sin(uTime * 2.0 + vI.z * 20.0));
    if (fin > 0.5) { alb *= 0.75 + 0.35 * abs(sin(vUv.x * 160.0)); wrap = 0.7; }
  #else
    #if KIND == 0
      float d = smoothstep(-0.03, 0.03, (vUv.y - 0.40) + 0.05 * (vnoise(vO * 5.0) - 0.5));
      if (fin > 0.5) d = smoothstep(-0.1, 0.35, vN.y + 0.35) ;
      alb = mix(vec3(0.62, 0.64, 0.62), vec3(0.115, 0.135, 0.150), d);
      Tex t = biplanar(vO, normalize(vN), 9.0, 0.7);
      alb *= 0.75 + 0.5 * t.c.g;
      rough = 0.42;
    #elif KIND == 1
      float top = step(0.0, vN.y);
      vec2 q = vec2(abs(vUv.x - 0.5) * 2.0, vUv.y);
      float sh = smoothstep(0.10, 0.0, abs(q.y - 0.30 - q.x * 0.35) - 0.10) * smoothstep(0.50, 0.30, q.x) * smoothstep(0.03, 0.12, q.x);
      vec3 T = mix(vec3(0.020, 0.024, 0.030), vec3(0.42, 0.45, 0.46), sh * 0.85);
      float sp = smoothstep(0.60, 0.72, vnoise(vec3(vUv * vec2(30.0, 18.0), 1.0))) * smoothstep(0.62, 0.30, q.x);
      vec3 B = mix(vec3(0.70, 0.72, 0.72), vec3(0.05), max(sp, smoothstep(0.72, 0.98, q.x)));
      alb = mix(B, T, top);
      if (fin > 0.5) alb = vec3(0.05);
      rough = 0.45;
    #elif KIND == 2
      Tex t = biplanar(vO, normalize(vN), 9.0, 1.7);
      float d = smoothstep(0.24, 0.40, vUv.y + 0.18 * (vnoise(vO * 1.4) - 0.5));
      alb = mix(vec3(0.42, 0.45, 0.46), vec3(0.045, 0.055, 0.065), d);
      if (fin > 0.5) alb = mix(vec3(0.46, 0.48, 0.48), vec3(0.05), smoothstep(0.45, 0.6, vnoise(vO * vec3(1.2, 3.0, 1.2))));
      alb = mix(alb, vec3(0.45, 0.43, 0.38), smoothstep(0.70, 0.80, vnoise(vO * 4.5)) * 0.6);
      alb *= 0.6 + 0.8 * t.c.g;
      n = normalize(n + (normalize(mat3(1.0) * t.n) - normalize(vN)) * 0.25);
      rough = 0.5;
    #elif KIND == 3
      if (fin > 0.5) {
        float cr = smoothstep(0.42, 0.55, vnoise(vO * vec3(26.0, 26.0, 34.0)));
        alb = mix(vec3(0.34, 0.30, 0.18), vec3(0.075, 0.062, 0.032), cr);
      } else {
        float ray = 0.5 + 0.5 * sin(atan(vO.x, vO.z + 0.2) * 34.0 + vnoise(vO * 9.0) * 5.0);
        alb = mix(vec3(0.10, 0.065, 0.025), vec3(0.38, 0.27, 0.10), ray * (0.45 + 0.55 * vnoise(vO * 13.0)));
        alb = mix(alb, vec3(0.46, 0.40, 0.24), vC.b * 0.75);
        if (vN.y < -0.1) alb = vec3(0.72, 0.66, 0.44);
      }
      rough = 0.42;
    #else
      alb = vec3(0.55, 0.70, 0.85);
    #endif
  #endif
  if (eye > 0.5) {
    alb = part < 0.6 ? vec3(0.55, 0.42, 0.16) : vec3(0.004);
    #if !defined(FISH) && (KIND == 0)
      if (part > 0.6 && part < 0.85 && vUv.x > 0.0 && vC.r < 2.0 && abs(vO.x) < 0.24) alb = vec3(0.10, 0.025, 0.025);
    #endif
    if (part > 0.88) alb = vec3(0.82, 0.80, 0.72);
    rough = 0.08; shine = 0.0; emi = vec3(0.0);
  }
  Surf s = Surf(vP, n, alb, emi, rough, 0.0, 0.35 + 0.65 * vC.r, wrap);
  vec3 c;
  #if !defined(FISH) && (KIND == 4)
    float f = pow(1.0 - abs(dot(n, V)), 1.6);
    vec3 g = glowVol(vP) + waterCol(reflect(-V, n), vP.y);
    vec3 tint = mix(vec3(0.50, 0.72, 1.0), vec3(1.0, 0.55, 0.85), uSpecies);
    float part2 = part;
    float a = part2 < 0.1 ? 0.05 + 0.55 * f + 0.10 * smoothstep(0.7, 1.0, abs(sin(atan(vO.x, vO.z) * 16.0))) : part2 > 0.7 ? 0.75 : part2 < 0.35 ? 0.42 : 0.30;
    c = tint * (0.35 * uSunCol * daylight(vP.y) * (0.25 + pow(sat(dot(-V, uSun)), 3.0)) * (1.0 - uDark) + g * 1.6 + 0.10 + 0.9 * uDark * (part2 > 0.7 ? 1.6 : 0.35 + f));
    if (part2 > 0.7) c *= vec3(1.0, 0.75, 0.95) * 1.3;
    c += sonarGlow(vP, n);
    vec3 r0 = vP - uCam;
    oCol = vec4(fog(c, vP), a * exp(-length(r0) * 0.012) * uFade);
    return;
  #endif
  c = shade(s);
  if (shine > 0.0) {                               // guanine crystals: broadside flash
    vec3 r = reflect(-V, n);
    float fl = pow(sat(dot(r, uSun)), 7.0);
    vec3 irid = 0.75 + 0.25 * cos(6.2832 * (dot(n, V) * 1.3 + vec3(0.0, 0.33, 0.67)));
    c += shine * irid * (uSunCol * daylight(vP.y) * fl * 0.9 * (1.0 - uDark) + waterCol(r, vP.y) * 0.62) * mix(vec3(1.0), alb * 1.6, 0.35) * (1.0 - fin * 0.7);
  }
  oCol = vec4(fog(c, vP), 1.0);
}`;

/* ------------------------------------------------------------------ factories */
export interface MatOptions {
  defines?: Record<string, string | number>;
  uniforms?: Uniforms;
  side?: THREE.Side;
  transparent?: boolean;
}

export class MaterialKit {
  constructor(
    readonly shared: Uniforms,
    private readonly quality: () => Record<string, string | number>,
  ) {}

  readonly made: THREE.RawShaderMaterial[] = [];

  make(vs: string, fs: string, o: MatOptions = {}): THREE.RawShaderMaterial {
    const uniforms: Uniforms = { ...o.uniforms };
    for (const k of Object.keys(this.shared)) uniforms[k] = this.shared[k];
    const m = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: `#define VS\n${vs}`,
      fragmentShader: fs,
      uniforms,
      defines: { ...this.quality(), ...o.defines },
      side: o.side ?? THREE.FrontSide,
      transparent: o.transparent ?? false,
      depthWrite: !o.transparent,
    });
    this.made.push(m);
    return m;
  }

  /** Quality tier changed: swap defines and recompile. */
  requalify(): void {
    for (const m of this.made) {
      Object.assign(m.defines, this.quality());
      m.needsUpdate = true;
    }
  }

  prepass(): THREE.RawShaderMaterial {
    const m = this.make(PRE_VS, DEPTH_FS);
    m.colorWrite = false;
    return m;
  }

  solid(layer: number, tile: number, tint: [number, number, number], cover: [number, number, number, number], defines: Record<string, string | number> = {}): THREE.RawShaderMaterial {
    return this.make(SOLID_VS, SOLID_FS, {
      defines,
      uniforms: { uLayer: { value: layer }, uTile: { value: tile }, uTint: { value: new THREE.Vector3(...tint) }, uCover: { value: new THREE.Vector4(...cover) } },
    });
  }

  flora(sway: [number, number], look: [number, number, number, number]): THREE.RawShaderMaterial {
    return this.make(FLORA_VS, FLORA_FS, {
      side: look[0] > 0.5 ? THREE.DoubleSide : THREE.FrontSide,
      uniforms: { uSway: { value: new THREE.Vector2(...sway) }, uFlora: { value: new THREE.Vector4(...look) } },
    });
  }

  fish(species: number, length: number): THREE.RawShaderMaterial {
    return this.make(FAUNA_VS.replace('uniform mat4 uVP;', 'uniform mat4 uVP;\nuniform float uLen;'), FAUNA_FS, {
      defines: { FISH: 1, KIND: 9 },
      side: THREE.DoubleSide,
      uniforms: { uSpecies: { value: species }, uLen: { value: length }, uFade: { value: 1 } },
    });
  }

  animal(kind: number): THREE.RawShaderMaterial {
    return this.make(FAUNA_VS, FAUNA_FS, {
      defines: { KIND: kind },
      side: THREE.DoubleSide,
      transparent: kind === 4,
      uniforms: { uSpecies: { value: 0 }, uFade: { value: 1 }, uModel: { value: new THREE.Matrix4() }, uAnim: { value: new THREE.Vector4() } },
    });
  }
}

export const DEPTH_VS = /* glsl */ `
precision highp float;
in vec3 position;
in vec4 iA, iB, iC;
uniform mat4 uLightVP;
void main() { vec4 q = vec4(position, 1.0); gl_Position = uLightVP * vec4(dot(iA, q), dot(iB, q), dot(iC, q), 1.0); }`;
export const DEPTH_FS = /* glsl */ `precision highp float; out vec4 c; void main() { c = vec4(1.0); }`;
