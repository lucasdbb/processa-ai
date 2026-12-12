#!/usr/bin/env node
// gerar-icones.mjs — gera os ícones PNG da extensão a partir de um SVG, desenhando no
// Chromium do Playwright, com fundo transparente.
//
// Uso:
//   node gerar-icones.mjs <icone.svg> <pasta-de-saida> [opções]
//
// Opções:
//   --tamanhos 16,32,48,128  tamanhos gerados (padrão: 16,32,48,128)
//   --prefixo icon-          nome dos arquivos: <prefixo><tamanho>.png (padrão: icon-)
//   --pequeno icone-16.svg   outro SVG, mais simples, para 16 e 32 px (traço fino some)
//   --loja                   também gera loja-128.png para a ficha da Chrome Web Store:
//                            128×128 com o desenho em 96×96 e 16 px de margem transparente
//
// Precisa do Playwright (npm i -D playwright). Procura primeiro no projeto da pasta atual
// e depois no NODE_PATH. Usa o Chrome de CHROME_PATH, se definido; senão, o Chromium do
// Playwright.
// Confira sempre os PNG gerados a olho, no tamanho real (16 px é muito pequeno).

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { tamanhoPng } from './verificar-extensao.mjs';

function carregarPlaywright() {
  for (const base of [path.join(process.cwd(), 'noop.js'), import.meta.url]) {
    try {
      return createRequire(base)('playwright');
    } catch {
      // tenta o próximo lugar
    }
  }
  console.error('Playwright não encontrado: rode "npm i -D playwright" no projeto (ou defina NODE_PATH).');
  process.exit(2);
}

const args = process.argv.slice(2);
const valor = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const comValor = new Set(['--tamanhos', '--prefixo', '--pequeno']);
const posicionais = args.filter((a, i) => !a.startsWith('--') && !comValor.has(args[i - 1]));
if (posicionais.length < 2) {
  console.error('uso: node gerar-icones.mjs <icone.svg> <pasta-de-saida> [--tamanhos 16,32,48,128] [--prefixo icon-] [--pequeno icone-16.svg] [--loja]');
  process.exit(2);
}
const [svgPrincipal, saida] = posicionais;
const tamanhos = (valor('--tamanhos') || '16,32,48,128').split(',').map(Number).filter((n) => n > 0);
const prefixo = valor('--prefixo') ?? 'icon-';
const svgPequeno = valor('--pequeno');

const dataUrl = (arq) => `data:image/svg+xml;base64,${fs.readFileSync(arq).toString('base64')}`;
const principal = dataUrl(svgPrincipal);
const pequeno = svgPequeno ? dataUrl(svgPequeno) : principal;

const { chromium } = carregarPlaywright();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  fs.mkdirSync(saida, { recursive: true });
  const desenhar = async (src, tela, desenho, margem, arquivo) => {
    const page = await browser.newPage({ viewport: { width: tela, height: tela }, deviceScaleFactor: 1 });
    await page.setContent(
      `<!doctype html><html><body style="margin:0;background:transparent">` +
        `<img id="i" src="${src}" width="${desenho}" height="${desenho}" style="display:block;position:absolute;left:${margem}px;top:${margem}px"></body></html>`,
    );
    await page.evaluate(() => document.getElementById('i').decode());
    await page.screenshot({ path: arquivo, omitBackground: true, clip: { x: 0, y: 0, width: tela, height: tela } });
    await page.close();
    const dim = tamanhoPng(arquivo);
    if (!dim || dim.w !== tela || dim.h !== tela) throw new Error(`${arquivo} saiu com ${dim ? `${dim.w}×${dim.h}` : 'formato inválido'}`);
    console.log(`ok  ${arquivo} (${tela}×${tela})`);
  };
  for (const t of tamanhos) await desenhar(t <= 32 ? pequeno : principal, t, t, 0, path.join(saida, `${prefixo}${t}.png`));
  if (args.includes('--loja')) await desenhar(principal, 128, 96, 16, path.join(saida, 'loja-128.png'));
} finally {
  await browser.close();
}
