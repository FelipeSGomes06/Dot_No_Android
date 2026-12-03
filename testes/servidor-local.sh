#!/usr/bin/env bash
# Sobe o pacote de dist/ num contêiner Alpine com banco novo, em http://127.0.0.1:8787.
# Uso: testes/servidor-local.sh [nome]   (gera a senha do editor "felipe" em $SENHA_ARQ)
set -euo pipefail
NOME=${1:-red-teste}
RAIZ=$(cd "$(dirname "$0")/.." && pwd -W 2>/dev/null || pwd)
SENHA_ARQ=${SENHA_ARQ:-$RAIZ/testes/.senha-editor-local}
export MSYS_NO_PATHCONV=1
docker rm -f "$NOME" >/dev/null 2>&1 || true
docker volume rm "$NOME-dados" >/dev/null 2>&1 || true
docker run -d --name "$NOME" -p 127.0.0.1:8787:8787 -e RED_ENDERECO=0.0.0.0:8787 -e RED_BANCO=/dados/red.db \
  -e RED_PAINEL=/app/painel -v "$RAIZ/dist:/app:ro" -v "$NOME-dados:/dados" alpine:3.24 /app/red serve >/dev/null
sleep 1
docker exec "$NOME" /app/red editor felipe | tail -1 > "$SENHA_ARQ"
echo "servidor $NOME em http://127.0.0.1:8787 — senha do editor felipe em $SENHA_ARQ"
