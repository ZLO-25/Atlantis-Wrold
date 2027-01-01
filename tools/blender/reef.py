"""The living reef: bommies built from scanned boulders, and the colonies that crowd them.

Vertex colours as in nature.py: R ambient occlusion, G root-to-tip gradient, B glow, A sway.
Scans come from Poly Haven (CC0): boulder_01, rock_moss_set_01, moon_rock_03/07, lambis_shell, marble_bust_01, lion_head,
gothic_statue, horse_statue_01.
ATL_MODELS points at a folder with <asset>/<asset>.gltf and its files.
"""
from __future__ import annotations

import os
import sys

import bpy
import numpy as np

from kit import TAU, Geo, Pack, bake_ao, block, cell, decimate, displace, dup, fbm, get_n, get_v, grid_faces, join, lathe, mod, noise, remesh, reset, set_v, shade, smooth, to_obj, xform
from nature import craggy, grown, rock_paint, unit
from statue import largest

SCANS = os.environ.get('ATL_MODELS', '/tmp/ph/mod')


def scan(asset, part=None):
    """A scanned mesh as one plain object, centred on its foot, unit: largest side 1."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f'{SCANS}/{asset}/{asset}.gltf')
    new = [o for o in bpy.data.objects if o not in before]
    ms = [o for o in new if o.type == 'MESH']
    if part is not None:
        ms = [sorted(ms, key=lambda o: o.name)[part]]
    bpy.context.view_layer.update()
    V, F, n = [], [], 0
    for o in ms:
        M = np.array(o.matrix_world)
        v = get_v(o) @ M[:3, :3].T + M[:3, 3]
        o.data.calc_loop_triangles()
        t = np.empty(len(o.data.loop_triangles) * 3, np.int32)
        o.data.loop_triangles.foreach_get('vertices', t)
        V.append(v)
        F.append(t.reshape(-1, 3) + n)
        n += len(v)
    for o in new:
        bpy.data.objects.remove(o, do_unlink=True)
    v = np.concatenate(V)
    lo, hi = v.min(0), v.max(0)
    v = (v - [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]) / (hi - lo).max()
    return to_obj(Geo().add(v, np.concatenate(F)), asset, weld=1e-5, smooth_angle=0)


def turned(ob, rot, scale, loc):
    c, s = np.cos(rot), np.sin(rot)
    R = np.eye(3)
    for a, (i, j) in enumerate(((1, 2), (0, 2), (0, 1))):
        r = np.eye(3)
        r[i, i] = r[j, j] = c[a]
        r[i, j], r[j, i] = -s[a], s[a]
        R = r @ R
    set_v(ob, get_v(ob) * np.asarray(scale) @ R.T + loc)
    return ob


# ---------------------------------------------------------------- bommies
def bommies(P):
    """Reef heads: scanned boulders fused into one mass, knuckled by old coral, undercut at the foot."""
    parts = dict(a=('boulder_01', None), b=('rock_moss_set_01', 0), c=('rock_moss_set_01', 3), d=('moon_rock_07', None), e=('moon_rock_03', None))
    lib = {k: scan(*v) for k, v in parts.items()}
    for name, seed, W, H, n in (('bommie_a', 1, 3.4, 2.6, 11), ('bommie_b', 2, 4.6, 2.0, 13), ('bommie_c', 3, 2.2, 3.4, 9)):
        rng = np.random.default_rng(seed)
        obs = []
        for i in range(n):
            f = i / n
            a = i * 2.39996 + rng.normal() * .3
            d = W * .62 * np.sqrt(f)
            up = H * (1 - f) ** 1.1 * (.55 + .5 * rng.random())
            s = (W * .62 + H * .25) * rng.uniform(.75, 1.15) * (1.15 - .5 * f)
            k = 'abacdab'[i % 7]
            ob = dup(lib[k], f'p{i}')
            turned(ob, np.array([rng.normal() * .35, rng.normal() * .35, rng.random() * TAU]), (s, s, s * rng.uniform(.8, 1.25)), (np.cos(a) * d, np.sin(a) * d * .85, up * .55 - s * .18))
            obs.append(ob)
        ob = join(obs, name)
        remesh(ob, .055, 1)

        def knobs(v, nn):
            big = noise(v, .9, seed + 3)
            lump = np.clip(fbm(v, 2.1, 3, seed + 5), -.2, 1)
            hole = np.clip(noise(v, 1.5, seed + 9) - .30, 0, 1)
            return .16 * big + .15 * lump - .42 * hole
        displace(ob, knobs)
        remesh(ob, .050, 0)
        largest(ob, .05)

        def skin(v, nn):
            f1, f2, cid = cell(v + .12 * np.stack([noise(v, 2.4, seed + i) for i in range(3)], 1), 1.7, seed)
            return .075 * fbm(v, 3.4, 4, seed + 11, .58, True) + .055 * (cid - .5) * smooth(0, .2, f2 - f1) - .05 * smooth(.10, 0, f2 - f1) + .03 * np.clip(noise(v, 9.5, seed + 7), 0, 1)
        displace(ob, skin)
        v = get_v(ob)
        v[:, :2] *= (1 - .16 * smooth(.9, .1, v[:, 2]) * smooth(-.4, .2, v[:, 2]))[:, None]    # waves and urchins undercut the foot
        v[:, 2] = np.maximum(v[:, 2], -.6)
        set_v(ob, v)
        decimate(ob, 21000)
        shade(ob, 0)
        bake_ao(ob, 2.2, 48, 0.0)
        P.lods(name, ob, (None, 4200, 700), paint=rock_paint)
    for o in lib.values():
        bpy.data.objects.remove(o, do_unlink=True)


# ---------------------------------------------------------------- colonies
def stalks(paths, seg, dome=False):
    """Round-tipped tubes. Each path: points, radii, gradient at root and tip, sway at root and tip."""
    g = Geo()
    a = np.arange(seg) / seg * TAU
    for P, rad, g0, g1, w0, w1 in paths:
        T = np.gradient(P, axis=0)
        T = unit(T)
        up_, out = ((.45, .80, 1.0), (.88, .55, .04)) if dome else ((.75,), (.42,))
        P = np.concatenate([P, P[-1:] + T[-1:] * rad[-1] * np.array(up_)[:, None]])
        rad = np.concatenate([rad, rad[-1] * np.array(out)])
        T = np.concatenate([T, np.repeat(T[-1:], len(out), 0)])
        up = np.where(np.abs(T[:, 2:3]) > .9, np.array([[0, 1.0, 0]]), np.array([[0, 0, 1.0]]))
        B = unit(np.cross(T, up))
        N = np.cross(B, T)
        v = P[None] + np.cos(a)[:, None, None] * (rad[None, :, None] * B[None]) + np.sin(a)[:, None, None] * (rad[None, :, None] * N[None])
        n = len(P)
        t = np.concatenate([np.linspace(0, 1, n - len(out)), np.ones(len(out))])        # the tip sways as one piece, or the current would shear its dome flat
        uv = np.broadcast_to(np.stack([g0 + (g1 - g0) * t, w0 + (w1 - w0) * t], 1)[None], (seg, n, 2)).reshape(-1, 2)
        f = grid_faces(seg, n, True)[:, ::-1]
        b = g.n
        g.add(v.reshape(-1, 3), f, uv=uv[f])
        g.f.append([b + i * n + n - 1 for i in range(seg)][::-1])
        g.uv.append([[g1, w1]] * seg)
        g.tag.append((0, 0, 0))
    return g


def byuv(glow=0.0):
    def fn(p, n, c, uv):
        return np.stack([c[:, 0], uv[:, 0], glow * uv[:, 0], uv[:, 1]], 1)
    fn.uv = True
    return fn


def finish(P, name, ob, dist, lods, paint, angle=0):
    shade(ob, angle)
    bake_ao(ob, dist, 40)
    P.lods(name, ob, (None, *lods), paint=paint)


def staghorn(P):
    """Acropora thickets: slim arching antlers with pale growing tips."""
    for name, seed, stems, L0, r0, arch, spread in (('coral_stag', 3, 42, .34, .034, .55, .72), ('coral_antler', 8, 26, .42, .044, .25, .62)):
        rng = np.random.default_rng(seed)
        out = []

        def grow(p, d, r, L, k):
            t = np.linspace(0, 1, 5)
            side = unit(rng.normal(size=3))
            q = p + d * (L * t)[:, None] + side * (np.sin(t * np.pi) * L * .07)[:, None] + np.array([0, 0, arch]) * (L * t ** 2 * .35)[:, None]
            tip = k == 0
            out.append((q, r * (1 - (.42 if tip else .24) * t), .10 + .13 * (3 - k), 1.0 if tip else .10 + .13 * (4 - k), 0, 0))
            if tip:
                return
            e1 = unit(np.cross(d, [.3, .2, 1]))
            e2 = np.cross(d, e1)
            az = rng.random() * TAU
            for i in range(rng.integers(2, 4)):
                a = az + i * 2.2 + rng.normal() * .3
                s = spread * rng.uniform(.6, 1.3)
                nd = unit(d * np.cos(s) + (e1 * np.cos(a) + e2 * np.sin(a)) * np.sin(s) + np.array([0, 0, arch * .5]))
                grow(q[4 if i == 0 else rng.integers(2, 5)], nd, r * .80, L * rng.uniform(.62, .95), k - 1)
        for k in range(stems):
            f = np.sqrt((k + .5) / stems)
            a = k * 2.39996
            grow(np.array([np.cos(a) * f * .62, np.sin(a) * f * .62, -.05]), unit([np.cos(a) * f * 1.3 + rng.normal() * .2, np.sin(a) * f * 1.3 + rng.normal() * .2, .85]), r0 * rng.uniform(.9, 1.2), L0 * rng.uniform(.75, 1.15), 2)
        ob = to_obj(stalks(out, 6), name, weld=0, smooth_angle=0)
        finish(P, name, ob, .5, (6500, 1500), byuv())


def table(P):
    """Acropora hyacinthus: a thin plate on a short foot, its top a lawn of finger-high branchlets."""
    rng = np.random.default_rng(5)
    R = 1.55

    def edge(a):
        q = np.stack([np.cos(a), np.sin(a), 0 * a], -1)
        return 1 + .15 * noise(q, 1.5, 4) + .07 * noise(q, 4.5, 9) + .03 * noise(q, 13, 2)
    rim = lambda r, z, a: r * (1 + (edge(a) - 1) * np.clip(r / R, 0, 1))
    g = Geo()
    prof = [(.001, -.25), (.30, -.25), (.17, .12), (.22, .42), (.62, .66), (1.15, .80), (1.52, .875), (1.56, .90), (1.52, .925), (1.1, .87), (.6, .80), (.001, .76)]
    m = lathe(prof, 110, rim)
    m.uv = [[[.30 + .25 * min(1, 0), 0]] * len(f) for f in m.f]
    g.merge(m)
    under = np.concatenate(m.v)
    g.v = [under + np.stack([0 * under[:, 0], 0 * under[:, 0], .05 * noise(under, 1.3, 8) * smooth(.2, 1.2, np.hypot(under[:, 0], under[:, 1]))], 1)]
    paths = []
    n = 1150
    for k in range(n):
        r = R * np.sqrt((k + .5) / n)
        a = k * 2.39996
        rr = r * (1 + (edge(np.array([a]))[0] - 1) * r / R) * .985
        x, y = np.cos(a) * rr, np.sin(a) * rr
        z = np.interp(r, [0, .6, 1.1, 1.52], [.76, .80, .87, .915]) + .05 * noise(np.array([[x, y, .9]]), 1.3, 8)[0] * smooth(.2, 1.2, rr)
        out = smooth(.9, 1.55, r)
        d = unit([np.cos(a) * (.25 + 1.5 * out) + rng.normal() * .22, np.sin(a) * (.25 + 1.5 * out) + rng.normal() * .22, 1])
        L = rng.uniform(.055, .12) * (1 + .3 * out)
        t = np.linspace(0, 1, 3)
        paths.append((np.array([x, y, z - .02]) + d * (L * t)[:, None], .0185 * rng.uniform(.8, 1.25) * (1 - .35 * t), .42, 1.0, 0, 0))
    g.merge(stalks(paths, 5))
    ob = to_obj(g, 'coral_table', weld=0, smooth_angle=0)
    finish(P, 'coral_table', ob, .35, (8500, 1700), byuv())


def cauliflower(P):
    """Pocillopora: a tight dome of warty, flattened knobs."""
    rng = np.random.default_rng(21)
    paths = []
    n = 120
    for k in range(n):
        z = 1 - (k + .5) / n * .95
        rr = np.sqrt(1 - z * z)
        d = unit(np.array([np.cos(k * 2.39996) * rr, np.sin(k * 2.39996) * rr, z * .9]) + rng.normal(size=3) * .10)
        L = .34 * rng.uniform(.85, 1.12)
        t = np.linspace(0, 1, 6)
        r = .030 + .030 * t ** 1.5
        paths.append((d * (.08 + L * t)[:, None] + np.array([0, 0, .02]), r * rng.uniform(.85, 1.15), .05, 1, 0, 0))
    ob = to_obj(stalks(paths, 8), 'coral_bush', weld=0, smooth_angle=0)
    displace(ob, lambda v, nn: .012 * noise(v, 22, 3) + .007 * np.clip(noise(v, 55, 5), 0, 1))
    finish(P, 'coral_bush', ob, .22, (4200, 900), byuv())


def massive(P):
    """Porites: swollen lobes, the slow giants every reef is built on."""
    rng = np.random.default_rng(31)
    obs = []
    for k in range(15):
        f = np.sqrt(k / 15)
        a = k * 2.39996
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1)
        o = bpy.context.object
        s = .52 * (1.15 - .55 * f) * rng.uniform(.85, 1.15)
        set_v(o, get_v(o) * (s, s, s * 1.15) + (np.cos(a) * f * .78, np.sin(a) * f * .78, .62 * (1 - f * f) * rng.uniform(.8, 1.1)))
        obs.append(o)
    ob = join(obs, 'coral_massive')
    remesh(ob, .035, 3)
    displace(ob, lambda v, n: .055 * noise(v, 2.6, 2) + .022 * noise(v, 7, 4))
    v = get_v(ob)
    v[:, 2] = np.maximum(v[:, 2], -.25)
    set_v(ob, v)
    decimate(ob, 9000)
    finish(P, 'coral_massive', ob, .6, (2400, 500), grown(None, 0, low=-.1, high=1.25))


def brain(P):
    """Platygyra: meandering valleys over a low dome."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=7, radius=1)
    ob = bpy.context.object
    v = get_v(ob)
    w = v + .16 * np.stack([noise(v, 4.2, s) for s in (4, 5, 6)], 1) + .05 * np.stack([noise(v, 11, s) for s in (7, 8, 9)], 1)
    ridge = smooth(.0, .30, np.abs(noise(w, 7.6, 7)))
    base = 1 + .13 * fbm(v, 1.3, 3, 11)
    hgt = .038 * ridge
    set_v(ob, v * (base + hgt)[:, None] * (1.05, 1.0, .74) + (0, 0, .22))
    at = ob.data.uv_layers.new(name='uv') if not ob.data.uv_layers else ob.data.uv_layers[0]
    li = np.empty(len(ob.data.loops), np.int32)
    ob.data.loops.foreach_get('vertex_index', li)
    at.data.foreach_set('uv', np.stack([ridge[li], 0 * ridge[li]], 1).astype(np.float32).ravel())
    decimate(ob, 30000)
    finish(P, 'coral_brain', ob, .14, (6500, 1000), byuv())


def leather(P):
    """Sinularia: soft fleshy lobes, each feathered with open polyps."""
    rng = np.random.default_rng(41)
    paths = []
    for k in range(44):
        f = np.sqrt((k + .5) / 44)
        a = k * 2.39996
        d = unit([np.cos(a) * f * 1.1, np.sin(a) * f * 1.1, 1.0 - .35 * f])
        L = .46 * rng.uniform(.75, 1.2) * (1.1 - .25 * f)
        t = np.linspace(0, 1, 7)
        side = unit(rng.normal(size=3))
        p = np.array([np.cos(a) * f * .28, np.sin(a) * f * .28, .08]) + d * (L * t)[:, None] + side * (np.sin(t * 2.8) * .05)[:, None]
        paths.append((p, .050 * (1 + .25 * np.sin(t * 8 + k)) * (1 - .25 * t), .12, 1, 0, 1))
    g = stalks(paths, 8)
    hairs = []
    for p, r, *_ in paths:
        for j in range(20):
            i = rng.integers(2, 7)
            dd = unit(rng.normal(size=3) + unit(p[-1] - p[0]) * .6)
            o = p[i] + dd * r[i] * .8
            hairs.append((o + dd * np.linspace(0, .045, 3)[:, None], np.array([.0055, .0055, .0075]), .9, 1, .9, 1))
    g.merge(stalks(hairs, 3))
    ob = to_obj(g, 'coral_soft', weld=0, smooth_angle=0)
    finish(P, 'coral_soft', ob, .22, (4200, 900), byuv())


def barrel(P):
    """Xestospongia, the barrel sponge: a fluted vat taller than the diver's reach."""
    prof = [(.001, -.25), (.42, -.25), (.50, .0), (.66, .45), (.74, .95), (.70, 1.35), (.62, 1.52), (.54, 1.50), (.47, 1.25), (.42, .85), (.33, .55), (.001, .50)]
    t = np.linspace(0, 1, 44)
    pp = np.array(prof)
    q = np.stack([np.interp(t, np.linspace(0, 1, len(pp)), pp[:, 0]), np.interp(t, np.linspace(0, 1, len(pp)), pp[:, 1])], 1)
    flute = lambda r, z, a: r * (1 + .060 * (np.abs(np.sin(a * 11 + 1.2 * np.sin(z * 3) + .6 * np.sin(a * 3))) - .5) * smooth(-.2, .2, z))
    ob = to_obj(lathe(q, 150, flute), 'sponge_barrel', smooth_angle=0)
    displace(ob, lambda v, n: .05 * noise(v, 1.6, 2) + .020 * noise(v, 6, 4) + .013 * noise(v, 17, 6))
    finish(P, 'sponge_barrel', ob, .9, (3400, 700), grown(None, 0, low=-.2, high=1.5))


def pillars(P):
    """Tube sponges: chimneys with thick lips."""
    rng = np.random.default_rng(9)
    g = Geo()
    for k in range(10):
        a, d = k * 2.4, .10 + .34 * np.sqrt(k / 10)
        H, R = rng.uniform(.5, 1.35) * (1 - .3 * k / 10), rng.uniform(.085, .14)
        lean = np.array([np.cos(a), np.sin(a)]) * rng.uniform(.10, .36)
        t = np.linspace(0, 1, 16)
        prof = [(R * (.66 + .40 * np.sin(x * 2.1) + .06 * np.sin(x * 19 + k) + .16 * smooth(.86, 1, x)), x * H) for x in t] + [(R * 1.16, H * 1.012), (R * 1.06, H * 1.03), (R * .92, H * 1.015), (R * .80, H * .95), (R * .70, H * .7), (R * .5, H * .45), (.004, H * .40)]
        m = lathe(prof, 26, lambda r, z, A, k=k: r * (1 + .025 * np.sin(A * 3 + z * 5 + k) + .02 * np.sin(A * 9 + k)))

        def bendy(v, a=a, d=d, H=H, lean=lean):       # rings stay square to the tube as it leans, so the mouth is always round
            q = np.clip(v[:, 2] / H, 0, 1.1)
            c = np.stack([np.cos(a) * d + lean[0] * q ** 1.6 * H, np.sin(a) * d + lean[1] * q ** 1.6 * H, v[:, 2] - .05], 1)
            T = unit(np.stack([lean[0] * 1.6 * q ** .6, lean[1] * 1.6 * q ** .6, np.ones(len(v))], 1))
            U = unit(np.array([[1.0, 0, 0]]) - T * T[:, :1])
            return c + U * v[:, :1] + np.cross(T, U) * v[:, 1:2]
        m.deform(bendy)
        g.merge(m)
    ob = to_obj(g, 'coral_tube', smooth_angle=0)
    displace(ob, lambda v, n: .012 * noise(v, 5, 3) + .014 * noise(v, 18, 4))
    finish(P, 'coral_tube', ob, .55, (4400, 1000), grown(None, .05, low=0, high=1.3))


def barnacles(P):
    """A scab of barnacles and oysters, for anything that stood still long enough."""
    rng = np.random.default_rng(51)
    g = Geo()
    spots = []
    for k in range(400):
        r, a = .46 * np.sqrt(rng.random()), rng.random() * TAU
        s = rng.uniform(.018, .060) * (1.25 - r)
        p = np.array([np.cos(a) * r, np.sin(a) * r * .8])
        if all(np.hypot(*(p - q)) > (s + t) * .82 for q, t in spots):
            spots.append((p, s))
    for i, (p, s) in enumerate(spots):
        h = s * rng.uniform(.75, 1.25)
        prof = [(s * 1.06, -.02), (s * .96, h * .25), (s * .74, h * .8), (s * .55, h), (s * .44, h * .96), (s * .36, h * .45), (.0005, h * .40)]
        m = lathe(prof, 12, lambda r, z, A, i=i: r * (1 + .09 * np.sin(A * 6 + i) + .05 * np.sin(A * 3 + i * 2)))
        tl = rng.normal(size=2) * .22
        m.deform(lambda v, p=p, tl=tl: v + np.stack([p[0] + tl[0] * v[:, 2], p[1] + tl[1] * v[:, 2], .03 * np.cos(np.hypot(*p) * 3.3) + 0 * v[:, 2]], 1))
        g.merge(m)
    ob = to_obj(g, 'barnacles', smooth_angle=40)
    finish(P, 'barnacles', ob, .08, (1900, 420), grown(None, 0, low=-.01, high=.08), 40)


def fronds(P):
    """A tuft of brown algae: many narrow, ruffled blades that fork toward the tip."""
    for lod, (count, nu, nv) in enumerate(((104, 7, 3), (52, 4, 2), (44, 3, 2))):
        rng = np.random.default_rng(61)
        g = Geo()
        for k in range(count):
            a, d = k * 2.39996, .13 * np.sqrt((k + .5) / count)
            L = rng.uniform(.10, .23) * (1.1 - 1.8 * d)
            lean, twist, ph = rng.uniform(.25, .95) + 2.6 * d, rng.normal(0, .7), rng.random() * TAU
            U, V = np.meshgrid(np.linspace(0, 1, nu), np.linspace(-1, 1, nv), indexing='ij')
            wide = L * (.022 + .100 * np.sin(np.pi * np.clip(U * .80 + .05, 0, 1)) ** .8) * (1 + .25 * np.sin(U * 15 + ph)) * (1.5 if lod == 2 else 1.35 if lod else 1)
            th = lean * U ** 1.15                                       # bends over as it grows
            x = V * wide
            fork = .20 * L * (1 - np.abs(V)) * np.clip(U * 3 - 2, 0, 1)  # notch at the tip
            y = L * U * np.sin(th) - fork * np.sin(th)
            z = L * U * np.cos(th) - fork * np.cos(th)
            z = z + .10 * L * np.sin(U * 9 + V * 2.2 + ph) * np.abs(V) * (lod < 2)
            t = twist * U
            x, y = x * np.cos(t) - .3 * y * np.sin(t), y + x * np.sin(t)
            f = a - np.pi / 2 + rng.normal(0, .5)
            q = np.stack([x, y, z], -1).reshape(-1, 3) @ np.array([[np.cos(f), np.sin(f), 0], [-np.sin(f), np.cos(f), 0], [0, 0, 1]]) + (np.cos(a) * d, np.sin(a) * d, -.01)
            fc = grid_faces(nu, nv)
            g.add(q, fc, uv=np.stack([U.ravel(), U.ravel() * .8], 1)[fc])
        ob = to_obj(g, 'fronds', weld=0, smooth_angle=180)
        if lod < 2:
            bake_ao(ob, .10, 24)
        print('  fronds', P.put(f'fronds_L{lod}', ob, byuv()))
        bpy.data.objects.remove(ob, do_unlink=True)


def feather(P):
    """Crinoid: twenty-odd arms curling up from a ledge, every pinnule modelled, because a feather star without them is a plastic flower."""
    for lod, (arms, nn, pin) in enumerate(((26, 16, 30), (18, 8, 12), (10, 4, 0))):
        rng = np.random.default_rng(71)
        g = Geo()
        cores = []
        for k in range(arms):
            a = k / arms * TAU * 2.0 + rng.normal() * .14
            L, lift = rng.uniform(.24, .42), rng.uniform(.3, 1.5)
            hook = rng.uniform(.3, 1.5)
            t = np.linspace(0, 1, nn)
            r = L * (np.sin(t * 1.9) - .30 * hook * t ** 4)
            z = .03 + L * lift * t * (1 - .35 * t) + .04 * np.sin(t * 6 + k) * t
            side = .10 * L * np.sin(t * 3.5 + k * 1.3) * t
            c = np.stack([np.cos(a) * r - np.sin(a) * side, np.sin(a) * r + np.cos(a) * side, z], 1)
            T = unit(np.gradient(c, axis=0))
            cores.append((c, .0055 * (1 - .6 * t), .15, .85, 0, 1))
            if pin:
                q = np.linspace(.05, .985, pin)
                at = lambda X: np.stack([np.interp(q, t, X[:, i]) for i in range(3)], 1)
                C, D = at(c), unit(at(T))
                S = unit(np.cross(D, [0, 0, 1.0]))
                U = np.cross(S, D)
                w = (.052 if lod == 0 else .056) * np.sin(np.pi * np.clip(q * .86 + .12, 0, 1)) ** .6
                hw = .0030 if lod == 0 else .0085
                for s in (-1, 1):
                    d = S * s + U * .55 + D * .55
                    mid, tip = C + d * (w * .55)[:, None], C + d * w[:, None] + U * (w * .18)[:, None]
                    v = np.stack([C - D * hw, C + D * hw, mid + D * hw * .8, mid - D * hw * .8, tip], 1).reshape(-1, 3)
                    i = np.arange(pin)[:, None] * 5
                    f = np.concatenate([i + np.array([[0, 1, 2, 3]]), i + np.array([[3, 2, 4, 4]])])
                    uv = np.tile(np.array([[.30, 0], [.30, 0], [.70, .0], [.70, .0], [1, .0]]), (pin, 1)) + np.repeat(np.stack([0 * q, q], 1), 5, 0)
                    b = g.n
                    g.add(v, f[:pin], uv=uv[f[:pin]])
                    g.f += [[int(j) + b for j in x[:3]] for x in f[pin:]]
                    g.uv += [uv[x[:3]].tolist() for x in f[pin:]]
                    g.tag += [(0, 0, 0)] * pin
            else:
                S = unit(np.cross(T, [0, 0, 1.0]))
                w = .05 * np.sin(np.pi * np.clip(t * .88 + .10, 0, 1)) ** .6
                q = np.stack([c - S * w[:, None], c + S * w[:, None]], 1).reshape(-1, 3)
                f = grid_faces(nn, 2)
                uv = np.stack([np.repeat(.25 + .75 * t, 2), np.repeat(t, 2)], 1)
                g.add(q, f, uv=uv[f])
        if pin:
            g.merge(stalks(cores, 4 if lod == 0 else 3))
        ob = to_obj(g, 'feather', weld=0, smooth_angle=0)
        if lod < 2:
            bake_ao(ob, .15, 24)
        print('  feather', P.put(f'feather_L{lod}', ob, byuv()))
        bpy.data.objects.remove(ob, do_unlink=True)


def rubble(P):
    """Broken branches and pebbles that collect at the foot of a reef."""
    rng = np.random.default_rng(81)
    paths = []
    for k in range(26):
        r, a = .95 * np.sqrt(rng.random()), rng.random() * TAU
        L, h = rng.uniform(.04, .15), rng.random() * TAU
        d = unit([np.cos(h), np.sin(h), rng.normal() * .25])
        t = np.linspace(-.5, .5, 4)
        R = rng.uniform(.005, .016)
        paths.append((np.array([np.cos(a) * r, np.sin(a) * r, R * .6]) + d * (L * t)[:, None] + np.array([0, 0, 1]) * (rng.normal() * .12 * L * np.cos(t * 3))[:, None], R * (1 - rng.uniform(.1, 1.1) * np.abs(t + rng.uniform(-.3, .3))) * (1 + .3 * np.sin(t * 9 + k)), .5, rng.random(), 0, 0))
    g = stalks(paths, 5)
    for k in range(120):
        r, a = np.sqrt(rng.random()), rng.random() * TAU
        s = .010 + .055 * rng.random() ** 3 * (1.4 - r)
        m = lathe([(.001, -s * .5), (s * .8, -s * .3), (s, s * .1), (s * .7, s * .45), (.001, s * .55)], 7)
        m.deform(lambda v, k=k, s=s, r=r, a=a: v * (1 + .7 * noise(v / s + k * 3.1, .8, 3)[:, None]) * (1.3, .9, .35 + .5 * ((k * .381) % 1)) + (np.cos(a) * r, np.sin(a) * r, s * .2))
        m.uv = [[[.3 + .7 * ((k * .618) % 1), 0]] * len(f) for f in m.f]
        g.merge(m)
    ob = to_obj(g, 'rubble', weld=0, smooth_angle=0)
    finish(P, 'rubble', ob, .12, (1500, 320), byuv())


def shell(P):
    """Lambis, scanned."""
    ob = scan('lambis_shell')
    set_v(ob, get_v(ob) * .42)
    decimate(ob, 3400)
    finish(P, 'shell', ob, .2, (900, 220), grown(lambda p: .5 + .5 * noise(p, 16, 3)))


def host(P):
    """Heteractis magnifica, the clownfish's home: a metre of bulb-tipped fingers on a folded disc."""
    for lod, (count, seg, n) in enumerate(((520, 8, 8), (260, 5, 5), (120, 3, 3))):
        rng = np.random.default_rng(4)
        paths = []
        for k in range(count):
            f = np.sqrt((k + .5) / count)
            a = k * 2.39996
            fold = .07 * np.sin(a * 3 + 1) * f
            q = np.array([np.cos(a) * f * .50, np.sin(a) * f * .50, .30 - .13 * f ** 3 + fold])
            d = unit([np.cos(a) * f * 1.25 + rng.normal() * .16, np.sin(a) * f * 1.25 + rng.normal() * .16, 1.05 - .75 * f ** 2])
            L = rng.uniform(.13, .31)
            t = np.linspace(0, 1, n)
            sd, s2 = unit(rng.normal(size=3)), unit(rng.normal(size=3))
            p = q + d * (L * t)[:, None] + sd * (rng.uniform(.02, .075) * np.sin(t * 2.8))[:, None] + s2 * (rng.uniform(0, .07) * t ** 2.5)[:, None] + np.array([.03, .015, 0]) * (t ** 2)[:, None]
            r = (.0135 if lod == 0 else .018 if lod == 1 else .026) * (1.12 - .50 * t + .28 * np.exp(-((t - .96) / .07) ** 2))
            paths.append((p, r, .10, 1, 0, 1))
        g = stalks(paths, seg, lod < 2)
        m = lathe([(.34, -.15), (.29, .0), (.31, .10), (.38, .17), (.42, .195), (.41, .225), (.28, .27), (.01, .29)], 48 if lod == 0 else 14, lambda r, z, A: r * (1 + .10 * np.sin(A * 3 + 1) * smooth(.05, .25, z)))
        m.uv = [[[.02, 0]] * len(f) for f in m.f]
        g.merge(m)
        ob = to_obj(g, 'anemone', weld=0, smooth_angle=0)
        bake_ao(ob, .12, 24)
        print('  anemone', P.put(f'anemone_L{lod}', ob, byuv(.35)))
        bpy.data.objects.remove(ob, do_unlink=True)


def relics(P):
    """Scanned portraits blown up to temple size: an emperor's head and a guardian lion, in the city's own stone."""
    for name, src, size, tris in (('bust', 'marble_bust_01', 7.0, (17000, 5200, 900)), ('lion', 'lion_head', 3.4, (22000, 5600, 900))):
        ob = scan(src)
        set_v(ob, get_v(ob) * size)
        displace(ob, lambda v, n: size * (.0016 * noise(v / size, 30, 3) - .010 * np.clip(noise(v / size, 7, 5) - .35, 0, 1)))
        decimate(ob, tris[0])
        shade(ob, 0)
        bake_ao(ob, size * .28, 48)
        P.lods(name, ob, (None, *tris[1:]), paint=rock_paint)


def guardians(P):
    """The eight figures around the rotunda: a crowned keeper with her book and chained globe, and a rearing horse, Poseidon's animal."""
    def plinth(a, b):
        g = Geo().merge(block((a, a, .6), .6, 1, .03, .12), xform((0, 0, .30)))
        g.merge(block((b, b, .45), .6, 2, .02, .1, {'-y': (1, .7), '+y': (1, .7), '-x': (1, .7), '+x': (1, .7)}), xform((0, 0, .80)))
        return to_obj(g, 'pl', smooth_angle=42)
    for name, src, high, turn, base, tris in (('keeper', 'gothic_statue', 7.8, 0.0, (7.6, 7.1), (27700, 7600, 1300)), ('steed', 'horse_statue_01', 7.6, 0.0, (5.6, 5.0), (20000, 5600, 1100))):
        ob = scan(src)
        v = get_v(ob)
        v[:, 2] -= v[:, 2].min()
        v *= high / v[:, 2].max()
        v[:, :2] -= (v[:, :2].max(0) + v[:, :2].min(0)) / 2
        c, s = np.cos(turn), np.sin(turn)
        v[:, :2] = v[:, :2] @ np.array([[c, s], [-s, c]])
        set_v(ob, v + (0, 0, .96))
        displace(ob, lambda v, n: .004 * noise(v, 2.2, 3) - .03 * np.clip(noise(v, .6, 5) - .55, 0, 1))
        decimate(ob, tris[0])
        shade(ob, 0)
        ob = join([ob, plinth(*base)], name)
        bake_ao(ob, 1.6, 48)
        P.lods(name, ob, (None, *tris[1:]), paint=rock_paint)


GROUPS = dict(
    bommie=[bommies],
    coral=[staghorn, table, brain, cauliflower, massive],
    growth=[leather, barrel, pillars, barnacles, fronds, feather, rubble, shell, host],
    relic=[relics, guardians],
)

if __name__ == '__main__':
    for name in sys.argv[1:] or GROUPS:
        reset()
        P = Pack(name)
        for fn in GROUPS[name]:
            fn(P)
        P.write()
