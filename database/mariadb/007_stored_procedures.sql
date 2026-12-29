-- 007_stored_procedures.sql (PF-23)
--
-- Every statement the Rust API runs lives here; the API only CALLs these procedures.
-- Apply on the PRIMARY (dev/staging Osaka, prod Galera); the binlog / Galera carries the
-- column, views and procedures to the replicas. Re-runnable (CREATE OR REPLACE / IF NOT EXISTS).
--
-- All procedures are SQL SECURITY INVOKER: they run with the caller's own rights, so
-- portfolio_app keeps only DML + EXECUTE and portfolio_read only SELECT + EXECUTE.
-- Status ids: 1 = Draft, 2 = Published (blog_post_statuses).

SET NAMES utf8mb4;

-- ---- schema -------------------------------------------------------------------------------

ALTER TABLE blog_posts
    ADD COLUMN IF NOT EXISTS featured TINYINT(1) NOT NULL DEFAULT 0 AFTER status_id,
    ADD KEY IF NOT EXISTS idx_blog_posts_feed (status_id, published_at, id),
    ADD KEY IF NOT EXISTS idx_blog_posts_featured (status_id, featured, published_at);

-- ---- shared read shapes -------------------------------------------------------------------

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
       (SELECT COUNT(*) FROM blog_comments m WHERE m.post_id = p.id AND m.deleted_at IS NULL) AS comment_count
FROM blog_posts p
JOIN users u ON u.id = p.user_id
LEFT JOIN blog_categories c ON c.id = p.category_id;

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
       (SELECT COUNT(*) FROM blog_comment_likes cl WHERE cl.comment_id = m.id) AS like_count
FROM blog_comments m
JOIN users u ON u.id = m.user_id;

DELIMITER $$

-- ---- users and identities -----------------------------------------------------------------

CREATE OR REPLACE PROCEDURE sp_user_by_email(IN p_email VARCHAR(255))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT id, username, email, name, role, profile_pic, bio, created_at, password_hash
    FROM users WHERE email = p_email LIMIT 1;
END$$

CREATE OR REPLACE PROCEDURE sp_user_by_id(IN p_id CHAR(36))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT id, username, email, name, role, profile_pic, bio, created_at, password_hash
    FROM users WHERE id = p_id LIMIT 1;
END$$

CREATE OR REPLACE PROCEDURE sp_user_by_identity(IN p_provider VARCHAR(20), IN p_subject VARCHAR(255))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT u.id, u.username, u.email, u.name, u.role, u.profile_pic, u.bio, u.created_at, u.password_hash
    FROM user_identities i JOIN users u ON u.id = i.user_id
    WHERE i.provider = p_provider AND i.subject = p_subject LIMIT 1;
END$$

CREATE OR REPLACE PROCEDURE sp_user_insert(
    IN p_id CHAR(36), IN p_username VARCHAR(50), IN p_email VARCHAR(255), IN p_name VARCHAR(100),
    IN p_password_hash VARCHAR(255), IN p_role VARCHAR(20), IN p_profile_pic VARCHAR(1000),
    IN p_bio VARCHAR(1000), IN p_created_at DATETIME(6))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    INSERT INTO users (id, username, email, name, password_hash, role, profile_pic, bio, created_at)
    VALUES (p_id, p_username, p_email, p_name, p_password_hash, p_role, p_profile_pic, p_bio, p_created_at);
END$$

CREATE OR REPLACE PROCEDURE sp_user_set_password_hash(IN p_id CHAR(36), IN p_hash VARCHAR(255))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    UPDATE users SET password_hash = p_hash WHERE id = p_id;
END$$

CREATE OR REPLACE PROCEDURE sp_user_update_profile(
    IN p_id CHAR(36), IN p_name VARCHAR(100), IN p_username VARCHAR(50), IN p_bio VARCHAR(1000))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    UPDATE users SET name = p_name, username = p_username, bio = p_bio WHERE id = p_id;
END$$

CREATE OR REPLACE PROCEDURE sp_user_set_role(IN p_id CHAR(36), IN p_role VARCHAR(20))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    UPDATE users SET role = p_role WHERE id = p_id;
END$$

CREATE OR REPLACE PROCEDURE sp_identity_link(
    IN p_provider VARCHAR(20), IN p_subject VARCHAR(255), IN p_user_id CHAR(36), IN p_email VARCHAR(255))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    INSERT INTO user_identities (provider, subject, user_id, email, last_login_at)
    VALUES (p_provider, p_subject, p_user_id, p_email, UTC_TIMESTAMP(6));
END$$

CREATE OR REPLACE PROCEDURE sp_identity_touch(IN p_provider VARCHAR(20), IN p_subject VARCHAR(255))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    UPDATE user_identities SET last_login_at = UTC_TIMESTAMP(6)
    WHERE provider = p_provider AND subject = p_subject;
END$$

CREATE OR REPLACE PROCEDURE sp_identity_providers(IN p_user_id CHAR(36))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT DISTINCT provider FROM user_identities WHERE user_id = p_user_id ORDER BY provider;
END$$

-- ---- categories ---------------------------------------------------------------------------

CREATE OR REPLACE PROCEDURE sp_blog_categories()
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT c.id, c.name,
           (SELECT COUNT(*) FROM blog_posts p WHERE p.category_id = c.id AND p.status_id = 2) AS post_count
    FROM blog_categories c ORDER BY c.name;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_category_exists(IN p_id BIGINT)
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT CAST(EXISTS(SELECT 1 FROM blog_categories WHERE id = p_id) AS SIGNED) AS found;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_category_create(IN p_name VARCHAR(100))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    INSERT INTO blog_categories (name) VALUES (p_name);
    SELECT CAST(LAST_INSERT_ID() AS SIGNED) AS id;
END$$

-- found = 0 when the category does not exist; a duplicate name raises error 1062.
CREATE OR REPLACE PROCEDURE sp_blog_category_rename(IN p_id BIGINT, IN p_name VARCHAR(100))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    IF EXISTS(SELECT 1 FROM blog_categories WHERE id = p_id) THEN
        UPDATE blog_categories SET name = p_name WHERE id = p_id;
        SELECT CAST(1 AS SIGNED) AS found;
    ELSE
        SELECT CAST(0 AS SIGNED) AS found;
    END IF;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_category_delete(IN p_id BIGINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    DELETE FROM blog_categories WHERE id = p_id;
    SELECT CAST(ROW_COUNT() AS SIGNED) AS affected;
END$$

-- ---- posts: public reads ------------------------------------------------------------------

-- Published posts, newest first, keyset-paged: pass the last row's (published_at, id) to get
-- the next page. p_query matches title or summary (wildcards escaped here).
CREATE OR REPLACE PROCEDURE sp_blog_feed(
    IN p_category BIGINT, IN p_query VARCHAR(100),
    IN p_before_at DATETIME(6), IN p_before_id BIGINT, IN p_limit INT)
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    DECLARE v_limit INT DEFAULT LEAST(GREATEST(COALESCE(p_limit, 12), 1), 51);
    DECLARE v_pattern VARCHAR(320) DEFAULT NULL;
    IF p_query IS NOT NULL AND TRIM(p_query) <> '' THEN
        SET v_pattern = CONCAT('%',
            REPLACE(REPLACE(REPLACE(TRIM(p_query), '\\', '\\\\'), '%', '\\%'), '_', '\\_'), '%');
    END IF;
    SELECT * FROM v_blog_post_cards p
    WHERE p.status_id = 2
      AND (p_category IS NULL OR p.category_id = p_category)
      AND (v_pattern IS NULL OR p.title LIKE v_pattern OR p.description LIKE v_pattern)
      AND (p_before_at IS NULL
           OR p.published_at < p_before_at
           OR (p.published_at = p_before_at AND p.id < p_before_id))
    ORDER BY p.published_at DESC, p.id DESC
    LIMIT v_limit;
END$$

-- The hero: newest featured published post, else the newest published post.
CREATE OR REPLACE PROCEDURE sp_blog_featured()
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT * FROM v_blog_post_cards p
    WHERE p.status_id = 2
    ORDER BY p.featured DESC, p.published_at DESC, p.id DESC
    LIMIT 1;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_post(IN p_id BIGINT, IN p_viewer CHAR(36))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT v.*, p.content,
           CAST(EXISTS(SELECT 1 FROM blog_likes l WHERE l.post_id = v.id AND l.user_id = p_viewer) AS SIGNED) AS liked_by_me
    FROM v_blog_post_cards v JOIN blog_posts p ON p.id = v.id
    WHERE v.id = p_id;
END$$

-- One row per existing neighbour: direction 'older' or 'newer'.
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

CREATE OR REPLACE PROCEDURE sp_blog_post_id_by_slug(IN p_slug VARCHAR(120))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT id FROM blog_posts WHERE slug = p_slug;
END$$

-- ---- posts: editor ------------------------------------------------------------------------

-- Every post for the editor (p_status NULL = any), most recently touched first.
CREATE OR REPLACE PROCEDURE sp_blog_admin_posts(
    IN p_status INT, IN p_category BIGINT, IN p_query VARCHAR(100))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    DECLARE v_pattern VARCHAR(320) DEFAULT NULL;
    IF p_query IS NOT NULL AND TRIM(p_query) <> '' THEN
        SET v_pattern = CONCAT('%',
            REPLACE(REPLACE(REPLACE(TRIM(p_query), '\\', '\\\\'), '%', '\\%'), '_', '\\_'), '%');
    END IF;
    SELECT v.*, p.content, CAST(0 AS SIGNED) AS liked_by_me
    FROM v_blog_post_cards v JOIN blog_posts p ON p.id = v.id
    WHERE (p_status IS NULL OR v.status_id = p_status)
      AND (p_category IS NULL OR v.category_id = p_category)
      AND (v_pattern IS NULL OR v.title LIKE v_pattern OR v.description LIKE v_pattern)
    ORDER BY COALESCE(v.updated_at, v.published_at) DESC, v.id DESC
    LIMIT 500;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_post_insert(
    IN p_slug VARCHAR(120), IN p_title VARCHAR(255), IN p_image VARCHAR(1000), IN p_category BIGINT,
    IN p_description VARCHAR(4000), IN p_content LONGTEXT, IN p_status INT, IN p_featured TINYINT,
    IN p_user CHAR(36))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    INSERT INTO blog_posts (slug, title, image, category_id, description, content, status_id, featured, user_id, published_at)
    VALUES (p_slug, p_title, p_image, p_category, p_description, p_content, p_status, IF(p_featured, 1, 0), p_user, UTC_TIMESTAMP(6));
    SELECT CAST(LAST_INSERT_ID() AS SIGNED) AS id;
END$$

-- A draft going live is dated now; edits to a live post keep its date. p_slug NULL keeps the slug.
CREATE OR REPLACE PROCEDURE sp_blog_post_update(
    IN p_id BIGINT, IN p_title VARCHAR(255), IN p_image VARCHAR(1000), IN p_category BIGINT,
    IN p_description VARCHAR(4000), IN p_content LONGTEXT, IN p_status INT, IN p_featured TINYINT,
    IN p_slug VARCHAR(120))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    UPDATE blog_posts SET
        published_at = IF(status_id <> 2 AND p_status = 2, UTC_TIMESTAMP(6), published_at),
        title = p_title, image = p_image, category_id = p_category, description = p_description,
        content = p_content, status_id = p_status, featured = IF(p_featured, 1, 0),
        slug = COALESCE(p_slug, slug), updated_at = UTC_TIMESTAMP(6)
    WHERE id = p_id;
    SELECT CAST(ROW_COUNT() AS SIGNED) AS affected;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_post_delete(IN p_id BIGINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    DELETE FROM blog_posts WHERE id = p_id;
    SELECT CAST(ROW_COUNT() AS SIGNED) AS affected;
END$$

-- True while any post (cover or body) or profile still points at this upload path.
CREATE OR REPLACE PROCEDURE sp_media_referenced(IN p_path VARCHAR(1000))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    DECLARE v_like VARCHAR(1100) DEFAULT CONCAT('%',
        REPLACE(REPLACE(REPLACE(p_path, '\\', '\\\\'), '%', '\\%'), '_', '\\_'), '%');
    SELECT CAST(
        EXISTS(SELECT 1 FROM blog_posts WHERE image = p_path OR content LIKE v_like)
        OR EXISTS(SELECT 1 FROM users WHERE profile_pic = p_path) AS SIGNED) AS used;
END$$

-- ---- likes --------------------------------------------------------------------------------

CREATE OR REPLACE PROCEDURE sp_blog_post_like_set(IN p_post BIGINT, IN p_user CHAR(36), IN p_liked TINYINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    IF p_liked THEN
        INSERT IGNORE INTO blog_likes (post_id, user_id) VALUES (p_post, p_user);
    ELSE
        DELETE FROM blog_likes WHERE post_id = p_post AND user_id = p_user;
    END IF;
    SELECT (SELECT COUNT(*) FROM blog_likes WHERE post_id = p_post) AS like_count,
           (SELECT COUNT(*) FROM blog_likes WHERE post_id = p_post AND user_id = p_user) AS mine;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_comment_like_set(IN p_comment BIGINT, IN p_user CHAR(36), IN p_liked TINYINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    IF p_liked THEN
        INSERT IGNORE INTO blog_comment_likes (comment_id, user_id) VALUES (p_comment, p_user);
    ELSE
        DELETE FROM blog_comment_likes WHERE comment_id = p_comment AND user_id = p_user;
    END IF;
    SELECT (SELECT COUNT(*) FROM blog_comment_likes WHERE comment_id = p_comment) AS like_count,
           (SELECT COUNT(*) FROM blog_comment_likes WHERE comment_id = p_comment AND user_id = p_user) AS mine;
END$$

-- ---- comments -----------------------------------------------------------------------------

CREATE OR REPLACE PROCEDURE sp_blog_comments(IN p_post BIGINT, IN p_viewer CHAR(36))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT r.*,
           CAST(EXISTS(SELECT 1 FROM blog_comment_likes cl WHERE cl.comment_id = r.id AND cl.user_id = p_viewer) AS SIGNED) AS liked_by_me
    FROM v_blog_comment_rows r
    WHERE r.post_id = p_post
    ORDER BY r.created_at, r.id
    LIMIT 2000;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_comment(IN p_id BIGINT, IN p_viewer CHAR(36))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT r.*,
           CAST(EXISTS(SELECT 1 FROM blog_comment_likes cl WHERE cl.comment_id = r.id AND cl.user_id = p_viewer) AS SIGNED) AS liked_by_me
    FROM v_blog_comment_rows r
    WHERE r.id = p_id;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_comment_insert(
    IN p_post BIGINT, IN p_parent BIGINT, IN p_user CHAR(36), IN p_text VARCHAR(1000))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    INSERT INTO blog_comments (post_id, parent_id, user_id, comment_text) VALUES (p_post, p_parent, p_user, p_text);
    SELECT CAST(LAST_INSERT_ID() AS SIGNED) AS id;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_comment_update(IN p_id BIGINT, IN p_text VARCHAR(1000))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    UPDATE blog_comments SET comment_text = p_text, updated_at = UTC_TIMESTAMP(6)
    WHERE id = p_id AND deleted_at IS NULL;
END$$

-- The text goes too: a deleted comment keeps only its place in the thread.
CREATE OR REPLACE PROCEDURE sp_blog_comment_soft_delete(IN p_id BIGINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    UPDATE blog_comments SET comment_text = '', deleted_at = UTC_TIMESTAMP(6) WHERE id = p_id;
END$$

DELIMITER ;
