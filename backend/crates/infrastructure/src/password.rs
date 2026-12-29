//! Password hashing: Argon2id for every new hash. Hashes made by the old Next.js
//! admin (PBKDF2-SHA512 "salt:hash", 100k or 1k rounds) still verify and are
//! flagged for re-hashing on the next successful login.

use argon2::password_hash::rand_core::OsRng;
use argon2::password_hash::{PasswordHash, PasswordHasher as _, PasswordVerifier as _, SaltString};
use argon2::Argon2;
use async_trait::async_trait;
use portfolio_application::ports::{PasswordCheck, PasswordHasher};
use portfolio_application::InfraError;
use subtle::ConstantTimeEq;

const LEGACY_ROUNDS: [u32; 2] = [100_000, 1_000];

#[derive(Clone)]
pub struct Argon2Hasher {
    /// A real Argon2id hash, verified against when the account does not exist.
    dummy_hash: String,
}

impl Argon2Hasher {
    pub fn new() -> Result<Self, InfraError> {
        Ok(Self {
            dummy_hash: hash_blocking("dummy password for timing")?,
        })
    }
}

fn hash_blocking(password: &str) -> Result<String, InfraError> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| InfraError::new("argon2 hash", e.to_string()))
}

fn verify_blocking(password: &str, stored: &str) -> PasswordCheck {
    if stored.starts_with("$argon2") {
        let Ok(parsed) = PasswordHash::new(stored) else {
            return PasswordCheck::Invalid;
        };
        return match Argon2::default().verify_password(password.as_bytes(), &parsed) {
            Ok(()) => PasswordCheck::Valid {
                needs_rehash: needs_rehash(&parsed),
            },
            Err(_) => PasswordCheck::Invalid,
        };
    }
    if verify_legacy_pbkdf2(password, stored) {
        PasswordCheck::Valid { needs_rehash: true }
    } else {
        PasswordCheck::Invalid
    }
}

/// Re-hash when the stored parameters are weaker than today's defaults.
fn needs_rehash(parsed: &PasswordHash<'_>) -> bool {
    let current = argon2::Params::default();
    match argon2::Params::try_from(parsed) {
        Ok(p) => {
            parsed.algorithm != argon2::Algorithm::Argon2id.ident()
                || p.m_cost() < current.m_cost()
                || p.t_cost() < current.t_cost()
        }
        Err(_) => true,
    }
}

/// Node's `crypto.pbkdf2Sync(password, saltHexString, rounds, 64, "sha512")`:
/// the salt is the hex *string* itself, used as UTF-8 bytes.
fn verify_legacy_pbkdf2(password: &str, stored: &str) -> bool {
    let Some((salt, expected_hex)) = stored.split_once(':') else {
        return false;
    };
    let Ok(expected) = hex::decode(expected_hex) else {
        return false;
    };
    if salt.is_empty() || expected.len() != 64 {
        return false;
    }
    LEGACY_ROUNDS.iter().any(|&rounds| {
        let mut out = [0u8; 64];
        pbkdf2::pbkdf2_hmac::<sha2::Sha512>(password.as_bytes(), salt.as_bytes(), rounds, &mut out);
        bool::from(out.ct_eq(expected.as_slice()))
    })
}

#[async_trait]
impl PasswordHasher for Argon2Hasher {
    async fn hash(&self, password: &str) -> Result<String, InfraError> {
        let password = password.to_owned();
        tokio::task::spawn_blocking(move || hash_blocking(&password))
            .await
            .map_err(|e| InfraError::new("argon2 hash task", e))?
    }

    async fn verify(&self, password: &str, stored_hash: &str) -> Result<PasswordCheck, InfraError> {
        let (password, stored) = (password.to_owned(), stored_hash.to_owned());
        tokio::task::spawn_blocking(move || verify_blocking(&password, &stored))
            .await
            .map_err(|e| InfraError::new("password verify task", e))
    }

    async fn verify_dummy(&self, password: &str) {
        let (password, stored) = (password.to_owned(), self.dummy_hash.clone());
        let _ = tokio::task::spawn_blocking(move || verify_blocking(&password, &stored)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Generated with Node: crypto.pbkdf2Sync(pw, salt, rounds, 64, "sha512"), salt "0123…cdef".
    const LEGACY_100K: &str = "0123456789abcdef0123456789abcdef:a48a0e5d668b5da0cc2cc6cb18906f4399cea4de3986f3f937d1f6199a3b7422ea6c9f3df3f445995a580952c18f75653c14a2dca16eac606048f3572a7a4ed8";
    const LEGACY_1K: &str = "0123456789abcdef0123456789abcdef:629d726b0fd66a50411fed7f97ac9316cb8993bbfb6b263d278782f9ca7e0b4af8ced24f6acb5731906a36d3d1f73ff37acc80454294777efa47e8f533ca1735";

    #[test]
    fn argon2_round_trip() {
        let hash = hash_blocking("correct horse").expect("hash");
        assert!(hash.starts_with("$argon2id$"));
        assert_eq!(
            verify_blocking("correct horse", &hash),
            PasswordCheck::Valid {
                needs_rehash: false
            }
        );
        assert_eq!(
            verify_blocking("wrong horse", &hash),
            PasswordCheck::Invalid
        );
    }

    #[test]
    fn legacy_pbkdf2_hashes_verify_and_ask_for_rehash() {
        assert_eq!(
            verify_blocking("legacy-pass-1", LEGACY_100K),
            PasswordCheck::Valid { needs_rehash: true }
        );
        assert_eq!(
            verify_blocking("legacy-pass-2", LEGACY_1K),
            PasswordCheck::Valid { needs_rehash: true }
        );
        assert_eq!(
            verify_blocking("legacy-pass-2", LEGACY_100K),
            PasswordCheck::Invalid
        );
    }

    #[test]
    fn malformed_hashes_never_verify() {
        for stored in [
            "",
            "nocolon",
            "salt:nothex",
            "salt:abcd",
            "$argon2id$garbage",
        ] {
            assert_eq!(
                verify_blocking("anything", stored),
                PasswordCheck::Invalid,
                "{stored}"
            );
        }
    }
}
