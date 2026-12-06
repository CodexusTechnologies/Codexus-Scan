"""Generates every platform icon and splash screen from the Codexus Technologies logo mark.
Run: python3 scripts/generate-icons.py"""
import glob, os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(ROOT, 'assets/brand')
mark = Image.open(os.path.join(B, 'codexus-mark.png')).convert('RGBA')
icon = Image.open(os.path.join(B, 'app-icon-1024.png')).convert('RGBA')
square = Image.open(os.path.join(B, 'app-icon-1024-square.png')).convert('RGB')
NAVY = (2, 1, 129)

def sized(img, s): return img.resize((s, s), Image.LANCZOS)

def circle(s):
    c = Image.new('RGBA', (s, s), (0, 0, 0, 0)); m = Image.new('L', (s, s), 0)
    ImageDraw.Draw(m).ellipse((0, 0, s - 1, s - 1), fill=255)
    bg = Image.new('RGBA', (s, s), (255, 255, 255, 255)); c.paste(bg, (0, 0), m)
    k = int(s * 0.66); c.alpha_composite(sized(mark, k), ((s - k) // 2, (s - k) // 2)); return c

def splash(w, h):
    c = Image.new('RGB', (w, h), (255, 255, 255))
    k = int(min(w, h) * 0.26)
    c.paste(sized(mark, k), ((w - k) // 2, int(h / 2 - k * 0.7)), sized(mark, k))
    d = ImageDraw.Draw(c)
    try: f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', int(k * 0.2))
    except OSError: f = ImageFont.load_default()
    t = 'Codexus Scan'; tw = d.textlength(t, font=f)
    d.text(((w - tw) / 2, h / 2 + k * 0.45), t, font=f, fill=NAVY)
    return c

# Android
res = os.path.join(ROOT, 'android/app/src/main/res')
if os.path.isdir(res):
    for name, s in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
        d = os.path.join(res, f'mipmap-{name}')
        sized(icon, s).save(os.path.join(d, 'ic_launcher.png'))
        circle(s).save(os.path.join(d, 'ic_launcher_round.png'))
        fs = int(s * 108 / 48); fg = Image.new('RGBA', (fs, fs), (0, 0, 0, 0)); k = int(fs * 0.5)
        fg.alpha_composite(sized(mark, k), ((fs - k) // 2, (fs - k) // 2)); fg.save(os.path.join(d, 'ic_launcher_foreground.png'))
    for p in glob.glob(os.path.join(res, 'drawable*/splash.png')):
        w, h = Image.open(p).size; splash(w, h).save(p)

# iOS
ios = os.path.join(ROOT, 'ios/App/App/Assets.xcassets')
if os.path.isdir(ios):
    square.save(os.path.join(ios, 'AppIcon.appiconset/AppIcon-512@2x.png'))
    for p in glob.glob(os.path.join(ios, 'Splash.imageset/*.png')):
        splash(2732, 2732).save(p)

# Desktop (Electron) and web
build = os.path.join(ROOT, 'desktop/build'); os.makedirs(build, exist_ok=True)
icon.save(os.path.join(build, 'icon.png'))
icon.save(os.path.join(build, 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
icon.save(os.path.join(build, 'icon.icns'))

# HarmonyOS
hm = os.path.join(ROOT, 'harmonyos/AppScope/resources/base/media')
if os.path.isdir(hm):
    sized(icon, 512).save(os.path.join(hm, 'app_icon.png'))
    em = os.path.join(ROOT, 'harmonyos/entry/src/main/resources/base/media')
    os.makedirs(em, exist_ok=True)
    sized(icon, 512).save(os.path.join(em, 'icon.png'))
    fg = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0)); fg.alpha_composite(sized(mark, 560), (232, 232)); fg.save(os.path.join(em, 'foreground.png'))
    Image.new('RGBA', (1024, 1024), (255, 255, 255, 255)).save(os.path.join(em, 'background.png'))
    splash(1080, 1080).save(os.path.join(em, 'startIcon.png'))
print('Icons and splash screens generated')
