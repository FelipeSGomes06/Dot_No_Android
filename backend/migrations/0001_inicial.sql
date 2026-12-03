-- Datas sempre em UTC, texto ISO-8601 "AAAA-MM-DDTHH:MM:SSZ" (compara lexicograficamente).

CREATE TABLE editores (
  id         INTEGER PRIMARY KEY,
  usuario    TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE sessoes (
  token_hash TEXT PRIMARY KEY,
  editor_id  INTEGER NOT NULL REFERENCES editores(id) ON DELETE CASCADE,
  csrf       TEXT NOT NULL,
  criada_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  expira_em  TEXT NOT NULL
);

CREATE TABLE credenciais_leitura (
  id            TEXT PRIMARY KEY,
  nome          TEXT NOT NULL,
  token_hash    TEXT NOT NULL UNIQUE,
  criada_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ultimo_uso_em TEXT,
  revogada_em   TEXT
);

-- Cópia de trabalho (rascunho) de cada edição. Publicar copia um instantâneo para revisoes.
CREATE TABLE edicoes (
  id            TEXT PRIMARY KEY,
  manchete_id   TEXT,
  materias      TEXT NOT NULL DEFAULT '[]',
  versao        INTEGER NOT NULL DEFAULT 1,
  criada_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  atualizada_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Revisões publicadas: imutáveis. corpo é exatamente o JSON servido em /api/v1/edicao.
CREATE TABLE revisoes (
  id              INTEGER PRIMARY KEY,
  edicao_id       TEXT NOT NULL REFERENCES edicoes(id),
  revisao         INTEGER NOT NULL,
  versao_rascunho INTEGER NOT NULL,
  publicada_em    TEXT NOT NULL,
  corpo           TEXT NOT NULL,
  etag            TEXT NOT NULL,
  UNIQUE (edicao_id, revisao),
  -- a mesma versão do rascunho só vira uma revisão: clique duplo/reenvio não duplica
  UNIQUE (edicao_id, versao_rascunho)
);
