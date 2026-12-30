//! PF-10: the Redis response-cache adapter against a real Redis (testcontainers).
//! Ignored by default (needs Docker); Jenkins runs it with `--include-ignored`.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::{Duration, Instant};

use portfolio_application::cache::ResponseCache;
use portfolio_infrastructure::RedisCache;
use testcontainers::core::{IntoContainerPort, WaitFor};
use testcontainers::runners::AsyncRunner;
use testcontainers::{ContainerAsync, GenericImage, ImageExt};

/// Same image as docker-compose.staging.yml / .prod.yml.
const REDIS_TAG: &str = "8.4-alpine";

async fn start() -> (ContainerAsync<GenericImage>, String) {
    let container = GenericImage::new("redis", REDIS_TAG)
        .with_exposed_port(6379.tcp())
        .with_wait_for(WaitFor::message_on_stdout("Ready to accept connections"))
        .with_cmd(["redis-server", "--save", "", "--appendonly", "no"])
        .with_startup_timeout(Duration::from_secs(120))
        .start()
        .await
        .expect("start Redis (is Docker running?)");
    let host = container.get_host().await.unwrap();
    let port = container.get_host_port_ipv4(6379).await.unwrap();
    (container, format!("redis://{host}:{port}"))
}

#[tokio::test]
#[ignore = "needs Docker"]
async fn stores_expires_and_isolates_environments() {
    let (_redis, url) = start().await;
    let staging = RedisCache::connect(&url, "portfolio:staging.test:".into())
        .await
        .expect("connect");
    let prod = RedisCache::connect(&url, "portfolio:prod.test:".into())
        .await
        .expect("connect");

    assert_eq!(staging.generation().await, Some(0));
    staging
        .put("resp:0:/a", b"one", Duration::from_secs(60))
        .await;
    assert_eq!(staging.get("resp:0:/a").await.as_deref(), Some(&b"one"[..]));
    // Another environment on the same Redis sees nothing of it.
    assert_eq!(prod.get("resp:0:/a").await, None);

    staging.bump_generation().await;
    staging.bump_generation().await;
    assert_eq!(staging.generation().await, Some(2));
    assert_eq!(prod.generation().await, Some(0));

    staging.put("short", b"x", Duration::from_secs(1)).await;
    tokio::time::sleep(Duration::from_millis(2100)).await;
    assert_eq!(staging.get("short").await, None, "TTL is applied");
}

#[tokio::test]
#[ignore = "needs Docker"]
async fn an_outage_answers_nothing_quickly() {
    let (redis, url) = start().await;
    let cache = RedisCache::connect(&url, "portfolio:outage.test:".into())
        .await
        .expect("connect");
    cache.put("k", b"v", Duration::from_secs(60)).await;
    redis.stop().await.unwrap();

    let started = Instant::now();
    assert_eq!(cache.get("k").await, None);
    assert_eq!(cache.generation().await, None);
    cache.bump_generation().await;
    cache.put("k2", b"v", Duration::from_secs(60)).await;
    assert!(
        started.elapsed() < Duration::from_secs(2),
        "four calls against a dead Redis took {:?}",
        started.elapsed()
    );
}

#[tokio::test]
#[ignore = "needs Docker"]
async fn starting_without_redis_does_not_block() {
    let started = Instant::now();
    let cache = RedisCache::start(
        "redis://127.0.0.1:9",
        "portfolio:none.test:".into(),
        Duration::from_millis(100),
    )
    .expect("valid url");
    assert_eq!(cache.generation().await, None);
    assert_eq!(cache.get("k").await, None);
    assert!(started.elapsed() < Duration::from_millis(500));
}
