//! `NotificationService` against an in-memory repository.

use std::sync::Mutex;

use async_trait::async_trait;
use portfolio_domain::messaging::NotificationKind;
use portfolio_domain::{Role, UserId};

use super::*;
use crate::test_support::{at, session, user};

#[derive(Default)]
struct StubNotifications(Mutex<Vec<(UserId, Notification)>>);

fn note(id: i64, read: bool) -> Notification {
    Notification {
        id,
        kind: NotificationKind::Comment,
        created_at: at(id as u32),
        read,
        actor: None,
        post_slug: Some("a-post".to_owned()),
        post_title: Some("A post".to_owned()),
        comment_id: None,
        comment_excerpt: None,
    }
}

#[async_trait]
impl NotificationRepository for StubNotifications {
    async fn list(
        &self,
        user: UserId,
        before: Option<NotificationId>,
        limit: u32,
    ) -> Result<Vec<Notification>, InfraError> {
        let mut rows: Vec<Notification> = self
            .0
            .lock()
            .unwrap()
            .iter()
            .filter(|(u, n)| *u == user && before.is_none_or(|b| n.id < b))
            .map(|(_, n)| n.clone())
            .collect();
        rows.sort_by_key(|m| std::cmp::Reverse(m.id));
        rows.truncate(limit as usize);
        Ok(rows)
    }
    async fn unread_count(&self, user: UserId) -> Result<u64, InfraError> {
        Ok(self
            .0
            .lock()
            .unwrap()
            .iter()
            .filter(|(u, n)| *u == user && !n.read)
            .count() as u64)
    }
    async fn mark_read(
        &self,
        user: UserId,
        up_to: Option<NotificationId>,
    ) -> Result<u64, InfraError> {
        let mut changed = 0;
        for (u, n) in self.0.lock().unwrap().iter_mut() {
            if *u == user && !n.read && up_to.is_none_or(|t| n.id <= t) {
                n.read = true;
                changed += 1;
            }
        }
        Ok(changed)
    }
}

fn service() -> NotificationService {
    let repo = StubNotifications::default();
    {
        let mut rows = repo.0.lock().unwrap();
        for id in 1..=5 {
            rows.push((user(1), note(id, false)));
        }
        rows.push((user(2), note(6, false)));
    }
    NotificationService::new(Arc::new(repo))
}

#[tokio::test]
async fn each_person_sees_only_their_own_newest_first_in_pages() {
    let svc = service();
    let me = session(1, Role::User);
    let first = svc.list(&me, None, Some(2)).await.unwrap();
    assert_eq!(first.items.iter().map(|n| n.id).collect::<Vec<_>>(), [5, 4]);
    assert_eq!(first.next_cursor, Some(4));
    let rest = svc.list(&me, Some("2"), Some(10)).await.unwrap();
    assert_eq!(rest.items.iter().map(|n| n.id).collect::<Vec<_>>(), [1]);
    assert_eq!(rest.next_cursor, None);
    // Exactly a full page left: no cursor to an empty page.
    let exact = svc.list(&me, Some("3"), Some(2)).await.unwrap();
    assert_eq!(exact.items.iter().map(|n| n.id).collect::<Vec<_>>(), [2, 1]);
    assert_eq!(exact.next_cursor, None);
    assert!(matches!(
        svc.list(&me, Some("-1"), None).await.unwrap_err(),
        AppError::Validation(_)
    ));
}

#[tokio::test]
async fn marking_read_changes_only_the_viewers_up_to_the_given_id() {
    let svc = service();
    let me = session(1, Role::User);
    assert_eq!(svc.unread_count(&me).await.unwrap(), 5);
    assert_eq!(svc.mark_read(&me, Some(3)).await.unwrap(), 3);
    assert_eq!(svc.unread_count(&me).await.unwrap(), 2);
    assert_eq!(svc.mark_read(&me, None).await.unwrap(), 2);
    assert_eq!(svc.unread_count(&me).await.unwrap(), 0);
    assert_eq!(svc.unread_count(&session(2, Role::User)).await.unwrap(), 1);
}
