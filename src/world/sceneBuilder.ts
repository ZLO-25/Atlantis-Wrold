import {
  type Mat3x4,
  PI,
  TAU,
  cl,
  cromPoints,
  fh,
  hc,
  mk,
  rr,
} from '../core/math';
import {
  CONDUITS,
  type Collider,
  FK,
  STELAE,
  TOUR_DURATION_SEC,
  TOUR_KEYFRAME_COUNT,
} from './landmarks';
import { type MeshDef, buildMeshes } from './meshes';
import { ABYSS, AMPH, POS, SHIP, terrainHeight } from './terrain';

export type BuildPhase = 'terrain' | 'architecture' | 'abyss_flora' | 'packing';

export type ProgressCallback = (phase: BuildPhase, pct: number, depthMeters: number) => void;

export interface TorusAnimMeta {
  instIdx: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
}

export interface ConduitAnimMeta {
  id: number;
  bit: number;
  key: string;
  x: number;
  y: number;
  z: number;
  hue: number;
  instIdx: number;
  lightIdx: number;
}

export interface SteleResolvedMeta {
  id: number;
  key: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface WorldData {
  vAB: ArrayBuffer;
  idxA: Uint32Array;
  instData: Float32Array;
  cInfo: Float32Array;
  cDraw: Int32Array;
  cMeshNames: string[];
  ld: Float32Array;
  grid: Uint8Array;
  lightCount: number;
  vents: Float32Array;
  torusMeta: TorusAnimMeta[];
  conduitMeta: ConduitAnimMeta[];
  steleMeta: SteleResolvedMeta[];
  colliders: Collider[];
  meshDefs: Record<string, MeshDef>;
  stats: {
    draws: number;
    verts: number;
    tris: number;
    instanceCount: number;
    staticCount: number;
    kelpStart: number;
    tuftStart: number;
    colliderCount: number;
  };
}

export const KMAX = 3200;
export const TMAX = 60000;
export const MAX_VENTS = 16;

const HUES = [0.71, 0.42, 0.28, 0.57, 0.86, 0.14, 0.0] as const;

interface RawInstance {
  m: string;
  M: Mat3x4;
  p: [number, number, number, number];
  c: [number, number, number];
  r: number;
  keep?: boolean;
  tag?:
    | { kind: 'torus'; torusIdx: number; yaw: number; pitch: number; roll: number; scale: number }
    | { kind: 'conduitCrystal'; conduitId: number; baseY: number; lightIdx: number };
}

type LightTuple = [number, number, number, number, number, number, number];

const tangY = (a: number): number => PI / 2 - a;
const radY = (a: number): number => -a;
const loc = (a: number, R: number, lx: number, lz: number): [number, number] => [
  Math.cos(a) * R - Math.sin(a) * lx + Math.cos(a) * lz,
  Math.sin(a) * R + Math.cos(a) * lx + Math.sin(a) * lz,
];
const faceYaw = (fx: number, fz: number, tx: number, tz: number): number =>
  Math.atan2(-(tx - fx), -(tz - fz));
const nearAxis = (x: number, z: number, w: number): boolean =>
  Math.hypot(x, z) > 46 && Math.min(Math.abs(x), Math.abs(z)) < w;

export function buildWorldData(onProgress?: ProgressCallback): WorldData {
  onProgress?.('terrain', 4, -4);
  const { vb, ib, meshes } = buildMeshes();
  onProgress?.('terrain', 24, -22);

  const INST: RawInstance[] = [];
  const LT: LightTuple[] = [];
  const VENTS: Array<[number, number, number, number]> = [];
  const colliders: Collider[] = [];

  const add = (
    mesh: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    sx: number,
    sy: number,
    sz: number,
    mat: number,
    hue = 0,
    glow = 0,
    rune = 0,
    pitch = 0,
    roll = 0,
    opts?: { keep?: boolean; tag?: RawInstance['tag'] },
  ): void => {
    const m = meshes[mesh];
    if (!m) throw new Error(`Missing mesh: ${mesh}`);
    INST.push({
      m: mesh,
      M: mk(x, y, z, yaw, pitch, roll, sx, sy, sz),
      p: [mat, hue || 0, glow || 0, rune || 0],
      c: [x, y, z],
      r: m.r * Math.max(sx, sy, sz),
      keep: opts?.keep,
      tag: opts?.tag,
    });
  };

  const light = (x: number, y: number, z: number, rad: number, r: number, g: number, b: number): number => {
    const idx = LT.length;
    LT.push([x, y, z, rad, r, g, b]);
    return idx;
  };

  // ---- Anemone clusters & terrain
  const initialAnems: ReadonlyArray<readonly [number, number, number]> = [
    [-80, 122, 0],
    [-70, 118, 1],
    [-86, 128, 2],
    [-76, -52, 0],
    [-84, -48, 1],
    [-66, -58, 2],
    [-88, -58, 3],
  ];
  initialAnems.forEach(([cx, cz, h], ci) => {
    for (let j = 0; j < 5; j++) {
      const a = rr(ci * 10 + j, 31) * TAU;
      const r = 1 + rr(ci * 10 + j, 32) * 6;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      const s = 1.1 + 1.4 * rr(ci * 10 + j, 33);
      add('anem', x, terrainHeight(x, z), z, rr(j, ci) * 6, s, s, s, 3, [0.28, 0.71, 0.14, 0.86][(j + h) & 3], 2.4, 0);
    }
  });
  add('terrain', 0, 0, 0, 0, 1, 1, 1, 4, 0, 0, 0);

  onProgress?.('architecture', 28, -26);

  // ---- Central Plaza
  const plazaRings: ReadonlyArray<readonly [number, number, number]> = [
    [48, 0.4, 0],
    [47.2, 0.44, 1],
    [46.4, 0.48, 0],
    [39, 0.5, 1],
    [38.2, 0.54, 0],
    [31, 0.56, 1],
    [30.3, 0.6, 0],
  ];
  plazaRings.forEach((d) =>
    add('cyl', 0, -0.1, 0, 0, d[0], d[1] + 0.1, d[0], d[2] ? 1 : 0, 0, 1.5, d[2] ? 0 : 2),
  );
  for (let k = 0; k < 4; k++) {
    const r = 28 - 2.6 * k;
    const h = 1.4 * (k + 1) + 0.2;
    add('cyl', 0, -0.2, 0, 0, r, h, r, 0, 0.5, 1.6, 1);
    add('cylG', 0, -0.2, 0, 0, r - 0.35, h + 0.05, r - 0.35, 1, 0, 0, 0);
    colliders.push({ kind: 'cyl', x: 0, y0: -0.2, y1: h - 0.2, z: 0, r: r - 0.4 });
  }
  const y0 = 5.8;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * TAU;
    const cx = Math.cos(a) * 17;
    const cz = Math.sin(a) * 17;
    add('col', cx, y0, cz, 0, 1.35, 1.35, 1.35, 0, 0.4, 0, 0);
    colliders.push({ kind: 'cyl', x: cx, y0, y1: y0 + 16.2, z: cz, r: 1.5 });
  }
  for (let k = 0; k < 32; k++) {
    const a = ((k + 0.5) / 32) * TAU;
    add('box', Math.cos(a) * 17, y0 + 16.2, Math.sin(a) * 17, tangY(a), 3.5, 1.6, 2.8, 1, 0, 0, 0);
    add('box', Math.cos(a) * 17.2, y0 + 17.8, Math.sin(a) * 17.2, tangY(a), 3.5, 1.5, 2.4, 0, 0.5, 2.2, 1);
    add('box', Math.cos(a) * 17.6, y0 + 19.3, Math.sin(a) * 17.6, tangY(a), 3.6, 0.6, 3.4, 1, 0, 0, 0);
  }
  add('dome', 0, y0 + 19.9, 0, 0, 19.5, 15, 19.5, 1, 0, 0, 0);
  colliders.push({ kind: 'sph', x: 0, y: y0 + 21, z: 0, r: 16 });
  add('spire', 0, y0 + 34, 0, 0, 3.2, 50, 3.2, 1, 0, 0, 0);
  colliders.push({ kind: 'cyl', x: 0, y0: y0 + 34, y1: y0 + 84, z: 0, r: 3.5 });
  add('cr1', 0, y0 + 80, 0, 0.2, 4.2, 38, 4.2, 2, 0.71, 3.6, 0, 0, 0, { keep: true });
  add('cyl', 0, y0 - 0.2, 0, 0, 5.5, 4.5, 5.5, 0, 0.5, 1.2, 1);
  add('cylG', 0, y0 + 4.2, 0, 0, 5.8, 0.4, 5.8, 1, 0, 0, 0);
  colliders.push({ kind: 'cyl', x: 0, y0: y0 - 0.2, y1: y0 + 4.6, z: 0, r: 5.7 });
  add('sph', 0, 14.2, 0, 0, 5, 5, 5, 5, 0, 1, 0);
  colliders.push({ kind: 'sph', x: 0, y: 14.2, z: 0, r: 5.2 });
  const torusSpecs: ReadonlyArray<readonly [number, number, number]> = [
    [8.2, 0, 0],
    [9, 1.2, 0.3],
    [10, 0, 1.1],
    [7.2, 0.5, 0.9],
  ];
  torusSpecs.forEach((t, i) => {
    add('torus', 0, 14.2, 0, i, t[0], t[0], t[0], 1, 0, 0, 0, t[1], t[2], {
      keep: true,
      tag: { kind: 'torus', torusIdx: i, yaw: i, pitch: t[1], roll: t[2], scale: t[0] },
    });
  });
  light(0, 14, 0, 80, 6, 2.8, 0.8);
  light(0, 24, 0, 50, 3, 1.4, 0.4);
  light(0, y0 + 90, 0, 70, 0.4, 1.2, 1.6);

  // ---- Cardinal Avenues + Ley-line Rune Strips
  for (let d = 0; d < 4; d++) {
    const a = (d * PI) / 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let r = 48; r < 172; r += 8) {
      const x = ca * (r + 4);
      const z = sa * (r + 4);
      let y = -1e9;
      for (const o of [-5, 0, 5]) {
        for (const q of [-4, 4]) {
          y = Math.max(y, terrainHeight(ca * (r + 4 + q) - sa * o, sa * (r + 4 + q) + ca * o));
        }
      }
      y = Math.max(y, 0) + 0.08;
      add('box', x, y - 1.6, z, radY(a), 8.4, 1.7, 10, 0, 0.5, 0.8, 0);
      add('box', x, y - 0.2, z, radY(a), 8.5, 0.35, 1.6, 0, 0.6, 1.8, 1);
      // Central ley-line glowing stone channel strip (rune = 3 + avenue index 0..3)
      add('box', x, y - 0.04, z, radY(a), 1.4, 0.14, 8.0, 0, 0.58, 1.5, 3 + d);
    }
    for (let r = 52; r <= 145; r += 9) {
      if (Math.abs(r - 66) < 3.5 || Math.abs(r - 52) < 3.5) continue;
      for (const sg of [-1, 1]) {
        const px = ca * r - sa * 9.6 * sg;
        const pz = sa * r + ca * 9.6 * sg;
        const y = terrainHeight(px, pz);
        const br = r > 105 && rr(d * 100 + r, sg) > 0.42;
        add(br ? 'colB' : 'col', px, y - 0.1, pz, rr(r, d) * 6, 1, br ? 1.1 : 1, 1, 0, 0.35, 0, 0);
        colliders.push({ kind: 'cyl', x: px, y0: y - 0.1, y1: y + (br ? 8 : 12), z: pz, r: 1.2 });
        if (!br && r + 9 <= 145 && !(Math.abs(r + 9 - 66) < 3.5 || Math.abs(r + 9 - 52) < 3.5)) {
          add('box', ca * (r + 4.5) - sa * 9.6 * sg, y + 12.2, sa * (r + 4.5) + ca * 9.6 * sg, radY(a), 9, 1.1, 2.2, 0, 0.5, 0, 0);
        }
      }
    }
    for (const r of [66, 52]) {
      const x = ca * r;
      const z = sa * r;
      add('arch1', x, Math.max(terrainHeight(x, z), 0) - 0.1, z, tangY(a), 1, 1, 1, 0, 0.4, 0.8, 1);
    }
    const gx = ca * 122;
    const gz = sa * 122;
    add('arch2', gx, terrainHeight(gx, gz) - 0.2, gz, tangY(a), 1, 1, 1, 0, 0.45, 1.8, 1);
    const ox = ca * 160;
    const oz = sa * 160;
    add('arch2', ox, terrainHeight(ox, oz) - 0.5, oz, tangY(a), 1, 1, 1, 0, 0.5, 1.4, 1);
    light(gx, 18, gz, 30, 0.2, 0.9, 1.1);
  }

  // ---- Ring 1 Colonnade R=54
  {
    const n = 48;
    const R = 54;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU;
      const ad = Math.min(a % (PI / 2), PI / 2 - (a % (PI / 2)));
      if (ad < 0.1) continue;
      const x = Math.cos(a) * R;
      const z = Math.sin(a) * R;
      const y = terrainHeight(x, z);
      add('col', x, y - 0.1, z, 0, 0.9, 0.9, 0.9, 0, 0.4, 0, 0);
      colliders.push({ kind: 'cyl', x, y0: y - 0.1, y1: y + 10.8, z, r: 1.05 });
      const a2 = ((k + 0.5) / n) * TAU;
      const ad2 = Math.min(a2 % (PI / 2), PI / 2 - (a2 % (PI / 2)));
      if (ad2 > 0.1 && k < n) {
        const bx = Math.cos(a2) * R;
        const bz = Math.sin(a2) * R;
        add('box', bx, y + 10.8, bz, tangY(a2), 7.2, 1.0, 2.1, 1, 0, 0, 0);
        add('box', bx, y + 11.8, bz, tangY(a2), 7.2, 1.1, 1.9, 0, 0.5, 2.0, 1);
      }
    }
  }

  // ---- Ring 2 Temples R=68
  for (let k = 0; k < 8; k++) {
    const a = ((22.5 + 45 * k) * PI) / 180;
    const R = 68;
    const yw = tangY(a);
    const c = loc(a, R, 0, 0);
    const y = terrainHeight(c[0], c[1]);
    add('box', c[0], y - 0.4, c[1], yw, 15, 1.8, 12.4, 0, 0.5, 1.2, 1);
    colliders.push({ kind: 'box', cx: c[0], cy: y + 0.5, cz: c[1], hx: 7.5, hy: 0.9, hz: 6.2, yaw: yw });
    const P = (lx: number, lz: number): [number, number] => loc(a, R, lx, lz);
    let p = P(0, -7.4);
    add('box', p[0], y - 0.2, p[1], yw, 8, 0.6, 2.2, 0, 0.5, 0, 0);
    for (let i = 0; i < 6; i++) {
      p = P(-6.25 + 2.5 * i, -4.6);
      add('col', p[0], y + 1.3, p[1], 0, 0.55, 0.55, 0.55, 0, 0.4, 0, 0);
    }
    p = P(0, 4.4);
    add('box', p[0], y + 1.3, p[1], yw, 13, 6.6, 0.9, 0, 0.5, 1.2, 1);
    colliders.push({ kind: 'box', cx: p[0], cy: y + 4.6, cz: p[1], hx: 6.5, hy: 3.3, hz: 0.5, yaw: yw });
    for (const sg of [-1, 1]) {
      p = P(sg * 6.2, 0);
      add('box', p[0], y + 1.3, p[1], yw, 0.9, 6.6, 8.6, 0, 0.5, 0.8, 1);
      colliders.push({ kind: 'box', cx: p[0], cy: y + 4.6, cz: p[1], hx: 0.5, hy: 3.3, hz: 4.3, yaw: yw });
    }
    p = P(0, 0);
    add('box', p[0], y + 7.9, p[1], yw, 15, 0.9, 12.4, 1, 0, 0, 0);
    add('gable', p[0], y + 8.8, p[1], yw, 15.8, 3.8, 13, 1, 0, 0, 0);
    colliders.push({ kind: 'box', cx: p[0], cy: y + 9.2, cz: p[1], hx: 7.5, hy: 1.5, hz: 6.2, yaw: yw });
    add('sph', p[0], y + 2.6, p[1], 0, 0.55, 0.55, 0.55, 5, 0, 0.5, 0);
    light(p[0], y + 3, p[1], 22, 2.2, 1.3, 0.5);
    for (const sg of [-1, 1]) {
      p = P(sg * 10, 2);
      add('crC', p[0], y - 0.2, p[1], k + sg, 2.4, 2.8, 2.4, 2, [0.71, 0.57, 0.86, 0.71][(k + (sg > 0 ? 1 : 0)) % 4], 2.4, 0);
      light(p[0], y + 4, p[1], 24, 0.2, 0.7, 0.9);
    }
  }

  // ---- Canal Walls + Bridges
  for (const R of [78, 92]) {
    const n = 44;
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.5) / n) * TAU;
      const ad = Math.min(a % (PI / 2), PI / 2 - (a % (PI / 2)));
      if (ad < 0.12) continue;
      const x = Math.cos(a) * R;
      const z = Math.sin(a) * R;
      const ty = terrainHeight(x, z);
      const wSeg = ((2 * PI * R) / n) * 1.02;
      add('box', x, ty - 1.2, z, tangY(a), wSeg, 3, 0.9, 0, 0.5, 1.3, 1);
      colliders.push({ kind: 'box', cx: x, cy: ty + 0.3, cz: z, hx: wSeg * 0.5, hy: 1.5, hz: 0.48, yaw: tangY(a) });
    }
  }
  for (let d = 0; d < 4; d++) {
    const a = ((45 + 90 * d) * PI) / 180;
    const x = Math.cos(a) * 85;
    const z = Math.sin(a) * 85;
    add('bridge', x, 4.2, z, radY(a), 1, 1, 1, 0, 0.5, 1.6, 1);
    colliders.push({ kind: 'box', cx: x, cy: 4.85, cz: z, hx: 22, hy: 0.45, hz: 2.3, yaw: radY(a) });
    for (const e of [62.3, 107.7]) {
      const px = Math.cos(a) * e;
      const pz = Math.sin(a) * e;
      const y = terrainHeight(px, pz);
      add('box', px, y - 1, pz, radY(a), 3, y < 0 ? 5.2 - y : 5.2, 6.4, 0, 0.5, 1, 1);
    }
    for (const s of [-1, 1]) {
      for (const q of [-16, 16]) {
        light(x + Math.cos(a) * q - Math.sin(a) * s * 2.1, 21, z + Math.sin(a) * q + Math.cos(a) * s * 2.1, 18, 0.2, 0.9, 1.2);
      }
    }
  }

  onProgress?.('architecture', 42, -38);

  // ---- Crystal Sites + Floating Platforms
  const sites: Array<[number, number, number]> = [];
  for (let k = 0; k < 20; k++) {
    const a = ((k * 18 + 6 + 9 * rr(k, 1)) * PI) / 180;
    const dg = (((a * 180) / PI) % 90 + 90) % 90;
    if (dg < 9 || dg > 81) continue;
    const ang = (a * 180) / PI;
    if (Math.abs(ang - 300) < 12 || Math.abs(ang - 60) < 14) continue;
    const rad = 114 + 14 * rr(k, 2) + (k % 3) * 3;
    const sx_ = Math.cos(a) * rad;
    const sz_ = Math.sin(a) * rad;
    if (
      Math.hypot(sx_ + 70, sz_ - 134) < 75 ||
      Math.hypot(sx_ - 120, sz_ - 150) < 85 ||
      Math.hypot(sx_ - SHIP[0], sz_ - SHIP[1]) < 60
    ) {
      continue;
    }
    sites.push([a, rad, k]);
  }
  sites.forEach(([a, R, k], si) => {
    const x = Math.cos(a) * R;
    const z = Math.sin(a) * R;
    const y = terrainHeight(x, z);
    const hue = HUES[si % 5];
    const mn = ['cr0', 'cr1', 'cr2'][si % 3];
    const H = 40 + 50 * rr(k, 3);
    const Rd = 3 + 2.4 * rr(k, 4);
    add(mn, x, y - 1.5, z, rr(k, 5) * 6, Rd, H, Rd, 2, hue, 2.6, 0, 0.08 * (rr(k, 6) - 0.5), 0.1 * (rr(k, 7) - 0.5));
    for (let j = 0; j < 4; j++) {
      const aa = j * 1.7 + k;
      const rd = 4 + j * 1.5;
      add(
        ['cr0', 'cr1', 'cr2'][j % 3],
        x + Math.cos(aa) * rd,
        y - 1,
        z + Math.sin(aa) * rd,
        aa,
        Rd * 0.55,
        H * (0.3 + 0.2 * rr(k, 10 + j)),
        Rd * 0.55,
        2,
        hue + 0.06 * (j - 1.5),
        2.2,
        0,
        0.4 * Math.cos(aa) * 0.5,
        0.4 * Math.sin(aa) * 0.5,
      );
    }
    add('crC', x + 3, y - 0.5, z - 3, k, 5, 6, 5, 2, hue + 0.1, 2.4, 0);
    const lc = hc(hue);
    light(x, y + H * 0.4, z, 42, lc[0] * 0.9, lc[1] * 0.9, lc[2] * 0.9);
  });

  for (let k = 0; k < 6; k++) {
    const a = ((k * 61 + 25) * PI) / 180;
    const R = 130 + 35 * rr(k, 20) + (k % 2) * 60;
    const x = Math.cos(a) * R;
    const z = Math.sin(a) * R;
    const H = 75 + 45 * rr(k, 21);
    const Rd = 5 + 3 * rr(k, 22);
    if (
      Math.hypot(x - SHIP[0], z - SHIP[1]) < 85 ||
      Math.hypot(x + 70, z - 134) < 60 ||
      Math.hypot(x - 120, z - 150) < 105 ||
      Math.hypot(x - 30, z - 110) < 60 ||
      Math.hypot(x - 20, z + 40) < 60
    ) {
      continue;
    }
    const ty = terrainHeight(x, z);
    add(['cr0', 'cr1', 'cr2'][k % 3], x, ty - 2, z, k, Rd, H, Rd, 2, HUES[(k + 1) % 5], 2.4, 0, 0.05, 0.06);
    add('crC', x, ty - 1, z, k, 9, 12, 9, 2, HUES[(k + 1) % 5] + 0.05, 2.4, 0);
    const lc = hc(HUES[(k + 1) % 5]);
    light(x, ty + H * 0.3, z, 60, lc[0] * 0.9, lc[1] * 0.9, lc[2] * 0.9);
  }

  for (let k = 0; k < 7; k++) {
    const a = ((14 + k * 51) * PI) / 180;
    const R = 96 + 14 * rr(k, 1);
    const x = Math.cos(a) * R;
    const z = Math.sin(a) * R;
    const y = 17 + 16 * rr(k, 2);
    const s = 6 + 5 * rr(k, 3);
    const hue = HUES[(k * 2) % 5];
    if (Math.abs((((a * 180) / PI) % 90 + 90) % 90 - 45) < 8) continue;
    add('flt', x, y, z, k, s, s * 1.3, s, 7, 0, 0, 0);
    add('cyl', x, y - 0.3, z, 0, s * 0.97, 0.9, s * 0.97, 0, 0.5, 1.4, 1);
    add('cylG', x, y + 0.55, z, 0, s * 0.99, 0.2, s * 0.99, 1, 0, 0, 0);
    colliders.push({ kind: 'cyl', x, y0: y - s * 0.8, y1: y + 0.8, z, r: s * 0.95 });
    for (let j = 0; j < 5; j++) {
      const aa = (j / 5) * TAU + k;
      add(rr(k, j) > 0.5 ? 'col' : 'colB', x + Math.cos(aa) * s * 0.8, y + 0.6, z + Math.sin(aa) * s * 0.8, 0, 0.4, 0.4, 0.4, 0, 0.4, 0, 0);
    }
    add('crC', x, y + 0.5, z, k, 2.4, 2.6, 2.4, 2, hue, 2.4, 0);
    for (let j = 0; j < 3; j++) {
      const aa = j * 2.1 + k;
      add('cr2', x + Math.cos(aa) * s * 0.4, y - s * 1.0, z + Math.sin(aa) * s * 0.4, 0, 1.1, s * 0.8, 1.1, 2, hue + 0.1, 2.8, 0, PI);
    }
    const lc = hc(hue);
    light(x, y - 2, z, 32, lc[0] * 2.2, lc[1] * 2.2, lc[2] * 2.2);
  }

  // ---- Poseidon Sanctuary
  {
    const [px, pz] = POS;
    const y = terrainHeight(px, pz);
    const yw = faceYaw(px, pz, 0, 0);
    const K = 1.4;
    const SS = 2.0;
    add('cyl', px, y - 0.2, pz, 0, 13 * K, 1.9 * K, 13 * K, 0, 0.5, 1.4, 1);
    add('cyl', px, y + 1.7 * K, pz, 0, 11 * K, 1.5 * K, 11 * K, 0, 0.5, 2, 1);
    add('cylG', px, y + 3.2 * K, pz, 0, 9.8 * K, 0.3 * K, 9.8 * K, 1, 0, 0, 0);
    add('cyl', px, y + 3.4 * K, pz, 0, 9.5 * K, 2.6 * K, 9.5 * K, 0, 0.5, 2.2, 1);
    colliders.push({ kind: 'cyl', x: px, y0: y - 0.2, y1: y + 6 * K, z: pz, r: 13 * K });
    const sy = y + 6 * K;
    add('stLegs', px, sy, pz, yw, SS, SS, SS, 0, 0.45, 0, 0);
    add('stBody', px, sy, pz, yw, SS, SS, SS, 0, 0.45, 0, 0);
    add('stGold', px, sy, pz, yw, SS, SS, SS, 0, 0.45, 0, 0);
    colliders.push({ kind: 'cyl', x: px, y0: sy, y1: sy + 68, z: pz, r: 10.5 });
    const hx = px + 8;
    const hz = pz + 30;
    const hs = 2.0;
    add('stHead', hx, y + 5, hz, -0.5, hs, hs, hs, 0, 0.45, 0, 0, -1.05, 0);
    add('stHeadG', hx, y + 5, hz, -0.5, hs, hs, hs, 0, 0.45, 0, 0, -1.05, 0);
    colliders.push({ kind: 'sph', x: hx, y: y + 5, z: hz, r: 8.5 });
    add('stTrident', px + 36, y + 31, pz + 22, 0.3, 1.4, 1.4, 1.4, 0, 0.5, 0, 0, 0, 1.2);
    for (let i = 0; i < 30; i++) {
      const a = i * 2.4;
      const r = 18 + 16 * rr(i, 1);
      const s = 1.5 + 4 * rr(i, 2);
      add('box', px + Math.cos(a) * r, y + s * 0.1 - 0.3, pz + Math.sin(a) * r, rr(i, 3) * 6, s * 1.4, s * 0.9, s, 0, 0.5, 0, 0, (rr(i, 4) - 0.5) * 0.4, (rr(i, 5) - 0.5) * 0.5);
    }
    light(px, y + 20, pz, 70, 0.3, 0.9, 1.1);
    light(px, y + 50, pz, 50, 1.4, 0.9, 0.4);
    light(hx, y + 7, hz, 30, 0.5, 1, 1);
    light(px - 14, y + 25, pz + 22, 70, 2.0, 1.7, 1.2);
  }

  // ---- Amphitheater
  {
    const [ax, az] = AMPH;
    const a = Math.atan2(az, ax);
    add('amph', ax, -8, az, radY(a), 1, 1, 1, 0, 0.5, 1.5, 1);
    for (let k = 0; k < 5; k++) {
      const p = loc(a, Math.hypot(ax, az), -12.4, -10 + 5 * k);
      add('arch1', p[0], -8, p[1], tangY(a) + PI / 2, 0.45, 0.4, 0.45, 0, 0.4, 0, 0);
    }
    colliders.push({ kind: 'cyl', x: ax, y0: -8, y1: -2, z: az, r: 9 });
    light(ax, -3, az, 44, 0.5, 1.4, 1.6);
    light(ax + 10, 6, az - 10, 40, 1.2, 0.9, 0.5);
    light(ax - 6, 4, az - 8, 26, 1.6, 1.0, 0.5);
  }

  // ---- Shipwreck
  {
    const ca = (135 * PI) / 180;
    const Rs = 137;
    const sx = Math.cos(ca) * Rs;
    const sz = Math.sin(ca) * Rs;
    const y = terrainHeight(sx, sz) + 0.4;
    const yw = -ca;
    const pt = 0.07;
    const rl = 0.33;
    const S = 1.25;
    const M = mk(sx, y, sz, yw, pt, rl, S, S, S);
    add('hull', sx, y, sz, yw, S, S, S, 8, 0, 0, 0, pt, rl);
    colliders.push({ kind: 'box', cx: sx, cy: y + 1.2, cz: sz, hx: 27.5, hy: 5.5, hz: 6.8, yaw: yw });
    const tp = (x: number, yy: number, z: number): [number, number, number] => [
      M[0] * x + M[1] * yy + M[2] * z + M[3],
      M[4] * x + M[5] * yy + M[6] * z + M[7],
      M[8] * x + M[9] * yy + M[10] * z + M[11],
    ];
    const masts: ReadonlyArray<readonly [number, number, number, number]> = [
      [-8, 17, 0.1, 0.1],
      [3, 10, 0.5, -0.08],
      [12, 4, 0.2, 0],
    ];
    masts.forEach((m) => {
      const b = tp(m[0], 0, 0);
      add('cyl', b[0], b[1], b[2], yw, 0.55, m[1], 0.55, 8, 0, 0, 0, pt + m[2], rl + m[3]);
    });
    {
      const b = tp(-8, 16, 0);
      add('cyl', b[0], b[1], b[2], yw + PI / 2, 0.35, 13, 0.35, 8, 0, 0, 0, pt + 0.1, rl + PI / 2 - 0.1);
    }
    {
      const b = tp(-8, 5, 0);
      add('sail', b[0], b[1], b[2], yw + PI / 2, 1.1, 1.0, 1.1, 12, 0, 0, 0, pt + 0.1, rl - 0.15);
    }
    for (let i = 0; i < 14; i++) {
      const p = tp(-20 + i * 2.8, 1 - 3.4 * rr(i, 1), (rr(i, 2) - 0.5) * 8);
      const k = i % 3;
      add(k === 0 ? 'anem' : k === 1 ? 'co0' : 'co3', p[0], p[1], p[2], i, 1.4, 1.4, 1.4, 3, HUES[(i * 3) % 7], 2.0, 0, 0, 0);
    }
    const bw = tp(23, 2, 0);
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4;
      const r = 2 + 9 * rr(i, 3);
      const s = 1.2 + 3 * rr(i, 4);
      add(
        i % 3 ? 'box' : `rock${i & 1}`,
        bw[0] + Math.cos(a) * r,
        terrainHeight(bw[0], bw[2]) + s * 0.3 - 0.3,
        bw[2] + Math.sin(a) * r,
        rr(i, 5) * 6,
        s,
        s * 0.8,
        s,
        i % 3 ? 0 : 7,
        0.5,
        0,
        0,
        (rr(i, 6) - 0.5) * 0.6,
        (rr(i, 7) - 0.5) * 0.6,
      );
    }
    for (let i = 0; i < 14; i++) {
      const a = i * 2.4;
      const r = 14 + 16 * rr(i, 3);
      const rx = sx + Math.cos(a) * r;
      const rz = sz + Math.sin(a) * r;
      add('box', rx, terrainHeight(rx, rz) + 0.2, rz, rr(i, 4) * 6, 5 * rr(i, 5) + 1, 0.35, 0.5, 8, 0, 0, 0, 0, (rr(i, 6) - 0.5) * 0.5);
    }
    light(sx, y + 6, sz, 44, 0.2, 0.8, 0.9);
    light(sx + 8, y + 3, sz - 6, 26, 1.2, 0.7, 0.3);
  }

  // ---- Outer Ring Wall + Broken Statues
  {
    const R = 160;
    const n = 64;
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.5) / n) * TAU;
      const ad = Math.min(a % (PI / 2), PI / 2 - (a % (PI / 2)));
      if (ad < 0.11 || (rr(k, 1) < 0.18 && Math.abs(a - (135 * PI) / 180) > 0.2)) continue;
      const nearShip = Math.abs(a - (135 * PI) / 180) < 0.2;
      const x = Math.cos(a) * R;
      const z = Math.sin(a) * R;
      const ty = terrainHeight(x, z);
      const hh = nearShip ? 16 : rr(k, 2) < 0.4 ? 1.5 + 4 * rr(k, 3) : 6 + 10 * rr(k, 4);
      const segW = (2 * PI * R) / n;
      add('box', x, ty - 1.5, z, tangY(a), segW, hh + 1.5, 3.4, 0, 0.3, 0.4, 1, (rr(k, 5) - 0.5) * 0.06, (rr(k, 6) - 0.5) * 0.1);
      colliders.push({ kind: 'box', cx: x, cy: ty + hh * 0.5 - 0.75, cz: z, hx: segW * 0.5, hy: (hh + 1.5) * 0.5, hz: 1.7, yaw: tangY(a) });
    }
    for (let k = 0; k < 9; k++) {
      const a = ((k * 40 + 20 + 6 * rr(k, 1)) * PI) / 180;
      if (Math.abs((a * 180) / PI - 135) < 14) continue;
      const R2 = 148 + 6 * rr(k, 2);
      const x = Math.cos(a) * R2;
      const z = Math.sin(a) * R2;
      const y = terrainHeight(x, z);
      const s = 0.3 + 0.18 * rr(k, 3);
      const yw = faceYaw(x, z, 0, 0);
      add('box', x, y - 0.5, z, yw, 6 * s * 3, 6, 6 * s * 3, 0, 0.5, 1, 1);
      const fall = rr(k, 4) > 0.55;
      add('stLegs', x, y + 5, z, yw, s, s, s, 0, 0.45, 0, 0, 0, fall ? 0.5 : 0);
      if (!fall) {
        add('stBody', x, y + 5, z, yw, s, s, s, 0, 0.45, 0, 0);
        add('stGold', x, y + 5, z, yw, s, s, s, 0, 0.45, 0, 0);
      }
      colliders.push({ kind: 'cyl', x, y0: y - 0.5, y1: y + 14 * s, z, r: 3.5 * s + 1.5 });
    }
  }

  onProgress?.('abyss_flora', 56, -52);

  // ---- Orichalcum Abyssal Rift Sector (-95m trench around ABYSS = [-78, -245])
  {
    const [ax, az] = ABYSS;
    const ay = terrainHeight(ax, az);

    // Stepped Abyssal Sanctuary Platform at ABYSS center
    add('cyl', ax, ay - 0.4, az, 0, 14, 1.0, 14, 0, 0.65, 2.0, 1);
    add('cylG', ax, ay + 0.55, az, 0, 12.2, 0.28, 12.2, 1, 0, 0, 0);
    add('cyl', ax, ay + 0.75, az, 0, 10.5, 0.85, 10.5, 0, 0.62, 2.2, 1);
    colliders.push({ kind: 'cyl', x: ax, y0: ay - 0.4, y1: ay + 1.6, z: az, r: 13.8 });

    // 6 Colossal Leviathan Fossil Rib Arches spanning over the -95m trench floor
    const ribPlacements: ReadonlyArray<readonly [number, number, number, number]> = [
      [-104, -225, 0.75, 1.15],
      [-52, -222, 2.45, 1.1],
      [-118, -248, 0.3, 1.25],
      [-40, -252, 2.8, 1.2],
      [-98, -276, -0.45, 1.18],
      [-58, -278, -2.55, 1.15],
    ];
    ribPlacements.forEach(([rx, rz, yaw, sc], ri) => {
      const ry = terrainHeight(rx, rz);
      add('rib', rx, ry - 0.8, rz, yaw, sc, sc, sc, 0, 0.22 + (ri % 2) * 0.08, 0.2, 0);
      colliders.push({ kind: 'cyl', x: rx, y0: ry - 0.8, y1: ry + 15 * sc, z: rz, r: 2.0 * sc });
    });

    // 10 Hydrothermal Black Smoker Chimneys + glowing magma fissures + vents
    for (let k = 0; k < 10; k++) {
      const ang = -2.42 + (k / 9) * 1.1;
      const rad = 228 + ((k * 19) % 44);
      const cx = Math.cos(ang) * rad + (rr(k, 41) - 0.5) * 16;
      const cz = Math.sin(ang) * rad + (rr(k, 42) - 0.5) * 16;
      if (Math.hypot(cx - ax, cz - az) < 19) continue;
      const cy = terrainHeight(cx, cz);
      const sc = 0.85 + 0.55 * rr(k, 43);
      add('chimney', cx, cy - 0.5, cz, rr(k, 44) * TAU, sc, sc, sc, 7, 0, 0, 0);
      colliders.push({ kind: 'cyl', x: cx, y0: cy - 0.5, y1: cy + 10 * sc, z: cz, r: 2.6 * sc });
      // Glowing magma vent rim / fissure inside mouth & base
      add('sph', cx, cy + 9.4 * sc, cz, 0, 0.9 * sc, 0.5 * sc, 0.9 * sc, 5, 0, 1.2, 0);
      add('cyl', cx, cy + 0.15, cz, 0, 4.2 * sc, 0.35, 4.2 * sc, 5, 0, 1.0, 0);
      light(cx, cy + 10.5 * sc, cz, 38, 1.8, 0.45, 0.12);
      if (VENTS.length < MAX_VENTS) {
        VENTS.push([cx, cy + 9.8 * sc, cz, 1]);
      }
    }

    // Deep Abyssal Bioluminescent Crystals & Deep Anemones clinging to trench cliffs
    for (let i = 0; i < 48; i++) {
      const ang = -2.5 + rr(i, 61) * 1.28;
      const rad = 200 + rr(i, 62) * 112;
      const cx = Math.cos(ang) * rad;
      const cz = Math.sin(ang) * rad;
      if (Math.hypot(cx - ax, cz - az) < 16) continue;
      const cy = terrainHeight(cx, cz);
      const h = 10 + 24 * rr(i, 63);
      const rd = 1.2 + 2.2 * rr(i, 64);
      const hue = [0.57, 0.71, 0.42, 0.86][i & 3];
      add(['cr0', 'cr1', 'cr2'][i % 3], cx, cy - 1.2, cz, rr(i, 65) * TAU, rd, h, rd, 2, hue, 3.0, 0, (rr(i, 66) - 0.5) * 0.45, (rr(i, 67) - 0.5) * 0.45);
      if (i % 8 === 0) {
        const lc = hc(hue);
        light(cx, cy + h * 0.45, cz, 44, lc[0] * 1.4, lc[1] * 1.4, lc[2] * 1.4);
      }
      if (i < 24) {
        const s = 1.4 + 1.5 * rr(i, 68);
        add('anem', cx + 2.2, cy, cz - 2.0, rr(i, 69) * TAU, s, s, s, 3, hue, 2.8, 0);
      }
    }
    // Abyss sanctuary hero lights
    light(ax, ay + 12, az, 64, 0.35, 1.35, 1.8);
    light(ax - 18, ay + 24, az + 14, 52, 1.3, 0.55, 0.25);
  }

  // ---- Place 4 Elemental Conduits (Altar + Floating Animated Crystal + Point Light)
  const conduitMeta: ConduitAnimMeta[] = [];
  for (const cd of CONDUITS) {
    const y = cd.id === 3 ? terrainHeight(cd.x, cd.z) + 1.5 : terrainHeight(cd.x, cd.z);
    const yaw = faceYaw(cd.x, cd.z, 0, 0);
    add('conduit', cd.x, y - 0.2, cd.z, yaw, 1, 1, 1, 0, 0.5, 1.8, 1, 0, 0, { keep: true });
    colliders.push({ kind: 'cyl', x: cd.x, y0: y - 0.2, y1: y + 7.8, z: cd.z, r: 3.4 });
    const lc = hc(cd.hue);
    const lightIdx = light(cd.x, y + 6.5, cd.z, 34, lc[0] * 1.2, lc[1] * 1.2, lc[2] * 1.2);
    add('cr1', cd.x, y + 3.8, cd.z, yaw, 1.15, 2.8, 1.15, 2, cd.hue, 2.2, 0, 0, 0, {
      keep: true,
      tag: { kind: 'conduitCrystal', conduitId: cd.id, baseY: y + 3.8, lightIdx },
    });
    conduitMeta.push({
      id: cd.id,
      bit: cd.bit,
      key: cd.key,
      x: cd.x,
      y,
      z: cd.z,
      hue: cd.hue,
      instIdx: -1,
      lightIdx,
    });
  }

  // ---- Place 8 Ancient Lore Stelae (one per district)
  const steleMeta: SteleResolvedMeta[] = [];
  for (const st of STELAE) {
    const baseY = st.id === 0 ? 0.6 : st.id === 2 ? 4.5 : terrainHeight(st.x, st.z);
    add('stele', st.x, baseY - 0.15, st.z, st.yaw, 1, 1, 1, 0, 0.56, 2.1, 1, 0, 0, { keep: true });
    colliders.push({ kind: 'cyl', x: st.x, y0: baseY - 0.15, y1: baseY + 6.5, z: st.z, r: 1.7 });
    light(st.x, baseY + 4.2, st.z, 18, 0.25, 0.9, 1.1);
    steleMeta.push({
      id: st.id,
      key: st.key,
      x: st.x,
      y: baseY,
      z: st.z,
      yaw: st.yaw,
    });
  }

  // ---- Debris / Rocks / Outcrops (skip Abyss core floor so sanctuary stays clean)
  for (let i = 0; i < 340; i++) {
    const a = rr(i, 1) * TAU;
    const r = i < 80 ? 58 + 90 * rr(i, 2) : 172 + 160 * rr(i, 2);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (
      r < 150 &&
      (nearAxis(x, z, 12) ||
        Math.hypot(x - AMPH[0], z - AMPH[1]) < 34 ||
        Math.hypot(x - POS[0], z - POS[1]) < 30)
    ) {
      continue;
    }
    if (Math.hypot(x - ABYSS[0], z - ABYSS[1]) < 24) continue;
    const big = r > 170;
    const s = big ? 4 + 22 * Math.pow(rr(i, 3), 2) : 0.8 + 2.2 * rr(i, 3);
    add(`rock${i & 1}`, x, terrainHeight(x, z) + s * 0.15, z, rr(i, 4) * 6, s * 1.2, s, s * 1.1, 7, 0, 0, 0);
  }
  for (let i = 0; i < 150; i++) {
    const a = rr(i, 11) * TAU;
    const r = 176 + 90 * rr(i, 12);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.hypot(x - ABYSS[0], z - ABYSS[1]) < 24) continue;
    const s = 0.9 + 1.3 * rr(i, 13);
    const h = 8 + 18 * rr(i, 14);
    add(['cr0', 'cr1', 'cr2'][i % 3], x, terrainHeight(x, z) - 0.5, z, rr(i, 15) * 6, s, h, s, 2, HUES[i % 5], 2.2, 0, (rr(i, 16) - 0.5) * 0.3, (rr(i, 17) - 0.5) * 0.3);
    if (i % 12 === 0) {
      const lc = hc(HUES[i % 5]);
      light(x, terrainHeight(x, z) + h * 0.4, z, 30, lc[0] * 1.2, lc[1] * 1.2, lc[2] * 1.2);
    }
  }

  // ---- Coral Patches
  const patches: Array<[number, number, number]> = [];
  const POSE4: [number, number] = [-86, -56];
  for (let i = 0; i < 86; i++) {
    let x = 0;
    let z = 0;
    let ok = false;
    for (let t = 0; t < 8 && !ok; t++) {
      const a = rr(i, t * 3 + 1) * TAU;
      const r = 78 + 72 * rr(i, t * 3 + 2);
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
      ok =
        !nearAxis(x, z, 10) &&
        Math.hypot(x - AMPH[0], z - AMPH[1]) > 36 &&
        Math.hypot(x - POS[0], z - POS[1]) > 30 &&
        Math.hypot(x - SHIP[0], z - SHIP[1]) > 22;
    }
    if (i < 6) {
      x = POSE4[0] + (rr(i, 50) - 0.5) * 40;
      z = POSE4[1] + (rr(i, 51) - 0.5) * 40;
      ok = true;
    }
    if (ok) patches.push([x, z, HUES[(i * 3 + 1) % 7]]);
  }
  patches.forEach(([cx, cz, hue], pi) => {
    const n = pi < 6 ? 60 : 26;
    for (let j = 0; j < n; j++) {
      const a = rr(pi * 100 + j, 1) * TAU;
      const r = Math.pow(rr(pi * 100 + j, 2), 0.7) * (pi < 6 ? 16 : 9);
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (nearAxis(x, z, 7)) continue;
      const w = rr(pi * 100 + j, 3);
      const mn = w < 0.3 ? 'co0' : w < 0.45 ? 'co1' : w < 0.6 ? 'co2' : w < 0.75 ? 'co3' : w < 0.88 ? 'co4' : 'co5';
      const s = (0.8 + 2.4 * rr(pi * 100 + j, 4)) * (pi < 6 ? 1.3 : 1);
      add(mn, x, terrainHeight(x, z) - 0.05, z, rr(pi * 100 + j, 5) * 6, s, s * (mn === 'co2' ? 1.1 : 1), s, 3, hue + 0.07 * (rr(pi * 100 + j, 6) - 0.5), 1 + rr(pi * 100 + j, 7), 0, 0, 0);
    }
    for (let j = 0; j < 14; j++) {
      const a = rr(pi * 100 + j, 21) * TAU;
      const r = Math.pow(rr(pi * 100 + j, 22), 0.7) * 8;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (nearAxis(x, z, 7)) continue;
      const s = 1.0 + 1.5 * rr(pi * 100 + j, 23);
      add('anem', x, terrainHeight(x, z), z, rr(pi * 100 + j, 24) * 6, s, s, s, 3, [0.28, 0.71, 0.14, 0.86][j & 3] + 0.04 * rr(j, pi), 2.4, 0);
    }
    if (pi < 10 && VENTS.length < MAX_VENTS) {
      VENTS.push([cx, terrainHeight(cx, cz) + 0.2, cz, 0]);
    }
    if (pi % 3 === 0) {
      const lc = hc(hue);
      light(cx, terrainHeight(cx, cz) + 3, cz, 22, lc[0] * 1.8, lc[1] * 1.8, lc[2] * 1.8);
    }
  });
  while (VENTS.length < MAX_VENTS) {
    VENTS.push([(VENTS.length - 5) * 20, 0, -30, 0]);
  }

  onProgress?.('abyss_flora', 72, -74);

  // ---- Path Prune across extended 15-keyframe FK spline (70s)
  {
    const P: Array<[number, number, number]> = [];
    for (let i = 0; i < TOUR_KEYFRAME_COUNT; i++) {
      P.push([FK[i * 6], FK[i * 6 + 1], FK[i * 6 + 2]]);
    }
    const pts: Array<[number, number, number]> = [];
    for (let t = 0; t <= TOUR_DURATION_SEC; t += 0.5) {
      pts.push(cromPoints(P, t, 5));
    }
    for (let i = INST.length - 1; i >= 0; i--) {
      const n = INST[i];
      if (n.keep || !/^(cr|co\d|anem)/.test(n.m)) continue;
      const b = meshes[n.m].bb;
      const M = n.M;
      const hx =
        Math.max(
          Math.hypot(M[0], M[4], M[8]) * Math.max(-b[0], b[3]),
          Math.hypot(M[2], M[6], M[10]) * Math.max(-b[2], b[5]),
        ) + 15;
      for (const q of pts) {
        if (Math.hypot(q[0] - n.c[0], q[2] - n.c[2]) < hx && q[1] < n.c[1] + n.r + 4) {
          INST.splice(i, 1);
          break;
        }
      }
    }
  }

  onProgress?.('packing', 86, -84);

  // ---- Sort & Pack Static Chunks + Kelp + Sea Tufts
  const names = Object.keys(meshes);
  const mi: Record<string, number> = {};
  names.forEach((n, i) => {
    mi[n] = i;
  });
  const cellOf = (x: number, z: number): number =>
    cl(Math.floor((x + 400) / 56), 0, 15) * 16 + cl(Math.floor((z + 400) / 56), 0, 15);
  INST.sort((a, b) => mi[a.m] - mi[b.m] || cellOf(a.c[0], a.c[2]) - cellOf(b.c[0], b.c[2]));

  interface Chunk {
    k: number;
    m: string;
    first: number;
    n: number;
    list: RawInstance[];
  }
  const chunks: Chunk[] = [];
  let cur: Chunk | null = null;
  const torusMeta: TorusAnimMeta[] = [];

  INST.forEach((s, i) => {
    const k = mi[s.m] * 256 + cellOf(s.c[0], s.c[2]);
    if (!cur || cur.k !== k || s.m === 'terrain') {
      cur = { k, m: s.m, first: i, n: 0, list: [] };
      chunks.push(cur);
    }
    cur.n++;
    cur.list.push(s);

    if (s.tag?.kind === 'torus') {
      torusMeta.push({
        instIdx: i,
        x: s.c[0],
        y: s.c[1],
        z: s.c[2],
        yaw: s.tag.yaw,
        pitch: s.tag.pitch,
        roll: s.tag.roll,
        scale: s.tag.scale,
      });
    } else if (s.tag?.kind === 'conduitCrystal') {
      const cId = s.tag.conduitId;
      const cm = conduitMeta.find((entry) => entry.id === cId);
      if (cm) cm.instIdx = i;
    }
  });

  const NS = INST.length;
  const totalInst = NS + KMAX + TMAX;
  const instData = new Float32Array(totalInst * 16);
  INST.forEach((s, i) => {
    instData.set(s.M, i * 16);
    instData.set(s.p, i * 16 + 12);
  });

  // Kelp
  const kc: Array<[number, number, number]> = [];
  for (let c = 0; c < 80; c++) {
    const near = rr(c, 1) < 0.35;
    const r = near ? 100 + 50 * rr(c, 2) : 175 + 130 * rr(c, 2);
    const a = rr(c, 3) * TAU;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (
      near &&
      (nearAxis(x, z, 12) ||
        Math.hypot(x - AMPH[0], z - AMPH[1]) < 36 ||
        Math.hypot(x - POS[0], z - POS[1]) < 32)
    ) {
      kc.push([Math.cos(a + 1) * 230, Math.sin(a + 1) * 230, 0]);
      continue;
    }
    kc.push([x, z, near ? 0 : 1]);
  }
  const KH = [0.0, 0.86, 0.71, 0.28, 0.86, 0.57] as const;
  for (let i = 0; i < KMAX; i++) {
    const c = kc[i % 80];
    let x = c[0] + (rr(i, 1) + rr(i, 2) - 1) * 10;
    let z = c[1] + (rr(i, 3) + rr(i, 4) - 1) * 10;
    if (
      (Math.hypot(x, z) < 165 && Math.min(Math.abs(x), Math.abs(z)) < 22) ||
      Math.hypot(x - SHIP[0], z - SHIP[1]) < 55 ||
      Math.hypot(x + 70, z - 128) < 35
    ) {
      x *= 1.7;
      z *= 1.7;
    }
    if (Math.hypot(x - ABYSS[0], z - ABYSS[1]) < 40) {
      x -= 56;
      z -= 32;
    }
    const H = c[2] ? 18 + 34 * rr(i, 5) : 7 + 14 * rr(i, 5);
    const y = terrainHeight(x, z) - 0.3;
    instData.set(mk(x, y, z, rr(i, 6) * TAU, 0, 0, 0.25 + 0.35 * rr(i, 7), H, 1), (NS + i) * 16);
    instData.set([6, KH[(i % 80) % 6] + 0.05 * rr(i, 8), 0.9, H * 0.09], (NS + i) * 16 + 12);
  }

  // Sea tufts
  const TH = [0.28, 0.28, 0.0, 0.0, 0.71, 0.14] as const;
  for (let i = 0; i < TMAX; i++) {
    let x = 0;
    let z = 0;
    for (let t = 0; t < 6; t++) {
      const a = rr(i, t * 2 + 1) * TAU;
      const r = 48 + 108 * Math.pow(rr(i, t * 2 + 2), 0.85);
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
      if (!nearAxis(x, z, 6) && Math.hypot(x - AMPH[0], z - AMPH[1]) > 14 && Math.hypot(x - POS[0], z - POS[1]) > 16) {
        break;
      }
    }
    const pch = fh(Math.floor(x / 16), Math.floor(z / 16), 5);
    const hue = TH[(pch * 6) | 0] + 0.05 * rr(i, 20);
    const s = 0.5 + 0.8 * rr(i, 21);
    instData.set(mk(x, terrainHeight(x, z) - 0.05, z, rr(i, 22) * TAU, 0, 0, s, s * (0.7 + 0.6 * rr(i, 23)), s), (NS + KMAX + i) * 16);
    instData.set([6, hue, 1.0, 0.14], (NS + KMAX + i) * 16 + 12);
  }

  // ---- Pack Vertex Buffer (20-byte stride: float32x3 pos, snorm8x4 normal, unorm8x4 q) & Index Buffer
  const nV = vb.length / 10;
  const vAB = new ArrayBuffer(nV * 20);
  const vf = new Float32Array(vAB);
  const vi8 = new Int8Array(vAB);
  const vu8 = new Uint8Array(vAB);
  for (let v = 0; v < nV; v++) {
    const o = v * 10;
    vf[v * 5] = vb[o];
    vf[v * 5 + 1] = vb[o + 1];
    vf[v * 5 + 2] = vb[o + 2];
    const b = v * 20;
    vi8[b + 12] = Math.round(cl(vb[o + 3], -1, 1) * 127);
    vi8[b + 13] = Math.round(cl(vb[o + 4], -1, 1) * 127);
    vi8[b + 14] = Math.round(cl(vb[o + 5], -1, 1) * 127);
    vi8[b + 15] = 0;
    for (let k = 0; k < 4; k++) {
      vu8[b + 16 + k] = Math.round(cl(vb[o + 6 + k], 0, 1) * 255);
    }
  }
  const idxA = new Uint32Array(ib);

  // ---- Pack Chunk Info & Draw Calls
  const nCh = chunks.length;
  const cInfo = new Float32Array(nCh * 4);
  const cDraw = new Int32Array(nCh * 4);
  const cMeshNames: string[] = new Array(nCh);
  chunks.forEach((c, i) => {
    let mx = 0;
    let my = 0;
    let mz = 0;
    c.list.forEach((s) => {
      mx += s.c[0];
      my += s.c[1];
      mz += s.c[2];
    });
    mx /= c.n;
    my /= c.n;
    mz /= c.n;
    let r = 0;
    c.list.forEach((s) => {
      r = Math.max(r, Math.hypot(s.c[0] - mx, s.c[1] - my, s.c[2] - mz) + s.r);
    });
    if (c.m === 'terrain') {
      mx = 0;
      my = 0;
      mz = 0;
      r = 1e5;
    }
    cInfo.set([mx, my, mz, r], i * 4);
    const m = meshes[c.m];
    cDraw.set([m.fi, m.n, c.n, c.first], i * 4);
    cMeshNames[i] = c.m;
  });

  // ---- Pack Light Grid covering [-360, +360] with 22.5m cells (32 * 22.5 = 720m)
  const lightCount = Math.min(LT.length, 255);
  const ld = new Float32Array(Math.max(lightCount, 1) * 8);
  const grid = new Uint8Array(32 * 32 * 4).fill(255);
  for (let i = 0; i < lightCount; i++) {
    const l = LT[i];
    ld.set([l[0], l[1], l[2], l[3], l[4], l[5], l[6], 0], i * 8);
  }
  for (let cz = 0; cz < 32; cz++) {
    for (let cx = 0; cx < 32; cx++) {
      const x = -360 + (cx + 0.5) * 22.5;
      const z = -360 + (cz + 0.5) * 22.5;
      const cands: Array<[number, number]> = [];
      for (let i = 0; i < lightCount; i++) {
        const l = LT[i];
        const d = Math.hypot(l[0] - x, l[2] - z);
        if (d < l[3] + 16) {
          const w = cl(1 - (d - 16) / l[3], 0, 1);
          cands.push([i, w * w * (l[4] + l[5] + l[6]) * (l[3] / 30)]);
        }
      }
      cands.sort((a, b) => b[1] - a[1]);
      for (let k = 0; k < 4 && k < cands.length; k++) {
        grid[(cz * 32 + cx) * 4 + k] = cands[k][0];
      }
    }
  }

  // ---- Pack Vents (16 x vec4f)
  const vents = new Float32Array(MAX_VENTS * 4);
  for (let i = 0; i < MAX_VENTS; i++) {
    const v = VENTS[i];
    if (v) vents.set(v, i * 4);
  }

  onProgress?.('packing', 100, -95);

  return {
    vAB,
    idxA,
    instData,
    cInfo,
    cDraw,
    cMeshNames,
    ld,
    grid,
    lightCount,
    vents,
    torusMeta,
    conduitMeta,
    steleMeta,
    colliders,
    meshDefs: meshes,
    stats: {
      draws: nCh,
      verts: nV,
      tris: idxA.length / 3,
      instanceCount: totalInst,
      staticCount: NS,
      kelpStart: NS,
      tuftStart: NS + KMAX,
      colliderCount: colliders.length,
    },
  };
}
