//! Test doubles for the blog and moderation use cases.
//!
//! `StubBlog` is a scripted repository: it answers from the records a test puts in it and
//! writes every mutating call to a log, so a test can check both the answer a use case
//! gives and which writes it made (or refused to make).

use std::collections::HashMap;
use std::sync::Mutex;

use async_trait::async_trait;
use bytes::Bytes;
use chrono::{DateTime, Duration, TimeZone, Utc};
use portfolio_domain::blog::{
    CategoryId, CommentId, FeedCursor, PartLabel, PostDraft, PostId, PostStatus, SeriesDraft,
    SeriesId, ShareChannel,
};
use portfolio_domain::media::{MediaKey, MediaKind};
use portfolio_domain::moderation::{ReportAction, ReportDraft};
use portfolio_domain::post_media::{MediaItemKind, PostMedia};
use portfolio_domain::{Role, UserId};

use crate::blog::{
    AuthorRef, BlogRepository, Category, CategoryDeleted, CategoryWriteError, CommentRecord,
    LikeState, PostFilter, PostLink, PostRecord, PostSummary, PostWriteError, PublicProfile,
    Repost, RepostState, Series, SeriesPart, SeriesWriteError,
};
use crate::error::InfraError;
use crate::media::{MediaStorage, StoredObject};
use crate::moderation::{ModerationRepository, ReportId, ReportRow, ReportStatus, ReportTarget};
use crate::ports::Session;

pub fn user(n: u128) -> UserId {
    format!("00000000-0000-0000-0000-{n:012}")
        .parse()
        .expect("uuid")
}

pub fn session(n: u128, role: Role) -> Session {
    Session {
        user_id: user(n),
        role,
        expires_at: Utc::now() + Duration::days(1),
    }
}

pub fn at(minute: u32) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 29, 0, minute, 0)
        .single()
        .expect("date")
}

pub fn author(n: u128) -> AuthorRef {
    AuthorRef {
        id: user(n),
        name: format!("user {n}"),
        username: format!("user{n}"),
        profile_pic: None,
    }
}

pub fn summary(id: PostId) -> PostSummary {
    PostSummary {
        id,
        slug: format!("post-{id:08x}"),
        title: format!("post {id}"),
        image: None,
        media: Vec::new(),
        description: None,
        category: None,
        series: None,
        author: author(1),
        published_at: at(0),
        featured_rank: None,
        like_count: 0,
        comment_count: 0,
        share_count: 0,
        repost_count: 0,
        view_count: 0,
    }
}

pub fn record(id: PostId, status: PostStatus) -> PostRecord {
    PostRecord {
        summary: summary(id),
        content: String::new(),
        status,
        updated_at: None,
        liked_by_me: false,
        reposted_by_me: false,
    }
}

pub fn comment(id: CommentId, post: PostId, parent: Option<CommentId>, by: u128) -> CommentRecord {
    CommentRecord {
        id,
        post_id: post,
        parent_id: parent,
        author: author(by),
        text: format!("comment {id}"),
        created_at: at(1),
        updated_at: None,
        deleted: false,
        like_count: 0,
        liked_by_me: false,
    }
}

pub fn category(id: CategoryId, parent: Option<CategoryId>) -> Category {
    Category {
        id,
        name: format!("category {id}"),
        parent_id: parent,
        post_count: 0,
    }
}

pub fn series(id: SeriesId) -> Series {
    Series {
        id,
        title: format!("series {id}"),
        part_label: PartLabel::Part,
        description: None,
        post_count: 0,
    }
}

pub fn profile(username: &str, id: u128) -> PublicProfile {
    PublicProfile {
        id: user(id),
        name: username.to_owned(),
        username: username.to_owned(),
        profile_pic: None,
        bio: None,
        role: Role::User,
        joined_at: at(0),
        repost_count: 0,
    }
}

/// An upload key as `media_keys_in` finds it: `blog/2026/12/<32 hex>.jpg`.
pub fn media_key(n: u8) -> String {
    format!("blog/2026/12/{}.jpg", format!("{n:x}").repeat(32))
}

pub fn media(kind: MediaItemKind, url: &str) -> PostMedia {
    PostMedia {
        kind,
        url: url.to_owned(),
        width: None,
        height: None,
        alt: None,
    }
}

#[derive(Default)]
pub struct BlogState {
    pub posts: HashMap<PostId, PostRecord>,
    pub slugs: HashMap<String, PostId>,
    pub comments: HashMap<CommentId, CommentRecord>,
    pub categories: Vec<Category>,
    pub series: Vec<Series>,
    pub feed: Vec<PostSummary>,
    pub featured: Vec<PostSummary>,
    pub profiles: Vec<PublicProfile>,
    pub reposts: Vec<Repost>,
    /// Upload keys something else still references.
    pub referenced: Vec<String>,
    pub log: Vec<String>,
}

#[derive(Default)]
pub struct StubBlog(pub Mutex<BlogState>);

impl StubBlog {
    pub fn with(state: BlogState) -> Self {
        Self(Mutex::new(state))
    }

    pub fn state(&self) -> std::sync::MutexGuard<'_, BlogState> {
        self.0.lock().expect("lock")
    }

    fn log(&self, entry: String) {
        self.state().log.push(entry);
    }

    /// Log entries that start with `prefix`.
    pub fn calls(&self, prefix: &str) -> Vec<String> {
        self.state()
            .log
            .iter()
            .filter(|e| e.starts_with(prefix))
            .cloned()
            .collect()
    }
}

#[async_trait]
impl BlogRepository for StubBlog {
    async fn categories(&self) -> Result<Vec<Category>, InfraError> {
        Ok(self.state().categories.clone())
    }
    async fn category_exists(&self, id: CategoryId) -> Result<bool, InfraError> {
        Ok(self.state().categories.iter().any(|c| c.id == id))
    }
    async fn create_category(
        &self,
        name: &str,
        _parent: Option<CategoryId>,
    ) -> Result<CategoryId, CategoryWriteError> {
        self.log(format!("create_category {name}"));
        Ok(10)
    }
    async fn update_category(
        &self,
        id: CategoryId,
        name: &str,
        _parent: Option<CategoryId>,
    ) -> Result<bool, CategoryWriteError> {
        self.log(format!("update_category {id} {name}"));
        Ok(self.state().categories.iter().any(|c| c.id == id))
    }
    async fn delete_category(&self, id: CategoryId) -> Result<CategoryDeleted, InfraError> {
        self.log(format!("delete_category {id}"));
        let state = self.state();
        Ok(if !state.categories.iter().any(|c| c.id == id) {
            CategoryDeleted::Missing
        } else if state.categories.iter().any(|c| c.parent_id == Some(id)) {
            CategoryDeleted::HasSubcategories
        } else {
            CategoryDeleted::Deleted
        })
    }

    async fn series_list(&self) -> Result<Vec<Series>, InfraError> {
        Ok(self.state().series.clone())
    }
    async fn series_exists(&self, id: SeriesId) -> Result<bool, InfraError> {
        Ok(self.state().series.iter().any(|s| s.id == id))
    }
    async fn create_series(&self, draft: &SeriesDraft) -> Result<SeriesId, SeriesWriteError> {
        self.log(format!("create_series {}", draft.title));
        Ok(20)
    }
    async fn update_series(
        &self,
        id: SeriesId,
        draft: &SeriesDraft,
    ) -> Result<bool, SeriesWriteError> {
        self.log(format!("update_series {id} {}", draft.title));
        Ok(self.state().series.iter().any(|s| s.id == id))
    }
    async fn delete_series(&self, id: SeriesId) -> Result<bool, InfraError> {
        self.log(format!("delete_series {id}"));
        Ok(self.state().series.iter().any(|s| s.id == id))
    }
    async fn series_parts(&self, id: SeriesId) -> Result<Vec<SeriesPart>, InfraError> {
        self.log(format!("series_parts {id}"));
        Ok(vec![SeriesPart {
            id: 1,
            slug: "part-one-0a1b2c3d".into(),
            title: "Part one".into(),
            position: Some(1),
        }])
    }

    async fn published_posts(
        &self,
        filter: &PostFilter,
        _after: Option<FeedCursor>,
        limit: u32,
    ) -> Result<Vec<PostSummary>, InfraError> {
        self.log(format!(
            "published_posts limit={limit} status={:?} query={:?}",
            filter.status, filter.query
        ));
        Ok(self.state().feed.clone())
    }
    async fn featured_posts(&self) -> Result<Vec<PostSummary>, InfraError> {
        Ok(self.state().featured.clone())
    }
    async fn set_featured_order(&self, ids: &[PostId]) -> Result<u32, InfraError> {
        self.log(format!("set_featured_order {ids:?}"));
        Ok(u32::try_from(ids.len()).unwrap_or(u32::MAX))
    }
    async fn all_posts(&self, _filter: &PostFilter) -> Result<Vec<PostRecord>, InfraError> {
        let mut posts: Vec<PostRecord> = self.state().posts.values().cloned().collect();
        posts.sort_by_key(|p| p.summary.id);
        Ok(posts)
    }
    async fn post(
        &self,
        id: PostId,
        _viewer: Option<UserId>,
    ) -> Result<Option<PostRecord>, InfraError> {
        Ok(self.state().posts.get(&id).cloned())
    }
    async fn neighbours(
        &self,
        id: PostId,
    ) -> Result<(Option<PostLink>, Option<PostLink>), InfraError> {
        self.log(format!("neighbours {id}"));
        Ok((
            Some(PostLink {
                id: id - 1,
                slug: "older-0a1b2c3d".into(),
                title: "Older".into(),
            }),
            None,
        ))
    }
    async fn post_id_by_slug(&self, slug: &str) -> Result<Option<PostId>, InfraError> {
        self.log(format!("post_id_by_slug {slug}"));
        Ok(self.state().slugs.get(slug).copied())
    }
    async fn insert_post(
        &self,
        _author: UserId,
        draft: &PostDraft,
        slug: &str,
    ) -> Result<PostId, PostWriteError> {
        self.log(format!("insert_post slug={slug}"));
        let id = 50;
        let mut post = record(id, draft.status);
        post.summary.title.clone_from(&draft.title);
        post.summary.slug = slug.to_owned();
        self.state().posts.insert(id, post);
        Ok(id)
    }
    async fn update_post(
        &self,
        id: PostId,
        draft: &PostDraft,
        slug: Option<&str>,
    ) -> Result<bool, PostWriteError> {
        self.log(format!("update_post {id} slug={slug:?}"));
        let mut state = self.state();
        let Some(post) = state.posts.get_mut(&id) else {
            return Ok(false);
        };
        post.summary.title.clone_from(&draft.title);
        post.summary.media.clone_from(&draft.media);
        post.content.clone_from(&draft.content);
        post.status = draft.status;
        Ok(true)
    }
    async fn delete_post(&self, id: PostId) -> Result<bool, InfraError> {
        self.log(format!("delete_post {id}"));
        Ok(self.state().posts.remove(&id).is_some())
    }
    async fn unpublish_post(&self, id: PostId) -> Result<bool, InfraError> {
        self.log(format!("unpublish_post {id}"));
        Ok(true)
    }
    async fn media_referenced(&self, key: &MediaKey) -> Result<bool, InfraError> {
        Ok(self.state().referenced.iter().any(|k| k == key.as_str()))
    }
    async fn set_post_like(
        &self,
        post: PostId,
        _user: UserId,
        liked: bool,
    ) -> Result<LikeState, InfraError> {
        self.log(format!("set_post_like {post} {liked}"));
        Ok(LikeState {
            like_count: u64::from(liked),
            liked_by_me: liked,
        })
    }
    async fn record_share(
        &self,
        post: PostId,
        _sharer: &str,
        _channel: ShareChannel,
    ) -> Result<u64, InfraError> {
        self.log(format!("record_share {post}"));
        Ok(7)
    }
    async fn record_view(&self, post: PostId, _viewer: &str) -> Result<u64, InfraError> {
        self.log(format!("record_view {post}"));
        Ok(9)
    }
    async fn set_repost(
        &self,
        post: PostId,
        _user: UserId,
        on: bool,
    ) -> Result<RepostState, InfraError> {
        self.log(format!("set_repost {post} {on}"));
        Ok(RepostState {
            repost_count: u64::from(on),
            reposted_by_me: on,
        })
    }
    async fn public_profile(&self, username: &str) -> Result<Option<PublicProfile>, InfraError> {
        self.log(format!("public_profile {username}"));
        Ok(self
            .state()
            .profiles
            .iter()
            .find(|p| p.username == username)
            .cloned())
    }
    async fn user_reposts(
        &self,
        _user: UserId,
        _after: Option<FeedCursor>,
        limit: u32,
    ) -> Result<Vec<Repost>, InfraError> {
        self.log(format!("user_reposts limit={limit}"));
        Ok(self.state().reposts.clone())
    }

    async fn comments(
        &self,
        post: PostId,
        _viewer: Option<UserId>,
    ) -> Result<Vec<CommentRecord>, InfraError> {
        let mut comments: Vec<CommentRecord> = self
            .state()
            .comments
            .values()
            .filter(|c| c.post_id == post)
            .cloned()
            .collect();
        comments.sort_by_key(|c| c.id);
        Ok(comments)
    }
    async fn comment(
        &self,
        id: CommentId,
        _viewer: Option<UserId>,
    ) -> Result<Option<CommentRecord>, InfraError> {
        Ok(self.state().comments.get(&id).cloned())
    }
    async fn insert_comment(
        &self,
        post: PostId,
        parent: Option<CommentId>,
        author_id: UserId,
        text: &str,
    ) -> Result<CommentId, InfraError> {
        self.log(format!("insert_comment post={post} parent={parent:?}"));
        let mut state = self.state();
        let id = 100 + CommentId::try_from(state.comments.len()).unwrap_or(0);
        let mut new = comment(id, post, parent, 0);
        new.author.id = author_id;
        new.text = text.to_owned();
        state.comments.insert(id, new);
        Ok(id)
    }
    async fn update_comment(&self, id: CommentId, text: &str) -> Result<(), InfraError> {
        self.log(format!("update_comment {id}"));
        if let Some(c) = self.state().comments.get_mut(&id) {
            c.text = text.to_owned();
        }
        Ok(())
    }
    async fn soft_delete_comment(&self, id: CommentId) -> Result<(), InfraError> {
        self.log(format!("soft_delete_comment {id}"));
        Ok(())
    }
    async fn set_comment_like(
        &self,
        comment_id: CommentId,
        _user: UserId,
        liked: bool,
    ) -> Result<LikeState, InfraError> {
        self.log(format!("set_comment_like {comment_id} {liked}"));
        Ok(LikeState {
            like_count: u64::from(liked),
            liked_by_me: liked,
        })
    }
}

/// Upload storage that only records which keys were deleted.
#[derive(Default)]
pub struct StubStorage(pub Mutex<Vec<String>>);

impl StubStorage {
    pub fn deleted(&self) -> Vec<String> {
        self.0.lock().expect("lock").clone()
    }
}

#[async_trait]
impl MediaStorage for StubStorage {
    async fn put(
        &self,
        _key: &MediaKey,
        _kind: MediaKind,
        _bytes: Bytes,
    ) -> Result<(), InfraError> {
        Ok(())
    }
    async fn get(
        &self,
        _key: &MediaKey,
        _range: Option<&str>,
    ) -> Result<Option<StoredObject>, InfraError> {
        Ok(None)
    }
    async fn delete(&self, key: &MediaKey) -> Result<(), InfraError> {
        self.0.lock().expect("lock").push(key.as_str().to_owned());
        Ok(())
    }
}

#[derive(Default)]
pub struct ReportState {
    pub targets: HashMap<ReportId, ReportTarget>,
    pub rows: Vec<ReportRow>,
    pub open: u64,
    pub log: Vec<String>,
}

#[derive(Default)]
pub struct StubReports(pub Mutex<ReportState>);

impl StubReports {
    pub fn state(&self) -> std::sync::MutexGuard<'_, ReportState> {
        self.0.lock().expect("lock")
    }
}

#[async_trait]
impl ModerationRepository for StubReports {
    async fn create_report(
        &self,
        post: PostId,
        comment_id: Option<CommentId>,
        _reporter: UserId,
        draft: &ReportDraft,
    ) -> Result<bool, InfraError> {
        self.state().log.push(format!(
            "create_report post={post} comment={comment_id:?} reason={}",
            draft.reason.as_str()
        ));
        Ok(true)
    }
    async fn reports(&self, status: Option<ReportStatus>) -> Result<Vec<ReportRow>, InfraError> {
        let mut state = self.state();
        state.log.push(format!("reports {status:?}"));
        Ok(state.rows.clone())
    }
    async fn report(&self, id: ReportId) -> Result<Option<ReportTarget>, InfraError> {
        Ok(self.state().targets.get(&id).copied())
    }
    async fn resolve(
        &self,
        id: ReportId,
        action: ReportAction,
        _admin: UserId,
    ) -> Result<u64, InfraError> {
        self.state().log.push(format!("resolve {id} {action:?}"));
        Ok(3)
    }
    async fn open_count(&self) -> Result<u64, InfraError> {
        Ok(self.state().open)
    }
}
