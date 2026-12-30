//! Configuration from the environment. Every secret comes from Infisical
//! (`infisical run --env=<env> -- ...`); nothing is read from files.

use std::net::SocketAddr;
use std::time::Duration;

use crate::google::GoogleConfig;
use crate::r2::R2Config;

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
    /// Media bucket; `None` (uploads disabled) when R2_ACCESS_KEY_ID/SECRET are not set.
    pub r2: Option<R2Config>,
    /// `ADMIN_EMAILS` (comma-separated): provider-verified e-mails that sign in as admins.
    pub admin_emails: Vec<String>,
    /// `REDIS_URL` (PF-10): the response cache; `None` serves everything from the database.
    pub redis_url: Option<String>,
    /// `REDIS_TIMEOUT_MS` (default 100): the most one cache call may add to a request.
    pub redis_timeout: Duration,
    /// `AMQP_URL` (PF-11): the job queue; `None` runs background work during the request.
    pub amqp_url: Option<String>,
}

impl Config {
    /// Key prefix for this environment's cache entries (`portfolio:<host>:`), so environments
    /// sharing one Redis never read each other's answers.
    pub fn cache_prefix(&self) -> String {
        let host = self
            .public_base_url
            .split("://")
            .nth(1)
            .unwrap_or(&self.public_base_url);
        format!("portfolio:{host}:")
    }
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
            .field("r2", &self.r2)
            .field("admin_emails", &self.admin_emails.len())
            .field("redis_url", &self.redis_url.as_ref().map(|_| "***"))
            .field("redis_timeout", &self.redis_timeout)
            .field("amqp_url", &self.amqp_url.as_ref().map(|_| "***"))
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

        let credentials = match (read("GOOGLE_CLIENT_ID"), read("GOOGLE_CLIENT_SECRET")) {
            (Some(id), Some(secret)) => Some((id, secret)),
            (Some(_), None) => return Err(ConfigError::Missing("GOOGLE_CLIENT_SECRET")),
            (None, Some(_)) => return Err(ConfigError::Missing("GOOGLE_CLIENT_ID")),
            // Infisical folder /Google_Auth holds Google's client file under the key `web`.
            (None, None) => read(GOOGLE_CLIENT_JSON)
                .map(|json| google_client_json(&json))
                .transpose()?,
        };
        let google = credentials.map(|(client_id, client_secret)| GoogleConfig {
            client_id,
            client_secret,
            redirect_uri: format!("{public_base_url}{GOOGLE_CALLBACK_PATH}"),
        });

        let r2 = match (read("R2_ACCESS_KEY_ID"), read("R2_SECRET_ACCESS_KEY")) {
            (None, None) => None,
            (Some(_), None) => return Err(ConfigError::Missing("R2_SECRET_ACCESS_KEY")),
            (None, Some(_)) => return Err(ConfigError::Missing("R2_ACCESS_KEY_ID")),
            (Some(access_key_id), Some(secret_access_key)) => {
                let account_id = required("R2_ACCOUNT_ID")?;
                if account_id.len() != 32 || !account_id.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return Err(ConfigError::Invalid {
                        name: "R2_ACCOUNT_ID",
                        reason: "must be the 32-character Cloudflare account id".into(),
                    });
                }
                let bucket = required("R2_BUCKET")?;
                let valid_name = (3..=63).contains(&bucket.len())
                    && bucket
                        .bytes()
                        .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'-'));
                if !valid_name {
                    return Err(ConfigError::Invalid {
                        name: "R2_BUCKET",
                        reason: "must be a bucket name (a-z, 0-9, -)".into(),
                    });
                }
                Some(R2Config {
                    account_id,
                    access_key_id,
                    secret_access_key,
                    bucket,
                })
            }
        };

        let admin_emails: Vec<String> = read("ADMIN_EMAILS")
            .unwrap_or_default()
            .split(',')
            .map(|e| e.trim().to_lowercase())
            .filter(|e| !e.is_empty())
            .collect();
        if let Some(bad) = admin_emails
            .iter()
            .find(|e| portfolio_domain::Email::parse(e).is_err())
        {
            return Err(ConfigError::Invalid {
                name: "ADMIN_EMAILS",
                reason: format!("'{bad}' is not an e-mail address"),
            });
        }

        let redis_url = read("REDIS_URL");
        if let Some(url) = &redis_url {
            if !(url.starts_with("redis://") || url.starts_with("rediss://")) {
                return Err(ConfigError::Invalid {
                    name: "REDIS_URL",
                    reason: "must start with redis:// or rediss://".into(),
                });
            }
        }

        let redis_timeout_ms: u64 = parse_or(read("REDIS_TIMEOUT_MS"), "REDIS_TIMEOUT_MS", 100)?;
        if !(5..=2000).contains(&redis_timeout_ms) {
            return Err(ConfigError::Invalid {
                name: "REDIS_TIMEOUT_MS",
                reason: "must be between 5 and 2000".into(),
            });
        }

        let amqp_url = read("AMQP_URL");
        if let Some(url) = &amqp_url {
            if !(url.starts_with("amqp://") || url.starts_with("amqps://")) {
                return Err(ConfigError::Invalid {
                    name: "AMQP_URL",
                    reason: "must start with amqp:// or amqps://".into(),
                });
            }
        }

        Ok(Self {
            amqp_url,
            redis_url,
            redis_timeout: Duration::from_millis(redis_timeout_ms),
            public_base_url,
            google,
            r2,
            admin_emails,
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

/// Name of the variable holding the client file downloaded from Google Cloud Console.
pub const GOOGLE_CLIENT_JSON: &str = "web";

/// `client_id` and `client_secret` from Google's client file, with or without its
/// `{"web": {...}}` wrapper. Errors never include the secret.
fn google_client_json(raw: &str) -> Result<(String, String), ConfigError> {
    let invalid = |reason: &str| ConfigError::Invalid {
        name: GOOGLE_CLIENT_JSON,
        reason: reason.to_owned(),
    };
    let value: serde_json::Value = serde_json::from_str(raw)
        .map_err(|_| invalid("not valid JSON (expected Google's OAuth client file)"))?;
    let client = value.get("web").unwrap_or(&value);
    let field = |name: &str| {
        client
            .get(name)
            .and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned)
    };
    match (field("client_id"), field("client_secret")) {
        (Some(id), Some(secret)) => Ok((id, secret)),
        _ => Err(invalid("missing client_id or client_secret")),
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
    fn redis_is_optional_validated_and_redacted() {
        let base = [
            ("MARIADB_URL", "mariadb://u:p@h/db"),
            ("JWT_SECRET", SECRET),
            ("PUBLIC_BASE_URL", "https://staging.wannasingh.dev"),
        ];
        let cfg = Config::from_lookup(lookup(&base)).expect("valid");
        assert!(cfg.redis_url.is_none());
        assert_eq!(cfg.cache_prefix(), "portfolio:staging.wannasingh.dev:");

        let mut with = base.to_vec();
        with.push(("REDIS_URL", "redis://redis:6379"));
        let cfg = Config::from_lookup(lookup(&with)).expect("valid");
        assert_eq!(cfg.redis_url.as_deref(), Some("redis://redis:6379"));
        assert!(!format!("{cfg:?}").contains("redis:6379"));

        let mut amqp = base.to_vec();
        amqp.push(("AMQP_URL", "amqp://portfolio:secret-pass@rabbitmq:5672/%2f"));
        let cfg = Config::from_lookup(lookup(&amqp)).expect("valid");
        assert!(cfg.amqp_url.is_some());
        assert!(!format!("{cfg:?}").contains("secret-pass"));
        let mut bad_amqp = base.to_vec();
        bad_amqp.push(("AMQP_URL", "redis://x"));
        assert!(matches!(
            Config::from_lookup(lookup(&bad_amqp)),
            Err(ConfigError::Invalid {
                name: "AMQP_URL",
                ..
            })
        ));

        let mut bad = base.to_vec();
        bad.push(("REDIS_URL", "http://redis:6379"));
        assert!(matches!(
            Config::from_lookup(lookup(&bad)),
            Err(ConfigError::Invalid {
                name: "REDIS_URL",
                ..
            })
        ));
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
    fn r2_is_optional_but_complete_when_set() {
        let base = [
            ("MARIADB_URL", "mariadb://u:p@h/db"),
            ("JWT_SECRET", SECRET),
        ];
        let with = |extra: &[(&'static str, &'static str)]| {
            let mut all = base.to_vec();
            all.extend_from_slice(extra);
            Config::from_lookup(lookup(&all))
        };
        let account = ("R2_ACCOUNT_ID", "06e65453c3099ed8958274a7dab05042");
        let keys = [
            ("R2_ACCESS_KEY_ID", "id"),
            ("R2_SECRET_ACCESS_KEY", "s3cret"),
        ];

        assert!(with(&[account, ("R2_BUCKET", "wannasingh-dev")])
            .expect("ok")
            .r2
            .is_none());
        assert!(matches!(
            with(&[keys[0]]),
            Err(ConfigError::Missing("R2_SECRET_ACCESS_KEY"))
        ));
        assert!(matches!(
            with(&keys),
            Err(ConfigError::Missing("R2_ACCOUNT_ID"))
        ));
        assert!(matches!(
            with(&[keys[0], keys[1], account, ("R2_BUCKET", "Bad_Name")]),
            Err(ConfigError::Invalid {
                name: "R2_BUCKET",
                ..
            })
        ));
        let cfg = with(&[keys[0], keys[1], account, ("R2_BUCKET", "wannasingh-dev")]).expect("ok");
        assert_eq!(
            cfg.r2.as_ref().map(|r| r.bucket.as_str()),
            Some("wannasingh-dev")
        );
        assert!(!format!("{cfg:?}").contains("s3cret"));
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
    fn google_client_file_from_infisical() {
        let base = [
            ("MARIADB_URL", "mariadb://u:p@h/db"),
            ("JWT_SECRET", SECRET),
        ];
        for json in [
            r#"{"client_id":"abc.apps.googleusercontent.com","project_id":"wannasingh","client_secret":"GOCSPX-x"}"#, // fake fixture, trufflehog:ignore
            r#"{"web":{"client_id":"abc.apps.googleusercontent.com","client_secret":"GOCSPX-x"}}"#, // fake fixture, trufflehog:ignore
        ] {
            let mut vars = base.to_vec();
            vars.push(("web", json));
            let google = Config::from_lookup(lookup(&vars))
                .expect("valid")
                .google
                .expect("google");
            assert_eq!(google.client_id, "abc.apps.googleusercontent.com");
            assert_eq!(google.client_secret, "GOCSPX-x");
        }

        let mut broken = base.to_vec();
        broken.push(("web", r#"{"client_id":"abc","client_secret":"GOCSPX-leak"#));
        let err = Config::from_lookup(lookup(&broken))
            .expect_err("invalid")
            .to_string();
        assert!(!err.contains("GOCSPX"), "{err}");

        let mut missing = base.to_vec();
        missing.push(("web", r#"{"client_id":"abc"}"#));
        assert!(Config::from_lookup(lookup(&missing)).is_err());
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
