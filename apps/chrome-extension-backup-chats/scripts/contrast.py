# Confere o contraste (WCAG 2.1 AA) das cores do painel lateral (design system ANA,
# src/sidepanel/base.css e sidepanel.css) e do HTML exportado (src/export/html.ts).
# Superfícies semitransparentes são calculadas sobre o fundo Deep Space.
# Texto: 4.5:1 ou mais; bordas de componentes e anel de foco: 3:1 ou mais (WCAG 1.4.11).
# Rodar na pasta da extensão: python3 scripts/contrast.py
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
css = open(os.path.join(HERE, '..', 'src', 'sidepanel', 'base.css'), encoding='utf-8').read()
html_ts = open(os.path.join(HERE, '..', 'src', 'export', 'html.ts'), encoding='utf-8').read()
T = dict(re.findall(r'--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})', css))
AUTHOR_COLORS = re.findall(r"'(#[0-9A-F]{6})'", re.search(r'AUTHOR_COLORS = \[([^\]]+)\]', html_ts).group(1))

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

c = lambda name: rgb(T[name])
deep = c('color-bg-deep')
glass = over((10, 22, 40, 0.6), deep)                  # cartões
row_on = over((0, 240, 255, 0.07), glass)              # conversa marcada na lista
chip = over((10, 22, 40, 0.7), glass)                  # chips
chip_on = over((0, 240, 255, 0.1), glass)              # chip/aba marcada
tab_on = over((0, 240, 255, 0.12), over((10, 22, 40, 0.75), deep))
badge = over((0, 240, 255, 0.1), glass)
warn_badge = over((245, 158, 11, 0.12), glass)
warn_bg = over((245, 158, 11, 0.1), glass)
error_bg = over((239, 68, 68, 0.1), glass)
elevated = c('color-bg-elevated')                      # diálogos
muted_badge = over((148, 163, 184, 0.12), glass)       # selo "arquivada"
diag_box = over((10, 22, 40, 0.6), elevated)            # caixa de texto do diagnóstico
# HTML exportado
bubble_in = rgb('#0D1B2E')
bubble_out = rgb('#0B2A33')
day_chip = over((10, 22, 40, 0.72), deep)

PAIRS = [  # (frente, fundo, mínimo, uso)
    (c('color-white'), deep, 4.5, 'painel: texto principal'),
    (c('color-white'), glass, 4.5, 'painel: texto nos cartões'),
    (c('color-gray-100'), glass, 4.5, 'painel: nome das conversas'),
    (c('color-gray-100'), row_on, 4.5, 'painel: conversa marcada'),
    (c('color-gray-300'), glass, 4.5, 'painel: dicas, hora da conversa, conversa bloqueada'),
    (c('color-gray-300'), deep, 4.5, 'painel: rodapé'),
    (c('color-gray-400'), glass, 4.5, 'painel: texto de exemplo nos campos'),
    (c('color-gray-100'), chip, 4.5, 'painel: chips'),
    (c('color-white'), chip_on, 4.5, 'painel: chip marcado'),
    (c('color-white'), tab_on, 4.5, 'painel: aba marcada'),
    (c('color-gray-300'), over((10, 22, 40, 0.75), deep), 4.5, 'painel: aba não marcada'),
    (c('color-cyan'), badge, 4.5, 'painel: selo de contagem'),
    (c('color-warning-text'), warn_badge, 4.5, 'painel: selo "não lida"'),
    (c('color-gray-100'), muted_badge, 4.5, 'painel: selo "arquivada"'),
    (c('color-white'), diag_box, 4.5, 'painel: texto do diagnóstico'),
    (c('color-gray-100'), elevated, 4.5, 'painel: explicação no diálogo de diagnóstico'),
    (c('color-warning-text'), warn_bg, 4.5, 'painel: aviso de pausa'),
    (c('color-error-text'), error_bg, 4.5, 'painel: mensagens de erro'),
    (rgb('#6EE7B7'), glass, 4.5, 'painel: conversa exportada (ícone)'),
    (c('color-error-text'), glass, 4.5, 'painel: conversa com erro (ícone)'),
    (c('color-gray-100'), elevated, 4.5, 'painel: texto dos diálogos'),
    (c('color-bg-void'), rgb('#00C4D4'), 4.5, 'botão principal (ponta ciano)'),
    (c('color-bg-void'), rgb('#6366F1'), 4.5, 'botão principal (ponta roxa)'),
    (over((0, 240, 255, 0.42), glass), glass, 3.0, 'borda dos campos'),
    (over((0, 240, 255, 0.6), glass), glass, 3.0, 'borda do chip/aba marcada'),
    (rgb('#00C4D4'), glass, 3.0, 'caixa de seleção marcada'),
    (over((148, 163, 184, 0.55), glass), glass, 3.0, 'interruptor desligado (borda)'),
    (over((0, 240, 255, 0.8), glass), glass, 3.0, 'anel de foco do teclado'),
    (c('color-cyan'), over((148, 163, 184, 0.16), glass), 3.0, 'barra de progresso'),
    # HTML exportado
    (rgb('#F8FAFC'), bubble_in, 4.5, 'HTML: texto da mensagem recebida'),
    (rgb('#F8FAFC'), bubble_out, 4.5, 'HTML: texto da mensagem enviada'),
    (rgb('#94A3B8'), bubble_in, 4.5, 'HTML: hora na mensagem recebida'),
    (rgb('#94A3B8'), bubble_out, 4.5, 'HTML: hora na mensagem enviada'),
    (rgb('#94A3B8'), day_chip, 4.5, 'HTML: separador de dia'),
    (rgb('#94A3B8'), deep, 4.5, 'HTML: avisos e rodapé'),
    (rgb('#FCD34D'), over((252, 211, 77, 0.08), deep), 4.5, 'HTML: aviso de conversa incompleta'),
    (rgb('#00F0FF'), over((0, 240, 255, 0.06), bubble_in), 4.5, 'HTML: link de documento'),
] + [(rgb(col), bubble_in, 4.5, f'HTML: nome do autor no grupo {col}') for col in AUTHOR_COLORS]

failed = 0
for fg, bg, minimum, use in PAIRS:
    r = ratio(fg, bg)
    ok = r >= minimum
    failed += not ok
    print(f"  {'ok ' if ok else 'FALHA'} {r:5.2f}:1 (mín. {minimum}) {use}")
print('Tudo dentro do AA.' if not failed else f'{failed} par(es) abaixo do AA.')
sys.exit(1 if failed else 0)
