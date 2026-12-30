use portfolio_domain::FieldErrors;

/// A failure in an adapter (database, hasher, token signer). Details are logged, never shown.
#[derive(Debug, thiserror::Error)]
#[error("{context}: {source}")]
pub struct InfraError {
    pub context: &'static str,
    #[source]
    pub source: Box<dyn std::error::Error + Send + Sync>,
}

impl InfraError {
    pub fn new(
        context: &'static str,
        source: impl Into<Box<dyn std::error::Error + Send + Sync>>,
    ) -> Self {
        Self {
            context,
            source: source.into(),
        }
    }
}

/// Why signing in through an identity provider did not work. Shown to the user as a short code.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OAuthFailure {
    /// The provider is not configured in this environment.
    NotConfigured,
    /// State/PKCE missing or mismatched: the flow was not started here, or the cookie expired.
    InvalidState,
    /// The provider refused the code, or the user cancelled.
    Rejected,
    /// The provider has not verified this e-mail address.
    UnverifiedEmail,
    /// The provider account is already linked to another user.
    AlreadyLinked,
    /// A password account already uses this e-mail. Linking it here would let whoever
    /// registered that address first (unverified) share the account, so the owner must
    /// sign in with the password and link the provider from the account page.
    EmailInUse,
}

impl OAuthFailure {
    pub fn code(self) -> &'static str {
        match self {
            OAuthFailure::NotConfigured => "oauth_not_configured",
            OAuthFailure::InvalidState => "oauth_state",
            OAuthFailure::Rejected => "oauth_rejected",
            OAuthFailure::UnverifiedEmail => "oauth_unverified_email",
            OAuthFailure::AlreadyLinked => "oauth_already_linked",
            OAuthFailure::EmailInUse => "oauth_email_in_use",
        }
    }
}

/// Every outcome a use case can report to its caller.
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("invalid input: {0}")]
    Validation(FieldErrors),
    #[error("conflict: {0}")]
    Conflict(FieldErrors),
    #[error("email or password is incorrect")]
    InvalidCredentials,
    #[error("not signed in")]
    Unauthenticated,
    #[error("not allowed")]
    Forbidden,
    #[error("not found")]
    NotFound,
    #[error("sign-in with provider failed: {0:?}")]
    OAuth(OAuthFailure),
    /// A feature whose backing service is not configured here (e.g. no media bucket).
    #[error("unavailable: {0}")]
    Unavailable(&'static str),
    /// Too many requests from one person in a short time (429).
    #[error("rate limited: {0}")]
    RateLimited(&'static str),
    #[error(transparent)]
    Infra(#[from] InfraError),
}

#[cfg(test)]
mod tests {
    use super::OAuthFailure;

    #[test]
    fn oauth_failures_have_the_codes_the_web_app_expects() {
        let codes = [
            (OAuthFailure::NotConfigured, "oauth_not_configured"),
            (OAuthFailure::InvalidState, "oauth_state"),
            (OAuthFailure::Rejected, "oauth_rejected"),
            (OAuthFailure::UnverifiedEmail, "oauth_unverified_email"),
            (OAuthFailure::AlreadyLinked, "oauth_already_linked"),
            (OAuthFailure::EmailInUse, "oauth_email_in_use"),
        ];
        for (failure, code) in codes {
            assert_eq!(failure.code(), code);
        }
    }
}
