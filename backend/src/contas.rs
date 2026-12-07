//! Contas de leitores e hierarquia de editores.
//!
//! - Conta principal: a do dono, guardada como `conta_id NULL`; na API se chama "principal".
//! - Contas extras (`cta_` + 16 hex): uma por amigo, com edições, credenciais de leitura e editores próprios.
//! - Editor com `conta_id NULL` é administrador: vê e publica em todas as contas e cria contas.
//!   Editor com conta só enxerga a própria; o que é de outra conta responde como inexistente.

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::{
    App, ApiErro, Campo, Corpo,
    auth::{SessaoEditor, hash_senha},
    db::{aleatorio_hex, id_valido},
};

pub const PRINCIPAL: &str = "principal";

/// Representação na API: "principal" para a conta do dono, o id para as demais.
pub fn para_api(conta: Option<&str>) -> String {
    conta.unwrap_or(PRINCIPAL).to_string()
}

/// `?conta=` das rotas do painel.
#[derive(Deserialize)]
pub struct FiltroConta {
    pub conta: Option<String>,
}

fn nao_encontrada() -> ApiErro {
    ApiErro::new(StatusCode::NOT_FOUND, "conta_inexistente", "Conta inexistente.")
}

impl SessaoEditor {
    pub fn admin(&self) -> bool {
        self.conta.is_none()
    }

    pub fn exigir_admin(&self) -> Result<(), ApiErro> {
        if self.admin() {
            Ok(())
        } else {
            Err(ApiErro::new(StatusCode::FORBIDDEN, "so_administrador", "Só o administrador pode fazer isso."))
        }
    }

    /// O editor pode ver e alterar o que pertence a `conta` (None = principal)?
    pub fn pode(&self, conta: Option<&str>) -> bool {
        self.admin() || self.conta.as_deref() == conta
    }

    /// Conta em que uma operação acontece. `pedida` vem da API ("principal", "cta_…" ou ausente).
    /// Ausente: a do editor restrito, ou a principal para o administrador.
    pub fn alvo(&self, db: &Connection, pedida: Option<&str>) -> Result<Option<String>, ApiErro> {
        let pedida = pedida.map(str::trim).filter(|p| !p.is_empty());
        if let Some(propria) = &self.conta {
            return match pedida {
                None => Ok(Some(propria.clone())),
                Some(p) if p == propria => Ok(Some(propria.clone())),
                Some(_) => Err(nao_encontrada()),
            };
        }
        match pedida {
            None | Some(PRINCIPAL) => Ok(None),
            Some(id) if existe(db, id)? => Ok(Some(id.to_string())),
            Some(_) => Err(nao_encontrada()),
        }
    }
}

pub fn existe(db: &Connection, id: &str) -> rusqlite::Result<bool> {
    db.query_row("SELECT 1 FROM contas WHERE id = ?1", [id], |_| Ok(())).optional().map(|o| o.is_some())
}

#[derive(Serialize)]
pub struct Conta {
    id: String,
    nome: String,
    criada_em: Option<String>,
    editores: Vec<String>,
    credenciais_ativas: i64,
    publicacoes: i64,
}

/// `so`: None lista todas (a principal primeiro); Some(id) só a conta `id`.
pub fn listar(db: &Connection, so: Option<&str>) -> rusqlite::Result<Vec<Conta>> {
    let mut linhas: Vec<(Option<String>, String, Option<String>)> = Vec::new();
    if so.is_none() {
        linhas.push((None, "Principal".into(), None));
    }
    let mut st = db.prepare("SELECT id, nome, criada_em FROM contas WHERE ?1 IS NULL OR id = ?1 ORDER BY criada_em, rowid")?;
    for l in st.query_map([so], |r| Ok((Some(r.get::<_, String>(0)?), r.get(1)?, Some(r.get(2)?))))? {
        linhas.push(l?);
    }
    let mut out = Vec::new();
    for (id, nome, criada_em) in linhas {
        let editores = db
            .prepare("SELECT usuario FROM editores WHERE conta_id IS ?1 ORDER BY usuario")?
            .query_map([&id], |r| r.get(0))?
            .collect::<rusqlite::Result<Vec<String>>>()?;
        let credenciais_ativas = db.query_row(
            "SELECT count(*) FROM credenciais_leitura WHERE conta_id IS ?1 AND revogada_em IS NULL",
            [&id],
            |r| r.get(0),
        )?;
        let publicacoes = db.query_row(
            "SELECT count(*) FROM revisoes r JOIN edicoes e ON e.id = r.edicao_id WHERE e.conta_id IS ?1",
            [&id],
            |r| r.get(0),
        )?;
        out.push(Conta { id: para_api(id.as_deref()), nome, criada_em, editores, credenciais_ativas, publicacoes });
    }
    Ok(out)
}

pub fn criar(db: &Connection, nome: &str) -> Result<String, ApiErro> {
    let nome = nome.trim();
    let n = nome.chars().count();
    if n == 0 || n > 60 || nome.chars().any(char::is_control) {
        return Err(ApiErro::validacao(vec![Campo::novo("nome", "Nome da conta: de 1 a 60 caracteres.")]));
    }
    let id = format!("cta_{}", aleatorio_hex(8));
    db.execute("INSERT INTO contas (id, nome) VALUES (?1, ?2)", params![id, nome])?;
    Ok(id)
}

pub fn usuario_valido(u: &str) -> bool {
    !u.is_empty() && u.len() <= 40 && u.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"._-".contains(&b))
}

pub enum Papel {
    /// Usuário novo vira administrador; usuário existente mantém o papel que tem.
    Manter,
    Administrador,
    Conta(String),
}

/// Cria o editor ou redefine a senha (encerrando as sessões dele). Devolve (conta final, sessões encerradas).
/// `senha_hash` é calculado fora, para não segurar o banco durante o argon2.
pub fn definir_editor(db: &Connection, usuario: &str, papel: &Papel, senha_hash: &str) -> Result<(Option<String>, usize), ApiErro> {
    if !usuario_valido(usuario) {
        return Err(ApiErro::validacao(vec![Campo::novo("usuario", "Usuário: 1 a 40 caracteres entre a-z, 0-9, ponto, hífen e sublinhado.")]));
    }
    if let Papel::Conta(id) = papel
        && !existe(db, id)? {
            return Err(nao_encontrada());
        }
    let atual: Option<Option<String>> = db.query_row("SELECT conta_id FROM editores WHERE usuario = ?1", [usuario], |r| r.get(0)).optional()?;
    let conta = match (papel, atual) {
        (Papel::Manter, Some(c)) => c,
        (Papel::Manter | Papel::Administrador, _) => None,
        (Papel::Conta(id), _) => Some(id.clone()),
    };
    db.execute(
        "INSERT INTO editores (usuario, senha_hash, conta_id) VALUES (?1, ?2, ?3)
         ON CONFLICT (usuario) DO UPDATE SET senha_hash = excluded.senha_hash, conta_id = excluded.conta_id",
        params![usuario, senha_hash, conta],
    )?;
    let sessoes = db.execute("DELETE FROM sessoes WHERE editor_id = (SELECT id FROM editores WHERE usuario = ?1)", [usuario])?;
    Ok((conta, sessoes))
}

// ---------- rotas do painel ----------

pub async fn listar_contas(State(app): State<App>, s: SessaoEditor) -> Result<Json<Vec<Conta>>, ApiErro> {
    Ok(Json(listar(&app.db.lock().unwrap(), s.conta.as_deref())?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PedidoConta {
    nome: String,
}

pub async fn criar_conta(State(app): State<App>, s: SessaoEditor, corpo: Corpo<PedidoConta>) -> Result<Response, ApiErro> {
    s.exigir_admin()?;
    let Json(p) = corpo?;
    let id = criar(&app.db.lock().unwrap(), &p.nome)?;
    tracing::info!(id, usuario = s.usuario, "conta criada");
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "nome": p.nome.trim() }))).into_response())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PedidoEditor {
    usuario: String,
}

/// Cria o editor de uma conta extra ou gera senha nova para ele. A senha aparece só nesta resposta.
pub async fn definir_editor_conta(State(app): State<App>, s: SessaoEditor, Path(id): Path<String>, corpo: Corpo<PedidoEditor>) -> Result<Response, ApiErro> {
    s.exigir_admin()?;
    let Json(p) = corpo?;
    let usuario = p.usuario.trim().to_string();
    if !id_valido(&id, "cta_") {
        return Err(nao_encontrada());
    }
    let senha = aleatorio_hex(12);
    let hash = tokio::task::spawn_blocking({
        let senha = senha.clone();
        move || hash_senha(&senha)
    })
    .await
    .map_err(|_| ApiErro::new(StatusCode::INTERNAL_SERVER_ERROR, "interno", "Erro interno. Tente de novo."))?;
    let db = app.db.lock().unwrap();
    // pelo painel não se move um editor entre contas nem se rebaixa um administrador
    let atual: Option<Option<String>> = db.query_row("SELECT conta_id FROM editores WHERE usuario = ?1", [&usuario], |r| r.get(0)).optional()?;
    if atual.is_some_and(|c| c.as_deref() != Some(id.as_str())) {
        return Err(ApiErro::new(StatusCode::CONFLICT, "usuario_em_uso", "Esse usuário já existe em outra conta. Escolha outro nome."));
    }
    let (_, sessoes) = definir_editor(&db, &usuario, &Papel::Conta(id.clone()), &hash)?;
    tracing::info!(conta = id, editor = usuario, usuario = s.usuario, "editor de conta definido");
    Ok((StatusCode::CREATED, Json(json!({ "usuario": usuario, "conta": id, "senha": senha, "sessoes_encerradas": sessoes }))).into_response())
}

#[cfg(test)]
mod testes {
    use super::*;

    fn banco() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        for sql in [include_str!("../migrations/0001_inicial.sql"), include_str!("../migrations/0002_contas.sql")] {
            c.execute_batch(sql).unwrap();
        }
        c
    }

    #[test]
    fn papeis_do_editor() {
        let db = banco();
        let cta = criar(&db, "Amigo").unwrap();
        assert_eq!(definir_editor(&db, "dono", &Papel::Manter, "h").unwrap().0, None, "usuário novo vira administrador");
        assert_eq!(definir_editor(&db, "amigo", &Papel::Conta(cta.clone()), "h").unwrap().0.as_deref(), Some(cta.as_str()));
        assert_eq!(definir_editor(&db, "amigo", &Papel::Manter, "h2").unwrap().0.as_deref(), Some(cta.as_str()), "trocar senha mantém a conta");
        assert_eq!(definir_editor(&db, "amigo", &Papel::Administrador, "h3").unwrap().0, None);
        assert!(definir_editor(&db, "x", &Papel::Conta("cta_0000000000000000".into()), "h").is_err());
        assert!(definir_editor(&db, "Maiúsculo", &Papel::Manter, "h").is_err());
    }
}
