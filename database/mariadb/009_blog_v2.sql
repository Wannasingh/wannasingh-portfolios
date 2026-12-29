-- 009_blog_v2.sql (PF-25)
--
-- Blog v2: media gallery, featured carousel order, views, reposts, reports, sub-categories,
-- series, Markdown comments; plus schema clean-up. Apply on the PRIMARY after 008.
-- Re-runnable: every step checks before it changes anything.
--
-- Normalisation in this file
--   - blog_posts.image (one cover) -> blog_post_media (up to 5 ordered items). The cover is
--     the first image; v_blog_post_cards still exposes it as `image`.
--   - blog_posts.featured (flag) -> featured_rank (carousel order; NULL = not featured).
--   - blog_likes: surrogate id dropped, (post_id, user_id) is the primary key, like
--     blog_comment_likes.
--   - blog_posts.slug NOT NULL (006 filled every row); comment_text VARCHAR(1000) -> TEXT.
--   - blog_categories: one level of sub-categories; names unique per parent.
--   - blog_posts.view_count is a counter kept by sp_blog_post_view_record, because a view is
--     written on every read and counting rows each time would grow without bound.
-- `notifications` and `messages` (Oracle-era) are not used by the API; they are left as is.

SET NAMES utf8mb4;

DELIMITER $$
CREATE OR REPLACE PROCEDURE tmp_pf25_exec_if(IN p_cond INT, IN p_sql LONGTEXT)
BEGIN
    IF p_cond THEN
        SET @tmp_pf25_sql = p_sql;
        PREPARE stmt FROM @tmp_pf25_sql;
        EXECUTE stmt;
        DEALLOCATE PREPARE stmt;
    END IF;
END$$
CREATE OR REPLACE FUNCTION tmp_pf25_has_column(p_table VARCHAR(64), p_column VARCHAR(64)) RETURNS INT
READS SQL DATA
BEGIN
    RETURN (SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND COLUMN_NAME = p_column);
END$$
CREATE OR REPLACE FUNCTION tmp_pf25_has_fk(p_name VARCHAR(64)) RETURNS INT
READS SQL DATA
BEGIN
    RETURN (SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS
            WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = p_name);
END$$
DELIMITER ;

-- ---- blog_likes: composite primary key ----------------------------------------------------
CALL tmp_pf25_exec_if(tmp_pf25_has_column('blog_likes', 'id'),
    'ALTER TABLE blog_likes DROP PRIMARY KEY, DROP COLUMN id, ADD PRIMARY KEY (post_id, user_id),
     ADD KEY idx_blog_likes_user (user_id), DROP KEY uq_blog_likes_post_user');

-- ---- comments: Markdown needs room ----------------------------------------------------------
ALTER TABLE blog_comments MODIFY comment_text TEXT NOT NULL;

-- ---- categories: one level of sub-categories --------------------------------------------------
ALTER TABLE blog_categories
    ADD COLUMN IF NOT EXISTS parent_id BIGINT NULL AFTER id,
    ADD COLUMN IF NOT EXISTS parent_key BIGINT AS (COALESCE(parent_id, 0)) STORED,
    ADD KEY IF NOT EXISTS idx_blog_categories_parent (parent_id);
CALL tmp_pf25_exec_if(1 - tmp_pf25_has_fk('fk_blog_categories_parent'),
    'ALTER TABLE blog_categories ADD CONSTRAINT fk_blog_categories_parent
     FOREIGN KEY (parent_id) REFERENCES blog_categories (id)');
ALTER TABLE blog_categories
    DROP KEY IF EXISTS uq_blog_categories_name,
    ADD UNIQUE KEY IF NOT EXISTS uq_blog_categories_parent_name (parent_key, name);

-- ---- series (Part / Chapter / Episode) --------------------------------------------------------
CREATE TABLE IF NOT EXISTS blog_series (
    id BIGINT NOT NULL AUTO_INCREMENT,
    title VARCHAR(200) NOT NULL,
    part_label VARCHAR(10) CHARACTER SET ascii NOT NULL DEFAULT 'part',
    description VARCHAR(1000) NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    PRIMARY KEY (id),
    UNIQUE KEY uq_blog_series_title (title),
    CONSTRAINT chk_blog_series_label CHECK (part_label IN ('part', 'chapter', 'episode'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

-- ---- posts: series, featured order, view counter, slug NOT NULL --------------------------------
ALTER TABLE blog_posts
    MODIFY slug VARCHAR(120) CHARACTER SET ascii NOT NULL,
    ADD COLUMN IF NOT EXISTS series_id BIGINT NULL AFTER category_id,
    ADD COLUMN IF NOT EXISTS series_position SMALLINT UNSIGNED NULL AFTER series_id,
    ADD COLUMN IF NOT EXISTS featured_rank SMALLINT UNSIGNED NULL AFTER status_id,
    ADD COLUMN IF NOT EXISTS view_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
    ADD UNIQUE KEY IF NOT EXISTS uq_blog_posts_series_position (series_id, series_position),
    ADD UNIQUE KEY IF NOT EXISTS uq_blog_posts_featured_rank (featured_rank);
CALL tmp_pf25_exec_if(1 - tmp_pf25_has_fk('fk_blog_posts_series'),
    'ALTER TABLE blog_posts ADD CONSTRAINT fk_blog_posts_series
     FOREIGN KEY (series_id) REFERENCES blog_series (id) ON DELETE SET NULL');

-- featured flag -> carousel order (newest featured first), then drop the flag.
CALL tmp_pf25_exec_if(tmp_pf25_has_column('blog_posts', 'featured'),
    'UPDATE blog_posts p
     JOIN (SELECT id, ROW_NUMBER() OVER (ORDER BY published_at DESC, id DESC) AS rn
           FROM blog_posts WHERE featured = 1) f ON f.id = p.id
     SET p.featured_rank = f.rn
     WHERE p.featured_rank IS NULL');
ALTER TABLE blog_posts DROP KEY IF EXISTS idx_blog_posts_featured;
ALTER TABLE blog_posts DROP COLUMN IF EXISTS featured;

-- ---- media gallery (up to 5 per post) --------------------------------------------------------
-- url: a /media/... path or an https URL for image and video; the 11-character video id
-- for youtube.
CREATE TABLE IF NOT EXISTS blog_post_media (
    id BIGINT NOT NULL AUTO_INCREMENT,
    post_id BIGINT NOT NULL,
    position TINYINT UNSIGNED NOT NULL,
    kind VARCHAR(10) CHARACTER SET ascii NOT NULL,
    url VARCHAR(1000) CHARACTER SET ascii NOT NULL,
    width INT UNSIGNED NULL,
    height INT UNSIGNED NULL,
    alt VARCHAR(300) NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_blog_post_media_position (post_id, position),
    KEY idx_blog_post_media_url (url(255)),
    CONSTRAINT fk_blog_post_media_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE,
    CONSTRAINT chk_blog_post_media_kind CHECK (kind IN ('image', 'video', 'youtube')),
    CONSTRAINT chk_blog_post_media_position CHECK (position BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

-- cover image -> first media item, then drop the column.
CALL tmp_pf25_exec_if(tmp_pf25_has_column('blog_posts', 'image'),
    'INSERT IGNORE INTO blog_post_media (post_id, position, kind, url)
     SELECT id, 1, ''image'', image FROM blog_posts WHERE image IS NOT NULL AND image <> ''''');
ALTER TABLE blog_posts DROP COLUMN IF EXISTS image;

-- ---- views, reposts, reports ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS blog_post_views (
    post_id BIGINT NOT NULL,
    viewer CHAR(64) CHARACTER SET ascii NOT NULL,
    viewed_on DATE NOT NULL,
    PRIMARY KEY (post_id, viewer, viewed_on),
    KEY idx_blog_post_views_day (viewed_on),
    CONSTRAINT fk_blog_post_views_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

CREATE TABLE IF NOT EXISTS blog_reposts (
    post_id BIGINT NOT NULL,
    user_id CHAR(36) CHARACTER SET ascii NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    PRIMARY KEY (post_id, user_id),
    KEY idx_blog_reposts_user (user_id, created_at),
    CONSTRAINT fk_blog_reposts_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE,
    CONSTRAINT fk_blog_reposts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

-- post_id is always the post (for a comment report: the post the comment is on).
-- target_key tells targets apart: the comment id, or minus the post id.
CREATE TABLE IF NOT EXISTS blog_reports (
    id BIGINT NOT NULL AUTO_INCREMENT,
    post_id BIGINT NOT NULL,
    comment_id BIGINT NULL,
    reporter_id CHAR(36) CHARACTER SET ascii NOT NULL,
    reason VARCHAR(20) CHARACTER SET ascii NOT NULL,
    note VARCHAR(500) NULL,
    status VARCHAR(10) CHARACTER SET ascii NOT NULL DEFAULT 'open',
    action VARCHAR(20) CHARACTER SET ascii NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
    resolved_at DATETIME(6) NULL,
    resolved_by CHAR(36) CHARACTER SET ascii NULL,
    target_key BIGINT AS (COALESCE(comment_id, -post_id)) STORED,
    PRIMARY KEY (id),
    UNIQUE KEY uq_blog_reports_reporter_target (reporter_id, target_key),
    KEY idx_blog_reports_status (status, created_at),
    KEY idx_blog_reports_target (target_key, status),
    CONSTRAINT fk_blog_reports_post FOREIGN KEY (post_id) REFERENCES blog_posts (id) ON DELETE CASCADE,
    CONSTRAINT fk_blog_reports_comment FOREIGN KEY (comment_id) REFERENCES blog_comments (id) ON DELETE CASCADE,
    CONSTRAINT fk_blog_reports_reporter FOREIGN KEY (reporter_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_blog_reports_resolver FOREIGN KEY (resolved_by) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT chk_blog_reports_reason CHECK (reason IN
        ('spam', 'harassment', 'hate', 'violence', 'sexual', 'misinformation', 'copyright', 'other')),
    CONSTRAINT chk_blog_reports_status CHECK (status IN ('open', 'dismissed', 'actioned')),
    CONSTRAINT chk_blog_reports_action CHECK (action IS NULL OR action IN
        ('remove_comment', 'unpublish_post'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;

DROP PROCEDURE IF EXISTS tmp_pf25_exec_if;
DROP FUNCTION IF EXISTS tmp_pf25_has_column;
DROP FUNCTION IF EXISTS tmp_pf25_has_fk;

-- ---- read shape ------------------------------------------------------------------------------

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
       (SELECT COUNT(*) FROM blog_likes l WHERE l.post_id = p.id) AS like_count,
       (SELECT COUNT(*) FROM blog_comments m WHERE m.post_id = p.id AND m.deleted_at IS NULL) AS comment_count,
       (SELECT COUNT(*) FROM blog_post_shares sh WHERE sh.post_id = p.id) AS share_count,
       (SELECT COUNT(*) FROM blog_reposts r WHERE r.post_id = p.id) AS repost_count,
       CAST(p.view_count AS SIGNED) AS view_count
FROM blog_posts p
JOIN users u ON u.id = p.user_id
LEFT JOIN blog_categories c ON c.id = p.category_id
LEFT JOIN blog_categories pc ON pc.id = c.parent_id
LEFT JOIN blog_series s ON s.id = p.series_id;

DELIMITER $$

-- ---- categories ------------------------------------------------------------------------------

-- post_count of a top-level category includes its sub-categories.
CREATE OR REPLACE PROCEDURE sp_blog_categories()
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT c.id, c.name, c.parent_id,
           (SELECT COUNT(*) FROM blog_posts p
            JOIN blog_categories pc ON pc.id = p.category_id
            WHERE p.status_id = 2 AND (pc.id = c.id OR pc.parent_id = c.id)) AS post_count
    FROM blog_categories c
    ORDER BY COALESCE(c.parent_id, c.id), c.parent_id IS NOT NULL, c.name;
END$$

-- Answers id; -1 when the parent is missing or is itself a sub-category.
CREATE OR REPLACE PROCEDURE sp_blog_category_create(IN p_name VARCHAR(100), IN p_parent BIGINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    IF p_parent IS NOT NULL
       AND NOT EXISTS(SELECT 1 FROM blog_categories WHERE id = p_parent AND parent_id IS NULL) THEN
        SELECT CAST(-1 AS SIGNED) AS id;
    ELSE
        INSERT INTO blog_categories (name, parent_id) VALUES (p_name, p_parent);
        SELECT CAST(LAST_INSERT_ID() AS SIGNED) AS id;
    END IF;
END$$

-- found: 1 updated, 0 missing, -1 bad parent (missing, nested, itself, or it has children).
CREATE OR REPLACE PROCEDURE sp_blog_category_update(IN p_id BIGINT, IN p_name VARCHAR(100), IN p_parent BIGINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    IF NOT EXISTS(SELECT 1 FROM blog_categories WHERE id = p_id) THEN
        SELECT CAST(0 AS SIGNED) AS found;
    ELSEIF p_parent IS NOT NULL AND (
            p_parent = p_id
            OR NOT EXISTS(SELECT 1 FROM blog_categories WHERE id = p_parent AND parent_id IS NULL)
            OR EXISTS(SELECT 1 FROM blog_categories WHERE parent_id = p_id)) THEN
        SELECT CAST(-1 AS SIGNED) AS found;
    ELSE
        UPDATE blog_categories SET name = p_name, parent_id = p_parent WHERE id = p_id;
        SELECT CAST(1 AS SIGNED) AS found;
    END IF;
END$$

-- affected: 1 deleted, 0 missing, -1 still has sub-categories.
CREATE OR REPLACE PROCEDURE sp_blog_category_delete(IN p_id BIGINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    IF EXISTS(SELECT 1 FROM blog_categories WHERE parent_id = p_id) THEN
        SELECT CAST(-1 AS SIGNED) AS affected;
    ELSE
        DELETE FROM blog_categories WHERE id = p_id;
        SELECT CAST(ROW_COUNT() AS SIGNED) AS affected;
    END IF;
END$$

DROP PROCEDURE IF EXISTS sp_blog_category_rename$$

-- ---- series ----------------------------------------------------------------------------------

CREATE OR REPLACE PROCEDURE sp_blog_series_list()
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT s.id, s.title, s.part_label, s.description,
           (SELECT COUNT(*) FROM blog_posts p WHERE p.series_id = s.id AND p.status_id = 2) AS post_count
    FROM blog_series s ORDER BY s.title;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_series_exists(IN p_id BIGINT)
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT CAST(EXISTS(SELECT 1 FROM blog_series WHERE id = p_id) AS SIGNED) AS found;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_series_create(IN p_title VARCHAR(200), IN p_label VARCHAR(10), IN p_description VARCHAR(1000))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    INSERT INTO blog_series (title, part_label, description) VALUES (p_title, p_label, p_description);
    SELECT CAST(LAST_INSERT_ID() AS SIGNED) AS id;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_series_update(IN p_id BIGINT, IN p_title VARCHAR(200), IN p_label VARCHAR(10), IN p_description VARCHAR(1000))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    IF EXISTS(SELECT 1 FROM blog_series WHERE id = p_id) THEN
        UPDATE blog_series SET title = p_title, part_label = p_label, description = p_description WHERE id = p_id;
        SELECT CAST(1 AS SIGNED) AS found;
    ELSE
        SELECT CAST(0 AS SIGNED) AS found;
    END IF;
END$$

-- Posts leave the series (their position goes too); the posts themselves stay.
CREATE OR REPLACE PROCEDURE sp_blog_series_delete(IN p_id BIGINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    UPDATE blog_posts SET series_id = NULL, series_position = NULL WHERE series_id = p_id;
    DELETE FROM blog_series WHERE id = p_id;
    SELECT CAST(ROW_COUNT() AS SIGNED) AS affected;
END$$

-- Published parts of a series in order (for the post page's series navigation).
CREATE OR REPLACE PROCEDURE sp_blog_series_parts(IN p_series BIGINT)
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT p.id, p.slug, p.title, CAST(p.series_position AS SIGNED) AS position
    FROM blog_posts p
    WHERE p.series_id = p_series AND p.status_id = 2
    ORDER BY p.series_position, p.published_at, p.id
    LIMIT 500;
END$$

-- ---- posts: public reads ---------------------------------------------------------------------

-- A top-level category also matches its sub-categories.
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
      AND (p_category IS NULL OR p.category_id = p_category OR p.category_parent_id = p_category)
      AND (v_pattern IS NULL OR p.title LIKE v_pattern OR p.description LIKE v_pattern)
      AND (p_before_at IS NULL
           OR p.published_at < p_before_at
           OR (p.published_at = p_before_at AND p.id < p_before_id))
    ORDER BY p.published_at DESC, p.id DESC
    LIMIT v_limit;
END$$

DROP PROCEDURE IF EXISTS sp_blog_featured$$

-- The carousel: featured published posts in rank order (max 8); with none, the newest post.
CREATE OR REPLACE PROCEDURE sp_blog_featured_list()
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    IF EXISTS(SELECT 1 FROM blog_posts WHERE status_id = 2 AND featured_rank IS NOT NULL) THEN
        SELECT * FROM v_blog_post_cards p
        WHERE p.status_id = 2 AND p.featured_rank IS NOT NULL
        ORDER BY p.featured_rank
        LIMIT 8;
    ELSE
        SELECT * FROM v_blog_post_cards p
        WHERE p.status_id = 2
        ORDER BY p.published_at DESC, p.id DESC
        LIMIT 1;
    END IF;
END$$

-- Sets the whole carousel order from a JSON array of post ids (first = first slide).
-- Posts not in the array stop being featured. Answers how many are featured now.
CREATE OR REPLACE PROCEDURE sp_blog_featured_order(IN p_ids JSON)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    UPDATE blog_posts SET featured_rank = NULL WHERE featured_rank IS NOT NULL;
    UPDATE blog_posts p
    JOIN JSON_TABLE(p_ids, '$[*]' COLUMNS (rn FOR ORDINALITY, post_id BIGINT PATH '$')) j
      ON j.post_id = p.id
    SET p.featured_rank = j.rn
    WHERE j.rn <= 8;
    SELECT CAST(COUNT(*) AS SIGNED) AS featured FROM blog_posts WHERE featured_rank IS NOT NULL;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_post(IN p_id BIGINT, IN p_viewer CHAR(36))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT v.*, p.content,
           CAST(EXISTS(SELECT 1 FROM blog_likes l WHERE l.post_id = v.id AND l.user_id = p_viewer) AS SIGNED) AS liked_by_me,
           CAST(EXISTS(SELECT 1 FROM blog_reposts r WHERE r.post_id = v.id AND r.user_id = p_viewer) AS SIGNED) AS reposted_by_me
    FROM v_blog_post_cards v JOIN blog_posts p ON p.id = v.id
    WHERE v.id = p_id;
END$$

-- One view per reader per post per UTC day. Answers the stored total.
CREATE OR REPLACE PROCEDURE sp_blog_post_view_record(IN p_post BIGINT, IN p_viewer CHAR(64))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    INSERT IGNORE INTO blog_post_views (post_id, viewer, viewed_on) VALUES (p_post, p_viewer, UTC_DATE());
    IF ROW_COUNT() > 0 THEN
        UPDATE blog_posts SET view_count = view_count + 1 WHERE id = p_post;
    END IF;
    SELECT CAST(view_count AS SIGNED) AS view_count FROM blog_posts WHERE id = p_post;
END$$

-- ---- posts: editor ---------------------------------------------------------------------------

CREATE OR REPLACE PROCEDURE sp_blog_admin_posts(
    IN p_status INT, IN p_category BIGINT, IN p_query VARCHAR(100))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    DECLARE v_pattern VARCHAR(320) DEFAULT NULL;
    IF p_query IS NOT NULL AND TRIM(p_query) <> '' THEN
        SET v_pattern = CONCAT('%',
            REPLACE(REPLACE(REPLACE(TRIM(p_query), '\\', '\\\\'), '%', '\\%'), '_', '\\_'), '%');
    END IF;
    SELECT v.*, p.content, CAST(0 AS SIGNED) AS liked_by_me, CAST(0 AS SIGNED) AS reposted_by_me
    FROM v_blog_post_cards v JOIN blog_posts p ON p.id = v.id
    WHERE (p_status IS NULL OR v.status_id = p_status)
      AND (p_category IS NULL OR v.category_id = p_category OR v.category_parent_id = p_category)
      AND (v_pattern IS NULL OR v.title LIKE v_pattern OR v.description LIKE v_pattern)
    ORDER BY COALESCE(v.updated_at, v.published_at) DESC, v.id DESC
    LIMIT 500;
END$$

-- Replaces a post's media with a JSON array of {kind, url, width, height, alt} (max 5, in order).
CREATE OR REPLACE PROCEDURE sp_blog_post_media_set(IN p_post BIGINT, IN p_media JSON)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    DELETE FROM blog_post_media WHERE post_id = p_post;
    INSERT INTO blog_post_media (post_id, position, kind, url, width, height, alt)
    SELECT p_post, j.rn, j.kind, j.url, j.width, j.height, NULLIF(j.alt, '')
    FROM JSON_TABLE(COALESCE(p_media, '[]'), '$[*]' COLUMNS (
        rn FOR ORDINALITY,
        kind VARCHAR(10) PATH '$.kind',
        url VARCHAR(1000) PATH '$.url',
        width INT UNSIGNED PATH '$.width',
        height INT UNSIGNED PATH '$.height',
        alt VARCHAR(300) PATH '$.alt')) j
    WHERE j.rn <= 5;
END$$

-- Featuring a post puts it last in the carousel; un-featuring takes it out.
-- The post and its media are written by one call.
CREATE OR REPLACE PROCEDURE sp_blog_post_insert(
    IN p_slug VARCHAR(120), IN p_title VARCHAR(255), IN p_category BIGINT,
    IN p_series BIGINT, IN p_series_position SMALLINT,
    IN p_description VARCHAR(4000), IN p_content LONGTEXT, IN p_status INT, IN p_featured TINYINT,
    IN p_user CHAR(36), IN p_media JSON)
SQL SECURITY INVOKER MODIFIES SQL DATA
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

CREATE OR REPLACE PROCEDURE sp_blog_post_update(
    IN p_id BIGINT, IN p_title VARCHAR(255), IN p_category BIGINT,
    IN p_series BIGINT, IN p_series_position SMALLINT,
    IN p_description VARCHAR(4000), IN p_content LONGTEXT, IN p_status INT, IN p_featured TINYINT,
    IN p_slug VARCHAR(120), IN p_media JSON)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    DECLARE v_rank SMALLINT DEFAULT NULL;
    DECLARE v_current SMALLINT DEFAULT NULL;
    SELECT featured_rank INTO v_current FROM blog_posts WHERE id = p_id;
    IF p_featured THEN
        IF v_current IS NULL THEN
            SELECT COALESCE(MAX(featured_rank), 0) + 1 INTO v_rank FROM blog_posts;
        ELSE
            SET v_rank = v_current;
        END IF;
    END IF;
    UPDATE blog_posts SET
        published_at = IF(status_id <> 2 AND p_status = 2, UTC_TIMESTAMP(6), published_at),
        title = p_title, category_id = p_category,
        series_id = p_series, series_position = IF(p_series IS NULL, NULL, p_series_position),
        description = p_description, content = p_content, status_id = p_status,
        featured_rank = v_rank, slug = COALESCE(p_slug, slug), updated_at = UTC_TIMESTAMP(6)
    WHERE id = p_id;
    SET @pf25_updated = ROW_COUNT();
    IF @pf25_updated > 0 THEN
        CALL sp_blog_post_media_set(p_id, p_media);
    END IF;
    SELECT CAST(@pf25_updated AS SIGNED) AS affected;
END$$

-- Take a post off the site (report action): back to draft, out of the carousel.
CREATE OR REPLACE PROCEDURE sp_blog_post_unpublish(IN p_id BIGINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    UPDATE blog_posts SET status_id = 1, featured_rank = NULL, updated_at = UTC_TIMESTAMP(6) WHERE id = p_id;
    SELECT CAST(ROW_COUNT() AS SIGNED) AS affected;
END$$

-- True while any post (media, body) or profile still points at this upload path.
CREATE OR REPLACE PROCEDURE sp_media_referenced(IN p_path VARCHAR(1000))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    DECLARE v_like VARCHAR(1100) DEFAULT CONCAT('%',
        REPLACE(REPLACE(REPLACE(p_path, '\\', '\\\\'), '%', '\\%'), '_', '\\_'), '%');
    SELECT CAST(
        EXISTS(SELECT 1 FROM blog_post_media WHERE url = p_path)
        OR EXISTS(SELECT 1 FROM blog_posts WHERE content LIKE v_like)
        OR EXISTS(SELECT 1 FROM users WHERE profile_pic = p_path) AS SIGNED) AS used;
END$$

-- ---- reposts and public profiles ------------------------------------------------------------

CREATE OR REPLACE PROCEDURE sp_blog_repost_set(IN p_post BIGINT, IN p_user CHAR(36), IN p_on TINYINT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    IF p_on THEN
        INSERT IGNORE INTO blog_reposts (post_id, user_id) VALUES (p_post, p_user);
    ELSE
        DELETE FROM blog_reposts WHERE post_id = p_post AND user_id = p_user;
    END IF;
    SELECT (SELECT COUNT(*) FROM blog_reposts WHERE post_id = p_post) AS repost_count,
           (SELECT COUNT(*) FROM blog_reposts WHERE post_id = p_post AND user_id = p_user) AS mine;
END$$

CREATE OR REPLACE PROCEDURE sp_user_public(IN p_username VARCHAR(50))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT u.id, u.name, u.username, u.profile_pic, u.bio, u.role, u.created_at,
           (SELECT COUNT(*) FROM blog_reposts r JOIN blog_posts p ON p.id = r.post_id
            WHERE r.user_id = u.id AND p.status_id = 2) AS repost_count
    FROM users u WHERE u.username = p_username;
END$$

-- A person's reposts of published posts, newest repost first, keyset-paged on (reposted_at, post id).
CREATE OR REPLACE PROCEDURE sp_user_reposts(
    IN p_user CHAR(36), IN p_before_at DATETIME(6), IN p_before_id BIGINT, IN p_limit INT)
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    DECLARE v_limit INT DEFAULT LEAST(GREATEST(COALESCE(p_limit, 12), 1), 51);
    SELECT v.*, r.created_at AS reposted_at
    FROM blog_reposts r JOIN v_blog_post_cards v ON v.id = r.post_id
    WHERE r.user_id = p_user AND v.status_id = 2
      AND (p_before_at IS NULL
           OR r.created_at < p_before_at
           OR (r.created_at = p_before_at AND r.post_id < p_before_id))
    ORDER BY r.created_at DESC, r.post_id DESC
    LIMIT v_limit;
END$$

-- ---- reports ---------------------------------------------------------------------------------

-- created = 1 for a new report, 0 when this person already reported this target.
CREATE OR REPLACE PROCEDURE sp_report_create(
    IN p_post BIGINT, IN p_comment BIGINT, IN p_reporter CHAR(36),
    IN p_reason VARCHAR(20), IN p_note VARCHAR(500))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    INSERT IGNORE INTO blog_reports (post_id, comment_id, reporter_id, reason, note)
    VALUES (p_post, p_comment, p_reporter, p_reason, NULLIF(TRIM(p_note), ''));
    SELECT CAST(ROW_COUNT() AS SIGNED) AS created;
END$$

-- The admin queue: one row per report, with what was reported and how often.
CREATE OR REPLACE PROCEDURE sp_reports_list(IN p_status VARCHAR(10))
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT r.id, r.post_id, r.comment_id, r.reason, r.note, r.status, r.action,
           r.created_at, r.resolved_at,
           rp.username AS reporter_username,
           p.slug AS post_slug, p.title AS post_title, p.status_id AS post_status_id,
           c.comment_text, CAST(c.deleted_at IS NOT NULL AS SIGNED) AS comment_deleted,
           ca.username AS comment_author_username,
           (SELECT COUNT(*) FROM blog_reports o WHERE o.target_key = r.target_key AND o.status = 'open') AS open_for_target
    FROM blog_reports r
    JOIN users rp ON rp.id = r.reporter_id
    JOIN blog_posts p ON p.id = r.post_id
    LEFT JOIN blog_comments c ON c.id = r.comment_id
    LEFT JOIN users ca ON ca.id = c.user_id
    WHERE p_status IS NULL OR r.status = p_status
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 500;
END$$

CREATE OR REPLACE PROCEDURE sp_report(IN p_id BIGINT)
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT id, post_id, comment_id, status FROM blog_reports WHERE id = p_id;
END$$

-- Closes every open report on the same target as p_id. Answers how many were closed.
CREATE OR REPLACE PROCEDURE sp_report_resolve(
    IN p_id BIGINT, IN p_status VARCHAR(10), IN p_action VARCHAR(20), IN p_admin CHAR(36))
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    DECLARE v_target BIGINT;
    SELECT target_key INTO v_target FROM blog_reports WHERE id = p_id;
    UPDATE blog_reports
    SET status = p_status, action = p_action, resolved_at = UTC_TIMESTAMP(6), resolved_by = p_admin
    WHERE target_key = v_target AND status = 'open';
    SELECT CAST(ROW_COUNT() AS SIGNED) AS affected;
END$$

CREATE OR REPLACE PROCEDURE sp_reports_open_count()
SQL SECURITY INVOKER READS SQL DATA
BEGIN
    SELECT CAST(COUNT(*) AS SIGNED) AS open_count FROM blog_reports WHERE status = 'open';
END$$

-- ---- comments: Markdown text ----------------------------------------------------------------

CREATE OR REPLACE PROCEDURE sp_blog_comment_insert(
    IN p_post BIGINT, IN p_parent BIGINT, IN p_user CHAR(36), IN p_text TEXT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    INSERT INTO blog_comments (post_id, parent_id, user_id, comment_text) VALUES (p_post, p_parent, p_user, p_text);
    SELECT CAST(LAST_INSERT_ID() AS SIGNED) AS id;
END$$

CREATE OR REPLACE PROCEDURE sp_blog_comment_update(IN p_id BIGINT, IN p_text TEXT)
SQL SECURITY INVOKER MODIFIES SQL DATA
BEGIN
    UPDATE blog_comments SET comment_text = p_text, updated_at = UTC_TIMESTAMP(6)
    WHERE id = p_id AND deleted_at IS NULL;
END$$

-- Procedures that read the view are re-created so they see its new columns.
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

DELIMITER ;
