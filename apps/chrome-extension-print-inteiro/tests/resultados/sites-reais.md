# Roteiro em sites reais: resultado

Executado por script (tests/e2e/run-sites.cjs) no Chrome (/usr/bin/google-chrome) headless, em 2026-12-07T22:37:56.920Z,
com o código do commit 12365e4. Depois dessa execução, mudaram só:
- a devolução da aba ao grupo de abas;
- o atalho ignorado na janela de captura;
- o número decimal na tela do lote;
- o tamanho fixo das miniaturas;
- a cor do título dos cartões.

Nada disso muda os casos abaixo. Como cada mudança foi verificada:
- **grupo de abas:** tem verificação própria na bateria de ponta a ponta
  (`ponta-a-ponta.txt`);
- **decimal, miniaturas e cor dos títulos:** são visuais e aparecem nas imagens da loja,
  geradas depois;
- **atalho na janela de captura:** está em "Não verificado" no README.

Leitura dos resultados:
- **largura da imagem:** a primeira página de cada lote saiu com 960 px de largura e as
  outras com 1280 px, todas com 1440 px de CSS. No Chrome headless, a janela de captura
  e a área desenhada da página têm tamanhos diferentes (ver "Não verificado" no README);
- **blog:** `/news/_dsc0132/` é uma página de anexo do WordPress que entrega uma imagem.
  A extensão marcou "não é página (image/jpeg)" sem abrir, que é o comportamento certo;
- **detalhe "lista descoberta":** junta, sem espaço, o resumo que a tela mostra em
  linhas separadas.

## blog: Blog do WordPress (https://wordpress.org/news/)

| caso | status | detalhe |
| --- | --- | --- |
| captura da página inicial | ok | 1280 × 2838 px, 1 parte(s), 81 links |
| lista descoberta | ok | 2000 páginas; 2.000 páginas encontradas2724 arquivos (PDF, ZIP, imagens, documentos) ficaram de fora29 links para outros sites ficaram de foraA lista parou no limite de 2.000 páginas.Sitemaps lidos: 27 · páginas rastreadas: 0. |
| seleção | ok | /news/_dsc0132, /news/2023/05/people-of-wordpress-stefano-cassone, /news/2023/06/people-of-wordpress-allison-dye (3 selecionadas) |
| captura no computador (lote) | ok | /news/_dsc0132/ not-html image/jpeg / /news/2023/05/people-of-wordpress-stefano-cassone/ 1440px 960×6898 / /news/2023/06/people-of-wordpress-allison-dye/ 1440px 1280×8968 |
| exportar ZIP | ok | wordpress.org_2026-12-07_22-33.zip: 02-news-2023-05-people-of-wordpress-stefano-cassone.png, 03-news-2023-06-people-of-wordpress-allison-dye.png, index.csv |
| exportar PDF | ok | wordpress.org_2026-12-07_22-33.pdf: 3 páginas, 2.3 MB |
| captura no celular (lote) | ok | /news/2023/05/people-of-wordpress-stefano-cassone: 390px de CSS, imagem 1280×41541 |
| cancelar no meio | ok | 1 capturada(s) mantida(s), 1 cancelada(s), 0 com outro motivo; janela de captura fechada: true |
| editor | ok | retângulo + desfoque salvos como revisão 1 |

## loja: Books to Scrape (loja fictícia para testes) (https://books.toscrape.com/)

| caso | status | detalhe |
| --- | --- | --- |
| captura da página inicial | ok | 1280 × 2569 px, 1 parte(s), 73 links |
| lista descoberta | ok | 74 páginas; 74 páginas encontradas |
| seleção | ok | /index.html, /catalogue/a-light-in-the-attic_1000/index.html, /catalogue/category/books_1/index.html (3 selecionadas) |
| captura no computador (lote) | ok | /index.html 1440px 960×1713 / /catalogue/a-light-in-the-attic_1000/index.html 1440px 1280×1156 / /catalogue/category/books_1/index.html 1440px 1280×2284 |
| exportar ZIP | ok | books.toscrape.com_2026-12-07_22-34.zip: 01-index.png, 02-catalogue-a-light-in-the-attic-1000-index.png, 03-catalogue-category-books-1-index.png, index.csv |
| exportar PDF | ok | books.toscrape.com_2026-12-07_22-34.pdf: 4 páginas, 0.7 MB |
| captura no celular (lote) | ok | /index.html: 390px de CSS, imagem 1280×18931 |
| cancelar no meio | ok | 1 capturada(s) mantida(s), 2 cancelada(s), 0 com outro motivo; janela de captura fechada: true |
| editor | ok | retângulo + desfoque salvos como revisão 1 |

## landing: Firefox (página de produto) (https://www.firefox.com/pt-BR/)

| caso | status | detalhe |
| --- | --- | --- |
| captura da página inicial | ok | 1280 × 7823 px, 1 parte(s), 59 links |
| lista descoberta | ok | 2000 páginas; 2.000 páginas encontradas25 links para outros sites ficaram de foraA lista parou no limite de 2.000 páginas.Sitemaps lidos: 23 · páginas rastreadas: 0. |
| seleção | ok | /pt-BR/blog, /pt-BR/browsers/desktop, /pt-BR/channel/android (3 selecionadas) |
| captura no computador (lote) | ok | /pt-BR/blog/ 1440px 960×3692 / /pt-BR/browsers/desktop/ 1440px 1280×2793 / /pt-BR/channel/android/ 1440px 1280×2987 |
| exportar ZIP | ok | www.firefox.com_2026-12-07_22-36.zip: 01-pt-br-blog.png, 02-pt-br-browsers-desktop.png, 03-pt-br-channel-android.png, index.csv |
| exportar PDF | ok | www.firefox.com_2026-12-07_22-36.pdf: 4 páginas, 1.0 MB |
| captura no celular (lote) | ok | /pt-BR/blog: 390px de CSS, imagem 1280×22361 |
| cancelar no meio | ok | 1 capturada(s) mantida(s), 2 cancelada(s), 0 com outro motivo; janela de captura fechada: true |
| editor | ok | retângulo + desfoque salvos como revisão 1 |
