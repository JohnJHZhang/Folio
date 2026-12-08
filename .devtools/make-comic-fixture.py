#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成漫画测试夹具：CBZ（12 页）与 PDF（8 页）"""
import io
import os
import zipfile
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'fixtures')
os.makedirs(OUT, exist_ok=True)

W, H = 800, 1200
PALETTE = [
    ((250, 246, 238), (198, 92, 84), 'Chapter 1\nMorning'),
    ((240, 244, 250), (62, 106, 176), 'Chapter 1\nRain'),
    ((246, 250, 242), (86, 142, 92), 'Chapter 2\nForest'),
    ((252, 246, 250), (158, 88, 154), 'Chapter 2\nNight'),
    ((252, 250, 240), (176, 138, 66), 'Chapter 3\nDesert'),
    ((240, 250, 252), (58, 140, 156), 'Chapter 3\nSea'),
]

FONT_CANDIDATES = [
    '/System/Library/Fonts/Supplemental/Arial.ttf',
    '/System/Library/Fonts/Helvetica.ttc',
]


def load_font(size):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def make_page(n, total):
    bg, fg, caption = PALETTE[(n - 1) % len(PALETTE)]
    img = Image.new('RGB', (W, H), bg)
    d = ImageDraw.Draw(img)
    # 边框
    d.rectangle([24, 24, W - 24, H - 24], outline=fg, width=4)
    # 顶部条
    d.rectangle([24, 24, W - 24, 120], fill=fg)
    d.text((54, 52), f'PAGE {n} / {total}', font=load_font(40), fill=bg)
    # 中部大号页码
    f_big = load_font(260)
    txt = str(n)
    bbox = d.textbbox((0, 0), txt, font=f_big)
    d.text(((W - (bbox[2] - bbox[0])) / 2 - bbox[0], 380), txt, font=f_big, fill=fg)
    # 说明
    f_mid = load_font(38)
    for i, line in enumerate(caption.split('\n')):
        bbox = d.textbbox((0, 0), line, font=f_mid)
        d.text(((W - (bbox[2] - bbox[0])) / 2 - bbox[0], 760 + i * 54), line, font=f_mid, fill=fg)
    # 底部条纹，验证页面顺序
    for i in range(6):
        x0 = 60 + i * 110
        d.rectangle([x0, H - 220, x0 + 90, H - 100],
                    fill=fg if i < (n % 6) + 1 else (220, 220, 220))
    return img


def build_cbz(total, name):
    path = os.path.join(OUT, name)
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_STORED) as z:
        # 故意打乱写入顺序，验证自然排序（page2 应排在 page10 前）
        order = list(range(1, total + 1))
        order = order[6:] + order[:6]
        for n in order:
            buf = io.BytesIO()
            make_page(n, total).save(buf, 'JPEG', quality=88)
            z.writestr(f'comic/page{n}.jpg', buf.getvalue())
        # macOS 垃圾条目，验证过滤
        z.writestr('__MACOSX/._page1.jpg', b'junk')
        z.writestr('comic/._page1.jpg', b'\x00\x05\x16\x07junk')
    return path


def build_pdf(total, name):
    path = os.path.join(OUT, name)
    imgs = [make_page(n, total) for n in range(1, total + 1)]
    imgs[0].save(path, 'PDF', resolution=150.0, save_all=True, append_images=imgs[1:])
    return path


if __name__ == '__main__':
    a = build_cbz(12, 'sample.cbz')
    b = build_pdf(8, 'sample.pdf')
    for p in (a, b):
        print(p, round(os.path.getsize(p) / 1024, 1), 'KB')
