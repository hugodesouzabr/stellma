// Testes automatizados do Stellma (versão web). Rodar: npm test
// Usa o Chromium do Playwright com emulação de iPhone, Windows e Mac.
const { chromium, devices } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const DIST = path.join(__dirname, '..', 'dist');
const DOCS = path.join(__dirname, '..', 'docs');
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra); } };

// Decodifica um link rdp gerado para {atributo: valor}
function parseRdp(u) {
  const body = u.replace(/^rdp:(\/\/)?/, '');
  const out = {};
  for (const part of body.split('&')) {
    const dec = decodeURIComponent(part); const eq = dec.indexOf('=');
    const key = dec.slice(0, eq); const rest = dec.slice(eq + 1); // ex.: s:10.0.0.5:3389
    out[key] = rest.slice(2);
  }
  return out;
}

function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, resp) => {
      const f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '') || 'stellma-web.html');
      if (req.url.startsWith('/frame')) { // imita o visualizador de links: página em iframe com sandbox, outra origem
        resp.setHeader('content-type', 'text/html; charset=utf-8');
        return resp.end(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style=margin:0><iframe id=f sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation" src="http://127.0.0.1:${srv.address().port}/stellma-link.html" style="width:100%;height:100vh;border:0"></iframe>`);
      }
      if (req.url.startsWith('/site/')) { // o que o GitHub Pages publica (pasta docs/)
        const g = path.join(DOCS, req.url.slice(6).split('?')[0] || 'index.html');
        if (!fs.existsSync(g)) { resp.statusCode = 404; return resp.end(); }
        resp.setHeader('content-type', g.endsWith('.html') ? 'text/html; charset=utf-8' : g.endsWith('.png') ? 'image/png' : g.endsWith('.svg') ? 'image/svg+xml' : 'application/json');
        return fs.createReadStream(g).pipe(resp);
      }
      if (!fs.existsSync(f)) { resp.statusCode = 404; return resp.end(); }
      resp.setHeader('content-type', f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream');
      fs.createReadStream(f).pipe(resp);
    }).listen(0, () => res(srv));
  });
}

// Captura cliques em links de app (rdp:, ssh:, vnc:...) sem sair da página, e registra se o navegador entende a URL
const CAPTURE = () => {
  window.__opened = [];
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a');
    if (a && /^(rdp|ssh|vnc|ms-|x-apple)/i.test(a.getAttribute('href') || '')) {
      e.preventDefault();
      window.__opened.push({ href: a.getAttribute('href'), protocol: a.protocol, target: a.target, activation: navigator.userActivation ? navigator.userActivation.isActive : null });
    }
  }, true);
};

(async () => {
  require('child_process').execSync('node ' + path.join(__dirname, '..', 'scripts', 'build-web.js'));
  const srv = await serve(); const base = `http://localhost:${srv.address().port}`;
  const b = await chromium.launch();

  // ---------- 1. Formato do link RDP ----------
  console.log('\n1. Formato do link RDP (vários usuários e hosts)');
  const p0 = await (await b.newContext({ ...devices['iPhone 13'] })).newPage();
  await p0.goto(base + '/stellma-web.html');
  const cases = [
    [{ host: '10.0.0.5', user: 'EMPRESA\\hugo' }, { 'full address': '10.0.0.5:3389', username: 'hugo', domain: 'EMPRESA' }],
    [{ host: 'srv.empresa.local', port: '3390', user: 'hugo@empresa.com' }, { 'full address': 'srv.empresa.local:3390', username: 'hugo@empresa.com' }],
    [{ host: '192.168.0.10' }, { 'full address': '192.168.0.10:3389' }],
    [{ host: 'pc-01', user: 'administrador' }, { 'full address': 'pc-01:3389', username: 'administrador' }],
  ];
  for (const [input, expected] of cases) {
    for (const style of ['A', 'B']) {
      const r = await p0.evaluate(([c, s]) => { const u = window.stellma.rdpUri(c, s); const a = document.createElement('a'); a.href = u;
        let valid = true; try { new URL(u); } catch { valid = false; } return { u, valid, protocol: a.protocol }; }, [input, style]);
      ok(r.valid && r.protocol === 'rdp:', `opção ${style} é URL válida (${input.host}${input.user ? ', ' + input.user : ''})`, r.u);
      ok(JSON.stringify(parseRdp(r.u)) === JSON.stringify(expected), `opção ${style} leva os parâmetros certos`, JSON.stringify(parseRdp(r.u)));
    }
  }

  // ---------- 2. iPhone dentro do link publicado (iframe com sandbox) ----------
  for (const [label, url, frameFind] of [['arquivo aberto direto', '/stellma-web.html', null], ['dentro do link publicado (iframe)', '/frame', 'stellma-link']]) {
    console.log(`\n2. iPhone: ${label}`);
    const ctx = await b.newContext({ ...devices['iPhone 13'] });
    await ctx.addInitScript(CAPTURE);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base + url); await p.waitForTimeout(1200);
    const f = frameFind ? p.frames().find((x) => x.url().includes(frameFind)) : p.mainFrame();
    ok(!!f, 'página carregou');
    ok((await f.textContent('#osBadge')).includes('iPhone'), 'detecta iPhone');
    ok(await f.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem rolagem lateral');
    await f.click('[data-view=conn]');
    await f.fill('input[name=host]', '10.0.0.5'); await f.fill('input[name=user]', 'EMPRESA\\hugo');
    await f.tap('#connForm button[type=submit]'); await p.waitForTimeout(300);
    let opened = await f.evaluate(() => window.__opened);
    ok(opened.length === 1, 'tocar em Conectar abre um link rdp', JSON.stringify(opened));
    ok(opened[0] && opened[0].protocol === 'rdp:', 'o navegador reconhece o link como rdp:', JSON.stringify(opened[0]));
    ok(opened[0] && opened[0].activation !== false, 'abertura acontece dentro do toque do usuário');
    if (frameFind) ok(opened[0] && opened[0].target === '_blank', 'dentro da moldura, o link abre fora dela (nova aba)', JSON.stringify(opened[0]));
    else ok(opened[0] && opened[0].target === '', 'fora da moldura, abre na própria página');
    ok(opened[0] && parseRdp(opened[0].href).username === 'hugo' && parseRdp(opened[0].href).domain === 'EMPRESA', 'usuário e domínio corretos');
    const links = await f.$$eval('#connHint a', (as) => as.map((a) => ({ text: a.textContent, href: a.getAttribute('href'), protocol: a.protocol })));
    ok(links.length >= 4, 'mostra botões alternativos', JSON.stringify(links.map((l) => l.text)));
    for (const l of links) {
      await f.tap(`#connHint a:has-text("${l.text}")`);
      const last = (await f.evaluate(() => window.__opened)).slice(-1)[0];
      if (l.text.includes('Opção C')) ok(last && last.href === l.href, `"${l.text}" é tocável (formato oficial da Microsoft, o Safari pode recusar)`);
      else ok(last && last.href === l.href && last.protocol === 'rdp:', `"${l.text}" é tocável e válido`, JSON.stringify(last));
      if (frameFind) ok(last && last.target === '_blank', `"${l.text}" abre fora da moldura`);
    }
    ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
    await ctx.close();
  }

  // ---------- 3. Windows e Mac no computador ----------
  for (const [os, ua, plat] of [['Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', 'Win32'], ['Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', 'MacIntel']]) {
    console.log(`\n3. ${os} (arquivo no computador)`);
    const ctx = await b.newContext({ userAgent: ua, acceptDownloads: true });
    await ctx.addInitScript((pl) => Object.defineProperty(navigator, 'platform', { get: () => pl }), plat);
    const p = await ctx.newPage(); await p.goto(base + '/stellma-web.html'); await p.waitForTimeout(500);
    await p.click('[data-view=conn]'); await p.fill('input[name=host]', '10.0.0.5'); await p.fill('input[name=user]', 'EMPRESA\\hugo');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#connForm button[type=submit]')]);
    const txt = fs.readFileSync(await dl.path(), 'utf8');
    ok(dl.suggestedFilename().endsWith('.rdp') && txt.includes('full address:s:10.0.0.5') && txt.includes('username:s:EMPRESA\\hugo'), 'baixa arquivo .rdp correto');
    ok((await p.locator('#toolGrid .tile').count()) > 0, 'atalhos do sistema aparecem');
    await ctx.close();
  }

  // ---------- 4. Site do GitHub Pages no iPhone (sem moldura) ----------
  console.log('\n4. Site do GitHub Pages no iPhone');
  {
    const ctx = await b.newContext({ ...devices['iPhone 13'] }); await ctx.addInitScript(CAPTURE);
    const p = await ctx.newPage(); const bad = []; p.on('response', (r) => r.status() >= 400 && bad.push(r.url()));
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base + '/site/'); await p.waitForTimeout(800);
    ok((await p.textContent('#osBadge')).includes('iPhone'), 'abre e detecta iPhone');
    ok(await p.evaluate(() => !window.stellma.embedded), 'roda fora da moldura (links de app liberados)');
    const manifest = await p.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
    ok(manifest.name === 'Stellma' && manifest.display === 'standalone', 'manifest para Tela de Início');
    ok(await p.evaluate(async () => (await fetch(document.querySelector('link[rel=apple-touch-icon]').href)).ok), 'ícone do iPhone carrega');
    await p.click('[data-view=conn]'); await p.fill('input[name=host]', '10.0.0.5'); await p.fill('input[name=user]', 'EMPRESA\\hugo');
    await p.tap('#connForm button[type=submit]'); await p.waitForTimeout(300);
    const o = (await p.evaluate(() => window.__opened))[0];
    ok(o && o.protocol === 'rdp:' && o.target === '' && parseRdp(o.href)['full address'] === '10.0.0.5:3389', 'Conectar abre rdp: direto na página', JSON.stringify(o));
    ok(bad.length === 0 && errs.length === 0, 'sem erros', bad.concat(errs).join(' | '));
    await ctx.close();
  }

  await b.close(); srv.close();
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})();
