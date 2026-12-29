#!/usr/bin/env bash
# PF-26: a throwaway copy of the whole app for E2E (Playwright), load (k6) and DAST (ZAP).
#   ci-stack.sh up   <id> <web-image> <api-image> <e2e-env-file>
#   ci-stack.sh down <id>
#   ci-stack.sh logs <id>
# Everything runs on an --internal Docker network: no host ports, no internet egress.
# The database lives in tmpfs and every password is random per build; nothing is reused.
set -euo pipefail
umask 077

CURL_IMAGE="curlimages/curl:8.24.0@sha256:7e4453d5b75226300a567e6b7b865d8c0da503d1550bbf5cd57849d69c8d9d4c"
CADDY_IMAGE="caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0"
# The browser reaches the app over https, like real users: the production CSP has
# upgrade-insecure-requests, so over plain http every script and stylesheet would fail.
TLS_ORIGIN="https://web.ci.test:8443"
cmd="${1:?usage: ci-stack.sh up|down|logs <id> ...}"
id="${2:?missing id}"
[[ "$id" =~ ^pf-ci-[0-9]+$ ]] || { echo "ci-stack: bad id" >&2; exit 1; }
net="$id-net"

random_hex() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

curl_in_net() { docker run --rm --network "$net" "$CURL_IMAGE" "$@"; }

down() {
  docker rm -f "$id-tls" "$id-web" "$id-api" "$id-db" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  docker image rm "$id-db" >/dev/null 2>&1 || true
}

logs() {
  for c in db api web tls; do
    echo "----- $id-$c -----"
    docker logs --tail 120 "$id-$c" 2>&1 || true
  done
}

up() {
  local web_image="${3:?web image}" api_image="${4:?api image}" e2e_env="${5:?e2e env file}"
  local tmp
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN

  down
  docker network create --internal "$net" >/dev/null
  docker build -q -f database/Dockerfile.ci -t "$id-db" database >/dev/null

  local db_pw jwt admin_pw
  db_pw="$(random_hex 24)"
  jwt="$(random_hex 32)"
  admin_pw="ci-$(random_hex 16)"

  printf 'MARIADB_ROOT_PASSWORD=%s\nMARIADB_DATABASE=wannasingh_portfolio\n' "$db_pw" >"$tmp/db.env"
  docker run -d --name "$id-db" --network "$net" --network-alias db \
    --tmpfs /var/lib/mysql:rw,size=1g --env-file "$tmp/db.env" "$id-db" >/dev/null

  echo "waiting for MariaDB to finish the migrations..."
  local routines=""
  for _ in $(seq 1 90); do
    routines="$(docker exec "$id-db" sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot -h127.0.0.1 -N -e "SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=\"wannasingh_portfolio\""' 2>/dev/null || true)"
    if [[ "$routines" =~ ^[0-9]+$ ]] && ((routines >= 51)); then
      break
    fi
    sleep 2
  done
  [[ "$routines" =~ ^[0-9]+$ ]] && ((routines >= 51)) || { echo "ci-stack: only $routines procedures" >&2; logs; exit 1; }

  local db_url="mysql://root:$db_pw@db:3306/wannasingh_portfolio"
  # PUBLIC_BASE_URL only builds the Google callback (no Google keys in CI); the API accepts
  # http only for localhost, so the stack uses that instead of http://portfolio:3000.
  printf 'MARIADB_URL=%s\nJWT_SECRET=%s\nCOOKIE_SECURE=false\nPUBLIC_BASE_URL=http://localhost:3000\nLOG_FORMAT=json\nAPI_BIND_ADDR=0.0.0.0:8080\n' \
    "$db_url" "$jwt" >"$tmp/api.env"
  docker run -d --name "$id-api" --network "$net" --network-alias api \
    --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
    --env-file "$tmp/api.env" "$api_image" >/dev/null

  printf 'MARIADB_URL=%s\nJWT_SECRET=%s\nNODE_ENV=production\n' "$db_url" "$jwt" >"$tmp/web.env"
  docker run -d --name "$id-web" --network "$net" --network-alias portfolio \
    --cap-drop ALL --security-opt no-new-privileges:true \
    --env-file "$tmp/web.env" "$web_image" >/dev/null

  # TLS in front of Next.js with Caddy's own throwaway CA (no ACME, no host port, no trust
  # store changes); Playwright accepts the certificate with ignoreHTTPSErrors.
  cat >"$tmp/Caddyfile" <<CADDY
{
  admin off
  skip_install_trust
  auto_https disable_redirects
}
${TLS_ORIGIN} {
  tls internal
  reverse_proxy portfolio:3000
}
CADDY
  docker create --name "$id-tls" --network "$net" --network-alias web.ci.test \
    --cap-drop ALL --security-opt no-new-privileges:true \
    "$CADDY_IMAGE" caddy run --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
  # umask 077 made it owner-only; Caddy runs with every capability dropped and cannot override that.
  chmod 644 "$tmp/Caddyfile"
  docker cp "$tmp/Caddyfile" "$id-tls:/etc/caddy/Caddyfile"
  docker start "$id-tls" >/dev/null

  echo "waiting for the API through Next.js..."
  curl_in_net -fsS --retry 40 --retry-delay 2 --retry-all-errors -o /dev/null \
    http://portfolio:3000/api/v1/health || { logs; exit 1; }
  echo "waiting for TLS in front of Next.js..."
  curl_in_net -fsSk --retry 20 --retry-delay 1 --retry-all-errors -o /dev/null \
    "$TLS_ORIGIN/api/v1/health" || { logs; exit 1; }

  # Seed: one admin (promoted in SQL, as password sign-ups never become admin) and posts to read.
  printf 'ADMIN_PASSWORD=%s\n' "$admin_pw" >"$tmp/seed.env"
  docker run --rm --network "$net" --env-file "$tmp/seed.env" --entrypoint sh "$CURL_IMAGE" -c '
    set -eu
    api=http://portfolio:3000/api/v1
    curl -fsS -o /dev/null -H "content-type: application/json" \
      -d "{\"name\":\"CI Admin\",\"username\":\"ci_admin\",\"email\":\"ci_admin@example.test\",\"password\":\"$ADMIN_PASSWORD\"}" \
      "$api/auth/register"' || { logs; exit 1; }
  docker exec "$id-db" sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot -h127.0.0.1 wannasingh_portfolio -e "UPDATE users SET role=\"admin\" WHERE email=\"ci_admin@example.test\""'
  docker run --rm --network "$net" --env-file "$tmp/seed.env" --entrypoint sh "$CURL_IMAGE" -c '
    set -eu
    api=http://portfolio:3000/api/v1
    jar=/tmp/jar
    curl -fsS -o /dev/null -c "$jar" -H "content-type: application/json" \
      -d "{\"email\":\"ci_admin@example.test\",\"password\":\"$ADMIN_PASSWORD\"}" "$api/auth/login"
    for n in 1 2 3 4 5 6; do
      curl -fsS -o /dev/null -b "$jar" -H "content-type: application/json" \
        -d "{\"title\":\"CI seed post $n\",\"description\":\"Seeded for load tests.\",\"content\":\"## Part $n\\n\\nSeed body.\",\"media\":[],\"status\":\"published\",\"category_id\":null,\"series_id\":null,\"series_position\":null,\"featured\":false}" \
        "$api/admin/blog/posts"
    done' || { logs; exit 1; }

  printf 'E2E_BASE_URL=%s\nBASE_URL=http://portfolio:3000\nE2E_ADMIN_EMAIL=ci_admin@example.test\nE2E_ADMIN_PASSWORD=%s\n' \
    "$TLS_ORIGIN" "$admin_pw" >"$e2e_env"
  chmod 600 "$e2e_env"
  echo "CI stack $id is up (network $net)."
}

case "$cmd" in
  up) up "$@" ;;
  down) down ;;
  logs) logs ;;
  *) echo "usage: ci-stack.sh up|down|logs <id> ..." >&2; exit 1 ;;
esac
