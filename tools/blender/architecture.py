"""Atlantean stonework: columns, arches, walls, temples, the rotunda and props."""
from __future__ import annotations

import sys

import bpy
import numpy as np

from kit import (TAU, Geo, Pack, bake_ao, block, cell, decimate, displace, dup, fbm, get_v, grid_faces, join, lathe, mod,
                 noise, remesh, reset, set_v, shade, smooth, to_obj, xform)

G = np.random.default_rng(7)


# ---------------------------------------------------------------- building blocks
def flutes(n=20, depth=0.055, z0=0.0, z1=99.0):
    def fn(r, z, a):
        t = np.abs(np.sin(a * n / 2)) ** 0.75
        k = smooth(z0, z0 + 0.25, z) * (1 - smooth(z1 - 0.25, z1, z))
        return r * (1 - depth * (t - 0.15) * k)
    return fn


def column_geo(h=12.0, r=1.0, seg=100, top=None, seed=0, capital=True):
    g = Geo()
    s = r
    g.merge(block((2.75 * s, 2.75 * s, 0.42 * s), 0.7 * s, seed, 0.03, 0.1), xform((0, 0, 0.21 * s)))
    prof = [(1.28, .42), (1.33, .50), (1.34, .60), (1.28, .70), (1.17, .74), (1.13, .82), (1.17, .90), (1.21, .97), (1.17, 1.05), (1.06, 1.1)]
    g.merge(lathe([(a * s, b * s) for a, b in prof], 48))
    z0, z1 = 1.1 * s, h - 1.35 * s
    end = z1 if top is None else top
    joints = np.arange(z0 + 2.3 * s, z1 - 0.8, 2.3 * s)
    zs = sorted(set([z0, z0 + .12, *np.linspace(z0 + .3, end, 9), *[j + d for j in joints if j < end - .3 for d in (-.05, 0, .05)]]))
    pr = []
    for z in zs:
        t = (z - z0) / (z1 - z0)
        rr = s * (1.0 - 0.17 * t ** 1.6)
        if any(abs(z - j) < 1e-6 for j in joints):
            rr -= 0.045 * s
        pr.append((rr, z))
    g.merge(lathe(pr, seg, flutes(20, .075, z0, z1 if top is None else 99)))
    if capital and top is None:
        c = [(0.83, 0), (0.88, .05), (0.86, .10), (0.92, .15), (0.90, .20), (1.02, .36), (1.17, .55), (1.27, .72), (1.28, .80), (1.18, .84)]
        g.merge(lathe([(a * s, z1 + b * s) for a, b in c], 48))
        g.merge(block((2.7 * s, 2.7 * s, 0.5 * s), .7 * s, seed + 3, .03, .1), xform((0, 0, z1 + 1.1 * s)))
    return g


def chipped(ob, amt=0.10, f=0.8, seed=0):
    """Weathering: broad erosion plus a few deep bites."""
    def fn(v, n):
        a = fbm(v, f, 3, seed) * amt * 0.22
        b = -np.clip(noise(v, f * 0.8, seed + 40) - 0.42, 0, 1) * amt * 6
        return a + b
    return displace(ob, fn)


def rough_cutter(size, loc, rot=(0, 0, 0), amp=0.35, freq=0.9, seed=0, sub=24):
    bpy.ops.mesh.primitive_cube_add(size=1)
    c = bpy.context.object
    mod(c, 'SUBSURF', subdivision_type='SIMPLE', levels=5, render_levels=5)
    M = xform(loc, rot, size)
    v = get_v(c) @ M[:3, :3].T + M[:3, 3]
    w = v + np.stack([fbm(v + 9 * i, freq, 4, seed + i) for i in range(3)], 1) * amp * 1.6
    set_v(c, w)
    return c


def cut(ob, cutter, op='DIFFERENCE', solver='EXACT'):
    mod(ob, 'BOOLEAN', object=cutter, operation=op, solver=solver, **(dict(use_self=True) if solver == 'EXACT' else {}))
    bpy.data.objects.remove(cutter, do_unlink=True)
    return ob


def ashlar(w, h, d, seed, course=1.35, top=None, gap=0.02, holes=0.0, res=0.75, relief_course=None):
    """Coursed wall made of separate blocks. top(x) gives the ruined skyline."""
    g = Geo()
    rng = np.random.default_rng(seed)
    z, k = 0.0, 0
    while z < h - 0.05:
        ch = min(course * rng.uniform(.85, 1.15), h - z)
        x = -w / 2 - (rng.random() * 1.2 if k % 2 else 0)
        while x < w / 2 - 0.05:
            bw = rng.uniform(1.7, 3.1)
            x0, x1 = max(x, -w / 2), min(x + bw, w / 2)
            x += bw
            if x1 - x0 < 0.35:
                continue
            cx = (x0 + x1) / 2
            if top is not None and z + ch * 0.5 > top(cx) + rng.uniform(-.5, .5):
                continue
            if holes and k > 0 and rng.random() < holes:
                continue
            rel = None
            if relief_course is not None and k == relief_course[0]:
                rel = {'-y': (relief_course[1], (x1 - x0) / (8 * ch)), '+y': (relief_course[1], (x1 - x0) / (8 * ch))}
            j = rng.normal(0, .035, 3)
            M = xform((cx + j[0], j[1] * 1.4, z + ch / 2), rng.normal(0, .007, 3))
            g.merge(block((x1 - x0 - gap, d * rng.uniform(.95, 1.0), ch - gap), res, int(rng.integers(1e6)), .045, .17, rel), M)
        z += ch
        k += 1
    return g


def entab_geo(L, D, seed=0, relief=1, glow=0.0, s=1.0):
    """Architrave + triglyph frieze + cornice, resting on z=0."""
    g = Geo()
    g.merge(block((L, D, .95 * s), .8, seed, .03, .15, {'-y': (relief, L / (8 * .95 * s)), '+y': (relief, L / (8 * .95 * s))}, glow=glow), xform((0, 0, .475 * s)))
    g.merge(block((L, D * .92, .95 * s), .8, seed + 1, .03, .08), xform((0, 0, 1.42 * s)))
    n = max(2, int(round(L / (1.5 * s))))
    for i in range(n):
        x = -L / 2 + (i + .5) * L / n
        for sg in (-1, 1):
            for k in (-1, 0, 1):
                g.merge(block((.15 * s, .10 * s, .85 * s), 1, seed + i, .008, .03, bevel=.02), xform((x + k * .21 * s, sg * (D * .46 + .05 * s), 1.42 * s)))
    g.merge(block((L, D * 1.12, .22 * s), .9, seed + 2, .02, .1), xform((0, 0, 2.0 * s)))
    g.merge(block((L, D * 1.36, .42 * s), .9, seed + 3, .04, .2, {'-y': (4, L / (8 * .42 * s)), '+y': (4, L / (8 * .42 * s))}), xform((0, 0, 2.32 * s)))
    return g


def floor_objs(make):
    """make(k) -> Geo with 1/k of the full segment count."""
    out = []
    for k in (1, 2, 4):
        o = to_obj(make(k), f'floor{k}', smooth_angle=42)
        n = len(o.data.vertices)
        ca = o.data.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
        ca.data.foreach_set('color', np.ones(n * 4, np.float32))
        out.append(o)
    return out


def finish(P, name, g, budgets, ao=4.0, angle=42, paint=None, weather=0.0, ground=True, samples=40, floor=None):
    ob = to_obj(g, name, smooth_angle=angle) if isinstance(g, Geo) else g
    if weather:
        chipped(ob, weather, .7, len(name))
    if budgets[0]:
        decimate(ob, budgets[0])
        shade(ob, angle)
    bake_ao(ob, ao, samples, ground)
    P.lods(name, ob, (None, *budgets[1:]), paint, floor_objs(floor) if floor else None)
    bpy.data.objects.remove(ob, do_unlink=True)


# ---------------------------------------------------------------- pieces
def columns(P):
    finish(P, 'column', column_geo(), (5200, 1300, 220), weather=.05)
    # snapped shaft with a rough fracture
    ob = to_obj(column_geo(), 'cb', smooth_angle=42)
    chipped(ob, .09, .7, 3)
    cut(ob, rough_cutter((6, 6, 9), (0, .3, 12.0), (.30, .16, 0), .55, .7, 5))
    finish(P, 'column_b', ob, (4600, 1100, 200))
    ob = to_obj(column_geo(), 'cs', smooth_angle=42)
    chipped(ob, .10, .7, 9)
    cut(ob, rough_cutter((6, 6, 12), (0, 0, 9.0), (-.22, .2, 0), .5, .8, 11))
    finish(P, 'column_s', ob, (3200, 800, 160))
    # toppled drums and capital
    g = Geo()
    rng = np.random.default_rng(3)
    x = -5.2
    full = to_obj(column_geo(), 'tmp', smooth_angle=42)
    parts = []
    for i, (z0, z1) in enumerate([(0, 3.35), (3.4, 5.65), (5.7, 7.95), (8.0, 12)]):
        o = dup(full, f'd{i}')
        v = get_v(o)
        cut(o, rough_cutter((5, 5, z1 - z0), (0, 0, (z0 + z1) / 2), (0, 0, 0), .06, 1.4, 20 + i), 'INTERSECT')
        v = get_v(o)
        v[:, 2] -= (z0 + z1) / 2
        L = z1 - z0
        M = xform((x + L / 2, rng.normal(0, .5), .82 + .1 * (i == 3)), (rng.uniform(0, 6), np.pi / 2 + rng.normal(0, .05), rng.normal(0, .16)))
        set_v(o, v @ M[:3, :3].T + M[:3, 3])
        x += L + rng.uniform(.25, 1.1)
        parts.append(o)
    bpy.data.objects.remove(full, do_unlink=True)
    ob = join(parts, 'column_f')
    chipped(ob, .07, .8, 5)
    finish(P, 'column_f', ob, (5000, 1200, 240), ground=0.0)


def beams(P):
    finish(P, 'entab', entab_geo(9.0, 2.2, 1), (3600, 800, 120), weather=.03)
    ob = to_obj(entab_geo(9.0, 2.2, 5), 'eb', smooth_angle=42)
    cut(ob, rough_cutter((9, 8, 8), (5.6, 0, 1.2), (0, .35, .22), .6, .7, 31))
    finish(P, 'entab_b', ob, (2600, 600, 110), weather=.05)
    # curved segment for the ring colonnade: 7.1 m chord at R = 54
    finish(P, 'entab_r', entab_geo(7.12, 1.9, 9, 2, s=.86), (2600, 600, 110), weather=.03)


def arch_geo(ri, pier, depth, spring, seed, glow=1.0):
    g = Geo()
    rng = np.random.default_rng(seed)
    course = max(1.2, spring / 7)
    ro = ri + pier
    for sx in (-1, 1):
        z = 0.0
        k = 0
        while z < spring - .05:
            ch = min(course, spring - z)
            split = k % 2
            xs = [(-pier / 2, pier / 2)] if split else [(-pier / 2, .12 * pier), (.12 * pier, pier / 2)]
            for a, b in xs:
                g.merge(block((b - a - .03, depth * rng.uniform(.97, 1), ch - .03), .8 + pier * .08, int(rng.integers(1e6)), .05, .22),
                        xform((sx * (ri + pier / 2) + (a + b) / 2, 0, z + ch / 2)))
            z += ch
            k += 1
        g.merge(block((pier * 1.14, depth * 1.12, course * .42), .9, seed + 2, .03, .16, {'-y': (4, .5), '+y': (4, .5)}),
                xform((sx * (ri + pier / 2), 0, spring + course * .21)))
    zc = spring + course * .42
    n = 13 if ri < 8 else 17
    rv = ri + pier * .62
    for i in range(n):
        a0, a1 = np.pi * i / n, np.pi * (i + 1) / n
        key = i == n // 2
        r1 = rv + (pier * .16 if key else 0)
        na, nr, nd = 5, 4, 5
        A = np.linspace(a0 + .006, a1 - .006, na)
        R = np.linspace(ri, r1, nr)
        d = depth * (1.03 if key else rng.uniform(.95, .99)) / 2
        for sg in (-1, 1):
            AA, RR = np.meshgrid(A, R, indexing='ij')
            v = np.stack([np.cos(AA) * RR, np.full_like(AA, sg * d), np.sin(AA) * RR + zc], -1).reshape(-1, 3)
            f = grid_faces(na, nr)
            f = f if sg > 0 else f[:, ::-1]
            U = (AA.ravel()[f]) / np.pi * (np.pi * (ri + rv) / 2) / (8 * (rv - ri))
            V = (RR.ravel()[f] - ri) / (r1 - ri)
            g.add(v, f, relief=2, glow=glow, uv=np.stack([U * (-sg), V], -1))
        for rr_, flip in ((ri, 1), (r1, 0)):
            AA, DD = np.meshgrid(A, np.linspace(-d, d, nd), indexing='ij')
            v = np.stack([np.cos(AA) * rr_, DD, np.sin(AA) * rr_ + zc], -1).reshape(-1, 3)
            f = grid_faces(na, nd)
            g.add(v, f[:, ::-1] if flip else f)
        for aa, flip in ((A[0], 1), (A[-1], 0)):
            RR, DD = np.meshgrid(R, np.linspace(-d, d, nd), indexing='ij')
            v = np.stack([np.cos(aa) * RR, DD, np.sin(aa) * RR + zc], -1).reshape(-1, 3)
            f = grid_faces(nr, nd)
            g.add(v, f if flip else f[:, ::-1])
    # spandrel masonry above the voussoirs, clipped to the arch
    top = zc + rv + pier * .30
    rows = int(np.ceil((top - zc) / course))
    ch = (top - zc) / rows
    for r in range(rows):
        z0, z1 = zc + r * ch, zc + (r + 1) * ch
        inner = np.sqrt(max(0, (rv + .04) ** 2 - (z0 - zc) ** 2)) if z0 - zc < rv else 0
        inner_top = np.sqrt(max(0, (rv + .04) ** 2 - (z1 - zc) ** 2)) if z1 - zc < rv else 0
        for sx in (-1, 1):
            x0 = max(inner_top, 0)
            if ro - x0 < .25:
                continue
            m = max(1, int(round((ro - x0) / 2.6)))
            e = np.linspace(x0, ro, m + 1)
            for a, b in zip(e[:-1], e[1:]):
                bl = block((b - a - .03, depth * .90 * rng.uniform(.97, 1), ch - .03), .8, int(rng.integers(1e6)), .04, .16)
                # shear the inner block so it follows the ring
                if a == x0 and inner > inner_top:
                    def shear(v, a=a, b=b, w=inner - inner_top):
                        t = np.clip(.5 - v[:, 0] / (b - a), 0, 1) * np.clip(.5 - v[:, 2] / ch, 0, 1)
                        v = v.copy()
                        v[:, 0] += t * min(w, (b - a) * .96)
                        return v
                    bl.deform(shear)
                    if sx < 0:
                        pass
                M = xform((sx * (a + b) / 2, 0, (z0 + z1) / 2), (0, 0, 0 if sx > 0 else np.pi))
                g.merge(bl, M)
    e = entab_geo(2 * ro + .6, depth * .96, seed + 60, 1, s=max(1.0, pier * .30))
    g.merge(e, xform((0, 0, top)))
    return g


def arches(P):
    finish(P, 'arch_s', arch_geo(5.2, 2.4, 3.4, 8, 21), (9000, 2200, 380), ao=5)
    ob = to_obj(arch_geo(10, 5, 7, 16, 22), 'al', smooth_angle=42)
    chipped(ob, .10, .35, 4)
    finish(P, 'arch_l', dup(ob, 'al2'), (13000, 3000, 480), ao=9)
    cut(ob, rough_cutter((30, 20, 34), (15.5, 0, 34), (0, -.42, .06), 1.6, .25, 77))
    finish(P, 'arch_b', ob, (11000, 2600, 440), ao=9)


def walls(P):
    for i, (h, fn) in enumerate([
        (7.0, lambda x: 3.2 + 2.4 * np.sin(x * .32 + 1) + .9 * np.sin(x * 1.1)),
        (12.0, lambda x: 8.4 + 2.6 * np.sin(x * .24) + 1.4 * np.sin(x * .9 + 2)),
        (16.0, lambda x: 15.5 - 1.2 * np.exp(-((x - 5) / 2) ** 2) * 5),
    ]):
        g = ashlar(15.8, h, 3.3, 50 + i, 1.5, fn, holes=.02, res=.95, relief_course=(3, 1) if i else None)
        finish(P, f'wall_{"abc"[i]}', g, ((3600, 6200, 8600)[i], (900, 1500, 2000)[i], (180, 260, 320)[i]), ao=5, weather=.05)
    g = ashlar(12.4, 2.2, .95, 60, 1.5, holes=0, res=.9)
    g.merge(block((12.5, 1.25, .5), .9, 61, .03, .16, {'-y': (3, 3.1), '+y': (3, 3.1)}), xform((0, 0, 2.45)))
    finish(P, 'parapet', g, (2400, 500, 90), weather=.03)
    # tumbled blocks
    for k in range(3):
        rng = np.random.default_rng(80 + k)
        g = Geo()
        for i in range(5 + k * 2):
            s = rng.uniform(.7, 1.9, 3) * (1.25 - .08 * i)
            r = 2.9 * np.sqrt(rng.random())
            a = rng.random() * TAU
            g.merge(block(s, .5, int(rng.integers(1e6)), .06, .20), xform((np.cos(a) * r, np.sin(a) * r, s[2] * .30 + .15 * (i > 3)), rng.normal(0, .22, 3) + (0, 0, rng.random() * 6)))
        finish(P, f'debris_{"abc"[k]}', g, (2400, 560, 110), weather=.03, ground=0.0)


def pediment(L, D, H, seed, tiles=True, ruined=False):
    """Gabled roof running along Y with carved tympana."""
    g = Geo()
    rng = np.random.default_rng(seed)
    for sg in (-1, 1):
        n = 14
        x = np.linspace(-L / 2, L / 2, n)
        z = np.linspace(0, 1, 5)
        X, Z = np.meshgrid(x, z, indexing='ij')
        top = H * (1 - np.abs(X) / (L / 2))
        v = np.stack([X, np.full_like(X, sg * D * .5 - sg * .5), Z * top], -1).reshape(-1, 3)
        f = grid_faces(n, 5)
        g.add(v, f if sg < 0 else f[:, ::-1])
        # raised emblem: disc and rays
        em = lathe([(.8, 0), (.75, .16), (.55, .26), (0, .28)], 28, metal=1.0)
        g.merge(em, xform((0, sg * (D * .5 - .5), H * .36), (-sg * np.pi / 2, 0, 0), H * .30))
        for k in range(-3, 4):
            if k == 0:
                continue
            a = np.pi / 2 - k * .36
            ln = H * .30
            g.merge(block((ln, .2, .13), .6, seed + k + 9, .01, .02, bevel=.02),
                    xform((np.cos(a) * H * .42, sg * (D * .5 - .45), H * .36 + np.sin(a) * H * .42 * .6), (0, -a, 0)))
        th = np.arctan2(H, L / 2)
        ln = np.hypot(H, L / 2) + .35
        for sx in (-1, 1):
            if ruined and sg > 0 and sx > 0:
                continue
            g.merge(block((ln, 1.0, .5), .9, seed + 3 + sx, .03, .2, {'-y': (4, ln / 4), '+y': (4, ln / 4)}),
                    xform((sx * L / 4, sg * D * .5 - sg * .3, H / 2 + .16), (0, sx * th, 0)))
    if tiles:
        th = np.arctan2(H, L / 2)
        ln = np.hypot(H, L / 2)
        nr, nc = 7, max(6, int(D / 1.1))
        for sx in (-1, 1):
            for r in range(nr):
                for c in range(nc):
                    y = -D / 2 + (c + .5) * D / nc
                    if ruined and noise(np.array([[r * .5, c * .45, sx * 3.0]]), 1, seed)[0] > -.08:
                        continue
                    if rng.random() < .05:
                        continue
                    t = (r + .5) / nr
                    M = xform((sx * L / 2 * (1 - t), y, H * t + .30 + rng.normal(0, .02)), (0, sx * (th + .035), rng.normal(0, .02)))
                    g.merge(block((ln / nr * 1.16, D / nc * .97, .17), 1.2, int(rng.integers(1e6)), .015, .1, bevel=.04), M)
    return g


def temple_geo(seed=0, ruined=False):
    """15 x 12.4 m shrine, front at -Y."""
    g = Geo()
    rng = np.random.default_rng(seed)
    for i in range(3):
        w, d = 16.6 - i * .9, 14.0 - i * .9
        for sx in range(4):
            for sy in range(3):
                g.merge(block((w / 4 - .02, d / 3 - .02, .46), .9, int(rng.integers(1e6)), .03, .15),
                        xform((-w / 2 + (sx + .5) * w / 4, -d / 2 + (sy + .5) * d / 3, .23 + i * .44)))
    z = 1.34
    hc = 6.6
    for i in range(6):
        x = -6.25 + 2.5 * i
        if ruined and i in (1, 4):
            c = column_geo(12, 1, 60, top=(5.4, 3.4)[i == 4], seed=i)
            cap = lathe([(.93, (5.4, 3.4)[i == 4]), (.55, (5.4, 3.4)[i == 4] + .12), (0, (5.4, 3.4)[i == 4] + .05)], 40)
            c.merge(cap)
        else:
            c = column_geo(12, 1, 60, seed=i)
        g.merge(c, xform((x, -4.7, z), (0, 0, 0), hc / 12))
    wall = lambda w, s, top=None: ashlar(w, hc, .85, seed + s, 1.1, top, res=1.0, relief_course=(3, 1))
    broken = (lambda x: 5.2 + 1.8 * np.sin(x * .6 + seed)) if ruined else None
    g.merge(wall(13.2, 1, broken), xform((0, 4.9, z)))
    for sx in (-1, 1):
        g.merge(wall(8.2, 2 + sx, broken if sx > 0 else None), xform((sx * 6.15, .9, z), (0, 0, np.pi / 2)))
        g.merge(ashlar(3.6, hc, .85, seed + 7 + sx, 1.1, res=1.0), xform((sx * 4.4, -2.9, z)))
    g.merge(block((5.6, 1.0, 1.0), .8, seed + 5, .03, .12, {'-y': (2, .7)}, glow=1.0), xform((0, -2.9, z + hc - .5)))
    # inner altar
    g.merge(block((1.7, 1.2, 1.1), .5, seed + 6, .03, .1, {'-y': (1, .2)}), xform((0, 2.0, z + .55)))
    zt = z + hc
    if not ruined:
        g.merge(entab_geo(14.8, .95, seed + 20, 1, s=.62), xform((0, -4.75, zt)))
        g.merge(entab_geo(14.8, .95, seed + 21, 1, s=.62), xform((0, 4.95, zt)))
        for sx in (-1, 1):
            g.merge(entab_geo(9.0, .95, seed + 22 + sx, 1, s=.62), xform((sx * 6.6, .1, zt), (0, 0, np.pi / 2)))
        g.merge(pediment(15.6, 12.4, 3.4, seed + 30), xform((0, .1, zt + 1.58)))
    else:
        for x0, L in ((-5.0, 4.8), (1.2, 2.6)):
            g.merge(entab_geo(L, .95, seed + 24, 1, s=.62), xform((x0, -4.75, zt)))
        g.merge(entab_geo(14.8, .95, seed + 25, 1, s=.62), xform((0, 4.95, zt))) if broken is None else None
        g.merge(entab_geo(5.2, .95, seed + 26, 1, s=.62), xform((3.4, -8.6, .25), (.5, .12, .5)))
        for i in range(12):
            a, r = rng.random() * TAU, 3.4 * np.sqrt(rng.random())
            s = rng.uniform(.5, 1.4, 3)
            g.merge(block(s, .6, int(rng.integers(1e6)), .05, .25), xform((np.cos(a) * r * 1.3, 1 + np.sin(a) * r * .8, z + s[2] * .4), rng.normal(0, .35, 3)))
    return g


def temples(P):
    finish(P, 'temple_a', temple_geo(100), (15000, 3600, 620), ao=5, weather=.02)
    finish(P, 'temple_b', temple_geo(200, True), (14000, 3400, 600), ao=5, weather=.04)


def plinth(P):
    """Stepped base of the colossus: 30 x 26 m at the foot, top at z = 8.5."""
    g = Geo()
    rng = np.random.default_rng(77)
    z = -1.2
    for k, (w, d, h, relief) in enumerate(((30, 26, 1.7, 0), (28, 24, 1.1, 0), (26, 22, 1.1, 0), (24, 20, 1.2, 1), (23.4, 19.4, 1.5, 2), (23.4, 19.4, 1.5, 0), (24.4, 20.4, .8, 4), (25.2, 21.2, .8, 0))):
        nx, ny = int(w / 3.2), int(d / 3.2)
        for sx, n, L in ((0, nx, w), (1, ny, d)):
            for i in range(n):
                q = -L / 2 + (i + .5) * L / n
                for s_ in (-1, 1):
                    e = (d if sx == 0 else w) / 2 - 1.4
                    size = (L / n - .03, 2.8, h - .02)
                    b = block(size, 1.0, int(rng.integers(1e6)), .05, .28, {'-y': (relief, L / n / h / 2)} if relief else None, glow=1.0 if relief == 2 else 0.0)
                    yaw = (0 if s_ < 0 else np.pi) + (np.pi / 2 if sx else 0)
                    loc = (q, s_ * e, z + h / 2) if sx == 0 else (-s_ * e, q, z + h / 2)
                    g.merge(b, xform(loc, (0, 0, yaw)))
        z += h
    g.merge(block((22.6, 18.6, .5), 2.0, 5, .04, .1), xform((0, 0, z - .28)))
    finish(P, 'plinth', g, (15000, 4200, 900), ao=5, weather=.04)


def rotunda(P):
    """Central tholos. Floor of the shrine sits at z = 5.8 to match the colliders."""
    g = Geo()
    rng = np.random.default_rng(11)

    def floors(k):
        f = Geo()
        n = 128 // k
        f.merge(lathe([(48.6, -1.2), (48.6, .30), (46.4, .34)], n))
        f.merge(lathe([(46.4, .34), (44.2, .34)], n, relief=2, glow=1.0, repeat=16))
        f.merge(lathe([(44.2, .34), (38.5, .40), (38.5, .52), (36.6, .52)], n))
        f.merge(lathe([(36.6, .52), (34.6, .52)], n, relief=1, repeat=14))
        f.merge(lathe([(34.6, .52), (29.6, .56), (26.6, .56)], n))
        f.merge(lathe([(19.9, 5.80), (15.4, 5.84)], n))
        f.merge(lathe([(15.4, 5.84), (13.8, 5.84)], n, relief=2, glow=1.0, repeat=6))
        f.merge(lathe([(13.8, 5.84), (9.0, 5.84), (9.0, 6.2), (7.4, 6.2), (7.4, 6.6), (6.0, 6.6)], n))
        return f
    # stepped platform from curved blocks
    for k in range(8):
        r0 = 28.2 - 1.16 * k
        z0, z1 = .3 + .69 * k, .3 + .69 * (k + 1)
        n = 34 - k
        off = rng.random()
        for i in range(n):
            a0, a1 = TAU * (i + off) / n, TAU * (i + 1 + off) / n
            w = r0 * (a1 - a0) - .03
            b = block((w, 2.6, z1 - z0 + .02), 1.0, int(rng.integers(1e6)), .035, .22)
            a = (a0 + a1) / 2
            g.merge(b, xform((np.cos(a) * (r0 - 1.3), np.sin(a) * (r0 - 1.3), (z0 + z1) / 2 + rng.normal(0, .012)), (0, 0, a - np.pi / 2)))
    # orichalcum pedestal under the core
    g.merge(lathe([(6.4, 6.6), (6.2, 7.0), (5.2, 7.3), (4.4, 8.0), (4.1, 9.0), (4.6, 9.8), (5.2, 10.0), (5.2, 10.3), (3.4, 10.4), (0, 10.4)], 72, metal=1.0))
    finish(P, 'rotunda_base', g, (26000, 7000, 1500), ao=6, floor=floors)

    g = Geo()
    for k in range(16):
        a = k / 16 * TAU
        g.merge(column_geo(12, 1, 80, seed=k), xform((np.cos(a) * 17, np.sin(a) * 17, 5.8), (0, 0, a), 1.35))
    finish(P, 'rotunda_cols', g, (42000, 11000, 2400), ao=5, weather=.05)

    g = Geo()
    zr = 22.0
    n = 32
    for i in range(n):
        a = (i + .5) / n * TAU
        g.merge(entab_geo(3.42, 2.7, i * 7, 2 if i % 2 else 1, glow=1.0 if i % 2 else 0.0, s=1.2), xform((np.cos(a) * 17, np.sin(a) * 17, zr), (0, 0, a + np.pi / 2)))
    finish(P, 'rotunda_ring', g, (26000, 6500, 1300), ao=4, ground=False)

    # dome: ribbed bronze shell over a coffered stone vault, with a collapsed quarter
    zd, R, H = zr + 3.0, 18.2, 14.5
    seg, nz = 144, 40
    t = np.linspace(0, 1, nz)
    out = [(R * np.cos(x * np.pi / 2 * .985), zd + H * np.sin(x * np.pi / 2 * .985)) for x in t]
    ribs = lambda r, z, a: r * (1 + .013 * (.5 + .5 * np.cos(a * 16)) ** 3)
    g = lathe(out, seg, ribs, metal=1.0)
    ob = to_obj(g, 'shell', smooth_angle=60)
    mod(ob, 'SOLIDIFY', thickness=.35, offset=-1)
    vault = [(R * .955 * np.cos(x * np.pi / 2 * .97), zd - .2 + H * .955 * np.sin(x * np.pi / 2 * .97)) for x in np.linspace(0, 1, 46)]

    def coffer(r, z, a):
        u = np.arcsin(np.clip((z - zd + .2) / (H * .955), 0, 1)) / (np.pi / 2)
        cu, ca = np.abs(np.sin(u * 7 * np.pi)), np.abs(np.sin(a * 14))
        deep = smooth(.35, .6, cu) * smooth(.35, .6, ca) * (u < .86)
        return r * (1 + .030 * deep) - .75
    v = to_obj(lathe(vault, 180, coffer), 'vault', smooth_angle=60)
    mod(v, 'SOLIDIFY', thickness=.8, offset=1)
    cut(ob, rough_cutter((18, 18, 18), (11.0, -15.5, zd + 10.5), (.4, .3, .7), 1.9, .22, 91))
    cut(v, rough_cutter((16, 16, 16), (11.0, -15.5, zd + 10.0), (.4, .3, .7), 1.7, .3, 92))
    fin = to_obj(lathe([(3.0, zd + H - .5), (3.2, zd + H + .4), (2.2, zd + H + .8), (1.5, zd + H + 1.8), (1.9, zd + H + 2.6), (1.2, zd + H + 3.3), (.55, zd + H + 5), (.35, zd + H + 8), (0, zd + H + 10.5)], 40, metal=1.0), 'fin')
    ob = join([ob, v, fin], 'rotunda_dome')

    def dent(v, n):
        return fbm(v, .10, 3, 4) * .35
    displace(ob, dent)
    finish(P, 'rotunda_dome', ob, (26000, 6000, 1200), ao=7, ground=False, angle=70)

    # armillary rings, unit radius
    for nm, w, d in (('ring_a', .052, .030), ('ring_b', .036, .036)):
        g = Geo()
        g.merge(lathe([(1 - d, -w), (1 + d, -w)], 128, metal=1.0))
        g.merge(lathe([(1 + d, -w), (1 + d, w)], 128, metal=1.0, relief=2, glow=1.0, repeat=6))
        g.merge(lathe([(1 + d, w), (1 - d, w)], 128, metal=1.0))
        g.merge(lathe([(1 - d, w), (1 - d, -w)], 128, metal=1.0, relief=2, glow=1.0, repeat=6))
        for i in range(24):
            a = i / 24 * TAU
            L = .05 if i % 6 else .10
            g.merge(block((L, .014, .016), 1, i, 0, 0, metal=1.0, bevel=.003), xform((np.cos(a) * (1 + d + L / 2), np.sin(a) * (1 + d + L / 2), 0), (0, 0, a)))
        finish(P, nm, g, (3600, 1400, 500), ao=.2, ground=False)


def amphitheater(P):
    """Bowl centred on the origin, opening toward -Y. Orchestra floor at z=0."""
    g = Geo()
    rng = np.random.default_rng(31)
    rows = 15
    span0, span1 = np.radians(-28), np.radians(208)

    def floors(k):
        f = Geo()
        n = 96 // k
        f.merge(lathe([(12.1, -.6), (12.1, .12), (10.2, .16)], n))
        f.merge(lathe([(10.2, .16), (8.8, .16)], n, relief=2, glow=1.0, repeat=6))
        f.merge(lathe([(8.8, .16), (3.2, .18)], n))
        f.merge(lathe([(3.2, .18), (2.2, .18)], n, relief=1, repeat=2))
        f.merge(lathe([(2.2, .18), (0, .18)], n))
        bed = [(12.0, -1.5), (12.0, .2)]                    # stepped bed, so a lost seat leaves a ledge and joints stay shallow
        for q in range(rows):
            bed += [(12.42 + 1.42 * q, .52 + .66 * q), (13.80 + 1.42 * q, .54 + .66 * q)]
        f.merge(lathe(bed + [(35.4, 9.7), (35.6, -3.0)], n, a0=span0 - .02, a1=span1 + .02, flip=True))
        return f
    aisles = np.linspace(span0, span1, 6)[1:-1]
    for k in range(rows):
        r0 = 12.4 + 1.42 * k
        z = .30 + .66 * k
        arc = span1 - span0
        n = int(arc * r0 / 3.0)
        for i in range(n):
            a = span0 + arc * (i + .5) / n
            if np.min(np.abs(a - aisles)) * r0 < .95:
                continue
            if noise(np.array([[np.cos(a) * r0 * .11, np.sin(a) * r0 * .11, 3.0]]), 1, 5)[0] > .42:
                continue
            w = arc * (r0 + .7) / n - .03
            j = rng.normal(0, .014, 3)
            seat = block((w, 1.5, .80), 1.0, int(rng.integers(1e6)), .035, .2)
            for q in seat.v:                                    # a wedge, so neighbours meet along the curve
                q[:, 0] *= 1 + q[:, 1] / (r0 + .7)
            g.merge(seat, xform((np.cos(a) * (r0 + .7) + j[0], np.sin(a) * (r0 + .7) + j[1], z - .04 + j[2]), (rng.normal(0, .007), rng.normal(0, .006), a - np.pi / 2)))
        for a in aisles:
            for h in range(2):
                g.merge(block((1.7, .74, .36), 1.0, k * 9 + h, .02, .1), xform((np.cos(a) * (r0 + .35 + .7 * h), np.sin(a) * (r0 + .35 + .7 * h), z - .18 + .34 * h), (0, 0, a - np.pi / 2)))
    # stage building
    st = Geo()
    st.merge(block((26, 4.4, 1.5), 1.4, 5, .04, .2, {'+y': (1, 2.2), '-y': (1, 2.2)}), xform((0, 0, .75)))
    for i in range(8):
        x = -11.2 + 3.2 * i
        br = i in (2, 5, 6)
        c = column_geo(12, 1, 60, top=4.2 + i * .4 if br else None, seed=i)
        if br:
            zt = 4.2 + i * .4
            c.merge(lathe([(.93, zt), (.5, zt + .15), (0, zt)], 40))
        st.merge(c, xform((x, -.6, 1.5), (0, 0, 0), .56))
    st.merge(entab_geo(6.6, 1.3, 7, 3, s=.6), xform((-9.6, -.6, 8.2)))
    st.merge(entab_geo(4.0, 1.3, 8, 3, s=.6), xform((0, -.6, 8.2)))
    st.merge(ashlar(26, 7.6, 1.0, 71, 1.25, lambda x: 5.6 + 1.9 * np.sin(x * .33 + .6), res=1.1, relief_course=(3, 2)), xform((0, -2.6, 1.5)))
    g.merge(st, xform((0, -15.0, -.1)))
    finish(P, 'amphitheater', g, (42000, 10000, 2200), ao=6, weather=.02, ground=0.0, floor=floors)


def bridge(P):
    """44 m three-arch bridge along X, deck top at z = 1.1, piers reach z = -9."""
    g = Geo()
    L, W = 46.0, 4.6
    nx = 70
    x = np.linspace(-L / 2, L / 2, nx)
    span = 11.4
    piers = [-span, 0, span]
    under = np.full(nx, -9.0)
    for c in (-1.5 * span, -.5 * span, .5 * span, 1.5 * span):
        m = np.abs(x - c) < span / 2 - .95
        under[m] = np.maximum(under[m], -5.4 + np.sqrt(np.maximum(0, (span / 2 - .95) ** 2 - (x[m] - c) ** 2)) * 1.12)
    camber = lambda q: .55 * (1 - (q / (L / 2)) ** 2)
    top = .75 + camber(x)
    nz = 9
    for sg in (-1, 1):
        T = np.linspace(0, 1, nz)
        X = np.repeat(x[:, None], nz, 1)
        Z = under[:, None] + (top - under)[:, None] * T[None]
        Y = np.full_like(X, sg * W / 2 * .96)
        # block joints pressed into the face
        Y -= sg * .06 * ((np.abs(np.sin(Z * 2.4)) < .10) | (np.abs(np.sin(X * 1.35 + np.floor(Z * 2.4 / np.pi) * 1.57)) < .07))
        g.add(np.stack([X, Y, Z], -1).reshape(-1, 3), (grid_faces(nx, nz) if sg < 0 else grid_faces(nx, nz)[:, ::-1]))
    Yb = np.linspace(-1, 1, 6) * W / 2 * .96
    X, Y = np.meshgrid(x, Yb, indexing='ij')
    g.add(np.stack([X, Y, np.repeat(under[:, None], 6, 1)], -1).reshape(-1, 3), grid_faces(nx, 6)[:, ::-1])
    rng = np.random.default_rng(2)
    n = 24
    for i in range(n):
        cx = -L / 2 + (i + .5) * L / n
        for s in (-1, 1):
            g.merge(block((L / n - .03, W / 2 - .02, .34), .9, int(rng.integers(1e6)), .03, .12),
                    xform((cx, s * W / 4, .94 + camber(cx) + rng.normal(0, .015)), (rng.normal(0, .01), rng.normal(0, .01), 0)))
            if rng.random() > .13:
                g.merge(block((L / n - .03, .42, 1.05), .7, int(rng.integers(1e6)), .03, .18, {'-y': (3, .25), '+y': (3, .25)}),
                        xform((cx, s * (W / 2 - .1), 1.6 + camber(cx)), (rng.normal(0, .015), 0, 0)))
    for c in piers:
        g.merge(block((2.5, W + 1.5, 3.2), .9, int(c + 40), .06, .3), xform((c, 0, -7.6)))
        for s in (-1, 1):
            g.merge(lathe([(.62, 1.6), (.7, 2.0), (.34, 2.3), (.26, 3.9), (.44, 4.2), (.8, 4.4), (.86, 4.7), (.5, 4.72), (.36, 4.45)], 20, metal=1.0), xform((c, s * (W / 2 - .1), camber(c))))
    finish(P, 'bridge', g, (17000, 4200, 760), ao=5, weather=.03, ground=False)


def road(P):
    """8.4 x 10 m avenue slab along X with a glowing channel."""
    g = Geo()
    rng = np.random.default_rng(5)
    for i in range(4):
        for s in (-1, 1):
            for k in range(2):
                y0, y1 = (.8, 2.9) if k == 0 else (2.9, 4.6)
                g.merge(block((2.1 - .04, y1 - y0 - .04, .5), .9, int(rng.integers(1e6)), .03, .14),
                        xform((-3.15 + 2.1 * i, s * (y0 + y1) / 2, -.25 + rng.normal(0, .022)), (rng.normal(0, .008), rng.normal(0, .008), 0)))
        for s in (-1, 1):
            g.merge(block((2.07, .55, .75), .8, int(rng.integers(1e6)), .03, .16), xform((-3.15 + 2.1 * i, s * 4.9, -.12)))
    v = np.array([[-4.2, -.8, -.10], [4.2, -.8, -.10], [4.2, .8, -.10], [-4.2, .8, -.10]])
    g.add(v, [[0, 1, 2, 3]], relief=2, glow=1.0, uv=[[[0, 0], [.65, 0], [.65, 1], [0, 1]]])
    finish(P, 'road', g, (2400, 520, 90), ao=2.0, weather=.012, ground=-.55)


def props(P):
    # lore stele
    def stele():
        g = Geo()
        g.merge(block((3.6, 2.3, .7), .6, 1, .03, .14), xform((0, 0, .35)))
        g.merge(block((3.0, 1.7, .5), .6, 2, .02, .1, {'-y': (1, .75)}), xform((0, 0, .95)))
        n, m = 15, 22
        def side(x, z):
            t = z / 5.2
            w = 1.2 * (1 - .13 * t)
            return x * w, 1.2 + z + .55 * np.sqrt(np.maximum(0, 1 - x ** 2)) * (t > .999)
        xs, zs = np.linspace(-1, 1, n), np.linspace(0, 5.2, m)
        for sg in (-1, 1):
            X, Z = np.meshgrid(xs, zs, indexing='ij')
            x2, z2 = side(X, Z)
            Y = np.full_like(X, sg * .42)
            f = grid_faces(n, m)
            g.add(np.stack([x2, Y, z2], -1).reshape(-1, 3), f if sg < 0 else f[:, ::-1])
        edge = [(-1, z) for z in zs] + [(x, 5.2) for x in xs[1:-1]] + [(1, z) for z in zs[::-1]]
        E = np.array([side(np.array(a), np.array(b)) for a, b in edge], float)
        k = len(E)
        v = np.concatenate([np.stack([E[:, 0], np.full(k, y), E[:, 1]], 1) for y in (-.42, 0, .42)])
        f = []
        for r in range(2):
            for i in range(k - 1):
                f.append([r * k + i, r * k + i + 1, (r + 1) * k + i + 1, (r + 1) * k + i])
        g.add(v, np.array(f)[:, ::-1])
        for i in range(5):
            z0 = 1.75 + i * .88
            w = 1.2 * (1 - .13 * (z0 - 1.2) / 5.2) * .88
            for sg in (-1, 1):
                q = np.array([[-w, sg * .435, z0], [w, sg * .435, z0], [w * .985, sg * .435, z0 + .62], [-w * .985, sg * .435, z0 + .62]])
                u0 = i * .19
                uv = [[[u0, 0], [u0 + .42, 0], [u0 + .42, 1], [u0, 1]]]
                fc = [[0, 1, 2, 3]] if sg < 0 else [[1, 0, 3, 2]]
                g.add(q, fc, relief=2, glow=1.0, uv=uv)
        return g
    finish(P, 'stele', stele(), (3200, 900, 220), ao=2.0, weather=.02)

    # conduit altar: stepped base and four orichalcum claws
    g = Geo()
    ring = lambda k: lathe([(3.5, -.4), (3.5, .45), (3.3, .55)], 56 // k).merge(lathe([(3.3, .55), (2.75, .55)], 56 // k, relief=2, glow=1.0, repeat=4))
    g.merge(lathe([(2.75, .55), (2.7, 1.05), (2.2, 1.12), (2.05, 1.3), (1.5, 1.45), (1.25, 2.1), (1.35, 2.6), (1.75, 2.9)], 56))
    g.merge(lathe([(1.75, 2.9), (1.95, 3.0), (1.95, 3.3), (1.2, 3.35), (.9, 3.1), (0, 3.05)], 56, metal=1.0))
    for i in range(4):
        a = i / 4 * TAU + .4
        t = np.linspace(0, 1, 16)
        r = 1.8 + 1.15 * np.sin(t * np.pi * .86) - .5 * t
        z = 3.1 + 4.7 * t
        w = .30 * (1 - t) ** .7 + .03
        ns = 8
        ph = np.arange(ns) / ns * TAU
        R = r[:, None] + np.cos(ph)[None] * w[:, None]
        T = np.sin(ph)[None] * w[:, None] * .75
        v = np.stack([np.cos(a) * R - np.sin(a) * T, np.sin(a) * R + np.cos(a) * T, np.repeat(z[:, None], ns, 1)], -1)
        v = v.transpose(1, 0, 2).reshape(-1, 3)
        g.add(v, grid_faces(ns, 16, True), metal=1.0)
    finish(P, 'altar', g, (5200, 1300, 300), ao=2.5, weather=.015, floor=ring)

    # light-trial mirror: pedestal + disc (disc centred on its pivot)
    g = Geo()
    g.merge(lathe([(1.9, -.4), (1.9, .4), (1.7, .5), (1.2, .7), (1.0, 1.4), (1.1, 1.8), (1.5, 2.0), (1.5, 2.3), (.4, 2.35), (0, 2.35)], 40))
    for s in (-1, 1):
        g.merge(block((.3, .34, 2.6), .5, 3, .01, .03, metal=1.0), xform((s * 2.15, 0, 3.7)))
    g.merge(block((4.6, .4, .34), .5, 4, .01, .03, metal=1.0), xform((0, 0, 2.5)))
    finish(P, 'mirror_base', g, (2000, 700, 200), ao=2, weather=.01)
    g = Geo()
    ang = xform((0, 0, 0), (np.pi / 2, 0, 0))
    g.merge(lathe([(0, .10), (1.55, .16), (1.62, .16)], 64, flip=True, metal=1.0), ang)
    g.merge(lathe([(1.62, .16), (2.0, .16)], 64, flip=True, metal=1.0, relief=2, glow=1.0, repeat=4), ang)
    g.merge(lathe([(2.0, .16), (2.05, 0), (2.0, -.16), (1.0, -.28), (0, -.34)], 64, flip=True, metal=1.0), ang)
    finish(P, 'mirror_disc', g, (2200, 800, 240), ao=.6, ground=False)

    # race hoop, 4.6 m radius, facing Y
    g = Geo()
    R = 4.6
    for a0, a1, rel in ((0, 1, 0),):
        pass
    tor = lathe([(R - .34, -.34), (R + .34, -.34)], 72, metal=1.0)
    tor.merge(lathe([(R + .34, -.34), (R + .34, .34)], 72, metal=1.0, relief=1, repeat=5))
    tor.merge(lathe([(R + .34, .34), (R - .34, .34)], 72, metal=1.0, relief=2, glow=1.0, repeat=5))
    tor.merge(lathe([(R - .34, .34), (R - .34, -.34)], 72, metal=1.0))
    g.merge(tor, ang)
    for i in range(4):
        a = i / 4 * TAU + TAU / 8
        g.merge(block((1.3, .9, .9), .5, i, .02, .1, metal=1.0), xform((np.cos(a) * (R + .3), 0, np.sin(a) * (R + .3)), (0, -a, 0)))
    finish(P, 'hoop', g, (2400, 900, 260), ao=1.0, ground=False)

    # avenue lamp
    g = Geo()
    g.merge(block((1.3, 1.3, .5), .5, 8, .02, .1), xform((0, 0, .25)))
    g.merge(lathe([(.42, .5), (.36, .8), (.27, 1.2), (.24, 3.6), (.30, 4.0), (.42, 4.2)], 24, flutes(10, .1, .8, 3.9)))
    g.merge(lathe([(.30, 4.2), (.75, 4.45), (.95, 4.8), (.98, 4.95), (.86, 4.95), (.6, 4.6), (0, 4.5)], 28, metal=1.0))
    finish(P, 'lamp', g, (1100, 340, 90), ao=1.5, weather=.01)

    # collectable relics
    def amphora(h=1.7):
        pr = [(0, 0), (.10, 0), (.12, .06), (.09, .12), (.22, .34), (.40, .70), (.46, 1.0), (.42, 1.26), (.26, 1.42), (.15, 1.50), (.13, 1.68), (.21, 1.76), (.20, 1.80), (.12, 1.78)]
        g = lathe(pr[:6], 32)
        g.merge(lathe([(.40, .70), (.46, 1.0)], 32, relief=3, repeat=1))
        g.merge(lathe(pr[6:], 32))
        for s in (-1, 1):
            t = np.linspace(0, 1, 12)
            x = s * (.40 - .27 * t + .19 * np.sin(t * np.pi))
            z = 1.24 + .42 * t + .05 * np.sin(t * np.pi)
            ph = np.arange(6) / 6 * TAU
            v = np.stack([x[None] + np.cos(ph)[:, None] * .035, np.sin(ph)[:, None] * .05 + 0 * x[None], z[None] + np.sin(ph)[:, None] * 0], -1).reshape(-1, 3)
            g.add(v, grid_faces(6, 12, True))
        return g
    finish(P, 'amphora', amphora(), (1500, 500, 140), ao=.8)
    g = Geo()
    g.merge(lathe([(0, .07), (.30, .075), (.34, .05), (.38, .05)], 48, flip=True, metal=1.0), ang)
    g.merge(lathe([(.38, .05), (.60, .05)], 48, flip=True, metal=1.0, relief=2, glow=1.0, repeat=2), ang)
    g.merge(lathe([(.60, .05), (.66, .08), (.72, .06), (.74, 0), (.72, -.06), (.60, -.05), (.3, -.06), (0, -.07)], 48, flip=True, metal=1.0), ang)
    finish(P, 'medallion', g, (1300, 500, 160), ao=.3, ground=False)
    # relic mask
    n = 40
    u, w = np.linspace(-1, 1, n), np.linspace(-1, 1, n)
    U, V = np.meshgrid(u, w, indexing='ij')
    sq = np.maximum(np.abs(U), np.abs(V)) / (np.hypot(U, V) + 1e-9)
    X, Z = U * sq, V * sq
    r2 = X ** 2 + Z ** 2
    y = -.42 * np.sqrt(np.clip(1.0 - r2 * .96, 0, 1))
    y -= .16 * np.exp(-((X / .11) ** 2 + ((Z - .02) / .26) ** 2))                      # nose
    y -= .07 * np.exp(-((np.abs(X) - .34) / .20) ** 2 - ((Z - .33) / .06) ** 2)         # brow
    y += .13 * np.exp(-((np.abs(X) - .33) / .13) ** 2 - ((Z - .18) / .075) ** 2)        # eyes
    y -= .06 * np.exp(-(X / .24) ** 2 - ((Z + .42) / .05) ** 2) - .05 * np.exp(-(X / .22) ** 2 - ((Z + .46) / .022) ** 2)
    y -= .05 * np.exp(-((np.abs(X) - .42) / .16) ** 2 - ((Z + .10) / .16) ** 2)
    y -= .05 * smooth(-.55, -.95, Z) * (1 + np.sin(X * 26)) * .5
    v = np.stack([X * .52, y * .52, Z * .70], -1).reshape(-1, 3)
    g = Geo().add(v, grid_faces(n, n), metal=1.0)
    ob = to_obj(g, 'mask', smooth_angle=60)
    mod(ob, 'SOLIDIFY', thickness=.04)
    finish(P, 'mask', ob, (2600, 900, 260), ao=.3, ground=False, angle=60)


def abyss(P):
    # black smoker chimneys
    for k in range(2):
        rng = np.random.default_rng(40 + k)
        obs = []
        for i in range(5):
            h = (9, 6.5, 5, 3.6, 2.6)[i] * rng.uniform(.9, 1.2)
            r = h * .10
            z = np.linspace(-.5, h, 22)
            pr = [(0, -.5)] + [(r * (1.7 - 1.0 * (q + .5) / h) + .05, q) for q in z] + [(r * .42, h + .05), (r * .3, h - .8), (0, h - .9)]
            o = to_obj(lathe(pr, 26), 'ch')
            a, d = rng.random() * TAU, (0, 1.5, 1.8, 2.3, 2.6)[i]
            v = get_v(o)
            v[:, 0] += .07 * v[:, 2] * np.sin(a) + np.cos(a) * d
            v[:, 1] += .06 * v[:, 2] * np.cos(a) + np.sin(a) * d
            set_v(o, v)
            obs.append(o)
        ob = join(obs, f'smoker_{"ab"[k]}')
        remesh(ob, .16)
        def knob(v, n):
            f1, f2, _ = cell(v, 1.1, k)
            return (.6 - f1) * .30 + fbm(v, .8, 4, 3 + k, ridged=True) * .16
        displace(ob, knob)
        finish(P, f'smoker_{"ab"[k]}', ob, (5200, 1300, 260), ao=2.5, angle=70, ground=0.0)
    # whale-fall: skull, vertebrae and ribs along X
    g = Geo()
    obs = []
    for i in range(26):
        x = -14 + i * 1.18
        s = .62 * (1 - abs(i - 9) / 30)
        o = to_obj(lathe([(0, -.5), (.8, -.5), (.62, 0), (.8, .5), (0, .5)], 14), 'v')
        M = xform((x, 0, 1.4 + .9 * np.sin(i / 25 * np.pi)), (0, np.pi / 2, 0), s * 1.25)
        set_v(o, get_v(o) @ M[:3, :3].T + M[:3, 3])
        obs.append(o)
        for sg, ang_ in ((0, 0), (-1, 1.3), (1, -1.3)):
            b = to_obj(block((.22, .18, 1.5 * s + .3), .4, i, .01, .02), 'sp')
            M = xform((x + .1, np.sin(-ang_) * .8 * s * 1.3, 1.4 + .9 * np.sin(i / 25 * np.pi) + np.cos(ang_) * .8 * s * 1.3), (ang_, .25, 0))
            set_v(b, get_v(b) @ M[:3, :3].T + M[:3, 3])
            obs.append(b)
        if 3 <= i <= 15:
            for sg in (-1, 1):
                if (i * 7 + sg) % 11 == 3:
                    continue
                t = np.linspace(0, 1, 18)
                H = 4.6 * np.sin((i - 1) / 16 * np.pi) + .8
                a = t * 2.5
                y = sg * (np.sin(a) * H * .78 + .3)
                z = 1.6 + .9 * np.sin(i / 25 * np.pi) + (np.cos(a) - 1) * -H * .62 * 1 + 0
                z = np.maximum(z * 1.0, 0) if False else z
                xx = x + t * .9
                w = .21 * (1 - .45 * t)
                ph = np.arange(8) / 8 * TAU
                v = np.stack([xx[None] + np.cos(ph)[:, None] * w * 1.5, y[None] + np.sin(ph)[:, None] * w * .3, z[None] + np.sin(ph)[:, None] * w], -1).reshape(-1, 3)
                gg = Geo().add(v, grid_faces(8, 18, True))
                obs.append(to_obj(gg, 'r'))
    ob = join(obs, 'skeleton')
    remesh(ob, .10, 1)
    displace(ob, lambda v, n: fbm(v, 1.3, 3, 9) * .07)
    finish(P, 'skeleton', ob, (12000, 3000, 520), ao=2, angle=80, ground=0.0)


GROUPS = dict(arch=[columns, beams, arches, walls], city=[temples, amphitheater, plinth], hub=[rotunda, bridge], props=[road, props, abyss])


def main():
    for name in sys.argv[1:] or GROUPS:
        reset()
        P = Pack(name)
        for fn in GROUPS[name]:
            fn(P)
        P.write()


if __name__ == '__main__':
    main()
