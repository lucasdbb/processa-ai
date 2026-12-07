# Confere o contraste (WCAG 2.1 AA) das cores da página da extensão (src/app/base.css e
# app.css). Superfícies semitransparentes são calculadas sobre o fundo Deep Space.
# Texto: 4,5:1 ou mais; bordas de componentes, estado marcado e anel de foco: 3:1 ou mais
# (WCAG 1.4.11). Rodar na pasta da extensão: python3 scripts/contrast.py
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
css = open(os.path.join(HERE, '..', 'src', 'app', 'base.css'), encoding='utf-8').read()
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

c = lambda name: rgb(T[name])
deep = c('color-bg-deep')
glass = over((10, 22, 40, 0.6), deep)                 # cartões
elevated = c('color-bg-elevated')
note_bg = over((99, 102, 241, 0.08), glass)           # aviso de privacidade
warn_bg = over((245, 158, 11, 0.08), glass)
error_bg = over((239, 68, 68, 0.08), glass)
group_head = over((15, 30, 53, 0.7), glass)           # cabeçalho do grupo na árvore
chip = over((99, 102, 241, 0.14), group_head)         # chips de origem (link, sitemap)
action_bar = over((10, 22, 40, 0.96), deep)
toolbar = over((10, 22, 40, 0.92), deep)
tool_on = over((0, 240, 255, 0.14), toolbar)
secondary = over((0, 240, 255, 0.08), glass)
history_row = over((15, 30, 53, 0.55), glass)
topbar = over((5, 11, 17, 0.88), deep)
# meio do gradiente do botão principal (o texto fica no centro do botão)
mid = tuple(round((a + b) / 2) for a, b in zip(rgb('#00C4D4'), rgb('#6366F1')))

PAIRS = [  # (frente, fundo, mínimo, uso)
    (c('color-white'), deep, 4.5, 'texto principal'),
    (c('color-white'), glass, 4.5, 'texto nos cartões'),
    (c('color-gray-100'), glass, 4.5, 'texto secundário forte (lead, passos)'),
    (c('color-gray-300'), glass, 4.5, 'dicas, endereços, datas nos cartões'),
    (c('color-gray-300'), deep, 4.5, 'dicas e metadados no fundo'),
    (c('color-gray-400'), over((10, 22, 40, 0.75), glass), 4.5, 'texto de exemplo nos campos'),
    (c('color-gray-100'), note_bg, 4.5, 'aviso de privacidade'),
    (c('color-warning-text'), warn_bg, 4.5, 'aviso de permissão no lote'),
    (c('color-error-text'), error_bg, 4.5, 'mensagens de erro'),
    (c('color-cyan'), deep, 4.5, 'links'),
    (c('color-cyan'), glass, 4.5, 'links nos cartões'),
    (c('color-purple-text'), chip, 4.5, 'chips de origem na árvore'),
    (c('color-gray-300'), group_head, 4.5, 'contagem do grupo'),
    (c('color-white'), group_head, 4.5, 'nome do grupo'),
    (c('color-white'), action_bar, 4.5, 'barra de captura'),
    (c('color-warning-text'), action_bar, 4.5, 'aviso de limite na barra'),
    (c('color-success-text'), glass, 4.5, 'situação "capturada"'),
    (c('color-error-text'), glass, 4.5, 'situação "falhou"'),
    (c('color-cyan'), glass, 4.5, 'situação "capturando"'),
    (c('color-gray-100'), toolbar, 4.5, 'botões de ferramenta do editor'),
    (c('color-white'), tool_on, 4.5, 'ferramenta marcada'),
    (c('color-white'), secondary, 4.5, 'botão secundário'),
    (c('color-gray-100'), glass, 4.5, 'botão discreto'),
    (c('color-error-text'), glass, 4.5, 'botão de apagar/cancelar'),
    (c('color-white'), history_row, 4.5, 'título no histórico'),
    (c('color-gray-300'), history_row, 4.5, 'detalhes no histórico'),
    (c('color-gray-100'), topbar, 4.5, 'menu do topo'),
    (c('color-bg-void'), rgb('#00C4D4'), 4.5, 'botão principal (ponta ciano)'),
    (c('color-bg-void'), mid, 4.5, 'botão principal (meio, onde fica o texto)'),
    (c('color-bg-void'), rgb('#6366F1'), 4.5, 'botão principal (ponta roxa)'),
    (over((0, 240, 255, 0.42), glass), glass, 3.0, 'borda dos campos'),
    (over((0, 240, 255, 0.5), glass), glass, 3.0, 'borda do botão secundário'),
    (c('color-gray-500'), glass, 3.0, 'borda dos botões discretos e ferramentas'),
    (c('color-cyan'), toolbar, 3.0, 'borda da ferramenta marcada'),
    (c('color-error'), glass, 3.0, 'borda do botão de apagar'),
    (over((0, 240, 255, 0.9), glass), glass, 3.0, 'anel de foco do teclado'),
    (rgb('#00F0FF'), over((148, 163, 184, 0.18), glass), 3.0, 'barra de progresso'),
    (c('color-cyan'), glass, 3.0, 'caixa de seleção e opção marcadas (accent-color)'),
]

fail = 0
for fg, bg, need, use in PAIRS:
    r = ratio(fg, bg)
    ok = r >= need
    fail += not ok
    print(f"{'ok ' if ok else 'FALHA'} {r:5.2f}:1 (mín. {need}) {use}")
print(f"\n{len(PAIRS) - fail} de {len(PAIRS)} combinações passam")
sys.exit(1 if fail else 0)
