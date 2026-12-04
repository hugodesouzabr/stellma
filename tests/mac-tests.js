// Testes da parte Mac do app desktop. Rodar: npm run test:mac (funciona em qualquer sistema:
// simula o macOS e registra os comandos que seriam executados, sem abrir nada de verdade).
const path = require('path'); const fs = require('fs'); const os = require('os');
const Module = require('module');
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra); } };

// ---- simula macOS ----
Object.defineProperty(process, 'platform', { value: 'darwin' });
const calls = []; let openFails = new Set(); let mdfindOut = '';
const fakeCp = {
  execFile: (cmd, args, opts, cb) => {
    if (typeof opts === 'function') cb = opts;
    calls.push([cmd, ...args]);
    if (cmd === 'mdfind') return cb(null, mdfindOut, '');
    if (cmd === 'open' && openFails.has(args[0] + ' ' + args[1])) { const e = new Error('fail'); e.code = 1; return cb(e, '', 'Unable to find application'); }
    cb(null, '', '');
  },
  spawn: (cmd, args) => { calls.push([cmd, ...args]); const ee = new (require('events'))(); setTimeout(() => ee.emit('spawn')); ee.unref = () => {}; return ee; },
};
const opened = [];
const fakeElectron = { shell: { openExternal: async (u) => { opened.push(u); }, openPath: async () => '' } };
const orig = Module._load;
Module._load = function (req, ...a) { if (req === 'electron') return fakeElectron; if (req === 'child_process') return fakeCp; return orig.call(this, req, ...a); };
const integ = require('../src/integrations.js');
const mac = require('../src/mac.js');
const last = () => calls[calls.length - 1] || [];
const lastCommandFile = () => { const c = calls.filter((x) => x[0] === 'open' && /\.command$/.test(x[x.length - 1])).pop(); return c && fs.readFileSync(c[c.length - 1], 'utf8'); };

(async () => {
  console.log('\n1. RDP no Windows App');
  calls.length = 0;
  await integ.openRdp({ host: '10.1.2.3', port: '3390', user: 'XYZ\\suporte', resolution: '1920x1080', multimon: true });
  const o = last();
  ok(o[0] === 'open' && o[1] === '-b' && o[2] === 'com.microsoft.rdc.macos', 'abre o .rdp pelo identificador do Windows App', JSON.stringify(o));
  const rdp = fs.readFileSync(o[3], 'utf8');
  ok(rdp.includes('full address:s:10.1.2.3:3390') && rdp.includes('username:s:XYZ\\suporte') && rdp.includes('desktopwidth:i:1920') && rdp.includes('use multimon:i:1'), 'arquivo .rdp com host, porta, usuário e opções');
  ok(!/password/i.test(rdp), 'senha nunca vai para o arquivo .rdp');

  calls.length = 0; openFails = new Set(['-b com.microsoft.rdc.macos']); mdfindOut = '/Users/hugo/Apps/Windows App.app\n';
  await integ.openRdp({ host: 'srv01' });
  ok(last()[0] === 'open' && last()[1] === '-a' && last()[2] === '/Users/hugo/Apps/Windows App.app', 'se o identificador falhar, acha o app pelo Spotlight', JSON.stringify(last()));

  calls.length = 0; mdfindOut = ''; opened.length = 0;
  let err = null; try { await mac.openRdpFile('/tmp/x.rdp', { openExternal: async (u) => opened.push(u) }); } catch (e) { err = e; }
  ok(err && /Windows App/.test(err.message) && opened[0] === mac.APP_STORE_WINDOWS_APP, 'sem Windows App: mensagem clara e abre a App Store', err && err.message);
  openFails = new Set();

  let bad = null; try { await integ.openRdp({ host: 'x; rm -rf /' }); } catch (e) { bad = e; }
  ok(bad && /Host/.test(bad.message), 'recusa host com caracteres perigosos');

  console.log('\n2. SSH e Terminal (sem pedir permissão de automação)');
  calls.length = 0;
  await integ.openSsh({ host: 'srv.empresa.local', port: '2222', user: 'hugo' });
  let o2 = last(); let cmd = lastCommandFile();
  ok(o2[0] === 'open' && o2[1] === '-a' && o2[2] === 'Terminal' && o2[3].endsWith('.command'), 'abre o Terminal com um arquivo .command', JSON.stringify(o2));
  ok(cmd && cmd.includes('ssh -p 2222 hugo@srv.empresa.local'), 'o Terminal roda ssh -p 2222 hugo@srv.empresa.local', cmd);
  ok(!calls.some((c) => c[0] === 'osascript'), 'não usa AppleScript (sem pedido de "controlar o Terminal")');
  ok((fs.statSync(o2[3]).mode & 0o777) === 0o700, 'arquivo temporário só do usuário (700)');
  ok(cmd.includes('rm -f '), 'o arquivo temporário se apaga ao rodar');

  calls.length = 0;
  await integ.openTerminal({ kind: 'terminal', command: 'ping -c 4 10.0.0.1', cwd: os.tmpdir() });
  cmd = lastCommandFile();
  ok(cmd.includes(`cd '${os.tmpdir()}'`) && cmd.includes('ping -c 4 10.0.0.1'), 'abre o Terminal na pasta escolhida rodando o comando');

  console.log('\n3. VNC (Compartilhamento de Tela)');
  opened.length = 0;
  await integ.openVnc({ host: '10.0.0.9', user: 'EMPRESA\\hugo' });
  ok(opened[0] === 'vnc://hugo@10.0.0.9', 'vnc:// com usuário (sem domínio) abre o Compartilhamento de Tela', opened[0]);
  opened.length = 0; await integ.openVnc({ host: 'mac-mini', port: '5901' });
  ok(opened[0] === 'vnc://mac-mini:5901', 'vnc:// com porta', opened[0]);

  console.log('\n4. Atalhos do sistema e rede');
  const info = integ.systemInfo();
  ok(info.platformName === 'macOS' && info.tools.includes('keychain') && info.tools.includes('taskmgr'), 'lista os atalhos do Mac (Monitor de Atividade, Acesso às Chaves…)');
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/app.js'), 'utf8');
  const missing = info.tools.filter((t) => !new RegExp(`\\b${t}:`).test(appJs));
  ok(!missing.length, 'todo atalho do Mac tem nome em português na tela', missing.join(','));
  calls.length = 0; await integ.openSystemTool('taskmgr');
  ok(last().join(' ') === 'open -a Activity Monitor', 'Gerenciador de tarefas abre o Monitor de Atividade');
  opened.length = 0; await integ.openSystemTool('network');
  ok(opened[0] === 'x-apple.systempreferences:com.apple.Network-Settings.extension', 'Rede abre Ajustes do Sistema › Rede');
  ok(integ.networkCommand('ping', '8.8.8.8') === 'ping -c 4 8.8.8.8', 'ping do Mac (-c 4)');
  ok(integ.networkCommand('port', 'srv:22').includes('nc -vz -G 3 srv 22'), 'teste de porta com nc do Mac');
  ok(integ.networkCommand('ports').startsWith('lsof'), 'portas abertas com lsof');

  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
