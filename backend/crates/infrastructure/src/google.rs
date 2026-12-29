//! "Continue with Google": OAuth 2.0 authorization code flow with PKCE (S256) and a
//! random `state`. The profile comes from Google's OIDC userinfo endpoint, called
//! server-to-server over TLS with the access token, so no ID-token signature check is needed.

use std::time::Duration;

use async_trait::async_trait;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use portfolio_application::ports::{OAuthError, OAuthProfile, OAuthProvider, OAuthStart, Provider};
use portfolio_application::InfraError;
use reqwest::Url;
use serde::Deserialize;
use sha2::{Digest, Sha256};

const AUTHORIZE_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const USERINFO_URL: &str = "https://openidconnect.googleapis.com/v1/userinfo";

/// The OAuth client created in Google Cloud Console (values from Infisical).
#[derive(Clone)]
pub struct GoogleConfig {
    pub client_id: String,
    pub client_secret: String,
    /// Must be listed exactly under "Authorized redirect URIs" in the console.
    pub redirect_uri: String,
}

impl std::fmt::Debug for GoogleConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("GoogleConfig")
            .field("client_id", &self.client_id)
            .field("client_secret", &"***")
            .field("redirect_uri", &self.redirect_uri)
            .finish()
    }
}

pub struct GoogleOAuth {
    config: GoogleConfig,
    http: reqwest::Client,
}

impl GoogleOAuth {
    pub fn new(config: GoogleConfig) -> Result<Self, InfraError> {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .user_agent("portfolio-api")
            .build()
            .map_err(|e| InfraError::new("google http client", e))?;
        Ok(Self { config, http })
    }

    fn authorize_url(&self, state: &str, challenge: &str) -> Result<String, InfraError> {
        let url = Url::parse_with_params(
            AUTHORIZE_URL,
            &[
                ("client_id", self.config.client_id.as_str()),
                ("redirect_uri", self.config.redirect_uri.as_str()),
                ("response_type", "code"),
                ("scope", "openid email profile"),
                ("state", state),
                ("code_challenge", challenge),
                ("code_challenge_method", "S256"),
                ("prompt", "select_account"),
            ],
        )
        .map_err(|e| InfraError::new("google authorize url", e))?;
        Ok(url.into())
    }
}

/// 32 random bytes, base64url: used for `state` and the PKCE verifier (43 chars, RFC 7636).
fn random_token() -> Result<String, InfraError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| InfraError::new("random", e.to_string()))?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn pkce_challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
}

#[derive(Deserialize)]
struct TokenError {
    error: String,
}

#[derive(Deserialize)]
struct UserInfo {
    sub: String,
    email: Option<String>,
    #[serde(default)]
    email_verified: bool,
    name: Option<String>,
    picture: Option<String>,
}

#[async_trait]
impl OAuthProvider for GoogleOAuth {
    fn provider(&self) -> Provider {
        Provider::Google
    }

    fn start(&self) -> Result<OAuthStart, InfraError> {
        let state = random_token()?;
        let pkce_verifier = random_token()?;
        let authorize_url = self.authorize_url(&state, &pkce_challenge(&pkce_verifier))?;
        Ok(OAuthStart {
            authorize_url,
            state,
            pkce_verifier,
        })
    }

    async fn finish(&self, code: &str, pkce_verifier: &str) -> Result<OAuthProfile, OAuthError> {
        let response = self
            .http
            .post(TOKEN_URL)
            .form(&[
                ("code", code),
                ("client_id", self.config.client_id.as_str()),
                ("client_secret", self.config.client_secret.as_str()),
                ("redirect_uri", self.config.redirect_uri.as_str()),
                ("grant_type", "authorization_code"),
                ("code_verifier", pkce_verifier),
            ])
            .send()
            .await
            .map_err(|e| InfraError::new("google token request", e))?;

        let status = response.status();
        if status.is_client_error() {
            let reason = response
                .json::<TokenError>()
                .await
                .map(|e| e.error)
                .unwrap_or_else(|_| status.to_string());
            return Err(OAuthError::Rejected(reason));
        }
        let token: TokenResponse = response
            .error_for_status()
            .map_err(|e| InfraError::new("google token response", e))?
            .json()
            .await
            .map_err(|e| InfraError::new("google token body", e))?;

        let info: UserInfo = self
            .http
            .get(USERINFO_URL)
            .bearer_auth(&token.access_token)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|e| InfraError::new("google userinfo request", e))?
            .json()
            .await
            .map_err(|e| InfraError::new("google userinfo body", e))?;

        let email = info
            .email
            .ok_or_else(|| OAuthError::Rejected("no email scope granted".into()))?;
        Ok(OAuthProfile {
            subject: info.sub,
            email,
            email_verified: info.email_verified,
            name: info.name,
            picture: info.picture,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_matches_rfc7636_example() {
        // RFC 7636 appendix B.
        assert_eq!(
            pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn start_builds_a_complete_authorize_url() {
        let google = GoogleOAuth::new(GoogleConfig {
            client_id: "id.apps.googleusercontent.com".into(),
            client_secret: "secret".into(),
            redirect_uri: "http://localhost:3000/api/v1/auth/google/callback".into(),
        })
        .expect("client");
        let start = google.start().expect("start");
        assert_eq!(start.state.len(), 43);
        assert_eq!(start.pkce_verifier.len(), 43);
        assert_ne!(start.state, start.pkce_verifier);

        let url = Url::parse(&start.authorize_url).expect("url");
        let q: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
        assert_eq!(q["state"], start.state);
        assert_eq!(q["code_challenge"], pkce_challenge(&start.pkce_verifier));
        assert_eq!(q["code_challenge_method"], "S256");
        assert_eq!(
            q["redirect_uri"],
            "http://localhost:3000/api/v1/auth/google/callback"
        );
        assert!(!start.authorize_url.contains("secret"));
    }

    #[test]
    fn debug_hides_the_client_secret() {
        let config = GoogleConfig {
            client_id: "id".into(),
            client_secret: "hunter2".into(),
            redirect_uri: "r".into(),
        };
        assert!(!format!("{config:?}").contains("hunter2"));
    }
}
