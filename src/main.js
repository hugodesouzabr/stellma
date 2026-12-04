const APP_NAME = require('../package.json').productName;
const { app, BrowserWindow, ipcMain, dialog, Notification, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const integ = require('./integrations');

let win;
const storeFile = () => path.join(app.getPath('userData'), 'connections.json');
function loadStore() { try { return JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch { return []; } }
function saveStore(list) { fs.mkdirSync(path.dirname(storeFile()), { recursive: true }); fs.writeFileSync(storeFile(), JSON.stringify(list, null, 2)); }

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 780, minWidth: 900, minHeight: 600,
    title: APP_NAME,
    backgroundColor: '#0f1117',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: ['--app-name=' + APP_NAME],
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
      if (!win?.isFocused() && Notification.isSupported()) new Notification({ title: APP_NAME, body: `Comando terminou (código ${code})` }).show();
    }, cwd);
  return { id };
});
handle('cmd:kill', (id) => integ.killCommand(id));
handle('conn:list', () => ({ list: loadStore() }));
handle('conn:save', (d) => { saveStore(d && typeof d === 'object' ? d : {}); return {}; });
handle('dialog:folder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return { path: r.canceled ? null : r.filePaths[0] };
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
