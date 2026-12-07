# Ficha da Chrome Web Store: Print Inteiro (Whole Page Shot)

Textos para a aba **Ficha da loja** (Store listing) do painel do desenvolvedor.

- O **nome** e o **resumo** vêm do `manifest.json`, pelos arquivos
  `public/_locales/<idioma>/messages.json`, chaves `extName` e `extDescription`. Eles
  estão repetidos abaixo para conferência.
- A **descrição** é colada no painel, uma por idioma.
- O script `scripts/messages.py` confere dois limites: nome com até 75 caracteres e
  resumo com até 132.

Nome, textos e ícone são próprios: nenhum trecho foi copiado da ficha de outra extensão
de captura de tela.

- **Categoria sugerida:** Produtividade > Ferramentas (Productivity > Tools).
- **Idioma principal:** Português (Brasil). Segundo idioma: Inglês.

## Português (Brasil)

**Nome (41 caracteres):**
Print Inteiro: página e site em PNG e PDF

**Resumo (123 caracteres):**
Capture a página inteira, com rolagem, e as subpáginas do site em lote. Salve em PNG, JPEG, ZIP ou PDF e edite. Tudo local.

**Descrição:**

```
Tire o print da página inteira, do topo ao rodapé, com um clique. E, se quiser, capture de uma vez outras páginas do mesmo site.

Página inteira na hora
• Clique no ícone (ou use Alt+Shift+W) e a página atual é capturada inteira, com rolagem.
• Carrega antes as imagens que só aparecem ao rolar.
• Cabeçalhos e barras fixas não se repetem pela imagem.
• Páginas que rolam por dentro (webmails, apps) também são capturadas.
• Páginas muito altas viram partes numeradas ("parte 1 de 3").

Subpáginas do site, em lote
• Encontra as páginas do mesmo site pelos links da página, pelo mapa do site (sitemap.xml) e por um rastreio leve, com profundidade de 1 a 5.
• Mostra a lista em árvore (/blog, /produtos...), com busca e seleção por grupo.
• Deixa de fora, sem abrir: links de ação (sair, excluir, cancelar, carrinho), arquivos e outros sites.
• Largura de computador (1440 px), tablet (768 px) ou celular (390 px), com espera extra por página.
• Acompanhe o andamento: página atual, quantas faltam e tempo restante. Pause, continue ou cancele: o que já foi capturado fica.
• Páginas com erro, que pedem login ou demoram mais de 30 s ficam marcadas com o motivo, e o lote segue.

Exporte do seu jeito
• ZIP com uma imagem por página (PNG ou JPEG), nomes tirados do endereço e um index.csv com número, título, endereço e data.
• PDF único com sumário clicável, uma página por endereço, cabeçalho com título, endereço e data, e marcadores.

Editor embutido
• Corte, desfoque ou pixelize dados sensíveis, e destaque com setas, retângulos, elipses, linhas e texto.
• Desfazer e refazer, cores e espessuras.
• Funciona em imagens muito altas sem travar.
• Também dá para usar só com o teclado.

Privacidade
• Tudo acontece no seu computador: sem servidor, sem conta, sem análise de uso.
• As capturas ficam guardadas na extensão até você apagar.
• A busca de subpáginas não usa a sua sessão e nunca envia formulários.
• Atenção: as capturas mostram o que você vê na tela, inclusive dados da sua conta. Revise antes de compartilhar.

Permissões
• Capturar a aba onde você clicou no ícone. Não pede acesso a todos os sites na instalação.
• Acesso ao site, só quando você busca subpáginas, e só àquele site.
• Acesso a todos os sites, só durante um lote com subdomínios, devolvido no fim.
```

## English

**Name (45 characters):**
Whole Page Shot: page and site to PNG and PDF

**Summary (131 characters):**
Capture the full scrolling page and chosen subpages of the same site in a batch. Save as PNG, JPEG, ZIP or PDF and edit. All local.

**Description:**

```
Take a screenshot of the whole page, from top to footer, in one click. And, if you want, capture other pages of the same site in one go.

Full page, right away
• Click the icon (or press Alt+Shift+W) and the current page is captured in full, with scrolling.
• Images that only load on scroll are loaded first.
• Fixed headers and bars don't repeat down the image.
• Pages that scroll inside an area (webmail, apps) are captured too.
• Very tall pages become numbered parts ("part 1 of 3").

Site subpages, in a batch
• Finds pages of the same site from the page's links, the sitemap (sitemap.xml) and a light crawl, with a depth of 1 to 5.
• Shows the list as a tree (/blog, /products...), with search and selection by group.
• Leaves out, without opening them: action links (log out, delete, cancel, cart), files and other sites.
• Desktop (1440 px), tablet (768 px) or mobile (390 px) width, with an extra wait per page.
• Follow the progress: current page, how many are left and time remaining. Pause, resume or cancel: what was captured stays.
• Pages with errors, that require login or take more than 30 s are marked with the reason, and the batch goes on.

Export your way
• ZIP with one image per page (PNG or JPEG), file names from the address and an index.csv with number, title, address and date.
• One PDF with a clickable table of contents, one page per address, a header with title, address and date, and bookmarks.

Built-in editor
• Crop, blur or pixelate sensitive data, and highlight with arrows, rectangles, ellipses, lines and text.
• Undo and redo, colors and thickness.
• Works on very tall images without freezing.
• Also usable with the keyboard only.

Privacy
• Everything happens on your computer: no server, no account, no analytics.
• Captures stay stored in the extension until you delete them.
• The subpage search doesn't use your session and never submits forms.
• Note: captures show what you see on screen, including your account data. Review them before sharing.

Permissions
• Captures the tab where you clicked the icon. No access to all sites at install.
• Access to the site only when you search for subpages, and only to that site.
• Access to all sites only during a batch with subdomains, given back at the end.
```

## Imagens

Em `store/images/pt-BR/` e `store/images/en/`, geradas por `scripts/store-images.cjs`
com o site de teste local, sem marcas de terceiros. São capturas de 1280 × 800 da
interface e uma promo pequena de 440 × 280. O ícone de 128 × 128 (arte de 96 px + margem
de 16 px) está em `public/icons/icon-128.png`. Medidas conforme
https://developer.chrome.com/docs/webstore/images.
