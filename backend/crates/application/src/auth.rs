//! Authentication use cases: register, log in, current user, change password.

use std::sync::Arc;

use portfolio_domain::{Email, FieldErrors, NewUser, Password, User, UserId};

use crate::error::AppError;
use crate::ports::{
    Clock, InsertUserError, PasswordCheck, PasswordHasher, Session, TokenService, UniqueField,
    UserRepository,
};

/// A signed-in result: the account plus the session token to hand to the client.
#[derive(Debug, Clone)]
pub struct Authenticated {
    pub user: User,
    pub token: String,
    pub session: Session,
}

pub struct RegisterInput<'a> {
    pub name: &'a str,
    pub username: &'a str,
    pub email: &'a str,
    pub password: &'a str,
}

pub struct ChangePasswordInput<'a> {
    pub current_password: &'a str,
    pub new_password: &'a str,
}

#[derive(Clone)]
pub struct AuthService {
    users: Arc<dyn UserRepository>,
    hasher: Arc<dyn PasswordHasher>,
    tokens: Arc<dyn TokenService>,
    clock: Arc<dyn Clock>,
}

impl AuthService {
    pub fn new(
        users: Arc<dyn UserRepository>,
        hasher: Arc<dyn PasswordHasher>,
        tokens: Arc<dyn TokenService>,
        clock: Arc<dyn Clock>,
    ) -> Self {
        Self {
            users,
            hasher,
            tokens,
            clock,
        }
    }

    pub async fn register(&self, input: RegisterInput<'_>) -> Result<Authenticated, AppError> {
        let new_user = NewUser::parse(input.name, input.username, input.email, input.password)
            .map_err(AppError::Validation)?;
        let (user, password) = new_user.into_user(UserId::new(), self.clock.now());
        let hash = self.hasher.hash(password.expose()).await?;

        match self.users.insert(&user, &hash).await {
            Ok(()) => {}
            Err(InsertUserError::Duplicate(UniqueField::Email)) => {
                return Err(AppError::Conflict(FieldErrors::single(
                    "email",
                    "An account with this email already exists",
                )));
            }
            Err(InsertUserError::Duplicate(UniqueField::Username)) => {
                return Err(AppError::Conflict(FieldErrors::single(
                    "username",
                    "This username is taken",
                )));
            }
            Err(InsertUserError::Infra(e)) => return Err(e.into()),
        }

        tracing::info!(user_id = %user.id, "account registered");
        self.authenticated(user)
    }

    pub async fn login(&self, email: &str, password: &str) -> Result<Authenticated, AppError> {
        // A malformed e-mail cannot match an account; answer exactly like a wrong password.
        let Ok(email) = Email::parse(email) else {
            self.hasher.verify_dummy(password).await;
            return Err(AppError::InvalidCredentials);
        };

        let Some(credentials) = self.users.find_credentials_by_email(email.as_str()).await? else {
            self.hasher.verify_dummy(password).await;
            return Err(AppError::InvalidCredentials);
        };

        match self
            .hasher
            .verify(password, &credentials.password_hash)
            .await?
        {
            PasswordCheck::Invalid => Err(AppError::InvalidCredentials),
            PasswordCheck::Valid { needs_rehash } => {
                if needs_rehash {
                    self.upgrade_hash(credentials.user.id, password).await;
                }
                self.authenticated(credentials.user)
            }
        }
    }

    /// The account behind a session token, if the token is valid and the account still exists.
    pub async fn current_user(&self, token: &str) -> Result<User, AppError> {
        let session = self.tokens.verify(token).ok_or(AppError::Unauthenticated)?;
        self.users
            .find_by_id(session.user_id)
            .await?
            .ok_or(AppError::Unauthenticated)
    }

    pub fn session(&self, token: &str) -> Option<Session> {
        self.tokens.verify(token)
    }

    pub async fn change_password(
        &self,
        user_id: UserId,
        input: ChangePasswordInput<'_>,
    ) -> Result<(), AppError> {
        let new_password = Password::parse(input.new_password)
            .map_err(|m| AppError::Validation(FieldErrors::single("new_password", m)))?;
        if input.current_password == new_password.expose() {
            return Err(AppError::Validation(FieldErrors::single(
                "new_password",
                "Choose a password different from the current one",
            )));
        }

        let credentials = self
            .users
            .find_credentials_by_id(user_id)
            .await?
            .ok_or(AppError::Unauthenticated)?;

        if self
            .hasher
            .verify(input.current_password, &credentials.password_hash)
            .await?
            == PasswordCheck::Invalid
        {
            return Err(AppError::Validation(FieldErrors::single(
                "current_password",
                "Current password is incorrect",
            )));
        }

        let hash = self.hasher.hash(new_password.expose()).await?;
        self.users.update_password_hash(user_id, &hash).await?;
        tracing::info!(user_id = %user_id, "password changed");
        Ok(())
    }

    fn authenticated(&self, user: User) -> Result<Authenticated, AppError> {
        let (token, session) = self.tokens.issue(&user)?;
        Ok(Authenticated {
            user,
            token,
            session,
        })
    }

    /// Re-hash a legacy password with the current algorithm. Failure is logged, not fatal.
    async fn upgrade_hash(&self, user_id: UserId, password: &str) {
        let result = async {
            let hash = self.hasher.hash(password).await?;
            self.users.update_password_hash(user_id, &hash).await
        }
        .await;
        match result {
            Ok(()) => tracing::info!(user_id = %user_id, "password hash upgraded"),
            Err(e) => {
                tracing::warn!(user_id = %user_id, error = %e, "password hash upgrade failed")
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use async_trait::async_trait;
    use chrono::{DateTime, Duration, TimeZone, Utc};
    use portfolio_domain::Role;

    use super::*;
    use crate::error::InfraError;
    use crate::ports::UserCredentials;

    #[derive(Default)]
    struct MemoryUsers(Mutex<HashMap<UserId, UserCredentials>>);

    impl MemoryUsers {
        fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<UserId, UserCredentials>> {
            self.0
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
        }
    }

    #[async_trait]
    impl UserRepository for MemoryUsers {
        async fn find_credentials_by_email(
            &self,
            email: &str,
        ) -> Result<Option<UserCredentials>, InfraError> {
            Ok(self
                .lock()
                .values()
                .find(|c| c.user.email.as_str() == email)
                .cloned())
        }
        async fn find_credentials_by_id(
            &self,
            id: UserId,
        ) -> Result<Option<UserCredentials>, InfraError> {
            Ok(self.lock().get(&id).cloned())
        }
        async fn find_by_id(&self, id: UserId) -> Result<Option<User>, InfraError> {
            Ok(self.lock().get(&id).map(|c| c.user.clone()))
        }
        async fn insert(&self, user: &User, password_hash: &str) -> Result<(), InsertUserError> {
            let mut users = self.lock();
            if users.values().any(|c| c.user.email == user.email) {
                return Err(InsertUserError::Duplicate(UniqueField::Email));
            }
            if users.values().any(|c| c.user.username == user.username) {
                return Err(InsertUserError::Duplicate(UniqueField::Username));
            }
            users.insert(
                user.id,
                UserCredentials {
                    user: user.clone(),
                    password_hash: password_hash.to_owned(),
                },
            );
            Ok(())
        }
        async fn update_password_hash(
            &self,
            id: UserId,
            password_hash: &str,
        ) -> Result<(), InfraError> {
            if let Some(c) = self.lock().get_mut(&id) {
                c.password_hash = password_hash.to_owned();
            }
            Ok(())
        }
    }

    /// "hash" = "new:" + password; "legacy:" + password verifies but asks for a rehash.
    struct FakeHasher;

    #[async_trait]
    impl PasswordHasher for FakeHasher {
        async fn hash(&self, password: &str) -> Result<String, InfraError> {
            Ok(format!("new:{password}"))
        }
        async fn verify(&self, password: &str, stored: &str) -> Result<PasswordCheck, InfraError> {
            Ok(if stored == format!("new:{password}") {
                PasswordCheck::Valid {
                    needs_rehash: false,
                }
            } else if stored == format!("legacy:{password}") {
                PasswordCheck::Valid { needs_rehash: true }
            } else {
                PasswordCheck::Invalid
            })
        }
        async fn verify_dummy(&self, _password: &str) {}
    }

    struct FakeTokens;

    impl TokenService for FakeTokens {
        fn issue(&self, user: &User) -> Result<(String, Session), InfraError> {
            let session = Session {
                user_id: user.id,
                role: user.role,
                expires_at: now() + Duration::days(7),
            };
            Ok((format!("token:{}", user.id), session))
        }
        fn verify(&self, token: &str) -> Option<Session> {
            let id = token.strip_prefix("token:")?.parse().ok()?;
            Some(Session {
                user_id: id,
                role: Role::User,
                expires_at: now() + Duration::days(7),
            })
        }
    }

    struct FixedClock;
    impl Clock for FixedClock {
        fn now(&self) -> DateTime<Utc> {
            now()
        }
    }

    fn now() -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 29, 12, 0, 0)
            .single()
            .unwrap_or_default()
    }

    fn service() -> (AuthService, Arc<MemoryUsers>) {
        let users = Arc::new(MemoryUsers::default());
        let service = AuthService::new(
            users.clone(),
            Arc::new(FakeHasher),
            Arc::new(FakeTokens),
            Arc::new(FixedClock),
        );
        (service, users)
    }

    fn ann() -> RegisterInput<'static> {
        RegisterInput {
            name: "Ann",
            username: "ann",
            email: "Ann@Example.com",
            password: "correct horse",
        }
    }

    #[tokio::test]
    async fn register_then_login_and_resolve_session() {
        let (auth, _) = service();
        let registered = auth.register(ann()).await.expect("register");
        assert_eq!(registered.user.email.as_str(), "ann@example.com");

        let logged_in = auth
            .login("ANN@example.com", "correct horse")
            .await
            .expect("login");
        let me = auth.current_user(&logged_in.token).await.expect("me");
        assert_eq!(me.id, registered.user.id);
    }

    #[tokio::test]
    async fn duplicate_email_and_username_are_conflicts() {
        let (auth, _) = service();
        auth.register(ann()).await.expect("first");
        let err = auth.register(ann()).await.expect_err("duplicate");
        assert!(matches!(err, AppError::Conflict(f) if f.iter().any(|(k, _)| k == "email")));

        let err = auth
            .register(RegisterInput {
                email: "other@example.com",
                ..ann()
            })
            .await
            .expect_err("duplicate username");
        assert!(matches!(err, AppError::Conflict(f) if f.iter().any(|(k, _)| k == "username")));
    }

    #[tokio::test]
    async fn wrong_password_unknown_email_and_bad_email_look_the_same() {
        let (auth, _) = service();
        auth.register(ann()).await.expect("register");
        for (email, password) in [
            ("ann@example.com", "wrong pass"),
            ("nobody@example.com", "x"),
            ("not-an-email", "x"),
        ] {
            assert!(matches!(
                auth.login(email, password).await,
                Err(AppError::InvalidCredentials)
            ));
        }
    }

    #[tokio::test]
    async fn legacy_hash_is_upgraded_on_login() {
        let (auth, users) = service();
        let user = auth.register(ann()).await.expect("register").user;
        users
            .update_password_hash(user.id, "legacy:correct horse")
            .await
            .expect("set legacy");
        auth.login("ann@example.com", "correct horse")
            .await
            .expect("login");
        let stored = users
            .find_credentials_by_id(user.id)
            .await
            .expect("read")
            .expect("exists");
        assert_eq!(stored.password_hash, "new:correct horse");
    }

    #[tokio::test]
    async fn change_password_checks_the_current_one() {
        let (auth, _) = service();
        let user = auth.register(ann()).await.expect("register").user;

        let wrong = ChangePasswordInput {
            current_password: "nope",
            new_password: "brand new secret",
        };
        assert!(matches!(
            auth.change_password(user.id, wrong).await,
            Err(AppError::Validation(_))
        ));

        let right = ChangePasswordInput {
            current_password: "correct horse",
            new_password: "brand new secret",
        };
        auth.change_password(user.id, right).await.expect("changed");
        auth.login("ann@example.com", "brand new secret")
            .await
            .expect("new password works");
        assert!(auth
            .login("ann@example.com", "correct horse")
            .await
            .is_err());
    }

    #[tokio::test]
    async fn invalid_token_is_unauthenticated() {
        let (auth, _) = service();
        assert!(matches!(
            auth.current_user("garbage").await,
            Err(AppError::Unauthenticated)
        ));
    }
}
