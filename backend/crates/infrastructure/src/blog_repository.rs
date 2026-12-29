//! Blog tables on MariaDB, through the stored procedures in `007`–`009_*.sql`.
//! No SQL lives here beyond `CALL`: the queries, filters and rules are in the database.
//!
//! Public lists (feed, hero, categories, neighbours) read from the replica. A single post, its
//! comments and like state read from the primary, because readers expect to see their own
//! comment or like on the very next request.

use std::str::FromStr;

use async_trait::async_trait;
use chrono::{NaiveDateTime, TimeZone, Utc};
use portfolio_application::blog::{
    AuthorRef, BlogRepository, Category, CategoryDeleted, CategoryRef, CategoryWriteError,
    CommentRecord, LikeState, ParentCategory, PostFilter, PostLink, PostRecord, PostSummary,
    PostWriteError, PublicProfile, Repost, RepostState, Series, SeriesPart, SeriesRef,
    SeriesWriteError,
};
use portfolio_application::InfraError;
use portfolio_domain::blog::{
    CategoryId, CommentId, FeedCursor, PartLabel, PostDraft, PostId, PostStatus, SeriesDraft,
    SeriesId, ShareChannel,
};
use portfolio_domain::media::MediaKey;
use portfolio_domain::post_media::{MediaItemKind, PostMedia};
use portfolio_domain::{Role, UserId};
use serde::{Deserialize, Serialize};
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

/// One gallery item as JSON, both in `media_json` (read) and `p_media` (write).
#[derive(Serialize, Deserialize)]
struct MediaJson {
    kind: String,
    url: String,
    width: Option<u32>,
    height: Option<u32>,
    alt: Option<String>,
}

fn media_from_json(raw: Option<&str>) -> Result<Vec<PostMedia>, InfraError> {
    let Some(raw) = raw else {
        return Ok(Vec::new());
    };
    let items: Vec<MediaJson> =
        serde_json::from_str(raw).map_err(|e| InfraError::new("post media json", e))?;
    Ok(items
        .into_iter()
        .filter_map(|m| {
            Some(PostMedia {
                kind: MediaItemKind::parse(&m.kind)?,
                url: m.url,
                width: m.width,
                height: m.height,
                alt: m.alt,
            })
        })
        .collect())
}

fn media_to_json(media: &[PostMedia]) -> Result<String, InfraError> {
    let items: Vec<MediaJson> = media
        .iter()
        .map(|m| MediaJson {
            kind: m.kind.as_str().to_owned(),
            url: m.url.clone(),
            width: m.width,
            height: m.height,
            alt: m.alt.clone(),
        })
        .collect();
    serde_json::to_string(&items).map_err(|e| InfraError::new("post media json", e))
}

#[derive(FromRow)]
struct SummaryRow {
    id: i64,
    slug: String,
    title: String,
    image: Option<String>,
    media_json: Option<String>,
    description: Option<String>,
    published_at: NaiveDateTime,
    featured_rank: Option<u16>,
    category_id: Option<i64>,
    category_name: Option<String>,
    category_parent_id: Option<i64>,
    category_parent_name: Option<String>,
    series_id: Option<i64>,
    series_title: Option<String>,
    series_part_label: Option<String>,
    series_position: Option<u16>,
    author_id: String,
    author_name: String,
    author_username: String,
    author_pic: Option<String>,
    like_count: i64,
    comment_count: i64,
    share_count: i64,
    repost_count: i64,
    view_count: i64,
}

impl TryFrom<SummaryRow> for PostSummary {
    type Error = InfraError;
    fn try_from(r: SummaryRow) -> Result<Self, InfraError> {
        let parent = r
            .category_parent_id
            .zip(r.category_parent_name)
            .map(|(id, name)| ParentCategory { id, name });
        Ok(PostSummary {
            id: r.id,
            slug: r.slug,
            title: r.title,
            image: r.image,
            media: media_from_json(r.media_json.as_deref())?,
            description: r.description,
            category: r
                .category_id
                .zip(r.category_name)
                .map(|(id, name)| CategoryRef { id, name, parent }),
            series: match (r.series_id, r.series_title) {
                (Some(id), Some(title)) => Some(SeriesRef {
                    id,
                    title,
                    part_label: r
                        .series_part_label
                        .as_deref()
                        .and_then(PartLabel::parse)
                        .unwrap_or(PartLabel::Part),
                    position: r.series_position,
                }),
                _ => None,
            },
            author: author(&r.author_id, r.author_name, r.author_username, r.author_pic)?,
            published_at: utc(r.published_at),
            featured_rank: r.featured_rank,
            like_count: count(r.like_count),
            comment_count: count(r.comment_count),
            share_count: count(r.share_count),
            repost_count: count(r.repost_count),
            view_count: count(r.view_count),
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
    reposted_by_me: i64,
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
            reposted_by_me: r.reposted_by_me != 0,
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
    parent_id: Option<i64>,
    post_count: i64,
}

#[derive(FromRow)]
struct RepostCountRow {
    repost_count: i64,
    mine: i64,
}

#[derive(FromRow)]
struct SeriesRow {
    id: i64,
    title: String,
    part_label: String,
    description: Option<String>,
    post_count: i64,
}

#[derive(FromRow)]
struct PartRow {
    id: i64,
    slug: String,
    title: String,
    /// The procedure returns it as INT.
    position: Option<i32>,
}

#[derive(FromRow)]
struct ProfileRow {
    id: String,
    name: String,
    username: String,
    profile_pic: Option<String>,
    bio: Option<String>,
    role: String,
    created_at: NaiveDateTime,
    repost_count: i64,
}

#[derive(FromRow)]
struct RepostRow {
    #[sqlx(flatten)]
    summary: SummaryRow,
    reposted_at: NaiveDateTime,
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

fn duplicate_on(error: &sqlx::Error, key: &str) -> bool {
    is_duplicate(error)
        && error
            .as_database_error()
            .is_some_and(|e| e.message().contains(key))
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
                parent_id: r.parent_id,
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

    async fn create_category(
        &self,
        name: &str,
        parent: Option<CategoryId>,
    ) -> Result<CategoryId, CategoryWriteError> {
        match Proc::call("sp_blog_category_create")
            .bind(name)
            .bind(parent)
            .scalar(self.db.primary())
            .await
        {
            Ok(id) if id < 0 => Err(CategoryWriteError::BadParent),
            Ok(id) => Ok(id),
            Err(e) if is_duplicate(&e) => Err(CategoryWriteError::DuplicateName),
            Err(e) => Err(InfraError::new("create category", e).into()),
        }
    }

    async fn update_category(
        &self,
        id: CategoryId,
        name: &str,
        parent: Option<CategoryId>,
    ) -> Result<bool, CategoryWriteError> {
        match Proc::call("sp_blog_category_update")
            .bind(id)
            .bind(name)
            .bind(parent)
            .scalar(self.db.primary())
            .await
        {
            Ok(found) if found < 0 => Err(CategoryWriteError::BadParent),
            Ok(found) => Ok(found != 0),
            Err(e) if is_duplicate(&e) => Err(CategoryWriteError::DuplicateName),
            Err(e) => Err(InfraError::new("update category", e).into()),
        }
    }

    async fn delete_category(&self, id: CategoryId) -> Result<CategoryDeleted, InfraError> {
        let affected = Proc::call("sp_blog_category_delete")
            .bind(id)
            .scalar(self.db.primary())
            .await
            .map_err(db_err("delete category"))?;
        Ok(match affected {
            a if a < 0 => CategoryDeleted::HasSubcategories,
            0 => CategoryDeleted::Missing,
            _ => CategoryDeleted::Deleted,
        })
    }

    async fn series_list(&self) -> Result<Vec<Series>, InfraError> {
        let rows: Vec<SeriesRow> = Proc::call("sp_blog_series_list")
            .fetch_all(self.db.primary())
            .await
            .map_err(db_err("list series"))?;
        Ok(rows
            .into_iter()
            .map(|r| Series {
                id: r.id,
                title: r.title,
                part_label: PartLabel::parse(&r.part_label).unwrap_or(PartLabel::Part),
                description: r.description,
                post_count: count(r.post_count),
            })
            .collect())
    }

    async fn series_exists(&self, id: SeriesId) -> Result<bool, InfraError> {
        let found = Proc::call("sp_blog_series_exists")
            .bind(id)
            .scalar(self.db.primary())
            .await
            .map_err(db_err("find series"))?;
        Ok(found != 0)
    }

    async fn create_series(&self, draft: &SeriesDraft) -> Result<SeriesId, SeriesWriteError> {
        match Proc::call("sp_blog_series_create")
            .bind(draft.title.clone())
            .bind(draft.part_label.as_str())
            .bind(draft.description.clone())
            .scalar(self.db.primary())
            .await
        {
            Ok(id) => Ok(id),
            Err(e) if is_duplicate(&e) => Err(SeriesWriteError::DuplicateTitle),
            Err(e) => Err(InfraError::new("create series", e).into()),
        }
    }

    async fn update_series(
        &self,
        id: SeriesId,
        draft: &SeriesDraft,
    ) -> Result<bool, SeriesWriteError> {
        match Proc::call("sp_blog_series_update")
            .bind(id)
            .bind(draft.title.clone())
            .bind(draft.part_label.as_str())
            .bind(draft.description.clone())
            .scalar(self.db.primary())
            .await
        {
            Ok(found) => Ok(found != 0),
            Err(e) if is_duplicate(&e) => Err(SeriesWriteError::DuplicateTitle),
            Err(e) => Err(InfraError::new("update series", e).into()),
        }
    }

    async fn delete_series(&self, id: SeriesId) -> Result<bool, InfraError> {
        let affected = Proc::call("sp_blog_series_delete")
            .bind(id)
            .scalar(self.db.primary())
            .await
            .map_err(db_err("delete series"))?;
        Ok(affected > 0)
    }

    async fn series_parts(&self, id: SeriesId) -> Result<Vec<SeriesPart>, InfraError> {
        let rows: Vec<PartRow> = Proc::call("sp_blog_series_parts")
            .bind(id)
            .fetch_all(self.db.reader())
            .await
            .map_err(db_err("series parts"))?;
        Ok(rows
            .into_iter()
            .map(|r| SeriesPart {
                id: r.id,
                slug: r.slug,
                title: r.title,
                position: r.position.and_then(|p| u16::try_from(p).ok()),
            })
            .collect())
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

    async fn featured_posts(&self) -> Result<Vec<PostSummary>, InfraError> {
        let rows: Vec<SummaryRow> = Proc::call("sp_blog_featured_list")
            .fetch_all(self.db.reader())
            .await
            .map_err(db_err("featured posts"))?;
        rows.into_iter().map(PostSummary::try_from).collect()
    }

    async fn set_featured_order(&self, ids: &[PostId]) -> Result<u32, InfraError> {
        let json = serde_json::to_string(ids).map_err(|e| InfraError::new("featured json", e))?;
        let featured = Proc::call("sp_blog_featured_order")
            .bind(json)
            .scalar(self.db.primary())
            .await
            .map_err(db_err("set featured order"))?;
        Ok(u32::try_from(featured).unwrap_or(0))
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
    ) -> Result<PostId, PostWriteError> {
        let result = Proc::call("sp_blog_post_insert")
            .bind(slug)
            .bind(&draft.title)
            .bind(draft.category_id)
            .bind(draft.series.map(|s| s.series_id))
            .bind(draft.series.map(|s| s.position))
            .bind(&draft.description)
            .bind(&draft.content)
            .bind(draft.status.id())
            .bind(draft.featured)
            .bind(author.to_string())
            .bind(media_to_json(&draft.media)?)
            .scalar(self.db.primary())
            .await;
        post_write(result, "insert post")
    }

    async fn update_post(
        &self,
        id: PostId,
        draft: &PostDraft,
        slug: Option<&str>,
    ) -> Result<bool, PostWriteError> {
        let result = Proc::call("sp_blog_post_update")
            .bind(id)
            .bind(&draft.title)
            .bind(draft.category_id)
            .bind(draft.series.map(|s| s.series_id))
            .bind(draft.series.map(|s| s.position))
            .bind(&draft.description)
            .bind(&draft.content)
            .bind(draft.status.id())
            .bind(draft.featured)
            .bind(slug)
            .bind(media_to_json(&draft.media)?)
            .scalar(self.db.primary())
            .await;
        post_write(result, "update post").map(|affected| affected > 0)
    }

    async fn unpublish_post(&self, id: PostId) -> Result<bool, InfraError> {
        let affected = Proc::call("sp_blog_post_unpublish")
            .bind(id)
            .scalar(self.db.primary())
            .await
            .map_err(db_err("unpublish post"))?;
        Ok(affected > 0)
    }

    async fn record_view(&self, post: PostId, viewer: &str) -> Result<u64, InfraError> {
        Proc::call("sp_blog_post_view_record")
            .bind(post)
            .bind(viewer.to_owned())
            .scalar(self.db.primary())
            .await
            .map(count)
            .map_err(db_err("record view"))
    }

    async fn set_repost(
        &self,
        post: PostId,
        user: UserId,
        on: bool,
    ) -> Result<RepostState, InfraError> {
        let row: RepostCountRow = Proc::call("sp_blog_repost_set")
            .bind(post)
            .bind(user.to_string())
            .bind(on)
            .fetch_one(self.db.primary())
            .await
            .map_err(db_err("set repost"))?;
        Ok(RepostState {
            repost_count: count(row.repost_count),
            reposted_by_me: row.mine != 0,
        })
    }

    async fn public_profile(&self, username: &str) -> Result<Option<PublicProfile>, InfraError> {
        let row: Option<ProfileRow> = Proc::call("sp_user_public")
            .bind(username.to_owned())
            .fetch_optional(self.db.reader())
            .await
            .map_err(db_err("public profile"))?;
        row.map(|r| {
            Ok(PublicProfile {
                id: UserId::from_str(&r.id).map_err(|e| InfraError::new("user id", e))?,
                name: r.name,
                username: r.username,
                profile_pic: r.profile_pic,
                bio: r.bio,
                role: Role::from_str(&r.role).unwrap_or(Role::User),
                joined_at: utc(r.created_at),
                repost_count: count(r.repost_count),
            })
        })
        .transpose()
    }

    async fn user_reposts(
        &self,
        user: UserId,
        after: Option<FeedCursor>,
        limit: u32,
    ) -> Result<Vec<Repost>, InfraError> {
        let rows: Vec<RepostRow> = Proc::call("sp_user_reposts")
            .bind(user.to_string())
            .bind(after.map(|c| c.published_at.naive_utc()))
            .bind(after.map(|c| c.id))
            .bind(limit)
            .fetch_all(self.db.reader())
            .await
            .map_err(db_err("user reposts"))?;
        rows.into_iter()
            .map(|r| {
                Ok(Repost {
                    reposted_at: utc(r.reposted_at),
                    post: r.summary.try_into()?,
                })
            })
            .collect()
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

fn post_write(
    result: Result<i64, sqlx::Error>,
    context: &'static str,
) -> Result<i64, PostWriteError> {
    match result {
        Ok(value) => Ok(value),
        Err(e) if duplicate_on(&e, "uq_blog_posts_series_position") => {
            Err(PostWriteError::SeriesPositionTaken)
        }
        Err(e) => Err(InfraError::new(context, e).into()),
    }
}
