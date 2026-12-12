# Aba "Práticas de privacidade" (Privacy practices) do painel da Chrome Web Store

O painel pede quatro coisas:
- a descrição do propósito único;
- uma justificativa para cada permissão declarada no manifest;
- a declaração de código remoto;
- o uso de dados.

Referência: https://developer.chrome.com/docs/webstore/cws-dashboard-privacy.

Os revisores leem em inglês. Por isso cada campo traz o texto para colar em inglês e a tradução logo abaixo.

## Single purpose (propósito único)

```
Focus Mode blocks the websites the user chooses for a time the user sets. Once a focus session starts it cannot be cancelled or shortened before it ends; the user can only add sites or extend the time.
```

> O Modo Foco bloqueia os sites que o usuário escolhe, pelo tempo que ele define. Depois de iniciado, o foco não pode ser cancelado nem encurtado antes do fim; só dá para adicionar sites ou prolongar o tempo.

## Permission justification (justificativa de cada permissão)

### declarativeNetRequestWithHostAccess

```
Used to block the sites the user chose. During a focus session the extension adds one dynamic redirect rule per chosen site (main_frame only) that sends the navigation to the extension's own block page (src/blocked.html), and removes the rules when the session ends. Rules never read or change page content or request data. The "WithHostAccess" variant is used so that no access is granted for any site the user did not add: rules only work on sites the user explicitly granted.
```

> Bloqueia os sites escolhidos. Durante o foco, a extensão cria uma regra dinâmica de redirecionamento por site, só para a navegação principal, que leva à página de bloqueio da própria extensão, e remove as regras no fim. As regras nunca leem nem alteram o conteúdo das páginas. A variante "WithHostAccess" faz as regras valerem só nos sites que o usuário liberou.

### Host permissions (optional_host_permissions: `*://*/*`)

```
Requested at runtime, one site at a time (for example *://*.instagram.com/*), only when the user adds that site to the block list, so Chrome shows the user exactly which site is involved. Needed because (1) declarativeNetRequest redirect rules require host access to the blocked site, and (2) the extension must recognise tabs already open on that site (tab URL) to send them to the block page when focus starts. No host access is requested at install time, none is used for sites outside the user's list, and access to a site is released when the user removes it from the list.
```

> Pedida na hora, um site por vez, só quando o usuário adiciona o site à lista, para o Chrome mostrar exatamente qual site está envolvido. É necessária porque as regras de redirecionamento exigem acesso ao site bloqueado e porque a extensão precisa reconhecer as abas já abertas nele. Nada é pedido na instalação, e o acesso a um site é devolvido quando ele sai da lista.

### storage

```
Stores, only on the user's device (chrome.storage.local): the block list; the absolute start and end time of the current focus session and how many times each blocked site was opened during it (shown to the user as "blocked attempts"); the last finished session, for the summary card; a history of the last 100 sessions with start, end, length, number of sites and number of attempts but no site names (shown as "today: N sessions"); and the last duration picked. chrome.storage.session briefly keeps sites waiting for the user's answer to Chrome's permission prompt. This lets a session survive closing Chrome, restarting the computer and service worker suspension. Nothing is synced or sent anywhere.
```

> Guarda só no aparelho: a lista de sites; o início e o término do foco atual e quantas vezes cada site bloqueado foi aberto nele (o "tentativas bloqueadas" da tela); o último foco concluído, para o resumo; um histórico dos últimos 100 focos com início, término, duração, número de sites e de tentativas, sem os nomes dos sites (o "Hoje: N focos"); e a última duração escolhida. O `chrome.storage.session` guarda por pouco tempo os sites que esperam a resposta ao pedido de permissão. Nada é sincronizado nem enviado.

### alarms

```
Ends the focus session at the saved end time (one alarm at that exact time) and refreshes the time-left badge on the toolbar icon once a minute. Alarms are used because the service worker may be suspended at any moment; the end time itself is always read from storage, never from an in-memory counter.
```

> Encerra o foco no horário salvo e atualiza o contador no ícone uma vez por minuto. O horário de término é sempre lido do armazenamento, nunca de um contador em memória.

### notifications

```
Shows a single "Focus complete" notification when a focus session ends (including when Chrome is reopened after the end time), so the user knows the sites are available again.
```

> Mostra uma única notificação "Foco concluído" quando o foco termina, inclusive ao reabrir o Chrome depois do término.

### Atalho de teclado (não é permissão)

O atalho `Alt+Shift+F` vem da chave `commands` do manifest (comando reservado `_execute_action`, que abre o popup). Não é uma permissão e não aparece nesta aba. Referência: https://developer.chrome.com/docs/extensions/reference/api/commands.

## Remote code (código remoto)

Escolher **"No, I am not using remote code"**. Todo o JavaScript e as fontes estão no pacote: não há scripts externos, `eval`, Google Fonts nem bibliotecas baixadas.

## Data usage (uso de dados)

**Correção em relação à versão 1.0.0.** A orientação anterior era não marcar nenhuma categoria. A FAQ de dados do usuário da Web Store diz o contrário para dados que ficam no aparelho:

> "Extensions are required to disclose how they handle user data, even when data is processed or stored locally on a user's device and is not transmitted to external servers or third parties."
> ([User Data FAQ, pergunta 3](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq))

A mesma FAQ inclui, entre os dados do usuário, a atividade de navegação: "any information about the websites or other web resources a user requests or interacts with, including the domains or URLs the browser interacts with" (pergunta 4).

O Modo Foco faz isso, sempre no aparelho e sem enviar nada:
- confere o endereço das abas **só dos sites da lista**, para mandá-las à página de bloqueio;
- guarda a lista de domínios e quantas vezes cada site bloqueado foi aberto durante o foco.

Por isso:

1. Na pergunta "What personal and sensitive data do you plan to collect from users now or in the future?", marque **só Web history** ("The list of web pages a user has visited, as well as associated data such as page title and time of visit"). É a categoria mais próxima da contagem de tentativas por site. Não marque as outras: Personally identifiable information, Health information, Financial and payment information, Authentication information, Personal communications, Location, User activity e Website content.
2. Marque as três declarações. Na imagem da documentação elas aparecem assim:
   - I do not sell user data to third parties.
   - I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
   - I do not use or transfer user data to determine creditworthiness or for lending purposes.

O painel avisa que esse formulário aparece publicamente na página do item. A ficha da loja vai mostrar *Web history*, e a descrição e a política explicam que nada sai do computador.

Os nomes e as definições acima vêm da imagem do formulário na página [Fill out the privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), atualizada pela última vez em 2020. O painel atual pode ter mudado algum texto: confira na hora de preencher. Nenhuma conta de desenvolvedor foi usada.

**Política de privacidade:** `store/privacy-policy.html`, no visual da A Nova Advocacia. Ela explica o que a extensão usa e guarda, por quanto tempo e como apagar, como a FAQ sugere (pergunta 7). Precisa estar num endereço público, por exemplo no GitHub Pages do repositório. Coloque esse endereço no campo "Privacy policy". Publicada junto com a pasta da extensão, a página usa as fontes de `fonts/`; sozinha, usa as fontes do sistema.
