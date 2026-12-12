#!/usr/bin/env node
// contraste.mjs — confere o contraste de cores pelo WCAG 2.x, sem dependências.
//
// Uso:
//   node contraste.mjs "#1f2937" "#ffffff"          um par: cor do texto e cor do fundo
//   node contraste.mjs pares.json                    vários pares (ver formato abaixo)
//
// pares.json: [{ "texto": "#fff", "fundo": "#4f46e5", "uso": "botão primário" },
//              { "texto": "#9ca3af", "fundo": "#111827", "uso": "título grande", "tipo": "grande" },
//              { "texto": "#6366f1", "fundo": "#0b1020", "uso": "borda do campo", "tipo": "ui" }]
//
// tipo: "normal" (padrão) pede 4,5:1. "grande" (texto ≥ 24 px, ou ≥ 18,66 px em negrito)
// e "ui" (bordas de campos, ícones e foco: WCAG 1.4.11) pedem 3:1.
// Cores: #rgb, #rrggbb, #rrggbbaa, rgb()/rgba(). Uma cor de texto com transparência é
// misturada com o fundo antes da conta. O fundo precisa ser opaco.
// Código de saída 1 se algum par ficar abaixo do mínimo.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export function lerCor(txt) {
  const s = String(txt).trim().toLowerCase();
  let m = /^#([0-9a-f]{3,4})$/.exec(s);
  if (m) {
    const [r, g, b, a = 'f'] = m[1].split('');
    return [r, g, b].map((c) => parseInt(c + c, 16)).concat(parseInt(a + a, 16) / 255);
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m) {
    const v = m[1];
    return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)).concat(m[2] ? parseInt(m[2], 16) / 255 : 1);
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [Number(m[1]), Number(m[2]), Number(m[3]), a];
  }
  throw new Error(`cor não reconhecida: ${txt}`);
}

function luminancia([r, g, b]) {
  const canal = (v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
}

export function razao(texto, fundo) {
  const f = lerCor(fundo);
  if (f[3] < 1) throw new Error(`o fundo precisa ser opaco: ${fundo}`);
  const t = lerCor(texto);
  const mistura = t.slice(0, 3).map((c, i) => c * t[3] + f[i] * (1 - t[3]));
  const [a, b] = [luminancia(mistura), luminancia(f)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

const MINIMO = { normal: 4.5, grande: 3, ui: 3 };

export function conferir(pares) {
  return pares.map((p) => {
    const tipo = p.tipo || 'normal';
    if (!MINIMO[tipo]) throw new Error(`tipo inválido "${tipo}" (use normal, grande ou ui)`);
    const r = razao(p.texto, p.fundo);
    return { ...p, tipo, razao: Math.round(r * 100) / 100, minimo: MINIMO[tipo], passa: r >= MINIMO[tipo] };
  });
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
  let pares;
  if (args.length === 1 && args[0].endsWith('.json')) pares = JSON.parse(fs.readFileSync(args[0], 'utf8'));
  else if (args.length >= 2) pares = [{ texto: args[0], fundo: args[1], tipo: args[2] || 'normal', uso: 'par informado' }];
  else {
    console.error('uso: node contraste.mjs "#texto" "#fundo" [normal|grande|ui]   ou   node contraste.mjs pares.json');
    process.exit(2);
  }
  const res = conferir(pares);
  for (const r of res) {
    console.log(`${r.passa ? 'passa ' : 'FALHA '} ${r.razao.toFixed(2)}:1 (mínimo ${r.minimo}:1, ${r.tipo})  ${r.texto} sobre ${r.fundo}${r.uso ? `  — ${r.uso}` : ''}`);
  }
  const falhas = res.filter((r) => !r.passa).length;
  console.log(`\n${res.length - falhas} de ${res.length} combinações passam`);
  process.exit(falhas ? 1 : 0);
}
