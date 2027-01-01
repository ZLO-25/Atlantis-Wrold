"""Sea fans, weeds, small animals, rocks and crystals. Corals and sponges live in reef.py.

Organic meshes reuse the vertex colour slots of kit.py with a different meaning:
  R ambient occlusion, G root-to-tip gradient, B glow, A sway weight (0 stiff .. 1 free tip)
Rocks and crystals keep the architecture meaning (R AO, G metal, B glow, A relief).
"""
from __future__ import annotations

import sys

import bpy
import numpy as np

from kit import TAU, Geo, Pack, bake_ao, cell, decimate, displace, dup, fbm, get_n, get_v, grid_faces, join, lathe, mod, noise, remesh, reset, set_v, shade, smooth, to_obj, xform
from statue import tubes


def unit(v):
    v = np.asarray(v, float)
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


def grown(ramp, sway=0.0, glow=0.0, low=0.0, high=1.0):
    """Vertex paint: G = height ramp between low and high (metres), A = sway."""
    def fn(p, n, c):
        t = ramp(p) if callable(ramp) else np.clip((p[:, 2] - low) / max(1e-3, high - low), 0, 1)
        g = glow(p, t) if callable(glow) else glow * t
        s = sway(p, t) if callable(sway) else sway * t
        return np.stack([c[:, 0], t, np.broadcast_to(g, t.shape), np.broadcast_to(s, t.shape)], 1)
    return fn


# ---------------------------------------------------------------- corals
def fan(P):
    """Gorgonian: a flat net grown by space colonisation."""
    rng = np.random.default_rng(2)
    n = 3000
    a = rng.uniform(-1.25, 1.25, n)
    r = np.sqrt(rng.random(n)) * 1.7 * (1 - .18 * np.abs(a)) * (1 + .1 * np.sin(a * 5))
    food = np.stack([np.sin(a) * r, .12 + np.cos(a) * r], 1)
    food = food[food[:, 1] > .25]
    nodes = [np.array([0, 0.0])]
    par = [-1]
    for i in range(6):
        nodes.append(np.array([.01 * i, .07 * (i + 1)])); par.append(i)
    step = .042
    for _ in range(95):
        N = np.array(nodes)
        if not len(food):
            break
        D = np.linalg.norm(food[:, None] - N[None], axis=2)
        near = D.argmin(1)
        grow = {}
        for f, j, dd in zip(food, near, D.min(1)):
            if dd < .45:
                grow.setdefault(j, []).append(unit(f - N[j]))
        for j, ds in grow.items():
            d = unit(np.mean(ds, 0) + rng.normal(size=2) * .12)
            nodes.append(N[j] + d * step); par.append(int(j))
        N = np.array(nodes)
        food = food[np.linalg.norm(food[:, None] - N[None], axis=2).min(1) > .050]
    N = np.array(nodes)
    par = np.array(par)
    load = np.ones(len(N))
    for i in range(len(N) - 1, 0, -1):
        load[par[i]] += load[i]
    rad = .0050 * load ** .36
    P3 = np.stack([N[:, 0], .16 * np.sin(N[:, 0] * 2.0) + .06 * noise(np.concatenate([N, N[:, :1] * 0], 1), 2.2, 3), N[:, 1]], 1)
    kids = {}
    for i in range(1, len(N)):
        kids.setdefault(par[i], []).append(i)
    # chains between forks
    chains = []
    def walk(s, first):
        c = [s, first]
        while len(kids.get(c[-1], [])) == 1:
            c.append(kids[c[-1]][0])
        chains.append(c)
        for k in kids.get(c[-1], []):
            walk(c[-1], k)
    sys.setrecursionlimit(5000)
    walk(0, kids[0][0])
    paths = [(P3[c], np.maximum(rad[c], .0075)) for c in chains]
    for lod, seg, minr in ((0, 4, .0065), (1, 3, .010), (2, 3, .016)):
        g = Geo()
        for c in chains:
            cc = c if lod == 0 else ([c[0], c[len(c) // 2], c[-1]] if lod == 1 and len(c) > 3 else [c[0], c[-1]])
            if lod and load[c[1]] < (3 if lod == 1 else 14):
                continue
            q, rr = P3[cc], np.maximum(rad[cc], minr)
            if len(cc) == 2:
                q, rr = np.stack([q[0], q.mean(0), q[1]]), np.array([rr[0], rr.mean(), rr[1]])
            g.merge(tubes([(q, rr)], seg))
        ob = to_obj(g, 'fan', weld=0, smooth_angle=0)
        if lod < 2:
            bake_ao(ob, .3, 24)
        print('  coral_fan', P.put(f'coral_fan_L{lod}', ob, grown(None, lambda p, t: t * .55, low=0, high=1.8)))
        bpy.data.objects.remove(ob, do_unlink=True)


def lettuce(P):
    """Foliose plate coral: overlapping whorls."""
    rng = np.random.default_rng(14)
    obs = []
    for k in range(11):
        a, d = k * 2.4, .10 + .42 * np.sqrt(k / 11)
        nu, nv = 44, 12
        u = np.linspace(-1.9, 1.9, nu)
        v = np.linspace(0, 1, nv)
        U, Vv = np.meshgrid(u, v, indexing='ij')
        R = rng.uniform(.5, .85)
        rr = R * (.12 + Vv * (1 + .10 * np.sin(U * 6 + k) + .05 * np.sin(U * 13)))
        z = .06 + .55 * Vv ** 1.5 * (1 - .25 * k / 11) + .07 * Vv ** 2 * np.sin(U * 7 + k * 2)
        p = np.stack([np.cos(U) * rr, np.sin(U) * rr, z], -1).reshape(-1, 3)
        c, s = np.cos(a), np.sin(a)
        p = p @ np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]]) + (c * d, s * d, -.04 + .05 * (k % 3))
        o = to_obj(Geo().add(p, grid_faces(nu, nv)), 'w', weld=0, smooth_angle=0)
        mod(o, 'SOLIDIFY', thickness=.032, offset=0)
        obs.append(o)
    ob = join(obs, 'coral_plate')
    displace(ob, lambda v, n: .012 * noise(v, 8, 2))
    bake_ao(ob, .5, 40)
    P.lods('coral_plate', ob, (None, 3400, 800), paint=grown(lambda p: smooth(.15, .95, np.hypot(p[:, 0], p[:, 1]) * .6 + p[:, 2] * .8)))


# ---------------------------------------------------------------- soft life
def kelp(P):
    """Giant kelp, 18 m: three stipes from one holdfast, every blade carried by a gas float and combed out by the same current (+X). Sway weight grows with height."""
    for name, seed, H in (('kelp', 3, 18.0), ('kelp_b', 11, 13.0)):
        for lod, (nst, blades, nu, nv, seg) in enumerate(((44, (40, 28, 18), 22, 5, 6), (18, (26, 17, 10), 8, 3, 3), (8, (14, 8, 4), 4, 2, 3))):
            rng = np.random.default_rng(seed)
            g = Geo()
            stipes = []
            for j, (k0, hh) in enumerate(((0, 1.0), (2.2, .80), (4.3, .55))):
                h = H * hh
                ph = rng.random(3) * TAU
                am = rng.uniform(.25, .55)
                def cx(z, h=h, ph=ph, am=am, k0=k0):
                    u = np.asarray(z) / h
                    gr = smooth(0, .25, u)
                    return np.stack([.08 * np.cos(k0) + 2.1 * (h / 18) * u ** 1.7 + gr * am * np.sin(z * .36 + ph[0]) + gr * .12 * np.sin(z * 1.1 + ph[1]),
                                     .08 * np.sin(k0) + gr * (np.sin(k0) * .9 * u + am * np.cos(z * .31 + ph[2])), z * (1 - .05 * u)], -1)
                stipes.append((cx, h))
                t = np.linspace(0, 1, nst)
                g.merge(tubes([(cx(t * h), .034 * (1 - .6 * t))], seg))
                last = .02
                for k in range(blades[j]):
                    last += rng.exponential(.96 / blades[j]) * .85 + .15 * .96 / blades[j]
                    f = last % 1 if last > 1 else last
                    z = h * np.clip(f, .03, 1)
                    a = k * 2.39996 + rng.normal(0, .7)
                    L = (.75 + .75 * np.sin(np.clip(f, 0, 1) * np.pi)) * rng.uniform(.55, 1.5)
                    W = .155 * rng.uniform(.75, 1.25) * (1 if lod < 2 else 1.5) * min(1, L + .1)
                    o = cx(np.array(z))
                    d0 = np.array([np.cos(a) * .9 + .25, np.sin(a) * .9, rng.uniform(.1, .9)])
                    d1 = np.array([1.0, .35 * np.sin(a) + rng.normal(0, .18), rng.uniform(-1.1, .1)])
                    u, v = np.linspace(0, 1, nu), np.linspace(-1, 1, nv)
                    t = np.linspace(0, 1, 24)
                    mixk = smooth(0, .8, t)[:, None]
                    T = d0 * (1 - mixk) + d1 * mixk + np.stack([0 * t, .25 * np.sin(t * 5 + k), .30 * np.sin(t * 6.5 + k * 1.7)], 1) * t[:, None]
                    T /= np.linalg.norm(T, axis=1)[:, None]
                    line = np.concatenate([np.zeros((1, 3)), np.cumsum((T[1:] + T[:-1]) / 2 * (L / 23), 0)])
                    roll, twist = rng.uniform(.3, 1.35) * rng.choice([-1, 1]), rng.uniform(-1.3, 1.3)
                    U, Vv = np.meshgrid(u, v, indexing='ij')
                    P0 = np.stack([np.interp(u, t, line[:, i]) for i in range(3)], 1)
                    Tu = np.stack([np.interp(u, t, T[:, i]) for i in range(3)], 1)
                    sd = np.cross([0, 0, 1.0], Tu)
                    sd /= np.linalg.norm(sd, axis=1)[:, None]
                    nn = np.cross(Tu, sd)
                    ang = roll + twist * u
                    S1 = sd * np.cos(ang)[:, None] + nn * np.sin(ang)[:, None]
                    N1 = -sd * np.sin(ang)[:, None] + nn * np.cos(ang)[:, None]
                    w = W * np.clip(np.sin(np.pi * np.clip(U ** .55 * .97 + .03, 0, 1)), 0, 1) ** .85
                    p1, p2 = rng.random(2) * TAU
                    wave = .034 * np.sin(U * L * 15 + p1 + Vv * .9) + .014 * np.sin(U * L * 27 + p2 - Vv * 1.4)
                    ruff = (wave * np.abs(Vv) ** 1.5 + .028 * (1 - Vv ** 2)) * np.clip(w / W * 1.2, 0, 1) * (lod < 2)
                    pp = o + P0[:, None] + S1[:, None] * (Vv * w)[..., None] + N1[:, None] * ruff[..., None]
                    g.add(pp.reshape(-1, 3), grid_faces(nu, nv), uv=np.stack([U.ravel(), (Vv.ravel() + 1) / 2], 1)[grid_faces(nu, nv)])
                    if lod == 0:
                        b = lathe([(.002, 0), (.022, .02), (.040, .08), (.030, .15), (.008, .20)], 7, flip=False)
                        M = np.eye(4)
                        dz = unit(d0)
                        M[:3, 2], M[:3, 0] = dz, sd[0]
                        M[:3, 1] = np.cross(M[:3, 2], M[:3, 0])
                        M[:3, 3] = o - dz * .02
                        g.merge(b, M)
            if lod == 0:
                for k in range(16):                  # holdfast
                    a = k * 2.4
                    tt = np.linspace(0, 1, 7)
                    R = rng.uniform(.22, .42)
                    g.merge(tubes([(np.stack([np.cos(a + .6 * tt) * (.05 + R * tt), np.sin(a + .6 * tt) * (.05 + R * tt), .26 * (1 - tt) ** 1.5 - .04], 1), .022 * (1 - .5 * tt))], 5))
            ob = to_obj(g, name, weld=0, smooth_angle=0)
            if lod < 2:
                bake_ao(ob, .5, 16)
            def paint(p, n, c, H=H, stipes=stipes):
                near = np.min([np.hypot(*(p - cx(np.clip(p[:, 2], 0, h)))[:, :2].T) for cx, h in stipes], 0)
                t = np.clip(p[:, 2] / H, 0, 1)
                return np.stack([.35 + .65 * c[:, 0], np.clip(near / 1.2, 0, 1), 0 * t, t], 1)
            print('  ' + name, P.put(f'{name}_L{lod}', ob, paint))
            bpy.data.objects.remove(ob, do_unlink=True)


def seagrass(P):
    for lod, (count, nu) in enumerate(((46, 7), (22, 4), (10, 3))):
        rng = np.random.default_rng(5)
        g = Geo()
        for k in range(count):
            a, d = k * 2.4, .42 * np.sqrt(k / count)
            H = rng.uniform(.45, 1.0)
            W = (.016 if lod == 0 else .026 if lod == 1 else .042) * rng.uniform(.8, 1.2)
            u = np.linspace(0, 1, nu)
            f = rng.random() * TAU
            lean = unit(rng.normal(size=2)) * rng.uniform(.1, .42)
            c = np.stack([np.cos(a) * d + lean[0] * u ** 1.8 * H, np.sin(a) * d + lean[1] * u ** 1.8 * H, H * u * (1 - .12 * u)], 1)
            s = np.array([np.cos(f), np.sin(f), 0])
            w = W * np.clip(1.1 - u ** 4, .05, 1)
            g.add(np.stack([c - s * w[:, None], c + s * w[:, None]], 1).reshape(-1, 3), grid_faces(nu, 2))
        ob = to_obj(g, 'seagrass', weld=0, smooth_angle=0)
        if lod < 2:
            bake_ao(ob, .25, 16)
        print('  seagrass', P.put(f'seagrass_L{lod}', ob, grown(None, lambda p, t: t, low=0, high=.95)))
        bpy.data.objects.remove(ob, do_unlink=True)


def critters(P):
    # starfish
    nu, nv = 100, 9
    a = np.arange(nu) / nu * TAU
    v = np.linspace(0, 1, nv)
    A, Vv = np.meshgrid(a, v, indexing='ij')
    arm = .30 + .70 * np.abs(np.cos(A * 2.5)) ** 3.6
    bend = A + .10 * np.sin(A * 2 + 1) * Vv
    r = .42 * arm * Vv
    z = .085 * (1 - Vv ** 2.2) * (.55 + .45 * arm) 
    p = np.stack([np.cos(bend) * r, np.sin(bend) * r, z], -1).reshape(-1, 3)
    ob = to_obj(Geo().add(p, grid_faces(nu, nv, True)[:, ::-1]), 'starfish', smooth_angle=0)
    displace(ob, lambda q, n: .010 * np.clip(noise(q, 26, 2), 0, 1))
    bake_ao(ob, .2, 24)
    P.lods('starfish', ob, (None, 420, 120), paint=grown(lambda q: np.hypot(q[:, 0], q[:, 1]) / .42))
    # urchin
    rng = np.random.default_rng(1)
    paths = []
    for k in range(120):
        zz = 1 - (k + .5) / 120 * 1.25
        if zz < -.3:
            continue
        rr = np.sqrt(max(0, 1 - zz * zz))
        d = unit(np.array([np.cos(k * 2.4) * rr, np.sin(k * 2.4) * rr, zz]) + rng.normal(size=3) * .1)
        L = rng.uniform(.20, .36)
        paths.append((np.array([0, 0, .10]) + d * np.linspace(.10, .12 + L, 3)[:, None], np.array([.0085, .006, .0015])))
    g = tubes(paths, 3).merge(lathe([(.06, 0), (.13, .04), (.15, .10), (.12, .17), (.05, .21), (.002, .215)], 14))
    ob = to_obj(g, 'urchin', weld=0, smooth_angle=0)
    bake_ao(ob, .15, 24)
    P.lods('urchin', ob, (None, 420, 130), paint=grown(lambda q: np.clip((np.linalg.norm(q - (0, 0, .1), axis=1) - .1) / .4, 0, 1)))
    # giant clam: two scalloped valves with a glowing mantle between
    g = Geo()
    for s in (1, -1):
        nu, nv = 70, 14
        u, v = np.linspace(-1, 1, nu), np.linspace(0, 1, nv)
        U, Vv = np.meshgrid(u, v, indexing='ij')
        rib = np.abs(np.cos(U * np.pi * 2.5))
        R = .95 * (1 - .22 * U ** 2)
        w = np.sin(Vv * 1.55)
        x = U * 1.02 * (.35 + .65 * w)
        up = R * (.05 + .95 * Vv) * (1 + .09 * (rib - .5) * Vv ** 2)
        out = s * (.02 + .46 * np.sin(Vv * 2.6) ** .8 * (1 - U ** 4 * .8) * (1 + .22 * (rib - .5) * Vv)) + s * .10 * Vv ** 2
        p = np.stack([x, out, up * .9], -1).reshape(-1, 3)
        f = grid_faces(nu, nv)
        g.add(p, f if s > 0 else f[:, ::-1])
    ob = to_obj(g, 'shell', smooth_angle=0)
    mod(ob, 'SOLIDIFY', thickness=.055, offset=1)
    nu, nv = 80, 9
    u, v = np.linspace(-1, 1, nu), np.linspace(-1, 1, nv)
    U, Vv = np.meshgrid(u, v, indexing='ij')
    w = .33 * (1 - U ** 4 * .85) * (1 + .22 * np.sin(U * 18) * np.abs(Vv))
    p = np.stack([U * .93, Vv * w, .74 * (1 - .22 * U ** 2) + .075 * np.sin(U * 18 + 1) * np.abs(Vv) - .12 * np.exp(-(Vv / .22) ** 2)], -1).reshape(-1, 3)
    m = to_obj(Geo().add(p, grid_faces(nu, nv), glow=1.0), 'mantle', smooth_angle=0)
    ob = join([ob, m], 'clam')
    bake_ao(ob, .5, 32)

    def paint(p, n, c):
        t = np.clip(p[:, 2] / .85, 0, 1)
        return np.stack([c[:, 0], t, c[:, 2], c[:, 2] * .15], 1)
    P.lods('clam', ob, (None, 1700, 420), paint=paint)


# ---------------------------------------------------------------- rocks
def rock_paint(p, n, c):
    return np.stack([c[:, 0], 0 * c[:, 0], 0 * c[:, 0], 0 * c[:, 0]], 1)


def chunk(seed, radii, planes=16, sub=5, flat=.55, jitter=.28):
    """Angular boulder: a sphere clipped by random planes, some of them bedding planes."""
    rng = np.random.default_rng(seed)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=1)
    ob = bpy.context.object
    d = unit(get_v(ob))
    N = unit(rng.normal(size=(planes, 3)))
    N = np.concatenate([N, unit(np.array([[.08, .03, 1], [.02, -.1, -1], [1, .15, .06], [-1, .1, .1], [.1, 1, .05], [.06, -1, .1]]) + rng.normal(size=(6, 3)) * .10)])
    h = 1 + rng.uniform(-jitter, .10, len(N))
    h[planes:] *= flat + (1 - flat) * rng.uniform(.6, 1.1, 6)
    r = h[None] / np.maximum(d @ N.T, 1e-3)
    k = 14.0
    r = -np.log(np.exp(-k * np.minimum(r, 3)).sum(1)) / k          # rounded arrises
    set_v(ob, d * r[:, None] * radii)
    return ob


def craggy(ob, size, seed):
    """Weathering at three scales: broken beds, cracks, pitted skin."""
    def fn(v, n):
        w = v / size
        q = w + .10 * np.stack([noise(w, 2.2, seed + i) for i in range(3)], 1)
        f1, f2, cid = cell(q * (1, 1, 1.8), 2.3, seed)
        h = q[:, 2] * 7 + noise(w, 1.1, seed + 4) * 1.2
        bed = .5 - .5 * np.cos((h % 1.0) * TAU)
        steep = 1 - np.abs(n[:, 2])
        return size * (.050 * fbm(w, 2.2, 4, seed + 8) + .040 * (cid - .5) * smooth(0, .16, f2 - f1) - .030 * smooth(.07, 0, f2 - f1)
                       - .022 * smooth(.55, 1, bed) * steep + .012 * fbm(w, 11, 3, seed + 20, .55, True))
    return displace(ob, fn)


def rocks(P):
    specs = [  # name, blocks [(offset, radii)], voxel, triangle budgets
        ('rock_a', [((0, 0, .7), (1.9, 1.5, 1.2)), ((1.5, .5, .25), (1.0, 1.1, .75)), ((-1.2, -.8, .3), (.9, .8, .8))], .06, (13000, 2800, 450)),
        ('rock_b', [((0, 0, .35), (2.2, 1.5, .75)), ((-.7, .3, .85), (1.2, 1.0, .6))], .055, (12000, 2600, 400)),
        ('rock_c', [((0, 0, 1.2), (1.0, .95, 1.9)), ((.6, -.5, .4), (.8, .8, .9))], .05, (12000, 2600, 400)),
        ('spire_rock', [((0, 0, 2), (3.6, 3.2, 3.6)), ((.4, .2, 6), (2.7, 2.6, 3.6)), ((.1, -.3, 10.5), (2.0, 2.1, 3.6)), ((-.3, 0, 14.5), (1.35, 1.3, 3.2)), ((-.2, .2, 18), (.8, .85, 2.6)), ((2.6, 1.0, 1.2), (1.8, 1.7, 2.6))], .14, (26000, 5600, 800)),
        ('cliff_a', [((0, 0, 4), (8, 5.0, 5.5)), ((-6, .8, 2.6), (5, 4.4, 4.2)), ((6.2, -.4, 3.0), (5, 4.6, 4.6)), ((1.8, .8, 9), (5, 3.8, 3.4)), ((-3.4, 1.2, 7.4), (3.6, 3.4, 2.8)), ((3.5, -3.2, 1.2), (3.2, 2.4, 2.4))], .24, (34000, 7400, 1100)),
        ('cliff_b', [((0, 0, 4), (6.8, 6.4, 5.5)), ((1, .5, 10), (5.4, 5.4, 4.8)), ((-.6, -.2, 16), (3.9, 4.1, 4.4)), ((-4.6, -1.4, 3), (4.2, 3.8, 4.6)), ((4.8, -2.4, 2.0), (3.5, 3.4, 3.4)), ((.2, .6, 20.5), (2.2, 2.4, 2.8))], .24, (34000, 7400, 1100)),
    ]
    for k, (name, blocks, vox, tris) in enumerate(specs):
        obs = []
        for i, (o, r) in enumerate(blocks):
            c = chunk(k * 40 + i, r)
            set_v(c, get_v(c) + o)
            obs.append(c)
        ob = join(obs, name)
        remesh(ob, vox, 2)
        size = float(np.ptp(get_v(ob), axis=0).mean())
        craggy(ob, size, k * 31)
        v = get_v(ob)
        v[:, 2] = np.maximum(v[:, 2], -.12 * size)
        set_v(ob, v)
        decimate(ob, tris[0])
        shade(ob, 62)
        bake_ao(ob, size * .5, 40, 0.0)
        P.lods(name, ob, (None, *tris[1:]), paint=rock_paint)


def arch_rock(P):
    """Natural arch to swim through, 26 m wide."""
    obs = []
    rng = np.random.default_rng(5)
    for i, t in enumerate(np.linspace(0, 1, 11)):
        a = np.pi * (1.05 - 1.10 * t)
        r = 3.1 + 1.5 * abs(np.cos(a)) ** 1.5
        c = chunk(700 + i, (r, r * 1.05, r))
        set_v(c, get_v(c) + (np.cos(a) * 10.5, 1.2 * np.sin(t * 7), np.sin(a) * 12.0 + .5))
        obs.append(c)
    ob = join(obs, 'arch_rock')
    remesh(ob, .24, 2)
    craggy(ob, 17, 77)
    v = get_v(ob)
    v[:, 2] = np.maximum(v[:, 2], -1.8)
    set_v(ob, v)
    decimate(ob, 34000)
    shade(ob, 62)
    bake_ao(ob, 7, 40, 0.0)
    P.lods('arch_rock', ob, (None, 7600, 1200), paint=rock_paint)


def isle(P):
    """Floating rock: flat crown, ragged keel, crystal roots."""
    for name, seed, R in (('isle_a', 3, 9.0), ('isle_b', 8, 6.0)):
        rng = np.random.default_rng(seed)
        obs = []
        for i in range(12):
            f = i / 12
            a, d = i * 2.4, R * .62 * np.sqrt(f)
            depth = R * (1.05 - .75 * (d / R)) * rng.uniform(.75, 1.15)
            c = chunk(seed * 50 + i, (R * rng.uniform(.34, .46), R * rng.uniform(.34, .46), depth * .62))
            v = get_v(c)
            v[:, 2] = np.minimum(v[:, 2], depth * .30)
            v[:, :2] *= (1 - .45 * smooth(0, -depth * .6, v[:, 2]))[:, None]
            set_v(c, v + (np.cos(a) * d, np.sin(a) * d * .85, -depth * .30 + rng.uniform(-.03, .05) * R))
            obs.append(c)
        ob = join(obs, name)
        remesh(ob, R * .022, 1)
        craggy(ob, R * 1.5, seed)
        decimate(ob, 23000)
        shade(ob, 62)
        g = Geo()
        for i in range(9):
            a, d = i * 2.4, R * .5 * np.sqrt(i / 9)
            L = rng.uniform(2.5, 6.0) * R / 9
            g.merge(prism(rng, L, L * .13), xform((np.cos(a) * d, np.sin(a) * d * .85, -R * (.52 - .30 * (d / R))), (np.pi + rng.normal() * .22, rng.normal() * .22, 0)), glow=1.0)
        ob = join([ob, to_obj(g, 'x', smooth_angle=20)], name)
        bake_ao(ob, 5, 40, False)
        P.lods(name, ob, (None, 5600, 900), paint=lambda p, n, c: np.stack([c[:, 0], 0 * c[:, 0], c[:, 2], 0 * c[:, 0]], 1))


# ---------------------------------------------------------------- crystals
def prism(rng, L, r, sides=6):
    """Quartz point: uneven hexagonal prism with a skewed termination."""
    a = np.arange(sides) / sides * TAU + rng.normal(size=sides) * .10
    rr = r * (1 + rng.normal(size=sides) * .10)
    z1 = L * rng.uniform(.70, .84)
    tip = np.array([rng.normal() * r * .3, rng.normal() * r * .3, L])
    ring = lambda k, z: np.stack([np.cos(a) * rr * k, np.sin(a) * rr * k, np.broadcast_to(z, a.shape)], 1)
    V = np.concatenate([ring(.80, -.12 * L), ring(.92, .30 * z1), ring(1.0, z1 + rng.normal(size=sides) * L * .035), tip[None] + np.stack([np.cos(a), np.sin(a), 0 * a], 1) * r * .05])
    f = []
    for k in range(3):
        for i in range(sides):
            j = (i + 1) % sides
            f.append([k * sides + i, k * sides + j, (k + 1) * sides + j, (k + 1) * sides + i])
    g = Geo().add(V, f, glow=1.0)
    n = 3 * sides
    g.add(V[n:], [[0, i, i + 1] for i in range(1, sides - 1)], glow=1.0)
    return g


def crystals(P):
    for name, seed, count, H, spread in (('crystal_a', 2, 17, 3.0, .55), ('crystal_b', 7, 11, 1.8, .85), ('crystal_spire', 5, 15, 17.0, .20)):
        rng = np.random.default_rng(seed)
        g = Geo()
        for k in range(count):
            f = k / count
            a = k * 2.4
            L = H * (1 - .72 * f ** .7) * rng.uniform(.8, 1.1)
            d = H * (.03 + .16 * f)
            tilt = spread * f * rng.uniform(.7, 1.3) + .03
            M = xform((np.cos(a) * d, np.sin(a) * d, -.03 * H), (0, tilt, 0)) if False else None
            c, s = np.cos(a), np.sin(a)
            R = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]) @ np.array([[np.cos(tilt), 0, np.sin(tilt)], [0, 1, 0], [-np.sin(tilt), 0, np.cos(tilt)]])
            M = np.eye(4)
            M[:3, :3] = R
            M[:3, 3] = (c * d, s * d, -.03 * H)
            g.merge(prism(rng, L, L * rng.uniform(.075, .11)), M)
        ob = to_obj(g, name, weld=0, smooth_angle=12)
        mod(ob, 'BEVEL', width=H * .0045, segments=1, limit_method='ANGLE', angle_limit=.3)
        # rocky matrix at the foot
        rs = []
        for i in range(7):
            q = H * (.13 + .035 * (i % 3))
            c = chunk(seed * 9 + i, (q, q, q * .55), sub=4)
            set_v(c, get_v(c) + (np.cos(i * 2.4) * H * .055 * i ** .7, np.sin(i * 2.4) * H * .055 * i ** .7, 0))
            rs.append(c)
        r = join(rs, 'foot')
        remesh(r, H * .010, 1)
        craggy(r, H * .5, seed)
        decimate(r, 2600)
        shade(r, 55)
        ob = join([ob, r], name)
        bake_ao(ob, H * .4, 40, 0.0)
        P.lods(name, ob, (None, 1500 if H > 10 else 900, 260), paint=lambda p, n, c: np.stack([c[:, 0], 0 * c[:, 0], c[:, 2], 0 * c[:, 0]], 1))


GROUPS = dict(
    fan=[fan, lettuce],
    flora=[kelp, seagrass, critters],
    rock=[rocks, arch_rock],
    crystal=[crystals, isle],
)

if __name__ == '__main__':
    for name in sys.argv[1:] or GROUPS:
        reset()
        P = Pack(name)
        for fn in GROUPS[name]:
            fn(P)
        P.write()
