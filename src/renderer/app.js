// Interface do app. Mesma UI para a versão web (navegador) e para o app desktop opcional.
const api = window.stellma;
const WEB = api.mode === 'web';
if (window.STELLMA_VERSION && document.getElementById('appVersion')) document.getElementById('appVersion').textContent = 'v' + window.STELLMA_VERSION;
// Nome do app vem do package.json (build web substitui __APP_NAME__; no desktop vem do preload)
const APP_NAME = api.appName || (document.title.includes('__APP_NAME__') ? 'App' : document.title);
document.title = APP_NAME; document.querySelectorAll('.app-name').forEach((e) => { e.textContent = APP_NAME; });
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
let info = { platform: api.platform || 'other', platformName: '', tools: [] };

document.body.dataset.mode = api.mode;
$$('[data-only]').forEach((el) => { if (el.dataset.only !== api.mode) el.remove(); });

function toast(msg, bad = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 5000);
}
async function call(fn, okMsg) {
  let r;
  try { r = await fn(); } catch (e) { r = { ok: false, error: e.message }; }
  if (!r || !r.ok) toast(r?.error || 'Falhou', true); else if (r.hint || okMsg) toast(r.hint || okMsg);
  return r;
}
async function copyText(text) {
  const done = api.copy ? await api.copy(text) : (await navigator.clipboard.writeText(text), true);
  toast(done ? 'Copiado. Cole no terminal.' : 'Não consegui copiar', !done);
}

// ---------- navegação ----------
const TITLES = {
  home: ['Home', 'Tudo o que você precisa, em um só lugar', 'home'],
  conn: ['Servidores & Equipamentos', 'Grupos, servidores e credenciais', 'servers'],
  infra: ['Ferramentas', 'Ferramentas de rede, sempre gratuitas', 'tools'],
  term: ['Comandos', 'Comandos prontos para copiar', 'terminal'],
  alerts: ['Alertas e histórico', 'O que mudou nos seus servidores', 'bell'],
  tools: ['Configurações do sistema', 'Atalhos para as telas do sistema', 'settings'],
  claude: ['Claude Code', 'Abrir ou instalar o Claude Code', 'claude'],
};
function show(view, focus) {
  $$('nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view && (b.dataset.focus || '') === (focus || '')));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  const t = TITLES[view] || TITLES.home;
  $('#topTitle').textContent = focus === 'groups' ? 'Grupos / Empresas' : t[0]; $('#topSub').textContent = t[1];
  const ico = $('#topIco'); ico.dataset.icon = focus === 'groups' ? 'groups' : t[2]; ico.innerHTML = ''; if (window.StellmaIcons) window.StellmaIcons.fill(ico.parentNode);
  if (view === 'alerts' && window.stellmaStatus) window.stellmaStatus.renderAlerts();
  if (focus === 'groups') setTimeout(() => { const t2 = $('#tree'); if (t2) t2.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 0);
  else { $('main').scrollTop = 0; window.scrollTo(0, 0); }
}
window.stellmaShow = show;
$$('nav button[data-view]').forEach((b) => b.addEventListener('click', () => show(b.dataset.view, b.dataset.focus)));
$$('[data-goto]').forEach((b) => b.addEventListener('click', () => show(b.dataset.goto, b.dataset.focus)));
$('#bellBtn').addEventListener('click', () => show('alerts'));
// Internet ligada/desligada no rodapé do menu
function netState() { const on = navigator.onLine; $('#netDot').className = 'dot ' + (on ? 'ok' : 'bad'); $('#netState').textContent = on ? 'Conectado' : 'Sem internet'; }
window.addEventListener('online', netState); window.addEventListener('offline', netState); netState();

// Busca geral: servidor, IP ou ferramenta
(function search() {
  const input = $('#globalSearch'); const box = $('#searchResults');
  const norm = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  function results(q) {
    const out = []; if (!q) return out;
    const tools = (window.StellmaTools && window.StellmaTools.TOOLS) || [];
    for (const [id, name, desc] of tools) if (norm(name + ' ' + desc).includes(q)) out.push({ kind: 'Ferramenta', label: name, sub: desc, go: () => window.stellmaTools.open(id) });
    const data = window.stellmaConnections && window.stellmaConnections.data;
    const filterTree = (v, focus) => { show('conn', focus); $('#treeSearch').value = v; $('#treeSearch').dispatchEvent(new Event('input')); };
    if (data) for (const c of data.connections) if (norm([c.name, c.host].join(' ')).includes(q)) out.push({ kind: 'Servidor', label: c.name || c.host, sub: c.host, go: () => filterTree(c.host || c.name) });
    if (data) for (const g of data.groups) if (norm(g.name).includes(q)) out.push({ kind: 'Grupo', label: g.name, sub: 'Grupo / empresa', go: () => filterTree(g.name, 'groups') });
    return out.slice(0, 8);
  }
  function render() {
    const r = results(norm(input.value.trim())); box.innerHTML = ''; box.hidden = !input.value.trim();
    if (!r.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Nada encontrado.'; box.appendChild(p); return; }
    for (const it of r) {
      const b = document.createElement('button'); b.type = 'button';
      const k = document.createElement('small'); k.textContent = it.kind;
      const l = document.createElement('strong'); l.textContent = it.label;
      const sub = document.createElement('span'); sub.textContent = it.sub;
      b.append(k, l, sub); b.onclick = () => { box.hidden = true; input.value = ''; it.go(); }; box.appendChild(b);
    }
  }
  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const f = box.querySelector('button'); if (f) f.click(); }
    if (e.key === 'Escape') { input.value = ''; box.hidden = true; }
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.top-search')) box.hidden = true; });
})();

// ---------- início ----------
async function loadInfo() {
  const r = await api.info(); if (r.ok) info = r;
  $('#osBadge').textContent = `${WEB ? 'web' : 'desktop'} · ${info.platformName}`;
  const rows = [
    ['Sistema', `${info.platformName} ${info.release || ''} ${info.arch ? '(' + info.arch + ')' : ''}`], ['Computador', WEB ? '' : info.hostname],
    ['Usuário', info.user], ['Navegador', info.browser], ['Processador', info.cpus], ['Memória', info.memory], ['Tela', info.screen],
    ['Conexão', info.online], ['Idioma / fuso', info.language ? `${info.language} · ${info.timezone}` : ''],
    ['Ligado há', info.uptime], ['IPs', (info.ips || []).join('\n')],
  ];
  $('#sysGrid').innerHTML = '';
  for (const [k, v] of rows) {
    if (!v || !String(v).trim()) continue;
    const d = document.createElement('div'); d.className = 'stat';
    d.innerHTML = '<span></span><strong></strong>';
    d.children[0].textContent = k; d.children[1].textContent = v; $('#sysGrid').appendChild(d);
  }
  // IP público fica no painel (dashboard.js)
  if (WEB && !api.canDownload) $('#exportConns')?.remove();
  if (['win32', 'darwin'].includes(info.platform)) $('#cmdOs').value = info.platform;
  buildTermButtons(); buildTools(); renderCmdLib(); renderInstall();
}
$$('[data-quick]').forEach((b) => b.addEventListener('click', () => {
  const q = b.dataset.quick;
  if (q === 'terminal') return call(() => api.openTerminal({}));
  return call(() => api.openTool(q));
}));

// ---------- conexões (abrir) — cadastro, grupos e credenciais ficam em connections.js ----------
// iPhone: o Windows App guarda a orientação da PRIMEIRA conexão de cada servidor (descoberta do Hugo,
// 2026-12-04): se ela for feita com o celular na horizontal, as próximas já abrem na horizontal.
// Então, só na primeira conexão de cada servidor e só se o celular estiver em pé, o StellMa pede para
// virar e abre sozinho quando virar. Depois disso nunca mais pede.
const portrait = () => window.matchMedia('(orientation: portrait)').matches;
let rotatePending = null;
const LAND_KEY = 'stellma.landscapeDone';
const landKey = (c) => `${(c.host || '').toLowerCase()}:${c.port || 3389}`;
function landList() { try { return JSON.parse(localStorage.getItem(LAND_KEY) || '[]'); } catch { return []; } }
function landDone(c) { return landList().includes(landKey(c)); }
function markLand(c) { try { const l = landList().filter((k) => k !== landKey(c)); l.push(landKey(c)); localStorage.setItem(LAND_KEY, JSON.stringify(l.slice(-500))); } catch {} }
function needsRotate(c) {
  return WEB && api.platform === 'ios' && !api.embedded && (c.type || 'rdp') === 'rdp' && !c.noShortcut && !c.viaLink
    && api.shortcut && api.shortcut.ready() && !landDone(c) && portrait();
}
function updateRotate() {
  if (!rotatePending) return;
  const land = !portrait();
  $('#rotateGo').hidden = !land;
  $('#rotateMsg').textContent = land ? 'Pronto. Abrindo no Windows App…' : 'Vire o celular para conectar. Abre sozinho.';
  if (land && !rotatePending.fired) { rotatePending.fired = true; const p = rotatePending; setTimeout(() => { if (rotatePending === p) finishRotate(); }, 350); }
}
function finishRotate() {
  const p = rotatePending; if (!p) return;
  rotatePending = null; $('#rotate').hidden = true;
  return openConnection(p.c, p.box);
}
window.matchMedia('(orientation: portrait)').addEventListener('change', updateRotate);
window.addEventListener('orientationchange', () => setTimeout(updateRotate, 200));
$('#rotateGo').onclick = finishRotate;
$('#rotateCancel').onclick = () => { rotatePending = null; $('#rotate').hidden = true; };

// Windows: o Conectar faz a ativação sozinho quando falta (ou está desatualizada) e depois conecta.
function needsActivation(c) { const wd = api.winDirect; return WEB && wd && wd.available && (c.type || 'rdp') === 'rdp' && !wd.ready() && !wd.useFile(); }
function activateThenConnect(c, box) {
  const wd = api.winDirect;
  return new Promise((resolve) => {
    const m = $('#activate');
    const update = wd.needsUpdate();
    if (!wd.pending()) wd.enable();
    $('#activateTitle').textContent = update ? 'Atualizar este PC' : 'Primeira vez neste PC';
    $('#activateMsg').textContent = `Para ${c.name || c.host} abrir direto${c.password ? ', já com a senha salva' : ''}, este PC precisa de um ajuste ${update ? 'novo' : 'único'}. O arquivo já foi baixado.`;
    m.hidden = false;
    const done = (r) => { m.hidden = true; $('#activateGo').onclick = $('#activateAgain').onclick = $('#activateCancel').onclick = $('#activateFile').onclick = null; resolve(r); };
    $('#activateGo').onclick = () => { wd.confirm(); renderWinDirect(); done(openConnection(c, box)); };
    $('#activateAgain').onclick = () => { wd.enable(); toast('Baixado de novo: abra o ativar-stellma.cmd'); };
    $('#activateCancel').onclick = () => done({ ok: false, cancelled: true });
    $('#activateFile').onclick = () => { wd.setUseFile(); done(openConnection(c, box)); };
  });
}
async function connect(c, box = $('#connHint')) {
  if (needsActivation(c)) return activateThenConnect(c, box);
  if (needsRotate(c)) {
    rotatePending = { c, box, fired: false };
    $('#rotateName').textContent = c.name || c.host; $('#rotate').hidden = false; updateRotate();
    return { ok: true, deferred: true };
  }
  return openConnection(c, box);
}
async function openConnection(c, box) {
  const map = { rdp: api.openRdp, ssh: api.openSsh, vnc: api.openVnc };
  const r = await call(() => map[c.type](c), `Abrindo ${c.type.toUpperCase()} → ${c.host}`);
  if (r?.ok && window.stellmaDashboard) window.stellmaDashboard.noteRecent(c);
  if (r?.viaShortcut && !portrait()) markLand(c); // 1ª conexão feita na horizontal: as próximas já abrem certo
  if (!r?.ok || !box) return r;
  box.textContent = r.hint || '';
  if (r.file && api.canDownload) {
    const wrap = document.createElement('div'); wrap.className = 'actions'; wrap.style.marginTop = '10px';
    const f = document.createElement('button'); f.type = 'button'; f.className = 'primary save-file'; f.textContent = r.file.label || 'Baixar';
    f.onclick = () => { api.download(r.file.name, r.file.text, r.file.type); toast('Baixado. Dê dois cliques no arquivo para abrir.'); };
    wrap.appendChild(f); box.appendChild(wrap);
  }
  if (r.viaShortcut || r.shortcutInstall) { shortcutActions(c, box, r); return r; }
  if (r.fileMode || r.savedInApp) { appSaveActions(c, box, r); return r; }
  if (r.uri) {
    const wrap = document.createElement('div'); wrap.className = 'actions'; wrap.style.marginTop = '10px';
    const a = document.createElement('a'); a.className = 'button primary'; a.href = r.uri; a.textContent = r.uriLabel || 'Abrir app'; if (api.embedded) { a.target = '_blank'; a.rel = 'noopener'; }
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Copiar link';
    b.onclick = () => copyText(r.uri);
    wrap.append(a, b);
    for (const [label, uri] of r.variants || []) {
      if (uri === r.uri) continue;
      const v = document.createElement('a'); v.className = 'button'; v.href = uri; v.textContent = label; if (api.embedded) { v.target = '_blank'; v.rel = 'noopener'; } wrap.appendChild(v);
    }
    if (r.copyHost) { const c = document.createElement('button'); c.type = 'button'; c.textContent = 'Copiar endereço'; c.onclick = () => copyText(r.copyHost); wrap.appendChild(c); }
    box.appendChild(wrap);
  }
  return r;
}

// iPhone: Conectar pelo atalho "StellMa Conectar" (abre o .rdp direto no Windows App)
function shortcutActions(c, box, r) {
  const wrap = document.createElement('div'); wrap.className = 'actions'; wrap.style.marginTop = '10px';
  const add = (el) => { wrap.appendChild(el); return el; };
  const b = (cls, label, fn) => { const x = document.createElement('button'); x.type = 'button'; x.className = cls; x.textContent = label; x.onclick = fn; return add(x); };
  const a = (cls, label, href) => { const x = document.createElement('a'); x.className = 'button ' + cls; x.textContent = label; x.href = href; return add(x); };
  b('primary run-again', r.viaShortcut ? 'Abrir de novo' : 'Conectar', () => connect(c, box));
  if (api.shortcut.install) a('install-shortcut', 'Instalar o atalho', api.shortcut.install);
  if (!api.shortcut.install) b('no-shortcut', 'Sem atalho (arquivo)', () => { api.shortcut.set(false); openConnection({ ...c, noShortcut: true }, box); });
  a('store', 'Não tenho o Windows App (App Store)', api.appStoreUrl);
  box.appendChild(wrap);
  box.hidden = false;
  try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch {}
}

// iPhone: servidor salvo no Windows App por arquivo .rdp
function appSaveActions(c, box, r) {
  const wrap = document.createElement('div'); wrap.className = 'actions'; wrap.style.marginTop = '10px';
  const btn = (cls, label, fn) => { const x = document.createElement('button'); x.type = 'button'; x.className = cls; x.textContent = label; x.onclick = fn; wrap.appendChild(x); return x; };
  if (r.fileMode) {
    box.textContent = 'Para abrir na horizontal, o servidor é salvo no Windows App (uma vez só):';
    const steps = document.createElement('ol'); steps.className = 'steps';
    for (const t of ['Se o Safari não perguntar sozinho, toque em "Baixar para o Windows App" e depois em "Baixar".', 'Toque em "Abrir o app Arquivos" e vá em Transferências.', 'Toque em ' + r.rdpFile.name + ', depois no botão de compartilhar e em "Windows App" (o iPhone exige esse toque).']) { const li = document.createElement('li'); li.textContent = t; steps.appendChild(li); }
    box.appendChild(steps);
    const files = document.createElement('a'); files.className = 'button primary open-files'; files.href = 'shareddocuments://'; files.textContent = 'Abrir o app Arquivos'; wrap.appendChild(files);
    wrap.prepend(files);
    const dl = document.createElement('button'); dl.type = 'button'; dl.className = 'primary save-again'; dl.textContent = 'Baixar para o Windows App';
    dl.onclick = () => api.download(r.rdpFile.name, r.rdpFile.text); wrap.prepend(dl);
    btn('done-saved', 'Já está salvo no Windows App', () => { api.markSaved(r.key); toast('Pronto: das próximas vezes é só abrir pelo Windows App.'); box.textContent = `"${r.pcName}" salvo. Das próximas vezes, abra direto no Windows App.`; });
  } else {
    btn('primary save-again', 'Salvar de novo no Windows App', () => openConnection({ ...c, resave: true }, box));
  }
  btn('via-link', 'Abrir por link (sem salvar)', () => openConnection({ ...c, viaLink: true }, box));
  if (r.address) btn('copy-addr', 'Copiar endereço', () => copyText(r.address));
  if (api.shortcut) btn('use-shortcut', `Já tenho o atalho "${api.shortcut.name}"`, () => { api.shortcut.set(true); connect(c, box); });
  if (r.fileMode && api.appStoreUrl) { const st = document.createElement('a'); st.className = 'button store'; st.href = api.appStoreUrl; st.textContent = 'Não tenho o Windows App (App Store)'; wrap.appendChild(st); }
  box.appendChild(wrap);
  const tip = document.createElement('p'); tip.className = 'hint';
  tip.textContent = 'Dica: deixe ligado "Sempre importar arquivos RDP" nos Ajustes do Windows App.';
  box.appendChild(tip);
  box.hidden = false;
  try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch {}
}

// ---------- comandos ----------
function buildTermButtons() {
  const box = $('#termButtons'); if (!box) return;
  const opts = info.platform === 'win32'
    ? [['cmd', 'Prompt de Comando (cmd)'], ['powershell', 'PowerShell'], ['wt', 'Windows Terminal']]
    : info.platform === 'darwin' ? [['terminal', 'Terminal'], ['iterm', 'iTerm2']] : [['default', 'Terminal']];
  box.innerHTML = '';
  for (const [kind, label] of opts) {
    const b = document.createElement('button'); b.textContent = 'Abrir ' + label;
    b.onclick = () => call(() => api.openTerminal({ kind })); box.appendChild(b);
  }
}
function fill(cmd) {
  const host = $('#cmdHost').value.trim() || 'HOST';
  const port = $('#cmdPort').value.trim() || '3389';
  return cmd.replaceAll('{host}', host).replaceAll('{port}', port);
}
function renderCmdLib() {
  const os = $('#cmdOs').value; const box = $('#cmdLib'); box.innerHTML = '';
  for (const g of window.STELLMA_COMMANDS[os]) {
    const h = document.createElement('h3'); h.textContent = g.group; box.appendChild(h);
    for (const [label, cmd, kind] of g.items) {
      const row = document.createElement('div'); row.className = 'card cmd';
      row.innerHTML = '<div class="meta"><strong></strong><code></code></div><div class="actions"></div>';
      row.querySelector('strong').textContent = label + (kind === 'ps' ? ' · PowerShell' : '');
      row.querySelector('code').textContent = fill(cmd);
      const acts = row.querySelector('.actions');
      const add = (txt, fn, cls = '') => { const b = document.createElement('button'); b.textContent = txt; b.className = cls; b.onclick = fn; acts.appendChild(b); };
      add('Copiar', () => copyText(fill(cmd)), 'primary');
      if (!WEB && os === info.platform) {
        add('Rodar aqui', () => { show('term'); runInto(fill(cmd), $('#output')); });
        add('No terminal', () => call(() => api.openTerminal({ kind: kind === 'ps' ? 'powershell' : 'default', command: fill(cmd) })));
      }
      if (WEB && api.canDownload && !api.mobile && os === 'win32') add('.bat', () => downloadBat(label, fill(cmd), kind));
      box.appendChild(row);
    }
  }
}
function downloadBat(label, cmd, kind) {
  const line = kind === 'ps' ? `powershell -NoExit -Command "${cmd.replace(/"/g, '\\"')}"` : `${cmd}\r\npause`;
  const text = `@echo off\r\nREM Gerado pelo ${APP_NAME}: ${label}\r\n${line}\r\n`;
  api.download(`stellma-${label.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase()}.bat`, text, 'application/x-bat');
  toast('Arquivo .bat baixado. Dê dois cliques para rodar.');
}
['#cmdHost', '#cmdPort', '#cmdOs'].forEach((s) => $(s).addEventListener('input', renderCmdLib));

// execução ao vivo (somente desktop)
let currentRun = null; const outputs = {};
function runInto(command, pre) {
  pre.textContent = `$ ${command}\n`;
  api.run(command).then((r) => { if (r.ok) { currentRun = r.id; outputs[r.id] = pre; } else toast(r.error, true); });
}
if (!WEB) {
  api.onData(({ id, data }) => { const p = outputs[id]; if (p) { p.textContent += data; p.scrollTop = p.scrollHeight; } });
  api.onExit(({ id, code }) => { const p = outputs[id]; if (p) p.textContent += `\n[fim, código ${code}]\n`; if (currentRun === id) currentRun = null; });
  $('#runForm').addEventListener('submit', (e) => { e.preventDefault(); const c = $('#runInput').value.trim(); if (c) runInto(c, $('#output')); });
  $('#stopRun').addEventListener('click', () => currentRun && api.kill(currentRun));
}

// ---------- configurações do sistema ----------
const TOOL_LABELS = {
  taskmgr: 'Gerenciador de tarefas', explorer: 'Arquivos', control: 'Painel de Controle', settings: 'Configurações',
  services: 'Serviços', eventvwr: 'Visualizador de Eventos', devmgmt: 'Gerenciador de Dispositivos', regedit: 'Editor de Registro',
  network: 'Rede', printers: 'Impressoras', sysinfo: 'Informações do sistema', snip: 'Captura de tela', console: 'Console (logs)',
  diskutil: 'Utilitário de Disco', keychain: 'Acesso às Chaves', screenshot: 'Captura de tela', sharing: 'Compartilhamento',
  remotedesktop: 'Área de Trabalho Remota (ativar)', windowsupdate: 'Windows Update', display: 'Tela / monitores', apps: 'Aplicativos instalados',
  about: 'Sobre este PC', bluetooth: 'Bluetooth', sound: 'Som', storage: 'Armazenamento', defender: 'Segurança do Windows', wifi: 'Redes Wi-Fi',
  security: 'Privacidade e Segurança', softwareupdate: 'Atualização de Software', screensharing: 'Compartilhamento de Tela',
};
function buildTools() {
  const box = $('#toolGrid'); box.innerHTML = '';
  if (!info.tools.length) {
    box.innerHTML = info.platform === 'ios'
      ? '<p class="muted">No iPhone e iPad a Apple não deixa sites abrirem os Ajustes. Abra o ' + APP_NAME + ' no Windows ou Mac para ver os atalhos do sistema.</p>'
      : '<p class="muted">Abra no Windows ou Mac para ver os atalhos deste sistema.</p>';
    return;
  }
  for (const id of info.tools) {
    const b = document.createElement('button'); b.className = 'tile'; b.textContent = TOOL_LABELS[id] || id;
    b.onclick = () => call(() => api.openTool(id)); box.appendChild(b);
  }
}

// ---------- claude ----------
function renderInstall() {
  if (WEB && api.mobile) { $('#claudeInstall').closest('.card').querySelector('p').textContent = 'No celular, use o Claude Code pela web ou pelo app Claude. Para instalar no computador, copie o comando:'; }
  $('#claudeInstall').textContent = info.platform === 'win32' ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash';
}
$('#copyInstall').addEventListener('click', () => copyText($('#claudeInstall').textContent));
if (!WEB) {
  $('#pickDir').addEventListener('click', async () => { const r = await call(() => api.pickFolder()); if (r?.path) $('#claudeDir').value = r.path; });
  $('#openClaude').addEventListener('click', () => call(() => api.openClaude({ cwd: $('#claudeDir').value.trim() || undefined }), 'Abrindo Claude Code…'));
}

// ---------- Windows: Conectar direto no mstsc (ativação única neste PC) ----------
function renderWinDirect() {
  // Só informa: a ativação é feita pelo próprio Conectar quando precisa
  const box = $('#winDirect'); const wd = api.winDirect;
  if (!box || !WEB || !wd || !wd.available) return;
  box.hidden = !wd.ready() && !wd.useFile();
  const acts = $('#winDirectActions'); acts.innerHTML = '';
  $('#winDirectMsg').textContent = wd.useFile() ? 'Neste PC o Conectar baixa o arquivo .rdp.' : 'Conectar direto ativo neste PC: abre a Área de Trabalho Remota e entra com a senha salva.';
  const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.textContent = wd.useFile() ? 'Voltar a abrir direto' : 'Desativar';
  if (wd.useFile()) { b.onclick = () => { wd.disable(true); renderWinDirect(); }; acts.appendChild(b); return; }
  b.onclick = () => { wd.disable(); renderWinDirect(); const h = $('#winDirectHelp'); h.hidden = false; h.textContent = 'Abra o arquivo desativar-stellma.cmd que baixou (dois cliques).'; box.hidden = false; };
  acts.appendChild(b);
}
renderWinDirect();

loadInfo();
