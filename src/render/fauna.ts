/** Fish schools and the large animals. Simulation is plain TypeScript, bending happens in the vertex shader. */
import * as THREE from 'three';
import type { AssetLibrary } from './assets';
import type { MaterialKit } from './materials';

export type V3 = [number, number, number];

export interface SchoolDef {
  species: string;
  n: number;
  /** Centre, orbit radius, vertical swing, angular speed, phase. */
  c: V3;
  r: number;
  dy: number;
  w: number;
  ph: number;
  /** Half extents of the school along travel, up and sideways. */
  ext: V3;
  speed: number;
  /** 1 swirls in place like a bait ball. */
  swirl?: number;
}

const SPECIES = ['fish_tang', 'fish_angel', 'fish_butterfly', 'fish_anthias', 'fish_jack', 'fish_sardine', 'fish_lantern', 'fish_grouper', 'fish_clown', 'fish_idol'];
const LENGTH: Record<string, number> = { fish_tang: 0.3, fish_angel: 0.34, fish_butterfly: 0.2, fish_anthias: 0.13, fish_jack: 0.55, fish_sardine: 0.2, fish_lantern: 0.12, fish_grouper: 1.1, fish_clown: 0.09, fish_idol: 0.2 };

/** Shown larger than life, or the city's scale would swallow them. */
const SIZE: Record<string, number> = { fish_tang: 1.9, fish_angel: 1.8, fish_butterfly: 2, fish_anthias: 2.2, fish_jack: 1.7, fish_sardine: 2.1, fish_lantern: 2.6, fish_grouper: 1.4, fish_clown: 2.2, fish_idol: 2 };

interface FishSet {
  sp: number;
  scale: Float32Array;
  slot: Float32Array;
  pos: Float32Array;
  vel: Float32Array;
  phase: Float32Array;
  bend: Float32Array;
  school: Uint16Array;
  n: number;
  lod: { mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>; buf: THREE.InstancedInterleavedBuffer; data: Float32Array; n: number }[];
}

export interface Threat {
  p: V3;
  r: number;
}

const rnd = (s: number): number => {
  const v = Math.sin(s * 12.9898 + 4.1414) * 43758.5453;
  return v - Math.floor(v);
};

export class FishSchools {
  private readonly sets: FishSet[] = [];
  private readonly heads: { p: V3; f: V3; r: V3 }[];
  total = 0;
  drawn = 0;

  constructor(lib: AssetLibrary, kit: MaterialKit, scene: THREE.Object3D, readonly schools: ReadonlyArray<SchoolDef>) {
    this.heads = schools.map(() => ({ p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0] }));
    schools.forEach((_, i) => this.lead(i, 0));
    SPECIES.forEach((name, sp) => {
      const ids = schools.map((s, i) => (s.species === name ? i : -1)).filter((i) => i >= 0);
      const n = ids.reduce((s, i) => s + schools[i].n, 0);
      const model = lib.models.get(name);
      if (!n || !model) return;
      const set: FishSet = {
        sp, n, scale: new Float32Array(n), slot: new Float32Array(n * 3), pos: new Float32Array(n * 3), vel: new Float32Array(n * 3),
        phase: new Float32Array(n), bend: new Float32Array(n), school: new Uint16Array(n), lod: [],
      };
      let k = 0;
      for (const i of ids) {
        const s = schools[i];
        for (let j = 0; j < s.n; j++, k++) {
          const q = k * 3 + sp * 1000;
          const u = Math.acos(1 - 2 * rnd(q));
          const a = rnd(q + 1) * 6.2832;
          const r = Math.cbrt(rnd(q + 2));
          set.slot[k * 3] = Math.cos(u) * r;
          set.slot[k * 3 + 1] = Math.sin(u) * Math.sin(a) * r;
          set.slot[k * 3 + 2] = Math.sin(u) * Math.cos(a) * r;
          set.scale[k] = (SIZE[name] ?? 1) * (0.8 + 0.5 * rnd(q + 3));
          set.phase[k] = rnd(q + 4) * 6.28;
          set.school[k] = i;
          this.target(set, k, 0);
          set.pos.set(TMP, k * 3);
          set.vel.set(this.heads[i].f, k * 3);
        }
      }
      const mat = kit.fish(sp, LENGTH[name]);
      for (const g of model.geo) {
        const data = new Float32Array(n * 12);
        const buf = new THREE.InstancedInterleavedBuffer(data, 12, 1);
        buf.setUsage(THREE.DynamicDrawUsage);
        const ig = new THREE.InstancedBufferGeometry();
        ig.setIndex(g.getIndex());
        for (const key of Object.keys(g.attributes)) ig.setAttribute(key, g.attributes[key]);
        ['iP', 'iQ', 'iD'].forEach((key, j) => ig.setAttribute(key, new THREE.InterleavedBufferAttribute(buf, 4, j * 4)));
        const mesh = new THREE.Mesh(ig, mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = 2;
        scene.add(mesh);
        set.lod.push({ mesh, buf, data, n: 0 });
      }
      this.sets.push(set);
      this.total += n;
    });
  }

  /** Path of a school centre at time t. */
  private lead(i: number, t: number): void {
    const s = this.schools[i];
    const a = t * s.w + s.ph;
    const h = this.heads[i];
    const e = 0.02 * Math.sign(s.w || 1);
    const at = (q: number): V3 => [s.c[0] + Math.cos(q) * s.r * (1 + 0.18 * Math.sin(q * 3 + s.ph)), s.c[1] + Math.sin(q * 2 + s.ph) * s.dy, s.c[2] + Math.sin(q) * s.r * (1 + 0.18 * Math.cos(q * 2))];
    h.p = at(a);
    const p2 = at(a + e);
    let dx = p2[0] - h.p[0];
    let dy = p2[1] - h.p[1];
    let dz = p2[2] - h.p[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    h.f = [dx, dy, dz];
    const rl = Math.hypot(dx, dz) || 1;
    h.r = [dz / rl, 0, -dx / rl];
  }

  private target(set: FishSet, k: number, t: number): void {
    const s = this.schools[set.school[k]];
    const h = this.heads[set.school[k]];
    let a = set.slot[k * 3];
    let b = set.slot[k * 3 + 1];
    let c = set.slot[k * 3 + 2];
    if (s.swirl) {
      // a squat top: wide in the middle, drawn in above and below, every ring leaning its own way
      const waist = Math.sqrt(Math.max(0.06, 1 - 0.80 * b * b)) * (b > 0 ? 1 : 1 + 0.25 * b);
      const rr = (Math.hypot(a, c) * 0.94 + 0.06) * waist;
      const q = Math.atan2(c, a) + (t * 0.55) / (0.35 + rr);
      a = Math.cos(q) * rr;
      c = Math.sin(q) * rr;
      b = b * 0.82 + 0.62 * rr * Math.sin(q + 1.3 * b + t * 0.12) + 0.10 * Math.sin(t * 0.5 + rr * 5) + 0.26 * rr * Math.sin(q * 2 + t * 0.35 + b * 2) + 0.10 * Math.sin(q * 5 + t * 0.9 + k * 0.7);
      a += 0.05 * Math.sin(t * 1.1 + k * 2.3);
      c += 0.05 * Math.cos(t * 1.3 + k * 1.9);
      if (k % 9 === 0) b = b * 1.25 - 0.18 * rr;        // stragglers fray the lower edge of the ball
    } else {
      a += 0.10 * Math.sin(t * 0.35 + k * 1.7);
      b += 0.16 * Math.sin(t * 0.5 + a * 4 + c * 2);
      c += 0.14 * Math.cos(t * 0.42 + a * 3);
    }
    const A = a * s.ext[0];
    const B = b * s.ext[1];
    const C = c * s.ext[2];
    TMP[0] = h.p[0] + h.f[0] * A + h.r[0] * C;
    TMP[1] = h.p[1] + h.f[1] * A * 0.4 + B;
    TMP[2] = h.p[2] + h.f[2] * A + h.r[2] * C;
  }

  update(dt: number, t: number, threats: ReadonlyArray<Threat>): void {
    if (dt <= 0) return;
    for (let i = 0; i < this.schools.length; i++) this.lead(i, t);
    for (const set of this.sets) {
      const { pos, vel } = set;
      for (let k = 0; k < set.n; k++) {
        const o = k * 3;
        const s = this.schools[set.school[k]];
        this.target(set, k, t);
        const x = pos[o];
        const y = pos[o + 1];
        const z = pos[o + 2];
        let ax = (TMP[0] - x) * 1.7;
        let ay = (TMP[1] - y) * 1.7;
        let az = (TMP[2] - z) * 1.7;
        const al = Math.hypot(ax, ay, az);
        const cap = s.speed * 3.4;
        if (al > cap) {
          ax *= cap / al;
          ay *= cap / al;
          az *= cap / al;
        }
        let burst = 0;
        for (const q of threats) {
          const dx = x - q.p[0];
          const dy = y - q.p[1];
          const dz = z - q.p[2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < q.r * q.r) {
            const d = Math.sqrt(d2) || 1;
            const f = ((1 - d / q.r) * 46) / d;
            ax += dx * f;
            ay += dy * f * 0.7;
            az += dz * f;
            burst = Math.max(burst, 1 - d / q.r);
          }
        }
        const vx0 = vel[o];
        const vz0 = vel[o + 2];
        const drag = Math.exp(-2.1 * dt);
        let vx = (vx0 + ax * dt) * drag;
        let vy = (vel[o + 1] + ay * dt) * drag;
        let vz = (vz0 + az * dt) * drag;
        const sp = Math.hypot(vx, vy, vz);
        const mx = s.speed * (1 + burst * 3.2);
        if (sp > mx) {
          vx *= mx / sp;
          vy *= mx / sp;
          vz *= mx / sp;
        }
        vel[o] = vx;
        vel[o + 1] = vy;
        vel[o + 2] = vz;
        pos[o] = x + vx * dt;
        pos[o + 1] = y + vy * dt;
        pos[o + 2] = z + vz * dt;
        const turn = (vx0 * vz - vz0 * vx) / Math.max(0.05, Math.hypot(vx0, vz0) * Math.hypot(vx, vz)) / dt;
        set.bend[k] += (Math.max(-1, Math.min(1, turn * 0.22)) - set.bend[k]) * Math.min(1, dt * 5);
        set.phase[k] += dt * (4.5 + (Math.min(sp, 6) * 2.6) / Math.sqrt(LENGTH[SPECIES[set.sp]] * 3.3));
      }
    }
  }

  cull(cam: THREE.Vector3, planes: ReadonlyArray<THREE.Plane>, keep: number): void {
    this.drawn = 0;
    for (const set of this.sets) {
      const len = LENGTH[SPECIES[set.sp]] * SIZE[SPECIES[set.sp]];
      for (const l of set.lod) l.n = 0;
      const far = Math.min(110, 30 + len * 150);
      const n = Math.ceil(set.n * keep);
      outer: for (let j = 0; j < n; j++) {
        const k = keep < 1 ? Math.floor(j / keep) : j;
        const o = k * 3;
        const x = set.pos[o];
        const y = set.pos[o + 1];
        const z = set.pos[o + 2];
        const d = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
        if (d > far) continue;
        for (const p of planes) if (p.normal.x * x + p.normal.y * y + p.normal.z * z + p.constant < -len * 1.5) continue outer;
        const rel = d / (LENGTH[SPECIES[set.sp]] * set.scale[k]);
        const l = set.lod[rel < 22 ? 0 : rel < 80 ? 1 : 2];
        const t = l.n++ * 12;
        const e = l.data;
        const fade = Math.min(1, (far - d) / 8);
        e[t] = x;
        e[t + 1] = y;
        e[t + 2] = z;
        e[t + 3] = set.scale[k] * fade;
        const vx = set.vel[o];
        const vy = set.vel[o + 1];
        const vz = set.vel[o + 2];
        const vl = Math.hypot(vx, vy, vz) || 1;
        e[t + 4] = vx / vl;
        e[t + 5] = (vy / vl) * 0.9;
        e[t + 6] = vz / vl + 1e-4;
        e[t + 7] = set.phase[k];
        e[t + 8] = set.bend[k];
        e[t + 9] = set.sp;
        e[t + 10] = rnd(k);
        e[t + 11] = Math.min(1, vl / 5);
      }
      for (const l of set.lod) {
        l.mesh.geometry.instanceCount = l.n;
        l.mesh.visible = l.n > 0;
        this.drawn += l.n;
        if (l.n) {
          l.buf.clearUpdateRanges();
          l.buf.addUpdateRange(0, l.n * 12);
          l.buf.needsUpdate = true;
        }
      }
    }
  }

  /** Nearest fish of each species, for the scanner. */
  nearest(p: Readonly<V3>, f: Readonly<V3>, range: number): { species: string; pos: V3; d: number } | null {
    let best: { species: string; pos: V3; d: number } | null = null;
    for (const set of this.sets) {
      for (let k = 0; k < set.n; k += 1) {
        const dx = set.pos[k * 3] - p[0];
        const dy = set.pos[k * 3 + 1] - p[1];
        const dz = set.pos[k * 3 + 2] - p[2];
        const d = Math.hypot(dx, dy, dz);
        if (d > range || (dx * f[0] + dy * f[1] + dz * f[2]) / d < 0.955) continue;
        if (!best || d < best.d) best = { species: SPECIES[set.sp], pos: [set.pos[k * 3], set.pos[k * 3 + 1], set.pos[k * 3 + 2]], d };
      }
    }
    return best;
  }
}
const TMP: V3 = [0, 0, 0];

/* ------------------------------------------------------------------ single animals */
export type AnimalKind = 'shark' | 'manta' | 'whale' | 'turtle' | 'jelly' | 'nettle';
/** Shader variant; both jellyfish share one. */
const KIND: Record<AnimalKind, number> = { shark: 0, manta: 1, whale: 2, turtle: 3, jelly: 4, nettle: 4 };

const F = new THREE.Vector3();
const R = new THREE.Vector3();
const U = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Animal {
  readonly pos = new THREE.Vector3();
  readonly dir = new THREE.Vector3(0, 0, 1);
  scale = 1;
  phase = 0;
  amp = 1;
  turn = 0;
  roll = 0;
  visible = true;
  private seen = false;
  readonly material: THREE.RawShaderMaterial;
  private readonly meshes: THREE.Mesh[];
  private readonly radius: number;

  constructor(lib: AssetLibrary, kit: MaterialKit, scene: THREE.Object3D, readonly kind: AnimalKind, tint = 0) {
    const model = lib.models.get(kind);
    if (!model) throw new Error(`missing model ${kind}`);
    this.material = kit.animal(KIND[kind]);
    this.material.uniforms.uSpecies.value = kind === 'nettle' ? 2 : tint;
    this.radius = model.radius;
    this.meshes = model.geo.map((g) => {
      const m = new THREE.Mesh(g, this.material);
      m.frustumCulled = false;
      m.renderOrder = KIND[kind] === 4 ? 20 : 1;
      m.visible = false;
      scene.add(m);
      return m;
    });
  }

  /** Place, orient and choose a detail level. Returns true when drawn. */
  sync(cam: THREE.Vector3, planes: ReadonlyArray<THREE.Plane>, focal: number, far = 260): boolean {
    const d = this.pos.distanceTo(cam);
    const r = this.radius * this.scale * 1.25;
    let on = this.visible && d - r < far;
    if (on) for (const p of planes) if (p.distanceToPoint(this.pos) < -r) { on = false; break; }
    for (const m of this.meshes) m.visible = false;
    if (!on) return (this.seen = false);
    F.copy(this.dir).normalize();
    R.crossVectors(UP, F).normalize();
    U.crossVectors(F, R);
    if (this.roll) {
      const c = Math.cos(this.roll);
      const s = Math.sin(this.roll);
      const x = R.clone();
      R.multiplyScalar(c).addScaledVector(U, s);
      U.multiplyScalar(c).addScaledVector(x, -s);
    }
    const u = this.material.uniforms;
    const M = u.uModel.value as THREE.Matrix4;
    if (this.seen) {
      (u.uModelWas.value as THREE.Matrix4).copy(M);
      u.uAnimWas.value.copy(u.uAnim.value);
    }
    M.makeBasis(R, U, F).scale(SC.setScalar(this.scale)).setPosition(this.pos);
    u.uAnim.value.set(this.phase, this.amp, this.turn, 0);
    if (!this.seen) {
      (u.uModelWas.value as THREE.Matrix4).copy(M);
      u.uAnimWas.value.copy(u.uAnim.value);
    }
    this.seen = true;
    this.material.uniformsNeedUpdate = true;
    const size = (r / Math.max(1, d - r * 0.5)) * focal;
    this.meshes[size > 0.22 ? 0 : size > 0.05 ? 1 : 2].visible = true;
    return true;
  }
}
const SC = new THREE.Vector3();
