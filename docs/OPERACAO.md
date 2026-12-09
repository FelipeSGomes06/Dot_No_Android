# Operar o Red

```
navegador / Red ──▶ 127.0.0.1:8787  red (um binário Rust)
celular (Android) ─▶    ├─ painel estático  /
                        ├─ API do editor    /api/editor/*   (cookie ou Bearer de sessão)
                        ├─ API de leitura   /api/v1/edicao  (Bearer, Android)
                        └─ SQLite           $RED_BANCO
```

O servidor é um binário só (`dist/red`) mais a pasta do painel (`dist/painel/`). Ele escuta só em `127.0.0.1`: para abrir na internet, ponha um proxy reverso com HTTPS na frente (Caddy, nginx etc.) e nunca exponha a porta 8787 diretamente.

| Variável | Padrão | O que é |
|---|---|---|
| `RED_ENDERECO` | `127.0.0.1:8787` | endereço em que o servidor escuta |
| `RED_BANCO` | `/var/lib/red/red.db` | arquivo do banco SQLite |
| `RED_PAINEL` | `<pasta do binário>/painel` | pasta do painel estático |

Senhas e tokens só existem como hash no banco. Não há segredo em arquivo, variável de ambiente ou Git.

Nos comandos abaixo, `red` é o binário. No servidor local de teste (`testes/servidor-local.sh`), rode-os com `docker exec red-teste /app/red ...`.

## Acesso do editor

```bash
red editor felipe        # gera a senha e a mostra uma vez
```

**Recuperar o acesso**: rode o mesmo comando. Ele gera uma senha nova e encerra todas as sessões abertas.

## Publicar pela API (Dot)

O Dot publica com `curl`, sem navegador: entra com usuário e senha em modo API, recebe um token e manda esse token em cada pedido. É a mesma sessão do painel (30 dias, ou até o logout), sem cookie e sem token CSRF. O passo a passo completo, escrito para o Dot, está em [DOT_PUBLICAR.md](DOT_PUBLICAR.md).

No PowerShell use `curl.exe` (o `curl` do PowerShell é outro comando) e mande o JSON por arquivo, com `-d '@arquivo.json'` entre aspas simples (sem aspas, o PowerShell lê `@` como outra coisa). Salve os arquivos em UTF-8 sem BOM.

1. **Login.** `login.json` = `{"usuario":"felipe","senha":"...","modo":"api"}`:
   ```powershell
   $RED = "https://endereco-do-red"
   $TOKEN = (curl.exe -s -X POST "$RED/api/editor/login" -H "Content-Type: application/json" -d '@login.json' | ConvertFrom-Json).token
   $AUTH = "Authorization: Bearer $TOKEN"
   ```
2. **Criar a edição.** Responde `201` com `id` e `versao` (1):
   ```powershell
   curl.exe -s -X POST "$RED/api/editor/edicoes" -H $AUTH
   ```
3. **Salvar.** `edicao.json` = `{"versao":1,"manchete_id":"mat_...","materias":[...]}`. Cada matéria: `id` (`mat_` + 16 hex), `titulo`, `chamada`, `resumo`, `categoria` (`ia`, `hardware` ou `f1`), `status` (`rumor` ou `confirmado`), `fonte` `{"nome","url"}`. A resposta traz a `versao` nova:
   ```powershell
   curl.exe -s -X PUT "$RED/api/editor/edicoes/ed_xxxxxxxxxxxxxxxx" -H $AUTH -H "Content-Type: application/json" -d '@edicao.json'
   ```
4. **Publicar** com a versão devolvida pelo salvar. `publicar.json` = `{"versao":2}`:
   ```powershell
   curl.exe -s -X POST "$RED/api/editor/edicoes/ed_xxxxxxxxxxxxxxxx/publicar" -H $AUTH -H "Content-Type: application/json" -d '@publicar.json'
   ```
5. **Sair** (opcional): `curl.exe -s -X POST "$RED/api/editor/logout" -H $AUTH` apaga a sessão.

| Resposta | O que fazer |
|---|---|
| `401` | Token vencido, apagado ou inválido: faça o login de novo. |
| `409` | Versão desatualizada: leia a edição de novo (`GET /api/editor/edicoes/<id>`) e reenvie com a `versao` atual. |
| `422` | Campo inválido: `campos` diz qual. |
| `404` | Edição inexistente ou de outra conta. |

Para tirar o acesso do Dot: rode `red editor felipe` de novo (troca a senha e apaga todas as sessões, inclusive os tokens da API).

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
red conta criar "João"                                   # mostra o id cta_...
red editor dot-joao cta_xxxxxxxxxxxxxxxx                 # login do editor da conta
red leitura criar "Celular do João" cta_xxxxxxxxxxxxxxxx
red conta listar
```

`red editor <usuario>` sem o segundo argumento cria um administrador se o usuário for novo e mantém o papel de um usuário existente (serve para trocar a senha). `red editor <usuario> admin` promove a administrador. Para cortar o acesso de um amigo: revogue as credenciais da conta e troque a senha do editor dela.

## Credencial do Android

A credencial lê a conta escolhida no seletor do topo do painel (para o administrador) ou a conta do editor. No painel, abra **Credenciais**, informe o nome do aparelho, clique em **Criar credencial** e depois em **Copiar token**. Para revogar, use **Revogar**. Pelo terminal:

```bash
red leitura criar "Pixel do Felipe"
red leitura listar
red leitura revogar lei_xxxxxxxxxxxxxxxx
```

O contrato está em [CONTRATO_ANDROID.md](CONTRATO_ANDROID.md).

## Ponte Minecraft (Dotopia)

Deixa o Dot conversar e jogar no Minecraft de uma conta sem estar no PC do jogador. O mod Dotopia, no PC, abre uma conexão de saída para o Red e busca os pedidos; o Dot chama o Red com o mesmo token de editor que usa para publicar. Nenhuma porta do PC fica aberta.

1. Crie a credencial de ponte da conta (o token `redp_…` aparece uma vez só):
   ```bash
   red ponte criar "PC do Felipe"                  # conta principal
   red ponte criar "PC do amigo" cta_xxxxxxxxxxxxxxxx
   red ponte listar
   red ponte revogar pon_xxxxxxxxxxxxxxxx
   red ponte compartilhar pon_xxxxxxxxxxxxxxxx cta_xxxxxxxxxxxxxxxx      # o Dot do amigo também joga no seu mundo
   red ponte descompartilhar pon_xxxxxxxxxxxxxxxx cta_xxxxxxxxxxxxxxxx   # corta esse acesso
   ```
   Um editor também cria pela API: `POST /api/editor/pontes {"nome": "..."}` (lista em `GET`, revoga em `POST /api/editor/pontes/{id}/revogar`). O editor de um amigo só cria e vê as da conta dele. Compartilhar pela API: `POST /api/editor/pontes/{id}/compartilhar {"conta": "cta_..."}` (e `/descompartilhar`), só para quem administra a ponte.
2. No PC do jogador, em `.minecraft\config\dotopia.json`: `"ponte": {"url": "https://<este servidor>", "token": "redp_..."}`. Reinicie o jogo.
3. O Dot chama `https://<este servidor>/api/editor/minecraft/v1/session`, `/v1/events` e `/v1/actions` com `Authorization: Bearer <token de editor>`. O administrador escolhe a conta com `?conta=`. Sem escolher, o Dot cai na ponte ligada da própria conta; se não houver, numa compartilhada com ela. `GET /api/editor/minecraft/pontes` lista as pontes que o Dot alcança e quais estão ligadas; `?ponte=pon_...` escolhe uma (`404 ponte_inexistente` se não for dele nem compartilhada com ele). O guia do Dot está no repositório Dotopia, em `docs/DOT_MINECRAFT.md`.

Jogando juntos: quem hospeda o mundo (single-player aberto para LAN) cria a ponte e compartilha com a conta de cada amigo. Os Dots aparecem no chat como `[Dot]` (conta principal) e `[Dot de <nome da conta>]`.

Como funciona: cada credencial de ponte (um PC) tem uma fila em memória. O pedido do Dot espera até `wait_ms` + 15 s pela resposta do PC (`504 ponte_sem_resposta` se não vier); sem o PC buscar pedidos há mais de 60 s, o Dot recebe `503 ponte_offline`; mais de 64 pedidos em curso por ponte → `429 ponte_cheia`. Só passam `GET v1/session`, `GET v1/events` e `POST v1/actions`, com corpo de até 16 KB. Reiniciar o serviço só derruba os pedidos em curso.

Proxy: os long polls duram até 40 s. O Caddy não corta; no nginx deixe `proxy_read_timeout` em 60 s ou mais (o padrão já é 60 s).

## Atualizar e voltar atrás

Atualizar é trocar `red` e `painel/` pelos novos (de `docker build --output type=local,dest=dist .`) e reiniciar. Faça um `red backup` antes.

As migrações (`backend/migrations/`) são **só aditivas**. Por isso o binário anterior roda sobre o esquema novo e voltar atrás não exige restaurar o banco. Ao subir, o binário registra um aviso se o banco estiver numa versão mais nova do que ele conhece. **Atenção ao voltar para antes da migração 2 (contas):** o binário antigo não conhece contas. Os editores dos amigos passariam a ver e publicar tudo, e todas as credenciais leriam a última publicação de qualquer conta. Antes disso, troque a senha dos editores dos amigos (`red editor <usuario>`) ou restaure o backup feito antes da atualização.

## Backup e restauração

- **Fazer**: `red backup caminho/red-AAAAMMDDTHHMMSSZ.db`. Usa `VACUUM INTO`, que gera uma cópia consistente com o serviço no ar, já verificada.
- **Validar antes de restaurar**, sem tocar no banco em uso:
  ```bash
  red verificar caminho/red-AAAAMMDDTHHMMSSZ.db
  # ok: esquema v2, N contas extras, N edições, N revisões ...   /   no ar: ed_... revisão N ... etag "..."
  ```
- **Restaurar**: pare o servidor, guarde o banco atual (`red.db`, `red.db-wal`, `red.db-shm`) numa pasta à parte, copie o backup para o lugar de `red.db` e suba de novo. Confira com `GET /saude`.

O ensaio completo está em `testes/backup-restauro.sh`.

## Logs e saúde

- O servidor registra inicialização, migrações, uma linha por requisição (método, caminho, status, latência), logins aceitos e recusados (IP e usuário), publicações e criação/revogação de credenciais. **Cabeçalhos, cookies, tokens e senhas nunca vão para o log.** Nível com `RUST_LOG` (ex.: `RUST_LOG=info`).
- Se usar proxy na frente, não deixe ele registrar `Authorization` e `Cookie` (o Caddy ≥ 2.7 já mascara; não ative `log_credentials`).
- Saúde: `GET /saude` → `{"ok":true}` (`503` se o banco não responder).

## Segurança em uma linha cada

Porta só em `127.0.0.1` · cookie `__Host-` HttpOnly, Secure, SameSite=Strict, 30 dias · token CSRF em toda escrita com cookie (Bearer da API não precisa: o navegador não o envia sozinho) e corpo JSON obrigatório · 5 erros de login a cada 15 min por IP → `429` (contador em memória, zera ao reiniciar) · senhas argon2id · tokens de sessão, de leitura e de ponte guardados como SHA-256 · ponte Minecraft só com conexão de saída do PC e lista fixa de rotas · CSP com hash nos scripts do painel · conteúdo editorial renderizado como texto.

## Testes locais (Windows + Docker)

```bash
docker build --output type=local,dest=dist .   # build + testes unitários Rust
bash testes/servidor-local.sh                  # sobe dist/ com banco novo em 127.0.0.1:8787
RED_USUARIO=felipe RED_SENHA="$(cat testes/.senha-editor-local)" RED_REINICIAR="docker restart red-teste" python -I testes/e2e.py
bash testes/backup-restauro.sh
```

Resultados da última execução: `testes/resultado-e2e-local.txt` e `testes/resultado-backup-local.txt`.
