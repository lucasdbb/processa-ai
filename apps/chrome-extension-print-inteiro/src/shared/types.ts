// Tipos compartilhados entre o service worker, a página da extensão (app) e os testes.

export type Locale = 'pt-BR' | 'en';

/** Formato pedido para o lote: imagens (PNG ou JPEG) num ZIP, ou PDF. */
export type BatchFormat = 'png' | 'jpeg' | 'pdf';

/** Largura da janela de captura (px de CSS): desktop, tablet ou celular. */
export type WidthPreset = 'desktop' | 'tablet' | 'mobile';

export const WIDTHS: Record<WidthPreset, number> = { desktop: 1440, tablet: 768, mobile: 390 };

export interface Settings {
  format: BatchFormat;
  /** Qualidade do JPEG, de 10 a 100. */
  jpegQuality: number;
  width: WidthPreset;
  /** Espera extra depois que a página carrega, em milissegundos. */
  extraWaitMs: number;
  /** Esconde cabeçalhos (e rodapés) fixos repetidos depois do primeiro bloco. */
  hideFixed: boolean;
  /** Tenta fechar o banner de cookies antes de capturar (pode clicar onde não deve). */
  closeCookies: boolean;
  /** Profundidade do rastreio leve: 1 a 5. */
  depth: number;
  /** Inclui subdomínios do site na descoberta. */
  subdomains: boolean;
  /** Máximo de páginas por lote: 1 a 300. */
  batchLimit: number;
}

/** Uma página encontrada pela descoberta. */
export interface FoundPage {
  /** URL normalizada (sem #, sem parâmetros de rastreio, sem barra final): a chave. */
  url: string;
  /** URL para abrir (a primeira vista, só sem # e sem rastreio). */
  visit: string;
  title: string;
  /** De onde veio: links da página atual, sitemap ou rastreio. */
  sources: Array<'page' | 'sitemap' | 'crawl'>;
  /** Distância da página de partida (0 = ela mesma). */
  depth: number;
}

export type ExcludeReason = 'scheme' | 'file' | 'danger' | 'external' | 'invalid';

export interface DiscoveryResult {
  pages: FoundPage[];
  /** Quantos links ficaram de fora, por motivo (contados sem repetir). */
  excluded: Record<ExcludeReason, number>;
  /** Exemplos dos excluídos por ação perigosa (para mostrar ao usuário). */
  dangerSamples: string[];
  /** O que foi consultado: sitemaps lidos, páginas rastreadas, avisos. */
  sitemaps: string[];
  crawled: number;
  notes: string[];
}

/** Situação de uma página no lote. */
export type ItemStatus = 'pending' | 'capturing' | 'ok' | 'failed';

/** Motivo de uma página não capturada. */
export type FailReason =
  | 'timeout'
  | 'http'
  | 'login'
  | 'other-site'
  | 'not-html'
  | 'blocked'
  | 'no-access'
  | 'capture'
  | 'cancelled'
  | 'closed';

export interface PartInfo {
  /** Largura e altura em pixels do dispositivo. */
  w: number;
  h: number;
}

export interface CaptureItem {
  id: string;
  batchId: string;
  /** Posição no lote, a partir de 1. */
  n: number;
  url: string;
  title: string;
  status: ItemStatus;
  reason?: FailReason;
  /** Detalhe técnico do motivo (ex.: código HTTP, mensagem do Chrome). */
  detail?: string;
  capturedAt?: number;
  /** Partes da imagem (páginas muito altas viram várias). */
  parts: PartInfo[];
  /** Revisão das partes: 0 = captura original; mais = editada. */
  rev: number;
  /** Largura da janela (px de CSS) e pixels do dispositivo por px de CSS. */
  cssWidth?: number;
  scale?: number;
  /** Altura total capturada, em pixels do dispositivo. */
  height?: number;
  /** A página continuava crescendo (rolagem infinita) e foi cortada no limite. */
  truncated?: boolean;
  /** Avisos da captura (ex.: só a parte visível, página sem rolagem automática). */
  notes?: string[];
  /** Links da página (só na captura avulsa: alimentam a descoberta). */
  links?: Array<{ href: string; text: string }>;
}

export type BatchKind = 'single' | 'site';
export type BatchState = 'ready' | 'running' | 'paused' | 'done' | 'cancelled';

export interface Batch {
  id: string;
  kind: BatchKind;
  createdAt: number;
  /** Origem do site (ex.: https://exemplo.com.br). */
  origin: string;
  /** Página de partida. */
  startUrl: string;
  title: string;
  settings: Settings;
  state: BatchState;
  itemIds: string[];
  /** Aba onde o usuário clicou no ícone (a captura do modo site usa essa aba). */
  sourceTabId?: number;
  /** Lote de origem (para o lote do modo site, a captura avulsa que o começou). */
  sourceBatchId?: string;
}

/** Contexto de uma janela de captura em andamento (para limpar se a página fechar). */
export interface CaptureContext {
  batchId: string;
  mode: 'own-tab' | 'new-tab';
  tabId: number;
  windowId: number;
  /** Só no modo own-tab: de onde a aba veio e para onde volta. */
  origWindowId?: number;
  origIndex?: number;
  origUrl?: string;
  origPinned?: boolean;
  /** Grupo de abas de onde a aba saiu (para voltar para ele). */
  origGroupId?: number;
  /** Escopo de zoom da aba antes do lote (para devolver no fim). */
  origZoomScope?: 'per-origin' | 'per-tab';
  /** A extensão pediu <all_urls> para este lote e deve retirá-lo no fim. */
  removeAllUrls?: boolean;
  /** Aba da página da extensão que comanda o lote (se ela fechar, o service worker arruma). */
  appTabId?: number;
}
