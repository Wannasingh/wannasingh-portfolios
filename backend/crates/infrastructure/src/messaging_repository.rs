//! Direct messages and notifications (010_messages_notifications.sql), through stored
//! procedures only. Everything reads the primary: these are a person's own, fresh data.

use async_trait::async_trait;
use chrono::{NaiveDateTime, TimeZone, Utc};
use portfolio_application::messages::{
    Conversation, ConversationId, ConversationSummary, Message, MessageId, MessageRepository,
    Person, SendOutcome,
};
use portfolio_application::notifications::{
    Actor, Notification, NotificationId, NotificationRepository,
};
use portfolio_application::InfraError;
use portfolio_domain::messaging::{MessageText, NotificationKind};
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

/// What `sp_dm_message_send` answers: the new id, or 0 / -1 / -2 (see the procedure).
pub(crate) fn send_outcome(answer: i64) -> SendOutcome {
    match answer {
        id if id > 0 => SendOutcome::Sent(id),
        -1 => SendOutcome::Blocked,
        -2 => SendOutcome::RateLimited,
        _ => SendOutcome::NotMember,
    }
}

#[derive(FromRow)]
struct NotificationRow {
    id: i64,
    kind: String,
    created_at: NaiveDateTime,
    read_at: Option<NaiveDateTime>,
    actor_username: Option<String>,
    actor_name: Option<String>,
    actor_avatar: Option<String>,
    post_slug: Option<String>,
    post_title: Option<String>,
    comment_id: Option<i64>,
    comment_excerpt: Option<String>,
}

#[derive(FromRow)]
struct ConversationRow {
    id: i64,
    other_username: String,
    other_name: String,
    other_avatar: Option<String>,
    other_last_read_id: i64,
    blocked_by_me: i64,
    blocked_me: i64,
}

#[derive(FromRow)]
struct SummaryRow {
    id: i64,
    last_message_id: i64,
    last_message_at: NaiveDateTime,
    other_username: String,
    other_name: String,
    other_avatar: Option<String>,
    last_body: String,
    last_from_me: i64,
    unread: i64,
}

#[derive(FromRow)]
struct MessageRow {
    id: i64,
    body: String,
    created_at: NaiveDateTime,
    sender_username: String,
}

pub struct MariaDbMessagingRepository {
    db: Database,
}

impl MariaDbMessagingRepository {
    pub fn new(db: Database) -> Self {
        Self { db }
    }
}

#[async_trait]
impl NotificationRepository for MariaDbMessagingRepository {
    async fn list(
        &self,
        user: UserId,
        before: Option<NotificationId>,
        limit: u32,
    ) -> Result<Vec<Notification>, InfraError> {
        let rows: Vec<NotificationRow> = Proc::call("sp_notifications_list")
            .bind(user.to_string())
            .bind(before)
            .bind(limit)
            .fetch_all(self.db.primary())
            .await
            .map_err(db_err("list notifications"))?;
        Ok(rows
            .into_iter()
            // A kind this build does not know (a newer migration) is skipped, not an error.
            .filter_map(|r| {
                let kind = NotificationKind::parse(&r.kind)?;
                let actor = match (r.actor_username, r.actor_name) {
                    (Some(username), Some(name)) => Some(Actor {
                        username,
                        name,
                        avatar: r.actor_avatar,
                    }),
                    _ => None,
                };
                Some(Notification {
                    id: r.id,
                    kind,
                    created_at: utc(r.created_at),
                    read: r.read_at.is_some(),
                    actor,
                    post_slug: r.post_slug,
                    post_title: r.post_title,
                    comment_id: r.comment_id,
                    comment_excerpt: r.comment_excerpt,
                })
            })
            .collect())
    }

    async fn unread_count(&self, user: UserId) -> Result<u64, InfraError> {
        let n = Proc::call("sp_notifications_unread_count")
            .bind(user.to_string())
            .scalar(self.db.primary())
            .await
            .map_err(db_err("count notifications"))?;
        Ok(count(n))
    }

    async fn mark_read(
        &self,
        user: UserId,
        up_to: Option<NotificationId>,
    ) -> Result<u64, InfraError> {
        let n = Proc::call("sp_notifications_mark_read")
            .bind(user.to_string())
            .bind(up_to)
            .scalar(self.db.primary())
            .await
            .map_err(db_err("mark notifications read"))?;
        Ok(count(n))
    }
}

#[async_trait]
impl MessageRepository for MariaDbMessagingRepository {
    async fn open(&self, me: UserId, other: UserId) -> Result<Option<ConversationId>, InfraError> {
        let id = Proc::call("sp_dm_conversation_open")
            .bind(me.to_string())
            .bind(other.to_string())
            .scalar(self.db.primary())
            .await
            .map_err(db_err("open conversation"))?;
        Ok((id > 0).then_some(id))
    }

    async fn conversation(
        &self,
        id: ConversationId,
        viewer: UserId,
    ) -> Result<Option<Conversation>, InfraError> {
        let row: Option<ConversationRow> = Proc::call("sp_dm_conversation_get")
            .bind(id)
            .bind(viewer.to_string())
            .fetch_optional(self.db.primary())
            .await
            .map_err(db_err("get conversation"))?;
        Ok(row.map(|r| Conversation {
            id: r.id,
            other: Person {
                username: r.other_username,
                name: r.other_name,
                avatar: r.other_avatar,
            },
            other_last_read_id: r.other_last_read_id,
            blocked_by_me: r.blocked_by_me != 0,
            blocked_me: r.blocked_me != 0,
        }))
    }

    async fn conversations(
        &self,
        viewer: UserId,
        before: Option<MessageId>,
        limit: u32,
    ) -> Result<Vec<ConversationSummary>, InfraError> {
        let rows: Vec<SummaryRow> = Proc::call("sp_dm_conversations")
            .bind(viewer.to_string())
            .bind(before)
            .bind(limit)
            .fetch_all(self.db.primary())
            .await
            .map_err(db_err("list conversations"))?;
        Ok(rows
            .into_iter()
            .map(|r| ConversationSummary {
                id: r.id,
                other: Person {
                    username: r.other_username,
                    name: r.other_name,
                    avatar: r.other_avatar,
                },
                last_message_id: r.last_message_id,
                last_message_at: utc(r.last_message_at),
                last_body: r.last_body,
                last_from_me: r.last_from_me != 0,
                unread: count(r.unread),
            })
            .collect())
    }

    async fn unread_count(&self, viewer: UserId) -> Result<u64, InfraError> {
        let n = Proc::call("sp_dm_unread_count")
            .bind(viewer.to_string())
            .scalar(self.db.primary())
            .await
            .map_err(db_err("count unread conversations"))?;
        Ok(count(n))
    }

    async fn messages(
        &self,
        id: ConversationId,
        before: Option<MessageId>,
        limit: u32,
    ) -> Result<Vec<Message>, InfraError> {
        let rows: Vec<MessageRow> = Proc::call("sp_dm_messages")
            .bind(id)
            .bind(before)
            .bind(limit)
            .fetch_all(self.db.primary())
            .await
            .map_err(db_err("list messages"))?;
        Ok(rows
            .into_iter()
            .map(|r| Message {
                id: r.id,
                body: r.body,
                created_at: utc(r.created_at),
                sender_username: r.sender_username,
            })
            .collect())
    }

    async fn send(
        &self,
        id: ConversationId,
        sender: UserId,
        text: &MessageText,
    ) -> Result<SendOutcome, InfraError> {
        let answer = Proc::call("sp_dm_message_send")
            .bind(id)
            .bind(sender.to_string())
            .bind(text.as_str().to_owned())
            .scalar(self.db.primary())
            .await
            .map_err(db_err("send message"))?;
        Ok(send_outcome(answer))
    }

    async fn mark_read(&self, id: ConversationId, viewer: UserId) -> Result<bool, InfraError> {
        let ok = Proc::call("sp_dm_mark_read")
            .bind(id)
            .bind(viewer.to_string())
            .scalar(self.db.primary())
            .await
            .map_err(db_err("mark conversation read"))?;
        Ok(ok != 0)
    }

    async fn set_block(
        &self,
        blocker: UserId,
        blocked: UserId,
        on: bool,
    ) -> Result<(), InfraError> {
        Proc::call("sp_dm_block_set")
            .bind(blocker.to_string())
            .bind(blocked.to_string())
            .bind(i8::from(on))
            .scalar(self.db.primary())
            .await
            .map_err(db_err("set message block"))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn send_answers_map_to_outcomes() {
        assert_eq!(send_outcome(7), SendOutcome::Sent(7));
        assert_eq!(send_outcome(1), SendOutcome::Sent(1));
        assert_eq!(send_outcome(0), SendOutcome::NotMember);
        assert_eq!(send_outcome(-1), SendOutcome::Blocked);
        assert_eq!(send_outcome(-2), SendOutcome::RateLimited);
        assert_eq!(send_outcome(-9), SendOutcome::NotMember);
    }
}
