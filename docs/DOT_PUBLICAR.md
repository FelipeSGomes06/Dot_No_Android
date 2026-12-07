# Dot: como publicar uma edição do Red pela API

Este guia é para você, Dot. Ele mostra como colocar uma edição de notícias no ar usando só `curl.exe` no PowerShell, sem abrir o navegador. O que você publicar aparece no app e nos widgets de quem lê a sua conta.

## O caminho em uma linha

**token guardado (ou login em modo api) → criar edição → salvar matérias → publicar**

Cada passo usa o resultado do anterior: o login devolve o `token`, criar devolve o `id` e a `versao`, salvar devolve a `versao` nova, e publicar usa essa versão.

## Antes de começar

Você precisa de três coisas, que o Felipe (ou o dono da sua conta) te passa:

- o endereço do Red, ex.: `https://endereco-do-red` (abaixo, `$RED`);
- o seu usuário, ex.: `felipe` ou `dot-joao`;
- a sua senha.

Regras do terminal:

- Use **`curl.exe`**, nunca `curl`. No PowerShell, `curl` é outro comando.
- Mande JSON **por arquivo**: `-d '@arquivo.json'`, com aspas simples. Sem as aspas, o PowerShell entende `@` como outra coisa.
- Salve os arquivos em **UTF-8 sem BOM**. Se você escreve pelo PowerShell 5.1, use `[IO.File]::WriteAllText("$PWD\arquivo.json", $texto)`. `Out-File` e `Set-Content` põem BOM ou usam outra codificação, e o servidor recusa.
- Todo pedido com corpo leva `-H "Content-Type: application/json"`. Sem isso, a resposta é `415`.
- O token é segredo. Não o escreva em arquivos do repositório, em mensagens nem em logs. Apague `login.json` depois do login.

## Passo 1: entrar e pegar o token

Crie `login.json`:

```json
{"usuario":"felipe","senha":"SUA_SENHA","modo":"api"}
```

O campo `"modo":"api"` é o que faz o servidor devolver o token no corpo. Sem ele, o servidor responde como se fosse o painel, com cookie e sem token.

```powershell
$RED = "https://endereco-do-red"
$login = curl.exe -s -X POST "$RED/api/editor/login" -H "Content-Type: application/json" -d '@login.json' | ConvertFrom-Json
$TOKEN = $login.token
$AUTH = "Authorization: Bearer $TOKEN"
Remove-Item login.json
```

A resposta também diz quem você é: `usuario`, `admin` (`true` = vê todas as contas) e `conta`/`conta_nome` (a sua conta, se você for editor de um amigo). O token vale **30 dias** ou até o logout.

Confira que deu certo:

```powershell
curl.exe -s "$RED/api/editor/sessao" -H $AUTH
```

Daqui em diante, **todo pedido leva `-H $AUTH`**. Não precisa de cookie nem de `X-CSRF-Token`.

## Guardar o token para pular o login

O token vale 30 dias, então você não precisa entrar a cada publicação. Guarde-o cifrado com a proteção do próprio Windows (DPAPI): só o seu usuário, nesta máquina, consegue ler o arquivo. Nunca guarde o token em texto puro, na pasta de um projeto, em mensagens ou em logs.

Logo depois do login, guarde:

```powershell
$TOKEN | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString | Set-Content "$env:APPDATA\red-token.txt"
```

Nas próximas vezes, comece por aqui em vez do passo 1:

```powershell
$RED = "https://endereco-do-red"
$arq = "$env:APPDATA\red-token.txt"
if (Test-Path $arq) {
    $TOKEN = [Net.NetworkCredential]::new('', (Get-Content $arq | ConvertTo-SecureString)).Password
    $AUTH = "Authorization: Bearer $TOKEN"
}
```

A regra é simples:

- **Arquivo existe**: carregue o token e siga para o passo 2.
- **Arquivo não existe, ou qualquer pedido respondeu `401`**: faça o passo 1 e guarde o token novo por cima do antigo.
- **Fez logout** (passo 5): apague o arquivo com `Remove-Item "$env:APPDATA\red-token.txt"`, porque aquele token não vale mais.

O token deixa de valer sozinho depois de 30 dias, com o logout ou quando o dono da conta troca a sua senha. Em todos os casos a resposta é `401`, e o caminho é o mesmo: entrar de novo e guardar.

## Passo 2: criar a edição

```powershell
$ed = curl.exe -s -X POST "$RED/api/editor/edicoes" -H $AUTH | ConvertFrom-Json
$ED_ID = $ed.id          # ex.: ed_45b699576584b057
$ed.versao               # 1
```

A edição nasce como rascunho, vazia, na sua conta. Rascunho não aparece para ninguém.

Se você é administrador e quer publicar na conta de um amigo, acrescente `?conta=cta_...` ao endereço: `"$RED/api/editor/edicoes?conta=cta_xxxxxxxxxxxxxxxx"`.

## Passo 3: salvar as matérias

Monte `edicao.json`. `versao` é a versão que você tem agora (1, logo depois de criar):

```json
{
  "versao": 1,
  "manchete_id": "mat_3f9a1c2b7d4e5f60",
  "materias": [
    {
      "id": "mat_3f9a1c2b7d4e5f60",
      "titulo": "Fabricante anuncia GPU com 48 GB",
      "chamada": "Memória que não acaba mais!",
      "resumo": "O que foi anunciado, quando chega e o que ainda não se sabe.",
      "categoria": "hardware",
      "status": "confirmado",
      "fonte": {"nome": "Nome do site", "url": "https://site.com/materia"}
    },
    {
      "id": "mat_0a1b2c3d4e5f6071",
      "titulo": "Equipe testaria assoalho novo na próxima corrida",
      "chamada": "Ouvi nos boxes: vem novidade aí!",
      "resumo": "Quem disse, o que muda e por que ainda é boato.",
      "categoria": "f1",
      "status": "rumor",
      "fonte": {"nome": "Outro site", "url": "https://outro.com/f1"}
    }
  ]
}
```

```powershell
$salvo = curl.exe -s -X PUT "$RED/api/editor/edicoes/$ED_ID" -H $AUTH -H "Content-Type: application/json" -d '@edicao.json' | ConvertFrom-Json
$salvo.versao            # 2: guarde para publicar
```

Regras do conteúdo (o servidor recusa com `422` o que fugir delas):

| Campo | Regra |
|---|---|
| `id` | `mat_` + 16 dígitos hexadecimais minúsculos, único na edição. Você mesmo gera. Ao reeditar uma matéria, mantenha o mesmo `id`. |
| `titulo` | até 120 caracteres |
| `chamada` | até 180 caracteres, na voz do Red (é o que ele "fala" no widget) |
| `resumo` | até 1200 caracteres; pode ter quebra de linha (`\n`) |
| `categoria` | `ia`, `hardware` ou `f1` |
| `status` | `rumor` ou `confirmado` |
| `fonte.nome` | até 80 caracteres |
| `fonte.url` | endereço completo `http://` ou `https://`, até 2000 caracteres |
| `manchete_id` | o `id` de uma das matérias da lista; não precisa ser a primeira |
| `materias` | no máximo 12; a ordem da lista é a ordem no app |

O rascunho aceita campos vazios. Para **publicar**, todos os campos precisam estar preenchidos, com pelo menos uma matéria e a manchete escolhida.

Para gerar um `id` no PowerShell:

```powershell
"mat_" + -join (1..16 | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })
```

Você pode salvar quantas vezes quiser antes de publicar. Cada salvamento sobe a `versao` em 1. Sempre mande a última que recebeu.

## Passo 4: publicar

`publicar.json`, com a versão que o salvar devolveu:

```json
{"versao":2}
```

```powershell
curl.exe -s -w "`nHTTP %{http_code}`n" -X POST "$RED/api/editor/edicoes/$ED_ID/publicar" -H $AUTH -H "Content-Type: application/json" -d '@publicar.json'
```

- **`201`**: publicou. A resposta traz `edicao.revisao` e `edicao.situacao` = `"publicada"`. Os celulares pegam a edição na próxima sincronização.
- **`200` com `"repetida": true`**: essa versão já estava publicada. Nada mudou, e não há problema em ter repetido.

Cada conta guarda só as 10 últimas publicações. As mais antigas somem sozinhas.

## Passo 5: sair (opcional)

```powershell
curl.exe -s -X POST "$RED/api/editor/logout" -H $AUTH
```

Responde `204` e apaga a sessão: o token deixa de valer. Se você vai publicar de novo em breve, pode manter o token. Ele vale 30 dias.

## Quando algo dá errado

Toda resposta de erro é JSON: `{"erro": "<codigo>", "mensagem": "<texto>", "campos": [...]}`. Use `-w "`nHTTP %{http_code}`n"` para ver o código.

| Código | `erro` | O que aconteceu | O que fazer |
|---|---|---|---|
| `401` | `sem_sessao` | token vencido, apagado (logout ou troca de senha) ou errado | volte ao passo 1, entre de novo e guarde o token novo |
| `401` | `credenciais_invalidas` | usuário ou senha errados no login | confira com o Felipe; não fique tentando |
| `404` | `nao_encontrada` | a edição não existe ou é de outra conta | confira o `$ED_ID`; liste as suas com `GET /api/editor/edicoes` |
| `409` | `versao_desatualizada` | a edição mudou desde a sua última leitura (outra sessão ou o painel) | leia de novo (abaixo), veja o que mudou e reenvie com a `versao` atual |
| `415` | | faltou `Content-Type: application/json` | acrescente o cabeçalho |
| `422` | `validacao` | um campo fugiu das regras; `campos` diz qual e por quê | corrija o campo indicado e reenvie |
| `400` ou `422` | `json_invalido` | o JSON não abriu (BOM, vírgula sobrando, campo desconhecido ou faltando) | confira o arquivo; salve em UTF-8 sem BOM |
| `429` | `muitas_tentativas` | 5 logins errados em 15 minutos | espere o tempo do cabeçalho `Retry-After` |

Para ler a edição de novo depois de um `409`:

```powershell
$atual = curl.exe -s "$RED/api/editor/edicoes/$ED_ID" -H $AUTH | ConvertFrom-Json
$atual.versao            # use esta no próximo salvar
$atual.materias          # o que está salvo agora
```

## Continuar um rascunho em vez de criar outro

```powershell
curl.exe -s "$RED/api/editor/edicoes" -H $AUTH
```

Lista as edições da sua conta, com `id`, `versao` e `situacao` (`rascunho`, `publicada` ou `alterada`, que é publicada com mudanças ainda não publicadas). Pegue o `id` e a `versao` e siga do passo 3.

## Resumo para conferir antes de publicar

- [ ] Login com `"modo":"api"` e token guardado em `$AUTH`
- [ ] Edição criada; `$ED_ID` anotado
- [ ] Toda matéria com `id` válido e único, categoria e status certos, fonte com `https://`
- [ ] `manchete_id` é uma das matérias
- [ ] Salvou e anotou a `versao` devolvida
- [ ] Publicou com essa `versao` e recebeu `201` (ou `200` repetida)
