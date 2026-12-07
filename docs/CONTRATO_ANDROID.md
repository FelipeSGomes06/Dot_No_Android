# Contrato de leitura do Red para o Android: `GET /api/v1/edicao`

Versão do contrato: **1**. Este documento é a referência combinada entre o servidor e o app.

O widget só lê. Ele não publica, não edita e não acessa o painel.

## Requisição

```
GET https://red.SEU-DOMINIO/api/v1/edicao
Authorization: Bearer <credencial de leitura>
If-None-Match: "<etag guardado>"      (opcional; omitir na primeira consulta)
```

- **Credencial de leitura**: texto opaco no formato `redl_` + 64 dígitos hexadecimais. Ela é criada no painel, em **Credenciais → Criar credencial**, e aparece **uma única vez**. Cada aparelho recebe a sua, e ela pode ser revogada a qualquer momento. A credencial pertence a uma **conta** (a principal ou a de um amigo) e só recebe a última edição publicada nessa conta. O app não precisa saber de qual conta ela é.
- O app guarda a credencial no Android Keystore (por exemplo, `EncryptedSharedPreferences`). **Nunca** a embuta no APK nem em código. A credencial de editor (usuário e senha do painel) nunca vai para o app.
- Use somente HTTPS.

## Respostas

| Status | Quando | Corpo |
|---|---|---|
| `200 OK` | Primeira consulta, ou o ETag enviado não é o atual | JSON da edição, cabeçalho `ETag` |
| `304 Not Modified` | `If-None-Match` igual ao ETag atual **e** credencial válida | vazio. O cabeçalho `ETag` volta igual |
| `401 Unauthorized` | Credencial ausente, inválida ou **revogada** (verificada **antes** do ETag) | erro JSON e `WWW-Authenticate: Bearer realm="red"` |
| `404 Not Found` | Caminho errado em `/api/...` | erro JSON (`rota_inexistente`) |
| `500` | Falha interna | erro JSON (`interno`) |
| `502`/`503`/`504` | Proxy ou serviço fora do ar | **pode não ser JSON** |

Cabeçalhos de cache das respostas `200` e `304`: `Cache-Control: private, no-cache` e `Vary: Authorization`. Nenhum cache compartilhado (CDN ou proxy) guarda o conteúdo. O app pode guardá-lo, mas deve revalidar antes de considerá-lo atual.

### Formato de erro (todas as respostas de erro em JSON)

```json
{"erro":"credencial_invalida","mensagem":"Credencial de leitura ausente, inválida ou revogada.","campos":[]}
```

`erro` é um código estável, para usar na lógica do app. `mensagem` é um texto em pt-BR para log ou para exibir. `campos` fica sempre vazio nesta rota.

## Corpo `200`

JSON compacto, em UTF-8. Este exemplo é **real**: foi capturado no teste local (`testes/exemplo-edicao.json`, dados de demonstração):

```json
{"versao_contrato":1,"edicao":{"id":"ed_45b699576584b057","revisao":1,"publicada_em":"2026-12-03T21:00:23Z","manchete_id":"mat_0000000000000001","materias":[{"id":"mat_0000000000000001","titulo":"Demo: laboratório fictício testa modelo que escreve fofoca","chamada":"Ouvi nos corredores: vem modelo novo aí!","resumo":"Resumo de demonstração: Demo: laboratório fictício testa modelo que escreve fofoca.","categoria":"ia","status":"rumor","fonte":{"nome":"Exemplo News","url":"https://example.com/x"}},{"id":"mat_0000000000000002","titulo":"Demo: equipe fictícia confirma assoalho novo","chamada":"Na F1, assoalho novo é felicidade.","resumo":"Resumo de demonstração: Demo: equipe fictícia confirma assoalho novo.","categoria":"f1","status":"confirmado","fonte":{"nome":"Exemplo News","url":"https://example.org/f1"}}]}}
```

### Estado inicial (nada publicado ainda)

```json
{"versao_contrato":1,"edicao":null}
```

Status `200`, com ETag próprio (o `304` funciona igual). **`edicao: null` significa apenas "ainda não houve publicação"**: o widget mostra o Red sem notícia. Nunca é erro.

### Campos

| Campo | Tipo | Regra |
|---|---|---|
| `versao_contrato` | inteiro | `1`. Mudanças incompatíveis sobem o número e ganham `/api/v2/...`; a v1 continua no ar durante a transição. |
| `edicao` | objeto ou `null` | `null` só no estado inicial. |
| `edicao.id` | string | `ed_` + 16 hex minúsculos (`^ed_[0-9a-f]{16}$`). Trate como opaco. |
| `edicao.revisao` | inteiro ≥ 1 | Aumenta a cada nova publicação **da mesma edição**. Uma edição nova recomeça em 1. |
| `edicao.publicada_em` | string | UTC, RFC 3339 com precisão de segundos, sempre com `Z`: `AAAA-MM-DDTHH:MM:SSZ`. |
| `edicao.manchete_id` | string | ID de **uma das** matérias da lista. A manchete não precisa ser a primeira. |
| `edicao.materias` | array (1 a 12) | **A ordem é editorial**: desenhe nessa ordem. |
| `materias[].id` | string | `mat_` + 16 hex minúsculos (`^mat_[0-9a-f]{16}$`). Opaco e estável entre revisões da mesma edição. |
| `materias[].titulo` | string | 1 a 120 caracteres. |
| `materias[].chamada` | string | 1 a 180 caracteres, na voz do Red (fala do personagem no widget). |
| `materias[].resumo` | string | 1 a 1200 caracteres; pode conter `\n`. |
| `materias[].categoria` | string | `"ia"`, `"hardware"` ou `"f1"`. Rótulos: IA, Hardware, F1. |
| `materias[].status` | string | `"rumor"` ou `"confirmado"`. **Rumor exige selo visível** no widget. |
| `materias[].fonte.nome` | string | 1 a 80 caracteres. |
| `materias[].fonte.url` | string | URL absoluta `http://` ou `https://` (validada e normalizada no servidor), até 2000 caracteres. Abra com `Intent.ACTION_VIEW`. |

Contagens em caracteres Unicode. Os textos chegam sem espaços nas pontas.

**Valores opcionais:** na v1, nenhum campo dentro de `edicao` é opcional nem nulo. Todos estão sempre presentes.

**Compatibilidade:** o app **deve ignorar campos desconhecidos**, porque campos novos podem entrar sem mudar `versao_contrato`. Se chegar uma `categoria` ou um `status` desconhecido, mostre um rótulo neutro em vez de falhar. A remoção ou a mudança de significado de um campo só acontece em `/api/v2`.

**Texto puro:** todo conteúdo editorial é texto. Não interprete HTML nem Markdown.

## ETag e uso offline

- O ETag é opaco e entre aspas (ex.: `"f5ce9515c3525a020d185dd1e52dea50"`). Para a mesma publicação, é **sempre o mesmo**, não importa o horário da consulta nem reinícios do servidor (o corpo fica guardado byte a byte no momento da publicação).
- Guarde **corpo + ETag** juntos. Na consulta seguinte, envie `If-None-Match`. Com `304`, mantenha o cache. Com `200`, troque corpo e ETag de uma vez.
- Rascunhos nunca aparecem aqui. Uma edição só muda depois que o editor clica em **Publicar**.
- Sem rede, desenhe a última edição guardada. Mostrar o Red de manhã ou de pijama é decisão **local** do app, pelo relógio do aparelho. O servidor não participa dessa lógica e não muda o ETag por horário.
- Sugestão de frequência: a cada 30–60 min com WorkManager, mais ao abrir o app. Em `5xx` ou falha de rede, use backoff exponencial. Em `401`, **pare de tentar** e peça uma nova credencial (ela foi revogada ou digitada errado).

## Exemplos com `curl` (credencial fictícia)

Primeira consulta:

```bash
curl -i https://red.exemplo.com.br/api/v1/edicao \
  -H 'Authorization: Bearer redl_0000000000000000000000000000000000000000000000000000000000000000'
```

```
HTTP/1.1 200 OK
content-type: application/json; charset=utf-8
etag: "f5ce9515c3525a020d185dd1e52dea50"
cache-control: private, no-cache
vary: Authorization

{"versao_contrato":1,"edicao":{...}}
```

Revalidação:

```bash
curl -i https://red.exemplo.com.br/api/v1/edicao \
  -H 'Authorization: Bearer redl_0000000000000000000000000000000000000000000000000000000000000000' \
  -H 'If-None-Match: "f5ce9515c3525a020d185dd1e52dea50"'
```

```
HTTP/1.1 304 Not Modified
etag: "f5ce9515c3525a020d185dd1e52dea50"
cache-control: private, no-cache
vary: Authorization
```

Sem credencial, ou com credencial revogada, mesmo com o ETag certo:

```
HTTP/1.1 401 Unauthorized
www-authenticate: Bearer realm="red"
cache-control: no-store

{"campos":[],"erro":"credencial_invalida","mensagem":"Credencial de leitura ausente, inválida ou revogada."}
```

(Os cabeçalhos acima foram copiados do servidor de teste; o domínio e o token são fictícios.)

## Provisionar um aparelho

1. No painel: **Credenciais → Nome do aparelho → Criar credencial → Copiar token**.
2. No app: tela de configuração com dois campos, endereço (`https://red.SEU-DOMINIO`) e token.
3. Aparelho perdido: no painel, **Revogar**. A próxima consulta desse aparelho recebe `401`, e os outros aparelhos não são afetados.

Pelo terminal do VPS (alternativa): `runuser -u red -- /opt/red/atual/red leitura criar "Pixel do Felipe"`.
