-- 010_messages_notifications.sql (PF-14)
--
-- Direct messages between two signed-in people, and notifications about activity on your
-- posts and comments. Apply on the PRIMARY after 009 (dump first). Re-runnable.
--
-- Notifications are written by triggers on the engagement tables, so every existing
-- procedure that inserts a comment, like, repost or report produces them without a change:
--   comment       a top-level comment on your post
--   reply         a reply to your comment
--   like_post     someone liked your post          (removed again on unlike while unread)
--   like_comment  someone liked your comment       (removed again on unlike while unread)
--   repost        someone reposted your post       (removed again on un-repost while unread)
--   report        a new report (to every admin)
-- Nobody is notified about their own action. dedupe_key keeps like/unlike/like to one row.
--
-- The Oracle-era `notifications` and `messages` tables (003) are not used and not touched.
-- Triggers run as their DEFINER (the account applying this file); the app accounts need
-- nothing new beyond EXECUTE, which they already have.

SET NAMES utf8mb4;

-- ---------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------

-- One row per pair of people; user_low < user_high so a pair can exist only once.
CREATE TABLE IF NOT EXISTS dm_conversations (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_low CHAR(36) CHARACTER SET ascii NOT NULL,
    user_high CHAR(36) CHARACTER SET ascii NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    last_message_id BIGINT NULL,
    last_message_at DATETIME(6) NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_dm_conversations_pair (user_low, user_high),
    KEY idx_dm_conversations_low (user_low, last_message_at),
    KEY idx_dm_conversations_high (user_high, last_message_at),
    CONSTRAINT fk_dm_conversations_low FOREIGN KEY (user_low) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_dm_conversations_high FOREIGN KEY (user_high) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT chk_dm_conversations_order CHECK (user_low < user_high)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

CREATE TABLE IF NOT EXISTS dm_messages (
    id BIGINT NOT NULL AUTO_INCREMENT,
    conversation_id BIGINT NOT NULL,
    sender_id CHAR(36) CHARACTER SET ascii NOT NULL,
    body TEXT NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    PRIMARY KEY (id),
    KEY idx_dm_messages_conversation (conversation_id, id),
    KEY idx_dm_messages_sender (sender_id, created_at),
    CONSTRAINT fk_dm_messages_conversation FOREIGN KEY (conversation_id) REFERENCES dm_conversations (id) ON DELETE CASCADE,
    CONSTRAINT fk_dm_messages_sender FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT chk_dm_messages_body CHECK (CHAR_LENGTH(body) BETWEEN 1 AND 2000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

-- How far each person has read; unread = messages from the other person after this id.
CREATE TABLE IF NOT EXISTS dm_reads (
    conversation_id BIGINT NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii NOT NULL,
    last_read_id BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (conversation_id, user_id),
    CONSTRAINT fk_dm_reads_conversation FOREIGN KEY (conversation_id) REFERENCES dm_conversations (id) ON DELETE CASCADE,
    CONSTRAINT fk_dm_reads_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

-- blocker no longer receives messages from blocked (in any conversation).
CREATE TABLE IF NOT EXISTS dm_blocks (
    blocker_id CHAR(36) CHARACTER SET ascii NOT NULL,
    blocked_id CHAR(36) CHARACTER SET ascii NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    PRIMARY KEY (blocker_id, blocked_id),
    CONSTRAINT fk_dm_blocks_blocker FOREIGN KEY (blocker_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_dm_blocks_blocked FOREIGN KEY (blocked_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

CREATE TABLE IF NOT EXISTS user_notifications (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id CHAR(36) CHARACTER SET ascii NOT NULL COMMENT 'recipient',
    actor_id CHAR(36) CHARACTER SET ascii NULL,
    kind VARCHAR(20) CHARACTER SET ascii NOT NULL,
    post_id BIGINT NULL,
    comment_id BIGINT NULL,
    report_id BIGINT NULL,
    dedupe_key VARCHAR(80) CHARACTER SET ascii NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    read_at DATETIME(6) NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_user_notifications_dedupe (user_id, dedupe_key),
    KEY idx_user_notifications_recipient (user_id, id),
    KEY idx_user_notifications_unread (user_id, read_at),
    CONSTRAINT fk_user_notifications_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_user_notifications_actor FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_user_notifications_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE,
    CONSTRAINT fk_user_notifications_comment FOREIGN KEY (comment_id) REFERENCES blog_comments (id) ON DELETE CASCADE,
    CONSTRAINT fk_user_notifications_report FOREIGN KEY (report_id) REFERENCES blog_reports (id) ON DELETE CASCADE,
    CONSTRAINT chk_user_notifications_kind CHECK (kind IN
        ('comment', 'reply', 'like_post', 'like_comment', 'repost', 'report'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

-- ---------------------------------------------------------------------------------------
-- Triggers: activity -> notifications
-- ---------------------------------------------------------------------------------------

DELIMITER $$

CREATE OR REPLACE TRIGGER trg_blog_comments_notify AFTER INSERT ON blog_comments FOR EACH ROW
BEGIN
    DECLARE v_owner CHAR(36) CHARACTER SET ascii;
    IF NEW.parent_id IS NULL THEN
        SELECT user_id INTO v_owner FROM blog_posts WHERE id = NEW.post_id;
        IF v_owner IS NOT NULL AND v_owner <> NEW.user_id THEN
            INSERT IGNORE INTO user_notifications (user_id, actor_id, kind, post_id, comment_id, dedupe_key)
            VALUES (v_owner, NEW.user_id, 'comment', NEW.post_id, NEW.id, CONCAT('comment:', NEW.id));
        END IF;
    ELSE
        SELECT user_id INTO v_owner FROM blog_comments WHERE id = NEW.parent_id;
        IF v_owner IS NOT NULL AND v_owner <> NEW.user_id THEN
            INSERT IGNORE INTO user_notifications (user_id, actor_id, kind, post_id, comment_id, dedupe_key)
            VALUES (v_owner, NEW.user_id, 'reply', NEW.post_id, NEW.id, CONCAT('reply:', NEW.id));
        END IF;
    END IF;
END$$

CREATE OR REPLACE TRIGGER trg_blog_likes_notify AFTER INSERT ON blog_likes FOR EACH ROW
BEGIN
    INSERT IGNORE INTO user_notifications (user_id, actor_id, kind, post_id, dedupe_key)
    SELECT p.user_id, NEW.user_id, 'like_post', NEW.post_id, CONCAT('like_post:', NEW.post_id, ':', NEW.user_id)
    FROM blog_posts p WHERE p.id = NEW.post_id AND p.user_id <> NEW.user_id;
END$$

CREATE OR REPLACE TRIGGER trg_blog_likes_unnotify AFTER DELETE ON blog_likes FOR EACH ROW
BEGIN
    DELETE FROM user_notifications
    WHERE dedupe_key = CONCAT('like_post:', OLD.post_id, ':', OLD.user_id) AND read_at IS NULL;
END$$

CREATE OR REPLACE TRIGGER trg_blog_comment_likes_notify AFTER INSERT ON blog_comment_likes FOR EACH ROW
BEGIN
    INSERT IGNORE INTO user_notifications (user_id, actor_id, kind, post_id, comment_id, dedupe_key)
    SELECT c.user_id, NEW.user_id, 'like_comment', c.post_id, NEW.comment_id,
           CONCAT('like_comment:', NEW.comment_id, ':', NEW.user_id)
    FROM blog_comments c WHERE c.id = NEW.comment_id AND c.user_id <> NEW.user_id;
END$$

CREATE OR REPLACE TRIGGER trg_blog_comment_likes_unnotify AFTER DELETE ON blog_comment_likes FOR EACH ROW
BEGIN
    DELETE FROM user_notifications
    WHERE dedupe_key = CONCAT('like_comment:', OLD.comment_id, ':', OLD.user_id) AND read_at IS NULL;
END$$

CREATE OR REPLACE TRIGGER trg_blog_reposts_notify AFTER INSERT ON blog_reposts FOR EACH ROW
BEGIN
    INSERT IGNORE INTO user_notifications (user_id, actor_id, kind, post_id, dedupe_key)
    SELECT p.user_id, NEW.user_id, 'repost', NEW.post_id, CONCAT('repost:', NEW.post_id, ':', NEW.user_id)
    FROM blog_posts p WHERE p.id = NEW.post_id AND p.user_id <> NEW.user_id;
END$$

CREATE OR REPLACE TRIGGER trg_blog_reposts_unnotify AFTER DELETE ON blog_reposts FOR EACH ROW
BEGIN
    DELETE FROM user_notifications
    WHERE dedupe_key = CONCAT('repost:', OLD.post_id, ':', OLD.user_id) AND read_at IS NULL;
END$$

CREATE OR REPLACE TRIGGER trg_blog_reports_notify AFTER INSERT ON blog_reports FOR EACH ROW
BEGIN
    INSERT IGNORE INTO user_notifications (user_id, actor_id, kind, post_id, comment_id, report_id, dedupe_key)
    SELECT u.id, NEW.reporter_id, 'report', NEW.post_id, NEW.comment_id, NEW.id, CONCAT('report:', NEW.id)
    FROM users u WHERE u.role = 'admin' AND u.id <> NEW.reporter_id;
END$$

-- ---------------------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------------------

-- Newest first, keyset by id (p_before NULL = from the top). Comments that were deleted
-- since are left out; the post and comment text come along for the list.
CREATE OR REPLACE PROCEDURE sp_notifications_list(
    IN p_user CHAR(36), IN p_before BIGINT, IN p_limit INT)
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

CREATE OR REPLACE PROCEDURE sp_notifications_unread_count(IN p_user CHAR(36))
SQL SECURITY INVOKER
BEGIN
    SELECT COUNT(*) AS unread FROM user_notifications WHERE user_id = p_user AND read_at IS NULL;
END$$

-- Marks everything up to p_up_to (NULL = everything) as read; answers how many changed.
CREATE OR REPLACE PROCEDURE sp_notifications_mark_read(IN p_user CHAR(36), IN p_up_to BIGINT)
SQL SECURITY INVOKER
BEGIN
    UPDATE user_notifications SET read_at = UTC_TIMESTAMP(6)
    WHERE user_id = p_user AND read_at IS NULL AND (p_up_to IS NULL OR id <= p_up_to);
    SELECT ROW_COUNT() AS changed;
END$$

-- ---------------------------------------------------------------------------------------
-- Direct messages
-- ---------------------------------------------------------------------------------------

-- The conversation between two people, created on first use. Answers its id, or
-- 0 when one of them has blocked the other (no new conversation then).
CREATE OR REPLACE PROCEDURE sp_dm_conversation_open(IN p_me CHAR(36), IN p_other CHAR(36))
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

-- One conversation as p_user sees it; no row when p_user is not in it.
CREATE OR REPLACE PROCEDURE sp_dm_conversation_get(IN p_conversation BIGINT, IN p_user CHAR(36))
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

-- p_user's conversations that have messages, most recent first, keyset by
-- (last_message_id) since ids grow with time.
CREATE OR REPLACE PROCEDURE sp_dm_conversations(
    IN p_user CHAR(36), IN p_before BIGINT, IN p_limit INT)
SQL SECURITY INVOKER
BEGIN
    SELECT c.id, c.last_message_id, c.last_message_at,
           o.username AS other_username, o.name AS other_name, o.profile_pic AS other_avatar,
           LEFT(m.body, 140) AS last_body,
           (m.sender_id = p_user) AS last_from_me,
           (SELECT COUNT(*) FROM dm_messages x
             WHERE x.conversation_id = c.id AND x.sender_id <> p_user
               AND x.id > COALESCE(r.last_read_id, 0)) AS unread
    FROM dm_conversations c
    JOIN users o ON o.id = IF(c.user_low = p_user, c.user_high, c.user_low)
    JOIN dm_messages m ON m.id = c.last_message_id
    LEFT JOIN dm_reads r ON r.conversation_id = c.id AND r.user_id = p_user
    WHERE p_user IN (c.user_low, c.user_high)
      AND (p_before IS NULL OR c.last_message_id < p_before)
    ORDER BY c.last_message_id DESC
    LIMIT p_limit;
END$$

-- Conversations with at least one unread message for p_user (the badge).
CREATE OR REPLACE PROCEDURE sp_dm_unread_count(IN p_user CHAR(36))
SQL SECURITY INVOKER
BEGIN
    SELECT COUNT(*) AS unread
    FROM dm_conversations c
    LEFT JOIN dm_reads r ON r.conversation_id = c.id AND r.user_id = p_user
    WHERE p_user IN (c.user_low, c.user_high)
      AND EXISTS(SELECT 1 FROM dm_messages x
                 WHERE x.conversation_id = c.id AND x.sender_id <> p_user
                   AND x.id > COALESCE(r.last_read_id, 0));
END$$

-- Messages, newest first, keyset by id. The caller checks membership first.
CREATE OR REPLACE PROCEDURE sp_dm_messages(
    IN p_conversation BIGINT, IN p_before BIGINT, IN p_limit INT)
SQL SECURITY INVOKER
BEGIN
    SELECT m.id, m.body, m.created_at, u.username AS sender_username
    FROM dm_messages m
    JOIN users u ON u.id = m.sender_id
    WHERE m.conversation_id = p_conversation AND (p_before IS NULL OR m.id < p_before)
    ORDER BY m.id DESC
    LIMIT p_limit;
END$$

-- Sends one message. Answers the new id, or
--   0  not a member of the conversation
--  -1  the other person has blocked the sender, or the sender blocked them
--  -2  over the limit: 30 messages in 10 minutes per sender
CREATE OR REPLACE PROCEDURE sp_dm_message_send(
    IN p_conversation BIGINT, IN p_sender CHAR(36), IN p_body TEXT)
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

-- Everything in the conversation is read by p_user. Answers 0 when not a member.
CREATE OR REPLACE PROCEDURE sp_dm_mark_read(IN p_conversation BIGINT, IN p_user CHAR(36))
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

CREATE OR REPLACE PROCEDURE sp_dm_block_set(IN p_blocker CHAR(36), IN p_blocked CHAR(36), IN p_on TINYINT)
SQL SECURITY INVOKER
BEGIN
    IF p_on THEN
        INSERT IGNORE INTO dm_blocks (blocker_id, blocked_id) VALUES (p_blocker, p_blocked);
    ELSE
        DELETE FROM dm_blocks WHERE blocker_id = p_blocker AND blocked_id = p_blocked;
    END IF;
    SELECT p_on AS blocked;
END$$

DELIMITER ;
