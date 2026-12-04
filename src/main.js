const { app, BrowserWindow, ipcMain, dialog, Notification, shell, safeStorage } = require('electron');
const net = require('net');
const path = require('path');
const fs = require('fs');
const integ = require('./integrations');

let win;
// Testes automatizados usam uma pasta de dados separada
if (process.env.STELLMA_USER_DATA) app.setPath('userData', process.env.STELLMA_USER_DATA);
const storeFile = () => path.join(app.getPath('userData'), 'connections.json');
function loadStore() { try { return JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch { return []; } }
function saveStore(list) { fs.mkdirSync(path.dirname(storeFile()), { recursive: true }); fs.writeFileSync(storeFile(), JSON.stringify(list, null, 2)); }

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 780, minWidth: 900, minHeight: 600,
    title: 'Stellma',
    backgroundColor: '#0f1117',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Links externos abrem no navegador padrão
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

// Envolve handlers: retorna {ok,error} em vez de lançar
const handle = (ch, fn) => ipcMain.handle(ch, async (_e, arg) => {
  try { return { ok: true, ...(await fn(arg)) }; } catch (e) { return { ok: false, error: e.message }; }
});

handle('sys:info', () => integ.systemInfo());
handle('terminal:open', (a) => integ.openTerminal(a || {}));
handle('rdp:open', (a) => integ.openRdp(a));
handle('vnc:open', (a) => integ.openVnc(a));
handle('ssh:open', (a) => integ.openSsh(a));
handle('tool:open', (id) => integ.openSystemTool(id));
handle('claude:open', (a) => integ.openClaudeCode(a || {}));
handle('net:command', ({ tool, host }) => ({ command: integ.networkCommand(tool, host) }));
handle('cmd:run', ({ command, cwd }) => {
  const id = integ.runCommand(command,
    (rid, data) => win?.webContents.send('cmd:data', { id: rid, data }),
    (rid, code) => {
      win?.webContents.send('cmd:exit', { id: rid, code });
      if (!win?.isFocused() && Notification.isSupported()) new Notification({ title: 'Stellma', body: `Comando terminou (código ${code})` }).show();
    }, cwd);
  return { id };
});
handle('cmd:kill', (id) => integ.killCommand(id));
handle('conn:list', () => ({ list: loadStore() }));
handle('conn:save', (d) => { saveStore(d && typeof d === 'object' ? d : {}); return {}; });
// ---------- teste de porta TCP (nativo) ----------
function checkPort({ host, port, timeout = 3000 } = {}) {
  integ.checkHostPort(host, port);
  return new Promise((resolve) => {
    const t0 = Date.now(); const sock = new net.Socket(); let done = false;
    const end = (open, error) => { if (done) return; done = true; sock.destroy(); resolve({ open, ms: Date.now() - t0, ...(error ? { error } : {}) }); };
    sock.setTimeout(Math.min(Math.max(Number(timeout) || 3000, 200), 15000));
    sock.once('connect', () => end(true));
    sock.once('timeout', () => end(false, 'Sem resposta (tempo esgotado)'));
    sock.once('error', (e) => end(false, e.code === 'ECONNREFUSED' ? 'Porta fechada (conexão recusada)' : e.code === 'ENOTFOUND' ? 'Nome não encontrado (DNS)' : e.message));
    sock.connect(Number(port), host.replace(/^\[|\]$/g, ''));
  });
}
handle('net:check', (a) => checkPort(a || {}));

// ---------- segredos guardados pelo sistema (Mac: Keychain · Windows: DPAPI) ----------
const secretFile = () => path.join(app.getPath('userData'), 'secrets.json');
const KEY_RE = /^[A-Za-z0-9._-]{1,64}$/;
function readSecrets() { try { return JSON.parse(fs.readFileSync(secretFile(), 'utf8')); } catch { return {}; } }
function writeSecrets(o) { fs.mkdirSync(path.dirname(secretFile()), { recursive: true }); fs.writeFileSync(secretFile(), JSON.stringify(o), { mode: 0o600 }); }
handle('secret:get', (key) => {
  if (!KEY_RE.test(key || '')) throw new Error('Chave inválida');
  const available = safeStorage.isEncryptionAvailable(); const v = readSecrets()[key];
  if (!available || !v) return { value: null, available };
  try { return { value: safeStorage.decryptString(Buffer.from(v, 'base64')), available }; } catch { return { value: null, available }; }
});
handle('secret:set', ({ key, value } = {}) => {
  if (!KEY_RE.test(key || '') || typeof value !== 'string') throw new Error('Dados inválidos');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('O cofre do sistema não está disponível');
  const o = readSecrets(); o[key] = safeStorage.encryptString(value).toString('base64'); writeSecrets(o); return {};
});
handle('secret:clear', (key) => { const o = readSecrets(); delete o[key]; writeSecrets(o); return {}; });

// ---------- salvar arquivo com diálogo ----------
handle('file:save', async ({ name, text } = {}) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), path.basename(String(name || 'stellma.txt'))) });
  if (r.canceled || !r.filePath) return { path: null };
  fs.writeFileSync(r.filePath, String(text ?? ''), 'utf8'); return { path: r.filePath };
});

handle('dialog:folder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return { path: r.canceled ? null : r.filePaths[0] };
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
