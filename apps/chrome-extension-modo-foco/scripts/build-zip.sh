#!/bin/sh
# Gera dist/modo-foco-<versão>.zip, o pacote para enviar à Chrome Web Store.
# Leva só o que a extensão usa: manifest.json, _locales, icons e src.
# Rodar na pasta da extensão: sh scripts/build-zip.sh
set -eu
cd "$(dirname "$0")/.."

VERSION=$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' manifest.json | head -n 1)
[ -n "$VERSION" ] || { echo "Versão não encontrada no manifest.json" >&2; exit 1; }

# Proteções: nada de permissão de host fixa (a dos testes) nem chave de desenvolvimento
if grep -q '"host_permissions"' manifest.json; then
  echo "manifest.json tem host_permissions: remova antes de publicar (só a cópia de teste usa)." >&2
  exit 1
fi
if grep -q '"key"' manifest.json; then
  echo "manifest.json tem o campo key: a Web Store recusa itens novos com ele." >&2
  exit 1
fi
for f in fonts/sora.woff2 fonts/inter.woff2 fonts/OFL-Sora.txt fonts/OFL-Inter.txt icons/icon-16.png icons/icon-32.png icons/icon-48.png icons/icon-128.png \
         _locales/en/messages.json _locales/pt_BR/messages.json src/background.js src/blocked.html src/popup.html; do
  [ -f "$f" ] || { echo "Arquivo ausente: $f" >&2; exit 1; }
done

mkdir -p dist
OUT="dist/modo-foco-$VERSION.zip"
rm -f "$OUT"
zip -q -r -X "$OUT" manifest.json _locales icons fonts src -x '*.DS_Store' -x '*/.*'
echo "Pacote: $OUT"
unzip -l "$OUT"
