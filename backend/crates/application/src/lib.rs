//! Application layer: use cases, and the ports (traits) they call.
//! Infrastructure implements the ports; the API layer only talks to use cases.

#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used))]

pub mod auth;
pub mod blog;
pub mod cache;
pub mod error;
pub mod jobs;
pub mod media;
pub mod messages;
pub mod moderation;
pub mod notifications;
pub mod ports;
#[cfg(test)]
mod test_support;

pub use error::{AppError, InfraError, OAuthFailure};
