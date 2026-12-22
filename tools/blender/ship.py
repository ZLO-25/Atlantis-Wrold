"""A 36 m wooden trader, broken in two on the outer ring. Every plank, rib and beam is its own piece."""
from __future__ import annotations

import sys

import numpy as np

from architecture import chipped
from kit import TAU, Geo, Pack, bake_ao, decimate, fbm, get_v, grid_faces, lathe, noise, reset, set_v, smooth, to_obj, xform
from statue import tubes

L, B, D = 36.0, 4.7, 6.4          # length, half beam, depth amidships
BREAK = .40                       # where the hull snapped


def section(u, v):
    """Hull surface: u 0 stern .. 1 bow, v 0 keel .. 1 gunwale. Returns x, y, z (port half)."""
    u, v = np.asarray(u, float), np.asarray(v, float)
    full = np.sin(np.pi * np.clip(.13 + .80 * u, 0, 1)) ** .62 * (1 - smooth(.72, 1.02, u) * .93)
    fine = 1.9 - 1.15 * np.sin(np.pi * np.clip(.1 + .85 * u, 0, 1))       # finer sections at the ends
    y = B * full * np.clip(v, 0, 1) ** (.42 * fine) * (1 - .10 * smooth(.75, 1.1, v))
    sheer = 1.9 * (2 * u - .95) ** 2 + 1.5 * smooth(.28, 0, u)
    rock = 1.1 * smooth(.80, 1, u) ** 1.6 + .5 * smooth(.12, 0, u)
    z = rock + v * (D + sheer - rock)
    x = (u - .5) * L + smooth(.8, 1, u) * v * 3.0 - smooth(.15, 0, u) * v * 1.5
    return np.stack(np.broadcast_arrays(x, y, z), -1)


def beam(path, w, h, up=(0, 0, 1), taper=None):
    """Rectangular timber swept along a path; h along `up`."""
    P = np.asarray(path, float)
    n = len(P)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
    U = np.broadcast_to(np.asarray(up, float), P.shape)
    S = np.cross(T, U)
    S /= np.linalg.norm(S, axis=1, keepdims=True) + 1e-9
    U = np.cross(S, T)
    k = np.ones(n) if taper is None else np.asarray(taper)
    c = .14
    prof = [(-1, -1 + c), (-1 + c, -1), (1 - c, -1), (1, -1 + c), (1, 1 - c), (1 - c, 1), (-1 + c, 1), (-1, 1 - c)]
    V = np.stack([P + S * (a * w / 2 * k)[:, None] + U * (b * h / 2 * k)[:, None] for a, b in prof], 0)
    g = Geo().add(V.reshape(-1, 3), grid_faces(8, n, True)[:, ::-1])
    g.f += [[i * n for i in range(8)], [i * n + n - 1 for i in range(8)][::-1]]
    g.uv += [np.zeros((8, 2)).tolist()] * 2
    g.tag += [(0, 0, 0)] * 2
    return g


def snap(v):
    """Break the hull: the stern half rolls to starboard and settles deeper."""
    out = v.copy()
    m = v[:, 0] < (BREAK - .5) * L
    p = np.array([(BREAK - .5) * L, 0, 0])
    q = v[m] - p
    M = xform((-2.6, -1.4, -.4), (.30, .16, -.20))
    out[m] = q @ M[:3, :3].T + M[:3, 3] + p
    return out


def hull():
    rng = np.random.default_rng(3)
    g = Geo()
    strakes = 15
    stop = lambda u: abs(u - BREAK) < .012
    for side in (1, -1):
        for s in range(strakes):
            v0, v1 = s / strakes, (s + .965) / strakes
            u = 0.004 + rng.random() * .05
            while u < .995:
                du = rng.uniform(.13, .20)
                u1 = min(u + du, .998)
                a, b = u + .0012, u1 - .0012
                u = u1
                if a < BREAK < b:                     # splintered ends at the break
                    a, b = (a, BREAK - rng.uniform(.004, .05)) if rng.random() < .5 else (BREAK + rng.uniform(.004, .05), b)
                mid = (a + b) / 2
                hole = side > 0 and .52 < mid < .74 and 3 <= s <= 9
                gone = .10 + .34 * smooth(.62, 1, s / strakes) + .35 * np.exp(-((mid - BREAK) / .07) ** 2)
                if hole or rng.random() < gone:
                    if rng.random() < .45:
                        b = a + (b - a) * rng.uniform(.15, .45)      # a stump stays nailed on
                    else:
                        continue
                if b - a < .008:
                    continue
                n = max(4, int((b - a) * 60))
                uu = np.linspace(a, b, n)
                jag = rng.uniform(-.004, .004, 4)
                lift = rng.uniform(0, .05) + (rng.random() < .12) * rng.uniform(.1, .45) * np.linspace(0, 1, n) ** 2
                rows = []
                for vv, off in ((v0, 0), (v0, .13), (v1, .13), (v1, 0)):
                    e = uu.copy()
                    e[0] += jag[0] if vv == v0 else jag[1]
                    e[-1] += jag[2] if vv == v0 else jag[3]
                    p = section(e, vv)
                    q = section(e, np.clip(vv + .02, 0, 1.02)) - section(e, np.clip(vv - .02, 0, 1.02))
                    t = np.gradient(p, axis=0)
                    nn = np.cross(t, q)
                    nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-9
                    nn *= np.sign(nn[:, 1:2] + 1e-6)
                    rows.append(p + nn * (off + lift)[:, None] if np.ndim(lift) else p + nn * (off + lift))
                V = np.stack(rows, 0)
                f = grid_faces(4, n, True)
                f = np.concatenate([f, [[0, n, 2 * n, 3 * n], [4 * n - 1, 3 * n - 1, 2 * n - 1, n - 1]]])
                V = V * (1, side, 1)
                g.add(V.reshape(-1, 3), f[:, ::-1] if side < 0 else f)
    # ribs
    for k, u in enumerate(np.linspace(.05, .95, 27)):
        if stop(u):
            continue
        for side in (1, -1):
            top = rng.uniform(.78, 1.10) if rng.random() < .75 else rng.uniform(.45, .75)
            v = np.linspace(.0, top, 14)
            p = section(np.full(14, u), v) * (1, side * .965, 1) + (0, 0, .04)
            p[:, 1] -= side * .10
            g.merge(beam(p, .30, .30, (1, 0, 0), 1 - .25 * v))
    # keel, keelson, stem, stern post, wales
    for a, b in ((0, BREAK - .008), (BREAK + .008, .93)):
        u = np.linspace(a, b, 20)
        p = section(u, 0 * u)
        g.merge(beam(p + (0, 0, -.22), .42, .62))
        g.merge(beam(p + (0, 0, .34), .34, .30))
    v = np.linspace(-.02, 1.22, 16)
    g.merge(beam(section(np.full(16, .985), v) * (1, 0, 1) + (.35, 0, 0), .40, .75, (1, 0, 0)))
    g.merge(beam(section(np.full(16, .004), np.linspace(-.02, 1.05, 16)) * (1, 0, 1) - (.2, 0, 0), .40, .60, (1, 0, 0)))
    for side in (1, -1):
        for vv, w in ((1.0, .34), (.66, .26)):
            for a, b in ((.01, BREAK - .02), (BREAK + .03, .62 if side > 0 and vv > .9 else .985)):
                u = np.linspace(a, b, 26)
                g.merge(beam(section(u, vv) * (1, side, 1) + (0, side * .14, .02), w, .30))
    # deck beams and planks at v = .78
    for u in np.linspace(.06, .92, 24):
        if stop(u) or rng.random() < .16:
            continue
        p = section(u, .76)
        cut = rng.uniform(.2, .9) if rng.random() < .25 else -1
        y = np.linspace(-p[1] * .98, p[1] * .98 if cut < 0 else p[1] * (cut - .4), 8)
        g.merge(beam(np.stack([0 * y + p[0], y, p[2] + .10 * (1 - (y / p[1]) ** 2)], 1), .26, .28))
    y = -B
    while y < B:
        w = .34
        u = rng.random() * .08
        while u < .95:
            u1 = u + rng.uniform(.10, .18)
            a, b = u, min(u1 - .002, .95)
            u = u1
            if a < BREAK < b:
                b = BREAK - rng.uniform(.005, .03)
            hatch = abs(y + w / 2) < 1.35 and (.55 < (a + b) / 2 < .69 or .18 < (a + b) / 2 < .27)
            if hatch or rng.random() < .34 or b - a < .02:
                continue
            uu = np.linspace(a, b, 6)
            p = section(uu, .76)
            if (np.abs(y + w / 2) > p[:, 1] * .97).any():
                continue
            q = np.stack([p[:, 0], 0 * uu + y + w / 2, p[:, 2] + .30 + .10 * (1 - ((y + w / 2) / p[:, 1]) ** 2)], 1)
            if rng.random() < .12:
                q[:, 2] += np.linspace(0, rng.uniform(-1.6, .7), 6)
            g.merge(beam(q, w * .93, .09))
        y += w
    # stern cabin front and rail posts
    for y in np.linspace(-3.2, 3.2, 17):
        if rng.random() < .25 or abs(y) < .6:
            continue
        p = section(.20, .76)
        z0 = p[2] + .3
        g.merge(beam(np.stack([np.full(4, p[0]), np.full(4, y), np.linspace(z0, z0 + 2.5 * rng.uniform(.5, 1), 4)], 1), .36, .10, (1, 0, 0)))
    for u in np.linspace(.03, .97, 34):
        for side in (1, -1):
            if rng.random() < .4 or stop(u) or (side > 0 and u > .61):
                continue
            p = section(u, 1.0) * (1, side, 1)
            g.merge(beam(np.stack([p, p + (0, 0, .5), p + (0, 0, 1.0)]), .13, .13, (1, 0, 0)))
    # bowsprit, broken masts
    b0 = section(.985, 1.05) * (1, 0, 1)
    g.merge(tubes([(np.stack([b0 + (-1, 0, -.1), b0 + (2.4, 0, 1.0), b0 + (5.2, .1, 2.0)]), np.array([.30, .26, .18]))], 12))
    for u, h, r in ((.62, 3.4, .42), (.27, 5.2, .32)):
        p = section(u, .02) * (1, 0, 1)
        zt = section(u, .76)[2] + h
        t = np.linspace(0, 1, 8)
        g.merge(tubes([(np.stack([0 * t + p[0], 0 * t, p[2] + (zt - p[2]) * t], 1), r * (1 - .12 * t))], 14))
        g.merge(lathe([(r * 1.10, 0), (r * 1.18, .05), (r * 1.18, .25), (r * 1.10, .3)], 16, metal=1.0), xform((p[0], 0, zt - h * .45)))
    g.deform(snap)
    return g


def wreck(P):
    ob = to_obj(hull(), 'ship', smooth_angle=35)
    chipped(ob, .05, .8, 4)
    print('  hull tris', sum(len(p.vertices) - 2 for p in ob.data.polygons))
    decimate(ob, 58000)
    bake_ao(ob, 3.5, 40, -.4)
    P.lods('ship', ob, (None, 20000, 4200))

    rng = np.random.default_rng(8)
    g = Geo()                                          # fallen mast with yard and shrouds
    t = np.linspace(0, 1, 26)
    g.merge(tubes([(np.stack([-11 + 22 * t, .3 * np.sin(t * 3), .45 + 1.1 * t], 1), .40 * (1 - .5 * t))], 14))
    yard = np.stack([4.5 + 1.8 * (t - .5), -6.5 + 13 * t, 1.5 + .9 * (t - .5)], 1)
    g.merge(tubes([(yard, .20 * (1 - .5 * np.abs(t * 2 - 1)))], 10))
    for x in (-7, -2, 3.2, 8):
        r = .43 - .009 * (x + 11)
        g.merge(lathe([(r, 0), (r + .05, .04), (r + .05, .24), (r, .28)], 14, metal=1.0), xform((x, .3 * np.sin((x + 11) / 22 * 3), .45 + 1.1 * (x + 11) / 22), (0, np.pi / 2, 0)))
    for k in range(9):
        a = yard[int(2 + k * 2.6)]
        b = np.array([rng.uniform(-9, 9), rng.uniform(-6, 6), .05])
        s = np.linspace(0, 1, 14)
        g.merge(tubes([(a + (b - a) * s[:, None] - np.stack([0 * s, 0 * s, np.sin(s * np.pi) * rng.uniform(.3, .9)], 1) * (a[2] > .3) + (0, 0, .06), np.full(14, .035))], 5))
    # hoops of a crow's nest
    g.merge(lathe([(.55, 0), (.95, .05), (1.0, .8), (.93, .85), (.90, .1), (.5, .06)], 18, lambda r, z, a: r * (1 + .02 * np.sin(a * 18))), xform((9.2, .3, 1.55), (0, 1.35, 0)))
    ob = to_obj(g, 'mast', smooth_angle=40)
    chipped(ob, .03, 1.2, 9)
    bake_ao(ob, 1.5, 40, 0.0)
    P.lods('mast', ob, (None, 2600, 700))

    g = Geo()                                          # iron anchor, 3 m
    t = np.linspace(0, 1, 12)
    g.merge(tubes([(np.stack([0 * t, 0 * t, 3.0 * t], 1), .11 * (1 - .2 * t))], 10), metal=.45)
    a = np.linspace(-1.05, 1.05, 22)
    g.merge(tubes([(np.stack([np.sin(a) * 1.25, 0 * a, .02 + 1.25 - np.cos(a) * 1.25], 1), .10 * (1 - .45 * np.abs(a / 1.05) ** 3))], 10), metal=.45)
    for s in (-1, 1):
        g.merge(beam([(s * .72, 0, .62), (s * .92, 0, .72), (s * 1.12, 0, .88)], .62, .06, (0, 0, 1), [1.0, .7, .12]), metal=.45)
    g.merge(beam([(0, -1.25, 2.75), (0, 0, 2.75), (0, 1.25, 2.75)], .20, .20, (0, 0, 1), [.7, 1, .7]))
    th = np.linspace(0, TAU, 20)
    g.merge(tubes([(np.stack([np.cos(th) * .24, 0 * th, 3.2 + np.sin(th) * .24], 1), np.full(20, .045))], 7), metal=.45)
    ob = to_obj(g, 'anchor', smooth_angle=45)
    chipped(ob, .02, 1.5, 2)
    bake_ao(ob, 1.0, 40, False)
    P.lods('anchor', ob, (None, 600, 160))

    for name, seed in (('chest', 1), ('crate', 2)):
        rng = np.random.default_rng(seed)
        g = Geo()
        W, H, T = (1.5, .62, .95) if name == 'chest' else (1.3, 1.1, 1.3)
        k = 5 if name == 'chest' else 6
        for s in (-1, 1):
            for i in range(k):
                z = H * (i + .5) / k
                g.merge(beam([(-W / 2, s * T / 2, z), (0, s * T / 2, z), (W / 2, s * T / 2, z)], .06, H / k * .95))
                g.merge(beam([(s * W / 2, -T / 2, z), (s * W / 2, 0, z), (s * W / 2, T / 2, z)], .06, H / k * .95))
        g.merge(beam([(-W / 2, 0, .04), (0, 0, .04), (W / 2, 0, .04)], T, .07))
        for sx in (-1, 1):
            for sy in (-1, 1):
                g.merge(beam([(sx * W / 2, sy * T / 2, -.02), (sx * W / 2, sy * T / 2, H / 2), (sx * W / 2, sy * T / 2, H + .02)], .13, .13, (1, 0, 0)), metal=1.0 if name == 'chest' else 0)
        if name == 'chest':                            # open lid and a heap of orichalcum coins
            a = np.linspace(0, np.pi, 11)
            for i in range(10):
                m = (a[i] + a[i + 1]) / 2
                R = T / 2
                g.merge(beam([(x, T / 2 + .02 + R * .55 * np.sin(m), H + .05 + R - R * np.cos(m)) for x in (-W / 2, 0, W / 2)], R * .30, .06, (0, np.sin(m), -np.cos(m))))
            for i in range(150):
                r, b = np.sqrt(rng.random()), rng.random() * TAU
                x, y = r * np.cos(b) * W * .44, r * np.sin(b) * T * .42
                z = H * (.72 + .42 * (1 - r * r)) + rng.uniform(-.03, .03)
                g.merge(lathe([(.001, -.012), (.062, -.012), (.066, 0), (.062, .012), (.001, .012)], 10, metal=1.0), xform((x, y, z), (rng.normal() * .5, rng.normal() * .5, 0)))
        ob = to_obj(g, name, smooth_angle=40)
        chipped(ob, .012, 3, seed)
        bake_ao(ob, .8, 40)
        P.lods(name, ob, (None, 1500, 320))


GROUPS = dict(ship=[wreck])

if __name__ == '__main__':
    for name in sys.argv[1:] or GROUPS:
        reset()
        P = Pack(name)
        for fn in GROUPS[name]:
            fn(P)
        P.write()
