//! A post's media gallery: up to five images, videos or YouTube videos, in order.
//!
//! Images are our uploads (`/media/<key>`, a key `MediaKey` accepts) or `https://` URLs;
//! videos are uploads only (the page's CSP plays media from this site alone).
//! YouTube is stored as the 11-character video id only, whatever link the editor pasted,
//! and is played through the privacy-enhanced `youtube-nocookie.com` player.

use crate::media::MediaKey;
use crate::validation::FieldErrors;

pub const MAX_MEDIA: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaItemKind {
    Image,
    Video,
    YouTube,
}

impl MediaItemKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Image => "image",
            Self::Video => "video",
            Self::YouTube => "youtube",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "image" => Some(Self::Image),
            "video" => Some(Self::Video),
            "youtube" => Some(Self::YouTube),
            _ => None,
        }
    }
}

/// One gallery item as stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostMedia {
    pub kind: MediaItemKind,
    /// Site path or https URL; for YouTube the video id.
    pub url: String,
    /// Natural size in pixels when known, so pages reserve the right box (no crop, no jump).
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub alt: Option<String>,
}

/// One gallery item as an editor submits it.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct MediaInput {
    pub kind: String,
    pub url: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub alt: Option<String>,
}

impl MediaInput {
    pub fn image(url: &str) -> Self {
        Self {
            kind: "image".into(),
            url: url.into(),
            ..Self::default()
        }
    }
}

/// `/media/<key>` of one of our uploads, and whether that upload is a video.
fn upload_kind(url: &str) -> Option<bool> {
    let key = url.strip_prefix("/media/")?;
    MediaKey::parse(key).map(|(_, kind)| kind.is_video())
}

fn is_https(url: &str) -> bool {
    url.starts_with("https://")
        && url.len() <= 1000
        && url.is_ascii()
        && !url
            .chars()
            .any(|c| c.is_ascii_whitespace() || c.is_ascii_control())
}

fn media_url_ok(kind: MediaItemKind, url: &str) -> bool {
    match (kind, upload_kind(url)) {
        (MediaItemKind::Video, Some(video)) => video,
        (MediaItemKind::Image, Some(video)) => !video,
        (MediaItemKind::Image, None) => is_https(url),
        _ => false,
    }
}

fn is_youtube_id(id: &str) -> bool {
    id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// The video id from any common YouTube link (watch, youtu.be, shorts, embed, live) or a
/// bare id. `None` for anything else.
pub fn youtube_id(raw: &str) -> Option<String> {
    let raw = raw.trim();
    if is_youtube_id(raw) {
        return Some(raw.to_owned());
    }
    let rest = raw
        .strip_prefix("https://")
        .or_else(|| raw.strip_prefix("http://"))?;
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    let host = host.trim_start_matches("www.").trim_start_matches("m.");
    let (path, query) = path.split_once('?').unwrap_or((path, ""));
    let candidate = match host {
        "youtu.be" => path.split('/').next(),
        "youtube.com" | "youtube-nocookie.com" | "music.youtube.com" => {
            match path.split('/').collect::<Vec<_>>().as_slice() {
                ["watch"] => query.split('&').find_map(|pair| pair.strip_prefix("v=")),
                ["shorts" | "embed" | "live" | "v", id, ..] => Some(*id),
                _ => None,
            }
        }
        _ => None,
    }?;
    let id = candidate.split(['&', '#']).next().unwrap_or_default();
    is_youtube_id(id).then(|| id.to_owned())
}

/// Validates and normalises a gallery. Errors use the field `media`.
pub fn parse_media(items: &[MediaInput]) -> Result<Vec<PostMedia>, FieldErrors> {
    if items.len() > MAX_MEDIA {
        return Err(FieldErrors::single(
            "media",
            format!("A post can have at most {MAX_MEDIA} media items"),
        ));
    }
    items
        .iter()
        .enumerate()
        .map(|(i, item)| {
            let n = i + 1;
            let kind = MediaItemKind::parse(item.kind.trim()).ok_or_else(|| {
                FieldErrors::single("media", format!("Item {n}: choose image, video or YouTube"))
            })?;
            let url = match kind {
                MediaItemKind::YouTube => youtube_id(&item.url).ok_or_else(|| {
                    FieldErrors::single("media", format!("Item {n}: paste a YouTube video link"))
                })?,
                _ => {
                    let url = item.url.trim();
                    if !media_url_ok(kind, url) {
                        let hint = if kind == MediaItemKind::Video {
                            "upload the video (MP4 or WebM)"
                        } else {
                            "upload the image or use an https:// link"
                        };
                        return Err(FieldErrors::single("media", format!("Item {n}: {hint}")));
                    }
                    url.to_owned()
                }
            };
            let sane = |v: Option<u32>| v.filter(|v| (1..=20_000).contains(v));
            let alt = item
                .alt
                .as_deref()
                .map(str::trim)
                .filter(|a| !a.is_empty())
                .map(|a| a.chars().take(300).collect());
            Ok(PostMedia {
                kind,
                url,
                width: sane(item.width),
                height: sane(item.height),
                alt,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn youtube_links_normalise_to_the_id() {
        for link in [
            "dQw4w9WgXcQ",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=42",
            "https://youtu.be/dQw4w9WgXcQ?si=abc",
            "https://m.youtube.com/shorts/dQw4w9WgXcQ",
            "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
            "https://www.youtube.com/live/dQw4w9WgXcQ?feature=x",
        ] {
            assert_eq!(youtube_id(link).as_deref(), Some("dQw4w9WgXcQ"), "{link}");
        }
        for bad in [
            "",
            "https://vimeo.com/123",
            "https://evil.com/watch?v=dQw4w9WgXcQ",
            "https://www.youtube.com/watch?v=short",
            "javascript:alert(1)",
            "dQw4w9WgXc<",
        ] {
            assert_eq!(youtube_id(bad), None, "{bad}");
        }
    }

    #[test]
    fn galleries_are_checked() {
        const JPG: &str = "/media/blog/2026/12/0123456789abcdef0123456789abcdef.jpg";
        const MP4: &str = "/media/blog/2026/12/0123456789abcdef0123456789abcdef.mp4";
        let six = vec![MediaInput::image(JPG); 6];
        assert!(parse_media(&six).is_err());
        let items = [
            MediaInput::image(&format!(" {JPG} ")),
            MediaInput {
                kind: "youtube".into(),
                url: "https://youtu.be/dQw4w9WgXcQ".into(),
                width: Some(0),
                ..MediaInput::default()
            },
            MediaInput {
                kind: "video".into(),
                url: MP4.into(),
                width: Some(1920),
                height: Some(1080),
                alt: Some("  ".into()),
            },
        ];
        let parsed = parse_media(&items).expect("valid");
        assert_eq!(parsed[0].url, JPG);
        assert_eq!(parsed[1].url, "dQw4w9WgXcQ");
        assert_eq!(parsed[1].width, None);
        assert_eq!((parsed[2].width, parsed[2].alt.clone()), (Some(1920), None));
        assert!(parse_media(&[MediaInput::image("https://cdn.example.com/a.png")]).is_ok());
        for bad in [
            "javascript:alert(1)",
            "//evil.com/x.jpg",
            "http://x.com/a.jpg",
            "/a b.jpg",
            "/media/a.jpg",
            "/media/blog/2026/12/../../etc.jpg",
            &format!("{JPG}?x"),
            MP4, // a video is not an image
        ] {
            assert!(parse_media(&[MediaInput::image(bad)]).is_err(), "{bad}");
        }
        for bad in [JPG, "https://cdn.example.com/v.mp4"] {
            let video = MediaInput {
                kind: "video".into(),
                url: bad.into(),
                ..MediaInput::default()
            };
            assert!(parse_media(&[video]).is_err(), "video {bad}");
        }
        assert!(parse_media(&[MediaInput {
            kind: "gif".into(),
            ..MediaInput::default()
        }])
        .is_err());
    }
}
