# Roteiro manual em 3 sites públicos reais

Sites escolhidos (públicos, sem login):

| tipo | site | por quê |
| --- | --- | --- |
| blog | https://wordpress.org/news/ | blog grande com sitemaps do domínio inteiro (testa limites e prioridade do caminho) |
| loja | https://books.toscrape.com/ | loja fictícia feita para praticar coleta automatizada (pode rastrear sem incomodar ninguém) |
| landing | https://www.firefox.com/pt-BR/ | página de produto com animações, cabeçalho fixo e muitas imagens |

Cuidados com sites de terceiros: profundidade 1, no máximo 3 páginas por lote, intervalo
padrão entre páginas. O rastreio respeita o `robots.txt`.

## Preparação

1. `npm ci && npm run build` e carregue `dist/` em `chrome://extensions` (modo
   desenvolvedor, "Carregar sem compactação").
2. Fixe o ícone do Print Inteiro na barra.

## Casos (repetir em cada site)

| # | caso | passos | resultado esperado |
| --- | --- | --- | --- |
| 1 | captura da página inicial | abra o site e clique no ícone | abre uma aba com a prévia da página inteira, do topo ao rodapé; cabeçalho fixo só no topo |
| 2 | lista descoberta | "Capturar subpáginas" → profundidade 1 → "Buscar subpáginas" → permitir acesso ao site | lista em árvore por caminho; links de ação, arquivos e outros sites contados como "ficaram de fora"; o grupo do caminho inicial aparece primeiro |
| 3 | seleção | "Desmarcar todas", marque 3 páginas (busca e marcação por grupo funcionam) | contador "3 selecionadas"; botão "Capturar 3 páginas" |
| 4 | captura no computador | largura "Computador (1440 px)", "Capturar 3 páginas" | a aba vai para uma janela de captura; andamento com página atual, quantas faltam e tempo; no fim, a aba volta ao lugar; páginas com motivo quando falham (ex.: "não é página") |
| 5 | exportar ZIP | "Baixar ZIP" | ZIP com `NN-caminho.png` por página e `index.csv` (nº, título, URL, data, situação, arquivos) |
| 6 | exportar PDF | "Baixar PDF" | PDF com sumário clicável, uma página por captura (partes para páginas muito altas), cabeçalho com título, URL e data, marcadores |
| 7 | captura no celular | volte à lista, marque 1 página, largura "Celular (390 px)" e capture | página no layout de celular (largura de 390 px de CSS) |
| 8 | cancelar no meio | marque 3 páginas, capture e clique "Cancelar" depois da primeira | lote "cancelado"; a página já capturada continua na revisão e pode ser exportada; a janela de captura fecha |
| 9 | editor | na revisão, "Abrir" numa página; desenhe um retângulo, desfoque uma área e "Salvar" | edição salva (a original pode voltar com "Voltar à original") |

## Status

A última execução deste roteiro foi feita por script (`node tests/e2e/run-sites.cjs`), no
Chrome headless, com a mesma sequência de cliques. O resultado de cada caso está em
`tests/resultados/sites-reais.md`.

Ninguém conferiu essas telas olhando para elas em tempo real. A conferência foi feita
pelos dados salvos (status, medidas, arquivos exportados validados com `unzip -t` e
`pdfinfo`) e pelos prints gravados durante a execução.
