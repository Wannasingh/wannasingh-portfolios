//! /api/v1/auth/* — register, login, logout, me, password.

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use axum_extra::extract::CookieJar;
use portfolio_application::auth::{Authenticated, ChangePasswordInput, RegisterInput};
use portfolio_application::AppError;
use portfolio_domain::User;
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
}

impl From<User> for CurrentUserBody {
    fn from(user: User) -> Self {
        Self {
            id: user.id.to_string(),
            username: user.username.as_str().to_owned(),
            email: user.email.as_str().to_owned(),
            name: user.name,
            role: user.role.as_str(),
            profile_pic: user.profile_pic,
            bio: user.bio,
        }
    }
}

#[derive(Serialize)]
pub struct UserEnvelope {
    user: CurrentUserBody,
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
    current_password: String,
    new_password: String,
}

fn signed_in(
    state: &AppState,
    jar: CookieJar,
    auth: Authenticated,
) -> (CookieJar, Json<UserEnvelope>) {
    let jar = state.cookies.set(jar, auth.token, auth.session.expires_at);
    (
        jar,
        Json(UserEnvelope {
            user: auth.user.into(),
        }),
    )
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
    let auth = state.auth.login(&body.email, &body.password).await?;
    Ok(signed_in(&state, jar, auth))
}

pub async fn logout(State(state): State<AppState>, jar: CookieJar) -> impl IntoResponse {
    (StatusCode::NO_CONTENT, state.cookies.clear(jar))
}

/// The signed-in account. An invalid or stale cookie is cleared and answered with 401.
pub async fn me(State(state): State<AppState>, jar: CookieJar) -> Response {
    let Some(token) = session::token(&jar).map(str::to_owned) else {
        return ApiError::unauthenticated().into_response();
    };
    match state.auth.current_user(&token).await {
        Ok(user) => Json(UserEnvelope { user: user.into() }).into_response(),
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
