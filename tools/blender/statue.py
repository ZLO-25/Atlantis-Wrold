"""Marble figures: the broken colossus of Poseidon, his fallen head, and temple guardians.

Anatomy comes from the CC0 MakeHuman base body, drapery is carved procedurally over the posed body,
hair and beard from a few hundred modelled locks, then everything is fused and eroded.
"""
from __future__ import annotations

import sys

import bpy
import numpy as np

import time

from architecture import chipped, rough_cutter
from architecture import cut as _cut
from human import Human
from kit import TAU, Geo, Pack, bake_ao, cell, decimate, displace, dup, fbm, get_n, get_v, grid_faces, join, lathe, mod, noise, remesh, reset, select, set_v, shade, smooth, to_obj, xform, block

HERO = {
    'macrodetails/caucasian-male-young': .55, 'macrodetails/caucasian-male-old': .45,
    'macrodetails/universal-male-young-maxmuscle-averageweight': .62, 'macrodetails/universal-male-old-maxmuscle-averageweight': .38,
    'macrodetails/proportions/male-young-maxmuscle-averageweight-idealproportions': .8,
    'torso/torso-muscle-pectoral-incr': .5, 'torso/torso-muscle-dorsi-incr': .5, 'stomach/stomach-tone-incr': .9, 'torso/torso-vshape-incr': .3,
}
MAID = {
    'macrodetails/caucasian-female-young': 1.0, 'macrodetails/universal-female-young-averagemuscle-averageweight': 1.0,
    'macrodetails/proportions/female-young-averagemuscle-averageweight-idealproportions': .9, 'nose/nose-greek-incr': .8,
}


T0 = time.time()


def tick(msg):
    print(f'  [{time.time() - T0:6.1f}s] {msg}', flush=True)


def cut(ob, cutter, op='DIFFERENCE'):
    """Remeshed solids are watertight, so the fast manifold solver applies."""
    return _cut(ob, cutter, op, 'MANIFOLD')


def human(targets, rot):
    from human import pack
    have = pack('targets.pack')[0]['targets']
    missing = [k for k in targets if k not in have]
    if missing:
        raise SystemExit(f'missing morphs {missing}')
    h = Human(targets)
    h.pose(rot)
    g = Geo().add(h.body_zup(), h.faces)
    ob = to_obj(g, 'body', smooth_angle=0)
    return ob, h


def zup(p):
    return np.array([p[0], -p[2], p[1]])


def carve(ob, k=1.1, it=26):
    """Unsharp mask on the surface: deepens the anatomy the way a sculptor would."""
    me = ob.data
    e = np.empty(len(me.edges) * 2, np.int32)
    me.edges.foreach_get('vertices', e)
    e = e.reshape(-1, 2)
    v0, n = get_v(ob), get_n(ob)
    v = v0.copy()
    deg = np.bincount(e.ravel(), minlength=len(v)).astype(float)[:, None]
    for _ in range(it):
        s = np.zeros_like(v)
        np.add.at(s, e[:, 0], v[e[:, 1]])
        np.add.at(s, e[:, 1], v[e[:, 0]])
        v = v * .4 + s / np.maximum(deg, 1) * .6
    d = np.clip(((v0 - v) * n).sum(1), -.16, .16)
    hand = smooth(0, 1, np.linalg.norm(v0 - v, axis=1) / .30)
    set_v(ob, v0 + n * (k * d * (1 - hand))[:, None])
    return ob


def largest(ob, share=.08):
    """Drop floating crumbs: keep connected pieces holding at least `share` of the vertices."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    import bmesh
    me = ob.data
    e = np.empty(len(me.edges) * 2, np.int32)
    me.edges.foreach_get('vertices', e)
    e = e.reshape(-1, 2)
    nv = len(me.vertices)
    _, lab = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (nv, nv)), False)
    keep = np.bincount(lab) >= share * nv
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.where(~keep[lab])[0]], context='VERTS')
    bm.to_mesh(me)
    bm.free()
    return ob


def pleat(x, sharp=.55):
    """Broad rounded ridges between narrow valleys, 0..1."""
    return np.abs(np.sin(x / 2)) ** sharp


def ring_blur(r, k):
    w = np.ones(2 * k + 1) / (2 * k + 1)
    return np.convolve(np.concatenate([r[-k:], r, r[:k]]), w, 'valid')


def robe(V, top, bottom, pad=.08, amp=.24, count=26, flare=.25, seed=0, slant=0.0, nt=300, nz=110, c=(0, 0), hem=.0, tight=.3):
    """Carved drapery as a closed solid. Cloth follows the body outline, falls straight from the widest point and breaks into pleats.

    top / bottom: height, or fn(theta). slant: pleats run diagonally (a mantle) instead of falling.
    """
    th = np.arange(nt) / nt * TAU
    zt = top(th) if callable(top) else np.full(nt, float(top))
    zb = bottom(th) if callable(bottom) else np.full(nt, float(bottom))
    lv = np.linspace(zt.max() + .2, zb.min() - .2, 90)
    turn = np.cos(th[:, None] - th[None])
    hull = lambda h: np.min(np.where(turn > .15, h[None] / np.maximum(turn, .15), 1e3), 1)   # cloth spans hollows
    body = np.stack([ring_blur(hull(outline(V, z, th, 0, .3, c)), 5) for z in lv])       # level x theta
    for _ in range(3):
        body[1:-1] = (body[:-2] + 2 * body[1:-1] + body[2:]) / 4
    hang = body.copy()
    dz = lv[0] - lv[1]
    for i in range(1, len(lv)):
        hang[i] = np.maximum(body[i], hang[i - 1] - .05 * dz)
    t = np.linspace(0, 1, nz)
    rows = []
    cs = np.stack([np.cos(th), np.sin(th)], 1)
    for tt in t:
        z = zt + (zb - zt) * tt
        k = np.clip((lv[0] - z) / dz, 0, len(lv) - 1.001)
        i = k.astype(int)
        f = k - i
        j = np.arange(nt)
        rb = body[i, j] * (1 - f) + body[i + 1, j] * f
        rh = hang[i, j] * (1 - f) + hang[i + 1, j] * f
        press = np.exp(-(rh - rb) / .28)
        q = np.concatenate([cs * 1.6, z[:, None] * .16], 1)
        w = noise(q, 1.0, seed) * 1.5 + noise(q, 2.3, seed + 3) * .55
        arc = th * count + w * 2.2
        if slant:
            arc = arc * .30 + z * 7.5 + slant * np.cos(th - .5) * 7
        fall = smooth(0, .45, tt)
        big = pleat(arc) * (.62 + .38 * noise(np.concatenate([cs * 3.1, z[:, None] * .05], 1), 1.0, seed + 5))
        fine = pleat(arc * (2 if not slant else 1.9) + 1.3 + w * 3, .7)
        a = amp * (.32 + .68 * fall) * (1 - tight * press)
        rr = rh + pad + flare * tt ** 1.6 + a * (big * 1.15 + fine * .30 - .45)
        rr = rr + hem * smooth(.94, 1, tt)
        rows.append(np.stack([c[0] + cs[:, 0] * rr, c[1] + cs[:, 1] * rr, z], 1))
    lo, hi = rows[-1].copy(), rows[0].copy()
    rows = [np.array([[*c, 0]]) * (1, 1, 0) + (hi - (*c, 0)) * (.002, .002, 1)] + rows + [np.array([[*c, 0]]) + (lo - (*c, 0)) * (.002, .002, 1)]
    R = np.stack(rows, 1)
    return to_obj(Geo().add(R.reshape(-1, 3), grid_faces(nt, len(rows), True)[:, ::-1]), 'robe', weld=0, smooth_angle=0)


def roll(path, r, twist=5, folds=5, amp=.22, seg=22):
    """A rolled band of cloth following a closed or open path."""
    P = np.asarray(path, float)
    n = len(P)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    up = np.array([0, 0, 1.0])
    B = np.cross(T, up)
    B /= np.linalg.norm(B, axis=1, keepdims=True) + 1e-9
    N = np.cross(B, T)
    a = np.arange(seg) / seg * TAU
    t = np.linspace(0, 1, n)
    rr = (r if np.ndim(r) else np.full(n, r))[None] * (1 + amp * np.sin(a[:, None] * folds + t[None] * TAU * twist))
    v = P[None] + (np.cos(a)[:, None] * rr)[..., None] * B[None] + (np.sin(a)[:, None] * rr)[..., None] * N[None]
    return to_obj(Geo().add(v.reshape(-1, 3), grid_faces(seg, n, True)), 'roll', smooth_angle=0)


def fuse(obs, name, voxel, relax=1):
    ob = join(obs, name)
    for m in list(ob.modifiers):
        ob.modifiers.remove(m)
    tick(f'fuse {name}')
    remesh(ob, voxel, relax)
    tick(f'fused {name}: {len(ob.data.polygons)} faces')
    return ob


def crop_below(ob, z):
    select(ob)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.bisect(plane_co=(0, 0, z), plane_no=(0, 0, 1), clear_inner=True, use_fill=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def close_body(ob):
    """Cap eye sockets and mouth so the voxel remesh stays solid."""
    select(ob)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.fill_holes(sides=0)
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def outline(V, z, th, pad, tol=.3, c=(0, 0)):
    m = np.abs(V[:, 2] - z) < tol
    P = V[m][:, :2] - c
    a, r = np.arctan2(P[:, 1], P[:, 0]), np.hypot(P[:, 0], P[:, 1])
    d = np.cos(a[None] - th[:, None])
    return np.max(np.where(d > .3, r[None] * d, 0), 1) + pad


def weather(ob, amp, freq=.9, seed=0):
    def fn(v, n):
        f1, f2, _ = cell(v, freq * 1.4, seed)
        pits = -np.clip(noise(v, freq * 3.2, seed + 3) - .45, 0, 1) * 1.6
        return amp * (.5 * fbm(v, freq, 4, seed) + pits - .5 * np.clip(.12 - (f2 - f1), 0, .12) * 8 * (noise(v, freq * .4, seed + 9) > .2))
    return displace(ob, fn)


# ---------------------------------------------------------------- colossus
def poseidon(P):
    K = 3.1                                          # metres per model unit
    body, h = human(HERO, {
        'clavicle.R': (0, 0, -14), 'upperarm01.R': (0, -10, -84), 'lowerarm01.R': (-18, 0, -26), 'wrist.R': (0, 0, 8),
        'upperarm01.L': (14, 0, -20), 'lowerarm01.L': (-52, 18, 0),
        'spine05': (0, 6, 3), 'spine03': (-3, 6, -4), 'spine01': (-3, 4, -4), 'neck01': (4, -10, 3),
        'upperleg01.L': (-20, 10, 4), 'lowerleg01.L': (28, 0, 0), 'foot.L': (4, 0, 0), 'upperleg01.R': (4, -6, -3),
        **{f'finger{i}-{j}.R': (0, 0, -34) for i in range(2, 6) for j in (1, 2, 3)},
        **{f'finger{i}-{j}.L': (-18, 0, 0) for i in range(2, 6) for j in (1, 2)},
    })
    close_body(body)
    V = get_v(body)
    foot = V[:, 2].min()
    hip = zup(h.joint['upperleg01.L____head'])[2] + .75
    carve(body)
    V = get_v(body)
    lower = V[np.abs(V[:, 0]) < 3.2]
    skirt = robe(lower, hip + .1, foot + .04, .10, .40, 24, .35, 3, hem=.04)
    # mantle folded over the skirt, its edge rising to the left hip
    mantle = robe(lower, lambda a: hip + .15 + .3 * np.cos(a - .6), lambda a: hip - 3.1 + 1.7 * np.cos(a - .5), .34, .20, 22, .12, 11, slant=1.0, nz=70)
    # rolled himation edge around the hips, up over the left shoulder and down the arm
    th = np.linspace(0, TAU, 90)
    wz = hip + .10 + .34 * np.cos(th - .6)
    wr = np.array([outline(V, z, np.array([a]), .16)[0] for z, a in zip(wz, th)])
    wr = np.convolve(np.concatenate([wr[-6:], wr, wr[:6]]), np.ones(7) / 7, 'same')[6:-6]
    waist = roll(np.stack([np.cos(th) * wr, np.sin(th) * wr, wz], 1), .34, 9, 4, .26)
    sh = zup(h.joint['upperarm01.L____head'])
    el = zup(h.joint['lowerarm01.L____head'])
    wr_ = zup(h.joint['wrist.L____head'])
    bands = []
    for k in range(5):
        o = (k - 2) * .17
        p = np.array([[1.25 + o, 1.35, hip + .3], [1.45 + o, 1.35, hip + 2.4], [sh[0] - .10 + o, 1.05, sh[2] - .2], [sh[0] + o, .15, sh[2] + .52],
                      [sh[0] + .15 + o, -.75, sh[2] - .35], [(sh[0] + el[0]) / 2 + o, -1.0, (sh[2] + el[2]) / 2 - .2],
                      [el[0] + .15 + o, -.70, el[2] - .3], [wr_[0] + o * .8, wr_[1] + .3, wr_[2] + .1 - .25 * abs(k - 2) * .3]])
        t = np.linspace(0, len(p) - 1, 70)
        q = np.stack([np.interp(t, np.arange(len(p)), p[:, i]) for i in range(3)], 1)
        for _ in range(9):
            q[1:-1] = (q[:-2] + q[1:-1] * 2 + q[2:]) / 4
        bands.append(roll(q, .17 + .03 * (k % 2), 1.5, 3, .30, 14))
    ob = fuse([body, skirt, mantle, waist, *bands], 'pos', .055, 1)
    v = get_v(ob)
    v[:, 2] -= foot
    set_v(ob, v * K)
    nk = (zup(h.joint['neck02____head']) - (0, 0, foot)) * K
    ob_ = cut(ob, rough_cutter((9, 9, 12), nk + (0, 0, 6.3), (.18, .16, 0), 1.0, .28, 3))
    fa = (zup(h.joint['lowerarm01.R____tail']) - (0, 0, foot)) * K
    cut(ob, rough_cutter((9, 9, 12), fa + (-1.0, 0, 6.0), (0, .35, 0), .8, .35, 5))
    # a long fracture across the chest
    ch = (zup(h.joint['spine02____head']) - (0, 0, foot)) * K
    c = rough_cutter((26, 26, .16), ch + (0, 0, 1.0), (.12, .50, 0), .9, .22, 8)
    cut(ob, c)
    largest(ob, .05)
    weather(ob, .16, .42, 2)
    decimate(ob, 62000)
    shade(ob, 0)
    bake_ao(ob, 7, 48, 0.0)
    P.lods('poseidon', ob, (None, 15000, 3000))


def lock(base, normal, down, L, r, curl, seed, seg=8, n=22):
    """One carved S-curved lock of hair."""
    rng = np.random.default_rng(seed)
    t = np.linspace(0, 1, n)
    side = np.cross(normal, down)
    side /= np.linalg.norm(side) + 1e-9
    ph = rng.random() * TAU
    P = base + down * (L * t)[:, None] + normal * (r * .9 + .30 * r * np.sin(t * 9 + ph) + .10 * L * t * (1 - t))[:, None]
    P = P + side * (curl * np.sin(t * np.pi * 2.6 + ph) * (.25 + t))[:, None]
    tip = curl * 1.3 * smooth(.72, 1, t)
    P = P + side * (np.sin(t * 11) * tip * .8)[:, None] + normal * (np.cos(t * 11) * tip * .55)[:, None]
    rad = r * np.sqrt(np.clip(np.sin((t * .93 + .07) * np.pi) * 1.15, .05, 1)) * (1 - .35 * t)
    return P, rad


def tubes(paths, seg=8):
    g = Geo()
    a = np.arange(seg) / seg * TAU
    for P, rad in paths:
        T = np.gradient(P, axis=0)
        T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
        up = np.where(np.abs(T[:, 2:3]) > .9, np.array([[0, 1.0, 0]]), np.array([[0, 0, 1.0]]))
        B = np.cross(T, up)
        B /= np.linalg.norm(B, axis=1, keepdims=True) + 1e-9
        N = np.cross(B, T)
        k = 1 + .22 * np.cos(a * 3)
        v = P[None] + (np.cos(a) * k)[:, None, None] * (rad[None, :, None] * B[None]) + (np.sin(a) * k)[:, None, None] * (rad[None, :, None] * N[None])
        n = len(P)
        f = grid_faces(seg, n, True)[:, ::-1]
        b = g.n
        g.add(v.reshape(-1, 3), f)
        g.f.append([b + i * n for i in range(seg)])
        g.f.append([b + i * n + n - 1 for i in range(seg)][::-1])
        g.uv += [np.zeros((seg, 2)).tolist()] * 2
        g.tag += [(0, 0, 0)] * 2
    return g


def chisel(ob, eyes, mouth):
    """Cut the features deeper than life, the way a head meant to be read from the harbour was carved."""
    V = get_v(ob)
    X, Y, Z = V.T
    ez = eyes[0][2]
    front = smooth(eyes[0][1] + .55, eyes[0][1] + .15, Y)
    bump = lambda x, z, w, h: np.exp(-(x / w) ** 2 - (z / h) ** 2)
    d = 0 * X
    for e in eyes:
        d += .15 * bump(X - e[0], Z - ez, .25, .17)                     # socket
        d -= .09 * bump(X - e[0] * 1.05, Z - ez - .31, .34, .09)        # brow
        d -= .05 * bump(X - e[0] * 1.25, Z - ez + .46, .22, .16)        # cheekbone
    tip = mouth + .36
    ridge = np.clip((ez + .22 - Z) / (ez + .22 - tip), 0, 1) * smooth(tip - .13, tip + .02, Z)
    d -= (.06 + .13 * ridge) * (ridge > 0) * np.exp(-(X / (.085 + .05 * ridge)) ** 2)
    d -= .055 * bump(X, Z - mouth - .075, .24, .05) + .065 * bump(X, Z - mouth + .085, .20, .055)
    d += .10 * bump(X, Z - mouth, .25, .030)
    V[:, 1] += d * front
    set_v(ob, V)


def bearded_head(P):
    """Colossal bearded head with a diadem, broken at the neck, about 11 m tall."""
    tg = dict(HERO)
    tg.update({'nose/nose-greek-incr': .8, 'nose/nose-scale-vert-incr': .3, 'eyebrows/eyebrows-trans-forward': .9, 'eyebrows/eyebrows-angle-down': .5,
               'cheek/l-cheek-bones-incr': .7, 'cheek/r-cheek-bones-incr': .7, 'head/head-square': .4, 'forehead/forehead-trans-forward': .3,
               'mouth/mouth-lowerlip-volume-incr': .5, 'mouth/mouth-angles-down': .4, 'cheek/l-cheek-inner-decr': .5, 'cheek/r-cheek-inner-decr': .5})
    body, h = human(tg, {})
    close_body(body)
    nk = zup(h.joint['neck01____head'])[2]
    eyes = [zup(h.joint[f'eye.{s}____head']) for s in 'LR']
    chisel(body, eyes, zup(h.joint['oris01____head'])[2])
    V = get_v(body)
    top = V[:, 2].max()
    ey = np.mean(eyes, 0)
    N_all = get_n(body)
    mass = dup(body, 'mass')
    crop_below(body, nk - .55)
    # blank classical eyeballs between heavy lids
    parts = [body]
    for e in eyes:
        s = to_obj(lathe([(np.cos(a) * .165, np.sin(a) * .165) for a in np.linspace(-np.pi / 2, np.pi / 2, 16)], 24), 'eye', smooth_angle=0)
        set_v(s, get_v(s) + e + (0, .02, 0))
        parts.append(s)
        t = np.linspace(-1.25, 1.25, 16)
        for lift, r in ((.62, .036), (-.42, .026)):
            el = lift * np.cos(t * 1.15)
            lid = np.stack([np.sin(t) * np.cos(el), -np.cos(t) * np.cos(el), np.sin(el)], 1) * .178
            parts.append(to_obj(tubes([(e + (0, .02, 0) + lid, r * (1 - .5 * (t / 1.25) ** 2))]), 'lid', smooth_angle=0))
    N = N_all
    face_front = ey[1]
    chin = V[(np.abs(V[:, 0]) < .1) & (V[:, 2] > nk + .2) & (V[:, 2] < ey[2] - .7) & (V[:, 1] < ey[1] + .1)][:, 2].min()
    mouth = zup(h.joint['oris01____head'])[2]
    sel = V[:, 2] > nk
    paths = []
    rng = np.random.default_rng(12)
    cz = ey[2]

    def sample(mask, k, seed):
        idx = np.where(mask)[0]
        g = np.random.default_rng(seed)
        pick = []
        order = g.permutation(idx)
        dmin = k
        for i in order:
            if all(np.linalg.norm(V[i] - V[j]) > dmin for j in pick):
                pick.append(i)
        return pick
    X, Y, Z = V.T
    # solid hair and beard mass under the locks, so no gap shows skin
    mh = smooth(cz + .58, cz + .80, Z + .10 * np.abs(X)) + smooth(ey[1] + .72, ey[1] + .98, Y) * smooth(nk + .1, nk + .6, Z)
    mb = smooth(mouth + .30, mouth - .02, Z - .55 * smooth(.40, .62, np.abs(X))) * smooth(nk + .05, chin - .2, Z) * smooth(ey[1] + 1.25, ey[1] + .85, Y)
    lipm = np.exp(-(X / .26) ** 2 - ((Z - mouth) / .13) ** 2) * (Y < ey[1] + .2)
    mh, mb = np.clip(mh, 0, 1), np.clip(mb * (1 - 1.2 * lipm), 0, 1)
    c0 = np.exp(-(X / .5) ** 2) * smooth(mouth - .1, chin + .05, Z)
    grow = N * (mh * .17 + mb * .17)[:, None] + np.stack([0 * X, -.16 * mb * c0, -.62 * mb * c0], 1)
    # scalp: everything above/behind the hairline
    hair = sel & (Z > mouth - .15) & ((Z > cz + .62 - .10 * np.abs(X)) | (Y > ey[1] + .78)) & (N[:, 2] > -.75) & (Y > ey[1] - .1)
    crown = np.array([0, ey[1] + 1.15, top])
    for i in sample(hair, .15, 1):
        d = V[i] - crown
        d[2] = -.35 - abs(d[2]) * .4
        d /= np.linalg.norm(d)
        d -= N[i] * (d @ N[i])
        d /= np.linalg.norm(d) + 1e-9
        low = smooth(cz + .8, mouth, V[i][2])
        paths.append(lock(V[i] + N[i] * .13 * mh[i], N[i], (d + np.array([0, .10, -.5]) * low) / 1.0, .55 + .45 * low + .15 * rng.random(), .092 + .022 * rng.random(), .045 + .035 * low, i))
    # beard: jaw, chin, upper lip
    jaw = sel & (Z < mouth + .16) & (Z > chin - .28) & (Y < ey[1] + 1.05) & (N[:, 2] < .75)
    side_b = sel & (Z < cz - .1) & (Z >= mouth + .16) & (np.abs(X) > .50) & (Y < ey[1] + .95) & (Y > ey[1] + .22)
    lips = (np.abs(X) < .30) & (np.abs(Z - mouth) < .17) & (Y < ey[1] + .2)
    for i in sample((jaw | side_b) & ~lips, .125, 2):
        dn = np.array([X[i] * .16, -.10, -1.0])
        dn /= np.linalg.norm(dn)
        c = np.exp(-(X[i] / .55) ** 2)
        L = .40 + .45 * c * smooth(mouth + .1, chin, Z[i]) + .20 * rng.random()
        paths.append(lock(V[i] + grow[i] * .8, N[i] * (.8 if Z[i] > chin else .4) + np.array([0, -.4, 0]) * (Z[i] <= chin), dn, L, .078 + .022 * rng.random(), .055 + .025 * c, i + 5000))
    for s in (-1, 1):                                  # moustache
        for k in range(7):
            b = np.array([s * (.05 + .035 * k), ey[1] - .02 + .02 * k, mouth + .19 - .008 * k])
            j = np.argmin(np.linalg.norm(V - b, axis=1))
            paths.append(lock(V[j] + N[j] * .03, N[j], np.array([s * .82, .10, -.62]), .52 + .05 * k, .052, .05, 900 + k + 50 * s))
        for k in range(8):                             # brows
            e = eyes[0 if s > 0 else 1]
            b = np.array([e[0] + s * (-.24 + .07 * k), e[1] - .25 + .012 * k * k * .3, e[2] + .235 + .05 * np.sin(k / 7 * np.pi)])
            j = np.argmin(np.linalg.norm(V - b, axis=1))
            paths.append(lock(V[j], N[j], np.array([s * .95, .12, -.12]), .20, .036, .02, 700 + k + 50 * s))
    hairob = to_obj(tubes(paths), 'hair', smooth_angle=0)
    set_v(mass, V + grow)
    crop_below(mass, nk - .55)
    ob = fuse([*parts, mass, hairob], 'head', .024, 1)
    cut(ob, rough_cutter((9, 9, 9), (0, 0, nk + .32 - 4.5), (.12, .10, 0), .22, 1.0, 6))
    largest(ob, .2)
    # orichalcum diadem
    th = np.linspace(0, TAU, 120, endpoint=False)
    zr = cz + .86
    V2 = get_v(ob)
    cy = ey[1] + 1.0
    m = np.abs(V2[:, 2] - zr) < .22
    Pm = V2[m][:, :2] - (0, cy)
    a, r = np.arctan2(Pm[:, 1], Pm[:, 0]), np.hypot(Pm[:, 0], Pm[:, 1])
    rr = np.max(np.where(np.cos(a[None] - th[:, None]) > .9, r[None] * np.cos(a[None] - th[:, None]), 0), 1)
    rr = np.convolve(np.concatenate([rr[-15:], rr, rr[:15]]), np.ones(21) / 21, 'same')[15:-15] * .95
    g = Geo()
    tilt = lambda y: -.10 * (y - cy)
    prof = [(0.0, -.13), (.07, -.13), (.09, -.10), (.07, -.07), (.07, .07), (.09, .10), (.07, .13), (.0, .13)]
    vv = np.stack([np.stack([np.cos(th) * (rr + o), cy + np.sin(th) * (rr + o), zr + z + tilt(cy + np.sin(th) * rr)], 1) for o, z in prof], 1)
    g.add(vv.reshape(-1, 3), grid_faces(120, len(prof), True), metal=1.0)
    for k in range(11):                                # rays of the crown
        ang = -np.pi / 2 + (k - 5) * .30
        i = int((ang % TAU) / TAU * 120) % 120
        H = (.95 if k % 2 else .62) * (1 - .035 * abs(k - 5))
        if k in (1, 8):
            H *= .35
        R = rr[i] + .05
        t = np.linspace(0, 1, 9)
        w = .13 * (1 - t) ** .8 + .006
        base = np.array([np.cos(ang) * R, cy + np.sin(ang) * R, zr + .1 + tilt(cy + np.sin(ang) * R)])
        tn, nn = np.array([-np.sin(ang), np.cos(ang), 0]), np.array([np.cos(ang), np.sin(ang), 0])
        ph = np.arange(6) / 6 * TAU
        v = base + nn * (.10 * t[None, :, None]) + np.array([0, 0, 1.0]) * (H * t)[None, :, None] + (np.cos(ph)[:, None] * w[None])[..., None] * tn + (np.sin(ph)[:, None] * w[None] * .42)[..., None] * nn
        g.add(v.reshape(-1, 3), grid_faces(6, 9, True)[:, ::-1], metal=1.0)
    dia = to_obj(g, 'diadem', smooth_angle=50)
    K = 3.0
    for o in (ob, dia):
        v = get_v(o) - (0, cy, nk)
        set_v(o, v * K)
    weather(ob, .045, .55, 5)
    decimate(ob, 52000)
    shade(ob, 0)
    ob = join([ob, dia], 'poseidon_head')
    bake_ao(ob, 2.2, 48, False)
    P.lods('poseidon_head', ob, (None, 13000, 2600))


def trident(P):
    """Fallen orichalcum trident, 34 m long, lying along X."""
    g = Geo()
    g.merge(lathe([(.62, 0), (.70, .3), (.55, .7), (.48, 1.2), (.46, 12), (.62, 12.3), (.62, 12.9), (.46, 13.2), (.44, 23.5), (.75, 24.0), (.95, 24.6), (.75, 25.2), (.4, 25.4)], 28, metal=1.0))
    t = np.linspace(0, 1, 24)
    for s in (-1, 0, 1):
        if s:
            x = s * (3.4 * np.sin(np.clip(t * 1.7, 0, 1) * np.pi / 2))
            z = 25.0 + np.where(t < .5, 2.2 * t, 1.1 + (t - .5) * 13.0)
        else:
            x, z = 0 * t, 25.0 + 9.4 * t
        r = .40 * (1 - .35 * t)
        g.merge(tubes([(np.stack([x, 0 * t, z], 1), r)], 14), metal=1.0)
        tip = np.array([x[-1], 0, z[-1]])
        # barbed head
        v = [tip + d for d in np.array([[0, 0, 2.5], [.95, 0, -.5], [0, .34, .3], [-.95, 0, -.5], [0, -.34, .3], [0, 0, -.1]])]
        g.add(np.array(v), [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1], [5, 2, 1], [5, 3, 2], [5, 4, 3], [5, 1, 4]], metal=1.0)
    ob = to_obj(g, 'trident', smooth_angle=40)
    v = get_v(ob)
    set_v(ob, np.stack([v[:, 2] - 17, v[:, 1], -v[:, 0]], 1))
    chipped(ob, .05, .5, 2)
    bake_ao(ob, 1.5, 40, False)
    P.lods('trident', ob, (None, 1400, 300))


# ---------------------------------------------------------------- guardians
def maiden(P):
    """Robed caryatid, 9.4 m tall with plinth."""
    body, h = human(MAID, {
        'upperarm01.L': (4, 0, -38), 'upperarm01.R': (4, 0, 38), 'lowerarm01.L': (-8, 0, -8), 'lowerarm01.R': (-46, -24, 0),
        'upperleg01.L': (-9, 0, 0), 'lowerleg01.L': (13, 0, 0), 'neck01': (6, 8, 0), 'spine03': (0, 0, 2)})
    close_body(body)
    V = get_v(body)
    foot = V[:, 2].min()
    chest = zup(h.joint['spine01____head'])[2] + .1
    waist = zup(h.joint['spine04____head'])[2] + .3
    nk = zup(h.joint['neck01____head'])
    carve(body, .7)
    V = get_v(body)
    core = V[(np.abs(V[:, 0]) < 1.62) | (V[:, 2] < waist - 2.4)]
    skirt = robe(core, waist + .1, foot + .04, .10, .30, 25, .22, 5, c=(0, .1), hem=.03)
    over = robe(core, chest + 1.05, lambda a: waist - 1.25 - .35 * np.cos(a * 2) - .12 * np.sin(a * 11), .10, .13, 34, .38, 8, c=(0, .1), nz=80, tight=.2)
    tb = np.linspace(0, TAU, 80)
    rb = outline(V[np.abs(V[:, 0]) < 1.6], waist, tb, .16, c=(0, .1))
    belt = roll(np.stack([np.cos(tb) * rb, .1 + np.sin(tb) * rb, np.full(80, waist + .02)], 1), .10, 14, 3, .25, 12)
    N = get_n(body)
    ey = np.mean([zup(h.joint[f'eye.{s}____head']) for s in 'LR'], 0)
    top = V[:, 2].max()
    X, Y, Z = V.T
    # hair: scalp raised into combed waves running back to the bun
    hair = smooth(.40, .62, Z - ey[2] + .10 * np.abs(X)) + smooth(.62, .92, Y - ey[1]) * smooth(nk[2] + .30, nk[2] + .75, Z)
    hair = np.clip(hair, 0, 1)
    comb = np.arctan2(X, Z - ey[2] - .1) * 15 + 1.2 * np.sin((Y - ey[1]) * 6)
    set_v(body, V + N * (hair * (.13 + .085 * pleat(comb, .8)))[:, None])
    bun = to_obj(tubes([(np.stack([np.cos(t) * .26 * (1 - k * .25), 0 * t + ey[1] + 1.72 + .10 * k, ey[2] + .32 + np.sin(t) * .26 * (1 - k * .25)], 1), np.full(40, .12)) for k in range(4) for t in [np.linspace(0, 6.6, 40)]], 10), 'bun', smooth_angle=0)
    eyes = []
    for s in 'LR':
        e = zup(h.joint[f'eye.{s}____head'])
        o = to_obj(lathe([(np.cos(a) * .15, np.sin(a) * .15) for a in np.linspace(-np.pi / 2, np.pi / 2, 14)], 20), 'eye', smooth_angle=0)
        set_v(o, get_v(o) + e + (0, .02, 0))
        eyes.append(o)
    ob = fuse([body, skirt, over, belt, bun, *eyes], 'maiden', .036, 1)
    K = .50
    v = get_v(ob)
    v[:, 2] -= foot
    set_v(ob, v * K + (0, 0, .9))
    plinth = lambda: to_obj(Geo().merge(block((3.0, 3.0, .5), .6, 1, .03, .12), xform((0, 0, .25))).merge(block((2.5, 2.5, .45), .6, 2, .02, .1, {'-y': (1, .7), '+y': (1, .7), '-x': (1, .7), '+x': (1, .7)}), xform((0, 0, .70))), 'pl', smooth_angle=42)
    weather(ob, .022, 1.6, 7)
    full = dup(ob, 'full')
    decimate(full, 21000)
    shade(full, 0)
    full = join([full, plinth()], 'maiden')
    bake_ao(full, 1.6, 40)
    P.lods('maiden', full, (None, 5600, 1200))
    bpy.data.objects.remove(full, do_unlink=True)
    cut(ob, rough_cutter((9, 9, 9), (0, 0, .9 + (chest - foot) * K + 4.2), (.25, .42, 0), .30, .9, 4))
    decimate(ob, 15000)
    shade(ob, 0)
    ob = join([ob, plinth()], 'maiden_b')
    bake_ao(ob, 1.6, 40)
    P.lods('maiden_b', ob, (None, 4200, 900))


def warrior(P):
    """Headless athlete with a cloak over one shoulder, plus a toppled torso."""
    body, h = human(HERO, {
        'upperarm01.L': (6, 0, -34), 'lowerarm01.L': (-24, 0, -6), 'upperarm01.R': (-20, 0, 22), 'lowerarm01.R': (-60, 0, 0),
        'spine04': (0, 0, 4), 'spine02': (0, 8, -7), 'upperleg01.R': (-16, -6, -2), 'lowerleg01.R': (22, 0, 0), 'upperleg01.L': (3, 4, 2)})
    close_body(body)
    V = get_v(body)
    foot = V[:, 2].min()
    hip = zup(h.joint['upperleg01.L____head'])[2] + .75
    carve(body)
    V = get_v(body)
    knee = zup(h.joint['lowerleg01.L____head'])[2]
    kilt = robe(V[np.abs(V[:, 0]) < 2.4], hip + .1, lambda a: knee + .7 - .35 * np.cos(a * 2) - .3 * np.sin(a), .08, .24, 24, .30, 9, nz=70)
    tb = np.linspace(0, TAU, 80)
    rb = outline(V[np.abs(V[:, 0]) < 1.9], hip + .05, tb, .10)
    belt = roll(np.stack([np.cos(tb) * rb, np.sin(tb) * rb, np.full(80, hip + .05)], 1), .13, 0, 2, .1, 12)
    ob = fuse([body, kilt, belt], 'war', .045, 1)
    K = .52
    v = get_v(ob)
    v[:, 2] -= foot
    set_v(ob, v * K + (0, 0, .9))
    J = lambda n: (zup(h.joint[n]) - (0, 0, foot)) * K + (0, 0, .9)
    cut(ob, rough_cutter((5, 5, 5), J('neck02____head') + (0, 0, 2.55), (.2, .2, 0), .16, 1.6, 3))
    cut(ob, rough_cutter((2.2, 2.6, 2.4), J('lowerarm01.L____head') + (.75, 0, -1.1), (0, .3, 0), .12, 1.6, 7))
    largest(ob, .04)
    weather(ob, .025, 1.6, 3)
    torso = dup(ob, 'torso')
    plinth = to_obj(Geo().merge(block((3.9, 3.4, .5), .6, 1, .03, .12), xform((0, 0, .25))).merge(block((3.4, 2.9, .45), .6, 2, .02, .1, {'-y': (1, .7), '+y': (1, .7), '-x': (1, .7), '+x': (1, .7)}), xform((0, 0, .70))), 'pl', smooth_angle=42)
    decimate(ob, 17000)
    shade(ob, 0)
    ob = join([ob, plinth], 'warrior')
    bake_ao(ob, 1.6, 40)
    P.lods('warrior', ob, (None, 4800, 1000))
    bpy.data.objects.remove(ob, do_unlink=True)
    k = J('upperleg01.L____tail')
    cut(torso, rough_cutter((8, 8, 8), (0, 0, k[2] - 4.4), (.2, .25, 0), .25, 1.2, 14))
    decimate(torso, 12000)
    shade(torso, 0)
    v = get_v(torso) - (0, 0, k[2] + 1.8)
    M = xform((0, 0, .75), (1.35, .3, .4), 1.25)
    set_v(torso, v @ M[:3, :3].T + M[:3, 3])
    bake_ao(torso, 1.6, 40, 0.0)
    P.lods('torso', torso, (None, 3400, 700))


GROUPS = dict(colossus=[poseidon, trident], head=[bearded_head], maiden=[maiden], warrior=[warrior])

if __name__ == '__main__':
    for name in sys.argv[1:] or GROUPS:
        reset()
        P = Pack(name)
        for fn in GROUPS[name]:
            fn(P)
        P.write()
