# Dot_No_Android: Red no celular, servidor e painel (etapa 1)

O Red escolhe, escreve e publica notícias (IA e fofocas do mundo da IA, hardware, F1) num painel privado. O futuro widget Android lê a edição publicada em `GET /api/v1/edicao`.

| Pasta | Conteúdo |
|---|---|
| `backend/` | API em Rust (Axum, Tokio, SQLite com migrações em `migrations/`) |
| `painel/` | painel em SvelteKit + TypeScript (build estático) |
| `deploy/` | systemd, Caddy, `publicar.sh` (deploy e rollback), `inspecionar.sh` |
| `android/` | app e widget Android (Kotlin, Compose, Glance); veja [docs/ANDROID.md](docs/ANDROID.md) |
| `arte/` | Red e Dot em 3D (three.js) e os quadros WebP da animação do widget; veja [arte/README.md](arte/README.md) |
| `testes/` | `e2e.py` (57 verificações), ensaio de backup e restauração, resultados e JSON real |
| `docs/` | [OPERACAO.md](docs/OPERACAO.md), [CONTRATO_ANDROID.md](docs/CONTRATO_ANDROID.md), [DECISOES.md](docs/DECISOES.md) |

Build reproduzível: `docker build --output type=local,dest=dist .`. Deploy: `bash deploy/publicar.sh vps`.
