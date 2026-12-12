# Print Inteiro (Whole Page Shot)

Extensão do Chrome (Manifest V3) que tira o print da **página inteira**, com rolagem, da
página atual **e** das subpáginas do mesmo site que você escolher. Entrega um ZIP de
imagens (PNG ou JPEG + `index.csv`) ou um PDF único com sumário clicável, e tem um editor
embutido (cortar, desfocar, pixelar, seta, retângulo, elipse, linha, texto).

Tudo acontece no seu computador: não há servidor, conta, análise de uso nem envio de dados.

- Nome na loja: **Print Inteiro: página e site em PNG e PDF** (pt-BR) e
  **Whole Page Shot: page and site to PNG and PDF** (en).
- Versão: 1.0.0. Chrome 116 ou mais novo.
- Atalho: `Alt+Shift+W` (sugerido; dá para mudar em `chrome://extensions/shortcuts`).

## Como usar

1. Abra a página e clique no ícone do Print Inteiro (ou use o atalho). A página é
   capturada na hora, do topo ao rodapé, e o resultado abre numa aba: prévia, **Baixar
   PNG/JPEG/PDF**, **Editar** e **Capturar subpáginas**.
2. Em **Capturar subpáginas**:
   - a extensão junta os links da página, o `sitemap.xml` (inclusive índice e `.gz`,
     achados pelo `robots.txt`) e um rastreio leve (profundidade 1 a 5, padrão 2);
   - mostra a lista em árvore por caminho (`/blog`, `/produtos`...), com busca, marcar
     ou desmarcar tudo, marcar por grupo e o contador de selecionadas;
   - o limite padrão é de 50 páginas por lote (máximo 300), com aviso acima de 100.
3. Ajuste o lote:
   - formato: PNG, JPEG (com qualidade) ou PDF;
   - largura: computador 1440, tablet 768 ou celular 390 px;
   - espera extra por página (padrão 1,5 s);
   - esconder cabeçalhos fixos repetidos (ligado);
   - tentar fechar o banner de cookies (desligado).

   Depois clique em **Capturar N páginas**.
4. Acompanhe o lote:
   - página atual, quantas faltam e tempo estimado;
   - **Pausar**, **Continuar** e **Cancelar**: cancelar entrega o que já foi capturado;
   - páginas com erro, que pedem login ou passam de 30 s ficam como "falhou", com o
     motivo, e o lote segue.
5. Revise a grade de miniaturas. Abra qualquer página no editor, recapture as que
   falharam, remova as que não quer e exporte:
   - **ZIP**: um arquivo por página, com o nome tirado do caminho (`03-blog-post-x.png`),
     mais o `index.csv` com nº, título, URL e data;
   - **PDF**: uma página por URL, com cabeçalho (título, URL e data da captura), sumário
     clicável no começo e marcadores.

## Estrutura

```
apps/chrome-extension-print-inteiro/
├── README.md                      este arquivo
├── package.json                   scripts: build, typecheck, test, test:e2e, test:pacote, package
├── public/                        copiado como está para dist/
│   ├── manifest.json              MV3: activeTab, scripting, storage, unlimitedStorage; <all_urls> opcional
│   ├── _locales/{pt_BR,en}/       textos (gerados por scripts/messages.py)
│   ├── icons/                     16, 32, 48, 128 (gerados por scripts/icons.py)
│   ├── fonts/                     Sora e Inter (OFL)
│   └── licenses/                  licenças de terceiros (fflate, fontes)
├── src/
│   ├── app.html                   página da extensão (resultado, subpáginas, lote, editor)
│   ├── app/                       telas: início, resultado, subpáginas, lote; permissões; CSS
│   ├── background/service-worker.ts  clique no ícone → captura; arrumação se a página fechar
│   ├── capture/
│   │   ├── engine.ts              motor: rolar, capturar (captureVisibleTab), costurar em partes
│   │   ├── stitch.ts              contas das partes (puro)
│   │   ├── throttle.ts            fila de no máximo 2 capturas por segundo (puro)
│   │   ├── window.ts              janela de captura, largura (janela/zoom), devolução da aba
│   │   └── runner.ts              lote: conferência prévia, prazo de 30 s, motivos, pausa, cancelar
│   ├── content/page.ts            script injetado na página capturada (vira dist/content.js)
│   ├── discovery/                 url.ts (normalizar/filtrar), robots.ts, sitemap.ts, discover.ts, tree.ts
│   ├── editor/                    model.ts (operações, desfazer), render.ts (só a área visível), editor-view.ts
│   ├── export/                    names.ts, csv.ts, zip.ts (fflate, volumes), pdf.ts (escrita em fluxo), exporter.ts
│   └── shared/                    tipos, ajustes, banco local (IndexedDB), textos
├── scripts/                       build.mjs, build-zip.sh, messages.py, icons.py, contrast.py, store-images.cjs
├── store/                         ficha da loja (pt-BR e en), privacidade, justificativas, imagens
├── docs/ROTEIRO-MANUAL.md         roteiro manual em 3 sites reais, com o status de cada caso
└── tests/
    ├── unit/                      testes em Node (Vitest)
    ├── fixture/server.cjs         site de teste local
    ├── e2e/                       Chrome de verdade: run-e2e.cjs, run-pacote.cjs, run-sites.cjs
    └── resultados/                saídas reais das últimas execuções
```

## Instalar em modo desenvolvedor

Precisa de Node 20 ou mais novo.

```sh
cd apps/chrome-extension-print-inteiro
npm ci
npm run build          # gera dist/
```

No Chrome, abra `chrome://extensions`, ligue o **Modo do desenvolvedor**, clique em
**Carregar sem compactação** e escolha a pasta `dist/`. Fixe o ícone na barra para usar.

Outros comandos:

| comando | o que faz |
| --- | --- |
| `npm test` | testes unitários (Vitest) |
| `npm run typecheck` | TypeScript estrito (código da extensão sem tipos do Node) |
| `npm run test:e2e` | ponta a ponta no Chrome com o site de teste local (precisa de `CHROME_PATH` ou do Chromium do Playwright) |
| `npm run package` | build + pacote `pacote/print-inteiro-1.0.0.zip`, com travas contra erro de manifesto |
| `npm run test:pacote` | abre o `.zip` do pacote no Chrome e confere que carrega e captura |
| `python3 scripts/messages.py` | regenera `_locales` (os dois idiomas com as mesmas chaves) |
| `python3 scripts/icons.py` | regenera os ícones (precisa do Pillow) |
| `node tests/e2e/run-sites.cjs` | roteiro nos 3 sites reais (precisa de internet) |

## Testes e resultados

```sh
npm test                      # unitários (Vitest), menos de 1 s
npm run typecheck             # TypeScript estrito
python3 scripts/contrast.py   # contraste AA

# no Chrome de verdade: o Playwright não está nas dependências (para não baixar navegadores)
npm i playwright              # em qualquer pasta; usa o Chrome/Chromium da máquina
npm run build
CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules npm run test:e2e     # ~6 min
sh scripts/build-zip.sh
CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules npm run test:pacote  # ~20 s
CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules npm run test:sites   # internet, ~10 min
```

Ferramentas externas usadas pelos testes:
- `unzip`, para conferir os ZIPs;
- `pdfinfo` e `pdftotext` (poppler-utils), para conferir os PDFs;
- Pillow, só para regenerar os ícones.

Nos testes daqui, as versões foram Playwright 1.63, Chrome for Testing 153 e Node 22.

As saídas reais estão em `tests/resultados/`. Últimas execuções, todas passando:
- em 09/12/2026: 87 unitários, 111 verificações de ponta a ponta, 11 do pacote e 38 pares
  de cor;
- em 07/12/2026: 27 casos em sites reais (ver a nota no arquivo sobre a versão do código).

O que cada arquivo cobre:

- `unitarios.txt`: Vitest. Cobre normalização e deduplicação de URLs, filtro de links
  perigosos, robots.txt, sitemap (comum, índice e `.gz`), descoberta contra um site falso
  que registra cada pedido, árvore e seleção, nomes de arquivo, `index.csv`, ZIP (conferido
  com `unzip -t`), PDF (aberto pelo pdf.js e pelo `pdfinfo`), costura em partes, fila de
  capturas, modelo do editor e textos nos dois idiomas.
- `ponta-a-ponta.txt`: Chrome headless com o site de teste (`tests/fixture/server.cjs`).
  Cobre cabeçalho fixo, imagens preguiçosas, página de 40.000 px, rolagem interna, página
  larga, iframe, banner de cookies, link de logout nunca pedido, 404, página lenta,
  login, outro site, arquivo, lote com pausa e cancelamento, ZIP e PDF, celular, editor,
  subdomínios e interface em inglês. Também cobre a aba que volta para o grupo de abas, a
  página que sai do site por JavaScript (o lote pede o acesso de novo, inclusive num lote
  seguinte na mesma aba) e a página da extensão fechada no meio do lote (o service worker
  arruma a janela). As cores dos pixels são conferidas.
- `pacote.txt`: o `.zip` da loja carregado sem nenhuma permissão extra.
- `tipos.txt` e `contraste.txt`: TypeScript estrito e as 38 combinações de cor (WCAG AA).
- `sites-reais.md`: o roteiro de `docs/ROTEIRO-MANUAL.md` executado por script em 3 sites
  públicos (blog, loja, landing).

Nos testes, o diálogo de permissão do Chrome não aparece (modo headless). No lugar dele,
o manifesto de teste já traz a permissão que a pessoa concederia (ver "Não verificado").

## Como a captura funciona: opção A, e por que não a B

A missão pedia para escolher entre:

- **A**: janela dedicada visível, rolando a página e costurando as capturas da área
  visível (`chrome.tabs.captureVisibleTab`);
- **B**: `chrome.debugger` + `Page.captureScreenshot` do DevTools Protocol.

**Escolhida: A.** Motivos, com as fontes:

1. **A B exige permissão obrigatória com aviso forte.** `debugger` está entre as
   permissões que **não podem ser opcionais**
   ([Permissions API](https://developer.chrome.com/docs/extensions/reference/api/permissions)).
   Na instalação, ela mostra "Access the page debugger backend" e "Read and change all
   your data on all websites"
   ([lista de permissões](https://developer.chrome.com/docs/extensions/reference/permissions-list)).
   Isso quebraria duas regras da missão: "Permissões mínimas" e "Nada de `<all_urls>`
   obrigatório".
2. **A A funciona com o `activeTab`.** `captureVisibleTab` exige `<all_urls>` **ou**
   `activeTab` ([tabs API](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-captureVisibleTab)).
   O `activeTab` vem do clique no ícone ou do atalho, não mostra aviso, vale enquanto a
   aba navega no **mesmo site** e é retirado quando ela vai para outro site ou fecha
   ([activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)).
3. **O limite de 2 capturas por segundo é documentado**
   (`MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND = 2`, tabs API). A extensão respeita isso
   com uma fila de pelo menos 520 ms entre capturas (`src/capture/throttle.ts`) e, se
   ainda estourar, espera 1 s e tenta de novo.

Como a A foi montada:

- **Página atual:** o clique no ícone captura na própria aba, na largura da janela.
- **Modo site:**
  - a aba onde você clicou (com o `activeTab`) vai para uma **janela de captura
    própria** (`chrome.windows.create` com `tabId`), percorre as páginas escolhidas,
    uma por vez, e no fim volta ao endereço, à janela e à posição de antes. O teste de
    ponta a ponta confere isso;
  - antes de navegar, cada página passa por uma **conferência prévia** (`HEAD`, sem
    navegar). Redirecionamento para outro site, erro HTTP e arquivo ficam marcados sem
    abrir a página, porque navegar para outro site faria o Chrome retirar o `activeTab`;
  - se mesmo assim a aba sair do site (redirecionamento por JavaScript), o lote pausa e
    pede, num clique, a permissão opcional `<all_urls>`, que é devolvida no fim.
- **Subdomínios**, ou aba de origem fechada: uma aba nova numa janela de captura, com
  `<all_urls>` pedido na hora, com explicação, e devolvido no fim do lote. Se você já
  tinha liberado "em todos os sites", fica como estava.
- **Largura:** a extensão tenta ajustar a janela; se o sistema não deixar (tela menor
  que 1440 px, por exemplo), usa o zoom só daquela aba. É o `setZoom` com escopo
  `per-tab`, que vale só para a aba e é reiniciado a cada navegação, por isso é
  reaplicado em cada página ([tabs API, ZoomSettingsScope](https://developer.chrome.com/docs/extensions/reference/api/tabs#type-ZoomSettingsScope)).
- **A página inteira** (`src/content/page.ts` + `src/capture/engine.ts`):
  1. esconde as barras de rolagem;
  2. rola até o fim para carregar imagens preguiçosas (inclusive `loading="lazy"` e
     carregadores por JavaScript) e volta ao topo;
  3. captura bloco a bloco (com colunas se a página for mais larga que a janela, até 4);
  4. costura em canvas de até 16.384 px de altura;
  5. guarda cada parte como PNG no IndexedDB e libera a memória.

  Elementos **sticky** ficam no lugar natural (aparecem uma vez); elementos **fixos** de
  cima só aparecem no primeiro bloco, e os de baixo só no último. Quando o documento não
  rola mas uma área interna rola (webmails, apps), essa área é capturada inteira.
- **Páginas muito altas** viram várias partes (`-parte-1-de-3.png` no ZIP e "parte 1 de
  3" no PDF). Uma página de PDF vai até 14.400 pt de altura; acima disso, a mesma
  imagem é dividida em páginas, sem repetir os bytes.
- **Falhas:** cada página que falha fica marcada com o motivo e o lote segue:
  - tempo esgotado (30 s);
  - erro do site (código HTTP);
  - pede login (redirecionou para uma página de entrar);
  - levou para outro site;
  - não é página (arquivo);
  - não abriu.

## Por que o PDF usa um gerador próprio (e não pdf-lib ou jsPDF)

A missão sugeria pdf-lib ou jsPDF para o PDF, e JSZip ou fflate para o ZIP. O ZIP usa o
fflate. O PDF usa um gerador próprio e pequeno (`src/export/pdf.ts`), por causa da
memória em lotes grandes:

- **pdf-lib:** conferido no código-fonte, `PDFDocument.save()` devolve um
  `Promise<Uint8Array>` com o arquivo inteiro (`serializeToBuffer`), e as imagens
  embutidas ficam guardadas no documento até lá. Num lote de 300 páginas inteiras,
  isso significa segurar todas as imagens e mais um buffer do tamanho do PDF ao mesmo
  tempo.
- **jsPDF:** a mesma checagem não foi feita.
- **Gerador próprio:** escreve em fluxo. Cada página vira JPEG, é escrita no Blob de
  saída e sai da memória antes da próxima. Ele só usa o necessário do formato: imagens
  JPEG (DCTDecode), texto em Helvetica, links (`/Link` com `/Dest` e `/URI`) e marcadores
  (`/Outlines`).

Para compensar a ausência de uma biblioteca testada, o PDF gerado é validado em todo
teste por dois leitores independentes: o pdf.js e o `pdfinfo`/`pdftotext` (poppler). Os
testes conferem número de páginas, tamanhos, texto, links do sumário, destinos e
marcadores.

## Permissões

| permissão | por quê | aviso na instalação |
| --- | --- | --- |
| `activeTab` | capturar a aba onde você clicou no ícone (ou usou o atalho) e rodar o script de rolagem nela | nenhum |
| `scripting` | injetar `content.js` na página que está sendo capturada (rolar, medir, esconder fixos, ler os links) | nenhum |
| `storage` | ajustes (`chrome.storage.local`) e o contexto do lote em andamento (`chrome.storage.session`), para arrumar a janela se a página da extensão fechar | nenhum |
| `unlimitedStorage` | guardar as capturas no IndexedDB do computador sem esbarrar na cota (um lote de 300 páginas altas passa de alguns GB) | nenhum |
| acesso ao site (opcional, na hora) | ler `robots.txt`, sitemaps e o HTML das páginas na busca de subpáginas, e a conferência prévia do lote. Pedido só para a origem do site (`https://site/*`, ou o domínio e os subdomínios se a opção estiver ligada), com explicação, no clique em "Buscar subpáginas" | pedido do Chrome no momento |
| `<all_urls>` (opcional, na hora) | só para o modo de aba nova (subdomínios, aba de origem fechada) ou quando o lote perde o acesso no meio; devolvida no fim do lote | pedido do Chrome no momento |
| `commands` (não é permissão) | atalho `_execute_action` (`Alt+Shift+W`) | nenhum |

Avisos conferidos na [lista de permissões](https://developer.chrome.com/docs/extensions/reference/permissions-list):
`activeTab`, `scripting`, `storage` e `unlimitedStorage` não têm aviso. Os pedidos
opcionais seguem a [Permissions API](https://developer.chrome.com/docs/extensions/reference/api/permissions):
só durante um gesto do usuário, e `optional_host_permissions` permite pedir origens
descobertas em tempo de execução.

**Não pedidas:**
- `downloads`, que mostraria "Manage your downloads": o download sai por um link
  `<a download>` na página da extensão;
- `tabs`, que mostraria "Read your browsing history": o endereço da aba vem do
  `activeTab` ou da permissão do site;
- `debugger` (ver acima).

## Privacidade

- Nada sai do computador: sem servidor, sem análise de uso, sem conta. As capturas ficam
  no IndexedDB da extensão até você apagar, na tela inicial ("Apagar" ou "Apagar tudo").
- A busca de subpáginas faz pedidos `GET` **sem cookies** (`credentials: 'omit'`): ela
  nunca age como você logado, então nada que ela abre mexe na sua conta. Links de ação
  (sair, excluir, cancelar, descadastrar, carrinho, links com token de ação) e arquivos
  ficam fora **antes** de qualquer pedido. O teste de ponta a ponta confirma que `/sair`,
  `/logout` e `/conta/excluir` nunca recebem pedido. A extensão nunca envia formulários.
- A captura usa a sua aba, então mostra o que você vê, inclusive dados da sua conta. A
  interface avisa isso em todas as telas de resultado ("revise antes de compartilhar").
- O conteúdo das páginas capturadas é tratado como dado: títulos e endereços entram na
  tela só como texto, nunca como HTML ou instrução.

## Limites conhecidos

- **Sites que bloqueiam rastreio:**
  - com `robots.txt` inacessível, erro 403/429 ou proteção contra robôs, a lista fica com
    os links da página e o que der do sitemap;
  - o rastreio respeita o `Disallow` do `robots.txt`, e páginas proibidas continuam na
    lista se aparecerem como link;
  - se o `robots.txt` não responder, o rastreio é pulado (RFC 9309).
- **Páginas atrás de login:**
  - a busca não usa sua sessão, então só encontra essas páginas pelos links da página
    capturada;
  - a captura usa sua sessão (a própria aba). Uma página que redireciona para "entrar"
    fica como "pede login".
- **Conteúdo que muda a cada carregamento** (carrosséis, anúncios, animações, contadores):
  cada bloco é capturado num momento diferente, e emendas podem não bater. A espera extra
  ajuda; a extensão não congela animações.
- **Rolagem infinita:** a captura para em 250 telas (aviso "a página continuava
  crescendo").
- **Iframes** com rolagem própria entram como aparecem na tela.
- **Áreas com rolagem interna:** só a maior delas. O que fica ao lado dela aparece só na
  primeira tela.
- **Elementos fixos que ocupam mais de 60% da tela** (fundos, camadas) ficam como estão.
  Cabeçalhos que só ficam fixos depois de rolar são achados de novo a cada 8 blocos.
- **Banners de cookies** dentro de iframes de outro site não podem ser clicados.
- **Largura de celular** muda só o layout responsivo: o site não é avisado de que é um
  celular (não há emulação de aparelho, porque isso exigiria `debugger`).
- **Tela mais estreita que a largura escolhida:** a página é reduzida com o zoom da aba e
  a imagem sai com menos pixels (a largura em px de CSS continua a pedida).
- **Páginas do Chrome** (`chrome://`), Chrome Web Store e o leitor de PDF não deixam
  extensões rodarem script: só a parte visível, ou nada, com aviso.
- **Grupo de abas:** a aba de origem volta para o grupo em que estava. Se ela era a única
  aba do grupo, o Chrome desfaz o grupo quando ela vai para a janela de captura, e ela
  volta para a mesma posição, fora de grupo. Recriar o grupo com nome e cor exigiria a
  permissão `tabGroups`, que mostra aviso.
- **A janela de captura precisa ficar visível**, ao lado ou na frente. Se ela for coberta
  ou minimizada, o Chrome para de pintar a página e o lote espera (botão "Mostrar a
  janela de captura").
- **ZIP acima de ~3,9 GB** vira vários arquivos (o fflate não grava ZIP64).
- **No PDF:**
  - as imagens são JPEG (qualidade do lote);
  - o cabeçalho usa Helvetica sem fonte embutida, e letras fora do alfabeto latino viram
    "?" (os marcadores mostram o título completo).
- **Sites com rotas por `#`** (`/#/pagina`) não têm subpáginas detectáveis, porque o `#` é
  removido na normalização.

## Não verificado

- **Diálogo de permissão do Chrome:** os testes usam manifestos com a permissão já
  concedida (headless não mostra o diálogo). O código chama `chrome.permissions.request`
  sempre como primeira coisa do clique.
- **Janela de captura coberta ou minimizada** (detecção de aba escondida, botão "Mostrar a
  janela de captura"): o Chrome headless nunca esconde janelas.
- **Ajuste real do tamanho da janela:** o headless ignora tamanhos de janela, então os
  testes exercitaram só o caminho do zoom da aba. Por isso, num mesmo lote, páginas
  saíram com resoluções diferentes (ver `tests/resultados/sites-reais.md`).
- **Telas de alta densidade** (devicePixelRatio 2) de verdade, Windows e macOS: tudo rodou
  no Linux, headless, com densidade 1.
- **ZIP acima de 4 GB:** a divisão em volumes foi testada com limite pequeno (unitário),
  não com 4 GB reais.
- **Leitores de tela** (NVDA, VoiceOver): a marcação foi feita para eles (rótulos,
  regiões vivas, foco), mas não foi testada com um leitor real.
- **Banners de cookies reais** (OneTrust, Cookiebot e outros): o clique foi testado só no
  banner do site de teste.
- **Atalho apertado dentro da janela de captura** durante um lote: o service worker
  ignora a aba que está num lote, mas o teste automático não consegue simular esse
  clique na janela de captura.
- **Barra de aviso de depuração do Chrome:** o argumento de que `chrome.debugger` mostra
  essa barra não aparece na documentação consultada e **não** foi usado na escolha A/B.
- **Publicação na Chrome Web Store:** não publicada e sem conta de desenvolvedor, por regra
  da missão.
