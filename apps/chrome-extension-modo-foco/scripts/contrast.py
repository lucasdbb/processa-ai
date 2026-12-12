# Confere o contraste (WCAG 2.1 AA) das cores do design system ANA usadas no Modo
# Foco (src/base.css). Superfícies de vidro são semitransparentes: a cor real é
# calculada sobre o fundo Deep Space. Texto: 4.5:1 ou mais; bordas de campos,
# estado marcado e anel de foco: 3:1 ou mais (WCAG 1.4.11).
# Rodar na pasta da extensão: python3 scripts/contrast.py
import os, re, sys

css = open(os.path.join(os.path.dirname(__file__), '..', 'src', 'base.css')).read()
T = dict(re.findall(r'--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})', css))

def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))

def over(rgba, base):
    *c, a = rgba
    return tuple(round(a * c[i] + (1 - a) * base[i]) for i in range(3))

def lum(c):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(x) for x in c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b

def ratio(a, b):
    la, lb = sorted([lum(a), lum(b)], reverse=True)
    return (la + 0.05) / (lb + 0.05)

deep = rgb(T['color-bg-deep'])
glass = over((10, 22, 40, 0.6), deep)                 # cartões
item = over((15, 30, 53, 0.7), glass)                 # itens da lista de sites
chip = over((10, 22, 40, 0.7), glass)                 # chips
chip_on = over((0, 240, 255, 0.1), glass)             # chip marcado
badge_purple = over((99, 102, 241, 0.12), glass)
error_bg = over((239, 68, 68, 0.1), glass)
warn_bg = over((245, 158, 11, 0.1), glass)
elevated = rgb(T['color-bg-elevated'])                # diálogo
c = lambda name: rgb(T[name])

PAIRS = [  # (frente, fundo, mínimo, uso)
    (c('color-white'), deep, 4.5, 'texto principal no fundo'),
    (c('color-white'), glass, 4.5, 'texto nos cartões'),
    (c('color-gray-100'), item, 4.5, 'nome do site na lista'),
    (c('color-gray-100'), chip, 4.5, 'texto dos chips'),
    (c('color-gray-300'), deep, 4.5, 'dicas e linha de limites (fundo)'),
    (c('color-gray-300'), glass, 4.5, 'dicas, rótulos e cabeçalho do foco (cartão)'),
    (c('color-gray-400'), glass, 4.5, 'texto de exemplo nos campos (placeholder)'),
    (c('color-cyan'), glass, 4.5, 'prévia do término e cadeados'),
    (c('color-cyan'), chip_on, 4.5, 'texto do chip marcado'),
    (c('color-purple-text'), badge_purple, 4.5, 'selos roxos (tentativas, hoje)'),
    (c('color-error-text'), error_bg, 4.5, 'mensagens de erro'),
    (c('color-warning-text'), warn_bg, 4.5, 'aviso de acesso retirado'),
    (c('color-gray-100'), elevated, 4.5, 'texto do diálogo de confirmação'),
    (c('color-bg-void'), rgb('#00C4D4'), 4.5, 'texto do botão principal (ponta ciano)'),
    (c('color-bg-void'), rgb('#6366F1'), 4.5, 'texto do botão principal (ponta roxa)'),
    (over((0, 240, 255, 0.42), glass), glass, 3.0, 'borda dos campos de texto'),
    (over((0, 240, 255, 0.6), glass), glass, 3.0, 'borda do chip marcado'),
    (over((0, 240, 255, 0.8), deep), deep, 3.0, 'anel de foco do teclado (fundo)'),
    (over((0, 240, 255, 0.8), glass), glass, 3.0, 'anel de foco do teclado (cartão)'),
]

failed = 0
for fg, bg, minimum, use in PAIRS:
    r = ratio(fg, bg)
    ok = r >= minimum
    failed += not ok
    print(f"  {'ok ' if ok else 'FALHA'} {r:5.2f}:1 (mín. {minimum}) {use}")
print('Tudo dentro do AA.' if not failed else f'{failed} par(es) abaixo do AA.')
sys.exit(1 if failed else 0)
