//! Every error leaves as `{ "error": { "code", "message", "fields"? } }` (ApiErrorBody in the frontend).

use std::collections::BTreeMap;

use axum::extract::rejection::JsonRejection;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use portfolio_application::AppError;
use portfolio_domain::FieldErrors;
use serde::Serialize;

#[derive(Debug)]
pub struct ApiError {
    status: StatusCode,
    code: &'static str,
    message: String,
    fields: Option<BTreeMap<String, String>>,
}

#[derive(Serialize)]
struct Body<'a> {
    error: Inner<'a>,
}

#[derive(Serialize)]
struct Inner<'a> {
    code: &'a str,
    message: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    fields: Option<&'a BTreeMap<String, String>>,
}

impl ApiError {
    pub fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status,
            code,
            message: message.into(),
            fields: None,
        }
    }

    fn with_fields(mut self, fields: &FieldErrors) -> Self {
        self.fields = Some(
            fields
                .iter()
                .map(|(k, v)| (k.to_owned(), v.to_owned()))
                .collect(),
        );
        self
    }

    pub fn unauthenticated() -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "unauthenticated", "Please log in")
    }

    pub fn too_many_attempts(retry_after_secs: u64) -> Self {
        let minutes = retry_after_secs.div_ceil(60);
        Self::new(
            StatusCode::TOO_MANY_REQUESTS,
            "too_many_attempts",
            format!("Too many failed attempts. Try again in {minutes} min."),
        )
    }

    pub fn not_found() -> Self {
        Self::new(StatusCode::NOT_FOUND, "not_found", "Not found")
    }

    pub fn status(&self) -> StatusCode {
        self.status
    }
}

impl From<AppError> for ApiError {
    fn from(error: AppError) -> Self {
        match error {
            AppError::Validation(fields) => Self::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "validation_failed",
                "Please check the highlighted fields",
            )
            .with_fields(&fields),
            AppError::Conflict(fields) => Self::new(
                StatusCode::CONFLICT,
                "conflict",
                "That value is already in use",
            )
            .with_fields(&fields),
            AppError::InvalidCredentials => Self::new(
                StatusCode::UNAUTHORIZED,
                "invalid_credentials",
                "Email or password is incorrect",
            ),
            AppError::Unauthenticated => Self::unauthenticated(),
            AppError::Forbidden => Self::new(
                StatusCode::FORBIDDEN,
                "forbidden",
                "You are not allowed to do that",
            ),
            AppError::NotFound => Self::not_found(),
            AppError::OAuth(failure) => Self::new(
                StatusCode::BAD_REQUEST,
                failure.code(),
                "Sign-in with Google did not work",
            ),
            AppError::RateLimited(message) => {
                Self::new(StatusCode::TOO_MANY_REQUESTS, "rate_limited", message)
            }
            AppError::Unavailable(message) => {
                Self::new(StatusCode::SERVICE_UNAVAILABLE, "unavailable", message)
            }
            AppError::Infra(e) => {
                // Full detail goes to the log; the client gets a generic message.
                tracing::error!(error = %e, "request failed");
                Self::new(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "internal",
                    "Something went wrong on our side",
                )
            }
        }
    }
}

impl From<JsonRejection> for ApiError {
    fn from(rejection: JsonRejection) -> Self {
        let status = rejection.status();
        let message = match rejection {
            JsonRejection::MissingJsonContentType(_) => {
                "Send the body as application/json".to_owned()
            }
            JsonRejection::JsonSyntaxError(_) => "The request body is not valid JSON".to_owned(),
            JsonRejection::JsonDataError(e) => format!("Invalid request body: {}", e.body_text()),
            other => other.body_text(),
        };
        Self::new(status, "bad_request", message)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = Body {
            error: Inner {
                code: self.code,
                message: &self.message,
                fields: self.fields.as_ref(),
            },
        };
        (self.status, Json(body)).into_response()
    }
}
