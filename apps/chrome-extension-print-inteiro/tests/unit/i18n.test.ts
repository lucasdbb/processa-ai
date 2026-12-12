// Os textos da interface existem nos dois idiomas, com os mesmos marcadores, e cobrem
// todas as chaves usadas no código (inclusive as montadas na hora, como tool_crop).
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const pt = JSON.parse(readFileSync(join(ROOT, 'public/_locales/pt_BR/messages.json'), 'utf8')) as Record<string, { message: string; placeholders?: Record<string, unknown> }>;
const en = JSON.parse(readFileSync(join(ROOT, 'public/_locales/en/messages.json'), 'utf8')) as typeof pt;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|html)$/.test(f) ? [p] : [];
  });
}

function usedKeys(): Set<string> {
  const keys = new Set<string>();
  for (const f of files(join(ROOT, 'src'))) {
    const src = readFileSync(f, 'utf8');
    // t('chave'...) e t(cond ? 'a' : 'b', ...): todas as strings do primeiro argumento
    for (const m of src.matchAll(/\btn?\(([^,()]*(?:\([^()]*\))?[^,()]*)/g)) {
      for (const s of m[1].matchAll(/'([A-Za-z][A-Za-z0-9_]*)'/g)) {
        // strings de comparação (x === 'desktop') ou de valor padrão (x || 'capture') não são chaves
        const before = m[1].slice(0, s.index).trimEnd();
        if (/(===|!==|==|\|\||&&)$/.test(before)) continue;
        keys.add(s[1]);
      }
    }
    for (const m of src.matchAll(/data-i18n(?:-[a-z]+)?="([A-Za-z0-9_]+)"/g)) keys.add(m[1]);
  }
  // chaves montadas na hora
  for (const x of ['crop', 'blur', 'pixelate', 'arrow', 'rect', 'ellipse', 'line', 'text']) keys.add(`tool_${x}`);
  for (const x of ['timeout', 'http', 'login', 'other-site', 'not-html', 'blocked', 'no-access', 'capture', 'cancelled', 'closed']) keys.add(`fail_${x.replace(/-/g, '_')}`);
  for (const c of ['ef4444', 'f59e0b', '22c55e', '06b6d4', '6366f1', '111827', 'ffffff']) keys.add(`color_${c}`);
  const manifest = readFileSync(join(ROOT, 'public/manifest.json'), 'utf8');
  for (const m of manifest.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) keys.add(m[1]);
  return keys;
}

describe('textos (chrome.i18n)', () => {
  it('pt_BR e en têm as mesmas chaves e os mesmos marcadores', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort());
    for (const k of Object.keys(pt)) {
      expect(Object.keys(en[k].placeholders || {}).sort(), k).toEqual(Object.keys(pt[k].placeholders || {}).sort());
      const marks = (s: string) => [...s.matchAll(/\$P\d\$/g)].map((x) => x[0]).sort();
      expect(marks(en[k].message), k).toEqual(marks(pt[k].message));
    }
  });

  it('toda chave usada no código existe', () => {
    const missing = [...usedKeys()].filter((k) => !pt[k]);
    expect(missing).toEqual([]);
  });

  it('toda forma no singular (…One) tem a forma base', () => {
    for (const k of Object.keys(pt)) if (k.endsWith('One')) expect(pt[k.slice(0, -3)], k).toBeDefined();
  });

  it('nenhum nome repete ignorando maiúsculas (o Chrome não diferencia e a última apaga a outra)', () => {
    for (const m of [pt, en]) {
      const low = Object.keys(m).map((k) => k.toLowerCase());
      expect(low.filter((k, i) => low.indexOf(k) !== i)).toEqual([]);
    }
  });

  it('nomes de mensagem válidos e limites da Web Store', () => {
    for (const k of Object.keys(pt)) expect(k).toMatch(/^[A-Za-z0-9_@]+$/);
    for (const m of [pt, en]) {
      expect(m.extName.message.length).toBeLessThanOrEqual(75);
      expect(m.extDescription.message.length).toBeLessThanOrEqual(132);
    }
  });
});
