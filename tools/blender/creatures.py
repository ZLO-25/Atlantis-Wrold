"""Sea life, all facing Blender -Y (game +Z). Lofted from measured body outlines, no rigs: the shaders swim them.

Vertex colours: R ambient occlusion, G part id / 4 (0 body, 1 fin, 2 iris, 3 mouth or pupil, 4 teeth), B glow, A flex weight.
UV0: x runs nose (0) to tail (1), y belly (0) to back (1). Colour patterns are painted from these in the shader.
"""
from __future__ import annotations

import sys

import bpy
import numpy as np

from kit import TAU, Geo, Pack, bake_ao, decimate, displace, fbm, get_n, get_v, grid_faces, join, lathe, mod, noise, remesh, reset, set_v, shade, smooth, to_obj, xform, cell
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
    'fish_tang': dict(L=.30, top=[(0, -.01), (.05, .055), (.14, .125), (.30, .195), (.5, .215), (.72, .155), (.88, .060), (1, .040)], bot=[(0, -.035), (.06, -.080), (.18, -.145), (.35, -.195), (.52, -.200), (.73, -.140), (.88, -.052), (1, -.036)], wid=[(0, .01), (.1, .045), (.35, .085), (.6, .07), (.85, .025), (1, .012)], tail=(.27, .45), dorsal=(.22, .90, .075, .35), anal=(.42, .90, .070, .35), eye=(.14, .065, .024), pec=.13),
    'fish_angel': dict(L=.34, top=[(0, .01), (.07, .11), (.25, .29), (.5, .34), (.78, .22), (.92, .07), (1, .055)], bot=[(0, -.02), (.1, -.13), (.3, -.27), (.55, -.30), (.8, -.18), (.92, -.06), (1, -.05)], wid=[(0, .015), (.12, .06), (.35, .095), (.6, .075), (.88, .025), (1, .014)], tail=(.24, .0), dorsal=(.22, .97, .13, 1.3), anal=(.48, .97, .13, 1.2), eye=(.16, .09, .026), pec=.14),
    'fish_butterfly': dict(L=.22, top=[(0, .0), (.13, .025), (.24, .13), (.45, .245), (.68, .22), (.88, .07), (1, .05)], bot=[(0, -.02), (.13, -.035), (.27, -.13), (.5, -.215), (.70, -.185), (.88, -.06), (1, -.045)], wid=[(0, .008), (.1, .025), (.35, .075), (.6, .06), (.88, .02), (1, .012)], tail=(.30, .12), dorsal=(.28, .97, .13, 1.0), anal=(.50, .96, .12, 1.0), eye=(.20, .06, .026), pec=.12),
    'fish_anthias': dict(L=.13, top=[(0, .0), (.08, .07), (.3, .155), (.55, .15), (.8, .08), (.93, .045), (1, .045)], bot=[(0, -.02), (.1, -.08), (.35, -.145), (.6, -.13), (.8, -.07), (.93, -.04), (1, -.04)], wid=[(0, .015), (.12, .05), (.35, .075), (.6, .06), (.88, .022), (1, .014)], tail=(.36, 1.1), dorsal=(.22, .82, .11, .6), anal=(.55, .80, .09, .8), eye=(.14, .05, .030), pec=.15),
    'fish_jack': dict(L=.55, top=[(0, .0), (.08, .08), (.3, .165), (.5, .155), (.75, .08), (.93, .022), (1, .025)], bot=[(0, -.02), (.1, -.075), (.35, -.15), (.55, -.14), (.78, -.065), (.93, -.02), (1, -.023)], wid=[(0, .012), (.12, .045), (.35, .075), (.6, .06), (.88, .018), (1, .012)], tail=(.40, 1.25), dorsal=(.45, .90, .085, -.6), anal=(.54, .90, .075, -.6), eye=(.12, .035, .022), pec=.20),
    'fish_sardine': dict(L=.20, top=[(0, .0), (.1, .055), (.35, .095), (.6, .085), (.85, .04), (1, .025)], bot=[(0, -.015), (.1, -.06), (.35, -.105), (.6, -.09), (.85, -.035), (1, -.022)], wid=[(0, .01), (.12, .035), (.4, .05), (.7, .035), (1, .010)], tail=(.24, 1.1), dorsal=(.44, .60, .07, -.3), anal=(.72, .84, .035, 0), eye=(.09, .015, .020), pec=.10),
    'fish_lantern': dict(L=.12, top=[(0, .02), (.05, .10), (.2, .15), (.4, .13), (.7, .075), (.92, .04), (1, .04)], bot=[(0, -.04), (.08, -.11), (.25, -.14), (.5, -.11), (.75, -.06), (.92, -.035), (1, -.035)], wid=[(0, .025), (.1, .07), (.3, .08), (.6, .05), (.88, .022), (1, .014)], tail=(.26, .8), dorsal=(.42, .62, .10, .1), anal=(.55, .76, .08, .1), eye=(.12, .05, .050), pec=.10),
    'fish_grouper': dict(L=1.10, top=[(0, .0), (.07, .06), (.25, .155), (.45, .175), (.7, .125), (.9, .065), (1, .062)], bot=[(0, -.045), (.08, -.095), (.28, -.155), (.5, -.16), (.72, -.10), (.9, -.055), (1, -.055)], wid=[(0, .03), (.12, .085), (.32, .115), (.6, .09), (.88, .032), (1, .020)], tail=(.24, -.35), dorsal=(.26, .88, .085, .7), anal=(.62, .84, .085, .8), eye=(.17, .085, .020), pec=.17),
    'fish_clown': dict(L=.09, top=[(0, .0), (.06, .085), (.2, .17), (.45, .195), (.7, .145), (.9, .085), (1, .08)], bot=[(0, -.03), (.07, -.10), (.25, -.18), (.5, -.20), (.72, -.145), (.9, -.085), (1, -.08)], wid=[(0, .025), (.1, .075), (.3, .115), (.55, .095), (.85, .04), (1, .02)], tail=(.34, -.30), dorsal=(.24, .90, .110, .45), anal=(.56, .90, .115, .6), eye=(.13, .055, .034), pec=.23),
    'fish_idol': dict(L=.20, top=[(0, -.02), (.10, .02), (.18, .12), (.32, .33), (.48, .40), (.68, .27), (.88, .08), (1, .05)], bot=[(0, -.05), (.10, -.07), (.22, -.17), (.40, -.33), (.55, -.35), (.72, -.24), (.88, -.07), (1, -.045)], wid=[(0, .010), (.1, .03), (.35, .075), (.6, .06), (.88, .02), (1, .012)], tail=(.28, .10), dorsal=(.40, .96, .16, .9), anal=(.48, .96, .16, .9), eye=(.20, .07, .026), pec=.12, stream=1.05),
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
            if 'stream' in d:                             # the long white pennant of a moorish idol
                t = np.linspace(0, 1, (16, 8, 4)[lod])
                c = np.stack([(-.10 + d['stream'] * t ** 1.15) * L, (.36 + .62 * np.sin(t * 2.0) - .18 * t ** 2) * L], 1)
                w = (.050 * (1 - t) ** .8 + .004) * L
                g.merge(fin(lambda q, c=c, w=w, t=t: (np.stack([np.interp(q, t, c[:, 0]), np.interp(q, t, c[:, 1] - w)], 1), np.stack([np.interp(q, t, c[:, 0]), np.interp(q, t, c[:, 1] + w)], 1)), .004 * L, nu=len(t), nv=2, s0=.50, s1=.50))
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


def skin(ob, part, uv=None):
    """A remeshed or triangulated hide has lost its tags: one part for all faces, UVs from position."""
    me = ob.data
    for key in ('metal', 'glow', 'relief'):
        if key in me.attributes:
            me.attributes.remove(me.attributes[key])
        at = me.attributes.new(key, 'FLOAT', 'FACE')
        at.data.foreach_set('value', np.full(len(me.polygons), part if key == 'metal' else 0, np.float32))
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    lay = me.uv_layers.new(name='uv')
    if uv is not None:
        li = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get('vertex_index', li)
        lay.data.foreach_set('uv', np.asarray(uv(get_v(ob)), np.float32)[li].ravel())
    shade(ob, 0)
    return ob


def sheet(outline, inner, step):
    """Triangulate a closed planform: outline (n,2) plus loose inner points. Returns points, triangles, boundary flags."""
    from scipy.spatial import Delaunay, cKDTree

    def inside(q):
        a, b = outline, np.roll(outline, -1, 0)
        odd = np.zeros(len(q), bool)
        for (x0, y0), (x1, y1) in zip(a, b):
            m = (y0 > q[:, 1]) != (y1 > q[:, 1])
            if m.any():
                odd[m] ^= q[m, 0] < (x1 - x0) * (q[m, 1] - y0) / (y1 - y0) + x0
        return odd
    d = cKDTree(outline).query(inner)[0]
    inner = inner[inside(inner) & (d > step * .45)]
    p = np.concatenate([outline, inner])
    t = Delaunay(p).simplices
    t = t[inside(p[t].mean(1))]
    a, b = p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]
    flip = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0] < 0
    t[flip] = t[flip][:, ::-1]
    return p, t, np.arange(len(p)) < len(outline)


def manta(P):
    """Reef manta, 4.6 m span, X the wing axis. One continuous hide: the outline runs from the brow around the head lobes, along the wing, past the pelvic fins to the tail, and the body is inflated inside it."""
    from scipy.interpolate import CubicSpline, PchipInterpolator
    from scipy.spatial import cKDTree
    S = 2.3
    ua = np.linspace(0, 1, 400)
    lead0 = -.90 + .05 * smooth(0, .17, ua) + .10 * smooth(.12, .30, ua) + .20 * ua + .46 * ua ** 2.4 + .62 * smooth(.5, 1, ua) * ua ** 3
    tr0 = .80 - .66 * ua ** .9 + .86 * smooth(.42, 1, ua) * ua ** 2
    trail0 = lead0 + np.maximum(tr0 - lead0, .02) * np.sqrt(np.clip(1 - ua ** 22, .0004, 1)) * (1 - .78 * smooth(.42, 1, ua) ** .9)      # the outer wing narrows to a swept point

    def smoothline(pts, n):
        pts = np.asarray(pts, float)
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
        return CubicSpline(s, pts)(np.linspace(0, s[-1], n))
    wing = ua[(ua > .285) & (ua < .996)]
    lobe = smoothline([(0, -.905), (.10, -.905), (.19, -.915), (.235, -.965), (.246, -1.08), (.244, -1.22), (.250, -1.35), (.285, -1.45), (.335, -1.475), (.385, -1.43), (.418, -1.31), (.430, -1.16), (.432, -1.02), (.450, -.90), (.500, -.815), (.580, -.750), (.285 * S, np.interp(.285, ua, lead0))], 160)
    front = np.concatenate([lobe[:-1], np.stack([wing * S, np.interp(wing, ua, lead0)], 1)])
    tip = np.array([[S, np.interp(1, ua, lead0) + .012]])
    w2 = wing[(wing > .10)][::-1]
    w2 = np.concatenate([w2, np.linspace(.283, .115, 30)])
    back = np.stack([w2 * S, np.interp(w2, ua, trail0)], 1)
    pelvic = smoothline([back[-1], (.235, .715), (.215, .80), (.180, .885), (.125, .905), (.080, .870), (.052, .835), (0, .850)], 40)
    half = np.concatenate([front, tip, back[:-1], pelvic])
    full = np.concatenate([half, (half * (-1, 1))[::-1][1:-1]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.vstack([full, full[:1]]), axis=0), axis=1))])
    dense = cKDTree(np.stack([np.interp(np.linspace(0, s[-1], 9000), s, np.append(full[:, i], full[0, i])) for i in (0, 1)], 1))

    for lod, (ds, step, fine) in enumerate(((.030, .052, .026), (.075, .12, .060), (.20, .30, .14))):
        q = np.linspace(0, s[-1], int(s[-1] / ds), endpoint=False)
        line = np.stack([np.interp(q, s, np.append(full[:, i], full[0, i])) for i in (0, 1)], 1)

        def hexes(st, x0, x1, y0, y1):
            gx, gy = np.meshgrid(np.arange(x0, x1, st), np.arange(y0, y1, st * .866))
            gx = gx + (np.arange(gx.shape[0]) % 2)[:, None] * st / 2
            return np.stack([gx.ravel(), gy.ravel()], 1)
        a = hexes(step, -S, S, -.72, 1.6)
        b = hexes(fine, -.62, .62, -1.6, -.72)
        ins = [a[dense.query(a)[0] > step * .6], b]
        if lod < 2:                                  # rings just inside the rim carry the round edge
            nx = np.roll(line, -1, 0) - np.roll(line, 1, 0)
            nx = np.stack([-nx[:, 1], nx[:, 0]], 1) / np.linalg.norm(nx, axis=1)[:, None]
            for off in ((.007, .024) if lod == 0 else (.03,)):
                for sg in (1, -1):
                    ring = line + nx * off * sg
                    ins.append(ring[(dense.query(ring)[0] > off * .8) & (np.abs(ring[:, 0]) < .26 * S)])
        inner = np.concatenate(ins)
        if lod < 2:
            order = np.argsort(dense.query(inner)[0])
            inner = inner[order]
            keep = np.ones(len(inner), bool)
            tree = cKDTree(inner)
            for i, j in sorted(tree.query_pairs(.014 if lod == 0 else .03)):
                if keep[i]:
                    keep[j] = False
            inner = inner[keep]
        p, tri, rim = sheet(line, inner, .010 if lod == 0 else step * .3)
        x, y = p[:, 0], p[:, 1]
        ax = np.abs(x)
        u = ax / S
        L, T = np.interp(u, ua, lead0), np.interp(u, ua, trail0)
        C = (y - L) / np.maximum(T - L, .05)
        lt = np.clip((-.90 - y) / .57, 0, 1)
        d = dense.query(p)[0]
        H = .205 * np.exp(-(u / .150) ** 2.2) + .100 * np.exp(-(u / .40) ** 2) + .026 * (1 - u) + .007
        H = H * PchipInterpolator([-.3, 0, .12, .33, .58, .82, 1.0, 1.25], [.50, .56, .84, 1, .74, .34, .15, .08])(np.clip(C, -.3, 1.25))
        H = H * (1 - smooth(-.02, .30, lt)) + .040 * (1 - .62 * lt) * smooth(-.02, .30, lt)
        H += .030 * np.exp(-((ax - .455) ** 2 + (y + .800) ** 2) / .075 ** 2)        # brow over the eye
        w = .85 * H + .012 + .11 * smooth(.20, .34, u)
        k = np.clip(d / w, 0, 1)
        h = np.maximum(H * np.sqrt(np.clip(1 - (1 - k) ** 2, 0, 1)), .0055 * smooth(.20, .30, u)) * np.where(rim & (u < .25), 0, 1)
        curl = .05 * u ** 1.5 + .20 * smooth(.62, 1, u) ** 2
        cam = .030 * np.sin(np.pi * np.clip(C, 0, 1)) * (1 - u) * smooth(.10, .25, u)
        rib = .0035 * np.sin(y * 60 + ax * 18) * smooth(.15, .3, u) * smooth(.9, .6, u) * smooth(.3, 1, k)             # fin rays just show under the hide

        def place(z):
            X, Y, Z = ax.copy(), y.copy(), z.copy()
            m = lt > 0
            th = 1.22 * smooth(.02, .62, lt)
            dx = X - .338
            rx = dx * np.cos(th) + Z * np.sin(th)
            rz = -dx * np.sin(th) + Z * np.cos(th)
            rx = rx - 1.6 * np.clip(-rz, 0, 1) ** 1.5 * smooth(.15, .7, lt) + .25 * np.clip(rz, 0, 1)
            X = np.where(m, .338 - .050 * smooth(0, 1, lt) + rx, X)
            Z = np.where(m, rz - .060 * lt ** 1.5, Z)
            return np.stack([X * np.sign(x + 1e-12), Y, Z + curl + cam], 1)
        g = Geo()
        top, bot = place(h * .56 + rib), place(-h * .46 + rib)
        uv = np.stack([(x / S + 1) / 2, np.clip(C, 0, 1)], 1)
        g.add(top, tri, glow=1.0, uv=uv[tri])
        g.add(bot, tri[:, ::-1], uv=uv[tri[:, ::-1]])
        m = int(rim.sum())                           # a narrow band closes the wing between the two sheets; the head is welded instead
        i = np.array([k for k in range(m) if u[k] > .25 or u[(k + 1) % m] > .25])
        j = (i + 1) % m
        band = np.stack([i, i + len(p), j + len(p), j], 1)
        g.v.append(np.zeros((0, 3)))
        g.f += band.tolist()
        g.uv += uv[band % len(p)].tolist()
        g.tag += [(BODY, .5, 0)] * len(band)
        ob = to_obj(g, 'manta', weld=2e-4, smooth_angle=60)
        x2 = Geo()
        if lod < 2:
            for sd in (1, -1):
                x2.merge(eye(.026, (sd * .478, -.812, .012), sd, .8, 14))
        t2 = np.linspace(0, 1, 20 if lod == 0 else 6)
        x2.merge(tubes([(np.stack([.03 * np.sin(t2 * 4), .62 + 1.8 * t2, .026 - .06 * t2], 1), .036 * (1 - t2) ** 1.6 + .0045)], 8 if lod == 0 else 4), glow=.5)
        x2.merge(fin(arc(([(.60, .05), (.78, .04)], [(.80, .145), (.86, .13), (.855, .04)])), .014, nu=8, nv=4), glow=1.0)
        ob = join([ob, to_obj(x2, 'x', smooth_angle=0)], 'manta')
        if lod < 2:
            bake_ao(ob, .35, 32, False)
        print('  manta', P.put(f'manta_L{lod}', ob, lambda p, n, c: np.stack([c[:, 0], c[:, 1], c[:, 2], np.clip(np.abs(p[:, 0]) / S, 0, 1)], 1)))
        bpy.data.objects.remove(ob, do_unlink=True)


def whale(P):
    """Humpback, 14 m. Trunk, flippers, hump and flukes are fused into one hide before the pleats are cut."""
    L = 13.0
    top = [(0, -.004), (.008, .006), (.05, .026), (.14, .052), (.28, .078), (.42, .088), (.6, .070), (.78, .040), (.93, .020), (1, .002)]
    bot = [(0, -.010), (.008, -.022), (.05, -.048), (.14, -.078), (.28, -.100), (.42, -.094), (.6, -.056), (.78, -.032), (.93, -.017), (1, -.002)]
    wid = [(0, .003), (.008, .018), (.04, .040), (.12, .062), (.28, .090), (.42, .090), (.6, .058), (.78, .027), (.93, .013), (1, .004)]
    g = loft(L, top, bot, wid, 150, 72, 2.25, dense=1.05)

    def slab(c, e, h, half, nr=18, edge=None):
        """A tapering limb: centre line c (n,3), unit chord e, unit thickness direction h, half sizes (n,2)."""
        n = len(c)
        a = np.arange(nr) / nr * TAU
        ca, sa = np.cos(a)[:, None, None], np.sin(a)[:, None, None]
        lo = half[:, 0] if edge is None else half[:, 0] * (1 + edge[None] * (np.cos(a)[:, None] < -.4))
        v = c[None] + e[None] * ca * np.broadcast_to(lo, (nr, n))[..., None] + h[None] * sa * (.66 - .34 * ca) * half[None, :, 1:2] * 1.25
        f = grid_faces(nr, n, True)
        q = Geo().add(v.reshape(-1, 3), f)
        for i, rev in ((0, False), (n - 1, True)):
            r = [j * n + i for j in range(nr)]
            q.f.append(r[::-1] if rev else r)
            q.uv.append([[0, 0]] * nr)
            q.tag.append((0, 0, 0))
        return q
    parts = [to_obj(g, 'whale', smooth_angle=0)]
    for s in (1, -1):                                # 4 m flippers: a deep shoulder, a knobbed leading edge
        t = np.linspace(0, 1, 60)
        c = np.stack([s * (.045 + .310 * t), -.212 + .118 * t ** 1.4, -.046 - .112 * t + .040 * t ** 2], 1) * L
        chord = (curve([(0, .058), (.12, .046), (.25, .036), (.55, .034), (.8, .026), (.95, .013), (1, .004)], t)) * L
        th = curve([(0, .030), (.12, .020), (.3, .0115), (.7, .0080), (1, .0050)], t) * L
        d = np.gradient(c, axis=0)
        d /= np.linalg.norm(d, axis=1)[:, None]
        e = np.array([0, 1.0, 0]) - d * d[:, 1:2]
        e /= np.linalg.norm(e, axis=1)[:, None]
        parts.append(to_obj(slab(c, e, np.cross(d, e), np.stack([chord, th], 1), 20, .24 * np.clip(np.sin(t * 31), 0, 1) * smooth(.15, .3, t)), 'pec', smooth_angle=0))
        a = np.linspace(0, 1, 46)                    # one fluke: sweeps back, notched in the middle, thick where it leaves the stock
        c = np.stack([s * a * .158, .468 + .018 * a + .052 * a ** 1.5, .004 * np.sin(a * 3)], 1) * L
        chord = curve([(0, .020), (.10, .036), (.25, .040), (.5, .030), (.8, .015), (.95, .006), (1, .002)], a) * L
        th = curve([(0, .011), (.15, .0085), (.5, .0062), (1, .0045)], a) * L
        e = np.tile([s * .10, 1.0, 0], (46, 1)) / np.hypot(.10, 1)
        parts.append(to_obj(slab(c, e, np.tile([0, 0, 1.0], (46, 1)), np.stack([chord, th], 1), 18), 'fluke', smooth_angle=0))
    t = np.linspace(0, 1, 16)                        # low hump of a dorsal fin
    c = np.stack([0 * t, .150 + .078 * t ** 1.2, .045 + .040 * t], 1) * L
    parts.append(to_obj(slab(c, np.tile([0, 1.0, 0], (16, 1)), np.tile([1.0, 0, 0], (16, 1)), np.stack([.050 * (1 - t) ** 1.15 + .006, .013 * (1 - .65 * t)], 1) * L, 14), 'dorsal', smooth_angle=0))
    ob = remesh(join(parts, 'whale'), .036, 6)
    shade(ob, 0)
    v, n = get_v(ob), get_n(ob)
    y = v[:, 1] / L + .5
    zc = v[:, 2] / L
    trunk = np.abs(v[:, 0]) / L < curve(wid, np.clip(y, 0, 1)) + .006
    ang = np.arctan2(v[:, 0], -v[:, 2])
    under = smooth(1.35, 1.05, np.abs(ang)) * smooth(.03, .08, y) * smooth(.56, .44, y) * trunk
    d = -.0085 * L * smooth(.45, 1.0, .5 + .5 * np.cos(ang * 30)) * under
    jaw = np.exp(-((zc - (-.018 + .010 * np.sin(y * 9) - .10 * np.clip(y - .15, 0, 1))) / .0046) ** 2) * (y < .225) * (np.abs(v[:, 0]) > .008 * L) * trunk
    d -= .006 * L * jaw
    rng = np.random.default_rng(2)
    knob = np.zeros(len(v))
    for k in range(44):                              # head tubercles: three rows on the snout, one along each jaw
        ty = rng.uniform(.012, .125)
        s = rng.choice([-1, 1])
        a = [.10, .62, 1.18][k % 3] + rng.normal(0, .07)
        c = np.array([s * curve(wid, ty) * L * np.sin(a), (ty - .5) * L, curve(top, ty) * L * np.cos(a) * .95])
        knob = np.maximum(knob, .0038 * L * np.exp(-(np.linalg.norm(v - c, axis=1) / (.0066 * L)) ** 2))
    d += knob
    d += .05 * np.exp(-(((np.abs(v[:, 0]) - .0815 * L) / .30) ** 2 + ((v[:, 1] + .305 * L) / .34) ** 2 + ((v[:, 2] + .026 * L) / .17) ** 2))      # heavy lids
    set_v(ob, v + n * d[:, None])
    skin(ob, BODY, lambda p: np.stack([np.clip(p[:, 1] / L + .5, 0, 1), np.clip((p[:, 2] / L - curve(bot, np.clip(p[:, 1] / L + .5, 0, 1))) / (curve(top, np.clip(p[:, 1] / L + .5, 0, 1)) - curve(bot, np.clip(p[:, 1] / L + .5, 0, 1))), 0, 1)], 1))
    me = ob.data
    fc = np.empty(len(me.polygons) * 3, np.float32)
    me.polygons.foreach_get('center', fc)
    fc = fc.reshape(-1, 3) / L
    fy = np.clip(fc[:, 1] + .5, 0, 1)
    limb = (np.abs(fc[:, 0]) > curve(wid, fy) + .010) & (fy < .6) | (fy > .962)
    me.attributes['metal'].data.foreach_set('value', np.where(limb, FIN, BODY).astype(np.float32))
    x = Geo()
    for s in (1, -1):
        x.merge(eye(.0078 * L, (s * .0785 * L, -.305 * L, -.026 * L), s, .85, 14))
    ob = join([ob, to_obj(x, 'x', smooth_angle=0)], 'whale')
    bake_ao(ob, 1.2, 32, False)

    def paint(p, n, c):
        y = p[:, 1] / L + .5
        pec = np.clip((np.abs(p[:, 0]) / L - .085) / .27, 0, 1) * (y < .6)
        return np.stack([c[:, 0], c[:, 1], pec, smooth(.30, 1.02, y)], 1)
    P.lods('whale', decimate(ob, 26000), (None, 6500, 1200), paint)


def turtle(P):
    """Green turtle, 1.25 m shell. A plated carapace with an overhanging rim sits on a separate soft body whose neck and limbs are one hide.

    The scute layout is repeated in the shader (KIND 3), which draws the colours: keep W, CEN and the rim radius in step."""
    def W(ty):
        return .47 * (1 - .26 * smooth(-.1, 1, ty)) * (1 - .10 * smooth(-.70, -1, ty))
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=7, radius=1)
    ob = bpy.context.object
    v = get_v(ob)
    ty, tx, r = v[:, 1], v[:, 0], np.hypot(v[:, 0], v[:, 1])
    up = v[:, 2] > 0
    cen = np.array([[0, -.74], [0, -.42], [0, -.04], [0, .34], [0, .68]] + [[k * .55, q] for k in (1, -1) for q in (-.52, -.14, .22, .55)])
    D = np.sort(np.linalg.norm(np.stack([tx, ty], 1)[:, None] - cen[None], axis=2), 1)
    ra = np.arctan2(ty, tx) * 25 / TAU
    marg = r > .82
    wall = np.where(marg, np.minimum((.5 - np.abs(ra - np.floor(ra) - .5)) * .50, np.abs(r - .82) * 1.6), np.minimum(D[:, 1] - D[:, 0], np.abs(r - .82) * 2.0))
    dome = .232 * np.clip(1 - r ** 2.3, 0, 1) ** .80 * (1 - .15 * ty) + .009 * np.exp(-(tx / .07) ** 2) * smooth(1, .5, r)
    flare = .034 * smooth(.72, 1, r) ** 1.5                                       # the rim turns up a little
    plate = (-.0038 * (1 - smooth(.002, .034, wall)) + .0050 * smooth(.02, .36, wall) * ~marg)
    under = -.020 - .105 * smooth(.90, .62, r) * (1 - .25 * r)
    z = np.where(up, dome + flare + plate, under + flare * .7)
    teeth = smooth(.84, 1, r) * (.006 + .020 * smooth(-.1, .9, ty)) * (1 - 2 * (1 - smooth(0, .22, (.5 - np.abs(ra - np.floor(ra) - .5)))))
    notch = -.045 * np.exp(-(tx / .22) ** 2) * smooth(-.8, -1, ty)                # the shell dips over the neck
    q = np.stack([tx * W(ty) * (1 + teeth), ty * .625 * (1 + teeth + notch), z], 1)
    set_v(ob, q + fbm(q, 9, 3)[:, None] * np.array([0, 0, .0035]))
    shade(ob, 0)
    shell = decimate(ob, 24000)

    def limb(pts, rx, rz, nt=40, nr=22, pitch=0.0):
        """Flesh around a bent bone: pts are (t, (out, back, up)), rx the chord, rz the thickness. The leading edge is the thick one."""
        t = np.linspace(0, 1, nt)
        c = np.stack([curve([(k, p[i]) for k, p in pts], t) for i in range(3)], 1)
        T = np.gradient(c, axis=0)
        T /= np.linalg.norm(T, axis=1)[:, None]
        E = np.cross(np.array([0, 0, 1.0]), T)
        E /= np.linalg.norm(E, axis=1)[:, None]
        N = np.cross(T, E)
        th = (pitch * smooth(.10, .55, t))[:, None]                  # the blade is set at an angle, like an oar
        E, N = E * np.cos(th) + N * np.sin(th), N * np.cos(th) - E * np.sin(th)
        a = np.arange(nr) / nr * TAU
        cx, cz = curve(rx, t), curve(rz, t)
        ca, sa = np.cos(a)[:, None], np.sin(a)[:, None]
        foil = .50 + .50 * (.5 - .5 * ca)                            # thinner trailing edge
        vv = c[None] + E[None] * (ca * cx)[..., None] + N[None] * (sa * foil * cz)[..., None]
        g = Geo().add(vv.reshape(-1, 3), grid_faces(nr, nt, True))
        for i, rev in ((0, False), (nt - 1, True)):
            ring = [j * nt + i for j in range(nr)]
            g.f.append(ring[::-1] if rev else ring)
            g.uv.append([[0, 0]] * nr)
            g.tag.append((0, 0, 0))
        return g
    parts = [loft(1.02, [(0, .0), (.1, .055), (.5, .070), (.9, .045), (1, 0)], [(0, -.01), (.1, -.055), (.5, -.085), (.9, -.05), (1, -.01)], [(0, .05), (.12, .25), (.45, .36), (.85, .24), (1, .05)], 40, 40, 2.3)]
    neck = loft(.62, [(0, -.006), (.03, .040), (.10, .098), (.20, .142), (.32, .146), (.46, .112), (.62, .098), (1, .105)], [(0, -.058), (.04, -.086), (.13, -.112), (.27, -.128), (.42, -.116), (.62, -.128), (1, -.17)], [(0, .012), (.04, .048), (.12, .092), (.23, .126), (.36, .124), (.52, .108), (.72, .126), (1, .20)], 70, 36, 2.2)
    neck.deform(lambda p: p + np.array([0, -.690, .012]))
    parts.append(neck)
    for s in (1, -1):
        fore = limb([(0, (.16, -.33, -.040)), (.16, (.33, -.425, -.030)), (.34, (.53, -.465, -.012)), (.58, (.75, -.385, .006)), (.80, (.905, -.19, .004)), (1, (.985, .01, -.010))],
                    [(0, .125), (.14, .100), (.28, .083), (.45, .095), (.65, .083), (.85, .052), (.96, .028), (1, .012)],
                    [(0, .085), (.14, .066), (.28, .050), (.5, .034), (.75, .022), (1, .011)], 64, 26, -.50)
        hind = limb([(0, (.14, .36, -.040)), (.35, (.29, .55, -.040)), (.7, (.385, .72, -.046)), (1, (.44, .87, -.050))],
                    [(0, .10), (.3, .078), (.65, .105), (.88, .080), (1, .020)], [(0, .06), (.3, .038), (.65, .024), (1, .010)], 34, 20)
        for g in (fore, hind):
            g.deform(lambda q: q * (s, 1, 1))
            if s < 0:
                g.f = [k[::-1] for k in g.f]
            parts.append(g)
    parts.append(Geo().merge(lathe([(.045, 0), (.030, .07), (.012, .13), (.001, .155)], 12), xform((0, .565, -.045), (-np.pi / 2 - .2, 0, 0))))
    soft = remesh(join([to_obj(k, 'soft', smooth_angle=0) for k in parts], 'soft'), .0078, 9)
    shade(soft, 0)
    v, n = get_v(soft), get_n(soft)
    hx, hy, hz = np.abs(v[:, 0]), v[:, 1], v[:, 2]
    head = hy < -.70
    E0 = np.array([.0735, -.858, .046])                                           # eye: a socket, a ridge of lid over it
    de = np.linalg.norm((np.stack([hx, hy, hz], 1) - E0) * np.array([.55, 1, 1.25]), axis=1)
    d = .0085 * np.exp(-((de - .030) / .010) ** 2) - .011 * np.exp(-(de / .019) ** 2) + .0075 * np.exp(-(((hz - E0[2] - .019) / .009) ** 2 + ((hy - E0[1]) / .026) ** 2))
    beak = -.018 - .030 * smooth(-.99, -.88, hy) + .018 * smooth(-.91, -.84, hy)
    d -= .0060 * np.exp(-((hz - beak) / .0055) ** 2) * head * smooth(-.825, -.845, hy)
    fold = smooth(-.80, -.74, hy) * smooth(-.50, -.56, hy) * (hx < .20)
    d += .0030 * np.sin(hy * 210 + 26 * noise(v, 7.0)) * (.3 + .7 * noise(v + 5, 11.0)) * fold                      # loose skin of the neck
    crease = np.exp(-((hx - .36) / .06) ** 2) * (hy < 0)
    d += .0024 * np.sin(hx * 230 + 24 * noise(v, 8.0)) * crease
    d += .0022 * fbm(v, 30, 3)
    set_v(soft, v + n * (d * (np.hypot(v[:, 0] / .44, v[:, 1] / .58) > .6))[:, None])
    skin(soft, FIN, lambda p: np.zeros((len(p), 2)) + .5)
    soft = decimate(soft, 21000)
    x = Geo()
    for s in (1, -1):
        x.merge(eye(.0200, (s * .0712, -.858, .0440), s, .45, 16))
    ob = join([shell, soft, to_obj(x, 'x', smooth_angle=0)], 'turtle')
    # a sea turtle cannot draw its head in: short thick neck, heavy head
    v = get_v(ob)
    near = smooth(.27, .17, np.abs(v[:, 0])) * (v[:, 1] < -.60)
    y = v[:, 1]
    back = np.where(y < -.78, .095, (-.60 - y) / .18 * .095) * near
    big = 1 + .20 * smooth(-.70, -.80, y) * near
    c = np.array([0, -.86, .030])
    v = np.where(big[:, None] > 1, c + (v - c) * big[:, None], v)
    v[:, 1] += back
    set_v(ob, v)
    bake_ao(ob, .22, 40, False)

    def paint(p, n, c):
        front = (c[:, 1] > .1) * (p[:, 1] < .2) * smooth(.34, 1.1, np.abs(p[:, 0]))
        back = (c[:, 1] > .1) * (p[:, 1] > .42) * smooth(.24, .6, np.abs(p[:, 0]))
        return np.stack([c[:, 0], c[:, 1], 0 * front, np.clip(front + back * .5, 0, 1)], 1)
    P.lods('turtle', ob, (None, 7000, 1100), paint)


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


def nettle(P):
    """Pacific sea nettle: a deep amber bell with a lappeted margin, long lace arms from the mouth, thin dark tentacles out of the notches. Same vertex slots as the moon jelly."""
    for lod, (seg, nt, narm, nf) in enumerate(((128, 30, 130, 24), (40, 10, 36, 12), (12, 5, 8, 0))):
        g = Geo()
        a = np.linspace(0, np.pi / 2 * 1.22, nt)
        lap = lambda r, z, A: r * (1 - .060 * (1 - np.abs(np.sin(A * 8)) ** .6) * smooth(.40, .49, r))
        g.merge(lathe([(np.sin(k) ** .82 * .5, np.cos(k) * (.43 if k < np.pi / 2 else .30)) for k in a][::-1], seg, lap, metal=0))
        g.merge(lathe([(np.sin(k) ** .82 * .47, np.cos(k) * (.33 if k < np.pi / 2 else .29) - .004) for k in a], seg, lap, metal=0))
        z0 = np.linspace(0, 1, 10)                    # the mouth hangs on a stalk that the arms grow out of
        g.merge(lathe(list(zip(.060 + .135 * (1 - z0) ** 2.2, .285 - .36 * z0)), max(seg // 3, 6), lambda r, z, A: r * (1 + .10 * np.cos(A * 4)), metal=.25))
        for k in range(4):                            # four ruffled ribbons, twice as long as the bell is wide
            b = k * np.pi / 2 + .2
            t = np.linspace(0, 1, narm)
            v = np.linspace(-1, 1, 9 if lod == 0 else 3)
            T, Vv = np.meshgrid(t, v, indexing='ij')
            wd = .120 * (.25 + .75 * smooth(0, .16, T)) * (1 - .78 * T)
            fr = (.050 * np.sin(T * 74 + k * 2.1) + .035 * np.sin(T * 41 + k)) * np.abs(Vv) ** 1.5 * (1 - .55 * T) * smooth(.01, .10, T)
            tw = b + .9 * np.sin(T * 5 + k) * T
            rad, tan = .045 + .05 * T + .07 * np.sin(T * 7 + k * 1.7) * T + fr, Vv * wd
            p = np.stack([np.cos(tw) * rad - np.sin(tw) * tan, np.sin(tw) * rad + np.cos(tw) * tan, .02 - 2.2 * T + .02 * np.sin(T * 80) * np.abs(Vv)], -1).reshape(-1, 3)
            g.add(p, grid_faces(narm, len(v)), metal=.25)
        rng = np.random.default_rng(23)
        for k in range(nf):                           # tentacles leave the notches, fine as thread, no two alike
            b = round((k + rng.uniform(-.2, .2)) / nf * 16) / 16 * TAU + rng.normal() * .012
            t = np.linspace(0, 1, 40 if lod == 0 else 9) ** 1.25
            Lk = rng.uniform(1.1, 3.1)
            f1, f2, p1, p2, am = rng.uniform(3, 6), rng.uniform(7, 12), rng.random() * TAU, rng.random() * TAU, rng.uniform(.10, .24)
            sx = am * t ** 1.3 * np.sin(t * f1 + p1) + .035 * t * np.sin(t * f2 * 1.7 + p2)
            sy = am * t ** 1.3 * np.cos(t * f1 * .8 + p2) + .035 * t * np.cos(t * f2 * 1.5 + p1)
            rr = .451 * (1 - .18 * t)
            q = np.stack([np.cos(b) * rr + sx, np.sin(b) * rr + sy, -.068 - Lk * t * (1 - .06 * np.sin(t * f1 + p2))], 1)
            g.merge(tubes([(q, .0040 * (1 - .66 * t) * smooth(-.006, .02, t) * (1 if lod == 0 else 2.0))], 3), metal=.5)
        ob = to_obj(g, 'nettle', weld=0, smooth_angle=0)
        if lod < 2:
            bake_ao(ob, .2, 24, False)
        print('  nettle', P.put(f'nettle_L{lod}', ob, lambda p, n, c: np.stack([c[:, 0], c[:, 1], c[:, 2], np.where(c[:, 1] < .1, .25 * smooth(.32, .5, np.hypot(p[:, 0], p[:, 1])), np.clip((.10 - p[:, 2]) / 2.0, 0, 1))], 1)))
        bpy.data.objects.remove(ob, do_unlink=True)


GROUPS = dict(fish=[fish], fauna=[shark, manta, whale, turtle, jelly, nettle])

if __name__ == '__main__':
    for name in sys.argv[1:] or GROUPS:
        reset()
        P = Pack(name)
        for fn in GROUPS[name]:
            fn(P)
        P.write()
