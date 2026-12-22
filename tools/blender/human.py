"""Reads the CC0 MakeHuman base body (npm package ara3d-data) and poses it.

Get the data with:  npm pack ara3d-data@1.4.0 && tar xzf ara3d-data-1.4.0.tgz
and point ATL_HUMAN at package/assets. Nothing from the package is executed.
"""
from __future__ import annotations

import gzip
import json
import os
import struct

import numpy as np

SRC = os.environ.get('ATL_HUMAN', '/tmp/dl/ara3d-data/package/assets')
BODY = 13380  # vertices after this are joint cubes and clothing helpers


def pack(path):
    b = gzip.decompress(open(f'{SRC}/{path}', 'rb').read())
    n = struct.unpack('<I', b[4:8])[0]
    head = json.loads(b[8:8 + n])
    base = 8 + n
    base += -base % 4 if False else 0
    out = {}
    for a in head['arrays']:
        dt = np.dtype({'Uint32Array': '<u4', 'Uint16Array': '<u2', 'Uint8Array': 'u1', 'Float32Array': '<f4'}[a['type']])
        out[a['name']] = np.frombuffer(b, dt, a['length'], base + a['offset'])
    return head['meta'], out


class Human:
    def __init__(self, targets: dict[str, float]):
        self.meta, a = pack('base.pack')
        self.v = a['positions'].reshape(-1, 3).astype(float).copy()
        self.faces = a['faceVerts'].reshape(-1, 4).astype(int)
        self.faces = self.faces[(self.faces < BODY).all(1)]
        tm, t = pack('targets.pack')
        for name, w in targets.items():
            s, n, unit = tm['targets'][name]
            i = t['idx'][s:s + n]
            d = np.zeros((n, 3))
            for k, ax in enumerate('xyz'):
                d[:, k] = ((t[ax + 'hi'][s:s + n].astype(np.uint16) << 8) | t[ax + 'lo'][s:s + n]).astype(np.int16)
            self.v[i] += d * unit * w
        self.joint = {k: self.v[ix].mean(0) for k, ix in self.meta['joints'].items()}
        self.bones = self.meta['bones']
        self.parent = {b['name']: b['parent'] for b in self.bones}
        nb = len(self.bones)
        self.W = np.zeros((len(self.v), nb))
        off = a['wOff']
        rows = np.repeat(np.arange(len(off) - 1), np.diff(off))
        self.W[rows, a['wBone']] = a['wVal']
        self.W /= np.maximum(self.W.sum(1, keepdims=True), 1e-9)

    def pose(self, rot: dict[str, tuple[float, float, float]]):
        """rot: bone -> Euler degrees (x, y, z) in model axes (Y up, Z forward), about the bone head."""
        G = {}
        order = [b['name'] for b in self.bones]
        head = {b['name']: self.joint[b['head']] for b in self.bones}

        def mat(name):
            if name in G:
                return G[name]
            r = np.radians(rot.get(name, (0, 0, 0)))
            cx, cy, cz = np.cos(r)
            sx, sy, sz = np.sin(r)
            R = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]]) @ np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
            M = np.eye(4)
            M[:3, :3] = R
            M[:3, 3] = head[name] - R @ head[name]
            p = self.parent[name]
            G[name] = mat(p) @ M if p else M
            return G[name]
        T = np.stack([mat(n) for n in order])
        vh = np.concatenate([self.v, np.ones((len(self.v), 1))], 1)
        self.v = np.einsum('vb,bij,vj->vi', self.W, T, vh)[:, :3]
        self.joint = {k: self.v[ix].mean(0) for k, ix in self.meta['joints'].items()}
        return self

    def body_zup(self):
        """Body vertices in Blender axes: x, -z, y (faces -Y)."""
        v = self.v[:BODY]
        return np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1)


if __name__ == '__main__':
    m, _ = pack('base.pack')
    print([b['name'] for b in m['bones']])
    tm, _ = pack('targets.pack')
    print([k for k in tm['targets'] if 'universal' in k or 'proportions' in k][:60])
    print([k for k in tm['targets'] if k.split('/')[0] in ('head', 'forehead', 'nose', 'chin', 'cheek', 'eyebrows', 'mouth', 'neck', 'torso', 'stomach', 'hip')])
    h = Human({})
    print(h.v.min(0), h.v.max(0), {k: v.round(1).tolist() for k, v in h.joint.items() if 'arm' in k or 'neck' in k or 'leg' in k})
