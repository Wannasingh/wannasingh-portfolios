//! /api/v1/admin/uploads (admins upload images and videos) and /api/v1/media/{key} (anyone reads).

use axum::body::Body;
use axum::extract::{Multipart, Path, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Serialize;

use crate::error::ApiError;
use crate::extract::Admin;
use crate::state::AppState;

#[derive(Serialize)]
pub struct UploadBody {
    url: String,
    key: String,
    content_type: &'static str,
    size: usize,
}

fn bad_request(message: &'static str) -> ApiError {
    ApiError::new(StatusCode::BAD_REQUEST, "bad_request", message)
}

/// `multipart/form-data` with `file` and `folder` (blog | projects | avatars).
pub async fn upload(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    mut form: Multipart,
) -> Result<(StatusCode, Json<UploadBody>), ApiError> {
    let mut folder = None;
    let mut file = None;
    while let Some(field) = form
        .next_field()
        .await
        .map_err(|_| bad_request("Could not read the upload"))?
    {
        match field.name() {
            Some("folder") => {
                folder = Some(
                    field
                        .text()
                        .await
                        .map_err(|_| bad_request("Could not read the folder"))?,
                )
            }
            Some("file") => {
                file = Some(
                    field
                        .bytes()
                        .await
                        .map_err(|_| bad_request("The file is too large or broken"))?,
                )
            }
            _ => {}
        }
    }
    let uploaded = state
        .media
        .upload(
            &viewer,
            folder.as_deref().unwrap_or_default(),
            file.unwrap_or_default(),
        )
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(UploadBody {
            url: uploaded.url,
            key: uploaded.key.as_str().to_owned(),
            content_type: uploaded.content_type,
            size: uploaded.size,
        }),
    ))
}

/// Streams an image from the private bucket. Keys are random and never reused, so the
/// response is cacheable forever. The headers stop a browser from treating it as a page.
/// Videos ask for byte ranges (seeking, Safari); a single range is answered with 206.
pub async fn serve(
    State(state): State<AppState>,
    Path(key): Path<String>,
    request_headers: HeaderMap,
) -> Result<Response, ApiError> {
    let range = request_headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());
    let media = state.media.open(&key, range).await?;
    let partial = media.object.content_range.clone();
    let mut response = Body::from_stream(media.object.body).into_response();
    if partial.is_some() {
        *response.status_mut() = StatusCode::PARTIAL_CONTENT;
    }
    let headers = response.headers_mut();
    headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    if let Some(value) = partial.and_then(|v| HeaderValue::from_str(&v).ok()) {
        headers.insert(header::CONTENT_RANGE, value);
    }
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static(media.content_type),
    );
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=31536000, immutable"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("default-src 'none'; sandbox"),
    );
    headers.insert(
        "cross-origin-resource-policy",
        HeaderValue::from_static("same-site"),
    );
    headers.insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_static("inline"),
    );
    if let Some(length) = media.object.length {
        headers.insert(header::CONTENT_LENGTH, HeaderValue::from(length));
    }
    if let Some(etag) = media
        .object
        .etag
        .and_then(|e| HeaderValue::from_str(&e).ok())
    {
        headers.insert(header::ETAG, etag);
    }
    Ok(response)
}
