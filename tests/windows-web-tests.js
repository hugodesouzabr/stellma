// Testes da versão web no Windows (Edge e Chrome), sem instalar nada.
// Rodar: node tests/windows-web-tests.js   (gera o site antes com npm run build:web)
// Serve a pasta docs/ (o mesmo que o GitHub Pages publica) e simula um PC com Windows.
const { chromium, firefox } = require('playwright');
// STELLMA_ENGINES=chromium,firefox,msedge  -> motores de verdade (no Windows: Edge instalado e Firefox do Playwright).
// Padrão: chromium simulando Edge, Chrome e a identificação do Firefox.
const ENGINES = (process.env.STELLMA_ENGINES || 'chromium').split(',').map((x) => x.trim()).filter(Boolean);
const ON_WINDOWS = process.platform === 'win32';
const http = require('http'); const fs = require('fs'); const path = require('path');
const DOCS = path.join(__dirname, '..', 'docs');
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra); } };

const UAS = {
  Edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  Chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  // Firefox: aqui só o jeito como ele se apresenta (sem userAgentData); o motor de verdade é testado no Windows
  'Firefox (identificação)': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
};
// Registra os links de sistema (ms-settings:, windowsdefender: ...) em vez de abrir
const CAPTURE = () => {
  Object.defineProperty(navigator, 'platform', { get: () => 'Win32' });
  window.__opened = [];
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a');
    if (a && /^(rdp|ssh|vnc|ms-|windowsdefender|stellma)/i.test(a.getAttribute('href') || '')) { e.preventDefault(); window.__opened.push(a.getAttribute('href')); }
  }, true);
};

function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, resp) => {
      const f = path.join(DOCS, decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '') || 'index.html');
      if (!f.startsWith(DOCS) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { resp.statusCode = 404; return resp.end(); }
      resp.setHeader('content-type', f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream');
      fs.createReadStream(f).pipe(resp);
    }).listen(0, '127.0.0.1', () => res(srv));
  });
}

(async () => {
  require('child_process').execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-web.js')]); // aceita pastas com espaço (C:\Claude IA)
  const srv = await serve(); const base = `http://localhost:${srv.address().port}/`;
  const runs = [];
  for (const eng of ENGINES) {
    if (eng === 'chromium') { const b = await chromium.launch(); for (const [n, ua] of Object.entries(UAS)) runs.push([b, n, ua]); }
    if (eng === 'msedge') runs.push([await chromium.launch({ channel: 'msedge' }), 'Edge (de verdade)', null]);
    if (eng === 'firefox') runs.push([await firefox.launch({ firefoxUserPrefs: { 'dom.events.asyncClipboard.readText': true, 'dom.events.testing.asyncClipboard': true } }), 'Firefox (de verdade)', null]);
  }
  const b = runs[0][0];

  for (const [bb, browser, ua] of runs) {
    console.log(`\n${browser} no Windows`);
    const isFx = bb.browserType().name() === 'firefox';
    const ctx = await bb.newContext({ ...(ua ? { userAgent: ua } : {}), viewport: { width: 1366, height: 768 }, acceptDownloads: true, ...(isFx ? {} : { permissions: ['clipboard-read', 'clipboard-write'] }) });
    if (!ua && !ON_WINDOWS) throw new Error('Motores de verdade só no Windows');
    await ctx.addInitScript(CAPTURE);
    if (browser.startsWith('Firefox')) await ctx.addInitScript(() => { delete Navigator.prototype.userAgentData; });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base); await p.waitForTimeout(400);
    const clip = () => p.evaluate(() => navigator.clipboard.readText());
    const download = async (action) => { const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), action()]); return { name: dl.suggestedFilename(), text: fs.readFileSync(await dl.path(), 'utf8') }; };

    ok((await p.textContent('#osBadge')).includes('web · Windows'), 'detecta Windows');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem rolagem lateral');

    // Configurações do Windows por link
    await p.click('[data-view=tools]');
    for (const [label, uri] of [['Configurações', 'ms-settings:'], ['Área de Trabalho Remota (ativar)', 'ms-settings:remotedesktop'], ['Windows Update', 'ms-settings:windowsupdate'], ['Segurança do Windows', 'windowsdefender:']]) {
      await p.click(`#toolGrid button:text-is("${label}")`);
      ok((await p.evaluate(() => window.__opened.slice(-1)[0])) === uri, `"${label}" abre ${uri}`);
    }

    // Credencial com senha, grupo e servidor RDP
    await p.click('[data-view=conn]');
    await p.click('#newCredBtn');
    await p.fill('#credForm [name=name]', 'Admin GTO'); await p.fill('#credForm [name=user]', 'hugo'); await p.fill('#credForm [name=domain]', 'EMPRESA');
    await p.fill('#credForm [name=password]', 'S3nha forte!');
    await p.click('#credForm button[type=submit]');
    await p.fill('#vaultForm [name=master]', 'mestra123'); await p.fill('#vaultForm [name=confirm]', 'mestra123');
    await p.click('#vaultForm button[type=submit]'); await p.waitForTimeout(300);
    await p.click('#newGroupBtn'); await p.fill('#groupForm [name=name]', 'Grupo GTO');
    await p.selectOption('#groupForm [name=credentialId]', await p.evaluate(() => window.stellmaConnections.data.credentials[0].id));
    await p.click('#groupForm button[type=submit]'); await p.waitForTimeout(200);
    await p.click('.node.group button[title^="Adicionar servidor"]');
    await p.fill('#serverForm [name=name]', 'ADDDS01'); await p.fill('#serverForm [name=host]', '10.1.2.1');
    await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(200);

    // Primeiro Conectar neste PC: a ativação vem embutida (baixa o ativar-stellma.cmd e só pede para confirmar)
    ok(await p.isHidden('#winDirect'), 'sem botão solto de ativar');
    let f = await download(() => p.click('.node.server:has-text("ADDDS01") button:has-text("Conectar")'));
    ok(f.name === 'ativar-stellma.cmd' && f.text.includes('#=PS=#') && f.text.includes('HKCU:\\Software\\Classes\\stellma') && !f.text.includes('S3nha'), 'Conectar baixa sozinho o ativar-stellma.cmd (registro só do usuário, sem senha)', f.name);
    ok(await p.isVisible('#activate') && (await p.textContent('#activate')).includes('dois cliques') && (await p.textContent('#activateMsg')).includes('senha salva'), 'mostra um passo só: abrir o arquivo e clicar em Conectar');
    // Cancelar não conecta; o próximo Conectar não baixa de novo
    await p.click('#activateCancel');
    ok(await p.isHidden('#activate') && !(await p.evaluate(() => (window.__opened || []).some((u) => u.startsWith('stellma:rdp')))), 'Cancelar fecha sem conectar');
    const nDl = { n: 0 }; const cnt = () => nDl.n++; p.on('download', cnt);
    await p.click('.node.server:has-text("ADDDS01") button:has-text("Conectar")'); await p.waitForTimeout(300);
    ok(await p.isVisible('#activate') && nDl.n === 0, 'arquivo já baixado: não baixa de novo, só pede a confirmação');
    p.off('download', cnt);
    const nDown = { n: 0 }; p.on('download', () => nDown.n++);
    await p.click('#activateGo'); await p.waitForTimeout(400);
    ok(await p.evaluate(() => window.stellma.winDirect.ready()), 'confirmou: este PC fica ativado');
    const link = await p.evaluate(() => window.__opened.slice(-1)[0]);
    ok(/^stellma:rdp\?d=[A-Za-z0-9_-]+&s=[A-Za-z0-9_-]+$/.test(link || ''), 'Conectar abre o link stellma: (mstsc direto, com a senha criptografada)', link);
    const part = (k) => Buffer.from(new URL(link.replace('stellma:rdp', 'http://x/')).searchParams.get(k).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    const decoded = link ? part('d').toString('utf8') : '';
    ok(!link.includes('S3nha') && !Buffer.from(link).toString('base64').includes(Buffer.from('S3nha').toString('base64')), 'a senha não aparece aberta no link');
    // Abre o envelope com a chave deste PC (a mesma que a ativação levou para o Windows)
    const keyB64 = await p.evaluate(() => localStorage.getItem('stellma.winDirect.key'));
    const setupText = f.text;
    ok(keyB64 && setupText.includes(keyB64), 'a ativação leva a chave deste PC');
    const nc = require('crypto'); const key = Buffer.from(keyB64, 'base64'); const raw = part('s');
    const iv = raw.subarray(0, 16), ct = raw.subarray(16, raw.length - 32), mac = raw.subarray(raw.length - 32);
    ok(nc.createHmac('sha256', key.subarray(32)).update(Buffer.concat([iv, ct])).digest().equals(mac), 'assinatura (HMAC) confere');
    const dc = nc.createDecipheriv('aes-256-cbc', key.subarray(0, 32), iv); const env = JSON.parse(Buffer.concat([dc.update(ct), dc.final()]).toString('utf8'));
    ok(env.p === 'S3nha forte!' && env.h === '10.1.2.1' && Math.abs(Date.now() - env.t) < 60000, 'envelope leva a senha certa, o servidor e a hora', JSON.stringify({ h: env.h }));
    ok(decoded.includes('full address:s:10.1.2.1') && decoded.includes('username:s:EMPRESA\\hugo') && decoded.includes('prompt for credentials:i:0') && !decoded.includes('S3nha'), 'o link leva servidor, usuário e opções, sem a senha');
    ok(nDown.n === 0, 'não baixa arquivo');
    f = await download(() => p.click('#listHint button.save-file'));
    ok(f.name === 'ADDDS01.rdp' && f.text.includes('prompt for credentials:i:0') && !f.text.includes('S3nha'), 'se não abrir, botão baixa o .rdp (sem a senha)');
    ok(await p.isVisible('#winDirect') && (await p.textContent('#winDirect')).includes('ativo'), 'mostra que o Conectar direto está ativo');
    // Depois de recarregar: Conectar pede a senha mestra e entra direto, sem perguntar de ativação
    await p.reload(); await p.waitForTimeout(400); await p.click('[data-view=conn]');
    await p.click('.node.server:has-text("ADDDS01") button:has-text("Conectar")'); await p.waitForTimeout(200);
    ok(await p.isVisible('#vaultForm') && await p.isHidden('#activate'), 'próximas vezes: só a senha mestra, sem ativação');
    await p.fill('#vaultForm [name=master]', 'mestra123'); await p.click('#vaultForm button[type=submit]'); await p.waitForTimeout(800);
    ok(/^stellma:rdp\?d=[A-Za-z0-9_-]+&s=[A-Za-z0-9_-]+$/.test(await p.evaluate(() => window.__opened.slice(-1)[0]) || ''), 'e abre direto com a senha');
    // Testar servidor (ping e portas): portas extras configuradas no servidor
    await p.click('.node.server:has-text("ADDDS01") button:has-text("Editar")');
    await p.fill('#serverForm [name=ports]', '443, 1433 SQL Server, 70000, abc');
    await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(200);
    ok((await p.evaluate(() => window.stellmaConnections.data.connections.find((c) => c.name === 'ADDDS01').ports)) === '443, 1433 SQL Server', 'guarda serviços com nome e porta (ignora os inválidos)');
    await p.click('.node.server:has-text("ADDDS01") button:has-text("Testar")'); await p.waitForTimeout(300);
    const tl = await p.evaluate(() => window.__opened.slice(-1)[0]);
    ok(tl === 'stellma:test?h=10.1.2.1&p=3389,443,1433', 'ativado: Testar abre o ping e as portas no PowerShell (link stellma:test)', tl);
    ok((await p.textContent('#listHint')).includes('PowerShell'), 'explica onde aparece o resultado');
    await p.click('#winDirect button:has-text("Desativar")').catch(() => {}); await p.waitForTimeout(300);
    ok(!(await p.evaluate(() => window.stellma.winDirect.enabled())), 'Desativar desliga o Conectar direto');
    await p.click('.node.server:has-text("ADDDS01") button:has-text("Testar")'); await p.waitForTimeout(300);
    const rows = await p.$$eval('#listHint .check-row', (r) => r.map((x) => x.textContent));
    ok(rows.some((r) => r.startsWith('Porta 3389')) && rows.some((r) => r.startsWith('Porta 443')) && rows.some((r) => r.startsWith('Porta 1433')), 'sem ativação: lista ping e as 3 portas', rows.join(' | '));
    f = await download(() => p.click('#listHint button:has-text(".bat")'));
    ok(f.name === 'teste-10.1.2.1.bat' && f.text.includes('ping -n 4 10.1.2.1') && f.text.includes('@(3389,443,1433)'), 'sem ativação: .bat faz o ping e testa as portas', f.name);
    await p.click('#listHint button:has-text("Copiar comandos")'); await p.waitForTimeout(200);
    ok((await clip()).includes('Test-NetConnection 10.1.2.1 -Port 1433'), 'copia os comandos de ping e de porta');

    // SSH: comando copiado e .bat que abre o Prompt já conectando
    await p.click('#newServerBtn');
    await p.fill('#serverForm [name=host]', '10.0.0.9'); await p.fill('#serverForm [name=port]', '2222');
    await p.selectOption('#serverForm [name=type]', 'ssh');
    await p.selectOption('#serverForm [name=credentialId]', 'manual'); await p.fill('#serverForm [name=user]', 'root');
    await p.click('#connectFromForm'); await p.waitForTimeout(300);
    ok((await clip()) === 'ssh -p 2222 root@10.0.0.9', 'SSH copia o comando');
    f = await download(() => p.click('#connHint button.save-file'));
    ok(f.name === 'ssh-root_10.0.0.9.bat' && f.text.includes('ssh -p 2222 root@10.0.0.9\r\n'), 'SSH baixa .bat que conecta', f.name);
    await p.keyboard.press('Escape');

    // Comandos: biblioteca do Windows com .bat
    await p.click('[data-view=term]');
    ok((await p.inputValue('#cmdOs')) === 'win32', 'biblioteca de comandos já no Windows');
    await p.fill('#cmdHost', '10.1.2.1');
    f = await download(() => p.click('#cmdLib .card.cmd:has-text("10.1.2.1") button:text-is(".bat")'));
    ok(f.name.endsWith('.bat') && f.text.includes('10.1.2.1'), 'comando vira .bat com o host', f.name);

    ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
    await ctx.close();
  }

  // Mac continua pedindo a senha no Windows App (não muda)
  if (ENGINES.includes('chromium')) {
    console.log('\nMac (não muda)');
    const ctx = await b.newContext({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', acceptDownloads: true });
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }));
    const p = await ctx.newPage(); await p.goto(base); await p.waitForTimeout(300);
    await p.click('[data-view=conn]'); await p.click('#newServerBtn'); await p.fill('#serverForm [name=host]', '10.0.0.5');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#connectFromForm')]);
    const macTxt = fs.readFileSync(await dl.path(), 'utf8'); ok(macTxt.includes('full address:s:10.0.0.5') && !macTxt.includes('prompt for credentials:i:0'), 'no Mac o .rdp não força o i:0 do Windows');
    ok(await p.isHidden('#winDirect'), 'no Mac não aparece a ativação do Windows');
    await ctx.close();
  }

  for (const x of new Set(runs.map((r) => r[0]))) await x.close();
  srv.close();
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
