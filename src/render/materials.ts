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
  t.n = normalize(mix(on, t.n, 0.75));
  t.c = mix(vec3(0.30, 0.27, 0.205), t.c, 0.68);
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
    float n0 = vnoise(vO * 1.7 + 3.0);
    float pat = sat(smoothstep(0.38, 0.72, b.h * 0.42 + (1.0 - ao) * 0.95 + macro * 0.42 - 0.14 + 0.45 * smoothstep(0.1, -0.7, wn.y)) * (1.0 - 0.75 * uAwake));
    vec3 mc = mix(vec3(1.0, 0.58, 0.22) * (0.75 + 0.75 * b.c.r), mix(vec3(0.085, 0.060, 0.038), vec3(0.150, 0.215, 0.180), smoothstep(0.25, 0.75, n0 * 0.7 + b.h * 0.5)) * (0.55 + 1.1 * b.c.g), pat);
    alb = mix(alb, mc, mt);
    n = normalize(mix(n, mix(on, b.n, 0.30 + 0.70 * pat), mt));      // polished where bare, pitted where it has turned green
    rough = mix(rough, mix(0.20 + 0.20 * b.h, 0.85, pat), mt);
    metal = mt * (1.0 - pat);
  }
  vec3 N = normalize(vR * n);
  // life: algae where light falls, coralline crust in the shade, sand on the ledges
  float n1 = vnoise(vP * 0.55 + 7.0), n2 = vnoise(vP * 2.3);
  float up = wn.y;
  float grow = vI.z, life = 0.0;
  float ground = vP.y - groundAt(vP.xz);
  #if HQ > 0
  float alg = smoothstep(0.48, 0.84, up * 0.44 + n1 * 0.62 + n2 * 0.20 + t.h * 0.12 + (1.0 - ao) * 0.26 + grow * uCover.x - mt * 0.18);
  if (alg > 0.01) {
    Tex g = biplanar(vP, wn, 4.0, 2.4);
    float k = sat(alg * 1.5 - (1.0 - g.h) * 0.5);
    alb = mix(alb, g.c * mix(vec3(0.85, 1.0, 0.75), vec3(1.05, 0.85, 0.6), n2), k * 0.92);
    N = normalize(mix(N, g.n, k * 0.9));
    rough = mix(rough, 0.95, k);
    metal *= 1.0 - k;
    life = k;
  }
  float cru = smoothstep(0.55, 0.86, (1.0 - up) * 0.16 + (1.0 - n1) * 0.50 + n2 * 0.30 + (1.0 - ao) * 0.30 + grow * uCover.y - mt * 0.3);
  if (cru > 0.01) {
    Tex g = biplanar(vP, wn, 5.0, 2.2);
    float k = sat(cru * 1.4 - (1.0 - g.h) * 0.4);
    alb = mix(alb, g.c, k * 0.85);
    N = normalize(mix(N, g.n, k * 0.8));
    rough = mix(rough, 0.9, k);
    metal *= 1.0 - k;
    life = max(life, k);
  }
  #else
  alb = mix(alb, vec3(0.10, 0.15, 0.07), smoothstep(0.60, 0.95, up * 0.34 + n1 * 0.7 + n2 * 0.2 + grow * uCover.x) * 0.7);
  #endif
  float sed = smoothstep(0.62, 0.90, up + (n2 - 0.5) * 0.35 + (t.h - 0.5) * -0.35) * uCover.z * smoothstep(0.34, 0.66, (1.0 - n1) * 0.8 + n2 * 0.25 + 0.06);
  sed = max(sed, smoothstep(0.95, 0.05, ground + (n2 - 0.5) * 1.3 + (n1 - 0.5) * 0.9 - max(up, 0.0) * 0.45));
  if (sed > 0.01) {
    Tex g = biplanar(vP, wn, 2.0, 4.6);
    sed = sat(sed * 1.3 - t.h * 0.25);
    alb = mix(alb, g.c * 0.92, sed);
    N = normalize(mix(N, normalize(mix(wn, g.n, 0.7)), sed));
    rough = mix(rough, 0.95, sed);
    metal *= 1.0 - sed;
  }
  life = max(life, sed);
  // light held inside the stone
  float pulse = 0.72 + 0.28 * sin(uTime * 0.9 - length(vP.xz) * 0.12 + vI.x * 6.0);
  vec3 hc = hue(vI.y);
  emi += hc * glyph * (0.35 + 0.65 * glyph) * (1.60 + 2.6 * uAwake) * pulse * (0.35 + vI.w) * (1.0 - sed);
  #ifdef CRYSTAL
    // weed and crust climb from the rock, the tips stay clear
    float g = vC.b * (1.0 - 0.94 * life * smoothstep(CLIMB, 0.3, vO.y - vI.x * 11.0 - 0.3 * CLIMB * n1));
    // the rock at the root catches the light of the stone it carries
    vec3 at = vO - vI.x * vec3(37.0, 11.0, 23.0);
    emi += (1.0 - g) * alb * hc * vI.w * 0.9 * exp(-dot(at, at) * 0.05);
    if (g > 0.05) {
      vec3 V = normalize(uCam - vP);
      float f = pow(1.0 - abs(dot(wn, V)), 2.2);
      // look into the stone: broken planes at two depths, haze at the root, water shining through
      vec3 rd = refract(-V, wn, 0.72);
      hc = mix(hc, vec3(dot(hc, vec3(0.3, 0.5, 0.2))), 0.28);
      // colour sits in zones, as the water that fed the crystal changed; between them it is almost clear
      float zone = smoothstep(0.25, 0.75, vnoise(vec3((vO.y - vI.x * 11.0) * 4.2 / CLIMB + vI.x * 17.0, vO.xz * 0.9 / CLIMB)));
      hc = mix(vec3(0.34, 0.52, 0.62), hc, 0.30 + 0.70 * zone);
      vec3 pale = mix(hc, vec3(0.80, 0.94, 1.0), 0.55);
      vec3 thru = (waterCol(rd, vP.y) * (1.0 - uDark) * 1.15 + glowVol(vP + rd * 3.0)) * mix(vec3(1.0), hc, 0.62);
      float tall = max(vO.y - vI.x * 11.0, 0.0);
      float root = exp(-tall * 0.45);
      // growth lines run across the prism, never along it
      float line = vnoise(vec3(tall * 5.0 + 1.5 * vnoise(vO * 0.8), h11(dot(floor(wn * 5.0 + 0.5), vec3(1.7, 3.1, 5.3))) * 9.0, 1.0)) - 0.5;
      vec3 gn = normalize(wn + vR * vec3(0.0, 1.0, 0.0) * line * 0.35 + (t.n - on) * 0.18);
      vec3 body = vec3(0.0);
      float veil = 0.0;
      for (int i = 0; i < CELLS; i++) {
        float k = float(i);
        vec3 q = (vO + rd * (0.35 + 1.6 * k)) * sqrt(3.2 / CLIMB);
        vec2 cl = cells(q * vec3(1.0, 0.30, 1.0) * (0.66 - 0.26 * k));
        float face = 0.5 + 0.5 * dot(normalize(vec3(h11(cl.x), h11(cl.x + 3.1), h11(cl.x + 7.7)) - 0.5), -rd);
        body += (hc * 0.75 * pow(face, 4.0) + pale * 0.8 * smoothstep(0.95, 1.0, face)) * (1.0 - 0.35 * k);
        veil += pow(vnoise(q * vec3(1.5, 0.55, 1.5) + vnoise(q * 3.7) * 0.5), 4.0) * (1.3 - 0.4 * k);
      }
      body = body * 0.30 + mix(hc, pale, 0.5) * veil * 1.15 + hc * (0.020 + 0.20 * root) + pale * f * 0.70;
      // every facet takes its own light: one side burns, the next sinks into its colour
      float lit = dot(wn, normalize(uSun + vec3(0.0, -0.35, 0.0))) * 0.5 + 0.5;
      float facet = 0.38 + 1.25 * lit * lit + 0.45 * (h11(dot(floor(wn * 5.0 + 0.5), vec3(1.7, 3.1, 5.3))) - 0.5);
      body *= facet;
      thru *= 0.55 + 0.6 * facet;
      body += pale * pow(sat(dot(reflect(-V, gn), uSun)), 24.0) * 2.2 * (1.0 - uDark);
      body += (waterCol(reflect(-V, gn), vP.y) * (1.0 - uDark) + glowVol(vP + wn * 2.0)) * (0.08 + 0.9 * f);
      alb = mix(alb, hc * 0.05, g);
      N = normalize(mix(N, gn, g));
      rough = mix(rough, 0.14 + 0.25 * t.h, g);
      ao = mix(ao, 1.0, g * 0.7);
      emi += g * (body * vI.w * (0.42 + 0.13 * pulse + 0.9 * uAwake + 0.45 * uDark) * (0.85 - 0.25 * uDark) + thru * (0.62 - 0.30 * root) * (1.0 - 0.6 * f));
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
out vec3 vP, vN, vO, vWas;
out vec4 vC;
flat out vec4 vI;
vec3 sway(vec3 p, float w, float s, float time) {
    float k = w * w * 0.6 + w * 0.4, ph = dot(p.xz, vec2(0.11, 0.17)) + iD.x * 6.0;
    vec3 off = vec3(sin(time * uSway.y + ph + w * 2.2) + 0.45 * sin(time * uSway.y * 2.3 + ph * 2.0 + w * 5.0), 0.0,
                    cos(time * uSway.y * 0.83 + ph * 1.3 + w * 2.0));
    off.xz += vec2(0.9, 0.5);                    // steady set of the current
    vec3 away = p - uDiver;
    float d = length(away);
    off += normalize(away * vec3(1.0, 0.2, 1.0) + 1e-4) * 3.5 * smoothstep(3.5, 0.6, d);
    p += off * uSway.x * k * s;
    p.y -= dot(off.xz, off.xz) * uSway.x * 0.10 * k * s;
    return p;
}
void main() {
  mat3 M = instRot();
  float s = length(M[0]);
  vec3 p = instPos(position);
  vWas = p;
  if (aCol.a > 0.002 && uSway.x > 0.0) {
    vWas = sway(p, aCol.a, s, uTime - uDt);
    p = sway(p, aCol.a, s, uTime);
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
uniform float uTile;
in vec3 vP, vN, vO, vWas;
in vec4 vC;
flat in vec4 vI;             // seed, palette, scale, glow
layout(location = 0) out vec4 oCol;
layout(location = 1) out vec4 oVel;
void pal(float k, out vec3 a, out vec3 b) {
  // living tissue and growing edge of common reef builders, as they look in a diver's white light
  if (k < 0.5) { a = vec3(0.190, 0.115, 0.055); b = vec3(0.62, 0.50, 0.33); }          // tan staghorn
  else if (k < 1.5) { a = vec3(0.230, 0.095, 0.095); b = vec3(0.66, 0.35, 0.36); }     // rose
  else if (k < 2.5) { a = vec3(0.120, 0.095, 0.150); b = vec3(0.40, 0.36, 0.66); }     // violet tips
  else if (k < 3.5) { a = vec3(0.115, 0.105, 0.045); b = vec3(0.40, 0.37, 0.17); }     // olive
  else if (k < 4.5) { a = vec3(0.340, 0.100, 0.025); b = vec3(0.78, 0.32, 0.08); }     // orange sponge
  else if (k < 5.5) { a = vec3(0.250, 0.165, 0.040); b = vec3(0.68, 0.51, 0.18); }     // mustard
  else if (k < 6.5) { a = vec3(0.200, 0.028, 0.030); b = vec3(0.52, 0.095, 0.080); }   // wine red
  else if (k < 7.5) { a = vec3(0.035, 0.065, 0.018); b = vec3(0.15, 0.22, 0.055); }    // seagrass
  else if (k < 8.5) { a = vec3(0.105, 0.064, 0.014); b = vec3(0.37, 0.235, 0.042); }   // kelp
  else if (k < 9.5) { a = vec3(0.330, 0.285, 0.215); b = vec3(0.78, 0.73, 0.60); }     // bone and cream
  else if (k < 10.5) { a = vec3(0.085, 0.055, 0.022); b = vec3(0.30, 0.215, 0.085); }  // brown weed
  else if (k < 11.5) { a = vec3(0.150, 0.130, 0.105); b = vec3(0.58, 0.54, 0.46); }    // barnacle
  else { a = vec3(0.045, 0.070, 0.022); b = vec3(0.19, 0.25, 0.075); }                 // green weed
}
void main() {
  oVel = vec4(drift(vP, vWas), 0.0, 1.0);
  vec3 n = normalize(vN), V = normalize(uCam - vP);
  if (uFlora.x > 0.5 && dot(n, V) < 0.0) n = -n;
  vec3 a, b;
  pal(vI.y, a, b);
  float g = vC.g, patchy = vnoise(vO * 2.1), fine = vnoise(vO * 7.0);
  vec3 alb = mix(a, b, smoothstep(0.10, 1.05, g + (patchy - 0.5) * 0.45));
  alb *= (0.72 + 0.50 * h11(vI.x * 3.7)) * mix(vec3(1.0), vec3(1.14, 0.98, 0.82), h11(vI.x * 9.1)) * (0.80 + 0.40 * fine);
  float rough = 0.78, h = 0.5;
  if (uFlora.y > 0.0) {
    Tex t = biplanar(vO, n, 8.0, uTile);
    n = normalize(mix(n, t.n, uFlora.y));
    alb *= 0.50 + 1.0 * t.c;
    h = t.h;
    rough = 0.66 + 0.3 * h;
  }
  #ifdef TENTACLE                // clear flesh around a darker canal, lilac knobs at the ends
  alb = mix(alb * vec3(0.80, 0.74, 0.60), mix(vec3(0.66, 0.44, 0.62), vec3(0.62, 0.60, 0.42), step(0.5, h11(vI.x * 5.3))), smoothstep(0.86, 0.97, g));
  #endif
  float up = n.y;
  // old parts die back: turf and pale skeleton take over from the root
  float dead = smoothstep(0.52, 0.80, vnoise(vP * 1.9) * 0.75 + (1.0 - g) * 0.42 - 0.12 * up) * (1.0 - uFlora.x);
  alb = mix(alb, mix(vec3(0.115, 0.105, 0.060), vec3(0.34, 0.31, 0.25), smoothstep(0.55, 0.8, patchy)) * (0.6 + 0.8 * h), 0.75 * dead);
  Surf s = Surf(vP, n, alb, vec3(0.0), rough, 0.0, vC.r, 0.35 + 0.35 * uFlora.x);
  vec3 c = shade(s);
  // light leaking through thin tissue
  float back = pow(sat(dot(-V, uSun) * 0.6 + 0.4), 3.0) * uFlora.z;
  c += alb * uSunCol * daylight(vP.y) * back * (0.35 + 0.65 * vC.r) * (0.4 + g) * (1.0 - uDark);
  #ifdef TENTACLE
  float rimT = pow(1.0 - abs(dot(n, V)), 1.4);
  c *= 0.80 + 0.35 * rimT;
  c += (alb * 0.55 + 0.05) * (uSunCol * daylight(vP.y) * (1.0 - uDark) * 0.30 + waterCol(-V, vP.y) * 0.5) * rimT * (0.25 + 0.9 * g) * (0.3 + 0.7 * vC.r);
  #endif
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
uniform mat4 uModelWas;
uniform vec4 uAnimWas;
#endif
uniform mat4 uVP;
out vec3 vP, vN, vO, vWas;
out vec2 vUv;
out vec3 vON;
out vec4 vC;
flat out vec4 vI;
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
#ifndef FISH
void pose(inout vec3 p, inout vec3 n, vec4 anim, float time) {
    float ph = anim.x;
    #if KIND == 0                                // shark: lateral wave
      float w = aCol.a, a = sin(ph - w * 2.6) * 0.17 * w * anim.y + anim.z * w * 0.5;
      p.xz = rot(p.xz, a);
      p.x += sin(ph - w * 3.4) * 0.34 * w * w * anim.y;
      n.xz = rot(n.xz, a);
    #elif KIND == 1                              // manta: wings beat, tips lag behind
      float w = aCol.a, b = ph - w * 1.15;
      p.y += (sin(b) * 0.95 * w * w + 0.18 * w) * anim.y;
      p.x *= 1.0 - 0.11 * w * w * abs(sin(b));
      n.x -= sign(position.x) * cos(b) * 0.05 + sign(position.x) * sin(b) * 0.65 * w * anim.y;
    #elif KIND == 2                              // whale: slow vertical wave, long flippers
      float w = aCol.a;
      p.y += sin(ph - w * 2.2) * 1.35 * w * w * anim.y;
      float f = aCol.b;
      p.y += sin(ph * 0.5 + 1.0) * 1.1 * f * f;
      p.z -= f * f * (0.5 + 0.4 * sin(ph * 0.5));
    #elif KIND == 3                              // turtle: front flippers row
      float w = aCol.a, sd = sign(position.x);
      bool front = position.z > -0.30;
      p.y += sin(ph) * w * (front ? 0.42 : 0.10);
      p.z += cos(ph) * w * (front ? 0.24 : 0.05) - w * (front ? 0.10 : 0.0);
    #elif KIND == 4                              // jelly: bell squeezes, arms trail
      float beat = pow(0.5 + 0.5 * sin(ph), 2.0), part = aCol.g, w = aCol.a;
      if (part < 0.1 || part > 0.7) {
        float rim = smoothstep(0.1, 0.5, length(position.xz));
        p.xz *= 1.0 + (0.10 - 0.26 * beat) * rim;
        p.y += (0.05 - 0.10 * beat) * (rim - 0.4) + 0.02 * beat;
      } else {
        float hang = part > 0.37 ? 1.0 : 0.0;       // tentacles ride on the rim, arms hang from the middle
        p.xz *= 1.0 + mix(-0.20 * beat, 0.10 - 0.26 * beat, hang) * (1.0 - w);
        p.y += hang * ((0.05 - 0.10 * beat) * 0.6 + 0.02 * beat) * (1.0 - w);
        p.x += sin(time * 0.9 + w * 5.0 + position.z * 9.0) * 0.12 * w * w;
        p.z += cos(time * 0.7 + w * 4.0 + position.x * 9.0) * 0.12 * w * w;
        p.y -= 0.06 * beat * w;
      }
    #endif
}
#endif
void main() {
  vec3 p = position, n = normal;
  vC = aCol;
  vUv = uv;
  vO = position;
  vON = normal;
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
    vWas = vP - iQ.xyz * iD.w * 5.0 * uDt;
    vN = normalize(r2 * n.x + u2 * n.y + f * n.z);
    vI = iD;
  #else
    vec3 q = position, m = normal;
    pose(q, m, uAnimWas, uTime - uDt);
    pose(p, n, uAnim, uTime);
    vWas = (uModelWas * vec4(q, 1.0)).xyz;
    vP = (uModel * vec4(p, 1.0)).xyz;
    vN = normalize(mat3(uModel) * n);
    vI = vec4(0.0);
  #endif
  gl_Position = uVP * vec4(vP, 1.0);
}`;

const FAUNA_FS = /* glsl */ `
${COMMON}
${TEXTURING}
in vec3 vP, vN, vO, vWas;
in vec2 vUv;
in vec3 vON;
in vec4 vC;
flat in vec4 vI;
uniform float uSpecies, uFade;
layout(location = 0) out vec4 oCol;
layout(location = 1) out vec4 oVel;
float band(float x, float c, float w) { return smoothstep(w, w * 0.55, abs(x - c)); }
void fishSkin(int k, vec2 q, float fin, out vec3 c, out float rough, out float shine) {
  float s = q.x, h = q.y;
  rough = 0.38; shine = 0.16;
  if (k == 0) {                                    // blue tang
    c = mix(vec3(0.030, 0.105, 0.40), vec3(0.018, 0.060, 0.27), h);
    // one dark band from eye to tail along the back, a second loops under it and leaves a blue oval behind the gills
    float pal = smoothstep(0.06, 0.0, abs(h - mix(0.84, 0.60, smoothstep(0.25, 0.95, s))) - 0.13) * smoothstep(0.13, 0.20, s);
    pal = max(pal, smoothstep(0.05, 0.0, abs(h - mix(0.42, 0.56, smoothstep(0.35, 0.9, s))) - 0.05) * smoothstep(0.30, 0.42, s));
    pal = max(pal, smoothstep(0.03, 0.0, abs(s - 0.34 + 0.25 * (h - 0.55) * (h - 0.55)) - 0.035) * smoothstep(0.34, 0.42, h) * step(h, 0.9));
    c = mix(c, vec3(0.006, 0.008, 0.03), pal);
    c = mix(c, vec3(0.95, 0.72, 0.05), smoothstep(0.97, 0.99, s) * step(0.5, fin));
  } else if (k == 1) {                             // emperor angelfish
    float l = sin((h * 1.0 + s * 0.22) * 58.0);
    c = mix(vec3(0.03, 0.09, 0.42), vec3(0.95, 0.75, 0.10), smoothstep(-0.1, 0.35, l));
    c = mix(c, vec3(0.80, 0.86, 0.92), smoothstep(0.17, 0.10, s));
    c = mix(c, vec3(0.01, 0.012, 0.05), band(s, 0.17, 0.045) + band(s, 0.30, 0.05) * smoothstep(0.65, 0.3, h));
    c = mix(c, vec3(0.98, 0.70, 0.08), smoothstep(0.96, 0.99, s) * step(0.5, fin));
  } else if (k == 2) {                             // butterflyfish
    c = mix(vec3(0.66, 0.43, 0.03), vec3(0.60, 0.61, 0.57), smoothstep(0.78, 0.55, s + (h - 0.5) * 0.35));
    c = mix(c, vec3(0.02), band(s - (h - 0.5) * 0.10, 0.20, 0.060));
    c *= 1.0 - 0.45 * smoothstep(0.55, 0.95, sin((s + abs(h - 0.5) * 0.9) * 44.0)) * smoothstep(0.27, 0.33, s) * step(fin, 0.5);
    if (fin > 0.5) c = mix(c, vec3(0.66, 0.41, 0.025), 0.8);
    c = mix(c, vec3(0.02), band(length(q - vec2(0.80, 0.80)), 0.0, 0.07));
  } else if (k == 3) {                             // anthias
    c = mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.27, 0.07), smoothstep(0.2, 0.8, h));
    c = mix(c, vec3(0.85, 0.20, 0.42), smoothstep(0.55, 1.0, s) * 0.6);
    c = mix(c, vec3(0.65, 0.25, 0.85), band(h - s * 0.4, 0.42, 0.05) * smoothstep(0.35, 0.1, s));
  } else if (k == 4 || k == 5) {                   // jack, sardine: silver mirror with a dark back
    c = mix(vec3(0.48, 0.55, 0.58), vec3(0.045, 0.13, 0.17), smoothstep(0.48, 0.80, h));
    c = mix(c, k == 4 ? vec3(0.70, 0.62, 0.25) : vec3(0.10, 0.30, 0.42), band(h, 0.64, 0.035) * 0.7);
    rough = 0.20; shine = 1.0;
  } else if (k == 6) {                             // lanternfish
    c = mix(vec3(0.10, 0.12, 0.16), vec3(0.02, 0.03, 0.05), h);
    rough = 0.28; shine = 0.8;
  } else if (k == 8) {                             // clownfish: white bars edged in black
    c = mix(vec3(1.0, 0.24, 0.012), vec3(0.95, 0.15, 0.008), smoothstep(0.4, 1.0, h));
    float bulge = 0.045 * smoothstep(0.35, 0.0, abs(h - 0.55));
    float d1 = abs(s - 0.265 - 0.02 * (h - 0.5)) - 0.040, d2 = abs(s - 0.565 + bulge * 0.5) - 0.030 - bulge * 0.8, d3 = abs(s - 0.90) - 0.028, d = min(d1, min(d2, d3));
    if (fin > 0.5) { d = min(d2, 0.5); c = mix(c, vec3(0.012), smoothstep(0.62, 0.80, h)); if (s > 0.98) d = 0.5; }
    c = mix(c, vec3(0.012), smoothstep(0.020, 0.012, d));
    c = mix(c, vec3(0.90, 0.92, 0.92), smoothstep(0.004, -0.004, d));
    rough = 0.45; shine = 0.20;
  } else if (k == 9) {                             // moorish idol
    float q1 = s + (h - 0.5) * 0.10;
    c = mix(vec3(0.64, 0.62, 0.50), vec3(0.70, 0.50, 0.07), smoothstep(0.50, 0.64, q1));
    c = mix(c, vec3(0.012, 0.012, 0.016), smoothstep(0.155, 0.175, q1) * smoothstep(0.375, 0.355, q1));
    c = mix(c, vec3(0.012, 0.012, 0.016), smoothstep(0.655, 0.675, q1) * smoothstep(0.885, 0.865, q1));
    c = mix(c, vec3(0.95, 0.42, 0.03), band(length((q - vec2(0.085, 0.72)) * vec2(1.0, 0.25)), 0.0, 0.05));
    if (fin > 0.5) { if (s > 0.98) c = mix(vec3(0.012), vec3(0.85), smoothstep(0.86, 0.94, h)); else if (abs(s - 0.5) < 0.004) c = vec3(0.92, 0.92, 0.88); }
    shine = 0.16;
  } else {                                         // grouper
    float sp = smoothstep(0.62, 0.70, vnoise(vec3(q * vec2(34.0, 22.0), 3.0)));
    c = mix(vec3(0.30, 0.15, 0.08), vec3(0.72, 0.42, 0.24), sp);
    c = mix(c, c * 0.45, 0.5 + 0.5 * sin(s * 26.0));
    rough = 0.55; shine = 0.25;
  }
  c = mix(c, c * 1.25 + 0.06, smoothstep(0.35, 0.05, h) * 0.5 * step(fin, 0.5));
}
void main() {
  oVel = vec4(drift(vP, vWas), 0.0, 1.0);
  vec3 n = normalize(vN), V = normalize(uCam - vP);
  if (!gl_FrontFacing) n = -n;                      // fins are single sheets
  n = normalize(n - V * min(dot(n, V) - 0.06, 0.0)); // edge samples may point away from the eye
  float part = vC.g, fin = step(0.12, part) * step(part, 0.37), eye = step(0.37, part);
  vec3 alb, emi = vec3(0.0);
  float rough = 0.5, shine = 0.0, wrap = 0.12;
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
      // reef manta: black above with pale shoulder bars, white below with a few spots and five gill slits a side
      vec2 q = vec2(abs(vUv.x - 0.5) * 2.0, vUv.y);
      Tex sk = biplanar(vO, normalize(vON), 9.0, 0.9);
      float mot = vnoise(vO * 2.2), fin2 = vnoise(vO * 13.0);
      float sh = smoothstep(0.13, 0.0, abs(q.y - 0.26 - q.x * 0.55 + (mot - 0.5) * 0.10) - 0.06) * smoothstep(0.46, 0.26, q.x) * smoothstep(0.02, 0.10, q.x);
      vec3 T = mix(vec3(0.020, 0.023, 0.028) * (0.7 + 0.7 * mot), vec3(0.33, 0.36, 0.38), sh * 0.8);
      float sp = smoothstep(0.69, 0.74, vnoise(vec3(vO.xz * vec2(7.5, 9.0), 1.0))) * smoothstep(0.42, 0.25, q.x) * smoothstep(0.46, 0.60, q.y) * smoothstep(0.97, 0.90, q.y);
      float feather = (mot - 0.5) * 0.22 + (vnoise(vO * 6.0) - 0.5) * 0.16 + (fin2 - 0.5) * 0.08;
      float edge = max(smoothstep(0.66, 1.02, q.x + feather), 0.8 * smoothstep(0.80, 1.02, q.y + feather * 0.6) * smoothstep(0.10, 0.45, q.x));
      vec3 B = mix(vec3(0.72, 0.73, 0.71) * (0.84 + 0.22 * mot), vec3(0.055, 0.060, 0.068), max(sp * 0.9, edge * 0.9));
      float slit = 0.0, lip = 0.0;
      for (int i = 0; i < 5; i++) {
        float k = float(i), xx = abs(vO.x) - (0.300 - 0.030 * k), hw = 0.135 - 0.013 * k;
        float dz = vO.z - 0.47 + 0.118 * k + xx * 0.42 + xx * xx * 1.6, in2 = smoothstep(hw, hw - 0.05, abs(xx));
        slit = max(slit, smoothstep(0.020, 0.002, abs(dz)) * in2);
        lip = max(lip, smoothstep(0.055, 0.0, dz) * smoothstep(-0.010, 0.012, dz) * in2);
      }
      B *= (1.0 - 0.90 * slit) * (1.0 - 0.38 * lip);
      float top = smoothstep(-0.10, 0.10, vC.b * 2.0 - 1.0);
      alb = mix(B, T, top) * (0.80 + 0.28 * sk.c.g + 0.12 * fin2);
      n = normalize(n + (sk.n - normalize(vON)) * 0.14);
      emi = B * waterCol(vec3(0.0, -1.0, 0.0), vP.y) * 0.55 * (1.0 - top) * (1.0 - uDark);      // light thrown back up from the sand
      rough = mix(0.50, 1.0, max(smoothstep(0.90, 0.98, q.y), smoothstep(0.06, 0.01, q.y)));
    #elif KIND == 2
      Tex t = biplanar(vO, normalize(vN), 9.0, 1.7);
      float d = smoothstep(0.24, 0.40, vUv.y + 0.18 * (vnoise(vO * 1.4) - 0.5));
      alb = mix(vec3(0.42, 0.45, 0.46), vec3(0.045, 0.055, 0.065), d);
      if (fin > 0.5) alb = mix(vec3(0.46, 0.48, 0.48), vec3(0.05), smoothstep(0.45, 0.6, vnoise(vO * vec3(1.2, 3.0, 1.2))));
      alb = mix(alb, vec3(0.45, 0.43, 0.38), smoothstep(0.66, 0.84, vnoise(vO * 9.5) * 0.7 + vnoise(vO * 31.0) * 0.35) * 0.45 * smoothstep(0.9, 0.3, vUv.x));
      alb *= 0.6 + 0.8 * t.c.g;
      n = normalize(n + (normalize(mat3(1.0) * t.n) - normalize(vN)) * 0.25);
      rough = 0.5;
    #elif KIND == 3
      Tex t = biplanar(vO, normalize(vON), 9.0, 0.45);
      if (fin > 0.5) {
        // scales: dark plates with thin pale seams, large on the leading edge, small towards the back
        vec3 q = vO * 24.0, b = floor(q);
        float d1 = 9.0, d2 = 9.0;
        for (int i = 0; i < 8; i++) { vec3 o = b + vec3(i & 1, (i >> 1) & 1, i >> 2); float hh = h31(o + 0.5); vec3 r = o + vec3(hh, fract(hh * 57.31), fract(hh * 113.7)) * 0.7 - q + 0.15; float dd = dot(r, r); if (dd < d1) { d2 = d1; d1 = dd; } else d2 = min(d2, dd); }
        float seam = smoothstep(0.16, 0.03, sqrt(d2) - sqrt(d1)) * exp(-fwidth(q.x + q.z) * 1.5);
        alb = mix(vec3(0.090, 0.066, 0.036) * (0.6 + 0.8 * vnoise(vO * 26.0)), vec3(0.34, 0.30, 0.19), seam * 0.85);
        alb = mix(alb, vec3(0.50, 0.46, 0.33) * (0.8 + 0.3 * vnoise(vO * 12.0)), 0.62 * smoothstep(-0.15, -0.55, vON.y));
        alb *= 0.75 + 0.5 * t.c.g;
        rough = 0.62;
      } else {
        // thirteen scutes and a ring of marginals, each with soft streaks fanning out from its centre
        float ty = clamp(-vO.z / 0.64, -1.0, 1.0), ww = 0.50 * (1.0 - 0.22 * smoothstep(-0.2, 1.0, ty)) * (1.0 + 0.05 * sin(ty * 3.0));
        vec2 q = vec2(abs(vO.x) / ww, ty);
        vec2 cc[9] = vec2[9](vec2(0.0, -0.72), vec2(0.0, -0.40), vec2(0.0, -0.02), vec2(0.0, 0.36), vec2(0.0, 0.68), vec2(0.56, -0.52), vec2(0.56, -0.14), vec2(0.56, 0.22), vec2(0.56, 0.54));
        float d1 = 9.0, d2 = 9.0, id = 0.0;
        vec2 cen = vec2(0.0);
        for (int i = 0; i < 9; i++) { float dd = length(q - cc[i]); if (dd < d1) { d2 = d1; d1 = dd; cen = cc[i]; id = float(i); } else d2 = min(d2, dd); }
        for (int i = 5; i < 9; i++) d2 = min(d2, length(q - cc[i] * vec2(-1.0, 1.0)));
        float rr2 = length(q), ra = atan(q.y, q.x) * 3.5014, wob = (vnoise(vO * 14.0) - 0.5) * 0.030;
        float wall = d2 - d1 + wob, marg = smoothstep(0.805, 0.825, rr2 + wob * 0.5);
        wall = mix(min(wall, abs(rr2 + wob * 0.5 - 0.815) * 2.0), min((0.5 - abs(fract(ra) - 0.5)) * 0.55, abs(rr2 - 0.815) * 2.0), marg);
        vec2 dir = normalize(mix(q - cen, q, marg) + 1e-4);
        float streak = vnoise(vec3(dir * 5.5, id * 7.0 + marg * 31.0 + d1 * 1.2)) * 0.65 + vnoise(vec3(dir * 13.0, id * 3.0 + d1 * 2.0)) * 0.35;
        float age = vnoise(vO * 6.0);
        alb = mix(vec3(0.040, 0.026, 0.012), vec3(0.150, 0.092, 0.038), smoothstep(0.30, 0.74, streak) * (0.35 + 0.65 * smoothstep(0.0, 0.35, d1)));
        alb = mix(alb, vec3(0.085, 0.066, 0.034), 0.45 * age);
        float seam = smoothstep(0.050, 0.012, wall);
        alb = mix(alb, vec3(0.155, 0.125, 0.075), seam * 0.8);
        // an old shell carries algae, thickest along the seams, and a little coralline crust
        float turf = smoothstep(0.50, 0.72, vnoise(vO * 4.3) * 0.60 + vnoise(vO * 17.0) * 0.32 + 0.14 * smoothstep(0.12, 0.0, wall));
        alb = mix(alb, vec3(0.072, 0.082, 0.034) * (0.6 + 0.8 * vnoise(vO * 40.0)), turf * 0.80);
        alb = mix(alb, vec3(0.34, 0.27, 0.25), smoothstep(0.86, 0.90, vnoise(vO * 34.0 + 5.0)) * 0.35);
        alb *= 0.60 + 0.80 * t.c.g;
        n = normalize(n + (t.n - normalize(vON)) * (0.30 + 0.5 * turf));
        rough = mix(0.56, 0.90, turf);
        if (vON.y < -0.1) { alb = vec3(0.56, 0.50, 0.33) * (0.75 + 0.35 * vnoise(vO * 6.0)) * (0.7 + 0.5 * t.c.g); rough = 0.7; }
      }
    #else
      alb = vec3(0.55, 0.70, 0.85);
    #endif
  #endif
  if (eye > 0.5) {
    alb = part < 0.6 ? vec3(0.55, 0.42, 0.16) : vec3(0.004);
    #if !defined(FISH) && (KIND == 3)
      if (part < 0.6) alb = vec3(0.16, 0.12, 0.06);
    #endif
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
    if (uSpecies > 1.5) {                          // sea nettle: amber glass with darker ribs, lace arms
      float ang = atan(vO.x, vO.z), rr = length(vO.xz) * 2.0;
      float rib = pow(abs(sin(ang * 8.0)), 9.0) * smoothstep(0.25, 0.75, rr);
      float thru2 = 0.30 + 1.5 * pow(sat(dot(-V, uSun) * 0.5 + 0.5), 3.0);
      vec3 lit = uSunCol * daylight(vP.y) * thru2 * (1.0 - uDark) * 0.42 + waterCol(n, vP.y) * 0.9 + 0.02;
      vec3 k = part < 0.1 ? mix(vec3(0.92, 0.36, 0.055), vec3(0.50, 0.105, 0.012), rib * 0.85 + 0.3 * smoothstep(0.86, 1.0, rr)) : part > 0.37 ? vec3(0.33, 0.055, 0.012) : vec3(1.0, 0.66, 0.38);
      float fold = 0.5 + 0.5 * vnoise(vO * vec3(22.0, 9.0, 22.0));
      float al = part < 0.1 ? 0.15 + 0.52 * f + 0.26 * rib + 0.10 * smoothstep(0.90, 1.0, rr) : part > 0.37 ? 0.62 * smoothstep(1.3, 0.3, vC.a) : (0.20 + 0.55 * f) * fold * smoothstep(1.05, 0.25, vC.a);
      k *= 0.65 + 0.5 * fold;
      c = k * lit * (0.55 + 0.6 * vC.r) + k * f * lit * 0.5;
      oCol = vec4(fog(c, vP), al * exp(-distance(vP, uCam) * 0.012) * uFade);
      return;
    }
    vec3 tint = mix(vec3(0.50, 0.72, 1.0), vec3(1.0, 0.55, 0.85), uSpecies);
    float part2 = part;
    float a = part2 < 0.1 ? 0.05 + 0.55 * f + 0.10 * smoothstep(0.7, 1.0, abs(sin(atan(vO.x, vO.z) * 16.0))) : part2 > 0.7 ? 0.75 : part2 < 0.35 ? 0.24 + 0.30 * f : 0.20;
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
    shine *= mix(1.0, 0.22, sat(-V.y * 1.4));         // seen from below a mirror fish is a dark shape against the light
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
  /** Draws into one plain target instead of colour plus motion. */
  single?: boolean;
}
/** Every scene shader also reports how far its surface moved on screen by itself; still things leave it at zero. */
const withMotion = (fs: string): string =>
  fs.includes('oVel') || !fs.includes('out vec4 oCol;') ? fs : fs.replace('out vec4 oCol;', 'layout(location = 0) out vec4 oCol;\nlayout(location = 1) out vec4 oVel;').replace('void main() {', 'void main() {\n  oVel = vec4(0.0);');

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
      fragmentShader: o.single ? fs : withMotion(fs),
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

  flora(sway: [number, number], look: [number, number, number, number], tile = 0.4, defines: Record<string, number> = {}): THREE.RawShaderMaterial {
    return this.make(FLORA_VS, FLORA_FS, {
      defines,
      side: look[0] > 0.5 ? THREE.DoubleSide : THREE.FrontSide,
      uniforms: { uSway: { value: new THREE.Vector2(...sway) }, uFlora: { value: new THREE.Vector4(...look) }, uTile: { value: tile } },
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
      uniforms: { uSpecies: { value: 0 }, uFade: { value: 1 }, uModel: { value: new THREE.Matrix4() }, uAnim: { value: new THREE.Vector4() }, uModelWas: { value: new THREE.Matrix4() }, uAnimWas: { value: new THREE.Vector4() } },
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
