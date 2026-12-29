//! `users` and `user_identities` on MariaDB. Auth reads go to the primary: a sign-up,
//! link or password change must be visible to the very next request, which a lagging
//! replica would not guarantee.

use std::str::FromStr;

use async_trait::async_trait;
use chrono::{NaiveDateTime, TimeZone, Utc};
use portfolio_application::ports::{
    InsertUserError, LinkIdentityError, Provider, UniqueField, UserCredentials, UserRepository,
};
use portfolio_application::InfraError;
use portfolio_domain::{Email, ProfileUpdate, Role, User, UserId, Username};
use sqlx::FromRow;

use crate::db::Database;

const USER_COLUMNS: &str = "u.`id`, u.`username`, u.`email`, u.`name`, u.`role`, u.`profile_pic`, \
                            u.`bio`, u.`created_at`, u.`password_hash`";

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
    password_hash: Option<String>,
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
            password_hash: row.password_hash.filter(|h| !h.is_empty()),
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
        let sql = format!("SELECT {USER_COLUMNS} FROM `users` u WHERE u.`{column}` = ? LIMIT 1");
        let row = sqlx::query_as::<_, UserRow>(&sql)
            .bind(value)
            .fetch_optional(self.db.primary())
            .await
            .map_err(|e| InfraError::new("select user", e))?;
        row.map(UserCredentials::try_from).transpose()
    }
}

/// MariaDB reports duplicates as error 1062 (SQLSTATE 23000) with the key name in the message.
fn duplicate_key(error: &sqlx::Error) -> Option<String> {
    let db_error = error.as_database_error()?;
    let message = db_error.message();
    (db_error.code().as_deref() == Some("23000") && message.contains("Duplicate entry"))
        .then(|| message.to_owned())
}

fn duplicate_field(error: &sqlx::Error) -> Option<UniqueField> {
    let message = duplicate_key(error)?;
    if message.contains("uq_users_email") {
        Some(UniqueField::Email)
    } else if message.contains("uq_users_username") {
        Some(UniqueField::Username)
    } else {
        None
    }
}

fn write_result(
    result: Result<sqlx::mysql::MySqlQueryResult, sqlx::Error>,
    context: &'static str,
) -> Result<(), InsertUserError> {
    match result {
        Ok(_) => Ok(()),
        Err(e) => match duplicate_field(&e) {
            Some(field) => Err(InsertUserError::Duplicate(field)),
            None => Err(InfraError::new(context, e).into()),
        },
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

    async fn insert(
        &self,
        user: &User,
        password_hash: Option<&str>,
    ) -> Result<(), InsertUserError> {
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
        write_result(result, "insert user")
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

    async fn update_profile(
        &self,
        id: UserId,
        profile: &ProfileUpdate,
    ) -> Result<(), InsertUserError> {
        let result =
            sqlx::query("UPDATE `users` SET `name` = ?, `username` = ?, `bio` = ? WHERE `id` = ?")
                .bind(&profile.name)
                .bind(profile.username.as_str())
                .bind(&profile.bio)
                .bind(id.to_string())
                .execute(self.db.primary())
                .await;
        write_result(result, "update profile")
    }

    async fn find_by_identity(
        &self,
        provider: Provider,
        subject: &str,
    ) -> Result<Option<User>, InfraError> {
        let sql = format!(
            "SELECT {USER_COLUMNS} FROM `user_identities` i JOIN `users` u ON u.`id` = i.`user_id` \
             WHERE i.`provider` = ? AND i.`subject` = ? LIMIT 1"
        );
        let row = sqlx::query_as::<_, UserRow>(&sql)
            .bind(provider.as_str())
            .bind(subject)
            .fetch_optional(self.db.primary())
            .await
            .map_err(|e| InfraError::new("select identity", e))?;
        Ok(row
            .map(UserCredentials::try_from)
            .transpose()?
            .map(|c| c.user))
    }

    async fn link_identity(
        &self,
        user_id: UserId,
        provider: Provider,
        subject: &str,
        email: &str,
    ) -> Result<(), LinkIdentityError> {
        let result = sqlx::query(
            "INSERT INTO `user_identities` (`provider`, `subject`, `user_id`, `email`, `last_login_at`) \
             VALUES (?, ?, ?, ?, UTC_TIMESTAMP(6))",
        )
        .bind(provider.as_str())
        .bind(subject)
        .bind(user_id.to_string())
        .bind(email)
        .execute(self.db.primary())
        .await;
        match result {
            Ok(_) => Ok(()),
            Err(e) if duplicate_key(&e).is_some() => Err(LinkIdentityError::AlreadyLinked),
            Err(e) => Err(InfraError::new("link identity", e).into()),
        }
    }

    async fn touch_identity(&self, provider: Provider, subject: &str) -> Result<(), InfraError> {
        sqlx::query(
            "UPDATE `user_identities` SET `last_login_at` = UTC_TIMESTAMP(6) WHERE `provider` = ? AND `subject` = ?",
        )
        .bind(provider.as_str())
        .bind(subject)
        .execute(self.db.primary())
        .await
        .map(|_| ())
        .map_err(|e| InfraError::new("touch identity", e))
    }

    async fn set_role(&self, user_id: UserId, role: Role) -> Result<(), InfraError> {
        sqlx::query("UPDATE `users` SET `role` = ? WHERE `id` = ?")
            .bind(role.as_str())
            .bind(user_id.to_string())
            .execute(self.db.primary())
            .await
            .map(|_| ())
            .map_err(|e| InfraError::new("set role", e))
    }

    async fn providers_for(&self, user_id: UserId) -> Result<Vec<Provider>, InfraError> {
        let rows: Vec<String> = sqlx::query_scalar(
            "SELECT DISTINCT `provider` FROM `user_identities` WHERE `user_id` = ? ORDER BY `provider`",
        )
        .bind(user_id.to_string())
        .fetch_all(self.db.primary())
        .await
        .map_err(|e| InfraError::new("list identities", e))?;
        Ok(rows.iter().filter_map(|p| Provider::parse(p)).collect())
    }
}
