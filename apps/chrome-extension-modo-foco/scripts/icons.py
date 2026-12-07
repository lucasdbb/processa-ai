# Gera os ícones da extensão (16, 32, 48 e 128 px) no molde das outras extensões
# da A Nova Advocacia: quadrado arredondado com o gradiente neural (Electric Cyan
# #00F0FF → Aurora Purple #6366F1, a 135°), figura preta (#020408) e detalhe em ciano.
# Aqui a figura é um cronômetro com um alvo dentro (foco + tempo).
# 128 px segue a orientação da Chrome Web Store: arte de 96 px + 16 px de margem
# transparente (https://developer.chrome.com/docs/webstore/images).
# Rodar na pasta da extensão: python3.13 scripts/icons.py
import os
from PIL import Image, ImageDraw

CYAN = (0, 240, 255)
PURPLE = (99, 102, 241)
VOID = (2, 4, 8, 255)
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')

def gradient(size):
    """Gradiente diagonal de 135° (canto superior esquerdo ciano, inferior direito roxo)."""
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
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    img.paste(bg, (0, 0), mask)

    d = ImageDraw.Draw(img)
    cx, cy = s * 0.5, s * 0.545
    body_r = s * 0.315
    # cronômetro: botão de cima e corpo pretos
    crown_w, crown_h = s * 0.15, s * 0.085
    d.rounded_rectangle([cx - crown_w / 2, cy - body_r - crown_h * 1.15, cx + crown_w / 2, cy - body_r + crown_h * 0.3],
                        radius=int(crown_h * 0.35), fill=VOID)
    d.ellipse([cx - body_r, cy - body_r, cx + body_r, cy + body_r], fill=VOID)
    # alvo em ciano dentro do cronômetro
    ring_r = body_r * 0.56
    ring_w = max(1, int(s * (0.075 if size <= 16 else 0.055)))
    d.ellipse([cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r], outline=CYAN + (255,), width=ring_w)
    dot_r = body_r * (0.26 if size <= 16 else 0.2)
    d.ellipse([cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r], fill=CYAN + (255,))
    return img.resize((size, size), Image.LANCZOS)

def icon(size):
    if size == 128:
        canvas = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
        canvas.paste(art(96), (16, 16))
        return canvas
    return art(size)

os.makedirs(os.path.join(ROOT, 'icons'), exist_ok=True)
for size in (16, 32, 48, 128):
    icon(size).save(os.path.join(ROOT, 'icons', f'icon-{size}.png'))
print('ícones gerados')
