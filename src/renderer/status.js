// Status dos servidores (ONLINE, com alerta, OFFLINE, não verificado) e alertas, no layout INFRA.
// Sem agente na rede, o status é o do último teste feito neste aparelho (botão Testar).
// Estados técnicos: online, alert, offline, unknown (não verificado ou rede/VPN indisponível).
(function () {
  const ST = 'stellma.status'; const AL = 'stellma.alerts';
  const $ = (s) => document.querySelector(s);
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || '') || d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const LABEL = { online: 'Online', alert: 'Com alerta', offline: 'Offline', unknown: 'Não verificado' };
  const COLORS = { online: '#22C55E', alert: '#FACC15', offline: '#EF4444', unknown: '#3B4F6E' };
  const label = (s) => LABEL[s] || LABEL.unknown;
  const servers = () => { const d = window.stellmaConnections && window.stellmaConnections.data; return d ? d.connections : []; };
  const of = (id) => (id ? load(ST, {})[id] || null : null);

  function record(s, state, msg = '') {
    if (!s || !s.id || !LABEL[state]) return;
    const all = load(ST, {}); const prev = all[s.id];
    all[s.id] = { state, at: Date.now(), msg }; save(ST, all);
    // Alerta quando o estado muda (e na primeira vez que fica com alerta ou offline)
    if ((prev && prev.state !== state && state !== 'unknown') || (!prev && (state === 'alert' || state === 'offline'))) {
      const a = load(AL, []); a.unshift({ at: Date.now(), id: s.id, name: s.name || s.host, host: s.host, state, msg: msg || (state === 'online' ? 'Servidor voltou a responder' : state === 'offline' ? 'Servidor não está respondendo' : 'Alguma porta não respondeu') });
      save(AL, a.slice(0, 100));
    }
    render();
    if (window.stellmaConnections && window.stellmaConnections.rerender) window.stellmaConnections.rerender();
  }

  function counts() {
    const all = load(ST, {}); const c = { online: 0, alert: 0, offline: 0, unknown: 0 };
    for (const s of servers()) c[(all[s.id] && all[s.id].state) || 'unknown']++;
    return c;
  }
  function donut(c) {
    const svg = $('#donut'); if (!svg) return;
    const total = c.online + c.alert + c.offline + c.unknown; let off = 25; let html = '<circle cx="21" cy="21" r="15.9155" fill="none" stroke="#1E3A5F" stroke-width="5"/>';
    for (const k of ['online', 'alert', 'offline', 'unknown']) {
      if (!c[k] || !total) continue; const pct = c[k] / total * 100;
      html += `<circle cx="21" cy="21" r="15.9155" fill="none" stroke="${COLORS[k]}" stroke-width="5" stroke-dasharray="${pct} ${100 - pct}" stroke-dashoffset="${off}"/>`;
      off -= pct;
    }
    svg.innerHTML = html;
  }
  function alertsTable(box, limit, only) {
    if (!box) return; box.innerHTML = '';
    const list = (only || load(AL, [])).slice(0, limit);
    if (!list.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Nenhum alerta. Eles aparecem quando um teste mostra um servidor ou porta fora do ar, ou de volta.'; box.appendChild(p); return; }
    const head = document.createElement('div'); head.className = 'al-row al-head';
    for (const h of ['Data/Hora', 'Equipamento', 'Tipo', 'Mensagem']) { const s = document.createElement('span'); s.textContent = h; head.appendChild(s); }
    box.appendChild(head);
    for (const a of list) {
      const r = document.createElement('div'); r.className = 'al-row';
      const cells = [new Date(a.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }), a.name, label(a.state), a.msg];
      cells.forEach((t, i) => { const s = document.createElement('span'); if (i === 2) { const d = document.createElement('i'); d.className = 'dot ' + a.state; s.append(d, ' ' + t); } else s.textContent = t; r.appendChild(s); });
      box.appendChild(r);
    }
  }
  function render() {
    const c = counts(); const total = c.online + c.alert + c.offline + c.unknown;
    const set = (id, v) => { const e = $(id); if (e) e.textContent = v; };
    set('#kpiOnline', c.online); set('#kpiAlert', c.alert); set('#kpiOffline', c.offline); set('#donutTotal', total);
    donut(c);
    const leg = $('#statusLegend');
    if (leg) {
      leg.innerHTML = '';
      for (const k of ['online', 'alert', 'offline', 'unknown']) {
        const r = document.createElement('div'); r.className = 'leg-row';
        const n = document.createElement('span'); const d = document.createElement('i'); d.className = 'dot ' + k; n.append(d, ' ' + label(k));
        const q = document.createElement('b'); q.textContent = c[k];
        const p = document.createElement('small'); p.textContent = total ? Math.round(c[k] / total * 100) + '%' : '0%';
        r.append(n, q, p); leg.appendChild(r);
      }
    }
    set('#statusNote', total ? (c.unknown === total ? 'Use Testar em cada servidor para ver o status.' : 'Status do último teste feito neste aparelho.') : 'Cadastre seus servidores em Servidores & Equipamentos.');
    const unread = load(AL, []).filter((a) => a.at > Number(localStorage.getItem('stellma.alertsSeen') || 0)).length;
    const bc = $('#bellCount'); if (bc) { bc.hidden = !unread; bc.textContent = unread > 9 ? '9+' : unread; }
    alertsTable($('#alertsHome'), 3);
  }
  function renderAlerts() {
    alertsTable($('#alertsAll'), 100);
    try { localStorage.setItem('stellma.alertsSeen', String(Date.now())); } catch {}
    render();
    if (window.stellmaDashboard && window.stellmaDashboard.renderHistory) window.stellmaDashboard.renderHistory();
  }
  // Histórico de um servidor (status atual e alertas dele)
  function history(s, box) {
    box.innerHTML = '';
    const t = document.createElement('strong'); t.textContent = `Histórico de ${s.name || s.host}`; box.appendChild(t);
    const st = of(s.id); const p = document.createElement('p'); p.className = 'hint';
    p.textContent = st ? `Status: ${label(st.state)} · último teste em ${new Date(st.at).toLocaleString('pt-BR')}` : 'Ainda não testado neste aparelho.';
    box.appendChild(p);
    const list = load(AL, []).filter((a) => a.id === s.id);
    const wrap = document.createElement('div'); wrap.className = 'alerts'; box.appendChild(wrap);
    if (!list.length) { const q = document.createElement('p'); q.className = 'muted'; q.textContent = 'Sem alertas para este servidor.'; wrap.appendChild(q); return; }
    alertsTable(wrap, 50, list);
  }
  const clear = $('#clearAlerts'); if (clear) clear.onclick = () => { save(AL, []); renderAlerts(); };
  window.stellmaStatus = { record, of, label, counts, render, renderAlerts, history };
  setTimeout(render, 0);
})();
