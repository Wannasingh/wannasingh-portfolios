-- PF-15: public post URLs use a slug (title words + random suffix), not the numeric id,
-- so posts cannot be enumerated by counting. Apply on the PRIMARY only, after 005.
-- Re-runnable.

SET NAMES utf8mb4;

ALTER TABLE blog_posts
    ADD COLUMN IF NOT EXISTS slug VARCHAR(120) CHARACTER SET ascii NULL AFTER title,
    ADD UNIQUE KEY IF NOT EXISTS uq_blog_posts_slug (slug);

-- Rows written before this migration get a random slug (none exist on a fresh database).
UPDATE blog_posts
SET slug = CONCAT('post-', LOWER(SUBSTRING(REPLACE(UUID(), '-', ''), 1, 8)))
WHERE slug IS NULL;
