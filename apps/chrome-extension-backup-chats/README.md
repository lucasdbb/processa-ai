# Backup de Chats para WA

Extensão do Google Chrome (Manifest V3) que exporta **em lote**, para o computador do usuário, as conversas, as mídias e os contatos que ele já acessa na própria conta do WhatsApp Web. Tudo é feito no navegador: nada é enviado para servidores.

> **Aviso:** extensão independente, sem vínculo com o WhatsApp ou com a Meta. O nome e o ícone não usam a marca nem o logo do WhatsApp; os textos citam o "WhatsApp Web" só para dizer com o que ela funciona.

Sexta extensão da família, com o design system da A Nova Advocacia:

| Extensão | Pasta | Para quê |
|---|---|---|
| Biblioteca de Prompts | `apps/chrome-extension` | o que você envia para a IA |
| Cofre de Conhecimento | `apps/chrome-extension-cofre` | o que a IA responde |
| Páginas Salvas | `apps/chrome-extension-paginas` | páginas da web para voltar depois |
| ANA CRM | `apps/chrome-extension-ana-crm` | leads e conversas do WhatsApp Web no CRM |
| Modo Foco | `apps/chrome-extension-modo-foco` | tempo sem distração |
| Backup de Chats para WA | `apps/chrome-extension-backup-chats` | backup de conversas e contatos do WhatsApp Web |

A referência de funcionalidade foi a ficha do SaveMyChat na Chrome Web Store. Nenhum código, nome, ícone ou texto dele (nem de outra extensão de terceiros) foi copiado: código, nome, textos e visual são próprios.

## O que a versão 1.0.0 faz

1. **Backup de conversas em lote**
   - lista as conversas individuais e os grupos, com busca e "selecionar todas";
   - período: tudo, ou de/até;
   - formatos: HTML para leitura offline com visual de chat, XLSX ou JSON. Dá para marcar vários;
   - "incluir mídias": fotos, figurinhas, vídeos e áudios que o WhatsApp Web já carregou vão para a pasta `midias/` da conversa, e o HTML aponta para eles por caminho local;
   - saída: um `.zip` por exportação, com uma pasta por conversa e um relatório.
2. **Exportação de contatos**
   - números das conversas individuais e membros dos grupos, em XLSX, CSV, JSON e VCF (vCard 3.0);
   - campos: nome disponível, telefone, conversa de origem, tipo (individual ou grupo) e função no grupo (admin ou membro);
   - números repetidos são juntados automaticamente.
3. **Progresso em tempo real**
   - mostra a conversa sendo lida, quantas faltam e o resultado ou erro de cada uma;
   - "Cancelar exportação" para de forma limpa e entrega o que já foi feito.

Fase 2 (nuvem, sincronização e link) não está implementada. A seção [Fase 2](#fase-2-o-que-exigiria) diz o que ela exigiria.

## Regras de produto (como foram aplicadas)

- **Só leitura.** A extensão só clica para:
  - abrir uma conversa;
  - abrir o painel de dados do contato ou do grupo;
  - abrir "Ver todos" da lista de membros;
  - expandir "Ler mais".

  Ela nunca digita, envia, apaga, encaminha ou marca mensagens, e nunca entra nem sai de grupos.
- **Mensagens não lidas.** Abrir uma conversa com mensagens não lidas as marcaria como lidas no WhatsApp. Por isso, essas conversas aparecem bloqueadas na lista, com o selo "não lida" e uma explicação, e são puladas se ficarem não lidas durante a exportação.
- **Estado da tela.** No fim, a extensão volta para a conversa que estava aberta. Se nenhuma estava, ela fecha a que abriu, para mensagens novas não serem marcadas como lidas sem ninguém olhando.
- **Ritmo humano.** O histórico é carregado rolando a conversa para cima, com pausas variadas (±20%). A velocidade é configurável:

  | Ritmo | Pausa entre rolagens | Espera no topo (busca de mensagens antigas) | Máximo de buscas por minuto | Pausa entre conversas |
  |---|---|---|---|---|
  | Calmo | 0,9 s | 3,5 s | 17 | 4 s |
  | Normal | 0,55 s | 2,2 s | 27 | 2,5 s |
  | Rápido | 0,3 s | 1,3 s | 46 | 1,5 s |

  Nada é pedido em massa aos servidores: quem busca as mensagens antigas é o próprio WhatsApp Web, quando a conversa chega ao topo, uma busca por vez.
- **Privacidade.**
  - Tudo é processado no navegador: leitura no content script, montagem do `.zip` num documento offscreen da própria extensão, gravação com `chrome.downloads`.
  - Nenhum dado sai do computador. Não há analytics, telemetria nem código remoto.
- **Marca.** O nome é "Backup de Chats para WA" ("Chat Backup for WA"). O ícone é próprio: um balão com seta de download, no gradiente da ANA. O aviso de independência aparece no painel, no HTML exportado, no LEIA-ME, na ficha e na política.
- **Uso responsável.** Antes da primeira exportação de contatos, um aviso curto pede respeito à privacidade de terceiros e à LGPD, sem uso para disparo em massa. O usuário marca "Entendi" e confirma uma vez; a data fica salva.

## Instalar em modo desenvolvedor

```bash
cd apps/chrome-extension-backup-chats
npm ci          # instala o build e as bibliotecas (SheetJS vem do CDN oficial da SheetJS, fixado em 0.20.3)
npm run build   # gera dist/
```

1. Abra `chrome://extensions` e ative o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e escolha a pasta `apps/chrome-extension-backup-chats/dist`.
3. Abra o WhatsApp Web e clique no ícone da extensão (ou `Alt+Shift+E`): o painel lateral abre ao lado.

Depois de mudar o código: `npm run build` e ↻ no cartão da extensão. Se o WhatsApp Web já estava aberto antes de instalar ou atualizar, o painel pede para recarregar a aba.

## Como usar

1. **Conversas**: marque as conversas (busca e "selecionar todas"), escolha período, formatos, "incluir mídias" e o ritmo, e clique em **Exportar N conversas**.
2. Mantenha a aba do WhatsApp Web **aberta e visível**:
   - o Chrome desacelera abas escondidas e o WhatsApp para de desenhar a conversa;
   - se a aba for escondida, a exportação pausa e avisa;
   - o painel pode ser fechado: a exportação continua e o progresso volta ao reabrir.
3. No fim, o `.zip` vai para a pasta Downloads. **Mostrar o arquivo** abre a pasta.
4. **Contatos**: na aba Contatos, marque as conversas e os grupos, escolha os formatos e exporte. Na primeira vez aparece o aviso de uso responsável.

### O que vem no .zip

```
backup-chats-2026-12-07_15-30.zip
├── LEIA-ME.txt
├── relatorio.txt / relatorio.json      o que foi exportado, o que ficou de fora e por quê
└── conversas/
    └── Ana Souza/
        ├── conversa.html                leitura offline, visual de chat (ANA), mídias por caminho local
        ├── conversa.xlsx                uma linha por mensagem
        ├── conversa.json                dados estruturados (formato "chat-backup/1")
        └── midias/imagem-0001.jpg, figurinha-0002.webp, ...

contatos-chats-2026-12-07_15-40.zip
├── contatos.xlsx / contatos.csv / contatos.json / contatos.vcf
└── relatorio.txt / relatorio.json
```

Com a interface em inglês, os nomes ficam em inglês (`chats/`, `chat.html`, `media/`, `report.txt`, `README.txt`).

- **HTML:** todo texto da conversa é escapado, e a política de segurança do arquivo (`script-src 'none'`) impede scripts. Mostra separadores de dia, autor colorido nos grupos, respostas, mensagens apagadas e a situação de cada mídia que não veio.
- **JSON:** as chaves são em inglês, estáveis em qualquer idioma: `timestamp` (ISO com fuso), `from_me`, `author`, `type`, `text`, `quoted_text` e `media` (`status`, `file`, `mime`, `name`, `bytes`).
- **XLSX (SheetJS):** colunas Data, Hora, Data e hora (ISO), Autor, Enviada por você, Tipo, Mensagem, Resposta a, Arquivo de mídia e Situação da mídia.
  - Toda célula é texto: nada vira fórmula.
  - Texto acima de 32.767 caracteres (limite do Excel) é cortado com aviso; o completo fica no HTML e no JSON.
- **CSV:** RFC 4180 com BOM UTF-8 e vírgula como separador.
  - Toda célula vai entre aspas. O Excel em português separa CSV por `;`, e sem aspas um nome como `x;=1+1` viraria duas células, a segunda uma fórmula.
  - Células que começam com `=`, `+`, `-` ou `@` ganham um apóstrofo, porque nomes vêm de outras pessoas. Telefones (`+5511…`) ficam como estão.
  - No Excel em português, o CSV abre numa coluna só: use o XLSX, ou Dados › De Texto/CSV.
- **VCF:** vCard 3.0 gerado à mão (RFC 2426).
  - Escapa `\ , ;` e quebras de linha e dobra as linhas em 75 octetos sem partir caracteres UTF-8.
  - Contatos sem número ficam fora do VCF e são contados no relatório.
- **Situação das mídias:**
  - `saved`: salva;
  - `unavailable`: a tela mostrava, mas o arquivo expirou, foi apagado ou a URL foi revogada;
  - `not-loaded`: o WhatsApp Web nunca carregou o arquivo (ex.: áudio não tocado, documento não baixado);
  - `thumbnail-only`: só havia a miniatura;
  - `skipped`: opção desligada.

## Arquitetura

```
painel lateral ──(runtime)──▶ service worker ──(tabs.sendMessage)──▶ content script (aba do WhatsApp Web)
 (src/sidepanel)            (src/background)                          src/content: adapter + leitor
                                   │  cria e coordena                         │ porta "job:<id>" (dados lidos,
                                   ▼                                          │ mídias em pedaços base64)
                          documento offscreen ◀───────────────────────────────┘
                          (src/offscreen)  → camada de exportação (src/export): linha do tempo,
                                             HTML/JSON/XLSX/CSV/VCF, relatório, .zip em fluxo
                                           → camada de saída (src/output): ByteSink → Blob
                                   ▲
                    service worker ┘ chrome.downloads.download(blob: URL do offscreen)
```

- **Leitura (`src/content/`).**
  - `adapter.ts` é o **único** arquivo com seletores e regras da tela do WhatsApp.
  - `reader.ts` faz o trabalho: lista as conversas rolando a lista virtual, abre uma por vez, sobe o histórico em ritmo humano, lê as mídias pelas URLs `blob:` que a própria tela criou e manda tudo ao offscreen em lotes.
- **Exportação (`src/export/`).** Código puro, sem nenhuma API do Chrome, testado em Node.
  - `ExportJob` recebe os eventos da leitura, monta a linha do tempo de cada conversa e escreve os formatos.
  - `ZipWriter` grava o `.zip` em fluxo com o fflate, um arquivo por vez. Cada mídia entra no `.zip` só quando está inteira.
- **Saída (`src/output/sink.ts` + service worker).**
  - A exportação só conhece `ByteSink`. Na v1, `BlobSink` junta os pedaços em Blobs de ~8 MB, que o Chrome tira da memória do script.
  - O service worker entrega o arquivo com `chrome.downloads`.
  - Na fase 2, outro `ByteSink` pode mandar os mesmos pedaços para a nuvem sem mudar a exportação.
- **Por que um documento offscreen.** O service worker não tem `URL.createObjectURL`. O offscreen tem (motivo `BLOBS`). E, fora da aba, o trabalho sobrevive ao fechamento da aba do WhatsApp: entrega o que já foi lido, com a conversa do meio marcada como incompleta. ([offscreen](https://developer.chrome.com/docs/extensions/reference/api/offscreen))
- **Memória.** Mensagens de uma conversa ficam na memória só até ela terminar. Mídias passam uma por vez. O `.zip` vai para Blobs aos poucos. Conversas grandes não montam uma string gigante: HTML e JSON saem em pedaços.

## Estrutura

```
apps/chrome-extension-backup-chats/
├── package.json, package-lock.json     build e testes (não vão no pacote)
├── tsconfig.json, vitest.config.ts
├── public/                             copiado como está para dist/
│   ├── manifest.json
│   ├── _locales/{pt_BR,en}/messages.json   (gerados por scripts/messages.py)
│   ├── icons/                          16, 32, 48, 128 (scripts/icons.py)
│   ├── fonts/                          Sora, Inter e licenças OFL
│   └── licenses/                       licenças do SheetJS (Apache 2.0) e do fflate (MIT)
├── src/
│   ├── content/    adapter.ts (seletores), reader.ts (leitura), media.ts, banner.ts, index.ts
│   ├── export/     job.ts, timeline.ts, html.ts, json.ts, tables.ts (XLSX/CSV/VCF), contacts.ts,
│   │               report.ts, names.ts, labels.ts, zip.ts
│   ├── output/     sink.ts (camada de saída)
│   ├── offscreen/  offscreen.html, offscreen.ts
│   ├── background/ service-worker.ts
│   ├── sidepanel/  sidepanel.html, sidepanel.ts, sidepanel.css, base.css (design system ANA)
│   └── shared/     types.ts, protocol.ts, parse.ts, pace.ts, i18n.ts
├── tests/
│   ├── unit/       formatos, datas, contatos, VCF, ZIP, trabalho de exportação (Vitest)
│   ├── fixture/    whatsapp-falso.html (página falsa com a estrutura do WhatsApp Web)
│   ├── e2e/        run-e2e.cjs (Chrome de verdade + página falsa) e run-pacote.cjs (o .zip da loja)
│   └── resultados/ saída real da última execução
├── store/          ficha, práticas de privacidade, política, imagens
└── scripts/        build.mjs, build-zip.sh, messages.py, icons.py, contrast.py, store-images.cjs
```

## Permissões

| Permissão | Para quê | Aviso na instalação |
|---|---|---|
| `host_permissions: https://web.whatsapp.com/*` | O content script roda só nesse endereço e lê a página. Também permite achar a aba pelo endereço (`tabs.query` com `url`). Não há `<all_urls>` nem a permissão `tabs`. | "Ler e alterar seus dados em web.whatsapp.com" |
| `sidePanel` | Interface no painel lateral, ao lado do WhatsApp Web | nenhum |
| `downloads` | Salvar o `.zip` em Downloads e mostrá-lo na pasta | "Gerenciar seus downloads" |
| `offscreen` | Montar o `.zip` com Blob e `URL.createObjectURL` | nenhum |
| `storage` | Preferências e a data do aviso (`local`); progresso da exportação (`session`, some ao fechar o Chrome) | nenhum |

Justificativas no formato do painel: [`store/privacy-practices.md`](store/privacy-practices.md).

Base na documentação oficial:

- **Offscreen.**
  - Motivo `BLOBS`: "needs to interact with Blob objects (including URL.createObjectURL())".
  - Só pode haver um documento aberto por vez.
  - O exemplo oficial confere a existência com `runtime.getContexts()`.
  - [offscreen](https://developer.chrome.com/docs/extensions/reference/api/offscreen)
- **Painel lateral.** `sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` abre o painel pelo ícone; o caminho padrão fica em `side_panel.default_path`. Chrome 114+. ([sidePanel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel))
- **Downloads.** `filename` é relativo à pasta Downloads, e "paths containing back-references ".." will cause an error". `conflictAction: 'uniquify'` evita sobrescrever. ([downloads](https://developer.chrome.com/docs/extensions/reference/api/downloads))
- **Atalho.** `_execute_action` na chave `commands`.
  - Se a combinação já estiver em uso, o Chrome não a aplica. `Alt+Shift+B` foi descartado no teste: o Chrome não aplicou, e é o atalho da barra de favoritos.
  - [commands](https://developer.chrome.com/docs/extensions/reference/api/commands)
- **Dados locais também são declarados** na Web Store (FAQ de dados do usuário, pergunta 3). Veja `store/privacy-practices.md`.

## O adapter: o que foi conferido na página real

Sem uma conta real conectada, não dá para ver a tela de conversas do WhatsApp Web daqui. O que foi feito:

1. **Código de produção do WhatsApp Web (07/12/2026).** A página pública (`https://web.whatsapp.com/`, sem login) foi aberta no Chromium sem interface. O WhatsApp mostrou "atualize o Chrome", mas já tinha baixado 9 scripts (13,6 MB, pacote `pt_BR`). Neles aparecem, em uso:
   - no módulo `WAWebCopyPasteCopyable.react`: a classe `copyable-text` e os atributos `data-pre-plain-text`, `data-plain-text` e `data-app-text-template`;
   - em `WAWebCopyPasteSelectable.react`: a classe `selectable-text` e o `data-testid` "selectable-text" (ou "select-all selectable-text"), por isso o seletor `[data-testid~="selectable-text"]`;
   - `#app` e os `data-testid` da tela de entrada: `wa-web-loading-screen`, `wa-web-startup-splash-logo` e `link-device-qr-code`;
   - os atributos `data-icon`, `data-tab` e `aria-selected`, e o texto "Mensagem apagada".
2. **Estrutura de nov/2026 já usada pela extensão ANA CRM** deste repositório (marcada `[ana-crm]` no adapter):
   - `#pane-side`, `#main`, linhas `role="row"`, `data-id`;
   - `data-testid` `conversation-info-header-chat-title`, `tail-out`, `msg-meta`, `author` e `quoted-message`;
   - mensagens longe da tela vazias.

   **Não foi conferida numa conta real nesta versão.**
3. **Alternativas genéricas** (marcadas `[reserva]`): atributos de acessibilidade e a estrutura antiga.

O que não apareceu nos scripts baixados, porque a tela de conversas só carrega depois do login, ficou sem conferência:
- a lista de conversas e as linhas de mensagem;
- os ícones de mídia;
- o painel "Dados do contato/grupo";
- a lista "Ver todos" dos membros.

Uma tentativa de abrir a página com outro identificador de navegador, para passar da tela "atualize o Chrome", foi bloqueada pela política desta sessão e não foi repetida.

## Como atualizar o adapter quando o WhatsApp Web mudar

O WhatsApp Web muda com frequência. A extensão foi feita para **parar com um aviso claro em vez de exportar dados incompletos**. Quando isso acontecer:

1. **Veja qual parte quebrou.** O painel mostra "O WhatsApp Web mudou" e a parte não reconhecida; o `relatorio.txt` traz o "Detalhe técnico". As partes possíveis:

   | Parte | Quando aparece |
   |---|---|
   | `lista-de-conversas` | sem `#pane-side` (e equivalentes) depois de 25 s com a página carregada e sem QR code |
   | `itens-da-lista` | a lista existe, mas nenhuma linha tem nome reconhecível |
   | `conversa` | a conversa abriu, mas `#main` não existe |
   | `mensagens` | linhas com hora, mas sem `data-id`; ou nenhuma linha em 5 s |
   | `rolagem` | não achou o elemento que rola as mensagens |
   | `conteudo-das-mensagens` | três leituras com mensagens, nenhuma reconhecível |
   | `datas-das-mensagens` | mais de 80% das mensagens sem data (nem `data-pre-plain-text`, nem separador de dia + hora) |
   | `dados-do-contato` | o painel de dados não abriu ou não mostra telefone/membros |

2. **Abra o WhatsApp Web, inspecione** (F12) a parte e compare com `SEL` no início de `src/content/adapter.ts`. Cada parte tem uma lista de seletores em ordem de preferência. Acrescente o novo no começo da lista, sem apagar os antigos, para continuar funcionando com contas que ainda não receberam a mudança.
3. **Regras que não estão em seletores** também ficam no adapter:
   - expressões de texto: mensagem apagada, mídia expirada, "Ler mais", "N membros", "Admin do grupo";
   - a detecção de mídia por `data-icon`/`data-testid` (`detectMedia`);
   - a leitura das linhas de membro (`readMemberRows`).
4. **Atualize a página falsa** (`tests/fixture/whatsapp-falso.html`) para imitar a estrutura nova e rode `npm test` e o teste de ponta a ponta.
5. Aumente `ADAPTER_VERSION` e a versão do `manifest.json`, gere o pacote e publique.

## Testes

```bash
cd apps/chrome-extension-backup-chats
npm ci
npm test                 # unitários (Vitest): formatos, datas, contatos, VCF, ZIP, trabalho de exportação
npm run typecheck        # TypeScript sem erros
python3 scripts/contrast.py   # contraste AA do painel e do HTML exportado

# ponta a ponta (Chrome de verdade + página falsa no endereço do WhatsApp Web), ~10 minutos
npm run build
npm i playwright   # em qualquer pasta; use o Chrome/Chromium da máquina
CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules node tests/e2e/run-e2e.cjs

# o pacote da loja: descompacta o .zip num perfil limpo e faz uma exportação curta
sh scripts/build-zip.sh
CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules node tests/e2e/run-pacote.cjs
```

**Última execução** (saída completa em [`tests/resultados/`](tests/resultados/)): ver a seção [Resultados](#resultados).

A página falsa (`tests/fixture/whatsapp-falso.html`) imita a **estrutura** do WhatsApp Web, não o visual. Ela tem:
- lista e mensagens que só são desenhadas perto da tela (as mensagens longe ficam vazias);
- mensagens antigas carregadas ao chegar no topo, com espera;
- separadores "HOJE", "ONTEM", dia da semana e data;
- mensagens nos formatos de nov/2026 e antigo;
- mídias criadas como `blob:`, incluindo uma URL revogada (mídia apagada) e uma "mídia expirada";
- figurinha, vídeo só com miniatura, áudio e documento não carregados;
- mensagem apagada, resposta, "Ler mais" e emoji em imagem;
- grupo com autores e avisos, grupo com 230 membros ("Ver todos"), conversa com 5.200 mensagens;
- conversa não lida, dois contatos com o mesmo nome e dois que só diferem no acento ("Jose Lima" e "José Lima");
- modos com seletor quebrado de propósito (`?quebrar=itens|mensagens|datas`).

Ela também registra quais conversas foram abertas, para o teste conferir que nenhuma não lida foi aberta.

## Resultados

Execução de 07/12/2026, em Linux, com Node 22.23.5. A saída completa de cada comando está em [`tests/resultados/`](tests/resultados/).

| Verificação | Resultado | Saída |
|---|---|---|
| Unitários (Vitest 5.1.2): formatos, datas, contatos, VCF, ZIP e trabalho de exportação | **62/62** | [`unitarios.txt`](tests/resultados/unitarios.txt) |
| TypeScript (`tsc --noEmit`, 7.0.2) | **sem erros** | [`typecheck.txt`](tests/resultados/typecheck.txt) |
| Contraste do painel e do HTML exportado (`scripts/contrast.py`) | **42/42 pares dentro do AA** | [`contraste.txt`](tests/resultados/contraste.txt) |
| Ponta a ponta: Chrome for Testing 153.0.8010.12 sem interface, extensão de `dist/`, página falsa no endereço do WhatsApp Web | **101/101** | [`ponta-a-ponta.txt`](tests/resultados/ponta-a-ponta.txt) |
| Pacote: o `.zip` de `scripts/build-zip.sh` (30 arquivos) carregado num perfil limpo, com uma exportação | **8/8** | [`pacote.txt`](tests/resultados/pacote.txt) |

Medidas da execução de ponta a ponta, todas na página falsa e no ritmo Rápido:

- **Conversa de 5.200 mensagens:** 148 s, com 13 cargas de mensagens antigas e 401 rolagens. Saíram as 5.200 mensagens, sem repetir, em ordem e com data.
- **Período de 8 dias:** 208 mensagens (8 × 26). A leitura parou no início do período, com 1 carga de mensagens antigas.
- **Cancelamento no meio:** o `.zip` saiu com 356 mensagens da conversa em andamento, marcada como incompleta. A conversa seguinte ficou como "não lida (a exportação parou antes)".
- **Aba fechada no meio:** o `.zip` saiu com as 223 mensagens já lidas, e a conversa ficou marcada como incompleta.
- **Seletor quebrado de propósito** (`itens-da-lista`, `mensagens` e `datas-das-mensagens`):
  - o aviso "O WhatsApp Web mudou" apareceu no painel, com a parte não reconhecida;
  - nos dois casos que acontecem durante a exportação (`mensagens` e `datas-das-mensagens`), nenhuma conversa pela metade entrou no `.zip`.
- **Contatos:**
  - 229 membros do grupo de 230 (você fica de fora) e 155 cartões VCF;
  - repetidos juntados, admins marcados;
  - 79 membros sem número visível, contados no relatório.
- **Regra de leitura:** nenhuma conversa não lida foi aberta, e a conversa aberta pela extensão foi fechada no fim.

Os tempos valem para a página falsa. No WhatsApp Web real, dependem de quanto histórico o WhatsApp entrega e da conexão. O ritmo Normal e o Calmo são mais lentos de propósito.

## Roteiro manual (conta de teste)

Faça numa conta de teste, no Chrome com interface, com a extensão carregada de `dist/`.

| # | Caso | Passos | Esperado | Status |
|---|---|---|---|---|
| 1 | Conversa curta | Exporte uma conversa com ~20 mensagens, HTML+XLSX+JSON, com mídias | Pasta da conversa com os três arquivos e `midias/`; HTML abre offline com as fotos | Verificado na página falsa. **Não verificado** numa conta real. |
| 2 | Conversa com 5 mil mensagens ou mais | Exporte uma conversa longa no ritmo Normal | Todas as mensagens que o WhatsApp Web carregar, em ordem, com data; relatório diz "chegou ao início da conversa" | Verificado na página falsa (5.200 mensagens, ritmo Rápido). **Não verificado** numa conta real. |
| 3 | Grupo com 200 membros ou mais | Aba Contatos, marque o grupo, exporte | Todos os membros pelo "Ver todos"; admins marcados; você fora da lista | Verificado na página falsa (230 membros). **Não verificado** numa conta real. |
| 4 | Mídia apagada ou expirada | Exporte uma conversa antiga com fotos que o WhatsApp mostra como indisponíveis | A exportação não trava; a mídia aparece como "indisponível" no HTML e no relatório | Verificado na página falsa (URL revogada e aviso "não está mais disponível"). **Não verificado** numa conta real. |
| 5 | Cancelar no meio | Comece a exportar várias conversas e clique em Cancelar exportação | Para em segundos; o `.zip` sai com as conversas prontas e a do meio marcada como incompleta | Verificado na página falsa. |
| 6 | Seletor quebrado de propósito | Mude um seletor em `SEL` (ex.: `messageNode` para `'[data-x]'`), faça o build e exporte | Painel: "O WhatsApp Web mudou" com a parte; nenhuma conversa pela metade no `.zip` | Verificado na página falsa com `?quebrar=itens`, `mensagens` e `datas`. |
| 7 | Fechar a aba durante a exportação | Comece a exportar uma conversa longa e feche a aba do WhatsApp Web | O `.zip` sai com o que já foi lido; painel: "a aba do WhatsApp Web foi fechada" | Verificado na página falsa. |
| 8 | Conversa não lida | Deixe uma conversa com mensagem não lida e abra o painel | Bloqueada na lista, com explicação; nunca é aberta | Verificado na página falsa. **Não verificado** numa conta real (inclusive se o selo de não lida é reconhecido). |
| 9 | Aba escondida | Durante a exportação, troque de aba | A exportação pausa e avisa; volta ao reabrir a aba | **Não verificado:** o Chrome sem interface não esconde abas como o Chrome normal. |
| 10 | Atalho | `Alt+Shift+E` com o WhatsApp Web aberto | O painel lateral abre | **Não verificado:** só o registro do atalho foi conferido. |
| 11 | Leitor de tela | Navegue pelo painel com NVDA/VoiceOver | Abas, caixas e progresso anunciados | **Não verificado.** Foram conferidos teclado, foco visível, nomes acessíveis e contraste. |

## Limites conhecidos

- **Só o que o WhatsApp Web mostra.**
  - Histórico antigo que só está no celular não entra; o relatório diz até onde a leitura chegou.
  - Mídias que o WhatsApp Web nunca carregou ficam listadas como "não carregada": a extensão não toca áudios nem baixa documentos para isso. Tocar um áudio marcaria a mensagem de voz como ouvida.
  - Vídeos entram só se já tiverem sido carregados (tocados).
- **Conversas não lidas ficam de fora**, até serem lidas no WhatsApp.
- **Mensagem nova durante a exportação**, na conversa que está aberta, é marcada como lida pelo próprio WhatsApp, como aconteceria com você olhando a conversa.
- **Conversas arquivadas e canais** não aparecem na lista desta versão (ela lê a lista principal).
- **Números de contatos salvos em grupos.** Na lista de membros, o WhatsApp Web mostra o nome dos contatos salvos, não o número. Eles entram com o nome e o telefone em branco (fora do VCF), e o relatório conta quantos são. O número de quem tem conversa individual vem dessa conversa, e o mesmo número é juntado.
- **Identificador privado (LID).** O telefone de uma conversa individual vem do título (contato não salvo), do `data-id` no formato antigo ou do painel de dados do contato. Se o WhatsApp não mostrar o número, ele fica em branco.
- **Aba visível.** O Chrome desacelera abas escondidas, e o WhatsApp para de desenhar a conversa; por isso a exportação pausa quando a aba é escondida.
- **Dois contatos com o mesmo nome** (ou que só diferem no acento ou em maiúsculas):
  - a extensão abre o certo pela ordem na lista e confere a troca de conversa pela primeira mensagem, não só pelo título;
  - se a lista mudar de ordem durante a exportação (mensagem nova), pode trocar um pelo outro; o nome no `.zip` é o mesmo.
- **Datas em outros idiomas.** Separadores de dia são lidos em português e inglês ("Hoje/Today", "Ontem/Yesterday", dias da semana, datas numéricas e por extenso), mais "hoy", "ayer" e os dias da semana em espanhol. Em outros idiomas, mensagens sem `data-pre-plain-text` podem ficar sem data; com mais de 80% sem data, a exportação para com "interface mudou".
- **Tamanho.**
  - Cada mídia tem limite de 256 MB.
  - O `.zip` é gravado sem ZIP64 (o fflate em fluxo não grava esse formato): o limite é 4 GB e 65.535 arquivos. Perto disso (3,8 GB ou 65 mil arquivos), as mídias seguintes ficam de fora e o relatório avisa para exportar menos conversas por vez.
  - O `.zip` é montado em Blobs, que o Chrome guarda fora da memória do script, mas exportações muito grandes dependem do espaço em disco.
- **Carregamento travado.** Se o WhatsApp Web mostrar "carregando" no topo da conversa por 20 esperas seguidas (ex.: celular sem internet), a leitura para e a conversa sai marcada como incompleta.

## Fase 2: o que exigiria

Não implementada. A arquitetura já separa a exportação (`src/export`, que só escreve num `ByteSink`) da saída (`src/output` + `chrome.downloads`).

- **Backup na nuvem.**
  - Um `ByteSink` novo que manda os pedaços do `.zip` para um armazenamento (upload em partes com retomada).
  - Servidor ou provedor de armazenamento, autenticação (ex.: OAuth com `chrome.identity`) e cota por usuário.
  - Criptografia no navegador antes do envio, com chave do usuário, para o servidor nunca ver as conversas.
- **Sincronização automática.**
  - O MV3 não roda content scripts sem a aba aberta. A sincronização exigiria a aba do WhatsApp Web aberta, `chrome.alarms` para agendar e exportação incremental (guardar o último ID de mensagem por conversa).
  - Continuaria valendo o ritmo humano e a regra das conversas não lidas.
- **Compartilhamento por link.**
  - Links com expiração, revogação e controle de acesso (quem pode abrir).
  - Página de visualização servida pelo serviço.
  - Registro de acessos.
- **Privacidade e loja.**
  - Os dados passariam a sair do computador: a política de privacidade, as declarações de uso de dados da Web Store e as permissões de host (domínio da API) mudam.
  - Seria preciso base legal e termos de tratamento de dados (LGPD: o dono vira controlador ou operador de dados de terceiros), retenção e exclusão sob pedido.
- **Código.**
  - `ByteSink` remoto e um `Delivery` remoto no service worker.
  - Tela de conta e de links no painel.
  - Testes com servidor falso.
  - A camada de exportação não precisa mudar.

## Publicação na Chrome Web Store

O dono da conta publica. Nada foi publicado e nenhuma conta foi criada.

1. `sh scripts/build-zip.sh` gera `pacote/backup-chats-1.0.0.zip`. O script recusa o pacote se houver:
   - campo `key`;
   - `<all_urls>`;
   - host além de `web.whatsapp.com`;
   - script remoto;
   - arquivo faltando.
2. Envie o `.zip` no painel do desenvolvedor.
3. **Ficha:** textos de [`store/listing.md`](store/listing.md); imagens de `store/images/pt-BR/` e `store/images/en/`, geradas por `scripts/store-images.cjs` com dados inventados.
4. **Práticas de privacidade:** [`store/privacy-practices.md`](store/privacy-practices.md).
5. **Política de privacidade:** publique [`store/privacy-policy.html`](store/privacy-policy.html) e informe o link.

## Não verificado

- **Conta real do WhatsApp Web.** Toda a leitura foi testada só na página falsa. Ficaram sem conferência:
  - a lista de conversas e as mensagens;
  - mídias, o painel de dados e a lista de membros;
  - o selo de não lida;
  - abrir uma conversa por clique (o adapter dispara `pointerdown`, `mousedown`, `pointerup`, `mouseup` e `click`).
- **Conversas muito grandes de verdade** (dezenas de milhares de mensagens) e mídias grandes (vídeos de centenas de MB).
- **Marcação como lida.** A regra de nunca abrir conversas não lidas foi testada na página falsa. Não foi verificado numa conta real se o selo é reconhecido em todas as variações (conversa marcada manualmente como não lida, grupos silenciados).
- **Chrome com interface.** Painel lateral aberto pelo ícone, atalho, aba escondida pausando a exportação e diálogo de salvar arquivo. Os testes abriram o painel como uma aba comum no Chromium sem interface.
- **Windows e macOS.** Só Linux. Nomes de arquivo foram tratados para Windows (caracteres e nomes reservados), mas não testados lá.
- **Abrir os arquivos no Excel, Google Contatos e iOS/Android.** O XLSX foi relido com SheetJS e o VCF conferido pela estrutura, mas não importados nesses programas.
- **Leitor de tela.**
- **Painel da Web Store e revisão da Google.**

## Versões

**1.0.0** (7 de dezembro de 2026): primeira versão.
