#!/bin/sh
# 10-portfolio-database.sh: creates the wannasingh_portfolio database and the portfolio_app DML account
# on a PRIMARY (Galera node for prod, learian-{dev,staging}-mariadb on Osaka for dev/staging).
# Same shape as learian/LearianBackend/deployment/mariadb/10-learian-databases.sh.
#
#   prod (Singapore host, root over the socket; Galera replicates the database and the account to Osaka):
#     sudo env PORTFOLIO_APP_HOST=localhost PORTFOLIO_APP_PASSWORD=<hex> sh deployment/mariadb/10-portfolio-database.sh
#   staging / dev (inside the Osaka primary container; binlog carries the database, not the account, to the replica):
#     docker exec -i -e PORTFOLIO_APP_PASSWORD=<hex> learian-staging-mariadb sh -c 'MARIADB_ROOT_PASSWORD=$MARIADB_ROOT_PASSWORD sh -s' < deployment/mariadb/10-portfolio-database.sh
#
# Generate the password with `openssl rand -hex 24` and store it in Infisical first (PORTFOLIO_APP_PASSWORD).
set -eu
: "${PORTFOLIO_APP_PASSWORD:?PORTFOLIO_APP_PASSWORD is required}"
case "$PORTFOLIO_APP_PASSWORD" in
  *[!0-9a-f]*) echo "PORTFOLIO_APP_PASSWORD must be lowercase hex (openssl rand -hex 24)" >&2; exit 1 ;;
esac
APP_HOST="${PORTFOLIO_APP_HOST:-%}"
if [ -n "${MARIADB_ROOT_PASSWORD:-}" ]; then
  export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"
fi
mariadb -uroot <<SQL
CREATE DATABASE IF NOT EXISTS \`wannasingh_portfolio\` CHARACTER SET utf8mb4 COLLATE utf8mb4_uca1400_ai_ci;
CREATE USER IF NOT EXISTS 'portfolio_app'@'${APP_HOST}' IDENTIFIED BY '${PORTFOLIO_APP_PASSWORD}';
GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE ON \`wannasingh_portfolio\`.* TO 'portfolio_app'@'${APP_HOST}';
FLUSH PRIVILEGES;
SQL
