//! Reporting posts and comments (signed in) and the admin queue (`/admin/blog/reports`).

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, SecondsFormat, Utc};
use portfolio_application::moderation::{ReportId, ReportRow};
use portfolio_domain::blog::{CommentId, PostId};
use serde::{Deserialize, Serialize};

use crate::error::ApiError;
use crate::extract::{Admin, ApiJson, SignedIn};
use crate::state::AppState;

fn iso(value: DateTime<Utc>) -> String {
    value.to_rfc3339_opts(SecondsFormat::Millis, true)
}

#[derive(Deserialize)]
pub struct ReportRequest {
    reason: String,
    #[serde(default)]
    note: Option<String>,
}

#[derive(Serialize)]
pub struct ReportedBody {
    /// False when this person had already reported it (nothing new was stored).
    created: bool,
}

pub async fn report_post(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(slug): Path<String>,
    ApiJson(body): ApiJson<ReportRequest>,
) -> Result<(StatusCode, Json<ReportedBody>), ApiError> {
    let id: PostId = state.blog.post_id_for_slug(&slug).await?;
    let reported = state
        .moderation
        .report_post(id, &viewer, &body.reason, body.note.as_deref())
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(ReportedBody {
            created: reported.created,
        }),
    ))
}

pub async fn report_comment(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(id): Path<CommentId>,
    ApiJson(body): ApiJson<ReportRequest>,
) -> Result<(StatusCode, Json<ReportedBody>), ApiError> {
    let reported = state
        .moderation
        .report_comment(id, &viewer, &body.reason, body.note.as_deref())
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(ReportedBody {
            created: reported.created,
        }),
    ))
}

#[derive(Serialize)]
pub struct ReportBody {
    id: ReportId,
    post: ReportPostBody,
    comment: Option<ReportCommentBody>,
    reporter: String,
    reason: &'static str,
    note: Option<String>,
    status: &'static str,
    action: Option<String>,
    created_at: String,
    resolved_at: Option<String>,
    open_for_target: u64,
}

#[derive(Serialize)]
pub struct ReportPostBody {
    id: PostId,
    slug: String,
    title: String,
    published: bool,
}

#[derive(Serialize)]
pub struct ReportCommentBody {
    id: CommentId,
    text: Option<String>,
    deleted: bool,
    author: Option<String>,
}

impl From<ReportRow> for ReportBody {
    fn from(r: ReportRow) -> Self {
        Self {
            id: r.id,
            post: ReportPostBody {
                id: r.post_id,
                slug: r.post_slug,
                title: r.post_title,
                published: r.post_published,
            },
            comment: r.comment_id.map(|id| ReportCommentBody {
                id,
                text: r.comment_text,
                deleted: r.comment_deleted,
                author: r.comment_author,
            }),
            reporter: r.reporter,
            reason: r.reason.as_str(),
            note: r.note,
            status: r.status.as_str(),
            action: r.action,
            created_at: iso(r.created_at),
            resolved_at: r.resolved_at.map(iso),
            open_for_target: r.open_for_target,
        }
    }
}

#[derive(Deserialize)]
pub struct QueueQuery {
    status: Option<String>,
}

pub async fn queue(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Query(q): Query<QueueQuery>,
) -> Result<Json<Vec<ReportBody>>, ApiError> {
    let rows = state.moderation.queue(&viewer, q.status.as_deref()).await?;
    Ok(Json(rows.into_iter().map(Into::into).collect()))
}

#[derive(Serialize)]
pub struct OpenCountBody {
    open: u64,
}

pub async fn open_count(
    State(state): State<AppState>,
    Admin(viewer): Admin,
) -> Result<Json<OpenCountBody>, ApiError> {
    Ok(Json(OpenCountBody {
        open: state.moderation.open_count(&viewer).await?,
    }))
}

#[derive(Deserialize)]
pub struct ResolveRequest {
    action: String,
}

#[derive(Serialize)]
pub struct ResolvedBody {
    /// Open reports closed (every report on the same post or comment).
    closed: u64,
}

pub async fn resolve(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Path(id): Path<ReportId>,
    ApiJson(body): ApiJson<ResolveRequest>,
) -> Result<Json<ResolvedBody>, ApiError> {
    let closed = state.moderation.resolve(&viewer, id, &body.action).await?;
    Ok(Json(ResolvedBody { closed }))
}
