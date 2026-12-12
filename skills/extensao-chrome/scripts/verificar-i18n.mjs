#!/usr/bin/env node
// verificar-i18n.mjs — confere os textos (chrome.i18n) contra o código-fonte, sem
// dependências.
//
// Uso:
//   node verificar-i18n.mjs --locales <pasta _locales> --codigo <pasta src> [opções]
//
// Opções:
//   --padrao pt_BR          idioma padrão (se não der, lê default_locale do manifest.json
//                           que estiver ao lado da pasta _locales)
//   --dinamicas a_,b_       prefixos de chaves montadas na hora (ex.: t('fail_' + motivo)):
//                           chaves com esses prefixos contam como usadas
//   --chamadas t,tn,msg     nomes das funções de tradução do projeto (padrão: t,tn,msg,i18n)
//   --sufixos One,Many      sufixos de plural: "xOne" conta como usada se "x" for usada
//
// Chaves montadas na hora que o script reconhece sozinho: t(`estado_${k}_titulo`)
// (prefixo e sufixo) e t('falha_' + motivo) (prefixo). Linhas de comentário são ignoradas.
//
// Confere:
//   - ERRO: chave usada no código que falta no idioma padrão;
//   - ERRO: nomes que só diferem em maiúsculas (o Chrome não diferencia: um apaga o outro);
//   - ERRO: nome inválido; mensagem sem "message"; $marcador$ sem "placeholders";
//   - ERRO: a mesma chave com marcadores diferentes entre idiomas ($1 num, $2 noutro);
//   - AVISO: chave do padrão que falta noutro idioma (o Chrome mostra a do padrão);
//   - AVISO: chave que sobra num idioma e não existe no padrão;
//   - AVISO: chave que ninguém usa (chaves montadas na hora: use --dinamicas);
//   - INFO: textos idênticos entre idiomas (podem estar sem tradução).
// Código de saída 1 se houver erro.

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const valor = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const dirLocales = valor('--locales');
const dirCodigo = valor('--codigo');
if (!dirLocales || !dirCodigo) {
  console.error('uso: node verificar-i18n.mjs --locales <pasta _locales> --codigo <pasta src> [--padrao pt_BR] [--dinamicas a_,b_] [--chamadas t,tn] [--sufixos One]');
  process.exit(2);
}
const dinamicas = (valor('--dinamicas') || '').split(',').map((s) => s.trim()).filter(Boolean);
const chamadas = (valor('--chamadas') || 't,tn,msg,i18n').split(',').map((s) => s.trim()).filter(Boolean);
const sufixos = (valor('--sufixos') || '').split(',').map((s) => s.trim()).filter(Boolean);

const erros = [];
const avisos = [];
const infos = [];

// ------------------------------------------------------------------ idiomas
const locales = {};
for (const loc of fs.readdirSync(dirLocales)) {
  const arq = path.join(dirLocales, loc, 'messages.json');
  if (!fs.existsSync(arq)) continue;
  const bruto = fs.readFileSync(arq, 'utf8').replace(/^\uFEFF/, '');
  let dados;
  try {
    dados = JSON.parse(bruto);
  } catch (e) {
    erros.push(`${loc}: messages.json não é JSON válido (${e.message})`);
    continue;
  }
  const porNome = new Map();
  for (const m of bruto.matchAll(/^\s{0,4}"([^"\\]+)"\s*:\s*\{/gm)) {
    if (m[1] === 'placeholders') continue;
    const k = m[1].toLowerCase();
    porNome.set(k, [...(porNome.get(k) || []), m[1]]);
  }
  for (const nomes of porNome.values()) {
    if (nomes.length < 2) continue;
    if (new Set(nomes).size === 1) erros.push(`${loc}: "${nomes[0]}" aparece ${nomes.length} vezes (vale só a última)`);
    else erros.push(`${loc}: ${nomes.map((n) => `"${n}"`).join(' e ')} são o mesmo nome para o Chrome (não diferencia maiúsculas)`);
  }
  const mapa = new Map();
  for (const [nome, v] of Object.entries(dados)) {
    if (!/^[A-Za-z0-9_@]+$/.test(nome) || nome.startsWith('@@')) erros.push(`${loc}: nome inválido "${nome}"`);
    if (!v || typeof v.message !== 'string') {
      erros.push(`${loc}: "${nome}" sem "message"`);
      continue;
    }
    const ph = new Set(Object.keys(v.placeholders || {}).map((p) => p.toLowerCase()));
    const usados = [...v.message.matchAll(/\$([A-Za-z0-9_@]+)\$/g)].map((m) => m[1].toLowerCase());
    for (const u of usados) if (!ph.has(u)) erros.push(`${loc}: "${nome}" usa $${u}$ sem declarar em "placeholders"`);
    // marcadores efetivos: $1..$9 no content dos placeholders e direto na mensagem
    const efetivos = new Set();
    for (const p of Object.values(v.placeholders || {})) for (const m of String(p.content || '').matchAll(/\$(\d)/g)) efetivos.add(m[1]);
    for (const m of v.message.replace(/\$\$/g, '').matchAll(/\$(\d)(?!\d)/g)) efetivos.add(m[1]);
    mapa.set(nome.toLowerCase(), { nome, msg: v.message, marcadores: [...efetivos].sort().join(',') });
  }
  locales[loc] = mapa;
}
let padrao = valor('--padrao');
if (!padrao) {
  for (const cand of [path.join(dirLocales, '..', 'manifest.json'), path.join(dirLocales, '..', '..', 'manifest.json')]) {
    if (fs.existsSync(cand)) {
      padrao = JSON.parse(fs.readFileSync(cand, 'utf8').replace(/^\uFEFF/, '')).default_locale;
      if (padrao) break;
    }
  }
}
if (!padrao || !locales[padrao]) {
  console.error(`idioma padrão não encontrado (${padrao || 'nenhum'}): use --padrao`);
  process.exit(2);
}
const base = locales[padrao];
for (const [loc, mapa] of Object.entries(locales)) {
  if (loc === padrao) continue;
  const faltam = [...base.keys()].filter((k) => !mapa.has(k));
  const sobram = [...mapa.keys()].filter((k) => !base.has(k));
  if (faltam.length) avisos.push(`${loc}: faltam ${faltam.length} mensagens do padrão (${faltam.slice(0, 8).map((k) => base.get(k).nome).join(', ')}${faltam.length > 8 ? '…' : ''})`);
  if (sobram.length) avisos.push(`${loc}: ${sobram.length} mensagens que não existem no padrão (${sobram.slice(0, 8).map((k) => mapa.get(k).nome).join(', ')})`);
  const iguais = [];
  for (const [k, v] of mapa) {
    const b = base.get(k);
    if (!b) continue;
    if (b.marcadores !== v.marcadores) erros.push(`"${b.nome}": marcadores diferentes entre ${padrao} (${b.marcadores || 'nenhum'}) e ${loc} (${v.marcadores || 'nenhum'})`);
    if (b.msg === v.msg && /[A-Za-zÀ-ú]{3,}\s+[A-Za-zÀ-ú]{3,}/.test(b.msg)) iguais.push(b.nome);
  }
  if (iguais.length) infos.push(`${loc}: ${iguais.length} textos iguais aos de ${padrao} (sem tradução?): ${iguais.slice(0, 8).join(', ')}${iguais.length > 8 ? '…' : ''}`);
}

// ------------------------------------------------------------------ código
const extensoes = /\.(m?[jt]sx?|cjs|cts|mts|html?|json|vue|svelte)$/i;
const arquivos = [];
const andar = (dir) => {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (d.name === 'node_modules' || d.name.startsWith('.') || d.name === '_locales') continue;
    const abs = path.join(dir, d.name);
    if (d.isDirectory()) andar(abs);
    else if (extensoes.test(d.name)) arquivos.push(abs);
  }
};
andar(dirCodigo);
const usadas = new Map(); // chave minúscula -> primeiro lugar de uso
const nomesFn = chamadas.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
const padroes = [
  /chrome\.i18n\.getMessage\(\s*(['"`])([A-Za-z0-9_@]+)\1/g,
  new RegExp(`(?<![\\w.$])(?:${nomesFn})\\(\\s*(['"\`])([A-Za-z0-9_@]+)\\1`, 'g'),
  /\bdata-i18n(?:-[a-z-]+)?\s*=\s*(["'])([A-Za-z0-9_@]+)\1/g,
  /__MSG_()([A-Za-z0-9_@]+)__/g,
];
// trecho em comentário (linha começando com //, * ou /*, ou depois de " //" na linha)?
const emComentario = (txt, i) => {
  const ini = txt.lastIndexOf('\n', i - 1) + 1;
  const antes = txt.slice(ini, i);
  return /^\s*(\/\/|\*|\/\*)/.test(antes) || /(^|\s)\/\//.test(antes);
};
const lugar = (arq, txt, i) => `${path.relative(process.cwd(), arq)}:${txt.slice(0, i).split('\n').length}`;
const montadas = []; // [prefixo, sufixo] de chaves montadas na hora
const soltas = new Set(); // strings que podem ser chave (ex.: t(x ? 'a' : 'b')): só marcam como usadas
const fnOuGetMessage = `chrome\\.i18n\\.getMessage|(?<![\\w.$])(?:${nomesFn})`;
const reTemplate = new RegExp(`(?:${fnOuGetMessage})\\(\\s*\`([A-Za-z0-9_@]*)\\$\\{[^}]*\\}([A-Za-z0-9_@]*)\``, 'g');
const reConcat = new RegExp(`(?:${fnOuGetMessage})\\(\\s*(['"])([A-Za-z0-9_@]+)\\1\\s*\\+`, 'g');
// data-i18n-attr="aria-label:chave;title:outra"
const reAtributos = /\bdata-i18n-[a-z-]+\s*=\s*(["'])([^"']*:[^"']*)\1/g;
for (const arq of arquivos) {
  const txt = fs.readFileSync(arq, 'utf8');
  for (const re of padroes) {
    for (const m of txt.matchAll(re)) {
      if (emComentario(txt, m.index)) continue;
      // t('prefixo_' + x): é um prefixo, não uma chave inteira
      if (/^\s*\+/.test(txt.slice(m.index + m[0].length))) continue;
      const k = m[2].toLowerCase();
      if (!usadas.has(k)) usadas.set(k, lugar(arq, txt, m.index));
    }
  }
  for (const m of txt.matchAll(reTemplate)) if (!emComentario(txt, m.index)) montadas.push([m[1].toLowerCase(), m[2].toLowerCase()]);
  for (const m of txt.matchAll(reConcat)) if (!emComentario(txt, m.index)) montadas.push([m[2].toLowerCase(), '']);
  for (const m of txt.matchAll(reAtributos)) {
    if (emComentario(txt, m.index)) continue;
    for (const par of m[2].split(';')) {
      const k = par.split(':')[1];
      if (k && /^[A-Za-z0-9_@]+$/.test(k.trim()) && !usadas.has(k.trim().toLowerCase())) usadas.set(k.trim().toLowerCase(), lugar(arq, txt, m.index));
    }
  }
  // qualquer texto entre aspas igual a uma chave (ex.: plural(n, 'xOne', 'xMany'),
  // t(cond ? 'a' : 'b')) conta como uso; só serve para não acusar "sem uso"
  for (const q of txt.matchAll(/(['"`])([A-Za-z0-9_@]+)\1/g)) if (!emComentario(txt, q.index)) soltas.add(q[2].toLowerCase());
}
// o manifest.json ao lado de _locales também usa mensagens (__MSG_...__)
for (const cand of [path.join(dirLocales, '..', 'manifest.json')]) {
  if (!fs.existsSync(cand)) continue;
  for (const m of fs.readFileSync(cand, 'utf8').matchAll(/__MSG_([A-Za-z0-9_@]+)__/g)) if (!usadas.has(m[1].toLowerCase())) usadas.set(m[1].toLowerCase(), 'manifest.json');
}
for (const [k, onde] of usadas) {
  if (k.startsWith('@@')) continue; // mensagens predefinidas do Chrome
  if (!base.has(k)) erros.push(`chave usada e inexistente em ${padrao}: "${k}" (${onde})`);
}
const usada = (nome) => {
  const k = nome.toLowerCase();
  if (usadas.has(k) || soltas.has(k)) return true;
  if (dinamicas.some((p) => nome.startsWith(p))) return true;
  if (montadas.some(([pre, suf]) => k.startsWith(pre) && k.endsWith(suf) && k.length > pre.length + suf.length)) return true;
  return sufixos.some((sf) => nome.endsWith(sf) && usada(nome.slice(0, -sf.length)));
};
const sobrando = [...base.values()].filter((v) => !usada(v.nome));
if (sobrando.length) avisos.push(`${sobrando.length} mensagens sem uso encontrado no código (confira se são montadas na hora e use --dinamicas): ${sobrando.slice(0, 12).map((v) => v.nome).join(', ')}${sobrando.length > 12 ? '…' : ''}`);

console.log(`idiomas: ${Object.keys(locales).join(', ')} (padrão ${padrao}); ${base.size} mensagens; ${usadas.size} chaves usadas em ${arquivos.length} arquivos`);
for (const m of infos) console.log(`INFO   ${m}`);
for (const m of avisos) console.log(`AVISO  ${m}`);
for (const m of erros) console.log(`ERRO   ${m}`);
console.log(`\n${erros.length} erro(s), ${avisos.length} aviso(s).`);
process.exit(erros.length ? 1 : 0);
