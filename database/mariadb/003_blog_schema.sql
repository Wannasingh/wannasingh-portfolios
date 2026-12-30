-- PF-13: wannasingh-blog schema on MariaDB 12.3 (ported from wannasingh-blog/migration/database/schema_oracle.sql)
-- Apply on the PRIMARY only, after 001_schema.sql:
--   mariadb -uroot wannasingh_portfolio < database/mariadb/003_blog_schema.sql
--
-- - `users` is the single account table for the whole site (blog readers and admins, role user/admin).
--   Portfolio admins move here from admin_emails when the login is unified.
-- - Blog content tables are prefixed blog_ so they never collide with portfolio tables.
-- - Numeric ids stay BIGINT AUTO_INCREMENT so legacy Oracle ids can be copied as-is.
--   Galera manages auto_increment_increment/offset per node (wsrep_auto_increment_control).
-- - Oracle CHAR(1) 'Y'/'N' flags -> TINYINT(1); TIMESTAMP [WITH TIME ZONE] -> DATETIME(6) UTC.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
    id CHAR(36) CHARACTER SET ascii NOT NULL DEFAULT (UUID()),
    username VARCHAR(50) NOT NULL,
    email VARCHAR(255) NOT NULL,
    name VARCHAR(100) NOT NULL,
    password_hash VARCHAR(255) NOT NULL COMMENT 'PBKDF2-SHA512 (salt:hash), same as auth-utils',
    role VARCHAR(20) NOT NULL DEFAULT 'user',
    profile_pic VARCHAR(1000) NULL,
    bio VARCHAR(1000) NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    PRIMARY KEY (id),
    UNIQUE KEY uq_users_username (username),
    UNIQUE KEY uq_users_email (email),
    CONSTRAINT chk_users_role CHECK (role IN ('user', 'admin'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

CREATE TABLE IF NOT EXISTS blog_categories (
    id BIGINT NOT NULL AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_blog_categories_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

CREATE TABLE IF NOT EXISTS blog_post_statuses (
    id INT NOT NULL,
    status VARCHAR(50) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_blog_post_statuses_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

INSERT IGNORE INTO blog_post_statuses (id, status) VALUES (1, 'Draft'), (2, 'Published');

CREATE TABLE IF NOT EXISTS blog_posts (
    id BIGINT NOT NULL AUTO_INCREMENT,
    title VARCHAR(255) NOT NULL,
    image VARCHAR(1000) NULL,
    category_id BIGINT NULL,
    description VARCHAR(4000) NULL,
    content LONGTEXT NOT NULL,
    status_id INT NOT NULL DEFAULT 1,
    user_id CHAR(36) CHARACTER SET ascii NOT NULL,
    published_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)) COMMENT 'Oracle column "DATE"',
    updated_at DATETIME(6) NULL,
    PRIMARY KEY (id),
    KEY idx_blog_posts_user (user_id),
    KEY idx_blog_posts_category (category_id),
    KEY idx_blog_posts_status_published (status_id, published_at DESC),
    CONSTRAINT fk_blog_posts_category FOREIGN KEY (category_id) REFERENCES blog_categories (id) ON DELETE SET NULL,
    CONSTRAINT fk_blog_posts_status FOREIGN KEY (status_id) REFERENCES blog_post_statuses (id),
    CONSTRAINT fk_blog_posts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

CREATE TABLE IF NOT EXISTS blog_comments (
    id BIGINT NOT NULL AUTO_INCREMENT,
    post_id BIGINT NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii NOT NULL,
    comment_text VARCHAR(1000) NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    PRIMARY KEY (id),
    KEY idx_blog_comments_post (post_id, created_at),
    CONSTRAINT fk_blog_comments_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE,
    CONSTRAINT fk_blog_comments_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

CREATE TABLE IF NOT EXISTS blog_likes (
    id BIGINT NOT NULL AUTO_INCREMENT,
    post_id BIGINT NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    PRIMARY KEY (id),
    UNIQUE KEY uq_blog_likes_post_user (post_id, user_id),
    CONSTRAINT fk_blog_likes_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE,
    CONSTRAINT fk_blog_likes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

-- user_id is the actor (who liked / commented), as in the Oracle schema.
CREATE TABLE IF NOT EXISTS notifications (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id CHAR(36) CHARACTER SET ascii NOT NULL,
    post_id BIGINT NULL,
    type VARCHAR(50) NOT NULL,
    content VARCHAR(500) NULL,
    is_read TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    PRIMARY KEY (id),
    KEY idx_notifications_unread (is_read, created_at),
    CONSTRAINT fk_notifications_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE,
    CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

CREATE TABLE IF NOT EXISTS messages (
    id BIGINT NOT NULL AUTO_INCREMENT,
    sender_id CHAR(36) CHARACTER SET ascii NOT NULL,
    receiver_id CHAR(36) CHARACTER SET ascii NOT NULL,
    message VARCHAR(4000) NOT NULL,
    is_read TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    PRIMARY KEY (id),
    KEY idx_messages_conversation (sender_id, receiver_id, created_at),
    KEY idx_messages_receiver_unread (receiver_id, is_read),
    CONSTRAINT fk_messages_sender FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_messages_receiver FOREIGN KEY (receiver_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;
