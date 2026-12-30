//! PF-11: the job queue on RabbitMQ.
//!
//! Topology (default exchange, durable queues, persistent messages):
//!   portfolio.jobs          work queue, consumed by this process
//!   portfolio.jobs.retry    a failed job waits here for [`RETRY_DELAY`], then the broker
//!                           dead-letters it back to portfolio.jobs
//!   portfolio.jobs.failed   jobs that failed [`MAX_ATTEMPTS`] times (or could not be read),
//!                           kept for a person to look at
//!
//! Publishing waits for the broker's confirm, so `enqueue` returning Ok means the job is
//! stored; any failure is returned and the caller runs the job itself. A job is acked only
//! after it ran, or after its retry copy was confirmed, so a crash re-delivers it. The
//! connection is supervised: lost connections are re-made every [`RECONNECT`].

use std::sync::Arc;
use std::time::Duration;

use futures_util::StreamExt;
use lapin::options::{
    BasicAckOptions, BasicConsumeOptions, BasicNackOptions, BasicPublishOptions, BasicQosOptions,
    ConfirmSelectOptions, QueueDeclareOptions,
};
use lapin::types::{AMQPValue, FieldTable};
use lapin::{BasicProperties, Channel, Connection, ConnectionProperties};
use portfolio_application::jobs::{Job, JobHandler, JobQueue};
use portfolio_application::InfraError;
use portfolio_domain::media::MediaKey;
use serde::{Deserialize, Serialize};
use tokio::sync::RwLock;

pub const QUEUE: &str = "portfolio.jobs";
pub const RETRY_QUEUE: &str = "portfolio.jobs.retry";
pub const FAILED_QUEUE: &str = "portfolio.jobs.failed";
pub const MAX_ATTEMPTS: u32 = 5;
/// Default wait before a failed job runs again.
pub const RETRY_DELAY: Duration = Duration::from_secs(30);
const RECONNECT: Duration = Duration::from_secs(5);
const PUBLISH_TIMEOUT: Duration = Duration::from_secs(2);
const JOB_TIMEOUT: Duration = Duration::from_secs(120);

/// What travels on the wire. Versioned so a later format can coexist with queued jobs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Envelope {
    pub v: u8,
    pub kind: String,
    #[serde(default)]
    pub keys: Vec<String>,
    #[serde(default)]
    pub attempt: u32,
}

impl Envelope {
    pub fn of(job: &Job) -> Self {
        match job {
            Job::ReleaseMedia { keys } => Self {
                v: 1,
                kind: job.kind().to_owned(),
                keys: keys.iter().map(|k| k.as_str().to_owned()).collect(),
                attempt: 0,
            },
        }
    }

    /// The job, or `None` for anything this version does not understand (parked, not run).
    pub fn job(&self) -> Option<Job> {
        if self.v != 1 {
            return None;
        }
        match self.kind.as_str() {
            "release_media" => {
                let keys = self
                    .keys
                    .iter()
                    .map(|k| MediaKey::parse(k).map(|(key, _)| key))
                    .collect::<Option<Vec<_>>>()?;
                Some(Job::ReleaseMedia { keys })
            }
            _ => None,
        }
    }
}

/// Where a job goes after a failed run.
pub fn after_failure(attempt: u32) -> &'static str {
    if attempt + 1 >= MAX_ATTEMPTS {
        FAILED_QUEUE
    } else {
        RETRY_QUEUE
    }
}

#[derive(Clone)]
pub struct RabbitJobs {
    publisher: Arc<RwLock<Option<Channel>>>,
}

impl std::fmt::Debug for RabbitJobs {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RabbitJobs").finish_non_exhaustive()
    }
}

fn infra(context: &'static str, e: impl std::fmt::Display) -> InfraError {
    InfraError::new(context, e.to_string())
}

fn persistent() -> BasicProperties {
    BasicProperties::default()
        .with_delivery_mode(2)
        .with_content_type("application/json".into())
}

async fn declare(channel: &Channel, retry_delay: Duration) -> lapin::Result<()> {
    let durable = QueueDeclareOptions {
        durable: true,
        ..QueueDeclareOptions::default()
    };
    channel
        .queue_declare(QUEUE.into(), durable, FieldTable::default())
        .await?;
    let mut retry = FieldTable::default();
    let delay_ms = i32::try_from(retry_delay.as_millis()).unwrap_or(i32::MAX);
    retry.insert("x-message-ttl".into(), AMQPValue::LongInt(delay_ms));
    retry.insert(
        "x-dead-letter-exchange".into(),
        AMQPValue::LongString("".into()),
    );
    retry.insert(
        "x-dead-letter-routing-key".into(),
        AMQPValue::LongString(QUEUE.into()),
    );
    channel
        .queue_declare(RETRY_QUEUE.into(), durable, retry)
        .await?;
    channel
        .queue_declare(FAILED_QUEUE.into(), durable, FieldTable::default())
        .await?;
    Ok(())
}

/// Publishes and waits for the broker's confirm.
async fn publish(channel: &Channel, queue: &str, body: &[u8]) -> Result<(), InfraError> {
    let confirm = tokio::time::timeout(PUBLISH_TIMEOUT, async {
        channel
            .basic_publish(
                "".into(),
                queue.into(),
                BasicPublishOptions::default(),
                body,
                persistent(),
            )
            .await?
            .await
    })
    .await
    .map_err(|_| infra("job publish", "timed out"))?
    .map_err(|e| infra("job publish", e))?;
    if confirm.is_ack() {
        Ok(())
    } else {
        Err(infra("job publish", "broker did not confirm"))
    }
}

impl RabbitJobs {
    /// Connects in the background and keeps reconnecting; consumes with `handler`.
    pub fn start(url: String, handler: Arc<dyn JobHandler>) -> Self {
        Self::start_with(url, handler, RETRY_DELAY)
    }

    /// As [`start`](Self::start) with another retry delay (tests). The delay is part of the
    /// retry queue's declaration, so one broker must always be given the same value.
    pub fn start_with(url: String, handler: Arc<dyn JobHandler>, retry_delay: Duration) -> Self {
        let jobs = Self {
            publisher: Arc::new(RwLock::new(None)),
        };
        let slot = jobs.publisher.clone();
        tokio::spawn(async move {
            loop {
                match run_once(&url, &slot, handler.clone(), retry_delay).await {
                    Ok(()) => tracing::warn!("job queue consumer stopped; reconnecting"),
                    Err(e) => tracing::warn!(error = %e, "job queue unavailable; retrying"),
                }
                *slot.write().await = None;
                tokio::time::sleep(RECONNECT).await;
            }
        });
        jobs
    }

    /// True once a connection is up (tests, health).
    pub async fn connected(&self) -> bool {
        self.publisher.read().await.is_some()
    }
}

/// One connection's life: declare, publish channel, consume until the connection drops.
async fn run_once(
    url: &str,
    slot: &RwLock<Option<Channel>>,
    handler: Arc<dyn JobHandler>,
    retry_delay: Duration,
) -> lapin::Result<()> {
    let connection = Connection::connect(url, ConnectionProperties::default()).await?;
    let publisher = connection.create_channel().await?;
    publisher
        .confirm_select(ConfirmSelectOptions::default())
        .await?;
    declare(&publisher, retry_delay).await?;
    let consumer_channel = connection.create_channel().await?;
    consumer_channel
        .confirm_select(ConfirmSelectOptions::default())
        .await?;
    consumer_channel
        .basic_qos(4, BasicQosOptions::default())
        .await?;
    let mut consumer = consumer_channel
        .basic_consume(
            QUEUE.into(),
            "portfolio-api".into(),
            BasicConsumeOptions::default(),
            FieldTable::default(),
        )
        .await?;
    *slot.write().await = Some(publisher);
    tracing::info!("job queue connected");

    while let Some(delivery) = consumer.next().await {
        let delivery = delivery?;
        let envelope: Option<Envelope> = serde_json::from_slice(&delivery.data).ok();
        let Some((envelope, job)) = envelope.and_then(|e| e.job().map(|j| (e, j))) else {
            tracing::error!("unreadable job parked in {FAILED_QUEUE}");
            if publish(&consumer_channel, FAILED_QUEUE, &delivery.data)
                .await
                .is_ok()
            {
                delivery.ack(BasicAckOptions::default()).await?;
            } else {
                delivery
                    .nack(BasicNackOptions {
                        requeue: true,
                        ..BasicNackOptions::default()
                    })
                    .await?;
            }
            continue;
        };
        let outcome = match tokio::time::timeout(JOB_TIMEOUT, handler.handle(&job)).await {
            Ok(result) => result.map_err(|e| e.to_string()),
            Err(_) => Err("timed out".to_owned()),
        };
        match outcome {
            Ok(()) => {
                tracing::info!(kind = job.kind(), attempt = envelope.attempt, "job done");
                delivery.ack(BasicAckOptions::default()).await?;
            }
            Err(error) => {
                let target = after_failure(envelope.attempt);
                let next = Envelope {
                    attempt: envelope.attempt + 1,
                    ..envelope.clone()
                };
                let body = serde_json::to_vec(&next).unwrap_or_default();
                tracing::warn!(kind = job.kind(), attempt = next.attempt, %error, to = target, "job failed");
                if publish(&consumer_channel, target, &body).await.is_ok() {
                    delivery.ack(BasicAckOptions::default()).await?;
                } else {
                    delivery
                        .nack(BasicNackOptions {
                            requeue: true,
                            ..BasicNackOptions::default()
                        })
                        .await?;
                }
            }
        }
    }
    Ok(())
}

#[async_trait::async_trait]
impl JobQueue for RabbitJobs {
    async fn enqueue(&self, job: &Job) -> Result<(), InfraError> {
        let channel = self
            .publisher
            .read()
            .await
            .clone()
            .ok_or_else(|| infra("job queue", "not connected"))?;
        let body = serde_json::to_vec(&Envelope::of(job)).map_err(|e| infra("job encode", e))?;
        publish(&channel, QUEUE, &body).await?;
        tracing::info!(kind = job.kind(), "job queued");
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key() -> MediaKey {
        MediaKey::parse("blog/2026/12/0123456789abcdef0123456789abcdef.png")
            .expect("key")
            .0
    }

    #[test]
    fn envelopes_round_trip_and_reject_what_they_do_not_know() {
        let job = Job::ReleaseMedia { keys: vec![key()] };
        let env = Envelope::of(&job);
        let wire = serde_json::to_vec(&env).unwrap();
        let back: Envelope = serde_json::from_slice(&wire).unwrap();
        assert_eq!(back.job(), Some(job));
        assert_eq!(back.attempt, 0);

        let unknown = Envelope {
            kind: "launch_rockets".into(),
            ..env.clone()
        };
        assert_eq!(unknown.job(), None);
        let newer = Envelope {
            v: 2,
            ..env.clone()
        };
        assert_eq!(newer.job(), None);
        let bad_key = Envelope {
            keys: vec!["../../etc/passwd".into()],
            ..env
        };
        assert_eq!(bad_key.job(), None, "keys are validated like request input");
    }

    #[test]
    fn failures_retry_four_times_then_park() {
        assert_eq!(after_failure(0), RETRY_QUEUE);
        assert_eq!(after_failure(3), RETRY_QUEUE);
        assert_eq!(after_failure(4), FAILED_QUEUE);
        assert_eq!(after_failure(9), FAILED_QUEUE);
    }
}
