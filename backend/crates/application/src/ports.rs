//! Ports: what the use cases need from the outside world.

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use portfolio_domain::{Role, User, UserId};

use crate::error::InfraError;

/// A user together with the stored password hash (only for authentication).
#[derive(Debug, Clone)]
pub struct UserCredentials {
    pub user: User,
    pub password_hash: String,
}

/// Which unique column a new account collided with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UniqueField {
    Email,
    Username,
}

#[derive(Debug, thiserror::Error)]
pub enum InsertUserError {
    #[error("{0:?} already taken")]
    Duplicate(UniqueField),
    #[error(transparent)]
    Infra(#[from] InfraError),
}

#[async_trait]
pub trait UserRepository: Send + Sync {
    async fn find_credentials_by_email(
        &self,
        email: &str,
    ) -> Result<Option<UserCredentials>, InfraError>;
    async fn find_credentials_by_id(
        &self,
        id: UserId,
    ) -> Result<Option<UserCredentials>, InfraError>;
    async fn find_by_id(&self, id: UserId) -> Result<Option<User>, InfraError>;
    async fn insert(&self, user: &User, password_hash: &str) -> Result<(), InsertUserError>;
    async fn update_password_hash(&self, id: UserId, password_hash: &str)
        -> Result<(), InfraError>;
}

/// Result of checking a password against a stored hash.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PasswordCheck {
    Valid { needs_rehash: bool },
    Invalid,
}

#[async_trait]
pub trait PasswordHasher: Send + Sync {
    async fn hash(&self, password: &str) -> Result<String, InfraError>;
    async fn verify(&self, password: &str, stored_hash: &str) -> Result<PasswordCheck, InfraError>;
    /// Burn the same time as a real check, so unknown e-mails cannot be told apart by timing.
    async fn verify_dummy(&self, password: &str);
}

/// What a valid session token proves.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Session {
    pub user_id: UserId,
    pub role: Role,
    pub expires_at: DateTime<Utc>,
}

pub trait TokenService: Send + Sync {
    fn issue(&self, user: &User) -> Result<(String, Session), InfraError>;
    fn verify(&self, token: &str) -> Option<Session>;
}

pub trait Clock: Send + Sync {
    fn now(&self) -> DateTime<Utc>;
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now(&self) -> DateTime<Utc> {
        Utc::now()
    }
}
