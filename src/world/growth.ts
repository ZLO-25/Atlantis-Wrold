/** What settles on rock and ruin: corals, sponges, fans and barnacles, rooted at points measured on the real surfaces. */
import { rr } from '../core/math';
import raw from './anchors.json';
import type { Item } from './layout';

const ANCHORS = raw as unknown as Record<string, number[]>;

export interface Habit {
  /** Radius at scale 1, and how the colony leans: 1 follows the surface, 0 always grows straight up. */
  r: number;
  follow: number;
  hues: readonly number[];
  sink: number;
}
export const HABIT: Readonly<Record<string, Habit>> = {
  coral_stag: { r: 0.95, follow: 0.45, hues: [0, 0, 2, 5, 9, 0, 2], sink: 0.05 },
  coral_antler: { r: 0.9, follow: 0.4, hues: [0, 5, 3, 2, 9], sink: 0.05 },
  coral_table: { r: 1.45, follow: 0.12, hues: [0, 9, 3, 0], sink: 0.1 },
  coral_bush: { r: 0.46, follow: 0.75, hues: [1, 0, 3, 1, 5], sink: 0.16 },
  coral_massive: { r: 1.0, follow: 0.6, hues: [3, 5, 0, 3], sink: 0.2 },
  coral_brain: { r: 1.0, follow: 0.9, hues: [3, 0, 5], sink: 0.3 },
  coral_soft: { r: 0.62, follow: 0.5, hues: [1, 0, 5, 3], sink: 0.16 },
  coral_plate: { r: 0.9, follow: 0.28, hues: [0, 3, 5, 0], sink: 0.28 },
  coral_fan: { r: 1.15, follow: 0.35, hues: [6, 2, 4, 1, 2], sink: 0.03 },
  coral_tube: { r: 0.5, follow: 0.45, hues: [5, 2, 4, 1], sink: 0.05 },
  sponge_barrel: { r: 0.72, follow: 0.25, hues: [10, 2, 0, 10], sink: 0.1 },
  barnacles: { r: 0.44, follow: 1, hues: [11], sink: 0.02 },
  fronds: { r: 0.22, follow: 0.7, hues: [13, 13, 12], sink: 0.01 },
  feather: { r: 0.3, follow: 0.6, hues: [6, 5, 10, 4], sink: 0.02 },
};

type Mix = ReadonlyArray<readonly [string, number]>;
const TOP: Mix = [['coral_stag', 20], ['coral_antler', 9], ['coral_table', 10], ['coral_bush', 17], ['coral_massive', 8], ['coral_brain', 7], ['coral_soft', 11], ['coral_plate', 6], ['fronds', 8], ['feather', 4]];
const SIDE: Mix = [['coral_plate', 20], ['coral_fan', 12], ['coral_bush', 14], ['coral_soft', 14], ['coral_tube', 9], ['barnacles', 9], ['feather', 9], ['fronds', 9], ['coral_brain', 4]];
const UNDER: Mix = [['coral_soft', 30], ['coral_tube', 15], ['barnacles', 30], ['coral_bush', 10]];
const RUIN_TOP: Mix = [['coral_bush', 20], ['coral_stag', 12], ['fronds', 26], ['barnacles', 14], ['coral_soft', 9], ['coral_plate', 8], ['coral_brain', 5], ['coral_table', 4], ['feather', 4]];
const RUIN_SIDE: Mix = [['barnacles', 44], ['fronds', 10], ['coral_bush', 17], ['coral_fan', 8], ['coral_plate', 7], ['coral_tube', 5], ['coral_soft', 5], ['feather', 4]];
const FACE: Mix = [['barnacles', 84], ['fronds', 16]];

const pick = (m: Mix, u: number): string => {
  let t = u * m.reduce((s, e) => s + e[1], 0);
  for (const [k, w] of m) if ((t -= w) <= 0) return k;
  return m[0][0];
};

type V = [number, number, number];

/** Euler angles (YXZ) that stand a thing along `up`, turned by `spin`. */
export function stand(up: V, spin: number): { yaw: number; pitch: number; roll: number } {
  const l = Math.hypot(...up) || 1;
  const [x, y, z] = up.map((v) => v / l);
  // any vector across the axis will do as the first side
  let a: V = Math.abs(y) < 0.9 ? [z, 0, -x] : [y, -x, 0];
  const al = Math.hypot(...a) || 1;
  a = a.map((v) => v / al) as V;
  const b: V = [a[1] * z - a[2] * y, a[2] * x - a[0] * z, a[0] * y - a[1] * x];
  const c = Math.cos(spin);
  const s = Math.sin(spin);
  const ex: V = [0, 1, 2].map((i) => a[i] * c + b[i] * s) as V;
  const ez: V = [ex[1] * z - ex[2] * y, ex[2] * x - ex[0] * z, ex[0] * y - ex[1] * x];
  return { pitch: Math.asin(Math.max(-1, Math.min(1, -ez[1]))), yaw: Math.atan2(ez[0], ez[2]), roll: Math.atan2(ex[1], y) };
}

export interface Settling {
  /** Share of the anchors that carry life, 0..1. */
  share: number;
  /** Radius of the smallest and the largest colony, metres. */
  size: readonly [number, number];
  ruin?: boolean;
  /** Only scabs and weed: a carved face must stay readable. */
  shy?: boolean;
  /** Return false to keep a spot bare. */
  clear?: (x: number, y: number, z: number, r: number) => boolean;
}

/** Cover one placed thing. Big colonies claim their ground first, small ones fill what is left. */
export function settle(it: Item, o: Settling, add: (asset: string, x: number, y: number, z: number, yaw: number, s: number, q: Partial<Item>) => void): number {
  const A = ANCHORS[it.asset];
  if (!A) return 0;
  const cy = Math.cos(it.yaw);
  const sy = Math.sin(it.yaw);
  const cx = Math.cos(it.pitch);
  const sx = Math.sin(it.pitch);
  const cz = Math.cos(it.roll);
  const sz = Math.sin(it.roll);
  const turn = (p: V): V => {
    const x = p[0] * cz - p[1] * sz;
    const y0 = p[0] * sz + p[1] * cz;
    const y = y0 * cx - p[2] * sx;
    const z = y0 * sx + p[2] * cx;
    return [x * cy + z * sy, y, -x * sy + z * cy];
  };
  const key = Math.round(it.x * 7 + it.z * 13 + it.yaw * 100);
  const n = A.length / 7;
  const taken: [number, number, number, number][] = [];
  let made = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < n; j++) {
      const u = rr(key + j, 301 + pass);
      if (u > o.share * (pass ? 1 : 0.42)) continue;
      const k = j * 7;
      const p = turn([A[k] / 50 * it.s, A[k + 1] / 50 * it.s, A[k + 2] / 50 * it.s]);
      const nn = turn([A[k + 3], A[k + 4], A[k + 5]]);
      const nl = Math.hypot(...nn) || 1;
      const ny = nn[1] / nl;
      const sky = A[k + 6] / 9;
      const x = it.x + p[0];
      const y = it.y + p[1];
      const z = it.z + p[2];
      const lit = ny > 0.4;
      if (rr(key + j, 303) > 0.25 + sky * 1.1) continue;
      // life comes in patches: one stretch is overgrown, the next stays bare
      if (o.ruin) {
        const q = Math.sin(x * 0.9 + 1.3 * Math.sin(y * 0.7 + z * 0.5)) + Math.sin(z * 1.1 + 1.7 * Math.sin(y * 0.6 - x * 0.4)) + 0.8 * Math.sin(y * 1.3 + x * 0.3);
        if (u > o.share * (pass ? 1 : 0.42) * Math.max(0, 0.15 + 0.75 * q)) continue;
      }
      const mix = o.shy ? FACE : ny < -0.35 ? UNDER : o.ruin ? (lit ? RUIN_TOP : RUIN_SIDE) : lit ? TOP : SIDE;
      const kind = pick(mix, rr(key + j, 304 + pass * 7));
      const h = HABIT[kind];
      const t = rr(key + j, 305 + pass * 7);
      let R = pass ? o.size[0] * (0.75 + 0.9 * t) : o.size[0] + (o.size[1] - o.size[0]) * (0.35 + 0.65 * t);
      if (kind === 'fronds' || kind === 'feather') R = Math.min(R, 0.34);
      if (kind === 'barnacles') R = Math.min(R, 0.6);
      if (kind === 'coral_table' || kind === 'coral_fan') R *= 1.25;
      if (taken.some((q) => Math.hypot(q[0] - x, q[1] - y, q[2] - z) < (q[3] + R) * 0.66)) continue;
      if (o.clear && !o.clear(x, y, z, R)) continue;
      taken.push([x, y, z, R]);
      const f = h.follow;
      const s = R / h.r;
      const e = stand([(nn[0] / nl) * f, ny * f + (1 - f), (nn[2] / nl) * f], rr(key + j, 306) * 6.283);
      add(kind, x - (nn[0] / nl) * h.sink * s, y - ny * h.sink * s, z - (nn[2] / nl) * h.sink * s, e.yaw, s, { pitch: e.pitch, roll: e.roll, hue: h.hues[Math.floor(rr(key + j, 307) * h.hues.length)], glow: 0.4 });
      made++;
    }
  }
  return made;
}
