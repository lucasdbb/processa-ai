// chrome.i18n com o mesmo uso nas páginas da extensão.

export function t(key: string, subs?: (string | number)[]): string {
  const value = chrome.i18n.getMessage(key, (subs || []).map(String));
  return value || key;
}

export function uiLocale(): 'pt-BR' | 'en' {
  return chrome.i18n.getUILanguage().toLowerCase().startsWith('pt') ? 'pt-BR' : 'en';
}

/** Preenche data-i18n (texto) e data-i18n-attr ("atributo:chave;outro:chave"). */
export function localizePage(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n!);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-attr]').forEach((el) => {
    for (const pair of el.dataset.i18nAttr!.split(';')) {
      const [attr, key] = pair.split(':');
      if (attr && key) el.setAttribute(attr.trim(), t(key.trim()));
    }
  });
  document.documentElement.lang = uiLocale();
}
