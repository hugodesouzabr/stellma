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

// Lê um arquivo .rdp nos mesmos campos do link (usuário DOMÍNIO\\nome separado; porta padrão 3389)
function parseRdpFile(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) { const m = line.match(/^([^:]+):[is]:(.*)$/); if (m) out[m[1]] = m[2]; }
  if (out['full address'] && !/:\d+$/.test(out['full address'])) out['full address'] += ':3389';
  if (out.username && out.username.includes('\\')) { const [d, u] = out.username.split('\\'); out.domain = d; out.username = u; }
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
  window.__opened = []; window.__shared = null; window.__files = []; window.__events = [];
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!(d && d.files && d.files.length) });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.__shared = await Promise.all(d.files.map(async (f) => ({ name: f.name, type: f.type, text: await f.text(), activation: navigator.userActivation ? navigator.userActivation.isActive : null }))); } });
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a');
    if (a && a.hasAttribute('download') && /^blob:/.test(a.href)) {
      const rec = { name: a.download, text: null, activation: navigator.userActivation ? navigator.userActivation.isActive : null };
      window.__files.push(rec); window.__events.push({ kind: 'file', rec });
      fetch(a.href).then((r) => r.text()).then((t) => { rec.text = t; });
    }
    if (a && /^(rdp|ssh|vnc|ms-|x-apple|itms-apps|shortcuts|https:\/\/www\.icloud\.com|[\w-]+\.shortcut$)/i.test(a.getAttribute('href') || '')) {
      e.preventDefault(); window.__events.push({ kind: 'link', href: a.getAttribute('href') });
      window.__opened.push({ href: a.getAttribute('href'), protocol: a.protocol, target: a.target, activation: navigator.userActivation ? navigator.userActivation.isActive : null });
    }
  }, true);
};

// Abre "+ Nova conexão" e preenche host e usuário digitado (sem credencial cadastrada)
// Abre "+ Servidor sem grupo" e preenche host e usuário digitado (sem credencial cadastrada)
async function quickConn(f, host, user) {
  await f.click('[data-view=conn]'); await f.click('#newServerBtn');
  await f.fill('#serverForm input[name=host]', host);
  await f.selectOption('#serverForm select[name=credentialId]', 'manual');
  await f.fill('#serverForm input[name=user]', user);
}

// iPhone em pé: o Stellma pede para girar. Gira (paisagem), espera abrir e volta para retrato.
async function rotateIfAsked(p) {
  if (!(await p.locator('#rotate').first().isVisible().catch(() => false)) && !(await p.frames().some(() => false))) {
    const fr = p.frames().find((f) => f !== p.mainFrame());
    if (!fr || !(await fr.locator('#rotate').isVisible().catch(() => false))) return false;
  }
  const v = p.viewportSize();
  await p.setViewportSize({ width: v.height, height: v.width }); await p.waitForTimeout(800);
  await p.setViewportSize(v); await p.waitForTimeout(200);
  return true;
}

(async () => {
  require('child_process').execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-web.js')]); // aceita pastas com espaço (C:\Claude IA)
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
    await quickConn(f, '10.0.0.5', 'EMPRESA\\hugo');
    if (frameFind) {
      await f.tap('#connectFromForm'); await p.waitForTimeout(300);
      ok(!(await f.isVisible('#rotate')), 'não pede para girar: abre o Windows App direto');
      let opened = await f.evaluate(() => window.__opened);
      ok(opened.length === 1, 'tocar em Conectar abre um link rdp', JSON.stringify(opened));
      ok(opened[0] && opened[0].protocol === 'rdp:', 'o navegador reconhece o link como rdp:', JSON.stringify(opened[0]));
      ok(opened[0] && opened[0].activation !== false, 'abertura acontece dentro do toque do usuário');
      if (frameFind) ok(opened[0] && opened[0].target === '_blank', 'dentro da moldura, o link abre fora dela (nova aba)', JSON.stringify(opened[0]));
      else ok(opened[0] && opened[0].target === '', 'fora da moldura, abre na própria página');
      ok(opened[0] && parseRdp(opened[0].href).username === 'hugo' && parseRdp(opened[0].href).domain === 'EMPRESA', 'usuário e domínio corretos');
      const links = await f.$$eval('#connHint a', (as) => as.map((a) => ({ text: a.textContent, href: a.getAttribute('href'), protocol: a.protocol })));
      ok(links.length >= 1, 'mostra o botão para abrir de novo', JSON.stringify(links.map((l) => l.text)));
      for (const l of links) {
        await f.tap(`#connHint a:has-text("${l.text}")`);
        const last = (await f.evaluate(() => window.__opened)).slice(-1)[0];
        ok(last && last.href === l.href && last.protocol === 'rdp:', `"${l.text}" é tocável e válido`, JSON.stringify(last));
        if (frameFind) ok(last && last.target === '_blank', `"${l.text}" abre fora da moldura`);
      }
    } else {
      // 1º Conectar: baixa o .rdp para o Windows App salvar (PC salvo abre na horizontal)
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }).catch(() => null), f.tap('#connectFromForm')]);
      await p.waitForTimeout(300);
      ok(!(await f.isVisible('#rotate')), 'não pede para girar');
      ok((await f.evaluate(() => window.__opened)).length === 0, 'não abre o link avulso (que entra na vertical)');
      const txt = dl ? require('fs').readFileSync(await dl.path(), 'utf8') : '';
      ok(dl && /\.rdp$/.test(dl.suggestedFilename()), 'Conectar já baixa o .rdp sozinho', dl && dl.suggestedFilename());
      ok(txt.includes('full address:s:10.0.0.5') && txt.includes('username:s:EMPRESA\\hugo'), 'o .rdp leva servidor e usuário', txt.split('\r\n').slice(0, 3).join(' | '));
      const fr = (await f.evaluate(() => window.__files))[0];
      ok(fr && fr.activation !== false, 'download acontece dentro do toque do usuário');
      ok((await f.locator('#connHint ol.steps li').count()) === 3, 'mostra os 3 passos curtos');
      ok((await f.getAttribute('#connHint a.open-files', 'href')) === 'shareddocuments://', 'botão abre o app Arquivos');
      ok((await f.getAttribute('#connHint a.store', 'href')) === 'itms-apps://apps.apple.com/app/id714464092', 'botão "Não tenho o Windows App" leva à App Store');
      const [dlBtn] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }).catch(() => null), f.tap('#connHint button.save-again')]);
      ok(!!dlBtn && /\.rdp$/.test(dlBtn.suggestedFilename()), 'botão "Baixar para o Windows App" baixa o .rdp');
      // sem confirmar, o próximo Conectar baixa de novo (não finge que salvou)
      const dlAgain = await Promise.all([p.waitForEvent('download', { timeout: 5000 }).catch(() => null), f.tap('#connectFromForm')]).then((x) => x[0]);
      ok(!!dlAgain, 'sem confirmar, Conectar baixa de novo');
      await f.tap('#connHint button.done-saved'); await p.waitForTimeout(200);
      // 2º Conectar: já salvo, não baixa de novo
      const dl2 = await Promise.all([p.waitForEvent('download', { timeout: 1500 }).catch(() => null), f.tap('#connectFromForm')]).then((x) => x[0]);
      await p.waitForTimeout(300);
      ok(!dl2, 'da segunda vez não baixa de novo');
      ok((await f.textContent('#connHint')).includes('já está salvo no Windows App'), 'avisa que já está salvo no Windows App');
      // Salvar de novo
      const [dl3] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }).catch(() => null), f.tap('#connHint button.save-again')]);
      ok(!!dl3, '"Salvar de novo no Windows App" baixa outra vez');
      // Abrir por link continua disponível
      await f.tap('#connHint button.via-link'); await p.waitForTimeout(300);
      const op = await f.evaluate(() => window.__opened);
      ok(op.length === 1 && op[0].protocol === 'rdp:' && parseRdp(op[0].href).username === 'hugo' && parseRdp(op[0].href).domain === 'EMPRESA', '"Abrir por link" abre o rdp: com usuário e domínio', JSON.stringify(op));
      ok(op[0] && op[0].activation !== false, 'link aberto dentro do toque');
      await p.waitForTimeout(2900);
      const op2 = await f.evaluate(() => window.__opened);
      ok(op2.length === 2 && op2[1].href === 'itms-apps://apps.apple.com/app/id714464092', 'sem Windows App instalado: abre a App Store no Windows App', JSON.stringify(op2.map((o) => o.href)));
      await f.evaluate(() => window.stellma.openRdp({ host: '10.0.0.5', user: 'hugo', viaLink: true })); await p.waitForTimeout(200);
      await f.evaluate(() => window.dispatchEvent(new Event('blur'))); await p.waitForTimeout(2900);
      ok((await f.evaluate(() => window.__opened)).length === 3, 'com o Windows App aberto: não manda para a App Store');

      // mudar uma opção pede salvar de novo
      await f.selectOption('#serverForm select[name=resolution]', 'full').catch(() => {});
      const [dl4] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }).catch(() => null), f.tap('#connectFromForm')]);
      ok(!!dl4, 'mudou a resolução: baixa de novo para atualizar no Windows App');
      // Atalho do iPhone: abre o .rdp direto no Windows App
      const n0 = (await f.evaluate(() => window.__opened)).length;
      await f.tap('#connHint button.use-shortcut'); await p.waitForTimeout(300);
      ok(await rotateIfAsked(p), '1ª conexão deste servidor em pé: pede para virar e abre sozinho ao virar');
      let sc = (await f.evaluate(() => window.__opened)).slice(n0);
      const scUrl = sc[0] && new URL(sc[0].href);
      ok(sc.length === 1 && sc[0].href.startsWith('shortcuts://run-shortcut?'), '"Já tenho o atalho" chama o atalho', JSON.stringify(sc.map((x) => x.href.slice(0, 60))));
      ok(scUrl && scUrl.searchParams.get('name') === 'StellMa Conectar' && scUrl.searchParams.get('input') === 'text', 'atalho certo, recebendo texto');
      ok(scUrl && scUrl.searchParams.get('text').includes('full address:s:10.0.0.5') && scUrl.searchParams.get('text').includes('username:s:EMPRESA\\hugo'), 'o atalho recebe servidor e usuário');
      const tx = scUrl ? scUrl.searchParams.get('text') : '';
      ok(!/prompt for credentials/.test(tx), 'não força pedir senha: o app usa a credencial salva');
      ok(/dynamic resolution:i:0/.test(tx) && /desktopwidth:i:(\d+)/.test(tx) && +tx.match(/desktopwidth:i:(\d+)/)[1] > +tx.match(/desktopheight:i:(\d+)/)[1] && !/screen mode|session bpp/.test(tx), 'no iPhone a tela vai fixa em paisagem, sem redimensionar', tx.replace(/\r\n/g, ' | '));
      ok(sc[0] && sc[0].activation !== false, 'atalho chamado dentro do toque');
      const dl5 = await Promise.all([p.waitForEvent('download', { timeout: 1500 }).catch(() => null), f.tap('#connectFromForm')]).then((x) => x[0]);
      await p.waitForTimeout(300); await rotateIfAsked(p);
      sc = (await f.evaluate(() => window.__opened)).slice(n0);
      ok(!dl5 && sc.length === 2 && sc[1].href.startsWith('shortcuts://'), 'depois disso, Conectar vai direto pelo atalho (sem baixar arquivo)');
      ok(await f.isVisible('#connHint button.no-shortcut'), 'opção para voltar ao arquivo');
      const [dl6] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }).catch(() => null), f.tap('#connHint button.no-shortcut')]);
      ok(!!dl6 && !(await f.evaluate(() => window.stellma.shortcut.ready())), '"Sem atalho" volta a baixar o arquivo');
    }
    ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
    await ctx.close();
  }

  // ---------- 3. Windows e Mac no computador ----------
  for (const [os, ua, plat] of [['Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', 'Win32'], ['Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', 'MacIntel']]) {
    console.log(`\n3. ${os} (arquivo no computador)`);
    const ctx = await b.newContext({ userAgent: ua, acceptDownloads: true });
    await ctx.addInitScript((pl) => { Object.defineProperty(navigator, 'platform', { get: () => pl }); localStorage.setItem('stellma.winDirect', 'rdp'); }, plat);
    const p = await ctx.newPage(); await p.goto(base + '/stellma-web.html'); await p.waitForTimeout(500);
    await quickConn(p, '10.0.0.5', 'EMPRESA\\hugo');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#connectFromForm')]);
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
    const ver = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'version.json'), 'utf8')).v;
    ok(await p.evaluate((v) => window.STELLMA_VERSION === v, ver) && (await p.textContent('#appVersion')) === 'v' + ver, 'mostra a versão publicada (' + ver + ')');
    ok(!p.url().includes('?v='), 'versão em dia: não recarrega');
    ok(manifest.name === 'Stellma' && (await p.title()) === 'Stellma' && (await p.textContent('.app-name')) === 'Stellma' && manifest.display === 'standalone', 'nome Stellma no título, na marca e na Tela de Início');
    ok(await p.evaluate(async () => (await fetch(document.querySelector('link[rel=apple-touch-icon]').href)).ok), 'ícone do iPhone carrega');
    await quickConn(p, '10.0.0.5', 'EMPRESA\\hugo');
    ok(await p.evaluate(async () => { const r = await fetch('stellma-conectar.shortcut'); const b = new Uint8Array(await r.arrayBuffer()); return r.ok && String.fromCharCode(...b.slice(0, 4)) === 'AEA1'; }), 'atalho assinado publicado no site');
    await p.tap('#connectFromForm'); await p.waitForTimeout(300);
    let o4 = await p.evaluate(() => window.__opened);
    const expectInstall = fs.existsSync(path.join(__dirname, '..', 'shortcut', 'icloud-url.txt')) ? fs.readFileSync(path.join(__dirname, '..', 'shortcut', 'icloud-url.txt'), 'utf8').trim() : 'stellma-conectar.shortcut';
    ok(o4.length === 1 && o4[0].href === expectInstall, '1º Conectar oferece "Adicionar Atalho"', JSON.stringify(o4.map((x) => x.href)));
    await p.tap('#connectFromForm'); await p.waitForTimeout(300);
    ok(await p.isVisible('#rotate') && (await p.evaluate(() => window.__opened)).length === 1, '1ª conexão do servidor com o celular em pé: pede para virar e ainda não abre');
    ok(!(await p.isVisible('#rotateAnyway')) && await p.isVisible('#rotateCancel'), 'só dá para virar ou cancelar (sem "abrir na vertical")');
    ok(await p.evaluate(() => { const m = getComputedStyle(document.querySelector('.rotate-card')).transform; const a = new DOMMatrix(m); return Math.abs(a.a) < 0.01 && Math.abs(Math.abs(a.b) - 1) < 0.01; }), 'em pé, a tela já aparece deitada (girada 90°), obrigando a virar');
    await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(800);
    o4 = await p.evaluate(() => window.__opened);
    ok(!(await p.isVisible('#rotate')), 'ao virar, a tela some sozinha');
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(200);
    ok(o4.length === 2 && o4[1].href.startsWith('shortcuts://run-shortcut?name=StellMa%20Conectar') && parseRdpFile(new URL(o4[1].href).searchParams.get('text'))['full address'] === '10.0.0.5:3389', 'depois Conectar abre direto pelo atalho', o4[1] && o4[1].href.slice(0, 80));
    await p.tap('#connectFromForm'); await p.waitForTimeout(400);
    ok(await p.isVisible('#rotate') && (await p.evaluate(() => window.__opened)).length === 2, 'de novo em pé no mesmo servidor: a tela aparece deitada de novo (a sessão no servidor pode ter terminado)');
    await rotateIfAsked(p);
    o4 = await p.evaluate(() => window.__opened);
    ok(!(await p.isVisible('#rotate')) && o4.length === 3 && o4[2].href.startsWith('shortcuts://'), 'ao virar, conecta sozinho');
    await p.fill('#serverForm input[name=host]', '10.1.10.9'); await p.tap('#connectFromForm'); await p.waitForTimeout(300);
    ok(await p.isVisible('#rotate'), 'servidor novo em pé: tela deitada');
    await p.tap('#rotateCancel'); await p.waitForTimeout(200);
    ok(!(await p.isVisible('#rotate')) && (await p.evaluate(() => window.__opened)).length === 3, 'Cancelar fecha sem abrir nada');
    await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(300);
    await p.tap('#connectFromForm'); await p.waitForTimeout(400);
    ok(!(await p.isVisible('#rotate')) && (await p.evaluate(() => window.__opened)).length === 4, 'já na horizontal: abre direto, sem pedir nada');
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('stellma.landscapeDone')).join(',')) === '10.0.0.5:3389,10.1.10.9:3389', 'lembra os servidores já abertos na horizontal');
    await p.setViewportSize({ width: 390, height: 844 });
    ok(bad.length === 0 && errs.length === 0, 'sem erros', bad.concat(errs).join(' | '));
    await ctx.close();
  }

  // ---------- 4a. Versão antiga em cache recarrega sozinha ----------
  console.log('\n4a. iPhone com a página antiga em cache');
  {
    const ctx = await b.newContext({ ...devices['iPhone 13'] });
    const p = await ctx.newPage(); let hits = 0;
    await p.route('**/version.json*', (r) => { hits++; r.fulfill({ contentType: 'application/json', body: JSON.stringify({ v: 'nova123' }) }); });
    await p.goto(base + '/site/'); await p.waitForTimeout(1500);
    ok(p.url().includes('?v=nova123'), 'havendo versão nova, recarrega sozinha buscando a nova', p.url());
    ok(hits === 2 && await p.evaluate(() => !!window.stellma), 'recarrega uma vez só (sem ficar em ciclo)', 'consultas: ' + hits);
    await ctx.close();
  }

  // ---------- 4b. Primeira vez com o link do atalho configurado ----------
  console.log('\n4b. iPhone: instala o atalho na primeira vez');
  {
    const ctx = await b.newContext({ ...devices['iPhone 13'] }); await ctx.addInitScript(CAPTURE);
    await ctx.addInitScript(() => { window.STELLMA_CONFIG = { shortcutUrl: 'https://www.icloud.com/shortcuts/teste123' }; });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base + '/site/'); await p.waitForTimeout(500);
    await quickConn(p, '10.0.0.5', 'EMPRESA\\hugo');
    await p.tap('#connectFromForm'); await p.waitForTimeout(300);
    let op = await p.evaluate(() => window.__opened);
    ok(op.length === 1 && op[0].href === 'https://www.icloud.com/shortcuts/teste123', '1º Conectar abre "Adicionar Atalho"', JSON.stringify(op.map((o) => o.href)));
    ok((await p.textContent('#connHint')).includes('Adicionar Atalho'), 'explica o único toque: Adicionar Atalho');
    await p.tap('#connectFromForm'); await p.waitForTimeout(300);
    await rotateIfAsked(p);
    op = await p.evaluate(() => window.__opened);
    ok(op.length === 2 && op[1].href.startsWith('shortcuts://run-shortcut?name=StellMa%20Conectar&input=text&text=full%20address'), '2º Conectar já abre pelo atalho', op[1] && op[1].href.slice(0, 90));
    ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
    await ctx.close();
  }

  // ---------- 5. Árvore: grupos > servidores, credenciais sem amarrar ----------
  console.log('\n5. Árvore de grupos e servidores, credenciais e opções');
  let savedData;
  {
    const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['clipboard-read', 'clipboard-write'] });
    await ctx.addInitScript(CAPTURE);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base + '/site/'); await p.waitForTimeout(500);
    await p.click('[data-view=conn]');
    const clip = () => p.evaluate(() => navigator.clipboard.readText());
    const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('stellma.connections') || 'null'));
    const lastRdp = async () => { const e = (await p.evaluate(() => window.__events)).slice(-1)[0];
      if (e.kind === 'file') return parseRdpFile(e.rec.text);
      if (e.href.startsWith('shortcuts://')) return parseRdpFile(new URL(e.href).searchParams.get('text'));
      return parseRdp(e.href); };
    // cada Conectar como se fosse a primeira vez no aparelho (o iPhone baixa o .rdp para salvar no Windows App)
    const connRow = async (name) => { await p.evaluate(() => { localStorage.removeItem('stellma.savedInApp'); localStorage.setItem('stellma.shortcut', 'ready'); }); await row(name).getByRole('button', { name: 'Conectar' }).tap(); await p.waitForTimeout(400); await rotateIfAsked(p); };
    const row = (name) => p.locator('#tree .node.server', { hasText: name });
    const groupHead = (name) => p.locator('#tree .node.group', { hasText: name });

    async function newCred(name, user, domain, pwd, scope = 'individual') {
      await p.click('#newCredBtn');
      await p.fill('#credForm input[name=name]', name); await p.selectOption('#credForm select[name=scope]', scope);
      await p.fill('#credForm input[name=user]', user); await p.fill('#credForm input[name=domain]', domain);
      if (pwd) await p.fill('#credForm input[name=password]', pwd);
      await p.click('#credForm button[type=submit]'); await p.waitForTimeout(300);
    }
    await newCred('Admin GTO', 'admin', 'GTO', 'S3nha!GTO', 'group');
    ok(await p.isVisible('#vaultForm') && await p.isVisible('#vaultConfirmRow'), 'primeira senha guardada pede para criar a senha mestra');
    await p.fill('#vaultForm input[name=master]', 'mestra123'); await p.fill('#vaultForm input[name=confirm]', 'mestra123');
    await p.click('#vaultForm button[type=submit]'); await p.waitForTimeout(900);
    ok(!(await p.isVisible('#sheet')), 'painel fecha depois de salvar');
    await newCred('Hugo', 'hugo', 'EMPRESA', '');
    await newCred('Suporte', 'suporte', 'XYZ', '', 'group');
    let d = await stored();
    const id = (n) => d.credentials.find((c) => c.name === n).id;
    ok(d.credentials.length === 3 && !JSON.stringify(d).includes('S3nha!GTO') && !JSON.stringify(d).includes('mestra123'), '3 credenciais salvas, nenhuma senha em texto puro');

    // Grupo GTO com credencial padrão
    await p.click('#newGroupBtn');
    await p.fill('#groupForm input[name=name]', 'Grupo GTO'); await p.selectOption('#groupForm select[name=credentialId]', id('Admin GTO'));
    await p.click('#groupForm button[type=submit]'); await p.waitForTimeout(200);
    ok(await groupHead('Grupo GTO').isVisible(), 'grupo "Grupo GTO" aparece na árvore');

    // + no grupo: 10.1.10.1 com outra credencial
    await groupHead('Grupo GTO').getByRole('button', { name: /Adicionar servidor/ }).click();
    ok(await p.isVisible('#serverForm') && (await p.textContent('#serverTitle')).includes('Grupo GTO'), 'o + do grupo abre um servidor novo dentro dele');
    const firstOpt = await p.$eval('#serverForm select[name=credentialId]', (s) => s.options[s.selectedIndex].textContent);
    ok(firstOpt.includes('Padrão do grupo: Admin GTO'), 'servidor novo já vem com a credencial padrão do grupo');
    await p.fill('#serverForm input[name=name]', 'SRV01'); await p.fill('#serverForm input[name=host]', '10.1.10.1');
    await p.selectOption('#serverForm select[name=credentialId]', id('Hugo'));
    await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(200);
    // + no grupo: 10.1.10.2 mantendo a padrão
    await groupHead('Grupo GTO').getByRole('button', { name: /Adicionar servidor/ }).click();
    await p.fill('#serverForm input[name=host]', '10.1.10.2');
    await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(200);
    ok(await row('SRV01').locator('.credtag').textContent() === 'Hugo · EMPRESA\\hugo', 'SRV01 mostra a credencial escolhida');
    ok((await row('10.1.10.2').locator('.credtag').textContent()).includes('(padrão do grupo)'), '10.1.10.2 mostra que usa a padrão do grupo');

    // Empresa xyz: ADDDS01 e ADDDS02 com descrição, porta, resolução e opções
    await p.click('#newGroupBtn'); await p.fill('#groupForm input[name=name]', 'Empresa xyz'); await p.click('#groupForm button[type=submit]'); await p.waitForTimeout(200);
    await groupHead('Empresa xyz').getByRole('button', { name: /Adicionar servidor/ }).click();
    await p.fill('#serverForm input[name=name]', 'ADDDS01'); await p.fill('#serverForm input[name=host]', '10.1.2.1');
    await p.fill('#serverForm input[name=port]', '3390'); await p.selectOption('#serverForm select[name=resolution]', 'full');
    await p.selectOption('#serverForm select[name=credentialId]', id('Suporte'));
    await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(200);
    await groupHead('Empresa xyz').getByRole('button', { name: /Adicionar servidor/ }).click();
    await p.fill('#serverForm input[name=name]', 'ADDDS02'); await p.fill('#serverForm input[name=host]', '10.1.2.3');
    await p.selectOption('#serverForm select[name=resolution]', '1920x1080');
    await p.check('#serverForm input[name=multimon]'); await p.check('#serverForm input[name=drives]'); await p.check('#serverForm input[name=admin]');
    await p.selectOption('#serverForm select[name=audio]', 'remote'); await p.fill('#serverForm input[name=gateway]', 'rdgw.xyz.com.br');
    await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(200);
    // subgrupo
    await groupHead('Empresa xyz').getByRole('button', { name: /Criar subgrupo/ }).click();
    await p.fill('#groupForm input[name=name]', 'Filial Sul'); await p.click('#groupForm button[type=submit]'); await p.waitForTimeout(200);
    await groupHead('Filial Sul').getByRole('button', { name: /Adicionar servidor/ }).click();
    await p.fill('#serverForm input[name=name]', 'FS-APP'); await p.fill('#serverForm input[name=host]', '10.1.3.10');
    await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(200);

    d = await stored();
    const gto = d.groups.find((g) => g.name === 'Grupo GTO'), xyz = d.groups.find((g) => g.name === 'Empresa xyz'), sul = d.groups.find((g) => g.name === 'Filial Sul');
    ok(sul.parentId === xyz.id, 'subgrupo "Filial Sul" fica dentro de "Empresa xyz"');
    const order = await p.$$eval('#tree .node:not(.empty) .meta strong', (els) => els.map((e) => e.textContent));
    ok(JSON.stringify(order) === JSON.stringify(['Grupo GTO', 'SRV01', '10.1.10.2', 'Empresa xyz', 'ADDDS01', 'ADDDS02', 'Filial Sul', 'FS-APP']), 'árvore na ordem certa', JSON.stringify(order));
    ok((await groupHead('Empresa xyz').locator('.credtag').textContent()).startsWith('3 servidores'), 'contagem do grupo inclui subgrupos');
    const a2 = d.connections.find((c) => c.name === 'ADDDS02');
    ok(a2.resolution === '1920x1080' && a2.multimon && a2.drives && a2.admin && a2.audio === 'remote' && a2.gateway === 'rdgw.xyz.com.br', 'opções do ADDDS02 salvas');

    // Conectar: cada servidor com a sua credencial
    await connRow('SRV01');
    let q = await lastRdp();
    ok(q['full address'] === '10.1.10.1:3389' && q.username === 'hugo' && q.domain === 'EMPRESA', 'SRV01 conecta com a credencial Hugo', JSON.stringify(q));
    ok(await p.locator('#listHint button.run-again').isVisible() && await p.locator('#listHint button.run-again').evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'Conectar na árvore mostra o resultado na tela');
    await connRow('10.1.10.2');
    q = await lastRdp();
    ok(q.username === 'admin' && q.domain === 'GTO', '10.1.10.2 conecta com a padrão do grupo (Admin GTO)');
    ok((await clip()) === 'S3nha!GTO', 'senha da credencial copiada ao conectar');
    await connRow('ADDDS02');
    q = await lastRdp();
    ok(q['full address'] === '10.1.2.3:3389' && !q.username, 'ADDDS02 sem credencial no grupo não herda outra');
    ok(q.audiomode === '1' && q.gatewayhostname === 'rdgw.xyz.com.br', 'no iPhone o .rdp leva som e gateway', JSON.stringify(q));
    await connRow('FS-APP');
    ok(!(await lastRdp()).username, 'subgrupo sem credencial e grupo de cima sem credencial: conecta sem usuário');

    // Trocar a padrão do grupo não muda quem escolheu outra
    await groupHead('Grupo GTO').getByRole('button', { name: 'Editar' }).click();
    await p.selectOption('#groupForm select[name=credentialId]', id('Suporte')); await p.click('#groupForm button[type=submit]'); await p.waitForTimeout(200);
    await connRow('10.1.10.2');
    ok((await lastRdp()).username === 'suporte', 'trocar a padrão do grupo muda quem usa a padrão');
    await connRow('SRV01');
    ok((await lastRdp()).username === 'hugo', 'SRV01 continua com a credencial dele (não fica amarrado)');
    // Duplicar direto na lista: copia tudo e abre a cópia para trocar o IP
    const before = (await stored()).connections.length;
    await row('SRV01').getByRole('button', { name: 'Duplicar' }).first().tap(); await p.waitForTimeout(300);
    ok(await p.isVisible('#serverForm') && (await p.inputValue('#serverForm input[name=name]')).includes('(cópia)'), 'Duplicar na lista abre a cópia');
    await p.fill('#serverForm input[name=name]', 'GTO-109'); await p.fill('#serverForm input[name=host]', '10.1.10.9'); await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(300);
    const st = await stored(); const orig = st.connections.find((c) => c.host === '10.1.10.1'); const cp = st.connections.find((c) => c.host === '10.1.10.9');
    ok(st.connections.length === before + 1 && cp && orig && cp.credentialId === orig.credentialId && cp.resolution === orig.resolution && cp.groupId === orig.groupId, 'cópia com IP novo mantém credencial, grupo e opções', JSON.stringify(cp));
    await connRow('GTO-109');
    q = await lastRdp();
    ok(q['full address'] === '10.1.10.9:3389' && q.username === 'hugo' && q.domain === 'EMPRESA', 'a cópia conecta igual ao original, só com o IP novo', JSON.stringify(q));

    // Editar servidor: voltar para a padrão do grupo
    await row('SRV01').locator('.node-main').click();
    await p.selectOption('#serverForm select[name=credentialId]', '');
    await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(200);
    ok((await row('SRV01').locator('.credtag').textContent()).includes('Suporte'), 'editar o servidor e voltar para a padrão do grupo funciona');

    // Recolher / expandir e buscar
    await groupHead('Grupo GTO').locator('.node-main').click(); await p.waitForTimeout(100);
    ok(!(await row('SRV01').isVisible()), 'tocar no grupo recolhe');
    await groupHead('Grupo GTO').locator('.node-main').click(); await p.waitForTimeout(100);
    ok(await row('SRV01').isVisible(), 'tocar de novo expande');
    await p.fill('#treeSearch', 'addds02');
    const found = await p.$$eval('#tree .node.server .meta strong', (els) => els.map((e) => e.textContent));
    ok(JSON.stringify(found) === '["ADDDS02"]', 'busca acha só o ADDDS02', JSON.stringify(found));
    await p.fill('#treeSearch', '');

    // Nova credencial criada de dentro do servidor
    await groupHead('Grupo GTO').getByRole('button', { name: /Adicionar servidor/ }).click();
    await p.fill('#serverForm input[name=host]', '10.1.10.3');
    await p.selectOption('#serverForm select[name=credentialId]', '__new');
    ok(await p.isVisible('#credForm'), '"+ Nova credencial…" abre o cadastro por cima do servidor');
    await p.fill('#credForm input[name=name]', 'Operador'); await p.fill('#credForm input[name=user]', 'op');
    await p.click('#credForm button[type=submit]'); await p.waitForTimeout(300);
    ok(await p.isVisible('#serverForm') && (await p.$eval('#serverForm select[name=credentialId]', (s) => s.options[s.selectedIndex].textContent)).startsWith('Operador'), 'volta ao servidor com a nova credencial já escolhida');
    await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(200);

    // Recarregar: tudo salvo; senha só com a senha mestra
    await p.reload(); await p.waitForTimeout(500); await p.click('[data-view=conn]');
    ok((await p.locator('#tree .node.server').count()) === 7, 'tudo continua salvo após recarregar (inclui a cópia)');
    await p.evaluate(() => navigator.clipboard.writeText('-'));
    await p.locator('#credList .conn', { hasText: 'Admin GTO' }).getByRole('button', { name: 'Copiar senha' }).click();
    ok(await p.isVisible('#vaultForm') && !(await p.isVisible('#vaultConfirmRow')), 'após recarregar, pede a senha mestra');
    await p.fill('#vaultForm input[name=master]', 'errada'); await p.click('#vaultForm button[type=submit]'); await p.waitForTimeout(900);
    ok((await clip()) === '-', 'senha mestra errada não libera nada');
    await p.fill('#vaultForm input[name=master]', 'mestra123'); await p.click('#vaultForm button[type=submit]'); await p.waitForTimeout(1200);
    ok((await clip()) === 'S3nha!GTO', 'senha mestra certa copia a senha');

    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem rolagem lateral no iPhone');
    await p.screenshot({ path: '/tmp/claude-0/shots/tree-iphone.png', fullPage: true });
    await row('ADDDS02').locator('.node-main').click(); await p.waitForTimeout(200);
    await p.screenshot({ path: '/tmp/claude-0/shots/server-iphone.png' });
    savedData = await stored();
    ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
    await ctx.close();
  }

  // ---------- 6. Arquivo .rdp com as opções (Windows) ----------
  console.log('\n6. Opções no arquivo .rdp (Windows)');
  {
    const ctx = await b.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', acceptDownloads: true });
    await ctx.addInitScript((d) => { Object.defineProperty(navigator, 'platform', { get: () => 'Win32' }); localStorage.setItem('stellma.winDirect', 'rdp'); if (!sessionStorage.getItem('seeded')) { localStorage.setItem('stellma.connections', d); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(savedData));
    const p = await ctx.newPage(); await p.goto(base + '/site/'); await p.waitForTimeout(500); await p.click('[data-view=conn]');
    const rdpOf = async (name) => {
      const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('#tree .node.server', { hasText: name }).getByRole('button', { name: 'Conectar' }).click()]);
      return fs.readFileSync(await dl.path(), 'utf8');
    };
    let t = await rdpOf('ADDDS02');
    ok(['full address:s:10.1.2.3', 'screen mode id:i:1', 'desktopwidth:i:1920', 'desktopheight:i:1080', 'use multimon:i:1', 'drivestoredirect:s:*', 'administrative session:i:1', 'audiomode:i:1', 'gatewayhostname:s:rdgw.xyz.com.br'].every((x) => t.includes(x)), 'ADDDS02: 1920×1080, monitores, discos, admin, som, gateway', t);
    t = await rdpOf('ADDDS01');
    ok(t.includes('full address:s:10.1.2.1:3390') && t.includes('screen mode id:i:2') && t.includes('username:s:XYZ\\suporte'), 'ADDDS01: porta 3390, tela cheia, credencial Suporte');
    t = await rdpOf('SRV01');
    ok(t.includes('smart sizing:i:1') && t.includes('dynamic resolution:i:1') && t.includes('username:s:XYZ\\suporte'), 'SRV01: Ajustar à janela (Fit) e padrão do grupo');
    await ctx.close();
  }

  // ---------- 7. Dados da versão anterior ----------
  console.log('\n7. Dados salvos na versão anterior');
  {
    const ctx = await b.newContext({ ...devices['iPhone 13'] });
    const old = { version: 2, groups: [{ id: 'g1', name: 'Filial Centro', credentialId: 'c1' }], credentials: [{ id: 'c1', name: 'Admin', scope: 'group', user: 'admin', domain: 'F', secret: null }],
      connections: [{ id: 'a', name: 'Caixa 01', type: 'rdp', host: '10.0.1.11', groupId: 'g1', credentialId: '', fullscreen: true }, { id: 'b', name: 'Antigo', type: 'rdp', host: '10.9.9.9', user: 'X\\y' }] };
    await ctx.addInitScript((d) => localStorage.setItem('stellma.connections', d), JSON.stringify(old));
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base + '/site/'); await p.waitForTimeout(500); await p.click('[data-view=conn]');
    const names = await p.$$eval('#tree .meta strong', (els) => els.map((e) => e.textContent));
    ok(JSON.stringify(names) === JSON.stringify(['Filial Centro', 'Caixa 01', 'Antigo']), 'grupos e favoritos antigos aparecem na árvore', JSON.stringify(names));
    ok((await p.locator('.node.server', { hasText: 'Antigo' }).locator('.credtag').textContent()) === 'X\\y', 'usuário digitado antigo continua');
    ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
    await ctx.close();
  }

  await b.close(); srv.close();
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})();
