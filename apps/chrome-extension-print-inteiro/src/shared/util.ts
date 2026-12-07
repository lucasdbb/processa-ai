// Utilidades pequenas, sem dependência do Chrome (testáveis em Node).

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Identificador aleatório curto (a extensão não precisa de nada mais forte). */
export function uid(prefix = ''): string {
  const b = new Uint8Array(9);
  globalThis.crypto.getRandomValues(b);
  return prefix + [...b].map((x) => x.toString(36).padStart(2, '0')).join('').slice(0, 14);
}

/** Erro → mensagem curta (sem pilha). */
export function errText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

/** Promessa com prazo: rejeita com `timeout` se não resolver a tempo. */
export function withTimeout<T>(p: Promise<T>, ms: number, label = 'timeout'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
