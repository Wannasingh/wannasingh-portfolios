//! HTTP contract and security tests that need no database: error shapes (insta snapshots),
//! security headers, authentication refusals, forged tokens and hostile input.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use axum::http::{header, Method, StatusCode};
use common::{app_without_database, Client};
use rstest::rstest;
use serde_json::json;

#[tokio::test]
async fn health_reports_a_missing_database_as_503() {
    let mut c = Client::new(&app_without_database());
    let r = c.get("/health").await;
    assert_eq!(r.status, StatusCode::SERVICE_UNAVAILABLE);
    insta::assert_json_snapshot!("health_down", r.body, {".version" => "[version]"});
}

#[tokio::test]
async fn api_responses_carry_the_security_headers() {
    let mut c = Client::new(&app_without_database());
    let r = c.get("/health").await;
    let picked: Vec<(String, String)> = [
        "cache-control",
        "x-content-type-options",
        "x-frame-options",
        "referrer-policy",
        "content-type",
    ]
    .into_iter()
    .map(|h| {
        (
            h.to_owned(),
            r.headers
                .get(h)
                .map(|v| v.to_str().unwrap().to_owned())
                .unwrap_or_else(|| "<missing>".into()),
        )
    })
    .collect();
    insta::assert_json_snapshot!("security_headers", picked);
}

#[tokio::test]
async fn invalid_registrations_list_every_field() {
    let mut c = Client::new(&app_without_database());
    let r = c
        .post(
            "/auth/register",
            json!({"name": "", "username": "a b", "email": "not-an-email", "password": "short"}),
        )
        .await;
    assert_eq!(r.status, StatusCode::UNPROCESSABLE_ENTITY);
    insta::assert_json_snapshot!("register_422", r.body);
}

#[tokio::test]
async fn malformed_json_gets_the_standard_error_shape() {
    let app = app_without_database();
    let mut c = Client::new(&app);
    let r = c
        .send(Method::POST, "/auth/login", Some(json!("not an object")))
        .await;
    assert!(r.status.is_client_error(), "{}", r.status);
    assert!(r.body["error"]["code"].is_string(), "{}", r.body);
    assert!(r.body["error"]["message"].is_string(), "{}", r.body);
}

/// Every signed-in or admin route refuses a caller with no session, before any database work.
#[rstest]
#[case(Method::GET, "/auth/me")]
#[case(Method::PUT, "/auth/password")]
#[case(Method::PUT, "/me/profile")]
#[case(Method::POST, "/blog/posts/some-post-1a2b3c4d/like")]
#[case(Method::POST, "/blog/posts/some-post-1a2b3c4d/comments")]
#[case(Method::POST, "/blog/posts/some-post-1a2b3c4d/repost")]
#[case(Method::POST, "/blog/posts/some-post-1a2b3c4d/report")]
#[case(Method::POST, "/blog/comments/1/report")]
#[case(Method::PUT, "/blog/comments/1")]
#[case(Method::DELETE, "/blog/comments/1")]
#[case(Method::GET, "/admin/blog/posts")]
#[case(Method::POST, "/admin/blog/posts")]
#[case(Method::PUT, "/admin/blog/posts/1")]
#[case(Method::DELETE, "/admin/blog/posts/1")]
#[case(Method::POST, "/admin/blog/categories")]
#[case(Method::PUT, "/admin/blog/featured")]
#[case(Method::GET, "/admin/blog/reports")]
#[case(Method::PUT, "/admin/blog/reports/1")]
#[case(Method::POST, "/admin/blog/series")]
#[case(Method::GET, "/me/unread")]
#[case(Method::GET, "/notifications")]
#[case(Method::POST, "/notifications/read")]
#[case(Method::GET, "/messages/conversations")]
#[case(Method::POST, "/messages/conversations")]
#[case(Method::GET, "/messages/conversations/1")]
#[case(Method::GET, "/messages/conversations/1/messages")]
#[case(Method::POST, "/messages/conversations/1/messages")]
#[case(Method::POST, "/messages/conversations/1/read")]
#[case(Method::PUT, "/messages/conversations/1/block")]
#[tokio::test]
async fn protected_routes_need_a_session(#[case] method: Method, #[case] path: &str) {
    let mut c = Client::new(&app_without_database());
    let body = (method != Method::GET && method != Method::DELETE).then(|| json!({}));
    let r = c.send(method, path, body).await;
    assert_eq!(r.status, StatusCode::UNAUTHORIZED, "{path}: {}", r.body);
    assert_eq!(r.body["error"]["code"], "unauthenticated", "{path}");
}

fn b64(s: &str) -> String {
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let bytes = s.as_bytes();
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let n = chunk
            .iter()
            .enumerate()
            .fold(0u32, |n, (i, b)| n | (u32::from(*b) << (16 - 8 * i)));
        for i in 0..=chunk.len() {
            out.push(T[((n >> (18 - 6 * i)) & 63) as usize] as char);
        }
    }
    out
}

/// Forged, unsigned and garbage session tokens are all refused.
#[rstest]
#[case::garbage("not-a-jwt")]
#[case::alg_none(&format!(
    "{}.{}.",
    b64(r#"{"alg":"none","typ":"JWT"}"#),
    b64(r#"{"sub":"00000000-0000-0000-0000-000000000000","role":"admin","aud":"wannasingh-api","iss":"wannasingh.dev","exp":4102444800}"#)
))]
#[case::wrong_signature(&format!(
    "{}.{}.{}",
    b64(r#"{"alg":"HS256","typ":"JWT"}"#),
    b64(r#"{"sub":"00000000-0000-0000-0000-000000000000","role":"admin","aud":"wannasingh-api","iss":"wannasingh.dev","exp":4102444800}"#),
    b64("forged-signature")
))]
#[tokio::test]
async fn forged_sessions_are_refused(#[case] token: &str) {
    let app = app_without_database();
    let req = axum::http::Request::builder()
        .uri("/api/v1/admin/blog/posts")
        .header(header::COOKIE, format!("wsh_session={token}"))
        .body(axum::body::Body::empty())
        .unwrap();
    let res = tower::ServiceExt::oneshot(app, req).await.unwrap();
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

/// Hostile slugs never reach SQL: the shape check answers 404 first.
#[rstest]
#[case("x'%20OR%201=1--")]
#[case("..%2F..%2Fetc%2Fpasswd")]
#[case("%3Cscript%3Ealert(1)%3C%2Fscript%3E")]
#[case("UPPER-CASE-1a2b3c4d")]
#[tokio::test]
async fn hostile_slugs_are_not_found_without_touching_the_database(#[case] slug: &str) {
    let mut c = Client::new(&app_without_database());
    let r = c.get(&format!("/blog/posts/{slug}")).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND, "{slug}: {}", r.body);
}

/// Media keys outside our own shape are refused before storage is asked.
#[rstest]
#[case("../../etc/passwd")]
#[case("blog/2026/12/..%2F..%2Fsecret.jpg")]
#[case("private/2026/12/0123456789abcdef0123456789abcdef.jpg")]
#[case("blog/2026/12/0123456789abcdef0123456789abcdef.svg")]
#[tokio::test]
async fn hostile_media_keys_are_refused(#[case] key: &str) {
    let mut c = Client::new(&app_without_database());
    let r = c.get(&format!("/media/{key}")).await;
    assert_ne!(r.status, StatusCode::OK, "{key}");
    assert!(
        r.status.is_client_error() || r.status == StatusCode::SERVICE_UNAVAILABLE,
        "{key}: {}",
        r.status
    );
}

#[tokio::test]
async fn oversized_bodies_are_refused() {
    let mut c = Client::new(&app_without_database());
    let huge = "x".repeat(3 * 1024 * 1024);
    let r = c
        .post(
            "/auth/register",
            json!({"name": huge, "username": "u", "email": "e", "password": "p"}),
        )
        .await;
    assert_eq!(r.status, StatusCode::PAYLOAD_TOO_LARGE);
}
