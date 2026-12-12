#!/bin/sh
# Gera o pacote para a Chrome Web Store: faz o build (dist/) e compacta em
# pacote/print-inteiro-<versão>.zip. Rodar na pasta da extensão: sh scripts/build-zip.sh
# (precisa de Node 20+, das dependências instaladas com "npm ci" e do comando zip).
set -eu
cd "$(dirname "$0")/.."

npm run build >/dev/null

M=dist/manifest.json
VERSION=$(node -e "process.stdout.write(require('./$M').version)")
[ -n "$VERSION" ] || { echo "Versão não encontrada no manifest.json" >&2; exit 1; }

# Proteções antes de empacotar (o manifesto publicado tem de ser exatamente este):
node - "$M" <<'EOF'
const m = require(require('path').resolve(process.argv[2]));
const fail = (msg) => { console.error(msg); process.exit(1); };
if ('key' in m) fail('manifest.json tem o campo key: a Web Store recusa itens novos com ele.');
if (m.manifest_version !== 3) fail('manifest_version tem de ser 3.');
const perms = [...(m.permissions || [])].sort().join(',');
if (perms !== 'activeTab,scripting,storage,unlimitedStorage') fail(`permissões inesperadas: ${perms}`);
if (m.host_permissions && m.host_permissions.length) fail(`host_permissions obrigatórias não são permitidas: ${m.host_permissions.join(' ')}`);
if (JSON.stringify(m.optional_host_permissions) !== JSON.stringify(['<all_urls>'])) fail(`optional_host_permissions inesperadas: ${JSON.stringify(m.optional_host_permissions)}`);
if (m.content_scripts) fail('content_scripts fixos não são esperados (a injeção é sob demanda).');
if (m.web_accessible_resources) fail('web_accessible_resources não são esperados.');
if (m.content_security_policy) fail('content_security_policy própria não é esperada (fica a padrão do MV3).');
console.log(`manifesto ok: versão ${m.version}`);
EOF

# Nada de código remoto: nenhum script, import ou eval vindo de fora
if grep -E -l '<script[^>]+src="https?:|import\(\s*["'"'"']https?:|importScripts\(\s*["'"'"']https?:' dist/*.js dist/assets/*.js dist/*.html 2>/dev/null; then
  echo "Encontrado carregamento de script remoto." >&2
  exit 1
fi
if grep -E -l '\beval\(|new Function\(' dist/*.js dist/assets/*.js 2>/dev/null; then
  echo "Encontrado eval ou new Function no pacote." >&2
  exit 1
fi
for f in manifest.json background.js content.js app.html assets/app.js assets/app.css \
         fonts/sora.woff2 fonts/inter.woff2 fonts/OFL-Sora.txt fonts/OFL-Inter.txt \
         licenses/README.txt licenses/fflate-0.8.3-LICENSE.txt \
         icons/icon-16.png icons/icon-32.png icons/icon-48.png icons/icon-128.png \
         _locales/en/messages.json _locales/pt_BR/messages.json; do
  [ -f "dist/$f" ] || { echo "Arquivo ausente: dist/$f" >&2; exit 1; }
done

mkdir -p pacote
OUT="$(pwd)/pacote/print-inteiro-$VERSION.zip"
rm -f "$OUT"
(cd dist && zip -q -r -X "$OUT" . -x '*.DS_Store' -x '*/.*')
echo "Pacote: pacote/print-inteiro-$VERSION.zip"
unzip -l "$OUT"
