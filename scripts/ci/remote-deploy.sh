#!/usr/bin/env bash
# PF-26: runs ON the target host (staging Osaka / prod Singapore), fed over `ssh ... bash -s`.
# Jenkins prepends `export NAME="$(printf %s <base64> | base64 -d)"` lines, so no value is ever
# interpolated into shell code (no quoting tricks, no injection) and none appears in `ps`:
#   TARGET_ENV, DEPLOY_DIR, COMPOSE_PROJECT, WEB_PORT, PORTFOLIO_IMAGE, API_IMAGE, REGISTRY,
#   DOCKER_USR, DOCKER_PSW, INFISICAL_DOMAIN, INFISICAL_PROJECT_ID,
#   INFISICAL_UNIVERSAL_AUTH_CLIENT_ID, INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET
set -euo pipefail
umask 077

for name in TARGET_ENV DEPLOY_DIR COMPOSE_PROJECT WEB_PORT PORTFOLIO_IMAGE API_IMAGE REGISTRY \
  DOCKER_USR DOCKER_PSW INFISICAL_DOMAIN INFISICAL_PROJECT_ID \
  INFISICAL_UNIVERSAL_AUTH_CLIENT_ID INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET; do
  [[ -n "${!name:-}" ]] || { echo "deploy: $name is not set" >&2; exit 1; }
done
case "$TARGET_ENV" in staging | prod) ;; *) echo "deploy: bad TARGET_ENV" >&2; exit 1 ;; esac
[[ "$WEB_PORT" =~ ^30[0-9]{2}$ ]] || { echo "deploy: bad WEB_PORT" >&2; exit 1; }
image_re='^[a-z0-9.-]+(/[a-z0-9._-]+)+:build-[0-9]+$'
[[ "$PORTFOLIO_IMAGE" =~ $image_re && "$API_IMAGE" =~ $image_re ]] || { echo "deploy: bad image ref" >&2; exit 1; }

cd "$DEPLOY_DIR"
WEB_ENV="$(mktemp)"
API_ENV="$(mktemp)"
TUN_ENV="$(mktemp)"
RMQ_ALL="$(mktemp)"
RMQ_ENV="$(mktemp)"
cleanup() {
  rm -f "$WEB_ENV" "$API_ENV" "$TUN_ENV" "$RMQ_ALL" "$RMQ_ENV"
  docker logout "$REGISTRY" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "Authenticating with Infisical (machine identity, env-only credentials)..."
export INFISICAL_UNIVERSAL_AUTH_CLIENT_ID INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET
INFISICAL_TOKEN="$(infisical login --method universal-auth --domain "$INFISICAL_DOMAIN" --plain --silent)"
unset INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET INFISICAL_UNIVERSAL_AUTH_CLIENT_ID
export INFISICAL_TOKEN

export_path() {
  infisical export --silent --domain "$INFISICAL_DOMAIN/api" --projectId "$INFISICAL_PROJECT_ID" \
    --env "$TARGET_ENV" --path "$1"
}
# Both get the root. The Rust API also gets the OAuth client and the R2 keys; Next.js also gets
# /Mail (the Cloudflare Email Sending token for the contact form, PF-29).
export_path / >"$WEB_ENV"
cp "$WEB_ENV" "$API_ENV"
export_path /Google_Auth >>"$API_ENV"
export_path /R2 >>"$API_ENV"
export_path /Mail >>"$WEB_ENV"
# The tunnel connector token goes to the tunnel container only (PF-32).
export_path /Tunnel >"$TUN_ENV"
# PF-11: the broker gets its own user and password; the API gets only AMQP_URL.
export_path /RabbitMQ >"$RMQ_ALL"
unset INFISICAL_TOKEN
grep -E '^RABBITMQ_DEFAULT_(USER|PASS)=' "$RMQ_ALL" >"$RMQ_ENV" || true
grep -E '^AMQP_URL=' "$RMQ_ALL" >>"$API_ENV" || true
rm -f "$RMQ_ALL"

for key in MARIADB_URL JWT_SECRET PUBLIC_BASE_URL R2_ACCOUNT_ID R2_BUCKET R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY AMQP_URL; do
  grep -q "^$key=" "$API_ENV" || { echo "deploy: $key is missing in Infisical env $TARGET_ENV" >&2; exit 1; }
done
if grep -qE '^(R2_|web=)' "$WEB_ENV"; then
  echo "deploy: R2 or OAuth keys found in the Next.js env file; refusing" >&2
  exit 1
fi
if grep -q '^CLOUDFLARE_EMAIL_TOKEN=' "$API_ENV"; then
  echo "deploy: the mail token is in the API env file (move it to /Mail); refusing" >&2
  exit 1
fi
if grep -q '^TUNNEL_TOKEN=' "$WEB_ENV" "$API_ENV"; then
  echo "deploy: the tunnel token is in the Next.js or API env file (move it to /Tunnel); refusing" >&2
  exit 1
fi
# Any line that is neither TUNNEL_TOKEN nor blank (no pipe: grep -q in a pipe races, SC2337).
if grep -qv -e '^TUNNEL_TOKEN=' -e '^[[:space:]]*$' "$TUN_ENV"; then
  echo "deploy: /Tunnel must hold only TUNNEL_TOKEN; refusing" >&2
  exit 1
fi
for key in RABBITMQ_DEFAULT_USER RABBITMQ_DEFAULT_PASS; do
  grep -q "^$key=" "$RMQ_ENV" || { echo "deploy: $key is missing in Infisical env $TARGET_ENV /RabbitMQ" >&2; exit 1; }
done
if grep -qE '^(AMQP_URL|RABBITMQ_)' "$WEB_ENV"; then
  echo "deploy: RabbitMQ credentials found in the Next.js env file; refusing" >&2
  exit 1
fi
grep -q '^TUNNEL_TOKEN=' "$TUN_ENV" || { echo "deploy: TUNNEL_TOKEN is missing in Infisical env $TARGET_ENV /Tunnel" >&2; exit 1; }
grep -q '^CLOUDFLARE_EMAIL_TOKEN=' "$WEB_ENV" || echo "deploy: warning: /Mail has no CLOUDFLARE_EMAIL_TOKEN; the contact form will answer 503" >&2

if [[ "$TARGET_ENV" == staging ]]; then
  export STAGING_ENV_FILE="$WEB_ENV" STAGING_API_ENV_FILE="$API_ENV" STAGING_TUNNEL_ENV_FILE="$TUN_ENV" STAGING_RABBITMQ_ENV_FILE="$RMQ_ENV"
else
  export PRODUCTION_ENV_FILE="$WEB_ENV" PRODUCTION_API_ENV_FILE="$API_ENV" PRODUCTION_TUNNEL_ENV_FILE="$TUN_ENV" PRODUCTION_RABBITMQ_ENV_FILE="$RMQ_ENV"
fi
export PORTFOLIO_IMAGE API_IMAGE

printf '%s' "$DOCKER_PSW" | docker login "$REGISTRY" --username "$DOCKER_USR" --password-stdin >/dev/null
unset DOCKER_PSW

docker compose -p "$COMPOSE_PROJECT" -f docker-compose.yml pull redis rabbitmq api portfolio tunnel
docker compose -p "$COMPOSE_PROJECT" -f docker-compose.yml up -d --wait --remove-orphans redis rabbitmq api portfolio tunnel
# Containers have read their env files; remove them now rather than at exit.
rm -f "$WEB_ENV" "$API_ENV" "$TUN_ENV" "$RMQ_ENV"

if curl -fsS --max-time 10 "http://127.0.0.1:$WEB_PORT/api/v1/health" >/dev/null; then
  echo "API health OK through Next.js on :$WEB_PORT"
else
  echo "API health check failed" >&2
  docker compose -p "$COMPOSE_PROJECT" -f docker-compose.yml logs --tail 80 api >&2
  exit 1
fi
echo "Deployed $PORTFOLIO_IMAGE and $API_IMAGE to $TARGET_ENV."
