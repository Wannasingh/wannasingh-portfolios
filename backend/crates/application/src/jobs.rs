//! PF-11: background jobs. Work that should not hold up a request, and should be retried
//! when it fails, is described as a [`Job`], handed to a [`JobQueue`] and run later by a
//! [`JobHandler`]. Without a queue (or when it refuses the job) the caller runs it at once,
//! which is what happened before the queue existed.

use portfolio_domain::media::MediaKey;

use crate::error::{AppError, InfraError};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Job {
    /// Uploads an edited or deleted post stopped using. Each key is deleted from storage
    /// unless something still references it (checked when the job runs).
    ReleaseMedia { keys: Vec<MediaKey> },
}

impl Job {
    pub fn kind(&self) -> &'static str {
        match self {
            Job::ReleaseMedia { .. } => "release_media",
        }
    }
}

#[async_trait::async_trait]
pub trait JobQueue: Send + Sync {
    /// Durably accepted (the broker confirmed it), or an error: the caller then runs the job.
    async fn enqueue(&self, job: &Job) -> Result<(), InfraError>;
}

#[async_trait::async_trait]
pub trait JobHandler: Send + Sync {
    /// Runs a job. Must be safe to run again (an error means the queue retries it).
    async fn handle(&self, job: &Job) -> Result<(), AppError>;
}
