"""Surfaces measured from the real world: photo scans by Poly Haven (polyhaven.com, all CC0), regraded for a place under water.

Writes the same two files per layer as textures.py:
  <name>_c.webp  albedo (sRGB), cavities already darkened
  <name>_n.webp  R,G = normal along +u,+v of the image, B = height

ATL_SCANS points at a folder with <asset>/{diff,nor,disp,ao}.jpg (2k); missing files are fetched.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.request

import numpy as np
from PIL import Image

from textures import mix, norm01, smooth, spectral

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'assets', 'tex')
SRC = os.environ.get('ATL_SCANS', '/tmp/ph/tex')
N = 1024
UA = {'User-Agent': 'texture-fetch/1.0'}
KIND = {'diff': 'Diffuse', 'nor': 'nor_dx', 'disp': 'Displacement', 'ao': 'AO'}


def fetch(asset):
    d = os.path.join(SRC, asset)
    os.makedirs(d, exist_ok=True)
    need = [k for k in KIND if not os.path.exists(f'{d}/{k}.jpg')]
    if need:
        info = json.load(urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{asset}', headers=UA)))
        for k in need:
            url = info[KIND[k]]['2k']['jpg']['url']
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r, open(f'{d}/{k}.jpg', 'wb') as f:
                f.write(r.read())
    return d


def load(asset, n=N):
    d = fetch(asset)
    im = lambda k, m: np.asarray(Image.open(f'{d}/{k}.jpg').convert(m).resize((n, n), Image.LANCZOS), np.float32) / 255
    return im('diff', 'RGB'), im('nor', 'RGB')[..., :2] * 2 - 1, norm01(im('disp', 'L'), .2, 99.8), im('ao', 'L')


def luma(c):
    return (c @ np.array([.2126, .7152, .0722], np.float32))[..., None]


def grade(c, sat, tint, mean, contrast=1.0):
    """Shift saturation, tint and average brightness of a photo without touching its structure."""
    l = luma(c)
    c = np.clip(l + (c - l) * sat, 0, 1) * np.asarray(tint, np.float32)
    c = c * (mean / max(1e-3, c.mean()))
    return np.clip((c - mean) * contrast + mean, 0, 1)


def save(name, c, n, h, ao=None, q=88, cav=.75):
    if ao is not None:
        c = c * (1 - cav + cav * ao[..., None] ** 1.4)
    Image.fromarray((np.clip(c, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{OUT}/{name}_c.webp', quality=q, method=5)
    img = np.dstack([np.clip(n, -1, 1) * .5 + .5, np.clip(h, 0, 1)])
    Image.fromarray((img * 255 + .5).astype(np.uint8)).save(f'{OUT}/{name}_n.webp', quality=q + 2, method=5)
    print(f'{name}: mean {c.mean((0, 1)).round(3)}  {os.path.getsize(f"{OUT}/{name}_c.webp") // 1024} + {os.path.getsize(f"{OUT}/{name}_n.webp") // 1024} KB')


def stone():
    """Dressed limestone after two thousand years: stained, pitted, scabbed."""
    c, n, h, ao = load('rock_boulder_dry')
    c2, n2, h2, ao2 = load('coral_fort_wall_01')
    c = grade(c, .55, [1.04, 1.0, .90], .47, 1.25)
    c2 = grade(c2, .55, [1.04, 1.0, .88], .47, 1.15)
    k = smooth(.60, .78, spectral(51, 2.0, 2, 24) * .7 + h2 * .35)[..., None]
    save('stone', mix(c, c2, k * .8), n * (1 - k) + n2 * k, mix(h * .7, h2, k[..., 0]), ao * (1 - k[..., 0]) + ao2 * k[..., 0])


def rock():
    """Reef limestone, holed by urchins, sponges and time."""
    c, n, h, ao = load('coral_mud_01')
    c = grade(c, .42, [1.0, .98, .86], .36, 1.1)
    hole = smooth(.42, .15, h)[..., None]
    c = mix(c, c * np.array([.62, .66, .58], np.float32), hole)
    save('rock', c, n * 1.1, h, ao, cav=.9)


def crust():
    """Fossil coral in lime: bumps and knuckles. Pale on purpose, the shader dyes it."""
    c, n, h, ao = load('coral_fort_wall_01')
    save('crust', grade(c, .5, [1.0, .97, .93], .52, 1.15), n * 1.1, h, ao, cav=.9)


def rubble():
    c, n, h, ao = load('coral_ground_02')
    save('rubble', grade(c ** .6, .35, [1.0, .97, .88], .52, 1.0), n * 1.1, h, ao, cav=.6)


def sand():
    """Carbonate sand in ripples; the coarse shell grit gathers in the troughs."""
    c, n, h, ao = load('shell_floor_01')
    y, x = (np.mgrid[0:N, 0:N]) / N
    w1, w2 = (spectral(30, 2.8, 1, 7)) - .5, (spectral(31, 2.6, 2, 18)) - .5
    ph = 2 * np.pi * (16 * y + 3 * x) + w1 * 19 + w2 * 7.5
    rip = (.5 + .5 * np.sin(ph + .55 * np.sin(ph))) ** .9
    amp = .22 + .78 * (spectral(32, 2.5, 1, 8))
    r = rip * amp
    grit = np.clip(.18 + .95 * smooth(.45, .05, r) + .5 * ((spectral(38, 2.0, 2, 14)) - .5), 0, 1)
    hh = .62 * r + .16 * (spectral(34, 2.2, 2, 30)) + .05 * h + .16 * h * grit
    gx = np.gradient(np.pad(.62 * r + .16 * (spectral(34, 2.2, 2, 30)), 1, mode='wrap'), axis=1)[1:-1, 1:-1]
    gy = np.gradient(np.pad(.62 * r + .16 * (spectral(34, 2.2, 2, 30)), 1, mode='wrap'), axis=0)[1:-1, 1:-1]
    g = np.stack([-gx, -gy], -1) * 17
    g /= np.sqrt(1 + (g ** 2).sum(-1, keepdims=True))
    nn = g + n * (.25 + .75 * grit[..., None])
    grain = grade(c, .30, [1.0, .955, .84], .62, 1.25)
    base = np.array([.72, .665, .555], np.float32) * (.90 + .16 * (luma(c) / luma(c).mean() - 1) + .10 * r[..., None])
    save('sand', mix(base, grain * .95, grit[..., None] * .75), nn, norm01(hh, .1, 99.9), ao, cav=.35)


def algae():
    """Short turf: olive, brown, a little wine red."""
    c, n, h, ao = load('aerial_grass_rock')
    green = np.clip((c[..., 1:2] - c[..., 2:3]) * 3.2, 0, 1)
    l = luma(c) / luma(c).mean()
    turf = np.array([.33, .31, .145], np.float32) * (.35 + .75 * l)
    warm = np.array([.37, .235, .165], np.float32) * (.35 + .75 * l)
    k = smooth(.45, .75, spectral(61, 1.8, 2, 20))[..., None]
    bare = grade(c, .35, [1.0, .97, .86], .36)
    save('algae', mix(bare, mix(turf, warm, k), .25 + .75 * green), n * 1.3, h, ao, cav=.6)


def paving():
    """Irregular flags of coral rock, joints packed with sand."""
    c, n, h, ao = load('coral_stone_wall')
    save('paving', grade(c, .5, [1.02, 1.0, .90], .42, 1.2), n, h, ao, cav=.9)


def wood():
    c, n, h, ao = load('weathered_brown_planks')
    save('wood', grade(c, .55, [1.0, .97, .88], .19, 1.15), n * 1.2, h, ao, cav=.9)


if __name__ == '__main__':
    for w in sys.argv[1:] or ['stone', 'rock', 'crust', 'rubble', 'sand', 'algae', 'paving', 'wood']:
        globals()[w]()
