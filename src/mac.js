// Integrações só do macOS. Reaproveita os apps que já vêm no Mac ou que o usuário já usa:
//  RDP -> Windows App (antigo Microsoft Remote Desktop) · SSH/comandos -> Terminal ou iTerm2
//  VNC -> Compartilhamento de Tela · senha mestra -> Keychain (via safeStorage, em main.js)
const { spawn, execFile } = require('child_process');
const os = require('os');
const fs = require('fs');
const path = require('path');

// Windows App e o antigo Microsoft Remote Desktop usam o mesmo identificador
const RDP_BUNDLE = 'com.microsoft.rdc.macos';
const APP_STORE_WINDOWS_APP = 'macappstore://apps.apple.com/app/id1295203466';

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 15000 }, (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}
const shQuote = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

// Onde está um app pelo identificador (Spotlight); funciona mesmo fora de /Applications
async function appPath(bundleId) {
  const r = await run('mdfind', [`kMDItemCFBundleIdentifier == "${bundleId}"`]);
  const found = r.stdout.split('\n').map((s) => s.trim()).find((p) => p.endsWith('.app'));
  if (found) return found;
  for (const p of ['/Applications/Windows App.app', '/Applications/Microsoft Remote Desktop.app', path.join(os.homedir(), 'Applications/Windows App.app')]) if (fs.existsSync(p)) return p;
  return null;
}

// Abre o .rdp no Windows App. Retorna erro amigável (com link da App Store) se não estiver instalado.
async function openRdpFile(file, { openExternal } = {}) {
  const r = await run('open', ['-b', RDP_BUNDLE, file]);
  if (r.code === 0) return { ok: true, app: 'Windows App' };
  const p = await appPath(RDP_BUNDLE);
  if (p) { const r2 = await run('open', ['-a', p, file]); if (r2.code === 0) return { ok: true, app: path.basename(p, '.app') }; }
  if (openExternal) await openExternal(APP_STORE_WINDOWS_APP).catch(() => {});
  throw new Error('O Windows App não está instalado. Abri a App Store para você instalar (é gratuito).');
}

// Abre o Terminal (ou iTerm2) rodando um comando. Usa um arquivo .command temporário em vez de
// AppleScript, assim o macOS não pede permissão de "controlar o Terminal".
function commandFile(script) {
  const dir = path.join(os.tmpdir(), 'stellma');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `stellma-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.command`);
  // o próprio arquivo se apaga ao rodar; no fim abre um shell normal na mesma janela
  fs.writeFileSync(file, `#!/bin/zsh -l\nrm -f ${shQuote(file)}\n${script}\nexec /bin/zsh -l\n`, { mode: 0o700 });
  return file;
}
function iTermInstalled() { return fs.existsSync('/Applications/iTerm.app') || fs.existsSync(path.join(os.homedir(), 'Applications/iTerm.app')); }

async function openTerminal({ kind = 'terminal', command = '', cwd } = {}) {
  const dir = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
  const file = commandFile(`cd ${shQuote(dir)}${command ? '\n' + command : ''}`);
  const app = kind === 'iterm' && iTermInstalled() ? 'iTerm' : 'Terminal';
  const r = await run('open', ['-a', app, file]);
  if (r.code !== 0) throw new Error(`Não consegui abrir o ${app}: ${r.stderr.trim() || 'erro ' + r.code}`);
  return { ok: true };
}

// VNC: Compartilhamento de Tela nativo; o usuário vai no link para o app já preencher
function vncUrl({ host, port, user }) {
  const u = user ? encodeURIComponent(user.replace(/^.*\\/, '')) + '@' : '';
  return `vnc://${u}${host}${port ? ':' + port : ''}`;
}

// Atalhos do sistema no Mac (ajustes por link x-apple.systempreferences)
const PREF = (id) => ['url', `x-apple.systempreferences:${id}`];
const TOOLS = {
  taskmgr: ['open', ['-a', 'Activity Monitor']],
  explorer: ['open', [os.homedir()]],
  settings: ['open', ['-a', 'System Settings']],
  console: ['open', ['-a', 'Console']],
  diskutil: ['open', ['-a', 'Disk Utility']],
  keychain: ['open', ['-b', 'com.apple.keychainaccess']],
  sysinfo: ['open', ['-a', 'System Information']],
  screenshot: ['open', ['-a', 'Screenshot']],
  sharing: ['open', ['-b', 'com.apple.ScreenSharing']],
  network: PREF('com.apple.Network-Settings.extension'),
  security: PREF('com.apple.settings.PrivacySecurity.extension'),
  softwareupdate: PREF('com.apple.Software-Update-Settings.extension'),
  display: PREF('com.apple.Displays-Settings.extension'),
  printers: PREF('com.apple.Print-Scanner-Settings.extension'),
  bluetooth: PREF('com.apple.BluetoothSettings'),
  remotelogin: PREF('com.apple.Sharing-Settings.extension'),
};

module.exports = { RDP_BUNDLE, APP_STORE_WINDOWS_APP, openRdpFile, openTerminal, commandFile, vncUrl, TOOLS, appPath, shQuote };
