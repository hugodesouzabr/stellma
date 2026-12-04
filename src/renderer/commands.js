// Biblioteca de comandos prontos por sistema. {host} e {port} são preenchidos pelo campo "Alvo".
window.STELLMA_COMMANDS = {
  win32: [
    { group: 'Rede', items: [
      ['Meus IPs e adaptadores', 'ipconfig /all'],
      ['Ping', 'ping -n 4 {host}'],
      ['Rota até o host', 'tracert -d {host}'],
      ['Testar porta (RDP 3389)', 'Test-NetConnection {host} -Port {port}', 'ps'],
      ['Consulta DNS', 'nslookup {host}'],
      ['Limpar cache DNS', 'ipconfig /flushdns'],
      ['Portas em uso', 'netstat -ano | findstr LISTENING'],
    ] },
    { group: 'Área de Trabalho Remota', items: [
      ['Conectar via RDP', 'mstsc /v:{host}'],
      ['Sessões ativas no servidor', 'qwinsta /server:{host}'],
      ['Ativar RDP nesta máquina (admin)', 'Set-ItemProperty "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0; Enable-NetFirewallRule -DisplayGroup "Remote Desktop"', 'ps'],
      ['Salvar credencial do servidor', 'cmdkey /generic:TERMSRV/{host} /user:USUARIO /pass'],
    ] },
    { group: 'Sistema', items: [
      ['Informações do sistema', 'systeminfo'],
      ['Quem sou eu', 'whoami /all'],
      ['Processos', 'tasklist'],
      ['Serviços em execução', 'Get-Service | Where-Object Status -eq Running', 'ps'],
      ['Atualizar políticas (GPO)', 'gpupdate /force'],
      ['Verificar arquivos do sistema (admin)', 'sfc /scannow'],
      ['Atualizar todos os apps', 'winget upgrade --all'],
      ['Reiniciar agora', 'shutdown /r /t 0'],
    ] },
  ],
  darwin: [
    { group: 'Rede', items: [
      ['Meus IPs', 'ifconfig | grep "inet "'],
      ['Ping', 'ping -c 4 {host}'],
      ['Rota até o host', 'traceroute {host}'],
      ['Testar porta', 'nc -vz -G 3 {host} {port}'],
      ['Consulta DNS', 'dig +short {host}'],
      ['Limpar cache DNS', 'sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder'],
      ['Portas em uso', 'lsof -nP -iTCP -sTCP:LISTEN'],
      ['Placas de rede', 'networksetup -listallhardwareports'],
    ] },
    { group: 'Acesso remoto', items: [
      ['SSH', 'ssh {host}'],
      ['Compartilhamento de Tela (VNC)', 'open vnc://{host}'],
      ['Ativar Login Remoto (SSH) neste Mac', 'sudo systemsetup -setremotelogin on'],
    ] },
    { group: 'Sistema', items: [
      ['Versão do macOS', 'sw_vers'],
      ['Hardware', 'system_profiler SPHardwareDataType'],
      ['Uso de CPU/memória', 'top -l 1 | head -n 12'],
      ['Espaço em disco', 'df -h /'],
      ['Atualizações disponíveis', 'softwareupdate -l'],
      ['Não deixar dormir (1h)', 'caffeinate -t 3600'],
    ] },
  ],
};
window.STELLMA_COMMANDS.linux = window.STELLMA_COMMANDS.darwin;
window.STELLMA_COMMANDS.other = window.STELLMA_COMMANDS.win32;
