//! Account use cases: register, log in (password or identity provider), current
//! account, change password, edit profile.

use std::sync::Arc;

use portfolio_domain::{
    Email, FieldErrors, NewUser, Password, ProfileUpdate, Role, User, UserId, Username,
};

use crate::error::{AppError, OAuthFailure};
use crate::ports::{
    Clock, InsertUserError, LinkIdentityError, OAuthError, OAuthProfile, OAuthProvider, OAuthStart,
    PasswordCheck, PasswordHasher, Provider, Session, TokenService, UniqueField, UserRepository,
};

/// How many numbered usernames to try when the suggested one is taken.
const USERNAME_ATTEMPTS: u32 = 20;

/// An account as its owner sees it.
#[derive(Debug, Clone)]
pub struct Account {
    pub user: User,
    pub has_password: bool,
    pub providers: Vec<Provider>,
}

/// A signed-in result: the account plus the session token to hand to the client.
#[derive(Debug, Clone)]
pub struct Authenticated {
    pub account: Account,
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
    /// Ignored (may be empty) when the account has no password yet.
    pub current_password: &'a str,
    pub new_password: &'a str,
}

#[derive(Clone)]
pub struct AuthService {
    users: Arc<dyn UserRepository>,
    hasher: Arc<dyn PasswordHasher>,
    tokens: Arc<dyn TokenService>,
    clock: Arc<dyn Clock>,
    google: Option<Arc<dyn OAuthProvider>>,
    /// Lower-case e-mails that become admins when they sign in with a provider that
    /// verified them (Infisical `ADMIN_EMAILS`). Password sign-ups never qualify:
    /// their e-mail is not verified.
    admin_emails: Vec<String>,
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
            google: None,
            admin_emails: Vec::new(),
        }
    }

    /// Enable "Continue with Google".
    pub fn with_google(mut self, google: Arc<dyn OAuthProvider>) -> Self {
        self.google = Some(google);
        self
    }

    pub fn with_admin_emails(mut self, emails: impl IntoIterator<Item = String>) -> Self {
        self.admin_emails = emails
            .into_iter()
            .map(|e| e.trim().to_lowercase())
            .filter(|e| !e.is_empty())
            .collect();
        self
    }

    /// Grants admin to a listed, provider-verified e-mail. Never demotes anyone.
    async fn promote_if_listed(
        &self,
        user_id: UserId,
        profile: &OAuthProfile,
    ) -> Result<(), AppError> {
        let listed = profile.email_verified
            && self
                .admin_emails
                .contains(&profile.email.trim().to_lowercase());
        if !listed {
            return Ok(());
        }
        let account = self.account(user_id).await?;
        if account.user.role != Role::Admin {
            self.users.set_role(user_id, Role::Admin).await?;
            tracing::warn!(user_id = %user_id, "granted admin from ADMIN_EMAILS");
        }
        Ok(())
    }

    pub fn google_enabled(&self) -> bool {
        self.google.is_some()
    }

    // ---- password accounts -------------------------------------------------------------

    pub async fn register(&self, input: RegisterInput<'_>) -> Result<Authenticated, AppError> {
        let new_user = NewUser::parse(input.name, input.username, input.email, input.password)
            .map_err(AppError::Validation)?;
        let (user, password) = new_user.into_user(UserId::new(), self.clock.now());
        let hash = self.hasher.hash(password.expose()).await?;

        match self.users.insert(&user, Some(&hash)).await {
            Ok(()) => {}
            Err(InsertUserError::Duplicate(field)) => return Err(duplicate(field)),
            Err(InsertUserError::Infra(e)) => return Err(e.into()),
        }

        tracing::info!(user_id = %user.id, "account registered");
        self.authenticated(Account {
            user,
            has_password: true,
            providers: Vec::new(),
        })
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
        // An account made with Google has no password to match.
        let Some(stored) = credentials.password_hash.as_deref() else {
            self.hasher.verify_dummy(password).await;
            return Err(AppError::InvalidCredentials);
        };

        match self.hasher.verify(password, stored).await? {
            PasswordCheck::Invalid => Err(AppError::InvalidCredentials),
            PasswordCheck::Valid { needs_rehash } => {
                if needs_rehash {
                    self.upgrade_hash(credentials.user.id, password).await;
                }
                let account = self.account_for(credentials.user, true).await?;
                self.authenticated(account)
            }
        }
    }

    /// The account behind a session token, if the token is valid and the account still exists.
    pub async fn current_account(&self, token: &str) -> Result<Account, AppError> {
        let session = self.tokens.verify(token).ok_or(AppError::Unauthenticated)?;
        self.account(session.user_id).await
    }

    pub fn session(&self, token: &str) -> Option<Session> {
        self.tokens.verify(token)
    }

    /// A verified session with the role as it is *now* in the database, so a promotion or
    /// demotion takes effect on the next request instead of when the cookie expires.
    /// `None` when the token is invalid or the account no longer exists.
    pub async fn live_session(&self, token: &str) -> Result<Option<Session>, AppError> {
        let Some(mut session) = self.tokens.verify(token) else {
            return Ok(None);
        };
        match self.account(session.user_id).await {
            Ok(account) => {
                session.role = account.user.role;
                Ok(Some(session))
            }
            Err(AppError::NotFound | AppError::Unauthenticated) => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// Change the password, or set the first one on an account made with Google.
    pub async fn change_password(
        &self,
        user_id: UserId,
        input: ChangePasswordInput<'_>,
    ) -> Result<(), AppError> {
        let new_password = Password::parse(input.new_password)
            .map_err(|m| AppError::Validation(FieldErrors::single("new_password", m)))?;

        let credentials = self
            .users
            .find_credentials_by_id(user_id)
            .await?
            .ok_or(AppError::Unauthenticated)?;

        if let Some(stored) = credentials.password_hash.as_deref() {
            if input.current_password == new_password.expose() {
                return Err(AppError::Validation(FieldErrors::single(
                    "new_password",
                    "Choose a password different from the current one",
                )));
            }
            if self.hasher.verify(input.current_password, stored).await? == PasswordCheck::Invalid {
                return Err(AppError::Validation(FieldErrors::single(
                    "current_password",
                    "Current password is incorrect",
                )));
            }
        }

        let hash = self.hasher.hash(new_password.expose()).await?;
        self.users.update_password_hash(user_id, &hash).await?;
        tracing::info!(user_id = %user_id, first = credentials.password_hash.is_none(), "password set");
        Ok(())
    }

    pub async fn update_profile(
        &self,
        user_id: UserId,
        name: &str,
        username: &str,
        bio: Option<&str>,
    ) -> Result<Account, AppError> {
        let update = ProfileUpdate::parse(name, username, bio).map_err(AppError::Validation)?;
        match self.users.update_profile(user_id, &update).await {
            Ok(()) => self.account(user_id).await,
            Err(InsertUserError::Duplicate(field)) => Err(duplicate(field)),
            Err(InsertUserError::Infra(e)) => Err(e.into()),
        }
    }

    // ---- identity providers ------------------------------------------------------------

    /// Begin "Continue with Google": the URL to redirect to plus the state/PKCE to keep.
    pub fn google_start(&self) -> Result<OAuthStart, AppError> {
        let google = self
            .google
            .as_ref()
            .ok_or(AppError::OAuth(OAuthFailure::NotConfigured))?;
        Ok(google.start()?)
    }

    /// Finish "Continue with Google". With `signed_in`, link Google to that account;
    /// otherwise sign in the linked account, link by verified e-mail, or create one.
    pub async fn google_finish(
        &self,
        code: &str,
        pkce_verifier: &str,
        signed_in: Option<UserId>,
    ) -> Result<Authenticated, AppError> {
        let google = self
            .google
            .as_ref()
            .ok_or(AppError::OAuth(OAuthFailure::NotConfigured))?;
        let profile = match google.finish(code, pkce_verifier).await {
            Ok(profile) => profile,
            Err(OAuthError::Rejected(reason)) => {
                tracing::warn!(%reason, "google rejected the authorization code");
                return Err(AppError::OAuth(OAuthFailure::Rejected));
            }
            Err(OAuthError::Infra(e)) => return Err(e.into()),
        };
        self.sign_in_with(google.provider(), profile, signed_in)
            .await
    }

    async fn sign_in_with(
        &self,
        provider: Provider,
        profile: OAuthProfile,
        signed_in: Option<UserId>,
    ) -> Result<Authenticated, AppError> {
        let linked = self
            .users
            .find_by_identity(provider, &profile.subject)
            .await?;

        // Linking from the account page.
        if let Some(user_id) = signed_in {
            match linked {
                Some(user) if user.id == user_id => {}
                Some(_) => return Err(AppError::OAuth(OAuthFailure::AlreadyLinked)),
                None => self.link(user_id, provider, &profile).await?,
            }
            let account = self.account(user_id).await?;
            return self.authenticated(account);
        }

        // Returning user.
        if let Some(user) = linked {
            if let Err(e) = self.users.touch_identity(provider, &profile.subject).await {
                tracing::warn!(error = %e, "could not record identity login");
            }
            tracing::info!(user_id = %user.id, provider = provider.as_str(), "signed in with provider");
            self.promote_if_listed(user.id, &profile).await?;
            let account = self.account(user.id).await?;
            return self.authenticated(account);
        }

        // First time with this provider: only trust e-mails the provider has verified.
        if !profile.email_verified {
            return Err(AppError::OAuth(OAuthFailure::UnverifiedEmail));
        }
        let email = Email::parse(&profile.email)
            .map_err(|_| AppError::OAuth(OAuthFailure::UnverifiedEmail))?;

        let user_id = match self.users.find_credentials_by_email(email.as_str()).await? {
            // Pre-account-takeover guard: never attach a provider to a password account
            // nobody proved they own; the owner links it after signing in.
            Some(existing) if existing.password_hash.is_some() => {
                tracing::warn!(user_id = %existing.user.id, "provider e-mail matches a password account; not linking");
                return Err(AppError::OAuth(OAuthFailure::EmailInUse));
            }
            Some(existing) => existing.user.id,
            None => self.create_from_profile(email, &profile).await?,
        };
        self.link(user_id, provider, &profile).await?;
        tracing::info!(user_id = %user_id, provider = provider.as_str(), "identity linked");
        self.promote_if_listed(user_id, &profile).await?;
        let account = self.account(user_id).await?;
        self.authenticated(account)
    }

    async fn link(
        &self,
        user_id: UserId,
        provider: Provider,
        profile: &OAuthProfile,
    ) -> Result<(), AppError> {
        match self
            .users
            .link_identity(user_id, provider, &profile.subject, &profile.email)
            .await
        {
            Ok(()) => Ok(()),
            Err(LinkIdentityError::AlreadyLinked) => {
                Err(AppError::OAuth(OAuthFailure::AlreadyLinked))
            }
            Err(LinkIdentityError::Infra(e)) => Err(e.into()),
        }
    }

    /// A password-less account from the provider profile, with a free username.
    async fn create_from_profile(
        &self,
        email: Email,
        profile: &OAuthProfile,
    ) -> Result<UserId, AppError> {
        let local_part = email.as_str().split('@').next().unwrap_or_default();
        let base = Username::suggest(local_part);
        let name = profile
            .name
            .as_deref()
            .and_then(|n| portfolio_domain::parse_name(n).ok())
            .unwrap_or_else(|| base.as_str().to_owned());
        let picture = profile
            .picture
            .as_deref()
            .filter(|p| p.starts_with("https://") && p.len() <= 1000)
            .map(str::to_owned);

        let mut user = User {
            id: UserId::new(),
            username: base.clone(),
            email,
            name,
            role: Role::User,
            profile_pic: picture,
            bio: None,
            created_at: self.clock.now(),
        };
        for attempt in 0..=USERNAME_ATTEMPTS {
            if attempt > 0 {
                user.username = base.with_suffix(attempt + 1);
            }
            match self.users.insert(&user, None).await {
                Ok(()) => {
                    tracing::info!(user_id = %user.id, "account created from identity provider");
                    return Ok(user.id);
                }
                Err(InsertUserError::Duplicate(UniqueField::Username)) => continue,
                Err(InsertUserError::Duplicate(UniqueField::Email)) => {
                    return Err(duplicate(UniqueField::Email))
                }
                Err(InsertUserError::Infra(e)) => return Err(e.into()),
            }
        }
        Err(AppError::Conflict(FieldErrors::single(
            "username",
            "Could not find a free username",
        )))
    }

    // ---- helpers -----------------------------------------------------------------------

    async fn account(&self, user_id: UserId) -> Result<Account, AppError> {
        let credentials = self
            .users
            .find_credentials_by_id(user_id)
            .await?
            .ok_or(AppError::Unauthenticated)?;
        let has_password = credentials.password_hash.is_some();
        self.account_for(credentials.user, has_password).await
    }

    async fn account_for(&self, user: User, has_password: bool) -> Result<Account, AppError> {
        let providers = self.users.providers_for(user.id).await?;
        Ok(Account {
            user,
            has_password,
            providers,
        })
    }

    fn authenticated(&self, account: Account) -> Result<Authenticated, AppError> {
        let (token, session) = self.tokens.issue(&account.user)?;
        Ok(Authenticated {
            account,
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

fn duplicate(field: UniqueField) -> AppError {
    match field {
        UniqueField::Email => AppError::Conflict(FieldErrors::single(
            "email",
            "An account with this email already exists",
        )),
        UniqueField::Username => {
            AppError::Conflict(FieldErrors::single("username", "This username is taken"))
        }
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use async_trait::async_trait;
    use chrono::{DateTime, Duration, TimeZone, Utc};

    use super::*;
    use crate::error::InfraError;
    use crate::ports::UserCredentials;

    #[derive(Default)]
    struct Store {
        users: HashMap<UserId, UserCredentials>,
        identities: HashMap<(&'static str, String), UserId>,
    }

    #[derive(Default)]
    struct MemoryUsers(Mutex<Store>);

    impl MemoryUsers {
        fn lock(&self) -> std::sync::MutexGuard<'_, Store> {
            self.0
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
        }
        fn count(&self) -> usize {
            self.lock().users.len()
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
                .users
                .values()
                .find(|c| c.user.email.as_str() == email)
                .cloned())
        }
        async fn find_credentials_by_id(
            &self,
            id: UserId,
        ) -> Result<Option<UserCredentials>, InfraError> {
            Ok(self.lock().users.get(&id).cloned())
        }
        async fn insert(
            &self,
            user: &User,
            password_hash: Option<&str>,
        ) -> Result<(), InsertUserError> {
            let mut store = self.lock();
            if store.users.values().any(|c| c.user.email == user.email) {
                return Err(InsertUserError::Duplicate(UniqueField::Email));
            }
            if store
                .users
                .values()
                .any(|c| c.user.username == user.username)
            {
                return Err(InsertUserError::Duplicate(UniqueField::Username));
            }
            store.users.insert(
                user.id,
                UserCredentials {
                    user: user.clone(),
                    password_hash: password_hash.map(str::to_owned),
                },
            );
            Ok(())
        }
        async fn update_password_hash(
            &self,
            id: UserId,
            password_hash: &str,
        ) -> Result<(), InfraError> {
            if let Some(c) = self.lock().users.get_mut(&id) {
                c.password_hash = Some(password_hash.to_owned());
            }
            Ok(())
        }
        async fn update_profile(
            &self,
            id: UserId,
            profile: &ProfileUpdate,
        ) -> Result<(), InsertUserError> {
            let mut store = self.lock();
            if store
                .users
                .values()
                .any(|c| c.user.id != id && c.user.username == profile.username)
            {
                return Err(InsertUserError::Duplicate(UniqueField::Username));
            }
            if let Some(c) = store.users.get_mut(&id) {
                c.user.name.clone_from(&profile.name);
                c.user.username = profile.username.clone();
                c.user.bio.clone_from(&profile.bio);
            }
            Ok(())
        }
        async fn find_by_identity(
            &self,
            provider: Provider,
            subject: &str,
        ) -> Result<Option<User>, InfraError> {
            let store = self.lock();
            Ok(store
                .identities
                .get(&(provider.as_str(), subject.to_owned()))
                .and_then(|id| store.users.get(id))
                .map(|c| c.user.clone()))
        }
        async fn link_identity(
            &self,
            user_id: UserId,
            provider: Provider,
            subject: &str,
            _email: &str,
        ) -> Result<(), LinkIdentityError> {
            let mut store = self.lock();
            let key = (provider.as_str(), subject.to_owned());
            if store.identities.contains_key(&key) {
                return Err(LinkIdentityError::AlreadyLinked);
            }
            store.identities.insert(key, user_id);
            Ok(())
        }
        async fn touch_identity(
            &self,
            _provider: Provider,
            _subject: &str,
        ) -> Result<(), InfraError> {
            Ok(())
        }
        async fn set_role(&self, user_id: UserId, role: Role) -> Result<(), InfraError> {
            if let Some(c) = self.lock().users.get_mut(&user_id) {
                c.user.role = role;
            }
            Ok(())
        }
        async fn providers_for(&self, user_id: UserId) -> Result<Vec<Provider>, InfraError> {
            let store = self.lock();
            Ok(store
                .identities
                .iter()
                .filter(|(_, id)| **id == user_id)
                .filter_map(|((p, _), _)| Provider::parse(p))
                .collect())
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

    /// Accepts code "ok:<sub>:<email>:<verified>" with verifier "v".
    struct FakeGoogle;

    #[async_trait]
    impl OAuthProvider for FakeGoogle {
        fn provider(&self) -> Provider {
            Provider::Google
        }
        fn start(&self) -> Result<OAuthStart, InfraError> {
            Ok(OAuthStart {
                authorize_url: "https://accounts.example/auth".into(),
                state: "s".into(),
                pkce_verifier: "v".into(),
            })
        }
        async fn finish(&self, code: &str, verifier: &str) -> Result<OAuthProfile, OAuthError> {
            let parts: Vec<&str> = code.split(':').collect();
            match (parts.as_slice(), verifier) {
                (["ok", sub, email, verified], "v") => Ok(OAuthProfile {
                    subject: (*sub).into(),
                    email: (*email).into(),
                    email_verified: *verified == "true",
                    name: Some("Google Person".into()),
                    picture: Some("https://lh3.example/p.jpg".into()),
                }),
                _ => Err(OAuthError::Rejected("bad code".into())),
            }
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
        )
        .with_google(Arc::new(FakeGoogle));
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
        assert_eq!(registered.account.user.email.as_str(), "ann@example.com");
        assert!(registered.account.has_password);

        let logged_in = auth
            .login("ANN@example.com", "correct horse")
            .await
            .expect("login");
        let me = auth.current_account(&logged_in.token).await.expect("me");
        assert_eq!(me.user.id, registered.account.user.id);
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
        let user = auth.register(ann()).await.expect("register").account.user;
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
        assert_eq!(stored.password_hash.as_deref(), Some("new:correct horse"));
    }

    #[tokio::test]
    async fn change_password_checks_the_current_one() {
        let (auth, _) = service();
        let user = auth.register(ann()).await.expect("register").account.user;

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
            auth.current_account("garbage").await,
            Err(AppError::Unauthenticated)
        ));
    }

    #[tokio::test]
    async fn profile_update_and_username_conflict() {
        let (auth, _) = service();
        let ann = auth.register(ann()).await.expect("ann").account.user;
        auth.register(RegisterInput {
            name: "Bob",
            username: "bob",
            email: "bob@example.com",
            password: "correct horse",
        })
        .await
        .expect("bob");

        let updated = auth
            .update_profile(ann.id, "Ann B", "ann_b", Some("DBA"))
            .await
            .expect("update");
        assert_eq!(updated.user.username.as_str(), "ann_b");
        assert_eq!(updated.user.bio.as_deref(), Some("DBA"));

        let err = auth
            .update_profile(ann.id, "Ann", "bob", None)
            .await
            .expect_err("taken");
        assert!(matches!(err, AppError::Conflict(_)));
    }

    #[tokio::test]
    async fn google_creates_a_passwordless_account_then_signs_it_in() {
        let (auth, users) = service();
        let first = auth
            .google_finish("ok:g-1:new.person@gmail.com:true", "v", None)
            .await
            .expect("create");
        let account = &first.account;
        assert!(!account.has_password);
        assert_eq!(account.providers, [Provider::Google]);
        assert_eq!(account.user.username.as_str(), "new_person");
        assert_eq!(account.user.name, "Google Person");

        // No password: password login fails; returning via Google finds the same account.
        assert!(auth
            .login("new.person@gmail.com", "anything at all")
            .await
            .is_err());
        let again = auth
            .google_finish("ok:g-1:new.person@gmail.com:true", "v", None)
            .await
            .expect("again");
        assert_eq!(again.account.user.id, account.user.id);
        assert_eq!(users.count(), 1);

        // Setting a first password needs no current password.
        let set = ChangePasswordInput {
            current_password: "",
            new_password: "first password",
        };
        auth.change_password(account.user.id, set)
            .await
            .expect("first password");
        auth.login("new.person@gmail.com", "first password")
            .await
            .expect("now it works");
    }

    #[tokio::test]
    async fn google_never_attaches_itself_to_a_password_account_by_email() {
        let (auth, users) = service();
        let ann = auth.register(ann()).await.expect("ann").account.user;
        let err = auth
            .google_finish("ok:g-ann:ann@example.com:true", "v", None)
            .await
            .expect_err("refused");
        assert!(matches!(err, AppError::OAuth(OAuthFailure::EmailInUse)));

        // The owner signs in with the password and links Google from the account page.
        let linked = auth
            .google_finish("ok:g-ann:ann@example.com:true", "v", Some(ann.id))
            .await
            .expect("link while signed in");
        assert_eq!(linked.account.user.id, ann.id);
        assert_eq!(linked.account.providers, [Provider::Google]);
        let again = auth
            .google_finish("ok:g-ann:ann@example.com:true", "v", None)
            .await
            .expect("returning");
        assert_eq!(again.account.user.id, ann.id);
        assert_eq!(users.count(), 1);
    }

    #[tokio::test]
    async fn live_session_reads_the_current_role_and_drops_deleted_accounts() {
        let (auth, users) = service();
        let signed = auth.register(ann()).await.expect("ann");
        let id = signed.account.user.id;
        // The token says "user" (as if issued before a promotion)...
        assert_eq!(
            auth.session(&signed.token).map(|s| s.role),
            Some(Role::User)
        );
        users.set_role(id, Role::Admin).await.expect("promote");
        // ...but the live session sees the promotion at once, and a demotion too.
        let live = auth
            .live_session(&signed.token)
            .await
            .expect("ok")
            .expect("some");
        assert_eq!(live.role, Role::Admin);
        users.set_role(id, Role::User).await.expect("demote");
        let live = auth
            .live_session(&signed.token)
            .await
            .expect("ok")
            .expect("some");
        assert_eq!(live.role, Role::User);

        users.lock().users.remove(&id);
        assert!(auth
            .live_session(&signed.token)
            .await
            .expect("ok")
            .is_none());
        assert!(auth.live_session("garbage").await.expect("ok").is_none());
    }

    #[tokio::test]
    async fn admin_emails_promote_only_provider_verified_addresses() {
        let (auth, _) = service();
        let auth = auth.with_admin_emails(["Owner@Gmail.com".to_string()]);
        // A password sign-up with the listed address stays a user (its e-mail is unverified).
        let squatter = auth
            .register(RegisterInput {
                name: "Squatter",
                username: "squatter",
                email: "owner@gmail.com",
                password: "correct horse",
            })
            .await
            .expect("register");
        assert_eq!(squatter.account.user.role, Role::User);

        let other = auth
            .google_finish("ok:g-x:someone@gmail.com:true", "v", None)
            .await
            .expect("other");
        assert_eq!(other.account.user.role, Role::User);

        let (auth2, _) = service();
        let auth2 = auth2.with_admin_emails(["owner@gmail.com".to_string()]);
        let owner = auth2
            .google_finish("ok:g-owner:owner@gmail.com:true", "v", None)
            .await
            .expect("owner");
        assert_eq!(owner.account.user.role, Role::Admin);
    }

    #[tokio::test]
    async fn google_refuses_unverified_email_bad_code_and_double_linking() {
        let (auth, _) = service();
        let err = auth
            .google_finish("ok:g-2:x@example.com:false", "v", None)
            .await
            .expect_err("unverified");
        assert!(matches!(
            err,
            AppError::OAuth(OAuthFailure::UnverifiedEmail)
        ));

        let err = auth
            .google_finish("garbage", "v", None)
            .await
            .expect_err("rejected");
        assert!(matches!(err, AppError::OAuth(OAuthFailure::Rejected)));

        let ann = auth.register(ann()).await.expect("ann").account.user;
        auth.google_finish("ok:g-3:someone@gmail.com:true", "v", None)
            .await
            .expect("someone");
        let err = auth
            .google_finish("ok:g-3:someone@gmail.com:true", "v", Some(ann.id))
            .await
            .expect_err("linked elsewhere");
        assert!(matches!(err, AppError::OAuth(OAuthFailure::AlreadyLinked)));
    }

    #[tokio::test]
    async fn google_links_to_the_signed_in_account_even_with_another_email() {
        let (auth, users) = service();
        let ann = auth.register(ann()).await.expect("ann").account.user;
        let linked = auth
            .google_finish("ok:g-4:ann.personal@gmail.com:true", "v", Some(ann.id))
            .await
            .expect("link");
        assert_eq!(linked.account.user.id, ann.id);
        assert_eq!(linked.account.providers, [Provider::Google]);
        assert_eq!(users.count(), 1);
    }

    #[tokio::test]
    async fn colliding_usernames_get_a_number() {
        let (auth, _) = service();
        auth.register(RegisterInput {
            username: "new_person",
            email: "np@example.com",
            ..ann()
        })
        .await
        .expect("taken first");
        let created = auth
            .google_finish("ok:g-5:new.person@gmail.com:true", "v", None)
            .await
            .expect("create");
        assert_eq!(created.account.user.username.as_str(), "new_person_2");
    }

    #[tokio::test]
    async fn google_is_enabled_when_configured() {
        assert!(service().0.google_enabled());
    }

    #[tokio::test]
    async fn relinking_your_own_google_identity_keeps_the_account() {
        let (auth, users) = service();
        let ann = auth.register(ann()).await.expect("ann").account.user;
        auth.google_finish("ok:g-6:ann.p@gmail.com:true", "v", Some(ann.id))
            .await
            .expect("link");
        // Linking the same identity again from the same account is not "linked elsewhere".
        let again = auth
            .google_finish("ok:g-6:ann.p@gmail.com:true", "v", Some(ann.id))
            .await
            .expect("same account again");
        assert_eq!(again.account.user.id, ann.id);
        assert_eq!(again.account.providers, [Provider::Google]);
        assert_eq!(users.count(), 1);
    }

    #[tokio::test]
    async fn a_verified_email_reaches_its_passwordless_account_not_email_in_use() {
        let (auth, users) = service();
        let first = auth
            .google_finish("ok:g-7:sam@gmail.com:true", "v", None)
            .await
            .expect("create");
        // Another identity with the same verified e-mail: the account has no password, so
        // nobody can be locked out by it, and it is not refused as EmailInUse.
        let second = auth
            .google_finish("ok:g-8:sam@gmail.com:true", "v", None)
            .await
            .expect("joins the existing account");
        assert_eq!(second.account.user.id, first.account.user.id);
        assert_eq!(users.count(), 1);
    }

    #[tokio::test]
    async fn only_https_profile_pictures_up_to_1000_chars_are_kept() {
        let (auth, _) = service();
        let at_limit = format!("https://lh3.example/{}", "p".repeat(1000 - 20));
        assert_eq!(at_limit.len(), 1000);
        let too_long = format!("{at_limit}p");
        let cases = [
            ("https://lh3.example/p.jpg", true),
            (at_limit.as_str(), true),
            (too_long.as_str(), false),
            ("http://lh3.example/p.jpg", false),
            ("javascript:alert(1)", false),
        ];
        for (i, (picture, kept)) in cases.into_iter().enumerate() {
            let profile = OAuthProfile {
                subject: format!("g-pic-{i}"),
                email: format!("pic{i}@gmail.com"),
                email_verified: true,
                name: None,
                picture: Some(picture.to_owned()),
            };
            let signed = auth
                .sign_in_with(Provider::Google, profile, None)
                .await
                .expect("create");
            assert_eq!(
                signed.account.user.profile_pic.as_deref(),
                kept.then_some(picture),
                "picture {i}"
            );
        }
    }

    #[tokio::test]
    async fn google_is_optional() {
        let users = Arc::new(MemoryUsers::default());
        let auth = AuthService::new(
            users,
            Arc::new(FakeHasher),
            Arc::new(FakeTokens),
            Arc::new(FixedClock),
        );
        assert!(!auth.google_enabled());
        assert!(matches!(
            auth.google_start(),
            Err(AppError::OAuth(OAuthFailure::NotConfigured))
        ));
    }
}
