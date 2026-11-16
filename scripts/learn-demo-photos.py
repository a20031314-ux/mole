"""
장면 캡처용 **가상 문제 사진** 두 장 + 가상 "빠른 정답" 쪽 한 장(직접 만든 것, 실제 교재 아님) — 종이에 인쇄된 문제를 휴대폰으로 찍은 느낌.
learn-demo-seed.py가 불러 쓴다(make_photos() → {이름: data URL}). 단독 실행하면 /tmp/learn-photo-*.jpg로 저장.
"""
import base64, io, math, random
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc"
BOLD = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc"


def paper(w, h, seed):
    rnd = random.Random(seed)
    im = Image.new("RGB", (w, h), (246, 243, 236))
    d = ImageDraw.Draw(im)
    for _ in range(2500):  # 종이 결
        x, y = rnd.randrange(w), rnd.randrange(h)
        c = 236 + rnd.randrange(12)
        d.point((x, y), (c, c - 2, c - 8))
    return im


def finish(im, angle, seed):
    rnd = random.Random(seed)
    im = im.rotate(angle, resample=Image.BICUBIC, expand=True, fillcolor=(70, 66, 60))
    w, h = im.size
    shade = Image.new("L", (w, h), 0)
    sd = ImageDraw.Draw(shade)
    for i in range(0, w, 4):  # 한쪽이 조금 어두운 빛
        sd.line([(i, 0), (i, h)], fill=int(40 * i / w))
    im = Image.composite(Image.new("RGB", (w, h), (40, 36, 30)), im, shade.point(lambda v: v // 2))
    im = im.filter(ImageFilter.GaussianBlur(0.6 + rnd.random() * 0.3))
    buf = io.BytesIO()
    im.convert("RGB").save(buf, "JPEG", quality=82)
    return buf.getvalue()


def text_block(d, xy, lines, size=34, gap=16):
    font = ImageFont.truetype(FONT, size)
    x, y = xy
    for line in lines:
        d.text((x, y), line, fill=(28, 26, 24), font=font)
        y += size + gap
    return y


def photo_area():
    im = paper(1000, 940, 1)
    d = ImageDraw.Draw(im)
    d.text((60, 50), "12.", fill=(28, 26, 24), font=ImageFont.truetype(BOLD, 38))
    y = text_block(d, (130, 52), ["그림과 같이 이차함수 y = x² − 2x − 3 의 그래프가", "x축과 만나는 두 점을 A, B, y축과 만나는 점을", "C라 할 때, 삼각형 ABC의 넓이는?"])
    # 그래프
    ox, oy, s = 480, y + 250, 62
    ax = (40, 40, 40)
    d.line([(ox - 3.2 * s, oy), (ox + 4.6 * s, oy)], fill=ax, width=3)
    d.line([(ox, oy + 4.6 * s), (ox, oy - 3.4 * s)], fill=ax, width=3)
    f = ImageFont.truetype(FONT, 30)
    d.text((ox + 4.7 * s, oy - 18), "x", fill=ax, font=f)
    d.text((ox + 10, oy - 3.6 * s), "y", fill=ax, font=f)
    d.text((ox - 30, oy + 4), "O", fill=ax, font=f)
    pts = [(ox + x * s, oy - (x * x - 2 * x - 3) * s) for x in [i / 20 for i in range(-36, 77)]]
    pts = [p for p in pts if oy - 3.3 * s <= p[1] <= oy + 4.5 * s]
    d.line(pts, fill=(20, 20, 20), width=4)
    A, B, C = (ox - s, oy), (ox + 3 * s, oy), (ox, oy + 3 * s)
    d.polygon([A, B, C], outline=(20, 20, 20), width=3)
    for (px, py), name, dx, dy in [(A, "A", -34, -44), (B, "B", 10, -44), (C, "C", -42, 0)]:
        d.ellipse([px - 7, py - 7, px + 7, py + 7], fill=(20, 20, 20))
        d.text((px + dx, py + dy), name, fill=(20, 20, 20), font=f)
    text_block(d, (130, oy + 4.9 * s), ["① 4    ② 5    ③ 6    ④ 7    ⑤ 8"], size=32)
    return finish(im, -3.5, 1)


def photo_roots():
    im = paper(1000, 520, 2)
    d = ImageDraw.Draw(im)
    d.text((60, 60), "7.", fill=(28, 26, 24), font=ImageFont.truetype(BOLD, 38))
    text_block(d, (120, 62), ["이차방정식 x² − 6x + k = 0 의 두 근의 차가 2일 때,", "상수 k의 값을 구하시오."])
    d.text((640, 330), "(α−β)² = …", fill=(60, 70, 140), font=ImageFont.truetype(FONT, 30))  # 학생 낙서
    return finish(im, 2.2, 2)


ANSWER_SECTIONS = [
    ("이차부등식", [(n, "①②③④⑤"[(n * 7) % 5] if n % 4 else str((n * 3) % 17 - 4)) for n in range(1, 25)]),
    ("연립이차부등식", [(n, "①②③④⑤"[(n * 3) % 5] if n % 3 else str((n * 5) % 13)) for n in range(25, 41)]),
]


def photo_answers():
    """가상 교재 '빠른 정답' 쪽 — 묶음 제목 아래 번호·답이 줄지어 있는 모양."""
    im = paper(1000, 860, 3)
    d = ImageDraw.Draw(im)
    d.text((60, 46), "빠른 정답", fill=(28, 26, 24), font=ImageFont.truetype(BOLD, 40))
    d.line([(60, 104), (940, 104)], fill=(60, 60, 60), width=2)
    f = ImageFont.truetype(FONT, 28)
    fb = ImageFont.truetype(BOLD, 30)
    y = 130
    for title, answers in ANSWER_SECTIONS:
        d.text((60, y), title, fill=(28, 26, 24), font=fb)
        y += 52
        for i, (n, a) in enumerate(answers):
            col, row = i % 5, i // 5
            d.text((70 + col * 176, y + row * 46), f"{n:02d}  {a}", fill=(28, 26, 24), font=f)
        y += ((len(answers) + 4) // 5) * 46 + 40
    return finish(im, 1.6, 3)


def make_photos():
    return {name: "data:image/jpeg;base64," + base64.b64encode(fn()).decode() for name, fn in [("area", photo_area), ("roots", photo_roots), ("answers", photo_answers)]}


if __name__ == "__main__":
    for name, url in make_photos().items():
        open(f"/tmp/learn-photo-{name}.jpg", "wb").write(base64.b64decode(url.split(",", 1)[1]))
        print(name, len(url))
