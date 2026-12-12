// Página de histórico (também é a página de opções da extensão).
// Título e endereço vêm das páginas visitadas: são dados de terceiros. Por isso entram
// só como texto (textContent), nunca como HTML, e o link só aceita http e https.

import { aplicarTextos, idioma, t } from './i18n.js';

const MAX_HISTORICO = 50;

aplicarTextos();
document.getElementById('legenda').textContent = t('historyCaption', [String(MAX_HISTORICO)]);

const formatoNumero = new Intl.NumberFormat(idioma());
const formatoData = new Intl.DateTimeFormat(idioma(), { dateStyle: 'short', timeStyle: 'short' });

function linha(registro) {
  const tr = document.createElement('tr');
  const pagina = document.createElement('td');
  let endereco = null;
  try {
    endereco = new URL(registro.url);
  } catch {
    endereco = null;
  }
  const nome = registro.titulo || t('untitled');
  if (endereco && (endereco.protocol === 'http:' || endereco.protocol === 'https:')) {
    const a = document.createElement('a');
    a.href = endereco.href;
    a.textContent = nome;
    a.title = endereco.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    pagina.append(a);
  } else {
    pagina.textContent = nome;
  }
  const palavras = document.createElement('td');
  palavras.className = 'numero';
  palavras.textContent = formatoNumero.format(registro.palavras);
  const data = document.createElement('td');
  data.textContent = formatoData.format(new Date(registro.data));
  tr.append(pagina, palavras, data);
  return tr;
}

async function desenhar() {
  const { historico = [] } = await chrome.storage.local.get('historico');
  document.getElementById('vazio').hidden = historico.length > 0;
  document.getElementById('tabela').hidden = historico.length === 0;
  document.getElementById('limpar').disabled = historico.length === 0;
  document.getElementById('linhas').replaceChildren(...historico.map(linha));
}

document.getElementById('limpar').addEventListener('click', async () => {
  await chrome.storage.local.remove('historico');
  document.getElementById('aviso').textContent = t('historyCleared');
  document.getElementById('vazio').focus?.();
});

chrome.storage.onChanged.addListener((mudancas, area) => {
  if (area === 'local' && mudancas.historico) void desenhar();
});

void desenhar();
