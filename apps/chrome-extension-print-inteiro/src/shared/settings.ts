// Configurações do lote: padrões do produto, limites e leitura segura do que foi salvo.

import type { BatchFormat, Settings, WidthPreset } from './types';

/** Máximo absoluto de páginas por lote. */
export const MAX_BATCH = 300;
/** Acima disso, o painel avisa que o lote é grande. */
export const WARN_BATCH = 100;
/** Profundidade máxima do rastreio. */
export const MAX_DEPTH = 5;
/** Espera máxima por página (carregamento), antes de marcar como "falhou". */
export const PAGE_TIMEOUT_MS = 30000;
/** Intervalo entre uma página e a próxima, para não sobrecarregar o site. */
export const BETWEEN_PAGES_MS = 1000;

export const DEFAULT_SETTINGS: Settings = {
  format: 'png',
  jpegQuality: 90,
  width: 'desktop',
  extraWaitMs: 1500,
  hideFixed: true,
  closeCookies: false,
  depth: 2,
  subdomains: false,
  batchLimit: 50,
};

const clamp = (n: unknown, min: number, max: number, dflt: number): number => {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : dflt;
  return Math.min(max, Math.max(min, v));
};

/** Configurações válidas a partir de qualquer coisa (o que estava salvo, ou nada). */
export function sanitizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const d = DEFAULT_SETTINGS;
  const format: BatchFormat = r.format === 'jpeg' || r.format === 'pdf' || r.format === 'png' ? r.format : d.format;
  const width: WidthPreset = r.width === 'tablet' || r.width === 'mobile' || r.width === 'desktop' ? r.width : d.width;
  return {
    format,
    jpegQuality: clamp(r.jpegQuality, 10, 100, d.jpegQuality),
    width,
    extraWaitMs: clamp(r.extraWaitMs, 0, 10000, d.extraWaitMs),
    hideFixed: typeof r.hideFixed === 'boolean' ? r.hideFixed : d.hideFixed,
    closeCookies: typeof r.closeCookies === 'boolean' ? r.closeCookies : d.closeCookies,
    depth: clamp(r.depth, 1, MAX_DEPTH, d.depth),
    subdomains: typeof r.subdomains === 'boolean' ? r.subdomains : d.subdomains,
    batchLimit: clamp(r.batchLimit, 1, MAX_BATCH, d.batchLimit),
  };
}
