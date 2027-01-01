/** Where everything stands. Pure data: the renderer, the collision grid and the tests all read this. */
import { PI, TAU, rr } from '../core/math';
import { CONDUITS, type Collider, STELAE, VEIN } from './landmarks';
import { HABIT, settle } from './growth';
import { ABYSS, AMPH, POS, SHIP, terrainHeight } from './terrain';

export interface Item {
  asset: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  s: number;
  seed: number;
  hue: number;
  grow: number;
  glow: number;
}
export interface GlowLight {
  x: number;
  y: number;
  z: number;
  r: number;
  c: [number, number, number];
}
export type RelicKind = 'amphora' | 'mask' | 'medallion';
export interface RelicDef {
  id: number;
  kind: RelicKind;
  x: number;
  y: number;
  z: number;
}
export interface Trials {
  /** Sun well first, then four mirrors, the last one aims at the Poseidon conduit. */
  mirrors: { x: number; y: number; z: number; yawSolved: number }[];
  notes: { x: number; y: number; z: number; hue: number }[];
  hoops: { x: number; y: number; z: number; yaw: number; pitch: number }[];
}
export interface Layout {
  items: Item[];
  lights: GlowLight[];
  vents: [number, number, number, number][];
  colliders: Collider[];
  relics: RelicDef[];
  trials: Trials;
  conduits: { id: number; x: number; y: number; z: number; hue: number }[];
  stelae: { id: number; x: number; y: number; z: number; yaw: number }[];
}

export type LayoutPhase = 'terrain' | 'architecture' | 'abyss_flora' | 'packing';

/** Same stops as hue() in the shaders. */
export function hueColor(h: number): [number, number, number] {
  const S = [[1, 0.62, 0.18], [1, 0.3, 0.16], [1, 0.12, 0.55], [0.52, 0.22, 1], [0.16, 0.42, 1], [0.08, 0.8, 1], [0.16, 1, 0.62], [1, 0.62, 0.18]];
  const x = (((h % 1) + 1) % 1) * 7;
  const i = Math.floor(x);
  const t = x - i;
  return [0, 1, 2].map((k) => S[i][k] + (S[i + 1][k] - S[i][k]) * t) as [number, number, number];
}

const tang = (a: number): number => PI / 2 - a; // local +z points outward, +x along the ring
const radial = (a: number): number => -a; // local +x points outward

/** Column of water a diver always finds free: avenues, the tour path and the plaza axis. */
const onAvenue = (x: number, z: number, w: number): boolean => Math.min(Math.abs(x), Math.abs(z)) < w && Math.hypot(x, z) < 176;

/** Anemones on the reef by the start, home of the first clownfish a diver meets. */
export const HERO_ANEMONES: ReadonlyArray<{ x: number; z: number; s: number; hue: number }> = [{ x: 13.2, z: 102.6, s: 1.15, hue: 1 }, { x: 14.5, z: 103.2, s: 0.9, hue: 9 }, { x: 12.3, z: 103.8, s: 0.75, hue: 3 }];

export function buildLayout(): Layout {
  const items: Item[] = [];
  const lights: GlowLight[] = [];
  const vents: [number, number, number, number][] = [];
  const colliders: Collider[] = [];
  let serial = 1;

  const add = (asset: string, x: number, y: number, z: number, yaw = 0, s = 1, o: Partial<Item> = {}): Item => {
    const it: Item = { asset, x, y, z, yaw, pitch: 0, roll: 0, s, seed: rr(serial++, 5), hue: 0.8, grow: 0.45, glow: 1, ...o };
    items.push(it);
    return it;
  };
  const light = (x: number, y: number, z: number, hue: number, power: number, r = 34): void => {
    const c = hueColor(hue);
    lights.push({ x, y, z, r, c: [c[0] * power, c[1] * power, c[2] * power] });
  };
  const cyl = (x: number, y0: number, y1: number, z: number, r: number): void => void colliders.push({ kind: 'cyl', x, y0, y1, z, r });
  const sph = (x: number, y: number, z: number, r: number): void => void colliders.push({ kind: 'sph', x, y, z, r });
  /** Box in the local frame of a placed thing. */
  const box = (px: number, py: number, pz: number, yaw: number, lx: number, ly: number, lz: number, hx: number, hy: number, hz: number, turn = 0): void => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    colliders.push({ kind: 'box', cx: px + c * lx + s * lz, cy: py + ly, cz: pz - s * lx + c * lz, hx, hy, hz, yaw: yaw + turn });
  };
  /** Lowest and highest ground under a footprint. */
  const foot = (x: number, z: number, yaw: number, hx: number, hz: number): [number, number] => {
    let lo = 1e9;
    let hi = -1e9;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (const u of [-1, -0.5, 0, 0.5, 1]) {
      for (const v of [-1, 0, 1]) {
        const h = terrainHeight(x + c * u * hx + s * v * hz, z - s * u * hx + c * v * hz);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    }
    return [lo, hi];
  };

  /** Stand a thing square on a slope: which way it leans and how far. */
  const lean = (x: number, z: number, most = 0.8): { yaw: number; pitch: number } => {
    const gx = (terrainHeight(x + 1, z) - terrainHeight(x - 1, z)) / 2;
    const gz = (terrainHeight(x, z + 1) - terrainHeight(x, z - 1)) / 2;
    return { yaw: Math.atan2(-gx, -gz), pitch: Math.min(most, Math.atan(Math.hypot(gx, gz)) * 0.92) };
  };

  /* reserved ground, so reefs and ruins do not grow through each other */
  const taken: [number, number, number][] = [[0, 0, 50], [POS[0], POS[1], 19], [AMPH[0], AMPH[1], 37], [SHIP[0], SHIP[1], 23]];
  for (const c of CONDUITS) taken.push([c.x, c.z, 6]);
  for (const s of STELAE) taken.push([s.x, s.z, 4]);
  // nothing may stand in the light that runs from mirror to mirror
  const spots: [number, number][] = [[28, -78], [70, -70], [97, -92], [97, -128]];
  spots.forEach(([x, z], i) => {
    const [nx, nz] = i < 3 ? spots[i + 1] : [CONDUITS[0].x, CONDUITS[0].z];
    for (let t = 0; t < 1; t += 0.2) taken.push([x + (nx - x) * t, z + (nz - z) * t, 3]);
  });
  const free = (x: number, z: number, r: number): boolean => taken.every((t) => Math.hypot(t[0] - x, t[1] - z) > t[2] + r);
  const claim = (x: number, z: number, r: number): void => void taken.push([x, z, r]);

  /* ------------------------------------------------------------ hub */
  // columns and ring turn half a bay, so the avenues look straight at the core
  for (const a of ['rotunda_base', 'rotunda_cols', 'rotunda_ring', 'rotunda_dome']) add(a, 0, 0, 0, a === 'rotunda_cols' || a === 'rotunda_ring' ? PI / 16 : 0, 1, { grow: a === 'rotunda_base' ? 0.75 : 0.5, hue: 0.80 });
  cyl(0, -1, 0.5, 0, 48);
  for (let k = 0; k < 4; k++) cyl(0, 0, 1.75 + 1.38 * k, 0, 27.4 - 2.32 * k);
  cyl(0, 5.6, 10.2, 0, 5.2);
  sph(0, 14.2, 0, 5.3);
  for (let k = 0; k < 16; k++) {
    const a = ((k + 0.5) / 16) * TAU;
    cyl(Math.cos(a) * 17, 5.6, 22, Math.sin(a) * 17, 1.55);
    const b = a + PI / 16;
    colliders.push({ kind: 'box', cx: Math.cos(b) * 17, cy: 23.6, cz: Math.sin(b) * 17, hx: 3.5, hy: 1.6, hz: 1.5, yaw: tang(b) });
  }
  for (let row = 0; row < 5; row++) {
    const e = 0.16 + row * 0.30;
    const n = Math.max(1, Math.round(20 * Math.cos(e)));
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.5) / n) * TAU;
      const toFront = Math.abs(Math.atan2(Math.cos(a), Math.sin(a))); // breach faces +z
      if (toFront < 0.62 && row < 4) continue;
      sph(Math.cos(a) * Math.cos(e) * 16.6, 25 + Math.sin(e) * 17.2, Math.sin(a) * Math.cos(e) * 16.6, 2.6);
    }
  }
  light(0, 24, 0, 0.06, 0.7, 46);
  for (let k = 0; k < 16; k++) {
    const a = ((k + 0.5) / 16) * TAU;
    if (Math.min(Math.abs(Math.sin(2 * a)), 1) < 0.25) continue;
    const x = Math.cos(a) * 42.8;
    const z = Math.sin(a) * 42.8;
    add('lamp', x, 0.34, z, tang(a), 1, { hue: 0.80, glow: 1.5, grow: 0.3 });
    cyl(x, 0.3, 5, z, 0.7);
    light(x, 5.4, z, 0.72, 0.6, 24);
  }
  for (let d = 0; d < 4; d++) {
    const a = (d * PI) / 2;
    for (const sg of [-1, 1]) {
      const R = 38.4;
      const x = Math.cos(a) * R - Math.sin(a) * 12.5 * sg;
      const z = Math.sin(a) * R + Math.cos(a) * 12.5 * sg;
      const kind = (d + (sg > 0 ? 1 : 0)) % 2 ? 'keeper' : 'steed';
      add(kind, x, 0.42, z, tang(a), 1, { grow: 0.4, hue: 0.8 });
      cyl(x, 0.4, kind === 'steed' ? 8.6 : 9, z, kind === 'steed' ? 2.2 : 2.6);
    }
  }

  /* ------------------------------------------------------------ colonnade ring */
  const RN = 48;
  const RR = 54;
  const ringState = (k: number): number => {
    const a = (k / RN) * TAU;
    const ad = Math.min(a % (PI / 2), PI / 2 - (a % (PI / 2)));
    if (ad < 0.15) return -1;
    const q = rr(k, 61);
    return q < 0.66 ? 2 : q < 0.84 ? 1 : 0; // whole, broken, stump
  };
  for (let k = 0; k < RN; k++) {
    const st = ringState(k);
    if (st < 0) continue;
    const a = (k / RN) * TAU;
    const x = Math.cos(a) * RR;
    const z = Math.sin(a) * RR;
    const y = terrainHeight(x, z) - 0.15;
    add(['column_s', 'column_b', 'column'][st], x, y, z, rr(k, 9) * 6, 0.9, { grow: 0.45 });
    cyl(x, y, y + [2.7, 6.8, 10.8][st], z, 1.1);
    if (st === 2 && ringState((k + 1) % RN) === 2) {
      const b = ((k + 0.5) / RN) * TAU;
      const bx = Math.cos(b) * RR;
      const bz = Math.sin(b) * RR;
      add('entab_r', bx, y + 10.75, bz, tang(b), 1, { hue: 0.80 });
      box(bx, y + 10.75, bz, tang(b), 0, 1.1, 0, 3.6, 1.1, 1.1);
    } else if (st === 0) {
      const bx = Math.cos(a) * (RR + 5);
      const bz = Math.sin(a) * (RR + 5);
      add('column_f', bx, terrainHeight(bx, bz) + 0.25, bz, radial(a) + rr(k, 4) * 0.7, 0.9, { grow: 0.6 });
      box(bx, terrainHeight(bx, bz), bz, radial(a) + rr(k, 4) * 0.7, 1.2, 0.8, -0.3, 5.4, 1.0, 1.4);
    }
  }

  /* ------------------------------------------------------------ avenues */
  for (let d = 0; d < 4; d++) {
    const a = (d * PI) / 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let r = 52.4; r < 172; r += 8.35) {
      const x = ca * r;
      const z = sa * r;
      const [lo, hi] = foot(x, z, radial(a), 4.2, 5);
      const y = Math.max(Math.min(hi, lo + 1.2), -0.2) + 0.05;
      add('road', x, y, z, radial(a), 1, { grow: 0.5, hue: 0.78 + d * 0.02, pitch: (rr(d * 40 + r, 3) - 0.5) * 0.035, roll: (rr(d * 40 + r, 4) - 0.5) * 0.03 });
      if (Math.abs(r - 85) < 9) box(x, y, z, radial(a), 0, -0.6, 0, 4.2, 0.7, 5);
    }
    const state = (r: number, sg: number): number => {
      const q = rr(d * 100 + Math.round(r), sg + 3);
      return r > 108 ? (q < 0.34 ? 2 : q < 0.66 ? 1 : 0) : q < 0.74 ? 2 : q < 0.9 ? 1 : 0;
    };
    for (let r = 74; r <= 146; r += 9) {
      for (const sg of [-1, 1]) {
        if (Math.abs(r - 122) < 5) continue;
        const x = ca * r - sa * 9.6 * sg;
        const z = sa * r + ca * 9.6 * sg;
        const y = terrainHeight(x, z) - 0.2;
        const st = state(r, sg);
        add(['column_s', 'column_b', 'column'][st], x, y, z, rr(r, d) * 6, 1, { grow: 0.5 });
        cyl(x, y, y + [3, 7.6, 12][st], z, 1.2);
        const y2 = terrainHeight(ca * (r + 9) - sa * 9.6 * sg, sa * (r + 9) + ca * 9.6 * sg) - 0.2;
        if (st === 2 && r + 9 <= 146 && Math.abs(r + 9 - 122) >= 5 && state(r + 9, sg) === 2 && Math.abs(y - y2) < 0.5) {
          const bx = ca * (r + 4.5) - sa * 9.6 * sg;
          const bz = sa * (r + 4.5) + ca * 9.6 * sg;
          add('entab', bx, (y + y2) / 2 + 11.95, bz, radial(a), 1, { hue: 0.8 });
          box(bx, (y + y2) / 2 + 11.95, bz, radial(a), 0, 1.25, 0, 4.5, 1.25, 1.3);
        }
      }
    }
    for (const [r, kind] of [[66, 'arch_s'], [122, 'arch_l'], [160, d === 1 ? 'arch_b' : 'arch_l']] as const) {
      const x = ca * r;
      const z = sa * r;
      const big = kind !== 'arch_s';
      const y = foot(x, z, tang(a), big ? 15 : 7.5, 2)[0] - 0.4;
      add(kind, x, y, z, tang(a), 1, { hue: 0.8, grow: big ? 0.55 : 0.4, glow: 1.2 });
      const [px, ph, hx, hz, ty, th, tx] = big ? [12.7, 10, 2.7, 4.1, 31.2, 4.1, 15.4] : [6.55, 6, 1.35, 2.1, 16.4, 2.1, 7.9];
      for (const s of [-1, 1]) {
        box(x, y, z, tang(a), s * px, ph, 0, hx, ph, hz);
        box(x, y, z, tang(a), s * px * 0.93, ph * 2 + (big ? 3.6 : 1.4), 0, hx * 1.25, big ? 3.8 : 1.6, hz * 0.9);
      }
      if (kind !== 'arch_b') box(x, y, z, tang(a), 0, ty, 0, tx, th, hz);
      light(x, y + (big ? 20 : 9), z, 0.8, big ? 1.1 : 0.7, big ? 36 : 22);
      claim(x, z, big ? 15 : 9);
    }
  }

  /* ------------------------------------------------------------ temples of the inner ring */
  const temple = (x: number, z: number, yaw: number, ruined: boolean, s = 1): void => {
    const [lo, hi] = foot(x, z, yaw, 8.3 * s, 7 * s);
    const y = Math.max(lo - 0.1, hi - 0.9 * s);
    add(ruined ? 'temple_b' : 'temple_a', x, y, z, yaw, s, { hue: 0.80, grow: ruined ? 0.6 : 0.42 });
    box(x, y, z, yaw, 0, 0.75 * s, 0, 8.3 * s, 0.75 * s, 7 * s);
    for (const sg of [-1, 1]) box(x, y, z, yaw, sg * 6.6 * s, 4.6 * s, 0, 0.8 * s, 3.4 * s, 5.6 * s);
    box(x, y, z, yaw, 0, 4.6 * s, -5.2 * s, 6.4 * s, 3.4 * s, 0.9 * s);
    if (!ruined) box(x, y, z, yaw, 0, 10.7 * s, 0, 8.3 * s, 2.0 * s, 6.8 * s);
    claim(x, z, 11 * s);
  };
  for (let k = 0; k < 8; k++) {
    const a = ((22.5 + 45 * k) * PI) / 180;
    const x = Math.cos(a) * 68;
    const z = Math.sin(a) * 68;
    temple(x, z, tang(a) + PI, k === 2 || k === 5 || k === 7);
    light(x, terrainHeight(x, z) + 6, z, 0.80, 0.8, 22);
  }

  /* ------------------------------------------------------------ canal */
  for (const R of [78.4, 91.6]) {
    const n = Math.round((TAU * R) / 12.5);
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.5) / n) * TAU;
      const x = Math.cos(a) * R;
      const z = Math.sin(a) * R;
      const q = a % (PI / 4);
      if (Math.min(q, PI / 4 - q) * R < 8.6 || rr(k, R | 0) < 0.13) continue;
      const y = foot(x, z, tang(a), 6, 0.5)[0] - 0.35;
      add('parapet', x, y, z, tang(a), 1, { grow: 0.6, roll: (rr(k, 8) - 0.5) * 0.05 });
      box(x, y, z, tang(a), 0, 1.35, 0, 6.2, 1.35, 0.6);
    }
  }
  for (let k = 0; k < 4; k++) {
    const a = ((45 + 90 * k) * PI) / 180;
    const x = Math.cos(a) * 85;
    const z = Math.sin(a) * 85;
    const at = (r: number): number => terrainHeight(Math.cos(a) * r, Math.sin(a) * r);
    const y = Math.max(at(62), at(108), at(66), at(104)) - 0.6;
    add('bridge', x, y, z, radial(a), 1, { hue: 0.8, grow: 0.5 });
    box(x, y, z, radial(a), 0, 0.2, 0, 23, 0.9, 2.5);
    claim(x, z, 8);
  }

  /* ------------------------------------------------------------ Poseidon */
  {
    const [px, pz] = POS;
    const y = terrainHeight(px, pz);
    add('plinth', px, y, pz, 0, 1, { hue: 0.80, grow: 0.5, glow: 1.4 });
    box(px, y, pz, 0, 0, 0.8, 0, 15, 2.0, 13);
    box(px, y, pz, 0, 0, 5.4, 0, 12.6, 3.1, 10.6);
    add('poseidon', px, y + 8.3, pz, 0, 1, { grow: 0.42 });
    cyl(px, y + 8, y + 32, pz + 1, 7.6);
    cyl(px - 1, y + 32, y + 48, pz, 5.4);
    sph(px - 8, y + 49, pz, 3);
    sph(px - 10.5, y + 55, pz, 2.4);
    sph(px + 8, y + 39, pz + 1, 2.6);
    sph(px + 13, y + 37, pz + 4, 3);
    const hx = 88;
    const hz = -70;
    const hy = terrainHeight(hx, hz);
    add('poseidon_head', hx, hy - 1.3, hz, -0.52, 1.05, { pitch: -0.42, roll: 0.30, grow: 0.1 });
    light(hx - 5, hy + 5, hz + 8, 0.80, 1.5, 17);
    sph(hx - 1, hy + 3.6, hz + 1, 5.0);
    claim(hx, hz, 7);
    const ty = foot(34, -114, 0.6, 16, 2)[1];
    add('trident', 34, ty + 0.7, -114, 0.6, 1, { roll: 0.03, grow: 0.4 });
    box(34, ty + 0.7, -114, 0.6, -4, 0, 0, 13, 0.8, 0.8);
    box(34, ty + 0.7, -114, 0.6, 13, 0, 0, 6, 0.7, 3.8);
    claim(34, -114, 12);
    light(px, y + 12, pz + 16, 0.80, 1.6, 36);
    light(px, y + 10, pz - 16, 0.80, 1.0, 30);
  }

  /* ------------------------------------------------------------ amphitheatre, open to the city */
  {
    const [cx, cz] = AMPH;
    const yaw = Math.atan2(-cx, -cz);
    const y = terrainHeight(cx, cz);
    add('amphitheater', cx, y, cz, yaw, 1, { hue: 0.80, grow: 0.42, glow: 1.3 });
    for (let k = 0; k < 6; k++) {
      const r = 14.6 + 3.4 * k;
      const n = 13 + k;
      for (let i = 0; i < n; i++) {
        const q = (-28 + (236 * (i + 0.5)) / n) * (PI / 180); // tiers cover -28..208 degrees, away from the opening
        const h = 0.3 + 0.465 * (r - 12.4);
        box(cx, y, cz, yaw, Math.cos(q) * r, h / 2 - 0.4, -Math.sin(q) * r, ((236 * PI) / 180 / n) * r * 0.5 + 0.3, h / 2 + 0.4, 1.8, PI / 2 + q);
      }
    }
    light(cx, y + 5, cz, 0.72, 1.3, 34);
  }

  /* ------------------------------------------------------------ shipwreck */
  {
    const [sx, sz] = SHIP;
    const yaw = 0.62;
    const [lo] = foot(sx, sz, yaw, 16, 3);
    const y = lo + 0.2;
    add('ship', sx, y, sz, yaw, 1, { roll: 0, pitch: 0.10, grow: 0.62 });
    // hull sides as slim boxes; the gap amidships and the breach stay open to swim through
    const half: [number, number, number][] = [[-0.5, 3.6, 3.0], [2.5, 4.1, 3.0], [14.6, 3.0, 2.6], [18.2, 1.7, 1.6]];
    for (const [lx, w, hx] of half) for (const sg of [-1, 1]) box(sx, y, sz, yaw, lx, 3.6, sg * w, hx, 3.0, 0.3, sg * (lx > 12 ? 0.35 : 0));
    box(sx, y, sz, yaw, 8.5, 3.6, 4.0, 3.2, 3.0, 0.3);
    box(sx, y, sz, yaw, 8, 0.4, 0, 12.5, 0.7, 1.6);
    for (const sg of [-1, 1]) box(sx, y, sz, yaw, -12.5, 5.0, sg * 3.6 + 1.6, 5.6, 3.2, 0.35, 0.16);
    box(sx, y, sz, yaw, -12.5, 0.8, 1.4, 6, 0.9, 1.8, 0.16);
    cyl(sx + Math.cos(yaw) * 4.3, y, y + 9, sz - Math.sin(yaw) * 4.3, 0.5);
    const loc = (lx: number, lz: number): [number, number] => [sx + Math.cos(yaw) * lx + Math.sin(yaw) * lz, sz - Math.sin(yaw) * lx + Math.cos(yaw) * lz];
    const m = loc(4, 15);
    add('mast', m[0], foot(m[0], m[1], yaw, 11, 2)[1] - 0.3, m[1], yaw + 0.28, 1, { grow: 0.7 });
    // the second mast still stands, leaning, with nobody left to climb it
    const up = loc(-3.4, 0.3);
    add('mast', up[0], y + 9.5, up[1], yaw, 1, { roll: 1.40, pitch: 0.10, grow: 0.55 });
    cyl(up[0], y, y + 20, up[1], 0.6);
    light(sx, y + 6, sz, 0.76, 1.5, 26);
    const an = loc(23, -9);
    add('anchor', an[0], terrainHeight(an[0], an[1]) + 0.5, an[1], yaw + 1.1, 1.25, { roll: 1.05, grow: 0.8 });
    const ch = loc(-4.5, -9);
    add('chest', ch[0], terrainHeight(ch[0], ch[1]) - 0.2, ch[1], yaw + 2.6, 1.25, { roll: 0.08, grow: 0.3 });
    for (let k = 0; k < 9; k++) {
      const a = rr(k, 71) * TAU;
      const p = loc(-3 + Math.cos(a) * (7 + 6 * rr(k, 72)), Math.sin(a) * (9 + 5 * rr(k, 73)));
      add(k % 3 ? 'crate' : 'amphora', p[0], terrainHeight(p[0], p[1]) - 0.25, p[1], rr(k, 74) * 6, 1, { pitch: (rr(k, 75) - 0.5) * 0.7, roll: (rr(k, 76) - 0.5) * 0.9, grow: 0.7 });
    }
  }

  /* ------------------------------------------------------------ outer wall */
  for (let k = 0; k < 64; k++) {
    const a = ((k + 0.5) / 64) * TAU;
    const x = Math.cos(a) * 160;
    const z = Math.sin(a) * 160;
    if (Math.min(Math.abs(x), Math.abs(z)) < 17 || spots.some((m) => Math.hypot(m[0] - x, m[1] - z) < 14)) continue;
    const q = rr(k, 51);
    const kind = q < 0.44 ? 'wall_c' : q < 0.72 ? 'wall_b' : q < 0.90 ? 'wall_a' : '';
    const y = foot(x, z, tang(a), 7.8, 1.4)[0] - 0.4;
    if (kind) {
      add(kind, x, y, z, tang(a) + (rr(k, 52) < 0.5 ? PI : 0), 1, { grow: 0.6, hue: 0.8 });
      const h = kind === 'wall_c' ? 7.4 : kind === 'wall_b' ? 5.4 : 2.8;
      box(x, y, z, tang(a), 0, h, 0, 7.8, h, 1.4);
    }
    if (q > 0.6) {
      const bx = Math.cos(a) * 153;
      const bz = Math.sin(a) * 153;
      add(['debris_a', 'debris_b', 'debris_c'][k % 3], bx, terrainHeight(bx, bz), bz, rr(k, 53) * 6, 1.3, { grow: 0.7 });
    }
  }

  /* ------------------------------------------------------------ ruined quarter between canal and wall */
  const house = (x: number, z: number, yaw: number, i: number): void => {
    const [lo] = foot(x, z, yaw, 8, 7);
    const y = lo - 0.3;
    add('wall_a', x - Math.sin(yaw) * 6, y, z - Math.cos(yaw) * 6, yaw, 1, { grow: 0.65 });
    box(x, y, z, yaw, 0, 2.9, -6, 6.8, 2.9, 1.3);
    add(rr(i, 81) < 0.4 ? 'wall_b' : 'wall_a', x + Math.cos(yaw) * 8, y, z - Math.sin(yaw) * 8, yaw + PI / 2, 0.86, { grow: 0.65 });
    box(x, y, z, yaw, 8, 2.6, 0, 1.2, 2.6, 6);
    for (const [lx, lz, st] of [[-7, 5.5, 1], [0, 6, 0], [-7, 0, 0]] as const) {
      const px = x + Math.cos(yaw) * lx + Math.sin(yaw) * lz;
      const pz = z - Math.sin(yaw) * lx + Math.cos(yaw) * lz;
      add(st ? 'column_b' : 'column_s', px, terrainHeight(px, pz) - 0.2, pz, i, 0.62, { grow: 0.6 });
      cyl(px, y, y + (st ? 4.8 : 2), pz, 0.75);
    }
    add(['debris_a', 'debris_b', 'debris_c'][i % 3], x + Math.sin(yaw) * 1.5, terrainHeight(x, z), z + Math.cos(yaw) * 1.5, i * 1.7, 1, { grow: 0.7 });
    if (rr(i, 82) < 0.6) add('amphora', x - 3, terrainHeight(x - 3, z - 2) - 0.1, z - 2, i, 0.9, { grow: 0.5, roll: rr(i, 83) < 0.4 ? 1.4 : 0.05 });
    claim(x, z, 11);
  };
  let made = 0;
  for (let i = 0; i < 260 && made < 26; i++) {
    const a = rr(i, 91) * TAU;
    const r = 101 + 48 * rr(i, 92);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (onAvenue(x, z, 23) || !free(x, z, 12) || Math.hypot(x + 86, z + 56) < 34) continue;
    if (made % 4 === 3) temple(x, z, Math.atan2(-x, -z) + (rr(i, 93) - 0.5), rr(i, 94) < 0.55, 0.85);
    else house(x, z, Math.round((rr(i, 95) * TAU) / (PI / 4)) * (PI / 4), i);
    made++;
  }

  /* ------------------------------------------------------------ crystal spires on the skyline */
  const spire = (x: number, z: number, s: number, hue: number, power: number, y = terrainHeight(x, z)): void => {
    add('crystal_spire', x, y - 0.5 * s, z, rr(serial, 7) * 6, s, { hue, glow: 0.9, grow: 0.5 });
    cyl(x, y - 2, y + 14.5 * s, z, 2.3 * s);
    light(x, y + 7 * s, z, hue, power * s, 26 + 13 * s);
    for (let k = 0; k < 6; k++) { // broken rock at the root, so the stone grows out of the ground
      const a = k * 1.047 + rr(serial, 5);
      const bx = x + Math.cos(a) * 2.5 * s;
      const bz = z + Math.sin(a) * 2.5 * s;
      add(['rock_a', 'rock_b', 'rock_c'][k % 3], bx, terrainHeight(bx, bz) - 0.35 * s, bz, k * 2, (0.75 + 0.5 * rr(serial, 6)) * s, { grow: 0.8 });
    }
    claim(x, z, 6 * s);
  };
  for (const [x, z, s, h] of [[104, -36, 1.7, 0.44], [-104, 40, 1.5, 0.36], [-38, -112, 1.6, 0.45], [30, 146, 1.2, 0.40], [134, 60, 1.9, 0.30], [-142, -34, 1.6, 0.46], [-26, 128, 1.3, 0.34], [122, -96, 1.5, 0.72], [-122, -100, 1.9, 0.42], [96, 30, 1.0, 0.47], [-76, 70, 1.1, 0.74], [18, -146, 1.35, 0.32]] as const) spire(x, z, s, h, 1.15);
  for (let i = 0, n = 0; i < 400 && n < 46; i++) {
    const a = rr(i, 101) * TAU;
    const r = 58 + 128 * Math.sqrt(rr(i, 102));
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (onAvenue(x, z, 8) || !free(x, z, 2)) continue;
    const s = 0.9 + 1.5 * rr(i, 103) ** 2;
    const hue = [0.44, 0.74, 0.32, 0.46, 0.0, 0.38, 0.80][i % 7];
    const y = terrainHeight(x, z);
    const q = lean(x, z, 0.7);
    add(i % 3 ? 'crystal_a' : 'crystal_b', x, y, z, q.pitch > 0.12 ? q.yaw : rr(i, 104) * 6, s, { hue, glow: 1.15, grow: 0.5, pitch: q.pitch > 0.12 ? q.pitch : 0 });
    light(x, y + 1.6 * s, z, hue, 0.75 * s, 18);
    claim(x, z, 2);
    n++;
  }

  /* ------------------------------------------------------------ floating isles */
  for (const [x, y, z, s, b] of [[-54, 47, -30, 1.25, 0], [44, 55, 62, 1.05, 1], [-96, 52, 72, 1.7, 0], [124, 50, 8, 1.5, 0], [-30, 62, 118, 1.35, 1], [10, 60, -150, 1.8, 0], [-150, 44, -76, 1.5, 0], [150, 58, 128, 2.0, 0], [92, 63, -156, 1.4, 1], [-118, 58, -4, 1.1, 1]] as const) {
    const k = b ? 'isle_b' : 'isle_a';
    const R = b ? 5.2 : 7.8;
    add(k, x, y, z, x, s, { hue: 0.44, glow: 1.1, grow: 0.75 });
    cyl(x, y - 4.5 * s, y + 0.6 * s, z, R * 0.86 * s);
    light(x, y - 8 * s, z, 0.44, 1.0 * s, 32);
    add('crystal_b', x + 2 * s, y + 0.4 * s, z - 1.4 * s, x, 1.5 * s, { hue: 0.42, glow: 1.2 });
    if (!b) {
      add('column_b', x - 2.4 * s, y + 0.3 * s, z + 1.8 * s, z, 0.62 * s, { grow: 0.8 });
      add('column_s', x + 1.2 * s, y + 0.3 * s, z + 3.2 * s, z, 0.62 * s, { grow: 0.8 });
      add('debris_b', x - 1 * s, y + 0.5 * s, z - 3 * s, z, 0.8 * s, { grow: 0.8 });
    }
  }

  /* ------------------------------------------------------------ rocks, cliffs, arches */
  for (const [x, z, yaw, s] of [[-52, -186, 0.32, 1.35], [196, 34, 1.4, 1.5], [-176, 118, -0.8, 1.3], [118, 176, 0.6, 1.2]] as const) {
    const y = foot(x, z, yaw, 11 * s, 2)[0];
    add('arch_rock', x, y, z, yaw, s, { grow: 0.7 });
    for (let k = 0; k <= 12; k++) {
      const a = PI * (1.03 - (1.06 * k) / 12);
      const lx = Math.cos(a) * 10.6 * s;
      const e = 0.12 * Math.sin((k / 12) * 7) * 10 * s;
      sph(x + Math.cos(yaw) * lx - Math.sin(yaw) * e * 0.1, y + (Math.sin(a) * 11.4 + 0.5) * s, z - Math.sin(yaw) * lx, (2.9 + 1.2 * Math.abs(Math.cos(a)) ** 1.5) * s);
    }
    claim(x, z, 16 * s);
  }
  for (let i = 0; i < 118; i++) {
    const a = (i / 118) * TAU + (rr(i, 121) - 0.5) * 0.06;
    const r = 206 + (i % 3) * 38 + 26 * rr(i, 122);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = terrainHeight(x, z);
    if (y < -12 || !free(x, z, 8) || Math.hypot(x - ABYSS[0], z - ABYSS[1]) < 74) continue;
    const kind = i % 5 === 0 ? 'spire_rock' : i % 2 ? 'cliff_b' : 'cliff_a';
    const s = 1.1 + (r - 200) * 0.010 + 0.9 * rr(i, 123);
    const [lo] = foot(x, z, a, 7 * s, 5 * s);
    add(kind, x, Math.max(lo, y - 9) - 1, z, rr(i, 124) * 6, s, { grow: 0.55 });
    cyl(x, y - 12, y + (kind === 'cliff_a' ? 8.5 : kind === 'cliff_b' ? 15 : 12) * s, z, (kind === 'cliff_a' ? 6.2 : kind === 'cliff_b' ? 5 : 2.6) * s);
    claim(x, z, 6 * s);
  }
  for (let i = 0, n = 0; i < 500 && n < 150; i++) {
    const a = rr(i, 131) * TAU;
    const r = 58 + 150 * Math.sqrt(rr(i, 132));
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (onAvenue(x, z, 8) || !free(x, z, 2) || Math.abs(r - 85) < 9) continue;
    const s = 0.7 + 1.3 * rr(i, 133) ** 2;
    add(['rock_a', 'rock_b', 'rock_c'][i % 3], x, terrainHeight(x, z) - 0.25 * s, z, rr(i, 134) * 6, s, { grow: 0.8 });
    if (s > 1) sph(x, terrainHeight(x, z) + 0.4 * s, z, 1.3 * s);
    n++;
  }

  /* ------------------------------------------------------------ portraits */
  add('bust', 15.5, terrainHeight(15.5, 74) - 1.5, 74, -0.75, 1.15, { pitch: -0.28, roll: 0.30, grow: 0.5 });
  sph(15.5, terrainHeight(15.5, 74) + 2.6, 74, 3.1);
  claim(15.5, 74, 5);
  for (const [x, z, yaw] of [[-9.4, 128, 0], [9.4, 128, 0], [-9.4, 66.5, 0], [9.4, 66.5, 0]] as const) {
    const y = terrainHeight(x, z);
    add('lion', x, y - 0.1, z, yaw, 1, { grow: 0.5 });
    cyl(x, y - 1, y + 3.2, z, 1.35);
    claim(x, z, 2);
  }

  /* ------------------------------------------------------------ reefs */
  let ci = 0;
  /** Corals crowd against masonry but do not grow through it. */
  const walled = (x: number, z: number, pad: number): boolean => {
    const y = terrainHeight(x, z);
    return colliders.some((c) => {
      if (c.kind !== 'box' || c.cy + c.hy < y || c.cy - c.hy > y + 2) return false;
      const dx = x - c.cx;
      const dz = z - c.cz;
      const co = Math.cos(c.yaw);
      const si = Math.sin(c.yaw);
      return Math.abs(co * dx - si * dz) < c.hx + pad && Math.abs(si * dx + co * dz) < c.hz + pad;
    });
  };
  const colony = (asset: string, x: number, y: number, z: number, yaw: number, s: number, o: Partial<Item>): void => void add(asset, x, y, z, yaw, s, o);
  /** A reef head: scanned rock packed with coral, and the broken branches around its foot. */
  const heads: [number, number, number][] = [];
  const head = (x: number, z: number, s: number, i: number, share = 0.9): boolean => {
    const k = ['bommie_a', 'bommie_b', 'bommie_c'][Math.floor(rr(i, 201) * 3)];
    const w = (k === 'bommie_a' ? 2.9 : k === 'bommie_b' ? 3.7 : 2.1) * s;
    if (onAvenue(x, z, 6 + w) || walled(x, z, w * 0.72) || heads.some((h) => Math.hypot(h[0] - x, h[1] - z) < (h[2] + w) * 0.62)) return false;
    heads.push([x, z, w]);
    const y = foot(x, z, 0, w * 0.6, w * 0.6)[0];
    const it = add(k, x, y - 0.12 * s, z, rr(i, 202) * 6.28, s, { grow: 0.75 });
    settle(it, { share, size: [0.24, 0.95], clear: (px, py, pz) => py > terrainHeight(px, pz) + 0.05 }, colony);
    const h = (k === 'bommie_a' ? 2.3 : k === 'bommie_b' ? 1.9 : 3.0) * s;
    cyl(x, y - 1, y + h * 0.72, z, w * 0.62);
    for (let j = 0; j < 7; j++) {
      const a = j * 2.4 + i;
      const r = w * (0.86 + 0.5 * rr(i + j, 203));
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      const q = lean(px, pz);
      add('rubble', px, terrainHeight(px, pz) + 0.005, pz, q.yaw, 1 + 0.9 * rr(i + j, 204), { pitch: q.pitch, hue: 11 });
    }
    return true;
  };
  /** Keeps the clownfish's corner, and the view into it, open. */
  const heroes = (x: number, z: number): boolean => HERO_ANEMONES.some((h) => Math.hypot(x - h.x, z - h.z) < 1.25) || Math.hypot(x - 14.3, z - 104.4) < 1.7;
  const LOW: readonly string[] = ['coral_stag', 'coral_stag', 'coral_bush', 'coral_antler', 'coral_massive', 'coral_plate', 'coral_soft', 'coral_brain', 'sponge_barrel', 'coral_table', 'fronds', 'coral_fan'];
  const reef = (cx: number, cz: number, R: number, n: number, bias: number, size?: number): void => {
    const big = size ?? 0.75 + 0.75 * rr(bias, 140);
    const stood = free(cx, cz, 0) && head(cx, cz, big, bias);
    if (rr(bias, 139) < 0.55) {
      const a = rr(bias, 138) * TAU;
      head(cx + Math.cos(a) * R * 0.95, cz + Math.sin(a) * R * 0.95, big * 0.62, bias + 5000);
    }
    const main = Math.floor(rr(bias, 141) * LOW.length);
    for (let j = 0; j < n; j++) {
      const i = ci++;
      const a = j * 2.39996 + bias;
      const r = (stood ? 2.6 * big : 0) + R * 0.8 * Math.sqrt((j + 0.4) / n) * (0.7 + 0.5 * rr(i, 142));
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (onAvenue(x, z, 5.4) || heroes(x, z)) continue;
      const kind = LOW[rr(i, 143) < 0.35 ? main : Math.floor(rr(i, 144) * LOW.length)];
      const h = HABIT[kind];
      const rad = (kind === 'sponge_barrel' ? 0.26 + 0.34 * rr(i, 145) : kind === 'fronds' ? 0.3 : 0.42 + 0.75 * rr(i, 145) ** 1.6) * (1.2 - 0.4 * (r / (R + 3)));
      if (walled(x, z, rad)) continue;
      const s = rad / h.r;
      const y = terrainHeight(x, z);
      add(kind, x, y - h.sink * 0.6 * s, z, rr(i, 146) * 6, s, { hue: h.hues[Math.floor(rr(i, 147) * h.hues.length)], pitch: (rr(i, 148) - 0.5) * 0.25, roll: (rr(i, 149) - 0.5) * 0.25, glow: 0.4 });
      if (j % 3 === 1) {
        const kx = x + 1.2 * Math.cos(i);
        const kz = z + 1.2 * Math.sin(i);
        const what = ['anemone', 'urchin', 'starfish', 'clam', 'rubble', 'starfish', 'shell', 'rubble'][Math.floor(rr(i, 150) * 8)];
        add(what, kx, terrainHeight(kx, kz) - 0.01, kz, i, what === 'clam' ? 0.5 + 0.35 * rr(i, 151) : what === 'anemone' ? 0.8 + 0.5 * rr(i, 152) : what === 'rubble' ? 1.3 : 0.9, { hue: what === 'urchin' ? 2 : what === 'starfish' ? [4, 6, 2][i % 3] : what === 'clam' ? 0 : what === 'anemone' ? [3, 1, 9][i % 3] : what === 'rubble' ? 11 : 9, glow: what === 'clam' ? 1.0 : 0.4 });
      }
    }
  };
  // the way in: reef heads on both sides of the southern avenue
  [[-12.5, 101, 1.15], [13.5, 97, 1.3], [-15, 88, 0.95], [16.5, 106, 0.9], [-17, 110, 1.2], [12, 84, 0.8], [-13, 120, 1.0], [15, 118, 1.1]].forEach(([x, z, s], i) => reef(x, z, 5.5, 20, 7100 + i, s));
  for (const h of HERO_ANEMONES) add('anemone', h.x, terrainHeight(h.x, h.z) - 0.02, h.z, h.x * 3, h.s, { hue: h.hue, glow: 0.4 });
  for (let i = 0, n = 0; i < 700 && n < 84; i++) {
    const a = rr(i, 161) * TAU;
    const r = 57 + 118 * Math.sqrt(rr(i, 162));
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!free(x, z, -4) || Math.abs(r - 85) < 7 || onAvenue(x, z, 7)) continue;
    reef(x, z, 3 + 4 * rr(i, 163), 6 + Math.floor(6 * rr(i, 164)), i);
    n++;
  }
  for (let i = 0; i < 34; i++) {
    const a = i * 2.39996;
    const r = 37 * Math.sqrt((i + 0.5) / 34);
    reef(-86 + Math.cos(a) * r, -56 + Math.sin(a) * r, 4.2, 11, 900 + i);
  }
  for (let i = 0; i < 9; i++) reef(SHIP[0] + Math.cos(i * 0.7) * 19, SHIP[1] + Math.sin(i * 0.7) * 17, 3.6, 8, 950 + i);
  for (let i = 0; i < 7; i++) reef(POS[0] + Math.cos(i * 0.9) * 21, POS[1] + Math.sin(i * 0.9) * 20, 3.4, 8, 970 + i);

  /* life on everything that has stood still */
  const RUIN = /^(column|entab|arch_[slb]|temple|parapet|bridge|plinth|poseidon|wall|debris|ship|mast|crate|bust|lion|keeper|steed|altar|rotunda_base|rotunda_cols|amphitheater)/;
  const WILD = /^(rock_|arch_rock|spire_rock|cliff|isle)/;
  for (const it of items.slice()) {
    if (it.y < -30) continue;
    const r = Math.hypot(it.x, it.z);
    const dry = (x: number, y: number, z: number): boolean => y > terrainHeight(x, z) + 0.12;
    if (RUIN.test(it.asset)) {
      const near = it.asset === 'rotunda_base' ? 1 : r < 60 || it.asset.startsWith('rotunda') ? 0.46 : 0.66;
      const shy = it.asset.startsWith('poseidon') || /^(bust|lion|keeper|steed)$/.test(it.asset);
      const share = shy ? 0.3 : near;
      settle(it, { share, size: [0.16, it.asset === 'ship' || it.asset === 'rotunda_base' ? 0.75 : 0.55], ruin: true, shy, clear: (x, y, z) => dry(x, y, z) && !onAvenue(x, z, 4.4) }, colony);
    } else if (WILD.test(it.asset)) {
      const far = r > 215;
      settle(it, { share: far ? 0.12 : it.asset.startsWith('isle') ? 0.5 : 0.62, size: far ? [0.8, 1.9] : it.asset.startsWith('rock_') ? [0.18, 0.62] : [0.35, 1.25], clear: dry }, colony);
    }
  }

  /* what the current sweeps together: shell grit and weed across the plaza, rubble at the foot of every column */
  const litter = (x: number, y: number, z: number, i: number, s: number): void => {
    const u = rr(i, 191);
    const what = u < 0.42 ? 'rubble' : u < 0.60 ? 'fronds' : u < 0.70 ? 'coral_bush' : u < 0.78 ? 'coral_massive' : u < 0.84 ? 'coral_soft' : u < 0.89 ? 'starfish' : u < 0.94 ? 'urchin' : 'barnacles';
    const h = HABIT[what];
    const k = what === 'rubble' ? 0.9 + 0.9 * rr(i, 192) : what === 'starfish' || what === 'urchin' ? 0.9 : ((0.16 + 0.30 * rr(i, 192) ** 2) / h.r) * s;
    add(what, x, y - (h ? h.sink * k : 0.01), z, rr(i, 193) * 6, k, { hue: h ? h.hues[Math.floor(rr(i, 194) * h.hues.length)] : what === 'starfish' ? 4 : what === 'urchin' ? 2 : 11, glow: 0.3 });
  };
  // pieces of the dome and its colonnade lie where they fell
  for (let j = 0; j < 22; j++) {
    const a = ((j + 0.5) / 22) * TAU + (rr(j, 211) - 0.5) * 0.16;
    const r = j % 3 ? 29.2 + 2.6 * rr(j, 212) : 41 + 4 * rr(j, 212);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.min(Math.abs(x), Math.abs(z)) < 5.5 || items.some((t) => /^(keeper|steed|lamp|stele|altar)$/.test(t.asset) && Math.hypot(t.x - x, t.z - z) < 4)) continue;
    add(['debris_a', 'debris_b', 'debris_c'][j % 3], x, 0.36, z, rr(j, 213) * 6, 0.42 + 0.36 * rr(j, 214), { grow: 0.8 });
    for (let k = 0; k < 7; k++) litter(x + 2.1 * Math.cos(k * 2.4 + j), 0.5, z + 2.1 * Math.sin(k * 2.4 + j), 7000 + j * 10 + k, k < 2 ? 1.6 : 1);
  }
  for (let c = 0; c < 150; c++) {
    const a = rr(c, 195) * TAU;
    const r = 29 + 32 * Math.sqrt(rr(c, 196));
    const big = rr(c, 199) < 0.3 ? 2.1 : 1;
    for (let j = 0; j < 8; j++) {
      const q = 2.9 * Math.sqrt((j + 0.3) / 8);
      const x = Math.cos(a) * r + Math.cos(j * 2.4 + c) * q;
      const z = Math.sin(a) * r + Math.sin(j * 2.4 + c) * q;
      const d = Math.hypot(x, z);
      if (d < 27.8 || Math.min(Math.abs(x), Math.abs(z)) < 2.3 || items.some((t) => (t.asset === 'keeper' || t.asset === 'steed' || t.asset === 'lamp') && Math.hypot(t.x - x, t.z - z) < (t.asset === 'lamp' ? 1 : 4.6))) continue;
      litter(x, d < 47.6 ? 0.5 : terrainHeight(x, z), z, c * 50 + j, j < 3 ? big : 1);
    }
  }
  for (const it of items.slice()) {
    if (!/^(column|keeper|steed)/.test(it.asset) || it.asset === 'column_f' || it.y < -12) continue;
    const key = Math.round(it.x * 11 + it.z * 17);
    const R = it.asset.startsWith('column') ? 1.5 : 4.3;
    for (let j = 0; j < 4; j++) {
      const a = rr(key + j, 197) * TAU;
      const r = R + 1.1 * rr(key + j, 198);
      const x = it.x + Math.cos(a) * r;
      const z = it.z + Math.sin(a) * r;
      if (onAvenue(x, z, 5.2)) continue;
      litter(x, Math.hypot(x, z) < 47.6 ? 0.5 : terrainHeight(x, z), z, key + j, 1.1);
    }
  }

  /* kelp forests and seagrass meadows */
  for (let p = 0, n = 0; p < 200 && n < 34; p++) {
    const garden = n < 7;
    const a = garden ? 0 : rr(p, 171) * TAU;
    const r = 168 + 46 * rr(p, 172);
    const cx = garden ? -112 + 60 * rr(p, 173) : Math.cos(a) * r;
    const cz = garden ? -92 + 34 * rr(p, 174) : Math.sin(a) * r;
    if (onAvenue(cx, cz, 13) || terrainHeight(cx, cz) < -7) continue;
    n++;
    for (let j = 0; j < 15; j++) {
      const x = cx + Math.cos(j * 2.4) * 2.7 * Math.sqrt(j);
      const z = cz + Math.sin(j * 2.4) * 2.7 * Math.sqrt(j);
      const y = terrainHeight(x, z);
      if (y < -9 || onAvenue(x, z, 11)) continue;
      add(rr(j, p) < 0.6 ? 'kelp' : 'kelp_b', x, y - 0.1, z, -0.51 + (rr(j, p + 1) - 0.5) * 1.1, 0.75 + 0.75 * rr(j, p + 2), { hue: 8 });
    }
  }
  for (let p = 0; p < 150; p++) {
    const a = rr(p, 181) * TAU;
    const r = 56 + 125 * Math.sqrt(rr(p, 182));
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    for (let j = 0; j < 30; j++) {
      const q = (2.6 + 2.6 * rr(p, 183)) * Math.sqrt((j + rr(j, p)) / 30);
      const x = cx + Math.cos(j * 2.4 + p) * q;
      const z = cz + Math.sin(j * 2.4 + p) * q;
      if (onAvenue(x, z, 5) || heroes(x, z) || Math.hypot(x - AMPH[0], z - AMPH[1]) < 36 || Math.hypot(x, z) < 49) continue;
      add('seagrass', x, terrainHeight(x, z) - 0.04, z, rr(j, p + 7) * 6, (0.55 + 1.15 * rr(j, p + 8)) * (1.15 - 0.09 * q), { hue: 7 });
    }
  }

  /* ------------------------------------------------------------ the rift */
  {
    const [ax, az] = ABYSS;
    for (let k = 0; k < 13; k++) {
      const a = k * 2.4 + 0.4;
      const r = 17 + 4.6 * k * 0.75;
      const x = ax + Math.cos(a) * r;
      const z = az + Math.sin(a) * r;
      const [y, top] = foot(x, z, 0, 2, 2);
      if (y > -78 || top - y > 2.5) continue;
      const s = 0.7 + 0.5 * rr(k, 191);
      add(k % 2 ? 'smoker_a' : 'smoker_b', x, y - 0.4, z, k, s, { hue: 0.08, glow: 1.6, grow: 0.1 });
      cyl(x, y - 1, y + 9.5 * s, z, 1.7 * s);
      vents.push([x, y + 9.8 * s, z, 1.8]);
      light(x, y + 8 * s, z, 0.08, 1.3, 24);
    }
    for (let k = 0; k < 34; k++) {
      const a = k * 2.4;
      const r = 12 + 6.4 * Math.sqrt(k) * 1.5;
      const x = ax + Math.cos(a) * r;
      const z = az + Math.sin(a) * r;
      const y = terrainHeight(x, z);
      const s = 1.2 + 2.6 * rr(k, 193) ** 2;
      const hue = [0.42, 0.52, 0.72, 0.80][k % 4];
      const [y0, y1] = foot(x, z, 0, 1.2 * s, 1.2 * s);
      if (y1 - y0 > 2.6 * s) continue; // sheer rock holds no crystal
      const q = lean(x, z);
      const sink = 0.16 * s;
      add(k % 2 || q.pitch > 0.35 ? 'crystal_a' : 'crystal_b', x - Math.sin(q.yaw) * Math.sin(q.pitch) * sink, y - Math.cos(q.pitch) * sink, z - Math.cos(q.yaw) * Math.sin(q.pitch) * sink, q.yaw, s, { hue, glow: 1.3, grow: 0, pitch: q.pitch, roll: (rr(k, 194) - 0.5) * 0.3 });
      const up = Math.cos(q.pitch) * 1.8 * s;
      const out = Math.sin(q.pitch) * 1.8 * s;
      light(x + Math.sin(q.yaw) * out, y + up, z + Math.cos(q.yaw) * out, hue, 0.9 * s, 22);
    }
    for (let u = -36; u <= 36; u += 8) {
      const x = VEIN.x + VEIN.dx * u;
      const z = VEIN.z + VEIN.dz * u;
      light(x, terrainHeight(x, z) + 2.2, z, 0.125, 2.1 * (1 - Math.abs(u) / 60), 26);
    }
    const kx = -106;
    const kz = -228;
    add('skeleton', kx, foot(kx, kz, 0.5, 12, 3)[0] - 0.3, kz, 0.5, 1.15, { grow: 0.1 });
    light(kx, -90, kz, 0.72, 1.6, 26);
    for (let k = 0; k < 16; k++) {
      const x = ax + (rr(k, 195) - 0.5) * 90;
      const z = az + (rr(k, 196) - 0.5) * 60;
      const [y, top] = foot(x, z, 0, 2, 2);
      if (y > -80 || top - y > 3 || Math.hypot(x - ax, z - az) < 11) continue;
      add(['rock_a', 'rock_b', 'rock_c'][k % 3], x, y - 0.3, z, k, 1.2 + 1.6 * rr(k, 197), { grow: 0 });
    }
  }

  /* bubble columns double as air refills */
  for (const [x, z] of [[18, 62], [-60, 20], [44, -72], [98, -52], [30, 88], [92, 116], [-92, 92], [-136, 146], [-70, -30], [-108, -74], [-30, -128], [128, 14], [-54, -168]] as const) {
    const y = terrainHeight(x, z);
    vents.push([x, y, z, 1]);
    add('rock_b', x + 1.3, y - 0.3, z + 0.6, x, 0.9, { grow: 0.9 });
  }
  vents.push([ABYSS[0] + 9, terrainHeight(ABYSS[0] + 9, ABYSS[1] + 13), ABYSS[1] + 13, 1]);

  /* ------------------------------------------------------------ conduits and stelae */
  const conduits = CONDUITS.map((c) => {
    const y = terrainHeight(c.x, c.z);
    add('altar', c.x, y - 0.1, c.z, 0, 1, { hue: c.hue, glow: 0.35, grow: 0.3 });
    cyl(c.x, y - 1, y + 2.6, c.z, 2.6);
    return { id: c.id, x: c.x, y: y + 5.2, z: c.z, hue: c.hue };
  });
  const stelae = STELAE.map((s) => {
    const y = s.id === 0 ? 0.5 : terrainHeight(s.x, s.z) - 0.15;
    add('stele', s.x, y, s.z, s.yaw, 1, { hue: 0.8, glow: 1.6, grow: 0.3 });
    box(s.x, y, s.z, s.yaw, 0, 3.2, 0, 1.4, 3.2, 0.7);
    light(s.x + Math.sin(s.yaw) * 2, y + 3.4, s.z + Math.cos(s.yaw) * 2, 0.8, 0.7, 16);
    return { id: s.id, x: s.x, y: y + 3.0, z: s.z, yaw: s.yaw };
  });

  /* ------------------------------------------------------------ trials */
  const con = conduits[0];
  const mirrors = spots.map(([x, z], i) => {
    const y = terrainHeight(x, z) - 0.1;
    add('mirror_base', x, y, z, 0, 1, { hue: 0.8, grow: 0.3 });
    cyl(x, y, y + 5, z, 1.1);
    const [nx, nz] = i < 3 ? spots[i + 1] : [con.x, con.z];
    return { x, y: y + 5.6, z, yawSolved: Math.atan2(nx - x, nz - z) };
  });
  const ay = terrainHeight(AMPH[0], AMPH[1]);
  const aYaw = Math.atan2(-AMPH[0], -AMPH[1]);
  const notes = [0, 1, 2, 3, 4].map((k) => {
    const q = aYaw + PI + (k - 2) * 0.62;
    const x = AMPH[0] + Math.sin(q) * 7.4;
    const z = AMPH[1] + Math.cos(q) * 7.4;
    const hue = [0.02, 0.30, 0.46, 0.76, 0.92][k];
    add('crystal_a', x, ay + 0.1, z, k, 1.25, { hue, glow: 0.5, grow: 0 });
    cyl(x, ay, ay + 2.6, z, 0.8);
    return { x, y: ay + 1.8, z, hue };
  });
  const hoops: Trials['hoops'] = [];
  {
    const P = [[-84, 12, 96], [-92, 17, 116], [-102, 21, 134], [-122, 18, 142], [-140, 13, 132], [-142, 9, 112], [-132, 13, 94], [-112, 20, 88], [-94, 25, 98]];
    P.forEach((p, i) => {
      const a = P[Math.max(0, i - 1)];
      const b = P[Math.min(P.length - 1, i + 1)];
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      hoops.push({ x: p[0], y: p[1], z: p[2], yaw: Math.atan2(d[0], d[2]), pitch: -Math.atan2(d[1], Math.hypot(d[0], d[2])) });
    });
  }

  /* ------------------------------------------------------------ relics */
  const K: RelicKind[] = ['amphora', 'mask', 'medallion'];
  const R: [number, number, number][] = [ // x, height above ground (or absolute when > 30), z
    [0, 7.4, -11], [0, 1.6, 44], [-33, 1.4, 33], [30, 1.4, -33], [54, 14.6, 8], [-26, 2.2, 63.0], [63, 3.0, 26], [-63, 3.0, -26], [26, 3.0, -63], [85, 3.4, 85],
    [-85, 1.2, 6], [64.5, 1.2, -55.5], [57, 10.6, -91], [88, 11.4, -70], [44, 3.2, -118], [72, 7.4, 122], [57, 10.2, 131], [36, 4.0, 118], [-113, 3.0, 113], [-128, 2.0, 105],
    [-104, 9.5, 132], [-84, 1.4, -62], [-104, 1.4, -44], [-70, 1.6, -76], [-52, 9, -186], [-54, 50, -30], [124, 52.4, 8], [-66, 1.8, -252], [-100, 3.4, -230], [-88, 1.6, -262],
  ];
  const relics = R.map(([x, h, z], id) => ({ id, kind: K[id % 3], x, y: h > 30 ? h : terrainHeight(x, z) + h, z }));

  return { items, lights, vents, colliders, relics, trials: { mirrors, notes, hoops }, conduits, stelae };
}
