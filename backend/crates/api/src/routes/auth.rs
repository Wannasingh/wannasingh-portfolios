//! /api/v1/auth/* — register, login, logout, me, password, sign-in options.

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use axum_extra::extract::CookieJar;
use portfolio_application::auth::{Account, Authenticated, ChangePasswordInput, RegisterInput};
use portfolio_application::AppError;
use serde::{Deserialize, Serialize};

use crate::error::ApiError;
use crate::extract::{ApiJson, SignedIn};
use crate::session;
use crate::state::AppState;

/// `CurrentUser` in the frontend contract.
#[derive(Serialize)]
pub struct CurrentUserBody {
    id: String,
    username: String,
    email: String,
    name: String,
    role: &'static str,
    profile_pic: Option<String>,
    bio: Option<String>,
    /// False for accounts made with Google that never set a password.
    has_password: bool,
    /// Linked identity providers, e.g. `["google"]`.
    providers: Vec<&'static str>,
}

impl From<Account> for CurrentUserBody {
    fn from(account: Account) -> Self {
        let user = account.user;
        Self {
            id: user.id.to_string(),
            username: user.username.as_str().to_owned(),
            email: user.email.as_str().to_owned(),
            name: user.name,
            role: user.role.as_str(),
            profile_pic: user.profile_pic,
            bio: user.bio,
            has_password: account.has_password,
            providers: account.providers.iter().map(|p| p.as_str()).collect(),
        }
    }
}

#[derive(Serialize)]
pub struct UserEnvelope {
    user: CurrentUserBody,
}

impl UserEnvelope {
    pub fn new(account: Account) -> Self {
        Self {
            user: account.into(),
        }
    }
}

#[derive(Deserialize)]
pub struct RegisterRequest {
    name: String,
    username: String,
    email: String,
    password: String,
}

#[derive(Deserialize)]
pub struct LoginRequest {
    email: String,
    password: String,
}

#[derive(Deserialize)]
pub struct ChangePasswordRequest {
    #[serde(default)]
    current_password: String,
    new_password: String,
}

/// Which sign-in methods this environment offers.
#[derive(Serialize)]
pub struct AuthOptions {
    password: bool,
    google: bool,
}

pub fn signed_in(
    state: &AppState,
    jar: CookieJar,
    auth: Authenticated,
) -> (CookieJar, Json<UserEnvelope>) {
    let jar = state.cookies.set(jar, auth.token, auth.session.expires_at);
    (jar, Json(UserEnvelope::new(auth.account)))
}

pub async fn options(State(state): State<AppState>) -> Json<AuthOptions> {
    Json(AuthOptions {
        password: true,
        google: state.auth.google_enabled(),
    })
}

pub async fn register(
    State(state): State<AppState>,
    jar: CookieJar,
    ApiJson(body): ApiJson<RegisterRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let auth = state
        .auth
        .register(RegisterInput {
            name: &body.name,
            username: &body.username,
            email: &body.email,
            password: &body.password,
        })
        .await?;
    let (jar, json) = signed_in(&state, jar, auth);
    Ok((StatusCode::CREATED, jar, json))
}

pub async fn login(
    State(state): State<AppState>,
    jar: CookieJar,
    ApiJson(body): ApiJson<LoginRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let now = std::time::Instant::now();
    if let Some(wait) = state.login_throttle.retry_after(&body.email, now) {
        tracing::warn!("login throttled");
        return Err(ApiError::too_many_attempts(wait));
    }
    match state.auth.login(&body.email, &body.password).await {
        Ok(auth) => {
            state.login_throttle.succeeded(&body.email);
            Ok(signed_in(&state, jar, auth))
        }
        Err(e) => {
            if matches!(e, AppError::InvalidCredentials) {
                state.login_throttle.failed(&body.email, now);
            }
            Err(e.into())
        }
    }
}

pub async fn logout(State(state): State<AppState>, jar: CookieJar) -> impl IntoResponse {
    (StatusCode::NO_CONTENT, state.cookies.clear(jar))
}

/// The signed-in account. An invalid or stale cookie is cleared and answered with 401.
pub async fn me(State(state): State<AppState>, jar: CookieJar) -> Response {
    let Some(token) = session::token(&jar).map(str::to_owned) else {
        return ApiError::unauthenticated().into_response();
    };
    match state.auth.current_account(&token).await {
        Ok(account) => Json(UserEnvelope::new(account)).into_response(),
        Err(AppError::Unauthenticated) => {
            (state.cookies.clear(jar), ApiError::unauthenticated()).into_response()
        }
        Err(e) => ApiError::from(e).into_response(),
    }
}

pub async fn change_password(
    State(state): State<AppState>,
    SignedIn(session): SignedIn,
    ApiJson(body): ApiJson<ChangePasswordRequest>,
) -> Result<StatusCode, ApiError> {
    state
        .auth
        .change_password(
            session.user_id,
            ChangePasswordInput {
                current_password: &body.current_password,
                new_password: &body.new_password,
            },
        )
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
