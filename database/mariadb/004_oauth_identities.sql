-- PF-22: sign-in with Google (and later other OAuth/OIDC providers).
-- Apply on the PRIMARY only, after 003_blog_schema.sql:
--   mariadb -uroot wannasingh_portfolio < database/mariadb/004_oauth_identities.sql
--
-- - An account made with Google has no password: password_hash becomes NULL-able.
--   The Rust API stores Argon2id; legacy PBKDF2 "salt:hash" values still verify and are re-hashed on login.
-- - user_identities links a provider account (provider + its stable subject id) to one user.
--   One user may have several identities; a provider subject belongs to exactly one user.
-- Re-runnable: every statement is idempotent.

SET NAMES utf8mb4;

ALTER TABLE users
    MODIFY password_hash VARCHAR(255) NULL
        COMMENT 'Argon2id PHC string; legacy PBKDF2-SHA512 salt:hash until next login; NULL = OAuth-only account';

CREATE TABLE IF NOT EXISTS user_identities (
    provider VARCHAR(20) CHARACTER SET ascii NOT NULL COMMENT 'google',
    subject VARCHAR(255) CHARACTER SET ascii NOT NULL COMMENT 'provider''s stable user id (OIDC sub)',
    user_id CHAR(36) CHARACTER SET ascii NOT NULL,
    email VARCHAR(255) NOT NULL COMMENT 'provider e-mail at link time, for support only',
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    last_login_at DATETIME(6) NULL,
    PRIMARY KEY (provider, subject),
    KEY idx_user_identities_user (user_id),
    CONSTRAINT fk_user_identities_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT chk_user_identities_provider CHECK (provider IN ('google'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;
