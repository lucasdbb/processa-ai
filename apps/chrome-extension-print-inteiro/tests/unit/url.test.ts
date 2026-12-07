import { describe, expect, it } from 'vitest';
import { classifyUrl, inScope, isDangerous, makeScope, normalizeUrl, permissionOrigins, visitUrl } from '../../src/discovery/url';

const BASE = 'https://www.exemplo.com.br/blog/';
const scope = makeScope('https://www.exemplo.com.br/', false);
const subs = makeScope('https://www.exemplo.com.br/', true);
const reason = (href: string, s = scope) => {
  const c = classifyUrl(href, BASE, s);
  return c.ok ? 'ok' : c.reason;
};

describe('normalização', () => {
  it('tira #âncora, rastreio (utm_*, gclid, fbclid...) e barra final; ordena os parâmetros', () => {
    expect(normalizeUrl('https://Exemplo.com.br/Blog/?utm_source=x&b=2&a=1&gclid=9#topo')).toBe('https://exemplo.com.br/Blog?a=1&b=2');
    expect(normalizeUrl('https://exemplo.com.br/blog/?fbclid=abc')).toBe('https://exemplo.com.br/blog');
    expect(normalizeUrl('https://exemplo.com.br/?utm_campaign=y&UTM_MEDIUM=z')).toBe('https://exemplo.com.br/');
    expect(normalizeUrl('https://exemplo.com.br:443/a//')).toBe('https://exemplo.com.br/a');
    expect(normalizeUrl('https://user:senha@exemplo.com.br/a')).toBe('https://exemplo.com.br/a');
  });
  it('relativa à página, e só http(s)', () => {
    expect(normalizeUrl('post-1', BASE)).toBe('https://www.exemplo.com.br/blog/post-1');
    expect(normalizeUrl('../sobre/', BASE)).toBe('https://www.exemplo.com.br/sobre');
    expect(normalizeUrl('mailto:a@b.c')).toBeNull();
    expect(normalizeUrl('javascript:void(0)')).toBeNull();
    expect(normalizeUrl('http://[')).toBeNull();
  });
  it('a URL para abrir mantém a barra final e a ordem, sem # e sem rastreio', () => {
    expect(visitUrl('https://exemplo.com.br/blog/?b=2&utm_source=x&a=1#c')).toBe('https://exemplo.com.br/blog/?b=2&a=1');
  });
  it('duplicatas viram a mesma chave', () => {
    const keys = new Set([
      'https://www.exemplo.com.br/blog', 'https://www.exemplo.com.br/blog/', 'https://www.exemplo.com.br/blog#comentarios',
      'https://www.exemplo.com.br/blog?utm_source=newsletter', 'https://WWW.EXEMPLO.COM.BR/blog/?gclid=1',
    ].map((u) => normalizeUrl(u)));
    expect(keys.size).toBe(1);
  });
});

describe('filtros', () => {
  it('esquemas que não são página', () => {
    for (const h of ['mailto:contato@exemplo.com.br', 'tel:+5581999990000', 'javascript:alert(1)', 'data:text/html,oi', 'ftp://exemplo.com.br/a', 'whatsapp://send?text=oi']) {
      expect(reason(h)).toBe('scheme');
    }
  });
  it('arquivos (pdf, zip, imagens, vídeos, documentos)', () => {
    for (const h of ['/manual.pdf', '/pacote.ZIP', '/foto.jpg', '/foto.jpeg?w=200', '/logo.svg', '/video.mp4', '/planilha.xlsx', '/feed.xml', '/app.apk']) {
      expect(reason(h)).toBe('file');
    }
    expect(reason('/blog/post.html')).toBe('ok');
    expect(reason('/blog/post.php?id=3')).toBe('ok');
  });
  it('ações perigosas: sair, excluir, cancelar, descadastrar, carrinho, tokens', () => {
    const danger = [
      '/logout', '/conta/sair', '/sair/', '/Sair.aspx', '/user/logout.php', '/log-out', '/sign_out', '/auth/signout',
      '/conta/excluir', '/excluir-conta', '/delete/123', '/posts/9/delete', '/remover-item?id=4', '/apagar',
      '/assinatura/cancelar', '/cancelar-assinatura', '/unsubscribe?u=1', '/descadastrar', '/newsletter/opt-out',
      '/carrinho?add-to-cart=12', '/loja/?add_to_cart=5', '/cart/add-to-cart/7', '/?action=logout', '/?acao=excluir&id=2',
      '/assinatura/cancelamento', '/conta/exclusao', '/?op=descadastro', '/?ação=apagar',
      '/wp-admin/post.php?post=1&action=trash&_wpnonce=abc', '/x?csrf_token=1', '/x?logout=1', '/x?do=sair',
    ];
    for (const h of danger) expect(`${h} → ${reason(h)}`).toBe(`${h} → danger`);
  });
  it('não confunde texto comum com ação (falsos positivos evitados)', () => {
    const safe = ['/blog/como-sair-das-dividas', '/blog/how-to-delete-files', '/blog/cancelamento-de-voo-direitos', '/produtos/cancela-de-madeira', '/sobre', '/contato', '/servicos/remocao', '/?page=2', '/busca?q=sair', '/?s=cancelar', '/?categoria=delete'];
    for (const h of safe) expect(`${h} → ${reason(h)}`).toBe(`${h} → ok`);
  });
  it('isDangerous olha o caminho e os parâmetros', () => {
    expect(isDangerous(new URL('https://a.com/minha-conta/sair'))).toBe(true);
    expect(isDangerous(new URL('https://a.com/minha-conta'))).toBe(false);
  });
});

describe('escopo do site', () => {
  it('mesma origem; outros sites e subdomínios ficam de fora', () => {
    expect(reason('https://www.exemplo.com.br/sobre')).toBe('ok');
    expect(reason('https://blog.exemplo.com.br/')).toBe('external');
    expect(reason('http://www.exemplo.com.br/sobre')).toBe('external');
    expect(reason('https://outro.com/')).toBe('external');
  });
  it('com subdomínios: o domínio base e os subdomínios, no mesmo esquema', () => {
    expect(reason('https://blog.exemplo.com.br/', subs)).toBe('ok');
    expect(reason('https://exemplo.com.br/', subs)).toBe('ok');
    expect(reason('https://loja.blog.exemplo.com.br/', subs)).toBe('ok');
    expect(reason('https://exemplo.com.br.golpe.com/', subs)).toBe('external');
    expect(reason('https://outroexemplo.com.br/', subs)).toBe('external');
    expect(reason('http://blog.exemplo.com.br/', subs)).toBe('external');
    expect(inScope(new URL('https://www.exemplo.com.br/x'), subs)).toBe(true);
  });
  it('padrões de permissão: só a origem (sem porta), ou o domínio com os subdomínios', () => {
    expect(permissionOrigins(makeScope('https://www.exemplo.com.br:8443/a', false))).toEqual(['https://www.exemplo.com.br/*']);
    expect(permissionOrigins(subs)).toEqual(['https://exemplo.com.br/*', 'https://*.exemplo.com.br/*']);
  });
});
