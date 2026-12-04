// Windows: Conectar abre o mstsc direto, sem baixar arquivo.
// O Windows não tem link nativo para o mstsc (rdp:// só existe no iPhone, Mac e Android). Por isso o Stellma
// registra UMA VEZ, só para o usuário (sem administrador, sem instalar app), o link "stellma:" que:
//   1. recebe as configurações do .rdp no próprio link (stellma:rdp?d=<base64url>),
//   2. aceita só as configurações de conexão conhecidas (lista abaixo) e um endereço válido,
//   3. grava o .rdp em %LOCALAPPDATA%\StellMa\rdp e abre o mstsc com ele.
// A senha nunca vai no link: o mstsc usa a do "Lembrar-me" do Windows.
(function (root) {
  const ALLOWED = ['full address', 'screen mode id', 'desktopwidth', 'desktopheight', 'smart sizing', 'dynamic resolution',
    'use multimon', 'redirectclipboard', 'audiomode', 'redirectprinters', 'drivestoredirect', 'administrative session',
    'gatewayhostname', 'gatewayusagemethod', 'gatewayprofileusagemethod', 'autoreconnection enabled',
    'prompt for credentials', 'authentication level', 'session bpp', 'username'];

  // Script que o link stellma: chama (recebe o link como parâmetro, nunca como código)
  const OPEN_PS1 = [
    'param([string]$Uri)',
    "$ErrorActionPreference = 'Stop'",
    "if ($Uri -notmatch '^stellma:(//)?rdp/?\\?d=([A-Za-z0-9_-]{4,12000})$') { exit 1 }",
    "$b = $Matches[2].Replace('-', '+').Replace('_', '/')",
    "while ($b.Length % 4) { $b += '=' }",
    '$text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b))',
    '$allowed = @(' + ALLOWED.map((k) => `'${k}'`).join(',') + ')',
    '$out = New-Object System.Collections.Generic.List[string]',
    '$addr = $null',
    'foreach ($line in ($text -split "`r?`n")) {',
    "  if ($line -notmatch '^([a-z ]+):([is]):([^\\x00-\\x1f]{0,260})$') { continue }",
    '  $k = $Matches[1]; $t = $Matches[2]; $v = $Matches[3]',
    '  if ($allowed -notcontains $k) { continue }',
    "  if ($t -eq 'i' -and $v -notmatch '^\\d{1,5}$') { continue }",
    "  if ($k -eq 'full address') { if ($v -notmatch '^[A-Za-z0-9._:\\-\\[\\]]{1,253}$') { exit 1 }; $addr = $v }",
    "  if ($k -eq 'gatewayhostname' -and $v -notmatch '^[A-Za-z0-9._:\\-\\[\\]]{0,253}$') { continue }",
    "  if ($k -eq 'username' -and $v -notmatch '^[A-Za-z0-9._\\-\\\\@]{0,128}$') { continue }",
    "  if ($k -eq 'drivestoredirect' -and $v -notin @('', '*')) { continue }",
    '  $out.Add("${k}:${t}:${v}")',
    '}',
    'if (-not $addr) { exit 1 }',
    "$dir = Join-Path $env:LOCALAPPDATA 'StellMa\\rdp'",
    'New-Item -ItemType Directory -Force -Path $dir | Out-Null',
    "$file = Join-Path $dir (($addr -replace '[^A-Za-z0-9.-]', '_') + '.rdp')",
    '[IO.File]::WriteAllText($file, (($out -join "`r`n") + "`r`n"), [Text.Encoding]::Unicode)',
    'Start-Process -FilePath "$env:WINDIR\\System32\\mstsc.exe" -ArgumentList (\'"\' + $file + \'"\')',
  ].join('\r\n');

  // Script de ativação (roda uma vez): grava o script acima e registra o link stellma: só para este usuário
  const SETUP_PS1 = [
    "$ErrorActionPreference = 'Stop'",
    "$d = Join-Path $env:LOCALAPPDATA 'StellMa'",
    'New-Item -ItemType Directory -Force -Path $d | Out-Null',
    "$ps1 = Join-Path $d 'abrir-rdp.ps1'",
    "[IO.File]::WriteAllText($ps1, [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('__OPEN__')), (New-Object Text.UTF8Encoding $false))",
    "$k = 'HKCU:\\Software\\Classes\\stellma'",
    'New-Item -Path "$k\\shell\\open\\command" -Force | Out-Null',
    "Set-Item -Path $k -Value 'URL:StellMa'",
    "New-ItemProperty -Path $k -Name 'URL Protocol' -Value '' -Force | Out-Null",
    "$ps = Join-Path $env:WINDIR 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'",
    "Set-Item -Path \"$k\\shell\\open\\command\" -Value ('\"' + $ps + '\" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"' + $ps1 + '\" \"%1\"')",
    "Write-Host ''",
    "Write-Host 'Pronto! O StellMa agora abre a Area de Trabalho Remota direto neste PC.' -ForegroundColor Green",
    "Write-Host 'Volte ao navegador e clique em Conectar. Na primeira vez o navegador pergunta se pode abrir o StellMa: marque Sempre permitir e clique em Abrir.'",
  ].join('\r\n');

  const REMOVE_PS1 = [
    "Remove-Item -Path 'HKCU:\\Software\\Classes\\stellma' -Recurse -Force -ErrorAction SilentlyContinue",
    "Remove-Item -Path (Join-Path $env:LOCALAPPDATA 'StellMa') -Recurse -Force -ErrorAction SilentlyContinue",
    "Write-Host 'Desativado: o StellMa volta a baixar o arquivo .rdp.' -ForegroundColor Yellow",
  ].join('\r\n');

  const utf8b64 = (s) => (typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, 'utf8').toString('base64'));
  // .cmd que roda o PowerShell escrito depois da marca #=PS=# no próprio arquivo (sem limite de tamanho de linha)
  const cmdFile = (title, ps) => `@echo off\r\nREM StellMa: ${title}\r\ntitle StellMa\r\nset "STELLMA_SELF=%~f0"\r\n` +
    `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "iex (([IO.File]::ReadAllText($env:STELLMA_SELF) -split ('#=P'+'S=#'), 2)[1])"\r\n` +
    `echo.\r\npause\r\nexit /b\r\n#=PS=#\r\n${ps}\r\n`;

  const setupCmd = () => cmdFile('ativar Conectar direto (mstsc). So para este usuario, sem administrador.', SETUP_PS1.replace('__OPEN__', utf8b64(OPEN_PS1)));
  const removeCmd = () => cmdFile('desativar Conectar direto', REMOVE_PS1);
  const b64url = (s) => utf8b64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const uri = (rdpText) => 'stellma:rdp?d=' + b64url(rdpText);

  const api = { ALLOWED, OPEN_PS1, SETUP_PS1, setupCmd, removeCmd, uri };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StellmaWinDirect = api;
})(typeof window !== 'undefined' ? window : globalThis);
