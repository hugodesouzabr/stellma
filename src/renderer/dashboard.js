// Painel inicial: internet agora, latência (equivalente ao ping), medidor de velocidade e conexões recentes.
// Igual em todas as versões (Windows, Mac, iPhone, Android, web). Tudo pelo navegador:
//  - o navegador não faz ping ICMP; a latência é o tempo de ida e volta de uma requisição HTTPS pequena,
//    com a conexão já aberta (é o número que mais se aproxima do ping).
//  - velocidade: baixa e envia dados de teste do Cloudflare (speed.cloudflare.com), como o speed.cloudflare.com faz.
(function () {
  const api = window.stellma;
  const $ = (s) => document.querySelector(s);
  const box = $('#dash'); if (!box) return;
  const now = () => performance.now();
  const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
  const jitter = (a) => (a.length > 1 ? a.slice(1).reduce((t, v, i) => t + Math.abs(v - a[i]), 0) / (a.length - 1) : 0);
  const fmtMs = (v) => (v == null ? '—' : `${Math.round(v)} ms`);
  const fmtMbps = (v) => (v == null ? '—' : v >= 100 ? `${Math.round(v)} Mbps` : `${v.toFixed(1)} Mbps`);
  const CF = 'https://speed.cloudflare.com';
  const canFetch = api.canFetch !== false;

  // ---------- Internet agora ----------
  function renderOnline() {
    const on = navigator.onLine;
    $('#dashOnline').textContent = on ? 'Online' : 'Sem internet';
    $('#dashOnline').className = 'dash-big ' + (on ? 'ok' : 'bad');
  }
  async function loadMeta() {
    try {
      const r = await fetch(`${CF}/meta`, { cache: 'no-store' }); const m = await r.json();
      $('#dashIp').textContent = m.clientIp || '—';
      $('#dashIsp').textContent = [m.asOrganization, [m.city, m.region, m.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
    } catch {
      try { const r = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' }); $('#dashIp').textContent = (await r.json()).ip; } catch { $('#dashIp').textContent = 'não consegui consultar'; }
    }
  }

  // ---------- Latência (equivalente ao ping) ----------
  const TARGETS = [
    ['Cloudflare', `${CF}/__down?bytes=0`, true],
    ['Google', 'https://www.google.com/generate_204', false],
    ['Microsoft', 'https://www.microsoft.com/favicon.ico', false],
  ];
  async function rtt(url, cors) {
    const t0 = now();
    await fetch(url + (url.includes('?') ? '&' : '?') + '_=' + Math.random(), { mode: cors ? 'cors' : 'no-cors', cache: 'no-store' });
    return now() - t0;
  }
  async function pingTarget(url, cors, n = 5) {
    try { await rtt(url, cors); } catch { return null; } // 1ª: abre a conexão (DNS + TLS), não conta
    const times = [];
    for (let i = 0; i < n; i++) { try { times.push(await rtt(url, cors)); } catch {} }
    return times.length ? { ms: median(times), jitter: jitter(times), loss: n - times.length } : null;
  }
  let pinging = false;
  async function runPing() {
    if (pinging || !navigator.onLine) return; pinging = true;
    const list = $('#dashPing');
    for (const [name, url, cors] of TARGETS) {
      const row = list.querySelector(`[data-target="${name}"] strong`);
      const r = await pingTarget(url, cors);
      row.textContent = r ? `${fmtMs(r.ms)}${r.jitter >= 1 ? ` ± ${Math.round(r.jitter)}` : ''}` : 'sem resposta';
      row.className = !r ? 'bad' : r.ms < 60 ? 'ok' : r.ms < 150 ? 'warn' : 'bad';
    }
    $('#dashPingWhen').textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    pinging = false;
  }

  // ---------- Medidor de velocidade ----------
  async function download(bytes, onProgress) {
    const t0 = now();
    const r = await fetch(`${CF}/__down?bytes=${bytes}&_=${Math.random()}`, { cache: 'no-store' });
    if (!r.ok || !r.body) throw new Error('download ' + r.status);
    const rd = r.body.getReader(); let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; got += value.length; onProgress && onProgress(got * 8 / ((now() - t0) / 1000) / 1e6); }
    return { bytes: got, sec: (now() - t0) / 1000 };
  }
  async function upload(bytes) {
    const body = new Uint8Array(bytes); // zeros: o Cloudflare só conta os bytes
    const t0 = now();
    const r = await fetch(`${CF}/__up?_=${Math.random()}`, { method: 'POST', body, cache: 'no-store' });
    if (!r.ok) throw new Error('upload ' + r.status);
    await r.text();
    return { bytes, sec: (now() - t0) / 1000 };
  }
  // Aumenta o tamanho até cada medida levar ~1,5 s (ou chegar no limite), e fica com a melhor das maiores
  async function measure(kind, onProgress) {
    const sizes = kind === 'down' ? [1e5, 1e6, 1e7, 2.5e7, 5e7] : [1e5, 1e6, 5e6, 1e7, 2.5e7];
    const results = [];
    for (const s of sizes) {
      const r = kind === 'down' ? await download(s, onProgress) : await upload(s);
      const mbps = r.bytes * 8 / r.sec / 1e6; results.push(mbps); onProgress && onProgress(mbps);
      if (r.sec > 1.5) break;
    }
    return Math.max(...results.slice(-2));
  }
  const HIST = 'stellma.speedHistory';
  const history = () => { try { return JSON.parse(localStorage.getItem(HIST) || '[]'); } catch { return []; } };
  function renderHistory() {
    const h = history();
    for (const [sel, n] of [['#dashHist', 5], ['#speedHistAll', 20]]) {
      const el = $(sel); if (!el) continue; el.innerHTML = '';
      if (!h.length) { el.textContent = 'Nenhuma medição ainda.'; continue; }
      for (const r of h.slice(0, n)) {
        const d = document.createElement('div'); d.className = 'dash-hist-row';
        d.textContent = `${new Date(r.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}  ·  ↓ ${fmtMbps(r.down)}  ↑ ${fmtMbps(r.up)}  ·  ${fmtMs(r.ping)}${r.jitter != null ? ' ± ' + Math.round(r.jitter) : ''}`;
        el.appendChild(d);
      }
    }
  }
  let testing = false;
  async function runSpeed() {
    if (testing) return; testing = true;
    const btn = $('#dashSpeedBtn'); btn.disabled = true; btn.textContent = 'Medindo…';
    const st = $('#dashSpeedStatus'); const big = (id, v) => ($(id).textContent = v);
    big('#dashDown', '—'); big('#dashUp', '—'); big('#dashLat', '—');
    const res = { at: Date.now() };
    try {
      st.textContent = 'Medindo a latência…';
      const p = await pingTarget(`${CF}/__down?bytes=0`, true, 10);
      if (!p) throw new Error('sem resposta do servidor de teste');
      res.ping = p.ms; res.jitter = p.jitter; big('#dashLat', `${fmtMs(p.ms)} · variação ${Math.round(p.jitter)} ms`);
      st.textContent = 'Medindo o download…';
      res.down = await measure('down', (m) => big('#dashDown', fmtMbps(m))); big('#dashDown', fmtMbps(res.down));
      st.textContent = 'Medindo o upload…';
      res.up = await measure('up', (m) => big('#dashUp', fmtMbps(m))); big('#dashUp', fmtMbps(res.up));
      st.textContent = 'Pronto. Medido com o servidor do Cloudflare mais perto de você.';
      const h = history(); h.unshift(res); try { localStorage.setItem(HIST, JSON.stringify(h.slice(0, 20))); } catch {}
      renderHistory();
    } catch (e) { st.textContent = 'Não consegui medir: ' + e.message + '. Verifique a internet e tente de novo.'; }
    btn.disabled = false; btn.textContent = 'Medir de novo'; testing = false;
  }

  // ---------- Conexões recentes ----------
  const REC = 'stellma.recent';
  function recentList() { try { return JSON.parse(localStorage.getItem(REC) || '[]'); } catch { return []; } }
  function noteRecent(c) {
    if (!c || !c.host) return;
    const key = c.id || `${c.type}:${c.host}:${c.port || ''}`;
    const l = recentList().filter((x) => x.key !== key);
    l.unshift({ key, id: c.id || '', name: c.name || c.host, host: c.host, port: c.port || '', type: c.type || 'rdp', at: Date.now() });
    try { localStorage.setItem(REC, JSON.stringify(l.slice(0, 8))); } catch {}
    renderRecent();
  }
  function renderRecent() {
    const el = $('#dashRecent'); if (!el) return; el.innerHTML = '';
    const data = window.stellmaConnections && window.stellmaConnections.data;
    const l = recentList().filter((r) => !r.id || !data || data.connections.some((c) => c.id === r.id)).slice(0, 6);
    if (!l.length) { el.innerHTML = '<p class="muted">Os servidores que você conectar aparecem aqui.</p>'; return; }
    for (const r of l) {
      const row = document.createElement('div'); row.className = 'card conn dash-recent';
      const pill = document.createElement('span'); pill.className = 'pill'; pill.textContent = r.type.toUpperCase();
      const meta = document.createElement('div'); meta.className = 'meta';
      const n = document.createElement('strong'); n.textContent = r.name;
      const s = document.createElement('small'); s.textContent = `${r.host}${r.port ? ':' + r.port : ''}`;
      meta.append(n, s);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'primary'; b.textContent = 'Conectar';
      b.onclick = () => {
        const srv = data && r.id && data.connections.find((c) => c.id === r.id);
        if (srv && window.stellmaConnections.connect) return window.stellmaConnections.connect(srv);
        document.querySelector('[data-view="conn"]').click();
      };
      row.append(pill, meta, b); el.appendChild(row);
    }
  }

  // ---------- montar ----------
  window.stellmaDashboard = { noteRecent, renderRecent, renderHistory, runPing, runSpeed };
  renderOnline(); renderHistory(); setTimeout(renderRecent, 0);
  window.addEventListener('online', () => { renderOnline(); runPing(); });
  window.addEventListener('offline', renderOnline);
  if (!canFetch) {
    $('#dashNet').innerHTML = '<p class="muted">Aqui dentro do link publicado o navegador bloqueia os testes de internet. Abra o site do StellMa direto no navegador para ver latência e velocidade.</p>';
    return;
  }
  $('#dashSpeedBtn').onclick = runSpeed;
  $('#dashPingBtn').onclick = runPing;
  loadMeta(); runPing();
  // Atualiza a latência a cada 30 s enquanto o Início estiver na tela
  setInterval(() => { if (!document.hidden && $('#view-home').classList.contains('active')) runPing(); }, 30000);
})();
