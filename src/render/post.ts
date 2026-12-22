/** Screen-space chain: volumetric light + ambient occlusion at half size, bloom, lens and film. */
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
  float z = textureLod(uDepth, vUv, 0.0).r;
  vec3 p = world(vUv), r = p - uCam;
  float dist = length(r), seed = ign(gl_FragCoord.xy);
  vec3 d = r / dist;
  float ao = 1.0;
  if (z < 0.99999 && dist < 90.0) {
    vec2 e = 1.0 / uHalf;
    vec3 dx1 = world(vUv + vec2(e.x, 0.0)) - p, dx2 = p - world(vUv - vec2(e.x, 0.0));
    vec3 dy1 = world(vUv + vec2(0.0, e.y)) - p, dy2 = p - world(vUv - vec2(0.0, e.y));
    vec3 n = normalize(cross(dot(dx1, dx1) < dot(dx2, dx2) ? dx1 : dx2, dot(dy1, dy1) < dot(dy2, dy2) ? dy1 : dy2));
    ao = mix(1.0, occ(p, n, seed, dist), exp(-dist * 0.022));
  }
  // shafts: sunlight chopped up by waves and buildings, plus halos of the glow field
  float far = min(dist, 150.0), m = max(dot(d, uSun), 0.0);
  float ph = 0.16 + 0.9 * pow(m, 4.0) + 2.4 * pow(m, 22.0);
  vec3 sum = vec3(0.0);
  float prev = 0.0;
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
    float c = textureLod(uCaustics, vec3(uv, floor(fract(uTime / 9.0) * 32.0)), 2.2).r;
    c = c * c * 6.0;
    vec3 e = uSunCol * daylight(x.y) * max(0.0, lit * c - 0.42) * ph * 0.0105 * (1.0 - uDark);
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
  float z = lin(textureLod(uDepth, vUv, 0.0).r), w = 0.0;
  vec4 s = vec4(0.0);
  for (int i = -3; i <= 3; i++) {
    vec2 q = vUv + uDir * float(i) * 1.25;
    float dz = abs(lin(textureLod(uDepth, q, 0.0).r) - z);
    float k = exp(-float(i * i) * 0.16) * exp(-dz / (0.05 * z + 0.05));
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

const FINAL_FS = /* glsl */ `
precision highp float;
uniform sampler2D uHdr, uVol, uBloom, uDepth;
uniform vec2 uHalf, uNF, uOut;
uniform float uTime, uExpo, uGrain, uBlack, uHurt, uAwake;
uniform vec3 uTintLo, uTintHi;
in vec2 vUv;
out vec4 oCol;
float lin(float d) { return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 aces(vec3 c) {
  const mat3 A = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  c = A * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(B * c, 0.0, 1.0);
}
vec4 volume(vec2 uv, float z) {            // depth-aware upsampling keeps halos off silhouettes
  vec2 p = uv * uHalf - 0.5, i = floor(p), f = p - i;
  vec4 s = vec4(0.0);
  float w = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(k & 1, k >> 1), q = (i + o + 0.5) / uHalf;
    float b = mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y);
    float g = b / (0.02 + abs(lin(textureLod(uDepth, q, 0.0).r) - z) / z) + 1e-5;
    s += textureLod(uVol, q, 0.0) * g;
    w += g;
  }
  return s / w;
}
void main() {
  vec2 c = vUv - 0.5;
  float r2 = dot(c, c);
  vec2 uv = vUv;
  float z = lin(textureLod(uDepth, uv, 0.0).r);
  vec2 ca = c * r2 * 0.012;                // faint colour fringe of a dive mask
  vec3 hdr = vec3(textureLod(uHdr, uv + ca, 0.0).r, textureLod(uHdr, uv, 0.0).g, textureLod(uHdr, uv - ca, 0.0).b);
  vec4 v = volume(uv, z);
  vec3 col = hdr * v.a + v.rgb;
  col += textureLod(uBloom, uv, 0.0).rgb * 0.12;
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

export class PostChain {
  readonly u: Uniforms;
  private readonly tri: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.Camera();
  private readonly vol: THREE.RawShaderMaterial;
  private readonly blur: THREE.RawShaderMaterial;
  private readonly down: THREE.RawShaderMaterial;
  private readonly up: THREE.RawShaderMaterial;
  private readonly fin: THREE.RawShaderMaterial;
  hdr!: THREE.WebGLRenderTarget;
  private volA!: THREE.WebGLRenderTarget;
  private volB!: THREE.WebGLRenderTarget;
  private downs: THREE.WebGLRenderTarget[] = [];
  private ups: THREE.WebGLRenderTarget[] = [];
  private w = 0;
  private h = 0;

  constructor(private readonly gl: THREE.WebGLRenderer, kit: MaterialKit, invVP: THREE.IUniform) {
    this.u = {
      uDepth: { value: null }, uHalf: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2() }, uSrc: { value: null }, uDir: { value: new THREE.Vector2() },
      uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uAdd: { value: null }, uHdr: { value: null }, uVol: { value: null }, uBloom: { value: null }, uOut: { value: new THREE.Vector2() },
      uExpo: { value: 1 }, uGrain: { value: 0.022 }, uBlack: { value: 0 }, uHurt: { value: 0 }, uTintLo: { value: new THREE.Vector3(0.90, 1.0, 1.08) }, uTintHi: { value: new THREE.Vector3(1.03, 1.0, 0.98) },
      uTime: kit.shared.uTime, uAwake: kit.shared.uAwake, uInvVP: invVP,
    };
    const flat = (fs: string): THREE.RawShaderMaterial => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FS_TRI, fragmentShader: fs, uniforms: this.u, depthTest: false, depthWrite: false });
    this.vol = kit.make(FS_TRI, VOL_FS, { uniforms: { uDepth: this.u.uDepth, uInvVP: invVP, uHalf: this.u.uHalf } });
    this.vol.depthTest = false;
    this.vol.depthWrite = false;
    this.blur = flat(BLUR_FS);
    this.down = flat(DOWN_FS);
    this.up = flat(UP_FS);
    this.fin = flat(FINAL_FS);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.tri = new THREE.Mesh(g, this.fin);
    this.tri.frustumCulled = false;
    this.scene.add(this.tri);
  }

  resize(w: number, h: number, samples: number): void {
    if (this.hdr && this.w === w && this.h === h && this.hdr.samples === samples) return;
    this.w = w;
    this.h = h;
    this.hdr?.depthTexture?.dispose();
    for (const t of [this.hdr, this.volA, this.volB, ...this.downs, ...this.ups]) t?.dispose();
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.hdr = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, samples, depthTexture: depth, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.volA = rt(w >> 1, h >> 1);
    this.volB = rt(w >> 1, h >> 1);
    this.downs = [];
    this.ups = [];
    for (let i = 1; i <= 6; i++) {
      this.downs.push(rt(w >> i, h >> i));
      if (i < 6) this.ups.push(rt(w >> i, h >> i));
    }
    this.u.uHalf.value.set(w >> 1, h >> 1);
  }

  private pass(m: THREE.RawShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.tri.material = m;
    this.gl.setRenderTarget(target);
    this.gl.render(this.scene, this.cam);
  }

  run(near: number, far: number, out: THREE.WebGLRenderTarget | null, outW: number, outH: number): void {
    const u = this.u;
    u.uDepth.value = this.hdr.depthTexture;
    u.uNF.value.set(near, far);
    this.pass(this.vol, this.volA);
    u.uSrc.value = this.volA.texture;
    u.uDir.value.set(1 / this.volA.width, 0);
    this.pass(this.blur, this.volB);
    u.uSrc.value = this.volB.texture;
    u.uDir.value.set(0, 1 / this.volA.height);
    this.pass(this.blur, this.volA);

    let src: THREE.WebGLRenderTarget = this.hdr;
    this.downs.forEach((d, i) => {
      u.uSrc.value = src.texture;
      u.uPx.value.set(1 / src.width, 1 / src.height);
      u.uFirst.value = i === 0 ? 1 : 0;
      this.pass(this.down, d);
      src = d;
    });
    for (let i = this.ups.length - 1; i >= 0; i--) {
      u.uSrc.value = src.texture;
      u.uPx.value.set(1 / src.width, 1 / src.height);
      u.uAdd.value = this.downs[i].texture;
      this.pass(this.up, this.ups[i]);
      src = this.ups[i];
    }
    u.uHdr.value = this.hdr.texture;
    u.uVol.value = this.volA.texture;
    u.uBloom.value = src.texture;
    u.uOut.value.set(outW, outH);
    this.pass(this.fin, out);
  }
}
