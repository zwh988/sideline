# Writes the app icons from the artist's square source image (the penguin peeking past a pawn).
# Run: python scripts/make-icons.py <source image>   (needs Pillow)
# - icon-192.png, icon-512.png, favicon-32.png: rounded corners, transparent outside ("any")
# - icon-maskable-512.png, apple-touch-icon.png (180): full-bleed square, the OS crops it
import sys
from pathlib import Path
from PIL import Image, ImageDraw

out = Path(__file__).resolve().parent.parent / 'public' / 'icons'
out.mkdir(parents=True, exist_ok=True)
src = Image.open(sys.argv[1]).convert('RGB')
w, h = src.size
side = min(w, h)
src = src.crop(((w - side) // 2, (h - side) // 2, (w - side) // 2 + side, (h - side) // 2 + side))


def square(size):
    return src.resize((size, size), Image.LANCZOS)


def rounded(size):
    big = size * 4  # draw the mask large, then shrink, for smooth corners
    mask = Image.new('L', (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, big - 1, big - 1), radius=int(big * 0.22), fill=255)
    img = square(size).convert('RGBA')
    img.putalpha(mask.resize((size, size), Image.LANCZOS))
    return img


rounded(512).save(out / 'icon-512.png', optimize=True)
rounded(192).save(out / 'icon-192.png', optimize=True)
rounded(32).save(out / 'favicon-32.png', optimize=True)
square(512).save(out / 'icon-maskable-512.png', optimize=True)
square(180).save(out / 'apple-touch-icon.png', optimize=True)
print('icons written to', out)
