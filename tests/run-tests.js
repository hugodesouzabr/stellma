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

// Abre "+ Nova conexão" e preenche host e usuário digitado (sem credencial cadastrada)
async function quickConn(f, host, user) {
  await f.click('[data-view=conn]'); await f.click('#newConnBtn');
  await f.fill('#connForm input[name=host]', host);
  await f.selectOption('#connForm select[name=credentialId]', 'manual');
  await f.fill('#connForm input[name=user]', user);
}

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
    await quickConn(f, '10.0.0.5', 'EMPRESA\\hugo');
    await f.tap('#connectNowBtn'); await p.waitForTimeout(300);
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
    await quickConn(p, '10.0.0.5', 'EMPRESA\\hugo');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#connectNowBtn')]);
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
    await quickConn(p, '10.0.0.5', 'EMPRESA\\hugo');
    await p.tap('#connectNowBtn'); await p.waitForTimeout(300);
    const o = (await p.evaluate(() => window.__opened))[0];
    ok(o && o.protocol === 'rdp:' && o.target === '' && parseRdp(o.href)['full address'] === '10.0.0.5:3389', 'Conectar abre rdp: direto na página', JSON.stringify(o));
    ok(bad.length === 0 && errs.length === 0, 'sem erros', bad.concat(errs).join(' | '));
    await ctx.close();
  }

  // ---------- 5. Credenciais e grupos ----------
  console.log('\n5. Credenciais (individual e de grupo) e grupos de conexões');
  {
    const ctx = await b.newContext({ ...devices['iPhone 13'], permissions: ['clipboard-read', 'clipboard-write'] });
    await ctx.addInitScript(CAPTURE);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base + '/site/'); await p.waitForTimeout(500);
    await p.click('[data-view=conn]');
    const clip = () => p.evaluate(() => navigator.clipboard.readText());
    const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('stellma.connections') || 'null'));

    // credencial de grupo com senha (cria a senha mestra)
    await p.click('#newCredBtn');
    await p.fill('#credForm input[name=name]', 'Admin Filial'); await p.selectOption('#credForm select[name=scope]', 'group');
    await p.fill('#credForm input[name=user]', 'admin'); await p.fill('#credForm input[name=domain]', 'FILIAL');
    await p.fill('#credForm input[name=password]', 'S3nha!Forte');
    await p.click('#credForm button[type=submit]');
    ok(await p.isVisible('#vaultForm') && await p.isVisible('#vaultConfirmRow'), 'primeira senha pede para criar a senha mestra');
    await p.fill('#vaultForm input[name=master]', 'mestra123'); await p.fill('#vaultForm input[name=confirm]', 'mestra123');
    await p.click('#vaultForm button[type=submit]'); await p.waitForTimeout(800);
    let d = await stored();
    ok(d.credentials.length === 1 && d.credentials[0].secret && d.vault, 'credencial salva com senha criptografada');
    ok(!JSON.stringify(d).includes('S3nha!Forte') && !JSON.stringify(d).includes('mestra123'), 'nenhuma senha em texto puro no armazenamento');

    // credencial individual sem senha
    await p.click('#newCredBtn');
    await p.fill('#credForm input[name=name]', 'Hugo'); await p.fill('#credForm input[name=user]', 'EMPRESA\\hugo');
    await p.click('#credForm button[type=submit]'); await p.waitForTimeout(300);
    d = await stored();
    const hugo = d.credentials.find((c) => c.name === 'Hugo'); const admin = d.credentials.find((c) => c.name === 'Admin Filial');
    ok(hugo && hugo.user === 'hugo' && hugo.domain === 'EMPRESA' && hugo.scope === 'individual', 'credencial individual separa DOMINIO\\usuario');

    // grupo de conexões em lote, vinculado à credencial de grupo
    await p.click('#newConnBtn'); await p.locator('#connForm .seg label', { hasText: 'Grupo de conexões' }).click();
    await p.fill('#connForm input[name=groupName]', 'Filial Centro');
    await p.selectOption('#connForm select[name=groupCredentialId]', admin.id);
    await p.fill('#connForm textarea[name=batchList]', 'Caixa 01; 10.0.1.11\nCaixa 02; 10.0.1.12:3390\n10.0.1.20');
    await p.click('#saveConnBtn'); await p.waitForTimeout(300);
    d = await stored();
    const g = d.groups.find((x) => x.name === 'Filial Centro');
    const inGroup = d.connections.filter((c) => c.groupId === g.id);
    ok(g && g.credentialId === admin.id && inGroup.length === 3, 'grupo criado com 3 conexões e credencial do grupo');
    ok(inGroup.every((c) => c.credentialId === '') && inGroup[1].port === '3390' && inGroup[2].name === '10.0.1.20', 'conexões herdam a credencial do grupo, porta e nome lidos certo');
    ok((await p.locator('details.group .conn').count()) === 3, 'grupo aparece com as 3 conexões');

    // linha inválida no lote é recusada
    await p.click('#newConnBtn'); await p.locator('#connForm .seg label', { hasText: 'Grupo de conexões' }).click();
    await p.fill('#connForm input[name=groupName]', 'Ruim'); await p.fill('#connForm textarea[name=batchList]', 'x; host com espaço');
    await p.click('#saveConnBtn'); await p.waitForTimeout(200);
    ok((await stored()).groups.length === 1, 'lote com host inválido não cria grupo');
    await p.click('#cancelConnBtn');

    // conexão individual vinculada a credencial já cadastrada
    await p.click('#newConnBtn');
    ok(!(await p.isVisible('#connForm textarea[name=batchList]')) && await p.isVisible('#connForm input[name=host]'), 'modo individual esconde os campos de lote');
    await p.screenshot({ path: '/tmp/claude-0/shots/form-iphone.png' });
    await p.fill('#connForm input[name=name]', 'Servidor ERP'); await p.fill('#connForm input[name=host]', 'erp.empresa.local');
    await p.selectOption('#connForm select[name=credentialId]', hugo.id);
    await p.click('#saveConnBtn'); await p.waitForTimeout(200);
    d = await stored();
    const erp = d.connections.find((c) => c.name === 'Servidor ERP');
    ok(erp && erp.credentialId === hugo.id && !erp.groupId, 'conexão individual vinculada à credencial "Hugo"');

    // conexão nova dentro do grupo existente, herdando a credencial
    await p.click('#newConnBtn');
    await p.fill('#connForm input[name=host]', '10.0.1.30');
    await p.selectOption('#connForm select[name=groupId]', g.id);
    const opt0 = await p.$eval('#connForm select[name=credentialId]', (s) => s.options[0].textContent);
    ok(opt0.includes('Usar a do grupo (Admin Filial)'), 'no grupo, a primeira opção é usar a credencial do grupo');
    await p.click('#saveConnBtn'); await p.waitForTimeout(200);
    ok((await stored()).connections.filter((c) => c.groupId === g.id).length === 4, 'conexão adicionada ao grupo');

    // conectar pelo grupo: link rdp com usuário/domínio da credencial do grupo + senha copiada
    await p.locator('details.group .conn', { hasText: 'Caixa 02' }).getByRole('button', { name: 'Conectar' }).tap();
    await p.waitForTimeout(400);
    let o = (await p.evaluate(() => window.__opened)).slice(-1)[0];
    let q = o && parseRdp(o.href);
    ok(q && q['full address'] === '10.0.1.12:3390' && q.username === 'admin' && q.domain === 'FILIAL', 'Conectar no grupo usa a credencial do grupo', JSON.stringify(q));
    ok((await clip()) === 'S3nha!Forte', 'senha copiada automaticamente ao conectar');

    // conectar a conexão individual
    await p.locator('.conn', { hasText: 'Servidor ERP' }).getByRole('button', { name: 'Conectar' }).tap(); await p.waitForTimeout(300);
    q = parseRdp((await p.evaluate(() => window.__opened)).slice(-1)[0].href);
    ok(q.username === 'hugo' && q.domain === 'EMPRESA', 'Conectar na individual usa a credencial vinculada');

    // trocar a credencial do grupo muda todas as conexões do grupo
    await p.selectOption('details.group .groupbar select', hugo.id); await p.waitForTimeout(200);
    await p.locator('details.group .conn', { hasText: 'Caixa 01' }).getByRole('button', { name: 'Conectar' }).tap(); await p.waitForTimeout(300);
    q = parseRdp((await p.evaluate(() => window.__opened)).slice(-1)[0].href);
    ok(q.username === 'hugo' && q.domain === 'EMPRESA', 'trocar a credencial do grupo vale para todas as conexões dele');
    await p.selectOption('details.group .groupbar select', admin.id); await p.waitForTimeout(200);

    // recarregar: dados ficam, senhas bloqueadas até digitar a senha mestra
    await p.reload(); await p.waitForTimeout(500); await p.click('[data-view=conn]');
    ok((await p.locator('details.group .conn').count()) === 4 && (await p.locator('#credList .conn').count()) === 2, 'tudo continua salvo após recarregar');
    await p.evaluate(() => navigator.clipboard.writeText('-'));
    await p.locator('#credList .conn', { hasText: 'Admin Filial' }).getByRole('button', { name: 'Copiar senha' }).click();
    ok(await p.isVisible('#vaultForm') && !(await p.isVisible('#vaultConfirmRow')), 'após recarregar, pede a senha mestra');
    await p.fill('#vaultForm input[name=master]', 'errada'); await p.click('#vaultForm button[type=submit]'); await p.waitForTimeout(800);
    ok((await clip()) === '-' && (await p.textContent('#toast')).includes('incorreta'), 'senha mestra errada não libera nada');
    await p.fill('#vaultForm input[name=master]', 'mestra123'); await p.click('#vaultForm button[type=submit]'); await p.waitForTimeout(1200);
    ok((await clip()) === 'S3nha!Forte', 'senha mestra certa copia a senha');

    // remover credencial: conexões voltam para "sem credencial" / herdar do grupo
    const credRow = p.locator('#credList .conn', { hasText: 'Hugo' });
    await credRow.getByRole('button', { name: 'Remover' }).click(); await credRow.getByRole('button', { name: 'Confirmar' }).click(); await p.waitForTimeout(200);
    d = await stored();
    ok(d.credentials.length === 1 && d.connections.find((c) => c.name === 'Servidor ERP').credentialId === 'none', 'remover credencial desvincula as conexões (em dois toques)');

    // migração do formato antigo
    await p.evaluate(() => localStorage.setItem('stellma.connections', JSON.stringify([{ id: 1, name: 'Antigo', type: 'rdp', host: '10.9.9.9', user: 'X\\y' }])));
    await p.reload(); await p.waitForTimeout(500); await p.click('[data-view=conn]');
    ok((await p.locator('.conn', { hasText: 'Antigo' }).count()) === 1 && (await p.textContent('#connList')).includes('X\\y'), 'favoritos antigos continuam funcionando');

    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem rolagem lateral no iPhone');
    await p.screenshot({ path: '/tmp/claude-0/shots/creds-iphone.png', fullPage: true });
    ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
    await ctx.close();
  }

  await b.close(); srv.close();
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})();
