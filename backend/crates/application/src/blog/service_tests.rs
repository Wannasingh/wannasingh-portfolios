//! `BlogService` against a scripted repository: who may read or change what, and which
//! writes follow. Each test pins rules that cargo-mutants changed without a test noticing.

use std::sync::Arc;

use portfolio_domain::blog::{FeedRequest, PostInput, PostStatus, ShareChannel};
use portfolio_domain::post_media::{MediaInput, MediaItemKind};
use portfolio_domain::{FieldErrors, Role};

use super::{featured_order, BlogService, CommentInput, PostFilter, Repost};
use crate::error::{AppError, InfraError};
use crate::jobs::{Job, JobHandler, JobQueue};
use crate::test_support::{
    at, category, comment, media, media_key, profile, record, series, session, summary, BlogState,
    StubBlog, StubStorage,
};

const ADMIN: u128 = 1;
const READER: u128 = 2;
const STRANGER: u128 = 3;

fn service(state: BlogState) -> (BlogService, Arc<StubBlog>) {
    let repo = Arc::new(StubBlog::with(state));
    (BlogService::new(repo.clone()), repo)
}

fn one_published_and_one_draft() -> BlogState {
    let mut state = BlogState::default();
    state.posts.insert(1, record(1, PostStatus::Published));
    state.posts.insert(2, record(2, PostStatus::Draft));
    state
}

fn input<'a>(title: &'a str, media: &'a [MediaInput], content: &'a str) -> PostInput<'a> {
    PostInput {
        title,
        media,
        category_id: None,
        series_id: None,
        series_position: None,
        description: None,
        content,
        status: "draft",
        featured: false,
    }
}

fn not_found<T: std::fmt::Debug>(result: Result<T, AppError>) -> bool {
    matches!(result, Err(AppError::NotFound))
}

fn forbidden<T: std::fmt::Debug>(result: Result<T, AppError>) -> bool {
    matches!(result, Err(AppError::Forbidden))
}

fn invalid<T: std::fmt::Debug>(result: Result<T, AppError>, field: &str) -> bool {
    match result {
        Err(AppError::Validation(errors)) => errors.iter().any(|(f, _)| f == field),
        _ => false,
    }
}

// ---- reading ---------------------------------------------------------------------------

#[tokio::test]
async fn drafts_are_visible_only_to_admins() {
    let (blog, _) = service(one_published_and_one_draft());
    let admin = session(ADMIN, Role::Admin);
    let reader = session(READER, Role::User);

    assert!(blog.post(1, None).await.is_ok(), "published, anonymous");
    assert!(
        blog.post(1, Some(&reader)).await.is_ok(),
        "published, reader"
    );
    assert!(not_found(blog.post(2, None).await), "draft, anonymous");
    assert!(
        not_found(blog.post(2, Some(&reader)).await),
        "draft, reader"
    );
    assert!(blog.post(2, Some(&admin)).await.is_ok(), "draft, admin");
    assert!(not_found(blog.post(3, Some(&admin)).await), "missing");
    // Comments follow the post's visibility.
    assert!(not_found(blog.comments(2, None).await));
}

#[tokio::test]
async fn only_published_posts_have_neighbours() {
    let (blog, repo) = service(one_published_and_one_draft());
    let admin = session(ADMIN, Role::Admin);
    let published = blog.post(1, None).await.expect("published");
    assert_eq!(published.previous.map(|p| p.id), Some(0));
    let draft = blog.post(2, Some(&admin)).await.expect("draft");
    assert!(draft.previous.is_none() && draft.next.is_none());
    assert_eq!(repo.calls("neighbours"), ["neighbours 1"]);
}

#[tokio::test]
async fn slugs_are_checked_before_they_reach_the_repository() {
    let mut state = BlogState::default();
    state.slugs.insert("hello-world-0a1b2c3d".into(), 5);
    let (blog, repo) = service(state);
    assert_eq!(
        blog.post_id_for_slug("hello-world-0a1b2c3d")
            .await
            .expect("known"),
        5
    );
    assert!(not_found(blog.post_id_for_slug("unknown-0a1b2c3d").await));
    assert!(not_found(blog.post_id_for_slug("../etc/passwd").await));
    assert!(not_found(blog.post_id_for_slug("Hello World").await));
    assert_eq!(
        repo.calls("post_id_by_slug").len(),
        2,
        "malformed slugs never queried"
    );
}

#[tokio::test]
async fn lists_come_from_the_repository() {
    let (blog, _) = service(BlogState {
        categories: vec![category(4, None)],
        series: vec![series(6)],
        featured: vec![summary(8)],
        ..BlogState::default()
    });
    assert_eq!(blog.categories().await.expect("ok").len(), 1);
    assert_eq!(blog.series().await.expect("ok").len(), 1);
    assert_eq!(blog.featured().await.expect("ok")[0].id, 8);
}

#[tokio::test]
async fn the_feed_asks_for_one_extra_row_and_trims_the_search() {
    let (blog, repo) = service(BlogState::default());
    let request = FeedRequest {
        after: None,
        limit: 12,
    };
    let filter = PostFilter {
        query: Some("  rust  ".into()),
        ..PostFilter::default()
    };
    blog.posts(filter, request).await.expect("ok");
    let blank = PostFilter {
        query: Some("   ".into()),
        ..PostFilter::default()
    };
    blog.posts(blank, request).await.expect("ok");
    assert_eq!(
        repo.calls("published_posts"),
        [
            "published_posts limit=13 status=Some(Published) query=Some(\"rust\")",
            "published_posts limit=13 status=Some(Published) query=None",
        ]
    );
}

#[tokio::test]
async fn profiles_reject_blank_and_overlong_names_without_a_query() {
    let (blog, repo) = service(BlogState {
        profiles: vec![profile("ann", 5)],
        reposts: vec![Repost {
            reposted_at: at(3),
            post: summary(1),
        }],
        ..BlogState::default()
    });
    assert_eq!(blog.profile(" ann ").await.expect("found").username, "ann");
    assert!(not_found(blog.profile(&"a".repeat(50)).await));
    assert_eq!(
        repo.calls("public_profile").len(),
        2,
        "50 characters are looked up"
    );
    for name in ["", "   ", &"a".repeat(51)] {
        assert!(not_found(blog.profile(name).await));
    }
    assert_eq!(
        repo.calls("public_profile").len(),
        2,
        "the rest never reach the repository"
    );

    let page = blog
        .reposts(
            "ann",
            FeedRequest {
                after: None,
                limit: 12,
            },
        )
        .await
        .expect("reposts");
    assert_eq!(page.items.len(), 1);
    assert_eq!(repo.calls("user_reposts"), ["user_reposts limit=13"]);
}

// ---- counters --------------------------------------------------------------------------

#[tokio::test]
async fn views_and_shares_count_only_on_published_posts() {
    let (blog, repo) = service(one_published_and_one_draft());
    assert_eq!(blog.record_view(1, "reader-key").await.expect("view"), 9);
    assert_eq!(
        blog.record_share(1, "reader-key", ShareChannel::Copy)
            .await
            .expect("share"),
        7
    );
    for id in [2, 3] {
        assert!(not_found(blog.record_view(id, "reader-key").await));
        assert!(not_found(
            blog.record_share(id, "reader-key", ShareChannel::Copy)
                .await
        ));
    }
    assert_eq!(repo.calls("record_view"), ["record_view 1"]);
    assert_eq!(repo.calls("record_share"), ["record_share 1"]);
}

#[tokio::test]
async fn likes_and_reposts_need_a_published_post() {
    let (blog, repo) = service(one_published_and_one_draft());
    let reader = session(READER, Role::User);
    assert!(
        blog.set_post_like(1, &reader, true)
            .await
            .expect("like")
            .liked_by_me
    );
    assert!(
        blog.set_repost(1, &reader, true)
            .await
            .expect("repost")
            .reposted_by_me
    );
    assert!(not_found(blog.set_post_like(2, &reader, true).await));
    assert!(not_found(blog.set_repost(2, &reader, true).await));
    assert_eq!(repo.calls("set_post_like"), ["set_post_like 1 true"]);
    assert_eq!(repo.calls("set_repost"), ["set_repost 1 true"]);
}

// ---- comments --------------------------------------------------------------------------

fn discussion() -> BlogState {
    let mut state = one_published_and_one_draft();
    state.posts.insert(4, record(4, PostStatus::Published));
    state.comments.insert(10, comment(10, 1, None, READER));
    state
        .comments
        .insert(11, comment(11, 1, Some(10), STRANGER));
    state.comments.insert(12, comment(12, 4, None, STRANGER));
    let mut gone = comment(13, 1, None, READER);
    gone.deleted = true;
    state.comments.insert(13, gone);
    state
}

#[tokio::test]
async fn comments_are_read_for_visible_posts() {
    let (blog, _) = service(discussion());
    let comments = blog.comments(1, None).await.expect("comments");
    assert_eq!(comments.iter().map(|c| c.id).collect::<Vec<_>>(), [10, 11]);
}

#[tokio::test]
async fn replies_join_the_thread_root_of_the_same_post_only() {
    let (blog, repo) = service(discussion());
    let reader = session(READER, Role::User);
    let reply = |parent| CommentInput {
        text: "Agreed.",
        parent_id: Some(parent),
    };
    // A reply to a reply attaches to the root comment.
    blog.add_comment(1, &reader, reply(11))
        .await
        .expect("reply");
    // A parent from another post is refused.
    let err = blog.add_comment(1, &reader, reply(12)).await;
    assert!(invalid(err, "parent_id"));
    assert_eq!(
        repo.calls("insert_comment"),
        ["insert_comment post=1 parent=Some(10)"]
    );
}

#[tokio::test]
async fn only_the_author_edits_and_the_author_or_an_admin_deletes() {
    let (blog, repo) = service(discussion());
    let author = session(READER, Role::User);
    let stranger = session(STRANGER, Role::User);
    let admin = session(ADMIN, Role::Admin);

    assert_eq!(
        blog.edit_comment(10, &author, "Edited")
            .await
            .expect("edit")
            .text
            .as_deref(),
        Some("Edited")
    );
    assert!(forbidden(
        blog.edit_comment(10, &stranger, "Mine now").await
    ));
    assert!(forbidden(
        blog.edit_comment(10, &admin, "Admins do not edit").await
    ));

    assert!(forbidden(blog.delete_comment(10, &stranger).await));
    blog.delete_comment(10, &author).await.expect("own comment");
    blog.delete_comment(11, &admin)
        .await
        .expect("admin deletes anyone's");
    assert_eq!(repo.calls("update_comment"), ["update_comment 10"]);
    assert_eq!(
        repo.calls("soft_delete_comment"),
        ["soft_delete_comment 10", "soft_delete_comment 11"]
    );
}

#[tokio::test]
async fn deleted_comments_cannot_be_edited_liked_or_deleted_again() {
    let (blog, repo) = service(discussion());
    let author = session(READER, Role::User);
    assert!(not_found(blog.edit_comment(13, &author, "Back").await));
    assert!(not_found(blog.set_comment_like(13, &author, true).await));
    assert!(not_found(blog.delete_comment(13, &author).await));
    assert!(
        blog.set_comment_like(10, &author, true)
            .await
            .expect("live")
            .liked_by_me
    );
    assert_eq!(repo.calls("set_comment_like"), ["set_comment_like 10 true"]);
}

// ---- editor ----------------------------------------------------------------------------

#[tokio::test]
async fn editor_actions_are_for_admins_only() {
    let mut state = one_published_and_one_draft();
    state.categories = vec![category(4, None)];
    state.series = vec![series(6)];
    let (blog, repo) = service(state);
    let reader = session(READER, Role::User);
    let admin = session(ADMIN, Role::Admin);

    assert!(forbidden(
        blog.admin_posts(&reader, PostFilter::default()).await
    ));
    assert!(forbidden(blog.set_featured(&reader, &[1]).await));
    assert!(forbidden(
        blog.create_series(&reader, "S", "part", None).await
    ));
    assert!(forbidden(
        blog.update_series(&reader, 6, "S", "part", None).await
    ));
    assert!(forbidden(blog.delete_series(&reader, 6).await));
    assert!(forbidden(blog.update_category(&reader, 4, "C", None).await));
    assert!(forbidden(blog.delete_category(&reader, 4).await));
    assert!(forbidden(blog.delete_post(&reader, 1).await));
    assert!(repo.state().log.is_empty(), "no write for a non-admin");

    assert_eq!(
        blog.admin_posts(&admin, PostFilter::default())
            .await
            .expect("list")
            .len(),
        2
    );
}

#[tokio::test]
async fn series_and_categories_report_missing_rows() {
    let (blog, repo) = service(BlogState {
        categories: vec![category(4, None), category(5, Some(4))],
        series: vec![series(6)],
        ..BlogState::default()
    });
    let admin = session(ADMIN, Role::Admin);

    assert_eq!(
        blog.create_series(&admin, "Rust", "part", None)
            .await
            .expect("created"),
        20
    );
    blog.update_series(&admin, 6, "Rust", "part", None)
        .await
        .expect("updated");
    assert!(not_found(
        blog.update_series(&admin, 9, "Rust", "part", None).await
    ));
    blog.delete_series(&admin, 6).await.expect("deleted");
    assert!(not_found(blog.delete_series(&admin, 9).await));

    blog.update_category(&admin, 4, "Databases", None)
        .await
        .expect("updated");
    assert!(not_found(
        blog.update_category(&admin, 9, "Databases", None).await
    ));
    assert!(matches!(
        blog.delete_category(&admin, 4).await,
        Err(AppError::Conflict(_))
    ));
    blog.delete_category(&admin, 5).await.expect("leaf deleted");
    assert!(not_found(blog.delete_category(&admin, 9).await));
    assert_eq!(
        repo.calls("delete_series"),
        ["delete_series 6", "delete_series 9"]
    );
}

#[tokio::test]
async fn the_carousel_holds_eight_and_answers_with_the_new_order() {
    let ids: Vec<i64> = (1..=8).collect();
    assert_eq!(featured_order(&ids).expect("eight fit"), ids);

    let mut state = one_published_and_one_draft();
    state.featured = vec![summary(1)];
    let (blog, repo) = service(state);
    let admin = session(ADMIN, Role::Admin);
    assert_eq!(blog.set_featured(&admin, &[1]).await.expect("set").len(), 1);
    assert_eq!(repo.calls("set_featured_order"), ["set_featured_order [1]"]);
}

#[tokio::test]
async fn posts_must_name_an_existing_category_and_series() {
    let (blog, repo) = service(BlogState {
        categories: vec![category(4, None)],
        series: vec![series(6)],
        ..BlogState::default()
    });
    let admin = session(ADMIN, Role::Admin);
    let with = |category_id, series_id| PostInput {
        category_id,
        series_id,
        series_position: series_id.map(|_| 1),
        ..input("Hello World", &[], "Body")
    };
    assert!(invalid(
        blog.create_post(&admin, with(Some(9), None)).await,
        "category_id"
    ));
    assert!(invalid(
        blog.create_post(&admin, with(None, Some(9))).await,
        "series_id"
    ));
    let created = blog
        .create_post(&admin, with(Some(4), Some(6)))
        .await
        .expect("created");
    // A new post's slug is its title words plus an 8-hex random tail.
    let slug = &created.summary.slug;
    assert!(slug.starts_with("hello-world-"), "{slug}");
    assert_eq!(slug.len(), "hello-world-".len() + 8);
    assert_eq!(repo.calls("insert_post").len(), 1);
}

#[tokio::test]
async fn a_draft_slug_follows_its_title_until_the_post_is_published() {
    let mut state = one_published_and_one_draft();
    state.posts.get_mut(&2).expect("draft").summary.title = "Old title".into();
    state.posts.get_mut(&1).expect("published").summary.title = "Old title".into();
    let (blog, repo) = service(state);
    let admin = session(ADMIN, Role::Admin);

    blog.update_post(&admin, 2, input("Old title", &[], "Body"))
        .await
        .expect("same title");
    blog.update_post(&admin, 2, input("New title", &[], "Body"))
        .await
        .expect("renamed draft");
    blog.update_post(&admin, 1, input("Another title", &[], "Body"))
        .await
        .expect("renamed published");
    let calls = repo.calls("update_post");
    assert_eq!(calls[0], "update_post 2 slug=None");
    assert!(
        calls[1].starts_with("update_post 2 slug=Some(\"new-title-"),
        "{}",
        calls[1]
    );
    assert_eq!(calls[2], "update_post 1 slug=None");
    assert!(not_found(
        blog.update_post(&admin, 9, input("Gone", &[], "Body"))
            .await
    ));
}

#[tokio::test]
async fn edits_and_deletes_remove_uploads_nothing_uses_any_more() {
    let (a, b, c) = (media_key(0xa), media_key(0xb), media_key(0xc));
    let mut post = record(2, PostStatus::Draft);
    post.summary.title = "Gallery".into();
    post.summary.media = vec![
        media(MediaItemKind::Image, &format!("/media/{a}")),
        media(MediaItemKind::Image, &format!("/media/{b}")),
    ];
    post.content = format!("Body ![](/media/{c})");
    let mut state = BlogState {
        // `c` is also used elsewhere, so it must survive even when the post drops it.
        referenced: vec![c.clone()],
        ..BlogState::default()
    };
    state.posts.insert(2, post);
    let repo = Arc::new(StubBlog::with(state));
    let storage = Arc::new(StubStorage::default());
    let blog = BlogService::new(repo.clone()).with_media(Some(storage.clone()));
    let admin = session(ADMIN, Role::Admin);

    // Keep `b`, drop `a` and `c`; a YouTube item is never an upload.
    let kept = [
        MediaInput {
            kind: "image".into(),
            url: format!("/media/{b}"),
            width: None,
            height: None,
            alt: None,
        },
        MediaInput {
            kind: "youtube".into(),
            url: "dQw4w9WgXcQ".into(),
            width: None,
            height: None,
            alt: None,
        },
    ];
    let edited = blog
        .update_post(&admin, 2, input("Gallery", &kept, "Body"))
        .await
        .expect("edit");
    assert_eq!(edited.summary.media.len(), 2);
    assert_eq!(storage.deleted(), std::slice::from_ref(&a));

    blog.delete_post(&admin, 2).await.expect("delete");
    assert_eq!(
        storage.deleted(),
        [a, b],
        "deleting the post frees what it still used"
    );
    assert_eq!(repo.calls("delete_post"), ["delete_post 2"]);
    assert!(not_found(blog.delete_post(&admin, 2).await));
}

/// Records what it is given; refuses everything when `refuse` is set.
#[derive(Default)]
struct StubQueue {
    jobs: std::sync::Mutex<Vec<Job>>,
    refuse: bool,
}

#[async_trait::async_trait]
impl JobQueue for StubQueue {
    async fn enqueue(&self, job: &Job) -> Result<(), InfraError> {
        if self.refuse {
            return Err(InfraError::new("queue", "broker down"));
        }
        self.jobs.lock().expect("lock").push(job.clone());
        Ok(())
    }
}

fn gallery() -> (BlogState, String, String) {
    let (a, c) = (media_key(0xa), media_key(0xc));
    let mut post = record(2, PostStatus::Draft);
    post.summary.media = vec![media(MediaItemKind::Image, &format!("/media/{a}"))];
    post.content = format!("Body ![](/media/{c})");
    let mut state = BlogState {
        referenced: vec![c.clone()],
        ..BlogState::default()
    };
    state.posts.insert(2, post);
    (state, a, c)
}

#[tokio::test]
async fn with_a_queue_the_clean_up_is_queued_and_the_handler_runs_it_later() {
    let (state, a, c) = gallery();
    let storage = Arc::new(StubStorage::default());
    let queue = Arc::new(StubQueue::default());
    let blog = BlogService::new(Arc::new(StubBlog::with(state)))
        .with_media(Some(storage.clone()))
        .with_jobs(Some(queue.clone()));
    blog.delete_post(&session(ADMIN, Role::Admin), 2)
        .await
        .expect("delete");
    assert!(
        storage.deleted().is_empty(),
        "nothing deleted during the request"
    );
    let jobs = queue.jobs.lock().expect("lock").clone();
    assert_eq!(jobs.len(), 1);
    let Job::ReleaseMedia { keys } = &jobs[0];
    let mut names: Vec<&str> = keys.iter().map(|k| k.as_str()).collect();
    names.sort_unstable();
    let mut want = [a.as_str(), c.as_str()];
    want.sort_unstable();
    assert_eq!(names, want);
    assert_eq!(jobs[0].kind(), "release_media");

    blog.handle(&jobs[0]).await.expect("job");
    assert_eq!(
        storage.deleted(),
        [a],
        "the job skips what is still referenced"
    );
}

#[tokio::test]
async fn a_refusing_queue_falls_back_to_cleaning_up_now() {
    let (state, a, _) = gallery();
    let storage = Arc::new(StubStorage::default());
    let blog = BlogService::new(Arc::new(StubBlog::with(state)))
        .with_media(Some(storage.clone()))
        .with_jobs(Some(Arc::new(StubQueue {
            refuse: true,
            ..StubQueue::default()
        })));
    blog.delete_post(&session(ADMIN, Role::Admin), 2)
        .await
        .expect("delete");
    assert_eq!(storage.deleted(), [a]);
}

#[tokio::test]
async fn nothing_is_queued_without_a_bucket_or_without_dropped_uploads() {
    let (state, _, _) = gallery();
    let queue = Arc::new(StubQueue::default());
    let blog = BlogService::new(Arc::new(StubBlog::with(state))).with_jobs(Some(queue.clone()));
    blog.delete_post(&session(ADMIN, Role::Admin), 2)
        .await
        .expect("delete");
    assert!(queue.jobs.lock().expect("lock").is_empty());
}

#[test]
fn field_errors_name_the_field() {
    // Guard for `invalid`: it looks at field names, not messages.
    let errors = FieldErrors::single("parent_id", "x");
    assert!(invalid::<()>(
        Err(AppError::Validation(errors)),
        "parent_id"
    ));
}
