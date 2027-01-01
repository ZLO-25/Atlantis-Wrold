"""Shared modelling helpers. Works in Blender space (Z up, metres).

Vertex colour convention, read by src/render/shaders:
  R ambient occlusion (baked with Cycles)
  G orichalcum mask
  B glow mask (runes, crystal hearts)
  A relief strip row (0 none, 1..4 -> row / 8), uses UV0
"""
from __future__ import annotations

import json
import os
import struct

import bpy
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
RAW = os.environ.get('ATL_RAW', '/tmp/atl_raw')
TAU = 2 * np.pi


# ---------------------------------------------------------------- numpy noise
def _hash(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 974711) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 16)) * 2246822519) & 0xFFFFFFFF
    return h ^ (h >> 15)


def noise(p, freq=1.0, seed=0):
    """3D gradient noise, about -1..1."""
    p = np.asarray(p, np.float64) * freq
    i = np.floor(p).astype(np.int64)
    f = p - i
    u = f * f * f * (f * (f * 6 - 15) + 10)
    out = 0.0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = _hash(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz, seed)
                gx = ((h & 1023) / 511.5) - 1
                gy = (((h >> 10) & 1023) / 511.5) - 1
                gz = (((h >> 20) & 1023) / 511.5) - 1
                g = gx * (f[..., 0] - dx) + gy * (f[..., 1] - dy) + gz * (f[..., 2] - dz)
                w = (u[..., 0] if dx else 1 - u[..., 0]) * (u[..., 1] if dy else 1 - u[..., 1]) * (u[..., 2] if dz else 1 - u[..., 2])
                out = out + w * g
    return out * 1.35


def fbm(p, freq=1.0, octaves=4, seed=0, gain=0.5, ridged=False):
    a, s, n = 1.0, 0.0, 0.0
    for o in range(octaves):
        v = noise(p, freq * 2 ** o, seed + o * 17)
        if ridged:
            v = 1 - 2 * np.abs(v)
        s = s + a * v
        n += a
        a *= gain
    return s / n


def cell(p, freq=1.0, seed=0):
    """Worley F1, F2 distances and a 0..1 id per cell."""
    p = np.asarray(p, np.float64) * freq
    i = np.floor(p).astype(np.int64)
    f1 = np.full(p.shape[:-1], 9.0)
    f2 = f1.copy()
    cid = np.zeros(p.shape[:-1])
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                j = i + (dx, dy, dz)
                h = _hash(j[..., 0], j[..., 1], j[..., 2], seed)
                q = j + np.stack([(h & 1023), (h >> 10) & 1023, (h >> 20) & 1023], -1) / 1023.0
                d = np.linalg.norm(p - q, axis=-1)
                near = d < f1
                f2 = np.where(near, f1, np.minimum(f2, d))
                cid = np.where(near, (h % 9973) / 9973, cid)
                f1 = np.where(near, d, f1)
    return f1, f2, cid


def smooth(a, b, x):
    t = np.clip((np.asarray(x) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- raw geometry
class Geo:
    """Growable polygon soup with per-face metal / glow / relief and corner UVs."""

    def __init__(self):
        self.v, self.f, self.uv, self.tag, self.n = [], [], [], [], 0

    def add(self, verts, faces, metal=0.0, glow=0.0, relief=0, uv=None):
        verts = np.asarray(verts, float)
        faces = np.asarray(faces, int)
        self.v.append(verts)
        self.f += (faces + self.n).tolist()
        k = faces.shape[1]
        self.uv += (np.zeros((len(faces), k, 2)) if uv is None else np.asarray(uv, float)).tolist()
        self.tag += [(metal, glow, relief)] * len(faces)
        self.n += len(verts)
        return self

    def merge(self, other, M=None, **over):
        v = np.concatenate(other.v) if other.v else np.zeros((0, 3))
        if M is not None:
            v = v @ np.asarray(M)[:3, :3].T + np.asarray(M)[:3, 3]
        self.v.append(v)
        self.f += [[i + self.n for i in f] for f in other.f]
        self.uv += other.uv
        self.tag += [(over.get('metal', t[0]), over.get('glow', t[1]), over.get('relief', t[2])) for t in other.tag]
        self.n += len(v)
        return self

    @property
    def verts(self):
        return np.concatenate(self.v)

    def deform(self, fn):
        self.v = [fn(self.verts)]
        return self


def xform(loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    cx, cy, cz = np.cos(rot)
    sx, sy, sz = np.sin(rot)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    M = np.eye(4)
    M[:3, :3] = (Rz @ Ry @ Rx) * np.asarray(scale)
    M[:3, 3] = loc
    return M


def grid_faces(nu, nv, wrap=False):
    iu = np.arange(nu if wrap else nu - 1)
    iv = np.arange(nv - 1)
    U, V = np.meshgrid(iu, iv, indexing='ij')
    U, V = U.ravel(), V.ravel()
    U1 = (U + 1) % nu
    return np.stack([U * nv + V, U1 * nv + V, U1 * nv + V + 1, U * nv + V + 1], 1)


def lathe(prof, seg, radius_fn=None, a0=0.0, a1=TAU, flip=False, **kw):
    """prof: [(r, z)], listed from the outer foot up to the inner top.

    radius_fn(r, z, ang) may modulate radius. flip turns the surface inside out.
    """
    prof = np.asarray(prof, float)
    full = abs(a1 - a0 - TAU) < 1e-6
    ang = np.linspace(a0, a1, seg, endpoint=not full)
    A, I = np.meshgrid(ang, np.arange(len(prof)), indexing='ij')
    r, z = prof[I, 0], prof[I, 1]
    if radius_fn:
        r = radius_fn(r, z, A)
    v = np.stack([np.cos(A) * r, np.sin(A) * r, z], -1).reshape(-1, 3)
    g = Geo()
    f = grid_faces(seg, len(prof), full)
    if kw.get('relief'):
        U, V = divmod(f, len(prof))
        n = kw.pop('repeat', 1)
        k = len(prof) - 1
        uu = U / seg * n
        uu = np.where((uu.max(1, keepdims=True) - uu) > n / 2, uu + n, uu)
        kw['uv'] = np.stack([uu, V / k], -1)
        if flip:
            kw['uv'] = kw['uv'][:, ::-1]
    else:
        kw.pop('repeat', None)
    g.add(v, f[:, ::-1] if flip else f, **kw)
    return g


def block(size, res=0.45, seed=0, wear=0.05, chip=0.16, relief=None, metal=0.0, glow=0.0, bevel=0.05):
    """A dressed stone block: gridded box, softened arrises, random chipped corners.

    relief = {'-y': (row, tiles)} puts a carved strip on that side.
    """
    sx, sy, sz = size
    g = Geo()
    n = [max(2, int(np.ceil(s / res)) + 1) for s in size]
    half = np.array(size) / 2
    dirs = {'+x': (0, 1, 2, 1), '-x': (0, 1, 2, -1), '+y': (1, 0, 2, 1), '-y': (1, 0, 2, -1), '+z': (2, 0, 1, 1), '-z': (2, 0, 1, -1)}
    for name, (ax, u, w, s) in dirs.items():
        # edge-biased parameters keep a tight bevel loop
        def param(k, L):
            t = np.linspace(-1, 1, k)
            b = min(0.45, bevel * 2 / L)
            return np.concatenate([[-1], np.linspace(-1 + b, 1 - b, k), [1]]) if k > 2 else np.array([-1, -1 + b, 1 - b, 1])
        pu, pw = param(n[u], size[u]), param(n[w], size[w])
        U, W = np.meshgrid(pu, pw, indexing='ij')
        P = np.zeros(U.shape + (3,))
        P[..., ax] = s
        P[..., u], P[..., w] = U, W
        P = P * half
        f = grid_faces(len(pu), len(pw))
        if (s > 0) == (ax == 1):
            f = f[:, ::-1]
        kw = dict(metal=metal, glow=glow)
        if relief and name in relief:
            row, tiles = relief[name]
            uu = (U + 1) / 2 * tiles * (1 if s < 0 or ax != 1 else -1)
            vv = (W + 1) / 2
            uv = np.stack([uu.ravel()[f], vv.ravel()[f]], -1)
            kw.update(relief=row, uv=uv)
        g.add(P.reshape(-1, 3), f, **kw)

    def soften(v):
        q = np.abs(v) / half
        d = half - np.abs(v)                       # distance to each face pair
        near = d < bevel * 1.01
        cnt = near.sum(1)
        out = v.copy()
        # pull arrises in: rounded edge
        for a in range(3):
            m = near[:, a] & (cnt >= 2)
            out[m, a] -= np.sign(v[m, a]) * bevel * 0.42
        w = v + seed * 13.7
        out += (noise(w, 0.55, seed)[:, None] * wear * 0.38 + noise(w, 1.9, seed + 5)[:, None] * wear * 0.30) * (v / half) * (q > 0.98)
        edge = np.sort(d, 1)[:, 1]                 # distance to the closest arris
        bite = np.clip(noise(w, 0.95, seed + 9) - 0.16, 0, 1) * chip * 4
        k = np.clip(1 - edge / (bite + 1e-6), 0, 1) * (bite > 0.02)
        out -= np.sign(v) * (k * bite * 0.55)[:, None] * (d < bite[:, None])
        return out

    return g.deform(soften)


# ---------------------------------------------------------------- blender bridge
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.world = sc.world or bpy.data.worlds.new('w')


def to_obj(geo, name='m', weld=1e-4, smooth_angle=50):
    me = bpy.data.meshes.new(name)
    me.from_pydata(geo.verts.tolist(), [], geo.f)
    uvl = me.uv_layers.new(name='uv')
    uvl.data.foreach_set('uv', np.array([c for f in geo.uv for c in f], np.float32).ravel())
    for i, key in enumerate(('metal', 'glow', 'relief')):
        at = me.attributes.new(key, 'FLOAT', 'FACE')
        at.data.foreach_set('value', np.array([t[i] for t in geo.tag], np.float32))
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if weld:
        mod(ob, 'WELD', merge_threshold=weld)
    shade(ob, smooth_angle)
    return ob


def shade(ob, angle=50):
    me = ob.data
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    if angle and angle < 180:
        select(ob)
        me.set_sharp_from_angle(angle=np.radians(angle))
    me.update()


def select(ob):
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        if o:
            o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def mod(ob, kind, **kw):
    m = ob.modifiers.new('m', kind)
    for k, v in kw.items():
        setattr(m, k, v)
    select(ob)
    bpy.ops.object.modifier_apply(modifier=m.name)
    return ob


def get_v(ob):
    a = np.empty(len(ob.data.vertices) * 3, np.float32)
    ob.data.vertices.foreach_get('co', a)
    return a.reshape(-1, 3).astype(float)


def set_v(ob, v):
    ob.data.vertices.foreach_set('co', np.asarray(v, np.float32).ravel())
    ob.data.update()


def get_n(ob):
    a = np.empty(len(ob.data.vertices) * 3, np.float32)
    ob.data.vertex_normals.foreach_get('vector', a)
    return a.reshape(-1, 3).astype(float)


def displace(ob, fn):
    """fn(v, n) -> scalar offset along the normal, or a (k,3) offset."""
    v, n = get_v(ob), get_n(ob)
    d = fn(v, n)
    set_v(ob, v + (n * d[:, None] if d.ndim == 1 else d))
    return ob


def remesh(ob, voxel, smooth_iter=0):
    mod(ob, 'REMESH', mode='VOXEL', voxel_size=voxel, adaptivity=0.0)
    if smooth_iter:
        mod(ob, 'SMOOTH', factor=0.5, iterations=smooth_iter)
    return ob


def decimate(ob, tris):
    ob.data.calc_loop_triangles()
    have = len(ob.data.loop_triangles)
    if have > tris:
        mod(ob, 'DECIMATE', decimate_type='COLLAPSE', ratio=tris / have, use_collapse_triangulate=True)
    return ob


def dup(ob, name):
    c = ob.copy()
    c.data = ob.data.copy()
    c.name = c.data.name = name
    bpy.context.collection.objects.link(c)
    return c


def join(obs, name):
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        if o:
            o.select_set(False)
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    obs[0].name = obs[0].data.name = name
    return obs[0]


def bake_ao(ob, dist=4.0, samples=48, ground=True):
    """Cycles AO into a point colour attribute called 'ao'."""
    me = ob.data
    if 'ao' in me.color_attributes:
        me.color_attributes.remove(me.color_attributes['ao'])
    ca = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
    me.color_attributes.active_color = ca
    if not me.materials:
        mat = bpy.data.materials.new('bake')
        me.materials.append(mat)
    sc = bpy.context.scene
    sc.cycles.samples = samples
    sc.world.light_settings.distance = dist
    bpy.context.view_layer.update()
    others = [o for o in bpy.context.view_layer.objects if o and o != ob]
    hid = [(o, o.hide_render) for o in others]
    for o in others:
        o.hide_render = True
    gp = None
    if ground:
        z = get_v(ob)[:, 2].min() if ground is True else float(ground)
        bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, z - 0.02))
        gp = bpy.context.object
    select(ob)
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    if gp:
        bpy.data.objects.remove(gp, do_unlink=True)
    for o, h in hid:
        o.hide_render = h
    return ob


# ---------------------------------------------------------------- export
class Pack:
    """Collects meshes and writes one GLB with float positions and byte colours."""

    def __init__(self, name):
        self.name, self.items = name, []

    def put(self, name, ob, paint=None):
        me = ob.data
        me.calc_loop_triangles()
        nl, nt = len(me.loops), len(me.loop_triangles)
        li = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get('loops', li)
        tp = np.empty(nt, np.int32)
        me.loop_triangles.foreach_get('polygon_index', tp)
        lv = np.empty(nl, np.int32)
        me.loops.foreach_get('vertex_index', lv)
        cn = np.empty(nl * 3, np.float32)
        me.corner_normals.foreach_get('vector', cn)
        cn = cn.reshape(-1, 3)
        V = get_v(ob)
        uv = np.zeros((nl, 2), np.float32)
        if me.uv_layers:
            tmp = np.empty(nl * 2, np.float32)
            me.uv_layers[0].data.foreach_get('uv', tmp)
            uv = tmp.reshape(-1, 2)
        ao = np.ones(len(V))
        if 'ao' in me.color_attributes:
            t = np.empty(len(V) * 4, np.float32)
            me.color_attributes['ao'].data.foreach_get('color', t)
            ao = t.reshape(-1, 4)[:, 0]
        face = {}
        for key in ('metal', 'glow', 'relief'):
            a = np.zeros(len(me.polygons), np.float32)
            if key in me.attributes:
                me.attributes[key].data.foreach_get('value', a)
            face[key] = a
        lp = np.empty(nl, np.int32)
        lp[li] = np.repeat(tp, 3)
        pv = V[lv]
        col = np.stack([ao[lv], face['metal'][lp], face['glow'][lp], np.round(face['relief'][lp]) / 8], 1)
        if getattr(paint, 'uv', False):          # the growth gradient travelled in the UVs
            col = paint(pv, cn, col, uv)
            uv = np.zeros_like(uv)
        elif paint is not None:
            col = paint(pv, cn, col)
        col8 = np.clip(col * 255 + 0.5, 0, 255).astype(np.uint8)
        # game space: x, z, -y
        P = np.stack([pv[:, 0], pv[:, 2], -pv[:, 1]], 1).astype(np.float32)
        Nn = np.stack([cn[:, 0], cn[:, 2], -cn[:, 1]], 1).astype(np.float32)
        Nn /= np.linalg.norm(Nn, axis=1, keepdims=True) + 1e-9
        key = np.concatenate([np.round(P * 4096), np.round(Nn * 400), np.round(uv * 4096), col8], 1).astype(np.int64)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        tri = inv.reshape(-1)[li].reshape(-1, 3)
        tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
        self.items.append((name, P[first], Nn[first], uv[first], col8[first], tri.astype(np.uint32)))
        return len(tri)

    def lods(self, name, ob, tris, paint=None, keep=None):
        """tris: triangle budgets for L0, L1, L2. L0 None keeps the mesh as is.

        keep: list of three objects joined after decimation (floors with carved strips).
        """
        out = []
        for i, t in enumerate(tris):
            o = ob if (i == 0 and t is None) else dup(ob, f'{name}_L{i}')
            if t is not None:
                decimate(o, t)
            if keep:
                if i == 0:
                    o = dup(ob, f'{name}_keep')
                o = join([o, keep[i]], o.name)
            out.append(self.put(f'{name}_L{i}', o, paint))
            if o is not ob:
                bpy.data.objects.remove(o, do_unlink=True)
        print(f'  {name}: {out}')

    def write(self):
        os.makedirs(RAW, exist_ok=True)
        blob, views, accs, meshes, nodes = bytearray(), [], [], [], []

        def acc(a, ctype, kind, target, minmax=False, normalized=False):
            while len(blob) % 4:
                blob.append(0)
            b = a.tobytes()
            views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(b), target=target))
            blob.extend(b)
            d = dict(bufferView=len(views) - 1, componentType=ctype, count=len(a) if kind != 'SCALAR' else a.size, type=kind)
            if minmax:
                d['min'], d['max'] = a.min(0).tolist(), a.max(0).tolist()
            if normalized:
                d['normalized'] = True
            accs.append(d)
            return len(accs) - 1

        for name, P, Nn, uv, col, tri in self.items:
            at = dict(POSITION=acc(P, 5126, 'VEC3', 34962, True), NORMAL=acc(Nn, 5126, 'VEC3', 34962))
            if np.ptp(uv) > 0:
                at['TEXCOORD_0'] = acc(uv.astype(np.float32), 5126, 'VEC2', 34962)
            at['COLOR_0'] = acc(col, 5121, 'VEC4', 34962, normalized=True)
            meshes.append(dict(name=name, primitives=[dict(attributes=at, indices=acc(tri.ravel(), 5125, 'SCALAR', 34963))]))
            nodes.append(dict(name=name, mesh=len(meshes) - 1))
        while len(blob) % 4:
            blob.append(0)
        js = json.dumps(dict(asset=dict(version='2.0', generator='atlantis tools/blender'), scene=0,
                             scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes, accessors=accs,
                             bufferViews=views, buffers=[dict(byteLength=len(blob))])).encode()
        js += b' ' * (-len(js) % 4)
        path = f'{RAW}/{self.name}.glb'
        with open(path, 'wb') as f:
            f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(blob)))
            f.write(struct.pack('<I4s', len(js), b'JSON') + js)
            f.write(struct.pack('<I4s', len(blob), b'BIN\0') + bytes(blob))
        print(f'{path}: {len(self.items)} meshes, {sum(len(i[5]) for i in self.items)} tris, {os.path.getsize(path) / 1e6:.1f} MB')
