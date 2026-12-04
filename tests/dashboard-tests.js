// Testes do painel inicial (internet, latência, velocidade, conexões recentes) em Windows, Mac, iPhone e Android.
// Rodar: node tests/dashboard-tests.js
// Aqui a internet é simulada (as respostas do Cloudflare, Google e Microsoft são servidas pelo teste);
// STELLMA_REAL_NET=1 usa a internet de verdade (para rodar num PC com acesso).
const { chromium, devices } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const DOCS = path.join(__dirname, '..', 'docs');
const REAL = process.env.STELLMA_REAL_NET === '1';
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra); } };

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
// Internet simulada: ~40 ms de latência, ~80 Mbps de download, ~20 Mbps de upload
async function fakeNet(ctx) {
  const cors = { 'access-control-allow-origin': '*' };
  await ctx.route('https://speed.cloudflare.com/meta', (r) => r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ clientIp: '200.100.50.25', asOrganization: 'Provedor Teste', city: 'São Paulo', country: 'BR' }) }));
  await ctx.route(/speed\.cloudflare\.com\/__down/, async (r) => {
    const bytes = Number(new URL(r.request().url()).searchParams.get('bytes')) || 0;
    await new Promise((x) => setTimeout(x, 40 + bytes * 8 / 80e6 * 1000));
    r.fulfill({ headers: cors, contentType: 'application/octet-stream', body: Buffer.alloc(bytes) });
  });
  await ctx.route(/speed\.cloudflare\.com\/__up/, async (r) => {
    const n = (r.request().postDataBuffer() || Buffer.alloc(0)).length;
    await new Promise((x) => setTimeout(x, 40 + n * 8 / 20e6 * 1000));
    r.fulfill({ headers: cors, body: 'ok' });
  });
  await ctx.route(/www\.google\.com\/generate_204|www\.microsoft\.com\/favicon/, async (r) => { await new Promise((x) => setTimeout(x, 25)); r.fulfill({ status: 204, body: '' }); });
  await ctx.route(/api\.ipify\.org/, (r) => r.fulfill({ headers: cors, contentType: 'application/json', body: '{"ip":"200.100.50.25"}' }));
}

const CASES = [
  ['Windows (Edge)', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', viewport: { width: 1366, height: 768 } }, 'Win32'],
  ['Mac (Safari/Chrome)', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', viewport: { width: 1440, height: 900 } }, 'MacIntel'],
  ['iPhone 13', { ...devices['iPhone 13'] }, null],
  ['Android (Pixel 7)', { ...devices['Pixel 7'] }, null],
];

(async () => {
  require('child_process').execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-web.js')]);
  const srv = await serve(); const base = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(process.env.STELLMA_CHANNEL ? { channel: process.env.STELLMA_CHANNEL } : {});
  for (const [label, opts, plat] of CASES) {
    console.log(`\n${label}`);
    const ctx = await b.newContext({ ...opts, acceptDownloads: true });
    // Links que abririam outros apps (rdp:, atalho do iPhone, etc.) não saem da página durante o teste
    await ctx.addInitScript(() => document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a'); if (a && !a.href.startsWith(location.origin) && !a.download) e.preventDefault(); }, true));
    if (plat) await ctx.addInitScript((p) => { Object.defineProperty(navigator, 'platform', { get: () => p }); localStorage.setItem('stellma.winDirect', 'rdp'); }, plat);
    if (!REAL) await fakeNet(ctx);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base);
    await p.waitForFunction(() => document.querySelector('#dashIp').textContent !== '…', null, { timeout: 15000 });
    ok((await p.textContent('#dashOnline')) === 'Online', 'mostra Online');
    ok(/\d+\.\d+\.\d+\.\d+|:/.test(await p.textContent('#dashIp')), 'mostra o IP público', await p.textContent('#dashIp'));
    if (!REAL) ok((await p.textContent('#dashIsp')).includes('Provedor Teste'), 'mostra provedor e cidade');
    await p.waitForFunction(() => [...document.querySelectorAll('#dashPing strong')].every((s) => s.textContent !== '…'), null, { timeout: 20000 });
    const pings = await p.$$eval('#dashPing div', (ds) => ds.map((d) => d.textContent));
    ok(pings.every((t) => /\d+ ms/.test(t)), 'latência de Cloudflare, Google e Microsoft', pings.join(' | '));
    if (!REAL) ok(pings.every((t) => { const ms = +t.match(/(\d+) ms/)[1]; return ms >= 20 && ms < 200; }), 'latência sem contar a abertura da conexão', pings.join(' | '));
    ok((await p.textContent('#dash')).includes('não faz ping ICMP'), 'explica que é o equivalente ao ping');
    ok(!(await p.textContent('#sysGrid')).match(/4g|Mbps/i), 'não mostra a estimativa enganosa do navegador');

    await p.click('#dashSpeedBtn');
    await p.waitForFunction(() => /Pronto|Não consegui/.test(document.querySelector('#dashSpeedStatus').textContent), null, { timeout: 90000 });
    const down = await p.textContent('#dashDown'), up = await p.textContent('#dashUp');
    ok((await p.textContent('#dashSpeedStatus')).startsWith('Pronto'), 'medidor de velocidade termina', await p.textContent('#dashSpeedStatus'));
    if (!REAL) {
      const d = parseFloat(down), u = parseFloat(up);
      ok(d > 40 && d < 120, 'download perto do real (~80 Mbps)', down);
      ok(u > 8 && u < 30, 'upload perto do real (~20 Mbps)', up);
    } else ok(/Mbps/.test(down) && /Mbps/.test(up), `download ${down}, upload ${up}`);
    ok((await p.$$('#dashHist .dash-hist-row')).length === 1, 'guarda a medição no histórico');

    // Conexões recentes: conecta um servidor e ele aparece no Início
    ok((await p.textContent('#dashRecent')).includes('aparecem aqui'), 'sem recentes no começo');
    await p.click('[data-view=conn]').catch(() => {});
    if (!(await p.isVisible('#newServerBtn'))) { await p.click('nav button[data-view="conn"]', { force: true }).catch(() => {}); }
    await p.click('#newServerBtn');
    await p.fill('#serverForm [name=name]', 'SRV-TESTE'); await p.fill('#serverForm [name=host]', '10.9.9.9');
    await p.click('#serverForm button[type=submit]'); await p.waitForTimeout(200);
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 3000 }).catch(() => null), p.click('.node.server:has-text("SRV-TESTE") button:has-text("Conectar")')]);
    await p.waitForTimeout(300);
    await p.click('.node.server:has-text("SRV-TESTE") button:has-text("Testar")'); await p.waitForTimeout(300);
    const chk = await p.textContent('#listHint');
    ok(chk.includes('Porta 3389') && chk.includes('Copiar comandos'), 'Testar mostra ping e portas do servidor', chk.slice(0, 120));
    await p.evaluate(() => document.querySelector('[data-view="home"]').click());
    ok((await p.textContent('#dashRecent')).includes('SRV-TESTE'), 'servidor conectado aparece em Conexões recentes');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'sem rolagem lateral');

    // Sem internet
    await ctx.setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline'))); await p.waitForTimeout(200);
    ok((await p.textContent('#dashOnline')) === 'Sem internet', 'avisa quando cai a internet');
    await ctx.setOffline(false);
    ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
    if (label.startsWith('Windows')) await p.screenshot({ path: path.join(require('os').tmpdir(), 'stellma-dash-windows.png'), fullPage: true });
    if (label.startsWith('iPhone')) await p.screenshot({ path: path.join(require('os').tmpdir(), 'stellma-dash-iphone.png'), fullPage: true });
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
