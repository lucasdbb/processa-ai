#!/usr/bin/env node
// verificar-extensao.mjs — confere uma extensão do Chrome (Manifest V3) antes de empacotar
// para a Chrome Web Store. Não precisa de dependências (Node 18 ou mais novo).
//
// Uso:
//   node verificar-extensao.mjs <pasta> [opções]
//   node verificar-extensao.mjs --zip <arquivo.zip> [opções]
//
// <pasta> é a pasta que vai para o .zip (normalmente dist/). Numa extensão sem build,
// prefira conferir o .zip pronto (--zip): a pasta do projeto tem testes e rascunhos que
// não vão para a loja e dariam erros falsos.
//
// Opções:
//   --permitidas a,b,c       lista EXATA de permissões esperadas: dá erro se o manifesto
//                            pedir outra (trava contra permissão adicionada sem querer)
//   --codigo-dinamico-aviso  rebaixa eval/new Function de ERRO para AVISO (use só para
//                            biblioteca conhecida que nunca executa esse caminho)
//   --json                   imprime o resultado em JSON
//
// Código de saída: 0 = sem erros (avisos podem existir), 1 = há erros, 2 = uso incorreto.
//
// O que confere (resumo): manifesto MV3, nome/descrição/versão, ícones (arquivo, PNG e
// tamanho real), _locales e __MSG_, permissões (avisos de instalação, amplas, opcionais
// impossíveis), host_permissions, content_scripts, service worker, páginas citadas,
// web_accessible_resources, CSP, campo key, arquivos que não devem ir para a loja,
// código remoto ou dinâmico, scripts e handlers inline (bloqueados pela CSP do MV3) e
// APIs do MV2 que não existem mais.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerZip } from './zip-mini.mjs';

// Limites do manifesto (documentação oficial do Chrome; ver references/11-fontes.md).
export const LIMITES = { name: 75, short_name: 12, description: 132 };

// Texto do aviso que o Chrome mostra na instalação, por permissão, como está na tabela
// oficial (conferida em 12/2026): https://developer.chrome.com/docs/extensions/reference/permissions-list
// Permissão fora desta tabela e de SEM_AVISO gera "confira o aviso na documentação".
export const AVISOS_DE_PERMISSAO = {
  bookmarks: 'Read and change your bookmarks',
  clipboardRead: 'Read data you copy and paste',
  clipboardWrite: 'Modify data you copy and paste',
  debugger: 'Access the page debugger backend + Read and change all your data on all websites',
  declarativeNetRequest: 'Block content on any page',
  declarativeNetRequestFeedback: 'Read your browsing history',
  downloads: 'Manage your downloads',
  'downloads.open': 'Manage your downloads',
  'downloads.ui': 'Manage your downloads',
  favicon: 'Read the icons of the websites you visit',
  geolocation: 'Detect your physical location',
  history: 'Read and change your browsing history on all signed-in devices',
  'identity.email': 'Know your email address',
  management: 'Manage your apps, extensions, and themes',
  nativeMessaging: 'Communicate with cooperating native applications',
  notifications: 'Display notifications',
  pageCapture: 'Read and change all your data on all websites',
  privacy: 'Change your privacy-related settings',
  proxy: 'Read and change all your data on all websites',
  tabCapture: 'Read and change all your data on all websites',
  tabGroups: 'View and manage your tab groups',
  tabs: 'Read your browsing history',
  topSites: 'Read a list of your most frequently visited websites',
  webNavigation: 'Read your browsing history',
};

// Sem aviso próprio na mesma tabela. "cookies" e "declarativeNetRequestWithHostAccess"
// dependem das permissões de site; "sessions" só tem aviso junto com history ou tabs.
export const SEM_AVISO = new Set([
  'activeTab', 'alarms', 'contextMenus', 'cookies', 'declarativeNetRequestWithHostAccess', 'identity', 'idle',
  'offscreen', 'scripting', 'sessions', 'sidePanel', 'storage', 'system.cpu', 'tts', 'unlimitedStorage', 'webRequest',
]);

// Permissões que não podem ser opcionais (lista oficial: "Most Chrome extension
// permissions can be specified as optional, with the following exceptions").
export const NAO_PODEM_SER_OPCIONAIS = new Set([
  'debugger', 'declarativeNetRequest', 'devtools', 'geolocation', 'mdns', 'proxy', 'tts', 'ttsEngine',
]);

const AMPLAS = new Set(['<all_urls>', '*://*/*', 'http://*/*', 'https://*/*', 'file:///*']);
// O texto exato do aviso de acesso a todos os sites não está nas páginas atuais do MV3
// (a página antiga do MV2 diz "Read and change all your data on the websites you visit").
const AVISO_AMPLO = 'acesso a todos os sites (ler e alterar seus dados nos sites)';

// Arquivos que não devem ir no pacote da loja.
const LIXO = [
  [/(^|\/)\.DS_Store$/, 'arquivo do macOS'],
  [/(^|\/)Thumbs\.db$/i, 'arquivo do Windows'],
  [/(^|\/)desktop\.ini$/i, 'arquivo do Windows'],
  [/(^|\/)\.git(\/|$)/, 'pasta do git'],
  [/(^|\/)node_modules(\/|$)/, 'node_modules no pacote'],
  [/(^|\/)\.env(\..*)?$/, 'arquivo .env (pode ter segredo)'],
  [/(^|\/)\.(vscode|idea)(\/|$)/, 'configuração de editor'],
  [/\.crx$/i, 'pacote .crx dentro do pacote'],
  [/\.zip$/i, '.zip dentro do pacote'],
];
const CHAVE_PRIVADA = /\.pem$/i;

const TEXTO = /\.(m?js|cjs|html?|css|json|svg|txt|md)$/i;
const CODIGO = /\.(m?js|cjs)$/i;
const PAGINA = /\.html?$/i;

const EVENTOS_INLINE = /<[a-z][^>]*\son(?:abort|blur|change|click|contextmenu|copy|cut|dblclick|drag\w*|drop|error|focus|input|key(?:down|press|up)|load|mouse\w+|paste|pointer\w+|reset|resize|scroll|select|submit|touch\w+|unload|beforeunload|wheel|animation\w+|transition\w+)\s*=/gi;

function lerJson(arquivo) {
  const bruto = fs.readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, '');
  return { dados: JSON.parse(bruto), bruto };
}

function listarArquivos(raiz) {
  const saida = [];
  const andar = (dir) => {
    for (const nome of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, nome.name);
      const rel = path.relative(raiz, abs).split(path.sep).join('/');
      if (nome.isDirectory()) {
        saida.push(`${rel}/`);
        andar(abs);
      } else if (nome.isFile()) saida.push(rel);
    }
  };
  andar(raiz);
  return saida;
}

/** Largura e altura de um PNG (cabeçalho IHDR), ou null se não for PNG. */
export function tamanhoPng(arquivo) {
  const fd = fs.openSync(arquivo, 'r');
  try {
    const b = Buffer.alloc(24);
    fs.readSync(fd, b, 0, 24, 0);
    const assinatura = '89504e470d0a1a0a';
    if (b.subarray(0, 8).toString('hex') !== assinatura) return null;
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  } finally {
    fs.closeSync(fd);
  }
}

function linhasCom(texto, regex) {
  const achados = [];
  const re = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
  let m;
  while ((m = re.exec(texto)) && achados.length < 5) {
    achados.push(texto.slice(0, m.index).split('\n').length);
    if (m[0].length === 0) re.lastIndex++;
  }
  return achados;
}

function globParaRegex(glob) {
  const esc = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${esc}$`);
}

function padraoValido(p) {
  if (p === '<all_urls>') return true;
  return /^(\*|https?|wss?|file|ftp|urn):\/\/(\*|\*\.[^/*]+|[^/*]+)?\/.*$/.test(p);
}

/** Fim do bloco que começa no caractere `abre` ({ ou (), ignorando o que está em strings. */
function fimDoBloco(txt, inicio) {
  const abre = txt[inicio];
  const fecha = abre === '{' ? '}' : ')';
  let nivel = 0;
  let aspas = null;
  for (let i = inicio; i < txt.length; i++) {
    const c = txt[i];
    if (aspas) {
      if (c === '\\') i++;
      else if (c === aspas) aspas = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') aspas = c;
    else if (c === abre) nivel++;
    else if (c === fecha && --nivel === 0) return i + 1;
  }
  return txt.length;
}

/** Trechos de código que rodam na página, não no service worker: argumentos de
 * executeScript(...) e as funções nomeadas passadas em { func: nome }. */
function trechosInjetados(codigo) {
  const trechos = [];
  for (const m of codigo.matchAll(/\bexecuteScript\s*\(/g)) {
    const ini = m.index + m[0].length - 1;
    trechos.push([ini, fimDoBloco(codigo, ini)]);
  }
  for (const m of codigo.matchAll(/\b(?:func|function)\s*:\s*([A-Za-z_$][\w$]*)/g)) {
    const def = new RegExp(`function\\s+${m[1]}\\s*\\(`).exec(codigo) || new RegExp(`(?:const|let|var)\\s+${m[1]}\\s*=`).exec(codigo);
    if (!def) continue;
    const chave = codigo.indexOf('{', def.index);
    if (chave >= 0) trechos.push([def.index, fimDoBloco(codigo, chave)]);
  }
  return trechos;
}

export function verificar(pasta, opcoes = {}) {
  const r = { erros: [], avisos: [], infos: [], ok: [] };
  const erro = (m) => r.erros.push(m);
  const aviso = (m) => r.avisos.push(m);
  const info = (m) => r.infos.push(m);
  const ok = (m) => r.ok.push(m);

  const raiz = path.resolve(pasta);
  if (!fs.existsSync(raiz) || !fs.statSync(raiz).isDirectory()) {
    erro(`pasta não encontrada: ${raiz}`);
    return r;
  }
  const arqManifesto = path.join(raiz, 'manifest.json');
  if (!fs.existsSync(arqManifesto)) {
    erro('manifest.json não está na raiz da pasta (a loja exige o manifesto na raiz do .zip)');
    return r;
  }
  let mf;
  try {
    mf = lerJson(arqManifesto).dados;
  } catch (e) {
    erro(`manifest.json não é JSON válido: ${e.message}`);
    return r;
  }
  const arquivos = listarArquivos(raiz);
  const existe = (rel) => {
    if (typeof rel !== 'string' || !rel) return false;
    const limpo = rel.replace(/^\//, '').split(/[?#]/)[0];
    return fs.existsSync(path.join(raiz, limpo));
  };

  // ---------------------------------------------------------------- idiomas (_locales)
  const locales = {};
  const dirLocales = path.join(raiz, '_locales');
  if (fs.existsSync(dirLocales)) {
    for (const loc of fs.readdirSync(dirLocales)) {
      const arq = path.join(dirLocales, loc, 'messages.json');
      if (!fs.existsSync(arq)) {
        aviso(`_locales/${loc}/ sem messages.json`);
        continue;
      }
      if (!/^[a-z]{2,3}(_[A-Z]{2}|_[0-9]{3})?$/.test(loc)) aviso(`_locales/${loc}: nome de idioma fora do padrão (ex.: en, pt_BR)`);
      try {
        const { dados, bruto } = lerJson(arq);
        const mapa = {};
        // Nomes repetidos: o JSON.parse fica só com o último, em silêncio, e o Chrome não
        // diferencia maiúsculas (captureNOne e captureNone são a MESMA mensagem para ele).
        const vistos = new Map();
        for (const m of bruto.matchAll(/^\s{0,4}"([^"\\]+)"\s*:\s*\{/gm)) {
          if (m[1] === 'placeholders') continue;
          const k = m[1].toLowerCase();
          vistos.set(k, [...(vistos.get(k) || []), m[1]]);
        }
        for (const nomes of vistos.values()) {
          if (nomes.length < 2) continue;
          if (new Set(nomes).size === 1) erro(`_locales/${loc}: a mensagem "${nomes[0]}" aparece ${nomes.length} vezes (vale só a última)`);
          else erro(`_locales/${loc}: ${nomes.map((n) => `"${n}"`).join(' e ')} são o mesmo nome para o Chrome (ele não diferencia maiúsculas): uma apaga a outra`);
        }
        for (const [nome, val] of Object.entries(dados)) {
          if (!/^[A-Za-z0-9_@]+$/.test(nome) || nome.startsWith('@@')) erro(`_locales/${loc}: nome de mensagem inválido "${nome}" (use letras, números e _)`);
          if (!val || typeof val.message !== 'string') {
            erro(`_locales/${loc}: "${nome}" sem o campo "message"`);
            continue;
          }
          if (!val.message.trim()) aviso(`_locales/${loc}: "${nome}" está vazia`);
          const ph = Object.keys(val.placeholders || {}).map((p) => p.toLowerCase());
          for (const m of val.message.matchAll(/\$([A-Za-z0-9_@]+)\$/g)) {
            if (!ph.includes(m[1].toLowerCase())) erro(`_locales/${loc}: "${nome}" usa $${m[1]}$ sem declarar em "placeholders"`);
          }
          mapa[nome.toLowerCase()] = val.message;
        }
        locales[loc] = mapa;
      } catch (e) {
        erro(`_locales/${loc}/messages.json não é JSON válido: ${e.message}`);
      }
    }
  }
  const padrao = mf.default_locale;
  const usaMsg = JSON.stringify(mf).includes('__MSG_');
  if (padrao) {
    if (!fs.existsSync(dirLocales)) erro(`default_locale "${padrao}" sem a pasta _locales/ (o Chrome exige que o campo não exista quando não há _locales)`);
    else if (!locales[padrao]) erro(`default_locale "${padrao}" sem _locales/${padrao}/messages.json`);
    else ok(`idiomas: ${Object.keys(locales).join(', ')} (padrão ${padrao})`);
  } else if (Object.keys(locales).length) {
    erro('há _locales/ mas falta "default_locale" no manifesto');
  } else if (usaMsg) {
    erro('o manifesto usa __MSG_...__ mas não há _locales/ nem default_locale');
  }
  const resolver = (texto, loc) =>
    typeof texto === 'string'
      ? texto.replace(/__MSG_([A-Za-z0-9_@]+)__/g, (_, k) => {
          const m = locales[loc] && locales[loc][k.toLowerCase()];
          return m === undefined ? `\u0000${k}\u0000` : m;
        })
      : texto;
  const idiomas = padrao && locales[padrao] ? Object.keys(locales) : [null];
  const conferirTexto = (campo, limite, obrigatorio, nivelLimite = erro) => {
    const bruto = mf[campo];
    if (bruto === undefined) {
      (obrigatorio ? erro : aviso)(`manifesto sem "${campo}"`);
      return;
    }
    for (const loc of idiomas) {
      const txt = loc ? resolver(bruto, loc) : bruto;
      const onde = loc ? ` [${loc}]` : '';
      if (txt.includes('\u0000')) {
        const falta = txt.split('\u0000')[1];
        // em idioma que não é o padrão, o Chrome usa o texto do padrão
        if (loc === padrao) erro(`"${campo}" usa __MSG_${falta}__, que não existe em _locales/${padrao}`);
        else aviso(`"${campo}"${onde}: falta a mensagem ${falta} (o Chrome usa a do idioma padrão)`);
        continue;
      }
      if ([...txt].length > limite) nivelLimite(`"${campo}"${onde} tem ${[...txt].length} caracteres (máximo ${limite}): "${txt}"`);
    }
  };

  // ---------------------------------------------------------------- campos básicos
  if (mf.manifest_version !== 3) erro(`manifest_version é ${JSON.stringify(mf.manifest_version)}; precisa ser 3`);
  else ok('manifest_version 3');
  conferirTexto('name', LIMITES.name, true);
  if (mf.short_name !== undefined) conferirTexto('short_name', LIMITES.short_name, false, aviso);
  conferirTexto('description', LIMITES.description, false);
  if (
    typeof mf.version !== 'string' ||
    !/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){0,3}$/.test(mf.version) ||
    mf.version.split('.').some((n) => Number(n) > 65535) ||
    mf.version.split('.').every((n) => n === '0')
  ) {
    erro(`version "${mf.version}" inválida: de 1 a 4 números de 0 a 65535 separados por ponto, sem zero à esquerda e não todos zero (ex.: 1.0.0)`);
  } else ok(`version ${mf.version}`);
  if (mf.key !== undefined) aviso('o manifesto tem "key" (fixa o ID no desenvolvimento). A documentação não diz se a loja aceita o campo no pacote; se ficar, use a chave pública do item no painel (Package > View public key), senão o ID local é diferente do ID da loja');
  if (mf.update_url !== undefined) aviso('o manifesto tem "update_url": extensões da loja são atualizadas pela própria loja');
  if (mf.minimum_chrome_version) info(`minimum_chrome_version ${mf.minimum_chrome_version}`);
  else aviso('sem "minimum_chrome_version": declare a versão mínima que você testou e cujas APIs usa');

  // ---------------------------------------------------------------- ícones
  const conferirIcones = (mapa, onde, exigir128) => {
    if (!mapa || typeof mapa !== 'object') {
      if (exigir128) erro(`${onde}: sem ícones (a loja exige pelo menos o de 128×128)`);
      return;
    }
    for (const [tam, rel] of Object.entries(mapa)) {
      if (!existe(rel)) {
        erro(`${onde}: ícone ${tam} aponta para "${rel}", que não existe`);
        continue;
      }
      const dim = tamanhoPng(path.join(raiz, rel));
      if (!dim) aviso(`${onde}: ícone ${tam} ("${rel}") não é PNG (prefira PNG)`);
      else if (dim.w !== Number(tam) || dim.h !== Number(tam)) erro(`${onde}: ícone ${tam} ("${rel}") tem ${dim.w}×${dim.h} px`);
    }
    if (exigir128) {
      if (!mapa['128']) erro(`${onde}: falta o ícone de 128×128`);
      for (const t of ['16', '32', '48']) if (!mapa[t]) aviso(`${onde}: falta o ícone de ${t}×${t}`);
    }
  };
  conferirIcones(mf.icons, 'icons', true);
  if (mf.action && typeof mf.action.default_icon === 'object') conferirIcones(mf.action.default_icon, 'action.default_icon', false);
  else if (mf.action && typeof mf.action.default_icon === 'string' && !existe(mf.action.default_icon)) erro(`action.default_icon "${mf.action.default_icon}" não existe`);
  if (mf.browser_action || mf.page_action) erro('"browser_action"/"page_action" são do MV2; no MV3 use "action"');

  // ---------------------------------------------------------------- permissões
  const perms = Array.isArray(mf.permissions) ? mf.permissions : [];
  const opc = Array.isArray(mf.optional_permissions) ? mf.optional_permissions : [];
  const hosts = Array.isArray(mf.host_permissions) ? mf.host_permissions : [];
  const hostsOpc = Array.isArray(mf.optional_host_permissions) ? mf.optional_host_permissions : [];
  const comAviso = [];
  for (const p of perms) {
    if (p.includes('://') || p === '<all_urls>') {
      erro(`permissão de site "${p}" em "permissions": no MV3 vai em "host_permissions"`);
      continue;
    }
    if (AVISOS_DE_PERMISSAO[p]) comAviso.push(`${p} → "${AVISOS_DE_PERMISSAO[p]}"`);
    else if (!SEM_AVISO.has(p)) aviso(`permissão "${p}": não está na tabela desta verificação; confira o aviso dela na documentação`);
  }
  if (opcoes.permitidas) {
    const esperadas = new Set(opcoes.permitidas);
    for (const p of perms) if (!esperadas.has(p)) erro(`permissão "${p}" não está na lista --permitidas`);
    for (const p of esperadas) if (!perms.includes(p)) aviso(`permissão esperada "${p}" não está no manifesto`);
  }
  if (perms.length) ok(`permissões: ${perms.join(', ')}`);
  if (comAviso.length) aviso(`permissões que mostram aviso na instalação: ${comAviso.join('; ')}`);
  for (const p of opc) {
    if (NAO_PODEM_SER_OPCIONAIS.has(p)) erro(`"${p}" não pode ser opcional (o Chrome recusa em optional_permissions)`);
    if (perms.includes(p)) aviso(`"${p}" está em permissions e em optional_permissions`);
  }
  const conferirHosts = (lista, campo) => {
    for (const h of lista) {
      if (!padraoValido(h)) erro(`${campo}: padrão inválido "${h}" (ex.: https://exemplo.com/*)`);
      if (AMPLAS.has(h)) {
        if (campo === 'host_permissions') aviso(`${campo} tem "${h}": a instalação mostra o aviso de ${AVISO_AMPLO}; prefira activeTab ou optional_host_permissions`);
        else info(`${campo} tem "${h}" (pedido só quando preciso: ok)`);
      }
    }
  };
  conferirHosts(hosts, 'host_permissions');
  conferirHosts(hostsOpc, 'optional_host_permissions');
  if (!hosts.length) ok('nenhum acesso a sites na instalação (host_permissions vazio)');

  // ---------------------------------------------------------------- service worker
  const bg = mf.background;
  let swArquivo = null;
  if (bg) {
    if (bg.scripts || bg.page || bg.persistent !== undefined) erro('background.scripts/page/persistent são do MV2; no MV3 use background.service_worker');
    if (bg.service_worker) {
      if (!existe(bg.service_worker)) erro(`background.service_worker "${bg.service_worker}" não existe`);
      else {
        swArquivo = bg.service_worker;
        const codigo = fs.readFileSync(path.join(raiz, bg.service_worker), 'utf8');
        const modulo = bg.type === 'module';
        if (!modulo && /^\s*(import\s+[\w{*'"]|export\s)/m.test(codigo)) erro('service worker usa import/export mas não tem "type": "module" em background');
        if (modulo && /\bimportScripts\s*\(/.test(codigo)) erro('service worker com "type": "module" não pode usar importScripts()');
        if (/\blocalStorage\b/.test(codigo)) aviso('service worker cita localStorage, que não existe lá: use chrome.storage');
        if (/\bXMLHttpRequest\b/.test(codigo)) aviso('service worker cita XMLHttpRequest, que não existe lá: use fetch');
        // DOM no service worker não existe. Exceção legítima: funções injetadas na página
        // com chrome.scripting.executeScript({ func }) rodam na página, não no worker.
        const injetado = trechosInjetados(codigo);
        const dom = [...codigo.matchAll(/\b(document|window)\.(createElement|body|querySelector|getElementById|addEventListener|title|location)\b/g)].filter(
          (m) => !injetado.some(([a, b]) => m.index >= a && m.index < b),
        );
        if (dom.length) aviso(`service worker usa DOM (document/window), que não existe lá (linha ${dom.slice(0, 5).map((m) => codigo.slice(0, m.index).split('\n').length).join(', ')}): use um documento offscreen ou a página da extensão`);
        ok(`service worker: ${bg.service_worker}${modulo ? ' (módulo)' : ''}`);
      }
    }
  }

  // ---------------------------------------------------------------- páginas citadas
  const paginas = [];
  const citar = (rel, campo) => {
    if (!rel) return;
    if (!existe(rel)) erro(`${campo} aponta para "${rel}", que não existe`);
    else paginas.push(rel);
  };
  citar(mf.action && mf.action.default_popup, 'action.default_popup');
  citar(mf.options_page, 'options_page');
  citar(mf.options_ui && mf.options_ui.page, 'options_ui.page');
  citar(mf.side_panel && mf.side_panel.default_path, 'side_panel.default_path');
  citar(mf.devtools_page, 'devtools_page');
  for (const [k, v] of Object.entries(mf.chrome_url_overrides || {})) citar(v, `chrome_url_overrides.${k}`);
  for (const p of (mf.sandbox && mf.sandbox.pages) || []) citar(p, 'sandbox.pages');
  if (mf.side_panel && !perms.includes('sidePanel')) erro('"side_panel" no manifesto exige a permissão "sidePanel"');

  // ---------------------------------------------------------------- content scripts
  for (const [i, cs] of (mf.content_scripts || []).entries()) {
    for (const f of [...(cs.js || []), ...(cs.css || [])]) if (!existe(f)) erro(`content_scripts[${i}]: "${f}" não existe`);
    for (const m of cs.matches || []) {
      if (!padraoValido(m)) erro(`content_scripts[${i}].matches: padrão inválido "${m}"`);
      if (AMPLAS.has(m)) aviso(`content_scripts[${i}] roda em todos os sites ("${m}"): a instalação mostra o aviso de ${AVISO_AMPLO}; prefira injetar com scripting + activeTab`);
    }
    if (cs.world === 'MAIN') info(`content_scripts[${i}] roda no mundo MAIN (sem chrome.*): valide toda mensagem trocada com a página`);
  }

  // ---------------------------------------------------------------- recursos acessíveis
  const war = mf.web_accessible_resources;
  if (war) {
    if (!Array.isArray(war) || war.some((w) => typeof w === 'string')) erro('web_accessible_resources no formato do MV2; no MV3 é uma lista de { resources, matches }');
    else {
      for (const [i, w] of war.entries()) {
        for (const res of w.resources || []) {
          const re = globParaRegex(res.replace(/^\//, ''));
          if (!arquivos.some((f) => re.test(f))) aviso(`web_accessible_resources[${i}]: nenhum arquivo bate com "${res}"`);
        }
        for (const m of w.matches || []) if (AMPLAS.has(m)) aviso(`web_accessible_resources[${i}] exposto a todos os sites ("${m}"): qualquer página consegue detectar a extensão; restrinja se der`);
      }
    }
  }

  // ---------------------------------------------------------------- CSP
  const csp = mf.content_security_policy;
  if (typeof csp === 'string') erro('content_security_policy em texto é do MV2; no MV3 é um objeto { extension_pages, sandbox }');
  else if (csp && csp.extension_pages) {
    const ep = csp.extension_pages;
    if (/unsafe-eval/.test(ep)) erro("CSP de extension_pages com 'unsafe-eval': proibido no MV3");
    if (/script-src[^;]*(https?:|\*)/.test(ep)) erro('CSP permite script remoto: o MV3 só aceita script empacotado');
  }

  // ---------------------------------------------------------------- arquivos
  let total = 0;
  for (const rel of arquivos) {
    if (rel.endsWith('/')) continue;
    total += fs.statSync(path.join(raiz, rel)).size;
    if (CHAVE_PRIVADA.test(rel)) erro(`"${rel}" parece chave privada (.pem): nunca envie no pacote`);
    for (const [re, motivo] of LIXO) if (re.test(rel)) aviso(`"${rel}": ${motivo}; tire do pacote`);
    if (/\.map$/i.test(rel)) info(`"${rel}": mapa de código (mostra o código-fonte; ok se for de propósito)`);
  }
  for (const dir of arquivos.filter((f) => f.endsWith('/'))) for (const [re, motivo] of LIXO) if (re.test(dir.slice(0, -1))) aviso(`"${dir}": ${motivo}; tire do pacote`);
  info(`${arquivos.filter((f) => !f.endsWith('/')).length} arquivos, ${(total / 1024).toFixed(0)} KB descompactados`);

  // ---------------------------------------------------------------- código
  const nivelDinamico = opcoes.codigoDinamicoAviso ? aviso : erro;
  for (const rel of arquivos) {
    if (rel.endsWith('/') || !TEXTO.test(rel) || /(^|\/)_locales\//.test(rel)) continue;
    const abs = path.join(raiz, rel);
    if (fs.statSync(abs).size > 15 * 1024 * 1024) continue;
    const txt = fs.readFileSync(abs, 'utf8');
    if (CODIGO.test(rel)) {
      const regras = [
        [/\beval\s*\(/, 'eval(', nivelDinamico],
        [/\bnew\s+Function\s*\(/, 'new Function(', nivelDinamico],
        [/\bset(?:Timeout|Interval)\s*\(\s*['"`]/, 'setTimeout/setInterval com texto', erro],
        [/\bimport\s*\(\s*['"`]https?:\/\//, 'import() de endereço remoto', erro],
        [/\bimportScripts\s*\(\s*['"`]https?:\/\//, 'importScripts() remoto', erro],
        [/\bchrome\.(browserAction|pageAction)\b/, 'chrome.browserAction/pageAction (MV2; use chrome.action)', erro],
        [/\bchrome\.tabs\.(executeScript|insertCSS|removeCSS)\b/, 'chrome.tabs.executeScript/insertCSS (MV2; use chrome.scripting)', erro],
        [/\bchrome\.extension\.(getURL|sendRequest|onRequest|getBackgroundPage|getExtensionTabs)\b/, 'chrome.extension.* do MV2 (use chrome.runtime)', erro],
        [/\bchrome\.runtime\.getBackgroundPage\b/, 'chrome.runtime.getBackgroundPage (não funciona com service worker)', aviso],
        [/\bchrome\.webRequest\.onBeforeRequest\.addListener\([^)]*['"]blocking['"]/, 'webRequest bloqueante (só para extensões instaladas por política no MV3)', erro],
      ];
      for (const [re, nome, nivel] of regras) {
        const l = linhasCom(txt, re);
        if (l.length) nivel(`${rel}: ${nome} (linha ${l.join(', ')})`);
      }
    }
    if (PAGINA.test(rel)) {
      for (const m of txt.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        const attrs = m[1];
        const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs);
        const linha = txt.slice(0, m.index).split('\n').length;
        if (src) {
          if (/^(https?:)?\/\//i.test(src[1])) erro(`${rel}: script remoto "${src[1]}" (linha ${linha}); o MV3 só aceita script empacotado`);
          else if (!existe(path.posix.join(path.posix.dirname(rel), src[1]).replace(/^\.\//, '')) && !existe(src[1])) erro(`${rel}: script "${src[1]}" não existe (linha ${linha})`);
        } else if (m[2].trim() && !/type\s*=\s*["'](application\/(ld\+)?json|text\/template|importmap)["']/i.test(attrs)) {
          erro(`${rel}: script inline (linha ${linha}); a CSP do MV3 bloqueia: mova para um .js`);
        }
      }
      const ev = linhasCom(txt, EVENTOS_INLINE);
      if (ev.length) erro(`${rel}: handler inline (onclick= etc.) bloqueado pela CSP do MV3 (linha ${ev.join(', ')}): use addEventListener`);
      const js = linhasCom(txt, /\bhref\s*=\s*["']\s*javascript:/i);
      if (js.length) erro(`${rel}: link javascript: bloqueado pela CSP (linha ${js.join(', ')})`);
      const remoto = linhasCom(txt, /<link\b[^>]*\bhref\s*=\s*["'](https?:)?\/\/[^"']+/i);
      if (remoto.length) aviso(`${rel}: recurso remoto em <link> (linha ${remoto.join(', ')}): empacote (fontes, CSS) para funcionar offline e não vazar acesso`);
    }
  }
  if (swArquivo && !r.erros.some((e) => e.startsWith(swArquivo))) ok('sem APIs do MV2 nem código remoto no service worker');
  return r;
}

function imprimir(r) {
  for (const m of r.ok) console.log(`OK     ${m}`);
  for (const m of r.infos) console.log(`INFO   ${m}`);
  for (const m of r.avisos) console.log(`AVISO  ${m}`);
  for (const m of r.erros) console.log(`ERRO   ${m}`);
  console.log(`\n${r.erros.length} erro(s), ${r.avisos.length} aviso(s).${r.erros.length ? ' Corrija os erros antes de empacotar.' : ''}`);
}

/**
 * Confere o .zip pronto: estrutura (manifest.json na raiz, nomes seguros, CRC) e depois
 * o conteúdo extraído numa pasta temporária, com as mesmas regras de verificar().
 */
export function verificarZip(arquivo, opcoes = {}) {
  const r0 = { erros: [], avisos: [], infos: [], ok: [] };
  let entradas;
  try {
    entradas = lerZip(fs.readFileSync(arquivo));
  } catch (e) {
    r0.erros.push(`.zip ilegível: ${e.message}`);
    return r0;
  }
  const nomes = entradas.filter((e) => !e.pasta).map((e) => e.nome);
  if (!nomes.includes('manifest.json')) {
    const dentro = nomes.find((n) => n.endsWith('/manifest.json'));
    r0.erros.push(dentro ? `manifest.json está em "${dentro}", não na raiz: zipe o CONTEÚDO da pasta, não a pasta` : '.zip sem manifest.json');
    return r0;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verificar-zip-'));
  try {
    for (const e of entradas) {
      if (e.nome.startsWith('/') || e.nome.split('/').includes('..') || /^[A-Za-z]:/.test(e.nome)) {
        r0.erros.push(`nome perigoso no .zip: ${e.nome}`);
        continue;
      }
      const destino = path.join(tmp, e.nome);
      if (e.pasta) fs.mkdirSync(destino, { recursive: true });
      else {
        fs.mkdirSync(path.dirname(destino), { recursive: true });
        fs.writeFileSync(destino, e.dados);
      }
    }
    const r = verificar(tmp, opcoes);
    r.ok.unshift(`.zip íntegro: ${nomes.length} arquivos, manifest.json na raiz`);
    r.erros.unshift(...r0.erros);
    return r;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// rodando como comando (e não importado)? Compara os caminhos reais: com a skill instalada
// por link simbólico, process.argv[1] é o link e import.meta.url é o destino.
const direto = (() => {
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (direto) {
  const args = process.argv.slice(2);
  const comValor = new Set(['--permitidas', '--zip']);
  const valor = (nome) => {
    const i = args.indexOf(nome);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const pasta = args.find((a, i) => !a.startsWith('--') && !comValor.has(args[i - 1]));
  const zip = valor('--zip');
  if (!pasta && !zip) {
    console.error('uso: node verificar-extensao.mjs <pasta> | --zip <arquivo.zip>  [--permitidas a,b] [--codigo-dinamico-aviso] [--json]');
    process.exit(2);
  }
  const permitidas = valor('--permitidas');
  const opcoes = {
    permitidas: permitidas ? permitidas.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
    codigoDinamicoAviso: args.includes('--codigo-dinamico-aviso'),
  };
  const r = zip ? verificarZip(zip, opcoes) : verificar(pasta, opcoes);
  if (args.includes('--json')) console.log(JSON.stringify(r, null, 2));
  else imprimir(r);
  process.exit(r.erros.length ? 1 : 0);
}
