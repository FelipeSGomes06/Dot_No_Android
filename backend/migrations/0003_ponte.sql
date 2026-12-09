-- Ponte Minecraft: o mod Dotopia no PC do jogador usa uma credencial destas para buscar os pedidos do Dot.
-- conta_id NULL = conta principal. Só acrescenta: o binário anterior ignora a tabela.

CREATE TABLE credenciais_ponte (
  id            TEXT PRIMARY KEY,
  nome          TEXT NOT NULL,
  token_hash    TEXT NOT NULL UNIQUE,
  conta_id      TEXT REFERENCES contas(id),
  criada_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ultimo_uso_em TEXT,
  revogada_em   TEXT
);

-- Contas cujo Dot também pode usar a ponte (amigo jogando no mundo do dono da ponte).
CREATE TABLE ponte_acessos (
  ponte_id  TEXT NOT NULL REFERENCES credenciais_ponte(id),
  conta_id  TEXT NOT NULL REFERENCES contas(id),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (ponte_id, conta_id)
);
