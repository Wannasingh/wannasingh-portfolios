//! HTTP layer: routes, extractors, error mapping. Business rules live in the application crate.

#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used))]

pub mod cache;
pub mod error;
pub mod extract;
pub mod routes;
pub mod session;
pub mod state;
pub mod throttle;

pub use routes::router;
pub use state::AppState;
