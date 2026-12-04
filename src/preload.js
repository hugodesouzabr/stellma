const { contextBridge, ipcRenderer } = require('electron');

// API exposta para a interface web. Se a mesma UI rodar no navegador (versão web),
// window.stellma não existe e a UI esconde os recursos que precisam do sistema.
contextBridge.exposeInMainWorld('stellma', {
  mode: 'desktop',
  platform: process.platform,
  info: () => ipcRenderer.invoke('sys:info'),
  openTerminal: (opts) => ipcRenderer.invoke('terminal:open', opts),
  openRdp: (opts) => ipcRenderer.invoke('rdp:open', opts),
  openVnc: (opts) => ipcRenderer.invoke('vnc:open', opts),
  openSsh: (opts) => ipcRenderer.invoke('ssh:open', opts),
  openTool: (id) => ipcRenderer.invoke('tool:open', id),
  openClaude: (opts) => ipcRenderer.invoke('claude:open', opts),
  netCommand: (tool, host) => ipcRenderer.invoke('net:command', { tool, host }),
  run: (command, cwd) => ipcRenderer.invoke('cmd:run', { command, cwd }),
  kill: (id) => ipcRenderer.invoke('cmd:kill', id),
  onData: (cb) => ipcRenderer.on('cmd:data', (_e, m) => cb(m)),
  onExit: (cb) => ipcRenderer.on('cmd:exit', (_e, m) => cb(m)),
  listConnections: () => ipcRenderer.invoke('conn:list'),
  saveConnections: (list) => ipcRenderer.invoke('conn:save', list),
  pickFolder: () => ipcRenderer.invoke('dialog:folder'),
  checkPort: (opts) => ipcRenderer.invoke('net:check', opts),
  secretGet: (key) => ipcRenderer.invoke('secret:get', key),
  secretSet: (key, value) => ipcRenderer.invoke('secret:set', { key, value }),
  secretClear: (key) => ipcRenderer.invoke('secret:clear', key),
  saveFile: (opts) => ipcRenderer.invoke('file:save', opts),
});
