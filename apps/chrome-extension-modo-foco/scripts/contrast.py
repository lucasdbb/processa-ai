# Confere o contraste (WCAG 2.1) dos pares de cor de src/shared.css, nos temas
# claro e escuro. Texto: 4.5:1 ou mais; componentes e anel de foco: 3:1 ou mais.
# Rodar na pasta da extensão: python3 scripts/contrast.py
import re, sys, os

css = open(os.path.join(os.path.dirname(__file__), '..', 'src', 'shared.css')).read()
light_block = css.split('@media (prefers-color-scheme: dark)')[0]
dark_block = css.split('@media (prefers-color-scheme: dark)')[1]

def tokens(block):
    return dict(re.findall(r'--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})', block))

def lum(hex_):
    rgb = [int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]

def ratio(a, b):
    la, lb = sorted([lum(a), lum(b)], reverse=True)
    return (la + 0.05) / (lb + 0.05)

PAIRS = [  # (frente, fundo, mínimo, uso)
    ('text', 'bg', 4.5, 'texto na página'),
    ('text', 'surface', 4.5, 'texto nos cartões'),
    ('text', 'surface-2', 4.5, 'texto na lista de sites'),
    ('muted', 'surface', 4.5, 'dicas e textos secundários'),
    ('muted', 'surface-2', 4.5, 'cadeado na lista'),
    ('muted', 'bg', 4.5, 'linha de limites na página de bloqueio'),
    ('muted', 'primary-soft', 4.5, 'dica no cartão do foco'),
    ('primary', 'surface', 4.5, 'contagem regressiva'),
    ('primary', 'primary-soft', 4.5, 'contagem no cartão do foco'),
    ('on-primary', 'primary', 4.5, 'texto do botão principal'),
    ('text', 'primary-soft', 4.5, 'texto do atalho selecionado'),
    ('error', 'surface', 4.5, 'mensagens de erro'),
    ('warning-text', 'warning-bg', 4.5, 'aviso de acesso retirado'),
    ('muted', 'surface', 3.0, 'borda dos campos de texto'),
    ('primary', 'surface', 3.0, 'borda do atalho selecionado'),
    ('focus', 'bg', 3.0, 'anel de foco (fundo da página)'),
    ('focus', 'surface', 3.0, 'anel de foco (cartões)'),
]

failed = 0
for name, block in (('claro', light_block), ('escuro', dark_block)):
    t = {**tokens(light_block), **tokens(block)}
    print(f'Tema {name}:')
    for fg, bg, minimum, use in PAIRS:
        r = ratio(t[fg], t[bg])
        ok = r >= minimum
        failed += not ok
        print(f"  {'ok ' if ok else 'FALHA'} {r:5.2f}:1 (mín. {minimum}) {use}")
print('Tudo dentro do AA.' if not failed else f'{failed} par(es) abaixo do AA.')
sys.exit(1 if failed else 0)
