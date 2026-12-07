"""Builds the Codexus Scan app icon as a vector (SVG) from the approved 256 px design.

Every measurement below comes from the design file (assets/brand/app-icon/codexus-scan-icon-design-256.png)
on a 256 unit grid, so the icon renders sharply at any size.

Outputs (assets/brand/app-icon):
  codexus-scan-icon.svg          full icon: squircle, gradient, artwork, badge
  codexus-scan-artwork.svg       artwork only on a transparent square (adaptive icon foreground)
  codexus-scan-background.svg    gradient only, full square (adaptive icon background)
  codexus-scan-fullbleed.svg     gradient full square with artwork (iOS and maskable web icon)
"""
import base64, math, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets/brand/app-icon')
MARK = os.path.join(ROOT, 'assets/brand/codexus-mark.png')

N = 2.45          # squircle exponent fitted to the design
TOP_LEFT = '#49F0C6'
BOTTOM_RIGHT = '#008676'

def squircle_path(cx=128, cy=128, r=128, n=N, steps=720):
    pts = []
    for i in range(steps):
        t = 2 * math.pi * i / steps
        c, s = math.cos(t), math.sin(t)
        x = cx + r * math.copysign(abs(c) ** (2 / n), c)
        y = cy + r * math.copysign(abs(s) ** (2 / n), s)
        pts.append(f'{x:.3f},{y:.3f}')
    return 'M' + ' L'.join(pts) + ' Z'

def mark_href():
    with open(MARK, 'rb') as f:
        return 'data:image/png;base64,' + base64.b64encode(f.read()).decode()

def defs():
    return f'''<defs>
    <linearGradient id="bg" x1="0" y1="0" x2="256" y2="256" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="{TOP_LEFT}"/>
      <stop offset="1" stop-color="{BOTTOM_RIGHT}"/>
    </linearGradient>
    <filter id="docShadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="1.6" stdDeviation="2.2" flood-color="#00433a" flood-opacity="0.28"/>
    </filter>
    <filter id="frameShadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="3.75" stdDeviation="2.5" flood-color="#00433a" flood-opacity="0.3"/>
    </filter>
  </defs>'''

def artwork():
    w = 'stroke="#FFFFFF" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" fill="none" filter="url(#frameShadow)"'
    g = 'stroke="#C9CECD" stroke-width="6" stroke-linecap="round"'
    return f'''<g {w}>
      <path d="M82.5 70.25 V51.5 a9 9 0 0 1 9 -9 H110.25"/>
      <path d="M179.75 42.5 H198.5 a9 9 0 0 1 9 9 V70.25"/>
      <path d="M207.5 149.75 V168.5 a9 9 0 0 1 -9 9 H179.75"/>
    </g>
    <rect x="105" y="62.4" width="80" height="95" rx="4" fill="#F6FCFB" filter="url(#docShadow)"/>
    <g {g}>
      <line x1="118" y1="79.5" x2="172" y2="79.5"/>
      <line x1="118" y1="94.5" x2="172" y2="94.5"/>
      <line x1="118" y1="124.5" x2="160" y2="124.5"/>
      <line x1="118" y1="139.5" x2="150" y2="139.5"/>
    </g>
    <line x1="92.5" y1="109" x2="196.5" y2="109" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/>
    <circle cx="52.75" cy="203.25" r="33.25" fill="#FFFFFF"/>
    <image href="{mark_href()}" x="29.75" y="179.85" width="46.45" height="46.45" preserveAspectRatio="xMidYMid meet"/>'''

def svg(body, size=256):
    return f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="{size}" height="{size}" viewBox="0 0 256 256">\n  {defs()}\n  {body}\n</svg>\n'

os.makedirs(OUT, exist_ok=True)
files = {
    'codexus-scan-icon.svg': svg(f'<path d="{squircle_path()}" fill="url(#bg)"/>\n    {artwork()}'),
    'codexus-scan-artwork.svg': svg(artwork()),
    'codexus-scan-background.svg': svg('<rect width="256" height="256" fill="url(#bg)"/>'),
    'codexus-scan-fullbleed.svg': svg(f'<rect width="256" height="256" fill="url(#bg)"/>\n    {artwork()}'),
}
for name, content in files.items():
    with open(os.path.join(OUT, name), 'w') as f:
        f.write(content)
print('Wrote', ', '.join(files))
