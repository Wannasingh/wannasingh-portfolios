//! PF-10: the response cache on Redis.
//!
//! Best effort by design: every call has a short deadline and any failure is logged and
//! answered as "nothing cached", so Redis going away only sends requests to the database.
//! The connection is made in the background (the API starts without Redis) and the
//! connection manager reconnects by itself after that.

use std::sync::Arc;
use std::time::Duration;

use portfolio_application::cache::ResponseCache;
use redis::aio::{ConnectionManager, ConnectionManagerConfig};
use redis::AsyncCommands;
use tokio::sync::RwLock;

/// Longest a cache call may add to a request (`REDIS_TIMEOUT_MS` overrides it).
pub const DEFAULT_CALL_TIMEOUT: Duration = Duration::from_millis(100);
/// How often a missing first connection is retried.
const CONNECT_RETRY: Duration = Duration::from_secs(10);

#[derive(Clone)]
pub struct RedisCache {
    conn: Arc<RwLock<Option<ConnectionManager>>>,
    prefix: String,
    timeout: Duration,
}

impl std::fmt::Debug for RedisCache {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RedisCache")
            .field("prefix", &self.prefix)
            .finish_non_exhaustive()
    }
}

#[derive(Debug, thiserror::Error)]
#[error("invalid REDIS_URL: {0}")]
pub struct RedisConfigError(String);

impl RedisCache {
    /// Validates the URL now and connects in the background (retrying until Redis answers).
    pub fn start(url: &str, prefix: String, timeout: Duration) -> Result<Self, RedisConfigError> {
        let client =
            redis::Client::open(url).map_err(|e| RedisConfigError(format!("{:?}", e.kind())))?;
        let cache = Self {
            conn: Arc::new(RwLock::new(None)),
            prefix,
            timeout,
        };
        let slot = cache.conn.clone();
        tokio::spawn(async move {
            let config = ConnectionManagerConfig::new()
                .set_connection_timeout(Some(Duration::from_secs(2)))
                .set_response_timeout(Some(timeout))
                .set_number_of_retries(2)
                .set_max_delay(Duration::from_secs(5));
            loop {
                match client
                    .get_connection_manager_with_config(config.clone())
                    .await
                {
                    Ok(manager) => {
                        *slot.write().await = Some(manager);
                        tracing::info!("response cache connected");
                        return;
                    }
                    Err(e) => {
                        tracing::warn!(error = ?e.kind(), "response cache unreachable; retrying");
                        tokio::time::sleep(CONNECT_RETRY).await;
                    }
                }
            }
        });
        Ok(cache)
    }

    /// Connects now (for tests and probes); `None` if Redis does not answer in time.
    pub async fn connect(url: &str, prefix: String) -> Option<Self> {
        let client = redis::Client::open(url).ok()?;
        let config = ConnectionManagerConfig::new()
            .set_connection_timeout(Some(Duration::from_secs(2)))
            .set_response_timeout(Some(DEFAULT_CALL_TIMEOUT))
            .set_number_of_retries(1);
        let manager = client
            .get_connection_manager_with_config(config)
            .await
            .ok()?;
        Some(Self {
            conn: Arc::new(RwLock::new(Some(manager))),
            prefix,
            timeout: DEFAULT_CALL_TIMEOUT,
        })
    }

    async fn conn(&self) -> Option<ConnectionManager> {
        self.conn.read().await.clone()
    }

    fn key(&self, key: &str) -> String {
        format!("{}{key}", self.prefix)
    }

    fn generation_key(&self) -> String {
        self.key("gen")
    }
}

/// Runs one Redis call under the deadline; logs and drops any failure.
async fn bounded<T>(
    timeout: Duration,
    what: &'static str,
    call: impl std::future::Future<Output = redis::RedisResult<T>>,
) -> Option<T> {
    match tokio::time::timeout(timeout, call).await {
        Ok(Ok(value)) => Some(value),
        Ok(Err(e)) => {
            tracing::debug!(op = what, error = ?e.kind(), "response cache call failed");
            None
        }
        Err(_) => {
            tracing::debug!(op = what, "response cache call timed out");
            None
        }
    }
}

#[async_trait::async_trait]
impl ResponseCache for RedisCache {
    async fn get(&self, key: &str) -> Option<Vec<u8>> {
        let mut conn = self.conn().await?;
        let key = self.key(key);
        bounded(self.timeout, "get", conn.get::<_, Option<Vec<u8>>>(key))
            .await
            .flatten()
    }

    async fn put(&self, key: &str, value: &[u8], ttl: Duration) {
        let Some(mut conn) = self.conn().await else {
            return;
        };
        let key = self.key(key);
        let seconds = ttl.as_secs().max(1);
        let _ = bounded(
            self.timeout,
            "set",
            conn.set_ex::<_, _, ()>(key, value, seconds),
        )
        .await;
    }

    async fn generation(&self) -> Option<u64> {
        let mut conn = self.conn().await?;
        let key = self.generation_key();
        let value = bounded(self.timeout, "generation", conn.get::<_, Option<u64>>(key)).await?;
        Some(value.unwrap_or(0))
    }

    async fn bump_generation(&self) {
        let Some(mut conn) = self.conn().await else {
            return;
        };
        let key = self.generation_key();
        let _ = bounded(self.timeout, "bump", conn.incr::<_, _, u64>(key, 1)).await;
    }
}
