// Começa um lote (ou a recaptura de algumas páginas) e liga o executor à página.

import type { Batch, CaptureItem } from '../shared/types';
import { BatchRunner } from '../capture/runner';
import { app, notifyRun, type ActiveRun } from './state';

export async function startRun(batch: Batch, items: CaptureItem[], o: { mode: 'own-tab' | 'new-tab'; canPrecheck: boolean; removeAllUrls: boolean }): Promise<void> {
  if (app.run) throw new Error('outro-lote');
  const me = await chrome.tabs.getCurrent().catch(() => undefined);
  const run: ActiveRun = { batchId: batch.id, runner: null as unknown as BatchRunner, progress: null, askAllUrls: null, listeners: new Set() };
  run.runner = new BatchRunner({
    batch,
    items,
    mode: o.mode,
    canPrecheck: o.canPrecheck,
    removeAllUrls: o.removeAllUrls,
    appTabId: me?.id,
    screen: { availWidth: screen.availWidth, availHeight: screen.availHeight, availLeft: (screen as Screen & { availLeft?: number }).availLeft, availTop: (screen as Screen & { availTop?: number }).availTop },
    hooks: {
      item: () => notifyRun(),
      progress: (p) => {
        run.progress = p;
        notifyRun();
      },
      askAllUrls: () =>
        new Promise((resolve) => {
          run.askAllUrls = (answer) => {
            run.askAllUrls = null;
            resolve(answer);
            notifyRun();
          };
          notifyRun();
        }),
    },
  });
  app.run = run;
  void run.runner
    .run()
    .catch(() => undefined)
    .finally(() => {
      notifyRun();
      if (app.run === run) app.run = null;
      // avisa de novo: agora sem lote em andamento
      for (const l of run.listeners) l();
    });
}
