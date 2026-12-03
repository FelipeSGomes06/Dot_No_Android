# Bloco do Red para o Caddy existente. Troque red.SEU-DOMINIO pelo subdomínio real
# (registro DNS A apontando para o VPS). O Caddy emite e renova o certificado.
red.SEU-DOMINIO {
	encode zstd gzip
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy 127.0.0.1:8787
	# Caddy em Docker: use host.docker.internal:8787 (ou o IP da bridge) e ajuste RED_ENDERECO.
}
