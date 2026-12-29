//! Blog entities and rules: posts, categories, comments.

use chrono::{DateTime, Utc};

use crate::validation::FieldErrors;

pub type PostId = i64;
pub type CategoryId = i64;
pub type CommentId = i64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PostStatus {
    Draft,
    Published,
}

impl PostStatus {
    /// Row id in `blog_post_statuses`.
    pub fn id(self) -> i32 {
        match self {
            PostStatus::Draft => 1,
            PostStatus::Published => 2,
        }
    }

    pub fn from_id(id: i32) -> Option<Self> {
        match id {
            1 => Some(PostStatus::Draft),
            2 => Some(PostStatus::Published),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            PostStatus::Draft => "draft",
            PostStatus::Published => "published",
        }
    }

    pub fn parse(value: &str) -> Result<Self, String> {
        match value {
            "draft" => Ok(PostStatus::Draft),
            "published" => Ok(PostStatus::Published),
            _ => Err("Status must be draft or published".into()),
        }
    }
}

fn trimmed(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned)
}

fn bounded(field: &str, value: &str, min: usize, max: usize) -> Result<String, String> {
    let value = value.trim();
    let len = value.chars().count();
    if len < min {
        return Err(if min == 1 {
            format!("{field} is required")
        } else {
            format!("{field} must be at least {min} characters")
        });
    }
    if len > max {
        return Err(format!("{field} must be at most {max} characters"));
    }
    Ok(value.to_owned())
}

/// A category name: 1–100 characters.
pub fn parse_category_name(raw: &str) -> Result<String, FieldErrors> {
    bounded("Name", raw, 1, 100).map_err(|m| FieldErrors::single("name", m))
}

/// A validated post as an editor submits it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostDraft {
    pub title: String,
    pub image: Option<String>,
    pub category_id: Option<CategoryId>,
    pub description: Option<String>,
    pub content: String,
    pub status: PostStatus,
    /// Candidate for the blog's hero (the newest featured post wins).
    pub featured: bool,
}

pub struct PostInput<'a> {
    pub title: &'a str,
    pub image: Option<&'a str>,
    pub category_id: Option<CategoryId>,
    pub description: Option<&'a str>,
    pub content: &'a str,
    pub status: &'a str,
    pub featured: bool,
}

impl PostDraft {
    pub const CONTENT_MAX: usize = 200_000;

    pub fn parse(input: PostInput<'_>) -> Result<Self, FieldErrors> {
        let mut errors = FieldErrors::new();
        let title = errors.collect("title", bounded("Title", input.title, 1, 255));
        let content = errors.collect(
            "content",
            bounded("Content", input.content, 1, Self::CONTENT_MAX),
        );
        let status = errors.collect("status", PostStatus::parse(input.status));

        let description = trimmed(input.description);
        if description
            .as_ref()
            .is_some_and(|d| d.chars().count() > 4000)
        {
            errors.add("description", "Description must be at most 4000 characters");
        }
        let image = trimmed(input.image);
        if let Some(url) = &image {
            let local = url.starts_with('/') && !url.starts_with("//");
            if !(url.starts_with("https://") || local) || url.len() > 1000 {
                errors.add(
                    "image",
                    "Use an https:// URL or a site path (at most 1000 characters)",
                );
            }
        }

        match (title, content, status) {
            (Some(title), Some(content), Some(status)) if errors.is_empty() => Ok(Self {
                title,
                image,
                category_id: input.category_id,
                description,
                content,
                status,
                featured: input.featured,
            }),
            _ => Err(errors),
        }
    }
}

/// Comment text: 1–1000 characters after trimming.
pub fn parse_comment_text(raw: &str) -> Result<String, FieldErrors> {
    bounded("Comment", raw, 1, 1000).map_err(|m| FieldErrors::single("text", m))
}

/// URL words from a title: ASCII letters and digits, lower-case, joined by `-`, at most
/// 60 characters cut at a word. Titles with no ASCII words (e.g. Thai) give `post`.
pub fn slugify(title: &str) -> String {
    let mut out = String::new();
    for word in title
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
    {
        let word = word.to_ascii_lowercase();
        let extra = if out.is_empty() {
            word.len()
        } else {
            word.len() + 1
        };
        if out.len() + extra > 60 {
            break;
        }
        if !out.is_empty() {
            out.push('-');
        }
        out.push_str(&word);
    }
    if out.is_empty() {
        "post".to_owned()
    } else {
        out
    }
}

/// A public post slug: `words-words-<8 hex>`. The random tail makes slugs unguessable.
pub fn post_slug(title: &str, random_hex: &str) -> String {
    format!(
        "{}-{}",
        slugify(title),
        &random_hex[..random_hex.len().min(8)]
    )
}

/// Shape check before a slug reaches SQL: lower-case ASCII words joined by `-`.
pub fn is_valid_slug(slug: &str) -> bool {
    (3..=120).contains(&slug.len())
        && slug.split('-').all(|part| {
            !part.is_empty() && part.bytes().all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9'))
        })
}

/// Where a feed page starts: just after the post with this (published_at, id).
/// Keyset paging, so posts published while someone scrolls never shift or repeat a page.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FeedCursor {
    pub published_at: DateTime<Utc>,
    pub id: PostId,
}

impl FeedCursor {
    /// Opaque text form for URLs: `<unix microseconds>.<id>`.
    pub fn encode(self) -> String {
        format!("{}.{}", self.published_at.timestamp_micros(), self.id)
    }

    /// `None` for anything malformed; a bad cursor simply starts from the top.
    pub fn parse(raw: &str) -> Option<Self> {
        let (micros, id) = raw.split_once('.')?;
        let micros: i64 = micros.parse().ok()?;
        let id: PostId = id.parse().ok().filter(|id| *id > 0)?;
        Some(Self {
            published_at: DateTime::from_timestamp_micros(micros)?,
            id,
        })
    }
}

/// One page of a public feed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FeedRequest {
    pub after: Option<FeedCursor>,
    pub limit: u32,
}

impl FeedRequest {
    pub const DEFAULT_LIMIT: u32 = 12;
    pub const MAX_LIMIT: u32 = 50;

    /// Out-of-range limits are clamped rather than rejected.
    pub fn new(cursor: Option<&str>, limit: Option<u32>) -> Self {
        Self {
            after: cursor.and_then(FeedCursor::parse),
            limit: limit
                .unwrap_or(Self::DEFAULT_LIMIT)
                .clamp(1, Self::MAX_LIMIT),
        }
    }
}

/// Where a reader shared a post. Stored as its `as_str` (008_post_shares.sql checks the set).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShareChannel {
    /// Copied the link.
    Copy,
    /// The device share sheet (Web Share API).
    Native,
    X,
    LinkedIn,
    Facebook,
    Reddit,
    HackerNews,
    Email,
}

impl ShareChannel {
    pub const ALL: [ShareChannel; 8] = [
        Self::Copy,
        Self::Native,
        Self::X,
        Self::LinkedIn,
        Self::Facebook,
        Self::Reddit,
        Self::HackerNews,
        Self::Email,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Copy => "copy",
            Self::Native => "native",
            Self::X => "x",
            Self::LinkedIn => "linkedin",
            Self::Facebook => "facebook",
            Self::Reddit => "reddit",
            Self::HackerNews => "hackernews",
            Self::Email => "email",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|c| c.as_str() == raw)
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn share_channels_round_trip_and_reject_others() {
        for c in ShareChannel::ALL {
            assert_eq!(ShareChannel::parse(c.as_str()), Some(c));
        }
        assert_eq!(ShareChannel::parse("X"), None);
        assert_eq!(ShareChannel::parse("myspace"), None);
        assert_eq!(ShareChannel::parse(""), None);
    }

    use super::*;

    fn input<'a>(title: &'a str, content: &'a str, status: &'a str) -> PostInput<'a> {
        PostInput {
            title,
            image: None,
            category_id: None,
            description: None,
            featured: false,
            content,
            status,
        }
    }

    #[test]
    fn post_draft_rules() {
        let ok = PostDraft::parse(input(" Galera ", "Body", "published")).expect("valid");
        assert_eq!(
            (ok.title.as_str(), ok.status),
            ("Galera", PostStatus::Published)
        );

        let err = PostDraft::parse(input("", "", "live")).expect_err("invalid");
        assert_eq!(
            err.iter().map(|(f, _)| f).collect::<Vec<_>>(),
            ["content", "status", "title"]
        );

        let mut bad_image = input("T", "B", "draft");
        bad_image.image = Some("javascript:alert(1)");
        assert!(PostDraft::parse(bad_image).is_err());
        let mut local_image = input("T", "B", "draft");
        local_image.image = Some("/media-assets/Pictures/blog/a.jpg");
        assert!(PostDraft::parse(local_image).is_ok());
    }

    #[test]
    fn comment_and_category_bounds() {
        assert_eq!(parse_comment_text("  hi  ").expect("ok"), "hi");
        assert!(parse_comment_text("   ").is_err());
        assert!(parse_comment_text(&"x".repeat(1001)).is_err());
        assert!(parse_category_name("").is_err());
    }

    #[test]
    fn slugs_are_readable_unguessable_and_checked() {
        assert_eq!(
            slugify("Galera: certification & slow commits!"),
            "galera-certification-slow-commits"
        );
        assert_eq!(slugify("ฐานข้อมูล"), "post");
        assert!(slugify(&"word ".repeat(40)).len() <= 60);
        let slug = post_slug("Replica lag", "0123456789abcdef");
        assert_eq!(slug, "replica-lag-01234567");
        assert!(is_valid_slug(&slug));
        for bad in [
            "",
            "a",
            "Has-Caps",
            "double--dash",
            "-lead",
            "trail-",
            "x/../y",
            "a b",
        ] {
            assert!(!is_valid_slug(bad), "{bad}");
        }
    }

    #[test]
    fn feed_limits_are_clamped() {
        assert_eq!(
            FeedRequest::new(None, Some(500)).limit,
            FeedRequest::MAX_LIMIT
        );
        assert_eq!(FeedRequest::new(None, Some(0)).limit, 1);
        assert_eq!(
            FeedRequest::new(None, None).limit,
            FeedRequest::DEFAULT_LIMIT
        );
    }

    #[test]
    fn feed_cursor_round_trips_and_rejects_junk() {
        let at = DateTime::from_timestamp_micros(1_767_000_000_123_456).unwrap();
        let cursor = FeedCursor {
            published_at: at,
            id: 42,
        };
        assert_eq!(FeedCursor::parse(&cursor.encode()), Some(cursor));
        for bad in ["", "1", "x.1", "1.x", "1.0", "1.-3", "1.2.3"] {
            assert_eq!(FeedCursor::parse(bad), None, "{bad}");
        }
        assert_eq!(FeedRequest::new(Some("junk"), None).after, None);
    }
}
