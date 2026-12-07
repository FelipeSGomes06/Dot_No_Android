"""Testes ponta a ponta do servidor Red, contra um processo real.

Uso:
  RED_URL=http://127.0.0.1:8787 RED_USUARIO=felipe RED_SENHA=... \
  RED_REINICIAR="docker restart red-teste" python -I testes/e2e.py

Espera um banco novo (sem publicações). Só biblioteca padrão. Grava em testes/:
  exemplo-edicao.json  (JSON real servido em /api/v1/edicao)
O limite de login é testado por último: depois dele o IP fica bloqueado por 15 min.
"""

import http.client
import json
import os
import subprocess
import sys
import threading
import time
from urllib.parse import urlparse

URL = urlparse(os.environ.get("RED_URL", "http://127.0.0.1:8787"))
USUARIO = os.environ["RED_USUARIO"]
SENHA = os.environ["RED_SENHA"]
REINICIAR = os.environ.get("RED_REINICIAR")
AQUI = os.path.dirname(os.path.abspath(__file__))

falhas = 0


def req(metodo, caminho, corpo=None, headers=None):
    c = http.client.HTTPConnection(URL.hostname, URL.port or 80, timeout=15)
    h = dict(headers or {})
    dados = None
    if corpo is not None:
        dados = json.dumps(corpo).encode()
        h["content-type"] = "application/json"
    c.request(metodo, caminho, body=dados, headers=h)
    r = c.getresponse()
    b = r.read()
    c.close()
    return r.status, {k.lower(): v for k, v in r.getheaders()}, b


def js(b):
    return json.loads(b) if b else None


def ok(cond, texto):
    global falhas
    print(("  ok   " if cond else "  FALHA ") + texto)
    if not cond:
        falhas += 1


def secao(t):
    print(f"\n== {t}")


def mat(i, titulo, categoria, status, chamada="Chamada", url="https://example.com/x"):
    return {
        "id": f"mat_{i:016x}",
        "titulo": titulo,
        "chamada": chamada,
        "resumo": f"Resumo de demonstração: {titulo}.",
        "categoria": categoria,
        "status": status,
        "fonte": {"nome": "Exemplo News", "url": url},
    }


secao("Saúde e painel")
s, h, b = req("GET", "/saude")
ok(s == 200 and js(b) == {"ok": True}, "GET /saude -> 200 {ok:true}")
s, h, b = req("GET", "/edicao/qualquer")
ok(s == 200 and b"content-security-policy" in b and h.get("x-frame-options") == "DENY", "rota do painel serve 200.html com CSP e X-Frame-Options")
s, h, b = req("GET", "/api/nao-existe")
ok(s == 404 and js(b)["erro"] == "rota_inexistente", "rota /api desconhecida -> 404 JSON (não o painel)")

secao("Leitura sem credencial / estado inicial")
s, h, b = req("GET", "/api/v1/edicao")
ok(s == 401 and "bearer" in h.get("www-authenticate", "").lower(), "sem credencial -> 401 com WWW-Authenticate: Bearer")
s, h, b = req("GET", "/api/v1/edicao", headers={"authorization": "Bearer redl_inventado"})
ok(s == 401, "token inventado -> 401")

secao("Login do editor")
s, h, b = req("POST", "/api/editor/login", {"usuario": USUARIO, "senha": "errada"})
ok(s == 401 and js(b)["erro"] == "credenciais_invalidas", "senha errada -> 401")
s, h, b = req("POST", "/api/editor/login", None, headers={"content-type": "text/plain"})
ok(s in (400, 415), f"login sem JSON -> {s} (formulário entre sites não consegue enviar)")
s, h, b = req("POST", "/api/editor/login", {"usuario": USUARIO, "senha": SENHA})
cookie = h.get("set-cookie", "")
ok(s == 200 and js(b)["usuario"] == USUARIO, "login correto -> 200")
ok("token" not in js(b), "login sem modo não devolve o token no corpo (só no cookie)")
ok(all(x in cookie for x in ("__Host-red_sessao=", "HttpOnly", "Secure", "SameSite=Strict", "Max-Age=2592000")), "cookie __Host-, HttpOnly, Secure, SameSite=Strict, 30 dias")
CSRF = js(b)["csrf"]
SESSAO = {"cookie": cookie.split(";")[0]}
ED = {**SESSAO, "x-csrf-token": CSRF}

s, h, b = req("POST", "/api/editor/edicoes", headers=SESSAO)
ok(s == 403 and js(b)["erro"] == "csrf", "escrita sem token CSRF -> 403")
s, h, b = req("POST", "/api/editor/edicoes", headers={**SESSAO, "x-csrf-token": "outro"})
ok(s == 403, "escrita com token CSRF errado -> 403")
s, h, b = req("GET", "/api/editor/edicoes", headers=SESSAO)
ok(s == 200 and h.get("cache-control") == "no-store", "API do editor responde com Cache-Control: no-store")

secao("Credencial de leitura")
s, h, b = req("POST", "/api/editor/credenciais", {"nome": "Celular de teste"}, headers=ED)
cred = js(b)
ok(s == 201 and cred["token"].startswith("redl_") and cred["id"].startswith("lei_"), "criar credencial -> 201, token redl_..., id lei_...")
LEITOR = {"authorization": f"Bearer {cred['token']}"}
s, h, b = req("GET", "/api/v1/edicao", headers=LEITOR)
ETAG_VAZIA = h.get("etag")
ok(s == 200 and js(b) == {"versao_contrato": 1, "edicao": None} and ETAG_VAZIA, 'sem publicações -> 200 {"versao_contrato":1,"edicao":null} com ETag')
s, h, b = req("GET", "/api/v1/edicao", headers={**LEITOR, "if-none-match": ETAG_VAZIA})
ok(s == 304, "estado vazio também revalida com 304")

secao("Rascunho: criar, salvar, reabrir, validar")
s, h, b = req("POST", "/api/editor/edicoes", headers=ED)
ed = js(b)
ok(s == 201 and ed["situacao"] == "rascunho" and ed["versao"] == 1, "nova edição -> 201, rascunho v1")
EID = ed["id"]
ia = mat(1, "Demo: laboratório fictício testa modelo que escreve fofoca", "ia", "confirmado", "Ouvi nos corredores: vem modelo novo aí!")
f1 = mat(2, "Demo: equipe fictícia confirma assoalho novo", "f1", "confirmado", "Na F1, assoalho novo é felicidade.", "https://example.org/f1")
s, h, b = req("PUT", f"/api/editor/edicoes/{EID}", {"versao": 1, "manchete_id": ia["id"], "materias": [ia, f1]}, headers=ED)
ok(s == 200 and js(b)["versao"] == 2, "salvar rascunho -> versão 2")
s, h, b = req("GET", f"/api/editor/edicoes/{EID}", headers=SESSAO)
d = js(b)
ok(d["materias"][0]["titulo"] == ia["titulo"] and d["manchete_id"] == ia["id"], "reabrir rascunho devolve o conteúdo salvo")
ia["status"] = "rumor"
s, h, b = req("PUT", f"/api/editor/edicoes/{EID}", {"versao": 2, "manchete_id": ia["id"], "materias": [ia, f1]}, headers=ED)
ok(s == 200 and js(b)["materias"][0]["status"] == "rumor", "marcar matéria como rumor e salvar -> versão 3")
s, h, b = req("PUT", f"/api/editor/edicoes/{EID}", {"versao": 2, "manchete_id": ia["id"], "materias": [ia, f1]}, headers=ED)
ok(s == 409 and js(b)["erro"] == "versao_desatualizada", "salvar sobre versão antiga -> 409 (não sobrescreve outra aba)")
ruim = {**f1, "fonte": {"nome": "X", "url": "javascript:alert(1)"}}
s, h, b = req("PUT", f"/api/editor/edicoes/{EID}", {"versao": 3, "manchete_id": ia["id"], "materias": [ia, ruim]}, headers=ED)
ok(s == 422 and js(b)["campos"][0]["campo"] == f"{f1['id']}.fonte.url", "URL javascript: -> 422 apontando o campo")
s, h, b = req("PUT", f"/api/editor/edicoes/{EID}", {"versao": 3, "manchete_id": None, "materias": [{**ia, "titulo": "x" * 121}]}, headers=ED)
ok(s == 422 and "120" in js(b)["campos"][0]["mensagem"], "título com 121 caracteres -> 422")
s, h, b = req("PUT", f"/api/editor/edicoes/{EID}", {"versao": 3, "materias": [], "manchete_id": None, "extra": 1}, headers=ED)
ok(s == 422 or s == 400, f"campo desconhecido no corpo -> {s}")
s, h, b = req("GET", "/api/v1/edicao", headers=LEITOR)
ok(s == 200 and js(b)["edicao"] is None, "rascunho NÃO aparece na leitura")

secao("Publicação: validação, clique duplo")
s, h, b = req("POST", f"/api/editor/edicoes/{EID}/publicar", {"versao": 3}, headers=LEITOR)
ok(s == 401, "credencial de leitura não publica (POST publicar -> 401)")
s, h, b = req("PUT", f"/api/editor/edicoes/{EID}", {"versao": 3, "manchete_id": None, "materias": []}, headers=LEITOR)
ok(s == 401, "credencial de leitura não edita (PUT -> 401)")
s, h, b = req("POST", "/api/editor/edicoes", headers=LEITOR)
ok(s == 401, "credencial de leitura não cria edição")
vazia = mat(3, "", "hardware", "confirmado")
s, h, b = req("POST", "/api/editor/edicoes", headers=ED)
E2 = js(b)["id"]
req("PUT", f"/api/editor/edicoes/{E2}", {"versao": 1, "manchete_id": None, "materias": [vazia]}, headers=ED)
s, h, b = req("POST", f"/api/editor/edicoes/{E2}/publicar", {"versao": 2}, headers=ED)
campos = {c["campo"] for c in js(b)["campos"]}
ok(s == 422 and "manchete" in campos and f"{vazia['id']}.titulo" in campos, "publicar incompleto -> 422 (título vazio, sem manchete); rascunho aceita")

resultados = []
def publicar_v3():
    resultados.append(req("POST", f"/api/editor/edicoes/{EID}/publicar", {"versao": 3}, headers=ED))
t = [threading.Thread(target=publicar_v3) for _ in range(2)]
[x.start() for x in t]
[x.join() for x in t]
status = sorted(r[0] for r in resultados)
repetidas = sorted(js(r[2])["repetida"] for r in resultados)
ok(status == [200, 201] and repetidas == [False, True], f"clique duplo simultâneo -> status {status}, uma revisão nova e uma repetida")
s, h, b = req("POST", f"/api/editor/edicoes/{EID}/publicar", {"versao": 3}, headers=ED)
ok(s == 200 and js(b)["repetida"] and js(b)["edicao"]["revisao"] == 1, "reenvio da mesma publicação -> 200 repetida, continua revisão 1")
s, h, b = req("GET", "/api/editor/revisoes", headers=SESSAO)
ok(len(js(b)) == 1, "histórico tem exatamente 1 revisão")

secao("Leitura: 200 -> 304 -> nova publicação -> 200")
s, h, b = req("GET", "/api/v1/edicao", headers=LEITOR)
E1, corpo1 = h.get("etag"), js(b)
e = corpo1["edicao"]
ok(s == 200 and E1 and E1 != ETAG_VAZIA, f"primeira consulta -> 200, ETag {E1}")
ok(h.get("cache-control") == "private, no-cache" and h.get("vary") == "Authorization", "Cache-Control: private, no-cache; Vary: Authorization")
ok(h.get("content-type", "").startswith("application/json"), "Content-Type JSON")
ok(e["revisao"] == 1 and e["id"] == EID and e["manchete_id"] == ia["id"], "edição, revisão 1, manchete = matéria de IA")
ok([m["categoria"] for m in e["materias"]] == ["ia", "f1"] and e["materias"][0]["status"] == "rumor", "ordem [ia, f1]; manchete marcada como rumor")
ok(e["publicada_em"].endswith("Z") and len(e["publicada_em"]) == 20, f"publicada_em em UTC: {e['publicada_em']}")
ok(b == json.dumps(json.loads(b), ensure_ascii=False, separators=(",", ":")).encode(), "JSON compacto (sem espaços entre tokens)")
with open(os.path.join(AQUI, "exemplo-edicao.json"), "wb") as f:
    f.write(b)
time.sleep(1.1)
s, h, b2 = req("GET", "/api/v1/edicao", headers=LEITOR)
ok(h.get("etag") == E1 and b2 == b, "mesma representação um segundo depois -> mesmo ETag e mesmos bytes")
s, h, b = req("GET", "/api/v1/edicao", headers={**LEITOR, "if-none-match": E1})
ok(s == 304 and b == b"" and h.get("etag") == E1, "If-None-Match igual -> 304 sem corpo, com ETag")
s, h, b = req("GET", "/api/v1/edicao", headers={**LEITOR, "if-none-match": f'"x", W/{E1}'})
ok(s == 304, "If-None-Match com lista e W/ -> 304")
s, h, b = req("GET", "/api/v1/edicao", headers={"if-none-match": E1})
ok(s == 401, "If-None-Match correto SEM credencial -> 401 (autentica antes do ETag)")

hw = mat(4, "Demo: GPU fictícia chega com 48 GB", "hardware", "confirmado", "Memória que não acaba mais!", "https://example.net/gpu")
s, h, b = req("PUT", f"/api/editor/edicoes/{EID}", {"versao": 3, "manchete_id": hw["id"], "materias": [hw, f1, ia]}, headers=ED)
ok(s == 200 and js(b)["situacao"] == "alterada", "ajuste após publicar fica em rascunho (situação: alterada)")
s, h, b = req("GET", "/api/v1/edicao", headers={**LEITOR, "if-none-match": E1})
ok(s == 304, "leitores continuam com a revisão 1 (304) até nova publicação")
s, h, b = req("POST", f"/api/editor/edicoes/{EID}/publicar", {"versao": 4}, headers=ED)
ok(s == 201 and js(b)["edicao"]["revisao"] == 2 and js(b)["edicao"]["situacao"] == "publicada", "nova publicação -> revisão 2")
s, h, b = req("GET", "/api/v1/edicao", headers={**LEITOR, "if-none-match": E1})
E2TAG, e = h.get("etag"), js(b)["edicao"]
ok(s == 200 and E2TAG and E2TAG != E1, f"consulta com ETag antigo -> 200 e ETag novo {E2TAG}")
ok([m["id"] for m in e["materias"]] == [hw["id"], f1["id"], ia["id"]] and e["manchete_id"] == hw["id"] and e["revisao"] == 2, "nova ordem [hardware, f1, ia] e nova manchete (hardware)")
s, h, b = req("GET", "/api/v1/edicao", headers={**LEITOR, "if-none-match": E2TAG})
ok(s == 304, "revalidação com ETag novo -> 304")

if REINICIAR:
    secao("Reinício do serviço")
    subprocess.run(REINICIAR, shell=True, check=True, capture_output=True)
    for _ in range(50):
        try:
            if req("GET", "/saude")[0] == 200:
                break
        except OSError:
            pass
        time.sleep(0.2)
    s, h, b = req("GET", "/api/v1/edicao", headers={**LEITOR, "if-none-match": E2TAG})
    ok(s == 304, "após reiniciar: mesmo ETag -> 304")
    s, h, b = req("GET", "/api/v1/edicao", headers=LEITOR)
    ok(s == 200 and h.get("etag") == E2TAG and js(b)["edicao"]["revisao"] == 2, "após reiniciar: 200 com a revisão 2")
    s, h, b = req("GET", "/api/editor/sessao", headers=SESSAO)
    ok(s == 200, "sessão do editor persiste após reiniciar")

secao("Contas: cada credencial lê a própria conta; editor do amigo só vê a dele")
s, h, b = req("GET", "/api/editor/sessao", headers=SESSAO)
ok(s == 200 and js(b)["admin"] is True and js(b)["conta"] is None, "editor criado pelo terminal sem conta é administrador")
s, h, b = req("POST", "/api/editor/contas", {"nome": "Amigo de teste"}, headers=ED)
CTA = js(b)["id"]
ok(s == 201 and CTA.startswith("cta_"), f"administrador cria conta -> 201 {CTA}")
s, h, b = req("POST", f"/api/editor/contas/{CTA}/editores", {"usuario": "dot-amigo"}, headers=ED)
SENHA_AMIGO = js(b)["senha"]
ok(s == 201 and js(b)["usuario"] == "dot-amigo" and len(SENHA_AMIGO) == 24, "administrador cria o login do editor da conta (senha mostrada uma vez)")
s, h, b = req("POST", f"/api/editor/contas/{CTA}/editores", {"usuario": USUARIO}, headers=ED)
ok(s == 409 and js(b)["erro"] == "usuario_em_uso", "pelo painel não se rebaixa um administrador para uma conta")
s, h, b = req("POST", "/api/editor/login", {"usuario": "dot-amigo", "senha": SENHA_AMIGO})
AMIGO = {"cookie": h.get("set-cookie", "").split(";")[0], "x-csrf-token": js(b)["csrf"]}
ok(s == 200 and js(b)["admin"] is False and js(b)["conta"] == CTA and js(b)["conta_nome"] == "Amigo de teste", "editor do amigo entra restrito à conta dele")

s, h, b = req("GET", "/api/editor/edicoes", headers=AMIGO)
ok(s == 200 and js(b) == [], "editor do amigo não vê as edições da conta principal")
s, h, b = req("GET", f"/api/editor/edicoes/{EID}", headers=AMIGO)
ok(s == 404, "editor do amigo abrindo edição da principal pelo id -> 404")
s, h, b = req("PUT", f"/api/editor/edicoes/{EID}", {"versao": 4, "manchete_id": None, "materias": []}, headers=AMIGO)
ok(s == 404, "editor do amigo não salva edição da principal")
s, h, b = req("POST", f"/api/editor/edicoes/{EID}/publicar", {"versao": 4}, headers=AMIGO)
ok(s == 404, "editor do amigo não publica edição da principal")
s, h, b = req("GET", "/api/editor/edicoes?conta=principal", headers=AMIGO)
ok(s == 404, "editor do amigo pedindo ?conta=principal -> 404")
s, h, b = req("GET", "/api/editor/revisoes", headers=AMIGO)
ok(s == 200 and js(b) == [], "histórico do amigo não mostra as publicações da principal")
s, h, b = req("GET", "/api/editor/credenciais", headers=AMIGO)
ok(s == 200 and js(b) == [], "editor do amigo não vê as credenciais da principal")
s, h, b = req("POST", f"/api/editor/credenciais/{cred['id']}/revogar", headers=AMIGO)
ok(s == 404, "editor do amigo não revoga credencial da principal")
s, h, b = req("POST", "/api/editor/contas", {"nome": "Intrusa"}, headers=AMIGO)
ok(s == 403 and js(b)["erro"] == "so_administrador", "editor do amigo não cria contas")
s, h, b = req("GET", "/api/editor/contas", headers=AMIGO)
ok(s == 200 and [c["id"] for c in js(b)] == [CTA], "editor do amigo só enxerga a própria conta")

s, h, b = req("POST", "/api/editor/credenciais", {"nome": "Celular do amigo"}, headers=AMIGO)
LEITOR_AMIGO = {"authorization": f"Bearer {js(b)['token']}"}
ok(s == 201 and js(b)["conta"] == CTA, "editor do amigo cria credencial, que fica na conta dele")
s, h, b = req("GET", "/api/v1/edicao", headers=LEITOR_AMIGO)
ok(s == 200 and js(b) == {"versao_contrato": 1, "edicao": None}, "credencial do amigo NÃO lê a edição da principal (edicao: null)")

s, h, b = req("POST", "/api/editor/edicoes", headers=AMIGO)
EA = js(b)["id"]
ok(s == 201 and js(b)["conta"] == CTA, "edição criada pelo amigo nasce na conta dele")
noticia = mat(9, "Demo: notícia só do amigo", "ia", "confirmado", "Essa é só pra você!")
req("PUT", f"/api/editor/edicoes/{EA}", {"versao": 1, "manchete_id": noticia["id"], "materias": [noticia]}, headers=AMIGO)
s, h, b = req("POST", f"/api/editor/edicoes/{EA}/publicar", {"versao": 2}, headers=AMIGO)
ok(s == 201, "editor do amigo publica na conta dele")
s, h, b = req("GET", "/api/v1/edicao", headers=LEITOR_AMIGO)
ok(s == 200 and js(b)["edicao"]["id"] == EA, "credencial do amigo lê a edição do amigo")
s, h, b = req("GET", "/api/v1/edicao", headers=LEITOR)
ok(s == 200 and js(b)["edicao"]["id"] == EID and h.get("etag") == E2TAG, "credencial principal continua lendo a principal (mesmo ETag)")

s, h, b = req("GET", f"/api/editor/edicoes?conta={CTA}", headers=SESSAO)
ok(s == 200 and [e["id"] for e in js(b)] == [EA] and js(b)[0]["no_ar"], "administrador vê as edições da conta do amigo")
s, h, b = req("GET", "/api/editor/edicoes", headers=SESSAO)
ok(s == 200 and EA not in [e["id"] for e in js(b)] and any(e["no_ar"] for e in js(b)), "lista da principal não mistura a do amigo e segue com uma no ar")
s, h, b = req("GET", f"/api/editor/edicoes/{EA}", headers=SESSAO)
ok(s == 200, "administrador abre edição do amigo pelo id")
s, h, b = req("GET", "/api/editor/edicoes?conta=cta_0000000000000000", headers=SESSAO)
ok(s == 404, "conta inexistente -> 404")

secao("Memória: só as 10 últimas publicações por conta")
for i in range(11):
    s, h, b = req("POST", f"/api/editor/edicoes?conta={CTA}", headers=ED)
    eid = js(b)["id"]
    m = mat(100 + i, f"Demo: publicação {i}", "f1", "confirmado")
    req("PUT", f"/api/editor/edicoes/{eid}", {"versao": 1, "manchete_id": m["id"], "materias": [m]}, headers=ED)
    req("POST", f"/api/editor/edicoes/{eid}/publicar", {"versao": 2}, headers=ED)
s, h, b = req("GET", f"/api/editor/revisoes?conta={CTA}", headers=SESSAO)
ok(len(js(b)) == 10, f"12 publicações na conta do amigo -> ficam {len(js(b))}")
s, h, b = req("GET", f"/api/editor/edicoes/{EA}", headers=SESSAO)
ok(s == 404, "edição mais antiga do amigo (sem publicação restante) foi apagada")
s, h, b = req("GET", "/api/editor/revisoes", headers=SESSAO)
ok(len(js(b)) == 2, "publicações da conta principal não foram tocadas")
s, h, b = req("GET", "/api/v1/edicao", headers=LEITOR_AMIGO)
ok(s == 200 and js(b)["edicao"]["materias"][0]["titulo"] == "Demo: publicação 10", "credencial do amigo lê a publicação mais nova")
s, h, b = req("GET", "/api/editor/contas", headers=SESSAO)
contas = {c["id"]: c for c in js(b)}
ok(contas["principal"]["publicacoes"] == 2 and contas[CTA]["publicacoes"] == 10 and contas[CTA]["editores"] == ["dot-amigo"], "lista de contas: 2 e 10 publicações, editor dot-amigo")
req("POST", "/api/editor/logout", headers=AMIGO)

secao("API do Dot: login modo api + Bearer, sem cookie nem CSRF")
s, h, b = req("POST", "/api/editor/login", {"usuario": USUARIO, "senha": SENHA, "modo": "navegador"})
ok(s == 422 and js(b)["campos"][0]["campo"] == "modo", "modo desconhecido -> 422")
s, h, b = req("POST", "/api/editor/login", {"usuario": USUARIO, "senha": SENHA, "modo": "api"})
TOKEN = js(b).get("token", "")
ok(s == 200 and len(TOKEN) == 64 and "set-cookie" not in h, "login modo api -> 200 com token no corpo e sem Set-Cookie")
DOT = {"authorization": f"Bearer {TOKEN}"}
s, h, b = req("GET", "/api/editor/sessao", headers=DOT)
ok(s == 200 and js(b)["usuario"] == USUARIO, "Bearer abre a sessão")
s, h, b = req("POST", "/api/editor/edicoes", headers=DOT)
ED_DOT = js(b)["id"]
ok(s == 201 and js(b)["versao"] == 1, "criar edição com Bearer, sem CSRF -> 201")
dm = mat(200, "Demo: publicada pelo Dot via curl", "hardware", "rumor", "Fofoca de chip!")
s, h, b = req("PUT", f"/api/editor/edicoes/{ED_DOT}", {"versao": 1, "manchete_id": dm["id"], "materias": [dm]}, headers=DOT)
ok(s == 200 and js(b)["versao"] == 2, "salvar com Bearer, sem CSRF -> versão 2")
s, h, b = req("POST", f"/api/editor/edicoes/{ED_DOT}/publicar", {"versao": 2}, headers=DOT)
ok(s == 201 and js(b)["edicao"]["situacao"] == "publicada", "publicar com Bearer, sem CSRF -> 201")
s, h, b = req("GET", "/api/v1/edicao", headers=LEITOR)
ok(s == 200 and js(b)["edicao"]["id"] == ED_DOT, "credencial de leitura recebe a edição publicada pelo Dot")
s, h, b = req("POST", "/api/editor/edicoes", headers={"authorization": "Bearer " + "0" * 64})
ok(s == 401, "Bearer inventado -> 401")

s, h, b = req("POST", "/api/editor/login", {"usuario": "dot-amigo", "senha": SENHA_AMIGO, "modo": "api"})
DOT_AMIGO = {"authorization": f"Bearer {js(b)['token']}"}
s, h, b = req("GET", f"/api/editor/edicoes/{ED_DOT}", headers=DOT_AMIGO)
ok(s == 404, "Bearer do amigo abrindo edição da principal -> 404")
s, h, b = req("PUT", f"/api/editor/edicoes/{ED_DOT}", {"versao": 3, "manchete_id": None, "materias": []}, headers=DOT_AMIGO)
ok(s == 404, "Bearer do amigo salvando edição da principal -> 404")
s, h, b = req("POST", f"/api/editor/edicoes/{ED_DOT}/publicar", {"versao": 3}, headers=DOT_AMIGO)
ok(s == 404, "Bearer do amigo publicando edição da principal -> 404")
s, h, b = req("POST", "/api/editor/logout", headers=DOT_AMIGO)
ok(s == 204, "logout com Bearer -> 204")
s, h, b = req("GET", "/api/editor/sessao", headers=DOT_AMIGO)
ok(s == 401, "token após logout -> 401")
s, h, b = req("POST", "/api/editor/edicoes", headers=DOT_AMIGO)
ok(s == 401, "token após logout não cria edição -> 401")
req("POST", "/api/editor/logout", headers=DOT)

secao("Revogação e logout")
s, h, b = req("POST", f"/api/editor/credenciais/{cred['id']}/revogar", headers=ED)
ok(s == 204, "revogar credencial -> 204")
s, h, b = req("GET", "/api/v1/edicao", headers=LEITOR)
ok(s == 401, "credencial revogada -> 401")
s, h, b = req("GET", "/api/editor/credenciais", headers=SESSAO)
ok(js(b)[0]["revogada_em"] is not None and js(b)[0]["ultimo_uso_em"] is not None, "listagem mostra revogação e último uso")
s, h, b = req("POST", "/api/editor/logout", headers=ED)
ok(s == 204 and "Max-Age=0" in h.get("set-cookie", ""), "logout -> 204 e apaga cookie")
s, h, b = req("GET", "/api/editor/sessao", headers=SESSAO)
ok(s == 401, "cookie antigo após logout -> 401")

secao("Limite de tentativas de login (por último)")
codigos = [req("POST", "/api/editor/login", {"usuario": USUARIO, "senha": "errada"})[0] for _ in range(5)]
s, h, b = req("POST", "/api/editor/login", {"usuario": USUARIO, "senha": SENHA})
ok(codigos == [401] * 5 and s == 429 and int(h.get("retry-after", "0")) > 0, f"5 erros -> 6ª tentativa (mesmo com senha certa) -> 429, Retry-After {h.get('retry-after')}s")

print(f"\n{'TUDO OK' if falhas == 0 else f'{falhas} FALHA(S)'}")
sys.exit(1 if falhas else 0)
