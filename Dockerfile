# Build reproduzível do pacote implantável: binário Linux estático (musl) + painel estático.
#   docker build --output type=local,dest=dist .
# Resultado: dist/red e dist/painel/  (copiados para /opt/red/releases/<versão>/ no VPS)
# Para VPS ARM: acrescente --platform linux/arm64.

FROM node:24.23.0-alpine3.24 AS painel
WORKDIR /p
COPY painel/package.json painel/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY painel/ ./
RUN npm run build

FROM rust:1.100.1-alpine3.24 AS backend
RUN apk add --no-cache musl-dev
WORKDIR /b
COPY backend/ ./
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/b/target \
    cargo test --release --locked && cargo build --release --locked && cp target/release/red /red

FROM scratch
COPY --from=backend /red /red
COPY --from=painel /p/build /painel
