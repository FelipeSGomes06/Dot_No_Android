mod auth;
mod contas;
mod db;
mod edicoes;
mod ponte;

use std::{
    collections::HashMap,
    net::{IpAddr, SocketAddr},
    path::PathBuf,
    process::ExitCode,
    sync::{Arc, Mutex},
    time::Instant,
};

use axum::{
    Json, Router,
    extract::{Request, State, rejection::JsonRejection},
    http::{HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{any, get, post},
};
use serde::Serialize;
use tower_http::{
    services::{ServeDir, ServeFile},
    trace::{DefaultMakeSpan, DefaultOnResponse, TraceLayer},
};
use tracing::Level;

pub struct Estado {
    // shortcut: uma conexão atrás de um Mutex; basta para um editor e alguns celulares. Trocar por pool se a leitura crescer.
    pub db: Mutex<rusqlite::Connection>,
    pub tentativas: Mutex<HashMap<IpAddr, (u32, Instant)>>,
    /// Túneis da ponte Minecraft, um por credencial de ponte (em memória).
    pub ponte: ponte::Tuneis,
}
pub type App = Arc<Estado>;

/// Corpo JSON cuja rejeição vira erro JSON padronizado em vez de texto do axum.
pub type Corpo<T> = Result<Json<T>, JsonRejection>;

#[derive(Serialize, Debug)]
pub struct Campo {
    pub campo: String,
    pub mensagem: String,
}
impl Campo {
    pub fn novo(campo: impl Into<String>, mensagem: impl Into<String>) -> Self {
        Campo { campo: campo.into(), mensagem: mensagem.into() }
    }
}

/// Erro da API: `{"erro": "<codigo>", "mensagem": "<texto pt-BR>", "campos": [...]}`.
#[derive(Debug)]
pub struct ApiErro {
    status: StatusCode,
    codigo: &'static str,
    mensagem: String,
    campos: Vec<Campo>,
}
impl ApiErro {
    pub fn new(status: StatusCode, codigo: &'static str, mensagem: impl Into<String>) -> Self {
        ApiErro { status, codigo, mensagem: mensagem.into(), campos: vec![] }
    }
    pub fn validacao(campos: Vec<Campo>) -> Self {
        ApiErro { campos, ..Self::new(StatusCode::UNPROCESSABLE_ENTITY, "validacao", "Revise os campos indicados.") }
    }
}
impl IntoResponse for ApiErro {
    fn into_response(self) -> Response {
        let corpo = serde_json::json!({ "erro": self.codigo, "mensagem": self.mensagem, "campos": self.campos });
        let mut r = (self.status, Json(corpo)).into_response();
        if self.codigo == "credencial_invalida" {
            r.headers_mut().insert(header::WWW_AUTHENTICATE, HeaderValue::from_static("Bearer realm=\"red\""));
        }
        r
    }
}
impl From<rusqlite::Error> for ApiErro {
    fn from(e: rusqlite::Error) -> Self {
        tracing::error!("banco: {e}");
        ApiErro::new(StatusCode::INTERNAL_SERVER_ERROR, "interno", "Erro interno. Tente de novo.")
    }
}
impl From<serde_json::Error> for ApiErro {
    fn from(e: serde_json::Error) -> Self {
        tracing::error!("json interno: {e}");
        ApiErro::new(StatusCode::INTERNAL_SERVER_ERROR, "interno", "Erro interno. Tente de novo.")
    }
}
impl From<JsonRejection> for ApiErro {
    fn from(e: JsonRejection) -> Self {
        ApiErro::new(e.status(), "json_invalido", format!("Corpo da requisição inválido: {}", e.body_text()))
    }
}

async fn saude(State(app): State<App>) -> Response {
    match app.db.lock().unwrap().query_row("SELECT 1", [], |r| r.get::<_, i64>(0)) {
        Ok(_) => Json(serde_json::json!({ "ok": true })).into_response(),
        Err(e) => {
            tracing::error!("saúde: {e}");
            (StatusCode::SERVICE_UNAVAILABLE, Json(serde_json::json!({ "ok": false }))).into_response()
        }
    }
}

async fn cabecalhos(req: Request, next: Next) -> Response {
    let imutavel = req.uri().path().starts_with("/_app/immutable/");
    let mut r = next.run(req).await;
    let h = r.headers_mut();
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    h.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    if !h.contains_key(header::CACHE_CONTROL) {
        let cc = if imutavel { "public, max-age=31536000, immutable" } else { "no-store" };
        h.insert(header::CACHE_CONTROL, HeaderValue::from_static(cc));
    }
    r
}

fn rotas(app: App, painel: PathBuf) -> Router {
    let index = painel.join("200.html");
    Router::new()
        .route("/api/v1/edicao", get(edicoes::leitura))
        .route("/api/editor/login", post(auth::login))
        .route("/api/editor/logout", post(auth::logout))
        .route("/api/editor/sessao", get(auth::sessao))
        .route("/api/editor/edicoes", get(edicoes::listar).post(edicoes::criar))
        .route("/api/editor/edicoes/{id}", get(edicoes::obter).put(edicoes::salvar))
        .route("/api/editor/edicoes/{id}/publicar", post(edicoes::publicar))
        .route("/api/editor/revisoes", get(edicoes::historico))
        .route("/api/editor/credenciais", get(auth::listar_credenciais).post(auth::criar_credencial))
        .route("/api/editor/credenciais/{id}/revogar", post(auth::revogar_credencial))
        .route("/api/editor/contas", get(contas::listar_contas).post(contas::criar_conta))
        .route("/api/editor/contas/{id}/editores", post(contas::definir_editor_conta))
        .route("/api/editor/pontes", get(ponte::listar_api).post(ponte::criar_api))
        .route("/api/editor/pontes/{id}/revogar", post(ponte::revogar_api))
        .route("/api/editor/pontes/{id}/compartilhar", post(ponte::compartilhar_api))
        .route("/api/editor/pontes/{id}/descompartilhar", post(ponte::descompartilhar_api))
        .route("/api/editor/minecraft/pontes", get(ponte::alcance))
        .route("/api/editor/minecraft/{*caminho}", any(ponte::dot))
        .route("/api/ponte/pedidos", get(ponte::pedidos))
        .route("/api/ponte/respostas", post(ponte::respostas))
        .route("/api/{*resto}", any(|| async { ApiErro::new(StatusCode::NOT_FOUND, "rota_inexistente", "Rota inexistente.") }))
        .route("/saude", get(saude))
        // painel estático (SvelteKit SPA): rotas sem arquivo recebem 200.html
        .fallback_service(ServeDir::new(painel).fallback(ServeFile::new(index)))
        .layer(middleware::from_fn(cabecalhos))
        // registra método, caminho, status e latência; nunca cabeçalhos (cookies/tokens)
        .layer(
            TraceLayer::new_for_http()
                .make_span_with(DefaultMakeSpan::new().level(Level::INFO))
                .on_response(DefaultOnResponse::new().level(Level::INFO)),
        )
        .with_state(app)
}

async fn desligar() {
    let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("SIGTERM");
    tokio::select! { _ = tokio::signal::ctrl_c() => {}, _ = term.recv() => {} }
    tracing::info!("encerrando");
}

fn servir(banco: &str) -> Result<(), Box<dyn std::error::Error>> {
    let endereco = std::env::var("RED_ENDERECO").unwrap_or_else(|_| "127.0.0.1:8787".into());
    let painel = std::env::var("RED_PAINEL").map(PathBuf::from).unwrap_or_else(|_| {
        std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join("painel"))).unwrap_or_else(|| "painel".into())
    });
    if !painel.join("200.html").is_file() {
        return Err(format!("painel não encontrado em {}", painel.display()).into());
    }
    let app = Arc::new(Estado { db: Mutex::new(db::abrir(banco)?), tentativas: Mutex::default(), ponte: Default::default() });
    tokio::runtime::Runtime::new()?.block_on(async move {
        let ouvinte = tokio::net::TcpListener::bind(&endereco).await?;
        tracing::info!("red ouvindo em http://{endereco} (painel: {})", painel.display());
        axum::serve(ouvinte, rotas(app, painel).into_make_service_with_connect_info::<SocketAddr>())
            .with_graceful_shutdown(desligar())
            .await?;
        Ok(())
    })
}

const USO: &str = "uso: red [comando]
  serve                           inicia o servidor (padrão)
  editor <usuario> [conta|admin]  cria o editor ou redefine a senha (gera e mostra a nova senha; encerra sessões).
                                  sem o 2º argumento: usuário novo vira administrador, existente mantém o papel;
                                  com uma conta (cta_...): editor restrito a ela; com admin: vê todas as contas
  conta criar <nome>              cria uma conta de leitor (amigo) e mostra o id
  conta listar                    lista as contas com editores, credenciais e publicações guardadas
  leitura criar <nome> [conta]    cria credencial de leitura para o app Android (mostra o token uma vez);
                                  sem conta: lê a conta principal
  leitura listar                  lista credenciais de leitura
  leitura revogar <id>            revoga uma credencial de leitura
  ponte criar <nome> [conta]      cria credencial de ponte para o mod Dotopia (Minecraft) no PC do jogador
                                  (mostra o token uma vez); sem conta: conta principal
  ponte listar                    lista credenciais de ponte
  ponte revogar <id>              revoga uma credencial de ponte
  ponte compartilhar <id> <conta> deixa o Dot da conta (cta_...) usar a ponte: amigo jogando no seu mundo
  ponte descompartilhar <id> <conta>  tira esse acesso
  backup <arquivo>          cópia consistente do banco, já verificada
  verificar <arquivo>       confere integridade e conteúdo de um arquivo de banco

variáveis: RED_BANCO (/var/lib/red/red.db), RED_ENDERECO (127.0.0.1:8787), RED_PAINEL (<pasta do binário>/painel)";

/// Mensagem legível de um ApiErro para o terminal.
fn texto(e: ApiErro) -> String {
    e.campos.first().map_or(e.mensagem.clone(), |c| c.mensagem.clone())
}

fn editor(banco: &str, usuario: &str, papel: Option<&str>) -> Result<(), Box<dyn std::error::Error>> {
    if !contas::usuario_valido(usuario) {
        return Err("usuário: 1 a 40 caracteres entre a-z, 0-9, ponto, hífen e sublinhado".into());
    }
    let papel = match papel {
        None => contas::Papel::Manter,
        Some("admin") => contas::Papel::Administrador,
        Some(id) => contas::Papel::Conta(id.to_string()),
    };
    let senha = db::aleatorio_hex(12);
    let c = db::abrir(banco)?;
    let (conta, sessoes) = contas::definir_editor(&c, usuario, &papel, &auth::hash_senha(&senha)).map_err(texto)?;
    let papel = match &conta {
        None => "administrador (vê e publica em todas as contas)".to_string(),
        Some(id) => format!("restrito à conta {id}"),
    };
    println!("Editor \"{usuario}\" pronto, {papel} ({sessoes} sessões anteriores encerradas).");
    println!("Senha (mostrada só agora, guarde em local seguro):\n{senha}");
    Ok(())
}

fn criar_leitura(banco: &str, nome: &str, conta: Option<&str>) -> Result<(), Box<dyn std::error::Error>> {
    let c = db::abrir(banco)?;
    let conta = conta.filter(|id| *id != contas::PRINCIPAL);
    if let Some(id) = conta
        && !contas::existe(&c, id)? {
            return Err(format!("conta {id} inexistente (veja: red conta listar)").into());
        }
    let (id, token) = auth::criar(&c, nome, conta).map_err(texto)?;
    println!("Credencial {id} criada para a conta {}. Token (mostrado só agora):\n{token}", contas::para_api(conta));
    Ok(())
}

fn criar_ponte(banco: &str, nome: &str, conta: Option<&str>) -> Result<(), Box<dyn std::error::Error>> {
    let c = db::abrir(banco)?;
    let conta = conta.filter(|id| *id != contas::PRINCIPAL);
    if let Some(id) = conta
        && !contas::existe(&c, id)? {
            return Err(format!("conta {id} inexistente (veja: red conta listar)").into());
        }
    let (id, token) = ponte::criar(&c, nome, conta).map_err(texto)?;
    println!("Credencial de ponte {id} criada para a conta {}. Token (mostrado só agora; vai em ponte.token no dotopia.json):
{token}", contas::para_api(conta));
    Ok(())
}

fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .with_writer(std::io::stderr)
        .init();
    let banco = std::env::var("RED_BANCO").unwrap_or_else(|_| "/var/lib/red/red.db".into());
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let r: Result<(), Box<dyn std::error::Error>> = match args.as_slice() {
        [] | ["serve"] => servir(&banco),
        ["editor", usuario] => editor(&banco, usuario, None),
        ["editor", usuario, papel] => editor(&banco, usuario, Some(papel)),
        ["conta", "criar", nome] => db::abrir(&banco).map_err(Into::into).and_then(|c| {
            let id = contas::criar(&c, nome).map_err(texto)?;
            println!("Conta {id} criada. Próximos passos:\n  red editor <usuario> {id}\n  red leitura criar <aparelho> {id}");
            Ok(())
        }),
        ["conta", "listar"] => db::abrir(&banco).and_then(|c| contas::listar(&c, None)).map_err(Into::into).map(|l| {
            for c in l {
                println!("{}", serde_json::to_string(&c).unwrap_or_default());
            }
        }),
        ["leitura", "criar", nome] => criar_leitura(&banco, nome, None),
        ["leitura", "criar", nome, conta] => criar_leitura(&banco, nome, Some(conta)),
        ["leitura", "listar"] => db::abrir(&banco).and_then(|c| auth::listar(&c, None)).map_err(Into::into).map(|l| {
            for c in l {
                println!("{}", serde_json::to_string(&c).unwrap_or_default());
            }
        }),
        ["leitura", "revogar", id] => db::abrir(&banco).and_then(|c| auth::revogar(&c, id)).map_err(Into::into).and_then(|ok| {
            if ok { println!("{id} revogada."); Ok(()) } else { Err(format!("{id} inexistente ou já revogada").into()) }
        }),
        ["ponte", "criar", nome] => criar_ponte(&banco, nome, None),
        ["ponte", "criar", nome, conta] => criar_ponte(&banco, nome, Some(conta)),
        ["ponte", "listar"] => db::abrir(&banco).and_then(|c| ponte::listar(&c, None)).map_err(Into::into).map(|l| {
            for c in l {
                println!("{}", serde_json::to_string(&c).unwrap_or_default());
            }
        }),
        ["ponte", acao @ ("compartilhar" | "descompartilhar"), id, conta] => db::abrir(&banco).map_err(Into::into).and_then(|c| {
            let liberar = *acao == "compartilhar";
            let mudou = ponte::compartilhar(&c, id, conta, liberar).map_err(texto)?;
            match (liberar, mudou) {
                (true, true) => println!("O Dot da conta {conta} agora alcança a ponte {id}."),
                (true, false) => println!("A conta {conta} já tinha acesso à ponte {id}."),
                (false, true) => println!("A conta {conta} não alcança mais a ponte {id}."),
                (false, false) => println!("A conta {conta} não tinha acesso à ponte {id}."),
            }
            Ok(())
        }),
        ["ponte", "revogar", id] => db::abrir(&banco).and_then(|c| ponte::revogar(&c, id)).map_err(Into::into).and_then(|ok| {
            if ok { println!("{id} revogada."); Ok(()) } else { Err(format!("{id} inexistente ou já revogada").into()) }
        }),
        ["backup", destino] => db::backup(&banco, destino),
        ["verificar", arquivo] => db::verificar(arquivo),
        _ => {
            eprintln!("{USO}");
            return ExitCode::from(2);
        }
    };
    match r {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("erro: {e}");
            ExitCode::FAILURE
        }
    }
}
