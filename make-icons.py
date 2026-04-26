#!/usr/bin/env python3
"""Generate moon-glyph PWA icons."""
from PIL import Image, ImageDraw, ImageFilter
import os

OUT = os.path.join(os.path.dirname(__file__), "icons")
os.makedirs(OUT, exist_ok=True)

# Colors
BG = (10, 10, 12, 255)        # matches app background #0a0a0c
MOON = (235, 238, 245, 255)   # slightly cool off-white
GLOW = (150, 180, 220)        # lunar blue glow

def make_icon(size: int, padded: bool = False, maskable: bool = False) -> Image.Image:
    # For maskable, keep safe zone: content within 80% of canvas
    scale = 4  # supersample for smooth edges
    W = size * scale
    img = Image.new("RGBA", (W, W), BG)
    draw = ImageDraw.Draw(img)

    # Subtle radial glow behind moon
    glow = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    cx, cy = W // 2, W // 2
    glow_r = int(W * 0.40)
    for i in range(20, 0, -1):
        a = int(8 * (i / 20))
        r = int(glow_r * (1 + (20 - i) * 0.04))
        gd.ellipse([cx - r, cy - r, cx + r, cy + r],
                   fill=(GLOW[0], GLOW[1], GLOW[2], a))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=W * 0.04))
    img = Image.alpha_composite(img, glow)
    draw = ImageDraw.Draw(img)

    # Moon: full bright disc with an offset dark disc cutting out the crescent
    content_scale = 0.62 if maskable else 0.78
    moon_r = int(W * content_scale / 2)
    mx, my = cx, cy

    # Full moon
    draw.ellipse([mx - moon_r, my - moon_r, mx + moon_r, my + moon_r], fill=MOON)

    # Shadow disc offset to the right to form a crescent facing left
    shadow_offset = int(moon_r * 0.35)
    sx = mx + shadow_offset
    sy = my - int(moon_r * 0.05)
    draw.ellipse([sx - moon_r, sy - moon_r, sx + moon_r, sy + moon_r], fill=BG)

    # Downsample
    out = img.resize((size, size), Image.LANCZOS)
    return out

# Sizes we actually need:
# - 180x180: apple-touch-icon (iPhone home screen)
# - 192x192 + 512x512: Android / generic PWA manifest
# - 512x512 maskable: Android maskable variant
# - 32x32, 16x16: favicons

for s in (180, 192, 512):
    make_icon(s).save(os.path.join(OUT, f"icon-{s}.png"))

make_icon(512, maskable=True).save(os.path.join(OUT, "icon-512-maskable.png"))
make_icon(32).save(os.path.join(OUT, "favicon-32.png"))
make_icon(16).save(os.path.join(OUT, "favicon-16.png"))

# iOS splash: a simple centered moon on dark background for common device size
splash = Image.new("RGBA", (1170, 2532), BG)  # iPhone 12/13/14 Pro
icon = make_icon(440)
splash.paste(icon, ((1170 - 440) // 2, (2532 - 440) // 2), icon)
splash.convert("RGB").save(os.path.join(OUT, "splash-1170x2532.png"))

print("Wrote icons to", OUT)
