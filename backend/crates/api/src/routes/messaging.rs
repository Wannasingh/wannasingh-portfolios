//! Notifications and direct messages (PF-14). Everything here needs a session; a
//! conversation someone is not in answers 404, never 403.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, SecondsFormat, Utc};
use portfolio_application::messages::{
    Conversation, ConversationId, ConversationSummary, Message, Person,
};
use portfolio_application::notifications::{Actor, Notification, NotificationId};
use serde::{Deserialize, Serialize};

use crate::error::ApiError;
use crate::extract::{ApiJson, SignedIn};
use crate::state::AppState;

fn iso(value: DateTime<Utc>) -> String {
    value.to_rfc3339_opts(SecondsFormat::Millis, true)
}

#[derive(Deserialize)]
pub struct PageQuery {
    cursor: Option<String>,
    limit: Option<u32>,
}

#[derive(Serialize)]
pub struct PageBody<T> {
    items: Vec<T>,
    /// Pass back as `cursor` for the next page; null on the last page.
    next_cursor: Option<String>,
}

#[derive(Serialize)]
pub struct PersonBody {
    username: String,
    name: String,
    profile_pic: Option<String>,
}

impl From<Person> for PersonBody {
    fn from(p: Person) -> Self {
        Self {
            username: p.username,
            name: p.name,
            profile_pic: p.avatar,
        }
    }
}

impl From<Actor> for PersonBody {
    fn from(a: Actor) -> Self {
        Self {
            username: a.username,
            name: a.name,
            profile_pic: a.avatar,
        }
    }
}

// ---- notifications --------------------------------------------------------------------

#[derive(Serialize)]
pub struct NotificationBody {
    id: i64,
    kind: &'static str,
    created_at: String,
    read: bool,
    actor: Option<PersonBody>,
    post: Option<PostRefBody>,
    comment_id: Option<i64>,
    comment_excerpt: Option<String>,
}

#[derive(Serialize)]
pub struct PostRefBody {
    slug: String,
    title: String,
}

impl From<Notification> for NotificationBody {
    fn from(n: Notification) -> Self {
        Self {
            id: n.id,
            kind: n.kind.as_str(),
            created_at: iso(n.created_at),
            read: n.read,
            actor: n.actor.map(PersonBody::from),
            post: match (n.post_slug, n.post_title) {
                (Some(slug), Some(title)) => Some(PostRefBody { slug, title }),
                _ => None,
            },
            comment_id: n.comment_id,
            comment_excerpt: n.comment_excerpt,
        }
    }
}

pub async fn notifications(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Query(q): Query<PageQuery>,
) -> Result<Json<PageBody<NotificationBody>>, ApiError> {
    let page = state
        .notifications
        .list(&viewer, q.cursor.as_deref(), q.limit)
        .await?;
    Ok(Json(PageBody {
        items: page.items.into_iter().map(NotificationBody::from).collect(),
        next_cursor: page.next_cursor.map(|c| c.to_string()),
    }))
}

#[derive(Deserialize, Default)]
pub struct MarkReadRequest {
    /// Mark everything up to this id; omit for all.
    #[serde(default)]
    up_to: Option<NotificationId>,
}

#[derive(Serialize)]
pub struct MarkedBody {
    changed: u64,
    unread: u64,
}

pub async fn mark_notifications_read(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    ApiJson(body): ApiJson<MarkReadRequest>,
) -> Result<Json<MarkedBody>, ApiError> {
    let changed = state.notifications.mark_read(&viewer, body.up_to).await?;
    let unread = state.notifications.unread_count(&viewer).await?;
    Ok(Json(MarkedBody { changed, unread }))
}

#[derive(Serialize)]
pub struct UnreadBody {
    notifications: u64,
    /// Conversations with at least one unread message.
    messages: u64,
}

/// Both badges in one call (the command bar polls it).
pub async fn unread(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
) -> Result<Json<UnreadBody>, ApiError> {
    let (notifications, messages) = tokio::try_join!(
        state.notifications.unread_count(&viewer),
        state.messages.unread_count(&viewer),
    )?;
    Ok(Json(UnreadBody {
        notifications,
        messages,
    }))
}

// ---- messages -------------------------------------------------------------------------

#[derive(Serialize)]
pub struct ConversationSummaryBody {
    id: i64,
    other: PersonBody,
    last_message_at: String,
    last_message: String,
    last_from_me: bool,
    unread: u64,
}

impl From<ConversationSummary> for ConversationSummaryBody {
    fn from(c: ConversationSummary) -> Self {
        Self {
            id: c.id,
            other: c.other.into(),
            last_message_at: iso(c.last_message_at),
            last_message: c.last_body,
            last_from_me: c.last_from_me,
            unread: c.unread,
        }
    }
}

#[derive(Serialize)]
pub struct ConversationBody {
    id: i64,
    other: PersonBody,
    /// Your messages up to this id have been read by the other person.
    other_last_read_id: i64,
    blocked_by_me: bool,
    blocked_me: bool,
}

impl From<Conversation> for ConversationBody {
    fn from(c: Conversation) -> Self {
        Self {
            id: c.id,
            other: c.other.into(),
            other_last_read_id: c.other_last_read_id,
            blocked_by_me: c.blocked_by_me,
            blocked_me: c.blocked_me,
        }
    }
}

#[derive(Serialize)]
pub struct MessageBody {
    id: i64,
    text: String,
    created_at: String,
    sender: String,
}

impl From<Message> for MessageBody {
    fn from(m: Message) -> Self {
        Self {
            id: m.id,
            text: m.body,
            created_at: iso(m.created_at),
            sender: m.sender_username,
        }
    }
}

pub async fn conversations(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Query(q): Query<PageQuery>,
) -> Result<Json<PageBody<ConversationSummaryBody>>, ApiError> {
    let page = state
        .messages
        .inbox(&viewer, q.cursor.as_deref(), q.limit)
        .await?;
    Ok(Json(PageBody {
        items: page
            .items
            .into_iter()
            .map(ConversationSummaryBody::from)
            .collect(),
        next_cursor: page.next_cursor.map(|c| c.to_string()),
    }))
}

#[derive(Deserialize)]
pub struct StartRequest {
    username: String,
}

#[derive(Serialize)]
pub struct StartedBody {
    id: ConversationId,
}

pub async fn start(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    ApiJson(body): ApiJson<StartRequest>,
) -> Result<Json<StartedBody>, ApiError> {
    let id = state.messages.start(&viewer, &body.username).await?;
    Ok(Json(StartedBody { id }))
}

pub async fn conversation(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(id): Path<ConversationId>,
) -> Result<Json<ConversationBody>, ApiError> {
    let conversation = state.messages.conversation(&viewer, id).await?;
    Ok(Json(conversation.into()))
}

pub async fn messages(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(id): Path<ConversationId>,
    Query(q): Query<PageQuery>,
) -> Result<Json<PageBody<MessageBody>>, ApiError> {
    let page = state
        .messages
        .messages(&viewer, id, q.cursor.as_deref(), q.limit)
        .await?;
    Ok(Json(PageBody {
        items: page.items.into_iter().map(MessageBody::from).collect(),
        next_cursor: page.next_cursor.map(|c| c.to_string()),
    }))
}

#[derive(Deserialize)]
pub struct SendRequest {
    text: String,
}

#[derive(Serialize)]
pub struct SentBody {
    id: i64,
}

pub async fn send(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(id): Path<ConversationId>,
    ApiJson(body): ApiJson<SendRequest>,
) -> Result<(StatusCode, Json<SentBody>), ApiError> {
    let message = state.messages.send(&viewer, id, &body.text).await?;
    Ok((StatusCode::CREATED, Json(SentBody { id: message })))
}

pub async fn mark_read(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(id): Path<ConversationId>,
) -> Result<StatusCode, ApiError> {
    state.messages.mark_read(&viewer, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct BlockRequest {
    blocked: bool,
}

#[derive(Serialize)]
pub struct BlockBody {
    blocked: bool,
}

pub async fn block(
    State(state): State<AppState>,
    SignedIn(viewer): SignedIn,
    Path(id): Path<ConversationId>,
    ApiJson(body): ApiJson<BlockRequest>,
) -> Result<Json<BlockBody>, ApiError> {
    let blocked = state.messages.set_block(&viewer, id, body.blocked).await?;
    Ok(Json(BlockBody { blocked }))
}
