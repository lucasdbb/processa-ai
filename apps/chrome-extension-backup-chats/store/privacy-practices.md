# Aba "Práticas de privacidade" (Privacy practices) do painel da Chrome Web Store

O painel pede quatro coisas:
- a descrição do propósito único;
- uma justificativa para cada permissão declarada no manifest;
- a declaração de código remoto;
- o uso de dados.

Referência: https://developer.chrome.com/docs/webstore/cws-dashboard-privacy. Os revisores leem em inglês, por isso cada campo traz o texto em inglês e a tradução logo abaixo.

## Single purpose (propósito único)

```
Chat Backup for WA exports, to the user's own computer, the chats, media and contacts the user already accesses in their own WhatsApp Web account. It reads the WhatsApp Web page (and the data that page already holds) in the user's browser and saves local files (HTML, XLSX, JSON, Markdown, CSV, VCF) inside a .zip. It never sends, deletes, forwards or marks messages, and never sends data anywhere.
```

> Exporta para o computador do usuário as conversas, mídias e contatos que ele já acessa na própria conta do WhatsApp Web. Lê a página do WhatsApp Web (e os dados que ela já guarda) no navegador e salva arquivos locais num .zip. Nunca envia, apaga, encaminha ou marca mensagens e nunca envia dados para lugar nenhum.

## Permission justification (justificativa de cada permissão)

### Host permission: `https://web.whatsapp.com/*` (e os dois content scripts restritos a esse endereço)

```
Two bundled content scripts run only on https://web.whatsapp.com/*. One of them is declared with "world": "MAIN" so it can read, without changing anything, the data the WhatsApp Web page already holds in the browser: the chat list, the messages and media of the chats the user selects (older messages are read from the local message store WhatsApp Web keeps on the computer, or, when that is not available, loaded one batch at a time, with pauses, as scrolling to the top would), and group members for contact export. It never opens chats and never calls functions that send, delete, forward or mark messages as read. If that data is not available, the other content script reads the page itself (it only clicks to open a chat, its info panel, "View all" members and "Read more"). Host access to this single site is also needed to find the WhatsApp Web tab (tabs.query by URL). No other site is accessed.
```

> Dois content scripts do pacote rodam só em web.whatsapp.com. Um deles, declarado com "world": "MAIN", lê sem alterar nada os dados que a página do WhatsApp Web já guarda no navegador: a lista de conversas, as mensagens e mídias das conversas escolhidas (mensagens antigas lidas do banco local que o WhatsApp Web guarda no computador ou, se ele não estiver disponível, uma carga por vez, com pausas, como quem rola até o topo) e os membros dos grupos, para a exportação de contatos. Ele nunca abre conversas nem chama funções que enviam, apagam, encaminham ou marcam mensagens como lidas. Se esses dados não estiverem disponíveis, o outro content script lê a própria página: só clica para abrir uma conversa, o painel de dados, "Ver todos" e "Ler mais". O acesso a esse único site também serve para achar a aba do WhatsApp Web. Nenhum outro site é acessado.

### sidePanel

```
The extension's interface (chat list, options, progress and result) is shown in Chrome's side panel, next to the WhatsApp Web tab, so the user can follow a long export.
```

> A interface fica no painel lateral, ao lado da aba do WhatsApp Web, para acompanhar exportações longas.

### downloads

```
Saves the .zip the user asked for to the Downloads folder with chrome.downloads.download, and lets the user show it in the folder (chrome.downloads.show). No other downloads are read or changed.
```

> Salva o .zip pedido pelo usuário na pasta Downloads e permite mostrar o arquivo na pasta. Nenhum outro download é lido ou alterado.

### offscreen

```
The .zip is built in an offscreen document (reason BLOBS) because it needs Blob and URL.createObjectURL, which the service worker does not have. The document only receives data from the extension's own content script and closes when the file is saved.
```

> O .zip é montado num documento offscreen (motivo BLOBS), porque precisa de Blob e URL.createObjectURL, que o service worker não tem. O documento só recebe dados do próprio content script e fecha quando o arquivo é salvo.

### storage

```
chrome.storage.local keeps only preferences (formats, media option, reading pace, selected tab) and the date the user accepted the responsible-use notice for contact export. chrome.storage.session keeps the progress of the current export (chat titles as shown in the chat list, which may be a contact's name or number, plus counts and status) so the side panel can show it after being reopened; it is cleared when the browser closes. No message text, exported contact list or media is stored in either.
```

> O chrome.storage.local guarda só preferências e a data em que o usuário aceitou o aviso de uso responsável. O chrome.storage.session guarda o progresso da exportação em andamento (os títulos das conversas como aparecem na lista, que podem ser o nome ou o número do contato, mais contagens e situação) para o painel mostrar depois de reaberto; ele some quando o navegador fecha. Nenhum texto de mensagem, lista de contatos exportada ou mídia fica guardado.

### Atalho de teclado (não é permissão)

`Alt+Shift+E` vem da chave `commands` do manifest, com o comando reservado `_execute_action`. Não é uma permissão e não aparece nesta aba. Referência: https://developer.chrome.com/docs/extensions/reference/api/commands.

## Remote code (código remoto)

Escolher **"No, I am not using remote code"**. Todo o JavaScript está no pacote: SheetJS 0.20.3 e fflate 0.8.3 vêm empacotados pelo build, e as fontes também. Não há scripts externos nem `eval`. O script `scripts/build-zip.sh` confere que nenhum script remoto entrou no pacote.

## Data usage (uso de dados)

A FAQ de dados do usuário da Web Store pede para declarar o tratamento de dados **mesmo quando eles ficam só no aparelho**:

> "Extensions are required to disclose how they handle user data, even when data is processed or stored locally on a user's device and is not transmitted to external servers or third parties."
> ([User Data FAQ, pergunta 3](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq))

A extensão trata, sempre no computador do usuário e sem enviar nada, três tipos de dado.

1. Na pergunta "What personal and sensitive data do you plan to collect from users now or in the future?", marque:
   - **Personally identifiable information**: nomes e telefones de contatos e membros de grupos;
   - **Personal communications**: mensagens das conversas;
   - **Website content**: textos, imagens, vídeos e áudios exibidos na página.

   Não marque Health information, Financial and payment information, Authentication information, Location, Web history nem User activity.
2. Marque as três declarações. Na imagem da documentação elas aparecem assim:
   - I do not sell user data to third parties.
   - I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
   - I do not use or transfer user data to determine creditworthiness or for lending purposes.

O formulário aparece publicamente na página do item. A descrição e a política explicam que nada sai do computador.

Os nomes das categorias vêm da imagem do formulário na página [Fill out the privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), atualizada pela última vez em 2020. Confira no painel na hora de preencher. Nenhuma conta de desenvolvedor foi usada.

**Política de privacidade:** `store/privacy-policy.html`. Publique-a num endereço público (por exemplo, GitHub Pages) e informe o link no campo "Privacy policy".
