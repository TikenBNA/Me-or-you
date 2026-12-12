import os, shutil, zipfile
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(ROOT, "dist")
os.makedirs(DIST, exist_ok=True)

BG = (10, 8, 16)
ROSE = (255, 92, 119)
FONT = r"C:\Windows\Fonts\seguisb.ttf"

# ---------- icon ----------
S = 1024
img = Image.new("RGB", (S, S), BG)
d = ImageDraw.Draw(img)
# soft radial glow
for i in range(140, 0, -1):
    a = int(26 * (1 - i / 140))
    r = int(S * 0.52 * i / 140)
    d.ellipse([S/2 - r, S/2 - r, S/2 + r, S/2 + r], fill=(BG[0] + a, BG[1] + 6, BG[2] + 14))

# rounded square
pad = int(S * 0.10)
rad = int(S * 0.22)
d.rounded_rectangle([pad, pad, S - pad, S - pad], radius=rad, fill=(19, 15, 26))
d.rounded_rectangle([pad, pad, S - pad, S - pad], radius=rad, outline=(255, 92, 119), width=6)

f = ImageFont.truetype(FONT, 250)
def draw_letter(ch, cx):
    bb = d.textbbox((0, 0), ch, font=f)
    w, h = bb[2] - bb[0], bb[3] - bb[1]
    d.text((cx - w / 2 - bb[0], (S - h) / 2 - bb[1] - 12), ch, font=f, fill=(247, 243, 248))

draw_letter("К", S * 0.32)
draw_letter("М", S * 0.68)

# двойная стрелка между буквами
ax1, ax2 = S * 0.445, S * 0.555
ay = S * 0.50
w = 12
d.line([ax1, ay - 34, ax2 - 10, ay - 34], fill=ROSE, width=w)
d.line([ax2, ay + 34, ax1 + 10, ay + 34], fill=ROSE, width=w)
d.line([ax2 - 26, ay - 60, ax2 - 4, ay - 34], fill=ROSE, width=w)
d.line([ax2 - 26, ay - 8, ax2 - 4, ay - 34], fill=ROSE, width=w)
d.line([ax1 + 26, ay + 8, ax1 + 4, ay + 34], fill=ROSE, width=w)
d.line([ax1 + 26, ay + 60, ax1 + 4, ay + 34], fill=ROSE, width=w)

d.ellipse([S/2 - 34, S - pad - 86, S/2 + 34, S - pad - 18], fill=ROSE)

img.save(os.path.join(DIST, "icon-1024.png"))
for size, name in [(512, "icon-512.png"), (192, "icon-192.png"), (180, "apple-touch-icon.png")]:
    img.resize((size, size), Image.LANCZOS).save(os.path.join(DIST, name))

# maskable: same art with safe zone padding
mask = Image.new("RGB", (S, S), (19, 15, 26))
inner = img.resize((int(S * 0.72), int(S * 0.72)), Image.LANCZOS)
mask.paste(inner, ((S - inner.width) // 2, (S - inner.height) // 2))
mask.resize((512, 512), Image.LANCZOS).save(os.path.join(DIST, "icon-maskable-512.png"))

# ---------- manifest ----------
manifest = """{
  "name": "К тебе или ко мне",
  "short_name": "К⇄М",
  "description": "Знакомства на один вечер: совпадение по настроению и границам.",
  "lang": "ru",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "orientation": "portrait",
  "background_color": "#0A0810",
  "theme_color": "#0A0810",
  "icons": [
    { "src": "icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
"""
with open(os.path.join(DIST, "manifest.webmanifest"), "w", encoding="utf-8") as f:
    f.write(manifest)

# ---------- copy app ----------
src = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
pwa = """<meta name="theme-color" content="#0A0810"/>
<link rel="manifest" href="manifest.webmanifest"/>
<link rel="apple-touch-icon" href="apple-touch-icon.png"/>
<meta name="apple-mobile-web-app-capable" content="yes"/>
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"/>
<meta name="apple-mobile-web-app-title" content="К⇄М"/>
</head>"""
if 'rel="manifest"' not in src:
    src = src.replace("</head>", pwa, 1)

# адрес API (воркер) — подставляется при сборке, если задан
api_url = os.environ.get("KTEM_API", "").strip()
if api_url:
    src = src.replace('window.KTEM_API = window.KTEM_API || "";', f'window.KTEM_API = "{api_url}";', 1)

with open(os.path.join(DIST, "index.html"), "w", encoding="utf-8") as f:
    f.write(src)

# ---------- zip ----------
zip_path = os.path.join(ROOT, "k-tebe-web.zip")
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    for name in os.listdir(DIST):
        z.write(os.path.join(DIST, name), name)

print("dist:", sorted(os.listdir(DIST)))
print("zip:", zip_path, os.path.getsize(zip_path), "bytes")
