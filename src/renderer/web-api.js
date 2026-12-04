// Camada "web": implementa a mesma API do app desktop usando só o que o navegador permite.
// Se o app desktop (Electron) estiver presente, window.stellma já existe e esta camada não faz nada.
(function () {
  if (window.stellma) return; // app desktop: a API nativa já foi exposta pelo preload

  const ua = navigator.userAgent;
  const plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  // iPadOS se apresenta como Mac, então conta toque para distinguir
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(plat) && navigator.maxTouchPoints > 1);
  const platform = isIOS ? 'ios' : /Android/.test(ua) ? 'android'
    : /win/i.test(plat) || /Windows/.test(ua) ? 'win32' : /mac/i.test(plat) || /Mac OS X/.test(ua) ? 'darwin' : /linux/i.test(plat) ? 'linux' : 'other';
  const platformName = { ios: /iPad/.test(ua) || navigator.maxTouchPoints > 1 && !/iPhone/.test(ua) ? 'iPad' : 'iPhone', android: 'Android', win32: 'Windows', darwin: 'macOS', linux: 'Linux', other: 'Outro' }[platform];
  // Dentro de um link publicado (página em moldura) o navegador bloqueia downloads e acesso a outros sites
  let embedded = false; try { embedded = window.self !== window.top; } catch { embedded = true; }
  const mobile = platform === 'ios' || platform === 'android';

  // Esquema rdp:// do "Windows App" (iPhone, iPad, Mac, Android)
  // Esquema rdp:// "legacy" da Microsoft (Mac/iOS/Android).
  // style 'A': dois-pontos codificados (%3A) -> URL válida para o Safari, o app decodifica.
  // style 'B': sem barras (rdp:full%20address=...) -> também válida.
  // style 'C': exatamente como no exemplo da Microsoft (o Safari pode recusar).
  function rdpUri({ host, port, user }, style = 'A', userMode = 'split', extras = []) {
    const enc = (v) => String(v).replace(/%/g, '%25').replace(/ /g, '%20').replace(/&/g, '%26').replace(/#/g, '%23').replace(/\\/g, '%5C').replace(/@/g, '%40');
    const kv = [['full address', 's', host + ':' + (port || 3389)]];
    let u = user || '', dom = '';
    if (u.includes('\\')) [dom, u] = u.split('\\');
    if (userMode !== 'none' && u) {
      if (userMode === 'raw') kv.push(['username', 's', user]);
      else { kv.push(['username', 's', u]); if (dom) kv.push(['domain', 's', dom]); }
    }
    kv.push(...extras);
    const sep = style === 'A' ? '%3A' : ':';
    const body = kv.map(([k, t, v]) => `${k.replace(/ /g, '%20')}=${t}${sep}${style === 'A' ? enc(v).replace(/:/g, '%3A') : enc(v)}`).join('&');
    return (style === 'B' ? 'rdp:' : 'rdp://') + body;
  }
  const HOST_RE = /^[A-Za-z0-9._:\-\[\]]{1,253}$/;
  const USER_RE = /^[A-Za-z0-9._\-\\@]{0,128}$/;
  const ok = (x = {}) => ({ ok: true, ...x });
  const fail = (error) => ({ ok: false, error });

  // iPhone: se o Windows App não estiver instalado, o link rdp:// não sai da página; aí abre a App Store nele.
  const APP_STORE_WINDOWS_APP = 'itms-apps://apps.apple.com/app/id714464092';
  function storeFallback(ms = 2500) {
    let left = false;
    const leave = () => { left = true; };
    const vis = () => { if (document.hidden) left = true; };
    window.addEventListener('pagehide', leave, { once: true }); window.addEventListener('blur', leave, { once: true });
    document.addEventListener('visibilitychange', vis);
    setTimeout(() => {
      window.removeEventListener('pagehide', leave); window.removeEventListener('blur', leave); document.removeEventListener('visibilitychange', vis);
      if (!left && !document.hidden) openUri(APP_STORE_WINDOWS_APP);
    }, ms);
  }
  // Atalho "StellMa Conectar" (app Atalhos): Receber texto › Definir Nome (.rdp) › Abrir Arquivo no Windows App
  const IOS_SHORTCUT = { name: 'StellMa Conectar', install: (window.STELLMA_CONFIG && window.STELLMA_CONFIG.shortcutUrl) || '' }; // install = link do iCloud do atalho (preenchido quando existir)
  const SHORTCUT_KEY = 'stellma.shortcut';
  function shortcutReady() { try { return localStorage.getItem(SHORTCUT_KEY) === 'ready'; } catch { return false; } }
  function setShortcutReady(on) { try { on ? localStorage.setItem(SHORTCUT_KEY, 'ready') : localStorage.removeItem(SHORTCUT_KEY); } catch {} }
  function shortcutRunUrl(text) { return `shortcuts://run-shortcut?name=${encodeURIComponent(IOS_SHORTCUT.name)}&input=text&text=${encodeURIComponent(text)}`; }
  // Servidores já entregues ao Windows App neste aparelho (chave = conteúdo do .rdp, então mudar opção pede salvar de novo)
  const SAVED = 'stellma.savedInApp';
  function savedKey(text) { let h = 5381; for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0; return h.toString(36); }
  function savedInApp() { try { return JSON.parse(localStorage.getItem(SAVED) || '[]'); } catch { return []; } }
  function markSaved(k) { try { const l = savedInApp().filter((x) => x !== k); l.push(k); localStorage.setItem(SAVED, JSON.stringify(l.slice(-500))); } catch {} }
  function download(name, text, type = 'application/octet-stream') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function openUri(uri) {
    // Um link com esquema do sistema (ms-settings:, vnc:, ssh:, x-apple...) pede ao SO para abrir o app nativo
    // Dentro de uma moldura (link publicado), abre fora dela: o iPhone bloqueia apps abertos de dentro da moldura.
    const a = document.createElement('a'); a.href = uri; a.rel = 'noopener';
    if (embedded) a.target = '_blank';
    document.body.appendChild(a); a.click(); a.remove();
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
      const r = document.execCommand('copy'); t.remove(); return r; }
  }

  // Ferramentas do sistema que um navegador consegue abrir por link (o SO pergunta antes de abrir)
  const TOOLS = {
    win32: {
      settings: 'ms-settings:', network: 'ms-settings:network', remotedesktop: 'ms-settings:remotedesktop',
      windowsupdate: 'ms-settings:windowsupdate', display: 'ms-settings:display', printers: 'ms-settings:printers',
      apps: 'ms-settings:appsfeatures', about: 'ms-settings:about', bluetooth: 'ms-settings:bluetooth',
      sound: 'ms-settings:sound', storage: 'ms-settings:storagesense', defender: 'windowsdefender:',
      wifi: 'ms-availablenetworks:', snip: 'ms-screenclip:',
    },
    darwin: {
      settings: 'x-apple.systempreferences:', network: 'x-apple.systempreferences:com.apple.Network-Settings.extension',
      sharing: 'x-apple.systempreferences:com.apple.Sharing-Settings.extension',
      security: 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension',
      softwareupdate: 'x-apple.systempreferences:com.apple.Software-Update-Settings.extension',
      display: 'x-apple.systempreferences:com.apple.Displays-Settings.extension',
      printers: 'x-apple.systempreferences:com.apple.Print-Scanner-Settings.extension',
      bluetooth: 'x-apple.systempreferences:com.apple.BluetoothSettings',
      screensharing: 'vnc://localhost',
    },
  };

  const LS = 'stellma.connections';
  // Windows: Conectar direto no mstsc depois da ativação única neste PC (ver windows-direct.js)
  const WD = 'stellma.winDirect';
  // Mac: atalho "Stellma Conectar Mac" (app Atalhos). Salva o PC no Windows App com usuário e senha (a senha vai
  // pela área de transferência só na 1ª vez e fica no Keychain do Windows App), abre o PC salvo e dá OK no aviso.
  const MD = 'stellma.macDirect';
  const MAC_SHORTCUT = { name: 'Stellma Conectar Mac', install: (window.STELLMA_CONFIG && window.STELLMA_CONFIG.macShortcutUrl) || '' };
  function macUuid(id) { // UUID fixo por servidor do StellMa (o Windows App identifica o PC salvo por ele)
    let h = ''; for (let k = 0; k < 4; k++) { let x = 2166136261 ^ k; for (const ch of 'stellma:' + id) { x ^= ch.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; } h += x.toString(16).padStart(8, '0'); }
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`.toUpperCase();
  }
  const macDirect = {
    available: platform === 'darwin' && !embedded,
    name: MAC_SHORTCUT.name, install: MAC_SHORTCUT.install,
    ready: () => { try { return platform === 'darwin' && !embedded && localStorage.getItem(MD) === 'ready'; } catch { return false; } },
    set: (on) => { try { on ? localStorage.setItem(MD, 'ready') : localStorage.removeItem(MD); } catch {} },
    // servidores cuja senha já foi entregue ao Windows App (chave muda se trocar host, usuário ou senha)
    savedKey: (s, secretTag) => savedKey(['mac', s.id, s.host, s.port || '', s.user || '', secretTag || ''].join('|')),
    isSaved: (k) => { try { return JSON.parse(localStorage.getItem(MD + '.saved') || '[]').includes(k); } catch { return false; } },
    markSaved: (k) => { try { const l = JSON.parse(localStorage.getItem(MD + '.saved') || '[]').filter((x) => x !== k); l.push(k); localStorage.setItem(MD + '.saved', JSON.stringify(l.slice(-500))); } catch {} },
    payload: (o) => JSON.stringify({ v: 1, id: macUuid(o.id || o.host), label: String(o.name || o.host).slice(0, 80), host: o.host, port: o.port ? String(o.port) : '', user: o.user || '', pw: !!o.pw, ok: o.notice !== false }),
    runUrl: (text) => `shortcuts://run-shortcut?name=${encodeURIComponent(MAC_SHORTCUT.name)}&input=text&text=${encodeURIComponent(text)}`,
  };
  const winDirect = {
    available: platform === 'win32' && !embedded,
    // '2' = ativação com chave (senha entra direto); '1' = ativação antiga, sem senha (pede para ativar de novo)
    // '3' = atual (senha + Testar); '2' = senha sem Testar; '1' = sem senha. As antigas pedem para ativar de novo.
    // 'p' = arquivo de ativação baixado, esperando o usuário abrir (vira '3' quando ele confirma no Conectar)
    enabled: () => { try { return platform === 'win32' && !embedded && ['1', '2', '3'].includes(localStorage.getItem(WD)); } catch { return false; } },
    ready: () => { try { return platform === 'win32' && !embedded && localStorage.getItem(WD) === '3'; } catch { return false; } },
    pending: () => { try { return platform === 'win32' && !embedded && localStorage.getItem(WD) === 'p'; } catch { return false; } },
    needsUpdate: () => { try { return platform === 'win32' && !embedded && ['1', '2'].includes(localStorage.getItem(WD)); } catch { return false; } },
    canTest: () => { try { return platform === 'win32' && !embedded && localStorage.getItem(WD) === '3'; } catch { return false; } },
    key: () => { try { return ['2', '3', 'p'].includes(localStorage.getItem(WD)) ? localStorage.getItem(WD + '.key') : null; } catch { return null; } },
    enable: () => {
      const key = window.StellmaWinDirect.newKey();
      download('ativar-stellma.cmd', window.StellmaWinDirect.setupCmd(key), 'application/x-bat');
      try { localStorage.setItem(WD + '.key', key); localStorage.setItem(WD, 'p'); } catch {}
    },
    // 'rdp' = neste PC o usuário preferiu baixar o .rdp (ex.: PC da empresa que bloqueia scripts)
    useFile: () => { try { return localStorage.getItem(WD) === 'rdp'; } catch { return false; } },
    setUseFile: () => { try { localStorage.setItem(WD, 'rdp'); localStorage.removeItem(WD + '.key'); } catch {} },
    confirm: () => { try { if (localStorage.getItem(WD) === 'p') localStorage.setItem(WD, '3'); } catch {} },
    disable: (quiet) => { if (!quiet) download('desativar-stellma.cmd', window.StellmaWinDirect.removeCmd(), 'application/x-bat'); try { localStorage.removeItem(WD); localStorage.removeItem(WD + '.key'); } catch {} },
  };
  window.stellma = {
    mode: 'web', platform, embedded, mobile, canDownload: !embedded, canFetch: !embedded, copy, download, rdpUri, markSaved, openUri, appStoreUrl: APP_STORE_WINDOWS_APP, shortcut: { name: IOS_SHORTCUT.name, install: IOS_SHORTCUT.install, ready: shortcutReady, set: setShortcutReady },

    info: async () => ok({
      platform, platformName, release: '', arch: navigator.userAgentData?.platform ? '' : '',
      hostname: location.hostname || 'arquivo local',
      cpus: navigator.hardwareConcurrency ? `${navigator.hardwareConcurrency} núcleos` : '',
      memory: navigator.deviceMemory ? `~${navigator.deviceMemory} GB (estimado pelo navegador)` : '',
      screen: `${screen.width}×${screen.height} @${devicePixelRatio}x`,
      language: navigator.language, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      online: navigator.onLine ? 'Online' : 'Offline',
      connection: navigator.connection ? `${navigator.connection.effectiveType || ''} ${navigator.connection.downlink ? '· ' + navigator.connection.downlink + ' Mbps' : ''}` : '',
      browser: (navigator.userAgentData?.brands || []).filter((b) => !/Not/.test(b.brand)).map((b) => `${b.brand} ${b.version}`).join(', ') || ua.split(' ').slice(-1)[0],
      tools: Object.keys(TOOLS[platform] || {}),
    }),

    // RDP: gera um arquivo .rdp. Windows abre no mstsc; Mac abre no "Windows App".
    openRdp: async (opts) => {
      const { host, port, user, name } = opts;
      if (!HOST_RE.test(host || '')) return fail('Host inválido');
      if (!USER_RE.test(user || '')) return fail('Usuário inválido');
      if (opts.gateway && !HOST_RE.test(opts.gateway)) return fail('Gateway inválido');
      if (!opts.resolution) opts = { ...opts, resolution: opts.fullscreen === false ? 'fit' : 'full' }; // formato antigo
      const fileText = window.StellmaRdp.buildRdpFile(platform === 'win32' ? { ...opts, promptCredentials: false } : opts);
      const file = `${(name || host).replace(/[^A-Za-z0-9._-]+/g, '_')}.rdp`;
      if (mobile || (embedded && platform !== 'win32')) {
        const uri = rdpUri({ host, port, user }, 'A', 'split', window.StellmaRdp.uriExtras(opts));
        // iPhone/iPad: o servidor é salvo no Windows App por um arquivo .rdp (PC salvo abre na horizontal).
        // Na primeira vez (ou se as opções mudarem) o próprio Conectar baixa o arquivo; depois só lembra de abrir pelo app.
        if (platform === 'ios' && !embedded && !opts.viaLink) {
          const key = savedKey(fileText);
          const pc = (name || host);
          const base = { uri, rdpFile: { name: file, text: fileText }, pcName: pc, address: host + (port ? ':' + port : '') };
          // Atalho do iPhone: recebe o .rdp e abre direto no Windows App (sem escolher app, sem app Arquivos)
          if (!opts.noShortcut && shortcutReady()) {
            openUri(shortcutRunUrl(window.StellmaRdp.buildRdpMobile(opts)));
            return ok({ ...base, viaShortcut: true, hint: `Abrindo "${pc}" no Windows App…` });
          }
          if (!opts.noShortcut && IOS_SHORTCUT.install) {
            openUri(IOS_SHORTCUT.install); setShortcutReady(true);
            return ok({ ...base, shortcutInstall: true, hint: 'Primeira vez neste iPhone: confirme "Adicionar Atalho" e depois volte aqui e toque em Conectar de novo.' });
          }
          if (!opts.resave && savedInApp().includes(key)) {
            return ok({ savedInApp: true, uri, rdpFile: { name: file, text: fileText }, pcName: pc, address: host + (port ? ':' + port : ''),
              hint: `"${pc}" já está salvo no Windows App. Abra o Windows App e toque nele (abre na horizontal).` });
          }
          download(file, fileText);
          return ok({ fileMode: true, key, uri, rdpFile: { name: file, text: fileText }, pcName: pc, address: host + (port ? ':' + port : ''),
            hint: 'Toque em "Baixar" no aviso do Safari. Depois abra o app Arquivos › Transferências e toque no arquivo: ele abre no Windows App.' });
        }
        openUri(uri);
        if (platform === 'ios' && !embedded) storeFallback();
        const variants = [];
        return ok({ uri, variants, copyHost: host + (port ? ':' + port : ''), rdpFile: { name: file, text: fileText }, uriLabel: 'Abrir no Windows App', hint: 'Se o app não abrir, toque no botão abaixo ou copie o endereço.' });
      }
      if (embedded) { await copy(`mstsc /v:${host}${port ? ':' + port : ''}`); return ok({ hint: 'Comando copiado: cole em Executar (Win+R) ou no cmd para conectar.' }); }
      if (platform === 'win32' && winDirect.enabled()) {
        // Ativado neste PC: abre o mstsc direto pelo link stellma: (o navegador só pergunta "Abrir?")
        const key = winDirect.key();
        const secret = opts.password && key ? await window.StellmaWinDirect.sealPassword(key, opts.password, host + (port ? ':' + port : '')) : '';
        openUri(window.StellmaWinDirect.uri(fileText, secret));
        return ok({ direct: true, withPassword: !!secret, hint: `${secret ? 'Entrando' : 'Abrindo a Área de Trabalho Remota'} → ${name || host}${secret ? ' com a senha salva' : ''}. Se o navegador perguntar, marque "Sempre permitir" e clique em Abrir.`,
          file: { name: file, text: fileText, type: 'application/x-rdp', label: 'Não abriu? Baixar .rdp' } });
      }
      if (platform === 'darwin' && !opts.noShortcut) {
        // Mac com o atalho: abre o PC salvo no Windows App já com usuário e senha (o navegador só pergunta "Abrir Atalhos?")
        if (macDirect.ready()) {
          openUri(macDirect.runUrl(macDirect.payload({ ...opts, pw: !!opts.macPassword })));
          return ok({ direct: true, viaMacShortcut: true, file: { name: file, text: fileText, type: 'application/x-rdp', label: 'Não abriu? Baixar .rdp' }, hint: `Entrando em ${name || host}…${opts.macPassword ? ' (1ª vez: o Windows App guarda a senha)' : ''} Se o navegador perguntar, marque "Sempre permitir" e clique em Abrir.` });
        }
        if (macDirect.install) {
          openUri(macDirect.install); macDirect.set(true);
          return ok({ macShortcutInstall: true, hint: 'Primeira vez neste Mac: clique em "Adicionar Atalho" e depois em Conectar de novo.' });
        }
      }
      download(file, fileText, 'application/x-rdp');
      if (platform === 'darwin') {
        // Mac: o .rdp baixado abre no Windows App com todas as opções. O link rdp:// fica como segunda opção.
        const uri = rdpUri({ host, port, user }, 'A', 'split', window.StellmaRdp.uriExtras(opts));
        return ok({ uri, uriLabel: 'Abrir pelo link no Windows App', copyHost: host + (port ? ':' + port : ''),
          hint: `Baixado ${file}. Clique no arquivo baixado (Safari: ícone de downloads; Chrome: barra de downloads) e ele abre no Windows App. Não tem o app? Instale grátis pela App Store: "Windows App".` });
      }
      return ok({ hint: platform === 'darwin'
        ? `Baixado ${file}. Abra o arquivo: ele abre no "Windows App" (instale pela App Store se ainda não tiver).`
        : `Baixado ${file}. Clique no arquivo baixado para conectar. Na primeira vez marque "Lembrar-me" na janela de senha do Windows: nas próximas, entra direto.` });
    },

    openSsh: async ({ host, port, user }) => {
      if (!HOST_RE.test(host || '') || !USER_RE.test(user || '')) return fail('Host ou usuário inválido');
      const target = user ? `${user}@${host}` : host;
      const cmd = `ssh ${port ? '-p ' + port + ' ' : ''}${target}`;
      await copy(cmd);
      if (platform === 'darwin' || mobile) { const uri = `ssh://${target}${port ? ':' + port : ''}`; openUri(uri); return ok({ uri, uriLabel: 'Abrir no app de SSH', hint: mobile ? 'Abrindo no app de SSH (ex.: Termius). Comando também copiado.' : 'Abrindo no Terminal (comando também copiado).' }); }
      if (platform === 'win32' && !embedded) {
        // Windows 10/11 já trazem o cliente ssh: um .bat abre o Prompt de Comando já conectando
        const bat = `@echo off\r\nREM Gerado pelo Stellma: SSH ${target}\r\ntitle SSH ${target}\r\n${cmd}\r\npause\r\n`;
        return ok({ hint: `Comando copiado: ${cmd}. Cole no PowerShell/Terminal, ou baixe o .bat e dê dois cliques.`,
          file: { name: `ssh-${target.replace(/[^A-Za-z0-9._-]+/g, '_')}.bat`, text: bat, type: 'application/x-bat', label: 'Abrir no Prompt (.bat)' } });
      }
      return ok({ hint: `Comando copiado: ${cmd}. Cole no PowerShell/Terminal.` });
    },

    openVnc: async ({ host, port, user }) => {
      if (!HOST_RE.test(host || '')) return fail('Host inválido');
      // Mac: o Compartilhamento de Tela já vem com o usuário preenchido (sem o domínio)
      const vu = platform === 'darwin' && user && USER_RE.test(user) ? encodeURIComponent(user.replace(/^.*\\/, '')) + '@' : '';
      const uri = `vnc://${vu}${host}${port ? ':' + port : ''}`; openUri(uri);
      return ok({ uri, uriLabel: 'Abrir no app de VNC', hint: platform === 'darwin' ? 'Abrindo Compartilhamento de Tela.' : 'Abrindo o app de VNC instalado (ex.: RealVNC Viewer).' });
    },

    openTool: async (id) => {
      const uri = (TOOLS[platform] || {})[id];
      if (!uri) return fail('Não disponível neste sistema');
      openUri(uri); return ok();
    },

    // Rede pelo navegador
    publicIp: async () => {
      const r = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' });
      return ok({ ip: (await r.json()).ip });
    },
    dns: async (host, type = 'A') => {
      if (!HOST_RE.test(host || '')) return fail('Host inválido');
      const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { headers: { accept: 'application/dns-json' } });
      const j = await r.json();
      return ok({ answers: (j.Answer || []).map((a) => `${a.name}  ${a.TTL}s  ${a.data}`) });
    },
    httpPing: async (host, n = 4) => {
      if (!HOST_RE.test(host || '')) return fail('Host inválido');
      const url = /^https?:/.test(host) ? host : `https://${host}`;
      const times = [];
      for (let i = 0; i < n; i++) {
        const t0 = performance.now();
        try { await fetch(url + (url.includes('?') ? '&' : '?') + '_=' + Date.now(), { mode: 'no-cors', cache: 'no-store' }); times.push(Math.round(performance.now() - t0)); }
        catch { times.push(null); }
      }
      return ok({ times });
    },

    winDirect, macDirect,
    listConnections: async () => { try { return ok({ list: JSON.parse(localStorage.getItem(LS) || '[]') }); } catch { return ok({ list: [] }); } },
    saveConnections: async (list) => { try { localStorage.setItem(LS, JSON.stringify(list)); } catch {} return ok(); },
  };
})();
