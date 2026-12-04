// Windows: Conectar abre o mstsc direto, sem baixar arquivo.
// O Windows não tem link nativo para o mstsc (rdp:// só existe no iPhone, Mac e Android). Por isso o Stellma
// registra UMA VEZ, só para o usuário (sem administrador, sem instalar app), o link "stellma:" que:
//   1. recebe as configurações do .rdp no próprio link (stellma:rdp?d=<base64url>),
//   2. aceita só as configurações de conexão conhecidas (lista abaixo) e um endereço válido,
//   3. grava o .rdp em %LOCALAPPDATA%\StellMa\rdp e abre o mstsc com ele.
// Senha: nunca vai aberta no link. Na ativação o navegador cria uma chave só deste PC (guardada no navegador e,
// no Windows, protegida pela conta do usuário com DPAPI). No Conectar, a senha do cofre vai no link CRIPTOGRAFADA
// com essa chave (AES-256 + HMAC), junto com o servidor e a hora: o script confere, grava no Gerenciador de
// Credenciais do Windows (TERMSRV/servidor, como o "Lembrar-me") e o mstsc entra direto. Um link copiado do
// histórico não serve depois de 2 minutos nem para outro servidor, e outro site não tem a chave.
(function (root) {
  const ALLOWED = ['full address', 'screen mode id', 'desktopwidth', 'desktopheight', 'smart sizing', 'dynamic resolution',
    'use multimon', 'redirectclipboard', 'audiomode', 'redirectprinters', 'drivestoredirect', 'administrative session',
    'gatewayhostname', 'gatewayusagemethod', 'gatewayprofileusagemethod', 'autoreconnection enabled',
    'prompt for credentials', 'authentication level', 'session bpp', 'username'];

  // Script que o link stellma: chama (recebe o link como parâmetro, nunca como código)
  const OPEN_PS1 = [
    'param([string]$Uri)',
    "$ErrorActionPreference = 'Stop'",
    '# Testar servidor: ping e portas numa janela do PowerShell (host e portas validados)',
    "if ($Uri -match '^stellma:(//)?test/?\\?h=([A-Za-z0-9._-]{1,253})&p=([0-9]{1,5}(,[0-9]{1,5}){0,11})$') {",
    "  $script = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('__TEST__')).Replace('HOSTX', $Matches[2]).Replace('PORTSX', $Matches[3])",
    "  Start-Process -FilePath \"$env:WINDIR\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\" -ArgumentList @('-NoExit', '-NoProfile', '-EncodedCommand', [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($script)))",
    '  exit 0',
    '}',
    "if ($Uri -notmatch '^stellma:(//)?rdp/?\\?d=([A-Za-z0-9_-]{4,12000})(&s=([A-Za-z0-9_-]{60,2000}))?$') { exit 1 }",
    '$secret = $Matches[4]',
    "function FromB64Url([string]$x) { $x = $x.Replace('-', '+').Replace('_', '/'); while ($x.Length % 4) { $x += '=' }; [Convert]::FromBase64String($x) }",
    '$text = [Text.Encoding]::UTF8.GetString((FromB64Url $Matches[2]))',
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
    '$user = ($out | Where-Object { $_ -like "username:s:*" } | Select-Object -First 1)',
    'if ($secret -and $user) {',
    '  # Senha criptografada: confere a assinatura, abre com a chave deste PC e grava no Gerenciador de Credenciais',
    '  Add-Type -AssemblyName System.Security',
    "  $base = Join-Path $env:LOCALAPPDATA 'StellMa'",
    "  $key = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes((Join-Path $base 'chave.bin')), $null, 'CurrentUser')",
    '  $raw = FromB64Url $secret',
    '  $iv = [byte[]]$raw[0..15]; $mac = [byte[]]$raw[($raw.Length - 32)..($raw.Length - 1)]; $ct = [byte[]]$raw[16..($raw.Length - 33)]',
    '  $h = New-Object Security.Cryptography.HMACSHA256 (,[byte[]]$key[32..63])',
    '  $calc = $h.ComputeHash([byte[]]($iv + $ct))',
    '  $diff = 0; for ($i = 0; $i -lt 32; $i++) { $diff = $diff -bor ($calc[$i] -bxor $mac[$i]) }',
    '  if ($diff -ne 0) { exit 2 }',
    '  $aes = [Security.Cryptography.Aes]::Create(); $aes.Key = [byte[]]$key[0..31]; $aes.IV = $iv',
    "  $aes.Mode = 'CBC'; $aes.Padding = 'PKCS7'",
    '  $j = [Text.Encoding]::UTF8.GetString($aes.CreateDecryptor().TransformFinalBlock($ct, 0, $ct.Length)) | ConvertFrom-Json',
    '  $age = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [int64]$j.t',
    '  if ($j.h -ne $addr -or $age -gt 120000 -or $age -lt -60000) { exit 3 }',
    "  $hostOnly = if ($addr.StartsWith('[')) { $addr.Substring(1, $addr.IndexOf(']') - 1) } elseif (($addr.ToCharArray() | Where-Object { $_ -eq ':' }).Count -eq 1) { $addr.Split(':')[0] } else { $addr }",
    "  Add-Type -Path (Join-Path $base 'credencial.dll')",
    "  [StellMaCred]::Save('TERMSRV/' + $hostOnly, $user.Substring(11), [string]$j.p)",
    '}',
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
    '# Chave deste PC (veio do navegador): guardada protegida pela conta do usuário (DPAPI)',
    'Add-Type -AssemblyName System.Security',
    "$kb = [Convert]::FromBase64String('__KEY__')",
    "[IO.File]::WriteAllBytes((Join-Path $d 'chave.bin'), [Security.Cryptography.ProtectedData]::Protect($kb, $null, 'CurrentUser'))",
    '# Gravar no Gerenciador de Credenciais sem a senha aparecer em linha de comando (CredWrite do Windows)',
    "$dll = Join-Path $d 'credencial.dll'",
    'if (Test-Path $dll) { Remove-Item $dll -Force -ErrorAction SilentlyContinue }',
    "Add-Type -OutputAssembly $dll -OutputType Library -TypeDefinition @'",
    'using System; using System.Runtime.InteropServices;',
    'public static class StellMaCred {',
    '  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]',
    '  struct CREDENTIAL { public int Flags; public int Type; public string TargetName; public string Comment; public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten; public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist; public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }',
    '  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CredWrite(ref CREDENTIAL c, int flags);',
    '  public static void Save(string target, string user, string pass) {',
    '    byte[] b = System.Text.Encoding.Unicode.GetBytes(pass);',
    '    CREDENTIAL c = new CREDENTIAL(); c.Type = 1; c.TargetName = target; c.UserName = user; c.Persist = 2;',
    '    c.CredentialBlobSize = b.Length; c.CredentialBlob = Marshal.AllocHGlobal(b.Length); Marshal.Copy(b, 0, c.CredentialBlob, b.Length);',
    '    try { if (!CredWrite(ref c, 0)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()); }',
    '    finally { for (int i = 0; i < b.Length; i++) Marshal.WriteByte(c.CredentialBlob, i, 0); Marshal.FreeHGlobal(c.CredentialBlob); Array.Clear(b, 0, b.Length); }',
    '  }',
    '}',
    "'@",
    "$k = 'HKCU:\\Software\\Classes\\stellma'",
    'New-Item -Path "$k\\shell\\open\\command" -Force | Out-Null',
    "Set-Item -Path $k -Value 'URL:StellMa'",
    "New-ItemProperty -Path $k -Name 'URL Protocol' -Value '' -Force | Out-Null",
    "$ps = Join-Path $env:WINDIR 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'",
    "Set-Item -Path \"$k\\shell\\open\\command\" -Value ('\"' + $ps + '\" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"' + $ps1 + '\" \"%1\"')",
    "Write-Host ''",
    "Write-Host 'Pronto! O StellMa agora abre a Area de Trabalho Remota direto neste PC, com a senha salva, e o Testar mostra o ping e as portas.' -ForegroundColor Green",
    "Write-Host 'Volte ao navegador e clique em Conectar. Na primeira vez o navegador pergunta se pode abrir o StellMa: marque Sempre permitir e clique em Abrir.'",
  ].join('\r\n');

  const REMOVE_PS1 = [
    "Remove-Item -Path 'HKCU:\\Software\\Classes\\stellma' -Recurse -Force -ErrorAction SilentlyContinue",
    "Remove-Item -Path (Join-Path $env:LOCALAPPDATA 'StellMa') -Recurse -Force -ErrorAction SilentlyContinue",
    "Write-Host 'Desativado: o StellMa volta a baixar o arquivo .rdp.' -ForegroundColor Yellow",
  ].join('\r\n');

  const utf8b64 = (s) => (typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, 'utf8').toString('base64'));
  // .cmd que roda o PowerShell escrito depois da marca #=PS=# no próprio arquivo (sem limite de tamanho de linha)
  // selfDelete: o arquivo de ativação leva a chave deste PC, então se apaga depois de rodar
  const cmdFile = (title, ps, selfDelete) => `@echo off\r\nREM StellMa: ${title}\r\ntitle StellMa\r\nset "STELLMA_SELF=%~f0"\r\n` +
    `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "iex (([IO.File]::ReadAllText($env:STELLMA_SELF) -split ('#=P'+'S=#'), 2)[1])"\r\n` +
    `echo.\r\npause\r\n${selfDelete ? '(goto) 2>nul & del "%~f0"\r\n' : ''}exit /b\r\n#=PS=#\r\n${ps}\r\n`;

  // keyB64: chave de 64 bytes (32 para AES + 32 para HMAC) criada pelo navegador na ativação
  const setupCmd = (keyB64) => cmdFile('ativar Conectar direto (mstsc). So para este usuario, sem administrador.',
    SETUP_PS1.replace('__OPEN__', utf8b64(OPEN_PS1.replace('__TEST__', utf8b64(root.StellmaCheck ? root.StellmaCheck.testScript('HOSTX', ['PORTSX']) : require('./server-check.js').testScript('HOSTX', ['PORTSX']))))).replace('__KEY__', keyB64), true);
  const removeCmd = () => cmdFile('desativar Conectar direto', REMOVE_PS1);
  const b64url = (s) => utf8b64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const bytesB64url = (u8) => { let bin = ''; for (const x of u8) bin += String.fromCharCode(x); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const uri = (rdpText, secret) => 'stellma:rdp?d=' + b64url(rdpText) + (secret ? '&s=' + secret : '');
  function newKey() { const k = new Uint8Array(64); crypto.getRandomValues(k); let bin = ''; for (const x of k) bin += String.fromCharCode(x); return btoa(bin); }
  // Criptografa {p: senha, h: servidor, t: agora} com a chave deste PC: iv(16) + AES-CBC + HMAC-SHA256(iv+ct)
  async function sealPassword(keyB64, password, address) {
    const k = Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0));
    const aesKey = await crypto.subtle.importKey('raw', k.slice(0, 32), 'AES-CBC', false, ['encrypt']);
    const macKey = await crypto.subtle.importKey('raw', k.slice(32, 64), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const iv = crypto.getRandomValues(new Uint8Array(16));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, aesKey, new TextEncoder().encode(JSON.stringify({ p: password, h: address, t: Date.now() }))));
    const ivct = new Uint8Array(16 + ct.length); ivct.set(iv); ivct.set(ct, 16);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', macKey, ivct));
    const all = new Uint8Array(ivct.length + 32); all.set(ivct); all.set(mac, ivct.length);
    return bytesB64url(all);
  }

  const api = { ALLOWED, OPEN_PS1, SETUP_PS1, setupCmd, removeCmd, uri, newKey, sealPassword };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StellmaWinDirect = api;
})(typeof window !== 'undefined' ? window : globalThis);
