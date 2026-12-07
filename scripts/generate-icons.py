"""Generates every platform icon and splash screen from the Codexus Scan app icon masters.

Masters (assets/brand/app-icon, rendered from the SVG files made by build-app-icon.py):
  codexus-scan-icon-1024.png        squircle icon with transparent corners
  codexus-scan-fullbleed-1024.png   opaque full square (iOS shapes it itself)
  codexus-scan-artwork-1024.png     artwork only, transparent (adaptive foreground)
  codexus-scan-background-1024.png  gradient only (adaptive background)

Run: python3 scripts/generate-icons.py
"""
import glob, os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = os.path.join(ROOT, 'assets/brand/app-icon')
NAVY = (2, 1, 129)

icon = Image.open(os.path.join(A, 'codexus-scan-icon-1024.png')).convert('RGBA')
full = Image.open(os.path.join(A, 'codexus-scan-fullbleed-1024.png')).convert('RGB')
art = Image.open(os.path.join(A, 'codexus-scan-artwork-1024.png')).convert('RGBA')
bg = Image.open(os.path.join(A, 'codexus-scan-background-1024.png')).convert('RGB')


def sized(img, s):
    return img.resize((s, s), Image.LANCZOS)


def scaled_art(canvas, scale, base=None):
    """Artwork (256 unit grid) scaled by `scale` of the canvas, centred, on an optional base."""
    out = (base.convert('RGBA').resize((canvas, canvas), Image.LANCZOS) if base is not None
           else Image.new('RGBA', (canvas, canvas), (0, 0, 0, 0)))
    k = max(1, round(canvas * scale))
    out.alpha_composite(sized(art, k), ((canvas - k) // 2, (canvas - k) // 2))
    return out


def circle(s, scale=0.88):
    """Round launcher icon: gradient circle with the artwork scaled so the badge stays inside."""
    base = scaled_art(s * 4, scale, base=bg)
    m = Image.new('L', (s * 4, s * 4), 0)
    ImageDraw.Draw(m).ellipse((0, 0, s * 4 - 1, s * 4 - 1), fill=255)
    out = Image.new('RGBA', (s * 4, s * 4), (0, 0, 0, 0))
    out.paste(base, (0, 0), m)
    return out.resize((s, s), Image.LANCZOS)


def mac_icon(s=1024):
    """macOS style: the squircle on a 1024 canvas with standard margins and a soft shadow."""
    canvas = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    k = int(s * 0.805)
    ic = sized(icon, k)
    shadow = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    sh = Image.new('RGBA', (k, k), (0, 0, 0, 90))
    shadow.paste(sh, ((s - k) // 2, (s - k) // 2 + int(s * 0.012)), ic.split()[3])
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(s * 0.012)))
    canvas.alpha_composite(ic, ((s - k) // 2, (s - k) // 2))
    return canvas


def monochrome(canvas, scale):
    """Single colour version for Android 13 themed icons: the page keeps its text lines as
    cut outs and the badge keeps the Codexus mark instead of becoming a plain disc."""
    a = scaled_art(canvas * 2, scale)
    px = a.load()
    W = a.size[0]
    out = Image.new('L', a.size, 0)
    o = out.load()
    # badge circle in the scaled artwork (256 unit grid: centre 52.75, 203.25, radius 33.25)
    k = W * scale / 256
    off = (W - W * scale) / 2
    bx, by, br = off + 52.75 * k, off + 203.25 * k, 33.25 * k
    for y in range(W):
        for x in range(W):
            r, g, b, al = px[x, y]
            if al < 8:
                continue
            in_badge = (x - bx) ** 2 + (y - by) ** 2 <= (br + 4 * k) ** 2
            if in_badge:
                # keep only the strongly coloured mark (navy and cyan), drop the white disc
                if al > 128 and (max(r, g, b) - min(r, g, b) > 90 or max(r, g, b) < 150):
                    o[x, y] = 255
                continue
            if abs(r - 201) < 30 and abs(g - 206) < 30 and abs(b - 205) < 30 and max(r, g, b) < 230:
                continue  # grey text lines become cut outs
            o[x, y] = al
    white = Image.new('RGBA', a.size, (255, 255, 255, 0))
    white.putalpha(out)
    return white.resize((canvas, canvas), Image.LANCZOS)


def splash(w, h):
    c = Image.new('RGB', (w, h), (255, 255, 255))
    k = int(min(w, h) * 0.3)
    ic = sized(icon, k)
    c.paste(ic, ((w - k) // 2, int(h / 2 - k * 0.72)), ic)
    d = ImageDraw.Draw(c)
    try:
        f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', int(k * 0.17))
    except OSError:
        f = ImageFont.load_default()
    t = 'Codexus Scan'
    tw = d.textlength(t, font=f)
    d.text(((w - tw) / 2, h / 2 + k * 0.38), t, font=f, fill=NAVY)
    return c


# The badge sits near a corner, so for circular launcher masks the artwork is scaled until
# the whole badge stays inside the visible area (Android 72 of 108 dp, web maskable 80 %).
ADAPTIVE_SCALE = 0.61
MASKABLE_SCALE = 0.73

# Android
res = os.path.join(ROOT, 'android/app/src/main/res')
if os.path.isdir(res):
    for name, s in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
        d = os.path.join(res, f'mipmap-{name}')
        os.makedirs(d, exist_ok=True)
        sized(icon, s).save(os.path.join(d, 'ic_launcher.png'))
        circle(s).save(os.path.join(d, 'ic_launcher_round.png'))
        fs = int(s * 108 / 48)
        scaled_art(fs, ADAPTIVE_SCALE).save(os.path.join(d, 'ic_launcher_foreground.png'))
        sized(bg, fs).save(os.path.join(d, 'ic_launcher_background.png'))
        monochrome(fs, ADAPTIVE_SCALE).save(os.path.join(d, 'ic_launcher_monochrome.png'))
    xml = ('<?xml version="1.0" encoding="utf-8"?>\n'
           '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
           '    <background android:drawable="@mipmap/ic_launcher_background"/>\n'
           '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
           '    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>\n'
           '</adaptive-icon>\n')
    any_dir = os.path.join(res, 'mipmap-anydpi-v26')
    os.makedirs(any_dir, exist_ok=True)
    for f in ('ic_launcher.xml', 'ic_launcher_round.xml'):
        with open(os.path.join(any_dir, f), 'w') as fh:
            fh.write(xml)
    for p in glob.glob(os.path.join(res, 'drawable*/splash.png')):
        w, h = Image.open(p).size
        splash(w, h).save(p)

# iOS and iPadOS (opaque, iOS applies its own rounded shape)
ios = os.path.join(ROOT, 'ios/App/App/Assets.xcassets')
if os.path.isdir(ios):
    full.save(os.path.join(ios, 'AppIcon.appiconset/AppIcon-512@2x.png'))
    for p in glob.glob(os.path.join(ios, 'Splash.imageset/*.png')):
        splash(2732, 2732).save(p)

# Windows, macOS and Linux
build = os.path.join(ROOT, 'desktop/build')
os.makedirs(build, exist_ok=True)
icon.save(os.path.join(build, 'icon.png'))
icon.save(os.path.join(build, 'icon.ico'), sizes=[(16, 16), (20, 20), (24, 24), (32, 32), (40, 40), (48, 48), (64, 64), (128, 128), (256, 256)])
mac_icon().save(os.path.join(build, 'icon.icns'))

# Web app, favicon and the app header
pub = os.path.join(ROOT, 'src/public/icons')
os.makedirs(pub, exist_ok=True)
for s in (32, 180, 192, 512):
    sized(icon, s).save(os.path.join(pub, f'icon-{s}.png'))
scaled_art(512, MASKABLE_SCALE, base=bg).convert('RGB').save(os.path.join(pub, 'icon-maskable-512.png'))
sized(icon, 256).save(os.path.join(ROOT, 'src/assets/app-icon.png'))

# HarmonyOS (layered icon: foreground and background, plus the app scope icon)
hm = os.path.join(ROOT, 'harmonyos/AppScope/resources/base/media')
if os.path.isdir(hm):
    sized(icon, 512).save(os.path.join(hm, 'app_icon.png'))
    em = os.path.join(ROOT, 'harmonyos/entry/src/main/resources/base/media')
    os.makedirs(em, exist_ok=True)
    sized(icon, 512).save(os.path.join(em, 'icon.png'))
    scaled_art(1024, ADAPTIVE_SCALE).save(os.path.join(em, 'foreground.png'))
    bg.save(os.path.join(em, 'background.png'))
    sized(icon, 256).save(os.path.join(em, 'startIcon.png'))

# README and store listing previews
sized(icon, 512).save(os.path.join(A, 'codexus-scan-icon-512.png'))
print('Icons and splash screens generated')
