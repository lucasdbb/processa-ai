// Service worker do modelo "Contador de Palavras".
//
// Fluxo: clique no ícone (ou Alt+Shift+K) → o Chrome concede activeTab para a aba →
// chrome.scripting.executeScript conta as palavras → o número aparece no selo do ícone →
// a contagem entra no histórico (chrome.storage.local).
//
// Regras do MV3 seguidas aqui:
// - Nenhum estado em variável global: o Chrome encerra o service worker quando ele fica
//   ocioso, e tudo o que estava na memória some. O que precisa durar vai para storage.
// - Listeners registrados no nível de cima do arquivo, de forma síncrona: é assim que o
//   Chrome os encontra ao acordar o service worker para entregar um evento.
// - O conteúdo da página é só dado: o script injetado conta palavras e devolve números e
//   texto; nada vindo da página é executado ou tratado como instrução.

const MAX_HISTORICO = 50;
const COR_SELO = '#4338ca';
const COR_ERRO = '#b91c1c';

/** Roda DENTRO da página (mundo isolado). Precisa ser autossuficiente: sem closures. */
function contarPalavras() {
  const texto = document.body ? document.body.innerText : '';
  const palavras = texto.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || [];
  return { palavras: palavras.length, titulo: document.title, url: location.href };
}

function textoDoSelo(n, idioma) {
  if (n < 1000) return String(n);
  if (n < 10000) return `${new Intl.NumberFormat(idioma, { maximumFractionDigits: 1 }).format(n / 1000)}k`;
  if (n < 1000000) return `${Math.round(n / 1000)}k`;
  return '1M+';
}

async function guardarNoHistorico(registro) {
  // ler, alterar e gravar: dois cliques no mesmo milissegundo poderiam perder um registro;
  // para um histórico pessoal isso é aceitável (num app com escrita concorrente, use fila)
  const { historico = [] } = await chrome.storage.local.get('historico');
  historico.unshift(registro);
  await chrome.storage.local.set({ historico: historico.slice(0, MAX_HISTORICO) });
}

function paginaProtegida(mensagem) {
  return /cannot access|cannot be scripted|chrome:\/\/|chrome-extension:\/\/|extensions gallery|webstore/i.test(mensagem);
}

chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id === undefined) return;
  const tabId = tab.id;
  const idioma = chrome.i18n.getUILanguage();
  try {
    const [resultado] = await chrome.scripting.executeScript({ target: { tabId }, func: contarPalavras });
    const { palavras, titulo, url } = resultado.result;
    const numero = new Intl.NumberFormat(idioma).format(palavras);
    await chrome.action.setBadgeBackgroundColor({ tabId, color: COR_SELO });
    await chrome.action.setBadgeText({ tabId, text: textoDoSelo(palavras, idioma) });
    await chrome.action.setTitle({ tabId, title: palavras === 1 ? chrome.i18n.getMessage('badgeTitleOne') : chrome.i18n.getMessage('badgeTitle', [numero]) });
    await guardarNoHistorico({ url, titulo: String(titulo || '').slice(0, 300), palavras, data: Date.now() });
  } catch (erro) {
    const mensagem = String((erro && erro.message) || erro);
    await chrome.action.setBadgeBackgroundColor({ tabId, color: COR_ERRO }).catch(() => undefined);
    await chrome.action.setBadgeText({ tabId, text: '!' }).catch(() => undefined);
    await chrome.action
      .setTitle({ tabId, title: chrome.i18n.getMessage(paginaProtegida(mensagem) ? 'errorRestricted' : 'errorGeneric') })
      .catch(() => undefined);
  }
});
