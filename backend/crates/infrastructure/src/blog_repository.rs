//! Blog tables on MariaDB.
//!
//! Public lists (posts, categories, neighbours) read from the replica. A single post, its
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
use portfolio_domain::blog::{CategoryId, CommentId, PageRequest, PostDraft, PostId, PostStatus};
use portfolio_domain::media::MediaKey;
use portfolio_domain::UserId;
use sqlx::mysql::MySql;
use sqlx::{FromRow, MySqlPool, QueryBuilder};

use crate::db::Database;

const SUMMARY_COLUMNS: &str = "p.`id`, COALESCE(p.`slug`, '') AS slug, p.`title`, p.`image`, p.`description`, p.`published_at`, \
     c.`id` AS category_id, c.`name` AS category_name, \
     u.`id` AS author_id, u.`name` AS author_name, u.`username` AS author_username, u.`profile_pic` AS author_pic, \
     (SELECT COUNT(*) FROM `blog_likes` l WHERE l.`post_id` = p.`id`) AS like_count, \
     (SELECT COUNT(*) FROM `blog_comments` m WHERE m.`post_id` = p.`id` AND m.`deleted_at` IS NULL) AS comment_count";

const POST_FROM: &str =
    " FROM `blog_posts` p JOIN `users` u ON u.`id` = p.`user_id` LEFT JOIN `blog_categories` c ON c.`id` = p.`category_id`";

const COMMENT_COLUMNS: &str = "m.`id`, m.`post_id`, m.`parent_id`, m.`comment_text`, m.`created_at`, m.`updated_at`, \
     m.`deleted_at` IS NOT NULL AS deleted, \
     u.`id` AS author_id, u.`name` AS author_name, u.`username` AS author_username, u.`profile_pic` AS author_pic, \
     (SELECT COUNT(*) FROM `blog_comment_likes` cl WHERE cl.`comment_id` = m.`id`) AS like_count";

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

/// LIKE pattern for a free-text search, with `%`, `_` and `\` escaped.
fn like_pattern(query: &str) -> String {
    let escaped = query
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

#[derive(FromRow)]
struct SummaryRow {
    id: i64,
    slug: String,
    title: String,
    image: Option<String>,
    description: Option<String>,
    published_at: NaiveDateTime,
    category_id: Option<i64>,
    category_name: Option<String>,
    author_id: String,
    author_name: String,
    author_username: String,
    author_pic: Option<String>,
    like_count: i64,
    comment_count: i64,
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
            like_count: count(r.like_count),
            comment_count: count(r.comment_count),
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
struct CategoryRow {
    id: i64,
    name: String,
    post_count: i64,
}

#[derive(FromRow)]
struct LinkRow {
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

    fn push_filter(builder: &mut QueryBuilder<'_, MySql>, filter: &PostFilter) {
        builder.push(" WHERE 1 = 1");
        if let Some(status) = filter.status {
            builder.push(" AND p.`status_id` = ").push_bind(status.id());
        }
        if let Some(category) = filter.category {
            builder.push(" AND p.`category_id` = ").push_bind(category);
        }
        if let Some(query) = &filter.query {
            let pattern = like_pattern(query);
            builder
                .push(" AND (p.`title` LIKE ")
                .push_bind(pattern.clone())
                .push(" OR p.`description` LIKE ")
                .push_bind(pattern)
                .push(")");
        }
    }

    async fn like_state(
        pool: &MySqlPool,
        sql_count: &str,
        sql_mine: &str,
        id: i64,
        user: &str,
    ) -> Result<LikeState, InfraError> {
        let like_count: i64 = sqlx::query_scalar(sql_count)
            .bind(id)
            .fetch_one(pool)
            .await
            .map_err(db_err("count likes"))?;
        let mine: i64 = sqlx::query_scalar(sql_mine)
            .bind(id)
            .bind(user)
            .fetch_one(pool)
            .await
            .map_err(db_err("own like"))?;
        Ok(LikeState {
            like_count: count(like_count),
            liked_by_me: mine != 0,
        })
    }
}

#[async_trait]
impl BlogRepository for MariaDbBlogRepository {
    async fn categories(&self) -> Result<Vec<Category>, InfraError> {
        let rows: Vec<CategoryRow> = sqlx::query_as(
            "SELECT c.`id`, c.`name`, \
             (SELECT COUNT(*) FROM `blog_posts` p WHERE p.`category_id` = c.`id` AND p.`status_id` = ?) AS post_count \
             FROM `blog_categories` c ORDER BY c.`name`",
        )
        .bind(PostStatus::Published.id())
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
        let found: Option<i64> =
            sqlx::query_scalar("SELECT `id` FROM `blog_categories` WHERE `id` = ?")
                .bind(id)
                .fetch_optional(self.db.primary())
                .await
                .map_err(db_err("find category"))?;
        Ok(found.is_some())
    }

    async fn create_category(&self, name: &str) -> Result<CategoryId, CategoryWriteError> {
        match sqlx::query("INSERT INTO `blog_categories` (`name`) VALUES (?)")
            .bind(name)
            .execute(self.db.primary())
            .await
        {
            Ok(result) => Ok(i64::try_from(result.last_insert_id()).unwrap_or_default()),
            Err(e) if is_duplicate(&e) => Err(CategoryWriteError::DuplicateName),
            Err(e) => Err(InfraError::new("create category", e).into()),
        }
    }

    async fn rename_category(
        &self,
        id: CategoryId,
        name: &str,
    ) -> Result<bool, CategoryWriteError> {
        if !self.category_exists(id).await? {
            return Ok(false);
        }
        match sqlx::query("UPDATE `blog_categories` SET `name` = ? WHERE `id` = ?")
            .bind(name)
            .bind(id)
            .execute(self.db.primary())
            .await
        {
            Ok(_) => Ok(true),
            Err(e) if is_duplicate(&e) => Err(CategoryWriteError::DuplicateName),
            Err(e) => Err(InfraError::new("rename category", e).into()),
        }
    }

    async fn delete_category(&self, id: CategoryId) -> Result<bool, InfraError> {
        let result = sqlx::query("DELETE FROM `blog_categories` WHERE `id` = ?")
            .bind(id)
            .execute(self.db.primary())
            .await
            .map_err(db_err("delete category"))?;
        Ok(result.rows_affected() > 0)
    }

    async fn published_posts(
        &self,
        filter: &PostFilter,
        page: PageRequest,
    ) -> Result<(Vec<PostSummary>, u64), InfraError> {
        let mut total_query = QueryBuilder::<MySql>::new("SELECT COUNT(*) FROM `blog_posts` p");
        Self::push_filter(&mut total_query, filter);
        let total: i64 = total_query
            .build_query_scalar()
            .fetch_one(self.db.reader())
            .await
            .map_err(db_err("count posts"))?;

        let mut list = QueryBuilder::<MySql>::new(format!("SELECT {SUMMARY_COLUMNS}{POST_FROM}"));
        Self::push_filter(&mut list, filter);
        list.push(" ORDER BY p.`published_at` DESC, p.`id` DESC LIMIT ")
            .push_bind(page.limit)
            .push(" OFFSET ")
            .push_bind(page.offset());
        let rows: Vec<SummaryRow> = list
            .build_query_as()
            .fetch_all(self.db.reader())
            .await
            .map_err(db_err("list posts"))?;
        let items = rows
            .into_iter()
            .map(PostSummary::try_from)
            .collect::<Result<_, _>>()?;
        Ok((items, count(total)))
    }

    async fn all_posts(&self, filter: &PostFilter) -> Result<Vec<PostRecord>, InfraError> {
        let mut list = QueryBuilder::<MySql>::new(format!(
            "SELECT {SUMMARY_COLUMNS}, p.`content`, p.`status_id`, p.`updated_at`, 0 AS liked_by_me{POST_FROM}"
        ));
        Self::push_filter(&mut list, filter);
        list.push(
            " ORDER BY COALESCE(p.`updated_at`, p.`published_at`) DESC, p.`id` DESC LIMIT 500",
        );
        let rows: Vec<RecordRow> = list
            .build_query_as()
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
        let sql = format!(
            "SELECT {SUMMARY_COLUMNS}, p.`content`, p.`status_id`, p.`updated_at`, \
             CAST(EXISTS(SELECT 1 FROM `blog_likes` l WHERE l.`post_id` = p.`id` AND l.`user_id` = ?) AS SIGNED) AS liked_by_me\
             {POST_FROM} WHERE p.`id` = ?"
        );
        let row: Option<RecordRow> = sqlx::query_as(&sql)
            .bind(viewer.map(|v| v.to_string()))
            .bind(id)
            .fetch_optional(self.db.primary())
            .await
            .map_err(db_err("get post"))?;
        row.map(PostRecord::try_from).transpose()
    }

    async fn neighbours(
        &self,
        id: PostId,
    ) -> Result<(Option<PostLink>, Option<PostLink>), InfraError> {
        let published = PostStatus::Published.id();
        let older: Option<LinkRow> = sqlx::query_as(
            "SELECT n.`id`, COALESCE(n.`slug`, '') AS slug, n.`title` FROM `blog_posts` n JOIN `blog_posts` p ON p.`id` = ? \
             WHERE n.`status_id` = ? AND (n.`published_at`, n.`id`) < (p.`published_at`, p.`id`) \
             ORDER BY n.`published_at` DESC, n.`id` DESC LIMIT 1",
        )
        .bind(id)
        .bind(published)
        .fetch_optional(self.db.reader())
        .await
        .map_err(db_err("older post"))?;
        let newer: Option<LinkRow> = sqlx::query_as(
            "SELECT n.`id`, COALESCE(n.`slug`, '') AS slug, n.`title` FROM `blog_posts` n JOIN `blog_posts` p ON p.`id` = ? \
             WHERE n.`status_id` = ? AND (n.`published_at`, n.`id`) > (p.`published_at`, p.`id`) \
             ORDER BY n.`published_at` ASC, n.`id` ASC LIMIT 1",
        )
        .bind(id)
        .bind(published)
        .fetch_optional(self.db.reader())
        .await
        .map_err(db_err("newer post"))?;
        let link = |r: LinkRow| PostLink {
            id: r.id,
            slug: r.slug,
            title: r.title,
        };
        Ok((older.map(link), newer.map(link)))
    }

    async fn post_id_by_slug(&self, slug: &str) -> Result<Option<PostId>, InfraError> {
        sqlx::query_scalar("SELECT `id` FROM `blog_posts` WHERE `slug` = ?")
            .bind(slug)
            .fetch_optional(self.db.primary())
            .await
            .map_err(db_err("find post by slug"))
    }

    async fn insert_post(
        &self,
        author: UserId,
        draft: &PostDraft,
        slug: &str,
    ) -> Result<PostId, InfraError> {
        let result = sqlx::query(
            "INSERT INTO `blog_posts` (`slug`, `title`, `image`, `category_id`, `description`, `content`, `status_id`, `user_id`, `published_at`) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(6))",
        )
        .bind(slug)
        .bind(&draft.title)
        .bind(&draft.image)
        .bind(draft.category_id)
        .bind(&draft.description)
        .bind(&draft.content)
        .bind(draft.status.id())
        .bind(author.to_string())
        .execute(self.db.primary())
        .await
        .map_err(db_err("insert post"))?;
        Ok(i64::try_from(result.last_insert_id()).unwrap_or_default())
    }

    async fn update_post(
        &self,
        id: PostId,
        draft: &PostDraft,
        slug: Option<&str>,
    ) -> Result<bool, InfraError> {
        // A draft going live is dated now; edits to a live post keep its date.
        let result = sqlx::query(
            "UPDATE `blog_posts` SET \
             `published_at` = IF(`status_id` <> ? AND ? = ?, UTC_TIMESTAMP(6), `published_at`), \
             `title` = ?, `image` = ?, `category_id` = ?, `description` = ?, `content` = ?, `status_id` = ?, \
             `slug` = COALESCE(?, `slug`), `updated_at` = UTC_TIMESTAMP(6) WHERE `id` = ?",
        )
        .bind(PostStatus::Published.id())
        .bind(draft.status.id())
        .bind(PostStatus::Published.id())
        .bind(&draft.title)
        .bind(&draft.image)
        .bind(draft.category_id)
        .bind(&draft.description)
        .bind(&draft.content)
        .bind(draft.status.id())
        .bind(slug)
        .bind(id)
        .execute(self.db.primary())
        .await
        .map_err(db_err("update post"))?;
        Ok(result.rows_affected() > 0)
    }

    async fn delete_post(&self, id: PostId) -> Result<bool, InfraError> {
        let result = sqlx::query("DELETE FROM `blog_posts` WHERE `id` = ?")
            .bind(id)
            .execute(self.db.primary())
            .await
            .map_err(db_err("delete post"))?;
        Ok(result.rows_affected() > 0)
    }

    async fn media_referenced(&self, key: &MediaKey) -> Result<bool, InfraError> {
        // Keys contain only [a-z0-9/.], so they carry no LIKE wildcards.
        let path = format!("/media/{}", key.as_str());
        let used: i64 = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM `blog_posts` WHERE `image` = ? OR `content` LIKE ?) \
             OR EXISTS(SELECT 1 FROM `users` WHERE `profile_pic` = ?)",
        )
        .bind(&path)
        .bind(format!("%{path}%"))
        .bind(&path)
        .fetch_one(self.db.primary())
        .await
        .map_err(db_err("media in use"))?;
        Ok(used != 0)
    }

    async fn set_post_like(
        &self,
        post: PostId,
        user: UserId,
        liked: bool,
    ) -> Result<LikeState, InfraError> {
        let user = user.to_string();
        let sql = if liked {
            "INSERT IGNORE INTO `blog_likes` (`post_id`, `user_id`) VALUES (?, ?)"
        } else {
            "DELETE FROM `blog_likes` WHERE `post_id` = ? AND `user_id` = ?"
        };
        sqlx::query(sql)
            .bind(post)
            .bind(&user)
            .execute(self.db.primary())
            .await
            .map_err(db_err("set post like"))?;
        Self::like_state(
            self.db.primary(),
            "SELECT COUNT(*) FROM `blog_likes` WHERE `post_id` = ?",
            "SELECT COUNT(*) FROM `blog_likes` WHERE `post_id` = ? AND `user_id` = ?",
            post,
            &user,
        )
        .await
    }

    async fn comments(
        &self,
        post: PostId,
        viewer: Option<UserId>,
    ) -> Result<Vec<CommentRecord>, InfraError> {
        let sql = format!(
            "SELECT {COMMENT_COLUMNS}, \
             CAST(EXISTS(SELECT 1 FROM `blog_comment_likes` cl WHERE cl.`comment_id` = m.`id` AND cl.`user_id` = ?) AS SIGNED) AS liked_by_me \
             FROM `blog_comments` m JOIN `users` u ON u.`id` = m.`user_id` \
             WHERE m.`post_id` = ? ORDER BY m.`created_at`, m.`id` LIMIT 2000"
        );
        let rows: Vec<CommentRow> = sqlx::query_as(&sql)
            .bind(viewer.map(|v| v.to_string()))
            .bind(post)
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
        let sql = format!(
            "SELECT {COMMENT_COLUMNS}, \
             CAST(EXISTS(SELECT 1 FROM `blog_comment_likes` cl WHERE cl.`comment_id` = m.`id` AND cl.`user_id` = ?) AS SIGNED) AS liked_by_me \
             FROM `blog_comments` m JOIN `users` u ON u.`id` = m.`user_id` WHERE m.`id` = ?"
        );
        let row: Option<CommentRow> = sqlx::query_as(&sql)
            .bind(viewer.map(|v| v.to_string()))
            .bind(id)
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
        let result = sqlx::query(
            "INSERT INTO `blog_comments` (`post_id`, `parent_id`, `user_id`, `comment_text`) VALUES (?, ?, ?, ?)",
        )
        .bind(post)
        .bind(parent)
        .bind(author.to_string())
        .bind(text)
        .execute(self.db.primary())
        .await
        .map_err(db_err("insert comment"))?;
        Ok(i64::try_from(result.last_insert_id()).unwrap_or_default())
    }

    async fn update_comment(&self, id: CommentId, text: &str) -> Result<(), InfraError> {
        sqlx::query("UPDATE `blog_comments` SET `comment_text` = ?, `updated_at` = UTC_TIMESTAMP(6) WHERE `id` = ? AND `deleted_at` IS NULL")
            .bind(text)
            .bind(id)
            .execute(self.db.primary())
            .await
            .map(|_| ())
            .map_err(db_err("update comment"))
    }

    async fn soft_delete_comment(&self, id: CommentId) -> Result<(), InfraError> {
        // The text goes too: a deleted comment keeps only its place in the thread.
        sqlx::query("UPDATE `blog_comments` SET `comment_text` = '', `deleted_at` = UTC_TIMESTAMP(6) WHERE `id` = ?")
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
        let user = user.to_string();
        let sql = if liked {
            "INSERT IGNORE INTO `blog_comment_likes` (`comment_id`, `user_id`) VALUES (?, ?)"
        } else {
            "DELETE FROM `blog_comment_likes` WHERE `comment_id` = ? AND `user_id` = ?"
        };
        sqlx::query(sql)
            .bind(comment)
            .bind(&user)
            .execute(self.db.primary())
            .await
            .map_err(db_err("set comment like"))?;
        Self::like_state(
            self.db.primary(),
            "SELECT COUNT(*) FROM `blog_comment_likes` WHERE `comment_id` = ?",
            "SELECT COUNT(*) FROM `blog_comment_likes` WHERE `comment_id` = ? AND `user_id` = ?",
            comment,
            &user,
        )
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_wildcards_are_escaped() {
        assert_eq!(like_pattern("50%_off\\"), "%50\\%\\_off\\\\%");
        assert_eq!(like_pattern("galera"), "%galera%");
    }
}
