-- Contas de leitores (amigos). Cada conta tem as próprias edições, credenciais de leitura e editores.
-- conta_id NULL = conta principal (a do dono). Editor com conta_id NULL = administrador (vê todas).
-- Só acrescenta: o binário anterior continua rodando, mas trataria tudo como uma conta só.

CREATE TABLE contas (
  id        TEXT PRIMARY KEY,
  nome      TEXT NOT NULL,
  criada_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

ALTER TABLE editores ADD COLUMN conta_id TEXT REFERENCES contas(id);
ALTER TABLE credenciais_leitura ADD COLUMN conta_id TEXT REFERENCES contas(id);
ALTER TABLE edicoes ADD COLUMN conta_id TEXT REFERENCES contas(id);

CREATE INDEX edicoes_conta ON edicoes (conta_id);
