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
  const r = runCmd(wd.setupCmd(), 'ativar-stellma.cmd');
  ok(/Pronto!/.test(r.stdout), 'ativar-stellma.cmd termina com "Pronto!"', r.stdout + r.stderr);
  ok(fs.existsSync(ps1), 'script abrir-rdp.ps1 gravado em %LOCALAPPDATA%\\StellMa');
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
