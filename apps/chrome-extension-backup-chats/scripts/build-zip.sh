#!/bin/sh
# Gera o pacote para a Chrome Web Store: faz o build (dist/) e compacta em
# pacote/backup-chats-<versão>.zip. Rodar na pasta da extensão: sh scripts/build-zip.sh
# (precisa de Node 20+ e das dependências instaladas com "npm ci").
set -eu
cd "$(dirname "$0")/.."

npm run build >/dev/null

VERSION=$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' dist/manifest.json | head -n 1)
[ -n "$VERSION" ] || { echo "Versão não encontrada no manifest.json" >&2; exit 1; }

# Proteções antes de empacotar
if grep -q '"key"' dist/manifest.json; then
  echo "manifest.json tem o campo key: a Web Store recusa itens novos com ele." >&2
  exit 1
fi
if grep -q '<all_urls>' dist/manifest.json; then
  echo "manifest.json pede <all_urls>: só web.whatsapp.com é permitido." >&2
  exit 1
fi
HOSTS=$(sed -n '/"host_permissions"/,/]/p' dist/manifest.json | grep -o 'https://[^"]*' | sort -u)
if [ "$HOSTS" != "https://web.whatsapp.com/*" ]; then
  echo "host_permissions inesperadas: $HOSTS" >&2
  exit 1
fi
# Nada de código remoto: nenhum script ou import vindo de http(s)
if grep -E -l '<script[^>]+src="https?:|import\(\s*["'"'"']https?:' dist/*.js dist/assets/*.js dist/*/*.html 2>/dev/null; then
  echo "Encontrado carregamento de script remoto." >&2
  exit 1
fi
for f in manifest.json background.js content.js bridge.js sidepanel/sidepanel.html offscreen/offscreen.html \
         assets/sidepanel.js assets/offscreen.js fonts/sora.woff2 fonts/inter.woff2 fonts/OFL-Sora.txt fonts/OFL-Inter.txt \
         licenses/README.txt icons/icon-16.png icons/icon-32.png icons/icon-48.png icons/icon-128.png \
         _locales/en/messages.json _locales/pt_BR/messages.json; do
  [ -f "dist/$f" ] || { echo "Arquivo ausente: dist/$f" >&2; exit 1; }
done

mkdir -p pacote
OUT="$(pwd)/pacote/backup-chats-$VERSION.zip"
rm -f "$OUT"
(cd dist && zip -q -r -X "$OUT" . -x '*.DS_Store' -x '*/.*')
echo "Pacote: pacote/backup-chats-$VERSION.zip"
unzip -l "$OUT"
