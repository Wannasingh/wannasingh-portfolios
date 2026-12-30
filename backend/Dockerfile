# syntax=docker/dockerfile:1.7
# PF-26: Rust API image. Build context is the REPO ROOT (`docker build -f backend/Dockerfile .`)
# so the integration tests get database/mariadb; backend/Dockerfile.dockerignore keeps
# everything else (Next.js, secrets, .git) out of the context.
# Pure-rustls build (webpki roots bundled): the runtime needs no OpenSSL or CA package.

# Same toolchain as local development, so clippy lints match.
FROM rust:1.101-bookworm@sha256:2c873f08f668851095c2df73442a1a3097ba696d5a3ad46b05b52b69cf6b2e19 AS base
WORKDIR /src/backend
RUN rustup component add clippy rustfmt
ENV CARGO_TERM_COLOR=never CARGO_INCREMENTAL=0

FROM base AS source
COPY backend/ /src/backend/
COPY database/mariadb/ /src/database/mariadb/

# fmt, clippy (warnings are errors), unit + rstest + proptest + insta (no snapshot may change),
# a RustSec audit of Cargo.lock, and the integration test binaries prebuilt for the next stage.
FROM source AS tester
RUN cargo install --locked cargo-audit@0.23.0
RUN cargo fmt --check \
 && cargo clippy --all-targets --locked -- -D warnings \
 && CI=true INSTA_UPDATE=no cargo test --locked \
 && cargo test --locked -p portfolio-api --test mariadb --test redis --test rabbitmq --no-run
# Runs against a live advisory database; kept separate so a cache hit never skips it.
ARG AUDIT_DATE=unset
RUN echo "advisories as of ${AUDIT_DATE}" && cargo audit --deny unsound --deny yanked \
 && if cargo tree --locked -i libsqlite3-sys --target all -e all 2>/dev/null | grep -q .; then \
      echo "libsqlite3-sys is now built in: remove RUSTSEC-2026-0459 from backend/.cargo/audit.toml"; exit 1; \
    fi

# testcontainers suites (MariaDB, Redis, RabbitMQ): Jenkins runs this image with the Docker socket (see Jenkinsfile).
FROM tester AS integration
CMD ["cargo", "test", "--locked", "-p", "portfolio-api", "--test", "mariadb", "--test", "redis", "--test", "rabbitmq", "--", "--include-ignored"]

# cargo-mutants over domain + application (backend/.cargo/mutants.toml).
FROM source AS mutants
RUN cargo install --locked cargo-mutants@27.1.0
CMD ["cargo", "mutants", "--no-shuffle", "--jobs", "2", "--output", "/src/mutants"]

FROM source AS builder
RUN cargo build --release --locked -p portfolio-api \
 && cp target/release/portfolio-api /usr/local/bin/portfolio-api

FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS runner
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
