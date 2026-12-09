use rusqlite::{Connection, OptionalExtension};
use sha2::{Digest, Sha256};

/// Migrações versionadas, aplicadas em ordem; o índice + 1 vira `PRAGMA user_version`.
/// Regra: só migrações aditivas, para que o binário anterior continue funcionando no rollback.
const MIGRACOES: &[&str] = &[
    include_str!("../migrations/0001_inicial.sql"),
    include_str!("../migrations/0002_contas.sql"),
    include_str!("../migrations/0003_ponte.sql"),
];

pub const AGORA: &str = "strftime('%Y-%m-%dT%H:%M:%SZ','now')";

pub fn abrir(caminho: &str) -> rusqlite::Result<Connection> {
    let mut c = Connection::open(caminho)?;
    c.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;")?;
    let atual = c.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))? as usize;
    if atual > MIGRACOES.len() {
        tracing::warn!("banco na versão {atual}, binário conhece {}: seguindo (migrações são aditivas)", MIGRACOES.len());
    }
    for (i, sql) in MIGRACOES.iter().enumerate().skip(atual) {
        let tx = c.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", i as i64 + 1)?;
        tx.commit()?;
        tracing::info!("migração {} aplicada", i + 1);
    }
    Ok(c)
}

/// Cópia consistente com o serviço rodando (VACUUM INTO lê um instantâneo da transação).
pub fn backup(banco: &str, destino: &str) -> Result<(), Box<dyn std::error::Error>> {
    abrir(banco)?.execute("VACUUM INTO ?1", [destino])?;
    // arquivo único, sem -wal/-shm
    Connection::open(destino)?.pragma_update(None, "journal_mode", "DELETE")?;
    verificar(destino)
}

/// Valida um arquivo de banco (backup ou restauração) sem alterar o esquema.
pub fn verificar(arquivo: &str) -> Result<(), Box<dyn std::error::Error>> {
    if !std::path::Path::new(arquivo).is_file() {
        return Err(format!("{arquivo} não existe").into());
    }
    let c = Connection::open(arquivo)?;
    let integridade: String = c.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    if integridade != "ok" {
        return Err(format!("integridade: {integridade}").into());
    }
    let versao: i64 = c.pragma_query_value(None, "user_version", |r| r.get(0))?;
    let conta = |t: &str| c.query_row(&format!("SELECT count(*) FROM {t}"), [], |r| r.get::<_, i64>(0));
    println!(
        "ok: esquema v{versao}, {} contas extras, {} edições, {} revisões, {} credenciais de leitura ativas",
        if versao >= 2 { conta("contas")? } else { 0 },
        conta("edicoes")?,
        conta("revisoes")?,
        c.query_row("SELECT count(*) FROM credenciais_leitura WHERE revogada_em IS NULL", [], |r| r.get::<_, i64>(0))?
    );
    let atual = c
        .query_row(
            "SELECT edicao_id, revisao, publicada_em, etag FROM revisoes ORDER BY id DESC LIMIT 1",
            [],
            |r| Ok(format!("{} revisão {} publicada {} etag {}", r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?)),
        )
        .optional()?;
    println!("no ar: {}", atual.as_deref().unwrap_or("nenhuma edição publicada"));
    Ok(())
}

pub fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn aleatorio_hex(bytes: usize) -> String {
    let mut b = vec![0u8; bytes];
    getrandom::fill(&mut b).expect("gerador aleatório do sistema indisponível");
    hex(&b)
}

pub fn sha256_hex(dados: &[u8]) -> String {
    hex(&Sha256::digest(dados))
}

/// `prefixo` + 16 dígitos hexadecimais minúsculos, ex.: mat_3f9a1c2b7d4e5f60.
pub fn id_valido(s: &str, prefixo: &str) -> bool {
    s.strip_prefix(prefixo)
        .is_some_and(|h| h.len() == 16 && h.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')))
}
