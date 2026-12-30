//! Ports: what the use cases need from the outside world.

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use portfolio_domain::{ProfileUpdate, Role, User, UserId};

use crate::error::InfraError;

/// A user together with the stored password hash (only for authentication).
/// `password_hash` is `None` for accounts created through an identity provider.
#[derive(Debug, Clone)]
pub struct UserCredentials {
    pub user: User,
    pub password_hash: Option<String>,
}

/// Which unique column a write collided with.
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

/// Identity providers we accept. Stored as text in `user_identities.provider`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Provider {
    Google,
}

impl Provider {
    pub fn as_str(self) -> &'static str {
        match self {
            Provider::Google => "google",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "google" => Some(Provider::Google),
            _ => None,
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum LinkIdentityError {
    /// This provider account is already linked to some user.
    #[error("identity already linked")]
    AlreadyLinked,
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
    async fn insert(&self, user: &User, password_hash: Option<&str>)
        -> Result<(), InsertUserError>;
    async fn update_password_hash(&self, id: UserId, password_hash: &str)
        -> Result<(), InfraError>;
    async fn update_profile(
        &self,
        id: UserId,
        profile: &ProfileUpdate,
    ) -> Result<(), InsertUserError>;

    async fn find_by_identity(
        &self,
        provider: Provider,
        subject: &str,
    ) -> Result<Option<User>, InfraError>;
    async fn link_identity(
        &self,
        user_id: UserId,
        provider: Provider,
        subject: &str,
        email: &str,
    ) -> Result<(), LinkIdentityError>;
    async fn touch_identity(&self, provider: Provider, subject: &str) -> Result<(), InfraError>;
    async fn providers_for(&self, user_id: UserId) -> Result<Vec<Provider>, InfraError>;
    async fn set_role(&self, user_id: UserId, role: Role) -> Result<(), InfraError>;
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

/// The first half of an authorization-code flow: where to send the browser, and
/// the values the callback must present again (kept by the caller, e.g. in a cookie).
#[derive(Debug, Clone)]
pub struct OAuthStart {
    pub authorize_url: String,
    pub state: String,
    pub pkce_verifier: String,
}

/// What the provider vouches for after a successful exchange.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OAuthProfile {
    pub subject: String,
    pub email: String,
    pub email_verified: bool,
    pub name: Option<String>,
    pub picture: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum OAuthError {
    /// The provider refused the code (expired, reused, wrong verifier).
    #[error("authorization rejected: {0}")]
    Rejected(String),
    #[error(transparent)]
    Infra(#[from] InfraError),
}

#[async_trait]
pub trait OAuthProvider: Send + Sync {
    fn provider(&self) -> Provider;
    fn start(&self) -> Result<OAuthStart, InfraError>;
    async fn finish(&self, code: &str, pkce_verifier: &str) -> Result<OAuthProfile, OAuthError>;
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
