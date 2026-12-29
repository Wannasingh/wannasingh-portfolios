//! Calling MariaDB stored procedures from sqlx.
//!
//! sqlx binds parameters through a prepared statement, but MariaDB does not report a
//! `CALL`'s result columns at prepare time, so rows come back without column names. Instead
//! each call binds its values into session variables with a prepared `SET @pf_1 = ?, …`, then
//! runs `CALL name(@pf_1, …)` over the text protocol on the same connection, which carries
//! full column metadata. Values are always bound, never written into SQL text, and the
//! procedure name is a `&'static str` from our own code.

use std::future::Future;
use std::pin::Pin;

use sqlx::encode::Encode;
use sqlx::mysql::{MySql, MySqlRow};
use sqlx::pool::PoolConnection;
use sqlx::{Executor, FromRow, MySqlPool, QueryBuilder, Row, Type};

type RowsFuture<'a> = Pin<Box<dyn Future<Output = Result<Vec<MySqlRow>, sqlx::Error>> + Send + 'a>>;

pub(crate) struct Proc<'args> {
    name: &'static str,
    set: QueryBuilder<'args, MySql>,
    params: usize,
}

impl<'args> Proc<'args> {
    pub(crate) fn call(name: &'static str) -> Self {
        Self {
            name,
            set: QueryBuilder::new("SET "),
            params: 0,
        }
    }

    pub(crate) fn bind<T>(mut self, value: T) -> Self
    where
        T: 'args + Encode<'args, MySql> + Type<MySql> + Send,
    {
        if self.params > 0 {
            self.set.push(", ");
        }
        self.params += 1;
        self.set.push(format!("@pf_{} = ", self.params));
        self.set.push_bind(value);
        self
    }

    fn call_sql(&self) -> String {
        let args: Vec<String> = (1..=self.params).map(|i| format!("@pf_{i}")).collect();
        format!("CALL {}({})", self.name, args.join(", "))
    }

    // Boxed with an explicit `Send` bound: sqlx's executor impls are lifetime-specific, and
    // the compiler cannot prove an inferred `async fn` future `Send` for async-trait callers.
    fn rows<'a>(mut self, pool: &'a MySqlPool) -> RowsFuture<'a>
    where
        'args: 'a,
    {
        let sql = self.call_sql();
        Box::pin(async move {
            let mut conn: PoolConnection<MySql> = pool.acquire().await?;
            if self.params > 0 {
                conn.execute(self.set.build()).await?;
            }
            conn.fetch_all(sqlx::raw_sql(&sql)).await
        })
    }

    /// Every row of the procedure's result set.
    pub(crate) async fn fetch_all<R>(self, pool: &MySqlPool) -> Result<Vec<R>, sqlx::Error>
    where
        R: for<'r> FromRow<'r, MySqlRow>,
    {
        self.rows(pool).await?.iter().map(R::from_row).collect()
    }

    /// The first row, if any.
    pub(crate) async fn fetch_optional<R>(self, pool: &MySqlPool) -> Result<Option<R>, sqlx::Error>
    where
        R: for<'r> FromRow<'r, MySqlRow>,
    {
        self.rows(pool).await?.first().map(R::from_row).transpose()
    }

    /// Exactly one row.
    pub(crate) async fn fetch_one<R>(self, pool: &MySqlPool) -> Result<R, sqlx::Error>
    where
        R: for<'r> FromRow<'r, MySqlRow>,
    {
        self.fetch_optional(pool)
            .await?
            .ok_or(sqlx::Error::RowNotFound)
    }

    /// The first column of the first row (ids, counts, flags).
    pub(crate) async fn scalar(self, pool: &MySqlPool) -> Result<i64, sqlx::Error> {
        let rows = self.rows(pool).await?;
        rows.first()
            .ok_or(sqlx::Error::RowNotFound)?
            .try_get::<i64, _>(0)
    }

    /// The first column of the first row, or `None` when there is no row.
    pub(crate) async fn scalar_optional(
        self,
        pool: &MySqlPool,
    ) -> Result<Option<i64>, sqlx::Error> {
        self.rows(pool)
            .await?
            .first()
            .map(|row| row.try_get::<i64, _>(0))
            .transpose()
    }

    /// The first column of every row.
    pub(crate) async fn column(self, pool: &MySqlPool) -> Result<Vec<String>, sqlx::Error> {
        self.rows(pool)
            .await?
            .iter()
            .map(|row| row.try_get::<String, _>(0))
            .collect()
    }

    /// A procedure with no result set.
    pub(crate) async fn execute(self, pool: &MySqlPool) -> Result<(), sqlx::Error> {
        self.rows(pool).await.map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn call_text_uses_only_numbered_variables() {
        let call = Proc::call("sp_blog_feed")
            .bind(1_i64)
            .bind("x' OR 1=1 --")
            .bind(None::<i64>);
        assert_eq!(call.call_sql(), "CALL sp_blog_feed(@pf_1, @pf_2, @pf_3)");
        assert_eq!(call.set.sql(), "SET @pf_1 = ?, @pf_2 = ?, @pf_3 = ?");
        assert_eq!(
            Proc::call("sp_blog_categories").call_sql(),
            "CALL sp_blog_categories()"
        );
    }
}
