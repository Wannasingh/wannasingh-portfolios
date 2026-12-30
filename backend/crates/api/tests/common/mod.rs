//! Shared harness for the HTTP tests: the real router wired like `main.rs`, driven in memory
//! (no socket), with a small cookie jar per client.

#![allow(dead_code, clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::http::{header, HeaderMap, Method, Request, StatusCode};
use axum::Router;
use http_body_util::BodyExt;
use portfolio_api::session::CookieSettings;
use portfolio_api::throttle::LoginThrottle;
use portfolio_api::{router, AppState};
use portfolio_application::auth::AuthService;
use portfolio_application::blog::{BlogRepository, BlogService};
use portfolio_application::media::MediaService;
use portfolio_application::messages::MessageService;
use portfolio_application::moderation::ModerationService;
use portfolio_application::notifications::NotificationService;
use portfolio_application::ports::SystemClock;
use portfolio_infrastructure::{
    Argon2Hasher, Database, JwtTokens, MariaDbBlogRepository, MariaDbMessagingRepository,
    MariaDbModerationRepository, MariaDbUserRepository,
};
use serde_json::Value;
use tower::ServiceExt;

/// Test-only signing secret (≥ 32 chars). Never a real one.
pub const TEST_SECRET: &str = "test-only-secret-0123456789abcdef-not-for-prod";

pub fn app(db: Database, cookie_secure: bool, admin_emails: &[&str]) -> Router {
    let auth = AuthService::new(
        Arc::new(MariaDbUserRepository::new(db.clone())),
        Arc::new(Argon2Hasher::new().expect("argon2")),
        Arc::new(JwtTokens::new(TEST_SECRET, Duration::from_secs(3600))),
        Arc::new(SystemClock),
    )
    .with_admin_emails(admin_emails.iter().map(|e| (*e).to_owned()));
    let blog_repo: Arc<dyn BlogRepository> = Arc::new(MariaDbBlogRepository::new(db.clone()));
    let messaging = Arc::new(MariaDbMessagingRepository::new(db.clone()));
    router(AppState {
        auth,
        media: MediaService::new(None, Arc::new(SystemClock)),
        blog: BlogService::new(blog_repo.clone()),
        moderation: ModerationService::new(
            Arc::new(MariaDbModerationRepository::new(db.clone())),
            blog_repo.clone(),
        ),
        messages: MessageService::new(messaging.clone(), blog_repo),
        notifications: NotificationService::new(messaging),
        health: Arc::new(db),
        cookies: CookieSettings::new(cookie_secure, TEST_SECRET),
        login_throttle: LoginThrottle::default(),
        cache: None,
    })
}

/// An app whose database refuses every connection: for contract tests that must not need one.
pub fn app_without_database() -> Router {
    let db = Database::connect_lazy("mysql://nobody:nothing@127.0.0.1:9/none", None, 1)
        .expect("lazy pool");
    app(db, true, &[])
}

pub struct Reply {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub body: Value,
}

/// One browser: keeps the cookies the API sets.
pub struct Client {
    app: Router,
    cookies: BTreeMap<String, String>,
}

impl Client {
    pub fn new(app: &Router) -> Self {
        Self {
            app: app.clone(),
            cookies: BTreeMap::new(),
        }
    }

    pub async fn send(&mut self, method: Method, path: &str, body: Option<Value>) -> Reply {
        let mut req = Request::builder()
            .method(method)
            .uri(format!("/api/v1{path}"));
        if !self.cookies.is_empty() {
            let jar = self
                .cookies
                .iter()
                .map(|(k, v)| format!("{k}={v}"))
                .collect::<Vec<_>>()
                .join("; ");
            req = req.header(header::COOKIE, jar);
        }
        let req = match body {
            Some(json) => req
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(json.to_string())),
            None => req.body(Body::empty()),
        }
        .unwrap();
        let res = self.app.clone().oneshot(req).await.unwrap();
        let status = res.status();
        let headers = res.headers().clone();
        for set in headers.get_all(header::SET_COOKIE) {
            let pair = set.to_str().unwrap().split(';').next().unwrap();
            let (name, value) = pair.split_once('=').unwrap();
            if value.is_empty() {
                self.cookies.remove(name);
            } else {
                self.cookies.insert(name.to_owned(), value.to_owned());
            }
        }
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        let body = if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes)
                .unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&bytes).into_owned()))
        };
        Reply {
            status,
            headers,
            body,
        }
    }

    pub async fn get(&mut self, path: &str) -> Reply {
        self.send(Method::GET, path, None).await
    }
    pub async fn post(&mut self, path: &str, body: Value) -> Reply {
        self.send(Method::POST, path, Some(body)).await
    }
    pub async fn put(&mut self, path: &str, body: Value) -> Reply {
        self.send(Method::PUT, path, Some(body)).await
    }
    pub async fn delete(&mut self, path: &str) -> Reply {
        self.send(Method::DELETE, path, None).await
    }

    pub fn has_cookie(&self, name: &str) -> bool {
        self.cookies.contains_key(name)
    }
}
