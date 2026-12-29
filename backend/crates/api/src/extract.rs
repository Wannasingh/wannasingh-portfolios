//! Request extractors: JSON bodies with our error format, and the signed-in session.

use axum::extract::{FromRequest, FromRequestParts};
use axum::http::request::Parts;
use axum_extra::extract::CookieJar;
use portfolio_application::ports::Session;
use portfolio_domain::Role;

use crate::error::ApiError;
use crate::session;
use crate::state::AppState;

/// `Json<T>` whose rejections use the API error body.
#[derive(FromRequest)]
#[from_request(via(axum::Json), rejection(ApiError))]
pub struct ApiJson<T>(pub T);

/// A valid session from the cookie. Rejects with 401 when missing or invalid.
#[derive(Debug, Clone, Copy)]
pub struct SignedIn(pub Session);

impl FromRequestParts<AppState> for SignedIn {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let jar = CookieJar::from_headers(&parts.headers);
        let token = session::token(&jar).ok_or_else(ApiError::unauthenticated)?;
        state
            .auth
            .live_session(token)
            .await?
            .map(SignedIn)
            .ok_or_else(ApiError::unauthenticated)
    }
}

/// A signed-in admin. 401 without a session, 403 for non-admins.
#[derive(Debug, Clone, Copy)]
pub struct Admin(pub Session);

impl FromRequestParts<AppState> for Admin {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let SignedIn(session) = SignedIn::from_request_parts(parts, state).await?;
        if session.role == Role::Admin {
            Ok(Admin(session))
        } else {
            Err(ApiError::from(portfolio_application::AppError::Forbidden))
        }
    }
}

/// The session when there is a valid one; anonymous otherwise. Never rejects.
#[derive(Debug, Clone, Copy)]
pub struct MaybeSignedIn(pub Option<Session>);

impl FromRequestParts<AppState> for MaybeSignedIn {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let jar = CookieJar::from_headers(&parts.headers);
        let Some(token) = session::token(&jar) else {
            return Ok(MaybeSignedIn(None));
        };
        // A database hiccup reads as anonymous here: public pages must still render.
        Ok(MaybeSignedIn(
            state.auth.live_session(token).await.ok().flatten(),
        ))
    }
}
