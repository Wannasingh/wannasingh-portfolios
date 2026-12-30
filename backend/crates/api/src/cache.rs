//! PF-10: response cache for public reads, in front of the routes.
//!
//! * Cached: `GET` of the public blog and profile routes, for readers without a session
//!   cookie (signed-in answers carry the viewer's own likes and drafts). Only `200` JSON
//!   answers that set no cookie are stored.
//! * Fresh for [`FRESH`]: served straight from the cache (`x-cache: hit`).
//! * Any successful write under the blog, admin blog or own profile routes bumps one
//!   generation counter, which makes every earlier entry unreachable at once (no key scans),
//!   so readers see a change on their next request. Counting a page view is not a change.
//! * The last good copy of each URL is also kept for [`STALE`] under a generation-free key:
//!   when the handler fails (5xx, or a timeout) it is served instead (`x-cache: stale`),
//!   so the blog keeps reading while the database is down.
//! * When the cache store is unreachable every request takes the normal path.

use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::body::{to_bytes, Body};
use axum::extract::{Request, State};
use axum::http::{header, HeaderName, HeaderValue, Method, StatusCode};
use axum::middleware::Next;
use axum::response::Response;
use portfolio_application::cache::ResponseCache;

/// How long a stored answer is served without asking the database.
pub const FRESH: Duration = Duration::from_secs(15);
/// How long the last good copy is kept for outages.
pub const STALE: Duration = Duration::from_secs(24 * 60 * 60);
/// Generation entries outlive freshness only to be read as stale within the same generation.
const ENTRY_TTL: Duration = Duration::from_secs(60 * 60);
/// Larger answers are passed through uncached.
const MAX_BODY: usize = 1024 * 1024;

pub const X_CACHE: HeaderName = HeaderName::from_static("x-cache");
const SESSION_COOKIE: &str = "wsh_session=";
const PREFIX: &str = "/api/v1/";

/// What the cache layer needs; `None` in `AppState` turns it off.
#[derive(Clone)]
pub struct CacheLayer {
    pub store: Arc<dyn ResponseCache>,
    pub fresh: Duration,
}

impl CacheLayer {
    pub fn new(store: Arc<dyn ResponseCache>) -> Self {
        Self {
            store,
            fresh: FRESH,
        }
    }
}

/// Public read routes whose anonymous answers are the same for everyone.
fn cacheable(path: &str) -> bool {
    let Some(rest) = path.strip_prefix(PREFIX) else {
        return false;
    };
    let parts: Vec<&str> = rest.split('/').collect();
    if parts.iter().any(|p| p.is_empty()) {
        return false;
    }
    matches!(
        parts.as_slice(),
        ["blog", "categories" | "featured" | "series" | "posts"]
            | ["blog", "posts", _]
            | ["blog", "posts", _, "comments"]
            | ["users", _]
            | ["users", _, "reposts"]
    )
}

/// Writes that change what public reads answer.
fn invalidates(method: &Method, path: &str) -> bool {
    if matches!(*method, Method::GET | Method::HEAD | Method::OPTIONS) {
        return false;
    }
    let Some(rest) = path.strip_prefix(PREFIX) else {
        return false;
    };
    if rest.starts_with("blog/posts/") && rest.ends_with("/view") {
        return false;
    }
    rest.starts_with("blog/") || rest.starts_with("admin/blog/") || rest == "me/profile"
}

fn signed_in(request: &Request) -> bool {
    request
        .headers()
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .any(|v| {
            v.split(';')
                .any(|c| c.trim_start().starts_with(SESSION_COOKIE))
        })
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

/// A stored answer: `v1\n<stored_ms>\n<content type>\n<body>`.
struct Entry {
    stored_ms: u64,
    content_type: String,
    body: Vec<u8>,
}

impl Entry {
    fn encode(&self) -> Vec<u8> {
        let mut out = format!("v1\n{}\n{}\n", self.stored_ms, self.content_type).into_bytes();
        out.extend_from_slice(&self.body);
        out
    }

    fn decode(bytes: &[u8]) -> Option<Self> {
        let mut parts = bytes.splitn(4, |b| *b == b'\n');
        if parts.next()? != b"v1" {
            return None;
        }
        let stored_ms = std::str::from_utf8(parts.next()?).ok()?.parse().ok()?;
        let content_type = std::str::from_utf8(parts.next()?).ok()?.to_owned();
        let body = parts.next()?.to_vec();
        Some(Self {
            stored_ms,
            content_type,
            body,
        })
    }

    fn is_fresh(&self, fresh: Duration, now: u64) -> bool {
        let age = now.saturating_sub(self.stored_ms);
        u128::from(age) < fresh.as_millis()
    }

    fn response(self, how: &'static str) -> Response {
        let mut response = Response::new(Body::from(self.body));
        let headers = response.headers_mut();
        if let Ok(ct) = HeaderValue::from_str(&self.content_type) {
            headers.insert(header::CONTENT_TYPE, ct);
        }
        headers.insert(X_CACHE, HeaderValue::from_static(how));
        response
    }
}

fn mark(mut response: Response, how: &'static str) -> Response {
    response
        .headers_mut()
        .insert(X_CACHE, HeaderValue::from_static(how));
    response
}

/// The middleware (`axum::middleware::from_fn_with_state`).
pub async fn layer(
    State(cache): State<Option<CacheLayer>>,
    request: Request,
    next: Next,
) -> Response {
    let Some(cache) = cache else {
        return next.run(request).await;
    };
    let path = request.uri().path().to_owned();

    if invalidates(request.method(), &path) {
        let response = next.run(request).await;
        if response.status().is_success() {
            cache.store.bump_generation().await;
        }
        return response;
    }

    if request.method() != Method::GET || !cacheable(&path) || signed_in(&request) {
        return next.run(request).await;
    }
    let Some(generation) = cache.store.generation().await else {
        return mark(next.run(request).await, "bypass");
    };
    let url = request
        .uri()
        .path_and_query()
        .map_or(path.clone(), |pq| pq.as_str().to_owned());
    let key = format!("resp:{generation}:{url}");
    let last_key = format!("last:{url}");

    let mut stale: Option<Entry> = None;
    if let Some(entry) = cache.store.get(&key).await.and_then(|b| Entry::decode(&b)) {
        if entry.is_fresh(cache.fresh, now_ms()) {
            return entry.response("hit");
        }
        stale = Some(entry);
    }

    let response = next.run(request).await;
    let status = response.status();

    if status == StatusCode::OK {
        let content_type = response
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_owned();
        let storable = content_type.starts_with("application/json")
            && !response.headers().contains_key(header::SET_COOKIE);
        if !storable {
            return mark(response, "miss");
        }
        let (parts, body) = response.into_parts();
        let Ok(bytes) = to_bytes(body, MAX_BODY).await else {
            // Too large to buffer; the body is gone, so answer as the handler would have failed.
            return mark(
                Response::builder()
                    .status(StatusCode::INTERNAL_SERVER_ERROR)
                    .body(Body::empty())
                    .unwrap_or_default(),
                "miss",
            );
        };
        let entry = Entry {
            stored_ms: now_ms(),
            content_type,
            body: bytes.to_vec(),
        };
        let encoded = entry.encode();
        cache.store.put(&key, &encoded, ENTRY_TTL).await;
        cache.store.put(&last_key, &encoded, STALE).await;
        let mut response = Response::from_parts(parts, Body::from(bytes));
        response
            .headers_mut()
            .insert(X_CACHE, HeaderValue::from_static("miss"));
        return response;
    }

    if status.is_server_error() || status == StatusCode::REQUEST_TIMEOUT {
        let fallback = match stale {
            Some(entry) => Some(entry),
            None => cache
                .store
                .get(&last_key)
                .await
                .and_then(|b| Entry::decode(&b)),
        };
        if let Some(entry) = fallback {
            tracing::warn!(%status, url = %url, "serving the last good copy");
            return entry.response("stale");
        }
    }
    mark(response, "miss")
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicU16, AtomicUsize, Ordering};

    use axum::routing::{get, post};
    use axum::Router;
    use portfolio_application::cache::MemoryCache;
    use tower::ServiceExt;

    use super::*;

    /// A tiny app: `/api/v1/blog/posts` answers with a counter (or the status in `FAIL`).
    struct App {
        router: Router,
        calls: Arc<AtomicUsize>,
        fail: Arc<AtomicU16>,
        store: Arc<MemoryCache>,
    }

    fn app(fresh: Duration) -> App {
        let calls = Arc::new(AtomicUsize::new(0));
        let fail = Arc::new(AtomicU16::new(0));
        let store = Arc::new(MemoryCache::new());
        let (c, f) = (calls.clone(), fail.clone());
        let read = move || {
            let (c, f) = (c.clone(), f.clone());
            async move {
                let n = c.fetch_add(1, Ordering::SeqCst) + 1;
                match f.load(Ordering::SeqCst) {
                    0 => (
                        StatusCode::OK,
                        [(header::CONTENT_TYPE, "application/json")],
                        format!("{{\"n\":{n}}}"),
                    ),
                    code => (
                        StatusCode::from_u16(code).unwrap(),
                        [(header::CONTENT_TYPE, "application/json")],
                        "{}".to_owned(),
                    ),
                }
            }
        };
        let router = Router::new()
            .route("/api/v1/blog/posts", get(read.clone()))
            .route("/api/v1/blog/posts/{slug}/like", post(|| async { "ok" }))
            .route("/api/v1/blog/posts/{slug}/view", post(|| async { "ok" }))
            .route("/api/v1/me/unread", get(read))
            .layer(axum::middleware::from_fn_with_state(
                Some(CacheLayer {
                    store: store.clone(),
                    fresh,
                }),
                layer,
            ));
        App {
            router,
            calls,
            fail,
            store,
        }
    }

    async fn call(
        app: &App,
        method: Method,
        uri: &str,
        cookie: Option<&str>,
    ) -> (StatusCode, String, String) {
        let mut req = Request::builder().method(method).uri(uri);
        if let Some(c) = cookie {
            req = req.header(header::COOKIE, c);
        }
        let res = app
            .router
            .clone()
            .oneshot(req.body(Body::empty()).unwrap())
            .await
            .unwrap();
        let status = res.status();
        let how = res
            .headers()
            .get(X_CACHE)
            .map(|v| v.to_str().unwrap().to_owned())
            .unwrap_or_default();
        let body =
            String::from_utf8(to_bytes(res.into_body(), 1 << 20).await.unwrap().to_vec()).unwrap();
        (status, how, body)
    }

    #[tokio::test]
    async fn serves_repeat_reads_from_the_cache() {
        let a = app(FRESH);
        assert_eq!(
            call(&a, Method::GET, "/api/v1/blog/posts?limit=8", None)
                .await
                .1,
            "miss"
        );
        let (status, how, body) = call(&a, Method::GET, "/api/v1/blog/posts?limit=8", None).await;
        assert_eq!(
            (status, how.as_str(), body.as_str()),
            (StatusCode::OK, "hit", "{\"n\":1}")
        );
        assert_eq!(a.calls.load(Ordering::SeqCst), 1);
        // A different query is a different answer.
        assert_eq!(
            call(&a, Method::GET, "/api/v1/blog/posts?limit=9", None)
                .await
                .1,
            "miss"
        );
        assert_eq!(a.calls.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn signed_in_readers_and_private_routes_bypass_it() {
        let a = app(FRESH);
        for _ in 0..2 {
            call(
                &a,
                Method::GET,
                "/api/v1/blog/posts",
                Some("theme=dark; wsh_session=abc"),
            )
            .await;
            call(&a, Method::GET, "/api/v1/me/unread", None).await;
        }
        assert_eq!(a.calls.load(Ordering::SeqCst), 4);
        assert!(a.store.is_empty());
    }

    #[tokio::test]
    async fn a_write_makes_the_next_read_fresh_but_a_view_does_not() {
        let a = app(FRESH);
        call(&a, Method::GET, "/api/v1/blog/posts", None).await;
        call(&a, Method::POST, "/api/v1/blog/posts/x/view", None).await;
        assert_eq!(
            call(&a, Method::GET, "/api/v1/blog/posts", None).await.1,
            "hit"
        );
        call(&a, Method::POST, "/api/v1/blog/posts/x/like", None).await;
        let (_, how, body) = call(&a, Method::GET, "/api/v1/blog/posts", None).await;
        assert_eq!((how.as_str(), body.as_str()), ("miss", "{\"n\":2}"));
    }

    #[tokio::test]
    async fn expired_entries_are_refreshed() {
        let a = app(Duration::ZERO);
        call(&a, Method::GET, "/api/v1/blog/posts", None).await;
        assert_eq!(
            call(&a, Method::GET, "/api/v1/blog/posts", None).await.1,
            "miss"
        );
        assert_eq!(a.calls.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn a_failing_database_gets_the_last_good_copy() {
        let a = app(Duration::ZERO);
        call(&a, Method::GET, "/api/v1/blog/posts", None).await;
        a.fail.store(503, Ordering::SeqCst);
        let (status, how, body) = call(&a, Method::GET, "/api/v1/blog/posts", None).await;
        assert_eq!(
            (status, how.as_str(), body.as_str()),
            (StatusCode::OK, "stale", "{\"n\":1}")
        );
        // Even after a write moved the generation on.
        a.store.bump_generation().await;
        assert_eq!(
            call(&a, Method::GET, "/api/v1/blog/posts", None).await.1,
            "stale"
        );
        // A client error is not an outage: it is answered as is.
        a.fail.store(404, Ordering::SeqCst);
        assert_eq!(
            call(&a, Method::GET, "/api/v1/blog/posts", None).await.0,
            StatusCode::NOT_FOUND
        );
    }

    #[tokio::test]
    async fn an_unreachable_cache_changes_nothing() {
        let a = app(FRESH);
        a.store.set_down(true);
        for _ in 0..2 {
            let (status, how, _) = call(&a, Method::GET, "/api/v1/blog/posts", None).await;
            assert_eq!((status, how.as_str()), (StatusCode::OK, "bypass"));
        }
        assert_eq!(a.calls.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn route_rules() {
        for p in [
            "/api/v1/blog/categories",
            "/api/v1/blog/featured",
            "/api/v1/blog/series",
            "/api/v1/blog/posts",
            "/api/v1/blog/posts/a-1",
            "/api/v1/blog/posts/a-1/comments",
            "/api/v1/users/ann",
            "/api/v1/users/ann/reposts",
        ] {
            assert!(cacheable(p), "{p}");
        }
        for p in [
            "/api/v1/blog/posts/a-1/like",
            "/api/v1/blog/posts//comments",
            "/api/v1/admin/blog/posts",
            "/api/v1/me/unread",
            "/api/v1/media/blog/x.png",
            "/blog/posts",
        ] {
            assert!(!cacheable(p), "{p}");
        }
        assert!(invalidates(&Method::POST, "/api/v1/blog/posts/a/comments"));
        assert!(invalidates(&Method::PUT, "/api/v1/admin/blog/featured"));
        assert!(invalidates(&Method::PUT, "/api/v1/me/profile"));
        assert!(!invalidates(&Method::POST, "/api/v1/blog/posts/a/view"));
        assert!(!invalidates(&Method::GET, "/api/v1/blog/posts"));
        assert!(!invalidates(
            &Method::POST,
            "/api/v1/messages/conversations"
        ));
    }

    #[test]
    fn entries_round_trip() {
        let e = Entry {
            stored_ms: 42,
            content_type: "application/json".into(),
            body: b"{\"a\":\"x\ny\"}".to_vec(),
        };
        let d = Entry::decode(&e.encode()).unwrap();
        assert_eq!(
            (d.stored_ms, d.content_type.as_str(), d.body),
            (42, "application/json", e.body)
        );
        assert!(Entry::decode(b"v2\n1\nx\n").is_none());
    }
}
