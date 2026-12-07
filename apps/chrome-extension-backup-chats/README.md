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

## O que a extensão faz (v1.2.0)

1. **Backup de conversas em lote**
   - lista as conversas individuais e os grupos, inclusive as arquivadas, com busca e "selecionar todas";
   - período: tudo, ou de/até;
   - formatos: HTML para leitura offline com visual de chat, XLSX, JSON ou MD (Markdown, para editores de texto e de notas ou uma IA). Dá para marcar vários;
   - mídias: "Com mídias" (fotos, figurinhas, vídeos, áudios e documentos vão para a pasta `midias/` da conversa, depois do texto, e o HTML e o Markdown apontam para eles por caminho local) ou "Só o texto (rápido)";
   - saída: um `.zip` por exportação, com uma pasta por conversa e um relatório. Se nada puder ser exportado, não sai `.zip` vazio: o painel diz o motivo de cada conversa.
2. **Exportação de contatos**
   - números das conversas individuais e membros dos grupos, em XLSX, CSV, JSON e VCF (vCard 3.0);
   - campos: nome disponível, telefone, conversa de origem, tipo (individual ou grupo) e função no grupo (admin ou membro);
   - números repetidos são juntados automaticamente.
3. **Progresso em tempo real**
   - mostra a conversa sendo lida, quantas faltam e o resultado ou erro de cada uma;
   - "Cancelar exportação" para de forma limpa e entrega o que já foi feito;
   - no fim, "Copiar diagnóstico" gera um texto só com versões e contagens para mandar a quem mantém a extensão.

Fase 2 (nuvem, sincronização e link) não está implementada. A seção [Fase 2](#fase-2-o-que-exigiria) diz o que ela exigiria.

### Novidades da 1.2.0

Um usuário mandou uma conversa exportada pela 1.1.0 com o aviso "Exportação interrompida: esta conversa está incompleta", pediu o formato `.md` e uma opção para exportar sem as mídias, porque demorava. Na 1.2.0:

- **Histórico pelo banco local do WhatsApp Web.** Depois do que está na memória, a extensão lê o resto do histórico direto do banco de mensagens que o WhatsApp Web guarda no computador (`WAWebDBMessageFindLocal.msgFindBefore`, a mesma consulta que o wa-js usa hoje), 500 mensagens por vez. Comparado ao carregador de mensagens antigas:
  - é só uma consulta no computador: nada vai ao servidor e nada muda na tela;
  - a consulta vazia diz com certeza que não há nada antes neste computador, então o início da conversa fica confirmado;
  - é muito mais rápido: 5.200 mensagens em 3 s na página falsa, contra 75 s pelo carregador.

  O carregador continua como reserva quando o banco local não existe nesta versão do WhatsApp ou falha no meio.
- **Arquivo `.md` (Markdown).** `conversa.md` tem um título por dia e cada mensagem com hora e autor. Respostas aparecem como citação, imagens embutidas e outras mídias como link. O texto sai literal: os caracteres que o Markdown leria como formatação são escapados.
- **"Só o texto (rápido)".** A opção de mídias virou uma escolha clara no painel, "Com mídias" ou "Só o texto (rápido)". Sem mídias, duas conversas saíram em 3 s no ritmo Normal, e cada mídia aparece no lugar dela como "não incluída".
- **Mídias depois do texto.** Com mídias, o texto inteiro da conversa sai primeiro; depois as mídias, uma por vez, com "baixando mídias (N de M)" no painel. Cancelar nessa fase não deixa a conversa incompleta: as mídias que faltaram ficam registradas como "a exportação foi cancelada antes".
- **Mídias mais confiáveis**, seguindo o `resolveMediaBlob` do whatsapp-web.js atual:
  - mensagens que já saíram da memória são buscadas pelo identificador (`Msg.getMessagesById`);
  - o arquivo baixado é procurado também pelo `filehash` do `mediaObject`;
  - se o download ainda está "FETCHING", a extensão espera até 10 s.

  Antes, essas mídias apareciam como "não carregada pelo WhatsApp Web".

### Correções da 1.1.1

Uma revisão independente do caminho novo da 1.1.0 achou defeitos reais. O mais sério: se o carregador de mensagens antigas do WhatsApp desse erro ou demorasse, a conversa podia sair marcada como **completa** sem estar. Na 1.1.1:

- **"Completa" só quando o WhatsApp confirma.** A conversa sai completa quando o WhatsApp Web diz que não há mensagens mais antigas neste computador (`noEarlierMsgs`). Lista vazia não basta: o carregador devolve lista vazia também quando falha (issue 3915 do whatsapp-web.js). Nos outros casos, a conversa sai **incompleta**, e o painel e o relatório dizem o motivo:
  - o carregador deu erro ou continuou lento depois de quatro tentativas: "o WhatsApp Web não terminou de carregar mensagens antigas";
  - três cargas seguidas sem nada novo, sem o WhatsApp dizer que acabou: "não confirmou o início da conversa", com a sugestão de rolar até o início no WhatsApp Web e exportar de novo;
  - parte das mensagens não pôde ser lida dos dados.
- **Um pedido por vez de verdade.** Uma carga que passa do prazo continua no WhatsApp; a ponte não pede outra por cima, e o pedido seguinte espera por ela. Downloads de mídia: no máximo dois ao mesmo tempo. Busca de membros: uma por vez.
- **A forma de chamar o carregador** é decidida por erro, não por tempo: a primeira que termina sem erro fica. Uma carga lenta não faz tentar outra forma (as mensagens dela chegariam depois e seriam creditadas à forma errada). A ponte não chama mais funções do WhatsApp só por terem "earlier" no nome.
- **Nenhuma mensagem antiga se perde.** A leitura vai de trás para frente a partir da mensagem mais antiga já lida, quantas vierem por carga (antes, só as primeiras ~1.000 de uma carga grande). No fim, uma conferência lê o que está na memória e inclui o que faltou, como mensagens que chegaram durante a leitura.
- **O fim da conversa vem primeiro.** A memória é lida das mais recentes para as antigas: cancelar no meio guarda o fim da conversa.
- **Ordem pela data exata.** Uma mensagem nunca fica fora de lugar por ter chegado numa leitura posterior.
- **Autores em grupos.** Pelos dados internos, cada mensagem traz o próprio autor; quem não tem nome nem número aparece como "Contato sem nome", em vez de herdar o nome de quem escreveu antes.
- **Avisos de grupo.** Pessoa citada sem nome nem número continua no aviso ("Ana adicionou alguém", "e mais 2 pessoas"). "Entrou" e "saiu" só quando a ponte confirma que a pessoa citada é o próprio autor.
- **Conversas arquivadas** que precisam de reserva saem com o motivo, sem procurar na tela (onde elas não aparecem); contato arquivado sem número sai só com o nome.
- **Aba escondida também pausa e avisa** pelos dados internos, sem zerar a contagem do painel.
- **Diagnóstico com o painel reaberto** acha a aba do WhatsApp e diz de onde veio a última lista.
- Menores: conversa sem nome aparece como "Conversa sem nome" (antes sumia da lista); o painel não diz "abrindo a conversa" quando nada é aberto; o `relatorio.json` traz o motivo de cada mídia que faltou.

### Novidades da 1.1.0

A 1.0.0 lia tudo pela tela. No WhatsApp Web real, a primeira exportação de um usuário saiu sem a conversa: o `.zip` trazia só o `LEIA-ME.txt`, o `relatorio.txt` e o `relatorio.json`. O tamanho dos três arquivos (702, 659 e 918 bytes) bate com os relatórios que a 1.0.0 gera para uma conversa **pulada como "não lida" na hora de abrir**, com as opções padrão. A 1.1.0 muda a forma de ler:

- **Os dados internos do WhatsApp Web são a fonte principal.** Uma ponte (`src/page/bridge.ts`, no mundo da própria página) lê as conversas, mensagens, contatos e mídias que o WhatsApp Web já guarda na memória do navegador. Ela:
  - não abre conversas;
  - não depende da tela;
  - traz a data e a hora exatas, o número de quem mandou e todos os membros dos grupos.
- **Conversas não lidas podem ser exportadas.** Como não são abertas, devem continuar não lidas. É o comportamento das duas bibliotecas de referência, mas ainda **não foi conferido numa conta real** (caso 8 do roteiro manual).
- **A leitura pela tela vira reserva**, conversa a conversa, quando os dados internos não estão disponíveis. Ela também ficou mais robusta:
  - o clique vai no nome dentro da linha, porque o WhatsApp escuta num elemento interno (o clique na linha de fora podia não abrir a conversa);
  - a conversa que recebe mensagem nova durante a exportação tem motivo próprio no painel;
  - duas listagens ao mesmo tempo não se atrapalham mais.
- **Sem `.zip` vazio.** Quando nada é exportado, o painel mostra "Nenhuma conversa foi exportada" e o motivo de cada uma.
- **Copiar diagnóstico.** Só a estrutura da página, as versões e as contagens; nenhum nome, número ou mensagem.
- **Relatório.** Diz como cada conversa foi lida e traz o detalhe técnico de cada erro.
- **Mídias.** Pelos dados internos, o nome do arquivo começa pela data da mensagem. As que não vêm têm motivo específico (visualização única, grande demais, expirada).

## Regras de produto (como foram aplicadas)

- **Só leitura.**
  - Pelos dados internos, a extensão não clica em nada e não abre conversas. No próprio WhatsApp Web ela só chama as funções que a tela usa para mostrar o que já é do usuário:
    - consultar mensagens antigas no banco local do computador (e, se ele não servir, carregar mensagens antigas);
    - trazer uma mensagem pelo identificador, quando ela já saiu da memória;
    - baixar o arquivo de uma mídia;
    - buscar a lista de membros de um grupo, se ela não estiver na memória (o mesmo que abrir "Dados do grupo").
  - Pela tela (modo de reserva), ela só clica para abrir uma conversa, o painel de dados do contato ou do grupo, "Ver todos" da lista de membros e "Ler mais".
  - Ela nunca digita, envia, apaga, encaminha ou marca mensagens, e nunca entra nem sai de grupos. Os testes armam essas funções na página falsa e conferem que nenhuma é chamada.
- **Mensagens não lidas.** Abrir uma conversa com mensagens não lidas as marcaria como lidas.
  - Pelos dados internos, a conversa não é aberta: ela é exportada e continua não lida.
  - Pela tela, essas conversas ficam bloqueadas na lista, com o selo "não lida" e uma explicação. Se ficarem não lidas durante a exportação, são puladas.
- **Visualização única.** Fotos e vídeos de visualização única nunca são baixados. Abrir contaria como visto, e o WhatsApp não guarda o arquivo para salvar. Eles ficam registrados no relatório.
- **Estado da tela.** Pelos dados internos, nada na tela muda. Pela tela, no fim, a extensão volta para a conversa que estava aberta; se nenhuma estava, fecha a que abriu.
- **Ritmo humano.** A velocidade é configurável, com pausas variadas (±20%):

  | Ritmo | Pausa entre cargas de mensagens antigas | Pausa entre mídias (e entre rolagens, pela tela) | Máximo de cargas por minuto | Pausa entre conversas |
  |---|---|---|---|---|
  | Calmo | 3,5 s | 0,9 s | 17 | 4 s |
  | Normal | 2,2 s | 0,55 s | 27 | 2,5 s |
  | Rápido | 1,3 s | 0,3 s | 46 | 1,5 s |

  Nada é pedido em massa: um pedido por vez, sempre com pausa. Pelos dados internos:
  - o histórico vem do banco local, uma consulta de 500 mensagens por vez, com 0,2 s entre elas (é uma consulta no computador; nada vai ao servidor);
  - se o banco não servir, cada carga de mensagens antigas é o mesmo pedido que a tela faz quando você chega ao topo da conversa, no ritmo da tabela;
  - cada mídia é baixada pelo próprio WhatsApp Web, uma por vez, no ritmo da tabela.
- **Privacidade.**
  - Tudo é processado no navegador: leitura no content script e na ponte, montagem do `.zip` num documento offscreen da própria extensão, gravação com `chrome.downloads`.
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

1. **Conversas**: marque as conversas (busca e "selecionar todas"), escolha período, formatos, "Com mídias" ou "Só o texto (rápido)" e o ritmo, e clique em **Exportar N conversas**.
2. Mantenha a aba do WhatsApp Web **aberta e visível**:
   - o Chrome desacelera abas escondidas (e, pela tela, o WhatsApp para de desenhar a conversa);
   - se a aba for escondida, a exportação pausa e avisa;
   - o painel pode ser fechado: a exportação continua e o progresso volta ao reabrir.
   - O painel diz de onde a lista veio: "Lendo pelos dados do WhatsApp Web" (as conversas não são abertas) ou "Lendo pela tela (modo de reserva)".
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
        ├── conversa.md                  Markdown: um título por dia, hora e autor em cada mensagem
        └── midias/2026-12-06_18-30-00-imagem-0004.jpg, ...   (pela tela: imagem-0001.jpg, ...)

contatos-chats-2026-12-07_15-40.zip
├── contatos.xlsx / contatos.csv / contatos.json / contatos.vcf
└── relatorio.txt / relatorio.json
```

Com a interface em inglês, os nomes ficam em inglês (`chats/`, `chat.html`, `chat.md`, `media/`, `report.txt`, `README.txt`).

- **HTML:** todo texto da conversa é escapado, e a política de segurança do arquivo (`script-src 'none'`) impede scripts. Mostra separadores de dia, autor colorido nos grupos, respostas, mensagens apagadas e a situação de cada mídia que não veio.
- **Markdown:** título com o nome da conversa, um título `##` por dia, cada mensagem como `**hora · autor**` seguido do texto, respostas como citação (`>`), imagens embutidas (`![Imagem](midias/...)`), outras mídias como link e as que não vieram com o motivo em itálico.
  - O texto sai literal: asterisco, sublinhado, crase, til, colchetes, `<`, `&` de entidade e barra invertida, e as marcas de começo de linha (`#`, `>`, `-`, `1.`), são escapados com barra invertida, para nada virar negrito, título, lista, link ou HTML que ninguém escreveu.
  - Quebras de linha dentro da mensagem viram quebras de linha do Markdown (dois espaços no fim da linha).
- **JSON:** as chaves são em inglês, estáveis em qualquer idioma: `timestamp` (ISO com fuso; com segundos pelos dados internos), `from_me`, `author`, `author_phone` (quando conhecido), `forwarded`, `edited`, `type`, `text`, `quoted_text` e `media` (`status`, `file`, `mime`, `name`, `bytes`, `reason`).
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
  - `unavailable`: o arquivo expirou, foi apagado, a URL foi revogada, ou é de visualização única (`reason: view-once`);
  - `not-loaded`: o WhatsApp Web não carregou o arquivo (pela tela: áudio não tocado, documento não baixado), ele passa de 256 MB (`reason: too-large`), o download demorou demais (`download-slow`) ou a exportação parou ou foi cancelada antes de baixá-lo (`pending`, `cancelled`);
  - `thumbnail-only`: só havia a miniatura;
  - `skipped`: "Só o texto", ou fora do período.

## Arquitetura

```
painel lateral ──(runtime)──▶ service worker ──(tabs.sendMessage)──▶ content script (aba do WhatsApp Web)
 (src/sidepanel)            (src/background)                          src/content: leitor + adapter da tela
                                   │                                     │  ▲  MessageChannel privado
                                   │                                     ▼  │
                                   │                          ponte no mundo MAIN da página
                                   │                          (src/page/bridge.ts): lê os dados
                                   │                          internos do WhatsApp Web, sem abrir nada
                                   │ cria e coordena                     │ porta "job:<id>" (dados lidos,
                                   ▼                                     │ mídias em pedaços base64)
                          documento offscreen ◀──────────────────────────┘
                          (src/offscreen)  → camada de exportação (src/export): linha do tempo,
                                             HTML/JSON/XLSX/CSV/VCF, relatório, .zip em fluxo
                                           → camada de saída (src/output): ByteSink → Blob
                                   ▲
                    service worker ┘ chrome.downloads.download(blob: URL do offscreen)
```

- **Leitura.**
  - `src/page/bridge.ts`, a **ponte com os dados internos**, roda no mundo MAIN (junto do JavaScript do WhatsApp Web). Todos os nomes internos do WhatsApp ficam na tabela `WA` no início do arquivo. Só lê.
  - `src/content/store.ts` é o cliente da ponte. Ele conversa por um `MessageChannel` privado, que o resto da página não vê, e cada pedido tem prazo.
  - `src/shared/wa-map.ts` converte as mensagens internas no formato da exportação. É puro e testado em Node.
  - `src/content/adapter.ts` é o **único** arquivo com seletores e regras da tela (modo de reserva).
  - `src/content/reader.ts` faz o trabalho:
    - lista as conversas pelos dados internos ou, sem eles, rolando a lista da tela;
    - em cada conversa, lê pelos dados internos: o que já está na memória e depois uma carga de mensagens antigas por pausa;
    - manda cada lote ao offscreen assim que chega, por isso cancelar ou fechar a aba entrega o parcial;
    - baixa as mídias uma por vez;
    - se os dados internos não servirem para uma conversa antes de qualquer envio, ela vai pela tela.
- **Exportação (`src/export/`).** Código puro, sem nenhuma API do Chrome, testado em Node.
  - `ExportJob` recebe os eventos da leitura, monta a linha do tempo de cada conversa e escreve os formatos.
  - `ZipWriter` grava o `.zip` em fluxo com o fflate, um arquivo por vez. Cada mídia entra no `.zip` só quando está inteira.
  - Se nenhuma conversa (ou nenhum contato) foi exportada, o resultado é marcado como vazio e não vira download.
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
│   ├── page/       bridge.ts (ponte com os dados internos, mundo MAIN → dist/bridge.js)
│   ├── content/    adapter.ts (seletores da tela), reader.ts (leitura), store.ts (cliente da ponte),
│   │               media.ts, banner.ts, index.ts
│   ├── export/     job.ts, timeline.ts, html.ts, json.ts, markdown.ts, tables.ts (XLSX/CSV/VCF), contacts.ts,
│   │               report.ts, names.ts, labels.ts, zip.ts
│   ├── output/     sink.ts (camada de saída)
│   ├── offscreen/  offscreen.html, offscreen.ts
│   ├── background/ service-worker.ts
│   ├── sidepanel/  sidepanel.html, sidepanel.ts, sidepanel.css, base.css (design system ANA)
│   └── shared/     types.ts, protocol.ts, store-types.ts, wa-map.ts, parse.ts, pace.ts, i18n.ts
├── tests/
│   ├── unit/       formatos, Markdown, datas, contatos, VCF, ZIP, trabalho de exportação, mensagens internas (Vitest)
│   ├── fixture/    whatsapp-falso.html (página falsa: estrutura da tela e dados internos do WhatsApp Web)
│   ├── e2e/        run-e2e-dados.cjs (dados internos), run-e2e.cjs (tela) e run-pacote.cjs (o .zip da loja)
│   └── resultados/ saída real da última execução
├── store/          ficha, práticas de privacidade, política, imagens
└── scripts/        build.mjs, build-zip.sh, messages.py, icons.py, contrast.py, store-images.cjs
```

## Permissões

Nenhuma permissão nova desde a 1.0.0.

| Permissão | Para quê | Aviso na instalação |
|---|---|---|
| `host_permissions: https://web.whatsapp.com/*` | O content script e a ponte rodam só nesse endereço. Também permite achar a aba pelo endereço (`tabs.query` com `url`). Não há `<all_urls>` nem a permissão `tabs`. | "Ler e alterar seus dados em web.whatsapp.com" |
| `sidePanel` | Interface no painel lateral, ao lado do WhatsApp Web | nenhum |
| `downloads` | Salvar o `.zip` em Downloads e mostrá-lo na pasta | "Gerenciar seus downloads" |
| `offscreen` | Montar o `.zip` com Blob e `URL.createObjectURL` | nenhum |
| `storage` | Preferências e a data do aviso (`local`); progresso da exportação (`session`, some ao fechar o Chrome) | nenhum |

A ponte é um segundo content script do mesmo endereço, declarado no manifest com `"world": "MAIN"`. A documentação diz: "Choosing the "MAIN" world means the script will share the execution environment with the host page's JavaScript" ([content scripts](https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts)). Ela vem no pacote, como todo o código.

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

## O adapter: de onde vem cada nome

O adapter do WhatsApp Web tem duas partes: os **dados internos** (`src/page/bridge.ts`, tabela `WA`) e a **tela** (`src/content/adapter.ts`, tabela `SEL`). Sem uma conta real conectada, nenhuma das duas foi vista numa conta real.

### Dados internos (fonte principal)

Os nomes foram conferidos no código atual (dez/2026) de dois projetos abertos e mantidos que leem os mesmos dados:
- o **whatsapp-web.js 1.34.8**:
  - `src/util/Injected/Utils.js`: `getChat`, `getChatModel`, `getContactModel` e `resolveMediaBlob`;
  - `src/structures/Chat.js`: `fetchMessages`;
  - `src/structures/Message.js`: campos da mensagem e `downloadMedia`;
  - `src/Client.js`: a conta conectada e a versão;
  - `src/util/Constants.js`: tipos de mensagem e de aviso de grupo;
- o **wa-js 4.8.6** (wppconnect):
  - `src/chat/functions/downloadMedia.ts`: caches de mídia e opções do download;
  - `src/whatsapp/misc/MediaBlobCache.ts`.

| O quê | Nome usado | Onde foi conferido |
|---|---|---|
| Coleções em memória | `window.require('WAWebCollections')` → `Chat`, `Msg`, `Contact`, `GroupMetadata` | whatsapp-web.js `Utils.js` (`getChats`, `getChat`, `getChatModel`) |
| Lista de conversas | `Chat.getModelsArray()`; `formattedTitle`, `unreadCount`, `archive`, `pin`, `t`, `groupMetadata.participants` (`id`, `isAdmin`, `isSuperAdmin`) | whatsapp-web.js `Utils.js`, `Chat.js`, `GroupChat.js` |
| Mensagens da conversa | `chat.msgs.getModelsArray()` | whatsapp-web.js `Chat.js` (`fetchMessages`) |
| Mensagens mais antigas | `window.require('WAWebChatLoadMessages').loadEarlierMsgs({ chat })` (e a forma antiga, `(chat)`) | whatsapp-web.js `Chat.js` (`fetchMessages`) |
| Fim do histórico no computador | `chat.msgs.msgLoadState.noEarlierMsgs` e `isLoadingEarlierMsgs` | wa-js `src/whatsapp/misc/MsgLoad.ts` (`MsgLoadState`); lista vazia do carregador não basta (whatsapp-web.js, issue 3915) |
| Histórico no banco local | `window.require('WAWebDBMessageFindLocal').msgFindBefore({ anchor, count })` → `{ messages, status }` (WhatsApp ≥ 2.3000.1034162388); antes, `msgFindQuery('before', chave)` | wa-js `src/whatsapp/functions/msgFindByDirection.ts` e `msgFindQuery.ts`; uso em `src/chat/functions/getMessages.ts` |
| Chave de uma mensagem | `window.require('WAWebMsgKey').fromString(id)` | wa-js `src/whatsapp/misc/MsgKey.ts`; whatsapp-web.js `Utils.js` (`WAWebMsgKey`) |
| Mensagem fora da memória | `Msg.getMessagesById([id])` → `{ messages }` | whatsapp-web.js `Utils.js` (`resolveMediaBlob`) e `Message.js` |
| Identificador da mensagem | `id._serialized` ou, desde jul/2026, `id.$1` | whatsapp-web.js `Utils.js` (`getMessageModel`, comentário "2026-07 update") |
| Campos da mensagem | `t`, `type`, `subtype`, `body`, `caption`, `author`, `recipients`, `quotedMsg`, `quotedParticipant`, `mimetype`, `filename`, `size`, `duration`, `isViewOnce`, `isGif`, `loc`, `lat`, `lng`, `vcardList`, `pollName`, `pollOptions`, `isVideoCall`, `isForwarded`, `directPath`, `mediaData` | whatsapp-web.js `Message.js` (`_patch`) e `Constants.js` |
| Mensagem respondida | `window.require('WAWebQuotedMsgModelUtils').getQuotedMsgObj(msg)` | whatsapp-web.js `Message.js` (`getQuotedMessage`) |
| Número de um LID | `window.require('WAWebLidMigrationUtils').toPn(wid)` | whatsapp-web.js `Utils.js` (`getChatModel`) |
| Você | `window.require('WAWebUserPrefsMeUser').getMaybeMePnUser()` / `getMaybeMeLidUser()` | whatsapp-web.js `Client.js` |
| Mídia já na memória | `window.require('WAWebMediaInMemoryBlobCache').InMemoryMediaBlobCache.get(filehash)`, pelo `filehash` do `mediaObject` (e os outros de reserva); `mediaBlob.forceToBlob()` | whatsapp-web.js `Utils.js` (`resolveMediaBlob`); wa-js `downloadMedia.ts` |
| Baixar a mídia | `msg.downloadMedia({ downloadEvenIfExpensive: true, rmrReason: 1, isUserInitiated: true })` e `mediaData.mediaStage` (`ERROR…` = indisponível) | whatsapp-web.js `Utils.js` e wa-js `downloadMedia.ts` (as mesmas opções) |
| Versão do WhatsApp Web | `window.Debug.VERSION` | whatsapp-web.js `Client.js` |

O acesso é defensivo:
- cada atributo é procurado como `atributo`, `__x_atributo` e `attributes.atributo`;
- cada chamada tem prazo, e uma chamada que passa do prazo nunca é repetida por cima: o pedido seguinte espera por ela;
- o carregador de mensagens antigas é tentado nas três formas conhecidas; a primeira que termina sem erro passa a ser a única usada;
- o que ele devolve conta mesmo que não entre na lista da conversa, que é como o whatsapp-web.js monta a lista;
- a conversa só sai completa quando o fim é confirmado: consulta vazia no banco local ou, pelo carregador, `noEarlierMsgs`.

### Tela (modo de reserva)

1. **Código de produção do WhatsApp Web (07/12/2026).** A página pública (`https://web.whatsapp.com/`, sem login) foi aberta no Chromium sem interface. O WhatsApp mostrou "atualize o Chrome", mas já tinha baixado 9 scripts (13,6 MB, pacote `pt_BR`). Neles aparecem, em uso:
   - no módulo `WAWebCopyPasteCopyable.react`: a classe `copyable-text` e os atributos `data-pre-plain-text`, `data-plain-text` e `data-app-text-template`;
   - em `WAWebCopyPasteSelectable.react`: a classe `selectable-text` e o `data-testid` "selectable-text" (ou "select-all selectable-text"), por isso o seletor `[data-testid~="selectable-text"]`;
   - `#app` e os `data-testid` da tela de entrada: `wa-web-loading-screen`, `wa-web-startup-splash-logo` e `link-device-qr-code`;
   - os atributos `data-icon`, `data-tab` e `aria-selected`, e o texto "Mensagem apagada".
2. **Estrutura de nov/2026 já usada pela extensão ANA CRM** deste repositório (marcada `[ana-crm]` no adapter):
   - `#pane-side`, `#main`, linhas `role="row"`, `data-id`;
   - `data-testid` `conversation-info-header-chat-title`, `tail-out`, `msg-meta`, `author` e `quoted-message`;
   - mensagens longe da tela vazias.
3. **Extensão de exportação mantida em set/2026** (whatsapp-chat-downloader, `content.js`): o clique para abrir a conversa vai no nome (`span[title]`) dentro da linha, porque "React attaches its handler to an inner element". A 1.1.0 passou a clicar assim (`rowTarget`).
4. **Alternativas genéricas** (marcadas `[reserva]`): atributos de acessibilidade e a estrutura antiga.

O que não apareceu nos scripts baixados, porque a tela de conversas só carrega depois do login, ficou sem conferência:
- a lista de conversas e as linhas de mensagem;
- os ícones de mídia;
- o painel "Dados do contato/grupo";
- a lista "Ver todos" dos membros.

Uma tentativa de abrir a página com outro identificador de navegador, para passar da tela "atualize o Chrome", foi bloqueada pela política desta sessão e não foi repetida.

## Como atualizar o adapter quando o WhatsApp Web mudar

O WhatsApp Web muda com frequência. A extensão foi feita para **usar a outra fonte ou parar com um aviso claro, em vez de exportar dados incompletos**:
- se os dados internos não servirem para uma conversa, ela vai pela tela;
- se a tela também mudar, a exportação para com "O WhatsApp Web mudou".

1. **Peça o diagnóstico ao usuário.** No painel, "Copiar diagnóstico" aparece no fim de cada exportação e no aviso "O WhatsApp Web mudou". Ele gera um texto só com versões, partes encontradas e contagens: nenhum nome, número ou mensagem. O texto traz:
   - `page.store.modules`: quais partes internas a ponte achou (`collections`, `chat`, `msg`, `contact`, `loader`, `lid`, `me`, `quoted`, `mediaCache`);
   - `page.store.chatIdFormat` e `msgIdFormat`: `_serialized` ou `$1`; `msgFields`: quais campos a mensagem tem;
   - `page.store.errors`: os códigos de erro da ponte;
   - `page.screen`: linhas da lista e da conversa, `data-id`, `data-pre-plain-text`, `role="application"` e os seletores que funcionaram;
   - `job.chats`: situação, motivo, detalhe técnico e fonte de cada conversa, sem os nomes.
2. **Dados internos:** atualize a tabela `WA` no início de `src/page/bridge.ts`. As funções só usam essa tabela e o acesso defensivo `get()`.
3. **Tela:** o relatório traz o "Detalhe técnico" com a parte não reconhecida. As partes possíveis:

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

   Inspecione (F12) a parte e compare com `SEL` no início de `src/content/adapter.ts`. Cada parte tem uma lista de seletores em ordem de preferência. Acrescente o novo no começo da lista, sem apagar os antigos, para continuar funcionando com contas que ainda não receberam a mudança. Regras que não são seletores também ficam no adapter:
   - expressões de texto (mensagem apagada, mídia expirada, "Ler mais", "N membros", "Admin do grupo");
   - a detecção de mídia (`detectMedia`);
   - a leitura das linhas de membro (`readMemberRows`).
4. **Atualize a página falsa** (`tests/fixture/whatsapp-falso.html`: dados internos e/ou tela) e rode `npm test` e os dois testes de ponta a ponta.
5. Aumente `ADAPTER_VERSION`, a versão do `manifest.json` e `BRIDGE_VERSION` (em `src/shared/store-types.ts`, igual à do manifest). Depois gere o pacote e publique.

## Testes

```bash
cd apps/chrome-extension-backup-chats
npm ci
npm test                 # unitários (Vitest): formatos, datas, contatos, VCF, ZIP, trabalho de exportação, mensagens internas
npm run typecheck        # TypeScript sem erros
python3 scripts/contrast.py   # contraste AA do painel e do HTML exportado

# ponta a ponta (Chrome de verdade + página falsa no endereço do WhatsApp Web)
npm run build
npm i playwright   # em qualquer pasta; use o Chrome/Chromium da máquina
CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules node tests/e2e/run-e2e-dados.cjs   # dados internos, ~6 minutos
CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules node tests/e2e/run-e2e.cjs         # tela, ~10 minutos

# o pacote da loja: descompacta o .zip num perfil limpo e faz uma exportação curta
sh scripts/build-zip.sh
CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules node tests/e2e/run-pacote.cjs
```

**Última execução** (saída completa em [`tests/resultados/`](tests/resultados/)): ver a seção [Resultados](#resultados).

A página falsa (`tests/fixture/whatsapp-falso.html`) imita a **estrutura** do WhatsApp Web, não o visual, e os **dados internos** com as mesmas conversas.

Na tela, ela tem:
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

Nos dados internos (`window.require` falso, nas formas da tabela acima), ela tem:
- só as 10 mensagens mais recentes de cada conversa na memória (o resto vem pelo carregador, 100 por vez);
- identificadores de mensagem com `$1` no lugar de `_serialized` (mudança de jul/2026);
- mídias no cache e mídias que precisam de download;
- mídia expirada, vídeo de 300 MB e uma foto de visualização única;
- um contato com identificador privado (LID) e um membro de grupo com LID sem número;
- uma conversa arquivada e uma fixada;
- avisos de grupo (`gp2`) e o aviso de criptografia.

Modos: `?sem-dados-internos=1` (só a tela), `?dados=quebrados` e `?dados=sem-carregador`.

Ela também registra:
- quais conversas foram abertas;
- os downloads de mídia, com as opções usadas;
- as chamadas a funções proibidas (`sendSeen`, `markUnread`, enviar, apagar), que ficam armadas como armadilhas.

## Resultados

Execução de 07/12/2026, em Linux, com Node 22.23.5 e Chrome for Testing 153.0.8010.12 sem interface. A saída completa de cada comando está em [`tests/resultados/`](tests/resultados/).

| Verificação | Resultado | Saída |
|---|---|---|
| Unitários (Vitest 5.1.2): formatos (incluindo o Markdown e o escape do texto), datas, contatos, VCF, ZIP, trabalho de exportação (resultado vazio, fonte da leitura, "incompleta" sem confirmação do início, autor desconhecido em grupo), ordem pela data exata e conversão das mensagens internas | **91/91** | [`unitarios.txt`](tests/resultados/unitarios.txt) |
| TypeScript (`tsc --noEmit`, 7.0.2) | **sem erros** | [`typecheck.txt`](tests/resultados/typecheck.txt) |
| Contraste do painel e do HTML exportado (`scripts/contrast.py`) | **45/45 pares dentro do AA** | [`contraste.txt`](tests/resultados/contraste.txt) |
| Ponta a ponta **pelos dados internos**: página falsa com os dados internos ligados, pelo banco local e pelo carregador (inclusive lento, com erro e sem fim), Markdown, "Só o texto" e mídias depois do texto | **129/129** | [`ponta-a-ponta-dados.txt`](tests/resultados/ponta-a-ponta-dados.txt) |
| Ponta a ponta **pela tela**: página falsa sem os dados internos (`?sem-dados-internos=1`) | **101/101** | [`ponta-a-ponta.txt`](tests/resultados/ponta-a-ponta.txt) |
| Pacote: o `.zip` de `scripts/build-zip.sh` (31 arquivos) carregado num perfil limpo, com uma exportação pelos dados internos | **10/10** | [`pacote.txt`](tests/resultados/pacote.txt) |

Medidas pelos **dados internos** (página falsa, ritmo Rápido):

- **Seis conversas** exportadas sem abrir nenhuma, incluindo uma não lida, um contato com LID e dois nomes que só diferem no acento:
  - a não lida continuou com 3 não lidas;
  - nenhuma função que marca, envia ou apaga foi chamada;
  - visualização única nunca foi baixada;
  - 5 mídias da Ana saíram byte a byte, e 4 ficaram de fora com o motivo certo.
- **Conversa de 5.200 mensagens:**
  - pelo banco local: 3 s, com 12 consultas de 500 mensagens; a última, vazia, confirmou o início. Nenhuma carga pelo carregador;
  - também com a lista do banco na ordem inversa e só com a forma antiga (`msgFindQuery`): as 5.200, em ordem;
  - com erro do banco na 2.ª consulta: seguiu pelo carregador e saíram as 5.200;
  - só pelo carregador (sem o banco): 73 s, com 52 cargas de mensagens antigas (uma por pausa). Saíram todas, em ordem e com a data exata.
- **Cargas de 1.500 mensagens de uma vez** (pelo carregador): 4 cargas, todas as 5.200 mensagens, mais uma que chegou durante a leitura (entrou no fim, pela conferência final).
- **Período de 8 dias:** 208 mensagens com 1 consulta ao banco local, sem ler a conversa inteira.
- **Cancelamento no meio** (pelo carregador): 1.210 mensagens (o fim da conversa, em ordem e sem buracos), marcadas como incompletas. A conversa seguinte não começou.
- **Só o texto:** duas conversas em 4 s no ritmo Normal, nenhuma mídia baixada, cada mídia no lugar como "não incluída".
- **Mídias depois do texto:** o painel mostrou "baixando mídias (1 de 9)"; cancelar nessa fase entregou a conversa inteira (18 mensagens, sem o aviso de incompleta) e registrou as 5 mídias que faltaram como canceladas.
- **Markdown:** título por dia, hora e autor em cada mensagem, imagem embutida, documento como link e texto com HTML literal.
- **Aba fechada no meio:** 610 mensagens, marcadas como incompletas.
- **Carregador com problema** (conversa da Ana, 5 mensagens por carga):
  - lento (a 2.ª carga passa do prazo de 20 s e termina depois): a ponte esperou por ela em vez de pedir outra (nunca duas cargas ao mesmo tempo), e a conversa saiu completa;
  - com erro depois da 1.ª carga: saiu **incompleta** ("não terminou de carregar"), com as 15 mensagens mais recentes;
  - sem fim (lista vazia sem confirmar o início): três tentativas com pausa, e saiu **incompleta** ("não confirmou o início"), com a sugestão no relatório.
- **Aba escondida** (simulada só para a extensão): pausou com 310 mensagens lidas, sem zerar a contagem no painel; nenhuma carga foi pedida enquanto escondida; ao voltar, terminou completa.
- **Grupo:** pessoa sem nome nem número citada num aviso ("Ana Souza adicionou alguém") e escrevendo logo depois de outra ("Contato sem nome", sem herdar o nome de cima).
- **Arquivada:** com histórico maior que a memória, saiu inteira (12 mensagens) sem abrir nada; sem o carregador, saiu com erro e o motivo, sem procurar na tela.
- **Contatos:** 229 membros do grupo de 230 (você fica de fora), 228 com número; o único sem número tem LID sem correspondência. Foram 233 cartões VCF, e nenhuma conversa foi aberta.
- **Reserva:**
  - sem o carregador interno, a conversa foi lida pela tela (e fechada no fim), e a não lida foi pulada;
  - com os dados quebrados, a lista veio pela tela;
  - sem nada para exportar, não houve download, e o painel explicou o motivo;
  - o diagnóstico não trouxe nomes, números nem mensagens, e funcionou também com o painel fechado e aberto de novo.

Medidas pela **tela** (página falsa, ritmo Rápido):

- **Conversa de 5.200 mensagens:** 150 s, com 13 cargas de mensagens antigas e 401 rolagens. Saíram todas, em ordem e com data.
- **Período de 8 dias:** 208 mensagens, com 1 carga.
- **Cancelamento:** 356 mensagens da conversa do meio. **Aba fechada:** 209 mensagens.
- **Seletor quebrado** (`itens-da-lista`, `mensagens` e `datas-das-mensagens`): o aviso mostrou a parte, e nenhuma conversa pela metade virou `.zip`.
- **Contatos:** 229 membros pelo "Ver todos", 79 sem número visível (contatos salvos), 155 cartões VCF.
- **Não lidas:** nenhuma conversa não lida foi aberta, e a conversa aberta pela extensão foi fechada no fim.

Os tempos valem para a página falsa. No WhatsApp Web real, dependem de quanto histórico o WhatsApp tem no computador e da conexão. O ritmo Normal e o Calmo são mais lentos de propósito.

## Roteiro manual (conta de teste)

Faça numa conta de teste, no Chrome com interface, com a extensão carregada de `dist/`.

| # | Caso | Passos | Esperado | Status |
|---|---|---|---|---|
| 1 | Conversa curta | Exporte uma conversa com ~20 mensagens, HTML+XLSX+JSON, com mídias | Pasta da conversa com os três arquivos e `midias/`; HTML abre offline com as fotos | Verificado na página falsa, pelos dados internos e pela tela. **Não verificado** numa conta real. |
| 2 | Conversa com 5 mil mensagens ou mais | Exporte uma conversa longa no ritmo Normal | Todas as mensagens que o WhatsApp Web tem no computador, em ordem, com data; relatório diz "chegou ao início da conversa neste computador" | Verificado na página falsa (5.200 mensagens: 3 s pelo banco local, 73 s pelo carregador, 150 s pela tela). **Não verificado** numa conta real. |
| 3 | Grupo com 200 membros ou mais | Aba Contatos, marque o grupo, exporte | Todos os membros, com número; admins marcados; você fora da lista | Verificado na página falsa (230 membros, pelos dois caminhos). **Não verificado** numa conta real. |
| 4 | Mídia apagada ou expirada | Exporte uma conversa antiga com fotos que o WhatsApp mostra como indisponíveis | A exportação não trava; a mídia aparece como "indisponível" no HTML e no relatório | Verificado na página falsa (download com erro, URL revogada e aviso "não está mais disponível"). **Não verificado** numa conta real. |
| 5 | Cancelar no meio | Comece a exportar várias conversas e clique em Cancelar exportação | Para em segundos; o `.zip` sai com as conversas prontas e a do meio marcada como incompleta | Verificado na página falsa, pelos dois caminhos. |
| 6 | Seletor quebrado de propósito | Mude um seletor em `SEL` (ex.: `messageNode` para `'[data-x]'`), faça o build e exporte com os dados internos indisponíveis | Painel: "O WhatsApp Web mudou" com a parte; nenhuma conversa pela metade no `.zip` | Verificado na página falsa com `?quebrar=itens`, `mensagens` e `datas`. |
| 7 | Fechar a aba durante a exportação | Comece a exportar uma conversa longa e feche a aba do WhatsApp Web | O `.zip` sai com o que já foi lido; painel: "a aba do WhatsApp Web foi fechada" | Verificado na página falsa, pelos dois caminhos. |
| 8 | Conversa não lida | Deixe uma conversa com mensagem não lida, exporte e depois veja o celular | Pelos dados internos: exportada e continua não lida (sem visto azul para quem mandou). Pela tela: bloqueada, nunca aberta | Verificado na página falsa. **Não verificado numa conta real**, e é o caso mais importante de conferir: que carregar mensagens antigas e baixar mídias sem abrir a conversa não marca nada como lido. |
| 9 | Aba escondida | Durante a exportação, troque de aba | A exportação pausa e avisa; volta ao reabrir a aba | Verificado na página falsa pelos dados internos, com a aba escondida simulada só para a extensão (o Chrome sem interface não esconde abas). **Não verificado** trocando de aba no Chrome com interface. |
| 10 | Atalho | `Alt+Shift+E` com o WhatsApp Web aberto | O painel lateral abre | **Não verificado:** só o registro do atalho foi conferido. |
| 11 | Leitor de tela | Navegue pelo painel com NVDA/VoiceOver | Abas, caixas e progresso anunciados | **Não verificado.** Foram conferidos teclado, foco visível, nomes acessíveis e contraste. |
| 12 | Visualização única | Exporte uma conversa com foto de visualização única | Não é baixada nem aberta; aparece como "visualização única" | Verificado na página falsa. **Não verificado** numa conta real. |
| 13 | Diagnóstico | Depois de uma exportação, clique em "Copiar diagnóstico" | Texto só com versões, partes e contagens; nenhum nome, número ou mensagem | Verificado na página falsa (o teste procura nomes, números e textos no diagnóstico). |
| 14 | Nada exportado | Exporte só conversas que não possam ser lidas | Nenhum download; painel: "Nenhuma conversa foi exportada" e o motivo de cada uma | Verificado na página falsa. |
| 15 | Internet caindo no meio | Comece a exportar uma conversa longa e desligue a internet do computador | A conversa sai **incompleta** ("não terminou de carregar" ou "não confirmou o início"), nunca como completa; o que foi lido está no `.zip` | Verificado na página falsa, com o carregador falso dando erro, demorando além do prazo e parando sem dizer que acabou. **Não verificado** numa conta real. |
| 16 | Markdown | Exporte com o formato MD e abra o `conversa.md` num editor (VS Code, Obsidian) ou cole numa IA | Título por dia, hora e autor em cada mensagem, imagens aparecendo ao lado da pasta `midias/`, texto igual ao do WhatsApp | Verificado na página falsa. **Não verificado** com uma conversa real nem nesses editores. |
| 17 | Só o texto | Escolha "Só o texto (rápido)" e exporte uma conversa com muitas fotos | Termina rápido; nenhuma mídia no `.zip`; cada mídia aparece no lugar como "não incluída" | Verificado na página falsa (duas conversas em 4 s no ritmo Normal). **Não verificado** numa conta real. |

## Limites conhecidos

- **Só o que o WhatsApp Web tem neste computador.**
  - Histórico antigo que só está no celular não entra. O relatório diz até onde a leitura chegou.
  - Mídias:
    - pelos dados internos, cada uma é baixada pelo próprio WhatsApp Web (como ao abrir a mídia); as expiradas no servidor ficam registradas como indisponíveis;
    - pela tela, entram só as que a tela já carregou: a extensão não toca áudios nem baixa documentos, porque tocar um áudio marcaria a mensagem de voz como ouvida.
  - Visualização única nunca entra.
- **Nomes internos do WhatsApp mudam sem aviso.** Quando a ponte não acha uma parte, a conversa vai pela tela e o relatório traz o detalhe técnico. Se a tela também mudar, a exportação para com o aviso.
- **Conversas não lidas.** Pelos dados internos, são exportadas sem abrir. Pela tela, ficam de fora até serem lidas no WhatsApp.
- **Mensagem nova durante a exportação.** Pela tela, na conversa que está aberta, ela é marcada como lida pelo próprio WhatsApp, como aconteceria com você olhando a conversa. Pelos dados internos, nenhuma conversa é aberta.
- **Canais e listas de transmissão** não aparecem. Conversas arquivadas aparecem pelos dados internos, no fim da lista, mas não pela tela.
- **Números de contatos salvos em grupos.**
  - Pelos dados internos, todos os membros saem com número, inclusive os salvos. A exceção é quem tem identificador privado (LID) sem correspondência no computador.
  - Pela tela, a lista de membros mostra o nome dos contatos salvos, não o número. Eles entram com o telefone em branco (fora do VCF), e o relatório conta quantos são.
- **Identificador privado (LID).** O número vem da correspondência que o WhatsApp Web guarda no computador (`toPn`). Se ela não existir, o telefone fica em branco.
- **Aba visível.** O Chrome desacelera abas escondidas, e o WhatsApp para de desenhar a conversa. Por isso a exportação pausa quando a aba é escondida.
- **Dois contatos com o mesmo nome.**
  - Pelos dados internos, cada conversa tem identificador próprio: não há confusão.
  - Pela tela, a extensão abre a conversa certa pela ordem na lista e confere a troca pela primeira mensagem. Se a lista mudar de ordem durante a exportação, pode trocar uma pela outra.
  - Se os dados internos falharem numa conversa com nome repetido, ela não vai pela tela e fica com erro, para não arriscar a conversa errada.
- **Datas, pela tela, em outros idiomas.** Separadores de dia são lidos em português e inglês ("Hoje/Today", "Ontem/Yesterday", dias da semana, datas numéricas e por extenso), mais "hoy", "ayer" e os dias da semana em espanhol. Em outros idiomas, mensagens sem `data-pre-plain-text` podem ficar sem data; com mais de 80% sem data, a exportação para com "interface mudou". Pelos dados internos, a data é sempre a exata.
- **Tamanho.**
  - Cada mídia tem limite de 256 MB.
  - O `.zip` é gravado sem ZIP64 (o fflate em fluxo não grava esse formato): o limite é 4 GB e 65.535 arquivos. Perto disso (3,8 GB ou 65 mil arquivos), as mídias seguintes ficam de fora e o relatório avisa para exportar menos conversas por vez.
  - O `.zip` é montado em Blobs, que o Chrome guarda fora da memória do script, mas exportações muito grandes dependem do espaço em disco.
- **Carregamento travado.**
  - Pela tela, se o WhatsApp Web mostrar "carregando" no topo da conversa por 20 esperas seguidas (ex.: celular sem internet), a leitura para e a conversa sai marcada como incompleta.
  - Pelos dados internos, se o carregador der erro ou continuar lento depois de quatro tentativas, a conversa sai incompleta. Se ele parar de trazer mensagens sem dizer que a conversa acabou (três cargas seguidas), ela também sai incompleta, com "não confirmou o início".
- **"Início da conversa" quer dizer neste computador.** Mesmo com a confirmação do WhatsApp Web, mensagens que só estão no celular não entram.
- **Banco local.** A consulta ao banco local (`msgFindBefore`) só existe a partir da versão 2.3000.1034162388 do WhatsApp Web; nas anteriores, a extensão usa a forma antiga (`msgFindQuery`). Se nenhuma servir, ou se a consulta falhar no meio, a leitura segue pelo carregador de mensagens antigas, mais lento.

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

1. `sh scripts/build-zip.sh` gera `pacote/backup-chats-1.2.0.zip`. O script recusa o pacote se houver:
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

- **Conta real do WhatsApp Web.** Tudo foi testado só na página falsa. Ela imita os dados internos e a tela conforme o código de duas bibliotecas mantidas (whatsapp-web.js e wa-js) e de uma extensão mantida. Numa conta real, ficaram sem conferência:
  - os nomes internos (`WAWebCollections`, `loadEarlierMsgs({ chat })`, `downloadMedia`, `InMemoryMediaBlobCache`, `toPn`, `getMaybeMePnUser`) e os atributos das conversas e mensagens;
  - **que carregar mensagens antigas e baixar mídias sem abrir a conversa não marca nada como lido.** É o que as duas bibliotecas fazem (elas marcam como lido só com uma chamada própria, `sendSeen`, que a extensão nunca chama), mas não foi visto numa conta;
  - o que `downloadMedia` faz com mídia expirada no servidor: as opções são as mesmas das duas bibliotecas;
  - a leitura pela tela: lista, mensagens, mídias, painel de dados, membros, selo de não lida e o clique para abrir.
- **Conversas muito grandes de verdade** (dezenas de milhares de mensagens) e mídias grandes (vídeos de centenas de MB).
- **Chrome com interface.** Painel lateral aberto pelo ícone, atalho, troca de aba de verdade pausando a exportação, diálogo de salvar arquivo e cópia do diagnóstico para a área de transferência. Os testes abriram o painel como uma aba comum no Chromium sem interface.
- **Como o WhatsApp real se comporta sem internet ou com histórico só no celular:** se ele marca `noEarlierMsgs` e o que o carregador devolve nesses casos. A 1.1.1 trata os dois sem dizer que a conversa está completa, mas isso foi conferido só com o carregador falso.
- **O banco local real:** o formato exato do que `msgFindBefore` devolve (ordem das mensagens, campos crus) e se `Msg.getMessagesById` traz o modelo com `downloadMedia`. A extensão aceita a lista nas duas ordens e cai para o carregador se a consulta falhar, mas tudo isso foi conferido só na página falsa, que segue o código do wa-js e do whatsapp-web.js.
- **Windows e macOS.** Só Linux. Nomes de arquivo foram tratados para Windows (caracteres e nomes reservados), mas não testados lá.
- **Abrir os arquivos no Excel, Google Contatos e iOS/Android.** O XLSX foi relido com SheetJS e o VCF conferido pela estrutura, mas não importados nesses programas.
- **Leitor de tela.**
- **Painel da Web Store e revisão da Google.**

## Versões

**1.2.0** (7 de dezembro de 2026):
- histórico pelo banco local do WhatsApp Web (`msgFindBefore`), com o fim da conversa confirmado e muito mais rápido; o carregador fica de reserva;
- formato MD (Markdown);
- escolha "Com mídias" ou "Só o texto (rápido)";
- mídias depois do texto, com "N de M", e cancelar nas mídias não corta a conversa;
- mídias mais confiáveis (mensagens fora da memória, `filehash` do `mediaObject`, download em "FETCHING").

**1.1.1** (7 de dezembro de 2026): correções da revisão independente do caminho pelos dados internos:
- conversa sai completa só quando o WhatsApp confirma o fim; erro, lentidão ou carga sem confirmação viram "incompleta" com o motivo;
- um pedido por vez de verdade (cargas, downloads e membros), sem chamadas por semelhança de nome;
- leitura de trás para frente sem perder mensagens em cargas grandes, conferência final e ordem pela data exata;
- autores e avisos de grupo sem atribuição errada; arquivadas, aba escondida e diagnóstico com o painel reaberto.

**1.1.0** (7 de dezembro de 2026):
- leitura pelos dados internos do WhatsApp Web, sem abrir as conversas: datas exatas, não lidas e arquivadas, membros com número e mídias baixadas pelo próprio WhatsApp;
- a leitura pela tela vira reserva e foi corrigida (clique no nome dentro da linha, conversa que ficou não lida, listagens simultâneas);
- não gera `.zip` vazio e explica o motivo de cada conversa;
- "Copiar diagnóstico";
- relatório com a fonte da leitura e o detalhe técnico dos erros.

**1.0.0** (7 de dezembro de 2026): primeira versão.
