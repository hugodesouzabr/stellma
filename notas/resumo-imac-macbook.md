# Resumo: iMac e MacBook no projeto Stellma

> Atualizado em 17/12/2026, a partir da memória do projeto, das conversas antigas ("Criar versão Mac do Stellma", "Criar versão Windows do Stellma", "Centralizar projetos StellMa no iCloud", chat do projeto), do repositório `hugodesouzabr/stellma` (incluindo o PR 5, aberto) e dos arquivos do projeto.
> Nenhuma senha aparece aqui. Como este repositório é público, o endereço Tailscale e o nome da rede estão mascarados; a versão completa fica nos arquivos privados do projeto (`stellma/resumos/`). Onde algo não pôde ser confirmado, está marcado como **⚠️ não confirmado**.
> Legenda de status: ✅ feito e confirmado · ⏳ pendente / em andamento · ❌ falhou ou não feito · ⚠️ não confirmado

---

## 1. Visão geral em 30 segundos

| | iMac | MacBook |
|---|---|---|
| Papel | **Máquina central** do projeto: fica sempre ligada, roda a VM Windows, assina os atalhos da Apple, guarda a cópia no iCloud e é onde o Claude trabalha por Remote Control | **Máquina de acesso**: usada pelo Hugo para entrar no iMac de longe (Tailscale + Screens 5). Ainda não é máquina de trabalho do Claude |
| Nome na rede | `Hug0s-iMac` (Tailscale: `hug0s-imac`) | ⚠️ não confirmado |
| Usuário macOS | `hug0` | ⚠️ não confirmado |
| Hardware | i9 com 16 threads, 128 GB de RAM, ~790 GB livres (medido em 04/12) | ⚠️ não confirmado (nunca foi medido) |
| Pasta local | `/Users/hug0/Claude IA/STELLMA` | Pela regra: `/Users/<usuario>/Claude IA/STELLMA` (⚠️ não confirmado se existe) |
| Claude consegue usar? | ✅ Sim, por Remote Control (pasta STELLMA aprovada) | ⚠️ não confirmado. Existe um aparelho "192.168.7.7" com a pasta `/Users/hug0/Claude IA` ligado ao Remote Control, mas não se sabe se é o MacBook |

**Por que o iMac é o centro:** ele é o único aparelho da casa que fica sempre ligado e logado, tem hardware de sobra e é um Mac com iCloud. Isso é exigido para três coisas que a nuvem não faz: assinar atalhos do app Atalhos (a Apple só assina em um Mac logado no iCloud), escrever no iCloud Drive e rodar a VM Windows onde o `mstsc` e o Edge são testados de verdade.

---

## 2. iMac

### 2.1 Hardware e se ele dá conta

Medido pelo Claude no iMac em 04/12/2026:

| Recurso | Valor | Suficiente? | Por quê |
|---|---|---|---|
| Processador | Intel Core i9, 16 threads | ✅ Sobra | Testes do Stellma (Node + Playwright) e a VM rodam juntos sem disputa |
| Memória | 128 GB | ✅ Sobra | A VM Windows usa ~53 GB; ainda sobram ~75 GB |
| Disco | ~790 GB livres | ✅ Sobra | O projeto inteiro (código + cópias) tem poucos MB |
| macOS | 26.6.2 (Tahoe) | ✅ | Windows App 11.4.1 e Atalhos funcionam |
| Arquitetura | Intel (x86_64) | ⚠️ Atenção | "Tela virtual" do Compartilhamento de Tela só existe em Apple silicon. Por isso a privacidade remota usa o **Curtain Mode** do Screens 5 |

**Conclusão:** o que limitou o trabalho no iMac nunca foi hardware, e sim programas ausentes (resolvido: Node e Command Line Tools instalados em 04/12) e permissões que só o Hugo pode dar na tela.

**Onde cada trabalho roda melhor**
- **Nuvem (sessões do Claude):** escrever código, testes automáticos, PRs e publicar no GitHub Pages. Não depende de nenhum computador ligado.
- **iMac:** iCloud, Safari real, assinar atalhos, Windows App do Mac, Remote Control.
- **VM Windows (dentro do iMac, Parallels):** `mstsc`, PowerShell, Edge e Firefox reais.
- **MacBook:** só acesso remoto ao iMac (por enquanto).
- **iPhone:** testes manuais e aprovações escritas.

### 2.2 Programas instalados e configuração relevante

| Item | Status | Detalhe |
|---|---|---|
| Node.js LTS | ✅ | Instalado em 04/12 com autorização escrita ("FAÇA O QUE TIVER QUE SER FEITO NO MAC TAMBÉM PARA MELHORAR"). 543 testes do Stellma passaram no iMac |
| Command Line Tools (git) | ✅ | Já estavam instaladas (confirmado por `xcode-select --install` em 04/12) |
| Windows App | ✅ | Versão 11.4.1 (bundle `com.microsoft.rdc.macos`). 13 PCs salvos (contagem de 04/12) |
| Parallels + VM Windows 11 | ✅ | VM `VM-Parallels-Win11`, pasta `C:\Claude IA\Stellma`. Não pausa quando ociosa |
| Tailscale | ✅ | Instalado e logado em 04/12 |
| Gerenciamento Remoto (ARD) | ✅ ligado / ⏳ restrição | Ligado, mas **liberado para todos os usuários**. Recomendado deixar só para `hug0` |
| Repouso | ✅ | O iMac não entra em repouso; a VM não pausa (conferido em 04/12, nada precisou mudar) |
| Navegador padrão | Chrome | Conferido em 04/12 |
| Atalhos: "Permitir Executar Scripts" | ✅ | Ligado em 04/12 (autorizado por escrito) |
| Atalhos: permissão de Acessibilidade | ✅ | Liberada em 04/12 (autorizado por escrito) |
| VM e Claude voltarem sozinhos após reiniciar | ⚠️ não confirmado | Hugo escolheu "Pode as três" num cartão em 04/12 (VM com autostart, fechar a janela não suspende, Claude e Parallels nos itens de login). A sessão do Mac **recusou** porque toque em cartão não vale para mudar a máquina, e não há registro de que ele escreveu a autorização depois |
| Modo de uso | ✅ | Hugo nunca encerra a sessão: o Mac fica logado, só com a tela bloqueada. Comandos, testes e iCloud funcionam assim; cliques em janelas precisam da tela desbloqueada |

### 2.3 Acesso remoto ao iMac (iPhone e MacBook)

**Objetivo do Hugo:** entrar no iMac de fora de casa, sem que a tela física mostre o que ele está fazendo, e poder digitar ele mesmo senhas que o Claude não pode digitar.

**Por que essa combinação:**
- **Tailscale** cria uma rede privada entre os aparelhos dele. Assim o iMac é alcançável no 4G/5G sem abrir porta no roteador (mais seguro que expor VNC na internet).
- **Gerenciamento Remoto (ARD)** em vez do Compartilhamento de Tela simples, porque só o ARD permite o **Curtain Mode** (tela do iMac fica escura e teclado/mouse locais travados).
- **Screens 5** (pago, assinatura) em vez do RealVNC, porque tem o Curtain Mode. A assinatura costuma valer para iPhone e Mac.

| Dado | Valor |
|---|---|
| Endereço Tailscale do iMac | `100.x.x.x (endereço completo na cópia privada dos arquivos do projeto)` |
| Nome MagicDNS | `hug0s-imac.<rede>.ts.net` |
| Usuário no Screens | `hug0` (senha do Mac, digitada só pelo Hugo) |
| Autenticação no Screens | "usuário do macOS", não "senha VNC" |
| Curtain Mode | Ligado com a conexão aberta: barra da conexão › Ações › Curtain Mode. Não funciona na tela de login, só depois de entrar no usuário |
| Aviso | Com dois monitores (o iMac tem dois Dell externos), o Curtain Mode às vezes falha numa das telas. ⚠️ não confirmado se aconteceu |

**Status**
- ✅ iPhone: Tailscale e Screens 5 instalados (04/12), iPhone e iMac na mesma rede Tailscale.
- ✅ iMac: Tailscale logado, Gerenciamento Remoto ligado.
- ⏳ Restringir o Gerenciamento Remoto só ao `hug0` (Ajustes › Geral › Compartilhamento › (i) do Gerenciamento Remoto). Depende do Hugo, pode ser feito pelo próprio Screens.
- ⚠️ Não confirmado se o Curtain Mode funcionou de fato nos dois monitores.

### 2.4 Atalho "Stellma Conectar Mac" e o Keychain

**Requisito do Hugo (04/12):** no Mac, o Conectar do Stellma deve abrir o RDP direto, já com usuário e senha, e entrar. Nada de baixar `.rdp` para clicar, nada de redigitar senha.

**O que os testes no iMac mostraram (04/12, autorizados por escrito):**
1. O Windows App do Mac guarda os PCs salvos num banco Core Data e **a senha de cada PC no Keychain de login** (serviço `com.microsoft.rdc.macos`).
2. Ele tem uma linha de comando própria: `"/Applications/Windows App.app/Contents/MacOS/Windows App" --script bookmark write|list|export|delete` (o `write` aceita `--hostname --username --password --friendlyname`). **Não há comando para iniciar conexão** e não há ações de Atalhos/App Intents.
3. Abrir por **link `rdp://`** (teste no 10.1.10.26) ❌ sempre pede usuário e senha, mesmo com o PC salvo, e ainda cria um PC duplicado.
4. Abrir o **`.rdp` exportado** do PC salvo (teste no 10.1.10.13) ❌ pede senha: o arquivo não leva a senha.
5. Abrir **o próprio PC salvo** pela janela do Windows App (como um duplo clique) e dar OK no aviso "INFORMATIVO" da empresa ✅ **entrou direto** ("dessa vez entrou direto hein, boaaaa"). Repetido 5 vezes: 4 entraram; a falha foi abrir antes da sessão anterior fechar, e foi corrigida.

**Por que o caminho ficou assim:** a única forma de entrar sem senha é abrir o PC salvo, cuja senha já está no Keychain. Um site não consegue fazer isso, mas um atalho do app Atalhos consegue (script + automação da interface). É o mesmo modelo que já funcionava no iPhone, reaproveitando o Windows App (regra "reaproveitar o que funciona").

**Como o atalho funciona** (o site chama `shortcuts://run-shortcut?name=Stellma%20Conectar%20Mac&input=text&text=<JSON>`):
1. Recebe um JSON com `id` (UUID fixo por servidor), `label`, `host`, `port`, `user`, `pw` (se a senha vem junto) e `ok` (se deve apertar OK no aviso).
2. **1ª vez de cada servidor (`pw=true`):** o site copia a senha para a área de transferência no mesmo toque; o atalho lê, **limpa a área de transferência na hora** e grava o PC no Windows App com `bookmark write --password`. A senha vai para o Keychain pelo próprio Windows App. **Nunca vai em URL, arquivo ou log.**
3. **Próximas vezes:** abre o PC salvo pela interface do Windows App (Connection Center › Devices › selecionar › Connect), espera a janela da sessão e aperta Return no aviso da empresa.
4. Proteções pedidas depois do incidente abaixo: nome do PC tem que bater **exatamente**; se a seleção não for a esperada, aborta com aviso "Stellma: não achei o PC <nome>"; trava para nunca rodar duas vezes ao mesmo tempo; confere o título da janela no fim.

**Status**
- ✅ Atalho criado, importado, scripts e Acessibilidade liberados (04/12).
- ✅ Código do site pronto e testado (78 testes do Mac e 132 gerais passaram) no **PR 5** (branch `claude/project-thread-3ivw2r`, **aberto, não mesclado**, ou seja, **não está no site**).
- ❌ No primeiro teste pelo site, a janela do 10.1.10.13 abriu em 5 s, mas **apareceu também uma sessão do 10.1.10.26 sem ninguém pedir** (provavelmente uma tentativa anterior que ficou esperando permissão). O endurecimento (itens do passo 4) foi pedido, mas o limite de uso estourou e a sessão do iMac caiu. **⚠️ Não confirmado** se a versão endurecida foi assinada, reimportada e testada.
- ⏳ Link do iCloud do atalho do Mac: **não foi criado** (o PR 5 não tem `shortcut/mac/icloud-url.txt`). Sem ele, o site não consegue oferecer "Adicionar Atalho" num Mac novo.
- ⏳ Conta "administrador" vazia no Windows App, que sobrou dos testes: não foi apagada porque aparece igual à verdadeira, e apagar a errada quebraria os PCs salvos. Precisa o Hugo identificar.
- ✅ PCs de teste ("StellMa teste 10.1.10.13" e o 10.1.10.26 duplicado) apagados com autorização escrita.

**O que já funciona hoje no site para Mac (sem o PR 5):** RDP baixa o `.rdp`, que abre no Windows App, com botão extra "Abrir pelo link"; SSH abre no Terminal; VNC abre o Compartilhamento de Tela com o usuário. A senha salva é copiada para colar (⌘V) na primeira vez. Testes simulando Safari, Chrome e Firefox no Mac: 57 passaram.

### 2.5 Atalho do iPhone (assinado no iMac)

- O atalho "StellMa Conectar" do iPhone **foi assinado no iMac** (`shortcuts sign --mode anyone`), porque os Macs do GitHub Actions não têm iCloud e a assinatura falha lá.
- Link do iCloud em `shortcut/icloud-url.txt` no repositório. Hugo confirmou em 04/12 que o fluxo funciona ("Agora sim").
- Se o `.plist` mudar, **precisa reassinar no iMac** (o certificado dura ~13 meses).
- ⏳ Renomear para "Stellma Conectar" exige OK escrito do Hugo, porque mexe no iMac e obriga o iPhone a adicionar o atalho de novo.

### 2.6 Pastas e arquivos no iMac

| Local | Caminho | O que tem | Status |
|---|---|---|---|
| Pasta de trabalho | `/Users/hug0/Claude IA/STELLMA` | Pacote INFRA do Copilot (`CLAUDE.md`, `docs/`, prompts 00–08), 3 imagens de layout, `codigo-git` (clone do repositório), pasta "Baixar pacote INFRA para Claude Code" | ✅ existe e está aprovada para o Remote Control |
| iCloud Drive | `~/Library/Mobile Documents/com~apple~CloudDocs/Claude IA/STELLMA` | Subpastas Windows, Mac, iMac, iPhone, Android, web, codigo, INFRA, com `LEIA-ME.md` | ✅ criada em 04/12 |
| Outro projeto | `/Users/hug0/Claude IA/VENDAS GTO` | Outro projeto, não é do Stellma | — |

**Regra de arquivos atual (Hugo, 13/12/2026), que substitui a antiga "tudo no iCloud":**
1. **GitHub é a fonte oficial.** O `stellma` continua **público** (exceção escolhida pelo Hugo para manter o GitHub Pages grátis); projetos novos são privados.
2. **Pasta local** com o mesmo nome em cada aparelho, criada com `git clone` (nunca copiada de outro aparelho). Antes de trabalhar: `git pull`; conflito = parar e mostrar.
3. **Entrega:** procurar senhas/tokens/chaves (achou = não enviar e avisar), commit em português, `push`.
4. **Depois:** copiar a pasta **sem `.git`** para o iCloud Drive › Claude IA › PROJETO.
5. **No fim:** conferir local = GitHub = iCloud com ✅ ⏳ ❌. Nunca apagar nada sem autorização.

**O que isso muda no iMac (⏳ pendente, nada foi feito ainda):**
- Hoje a pasta `STELLMA` **não é** ela mesma um clone do repositório: o código está na subpasta `codigo-git`. Pela regra nova, a pasta do projeto deveria ser o clone. ⚠️ Mudar isso exige OK escrito, porque mexe em pasta em uso.
- A proposta antiga de mover `~/Claude IA` para dentro do iCloud com link simbólico (thread "Centralizar projetos StellMa no iCloud", bloqueada) **fica superada** pela regra nova, que diz para trabalhar sempre na pasta local e não direto no iCloud.
- ⏳ CLAUDE.md novo (em `/mnt/project-files/stellma/claude-md/CLAUDE.proposto.md`) foi autorizado ("pode substituir") para trocar o original no iMac, guardando o original como `CLAUDE.original.md`. Falta o iMac reconectar para aplicar.

---

## 3. MacBook

### 3.1 O que se sabe

- Hugo perguntou em 04/12 se dava para acessar o iMac pelo MacBook também. Resposta registrada:
  1. Instalar o **Tailscale** no MacBook e entrar com a mesma conta.
  2. Instalar o **Screens 5** para Mac (a assinatura costuma cobrir iPhone e Mac).
  3. Conectar em `100.x.x.x (endereço completo na cópia privada dos arquivos do projeto)` com o usuário `hug0` e ligar o Curtain Mode no menu da conexão.
  4. O Compartilhamento de Tela nativo do macOS também conecta, mas **não esconde** a tela do iMac. Para privacidade, usar o Screens.
- A regra de arquivos de 13/12 cita o MacBook explicitamente: pasta `/Users/<usuario>/Claude IA/STELLMA`, criada com `git clone`.

### 3.2 O que não se sabe (⚠️ não confirmado)

- Modelo, chip (Intel ou Apple silicon), RAM, disco e versão do macOS. **Não dá para dizer se ele é suficiente** sem medir. Se for Apple silicon, ele teria a "tela virtual" do Compartilhamento de Tela, que o iMac Intel não tem.
- Se o Tailscale e o Screens 5 foram instalados nele.
- Se o Windows App e os atalhos do Stellma estão nele.
- Se a pasta `Claude IA/STELLMA` existe nele e se é um clone do repositório.
- Se o aparelho "192.168.7.7" que aparece no Remote Control com a pasta `/Users/hug0/Claude IA` é o MacBook ou outro Mac.

### 3.3 Como deixar o MacBook igual ao iMac (proposta, nada feito)

Tudo abaixo mexe na máquina e **precisa do OK escrito do Hugo**:
1. Medir hardware e macOS (só leitura, não precisa de OK).
2. Criar `/Users/<usuario>/Claude IA` e fazer `git clone https://github.com/hugodesouzabr/stellma STELLMA`.
3. Tailscale + Screens 5 para acessar o iMac.
4. Se ele também for usado para RDP: Windows App da App Store e o atalho "Stellma Conectar Mac" (que primeiro precisa do link do iCloud, item ⏳ da seção 2.4).
5. Remote Control do app Claude com a pasta `Claude IA/STELLMA`, para o Claude conseguir trabalhar nele.

---

## 4. Regras que valem para os dois Macs

| Regra | Por quê |
|---|---|
| Mudança na máquina só com **OK escrito do Hugo no próprio thread** (toque em cartão não vale; aprovação de um momento não vale para o próximo) | A sessão do Mac só aceita autorização escrita pela própria pessoa, para evitar que outra conversa ou um texto qualquer mande mudar a máquina |
| **Senha só o Hugo digita**, na tela do Mac ou pelo Screens. Nunca no chat, em URL, `.rdp` ou log | Senha no chat ficaria registrada; em URL ou arquivo pode vazar. Boas práticas OWASP/ISO 27001/LGPD |
| Antes de um conserto que depende do aparelho: **um teste rápido** para achar a causa, depois construir uma vez | Muitas tentativas no escuro gastaram tempo e tokens no começo do projeto |
| **Testar antes de dizer "pronto"** | Pedido do Hugo em 04/12 |
| **Reaproveitar o que já funciona** (Windows App, Atalhos, Keychain); só web, sem instalador nem servidor | Decisão do Hugo em 03–04/12 |
| **Usuário final só confirma** (Sim, Adicionar, Abrir), caminho único | Pedido do Hugo em 04/12 |
| Sempre dizer se RAM/CPU/disco bastam e qual aparelho é melhor | Pedido do Hugo em 04/12 |

---

## 5. Pendências em uma lista

### Dependem do OK escrito do Hugo
- ⏳ Mudar a pasta do iMac para seguir a regra nova (pasta do projeto = clone do Git).
- ⏳ Trocar o `CLAUDE.md` no iMac (OK dado em 06/12; falta o iMac reconectar).
- ⏳ Renomear o atalho do iPhone para "Stellma Conectar".
- ⏳ VM e Claude voltarem sozinhos após reiniciar ("Pode as três" foi tocado no cartão, falta escrever).
- ⏳ Qualquer instalação ou configuração no MacBook.

### Dependem de ação do Hugo na tela
- ⏳ Restringir o Gerenciamento Remoto só ao `hug0`.
- ⏳ Identificar qual conta "administrador" no Windows App é a vazia, para apagar.
- ⏳ Confirmar se o Curtain Mode funciona nos dois monitores.

### Trabalho do Claude (quando o iMac estiver conectado)
- ⏳ Terminar o atalho "Stellma Conectar Mac" endurecido, reassinar, reimportar e fazer **um** teste limpo no 10.1.10.13.
- ⏳ Criar o link do iCloud do atalho do Mac e gravar em `shortcut/mac/icloud-url.txt`.
- ⏳ Atualizar o PR 5 com o `main` atual (o `main` recebeu PRs depois de 04/12), rodar os testes e pedir o merge para o Conectar direto do Mac ir ao site.
- ⏳ Medir o MacBook (só leitura) quando ele estiver ligado ao Remote Control.

### Decisão de produto (não é só do Mac)
- ⏳ Servidor para contas, sincronização e planos (M01, M12, M13) conflita com a regra "só web, sem servidor".

---

## 6. Histórico resumido

| Data (2026) | O que aconteceu |
|---|---|
| 04/12 madrugada | Versão Mac começou como app desktop (Electron, PR 1). Hugo decidiu: **sem instalador**, Mac também é web. Electron parado; ficou só no histórico do Git |
| 04/12 manhã | Pasta "Claude IA/STELLMA" criada no iCloud Drive pelo iMac, com subpastas por plataforma |
| 04/12 tarde | Node instalado no iMac (543 testes passaram lá); Command Line Tools confirmadas; hardware medido |
| 04/12 tarde | Tailscale e Gerenciamento Remoto preparados no iMac; Screens 5 e Tailscale no iPhone; instruções para o MacBook |
| 04/12 fim de tarde | Testes do RDP no Mac: só abrir o PC salvo entra direto. Atalho "Stellma Conectar Mac" criado; PR 5 atualizado |
| 04/12 noite | Sessão parou por limite de uso logo após o incidente com o 10.1.10.26; thread do Mac ficou como "falhou" |
| 06/12 | CLAUDE.md melhorado e autorizado; iMac desconectou antes de aplicar |
| 13/12 | Nova regra de arquivos (GitHub + pasta local + iCloud sem `.git`) |
| 17/12 | Este resumo |
