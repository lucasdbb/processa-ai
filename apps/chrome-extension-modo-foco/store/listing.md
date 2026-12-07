# Ficha da Chrome Web Store: Modo Foco

Textos para a aba **Ficha da loja** (Store listing) do painel do desenvolvedor.

- O **nome** e o **resumo** vêm do `manifest.json`, pelos arquivos `_locales/<idioma>/messages.json`, chaves `extName` e `extDescription`. Eles estão repetidos abaixo para conferência.
- A **descrição** é colada no painel, uma por idioma.

Limites conferidos pelo script `scripts/messages.py`: nome até 75 caracteres e resumo até 132.

## Português (Brasil): idioma principal

**Nome (38 caracteres):**
Modo Foco: bloqueie sites por um tempo

**Resumo (113 caracteres):**
Bloqueie os sites que tiram sua atenção por um tempo definido. Depois de iniciado, o foco não pode ser cancelado.

**Descrição:**

```
Escolha os sites que tiram sua atenção, defina por quanto tempo e comece. Até o fim do foco, esses sites não abrem: quem tentar entrar vê uma página com a contagem regressiva e o horário em que eles voltam.

Sem volta, de propósito
• Depois de iniciado, o foco não pode ser cancelado, pausado nem encurtado.
• Durante o foco só dá para deixar o bloqueio mais forte: adicionar sites e prolongar o tempo.
• Antes de começar, a extensão mostra quais sites ficarão bloqueados e até que horas, e pede confirmação.

Como funciona
• Um clique nas sugestões (WhatsApp Web, Instagram, YouTube, Facebook, X, TikTok e Netflix) ou digite o site. Pode colar o endereço completo (ex.: https://www.instagram.com/explore): a extensão guarda só o domínio.
• Bloquear um domínio bloqueia também os subdomínios dele: instagram.com inclui m.instagram.com.
• Escolha 25, 50 ou 90 minutos, ou qualquer tempo de 1 minuto a 12 horas, e veja o horário de término antes de começar.
• Abas que já estavam abertas nesses sites também são bloqueadas na hora.
• O foco continua valendo se você fechar e reabrir o Chrome ou reiniciar o computador. Quando o tempo acaba, os sites voltam sozinhos e aparece a notificação "Foco concluído".

Durante e depois do foco
• Anel de progresso e contagem regressiva no popup e na página de bloqueio; o tempo restante também aparece no ícone e no título da aba.
• Contador de tentativas: veja quantas vezes você tentou abrir um site bloqueado.
• Resumo no fim de cada foco e quantos focos você fez hoje.
• Atalho Alt+Shift+F para abrir o Modo Foco (dá para mudar em chrome://extensions/shortcuts).

Privacidade
• Nada sai do seu navegador. A lista de sites, os horários, as tentativas e o histórico de focos ficam só no seu computador. Sem servidor, análise de uso ou anúncios.
• Na hora de adicionar um site, o Chrome pede acesso só àquele site. A extensão não pede acesso a todos os sites.

Limites (honestos)
A extensão não impede que você a desative em chrome://extensions, use outro navegador ou uma aba anônima (a menos que você permita a extensão no modo anônimo). Adiantar o relógio do computador encerra o foco antes. Atrasar o relógio, ao contrário, nunca encurta o foco.

Visual da A Nova Advocacia. Disponível em português e inglês.
```

## English

**Name (38 characters):**
Focus Mode: block sites for a set time

**Summary (94 characters):**
Block distracting sites for a set time. Once started, focus can't be cancelled, only extended.

**Description:**

```
Choose the sites that steal your attention, set how long, and start. Until focus ends, those sites won't open: anyone who tries sees a page with a countdown and the time they come back.

No way back, on purpose
• Once started, focus can't be cancelled, paused or shortened.
• During focus you can only make the block stronger: add sites and extend the time.
• Before starting, the extension shows which sites will be blocked and until when, and asks you to confirm.

How it works
• One click on a suggestion (WhatsApp Web, Instagram, YouTube, Facebook, X, TikTok and Netflix) or type the site. You can paste a full address (e.g. https://www.instagram.com/explore): only the domain is kept.
• Blocking a domain also blocks its subdomains: instagram.com includes m.instagram.com.
• Pick 25, 50 or 90 minutes, or any time from 1 minute to 12 hours, and see the end time before you start.
• Tabs already open on those sites are blocked right away.
• Focus keeps going if you close and reopen Chrome or restart your computer. When time is up, the sites come back on their own and a "Focus complete" notification appears.

During and after focus
• Progress ring and countdown in the popup and on the block page; the time left also shows on the icon and in the tab title.
• Attempt counter: see how many times you tried to open a blocked site.
• A summary at the end of each session, and how many sessions you did today.
• Alt+Shift+F shortcut to open Focus Mode (change it at chrome://extensions/shortcuts).

Privacy
• Nothing leaves your browser. The site list, times, attempts and session history stay on your computer only. No server, analytics or ads.
• When you add a site, Chrome asks for access to that site only. The extension never asks for access to all sites.

Honest limits
The extension can't stop you from disabling it in chrome://extensions, using another browser, or using an incognito window (unless you allow the extension in incognito). Moving the computer clock forward ends focus early; moving it back never shortens focus.

Designed by A Nova Advocacia. Available in English and Portuguese.
```

## Outros campos da ficha

| Campo | Valor |
|---|---|
| Categoria | Produtividade › Fluxo de trabalho e planejamento (Productivity › Workflow & Planning) |
| Idioma principal | Português (Brasil) |
| Ícone da loja | `icons/icon-128.png`: gradiente ciano → roxo da A Nova Advocacia, arte de 96 px com 16 px de margem transparente, como pede a documentação |
| Capturas de tela (1280x800) | `store/images/pt-BR/1-sites-e-tempo.png`, `2-foco-em-andamento.png`, `3-pagina-de-bloqueio.png` (versões em inglês em `store/images/en/`) |
| Imagem promocional pequena (440x280) | `store/images/pt-BR/promo-pequena-440x280.png` (inglês: `store/images/en/`) |
| Site oficial / suporte | o endereço do repositório ou um e-mail de contato do dono |

Tamanhos das imagens: https://developer.chrome.com/docs/webstore/images.

As imagens são geradas pela extensão rodando de verdade no Chromium (`scripts/store-images.cjs`). Para refazer depois de mudar a interface:

```bash
CHROME_PATH=/caminho/do/chrome NODE_PATH=/pasta/node_modules node scripts/store-images.cjs
```
