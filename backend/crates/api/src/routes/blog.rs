//! /api/v1/blog/* (public reads; comments and likes need a session) and
//! /api/v1/admin/blog/* (the editor). JSON matches `src/lib/api/types.ts`.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use axum_extra::extract::CookieJar;
use chrono::{DateTime, SecondsFormat, Utc};
use portfolio_application::blog::{
    AuthorRef, Category, CategoryRef, CommentInput, CommentView, LikeState, PostDetail, PostFilter,
    PostLink, PostPage, PostRecord, PostSummary, PublicProfile, RepostPage, RepostState, Series,
    SeriesPart, SeriesRef,
};
use portfolio_application::ports::Session;
use portfolio_application::{AppError, InfraError};
use portfolio_domain::blog::{
    CategoryId, CommentId, FeedRequest, PostId, PostInput, PostStatus, SeriesId, ShareChannel,
};
use portfolio_domain::post_media::{MediaInput, PostMedia};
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
pub struct ParentBody {
    id: CategoryId,
    name: String,
}

#[derive(Serialize)]
pub struct CategoryBody {
    id: CategoryId,
    name: String,
    /// Categories list: the parent's id for a sub-category.
    #[serde(skip_serializing_if = "Option::is_none")]
    parent_id: Option<Option<CategoryId>>,
    /// On a post: the parent category, when this is a sub-category.
    #[serde(skip_serializing_if = "Option::is_none")]
    parent: Option<Option<ParentBody>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    post_count: Option<u64>,
}

impl From<Category> for CategoryBody {
    fn from(c: Category) -> Self {
        Self {
            id: c.id,
            name: c.name,
            parent_id: Some(c.parent_id),
            parent: None,
            post_count: Some(c.post_count),
        }
    }
}

impl From<CategoryRef> for CategoryBody {
    fn from(c: CategoryRef) -> Self {
        Self {
            id: c.id,
            name: c.name,
            parent_id: None,
            parent: Some(c.parent.map(|p| ParentBody {
                id: p.id,
                name: p.name,
            })),
            post_count: None,
        }
    }
}

#[derive(Serialize)]
pub struct MediaBody {
    kind: &'static str,
    url: String,
    width: Option<u32>,
    height: Option<u32>,
    alt: Option<String>,
}

impl From<PostMedia> for MediaBody {
    fn from(m: PostMedia) -> Self {
        Self {
            kind: m.kind.as_str(),
            url: m.url,
            width: m.width,
            height: m.height,
            alt: m.alt,
        }
    }
}

#[derive(Serialize)]
pub struct SeriesRefBody {
    id: SeriesId,
    title: String,
    part_label: &'static str,
    position: Option<u16>,
}

impl From<SeriesRef> for SeriesRefBody {
    fn from(s: SeriesRef) -> Self {
        Self {
            id: s.id,
            title: s.title,
            part_label: s.part_label.as_str(),
            position: s.position,
        }
    }
}

#[derive(Serialize)]
pub struct SeriesBody {
    id: SeriesId,
    title: String,
    part_label: &'static str,
    description: Option<String>,
    post_count: u64,
}

impl From<Series> for SeriesBody {
    fn from(s: Series) -> Self {
        Self {
            id: s.id,
            title: s.title,
            part_label: s.part_label.as_str(),
            description: s.description,
            post_count: s.post_count,
        }
    }
}

#[derive(Serialize)]
pub struct SeriesPartBody {
    id: PostId,
    slug: String,
    title: String,
    position: Option<u16>,
}

impl From<SeriesPart> for SeriesPartBody {
    fn from(p: SeriesPart) -> Self {
        Self {
            id: p.id,
            slug: p.slug,
            title: p.title,
            position: p.position,
        }
    }
}

#[derive(Serialize)]
pub struct SummaryBody {
    id: PostId,
    slug: String,
    title: String,
    image: Option<String>,
    media: Vec<MediaBody>,
    description: Option<String>,
    category: Option<CategoryBody>,
    series: Option<SeriesRefBody>,
    author: AuthorBody,
    published_at: String,
    featured: bool,
    featured_rank: Option<u16>,
    like_count: u64,
    comment_count: u64,
    share_count: u64,
    repost_count: u64,
    view_count: u64,
}

impl From<PostSummary> for SummaryBody {
    fn from(p: PostSummary) -> Self {
        Self {
            featured: p.featured(),
            id: p.id,
            slug: p.slug,
            title: p.title,
            image: p.image,
            media: p.media.into_iter().map(Into::into).collect(),
            description: p.description,
            category: p.category.map(Into::into),
            series: p.series.map(Into::into),
            author: p.author.into(),
            published_at: iso(p.published_at),
            featured_rank: p.featured_rank,
            like_count: p.like_count,
            comment_count: p.comment_count,
            share_count: p.share_count,
            repost_count: p.repost_count,
            view_count: p.view_count,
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
    reposted_by_me: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    previous: Option<Option<LinkBody>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    next: Option<Option<LinkBody>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    series_parts: Option<Vec<SeriesPartBody>>,
}

impl From<PostRecord> for PostBody {
    fn from(p: PostRecord) -> Self {
        Self {
            summary: p.summary.into(),
            content: p.content,
            status: p.status.as_str(),
            updated_at: p.updated_at.map(iso),
            liked_by_me: p.liked_by_me,
            reposted_by_me: p.reposted_by_me,
            previous: None,
            next: None,
            series_parts: None,
        }
    }
}

impl From<PostDetail> for PostBody {
    fn from(d: PostDetail) -> Self {
        Self {
            previous: Some(d.previous.map(Into::into)),
            next: Some(d.next.map(Into::into)),
            series_parts: Some(d.series_parts.into_iter().map(Into::into).collect()),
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
    /// Carousel slides in order (one newest post when nothing is featured).
    items: Vec<SummaryBody>,
}

#[derive(Serialize)]
pub struct RepostBody {
    repost_count: u64,
    reposted_by_me: bool,
}

impl From<RepostState> for RepostBody {
    fn from(r: RepostState) -> Self {
        Self {
            repost_count: r.repost_count,
            reposted_by_me: r.reposted_by_me,
        }
    }
}

#[derive(Serialize)]
pub struct ProfileBody {
    id: String,
    name: String,
    username: String,
    profile_pic: Option<String>,
    bio: Option<String>,
    role: &'static str,
    joined_at: String,
    repost_count: u64,
}

impl From<PublicProfile> for ProfileBody {
    fn from(p: PublicProfile) -> Self {
        Self {
            id: p.id.to_string(),
            name: p.name,
            username: p.username,
            profile_pic: p.profile_pic,
            bio: p.bio,
            role: p.role.as_str(),
            joined_at: iso(p.joined_at),
            repost_count: p.repost_count,
        }
    }
}

#[derive(Serialize)]
pub struct RepostItemBody {
    reposted_at: String,
    post: SummaryBody,
}

#[derive(Serialize)]
pub struct RepostPageBody {
    items: Vec<RepostItemBody>,
    next_cursor: Option<String>,
}

impl From<RepostPage> for RepostPageBody {
    fn from(p: RepostPage) -> Self {
        Self {
            items: p
                .items
                .into_iter()
                .map(|r| RepostItemBody {
                    reposted_at: iso(r.reposted_at),
                    post: r.post.into(),
                })
                .collect(),
            next_cursor: p.next_cursor.map(|c| c.encode()),
        }
    }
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
pub struct MediaRequest {
    kind: String,
    url: String,
    #[serde(default)]
    width: Option<u32>,
    #[serde(default)]
    height: Option<u32>,
    #[serde(default)]
    alt: Option<String>,
}

#[derive(Deserialize)]
pub struct UpsertPostRequest {
    title: String,
    #[serde(default)]
    media: Vec<MediaRequest>,
    #[serde(default)]
    category_id: Option<CategoryId>,
    #[serde(default)]
    series_id: Option<SeriesId>,
    #[serde(default)]
    series_position: Option<i64>,
    #[serde(default)]
    description: Option<String>,
    content: String,
    status: String,
    #[serde(default)]
    featured: bool,
}

impl UpsertPostRequest {
    fn media(&self) -> Vec<MediaInput> {
        self.media
            .iter()
            .map(|m| MediaInput {
                kind: m.kind.clone(),
                url: m.url.clone(),
                width: m.width,
                height: m.height,
                alt: m.alt.clone(),
            })
            .collect()
    }

    fn input<'a>(&'a self, media: &'a [MediaInput]) -> PostInput<'a> {
        PostInput {
            title: &self.title,
            media,
            category_id: self.category_id,
            series_id: self.series_id,
            series_position: self.series_position,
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
    #[serde(default)]
    parent_id: Option<CategoryId>,
}

#[derive(Deserialize)]
pub struct SeriesRequest {
    title: String,
    part_label: String,
    #[serde(default)]
    description: Option<String>,
}

#[derive(Deserialize)]
pub struct FeaturedRequest {
    post_ids: Vec<PostId>,
}

#[derive(Deserialize)]
pub struct CursorQuery {
    cursor: Option<String>,
    limit: Option<u32>,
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

/// The /blog carousel, in order (empty when nothing is published).
pub async fn featured(State(state): State<AppState>) -> Result<Json<FeaturedBody>, ApiError> {
    let posts = state.blog.featured().await?;
    Ok(Json(FeaturedBody {
        items: posts.into_iter().map(Into::into).collect(),
    }))
}

pub async fn series(State(state): State<AppState>) -> Result<Json<Vec<SeriesBody>>, ApiError> {
    let series = state.blog.series().await?;
    Ok(Json(series.into_iter().map(Into::into).collect()))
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
fn reader_key(label: &[u8], viewer: Option<&Session>, reader: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(label);
    match viewer {
        Some(session) => hasher.update(format!("u:{}", session.user_id)),
        None => hasher.update(format!("r:{reader}")),
    }
    hex::encode(hasher.finalize())
}

fn sharer_key(viewer: Option<&Session>, reader: &str) -> String {
    reader_key(b"wannasingh/share/v1\0", viewer, reader)
}

/// The signed-in user needs no cookie; anyone else gets (or keeps) the reader cookie.
fn reader_id(
    state: &AppState,
    viewer: Option<&Session>,
    jar: CookieJar,
) -> Result<(CookieJar, String), ApiError> {
    match viewer {
        Some(_) => Ok((jar, String::new())),
        None => Ok(state
            .cookies
            .reader(jar)
            .map_err(|e| AppError::Infra(InfraError::new("random", e.to_string())))?),
    }
}

#[derive(Serialize)]
pub struct ViewBody {
    view_count: u64,
}

/// Public: count a read of a published post, once per reader per day.
pub async fn view(
    State(state): State<AppState>,
    MaybeSignedIn(viewer): MaybeSignedIn,
    jar: CookieJar,
    Path(slug): Path<String>,
) -> Result<(CookieJar, Json<ViewBody>), ApiError> {
    let id = state.blog.post_id_for_slug(&slug).await?;
    let (jar, reader) = reader_id(&state, viewer.as_ref(), jar)?;
    let key = reader_key(b"wannasingh/view/v1\0", viewer.as_ref(), &reader);
    let view_count = state.blog.record_view(id, &key).await?;
    Ok((jar, Json(ViewBody { view_count })))
}

pub async fn repost(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(slug): Path<String>,
) -> Result<Json<RepostBody>, ApiError> {
    let id = state.blog.post_id_for_slug(&slug).await?;
    Ok(Json(state.blog.set_repost(id, &viewer, true).await?.into()))
}

pub async fn unrepost(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(slug): Path<String>,
) -> Result<Json<RepostBody>, ApiError> {
    let id = state.blog.post_id_for_slug(&slug).await?;
    Ok(Json(
        state.blog.set_repost(id, &viewer, false).await?.into(),
    ))
}

/// Public profile: name, bio and how many posts they reposted.
pub async fn profile(
    State(state): State<AppState>,
    Path(username): Path<String>,
) -> Result<Json<ProfileBody>, ApiError> {
    Ok(Json(state.blog.profile(&username).await?.into()))
}

pub async fn profile_reposts(
    State(state): State<AppState>,
    Path(username): Path<String>,
    Query(q): Query<CursorQuery>,
) -> Result<Json<RepostPageBody>, ApiError> {
    let page = state
        .blog
        .reposts(&username, FeedRequest::new(q.cursor.as_deref(), q.limit))
        .await?;
    Ok(Json(page.into()))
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
    let (jar, reader) = reader_id(&state, viewer.as_ref(), jar)?;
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
    let media = body.media();
    let post = state.blog.create_post(&viewer, body.input(&media)).await?;
    Ok((StatusCode::CREATED, Json(post.into())))
}

pub async fn update_post(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Path(id): Path<PostId>,
    ApiJson(body): ApiJson<UpsertPostRequest>,
) -> Result<Json<PostBody>, ApiError> {
    let media = body.media();
    Ok(Json(
        state
            .blog
            .update_post(&viewer, id, body.input(&media))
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
    let category = state
        .blog
        .create_category(&viewer, &body.name, body.parent_id)
        .await?;
    Ok((StatusCode::CREATED, Json(category.into())))
}

pub async fn update_category(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Path(id): Path<CategoryId>,
    ApiJson(body): ApiJson<CategoryRequest>,
) -> Result<StatusCode, ApiError> {
    state
        .blog
        .update_category(&viewer, id, &body.name, body.parent_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Sets the carousel (first id = first slide) and answers with it as /blog will show it.
pub async fn set_featured(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    ApiJson(body): ApiJson<FeaturedRequest>,
) -> Result<Json<FeaturedBody>, ApiError> {
    let posts = state.blog.set_featured(&viewer, &body.post_ids).await?;
    Ok(Json(FeaturedBody {
        items: posts.into_iter().map(Into::into).collect(),
    }))
}

#[derive(Serialize)]
pub struct CreatedBody {
    id: i64,
}

pub async fn create_series(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    ApiJson(body): ApiJson<SeriesRequest>,
) -> Result<(StatusCode, Json<CreatedBody>), ApiError> {
    let id = state
        .blog
        .create_series(
            &viewer,
            &body.title,
            &body.part_label,
            body.description.as_deref(),
        )
        .await?;
    Ok((StatusCode::CREATED, Json(CreatedBody { id })))
}

pub async fn update_series(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Path(id): Path<SeriesId>,
    ApiJson(body): ApiJson<SeriesRequest>,
) -> Result<StatusCode, ApiError> {
    state
        .blog
        .update_series(
            &viewer,
            id,
            &body.title,
            &body.part_label,
            body.description.as_deref(),
        )
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_series(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Path(id): Path<SeriesId>,
) -> Result<StatusCode, ApiError> {
    state.blog.delete_series(&viewer, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_category(
    State(state): State<AppState>,
    Admin(viewer): Admin,
    Path(id): Path<CategoryId>,
) -> Result<StatusCode, ApiError> {
    state.blog.delete_category(&viewer, id).await?;
    Ok(StatusCode::NO_CONTENT)
}
