// Integrações com serviços nativos do sistema operacional.
// Cada função valida a entrada e usa spawn com lista de argumentos (sem shell) sempre que possível.
const { spawn, execFile } = require('child_process');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { shell } = require('electron');

const PLATFORM = process.platform; // 'win32' | 'darwin' | 'linux'
const IS_WIN = PLATFORM === 'win32';
const IS_MAC = PLATFORM === 'darwin';

// ---------- validação ----------
const HOST_RE = /^[A-Za-z0-9._:\-\[\]]{1,253}$/;      // hostname, IPv4, IPv6, host:porta
const USER_RE = /^[A-Za-z0-9._\-\\@]{0,128}$/;          // usuario, DOMINIO\usuario, user@dominio
function checkHost(h) { if (!HOST_RE.test(h || '')) throw new Error('Host inválido'); return h; }
function checkUser(u) { if (!USER_RE.test(u || '')) throw new Error('Usuário inválido'); return u || ''; }
function checkPort(p) {
  if (p === undefined || p === null || p === '') return '';
  const n = Number(p); if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('Porta inválida'); return String(n);
}

function detached(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', ...opts });
    child.on('error', reject);
    child.on('spawn', () => { child.unref(); resolve({ ok: true }); });
  });
}

function which(bin) {
  return new Promise((resolve) => {
    execFile(IS_WIN ? 'where' : 'which', [bin], (err, out) => resolve(err ? null : String(out).split(/\r?\n/)[0].trim()));
  });
}

// Escapa uma string para AppleScript entre aspas duplas
const asq = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

// ---------- Terminal ----------
// kind: 'default' | 'cmd' | 'powershell' | 'wt' | 'terminal' | 'iterm'
async function openTerminal({ kind = 'default', command = '', cwd } = {}) {
  const dir = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
  if (IS_WIN) {
    if (kind === 'wt' && await which('wt.exe')) {
      const args = ['-d', dir];
      if (command) args.push('cmd.exe', '/k', command);
      return detached('wt.exe', args);
    }
    if (kind === 'powershell' || kind === 'pwsh') {
      const exe = (await which('pwsh.exe')) ? 'pwsh.exe' : 'powershell.exe';
      const args = ['-NoExit'];
      if (command) args.push('-Command', command);
      return detached(exe, args, { cwd: dir });
    }
    // cmd (padrão) — detached no Windows abre uma janela de console própria
    return detached('cmd.exe', command ? ['/k', command] : [], { cwd: dir });
  }
  if (IS_MAC) {
    const script = `cd ${shQuote(dir)}${command ? ' && ' + command : ''}`;
    if (kind === 'iterm' && fs.existsSync('/Applications/iTerm.app')) {
      return detached('osascript', ['-e',
        `tell application "iTerm" to create window with default profile command "/bin/zsh -lc " & quoted form of ${asq(script + '; exec /bin/zsh -l')}`]);
    }
    return detached('osascript', [
      '-e', `tell application "Terminal" to do script ${asq(script)}`,
      '-e', 'tell application "Terminal" to activate',
    ]);
  }
  // Linux (para desenvolvimento)
  const term = (await which('x-terminal-emulator')) || (await which('gnome-terminal')) || (await which('xterm'));
  if (!term) throw new Error('Nenhum terminal encontrado');
  return detached(term, ['-e', 'bash', '-lc', `cd ${shQuote(dir)}; ${command || ''}; exec bash`]);
}

function shQuote(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }

// ---------- RDP (Área de Trabalho Remota) ----------
// Gera um arquivo .rdp temporário e abre com o cliente nativo:
//  Windows -> mstsc.exe   |   Mac -> "Windows App" / "Microsoft Remote Desktop" (App Store)
async function openRdp({ host, port, user, fullscreen = true, multimon = false, width, height }) {
  checkHost(host); checkUser(user); port = checkPort(port);
  const lines = [
    `full address:s:${host}${port ? ':' + port : ''}`,
    `screen mode id:i:${fullscreen ? 2 : 1}`,
    `use multimon:i:${multimon ? 1 : 0}`,
    'prompt for credentials:i:1',
    'redirectclipboard:i:1',
    'audiomode:i:0',
    'drivestoredirect:s:',
  ];
  if (user) lines.push(`username:s:${user}`);
  if (!fullscreen && width && height) lines.push(`desktopwidth:i:${Number(width)}`, `desktopheight:i:${Number(height)}`);
  const file = path.join(os.tmpdir(), `stellma-${host.replace(/[^A-Za-z0-9.-]/g, '_')}.rdp`);
  fs.writeFileSync(file, lines.join('\r\n'), 'utf8');
  if (IS_WIN) return detached('mstsc.exe', [file]);
  if (IS_MAC) {
    // tenta "Windows App" (novo nome), depois "Microsoft Remote Desktop", depois o app padrão para .rdp
    for (const app of ['Windows App', 'Microsoft Remote Desktop']) {
      if (fs.existsSync(`/Applications/${app}.app`)) return detached('open', ['-a', app, file]);
    }
    const err = await shell.openPath(file);
    if (err) throw new Error('Instale o "Windows App" da Mac App Store para usar RDP no Mac.');
    return { ok: true };
  }
  const xf = await which('xfreerdp');
  if (xf) return detached(xf, [`/v:${host}${port ? ':' + port : ''}`, ...(user ? [`/u:${user}`] : [])]);
  throw new Error('Cliente RDP não encontrado');
}

// ---------- VNC / Compartilhamento de Tela ----------
async function openVnc({ host, port }) {
  checkHost(host); port = checkPort(port);
  await shell.openExternal(`vnc://${host}${port ? ':' + port : ''}`); // Mac: Compartilhamento de Tela nativo
  return { ok: true };
}

// ---------- SSH ----------
async function openSsh({ host, port, user, kind }) {
  checkHost(host); checkUser(user); port = checkPort(port);
  const target = user ? `${user}@${host}` : host;
  return openTerminal({ kind, command: `ssh ${port ? '-p ' + port + ' ' : ''}${target}` });
}

// ---------- Ferramentas do sistema ----------
const SYSTEM_TOOLS = {
  win32: {
    taskmgr: ['taskmgr.exe', []],
    explorer: ['explorer.exe', []],
    control: ['control.exe', []],
    settings: ['url', 'ms-settings:'],
    services: ['mmc.exe', ['services.msc']],
    eventvwr: ['eventvwr.exe', []],
    devmgmt: ['mmc.exe', ['devmgmt.msc']],
    regedit: ['regedit.exe', []],
    network: ['control.exe', ['ncpa.cpl']],
    printers: ['control.exe', ['printers']],
    sysinfo: ['msinfo32.exe', []],
    snip: ['url', 'ms-screenclip:'],
  },
  darwin: {
    taskmgr: ['open', ['-a', 'Activity Monitor']],
    explorer: ['open', [os.homedir()]],
    settings: ['open', ['-a', 'System Settings']],
    console: ['open', ['-a', 'Console']],
    diskutil: ['open', ['-a', 'Disk Utility']],
    keychain: ['open', ['-a', 'Keychain Access']],
    network: ['url', 'x-apple.systempreferences:com.apple.Network-Settings.extension'],
    sysinfo: ['open', ['-a', 'System Information']],
    screenshot: ['open', ['-a', 'Screenshot']],
    sharing: ['open', ['-a', 'Screen Sharing']],
  },
  linux: {
    explorer: ['xdg-open', [os.homedir()]],
  },
};
async function openSystemTool(id) {
  const entry = (SYSTEM_TOOLS[PLATFORM] || {})[id];
  if (!entry) throw new Error('Ferramenta não disponível neste sistema');
  const [cmd, args] = entry;
  if (cmd === 'url') { await shell.openExternal(args); return { ok: true }; }
  return detached(cmd, args);
}
function listSystemTools() { return Object.keys(SYSTEM_TOOLS[PLATFORM] || {}); }

// ---------- Executar comando com saída ao vivo ----------
const running = new Map();
let nextId = 1;
function runCommand(command, onData, onExit, cwd) {
  const id = nextId++;
  const opts = { cwd: cwd && fs.existsSync(cwd) ? cwd : os.homedir(), windowsHide: true };
  const child = IS_WIN
    ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], opts)
    : spawn(process.env.SHELL || '/bin/bash', ['-lc', command], opts);
  running.set(id, child);
  child.stdout.on('data', (d) => onData(id, d.toString()));
  child.stderr.on('data', (d) => onData(id, d.toString()));
  child.on('error', (e) => { onData(id, `\n[erro] ${e.message}\n`); });
  child.on('close', (code) => { running.delete(id); onExit(id, code); });
  return id;
}
function killCommand(id) { const c = running.get(id); if (c) c.kill(); return { ok: !!c }; }

// Comandos de rede prontos (multiplataforma)
function networkCommand(tool, host) {
  if (tool !== 'ipconfig' && tool !== 'ports') checkHost(host);
  switch (tool) {
    case 'ping': return IS_WIN ? `ping -n 4 ${host}` : `ping -c 4 ${host}`;
    case 'trace': return IS_WIN ? `tracert -d -h 20 ${host}` : `traceroute -m 20 ${host}`;
    case 'dns': return `nslookup ${host}`;
    case 'port': {
      const [h, p] = host.includes(':') && !host.startsWith('[') ? host.split(':') : [host, '3389'];
      checkPort(p);
      return IS_WIN ? `Test-NetConnection -ComputerName ${h} -Port ${p} | Format-List` : `nc -vz -G 3 ${h} ${p} 2>&1 || nc -vz -w 3 ${h} ${p}`;
    }
    case 'ipconfig': return IS_WIN ? 'ipconfig /all' : (IS_MAC ? 'ifconfig | grep -E "^[a-z]|inet "' : 'ip addr');
    case 'ports': return IS_WIN ? 'netstat -ano | Select-String LISTENING' : (IS_MAC ? 'lsof -nP -iTCP -sTCP:LISTEN' : 'ss -tlnp');
    default: throw new Error('Ferramenta de rede desconhecida');
  }
}

// ---------- Informações do sistema ----------
function systemInfo() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const [name, list] of Object.entries(nets)) for (const n of list || []) if (!n.internal && n.family === 'IPv4') ips.push(`${name}: ${n.address}`);
  return {
    platform: PLATFORM,
    platformName: IS_WIN ? 'Windows' : IS_MAC ? 'macOS' : 'Linux',
    release: os.release(),
    arch: os.arch(),
    hostname: os.hostname(),
    user: os.userInfo().username,
    cpus: `${os.cpus().length}x ${os.cpus()[0]?.model || ''}`.trim(),
    memory: `${(os.freemem() / 2 ** 30).toFixed(1)} GB livres de ${(os.totalmem() / 2 ** 30).toFixed(1)} GB`,
    uptime: `${Math.floor(os.uptime() / 3600)} h`,
    ips,
    tools: listSystemTools(),
  };
}

// ---------- Claude Code ----------
async function openClaudeCode({ cwd, kind }) {
  return openTerminal({ kind, cwd, command: 'claude' });
}

module.exports = {
  PLATFORM, openTerminal, openRdp, openVnc, openSsh, openSystemTool, runCommand, killCommand,
  networkCommand, systemInfo, openClaudeCode,
};
