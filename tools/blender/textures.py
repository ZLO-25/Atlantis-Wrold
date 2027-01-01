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
    nm = height_to_normal(h, strength) * (1, -1)            # v runs down the image, unlike the relief strip
    img = np.dstack([nm * 0.5 + 0.5, norm01(h, 0.1, 99.9)])
    Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{name}_n.webp', quality=q + 2, method=5)
    print('tex', name)


# ---------------------------------------------------------------- layers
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


LAYERS = [bronze, polyp, skin]                             # everything else is scanned, see scans.py


def main():
    want = sys.argv[1:]
    table = {f.__name__: f for f in LAYERS + [relief, caustics]}
    for k in want or table:
        table[k]()


if __name__ == '__main__':
    main()
