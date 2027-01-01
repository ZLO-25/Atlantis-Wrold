"""Finds the places on rocks and ruins where a larva could settle.

Reads the raw packs, scatters evenly spaced points over each model and writes src/world/anchors.json:
  asset -> [x, y, z, nx, ny, nz, sky] * n   in game space; positions in 1/50 m, normals in 1/9, sky 0..9 = how open the spot is
"""
from __future__ import annotations

import json
import os
import struct

import bpy  # noqa: F401  (brings mathutils along)
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from kit import RAW, ROOT

WANT = {  # asset: (spacing in metres, most points)
    'column': (.62, 150), 'column_b': (.55, 130), 'column_s': (.5, 90), 'column_f': (.55, 150), 'entab': (.7, 120), 'entab_r': (.7, 120), 'arch_s': (.8, 220), 'arch_l': (1.0, 320), 'arch_b': (.9, 260),
    'temple_a': (1.1, 420), 'temple_b': (1.0, 420), 'parapet': (.6, 110), 'bridge': (1.0, 300), 'plinth': (.9, 260), 'poseidon': (1.1, 260), 'poseidon_head': (.8, 160), 'amphitheater': (1.9, 620), 'ship': (.9, 420), 'mast': (.8, 70),
    'wall_a': (.7, 240), 'wall_b': (.7, 240), 'wall_c': (.7, 240), 'debris_a': (.5, 150), 'debris_b': (.5, 150), 'debris_c': (.5, 150), 'isle_a': (.9, 260), 'isle_b': (.8, 200), 'rock_a': (.42, 110), 'rock_b': (.42, 110), 'rock_c': (.42, 110),
    'bommie_a': (.36, 340), 'bommie_b': (.38, 380), 'bommie_c': (.36, 300), 'arch_rock': (1.1, 420), 'spire_rock': (1.0, 300), 'cliff_a': (1.3, 320), 'cliff_b': (1.3, 320),
    'altar': (.6, 50), 'crate': (.4, 24), 'bust': (.6, 130), 'lion': (.5, 70), 'skeleton': (.9, 60), 'rotunda_base': (1.7, 760), 'rotunda_cols': (1.2, 380), 'keeper': (.7, 80), 'steed': (.7, 70),
}


def meshes(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    js, blob = json.loads(b[20:20 + n]), b[28 + n:]

    def acc(i):
        a = js['accessors'][i]
        v = js['bufferViews'][a['bufferView']]
        k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        t = {5126: '<f4', 5125: '<u4', 5123: '<u2', 5121: 'u1'}[a['componentType']]
        return np.frombuffer(blob, t, a['count'] * k, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, k)
    for m in js['meshes']:
        p = m['primitives'][0]
        yield m['name'], acc(p['attributes']['POSITION']).astype(float), acc(p['indices']).reshape(-1, 3).astype(int)


def settle(name, V, F, space, most):
    rng = np.random.default_rng(sum(map(ord, name)))
    A, B, C = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    N = np.cross(B - A, C - A)
    area = np.linalg.norm(N, axis=1)
    ok = area > 1e-9
    A, B, C, N, area = A[ok], B[ok], C[ok], N[ok] / area[ok, None], area[ok]
    k = rng.choice(len(area), 9000, p=area / area.sum())
    u, v = rng.random(9000), rng.random(9000)
    f = u + v > 1
    u[f], v[f] = 1 - u[f], 1 - v[f]
    P = A[k] + (B - A)[k] * u[:, None] + (C - A)[k] * v[:, None]
    Nn = N[k]
    tree = BVHTree.FromPolygons(V.tolist(), F.tolist())
    d = np.stack([(lambda z, a: np.array([np.cos(a) * np.sqrt(1 - z * z), z, np.sin(a) * np.sqrt(1 - z * z)]))((i + .5) / 22, i * 2.39996) for i in range(22)])
    got, out = np.zeros((0, 3)), []
    for p, n in zip(P, Nn):
        if len(out) >= most:
            break
        if len(got) and ((got - p) ** 2).sum(1).min() < space * space:
            continue
        o = Vector(p + n * .03)
        if tree.ray_cast(o, Vector(n), .22)[0] is not None:       # a crack, or the inside of something
            continue
        # smooth the normal over the neighbourhood
        near = ((P - p) ** 2).sum(1) < (space * .7) ** 2
        m = Nn[near & (Nn @ n > .2)].mean(0)
        m /= np.linalg.norm(m) + 1e-9
        sky = np.mean([tree.ray_cast(o, Vector(r), 30)[0] is None for r in d])
        got = np.concatenate([got, p[None]])
        out.append([*np.round(p * 50), *np.round(m * 9), round(sky * 9)])
    return [int(x) for r in out for x in r]


if __name__ == '__main__':
    res = {}
    for pack in ('arch', 'city', 'hub', 'props', 'colossus', 'head', 'rock', 'crystal', 'ship', 'bommie', 'relic'):
        for name, V, F in meshes(f'{RAW}/{pack}.glb'):
            a = name[:-3]
            if name.endswith('_L1') and a in WANT:
                res[a] = settle(a, V, F, *WANT[a])
    miss = sorted(set(WANT) - set(res))
    json.dump(res, open(f'{ROOT}/src/world/anchors.json', 'w'), separators=(',', ':'))
    print({k: len(v) // 7 for k, v in res.items()}, 'missing', miss)
