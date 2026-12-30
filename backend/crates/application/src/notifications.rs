//! Notifications about activity on your posts and comments (PF-14). The database writes them
//! (triggers in 010_messages_notifications.sql); this reads and marks them.

use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use portfolio_domain::messaging::{page_limit, parse_id_cursor, NotificationKind};
use portfolio_domain::UserId;

use crate::error::{AppError, InfraError};
use crate::ports::Session;

pub type NotificationId = i64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Actor {
    pub username: String,
    pub name: String,
    pub avatar: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Notification {
    pub id: NotificationId,
    pub kind: NotificationKind,
    pub created_at: DateTime<Utc>,
    pub read: bool,
    /// None when the account that acted is gone.
    pub actor: Option<Actor>,
    pub post_slug: Option<String>,
    pub post_title: Option<String>,
    pub comment_id: Option<i64>,
    pub comment_excerpt: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NotificationPage {
    pub items: Vec<Notification>,
    pub next_cursor: Option<NotificationId>,
}

#[async_trait]
pub trait NotificationRepository: Send + Sync {
    /// Newest first, ids below `before`, at most `limit` rows.
    async fn list(
        &self,
        user: UserId,
        before: Option<NotificationId>,
        limit: u32,
    ) -> Result<Vec<Notification>, InfraError>;
    async fn unread_count(&self, user: UserId) -> Result<u64, InfraError>;
    /// Marks every unread one up to `up_to` (all when None) read; how many changed.
    async fn mark_read(
        &self,
        user: UserId,
        up_to: Option<NotificationId>,
    ) -> Result<u64, InfraError>;
}

#[derive(Clone)]
pub struct NotificationService {
    repo: Arc<dyn NotificationRepository>,
}

impl NotificationService {
    pub fn new(repo: Arc<dyn NotificationRepository>) -> Self {
        Self { repo }
    }

    pub async fn list(
        &self,
        viewer: &Session,
        cursor: Option<&str>,
        limit: Option<u32>,
    ) -> Result<NotificationPage, AppError> {
        let before = parse_id_cursor(cursor).map_err(AppError::Validation)?;
        let limit = page_limit(limit);
        // One extra row tells whether there is a next page.
        let mut items = self.repo.list(viewer.user_id, before, limit + 1).await?;
        let more = items.len() > limit as usize;
        items.truncate(limit as usize);
        let next_cursor = if more {
            items.last().map(|n| n.id)
        } else {
            None
        };
        Ok(NotificationPage { items, next_cursor })
    }

    pub async fn unread_count(&self, viewer: &Session) -> Result<u64, AppError> {
        Ok(self.repo.unread_count(viewer.user_id).await?)
    }

    pub async fn mark_read(
        &self,
        viewer: &Session,
        up_to: Option<NotificationId>,
    ) -> Result<u64, AppError> {
        Ok(self.repo.mark_read(viewer.user_id, up_to).await?)
    }
}

#[cfg(test)]
mod tests;
