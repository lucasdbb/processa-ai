// Textos da interface pelo chrome.i18n (arquivos em _locales/).
//
// No HTML:
//   <h1 data-i18n="historyTitle"></h1>                        troca o texto
//   <button data-i18n-attr="aria-label:clearHistory"></button> troca atributos (lista com ;)
// No código: t('chave') ou t('chave', ['valor do $1']).
//
// O Chrome escolhe o idioma pela interface do navegador e cai no default_locale quando
// falta a mensagem. Os nomes das mensagens NÃO diferenciam maiúsculas: "itemOne" e
// "itemone" são a mesma mensagem (uma apaga a outra sem erro).

export function t(chave, valores) {
  return chrome.i18n.getMessage(chave, valores) || chave;
}

export function idioma() {
  return chrome.i18n.getUILanguage();
}

export function aplicarTextos(raiz = document) {
  document.documentElement.lang = idioma();
  for (const el of raiz.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of raiz.querySelectorAll('[data-i18n-attr]')) {
    for (const par of el.dataset.i18nAttr.split(';')) {
      const [atributo, chave] = par.split(':').map((s) => s.trim());
      if (atributo && chave) el.setAttribute(atributo, t(chave));
    }
  }
}
