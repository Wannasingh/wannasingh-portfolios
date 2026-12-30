-- PF-14: comment threads, comment edits and soft deletes, comment likes.
-- Apply on the PRIMARY only, after 004_oauth_identities.sql:
--   mariadb -uroot wannasingh_portfolio < database/mariadb/005_blog_engagement.sql
--
-- - Replies are one level deep: parent_id points at a top-level comment of the same post
--   (the API attaches a reply-to-a-reply to its thread root).
-- - Deleting a comment that has replies keeps the row (deleted_at set, text cleared) so the
--   thread stays readable; the API hides deleted comments that have no live replies.
-- Re-runnable: every statement is idempotent.

SET NAMES utf8mb4;

ALTER TABLE blog_comments
    ADD COLUMN IF NOT EXISTS parent_id BIGINT NULL AFTER post_id,
    ADD COLUMN IF NOT EXISTS updated_at DATETIME(6) NULL AFTER created_at,
    ADD COLUMN IF NOT EXISTS deleted_at DATETIME(6) NULL AFTER updated_at,
    ADD KEY IF NOT EXISTS idx_blog_comments_parent (parent_id);

-- MariaDB has no ADD CONSTRAINT IF NOT EXISTS for foreign keys: add it only when missing.
SET @fk_exists := (
    SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'fk_blog_comments_parent'
);
SET @sql := IF(@fk_exists = 0,
    'ALTER TABLE blog_comments ADD CONSTRAINT fk_blog_comments_parent FOREIGN KEY (parent_id) REFERENCES blog_comments (id) ON DELETE CASCADE',
    'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS blog_comment_likes (
    comment_id BIGINT NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    PRIMARY KEY (comment_id, user_id),
    KEY idx_blog_comment_likes_user (user_id),
    CONSTRAINT fk_blog_comment_likes_comment FOREIGN KEY (comment_id) REFERENCES blog_comments (id) ON DELETE CASCADE,
    CONSTRAINT fk_blog_comment_likes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;
