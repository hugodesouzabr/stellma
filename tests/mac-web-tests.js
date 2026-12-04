// Testes da versão web no Mac (Safari, Chrome e Firefox). Rodar: npm run test:mac
// Usa o Chromium do Playwright fingindo ser um Mac: user agent, navigator.platform e sem toque.
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const DOCS = path.join(__dirname, '..', 'docs');
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra); } };

const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0';
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const data = {
  version: 3,
  groups: [{ id: 'g1', name: 'Grupo GTO', parentId: '', credentialId: 'c1', open: true }],
  credentials: [{ id: 'c1', name: 'Suporte', scope: 'group', user: 'suporte', domain: 'XYZ', secret: null }],
  connections: [
    { id: 's1', groupId: 'g1', name: 'ADDDS02', host: '10.1.2.3', port: '', type: 'rdp', credentialId: '', resolution: '1920x1080', multimon: true, drives: true, gateway: 'rdgw.xyz.com.br' },
    { id: 's2', groupId: 'g1', name: 'Linux01', host: 'linux01.xyz.local', port: '2222', type: 'ssh', credentialId: 'manual', user: 'hugo' },
    { id: 's3', groupId: 'g1', name: 'MacMini', host: '10.1.2.50', port: '', type: 'vnc', credentialId: '' },
  ],
  vault: null,
};

// Na página: imita o Mac e registra links de app e textos copiados, sem sair da página
const MAC = ([ua, d]) => {
  Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' });
  Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 0 });
  if (!/Chrome\//.test(ua)) Object.defineProperty(navigator, 'userAgentData', { get: () => undefined });
  else Object.defineProperty(navigator, 'userAgentData', { get: () => ({ platform: 'macOS', brands: [{ brand: 'Google Chrome', version: '131' }] }) });
  window.__opened = []; window.__copied = [];
  try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied.push(t); } } }); } catch {}
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a');
    if (a && /^(rdp|ssh|vnc|ms-|x-apple|shortcuts)/i.test(a.getAttribute('href') || '')) { e.preventDefault(); window.__opened.push({ href: a.getAttribute('href'), protocol: a.protocol }); }
  }, true);
  if (!sessionStorage.getItem('seeded')) { localStorage.setItem('stellma.connections', d); sessionStorage.setItem('seeded', '1'); }
};

function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, resp) => {
      const f = path.join(DOCS, decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '') || 'index.html');
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { resp.statusCode = 404; return resp.end(); }
      resp.setHeader('content-type', f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream');
      fs.createReadStream(f).pipe(resp);
    }).listen(0, () => res(srv));
  });
}

(async () => {
  require('child_process').execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-web.js')]); // aceita pastas com espaço (C:\Claude IA)
  const srv = await serve(); const base = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch();

  for (const [label, ua] of [['Safari', SAFARI], ['Chrome', CHROME], ['Firefox', FIREFOX]]) {
    console.log(`\nMac · ${label}`);
    const ctx = await b.newContext({ userAgent: ua, viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    await ctx.addInitScript(MAC, [ua, JSON.stringify(data)]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base); await p.waitForTimeout(600);
    ok((await p.textContent('#osBadge')).includes('macOS'), 'detecta o Mac', await p.textContent('#osBadge'));
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem rolagem lateral');
    await p.click('[data-view=conn]');
    const row = (name) => p.locator('#tree .node.server', { hasText: name });

    // RDP: baixa o .rdp com todas as opções e oferece o link rdp:// como segunda opção
    const [dl] = await Promise.all([p.waitForEvent('download'), row('ADDDS02').getByRole('button', { name: 'Conectar' }).click()]);
    const rdp = fs.readFileSync(await dl.path(), 'utf8');
    ok(dl.suggestedFilename() === 'ADDDS02.rdp', 'RDP: baixa ADDDS02.rdp (abre no Windows App)', dl.suggestedFilename());
    ok(['full address:s:10.1.2.3', 'desktopwidth:i:1920', 'use multimon:i:1', 'drivestoredirect:s:*', 'gatewayhostname:s:rdgw.xyz.com.br', 'username:s:XYZ\\suporte'].every((x) => rdp.includes(x)), 'RDP: arquivo com resolução, monitores, discos, gateway e credencial do grupo', rdp);
    await p.waitForTimeout(200);
    const hint = await p.textContent('#listHint');
    ok(/Windows App/.test(hint) && /App Store/.test(hint), 'RDP: explica como abrir e onde instalar o Windows App', hint);
    ok(!/Arquivos|Transferências|horizontal/.test(hint), 'RDP: sem instruções de iPhone no Mac', hint);
    const link = p.locator('#listHint a.button.primary');
    ok((await link.textContent()) === 'Abrir pelo link no Windows App', 'RDP: botão de link rdp:// como alternativa');
    await link.click();
    let opened = await p.evaluate(() => window.__opened);
    ok(opened.length === 1 && opened[0].protocol === 'rdp:' && decodeURIComponent(opened[0].href).includes('full address=s:10.1.2.3:3389'), 'RDP: o link é rdp:// válido com o endereço', JSON.stringify(opened));
    ok(!(await p.isVisible('#rotate')), 'nunca pede para girar a tela');

    // SSH: abre ssh:// (o Mac abre no Terminal) e copia o comando
    await p.evaluate(() => { window.__opened = []; window.__copied = []; });
    await row('Linux01').getByRole('button', { name: 'Conectar' }).click(); await p.waitForTimeout(300);
    opened = await p.evaluate(() => window.__opened); const copied = await p.evaluate(() => window.__copied);
    ok(opened[0] && opened[0].href === 'ssh://hugo@linux01.xyz.local:2222', 'SSH: abre ssh://hugo@linux01.xyz.local:2222 no Terminal', JSON.stringify(opened));
    ok(copied.includes('ssh -p 2222 hugo@linux01.xyz.local'), 'SSH: comando também copiado', JSON.stringify(copied));

    // VNC: Compartilhamento de Tela com o usuário (sem domínio)
    await p.evaluate(() => { window.__opened = []; });
    await row('MacMini').getByRole('button', { name: 'Conectar' }).click(); await p.waitForTimeout(300);
    opened = await p.evaluate(() => window.__opened);
    ok(opened[0] && opened[0].href === 'vnc://suporte@10.1.2.50', 'VNC: abre vnc://suporte@10.1.2.50 no Compartilhamento de Tela', JSON.stringify(opened));

    // Configurações do Mac
    await p.click('[data-view=tools]').catch(() => {});
    const tiles = await p.$$eval('#toolGrid .tile', (els) => els.map((e) => e.textContent));
    ok(tiles.includes('Rede') && tiles.includes('Privacidade e Segurança') && tiles.includes('Atualização de Software'), 'atalhos dos Ajustes do Mac', JSON.stringify(tiles));
    await p.evaluate(() => { window.__opened = []; });
    await p.locator('#toolGrid .tile', { hasText: 'Rede' }).click();
    opened = await p.evaluate(() => window.__opened);
    ok(opened[0] && opened[0].href === 'x-apple.systempreferences:com.apple.Network-Settings.extension', 'Rede abre Ajustes do Sistema › Rede', JSON.stringify(opened));

    // Comandos: biblioteca do Mac, sem .bat
    await p.click('[data-view=term]');
    ok((await p.inputValue('#cmdOs')) === 'darwin', 'Comandos já mostram os do Mac');
    ok(await p.locator('#cmdLib button', { hasText: '.bat' }).count() === 0, 'não oferece .bat no Mac');
    // Credencial com senha guardada: a senha vai para a área de transferência e o .rdp leva o usuário
    await p.click('[data-view=conn]');
    await p.click('#newCredBtn');
    await p.fill('#credForm input[name=name]', 'Admin Mac'); await p.fill('#credForm input[name=user]', 'XYZ\\admin');
    await p.fill('#credForm input[name=password]', 'Senha#123');
    await p.click('#credForm button[type=submit]'); await p.waitForTimeout(300);
    if (await p.isVisible('#vaultForm')) {
      await p.fill('#vaultForm input[name=master]', 'mestra123');
      if (await p.isVisible('#vaultForm input[name=confirm]')) await p.fill('#vaultForm input[name=confirm]', 'mestra123');
      await p.click('#vaultForm button[type=submit]'); await p.waitForTimeout(1500);
    }
    await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('stellma.connections')); const c = d.credentials.find((x) => x.name === 'Admin Mac');
      d.connections.find((x) => x.id === 's1').credentialId = c.id; localStorage.setItem('stellma.connections', JSON.stringify(d)); });
    await p.evaluate(() => window.stellmaConnections && window.stellmaConnections.reload && window.stellmaConnections.reload());
    await p.waitForTimeout(300);
    await p.evaluate(() => { window.__copied = []; });
    const [dl2] = await Promise.all([p.waitForEvent('download'), row('ADDDS02').getByRole('button', { name: 'Conectar' }).click()]);
    const rdp2 = fs.readFileSync(await dl2.path(), 'utf8');
    await p.waitForTimeout(300);
    ok(rdp2.includes('username:s:XYZ\\admin') && !rdp2.includes('Senha#123'), 'credencial salva: .rdp com o usuário (sem a senha no arquivo)', rdp2);
    ok((await p.evaluate(() => window.__copied)).includes('Senha#123'), 'credencial salva: senha copiada para colar no Windows App (⌘V)', JSON.stringify(await p.evaluate(() => window.__copied)));
    // Atalho "Stellma Conectar Mac": entra direto com usuário e senha (senha só na 1ª vez, pela área de transferência)
    await p.evaluate(() => { localStorage.setItem('stellma.macDirect', 'ready'); window.__opened = []; window.__copied = []; });
    let dls = 0; p.on('download', () => dls++);
    await row('ADDDS02').getByRole('button', { name: 'Conectar' }).click(); await p.waitForTimeout(400);
    opened = await p.evaluate(() => window.__opened);
    const sc = opened[0] && opened[0].href.startsWith('shortcuts://run-shortcut?name=Stellma%20Conectar%20Mac&input=text&text=') ? JSON.parse(decodeURIComponent(opened[0].href.split('&text=')[1])) : null;
    ok(sc && sc.host === '10.1.2.3' && sc.user === 'XYZ\\admin' && sc.pw === true && sc.ok === true && /^[0-9A-F-]{36}$/.test(sc.id), 'atalho Mac (1ª vez): chama o atalho com host, usuário e pw=true', JSON.stringify(opened));
    ok(!opened[0].href.includes('Senha#123'), 'atalho Mac: a senha nunca vai no link');
    ok((await p.evaluate(() => window.__copied)).includes('Senha#123'), 'atalho Mac (1ª vez): senha vai pela área de transferência');
    ok(dls === 0, 'atalho Mac: não baixa arquivo');
    await p.evaluate(() => { window.__opened = []; window.__copied = []; });
    await row('ADDDS02').getByRole('button', { name: 'Conectar' }).click(); await p.waitForTimeout(400);
    opened = await p.evaluate(() => window.__opened);
    const sc2 = opened[0] ? JSON.parse(decodeURIComponent(opened[0].href.split('&text=')[1])) : null;
    ok(sc2 && sc2.pw === false && sc2.id === sc.id, 'atalho Mac (depois): só abre o PC salvo, mesmo ID, sem senha', JSON.stringify(sc2));
    ok((await p.evaluate(() => window.__copied)).length === 0, 'atalho Mac (depois): não mexe na área de transferência');
    await p.evaluate(() => { window.__opened = []; });
    await row('Linux01').getByRole('button', { name: 'Conectar' }).click(); await p.waitForTimeout(300);
    ok((await p.evaluate(() => window.__opened))[0].href.startsWith('ssh://'), 'SSH continua abrindo no Terminal com o atalho ligado');
    ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
    await ctx.close();
  }

  await b.close(); srv.close();
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
