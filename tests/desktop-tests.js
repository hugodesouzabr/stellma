// Testes do app desktop (Electron) rodando de verdade. Rodar: npm run test:desktop
// No Linux precisa de tela virtual: xvfb-run -a npm run test:desktop. No Mac roda direto.
const { _electron: electron } = require('playwright');
const path = require('path'); const fs = require('fs'); const os = require('os'); const net = require('net');
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra); } };
const ROOT = path.join(__dirname, '..');

const seed = {
  version: 3,
  groups: [{ id: 'g1', name: 'Grupo GTO', parentId: '', credentialId: 'c1', open: true }],
  credentials: [{ id: 'c1', name: 'Suporte', scope: 'group', user: 'suporte', domain: 'XYZ', secret: null }],
  connections: [
    { id: 's1', groupId: 'g1', name: 'Porta aberta', host: '127.0.0.1', port: 'PORT_OPEN', type: 'rdp', credentialId: '' },
    { id: 's2', groupId: 'g1', name: 'Porta fechada', host: '127.0.0.1', port: 'PORT_CLOSED', type: 'ssh', credentialId: '' },
  ],
  vault: null,
};

async function launch(userData) {
  const app = await electron.launch({ executablePath: require('electron'), args: [ROOT, ...(process.platform === 'linux' ? ['--no-sandbox', '--password-store=basic'] : [])], env: { ...process.env, STELLMA_USER_DATA: userData } });
  const win = await app.firstWindow(); const errs = [];
  win.on('pageerror', (e) => errs.push(e.message));
  await win.waitForSelector('#osBadge'); await win.waitForTimeout(500);
  return { app, win, errs };
}

(async () => {
  // um servidor TCP local (porta aberta) e uma porta fechada
  const srv = net.createServer((s) => s.end()).listen(0); await new Promise((r) => srv.on('listening', r));
  const openPort = srv.address().port;
  const tmp = net.createServer().listen(0); await new Promise((r) => tmp.on('listening', r)); const closedPort = tmp.address().port; tmp.close();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stellma-test-'));
  fs.writeFileSync(path.join(userData, 'connections.json'), JSON.stringify(seed).replace('"PORT_OPEN"', `"${openPort}"`).replace('"PORT_CLOSED"', `"${closedPort}"`));

  console.log('\n1. App abre como desktop');
  let { app, win, errs } = await launch(userData);
  ok((await win.textContent('#osBadge')).includes('app desktop'), 'mostra "app desktop"', await win.textContent('#osBadge'));
  ok(await win.evaluate(() => window.stellma.mode === 'desktop' && typeof window.stellma.checkPort === 'function'), 'API nativa disponível (checkPort, secretGet…)');
  ok(await win.isVisible('[data-quick=terminal]'), 'botões só do desktop aparecem (Abrir terminal)');
  await win.click('[data-view=conn]');
  const names = await win.$$eval('#tree .meta strong', (els) => els.map((e) => e.textContent));
  ok(JSON.stringify(names) === JSON.stringify(['Grupo GTO', 'Porta aberta', 'Porta fechada']), 'árvore de grupos e servidores carregada do computador', JSON.stringify(names));

  console.log('\n2. Testar porta');
  await win.locator('.node.server', { hasText: 'Porta aberta' }).getByRole('button', { name: 'Testar' }).click(); await win.waitForTimeout(500);
  ok(await win.locator('.node.server', { hasText: 'Porta aberta' }).locator('.status.up').count() === 1, 'porta aberta fica verde');
  await win.locator('.node.server', { hasText: 'Porta fechada' }).getByRole('button', { name: 'Testar' }).click(); await win.waitForTimeout(800);
  ok(await win.locator('.node.server', { hasText: 'Porta fechada' }).locator('.status.down').count() === 1, 'porta fechada fica vermelha');
  ok(/recusada|fechada/i.test(await win.textContent('#toast')), 'aviso explica que a porta está fechada', await win.textContent('#toast'));
  await win.evaluate(() => document.querySelectorAll('#tree .status').forEach((d) => (d.className = 'status')));
  await win.click('#checkAllBtn'); await win.waitForTimeout(1000);
  ok((await win.textContent('#toast')).includes('1 de 2'), '"Testar todos" testa todos os servidores', await win.textContent('#toast'));
  const bad = await win.evaluate(() => window.stellma.checkPort({ host: 'a;b', port: 22 }));
  ok(bad.ok === false, 'checkPort recusa host inválido');

  console.log('\n3. Senha guardada e senha mestra lembrada pelo sistema');
  const avail = (await win.evaluate(() => window.stellma.secretGet('vault-master'))).available;
  await win.click('#newCredBtn');
  await win.fill('#credForm input[name=name]', 'Admin'); await win.fill('#credForm input[name=user]', 'admin');
  await win.fill('#credForm input[name=password]', 'Senha#123');
  await win.click('#credForm button[type=submit]'); await win.waitForTimeout(300);
  ok(await win.isVisible('#vaultForm'), 'pede para criar a senha mestra');
  ok(await win.isVisible('#vaultRememberRow'), 'oferece "Lembrar a senha mestra"');
  await win.fill('#vaultForm input[name=master]', 'mestra123'); await win.fill('#vaultForm input[name=confirm]', 'mestra123');
  if (avail) await win.check('#vaultForm input[name=remember]');
  await win.click('#vaultForm button[type=submit]'); await win.waitForTimeout(1500);
  const stored = JSON.parse(fs.readFileSync(path.join(userData, 'connections.json'), 'utf8'));
  ok(stored.credentials.some((c) => c.name === 'Admin' && c.secret && c.secret.data && !JSON.stringify(c).includes('Senha#123')), 'senha salva criptografada no computador (nunca em texto puro)');
  ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
  await app.close();

  if (avail) {
    const sec = fs.readFileSync(path.join(userData, 'secrets.json'), 'utf8');
    ok(!sec.includes('mestra123'), 'senha mestra guardada criptografada pelo sistema');
    ({ app, win, errs } = await launch(userData));
    await win.click('[data-view=conn]');
    await win.evaluate(() => { window.__copied = []; window.stellma.copy = undefined; navigator.clipboard.writeText = async (t) => { window.__copied.push(t); }; });
    await win.locator('#credList .card, #credList > *', { hasText: 'Admin' }).first().getByRole('button', { name: 'Copiar senha' }).click(); await win.waitForTimeout(1500);
    ok(!(await win.isVisible('#vaultForm')), 'ao reabrir o app, não pede a senha mestra de novo');
    ok((await win.evaluate(() => window.__copied)).includes('Senha#123'), 'copia a senha do servidor direto');
    await win.click('#lockBtn'); await win.waitForTimeout(300);
    ok(!JSON.parse(fs.readFileSync(path.join(userData, 'secrets.json'), 'utf8'))['vault-master'], '"Bloquear senhas" esquece a senha mestra guardada');
    ok(errs.length === 0, 'sem erros de JavaScript', errs.join(' | '));
    await app.close();
  } else console.log('  (cofre do sistema indisponível nesta máquina: pulando teste de lembrar senha)');

  srv.close(); fs.rmSync(userData, { recursive: true, force: true });
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
