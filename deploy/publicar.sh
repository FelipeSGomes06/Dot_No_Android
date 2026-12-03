#!/usr/bin/env bash
# Build reproduzível + envio + troca atômica + verificação de saúde. Roda na sua máquina.
#   deploy/publicar.sh [host-ssh]            (padrão: vps, do ~/.ssh/config)
#   deploy/publicar.sh rollback [host-ssh]   volta para a release anterior
# Requer: docker, ssh, e acesso root (ou sudo sem senha) no VPS.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${1:-}" = rollback ]; then
	ssh "${2:-vps}" 'bash -s' <<'REMOTO'
set -euo pipefail
cd /opt/red/releases
atual=$(basename "$(readlink -f /opt/red/atual)")
anterior=$(ls -1 | sort | awk -v a="$atual" '$0 == a { print p; exit } { p = $0 }')
[ -n "$anterior" ] || { echo "não há release anterior a $atual" >&2; exit 1; }
ln -sfn "/opt/red/releases/$anterior" /opt/red/atual.novo && mv -T /opt/red/atual.novo /opt/red/atual
systemctl restart red
. /etc/red/red.env
for i in $(seq 1 30); do curl -fsS "http://${RED_ENDERECO:-127.0.0.1:8787}/saude" >/dev/null && break; sleep 1; done
curl -fsS "http://${RED_ENDERECO:-127.0.0.1:8787}/saude" && echo " rollback: $atual -> $anterior"
REMOTO
	exit
fi

HOST=${1:-vps}
V=$(date -u +%Y%m%dT%H%M%SZ)
echo "== build $V"
docker build --output type=local,dest=dist .
echo "== envio para $HOST:/opt/red/releases/$V"
tar -czf - -C dist red painel -C .. deploy | ssh "$HOST" "set -e; d=/opt/red/releases/$V; mkdir -p \$d; tar -xzf - -C \$d; chmod 755 \$d/red; chown -R root:root \$d"
echo "== instalação, backup pré-deploy, troca e saúde"
ssh "$HOST" "bash -s $V" <<'REMOTO'
set -euo pipefail
V=$1; R=/opt/red; NOVA=$R/releases/$V
bash "$NOVA/deploy/instalar.sh"
if [ -f /var/lib/red/red.db ]; then
	runuser -u red -- "$NOVA/red" backup "/var/backups/red/pre-deploy-$V.db"
fi
anterior=$(readlink -f $R/atual || true)
ln -sfn "$NOVA" $R/atual.novo && mv -T $R/atual.novo $R/atual
systemctl restart red
. /etc/red/red.env
URL="http://${RED_ENDERECO:-127.0.0.1:8787}/saude"
for i in $(seq 1 30); do curl -fsS "$URL" >/dev/null 2>&1 && break; sleep 1; done
if ! curl -fsS "$URL"; then
	echo "FALHOU a verificação de saúde; voltando para $anterior" >&2
	journalctl -u red -n 30 --no-pager >&2
	[ -n "$anterior" ] && ln -sfn "$anterior" $R/atual.novo && mv -T $R/atual.novo $R/atual && systemctl restart red
	exit 1
fi
echo " release $V no ar"
# mantém as 5 releases mais recentes
ls -1d $R/releases/* | sort | head -n -5 | grep -v -x "$(readlink -f $R/atual)" | xargs -r rm -rf
REMOTO
