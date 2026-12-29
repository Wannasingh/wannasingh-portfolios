//! Failed-login throttle: after `MAX_FAILURES` wrong passwords for one e-mail inside
//! `WINDOW`, further attempts for that e-mail answer 429 until the window passes. Keyed by
//! e-mail rather than IP (requests arrive through the Next.js proxy), in memory per process.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

pub const MAX_FAILURES: u32 = 8;
pub const WINDOW: Duration = Duration::from_secs(15 * 60);
/// Keeps memory bounded if someone sprays random e-mails.
const MAX_TRACKED: usize = 10_000;

#[derive(Clone, Default)]
pub struct LoginThrottle(Arc<Mutex<HashMap<String, (u32, Instant)>>>);

impl LoginThrottle {
    fn key(email: &str) -> String {
        email.trim().to_lowercase()
    }

    /// `Some(seconds)` to wait when this e-mail is locked out.
    pub fn retry_after(&self, email: &str, now: Instant) -> Option<u64> {
        let map = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let (failures, since) = map.get(&Self::key(email))?;
        let elapsed = now.saturating_duration_since(*since);
        (*failures >= MAX_FAILURES && elapsed < WINDOW).then(|| (WINDOW - elapsed).as_secs().max(1))
    }

    pub fn failed(&self, email: &str, now: Instant) {
        let mut map = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if map.len() >= MAX_TRACKED {
            map.retain(|_, (_, since)| now.saturating_duration_since(*since) < WINDOW);
        }
        let entry = map.entry(Self::key(email)).or_insert((0, now));
        if now.saturating_duration_since(entry.1) >= WINDOW {
            *entry = (0, now);
        }
        entry.0 += 1;
    }

    pub fn succeeded(&self, email: &str) {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(&Self::key(email));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locks_after_repeated_failures_and_resets() {
        let t = LoginThrottle::default();
        let start = Instant::now();
        for _ in 0..MAX_FAILURES - 1 {
            t.failed("Ann@Example.com", start);
        }
        assert_eq!(t.retry_after("ann@example.com", start), None);
        t.failed("ann@example.com", start);
        assert!(t.retry_after("ann@example.com", start).is_some());
        assert_eq!(t.retry_after("bob@example.com", start), None);
        assert_eq!(t.retry_after("ann@example.com", start + WINDOW), None);
        t.succeeded("ann@example.com");
        assert_eq!(t.retry_after("ann@example.com", start), None);
    }
}
