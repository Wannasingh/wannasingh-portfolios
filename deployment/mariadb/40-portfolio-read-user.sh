#!/bin/sh
# 40-portfolio-read-user.sh: creates portfolio_read on a dev or staging REPLICA (Singapore,
# learian-{dev,staging}-mariadb-replica). Replicas ignore mysql.* (replicate_wild_ignore_table),
# so the account is created here and not copied from the primary. This is the account in
# MARIADB_REPLICA_URL. Prod (Galera) has no replica and does not need it.
#
#   docker exec -i -e PORTFOLIO_READ_PASSWORD=<hex> learian-staging-mariadb-replica sh -c 'MARIADB_ROOT_PASSWORD=$MARIADB_ROOT_PASSWORD sh -s' < deployment/mariadb/40-portfolio-read-user.sh
set -eu
: "${PORTFOLIO_READ_PASSWORD:?PORTFOLIO_READ_PASSWORD is required}"
case "$PORTFOLIO_READ_PASSWORD" in
  *[!0-9a-f]*) echo "PORTFOLIO_READ_PASSWORD must be lowercase hex (openssl rand -hex 24)" >&2; exit 1 ;;
esac
if [ -n "${MARIADB_ROOT_PASSWORD:-}" ]; then
  export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"
fi
mariadb -uroot <<SQL
CREATE USER IF NOT EXISTS 'portfolio_read'@'%' IDENTIFIED BY '${PORTFOLIO_READ_PASSWORD}';
GRANT SELECT, EXECUTE ON \`wannasingh_portfolio\`.* TO 'portfolio_read'@'%';
FLUSH PRIVILEGES;
SQL
