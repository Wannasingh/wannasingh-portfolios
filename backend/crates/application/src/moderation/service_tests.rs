//! `ModerationService` against scripted repositories: who may report what, and how the
//! admin queue closes reports.

use std::sync::Arc;

use portfolio_domain::blog::PostStatus;
use portfolio_domain::moderation::ReportReason;
use portfolio_domain::Role;

use super::{ModerationService, ReportRow, ReportStatus, ReportTarget};
use crate::error::AppError;
use crate::test_support::{at, comment, record, session, BlogState, StubBlog, StubReports};

const ADMIN: u128 = 1;
const READER: u128 = 2;
/// Author of every post in `blog()` (see `test_support::summary`).
const POST_AUTHOR: u128 = 1;

fn blog() -> Arc<StubBlog> {
    let mut state = BlogState::default();
    state.posts.insert(1, record(1, PostStatus::Published));
    state.posts.insert(2, record(2, PostStatus::Draft));
    state.comments.insert(10, comment(10, 1, None, READER));
    state.comments.insert(11, comment(11, 1, None, POST_AUTHOR));
    let mut gone = comment(12, 1, None, POST_AUTHOR);
    gone.deleted = true;
    state.comments.insert(12, gone);
    Arc::new(StubBlog::with(state))
}

fn service() -> (ModerationService, Arc<StubReports>, Arc<StubBlog>) {
    let reports = Arc::new(StubReports::default());
    let blog = blog();
    (
        ModerationService::new(reports.clone(), blog.clone()),
        reports,
        blog,
    )
}

fn row(id: i64) -> ReportRow {
    ReportRow {
        id,
        post_id: 1,
        post_slug: "post-00000001".into(),
        post_title: "post 1".into(),
        post_published: true,
        comment_id: None,
        comment_text: None,
        comment_deleted: false,
        comment_author: None,
        reporter: "user2".into(),
        reason: ReportReason::Spam,
        note: None,
        status: ReportStatus::Open,
        action: None,
        created_at: at(0),
        resolved_at: None,
        open_for_target: 1,
    }
}

fn reports_log(reports: &StubReports) -> Vec<String> {
    reports.state().log.clone()
}

#[tokio::test]
async fn readers_report_published_posts_of_other_people() {
    let (moderation, reports, _) = service();
    let reader = session(READER, Role::User);
    let author = session(POST_AUTHOR, Role::User);
    assert!(
        moderation
            .report_post(1, &reader, "spam", None)
            .await
            .expect("reported")
            .created
    );
    assert!(matches!(
        moderation.report_post(2, &reader, "spam", None).await,
        Err(AppError::NotFound)
    ));
    assert!(matches!(
        moderation.report_post(3, &reader, "spam", None).await,
        Err(AppError::NotFound)
    ));
    assert!(matches!(
        moderation.report_post(1, &author, "spam", None).await,
        Err(AppError::Validation(_))
    ));
    assert_eq!(
        reports_log(&reports),
        ["create_report post=1 comment=None reason=spam"]
    );
}

#[tokio::test]
async fn readers_report_live_comments_of_other_people() {
    let (moderation, reports, _) = service();
    let reader = session(READER, Role::User);
    assert!(
        moderation
            .report_comment(11, &reader, "harassment", None)
            .await
            .expect("reported")
            .created
    );
    assert!(matches!(
        moderation.report_comment(12, &reader, "spam", None).await,
        Err(AppError::NotFound)
    ));
    assert!(matches!(
        moderation.report_comment(10, &reader, "spam", None).await,
        Err(AppError::Validation(_))
    ));
    assert_eq!(
        reports_log(&reports),
        ["create_report post=1 comment=Some(11) reason=harassment"]
    );
}

#[tokio::test]
async fn the_queue_is_for_admins_and_filters_by_status() {
    let (moderation, reports, _) = service();
    reports.state().rows = vec![row(1)];
    reports.state().open = 4;
    let admin = session(ADMIN, Role::Admin);
    let reader = session(READER, Role::User);

    assert!(matches!(
        moderation.queue(&reader, None).await,
        Err(AppError::Forbidden)
    ));
    assert!(matches!(
        moderation.open_count(&reader).await,
        Err(AppError::Forbidden)
    ));
    assert_eq!(moderation.open_count(&admin).await.expect("count"), 4);

    assert_eq!(moderation.queue(&admin, None).await.expect("all").len(), 1);
    moderation
        .queue(&admin, Some(""))
        .await
        .expect("blank means all");
    moderation.queue(&admin, Some("all")).await.expect("all");
    moderation.queue(&admin, Some("open")).await.expect("open");
    assert!(matches!(
        moderation.queue(&admin, Some("closed")).await,
        Err(AppError::Validation(_))
    ));
    assert_eq!(
        reports_log(&reports),
        [
            "reports None",
            "reports None",
            "reports None",
            "reports Some(Open)"
        ]
    );
}

#[tokio::test]
async fn resolving_acts_on_the_target_and_closes_open_reports_only() {
    let (moderation, reports, blog) = service();
    {
        let mut state = reports.state();
        let target = |comment_id, status| ReportTarget {
            post_id: 1,
            comment_id,
            status,
        };
        state
            .targets
            .insert(1, target(Some(11), ReportStatus::Open));
        state.targets.insert(2, target(None, ReportStatus::Open));
        state
            .targets
            .insert(3, target(None, ReportStatus::Dismissed));
    }
    let admin = session(ADMIN, Role::Admin);
    let reader = session(READER, Role::User);

    assert!(matches!(
        moderation.resolve(&reader, 1, "dismiss").await,
        Err(AppError::Forbidden)
    ));
    assert_eq!(
        moderation
            .resolve(&admin, 1, "remove_comment")
            .await
            .expect("closed"),
        3
    );
    assert_eq!(
        moderation
            .resolve(&admin, 2, "unpublish_post")
            .await
            .expect("closed"),
        3
    );
    assert!(matches!(
        moderation.resolve(&admin, 3, "dismiss").await,
        Err(AppError::Conflict(_))
    ));
    assert!(matches!(
        moderation.resolve(&admin, 9, "dismiss").await,
        Err(AppError::NotFound)
    ));
    assert_eq!(
        reports_log(&reports),
        ["resolve 1 RemoveComment", "resolve 2 UnpublishPost"]
    );
    assert_eq!(
        blog.calls("soft_delete_comment"),
        ["soft_delete_comment 11"]
    );
    assert_eq!(blog.calls("unpublish_post"), ["unpublish_post 1"]);
}
