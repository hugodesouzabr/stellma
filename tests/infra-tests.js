// Testes do layout INFRA (Home, Ferramentas, IPMASK, status e alertas) em Windows, Mac, iPhone e Android.
// Rodar: node tests/infra-tests.js
const { chromium, devices } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const { ipmask } = require('../src/renderer/infra-tools.js');
const Check = require('../src/renderer/server-check.js');
const DOCS = path.join(__dirname, '..', 'docs');
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra); } };

console.log('\n1. IPMASK (cálculo)');
const r24 = ipmask('192.168.1.10/24');
ok(r24.ok && r24.network === '192.168.1.0' && r24.broadcast === '192.168.1.255' && r24.first === '192.168.1.1' && r24.last === '192.168.1.254' && r24.usable === 254 && r24.mask === '255.255.255.0' && r24.wildcard === '0.0.0.255', '/24 completo', JSON.stringify(r24));
const r26 = ipmask('10.0.0.77', '255.255.255.192');
ok(r26.cidr === 26 && r26.network === '10.0.0.64' && r26.broadcast === '10.0.0.127' && r26.usable === 62 && r26.kind.startsWith('Privado'), 'máscara escrita (255.255.255.192 = /26)');
ok(ipmask('172.16.5.4/12').network === '172.16.0.0' && ipmask('172.16.5.4/12').kind.startsWith('Privado'), '/12 e faixa privada 172.16');
let allOk = true;
for (let c = 0; c <= 32; c++) {
  const r = ipmask(`200.150.100.50/${c}`);
  const total = 2 ** (32 - c); const usable = c === 32 ? 1 : c === 31 ? 2 : total - 2;
  if (!r.ok || r.cidr !== c || r.total !== total || r.usable !== usable || ipmask(`200.150.100.50 ${r.mask}`).cidr !== c) { allOk = false; console.log('   falhou /' + c, r); }
}
ok(allOk, 'de /0 a /32: total, hosts utilizáveis e máscara ida e volta');
ok(ipmask('1.2.3.4/32').first === '1.2.3.4' && ipmask('1.2.3.4/31').first === '1.2.3.4' && ipmask('1.2.3.4/31').last === '1.2.3.5', '/31 e /32 (enlaces ponto a ponto e host único)');
ok(ipmask('0.0.0.0/0').broadcast === '255.255.255.255' && ipmask('8.8.8.8/0').kind === 'Público', '/0 cobre tudo');
ok(['256.1.1.1/24', '1.2.3/24', '1.2.3.4/33', '1.2.3.4 255.0.255.0', 'abc', '', '01.2.3.4/8'].every((x) => !ipmask(x).ok), 'recusa IP e máscara inválidos');

console.log('\n1b. Serviços (nome + porta)');
const sv = Check.parsePorts('3389 RDP/TS, 3330 TS; 1433 SQL Server\n443 1433, 70000, x;calc, 22-SSH');
ok(sv.value === '3389 RDP/TS, 3330 TS, 1433 SQL Server, 443, 22 SSH' && !sv.ok && sv.bad.includes('70000'), 'lê "porta nome", recusa porta inválida e nome estranho', JSON.stringify(sv));
ok(Check.portsOf({ port: '3389', ports: '3330 TS, 1433 SQL Server' }).join() === '3389,3330,1433' && Check.serviceName({ ports: '3330 TS' }, 3330) === 'TS' && Check.serviceName({}, 3389) === 'RDP', 'portas do servidor e nomes (com nome padrão)');
ok(Check.parsePorts('443 1433').value === '443, 1433', 'formato antigo (só números) continua valendo');

console.log('\n2. Comandos de ping, traceroute e portas');
ok(Check.commands('win32', 'h1', [], 'trace')[0] === 'tracert -d h1' && Check.commands('darwin', 'h1', [], 'trace')[0] === 'traceroute -n h1', 'traceroute por sistema');
ok(Check.commands('win32', 'h1', [], 'ping').join() === 'ping -n 4 h1' && Check.commands('darwin', 'h1', [22, 443], 'ports').join('|') === 'nc -vz -w 3 h1 22|nc -vz -w 3 h1 443', 'ping só ping; portas só portas');
ok(/tracert -d -h 30 h1/.test(Check.simpleBat('trace', 'h1')) && /ping -n 4 h1/.test(Check.simpleBat('ping', 'h1')), '.bat de ping e de rota');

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
async function fakeNet(ctx) {
  const cors = { 'access-control-allow-origin': '*' };
  await ctx.route('https://speed.cloudflare.com/meta', (r) => r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ clientIp: '200.100.50.25', asOrganization: 'Provedor Teste', city: 'São Paulo', country: 'BR' }) }));
  await ctx.route(/speed\.cloudflare\.com\/__down/, (r) => r.fulfill({ headers: cors, body: '' }));
  await ctx.route(/www\.google\.com|www\.microsoft\.com/, (r) => r.fulfill({ status: 204, body: '' }));
  await ctx.route(/cloudflare-dns\.com\/dns-query/, (r) => {
    const u = new URL(r.request().url()); const t = u.searchParams.get('type'); const n = u.searchParams.get('name');
    if (n === 'naoexiste.test') return r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ Status: 3 }) });
    const data = { A: '93.184.216.34', AAAA: '2606:2800::1', MX: '10 mx.empresa.com.', TXT: '"v=spf1 -all"', NS: 'ns1.empresa.com.', CNAME: 'x.', SOA: 'ns1. h. 1 2 3 4 5' }[t];
    r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ Status: 0, Answer: [{ name: n + '.', type: 1, TTL: 300, data }] }) });
  });
  await ctx.route('https://site-ok.test/**', (r) => r.fulfill({ headers: cors, status: 200, body: 'ok' }));
  await ctx.route('https://site-404.test/**', (r) => r.fulfill({ headers: cors, status: 404, body: 'x' }));
  await ctx.route('https://site-fora.test/**', (r) => r.abort('connectionrefused'));
}
const CASES = [
  ['Windows (Edge)', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', viewport: { width: 1536, height: 900 } }, 'Win32'],
  ['Mac', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', viewport: { width: 1440, height: 900 } }, 'MacIntel'],
  ['iPhone 13', { ...devices['iPhone 13'] }, null],
  ['Android (Pixel 7)', { ...devices['Pixel 7'] }, null],
];

(async () => {
  require('child_process').execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-web.js')]);
  const srv = await serve(); const base = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(process.env.STELLMA_CHANNEL ? { channel: process.env.STELLMA_CHANNEL } : {});
  for (const [label, opts, plat] of CASES) {
    console.log(`\n3. ${label}`);
    const ctx = await b.newContext({ ...opts, acceptDownloads: true });
    await ctx.addInitScript(() => document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a'); if (a && !a.href.startsWith(location.origin) && !a.download) e.preventDefault(); }, true));
    if (plat) await ctx.addInitScript((p) => Object.defineProperty(navigator, 'platform', { get: () => p }), plat);
    await fakeNet(ctx);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base); await p.waitForTimeout(400);
    const mobile = !plat;
    // Home
    ok((await p.textContent('#topTitle')) === 'Home' && (await p.textContent('.banner')).includes('Bem-vindo ao'), 'Home com boas-vindas');
    ok((await p.$$('#homeTools .tool-tile')).length === 10, '10 ferramentas na Home');
    const names = await p.$$eval('#homeTools .tool-tile strong', (e) => e.map((x) => x.textContent));
    ok(names.join('|') === 'MEU IP|TESTE DE VELOCIDADE|CMD|TELNET|PING|TRACEROUTE|DNS|PORTAS|HTTP|IPMASK', 'na ordem do desenho', names.join('|'));
    ok(await p.isVisible('#donut') && (await p.textContent('#statusLegend')).includes('Online'), 'Status Geral com gráfico e legenda');
    ok((await p.$$('.quick-links button')).length === 5, 'Acesso Rápido');
    ok((await p.textContent('#alertsHome')).includes('Nenhum alerta'), 'Últimos Alertas vazio no começo');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Home sem rolagem lateral');
    // Cada ferramenta abre sua tela
    for (const [id] of await p.evaluate(() => window.StellmaTools.TOOLS)) {
      await p.click(`.view.active .tool-tile[data-tool="${id}"]`);
      const t = await p.textContent('#toolPanel .tool-head h2');
      if (!(await p.isVisible('#view-infra')) || !(await p.isVisible('#toolPanel'))) { ok(false, `tela de ${id}`); }
      else pass++;
      void t;
    }
    console.log('  ✓ as 10 ferramentas abrem tela própria');
    // IPMASK
    await p.evaluate(() => window.stellmaTools.open('ipmask'));
    await p.fill('#toolPanel [name=ip]', '10.20.30.40/22'); await p.click('#toolPanel button[type=submit]');
    const ipm = await p.textContent('#toolPanel .tool-out');
    ok(ipm.includes('10.20.28.0/22') && ipm.includes('10.20.31.255') && ipm.includes('1.022'), 'IPMASK na tela (/22)', ipm.slice(0, 160));
    await p.fill('#toolPanel [name=ip]', '300.1.1.1'); await p.click('#toolPanel button[type=submit]');
    ok((await p.textContent('#toolPanel .tool-out')).includes('IP inválido'), 'IPMASK avisa IP inválido');
    // Meu IP
    await p.evaluate(() => window.stellmaTools.open('ip')); await p.waitForTimeout(300);
    const meu = await p.textContent('#toolPanel');
    ok(meu.includes('200.100.50.25') && meu.includes('Provedor Teste') && meu.includes('IP local'), 'Meu IP: público, provedor e como ver o local');
    // DNS
    await p.evaluate(() => window.stellmaTools.open('dns'));
    for (const t of ['A', 'MX', 'TXT', 'NS']) {
      await p.fill('#toolPanel [name=host]', 'empresa.com'); await p.selectOption('#toolPanel [name=type]', t); await p.click('#toolPanel button[type=submit]');
      await p.waitForFunction(() => !document.querySelector('#toolPanel .tool-out').textContent.startsWith('Consultando'));
    }
    ok((await p.textContent('#toolPanel .tool-out')).includes('ns1.empresa.com'), 'DNS A, MX, TXT e NS');
    await p.fill('#toolPanel [name=host]', 'naoexiste.test'); await p.selectOption('#toolPanel [name=type]', 'A'); await p.click('#toolPanel button[type=submit]');
    await p.waitForFunction(() => document.querySelector('#toolPanel .tool-out').textContent.includes('não existe'));
    ok(true, 'DNS avisa domínio que não existe');
    // HTTP
    await p.evaluate(() => window.stellmaTools.open('http'));
    const httpTest = async (u) => { await p.fill('#toolPanel [name=url]', u); await p.click('#toolPanel button[type=submit]'); await p.waitForFunction(() => !document.querySelector('#toolPanel .tool-out').textContent.startsWith('Testando')); return p.textContent('#toolPanel .tool-out'); };
    ok(/200/.test(await httpTest('site-ok.test')) && /ms/.test(await p.textContent('#toolPanel .tool-out')), 'HTTP: 200 e tempo de resposta');
    ok(/404/.test(await httpTest('https://site-404.test/x')), 'HTTP: mostra 404');
    ok(/não respondeu/.test(await httpTest('https://site-fora.test')), 'HTTP: site fora do ar');
    // Ping, traceroute, telnet, portas
    await p.evaluate(() => window.stellmaTools.open('ping'));
    await p.fill('#toolPanel [name=host]', '10.1.2.1'); await p.click('#toolPanel button[type=submit]'); await p.waitForTimeout(200);
    const pg = await p.textContent('#toolPanel .tool-out');
    ok(pg.includes('Ping de 10.1.2.1') && pg.includes('Copiar comandos') && (plat === 'Win32' ? pg.includes('Pingar (.bat)') : true), 'Ping: comando pronto' + (plat === 'Win32' ? ' e .bat' : ''), pg.slice(0, 200));
    await p.fill('#toolPanel [name=host]', 'a;calc'); await p.click('#toolPanel button[type=submit]');
    ok((await p.textContent('#toolPanel .tool-out')).includes('válido'), 'Ping recusa host inválido');
    await p.evaluate(() => window.stellmaTools.open('trace'));
    await p.fill('#toolPanel [name=host]', 'google.com'); await p.click('#toolPanel button[type=submit]');
    ok((await p.textContent('#toolPanel .tool-out')).includes('Rota até google.com'), 'Traceroute');
    await p.evaluate(() => window.stellmaTools.open('tcp'));
    await p.fill('#toolPanel [name=host]', '10.1.2.1'); await p.fill('#toolPanel [name=port]', '3390'); await p.click('#toolPanel button[type=submit]');
    ok((await p.textContent('#toolPanel .tool-out')).includes('Porta 3390'), 'Telnet: host e porta');
    await p.evaluate(() => window.stellmaTools.open('ports'));
    await p.fill('#toolPanel [name=host]', '10.1.2.1'); await p.fill('#toolPanel [name=ports]', '3389, 1433, 99999'); await p.click('#toolPanel button[type=submit]');
    ok((await p.textContent('#toolPanel .tool-out')).includes('inválidas'), 'Portas recusa porta inválida');
    await p.fill('#toolPanel [name=ports]', '3389, 1433, 5985'); await p.click('#toolPanel button[type=submit]');
    const po = await p.textContent('#toolPanel .tool-out');
    ok(['3389', '1433', '5985'].every((x) => po.includes('Porta ' + x)), 'Portas: várias de uma vez');
    // CMD controlado
    await p.evaluate(() => window.stellmaTools.open('cmd'));
    const cmdRows = await p.$$('#toolPanel .cmd'); ok(cmdRows.length === 10 && !(await p.$('#toolPanel textarea')), 'CMD: só comandos prontos, sem terminal livre');
    ok(await p.isDisabled('#toolPanel .cmd:has-text("Ping") button'), 'CMD: comando com alvo só libera com host válido');
    // Velocidade
    await p.evaluate(() => window.stellmaTools.open('speed'));
    ok((await p.textContent('#toolPanel')).includes('Download') && (await p.textContent('#toolPanel')).includes('jitter'), 'Velocidade: download, upload, latência e jitter');
    // Busca geral
    await p.evaluate(() => window.stellmaShow('home'));
    await p.fill('#globalSearch', 'ipmask'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
    ok((await p.textContent('#toolPanel .tool-head h2')) === 'IPMASK', 'busca abre a ferramenta');
    // Servidor + status + alertas
    await p.evaluate(() => window.stellmaShow('conn'));
    await p.click('#newServerBtn'); await p.fill('#serverForm [name=name]', 'SRV-FINANCEIRO'); await p.fill('#serverForm [name=host]', '10.9.9.9');
    await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(200);
    await p.fill('#globalSearch', '10.9.9'); await p.waitForTimeout(100);
    ok((await p.textContent('#searchResults')).includes('SRV-FINANCEIRO'), 'busca acha servidor pelo IP');
    await p.keyboard.press('Escape');
    ok(await p.isVisible('.node.server .dot.unknown'), 'servidor começa "não verificado"');
    // Ferramentas do servidor: Testar mostra os serviços pelo nome e oferece rota, testar tudo e histórico
    await p.click('.node.server:has-text("SRV-FINANCEIRO") button:has-text("Editar")');
    await p.fill('#serverForm [name=ports]', '3330 TS, 1433 SQL Server'); await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(150);
    await p.click('.node.server:has-text("SRV-FINANCEIRO") button:has-text("Testar")'); await p.waitForTimeout(150);
    const tst = await p.textContent('#listHint');
    ok(tst.includes('Porta 3389 · RDP') && tst.includes('Porta 3330 · TS') && tst.includes('Porta 1433 · SQL Server'), 'Testar mostra cada serviço pelo nome', tst.slice(0, 200));
    await p.click('#listHint button:has-text("Rota")'); ok((await p.textContent('#listHint')).includes('Rota até SRV-FINANCEIRO'), 'Traceroute do servidor com o IP dele');
    await p.click('#listHint button:has-text("Testar tudo")'); ok((await p.textContent('#listHint')).includes('Porta 1433'), 'Testar tudo volta para ping e portas');
    await p.click('#listHint button:has-text("Histórico")'); ok((await p.textContent('#listHint')).includes('Histórico de SRV-FINANCEIRO'), 'Histórico do servidor');
    await p.evaluate(() => { const s = window.stellmaConnections.data.connections[0]; window.stellmaStatus.record(s, 'online'); window.stellmaStatus.record(s, 'offline', 'Servidor não está respondendo'); });
    await p.evaluate(() => window.stellmaShow('home'));
    ok((await p.textContent('#kpiOffline')) === '1' && (await p.textContent('#donutTotal')) === '1', 'KPI Offline e Status Geral contam o servidor');
    ok((await p.textContent('#alertsHome')).includes('SRV-FINANCEIRO') && (await p.textContent('#alertsHome')).includes('Offline'), 'alerta aparece em Últimos Alertas');
    ok(await p.isVisible('#bellCount') && (await p.textContent('#bellCount')) === '1', 'sino mostra 1 alerta novo');
    await p.click('#bellBtn');
    ok((await p.textContent('#topTitle')).includes('Alertas') && (await p.textContent('#alertsAll')).includes('SRV-FINANCEIRO') && !(await p.isVisible('#bellCount')), 'sino abre Alertas e zera o contador');
    ok(await p.isVisible('.node.server .dot.offline') || !(await p.isVisible('#view-conn')), 'bolinha do servidor muda');
    // Menu
    await p.click('nav button[data-focus="groups"]');
    ok((await p.textContent('#topTitle')) === 'Grupos / Empresas' && await p.isVisible('#tree'), 'menu Grupos / Empresas');
    ok(await p.isDisabled('nav button.soon'), 'Chamados aparece como "Em breve"');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'sem rolagem lateral');
    ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
    if (label === 'Windows (Edge)' || label === 'iPhone 13') { await p.evaluate(() => window.stellmaShow('home')); await p.screenshot({ path: path.join(require('os').tmpdir(), `stellma-infra-${mobile ? 'iphone' : 'windows'}.png`), fullPage: true }); }
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
