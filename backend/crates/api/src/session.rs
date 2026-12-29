//! Cookies.
//! - `wsh_session`: the session token. HttpOnly, SameSite=Lax, Secure by default, path `/`.
//! - `wsh_oauth`: state + PKCE verifier + return path of one OAuth attempt. Signed,
//!   HttpOnly, 10 minutes, scoped to the Google routes.

use axum::http::HeaderMap;
use axum_extra::extract::cookie::{Cookie, CookieJar, Key, SameSite, SignedCookieJar};
use chrono::{DateTime, Utc};
use sha2::{Digest, Sha512};

pub const SESSION_COOKIE: &str = "wsh_session";
pub const OAUTH_COOKIE: &str = "wsh_oauth";
const OAUTH_COOKIE_PATH: &str = "/api/v1/auth/google";
const OAUTH_TTL_SECONDS: i64 = 600;

#[derive(Clone)]
pub struct CookieSettings {
    pub secure: bool,
    key: Key,
}

/// One OAuth attempt, as kept between `/start` and `/callback`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PendingOAuth {
    pub state: String,
    pub pkce_verifier: String,
    pub next: String,
}

impl CookieSettings {
    /// `secret` is the JWT secret; the cookie key is derived from it with its own label.
    pub fn new(secure: bool, secret: &str) -> Self {
        let mut hasher = Sha512::new();
        hasher.update(b"wannasingh/oauth-cookie/v1\0");
        hasher.update(secret.as_bytes());
        Self {
            secure,
            key: Key::from(hasher.finalize().as_slice()),
        }
    }

    pub fn set(&self, jar: CookieJar, token: String, expires_at: DateTime<Utc>) -> CookieJar {
        let max_age = (expires_at - Utc::now()).num_seconds().max(0);
        let cookie = Cookie::build((SESSION_COOKIE, token))
            .http_only(true)
            .secure(self.secure)
            .same_site(SameSite::Lax)
            .path("/")
            .max_age(time::Duration::seconds(max_age))
            .build();
        jar.add(cookie)
    }

    pub fn clear(&self, jar: CookieJar) -> CookieJar {
        jar.remove(Cookie::build(SESSION_COOKIE).path("/").build())
    }

    pub fn oauth_jar(&self, headers: &HeaderMap) -> SignedCookieJar {
        SignedCookieJar::from_headers(headers, self.key.clone())
    }

    pub fn set_oauth(&self, jar: SignedCookieJar, pending: &PendingOAuth) -> SignedCookieJar {
        let value = format!(
            "{}|{}|{}",
            pending.state, pending.pkce_verifier, pending.next
        );
        let cookie = Cookie::build((OAUTH_COOKIE, value))
            .http_only(true)
            .secure(self.secure)
            // Lax: the cookie must come back on Google's top-level GET redirect to the callback.
            .same_site(SameSite::Lax)
            .path(OAUTH_COOKIE_PATH)
            .max_age(time::Duration::seconds(OAUTH_TTL_SECONDS))
            .build();
        jar.add(cookie)
    }

    /// The pending attempt (signature checked), and the jar with the cookie removed.
    pub fn take_oauth(&self, jar: SignedCookieJar) -> (SignedCookieJar, Option<PendingOAuth>) {
        let pending = jar.get(OAUTH_COOKIE).and_then(|cookie| {
            let mut parts = cookie.value().splitn(3, '|');
            Some(PendingOAuth {
                state: parts.next()?.to_owned(),
                pkce_verifier: parts.next()?.to_owned(),
                next: parts.next()?.to_owned(),
            })
        });
        let jar = jar.remove(Cookie::build(OAUTH_COOKIE).path(OAUTH_COOKIE_PATH).build());
        (jar, pending)
    }
}

pub fn token(jar: &CookieJar) -> Option<&str> {
    jar.get(SESSION_COOKIE)
        .map(Cookie::value)
        .filter(|v| !v.is_empty())
}

/// Only same-site paths may be a post-login destination (no `//host`, no `/\host`, no schemes).
pub fn safe_next(next: Option<&str>, fallback: &str) -> String {
    match next {
        Some(path)
            if path.starts_with('/')
                && !path.starts_with("//")
                && !path.starts_with("/\\")
                && path.len() <= 300
                && !path.chars().any(char::is_control) =>
        {
            path.to_owned()
        }
        _ => fallback.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use axum::http::header::{COOKIE, SET_COOKIE};
    use axum::response::IntoResponse;

    use super::*;

    const SECRET: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn only_local_paths_are_allowed_after_login() {
        assert_eq!(safe_next(Some("/blog/3?x=1"), "/account"), "/blog/3?x=1");
        for bad in [
            "https://evil.example",
            "//evil.example",
            "/\\evil.example",
            "account",
            "/a\nb",
        ] {
            assert_eq!(safe_next(Some(bad), "/account"), "/account", "{bad}");
        }
        assert_eq!(safe_next(None, "/account"), "/account");
    }

    /// The `name=value` pair the browser would send back.
    fn issued_pair(settings: &CookieSettings, pending: &PendingOAuth) -> (String, String) {
        let jar = settings.set_oauth(settings.oauth_jar(&HeaderMap::new()), pending);
        let response = (jar, ()).into_response();
        let set_cookie = response.headers()[SET_COOKIE]
            .to_str()
            .expect("ascii")
            .to_owned();
        let pair = set_cookie.split(';').next().expect("pair").to_owned();
        (set_cookie, pair)
    }

    fn read(settings: &CookieSettings, pair: &str) -> Option<PendingOAuth> {
        let mut headers = HeaderMap::new();
        headers.insert(COOKIE, pair.parse().expect("header"));
        settings.take_oauth(settings.oauth_jar(&headers)).1
    }

    #[test]
    fn oauth_cookie_round_trips_and_rejects_tampering() {
        let settings = CookieSettings::new(true, SECRET);
        let pending = PendingOAuth {
            state: "state123".into(),
            pkce_verifier: "verifier456".into(),
            next: "/blog|odd".into(),
        };
        let (set_cookie, pair) = issued_pair(&settings, &pending);
        assert!(set_cookie.contains("HttpOnly") && set_cookie.contains("Secure"));
        assert!(set_cookie.contains("Path=/api/v1/auth/google"));
        assert_eq!(read(&settings, &pair), Some(pending));

        // Another key, or one changed character: rejected.
        assert_eq!(
            read(
                &CookieSettings::new(true, "another-secret-another-secret-123"),
                &pair
            ),
            None
        );
        let mut tampered = pair.clone().into_bytes();
        let last = tampered.len() - 1;
        tampered[last] = if tampered[last] == b'A' { b'B' } else { b'A' };
        assert_eq!(
            read(&settings, &String::from_utf8(tampered).expect("utf8")),
            None
        );
    }
}
