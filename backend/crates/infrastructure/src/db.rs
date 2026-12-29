//! MariaDB connection pools: one for the primary (writes, read-your-writes) and an
//! optional one for the replica (public reads). Pools connect lazily, so the API
//! starts even when a node is down and `/health` reports which one.

use std::str::FromStr;
use std::time::Duration;

use sqlx::mysql::{MySqlConnectOptions, MySqlPool, MySqlPoolOptions};
use sqlx::ConnectOptions;

#[derive(Debug, thiserror::Error)]
#[error("invalid database URL ({which}): {source}")]
pub struct DatabaseUrlError {
    which: &'static str,
    #[source]
    source: sqlx::Error,
}

/// Connection state of one node, for the health endpoint.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NodeStatus {
    Up { latency_ms: u128 },
    Down,
    NotConfigured,
}

#[derive(Clone)]
pub struct Database {
    primary: MySqlPool,
    replica: Option<MySqlPool>,
}

impl Database {
    pub fn connect_lazy(
        primary_url: &str,
        replica_url: Option<&str>,
        max_connections: u32,
    ) -> Result<Self, DatabaseUrlError> {
        let primary = pool(primary_url, max_connections).map_err(|source| DatabaseUrlError {
            which: "primary",
            source,
        })?;
        let replica = replica_url
            .map(|url| {
                pool(url, max_connections).map_err(|source| DatabaseUrlError {
                    which: "replica",
                    source,
                })
            })
            .transpose()?;
        Ok(Self { primary, replica })
    }

    /// Writes, and reads that must see the caller's own writes.
    pub fn primary(&self) -> &MySqlPool {
        &self.primary
    }

    /// Reads that tolerate replication lag. The primary when no replica is configured.
    pub fn reader(&self) -> &MySqlPool {
        self.replica.as_ref().unwrap_or(&self.primary)
    }

    pub async fn primary_status(&self) -> NodeStatus {
        ping(&self.primary).await
    }

    pub async fn replica_status(&self) -> NodeStatus {
        match &self.replica {
            Some(pool) => ping(pool).await,
            None => NodeStatus::NotConfigured,
        }
    }

    pub async fn close(&self) {
        self.primary.close().await;
        if let Some(replica) = &self.replica {
            replica.close().await;
        }
    }
}

/// Accepts the `mariadb://` scheme used in Infisical (sqlx calls it `mysql://`),
/// including `?socket=/run/mysqld/mysqld.sock` for the prod Galera socket.
fn connect_options(url: &str) -> Result<MySqlConnectOptions, sqlx::Error> {
    let normalised = if let Some(rest) = url.strip_prefix("mariadb://") {
        format!("mysql://{rest}")
    } else if url.starts_with("mysql://") {
        url.to_owned()
    } else {
        return Err(sqlx::Error::Configuration(
            "expected a mariadb:// or mysql:// URL".into(),
        ));
    };
    Ok(MySqlConnectOptions::from_str(&normalised)?
        .charset("utf8mb4")
        .timezone(Some("+00:00".to_owned()))
        .log_slow_statements(log::LevelFilter::Warn, Duration::from_millis(500)))
}

fn pool(url: &str, max_connections: u32) -> Result<MySqlPool, sqlx::Error> {
    let options = connect_options(url)?;
    Ok(MySqlPoolOptions::new()
        .max_connections(max_connections)
        // One connection stays warm, so a quiet API does not pay a new TLS/auth handshake.
        .min_connections(1)
        .acquire_timeout(Duration::from_secs(5))
        // Both far below MariaDB's wait_timeout, so the server never closes a pooled
        // connection first. That is what makes the per-acquire ping unnecessary: it cost a
        // full round trip on every stored-procedure call (PF-28). A connection that dies
        // anyway still fails loudly on its next use.
        .idle_timeout(Duration::from_secs(300))
        .max_lifetime(Duration::from_secs(30 * 60))
        .test_before_acquire(false)
        .connect_lazy_with(options))
}

async fn ping(pool: &MySqlPool) -> NodeStatus {
    let started = std::time::Instant::now();
    let result = tokio::time::timeout(
        Duration::from_secs(3),
        sqlx::query_scalar::<_, i32>("SELECT 1").fetch_one(pool),
    )
    .await;
    match result {
        Ok(Ok(_)) => NodeStatus::Up {
            latency_ms: started.elapsed().as_millis(),
        },
        Ok(Err(e)) => {
            tracing::warn!(error = %e, "database ping failed");
            NodeStatus::Down
        }
        Err(_) => {
            tracing::warn!("database ping timed out");
            NodeStatus::Down
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_mariadb_scheme_and_socket() {
        assert!(
            connect_options("mariadb://app:pw@100.67.223.61:3317/wannasingh_portfolio").is_ok()
        );
        assert!(connect_options(
            "mariadb://app:pw@localhost/wannasingh_portfolio?socket=/run/mysqld/mysqld.sock"
        )
        .is_ok());
        assert!(connect_options("postgres://nope").is_err());
    }
}
