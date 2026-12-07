// Build da extensão com Vite (dist/ pronto para "Carregar sem compactação").
//   1. página da extensão (app.html) + service worker, em módulos ES;
//   2. content script da página capturada num arquivo único (IIFE): scripts injetados
//      com chrome.scripting.executeScript({ files }) não carregam módulos.
// Tudo é empacotado: nenhuma biblioteca vem de CDN em tempo de execução.
// Sem minificação: o código publicado fica legível para a revisão da Web Store.
import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const src = resolve(root, 'src');
const out = resolve(root, 'dist');

const common = {
  configFile: false,
  logLevel: 'warn',
  root: src,
  base: './',
};

await build({
  ...common,
  publicDir: resolve(root, 'public'),
  build: {
    outDir: out,
    emptyOutDir: true,
    target: 'chrome116',
    minify: false,
    modulePreload: false,
    sourcemap: false,
    rolldownOptions: {
      input: {
        app: resolve(src, 'app.html'),
        background: resolve(src, 'background/service-worker.ts'),
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name].js'),
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});

await build({
  ...common,
  publicDir: false,
  build: {
    outDir: out,
    emptyOutDir: false,
    target: 'chrome116',
    minify: false,
    sourcemap: false,
    lib: {
      entry: resolve(src, 'content/page.ts'),
      name: 'PrintInteiroPage',
      formats: ['iife'],
      fileName: () => 'content.js',
    },
  },
});

console.log('build pronto em', out);
