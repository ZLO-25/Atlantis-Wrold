/** Heavy one-off fields baked off the main thread: seabed texture and the light held in the water. */
import { DataUtils } from 'three/src/extras/DataUtils.js';
import type { GlowLight, Layout } from './layout';
import { buildLayout } from './layout';
import { terrainHeight } from './terrain';

export const GROUND_SIZE = 840;
export const GROUND_RES = 1024;

export interface GlowBox {
  min: [number, number, number];
  size: [number, number, number];
}
export const GLOW_RES = { x: 100, z: 100, city: 30, rift: 18 } as const;
export const CITY_BOX: GlowBox = { min: [-186, -14, -186], size: [372, 86, 372] };
export const RIFT_BOX: GlowBox = { min: [-160, -104, -330], size: [164, 86, 164] };

export interface WorldBundle {
  layout: Layout;
  /** Half floats: height, normal x, normal z, hollow shading. */
  ground: Uint16Array;
  /** Half floats, RGBA, x fastest, then y (city slices, rift slices), then z. */
  glow: Uint16Array;
}

export function bakeGround(n: number): Uint16Array {
  const h = new Float32Array(n * n);
  const step = GROUND_SIZE / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = terrainHeight((i + 0.5) * step - GROUND_SIZE / 2, (j + 0.5) * step - GROUND_SIZE / 2);
  const out = new Uint16Array(n * n * 4);
  const at = (i: number, j: number): number => h[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * step);
      const dz = (at(i, j + 1) - at(i, j - 1)) / (2 * step);
      const l = Math.hypot(dx, 1, dz);
      const c = at(i, j);
      let hollow = 0;
      for (const r of [4, 10]) hollow += Math.max(0, (at(i + r, j) + at(i - r, j) + at(i, j + r) + at(i, j - r)) / 4 - c) / (r * step);
      const o = (j * n + i) * 4;
      out[o] = DataUtils.toHalfFloat(c);
      out[o + 1] = DataUtils.toHalfFloat(-dx / l);
      out[o + 2] = DataUtils.toHalfFloat(-dz / l);
      out[o + 3] = DataUtils.toHalfFloat(1 - Math.min(0.55, hollow * 0.9));
    }
  }
  return out;
}

/** Sum of every static light at the centre of each cell, with water already taking its share. */
export function bakeGlow(lights: ReadonlyArray<GlowLight>): Uint16Array {
  const { x: nx, z: nz, city, rift } = GLOW_RES;
  const ny = city + rift;
  const acc = new Float32Array(nx * ny * nz * 3);
  const splat = (box: GlowBox, y0: number, n: number): void => {
    const cx = box.size[0] / nx;
    const cy = box.size[1] / n;
    const cz = box.size[2] / nz;
    for (const l of lights) {
      const lo = (v: number, k: number, c: number): number => Math.max(0, Math.floor((v - l.r - box.min[k]) / c));
      const hi = (v: number, k: number, c: number, m: number): number => Math.min(m - 1, Math.ceil((v + l.r - box.min[k]) / c));
      const r4 = l.r ** 4;
      for (let k = lo(l.z, 2, cz); k <= hi(l.z, 2, cz, nz); k++) {
        const dz = box.min[2] + (k + 0.5) * cz - l.z;
        for (let j = lo(l.y, 1, cy); j <= hi(l.y, 1, cy, n); j++) {
          const dy = box.min[1] + (j + 0.5) * cy - l.y;
          for (let i = lo(l.x, 0, cx); i <= hi(l.x, 0, cx, nx); i++) {
            const dx = box.min[0] + (i + 0.5) * cx - l.x;
            const d2 = dx * dx + dy * dy + dz * dz;
            const a = 1 - (d2 * d2) / r4;
            if (a <= 0) continue;
            const d = Math.sqrt(d2);
            const e = (a * a) / (1 + d2 * 0.045);
            const o = ((k * ny + y0 + j) * nx + i) * 3;
            acc[o] += l.c[0] * e * Math.exp(-0.024 * d);
            acc[o + 1] += l.c[1] * e * Math.exp(-0.009 * d);
            acc[o + 2] += l.c[2] * e * Math.exp(-0.006 * d);
          }
        }
      }
    }
  };
  splat(CITY_BOX, 0, city);
  splat(RIFT_BOX, city, rift);
  const out = new Uint16Array(nx * ny * nz * 4);
  const one = DataUtils.toHalfFloat(1);
  for (let i = 0; i < nx * ny * nz; i++) {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = DataUtils.toHalfFloat(Math.min(60, acc[i * 3 + c]));
    out[i * 4 + 3] = one;
  }
  return out;
}

export function bakeWorld(): WorldBundle {
  const layout = buildLayout();
  return { layout, ground: bakeGround(GROUND_RES), glow: bakeGlow(layout.lights) };
}
