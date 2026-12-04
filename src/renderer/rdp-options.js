// Opções de conexão RDP compartilhadas entre a versão web e o app desktop.
(function (root) {
  const RESOLUTIONS = [
    ['fit', 'Ajustar à janela (Fit)'],
    ['full', 'Tela cheia'],
    ['1920x1080', '1920 × 1080'],
    ['1600x900', '1600 × 900'],
    ['1366x768', '1366 × 768'],
    ['1280x720', '1280 × 720'],
    ['1024x768', '1024 × 768'],
  ];
  const DEFAULTS = { resolution: 'fit', multimon: false, clipboard: true, audio: 'local', printers: false, drives: false, admin: false, gateway: '', reconnect: true };

  // Linhas de um arquivo .rdp (Windows: mstsc; Mac: Windows App)
  function buildRdpFile(o) {
    o = { ...DEFAULTS, ...o };
    const L = [`full address:s:${o.host}${o.port ? ':' + o.port : ''}`];
    if (o.resolution === 'full') L.push('screen mode id:i:2');
    else if (/^\d{3,5}x\d{3,5}$/.test(o.resolution || '')) {
      const [w, h] = o.resolution.split('x');
      L.push('screen mode id:i:1', `desktopwidth:i:${w}`, `desktopheight:i:${h}`, 'smart sizing:i:0');
    } else L.push('screen mode id:i:1', 'smart sizing:i:1', 'dynamic resolution:i:1');
    L.push(`use multimon:i:${o.multimon ? 1 : 0}`);
    L.push(`redirectclipboard:i:${o.clipboard ? 1 : 0}`);
    L.push(`audiomode:i:${{ local: 0, remote: 1, off: 2 }[o.audio] ?? 0}`);
    L.push(`redirectprinters:i:${o.printers ? 1 : 0}`);
    L.push(`drivestoredirect:s:${o.drives ? '*' : ''}`);
    if (o.admin) L.push('administrative session:i:1');
    if (o.gateway) L.push(`gatewayhostname:s:${o.gateway}`, 'gatewayusagemethod:i:1', 'gatewayprofileusagemethod:i:1');
    L.push(`autoreconnection enabled:i:${o.reconnect ? 1 : 0}`);
    // Sem 'prompt for credentials': o app usa a credencial que já guardou e só pede se ela falhar.
    // Windows (promptCredentials false): grava 0 explicitamente para o mstsc usar a senha do Gerenciador de Credenciais.
    if (o.promptCredentials === false) L.push('prompt for credentials:i:0');
    L.push('authentication level:i:2', 'session bpp:i:32');
    if (o.user) L.push(`username:s:${o.user}`);
    return L.join('\r\n') + '\r\n';
  }

  // Atributos extras aceitos pelo link rdp:// no iPhone/iPad (só os documentados para iOS)
  function uriExtras(o) {
    o = { ...DEFAULTS, ...o };
    const kv = [];
    if (o.audio && o.audio !== 'local') kv.push(['audiomode', 'i', { remote: 1, off: 2 }[o.audio]]);
    if (o.gateway) kv.push(['gatewayhostname', 's', o.gateway], ['gatewayusagemethod', 'i', 1]);
    return kv;
  }

  // iPhone/iPad: arquivo enxuto, igual a um PC criado à mão no Windows App (sem ajustes de tela,
  // que fazem o app abrir em pé). Só endereço, usuário e o que o iOS usa (som e gateway).
  function buildRdpMobile(o) {
    o = { ...DEFAULTS, ...o };
    const L = [`full address:s:${o.host}${o.port ? ':' + o.port : ''}`];
    if (o.user) L.push(`username:s:${o.user}`);
    // Tela fixa em paisagem: sem redimensionar pela orientação do aparelho (servidores Windows 10+/2016+
    // aceitam redimensionar e por isso a sessão seguia o celular em pé)
    const [w, h] = /^\d{3,5}x\d{3,5}$/.test(o.resolution || '') ? o.resolution.split('x').map(Number) : [1920, 1080];
    L.push('dynamic resolution:i:0', 'smart sizing:i:1', `desktopwidth:i:${Math.max(w, h)}`, `desktopheight:i:${Math.min(w, h)}`);
    if (o.audio && o.audio !== 'local') L.push(`audiomode:i:${{ remote: 1, off: 2 }[o.audio]}`);
    if (o.gateway) L.push(`gatewayhostname:s:${o.gateway}`, 'gatewayusagemethod:i:1');
    return L.join('\r\n') + '\r\n';
  }

  const api = { RESOLUTIONS, DEFAULTS, buildRdpFile, buildRdpMobile, uriExtras };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StellmaRdp = api;
})(typeof window !== 'undefined' ? window : globalThis);
