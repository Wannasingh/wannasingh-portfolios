//! Configuration from the environment. Every secret comes from Infisical
//! (`infisical run --env=<env> -- ...`); nothing is read from files.

use std::net::SocketAddr;
use std::time::Duration;

use crate::google::GoogleConfig;

/// Path of the Google redirect URI under `PUBLIC_BASE_URL`.
pub const GOOGLE_CALLBACK_PATH: &str = "/api/v1/auth/google/callback";

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("{0} is required")]
    Missing(&'static str),
    #[error("{name} is invalid: {reason}")]
    Invalid { name: &'static str, reason: String },
}

#[derive(Clone)]
pub struct Config {
    /// Writes and reads that must see their own writes (auth).
    pub database_url: String,
    /// Public reads; falls back to the primary when unset (prod reads Galera directly).
    pub replica_url: Option<String>,
    pub jwt_secret: String,
    pub bind_addr: SocketAddr,
    pub session_ttl: Duration,
    /// Send the session cookie with `Secure` (default on; browsers allow it on http://localhost).
    pub cookie_secure: bool,
    pub db_max_connections: u32,
    /// Origin the browser uses (`https://wannasingh.dev`); redirects are built from it.
    pub public_base_url: String,
    /// "Continue with Google"; `None` when GOOGLE_CLIENT_ID/SECRET are not set.
    pub google: Option<GoogleConfig>,
}

impl std::fmt::Debug for Config {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Config")
            .field("database_url", &"***")
            .field("replica_url", &self.replica_url.as_ref().map(|_| "***"))
            .field("jwt_secret", &"***")
            .field("bind_addr", &self.bind_addr)
            .field("session_ttl", &self.session_ttl)
            .field("cookie_secure", &self.cookie_secure)
            .field("db_max_connections", &self.db_max_connections)
            .field("public_base_url", &self.public_base_url)
            .field("google", &self.google)
            .finish()
    }
}

impl Config {
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    /// Testable constructor: `get` returns the value of one variable.
    pub fn from_lookup(get: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let read = |key: &'static str| {
            get(key)
                .map(|v| v.trim().to_owned())
                .filter(|v| !v.is_empty())
        };
        let required = |key: &'static str| read(key).ok_or(ConfigError::Missing(key));

        let jwt_secret = required("JWT_SECRET")?;
        if jwt_secret.len() < 32 {
            return Err(ConfigError::Invalid {
                name: "JWT_SECRET",
                reason: "must be at least 32 characters".into(),
            });
        }

        let bind_addr = read("API_BIND_ADDR")
            .unwrap_or_else(|| "127.0.0.1:8080".into())
            .parse()
            .map_err(|e: std::net::AddrParseError| ConfigError::Invalid {
                name: "API_BIND_ADDR",
                reason: e.to_string(),
            })?;

        let session_days: u64 = parse_or(read("SESSION_TTL_DAYS"), "SESSION_TTL_DAYS", 7)?;
        let db_max_connections: u32 =
            parse_or(read("DB_MAX_CONNECTIONS"), "DB_MAX_CONNECTIONS", 10)?;
        let cookie_secure = match read("COOKIE_SECURE").as_deref() {
            None | Some("true" | "1") => true,
            Some("false" | "0") => false,
            Some(other) => {
                return Err(ConfigError::Invalid {
                    name: "COOKIE_SECURE",
                    reason: format!("expected true/false, got '{other}'"),
                })
            }
        };

        let public_base_url = read("PUBLIC_BASE_URL")
            .unwrap_or_else(|| "http://localhost:3000".into())
            .trim_end_matches('/')
            .to_owned();
        if !(public_base_url.starts_with("https://")
            || public_base_url.starts_with("http://localhost"))
        {
            return Err(ConfigError::Invalid {
                name: "PUBLIC_BASE_URL",
                reason: "must be https://… (http only for localhost)".into(),
            });
        }

        let google = match (read("GOOGLE_CLIENT_ID"), read("GOOGLE_CLIENT_SECRET")) {
            (None, None) => None,
            (Some(client_id), Some(client_secret)) => Some(GoogleConfig {
                client_id,
                client_secret,
                redirect_uri: format!("{public_base_url}{GOOGLE_CALLBACK_PATH}"),
            }),
            (Some(_), None) => return Err(ConfigError::Missing("GOOGLE_CLIENT_SECRET")),
            (None, Some(_)) => return Err(ConfigError::Missing("GOOGLE_CLIENT_ID")),
        };

        Ok(Self {
            public_base_url,
            google,
            database_url: required("MARIADB_URL")?,
            replica_url: read("MARIADB_REPLICA_URL"),
            jwt_secret,
            bind_addr,
            session_ttl: Duration::from_secs(session_days * 24 * 60 * 60),
            cookie_secure,
            db_max_connections,
        })
    }
}

fn parse_or<T: std::str::FromStr>(
    value: Option<String>,
    name: &'static str,
    default: T,
) -> Result<T, ConfigError>
where
    T::Err: std::fmt::Display,
{
    match value {
        None => Ok(default),
        Some(v) => v.parse().map_err(|e: T::Err| ConfigError::Invalid {
            name,
            reason: e.to_string(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    fn lookup(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| ((*k).into(), (*v).into()))
            .collect();
        move |k| map.get(k).cloned()
    }

    const SECRET: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn defaults_and_required_values() {
        let cfg = Config::from_lookup(lookup(&[
            ("MARIADB_URL", "mariadb://u:p@h/db"),
            ("JWT_SECRET", SECRET),
        ]))
        .expect("valid");
        assert_eq!(cfg.bind_addr.to_string(), "127.0.0.1:8080");
        assert!(cfg.cookie_secure);
        assert!(cfg.replica_url.is_none());
        assert_eq!(cfg.session_ttl.as_secs(), 7 * 86_400);
    }

    #[test]
    fn rejects_missing_and_weak_settings() {
        assert!(matches!(
            Config::from_lookup(lookup(&[("JWT_SECRET", SECRET)])),
            Err(ConfigError::Missing("MARIADB_URL"))
        ));
        assert!(matches!(
            Config::from_lookup(lookup(&[("MARIADB_URL", "x"), ("JWT_SECRET", "short")])),
            Err(ConfigError::Invalid {
                name: "JWT_SECRET",
                ..
            })
        ));
    }

    #[test]
    fn google_is_optional_but_needs_both_values() {
        let base = [
            ("MARIADB_URL", "mariadb://u:p@h/db"),
            ("JWT_SECRET", SECRET),
        ];
        let cfg = Config::from_lookup(lookup(&base)).expect("valid");
        assert!(cfg.google.is_none());
        assert_eq!(cfg.public_base_url, "http://localhost:3000");

        let mut with_google = base.to_vec();
        with_google.extend([
            ("GOOGLE_CLIENT_ID", "id"),
            ("GOOGLE_CLIENT_SECRET", "secret"),
            ("PUBLIC_BASE_URL", "https://staging.wannasingh.dev/"),
        ]);
        let cfg = Config::from_lookup(lookup(&with_google)).expect("valid");
        let google = cfg.google.expect("google");
        assert_eq!(
            google.redirect_uri,
            "https://staging.wannasingh.dev/api/v1/auth/google/callback"
        );

        let mut half = base.to_vec();
        half.push(("GOOGLE_CLIENT_ID", "id"));
        assert!(matches!(
            Config::from_lookup(lookup(&half)),
            Err(ConfigError::Missing("GOOGLE_CLIENT_SECRET"))
        ));

        let mut insecure = base.to_vec();
        insecure.push(("PUBLIC_BASE_URL", "http://wannasingh.dev"));
        assert!(Config::from_lookup(lookup(&insecure)).is_err());
    }

    #[test]
    fn debug_hides_secrets() {
        let cfg = Config::from_lookup(lookup(&[
            ("MARIADB_URL", "mariadb://u:hunter2@h/db"),
            ("JWT_SECRET", SECRET),
        ]))
        .expect("valid");
        let printed = format!("{cfg:?}");
        assert!(!printed.contains("hunter2") && !printed.contains(SECRET));
    }
}
