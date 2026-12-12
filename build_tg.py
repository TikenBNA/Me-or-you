import os, shutil, zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "dist")
DST = os.path.join(ROOT, "dist-tg")

if os.path.isdir(DST):
    shutil.rmtree(DST)
shutil.copytree(SRC, DST)

index = os.path.join(DST, "index.html")
html = open(index, encoding="utf-8").read()

sdk = '<script src="https://telegram.org/js/telegram-web-app.js"></script>\n<script>\n/* ========================================================================='
if "telegram-web-app.js" not in html:
    html = html.replace("<script>\n/* =========================================================================", sdk, 1)

# адрес API для серверной проверки initData (если задан при сборке)
api_url = os.environ.get("KTEM_API", "").strip()
if api_url:
    html = html.replace('window.KTEM_API = window.KTEM_API || "";', f'window.KTEM_API = "{api_url}";', 1)

# в Telegram приложение открывается сразу, без рамки телефона
if "tg-shell" not in html:
    html = html.replace("</head>", '<style id="tg-shell">html.tg .stage{display:block}</style></head>', 1)

with open(index, "w", encoding="utf-8") as f:
    f.write(html)

zip_path = os.path.join(ROOT, "k-tebe-telegram.zip")
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    for name in os.listdir(DST):
        z.write(os.path.join(DST, name), name)

print("dist-tg:", sorted(os.listdir(DST)))
print("zip:", zip_path, os.path.getsize(zip_path), "bytes")
print("sdk injected:", "telegram-web-app.js" in html)
