# Gera _locales/<idioma>/messages.json a partir de uma tabela única (pt-BR e en),
# para os dois idiomas terem sempre as mesmas chaves e os mesmos marcadores.
# Rodar na pasta da extensão: python3 scripts/messages.py
import json, os, re

M = {
  # chave: (pt-BR, en)
  'extName': ('Modo Foco: bloqueie sites por um tempo', 'Focus Mode: block sites for a set time'),
  'extShortName': ('Modo Foco', 'Focus Mode'),
  'extDescription': ('Bloqueie os sites que tiram sua atenção por um tempo definido. Depois de iniciado, o foco não pode ser cancelado.',
                     "Block distracting sites for a set time. Once started, focus can't be cancelled, only extended."),
  'actionTitle': ('Modo Foco', 'Focus Mode'),
  'sitesHeading': ('Sites bloqueados', 'Blocked sites'),
  'siteInputLabel': ('Site para bloquear', 'Site to block'),
  'siteInputPlaceholder': ('ex.: instagram.com', 'e.g. instagram.com'),
  'addButton': ('Adicionar', 'Add'),
  'removeSiteLabel': ('Remover $SITE$', 'Remove $SITE$'),
  'lockedSiteLabel': ('travado até o fim do foco', 'locked until focus ends'),
  'emptyList': ('Nenhum site na lista ainda.', 'No sites on the list yet.'),
  'subdomainNote': ('Pode colar o endereço completo. Bloquear um domínio bloqueia também os subdomínios dele.',
                    'You can paste a full address. Blocking a domain also blocks its subdomains.'),
  'durationHeading': ('Duração', 'Duration'),
  'presetMinutes': ('$MIN$ min', '$MIN$ min'),
  'customLabel': ('Minutos', 'Minutes'),
  'customHint': ('De 1 minuto a 12 horas (720 minutos).', 'From 1 minute to 12 hours (720 minutes).'),
  'startButton': ('Iniciar foco', 'Start focus'),
  'startNeedsSites': ('Adicione pelo menos um site para iniciar.', 'Add at least one site to start.'),
  'confirmStartTitle': ('Iniciar foco?', 'Start focus?'),
  'confirmStartOne': ('O site $SITES$ ficará bloqueado até $TIME$. Não dá para cancelar. Iniciar?',
                      "$SITES$ will be blocked until $TIME$. This can't be cancelled. Start?"),
  'confirmStartMany': ('Os sites $SITES$ ficarão bloqueados até $TIME$. Não dá para cancelar. Iniciar?',
                       "$SITES$ will be blocked until $TIME$. This can't be cancelled. Start?"),
  'confirmBack': ('Agora não', 'Not now'),
  'confirmStart': ('Iniciar', 'Start'),
  'timeTomorrow': ('amanhã às $TIME$', 'tomorrow at $TIME$'),
  'focusHeading': ('Foco em andamento', 'Focus in progress'),
  'timerLabel': ('Tempo restante', 'Time left'),
  'focusUntil': ('Bloqueado até $TIME$', 'Blocked until $TIME$'),
  'focusLockedNote': ('Não dá para cancelar, pausar nem encurtar. Você pode adicionar sites e prolongar o tempo.',
                      "You can't cancel, pause or shorten it. You can add sites and extend the time."),
  'extendHeading': ('Prolongar', 'Extend'),
  'extendButton': ('+$MIN$ min', '+$MIN$ min'),
  'extendButtonLabel': ('Prolongar $MIN$ minutos', 'Extend by $MIN$ minutes'),
  'confirmExtendTitle': ('Prolongar o foco?', 'Extend focus?'),
  'confirmExtendText': ('O bloqueio passa a ir até $TIME$. Não dá para desfazer.', "The block will last until $TIME$. This can't be undone."),
  'confirmExtend': ('Prolongar', 'Extend'),
  'revokedWarning': ('Você retirou o acesso a $SITES$ em chrome://extensions, e o Chrome deixou de bloquear esse endereço. Remova e adicione o site de novo quando o foco acabar.',
                     'You removed access to $SITES$ in chrome://extensions, so Chrome stopped blocking it. Remove and add the site again after focus ends.'),
  'statusAdded': ('$SITE$ adicionado à lista.', '$SITE$ added to the list.'),
  'statusRemoved': ('$SITE$ removido da lista.', '$SITE$ removed from the list.'),
  'statusStarted': ('Foco iniciado até $TIME$.', 'Focus started until $TIME$.'),
  'statusExtended': ('Foco prolongado até $TIME$.', 'Focus extended until $TIME$.'),
  'errEmpty': ('Digite o endereço de um site.', 'Type a site address.'),
  'errInvalid': ('“$INPUT$” não é um endereço de site válido. Exemplo: instagram.com',
                 '“$INPUT$” is not a valid site address. Example: instagram.com'),
  'errScheme': ('Use o endereço de um site (http ou https).', 'Use a website address (http or https).'),
  'errIp': ('Use o nome do site, não um endereço IP.', 'Use the site name, not an IP address.'),
  'errDuplicate': ('$SITE$ já está na lista.', '$SITE$ is already on the list.'),
  'errCovered': ('Já bloqueado por $SITE$, que inclui os subdomínios.', 'Already blocked by $SITE$, which includes subdomains.'),
  'errTooMany': ('A lista aceita até $MAX$ sites.', 'The list holds up to $MAX$ sites.'),
  'errPermission': ('Sem a permissão de acesso a $SITE$, a extensão não consegue bloqueá-lo.',
                    "Without access to $SITE$, the extension can't block it."),
  'errMinutesInvalid': ('Digite um número inteiro de minutos.', 'Type a whole number of minutes.'),
  'errMinutesRange': ('Escolha de 1 a 720 minutos (12 horas).', 'Choose from 1 to 720 minutes (12 hours).'),
  'errLocked': ('Durante o foco não dá para remover sites.', "Sites can't be removed during focus."),
  'errActive': ('Já há um foco em andamento.', 'A focus session is already running.'),
  'errTooLong': ('O foco pode ir no máximo até 12 horas a partir de agora.', 'Focus can last at most 12 hours from now.'),
  'errInactive': ('O foco já terminou.', 'Focus has already ended.'),
  'errGeneric': ('Algo deu errado. Tente de novo.', 'Something went wrong. Please try again.'),
  'footerLimits': ('Vale só neste navegador e fora da aba anônima. Desativar a extensão desfaz o bloqueio.',
                   'Works only in this browser and outside incognito. Disabling the extension lifts the block.'),
  'blockedPageTitle': ('Site bloqueado · Modo Foco', 'Site blocked · Focus Mode'),
  'blockedHeading': ('$SITE$ está bloqueado', '$SITE$ is blocked'),
  'blockedHeadingGeneric': ('Este site está bloqueado', 'This site is blocked'),
  'blockedUntil': ('Liberado às $TIME$', 'Available again at $TIME$'),
  'blockedUntilTomorrow': ('Liberado amanhã às $TIME$', 'Available again tomorrow at $TIME$'),
  'blockedEncourage': ('Você escolheu este tempo de foco. Volte ao que importa.', 'You chose this focus time. Get back to what matters.'),
  'blockedLimits': ('Limites: o bloqueio não vale em aba anônima, em outro navegador ou se a extensão for desativada em chrome://extensions. Adiantar o relógio do computador encerra o foco antes.',
                    'Limits: the block does not apply in incognito, in other browsers, or if the extension is disabled in chrome://extensions. Moving the computer clock forward ends focus early.'),
  'endingText': ('Encerrando o foco…', 'Ending focus…'),
  'doneHeading': ('Foco concluído', 'Focus complete'),
  'doneText': ('O bloqueio acabou. Bom trabalho!', 'The block is over. Well done!'),
  'doneOpenSite': ('Abrir $SITE$', 'Open $SITE$'),
  'notifyDoneTitle': ('Foco concluído', 'Focus complete'),
  'notifyDoneMessage': ('Os sites bloqueados voltaram a abrir. Bom trabalho!', 'Your blocked sites are open again. Well done!'),
}

# Ordem fixa dos valores passados em chrome.i18n.getMessage(chave, [valores]):
# numa mensagem com sites e horário, os sites vêm primeiro ($1) e o horário depois ($2).
ORDER = ['SITE', 'SITES', 'INPUT', 'MIN', 'MAX', 'TIME']

def entry(text, key):
    out = {'message': text}
    names = sorted(set(re.findall(r'\$([A-Z]+)\$', text)), key=ORDER.index)
    if names:
        out['placeholders'] = {n.lower(): {'content': f'${i + 1}'} for i, n in enumerate(names)}
    return out

root = os.path.join(os.path.dirname(__file__), '..', '_locales')
for idx, locale in enumerate(['pt_BR', 'en']):
    data = {k: entry(v[idx], k) for k, v in M.items()}
    os.makedirs(os.path.join(root, locale), exist_ok=True)
    with open(os.path.join(root, locale, 'messages.json'), 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')

# limites da Chrome Web Store: nome até 75 e descrição até 132 caracteres
for idx, locale in enumerate(['pt_BR', 'en']):
    assert len(M['extName'][idx]) <= 75, ('extName', locale)
    assert len(M['extDescription'][idx]) <= 132, ('extDescription', locale, len(M['extDescription'][idx]))
# os dois idiomas usam os mesmos marcadores em cada chave
for k, (pt, en) in M.items():
    assert set(re.findall(r'\$([A-Z]+)\$', pt)) == set(re.findall(r'\$([A-Z]+)\$', en)), k
print('ok', len(M), 'chaves')
