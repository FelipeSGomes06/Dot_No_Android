use std::collections::{HashMap, HashSet};

use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::{
    App, ApiErro, Campo, Corpo,
    auth::{SessaoEditor, exigir_leitura},
    contas::{FiltroConta, para_api},
    db::{AGORA, aleatorio_hex, id_valido, sha256_hex},
};

pub const VERSAO_CONTRATO: u32 = 1;
pub const MAX_MATERIAS: usize = 12;
/// Publicações guardadas por conta. Ao publicar, as mais antigas da mesma conta são apagadas.
pub const MEMORIA_POR_CONTA: usize = 10;
const CATEGORIAS: [&str; 3] = ["ia", "hardware", "f1"];
const STATUS: [&str; 2] = ["rumor", "confirmado"];
/// Resposta de /api/v1/edicao antes da primeira publicação.
const VAZIA: &str = r#"{"versao_contrato":1,"edicao":null}"#;

#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Fonte {
    pub nome: String,
    pub url: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Materia {
    pub id: String,
    pub titulo: String,
    pub chamada: String,
    pub resumo: String,
    pub categoria: String,
    pub status: String,
    pub fonte: Fonte,
}

fn url_http(s: &str) -> Option<url::Url> {
    url::Url::parse(s)
        .ok()
        .filter(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some_and(|h| !h.is_empty()))
}

/// Apara espaços e normaliza URLs válidas (ex.: espaço vira %20) antes de validar e guardar.
fn normalizar(ms: &mut [Materia]) {
    for m in ms {
        for s in [&mut m.titulo, &mut m.chamada, &mut m.resumo, &mut m.fonte.nome, &mut m.fonte.url] {
            *s = s.trim().replace("\r\n", "\n");
        }
        if let Some(u) = url_http(&m.fonte.url) {
            m.fonte.url = u.to_string();
        }
    }
}

/// Rascunho aceita campos vazios; `publicar` exige tudo preenchido e manchete escolhida.
pub fn validar(ms: &[Materia], manchete: Option<&str>, publicar: bool) -> Vec<Campo> {
    let mut e = Vec::new();
    if ms.len() > MAX_MATERIAS {
        e.push(Campo::novo("materias", format!("A edição comporta no máximo {MAX_MATERIAS} matérias.")));
    }
    if publicar && ms.is_empty() {
        e.push(Campo::novo("materias", "Inclua pelo menos uma matéria antes de publicar."));
    }
    let mut vistos = HashSet::new();
    for (i, m) in ms.iter().enumerate() {
        let n = i + 1;
        if !id_valido(&m.id, "mat_") || !vistos.insert(m.id.as_str()) {
            e.push(Campo::novo(format!("materias.{i}"), format!("Matéria {n}: identificador inválido ou repetido.")));
            continue;
        }
        for (campo, rotulo, valor, max, multilinha) in [
            ("titulo", "Título", &m.titulo, 120, false),
            ("chamada", "Chamada", &m.chamada, 180, false),
            ("resumo", "Resumo", &m.resumo, 1200, true),
            ("fonte.nome", "Nome da fonte", &m.fonte.nome, 80, false),
            ("fonte.url", "Link da fonte", &m.fonte.url, 2000, false),
        ] {
            let c = valor.chars().count();
            let erro = if publicar && c == 0 {
                Some("obrigatório para publicar".to_string())
            } else if c > max {
                Some(format!("máximo de {max} caracteres (tem {c})"))
            } else if valor.chars().any(|ch| ch.is_control() && !(multilinha && ch == '\n')) {
                Some("contém caracteres de controle".into())
            } else if campo == "fonte.url" && c > 0 && url_http(valor).is_none() {
                Some("use um endereço completo começando com http:// ou https://".into())
            } else {
                None
            };
            if let Some(erro) = erro {
                e.push(Campo::novo(format!("{}.{campo}", m.id), format!("Matéria {n} · {rotulo}: {erro}.")));
            }
        }
        if !CATEGORIAS.contains(&m.categoria.as_str()) {
            e.push(Campo::novo(format!("{}.categoria", m.id), format!("Matéria {n} · Categoria: escolha IA, Hardware ou F1.")));
        }
        if !STATUS.contains(&m.status.as_str()) {
            e.push(Campo::novo(format!("{}.status", m.id), format!("Matéria {n} · Apuração: escolha rumor ou confirmado.")));
        }
    }
    match manchete {
        Some(id) if !ms.iter().any(|m| m.id == id) => e.push(Campo::novo("manchete", "A manchete escolhida não está entre as matérias.")),
        None if publicar => e.push(Campo::novo("manchete", "Escolha qual matéria é a manchete antes de publicar.")),
        _ => {}
    }
    e
}

// ---------- leitura pública autenticada (Android) ----------

pub fn etag(corpo: &str) -> String {
    format!("\"{}\"", &sha256_hex(corpo.as_bytes())[..32])
}

/// If-None-Match com comparação fraca (RFC 9110 §13.1.2): aceita lista, W/ e *.
pub fn corresponde(h: &HeaderMap, etag: &str) -> bool {
    h.get_all(header::IF_NONE_MATCH)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(','))
        .map(str::trim)
        .any(|t| t == "*" || t.trim_start_matches("W/") == etag)
}

pub async fn leitura(State(app): State<App>, h: HeaderMap) -> Result<Response, ApiErro> {
    let atual: Option<(String, String)> = {
        let db = app.db.lock().unwrap();
        let conta = exigir_leitura(&db, &h)?; // autentica antes de olhar o ETag
        // cada credencial só lê a última publicação da própria conta
        db.query_row(
            "SELECT r.corpo, r.etag FROM revisoes r JOIN edicoes e ON e.id = r.edicao_id WHERE e.conta_id IS ?1 ORDER BY r.id DESC LIMIT 1",
            [conta],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
    };
    let (corpo, tag) = atual.unwrap_or_else(|| (VAZIA.to_string(), etag(VAZIA)));
    // private: nenhum cache compartilhado guarda; no-cache: o app pode guardar mas revalida.
    let base = [(header::ETAG, tag.clone()), (header::CACHE_CONTROL, "private, no-cache".into()), (header::VARY, "Authorization".into())];
    if corresponde(&h, &tag) {
        return Ok((StatusCode::NOT_MODIFIED, base).into_response());
    }
    Ok((base, [(header::CONTENT_TYPE, "application/json; charset=utf-8")], corpo).into_response())
}

// ---------- painel do editor ----------

#[derive(Serialize)]
pub struct Edicao {
    id: String,
    /// "principal" ou o id da conta
    conta: String,
    versao: i64,
    manchete_id: Option<String>,
    materias: Vec<Materia>,
    atualizada_em: String,
    /// rascunho (nunca publicada) | publicada (igual ao que os leitores veem) | alterada (há mudanças não publicadas)
    situacao: &'static str,
    revisao: Option<i64>,
    publicada_em: Option<String>,
    /// é a edição que /api/v1/edicao serve agora para os leitores da conta dela
    no_ar: bool,
}

/// Uma edição pelo id (qualquer conta) ou a lista de uma conta.
enum Filtro<'a> {
    Id(&'a str),
    Conta(Option<&'a str>),
}

fn carregar(db: &Connection, filtro: Filtro) -> Result<Vec<Edicao>, ApiErro> {
    let (id, por_conta, conta) = match filtro {
        Filtro::Id(id) => (Some(id), false, None),
        Filtro::Conta(c) => (None, true, c),
    };
    let mut st = db.prepare(
        "SELECT e.id, e.versao, e.manchete_id, e.materias, e.atualizada_em, r.revisao, r.versao_rascunho, r.publicada_em,
                COALESCE(e.id = (SELECT r2.edicao_id FROM revisoes r2 JOIN edicoes e2 ON e2.id = r2.edicao_id
                                 WHERE e2.conta_id IS e.conta_id ORDER BY r2.id DESC LIMIT 1), 0),
                e.conta_id
         FROM edicoes e
         LEFT JOIN revisoes r ON r.id = (SELECT max(id) FROM revisoes WHERE edicao_id = e.id)
         WHERE (?1 IS NULL OR e.id = ?1) AND (?2 = 0 OR e.conta_id IS ?3)
         ORDER BY e.atualizada_em DESC, e.rowid DESC
         LIMIT 50", // shortcut: só as 50 mais recentes; paginar se o Red precisar retomar edições antigas
    )?;
    let linhas = st.query_map(params![id, por_conta, conta], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, Option<String>>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, Option<i64>>(5)?,
            r.get::<_, Option<i64>>(6)?,
            r.get::<_, Option<String>>(7)?,
            r.get::<_, bool>(8)?,
            r.get::<_, Option<String>>(9)?,
        ))
    })?;
    let mut out = Vec::new();
    for l in linhas {
        let (id, versao, manchete_id, materias, atualizada_em, revisao, versao_publicada, publicada_em, no_ar, conta) = l?;
        let situacao = match versao_publicada {
            None => "rascunho",
            Some(v) if v == versao => "publicada",
            Some(_) => "alterada",
        };
        out.push(Edicao { id, conta: para_api(conta.as_deref()), versao, manchete_id, materias: serde_json::from_str(&materias)?, atualizada_em, situacao, revisao, publicada_em, no_ar });
    }
    Ok(out)
}

fn nao_encontrada() -> ApiErro {
    ApiErro::new(StatusCode::NOT_FOUND, "nao_encontrada", "Edição não encontrada.")
}

fn uma(db: &Connection, id: &str) -> Result<Edicao, ApiErro> {
    carregar(db, Filtro::Id(id))?.pop().ok_or_else(nao_encontrada)
}

/// 404 se a edição não existe ou é de uma conta que o editor não acessa (ele não fica sabendo que existe).
fn exigir_acesso(db: &Connection, s: &SessaoEditor, id: &str) -> Result<(), ApiErro> {
    let conta: Option<Option<String>> = db.query_row("SELECT conta_id FROM edicoes WHERE id = ?1", [id], |r| r.get(0)).optional()?;
    match conta {
        Some(c) if s.pode(c.as_deref()) => Ok(()),
        _ => Err(nao_encontrada()),
    }
}

pub async fn listar(State(app): State<App>, s: SessaoEditor, Query(f): Query<FiltroConta>) -> Result<Json<Vec<Edicao>>, ApiErro> {
    let db = app.db.lock().unwrap();
    let conta = s.alvo(&db, f.conta.as_deref())?;
    Ok(Json(carregar(&db, Filtro::Conta(conta.as_deref()))?))
}

pub async fn criar(State(app): State<App>, s: SessaoEditor, Query(f): Query<FiltroConta>) -> Result<Response, ApiErro> {
    let db = app.db.lock().unwrap();
    let conta = s.alvo(&db, f.conta.as_deref())?;
    let id = format!("ed_{}", aleatorio_hex(8));
    db.execute("INSERT INTO edicoes (id, conta_id) VALUES (?1, ?2)", params![id, conta])?;
    Ok((StatusCode::CREATED, Json(uma(&db, &id)?)).into_response())
}

pub async fn obter(State(app): State<App>, s: SessaoEditor, Path(id): Path<String>) -> Result<Json<Edicao>, ApiErro> {
    let db = app.db.lock().unwrap();
    exigir_acesso(&db, &s, &id)?;
    Ok(Json(uma(&db, &id)?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PedidoSalvar {
    versao: i64,
    manchete_id: Option<String>,
    materias: Vec<Materia>,
}

fn conflito() -> ApiErro {
    ApiErro::new(StatusCode::CONFLICT, "versao_desatualizada", "Este rascunho foi alterado em outra aba ou sessão. Recarregue a edição antes de continuar.")
}

pub async fn salvar(State(app): State<App>, s: SessaoEditor, Path(id): Path<String>, corpo: Corpo<PedidoSalvar>) -> Result<Json<Edicao>, ApiErro> {
    exigir_acesso(&app.db.lock().unwrap(), &s, &id)?;
    let Json(mut p) = corpo?;
    normalizar(&mut p.materias);
    let erros = validar(&p.materias, p.manchete_id.as_deref(), false);
    if !erros.is_empty() {
        return Err(ApiErro::validacao(erros));
    }
    let db = app.db.lock().unwrap();
    let n = db.execute(
        &format!("UPDATE edicoes SET manchete_id = ?1, materias = ?2, versao = versao + 1, atualizada_em = {AGORA} WHERE id = ?3 AND versao = ?4"),
        params![p.manchete_id, serde_json::to_string(&p.materias)?, id, p.versao],
    )?;
    if n == 0 {
        uma(&db, &id)?; // 404 se não existe
        return Err(conflito());
    }
    Ok(Json(uma(&db, &id)?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PedidoPublicar {
    versao: i64,
}

#[derive(Serialize)]
struct Publicada<'a> {
    versao_contrato: u32,
    edicao: EdicaoPublicada<'a>,
}

#[derive(Serialize)]
struct EdicaoPublicada<'a> {
    id: &'a str,
    revisao: i64,
    publicada_em: &'a str,
    manchete_id: &'a str,
    materias: &'a [Materia],
}

/// Publica a versão `versao` do rascunho. A mesma versão publicada de novo devolve a revisão existente.
pub async fn publicar(State(app): State<App>, s: SessaoEditor, Path(id): Path<String>, corpo: Corpo<PedidoPublicar>) -> Result<Response, ApiErro> {
    let Json(p) = corpo?;
    let mut db = app.db.lock().unwrap();
    exigir_acesso(&db, &s, &id)?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let ja = tx
        .query_row("SELECT revisao FROM revisoes WHERE edicao_id = ?1 AND versao_rascunho = ?2", params![id, p.versao], |r| r.get::<_, i64>(0))
        .optional()?;
    if ja.is_some() {
        drop(tx);
        return Ok(Json(json!({ "repetida": true, "edicao": uma(&db, &id)? })).into_response());
    }
    let (versao, manchete, materias, conta): (i64, Option<String>, String, Option<String>) = tx
        .query_row("SELECT versao, manchete_id, materias, conta_id FROM edicoes WHERE id = ?1", [&id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .optional()?
        .ok_or_else(nao_encontrada)?;
    if versao != p.versao {
        return Err(conflito());
    }
    let materias: Vec<Materia> = serde_json::from_str(&materias)?;
    let erros = validar(&materias, manchete.as_deref(), true);
    if !erros.is_empty() {
        return Err(ApiErro::validacao(erros));
    }
    let revisao: i64 = tx.query_row("SELECT coalesce(max(revisao), 0) + 1 FROM revisoes WHERE edicao_id = ?1", [&id], |r| r.get(0))?;
    let agora: String = tx.query_row(&format!("SELECT {AGORA}"), [], |r| r.get(0))?;
    let corpo = serde_json::to_string(&Publicada {
        versao_contrato: VERSAO_CONTRATO,
        edicao: EdicaoPublicada { id: &id, revisao, publicada_em: &agora, manchete_id: manchete.as_deref().unwrap_or_default(), materias: &materias },
    })?;
    tx.execute(
        "INSERT INTO revisoes (edicao_id, revisao, versao_rascunho, publicada_em, corpo, etag) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, revisao, versao, agora, corpo, etag(&corpo)],
    )?;
    let apagadas = podar(&tx, conta.as_deref())?;
    tx.commit()?;
    tracing::info!(edicao = id, revisao, conta = para_api(conta.as_deref()), apagadas, usuario = s.usuario, "edição publicada");
    Ok((StatusCode::CREATED, Json(json!({ "repetida": false, "edicao": uma(&db, &id)? }))).into_response())
}

/// Guarda só as `MEMORIA_POR_CONTA` publicações mais recentes da conta. Uma edição cujas publicações
/// foram todas apagadas também sai, a menos que tenha mudanças não publicadas (aí volta a ser rascunho).
/// Devolve quantas publicações foram apagadas.
fn podar(db: &Connection, conta: Option<&str>) -> rusqlite::Result<usize> {
    let velhas = db
        .prepare(
            "SELECT r.id, r.edicao_id, r.versao_rascunho FROM revisoes r JOIN edicoes e ON e.id = r.edicao_id
             WHERE e.conta_id IS ?1 ORDER BY r.id DESC LIMIT -1 OFFSET ?2",
        )?
        .query_map(params![conta, MEMORIA_POR_CONTA as i64], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut ultima_versao: HashMap<String, i64> = HashMap::new();
    for (id, edicao, versao) in &velhas {
        db.execute("DELETE FROM revisoes WHERE id = ?1", [id])?;
        let v = ultima_versao.entry(edicao.clone()).or_insert(*versao);
        *v = (*v).max(*versao);
    }
    for (edicao, versao) in ultima_versao {
        db.execute(
            "DELETE FROM edicoes WHERE id = ?1 AND versao <= ?2 AND NOT EXISTS (SELECT 1 FROM revisoes WHERE edicao_id = ?1)",
            params![edicao, versao],
        )?;
    }
    Ok(velhas.len())
}

pub async fn historico(State(app): State<App>, s: SessaoEditor, Query(f): Query<FiltroConta>) -> Result<Json<Vec<serde_json::Value>>, ApiErro> {
    let db = app.db.lock().unwrap();
    let conta = s.alvo(&db, f.conta.as_deref())?;
    // no máximo MEMORIA_POR_CONTA por conta (as antigas são apagadas ao publicar)
    let mut st = db.prepare(
        "SELECT r.id, r.etag, r.corpo, r.id = (SELECT max(r2.id) FROM revisoes r2 JOIN edicoes e2 ON e2.id = r2.edicao_id WHERE e2.conta_id IS ?1)
         FROM revisoes r JOIN edicoes e ON e.id = r.edicao_id WHERE e.conta_id IS ?1 ORDER BY r.id DESC LIMIT 200",
    )?;
    let linhas = st.query_map([conta], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, bool>(3)?)))?;
    let mut out = Vec::new();
    for l in linhas {
        let (id, etag, corpo, no_ar) = l?;
        let corpo: serde_json::Value = serde_json::from_str(&corpo)?;
        out.push(json!({ "id": id, "etag": etag, "no_ar": no_ar, "edicao": corpo["edicao"] }));
    }
    Ok(Json(out))
}

#[cfg(test)]
mod testes {
    use super::*;

    fn materia(url: &str) -> Materia {
        Materia {
            id: "mat_0123456789abcdef".into(),
            titulo: "T".into(),
            chamada: "C".into(),
            resumo: "R".into(),
            categoria: "ia".into(),
            status: "rumor".into(),
            fonte: Fonte { nome: "F".into(), url: url.into() },
        }
    }

    #[test]
    fn valida_url_e_requisitos_de_publicacao() {
        let ok = vec![materia("https://exemplo.com/a")];
        assert!(validar(&ok, Some("mat_0123456789abcdef"), true).is_empty());
        assert_eq!(validar(&ok, None, true)[0].campo, "manchete");
        assert!(validar(&ok, None, false).is_empty(), "rascunho não exige manchete");
        for ruim in ["javascript:alert(1)", "ftp://x.com", "exemplo.com", "http://"] {
            assert!(!validar(&[materia(ruim)], None, false).is_empty(), "{ruim} deveria ser recusada");
        }
        let mut vazia = materia("");
        vazia.titulo.clear();
        assert!(validar(std::slice::from_ref(&vazia), None, false).is_empty(), "rascunho aceita vazio");
        assert_eq!(validar(&[vazia], Some("mat_0123456789abcdef"), true).len(), 2);
    }

    #[test]
    fn memoria_de_dez_publicacoes_por_conta() {
        let db = Connection::open_in_memory().unwrap();
        for sql in [include_str!("../migrations/0001_inicial.sql"), include_str!("../migrations/0002_contas.sql")] {
            db.execute_batch(sql).unwrap();
        }
        let amigo = crate::contas::criar(&db, "Amigo").unwrap();
        let publicar = |ed: &str, conta: Option<&str>, versao: i64| {
            db.execute("INSERT OR IGNORE INTO edicoes (id, conta_id) VALUES (?1, ?2)", params![ed, conta]).unwrap();
            db.execute("UPDATE edicoes SET versao = ?2 WHERE id = ?1", params![ed, versao]).unwrap();
            let rev: i64 = db.query_row("SELECT coalesce(max(revisao), 0) + 1 FROM revisoes WHERE edicao_id = ?1", [ed], |r| r.get(0)).unwrap();
            db.execute(
                "INSERT INTO revisoes (edicao_id, revisao, versao_rascunho, publicada_em, corpo, etag) VALUES (?1, ?2, ?3, 'x', '{}', 'e')",
                params![ed, rev, versao],
            )
            .unwrap();
            podar(&db, conta).unwrap()
        };
        let conta_revs = |conta: Option<&str>| -> i64 {
            db.query_row("SELECT count(*) FROM revisoes r JOIN edicoes e ON e.id = r.edicao_id WHERE e.conta_id IS ?1", [conta], |r| r.get(0)).unwrap()
        };
        // a edição "velha" da principal é republicada e depois editada sem publicar: tem que sobreviver como rascunho
        publicar("ed_velha", None, 1);
        db.execute("UPDATE edicoes SET versao = 2 WHERE id = 'ed_velha'", []).unwrap();
        publicar("ed_sumir", None, 1);
        for i in 0..12 {
            publicar(&format!("ed_a{i}"), Some(&amigo), 1);
        }
        assert_eq!(conta_revs(None), 2, "publicar na conta do amigo não poda a principal");
        for i in 0..9 {
            publicar(&format!("ed_p{i}"), None, 1);
        }
        assert_eq!(conta_revs(None), 10);
        assert_eq!(conta_revs(Some(&amigo)), 10);
        assert_eq!(publicar("ed_p9", None, 1), 1);
        assert_eq!(conta_revs(None), 10);
        let existe = |id: &str| db.query_row("SELECT 1 FROM edicoes WHERE id = ?1", [id], |_| Ok(())).optional().unwrap().is_some();
        assert!(existe("ed_velha"), "edição com mudanças não publicadas fica");
        assert!(!existe("ed_sumir"), "edição sem publicação restante sai");
        assert!(!existe("ed_a0") && existe("ed_a2"), "amigo guarda as 10 últimas");
    }

    #[test]
    fn if_none_match() {
        let mut h = HeaderMap::new();
        assert!(!corresponde(&h, "\"abc\""));
        h.insert(header::IF_NONE_MATCH, "\"x\", W/\"abc\"".parse().unwrap());
        assert!(corresponde(&h, "\"abc\""));
        h.insert(header::IF_NONE_MATCH, "\"abcd\"".parse().unwrap());
        assert!(!corresponde(&h, "\"abc\""));
    }
}
