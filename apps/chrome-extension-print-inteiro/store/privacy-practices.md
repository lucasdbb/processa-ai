# Aba "Práticas de privacidade" (Privacy practices) do painel da Chrome Web Store

O painel pede quatro coisas:
- a descrição do **propósito único**;
- uma **justificativa para cada permissão** declarada no manifest (inclusive as opcionais);
- a declaração de **código remoto**;
- o **uso de dados**.

Referência: https://developer.chrome.com/docs/webstore/cws-dashboard-privacy. Os revisores
leem em inglês, por isso cada campo traz o texto em inglês e a tradução logo abaixo.

## Single purpose (propósito único)

```
Whole Page Shot captures full-page screenshots (the entire scrolling page) of the page the user is on and, on request, of other pages of the same website that the user selects, and saves them on the user's computer as images (PNG/JPEG in a ZIP) or a PDF, with a built-in editor to crop, blur and annotate the captures. Everything is processed locally; nothing is sent anywhere.
```

> Tira prints da página inteira, com rolagem, da página em que o usuário está e, se ele
> pedir, de outras páginas do mesmo site que ele escolher. Salva no computador do usuário
> como imagens (PNG/JPEG num ZIP) ou PDF, com um editor para cortar, desfocar e anotar.
> Tudo é processado localmente e nada é enviado.

## Permission justification (justificativa de cada permissão)

### activeTab

```
When the user clicks the toolbar icon (or presses the keyboard shortcut), the extension captures that tab: it runs its own bundled script there to scroll the page and measure it, and calls chrome.tabs.captureVisibleTab block by block to build the full-page image. For a site batch, the same tab is moved to a dedicated capture window, visits the same-site pages the user selected and is moved back to where it was at the end.
```

> Quando o usuário clica no ícone (ou usa o atalho), a extensão captura aquela aba: roda
> nela o próprio script do pacote para rolar e medir a página e chama
> chrome.tabs.captureVisibleTab bloco a bloco para montar a imagem inteira. Num lote do
> site, a mesma aba vai para uma janela de captura, visita as páginas do mesmo site que o
> usuário escolheu e volta para o lugar no fim.

### scripting

```
Injects the extension's own bundled content script (content.js) into the tab being captured, only when a capture starts, to scroll the page, wait for lazy images, hide repeated fixed headers during the capture (restored afterwards) and read the page's links for the subpage list. No remote code is injected.
```

> Injeta o content script do próprio pacote (content.js) na aba capturada, só quando uma
> captura começa, para rolar a página, esperar imagens preguiçosas, esconder cabeçalhos
> fixos repetidos durante a captura (desfeito depois) e ler os links para a lista de
> subpáginas. Nenhum código remoto é injetado.

### storage

```
chrome.storage.local keeps the user's capture settings (format, width, waits, options). chrome.storage.session keeps the state of a running site batch (which tab and window are in use) so the extension can put the user's tab back if the extension page is closed in the middle of the batch. No page content is stored there.
```

> O chrome.storage.local guarda os ajustes de captura. O chrome.storage.session guarda o
> estado do lote em andamento (qual aba e janela estão em uso), para a extensão devolver a
> aba do usuário se a página da extensão fechar no meio. Nenhum conteúdo de página fica ali.

### unlimitedStorage

```
Captures are stored locally in the extension's IndexedDB until the user deletes them, so they can be reviewed, edited and exported. A batch can hold up to 300 full-page images, which can exceed the default quota. Nothing is uploaded.
```

> As capturas ficam no IndexedDB da extensão até o usuário apagar, para revisar, editar e
> exportar. Um lote pode ter até 300 imagens de página inteira, o que pode passar da cota
> padrão. Nada é enviado.

### Optional host permissions: `<all_urls>` (requested at runtime only)

```
Declared as optional only. The extension never asks for it at install. (1) When the user clicks "Find subpages", it requests access to that one site's origin only (https://example.com/*, or the domain and its subdomains if the user ticked that option) to read robots.txt, the sitemaps and the HTML of the site's pages to list them. These requests use no cookies, and action links such as log out or delete are filtered out before any request. (2) Only when a batch includes subdomain pages, or the user's original tab is no longer available, it requests <all_urls> for the duration of that batch, because chrome.tabs.captureVisibleTab requires <all_urls> or activeTab. The permission is removed at the end of the batch. Both requests are made from a user click, with an explanation shown first.
```

> Declarada só como opcional; nunca é pedida na instalação.
> 1. No clique em "Buscar subpáginas", a extensão pede acesso só à origem daquele site
>    (ou ao domínio e aos subdomínios, se o usuário marcou a opção). Serve para ler o
>    robots.txt, os sitemaps e o HTML das páginas e montar a lista. Esses pedidos não usam
>    cookies, e links de ação são filtrados antes de qualquer pedido.
> 2. Só quando o lote tem páginas de subdomínios, ou a aba de origem não está mais
>    disponível, ela pede `<all_urls>` durante aquele lote, porque
>    `chrome.tabs.captureVisibleTab` exige `<all_urls>` ou `activeTab`. A permissão é
>    retirada no fim do lote.
>
> Os dois pedidos partem de um clique do usuário, com explicação antes.

### Atalho de teclado (não é permissão)

`Alt+Shift+W` vem da chave `commands` do manifest, com o comando reservado
`_execute_action`. Não é permissão e não aparece nesta aba.

## Remote code (código remoto)

Escolher **"No, I am not using remote code"**.
- Todo o JavaScript está no pacote: o fflate 0.8.3 vem empacotado pelo build, e as fontes
  também.
- Não há scripts externos, `eval` nem `new Function`.
- O script `scripts/build-zip.sh` recusa empacotar se encontrar carregamento remoto,
  `eval`, `new Function` ou permissões fora da lista.

## Data usage (uso de dados)

A FAQ de dados do usuário da Web Store pede para declarar o tratamento de dados **mesmo
quando eles ficam só no aparelho**
([User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)).

A extensão trata, sempre no computador do usuário e sem enviar nada:
- **Website content:** imagens das páginas capturadas, títulos, endereços e links;
- **Web history:** os endereços das páginas capturadas, guardados com as capturas.

As capturas podem mostrar dados pessoais que estejam na tela (nome, e-mail, pedidos). A
extensão não lê nem separa esses dados: eles só fazem parte da imagem que o usuário pediu.

1. Na pergunta "What user data do you plan to collect from users now or in the future?",
   marque **Website content** e **Web history**, se o painel considerar o tratamento local.
   Em todo o resto, nada.
2. Marque as três declarações:
   - **I do not sell or transfer user data to third parties, outside of the approved use cases**;
   - **I do not use or transfer user data for purposes that are unrelated to my item's single purpose**;
   - **I do not use or transfer user data to determine creditworthiness or for lending purposes**.
3. **Privacy policy URL:** publicar `store/privacy-policy.html` (por exemplo, no GitHub
   Pages do dono) e colar o endereço.
