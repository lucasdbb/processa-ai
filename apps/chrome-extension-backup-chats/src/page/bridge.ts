// PONTE COM OS DADOS INTERNOS DO WHATSAPP WEB — roda no mundo MAIN (manifest:
// content_scripts com "world": "MAIN"), junto do JavaScript da própria página.
//
// É a segunda parte do adapter do WhatsApp Web (a primeira, a leitura da tela, fica
// em src/content/adapter.ts). Todos os nomes internos do WhatsApp usados aqui estão
// na tabela WA logo abaixo: quando o WhatsApp mudar um nome, é ela que se atualiza
// (e a página falsa dos testes, tests/fixture/whatsapp-falso.html).
//
// Origem dos nomes: conferidos no código atual de dois projetos abertos e mantidos que
// leem os mesmos dados, o whatsapp-web.js 1.34.8 (src/util/Injected/Utils.js,
// src/structures/Chat.js e Message.js) e o wa-js 4.8.6 (src/chat/functions/
// downloadMedia.ts), em dez/2026. Não foram conferidos numa conta real.
//
// SÓ LEITURA. Nunca chama funções que enviam, apagam, encaminham, arquivam ou marcam
// mensagens (como sendSeen ou markUnread) e nunca abre conversas. As únicas funções do
// WhatsApp chamadas são as que a própria tela usa para mostrar o que já é do usuário:
//   - msgFindBefore (ou msgFindQuery, nas versões anteriores): lê mensagens antigas do
//     banco local do WhatsApp Web, no computador (só consulta; nada vai ao servidor);
//   - Msg.getMessagesById: traz da memória do computador uma mensagem pelo identificador;
//   - loadEarlierMsgs: carrega mensagens mais antigas (o mesmo que rolar até o topo), só
//     quando o banco local não serve;
//   - msg.downloadMedia: baixa o arquivo de uma mídia (o mesmo que a tela faz ao mostrá-la);
//   - GroupMetadata.update: busca a lista de membros (o mesmo que abrir "Dados do grupo"),
//     só quando ela não está na memória.
// O ritmo (pausa entre cada pedido) é do content script, que pede uma coisa por vez.
// Um pedido que passa do prazo não é repetido por cima: o seguinte espera por ele (uma
// carga de mensagens por conversa, no máximo dois downloads e uma busca de membros).
//
// Conversa com o content script por um MessageChannel privado: o content script manda
// uma porta pela window.postMessage e todo o resto passa por ela.

import {
  BRIDGE_IN, BRIDGE_OUT, BRIDGE_VERSION,
  type BridgeRequest, type StoreChat, type StoreChatInfo, type StoreHello, type StoreHistory, type StoreLoad, type StoreMedia,
  type StoreMember, type StoreMembers, type StoreMsg, type StoreMsgs,
} from '../shared/store-types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Model = any;

// ─── Nomes internos do WhatsApp Web (atualizar aqui) ───
const WA = {
  /** Coleções em memória: Chat, Msg, Contact, GroupMetadata. */
  collections: 'WAWebCollections',
  chatCollection: { module: 'WAWebChatCollection', name: 'ChatCollection' },
  contactCollection: { module: 'WAWebContactCollection', name: 'ContactCollection' },
  /** loadEarlierMsgs({ chat }) (forma atual) ou loadEarlierMsgs(chat) (antiga). */
  loadMessages: 'WAWebChatLoadMessages',
  /**
   * Banco local de mensagens: msgFindBefore({ anchor, count }) → { messages, status }
   * (WhatsApp >= 2.3000.1034162388) ou msgFindQuery('before', chave) (antes). Conferido
   * no wa-js: src/whatsapp/functions/msgFindByDirection.ts e msgFindQuery.ts.
   */
  dbFind: 'WAWebDBMessageFindLocal',
  /** MsgKey.fromString(id): a chave de uma mensagem a partir do texto (wa-js: src/whatsapp/misc/MsgKey.ts). */
  msgKey: 'WAWebMsgKey',
  /** toPn(lid): número de telefone de um contato com identificador privado (LID). */
  lidUtils: 'WAWebLidMigrationUtils',
  /** getPhoneNumber(wid): outra forma de achar o número de um LID. */
  apiContact: 'WAWebApiContact',
  /** getMaybeMePnUser() / getMaybeMeLidUser(): a conta conectada. */
  meUser: 'WAWebUserPrefsMeUser',
  /** getQuotedMsgObj(msg): a mensagem respondida. */
  quotedUtils: 'WAWebQuotedMsgModelUtils',
  /** InMemoryMediaBlobCache.get(filehash): mídias já carregadas na memória. */
  mediaCache: { module: 'WAWebMediaInMemoryBlobCache', names: ['InMemoryMediaBlobCache', 'MediaBlobCache'] },
  /** Opções de msg.downloadMedia, iguais às do whatsapp-web.js e do wa-js. */
  downloadOptions: { downloadEvenIfExpensive: true, rmrReason: 1, isUserInitiated: true },
  /** Tipos que não são mensagens para pessoas (ficam de fora). */
  hiddenTypes: ['protocol', 'reaction', 'debug', 'pin_in_chat', 'keep_in_chat', 'poll_update', 'comment'],
  /** Tipos cujo "body" é uma miniatura em base64, nunca texto. */
  bodyIsThumbnail: ['image', 'video', 'ptv', 'audio', 'ptt', 'document', 'sticker', 'location', 'live_location'],
  /** Tipos com arquivo de mídia. */
  mediaTypes: ['image', 'video', 'ptv', 'audio', 'ptt', 'document', 'sticker'],
} as const;

const w = window as any;
const KEY = Symbol.for('backup-chats.bridge');

// Ao atualizar a extensão, a ponte antiga continua na página até ela recarregar:
// a mesma versão injetada de novo mantém a que já está rodando.
const previous = w[KEY];
if (!(previous && previous.version === BRIDGE_VERSION)) {
  if (previous && typeof previous.dispose === 'function') previous.dispose();
  start();
}

function start(): void {
  // ─── Acesso defensivo ───

  const errors: string[] = [];
  const note = (code: string) => {
    if (errors.length < 30 && !errors.includes(code)) errors.push(code);
  };

  function req(name: string): any {
    try {
      return typeof w.require === 'function' ? w.require(name) : null;
    } catch {
      return null;
    }
  }

  /** Atributo de um modelo, onde quer que esta versão do WhatsApp o guarde. */
  function get(model: Model, key: string): any {
    if (!model || (typeof model !== 'object' && typeof model !== 'function')) return undefined;
    try {
      let value = model[key];
      if (value !== undefined) return value;
      value = model[`__x_${key}`];
      if (value !== undefined) return value;
      if (model.attributes && model.attributes[key] !== undefined) return model.attributes[key];
    } catch {
      // getter que lança erro
    }
    return undefined;
  }

  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  const num = (v: unknown): number | null => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const digits = (v: unknown) => String(v || '').replace(/\D/g, '');
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const noop = () => undefined;

  type Settled<T> = { state: 'ok'; value: T } | { state: 'error' } | { state: 'timeout' };
  /** Resultado de uma promessa com prazo, sem confundir "passou do prazo" com "devolveu null". */
  function settle<T>(p: Promise<T>, ms: number): Promise<Settled<T>> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Settled<T>>((resolve) => {
      timer = setTimeout(() => resolve({ state: 'timeout' }), Math.max(0, ms));
    });
    const done = p.then((value): Settled<T> => ({ state: 'ok', value }), (): Settled<T> => ({ state: 'error' }));
    return Promise.race([done, late]).finally(() => clearTimeout(timer));
  }

  /** Chama uma função do WhatsApp sem deixar um erro na hora escapar como exceção. */
  function invoke(fn: () => unknown): Promise<unknown> {
    try {
      return Promise.resolve(fn());
    } catch (err) {
      return Promise.reject(err);
    }
  }

  function list(collection: Model): Model[] {
    if (!collection) return [];
    try {
      if (typeof collection.getModelsArray === 'function') return collection.getModelsArray() || [];
      const arr = collection.models || collection._models;
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  const collections = (): Model => req(WA.collections) || {};
  const chatCollection = (): Model => collections().Chat || (req(WA.chatCollection.module) || {})[WA.chatCollection.name] || null;
  const contactCollection = (): Model => collections().Contact || (req(WA.contactCollection.module) || {})[WA.contactCollection.name] || null;
  const groupMetadataCollection = (): Model => collections().GroupMetadata || collections().WAWebGroupMetadataCollection || null;

  /** Wid ou chave de mensagem em texto. Em jul/2026 o WhatsApp trocou _serialized por $1. */
  function widString(wid: Model): string {
    if (!wid) return '';
    if (typeof wid === 'string') return wid;
    try {
      const direct = wid._serialized || wid.$1;
      if (typeof direct === 'string' && direct) return direct;
      if (typeof wid.user === 'string' && typeof wid.server === 'string') return `${wid.user}@${wid.server}`;
      const text = typeof wid.toString === 'function' ? String(wid.toString()) : '';
      if (text && text !== '[object Object]') return text;
    } catch {
      // sem formato reconhecível
    }
    return '';
  }

  function widParts(wid: Model): { serialized: string; user: string; server: string } {
    const serialized = widString(wid);
    const m = /^([^@\s]+)@([a-z.]+)$/i.exec(serialized);
    return {
      serialized,
      user: (wid && typeof wid.user === 'string' && wid.user) || (m ? m[1] : ''),
      server: ((wid && typeof wid.server === 'string' && wid.server) || (m ? m[2] : '')).toLowerCase(),
    };
  }

  // ─── Pessoas: nome e número ───

  const people = new Map<string, { name: string; phone: string }>();

  function contactFor(wid: Model): Model {
    const C = contactCollection();
    if (!C || typeof C.get !== 'function') return null;
    try {
      return C.get(wid) || C.get(widString(wid)) || null;
    } catch {
      return null;
    }
  }

  /** Número (só dígitos) de um wid, sem consultar servidores: c.us direto; LID pela correspondência local. */
  function phoneOfWid(wid: Model, contact?: Model): string {
    const p = widParts(wid);
    if (p.server === 'c.us' || p.server === 's.whatsapp.net') return digits(p.user.split(':')[0]);
    if (p.server !== 'lid') return '';
    const candidates: Array<() => unknown> = [
      () => {
        const lid = req(WA.lidUtils);
        return lid && typeof lid.toPn === 'function' ? lid.toPn(wid) : null;
      },
      () => get(contact || contactFor(wid), 'phoneNumber'),
    ];
    for (const read of candidates) {
      let value: unknown = null;
      try {
        value = read();
      } catch {
        value = null;
      }
      if (!value || typeof (value as Promise<unknown>).then === 'function') continue;
      const q = widParts(value);
      const d = q.server === 'c.us' || q.server === 's.whatsapp.net' ? digits(q.user.split(':')[0]) : '';
      if (d.length >= 8 && d.length <= 15) return d;
    }
    return '';
  }

  /** Nome como o WhatsApp mostra: o salvo na agenda; senão, o nome de perfil. */
  function person(wid: Model): { name: string; phone: string } {
    const k = widString(wid);
    const cached = k ? people.get(k) : undefined;
    if (cached) return cached;
    const c = contactFor(wid);
    const name = str(get(c, 'name')) || str(get(c, 'pushname')) || str(get(c, 'verifiedName')) || str(get(c, 'notifyName'));
    const out = { name, phone: phoneOfWid(wid, c) };
    // sem nome nem número agora: não guarda (o contato pode chegar daqui a pouco)
    if (k && (out.name || out.phone)) {
      if (people.size > 5000) people.clear();
      people.set(k, out);
    }
    return out;
  }

  function meIds(): Set<string> {
    const out = new Set<string>();
    const me = req(WA.meUser);
    for (const fn of ['getMaybeMePnUser', 'getMaybeMeLidUser', 'getMeUser']) {
      try {
        const wid = me && typeof me[fn] === 'function' ? me[fn]() : null;
        const p = widParts(wid);
        if (p.user) out.add(`${p.user.split(':')[0]}@${p.server}`);
      } catch {
        // função ausente nesta versão
      }
    }
    return out;
  }

  // a conta conectada não muda durante uma leitura: guarda por alguns segundos
  let meCache: { at: number; ids: Set<string> } | null = null;
  function myIds(): Set<string> {
    if (!meCache || Date.now() - meCache.at > 5000) meCache = { at: Date.now(), ids: meIds() };
    return meCache.ids;
  }

  const isMeWid = (wid: Model, me: Set<string>) => {
    const p = widParts(wid);
    return Boolean(p.user) && me.has(`${p.user.split(':')[0]}@${p.server}`);
  };

  /** Mesma pessoa? Pelo identificador; com LID de um lado e número do outro, pelo número. */
  function sameWid(a: Model, b: Model): boolean {
    const pa = widParts(a);
    const pb = widParts(b);
    if (!pa.user || !pb.user) return false;
    if (`${pa.user.split(':')[0]}@${pa.server}` === `${pb.user.split(':')[0]}@${pb.server}`) return true;
    const phone = phoneOfWid(a);
    return Boolean(phone) && phone === phoneOfWid(b);
  }

  // ─── Conversas ───

  function chatKind(chat: Model): StoreChat['kind'] {
    const p = widParts(get(chat, 'id'));
    if (p.server === 'g.us' || get(chat, 'isGroup') === true || get(chat, 'groupMetadata')) return 'group';
    if (p.server === 'c.us' || p.server === 's.whatsapp.net' || p.server === 'lid') return 'individual';
    return 'unknown';
  }

  /** Canais, status e listas de transmissão não são conversas para exportar. */
  function exportable(chat: Model): boolean {
    const p = widParts(get(chat, 'id'));
    if (!p.serialized) return false;
    if (p.server === 'newsletter' || p.server === 'broadcast' || p.server === 'call') return false;
    return !get(chat, 'newsletterMetadata');
  }

  function chatTitle(chat: Model): string {
    const contact = get(chat, 'contact') || contactFor(get(chat, 'id'));
    const gm = get(chat, 'groupMetadata');
    return str(get(chat, 'formattedTitle')) || str(get(chat, 'name')) || str(get(gm, 'subject'))
      || str(get(contact, 'name')) || str(get(contact, 'pushname')) || str(get(contact, 'verifiedName'))
      || (() => {
        const phone = phoneOfWid(get(chat, 'id'), contact);
        return phone ? `+${phone}` : '';
      })();
  }

  function findChat(id: string): Model {
    const C = chatCollection();
    if (!C) return null;
    try {
      const direct = typeof C.get === 'function' ? C.get(id) : null;
      if (direct && widString(get(direct, 'id')) === id) return direct;
    } catch {
      // segue para a busca na lista
    }
    return list(C).find((c) => widString(get(c, 'id')) === id) || null;
  }

  function chats(): StoreChat[] {
    const out: StoreChat[] = [];
    for (const chat of list(chatCollection())) {
      try {
        if (!exportable(chat)) continue;
        const unread = num(get(chat, 'unreadCount')) || 0;
        out.push({
          id: widString(get(chat, 'id')),
          // sem nome nem número: o content script dá um nome ("Conversa sem nome")
          title: chatTitle(chat),
          kind: chatKind(chat),
          unread,
          archived: Boolean(get(chat, 'archive')),
          pinned: Boolean(get(chat, 'pin')),
          t: num(get(chat, 't')) || 0,
        });
      } catch {
        note('chat-ilegivel');
      }
    }
    return out;
  }

  function chatInfo(id: string): StoreChatInfo | null {
    const chat = findChat(id);
    if (!chat) return null;
    const kind = chatKind(chat);
    const contact = get(chat, 'contact') || contactFor(get(chat, 'id'));
    return {
      id,
      title: chatTitle(chat),
      kind,
      phone: kind === 'group' ? '' : phoneOfWid(get(chat, 'id'), contact),
      members: kind === 'group' ? list(get(get(chat, 'groupMetadata'), 'participants')).length : 0,
    };
  }

  // ─── Mensagens ───

  /**
   * Mensagens antigas que o carregador devolveu mas não pôs na lista da conversa. O
   * whatsapp-web.js monta a lista com o que o carregador devolve; aqui valem as duas
   * coisas, para nada se perder em qualquer um dos comportamentos. Guarda só as últimas
   * conversas lidas e esquece o que a própria conversa já tem.
   */
  const returnedOlder = new Map<string, Model[]>();

  function msgsOf(chat: Model): Model[] {
    const own = list(get(chat, 'msgs'));
    const key = widString(get(chat, 'id'));
    const extra = returnedOlder.get(key);
    if (!extra || !extra.length) return own;
    const ids = new Set(own.map((m) => widString(get(m, 'id'))));
    const still = extra.filter((m) => !ids.has(widString(get(m, 'id'))));
    if (still.length !== extra.length) {
      if (still.length) returnedOlder.set(key, still);
      else returnedOlder.delete(key);
    }
    return still.length ? [...still, ...own] : own;
  }

  function keepReturned(chat: Model, returned: unknown): void {
    if (!Array.isArray(returned) || !returned.length) return;
    const ids = new Set(msgsOf(chat).map((m) => widString(get(m, 'id'))));
    const missing = returned.filter((m) => m && typeof m === 'object' && !ids.has(widString(get(m, 'id'))));
    if (!missing.length) return;
    const key = widString(get(chat, 'id'));
    returnedOlder.delete(key);
    returnedOlder.set(key, [...missing, ...(returnedOlder.get(key) || [])]);
    // só as conversas mais recentes (a mais antiga sai primeiro)
    while (returnedOlder.size > 20) returnedOlder.delete(returnedOlder.keys().next().value as string);
  }

  /**
   * Estado da carga de mensagens da conversa (MsgLoadState no wa-js:
   * src/whatsapp/misc/MsgLoad.ts). noEarlierMsgs: o WhatsApp diz que não há mensagens
   * mais antigas neste computador. Sem ele, "não veio nada" não prova que a conversa
   * acabou: o carregador devolve lista vazia também quando falha (whatsapp-web.js,
   * issue 3915).
   */
  function loadState(chat: Model): { noEarlier: boolean; loading: boolean } {
    const state = get(get(chat, 'msgs'), 'msgLoadState');
    return {
      noEarlier: Boolean(state && get(state, 'noEarlierMsgs')),
      loading: Boolean(state && get(state, 'isLoadingEarlierMsgs')),
    };
  }

  /** Só a função conhecida: nenhuma outra função do WhatsApp é chamada por semelhança de nome. */
  function earlierLoader(): ((...args: unknown[]) => unknown) | null {
    const mod = req(WA.loadMessages);
    // chamada como método do módulo, como no whatsapp-web.js
    return mod && typeof mod.loadEarlierMsgs === 'function' ? (...args: unknown[]) => mod.loadEarlierMsgs(...args) : null;
  }

  // A forma de chamar mudou em 2026 ({ chat }); versões anteriores recebiam (chat). Uma
  // forma errada dá erro (a função não acha a conversa); a primeira que termina sem erro
  // é a certa e passa a ser a única usada. Uma carga que passa do prazo não faz tentar
  // outra forma: as mensagens dela podem chegar depois e seriam creditadas à forma errada.
  const LOADER_FORMS = ['object', 'chat', 'chat+msgs'] as const;
  type LoaderForm = (typeof LOADER_FORMS)[number];
  let loaderForm: LoaderForm | null = null;
  const loaderArgs = (form: LoaderForm, chat: Model) => (form === 'object' ? [{ chat }] : form === 'chat+msgs' ? [chat, get(chat, 'msgs')] : [chat]);
  /** Prazo de um pedido de mensagens antigas (incluindo esperar a carga anterior). */
  const LOAD_DEADLINE_MS = 20000;

  /** Carga em andamento por conversa: nunca duas ao mesmo tempo. */
  const pendingLoads = new Map<string, Promise<void>>();

  async function waitWhileLoading(chat: Model, until: number): Promise<void> {
    while (loadState(chat).loading && Date.now() < until) await sleep(100);
  }

  function oldestT(chat: Model): number | null {
    let min: number | null = null;
    for (const m of msgsOf(chat)) {
      const t = num(get(m, 't'));
      if (t !== null && t > 0 && (min === null || t < min)) min = t;
    }
    return min;
  }

  async function loadEarlier(id: string): Promise<StoreLoad> {
    const chat = findChat(id);
    if (!chat) return { ok: false, reason: 'conversa-sumiu', added: 0, total: 0, noEarlier: false, oldest: null };
    const until = Date.now() + LOAD_DEADLINE_MS;
    const before = msgsOf(chat).length;
    const result = (ok: boolean, reason?: string): StoreLoad => {
      sortedCache = null;
      return { ok, reason, added: Math.max(0, msgsOf(chat).length - before), total: msgsOf(chat).length, noEarlier: loadState(chat).noEarlier, oldest: oldestT(chat) };
    };
    // a carga anterior desta conversa passou do prazo e ainda não terminou: espera por ela
    const previous = pendingLoads.get(id);
    if (previous && (await settle(previous, until - Date.now())).state === 'timeout') return result(false, 'carregador-lento');
    if (loadState(chat).noEarlier) return result(true);
    const loader = earlierLoader();
    if (!loader) {
      note('sem-carregador');
      return result(false, 'sem-carregador');
    }
    // o próprio WhatsApp pode estar carregando (o usuário rolou a conversa): espera
    await waitWhileLoading(chat, until);
    if (loadState(chat).loading) return result(false, 'whatsapp-carregando');
    for (const form of loaderForm ? [loaderForm] : [...LOADER_FORMS]) {
      const call = invoke(() => loader(...loaderArgs(form, chat)));
      // a carga fica registrada até terminar, mesmo depois do prazo deste pedido
      const tracked: Promise<void> = call.then(
        (value) => {
          if (!loaderForm) loaderForm = form;
          try {
            keepReturned(chat, value);
          } catch {
            note('carga-ilegivel');
          }
          sortedCache = null;
        },
        noop,
      ).finally(() => {
        if (pendingLoads.get(id) === tracked) pendingLoads.delete(id);
      });
      pendingLoads.set(id, tracked);
      const r = await settle(call, Math.max(1000, until - Date.now()));
      if (r.state === 'timeout') {
        note('carregador-lento');
        return result(false, 'carregador-lento');
      }
      if (r.state === 'error') {
        if (loaderForm) {
          note('carregador-com-erro');
          return result(false, 'carregador-com-erro');
        }
        continue; // forma errada: tenta a próxima
      }
      await tracked;
      await waitWhileLoading(chat, until);
      return result(true);
    }
    note('carregador-incompativel');
    return result(false, 'carregador-incompativel');
  }

  // ─── Histórico pelo banco local ───

  function msgKeyClass(): Model {
    const mod = req(WA.msgKey);
    if (mod && typeof mod.fromString === 'function') return mod;
    if (mod && mod.default && typeof mod.default.fromString === 'function') return mod.default;
    return null;
  }

  function msgKeyOf(id: string): Model {
    const K = msgKeyClass();
    if (!K || !id) return null;
    try {
      return K.fromString(id) || null;
    } catch {
      return null;
    }
  }

  type DbFinder = { kind: 'before' | 'legacy'; call: (anchor: Model, count: number) => unknown };

  function dbFinder(): DbFinder | null {
    const mod = req(WA.dbFind);
    if (!mod) return null;
    if (typeof mod.msgFindBefore === 'function') return { kind: 'before', call: (anchor, count) => mod.msgFindBefore({ anchor, count }) };
    if (typeof mod.msgFindByDirection === 'function') return { kind: 'before', call: (anchor, count) => mod.msgFindByDirection({ anchor, count, direction: 'before' }) };
    if (typeof mod.msgFindQuery === 'function') {
      // forma antiga (wa-js, getMessages): a própria chave recebe count e direction
      return { kind: 'legacy', call: (anchor, count) => mod.msgFindQuery('before', Object.assign(anchor, { count, direction: 'before' })) };
    }
    return null;
  }

  /** Uma consulta ao banco por vez: a seguinte espera a que passou do prazo. */
  let historyPending: Promise<void> | null = null;
  const HISTORY_MS = 20000;

  async function history(r: { id: string; before: string; count: number }): Promise<StoreHistory> {
    const fail = (reason: string): StoreHistory => {
      note(`banco:${reason}`);
      return { ok: false, reason, msgs: [], failedIds: [], oldestId: '', count: 0 };
    };
    if (!findChat(r.id)) return fail('conversa-sumiu');
    const finder = dbFinder();
    if (!finder) return fail('sem-banco');
    const anchor = msgKeyOf(r.before);
    if (!anchor) return fail('sem-chave');
    if (historyPending && (await settle(historyPending, HISTORY_MS)).state === 'timeout') return fail('banco-lento');
    const count = Math.min(Math.max(1, Math.floor(r.count) || 1), 1000);
    const call = invoke(() => finder.call(anchor, count));
    const tracked: Promise<void> = call.then(noop, noop).finally(() => {
      if (historyPending === tracked) historyPending = null;
    });
    historyPending = tracked;
    const res = await settle(call, HISTORY_MS);
    if (res.state === 'timeout') return fail('banco-lento');
    if (res.state === 'error') return fail('banco-com-erro');
    const value: Model = res.value;
    const list: Model[] | null = Array.isArray(value) ? value : value && Array.isArray(value.messages) ? value.messages : null;
    if (value && typeof value.status === 'number' && value.status === 404) return fail('referencia-nao-encontrada');
    if (!list) return fail('formato-desconhecido');
    // em ordem cronológica, venha a lista da mais nova para a mais antiga ou o contrário
    let raw = list.filter((m) => m && typeof m === 'object');
    if (raw.length > 1 && (num(get(raw[0], 't')) || 0) > (num(get(raw[raw.length - 1], 't')) || 0)) raw = raw.slice().reverse();
    const sorted = raw
      .map((m, i) => ({ m, i, t: num(get(m, 't')) || 0 }))
      .sort((a, b) => a.t - b.t || a.i - b.i)
      .map((x) => x.m);
    const out: StoreMsg[] = [];
    const failedIds: string[] = [];
    sorted.forEach((m, i) => {
      try {
        const msg = serialize(m);
        if (msg) out.push(msg);
      } catch {
        note('mensagem-ilegivel');
        failedIds.push(widString(get(m, 'id')) || `banco-${r.before}-${i}`);
      }
    });
    return { ok: true, msgs: out, failedIds, oldestId: sorted.length ? widString(get(sorted[0], 'id')) : '', count: sorted.length };
  }

  function vcardName(vcard: string): string {
    const m = /(?:^|\n)FN[^:\n]*:([^\r\n]*)/i.exec(vcard || '');
    return m ? m[1].replace(/\\([,;\\])/g, '$1').trim() : '';
  }

  function quotedOf(msg: Model): { text: string; author: string; me: boolean } {
    let quoted: Model = null;
    try {
      const utils = req(WA.quotedUtils);
      if (utils && typeof utils.getQuotedMsgObj === 'function') quoted = utils.getQuotedMsgObj(msg);
    } catch {
      quoted = null;
    }
    if (!quoted) quoted = get(msg, 'quotedMsg');
    if (!quoted) return { text: '', author: '', me: false };
    const type = str(get(quoted, 'type'));
    const text = (WA.bodyIsThumbnail as readonly string[]).includes(type)
      ? str(get(quoted, 'caption')) || str(get(quoted, 'filename'))
      : str(get(quoted, 'body')) || str(get(quoted, 'caption'));
    const authorWid = get(msg, 'quotedParticipant') || get(quoted, 'author') || get(quoted, 'from');
    let author = '';
    const quotedKey = get(quoted, 'id');
    let me = Boolean(quotedKey && typeof quotedKey === 'object' && quotedKey.fromMe === true);
    if (authorWid) {
      const p = person(authorWid);
      if (isMeWid(authorWid, myIds())) me = true;
      else author = p.name || (p.phone ? `+${p.phone}` : '');
    }
    return { text: text.slice(0, 2000), author: me ? '' : author, me };
  }

  function serialize(msg: Model): StoreMsg | null {
    const type = str(get(msg, 'type'));
    if ((WA.hiddenTypes as readonly string[]).includes(type)) return null;
    const key = get(msg, 'id') || {};
    const msgId = widString(key) || str(key.id);
    // sem identificador não dá para saber se a mensagem já foi lida: conta como ilegível
    if (!msgId) throw new Error('sem-id');
    const fromMe = typeof key.fromMe === 'boolean' ? key.fromMe : Boolean(get(msg, 'fromMe'));
    const authorWid = fromMe ? null : get(msg, 'author');
    const who = authorWid ? person(authorWid) : { name: '', phone: '' };
    const isThumb = (WA.bodyIsThumbnail as readonly string[]).includes(type);
    const vcards: string[] = [];
    if (type === 'vcard') vcards.push(vcardName(str(get(msg, 'body'))));
    if (type === 'multi_vcard') {
      for (const v of (get(msg, 'vcardList') as Model[]) || []) vcards.push(vcardName(str(get(v, 'vcard'))));
    }
    const pollOptions = ((get(msg, 'pollOptions') as Model[]) || []).map((o) => str(get(o, 'name'))).filter(Boolean);
    // pessoas citadas em avisos de grupo: quem não tem nome nem número continua na lista
    // (vira "alguém"), para "Ana adicionou alguém" não virar "Ana entrou no grupo"
    const recipientWids = ((get(msg, 'recipients') as Model[]) || []).filter(Boolean);
    const me = myIds();
    const recipients = recipientWids.map((r) => {
      if (isMeWid(r, me)) return { name: '', me: true };
      const p = person(r);
      return { name: p.name || (p.phone ? `+${p.phone}` : ''), me: false };
    });
    const actor = get(msg, 'author');
    const selfAction = recipientWids.length === 1 && Boolean(actor) && sameWid(recipientWids[0], actor);
    const quoted = get(msg, 'quotedMsg') || get(msg, 'quotedStanzaID') ? quotedOf(msg) : { text: '', author: '', me: false };
    const mediaData = get(msg, 'mediaData');
    return {
      id: msgId,
      t: num(get(msg, 't')) || 0,
      fromMe,
      type,
      subtype: str(get(msg, 'subtype')),
      author: who.name || (who.phone ? `+${who.phone}` : ''),
      authorPhone: who.phone,
      body: isThumb ? '' : str(get(msg, 'body')).slice(0, 65000),
      caption: str(get(msg, 'caption')).slice(0, 65000),
      filename: str(get(msg, 'filename')).slice(0, 300),
      mime: str(get(msg, 'mimetype')),
      size: num(get(msg, 'size')) || 0,
      duration: num(get(msg, 'duration')) || 0,
      media: (WA.mediaTypes as readonly string[]).includes(type) && Boolean(get(msg, 'directPath') || mediaData || get(msg, 'mediaObject')),
      viewOnce: Boolean(get(msg, 'isViewOnce')),
      gif: Boolean(get(msg, 'isGif')),
      quoted: quoted.text,
      quotedAuthor: quoted.author,
      quotedMe: quoted.me,
      lat: num(get(msg, 'lat')),
      lng: num(get(msg, 'lng')),
      loc: str(get(msg, 'loc')).slice(0, 500),
      vcards: vcards.filter(Boolean),
      pollName: str(get(msg, 'pollName')).slice(0, 1000),
      pollOptions,
      videoCall: Boolean(get(msg, 'isVideoCall')),
      recipients,
      selfAction,
      forwarded: Boolean(get(msg, 'isForwarded')),
      edited: Boolean(get(msg, 'latestEditMsgKey')),
    };
  }

  /**
   * Mensagens em ordem cronológica (a mesma ordem estável entre chamadas). Guardada
   * enquanto a conversa não muda: ler uma conversa grande em páginas não reordena tudo
   * a cada página.
   */
  let sortedCache: { chat: Model; size: number; first: Model; last: Model; at: number; list: Model[]; index: Map<string, number> | null } | null = null;

  function sortedMsgs(chat: Model): { list: Model[]; indexOf: (id: string) => number } {
    const raw = msgsOf(chat);
    let c = sortedCache;
    const fresh = c && c.chat === chat && c.size === raw.length && c.first === raw[0] && c.last === raw[raw.length - 1] && Date.now() - c.at < 5000;
    if (!c || !fresh) {
      const sorted = raw
        .map((m, i) => ({ m, i, t: num(get(m, 't')) || 0 }))
        .sort((a, b) => a.t - b.t || a.i - b.i)
        .map((x) => x.m);
      c = { chat, size: raw.length, first: raw[0], last: raw[raw.length - 1], at: Date.now(), list: sorted, index: null };
      sortedCache = c;
    }
    const cache = c;
    return {
      list: cache.list,
      indexOf: (id: string) => {
        if (!cache.index) {
          cache.index = new Map();
          cache.list.forEach((m, i) => {
            const k = widString(get(m, 'id'));
            if (k && !cache.index!.has(k)) cache.index!.set(k, i);
          });
        }
        const i = cache.index.get(id);
        return i === undefined ? -1 : i;
      },
    };
  }

  function msgs(r: { id: string; count: number; from?: number; before?: string; latest?: boolean }): StoreMsgs | null {
    const chat = findChat(r.id);
    if (!chat) return null;
    const { list: all, indexOf } = sortedMsgs(chat);
    const count = Math.min(Math.max(1, Math.floor(r.count) || 1), 1000);
    let start: number;
    let end: number;
    if (typeof r.before === 'string' && r.before) {
      const k = indexOf(r.before);
      if (k < 0) return { total: all.length, start: 0, firstId: '', msgs: [], failedIds: [], anchorMissing: true };
      start = Math.max(0, k - count);
      end = k;
    } else if (r.latest) {
      start = Math.max(0, all.length - count);
      end = all.length;
    } else {
      start = Math.min(all.length, Math.max(0, Math.floor(r.from || 0)));
      end = Math.min(all.length, start + count);
    }
    const out: StoreMsg[] = [];
    const failedIds: string[] = [];
    for (let i = start; i < end; i++) {
      try {
        const s = serialize(all[i]);
        if (s) out.push(s);
      } catch {
        note('mensagem-ilegivel');
        failedIds.push(widString(get(all[i], 'id')) || `pos-${i}`);
      }
    }
    return { total: all.length, start, firstId: end > start ? widString(get(all[start], 'id')) : '', msgs: out, failedIds };
  }

  // ─── Mídias ───

  /**
   * A mensagem (modelo, com downloadMedia): na conversa, na coleção de mensagens ou,
   * se saiu da memória (lida pelo banco local), pelo identificador, como o
   * whatsapp-web.js faz (Msg.getMessagesById).
   */
  async function findMsg(chatId: string, msgId: string): Promise<Model> {
    const chat = findChat(chatId);
    const inChat = chat ? msgsOf(chat).find((m) => widString(get(m, 'id')) === msgId) : null;
    if (inChat && typeof inChat.downloadMedia === 'function') return inChat;
    const M = collections().Msg;
    try {
      const inStore = M && typeof M.get === 'function' ? M.get(msgId) : null;
      if (inStore) return inStore;
    } catch {
      // segue para a busca pelo identificador
    }
    if (M && typeof M.getMessagesById === 'function') {
      const r = await settle(invoke(() => M.getMessagesById([msgId])), 15000);
      if (r.state === 'ok') {
        const v: Model = r.value;
        const list: Model[] = Array.isArray(v) ? v : v && Array.isArray(v.messages) ? v.messages : [];
        const found = list.find((m) => m && widString(get(m, 'id')) === msgId) || list[0];
        if (found) return found;
      }
    }
    return inChat || null;
  }

  function cachedBlob(msg: Model): Blob | null {
    const mediaData = get(msg, 'mediaData');
    const mediaObject = get(msg, 'mediaObject');
    // o whatsapp-web.js procura pelo filehash do mediaObject (resolveMediaBlob); os outros
    // ficam de reserva
    const hashes = [str(get(mediaObject, 'filehash')), str(get(mediaData, 'filehash')), str(get(msg, 'filehash'))]
      .filter((h, i, all) => h && all.indexOf(h) === i);
    const mod = req(WA.mediaCache.module);
    if (mod) {
      for (const filehash of hashes) {
        for (const name of WA.mediaCache.names) {
          const cache = mod[name];
          try {
            const blob = cache && typeof cache.get === 'function' ? cache.get(filehash) : null;
            if (blob instanceof Blob && blob.size) return blob;
          } catch {
            // cache desta versão diferente
          }
        }
      }
    }
    for (const holder of [mediaData, mediaObject]) {
      const mb = get(holder, 'mediaBlob');
      try {
        const blob = mb && typeof mb.forceToBlob === 'function' ? mb.forceToBlob() : null;
        if (blob instanceof Blob && blob.size) return blob;
      } catch {
        // sem arquivo na memória
      }
    }
    return null;
  }

  /**
   * Downloads em andamento. Um download que passou do prazo continua no WhatsApp; o
   * seguinte pode começar, mas nunca mais de dois ao mesmo tempo.
   */
  const downloads = new Set<Promise<void>>();
  const MAX_DOWNLOADS = 2;
  const DOWNLOAD_MS = 90000;

  /** Depois do download, o arquivo pode demorar um pouco a aparecer (mediaStage FETCHING). */
  async function waitBlob(msg: Model, ms: number): Promise<Blob | null> {
    const until = Date.now() + ms;
    for (;;) {
      const blob = cachedBlob(msg);
      if (blob) return blob;
      const stage = str(get(get(msg, 'mediaData'), 'mediaStage'));
      if (/ERROR|MISSING|EXPIRED/i.test(stage) || Date.now() >= until) return null;
      await sleep(250);
    }
  }

  async function media(chatId: string, msgId: string, maxBytes: number): Promise<StoreMedia> {
    const msg = await findMsg(chatId, msgId);
    if (!msg) return { ok: false, status: 'not-loaded', reason: 'message-gone' };
    // visualização única: abrir marcaria como vista, e o WhatsApp não guarda o arquivo
    if (get(msg, 'isViewOnce')) return { ok: false, status: 'unavailable', reason: 'view-once' };
    const size = num(get(msg, 'size')) || 0;
    if (size > maxBytes) return { ok: false, status: 'not-loaded', reason: 'too-large' };
    let blob = cachedBlob(msg);
    if (!blob && typeof msg.downloadMedia === 'function') {
      // dois downloads ainda sem fim: espera um terminar antes de pedir outro
      if (downloads.size >= MAX_DOWNLOADS) await settle(Promise.race([...downloads]), 30000);
      if (downloads.size >= MAX_DOWNLOADS) {
        note('downloads-lentos');
        return { ok: false, status: 'not-loaded', reason: 'download-slow' };
      }
      const call = invoke(() => msg.downloadMedia({ ...WA.downloadOptions }));
      const tracked: Promise<void> = call.then(noop, noop).finally(() => downloads.delete(tracked));
      downloads.add(tracked);
      const r = await settle(call, DOWNLOAD_MS);
      blob = r.state === 'timeout' ? cachedBlob(msg) : await waitBlob(msg, 10000);
      const stage = str(get(get(msg, 'mediaData'), 'mediaStage'));
      if (!blob && /ERROR|MISSING|EXPIRED/i.test(stage)) return { ok: false, status: 'unavailable', reason: 'expired' };
      if (!blob && r.state === 'timeout') {
        note('download-lento');
        return { ok: false, status: 'not-loaded', reason: 'download-slow' };
      }
    }
    if (!blob) return { ok: false, status: 'not-loaded', reason: 'download-failed' };
    if (blob.size > maxBytes) return { ok: false, status: 'not-loaded', reason: 'too-large' };
    const data = await blob.arrayBuffer();
    return { ok: true, data, mime: blob.type || str(get(msg, 'mimetype')), name: str(get(msg, 'filename')) };
  }

  // ─── Membros de grupo ───

  /** Busca de membros em andamento: uma por vez (a seguinte espera a que passou do prazo). */
  let membersPending: Promise<void> | null = null;
  const MEMBERS_MS = 15000;

  async function members(id: string): Promise<StoreMembers | null> {
    const chat = findChat(id);
    if (!chat) return null;
    let parts = list(get(get(chat, 'groupMetadata'), 'participants'));
    let fetched = false;
    if (!parts.length && chatKind(chat) === 'group') {
      const GM = groupMetadataCollection();
      if (GM && typeof GM.update === 'function') {
        if (membersPending) await settle(membersPending, MEMBERS_MS);
        if (membersPending) {
          note('membros-lentos');
        } else {
          const call = invoke(() => GM.update(get(chat, 'id')));
          const tracked: Promise<void> = call.then(noop, noop).finally(() => {
            if (membersPending === tracked) membersPending = null;
          });
          membersPending = tracked;
          const r = await settle(call, MEMBERS_MS);
          fetched = r.state === 'ok';
          if (r.state !== 'ok') note(r.state === 'timeout' ? 'membros-lentos' : 'membros-sem-resposta');
        }
        parts = list(get(get(chat, 'groupMetadata'), 'participants'));
      }
    }
    const me = myIds();
    const out: StoreMember[] = [];
    for (const p of parts) {
      try {
        const wid = get(p, 'id');
        const who = person(wid);
        out.push({ phone: who.phone, name: who.name, admin: Boolean(get(p, 'isAdmin') || get(p, 'isSuperAdmin')), me: isMeWid(wid, me) });
      } catch {
        note('membro-ilegivel');
      }
    }
    return { members: out, fetched };
  }

  // ─── Diagnóstico: só formatos, contagens e sim/não ───

  function hello(): StoreHello {
    const C = chatCollection();
    return {
      version: BRIDGE_VERSION,
      wa: w.Debug && typeof w.Debug.VERSION === 'string' ? w.Debug.VERSION : null,
      store: Boolean(C) && (typeof C.getModelsArray === 'function' || Array.isArray(C.models) || Array.isArray(C._models)),
      modules: {
        require: typeof w.require === 'function',
        collections: Boolean(req(WA.collections)),
        chat: Boolean(C),
        msg: Boolean(collections().Msg),
        contact: Boolean(contactCollection()),
        groupMetadata: Boolean(groupMetadataCollection()),
        loader: Boolean(earlierLoader()),
        history: Boolean(dbFinder() && msgKeyClass()),
        lid: Boolean(req(WA.lidUtils)),
        me: meIds().size > 0,
        quoted: Boolean(req(WA.quotedUtils)),
        mediaCache: Boolean(req(WA.mediaCache.module)),
      },
    };
  }

  function diag(): Record<string, unknown> {
    const all = list(chatCollection());
    const sample = all.find((c) => exportable(c) && msgsOf(c).length);
    const idFormat = (wid: Model) => (!wid ? null : typeof wid._serialized === 'string' ? '_serialized' : typeof wid.$1 === 'string' ? '$1' : typeof wid === 'string' ? 'texto' : 'outro');
    const sampleMsg = sample ? msgsOf(sample)[0] : null;
    return {
      ...hello(),
      chats: all.length,
      exportable: all.filter(exportable).length,
      groups: all.filter((c) => chatKind(c) === 'group').length,
      chatIdFormat: all.length ? idFormat(get(all[0], 'id')) : null,
      msgIdFormat: sampleMsg ? idFormat(get(sampleMsg, 'id')) : null,
      msgFields: sampleMsg ? ['t', 'type', 'body', 'author', 'mediaData', 'quotedMsg'].filter((f) => get(sampleMsg, f) !== undefined) : [],
      loadState: sample ? Boolean(get(get(sample, 'msgs'), 'msgLoadState')) : null,
      loaderForm,
      historyApi: (() => {
        const f = dbFinder();
        return f ? f.kind : null;
      })(),
      pending: { loads: pendingLoads.size, downloads: downloads.size, members: Boolean(membersPending), history: Boolean(historyPending) },
      errors: [...errors],
    };
  }

  // ─── Pedidos ───

  async function handle(r: BridgeRequest): Promise<unknown> {
    switch (r.type) {
      case 'hello':
        return hello();
      case 'chats':
        return chats();
      case 'chat':
        return chatInfo(r.id);
      case 'load':
        return loadEarlier(r.id);
      case 'history':
        return history(r);
      case 'msgs':
        return msgs(r);
      case 'media':
        return media(r.id, r.msg, r.maxBytes);
      case 'members':
        return members(r.id);
      case 'diag':
        return diag();
      default:
        throw new Error('pedido desconhecido');
    }
  }

  const ports = new Set<MessagePort>();

  function serve(port: MessagePort): void {
    ports.add(port);
    port.onmessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.source !== BRIDGE_IN || typeof data.reqId !== 'string' || !data.req) return;
      handle(data.req as BridgeRequest).then(
        (result) => {
          const transfer = result && typeof result === 'object' && (result as { data?: unknown }).data instanceof ArrayBuffer
            ? [(result as { data: ArrayBuffer }).data]
            : [];
          port.postMessage({ source: BRIDGE_OUT, reqId: data.reqId, ok: true, result }, transfer);
        },
        (err) => port.postMessage({ source: BRIDGE_OUT, reqId: data.reqId, ok: false, error: String((err && err.message) || err).slice(0, 200) }),
      );
    };
  }

  function onWindowMessage(event: MessageEvent): void {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== BRIDGE_IN || data.type !== 'connect' || !event.ports || !event.ports[0]) return;
    serve(event.ports[0]);
  }
  window.addEventListener('message', onWindowMessage);

  Object.defineProperty(w, KEY, {
    configurable: true,
    value: {
      version: BRIDGE_VERSION,
      dispose() {
        window.removeEventListener('message', onWindowMessage);
        for (const p of ports) {
          try {
            p.close();
          } catch {
            // porta já fechada
          }
        }
        ports.clear();
      },
    },
  });
  try {
    document.documentElement.setAttribute('data-backup-chats-bridge', BRIDGE_VERSION);
  } catch {
    // sem DOM ainda: o content script trata a ponte como ausente
  }
}
