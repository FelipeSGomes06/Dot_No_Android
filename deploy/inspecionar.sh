#!/usr/bin/env bash
# Inventário SOMENTE LEITURA do VPS antes da primeira instalação:
#   ssh vps 'bash -s' < deploy/inspecionar.sh
echo "== sistema";   uname -m; . /etc/os-release && echo "$PRETTY_NAME"; systemctl --version | head -1
echo "== caddy";     command -v caddy && caddy version; systemctl is-active caddy 2>/dev/null
                     ls -l /etc/caddy/ 2>/dev/null; docker ps --format '{{.Names}} {{.Image}} {{.Ports}}' 2>/dev/null | grep -i caddy
echo "== portas";    ss -ltnp | awk 'NR==1 || /:(80|443|8787) /'
echo "== red";       ls -l /opt/red 2>/dev/null; systemctl is-active red 2>/dev/null
echo "== disco";     df -h / /var | sort -u
echo "== ferramentas"; for c in curl tar useradd runuser ss; do printf '%s ' "$c"; command -v $c >/dev/null && echo ok || echo FALTA; done
