-- PF-31: read paths that stay fast as engagement grows.
--
-- Measured on a lab copy (MariaDB 12.3, all migrations) seeded with 20k users, 20k posts,
-- 400k comments, 1M post likes, 300k comment likes, 200k shares, 100k reposts, 500k views:
-- see the PF-31 ticket for the before/after timings and plans.
--
-- 1. Counter columns. Every post card used to COUNT(*) its likes, comments, shares and
--    reposts, and every comment row its likes, on every read. The totals now live on the row
--    and triggers keep them exact in the same transaction, so a read touches one row.
--    InnoDB does not fire triggers for rows removed by a foreign-key cascade (a deleted user
--    takes their likes with them), so those paths mark the affected rows dirty and
--    sp_blog_counters_reconcile() recounts them. The API never hard-deletes users or
--    comments (comments are soft-deleted, which the triggers handle), so run it after deleting
--    users or comments by hand. Counts the UI shows are still the database's.
-- 2. The feed picks its page of ids from blog_posts alone (index range, LIMIT before the
--    joins), then joins the card view for those rows only.
-- 3. Search uses a FULLTEXT index for words of 3+ characters (prefix match per word); shorter
--    queries keep the substring LIKE.
-- 4. A category filter (a parent includes its children) reads an index on category_id.
-- 5. idx_blog_posts_status_published was a prefix of idx_blog_posts_feed: dropped.
-- 6. Undoing a like, comment like or repost took 12 s at 1.8M notifications: the key was
--    built with CONCAT in the connection's utf8mb4, compared with the ASCII dedupe_key
--    column, so every row of the recipient's notifications was converted and scanned. The key
--    is now built in ASCII and the recipient read first: one unique-index lookup (14 ms).
-- 7. Unread counts stop at 100 (the badge shows "9+"), so a large backlog costs a short
--    index range instead of counting every unread row. Message unread counts read each side
--    of the conversation pair through its own index.
--
-- Idempotent: safe to run twice. Apply on the primary only (Galera: any one node).

SET @db = DATABASE();

DELIMITER $$
CREATE OR REPLACE PROCEDURE tmp_pf31_exec_if(IN p_cond INT, IN p_sql LONGTEXT)
BEGIN
    IF p_cond THEN
        SET @pf31_sql = p_sql;
        PREPARE s FROM @pf31_sql;
        EXECUTE s;
        DEALLOCATE PREPARE s;
    END IF;
END$$
DELIMITER ;

-- ---- 1. counter columns ----------------------------------------------------------------------

CALL tmp_pf31_exec_if(
    (SELECT COUNT(*) = 0 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'blog_posts' AND COLUMN_NAME = 'like_count'),
    'ALTER TABLE blog_posts
        ADD COLUMN like_count INT UNSIGNED NOT NULL DEFAULT 0,
        ADD COLUMN comment_count INT UNSIGNED NOT NULL DEFAULT 0,
        ADD COLUMN share_count INT UNSIGNED NOT NULL DEFAULT 0,
        ADD COLUMN repost_count INT UNSIGNED NOT NULL DEFAULT 0');

CALL tmp_pf31_exec_if(
    (SELECT COUNT(*) = 0 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'blog_comments' AND COLUMN_NAME = 'like_count'),
    'ALTER TABLE blog_comments ADD COLUMN like_count INT UNSIGNED NOT NULL DEFAULT 0');

-- Rows whose counters a cascade may have left behind; emptied by sp_blog_counters_reconcile.
CREATE TABLE IF NOT EXISTS blog_counter_dirty (
    post_id BIGINT NOT NULL PRIMARY KEY
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS blog_comment_counter_dirty (
    comment_id BIGINT NOT NULL PRIMARY KEY
) ENGINE = InnoDB;

-- ---- 2-5. indexes ----------------------------------------------------------------------------

CALL tmp_pf31_exec_if(
    (SELECT COUNT(*) = 0 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'blog_posts' AND INDEX_NAME = 'idx_blog_posts_category_feed'),
    'CREATE INDEX idx_blog_posts_category_feed ON blog_posts (category_id, status_id, published_at, id)');

CALL tmp_pf31_exec_if(
    (SELECT COUNT(*) = 0 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'blog_posts' AND INDEX_NAME = 'ft_blog_posts_search'),
    'CREATE FULLTEXT INDEX ft_blog_posts_search ON blog_posts (title, description)');

-- The category index above now leads with category_id, so the FK no longer needs this one.
CALL tmp_pf31_exec_if(
    (SELECT COUNT(*) > 0 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'blog_posts' AND INDEX_NAME = 'idx_blog_posts_category'),
    'DROP INDEX idx_blog_posts_category ON blog_posts');

CALL tmp_pf31_exec_if(
    (SELECT COUNT(*) > 0 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'blog_posts' AND INDEX_NAME = 'idx_blog_posts_status_published'),
    'DROP INDEX idx_blog_posts_status_published ON blog_posts');

-- 7. The inbox pages by last_message_id on each side of the pair.
CALL tmp_pf31_exec_if(
    (SELECT COUNT(*) = 0 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'dm_conversations' AND INDEX_NAME = 'idx_dm_conversations_low_last'),
    'CREATE INDEX idx_dm_conversations_low_last ON dm_conversations (user_low, last_message_id)');
CALL tmp_pf31_exec_if(
    (SELECT COUNT(*) = 0 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'dm_conversations' AND INDEX_NAME = 'idx_dm_conversations_high_last'),
    'CREATE INDEX idx_dm_conversations_high_last ON dm_conversations (user_high, last_message_id)');

DROP PROCEDURE tmp_pf31_exec_if;

-- ---- triggers --------------------------------------------------------------------------------

DELIMITER $$

CREATE OR REPLACE TRIGGER trg_blog_likes_count_ins AFTER INSERT ON blog_likes FOR EACH ROW
    UPDATE blog_posts SET like_count = like_count + 1 WHERE id = NEW.post_id$$
CREATE OR REPLACE TRIGGER trg_blog_likes_count_del AFTER DELETE ON blog_likes FOR EACH ROW
    UPDATE blog_posts SET like_count = GREATEST(like_count, 1) - 1 WHERE id = OLD.post_id$$

CREATE OR REPLACE TRIGGER trg_blog_shares_count_ins AFTER INSERT ON blog_post_shares FOR EACH ROW
    UPDATE blog_posts SET share_count = share_count + 1 WHERE id = NEW.post_id$$
CREATE OR REPLACE TRIGGER trg_blog_shares_count_del AFTER DELETE ON blog_post_shares FOR EACH ROW
    UPDATE blog_posts SET share_count = GREATEST(share_count, 1) - 1 WHERE id = OLD.post_id$$

CREATE OR REPLACE TRIGGER trg_blog_reposts_count_ins AFTER INSERT ON blog_reposts FOR EACH ROW
    UPDATE blog_posts SET repost_count = repost_count + 1 WHERE id = NEW.post_id$$
CREATE OR REPLACE TRIGGER trg_blog_reposts_count_del AFTER DELETE ON blog_reposts FOR EACH ROW
    UPDATE blog_posts SET repost_count = GREATEST(repost_count, 1) - 1 WHERE id = OLD.post_id$$

-- comment_count counts live (not soft-deleted) comments, as the old view did.
CREATE OR REPLACE TRIGGER trg_blog_comments_count_ins AFTER INSERT ON blog_comments FOR EACH ROW
BEGIN
    IF NEW.deleted_at IS NULL THEN
        UPDATE blog_posts SET comment_count = comment_count + 1 WHERE id = NEW.post_id;
    END IF;
END$$
CREATE OR REPLACE TRIGGER trg_blog_comments_count_upd AFTER UPDATE ON blog_comments FOR EACH ROW
BEGIN
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
        UPDATE blog_posts SET comment_count = GREATEST(comment_count, 1) - 1 WHERE id = NEW.post_id;
    ELSEIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
        UPDATE blog_posts SET comment_count = comment_count + 1 WHERE id = NEW.post_id;
    END IF;
END$$
-- A hard delete cascades to its replies without triggers: recount the post instead.
CREATE OR REPLACE TRIGGER trg_blog_comments_count_del BEFORE DELETE ON blog_comments FOR EACH ROW
    INSERT IGNORE INTO blog_counter_dirty (post_id) VALUES (OLD.post_id)$$

CREATE OR REPLACE TRIGGER trg_blog_comment_likes_count_ins AFTER INSERT ON blog_comment_likes FOR EACH ROW
    UPDATE blog_comments SET like_count = like_count + 1 WHERE id = NEW.comment_id$$
CREATE OR REPLACE TRIGGER trg_blog_comment_likes_count_del AFTER DELETE ON blog_comment_likes FOR EACH ROW
    UPDATE blog_comments SET like_count = GREATEST(like_count, 1) - 1 WHERE id = OLD.comment_id$$

-- Deleting a user cascades to their likes, comments, comment likes and reposts without
-- triggers: mark everything they touched for a recount.
CREATE OR REPLACE TRIGGER trg_users_counters_dirty BEFORE DELETE ON users FOR EACH ROW
BEGIN
    INSERT IGNORE INTO blog_counter_dirty (post_id)
        SELECT post_id FROM blog_likes WHERE user_id = OLD.id
        UNION SELECT post_id FROM blog_comments WHERE user_id = OLD.id
        UNION SELECT post_id FROM blog_reposts WHERE user_id = OLD.id;
    INSERT IGNORE INTO blog_comment_counter_dirty (comment_id)
        SELECT comment_id FROM blog_comment_likes WHERE user_id = OLD.id;
END$$

-- 6. Undo notifications through the (user_id, dedupe_key) index.
CREATE OR REPLACE TRIGGER trg_blog_likes_unnotify AFTER DELETE ON blog_likes FOR EACH ROW
BEGIN
    DECLARE v_owner CHAR(36) CHARACTER SET ascii;
    SELECT p.user_id INTO v_owner FROM blog_posts p WHERE p.id = OLD.post_id;
    DELETE FROM user_notifications
    WHERE user_id = v_owner
      AND dedupe_key = CONVERT(CONCAT('like_post', ':', OLD.post_id, ':', OLD.user_id) USING ascii)
      AND read_at IS NULL;
END$$
CREATE OR REPLACE TRIGGER trg_blog_comment_likes_unnotify AFTER DELETE ON blog_comment_likes FOR EACH ROW
BEGIN
    DECLARE v_owner CHAR(36) CHARACTER SET ascii;
    SELECT c.user_id INTO v_owner FROM blog_comments c WHERE c.id = OLD.comment_id;
    DELETE FROM user_notifications
    WHERE user_id = v_owner
      AND dedupe_key = CONVERT(CONCAT('like_comment', ':', OLD.comment_id, ':', OLD.user_id) USING ascii)
      AND read_at IS NULL;
END$$
CREATE OR REPLACE TRIGGER trg_blog_reposts_unnotify AFTER DELETE ON blog_reposts FOR EACH ROW
BEGIN
    DECLARE v_owner CHAR(36) CHARACTER SET ascii;
    SELECT p.user_id INTO v_owner FROM blog_posts p WHERE p.id = OLD.post_id;
    DELETE FROM user_notifications
    WHERE user_id = v_owner
      AND dedupe_key = CONVERT(CONCAT('repost', ':', OLD.post_id, ':', OLD.user_id) USING ascii)
      AND read_at IS NULL;
END$$

-- Recounts every dirty row (and empties the lists). Answers how many rows were recounted.
CREATE OR REPLACE PROCEDURE sp_blog_counters_reconcile()
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    DECLARE v_posts INT DEFAULT 0;
    DECLARE v_comments INT DEFAULT 0;
    UPDATE blog_posts p JOIN blog_counter_dirty d ON d.post_id = p.id
    SET p.like_count = (SELECT COUNT(*) FROM blog_likes l WHERE l.post_id = p.id),
        p.comment_count = (SELECT COUNT(*) FROM blog_comments c WHERE c.post_id = p.id AND c.deleted_at IS NULL),
        p.share_count = (SELECT COUNT(*) FROM blog_post_shares s WHERE s.post_id = p.id),
        p.repost_count = (SELECT COUNT(*) FROM blog_reposts r WHERE r.post_id = p.id);
    SET v_posts = ROW_COUNT();
    DELETE FROM blog_counter_dirty;
    UPDATE blog_comments c JOIN blog_comment_counter_dirty d ON d.comment_id = c.id
    SET c.like_count = (SELECT COUNT(*) FROM blog_comment_likes l WHERE l.comment_id = c.id);
    SET v_comments = ROW_COUNT();
    DELETE FROM blog_comment_counter_dirty;
    SELECT CAST(v_posts + v_comments AS SIGNED) AS recounted;
END$$

DELIMITER ;

-- Backfill from the tables (exact), once the triggers keep them current. Re-running is harmless.
UPDATE blog_posts p
SET p.like_count = (SELECT COUNT(*) FROM blog_likes l WHERE l.post_id = p.id),
    p.comment_count = (SELECT COUNT(*) FROM blog_comments c WHERE c.post_id = p.id AND c.deleted_at IS NULL),
    p.share_count = (SELECT COUNT(*) FROM blog_post_shares s WHERE s.post_id = p.id),
    p.repost_count = (SELECT COUNT(*) FROM blog_reposts r WHERE r.post_id = p.id);
UPDATE blog_comments c
SET c.like_count = (SELECT COUNT(*) FROM blog_comment_likes l WHERE l.comment_id = c.id);

-- ---- views: read the counters ----------------------------------------------------------------

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_blog_post_cards AS
SELECT p.id,
       p.slug,
       p.title,
       (SELECT m.url FROM blog_post_media m
        WHERE m.post_id = p.id AND m.kind = 'image' ORDER BY m.position LIMIT 1) AS image,
       (SELECT JSON_ARRAYAGG(JSON_OBJECT('kind', m.kind, 'url', m.url, 'width', m.width,
                                         'height', m.height, 'alt', m.alt) ORDER BY m.position)
        FROM blog_post_media m WHERE m.post_id = p.id) AS media_json,
       p.description,
       p.published_at,
       p.updated_at,
       p.status_id,
       p.featured_rank,
       c.id AS category_id,
       c.name AS category_name,
       pc.id AS category_parent_id,
       pc.name AS category_parent_name,
       s.id AS series_id,
       s.title AS series_title,
       s.part_label AS series_part_label,
       p.series_position,
       u.id AS author_id,
       u.name AS author_name,
       u.username AS author_username,
       u.profile_pic AS author_pic,
       CAST(p.like_count AS SIGNED) AS like_count,
       CAST(p.comment_count AS SIGNED) AS comment_count,
       CAST(p.share_count AS SIGNED) AS share_count,
       CAST(p.repost_count AS SIGNED) AS repost_count,
       CAST(p.view_count AS SIGNED) AS view_count
FROM blog_posts p
JOIN users u ON u.id = p.user_id
LEFT JOIN blog_categories c ON c.id = p.category_id
LEFT JOIN blog_categories pc ON pc.id = c.parent_id
LEFT JOIN blog_series s ON s.id = p.series_id;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_blog_comment_rows AS
SELECT m.id,
       m.post_id,
       m.parent_id,
       m.comment_text,
       m.created_at,
       m.updated_at,
       CAST(m.deleted_at IS NOT NULL AS SIGNED) AS deleted,
       u.id AS author_id,
       u.name AS author_name,
       u.username AS author_username,
       u.profile_pic AS author_pic,
       CAST(m.like_count AS SIGNED) AS like_count
FROM blog_comments m
JOIN users u ON u.id = m.user_id;

DELIMITER $$

-- ---- procedures ------------------------------------------------------------------------------

-- Boolean-mode terms for a search box: every word of 3+ characters must match as a prefix
-- (`+word*`); operators typed by the reader are stripped. NULL when no word qualifies (the
-- caller then falls back to a substring match).
CREATE OR REPLACE FUNCTION fn_blog_search_terms(p_query VARCHAR(100)) RETURNS VARCHAR(400)
DETERMINISTIC NO SQL SQL SECURITY INVOKER
BEGIN
    DECLARE v_rest VARCHAR(200) DEFAULT TRIM(REGEXP_REPLACE(COALESCE(p_query, ''), '[^[:alnum:]]+', ' '));
    DECLARE v_word VARCHAR(100);
    DECLARE v_terms VARCHAR(400) DEFAULT '';
    WHILE v_rest <> '' DO
        SET v_word = SUBSTRING_INDEX(v_rest, ' ', 1);
        SET v_rest = TRIM(SUBSTRING(v_rest, CHAR_LENGTH(v_word) + 1));
        IF CHAR_LENGTH(v_word) >= 3 THEN
            SET v_terms = CONCAT(v_terms, ' +', v_word, '*');
        END IF;
    END WHILE;
    RETURN NULLIF(TRIM(v_terms), '');
END$$

CREATE OR REPLACE PROCEDURE sp_blog_feed(
    IN p_category BIGINT, IN p_query VARCHAR(100),
    IN p_before_at DATETIME(6), IN p_before_id BIGINT, IN p_limit INT)
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    DECLARE v_limit INT DEFAULT LEAST(GREATEST(COALESCE(p_limit, 12), 1), 51);
    DECLARE v_terms VARCHAR(400) DEFAULT fn_blog_search_terms(p_query);
    DECLARE v_pattern VARCHAR(320) DEFAULT NULL;
    IF v_terms IS NULL AND p_query IS NOT NULL AND TRIM(p_query) <> '' THEN
        SET v_pattern = CONCAT('%',
            REPLACE(REPLACE(REPLACE(TRIM(p_query), '\\', '\\\\'), '%', '\\%'), '_', '\\_'), '%');
    END IF;
    -- The page of ids comes from blog_posts alone (an index range read stopped by LIMIT);
    -- only those rows are joined to the card view.
    SELECT v.*
    FROM (
        SELECT p.id, p.published_at
        FROM blog_posts p
        WHERE p.status_id = 2
          AND (p_category IS NULL
               OR p.category_id IN (SELECT c.id FROM blog_categories c
                                    WHERE c.id = p_category OR c.parent_id = p_category))
          AND (v_terms IS NULL OR MATCH (p.title, p.description) AGAINST (v_terms IN BOOLEAN MODE))
          AND (v_pattern IS NULL OR p.title LIKE v_pattern OR p.description LIKE v_pattern)
          AND (p_before_at IS NULL
               OR p.published_at < p_before_at
               OR (p.published_at = p_before_at AND p.id < p_before_id))
        ORDER BY p.published_at DESC, p.id DESC
        LIMIT v_limit
    ) page
    JOIN v_blog_post_cards v ON v.id = page.id
    ORDER BY page.published_at DESC, page.id DESC;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_post_neighbours(IN p_id BIGINT)
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    DECLARE v_at DATETIME(6);
    SELECT published_at INTO v_at FROM blog_posts WHERE id = p_id;
    (SELECT 'older' AS direction, n.id, COALESCE(n.slug, '') AS slug, n.title
     FROM blog_posts n
     WHERE n.status_id = 2 AND (n.published_at < v_at OR (n.published_at = v_at AND n.id < p_id))
     ORDER BY n.published_at DESC, n.id DESC LIMIT 1)
    UNION ALL
    (SELECT 'newer' AS direction, n.id, COALESCE(n.slug, '') AS slug, n.title
     FROM blog_posts n
     WHERE n.status_id = 2 AND (n.published_at > v_at OR (n.published_at = v_at AND n.id > p_id))
     ORDER BY n.published_at ASC, n.id ASC LIMIT 1);
END$$

CREATE OR REPLACE PROCEDURE sp_blog_post_like_set(IN p_post BIGINT, IN p_user CHAR(36), IN p_liked TINYINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    IF p_liked THEN
        INSERT IGNORE INTO blog_likes (post_id, user_id) VALUES (p_post, p_user);
    ELSE
        DELETE FROM blog_likes WHERE post_id = p_post AND user_id = p_user;
    END IF;
    SELECT CAST(p.like_count AS SIGNED) AS like_count,
           CAST(EXISTS(SELECT 1 FROM blog_likes WHERE post_id = p_post AND user_id = p_user) AS SIGNED) AS mine
    FROM blog_posts p WHERE p.id = p_post;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_comment_like_set(IN p_comment BIGINT, IN p_user CHAR(36), IN p_liked TINYINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    IF p_liked THEN
        INSERT IGNORE INTO blog_comment_likes (comment_id, user_id) VALUES (p_comment, p_user);
    ELSE
        DELETE FROM blog_comment_likes WHERE comment_id = p_comment AND user_id = p_user;
    END IF;
    SELECT CAST(c.like_count AS SIGNED) AS like_count,
           CAST(EXISTS(SELECT 1 FROM blog_comment_likes WHERE comment_id = p_comment AND user_id = p_user) AS SIGNED) AS mine
    FROM blog_comments c WHERE c.id = p_comment;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_post_share_record(IN p_post BIGINT, IN p_sharer CHAR(64), IN p_channel VARCHAR(16))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    INSERT IGNORE INTO blog_post_shares (post_id, sharer, channel) VALUES (p_post, p_sharer, p_channel);
    SELECT CAST(share_count AS SIGNED) AS share_count FROM blog_posts WHERE id = p_post;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_repost_set(IN p_post BIGINT, IN p_user CHAR(36), IN p_on TINYINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    IF p_on THEN
        INSERT IGNORE INTO blog_reposts (post_id, user_id) VALUES (p_post, p_user);
    ELSE
        DELETE FROM blog_reposts WHERE post_id = p_post AND user_id = p_user;
    END IF;
    SELECT CAST(p.repost_count AS SIGNED) AS repost_count,
           CAST(EXISTS(SELECT 1 FROM blog_reposts WHERE post_id = p_post AND user_id = p_user) AS SIGNED) AS mine
    FROM blog_posts p WHERE p.id = p_post;
END$$

CREATE OR REPLACE PROCEDURE sp_user_reposts(
    IN p_user CHAR(36), IN p_before_at DATETIME(6), IN p_before_id BIGINT, IN p_limit INT)
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    DECLARE v_limit INT DEFAULT LEAST(GREATEST(COALESCE(p_limit, 12), 1), 51);
    SELECT v.*, page.created_at AS reposted_at
    FROM (
        SELECT r.post_id, r.created_at
        FROM blog_reposts r JOIN blog_posts p ON p.id = r.post_id
        WHERE r.user_id = p_user AND p.status_id = 2
          AND (p_before_at IS NULL
               OR r.created_at < p_before_at
               OR (r.created_at = p_before_at AND r.post_id < p_before_id))
        ORDER BY r.created_at DESC, r.post_id DESC
        LIMIT v_limit
    ) page
    JOIN v_blog_post_cards v ON v.id = page.post_id
    ORDER BY page.created_at DESC, page.post_id DESC;
END$$

-- 7. Unread counts, capped at 100.
CREATE OR REPLACE PROCEDURE sp_notifications_unread_count(IN p_user CHAR(36))
SQL SECURITY INVOKER
BEGIN
    SELECT COUNT(*) AS unread
    FROM (SELECT 1 FROM user_notifications
          WHERE user_id = p_user AND read_at IS NULL LIMIT 100) AS capped;
END$$

CREATE OR REPLACE PROCEDURE sp_dm_unread_count(IN p_user CHAR(36) CHARACTER SET ascii)
SQL SECURITY INVOKER
BEGIN
    -- Conversations whose last message is past the reader's mark, checked for a message from
    -- the other person; capped at 100 like the notification badge.
    SELECT COUNT(*) AS unread FROM (
        SELECT 1
        FROM (
            SELECT c.id, c.last_message_id FROM dm_conversations c WHERE c.user_low = p_user
            UNION ALL
            SELECT c.id, c.last_message_id FROM dm_conversations c WHERE c.user_high = p_user
        ) mine
        LEFT JOIN dm_reads r ON r.conversation_id = mine.id AND r.user_id = p_user
        WHERE mine.last_message_id > COALESCE(r.last_read_id, 0)
          AND EXISTS(SELECT 1 FROM dm_messages x
                     WHERE x.conversation_id = mine.id AND x.sender_id <> p_user
                       AND x.id > COALESCE(r.last_read_id, 0))
        LIMIT 100
    ) capped;
END$$

-- The inbox: each side of the pair reads its own index in last_message_id order, newest
-- page of each is merged, then only those rows are joined.
CREATE OR REPLACE PROCEDURE sp_dm_conversations(
    IN p_user CHAR(36), IN p_before BIGINT, IN p_limit INT)
SQL SECURITY INVOKER
BEGIN
    DECLARE v_limit INT DEFAULT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 51);
    SELECT c.id, c.last_message_id, c.last_message_at,
           o.username AS other_username, o.name AS other_name, o.profile_pic AS other_avatar,
           LEFT(m.body, 140) AS last_body,
           (m.sender_id = p_user) AS last_from_me,
           (SELECT COUNT(*) FROM dm_messages x
             WHERE x.conversation_id = c.id AND x.sender_id <> p_user
               AND x.id > COALESCE(r.last_read_id, 0)) AS unread
    FROM (
        SELECT id, last_message_id FROM (
            (SELECT id, last_message_id FROM dm_conversations
             WHERE user_low = p_user AND last_message_id IS NOT NULL
               AND (p_before IS NULL OR last_message_id < p_before)
             ORDER BY last_message_id DESC LIMIT v_limit)
            UNION ALL
            (SELECT id, last_message_id FROM dm_conversations
             WHERE user_high = p_user AND last_message_id IS NOT NULL
               AND (p_before IS NULL OR last_message_id < p_before)
             ORDER BY last_message_id DESC LIMIT v_limit)
        ) both_sides
        ORDER BY last_message_id DESC LIMIT v_limit
    ) page
    JOIN dm_conversations c ON c.id = page.id
    JOIN users o ON o.id = IF(c.user_low = p_user, c.user_high, c.user_low)
    JOIN dm_messages m ON m.id = c.last_message_id
    LEFT JOIN dm_reads r ON r.conversation_id = c.id AND r.user_id = p_user
    ORDER BY c.last_message_id DESC;
END$$

DELIMITER ;
