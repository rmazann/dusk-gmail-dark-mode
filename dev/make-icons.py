"""Renders the Dusk icons as PNGs, no dependencies.

iOS-style app icon, deliberately plain: a dark graphite glass squircle with an
eclipse. A pearly light sphere is covered by a glossy dark sphere, leaving a
lit crescent: light giving way to dark.

Usage: python3 dev/make-icons.py extension/icons [extra sizes...]
"""
import math
import os
import struct
import sys
import zlib

SS = 4  # supersampling factor per axis

# Design space is 128 x 128.
LIGHT_C, LIGHT_R = (62.0, 66.0), 36.0   # light sphere
DARK_C, DARK_R = (78.0, 53.0), 32.0     # dark sphere in front of it

TILE_TOP = (52, 53, 60)
TILE_BOTTOM = (11, 11, 14)
PEARL_LIT = (252, 252, 255)
PEARL_SHADE = (188, 192, 206)
DARK_LIT = (62, 63, 72)
DARK_BASE = (14, 14, 18)
GLOW = (200, 210, 240)


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else hi if v > hi else v


def smooth(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0))
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = clamp(t)
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def squircle(x, y):
    """iOS-like superellipse; returns <= 1 inside."""
    u = abs(x - 64) / 61.5
    v = abs(y - 64) / 61.5
    return u ** 4.6 + v ** 4.6


def sphere(x, y, c, r, lx=-0.55, ly=-0.65):
    """Normal-based shading terms for a sphere: (diffuse, specular)."""
    nx, ny = (x - c[0]) / r, (y - c[1]) / r
    nz = math.sqrt(max(0.0, 1 - nx * nx - ny * ny))
    lz = math.sqrt(max(0.0, 1 - lx * lx - ly * ly))
    diff = clamp(nx * lx + ny * ly + nz * lz)
    spec = clamp(2 * diff * nz - lz) ** 30
    return diff, spec


def sample(x, y, detail):
    """Color (r, g, b) at (x, y) in design space, or None outside the tile."""
    s = squircle(x, y)
    if s > 1:
        return None

    col = mix(TILE_TOP, TILE_BOTTOM, smooth(0, 128, y))
    d_light = math.hypot(x - LIGHT_C[0], y - LIGHT_C[1]) - LIGHT_R
    d_dark = math.hypot(x - DARK_C[0], y - DARK_C[1]) - DARK_R
    crescent = max(d_light, -d_dark)

    if d_dark <= 0:
        # Glossy dark sphere: faint top-left sheen, thin cool rim light.
        diff, spec = sphere(x, y, DARK_C, DARK_R)
        col = mix(DARK_BASE, DARK_LIT, 0.45 * diff ** 3)
        col = mix(col, (255, 255, 255), 0.05 * spec ** 0.2)
        col = mix(col, GLOW, 0.45 * (1 - smooth(0, 1.8, -d_dark)) * smooth(-LIGHT_R, 0, -d_light + 4))
        col = mix(col, (90, 92, 104), 0.5 * smooth(-1.2, 0, d_dark))  # anti-aliased edge
    elif d_light <= 0:
        # Lit crescent of the pearl sphere, shaded where the dark sphere covers it.
        diff, spec = sphere(x, y, LIGHT_C, LIGHT_R)
        col = mix(PEARL_SHADE, PEARL_LIT, 0.35 + 0.8 * diff)
        col = mix(col, (255, 255, 255), 0.35 * spec)
        col = mix(col, (40, 42, 52), 0.55 * (1 - smooth(0, 6, d_dark)))  # contact shadow
        col = mix(col, (70, 72, 84), 0.5 * smooth(-1.2, 0, d_light))    # anti-aliased edge
    else:
        # Sky: soft shadow below the eclipse and a cool glow around the crescent.
        body = min(d_light, d_dark)
        sh = min(math.hypot(x - LIGHT_C[0] - 1, y - LIGHT_C[1] - 6) - LIGHT_R,
                 math.hypot(x - DARK_C[0] - 1, y - DARK_C[1] - 6) - DARK_R)
        col = mix(col, (0, 0, 0), 0.5 * (1 - smooth(-3, 10, sh)))
        col = mix(col, GLOW, 0.32 * math.exp(-max(crescent, 0) / 9) * (1 - smooth(-2, 6, -d_dark + 0) * 0))
        _ = body

    # Glass tile: top sheen, bright upper rim, darker lower rim, fine edge line.
    col = mix(col, (255, 255, 255), 0.06 * (1 - smooth(0, 56, y)))
    rim = smooth(0.82, 0.98, s)
    if y < 64:
        col = mix(col, (255, 255, 255), rim * 0.30 * (1 - y / 80))
    else:
        col = mix(col, (0, 0, 0), rim * 0.45 * ((y - 64) / 64))
    edge = smooth(0.92, 1.0, s) * (1 - smooth(0.99, 1.0, s))
    col = mix(col, (255, 255, 255), 0.12 * edge)
    return col


def render(size):
    detail = size >= 32
    rows = []
    step = 128.0 / (size * SS)
    n = SS * SS
    for py in range(size):
        row = bytearray([0])  # filter byte
        for px in range(size):
            r = g = b = 0.0
            a = 0
            for sy in range(SS):
                for sx in range(SS):
                    c = sample((px * SS + sx + 0.5) * step, (py * SS + sy + 0.5) * step, detail)
                    if c:
                        r += c[0]; g += c[1]; b += c[2]; a += 1
            if a:
                row += bytes((round(r / a), round(g / a), round(b / a), round(255 * a / n)))
            else:
                row += bytes((0, 0, 0, 0))
        rows.append(bytes(row))
    return b"".join(rows)


def write_png(path, size):
    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(render(size), 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "icons"
    sizes = [int(s) for s in sys.argv[2:]] or [16, 32, 48, 128]
    os.makedirs(out, exist_ok=True)
    for s in sizes:
        write_png(os.path.join(out, f"icon{s}.png"), s)
        print("wrote", os.path.join(out, f"icon{s}.png"))
