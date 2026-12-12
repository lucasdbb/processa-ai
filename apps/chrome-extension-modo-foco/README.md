# Modo Foco: bloqueie sites por um tempo

Extensão do Google Chrome (Manifest V3) que bloqueia os sites escolhidos durante o tempo definido pelo usuário. **Depois de iniciado, o foco não pode ser cancelado, pausado nem encurtado.** Só dá para deixar o bloqueio mais restritivo: adicionar sites e prolongar o tempo.

JavaScript puro, sem framework, sem servidor e sem código remoto. Interface em português (Brasil) e inglês.

Quinta extensão da família, com o mesmo design system da A Nova Advocacia:

| Extensão | Pasta | Para quê |
|---|---|---|
| Biblioteca de Prompts | `apps/chrome-extension` | o que você envia para a IA |
| Cofre de Conhecimento | `apps/chrome-extension-cofre` | o que a IA responde |
| Páginas Salvas | `apps/chrome-extension-paginas` | páginas da web para voltar depois |
| ANA CRM | `apps/chrome-extension-ana-crm` | leads e conversas do WhatsApp Web |
| Modo Foco | `apps/chrome-extension-modo-foco` | tempo sem distração |

## Novidades da versão 1.1.0

- **Visual da A Nova Advocacia.** Fundo Deep Space, ciano elétrico, roxo aurora, cartões de vidro e brilho, fontes Sora e Inter dentro do pacote, e ícones novos com o gradiente da marca. O cabeçalho segue o molde do ANA CRM e os componentes seguem a Páginas Salvas.
- **Anel de progresso** em volta da contagem, no popup e na página de bloqueio.
- **Sugestões de um clique:** WhatsApp Web, Instagram, YouTube, Facebook, X, TikTok e Netflix. Uma sugestão some quando o site já está na lista ou é coberto por ela.
- **Prévia do término** antes de iniciar, por exemplo "50 min · termina às 15:40". Quando o foco passa da meia-noite, aparece "amanhã às".
- **Contador de tentativas.** Cada vez que você tenta abrir um site bloqueado, a extensão soma 1. O popup mostra o total do foco e a página de bloqueio mostra o do site a partir da segunda tentativa. Não contam:
  - recarregar a página de bloqueio;
  - as abas que a própria extensão leva ao bloqueio quando o foco começa.
- **Resumo do último foco.** No fim, o popup mostra a duração, o horário de término e as tentativas bloqueadas. O cartão some quando você o fecha, quando inicia outro foco ou depois de 12 horas.
- **Focos de hoje.** Um selo no cabeçalho mostra, por exemplo, "Hoje: 2 focos · 1 h 15 min".
- **Atalho `Alt+Shift+F`** para abrir o popup, no padrão da família (`Alt+Shift+C` no ANA CRM, `Alt+Shift+S` na Páginas Salvas). Dá para mudar em `chrome://extensions/shortcuts`. O rodapé do popup mostra o atalho em uso.
- **Contagem no título da aba de bloqueio**, por exemplo "49:57 · bloqueado".
- **Página de bloqueio** com seis frases de apoio, sorteadas a cada visita.
- **Contador no ícone** nas cores da marca: texto escuro sobre ciano.
- **Popup sempre dentro dos 600 px** de altura que o Chrome permite. Com mais de 3 sites, a lista rola por dentro.

## Instalar em modo desenvolvedor

1. Abra `chrome://extensions` e ative o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e escolha esta pasta (`apps/chrome-extension-modo-foco`). Deixe-a num lugar permanente.
3. Fixe o ícone do Modo Foco na barra (ícone de quebra-cabeça → alfinete).

Para atualizar depois de mudar o código: clique em ↻ no cartão da extensão em `chrome://extensions`. A lista e um foco em andamento continuam.

## Como usar

1. Clique no ícone (ou `Alt+Shift+F`). Toque numa sugestão ou digite um site, por exemplo `web.whatsapp.com`, `instagram.com` ou o endereço completo `https://www.youtube.com/watch?v=…`. A extensão guarda só o domínio, sem `http(s)://`, sem `www.` e sem o caminho.
2. O Chrome pergunta se a extensão pode acessar **aquele site**. Sem essa permissão, o Chrome não deixa redirecionar o site. Bloquear `instagram.com` bloqueia também `m.instagram.com` e os demais subdomínios.
3. Escolha a duração: 25, 50 ou 90 minutos, ou qualquer valor de 1 a 720 minutos (12 horas). Logo abaixo aparece o horário de término.
4. Clique em **Iniciar foco** e confirme: *"Os sites X e Y ficarão bloqueados até HH:MM. Não dá para cancelar. Iniciar?"*
5. Durante o foco:
   - tentar abrir um site da lista leva à página de bloqueio, com o anel, a contagem regressiva e o horário de término;
   - as abas desses sites que já estavam abertas vão para a página de bloqueio na hora;
   - o ícone mostra o tempo restante;
   - o popup mostra a contagem, a lista travada, as tentativas bloqueadas e as opções de adicionar site e prolongar (+15, +30, +60 min, com confirmação).
6. No horário de término:
   - os bloqueios somem sozinhos e aparece a notificação **"Foco concluído"**;
   - as páginas de bloqueio abertas passam a mostrar "Foco concluído", com um botão para abrir o site;
   - o popup mostra o resumo do foco.

## Design system da A Nova Advocacia

Os tokens e componentes de `src/base.css` vêm da Páginas Salvas. O Modo Foco acrescenta alguns tons de texto que passam no AA, o anel de progresso e o diálogo de confirmação.

| Elemento | Valor | Uso |
|---|---|---|
| Deep Space | `#050B11` | fundo |
| Electric Cyan | `#00F0FF` | destaques, contorno de foco do teclado, anel, contador do ícone |
| Aurora Purple | `#6366F1` | ponta do gradiente. Texto roxo usa `#A5B4FC`, porque o roxo puro não passa no AA |
| Sora | fonte | títulos e contagem regressiva |
| Inter | fonte | textos |

- **Componentes do molde:**
  - cabeçalho com a marca em gradiente (como o do ANA CRM);
  - cartões de vidro, `.input`, `.btn-primary` em pílula com gradiente, `.btn-ghost`, `.chip`, selos `.badge` e teclas `kbd`;
  - linha divisória em gradiente e fundo com dois focos de luz.
- **Só tema escuro,** como as outras extensões da família. A versão 1.0.0 tinha claro e escuro.
- **Contraste (WCAG AA).** `scripts/contrast.py` compõe as cores de vidro sobre o fundo e confere 19 pares:
  - textos com pelo menos 4,5:1. O mais apertado é o texto escuro do botão principal na ponta roxa: 4,59:1;
  - bordas dos campos e do chip marcado com pelo menos 3:1 (critério 1.4.11): 3,20:1 e 5,35:1.
- **Movimento reduzido.** Com `prefers-reduced-motion`, as animações e transições param.
- **Fontes.** Sora e Inter em `fonts/`, as mesmas das outras extensões, sob a SIL Open Font License 1.1. As licenças (`fonts/OFL-Sora.txt` e `fonts/OFL-Inter.txt`, textos oficiais do repositório google/fonts) vão junto no pacote. Nada é baixado da internet.

## Estrutura

```
apps/chrome-extension-modo-foco/
├── manifest.json              # MV3: permissões mínimas, popup, atalho, service worker, página de bloqueio
├── _locales/
│   ├── pt_BR/messages.json    # textos em português (gerados por scripts/messages.py)
│   └── en/messages.json       # textos em inglês
├── icons/                     # 16, 32, 48 e 128 px com o gradiente da marca (scripts/icons.py)
├── fonts/                     # Sora e Inter (woff2) e as licenças OFL
├── src/
│   ├── core.js                # lógica pura: domínios, tempo, tentativas, histórico (testada em Node)
│   ├── background.js          # service worker: regras, alarmes, reconciliação, tentativas, mensagens
│   ├── base.css               # design system da A Nova Advocacia: tokens e componentes
│   ├── popup.html/.css/.js    # popup: sugestões, lista, duração, confirmação, prolongar, resumo
│   ├── blocked.html/.css/.js  # página de bloqueio com anel e contagem regressiva
│   └── i18n.js                # chrome.i18n e formatação no idioma do Chrome
├── tests/
│   ├── core.test.js           # unitários (node --test)
│   ├── e2e/run-e2e.cjs        # ponta a ponta no Chrome (Playwright)
│   └── resultados/            # saída real da última execução dos testes
├── store/                     # pacote da Chrome Web Store
│   ├── listing.md             # nome, resumo e descrição (pt-BR e en)
│   ├── privacy-practices.md   # propósito único, justificativa das permissões, dados
│   ├── privacy-policy.html    # política de privacidade (visual ANA)
│   └── images/<idioma>/       # capturas 1280x800 e imagem promocional 440x280
├── scripts/
│   ├── build-zip.sh           # gera dist/modo-foco-<versão>.zip para a loja
│   ├── messages.py            # gera _locales a partir de uma tabela única
│   ├── icons.py               # gera os ícones
│   ├── store-images.cjs       # gera as imagens da loja a partir da extensão real
│   └── contrast.py            # confere o contraste das cores (WCAG AA)
└── package.json               # só para os testes; não vai no pacote
```

## Permissões

Cada permissão tem uma razão. O texto no formato do painel da Web Store está em [`store/privacy-practices.md`](store/privacy-practices.md).

| Permissão | Para quê | Aviso na instalação |
|---|---|---|
| `declarativeNetRequestWithHostAccess` | Uma regra dinâmica de redirecionamento por site (só `main_frame`) que leva a navegação para `src/blocked.html` durante o foco. Esta variante só age nos sites que o usuário liberou. | nenhum |
| `optional_host_permissions: ["*://*/*"]` | Pedida **na hora, um site por vez** (ex.: `*://*.instagram.com/*`), quando o site entra na lista. É necessária por dois motivos: o redirecionamento exige acesso ao host, e a extensão precisa reconhecer as abas já abertas nesse site (`tab.url`). O acesso é devolvido quando o site sai da lista. Não há `<all_urls>`, nem `host_permissions` fixas, nem a permissão `"tabs"`. | nenhum (o Chrome pergunta por site) |
| `storage` | Em `chrome.storage.local`: a lista de sites, o horário **absoluto** de término, as tentativas do foco, o último foco e o histórico (até 100 focos, sem nomes de sites). Tudo isso sobrevive a fechar o Chrome e à suspensão do service worker. | nenhum |
| `alarms` | Encerrar o foco no horário de término e atualizar o contador do ícone a cada minuto. | nenhum |
| `notifications` | A notificação "Foco concluído". | "Exibir notificações" |

O atalho de teclado vem da chave `commands` do manifest, com o comando reservado `_execute_action`, que abre o popup. Não é uma permissão e não gera aviso. Se outra extensão ou o navegador já usa a combinação, o Chrome não aplica a sugestão. Nesse caso, o rodapé não mostra atalho. ([commands](https://developer.chrome.com/docs/extensions/reference/api/commands))

Base na documentação oficial:

- **Redirecionar exige acesso ao host.** O exemplo de redirecionamento "requires host permission". Sobre `declarativeNetRequestWithHostAccess`: "A permission warning is not shown at install time, but you must request host permissions before you can perform any action on a host." ([declarativeNetRequest](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest))
- **A página de destino precisa ser acessível pela web.** "A declarativeNetRequest rule cannot redirect from a public resource request to a resource that is not web accessible." Por isso `src/blocked.html` está em `web_accessible_resources`. ([mesma página](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest#implementation-web-accessible-resources))
- **Subdomínios.** `requestDomains`: "Sub-domains of the listed domains are also matched." Os domínios precisam estar em punycode, por isso `café.com.br` vira `xn--caf-dma.com.br`.
- **Persistência das regras.** "Dynamic rules persist across browser sessions and extension upgrades."
- **URL das abas.** `Tab.url` "is only present if the extension has the "tabs" permission or has host permissions for the page". ([tabs](https://developer.chrome.com/docs/extensions/reference/api/tabs))
- **Alarmes.** "any missed alarms will fire" ao acordar, e a documentação recomenda "make sure important alarms exists each time your service worker starts up". ([alarms](https://developer.chrome.com/docs/extensions/reference/api/alarms))
- **Cor do texto do contador.** `action.setBadgeTextColor` existe a partir do Chrome 110. O manifest exige o 116. ([action](https://developer.chrome.com/docs/extensions/reference/api/action#method-setBadgeTextColor))

## Como funciona

- **Horário absoluto.** Ao iniciar, a extensão grava `endAt = agora + duração` (milissegundos desde 1970). Nenhum contador em memória: a contagem regressiva é sempre `endAt - Date.now()`, e o anel mostra a fração que falta entre o início e o término.
- **Reconciliação.** A cada início do service worker (abrir o Chrome, alarme, popup aberto), `reconcile()` compara `endAt` com o relógio:
  - antes do término, recria as regras (só se tiverem mudado), o alarme de término e o contador do ícone;
  - depois do término, apaga as regras e os alarmes, guarda o foco no histórico e mostra "Foco concluído".
- **Segunda barreira.** A documentação avisa que o `declarativeNetRequest` "may not include responses that go through a service worker's `onfetch` handler". O WhatsApp Web, por exemplo, tem service worker. Por isso, durante o foco, `tabs.onUpdated` também confere a URL das abas dos sites da lista e as manda para a página de bloqueio. Isso também cobre páginas restauradas do cache de voltar/avançar.
- **Tentativas.** A página de bloqueio pede ao service worker que conte a tentativa só quando a navegação é nova:
  - recarregar não conta. A página confere `performance.getEntriesByType('navigation')[0].type`, que vale `navigate` ou `reload`;
  - as abas que a extensão redireciona ao iniciar trazem `&from=start` no endereço e não contam;
  - se a regra do Chrome e a segunda barreira pegarem a mesma navegação, ela conta uma vez só: o service worker ignora um segundo pedido da mesma aba em menos de 2 s.
- **Histórico.** No fim de cada foco, o service worker guarda início, término, duração, número de sites e total de tentativas, sem os nomes dos sites, e mantém só os 100 focos mais recentes. O selo "Hoje" soma os focos que começaram no dia de hoje.
- **O service worker é a única autoridade.** O popup só pede. São recusados no service worker, não só escondidos na tela:
  - remover site durante o foco;
  - iniciar de novo com tempo menor;
  - prolongar com valor zero ou negativo;
  - qualquer pedido de cancelar.

  O service worker também só aceita mensagens das páginas da própria extensão.
- **Prolongar** soma ao término atual: nunca encurta. O término fica no máximo 12 horas à frente de agora.

### Decisão: `use_dynamic_url` fica desligado

A documentação de `web_accessible_resources` oferece `use_dynamic_url`, que troca o endereço fixo `chrome-extension://<id>/…` por um que muda a cada sessão. A ideia é que os sites não descubram quais extensões estão instaladas.

Nos testes desta versão (Chrome for Testing 153), ligar a opção quebrou o bloqueio: o redirecionamento do `declarativeNetRequest` para a página de bloqueio passou a dar `ERR_BLOCKED_BY_CLIENT`. Por isso ela continua desligada, que é o padrão.

Consequência: um site pode tentar carregar `chrome-extension://<id>/src/blocked.html` e assim descobrir que o Modo Foco está instalado. Ele não fica sabendo da lista de sites nem do foco.

## Limites conhecidos

Uma extensão não tem como impedir que o próprio usuário desfaça o bloqueio. Estes limites aparecem também na página de bloqueio e no rodapé do popup:

- **Desativar ou remover a extensão** em `chrome://extensions` desfaz o bloqueio. Retirar o acesso a um site em "Acesso ao site" também libera aquele site; o popup avisa quando isso acontece.
- **Outro navegador** ou **outro perfil do Chrome** não são afetados.
- **Aba anônima:** a extensão não roda lá por padrão. Para bloquear também no anônimo, ative "Permitir no modo anônimo" nos detalhes da extensão. O próprio usuário pode desativar isso depois.
- **Relógio do computador:**
  - *atrasar o relógio nunca encurta o foco*. O término é um horário fixo, e com o relógio atrasado o foco dura mais. Essa é a mitigação aplicada, e os testes unitários a conferem;
  - *adiantar o relógio* faz o foco terminar antes. Sem um servidor de hora, que a missão descarta, não há como a extensão distinguir isso de tempo que passou de verdade com o computador desligado.
- **Sites dentro de outros sites** (iframes, ex.: vídeo do YouTube incorporado num blog) não são bloqueados: a regra vale para a navegação principal (`main_frame`), como pede a especificação.
- A lista aceita até 200 sites.

## Testes

```bash
cd apps/chrome-extension-modo-foco

# unitários: domínios, tempo, tentativas e histórico (Node 20+)
npm test

# ponta a ponta no Chrome (cerca de 3 minutos: espera focos de 1 minuto acabarem)
npm i playwright   # em qualquer pasta
CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules node tests/e2e/run-e2e.cjs

# contraste das cores (WCAG AA)
python3 scripts/contrast.py
```

**Última execução** (saída completa em [`tests/resultados/`](tests/resultados/)):

- unitários: 18 testes, 18 passaram, 0 falharam;
- ponta a ponta: 91/91 verificações passaram, em pt-BR, no Google Chrome for Testing 153.0.8010.12 sem interface (headless);
- contraste: os 19 pares de cor dentro do AA (`tests/resultados/contraste.txt`).

Como o teste de ponta a ponta funciona:

- **Sites simulados.** O próprio teste serve as páginas de `web.whatsapp.com`, `instagram.com` etc. (Playwright), sem acessar a internet. Ele confere que a requisição ao site bloqueado **nem chega a sair**: quem bloqueia é a regra do Chrome.
- **Permissão.** O Chrome sem interface não deixa clicar no pedido de permissão. Por isso a cópia testada recebe a permissão de host já na instalação. O código chama `chrome.permissions.request` do mesmo jeito, e o Chrome responde "concedido" sem perguntar.
- **Reiniciar.** "Fechar e reabrir o Chrome" fecha o navegador de fato e o abre de novo com o mesmo perfil.
- **Visual e altura.** O teste confere o fundo Deep Space e se as fontes Sora e Inter carregaram. Também mede o popup em 360x600 em quatro estados: vazio, com 2 sites, em foco e com o resumo.

### Roteiro manual

Faça no Chrome normal, com interface, a extensão carregada em modo desenvolvedor e um foco curto (1 a 2 minutos).

| # | Caso | Passos | Esperado | Status |
|---|---|---|---|---|
| 1 | WhatsApp Web em aba já aberta | Abra `web.whatsapp.com`. Adicione `web.whatsapp.com` e inicie um foco de 2 min. | A aba aberta vai para a página de bloqueio na hora. | Verificado no teste automático. A conferir no Chrome com interface, com o WhatsApp Web de verdade. |
| 2 | WhatsApp Web em aba nova | Com o foco ativo, abra uma aba nova e digite `web.whatsapp.com`. | Página de bloqueio com anel, contagem e "Liberado às HH:MM". | Verificado no teste automático. A conferir com o site real. |
| 3 | Subdomínio | Com `instagram.com` na lista e o foco ativo, abra `m.instagram.com`. | Página de bloqueio de instagram.com. | Verificado no teste automático. |
| 4 | Fechar e reabrir o Chrome | Com o foco ativo, feche todas as janelas do Chrome (no Mac, Cmd+Q) e abra de novo. | Os sites continuam bloqueados; o popup mostra a contagem certa. | Verificado no teste automático (navegador fechado e reaberto com o mesmo perfil). Reiniciar o computador não foi testado. |
| 5 | Foco de 1 minuto termina sozinho | Inicie um foco de 1 min e espere. | No horário, o site volta a abrir, aparece "Foco concluído" e a página de bloqueio aberta muda para "Foco concluído". | Verificado no teste automático (terminou 0 s depois do horário). A notificação foi criada pela API; a exibição no sistema não foi vista. |
| 6 | Remover site e encurtar durante o foco | Durante o foco, procure o × de remover e uma forma de reduzir o tempo. | Não há botões para isso. Os pedidos diretos ao service worker são recusados. | Verificado no teste automático (interface e pedidos diretos). |
| 7 | Adicionar site e prolongar durante o foco | Durante o foco, adicione `facebook.com` e clique em +15 min. | O site entra na lista e já fica bloqueado. O término avança 15 min, com confirmação. | Verificado no teste automático. |
| 8 | Lista vazia | Sem nenhum site, abra o popup. | "Iniciar foco" desativado, com o aviso "Adicione pelo menos um site para iniciar". | Verificado no teste automático. |
| 9 | Domínio inválido | Digite `instagram`, `chrome://extensions`, `192.168.0.1` ou deixe vazio. | Mensagem clara para cada caso; nada entra na lista. | Verificado no teste automático. |
| 10 | Reabrir depois do término | Inicie 1 min, feche o Chrome, espere passar o horário e abra de novo. | Os sites abrem, as regras somem e aparece "Foco concluído". | Verificado no teste automático. |
| 11 | Pedido de permissão | Adicione um site novo. | O Chrome pergunta só por aquele site; recusar mostra "Sem a permissão…". | Não verificado: o Chrome sem interface não mostra o pedido. |
| 12 | Contador de tentativas | Durante o foco, abra `instagram.com` duas vezes e recarregue a página de bloqueio. | "Você já tentou abrir instagram.com 2 vezes neste foco." Recarregar não soma. O popup mostra o total. | Verificado no teste automático. |
| 13 | Resumo e focos de hoje | Deixe um foco de 1 min terminar e abra o popup. | Cartão "Foco concluído" com duração, horário e tentativas; selo "Hoje: 1 foco · 1 min". | Verificado no teste automático. |
| 14 | Sugestões | Com a lista vazia, clique em "+ YouTube". | `youtube.com` entra na lista e a sugestão some. | Verificado no teste automático. |
| 15 | Atalho de teclado | Aperte `Alt+Shift+F` numa aba qualquer. | O popup abre. | Não verificado: o Chrome sem interface não abre o popup pelo teclado. O teste confere só que o atalho está registrado (`chrome.commands.getAll`) e aparece no rodapé. |
| 16 | Popup cabe na tela | Com o resumo visível e 3 sites ou mais, abra o popup. | Nada é cortado; a lista rola por dentro. | Verificado no teste automático (600 px, zoom 100%, Linux). Outras escalas de tela não testadas. |

## Publicação na Chrome Web Store

O dono da conta publica. Nada foi publicado e nenhuma conta foi criada.

1. Gere o pacote: `sh scripts/build-zip.sh`, que cria `dist/modo-foco-1.1.0.zip` com `manifest.json`, `_locales`, `icons`, `fonts` e `src`. O script recusa o pacote se o `manifest.json` tiver `host_permissions` ou `key`, ou se faltar uma fonte ou licença.
2. Crie o item no painel do desenvolvedor e envie o `.zip`.
3. **Ficha da loja:** textos de [`store/listing.md`](store/listing.md); imagens de `store/images/pt-BR/` e `store/images/en/`.
4. **Práticas de privacidade:** textos de [`store/privacy-practices.md`](store/privacy-practices.md).
   - Mudou desde a 1.0.0: a FAQ da Web Store pede declarar o uso de dados **mesmo quando eles ficam só no aparelho**.
   - Agora a orientação é marcar *Web history* (veja o arquivo).
5. **Política de privacidade:** publique [`store/privacy-policy.html`](store/privacy-policy.html) num endereço público (ex.: GitHub Pages) e informe o link.

## Não verificado

- **Chrome com interface.** Os testes rodaram no Google Chrome for Testing 153, sem interface e com perfil temporário. Não foi aberto um Chrome comum com janela.
- **Pedido de permissão.** O diálogo do Chrome pedindo acesso ao site não foi visto nem clicado. Também não foi testado o caso de o popup fechar enquanto o Chrome pergunta; para esse caso, o service worker adiciona o site quando a permissão chega.
- **Atalho `Alt+Shift+F` abrindo o popup.** Só o registro do atalho foi conferido. Conflito com atalhos do sistema operacional ou de outras extensões não foi testado.
- **WhatsApp Web real e outros sites reais.** Os sites foram simulados. A segunda barreira (navegação servida pelo service worker do site) foi testada tirando as regras à força, não com o service worker de verdade do WhatsApp.
- **Reiniciar o computador e a suspensão (sleep).** Só fechar e reabrir o navegador foi testado.
- **Exibição da notificação no sistema operacional.** Só a criação pela API foi conferida.
- **Aba anônima.** Não testada.
- **Mudança de relógio.** Testada só na lógica (unitários), não alterando o relógio da máquina.
- **Aparência no Windows e no macOS.** Fontes, vidro e altura do popup foram conferidos só no Linux, com zoom de 100%.
- **Leitor de tela.** Não testado. Foram conferidos marcação acessível, teclado (Enter e Esc), foco visível e contraste.
- **Painel da Web Store.** Os campos de privacidade seguem a documentação e a imagem do formulário publicada nela (de 2020). O painel atual não foi aberto, e a aprovação depende da Google.

## Versões

**1.1.0** (7 de dezembro de 2026)
- Design system da A Nova Advocacia: cores, fontes Sora e Inter no pacote, cartões de vidro, ícones novos, página de bloqueio e imagens da loja refeitas.
- Novos recursos:
  - anel de progresso;
  - sugestões de um clique;
  - prévia do término;
  - contador de tentativas;
  - resumo do último foco e focos de hoje;
  - atalho `Alt+Shift+F`;
  - contagem no título da aba.
- O popup cabe nos 600 px em todos os estados medidos.
- Orientação de privacidade da Web Store corrigida: declarar *Web history*.

**1.0.0** (7 de dezembro de 2026)
- Primeira versão: bloqueio por tempo sem volta, reconciliação ao abrir o Chrome, segunda barreira, notificação de fim, pt-BR e inglês.
