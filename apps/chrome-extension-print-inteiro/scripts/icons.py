# Gera os ícones (16, 32, 48 e 128 px): quadrado arredondado com o gradiente da família
# de extensões (ciano #00F0FF → roxo #6366F1, a 135°), uma página alta preta (#020408)
# com linhas de texto, e cantos de enquadramento em branco em volta (captura da página
# inteira). Desenho próprio.
# 128 px segue a Chrome Web Store: arte de 96 px + 16 px de margem transparente
# (https://developer.chrome.com/docs/webstore/images).
# Rodar na pasta da extensão: python3 scripts/icons.py (precisa do Pillow)
import os
from PIL import Image, ImageDraw

CYAN = (0, 240, 255)
PURPLE = (99, 102, 241)
VOID = (2, 4, 8, 255)
WHITE = (248, 250, 252, 255)
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'icons')


def gradient(size):
    img = Image.new('RGBA', (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            px[x, y] = tuple(round(CYAN[i] + (PURPLE[i] - CYAN[i]) * t) for i in range(3)) + (255,)
    return img


def art(size):
    s = size * 8  # supersampling para bordas suaves
    tile = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    mask = Image.new('L', (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.24), fill=255)
    tile.paste(gradient(s), (0, 0), mask)
    d = ImageDraw.Draw(tile)
    small = size <= 16
    # página alta (retrato estreito)
    pl, pt, pr, pb = s * 0.33, s * 0.17, s * 0.67, s * 0.83
    d.rounded_rectangle([pl, pt, pr, pb], radius=int(s * 0.05), fill=VOID)
    # linhas de texto em ciano (menos linhas no tamanho 16)
    rows = 3 if small else 5
    lw = max(2, int(s * (0.07 if small else 0.045)))
    for i in range(rows):
        y = pt + s * 0.12 + i * (pb - pt - s * 0.22) / max(1, rows - 1)
        x2 = pr - s * (0.07 if i % 2 == 0 else 0.13)
        d.line([(pl + s * 0.07, y), (x2, y)], fill=CYAN + (255,), width=lw)
    # cantos de enquadramento em volta da página
    cw = max(2, int(s * (0.075 if small else 0.055)))
    gap = s * 0.08
    arm = s * (0.14 if small else 0.12)
    L, T, R, B = pl - gap, pt - gap * 0.75, pr + gap, pb + gap * 0.75
    for (x, y, dx, dy) in [(L, T, 1, 1), (R, T, -1, 1), (L, B, 1, -1), (R, B, -1, -1)]:
        d.line([(x, y + dy * arm), (x, y), (x + dx * arm, y)], fill=WHITE, width=cw, joint='curve')
        r = cw / 2
        for (px, py) in [(x, y + dy * arm), (x + dx * arm, y)]:
            d.ellipse([px - r, py - r, px + r, py + r], fill=WHITE)
    return tile.resize((size, size), Image.LANCZOS)


os.makedirs(OUT, exist_ok=True)
for size in (16, 32, 48):
    art(size).save(os.path.join(OUT, f'icon-{size}.png'))
canvas = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
canvas.paste(art(96), (16, 16))
canvas.save(os.path.join(OUT, 'icon-128.png'))
print('ícones em', os.path.normpath(OUT))
