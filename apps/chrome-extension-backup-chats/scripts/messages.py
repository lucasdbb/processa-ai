# Gera public/_locales/<idioma>/messages.json a partir de uma tabela única (pt-BR e en),
# para os dois idiomas terem sempre as mesmas chaves e os mesmos marcadores.
# Rodar na pasta da extensão: python3 scripts/messages.py
import json, os, re

M = {
  # chave: (pt-BR, en)
  'extName': ('Backup de Chats para WA: conversas e contatos', 'Chat Backup for WA: chats and contacts'),
  'extShortName': ('Backup de Chats', 'Chat Backup'),
  'extDescription': ('Exporte em lote conversas, mídias e contatos do WhatsApp Web para o seu computador. Tudo local, nada é enviado.',
                     'Batch-export WhatsApp Web chats, media and contacts to your computer. Everything stays local; nothing is sent.'),
  'actionTitle': ('Backup de Chats para WA', 'Chat Backup for WA'),
  'commandOpen': ('Abrir o Backup de Chats', 'Open Chat Backup'),
  'brandOverline': ('A Nova Advocacia', 'A Nova Advocacia'),

  # aviso na aba do WhatsApp durante a exportação
  'bannerReading': ('Backup de Chats: lendo a conversa $COUNT$ de $TOTAL$. Mantenha esta aba aberta e visível.',
                    'Chat Backup: reading chat $COUNT$ of $TOTAL$. Keep this tab open and visible.'),
  'bannerPaused': ('Backup de Chats pausado: volte para esta aba para continuar.', 'Chat Backup paused: come back to this tab to continue.'),

  # estado da aba
  'state_no_tab_title': ('Abra o WhatsApp Web', 'Open WhatsApp Web'),
  'state_no_tab_text': ('A exportação lê as conversas da aba do WhatsApp Web nesta janela.', 'The export reads chats from the WhatsApp Web tab in this window.'),
  'state_reload_title': ('Recarregue a aba do WhatsApp Web', 'Reload the WhatsApp Web tab'),
  'state_reload_text': ('A extensão foi instalada ou atualizada com a aba já aberta. Recarregue a aba para ela poder ler as conversas.',
                        'The extension was installed or updated with the tab already open. Reload the tab so it can read your chats.'),
  'state_logged_out_title': ('Entre no WhatsApp Web', 'Log in to WhatsApp Web'),
  'state_logged_out_text': ('Leia o QR code com o celular. Depois disso, a lista de conversas aparece aqui.', 'Scan the QR code with your phone. Your chat list will then show up here.'),
  'state_loading_title': ('Carregando o WhatsApp Web…', 'Loading WhatsApp Web…'),
  'state_loading_text': ('Assim que as conversas aparecerem na aba, a lista aparece aqui.', 'As soon as your chats show up in the tab, the list will show up here.'),
  'state_interface_changed_title': ('O WhatsApp Web mudou', 'WhatsApp Web has changed'),
  'state_interface_changed_text': ('Esta versão da extensão não reconhece mais a tela nem os dados do WhatsApp Web. Para não gerar um backup incompleto, a exportação fica desligada até a extensão ser atualizada. Use "Copiar diagnóstico" para mandar o que mudou.',
                                   'This version of the extension no longer recognizes the WhatsApp Web screen or data. To avoid an incomplete backup, exporting is off until the extension is updated. Use "Copy diagnostics" to send what changed.'),
  'state_busy_title': ('Exportação em andamento', 'Export in progress'),
  'state_busy_text': ('Aguarde o fim da exportação atual.', 'Wait for the current export to finish.'),
  'stateDetail': ('Parte não reconhecida: $DETAIL$', 'Part not recognized: $DETAIL$'),
  'openWhatsApp': ('Abrir o WhatsApp Web', 'Open WhatsApp Web'),
  'reloadTab': ('Recarregar a aba', 'Reload the tab'),
  'refreshList': ('Atualizar a lista de conversas', 'Refresh the chat list'),

  # formulário
  'tabsLabel': ('O que exportar', 'What to export'),
  'tabChats': ('Conversas', 'Chats'),
  'tabContacts': ('Contatos', 'Contacts'),
  'listHeading': ('Conversas do WhatsApp Web', 'WhatsApp Web chats'),
  'searchLabel': ('Buscar conversa', 'Search chats'),
  'searchPlaceholder': ('Buscar conversa', 'Search chats'),
  'selectAll': ('Selecionar todas', 'Select all'),
  'selectedCount': ('$COUNT$ de $TOTAL$', '$COUNT$ of $TOTAL$'),
  'listLoading': ('Lendo a lista de conversas…', 'Reading the chat list…'),
  'listLoaded': ('$COUNT$ conversas na lista.', '$COUNT$ chats in the list.'),
  'listEmpty': ('Nenhuma conversa encontrada na lista do WhatsApp Web.', 'No chats found in the WhatsApp Web list.'),
  'listError': ('Não deu para ler a lista. Tente atualizar.', "Couldn't read the list. Try refreshing."),
  'searchEmpty': ('Nenhuma conversa com esse nome.', 'No chat with that name.'),
  'kindGroup': ('grupo', 'group'),
  'unreadBadge': ('não lida', 'unread'),
  'unreadNoteOne': ('1 conversa tem mensagens não lidas e fica bloqueada: abri-la marcaria as mensagens como lidas no seu WhatsApp. Leia no WhatsApp e atualize a lista.',
                    "1 chat has unread messages and is locked: opening it would mark the messages as read on your WhatsApp. Read it in WhatsApp and refresh the list."),
  'unreadNote': ('$COUNT$ conversas têm mensagens não lidas e ficam bloqueadas: abri-las marcaria as mensagens como lidas no seu WhatsApp. Leia no WhatsApp e atualize a lista.',
                 "$COUNT$ chats have unread messages and are locked: opening them would mark the messages as read on your WhatsApp. Read them in WhatsApp and refresh the list."),
  'unreadStoreNoteOne': ('1 conversa tem mensagens não lidas. Ela é lida sem ser aberta e continua não lida.',
                         '1 chat has unread messages. It is read without being opened and stays unread.'),
  'unreadStoreNote': ('$COUNT$ conversas têm mensagens não lidas. Elas são lidas sem serem abertas e continuam não lidas.',
                      '$COUNT$ chats have unread messages. They are read without being opened and stay unread.'),
  'archivedBadge': ('arquivada', 'archived'),
  'yesterday': ('Ontem', 'Yesterday'),
  'sourceStore': ('Lendo pelos dados do WhatsApp Web: as conversas não são abertas e nada é marcado como lido.',
                  'Reading from WhatsApp Web data: chats are not opened and nothing is marked as read.'),
  'sourceDom': ('Lendo pela tela (modo de reserva): cada conversa é aberta durante a exportação.',
                'Reading from the screen (fallback mode): each chat is opened during the export.'),
  'periodLabel': ('Período', 'Period'),
  'periodAll': ('Tudo', 'Everything'),
  'periodRange': ('Escolher datas', 'Pick dates'),
  'dateFrom': ('De', 'From'),
  'dateTo': ('Até', 'To'),
  'dateNeedOne': ('Escolha pelo menos uma das datas.', 'Pick at least one of the dates.'),
  'dateOrder': ('A data inicial vem depois da final.', 'The start date is after the end date.'),
  'formatsLabel': ('Formatos', 'Formats'),
  'formatsHint': ('HTML abre no navegador com visual de chat; XLSX, no Excel; JSON, em outros programas; MD (Markdown), em editores de texto e de notas ou numa IA. Dá para marcar mais de um.',
                  'HTML opens in the browser with a chat look; XLSX in Excel; JSON in other programs; MD (Markdown) in text and note editors or an AI. You can pick more than one.'),
  'mediaLabel': ('Mídias', 'Media'),
  'mediaWith': ('Com mídias', 'With media'),
  'mediaWithout': ('Só o texto (rápido)', 'Text only (fast)'),
  'mediaWithHint': ('Primeiro sai o texto inteiro; depois as fotos, figurinhas, vídeos, áudios e documentos, um arquivo por vez, pelo próprio WhatsApp Web. Demora mais. O que não estiver disponível fica listado no relatório.',
                    'The whole text comes first; then photos, stickers, videos, audio and documents, one file at a time, through WhatsApp Web itself. Takes longer. Anything unavailable is listed in the report.'),
  'mediaWithoutHint': ('Só as mensagens, bem mais rápido. Cada mídia aparece no lugar dela na conversa como "não incluída".',
                       'Only the messages, much faster. Each media item shows up in its place in the chat as "not included".'),
  'contactsIntro': ('Exporta o número das conversas individuais e os membros dos grupos marcados na lista. Números repetidos viram um contato só.',
                    'Exports the number of the individual chats and the members of the groups checked in the list. Repeated numbers become a single contact.'),
  'contactsHint': ('Campos: nome, telefone, conversa de origem, tipo (individual ou grupo) e função no grupo. O VCF entra direto na agenda.',
                   'Fields: name, phone, source chat, type (individual or group) and group role. The VCF goes straight into your address book.'),
  'paceLabel': ('Ritmo de leitura', 'Reading pace'),
  'paceCalm': ('Calmo', 'Calm'),
  'paceNormal': ('Normal', 'Normal'),
  'paceFast': ('Rápido', 'Fast'),
  'paceHint': ('Pausas entre cada carga de mensagens antigas e cada mídia, como uma pessoa: no máximo $COUNT$ cargas de mensagens antigas por minuto.',
               'Pauses between each load of older messages and each media file, like a person: at most $COUNT$ loads of older messages per minute.'),
  'exportChatsOne': ('Exportar 1 conversa', 'Export 1 chat'),
  'exportChatsMany': ('Exportar $COUNT$ conversas', 'Export $COUNT$ chats'),
  'exportContactsOne': ('Exportar contatos de 1 conversa', 'Export contacts from 1 chat'),
  'exportContactsMany': ('Exportar contatos de $COUNT$ conversas', 'Export contacts from $COUNT$ chats'),
  'startError_busy': ('Já existe uma exportação em andamento.', 'An export is already running.'),
  'startError_invalid': ('Escolha pelo menos uma conversa e um formato.', 'Pick at least one chat and one format.'),
  'startError_no_tab': ('A aba do WhatsApp Web não foi encontrada.', 'The WhatsApp Web tab was not found.'),
  'startError_offscreen': ('Não deu para preparar o arquivo. Tente de novo.', "Couldn't prepare the file. Try again."),
  'startError_content_script': ('A aba do WhatsApp Web não respondeu. Recarregue a aba e tente de novo.', "The WhatsApp Web tab didn't respond. Reload it and try again."),
  'startError_unknown': ('Não deu para iniciar a exportação. Tente de novo.', "Couldn't start the export. Try again."),

  # progresso
  'jobOverlineChats': ('Exportando conversas', 'Exporting chats'),
  'jobOverlineContacts': ('Exportando contatos', 'Exporting contacts'),
  'jobTitleStarting': ('Preparando…', 'Getting ready…'),
  'jobTitleProgress': ('Conversa $COUNT$ de $TOTAL$', 'Chat $COUNT$ of $TOTAL$'),
  'phaseStarting': ('Abrindo a primeira conversa…', 'Opening the first chat…'),
  'phaseFinishing': ('Montando o arquivo .zip…', 'Building the .zip file…'),
  'phaseOpen': ('$NAME$: abrindo a conversa', '$NAME$: opening the chat'),
  'phaseReading': ('$NAME$: $COUNT$ itens lidos', '$NAME$: $COUNT$ items read'),
  'phaseOlder': ('$NAME$: buscando mensagens antigas ($COUNT$ lidas)', '$NAME$: loading older messages ($COUNT$ read)'),
  'phaseInfo': ('$NAME$: lendo os dados do contato ou do grupo', "$NAME$: reading the contact's or group's info"),
  'phaseMembers': ('$NAME$: $COUNT$ membros lidos', '$NAME$: $COUNT$ members read'),
  'phasePausedShort': ('$NAME$: pausado', '$NAME$: paused'),
  'phaseMedia': ('$NAME$: baixando mídias ($COUNT$)', '$NAME$: downloading media ($COUNT$)'),
  'phaseMediaOf': ('$NAME$: baixando mídias ($COUNT$ de $TOTAL$)', '$NAME$: downloading media ($COUNT$ of $TOTAL$)'),
  'phaseHistory': ('$NAME$: lendo o histórico ($COUNT$ lidas)', '$NAME$: reading the history ($COUNT$ read)'),
  'remainingOne': ('Falta 1 conversa', '1 chat left'),
  'remainingMany': ('Faltam $COUNT$ conversas', '$COUNT$ chats left'),
  'jobPaused': ('Pausado: a aba do WhatsApp Web está escondida. Volte para ela (o Chrome desacelera abas escondidas).',
                'Paused: the WhatsApp Web tab is hidden. Go back to it (Chrome slows down hidden tabs).'),
  'keepTabOpen': ('Mantenha a aba do WhatsApp Web aberta e visível e não mexa nela até o fim. Este painel pode ser fechado: a exportação continua.',
                  "Keep the WhatsApp Web tab open and visible and don't use it until the end. This panel can be closed: the export keeps going."),
  'cancelExport': ('Cancelar exportação', 'Cancel export'),
  'cancelTitle': ('Cancelar a exportação?', 'Cancel the export?'),
  'cancelText': ('A leitura para agora e o que já foi lido é salvo no .zip, com a conversa do meio marcada como incompleta.',
                 'Reading stops now and what has been read is saved in the .zip, with the chat in progress marked as incomplete.'),
  'keepExporting': ('Continuar exportando', 'Keep exporting'),
  'jobListHeading': ('Conversas', 'Chats'),
  'detailPending': ('na fila', 'queued'),
  'detailReading': ('lendo agora', 'reading now'),
  'detailMessagesOne': ('1 mensagem', '1 message'),
  'detailMessagesMany': ('$COUNT$ mensagens', '$COUNT$ messages'),
  'detailMediaOne': ('1 mídia salva', '1 media file saved'),
  'detailMediaMany': ('$COUNT$ mídias salvas', '$COUNT$ media files saved'),
  'detailMissingOne': ('1 mídia não salva', '1 media file not saved'),
  'detailMissingMany': ('$COUNT$ mídias não salvas', '$COUNT$ media files not saved'),
  'detailPartial': ('incompleta: $COUNT$ mensagens salvas', 'incomplete: $COUNT$ messages saved'),
  'detailPartialContacts': ('incompleta: $COUNT$ contatos', 'incomplete: $COUNT$ contacts'),
  'detailContactsOne': ('1 contato', '1 contact'),
  'detailContactsMany': ('$COUNT$ contatos', '$COUNT$ contacts'),
  'reason_unread': ('pulada: tem mensagens não lidas', 'skipped: has unread messages'),
  'reason_not_found': ('não encontrada na lista', 'not found in the list'),
  'reason_not_opened': ('a conversa não abriu', "the chat didn't open"),
  'reason_interface_changed': ('a interface do WhatsApp Web mudou', 'the WhatsApp Web interface changed'),
  'reason_cancelled': ('cancelada', 'cancelled'),
  'reason_tab_closed': ('a aba foi fechada', 'the tab was closed'),
  'reason_hidden': ('a aba ficou escondida', 'the tab was hidden'),
  'reason_stuck': ('incompleta: o WhatsApp Web não terminou de carregar mensagens antigas', "incomplete: WhatsApp Web didn't finish loading older messages"),
  'reason_limit': ('incompleta: limite de segurança da leitura', 'incomplete: reading safety limit'),
  'reason_error': ('erro inesperado', 'unexpected error'),
  'reason_became_unread': ('pulada: recebeu mensagem nova durante a exportação', 'skipped: got a new message during the export'),
  'reason_store_failed': ('não lida: os dados do WhatsApp Web falharam, e esta conversa não pode ser lida pela tela (arquivada ou com nome repetido)', "not read: WhatsApp Web data failed, and this chat can't be read from the screen (archived or with a repeated name)"),
  'reason_unconfirmed': ('incompleta: o WhatsApp Web não confirmou o início da conversa (veja o relatório)', "incomplete: WhatsApp Web didn't confirm the start of the chat (see the report)"),
  'reason_read_failed': ('incompleta: parte das mensagens não pôde ser lida', "incomplete: some messages couldn't be read"),
  'untitledChat': ('Conversa sem nome', 'Unnamed chat'),

  # fim
  'jobEnd_done_overline': ('Concluída', 'Done'),
  'jobEnd_done_title': ('Exportação concluída', 'Export complete'),
  'jobEnd_cancelled_overline': ('Cancelada', 'Cancelled'),
  'jobEnd_cancelled_title': ('Exportação cancelada: o que foi lido está salvo', 'Export cancelled: what was read is saved'),
  'jobEnd_tab_closed_overline': ('Interrompida', 'Interrupted'),
  'jobEnd_tab_closed_title': ('A aba do WhatsApp Web foi fechada: o que foi lido está salvo', 'The WhatsApp Web tab was closed: what was read is saved'),
  'jobEnd_interface_changed_overline': ('Interrompida', 'Interrupted'),
  'jobEnd_interface_changed_title': ('O WhatsApp Web mudou: a exportação parou', 'WhatsApp Web changed: the export stopped'),
  'jobEnd_error_overline': ('Interrompida', 'Interrupted'),
  'jobEnd_error_title': ('A exportação parou por um erro: o que foi lido está salvo', 'The export stopped on an error: what was read is saved'),
  'jobEnd_empty_overline': ('Nada exportado', 'Nothing exported'),
  'jobEnd_empty_title': ('Nenhuma conversa foi exportada', 'No chat was exported'),
  'jobEnd_empty_contacts_title': ('Nenhum contato foi exportado', 'No contact was exported'),
  'jobEmptyText': ('Nenhum arquivo foi baixado. Veja abaixo o motivo de cada conversa. Se parecer um erro, use "Copiar diagnóstico".',
                   'No file was downloaded. See the reason for each chat below. If it looks like a bug, use "Copy diagnostics".'),
  'jobEnd_failed_overline': ('Falhou', 'Failed'),
  'jobEnd_failed_title': ('Não deu para montar o arquivo', "Couldn't build the file"),
  'interfaceChangedText': ('Uma parte da tela não foi reconhecida ($DETAIL$). As conversas completas até ali estão no .zip; nenhuma conversa pela metade foi exportada como se estivesse completa. Atualize a extensão e tente de novo.',
                           'Part of the screen was not recognized ($DETAIL$). Chats completed before that are in the .zip; no half-read chat was exported as complete. Update the extension and try again.'),
  'interfaceChangedEmptyText': ('Uma parte da tela não foi reconhecida ($DETAIL$). Nenhuma conversa pela metade foi exportada como se estivesse completa, e nenhum arquivo foi baixado. Atualize a extensão e tente de novo; "Copiar diagnóstico" ajuda a corrigir.',
                                'Part of the screen was not recognized ($DETAIL$). No half-read chat was exported as complete, and no file was downloaded. Update the extension and try again; "Copy diagnostics" helps fix it.'),
  'outputSaving': ('salvando…', 'saving…'),
  'outputSaved': ('salvo em Downloads', 'saved to Downloads'),
  'outputFailed': ('não foi salvo ($ERROR$)', 'not saved ($ERROR$)'),
  'jobFailedText': ('Detalhe: $ERROR$', 'Detail: $ERROR$'),
  'jobSummary': ('$COUNT$ de $TOTAL$ conversas exportadas por completo. Veja o relatorio.txt dentro do .zip.',
                 '$COUNT$ of $TOTAL$ chats fully exported. See report.txt inside the .zip.'),
  'showFile': ('Mostrar o arquivo', 'Show the file'),
  'newExport': ('Nova exportação', 'New export'),

  # diagnóstico
  'diagButton': ('Copiar diagnóstico', 'Copy diagnostics'),
  'diagTitle': ('Diagnóstico', 'Diagnostics'),
  'diagText': ('Só a estrutura da página, versões e contagens: nenhum nome, número ou mensagem. Mande este texto para quem cuida da extensão.',
               'Only page structure, versions and counts: no names, numbers or messages. Send this text to whoever maintains the extension.'),
  'diagCopy': ('Copiar', 'Copy'),
  'diagCopied': ('Diagnóstico copiado.', 'Diagnostics copied.'),
  'diagCopyFailed': ('Não deu para copiar sozinho: selecione o texto e copie.', "Couldn't copy automatically: select the text and copy it."),
  'diagLoading': ('Lendo…', 'Reading…'),
  'close': ('Fechar', 'Close'),

  # aviso de uso responsável (contatos)
  'noticeTitle': ('Use os contatos com responsabilidade', 'Use contacts responsibly'),
  'noticeText': ('Os números exportados são dados pessoais de outras pessoas. Guarde e use esses dados respeitando a privacidade de cada um e a LGPD. Não use a lista para disparo em massa de mensagens nem para contato sem consentimento.',
                 "The exported numbers are other people's personal data. Store and use them respecting each person's privacy and data protection laws such as Brazil's LGPD. Don't use the list for mass messaging or contact without consent."),
  'noticeAgree': ('Entendi e vou usar estes dados com responsabilidade.', 'I understand and will use this data responsibly.'),
  'noticeContinue': ('Concordo e continuar', 'Agree and continue'),
  'back': ('Voltar', 'Back'),

  # rodapé
  'footerPrivacy': ('Tudo é processado no seu computador. Nenhuma conversa, contato ou mídia é enviado.', 'Everything is processed on your computer. No chat, contact or media is sent anywhere.'),
  'footerDisclaimer': ('Extensão independente, sem vínculo com o WhatsApp ou com a Meta.', 'Independent extension, not affiliated with WhatsApp or Meta.'),
  'footerShortcut': ('Atalho: $KEYS$', 'Shortcut: $KEYS$'),
}

# Ordem fixa dos valores passados em chrome.i18n.getMessage(chave, [valores]):
# nome, contagem, mídias, total, detalhe, erro e teclas, nesta ordem
# (ex.: em "$NAME$: $COUNT$ itens lidos", o nome é $1 e a contagem é $2).
ORDER = ['NAME', 'COUNT', 'MEDIA', 'TOTAL', 'DETAIL', 'ERROR', 'KEYS']
NAME_RE = re.compile(r'^[A-Za-z0-9_@]+$')

def entry(text):
    out = {'message': text}
    names = sorted(set(re.findall(r'\$([A-Z]+)\$', text)), key=ORDER.index)
    if names:
        out['placeholders'] = {n.lower(): {'content': f'${i + 1}'} for i, n in enumerate(names)}
    return out

root = os.path.join(os.path.dirname(__file__), '..', 'public', '_locales')
for idx, locale in enumerate(['pt_BR', 'en']):
    data = {k: entry(v[idx]) for k, v in M.items()}
    os.makedirs(os.path.join(root, locale), exist_ok=True)
    with open(os.path.join(root, locale, 'messages.json'), 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')

# limites da Chrome Web Store: nome até 75 e resumo até 132 caracteres; nome sem "WhatsApp"
for idx, locale in enumerate(['pt_BR', 'en']):
    assert len(M['extName'][idx]) <= 75, ('extName', locale)
    assert len(M['extShortName'][idx]) <= 45, ('extShortName', locale)
    assert len(M['extDescription'][idx]) <= 132, ('extDescription', locale, len(M['extDescription'][idx]))
    for key in ('extName', 'extShortName', 'actionTitle'):
        assert 'whatsapp' not in M[key][idx].lower(), (key, locale)
# nomes de mensagem válidos para o chrome.i18n e mesmos marcadores nos dois idiomas
for k, (pt, en) in M.items():
    assert NAME_RE.match(k), k
    assert set(re.findall(r'\$([A-Z]+)\$', pt)) == set(re.findall(r'\$([A-Z]+)\$', en)), k
print('ok', len(M), 'chaves')
