//! Reports on posts and comments, and the admin queue that handles them.

use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use portfolio_domain::blog::{CommentId, PostId, PostStatus};
use portfolio_domain::moderation::{ReportAction, ReportDraft, ReportReason};
use portfolio_domain::{FieldErrors, Role, UserId};

use crate::blog::BlogRepository;
use crate::error::{AppError, InfraError};
use crate::ports::Session;

pub type ReportId = i64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReportStatus {
    Open,
    Dismissed,
    Actioned,
}

impl ReportStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Open => "open",
            Self::Dismissed => "dismissed",
            Self::Actioned => "actioned",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "open" => Some(Self::Open),
            "dismissed" => Some(Self::Dismissed),
            "actioned" => Some(Self::Actioned),
            _ => None,
        }
    }
}

/// One report in the admin queue, with what it points at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReportRow {
    pub id: ReportId,
    pub post_id: PostId,
    pub post_slug: String,
    pub post_title: String,
    pub post_published: bool,
    pub comment_id: Option<CommentId>,
    pub comment_text: Option<String>,
    pub comment_deleted: bool,
    pub comment_author: Option<String>,
    pub reporter: String,
    pub reason: ReportReason,
    pub note: Option<String>,
    pub status: ReportStatus,
    pub action: Option<String>,
    pub created_at: DateTime<Utc>,
    pub resolved_at: Option<DateTime<Utc>>,
    /// Open reports on the same post or comment (this one included while open).
    pub open_for_target: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ReportTarget {
    pub post_id: PostId,
    pub comment_id: Option<CommentId>,
    pub status: ReportStatus,
}

#[async_trait]
pub trait ModerationRepository: Send + Sync {
    /// `false` when this person already reported this post or comment.
    async fn create_report(
        &self,
        post: PostId,
        comment: Option<CommentId>,
        reporter: UserId,
        draft: &ReportDraft,
    ) -> Result<bool, InfraError>;
    async fn reports(&self, status: Option<ReportStatus>) -> Result<Vec<ReportRow>, InfraError>;
    async fn report(&self, id: ReportId) -> Result<Option<ReportTarget>, InfraError>;
    /// Closes every open report on the same target; returns how many closed.
    async fn resolve(
        &self,
        id: ReportId,
        action: ReportAction,
        admin: UserId,
    ) -> Result<u64, InfraError>;
    async fn open_count(&self) -> Result<u64, InfraError>;
}

#[derive(Clone)]
pub struct ModerationService {
    reports: Arc<dyn ModerationRepository>,
    blog: Arc<dyn BlogRepository>,
}

/// What a report call answers: whether it is new (a repeat is not an error).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Reported {
    pub created: bool,
}

impl ModerationService {
    pub fn new(reports: Arc<dyn ModerationRepository>, blog: Arc<dyn BlogRepository>) -> Self {
        Self { reports, blog }
    }

    fn require_admin(viewer: &Session) -> Result<(), AppError> {
        if viewer.role == Role::Admin {
            Ok(())
        } else {
            Err(AppError::Forbidden)
        }
    }

    pub async fn report_post(
        &self,
        post: PostId,
        viewer: &Session,
        reason: &str,
        note: Option<&str>,
    ) -> Result<Reported, AppError> {
        let draft = ReportDraft::parse(reason, note).map_err(AppError::Validation)?;
        let record = match self.blog.post(post, None).await? {
            Some(record) if record.status == PostStatus::Published => record,
            _ => return Err(AppError::NotFound),
        };
        if record.summary.author.id == viewer.user_id {
            return Err(own_content());
        }
        let created = self
            .reports
            .create_report(post, None, viewer.user_id, &draft)
            .await?;
        if created {
            tracing::info!(
                post_id = post,
                reason = draft.reason.as_str(),
                "post reported"
            );
        }
        Ok(Reported { created })
    }

    pub async fn report_comment(
        &self,
        comment: CommentId,
        viewer: &Session,
        reason: &str,
        note: Option<&str>,
    ) -> Result<Reported, AppError> {
        let draft = ReportDraft::parse(reason, note).map_err(AppError::Validation)?;
        let record = match self.blog.comment(comment, None).await? {
            Some(record) if !record.deleted => record,
            _ => return Err(AppError::NotFound),
        };
        if record.author.id == viewer.user_id {
            return Err(own_content());
        }
        let created = self
            .reports
            .create_report(record.post_id, Some(comment), viewer.user_id, &draft)
            .await?;
        if created {
            tracing::info!(
                comment_id = comment,
                reason = draft.reason.as_str(),
                "comment reported"
            );
        }
        Ok(Reported { created })
    }

    pub async fn queue(
        &self,
        viewer: &Session,
        status: Option<&str>,
    ) -> Result<Vec<ReportRow>, AppError> {
        Self::require_admin(viewer)?;
        let status = match status.filter(|s| !s.is_empty() && *s != "all") {
            None => None,
            Some(raw) => Some(ReportStatus::parse(raw).ok_or_else(|| {
                AppError::Validation(FieldErrors::single("status", "Unknown status"))
            })?),
        };
        Ok(self.reports.reports(status).await?)
    }

    pub async fn open_count(&self, viewer: &Session) -> Result<u64, AppError> {
        Self::require_admin(viewer)?;
        Ok(self.reports.open_count().await?)
    }

    /// Applies the action, then closes every open report on the same target.
    pub async fn resolve(
        &self,
        viewer: &Session,
        id: ReportId,
        action: &str,
    ) -> Result<u64, AppError> {
        Self::require_admin(viewer)?;
        let action = ReportAction::parse(action).ok_or_else(|| {
            AppError::Validation(FieldErrors::single(
                "action",
                "Choose dismiss, remove_comment or unpublish_post",
            ))
        })?;
        let target = self.reports.report(id).await?.ok_or(AppError::NotFound)?;
        if target.status != ReportStatus::Open {
            return Err(AppError::Conflict(FieldErrors::single(
                "id",
                "This report is already closed",
            )));
        }
        match action {
            ReportAction::Dismiss => {}
            ReportAction::RemoveComment => {
                let comment = target.comment_id.ok_or_else(|| {
                    AppError::Validation(FieldErrors::single(
                        "action",
                        "This report is about a post, not a comment",
                    ))
                })?;
                self.blog.soft_delete_comment(comment).await?;
            }
            ReportAction::UnpublishPost => {
                self.blog.unpublish_post(target.post_id).await?;
            }
        }
        let closed = self.reports.resolve(id, action, viewer.user_id).await?;
        tracing::info!(report_id = id, action = ?action, closed, "reports resolved");
        Ok(closed)
    }
}

fn own_content() -> AppError {
    AppError::Validation(FieldErrors::single(
        "reason",
        "You can't report your own content",
    ))
}

#[cfg(test)]
mod service_tests;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn statuses_round_trip() {
        for s in [
            ReportStatus::Open,
            ReportStatus::Dismissed,
            ReportStatus::Actioned,
        ] {
            assert_eq!(ReportStatus::parse(s.as_str()), Some(s));
        }
        assert_eq!(ReportStatus::parse("pending"), None);
    }
}
