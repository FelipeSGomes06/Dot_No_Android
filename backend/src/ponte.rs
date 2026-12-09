//! Ponte Minecraft: túnel HTTP entre o Dot e o mod Dotopia no PC do jogador.
//!
//! - O Dot chama `/api/editor/minecraft/v1/...` com o mesmo Bearer de editor que usa para publicar.
//! - O mod, no PC do jogador, abre a conexão de saída com uma credencial de ponte (`redp_…`), busca os
//!   pedidos em `/api/ponte/pedidos` (long poll), executa na API local dele e devolve em `/api/ponte/respostas`.
//! - Nenhuma porta do PC fica exposta. Só passam as três rotas da API local do Dotopia.
//! - Cada conta tem o próprio túnel: o Dot de um amigo só alcança o Minecraft daquela conta.
//!
//! O estado do túnel fica em memória: reiniciar o serviço só faz os pedidos em curso responderem 504.

use std::{
    collections::{HashMap, VecDeque},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};

use axum::{
    Json,
    body::Bytes,
    extract::{Path, Query, RawQuery, State},
    http::{HeaderMap, Method, StatusCode, header},
    response::{IntoResponse, Response},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::{Notify, oneshot};

use crate::{
    App, ApiErro, Campo, Corpo,
    auth::SessaoEditor,
    contas::{self, FiltroConta},
    db::{AGORA, aleatorio_hex, sha256_hex},
};

const LIMITE_CORPO_DOT: usize = 16 * 1024;
/// Pedidos em curso por conta (na fila ou esperando a resposta do PC).
const MAX_PENDENTES: usize = 64;
const LOTE_PC: usize = 32;
const ESPERA_MAX_MS: u64 = 25_000;
/// O PC busca pedidos a cada no máximo 25 s; sem contato por mais que isso, a ponte está desligada.
const ONLINE_POR: Duration = Duration::from_secs(60);
/// Tempo extra além do `wait_ms` do Dot para o PC executar e responder.
const FOLGA: Duration = Duration::from_secs(15);

/// Conta do túnel: None = principal.
type Conta = Option<String>;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Pedido {
    id: u64,
    metodo: String,
    caminho: String,
    consulta: String,
    corpo: Option<Value>,
}

#[derive(Debug)]
pub struct Resposta {
    status: u16,
    corpo: Value,
}

#[derive(Default)]
struct Tunel {
    fila: VecDeque<Pedido>,
    esperando: HashMap<u64, oneshot::Sender<Resposta>>,
    visto: Option<Instant>,
    aviso: Arc<Notify>,
}

#[derive(Default)]
pub struct Tuneis {
    mapa: Mutex<HashMap<Conta, Tunel>>,
    seq: AtomicU64,
}

#[derive(Debug, PartialEq)]
pub enum Recusa {
    Offline,
    Cheia,
}

impl Tuneis {
    /// Enfileira um pedido do Dot e devolve onde esperar a resposta.
    fn enviar(&self, conta: &Conta, metodo: &str, caminho: &str, consulta: &str, corpo: Option<Value>) -> Result<(u64, oneshot::Receiver<Resposta>), Recusa> {
        let mut m = self.mapa.lock().unwrap();
        let t = m.entry(conta.clone()).or_default();
        if !t.visto.is_some_and(|v| v.elapsed() < ONLINE_POR) {
            return Err(Recusa::Offline);
        }
        if t.esperando.len() >= MAX_PENDENTES {
            return Err(Recusa::Cheia);
        }
        let id = self.seq.fetch_add(1, Ordering::Relaxed) + 1;
        let (tx, rx) = oneshot::channel();
        t.fila.push_back(Pedido { id, metodo: metodo.into(), caminho: caminho.into(), consulta: consulta.into(), corpo });
        t.esperando.insert(id, tx);
        // notify_one guarda a permissão se o PC estiver entre duas buscas
        t.aviso.notify_one();
        Ok((id, rx))
    }

    /// O pedido expirou do lado do Dot: tira da fila e esquece a espera.
    fn cancelar(&self, conta: &Conta, id: u64) {
        if let Some(t) = self.mapa.lock().unwrap().get_mut(conta) {
            t.fila.retain(|p| p.id != id);
            t.esperando.remove(&id);
        }
    }

    /// Long poll do PC: devolve os pedidos na fila, esperando até `espera` pelo primeiro. Marca o PC como visto.
    async fn buscar(&self, conta: &Conta, espera: Duration) -> Vec<Pedido> {
        let fim = Instant::now() + espera;
        loop {
            let aviso = {
                let mut m = self.mapa.lock().unwrap();
                let t = m.entry(conta.clone()).or_default();
                t.visto = Some(Instant::now());
                if !t.fila.is_empty() {
                    let n = t.fila.len().min(LOTE_PC);
                    return t.fila.drain(..n).collect();
                }
                t.aviso.clone()
            };
            let resto = fim.saturating_duration_since(Instant::now());
            if resto.is_zero() {
                return Vec::new();
            }
            let _ = tokio::time::timeout(resto, aviso.notified()).await;
        }
    }

    /// Entrega a resposta do PC ao Dot que espera. false = pedido desconhecido ou já expirado.
    fn responder(&self, conta: &Conta, id: u64, r: Resposta) -> bool {
        let tx = self.mapa.lock().unwrap().get_mut(conta).and_then(|t| t.esperando.remove(&id));
        tx.is_some_and(|tx| tx.send(r).is_ok())
    }
}

/// Só as rotas da API local do Dotopia passam pelo túnel.
fn rota_permitida(metodo: &Method, caminho: &str) -> bool {
    matches!((metodo.as_str(), caminho), ("GET", "v1/session") | ("GET", "v1/events") | ("POST", "v1/actions"))
}

/// Separa `conta` (escolha do administrador, fica no Red) do resto da consulta (vai para o mod)
/// e lê `wait_ms` para calcular quanto esperar.
fn separar_consulta(bruta: &str) -> (Option<String>, String, u64) {
    let mut conta = None;
    let mut espera = 0;
    let mut resto = Vec::new();
    for par in bruta.split('&').filter(|p| !p.is_empty()) {
        let (k, v) = par.split_once('=').unwrap_or((par, ""));
        match k {
            "conta" => conta = Some(v.to_string()),
            "wait_ms" => {
                espera = v.parse::<u64>().unwrap_or(0).min(ESPERA_MAX_MS);
                resto.push(par);
            }
            _ => resto.push(par),
        }
    }
    (conta, resto.join("&"), espera)
}

// ---------- lado do Dot ----------

pub async fn dot(
    State(app): State<App>,
    s: SessaoEditor,
    metodo: Method,
    Path(caminho): Path<String>,
    RawQuery(consulta): RawQuery,
    corpo: Bytes,
) -> Result<Response, ApiErro> {
    if !rota_permitida(&metodo, &caminho) {
        return Err(ApiErro::new(StatusCode::NOT_FOUND, "rota_inexistente", "Pela ponte só passam GET v1/session, GET v1/events e POST v1/actions."));
    }
    let (conta_pedida, consulta, espera_ms) = separar_consulta(consulta.as_deref().unwrap_or(""));
    let conta = s.alvo(&app.db.lock().unwrap(), conta_pedida.as_deref())?;
    let corpo = if metodo == Method::POST {
        if corpo.len() > LIMITE_CORPO_DOT {
            return Err(ApiErro::new(StatusCode::PAYLOAD_TOO_LARGE, "corpo_grande", "Corpo acima de 16 KB."));
        }
        Some(serde_json::from_slice::<Value>(&corpo).map_err(|e| ApiErro::new(StatusCode::BAD_REQUEST, "json_invalido", format!("JSON inválido: {e}")))?)
    } else {
        None
    };
    let (id, rx) = app.ponte.enviar(&conta, metodo.as_str(), &caminho, &consulta, corpo).map_err(|r| match r {
        Recusa::Offline => ApiErro::new(StatusCode::SERVICE_UNAVAILABLE, "ponte_offline", "O Minecraft desta conta não está ligado à ponte agora."),
        Recusa::Cheia => ApiErro::new(StatusCode::TOO_MANY_REQUESTS, "ponte_cheia", "Pedidos demais em curso. Espere as respostas."),
    })?;
    match tokio::time::timeout(Duration::from_millis(espera_ms) + FOLGA, rx).await {
        Ok(Ok(r)) => {
            let status = StatusCode::from_u16(r.status).unwrap_or(StatusCode::BAD_GATEWAY);
            Ok((status, Json(r.corpo)).into_response())
        }
        _ => {
            app.ponte.cancelar(&conta, id);
            Err(ApiErro::new(StatusCode::GATEWAY_TIMEOUT, "ponte_sem_resposta", "O Minecraft não respondeu a tempo. Tente de novo."))
        }
    }
}

// ---------- lado do PC (mod Dotopia) ----------

/// Autentica a credencial de ponte e devolve a conta dela (None = principal).
fn exigir_ponte(db: &Connection, h: &HeaderMap) -> Result<Conta, ApiErro> {
    let recusar = || ApiErro::new(StatusCode::UNAUTHORIZED, "credencial_invalida", "Credencial de ponte ausente, inválida ou revogada.");
    let token = h
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .ok_or_else(recusar)?;
    db.query_row(
        &format!("UPDATE credenciais_ponte SET ultimo_uso_em = {AGORA} WHERE token_hash = ?1 AND revogada_em IS NULL RETURNING conta_id"),
        [sha256_hex(token.trim().as_bytes())],
        |r| r.get::<_, Option<String>>(0),
    )
    .optional()?
    .ok_or_else(recusar)
}

#[derive(Deserialize)]
pub struct EsperaPc {
    wait_ms: Option<u64>,
}

pub async fn pedidos(State(app): State<App>, headers: HeaderMap, Query(q): Query<EsperaPc>) -> Result<Json<Value>, ApiErro> {
    let conta = exigir_ponte(&app.db.lock().unwrap(), &headers)?;
    let espera = Duration::from_millis(q.wait_ms.unwrap_or(0).min(ESPERA_MAX_MS));
    Ok(Json(json!({ "pedidos": app.ponte.buscar(&conta, espera).await })))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RespostaPc {
    id: u64,
    status: u16,
    corpo: Value,
}

pub async fn respostas(State(app): State<App>, headers: HeaderMap, corpo: Corpo<RespostaPc>) -> Result<StatusCode, ApiErro> {
    let conta = exigir_ponte(&app.db.lock().unwrap(), &headers)?;
    let Json(r) = corpo?;
    if !(100..=599).contains(&r.status) {
        return Err(ApiErro::validacao(vec![Campo::novo("status", "status HTTP entre 100 e 599.")]));
    }
    if app.ponte.responder(&conta, r.id, Resposta { status: r.status, corpo: r.corpo }) {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiErro::new(StatusCode::NOT_FOUND, "pedido_inexistente", "Pedido inexistente ou já expirado."))
    }
}

// ---------- credenciais de ponte ----------

#[derive(Serialize)]
pub struct CredencialPonte {
    id: String,
    nome: String,
    conta: String,
    criada_em: String,
    ultimo_uso_em: Option<String>,
    revogada_em: Option<String>,
}

/// Devolve (id, token). O token só existe neste momento; o banco guarda apenas o hash.
pub fn criar(db: &Connection, nome: &str, conta: Option<&str>) -> Result<(String, String), ApiErro> {
    let nome = nome.trim();
    let n = nome.chars().count();
    if n == 0 || n > 60 || nome.chars().any(char::is_control) {
        return Err(ApiErro::validacao(vec![Campo::novo("nome", "Nome da credencial: de 1 a 60 caracteres.")]));
    }
    let id = format!("pon_{}", aleatorio_hex(8));
    let token = format!("redp_{}", aleatorio_hex(32));
    db.execute(
        "INSERT INTO credenciais_ponte (id, nome, token_hash, conta_id) VALUES (?1, ?2, ?3, ?4)",
        params![id, nome, sha256_hex(token.as_bytes()), conta],
    )?;
    Ok((id, token))
}

/// `conta`: None lista todas; Some(None) só a principal; Some(Some(id)) só a conta `id`.
pub fn listar(db: &Connection, conta: Option<Option<&str>>) -> rusqlite::Result<Vec<CredencialPonte>> {
    db.prepare(
        "SELECT id, nome, conta_id, criada_em, ultimo_uso_em, revogada_em FROM credenciais_ponte
         WHERE ?1 = 0 OR conta_id IS ?2 ORDER BY criada_em DESC, rowid DESC",
    )?
    .query_map(params![conta.is_some(), conta.flatten()], |r| {
        Ok(CredencialPonte {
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

pub fn revogar(db: &Connection, id: &str) -> rusqlite::Result<bool> {
    let n = db.execute(&format!("UPDATE credenciais_ponte SET revogada_em = {AGORA} WHERE id = ?1 AND revogada_em IS NULL"), [id])?;
    Ok(n == 1)
}

pub async fn listar_api(State(app): State<App>, s: SessaoEditor, Query(f): Query<FiltroConta>) -> Result<Json<Vec<CredencialPonte>>, ApiErro> {
    let db = app.db.lock().unwrap();
    let conta = s.alvo(&db, f.conta.as_deref())?;
    Ok(Json(listar(&db, Some(conta.as_deref()))?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PedidoCredencial {
    nome: String,
    #[serde(default)]
    conta: Option<String>,
}

pub async fn criar_api(State(app): State<App>, s: SessaoEditor, corpo: Corpo<PedidoCredencial>) -> Result<Response, ApiErro> {
    let Json(p) = corpo?;
    let db = app.db.lock().unwrap();
    let conta = s.alvo(&db, p.conta.as_deref())?;
    let (id, token) = criar(&db, &p.nome, conta.as_deref())?;
    tracing::info!(id, conta = contas::para_api(conta.as_deref()), usuario = s.usuario, "credencial de ponte criada");
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "nome": p.nome.trim(), "conta": contas::para_api(conta.as_deref()), "token": token }))).into_response())
}

pub async fn revogar_api(State(app): State<App>, s: SessaoEditor, Path(id): Path<String>) -> Result<StatusCode, ApiErro> {
    let db = app.db.lock().unwrap();
    let conta: Option<Option<String>> = db.query_row("SELECT conta_id FROM credenciais_ponte WHERE id = ?1", [&id], |r| r.get(0)).optional()?;
    if conta.is_some_and(|c| s.pode(c.as_deref())) && revogar(&db, &id)? {
        tracing::info!(id, "credencial de ponte revogada");
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiErro::new(StatusCode::NOT_FOUND, "nao_encontrada", "Credencial inexistente ou já revogada."))
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    const PRINCIPAL: Conta = None;

    #[tokio::test]
    async fn ida_e_volta_pelo_tunel() {
        let t = Tuneis::default();
        assert_eq!(t.enviar(&PRINCIPAL, "GET", "v1/session", "", None).err(), Some(Recusa::Offline), "sem PC: offline");
        assert!(t.buscar(&PRINCIPAL, Duration::ZERO).await.is_empty(), "PC visto, fila vazia");

        let (id, rx) = t.enviar(&PRINCIPAL, "POST", "v1/actions", "", Some(json!({"type": "say"}))).unwrap();
        let lote = t.buscar(&PRINCIPAL, Duration::ZERO).await;
        assert_eq!(lote.len(), 1);
        assert_eq!(lote[0].id, id);
        assert_eq!(lote[0].corpo, Some(json!({"type": "say"})));
        assert!(t.responder(&PRINCIPAL, id, Resposta { status: 202, corpo: json!({"accepted": true}) }));
        let r = rx.await.unwrap();
        assert_eq!((r.status, r.corpo), (202, json!({"accepted": true})));
        assert!(!t.responder(&PRINCIPAL, id, Resposta { status: 202, corpo: json!({}) }), "resposta repetida é recusada");
    }

    #[tokio::test]
    async fn contas_nao_se_misturam_e_cancelar_limpa() {
        let t = Tuneis::default();
        let amigo: Conta = Some("cta_0123456789abcdef".into());
        t.buscar(&PRINCIPAL, Duration::ZERO).await;
        assert_eq!(t.enviar(&amigo, "GET", "v1/session", "", None).err(), Some(Recusa::Offline), "PC da principal não serve ao amigo");
        let (id, _rx) = t.enviar(&PRINCIPAL, "GET", "v1/session", "", None).unwrap();
        assert!(!t.responder(&amigo, id, Resposta { status: 200, corpo: json!({}) }), "ponte do amigo não responde pedido da principal");
        t.cancelar(&PRINCIPAL, id);
        assert!(t.buscar(&PRINCIPAL, Duration::ZERO).await.is_empty());
        assert!(!t.responder(&PRINCIPAL, id, Resposta { status: 200, corpo: json!({}) }));
    }

    #[tokio::test]
    async fn long_poll_do_pc_acorda_com_pedido() {
        let t = Arc::new(Tuneis::default());
        t.buscar(&PRINCIPAL, Duration::ZERO).await;
        let t2 = t.clone();
        let espera = tokio::spawn(async move { t2.buscar(&PRINCIPAL, Duration::from_secs(5)).await });
        tokio::time::sleep(Duration::from_millis(50)).await;
        let inicio = Instant::now();
        let (id, _rx) = t.enviar(&PRINCIPAL, "GET", "v1/events", "after=3&wait_ms=20000", None).unwrap();
        let lote = espera.await.unwrap();
        assert_eq!(lote[0].id, id);
        assert!(inicio.elapsed() < Duration::from_secs(1));
    }

    #[test]
    fn fila_cheia() {
        let t = Tuneis::default();
        t.mapa.lock().unwrap().entry(PRINCIPAL).or_default().visto = Some(Instant::now());
        let guardados: Vec<_> = (0..MAX_PENDENTES).map(|_| t.enviar(&PRINCIPAL, "GET", "v1/session", "", None).unwrap()).collect();
        assert_eq!(t.enviar(&PRINCIPAL, "GET", "v1/session", "", None).err(), Some(Recusa::Cheia));
        drop(guardados);
    }

    #[test]
    fn rotas_e_consulta() {
        assert!(rota_permitida(&Method::GET, "v1/session"));
        assert!(rota_permitida(&Method::POST, "v1/actions"));
        assert!(!rota_permitida(&Method::POST, "v1/session"));
        assert!(!rota_permitida(&Method::GET, "../segredo"));
        assert_eq!(separar_consulta("after=7&wait_ms=99999&conta=cta_x"), (Some("cta_x".into()), "after=7&wait_ms=99999".into(), ESPERA_MAX_MS));
        assert_eq!(separar_consulta(""), (None, String::new(), 0));
    }
}
