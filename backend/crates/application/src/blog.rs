//! Blog use cases: reading posts, likes, comment threads, and the editor's post/category admin.

use std::collections::HashSet;
use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use portfolio_domain::blog::{
    is_valid_slug, parse_category_name, parse_comment_text, post_slug, CategoryId, CommentId,
    FeedCursor, FeedRequest, PostDraft, PostId, PostInput, PostStatus, ShareChannel,
};
use portfolio_domain::media::{media_keys_in, MediaKey};
use portfolio_domain::{FieldErrors, Role, UserId};

use crate::error::{AppError, InfraError};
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
    pub post_count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CategoryRef {
    pub id: CategoryId,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostSummary {
    pub id: PostId,
    /// Public URL key (`/blog/<slug>`); unguessable, so posts cannot be enumerated.
    pub slug: String,
    pub title: String,
    pub image: Option<String>,
    pub description: Option<String>,
    pub category: Option<CategoryRef>,
    pub author: AuthorRef,
    pub published_at: DateTime<Utc>,
    pub featured: bool,
    pub like_count: u64,
    pub comment_count: u64,
    pub share_count: u64,
}

impl PostSummary {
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
    #[error(transparent)]
    Infra(#[from] InfraError),
}

#[async_trait]
pub trait BlogRepository: Send + Sync {
    async fn categories(&self) -> Result<Vec<Category>, InfraError>;
    async fn category_exists(&self, id: CategoryId) -> Result<bool, InfraError>;
    async fn create_category(&self, name: &str) -> Result<CategoryId, CategoryWriteError>;
    async fn rename_category(&self, id: CategoryId, name: &str)
        -> Result<bool, CategoryWriteError>;
    async fn delete_category(&self, id: CategoryId) -> Result<bool, InfraError>;

    /// Published posts newest first, after `after`, at most `limit` rows.
    async fn published_posts(
        &self,
        filter: &PostFilter,
        after: Option<FeedCursor>,
        limit: u32,
    ) -> Result<Vec<PostSummary>, InfraError>;
    /// The blog's hero: newest featured published post, else the newest published post.
    async fn featured_post(&self) -> Result<Option<PostSummary>, InfraError>;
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
    async fn insert_post(
        &self,
        author: UserId,
        draft: &PostDraft,
        slug: &str,
    ) -> Result<PostId, InfraError>;
    /// `slug` replaces the current one when given (drafts only: published URLs never change).
    async fn update_post(
        &self,
        id: PostId,
        draft: &PostDraft,
        slug: Option<&str>,
    ) -> Result<bool, InfraError>;
    async fn delete_post(&self, id: PostId) -> Result<bool, InfraError>;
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
}

fn new_slug(title: &str) -> String {
    post_slug(title, &uuid::Uuid::new_v4().simple().to_string())
}

/// Uploads referenced by a post's cover and body.
fn media_of(post: &PostRecord) -> Vec<MediaKey> {
    let mut text = post.summary.image.clone().unwrap_or_default();
    text.push('\n');
    text.push_str(&post.content);
    media_keys_in(&text)
}

pub struct CommentInput<'a> {
    pub text: &'a str,
    pub parent_id: Option<CommentId>,
}

impl BlogService {
    pub fn new(repo: Arc<dyn BlogRepository>) -> Self {
        Self { repo, media: None }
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

    /// Deletes uploads the old version used that nothing references any more.
    /// Best effort: a failure is logged and never fails the edit.
    async fn release_media(&self, before: &[MediaKey], after: &[MediaKey]) {
        let Some(storage) = &self.media else { return };
        for key in before.iter().filter(|k| !after.contains(k)) {
            match self.repo.media_referenced(key).await {
                Ok(true) => {}
                Ok(false) => match storage.delete(key).await {
                    Ok(()) => tracing::info!(key = key.as_str(), "unused media deleted"),
                    Err(e) => {
                        tracing::warn!(key = key.as_str(), error = %e, "could not delete media")
                    }
                },
                Err(e) => {
                    tracing::warn!(key = key.as_str(), error = %e, "could not check media use")
                }
            }
        }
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

    pub async fn featured(&self) -> Result<Option<PostSummary>, AppError> {
        Ok(self.repo.featured_post().await?)
    }

    pub async fn post(&self, id: PostId, viewer: Option<&Session>) -> Result<PostDetail, AppError> {
        let post = self.visible_post(id, viewer).await?;
        let (previous, next) = if post.status == PostStatus::Published {
            self.repo.neighbours(id).await?
        } else {
            (None, None)
        };
        Ok(PostDetail {
            post,
            previous,
            next,
        })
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
        Ok(draft)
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
            .await?;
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
        if !self.repo.update_post(id, &draft, slug.as_deref()).await? {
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

    pub async fn create_category(
        &self,
        viewer: &Session,
        name: &str,
    ) -> Result<CategoryRef, AppError> {
        Self::require_admin(viewer)?;
        let name = parse_category_name(name).map_err(AppError::Validation)?;
        match self.repo.create_category(&name).await {
            Ok(id) => Ok(CategoryRef { id, name }),
            Err(e) => Err(category_error(e)),
        }
    }

    pub async fn rename_category(
        &self,
        viewer: &Session,
        id: CategoryId,
        name: &str,
    ) -> Result<CategoryRef, AppError> {
        Self::require_admin(viewer)?;
        let name = parse_category_name(name).map_err(AppError::Validation)?;
        match self.repo.rename_category(id, &name).await {
            Ok(true) => Ok(CategoryRef { id, name }),
            Ok(false) => Err(AppError::NotFound),
            Err(e) => Err(category_error(e)),
        }
    }

    /// Posts in the category become uncategorised.
    pub async fn delete_category(&self, viewer: &Session, id: CategoryId) -> Result<(), AppError> {
        Self::require_admin(viewer)?;
        if self.repo.delete_category(id).await? {
            Ok(())
        } else {
            Err(AppError::NotFound)
        }
    }
}

fn category_error(error: CategoryWriteError) -> AppError {
    match error {
        CategoryWriteError::DuplicateName => AppError::Conflict(FieldErrors::single(
            "name",
            "A category with this name already exists",
        )),
        CategoryWriteError::Infra(e) => e.into(),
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

    fn summary(id: PostId, minute: u32) -> PostSummary {
        PostSummary {
            id,
            slug: format!("post-{id:08x}"),
            title: format!("post {id}"),
            image: None,
            description: None,
            category: None,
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
            featured: false,
            like_count: 0,
            comment_count: 0,
            share_count: 0,
        }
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
