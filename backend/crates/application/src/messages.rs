//! Direct messages between two signed-in people (PF-14). Membership, blocks and the send
//! limit are enforced in the stored procedures; this layer validates input and maps their
//! answers to errors.

use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use portfolio_domain::messaging::{page_limit, parse_id_cursor, MessageText};
use portfolio_domain::{FieldErrors, UserId};

use crate::blog::BlogRepository;
use crate::error::{AppError, InfraError};
use crate::ports::Session;

pub type ConversationId = i64;
pub type MessageId = i64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Person {
    pub username: String,
    pub name: String,
    pub avatar: Option<String>,
}

/// One row of the inbox.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConversationSummary {
    pub id: ConversationId,
    pub other: Person,
    pub last_message_id: MessageId,
    pub last_message_at: DateTime<Utc>,
    pub last_body: String,
    pub last_from_me: bool,
    pub unread: u64,
}

/// A conversation as one of its two members sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Conversation {
    pub id: ConversationId,
    pub other: Person,
    /// Messages up to this id have been read by the other person (read receipts).
    pub other_last_read_id: MessageId,
    pub blocked_by_me: bool,
    pub blocked_me: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Message {
    pub id: MessageId,
    pub body: String,
    pub created_at: DateTime<Utc>,
    pub sender_username: String,
}

/// What `sp_dm_message_send` answered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SendOutcome {
    Sent(MessageId),
    NotMember,
    Blocked,
    RateLimited,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Page<T> {
    pub items: Vec<T>,
    pub next_cursor: Option<i64>,
}

#[async_trait]
pub trait MessageRepository: Send + Sync {
    /// The pair's conversation, created on first use; None when either blocked the other.
    async fn open(&self, me: UserId, other: UserId) -> Result<Option<ConversationId>, InfraError>;
    async fn conversation(
        &self,
        id: ConversationId,
        viewer: UserId,
    ) -> Result<Option<Conversation>, InfraError>;
    async fn conversations(
        &self,
        viewer: UserId,
        before: Option<MessageId>,
        limit: u32,
    ) -> Result<Vec<ConversationSummary>, InfraError>;
    async fn unread_count(&self, viewer: UserId) -> Result<u64, InfraError>;
    async fn messages(
        &self,
        id: ConversationId,
        before: Option<MessageId>,
        limit: u32,
    ) -> Result<Vec<Message>, InfraError>;
    async fn send(
        &self,
        id: ConversationId,
        sender: UserId,
        text: &MessageText,
    ) -> Result<SendOutcome, InfraError>;
    /// False when the viewer is not a member.
    async fn mark_read(&self, id: ConversationId, viewer: UserId) -> Result<bool, InfraError>;
    async fn set_block(&self, blocker: UserId, blocked: UserId, on: bool)
        -> Result<(), InfraError>;
}

#[derive(Clone)]
pub struct MessageService {
    repo: Arc<dyn MessageRepository>,
    blog: Arc<dyn BlogRepository>,
}

fn page<T>(mut items: Vec<T>, limit: u32, cursor: impl Fn(&T) -> i64) -> Page<T> {
    let more = items.len() > limit as usize;
    items.truncate(limit as usize);
    let next_cursor = if more { items.last().map(cursor) } else { None };
    Page { items, next_cursor }
}

impl MessageService {
    pub fn new(repo: Arc<dyn MessageRepository>, blog: Arc<dyn BlogRepository>) -> Self {
        Self { repo, blog }
    }

    /// Opens (or finds) the conversation with `username`.
    pub async fn start(
        &self,
        viewer: &Session,
        username: &str,
    ) -> Result<ConversationId, AppError> {
        let username = username.trim();
        if username.is_empty() || username.len() > 50 {
            return Err(AppError::Validation(FieldErrors::single(
                "username",
                "Choose who to message",
            )));
        }
        let other = self
            .blog
            .public_profile(username)
            .await?
            .ok_or(AppError::NotFound)?;
        if other.id == viewer.user_id {
            return Err(AppError::Validation(FieldErrors::single(
                "username",
                "You can't message yourself",
            )));
        }
        self.repo
            .open(viewer.user_id, other.id)
            .await?
            .ok_or_else(blocked)
    }

    pub async fn inbox(
        &self,
        viewer: &Session,
        cursor: Option<&str>,
        limit: Option<u32>,
    ) -> Result<Page<ConversationSummary>, AppError> {
        let before = parse_id_cursor(cursor).map_err(AppError::Validation)?;
        let limit = page_limit(limit);
        let rows = self
            .repo
            .conversations(viewer.user_id, before, limit + 1)
            .await?;
        Ok(page(rows, limit, |c| c.last_message_id))
    }

    pub async fn unread_count(&self, viewer: &Session) -> Result<u64, AppError> {
        Ok(self.repo.unread_count(viewer.user_id).await?)
    }

    /// The conversation, or NotFound when the viewer is not in it (never Forbidden, so ids
    /// of other people's conversations reveal nothing).
    pub async fn conversation(
        &self,
        viewer: &Session,
        id: ConversationId,
    ) -> Result<Conversation, AppError> {
        self.repo
            .conversation(id, viewer.user_id)
            .await?
            .ok_or(AppError::NotFound)
    }

    pub async fn messages(
        &self,
        viewer: &Session,
        id: ConversationId,
        cursor: Option<&str>,
        limit: Option<u32>,
    ) -> Result<Page<Message>, AppError> {
        self.conversation(viewer, id).await?;
        let before = parse_id_cursor(cursor).map_err(AppError::Validation)?;
        let limit = page_limit(limit);
        let rows = self.repo.messages(id, before, limit + 1).await?;
        Ok(page(rows, limit, |m| m.id))
    }

    pub async fn send(
        &self,
        viewer: &Session,
        id: ConversationId,
        text: &str,
    ) -> Result<MessageId, AppError> {
        let text = MessageText::parse(text).map_err(AppError::Validation)?;
        match self.repo.send(id, viewer.user_id, &text).await? {
            SendOutcome::Sent(message) => Ok(message),
            SendOutcome::NotMember => Err(AppError::NotFound),
            SendOutcome::Blocked => Err(blocked()),
            SendOutcome::RateLimited => Err(AppError::RateLimited(
                "You're sending messages too fast. Try again in a few minutes.",
            )),
        }
    }

    pub async fn mark_read(&self, viewer: &Session, id: ConversationId) -> Result<(), AppError> {
        if self.repo.mark_read(id, viewer.user_id).await? {
            Ok(())
        } else {
            Err(AppError::NotFound)
        }
    }

    /// Blocks or unblocks the other person in this conversation.
    pub async fn set_block(
        &self,
        viewer: &Session,
        id: ConversationId,
        on: bool,
    ) -> Result<bool, AppError> {
        let conversation = self.conversation(viewer, id).await?;
        let other = self
            .blog
            .public_profile(&conversation.other.username)
            .await?
            .ok_or(AppError::NotFound)?;
        self.repo.set_block(viewer.user_id, other.id, on).await?;
        tracing::info!(conversation_id = id, blocked = on, "message block changed");
        Ok(on)
    }
}

fn blocked() -> AppError {
    AppError::Forbidden
}

#[cfg(test)]
mod tests;
