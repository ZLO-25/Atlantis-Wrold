/** Draws thousands of placed models: per frame frustum and size culling, three detail levels, one draw per level. */
import * as THREE from 'three';
import type { Lods } from './assets';
import { DEPTH_FS, DEPTH_VS } from './materials';

export const STRIDE = 16; // three matrix rows + seed, hue, growth, glow

export interface Placement {
  asset: string;
  x: number;
  y: number;
  z: number;
  yaw?: number;
  pitch?: number;
  roll?: number;
  s?: number;
  seed?: number;
  hue?: number;
  grow?: number;
  glow?: number;
}

const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const M = new THREE.Matrix4();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

export function writePlacement(p: Placement, out: Float32Array, o: number): void {
  M.compose(P.set(p.x, p.y, p.z), Q.setFromEuler(E.set(p.pitch ?? 0, p.yaw ?? 0, p.roll ?? 0, 'YXZ')), S.setScalar(Math.max(1e-4, p.s ?? 1)));
  writeMatrix(M, out, o);
  out[o + 12] = p.seed ?? 0;
  out[o + 13] = p.hue ?? 0.8;
  out[o + 14] = p.grow ?? 0.5;
  out[o + 15] = p.glow ?? 1;
}
export function writeMatrix(m: THREE.Matrix4, out: Float32Array, o: number): void {
  const e = m.elements;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out[o + r * 4 + c] = e[c * 4 + r];
}

interface Level {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;
  pre?: THREE.Mesh;
  buf: THREE.InstancedInterleavedBuffer;
  data: Float32Array;
  n: number;
}

export interface BatchOptions {
  /** Farthest draw distance in metres. */
  far?: number;
  shadow?: boolean;
  /** Screen-size bias, above 1 keeps detail longer. */
  detail?: number;
  /** Depth-only material drawn first. */
  prepass?: THREE.Material;
}

export class Batch {
  readonly data: Float32Array;
  readonly count: number;
  readonly levels: Level[] = [];
  private readonly sphere: Float32Array;
  drawn = 0;
  tris = 0;

  constructor(readonly lods: Lods, list: ReadonlyArray<Placement>, material: THREE.Material, scene: THREE.Object3D, readonly opt: BatchOptions) {
    this.count = list.length;
    this.data = new Float32Array(this.count * STRIDE);
    this.sphere = new Float32Array(this.count * 4);
    list.forEach((p, i) => writePlacement(p, this.data, i * STRIDE));
    for (let i = 0; i < this.count; i++) this.refresh(i);
    for (const g of lods.geo) {
      const data = new Float32Array(this.count * STRIDE);
      const buf = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1);
      buf.setUsage(THREE.DynamicDrawUsage);
      const ig = new THREE.InstancedBufferGeometry();
      ig.setIndex(g.getIndex());
      for (const k of Object.keys(g.attributes)) ig.setAttribute(k, g.attributes[k]);
      ['iA', 'iB', 'iC', 'iD'].forEach((k, j) => ig.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, j * 4)));
      ig.instanceCount = 0;
      const mesh = new THREE.Mesh(ig, material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.name = lods.name;
      scene.add(mesh);
      let pre: THREE.Mesh | undefined;
      if (opt.prepass) {
        pre = new THREE.Mesh(ig, opt.prepass);
        pre.frustumCulled = false;
        pre.matrixAutoUpdate = false;
        pre.renderOrder = -50;
        scene.add(pre);
      }
      this.levels.push({ mesh, pre, buf, data, n: 0 });
    }
  }

  /** Move one instance. A scale of 0 hides it. */
  set(i: number, p: Placement): void {
    writePlacement(p, this.data, i * STRIDE);
    this.refresh(i);
  }
  setMatrix(i: number, m: THREE.Matrix4): void {
    writeMatrix(m, this.data, i * STRIDE);
    this.refresh(i);
  }
  setParam(i: number, slot: 0 | 1 | 2 | 3, v: number): void {
    this.data[i * STRIDE + 12 + slot] = v;
  }

  private refresh(i: number): void {
    const d = this.data;
    const o = i * STRIDE;
    const c = this.lods.center;
    for (let r = 0; r < 3; r++) this.sphere[i * 4 + r] = d[o + r * 4] * c.x + d[o + r * 4 + 1] * c.y + d[o + r * 4 + 2] * c.z + d[o + r * 4 + 3];
    this.sphere[i * 4 + 3] = this.lods.radius * Math.hypot(d[o], d[o + 4], d[o + 8]);
  }

  cull(cam: THREE.Vector3, planes: ReadonlyArray<THREE.Plane>, focal: number, bias: number): void {
    const { sphere: sp, data, levels } = this;
    const far = this.opt.far ?? 420;
    const det = bias * (this.opt.detail ?? 1) * focal;
    const last = levels.length - 1;
    for (const l of levels) l.n = 0;
    this.drawn = 0;
    this.tris = 0;
    outer: for (let i = 0; i < this.count; i++) {
      const o = i * 4;
      const r = sp[o + 3];
      if (r < 0.002) continue;
      const x = sp[o];
      const y = sp[o + 1];
      const z = sp[o + 2];
      const dx = x - cam.x;
      const dy = y - cam.y;
      const dz = z - cam.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > (far + r) * (far + r)) continue;
      for (let k = 0; k < planes.length; k++) {
        const p = planes[k];
        if (p.normal.x * x + p.normal.y * y + p.normal.z * z + p.constant < -r) continue outer;
      }
      const size = (r / Math.max(Math.sqrt(d2) - r * 0.6, 0.3)) * det;
      if (size < 0.0035) continue;
      const l = levels[Math.min(last, size > 0.34 ? 0 : size > 0.095 ? 1 : 2)];
      const s = i * STRIDE;
      const t = l.n * STRIDE;
      for (let k = 0; k < STRIDE; k++) l.data[t + k] = data[s + k];
      l.n++;
      this.drawn++;
    }
    for (const l of levels) {
      const g = l.mesh.geometry;
      g.instanceCount = l.n;
      l.mesh.visible = l.n > 0;
      if (l.pre) l.pre.visible = l.n > 0;
      if (l.n > 0) {
        l.buf.clearUpdateRanges();
        l.buf.addUpdateRange(0, l.n * STRIDE);
        l.buf.needsUpdate = true;
        this.tris += ((g.index?.count ?? 0) / 3) * l.n;
      }
    }
  }

  /** Everything at medium detail, for the one-off sun shadow map. */
  depthMesh(material: THREE.Material): THREE.Mesh {
    const g = this.lods.geo[Math.min(1, this.lods.geo.length - 1)];
    const buf = new THREE.InstancedInterleavedBuffer(this.data.slice(), STRIDE, 1);
    const ig = new THREE.InstancedBufferGeometry();
    ig.setIndex(g.getIndex());
    ig.setAttribute('position', g.getAttribute('position'));
    ['iA', 'iB', 'iC'].forEach((k, j) => ig.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, j * 4)));
    ig.instanceCount = this.count;
    const m = new THREE.Mesh(ig, material);
    m.frustumCulled = false;
    return m;
  }
}

export const depthMaterial = (lightVP: THREE.IUniform): THREE.RawShaderMaterial =>
  new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: DEPTH_VS, fragmentShader: DEPTH_FS, uniforms: { uLightVP: lightVP }, side: THREE.DoubleSide, colorWrite: false });
