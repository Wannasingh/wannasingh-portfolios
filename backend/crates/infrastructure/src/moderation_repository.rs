//! Reports (`blog_reports`, 009_blog_v2.sql), through stored procedures only.

use async_trait::async_trait;
use chrono::{NaiveDateTime, TimeZone, Utc};
use portfolio_application::moderation::{
    ModerationRepository, ReportId, ReportRow, ReportStatus, ReportTarget,
};
use portfolio_application::InfraError;
use portfolio_domain::blog::{CommentId, PostId, PostStatus};
use portfolio_domain::moderation::{ReportAction, ReportDraft, ReportReason};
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

#[derive(FromRow)]
struct QueueRow {
    id: i64,
    post_id: i64,
    comment_id: Option<i64>,
    reason: String,
    note: Option<String>,
    status: String,
    action: Option<String>,
    created_at: NaiveDateTime,
    resolved_at: Option<NaiveDateTime>,
    reporter_username: String,
    post_slug: String,
    post_title: String,
    post_status_id: i32,
    comment_text: Option<String>,
    comment_deleted: Option<i64>,
    comment_author_username: Option<String>,
    open_for_target: i64,
}

#[derive(FromRow)]
struct TargetRow {
    post_id: i64,
    comment_id: Option<i64>,
    status: String,
}

pub struct MariaDbModerationRepository {
    db: Database,
}

impl MariaDbModerationRepository {
    pub fn new(db: Database) -> Self {
        Self { db }
    }
}

#[async_trait]
impl ModerationRepository for MariaDbModerationRepository {
    async fn create_report(
        &self,
        post: PostId,
        comment: Option<CommentId>,
        reporter: UserId,
        draft: &ReportDraft,
    ) -> Result<bool, InfraError> {
        let created = Proc::call("sp_report_create")
            .bind(post)
            .bind(comment)
            .bind(reporter.to_string())
            .bind(draft.reason.as_str())
            .bind(draft.note.clone())
            .scalar(self.db.primary())
            .await
            .map_err(db_err("create report"))?;
        Ok(created > 0)
    }

    async fn reports(&self, status: Option<ReportStatus>) -> Result<Vec<ReportRow>, InfraError> {
        let rows: Vec<QueueRow> = Proc::call("sp_reports_list")
            .bind(status.map(ReportStatus::as_str))
            .fetch_all(self.db.primary())
            .await
            .map_err(db_err("list reports"))?;
        Ok(rows
            .into_iter()
            .map(|r| {
                let deleted = r.comment_deleted.unwrap_or(0) != 0;
                ReportRow {
                    id: r.id,
                    post_id: r.post_id,
                    post_slug: r.post_slug,
                    post_title: r.post_title,
                    post_published: PostStatus::from_id(r.post_status_id)
                        == Some(PostStatus::Published),
                    comment_id: r.comment_id,
                    comment_text: r.comment_text.filter(|_| !deleted),
                    comment_deleted: deleted,
                    comment_author: r.comment_author_username,
                    reporter: r.reporter_username,
                    reason: ReportReason::parse(&r.reason).unwrap_or(ReportReason::Other),
                    note: r.note,
                    status: ReportStatus::parse(&r.status).unwrap_or(ReportStatus::Open),
                    action: r.action,
                    created_at: utc(r.created_at),
                    resolved_at: r.resolved_at.map(utc),
                    open_for_target: u64::try_from(r.open_for_target).unwrap_or(0),
                }
            })
            .collect())
    }

    async fn report(&self, id: ReportId) -> Result<Option<ReportTarget>, InfraError> {
        let row: Option<TargetRow> = Proc::call("sp_report")
            .bind(id)
            .fetch_optional(self.db.primary())
            .await
            .map_err(db_err("get report"))?;
        Ok(row.map(|r| ReportTarget {
            post_id: r.post_id,
            comment_id: r.comment_id,
            status: ReportStatus::parse(&r.status).unwrap_or(ReportStatus::Open),
        }))
    }

    async fn resolve(
        &self,
        id: ReportId,
        action: ReportAction,
        admin: UserId,
    ) -> Result<u64, InfraError> {
        let (status, action) = action.columns();
        let affected = Proc::call("sp_report_resolve")
            .bind(id)
            .bind(status)
            .bind(action)
            .bind(admin.to_string())
            .scalar(self.db.primary())
            .await
            .map_err(db_err("resolve report"))?;
        Ok(u64::try_from(affected).unwrap_or(0))
    }

    async fn open_count(&self) -> Result<u64, InfraError> {
        let open = Proc::call("sp_reports_open_count")
            .scalar(self.db.primary())
            .await
            .map_err(db_err("count open reports"))?;
        Ok(u64::try_from(open).unwrap_or(0))
    }
}
