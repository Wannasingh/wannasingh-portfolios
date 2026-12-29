//! Blog tables on MariaDB, through the stored procedures in `007_stored_procedures.sql`.
//! No SQL lives here beyond `CALL`: the queries, filters and rules are in the database.
//!
//! Public lists (feed, hero, categories, neighbours) read from the replica. A single post, its
//! comments and like state read from the primary, because readers expect to see their own
//! comment or like on the very next request.

use std::str::FromStr;

use async_trait::async_trait;
use chrono::{NaiveDateTime, TimeZone, Utc};
use portfolio_application::blog::{
    AuthorRef, BlogRepository, Category, CategoryRef, CategoryWriteError, CommentRecord, LikeState,
    PostFilter, PostLink, PostRecord, PostSummary,
};
use portfolio_application::InfraError;
use portfolio_domain::blog::{
    CategoryId, CommentId, FeedCursor, PostDraft, PostId, PostStatus, ShareChannel,
};
use portfolio_domain::media::MediaKey;
use portfolio_domain::UserId;
use sqlx::FromRow;

use crate::db::Database;
use crate::procedure::Proc;

fn db_err(context: &'static str) -> impl FnOnce(sqlx::Error) -> InfraError {
    move |e| InfraError::new(context, e)
}

fn utc(value: NaiveDateTime) -> chrono::DateTime<Utc> {
    Utc.from_utc_datetime(&value)
}

fn count(value: i64) -> u64 {
    u64::try_from(value).unwrap_or(0)
}

fn author(
    id: &str,
    name: String,
    username: String,
    pic: Option<String>,
) -> Result<AuthorRef, InfraError> {
    Ok(AuthorRef {
        id: UserId::from_str(id).map_err(|e| InfraError::new("author id", e))?,
        name,
        username,
        profile_pic: pic,
    })
}

#[derive(FromRow)]
struct SummaryRow {
    id: i64,
    slug: String,
    title: String,
    image: Option<String>,
    description: Option<String>,
    published_at: NaiveDateTime,
    featured: bool,
    category_id: Option<i64>,
    category_name: Option<String>,
    author_id: String,
    author_name: String,
    author_username: String,
    author_pic: Option<String>,
    like_count: i64,
    comment_count: i64,
    share_count: i64,
}

impl TryFrom<SummaryRow> for PostSummary {
    type Error = InfraError;
    fn try_from(r: SummaryRow) -> Result<Self, InfraError> {
        Ok(PostSummary {
            id: r.id,
            slug: r.slug,
            title: r.title,
            image: r.image,
            description: r.description,
            category: r
                .category_id
                .zip(r.category_name)
                .map(|(id, name)| CategoryRef { id, name }),
            author: author(&r.author_id, r.author_name, r.author_username, r.author_pic)?,
            published_at: utc(r.published_at),
            featured: r.featured,
            like_count: count(r.like_count),
            comment_count: count(r.comment_count),
            share_count: count(r.share_count),
        })
    }
}

#[derive(FromRow)]
struct RecordRow {
    #[sqlx(flatten)]
    summary: SummaryRow,
    content: String,
    status_id: i32,
    updated_at: Option<NaiveDateTime>,
    liked_by_me: i64,
}

impl TryFrom<RecordRow> for PostRecord {
    type Error = InfraError;
    fn try_from(r: RecordRow) -> Result<Self, InfraError> {
        Ok(PostRecord {
            summary: r.summary.try_into()?,
            content: r.content,
            status: PostStatus::from_id(r.status_id).ok_or_else(|| {
                InfraError::new("post status", format!("unknown status_id {}", r.status_id))
            })?,
            updated_at: r.updated_at.map(utc),
            liked_by_me: r.liked_by_me != 0,
        })
    }
}

#[derive(FromRow)]
struct CommentRow {
    id: i64,
    post_id: i64,
    parent_id: Option<i64>,
    comment_text: String,
    created_at: NaiveDateTime,
    updated_at: Option<NaiveDateTime>,
    deleted: i64,
    author_id: String,
    author_name: String,
    author_username: String,
    author_pic: Option<String>,
    like_count: i64,
    liked_by_me: i64,
}

impl TryFrom<CommentRow> for CommentRecord {
    type Error = InfraError;
    fn try_from(r: CommentRow) -> Result<Self, InfraError> {
        Ok(CommentRecord {
            id: r.id,
            post_id: r.post_id,
            parent_id: r.parent_id,
            author: author(&r.author_id, r.author_name, r.author_username, r.author_pic)?,
            text: r.comment_text,
            created_at: utc(r.created_at),
            updated_at: r.updated_at.map(utc),
            deleted: r.deleted != 0,
            like_count: count(r.like_count),
            liked_by_me: r.liked_by_me != 0,
        })
    }
}

#[derive(FromRow)]
struct LikeRow {
    like_count: i64,
    mine: i64,
}

impl From<LikeRow> for LikeState {
    fn from(r: LikeRow) -> Self {
        LikeState {
            like_count: count(r.like_count),
            liked_by_me: r.mine != 0,
        }
    }
}

#[derive(FromRow)]
struct CategoryRow {
    id: i64,
    name: String,
    post_count: i64,
}

#[derive(FromRow)]
struct LinkRow {
    direction: String,
    id: i64,
    slug: String,
    title: String,
}

fn is_duplicate(error: &sqlx::Error) -> bool {
    error.as_database_error().is_some_and(|e| {
        e.code().as_deref() == Some("23000") && e.message().contains("Duplicate entry")
    })
}

pub struct MariaDbBlogRepository {
    db: Database,
}

impl MariaDbBlogRepository {
    pub fn new(db: Database) -> Self {
        Self { db }
    }
}

#[async_trait]
impl BlogRepository for MariaDbBlogRepository {
    async fn categories(&self) -> Result<Vec<Category>, InfraError> {
        let rows: Vec<CategoryRow> = Proc::call("sp_blog_categories")
            .fetch_all(self.db.reader())
            .await
            .map_err(db_err("list categories"))?;
        Ok(rows
            .into_iter()
            .map(|r| Category {
                id: r.id,
                name: r.name,
                post_count: count(r.post_count),
            })
            .collect())
    }

    async fn category_exists(&self, id: CategoryId) -> Result<bool, InfraError> {
        let found = Proc::call("sp_blog_category_exists")
            .bind(id)
            .scalar(self.db.primary())
            .await
            .map_err(db_err("find category"))?;
        Ok(found != 0)
    }

    async fn create_category(&self, name: &str) -> Result<CategoryId, CategoryWriteError> {
        match Proc::call("sp_blog_category_create")
            .bind(name)
            .scalar(self.db.primary())
            .await
        {
            Ok(id) => Ok(id),
            Err(e) if is_duplicate(&e) => Err(CategoryWriteError::DuplicateName),
            Err(e) => Err(InfraError::new("create category", e).into()),
        }
    }

    async fn rename_category(
        &self,
        id: CategoryId,
        name: &str,
    ) -> Result<bool, CategoryWriteError> {
        match Proc::call("sp_blog_category_rename")
            .bind(id)
            .bind(name)
            .scalar(self.db.primary())
            .await
        {
            Ok(found) => Ok(found != 0),
            Err(e) if is_duplicate(&e) => Err(CategoryWriteError::DuplicateName),
            Err(e) => Err(InfraError::new("rename category", e).into()),
        }
    }

    async fn delete_category(&self, id: CategoryId) -> Result<bool, InfraError> {
        let affected = Proc::call("sp_blog_category_delete")
            .bind(id)
            .scalar(self.db.primary())
            .await
            .map_err(db_err("delete category"))?;
        Ok(affected > 0)
    }

    async fn published_posts(
        &self,
        filter: &PostFilter,
        after: Option<FeedCursor>,
        limit: u32,
    ) -> Result<Vec<PostSummary>, InfraError> {
        let rows: Vec<SummaryRow> = Proc::call("sp_blog_feed")
            .bind(filter.category)
            .bind(filter.query.as_deref())
            .bind(after.map(|c| c.published_at.naive_utc()))
            .bind(after.map(|c| c.id))
            .bind(limit)
            .fetch_all(self.db.reader())
            .await
            .map_err(db_err("list posts"))?;
        rows.into_iter().map(PostSummary::try_from).collect()
    }

    async fn featured_post(&self) -> Result<Option<PostSummary>, InfraError> {
        let row: Option<SummaryRow> = Proc::call("sp_blog_featured")
            .fetch_optional(self.db.reader())
            .await
            .map_err(db_err("featured post"))?;
        row.map(PostSummary::try_from).transpose()
    }

    async fn all_posts(&self, filter: &PostFilter) -> Result<Vec<PostRecord>, InfraError> {
        let rows: Vec<RecordRow> = Proc::call("sp_blog_admin_posts")
            .bind(filter.status.map(PostStatus::id))
            .bind(filter.category)
            .bind(filter.query.as_deref())
            .fetch_all(self.db.primary())
            .await
            .map_err(db_err("list all posts"))?;
        rows.into_iter().map(PostRecord::try_from).collect()
    }

    async fn post(
        &self,
        id: PostId,
        viewer: Option<UserId>,
    ) -> Result<Option<PostRecord>, InfraError> {
        let row: Option<RecordRow> = Proc::call("sp_blog_post")
            .bind(id)
            .bind(viewer.map(|v| v.to_string()))
            .fetch_optional(self.db.primary())
            .await
            .map_err(db_err("get post"))?;
        row.map(PostRecord::try_from).transpose()
    }

    async fn neighbours(
        &self,
        id: PostId,
    ) -> Result<(Option<PostLink>, Option<PostLink>), InfraError> {
        let rows: Vec<LinkRow> = Proc::call("sp_blog_post_neighbours")
            .bind(id)
            .fetch_all(self.db.reader())
            .await
            .map_err(db_err("post neighbours"))?;
        let (mut older, mut newer) = (None, None);
        for r in rows {
            let link = PostLink {
                id: r.id,
                slug: r.slug,
                title: r.title,
            };
            match r.direction.as_str() {
                "older" => older = Some(link),
                "newer" => newer = Some(link),
                _ => {}
            }
        }
        Ok((older, newer))
    }

    async fn post_id_by_slug(&self, slug: &str) -> Result<Option<PostId>, InfraError> {
        Proc::call("sp_blog_post_id_by_slug")
            .bind(slug)
            .scalar_optional(self.db.primary())
            .await
            .map_err(db_err("find post by slug"))
    }

    async fn insert_post(
        &self,
        author: UserId,
        draft: &PostDraft,
        slug: &str,
    ) -> Result<PostId, InfraError> {
        Proc::call("sp_blog_post_insert")
            .bind(slug)
            .bind(&draft.title)
            .bind(&draft.image)
            .bind(draft.category_id)
            .bind(&draft.description)
            .bind(&draft.content)
            .bind(draft.status.id())
            .bind(draft.featured)
            .bind(author.to_string())
            .scalar(self.db.primary())
            .await
            .map_err(db_err("insert post"))
    }

    async fn update_post(
        &self,
        id: PostId,
        draft: &PostDraft,
        slug: Option<&str>,
    ) -> Result<bool, InfraError> {
        let affected = Proc::call("sp_blog_post_update")
            .bind(id)
            .bind(&draft.title)
            .bind(&draft.image)
            .bind(draft.category_id)
            .bind(&draft.description)
            .bind(&draft.content)
            .bind(draft.status.id())
            .bind(draft.featured)
            .bind(slug)
            .scalar(self.db.primary())
            .await
            .map_err(db_err("update post"))?;
        Ok(affected > 0)
    }

    async fn delete_post(&self, id: PostId) -> Result<bool, InfraError> {
        let affected = Proc::call("sp_blog_post_delete")
            .bind(id)
            .scalar(self.db.primary())
            .await
            .map_err(db_err("delete post"))?;
        Ok(affected > 0)
    }

    async fn media_referenced(&self, key: &MediaKey) -> Result<bool, InfraError> {
        let used = Proc::call("sp_media_referenced")
            .bind(format!("/media/{}", key.as_str()))
            .scalar(self.db.primary())
            .await
            .map_err(db_err("media in use"))?;
        Ok(used != 0)
    }

    async fn record_share(
        &self,
        post: PostId,
        sharer: &str,
        channel: ShareChannel,
    ) -> Result<u64, InfraError> {
        Proc::call("sp_blog_post_share_record")
            .bind(post)
            .bind(sharer.to_owned())
            .bind(channel.as_str())
            .scalar(self.db.primary())
            .await
            .map(count)
            .map_err(db_err("record share"))
    }

    async fn set_post_like(
        &self,
        post: PostId,
        user: UserId,
        liked: bool,
    ) -> Result<LikeState, InfraError> {
        let row: LikeRow = Proc::call("sp_blog_post_like_set")
            .bind(post)
            .bind(user.to_string())
            .bind(liked)
            .fetch_one(self.db.primary())
            .await
            .map_err(db_err("set post like"))?;
        Ok(row.into())
    }

    async fn comments(
        &self,
        post: PostId,
        viewer: Option<UserId>,
    ) -> Result<Vec<CommentRecord>, InfraError> {
        let rows: Vec<CommentRow> = Proc::call("sp_blog_comments")
            .bind(post)
            .bind(viewer.map(|v| v.to_string()))
            .fetch_all(self.db.primary())
            .await
            .map_err(db_err("list comments"))?;
        rows.into_iter().map(CommentRecord::try_from).collect()
    }

    async fn comment(
        &self,
        id: CommentId,
        viewer: Option<UserId>,
    ) -> Result<Option<CommentRecord>, InfraError> {
        let row: Option<CommentRow> = Proc::call("sp_blog_comment")
            .bind(id)
            .bind(viewer.map(|v| v.to_string()))
            .fetch_optional(self.db.primary())
            .await
            .map_err(db_err("get comment"))?;
        row.map(CommentRecord::try_from).transpose()
    }

    async fn insert_comment(
        &self,
        post: PostId,
        parent: Option<CommentId>,
        author: UserId,
        text: &str,
    ) -> Result<CommentId, InfraError> {
        Proc::call("sp_blog_comment_insert")
            .bind(post)
            .bind(parent)
            .bind(author.to_string())
            .bind(text)
            .scalar(self.db.primary())
            .await
            .map_err(db_err("insert comment"))
    }

    async fn update_comment(&self, id: CommentId, text: &str) -> Result<(), InfraError> {
        Proc::call("sp_blog_comment_update")
            .bind(id)
            .bind(text)
            .execute(self.db.primary())
            .await
            .map(|_| ())
            .map_err(db_err("update comment"))
    }

    async fn soft_delete_comment(&self, id: CommentId) -> Result<(), InfraError> {
        Proc::call("sp_blog_comment_soft_delete")
            .bind(id)
            .execute(self.db.primary())
            .await
            .map(|_| ())
            .map_err(db_err("delete comment"))
    }

    async fn set_comment_like(
        &self,
        comment: CommentId,
        user: UserId,
        liked: bool,
    ) -> Result<LikeState, InfraError> {
        let row: LikeRow = Proc::call("sp_blog_comment_like_set")
            .bind(comment)
            .bind(user.to_string())
            .bind(liked)
            .fetch_one(self.db.primary())
            .await
            .map_err(db_err("set comment like"))?;
        Ok(row.into())
    }
}
