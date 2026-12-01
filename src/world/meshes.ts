import {
  type Mat3x4,
  PI,
  TAU,
  type Vec3,
  cl,
  crossv,
  fh,
  mix,
  mk,
  nrmz,
  ss,
  vn3,
} from '../core/math';
import { terrainHeight } from './terrain';

export interface MeshDef {
  fi: number;
  n: number;
  r: number;
  bb: [number, number, number, number, number, number];
}

export interface BuiltMeshes {
  vb: number[];
  ib: number[];
  meshes: Record<string, MeshDef>;
}

type Quad4 = [number, number, number, number];

interface SurfOpts {
  flip?: boolean;
  ref?: Vec3;
  inv?: boolean;
  flat?: boolean;
  q?: (u: number, v: number, i: number, j: number) => Quad4;
}

interface LatheOpts {
  gold?: boolean | number;
  H?: number;
  sm?: boolean | number;
  sub?: number;
  nv?: number;
  flat?: boolean | number;
  rf?: (t: number, y: number) => number;
}

interface EllOpts {
  gold?: boolean | number;
  nz?: number;
  ns?: number;
  qx?: number;
}

export function buildMeshes(): BuiltMeshes {
  const vb: number[] = [];
  const ib: number[] = [];
  const meshes: Record<string, MeshDef> = {};

  let T: Mat3x4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  let MR = 0;
  let BB: [number, number, number, number, number, number] = [
    1e9, 1e9, 1e9, -1e9, -1e9, -1e9,
  ];
  let mStart = 0;

  const idT = (): void => {
    T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  };

  const setT = (
    x: number,
    y: number,
    z: number,
    yaw = 0,
    pitch = 0,
    roll = 0,
    sx = 1,
    sy = sx,
    sz = sx,
  ): void => {
    T = mk(x, y, z, yaw, pitch, roll, sx, sy, sz);
  };

  const addV = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    q: readonly number[],
  ): number => {
    const t = T;
    const X = t[0] * x + t[1] * y + t[2] * z + t[3];
    const Y = t[4] * x + t[5] * y + t[6] * z + t[7];
    const Z = t[8] * x + t[9] * y + t[10] * z + t[11];
    const NX = t[0] * nx + t[1] * ny + t[2] * nz;
    const NY = t[4] * nx + t[5] * ny + t[6] * nz;
    const NZ = t[8] * nx + t[9] * ny + t[10] * nz;
    const l = Math.hypot(NX, NY, NZ) || 1;
    vb.push(X, Y, Z, NX / l, NY / l, NZ / l, q[0], q[1], q[2], q[3]);
    const r = Math.hypot(X, Y, Z);
    if (r > MR) MR = r;
    if (X < BB[0]) BB[0] = X;
    if (Y < BB[1]) BB[1] = Y;
    if (Z < BB[2]) BB[2] = Z;
    if (X > BB[3]) BB[3] = X;
    if (Y > BB[4]) BB[4] = Y;
    if (Z > BB[5]) BB[5] = Z;
    return vb.length / 10 - 1;
  };

  const beginMesh = (): void => {
    idT();
    MR = 0;
    BB = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    mStart = ib.length;
  };

  const endMesh = (): MeshDef => {
    idT();
    return { fi: mStart, n: ib.length - mStart, r: MR, bb: BB };
  };

  const surf = (
    nu: number,
    nv: number,
    f: (u: number, v: number) => Vec3,
    o: SurfOpts = {},
  ): void => {
    const w = nu + 1;
    const P: Vec3[] = [];
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        P.push(f(i / nu, j / nv));
      }
    }
    const nrm = (u: number, v: number): Vec3 => {
      const cu = cl(u, 0.002, 0.998);
      const cv = cl(v, 0.002, 0.998);
      const e = 1e-3;
      const a = f(cu + e, cv);
      const b = f(cu - e, cv);
      const c = f(cu, cv + e);
      const d = f(cu, cv - e);
      return crossv(
        [c[0] - d[0], c[1] - d[1], c[2] - d[2]],
        [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
      );
    };
    let flip = Boolean(o.flip);
    if (o.ref) {
      const m = f(0.5, 0.5);
      const n = nrm(0.5, 0.5);
      flip =
        n[0] * (m[0] - o.ref[0]) +
          n[1] * (m[1] - o.ref[1]) +
          n[2] * (m[2] - o.ref[2]) <
        0;
      if (o.inv) flip = !flip;
    }
    const qf = o.q || ((_u: number, v: number, i: number, j: number): Quad4 => [v, 1, fh(i, j, 7), 0]);
    const s = flip ? -1 : 1;
    if (o.flat) {
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
          const a = P[j * w + i];
          const b = P[j * w + i + 1];
          const c = P[(j + 1) * w + i];
          const d = P[(j + 1) * w + i + 1];
          let n = nrmz(
            crossv(
              [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
              [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
            ),
          );
          if (Math.hypot(n[0], n[1], n[2]) < 0.5) {
            const cn = crossv(
              [c[0] - d[0], c[1] - d[1], c[2] - d[2]],
              [b[0] - d[0], b[1] - d[1], b[2] - d[2]],
            );
            n = nrmz([-cn[0], -cn[1], -cn[2]]);
          }
          const hq = fh(i, j, 3);
          const q = (u: number, v: number): Quad4 => {
            const r = qf(u, v, i, j);
            return [r[0], r[1], hq, r[3]];
          };
          const ia = addV(a[0], a[1], a[2], s * n[0], s * n[1], s * n[2], q(i / nu, j / nv));
          const ib_ = addV(
            b[0],
            b[1],
            b[2],
            s * n[0],
            s * n[1],
            s * n[2],
            q((i + 1) / nu, j / nv),
          );
          const ic = addV(
            c[0],
            c[1],
            c[2],
            s * n[0],
            s * n[1],
            s * n[2],
            q(i / nu, (j + 1) / nv),
          );
          const id = addV(
            d[0],
            d[1],
            d[2],
            s * n[0],
            s * n[1],
            s * n[2],
            q((i + 1) / nu, (j + 1) / nv),
          );
          if (!flip) {
            ib.push(ia, ic, ib_, ib_, ic, id);
          } else {
            ib.push(ia, ib_, ic, ib_, id, ic);
          }
        }
      }
      return;
    }
    const base = vb.length / 10;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const p = P[j * w + i];
        const n = nrmz(nrm(i / nu, j / nv));
        addV(p[0], p[1], p[2], s * n[0], s * n[1], s * n[2], qf(i / nu, j / nv, i, j));
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = base + j * w + i;
        const b = a + 1;
        const c = a + w;
        const d = c + 1;
        if (!flip) {
          ib.push(a, c, b, b, c, d);
        } else {
          ib.push(a, b, c, b, d, c);
        }
      }
    }
  };

  const lathe = (
    prof: ReadonlyArray<readonly [number, number]>,
    seg: number,
    o: LatheOpts = {},
  ): void => {
    const g = o.gold ? 1 : 0;
    const H = o.H || 1;
    const F =
      (a: readonly [number, number], b: readonly [number, number]) =>
      (u: number, v: number): Vec3 => {
        const t = u * TAU;
        const r = a[0] + (b[0] - a[0]) * v;
        const y = a[1] + (b[1] - a[1]) * v;
        const m = o.rf ? o.rf(t, y) : 1;
        return [r * m * Math.cos(t), y, r * m * Math.sin(t)];
      };
    if (o.sm) {
      const n = prof.length - 1;
      const sub = o.sub || 2;
      surf(
        seg,
        n * sub,
        (u, v) => {
          const x = v * n;
          const k = Math.min(Math.floor(x), n - 1);
          const f = x - k;
          const a = prof[k];
          const b = prof[k + 1];
          const t = u * TAU;
          const r = mix(a[0], b[0], f);
          const y = mix(a[1], b[1], f);
          const m = o.rf ? o.rf(t, y) : 1;
          return [r * m * Math.cos(t), y, r * m * Math.sin(t)];
        },
        {
          ref: [0, prof[n >> 1][1], 0],
          flat: Boolean(o.flat),
          q: (u, v) => [mix(prof[0][1], prof[n][1], v) / H, 1, fh(seg, (u * seg) | 0, 3), g],
        },
      );
      return;
    }
    for (let k = 0; k + 1 < prof.length; k++) {
      const a = prof[k];
      const b = prof[k + 1];
      if (a[0] < 1e-6 && b[0] < 1e-6) continue;
      surf(seg, o.nv || 1, F(a, b), {
        ref: [0, (a[1] + b[1]) / 2, 0],
        flat: Boolean(o.flat),
        q: (_u, v, i) => [mix(a[1], b[1], v) / H, 1, fh(k, i, 3), g],
      });
    }
  };

  const boxAt = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    gold: boolean | number,
    qyOverride?: number,
  ): void => {
    const g = gold ? 1 : 0;
    for (let a = 0; a < 3; a++) {
      for (let sg = -1; sg <= 1; sg += 2) {
        const ua = (a + 1) % 3;
        const va = (a + 2) % 3;
        const pt = (u: number, v: number): Vec3 => {
          const p: [number, number, number] = [0, 0, 0];
          p[a] = sg * 0.5;
          p[ua] = u - 0.5;
          p[va] = v - 0.5;
          return [cx + p[0] * sx, cy + p[1] * sy, cz + p[2] * sz];
        };
        const n: Vec3 = [0, 0, 0];
        n[a] = sg;
        const ord: ReadonlyArray<readonly [number, number]> =
          sg > 0
            ? [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
              ]
            : [
                [0, 0],
                [0, 1],
                [1, 1],
                [1, 0],
              ];
        const ids = ord.map((c) => {
          const p = pt(c[0], c[1]);
          return addV(p[0], p[1], p[2], n[0], n[1], n[2], [
            cl((p[1] - cy) / sy + 0.5, 0, 1),
            qyOverride ?? 1,
            fh(a, sg, 1),
            g,
          ]);
        });
        ib.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
      }
    }
  };

  const tube = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    r0: number,
    r1: number,
    seg: number,
    rings: number,
    q0: number,
    q1: number,
    gold: boolean | number = 0,
  ): void => {
    const d: Vec3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const dn = nrmz(d);
    const u = nrmz(crossv(dn, Math.abs(dn[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const w = crossv(dn, u);
    const g = gold ? 1 : 0;
    surf(
      seg,
      rings,
      (uu, v) => {
        const t = uu * TAU;
        const r = r0 + (r1 - r0) * v;
        const c = Math.cos(t) * r;
        const s = Math.sin(t) * r;
        return [
          p0[0] + d[0] * v + u[0] * c + w[0] * s,
          p0[1] + d[1] * v + u[1] * c + w[1] * s,
          p0[2] + d[2] * v + u[2] * c + w[2] * s,
        ];
      },
      {
        ref: [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2],
        q: (_uu, v, i, j) => [mix(q0, q1, v), 1, fh(i, j, 5), g],
      },
    );
  };

  const ell = (
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    seg: number,
    rings: number,
    o: EllOpts = {},
  ): void => {
    const g = o.gold ? 1 : 0;
    const nz = o.nz || 0;
    const ns = o.ns || 3;
    surf(
      seg,
      rings,
      (u, v) => {
        const t = u * TAU;
        const p = v * PI;
        const x = Math.sin(p) * Math.cos(t);
        const y = Math.cos(p);
        const z = Math.sin(p) * Math.sin(t);
        const k = 1 + nz * (vn3(x * ns + cx, y * ns + cy, z * ns + cz) - 0.5);
        return [cx + rx * x * k, cy + ry * y * k, cz + rz * z * k];
      },
      {
        ref: [cx, cy, cz],
        q: (u, v) => [
          o.qx !== undefined ? o.qx : v,
          1,
          fh((u * seg) | 0, (v * rings) | 0, 9),
          g,
        ],
      },
    );
  };

  const ringSec = (
    ri: number,
    ro: number,
    a0: number,
    a1: number,
    d: number,
    seg: number,
    cy: number,
    gold: boolean | number,
  ): void => {
    const g = gold ? 1 : 0;
    const arc =
      (r: number, z: number) =>
      (u: number, v: number): Vec3 => {
        const a = mix(a0, a1, u);
        return [r * Math.cos(a), cy + r * Math.sin(a), z + (v - 0.5) * d];
      };
    surf(seg, 1, arc(ri, 0), { ref: [0, cy, 0], inv: true, q: () => [0.3, 1, 0.5, g] });
    surf(seg, 1, arc(ro, 0), { ref: [0, cy, 0], q: () => [0.7, 1, 0.5, g] });
    for (const z of [-d / 2, d / 2]) {
      surf(
        seg,
        1,
        (u, v) => {
          const a = mix(a0, a1, u);
          const r = mix(ri, ro, v);
          return [r * Math.cos(a), cy + r * Math.sin(a), z];
        },
        { ref: [0, cy, 0], q: () => [0.5, 1, 0.5, g] },
      );
    }
  };

  const bar = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    w: number,
    gold: boolean | number,
  ): void => {
    tube(p0, p1, w, w, 4, 1, 0, 1, gold);
  };

  const def = (name: string, fn: () => void): void => {
    beginMesh();
    fn();
    meshes[name] = endMesh();
  };

  // ===== Original 41 Procedural Meshes =====
  def('box', () => boxAt(0, 0.5, 0, 1, 1, 1, 0));
  def('cyl', () => lathe([[0, 0], [1, 0], [1, 1], [0, 1]], 64, {}));
  def('cylG', () => lathe([[0, 0], [1, 0], [1, 1], [0, 1]], 64, { gold: 1 }));
  def('sph', () => ell(0, 0, 0, 1, 1, 1, 40, 24));
  def('dome', () => {
    const p: [number, number][] = [];
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * (PI / 2);
      p.push([Math.cos(a), Math.sin(a) * 0.55]);
    }
    lathe(p, 48, { sm: 1, sub: 1, gold: 1, H: 0.55 });
  });
  def('spire', () => {
    lathe([[1.4, 0], [1.1, 0.2], [0.8, 0.7], [0.55, 0.97], [0, 1]], 6, {
      flat: 1,
      gold: 1,
      rf: (t) => 1 + 0.12 * Math.sin(t * 3),
    });
  });
  def('torus', () =>
    surf(
      40,
      10,
      (u, v) => {
        const a = u * TAU;
        const b = v * TAU;
        return [
          (1 + 0.04 * Math.cos(b)) * Math.cos(a),
          0.04 * Math.sin(b),
          (1 + 0.04 * Math.cos(b)) * Math.sin(a),
        ];
      },
      { q: () => [0.5, 1, 0.5, 1] },
    ),
  );

  // Column
  const colBase = (): void => {
    boxAt(0, 0.15, 0, 2.9, 0.3, 2.9, 1);
    lathe([[1.4, 0.3], [1.32, 0.44], [1.1, 0.55], [1.0, 0.6]], 32, { gold: 1, H: 12 });
  };
  def('col', () => {
    colBase();
    const pr: [number, number][] = [[1, 0.6], [1.02, 3], [0.98, 6], [0.92, 9], [0.86, 10.8]];
    lathe(pr, 32, { sm: 1, sub: 2, H: 12, rf: (t) => 1 - 0.05 * Math.abs(Math.sin(t * 4)) });
    lathe([[0.86, 10.8], [0.82, 11], [1.0, 11.12], [1.28, 11.45]], 32, { gold: 1, H: 12 });
    boxAt(0, 11.75, 0, 3.0, 0.5, 3.0, 1);
  });
  def('colB', () => {
    colBase();
    const top = (t: number): number => 6.4 + 1.6 * vn3(t * 1.7, 3, 3) + 0.6 * Math.sin(t * 5);
    surf(
      32,
      6,
      (u, v) => {
        const t = u * TAU;
        const y = 0.6 + v * (top(t) - 0.6);
        const r = 1.03 - 0.1 * v;
        return [
          r * (1 - 0.05 * Math.abs(Math.sin(t * 4))) * Math.cos(t),
          y,
          r * (1 - 0.05 * Math.abs(Math.sin(t * 4))) * Math.sin(t),
        ];
      },
      { ref: [0, 3, 0], q: (u, v) => [v * 0.5, 1, fh((u * 32) | 0, 2, 2), 0] },
    );
    surf(
      32,
      2,
      (u, v) => {
        const t = u * TAU;
        const r = 0.93 * v;
        return [r * Math.cos(t), top(t) - 0.05, r * Math.sin(t)];
      },
      { flip: false, ref: [0, 0, 0], q: () => [0.9, 0, 0.5, 0] },
    );
  });
  def('drum', () => {
    lathe([[0.95, 0], [0.95, 1.4], [0, 1.4]], 24, {
      sm: 0,
      rf: (t) => 1 - 0.05 * Math.abs(Math.sin(t * 4)),
    });
  });

  // Arches
  const arch = (ri: number, tk: number, d: number, h0: number): void => {
    const ro = ri + tk;
    for (const sg of [-1, 1]) {
      boxAt(sg * (ri + tk / 2), (h0 + ro) / 2, 0, tk, h0 + ro, d, 0);
    }
    ringSec(ri, ro, 0, PI, d, 24, h0, 0);
    boxAt(0, h0 + ro + 0.3, 0, tk * 1.2, 1.0, d + 0.6, 1);
    boxAt(0, h0 + ro + 0.5, 0, 2 * ro + 0.8, 0.5, d + 0.8, 1);
    for (const sg of [-1, 1]) {
      boxAt(sg * (ri + tk / 2), 0.4, 0, tk + 0.8, 0.8, d + 0.8, 1);
    }
  };
  def('arch1', () => arch(5.2, 2.4, 3.4, 8));
  def('arch2', () => arch(10, 5, 7, 16));
  def('gable', () => {
    const q = (y: number): Quad4 => [y, 1, 0.5, 1];
    const tri = (sg: number): void => {
      const a = addV(-0.5, 0, sg * 0.5, 0, 0, sg, q(0));
      const b = addV(0.5, 0, sg * 0.5, 0, 0, sg, q(0));
      const c = addV(0, 1, sg * 0.5, 0, 0, sg, q(1));
      if (sg > 0) ib.push(a, b, c);
      else ib.push(a, c, b);
    };
    tri(1);
    tri(-1);
    for (const sg of [-1, 1]) {
      const n = nrmz([sg * 1, 0.5, 0]);
      const a = addV(0, 1, -0.5, n[0], n[1], n[2], q(1));
      const b = addV(0, 1, 0.5, n[0], n[1], n[2], q(1));
      const c = addV(sg * 0.5, 0, 0.5, n[0], n[1], n[2], q(0));
      const d = addV(sg * 0.5, 0, -0.5, n[0], n[1], n[2], q(0));
      if (sg > 0) ib.push(a, c, b, a, d, c);
      else ib.push(a, b, c, a, c, d);
    }
    const a = addV(-0.5, 0, -0.5, 0, -1, 0, q(0));
    const b = addV(0.5, 0, -0.5, 0, -1, 0, q(0));
    const c = addV(0.5, 0, 0.5, 0, -1, 0, q(0));
    const d = addV(-0.5, 0, 0.5, 0, -1, 0, q(0));
    ib.push(a, b, c, a, c, d);
  });

  // Crystals
  const cry = (prof: ReadonlyArray<readonly [number, number]>, rfk: number) => (): void => {
    lathe(prof, 6, { flat: 1, rf: (t) => 1 + rfk * (fh(((t * 6) / TAU) | 0, 1, 1) - 0.5) });
  };
  def('cr0', cry([[0.85, 0], [1, 0.08], [1, 0.74], [0, 1]], 0.3));
  def('cr1', cry([[0, 0], [0.9, 0.18], [1, 0.5], [0.9, 0.82], [0, 1]], 0.25));
  def('cr2', cry([[0.8, 0], [1, 0.1], [1, 0.6], [0.45, 0.78], [0.4, 0.82], [0, 1]], 0.4));
  def('crC', () => {
    for (let k = 0; k < 7; k++) {
      const a = k * 2.4;
      const r = k ? 0.9 + 0.2 * k : 0;
      const s = k ? 0.5 + 0.5 * fh(k, 1, 1) : 1;
      const hh = k ? 0.5 + 0.4 * fh(k, 2, 2) : 1;
      setT(
        Math.cos(a) * r * 0.7,
        0,
        Math.sin(a) * r * 0.7,
        a,
        k ? 0.35 * (fh(k, 3, 3) - 0.2) + 0.15 : 0,
        k ? 0.4 * Math.cos(a) : 0,
        0.55 * s,
        hh * 1.2,
        0.55 * s,
      );
      lathe([[0.85, 0], [1, 0.08], [1, 0.74], [0, 1]], 6, {
        flat: 1,
        rf: (t) => 1 + 0.3 * (fh(((t * 6) / TAU) | 0, k, 1) - 0.5),
      });
    }
  });

  // Corals
  const branch = (
    p: Vec3,
    dir: Vec3,
    len: number,
    r: number,
    dep: number,
    dd: number,
    seed: number,
    nb: number,
    spread: number,
  ): void => {
    const e: Vec3 = [p[0] + dir[0] * len, p[1] + dir[1] * len, p[2] + dir[2] * len];
    tube(p, e, r, r * (dep ? 0.72 : 0.35), 5, 2, dd, dd + 0.3, 0);
    if (dep > 0) {
      for (let k = 0; k < nb; k++) {
        const a = fh(seed, k, 1) * TAU;
        const s = spread * (0.5 + fh(seed, k, 2));
        const nd = nrmz([dir[0] + Math.cos(a) * s, dir[1] + 0.35, dir[2] + Math.sin(a) * s]);
        branch(
          e,
          nd,
          len * (0.62 + 0.15 * fh(seed, k, 3)),
          r * 0.68,
          dep - 1,
          dd + 0.28,
          seed * 7 + k + 1,
          nb,
          spread,
        );
      }
    }
  };
  def('co0', () => branch([0, 0, 0], [0, 1, 0], 0.45, 0.07, 3, 0, 1, 3, 0.9));
  def('co1', () => {
    for (let k = 0; k < 9; k++) {
      const a = k * 2.4;
      const s = 0.3 + 0.5 * fh(k, 1, 1);
      branch(
        [Math.cos(a) * 0.18, 0, Math.sin(a) * 0.18],
        nrmz([Math.cos(a) * s, 1, Math.sin(a) * s]),
        0.5 + 0.5 * fh(k, 2, 2),
        0.09,
        1,
        0,
        k + 5,
        2,
        0.6,
      );
    }
  });
  def('co2', () => {
    for (const f of [0, 1]) {
      surf(
        24,
        10,
        (u, v) => {
          const a = (u - 0.5) * 2.3;
          const r = v * 1.1;
          const w = Math.sin(a * 9 + v * 3) * 0.05 * v;
          return [
            r * Math.sin(a),
            r * Math.cos(a) * 1.1 + 0 * v,
            (f ? 1 : -1) * 0.01 + w + 0.04 * Math.sin(a * 14) * v,
          ];
        },
        { flip: !f, ref: [0, 0.3, f ? -5 : 5], q: (u, v) => [v, 1, fh((u * 24) | 0, 0, 2), 0] },
      );
    }
  });
  def('co3', () =>
    surf(
      32,
      16,
      (u, v) => {
        const t = u * TAU;
        const p = (v * PI) / 2;
        const x = Math.sin(p) * Math.cos(t);
        const y = Math.cos(p);
        const z = Math.sin(p) * Math.sin(t);
        const k = 1 + 0.09 * Math.sin(t * 14 + vn3(x * 4, y * 4, z * 4) * 9) * Math.sin(p * 3);
        return [x * k * 0.8, y * k * 0.55, z * k * 0.8];
      },
      { ref: [0, 0, 0], q: (u, v) => [v, 1, fh((u * 32) | 0, 2, 2), 0] },
    ),
  );
  def('co4', () => {
    for (let k = 0; k < 7; k++) {
      const a = k * 2.4;
      const r = k ? 0.3 + 0.1 * k : 0;
      const h = 0.5 + 0.6 * fh(k, 1, 1);
      tube([Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(a) * r * 1.2, h, Math.sin(a) * r * 1.2], 0.16, 0.2, 8, 2, 0, 1);
      tube(
        [Math.cos(a) * r * 1.2, h, Math.sin(a) * r * 1.2],
        [Math.cos(a) * r * 1.2, h + 0.04, Math.sin(a) * r * 1.2],
        0.2,
        0.08,
        8,
        1,
        1,
        1,
      );
    }
  });
  def('co5', () => {
    surf(
      24,
      3,
      (u, v) => {
        const t = u * TAU;
        const r = v * 1.0;
        return [r * Math.cos(t), 0.55 + 0.1 * Math.sin(t * 5) * v - 0.2 * v * v, r * Math.sin(t)];
      },
      { flip: true, ref: [0, -1, 0], q: (u, v) => [v, 1, fh((u * 24) | 0, 1, 1), 0] },
    );
    surf(
      24,
      3,
      (u, v) => {
        const t = u * TAU;
        const r = v * 1.0;
        return [
          r * Math.cos(t),
          0.55 + 0.1 * Math.sin(t * 5) * v - 0.2 * v * v - 0.05,
          r * Math.sin(t),
        ];
      },
      { ref: [0, -1, 0], inv: true, q: (u, v) => [v, 1, fh((u * 24) | 0, 1, 1), 0] },
    );
    lathe([[0.0, 0], [0.25, 0], [0.18, 0.55]], 12, {});
  });
  def('anem', () => {
    lathe([[0.3, 0], [0.26, 0.35], [0.36, 0.55]], 12, {});
    for (let k = 0; k < 34; k++) {
      const a = k * 2.4;
      const r = 0.05 + 0.3 * (((k * 7) % 5) / 5);
      const lean = 0.4 + 0.8 * fh(k, 1, 1);
      const h = 0.8 + 0.7 * fh(k, 2, 2);
      const p0: Vec3 = [Math.cos(a) * r, 0.5, Math.sin(a) * r];
      const p1: Vec3 = [Math.cos(a) * (r + 0.4 * lean), 0.5 + h * 0.6, Math.sin(a) * (r + 0.4 * lean)];
      const p2: Vec3 = [Math.cos(a) * (r + 0.75 * lean), 0.5 + h, Math.sin(a) * (r + 0.75 * lean)];
      tube(p0, p1, 0.075, 0.06, 4, 2, 0, 0.4, 0);
      tube(p1, p2, 0.06, 0.035, 4, 2, 0.4, 0.85, 0);
      ell(p2[0], p2[1] + 0.04, p2[2], 0.1, 0.1, 0.1, 8, 5, { qx: 1 });
    }
  });
  def('kelp', () =>
    surf(
      3,
      10,
      (u, v) => {
        const w = 0.5 * (1 - 0.5 * v);
        const x = (u - 0.5) * 2 * w;
        const z = 0.25 * Math.sin(u * PI) * (1 - v * 0.5);
        const a = v * 3.2;
        return [x * Math.cos(a) - z * Math.sin(a), v, x * Math.sin(a) + z * Math.cos(a)];
      },
      { flip: true, ref: [0, 0.5, 5], q: (u, v) => [v, 1, fh(1, (v * 10) | 0, 2), u < 0.01 || u > 0.99 ? 1 : 0] },
    ),
  );
  def('tuft', () => {
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1 + 0.4;
      surf(
        1,
        3,
        (u, v) => {
          const w = 0.13 * (1 - v * 0.9);
          const x = (u - 0.5) * 2 * w;
          const y = v;
          const z = 0.3 * v * v;
          return [x * Math.cos(a) + z * Math.sin(a), y, x * Math.sin(a) - z * Math.cos(a)];
        },
        { flip: true, ref: [0, 0.5, 0], q: (u, v) => [v, 1, fh(k, 1, 1), u < 0.01 || u > 0.99 ? 1 : 0] },
      );
    }
  });
  for (let k = 0; k < 2; k++) {
    def(`rock${k}`, () =>
      surf(
        24,
        14,
        (u, v) => {
          const t = u * TAU;
          const p = v * PI;
          const x = Math.sin(p) * Math.cos(t);
          const y = Math.cos(p);
          const z = Math.sin(p) * Math.sin(t);
          let r =
            1 +
            0.38 * (vn3(x * 1.6 + k * 9, y * 1.6, z * 1.6) - 0.5) +
            0.14 * (vn3(x * 5, y * 5 + k, z * 5) - 0.5);
          if (y < -0.4) r *= 0.8 + (0.2 * (y + 1)) / 0.6;
          return [x * r, y * r * 0.8, z * r];
        },
        { ref: [0, 0, 0], q: (u, v) => [v, 1, fh((u * 24) | 0, (v * 14) | 0, 4), 0] },
      ),
    );
  }

  // Floating island
  def('flt', () => {
    surf(
      40,
      2,
      (u, v) => {
        const t = u * TAU;
        const r = v;
        return [r * Math.cos(t), 0, r * Math.sin(t)];
      },
      { ref: [0, -1, 0], flip: true, q: () => [1, 1, 0.5, 0] },
    );
    surf(
      40,
      12,
      (u, v) => {
        const t = u * TAU;
        const x = Math.cos(t);
        const z = Math.sin(t);
        const k =
          1 +
          0.22 * (vn3(x * 2.3 + 3, v * 3, z * 2.3) - 0.5) +
          0.1 * (vn3(x * 6, v * 7, z * 6) - 0.5);
        const r = Math.pow(1 - Math.pow(v, 0.8) * 0.97, 0.9) * k;
        return [x * r, -v * 0.95 - 0.03 * Math.sin(t * 3), z * r];
      },
      { ref: [0, -0.3, 0], q: (u, v) => [1 - v, 1, fh((u * 40) | 0, (v * 12) | 0, 6), 0] },
    );
  });

  // Poseidon statue
  const aniso =
    (ax: number, az: number) =>
    (t: number): number =>
      1 / Math.sqrt(Math.pow(Math.cos(t) / ax, 2) + Math.pow(Math.sin(t) / az, 2));
  def('stLegs', () => {
    lathe([[5.6, 0], [5.5, 1.5], [5.1, 5], [4.6, 10], [4.1, 15]], 40, {
      sm: 1,
      sub: 3,
      H: 34,
      rf: (t) => 1 + 0.11 * Math.sin(t * 12) + 0.05 * Math.sin(t * 27 + 1) + 0.03 * Math.sin(t * 5),
    });
    boxAt(0, -0.6, 0, 12, 1.2, 12, 0);
    for (let k = 0; k < 5; k++) {
      const a = k * 1.26 + 0.3;
      tube([Math.cos(a) * 5.3, 0.4, Math.sin(a) * 5.3], [Math.cos(a) * 4.6, 13, Math.sin(a) * 4.6], 0.45, 0.2, 5, 6, 0.5, 0.5, 0);
    }
  });
  def('stBody', () => {
    const an = aniso(1.22, 0.85);
    const fr = -PI / 2;
    const gs = (x: number, s: number): number => Math.exp((-x * x) / (s * s));
    const dA = (t: number, c: number): number => (((t - c + PI * 3) % TAU) + TAU) % TAU - PI;
    lathe([[4.2, 15], [4.0, 19], [4.6, 24], [5.1, 28], [4.9, 31], [4.2, 33]], 72, {
      sm: 1,
      sub: 5,
      H: 36,
      rf: (t, y) => {
        const b = an(t) * (1 + 0.03 * Math.sin(t * 7 + y * 0.4) + 0.02 * Math.sin(t * 18));
        const pec = 0.17 * (gs(dA(t, fr - 0.5), 0.34) + gs(dA(t, fr + 0.5), 0.34)) * gs(y - 27.8, 2.0);
        const abs_ =
          0.07 * gs(dA(t, fr - 0.2), 0.17) * (gs(y - 24.6, 0.7) + gs(y - 22.4, 0.7) + gs(y - 20.2, 0.7)) +
          0.07 * gs(dA(t, fr + 0.2), 0.17) * (gs(y - 24.6, 0.7) + gs(y - 22.4, 0.7) + gs(y - 20.2, 0.7));
        const stern = -0.05 * gs(dA(t, fr), 0.1) * gs(y - 24, 5);
        const trap = 0.1 * (gs(dA(t, PI / 2 - 0.5), 0.5) + gs(dA(t, PI / 2 + 0.5), 0.5)) * gs(y - 30.5, 2);
        const lat = 0.08 * (gs(dA(t, 0.1), 0.5) + gs(dA(t, PI - 0.1), 0.5)) * gs(y - 25, 3.5);
        return b * (1 + pec + abs_ + stern + trap + lat);
      },
    });
    surf(
      32,
      3,
      (u, v) => {
        const t = u * TAU;
        const r = 4.2 * v * an(t);
        return [
          r * Math.cos(t),
          33 + 4 * vn3(Math.cos(t) * 1.2 + 3, v * 0.7, Math.sin(t) * 1.2) * (v > 0.2 ? 1 : 0.3) - 0.6,
          r * Math.sin(t),
        ];
      },
      { ref: [0, 0, 0], q: () => [0.97, 0, 0.5, 0] },
    );
    tube([-4.8, 31.4, -1.4], [0, 31.8, -3.6], 0.55, 0.5, 8, 2, 0.5, 0.5, 0);
    tube([4.8, 31.4, -1.4], [0, 31.8, -3.6], 0.55, 0.5, 8, 2, 0.5, 0.5, 0);
    ell(0, 33, 0, 2.2, 2.6, 2.2, 12, 8, { nz: 0.2 });
    ell(5.7, 31, 0, 3.1, 2.9, 3.0, 18, 12);
    ell(-5.7, 31, 0, 3.1, 2.9, 3.0, 18, 12);
    tube([5.9, 30, 0], [7.9, 24.5, 1.6], 2.5, 1.9, 14, 4, 0.5, 0.5, 0);
    ell(7.5, 26.5, -0.6, 1.6, 2.6, 1.5, 12, 8);
    tube([7.9, 24.5, 1.6], [9.6, 19.2, 5.4], 1.9, 1.4, 14, 4, 0.5, 0.5, 0);
    ell(9.9, 18.4, 5.9, 1.7, 1.7, 1.9, 12, 8);
    tube([-5.9, 31.4, 0], [-8.8, 36.2, 0.6], 2.5, 2.0, 14, 4, 0.5, 0.5, 0);
    ell(-7.3, 33.8, -0.6, 1.6, 2.4, 1.5, 12, 8);
    surf(
      14,
      2,
      (u, v) => {
        const t = u * TAU;
        const r = 2.0 * v * (1 + 0.3 * vn3(Math.cos(t) * 2, 1, Math.sin(t) * 2));
        return [
          -8.8 + r * Math.cos(t) * 0.9,
          36.2 + 0.9 * vn3(Math.cos(t) * 2, 5, Math.sin(t) * 2) * (v > 0.2 ? 1 : 0) + r * 0.15,
          0.6 + r * Math.sin(t),
        ];
      },
      { ref: [0, 0, 0], q: () => [0.97, 0, 0.5, 0] },
    );
    surf(
      16,
      10,
      (u, v) => {
        const x = -6.8 + u * 3.5 - v * 1.0;
        const y = 30.5 - v * 14;
        const z = 1.2 + 3.7 * (1 - v * 0.15) + 0.35 * Math.sin(u * 18 + v * 5) * v;
        return [x, y, z];
      },
      { ref: [0, 25, -8], inv: true, q: (u) => [0.5, 0, fh((u * 16) | 0, 0, 3), 0] },
    );
  });
  def('stGold', () => {
    lathe([[4.3, 14.4], [4.25, 14.4], [4.25, 15.9], [4.3, 15.9]], 40, { gold: 1, H: 36 });
    lathe([[4.6, 28.6], [5.3, 28.9], [5.3, 29.5], [4.6, 29.8]], 40, {
      gold: 1,
      H: 36,
      rf: aniso(1.22, 0.85),
    });
    tube([7.9, 24.9, 1.7], [8.1, 23.9, 1.9], 2.0, 2.0, 18, 1, 0.5, 0.5, 1);
    tube([9.3, 20.1, 5.1], [9.6, 19.1, 5.5], 1.5, 1.5, 18, 1, 0.5, 0.5, 1);
    tube([-8.4, 35.4, 0.6], [-8.6, 34.6, 0.6], 2.05, 2.05, 18, 1, 0.5, 0.5, 1);
    for (const sg of [-1, 1]) {
      ell(sg * 5.8, 32.4, 0, 3.3, 0.9, 3.3, 18, 6, { gold: 1 });
    }
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      ell(Math.cos(a) * 3.9, 15, Math.sin(a) * 3.9, 0.8, 0.6, 0.8, 6, 4, { gold: 1 });
    }
    ell(0, 28, -4.7, 1.1, 1.1, 0.4, 10, 8, { gold: 1 });
  });
  def('stHead', () => {
    ell(0, 0, 0, 3.6, 4.4, 3.8, 28, 18, { nz: 0.04 });
    ell(0, 3.4, -0.6, 3.8, 2.2, 3.8, 20, 10, { nz: 0.25 });
    ell(0, -0.6, 3.7, 0.8, 1.7, 1.1, 12, 8);
    ell(-1.6, 0.9, 3.1, 1.35, 0.5, 1.0, 12, 8);
    ell(1.6, 0.9, 3.1, 1.35, 0.5, 1.0, 12, 8);
    ell(-1.6, 0.5, 3.35, 0.8, 0.38, 0.5, 10, 8, { qx: 0.02 });
    ell(1.6, 0.5, 3.35, 0.8, 0.38, 0.5, 10, 8, { qx: 0.02 });
    ell(-1.9, -1.6, 3.0, 1.2, 0.8, 0.9, 10, 8);
    ell(1.9, -1.6, 3.0, 1.2, 0.8, 0.9, 10, 8);
    ell(-0.9, -2.4, 3.7, 1.1, 0.35, 0.5, 10, 6);
    ell(0.9, -2.4, 3.7, 1.1, 0.35, 0.5, 10, 6);
    ell(0, -3.2, 3.6, 0.95, 0.4, 0.5, 10, 6);
    for (let k = 0; k < 6; k++) {
      const x = (k - 2.5) * 1.0;
      setT(x * 0.8, -3.4, 1.4, 0, 0.3, 0, 1, 1, 1);
      lathe([[1.2, 0], [1.1, -3], [0.7, -7.5 - (k % 2) * 1.5], [0, -10 - (k % 3)]], 10, {
        sm: 1,
        sub: 2,
        rf: (t) => 1 + 0.15 * Math.sin(t * 4 + k),
      });
    }
    setT(0, -2.2, 0.8, 0, 0.35, 0, 1, 1, 1);
    lathe([[2.9, 0], [3.2, -1.5], [2.8, -4.6], [1.8, -7.5], [0, -10]], 24, {
      sm: 1,
      sub: 2,
      H: 1,
      rf: (t) => 1 + 0.14 * Math.sin(t * 9) + 0.08 * Math.sin(t * 17),
    });
    idT();
  });
  def('stHeadG', () => {
    setT(0, 3.2, 0, 0, 0, 0, 1, 1, 1);
    lathe([[3.95, -0.6], [3.8, 0.8], [3.7, 1.1]], 28, { gold: 1 });
    for (let k = 0; k < 9; k++) {
      const a = -1.5 + k * 0.375;
      tube(
        [Math.sin(a) * 3.7, 0.8, Math.cos(a) * 3.7],
        [Math.sin(a) * 4.1, 3.6, Math.cos(a) * 4.1],
        0.55,
        0.08,
        5,
        1,
        0.5,
        1,
        1,
      );
    }
    idT();
  });
  def('stTrident', () => {
    tube([-24, 0, 0], [16, 0, 0], 0.7, 0.6, 12, 6, 0, 1, 1);
    tube([16, 0, 0], [25, 0, 0], 0.55, 0.05, 8, 2, 0, 1, 1);
    for (const sg of [-1, 1]) {
      tube([16, 0, 0], [19, 0, sg * 2.8], 0.45, 0.4, 6, 2, 0, 1, 1);
      tube([19, 0, sg * 2.8], [25, 0, sg * 3.6], 0.4, 0.05, 6, 2, 0, 1, 1);
      tube([21.5, 0, sg * 3.3], [20.3, 0.9, sg * 2.3], 0.16, 0.04, 4, 1, 0, 1, 1);
    }
    tube([14.5, -1.1, 0], [14.5, 1.1, 0], 0.85, 0.85, 10, 1, 0, 1, 1);
    surf(
      8,
      2,
      (u, v) => {
        const t = u * TAU;
        const r = 0.6 * (1 - v * 0.2) + (v > 0.5 ? 0.4 * vn3(Math.cos(t) * 3, 2, Math.sin(t) * 3) : 0);
        return [
          -24 + (v < 0.5 ? 0 : -0.8 * vn3(Math.cos(t) * 2, 4, Math.sin(t) * 2)),
          r * Math.cos(t),
          r * Math.sin(t),
        ];
      },
      { ref: [0, 0, 0], flip: false, q: () => [0, 0, 0.5, 1] },
    );
  });

  // Ship
  def('hull', () => {
    const L = 44;
    const B = (s: number): number => 5.4 * Math.pow(Math.max(1 - Math.pow(Math.abs(s), 2.3), 0), 0.55);
    const D = (s: number): number => 4.6 * Math.pow(Math.max(1 - Math.pow(Math.abs(s), 1.9), 0), 0.5) + 0.4;
    const Y = (s: number): number => 1.4 + 1.8 * s * s * (s > 0 ? 1.6 : 1);
    const dm = (s: number, sd: number): number =>
      sd > 0 ? 1 - 0.55 * ss(-0.7, -0.1, s) * (1 - ss(0.3, 0.8, s)) : 1 - 0.12 * ss(0.55, 0.9, s);
    const f =
      (sh: number) =>
      (u: number, v: number): Vec3 => {
        const s = v * 2 - 1;
        const sd = u < 0.5 ? -1 : 1;
        let t_ = (u - 0.5) * PI;
        t_ *= dm(s, sd);
        const b = B(s) - sh;
        const d = D(s) - sh;
        return [(s * L) / 2, Y(s) - d * Math.pow(Math.cos(t_), 0.85), b * Math.sin(t_)];
      };
    surf(24, 32, f(0), {
      ref: [0, -1, 0],
      q: (u, v) => [1 - Math.abs(u - 0.5) * 2, 1, fh((u * 24) | 0, (v * 32) | 0, 8), 0],
    });
    surf(24, 32, f(1.0), {
      ref: [0, -1, 0],
      inv: true,
      q: (u, v) => [0.3, 0, fh((u * 24) | 0, (v * 32) | 0, 9), 0],
    });
    for (const e of [0, 1]) {
      surf(
        32,
        1,
        (u, v) => {
          const a = f(0)(e, u);
          const b = f(1.0)(e, u);
          return [mix(a[0], b[0], v), mix(a[1], b[1], v), mix(a[2], b[2], v)];
        },
        { ref: [0, -3, 0], q: () => [0.9, 0, 0.5, 0] },
      );
    }
    for (let i = 0; i < 20; i++) {
      const s = -0.8 + i * 0.083;
      const w = B(s) - 1.3;
      if (fh(i, 1, 2) < 0.3) continue;
      boxAt(
        (s * L) / 2,
        Y(s) - 0.55 - fh(i, 2, 3) * 0.4,
        0,
        1.5,
        0.2,
        ((w * (1.4 + 0.6 * fh(i, 3, 4))) / 1.6) * 1.2,
        0,
        0,
      );
    }
    for (let k = 0; k < 11; k++) {
      const s = -0.75 + k * 0.15;
      const top = k % 3 === 1 ? 1.0 : k % 2 ? 0.5 : 0.8;
      for (const sg of [-1, 1]) {
        const pts: Vec3[] = [];
        const lim = sg > 0 ? dm(s, 1) : 1;
        for (let m = 0; m <= 9; m++) {
          const a = ((sg * m) / 9) * ((PI / 2) * lim);
          pts.push([
            (s * L) / 2,
            Y(s) - (D(s) - 0.4) * Math.pow(Math.cos(a), 0.85) + (m > 7 ? Math.max(0, (3.2 * top * (m - 7)) / 2) : 0),
            (B(s) - 0.4) * Math.sin(a),
          ]);
        }
        for (let m = 0; m < 9; m++) {
          tube(pts[m], pts[m + 1], 0.34, 0.3, 6, 1, 0.6, 0.6, 0);
        }
      }
    }
    for (let i = 0; i < 8; i++) {
      const s = -0.5 + i * 0.14;
      const sd = i % 2 ? 1 : -1;
      const y0 = Y(s) + 0.2;
      tube(
        [(s * L) / 2, y0, sd * (B(s) - 0.2)],
        [(s * L) / 2 + (fh(i, 5, 5) - 0.5) * 3, y0 + 2.5 + 2 * fh(i, 6, 6), sd * (B(s) + 0.8 + fh(i, 7, 7))],
        0.22,
        0.18,
        4,
        1,
        0.6,
        0.6,
        0,
      );
    }
    tube([-L / 2 + 3, Y(-0.9) - 1, 0], [L / 2 - 2, Y(0.9) - 1, 0], 0.35, 0.35, 6, 1, 0.5, 0.5, 0);
  });
  def('sail', () => {
    for (const fl_ of [0, 1]) {
      surf(
        14,
        12,
        (u, v) => {
          const x = (u - 0.5) * 9;
          const y = v * 12;
          const rag = v < 0.35 ? (vn3(u * 6, v * 9, 3) - 0.5) * (1 - v / 0.35) * 5 : 0;
          const z = (fl_ ? -0.02 : 0.02) + 0.9 * Math.sin(u * 3 + v * 2) * (1 - v * 0.3);
          return [x * (1 - 0.12 * v), y + (fh((u * 14) | 0, 0, 1) > 0.7 && v < 0.2 ? -2 : 0) + rag * 0.4, z];
        },
        { ref: [0, 6, fl_ ? 5 : -5], q: (_u, v) => [v, 1, 0.5, 0] },
      );
    }
  });

  // Bridge
  def('bridge', () => {
    boxAt(0, 0.9, 0, 44, 0.45, 4.6, 0);
    boxAt(0, 0.4, 0, 44, 0.5, 3.4, 1);
    for (const z of [-2.1, 2.1]) {
      boxAt(0, 2.4, z, 44, 0.25, 0.3, 1);
      for (let x = -21; x <= 21; x += 3) {
        boxAt(x, 1.6, z, 0.28, 1.4, 0.28, 0);
      }
    }
    for (const sx of [-1, 1]) {
      for (const z of [-2.1, 2.1]) {
        boxAt(sx * 16, 8.5, z, 1.5, 17, 1.5, 0);
        boxAt(sx * 16, 17.2, z, 2.3, 0.8, 2.3, 1);
        boxAt(sx * 16, 0.6, z, 2.6, 1.2, 2.6, 1);
      }
    }
    for (const z of [-2.1, 2.1]) {
      const cy = (x: number): number => 2.4 + (16.4 - 2.4) * Math.pow(x / 16, 2);
      for (let x = -16; x < 16; x += 2) {
        bar([x, cy(x), z], [x + 2, cy(x + 2), z], 0.09, 1);
      }
      for (const sg of [-1, 1]) {
        bar([sg * 16, 16.4, z], [sg * 22, 1.6, z], 0.09, 1);
      }
      for (let x = -15; x <= 15; x += 2) {
        bar([x, cy(x) - 0.05, z], [x, 2.5, z], 0.04, 1);
      }
    }
  });

  // Amphitheater
  def('amph', () => {
    const N = 13;
    const sH = 0.62;
    const sD = 1.55;
    const r0 = 9;
    for (let k = 0; k < N; k++) {
      const ri = r0 + k * sD;
      const ro = ri + sD;
      const y = (k + 1) * sH;
      const A0 = -PI * 0.55;
      const A1 = PI * 0.55;
      surf(
        36,
        1,
        (u, v) => {
          const a = mix(A0, A1, u);
          const r = mix(ri, ro, v);
          return [r * Math.cos(a), y, r * Math.sin(a)];
        },
        { ref: [0, -5, 0], flip: true, q: (u, v) => [v, 1, fh((u * 36) | 0, k, 1), k % 4 === 0 ? 1 : 0] },
      );
      surf(
        36,
        1,
        (u, v) => {
          const a = mix(A0, A1, u);
          return [ri * Math.cos(a), mix(y - sH, y, v), ri * Math.sin(a)];
        },
        { ref: [0, y, 0], inv: true, q: (u, v) => [v, 1, fh((u * 36) | 0, k, 2), 0] },
      );
      for (const sg of [0, 1]) {
        const a = sg ? A1 : A0;
        boxAt((Math.cos(a) * (ri + ro)) / 2, y / 2, (Math.sin(a) * (ri + ro)) / 2, 0.01 + sD, y, 0.01 + sD, 0);
      }
    }
    lathe([[0, 0], [r0, 0], [r0, 0.5], [r0 - 0.4, 0.5], [0, 0.5]], 40, {});
    for (let k = 0; k < 13; k++) {
      const a = -PI * 0.55 + (k / 12) * PI * 1.1;
      if (k % 3 === 0) {
        boxAt(Math.cos(a) * (r0 + N * sD + 0.5), N * sH + 1.2, Math.sin(a) * (r0 + N * sD + 0.5), 0.9, 2.4, 0.9, 1);
      }
    }
    boxAt(-14, 2.8, 0, 3, 5.6, 26, 0);
    boxAt(-14, 5.9, 0, 4, 0.8, 28, 1);
    for (let k = 0; k < 5; k++) {
      const z = -10 + k * 5;
      boxAt(-12.4, 1.9, z, 0.5, 3.8, 2.2, 1);
      boxAt(-12.4, 3.9, z, 0.5, 0.4, 3.2, 1);
    }
    for (const _sg of [-1, 1]) {
      for (let k = 0; k < 5; k++) {
        boxAt(-12.2, 2.6, -10 + k * 5, 0.3, 0.3, 0.3, 1);
      }
    }
  });

  // Fauna
  def('fish', () => {
    const nu = 6;
    const nv = 9;
    surf(
      nu,
      nv,
      (u, v) => {
        const x = 0.5 - v;
        const t = u * TAU;
        const b = Math.pow(Math.sin(PI * Math.pow(v, 0.7)), 0.8) * (1 - 0.55 * v) + 0.03;
        const r = 0.1 * b;
        return [x, r * 1.3 * Math.cos(t), r * 0.65 * Math.sin(t)];
      },
      { ref: [0, 0, 0], q: (u, v) => [v, 0.5 - 0.5 * Math.cos(u * TAU), 0.5, 0] },
    );
    const q: Quad4 = [0.9, 0.5, 0.5, 0];
    const tq: Quad4 = [1, 0.5, 0.5, 0];
    const a = addV(-0.4, 0, 0, 0, 0, 1, q);
    const b = addV(-0.7, 0.2, 0, 0, 0, 1, tq);
    const c = addV(-0.7, -0.2, 0, 0, 0, 1, tq);
    const d = addV(-0.5, 0, 0, 0, 0, 1, tq);
    ib.push(a, b, d, a, d, c, a, d, b, a, c, d);
    const e = addV(0.05, 0.1, 0, 0, 1, 0, [0.4, 0.2, 0.5, 0]);
    const f = addV(-0.15, 0.22, 0, 0, 0, 1, [0.6, 0.2, 0.5, 0]);
    const h = addV(-0.25, 0.1, 0, 0, 0, 1, [0.6, 0.2, 0.5, 0]);
    ib.push(e, f, h, e, h, f);
  });

  def('manta', () => {
    const le0 = (): number => 1.6 - 3.0;
    const fn =
      (top: number) =>
      (u: number, v: number): Vec3 => {
        const zz = (u - 0.5) * 2;
        const az = Math.abs(zz);
        const le = 1.6 - 3.0 * Math.pow(az, 1.15);
        const te = -2.4 + (le0() + 2.4) * Math.pow(az, 2.2);
        const x = le - v * (le - te);
        const th_ =
          0.55 *
          Math.pow(Math.max(1 - zz * zz, 0), 1.2) *
          Math.pow(Math.sin(PI * Math.min(v * 1.0, 1)), 0.5) *
          (1 - 0.5 * az);
        const y = (top ? th_ : -th_ * 0.45) - 0.35 * az * az - 0.15 * az;
        return [x, y, zz * 6];
      };
    surf(28, 10, fn(1), {
      flip: true,
      ref: [0, -5, 0],
      q: (u, v) => [Math.abs((u - 0.5) * 2), 0, fh((u * 24) | 0, (v * 10) | 0, 1), 0],
    });
    surf(28, 10, fn(0), {
      ref: [0, -5, 0],
      inv: true,
      q: (u, v) => [Math.abs((u - 0.5) * 2), 1, fh((u * 24) | 0, (v * 10) | 0, 2), 0],
    });
    for (const sg of [-1, 1]) {
      for (const fl of [false, true]) {
        surf(
          2,
          5,
          (u, v) => [
            1.5 + v * 1.7 - 0.25 * v * v,
            -0.2 - 0.25 * v * v,
            sg * (0.45 + u * 0.5) * (1 - 0.45 * v),
          ],
          { q: () => [0.1, 0, 0.5, 0], flip: fl },
        );
      }
    }
    surf(1, 6, (u, v) => [-2.2 - v * 7, -0.05, (u - 0.5) * 0.16 * (1 - v)], {
      q: () => [0.1, 1, 0.5, 0],
      flip: false,
    });
    surf(1, 6, (u, v) => [-2.2 - v * 7, -0.05, (u - 0.5) * 0.16 * (1 - v)], {
      q: () => [0.1, 1, 0.5, 0],
      flip: true,
    });
  });

  // Terrain (upgraded to 192 x 220 for crisp Abyssal Rift cliffs)
  def('terrain', () => {
    surf(
      192,
      220,
      (u, v) => {
        const t = u * TAU;
        const r = 560 * Math.pow(v, 1.75);
        const x = r * Math.cos(t);
        const z = r * Math.sin(t);
        return [x, terrainHeight(x, z), z];
      },
      { ref: [0, -1e4, 0], q: (u, v) => [v, 1, fh((u * 192) | 0, (v * 220) | 0, 1), 0] },
    );
  });

  // ===== Plan D New Procedural Meshes =====
  // 1. Lore Stele: stepped Atlantean plinth + tapered hexagonal/quad obelisk with gold trim & rune-capable faces (~6.5m)
  def('stele', () => {
    boxAt(0, 0.25, 0, 3.2, 0.5, 3.2, 0, 0);
    boxAt(0, 0.65, 0, 2.5, 0.3, 2.5, 1, 0);
    boxAt(0, 1.0, 0, 2.1, 0.4, 2.1, 0, 0);
    // Tapered obelisk shaft (4-sided flat facets, rune-capable q.y=1)
    surf(
      4,
      6,
      (u, v) => {
        const a = u * TAU + PI / 4;
        const y = 1.2 + v * 4.4;
        const r = mix(1.05, 0.56, v);
        return [r * Math.cos(a), y, r * Math.sin(a)];
      },
      { ref: [0, 3.4, 0], flat: true, q: (_u, v, i) => [v, 1, fh(i, 4, 2), 0] },
    );
    // Recessed gold collar & pyramidion apex
    boxAt(0, 2.75, 0, 1.76, 0.22, 1.76, 1, 0);
    boxAt(0, 4.45, 0, 1.32, 0.2, 1.32, 1, 0);
    lathe([[0.64, 5.6], [0.68, 5.75], [0, 6.55]], 4, { flat: true, gold: 1, H: 6.55 });
  });

  // 2. Elemental Resonator Altar (Conduit): octagonal stepped pedestal + 4 curved bronze ribs (~8m)
  def('conduit', () => {
    lathe([[3.6, 0], [3.5, 0.55], [2.9, 0.6], [2.75, 1.1], [2.1, 1.15], [1.95, 1.65], [0, 1.7]], 8, {
      flat: true,
      H: 2.0,
    });
    lathe([[2.85, 0.56], [2.85, 0.66], [2.05, 1.12], [2.05, 1.22]], 8, { flat: true, gold: 1, H: 2.0 });
    lathe([[1.45, 1.7], [1.25, 2.3], [1.0, 2.35], [0, 2.4]], 8, { flat: true, gold: 1, H: 2.5 });
    for (let k = 0; k < 4; k++) {
      const a = (k * PI) / 2 + PI / 4;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const p0: Vec3 = [ca * 2.5, 1.1, sa * 2.5];
      const p1: Vec3 = [ca * 2.95, 3.3, sa * 2.95];
      const p2: Vec3 = [ca * 2.1, 5.7, sa * 2.1];
      const p3: Vec3 = [ca * 1.15, 7.6, sa * 1.15];
      tube(p0, p1, 0.34, 0.28, 6, 2, 0, 0.35, 0);
      tube(p1, p2, 0.28, 0.22, 6, 2, 0.35, 0.7, 1);
      tube(p2, p3, 0.22, 0.1, 6, 2, 0.7, 1.0, 1);
      ell(p3[0], p3[1], p3[2], 0.22, 0.3, 0.22, 8, 6, { gold: 1 });
    }
  });

  // 3. Hydrothermal Black Smoker Chimney (~10m tall)
  def('chimney', () => {
    lathe(
      [
        [3.1, 0],
        [2.7, 1.6],
        [2.3, 3.4],
        [1.75, 5.2],
        [1.45, 7.2],
        [1.1, 8.8],
        [1.25, 9.7],
        [0.85, 10.0],
        [0.45, 9.3],
      ],
      18,
      {
        sm: true,
        sub: 2,
        H: 10,
        rf: (t, y) =>
          1 +
          0.16 * Math.sin(t * 5 + y * 0.7) +
          0.12 * (vn3(Math.cos(t) * 2.4, y * 0.45, Math.sin(t) * 2.4) - 0.5),
      },
    );
    // Craggy basalt buttress fins around base
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU + 0.3;
      tube(
        [Math.cos(a) * 2.7, 0, Math.sin(a) * 2.7],
        [Math.cos(a) * 1.4, 4.4 + (k % 2) * 1.1, Math.sin(a) * 1.4],
        0.75,
        0.35,
        6,
        2,
        0,
        0.6,
        0,
      );
    }
  });

  // 4. Giant Leviathan Fossil Rib Arch (~18m high organic curved bone sweep)
  def('rib', () => {
    const segs = 14;
    const pts: Vec3[] = [];
    const rads: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const th = u * PI * 0.72;
      const x = -11.5 * Math.cos(th) + 11.5;
      const y = 17.8 * Math.sin(th) * (1 - 0.12 * u);
      const z = Math.sin(u * PI) * 1.8;
      pts.push([x, y, z]);
      rads.push(mix(1.45, 0.42, Math.pow(u, 0.85)));
    }
    for (let i = 0; i < segs; i++) {
      tube(pts[i], pts[i + 1], rads[i], rads[i + 1], 10, 2, i / segs, (i + 1) / segs, 0);
    }
  });

  return { vb, ib, meshes };
}
