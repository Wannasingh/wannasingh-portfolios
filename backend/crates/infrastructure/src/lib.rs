//! Infrastructure layer: the adapters behind the application ports.

#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used))]

pub mod blog_repository;
pub mod config;
pub mod db;
pub mod google;
pub mod messaging_repository;
pub mod moderation_repository;
pub mod password;
mod procedure;
pub mod r2;
pub mod rabbit_jobs;
pub mod redis_cache;
pub mod token;
pub mod user_repository;

pub use blog_repository::MariaDbBlogRepository;
pub use config::{Config, ConfigError};
pub use db::Database;
pub use google::{GoogleConfig, GoogleOAuth};
pub use messaging_repository::MariaDbMessagingRepository;
pub use moderation_repository::MariaDbModerationRepository;
pub use password::Argon2Hasher;
pub use r2::{R2Config, R2Storage};
pub use rabbit_jobs::RabbitJobs;
pub use redis_cache::RedisCache;
pub use token::JwtTokens;
pub use user_repository::MariaDbUserRepository;
