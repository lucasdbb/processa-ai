// Estado da página da extensão que sobrevive à troca de tela: o lote em andamento e as
// configurações salvas.

import type { BatchRunner, RunnerProgress } from '../capture/runner';
import type { Settings } from '../shared/types';
import { sanitizeSettings } from '../shared/settings';

export interface ActiveRun {
  batchId: string;
  runner: BatchRunner;
  progress: RunnerProgress | null;
  /** O lote pediu <all_urls> e espera o clique do usuário. */
  askAllUrls: null | ((answer: { granted: boolean; added: boolean }) => void);
  listeners: Set<() => void>;
}

export const app = {
  run: null as ActiveRun | null,
};

export function notifyRun() {
  for (const l of app.run?.listeners ?? []) l();
}

export async function loadSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get('settings');
  return sanitizeSettings(r.settings);
}

export async function saveSettings(s: Settings): Promise<void> {
  await chrome.storage.local.set({ settings: sanitizeSettings(s) });
}
