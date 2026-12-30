mod auth;
mod blog;
mod google;
mod health;
mod media;
mod messaging;
mod moderation;
mod profile;

use std::time::Duration;

use axum::extract::DefaultBodyLimit;
use axum::http::{header, HeaderName, HeaderValue, StatusCode};
use axum::routing::{get, post, put};
use axum::Router;
use portfolio_domain::media::MAX_UPLOAD_BYTES;
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer};
use tower_http::set_header::SetResponseHeaderLayer;
use tower_http::timeout::TimeoutLayer;
use tower_http::trace::TraceLayer;

use crate::error::ApiError;
use crate::state::AppState;

const REQUEST_ID: HeaderName = HeaderName::from_static("x-request-id");

/// Every route lives under `/api/v1`, matching the Next.js rewrite.
pub fn router(state: AppState) -> Router {
    let api = Router::new()
        .route("/health", get(health::health))
        .route("/auth/register", post(auth::register))
        .route("/auth/login", post(auth::login))
        .route("/auth/logout", post(auth::logout))
        .route("/auth/me", get(auth::me))
        .route("/auth/password", put(auth::change_password))
        .route("/auth/options", get(auth::options))
        .route("/auth/google/start", get(google::start))
        .route("/auth/google/callback", get(google::callback))
        .route("/me/profile", put(profile::update))
        .route("/blog/categories", get(blog::categories))
        .route("/blog/featured", get(blog::featured))
        .route("/blog/series", get(blog::series))
        .route("/blog/posts", get(blog::posts))
        .route("/blog/posts/{slug}", get(blog::post))
        .route(
            "/blog/posts/{slug}/like",
            post(blog::like).delete(blog::unlike),
        )
        .route("/blog/posts/{slug}/share", post(blog::share))
        .route("/blog/posts/{slug}/view", post(blog::view))
        .route(
            "/blog/posts/{slug}/repost",
            post(blog::repost).delete(blog::unrepost),
        )
        .route("/blog/posts/{slug}/report", post(moderation::report_post))
        .route(
            "/blog/comments/{id}/report",
            post(moderation::report_comment),
        )
        .route("/users/{username}", get(blog::profile))
        .route("/users/{username}/reposts", get(blog::profile_reposts))
        .route(
            "/blog/posts/{slug}/comments",
            get(blog::comments).post(blog::add_comment),
        )
        .route(
            "/blog/comments/{id}",
            put(blog::edit_comment).delete(blog::delete_comment),
        )
        .route(
            "/blog/comments/{id}/like",
            post(blog::like_comment).delete(blog::unlike_comment),
        )
        .route(
            "/admin/blog/posts/{id}",
            get(blog::admin_post).delete(blog::delete_post),
        )
        .route("/admin/blog/posts", get(blog::admin_posts))
        .route("/admin/blog/featured", put(blog::set_featured))
        .route("/admin/blog/categories", post(blog::create_category))
        .route(
            "/admin/blog/categories/{id}",
            put(blog::update_category).delete(blog::delete_category),
        )
        .route("/admin/blog/series", post(blog::create_series))
        .route(
            "/admin/blog/series/{id}",
            put(blog::update_series).delete(blog::delete_series),
        )
        .route("/admin/blog/reports", get(moderation::queue))
        .route("/admin/blog/reports/count", get(moderation::open_count))
        .route("/admin/blog/reports/{id}", put(moderation::resolve))
        .route("/me/unread", get(messaging::unread))
        .route("/notifications", get(messaging::notifications))
        .route(
            "/notifications/read",
            post(messaging::mark_notifications_read),
        )
        .route(
            "/messages/conversations",
            get(messaging::conversations).post(messaging::start),
        )
        .route("/messages/conversations/{id}", get(messaging::conversation))
        .route(
            "/messages/conversations/{id}/messages",
            get(messaging::messages).post(messaging::send),
        )
        .route(
            "/messages/conversations/{id}/read",
            post(messaging::mark_read),
        )
        .route("/messages/conversations/{id}/block", put(messaging::block))
        .route("/media/{*key}", get(media::serve))
        .layer(RequestBodyLimitLayer::new(1024 * 1024))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            Duration::from_secs(15),
        ));

    // A long post (up to 500,000 characters, 3 bytes each in Thai) needs more than 1 MB.
    let editor_limit = 2 * 1024 * 1024;
    let editor = Router::new()
        .route("/admin/blog/posts", post(blog::create_post))
        .route("/admin/blog/posts/{id}", put(blog::update_post))
        .layer(DefaultBodyLimit::max(editor_limit))
        .layer(RequestBodyLimitLayer::new(editor_limit))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            Duration::from_secs(30),
        ));

    // Uploads are the largest bodies (100 MB video plus multipart framing).
    let upload_limit = MAX_UPLOAD_BYTES + 64 * 1024;
    let uploads = Router::new()
        .route("/admin/uploads", post(media::upload))
        .layer(DefaultBodyLimit::max(upload_limit))
        .layer(RequestBodyLimitLayer::new(upload_limit))
        // 100 MB on a slow connection: allow ten minutes instead of the usual 15 s.
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            Duration::from_secs(600),
        ));

    let api = api
        .merge(editor)
        .merge(uploads)
        .fallback(|| async { ApiError::not_found() });

    let cache = state.cache.clone();
    Router::new()
        .nest("/api/v1", api)
        .fallback(|| async { ApiError::not_found() })
        .with_state(state)
        // Inside the header layers, so cached answers get the same security headers.
        .layer(axum::middleware::from_fn_with_state(cache, crate::cache::layer))
        // API answers are personal (session-dependent) unless a route says otherwise, and
        // are never sniffed or framed. /media sets its own long cache.
        .layer(SetResponseHeaderLayer::if_not_present(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::REFERRER_POLICY,
            HeaderValue::from_static("no-referrer"),
        ))
        .layer(PropagateRequestIdLayer::new(REQUEST_ID))
        .layer(TraceLayer::new_for_http().make_span_with(|request: &axum::http::Request<_>| {
            let request_id = request
                .headers()
                .get(&REQUEST_ID)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("-");
            tracing::info_span!("http", method = %request.method(), path = %request.uri().path(), request_id)
        }))
        .layer(SetRequestIdLayer::new(REQUEST_ID, MakeRequestUuid))
}
