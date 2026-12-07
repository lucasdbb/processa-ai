# Gera os ícones (16, 32, 48 e 128 px) no molde das extensões da A Nova Advocacia:
# quadrado arredondado com o gradiente neural (Electric Cyan #00F0FF → Aurora Purple
# #6366F1, a 135°), figura preta (#020408) e detalhe em ciano.
# Figura própria: balão de conversa com uma seta de download (backup). Não usa o
# logo nem as cores do WhatsApp.
# 128 px segue a Chrome Web Store: arte de 96 px + 16 px de margem transparente
# (https://developer.chrome.com/docs/webstore/images).
# Rodar na pasta da extensão: python3 scripts/icons.py (precisa do Pillow)
import os
from PIL import Image, ImageDraw

CYAN = (0, 240, 255)
PURPLE = (99, 102, 241)
VOID = (2, 4, 8, 255)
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
    bg = gradient(s)
    mask = Image.new('L', (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.24), fill=255)
    tile = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    tile.paste(bg, (0, 0), mask)
    d = ImageDraw.Draw(tile)
    # balão: retângulo arredondado + rabicho embaixo à esquerda
    left, top, right, bottom = s * 0.2, s * 0.2, s * 0.8, s * 0.66
    d.rounded_rectangle([left, top, right, bottom], radius=int(s * 0.12), fill=VOID)
    d.polygon([(s * 0.3, bottom - s * 0.02), (s * 0.3, s * 0.82), (s * 0.46, bottom - s * 0.02)], fill=VOID)
    # seta de download em ciano dentro do balão
    w = max(2, int(s * (0.075 if size <= 16 else 0.06)))
    cx = s * 0.5
    d.line([(cx, s * 0.3), (cx, s * 0.53)], fill=CYAN + (255,), width=w)
    d.line([(cx - s * 0.11, s * 0.43), (cx, s * 0.54), (cx + s * 0.11, s * 0.43)], fill=CYAN + (255,), width=w, joint='curve')
    r = w / 2
    for (x, y) in [(cx, s * 0.3), (cx - s * 0.11, s * 0.43), (cx + s * 0.11, s * 0.43)]:
        d.ellipse([x - r, y - r, x + r, y + r], fill=CYAN + (255,))
    return tile.resize((size, size), Image.LANCZOS)


os.makedirs(OUT, exist_ok=True)
for size in (16, 32, 48):
    art(size).save(os.path.join(OUT, f'icon-{size}.png'))
canvas = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
canvas.paste(art(96), (16, 16))
canvas.save(os.path.join(OUT, 'icon-128.png'))
print('ícones em', os.path.normpath(OUT))
