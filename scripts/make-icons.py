#!/usr/bin/env python3
"""由 乐卷 Logo 主视觉稿生成 Folio 应用图标（icns / ico / png）。

源稿：`图片设计/logo/乐卷Logo/02_主视觉/logo_transparent_1024.png`
  —— 摊开的中国古籍（双页宣纸、金色描框、黑金书脊、层叠书口）
    由一圈朱红祥云（云头 + 云尾 + 白色勾线）环抱托起。

处理流程：
  1. 取源稿 alpha 包围盒，去掉四周透明留白；
  2. 以 4× 超采样把图形缩放到画布宽度的 84%，居中合成到宣纸米白底；
  3. 降采样到 1024，按 macOS 图标比例（半径 22.37%）裁圆角；
  4. 小尺寸（<=64px）做轻度对比度 + 微量锐化补偿，避免糊成一团；
  5. 导出 icon.png / icon.iconset / icon.icns / icon.ico。

与上一版纯 Pillow 手绘图标相比，本版直接用设计稿位图，保留原稿的
全部线稿层次（云尾白色勾线、书页金框），因此不再叠加颗粒噪点。
"""
import os
import shutil
import subprocess

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD = os.path.join(ROOT, 'build')
os.makedirs(BUILD, exist_ok=True)

SRC = os.path.abspath(os.path.join(
    ROOT, '..', '..', '图片设计', 'logo', '乐卷Logo', '02_主视觉',
    'logo_transparent_1024.png'))

S = 1024
SS = 4                      # 超采样倍数
W = S * SS
CREAM = (248, 237, 220)     # 与设计稿背景一致的宣纸米白
PAD = 0.84                  # 图形占画布宽度的比例
CORNER = 0.2237             # macOS 图标圆角比例


def load_mark():
    """读源稿并裁掉四周透明留白，返回图形本体。"""
    src = Image.open(SRC).convert('RGBA')
    bb = src.getchannel('A').getbbox()
    if bb:
        src = src.crop(bb)
    return src


def rounded(img):
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, img.size[0] - 1, img.size[1] - 1],
        radius=int(img.size[0] * CORNER), fill=255)
    out = img.copy()
    out.putalpha(mask)
    return out


def compose(mark):
    """超采样合成：图形居中落在米白底上，再降到 1024。"""
    target_w = int(S * PAD * SS)
    scale = target_w / mark.width
    m = mark.resize((target_w, int(mark.height * scale)), Image.LANCZOS)
    canvas = Image.new('RGBA', (W, W), CREAM + (255,))
    canvas.alpha_composite(m, ((W - m.width) // 2, (W - m.height) // 2))
    return canvas.resize((S, S), Image.LANCZOS)


def for_size(base, px):
    """按目标尺寸出图；<=64px 时补偿锐度，避免细节糊成一片。"""
    img = base if px == S else base.resize((px, px), Image.LANCZOS)
    if px <= 64:
        img = ImageEnhance.Contrast(img).enhance(1.10)
        img = img.filter(ImageFilter.UnsharpMask(radius=0.7, percent=45,
                                                 threshold=1))
    if px == S:
        img = rounded(img)
    return img


def main():
    if not os.path.isfile(SRC):
        raise SystemExit('源稿不存在: %s' % SRC)

    base = compose(load_mark())
    icon = for_size(base, S)
    icon.save(os.path.join(BUILD, 'icon.png'))

    iconset = os.path.join(BUILD, 'icon.iconset')
    if os.path.isdir(iconset):
        shutil.rmtree(iconset)
    os.makedirs(iconset)
    specs = [(16, 1), (16, 2), (32, 1), (32, 2), (128, 1), (128, 2),
             (256, 1), (256, 2), (512, 1), (512, 2)]
    for b, scale in specs:
        px = b * scale
        name = f'icon_{b}x{b}' + ('@2x' if scale == 2 else '') + '.png'
        for_size(base, px).save(os.path.join(iconset, name))
    try:
        subprocess.run(['iconutil', '-c', 'icns', iconset, '-o',
                        os.path.join(BUILD, 'icon.icns')], check=True)
    except Exception as e:
        print('iconutil failed:', e)

    icon.save(os.path.join(BUILD, 'icon.ico'),
              sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64),
                     (128, 128), (256, 256)])
    print('icons written to', BUILD)


if __name__ == '__main__':
    main()
