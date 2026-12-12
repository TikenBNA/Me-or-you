import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = r"C:\Users\User\Documents\deepseek-harness\znak"
SHOTS = os.path.join(ROOT, "shots")
OUT = os.path.join(ROOT, "k-tebe-board.png")

SEMI = r"C:\Windows\Fonts\seguisb.ttf"
REG = r"C:\Windows\Fonts\segoeui.ttf"
BOLD = r"C:\Windows\Fonts\segoeuib.ttf"

COLS = 5
SW = 248
SH = int(round(SW * 1640 / 784))
GAP = 34
MARGIN = 58
W = MARGIN * 2 + COLS * SW + (COLS - 1) * GAP
H = 1502

BG = (8, 6, 12)
INK = (247, 243, 248)
MUTED = (140, 130, 153)
ACCENT = (255, 92, 119)

img = Image.new("RGB", (W, H), BG)

yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
def glow(cx, cy, rx, ry, color, strength):
    d = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
    a = np.clip(1 - d, 0, 1) ** 2 * strength
    return a[..., None] * np.array(color, dtype=np.float32)

layer = np.array(img, dtype=np.float32)
layer += glow(W * 0.14, H * 0.06, W * 0.50, H * 0.26, ACCENT, 0.20)
layer += glow(W * 0.93, H * 0.88, W * 0.42, H * 0.26, (120, 90, 214), 0.18)
img = Image.fromarray(np.clip(layer, 0, 255).astype(np.uint8))
img = img.filter(ImageFilter.GaussianBlur(0.4))

d = ImageDraw.Draw(img)

f_mark = ImageFont.truetype(BOLD, 15)
f_word = ImageFont.truetype(SEMI, 12)
f_ver = ImageFont.truetype(REG, 10.5)
f_title = ImageFont.truetype(SEMI, 34)
f_sub = ImageFont.truetype(REG, 13.5)
f_cap_n = ImageFont.truetype(SEMI, 10)
f_cap_t = ImageFont.truetype(SEMI, 13)
f_cap_s = ImageFont.truetype(REG, 10)
f_foot = ImageFont.truetype(REG, 10.5)

def spaced(draw, xy, text, font, fill, tracking=2.2):
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=font, fill=fill)
        x += draw.textlength(ch, font=font) + tracking
    return x

x0, y0 = MARGIN, 38
d.rounded_rectangle([x0, y0, x0 + 40, y0 + 40], radius=12, fill=ACCENT)
d.text((x0 + 7, y0 + 10), "К⇄М", font=f_mark, fill=(255, 255, 255))
spaced(d, (x0 + 52, y0 + 6), "К ТЕБЕ ИЛИ КО МНЕ", f_word, INK, 2.4)
d.text((x0 + 52, y0 + 24), "МАКЕТ · V5.8 · МИНСК", font=f_ver, fill=MUTED)
right = "вход через Telegram · проверка подписи · Минск · 18+"
d.text((W - MARGIN - d.textlength(right, font=f_ver), y0 + 13), right, font=f_ver, fill=MUTED)

d.text((x0, 104), "Знакомства на один вечер", font=f_title, fill=INK)
d.text((x0, 144), "К тебе или ко мне", font=f_title, fill=ACCENT)
d.text((x0, 192), "Минск. Совпадение по настроению и границам. Вход через Telegram, без номера, проверка селфи и переписка, которая остаётся.",
       font=f_sub, fill=MUTED)

items = [
    ("01", "18+", "Только для взрослых", "01-welcome.png"),
    ("02", "Вход", "Через Telegram, без номера", "02-auth.png"),
    ("03", "Имя и возраст", "Имя из Telegram, 18+ по дате", "03-name.png"),
    ("04", "Проверка", "Селфи с жестом", "04-verify.png"),
    ("05", "Профиль вечера", "Кто вы, кого ищете, когда и где", "05-setup.png"),
    ("06", "Сегодня", "Минск, фото скрыты до мэтча", "06-feed.png"),
    ("07", "Входящие", "Предложения вечера", "07-inbox.png"),
    ("08", "Взаимно", "Главный вопрос и чат", "08-match.png"),
    ("09", "Чат", "Переписка не исчезает", "09-chat.png"),
    ("10", "Жалобы", "Переписка и блокировка в админке", "14-reports.png"),
]

grid_top = 250
row_h = SH + 72
col_x = [MARGIN + i * (SW + GAP) for i in range(COLS)]

for idx, (num, title, sub, fname) in enumerate(items):
    col = idx % COLS
    row = idx // COLS
    x = col_x[col]
    y = grid_top + row * row_h

    shot = Image.open(os.path.join(SHOTS, fname)).convert("RGB").resize((SW, SH), Image.LANCZOS)

    d.rounded_rectangle([x - 7, y - 7, x + SW + 7, y + SH + 7], radius=28,
                        fill=(17, 13, 24), outline=(46, 38, 58), width=1)

    mask = Image.new("L", (SW, SH), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, SW - 1, SH - 1], radius=22, fill=255)
    img.paste(shot, (x, y), mask)

    d.text((x, y + SH + 18), num, font=f_cap_n, fill=ACCENT)
    d.text((x + 21, y + SH + 15), title, font=f_cap_t, fill=INK)
    d.text((x, y + SH + 35), sub, font=f_cap_s, fill=MUTED)

fy = H - 40
d.line([MARGIN, fy - 20, W - MARGIN, fy - 20], fill=(40, 33, 50), width=1)
d.text((MARGIN, fy - 3), "index.html — работает в браузере, данные локальные, профили вымышлены · 18+",
       font=f_foot, fill=MUTED)
r2 = "К тебе или ко мне · макет · 2026"
d.text((W - MARGIN - d.textlength(r2, font=f_foot), fy - 3), r2, font=f_foot, fill=(105, 96, 118))

img.save(OUT, quality=95)
print("saved", OUT, img.size)








