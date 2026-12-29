# syntax=docker/dockerfile:1.7
# PF-26: Rust API image. Build context is backend/.
# Pure-rustls build (webpki roots bundled), so the runtime needs no OpenSSL or CA package.

# Same toolchain as local development, so clippy lints match.
FROM rust:1.101-bookworm AS base
WORKDIR /src
RUN rustup component add clippy rustfmt

# fmt + clippy (warnings are errors) + tests; Jenkins builds this target first.
FROM base AS tester
COPY . .
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target,id=portfolio-api-test \
    cargo fmt --check \
 && cargo clippy --all-targets --locked -- -D warnings \
 && cargo test --locked

FROM base AS builder
COPY . .
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target,id=portfolio-api-release \
    cargo build --release --locked -p portfolio-api \
 && cp target/release/portfolio-api /usr/local/bin/portfolio-api

FROM debian:bookworm-slim AS runner
RUN groupadd --system --gid 10001 api \
 && useradd --system --uid 10001 --gid api --no-create-home --shell /usr/sbin/nologin api
COPY --from=builder /usr/local/bin/portfolio-api /usr/local/bin/portfolio-api
# Inside the compose network only; never published on the host.
ENV API_BIND_ADDR=0.0.0.0:8080 \
    LOG_FORMAT=json \
    RUST_LOG=info
USER api
EXPOSE 8080
# No curl in the image: bash /dev/tcp checks the health route.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/8080 && printf "GET /api/v1/health HTTP/1.0\r\nHost: api\r\n\r\n" >&3 && head -1 <&3 | grep -q " 200 "'
ENTRYPOINT ["/usr/local/bin/portfolio-api"]
