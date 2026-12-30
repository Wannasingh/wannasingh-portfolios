//! Blog use cases: reading posts, likes, comment threads, and the editor's post/category admin.

use std::collections::HashSet;
use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use portfolio_domain::blog::{
    is_valid_slug, parse_category_name, parse_comment_text, post_slug, CategoryId, CommentId,
    FeedCursor, FeedRequest, PartLabel, PostDraft, PostId, PostInput, PostStatus, SeriesDraft,
    SeriesId, ShareChannel,
};
use portfolio_domain::media::{media_keys_in, MediaKey};
use portfolio_domain::post_media::{MediaItemKind, PostMedia};
use portfolio_domain::{FieldErrors, Role, UserId};

use crate::error::{AppError, InfraError};
use crate::jobs::{Job, JobHandler, JobQueue};
use crate::media::MediaStorage;
use crate::ports::Session;

// ---- read models ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthorRef {
    pub id: UserId,
    pub name: String,
    pub username: String,
    pub profile_pic: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Category {
    pub id: CategoryId,
    pub name: String,
    /// Set for a sub-category (one level deep).
    pub parent_id: Option<CategoryId>,
    /// A top-level category counts its sub-categories' posts too.
    pub post_count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CategoryRef {
    pub id: CategoryId,
    pub name: String,
    /// The top-level category when this is a sub-category.
    pub parent: Option<ParentCategory>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParentCategory {
    pub id: CategoryId,
    pub name: String,
}

/// The series a post belongs to and its part number.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SeriesRef {
    pub id: SeriesId,
    pub title: String,
    pub part_label: PartLabel,
    pub position: Option<u16>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Series {
    pub id: SeriesId,
    pub title: String,
    pub part_label: PartLabel,
    pub description: Option<String>,
    /// Published parts.
    pub post_count: u64,
}

/// One published part of a series, for the post page's navigation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SeriesPart {
    pub id: PostId,
    pub slug: String,
    pub title: String,
    pub position: Option<u16>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostSummary {
    pub id: PostId,
    /// Public URL key (`/blog/<slug>`); unguessable, so posts cannot be enumerated.
    pub slug: String,
    pub title: String,
    /// The first image of `media` (cards, link previews).
    pub image: Option<String>,
    pub media: Vec<PostMedia>,
    pub description: Option<String>,
    pub category: Option<CategoryRef>,
    pub series: Option<SeriesRef>,
    pub author: AuthorRef,
    pub published_at: DateTime<Utc>,
    /// Place in the /blog carousel (1 = first slide); `None` = not featured.
    pub featured_rank: Option<u16>,
    pub like_count: u64,
    pub comment_count: u64,
    pub share_count: u64,
    pub repost_count: u64,
    pub view_count: u64,
}

impl PostSummary {
    pub fn featured(&self) -> bool {
        self.featured_rank.is_some()
    }

    /// The cursor that continues a feed after this post.
    pub fn cursor(&self) -> FeedCursor {
        FeedCursor {
            published_at: self.published_at,
            id: self.id,
        }
    }
}

/// A post as stored, whatever its status.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostRecord {
    pub summary: PostSummary,
    pub content: String,
    pub status: PostStatus,
    pub updated_at: Option<DateTime<Utc>>,
    pub liked_by_me: bool,
    pub reposted_by_me: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostLink {
    pub id: PostId,
    pub slug: String,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostDetail {
    pub post: PostRecord,
    pub previous: Option<PostLink>,
    pub next: Option<PostLink>,
    /// Every published part of the post's series, in order (empty outside a series).
    pub series_parts: Vec<SeriesPart>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostPage {
    pub items: Vec<PostSummary>,
    /// Present while more posts follow; pass it back as `cursor`.
    pub next_cursor: Option<FeedCursor>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LikeState {
    pub like_count: u64,
    pub liked_by_me: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RepostState {
    pub repost_count: u64,
    pub reposted_by_me: bool,
}

/// What anyone can see about a person.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PublicProfile {
    pub id: UserId,
    pub name: String,
    pub username: String,
    pub profile_pic: Option<String>,
    pub bio: Option<String>,
    pub role: Role,
    pub joined_at: DateTime<Utc>,
    pub repost_count: u64,
}

/// A post someone reposted, with when.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Repost {
    pub reposted_at: DateTime<Utc>,
    pub post: PostSummary,
}

impl Repost {
    pub fn cursor(&self) -> FeedCursor {
        FeedCursor {
            published_at: self.reposted_at,
            id: self.post.id,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RepostPage {
    pub items: Vec<Repost>,
    pub next_cursor: Option<FeedCursor>,
}

/// A comment row with its author and like state for the viewer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommentRecord {
    pub id: CommentId,
    pub post_id: PostId,
    pub parent_id: Option<CommentId>,
    pub author: AuthorRef,
    pub text: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: Option<DateTime<Utc>>,
    pub deleted: bool,
    pub like_count: u64,
    pub liked_by_me: bool,
}

/// A comment as the reader sees it. Deleted comments keep their place in a thread
/// but lose text and author.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommentView {
    pub id: CommentId,
    pub parent_id: Option<CommentId>,
    pub text: Option<String>,
    pub author: Option<AuthorRef>,
    pub created_at: DateTime<Utc>,
    pub edited: bool,
    pub deleted: bool,
    pub like_count: u64,
    pub liked_by_me: bool,
    pub can_edit: bool,
    pub can_delete: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PostFilter {
    pub category: Option<CategoryId>,
    /// Matched against title and description, case- and accent-insensitive.
    pub query: Option<String>,
    /// Admin lists only; public lists always mean published.
    pub status: Option<PostStatus>,
}

// ---- port ----------------------------------------------------------------------------------

#[derive(Debug, thiserror::Error)]
pub enum CategoryWriteError {
    #[error("category name already exists")]
    DuplicateName,
    /// The parent is missing or is itself a sub-category, or the category has children.
    #[error("not a valid parent category")]
    BadParent,
    #[error(transparent)]
    Infra(#[from] InfraError),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CategoryDeleted {
    Deleted,
    Missing,
    HasSubcategories,
}

#[derive(Debug, thiserror::Error)]
pub enum PostWriteError {
    /// Another post already holds this part number in the series.
    #[error("series position taken")]
    SeriesPositionTaken,
    #[error(transparent)]
    Infra(#[from] InfraError),
}

#[derive(Debug, thiserror::Error)]
pub enum SeriesWriteError {
    #[error("series title already exists")]
    DuplicateTitle,
    #[error(transparent)]
    Infra(#[from] InfraError),
}

#[async_trait]
pub trait BlogRepository: Send + Sync {
    async fn categories(&self) -> Result<Vec<Category>, InfraError>;
    async fn category_exists(&self, id: CategoryId) -> Result<bool, InfraError>;
    async fn create_category(
        &self,
        name: &str,
        parent: Option<CategoryId>,
    ) -> Result<CategoryId, CategoryWriteError>;
    async fn update_category(
        &self,
        id: CategoryId,
        name: &str,
        parent: Option<CategoryId>,
    ) -> Result<bool, CategoryWriteError>;
    async fn delete_category(&self, id: CategoryId) -> Result<CategoryDeleted, InfraError>;

    async fn series_list(&self) -> Result<Vec<Series>, InfraError>;
    async fn series_exists(&self, id: SeriesId) -> Result<bool, InfraError>;
    async fn create_series(&self, draft: &SeriesDraft) -> Result<SeriesId, SeriesWriteError>;
    async fn update_series(
        &self,
        id: SeriesId,
        draft: &SeriesDraft,
    ) -> Result<bool, SeriesWriteError>;
    async fn delete_series(&self, id: SeriesId) -> Result<bool, InfraError>;
    async fn series_parts(&self, id: SeriesId) -> Result<Vec<SeriesPart>, InfraError>;

    /// Published posts newest first, after `after`, at most `limit` rows.
    async fn published_posts(
        &self,
        filter: &PostFilter,
        after: Option<FeedCursor>,
        limit: u32,
    ) -> Result<Vec<PostSummary>, InfraError>;
    /// The carousel: featured published posts in order, else the newest published post.
    async fn featured_posts(&self) -> Result<Vec<PostSummary>, InfraError>;
    /// Replaces the carousel order (first id = first slide). Returns how many are featured.
    async fn set_featured_order(&self, ids: &[PostId]) -> Result<u32, InfraError>;
    async fn all_posts(&self, filter: &PostFilter) -> Result<Vec<PostRecord>, InfraError>;
    async fn post(
        &self,
        id: PostId,
        viewer: Option<UserId>,
    ) -> Result<Option<PostRecord>, InfraError>;
    /// Older and newer published neighbours of a published post.
    async fn neighbours(
        &self,
        id: PostId,
    ) -> Result<(Option<PostLink>, Option<PostLink>), InfraError>;
    async fn post_id_by_slug(&self, slug: &str) -> Result<Option<PostId>, InfraError>;
    /// Writes the post and its media together.
    async fn insert_post(
        &self,
        author: UserId,
        draft: &PostDraft,
        slug: &str,
    ) -> Result<PostId, PostWriteError>;
    /// `slug` replaces the current one when given (drafts only: published URLs never change).
    async fn update_post(
        &self,
        id: PostId,
        draft: &PostDraft,
        slug: Option<&str>,
    ) -> Result<bool, PostWriteError>;
    async fn delete_post(&self, id: PostId) -> Result<bool, InfraError>;
    /// Back to draft and out of the carousel.
    async fn unpublish_post(&self, id: PostId) -> Result<bool, InfraError>;
    /// True while any post (cover or body) or profile still points at this upload.
    async fn media_referenced(&self, key: &MediaKey) -> Result<bool, InfraError>;
    async fn set_post_like(
        &self,
        post: PostId,
        user: UserId,
        liked: bool,
    ) -> Result<LikeState, InfraError>;
    /// Records one share (idempotent per sharer + channel) and returns the post's total.
    async fn record_share(
        &self,
        post: PostId,
        sharer: &str,
        channel: ShareChannel,
    ) -> Result<u64, InfraError>;
    /// Counts one view per viewer per day; returns the post's total.
    async fn record_view(&self, post: PostId, viewer: &str) -> Result<u64, InfraError>;
    async fn set_repost(
        &self,
        post: PostId,
        user: UserId,
        on: bool,
    ) -> Result<RepostState, InfraError>;
    async fn public_profile(&self, username: &str) -> Result<Option<PublicProfile>, InfraError>;
    /// Published posts a person reposted, newest repost first.
    async fn user_reposts(
        &self,
        user: UserId,
        after: Option<FeedCursor>,
        limit: u32,
    ) -> Result<Vec<Repost>, InfraError>;

    async fn comments(
        &self,
        post: PostId,
        viewer: Option<UserId>,
    ) -> Result<Vec<CommentRecord>, InfraError>;
    async fn comment(
        &self,
        id: CommentId,
        viewer: Option<UserId>,
    ) -> Result<Option<CommentRecord>, InfraError>;
    async fn insert_comment(
        &self,
        post: PostId,
        parent: Option<CommentId>,
        author: UserId,
        text: &str,
    ) -> Result<CommentId, InfraError>;
    async fn update_comment(&self, id: CommentId, text: &str) -> Result<(), InfraError>;
    async fn soft_delete_comment(&self, id: CommentId) -> Result<(), InfraError>;
    async fn set_comment_like(
        &self,
        comment: CommentId,
        user: UserId,
        liked: bool,
    ) -> Result<LikeState, InfraError>;
}

// ---- rules (pure, unit-tested) -------------------------------------------------------------

/// Cuts a `limit + 1` row fetch to one page and derives the next cursor.
pub fn feed_page(mut rows: Vec<PostSummary>, limit: u32) -> PostPage {
    let limit = usize::try_from(limit).unwrap_or(usize::MAX);
    let more = rows.len() > limit;
    rows.truncate(limit);
    PostPage {
        next_cursor: if more {
            rows.last().map(PostSummary::cursor)
        } else {
            None
        },
        items: rows,
    }
}

fn is_admin(viewer: Option<&Session>) -> bool {
    viewer.is_some_and(|s| s.role == Role::Admin)
}

/// Drafts exist only for admins.
fn visible(post: &PostRecord, viewer: Option<&Session>) -> bool {
    post.status == PostStatus::Published || is_admin(viewer)
}

/// The reader's view of a post's comments: deleted comments without live replies are
/// dropped; deleted ones that still have replies stay as placeholders.
pub fn comment_views(records: Vec<CommentRecord>, viewer: Option<&Session>) -> Vec<CommentView> {
    let live_parents: HashSet<CommentId> = records
        .iter()
        .filter(|c| !c.deleted)
        .filter_map(|c| c.parent_id)
        .collect();
    records
        .into_iter()
        .filter(|c| !c.deleted || live_parents.contains(&c.id))
        .map(|c| view(c, viewer))
        .collect()
}

fn view(c: CommentRecord, viewer: Option<&Session>) -> CommentView {
    let own = viewer.is_some_and(|s| s.user_id == c.author.id);
    CommentView {
        id: c.id,
        parent_id: c.parent_id,
        text: (!c.deleted).then_some(c.text),
        author: (!c.deleted).then_some(c.author),
        created_at: c.created_at,
        edited: !c.deleted && c.updated_at.is_some(),
        deleted: c.deleted,
        like_count: c.like_count,
        liked_by_me: c.liked_by_me,
        can_edit: own && !c.deleted,
        can_delete: !c.deleted && (own || is_admin(viewer)),
    }
}

/// Replies are one level deep: a reply to a reply joins its thread root.
pub fn thread_root(parent: &CommentRecord) -> CommentId {
    parent.parent_id.unwrap_or(parent.id)
}

// ---- service -------------------------------------------------------------------------------

#[derive(Clone)]
pub struct BlogService {
    repo: Arc<dyn BlogRepository>,
    /// Removes uploads a post stopped using; `None` when no bucket is configured.
    media: Option<Arc<dyn MediaStorage>>,
    /// PF-11: where that clean-up is queued; `None` runs it during the request.
    jobs: Option<Arc<dyn JobQueue>>,
}

fn new_slug(title: &str) -> String {
    post_slug(title, &uuid::Uuid::new_v4().simple().to_string())
}

/// Uploads referenced by a post's gallery and body.
fn media_of(post: &PostRecord) -> Vec<MediaKey> {
    let mut text = String::new();
    for item in post
        .summary
        .media
        .iter()
        .filter(|m| m.kind != MediaItemKind::YouTube)
    {
        text.push_str(&item.url);
        text.push('\n');
    }
    text.push_str(&post.content);
    media_keys_in(&text)
}

/// Most slides the carousel shows.
pub const MAX_FEATURED: usize = 8;

/// Checks a carousel order: at most eight distinct ids.
pub fn featured_order(ids: &[PostId]) -> Result<Vec<PostId>, FieldErrors> {
    if ids.len() > MAX_FEATURED {
        return Err(FieldErrors::single(
            "post_ids",
            format!("The carousel holds at most {MAX_FEATURED} posts"),
        ));
    }
    let mut seen = HashSet::new();
    if !ids.iter().all(|id| seen.insert(*id)) {
        return Err(FieldErrors::single(
            "post_ids",
            "A post can appear only once",
        ));
    }
    Ok(ids.to_vec())
}

/// Cuts a `limit + 1` repost fetch to one page.
pub fn repost_page(mut rows: Vec<Repost>, limit: u32) -> RepostPage {
    let limit = usize::try_from(limit).unwrap_or(usize::MAX);
    let more = rows.len() > limit;
    rows.truncate(limit);
    RepostPage {
        next_cursor: if more {
            rows.last().map(Repost::cursor)
        } else {
            None
        },
        items: rows,
    }
}

pub struct CommentInput<'a> {
    pub text: &'a str,
    pub parent_id: Option<CommentId>,
}

impl BlogService {
    pub fn new(repo: Arc<dyn BlogRepository>) -> Self {
        Self {
            repo,
            media: None,
            jobs: None,
        }
    }

    pub fn with_jobs(mut self, jobs: Option<Arc<dyn JobQueue>>) -> Self {
        self.jobs = jobs;
        self
    }

    pub fn with_media(mut self, media: Option<Arc<dyn MediaStorage>>) -> Self {
        self.media = media;
        self
    }

    /// Public routes name posts by slug only. Malformed slugs never reach SQL.
    pub async fn post_id_for_slug(&self, slug: &str) -> Result<PostId, AppError> {
        if !is_valid_slug(slug) {
            return Err(AppError::NotFound);
        }
        self.repo
            .post_id_by_slug(slug)
            .await?
            .ok_or(AppError::NotFound)
    }

    /// Deletes uploads the old version used that nothing references any more. Queued when
    /// a job queue is configured (retried there on failure); otherwise, or when the queue
    /// refuses it, run now. Never fails the edit.
    async fn release_media(&self, before: &[MediaKey], after: &[MediaKey]) {
        if self.media.is_none() {
            return;
        }
        let keys: Vec<MediaKey> = before
            .iter()
            .filter(|k| !after.contains(k))
            .cloned()
            .collect();
        if keys.is_empty() {
            return;
        }
        let job = Job::ReleaseMedia { keys };
        if let Some(queue) = &self.jobs {
            match queue.enqueue(&job).await {
                Ok(()) => return,
                Err(e) => {
                    tracing::warn!(error = %e, "job queue refused the clean-up; running it now")
                }
            }
        }
        if let Err(e) = self.release_now(&job).await {
            tracing::warn!(error = %e, "media clean-up failed");
        }
    }

    /// Runs a release job; the first failure stops it (the job is safe to run again).
    async fn release_now(&self, job: &Job) -> Result<(), AppError> {
        let Job::ReleaseMedia { keys } = job;
        let Some(storage) = &self.media else {
            return Ok(());
        };
        for key in keys {
            if self.repo.media_referenced(key).await? {
                continue;
            }
            storage.delete(key).await?;
            tracing::info!(key = key.as_str(), "unused media deleted");
        }
        Ok(())
    }

    pub async fn categories(&self) -> Result<Vec<Category>, AppError> {
        Ok(self.repo.categories().await?)
    }

    pub async fn posts(
        &self,
        mut filter: PostFilter,
        request: FeedRequest,
    ) -> Result<PostPage, AppError> {
        filter.status = Some(PostStatus::Published);
        filter.query = filter
            .query
            .map(|q| q.trim().chars().take(100).collect())
            .filter(|q: &String| !q.is_empty());
        // One extra row says whether another page follows.
        let rows = self
            .repo
            .published_posts(&filter, request.after, request.limit + 1)
            .await?;
        Ok(feed_page(rows, request.limit))
    }

    /// The /blog carousel, in order.
    pub async fn featured(&self) -> Result<Vec<PostSummary>, AppError> {
        Ok(self.repo.featured_posts().await?)
    }

    pub async fn post(&self, id: PostId, viewer: Option<&Session>) -> Result<PostDetail, AppError> {
        let post = self.visible_post(id, viewer).await?;
        // Neighbours and series parts do not depend on each other: read them together.
        let neighbours = async {
            if post.status == PostStatus::Published {
                self.repo.neighbours(id).await
            } else {
                Ok((None, None))
            }
        };
        let parts = async {
            match &post.summary.series {
                Some(series) => self.repo.series_parts(series.id).await,
                None => Ok(Vec::new()),
            }
        };
        let ((previous, next), series_parts) =
            futures_util::future::try_join(neighbours, parts).await?;
        Ok(PostDetail {
            post,
            previous,
            next,
            series_parts,
        })
    }

    pub async fn series(&self) -> Result<Vec<Series>, AppError> {
        Ok(self.repo.series_list().await?)
    }

    /// Anyone reading a published post counts once a day. `viewer` is an opaque hashed key.
    pub async fn record_view(&self, id: PostId, viewer: &str) -> Result<u64, AppError> {
        match self.repo.post(id, None).await? {
            Some(post) if post.status == PostStatus::Published => {}
            _ => return Err(AppError::NotFound),
        }
        Ok(self.repo.record_view(id, viewer).await?)
    }

    pub async fn set_repost(
        &self,
        id: PostId,
        viewer: &Session,
        on: bool,
    ) -> Result<RepostState, AppError> {
        self.published_post(id, viewer).await?;
        Ok(self.repo.set_repost(id, viewer.user_id, on).await?)
    }

    pub async fn profile(&self, username: &str) -> Result<PublicProfile, AppError> {
        let username = username.trim();
        if username.is_empty() || username.len() > 50 {
            return Err(AppError::NotFound);
        }
        self.repo
            .public_profile(username)
            .await?
            .ok_or(AppError::NotFound)
    }

    pub async fn reposts(
        &self,
        username: &str,
        request: FeedRequest,
    ) -> Result<RepostPage, AppError> {
        let profile = self.profile(username).await?;
        let rows = self
            .repo
            .user_reposts(profile.id, request.after, request.limit + 1)
            .await?;
        Ok(repost_page(rows, request.limit))
    }

    async fn visible_post(
        &self,
        id: PostId,
        viewer: Option<&Session>,
    ) -> Result<PostRecord, AppError> {
        match self.repo.post(id, viewer.map(|s| s.user_id)).await? {
            Some(post) if visible(&post, viewer) => Ok(post),
            _ => Err(AppError::NotFound),
        }
    }

    /// Likes and comments only on published posts.
    async fn published_post(&self, id: PostId, viewer: &Session) -> Result<PostRecord, AppError> {
        match self.repo.post(id, Some(viewer.user_id)).await? {
            Some(post) if post.status == PostStatus::Published => Ok(post),
            _ => Err(AppError::NotFound),
        }
    }

    pub async fn set_post_like(
        &self,
        id: PostId,
        viewer: &Session,
        liked: bool,
    ) -> Result<LikeState, AppError> {
        self.published_post(id, viewer).await?;
        Ok(self.repo.set_post_like(id, viewer.user_id, liked).await?)
    }

    /// Anyone may share a published post. `sharer` is an opaque, already-hashed key for the
    /// reader (signed-in user or anonymous cookie), so one reader counts once per channel.
    pub async fn record_share(
        &self,
        id: PostId,
        sharer: &str,
        channel: ShareChannel,
    ) -> Result<u64, AppError> {
        match self.repo.post(id, None).await? {
            Some(post) if post.status == PostStatus::Published => {}
            _ => return Err(AppError::NotFound),
        }
        Ok(self.repo.record_share(id, sharer, channel).await?)
    }

    pub async fn comments(
        &self,
        post: PostId,
        viewer: Option<&Session>,
    ) -> Result<Vec<CommentView>, AppError> {
        self.visible_post(post, viewer).await?;
        let records = self.repo.comments(post, viewer.map(|s| s.user_id)).await?;
        Ok(comment_views(records, viewer))
    }

    pub async fn add_comment(
        &self,
        post: PostId,
        viewer: &Session,
        input: CommentInput<'_>,
    ) -> Result<CommentView, AppError> {
        let text = parse_comment_text(input.text).map_err(AppError::Validation)?;
        self.published_post(post, viewer).await?;

        let parent = match input.parent_id {
            None => None,
            Some(parent_id) => match self.repo.comment(parent_id, None).await? {
                Some(parent) if parent.post_id == post => Some(thread_root(&parent)),
                _ => {
                    return Err(AppError::Validation(FieldErrors::single(
                        "parent_id",
                        "That comment no longer exists",
                    )))
                }
            },
        };

        let id = self
            .repo
            .insert_comment(post, parent, viewer.user_id, &text)
            .await?;
        tracing::info!(
            post_id = post,
            comment_id = id,
            reply = parent.is_some(),
            "comment added"
        );
        self.comment_view(id, viewer).await
    }

    pub async fn edit_comment(
        &self,
        id: CommentId,
        viewer: &Session,
        text: &str,
    ) -> Result<CommentView, AppError> {
        let text = parse_comment_text(text).map_err(AppError::Validation)?;
        let comment = self.live_comment(id, viewer).await?;
        if comment.author.id != viewer.user_id {
            return Err(AppError::Forbidden);
        }
        self.repo.update_comment(id, &text).await?;
        self.comment_view(id, viewer).await
    }

    pub async fn delete_comment(&self, id: CommentId, viewer: &Session) -> Result<(), AppError> {
        let comment = self.live_comment(id, viewer).await?;
        if comment.author.id != viewer.user_id && viewer.role != Role::Admin {
            return Err(AppError::Forbidden);
        }
        self.repo.soft_delete_comment(id).await?;
        tracing::info!(
            comment_id = id,
            by_admin = comment.author.id != viewer.user_id,
            "comment deleted"
        );
        Ok(())
    }

    pub async fn set_comment_like(
        &self,
        id: CommentId,
        viewer: &Session,
        liked: bool,
    ) -> Result<LikeState, AppError> {
        self.live_comment(id, viewer).await?;
        Ok(self
            .repo
            .set_comment_like(id, viewer.user_id, liked)
            .await?)
    }

    async fn live_comment(
        &self,
        id: CommentId,
        viewer: &Session,
    ) -> Result<CommentRecord, AppError> {
        match self.repo.comment(id, Some(viewer.user_id)).await? {
            Some(comment) if !comment.deleted => Ok(comment),
            _ => Err(AppError::NotFound),
        }
    }

    async fn comment_view(&self, id: CommentId, viewer: &Session) -> Result<CommentView, AppError> {
        let record = self
            .repo
            .comment(id, Some(viewer.user_id))
            .await?
            .ok_or(AppError::NotFound)?;
        Ok(view(record, Some(viewer)))
    }

    // ---- editor (admin) --------------------------------------------------------------------

    fn require_admin(viewer: &Session) -> Result<(), AppError> {
        if viewer.role == Role::Admin {
            Ok(())
        } else {
            Err(AppError::Forbidden)
        }
    }

    pub async fn admin_posts(
        &self,
        viewer: &Session,
        filter: PostFilter,
    ) -> Result<Vec<PostRecord>, AppError> {
        Self::require_admin(viewer)?;
        Ok(self.repo.all_posts(&filter).await?)
    }

    pub async fn admin_post(&self, viewer: &Session, id: PostId) -> Result<PostRecord, AppError> {
        Self::require_admin(viewer)?;
        self.repo
            .post(id, Some(viewer.user_id))
            .await?
            .ok_or(AppError::NotFound)
    }

    async fn draft(&self, input: PostInput<'_>) -> Result<PostDraft, AppError> {
        let draft = PostDraft::parse(input).map_err(AppError::Validation)?;
        if let Some(category) = draft.category_id {
            if !self.repo.category_exists(category).await? {
                return Err(AppError::Validation(FieldErrors::single(
                    "category_id",
                    "Choose an existing category",
                )));
            }
        }
        if let Some(place) = draft.series {
            if !self.repo.series_exists(place.series_id).await? {
                return Err(AppError::Validation(FieldErrors::single(
                    "series_id",
                    "Choose an existing series",
                )));
            }
        }
        Ok(draft)
    }

    /// Sets the carousel: these posts, in this order; every other post leaves it.
    pub async fn set_featured(
        &self,
        viewer: &Session,
        ids: &[PostId],
    ) -> Result<Vec<PostSummary>, AppError> {
        Self::require_admin(viewer)?;
        let ids = featured_order(ids).map_err(AppError::Validation)?;
        let count = self.repo.set_featured_order(&ids).await?;
        tracing::info!(featured = count, "carousel order set");
        Ok(self.repo.featured_posts().await?)
    }

    pub async fn create_series(
        &self,
        viewer: &Session,
        title: &str,
        part_label: &str,
        description: Option<&str>,
    ) -> Result<SeriesId, AppError> {
        Self::require_admin(viewer)?;
        let draft =
            SeriesDraft::parse(title, part_label, description).map_err(AppError::Validation)?;
        self.repo.create_series(&draft).await.map_err(series_error)
    }

    pub async fn update_series(
        &self,
        viewer: &Session,
        id: SeriesId,
        title: &str,
        part_label: &str,
        description: Option<&str>,
    ) -> Result<(), AppError> {
        Self::require_admin(viewer)?;
        let draft =
            SeriesDraft::parse(title, part_label, description).map_err(AppError::Validation)?;
        match self.repo.update_series(id, &draft).await {
            Ok(true) => Ok(()),
            Ok(false) => Err(AppError::NotFound),
            Err(e) => Err(series_error(e)),
        }
    }

    /// Its posts stay, outside any series.
    pub async fn delete_series(&self, viewer: &Session, id: SeriesId) -> Result<(), AppError> {
        Self::require_admin(viewer)?;
        if self.repo.delete_series(id).await? {
            Ok(())
        } else {
            Err(AppError::NotFound)
        }
    }

    pub async fn create_post(
        &self,
        viewer: &Session,
        input: PostInput<'_>,
    ) -> Result<PostRecord, AppError> {
        Self::require_admin(viewer)?;
        let draft = self.draft(input).await?;
        let id = self
            .repo
            .insert_post(viewer.user_id, &draft, &new_slug(&draft.title))
            .await
            .map_err(post_error)?;
        tracing::info!(post_id = id, status = draft.status.as_str(), "post created");
        self.admin_post(viewer, id).await
    }

    pub async fn update_post(
        &self,
        viewer: &Session,
        id: PostId,
        input: PostInput<'_>,
    ) -> Result<PostRecord, AppError> {
        Self::require_admin(viewer)?;
        let draft = self.draft(input).await?;
        let before = self.admin_post(viewer, id).await?;
        // Until a post has been public its URL can follow the title; after that it is fixed.
        let slug = (before.status == PostStatus::Draft && before.summary.title != draft.title)
            .then(|| new_slug(&draft.title));
        if !self
            .repo
            .update_post(id, &draft, slug.as_deref())
            .await
            .map_err(post_error)?
        {
            return Err(AppError::NotFound);
        }
        tracing::info!(post_id = id, status = draft.status.as_str(), "post updated");
        let after = self.admin_post(viewer, id).await?;
        self.release_media(&media_of(&before), &media_of(&after))
            .await;
        Ok(after)
    }

    pub async fn delete_post(&self, viewer: &Session, id: PostId) -> Result<(), AppError> {
        Self::require_admin(viewer)?;
        let before = self.admin_post(viewer, id).await?;
        if !self.repo.delete_post(id).await? {
            return Err(AppError::NotFound);
        }
        tracing::info!(post_id = id, "post deleted");
        self.release_media(&media_of(&before), &[]).await;
        Ok(())
    }

    /// `parent` makes it a sub-category of a top-level category.
    pub async fn create_category(
        &self,
        viewer: &Session,
        name: &str,
        parent: Option<CategoryId>,
    ) -> Result<Category, AppError> {
        Self::require_admin(viewer)?;
        let name = parse_category_name(name).map_err(AppError::Validation)?;
        match self.repo.create_category(&name, parent).await {
            Ok(id) => Ok(Category {
                id,
                name,
                parent_id: parent,
                post_count: 0,
            }),
            Err(e) => Err(category_error(e)),
        }
    }

    pub async fn update_category(
        &self,
        viewer: &Session,
        id: CategoryId,
        name: &str,
        parent: Option<CategoryId>,
    ) -> Result<(), AppError> {
        Self::require_admin(viewer)?;
        let name = parse_category_name(name).map_err(AppError::Validation)?;
        match self.repo.update_category(id, &name, parent).await {
            Ok(true) => Ok(()),
            Ok(false) => Err(AppError::NotFound),
            Err(e) => Err(category_error(e)),
        }
    }

    /// Posts in the category become uncategorised. A category with sub-categories stays.
    pub async fn delete_category(&self, viewer: &Session, id: CategoryId) -> Result<(), AppError> {
        Self::require_admin(viewer)?;
        match self.repo.delete_category(id).await? {
            CategoryDeleted::Deleted => Ok(()),
            CategoryDeleted::Missing => Err(AppError::NotFound),
            CategoryDeleted::HasSubcategories => Err(AppError::Conflict(FieldErrors::single(
                "id",
                "Move or delete its sub-categories first",
            ))),
        }
    }
}

fn post_error(error: PostWriteError) -> AppError {
    match error {
        PostWriteError::SeriesPositionTaken => AppError::Conflict(FieldErrors::single(
            "series_position",
            "Another post already has this part number",
        )),
        PostWriteError::Infra(e) => e.into(),
    }
}

fn series_error(error: SeriesWriteError) -> AppError {
    match error {
        SeriesWriteError::DuplicateTitle => AppError::Conflict(FieldErrors::single(
            "title",
            "A series with this title already exists",
        )),
        SeriesWriteError::Infra(e) => e.into(),
    }
}

fn category_error(error: CategoryWriteError) -> AppError {
    match error {
        CategoryWriteError::DuplicateName => AppError::Conflict(FieldErrors::single(
            "name",
            "A category with this name already exists here",
        )),
        CategoryWriteError::BadParent => AppError::Validation(FieldErrors::single(
            "parent_id",
            "Pick a top-level category (sub-categories go one level deep)",
        )),
        CategoryWriteError::Infra(e) => e.into(),
    }
}

#[cfg(test)]
mod service_tests;

#[async_trait::async_trait]
impl JobHandler for BlogService {
    async fn handle(&self, job: &Job) -> Result<(), AppError> {
        match job {
            Job::ReleaseMedia { .. } => self.release_now(job).await,
        }
    }
}

#[cfg(test)]
mod tests {
    use chrono::{Duration, TimeZone};

    use super::*;

    fn user(n: u128) -> UserId {
        format!("00000000-0000-0000-0000-{n:012}")
            .parse()
            .expect("uuid")
    }

    fn session(n: u128, role: Role) -> Session {
        Session {
            user_id: user(n),
            role,
            expires_at: Utc::now() + Duration::days(1),
        }
    }

    fn record(
        id: CommentId,
        parent: Option<CommentId>,
        author: u128,
        deleted: bool,
    ) -> CommentRecord {
        CommentRecord {
            id,
            post_id: 1,
            parent_id: parent,
            author: AuthorRef {
                id: user(author),
                name: format!("user {author}"),
                username: format!("user{author}"),
                profile_pic: None,
            },
            text: if deleted {
                String::new()
            } else {
                format!("comment {id}")
            },
            created_at: Utc
                .with_ymd_and_hms(2026, 12, 29, 0, 0, 0)
                .single()
                .expect("date"),
            updated_at: None,
            deleted,
            like_count: 0,
            liked_by_me: false,
        }
    }

    #[test]
    fn featured_follows_the_carousel_rank() {
        let mut post = summary(1, 0);
        assert!(!post.featured());
        post.featured_rank = Some(1);
        assert!(post.featured());
    }

    fn summary(id: PostId, minute: u32) -> PostSummary {
        PostSummary {
            id,
            slug: format!("post-{id:08x}"),
            title: format!("post {id}"),
            image: None,
            media: Vec::new(),
            description: None,
            category: None,
            series: None,
            author: AuthorRef {
                id: user(1),
                name: "author".into(),
                username: "author".into(),
                profile_pic: None,
            },
            published_at: Utc
                .with_ymd_and_hms(2026, 12, 29, 0, minute, 0)
                .single()
                .expect("date"),
            featured_rank: None,
            like_count: 0,
            comment_count: 0,
            share_count: 0,
            repost_count: 0,
            view_count: 0,
        }
    }

    #[test]
    fn carousel_order_is_short_and_distinct() {
        assert_eq!(featured_order(&[3, 1, 2]).expect("ok"), [3, 1, 2]);
        assert!(featured_order(&[1, 1]).is_err());
        assert!(featured_order(&[1, 2, 3, 4, 5, 6, 7, 8, 9]).is_err());
        assert!(featured_order(&[]).expect("empty clears").is_empty());
    }

    #[test]
    fn repost_pages_continue_from_the_last_repost() {
        let at = |m| {
            Utc.with_ymd_and_hms(2026, 12, 29, 1, m, 0)
                .single()
                .expect("date")
        };
        let rows = vec![
            Repost {
                reposted_at: at(3),
                post: summary(9, 1),
            },
            Repost {
                reposted_at: at(2),
                post: summary(4, 2),
            },
            Repost {
                reposted_at: at(1),
                post: summary(7, 3),
            },
        ];
        let page = repost_page(rows.clone(), 2);
        assert_eq!(page.items.len(), 2);
        assert_eq!(
            page.next_cursor,
            Some(FeedCursor {
                published_at: at(2),
                id: 4
            })
        );
        assert_eq!(repost_page(rows, 3).next_cursor, None);
    }

    #[test]
    fn feed_page_has_a_cursor_only_while_more_rows_follow() {
        let rows = vec![summary(3, 30), summary(2, 20), summary(1, 10)];
        let page = feed_page(rows.clone(), 2);
        assert_eq!(page.items.len(), 2);
        assert_eq!(page.next_cursor, Some(rows[1].cursor()));

        let last = feed_page(rows[..2].to_vec(), 2);
        assert_eq!(last.items.len(), 2);
        assert_eq!(last.next_cursor, None);
        assert_eq!(feed_page(Vec::new(), 2).next_cursor, None);
    }

    #[test]
    fn deleted_comments_stay_only_while_they_have_live_replies() {
        let records = vec![
            record(1, None, 1, true),     // deleted, has a live reply -> placeholder
            record(2, Some(1), 2, false), // live reply
            record(3, None, 1, true),     // deleted, only a deleted reply -> dropped
            record(4, Some(3), 2, true),  // deleted reply -> dropped
            record(5, None, 2, false),
        ];
        let views = comment_views(records, None);
        assert_eq!(views.iter().map(|v| v.id).collect::<Vec<_>>(), [1, 2, 5]);
        let placeholder = &views[0];
        assert!(placeholder.deleted && placeholder.text.is_none() && placeholder.author.is_none());
    }

    #[test]
    fn permissions_follow_author_and_role() {
        let records = || vec![record(1, None, 1, false)];
        let own = &comment_views(records(), Some(&session(1, Role::User)))[0];
        assert!(own.can_edit && own.can_delete);
        let other = &comment_views(records(), Some(&session(2, Role::User)))[0];
        assert!(!other.can_edit && !other.can_delete);
        let admin = &comment_views(records(), Some(&session(3, Role::Admin)))[0];
        assert!(!admin.can_edit && admin.can_delete);
        let anon = &comment_views(records(), None)[0];
        assert!(!anon.can_edit && !anon.can_delete);
    }

    #[test]
    fn replies_attach_to_the_thread_root() {
        assert_eq!(thread_root(&record(7, None, 1, false)), 7);
        assert_eq!(thread_root(&record(8, Some(7), 1, false)), 7);
    }

    #[test]
    fn edited_flag_needs_an_update_and_a_live_comment() {
        let mut c = record(1, None, 1, false);
        c.updated_at = Some(c.created_at + Duration::minutes(5));
        assert!(view(c.clone(), None).edited);
        c.deleted = true;
        assert!(!view(c, None).edited);
    }
}
