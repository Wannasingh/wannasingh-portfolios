//! `users` table on MariaDB. Auth reads go to the primary: a sign-up or password
//! change must be visible to the very next request, which a lagging replica would not guarantee.

use std::str::FromStr;

use async_trait::async_trait;
use chrono::{NaiveDateTime, TimeZone, Utc};
use portfolio_application::ports::{InsertUserError, UniqueField, UserCredentials, UserRepository};
use portfolio_application::InfraError;
use portfolio_domain::{Email, Role, User, UserId, Username};
use sqlx::FromRow;

use crate::db::Database;

const USER_COLUMNS: &str =
    "`id`, `username`, `email`, `name`, `role`, `profile_pic`, `bio`, `created_at`, `password_hash`";

#[derive(FromRow)]
struct UserRow {
    id: String,
    username: String,
    email: String,
    name: String,
    role: String,
    profile_pic: Option<String>,
    bio: Option<String>,
    created_at: NaiveDateTime,
    password_hash: String,
}

impl TryFrom<UserRow> for UserCredentials {
    type Error = InfraError;

    fn try_from(row: UserRow) -> Result<Self, Self::Error> {
        let corrupt = |field: &'static str, reason: String| {
            InfraError::new("users row", format!("{field}: {reason}"))
        };
        let user = User {
            id: UserId::from_str(&row.id).map_err(|e| corrupt("id", e.to_string()))?,
            username: Username::parse(&row.username).map_err(|e| corrupt("username", e))?,
            email: Email::parse(&row.email).map_err(|e| corrupt("email", e))?,
            name: row.name,
            role: Role::from_str(&row.role).map_err(|e| corrupt("role", e))?,
            profile_pic: row.profile_pic,
            bio: row.bio,
            created_at: Utc.from_utc_datetime(&row.created_at),
        };
        Ok(UserCredentials {
            user,
            password_hash: row.password_hash,
        })
    }
}

pub struct MariaDbUserRepository {
    db: Database,
}

impl MariaDbUserRepository {
    pub fn new(db: Database) -> Self {
        Self { db }
    }

    async fn find_one(
        &self,
        column: &str,
        value: &str,
    ) -> Result<Option<UserCredentials>, InfraError> {
        // `column` is one of our own constants, never user input.
        let sql = format!("SELECT {USER_COLUMNS} FROM `users` WHERE `{column}` = ? LIMIT 1");
        let row = sqlx::query_as::<_, UserRow>(&sql)
            .bind(value)
            .fetch_optional(self.db.primary())
            .await
            .map_err(|e| InfraError::new("select user", e))?;
        row.map(UserCredentials::try_from).transpose()
    }
}

/// MariaDB reports duplicates as error 1062 with the key name in the message.
fn duplicate_field(error: &sqlx::Error) -> Option<UniqueField> {
    let db_error = error.as_database_error()?;
    if db_error.code().as_deref() != Some("23000")
        && !db_error.message().contains("Duplicate entry")
    {
        return None;
    }
    let message = db_error.message();
    if message.contains("uq_users_email") {
        Some(UniqueField::Email)
    } else if message.contains("uq_users_username") {
        Some(UniqueField::Username)
    } else {
        None
    }
}

#[async_trait]
impl UserRepository for MariaDbUserRepository {
    async fn find_credentials_by_email(
        &self,
        email: &str,
    ) -> Result<Option<UserCredentials>, InfraError> {
        self.find_one("email", email).await
    }

    async fn find_credentials_by_id(
        &self,
        id: UserId,
    ) -> Result<Option<UserCredentials>, InfraError> {
        self.find_one("id", &id.to_string()).await
    }

    async fn find_by_id(&self, id: UserId) -> Result<Option<User>, InfraError> {
        Ok(self.find_credentials_by_id(id).await?.map(|c| c.user))
    }

    async fn insert(&self, user: &User, password_hash: &str) -> Result<(), InsertUserError> {
        let result = sqlx::query(
            "INSERT INTO `users` (`id`, `username`, `email`, `name`, `password_hash`, `role`, `profile_pic`, `bio`, `created_at`) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(user.id.to_string())
        .bind(user.username.as_str())
        .bind(user.email.as_str())
        .bind(&user.name)
        .bind(password_hash)
        .bind(user.role.as_str())
        .bind(&user.profile_pic)
        .bind(&user.bio)
        .bind(user.created_at.naive_utc())
        .execute(self.db.primary())
        .await;

        match result {
            Ok(_) => Ok(()),
            Err(e) => match duplicate_field(&e) {
                Some(field) => Err(InsertUserError::Duplicate(field)),
                None => Err(InfraError::new("insert user", e).into()),
            },
        }
    }

    async fn update_password_hash(
        &self,
        id: UserId,
        password_hash: &str,
    ) -> Result<(), InfraError> {
        sqlx::query("UPDATE `users` SET `password_hash` = ? WHERE `id` = ?")
            .bind(password_hash)
            .bind(id.to_string())
            .execute(self.db.primary())
            .await
            .map(|_| ())
            .map_err(|e| InfraError::new("update password", e))
    }
}
