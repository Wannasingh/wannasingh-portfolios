//! /api/v1/blog/* (public reads; comments and likes need a session) and
//! /api/v1/admin/blog/* (the editor). JSON matches `src/lib/api/types.ts`.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use axum_extra::extract::CookieJar;
use chrono::{DateTime, SecondsFormat, Utc};
use portfolio_application::blog::{
    AuthorRef, Category, CategoryRef, CommentInput, CommentView, LikeState, PostDetail, PostFilter,
    PostLink, PostPage, PostRecord, PostSummary,
};
use portfolio_application::ports::Session;
use portfolio_application::{AppError, InfraError};
use portfolio_domain::blog::{
    CategoryId, CommentId, FeedRequest, PostId, PostInput, PostStatus, ShareChannel,
};
use portfolio_domain::FieldErrors;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::ApiError;
use crate::extract::{Admin, ApiJson, MaybeSignedIn, SignedIn};
use crate::state::AppState;

fn iso(value: DateTime<Utc>) -> String {
    value.to_rfc3339_opts(SecondsFormat::Millis, true)
}

// ---- bodies --------------------------------------------------------------------------------

#[derive(Serialize)]
pub struct AuthorBody {
    id: String,
    name: String,
    username: String,
    profile_pic: Option<String>,
}

impl From<AuthorRef> for AuthorBody {
    fn from(a: AuthorRef) -> Self {
        Self {
            id: a.id.to_string(),
            name: a.name,
            username: a.username.clone(),
            profile_pic: a.profile_pic,
        }
    }
}

#[derive(Serialize)]
pub struct CategoryBody {
    id: CategoryId,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    post_count: Option<u64>,
}

impl From<Category> for CategoryBody {
    fn from(c: Category) -> Self {
        Self {
            id: c.id,
            name: c.name,
            post_count: Some(c.post_count),
        }
    }
}

impl From<CategoryRef> for CategoryBody {
    fn from(c: CategoryRef) -> Self {
        Self {
            id: c.id,
            name: c.name,
            post_count: None,
        }
    }
}

#[derive(Serialize)]
pub struct SummaryBody {
    id: PostId,
    slug: String,
    title: String,
    image: Option<String>,
    description: Option<String>,
    category: Option<CategoryBody>,
    author: AuthorBody,
    published_at: String,
    featured: bool,
    like_count: u64,
    comment_count: u64,
    share_count: u64,
}

impl From<PostSummary> for SummaryBody {
    fn from(p: PostSummary) -> Self {
        Self {
            id: p.id,
            slug: p.slug,
            title: p.title,
            image: p.image,
            description: p.description,
            category: p.category.map(Into::into),
            author: p.author.into(),
            published_at: iso(p.published_at),
            featured: p.featured,
            like_count: p.like_count,
            comment_count: p.comment_count,
            share_count: p.share_count,
        }
    }
}

#[derive(Serialize)]
pub struct LinkBody {
    id: PostId,
    slug: String,
    title: String,
}

impl From<PostLink> for LinkBody {
    fn from(l: PostLink) -> Self {
        Self {
            id: l.id,
            slug: l.slug,
            title: l.title,
        }
    }
}

/// `PostDetail` and `AdminPost` share this shape.
#[derive(Serialize)]
pub struct PostBody {
    #[serde(flatten)]
    summary: SummaryBody,
    content: String,
    status: &'static str,
    updated_at: Option<String>,
    liked_by_me: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    previous: Option<Option<LinkBody>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    next: Option<Option<LinkBody>>,
}

impl From<PostRecord> for PostBody {
    fn from(p: PostRecord) -> Self {
        Self {
            summary: p.summary.into(),
            content: p.content,
            status: p.status.as_str(),
            updated_at: p.updated_at.map(iso),
            liked_by_me: p.liked_by_me,
            previous: None,
            next: None,
        }
    }
}

impl From<PostDetail> for PostBody {
    fn from(d: PostDetail) -> Self {
        Self {
            previous: Some(d.previous.map(Into::into)),
            next: Some(d.next.map(Into::into)),
            ..d.post.into()
        }
    }
}

#[derive(Serialize)]
pub struct PageBody {
    items: Vec<SummaryBody>,
    /// Pass back as `cursor` for the next page; null on the last page.
    next_cursor: Option<String>,
}

impl From<PostPage> for PageBody {
    fn from(p: PostPage) -> Self {
        Self {
            items: p.items.into_iter().map(Into::into).collect(),
            next_cursor: p.next_cursor.map(|c| c.encode()),
        }
    }
}

#[derive(Serialize)]
pub struct FeaturedBody {
    post: Option<SummaryBody>,
}

#[derive(Serialize)]
pub struct LikeBody {
    like_count: u64,
    liked_by_me: bool,
}

impl From<LikeState> for LikeBody {
    fn from(l: LikeState) -> Self {
        Self {
            like_count: l.like_count,
            liked_by_me: l.liked_by_me,
        }
    }
}

#[derive(Serialize)]
pub struct CommentBody {
    id: CommentId,
    parent_id: Option<CommentId>,
    text: Option<String>,
    author: Option<AuthorBody>,
    created_at: String,
    edited: bool,
    deleted: bool,
    like_count: u64,
    liked_by_me: bool,
    can_edit: bool,
    can_delete: bool,
}

impl From<CommentView> for CommentBody {
    fn from(c: CommentView) -> Self {
        Self {
            id: c.id,
            parent_id: c.parent_id,
            text: c.text,
            author: c.author.map(Into::into),
            created_at: iso(c.created_at),
            edited: c.edited,
            deleted: c.deleted,
            like_count: c.like_count,
            liked_by_me: c.liked_by_me,
            can_edit: c.can_edit,
            can_delete: c.can_delete,
        }
    }
}

// ---- requests ------------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct PostQuery {
    cursor: Option<String>,
    limit: Option<u32>,
    category: Option<CategoryId>,
    q: Option<String>,
}

#[derive(Deserialize)]
pub struct AdminPostQuery {
    status: Option<String>,
    category: Option<CategoryId>,
    q: Option<String>,
}

#[derive(Deserialize)]
pub struct CommentRequest {
    text: String,
    #[serde(default)]
    parent_id: Option<CommentId>,
}

#[derive(Deserialize)]
pub struct EditCommentRequest {
    text: String,
}

#[derive(Deserialize)]
pub struct UpsertPostRequest {
    title: String,
    #[serde(default)]
    image: Option<String>,
    #[serde(default)]
    category_id: Option<CategoryId>,
    #[serde(default)]
    description: Option<String>,
    content: String,
    status: String,
    #[serde(default)]
    featured: bool,
}

impl UpsertPostRequest {
    fn input(&self) -> PostInput<'_> {
        PostInput {
            title: &self.title,
            image: self.image.as_deref(),
            category_id: self.category_id,
            description: self.description.as_deref(),
            content: &self.content,
            status: &self.status,
            featured: self.featured,
        }
    }
}

#[derive(Deserialize)]
pub struct CategoryRequest {
    name: String,
}

// ---- public --------------------------------------------------------------------------------

pub async fn categories(
    State(state): State<AppState>,
) -> Result<Json<Vec<CategoryBody>>, ApiError> {
    let categories = state.blog.categories().await?;
    Ok(Json(categories.into_iter().map(Into::into).collect()))
}

pub async fn posts(
    State(state): State<AppState>,
    Query(q): Query<PostQuery>,
) -> Result<Json<PageBody>, ApiError> {
    let filter = PostFilter {
        category: q.category,
        query: q.q,
        status: None,
    };
    let page = state
        .blog
        .posts(filter, FeedRequest::new(q.cursor.as_deref(), q.limit))
        .await?;
    Ok(Json(page.into()))
}

/// The blog's hero post (null when nothing is published).
pub async fn featured(State(state): State<AppState>) -> Result<Json<FeaturedBody>, ApiError> {
    let post = state.blog.featured().await?;
    Ok(Json(FeaturedBody {
        post: post.map(Into::into),
    }))
}

pub async fn post(
    State(state): State<AppState>,
    MaybeSignedIn(viewer): MaybeSignedIn,
    Path(slug): Path<String>,
) -> Result<Json<PostBody>, ApiError> {
    let id = state.blog.post_id_for_slug(&slug).await?;
    Ok(Json(state.blog.post(id, viewer.as_ref()).await?.into()))
}

pub async fn like(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(slug): Path<String>,
) -> Result<Json<LikeBody>, ApiError> {
    let id = state.blog.post_id_for_slug(&slug).await?;
    Ok(Json(
        state.blog.set_post_like(id, &viewer, true).await?.into(),
    ))
}

pub async fn unlike(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(slug): Path<String>,
) -> Result<Json<LikeBody>, ApiError> {
    let id = state.blog.post_id_for_slug(&slug).await?;
    Ok(Json(
        state.blog.set_post_like(id, &viewer, false).await?.into(),
    ))
}

#[derive(Deserialize)]
pub struct ShareRequest {
    channel: String,
}

#[derive(Serialize)]
pub struct ShareBody {
    share_count: u64,
}

/// One reader = the signed-in user, or else the anonymous `wsh_reader` cookie. Hashed with
/// a label so the stored key cannot be turned back into a user id or a cookie value.
fn sharer_key(viewer: Option<&Session>, reader: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"wannasingh/share/v1\0");
    match viewer {
        Some(session) => hasher.update(format!("u:{}", session.user_id)),
        None => hasher.update(format!("r:{reader}")),
    }
    hex::encode(hasher.finalize())
}

/// Public: count a share of a published post. Repeats by the same reader to the same
/// channel do not add. Answers with the post's total from the database.
pub async fn share(
    State(state): State<AppState>,
    MaybeSignedIn(viewer): MaybeSignedIn,
    jar: CookieJar,
    Path(slug): Path<String>,
    ApiJson(body): ApiJson<ShareRequest>,
) -> Result<(CookieJar, Json<ShareBody>), ApiError> {
    let channel = ShareChannel::parse(&body.channel).ok_or_else(|| {
        AppError::Validation(FieldErrors::single("channel", "Unknown share channel."))
    })?;
    let id = state.blog.post_id_for_slug(&slug).await?;
    let (jar, reader) = match viewer {
        Some(_) => (jar, String::new()),
        None => state
            .cookies
            .reader(jar)
            .map_err(|e| AppError::Infra(InfraError::new("random", e.to_string())))?,
    };
    let share_count = state
        .blog
        .record_share(id, &sharer_key(viewer.as_ref(), &reader), channel)
        .await?;
    Ok((jar, Json(ShareBody { share_count })))
}

pub async fn comments(
    State(state): State<AppState>,
    MaybeSignedIn(viewer): MaybeSignedIn,
    Path(slug): Path<String>,
) -> Result<Json<Vec<CommentBody>>, ApiError> {
    let id = state.blog.post_id_for_slug(&slug).await?;
    let comments = state.blog.comments(id, viewer.as_ref()).await?;
    Ok(Json(comments.into_iter().map(Into::into).collect()))
}

pub async fn add_comment(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(slug): Path<String>,
    ApiJson(body): ApiJson<CommentRequest>,
) -> Result<(StatusCode, Json<CommentBody>), ApiError> {
    let id = state.blog.post_id_for_slug(&slug).await?;
    let comment = state
        .blog
        .add_comment(
            id,
            &viewer,
            CommentInput {
                text: &body.text,
                parent_id: body.parent_id,
            },
        )
        .await?;
    Ok((StatusCode::CREATED, Json(comment.into())))
}

pub async fn edit_comment(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(id): Path<CommentId>,
    ApiJson(body): ApiJson<EditCommentRequest>,
) -> Result<Json<CommentBody>, ApiError> {
    Ok(Json(
        state
            .blog
            .edit_comment(id, &viewer, &body.text)
            .await?
            .into(),
    ))
}

pub async fn delete_comment(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(id): Path<CommentId>,
) -> Result<StatusCode, ApiError> {
    state.blog.delete_comment(id, &viewer).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn like_comment(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(id): Path<CommentId>,
) -> Result<Json<LikeBody>, ApiError> {
    Ok(Json(
        state.blog.set_comment_like(id, &viewer, true).await?.into(),
    ))
}

pub async fn unlike_comment(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(id): Path<CommentId>,
) -> Result<Json<LikeBody>, ApiError> {
    Ok(Json(
        state
            .blog
            .set_comment_like(id, &viewer, false)
            .await?
            .into(),
    ))
}

// ---- editor --------------------------------------------------------------------------------

pub async fn admin_posts(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Query(q): Query<AdminPostQuery>,
) -> Result<Json<Vec<PostBody>>, ApiError> {
    let status = match q.status.as_deref().filter(|s| !s.is_empty()) {
        None => None,
        Some(s) => Some(
            PostStatus::parse(s)
                .map_err(|m| ApiError::new(StatusCode::BAD_REQUEST, "bad_request", m))?,
        ),
    };
    let filter = PostFilter {
        category: q.category,
        query: q.q.filter(|s| !s.trim().is_empty()),
        status,
    };
    let posts = state.blog.admin_posts(&viewer, filter).await?;
    Ok(Json(posts.into_iter().map(Into::into).collect()))
}

pub async fn admin_post(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Path(id): Path<PostId>,
) -> Result<Json<PostBody>, ApiError> {
    Ok(Json(state.blog.admin_post(&viewer, id).await?.into()))
}

pub async fn create_post(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    ApiJson(body): ApiJson<UpsertPostRequest>,
) -> Result<(StatusCode, Json<PostBody>), ApiError> {
    let post = state.blog.create_post(&viewer, body.input()).await?;
    Ok((StatusCode::CREATED, Json(post.into())))
}

pub async fn update_post(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Path(id): Path<PostId>,
    ApiJson(body): ApiJson<UpsertPostRequest>,
) -> Result<Json<PostBody>, ApiError> {
    Ok(Json(
        state
            .blog
            .update_post(&viewer, id, body.input())
            .await?
            .into(),
    ))
}

pub async fn delete_post(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Path(id): Path<PostId>,
) -> Result<StatusCode, ApiError> {
    state.blog.delete_post(&viewer, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn create_category(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    ApiJson(body): ApiJson<CategoryRequest>,
) -> Result<(StatusCode, Json<CategoryBody>), ApiError> {
    let category = state.blog.create_category(&viewer, &body.name).await?;
    Ok((StatusCode::CREATED, Json(category.into())))
}

pub async fn rename_category(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Path(id): Path<CategoryId>,
    ApiJson(body): ApiJson<CategoryRequest>,
) -> Result<Json<CategoryBody>, ApiError> {
    Ok(Json(
        state
            .blog
            .rename_category(&viewer, id, &body.name)
            .await?
            .into(),
    ))
}

pub async fn delete_category(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Path(id): Path<CategoryId>,
) -> Result<StatusCode, ApiError> {
    state.blog.delete_category(&viewer, id).await?;
    Ok(StatusCode::NO_CONTENT)
}
