// Conexões do Stellma em árvore: grupos (e subgrupos) > servidores, mais credenciais.
// Modelo salvo (version 3):
//  grupos:      {id, name, parentId, credentialId, open}
//  servidores:  {id, groupId, name (descrição), host, port, type, credentialId, user,
//                resolution, multimon, clipboard, audio, printers, drives, admin, gateway, reconnect}
//     credentialId: '' = padrão do grupo | 'none' | 'manual' (usa user) | id de credencial
//  credenciais: {id, name, scope, user, domain, secret: {iv,data} | null}
//  vault:       {salt, check} — senhas criptografadas com AES-GCM; chave derivada da senha mestra (PBKDF2)
(function () {
  const R = window.StellmaRdp;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let data = { version: 3, connections: [], groups: [], credentials: [], vault: null };
  let vaultKey = null; const plain = new Map();
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const btn = (text, fn, cls = '', title) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = (e) => { e.stopPropagation(); fn(e); }; if (title) { b.title = title; b.setAttribute('aria-label', title); } return b; };

  // ---------- armazenamento e migração ----------
  function migrateConn(c) {
    const o = { ...R.DEFAULTS, ...c, id: String(c.id || uid()) };
    if (!c.resolution) o.resolution = c.fullscreen === false ? 'fit' : (c.fullscreen ? 'full' : 'fit');
    delete o.fullscreen;
    if (o.credentialId === undefined) o.credentialId = o.user ? 'manual' : (o.groupId ? '' : 'none');
    o.type = o.type || 'rdp'; o.groupId = o.groupId || '';
    return o;
  }
  function normalize(raw) {
    const d = Array.isArray(raw) ? { connections: raw } : (raw && typeof raw === 'object' ? raw : {});
    return {
      version: 3,
      connections: (Array.isArray(d.connections) ? d.connections : []).map(migrateConn),
      groups: (Array.isArray(d.groups) ? d.groups : []).map((g) => ({ parentId: '', credentialId: '', open: true, ...g })),
      credentials: Array.isArray(d.credentials) ? d.credentials : [],
      vault: d.vault || null,
    };
  }
  async function load() { const r = await api.listConnections(); data = normalize(r && r.list); render(); }
  async function save() { await api.saveConnections(data); render(); }

  // ---------- cofre de senhas ----------
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function deriveKey(master, salt) {
    const base = await crypto.subtle.importKey('raw', enc.encode(master), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv: b64(iv), data: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, vaultKey, enc.encode(text))) };
  }
  async function decrypt(sec) { return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sec.iv) }, vaultKey, unb64(sec.data))); }
  let pendingVault = null;
  // App desktop: a senha mestra pode ficar guardada pelo sistema (Mac: Keychain · Windows: cofre do Windows)
  const KEYCHAIN = typeof api.secretGet === 'function';
  const SECRET_KEY = 'vault-master';
  async function openVault(master) {
    vaultKey = await deriveKey(master, unb64(data.vault.salt));
    try { if ((await decrypt(data.vault.check)) !== 'stellma-ok') throw 0; } catch { vaultKey = null; return false; }
    for (const c of data.credentials) if (c.secret) { try { plain.set(c.id, await decrypt(c.secret)); } catch {} }
    $('#lockBtn').hidden = false;
    return true;
  }
  async function tryKeychain() {
    if (!KEYCHAIN || !data.vault) return false;
    try {
      const r = await api.secretGet(SECRET_KEY);
      if (!r || !r.ok || !r.value) return false;
      if (await openVault(r.value)) return true;
      await api.secretClear(SECRET_KEY); // senha mestra mudou: a guardada não serve mais
    } catch {}
    return false;
  }
  async function withVault(fn) {
    if (vaultKey) return fn();
    if (await tryKeychain()) return fn();
    if (!window.crypto || !crypto.subtle) return toast('Este navegador não permite guardar senhas com segurança aqui.', true);
    pendingVault = fn;
    const f = $('#vaultForm'); f.reset();
    const creating = !data.vault;
    $('#vaultMsg').textContent = creating
      ? 'Crie uma senha mestra. Ela protege as senhas guardadas neste aparelho e não pode ser recuperada.'
      : 'Digite a senha mestra para usar as senhas guardadas.';
    $('#vaultConfirmRow').hidden = !creating;
    if (KEYCHAIN && $('#vaultRememberRow')) {
      $('#vaultRememberRow').hidden = false;
      $('#vaultRememberLabel').textContent = api.platform === 'darwin' ? 'Lembrar a senha mestra neste Mac (Keychain)'
        : api.platform === 'win32' ? 'Lembrar a senha mestra neste computador (cofre do Windows)' : 'Lembrar a senha mestra neste computador';
    }
    pushPanel('vaultForm'); f.master.focus();
  }
  $('#vaultForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; const master = f.master.value;
    if (!master) return toast('Digite a senha mestra', true);
    try {
      if (!data.vault) {
        if (master.length < 6) return toast('Use pelo menos 6 caracteres', true);
        if (master !== f.confirm.value) return toast('As senhas não conferem', true);
        const salt = crypto.getRandomValues(new Uint8Array(16));
        vaultKey = await deriveKey(master, salt);
        data.vault = { salt: b64(salt), check: await encrypt('stellma-ok') };
        await save();
      } else if (!(await openVault(master))) return toast('Senha mestra incorreta', true);
    } catch (err) { vaultKey = null; return toast('Não foi possível abrir o cofre: ' + err.message, true); }
    if (KEYCHAIN && f.remember) {
      const r = await (f.remember.checked ? api.secretSet(SECRET_KEY, master) : api.secretClear(SECRET_KEY)).catch((e) => ({ ok: false, error: e.message }));
      if (f.remember.checked) toast(r && r.ok ? (api.platform === 'darwin' ? 'Senha mestra guardada no Keychain do Mac' : 'Senha mestra guardada neste computador') : 'Não consegui guardar a senha mestra: ' + (r && r.error), !(r && r.ok));
    }
    for (const c of data.credentials) if (c.secret) { try { plain.set(c.id, await decrypt(c.secret)); } catch {} }
    $('#lockBtn').hidden = false;
    const fn = pendingVault; pendingVault = null;
    stack.pop(); showTop();
    if (fn) fn();
  });
  $('#lockBtn').onclick = async () => {
    vaultKey = null; plain.clear(); $('#lockBtn').hidden = true;
    if (KEYCHAIN) { await api.secretClear(SECRET_KEY).catch(() => {}); toast('Senhas bloqueadas. A senha mestra foi esquecida neste computador.'); }
    else toast('Senhas bloqueadas');
  };
  function copyPassword(cred) {
    const go = () => { const p = plain.get(cred.id); if (p === undefined) return toast('Não foi possível ler a senha', true); copyText(p).then(() => toast('Senha copiada. Cole quando o app pedir.')); };
    if (vaultKey) go(); else withVault(go);
  }

  // ---------- painel (pilha: servidor/grupo > credencial > senha mestra) ----------
  const stack = [];
  function showTop() {
    ['serverForm', 'groupForm', 'credForm', 'vaultForm'].forEach((id) => ($('#' + id).hidden = id !== stack[stack.length - 1]));
    $('#sheet').hidden = !stack.length;
    document.body.classList.toggle('sheet-open', !!stack.length);
  }
  function pushPanel(id) { if (stack[stack.length - 1] !== id) stack.push(id); showTop(); $('#sheet .sheet-panel').scrollTop = 0; }
  function popPanel() { const id = stack.pop(); showTop(); if (id === 'credForm') afterCredClose(); if (id === 'vaultForm') pendingVault = null; }
  function closeAll() { stack.length = 0; pendingVault = null; afterCred = null; showTop(); }
  document.querySelectorAll('.closeSheet').forEach((b) => (b.onclick = popPanel));
  $('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeAll(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && stack.length) popPanel(); });

  // ---------- consultas ----------
  const credById = (id) => data.credentials.find((c) => c.id === id);
  const groupById = (id) => data.groups.find((g) => g.id === id);
  const fullUser = (c) => (c ? (c.domain ? `${c.domain}\\${c.user}` : c.user) : '');
  // Credencial padrão do grupo (sobe na árvore até achar)
  function groupCred(gid, seen = new Set()) {
    const g = groupById(gid); if (!g || seen.has(gid)) return null; seen.add(gid);
    return (g.credentialId && credById(g.credentialId)) || groupCred(g.parentId, seen);
  }
  function effectiveCred(s) {
    if (s.credentialId === 'manual') return s.user ? { id: '', name: '', user: s.user, domain: '' } : null;
    if (s.credentialId === 'none') return null;
    if (s.credentialId) return credById(s.credentialId) || null;
    return groupCred(s.groupId);
  }
  function groupPath(gid) { const out = []; let g = groupById(gid); const seen = new Set(); while (g && !seen.has(g.id)) { seen.add(g.id); out.unshift(g.name); g = groupById(g.parentId); } return out.join(' / '); }
  function descendants(gid) { const out = [gid]; for (const g of data.groups) if (g.parentId === gid) out.push(...descendants(g.id)); return out; }
  function groupOptions(excludeTree) {
    const skip = excludeTree ? new Set(descendants(excludeTree)) : new Set();
    const out = [];
    (function walk(pid, depth) {
      for (const g of data.groups.filter((x) => (x.parentId || '') === pid)) {
        if (skip.has(g.id)) continue;
        out.push([g.id, '  '.repeat(depth) + g.name]); walk(g.id, depth + 1);
      }
    })('', 0);
    return out;
  }
  const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`).join('');

  // ---------- conectar ----------
  async function connectServer(s) {
    const cred = effectiveCred(s);
    const cached = cred && cred.secret && plain.get(cred.id);
    if (cached) copyText(cached); // copia no mesmo toque, antes de abrir o app
    const box = $('#listHint');
    const r = await connect({ ...s, user: fullUser(cred) }, box);
    if (cached) toast('Senha copiada. Cole quando o app pedir.');
    if (r && r.ok && !r.deferred && cred && cred.secret && !cached) {
      const b = btn('Copiar senha', () => copyPassword(cred));
      (box.querySelector('.actions') || box).appendChild(b);
    }
  }

  // ---------- formulário do servidor ----------
  const sf = $('#serverForm');
  sf.resolution.innerHTML = opts(R.RESOLUTIONS);
  function fillServerCreds(selected) {
    const gc = groupCred(sf.groupId.value);
    const list = [];
    if (sf.groupId.value) list.push(['', gc ? `Padrão do grupo: ${gc.name} (${fullUser(gc)})` : 'Padrão do grupo (o grupo não tem credencial)']);
    list.push(['none', 'Nenhuma (o app pede usuário e senha)']);
    for (const c of data.credentials) list.push([c.id, `${c.name} · ${fullUser(c)}${c.scope === 'group' ? ' (de grupo)' : ''}`]);
    list.push(['manual', 'Digitar usuário sem cadastrar'], ['__new', '+ Nova credencial…']);
    const want = selected ?? (sf.groupId.value ? '' : 'none');
    sf.credentialId.innerHTML = opts(list, list.some(([v]) => v === want) ? want : list[0][0]);
    $('#manualUserRow').hidden = sf.credentialId.value !== 'manual';
  }
  function toggleRdp() { sf.querySelectorAll('.rdp-only').forEach((f) => (f.hidden = sf.type.value !== 'rdp')); }
  function openServer(s, groupId) {
    const isNew = !s;
    s = s || migrateConn({ groupId: groupId || '', credentialId: groupId ? '' : 'none', type: 'rdp' });
    sf.reset(); sf.id.value = isNew ? '' : s.id;
    sf.groupId.innerHTML = `<option value="">Sem grupo</option>` + opts(groupOptions(), s.groupId);
    for (const k of ['name', 'host', 'port', 'type', 'user', 'resolution', 'audio', 'gateway']) sf[k].value = s[k] ?? '';
    for (const k of ['multimon', 'clipboard', 'drives', 'printers', 'admin', 'reconnect']) sf[k].checked = !!s[k];
    fillServerCreds(s.credentialId);
    $('#serverTitle').textContent = isNew ? (s.groupId ? `Novo servidor em ${groupPath(s.groupId)}` : 'Novo servidor') : (s.name || s.host);
    $('#dupServer').hidden = isNew; $('#connHint').textContent = '';
    toggleRdp(); stack.length = 0; pushPanel('serverForm'); sf.name.focus();
  }
  sf.addEventListener('change', (e) => {
    const n = e.target.name;
    if (n === 'groupId') fillServerCreds(sf.credentialId.value === '' || sf.credentialId.value === 'none' ? undefined : sf.credentialId.value);
    if (n === 'type') toggleRdp();
    if (n === 'credentialId') {
      $('#manualUserRow').hidden = sf.credentialId.value !== 'manual';
      if (sf.credentialId.value === '__new') openCred(null, (id) => fillServerCreds(id || undefined));
    }
  });
  const HOST_RE = /^[A-Za-z0-9._\-\[\]:]{1,253}$/;
  function readServer() {
    const s = { id: sf.id.value || uid() };
    for (const k of ['name', 'host', 'port', 'type', 'groupId', 'credentialId', 'user', 'resolution', 'audio', 'gateway']) s[k] = (sf[k].value || '').trim();
    for (const k of ['multimon', 'clipboard', 'drives', 'printers', 'admin', 'reconnect']) s[k] = sf[k].checked;
    if (s.credentialId === '__new') s.credentialId = s.groupId ? '' : 'none';
    if (s.credentialId !== 'manual') s.user = '';
    if (!s.name) s.name = s.host;
    return s;
  }
  function validServer(s) {
    if (!s.host || !HOST_RE.test(s.host)) { toast('Informe um IP ou host válido', true); return false; }
    if (s.port && !(Number(s.port) >= 1 && Number(s.port) <= 65535)) { toast('Porta inválida', true); return false; }
    if (s.gateway && !HOST_RE.test(s.gateway)) { toast('Gateway inválido', true); return false; }
    return true;
  }
  function upsertServer(s) {
    const i = data.connections.findIndex((x) => x.id === s.id);
    if (i >= 0) data.connections[i] = s; else data.connections.push(s);
    if (s.groupId) { const g = groupById(s.groupId); if (g) g.open = true; }
  }
  sf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const s = readServer(); if (!validServer(s)) return;
    upsertServer(s); await save(); closeAll(); toast('Servidor salvo');
  });
  $('#connectFromForm').onclick = async () => {
    const s = readServer(); if (!validServer(s)) return;
    const cred = effectiveCred(s); const cached = cred && cred.secret && plain.get(cred.id);
    if (cached) copyText(cached);
    const r = await connect({ ...s, user: fullUser(cred) }, $('#connHint')); // abre no mesmo toque
    if (r && r.ok) { upsertServer(s); sf.id.value = s.id; await save(); if (cached) toast('Salvo. Senha copiada: cole quando o app pedir.'); }
  };
  $('#dupServer').onclick = async () => {
    const s = readServer(); const copy = { ...s, id: uid(), name: s.name + ' (cópia)' };
    data.connections.push(copy); await save(); openServer(copy); toast('Servidor duplicado');
  };

  // ---------- formulário do grupo ----------
  const gf = $('#groupForm');
  function fillGroupCreds(sel, parentId) {
    gf.credentialId.innerHTML = `<option value="">Nenhuma${parentId ? ' (usa a do grupo de cima, se houver)' : ''}</option>` +
      opts(data.credentials.map((c) => [c.id, `${c.name} · ${fullUser(c)}`]), sel || '') + `<option value="__new">+ Nova credencial…</option>`;
  }
  function openGroup(g, parentId = '') {
    gf.reset(); gf.id.value = g ? g.id : '';
    gf.name.value = g ? g.name : '';
    gf.parentId.innerHTML = `<option value="">(raiz)</option>` + opts(groupOptions(g && g.id), g ? g.parentId : parentId);
    fillGroupCreds(g ? g.credentialId : '', g ? g.parentId : parentId);
    $('#groupTitle').textContent = g ? `Grupo ${g.name}` : (parentId ? `Novo subgrupo em ${groupPath(parentId)}` : 'Novo grupo');
    stack.length = 0; pushPanel('groupForm'); gf.name.focus();
  }
  gf.credentialId.addEventListener('change', () => {
    if (gf.credentialId.value === '__new') openCred(null, (id) => fillGroupCreds(id, gf.parentId.value), 'group');
  });
  gf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = gf.name.value.trim(); if (!name) return toast('Dê um nome ao grupo', true);
    const cred = gf.credentialId.value === '__new' ? '' : gf.credentialId.value;
    let g = groupById(gf.id.value);
    if (g) Object.assign(g, { name, parentId: gf.parentId.value, credentialId: cred });
    else { g = { id: uid(), name, parentId: gf.parentId.value, credentialId: cred, open: true }; data.groups.push(g); }
    const p = groupById(g.parentId); if (p) p.open = true;
    await save(); closeAll(); toast('Grupo salvo');
  });

  // ---------- formulário de credencial ----------
  const kf = $('#credForm'); let afterCred = null; let credResult = null;
  function openCred(c, after = null, scope = 'individual') {
    kf.reset(); kf.id.value = c ? c.id : ''; afterCred = after; credResult = null;
    kf.name.value = c ? c.name : ''; kf.user.value = c ? c.user : ''; kf.domain.value = c ? c.domain || '' : '';
    kf.scope.value = c ? c.scope || 'individual' : scope;
    kf.password.placeholder = c && c.secret ? 'senha guardada (digite para trocar)' : 'deixe em branco para não guardar';
    if (!after) stack.length = 0;
    pushPanel('credForm'); kf.name.focus();
  }
  function afterCredClose() { const fn = afterCred; afterCred = null; if (fn) fn(credResult); }
  kf.addEventListener('submit', async (e) => {
    e.preventDefault();
    let u = kf.user.value.trim(); let domain = kf.domain.value.trim();
    if (!domain && u.includes('\\')) [domain, u] = u.split('\\');
    if (!/^[A-Za-z0-9._\-@]{1,128}$/.test(u) || (domain && !/^[A-Za-z0-9._\-]{1,64}$/.test(domain))) return toast('Usuário ou domínio inválido', true);
    const id = kf.id.value || uid(); const old = credById(id);
    const cred = { id, name: kf.name.value.trim() || u, scope: kf.scope.value, user: u, domain, secret: old ? old.secret || null : null };
    const pwd = kf.password.value;
    const finish = async () => {
      if (pwd) { cred.secret = await encrypt(pwd); plain.set(id, pwd); }
      const i = data.credentials.findIndex((c) => c.id === id);
      if (i >= 0) data.credentials[i] = cred; else data.credentials.push(cred);
      await save(); credResult = id; toast('Credencial salva');
      const at = stack.lastIndexOf('credForm'); if (at >= 0) stack.splice(at, 1);
      showTop(); afterCredClose();
    };
    if (pwd) withVault(finish); else finish();
  });

  // ---------- árvore ----------
  function removeBtn(label, fn, title) {
    const b = btn(label, () => {
      if (b.dataset.armed) return fn();
      b.dataset.armed = '1'; b.textContent = 'Confirmar'; b.classList.add('danger');
      setTimeout(() => { delete b.dataset.armed; b.textContent = label; b.classList.remove('danger'); }, 3000);
    }, 'ghost', title);
    return b;
  }
  // ---------- testar porta (app desktop) ----------
  const DEFAULT_PORT = { rdp: 3389, ssh: 22, vnc: 5900 };
  const statusOf = new Map(); // id -> {open, ms, error}
  function paintStatus(id) {
    const st = statusOf.get(id); const dot = document.querySelector(`#tree .node.server[data-id="${CSS.escape(id)}"] .status`);
    if (!dot) return;
    dot.className = 'status' + (!st ? '' : st.wait ? ' wait' : st.open ? ' up' : ' down');
    dot.title = !st ? 'Não testado' : st.wait ? 'Testando…' : st.open ? `Respondendo (${st.ms} ms)` : (st.error || 'Sem resposta');
  }
  async function testServer(s, quiet) {
    const port = Number(s.port) || DEFAULT_PORT[s.type || 'rdp'] || 3389;
    statusOf.set(s.id, { wait: true }); paintStatus(s.id);
    let r; try { r = await api.checkPort({ host: s.host, port, timeout: 3000 }); } catch (e) { r = { ok: false, error: e.message }; }
    const st = r && r.ok ? { open: r.open, ms: r.ms, error: r.error } : { open: false, error: (r && r.error) || 'Falhou' };
    statusOf.set(s.id, st); paintStatus(s.id);
    if (!quiet) toast(st.open ? `${s.name || s.host}: porta ${port} respondendo (${st.ms} ms)` : `${s.name || s.host}: porta ${port} sem resposta. ${st.error || ''}`, !st.open);
    return st;
  }
  $('#checkAllBtn')?.addEventListener('click', async () => {
    if (!api.checkPort) return;
    const list = data.connections.slice(); let up = 0;
    toast(`Testando ${list.length} servidores…`);
    for (let i = 0; i < list.length; i += 8) up += (await Promise.all(list.slice(i, i + 8).map((s) => testServer(s, true)))).filter((x) => x.open).length;
    toast(`${up} de ${list.length} servidores respondendo`, up < list.length);
  });

  function serverRow(s, depth) {
    const cred = effectiveCred(s);
    const row = el('div', 'node server'); row.setAttribute('role', 'treeitem'); row.dataset.id = s.id;
    row.style.setProperty('--depth', depth);
    const main = el('div', 'node-main');
    if (api.checkPort) main.append(el('span', 'status'));
    main.append(el('span', 'pill', (s.type || 'rdp').toUpperCase()));
    const meta = el('div', 'meta');
    meta.append(el('strong', '', s.name || s.host));
    meta.append(el('small', '', `${s.host}${s.port ? ':' + s.port : ''}`));
    const inherited = s.credentialId === '' && s.groupId;
    meta.append(el('small', 'credtag' + (cred ? '' : ' none'), cred ? `${cred.name ? cred.name + ' · ' : ''}${fullUser(cred)}${inherited ? ' (padrão do grupo)' : ''}` : 'sem credencial'));
    main.append(meta);
    main.onclick = () => openServer(s);
    const acts = el('div', 'node-actions');
    acts.append(btn('Conectar', () => connectServer(s), 'primary'));
    if (cred && cred.secret) acts.append(btn('Senha', () => copyPassword(cred), '', 'Copiar senha'));
    if (api.checkPort) acts.append(btn('Testar', () => testServer(s), '', 'Testar se a porta responde'));
    acts.append(btn('Editar', () => openServer(s)));
    acts.append(removeBtn('✕', async () => { data.connections = data.connections.filter((x) => x.id !== s.id); await save(); }, 'Remover servidor'));
    row.append(main, acts);
    return row;
  }
  function countServers(gid) { return descendants(gid).reduce((n, id) => n + data.connections.filter((c) => c.groupId === id).length, 0); }
  function groupNode(g, depth, filter, q) {
    const servers = data.connections.filter((c) => c.groupId === g.id).filter(filter);
    const kidNodes = data.groups.filter((x) => x.parentId === g.id).map((k) => groupNode(k, depth + 1, filter, q)).filter(Boolean);
    if (q && !servers.length && !kidNodes.length && !g.name.toLowerCase().includes(q)) return null;
    const open = q ? true : g.open !== false;
    const wrap = el('div', 'group-node'); wrap.dataset.id = g.id;
    const head = el('div', 'node group'); head.setAttribute('role', 'treeitem'); head.setAttribute('aria-expanded', String(open));
    head.style.setProperty('--depth', depth);
    const main = el('div', 'node-main');
    main.append(el('span', 'caret', open ? '▾' : '▸'));
    const meta = el('div', 'meta');
    meta.append(el('strong', '', g.name));
    const gc = g.credentialId ? credById(g.credentialId) : null; const n = countServers(g.id);
    meta.append(el('small', 'credtag' + (gc ? '' : ' none'), `${n} ${n === 1 ? 'servidor' : 'servidores'}${gc ? ' · padrão: ' + gc.name : ''}`));
    main.append(meta);
    main.onclick = async () => { g.open = !open; await save(); };
    const acts = el('div', 'node-actions');
    acts.append(btn('+', () => openServer(null, g.id), 'plus primary', `Adicionar servidor em ${g.name}`));
    acts.append(btn('Subgrupo', () => openGroup(null, g.id), '', `Criar subgrupo em ${g.name}`));
    acts.append(btn('Editar', () => openGroup(g)));
    acts.append(removeBtn('✕', async () => {
      const all = new Set(descendants(g.id));
      data.groups = data.groups.filter((x) => !all.has(x.id));
      data.connections = data.connections.filter((c) => !all.has(c.groupId)); await save();
    }, 'Remover grupo e tudo dentro'));
    head.append(main, acts); wrap.append(head);
    if (open) {
      const body = el('div', 'children'); body.setAttribute('role', 'group');
      servers.forEach((s) => body.append(serverRow(s, depth + 1)));
      kidNodes.forEach((k) => body.append(k));
      if (!servers.length && !kidNodes.length) { const e = el('div', 'node empty', 'Vazio. Toque em + para adicionar um servidor.'); e.style.setProperty('--depth', depth + 1); body.append(e); }
      wrap.append(body);
    }
    return wrap;
  }
  function render() {
    const tree = $('#tree'); tree.innerHTML = '';
    const q = $('#treeSearch').value.trim().toLowerCase();
    const filter = (s) => !q || [s.name, s.host, s.gateway].some((v) => (v || '').toLowerCase().includes(q));
    data.groups.filter((g) => !g.parentId || !groupById(g.parentId)).forEach((g) => { const nd = groupNode(g, 0, filter, q); if (nd) tree.append(nd); });
    const loose = data.connections.filter((c) => !c.groupId || !groupById(c.groupId)).filter(filter);
    if (loose.length) { tree.append(el('div', 'loose-title', 'Sem grupo')); loose.forEach((s) => tree.append(serverRow(s, 0))); }
    for (const id of statusOf.keys()) paintStatus(id);
    if (!tree.children.length) tree.append(el('p', 'muted', q ? 'Nada encontrado.' : 'Nenhum grupo ainda. Toque em "+ Novo grupo" (ex.: Grupo GTO) e depois no + do grupo para adicionar servidores.'));
    renderCreds();
  }
  $('#treeSearch').addEventListener('input', render);
  function renderCreds() {
    const box = $('#credList'); box.innerHTML = '';
    if (!data.credentials.length) { box.append(el('p', 'muted', 'Nenhuma credencial cadastrada.')); return; }
    for (const c of data.credentials) {
      const nS = data.connections.filter((x) => x.credentialId === c.id).length;
      const nG = data.groups.filter((g) => g.credentialId === c.id).length;
      const row = el('div', 'card conn');
      row.append(el('span', 'pill', c.scope === 'group' ? 'GRUPO' : 'INDIV.'));
      const meta = el('div', 'meta'); meta.append(el('strong', '', c.name), el('small', '', fullUser(c) + (c.secret ? ' · senha guardada' : ' · sem senha guardada')));
      meta.append(el('small', 'credtag', `padrão de ${nG} ${nG === 1 ? 'grupo' : 'grupos'} · escolhida em ${nS} ${nS === 1 ? 'servidor' : 'servidores'}`));
      row.append(meta);
      const acts = el('div', 'actions');
      if (c.secret) acts.append(btn('Copiar senha', () => copyPassword(c)));
      acts.append(btn('Editar', () => openCred(c)));
      acts.append(removeBtn('Remover', async () => {
        data.credentials = data.credentials.filter((x) => x.id !== c.id);
        data.connections.forEach((x) => { if (x.credentialId === c.id) x.credentialId = x.groupId ? '' : 'none'; });
        data.groups.forEach((g) => { if (g.credentialId === c.id) g.credentialId = ''; });
        plain.delete(c.id); await save();
      }));
      row.append(acts); box.append(row);
    }
  }

  // ---------- botões principais ----------
  $('#newGroupBtn').onclick = () => openGroup(null);
  $('#newServerBtn').onclick = () => openServer(null, '');
  $('#newCredBtn').onclick = () => openCred(null);

  // ---------- exportar / importar ----------
  $('#exportConns')?.addEventListener('click', () => {
    const text = JSON.stringify(data, null, 2);
    if (api.saveFile) { api.saveFile({ name: 'stellma-conexoes.json', text }).then((r) => { if (r && r.ok && r.path) toast('Exportado em ' + r.path + '. As senhas continuam criptografadas.'); }); return; }
    if (api.download) api.download('stellma-conexoes.json', text, 'application/json');
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text])); a.download = 'stellma-conexoes.json'; a.click(); }
    toast('Exportado. As senhas continuam criptografadas com a sua senha mestra.');
  });
  $('#importConns').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const incoming = normalize(JSON.parse(await f.text()));
      if (incoming.vault && data.vault && incoming.vault.salt !== data.vault.salt && data.credentials.some((c) => c.secret)) {
        toast('Este arquivo tem outra senha mestra. Importado sem as senhas dele.', true);
        incoming.credentials.forEach((c) => (c.secret = null)); incoming.vault = data.vault;
      }
      data = incoming; vaultKey = null; plain.clear(); $('#lockBtn').hidden = true; await save();
      toast(`${data.connections.length} servidores, ${data.groups.length} grupos e ${data.credentials.length} credenciais importados`);
    } catch { toast('Arquivo inválido', true); }
    e.target.value = '';
  });

  window.stellmaConnections = { get data() { return data; }, effectiveCred, reload: load };
  load();
})();
