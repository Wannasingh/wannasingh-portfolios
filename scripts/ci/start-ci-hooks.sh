#!/usr/bin/env bash
# PF-34: (re)start the GitHub webhook tunnel connector on Osaka.
#
# Run from a machine logged in to Infisical (`infisical login`) with ssh access to `osaka`:
#   scripts/ci/start-ci-hooks.sh
# TUNNEL_TOKEN comes from Infisical staging /CI_Hooks. It travels on ssh stdin, base64
# wrapped, is written to a 0600 mktemp file for `docker compose up` and removed right after.
# It is never a command-line argument and never printed.
set -euo pipefail

SSH_HOST="${SSH_HOST:-osaka}"
REMOTE_DIR="${REMOTE_DIR:-wannasingh-ci-hooks}"
HERE="$(cd "$(dirname "$0")/../.." && pwd)"
COMPOSE="$HERE/deployment/ci-hooks/docker-compose.yml"

env_line="$(infisical export --env=staging --path=/CI_Hooks --format=dotenv --silent | grep '^TUNNEL_TOKEN=' || true)"
if [[ -z "$env_line" ]]; then
  echo "start-ci-hooks: TUNNEL_TOKEN is missing in Infisical staging /CI_Hooks" >&2
  exit 1
fi

ssh "$SSH_HOST" "mkdir -p ~/$REMOTE_DIR"
scp -q "$COMPOSE" "$SSH_HOST:$REMOTE_DIR/docker-compose.yml"

# shellcheck disable=SC2016 # expanded on the remote host
base64 <<<"$env_line" | ssh "$SSH_HOST" 'set -euo pipefail
umask 077
f="$(mktemp)"
trap '"'"'rm -f "$f"'"'"' EXIT
base64 -d >"$f"
cd ~/'"$REMOTE_DIR"'
CI_HOOKS_ENV_FILE="$f" docker compose up -d --remove-orphans
rm -f "$f"
docker ps --filter name=wannasingh-ci-hooks --format "{{.Names}} {{.Status}}"'
