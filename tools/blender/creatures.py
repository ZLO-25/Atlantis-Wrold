"""Sea life, all facing Blender -Y (game +Z). Lofted from measured body outlines, no rigs: the shaders swim them.

Vertex colours: R ambient occlusion, G part id / 4 (0 body, 1 fin, 2 iris, 3 mouth or pupil, 4 teeth), B glow, A flex weight.
UV0: x runs nose (0) to tail (1), y belly (0) to back (1). Colour patterns are painted from these in the shader.
"""
from __future__ import annotations

import sys

import bpy
import numpy as np

from kit import TAU, Geo, Pack, bake_ao, decimate, displace, fbm, get_n, get_v, grid_faces, join, lathe, mod, noise, reset, set_v, shade, smooth, to_obj, xform, cell
from statue import tubes

BODY, FIN, IRIS, DARK, TOOTH = 0, .25, .5, .75, 1.0


def curve(pts, s):
    """Monotone-ish smooth interpolation through (s, value) pairs."""
    from scipy.interpolate import PchipInterpolator
    p = np.asarray(pts, float)
    return PchipInterpolator(p[:, 0], p[:, 1])(s)


def loft(L, top, bot, wid, ns, nr, sq=2.0, part=BODY, bend=None, dense=1.0):
    """Closed body, nose at -Y. top / bot / wid are outlines in units of L."""
    s = np.linspace(0, 1, ns) ** dense
    zt, zb, w = curve(top, s) * L, curve(bot, s) * L, np.maximum(curve(wid, s) * L, 1e-4 * L)
    a = np.arange(nr) / nr * TAU
    S, A = np.meshgrid(np.arange(ns), a, indexing='xy')
    c, sn = np.cos(A), np.sin(A)
    e = 2 / sq
    x = np.sign(c) * np.abs(c) ** e * w[S]
    zc, hz = (zt + zb) / 2, (zt - zb) / 2
    z = zc[S] + np.sign(sn) * np.abs(sn) ** e * hz[S]
    y = (s[S] - .5) * L
    v = np.stack([x, y, z], -1).reshape(-1, 3)
    if bend is not None:
        v = bend(v)
    f = grid_faces(nr, ns, True)
    uv = np.stack([s[S].ravel(), (sn.ravel() + 1) / 2], 1)[f]
    g = Geo().add(v, f[:, ::-1], metal=part, uv=uv[:, ::-1])
    for i, k in ((0, 0.0), (ns - 1, 1.0)):                # close nose and tail
        ring = [j * ns + i for j in range(nr)]
        g.f.append(ring if i == 0 else ring[::-1])
        g.uv.append([[k, .5]] * nr)
        g.tag.append((part, 0, 0))
    return g


def fin(outline, thick, part=FIN, M=None, nu=10, nv=5, s0=0.0, s1=1.0):
    """Flat fin. outline(t) gives root (y, z) and tip (y, z) for t 0..1 leading to trailing edge."""
    t, h = np.linspace(0, 1, nu), np.linspace(0, 1, nv)
    r, tip = outline(t)
    T, H = np.meshgrid(np.arange(nu), h, indexing='ij')
    p = r[T] + (tip[T] - r[T]) * H[..., None]
    th = thick * (1 - H) ** .7 * np.sin(np.pi * np.clip(t[T] * .9 + .08, 0, 1)) ** .6
    g = Geo()
    f = grid_faces(nu, nv)
    e, up = r[-1] - r[0], (tip - r).mean(0)
    if e[0] * up[1] - e[1] * up[0] < 0:                     # keep the outside facing out
        f = f[:, ::-1]
    uv = np.stack([s0 + (s1 - s0) * t[T].ravel(), H.ravel()], 1)[f]
    for sd in (1, -1):
        v = np.stack([sd * th, p[..., 0], p[..., 1]], -1).reshape(-1, 3)
        g.add(v, f if sd > 0 else f[:, ::-1], metal=part, uv=uv if sd > 0 else uv[:, ::-1])
    if M is not None:
        g.deform(lambda v: v @ np.asarray(M)[:3, :3].T + np.asarray(M)[:3, 3])
    return g


def eye(r, pos, side, iris=.62, seg=14):
    """Domed eye looking along +-X."""
    g = Geo()
    prof = [(np.sin(a) * r, np.cos(a) * r * .55) for a in np.linspace(np.pi / 2, 0.001, 7)]
    k = int(iris * 7)
    M = np.eye(4)
    M[:3, :3] = np.array([[0, 0, side], [side, 0, 0], [0, 1, 0]], float)
    M[:3, 3] = pos
    g.merge(lathe(prof[:7 - k + 1], seg, metal=IRIS), M)
    g.merge(lathe(prof[7 - k:], seg, metal=DARK), M)
    return g


def arc(pts):
    """Fin outline from two polylines: root and tip, resampled."""
    root, tip = np.asarray(pts[0], float), np.asarray(pts[1], float)

    def fn(t):
        def res(q):
            k = np.linspace(0, 1, len(q))
            return np.stack([curve(np.stack([k, q[:, i]], 1), t) if len(q) > 2 else np.interp(t, k, q[:, i]) for i in (0, 1)], 1)
        return res(root), res(tip)
    return fn


def flex(fn=None, glow=None):
    def paint(p, n, c):
        a = fn(p, c) if fn else np.zeros(len(p))
        g = glow(p, c) if glow else c[:, 2]
        return np.stack([c[:, 0], c[:, 1], g, a], 1)
    return paint


# ---------------------------------------------------------------- reef fish
SPECIES = {
    # length, top, bottom, half width, tail (span, fork), dorsal and anal (start, end, height, trailing lift), eye (s, z, r)
    'fish_tang': dict(L=.30, top=[(0, .0), (.06, .10), (.25, .25), (.5, .27), (.75, .18), (.9, .06), (1, .045)], bot=[(0, -.02), (.08, -.10), (.3, -.24), (.5, -.25), (.75, -.17), (.9, -.05), (1, -.04)], wid=[(0, .01), (.1, .045), (.35, .085), (.6, .07), (.85, .025), (1, .012)], tail=(.26, .35), dorsal=(.24, .90, .10, .5), anal=(.45, .90, .09, .5), eye=(.15, .10, .026), pec=.13),
    'fish_angel': dict(L=.34, top=[(0, .01), (.07, .11), (.25, .29), (.5, .34), (.78, .22), (.92, .07), (1, .055)], bot=[(0, -.02), (.1, -.13), (.3, -.27), (.55, -.30), (.8, -.18), (.92, -.06), (1, -.05)], wid=[(0, .015), (.12, .06), (.35, .095), (.6, .075), (.88, .025), (1, .014)], tail=(.24, .0), dorsal=(.22, .97, .13, 1.3), anal=(.48, .97, .13, 1.2), eye=(.16, .09, .026), pec=.14),
    'fish_butterfly': dict(L=.22, top=[(0, .0), (.13, .025), (.24, .13), (.45, .245), (.68, .22), (.88, .07), (1, .05)], bot=[(0, -.02), (.13, -.035), (.27, -.13), (.5, -.215), (.70, -.185), (.88, -.06), (1, -.045)], wid=[(0, .008), (.1, .025), (.35, .075), (.6, .06), (.88, .02), (1, .012)], tail=(.30, .12), dorsal=(.28, .97, .13, 1.0), anal=(.50, .96, .12, 1.0), eye=(.20, .06, .026), pec=.12),
    'fish_anthias': dict(L=.13, top=[(0, .0), (.08, .07), (.3, .155), (.55, .15), (.8, .08), (.93, .045), (1, .045)], bot=[(0, -.02), (.1, -.08), (.35, -.145), (.6, -.13), (.8, -.07), (.93, -.04), (1, -.04)], wid=[(0, .015), (.12, .05), (.35, .075), (.6, .06), (.88, .022), (1, .014)], tail=(.36, 1.1), dorsal=(.22, .82, .11, .6), anal=(.55, .80, .09, .8), eye=(.14, .05, .030), pec=.15),
    'fish_jack': dict(L=.55, top=[(0, .0), (.08, .08), (.3, .165), (.5, .155), (.75, .08), (.93, .022), (1, .025)], bot=[(0, -.02), (.1, -.075), (.35, -.15), (.55, -.14), (.78, -.065), (.93, -.02), (1, -.023)], wid=[(0, .012), (.12, .045), (.35, .075), (.6, .06), (.88, .018), (1, .012)], tail=(.40, 1.25), dorsal=(.45, .90, .085, -.6), anal=(.54, .90, .075, -.6), eye=(.12, .035, .022), pec=.20),
    'fish_sardine': dict(L=.20, top=[(0, .0), (.1, .055), (.35, .095), (.6, .085), (.85, .04), (1, .025)], bot=[(0, -.015), (.1, -.06), (.35, -.105), (.6, -.09), (.85, -.035), (1, -.022)], wid=[(0, .01), (.12, .035), (.4, .05), (.7, .035), (1, .010)], tail=(.24, 1.1), dorsal=(.44, .60, .07, -.3), anal=(.72, .84, .035, 0), eye=(.09, .015, .020), pec=.10),
    'fish_lantern': dict(L=.12, top=[(0, .02), (.05, .10), (.2, .15), (.4, .13), (.7, .075), (.92, .04), (1, .04)], bot=[(0, -.04), (.08, -.11), (.25, -.14), (.5, -.11), (.75, -.06), (.92, -.035), (1, -.035)], wid=[(0, .025), (.1, .07), (.3, .08), (.6, .05), (.88, .022), (1, .014)], tail=(.26, .8), dorsal=(.42, .62, .10, .1), anal=(.55, .76, .08, .1), eye=(.12, .05, .050), pec=.10),
    'fish_grouper': dict(L=1.10, top=[(0, .0), (.07, .06), (.25, .155), (.45, .175), (.7, .125), (.9, .065), (1, .062)], bot=[(0, -.045), (.08, -.095), (.28, -.155), (.5, -.16), (.72, -.10), (.9, -.055), (1, -.055)], wid=[(0, .03), (.12, .085), (.32, .115), (.6, .09), (.88, .032), (1, .020)], tail=(.24, -.35), dorsal=(.26, .88, .085, .7), anal=(.62, .84, .085, .8), eye=(.17, .085, .020), pec=.17),
}


def fish(P):
    for name, d in SPECIES.items():
        L = d['L']
        for lod, (ns, nr, nu, nv) in enumerate(((26, 16, 12, 4), (12, 8, 5, 2), (6, 5, 3, 2))):
            g = loft(L, d['top'], d['bot'], d['wid'], ns, nr, 2.1, dense=1.15)
            span, fork = d['tail'][0] * L, d['tail'][1]
            q = np.linspace(-1, 1, 7)
            h0 = d['top'][-1][1] * L
            y1 = .5 * L
            reach = span * (.62 + .25 * np.abs(q) ** 1.5 * fork + (.05 if fork < .1 else 0) * (1 - q * q))
            tail = (np.stack([np.full(7, y1 - .012 * L), q * h0], 1), np.stack([y1 + reach * (1 - (.0 if fork >= .1 else .18) * np.abs(q) ** 3), q * span * .5], 1))
            g.merge(fin(arc(tail), .006 * L, nu=max(nu - 3, 4 if lod < 2 else 3), nv=nv + (lod == 0), s0=1, s1=1))
            for (a, b, h, lift), top in ((d['dorsal'], True), (d['anal'], False)):
                t = np.linspace(a, b, 6)
                rz = curve(d['top' if top else 'bot'], t) * L * .96
                k = np.linspace(0, 1, 6)
                sgn = 1 if top else -1
                env = np.sin(np.pi * np.clip(k * .82 + .12, 0, 1)) ** .55 * h * L * (1 + .55 * lift * k if lift > 0 else np.exp(-3.2 * k) * 1.7 + .22)
                tip = np.stack([(t - .5) * L + (.03 + .10 * k + .05 * max(lift, 0)) * L, rz + sgn * env], 1)
                g.merge(fin(arc((np.stack([(t - .5) * L, rz], 1), tip)), .006 * L, nu=nu, nv=nv, s0=a, s1=b))
            if lod < 2:
                ps = .30
                wp = curve(d['wid'], ps) * L
                for s in (1, -1):
                    lp = d['pec'] * L
                    f = fin(arc(([(0, -.02 * L), (0, .02 * L)], [(lp * .92, -lp * .42), (lp, .0), (lp * .8, lp * .34)])), .003 * L, nu=max(4, nu // 2), nv=nv, s0=ps, s1=ps)
                    g.merge(f, xform((s * wp * .92, (ps - .5) * L, -.04 * L), (0, s * .35, -s * .55)))
                es, ez, er = d['eye']
                we = curve(d['wid'], es) * L
                zt, zb = curve(d['top'], es) * L, curve(d['bot'], es) * L
                k = (ez * L - (zt + zb) / 2) / ((zt - zb) / 2)
                for s in (1, -1):
                    g.merge(eye(er * L, (s * we * np.sqrt(max(.05, 1 - k * k)) * .93, (es - .5) * L, ez * L), s, seg=12 if lod == 0 else 6))
            ob = to_obj(g, name, weld=1e-5, smooth_angle=0)
            if lod < 2:
                bake_ao(ob, L * .3, 24, False)
            def glow(p, c, L=L, name=name):
                if name != 'fish_lantern':
                    return 0 * p[:, 0]
                k = np.abs((p[:, 1] / L * 11) % 1 - .5) * 2
                return ((p[:, 2] < -.045 * L) & (k > .55) & (c[:, 1] < .1)) * 1.0
            print(f'  {name}', P.put(f'{name}_L{lod}', ob, flex(None, glow)))
            bpy.data.objects.remove(ob, do_unlink=True)


# ---------------------------------------------------------------- big animals
def shark(P):
    """Great white, 5 m."""
    L = 4.6
    top = [(0, .005), (.006, .015), (.04, .040), (.12, .072), (.28, .112), (.42, .115), (.62, .078), (.82, .034), (.95, .018), (1, .020)]
    bot = [(0, .000), (.006, -.007), (.04, -.022), (.12, -.055), (.28, -.098), (.42, -.102), (.62, -.066), (.82, -.028), (.95, -.016), (1, -.018)]
    wid = [(0, .001), (.006, .010), (.03, .030), (.10, .060), (.25, .088), (.40, .090), (.62, .055), (.82, .024), (.94, .026), (1, .010)]
    g = loft(L, top, bot, wid, 130, 56, 2.08, dense=1.12)
    ob = to_obj(g, 'shark', smooth_angle=0)
    v = get_v(ob)
    y = v[:, 1] / L + .5
    # crescent mouth on the underside, gill slits
    mx = np.abs(v[:, 0]) / (.052 * L)
    my = .082 + .042 * mx ** 2
    under = smooth(-.010, -.028, v[:, 2] / L)
    mouth = np.exp(-((y - my) / .0058) ** 2) * (mx < 1.02) * under
    gill = np.zeros(len(v))
    zc = v[:, 2] / L
    for k in range(5):
        gy = .232 + .0145 * k + .10 * (zc + .01) ** 2 * 6
        gill = np.maximum(gill, np.exp(-((y - gy) / .0026) ** 2) * (np.abs(zc + .012) < .046 - .002 * k))
    n = get_n(ob)
    set_v(ob, v - n * ((mouth * .030 + gill * .014) * L * .5)[:, None])
    fins = Geo()
    fins.merge(fin(arc(([(-.10 * L, .108 * L), (.055 * L, .098 * L)], [(.045 * L, .235 * L), (.085 * L, .205 * L), (.080 * L, .112 * L)])), .010 * L, nu=22, nv=9, s0=.4, s1=.55))
    fins.merge(fin(arc(([(.33 * L, .032 * L), (.365 * L, .026 * L)], [(.37 * L, .052 * L), (.385 * L, .046 * L), (.383 * L, .03 * L)])), .003 * L, nu=8, nv=4, s0=.85, s1=.87))
    fins.merge(fin(arc(([(.34 * L, -.026 * L), (.372 * L, -.021 * L)], [(.378 * L, -.045 * L), (.392 * L, -.04 * L), (.388 * L, -.025 * L)])), .003 * L, nu=8, nv=4, s0=.85, s1=.87))
    q = np.linspace(-1, 1, 11)
    lead = np.stack([np.full(11, .478 * L) + 0 * q, q * .019 * L], 1)
    tip = np.stack([.505 * L + (.155 * np.abs(q) ** 1.25 - .018 * (1 - q * q)) * L + (.022 * (q > .5)) * L, np.where(q > 0, .165, .130) * q * L], 1)
    fins.merge(fin(arc((lead, tip)), .008 * L, nu=30, nv=10, s0=1, s1=1))
    for s in (1, -1):
        w = fin(arc(([(-.052 * L, 0), (.052 * L, 0)], [(.115 * L, .245 * L), (.135 * L, .225 * L), (.075 * L, .045 * L)])), .009 * L, nu=20, nv=10, s0=.35, s1=.45)
        fins.merge(w, xform((s * .078 * L, -.155 * L, -.052 * L), (0, s * 1.95, 0)))
        w = fin(arc(([(-.02 * L, 0), (.03 * L, 0)], [(.045 * L, .062 * L), (.056 * L, .054 * L), (.05 * L, .01 * L)])), .004 * L, nu=9, nv=5, s0=.66, s1=.7)
        fins.merge(w, xform((s * .036 * L, .165 * L, -.052 * L), (0, s * 2.2, 0)))
        fins.merge(eye(.0088 * L, (s * .0525 * L, -.408 * L, .021 * L), s, .95, 16))
        for k in range(13):                           # upper teeth
            m = (k + .6) / 13
            x = s * m * .050 * L
            yy = (my_ := .082 + .042 * m ** 2) - .5
            z = -.040 * L - .006 * L * m ** 0
            h = (.0135 - .005 * m) * L
            t = np.array([[-.0036 * L, 0, 0], [.0036 * L, 0, 0], [0, .0012 * L, -h]])
            base = np.array([x, yy * L - .0025 * L, -curve([(0, .030), (.5, .036), (1, .030)], m) * L - .004 * L])
            fins.add(base + t, [[0, 1, 2]], metal=TOOTH)
            fins.add(base + t, [[2, 1, 0]], metal=TOOTH)
    f = to_obj(fins, 'fins', smooth_angle=0)
    ob = join([ob, f], 'shark')
    bake_ao(ob, .5, 32, False)

    def paint(p, n, c):
        y = p[:, 1] / L + .5
        mx = np.abs(p[:, 0]) / (.052 * L)
        m = np.exp(-((y - .083 - .042 * mx ** 2) / .0060) ** 2) * (mx < 1.02) * (p[:, 2] < -.012 * L)
        part = np.where((c[:, 1] < .1) & (m > .45), DARK, c[:, 1])
        zc = p[:, 2] / L
        g = np.zeros(len(p))
        for k in range(5):
            gy = .232 + .0145 * k + .10 * (zc + .01) ** 2 * 6
            g = np.maximum(g, np.exp(-((y - gy) / .0030) ** 2) * (np.abs(zc + .012) < .046 - .002 * k))
        return np.stack([c[:, 0] * (1 - .75 * g * (c[:, 1] < .1)), part, 0 * y, smooth(.25, 1.1, y)], 1)
    P.lods('shark', ob, (None, 3600, 700), paint)


def manta(P):
    """Reef manta, 4.6 m span. X is the wing axis."""
    S = 2.3
    nu, nv = 90, 40
    for lod, (nu, nv) in enumerate(((96, 40), (40, 16), (16, 8))):
        u = np.linspace(-1, 1, nu)
        a = np.abs(u)
        lead = -.92 + .30 * a + .62 * a ** 2.2 + .72 * smooth(.55, 1, a) * a ** 3 * .9
        trail = .78 - .62 * a ** .85 + .95 * smooth(.45, 1, a) * a ** 2 * .92
        trail = np.maximum(trail, lead + .02)
        th = .235 * (1 - a) ** .9 * (1 - .35 * a) + .012 * (1 - a ** 6)
        dihed = .10 * a ** 2 * 1.2
        c = np.linspace(0, 1, nv) ** 1.0
        U, C = np.meshgrid(np.arange(nu), c, indexing='ij')
        prof = np.sqrt(C) * (1 - C) ** .85 * 2.0
        y = lead[U] + (trail[U] - lead[U]) * C
        g = Geo()
        for s in (1, -1):
            z = dihed[U] + s * th[U] * prof * (.62 if s > 0 else .48)
            f = grid_faces(nu, nv)
            v = np.stack([u[U] * S, y, z], -1).reshape(-1, 3)
            uv = np.stack([(u[U].ravel() + 1) / 2, C.ravel()], 1)
            k = f if s > 0 else f[:, ::-1]
            g.add(v, k, uv=uv[k])
        ob = to_obj(g, 'manta', weld=2e-3, smooth_angle=0)
        x = Geo()
        for s in (1, -1):                            # cephalic lobes, eyes
            t = np.linspace(0, 1, 12 if lod == 0 else 5)
            q = np.stack([s * (.30 + .05 * np.sin(t * 2)), -.86 - .40 * t, .02 - .10 * t ** 1.5], 1)
            k = np.array([[1, 0, 0]])
            lob = tubes([(q, .085 * (1 - .55 * t))], 12 if lod == 0 else 6)
            lob.deform(lambda v, s=s: np.stack([s * .33 + (v[:, 0] - s * .33) * .35, v[:, 1], v[:, 2] * 1.5], 1))
            x.merge(lob, metal=FIN)
            if lod < 2:
                x.merge(eye(.042, (s * .455, -.76, .055), s, .8, 12))
        t = np.linspace(0, 1, 16 if lod == 0 else 5)
        x.merge(tubes([(np.stack([0 * t, .72 + 1.75 * t, .035 - .05 * t], 1), .032 * (1 - .85 * t))], 7 if lod == 0 else 4))
        x.merge(fin(arc(([(.62, .05), (.78, .05)], [(.80, .15), (.86, .13), (.84, .05)])), .012, nu=6, nv=3))
        if lod == 0:                                 # wide mouth, gill slits below
            q = np.linspace(-1, 1, 18)
            m = np.stack([np.concatenate([q * .27, q[::-1] * .27]), np.concatenate([-.932 + .03 * q ** 2, -.918 + .03 * q ** 2]), np.concatenate([.028 * (1 - q ** 2) + .005, -.045 * (1 - q ** 2) - .012])], 1)
            f = [[i, i + 1, 34 - i, 35 - i] for i in range(17)]
            x.add(m, f, metal=DARK)
        ob = join([ob, to_obj(x, 'x', smooth_angle=0)], 'manta')
        if lod < 2:
            bake_ao(ob, .35, 32, False)

        def paint(p, n, c):
            y, z = p[:, 1], p[:, 2]
            g = np.zeros(len(p))
            for k in range(5):
                gy = -.42 + .115 * k
                xx = np.abs(p[:, 0]) - (.20 - .018 * k)
                g = np.maximum(g, np.exp(-((y - gy - xx * .25) / .012) ** 2) * (np.abs(xx) < .085) * (n[:, 2] < -.5))
            return np.stack([c[:, 0] * (1 - .8 * g * (c[:, 1] < .1)), c[:, 1], 0 * y, np.clip(np.abs(p[:, 0]) / S, 0, 1)], 1)
        print('  manta', P.put(f'manta_L{lod}', ob, paint))
        bpy.data.objects.remove(ob, do_unlink=True)


def whale(P):
    """Humpback, 14 m."""
    L = 13.0
    top = [(0, -.004), (.008, .006), (.05, .026), (.14, .052), (.28, .078), (.42, .088), (.6, .070), (.78, .040), (.93, .020), (1, .010)]
    bot = [(0, -.010), (.008, -.022), (.05, -.048), (.14, -.078), (.28, -.100), (.42, -.094), (.6, -.056), (.78, -.032), (.93, -.017), (1, -.008)]
    wid = [(0, .003), (.008, .018), (.04, .040), (.12, .062), (.28, .090), (.42, .090), (.6, .058), (.78, .027), (.93, .013), (1, .012)]
    ob = to_obj(loft(L, top, bot, wid, 150, 72, 2.25, dense=1.05), 'whale', smooth_angle=0)
    v = get_v(ob)
    n = get_n(ob)
    y = v[:, 1] / L + .5
    zc = v[:, 2] / L
    ang = np.arctan2(v[:, 0], -(v[:, 2] - .0 * L))
    under = smooth(1.35, 1.05, np.abs(ang)) * smooth(.03, .08, y) * smooth(.56, .44, y)
    d = -.0052 * L * smooth(.35, .95, .5 + .5 * np.cos(ang * 34)) * under
    jaw = np.exp(-((zc - (-.018 + .010 * np.sin(y * 9) - .10 * np.clip(y - .15, 0, 1))) / .0030) ** 2) * (y < .225) * (np.abs(v[:, 0]) > .008 * L)
    d -= .006 * L * jaw
    rng = np.random.default_rng(2)
    for k in range(26):                              # head tubercles
        ty = rng.uniform(.015, .15)
        s = rng.choice([-1, 1])
        a = rng.uniform(.15, 1.25)
        c = np.array([s * curve(wid, ty) * L * np.sin(a), (ty - .5) * L, curve(top, ty) * L * np.cos(a) * .95])
        d += .010 * L * .55 * np.exp(-(np.linalg.norm(v - c, axis=1) / (.0055 * L)) ** 2)
    set_v(ob, v + n * d[:, None])
    x = Geo()
    x.merge(fin(arc(([(.12 * L, .066 * L), (.235 * L, .046 * L)], [(.195 * L, .090 * L), (.215 * L, .086 * L), (.24 * L, .048 * L)])), .008 * L, nu=14, nv=6, s0=.65, s1=.72))
    q = np.linspace(-1, 1, 15)                       # flukes lie flat
    a = np.abs(q)
    fl = fin(arc((np.stack([np.full(15, .478 * L), q * .012 * L], 1), np.stack([.475 * L + (.085 * a ** 1.3 + .040 * (1 - a) * smooth(0, .15, a) + .018 * smooth(0, .12, a)) * L, q * .160 * L], 1))), .006 * L, nu=44, nv=10, s0=1, s1=1)
    x.merge(fl, xform((0, 0, 0), (0, np.pi / 2, 0)))
    for s in (1, -1):                                # 4 m pectorals with a knobbed leading edge
        t = np.linspace(0, 1, 30)
        w = .036 * np.sin(np.pi * np.clip(.18 + .80 * t, 0, 1)) ** .6
        f = Geo()
        a = np.arange(14) / 14 * TAU
        c = np.stack([s * (.07 + .285 * t), -.215 + .115 * t ** 1.4, -.055 - .10 * t + .035 * t ** 2], 1) * L
        knob = 1 + .16 * np.clip(np.sin(t * 40), 0, 1)
        vv = c[None] + np.stack([0 * a[:, None] + 0 * t[None], np.cos(a)[:, None] * (w * np.where(np.cos(a)[:, None] < -.4, knob, 1)) * L, np.sin(a)[:, None] * w[None] * .22 * L], -1)
        fc = grid_faces(14, 30, True)
        f.add(vv.reshape(-1, 3), fc if s > 0 else fc[:, ::-1], metal=FIN, uv=np.stack([.3 + 0 * fc, np.zeros_like(fc) + .5], -1))
        x.merge(f)
        x.merge(eye(.0055 * L, (s * .0815 * L, -.305 * L, -.026 * L), s, .85, 14))
    ob = join([ob, to_obj(x, 'x', smooth_angle=0)], 'whale')
    bake_ao(ob, 1.2, 32, False)

    def paint(p, n, c):
        y = p[:, 1] / L + .5
        pec = np.clip((np.abs(p[:, 0]) / L - .085) / .27, 0, 1) * (y < .6)
        return np.stack([c[:, 0], c[:, 1], pec, smooth(.30, 1.02, y)], 1)
    P.lods('whale', decimate(ob, 17000), (None, 5200, 1000), paint)


def turtle(P):
    """Green turtle, 1.3 m carapace."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=6, radius=1)
    ob = bpy.context.object
    v = get_v(ob)
    y = v[:, 1]
    w = .50 * (1 - .22 * smooth(-.2, 1, y)) * (1 + .05 * np.sin(y * 3))
    up = v[:, 2] > 0
    v = np.stack([v[:, 0] * w, y * .64, np.where(up, np.abs(v[:, 2]) ** .9 * .24, v[:, 2] * .11)], 1)
    # scutes: a central row of five, four pairs of costals, a marginal ring
    r = np.hypot(v[:, 0] / w, y)
    cen = np.array([[0, -.72], [0, -.40], [0, -.02], [0, .36], [0, .68]] + [[s * .56, k] for s in (1, -1) for k in (-.52, -.14, .22, .54)])
    q = np.stack([v[:, 0] / w, y], 1)
    D = np.sort(np.linalg.norm(q[:, None] * (1, 1) - cen[None], axis=2), 1)
    seam = smooth(.055, 0, D[:, 1] - D[:, 0])
    ringa = np.arctan2(q[:, 1], q[:, 0]) * 22 / TAU
    rim = smooth(.80, .83, r)
    seam = np.where(rim > .5, smooth(.10, 0, .5 - np.abs(ringa % 1 - .5)), seam)
    seam = np.maximum(seam, np.exp(-((r - .81) / .016) ** 2)) * up
    n = get_n(ob)
    v[:, 2] += -.012 * seam * (r < .98) + .012 * np.exp(-(v[:, 0] / .03) ** 2) * up * (r < .8)
    set_v(ob, v)
    x = Geo()
    # head and neck
    head = loft(.44, [(0, -.02), (.06, .10), (.25, .22), (.5, .20), (.75, .15), (1, .14)], [(0, -.10), (.08, -.16), (.3, -.20), (.6, -.17), (1, -.18)], [(0, .03), (.08, .12), (.28, .20), (.55, .17), (1, .16)], 24, 18, 2.2, part=FIN)
    x.merge(head, xform((0, -.74, .02)))
    for s in (1, -1):
        x.merge(eye(.028, (s * .078, -.850, .055), s, .85, 12))

        def flip(L, W, sweep, nose):
            t = np.linspace(0, 1, 18)
            a = np.arange(12) / 12 * TAU
            wd = W * np.sin(np.pi * np.clip(.16 + .82 * t, 0, 1)) ** .7
            c = np.stack([L * t, sweep * t ** 1.5, -.05 * t], 1)
            vv = c[None] + np.stack([0 * a[:, None] + 0 * t[None], np.cos(a)[:, None] * wd[None], np.sin(a)[:, None] * wd[None] * .16 + .006], -1)
            return Geo().add(vv.reshape(-1, 3), grid_faces(12, 18, True), metal=FIN, uv=np.zeros((12 * 17, 4, 2)) + .5)
        for g, M in ((flip(.82, .125, .42, 0), xform((.34, -.40, -.01), (0, .10, -.25))), (flip(.36, .10, .22, 0), xform((.26, .50, -.02), (0, .1, .55)))):
            g.deform(lambda q, M=M: (q @ M[:3, :3].T + M[:3, 3]) * (s, 1, 1))
            if s < 0:
                g.f = [k[::-1] for k in g.f]
            x.merge(g)
    x.merge(lathe([(.05, 0), (.03, .08), (.002, .16)], 8, metal=FIN), xform((0, .60, -.03), (-np.pi / 2 - .2, 0, 0)))
    ob = join([ob, to_obj(x, 'x', smooth_angle=0)], 'turtle')
    bake_ao(ob, .3, 32, False)

    def paint(p, n, c):
        w = .50 * (1 - .22 * smooth(-.2, 1, p[:, 1] / .64)) * (1 + .05 * np.sin(p[:, 1] / .64 * 3))
        q = np.stack([p[:, 0] / w, p[:, 1] / .64], 1)
        D = np.sort(np.linalg.norm(q[:, None] - cen[None], axis=2), 1)
        r = np.hypot(q[:, 0], q[:, 1])
        ra = np.arctan2(q[:, 1], q[:, 0]) * 22 / TAU
        e = np.where(r > .82, smooth(.10, 0, .5 - np.abs(ra % 1 - .5)), smooth(.06, 0, D[:, 1] - D[:, 0]))
        e = np.maximum(e, np.exp(-((r - .81) / .02) ** 2)) * (n[:, 2] > 0) * (c[:, 1] < .1)
        front = (c[:, 1] > .1) * (p[:, 1] < -.05) * smooth(.33, 1.1, np.abs(p[:, 0]))
        back = (c[:, 1] > .1) * (p[:, 1] > .30) * smooth(.24, .6, np.abs(p[:, 0]))
        return np.stack([c[:, 0], c[:, 1], e, np.clip(front + back * .5, 0, 1)], 1)
    P.lods('turtle', decimate(ob, 13000), (None, 3000, 600), paint)


def jelly(P):
    """Moon jelly: bell, four frilled arms, fringe. A = how freely a point trails, G separates bell / arms / fringe / gonads."""
    for lod, (seg, nt, narm, nf) in enumerate(((56, 13, 26, 44), (24, 8, 10, 16), (12, 5, 5, 0))):
        g = Geo()
        a = np.linspace(0, np.pi / 2 * 1.10, nt)
        outer = [(np.sin(k) * .5, np.cos(k) * .30) for k in a][::-1]
        inner = [(np.sin(k) * .47, np.cos(k) * .20 - .012) for k in a]
        lap = lambda r, z, A: r * (1 + .035 * np.cos(A * 16) * smooth(.36, .5, r))
        g.merge(lathe(outer, seg, lap, metal=0))
        g.merge(lathe(inner, seg, lap, flip=False, metal=0))
        for k in range(4):
            b = k * np.pi / 2 + .4
            if lod < 2:                               # horseshoe gonads
                t = np.linspace(-2.2, 2.2, 14 if lod == 0 else 6)
                c = np.array([np.cos(b), np.sin(b)]) * .165
                q = np.stack([c[0] + np.cos(b + t) * .085, c[1] + np.sin(b + t) * .085, .165 + 0 * t], 1)
                g.merge(tubes([(q, .020 * (1 - .4 * np.abs(t / 2.2) ** 2))], 6 if lod == 0 else 4), metal=.75, glow=1.0)
            t = np.linspace(0, 1, narm)
            v = np.linspace(-1, 1, 7 if lod == 0 else 3)
            T, Vv = np.meshgrid(t, v, indexing='ij')
            wd = .085 * (1 - .75 * T) * (1 + .3 * np.sin(T * 30 + k))
            fr = .032 * np.sin(T * 46 + k * 2) * np.abs(Vv) * (1 - .4 * T)
            c, s = np.cos(b), np.sin(b)
            rad = .05 + .07 * T + fr
            tan = Vv * wd
            p = np.stack([c * rad - s * tan, s * rad + c * tan, .10 - .85 * T + .015 * np.sin(T * 40) * np.abs(Vv)], -1).reshape(-1, 3)
            g.add(p, grid_faces(narm, len(v)), metal=.25)
        for k in range(nf):                           # marginal tentacles
            b = k / nf * TAU
            t = np.linspace(0, 1, 9 if lod == 0 else 5)
            Lk = .55 + .35 * np.sin(k * 2.4) ** 2
            q = np.stack([np.cos(b) * (.475 - .05 * t), np.sin(b) * (.475 - .05 * t), -.035 - Lk * t], 1)
            g.merge(tubes([(q, .0042 * (1 - .5 * t) * (1 if lod == 0 else 1.8))], 3), metal=.5)
        ob = to_obj(g, 'jelly', weld=0, smooth_angle=0)
        if lod < 2:
            bake_ao(ob, .2, 24, False)
        print('  jelly', P.put(f'jelly_L{lod}', ob, lambda p, n, c: np.stack([c[:, 0], c[:, 1], c[:, 2], np.where(c[:, 1] < .1, .25 * smooth(.32, .5, np.hypot(p[:, 0], p[:, 1])), np.where(c[:, 1] > .7, 0, np.clip((.10 - p[:, 2]) / 1.0, 0, 1)))], 1)))
        bpy.data.objects.remove(ob, do_unlink=True)


GROUPS = dict(fish=[fish], fauna=[shark, manta, whale, turtle, jelly])

if __name__ == '__main__':
    for name in sys.argv[1:] or GROUPS:
        reset()
        P = Pack(name)
        for fn in GROUPS[name]:
            fn(P)
        P.write()
