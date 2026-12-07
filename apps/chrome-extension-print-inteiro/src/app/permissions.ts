// Permissões pedidas na hora (chrome.permissions, que só pode ser chamado durante um
// gesto do usuário: https://developer.chrome.com/docs/extensions/reference/api/permissions).
//
//   - origem do site (https://exemplo.com.br/*, ou o domínio e os subdomínios): para ler
//     o robots.txt, os sitemaps e o HTML das páginas na busca de subpáginas, e para a
//     conferência prévia do lote;
//   - <all_urls>: só no modo de aba nova (subdomínios, aba de origem fechada) ou quando o
//     lote perde o acesso no meio; devolvida no fim do lote.

import { makeScope, permissionOrigins } from '../discovery/url';

export async function hasOrigins(origins: string[]): Promise<boolean> {
  try {
    return await chrome.permissions.contains({ origins });
  } catch {
    return false;
  }
}

/** Pede acesso ao site (chamar direto no clique). */
export async function requestSite(startUrl: string, subdomains: boolean): Promise<boolean> {
  const origins = permissionOrigins(makeScope(startUrl, subdomains));
  try {
    return await chrome.permissions.request({ origins });
  } catch {
    return false;
  }
}

export async function hasSite(startUrl: string, subdomains: boolean): Promise<boolean> {
  return hasOrigins(permissionOrigins(makeScope(startUrl, subdomains)));
}

/**
 * Pede <all_urls> (chamar direto no clique). `added` diz se a permissão é nova (o lote
 * devolve no fim) ou se o usuário já tinha liberado "em todos os sites".
 */
export async function requestAllUrls(): Promise<{ granted: boolean; added: boolean }> {
  const before = await hasOrigins(['<all_urls>']);
  if (before) return { granted: true, added: false };
  try {
    const granted = await chrome.permissions.request({ origins: ['<all_urls>'] });
    return { granted, added: granted };
  } catch {
    return { granted: false, added: false };
  }
}
