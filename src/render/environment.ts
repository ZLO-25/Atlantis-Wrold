/** Seabed, open water, the surface seen from below, drifting particles, bubbles and the plasma core. */
import * as THREE from 'three';
import { COMMON, FS_TRI, TEXTURING } from './glsl';
import type { MaterialKit } from './materials';
import { VEIN } from '../world/landmarks';

/* ------------------------------------------------------------------ seabed */
const GROUND_VS = /* glsl */ `
${COMMON}
uniform mat4 uVP;
in vec3 position;            // direction xz, radius
out vec3 vP;
void main() {
  vec2 w = uCam.xz + position.xy * position.z;
  vec4 g = textureLod(uGround, w / 840.0 + 0.5, 0.0);
  vP = vec3(w.x, g.x, w.y);
  gl_Position = uVP * vec4(vP, 1.0);
}`;
const GROUND_FS = /* glsl */ `
${COMMON}
${TEXTURING}
in vec3 vP;
out vec4 oCol;
Tex sampleTwice(vec2 p, float layer, float tile, float k) {
  Tex a = planar(p / tile, layer);
  Tex b = planar(mat2(0.80, 0.60, -0.60, 0.80) * p / (tile * 2.7) + 0.37, layer);
  b.n.xz = mat2(0.80, -0.60, 0.60, 0.80) * b.n.xz;
  a.c = mix(a.c, b.c, k);
  a.n = mix(a.n, b.n, k);
  a.h = mix(a.h, b.h, k);
  return a;
}
void main() {
  vec4 g = texture(uGround, vP.xz / 840.0 + 0.5);
  vec3 gn = normalize(vec3(g.y, sqrt(max(0.02, 1.0 - g.y * g.y - g.z * g.z)), g.z));
  float r = length(vP.xz), dist = distance(vP, uCam);
  float n1 = vnoise(vec3(vP.xz * 0.045, 3.0)), n2 = vnoise(vec3(vP.xz * 0.21, 9.0)), n3 = vnoise(vec3(vP.xz * 1.1, 5.0));
  float patchy = n1 * 0.55 + n2 * 0.33 + n3 * 0.12;
  Tex t = sampleTwice(vP.xz, 2.0, 5.2, 0.45);
  vec3 alb = t.c * (0.80 + 0.42 * patchy);
  vec2 dn = t.n.xz;
  float rough = 0.94, ao = 0.72 + 0.28 * t.h, h = t.h;
  float steep = smoothstep(0.86, 0.62, gn.y);
  // old streets showing through the sand
  float town = smoothstep(180.0, 168.0, r) * smoothstep(55.0, 60.0, r);
  float fray = (n2 - 0.5) * 7.0 + (n3 - 0.5) * 2.5;            // sand has eaten into the kerbs
  float street = max(smoothstep(10.5, 6.0, min(abs(vP.x), abs(vP.z)) + fray), max(smoothstep(7.5, 3.5, abs(r - 61.0) + fray), smoothstep(6.5, 3.0, abs(r - 104.0) + fray)));
  float pv = smoothstep(0.42, 0.60, patchy * 0.75 + street * 0.30) * town * (1.0 - steep) * smoothstep(-2.5, -0.8, vP.y + 1.0);
  if (pv > 0.01) {
    Tex p = planar(vP.xz / 7.2, 10.0);
    float k = sat(pv * 1.9 - (1.0 - p.h) * 0.75);
    alb = mix(alb, p.c * (0.72 + 0.3 * n2), k);
    dn = mix(dn, p.n.xz * 1.1, k);
    rough = mix(rough, 0.72 + 0.2 * p.h, k);
    ao = mix(ao, 0.55 + 0.45 * p.h, k);
    h = mix(h, p.h, k);
  }
  float rb = smoothstep(0.56, 0.72, n2 * 0.55 + n1 * 0.45 + smoothstep(150.0, 172.0, r) * 0.10 + steep * 0.3) * (1.0 - pv * 0.7);
  if (rb > 0.01) {
    Tex p = sampleTwice(vP.xz, 3.0, 3.1, 0.35);
    float k = sat(rb * 1.7 - (1.0 - p.h) * 0.6);
    alb = mix(alb, p.c, k);
    dn = mix(dn, p.n.xz * 1.2, k);
    ao = mix(ao, 0.45 + 0.55 * p.h, k);
    h = mix(h, p.h, k);
  }
  vec3 N = normalize(vec3(gn.x + dn.x, gn.y, gn.z + dn.y));
  float deep = smoothstep(-14.0, -34.0, vP.y);
  if (steep > 0.01) {
    Tex p = biplanar(vP, gn, 1.0, 9.0);
    if (deep > 0.01) {          // the rift cuts through bedded rock: hard shelves over soft, undercut layers
      Tex q = biplanar(vP + 7.0, gn, 1.0, 31.0);
      float bed = vP.y * 0.17 + (vnoise(vec3(vP.y * 0.09, 2.0, 0.0)) - 0.5) * 2.2 + (vnoise(vP * vec3(0.035, 0.0, 0.035)) - 0.5) * 2.6 + (vnoise(vP * vec3(0.16, 0.05, 0.16)) - 0.5) * 0.55 + q.h * 0.25;
      float f = fract(bed), hard = h11(floor(bed) * 3.7);
      float shelf = smoothstep(0.70, 0.93, f) * (1.0 - smoothstep(0.93, 1.0, f)), under = smoothstep(0.0, 0.05, f) * smoothstep(0.42, 0.06, f);
      float brk = smoothstep(0.28, 0.66, vnoise(vP * vec3(0.075, 0.13, 0.075) + 3.0));   // shelves break off and pick up again
      shelf *= brk; under *= 0.25 + 0.75 * brk;
      float flute = vnoise(vP * vec3(0.42, 0.045, 0.42));
      p.c = mix(p.c, q.c, 0.6) * mix(1.0, (0.62 + 0.75 * hard) * (0.70 + 0.65 * flute) * (1.0 + 0.5 * shelf) * (1.0 - 0.72 * under), deep);
      p.n = normalize(mix(p.n, q.n, 0.45) + vec3(gn.x, 0.0, gn.z) * (flute - 0.5) * deep + vec3(0.0, 1.1 * shelf - 0.9 * under, 0.0) * deep);
      p.h = mix(p.h, p.h * (1.0 - 0.8 * under), deep);
    }
    alb = mix(alb, p.c * 0.9, steep);
    N = normalize(mix(N, p.n, steep));
    ao = mix(ao, 0.5 + 0.5 * p.h, steep);
  }
  float al = smoothstep(0.60, 0.80, (1.0 - n1) * 0.50 + n2 * 0.34 + n3 * 0.22) * (1.0 - steep * 0.6) * smoothstep(-40.0, -14.0, vP.y);
  if (al > 0.01) {
    Tex p = planar(vP.xz / 2.6, 4.0);
    float k = sat(al * 1.5 - (1.0 - p.h) * 0.5) * 0.85;
    alb = mix(alb, p.c * vec3(0.85, 0.95, 0.72), k);
    N = normalize(mix(N, normalize(vec3(gn.x + p.n.x, gn.y, gn.z + p.n.z)), k));
  }
  alb = mix(alb, alb * vec3(0.40, 0.42, 0.52), smoothstep(-30.0, -80.0, vP.y));
  // a vein of molten orichalcum splits the floor of the rift and climbs its wall
  vec3 emi = vec3(0.0);
  if (vP.y < -18.0 && r > 190.0) {
    vec2 q = vP.xz - vec2(${VEIN.x.toFixed(1)}, ${VEIN.z.toFixed(1)});
    float u = dot(q, vec2(${VEIN.dx}, ${VEIN.dz})), w = 0.85 * smoothstep(40.0, 18.0, abs(u)) * (1.0 - steep) * (0.45 + 0.9 * vnoise(vec3(u * 0.35, 4.0, 0.0)));
    float d = abs(dot(q, vec2(${-VEIN.dz}, ${VEIN.dx})) + (vnoise(vec3(u * 0.13, 1.0, 0.0)) - 0.5) * 6.0 + (vnoise(vec3(vP.xz * 0.6, 2.0)) - 0.5) * 2.0);
    float fork = abs(dot(q - vec2(4.0, 2.0), vec2(-0.86, 0.51)) + (vnoise(vec3(vP.xz * 0.28, 8.0)) - 0.5) * 6.0);
    d = min(d, fork + 0.35 + 0.035 * abs(u));
    float hot = sat((w - d) / (0.85 * w + 0.01)), skin = smoothstep(0.38, 0.60, vnoise(vec3(vP.xz * 1.6, uTime * 0.08)) * 0.7 + vnoise(vec3(vP.xz * 4.3, uTime * 0.12)) * 0.3);
    emi = (mix(vec3(0.55, 0.045, 0.004), vec3(4.2, 1.05, 0.09), hot * hot * (1.0 - skin)) * hot * (1.0 - 0.72 * skin * smoothstep(0.1, 0.5, hot)) + vec3(0.34, 0.050, 0.004) * exp(-d * 0.42) * sat(w * 4.0)) * (0.85 + 0.15 * sin(uTime * 0.7 + u * 0.2));
    alb *= 1.0 - 0.8 * exp(-max(d - w, 0.0) * 0.7) * sat(w * 4.0);
    ao *= 1.0 - 0.6 * exp(-abs(d - w - 0.25) * 3.0) * sat(w * 4.0);
    // the walls stand in the red light of the vein and the blue of the open water above
    float near = 1.0 / (1.0 + dot(q, q) * 0.0007), rise = max(vP.y + 92.0, 0.0);
    emi += alb * steep * near * (vec3(6.0, 1.45, 0.17) * exp(-rise * 0.050) * sat(0.75 - N.y * 0.8) + vec3(0.14, 0.46, 0.95) * smoothstep(0.0, 60.0, rise) * sat(0.4 + N.y));
  }
  Surf s = Surf(vP, N, alb, emi, rough, 0.0, ao * g.w, 0.0);
  oCol = vec4(fog(shade(s), vP), 1.0);
}`;

/** Fan of rings that follows the diver: 15 cm steps underfoot, 20 m near the horizon. */
export function seabed(kit: MaterialKit, rings: number, segs: number): THREE.Mesh {
  const pos = new Float32Array((rings * segs + 1) * 3);
  const idx: number[] = [];
  let o = 3;
  for (let i = 0; i < rings; i++) {
    const r = 0.35 * (Math.exp((i / (rings - 1)) * 7.55) - 0.9);
    for (let k = 0; k < segs; k++) {
      const a = ((k + (i & 1) * 0.5) / segs) * Math.PI * 2;
      pos[o++] = Math.cos(a);
      pos[o++] = Math.sin(a);
      pos[o++] = r;
    }
  }
  const at = (i: number, k: number): number => 1 + i * segs + (k % segs);
  for (let k = 0; k < segs; k++) idx.push(0, at(0, k + 1), at(0, k));
  for (let i = 0; i < rings - 1; i++) {
    for (let k = 0; k < segs; k++) {
      const a = at(i, k);
      const b = at(i, k + 1);
      const c = at(i + 1, k);
      const d = at(i + 1, k + 1);
      if (i & 1) idx.push(a, b, d, a, d, c);
      else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, kit.make(GROUND_VS, GROUND_FS, { side: THREE.DoubleSide }));
  m.frustumCulled = false;
  m.renderOrder = 5;
  return m;
}

/* ------------------------------------------------------------------ open water and the surface */
const BACK_FS = /* glsl */ `
${COMMON}
uniform mat4 uInvVP;
in vec2 vUv;
out vec4 oCol;
void main() {
  vec4 q = uInvVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  oCol = vec4(waterCol(normalize(q.xyz / q.w - uCam), uCam.y), 1.0);
}`;
export function openWater(kit: MaterialKit): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  const mat = kit.make(FS_TRI, BACK_FS);
  mat.depthTest = false;
  mat.depthWrite = false;
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = -100;
  return m;
}

const SURF_VS = /* glsl */ `
${COMMON}
uniform mat4 uVP;
in vec3 position;
out vec3 vP;
void main() { vP = vec3(position.x + uCam.x, SURF, position.z + uCam.z); gl_Position = uVP * vec4(vP, 1.0); }`;
const SURF_FS = /* glsl */ `
${COMMON}
in vec3 vP;
out vec4 oCol;
vec2 wave(vec2 p, float t, float px) {
  vec2 g = vec2(0.0);
  float a = 0.0;
  for (int i = 0; i < 12; i++) {
    float f = 0.10 * pow(1.52, float(i));
    vec2 d = vec2(cos(a), sin(a));
    float ph = dot(p, d) * f + t * sqrt(f * 9.8) * 0.55 + float(i) * 1.7;
    g += d * cos(ph) * exp(sin(ph) - 1.0) * 0.115 * pow(0.87, float(i)) * smoothstep(2.6, 0.9, px * f);   // ripples finer than a pixel fade out
    a += 2.399;
  }
  return g;
}
void main() {
  vec3 d = normalize(vP - uCam);
  float dist = distance(vP, uCam);
  float foot = max(length(dFdx(vP.xz)), length(dFdy(vP.xz)));
  vec2 g = wave(vP.xz + 2.2 * vec2(vnoise(vec3(vP.xz * 0.06, uTime * 0.05)), vnoise(vec3(vP.zx * 0.06, 7.0 + uTime * 0.05))), uTime, foot);
  vec3 n = normalize(vec3(g.x, -1.0, g.y));
  vec3 below = waterCol(reflect(d, n), SURF - 6.0) * 0.72;
  float ci = sat(dot(d, -n)), k = 1.0 - 1.333 * 1.333 * (1.0 - ci * ci);
  vec3 c = below;
  float rim = smoothstep(-0.06, 0.20 + foot * 0.35, k);             // Snell's window, softened where waves are smaller than a pixel
  if (rim > 0.0) {
    float ct = sqrt(max(k, 0.0));
    vec3 t = normalize(1.333 * d + (1.333 * ci - ct) * n);
    float rs = (1.333 * ci - ct) / (1.333 * ci + ct), rp = (1.333 * ct - ci) / (1.333 * ct + ci);
    float f = 0.5 * (rs * rs + rp * rp);
    vec3 sky = mix(vec3(0.42, 0.76, 1.0), vec3(0.07, 0.30, 0.72), pow(sat(t.y), 0.7)) * 1.05;
    float s = max(dot(t, normalize(uSun * vec3(1.45, 1.0, 1.45))), 0.0);
    sky += vec3(1.0, 0.95, 0.82) * (pow(s, 1800.0) * 120.0 + pow(s, 260.0) * 7.0 + pow(s, 28.0) * 0.55);
    c = mix(below, mix(sky * (1.0 - uDark * 0.9), below, f), rim);
  }
  oCol = vec4(fog(c, vP), 1.0);
}`;
export function waterSurface(kit: MaterialKit): THREE.Mesh {
  const g = new THREE.RingGeometry(0.01, 1400, 64, 6).rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, kit.make(SURF_VS, SURF_FS, { side: THREE.DoubleSide }));
  m.frustumCulled = false;
  m.renderOrder = 8;
  return m;
}

/* ------------------------------------------------------------------ marine snow */
const SNOW_VS = /* glsl */ `
${COMMON}
uniform mat4 uVP;
uniform vec2 uView;
in vec3 position;
out float vA;
out vec3 vL;
void main() {
  float id = position.x * 91.7 + position.y * 17.3;
  vec3 box = vec3(46.0, 30.0, 46.0);
  vec3 p = position * box + vec3(uTime * 0.16, -uTime * (0.10 + 0.16 * h11(id)), uTime * 0.09);
  p.xz += vec2(sin(uTime * 0.31 + id), cos(uTime * 0.27 + id * 1.7)) * 0.5;
  p = uCam + mod(p - uCam, box) - box * 0.5;
  float d = distance(p, uCam), sz = mix(0.007, 0.026, pow(h11(id + 3.0), 4.0));
  gl_Position = uVP * vec4(p, 1.0);
  float px = sz * uView.y / max(gl_Position.w, 0.1);
  gl_PointSize = clamp(px, 1.6, 26.0);
  vA = smoothstep(23.0, 12.0, d) * smoothstep(0.35, 1.3, d) * min(1.0, px * px / 2.4) * 0.75;
  vec3 v = normalize(p - uCam);
  float cone = smoothstep(0.80, 0.965, dot(v, uFwd));
  vL = uSunCol * daylight(p.y) * (0.10 + 0.55 * pow(max(dot(v, uSun), 0.0), 4.0)) * (1.0 - uDark) + glowVol(p) * 1.6 + uLamp.rgb * uLamp.w * cone * 0.22 / (1.0 + d * d * 0.02) + vec3(0.004, 0.012, 0.02);
}`;
const SNOW_FS = /* glsl */ `
precision highp float;
in float vA;
in vec3 vL;
out vec4 oCol;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  float a = exp(-r * 3.2) * step(r, 1.0) * vA;
  oCol = vec4(vL * a, a * 0.35);
}`;
export function marineSnow(kit: MaterialKit, count: number, view: THREE.IUniform): THREE.Points {
  const p = new Float32Array(count * 3);
  let s = 1234567;
  for (let i = 0; i < p.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    p[i] = s / 4294967296;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const mat = kit.make(SNOW_VS, SNOW_FS, { transparent: true, uniforms: { uView: view } });
  mat.blending = THREE.CustomBlending;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  const m = new THREE.Points(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 30;
  return m;
}

/* ------------------------------------------------------------------ bubbles */
const BUB_VS = /* glsl */ `
${COMMON}
uniform mat4 uVP;
uniform vec3 uRight, uUp;
in vec3 position;
in vec4 iO;                  // origin, birth time (negative: endless column, value is minus the phase)
in vec4 iS;                  // spread, rise height, size, seed
out vec2 vQ;
out vec3 vP;
out float vA;
void main() {
  float speed = 1.5 + 1.1 * h11(iS.w), life = iS.y / speed;
  float age = iO.w < 0.0 ? mod(uTime - iO.w * life, life) : uTime - iO.w;
  float k = age / life;
  bool on = age >= 0.0 && k < 1.0;
  float a = iS.w * 40.0 + age * (1.3 + h11(iS.w + 2.0));
  vec3 p = iO.xyz + vec3(cos(iS.w * 90.0), 0.0, sin(iS.w * 90.0)) * iS.x * (0.35 + k * 1.6 * h11(iS.w + 5.0));
  p += vec3(cos(a * 2.0), 0.0, sin(a * 2.0)) * 0.12 * min(1.0, age);
  p.y += age * speed;
  float sz = iS.z * (0.7 + 0.8 * k) * smoothstep(0.0, 0.04, k) * smoothstep(1.0, 0.93, k);
  float w = 1.0 + 0.16 * sin(uTime * 9.0 + iS.w * 60.0);
  vP = p;
  vQ = position.xy;
  vA = on ? 1.0 : 0.0;
  gl_Position = on ? uVP * vec4(p + (uRight * position.x * w + uUp * position.y / w) * sz, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const BUB_FS = /* glsl */ `
${COMMON}
uniform vec3 uRight, uUp;
in vec2 vQ;
in vec3 vP;
in float vA;
out vec4 oCol;
void main() {
  float r2 = dot(vQ, vQ);
  if (r2 > 1.0) discard;
  float z = sqrt(1.0 - r2);
  vec3 V = normalize(vP - uCam), n = normalize(uRight * vQ.x + uUp * vQ.y - V * z);
  vec3 r = reflect(V, n);
  float f = pow(1.0 - z, 2.4);
  vec3 c = waterCol(r, vP.y) * (0.5 + 3.4 * f);
  float hi = pow(max(dot(r, uSun), 0.0), 60.0) + 0.5 * pow(max(dot(-r, uSun), 0.0), 30.0);
  c += uSunCol * daylight(vP.y) * hi * 5.0 * (1.0 - uDark) + glowVol(vP) * (0.6 + f * 2.0) + uLamp.rgb * uLamp.w * 0.10 * pow(z, 24.0);
  float a = (0.10 + 0.85 * f + hi) * exp(-distance(vP, uCam) * 0.016);
  oCol = vec4(fog(c, vP) * min(a, 1.0), min(a, 1.0) * 0.7);
}`;
export class Bubbles {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.RawShaderMaterial>;
  private readonly o: THREE.InstancedBufferAttribute;
  private readonly s: THREE.InstancedBufferAttribute;
  private head: number;
  private readonly fixed: number;

  constructor(kit: MaterialKit, vents: ReadonlyArray<readonly [number, number, number, number]>, axes: { uRight: THREE.IUniform; uUp: THREE.IUniform }, perVent = 46, spare = 220) {
    this.fixed = vents.length * perVent;
    const n = this.fixed + spare;
    const o = new Float32Array(n * 4);
    const s = new Float32Array(n * 4);
    vents.forEach((v, i) => {
      for (let k = 0; k < perVent; k++) {
        const j = (i * perVent + k) * 4;
        const h = Math.abs(Math.sin((i * 57 + k) * 12.9898) * 43758.5453) % 1;
        o.set([v[0], v[1], v[2], -(0.001 + h)], j);
        s.set([0.5 + v[3] * 0.4, 16 + 16 * h, 0.03 + 0.09 * h * h * v[3], (k * 0.618 + i * 0.37) % 1], j);
      }
    });
    for (let i = this.fixed; i < n; i++) o[i * 4 + 3] = 1e9;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.o = new THREE.InstancedBufferAttribute(o, 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.s = new THREE.InstancedBufferAttribute(s, 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('iO', this.o);
    g.setAttribute('iS', this.s);
    g.instanceCount = n;
    const mat = kit.make(BUB_VS, BUB_FS, { transparent: true, uniforms: { ...axes } });
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.OneFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 28;
    this.head = this.fixed;
  }

  /** Release a handful of bubbles, for breathing, sonar bursts and awakened crystals. */
  puff(x: number, y: number, z: number, time: number, count: number, spread = 0.25, size = 0.05, rise = 14): void {
    const total = this.o.count;
    for (let k = 0; k < count; k++) {
      const i = this.head;
      this.head = this.head + 1 >= total ? this.fixed : this.head + 1;
      this.o.setXYZW(i, x, y, z, time + k * 0.03);
      this.s.setXYZW(i, spread, rise, size * (0.4 + Math.random()), Math.random());
    }
    this.o.needsUpdate = true;
    this.s.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ the core */
const CORE_VS = /* glsl */ `
${COMMON}
uniform mat4 uVP;
uniform vec4 uBall;
in vec3 position;
out vec3 vP, vL;
void main() { vL = position; vP = uBall.xyz + position * uBall.w; gl_Position = uVP * vec4(vP, 1.0); }`;
const CORE_FS = /* glsl */ `
${COMMON}
uniform vec4 uBall;
in vec3 vP, vL;
out vec4 oCol;
float fb(vec3 p) { return vnoise(p) * 0.55 + vnoise(p * 2.1 + 3.0) * 0.28 + vnoise(p * 4.3 + 7.0) * 0.17; }
void main() {
  vec3 n = normalize(vL), V = normalize(uCam - vP);
  float nv = max(dot(n, V), 0.0);
  // three shells of slow plasma under a glass skin
  float a = 0.0;
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    vec3 s = normalize(n + refract(-V, n, 0.75) * (0.30 * k)) * (2.4 + k * 1.4);
    float t = uTime * (0.16 + 0.05 * k);
    vec3 w = s + vec3(fb(s + t), fb(s.zxy - t), fb(s.yzx + t * 0.7)) * 1.5;
    float f = 1.0 - abs(fb(w) * 2.0 - 1.0);
    f = pow(f, 7.0 - 0.5 * uAwake);
    a += f;
  }
  float beat = 0.85 + 0.15 * sin(uTime * (0.8 + 1.6 * uAwake));
  float heat = sat(a * 0.62), crust = smoothstep(0.30, 0.75, fb(n * 3.1 + uTime * 0.03));
  // dark plates over molten metal; where the plates part the light is white hot
  float limb = 0.30 + 0.95 * nv;
  vec3 molten = mix(vec3(1.10, 0.095, 0.006), vec3(5.0, 1.02, 0.07), heat) * limb * mix(1.0, 0.22, crust * (1.0 - heat));
  molten += vec3(8.0, 3.6, 0.55) * pow(heat, 4.0) * limb + vec3(1.6, 0.34, 0.03) * nv * nv;            // the heart shines through the plates
  vec3 plasma = mix(vec3(0.008, 0.11, 0.21), vec3(0.16, 1.35, 1.75), smoothstep(0.12, 0.85, heat)) + vec3(3.6, 2.7, 1.3) * pow(heat, 6.0);   // awake: sunlight caught in clear water
  vec3 rim = mix(vec3(1.9, 0.40, 0.04), vec3(0.8, 1.9, 2.0), uAwake * 0.8) * pow(1.0 - nv, 2.2);
  vec3 col = (mix(molten, plasma, uAwake * 0.94) + rim) * beat;
  col += waterCol(reflect(-V, n), vP.y) * pow(1.0 - nv, 4.0);
  oCol = vec4(fog(col, mix(uCam, vP, 0.45)), 1.0);   // bright enough to carry through the water
}`;
export function plasmaCore(kit: MaterialKit, x: number, y: number, z: number, r: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 12), kit.make(CORE_VS, CORE_FS, { uniforms: { uBall: { value: new THREE.Vector4(x, y, z, r) } } }));
  m.frustumCulled = false;
  return m;
}
