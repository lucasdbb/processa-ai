#!/usr/bin/env node
// empacotar.mjs — gera o .zip para enviar à Chrome Web Store, sem dependências.
//
// Uso:
//   node empacotar.mjs <pasta> [--saida pacote/nome-1.0.0.zip] [--permitidas a,b,c]
//                      [--incluir-mapas] [--codigo-dinamico-aviso] [--sem-verificar]
//
// Passos:
//   1. roda o verificar-extensao.mjs na pasta e para se houver ERRO;
//   2. junta os arquivos, sem lixo (.DS_Store, .git, node_modules, .env, .pem, .zip, .crx)
//      e sem mapas de código (.map), a não ser com --incluir-mapas;
//   3. escreve o .zip com o manifest.json na RAIZ (erro comum: zipar a pasta em vez do
//      conteúdo dela), em ordem alfabética e com data fixa: o mesmo conteúdo gera o mesmo
//      arquivo;
//   4. relê o .zip conferindo CRC e tamanho de cada arquivo, e mostra o SHA-256.
//
// Saída padrão: <projeto>/pacote/<projeto>-<versão>.zip. Se a pasta se chamar dist/,
// build/ ou out/, <projeto> é a pasta acima dela.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { verificar } from './verificar-extensao.mjs';
import { escreverZip, lerZip } from './zip-mini.mjs';

const FORA = [
  /(^|\/)\.DS_Store$/, /(^|\/)Thumbs\.db$/i, /(^|\/)desktop\.ini$/i, /(^|\/)\.git(\/|$)/,
  /(^|\/)node_modules(\/|$)/, /(^|\/)\.env(\..*)?$/, /(^|\/)\.(vscode|idea)(\/|$)/,
  /\.pem$/i, /\.crx$/i, /\.zip$/i,
];

function arg(nome) {
  const i = process.argv.indexOf(nome);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const args = process.argv.slice(2);
const comValor = new Set(['--saida', '--permitidas']);
const pasta = args.find((a, i) => !a.startsWith('--') && !comValor.has(args[i - 1]));
if (!pasta) {
  console.error('uso: node empacotar.mjs <pasta> [--saida arquivo.zip] [--permitidas a,b] [--incluir-mapas] [--codigo-dinamico-aviso] [--sem-verificar]');
  process.exit(2);
}
const raiz = path.resolve(pasta);
const incluirMapas = args.includes('--incluir-mapas');

if (!args.includes('--sem-verificar')) {
  const permitidas = arg('--permitidas');
  const r = verificar(raiz, {
    permitidas: permitidas ? permitidas.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
    codigoDinamicoAviso: args.includes('--codigo-dinamico-aviso'),
  });
  for (const m of r.avisos) console.log(`AVISO  ${m}`);
  for (const m of r.erros) console.log(`ERRO   ${m}`);
  if (r.erros.length) {
    console.log(`\n${r.erros.length} erro(s): o pacote NÃO foi gerado.`);
    process.exit(1);
  }
}

const manifesto = JSON.parse(fs.readFileSync(path.join(raiz, 'manifest.json'), 'utf8').replace(/^﻿/, ''));
const base = path.basename(raiz);
const projeto = ['dist', 'build', 'out'].includes(base) ? path.dirname(raiz) : raiz;
const slug = path.basename(projeto).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'extensao';
const saida = path.resolve(arg('--saida') || path.join(projeto, 'pacote', `${slug}-${manifesto.version}.zip`));
if (saida.startsWith(raiz + path.sep)) {
  console.error('ERRO   o .zip não pode ser gravado dentro da pasta que está sendo empacotada');
  process.exit(1);
}

const arquivos = [];
const andar = (dir) => {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, d.name);
    const rel = path.relative(raiz, abs).split(path.sep).join('/');
    if (FORA.some((re) => re.test(rel))) continue;
    if (d.isDirectory()) andar(abs);
    else if (d.isFile()) {
      if (!incluirMapas && /\.map$/i.test(rel)) continue;
      arquivos.push(rel);
    }
  }
};
andar(raiz);
arquivos.sort((a, b) => (a === 'manifest.json' ? -1 : b === 'manifest.json' ? 1 : a < b ? -1 : a > b ? 1 : 0));

const zip = escreverZip(arquivos.map((nome) => ({ nome, dados: fs.readFileSync(path.join(raiz, nome)) })));
fs.mkdirSync(path.dirname(saida), { recursive: true });
fs.writeFileSync(saida, zip);

// relê do disco e confere tudo
const lido = lerZip(fs.readFileSync(saida));
const nomes = lido.filter((e) => !e.pasta).map((e) => e.nome);
if (!nomes.includes('manifest.json')) {
  console.error('ERRO   manifest.json não ficou na raiz do .zip');
  process.exit(1);
}
for (const e of lido) {
  if (e.pasta) continue;
  const original = fs.readFileSync(path.join(raiz, e.nome));
  if (!original.equals(e.dados)) {
    console.error(`ERRO   ${e.nome} saiu diferente no .zip`);
    process.exit(1);
  }
}
const sha = crypto.createHash('sha256').update(zip).digest('hex');
const totalBruto = lido.reduce((s, e) => s + (e.dados ? e.dados.length : 0), 0);
console.log(`\nPacote: ${saida}`);
console.log(`${nomes.length} arquivos, ${(zip.length / 1024).toFixed(0)} KB (${(totalBruto / 1024).toFixed(0)} KB descompactados), conferido arquivo por arquivo`);
console.log(`SHA-256: ${sha}`);
