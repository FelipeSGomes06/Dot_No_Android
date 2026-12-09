use std::{
    net::{IpAddr, SocketAddr},
    sync::LazyLock,
    time::{Duration, Instant},
};

use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier},
};
use axum::{
    Json,
    extract::{ConnectInfo, FromRequestParts, Path, Query, State},
    http::{HeaderMap, Method, StatusCode, header, request::Parts},
    response::{IntoResponse, Response},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::{
    App, ApiErro, Corpo,
    contas::{self, FiltroConta},
    db::{AGORA, aleatorio_hex, sha256_hex},
};

pub const COOKIE: &str = "__Host-red_sessao";
const DURACAO_SESSAO_DIAS: u32 = 30;
const MAX_FALHAS: u32 = 5;
const JANELA_FALHAS: Duration = Duration::from_secs(15 * 60);

pub fn hash_senha(senha: &str) -> String {
    Argon2::default().hash_password(senha.as_bytes()).expect("argon2").to_string()
}

/// Verificado quando o usuário não existe, para o tempo de resposta não revelar quais usuários existem.
static HASH_FALSO: LazyLock<String> = LazyLock::new(|| hash_senha(&aleatorio_hex(16)));

// ---------- sessão do editor ----------

pub struct SessaoEditor {
    pub usuario: String,
    pub csrf: String,
    /// None = administrador (vê e publica em todas as contas); Some = editor restrito a uma conta.
    pub conta: Option<String>,
    token_hash: String,
}

fn cookie<'a>(h: &'a HeaderMap, nome: &str) -> Option<&'a str> {
    h.get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|p| p.trim().split_once('='))
        .find(|(k, _)| *k == nome)
        .map(|(_, v)| v)
}

impl FromRequestParts<App> for SessaoEditor {
    type Rejection = ApiErro;

    async fn from_request_parts(parts: &mut Parts, app: &App) -> Result<Self, ApiErro> {
        let sem_sessao = || ApiErro::new(StatusCode::UNAUTHORIZED, "sem_sessao", "Entre novamente para continuar.");
        // Bearer (Dot via curl) ou cookie (painel); ambos são o mesmo token de `sessoes`.
        let bearer = parts.headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer "));
        let token = bearer.or_else(|| cookie(&parts.headers, COOKIE)).ok_or_else(sem_sessao)?;
        let token_hash = sha256_hex(token.trim().as_bytes());
        let db = app.db.lock().unwrap();
        let (usuario, csrf, conta) = db
            .query_row(
                &format!("SELECT e.usuario, s.csrf, e.conta_id FROM sessoes s JOIN editores e ON e.id = s.editor_id WHERE s.token_hash = ?1 AND s.expira_em > {AGORA}"),
                [&token_hash],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?)),
            )
            .optional()?
            .ok_or_else(sem_sessao)?;
        // SameSite=Strict já bloqueia envio do cookie entre sites; o token é a segunda barreira.
        // Bearer não precisa: o navegador nunca o anexa sozinho a um pedido de outro site.
        if bearer.is_none()
            && !matches!(parts.method, Method::GET | Method::HEAD)
            && parts.headers.get("x-csrf-token").and_then(|v| v.to_str().ok()) != Some(csrf.as_str())
        {
            return Err(ApiErro::new(StatusCode::FORBIDDEN, "csrf", "Token CSRF ausente ou inválido. Recarregue a página."));
        }
        Ok(SessaoEditor { usuario, csrf, conta, token_hash })
    }
}

#[cfg(test)]
impl SessaoEditor {
    /// Sessão de mentira para testes de permissão (None = administrador).
    pub fn teste(conta: Option<&str>) -> Self {
        SessaoEditor { usuario: "teste".into(), csrf: String::new(), conta: conta.map(String::from), token_hash: String::new() }
    }
}

// ---------- limite de tentativas de login (por IP) ----------

/// Atrás do proxy local (loopback ou rede privada de contêiner), o IP real é o último item de
/// X-Forwarded-For, que o proxy acrescentou. Por isso a porta do app nunca deve ficar exposta.
fn ip_cliente(peer: SocketAddr, h: &HeaderMap) -> IpAddr {
    let local = match peer.ip() {
        IpAddr::V4(v) => v.is_loopback() || v.is_private(),
        IpAddr::V6(v) => v.is_loopback(),
    };
    if local
        && let Some(ip) = h
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.rsplit(',').next())
            .and_then(|s| s.trim().parse().ok())
        {
            return ip;
        }
    peer.ip()
}

// shortcut: contador em memória, zera ao reiniciar o serviço; persistir no SQLite se houver mais de um processo.
fn bloqueado(app: &App, ip: IpAddr) -> Option<u64> {
    let mut t = app.tentativas.lock().unwrap();
    t.retain(|_, (_, inicio)| inicio.elapsed() < JANELA_FALHAS);
    t.get(&ip)
        .filter(|(n, _)| *n >= MAX_FALHAS)
        .map(|(_, inicio)| (JANELA_FALHAS - inicio.elapsed()).as_secs() + 1)
}

fn registrar_falha(app: &App, ip: IpAddr) {
    app.tentativas.lock().unwrap().entry(ip).or_insert((0, Instant::now())).0 += 1;
}

// ---------- login / logout / sessão ----------

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PedidoLogin {
    usuario: String,
    senha: String,
    /// "api": devolve o token no corpo e não manda cookie (Dot via curl). Ausente: painel.
    #[serde(default)]
    modo: Option<String>,
}

pub async fn login(
    State(app): State<App>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    corpo: Corpo<PedidoLogin>,
) -> Result<Response, ApiErro> {
    let ip = ip_cliente(peer, &headers);
    if let Some(segundos) = bloqueado(&app, ip) {
        let mut r = ApiErro::new(StatusCode::TOO_MANY_REQUESTS, "muitas_tentativas", format!("Muitas tentativas. Tente de novo em {} min.", segundos.div_ceil(60))).into_response();
        r.headers_mut().insert(header::RETRY_AFTER, segundos.into());
        return Ok(r);
    }
    let Json(p) = corpo?;
    let modo_api = match p.modo.as_deref() {
        None => false,
        Some("api") => true,
        Some(_) => return Err(ApiErro::validacao(vec![crate::Campo::novo("modo", "modo: use \"api\" ou omita o campo.")])),
    };
    let registro: Option<(i64, String)> = app
        .db
        .lock()
        .unwrap()
        .query_row("SELECT id, senha_hash FROM editores WHERE usuario = ?1", [p.usuario.trim()], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()?;
    let hash = registro.as_ref().map_or_else(|| HASH_FALSO.clone(), |r| r.1.clone());
    let senha = p.senha;
    let confere = tokio::task::spawn_blocking(move || Argon2::default().verify_password(senha.as_bytes(), hash.as_str()).is_ok())
        .await
        .unwrap_or(false);
    let Some((editor_id, _)) = registro.filter(|_| confere) else {
        registrar_falha(&app, ip);
        tracing::warn!(%ip, "login recusado");
        return Err(ApiErro::new(StatusCode::UNAUTHORIZED, "credenciais_invalidas", "Usuário ou senha incorretos."));
    };
    app.tentativas.lock().unwrap().remove(&ip);

    let token = aleatorio_hex(32);
    let csrf = aleatorio_hex(16);
    let db = app.db.lock().unwrap();
    db.execute(&format!("DELETE FROM sessoes WHERE expira_em <= {AGORA}"), [])?;
    db.execute(
        &format!("INSERT INTO sessoes (token_hash, editor_id, csrf, expira_em) VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%SZ','now','+{DURACAO_SESSAO_DIAS} days'))"),
        params![sha256_hex(token.as_bytes()), editor_id, csrf],
    )?;
    let (usuario, conta): (String, Option<String>) =
        db.query_row("SELECT usuario, conta_id FROM editores WHERE id = ?1", [editor_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
    tracing::info!(%ip, usuario, "login");
    let mut corpo = descrever_sessao(&db, &usuario, &csrf, conta.as_deref())?;
    if modo_api {
        corpo["token"] = json!(token);
        return Ok(Json(corpo).into_response());
    }
    let set_cookie = format!("{COOKIE}={token}; Path=/; Max-Age={}; HttpOnly; Secure; SameSite=Strict", DURACAO_SESSAO_DIAS * 86400);
    Ok(([(header::SET_COOKIE, set_cookie)], Json(corpo)).into_response())
}

pub async fn logout(State(app): State<App>, s: SessaoEditor) -> Result<Response, ApiErro> {
    app.db.lock().unwrap().execute("DELETE FROM sessoes WHERE token_hash = ?1", [&s.token_hash])?;
    let apagar = format!("{COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict");
    Ok(([(header::SET_COOKIE, apagar)], StatusCode::NO_CONTENT).into_response())
}

/// `admin`: vê todas as contas. `conta`/`conta_nome`: a conta do editor restrito (null para o administrador).
fn descrever_sessao(db: &Connection, usuario: &str, csrf: &str, conta: Option<&str>) -> Result<serde_json::Value, ApiErro> {
    let conta_nome: Option<String> = match conta {
        Some(id) => db.query_row("SELECT nome FROM contas WHERE id = ?1", [id], |r| r.get(0)).optional()?,
        None => None,
    };
    Ok(json!({ "usuario": usuario, "csrf": csrf, "admin": conta.is_none(), "conta": conta, "conta_nome": conta_nome }))
}

pub async fn sessao(State(app): State<App>, s: SessaoEditor) -> Result<Json<serde_json::Value>, ApiErro> {
    Ok(Json(descrever_sessao(&app.db.lock().unwrap(), &s.usuario, &s.csrf, s.conta.as_deref())?))
}

// ---------- credenciais de leitura (app Android) ----------

/// Autentica a credencial e devolve a conta dela (None = conta principal).
pub fn exigir_leitura(db: &Connection, h: &HeaderMap) -> Result<Option<String>, ApiErro> {
    let recusar = || ApiErro::new(StatusCode::UNAUTHORIZED, "credencial_invalida", "Credencial de leitura ausente, inválida ou revogada.");
    let token = h
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .ok_or_else(recusar)?;
    db.query_row(
        &format!("UPDATE credenciais_leitura SET ultimo_uso_em = {AGORA} WHERE token_hash = ?1 AND revogada_em IS NULL RETURNING conta_id"),
        [sha256_hex(token.trim().as_bytes())],
        |r| r.get::<_, Option<String>>(0),
    )
    .optional()?
    .ok_or_else(recusar)
}

#[derive(Serialize)]
pub struct Credencial {
    id: String,
    nome: String,
    /// "principal" ou o id da conta
    conta: String,
    criada_em: String,
    ultimo_uso_em: Option<String>,
    revogada_em: Option<String>,
}

/// `conta`: None lista todas; Some(None) só a principal; Some(Some(id)) só a conta `id`.
pub fn listar(db: &Connection, conta: Option<Option<&str>>) -> rusqlite::Result<Vec<Credencial>> {
    db.prepare(
        "SELECT id, nome, conta_id, criada_em, ultimo_uso_em, revogada_em FROM credenciais_leitura
         WHERE ?1 = 0 OR conta_id IS ?2 ORDER BY criada_em DESC, rowid DESC",
    )?
    .query_map(params![conta.is_some(), conta.flatten()], |r| {
        Ok(Credencial {
            id: r.get(0)?,
            nome: r.get(1)?,
            conta: contas::para_api(r.get::<_, Option<String>>(2)?.as_deref()),
            criada_em: r.get(3)?,
            ultimo_uso_em: r.get(4)?,
            revogada_em: r.get(5)?,
        })
    })?
    .collect()
}

/// Devolve (id, token). O token só existe neste momento; o banco guarda apenas o hash.
pub fn criar(db: &Connection, nome: &str, conta: Option<&str>) -> Result<(String, String), ApiErro> {
    let nome = nome.trim();
    let n = nome.chars().count();
    if n == 0 || n > 60 || nome.chars().any(char::is_control) {
        return Err(ApiErro::validacao(vec![crate::Campo::novo("nome", "Nome da credencial: de 1 a 60 caracteres.")]));
    }
    let id = format!("lei_{}", aleatorio_hex(8));
    let token = format!("redl_{}", aleatorio_hex(32));
    db.execute(
        "INSERT INTO credenciais_leitura (id, nome, token_hash, conta_id) VALUES (?1, ?2, ?3, ?4)",
        params![id, nome, sha256_hex(token.as_bytes()), conta],
    )?;
    Ok((id, token))
}

pub fn revogar(db: &Connection, id: &str) -> rusqlite::Result<bool> {
    let n = db.execute(&format!("UPDATE credenciais_leitura SET revogada_em = {AGORA} WHERE id = ?1 AND revogada_em IS NULL"), [id])?;
    Ok(n == 1)
}

pub async fn listar_credenciais(State(app): State<App>, s: SessaoEditor, Query(f): Query<FiltroConta>) -> Result<Json<Vec<Credencial>>, ApiErro> {
    let db = app.db.lock().unwrap();
    let conta = s.alvo(&db, f.conta.as_deref())?;
    Ok(Json(listar(&db, Some(conta.as_deref()))?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PedidoCredencial {
    nome: String,
    /// "principal" ou id da conta; ausente = a conta do editor (ou a principal, para o administrador)
    #[serde(default)]
    conta: Option<String>,
}

pub async fn criar_credencial(State(app): State<App>, s: SessaoEditor, corpo: Corpo<PedidoCredencial>) -> Result<Response, ApiErro> {
    let Json(p) = corpo?;
    let db = app.db.lock().unwrap();
    let conta = s.alvo(&db, p.conta.as_deref())?;
    let (id, token) = criar(&db, &p.nome, conta.as_deref())?;
    tracing::info!(id, conta = contas::para_api(conta.as_deref()), usuario = s.usuario, "credencial de leitura criada");
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "nome": p.nome.trim(), "conta": contas::para_api(conta.as_deref()), "token": token }))).into_response())
}

pub async fn revogar_credencial(State(app): State<App>, s: SessaoEditor, Path(id): Path<String>) -> Result<StatusCode, ApiErro> {
    let db = app.db.lock().unwrap();
    let conta: Option<Option<String>> = db.query_row("SELECT conta_id FROM credenciais_leitura WHERE id = ?1", [&id], |r| r.get(0)).optional()?;
    // credencial de outra conta é tratada como inexistente: o editor restrito não fica sabendo que ela existe
    if conta.is_some_and(|c| s.pode(c.as_deref())) && revogar(&db, &id)? {
        tracing::info!(id, "credencial de leitura revogada");
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiErro::new(StatusCode::NOT_FOUND, "nao_encontrada", "Credencial inexistente ou já revogada."))
    }
}

#[cfg(test)]
mod testes {
    use std::sync::{Arc, Mutex};

    use axum::http::Request;

    use super::*;
    use crate::Estado;

    fn app() -> App {
        let c = Connection::open_in_memory().unwrap();
        for sql in [include_str!("../migrations/0001_inicial.sql"), include_str!("../migrations/0002_contas.sql")] {
            c.execute_batch(sql).unwrap();
        }
        c.execute("INSERT INTO editores (id, usuario, senha_hash) VALUES (1, 'dot', 'h')", []).unwrap();
        for (token, prazo) in [("valido", "+1 days"), ("vencido", "-1 seconds")] {
            c.execute(
                "INSERT INTO sessoes (token_hash, editor_id, csrf, expira_em) VALUES (?1, 1, 'c', strftime('%Y-%m-%dT%H:%M:%SZ','now',?2))",
                params![sha256_hex(token.as_bytes()), prazo],
            )
            .unwrap();
        }
        Arc::new(Estado { db: Mutex::new(c), tentativas: Mutex::default(), ponte: Default::default() })
    }

    async fn status(app: &App, metodo: &str, cabecalhos: &[(&str, &str)]) -> Result<(), StatusCode> {
        let mut r = Request::builder().method(metodo).uri("/api/editor/edicoes");
        for (k, v) in cabecalhos {
            r = r.header(*k, *v);
        }
        let mut parts = r.body(()).unwrap().into_parts().0;
        SessaoEditor::from_request_parts(&mut parts, app).await.map(|_| ()).map_err(|e| e.status)
    }

    #[tokio::test]
    async fn bearer_dispensa_csrf_e_cookie_nao() {
        let app = app();
        let cookie = format!("{COOKIE}=valido");
        assert_eq!(status(&app, "POST", &[("authorization", "Bearer valido")]).await, Ok(()), "Bearer sem CSRF escreve");
        assert_eq!(status(&app, "POST", &[("cookie", &cookie)]).await, Err(StatusCode::FORBIDDEN), "cookie sem CSRF -> 403");
        assert_eq!(status(&app, "POST", &[("cookie", &cookie), ("x-csrf-token", "c")]).await, Ok(()));
        assert_eq!(status(&app, "GET", &[("authorization", "Bearer vencido")]).await, Err(StatusCode::UNAUTHORIZED), "token vencido -> 401");
        assert_eq!(status(&app, "GET", &[("authorization", "Bearer inventado")]).await, Err(StatusCode::UNAUTHORIZED));
        assert_eq!(status(&app, "GET", &[]).await, Err(StatusCode::UNAUTHORIZED));
    }
}
