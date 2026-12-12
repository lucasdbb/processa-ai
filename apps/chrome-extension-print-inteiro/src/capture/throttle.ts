// Fila das chamadas a chrome.tabs.captureVisibleTab.
//
// O Chrome limita a 2 chamadas por segundo (tabs.MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND,
// https://developer.chrome.com/docs/extensions/reference/api/tabs). A fila deixa pelo
// menos 520 ms entre uma chamada e a próxima, uma de cada vez, mesmo com várias capturas
// pedindo juntas. Se o limite ainda estourar (outra parte da extensão capturando), o
// motor espera e tenta de novo.

export const MIN_CAPTURE_INTERVAL_MS = 520;

export class CaptureQueue {
  private last = -Infinity;
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private minMs = MIN_CAPTURE_INTERVAL_MS,
    private now: () => number = () => Date.now(),
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /** Roda `fn` quando chegar a vez dela, respeitando o intervalo mínimo. */
  run<T>(fn: () => Promise<T>): Promise<T> {
    const turn = this.chain.then(async () => {
      const wait = this.last + this.minMs - this.now();
      if (wait > 0) await this.sleep(wait);
      this.last = this.now();
    });
    const result = turn.then(fn);
    // a próxima espera esta terminar (com sucesso ou erro)
    this.chain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}

/** Erros do captureVisibleTab que valem uma nova tentativa, e quanto esperar. */
export function retryDelay(message: string): number {
  if (/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND/i.test(message)) return 1000;
  if (/dragging a tab|cannot be edited right now/i.test(message)) return 600;
  if (/unknown error|image readback failed|failed to capture/i.test(message)) return 700;
  return 0;
}
