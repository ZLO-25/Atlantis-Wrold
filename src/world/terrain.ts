import { PI, TAU, cl, fbm2, mix, ss } from '../core/math';

export const AMPH = [57, 100] as const;
export const POS = [57, -100] as const;
export const SHIP = [-113, 113] as const;
export const ABYSS = [-78, -245] as const;

export function terrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  let h = (fbm2(x * 0.012, z * 0.012) - 0.4) * 7 * ss(50, 85, r);
  h -= 3.4 * Math.exp(-Math.pow((r - 85) / 4.5, 2));
  const a = ss(168, 225, r);
  h += a * a * (8 + 75 * Math.pow(fbm2(x * 0.008 + 5, z * 0.008 - 3), 2.4));
  h += ss(165, 185, r) * (fbm2(x * 0.05, z * 0.05) - 0.4) * 4;
  let d = Math.hypot(x - AMPH[0], z - AMPH[1]);
  h = mix(-8, h, ss(13, 36, d));
  d = Math.hypot(x - POS[0], z - POS[1]);
  h = mix(0, h, ss(22, 40, d));
  d = Math.hypot(x - SHIP[0], z - SHIP[1]);
  h += 3.2 * Math.exp(-Math.pow(d / 20, 2));

  // Orichalcum Abyssal Rift: carved strictly outside r = 176m so all inner city heights (r < 175m) are bit-for-bit preserved
  if (r > 176) {
    const rMask = ss(176, 208, r) * (1 - ss(315, 355, r));
    const ang = Math.atan2(z, x);
    const rArc = 250 + 18 * Math.sin(ang * 3 + 0.7);
    const dAng = Math.abs((((ang - -1.88 + PI * 3) % TAU) + TAU) % TAU - PI);
    const arcMask = 1 - ss(0.32, 0.72, dAng);
    const radWidthMask = Math.exp(-Math.pow((r - rArc) / 42, 2));
    const trenchFactor = rMask * arcMask * radWidthMask;
    if (trenchFactor > 0) {
      const floorNoise = -95 + 3.5 * (fbm2(x * 0.04, z * 0.04) - 0.5);
      h = mix(h, floorNoise, cl(trenchFactor * 1.15, 0, 1));
    }
    const dAbyss = Math.hypot(x - ABYSS[0], z - ABYSS[1]);
    if (dAbyss < 24) {
      h = mix(-95, h, ss(11, 24, dAbyss));
    }
  }

  return h;
}
