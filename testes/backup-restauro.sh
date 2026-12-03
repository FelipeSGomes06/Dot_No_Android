#!/usr/bin/env bash
# Ensaio de backup + restauração com o servidor local (testes/servidor-local.sh) rodando e com pelo menos uma publicação.
# Faz backup a quente, restaura numa CÓPIA separada, sobe outra instância nela (porta 8788)
# e compara ETag e corpo de /api/v1/edicao com a instância ao vivo.
set -euo pipefail
export MSYS_NO_PATHCONV=1
RAIZ=$(cd "$(dirname "$0")/.." && pwd -W 2>/dev/null || pwd)
T=$(cd "$(mktemp -d)" && (pwd -W 2>/dev/null || pwd))  # caminho que o curl do Windows também entende
V=$(date +%s)
echo "### Backup com o serviço rodando"
docker exec red-teste /app/red backup "/dados/backup-$V.db" 2>&1 | grep -v INFO
echo; echo "### Restauração: cópia do backup em arquivo separado, servida por outra instância (porta 8788)"
docker exec red-teste cp "/dados/backup-$V.db" "/dados/restaurado-$V.db"
docker rm -f red-restaurado >/dev/null 2>&1 || true
docker run -d --name red-restaurado -p 127.0.0.1:8788:8788 -e RED_ENDERECO=0.0.0.0:8788 -e RED_BANCO="/dados/restaurado-$V.db" \
  -e RED_PAINEL=/app/painel -v "$RAIZ/dist:/app:ro" -v red-teste-dados:/dados alpine:3.24 /app/red serve >/dev/null
sleep 1
docker exec red-restaurado /app/red verificar "/dados/restaurado-$V.db" 2>&1 | grep -v INFO
TV=$(docker exec red-teste /app/red leitura criar "verificacao-ao-vivo" 2>/dev/null | tail -1)
TR=$(docker exec red-restaurado /app/red leitura criar "verificacao-restauro" 2>/dev/null | tail -1)
curl -s -D "$T/hv" -o "$T/bv" -H "Authorization: Bearer $TV" http://127.0.0.1:8787/api/v1/edicao
curl -s -D "$T/hr" -o "$T/br" -H "Authorization: Bearer $TR" http://127.0.0.1:8788/api/v1/edicao
echo "ETag ao vivo:    $(grep -i '^etag' "$T/hv" | tr -d '\r')"
echo "ETag restaurado: $(grep -i '^etag' "$T/hr" | tr -d '\r')"
docker rm -f red-restaurado >/dev/null
if cmp -s "$T/bv" "$T/br"; then echo "corpo idêntico byte a byte: SIM"; else echo "corpo idêntico: NÃO"; exit 1; fi
