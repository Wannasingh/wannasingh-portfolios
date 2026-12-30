-- PF-31: id parameters and variables in ASCII, like the columns they are compared with.
--
-- Every user id (CHAR(36)) and reader hash (CHAR(64)) column is CHARACTER SET ascii, but a
-- procedure parameter or DECLAREd variable written as plain CHAR(36) takes the database
-- default, utf8mb4. Comparing the two converts the column side, so its index cannot be used:
-- on the lab dataset (PF-31) `WHERE user_id = p_user` read 100k reposts in 257 ms instead of
-- an index lookup in 0.4 ms. sp_user_by_id (the session check on every signed-in request)
-- had the same problem.
--
-- Generated from the definitions after 011 (SHOW CREATE PROCEDURE on a lab copy): each one
-- is re-created unchanged except that CHAR(36) / CHAR(64) parameters and variables now say
-- CHARACTER SET ascii. New procedures must declare id parameters the same way (CLAUDE.md).
-- Idempotent. Apply on the primary only.

DELIMITER $$

-- sp_blog_comment
CREATE OR REPLACE PROCEDURE `sp_blog_comment`(IN p_id BIGINT, IN p_viewer CHAR(36) CHARACTER SET ascii)
    READS SQL DATA
    SQL SECURITY INVOKER
BEGIN
    SELECT r.*,
           CAST(EXISTS(SELECT 1 FROM blog_comment_likes cl WHERE cl.comment_id = r.id AND cl.user_id = p_viewer) AS SIGNED) AS liked_by_me
    FROM v_blog_comment_rows r
    WHERE r.id = p_id;
END$$

-- sp_blog_comments
CREATE OR REPLACE PROCEDURE `sp_blog_comments`(IN p_post BIGINT, IN p_viewer CHAR(36) CHARACTER SET ascii)
    READS SQL DATA
    SQL SECURITY INVOKER
BEGIN
    SELECT r.*,
           CAST(EXISTS(SELECT 1 FROM blog_comment_likes cl WHERE cl.comment_id = r.id AND cl.user_id = p_viewer) AS SIGNED) AS liked_by_me
    FROM v_blog_comment_rows r
    WHERE r.post_id = p_post
    ORDER BY r.created_at, r.id
    LIMIT 2000;
END$$

-- sp_blog_comment_insert
CREATE OR REPLACE PROCEDURE `sp_blog_comment_insert`(
    IN p_post BIGINT, IN p_parent BIGINT, IN p_user CHAR(36) CHARACTER SET ascii, IN p_text TEXT)
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
BEGIN
    INSERT INTO blog_comments (post_id, parent_id, user_id, comment_text) VALUES (p_post, p_parent, p_user, p_text);
    SELECT CAST(LAST_INSERT_ID() AS SIGNED) AS id;
END$$

-- sp_blog_comment_like_set
CREATE OR REPLACE PROCEDURE `sp_blog_comment_like_set`(IN p_comment BIGINT, IN p_user CHAR(36) CHARACTER SET ascii, IN p_liked TINYINT)
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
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

-- sp_blog_post
CREATE OR REPLACE PROCEDURE `sp_blog_post`(IN p_id BIGINT, IN p_viewer CHAR(36) CHARACTER SET ascii)
    READS SQL DATA
    SQL SECURITY INVOKER
BEGIN
    SELECT v.*, p.content,
           CAST(EXISTS(SELECT 1 FROM blog_likes l WHERE l.post_id = v.id AND l.user_id = p_viewer) AS SIGNED) AS liked_by_me,
           CAST(EXISTS(SELECT 1 FROM blog_reposts r WHERE r.post_id = v.id AND r.user_id = p_viewer) AS SIGNED) AS reposted_by_me
    FROM v_blog_post_cards v JOIN blog_posts p ON p.id = v.id
    WHERE v.id = p_id;
END$$

-- sp_blog_post_insert
CREATE OR REPLACE PROCEDURE `sp_blog_post_insert`(
    IN p_slug VARCHAR(120), IN p_title VARCHAR(255), IN p_category BIGINT,
    IN p_series BIGINT, IN p_series_position SMALLINT,
    IN p_description VARCHAR(4000), IN p_content LONGTEXT, IN p_status INT, IN p_featured TINYINT,
    IN p_user CHAR(36) CHARACTER SET ascii, IN p_media JSON)
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
BEGIN
    DECLARE v_rank SMALLINT DEFAULT NULL;
    IF p_featured THEN
        SELECT COALESCE(MAX(featured_rank), 0) + 1 INTO v_rank FROM blog_posts;
    END IF;
    INSERT INTO blog_posts (slug, title, category_id, series_id, series_position, description,
                            content, status_id, featured_rank, user_id, published_at)
    VALUES (p_slug, p_title, p_category, p_series, IF(p_series IS NULL, NULL, p_series_position),
            p_description, p_content, p_status, v_rank, p_user, UTC_TIMESTAMP(6));
    SET @pf25_new_post = LAST_INSERT_ID();
    CALL sp_blog_post_media_set(@pf25_new_post, p_media);
    SELECT CAST(@pf25_new_post AS SIGNED) AS id;
END$$

-- sp_blog_post_like_set
CREATE OR REPLACE PROCEDURE `sp_blog_post_like_set`(IN p_post BIGINT, IN p_user CHAR(36) CHARACTER SET ascii, IN p_liked TINYINT)
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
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

-- sp_blog_post_share_record
CREATE OR REPLACE PROCEDURE `sp_blog_post_share_record`(IN p_post BIGINT, IN p_sharer CHAR(64) CHARACTER SET ascii, IN p_channel VARCHAR(16))
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
BEGIN
    INSERT IGNORE INTO blog_post_shares (post_id, sharer, channel) VALUES (p_post, p_sharer, p_channel);
    SELECT CAST(share_count AS SIGNED) AS share_count FROM blog_posts WHERE id = p_post;
END$$

-- sp_blog_post_view_record
CREATE OR REPLACE PROCEDURE `sp_blog_post_view_record`(IN p_post BIGINT, IN p_viewer CHAR(64) CHARACTER SET ascii)
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
BEGIN
    INSERT IGNORE INTO blog_post_views (post_id, viewer, viewed_on) VALUES (p_post, p_viewer, UTC_DATE());
    IF ROW_COUNT() > 0 THEN
        UPDATE blog_posts SET view_count = view_count + 1 WHERE id = p_post;
    END IF;
    SELECT CAST(view_count AS SIGNED) AS view_count FROM blog_posts WHERE id = p_post;
END$$

-- sp_blog_repost_set
CREATE OR REPLACE PROCEDURE `sp_blog_repost_set`(IN p_post BIGINT, IN p_user CHAR(36) CHARACTER SET ascii, IN p_on TINYINT)
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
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

-- sp_dm_block_set
CREATE OR REPLACE PROCEDURE `sp_dm_block_set`(IN p_blocker CHAR(36) CHARACTER SET ascii, IN p_blocked CHAR(36) CHARACTER SET ascii, IN p_on TINYINT)
    SQL SECURITY INVOKER
BEGIN
    IF p_on THEN
        INSERT IGNORE INTO dm_blocks (blocker_id, blocked_id) VALUES (p_blocker, p_blocked);
    ELSE
        DELETE FROM dm_blocks WHERE blocker_id = p_blocker AND blocked_id = p_blocked;
    END IF;
    SELECT p_on AS blocked;
END$$

-- sp_dm_conversations
CREATE OR REPLACE PROCEDURE `sp_dm_conversations`(
    IN p_user CHAR(36) CHARACTER SET ascii, IN p_before BIGINT, IN p_limit INT)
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

-- sp_dm_conversation_get
CREATE OR REPLACE PROCEDURE `sp_dm_conversation_get`(IN p_conversation BIGINT, IN p_user CHAR(36) CHARACTER SET ascii)
    SQL SECURITY INVOKER
BEGIN
    SELECT c.id, c.last_message_at,
           o.id AS other_id, o.username AS other_username, o.name AS other_name,
           o.profile_pic AS other_avatar,
           COALESCE(ro.last_read_id, 0) AS other_last_read_id,
           EXISTS(SELECT 1 FROM dm_blocks b WHERE b.blocker_id = p_user AND b.blocked_id = o.id) AS blocked_by_me,
           EXISTS(SELECT 1 FROM dm_blocks b WHERE b.blocker_id = o.id AND b.blocked_id = p_user) AS blocked_me
    FROM dm_conversations c
    JOIN users o ON o.id = IF(c.user_low = p_user, c.user_high, c.user_low)
    LEFT JOIN dm_reads ro ON ro.conversation_id = c.id AND ro.user_id = o.id
    WHERE c.id = p_conversation AND p_user IN (c.user_low, c.user_high);
END$$

-- sp_dm_conversation_open
CREATE OR REPLACE PROCEDURE `sp_dm_conversation_open`(IN p_me CHAR(36) CHARACTER SET ascii, IN p_other CHAR(36) CHARACTER SET ascii)
    SQL SECURITY INVOKER
BEGIN
    DECLARE v_low CHAR(36) CHARACTER SET ascii DEFAULT LEAST(p_me, p_other);
    DECLARE v_high CHAR(36) CHARACTER SET ascii DEFAULT GREATEST(p_me, p_other);
    DECLARE v_id BIGINT DEFAULT NULL;
    SELECT id INTO v_id FROM dm_conversations WHERE user_low = v_low AND user_high = v_high;
    IF v_id IS NULL THEN
        IF EXISTS(SELECT 1 FROM dm_blocks
                  WHERE (blocker_id = p_me AND blocked_id = p_other)
                     OR (blocker_id = p_other AND blocked_id = p_me)) THEN
            SET v_id = 0;
        ELSE
            INSERT IGNORE INTO dm_conversations (user_low, user_high) VALUES (v_low, v_high);
            SELECT id INTO v_id FROM dm_conversations WHERE user_low = v_low AND user_high = v_high;
        END IF;
    END IF;
    SELECT v_id AS id;
END$$

-- sp_dm_mark_read
CREATE OR REPLACE PROCEDURE `sp_dm_mark_read`(IN p_conversation BIGINT, IN p_user CHAR(36) CHARACTER SET ascii)
    SQL SECURITY INVOKER
proc: BEGIN
    DECLARE v_last BIGINT DEFAULT NULL;
    IF NOT EXISTS(SELECT 1 FROM dm_conversations
                  WHERE id = p_conversation AND p_user IN (user_low, user_high)) THEN
        SELECT 0 AS ok;
        LEAVE proc;
    END IF;
    SELECT COALESCE(MAX(id), 0) INTO v_last FROM dm_messages WHERE conversation_id = p_conversation;
    INSERT INTO dm_reads (conversation_id, user_id, last_read_id) VALUES (p_conversation, p_user, v_last)
    ON DUPLICATE KEY UPDATE last_read_id = GREATEST(last_read_id, v_last);
    SELECT 1 AS ok;
END$$

-- sp_dm_message_send
CREATE OR REPLACE PROCEDURE `sp_dm_message_send`(
    IN p_conversation BIGINT, IN p_sender CHAR(36) CHARACTER SET ascii, IN p_body TEXT)
    SQL SECURITY INVOKER
proc: BEGIN
    DECLARE v_other CHAR(36) CHARACTER SET ascii DEFAULT NULL;
    DECLARE v_id BIGINT;
    SELECT IF(user_low = p_sender, user_high, user_low) INTO v_other
    FROM dm_conversations WHERE id = p_conversation AND p_sender IN (user_low, user_high);
    IF v_other IS NULL THEN
        SELECT 0 AS id;
        LEAVE proc;
    END IF;
    IF EXISTS(SELECT 1 FROM dm_blocks
              WHERE (blocker_id = v_other AND blocked_id = p_sender)
                 OR (blocker_id = p_sender AND blocked_id = v_other)) THEN
        SELECT -1 AS id;
        LEAVE proc;
    END IF;
    IF (SELECT COUNT(*) FROM dm_messages
        WHERE sender_id = p_sender AND created_at > UTC_TIMESTAMP(6) - INTERVAL 10 MINUTE) >= 30 THEN
        SELECT -2 AS id;
        LEAVE proc;
    END IF;
    INSERT INTO dm_messages (conversation_id, sender_id, body) VALUES (p_conversation, p_sender, p_body);
    SET v_id = LAST_INSERT_ID();
    UPDATE dm_conversations SET last_message_id = v_id, last_message_at = UTC_TIMESTAMP(6)
    WHERE id = p_conversation;
    INSERT INTO dm_reads (conversation_id, user_id, last_read_id) VALUES (p_conversation, p_sender, v_id)
    ON DUPLICATE KEY UPDATE last_read_id = GREATEST(last_read_id, v_id);
    SELECT v_id AS id;
END$$

-- sp_dm_unread_count
CREATE OR REPLACE PROCEDURE `sp_dm_unread_count`(IN p_user CHAR(36) CHARACTER SET ascii)
    SQL SECURITY INVOKER
BEGIN
    
    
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

-- sp_identity_link
CREATE OR REPLACE PROCEDURE `sp_identity_link`(
    IN p_provider VARCHAR(20), IN p_subject VARCHAR(255), IN p_user_id CHAR(36) CHARACTER SET ascii, IN p_email VARCHAR(255))
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
BEGIN
    INSERT INTO user_identities (provider, subject, user_id, email, last_login_at)
    VALUES (p_provider, p_subject, p_user_id, p_email, UTC_TIMESTAMP(6));
END$$

-- sp_identity_providers
CREATE OR REPLACE PROCEDURE `sp_identity_providers`(IN p_user_id CHAR(36) CHARACTER SET ascii)
    READS SQL DATA
    SQL SECURITY INVOKER
BEGIN
    SELECT DISTINCT provider FROM user_identities WHERE user_id = p_user_id ORDER BY provider;
END$$

-- sp_notifications_list
CREATE OR REPLACE PROCEDURE `sp_notifications_list`(
    IN p_user CHAR(36) CHARACTER SET ascii, IN p_before BIGINT, IN p_limit INT)
    SQL SECURITY INVOKER
BEGIN
    SELECT n.id, n.kind, n.created_at, n.read_at,
           a.username AS actor_username, a.name AS actor_name, a.profile_pic AS actor_avatar,
           p.slug AS post_slug, p.title AS post_title,
           n.comment_id,
           CASE WHEN c.deleted_at IS NULL THEN LEFT(c.comment_text, 140) END AS comment_excerpt
    FROM user_notifications n
    LEFT JOIN users a ON a.id = n.actor_id
    LEFT JOIN blog_posts p ON p.id = n.post_id
    LEFT JOIN blog_comments c ON c.id = n.comment_id
    WHERE n.user_id = p_user
      AND (p_before IS NULL OR n.id < p_before)
      AND (n.comment_id IS NULL OR n.kind = 'report' OR c.deleted_at IS NULL)
    ORDER BY n.id DESC
    LIMIT p_limit;
END$$

-- sp_notifications_mark_read
CREATE OR REPLACE PROCEDURE `sp_notifications_mark_read`(IN p_user CHAR(36) CHARACTER SET ascii, IN p_up_to BIGINT)
    SQL SECURITY INVOKER
BEGIN
    UPDATE user_notifications SET read_at = UTC_TIMESTAMP(6)
    WHERE user_id = p_user AND read_at IS NULL AND (p_up_to IS NULL OR id <= p_up_to);
    SELECT ROW_COUNT() AS changed;
END$$

-- sp_notifications_unread_count
CREATE OR REPLACE PROCEDURE `sp_notifications_unread_count`(IN p_user CHAR(36) CHARACTER SET ascii)
    SQL SECURITY INVOKER
BEGIN
    SELECT COUNT(*) AS unread
    FROM (SELECT 1 FROM user_notifications
          WHERE user_id = p_user AND read_at IS NULL LIMIT 100) AS capped;
END$$

-- sp_report_create
CREATE OR REPLACE PROCEDURE `sp_report_create`(
    IN p_post BIGINT, IN p_comment BIGINT, IN p_reporter CHAR(36) CHARACTER SET ascii,
    IN p_reason VARCHAR(20), IN p_note VARCHAR(500))
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
BEGIN
    INSERT IGNORE INTO blog_reports (post_id, comment_id, reporter_id, reason, note)
    VALUES (p_post, p_comment, p_reporter, p_reason, NULLIF(TRIM(p_note), ''));
    SELECT CAST(ROW_COUNT() AS SIGNED) AS created;
END$$

-- sp_report_resolve
CREATE OR REPLACE PROCEDURE `sp_report_resolve`(
    IN p_id BIGINT, IN p_status VARCHAR(10), IN p_action VARCHAR(20), IN p_admin CHAR(36) CHARACTER SET ascii)
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
BEGIN
    DECLARE v_target BIGINT;
    SELECT target_key INTO v_target FROM blog_reports WHERE id = p_id;
    UPDATE blog_reports
    SET status = p_status, action = p_action, resolved_at = UTC_TIMESTAMP(6), resolved_by = p_admin
    WHERE target_key = v_target AND status = 'open';
    SELECT CAST(ROW_COUNT() AS SIGNED) AS affected;
END$$

-- sp_user_by_id
CREATE OR REPLACE PROCEDURE `sp_user_by_id`(IN p_id CHAR(36) CHARACTER SET ascii)
    READS SQL DATA
    SQL SECURITY INVOKER
BEGIN
    SELECT id, username, email, name, role, profile_pic, bio, created_at, password_hash
    FROM users WHERE id = p_id LIMIT 1;
END$$

-- sp_user_insert
CREATE OR REPLACE PROCEDURE `sp_user_insert`(
    IN p_id CHAR(36) CHARACTER SET ascii, IN p_username VARCHAR(50), IN p_email VARCHAR(255), IN p_name VARCHAR(100),
    IN p_password_hash VARCHAR(255), IN p_role VARCHAR(20), IN p_profile_pic VARCHAR(1000),
    IN p_bio VARCHAR(1000), IN p_created_at DATETIME(6))
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
BEGIN
    INSERT INTO users (id, username, email, name, password_hash, role, profile_pic, bio, created_at)
    VALUES (p_id, p_username, p_email, p_name, p_password_hash, p_role, p_profile_pic, p_bio, p_created_at);
END$$

-- sp_user_reposts
CREATE OR REPLACE PROCEDURE `sp_user_reposts`(
    IN p_user CHAR(36) CHARACTER SET ascii, IN p_before_at DATETIME(6), IN p_before_id BIGINT, IN p_limit INT)
    READS SQL DATA
    SQL SECURITY INVOKER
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

-- sp_user_set_password_hash
CREATE OR REPLACE PROCEDURE `sp_user_set_password_hash`(IN p_id CHAR(36) CHARACTER SET ascii, IN p_hash VARCHAR(255))
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
BEGIN
    UPDATE users SET password_hash = p_hash WHERE id = p_id;
END$$

-- sp_user_set_role
CREATE OR REPLACE PROCEDURE `sp_user_set_role`(IN p_id CHAR(36) CHARACTER SET ascii, IN p_role VARCHAR(20))
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
BEGIN
    UPDATE users SET role = p_role WHERE id = p_id;
END$$

-- sp_user_update_profile
CREATE OR REPLACE PROCEDURE `sp_user_update_profile`(
    IN p_id CHAR(36) CHARACTER SET ascii, IN p_name VARCHAR(100), IN p_username VARCHAR(50), IN p_bio VARCHAR(1000))
    MODIFIES SQL DATA
    SQL SECURITY INVOKER
BEGIN
    UPDATE users SET name = p_name, username = p_username, bio = p_bio WHERE id = p_id;
END$$

DELIMITER ;
