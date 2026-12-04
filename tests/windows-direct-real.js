// Teste de verdade do "Conectar direto" no Windows (rodar só no Windows):
//   node tests/windows-direct-real.js
// Roda a ativação (ativar-stellma.cmd), confere o registro do link stellma:, chama o script com links bons e
// maliciosos, confere o .rdp gerado e se o mstsc abriu, e no fim desativa (STELLMA_KEEP=1 deixa ativado).
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path');
const wd = require('../src/renderer/windows-direct.js');
const { buildRdpFile } = require('../src/renderer/rdp-options.js');
if (process.platform !== 'win32') { console.log('Só roda no Windows.'); process.exit(0); }
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellma-'));
const runCmd = (text, name) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return spawnSync('cmd.exe', ['/d', '/c', f], { input: '\r\n', encoding: 'utf8', timeout: 60000 }); };
const ps1 = path.join(process.env.LOCALAPPDATA, 'StellMa', 'abrir-rdp.ps1');
const rdpDir = path.join(process.env.LOCALAPPDATA, 'StellMa', 'rdp');
const handler = (uri) => spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, uri], { encoding: 'utf8', timeout: 30000 });
const mstscPids = () => { const r = spawnSync('tasklist', ['/fi', 'imagename eq mstsc.exe', '/fo', 'csv', '/nh'], { encoding: 'utf8' }); return (r.stdout.match(/"mstsc\.exe","(\d+)"/g) || []).map((x) => x.split('"')[3]); };
const killMstsc = () => spawnSync('taskkill', ['/im', 'mstsc.exe', '/f']);
const b64url = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

(async () => {
  console.log('\n1. Ativação');
  const KEY = wd.newKey();
  const r = runCmd(wd.setupCmd(KEY), 'ativar-stellma.cmd');
  ok(/Pronto!/.test(r.stdout), 'ativar-stellma.cmd termina com "Pronto!"', r.stdout + r.stderr);
  ok(fs.existsSync(ps1), 'script abrir-rdp.ps1 gravado em %LOCALAPPDATA%\\StellMa');
  ok(fs.existsSync(path.join(path.dirname(ps1), 'chave.bin')) && !fs.readFileSync(path.join(path.dirname(ps1), 'chave.bin')).toString('base64').includes(KEY.slice(0, 20)), 'chave deste PC guardada protegida (DPAPI)');
  ok(fs.existsSync(path.join(path.dirname(ps1), 'credencial.dll')), 'componente do Gerenciador de Credenciais criado');
  ok(!fs.existsSync(path.join(tmp, 'ativar-stellma.cmd')), 'o arquivo de ativação se apaga depois de rodar');
  const reg = spawnSync('reg', ['query', 'HKCU\\Software\\Classes\\stellma\\shell\\open\\command', '/ve'], { encoding: 'utf8' }).stdout;
  ok(reg.includes('abrir-rdp.ps1') && reg.includes('"%1"') && reg.includes('-File'), 'link stellma: registrado só para o usuário', reg);
  ok(spawnSync('reg', ['query', 'HKCU\\Software\\Classes\\stellma', '/v', 'URL Protocol']).status === 0, 'marcado como protocolo de URL');

  console.log('\n2. Link bom abre o mstsc com as configurações');
  killMstsc(); await sleep(500);
  const text = buildRdpFile({ host: '127.0.0.2', port: '3390', user: 'EMPRESA\\teste', resolution: '1600x900', drives: true, promptCredentials: false });
  let h = handler(wd.uri(text));
  ok(h.status === 0, 'script aceita o link', h.stderr);
  const rdp = path.join(rdpDir, '127.0.0.2_3390.rdp');
  const got = fs.existsSync(rdp) ? fs.readFileSync(rdp, 'utf16le').replace(/^﻿/, '') : '';
  ok(['full address:s:127.0.0.2:3390', 'username:s:EMPRESA\\teste', 'desktopwidth:i:1600', 'desktopheight:i:900', 'drivestoredirect:s:*', 'prompt for credentials:i:0'].every((x) => got.includes(x)), '.rdp gravado com todas as opções', got);
  await sleep(2500);
  ok(mstscPids().length > 0, 'o mstsc abriu');
  killMstsc();

  console.log('\n2b. Senha salva: entra direto (Gerenciador de Credenciais)');
  const credOf = (t) => spawnSync('cmdkey', ['/list:' + t], { encoding: 'utf8' }).stdout;
  spawnSync('cmdkey', ['/delete:TERMSRV/127.0.0.5']);
  const t5 = buildRdpFile({ host: '127.0.0.5', user: 'EMPRESA\\teste', promptCredentials: false });
  h = handler(wd.uri(t5, await wd.sealPassword(KEY, 'S3nha "forte" & 100%', '127.0.0.5')));
  ok(h.status === 0, 'aceita a senha criptografada', h.stderr);
  const c5 = credOf('TERMSRV/127.0.0.5');
  ok(/TERMSRV\/127\.0\.0\.5/i.test(c5) && /EMPRESA\\teste/i.test(c5), 'senha gravada no Gerenciador de Credenciais (TERMSRV/127.0.0.5)', c5);
  const r5 = fs.readFileSync(path.join(rdpDir, '127.0.0.5.rdp'), 'utf16le');
  ok(!r5.includes('S3nha') && r5.includes('prompt for credentials:i:0'), 'a senha não vai para o .rdp');
  await sleep(2000); ok(mstscPids().length > 0, 'o mstsc abriu'); killMstsc();
  spawnSync('cmdkey', ['/delete:TERMSRV/127.0.0.6']);
  const t6 = buildRdpFile({ host: '127.0.0.6', user: 'teste', promptCredentials: false });
  const good = await wd.sealPassword(KEY, 'x', '127.0.0.6');
  const bad = good.slice(0, -4) + (good.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA');
  ok(handler(wd.uri(t6, bad)).status === 2, 'recusa senha com assinatura errada (link alterado)');
  ok(handler(wd.uri(t6, await wd.sealPassword(KEY, 'x', '127.0.0.7'))).status === 3, 'recusa senha feita para outro servidor');
  const realNow = Date.now; Date.now = () => realNow() - 10 * 60000; const old = await wd.sealPassword(KEY, 'x', '127.0.0.6'); Date.now = realNow;
  ok(handler(wd.uri(t6, old)).status === 3, 'recusa link antigo (mais de 2 minutos)');
  ok(handler(wd.uri(t6, await wd.sealPassword(wd.newKey(), 'x', '127.0.0.6'))).status === 2, 'recusa senha criptografada com outra chave (outro site)');
  ok(!/Usu.rio:|User:/i.test(credOf('TERMSRV/127.0.0.6')), 'nenhuma senha gravada nesses casos'); // cabeçalho do cmdkey repete o alvo; só conta se tiver usuário
  spawnSync('cmdkey', ['/delete:TERMSRV/127.0.0.5']);
  await sleep(500); killMstsc();

  console.log('\n2c. Testar servidor (ping e portas)');
  const psBefore = (spawnSync('tasklist', ['/fi', 'imagename eq powershell.exe', '/fo', 'csv', '/nh'], { encoding: 'utf8' }).stdout.match(/powershell\.exe/g) || []).length;
  h = handler('stellma:test?h=127.0.0.1&p=3389,1');
  await sleep(2500);
  const psAfter = (spawnSync('tasklist', ['/fi', 'imagename eq powershell.exe', '/fo', 'csv', '/nh'], { encoding: 'utf8' }).stdout.match(/powershell\.exe/g) || []).length;
  ok(h.status === 0 && psAfter > psBefore, 'abre a janela do PowerShell com o teste', `${psBefore} -> ${psAfter}`);
  ok(handler('stellma:test?h=127.0.0.1;calc&p=3389').status !== 0 && handler("stellma:test?h=a'b&p=1").status !== 0, 'recusa teste com host malicioso');
  spawnSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -like '*-EncodedCommand*' -and $_.CommandLine -like '*-NoExit*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"]);
  // O mesmo script do teste, rodado aqui, mostra porta aberta e fechada certinho
  const net = require('net'); const srvT = net.createServer().listen(0, '127.0.0.1'); await new Promise((r) => srvT.on('listening', r));
  const openP = srvT.address().port;
  const out = spawnSync('powershell.exe', ['-NoProfile', '-Command', require('../src/renderer/server-check.js').testScript('127.0.0.1', [openP, 1])], { encoding: 'utf8', timeout: 60000 }).stdout;
  srvT.close();
  ok(new RegExp(`Porta ${openP}: ABERTA`).test(out) && /Porta 1: FECHADA/.test(out) && /TTL=|tempo|time/i.test(out), 'script do teste: ping, porta aberta e porta fechada', out);

  console.log('\n3. Links maliciosos são recusados');
  const before = fs.readdirSync(rdpDir).length;
  for (const [label, uri] of [
    ['código no link', 'stellma:rdp?d=abc";calc;"'],
    ['sem servidor', wd.uri('username:s:x\r\n')],
    ['servidor com caracteres estranhos', wd.uri('full address:s:a&calc\r\n')],
    ['outro comando', 'stellma:exec?d=' + b64url('full address:s:1.2.3.4')],
  ]) {
    h = handler(uri);
    ok(h.status !== 0, `recusa ${label}`, h.status);
  }
  await sleep(1500);
  ok(mstscPids().length === 0 && fs.readdirSync(rdpDir).length === before, 'nenhum mstsc nem arquivo novo');
  h = handler(wd.uri('full address:s:127.0.0.3\r\nalternate shell:s:cmd.exe\r\nremoteapplicationprogram:s:calc\r\nusername:s:a" b\r\n'));
  const filtered = fs.readFileSync(path.join(rdpDir, '127.0.0.3.rdp'), 'utf16le');
  ok(h.status === 0 && !/alternate shell|remoteapplication|username/.test(filtered), 'ignora configurações fora da lista (programa remoto, shell, usuário inválido)', filtered);
  await sleep(1500); killMstsc();

  console.log('\n4. Pelo Windows (como o navegador chama)');
  execFileSync('cmd.exe', ['/d', '/c', 'start', '""', wd.uri(buildRdpFile({ host: '127.0.0.4', promptCredentials: false }))]);
  await sleep(4000);
  ok(mstscPids().length > 0 && fs.existsSync(path.join(rdpDir, '127.0.0.4.rdp')), 'o Windows entrega o link stellma: ao script e o mstsc abre');
  killMstsc();

  if (process.env.STELLMA_KEEP !== '1') {
    console.log('\n5. Desativar');
    runCmd(wd.removeCmd(), 'desativar-stellma.cmd');
    ok(spawnSync('reg', ['query', 'HKCU\\Software\\Classes\\stellma']).status !== 0 && !fs.existsSync(ps1), 'desativar remove o link e o script');
  }
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})();
