//! `MessageService` against an in-memory repository: who can start, read and send, and how
//! the stored procedures' answers become errors.

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use portfolio_domain::messaging::MessageText;
use portfolio_domain::{Role, UserId};

use super::*;
use crate::test_support::{at, profile, session, user, BlogState, StubBlog};

const ALICE: u128 = 1;
const BOB: u128 = 2;
const EVE: u128 = 3;

#[derive(Default)]
struct State {
    /// (id, low, high)
    conversations: Vec<(ConversationId, UserId, UserId)>,
    messages: Vec<(ConversationId, Message)>,
    blocks: Vec<(UserId, UserId)>,
    next_outcome: Option<SendOutcome>,
    log: Vec<String>,
}

#[derive(Default)]
struct StubMessages(Mutex<State>);

impl StubMessages {
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.0.lock().expect("lock")
    }
    fn member(&self, id: ConversationId, who: UserId) -> Option<UserId> {
        self.state()
            .conversations
            .iter()
            .find(|(c, a, b)| *c == id && (*a == who || *b == who))
            .map(|(_, a, b)| if *a == who { *b } else { *a })
    }
}

fn person(n: u128) -> Person {
    let name = match n {
        ALICE => "alice",
        BOB => "bob",
        _ => "eve",
    };
    Person {
        username: name.to_owned(),
        name: name.to_owned(),
        avatar: None,
    }
}

fn number(id: UserId) -> u128 {
    [ALICE, BOB, EVE]
        .into_iter()
        .find(|n| user(*n) == id)
        .expect("known user")
}

#[async_trait]
impl MessageRepository for StubMessages {
    async fn open(&self, me: UserId, other: UserId) -> Result<Option<ConversationId>, InfraError> {
        let mut s = self.state();
        s.log.push(format!("open {}", number(other)));
        if s.blocks
            .iter()
            .any(|(a, b)| (*a == me && *b == other) || (*a == other && *b == me))
        {
            return Ok(None);
        }
        if let Some((id, _, _)) = s
            .conversations
            .iter()
            .find(|(_, a, b)| (*a == me && *b == other) || (*a == other && *b == me))
        {
            return Ok(Some(*id));
        }
        let id = s.conversations.len() as i64 + 1;
        s.conversations.push((id, me, other));
        Ok(Some(id))
    }
    async fn conversation(
        &self,
        id: ConversationId,
        viewer: UserId,
    ) -> Result<Option<Conversation>, InfraError> {
        Ok(self.member(id, viewer).map(|other| Conversation {
            id,
            other: person(number(other)),
            other_last_read_id: 0,
            blocked_by_me: false,
            blocked_me: false,
        }))
    }
    async fn conversations(
        &self,
        _viewer: UserId,
        before: Option<MessageId>,
        limit: u32,
    ) -> Result<Vec<ConversationSummary>, InfraError> {
        let rows: Vec<ConversationSummary> = (1..=5)
            .rev()
            .map(|n| ConversationSummary {
                id: n,
                other: person(BOB),
                last_message_id: n * 10,
                last_message_at: at(n as u32),
                last_body: "hi".to_owned(),
                last_from_me: false,
                unread: 0,
            })
            .filter(|c| before.is_none_or(|b| c.last_message_id < b))
            .take(limit as usize)
            .collect();
        Ok(rows)
    }
    async fn unread_count(&self, _viewer: UserId) -> Result<u64, InfraError> {
        Ok(2)
    }
    async fn messages(
        &self,
        id: ConversationId,
        before: Option<MessageId>,
        limit: u32,
    ) -> Result<Vec<Message>, InfraError> {
        let s = self.state();
        let mut rows: Vec<Message> = s
            .messages
            .iter()
            .filter(|(c, m)| *c == id && before.is_none_or(|b| m.id < b))
            .map(|(_, m)| m.clone())
            .collect();
        rows.sort_by_key(|m| std::cmp::Reverse(m.id));
        rows.truncate(limit as usize);
        Ok(rows)
    }
    async fn send(
        &self,
        id: ConversationId,
        sender: UserId,
        text: &MessageText,
    ) -> Result<SendOutcome, InfraError> {
        if let Some(outcome) = self.state().next_outcome.take() {
            return Ok(outcome);
        }
        if self.member(id, sender).is_none() {
            return Ok(SendOutcome::NotMember);
        }
        let mut s = self.state();
        let next = s.messages.len() as i64 + 1;
        s.log.push(format!("send {id} {}", text.as_str()));
        s.messages.push((
            id,
            Message {
                id: next,
                body: text.as_str().to_owned(),
                created_at: at(0),
                sender_username: person(number(sender)).username,
            },
        ));
        Ok(SendOutcome::Sent(next))
    }
    async fn mark_read(&self, id: ConversationId, viewer: UserId) -> Result<bool, InfraError> {
        Ok(self.member(id, viewer).is_some())
    }
    async fn set_block(
        &self,
        blocker: UserId,
        blocked: UserId,
        on: bool,
    ) -> Result<(), InfraError> {
        let mut s = self.state();
        s.log.push(format!(
            "block {} {} {on}",
            number(blocker),
            number(blocked)
        ));
        if on {
            s.blocks.push((blocker, blocked));
        } else {
            s.blocks.retain(|b| *b != (blocker, blocked));
        }
        Ok(())
    }
}

fn service() -> (MessageService, Arc<StubMessages>) {
    let blog = BlogState {
        profiles: vec![
            profile("alice", ALICE),
            profile("bob", BOB),
            profile("eve", EVE),
        ],
        ..BlogState::default()
    };
    let repo = Arc::new(StubMessages::default());
    (
        MessageService::new(repo.clone(), Arc::new(StubBlog::with(blog))),
        repo,
    )
}

fn me(n: u128) -> Session {
    session(n, Role::User)
}

#[tokio::test]
async fn starting_a_conversation_opens_it_once_per_pair() {
    let (svc, repo) = service();
    let first = svc.start(&me(ALICE), "bob").await.unwrap();
    let again = svc.start(&me(ALICE), " bob ").await.unwrap();
    let from_bob = svc.start(&me(BOB), "alice").await.unwrap();
    assert_eq!(first, again);
    assert_eq!(first, from_bob);
    assert_eq!(repo.state().conversations.len(), 1);
}

#[tokio::test]
async fn usernames_up_to_fifty_characters_reach_the_lookup() {
    let (svc, _) = service();
    let fifty = "a".repeat(50);
    let at_limit = svc.start(&me(ALICE), &fifty).await.unwrap_err();
    assert!(
        !matches!(at_limit, AppError::Validation(_)),
        "50 characters is allowed (then not found): {at_limit:?}"
    );
    let over = svc.start(&me(ALICE), &"a".repeat(51)).await.unwrap_err();
    assert!(matches!(over, AppError::Validation(_)));
}

#[tokio::test]
async fn nobody_messages_themselves_an_unknown_user_or_someone_who_blocked_them() {
    let (svc, repo) = service();
    let own = svc.start(&me(ALICE), "alice").await.unwrap_err();
    assert!(
        matches!(own, AppError::Validation(f) if f.get("username") == Some("You can't message yourself"))
    );
    for bad in ["", "   ", &"x".repeat(51)] {
        assert!(matches!(
            svc.start(&me(ALICE), bad).await.unwrap_err(),
            AppError::Validation(_)
        ));
    }
    assert!(matches!(
        svc.start(&me(ALICE), "nobody").await.unwrap_err(),
        AppError::NotFound
    ));
    repo.state().blocks.push((user(BOB), user(ALICE)));
    assert!(matches!(
        svc.start(&me(ALICE), "bob").await.unwrap_err(),
        AppError::Forbidden
    ));
    assert!(repo.state().conversations.is_empty());
}

#[tokio::test]
async fn only_members_read_or_write_a_conversation_and_outsiders_see_not_found() {
    let (svc, repo) = service();
    let id = svc.start(&me(ALICE), "bob").await.unwrap();
    svc.send(&me(ALICE), id, "  hello bob ").await.unwrap();

    let page = svc.messages(&me(BOB), id, None, None).await.unwrap();
    assert_eq!(page.items.len(), 1);
    assert_eq!(page.items[0].body, "hello bob");
    assert_eq!(page.next_cursor, None);

    for err in [
        svc.conversation(&me(EVE), id).await.unwrap_err(),
        svc.messages(&me(EVE), id, None, None).await.unwrap_err(),
        svc.send(&me(EVE), id, "hi").await.unwrap_err(),
        svc.mark_read(&me(EVE), id).await.unwrap_err(),
        svc.set_block(&me(EVE), id, true).await.unwrap_err(),
    ] {
        assert!(matches!(err, AppError::NotFound), "{err:?}");
    }
    assert_eq!(repo.state().messages.len(), 1);
    svc.mark_read(&me(BOB), id).await.unwrap();
}

#[tokio::test]
async fn a_message_is_validated_before_the_database_sees_it() {
    let (svc, repo) = service();
    let id = svc.start(&me(ALICE), "bob").await.unwrap();
    let err = svc.send(&me(ALICE), id, " \n ").await.unwrap_err();
    assert!(matches!(err, AppError::Validation(f) if f.get("text").is_some()));
    let err = svc
        .send(&me(ALICE), id, &"a".repeat(MessageText::MAX + 1))
        .await
        .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)));
    assert!(repo.state().log.iter().all(|l| !l.starts_with("send")));
}

#[tokio::test]
async fn the_procedure_answers_become_errors() {
    let (svc, repo) = service();
    let id = svc.start(&me(ALICE), "bob").await.unwrap();
    repo.state().next_outcome = Some(SendOutcome::Blocked);
    assert!(matches!(
        svc.send(&me(ALICE), id, "hi").await.unwrap_err(),
        AppError::Forbidden
    ));
    repo.state().next_outcome = Some(SendOutcome::RateLimited);
    assert!(matches!(
        svc.send(&me(ALICE), id, "hi").await.unwrap_err(),
        AppError::RateLimited(_)
    ));
    repo.state().next_outcome = Some(SendOutcome::NotMember);
    assert!(matches!(
        svc.send(&me(ALICE), id, "hi").await.unwrap_err(),
        AppError::NotFound
    ));
    assert_eq!(svc.send(&me(ALICE), id, "hi").await.unwrap(), 1);
}

#[tokio::test]
async fn blocking_targets_the_other_member() {
    let (svc, repo) = service();
    let id = svc.start(&me(ALICE), "bob").await.unwrap();
    assert!(svc.set_block(&me(BOB), id, true).await.unwrap());
    assert!(!svc.set_block(&me(BOB), id, false).await.unwrap());
    let log: Vec<String> = repo
        .state()
        .log
        .iter()
        .filter(|l| l.starts_with("block"))
        .cloned()
        .collect();
    assert_eq!(log, ["block 2 1 true", "block 2 1 false"]);
}

#[tokio::test]
async fn pages_ask_for_one_extra_row_and_hand_back_a_cursor() {
    let (svc, repo) = service();
    let id = svc.start(&me(ALICE), "bob").await.unwrap();
    for n in 0..5 {
        svc.send(&me(ALICE), id, &format!("m{n}")).await.unwrap();
    }
    let first = svc.messages(&me(BOB), id, None, Some(2)).await.unwrap();
    assert_eq!(first.items.iter().map(|m| m.id).collect::<Vec<_>>(), [5, 4]);
    assert_eq!(first.next_cursor, Some(4));
    let cursor = first.next_cursor.unwrap().to_string();
    let second = svc
        .messages(&me(BOB), id, Some(&cursor), Some(2))
        .await
        .unwrap();
    assert_eq!(
        second.items.iter().map(|m| m.id).collect::<Vec<_>>(),
        [3, 2]
    );
    let last = svc
        .messages(&me(BOB), id, Some("2"), Some(2))
        .await
        .unwrap();
    assert_eq!(last.items.len(), 1);
    assert_eq!(last.next_cursor, None);
    // Exactly a full page left: no cursor to an empty page.
    let exact = svc
        .messages(&me(BOB), id, Some("3"), Some(2))
        .await
        .unwrap();
    assert_eq!(exact.items.iter().map(|m| m.id).collect::<Vec<_>>(), [2, 1]);
    assert_eq!(exact.next_cursor, None);
    assert!(matches!(
        svc.messages(&me(BOB), id, Some("x"), None)
            .await
            .unwrap_err(),
        AppError::Validation(_)
    ));
    drop(repo);

    let inbox = svc.inbox(&me(BOB), None, Some(2)).await.unwrap();
    assert_eq!(inbox.items.len(), 2);
    assert_eq!(inbox.next_cursor, Some(40));
    let rest = svc.inbox(&me(BOB), Some("20"), Some(2)).await.unwrap();
    assert_eq!(rest.items.len(), 1);
    assert_eq!(rest.next_cursor, None);
    assert_eq!(svc.unread_count(&me(BOB)).await.unwrap(), 2);
}
