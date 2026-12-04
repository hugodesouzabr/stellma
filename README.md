# Stellma

Painel para Windows e Mac que conversa com os serviços do próprio sistema: Área de Trabalho Remota (RDP), SSH, VNC,
comandos de cmd / PowerShell / Terminal, rede e atalhos de configurações.

A mesma interface roda de dois jeitos:

| | Versão web (sem instalar) | App desktop (opcional, depois) |
|---|---|---|
| Como abrir | Dois cliques em `stellma-web.html` (ou hospedar em qualquer site) | `npm install` e `npm start`, ou instalador |
| RDP | Baixa um arquivo `.rdp` que abre no cliente do sistema | Abre o `mstsc` / Windows App direto |
| SSH / VNC | Link `ssh://` e `vnc://` (Mac abre nativo) + comando copiado | Abre o terminal já conectado |
| cmd / PowerShell / Terminal | Biblioteca de comandos: copiar, ou `.bat` no Windows | Abre o terminal e roda comandos com saída na tela |
| Rede | DNS, IP público e latência HTTPS pelo navegador | ping, traceroute, teste de porta, portas abertas |
| Configurações do sistema | Links `ms-settings:` (Windows) e `x-apple.systempreferences:` (Mac) | Também Gerenciador de Tarefas, Serviços, Registro etc. |
| Favoritos | Salvos no navegador (exportar / importar JSON) | Salvos no computador |

## Versão web

```
npm run build:web      # gera dist/stellma-web.html (arquivo único)
```
Abra `dist/stellma-web.html` no Chrome, Edge ou Safari. Não precisa de servidor.

No Mac, para RDP instale o **Windows App** (App Store, gratuito). No Windows o RDP já vem no sistema.

## App desktop (Electron)

```
npm install
npm start              # roda em modo desenvolvimento
npm run dist:win       # gera pacote Windows (rodar no Windows)
npm run dist:mac       # gera pacote Mac (rodar no Mac)
```

## Estrutura
- `src/renderer/` interface (HTML/CSS/JS puro), compartilhada entre web e desktop
- `src/renderer/web-api.js` o que o navegador consegue fazer sozinho
- `src/preload.js`, `src/main.js`, `src/integrations.js` chamadas nativas do app desktop
