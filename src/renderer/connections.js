// Conexões, grupos e credenciais do Stellma.
// Modelo salvo: { version: 2, connections: [], groups: [], credentials: [], vault: {salt, check} | null }
//  - conexão: {id, name, type, host, port, groupId, credentialId, user, fullscreen, multimon}
//      credentialId: '' (herda do grupo, se tiver grupo) | 'none' (sem credencial) | 'manual' (usa user) | id de credencial
//  - grupo: {id, name, credentialId}
//  - credencial: {id, name, scope: 'individual'|'group', user, domain, secret: {iv, data} | null}
// Senhas ficam criptografadas (AES-GCM, chave derivada da senha mestra com PBKDF2). A senha mestra não é salva.
(function () {
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let data = { version: 2, connections: [], groups: [], credentials: [], vault: null };
  let vaultKey = null; // chave em memória enquanto desbloqueado
  const plain = new Map(); // senhas abertas em memória enquanto desbloqueado (cópia instantânea no toque)
  let pendingVault = null; // ação aguardando a senha mestra

  // ---------- armazenamento ----------
  function normalize(raw) {
    if (Array.isArray(raw)) return { version: 2, connections: raw.map(migrateConn), groups: [], credentials: [], vault: null }; // formato antigo
    const d = raw && typeof raw === 'object' ? raw : {};
    return {
      version: 2,
      connections: Array.isArray(d.connections) ? d.connections.map(migrateConn) : [],
      groups: Array.isArray(d.groups) ? d.groups : [],
      credentials: Array.isArray(d.credentials) ? d.credentials : [],
      vault: d.vault || null,
    };
  }
  function migrateConn(c) {
    const out = { ...c, id: String(c.id || uid()) };
    if (out.credentialId === undefined) out.credentialId = out.user ? 'manual' : (out.groupId ? '' : 'none');
    return out;
  }
  async function load() {
    const r = await api.listConnections();
    data = normalize(r && r.list);
    render();
  }
  async function save() { await api.saveConnections(data); render(); }

  // ---------- criptografia ----------
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function deriveKey(master, salt) {
    const base = await crypto.subtle.importKey('raw', enc.encode(master), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, vaultKey, enc.encode(text));
    return { iv: b64(iv), data: b64(buf) };
  }
  async function decrypt(secret) {
    const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(secret.iv) }, vaultKey, unb64(secret.data));
    return dec.decode(buf);
  }
  // Pede a senha mestra (criando o cofre na primeira vez) e depois executa fn
  function withVault(fn) {
    if (vaultKey) return fn();
    if (!window.crypto || !crypto.subtle) { toast('Este navegador não permite guardar senhas com segurança aqui.', true); return; }
    pendingVault = fn;
    const f = $('#vaultForm'); f.reset(); f.hidden = false;
    const creating = !data.vault;
    $('#vaultMsg').textContent = creating
      ? 'Crie uma senha mestra. Ela protege as senhas guardadas neste aparelho e não pode ser recuperada.'
      : 'Digite a senha mestra para usar as senhas guardadas.';
    $('#vaultConfirmRow').hidden = !creating;
    f.master.focus();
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
      } else {
        const key = await deriveKey(master, unb64(data.vault.salt));
        vaultKey = key;
        try { if ((await decrypt(data.vault.check)) !== 'stellma-ok') throw 0; }
        catch { vaultKey = null; return toast('Senha mestra incorreta', true); }
      }
    } catch (err) { vaultKey = null; return toast('Não foi possível abrir o cofre: ' + err.message, true); }
    for (const c of data.credentials) if (c.secret) { try { plain.set(c.id, await decrypt(c.secret)); } catch {} }
    f.hidden = true; $('#lockBtn').hidden = false;
    const fn = pendingVault; pendingVault = null; if (fn) fn();
  });
  $('#cancelVaultBtn').onclick = () => { $('#vaultForm').hidden = true; pendingVault = null; };
  $('#lockBtn').onclick = () => { vaultKey = null; plain.clear(); $('#lockBtn').hidden = true; toast('Senhas bloqueadas'); };

  // ---------- resolução de credencial ----------
  const credById = (id) => data.credentials.find((c) => c.id === id);
  const groupById = (id) => data.groups.find((g) => g.id === id);
  function effectiveCred(conn) {
    if (conn.credentialId === 'manual') return conn.user ? { name: 'manual', user: conn.user, domain: '' } : null;
    if (conn.credentialId === 'none') return null;
    if (conn.credentialId) return credById(conn.credentialId) || null;
    const g = groupById(conn.groupId); return g && g.credentialId ? credById(g.credentialId) || null : null;
  }
  const fullUser = (cred) => (cred ? (cred.domain ? `${cred.domain}\\${cred.user}` : cred.user) : '');
  function credSource(conn) {
    if (conn.credentialId === '' && conn.groupId) return 'do grupo';
    return '';
  }

  // ---------- conectar ----------
  async function connectConn(conn, box) {
    const cred = effectiveCred(conn);
    const target = { ...conn, user: fullUser(cred) };
    const cached = cred && cred.secret && plain.get(cred.id);
    if (cached) copyText(cached); // copia já no toque, antes de abrir o app
    const r = await connect(target, box);
    if (cached) toast('Senha copiada. Cole quando o app pedir.');
    if (r && r.ok && cred && cred.secret && box) {
      {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Copiar senha';
        b.onclick = () => copyPassword(cred);
        (box.querySelector('.actions') || box).appendChild(b);
      }
    }
  }
  function copyPassword(cred) {
    const go = () => {
      const p = plain.get(cred.id);
      if (p === undefined) return toast('Não foi possível ler a senha', true);
      copyText(p).then(() => toast('Senha copiada. Cole quando o app pedir.'));
    };
    if (vaultKey) go(); else withVault(go);
  }

  // ---------- formulário de conexão ----------
  const cf = $('#connForm');
  function fillSelects(conn = {}) {
    const groups = data.groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
    cf.groupId.innerHTML = `<option value="">Sem grupo (individual)</option>${groups}<option value="__new">+ Novo grupo…</option>`;
    cf.groupId.value = conn.groupId || '';
    fillCredSelect(conn.credentialId);
    const creds = data.credentials.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} · ${esc(fullUser(c))}</option>`).join('');
    cf.groupCredentialId.innerHTML = `<option value="">Nenhuma (o app pede usuário e senha)</option>${creds}`;
  }
  function fillCredSelect(selected) {
    const hasGroup = cf.groupId.value && cf.groupId.value !== '__new';
    const g = hasGroup ? groupById(cf.groupId.value) : null;
    const gc = g && g.credentialId ? credById(g.credentialId) : null;
    const opts = [];
    if (hasGroup) opts.push(['', gc ? `Usar a do grupo (${gc.name})` : 'Usar a do grupo (grupo sem credencial)']);
    opts.push(['none', 'Nenhuma (o app pede usuário e senha)']);
    const sorted = [...data.credentials].sort((a, b) => (a.scope === 'individual' ? -1 : 1) - (b.scope === 'individual' ? -1 : 1));
    for (const c of sorted) opts.push([c.id, `${c.name} · ${fullUser(c)}${c.scope === 'group' ? ' (de grupo)' : ''}`]);
    opts.push(['manual', 'Digitar usuário sem cadastrar']);
    opts.push(['__new', '+ Nova credencial…']);
    cf.credentialId.innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    const want = selected === undefined ? (hasGroup ? '' : 'none') : selected;
    cf.credentialId.value = [...cf.credentialId.options].some((o) => o.value === want) ? want : (hasGroup ? '' : 'none');
    $('#manualUserRow').hidden = cf.credentialId.value !== 'manual';
  }
  function setMode(mode) {
    cf.mode.value = mode;
    cf.querySelectorAll('.only-single').forEach((el) => (el.hidden = mode !== 'single'));
    cf.querySelectorAll('.only-batch').forEach((el) => (el.hidden = mode !== 'batch'));
    if (mode === 'single') { $('#manualUserRow').hidden = cf.credentialId.value !== 'manual'; $('#newGroupRow').hidden = cf.groupId.value !== '__new'; }
    $('#saveConnBtn').textContent = mode === 'batch' ? 'Criar grupo' : 'Salvar';
  }
  function openConnForm(conn, mode = 'single') {
    $('#credForm').hidden = true;
    cf.reset(); cf.id.value = conn ? conn.id : '';
    fillSelects(conn || {});
    if (conn) {
      for (const k of ['name', 'type', 'host', 'port', 'user']) cf[k].value = conn[k] || (k === 'type' ? 'rdp' : '');
      cf.fullscreen.checked = conn.fullscreen !== false; cf.multimon.checked = !!conn.multimon;
    }
    cf.querySelector('.seg').hidden = !!conn; // ao editar, só conexão individual
    $('#connHint').textContent = '';
    cf.hidden = false; setMode(mode);
    cf.scrollIntoView({ block: 'start' });
  }
  cf.addEventListener('change', (e) => {
    if (e.target.name === 'mode') setMode(e.target.value);
    if (e.target.name === 'groupId') { $('#newGroupRow').hidden = cf.groupId.value !== '__new'; fillCredSelect(); }
    if (e.target.name === 'credentialId') {
      $('#manualUserRow').hidden = cf.credentialId.value !== 'manual';
      if (cf.credentialId.value === '__new') openCredForm(null, 'individual', (id) => { fillSelects(readSingle()); cf.credentialId.value = id; });
    }
  });
  function readSingle() {
    return {
      id: cf.id.value || uid(), name: cf.name.value.trim() || cf.host.value.trim(), type: cf.type.value,
      host: cf.host.value.trim(), port: cf.port.value.trim(), groupId: cf.groupId.value === '__new' ? '' : cf.groupId.value,
      credentialId: cf.credentialId.value === '__new' ? 'none' : cf.credentialId.value,
      user: cf.credentialId.value === 'manual' ? cf.user.value.trim() : '',
      fullscreen: cf.fullscreen.checked, multimon: cf.multimon.checked,
    };
  }
  const HOST_RE = /^[A-Za-z0-9._\-\[\]]{1,253}$/;
  function parseHostPort(s) {
    const m = s.trim().match(/^(\[[^\]]+\]|[^:\s]+)(?::(\d{1,5}))?$/);
    return m && HOST_RE.test(m[1]) ? { host: m[1], port: m[2] || '' } : null;
  }
  cf.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (cf.mode.value === 'batch') return saveBatch();
    const c = readSingle();
    if (!c.host || !parseHostPort(c.host + (c.port ? ':' + c.port : ''))) return toast('Informe um host válido', true);
    if (cf.groupId.value === '__new') {
      const name = cf.newGroupName.value.trim(); if (!name) return toast('Dê um nome ao novo grupo', true);
      const g = { id: uid(), name, credentialId: '' }; data.groups.push(g); c.groupId = g.id;
    }
    const i = data.connections.findIndex((x) => x.id === c.id);
    if (i >= 0) data.connections[i] = c; else data.connections.push(c);
    await save(); cf.hidden = true; toast('Conexão salva');
  });
  async function saveBatch() {
    const name = cf.groupName.value.trim(); if (!name) return toast('Dê um nome ao grupo', true);
    const lines = cf.batchList.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return toast('Liste pelo menos uma conexão', true);
    const conns = []; const bad = [];
    for (const line of lines) {
      const [a, b] = line.includes(';') ? line.split(';').map((x) => x.trim()) : [null, line];
      const hp = parseHostPort(b || ''); if (!hp) { bad.push(line); continue; }
      conns.push({ id: uid(), name: a || hp.host, type: cf.batchType.value, host: hp.host, port: hp.port, credentialId: '', user: '', fullscreen: true, multimon: false });
    }
    if (bad.length) return toast('Linhas inválidas: ' + bad.join(', '), true);
    const g = { id: uid(), name, credentialId: cf.groupCredentialId.value };
    data.groups.push(g); conns.forEach((c) => { c.groupId = g.id; data.connections.push(c); });
    await save(); cf.hidden = true; toast(`Grupo "${name}" criado com ${conns.length} conexões`);
  }
  $('#connectNowBtn').onclick = () => {
    const c = readSingle(); if (!c.host) return toast('Informe o host', true);
    connectConn(c, $('#connHint'));
  };
  $('#cancelConnBtn').onclick = () => { cf.hidden = true; };
  $('#newConnBtn').onclick = () => openConnForm(null);

  // ---------- formulário de credencial ----------
  const kf = $('#credForm'); let afterCred = null;
  function openCredForm(cred, scope = 'individual', after = null) {
    kf.reset(); kf.id.value = cred ? cred.id : ''; afterCred = after;
    kf.name.value = cred ? cred.name : ''; kf.user.value = cred ? cred.user : ''; kf.domain.value = cred ? cred.domain || '' : '';
    kf.scope.value = cred ? cred.scope || 'individual' : scope;
    kf.password.placeholder = cred && cred.secret ? 'senha guardada (digite para trocar)' : 'deixe em branco para não guardar';
    kf.hidden = false; kf.name.focus();
  }
  kf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = kf.user.value.trim(); let domain = kf.domain.value.trim(); let u = user;
    if (!domain && user.includes('\\')) [domain, u] = user.split('\\');
    if (!/^[A-Za-z0-9._\-@]{1,128}$/.test(u) || (domain && !/^[A-Za-z0-9._\-]{1,64}$/.test(domain))) return toast('Usuário ou domínio inválido', true);
    const id = kf.id.value || uid(); const old = credById(id);
    const cred = { id, name: kf.name.value.trim() || u, scope: kf.scope.value, user: u, domain, secret: old ? old.secret || null : null };
    const pwd = kf.password.value;
    const finish = async () => {
      if (pwd) { cred.secret = await encrypt(pwd); plain.set(id, pwd); }
      const i = data.credentials.findIndex((c) => c.id === id);
      if (i >= 0) data.credentials[i] = cred; else data.credentials.push(cred);
      await save(); kf.hidden = true; toast('Credencial salva');
      const fn = afterCred; afterCred = null; if (fn) fn(id);
    };
    if (pwd) withVault(finish); else finish();
  });
  $('#cancelCredBtn').onclick = () => { kf.hidden = true; afterCred = null; if (!cf.hidden) fillCredSelect(); };
  $('#newCredBtn').onclick = () => openCredForm(null);

  // ---------- listas ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function btn(text, fn, cls = '') { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; }
  // Remoção em dois toques (sem caixas de confirmação do navegador)
  function removeBtn(label, fn) {
    const b = btn(label, () => {
      if (b.dataset.armed) return fn();
      b.dataset.armed = '1'; b.textContent = 'Confirmar'; b.classList.add('danger');
      setTimeout(() => { delete b.dataset.armed; b.textContent = label; b.classList.remove('danger'); }, 3000);
    }, 'ghost');
    return b;
  }
  function connRow(c) {
    const row = el('div', 'card conn'); row.dataset.id = c.id;
    const cred = effectiveCred(c);
    row.append(el('span', 'pill', c.type.toUpperCase()));
    const meta = el('div', 'meta'); meta.append(el('strong', '', c.name));
    meta.append(el('small', '', `${c.host}${c.port ? ':' + c.port : ''}`));
    const tag = el('small', 'credtag ' + (cred ? '' : 'none'));
    tag.textContent = cred ? `${cred.name === 'manual' ? fullUser(cred) : cred.name + ' · ' + fullUser(cred)}${credSource(c) ? ' (' + credSource(c) + ')' : ''}${cred.secret ? ' · senha guardada' : ''}` : 'sem credencial';
    meta.append(tag); row.append(meta);
    const acts = el('div', 'actions');
    acts.append(btn('Conectar', () => connectConn(c, $('#listHint')), 'primary'));
    if (cred && cred.secret) acts.append(btn('Copiar senha', () => copyPassword(cred)));
    acts.append(btn('Editar', () => openConnForm(c)));
    acts.append(removeBtn('Remover', async () => { data.connections = data.connections.filter((x) => x.id !== c.id); await save(); }));
    row.append(acts);
    return row;
  }
  function render() {
    const box = $('#connList'); box.innerHTML = '';
    if (!data.connections.length && !data.groups.length) box.append(el('p', 'muted', 'Nenhuma conexão salva ainda. Toque em "+ Nova conexão" para criar uma conexão ou um grupo.'));
    for (const g of data.groups) {
      const items = data.connections.filter((c) => c.groupId === g.id);
      const det = el('details', 'group'); det.open = true; det.dataset.id = g.id;
      const sum = el('summary');
      const gc = g.credentialId ? credById(g.credentialId) : null;
      sum.append(el('strong', '', g.name), el('span', 'count', `${items.length} ${items.length === 1 ? 'conexão' : 'conexões'}`));
      sum.append(el('span', 'credtag ' + (gc ? '' : 'none'), gc ? `credencial: ${gc.name}` : 'sem credencial do grupo'));
      det.append(sum);
      const bar = el('div', 'actions groupbar');
      const sel = el('select'); sel.setAttribute('aria-label', 'Credencial do grupo');
      sel.innerHTML = `<option value="">Sem credencial do grupo</option>` + data.credentials.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} · ${esc(fullUser(c))}</option>`).join('');
      sel.value = g.credentialId || ''; sel.onchange = async () => { g.credentialId = sel.value; await save(); toast('Credencial do grupo atualizada'); };
      bar.append(sel);
      bar.append(btn('+ Conexão neste grupo', () => { openConnForm(null); cf.groupId.value = g.id; fillCredSelect(); }));
      bar.append(btn('Renomear', () => {
        const input = el('input'); input.value = g.name; input.className = 'inline';
        const okb = btn('OK', async () => { if (input.value.trim()) { g.name = input.value.trim(); await save(); } });
        bar.replaceChildren(input, okb); input.focus();
      }));
      bar.append(removeBtn('Remover grupo', async () => {
        data.groups = data.groups.filter((x) => x.id !== g.id);
        data.connections = data.connections.filter((c) => c.groupId !== g.id); await save();
      }));
      det.append(bar);
      if (!items.length) det.append(el('p', 'muted', 'Grupo vazio.'));
      items.forEach((c) => det.append(connRow(c)));
      box.append(det);
    }
    const singles = data.connections.filter((c) => !c.groupId || !groupById(c.groupId));
    if (singles.length) {
      if (data.groups.length) box.append(el('h3', '', 'Conexões individuais'));
      singles.forEach((c) => box.append(connRow(c)));
    }
    renderCreds();
  }
  function renderCreds() {
    const box = $('#credList'); box.innerHTML = '';
    if (!data.credentials.length) { box.append(el('p', 'muted', 'Nenhuma credencial cadastrada. Cadastre uma e vincule a conexões ou a grupos inteiros.')); return; }
    for (const c of data.credentials) {
      const nConn = data.connections.filter((x) => x.credentialId === c.id).length;
      const nGroup = data.groups.filter((g) => g.credentialId === c.id).length;
      const row = el('div', 'card conn');
      row.append(el('span', 'pill', c.scope === 'group' ? 'GRUPO' : 'INDIV.'));
      const meta = el('div', 'meta'); meta.append(el('strong', '', c.name), el('small', '', fullUser(c) + (c.secret ? ' · senha guardada' : ' · sem senha guardada')));
      meta.append(el('small', 'credtag', `usada em ${nConn} ${nConn === 1 ? 'conexão' : 'conexões'} e ${nGroup} ${nGroup === 1 ? 'grupo' : 'grupos'}`));
      row.append(meta);
      const acts = el('div', 'actions');
      if (c.secret) acts.append(btn('Copiar senha', () => copyPassword(c)));
      acts.append(btn('Editar', () => openCredForm(c)));
      acts.append(removeBtn('Remover', async () => {
        data.credentials = data.credentials.filter((x) => x.id !== c.id);
        data.connections.forEach((x) => { if (x.credentialId === c.id) x.credentialId = x.groupId ? '' : 'none'; });
        data.groups.forEach((g) => { if (g.credentialId === c.id) g.credentialId = ''; });
        await save();
      }));
      row.append(acts); box.append(row);
    }
  }

  // ---------- exportar / importar ----------
  $('#exportConns')?.addEventListener('click', () => {
    const text = JSON.stringify(data, null, 2);
    if (api.download) api.download('stellma-conexoes.json', text, 'application/json');
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text])); a.download = 'stellma-conexoes.json'; a.click(); }
    toast('Exportado. As senhas continuam criptografadas com a sua senha mestra.');
  });
  $('#importConns').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const incoming = normalize(JSON.parse(await f.text()));
      if (incoming.vault && data.vault && incoming.vault.salt !== data.vault.salt && data.credentials.some((c) => c.secret)) {
        toast('Este arquivo tem outra senha mestra. Importado sem substituir suas senhas atuais.', true);
        incoming.credentials.forEach((c) => (c.secret = null)); incoming.vault = data.vault;
      }
      data = incoming; vaultKey = null; plain.clear(); $('#lockBtn').hidden = true; await save();
      toast(`${data.connections.length} conexões, ${data.groups.length} grupos e ${data.credentials.length} credenciais importados`);
    } catch { toast('Arquivo inválido', true); }
    e.target.value = '';
  });

  window.stellmaConnections = { get data() { return data; }, effectiveCred, reload: load };
  load();
})();
