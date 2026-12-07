# Gera os ícones da extensão (16, 32, 48 e 128 px) e a imagem promocional pequena.
# Desenho: alvo branco (anel + ponto) sobre um quadrado arredondado verde-petróleo.
# 128 px segue a orientação da Chrome Web Store: arte de 96 px + 16 px de margem
# transparente (https://developer.chrome.com/docs/webstore/images).
# Rodar na pasta da extensão: python3.13 scripts/icons.py
import os
from PIL import Image, ImageDraw

BG = (15, 95, 89, 255)      # #0F5F59
FG = (255, 255, 255, 255)
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')

def art(size):
    s = size * 8  # supersampling para bordas suaves
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=BG)
    c = s / 2
    ring_r = s * 0.30
    ring_w = s * (0.11 if size <= 16 else 0.085)
    d.ellipse([c - ring_r, c - ring_r, c + ring_r, c + ring_r], outline=FG, width=int(ring_w))
    dot_r = s * (0.11 if size <= 16 else 0.095)
    d.ellipse([c - dot_r, c - dot_r, c + dot_r, c + dot_r], fill=FG)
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
