"""Bakes the tiling PBR layers, the relief atlas and the caustics loop.

Every texture tiles seamlessly. Each surface layer becomes two images:
  <name>_c.webp  albedo (sRGB)
  <name>_n.webp  R,G = tangent-space normal XY, B = height (linear)

Run:  python tools/blender/textures.py [layer ...]
"""
from __future__ import annotations

import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'assets', 'tex')
N = 1024


# ---------------------------------------------------------------- noise kit
def rng(seed: int) -> np.random.Generator:
    return np.random.default_rng(seed)


def norm01(a: np.ndarray, lo=1.0, hi=99.0) -> np.ndarray:
    p, q = np.percentile(a, [lo, hi])
    return np.clip((a - p) / (q - p + 1e-9), 0, 1)


def spectral(seed: int, beta=2.0, lo=1.0, hi=512.0, aniso=(1.0, 1.0), n=N) -> np.ndarray:
    """Tileable power-law noise, band-limited to lo..hi cycles per tile."""
    fx = np.fft.fftfreq(n) * n * aniso[0]
    fy = np.fft.fftfreq(n) * n * aniso[1]
    f = np.hypot(*np.meshgrid(fx, fy))
    amp = np.where((f >= lo) & (f <= hi), np.maximum(f, 1e-6) ** (-beta / 2), 0)
    white = np.fft.fft2(rng(seed).standard_normal((n, n)))
    a = np.fft.ifft2(white * amp).real
    return norm01(a, 0.2, 99.8)


def warp(a: np.ndarray, dx: np.ndarray, dy: np.ndarray) -> np.ndarray:
    n = a.shape[0]
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    return ndi.map_coordinates(a, [y + dy, x + dx], order=1, mode='grid-wrap')


def worley(seed: int, count: int, jitter=1.0, k=2, n=N, aniso=(1.0, 1.0)):
    """Periodic cellular noise. Returns distances (n,n,k) in tile units and cell ids."""
    side = max(1, int(round(np.sqrt(count))))
    g = rng(seed)
    gy, gx = np.mgrid[0:side, 0:side]
    pts = np.stack([gx.ravel(), gy.ravel()], 1) + 0.5 + (g.random((side * side, 2)) - 0.5) * jitter
    pts /= side
    tiles = np.array([(i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)], float)
    allp = (pts[None] + tiles[:, None]).reshape(-1, 2) * np.array(aniso)
    ids = np.tile(np.arange(len(pts)), 9)
    y, x = (np.mgrid[0:n, 0:n] + 0.5) / n
    d, i = cKDTree(allp).query(np.stack([x.ravel() * aniso[0], y.ravel() * aniso[1]], 1), k=k, workers=-1)
    return d.reshape(n, n, k) * side, ids[i].reshape(n, n, k)


def blur(a, s):
    return ndi.gaussian_filter(a, s, mode='wrap')


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def lerpc(c0, c1, t):
    return np.asarray(c0)[None, None] * (1 - t[..., None]) + np.asarray(c1)[None, None] * t[..., None]


def ridged(seed, beta=2.0, lo=2, hi=128, sharp=1.0, n=N):
    a = spectral(seed, beta, lo, hi, n=n) * 2 - 1
    return np.clip(1 - np.abs(a) * 2.2, 0, 1) ** sharp


def cracks(seed, count, width=0.02, warp_amt=22.0, keep=0.5):
    d, ids = worley(seed, count)
    e = d[..., 1] - d[..., 0]
    wx, wy = spectral(seed + 1, 2.4, 2, 60) - 0.5, spectral(seed + 2, 2.4, 2, 60) - 0.5
    e = warp(e, wx * warp_amt * 6, wy * warp_amt * 6)
    m = np.clip(1 - e / width, 0, 1)
    gate = smooth(1 - keep - 0.1, 1 - keep + 0.1, spectral(seed + 3, 2.6, 1, 8))
    return m * gate


def height_to_normal(h: np.ndarray, strength: float) -> np.ndarray:
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength * N / 1024
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength * N / 1024
    inv = 1 / np.sqrt(dx * dx + dy * dy + 1)
    return np.stack([-dx * inv, dy * inv], -1)


def cavity(h, r=6):
    return np.clip((h - blur(h, r)) * 6 + 0.5, 0, 1)


def save(name, col, h, strength, q=88):
    os.makedirs(OUT, exist_ok=True)
    col = np.clip(col, 0, 1)
    Image.fromarray((col * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{name}_c.webp', quality=q, method=5)
    nm = height_to_normal(h, strength)
    img = np.dstack([nm * 0.5 + 0.5, norm01(h, 0.1, 99.9)])
    Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{name}_n.webp', quality=q + 2, method=5)
    print('tex', name)


# ---------------------------------------------------------------- layers
def stone():
    """Weathered limestone / marble, ~4 m tile."""
    big = spectral(1, 2.6, 1, 10)
    mid = spectral(2, 1.9, 6, 90)
    fine = spectral(3, 1.0, 60, 500)
    d, _ = worley(4, 5200, 1.0, 1)
    size = spectral(5, 2.0, 2, 30)
    pits = np.clip(1 - d[..., 0] / (0.16 + 0.36 * smooth(0.52, 0.85, size)), 0, 1) * smooth(0.45, 0.62, size)
    cr = cracks(6, 9, 0.028, 18, 0.55)
    crf = cracks(9, 60, 0.05, 10, 0.32)
    chisel = spectral(12, 1.4, 20, 160, aniso=(0.25, 1.4))
    h = 0.42 * big + 0.30 * mid + 0.10 * fine + 0.09 * chisel - 0.42 * pits - 0.42 * cr - 0.16 * crf
    base = lerpc([0.70, 0.66, 0.57], [0.52, 0.51, 0.46], big)
    base = base * (0.80 + 0.34 * mid[..., None]) * (0.90 + 0.2 * fine[..., None])
    vein = ridged(14, 2.8, 1, 26, 5.0)
    base = mix(base, np.array([0.46, 0.42, 0.36]), 0.30 * vein[..., None])
    rust = smooth(0.62, 0.9, spectral(15, 2.3, 2, 40))
    base = mix(base, np.array([0.55, 0.41, 0.27]), 0.36 * rust[..., None])
    dark = np.clip(pits * 0.75 + cr * 0.8 + crf * 0.4, 0, 1)
    base *= (1 - 0.68 * dark)[..., None]
    base *= (0.78 + 0.44 * cavity(h, 5))[..., None]
    save('stone', base, h, 9.0)


def rock():
    """Jagged reef rock, ~6 m tile."""
    w = [spectral(20 + i, 2.2, 2, 40) - 0.5 for i in range(2)]
    d, ids = worley(22, 60, 1.0, 2)
    cell = warp(d[..., 0], w[0] * 190, w[1] * 190)
    r1, r2 = ridged(23, 2.2, 2, 40, 1.4), ridged(24, 1.8, 10, 160, 1.2)
    fine = spectral(25, 1.1, 50, 500)
    dp, _ = worley(26, 2600, 1.0, 1)
    pock = np.clip(1 - dp[..., 0] * 2.0, 0, 1) * smooth(0.4, 0.7, spectral(27, 2, 2, 30))
    h = 0.42 * (1 - cell) + 0.34 * r1 + 0.16 * r2 + 0.10 * fine - 0.30 * pock
    t = spectral(28, 2.4, 1, 20)
    c = lerpc([0.30, 0.28, 0.25], [0.47, 0.42, 0.35], t)
    c = mix(c, np.array([0.24, 0.27, 0.22]), (0.55 * smooth(0.5, 0.8, spectral(29, 2.2, 2, 50)))[..., None])
    c *= (0.62 + 0.74 * cavity(h, 9))[..., None] * (0.86 + 0.28 * fine[..., None])
    save('rock', c, h, 13.0)


def sand():
    """Rippled sea-floor sand, ~5 m tile."""
    y, x = (np.mgrid[0:N, 0:N]) / N
    w1, w2 = spectral(30, 2.8, 1, 7) - 0.5, spectral(31, 2.6, 2, 18) - 0.5
    ph = 2 * np.pi * (15 * y + 3 * x) + w1 * 17 + w2 * 6.5
    rip = 0.5 + 0.5 * np.sin(ph + 0.55 * np.sin(ph))
    rip = rip ** 0.85
    amp = 0.35 + 0.65 * spectral(32, 2.5, 1, 8)
    grain = spectral(33, 0.2, 120, 512)
    lump = spectral(34, 2.2, 2, 30)
    d, ids = worley(35, 3600, 1.0, 1)
    pick = rng(36).random(3600)[ids[..., 0] % 3600]
    shell = np.clip(1 - d[..., 0] * 5.2, 0, 1) * (pick > 0.90)
    h = 0.50 * rip * amp + 0.24 * lump + 0.05 * grain + 0.30 * shell ** 0.5
    c = lerpc([0.62, 0.54, 0.41], [0.79, 0.72, 0.58], np.clip(rip * amp * 0.7 + lump * 0.4, 0, 1))
    c *= (0.86 + 0.26 * grain[..., None])
    dark = smooth(0.62, 0.9, spectral(37, 1.0, 40, 400)) * (1 - rip * amp)
    c = mix(c, np.array([0.34, 0.29, 0.22]), (0.5 * dark)[..., None])
    tint = np.array([[0.88, 0.84, 0.78], [0.72, 0.52, 0.42], [0.55, 0.5, 0.46]])[(ids[..., 0] * 7) % 3]
    c = mix(c, tint, np.clip(shell * 3, 0, 1)[..., None])
    save('sand', c, h, 10.0)


def rubble():
    """Coral rubble, pebbles and shell hash, ~3 m tile."""
    h = np.zeros((N, N))
    c = np.ones((N, N, 3)) * np.array([0.46, 0.40, 0.31])
    g = rng(40)
    pal = np.array([[0.66, 0.60, 0.50], [0.50, 0.45, 0.38], [0.74, 0.70, 0.63], [0.42, 0.37, 0.33],
                    [0.60, 0.45, 0.39], [0.47, 0.50, 0.43], [0.72, 0.62, 0.50]])
    for layer, (cnt, amp) in enumerate([(3000, 0.35), (1100, 0.6), (330, 0.95)]):
        d, ids = worley(41 + layer, cnt, 1.0, 2)
        m = ids[..., 0].max() + 1
        rad = 0.38 + 0.22 * g.random(m)[ids[..., 0]]
        keep = g.random(m)[ids[..., 0]] > (0.05 + 0.24 * layer)
        wob = (spectral(45 + layer, 2, 6, 60) - 0.5) * 0.30
        dome = np.clip(1 - ((d[..., 0] + wob) / rad) ** 2, 0, 1) ** 0.6 * keep
        nh = dome * amp + (g.random(m)[ids[..., 0]] * 0.15 * keep)
        top = nh > h
        col = pal[g.integers(0, len(pal), m)[ids[..., 0]]] * (0.78 + 0.38 * g.random(m)[ids[..., 0]])[..., None]
        sel = (top & (dome > 0.02))[..., None]
        c = np.where(sel, col * (0.55 + 0.5 * dome[..., None]), c)
        h = np.where(top, nh, h)
    fine = spectral(48, 0.9, 40, 500)
    h = blur(h, 0.8) + 0.10 * fine
    c *= (0.82 + 0.36 * fine[..., None]) * (0.62 + 0.76 * cavity(h, 7))[..., None]
    save('rubble', c, h, 9.0)


def algae():
    """Matted turf algae and silt, ~2.5 m tile."""
    strand = np.zeros((N, N))
    for i, (ax, ay) in enumerate([(0.18, 1.3), (1.3, 0.18), (0.5, 1.0), (1.0, 0.45)]):
        s = spectral(50 + i, 0.9, 24, 420, aniso=(ax, ay))
        gate = smooth(0.42, 0.62, spectral(56 + i, 2.2, 3, 26))
        strand = np.maximum(strand, s * gate)
    clump = spectral(60, 2.0, 4, 60)
    d, _ = worley(61, 520, 1.0, 1)
    tuft = np.clip(1 - d[..., 0] * 1.35, 0, 1)
    h = 0.45 * strand + 0.34 * clump + 0.30 * tuft
    t = spectral(62, 2.3, 1, 24)
    c = lerpc([0.15, 0.20, 0.09], [0.33, 0.33, 0.15], np.clip(h * 1.05, 0, 1))
    c = mix(c, np.array([0.29, 0.20, 0.11]), (0.75 * smooth(0.52, 0.8, t))[..., None])
    c = mix(c, np.array([0.11, 0.24, 0.17]), (0.6 * smooth(0.6, 0.9, spectral(63, 2.2, 2, 30)))[..., None])
    c *= (0.52 + 0.96 * cavity(h, 6))[..., None]
    save('algae', c, h, 9.0)


def crust():
    """Encrusting coralline algae, sponge and barnacles, ~2.5 m tile."""
    wx, wy = spectral(70, 2.3, 3, 50) - 0.5, spectral(71, 2.3, 3, 50) - 0.5
    d, ids = worley(72, 70, 1.0, 2)
    d0 = warp(d[..., 0], wx * 130, wy * 130)
    e = warp(d[..., 1] - d[..., 0], wx * 130, wy * 130)
    n = N
    yy, xx = np.mgrid[0:n, 0:n]
    ii = ids[(np.round(yy + wy * 130).astype(int)) % n, (np.round(xx + wx * 130).astype(int)) % n, 0]
    pal = np.array([[0.52, 0.23, 0.31], [0.62, 0.36, 0.42], [0.42, 0.18, 0.27], [0.67, 0.36, 0.14], [0.60, 0.51, 0.36],
                    [0.38, 0.27, 0.42], [0.70, 0.62, 0.50], [0.34, 0.37, 0.22], [0.58, 0.20, 0.15]])
    g = rng(73)
    c = pal[g.integers(0, len(pal), 200)[ii]] * (0.8 + 0.4 * g.random(200)[ii])[..., None]
    knob, kid = worley(74, 1500, 1.0, 1)
    knobs = np.clip(1 - knob[..., 0] ** 2 * 2.4, 0, 1)
    poly, _ = worley(75, 9000, 0.9, 1)
    pol = np.clip(poly[..., 0] * 1.6, 0, 1)
    rim = smooth(0.0, 0.16, e)
    thick = (0.25 + 0.75 * g.random(200)[ii])
    h = rim * thick * 0.55 + 0.28 * knobs * rim + 0.08 * pol + 0.10 * spectral(76, 1.2, 20, 400)
    # barnacles: little craters
    b, bid = worley(77, 700, 1.0, 1)
    on = (g.random(800)[bid[..., 0]] > 0.80) & (spectral(78, 2.2, 2, 12) > 0.52)
    r = b[..., 0]
    cone = np.clip(1 - np.abs(r - 0.19) / 0.17, 0, 1) * on
    hole = (r < 0.12) & on
    h = np.maximum(h, cone * 1.15) - 0.45 * hole
    c = mix(c, np.array([0.74, 0.71, 0.65]), np.clip(cone * 1.6, 0, 1)[..., None])
    c = np.where(hole[..., None], np.array([0.10, 0.09, 0.09]), c)
    c *= (0.62 + 0.72 * cavity(h, 6))[..., None] * (0.86 + 0.28 * knobs[..., None])
    c = mix(c, c.mean(-1, keepdims=True) * np.array([1.02, 0.98, 0.88]), 0.42)
    c = mix(np.array([0.34, 0.31, 0.25]), c, (0.45 + 0.55 * rim)[..., None])
    c = mix(c, np.array([0.36, 0.33, 0.26]), (0.6 * smooth(0.45, 0.7, spectral(79, 2.2, 2, 30)))[..., None])
    save('crust', c, blur(h, 0.6), 9.0)


def bronze():
    """Orichalcum: hammered copper-gold with verdigris, ~3 m tile."""
    d, _ = worley(80, 420, 0.9, 1)
    ham = d[..., 0] ** 2
    big, mid = spectral(81, 2.4, 1, 12), spectral(82, 1.8, 8, 120)
    fine = spectral(83, 1.0, 60, 500)
    pat = smooth(0.50, 0.74, 0.55 * spectral(84, 2.2, 2, 60) + 0.45 * spectral(85, 1.5, 10, 200))
    pit = np.clip(1 - worley(86, 4200, 1.0, 1)[0][..., 0] * 2.6, 0, 1) * pat
    h = 0.22 * ham + 0.28 * big + 0.14 * mid + 0.24 * pat - 0.30 * pit + 0.05 * fine
    metal = lerpc([0.76, 0.47, 0.18], [0.92, 0.64, 0.30], 0.5 * big + 0.5 * mid)
    metal = mix(metal, np.array([0.42, 0.21, 0.09]), (0.55 * smooth(0.55, 0.85, spectral(87, 2.0, 3, 50)))[..., None])
    verd = lerpc([0.16, 0.38, 0.33], [0.42, 0.62, 0.52], fine * 0.6 + mid * 0.4)
    c = mix(metal, verd, pat[..., None])
    edge = np.clip(1 - np.abs(pat - 0.35) * 4, 0, 1)
    c = mix(c, np.array([0.17, 0.10, 0.06]), (0.6 * edge)[..., None])
    c *= (0.86 + 0.28 * fine[..., None])
    save('bronze', c, h, 8.0)


def wood():
    """Waterlogged ship planks, grain along U, ~3 m tile, 8 planks."""
    y, x = (np.mgrid[0:N, 0:N]) / N
    p = 8
    pid = np.floor(y * p).astype(int)
    fy = y * p - pid
    g = rng(90)
    grain = np.zeros((N, N))
    tone = np.zeros((N, N))
    src = spectral(91, 1.7, 3, 300, aniso=(9.0, 0.55))
    src2 = spectral(92, 1.2, 8, 500, aniso=(14.0, 0.8))
    for i in range(p):
        m = pid == i
        grain[m] = np.roll(0.6 * src + 0.4 * src2, int(g.integers(0, N)), 1)[m]
        tone[m] = g.random()
    gap = np.clip(1 - np.minimum(fy, 1 - fy) / 0.035, 0, 1)
    wob = spectral(93, 2.2, 1, 10, aniso=(3, 1))
    split = np.clip(1 - np.abs(grain - 0.5) * 16, 0, 1) * smooth(0.6, 0.8, spectral(94, 2.2, 2, 30, aniso=(4, 1)))
    d, _ = worley(95, 1500, 1.0, 1)
    worm = np.clip(1 - d[..., 0] * 6.0, 0, 1) * smooth(0.55, 0.75, spectral(96, 2, 2, 20))
    h = 0.35 * grain + 0.16 * wob + 0.22 * tone - 0.75 * gap - 0.45 * split - 0.4 * worm
    c = lerpc([0.17, 0.12, 0.08], [0.41, 0.31, 0.21], np.clip(grain * 0.8 + tone * 0.35, 0, 1))
    c = mix(c, np.array([0.40, 0.40, 0.35]), (0.42 * smooth(0.5, 0.85, spectral(97, 2.0, 2, 60)))[..., None])
    c *= (1 - 0.85 * np.clip(gap + 0.7 * split + worm, 0, 1))[..., None]
    c *= (0.75 + 0.5 * cavity(h, 4))[..., None]
    save('wood', c, blur(h, 0.5), 10.0)


def polyp():
    """Neutral coral skin with corallites, tinted per colony, ~0.9 m tile."""
    d, ids = worley(100, 820, 0.62, 2)
    r = d[..., 0]
    ring = np.clip(1 - np.abs(r - 0.27) / 0.16, 0, 1)
    pit = np.clip(1 - r / 0.17, 0, 1)
    ang = spectral(101, 0.9, 60, 500)
    big = spectral(102, 2.2, 2, 18)
    h = 0.62 * ring - 0.5 * pit + 0.16 * ang + 0.35 * big
    v = 0.62 + 0.30 * ring - 0.34 * pit + 0.10 * (ang - 0.5) + 0.16 * (big - 0.5)
    c = np.stack([v, v * 0.985, v * 0.96], -1)
    save('polyp', c, h, 7.0)


def skin():
    """Neutral animal hide with faint mottling and scratches, ~2 m tile."""
    m1, m2 = spectral(110, 2.0, 3, 60), spectral(111, 1.0, 60, 500)
    scr = np.zeros((N, N))
    im = Image.new('L', (N, N), 0)
    dr = ImageDraw.Draw(im)
    g = rng(112)
    for _ in range(46):
        x0, y0 = g.random(2) * N
        a = g.normal(0.1, 0.5)
        ln = 40 + 240 * g.random()
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                dr.line([x0 + ox, y0 + oy, x0 + ox + np.cos(a) * ln, y0 + oy + np.sin(a) * ln],
                        fill=int(60 + 150 * g.random()), width=int(g.integers(1, 3)))
    scr = blur(np.asarray(im) / 255.0, 0.9)
    v = 0.74 + 0.20 * (m1 - 0.5) + 0.14 * (m2 - 0.5) + 0.30 * scr
    h = 0.30 * m1 + 0.12 * m2 - 0.3 * scr
    save('skin', np.stack([v, v, v], -1), h, 5.0)


def paving():
    """Irregular worn flagstones with silt in the joints, ~7 m tile."""
    g = rng(120)
    rows = 6
    y, x = (np.mgrid[0:N, 0:N]) / N
    wx, wy = (spectral(121, 2.2, 2, 40) - 0.5) * 0.014, (spectral(122, 2.2, 2, 40) - 0.5) * 0.014
    X, Y = (x + wx) % 1, (y + wy) % 1
    ry = np.floor(Y * rows).astype(int) % rows
    fy = Y * rows - np.floor(Y * rows)
    edge = np.minimum(fy, 1 - fy) / rows
    sid = np.zeros((N, N), int)
    for r in range(rows):
        cuts = np.sort((np.arange(5) + 0.22 + 0.56 * g.random(5)) / 5)
        m = ry == r
        xx = X[m]
        k = np.searchsorted(cuts, xx) % 5
        lo, hi = cuts[(k - 1) % 5], cuts[k]
        dl, dr_ = (xx - lo) % 1, (hi - xx) % 1
        edge[m] = np.minimum(edge[m], np.minimum(dl, dr_))
        sid[m] = r * 5 + k
    lift = g.random(40)[sid]
    tilt = (g.random((40, 2))[sid] - 0.5)
    joint = 1 - smooth(0.002, 0.0125, edge)
    round_ = smooth(0.0, 0.03, edge)
    big, mid, fine = spectral(123, 2.3, 2, 14), spectral(124, 1.8, 8, 120), spectral(125, 1.0, 60, 500)
    cr = cracks(126, 26, 0.03, 10, 0.42) * (1 - joint)
    h = 0.55 * round_ * (0.72 + 0.28 * lift) + 0.18 * mid + 0.06 * fine + 0.12 * big - 0.30 * cr
    h += 0.10 * (tilt[..., 0] * (X * 5 % 1) + tilt[..., 1] * fy)
    c = lerpc([0.60, 0.56, 0.48], [0.47, 0.46, 0.42], g.random(40)[sid])
    c *= (0.80 + 0.36 * mid[..., None]) * (0.92 + 0.16 * fine[..., None])
    c = mix(c, np.array([0.30, 0.31, 0.21]), (0.42 * smooth(0.5, 0.85, spectral(127, 2.2, 2, 40)))[..., None])
    c = mix(c, np.array([0.49, 0.42, 0.32]), joint[..., None])
    c *= (1 - 0.6 * cr)[..., None] * (0.72 + 0.56 * cavity(h, 7))[..., None]
    save('paving', c, h, 9.0)


LAYERS = [stone, rock, sand, rubble, algae, crust, bronze, wood, polyp, skin, paving]


# ---------------------------------------------------------------- relief atlas
def relief():
    """Carved ornament strips. 4 rows, each 8:1. RG normal, B glow mask."""
    S = 4
    W, H = 2048 * S // 2, 256 * S // 2
    rows = []

    def canvas():
        im = Image.new('L', (W, H), 0)
        return im, ImageDraw.Draw(im)

    # 0: Greek key
    im, d = canvas()
    u = H / 16
    n = 16
    step = W / n
    lw = int(u * 1.15)
    for i in range(-1, n + 1):
        x = i * step
        pts = [(0, 13), (0, 3), (6.2, 3), (6.2, 10.2), (2.6, 10.2), (2.6, 6.4), (4.4, 6.4)]
        s = step / 8.0
        path = [(x + px * s, py * u) for px, py in pts]
        d.line(path, fill=255, width=lw, joint='curve')
        d.line([(x, 13 * u), (x + step - 0 * s, 13 * u)], fill=0, width=1)
        d.line([(x + 7.99 * s - 8 * s, 13 * u), (x, 13 * u)], fill=255, width=lw)
        d.line([(x + 6.2 * s, 3 * u), (x + 6.2 * s, 3 * u)], fill=255, width=lw)
    d.line([(0, 13 * u), (W, 13 * u)], fill=255, width=lw)
    d.rectangle([0, 0, W, u * 0.9], fill=255)
    d.rectangle([0, H - u * 0.9, W, H], fill=255)
    rows.append((np.asarray(im) / 255.0, 0.0))

    # 1: Atlantean script (arcs, rings and strokes on a common grid)
    im, d = canvas()
    g = rng(200)
    n = 13
    step = W / n
    lw = int(H * 0.055)
    for i in range(n):
        cx, cy = (i + 0.5) * step, H * 0.5
        r = H * 0.27
        kind = int(g.integers(0, 6))
        d.line([(cx, cy - r * 1.18), (cx, cy + r * 1.18)], fill=255, width=lw) if kind != 3 else None
        a0 = int(g.integers(0, 4)) * 90
        d.arc([cx - r, cy - r, cx + r, cy + r], a0, a0 + int(g.choice([180, 270, 360])), fill=255, width=lw)
        if kind in (1, 4):
            d.ellipse([cx - r * 0.3, cy - r * 0.3, cx + r * 0.3, cy + r * 0.3], outline=255, width=lw)
        if kind in (2, 5):
            d.line([(cx - r, cy), (cx + r, cy)], fill=255, width=lw)
        if kind in (0, 3):
            for sx in (-1, 1):
                d.line([(cx, cy), (cx + sx * r * 0.72, cy + r * 0.72)], fill=255, width=lw)
        if g.random() > 0.5:
            d.ellipse([cx + r * 1.12, cy - r * 1.25, cx + r * 1.12 + lw * 1.6, cy - r * 1.25 + lw * 1.6], fill=255)
    rows.append((np.asarray(im) / 255.0, 1.0))

    # 2: running wave scroll
    im, d = canvas()
    n = 12
    step = W / n
    lw = int(H * 0.085)
    for i in range(-1, n + 1):
        cx, cy = (i + 0.5) * step, H * 0.47
        t = np.linspace(0, 2.35 * 2 * np.pi, 120)
        r = H * 0.31 * (1 - t / t[-1] * 0.86)
        px = cx + np.cos(t + np.pi * 0.5) * r
        py = cy + np.sin(t + np.pi * 0.5) * r
        d.line(list(zip(px, py)), fill=255, width=lw, joint='curve')
        s = np.linspace(0, 1, 40)
        d.line(list(zip(cx + s * step, cy + H * 0.31 - H * 0.02 * np.sin(s * np.pi))), fill=255, width=lw, joint='curve')
    d.rectangle([0, 0, W, H * 0.055], fill=255)
    d.rectangle([0, H * 0.945, W, H], fill=255)
    rows.append((np.asarray(im) / 255.0, 0.0))

    # 3: egg and dart
    x = (np.arange(W) + 0.5) / W * 26
    y = (np.arange(H) + 0.5) / H
    X, Y = np.meshgrid(x, y)
    fx = X - np.floor(X) - 0.5
    egg = np.clip(1 - ((fx / 0.27) ** 2 + ((Y - 0.44) / 0.36) ** 2), 0, 1) ** 0.5
    ring = np.clip(1 - np.abs(((fx / 0.40) ** 2 + ((Y - 0.42) / 0.47) ** 2) - 1) * 4.2, 0, 1) * 0.65
    dart = np.clip(1 - (0.5 - np.abs(fx)) / (0.05 * (1.2 - Y)), 0, 1) * 0.6
    rows.append((np.maximum(np.maximum(egg, ring), dart) * (Y > 0.05) * (Y < 0.93) + (Y >= 0.95) * 0.8, 0.0))

    outs = []
    wear = spectral(210, 1.7, 3, 200)
    for i, (m, glow) in enumerate(rows):
        m = ndi.gaussian_filter(m, (2.2, 2.2), mode=('nearest', 'wrap'))
        w = np.asarray(Image.fromarray(np.roll(wear, i * 200, 0)[:256]).resize((W, H)))
        inv = -1 if glow else 1
        h = inv * m * (0.75 + 0.35 * w) + 0.14 * w
        dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 3.2
        dy = np.gradient(h, axis=0) * 2 * 3.2
        inv_l = 1 / np.sqrt(dx * dx + dy * dy + 1)
        mask = m if glow else 1 - np.clip(m * 1.2, 0, 1)
        img = np.dstack([-dx * inv_l * 0.5 + 0.5, dy * inv_l * 0.5 + 0.5, mask])
        outs.append(np.clip(img, 0, 1))
    full = Image.fromarray((np.concatenate(outs, 0) * 255 + 0.5).astype(np.uint8))
    full = full.resize((2048, 1024), Image.LANCZOS)
    full.save(f'{OUT}/relief.webp', quality=92, method=5)
    print('tex relief')


# ---------------------------------------------------------------- caustics
def caustics(size=512, frames=32, cols=8):
    """Refracts photons through a looping wave field and splats them on a plane.

    This is a small physical simulation, not a noise trick: bright lines are where
    the curved surface really focuses light.
    """
    g = rng(300)
    M = 1536
    q = (np.arange(M) + 0.5) / M
    X, Y = np.meshgrid(q, q)
    waves = []
    for _ in range(46):
        k = 2.2 + 11.5 * g.random() ** 1.35
        a = g.random() * 2 * np.pi
        kx, ky = int(round(k * np.cos(a))), int(round(k * np.sin(a)))
        kk = np.hypot(kx, ky)
        if kk < 1.5:
            continue
        w = max(1, int(round(np.sqrt(kk) * 0.95))) * (1 if g.random() > 0.12 else -1)
        waves.append((kx, ky, w, g.random() * 2 * np.pi, 0.0105 * kk ** -1.55))
    atlas = np.zeros(((frames // cols) * size, cols * size), np.float32)
    for f in range(frames):
        t = f / frames
        gx, gy = np.zeros((M, M), np.float32), np.zeros((M, M), np.float32)
        for kx, ky, w, p, amp in waves:
            s = np.cos(2 * np.pi * (kx * X + ky * Y - w * t) + p) * amp * 2 * np.pi
            gx += s * kx
            gy += s * ky
        depth = 0.62
        px = (X - gx * 0.25 * depth) % 1 * size
        py = (Y - gy * 0.25 * depth) % 1 * size
        ix, iy = np.floor(px).astype(np.int64), np.floor(py).astype(np.int64)
        fx, fy = px - ix, py - iy
        acc = np.zeros(size * size)
        for ox, oy, wt in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)), (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
            acc += np.bincount((((iy + oy) % size) * size + (ix + ox) % size).ravel(), wt.ravel(), size * size)
        img = blur(acc.reshape(size, size), 0.7) * (size * size) / (M * M)
        r, c = divmod(f, cols)
        atlas[r * size:(r + 1) * size, c * size:(c + 1) * size] = img
    # store as v = (I / 6) ^ 0.5, average intensity is 1
    out = np.clip(np.sqrt(np.clip(atlas, 0, 6) / 6), 0, 1)
    Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/caustics.webp', quality=74, method=5)
    print('tex caustics', atlas.mean(), atlas.max())


def main():
    want = sys.argv[1:]
    table = {f.__name__: f for f in LAYERS + [relief, caustics]}
    for k in want or table:
        table[k]()


if __name__ == '__main__':
    main()
