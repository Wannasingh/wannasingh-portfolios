//! PF-10: the response cache port. The HTTP layer keeps copies of public answers here so
//! readers are served without the database, and served the last good copy when it fails.
//!
//! Every method is best effort: an adapter that cannot reach its store answers `None` or does
//! nothing (and logs), so a cache outage only makes requests take the normal path.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

#[async_trait::async_trait]
pub trait ResponseCache: Send + Sync {
    /// The stored bytes, or `None` when missing, expired or the store is unreachable.
    async fn get(&self, key: &str) -> Option<Vec<u8>>;
    /// Store bytes for `ttl`. Failures are swallowed.
    async fn put(&self, key: &str, value: &[u8], ttl: Duration);
    /// The current generation (0 before the first bump), or `None` when the store is
    /// unreachable: callers then bypass the cache for this request.
    async fn generation(&self) -> Option<u64>;
    /// Make every entry of earlier generations unreachable (one counter, no key scans).
    async fn bump_generation(&self);
}

/// In-process cache for tests and local runs without Redis. Expiry is not modelled: entries
/// live until the process ends (tests only check freshness through stored timestamps).
#[derive(Debug, Default)]
pub struct MemoryCache {
    entries: Mutex<HashMap<String, Vec<u8>>>,
    generation: Mutex<u64>,
    /// When true, behaves like an unreachable store.
    down: Mutex<bool>,
}

impl MemoryCache {
    pub fn new() -> Self {
        Self::default()
    }

    /// Simulate the store going away (or coming back).
    pub fn set_down(&self, down: bool) {
        if let Ok(mut d) = self.down.lock() {
            *d = down;
        }
    }

    fn is_down(&self) -> bool {
        self.down.lock().map(|d| *d).unwrap_or(true)
    }

    /// Number of stored keys (tests).
    pub fn len(&self) -> usize {
        self.entries.lock().map(|e| e.len()).unwrap_or(0)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[async_trait::async_trait]
impl ResponseCache for MemoryCache {
    async fn get(&self, key: &str) -> Option<Vec<u8>> {
        if self.is_down() {
            return None;
        }
        self.entries.lock().ok()?.get(key).cloned()
    }

    async fn put(&self, key: &str, value: &[u8], _ttl: Duration) {
        if self.is_down() {
            return;
        }
        if let Ok(mut e) = self.entries.lock() {
            e.insert(key.to_owned(), value.to_vec());
        }
    }

    async fn generation(&self) -> Option<u64> {
        if self.is_down() {
            return None;
        }
        self.generation.lock().ok().map(|g| *g)
    }

    async fn bump_generation(&self) {
        if self.is_down() {
            return;
        }
        if let Ok(mut g) = self.generation.lock() {
            *g += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn stores_and_bumps() {
        let c = MemoryCache::new();
        assert_eq!(c.len(), 0);
        assert!(c.is_empty());
        assert_eq!(c.generation().await, Some(0));
        c.put("a", b"1", Duration::from_secs(1)).await;
        c.put("b", b"2", Duration::from_secs(1)).await;
        assert_eq!(c.get("a").await.as_deref(), Some(&b"1"[..]));
        c.bump_generation().await;
        assert_eq!(c.generation().await, Some(1));
        assert_eq!(c.len(), 2);
    }

    #[tokio::test]
    async fn a_down_store_answers_nothing() {
        let c = MemoryCache::new();
        c.put("a", b"1", Duration::from_secs(1)).await;
        c.set_down(true);
        assert_eq!(c.get("a").await, None);
        assert_eq!(c.generation().await, None);
        c.bump_generation().await;
        c.put("b", b"2", Duration::from_secs(1)).await;
        c.set_down(false);
        assert_eq!(c.generation().await, Some(0));
        assert_eq!(c.get("b").await, None);
        assert!(!c.is_empty());
    }
}
