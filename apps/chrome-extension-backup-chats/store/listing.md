# Ficha da Chrome Web Store: Backup de Chats para WA

Textos para a aba **Ficha da loja** (Store listing) do painel do desenvolvedor.

- O **nome** e o **resumo** vêm do `manifest.json`, pelos arquivos `public/_locales/<idioma>/messages.json`, chaves `extName` e `extDescription`. Eles estão repetidos abaixo para conferência.
- A **descrição** é colada no painel, uma por idioma.

O script `scripts/messages.py` confere três limites:
- o nome tem até 75 caracteres;
- o resumo tem até 132 caracteres;
- o nome, o nome curto e o título do ícone não usam "WhatsApp".

Os textos falam em "WhatsApp Web" só para dizer com o que a extensão funciona, sempre junto do aviso de independência.

## Português (Brasil): idioma principal

**Nome (45 caracteres):**
Backup de Chats para WA: conversas e contatos

**Resumo (111 caracteres):**
Exporte em lote conversas, mídias e contatos do WhatsApp Web para o seu computador. Tudo local, nada é enviado.

**Descrição:**

```
Faça backup das conversas que você já acessa no WhatsApp Web, várias de uma vez, direto para o seu computador.

Aviso: o Backup de Chats para WA é uma extensão independente. Não tem vínculo com o WhatsApp nem com a Meta, nem é endossada por elas. WhatsApp é marca da WhatsApp LLC.

Backup de conversas em lote
• Abra o WhatsApp Web, clique no ícone e escolha as conversas e os grupos (com busca e "selecionar todas").
• Escolha o período (tudo ou de/até) e o formato: HTML para ler offline com visual de chat, XLSX (Excel), JSON ou MD (Markdown, para editores de texto e de notas ou uma IA). Dá para marcar mais de um.
• Com mídias ou só o texto: com mídias, fotos, figurinhas, vídeos, áudios e documentos vão numa pasta junto da conversa, um arquivo por vez, depois do texto. Só o texto é bem mais rápido.
• O resultado é um .zip com uma pasta por conversa e um relatório do que foi exportado e do que ficou de fora.

Exportação de contatos
• Números das conversas individuais e membros dos grupos, em XLSX, CSV, JSON ou VCF.
• Campos: nome disponível, telefone, conversa de origem, tipo (individual ou grupo) e função no grupo (admin ou membro).
• Números repetidos viram um contato só.

Progresso em tempo real
• Mostra qual conversa está sendo lida, quantas faltam e o que deu errado em cada uma.
• Cancelar para na hora e entrega o que já foi feito.

Só leitura, em ritmo humano
• A extensão nunca envia, apaga, encaminha ou marca mensagens, não entra nem sai de grupos e não muda nada na sua conta.
• As conversas são lidas sem serem abertas, a partir do que o WhatsApp Web já guarda no seu navegador. Quando isso não é possível, a extensão lê pela tela e deixa de fora as conversas não lidas, porque abri-las marcaria as mensagens como lidas.
• O histórico é lido do que o WhatsApp Web já guarda no seu computador, sem abrir as conversas; mídias e cargas de mensagens antigas vêm aos poucos, com pausas, no ritmo que você escolher (calmo, normal ou rápido).

Privacidade
• Tudo é processado no seu navegador. Nenhuma conversa, contato ou mídia sai do seu computador.
• Sem servidor, sem análise de uso, sem telemetria e sem código remoto.

Uso responsável
Os dados exportados incluem informações de outras pessoas. Guarde e use esses dados respeitando a privacidade de cada um e a LGPD. Não use a lista de contatos para disparo em massa.

Limites
• Só entra o que o WhatsApp Web tem no seu computador. Histórico antigo que só está no celular e mídias que não estão mais disponíveis ficam listados no relatório.
• Mantenha a aba do WhatsApp Web aberta e visível durante a exportação.
• Se o WhatsApp Web mudar, a extensão usa a outra forma de leitura ou avisa, e não exporta dados incompletos.

Visual da A Nova Advocacia. Disponível em português e inglês.
```

## English

**Name (38 characters):**
Chat Backup for WA: chats and contacts

**Summary (110 characters):**
Batch-export WhatsApp Web chats, media and contacts to your computer. Everything stays local; nothing is sent.

**Description:**

```
Back up the chats you already access on WhatsApp Web, many at once, straight to your computer.

Notice: Chat Backup for WA is an independent extension. It is not affiliated with, endorsed by or connected to WhatsApp or Meta. WhatsApp is a trademark of WhatsApp LLC.

Batch chat backup
• Open WhatsApp Web, click the icon and pick chats and groups (with search and "select all").
• Choose the period (everything or from/to) and the format: HTML to read offline with a chat look, XLSX (Excel), JSON or MD (Markdown, for text and note editors or an AI). You can pick more than one.
• With media or text only: with media, photos, stickers, videos, audio and documents go in a folder next to the chat, one file at a time, after the text. Text only is much faster.
• The result is a .zip with one folder per chat and a report of what was exported and what was left out.

Contact export
• Numbers from individual chats and group members, as XLSX, CSV, JSON or VCF.
• Fields: available name, phone, source chat, type (individual or group) and group role (admin or member).
• Repeated numbers are merged automatically.

Real-time progress
• Shows which chat is being read, how many are left and what went wrong in each one.
• Cancelling stops right away and keeps what is done.

Read-only, at a human pace
• The extension never sends, deletes, forwards or marks messages, never joins or leaves groups and never changes anything in your account.
• Chats are read without being opened, from what WhatsApp Web already keeps in your browser. When that is not possible, the extension reads the screen and leaves out chats with unread messages, because opening them would mark the messages as read.
• Older messages are loaded little by little, with pauses, at the pace you choose (calm, normal or fast).

Privacy
• Everything is processed in your browser. No chat, contact or media leaves your computer.
• No server, no analytics, no telemetry and no remote code.

Responsible use
Exported data includes other people's information. Store and use it respecting each person's privacy and data protection laws. Don't use the contact list for mass messaging.

Limits
• Only what WhatsApp Web has on your computer is exported. Old history kept only on the phone and media no longer available are listed in the report.
• Keep the WhatsApp Web tab open and visible during the export.
• If WhatsApp Web changes, the extension switches to its other way of reading or warns you, and does not export incomplete data.

Designed by A Nova Advocacia. Available in English and Portuguese.
```

## Outros campos da ficha

| Campo | Valor |
|---|---|
| Categoria | Produtividade › Ferramentas (Productivity › Tools) |
| Idioma principal | Português (Brasil) |
| Ícone da loja | `public/icons/icon-128.png`: gradiente ciano → roxo da A Nova Advocacia com um balão e uma seta de download. A arte tem 96 px, com 16 px de margem transparente. |
| Capturas de tela (1280x800) | `store/images/pt-BR/1-conversas-e-formatos.png`, `2-progresso.png`, `3-contatos.png`, `4-html-offline.png` (inglês em `store/images/en/`) |
| Imagem promocional pequena (440x280) | `store/images/pt-BR/promo-pequena-440x280.png` (inglês: `store/images/en/`) |
| Site oficial / suporte | o endereço do repositório ou um e-mail de contato do dono |

As capturas mostram só o painel da extensão e o HTML exportado, com dados inventados (página falsa dos testes). Nada da interface nem da marca do WhatsApp aparece.

Tamanhos das imagens: https://developer.chrome.com/docs/webstore/images.
