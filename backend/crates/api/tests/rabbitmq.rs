//! PF-11: the RabbitMQ job queue against a real broker (testcontainers).
//! Ignored by default (needs Docker); Jenkins runs it with `--include-ignored`.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use lapin::options::QueueDeclareOptions;
use lapin::types::FieldTable;
use lapin::{Connection, ConnectionProperties};
use portfolio_application::jobs::{Job, JobHandler, JobQueue};
use portfolio_application::AppError;
use portfolio_domain::media::MediaKey;
use portfolio_infrastructure::rabbit_jobs::{FAILED_QUEUE, MAX_ATTEMPTS};
use portfolio_infrastructure::RabbitJobs;
use testcontainers::core::{IntoContainerPort, WaitFor};
use testcontainers::runners::AsyncRunner;
use testcontainers::{ContainerAsync, GenericImage, ImageExt};

/// Same image as docker-compose.staging.yml / .prod.yml.
const RABBITMQ_TAG: &str = "4.2-alpine";
const RETRY: Duration = Duration::from_millis(300);

async fn start() -> (ContainerAsync<GenericImage>, String) {
    let container = GenericImage::new("rabbitmq", RABBITMQ_TAG)
        .with_exposed_port(5672.tcp())
        .with_wait_for(WaitFor::message_on_stdout("Server startup complete"))
        .with_env_var("RABBITMQ_DEFAULT_USER", "test")
        .with_env_var("RABBITMQ_DEFAULT_PASS", "test-only-password")
        .with_startup_timeout(Duration::from_secs(180))
        .start()
        .await
        .expect("start RabbitMQ (is Docker running?)");
    let host = container.get_host().await.unwrap();
    let port = container.get_host_port_ipv4(5672).await.unwrap();
    (
        container,
        format!("amqp://test:test-only-password@{host}:{port}/%2f"),
    )
}

/// Fails the first `fail_first` runs, then succeeds; records every run.
struct Flaky {
    fail_first: u32,
    runs: AtomicU32,
    seen: Mutex<Vec<Job>>,
}

impl Flaky {
    fn new(fail_first: u32) -> Arc<Self> {
        Arc::new(Self {
            fail_first,
            runs: AtomicU32::new(0),
            seen: Mutex::new(Vec::new()),
        })
    }
}

#[async_trait::async_trait]
impl JobHandler for Flaky {
    async fn handle(&self, job: &Job) -> Result<(), AppError> {
        self.seen.lock().unwrap().push(job.clone());
        let run = self.runs.fetch_add(1, Ordering::SeqCst) + 1;
        if run <= self.fail_first {
            return Err(AppError::Infra(portfolio_application::InfraError::new(
                "test",
                "storage down",
            )));
        }
        Ok(())
    }
}

fn job() -> Job {
    let key = MediaKey::parse("blog/2026/12/0123456789abcdef0123456789abcdef.png")
        .unwrap()
        .0;
    Job::ReleaseMedia { keys: vec![key] }
}

async fn connected(jobs: &RabbitJobs) {
    let deadline = Instant::now() + Duration::from_secs(30);
    while !jobs.connected().await {
        assert!(Instant::now() < deadline, "never connected");
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

async fn wait_for(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(30);
    while !done() {
        assert!(Instant::now() < deadline, "timed out waiting for {what}");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

async fn messages_in(url: &str, queue: &str) -> u32 {
    let conn = Connection::connect(url, ConnectionProperties::default())
        .await
        .unwrap();
    let channel = conn.create_channel().await.unwrap();
    let q = channel
        .queue_declare(
            queue.into(),
            QueueDeclareOptions {
                passive: true,
                ..QueueDeclareOptions::default()
            },
            FieldTable::default(),
        )
        .await
        .unwrap();
    q.message_count()
}

#[tokio::test]
#[ignore = "needs Docker"]
async fn a_queued_job_runs_and_a_failing_one_is_retried() {
    let (_broker, url) = start().await;
    let handler = Flaky::new(2);
    let jobs = RabbitJobs::start_with(url, handler.clone(), RETRY);
    connected(&jobs).await;

    jobs.enqueue(&job()).await.expect("confirmed by the broker");
    wait_for("three runs", || handler.runs.load(Ordering::SeqCst) >= 3).await;
    tokio::time::sleep(RETRY * 3).await;
    assert_eq!(
        handler.runs.load(Ordering::SeqCst),
        3,
        "done after the third run"
    );
    assert!(handler.seen.lock().unwrap().iter().all(|j| *j == job()));
}

#[tokio::test]
#[ignore = "needs Docker"]
async fn a_job_that_keeps_failing_is_parked() {
    let (_broker, url) = start().await;
    let handler = Flaky::new(u32::MAX);
    let jobs = RabbitJobs::start_with(url.clone(), handler.clone(), RETRY);
    connected(&jobs).await;

    jobs.enqueue(&job()).await.expect("queued");
    wait_for("every attempt", || {
        handler.runs.load(Ordering::SeqCst) >= MAX_ATTEMPTS
    })
    .await;
    tokio::time::sleep(RETRY * 3).await;
    assert_eq!(handler.runs.load(Ordering::SeqCst), MAX_ATTEMPTS);
    assert_eq!(messages_in(&url, FAILED_QUEUE).await, 1);
}

#[tokio::test]
#[ignore = "needs Docker"]
async fn without_a_broker_enqueue_refuses_at_once() {
    let jobs = RabbitJobs::start_with("amqp://x:y@127.0.0.1:9/%2f".into(), Flaky::new(0), RETRY);
    let started = Instant::now();
    assert!(jobs.enqueue(&job()).await.is_err());
    assert!(started.elapsed() < Duration::from_millis(500));
}
