// Interface do Stellma. Mesma UI para a versão web (navegador) e para o app desktop opcional.
const api = window.stellma;
const WEB = api.mode === 'web';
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
function show(view) {
  $$('nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
}
$$('nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
$$('[data-goto]').forEach((b) => b.addEventListener('click', () => show(b.dataset.goto)));

// ---------- início ----------
async function loadInfo() {
  const r = await api.info(); if (r.ok) info = r;
  $('#osBadge').textContent = `${info.platformName} · ${WEB ? 'versão web' : 'app desktop'}`;
  const rows = [
    ['Sistema', `${info.platformName} ${info.release || ''} ${info.arch ? '(' + info.arch + ')' : ''}`], ['Computador', info.hostname],
    ['Usuário', info.user], ['Navegador', info.browser], ['Processador', info.cpus], ['Memória', info.memory], ['Tela', info.screen],
    ['Conexão', [info.online, info.connection].filter(Boolean).join(' · ')], ['Idioma / fuso', info.language ? `${info.language} · ${info.timezone}` : ''],
    ['Ligado há', info.uptime], ['IPs', (info.ips || []).join('\n')],
  ];
  $('#sysGrid').innerHTML = '';
  for (const [k, v] of rows) {
    if (!v || !String(v).trim()) continue;
    const d = document.createElement('div'); d.className = 'card stat';
    d.innerHTML = '<span></span><strong></strong>';
    d.children[0].textContent = k; d.children[1].textContent = v; $('#sysGrid').appendChild(d);
  }
  if (WEB && api.canFetch) addPublicIp();
  if (WEB && !api.canDownload) $('#exportConns')?.remove();
  if (['win32', 'darwin'].includes(info.platform)) $('#cmdOs').value = info.platform;
  buildTermButtons(); buildTools(); buildNetTools(); renderCmdLib(); renderInstall();
}
async function addPublicIp() {
  try {
    const r = await api.publicIp(); if (!r.ok) return;
    const d = document.createElement('div'); d.className = 'card stat';
    d.innerHTML = '<span>IP público</span><strong></strong>'; d.children[1].textContent = r.ip; $('#sysGrid').appendChild(d);
  } catch {}
}

$$('[data-quick]').forEach((b) => b.addEventListener('click', () => {
  const q = b.dataset.quick;
  if (q === 'terminal') return call(() => api.openTerminal({}));
  return call(() => api.openTool(q));
}));

// ---------- conexões ----------
let conns = [];
function formData() {
  const f = new FormData($('#connForm'));
  return { name: f.get('name') || f.get('host'), type: f.get('type'), host: f.get('host').trim(), port: f.get('port').trim(),
    user: f.get('user').trim(), fullscreen: !!f.get('fullscreen'), multimon: !!f.get('multimon') };
}
async function connect(c) {
  const map = { rdp: api.openRdp, ssh: api.openSsh, vnc: api.openVnc };
  const r = await call(() => map[c.type](c), `Abrindo ${c.type.toUpperCase()} → ${c.host}`);
  const box = $('#connHint'); if (!r?.ok || !box) return;
  box.textContent = r.hint || '';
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
}
$('#connForm').addEventListener('submit', (e) => { e.preventDefault(); connect(formData()); });
$('#saveConn').addEventListener('click', async () => {
  const c = formData(); if (!c.host) return toast('Informe o host', true);
  conns.push({ ...c, id: Date.now() }); await persist(); toast('Salvo nos favoritos');
});
async function persist() { await api.saveConnections(conns); renderConns(); }
function renderConns() {
  const box = $('#connList'); box.innerHTML = '';
  if (!conns.length) { box.innerHTML = '<p class="muted">Nenhuma conexão salva ainda.</p>'; return; }
  for (const c of conns) {
    const row = document.createElement('div'); row.className = 'card conn';
    row.innerHTML = '<span class="pill"></span><div class="meta"><strong></strong><small></small></div><button class="primary">Conectar</button><button class="ghost">Remover</button>';
    row.querySelector('.pill').textContent = c.type.toUpperCase();
    row.querySelector('strong').textContent = c.name;
    row.querySelector('small').textContent = `${c.user ? c.user + ' @ ' : ''}${c.host}${c.port ? ':' + c.port : ''}`;
    row.querySelector('.primary').onclick = () => connect(c);
    row.querySelector('.ghost').onclick = () => { conns = conns.filter((x) => x.id !== c.id); persist(); };
    box.appendChild(row);
  }
}
async function loadConns() { const r = await api.listConnections(); conns = r.list || []; renderConns(); }
$('#exportConns').addEventListener('click', () => {
  const text = JSON.stringify(conns, null, 2);
  if (api.download) api.download('stellma-favoritos.json', text, 'application/json');
  else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text])); a.download = 'stellma-favoritos.json'; a.click(); }
});
$('#importConns').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const list = JSON.parse(await f.text()); if (!Array.isArray(list)) throw 0; conns = list; await persist(); toast(`${list.length} favoritos importados`); }
  catch { toast('Arquivo inválido', true); }
  e.target.value = '';
});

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
  const text = `@echo off\r\nREM Gerado pelo Stellma: ${label}\r\n${line}\r\n`;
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

// ---------- rede ----------
function buildNetTools() {
  if (WEB && !api.canFetch) {
    $('#netForm').remove();
    $('#netOutput').outerHTML = '<p class="hint">Aqui no link os testes de rede ficam bloqueados pelo navegador. Use a aba <b>Comandos</b> (ping, DNS, teste de porta) ou abra o arquivo <code>stellma-web.html</code> no computador.</p>';
    return;
  }
  const opts = WEB
    ? [['dns', 'DNS (registros A)'], ['dns6', 'DNS (registros AAAA)'], ['mx', 'DNS (e-mail / MX)'], ['httpping', 'Latência HTTPS (4x)'], ['publicip', 'Meu IP público']]
    : [['ping', 'Ping'], ['trace', 'Traceroute'], ['dns', 'DNS (nslookup)'], ['port', 'Testar porta (host:porta)'], ['ipconfig', 'Meus IPs / interfaces'], ['ports', 'Portas abertas nesta máquina']];
  $('#netTool').innerHTML = opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
}
$('#netForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const tool = $('#netTool').value; const host = $('#netHost').value.trim(); const out = $('#netOutput');
  if (!WEB) { const r = await call(() => api.netCommand(tool, host)); if (r?.ok) runInto(r.command, out); return; }
  out.textContent = 'Rodando…\n';
  try {
    if (tool === 'publicip') { const r = await api.publicIp(); out.textContent = `IP público: ${r.ip}\n`; return; }
    if (!host) { out.textContent = 'Informe um host.'; return; }
    if (tool === 'httpping') {
      const r = await api.httpPing(host); if (!r.ok) throw new Error(r.error);
      const valid = r.times.filter((t) => t !== null);
      out.textContent = r.times.map((t, i) => `#${i + 1}  ${t === null ? 'sem resposta' : t + ' ms'}`).join('\n') +
        (valid.length ? `\n\nmédia ${Math.round(valid.reduce((a, b) => a + b, 0) / valid.length)} ms` : '') +
        '\n\n(Medido pelo navegador via HTTPS. Para ICMP/ping real, use a aba Comandos.)';
      return;
    }
    const type = { dns: 'A', dns6: 'AAAA', mx: 'MX' }[tool];
    const r = await api.dns(host, type); if (!r.ok) throw new Error(r.error);
    out.textContent = r.answers.length ? r.answers.join('\n') : 'Nenhum registro encontrado.';
  } catch (err) { out.textContent = 'Erro: ' + err.message; }
});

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
      ? '<p class="muted">No iPhone e iPad a Apple não deixa sites abrirem os Ajustes. Abra o Stellma no Windows ou Mac para ver os atalhos do sistema.</p>'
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

loadInfo(); loadConns();
