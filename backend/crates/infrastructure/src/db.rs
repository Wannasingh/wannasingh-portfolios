//! MariaDB connection pools: one for the primary (writes, read-your-writes) and an
//! optional one for the replica (public reads). Pools connect lazily, so the API
//! starts even when a node is down and `/health` reports which one.
//!
//! Public reads go to the replica only while it answers: `watch_replica` pings it in the
//! background, and `reader()` falls back to the primary the moment it stops answering, so a
//! replica outage makes reads a little slower instead of failing them (PF-28).

use std::str::FromStr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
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

/// How often the replica is checked, and how long one check may take.
pub const REPLICA_CHECK_EVERY: Duration = Duration::from_secs(10);
const REPLICA_CHECK_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Clone)]
pub struct Database {
    primary: MySqlPool,
    replica: Option<MySqlPool>,
    /// True while the last replica check succeeded. False until the first one does, so
    /// nothing is sent to a replica that was never seen answering.
    replica_up: Arc<AtomicBool>,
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
        Ok(Self {
            primary,
            replica,
            replica_up: Arc::new(AtomicBool::new(false)),
        })
    }

    /// Checks the replica now and then every `REPLICA_CHECK_EVERY`, for as long as the
    /// runtime lives. Does nothing without a replica. Call once, from the composition root.
    pub fn watch_replica(&self) {
        let Some(replica) = self.replica.clone() else {
            return;
        };
        let up = self.replica_up.clone();
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(REPLICA_CHECK_EVERY);
            ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            loop {
                ticker.tick().await;
                let answering = matches!(
                    ping_within(&replica, REPLICA_CHECK_TIMEOUT).await,
                    NodeStatus::Up { .. }
                );
                if up.swap(answering, Ordering::Relaxed) != answering {
                    if answering {
                        tracing::info!("replica is answering: public reads use it again");
                    } else {
                        tracing::warn!("replica is not answering: public reads use the primary");
                    }
                }
            }
        });
    }

    /// Writes, and reads that must see the caller's own writes.
    pub fn primary(&self) -> &MySqlPool {
        &self.primary
    }

    /// Reads that tolerate replication lag: the replica while it answers, else the primary.
    pub fn reader(&self) -> &MySqlPool {
        match &self.replica {
            Some(replica) if self.replica_up.load(Ordering::Relaxed) => replica,
            _ => &self.primary,
        }
    }

    /// Whether `reader()` currently sends reads to the replica.
    pub fn reading_from_replica(&self) -> bool {
        self.replica.is_some() && self.replica_up.load(Ordering::Relaxed)
    }

    pub async fn primary_status(&self) -> NodeStatus {
        ping(&self.primary).await
    }

    /// The replica's state. While the background check finds it down, this answers at once
    /// instead of waiting for another ping to time out (health stays fast during an outage).
    pub async fn replica_status(&self) -> NodeStatus {
        match &self.replica {
            Some(_) if !self.replica_up.load(Ordering::Relaxed) => NodeStatus::Down,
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
    ping_within(pool, Duration::from_secs(3)).await
}

async fn ping_within(pool: &MySqlPool, limit: Duration) -> NodeStatus {
    let started = std::time::Instant::now();
    let result = tokio::time::timeout(
        limit,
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

    const PRIMARY: &str = "mysql://nobody:nothing@127.0.0.1:9/primary";
    const DEAD_REPLICA: &str = "mysql://nobody:nothing@127.0.0.1:9/replica";

    #[tokio::test]
    async fn reads_use_the_primary_until_the_replica_has_answered() {
        let db = Database::connect_lazy(PRIMARY, Some(DEAD_REPLICA), 1).unwrap();
        assert!(!db.reading_from_replica());
        assert!(std::ptr::eq(db.reader(), db.primary()));
    }

    #[tokio::test]
    async fn a_replica_that_never_answers_keeps_reads_on_the_primary() {
        let db = Database::connect_lazy(PRIMARY, Some(DEAD_REPLICA), 1).unwrap();
        db.watch_replica();
        // The first check runs at once; a refused connection fails well within this.
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(!db.reading_from_replica());
        assert!(std::ptr::eq(db.reader(), db.primary()));
    }

    #[tokio::test]
    async fn without_a_replica_everything_reads_the_primary() {
        let db = Database::connect_lazy(PRIMARY, None, 1).unwrap();
        db.watch_replica();
        assert!(!db.reading_from_replica());
        assert!(std::ptr::eq(db.reader(), db.primary()));
        assert_eq!(db.replica_status().await, NodeStatus::NotConfigured);
    }

    #[tokio::test]
    async fn a_replica_known_to_be_down_is_reported_without_another_ping() {
        // Unroutable: a real ping would hang until its timeout.
        let db = Database::connect_lazy(
            PRIMARY,
            Some("mysql://nobody:nothing@10.255.255.1:3306/r"),
            1,
        )
        .unwrap();
        let started = std::time::Instant::now();
        assert_eq!(db.replica_status().await, NodeStatus::Down);
        assert!(started.elapsed() < Duration::from_millis(500));
    }

    #[tokio::test]
    async fn the_flag_switches_reads_to_the_replica_and_back() {
        let db = Database::connect_lazy(PRIMARY, Some(DEAD_REPLICA), 1).unwrap();
        db.replica_up.store(true, Ordering::Relaxed);
        assert!(db.reading_from_replica());
        assert!(!std::ptr::eq(db.reader(), db.primary()));
        db.replica_up.store(false, Ordering::Relaxed);
        assert!(std::ptr::eq(db.reader(), db.primary()));
    }
}
