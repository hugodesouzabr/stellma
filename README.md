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

## App para Mac

O app Mac usa os programas que já existem no Mac:

| | Como funciona no app Mac |
|---|---|
| RDP | Gera o `.rdp` com as opções do servidor e abre direto no **Windows App** (se não estiver instalado, abre a App Store) |
| SSH | Abre o **Terminal** (ou iTerm2) já rodando `ssh usuario@host` — sem pedir permissão de automação |
| VNC | Abre o **Compartilhamento de Tela** com o usuário preenchido |
| Testar | Botão **Testar** em cada servidor e **Testar todos**: bolinha verde/vermelha conforme a porta responde |
| Senhas | Cofre igual ao da web (senha mestra). Opção **Lembrar a senha mestra neste Mac**, guardada no **Keychain** |
| Comandos e rede | ping, traceroute, DNS, teste de porta e portas abertas rodam no app, com a saída na tela |

```
npm install
npm run dist:mac       # gera dist/Stellma-…-mac-arm64.dmg / -x64.dmg e .zip (rodar num Mac)
npm run test:mac       # testes da parte Mac (rodam em qualquer sistema)
npm run test:desktop   # abre o app de verdade e testa (Linux: xvfb-run -a npm run test:desktop)
```

O app não tem assinatura da Apple (sem conta de desenvolvedor). Na primeira vez: clique com o botão direito em
Stellma › **Abrir** › **Abrir**. Se o Mac disser que o app "está danificado", rode no Terminal
`xattr -cr /Applications/Stellma.app` e abra de novo.

Para trazer os servidores da versão web: na web, **Exportar tudo**; no app, **Importar**.

## Estrutura
- `src/renderer/` interface (HTML/CSS/JS puro), compartilhada entre web e desktop
- `src/renderer/web-api.js` o que o navegador consegue fazer sozinho
- `src/preload.js`, `src/main.js`, `src/integrations.js` chamadas nativas do app desktop
- `src/mac.js` o que é só do Mac (Windows App, Terminal, Compartilhamento de Tela, atalhos)
