//! Session tokens: HS256 JWTs carried in an HttpOnly cookie.
//! The audience claim keeps them apart from tokens the old Next.js admin signs with the same secret.

use std::str::FromStr;
use std::time::Duration;

use chrono::{DateTime, Utc};
use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use portfolio_application::ports::{Session, TokenService};
use portfolio_application::InfraError;
use portfolio_domain::{Role, User, UserId};
use serde::{Deserialize, Serialize};

const AUDIENCE: &str = "wannasingh-api";
const ISSUER: &str = "wannasingh.dev";

#[derive(Debug, Serialize, Deserialize)]
struct Claims {
    sub: String,
    role: String,
    aud: String,
    iss: String,
    iat: i64,
    exp: i64,
}

pub struct JwtTokens {
    encoding: EncodingKey,
    decoding: DecodingKey,
    validation: Validation,
    ttl: Duration,
}

impl JwtTokens {
    pub fn new(secret: &str, ttl: Duration) -> Self {
        let mut validation = Validation::new(Algorithm::HS256);
        validation.set_audience(&[AUDIENCE]);
        validation.set_issuer(&[ISSUER]);
        validation.set_required_spec_claims(&["exp", "sub", "aud", "iss"]);
        validation.leeway = 30;
        Self {
            encoding: EncodingKey::from_secret(secret.as_bytes()),
            decoding: DecodingKey::from_secret(secret.as_bytes()),
            validation,
            ttl,
        }
    }

    fn issue_at(&self, user: &User, now: DateTime<Utc>) -> Result<(String, Session), InfraError> {
        let ttl =
            chrono::Duration::from_std(self.ttl).map_err(|e| InfraError::new("session ttl", e))?;
        let expires_at = now + ttl;
        let claims = Claims {
            sub: user.id.to_string(),
            role: user.role.as_str().to_owned(),
            aud: AUDIENCE.to_owned(),
            iss: ISSUER.to_owned(),
            iat: now.timestamp(),
            exp: expires_at.timestamp(),
        };
        let token = encode(&Header::new(Algorithm::HS256), &claims, &self.encoding)
            .map_err(|e| InfraError::new("jwt encode", e))?;
        Ok((
            token,
            Session {
                user_id: user.id,
                role: user.role,
                expires_at,
            },
        ))
    }
}

impl TokenService for JwtTokens {
    fn issue(&self, user: &User) -> Result<(String, Session), InfraError> {
        self.issue_at(user, Utc::now())
    }

    fn verify(&self, token: &str) -> Option<Session> {
        let data = decode::<Claims>(token, &self.decoding, &self.validation).ok()?;
        Some(Session {
            user_id: UserId::from_str(&data.claims.sub).ok()?,
            role: Role::from_str(&data.claims.role).ok()?,
            expires_at: DateTime::from_timestamp(data.claims.exp, 0)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use portfolio_domain::NewUser;

    use super::*;

    fn user() -> User {
        let Ok(new_user) = NewUser::parse("Ann", "ann", "ann@example.com", "correct horse") else {
            panic!("valid");
        };
        new_user.into_user(UserId::new(), Utc::now()).0
    }

    const SECRET: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn issued_tokens_verify() {
        let tokens = JwtTokens::new(SECRET, Duration::from_secs(3600));
        let user = user();
        let (token, session) = tokens.issue(&user).expect("issue");
        let verified = tokens.verify(&token).expect("valid");
        assert_eq!(verified.user_id, user.id);
        assert_eq!(verified.role, Role::User);
        assert_eq!(
            verified.expires_at.timestamp(),
            session.expires_at.timestamp()
        );
    }

    #[test]
    fn wrong_secret_expired_and_foreign_tokens_fail() {
        let tokens = JwtTokens::new(SECRET, Duration::from_secs(3600));
        let other = JwtTokens::new(
            "another-secret-another-secret-123",
            Duration::from_secs(3600),
        );
        let (token, _) = tokens.issue(&user()).expect("issue");
        assert!(other.verify(&token).is_none());

        let (old, _) = tokens
            .issue_at(&user(), Utc::now() - chrono::Duration::hours(2))
            .expect("issue");
        assert!(tokens.verify(&old).is_none());

        // A token shaped like the old Next.js admin one: no aud/iss/sub.
        let foreign = encode(
            &Header::new(Algorithm::HS256),
            &serde_json::json!({ "email": "a@b.c", "exp": Utc::now().timestamp() + 3600 }),
            &EncodingKey::from_secret(SECRET.as_bytes()),
        )
        .expect("encode");
        assert!(tokens.verify(&foreign).is_none());
    }
}
