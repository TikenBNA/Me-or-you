from PIL import Image, ImageDraw, ImageFont
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "assets")
os.makedirs(OUT, exist_ok=True)

BG = (10, 8, 16)
PANEL = (19, 15, 26)
ROSE = (255, 92, 119)
INK = (247, 243, 248)
MUTED = (166, 157, 180)

F_BOLD = r"C:\Windows\Fonts\seguisb.ttf"
F_REG = r"C:\Windows\Fonts\segoeui.ttf"


def font(path, size):
    return ImageFont.truetype(path, size)


def glow(img, cx, cy, r, color, steps=90):
    d = ImageDraw.Draw(img, "RGBA")
    for i in range(steps, 0, -1):
        k = i / steps
        rad = int(r * k)
        a = int(26 * (1 - k) ** 2)
        d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=color + (a,))


def logo_mark(d, cx, cy, size):
    """Круглый знак К⇄М: буквы и нарисованная двойная стрелка (шрифт не умеет ⇄)."""
    r = size // 2
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(28, 20, 34), outline=ROSE, width=max(3, size // 40))
    f = font(F_BOLD, int(size * 0.30))
    for ch, dx in (("К", -0.26), ("М", 0.26)):
        bb = d.textbbox((0, 0), ch, font=f)
        d.text((cx + dx * size - (bb[2] - bb[0]) / 2 - bb[0],
                cy - (bb[3] - bb[1]) / 2 - bb[1]), ch, font=f, fill=INK)
    # стрелки
    w = max(2, size // 55)
    ax1, ax2 = cx - size * 0.075, cx + size * 0.075
    ay = cy
    d.line([ax1, ay - size * 0.045, ax2 - w, ay - size * 0.045], fill=ROSE, width=w)
    d.line([ax2, ay + size * 0.045, ax1 + w, ay + size * 0.045], fill=ROSE, width=w)
    d.line([ax2 - size * 0.028, ay - size * 0.08, ax2 - w, ay - size * 0.045], fill=ROSE, width=w)
    d.line([ax2 - size * 0.028, ay - size * 0.01, ax2 - w, ay - size * 0.045], fill=ROSE, width=w)
    d.line([ax1 + size * 0.028, ay + size * 0.01, ax1 + w, ay + size * 0.045], fill=ROSE, width=w)
    d.line([ax1 + size * 0.028, ay + size * 0.08, ax1 + w, ay + size * 0.045], fill=ROSE, width=w)


# ---------- обложка 640×360 ----------
W, H = 640, 360
img = Image.new("RGB", (W, H), BG)
glow(img, W - 90, 90, 300, (255, 92, 119))
glow(img, W - 40, H - 40, 220, (120, 60, 90))
d = ImageDraw.Draw(img)

# рамка-карточка
d.rounded_rectangle([16, 16, W - 16, H - 16], radius=26, outline=(255, 92, 119), width=2)
d.rounded_rectangle([16, 16, W - 16, H - 16], radius=26, fill=(17, 13, 23))

# бейдж
badge = font(F_BOLD, 15)
label = "18+  ·  ВХОД ЧЕРЕЗ TELEGRAM"
bb = d.textbbox((0, 0), label, font=badge)
d.rounded_rectangle([44, 44, 44 + (bb[2] - bb[0]) + 26, 44 + 30], radius=15, fill=(38, 20, 30), outline=(255, 92, 119))
d.text((57, 51), label, font=badge, fill=(255, 176, 190))

# заголовок
f1 = font(F_BOLD, 46)
d.text((44, 96), "К тебе", font=f1, fill=INK)
d.text((44, 148), "или ко мне", font=f1, fill=ROSE)

# подзаголовок
f2 = font(F_REG, 19)
d.text((44, 214), "Знакомства на один вечер", font=f2, fill=MUTED)
d.text((44, 240), "Минск · совпадение по настроению", font=f2, fill=MUTED)

# нижняя строка
f3 = font(F_BOLD, 14)
d.text((44, 300), "Взаимный мэтч · фото после мэтча · чат не исчезает", font=f3, fill=(140, 130, 155))

logo_mark(d, W - 120, H // 2, 132)
img.save(os.path.join(OUT, "bot-cover-640x360.png"))

# ---------- аватар бота 640×640 ----------
S = 640
av = Image.new("RGB", (S, S), BG)
glow(av, S // 2, S // 2 - 30, 300, (255, 92, 119))
d2 = ImageDraw.Draw(av)
d2.rounded_rectangle([40, 40, S - 40, S - 40], radius=150, fill=(19, 15, 26), outline=ROSE, width=8)
logo_mark(d2, S // 2, S // 2, 300)
av.save(os.path.join(OUT, "bot-avatar-640.png"))

# ---------- тексты ----------
desc = """К тебе или ко мне — знакомства на один вечер в Минске.

Вход через Telegram, без номера и анкет. Указываете, кто вы и кого ищете, выбираете настроение вечера — и видите только тех, кто ищет то же самое.

Взаимный интерес открывает чат и фото. Место встречи выбираете сразу: к тебе или ко мне.

18+. Возраст подтверждается датой рождения и селфи, фото профиля проверяет модератор. Жалобы рассматриваются, нарушители блокируются. Переписка не исчезает через день."""
short = "Знакомства на один вечер в Минске. Вход через Telegram, фото после мэтча. 18+"
with open(os.path.join(OUT, "botfather.txt"), "w", encoding="utf-8") as f:
    f.write("НАЗВАНИЕ: К тебе или ко мне\n\n")
    f.write("КОРОТКОЕ ОПИСАНИЕ (до 120):\n" + short + "\n\n")
    f.write("ОПИСАНИЕ (до 512):\n" + desc + "\n\n")
    f.write("URL: https://tikenbna.github.io/Me-or-you/\n")
    f.write("SHORT NAME: app\n")
    f.write("ОБЛОЖКА: assets/bot-cover-640x360.png\n")
    f.write("АВАТАР: assets/bot-avatar-640.png\n")

print("cover:", os.path.getsize(os.path.join(OUT, "bot-cover-640x360.png")))
print("avatar:", os.path.getsize(os.path.join(OUT, "bot-avatar-640.png")))
print("texts: ok")
