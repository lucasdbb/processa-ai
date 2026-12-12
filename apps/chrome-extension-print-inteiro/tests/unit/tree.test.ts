import { describe, expect, it } from 'vitest';
import type { FoundPage } from '../../src/shared/types';
import { buildTree, checkLimit, defaultSelection, displayPath, filterTree, groupState, treeOrder } from '../../src/discovery/tree';

const O = 'https://exemplo.com.br';
const pg = (url: string, title = '', depth = 1): FoundPage => ({ url, visit: url, title, sources: ['page'], depth });

describe('árvore de páginas', () => {
  const pages = [
    pg(`${O}/`, 'Início', 0),
    pg(`${O}/blog`, 'Blog'),
    pg(`${O}/blog/post-10`, 'Post dez', 2),
    pg(`${O}/blog/post-2`, 'Post dois', 2),
    pg(`${O}/produtos/cadeira`, 'Cadeira', 2),
    pg(`${O}/produtos/mesa`, 'Mesa', 2),
    pg(`${O}/sobre`, 'Sobre nós'),
    pg(`${O}/contato`, 'Fale conosco'),
    pg(`${O}/promo%C3%A7%C3%B5es/natal`, 'Promoções de Natal', 2),
    pg(`${O}/promo%C3%A7%C3%B5es/pascoa`, 'Páscoa', 2),
  ];

  it('agrupa pelo primeiro trecho quando há 2 ou mais páginas; o resto fica na raiz', () => {
    const t = buildTree(pages, `${O}/`);
    expect(t.map((g) => g.segment)).toEqual(['', 'blog', 'produtos', 'promoções']);
    expect(t[0].pages.map((p) => p.title)).toEqual(['Início', 'Fale conosco', 'Sobre nós']);
    // ordem natural: post-2 antes de post-10
    expect(t[1].pages.map((p) => p.url)).toEqual([`${O}/blog`, `${O}/blog/post-2`, `${O}/blog/post-10`]);
  });

  it('subdomínios: raiz e grupos de cada host, o de partida primeiro', () => {
    const t = buildTree(
      [pg(`${O}/`, 'Início', 0), pg('https://blog.exemplo.com.br/a'), pg('https://blog.exemplo.com.br/a/b'), pg('https://ajuda.exemplo.com.br/'), pg(`${O}/x`)],
      `${O}/`,
    );
    expect(t.map((g) => g.key)).toEqual(['|', 'ajuda.exemplo.com.br|', 'blog.exemplo.com.br|a']);
  });

  it('busca no título e no endereço, sem acento nem maiúscula, com várias palavras', () => {
    const t = buildTree(pages, `${O}/`);
    expect(treeOrder(filterTree(t, 'PROMOCOES')).map((p) => p.title)).toEqual(['Promoções de Natal', 'Páscoa']);
    expect(treeOrder(filterTree(t, 'pascoa')).map((p) => p.title)).toEqual(['Páscoa']);
    expect(treeOrder(filterTree(t, 'post dois')).map((p) => p.title)).toEqual(['Post dois']);
    expect(filterTree(t, 'nada-disso')).toEqual([]);
    expect(filterTree(t, '  ')).toBe(t);
  });

  it('caminho para mostrar vem decodificado', () => {
    expect(displayPath(`${O}/promo%C3%A7%C3%B5es/natal?p=2`)).toBe('/promoções/natal?p=2');
  });

  it('seleção inicial: tudo se couber; senão, as mais próximas da página de partida', () => {
    const t = buildTree(pages, `${O}/`);
    expect(defaultSelection(t, 50).size).toBe(pages.length);
    const s = defaultSelection(t, 4);
    expect([...s]).toEqual([`${O}/`, `${O}/contato`, `${O}/sobre`, `${O}/blog`]);
  });

  it('o grupo da página de partida vem primeiro; seleção prefere links da página e o mesmo caminho', () => {
    const start = `${O}/news/`;
    const sm = (url: string, depth = 1): FoundPage => ({ url, visit: url, title: '', sources: ['sitemap'], depth });
    const pages: FoundPage[] = [
      sm(`${O}/aaa-anexo-mp4`),
      sm(`${O}/abc-anexo-jpg`),
      { url: `${O}/news`, visit: start, title: 'Notícias', sources: ['page'], depth: 0 },
      pg(`${O}/news/post-1`, 'Post 1'),
      pg(`${O}/news/post-2`, 'Post 2'),
      sm(`${O}/news/post-3`),
      sm(`${O}/newsletter`),
      sm(`${O}/plugins/x`),
      sm(`${O}/plugins/y`),
    ];
    const t = buildTree(pages, start);
    expect(t[0].segment).toBe('news');
    // limite 4: a de partida, os 2 links da página e, no empate do sitemap, o mesmo caminho (/news/post-3)
    expect([...defaultSelection(t, 4, start)]).toEqual([`${O}/news`, `${O}/news/post-1`, `${O}/news/post-2`, `${O}/news/post-3`]);
  });

  it('estado do grupo e limites do lote', () => {
    const t = buildTree(pages, `${O}/`);
    const blog = t[1];
    expect(groupState(blog, new Set())).toBe('none');
    expect(groupState(blog, new Set([`${O}/blog`]))).toBe('some');
    expect(groupState(blog, new Set(blog.pages.map((p) => p.url)))).toBe('all');
    expect(checkLimit(50, 50)).toEqual({ count: 50, limit: 50, over: false, warn: false });
    expect(checkLimit(51, 50).over).toBe(true);
    expect(checkLimit(120, 200)).toEqual({ count: 120, limit: 200, over: false, warn: true });
    // o limite nunca passa de 300
    expect(checkLimit(301, 1000)).toEqual({ count: 301, limit: 300, over: true, warn: false });
  });
});
