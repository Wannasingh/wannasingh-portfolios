//! /api/v1/me/* — the signed-in user's own profile.

use axum::extract::State;
use axum::Json;
use serde::Deserialize;

use crate::error::ApiError;
use crate::extract::{ApiJson, SignedIn};
use crate::routes::auth::UserEnvelope;
use crate::state::AppState;

#[derive(Deserialize)]
pub struct UpdateProfileRequest {
    name: String,
    username: String,
    #[serde(default)]
    bio: Option<String>,
}

pub async fn update(
    State(state): State<AppState>,
    SignedIn(session): SignedIn,
    ApiJson(body): ApiJson<UpdateProfileRequest>,
) -> Result<Json<UserEnvelope>, ApiError> {
    let account = state
        .auth
        .update_profile(
            session.user_id,
            &body.name,
            &body.username,
            body.bio.as_deref(),
        )
        .await?;
    Ok(Json(UserEnvelope::new(account)))
}
