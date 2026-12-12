// Site de teste local para o Print Inteiro (usado pelos testes de ponta a ponta).
// Hosts: www.teste.local, blog.teste.local e outro.teste.local, todos em 127.0.0.1
// (o Chrome dos testes usa --host-resolver-rules="MAP *.teste.local 127.0.0.1").
//
// Páginas:
//   /            início com links para tudo (inclusive /sair, que NUNCA pode ser pedido)
//   /fixo        cabeçalho fixo magenta (80 px), barra fixa ciano embaixo (60 px),
//                subtítulo sticky e faixas coloridas numeradas (5.000 px)
//   /lazy        imagens verdes com loading="lazy" e com carregamento por JavaScript
//   /alta        página de 40.000 px (faixas que alternam de cor a cada 1.000 px)
//   /produtos/longa  30.000 px (para cancelar um lote no meio de uma página)
//   /interna     documento sem rolagem; a área <main> rola por dentro (4.000 px)
//   /larga       página de 2.600 px de largura (vermelho, verde e azul em colunas)
//   /iframe      página com um iframe que tem rolagem própria
//   /cookies     banner de cookies fixo embaixo com "Aceitar" e "Recusar"
//   /sair        logout: o servidor anota e o teste exige zero pedidos
//   /conta       redireciona (302) para /login?next=/conta (com campo de senha)
//   /nao-existe  404
//   /lenta       responde depois de 35 s
//   /externo     redireciona para outro.teste.local
//   /js-sai      página que vai para outro.teste.local por JavaScript (a conferência prévia não vê)
//   /arquivo     PDF (não é página)
//   /privado/... proibido pelo robots.txt
//   /robots.txt, /sitemap_index.xml, /sitemap-paginas.xml, /sitemap-blog.xml.gz
//   blog.teste.local/ e /post: subdomínio
// Uso: node tests/fixture/server.cjs [porta]  (sem porta, escolhe uma livre)

const http = require('node:http');
const zlib = require('node:zlib');

/** PNG de uma cor só (codificador mínimo: IHDR + IDAT + IEND). */
function solidPng(w, h, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const GREEN_PNG = solidPng(400, 300, [0, 200, 0]);

const page = (title, body, head = '') =>
  `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>body{margin:0;font:16px/1.4 sans-serif}</style>${head}</head><body>${body}</body></html>`;

const BAND_COLORS = ['#ff0000', '#00aa00', '#0000ff', '#ffaa00', '#8800cc', '#008888', '#884400', '#555555'];
const bands = (n, h, start = 0) =>
  Array.from({ length: n }, (_, i) => `<div style="height:${h}px;background:${BAND_COLORS[(i + start) % BAND_COLORS.length]};color:#fff;font-size:40px">faixa ${i + start}</div>`).join('');

function createServer() {
  const hits = [];
  const server = http.createServer((req, res) => {
    const host = (req.headers.host || '').split(':')[0];
    const u = new URL(req.url, `http://${req.headers.host}`);
    hits.push({ host, path: u.pathname + u.search, method: req.method, at: Date.now() });
    const send = (status, type, body, extra = {}) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...extra });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const html = (status, body) => send(status, 'text/html; charset=utf-8', body);
    const origin = `http://${host}:${server.address().port}`;

    if (host === 'blog.teste.local') {
      if (u.pathname === '/') return html(200, page('Blog do subdomínio', `<h1>Blog do subdomínio</h1><a href="/post">Post do subdomínio</a>${bands(3, 400)}`));
      if (u.pathname === '/post') return html(200, page('Post do subdomínio', `<h1>Post do subdomínio</h1>${bands(4, 400, 2)}`));
      return html(404, page('404', '<h1>não encontrada</h1>'));
    }
    if (host === 'outro.teste.local') return html(200, page('Outro site', `<h1>Outro site</h1>${bands(2, 400)}`));

    switch (u.pathname) {
      case '/':
        return html(
          200,
          page(
            'Início do site de teste',
            `<header><h1>Site de teste</h1></header><nav>
            <a href="/fixo">Cabeçalho fixo</a> <a href="/lazy">Imagens preguiçosas</a> <a href="/alta">Página alta</a>
            <a href="/interna">Rolagem interna</a> <a href="/iframe">Iframe</a> <a href="/cookies">Cookies</a>
            <a href="/blog/">Blog</a> <a href="/produtos/cadeira">Cadeira</a> <a href="/produtos/longa">Catálogo longo</a> <a href="/produtos/mesa?utm_source=teste">Mesa</a>
            <a href="/conta">Minha conta</a> <a href="/nao-existe">Quebrado</a> <a href="/lenta">Lenta</a>
            <a href="/externo">Parceiro</a> <a href="/js-sai">Sai por JavaScript</a> <a href="/arquivo">Catálogo</a> <a href="/privado/area">Área privada</a>
            <a href="/sair">Sair</a> <a href="/conta/excluir">Excluir conta</a> <a href="/catalogo.pdf">PDF</a>
            <a href="mailto:contato@teste.local">E-mail</a> <a href="tel:+5581000000000">Telefone</a>
            <a href="http://outro.teste.local:${server.address().port}/">Outro site</a>
            <a href="http://blog.teste.local:${server.address().port}/">Blog no subdomínio</a>
            <a href="/fixo#topo">Fixo de novo</a>
            </nav>${bands(4, 500)}`,
          ),
        );
      case '/fixo':
        return html(
          200,
          page(
            'Página com cabeçalho fixo',
            `<div style="position:fixed;top:0;left:0;right:0;height:80px;background:#ff00ff;z-index:10"></div>
             <div style="height:80px"></div>
             <div style="position:sticky;top:80px;height:40px;background:#ffff00;z-index:9">subtítulo sticky</div>
             ${bands(8, 600)}
             <div style="height:200px;background:#ffffff">fim</div>
             <div style="position:fixed;bottom:0;left:0;right:0;height:60px;background:#00ffff;z-index:10"></div>`,
          ),
        );
      case '/lazy':
        return html(
          200,
          page(
            'Imagens preguiçosas',
            `<div style="height:2500px;background:#dddddd">texto</div>
             <img id="nativa" src="/img/verde.png?a=1" loading="lazy" width="400" height="300" style="display:block">
             <div style="height:2500px;background:#dddddd">mais texto</div>
             <img id="js" data-src="/img/verde.png?b=2" src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==" width="400" height="300" style="display:block;background:#ff0000">
             <div style="height:1500px;background:#dddddd">fim</div>
             <script>
               new IntersectionObserver((es, ob) => es.forEach((e) => { if (e.isIntersecting) { e.target.src = e.target.dataset.src; ob.unobserve(e.target); } }))
                 .observe(document.getElementById('js'));
             </script>`,
          ),
        );
      case '/img/verde.png':
        // atraso pequeno: a captura precisa esperar a imagem
        return setTimeout(() => send(200, 'image/png', GREEN_PNG), 300);
      case '/alta':
        return html(200, page('Página muito alta', bands(40, 1000)));
      case '/interna':
        return html(
          200,
          page(
            'Rolagem interna',
            `<div style="display:flex;flex-direction:column;height:100vh;overflow:hidden">
               <div style="height:60px;background:#222;color:#fff;flex:none">barra do app</div>
               <main id="area" style="flex:1;overflow:auto">${bands(10, 400)}</main>
             </div>`,
            '<style>html,body{height:100%;overflow:hidden}</style>',
          ),
        );
      case '/larga':
        return html(
          200,
          page(
            'Página larga',
            `<div style="display:flex;width:2600px;height:1500px"><div style="width:1000px;background:#ff0000"></div><div style="width:1000px;background:#00aa00"></div><div style="width:600px;background:#0000ff"></div></div>`,
          ),
        );
      case '/iframe':
        return html(200, page('Página com iframe', `<h1>Iframe</h1><iframe src="/blog/post-1" style="width:90%;height:400px;border:2px solid #000"></iframe>${bands(3, 400)}`));
      case '/cookies':
        return html(
          200,
          page(
            'Banner de cookies',
            `${bands(4, 500)}
             <div id="cookie-banner" class="cookie-consent" style="position:fixed;bottom:0;left:0;right:0;height:120px;background:#ff8800;z-index:20">
               <p>Usamos cookies para melhorar sua experiência.</p>
               <button type="button" onclick="document.getElementById('cookie-banner').remove()">Recusar</button>
               <button type="button" onclick="document.getElementById('cookie-banner').remove()">Aceitar</button>
             </div>`,
          ),
        );
      case '/sair':
      case '/conta/excluir':
        return html(200, page('Saiu', '<h1>Você saiu</h1>'));
      case '/conta':
        res.writeHead(302, { location: '/login?next=/conta' });
        return res.end();
      case '/login':
        return html(200, page('Entrar', '<h1>Entrar</h1><form action="/login" method="post"><input name="u"><input type="password" name="p"><button>Entrar</button></form>'));
      case '/lenta':
        return setTimeout(() => html(200, page('Lenta', '<h1>finalmente</h1>')), 35000);
      case '/externo':
        res.writeHead(302, { location: `http://outro.teste.local:${server.address().port}/` });
        return res.end();
      case '/js-sai':
        return html(200, page('Sai por JavaScript', `<h1>indo embora</h1><script>location.replace('http://outro.teste.local:${server.address().port}/');</script>`));
      case '/arquivo':
      case '/catalogo.pdf':
        return send(200, 'application/pdf', '%PDF-1.4\n%%EOF\n');
      case '/robots.txt':
        return send(200, 'text/plain', `User-agent: *\nDisallow: /privado/\n\nSitemap: ${origin}/sitemap_index.xml\n`);
      case '/sitemap_index.xml':
        return send(
          200,
          'application/xml',
          `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${origin}/sitemap-paginas.xml</loc></sitemap><sitemap><loc>${origin}/sitemap-blog.xml.gz</loc></sitemap></sitemapindex>`,
        );
      case '/sitemap-paginas.xml':
        return send(
          200,
          'application/xml',
          `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/sobre', '/contato', '/sair', '/produtos/mesa', '/produtos/sofa'].map((p) => `<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>`,
        );
      case '/sitemap-blog.xml.gz':
        return send(
          200,
          'application/gzip',
          zlib.gzipSync(Buffer.from(`<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[1, 2, 3].map((n) => `<url><loc>${origin}/blog/post-${n}</loc></url>`).join('')}</urlset>`)),
        );
      case '/blog/':
      case '/blog':
        return html(200, page('Blog', `<h1>Blog</h1><a href="/blog/post-1">Post 1</a> <a href="/blog/post-2">Post 2</a> <a href="/blog/post-4">Post 4</a> <a href="/logout">Sair do blog</a>`));
      case '/sobre':
        return html(200, page('Sobre nós', `<h1>Sobre</h1>${bands(2, 400)}`));
      case '/contato':
        return html(200, page('Fale conosco', `<h1>Contato</h1>${bands(2, 400)}`));
      case '/privado/area':
        return html(200, page('Área privada', '<h1>Privado</h1><a href="/privado/segredo">Segredo</a>'));
      default:
        if (/^\/blog\/post-\d+$/.test(u.pathname)) return html(200, page(`Post ${u.pathname.slice(11)}`, `<h1>Post ${u.pathname.slice(11)}</h1>${bands(3, 500)}`));
        if (u.pathname === '/produtos/longa') return html(200, page('Catálogo longo', bands(30, 1000)));
        if (/^\/produtos\/[a-z]+$/.test(u.pathname)) return html(200, page(`Produto ${u.pathname.slice(10)}`, `<h1>${u.pathname.slice(10)}</h1>${bands(2, 500)}`));
        return html(404, page('Página não encontrada', '<h1>404</h1>'));
    }
  });
  return { server, hits };
}

module.exports = { createServer, solidPng };

if (require.main === module) {
  const { server } = createServer();
  server.listen(Number(process.argv[2]) || 0, '127.0.0.1', () => console.log(`site de teste em http://www.teste.local:${server.address().port}/`));
}
