-- 008_post_shares.sql (PF-24)
--
-- Share counts. One row per reader, per channel, per post: sharing the same post to the
-- same place again does not add to the count. `sharer` is a SHA-256 (hex) the API derives
-- from the signed-in user id or from an anonymous reader cookie; the raw id is never stored.
--
-- Apply on the PRIMARY after 007. Re-runnable. This file redefines v_blog_post_cards with
-- share_count, so if 007 is ever re-run, run 008 again after it.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS blog_post_shares (
    post_id BIGINT NOT NULL,
    sharer CHAR(64) CHARACTER SET ascii NOT NULL,
    channel VARCHAR(16) CHARACTER SET ascii NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    PRIMARY KEY (post_id, sharer, channel),
    CONSTRAINT fk_blog_post_shares_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE,
    CONSTRAINT chk_blog_post_shares_channel CHECK (channel IN
        ('copy', 'native', 'x', 'linkedin', 'facebook', 'reddit', 'hackernews', 'email'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_blog_post_cards AS
SELECT p.id,
       COALESCE(p.slug, '') AS slug,
       p.title,
       p.image,
       p.description,
       p.published_at,
       p.updated_at,
       p.status_id,
       p.featured,
       c.id AS category_id,
       c.name AS category_name,
       u.id AS author_id,
       u.name AS author_name,
       u.username AS author_username,
       u.profile_pic AS author_pic,
       (SELECT COUNT(*) FROM blog_likes l WHERE l.post_id = p.id) AS like_count,
       (SELECT COUNT(*) FROM blog_comments m WHERE m.post_id = p.id AND m.deleted_at IS NULL) AS comment_count,
       (SELECT COUNT(*) FROM blog_post_shares s WHERE s.post_id = p.id) AS share_count
FROM blog_posts p
JOIN users u ON u.id = p.user_id
LEFT JOIN blog_categories c ON c.id = p.category_id;

DELIMITER $$

-- Records one share and answers with the post's share total, read back from the table.
CREATE OR REPLACE PROCEDURE sp_blog_post_share_record(IN p_post BIGINT, IN p_sharer CHAR(64), IN p_channel VARCHAR(16))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    INSERT IGNORE INTO blog_post_shares (post_id, sharer, channel) VALUES (p_post, p_sharer, p_channel);
    SELECT COUNT(*) AS share_count FROM blog_post_shares WHERE post_id = p_post;
END$$

DELIMITER ;
