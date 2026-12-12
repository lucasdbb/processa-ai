// Build da extensão com Vite (dist/ pronto para "Carregar sem compactação").
//   1. páginas (painel lateral, offscreen) + service worker, em módulos ES;
//   2. content script num arquivo único (IIFE): content scripts não carregam módulos;
//   3. ponte com os dados internos do WhatsApp Web (IIFE, roda no mundo MAIN da página).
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
        sidepanel: resolve(src, 'sidepanel/sidepanel.html'),
        offscreen: resolve(src, 'offscreen/offscreen.html'),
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
      entry: resolve(src, 'content/index.ts'),
      name: 'BackupChatsContent',
      formats: ['iife'],
      fileName: () => 'content.js',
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
      entry: resolve(src, 'page/bridge.ts'),
      name: 'BackupChatsBridge',
      formats: ['iife'],
      fileName: () => 'bridge.js',
    },
  },
});

console.log('build pronto em', out);
