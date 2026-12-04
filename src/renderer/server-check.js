// Testar um servidor: ping no IP e status das portas configuradas.
// O navegador não faz ping ICMP nem abre conexão TCP em portas como 3389 ou 22. Por isso:
//  - Windows com o "Conectar direto" ativado: o link stellma:test abre uma janela do PowerShell que faz o ping
//    de verdade e testa cada porta (TCP) no próprio PC, com o resultado em verde/vermelho.
//  - Windows sem ativação: baixa um .bat que faz o mesmo (dois cliques).
//  - Qualquer aparelho: portas web (80, 443, 8080, 8443) são testadas aqui mesmo, pelo navegador; e os comandos
//    de ping e de teste de porta ficam prontos para copiar.
(function (root) {
  const HOST_RE = /^[A-Za-z0-9._-]{1,253}$/;
  const DEFAULT_PORT = { rdp: 3389, ssh: 22, vnc: 5900 };
  const WEB_PORTS = { 80: 'http', 8080: 'http', 443: 'https', 8443: 'https' };

  // Serviços do servidor: "porta" ou "porta nome", separados por vírgula, ponto e vírgula ou linha.
  // Ex.: "3389 RDP/TS, 3330 TS, 1433 SQL Server". Também aceita só números separados por espaço ("443 1433").
  const NAME_RE = /^[\p{L}\p{N} ._/+()#&-]{1,30}$/u;
  function services(text) {
    const out = []; const bad = [];
    for (const item of String(text || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)) {
      if (/^\d+(\s+\d+)*$/.test(item)) { for (const n of item.split(/\s+/)) (+n >= 1 && +n <= 65535 ? out.push({ port: +n, name: '' }) : bad.push(n)); continue; }
      const m = item.match(/^(\d{1,5})\s*[-:]?\s*(.+)$/);
      if (m && +m[1] >= 1 && +m[1] <= 65535 && NAME_RE.test(m[2].trim())) out.push({ port: +m[1], name: m[2].trim() }); else bad.push(item);
    }
    const seen = new Set(); return { list: out.filter((x) => !seen.has(x.port) && seen.add(x.port)), bad };
  }
  const DEFAULT_NAME = { 3389: 'RDP', 22: 'SSH', 5900: 'VNC', 443: 'HTTPS', 80: 'HTTP', 1433: 'SQL Server', 3306: 'MySQL', 5432: 'PostgreSQL', 445: 'SMB', 53: 'DNS', 25: 'SMTP', 5985: 'WinRM', 8080: 'HTTP', 8443: 'HTTPS' };
  // Portas do servidor: as configuradas para monitorar, senão a porta da conexão
  function portsOf(s) {
    const list = services(s.ports).list.map((x) => x.port);
    const main = Number(s.port) || DEFAULT_PORT[s.type || 'rdp'] || 3389;
    return [...new Set([main, ...list])].slice(0, 12);
  }
  function serviceName(s, port) { const f = services(s.ports).list.find((x) => x.port === port); return (f && f.name) || DEFAULT_NAME[port] || ''; }
  function parsePorts(text) {
    const r = services(text);
    return { ok: !r.bad.length, bad: r.bad, value: r.list.map((x) => (x.name ? `${x.port} ${x.name}` : String(x.port))).join(', ') };
  }

  // Script PowerShell do teste (host e portas já validados: só letras, números, ponto, hífen e vírgula)
  function testScript(host, ports) {
    return [
      `$Host.UI.RawUI.WindowTitle = 'Stellma - teste de ${host}'`,
      `Write-Host ''; Write-Host 'Ping ${host}' -ForegroundColor Cyan`,
      `ping -n 4 ${host}`,
      `Write-Host ''; Write-Host 'Portas' -ForegroundColor Cyan`,
      `foreach ($p in @(${ports.join(',')})) {`,
      `  $c = New-Object Net.Sockets.TcpClient; $sw = [Diagnostics.Stopwatch]::StartNew()`,
      `  try { $ok = $c.ConnectAsync('${host}', $p).Wait(3000) -and $c.Connected } catch { $ok = $false }`,
      `  $ms = $sw.ElapsedMilliseconds; $c.Close()`,
      `  if ($ok) { Write-Host ('  Porta {0}: ABERTA ({1} ms)' -f $p, $ms) -ForegroundColor Green } else { Write-Host ('  Porta {0}: FECHADA ou bloqueada' -f $p) -ForegroundColor Red }`,
      `}`,
      `Write-Host ''`,
    ].join('\r\n');
  }
  const batFile = (host, ports) => `@echo off\r\nREM Stellma: teste de ${host}\r\ntitle Stellma - teste de ${host}\r\nset "STELLMA_SELF=%~f0"\r\n` +
    `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "iex (([IO.File]::ReadAllText($env:STELLMA_SELF) -split ('#=P'+'S=#'), 2)[1])"\r\n` +
    `pause\r\nexit /b\r\n#=PS=#\r\n${testScript(host, ports)}\r\n`;
  const testUri = (host, ports) => `stellma:test?h=${host}&p=${ports.join(',')}`;
  // .bat só de ping ou só de traceroute (ferramentas Ping e Traceroute)
  const simpleBat = (only, host) => `@echo off\r\ntitle Stellma - ${only === 'trace' ? 'rota' : 'ping'} de ${host}\r\n` +
    (only === 'trace' ? `tracert -d -h 30 ${host}` : `ping -n 4 ${host}`) + `\r\npause\r\n`;

  // Comandos prontos para copiar, por sistema
  function commands(platform, host, ports, only) {
    const win = platform === 'win32';
    if (only === 'trace') return [win ? `tracert -d ${host}` : `traceroute -n ${host}`];
    const ping = win ? `ping -n 4 ${host}` : `ping -c 4 ${host}`;
    const tcp = ports.map((p) => (win ? `Test-NetConnection ${host} -Port ${p}` : `nc -vz -w 3 ${host} ${p}`));
    return only === 'ping' ? [ping] : only === 'ports' ? tcp : [ping, ...tcp];
  }

  // Portas web: o navegador consegue saber se responde (qualquer resposta = aberta)
  async function probeWeb(host, port) {
    const scheme = WEB_PORTS[port]; const t0 = performance.now();
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 5000);
    try { await fetch(`${scheme}://${host}${[80, 443].includes(port) ? '' : ':' + port}/`, { mode: 'no-cors', cache: 'no-store', signal: ctl.signal }); return { open: true, ms: Math.round(performance.now() - t0) }; }
    catch { return { open: false }; } finally { clearTimeout(timer); }
  }

  async function run(s, box, opts = {}) {
    const api = window.stellma; const platform = api.platform;
    const host = String(s.host || '').replace(/^\[|\]$/g, '');
    if (!HOST_RE.test(host)) { box.textContent = 'Este endereço não pode ser testado aqui.'; return; }
    const only = opts.only || '';
    const ports = only === 'ping' || only === 'trace' ? [] : portsOf(s);
    box.innerHTML = '';
    const title = document.createElement('strong'); title.textContent = `${only === 'trace' ? 'Rota até' : only === 'ping' ? 'Ping de' : 'Teste de'} ${s.name && s.name !== host ? s.name + ' (' + host + ')' : host}`; box.appendChild(title);
    const list = document.createElement('div'); list.className = 'check-list'; box.appendChild(list);
    const line = (label, text, cls = '') => { const d = document.createElement('div'); d.className = 'check-row ' + cls; const a = document.createElement('span'); a.textContent = label; const b = document.createElement('b'); b.textContent = text; d.append(a, b); list.appendChild(d); return b; };

    const mobile = platform === 'ios' || platform === 'android';
    const native = !only || only === 'ports' ? platform === 'win32' && api.mode === 'web' && api.winDirect && api.winDirect.canTest && api.winDirect.canTest() : false;
    const webResults = [];
    if (native) {
      const a = document.createElement('a'); a.href = testUri(host, ports); a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      line((only === 'ports' ? 'Portas ' : 'Ping e portas ') + ports.join(', '), 'abrindo o teste numa janela do PowerShell…');
    } else {
      if (only === 'trace') line('Rota (traceroute)', mobile ? 'o celular não faz traceroute pelo navegador' : 'use o botão abaixo (o navegador não faz traceroute)');
      else if (only !== 'ports') line('Ping', mobile ? 'o celular não faz ping pelo navegador' : 'use o botão abaixo (o navegador não faz ping)');
      // Do site seguro (https) o navegador bloqueia http://: só testa as portas https
      const secure = typeof location !== 'undefined' && location.protocol === 'https:';
      for (const p of ports) {
        const web = WEB_PORTS[p] && !(secure && WEB_PORTS[p] === 'http') && api.canFetch !== false;
        const nm = serviceName(s, p); const b = line(`Porta ${p}${nm ? ' · ' + nm : ''}`, web ? 'testando…' : 'o navegador não testa esta porta');
        if (web) webResults.push(probeWeb(host, p).then((r) => { b.textContent = r.open ? `responde (${r.ms} ms)` : 'não respondeu'; b.parentNode.classList.add(r.open ? 'ok' : 'bad'); return r.open; }));
      }
    }
    if (webResults.length && s.id && root.stellmaStatus) Promise.all(webResults).then((rs) => root.stellmaStatus.record(s, rs.every(Boolean) ? 'online' : rs.some(Boolean) ? 'alert' : 'unknown', rs.every(Boolean) ? 'Servidor respondeu' : rs.some(Boolean) ? 'Alguma porta não respondeu' : ''));
    const acts = document.createElement('div'); acts.className = 'actions'; acts.style.marginTop = '8px';
    const add = (t, fn, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.className = cls; b.onclick = fn; acts.appendChild(b); return b; };
    if (platform === 'win32' && api.canDownload !== false && !native) {
      if (only === 'ping' || only === 'trace') add(only === 'trace' ? 'Traçar rota (.bat)' : 'Pingar (.bat)', () => { api.download(`${only === 'trace' ? 'rota' : 'ping'}-${host}.bat`, simpleBat(only, host), 'application/x-bat'); }, 'primary');
      else add(only === 'ports' ? 'Testar portas (.bat)' : 'Testar ping e portas (.bat)', () => { api.download(`teste-${host}.bat`, batFile(host, ports), 'application/x-bat'); }, 'primary');
    }
    const cmds = commands(platform, host, ports, only).join('\n');
    add('Copiar comandos', () => (api.copy ? api.copy(cmds) : navigator.clipboard.writeText(cmds)));
    // No servidor cadastrado: as outras ferramentas com o mesmo IP, e o histórico dele
    if (s.id && !opts.tool) {
      if (only !== 'trace') add('Rota (traceroute)', () => run(s, box, { only: 'trace' }));
      if (only) add('Testar tudo', () => run(s, box));
      if (root.stellmaStatus) add('Histórico', () => root.stellmaStatus.history(s, box));
    }
    box.appendChild(acts);
    const hint = document.createElement('p'); hint.className = 'hint';
    hint.textContent = native ? 'A janela mostra o ping de verdade e cada porta em verde (aberta) ou vermelho (fechada ou bloqueada).'
      : only === 'trace' ? (platform === 'win32' ? 'O .bat mostra cada salto da rota até o destino.' : 'Cole o comando no Terminal para ver cada salto da rota.')
      : only === 'ping' ? (platform === 'win32' ? 'O .bat faz o ping de verdade (ICMP).' : mobile ? 'Para o ping de verdade, use o comando num computador.' : 'Cole o comando no Terminal para o ping de verdade (ICMP).')
      : platform === 'win32' ? 'O .bat faz o ping de verdade e testa cada porta. Com o "Conectar direto" ativado, o Testar abre o resultado direto, sem baixar nada.'
      : 'O navegador só consegue testar portas web (443, 8443 e, fora do site seguro, 80 e 8080). Para ping e as outras portas, cole os comandos no Terminal.';
    box.appendChild(hint);
    return { ports, native };
  }

  const api = { portsOf, parsePorts, services, serviceName, testScript, batFile, simpleBat, testUri, commands, run, HOST_RE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StellmaCheck = api;
})(typeof window !== 'undefined' ? window : globalThis);
