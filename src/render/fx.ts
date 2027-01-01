/** Additive light: halos around relics and crystals, beams between mirrors. */
import * as THREE from 'three';
import { COMMON } from './glsl';
import type { MaterialKit } from './materials';

const additive = (m: THREE.RawShaderMaterial): THREE.RawShaderMaterial => {
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneFactor;
  return m;
};
const quad = (): THREE.InstancedBufferGeometry => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

const HALO_VS = /* glsl */ `
${COMMON}
uniform mat4 uVP;
uniform vec3 uRight, uUp;
in vec3 position;
in vec4 iO, iC;             // centre + radius, colour + kind
out vec2 vQ;
flat out vec4 vC;
out vec3 vP;
void main() {
  vQ = position.xy;
  vC = iC;
  vP = iO.xyz + (uRight * position.x + uUp * position.y) * iO.w;
  gl_Position = uVP * vec4(vP + normalize(uCam - iO.xyz) * min(iO.w * 0.4, 1.0), 1.0);
}`;
const HALO_FS = /* glsl */ `
${COMMON}
in vec2 vQ;
flat in vec4 vC;
in vec3 vP;
out vec4 oCol;
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  float a = pow(1.0 - r, 2.6) * 0.55 + exp(-r * r * 60.0) * 0.8;
  float t = atan(vQ.y, vQ.x);
  a += pow(1.0 - r, 3.0) * 0.35 * pow(0.5 + 0.5 * sin(t * 6.0 + uTime * 0.4 + vC.w * 6.0), 4.0);
  oCol = vec4(vC.rgb * a * exp(-SIGMA * distance(vP, uCam)), 0.0);
}`;

export class Halos {
  private readonly o: THREE.InstancedBufferAttribute;
  private readonly c: THREE.InstancedBufferAttribute;
  private readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.RawShaderMaterial>;
  private n = 0;
  constructor(kit: MaterialKit, scene: THREE.Object3D, axes: Record<string, THREE.IUniform>, private readonly max = 96) {
    const g = quad();
    this.o = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.c = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('iO', this.o);
    g.setAttribute('iC', this.c);
    this.mesh = new THREE.Mesh(g, additive(kit.make(HALO_VS, HALO_FS, { transparent: true, uniforms: { ...axes } })));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 26;
    scene.add(this.mesh);
  }
  begin(): void {
    this.n = 0;
  }
  add(x: number, y: number, z: number, r: number, c: readonly [number, number, number], power: number, seed = 0): void {
    if (this.n >= this.max || power <= 0.001) return;
    this.o.setXYZW(this.n, x, y, z, r);
    this.c.setXYZW(this.n++, c[0] * power, c[1] * power, c[2] * power, seed);
  }
  end(): void {
    this.mesh.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    this.o.needsUpdate = true;
    this.c.needsUpdate = true;
  }
}

const BEAM_VS = /* glsl */ `
${COMMON}
uniform mat4 uVP;
in vec3 position;
in vec4 iA, iB;             // start + radius, end + power
out vec2 vQ;
flat out float vK;
out vec3 vP;
void main() {
  vec3 d = normalize(iB.xyz - iA.xyz), p = mix(iA.xyz, iB.xyz, position.y * 0.5 + 0.5);
  vec3 s = normalize(cross(d, uCam - p));
  vP = p + s * position.x * iA.w;
  vQ = vec2(position.x, dot(p - iA.xyz, d));
  vK = iB.w;
  gl_Position = uVP * vec4(vP, 1.0);
}`;
const BEAM_FS = /* glsl */ `
${COMMON}
in vec2 vQ;
flat in float vK;
in vec3 vP;
uniform vec3 uTint;
out vec4 oCol;
void main() {
  float x = abs(vQ.x), core = exp(-x * x * 26.0), wide = pow(1.0 - x, 2.0) * 0.28;
  float dust = 0.65 + 0.7 * vnoise(vec3(vQ.x * 2.0, vQ.y * 0.9 - uTime * 1.4, uTime * 0.3));
  vec3 c = uTint * (core * 1.6 + wide) * dust * vK;
  oCol = vec4(c * exp(-SIGMA * distance(vP, uCam) * 0.8), 0.0);
}`;

export class Beams {
  private readonly a: THREE.InstancedBufferAttribute;
  private readonly b: THREE.InstancedBufferAttribute;
  private readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.RawShaderMaterial>;
  constructor(kit: MaterialKit, scene: THREE.Object3D, private readonly max = 8, tint: readonly [number, number, number] = [1.0, 0.90, 0.62]) {
    const g = quad();
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('iA', this.a);
    g.setAttribute('iB', this.b);
    const m = additive(kit.make(BEAM_VS, BEAM_FS, { transparent: true, side: THREE.DoubleSide, uniforms: { uTint: { value: new THREE.Vector3(...tint) } } }));
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 25;
    scene.add(this.mesh);
  }
  set(points: ReadonlyArray<readonly [number, number, number]>, radius: number, power: number): void {
    const n = Math.min(this.max, points.length - 1);
    for (let i = 0; i < n; i++) {
      this.a.setXYZW(i, points[i][0], points[i][1], points[i][2], i === 0 && points.length < 9 ? radius * 1.8 : radius);
      this.b.setXYZW(i, points[i + 1][0], points[i + 1][1], points[i + 1][2], power);
    }
    this.mesh.geometry.instanceCount = Math.max(0, n);
    this.mesh.visible = n > 0;
    this.a.needsUpdate = true;
    this.b.needsUpdate = true;
  }
}
