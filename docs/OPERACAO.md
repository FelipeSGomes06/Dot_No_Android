# Operar o Red no VPS

```
Internet ──HTTPS──▶ Caddy (já existe no VPS, :443) ──▶ 127.0.0.1:8787  red (systemd)
                                                         ├─ painel estático  /
                                                         ├─ API do editor    /api/editor/*   (cookie de sessão)
                                                         ├─ API de leitura   /api/v1/edicao  (Bearer, Android)
                                                         └─ SQLite           /var/lib/red/red.db
```

| Caminho no VPS | O que é |
|---|---|
| `/opt/red/releases/<AAAAMMDDTHHMMSSZ>/` | cada versão enviada: `red` (binário estático), `painel/`, `deploy/` |
| `/opt/red/atual` | link para a release no ar |
| `/etc/red/red.env` | configuração (endereço e banco; **nenhum segredo**) |
| `/var/lib/red/red.db` | banco (dono: usuário `red`) |
| `/var/backups/red/` | backups diários (14 dias) e pré-deploy |

Senhas e tokens só existem como hash no banco. Não há segredo em arquivo, variável de ambiente ou Git.

## Primeira instalação

Pré-requisitos na sua máquina: Docker Desktop aberto, Git Bash e `ssh vps` funcionando (o alias já existe no seu `~/.ssh/config`, porta 22022). Rode tudo a partir da pasta do projeto.

1. **DNS**: crie um registro `A` para o subdomínio do painel (ex.: `red.seudominio.com.br`) apontando para `143.95.175.67`.
2. **Inventário (somente leitura)**: confira o sistema, a arquitetura, como o Caddy roda e se a porta 8787 está livre.
   ```bash
   ssh vps 'bash -s' < deploy/inspecionar.sh
   ```
   Se `uname -m` mostrar `aarch64`, acrescente `--platform linux/arm64` ao `docker build` em `deploy/publicar.sh`. Se a 8787 estiver ocupada, altere `RED_ENDERECO` em `/etc/red/red.env` depois do passo 3.
3. **Build e envio**: cria o usuário `red`, as pastas e as units do systemd, troca a release e confere `/saude`.
   ```bash
   bash deploy/publicar.sh vps
   ```
4. **Caddy**: troque `red.SEU-DOMINIO` em `deploy/Caddyfile.red` pelo subdomínio real e então rode no VPS:
   ```bash
   cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.antes-red
   cp /opt/red/atual/deploy/Caddyfile.red /etc/caddy/red.caddy   # já com o domínio certo
   grep -qx 'import /etc/caddy/red.caddy' /etc/caddy/Caddyfile || echo 'import /etc/caddy/red.caddy' >> /etc/caddy/Caddyfile
   caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && systemctl reload caddy
   ```
   Se o inventário mostrar o Caddy **em Docker**, o `127.0.0.1` do contêiner não é o do VPS. Nesse caso, use `reverse_proxy host.docker.internal:8787` (ou o IP da bridge, ex.: `172.17.0.1:8787`, com `RED_ENDERECO=172.17.0.1:8787`) e recarregue o Caddy pelo comando do contêiner. Nunca publique a 8787 para a internet.
5. **Acesso do editor**: gera a senha e a mostra **uma vez**.
   ```bash
   ssh vps runuser -u red -- /opt/red/atual/red editor felipe
   ```
   **Recuperar o acesso**: rode o mesmo comando. Ele gera uma senha nova e encerra todas as sessões abertas.
6. **Conferir**:
   ```bash
   curl -fsS https://red.seudominio.com.br/saude        # {"ok":true}
   curl -sI  https://red.seudominio.com.br/api/v1/edicao # 401 sem credencial
   ```

## Abrir a sessão do Red (Dot)

1. Passe ao Red o endereço `https://red.seudominio.com.br`, o usuário `felipe` e a senha do passo 5.
2. O Red abre a página, preenche **Usuário** e **Senha** e clica em **Entrar**. A sessão dura 30 dias, ou até **Sair**.
3. Fluxo de publicação: **Nova edição** (ou **Retomar** um rascunho) → **+ Adicionar matéria** → preencher "Título da matéria 1", "Chamada na voz do Red da matéria 1", "Resumo…", "Categoria…", "Rumor: matéria 1"/"Confirmado: matéria 1", "Fonte: nome…", "Fonte: link…" → marcar "Manchete: matéria N" → **Publicar** (salva antes, se preciso). **Salvar rascunho** (ou Ctrl+S) guarda sem publicar.
4. Para tirar o acesso do Red: rode o comando do passo 5 de novo.

## Contas de amigos

O servidor separa as notícias por **conta**. A sua é a **principal**. Cada amigo pode ter a dele:

| Quem | O que vê e faz |
|---|---|
| Administrador (editor sem conta, ex.: `felipe`) | Vê e publica em todas as contas. Cria contas, logins de editor e credenciais em qualquer conta. |
| Editor de uma conta (ex.: o Dot do amigo) | Só vê, edita, publica e cria credenciais na própria conta. O que é de outra conta responde como inexistente (`404`). |
| Credencial de leitura (celular) | Lê só a última publicação da conta dela. |

**Memória:** cada conta guarda só as **10 últimas publicações**. Ao publicar, as mais antigas da mesma conta são apagadas. Uma edição cujas publicações foram todas apagadas também sai, a menos que tenha mudanças ainda não publicadas (nesse caso ela volta a ser rascunho). Rascunhos nunca publicados ficam.

**Pelo painel** (como administrador): **Contas** → informe o nome → **Criar conta** → no cartão da conta, digite o usuário do editor (ex.: `dot-joao`) → **Criar login ou trocar senha** → copie a senha (mostrada uma vez) e entregue usuário e senha ao amigo. Para criar o token do celular dele, clique em **Credenciais** no cartão da conta (ou escolha a conta no seletor do topo) → **Criar credencial**. O próprio editor do amigo também pode criar credenciais para a conta dele.

**Pelo terminal:**

```bash
ssh vps runuser -u red -- /opt/red/atual/red conta criar "João"                  # mostra o id cta_...
ssh vps runuser -u red -- /opt/red/atual/red editor dot-joao cta_xxxxxxxxxxxxxxxx  # login do editor da conta
ssh vps runuser -u red -- /opt/red/atual/red leitura criar "Celular do João" cta_xxxxxxxxxxxxxxxx
ssh vps runuser -u red -- /opt/red/atual/red conta listar
```

`red editor <usuario>` sem o segundo argumento cria um administrador se o usuário for novo e mantém o papel de um usuário existente (serve para trocar a senha). `red editor <usuario> admin` promove a administrador. Para cortar o acesso de um amigo: revogue as credenciais da conta e troque a senha do editor dela.

## Credencial do Android

A credencial lê a conta escolhida no seletor do topo do painel (para o administrador) ou a conta do editor. No painel, abra **Credenciais**, informe o nome do aparelho, clique em **Criar credencial** e depois em **Copiar token**. Para revogar, use **Revogar**. Pelo terminal:

```bash
ssh vps runuser -u red -- /opt/red/atual/red leitura criar "Pixel do Felipe"
ssh vps runuser -u red -- /opt/red/atual/red leitura listar
ssh vps runuser -u red -- /opt/red/atual/red leitura revogar lei_xxxxxxxxxxxxxxxx
```

O contrato está em [CONTRATO_ANDROID.md](CONTRATO_ANDROID.md).

## Atualizar

```bash
bash deploy/publicar.sh vps
```

O script faz, em ordem: build reproduzível (imagens fixadas, `Cargo.lock` e `package-lock.json`), envio de uma release nova, backup `pre-deploy-<versão>.db`, troca atômica do link, reinício e verificação de `/saude`. Se a saúde falhar, ele volta sozinho para a release anterior e mostra o log. As 5 releases mais recentes ficam guardadas.

## Rollback

```bash
bash deploy/publicar.sh rollback vps
```

As migrações (`backend/migrations/`) são **só aditivas**. Por isso o binário anterior roda sobre o esquema novo e o rollback não exige restaurar o banco. Ao subir, o binário registra um aviso se o banco estiver numa versão mais nova do que ele conhece. **Atenção ao voltar para antes da migração 2 (contas):** o binário antigo não conhece contas. Os editores dos amigos passariam a ver e publicar tudo, e todas as credenciais leriam a última publicação de qualquer conta. Antes desse rollback, troque a senha dos editores dos amigos (`red editor <usuario>`), ou faça rollback do binário + restauração do `pre-deploy-<versão>.db`.

Se um dia uma migração não for aditiva, a nota da release dirá isso, e o rollback passa a ser: rollback do binário + restauração do `pre-deploy-<versão>.db` (veja abaixo).

## Backup e restauração

- Automático: `red-backup.timer`, todo dia às 06:30 UTC. Usa `VACUUM INTO`, que gera uma cópia consistente com o serviço no ar, já verificada, e apaga as cópias com mais de 14 dias.
  `systemctl list-timers red-backup.timer` · `journalctl -u red-backup -n 20`
- Manual: `runuser -u red -- /opt/red/atual/red backup /var/backups/red/manual-$(date -u +%Y%m%dT%H%M%SZ).db`
- Fora do VPS (recomendado, ainda não automatizado): `scp vps:/var/backups/red/red-*.db ./backups/`
- **Validar antes de restaurar**, sem tocar no banco em uso:
  ```bash
  runuser -u red -- /opt/red/atual/red verificar /var/backups/red/red-AAAAMMDDTHHMMSSZ.db
  # ok: esquema v2, N contas extras, N edições, N revisões ...   /   no ar: ed_... revisão N ... etag "..."
  ```
- **Restaurar** (o banco atual fica guardado, nada é apagado):
  ```bash
  systemctl stop red
  mkdir -p /var/lib/red/antes-restauro-$(date -u +%s) && mv /var/lib/red/red.db* "$_"/
  install -o red -g red -m 640 /var/backups/red/red-AAAAMMDDTHHMMSSZ.db /var/lib/red/red.db
  systemctl start red && curl -fsS http://127.0.0.1:8787/saude
  ```

## Logs e saúde

- `journalctl -u red -f`: inicialização, migrações, uma linha por requisição (método, caminho, status, latência), logins aceitos e recusados (IP e usuário), publicações e criação/revogação de credenciais. **Cabeçalhos, cookies, tokens e senhas nunca vão para o log.**
- O Caddy (≥ 2.7) já mascara `Authorization` e `Cookie` nos logs de acesso. Não ative `log_credentials`.
- Saúde: `GET /saude` → `{"ok":true}` (`503` se o banco não responder). O serviço sobe sozinho após reboot (`systemctl is-enabled red`) e reinicia em caso de falha.

## Segurança em uma linha cada

Porta só em `127.0.0.1` · cookie `__Host-` HttpOnly, Secure, SameSite=Strict, 30 dias · token CSRF em toda escrita e corpo JSON obrigatório · 5 erros de login a cada 15 min por IP → `429` (contador em memória, zera ao reiniciar) · senhas argon2id · tokens de sessão e de leitura guardados como SHA-256 · CSP com hash nos scripts do painel · conteúdo editorial renderizado como texto.

## Testes locais (Windows + Docker)

```bash
docker build --output type=local,dest=dist .   # build + testes unitários Rust
bash testes/servidor-local.sh                  # sobe dist/ com banco novo em 127.0.0.1:8787
RED_USUARIO=felipe RED_SENHA="$(cat testes/.senha-editor-local)" RED_REINICIAR="docker restart red-teste" python -I testes/e2e.py
bash testes/backup-restauro.sh
```

Resultados da última execução: `testes/resultado-e2e-local.txt` e `testes/resultado-backup-local.txt`.

## Verificações pendentes no VPS

Ainda não executadas, porque eu não tive acesso ao VPS:

- [ ] `inspecionar.sh`: arquitetura, Caddy em systemd ou em Docker, porta 8787 livre
- [ ] `publicar.sh` de ponta a ponta (useradd, units, troca, saúde)
- [ ] certificado HTTPS emitido para o subdomínio e painel abrindo no domínio real
- [ ] login, publicação e `curl` 200 → 304 pelo domínio real
- [ ] `systemctl reboot` → serviço e timer de pé
- [ ] primeiro backup do timer e `verificar` no arquivo gerado
