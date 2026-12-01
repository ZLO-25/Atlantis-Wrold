export const PI = Math.PI;
export const TAU = PI * 2;

export type Vec3 = [number, number, number];
export type Mat3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];
export type Mat3x4 = [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
];

export const cl = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);

export const ss = (a: number, b: number, x: number): number => {
  const t = cl((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export function fh(a: number, b: number, c: number): number {
  let h =
    Math.imul(a | 0, 374761393) +
    Math.imul(b | 0, 668265263) +
    Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const rr = (i: number, k: number): number => fh(i, k, 77);

export function vn3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fy = y - iy;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const h = (a: number, b: number, c: number): number => fh(ix + a, iy + b, iz + c + 91);
  return mix(
    mix(mix(h(0, 0, 0), h(1, 0, 0), fx), mix(h(0, 1, 0), h(1, 1, 0), fx), fy),
    mix(mix(h(0, 0, 1), h(1, 0, 1), fx), mix(h(0, 1, 1), h(1, 1, 1), fx), fy),
    fz,
  );
}

export function fbm2(x: number, z: number): number {
  let s = 0;
  let a = 0.5;
  let cx = x;
  let cz = z;
  for (let i = 0; i < 5; i++) {
    s += a * vn3(cx, 0, cz);
    cx = cx * 2.02 + 17.3;
    cz = cz * 2.02 + 9.1;
    a *= 0.5;
  }
  return s;
}

export function m3(a: readonly number[], b: readonly number[]): Mat3 {
  const o: number[] = [];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]);
    }
  }
  return o as Mat3;
}

export function mk(
  x: number,
  y: number,
  z: number,
  yaw = 0,
  pitch = 0,
  roll = 0,
  sx = 1,
  sy = sx,
  sz = sx,
): Mat3x4 {
  const c1 = Math.cos(yaw);
  const s1 = Math.sin(yaw);
  const c2 = Math.cos(pitch);
  const s2 = Math.sin(pitch);
  const c3 = Math.cos(roll);
  const s3 = Math.sin(roll);
  const Ry: Mat3 = [c1, 0, s1, 0, 1, 0, -s1, 0, c1];
  const Rx: Mat3 = [1, 0, 0, 0, c2, -s2, 0, s2, c2];
  const Rz: Mat3 = [c3, -s3, 0, s3, c3, 0, 0, 0, 1];
  const R = m3(m3(Ry, Rx), Rz);
  return [
    R[0] * sx, R[1] * sy, R[2] * sz, x,
    R[3] * sx, R[4] * sy, R[5] * sz, y,
    R[6] * sx, R[7] * sy, R[8] * sz, z,
  ];
}

export function crossv(a: readonly number[], b: readonly number[]): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function nrmz(a: readonly number[]): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

const CRYSTAL_STOPS: ReadonlyArray<Vec3> = [
  [1, 0.72, 0.2],
  [1, 0.4, 0.18],
  [1, 0.12, 0.6],
  [0.55, 0.22, 1],
  [0.18, 0.45, 1],
  [0.1, 0.85, 1],
  [0.2, 1, 0.65],
  [1, 0.72, 0.2],
];

export function hc(h: number): Vec3 {
  const x = (((h % 1) + 1) % 1) * 7;
  const i = Math.floor(x);
  const f = x - i;
  const a = CRYSTAL_STOPS[i];
  const b = CRYSTAL_STOPS[Math.min(i + 1, 7)];
  return [mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f)];
}

export function cromPoints(
  pts: ReadonlyArray<readonly [number, number, number]>,
  t: number,
  segmentSec = 5,
): Vec3 {
  const n = pts.length;
  if (n === 0) return [0, 0, 0];
  if (n === 1) return [pts[0][0], pts[0][1], pts[0][2]];
  const maxSeg = n - 2;
  let s = Math.floor(t / segmentSec);
  if (s > maxSeg) s = maxSeg;
  if (s < 0) s = 0;
  const u = cl(t / segmentSec - s, 0, 1);
  const u2 = u * u;
  const u3 = u2 * u;
  const p0 = pts[Math.max(s - 1, 0)];
  const p1 = pts[s];
  const p2 = pts[Math.min(s + 1, n - 1)];
  const p3 = pts[Math.min(s + 2, n - 1)];
  return [
    0.5 *
      (2 * p1[0] +
        (-p0[0] + p2[0]) * u +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3),
    0.5 *
      (2 * p1[1] +
        (-p0[1] + p2[1]) * u +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3),
    0.5 *
      (2 * p1[2] +
        (-p0[2] + p2[2]) * u +
        (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * u2 +
        (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * u3),
  ];
}

const FRUSTUM_SIGNS = [1, 0, -1, 0, 1, 1, -1, 1, -1, 2] as const;

export function computeFrustumPlanes(vpCols: Float32Array, out: Float32Array): void {
  for (let p = 0; p < 5; p++) {
    const s = FRUSTUM_SIGNS[p * 2];
    const r = FRUSTUM_SIGNS[p * 2 + 1];
    const o = p * 4;
    for (let c = 0; c < 4; c++) {
      out[o + c] = vpCols[c * 4 + 3] + s * vpCols[c * 4 + r];
    }
    if (p === 4) {
      for (let c = 0; c < 4; c++) {
        out[o + c] = vpCols[c * 4 + 3] - vpCols[c * 4 + 2];
      }
    }
    const l = Math.hypot(out[o], out[o + 1], out[o + 2]) || 1;
    out[o] /= l;
    out[o + 1] /= l;
    out[o + 2] /= l;
    out[o + 3] /= l;
  }
}
