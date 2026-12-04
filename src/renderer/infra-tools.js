// Ferramentas (layout INFRA): as 10 ferramentas da Home, cada uma com tela própria.
// Tudo pelo navegador. O que o navegador não consegue (ping ICMP, porta TCP, traceroute) vai pelo teste do
// "Conectar direto" no Windows, por um .bat ou por comandos prontos para copiar (server-check.js).
(function (root) {
  // ---------- IPMASK: calculadora IP / sub-rede (também usada nos testes em Node) ----------
  const IP_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  const toInt = (ip) => ip.split('.').reduce((n, o) => (n * 256) + Number(o), 0) >>> 0;
  const toIp = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
  const maskOf = (cidr) => (cidr === 0 ? 0 : (0xFFFFFFFF << (32 - cidr)) >>> 0);
  function cidrOfMask(mask) {
    if (!IP_RE.test(mask)) return null;
    const n = toInt(mask); const c = 32 - Math.log2(((~n) >>> 0) + 1);
    return Number.isInteger(c) && maskOf(c) === n ? c : null;
  }
  // Aceita "192.168.1.10/24", "192.168.1.10 255.255.255.0" ou ip + máscara/CIDR separados
  function ipmask(input, maskInput) {
    let [ip, m] = String(input || '').trim().split(/\s*\/\s*|\s+/);
    if (maskInput != null && String(maskInput).trim() !== '') m = String(maskInput).trim().replace(/^\//, '');
    if (!ip || !IP_RE.test(ip)) return { ok: false, error: 'IP inválido. Exemplo: 192.168.1.10/24' };
    if (m == null || m === '') m = '24';
    let cidr = /^\d{1,2}$/.test(m) ? Number(m) : cidrOfMask(m);
    if (cidr == null || cidr < 0 || cidr > 32) return { ok: false, error: 'Máscara inválida. Use de /0 a /32 ou uma máscara como 255.255.255.0' };
    const n = toInt(ip); const mask = maskOf(cidr); const net = (n & mask) >>> 0; const bc = (net | (~mask >>> 0)) >>> 0;
    const total = 2 ** (32 - cidr);
    const usable = cidr === 32 ? 1 : cidr === 31 ? 2 : total - 2;
    const first = cidr >= 31 ? net : net + 1; const last = cidr >= 31 ? bc : bc - 1;
    const o1 = n >>> 24;
    const klass = o1 < 128 ? 'A' : o1 < 192 ? 'B' : o1 < 224 ? 'C' : o1 < 240 ? 'D (multicast)' : 'E (reservado)';
    const priv = (n >>> 24) === 10 || (n >>> 20) === (172 << 4 | 1) || (n >>> 16) === (192 << 8 | 168);
    const kind = priv ? 'Privado (rede interna)' : o1 === 127 ? 'Loopback' : (n >>> 16) === (169 << 8 | 254) ? 'Link-local (APIPA)' : (n >>> 22) === (100 << 2 | 1) ? 'CGNAT (100.64.0.0/10)' : 'Público';
    return {
      ok: true, ip, cidr, mask: toIp(mask), wildcard: toIp(~mask >>> 0), network: toIp(net), broadcast: toIp(bc),
      first: toIp(first), last: toIp(last), usable, total, klass, kind,
    };
  }

  // ---------- telas das ferramentas ----------
  const TOOLS = [
    ['ip', 'MEU IP', 'IP Público e Local', 'globe'],
    ['speed', 'TESTE DE VELOCIDADE', 'Download / Upload', 'gauge'],
    ['cmd', 'CMD', 'Linha de Comando', 'terminal'],
    ['tcp', 'TELNET', 'Teste de Conexão', 'plug'],
    ['ping', 'PING', 'Testar Conectividade', 'wifi'],
    ['trace', 'TRACEROUTE', 'Rota da Conexão', 'route'],
    ['dns', 'DNS', 'Consulta de Domínio', 'search'],
    ['ports', 'PORTAS', 'Teste de Portas', 'ports'],
    ['http', 'HTTP', 'Testar Site / URL', 'browser'],
    ['ipmask', 'IPMASK', 'Calculadora IP / Sub-rede', 'mask'],
  ];
  // CMD controlado: só estes comandos de diagnóstico (sem terminal livre)
  const CMDS = {
    win32: [
      ['Meus IPs e adaptadores', 'ipconfig /all'], ['Limpar cache DNS', 'ipconfig /flushdns'], ['Tabela de rotas', 'route print'],
      ['Vizinhos na rede (ARP)', 'arp -a'], ['Conexões e portas em uso', 'netstat -ano'], ['Ping', 'ping -n 4 {host}'],
      ['Rota até o host', 'tracert -d {host}'], ['Consulta DNS', 'nslookup {host}'], ['Informações do sistema', 'systeminfo'], ['Quem sou eu', 'whoami'],
    ],
    darwin: [
      ['Meus IPs e adaptadores', 'ifconfig'], ['Limpar cache DNS', 'sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder'], ['Tabela de rotas', 'netstat -rn'],
      ['Vizinhos na rede (ARP)', 'arp -a'], ['Conexões e portas em uso', 'lsof -i -P -n | grep LISTEN'], ['Ping', 'ping -c 4 {host}'],
      ['Rota até o host', 'traceroute -n {host}'], ['Consulta DNS', 'nslookup {host}'], ['Informações do sistema', 'system_profiler SPSoftwareDataType'], ['Quem sou eu', 'whoami'],
    ],
  };
  const DNS_TYPES = ['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME', 'SOA'];

  function mount() {
    const api = root.stellma; const doc = root.document; if (!doc || !doc.querySelector('#view-infra')) return;
    const $ = (s, el = doc) => el.querySelector(s);
    const Check = root.StellmaCheck; const HOST_RE = Check.HOST_RE;
    const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const toast = (m, bad) => { const t = $('#toast'); t.textContent = m; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 4000); };
    const copy = async (text) => { const ok = api.copy ? await api.copy(text) : (await navigator.clipboard.writeText(text), true); toast(ok ? 'Copiado. Cole no terminal.' : 'Não consegui copiar', !ok); };
    const canFetch = api.canFetch !== false;
    const desktopOs = ['win32', 'darwin'].includes(api.platform) ? api.platform : 'win32';
    const cleanHost = (v) => String(v || '').trim().replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');

    // Grades de ferramentas (Home e tela Ferramentas)
    function tiles(box) {
      box.innerHTML = '';
      for (const [id, name, desc, icon] of TOOLS) {
        const b = el('button', 'tool-tile' + (id === 'ipmask' ? ' featured' : '')); b.type = 'button'; b.dataset.tool = id;
        b.innerHTML = root.StellmaIcons.svg(icon, 34);
        b.append(el('strong', '', name), el('small', '', desc));
        b.onclick = () => open(id); box.appendChild(b);
      }
    }
    doc.querySelectorAll('.tool-grid').forEach(tiles);

    const panel = $('#toolPanel');
    function field(form, label, name, attrs = {}) {
      const l = el('label', attrs.narrow ? 'narrow' : ''); l.append(label);
      const i = el(attrs.select ? 'select' : 'input'); i.name = name;
      if (attrs.select) i.innerHTML = attrs.select.map((v) => `<option value="${v}">${v}</option>`).join('');
      else { i.autocomplete = 'off'; i.setAttribute('autocapitalize', 'off'); i.spellcheck = false; if (attrs.placeholder) i.placeholder = attrs.placeholder; if (attrs.value) i.value = attrs.value; if (attrs.numeric) i.inputMode = 'numeric'; }
      l.append(i); form.querySelector('.row').append(l); return i;
    }
    function form(body, btnText, onSubmit) {
      const f = el('form', 'form tool-form'); f.append(el('div', 'row'));
      const go = el('button', 'primary', btnText); go.type = 'submit';
      body.append(f); const out = el('div', 'tool-out'); body.append(out);
      f.onsubmit = (e) => { e.preventDefault(); onSubmit(f, out); };
      setTimeout(() => f.querySelector('.row').append(go), 0);
      return { f, out };
    }
    const table = (rows) => { const t = el('div', 'kv'); for (const [k, v] of rows) { const r = el('div', 'kv-row'); r.append(el('span', '', k), el('b', '', String(v))); t.append(r); } return t; };
    const needHost = (out, h) => { if (HOST_RE.test(h)) return true; out.replaceChildren(el('p', 'bad-text', 'Informe um host ou IP válido (ex.: 10.1.2.1 ou servidor.empresa.com).')); return false; };
    let current = null;

    const SCREENS = {
      ip(body) {
        const out = el('div', 'tool-out'); body.append(out);
        const rows = [['IP público', '…'], ['Provedor', '…'], ['Local', '…']];
        const t = table(rows); out.append(t);
        const set = (i, v) => { t.children[i].querySelector('b').textContent = v || '—'; };
        if (!canFetch) { set(0, 'bloqueado neste link'); set(1, ''); set(2, ''); }
        else fetch('https://speed.cloudflare.com/meta', { cache: 'no-store' }).then((r) => r.json()).then((m) => {
          set(0, m.clientIp); set(1, m.asOrganization); set(2, [m.city, m.region, m.country].filter(Boolean).join(', '));
        }).catch(() => api.publicIp().then((r) => { set(0, r.ip); set(1, ''); set(2, ''); }).catch(() => set(0, 'não consegui consultar')));
        const local = el('div', 'card tool-note');
        local.append(el('strong', '', 'IP local (da rede interna)'));
        local.append(el('p', 'hint', 'Por segurança o navegador não mostra o IP da rede local. ' + (api.platform === 'ios' ? 'No iPhone: Ajustes › Wi-Fi › toque no (i) da rede.' : api.platform === 'android' ? 'No Android: Configurações › Wi-Fi › toque na rede conectada.' : 'Copie o comando e cole no terminal:')));
        if (!api.mobile) { const c = desktopOs === 'win32' ? 'ipconfig' : 'ipconfig getifaddr en0'; const a = el('div', 'actions'); const code = el('code', '', c); const b = el('button', '', 'Copiar comando'); b.type = 'button'; b.onclick = () => copy(c); a.append(code, b); local.append(a); }
        body.append(local);
      },
      speed(body) {
        const out = el('div', 'tool-out speed-mirror');
        out.innerHTML = '<div class="dash-speed-row"><div><small>Download</small><div class="dash-big" data-m="#dashDown">—</div></div><div><small>Upload</small><div class="dash-big" data-m="#dashUp">—</div></div><div><small>Latência e variação (jitter)</small><div class="dash-big" data-m="#dashLat">—</div></div></div><p class="hint" data-m="#dashSpeedStatus"></p>';
        const b = el('button', 'primary', 'Medir velocidade'); b.type = 'button';
        const sync = () => { out.querySelectorAll('[data-m]').forEach((m) => { const src = $(m.dataset.m); if (src) m.textContent = src.textContent || (m.tagName === 'P' ? '' : '—'); }); const s = $('#dashSpeedBtn'); if (s) { b.disabled = s.disabled; b.textContent = s.textContent; } };
        b.onclick = () => { if (root.stellmaDashboard) root.stellmaDashboard.runSpeed(); };
        const a = el('div', 'actions'); a.append(b); body.append(a, out);
        sync(); const h = setInterval(() => { if (!body.isConnected) return clearInterval(h); sync(); }, 250);
        body.append(el('p', 'hint', 'Medido com o servidor do Cloudflare mais perto de você. O histórico fica no Início.'));
        if (!canFetch) { b.disabled = true; out.append(el('p', 'hint', 'Neste link o navegador bloqueia o teste. Abra o site do StellMa direto.')); }
      },
      cmd(body) {
        body.append(el('p', 'hint', 'Só comandos de diagnóstico prontos, sem terminal livre. Copie e cole no Prompt de Comando, PowerShell ou Terminal' + (desktopOs === 'win32' && !api.mobile ? ', ou baixe o .bat que roda com dois cliques.' : '.')));
        const f = el('form', 'form'); f.innerHTML = '<div class="row"><label>Alvo (host ou IP)<input name="host" placeholder="10.1.2.1" autocomplete="off" autocapitalize="off" spellcheck="false"></label><label class="narrow">Sistema<select name="os"><option value="win32">Windows</option><option value="darwin">Mac</option></select></label></div>';
        f.os.value = desktopOs; f.onsubmit = (e) => e.preventDefault(); body.append(f);
        const list = el('div', 'list'); body.append(list);
        const render = () => {
          list.innerHTML = ''; const host = cleanHost(f.host.value); const okHost = HOST_RE.test(host);
          for (const [label, tpl] of CMDS[f.os.value]) {
            const needs = tpl.includes('{host}'); const cmd = tpl.replaceAll('{host}', okHost ? host : 'HOST');
            const row = el('div', 'card cmd'); const meta = el('div', 'meta'); meta.append(el('strong', '', label), el('code', '', cmd)); row.append(meta);
            const c = el('button', '', 'Copiar'); c.type = 'button'; c.disabled = needs && !okHost; c.onclick = () => copy(cmd); row.append(c);
            if (f.os.value === 'win32' && api.platform === 'win32' && api.canDownload !== false) {
              const d = el('button', '', '.bat'); d.type = 'button'; d.disabled = needs && !okHost;
              d.onclick = () => api.download(`stellma-${label.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-')}.bat`, `@echo off\r\n${cmd}\r\npause\r\n`, 'application/x-bat');
              row.append(d);
            }
            list.append(row);
          }
        };
        f.host.oninput = render; f.os.onchange = render; render();
      },
      tcp(body) {
        const { f, out } = form(body, 'Testar', (f, out) => { const h = cleanHost(f.host.value); if (!needHost(out, h)) return; const p = Check.parsePorts(f.port.value); if (!p.ok || !p.value) { out.textContent = 'Porta inválida (1 a 65535).'; return; } Check.run({ name: h, host: h, port: p.value.split(',')[0] }, out, { only: 'ports', tool: true }); });
        field(f, 'Host ou IP', 'host', { placeholder: '10.1.2.1' }); field(f, 'Porta', 'port', { placeholder: '3389', value: '3389', narrow: true, numeric: true });
        out.append(el('p', 'hint', 'Equivale ao "telnet host porta": diz se a porta aceita conexão.'));
      },
      ping(body) {
        const { f } = form(body, 'Pingar', async (f, out) => {
          const h = cleanHost(f.host.value); if (!needHost(out, h)) return;
          Check.run({ name: h, host: h }, out, { only: 'ping', tool: true });
          if (!canFetch) return;
          const lat = el('div', 'check-row'); lat.append(el('span', '', 'Latência pela internet (HTTPS)'), el('b', '', 'medindo…'));
          out.querySelector('.check-list')?.prepend(lat);
          const r = await api.httpPing(h, 4).catch(() => null); const v = r && r.ok ? r.times.filter((x) => x !== null) : [];
          lat.querySelector('b').textContent = v.length ? `${Math.round(v.reduce((a, b) => a + b, 0) / v.length)} ms (média de ${v.length})` : 'não respondeu por HTTPS';
          lat.classList.add(v.length ? 'ok' : 'bad');
        });
        field(f, 'Host ou IP', 'host', { placeholder: 'google.com ou 10.1.2.1' });
      },
      trace(body) {
        const { f } = form(body, 'Traçar rota', (f, out) => { const h = cleanHost(f.host.value); if (!needHost(out, h)) return; Check.run({ name: h, host: h }, out, { only: 'trace', tool: true }); });
        field(f, 'Host ou IP', 'host', { placeholder: 'google.com' });
      },
      dns(body) {
        const { f } = form(body, 'Consultar', async (f, out) => {
          const h = cleanHost(f.host.value); if (!needHost(out, h)) return;
          if (!canFetch) { out.textContent = 'Neste link o navegador bloqueia a consulta. Abra o site do StellMa direto.'; return; }
          out.textContent = 'Consultando…'; const t0 = performance.now();
          try {
            const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(h)}&type=${f.type.value}`, { headers: { accept: 'application/dns-json' }, cache: 'no-store' });
            const j = await r.json(); const ms = Math.round(performance.now() - t0);
            const ans = (j.Answer || []).filter((a) => a.type !== 5 || f.type.value === 'CNAME');
            out.innerHTML = '';
            out.append(el('p', 'hint', `${f.type.value} de ${h} · ${ms} ms · ${j.Status === 3 ? 'domínio não existe' : ans.length + ' registro(s)'} · via DNS do Cloudflare (1.1.1.1)`));
            if (ans.length) out.append(table(ans.map((a) => [`${a.name} · TTL ${a.TTL}s`, a.data])));
            else if (j.Status !== 3) out.append(el('p', 'muted', 'Nenhum registro deste tipo.'));
          } catch (e) { out.textContent = 'Não consegui consultar: ' + e.message; }
        });
        field(f, 'Domínio', 'host', { placeholder: 'empresa.com.br' }); field(f, 'Tipo', 'type', { select: DNS_TYPES, narrow: true });
      },
      ports(body) {
        const { f, out } = form(body, 'Testar portas', (f, out) => {
          const h = cleanHost(f.host.value); if (!needHost(out, h)) return;
          const p = Check.parsePorts(f.ports.value); if (!p.ok || !p.value) { out.textContent = 'Portas inválidas. Use números de 1 a 65535 separados por vírgula.'; return; }
          const list = p.value.split(', ').map(Number); Check.run({ name: h, host: h, port: list[0], ports: list.slice(1).join(',') }, out, { only: 'ports', tool: true });
        });
        field(f, 'Host ou IP', 'host', { placeholder: '10.1.2.1' }); field(f, 'Portas', 'ports', { value: '3389, 22, 80, 443', placeholder: '3389, 443, 1433' });
        out.append(el('p', 'hint', 'Até 12 portas. Ex.: 3389 (RDP), 22 (SSH), 443 (HTTPS), 1433 (SQL Server), 5985 (WinRM).'));
      },
      http(body) {
        const { f } = form(body, 'Testar', async (f, out) => {
          let u = String(f.url.value || '').trim(); if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
          let url; try { url = new URL(u); } catch { url = null; }
          if (!url || !HOST_RE.test(url.hostname.replace(/^\[|\]$/g, ''))) { out.textContent = 'Endereço inválido. Ex.: https://empresa.com.br'; return; }
          if (!canFetch) { out.textContent = 'Neste link o navegador bloqueia o teste. Abra o site do StellMa direto.'; return; }
          out.textContent = 'Testando…';
          const once = async (mode) => { const c = new AbortController(); const tm = setTimeout(() => c.abort(), 10000); const t0 = performance.now(); try { const r = await fetch(url.href, { mode, cache: 'no-store', redirect: 'follow', signal: c.signal }); return { r, ms: Math.round(performance.now() - t0) }; } finally { clearTimeout(tm); } };
          let res = null, status = null;
          try { res = await once('cors'); status = res.r.status; } catch { try { res = await once('no-cors'); } catch (e) { res = null; } }
          out.innerHTML = '';
          if (url.protocol === 'http:' && root.location.protocol === 'https:') out.append(el('p', 'hint', 'Atenção: a partir de um site seguro (https) o navegador bloqueia endereços http://. Teste com https:// ou use: curl -I ' + url.href));
          if (!res) { const t = table([['Resultado', 'não respondeu (fora do ar, bloqueado ou mais de 10 s)']]); t.classList.add('bad'); out.append(t); return; }
          const rows = [['Resultado', status == null ? 'respondeu' : `${status} ${res.r.statusText || ''}`.trim()], ['Tempo de resposta', `${res.ms} ms`], ['Endereço', url.href]];
          if (res.r.redirected) rows.push(['Redirecionou para', res.r.url]);
          const t = table(rows); t.classList.add(status == null || status < 400 ? 'ok' : 'bad'); out.append(t);
          if (status == null) out.append(el('p', 'hint', 'O site respondeu, mas não deixa o navegador ver o código (200, 404…). Para ver o código, use: curl -I ' + url.href));
        });
        field(f, 'URL do site', 'url', { placeholder: 'https://empresa.com.br' });
      },
      ipmask(body) {
        const { f, out } = form(body, 'Calcular', (f, out) => {
          const r = ipmask(f.ip.value, f.mask.value);
          out.innerHTML = '';
          if (!r.ok) { out.append(el('p', 'bad-text', r.error)); return; }
          out.append(table([
            ['IP', r.ip], ['Máscara', `${r.mask} (/${r.cidr})`], ['Wildcard', r.wildcard], ['Rede', `${r.network}/${r.cidr}`], ['Broadcast', r.broadcast],
            ['Primeiro host', r.first], ['Último host', r.last], ['Hosts utilizáveis', r.usable.toLocaleString('pt-BR')], ['Total de endereços', r.total.toLocaleString('pt-BR')],
            ['Classe', r.klass], ['Tipo', r.kind],
          ]));
        });
        field(f, 'IP ou IP/CIDR', 'ip', { placeholder: '192.168.1.10/24', value: '192.168.1.10' });
        const m = field(f, 'Máscara', 'mask', { select: [] });
        m.innerHTML = Array.from({ length: 33 }, (_, c) => `<option value="${c}">/${c} · ${toIp(maskOf(c))}</option>`).join('');
        m.value = '24';
        f.ip.addEventListener('input', () => { const c = f.ip.value.split('/')[1]; if (/^\d{1,2}$/.test(c || '') && +c <= 32) m.value = c; });
        setTimeout(() => f.requestSubmit ? f.requestSubmit() : f.onsubmit(new Event('submit')), 0);
        out.append(el('p', 'hint', 'Digite IP/CIDR (192.168.1.10/24) ou o IP e escolha a máscara.'));
      },
    };

    function open(id) {
      const t = TOOLS.find((x) => x[0] === id); if (!t) return;
      if (root.stellmaShow) root.stellmaShow('infra');
      current = id; panel.hidden = false; panel.innerHTML = '';
      doc.querySelectorAll('#view-infra .tool-tile').forEach((b) => b.classList.toggle('active', b.dataset.tool === id));
      const head = el('div', 'tool-head'); head.innerHTML = root.StellmaIcons.svg(t[3], 28);
      const hm = el('div'); hm.append(el('h2', '', t[1]), el('small', '', t[2])); head.append(hm);
      const x = el('button', 'ghost', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Fechar'); x.onclick = close; head.append(x);
      const body = el('div', 'tool-body'); panel.append(head, body);
      SCREENS[id](body);
      const first = body.querySelector('input'); if (first && !api.mobile) first.focus();
      panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    function close() { current = null; panel.hidden = true; panel.innerHTML = ''; doc.querySelectorAll('#view-infra .tool-tile').forEach((b) => b.classList.remove('active')); }
    root.stellmaTools = { open, close, list: TOOLS, current: () => current };
  }

  const api = { ipmask, TOOLS, CMDS, cidrOfMask };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.StellmaTools = api; if (root.document) mount(); }
})(typeof window !== 'undefined' ? window : globalThis);
