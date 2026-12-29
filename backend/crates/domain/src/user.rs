use std::fmt;
use std::str::FromStr;

use chrono::{DateTime, Utc};
use serde::Serialize;
use uuid::Uuid;

use crate::validation::FieldErrors;

/// Account id (UUID, stored as CHAR(36)).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(transparent)]
pub struct UserId(Uuid);

impl UserId {
    pub fn new() -> Self {
        Self(Uuid::new_v4())
    }

    pub fn as_uuid(&self) -> Uuid {
        self.0
    }
}

impl Default for UserId {
    fn default() -> Self {
        Self::new()
    }
}

impl fmt::Display for UserId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.hyphenated().fmt(f)
    }
}

impl FromStr for UserId {
    type Err = uuid::Error;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Uuid::parse_str(s).map(Self)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    User,
    Admin,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Role::User => "user",
            Role::Admin => "admin",
        }
    }
}

impl FromStr for Role {
    type Err = String;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "user" => Ok(Role::User),
            "admin" => Ok(Role::Admin),
            other => Err(format!("unknown role '{other}'")),
        }
    }
}

/// Lower-case, trimmed e-mail address.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Email(String);

impl Email {
    pub fn parse(raw: &str) -> Result<Self, String> {
        let value = raw.trim().to_lowercase();
        if value.is_empty() {
            return Err("Email is required".into());
        }
        if value.len() > 255 {
            return Err("Email must be at most 255 characters".into());
        }
        let valid = match value.split_once('@') {
            Some((local, domain)) => {
                !local.is_empty()
                    && domain.contains('.')
                    && !domain.starts_with('.')
                    && !domain.ends_with('.')
                    && !value.chars().any(char::is_whitespace)
                    && value.matches('@').count() == 1
            }
            None => false,
        };
        if !valid {
            return Err("Enter a valid email address".into());
        }
        Ok(Self(value))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// 3–30 characters: lower-case letters, digits and underscores.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Username(String);

impl Username {
    pub fn parse(raw: &str) -> Result<Self, String> {
        let value = raw.trim().to_lowercase();
        let len = value.chars().count();
        if !(3..=30).contains(&len) {
            return Err("Username must be 3–30 characters".into());
        }
        if !value
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
        {
            return Err("Use only letters, digits and underscores".into());
        }
        Ok(Self(value))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// A plaintext password that met the policy. Never logged, never serialised.
pub struct Password(String);

impl Password {
    pub const MIN_LEN: usize = 8;
    pub const MAX_LEN: usize = 128;

    pub fn parse(raw: &str) -> Result<Self, String> {
        let len = raw.chars().count();
        if len < Self::MIN_LEN {
            return Err(format!(
                "Password must be at least {} characters",
                Self::MIN_LEN
            ));
        }
        if len > Self::MAX_LEN {
            return Err(format!(
                "Password must be at most {} characters",
                Self::MAX_LEN
            ));
        }
        Ok(Self(raw.to_owned()))
    }

    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for Password {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Password(***)")
    }
}

fn parse_name(raw: &str) -> Result<String, String> {
    let value = raw.trim();
    let len = value.chars().count();
    if len == 0 {
        return Err("Name is required".into());
    }
    if len > 100 {
        return Err("Name must be at most 100 characters".into());
    }
    Ok(value.to_owned())
}

/// A registered account.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct User {
    pub id: UserId,
    pub username: Username,
    pub email: Email,
    pub name: String,
    pub role: Role,
    pub profile_pic: Option<String>,
    pub bio: Option<String>,
    pub created_at: DateTime<Utc>,
}

/// A validated sign-up. New accounts are always `Role::User`; admins are promoted in the database.
#[derive(Debug)]
pub struct NewUser {
    pub username: Username,
    pub email: Email,
    pub name: String,
    pub password: Password,
}

impl NewUser {
    pub fn parse(
        name: &str,
        username: &str,
        email: &str,
        password: &str,
    ) -> Result<Self, FieldErrors> {
        let mut errors = FieldErrors::new();
        let name = errors.collect("name", parse_name(name));
        let username = errors.collect("username", Username::parse(username));
        let email = errors.collect("email", Email::parse(email));
        let password = errors.collect("password", Password::parse(password));
        match (name, username, email, password) {
            (Some(name), Some(username), Some(email), Some(password)) if errors.is_empty() => {
                Ok(Self {
                    username,
                    email,
                    name,
                    password,
                })
            }
            _ => Err(errors),
        }
    }

    /// The account this sign-up creates.
    pub fn into_user(self, id: UserId, now: DateTime<Utc>) -> (User, Password) {
        let user = User {
            id,
            username: self.username,
            email: self.email,
            name: self.name,
            role: Role::User,
            profile_pic: None,
            bio: None,
            created_at: now,
        };
        (user, self.password)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn email_is_normalised_and_checked() {
        assert_eq!(
            Email::parse("  Me@Example.COM ").map(|e| e.0),
            Ok("me@example.com".into())
        );
        assert!(Email::parse("no-at-sign").is_err());
        assert!(Email::parse("a@b").is_err());
        assert!(Email::parse("a@@b.com").is_err());
        assert!(Email::parse("a b@c.com").is_err());
    }

    #[test]
    fn username_rules() {
        assert!(Username::parse("db_admin42").is_ok());
        assert_eq!(Username::parse("Wanna").map(|u| u.0), Ok("wanna".into()));
        assert!(Username::parse("ab").is_err());
        assert!(Username::parse("has-dash").is_err());
        assert!(Username::parse(&"x".repeat(31)).is_err());
    }

    #[test]
    fn password_policy_and_redacted_debug() {
        assert!(Password::parse("short").is_err());
        assert!(Password::parse(&"x".repeat(129)).is_err());
        let ok = Password::parse("long enough").map(|p| format!("{p:?}"));
        assert_eq!(ok.as_deref(), Ok("Password(***)"));
    }

    #[test]
    fn new_user_reports_every_bad_field() {
        let Err(errors) = NewUser::parse("", "x", "nope", "1") else {
            panic!("expected errors");
        };
        let fields: Vec<_> = errors.iter().map(|(f, _)| f).collect();
        assert_eq!(fields, ["email", "name", "password", "username"]);
    }

    #[test]
    fn new_accounts_are_plain_users() {
        let Ok(new_user) = NewUser::parse("Ann", "ann", "ann@example.com", "correct horse") else {
            panic!("valid input");
        };
        let (user, _) = new_user.into_user(UserId::new(), Utc::now());
        assert_eq!(user.role, Role::User);
    }
}
