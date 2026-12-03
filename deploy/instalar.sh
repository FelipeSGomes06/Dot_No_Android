#!/usr/bin/env bash
# Roda NO VPS, como root, a partir de uma release enviada por publicar.sh.
# Idempotente e não destrutivo: cria usuário/pastas se faltarem, instala/atualiza as units do Red.
# Não mexe no Caddy nem em outros serviços.
set -euo pipefail
AQUI=$(cd "$(dirname "$0")" && pwd)

id red >/dev/null 2>&1 || useradd --system --home-dir /var/lib/red --shell /usr/sbin/nologin red
install -d -o red -g red -m 750 /var/lib/red /var/backups/red
install -d -m 755 /opt/red/releases /etc/red
[ -f /etc/red/red.env ] || install -m 644 "$AQUI/red.env.example" /etc/red/red.env

for u in red.service red-backup.service red-backup.timer; do
	install -m 644 "$AQUI/$u" "/etc/systemd/system/$u"
done
systemctl daemon-reload
systemctl enable --quiet red.service red-backup.timer
systemctl start red-backup.timer

# aviso se a porta configurada já é de outro processo
. /etc/red/red.env
porta=${RED_ENDERECO##*:}
if ss -ltnpH "sport = :$porta" 2>/dev/null | grep -v '"red"' | grep -q .; then
	echo "AVISO: a porta $porta já está em uso por outro processo; ajuste RED_ENDERECO em /etc/red/red.env" >&2
fi
