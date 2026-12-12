import { describe, expect, it } from 'vitest';
import { closableSpans, MAX_PART_H, partHeights, partSpans, spansTouching, toDevice } from '../../src/capture/stitch';
import { CaptureQueue, MIN_CAPTURE_INTERVAL_MS, retryDelay } from '../../src/capture/throttle';
import { looksLikeLogin } from '../../src/capture/runner';
import { initialBounds } from '../../src/capture/window';
import { isRestrictedError, scriptFailReason } from '../../src/capture/engine';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/shared/settings';

describe('costura em partes', () => {
  it('partes de até 16.384 px e até 25 milhões de pixels', () => {
    expect(partHeights(1280, 40000)).toEqual([16384, 16384, 7232]);
    // 2880 px de largura (tela 2x): 25e6 / 2880 = 8680 px por parte
    const hs = partHeights(2880, 80000);
    expect(Math.max(...hs)).toBe(8680);
    expect(hs.reduce((a, b) => a + b, 0)).toBe(80000);
    expect(partHeights(1280, 500)).toEqual([500]);
    expect(partHeights(0, 500)).toEqual([]);
    for (const h of partHeights(390, 200000)) expect(h).toBeLessThanOrEqual(MAX_PART_H);
  });

  it('quais partes um bloco toca e quais já podem fechar', () => {
    const spans = partSpans([100, 100, 50]);
    expect(spans.map((s) => s.top)).toEqual([0, 100, 200]);
    expect(spansTouching(spans, 90, 20).map((s) => s.index)).toEqual([0, 1]);
    expect(spansTouching(spans, 100, 100).map((s) => s.index)).toEqual([1]);
    expect(spansTouching(spans, 240, 100).map((s) => s.index)).toEqual([2]);
    // o próximo bloco começa em 230: com folga de 20, só a parte 0 (até 100) e a 1 (até 200) fecham
    expect(closableSpans(spans, 230, 20).map((s) => s.index)).toEqual([0, 1]);
    expect(closableSpans(spans, 210, 20).map((s) => s.index)).toEqual([0]);
    expect(closableSpans(spans, Infinity, 20).map((s) => s.index)).toEqual([0, 1, 2]);
  });

  it('px de CSS para px do dispositivo sem frestas entre blocos vizinhos', () => {
    const s = 1.25;
    const a = toDevice({ sx: 0, sy: 0, sw: 1280, sh: 721, dx: 0, dy: 0 }, s);
    const b = toDevice({ sx: 0, sy: 0, sw: 1280, sh: 721, dx: 0, dy: 721 }, s);
    // o fim de um é o começo do outro
    expect(a.dy + a.sh).toBe(b.dy);
    expect(toDevice({ sx: 10, sy: 20, sw: 30, sh: 40, dx: 50, dy: 60 }, 2)).toEqual({ sx: 20, sy: 40, sw: 60, sh: 80, dx: 100, dy: 120 });
  });
});

describe('fila do captureVisibleTab', () => {
  it('no máximo 2 por segundo: pelo menos 520 ms entre chamadas, uma de cada vez', async () => {
    let now = 0;
    const calls: number[] = [];
    const q = new CaptureQueue(
      MIN_CAPTURE_INTERVAL_MS,
      () => now,
      async (ms) => {
        now += ms;
      },
    );
    await Promise.all([1, 2, 3, 4].map(() => q.run(async () => void calls.push(now))));
    expect(calls).toEqual([0, 520, 1040, 1560]);
    // por segundo: nunca mais de 2
    for (let i = 2; i < calls.length; i++) expect(calls[i] - calls[i - 2]).toBeGreaterThanOrEqual(1000);
  });

  it('um erro numa chamada não trava a fila', async () => {
    let now = 0;
    const q = new CaptureQueue(520, () => now, async (ms) => void (now += ms));
    await expect(q.run(async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(q.run(async () => 'ok')).resolves.toBe('ok');
  });

  it('espera e tenta de novo só nos erros passageiros', () => {
    expect(retryDelay('This request exceeds the MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND quota.')).toBe(1000);
    expect(retryDelay('Tabs cannot be edited right now (user may be dragging a tab).')).toBeGreaterThan(0);
    expect(retryDelay('Failed to capture tab: unknown error')).toBeGreaterThan(0);
    expect(retryDelay("Either the '<all_urls>' or 'activeTab' permission is required.")).toBe(0);
  });
});

describe('motivos de falha', () => {
  it('erros do chrome.scripting viram motivos claros', () => {
    expect(scriptFailReason('Frame with ID 0 is showing error page')).toBe('blocked');
    expect(scriptFailReason('No tab with id: 12.')).toBe('closed');
    expect(scriptFailReason('Cannot access contents of the page. Extension manifest must request permission to access the respective host.')).toBe('no-access');
    expect(scriptFailReason('algo diferente')).toBe('capture');
    expect(isRestrictedError('Cannot access a chrome:// URL')).toBe(true);
    expect(isRestrictedError('The extensions gallery cannot be scripted.')).toBe(true);
    expect(isRestrictedError('No tab with id: 1')).toBe(false);
  });

  it('página de entrar (só vale quando a página redirecionou para ela)', () => {
    for (const u of ['https://x.com/login', 'https://x.com/conta/entrar', 'https://x.com/auth/sso', 'https://x.com/a?returnUrl=/b', 'https://x.com/wp-login.php', 'https://x.com/signin']) expect(looksLikeLogin(u)).toBe(true);
    for (const u of ['https://x.com/blog/como-fazer-login-seguro-no-banco', 'https://x.com/', 'https://x.com/produtos/logitech']) expect(looksLikeLogin(u)).toBe(false);
  });
});

describe('janela de captura', () => {
  it('tamanho inicial cabe na tela e fica encostado à direita', () => {
    expect(initialBounds(1440, { availWidth: 1920, availHeight: 1080 })).toEqual({ width: 1456, height: 994, left: 464, top: 43 });
    // tela menor que a largura pedida: a janela ocupa a largura toda (o zoom da aba completa)
    expect(initialBounds(1440, { availWidth: 1366, availHeight: 728, availLeft: 0, availTop: 0 })).toMatchObject({ width: 1366, left: 0 });
    // segundo monitor à esquerda (coordenadas negativas)
    expect(initialBounds(390, { availWidth: 1280, availHeight: 1024, availLeft: -1280, availTop: 0 })).toMatchObject({ width: 406, left: -406 });
  });
});

describe('ajustes', () => {
  it('padrões da missão', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ format: 'png', width: 'desktop', extraWaitMs: 1500, hideFixed: true, closeCookies: false, depth: 2, batchLimit: 50 });
  });

  it('valores salvos inválidos voltam para limites seguros', () => {
    const s = sanitizeSettings({ format: 'gif', jpegQuality: 500, width: 'tv', extraWaitMs: -3, hideFixed: 'sim', depth: 9, batchLimit: 1000, subdomains: true });
    expect(s).toEqual({ ...DEFAULT_SETTINGS, jpegQuality: 100, extraWaitMs: 0, depth: 5, batchLimit: 300, subdomains: true });
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});
