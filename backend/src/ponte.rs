//! Ponte Minecraft: túnel HTTP entre os Dots e o mod Dotopia no PC de quem hospeda o mundo.
//!
//! - O Dot chama `/api/editor/minecraft/v1/...` com o mesmo Bearer de editor que usa para publicar.
//! - O mod, no PC do jogador, abre a conexão de saída com uma credencial de ponte (`redp_…`), busca os
//!   pedidos em `/api/ponte/pedidos` (long poll), executa na API local dele e devolve em `/api/ponte/respostas`.
//! - Nenhuma porta do PC fica exposta. Só passam as três rotas da API local do Dotopia.
//! - Cada credencial de ponte (um PC) tem o próprio túnel. Alcançam o túnel: o Dot da conta dona da ponte,
//!   o administrador e os Dots das contas com quem o dono compartilhou (amigo jogando no mesmo mundo).
//!   Cada pedido leva a identidade do Dot, para o mod mostrar no chat quem falou.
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
/// Pedidos em curso por ponte (na fila ou esperando a resposta do PC).
const MAX_PENDENTES: usize = 64;
const LOTE_PC: usize = 32;
const ESPERA_MAX_MS: u64 = 25_000;
/// O PC busca pedidos a cada no máximo 25 s; sem contato por mais que isso, a ponte está desligada.
const ONLINE_POR: Duration = Duration::from_secs(60);
/// Tempo extra além do `wait_ms` do Dot para o PC executar e responder.
const FOLGA: Duration = Duration::from_secs(15);

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Pedido {
    id: u64,
    metodo: String,
    caminho: String,
    consulta: String,
    corpo: Option<Value>,
    /// Quem pediu: `{"id": "<conta>", "nome": "<como aparece no chat>"}`.
    dot: Value,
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

/// Túneis por id de credencial de ponte (`pon_…`).
#[derive(Default)]
pub struct Tuneis {
    mapa: Mutex<HashMap<String, Tunel>>,
    seq: AtomicU64,
}

#[derive(Debug, PartialEq)]
pub enum Recusa {
    Offline,
    Cheia,
}

impl Tuneis {
    fn online(t: &Tunel) -> bool {
        t.visto.is_some_and(|v| v.elapsed() < ONLINE_POR)
    }

    /// Das pontes candidatas, a ligada que buscou pedidos por último.
    fn escolher(&self, candidatas: &[String]) -> Option<String> {
        let m = self.mapa.lock().unwrap();
        candidatas
            .iter()
            .filter_map(|id| m.get(id).filter(|t| Self::online(t)).map(|t| (id, t.visto)))
            .max_by_key(|(_, visto)| *visto)
            .map(|(id, _)| id.clone())
    }

    fn esta_online(&self, ponte: &str) -> bool {
        self.mapa.lock().unwrap().get(ponte).is_some_and(Self::online)
    }

    /// Enfileira um pedido do Dot e devolve onde esperar a resposta.
    fn enviar(&self, ponte: &str, metodo: &str, caminho: &str, consulta: &str, corpo: Option<Value>, dot: Value) -> Result<(u64, oneshot::Receiver<Resposta>), Recusa> {
        let mut m = self.mapa.lock().unwrap();
        let t = m.entry(ponte.to_string()).or_default();
        if !Self::online(t) {
            return Err(Recusa::Offline);
        }
        if t.esperando.len() >= MAX_PENDENTES {
            return Err(Recusa::Cheia);
        }
        let id = self.seq.fetch_add(1, Ordering::Relaxed) + 1;
        let (tx, rx) = oneshot::channel();
        t.fila.push_back(Pedido { id, metodo: metodo.into(), caminho: caminho.into(), consulta: consulta.into(), corpo, dot });
        t.esperando.insert(id, tx);
        // notify_one guarda a permissão se o PC estiver entre duas buscas
        t.aviso.notify_one();
        Ok((id, rx))
    }

    /// O pedido expirou do lado do Dot: tira da fila e esquece a espera.
    fn cancelar(&self, ponte: &str, id: u64) {
        if let Some(t) = self.mapa.lock().unwrap().get_mut(ponte) {
            t.fila.retain(|p| p.id != id);
            t.esperando.remove(&id);
        }
    }

    /// Long poll do PC: devolve os pedidos na fila, esperando até `espera` pelo primeiro. Marca o PC como visto.
    async fn buscar(&self, ponte: &str, espera: Duration) -> Vec<Pedido> {
        let fim = Instant::now() + espera;
        loop {
            let aviso = {
                let mut m = self.mapa.lock().unwrap();
                let t = m.entry(ponte.to_string()).or_default();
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
    fn responder(&self, ponte: &str, id: u64, r: Resposta) -> bool {
        let tx = self.mapa.lock().unwrap().get_mut(ponte).and_then(|t| t.esperando.remove(&id));
        tx.is_some_and(|tx| tx.send(r).is_ok())
    }
}

/// Só as rotas da API local do Dotopia passam pelo túnel.
fn rota_permitida(metodo: &Method, caminho: &str) -> bool {
    matches!((metodo.as_str(), caminho), ("GET", "v1/session") | ("GET", "v1/events") | ("POST", "v1/actions"))
}

struct Consulta {
    conta: Option<String>,
    ponte: Option<String>,
    /// O que segue para o mod (sem `conta` e `ponte`, que são do Red).
    resto: String,
    espera_ms: u64,
}

fn separar_consulta(bruta: &str) -> Consulta {
    let mut c = Consulta { conta: None, ponte: None, resto: String::new(), espera_ms: 0 };
    let mut resto = Vec::new();
    for par in bruta.split('&').filter(|p| !p.is_empty()) {
        let (k, v) = par.split_once('=').unwrap_or((par, ""));
        match k {
            "conta" => c.conta = Some(v.to_string()),
            "ponte" => c.ponte = Some(v.to_string()),
            "wait_ms" => {
                c.espera_ms = v.parse::<u64>().unwrap_or(0).min(ESPERA_MAX_MS);
                resto.push(par);
            }
            _ => resto.push(par),
        }
    }
    c.resto = resto.join("&");
    c
}

// ---------- acesso às pontes ----------

/// Pontes ativas que o editor alcança sem escolher: as da conta `conta` e as compartilhadas com ela.
fn candidatas(db: &Connection, conta: Option<&str>) -> rusqlite::Result<(Vec<String>, Vec<String>)> {
    let proprias = db
        .prepare("SELECT id FROM credenciais_ponte WHERE conta_id IS ?1 AND revogada_em IS NULL")?
        .query_map([conta], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<String>>>()?;
    let compartilhadas = db
        .prepare(
            "SELECT p.id FROM ponte_acessos a JOIN credenciais_ponte p ON p.id = a.ponte_id
             WHERE a.conta_id = ?1 AND p.revogada_em IS NULL",
        )?
        .query_map([conta], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<String>>>()?;
    Ok((proprias, compartilhadas))
}

/// O editor pode usar a ponte `id`? (dono, administrador ou conta com acesso compartilhado)
fn pode_usar(db: &Connection, s: &SessaoEditor, id: &str) -> rusqlite::Result<bool> {
    let dono: Option<Option<String>> =
        db.query_row("SELECT conta_id FROM credenciais_ponte WHERE id = ?1 AND revogada_em IS NULL", [id], |r| r.get(0)).optional()?;
    let Some(dono) = dono else { return Ok(false) };
    if s.pode(dono.as_deref()) {
        return Ok(true);
    }
    db.query_row("SELECT 1 FROM ponte_acessos WHERE ponte_id = ?1 AND conta_id IS ?2", params![id, s.conta], |_| Ok(()))
        .optional()
        .map(|o| o.is_some())
}

/// Como o Dot aparece no chat: "Dot" para a conta principal, "Dot de <nome da conta>" para as outras.
fn identidade(db: &Connection, conta: Option<&str>) -> rusqlite::Result<Value> {
    let nome = match conta {
        None => "Dot".to_string(),
        Some(id) => db
            .query_row("SELECT nome FROM contas WHERE id = ?1", [id], |r| r.get::<_, String>(0))
            .optional()?
            .map_or_else(|| "Dot".into(), |n| format!("Dot de {n}")),
    };
    Ok(json!({ "id": contas::para_api(conta), "nome": nome }))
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
    let q = separar_consulta(consulta.as_deref().unwrap_or(""));
    let offline = || ApiErro::new(StatusCode::SERVICE_UNAVAILABLE, "ponte_offline", "Nenhum Minecraft ao seu alcance está ligado à ponte agora.");
    let (ponte, dot) = {
        let db = app.db.lock().unwrap();
        let conta = s.alvo(&db, q.conta.as_deref())?;
        let dot = identidade(&db, conta.as_deref())?;
        let ponte = match &q.ponte {
            Some(id) if pode_usar(&db, &s, id)? => id.clone(),
            Some(_) => return Err(ApiErro::new(StatusCode::NOT_FOUND, "ponte_inexistente", "Ponte inexistente, revogada ou não compartilhada com você.")),
            None => {
                let (proprias, compartilhadas) = candidatas(&db, conta.as_deref())?;
                app.ponte.escolher(&proprias).or_else(|| app.ponte.escolher(&compartilhadas)).ok_or_else(offline)?
            }
        };
        (ponte, dot)
    };
    let corpo = if metodo == Method::POST {
        if corpo.len() > LIMITE_CORPO_DOT {
            return Err(ApiErro::new(StatusCode::PAYLOAD_TOO_LARGE, "corpo_grande", "Corpo acima de 16 KB."));
        }
        Some(serde_json::from_slice::<Value>(&corpo).map_err(|e| ApiErro::new(StatusCode::BAD_REQUEST, "json_invalido", format!("JSON inválido: {e}")))?)
    } else {
        None
    };
    let (id, rx) = app.ponte.enviar(&ponte, metodo.as_str(), &caminho, &q.resto, corpo, dot).map_err(|r| match r {
        Recusa::Offline => offline(),
        Recusa::Cheia => ApiErro::new(StatusCode::TOO_MANY_REQUESTS, "ponte_cheia", "Pedidos demais em curso. Espere as respostas."),
    })?;
    match tokio::time::timeout(Duration::from_millis(q.espera_ms) + FOLGA, rx).await {
        Ok(Ok(r)) => {
            let status = StatusCode::from_u16(r.status).unwrap_or(StatusCode::BAD_GATEWAY);
            Ok((status, Json(r.corpo)).into_response())
        }
        _ => {
            app.ponte.cancelar(&ponte, id);
            Err(ApiErro::new(StatusCode::GATEWAY_TIMEOUT, "ponte_sem_resposta", "O Minecraft não respondeu a tempo. Tente de novo."))
        }
    }
}

/// `GET /api/editor/minecraft/pontes`: os mundos que este Dot alcança e quais estão ligados agora.
pub async fn alcance(State(app): State<App>, s: SessaoEditor) -> Result<Json<Value>, ApiErro> {
    let db = app.db.lock().unwrap();
    let mut st = db.prepare(
        "SELECT p.id, p.nome, p.conta_id, p.conta_id IS NOT ?1 FROM credenciais_ponte p
         WHERE p.revogada_em IS NULL AND (?2 OR p.conta_id IS ?1
               OR EXISTS (SELECT 1 FROM ponte_acessos a WHERE a.ponte_id = p.id AND a.conta_id IS ?1))
         ORDER BY p.criada_em, p.rowid",
    )?;
    let lista = st
        .query_map(params![s.conta, s.admin()], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, bool>(3)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let pontes: Vec<Value> = lista
        .into_iter()
        .map(|(id, nome, conta, de_outra)| {
            json!({ "id": id, "nome": nome, "conta": contas::para_api(conta.as_deref()), "de_outra_conta": de_outra, "online": app.ponte.esta_online(&id) })
        })
        .collect();
    Ok(Json(json!({ "pontes": pontes })))
}

// ---------- lado do PC (mod Dotopia) ----------

/// Autentica a credencial de ponte e devolve o id dela.
fn exigir_ponte(db: &Connection, h: &HeaderMap) -> Result<String, ApiErro> {
    let recusar = || ApiErro::new(StatusCode::UNAUTHORIZED, "credencial_invalida", "Credencial de ponte ausente, inválida ou revogada.");
    let token = h
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .ok_or_else(recusar)?;
    db.query_row(
        &format!("UPDATE credenciais_ponte SET ultimo_uso_em = {AGORA} WHERE token_hash = ?1 AND revogada_em IS NULL RETURNING id"),
        [sha256_hex(token.trim().as_bytes())],
        |r| r.get::<_, String>(0),
    )
    .optional()?
    .ok_or_else(recusar)
}

#[derive(Deserialize)]
pub struct EsperaPc {
    wait_ms: Option<u64>,
}

pub async fn pedidos(State(app): State<App>, headers: HeaderMap, Query(q): Query<EsperaPc>) -> Result<Json<Value>, ApiErro> {
    let ponte = exigir_ponte(&app.db.lock().unwrap(), &headers)?;
    let espera = Duration::from_millis(q.wait_ms.unwrap_or(0).min(ESPERA_MAX_MS));
    Ok(Json(json!({ "pedidos": app.ponte.buscar(&ponte, espera).await })))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RespostaPc {
    id: u64,
    status: u16,
    corpo: Value,
}

pub async fn respostas(State(app): State<App>, headers: HeaderMap, corpo: Corpo<RespostaPc>) -> Result<StatusCode, ApiErro> {
    let ponte = exigir_ponte(&app.db.lock().unwrap(), &headers)?;
    let Json(r) = corpo?;
    if !(100..=599).contains(&r.status) {
        return Err(ApiErro::validacao(vec![Campo::novo("status", "status HTTP entre 100 e 599.")]));
    }
    if app.ponte.responder(&ponte, r.id, Resposta { status: r.status, corpo: r.corpo }) {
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
    /// Contas cujo Dot também pode usar esta ponte.
    compartilhada_com: Vec<String>,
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
        "SELECT id, nome, conta_id, criada_em, ultimo_uso_em, revogada_em,
                (SELECT group_concat(a.conta_id, ',') FROM ponte_acessos a WHERE a.ponte_id = p.id)
         FROM credenciais_ponte p WHERE ?1 = 0 OR conta_id IS ?2 ORDER BY criada_em DESC, rowid DESC",
    )?
    .query_map(params![conta.is_some(), conta.flatten()], |r| {
        Ok(CredencialPonte {
            id: r.get(0)?,
            nome: r.get(1)?,
            conta: contas::para_api(r.get::<_, Option<String>>(2)?.as_deref()),
            criada_em: r.get(3)?,
            ultimo_uso_em: r.get(4)?,
            revogada_em: r.get(5)?,
            compartilhada_com: r.get::<_, Option<String>>(6)?.map(|s| s.split(',').map(String::from).collect()).unwrap_or_default(),
        })
    })?
    .collect()
}

pub fn revogar(db: &Connection, id: &str) -> rusqlite::Result<bool> {
    let n = db.execute(&format!("UPDATE credenciais_ponte SET revogada_em = {AGORA} WHERE id = ?1 AND revogada_em IS NULL"), [id])?;
    Ok(n == 1)
}

/// Libera (`liberar = true`) ou tira o acesso da conta `amiga` à ponte `id`. Erro se a ponte ou a conta não existirem.
pub fn compartilhar(db: &Connection, id: &str, amiga: &str, liberar: bool) -> Result<bool, ApiErro> {
    let dono: Option<Option<String>> =
        db.query_row("SELECT conta_id FROM credenciais_ponte WHERE id = ?1 AND revogada_em IS NULL", [id], |r| r.get(0)).optional()?;
    let Some(dono) = dono else {
        return Err(ApiErro::new(StatusCode::NOT_FOUND, "nao_encontrada", "Ponte inexistente ou revogada."));
    };
    if !contas::existe(db, amiga)? || dono.as_deref() == Some(amiga) {
        return Err(ApiErro::validacao(vec![Campo::novo("conta", "conta: o id (cta_…) de outra conta existente.")]));
    }
    let n = if liberar {
        db.execute("INSERT OR IGNORE INTO ponte_acessos (ponte_id, conta_id) VALUES (?1, ?2)", params![id, amiga])?
    } else {
        db.execute("DELETE FROM ponte_acessos WHERE ponte_id = ?1 AND conta_id = ?2", params![id, amiga])?
    };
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

/// Só quem administra a ponte (editor da conta dona ou administrador) mexe nela. O resto responde como inexistente.
fn exigir_dono(db: &Connection, s: &SessaoEditor, id: &str) -> Result<(), ApiErro> {
    let conta: Option<Option<String>> = db.query_row("SELECT conta_id FROM credenciais_ponte WHERE id = ?1", [id], |r| r.get(0)).optional()?;
    if conta.is_some_and(|c| s.pode(c.as_deref())) {
        Ok(())
    } else {
        Err(ApiErro::new(StatusCode::NOT_FOUND, "nao_encontrada", "Credencial inexistente ou já revogada."))
    }
}

pub async fn revogar_api(State(app): State<App>, s: SessaoEditor, Path(id): Path<String>) -> Result<StatusCode, ApiErro> {
    let db = app.db.lock().unwrap();
    exigir_dono(&db, &s, &id)?;
    if revogar(&db, &id)? {
        tracing::info!(id, "credencial de ponte revogada");
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiErro::new(StatusCode::NOT_FOUND, "nao_encontrada", "Credencial inexistente ou já revogada."))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PedidoAcesso {
    conta: String,
}

async fn acesso(app: App, s: SessaoEditor, id: String, corpo: Corpo<PedidoAcesso>, liberar: bool) -> Result<StatusCode, ApiErro> {
    let Json(p) = corpo?;
    let db = app.db.lock().unwrap();
    exigir_dono(&db, &s, &id)?;
    compartilhar(&db, &id, p.conta.trim(), liberar)?;
    tracing::info!(id, conta = p.conta.trim(), liberar, usuario = s.usuario, "acesso à ponte alterado");
    Ok(StatusCode::NO_CONTENT)
}

pub async fn compartilhar_api(State(app): State<App>, s: SessaoEditor, Path(id): Path<String>, corpo: Corpo<PedidoAcesso>) -> Result<StatusCode, ApiErro> {
    acesso(app, s, id, corpo, true).await
}

pub async fn descompartilhar_api(State(app): State<App>, s: SessaoEditor, Path(id): Path<String>, corpo: Corpo<PedidoAcesso>) -> Result<StatusCode, ApiErro> {
    acesso(app, s, id, corpo, false).await
}

#[cfg(test)]
mod testes {
    use super::*;

    const PC: &str = "pon_0000000000000001";

    fn dot() -> Value {
        json!({"id": "principal", "nome": "Dot"})
    }

    #[tokio::test]
    async fn ida_e_volta_pelo_tunel() {
        let t = Tuneis::default();
        assert_eq!(t.enviar(PC, "GET", "v1/session", "", None, dot()).err(), Some(Recusa::Offline), "sem PC: offline");
        assert!(t.buscar(PC, Duration::ZERO).await.is_empty(), "PC visto, fila vazia");

        let (id, rx) = t.enviar(PC, "POST", "v1/actions", "", Some(json!({"type": "say"})), dot()).unwrap();
        let lote = t.buscar(PC, Duration::ZERO).await;
        assert_eq!(lote.len(), 1);
        assert_eq!(lote[0].id, id);
        assert_eq!(lote[0].corpo, Some(json!({"type": "say"})));
        assert_eq!(lote[0].dot, dot());
        assert!(t.responder(PC, id, Resposta { status: 202, corpo: json!({"accepted": true}) }));
        let r = rx.await.unwrap();
        assert_eq!((r.status, r.corpo), (202, json!({"accepted": true})));
        assert!(!t.responder(PC, id, Resposta { status: 202, corpo: json!({}) }), "resposta repetida é recusada");
    }

    #[tokio::test]
    async fn pontes_nao_se_misturam_e_cancelar_limpa() {
        let t = Tuneis::default();
        let outro = "pon_0000000000000002";
        t.buscar(PC, Duration::ZERO).await;
        assert_eq!(t.enviar(outro, "GET", "v1/session", "", None, dot()).err(), Some(Recusa::Offline));
        let (id, _rx) = t.enviar(PC, "GET", "v1/session", "", None, dot()).unwrap();
        assert!(!t.responder(outro, id, Resposta { status: 200, corpo: json!({}) }), "outra ponte não responde pedido desta");
        t.cancelar(PC, id);
        assert!(t.buscar(PC, Duration::ZERO).await.is_empty());
        assert!(!t.responder(PC, id, Resposta { status: 200, corpo: json!({}) }));
    }

    #[tokio::test]
    async fn escolhe_a_ponte_ligada() {
        let t = Tuneis::default();
        let outro = "pon_0000000000000002".to_string();
        assert_eq!(t.escolher(&[PC.into(), outro.clone()]), None);
        t.buscar(&outro, Duration::ZERO).await;
        assert_eq!(t.escolher(&[PC.into(), outro.clone()]), Some(outro.clone()));
        assert_eq!(t.escolher(&[PC.into()]), None);
    }

    #[tokio::test]
    async fn long_poll_do_pc_acorda_com_pedido() {
        let t = Arc::new(Tuneis::default());
        t.buscar(PC, Duration::ZERO).await;
        let t2 = t.clone();
        let espera = tokio::spawn(async move { t2.buscar(PC, Duration::from_secs(5)).await });
        tokio::time::sleep(Duration::from_millis(50)).await;
        let inicio = Instant::now();
        let (id, _rx) = t.enviar(PC, "GET", "v1/events", "after=3&wait_ms=20000", None, dot()).unwrap();
        let lote = espera.await.unwrap();
        assert_eq!(lote[0].id, id);
        assert!(inicio.elapsed() < Duration::from_secs(1));
    }

    #[test]
    fn fila_cheia() {
        let t = Tuneis::default();
        t.mapa.lock().unwrap().entry(PC.into()).or_default().visto = Some(Instant::now());
        let guardados: Vec<_> = (0..MAX_PENDENTES).map(|_| t.enviar(PC, "GET", "v1/session", "", None, dot()).unwrap()).collect();
        assert_eq!(t.enviar(PC, "GET", "v1/session", "", None, dot()).err(), Some(Recusa::Cheia));
        drop(guardados);
    }

    #[test]
    fn rotas_e_consulta() {
        assert!(rota_permitida(&Method::GET, "v1/session"));
        assert!(rota_permitida(&Method::POST, "v1/actions"));
        assert!(!rota_permitida(&Method::POST, "v1/session"));
        assert!(!rota_permitida(&Method::GET, "../segredo"));
        let c = separar_consulta("after=7&wait_ms=99999&conta=cta_x&ponte=pon_y");
        assert_eq!((c.conta.as_deref(), c.ponte.as_deref(), c.resto.as_str(), c.espera_ms), (Some("cta_x"), Some("pon_y"), "after=7&wait_ms=99999", ESPERA_MAX_MS));
        assert_eq!(separar_consulta("").resto, "");
    }

    /// Dono, amigo com acesso, amigo sem acesso e administrador, com o banco de verdade.
    #[test]
    fn compartilhar_libera_so_a_conta_amiga() {
        let db = Connection::open_in_memory().unwrap();
        for sql in [
            include_str!("../migrations/0001_inicial.sql"),
            include_str!("../migrations/0002_contas.sql"),
            include_str!("../migrations/0003_ponte.sql"),
        ] {
            db.execute_batch(sql).unwrap();
        }
        db.execute_batch("INSERT INTO contas (id, nome) VALUES ('cta_000000000000000a', 'João'), ('cta_000000000000000b', 'Ana');").unwrap();
        let (pc, _) = criar(&db, "PC do Felipe", None).unwrap();
        let joao = SessaoEditor::teste(Some("cta_000000000000000a"));
        let ana = SessaoEditor::teste(Some("cta_000000000000000b"));

        assert!(pode_usar(&db, &SessaoEditor::teste(None), &pc).unwrap(), "administrador/dono principal");
        assert!(!pode_usar(&db, &joao, &pc).unwrap(), "sem compartilhar, o amigo não alcança");
        assert!(compartilhar(&db, &pc, "cta_000000000000000a", true).unwrap());
        assert!(pode_usar(&db, &joao, &pc).unwrap());
        assert!(!pode_usar(&db, &ana, &pc).unwrap(), "só a conta liberada");
        assert_eq!(candidatas(&db, Some("cta_000000000000000a")).unwrap(), (vec![], vec![pc.clone()]));
        assert_eq!(listar(&db, None).unwrap()[0].compartilhada_com, vec!["cta_000000000000000a".to_string()]);
        assert_eq!(identidade(&db, Some("cta_000000000000000a")).unwrap(), json!({"id": "cta_000000000000000a", "nome": "Dot de João"}));
        assert!(compartilhar(&db, &pc, "cta_inexistente", true).is_err());

        assert!(compartilhar(&db, &pc, "cta_000000000000000a", false).unwrap());
        assert!(!pode_usar(&db, &joao, &pc).unwrap(), "descompartilhar corta");
        compartilhar(&db, &pc, "cta_000000000000000a", true).unwrap();
        revogar(&db, &pc).unwrap();
        assert!(!pode_usar(&db, &joao, &pc).unwrap(), "ponte revogada não serve a ninguém");
    }
}
