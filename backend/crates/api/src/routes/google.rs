//! "Continue with Google" — browser redirects, not JSON.
//!
//! `GET /auth/google/start?next=/path` keeps state + PKCE verifier in a signed cookie and
//! sends the browser to Google. `GET /auth/google/callback` checks the state, exchanges
//! the code, sets the session and sends the browser to `next`. Failures land on
//! `/login?error=<code>` (or `/account?error=<code>` when linking from the account page).

use axum::extract::{Query, State};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Redirect, Response};
use axum_extra::extract::CookieJar;
use portfolio_application::{AppError, OAuthFailure};
use serde::Deserialize;

use crate::session::{self, safe_next, PendingOAuth};
use crate::state::AppState;

const DEFAULT_NEXT: &str = "/account";

#[derive(Deserialize)]
pub struct StartQuery {
    next: Option<String>,
}

#[derive(Deserialize)]
pub struct CallbackQuery {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

fn failure_redirect(linking: bool, failure: OAuthFailure) -> Redirect {
    let page = if linking { "/account" } else { "/login" };
    Redirect::to(&format!("{page}?error={}", failure.code()))
}

pub async fn start(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<StartQuery>,
) -> Response {
    let linking = session::token(&CookieJar::from_headers(&headers)).is_some();
    let started = match state.auth.google_start() {
        Ok(started) => started,
        Err(AppError::OAuth(failure)) => return failure_redirect(linking, failure).into_response(),
        Err(e) => {
            tracing::error!(error = %e, "google start failed");
            return failure_redirect(linking, OAuthFailure::Rejected).into_response();
        }
    };
    let pending = PendingOAuth {
        state: started.state,
        pkce_verifier: started.pkce_verifier,
        next: safe_next(query.next.as_deref(), DEFAULT_NEXT),
    };
    let jar = state
        .cookies
        .set_oauth(state.cookies.oauth_jar(&headers), &pending);
    (jar, Redirect::to(&started.authorize_url)).into_response()
}

pub async fn callback(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<CallbackQuery>,
) -> Response {
    let session_jar = CookieJar::from_headers(&headers);
    let signed_in = session::token(&session_jar)
        .and_then(|t| state.auth.session(t))
        .map(|s| s.user_id);
    let linking = signed_in.is_some();

    // The attempt cookie is single-use: removed whatever happens next.
    let (oauth_jar, pending) = state.cookies.take_oauth(state.cookies.oauth_jar(&headers));
    let fail = |failure: OAuthFailure| {
        (oauth_jar.clone(), failure_redirect(linking, failure)).into_response()
    };

    if let Some(error) = query.error.as_deref() {
        tracing::info!(%error, "google returned an error (user cancelled or consent refused)");
        return fail(OAuthFailure::Rejected);
    }
    let (Some(pending), Some(code), Some(returned_state)) = (pending, query.code, query.state)
    else {
        return fail(OAuthFailure::InvalidState);
    };
    if !constant_time_eq(pending.state.as_bytes(), returned_state.as_bytes()) {
        tracing::warn!("google callback state mismatch");
        return fail(OAuthFailure::InvalidState);
    }

    match state
        .auth
        .google_finish(&code, &pending.pkce_verifier, signed_in)
        .await
    {
        Ok(auth) => {
            let session_jar = state
                .cookies
                .set(session_jar, auth.token, auth.session.expires_at);
            (oauth_jar, session_jar, Redirect::to(&pending.next)).into_response()
        }
        Err(AppError::OAuth(failure)) => fail(failure),
        Err(e) => {
            tracing::error!(error = %e, "google callback failed");
            fail(OAuthFailure::Rejected)
        }
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}
