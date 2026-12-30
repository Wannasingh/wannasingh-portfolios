//! End-to-end through the real router and every stored procedure, against a throwaway
//! MariaDB 12.3 (testcontainers) built from `database/mariadb/*.sql`, exactly like prod.
//!
//! Needs Docker, so it is ignored by default:
//!   cargo test -p portfolio-api --test mariadb -- --include-ignored
//! Jenkins runs it in the "Integration (testcontainers)" stage.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::path::PathBuf;
use std::time::{Duration, Instant};

use axum::http::{header, StatusCode};
use common::{app, Client, Reply};
use portfolio_infrastructure::Database;
use serde_json::{json, Value};
use testcontainers::core::{IntoContainerPort, WaitFor};
use testcontainers::runners::AsyncRunner;
use testcontainers::{ContainerAsync, GenericImage, ImageExt};

const DB: &str = "wannasingh_portfolio";
/// Same server version as the sg_osaka Galera cluster and the staging/dev primaries.
const MARIADB_TAG: &str = "12.3";

struct Stack {
    _container: ContainerAsync<GenericImage>,
    url: String,
}

fn migrations() -> Vec<PathBuf> {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../database/mariadb");
    let mut files: Vec<PathBuf> = std::fs::read_dir(&dir)
        .unwrap_or_else(|e| panic!("{}: {e}", dir.display()))
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "sql"))
        .collect();
    files.sort();
    assert!(
        files.len() >= 9,
        "expected migrations 001..009 in {}",
        dir.display()
    );
    files
}

async fn start() -> Stack {
    // A fresh random root password per run; the container never outlives the test.
    let password = format!("t{:032x}", rand_u128());
    let mut request = GenericImage::new("mariadb", MARIADB_TAG)
        .with_exposed_port(3306.tcp())
        .with_wait_for(WaitFor::Nothing)
        .with_env_var("MARIADB_ROOT_PASSWORD", &password)
        .with_env_var("MARIADB_DATABASE", DB)
        .with_startup_timeout(Duration::from_secs(180));
    // The image's entrypoint loads these with the mariadb client (which understands DELIMITER).
    for file in migrations() {
        let name = file.file_name().unwrap().to_string_lossy().into_owned();
        request = request.with_copy_to(format!("/docker-entrypoint-initdb.d/{name}"), file);
    }
    let container = request
        .start()
        .await
        .expect("start MariaDB (is Docker running?)");
    let host = container.get_host().await.unwrap();
    let port = container.get_host_port_ipv4(3306).await.unwrap();
    let url = format!("mysql://root:{password}@{host}:{port}/{DB}");
    wait_until_migrated(&url).await;
    Stack {
        _container: container,
        url,
    }
}

fn rand_u128() -> u128 {
    let mut buf = [0u8; 16];
    getrandom::fill(&mut buf).unwrap();
    u128::from_le_bytes(buf)
}

/// TCP only answers once the entrypoint has run every script and restarted the server.
async fn wait_until_migrated(url: &str) {
    let deadline = Instant::now() + Duration::from_secs(180);
    loop {
        if let Ok(pool) = sqlx::MySqlPool::connect(url).await {
            let routines: Result<i64, _> = sqlx::query_scalar(
                "SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ?",
            )
            .bind(DB)
            .fetch_one(&pool)
            .await;
            if let Ok(n) = routines {
                assert!(n >= 62, "only {n} procedures after the init scripts");
                return;
            }
        }
        assert!(
            Instant::now() < deadline,
            "MariaDB did not come up with the schema"
        );
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
}

async fn sql(url: &str, statement: &str) {
    let pool = sqlx::MySqlPool::connect(url).await.unwrap();
    sqlx::query(statement).execute(&pool).await.unwrap();
}

async fn sql_i64(url: &str, statement: &str) -> i64 {
    let pool = sqlx::MySqlPool::connect(url).await.unwrap();
    sqlx::query_scalar(statement)
        .fetch_one(&pool)
        .await
        .unwrap()
}

async fn register(c: &mut Client, tag: &str) -> String {
    let r = c
        .post(
            "/auth/register",
            json!({"name": format!("IT {tag}"), "username": format!("it_{tag}"),
                   "email": format!("it_{tag}@example.test"), "password": format!("pw-{tag}-0123456789")}),
        )
        .await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    r.body["user"]["id"].as_str().unwrap().to_owned()
}

fn post_body(title: &str, extra: Value) -> Value {
    let mut body = json!({"title": title, "description": "d", "content": "body", "media": [],
        "status": "published", "category_id": null, "series_id": null, "series_position": null,
        "featured": false});
    for (k, v) in extra.as_object().unwrap() {
        body[k] = v.clone();
    }
    body
}

fn no_secrets(r: &Reply) {
    let text = r.body.to_string();
    for needle in ["argon2", "password_hash", "$pbkdf2", "MARIADB", "mysql://"] {
        assert!(!text.contains(needle), "response leaks {needle}: {text}");
    }
}

#[tokio::test]
#[ignore = "needs Docker (testcontainers): cargo test -p portfolio-api --test mariadb -- --include-ignored"]
async fn the_api_against_real_mariadb() {
    let stack = start().await;
    let db = Database::connect_lazy(&stack.url, None, 5).unwrap();
    let app = app(db, true, &[]);

    // ---- health ------------------------------------------------------------------------
    let mut anon = Client::new(&app);
    let h = anon.get("/health").await;
    assert_eq!(h.status, StatusCode::OK, "{}", h.body);
    assert_eq!(h.body["database"]["primary"]["status"], "up");

    auth(&app, &stack.url).await;
    blog(&app, &stack.url).await;
    messaging(&app, &stack.url).await;
}

async fn auth(app: &axum::Router, url: &str) {
    let mut u = Client::new(app);
    let r = u
        .post(
            "/auth/register",
            json!({"name": "IT Auth", "username": "it_auth", "email": "IT_Auth@Example.test",
                   "password": "pw-auth-0123456789"}),
        )
        .await;
    assert_eq!(r.status, StatusCode::CREATED, "{}", r.body);
    no_secrets(&r);
    assert_eq!(r.body["user"]["email"], "it_auth@example.test");
    assert_eq!(
        r.body["user"]["role"], "user",
        "password sign-ups are never admin"
    );
    let cookie = r.headers.get(header::SET_COOKIE).unwrap().to_str().unwrap();
    for flag in ["HttpOnly", "SameSite=Lax", "Secure", "Path=/"] {
        assert!(
            cookie.contains(flag),
            "session cookie lacks {flag}: {cookie}"
        );
    }
    let id = r.body["user"]["id"].as_str().unwrap().to_owned();

    let mut dup = Client::new(app);
    let r = dup
        .post(
            "/auth/register",
            json!({"name": "x", "username": "it_other", "email": "it_auth@example.test", "password": "pw-0123456789"}),
        )
        .await;
    assert_eq!(r.status, StatusCode::CONFLICT, "{}", r.body);

    let me = u.get("/auth/me").await;
    assert_eq!(me.status, StatusCode::OK);
    no_secrets(&me);

    // The role is read from the database on every request, never trusted from the token.
    assert_eq!(
        u.get("/admin/blog/posts").await.status,
        StatusCode::FORBIDDEN
    );
    sql(
        url,
        &format!("UPDATE users SET role='admin' WHERE id='{id}'"),
    )
    .await;
    assert_eq!(u.get("/admin/blog/posts").await.status, StatusCode::OK);
    sql(
        url,
        &format!("UPDATE users SET role='user' WHERE id='{id}'"),
    )
    .await;
    assert_eq!(
        u.get("/admin/blog/posts").await.status,
        StatusCode::FORBIDDEN
    );

    // Wrong passwords: 401 with one message for unknown and known e-mails, then a lock.
    let mut guess = Client::new(app);
    let unknown = guess
        .post(
            "/auth/login",
            json!({"email": "nobody@example.test", "password": "pw-0123456789"}),
        )
        .await;
    let wrong = guess
        .post(
            "/auth/login",
            json!({"email": "it_auth@example.test", "password": "wrong-password-1"}),
        )
        .await;
    assert_eq!(unknown.status, StatusCode::UNAUTHORIZED);
    assert_eq!(wrong.status, StatusCode::UNAUTHORIZED);
    assert_eq!(
        unknown.body, wrong.body,
        "login must not reveal which e-mails exist"
    );
    let mut last = StatusCode::OK;
    for _ in 0..8 {
        last = guess
            .post(
                "/auth/login",
                json!({"email": "it_auth@example.test", "password": "wrong-password-1"}),
            )
            .await
            .status;
    }
    assert_eq!(last, StatusCode::TOO_MANY_REQUESTS);
    let locked = guess
        .post(
            "/auth/login",
            json!({"email": "it_auth@example.test", "password": "pw-auth-0123456789"}),
        )
        .await;
    assert_eq!(
        locked.status,
        StatusCode::TOO_MANY_REQUESTS,
        "the right password waits too"
    );

    let out = u.post("/auth/logout", json!({})).await;
    assert!(out.status.is_success());
    assert!(!u.has_cookie("wsh_session"));
    assert_eq!(u.get("/auth/me").await.status, StatusCode::UNAUTHORIZED);
}

async fn blog(app: &axum::Router, url: &str) {
    let (mut admin, mut reader, mut other) = (Client::new(app), Client::new(app), Client::new(app));
    let (mut anon1, mut anon2) = (Client::new(app), Client::new(app));
    let admin_id = register(&mut admin, "admin").await;
    register(&mut reader, "reader").await;
    register(&mut other, "other").await;
    sql(
        url,
        &format!("UPDATE users SET role='admin' WHERE id='{admin_id}'"),
    )
    .await;

    // ---- categories and series ------------------------------------------------------------
    let root = admin
        .post("/admin/blog/categories", json!({"name": "Databases"}))
        .await;
    assert_eq!(root.status, StatusCode::CREATED, "{}", root.body);
    let root_id = root.body["id"].as_i64().unwrap();
    let child = admin
        .post(
            "/admin/blog/categories",
            json!({"name": "Galera", "parent_id": root_id}),
        )
        .await;
    assert_eq!(child.status, StatusCode::CREATED);
    let child_id = child.body["id"].as_i64().unwrap();
    let deep = admin
        .post(
            "/admin/blog/categories",
            json!({"name": "Deep", "parent_id": child_id}),
        )
        .await;
    assert_eq!(
        deep.status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "one level of sub-categories"
    );
    let dup = admin
        .post(
            "/admin/blog/categories",
            json!({"name": "Galera", "parent_id": root_id}),
        )
        .await;
    assert_eq!(dup.status, StatusCode::CONFLICT);
    assert_eq!(
        admin
            .delete(&format!("/admin/blog/categories/{root_id}"))
            .await
            .status,
        StatusCode::CONFLICT,
        "a category with children cannot be deleted"
    );
    assert_eq!(
        reader
            .post("/admin/blog/categories", json!({"name": "x"}))
            .await
            .status,
        StatusCode::FORBIDDEN
    );

    let series = admin
        .post(
            "/admin/blog/series",
            json!({"title": "Galera from zero", "part_label": "chapter"}),
        )
        .await;
    assert_eq!(series.status, StatusCode::CREATED, "{}", series.body);
    let series_id = series.body["id"].as_i64().unwrap();

    // ---- posts and media ------------------------------------------------------------------
    let cover = "/media/blog/2026/12/0123456789abcdef0123456789abcdef.jpg";
    let bad = admin
        .post(
            "/admin/blog/posts",
            post_body(
                "Bad media",
                json!({"media": [{"kind": "image", "url": format!("{cover}?x")}]}),
            ),
        )
        .await;
    assert_eq!(bad.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", bad.body);
    let six = admin
        .post(
            "/admin/blog/posts",
            post_body(
                "Six",
                json!({"media": vec![json!({"kind": "youtube", "url": "dQw4w9WgXcQ"}); 6]}),
            ),
        )
        .await;
    assert_eq!(six.status, StatusCode::UNPROCESSABLE_ENTITY);

    let p1 = admin
        .post(
            "/admin/blog/posts",
            post_body(
                "Galera gallery",
                json!({"category_id": child_id, "media": [
                    {"kind": "youtube", "url": "https://youtu.be/dQw4w9WgXcQ?t=3"},
                    {"kind": "image", "url": cover, "width": 1600, "height": 900, "alt": "cover"}]}),
            ),
        )
        .await;
    assert_eq!(p1.status, StatusCode::CREATED, "{}", p1.body);
    assert_eq!(
        p1.body["media"][0]["url"], "dQw4w9WgXcQ",
        "YouTube is stored as its id"
    );
    assert_eq!(p1.body["image"], cover, "the cover is the first image");
    assert_eq!(p1.body["category"]["parent"]["id"], root_id);
    let p1_slug = p1.body["slug"].as_str().unwrap().to_owned();

    let draft = admin
        .post(
            "/admin/blog/posts",
            post_body("Secret draft", json!({"status": "draft"})),
        )
        .await;
    let draft_slug = draft.body["slug"].as_str().unwrap().to_owned();
    assert_eq!(
        anon1.get(&format!("/blog/posts/{draft_slug}")).await.status,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        admin.get(&format!("/blog/posts/{draft_slug}")).await.status,
        StatusCode::OK
    );

    let c1 = admin
        .post(
            "/admin/blog/posts",
            post_body(
                "Chapter one",
                json!({"series_id": series_id, "series_position": 1}),
            ),
        )
        .await;
    let c2 = admin
        .post(
            "/admin/blog/posts",
            post_body(
                "Chapter two",
                json!({"series_id": series_id, "series_position": 2}),
            ),
        )
        .await;
    assert_eq!(
        (c1.status, c2.status),
        (StatusCode::CREATED, StatusCode::CREATED)
    );
    let clash = admin
        .post(
            "/admin/blog/posts",
            post_body(
                "Clash",
                json!({"series_id": series_id, "series_position": 2}),
            ),
        )
        .await;
    assert_eq!(clash.status, StatusCode::CONFLICT);
    let d2 = anon1
        .get(&format!(
            "/blog/posts/{}",
            c2.body["slug"].as_str().unwrap()
        ))
        .await;
    let parts: Vec<i64> = d2.body["series_parts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["position"].as_i64().unwrap())
        .collect();
    assert_eq!(parts, [1, 2]);

    // ---- feed: keyset pages, parent filter, hostile search ----------------------------------
    let page1 = anon1.get("/blog/posts?limit=2").await;
    assert_eq!(page1.body["items"].as_array().unwrap().len(), 2);
    let cursor = page1.body["next_cursor"].as_str().unwrap().to_owned();
    let page2 = anon1
        .get(&format!("/blog/posts?limit=2&cursor={cursor}"))
        .await;
    let ids = |r: &Reply| -> Vec<i64> {
        r.body["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p["id"].as_i64().unwrap())
            .collect()
    };
    let (a, b) = (ids(&page1), ids(&page2));
    assert!(
        a.iter().all(|id| !b.contains(id)),
        "pages never repeat: {a:?} {b:?}"
    );
    assert_eq!(
        a.len() + b.len(),
        3,
        "three published posts, the draft is hidden"
    );
    assert!(page2.body["next_cursor"].is_null());
    let by_parent = anon1.get(&format!("/blog/posts?category={root_id}")).await;
    assert_eq!(ids(&by_parent), [p1.body["id"].as_i64().unwrap()]);
    for q in [
        "%25'%20OR%20'1'%3D'1",
        "%22%3B%20DROP%20TABLE%20users%3B%20--",
        "%5C%27",
        "%25%25%25",
    ] {
        let r = anon1.get(&format!("/blog/posts?q={q}")).await;
        assert_eq!(r.status, StatusCode::OK, "search {q}: {}", r.body);
        assert!(
            r.body["items"].as_array().unwrap().is_empty(),
            "search {q} matched {}",
            r.body
        );
    }
    assert!(
        sql_i64(url, "SELECT COUNT(*) FROM users").await >= 4,
        "users table intact"
    );

    // ---- carousel ---------------------------------------------------------------------------
    let order = json!({"post_ids": [c2.body["id"], p1.body["id"]]});
    assert_eq!(
        admin.put("/admin/blog/featured", order).await.status,
        StatusCode::OK
    );
    let featured = anon1.get("/blog/featured").await;
    let ranks: Vec<i64> = featured.body["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["featured_rank"].as_i64().unwrap())
        .collect();
    assert_eq!(ranks, [1, 2]);
    assert_eq!(
        admin
            .put("/admin/blog/featured", json!({"post_ids": [1, 1]}))
            .await
            .status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        reader
            .put("/admin/blog/featured", json!({"post_ids": []}))
            .await
            .status,
        StatusCode::FORBIDDEN
    );

    // ---- likes, shares and views are counted once and read back from the table -----------
    let like = reader
        .post(&format!("/blog/posts/{p1_slug}/like"), json!({}))
        .await;
    assert_eq!(like.body, json!({"like_count": 1, "liked_by_me": true}));
    let again = reader
        .post(&format!("/blog/posts/{p1_slug}/like"), json!({}))
        .await;
    assert_eq!(again.body, json!({"like_count": 1, "liked_by_me": true}));
    assert_eq!(
        anon1
            .post(&format!("/blog/posts/{p1_slug}/like"), json!({}))
            .await
            .status,
        StatusCode::UNAUTHORIZED
    );
    let share = |ch: &'static str| json!({"channel": ch});
    assert_eq!(
        anon1
            .post(&format!("/blog/posts/{p1_slug}/share"), share("copy"))
            .await
            .body["share_count"],
        1
    );
    assert_eq!(
        anon1
            .post(&format!("/blog/posts/{p1_slug}/share"), share("copy"))
            .await
            .body["share_count"],
        1
    );
    assert_eq!(
        anon1
            .post(&format!("/blog/posts/{p1_slug}/share"), share("x"))
            .await
            .body["share_count"],
        2
    );
    assert_eq!(
        anon2
            .post(&format!("/blog/posts/{p1_slug}/share"), share("copy"))
            .await
            .body["share_count"],
        3
    );
    assert_eq!(
        anon1
            .post(&format!("/blog/posts/{p1_slug}/share"), share("myspace"))
            .await
            .status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        anon1
            .post(&format!("/blog/posts/{draft_slug}/share"), share("copy"))
            .await
            .status,
        StatusCode::NOT_FOUND
    );
    let hashed = sql_i64(
        url,
        "SELECT COUNT(*) FROM blog_post_shares WHERE sharer NOT REGEXP '^[0-9a-f]{64}$'",
    )
    .await;
    assert_eq!(hashed, 0, "reader keys are stored only as SHA-256");
    let viewers = sql_i64(
        url,
        "SELECT COUNT(*) FROM blog_post_views WHERE viewer NOT REGEXP '^[0-9a-f]{64}$'",
    )
    .await;
    assert_eq!(viewers, 0, "viewer keys are stored only as SHA-256");
    assert_eq!(
        anon1
            .post(&format!("/blog/posts/{p1_slug}/view"), json!({}))
            .await
            .body["view_count"],
        1
    );
    assert_eq!(
        anon1
            .post(&format!("/blog/posts/{p1_slug}/view"), json!({}))
            .await
            .body["view_count"],
        1
    );
    assert_eq!(
        anon2
            .post(&format!("/blog/posts/{p1_slug}/view"), json!({}))
            .await
            .body["view_count"],
        2
    );
    assert_eq!(
        anon1
            .post(&format!("/blog/posts/{draft_slug}/view"), json!({}))
            .await
            .status,
        StatusCode::NOT_FOUND
    );

    // ---- comments: replies, ownership, Markdown limits -------------------------------------
    let md = "**bold** <script>alert(1)</script>";
    let top = reader
        .post(
            &format!("/blog/posts/{p1_slug}/comments"),
            json!({"text": md}),
        )
        .await;
    assert_eq!(top.status, StatusCode::CREATED, "{}", top.body);
    assert_eq!(
        top.body["text"], md,
        "stored verbatim; the client renders without raw HTML"
    );
    let top_id = top.body["id"].as_i64().unwrap();
    let reply = other
        .post(
            &format!("/blog/posts/{p1_slug}/comments"),
            json!({"text": "reply", "parent_id": top_id}),
        )
        .await;
    let reply_id = reply.body["id"].as_i64().unwrap();
    let nested = admin
        .post(
            &format!("/blog/posts/{p1_slug}/comments"),
            json!({"text": "deeper", "parent_id": reply_id}),
        )
        .await;
    assert_eq!(
        nested.body["parent_id"], top_id,
        "a reply to a reply joins its root"
    );
    assert_eq!(
        reader
            .post(
                &format!("/blog/posts/{p1_slug}/comments"),
                json!({"text": "x".repeat(5001)})
            )
            .await
            .status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let hijack = other
        .put(
            &format!("/blog/comments/{top_id}"),
            json!({"text": "mine now"}),
        )
        .await;
    assert_eq!(
        hijack.status,
        StatusCode::FORBIDDEN,
        "nobody edits someone else's comment"
    );
    assert_eq!(
        other
            .delete(&format!("/blog/comments/{top_id}"))
            .await
            .status,
        StatusCode::FORBIDDEN
    );
    assert!(admin
        .delete(&format!("/blog/comments/{}", nested.body["id"]))
        .await
        .status
        .is_success());

    // ---- reposts and profiles ---------------------------------------------------------------
    let rp = reader
        .post(&format!("/blog/posts/{p1_slug}/repost"), json!({}))
        .await;
    assert_eq!(rp.body, json!({"repost_count": 1, "reposted_by_me": true}));
    assert_eq!(
        reader
            .post(&format!("/blog/posts/{draft_slug}/repost"), json!({}))
            .await
            .status,
        StatusCode::NOT_FOUND
    );
    let profile = anon1.get("/users/it_reader").await;
    assert_eq!(profile.body["repost_count"], 1);
    assert!(
        profile.body.get("email").is_none(),
        "profiles never show e-mail: {}",
        profile.body
    );
    no_secrets(&profile);
    assert_eq!(
        anon1.get("/users/nobody_here").await.status,
        StatusCode::NOT_FOUND
    );

    // ---- reports and moderation -------------------------------------------------------------
    let report = |reason: &str| json!({"reason": reason});
    let first = other
        .post(&format!("/blog/comments/{top_id}/report"), report("spam"))
        .await;
    assert_eq!(first.body, json!({"created": true}));
    let twice = other
        .post(&format!("/blog/comments/{top_id}/report"), report("hate"))
        .await;
    assert_eq!(twice.body, json!({"created": false}));
    assert_eq!(
        reader
            .post(&format!("/blog/comments/{top_id}/report"), report("spam"))
            .await
            .status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "you cannot report your own comment"
    );
    let queue = admin.get("/admin/blog/reports?status=open").await;
    let rid = queue.body[0]["id"].as_i64().unwrap();
    assert_eq!(
        reader.get("/admin/blog/reports").await.status,
        StatusCode::FORBIDDEN
    );
    let resolved = admin
        .put(
            &format!("/admin/blog/reports/{rid}"),
            json!({"action": "remove_comment"}),
        )
        .await;
    assert_eq!(resolved.body, json!({"closed": 1}));
    assert_eq!(
        admin
            .put(
                &format!("/admin/blog/reports/{rid}"),
                json!({"action": "dismiss"})
            )
            .await
            .status,
        StatusCode::CONFLICT
    );
    let gone = sql_i64(
        url,
        &format!("SELECT deleted_at IS NOT NULL FROM blog_comments WHERE id={top_id}"),
    )
    .await;
    assert_eq!(gone, 1);

    // ---- deleting a post removes everything hanging off it ---------------------------------
    let p1_id = p1.body["id"].as_i64().unwrap();
    assert!(admin
        .delete(&format!("/admin/blog/posts/{p1_id}"))
        .await
        .status
        .is_success());
    for table in [
        "blog_post_media",
        "blog_post_shares",
        "blog_post_views",
        "blog_reposts",
        "blog_likes",
    ] {
        let left = sql_i64(
            url,
            &format!("SELECT COUNT(*) FROM {table} WHERE post_id={p1_id}"),
        )
        .await;
        assert_eq!(left, 0, "{table} still has rows for a deleted post");
    }
}

/// Notifications written by the 010 triggers, and direct messages between two people.
async fn messaging(app: &axum::Router, url: &str) {
    let (mut owner, mut fan, mut stranger) = (Client::new(app), Client::new(app), Client::new(app));
    let owner_id = register(&mut owner, "dm_owner").await;
    register(&mut fan, "dm_fan").await;
    register(&mut stranger, "dm_stranger").await;
    sql(
        url,
        &format!("UPDATE users SET role='admin' WHERE id='{owner_id}'"),
    )
    .await;
    let post = owner
        .post("/admin/blog/posts", post_body("Notify me", json!({})))
        .await;
    assert_eq!(post.status, StatusCode::CREATED, "{}", post.body);
    let slug = post.body["slug"].as_str().unwrap().to_owned();

    // ---- notifications ---------------------------------------------------------------------
    let unread = |c: Reply| (c.body["notifications"].clone(), c.body["messages"].clone());
    assert_eq!(unread(owner.get("/me/unread").await), (json!(0), json!(0)));
    let comment = fan
        .post(
            &format!("/blog/posts/{slug}/comments"),
            json!({"text": "nice"}),
        )
        .await;
    let comment_id = comment.body["id"].as_i64().unwrap();
    owner
        .post(
            &format!("/blog/posts/{slug}/comments"),
            json!({"text": "thanks", "parent_id": comment_id}),
        )
        .await;
    // like, unlike, like again: still one notification
    fan.post(&format!("/blog/posts/{slug}/like"), json!({}))
        .await;
    fan.delete(&format!("/blog/posts/{slug}/like")).await;
    fan.post(&format!("/blog/posts/{slug}/like"), json!({}))
        .await;
    owner
        .post(&format!("/blog/posts/{slug}/like"), json!({}))
        .await;
    fan.post(&format!("/blog/posts/{slug}/repost"), json!({}))
        .await;

    let list = owner.get("/notifications").await;
    assert_eq!(list.status, StatusCode::OK, "{}", list.body);
    let kinds: Vec<&str> = list.body["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["kind"].as_str().unwrap())
        .collect();
    assert_eq!(
        kinds,
        ["repost", "like_post", "comment"],
        "no self-notifications"
    );
    assert_eq!(list.body["items"][2]["actor"]["username"], "it_dm_fan");
    assert_eq!(list.body["items"][2]["post"]["slug"], slug.as_str());
    assert_eq!(list.body["items"][2]["comment_excerpt"], "nice");
    no_secrets(&list);
    let fan_list = fan.get("/notifications").await;
    assert_eq!(fan_list.body["items"][0]["kind"], "reply");
    assert!(stranger.get("/notifications").await.body["items"]
        .as_array()
        .unwrap()
        .is_empty());

    let page = owner.get("/notifications?limit=2").await;
    let cursor = page.body["next_cursor"].as_str().unwrap().to_owned();
    let rest = owner.get(&format!("/notifications?cursor={cursor}")).await;
    assert_eq!(rest.body["items"].as_array().unwrap().len(), 1);
    assert!(rest.body["next_cursor"].is_null());

    let marked = owner.post("/notifications/read", json!({})).await;
    assert_eq!(marked.body, json!({"changed": 3, "unread": 0}));

    // ---- direct messages -------------------------------------------------------------------
    let started = fan
        .post(
            "/messages/conversations",
            json!({"username": "it_dm_owner"}),
        )
        .await;
    assert_eq!(started.status, StatusCode::OK, "{}", started.body);
    let cid = started.body["id"].as_i64().unwrap();
    let back = owner
        .post("/messages/conversations", json!({"username": "it_dm_fan"}))
        .await;
    assert_eq!(back.body["id"], cid, "one conversation per pair");
    assert_eq!(
        fan.post("/messages/conversations", json!({"username": "it_dm_fan"}))
            .await
            .status,
        StatusCode::UNPROCESSABLE_ENTITY
    );

    let sent = fan
        .post(
            &format!("/messages/conversations/{cid}/messages"),
            json!({"text": "  hello <b>owner</b>\n"}),
        )
        .await;
    assert_eq!(sent.status, StatusCode::CREATED, "{}", sent.body);
    assert_eq!(unread(owner.get("/me/unread").await), (json!(0), json!(1)));
    let inbox = owner.get("/messages/conversations").await;
    assert_eq!(inbox.body["items"][0]["other"]["username"], "it_dm_fan");
    assert_eq!(inbox.body["items"][0]["unread"], 1);
    let thread = owner
        .get(&format!("/messages/conversations/{cid}/messages"))
        .await;
    assert_eq!(
        thread.body["items"][0]["text"], "hello <b>owner</b>",
        "stored as text; the client never renders it as HTML"
    );
    assert_eq!(
        owner
            .post(&format!("/messages/conversations/{cid}/read"), json!({}))
            .await
            .status,
        StatusCode::NO_CONTENT
    );
    assert_eq!(unread(owner.get("/me/unread").await), (json!(0), json!(0)));
    let seen = fan.get(&format!("/messages/conversations/{cid}")).await;
    assert_eq!(
        seen.body["other_last_read_id"], sent.body["id"],
        "read receipt"
    );

    // outsiders get 404 for everything about the conversation
    for r in [
        stranger
            .get(&format!("/messages/conversations/{cid}"))
            .await,
        stranger
            .get(&format!("/messages/conversations/{cid}/messages"))
            .await,
        stranger
            .post(
                &format!("/messages/conversations/{cid}/messages"),
                json!({"text": "hi"}),
            )
            .await,
        stranger
            .put(
                &format!("/messages/conversations/{cid}/block"),
                json!({"blocked": true}),
            )
            .await,
    ] {
        assert_eq!(r.status, StatusCode::NOT_FOUND, "{}", r.body);
    }

    // blocking stops messages both ways until it is lifted
    let blocked = owner
        .put(
            &format!("/messages/conversations/{cid}/block"),
            json!({"blocked": true}),
        )
        .await;
    assert_eq!(blocked.body, json!({"blocked": true}));
    for c in [&mut fan, &mut owner] {
        let r = c
            .post(
                &format!("/messages/conversations/{cid}/messages"),
                json!({"text": "still there?"}),
            )
            .await;
        assert_eq!(r.status, StatusCode::FORBIDDEN, "{}", r.body);
    }
    owner
        .put(
            &format!("/messages/conversations/{cid}/block"),
            json!({"blocked": false}),
        )
        .await;

    // 30 messages per 10 minutes per sender
    for n in 1..30 {
        let r = fan
            .post(
                &format!("/messages/conversations/{cid}/messages"),
                json!({"text": format!("m{n}")}),
            )
            .await;
        assert_eq!(r.status, StatusCode::CREATED, "message {n}: {}", r.body);
    }
    let limited = fan
        .post(
            &format!("/messages/conversations/{cid}/messages"),
            json!({"text": "one too many"}),
        )
        .await;
    assert_eq!(limited.status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(limited.body["error"]["code"], "rate_limited");

    // deleting an account removes its notifications and messages
    let fan_id = sql_i64(
        url,
        "SELECT COUNT(*) FROM dm_messages m JOIN users u ON u.id = m.sender_id WHERE u.username = 'it_dm_fan'",
    )
    .await;
    assert_eq!(fan_id, 30);
    sql(url, "DELETE FROM users WHERE username = 'it_dm_fan'").await;
    assert_eq!(
        sql_i64(
            url,
            &format!("SELECT COUNT(*) FROM dm_conversations WHERE id = {cid}")
        )
        .await,
        0
    );
    assert_eq!(
        sql_i64(
            url,
            &format!("SELECT COUNT(*) FROM user_notifications WHERE user_id = '{owner_id}'")
        )
        .await,
        0
    );
}
