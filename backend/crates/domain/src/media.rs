//! Uploaded media: where files may go, which files are accepted, and what keys look like.
//!
//! The type of an upload is decided from its bytes, never from the file name or the
//! browser's Content-Type. Raster images and MP4/WebM video are accepted; SVG is refused
//! because it can carry script.

use crate::validation::FieldErrors;

/// Largest accepted image.
pub const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;
/// Largest accepted video.
pub const MAX_VIDEO_BYTES: usize = 100 * 1024 * 1024;
/// Largest accepted upload of any kind (the request body limit).
pub const MAX_UPLOAD_BYTES: usize = MAX_VIDEO_BYTES;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaFolder {
    Blog,
    Projects,
    Avatars,
}

impl MediaFolder {
    pub const ALL: [MediaFolder; 3] = [
        MediaFolder::Blog,
        MediaFolder::Projects,
        MediaFolder::Avatars,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            MediaFolder::Blog => "blog",
            MediaFolder::Projects => "projects",
            MediaFolder::Avatars => "avatars",
        }
    }

    pub fn parse(value: &str) -> Result<Self, FieldErrors> {
        Self::ALL
            .into_iter()
            .find(|f| f.as_str() == value)
            .ok_or_else(|| {
                FieldErrors::single("folder", "Folder must be blog, projects or avatars")
            })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaKind {
    Jpeg,
    Png,
    Gif,
    Webp,
    Avif,
    Mp4,
    Webm,
}

impl MediaKind {
    /// Detects the format from the first bytes of the file.
    pub fn sniff(bytes: &[u8]) -> Option<Self> {
        match bytes {
            [0xFF, 0xD8, 0xFF, ..] => Some(MediaKind::Jpeg),
            [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, ..] => Some(MediaKind::Png),
            [b'G', b'I', b'F', b'8', b'7' | b'9', b'a', ..] => Some(MediaKind::Gif),
            [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => {
                Some(MediaKind::Webp)
            }
            [_, _, _, _, b'f', b't', b'y', b'p', b'a', b'v', b'i', b'f' | b's', ..] => {
                Some(MediaKind::Avif)
            }
            [_, _, _, _, b'f', b't', b'y', b'p', b1, b2, b3, b4, ..]
                if matches!(
                    &[*b1, *b2, *b3, *b4],
                    b"isom"
                        | b"iso2"
                        | b"iso4"
                        | b"iso5"
                        | b"iso6"
                        | b"mp41"
                        | b"mp42"
                        | b"avc1"
                        | b"M4V "
                        | b"dash"
                        | b"mmp4"
                ) =>
            {
                Some(MediaKind::Mp4)
            }
            [0x1A, 0x45, 0xDF, 0xA3, ..] => Some(MediaKind::Webm),
            _ => None,
        }
    }

    pub fn extension(self) -> &'static str {
        match self {
            MediaKind::Jpeg => "jpg",
            MediaKind::Png => "png",
            MediaKind::Gif => "gif",
            MediaKind::Webp => "webp",
            MediaKind::Avif => "avif",
            MediaKind::Mp4 => "mp4",
            MediaKind::Webm => "webm",
        }
    }

    pub fn is_video(self) -> bool {
        matches!(self, MediaKind::Mp4 | MediaKind::Webm)
    }

    pub fn content_type(self) -> &'static str {
        match self {
            MediaKind::Jpeg => "image/jpeg",
            MediaKind::Png => "image/png",
            MediaKind::Gif => "image/gif",
            MediaKind::Webp => "image/webp",
            MediaKind::Avif => "image/avif",
            MediaKind::Mp4 => "video/mp4",
            MediaKind::Webm => "video/webm",
        }
    }

    pub fn from_extension(ext: &str) -> Option<Self> {
        match ext {
            "jpg" => Some(MediaKind::Jpeg),
            "png" => Some(MediaKind::Png),
            "gif" => Some(MediaKind::Gif),
            "webp" => Some(MediaKind::Webp),
            "avif" => Some(MediaKind::Avif),
            "mp4" => Some(MediaKind::Mp4),
            "webm" => Some(MediaKind::Webm),
            _ => None,
        }
    }
}

/// Checks an upload and says what it is. Avatars are images only.
pub fn validate_upload(bytes: &[u8], folder: MediaFolder) -> Result<MediaKind, FieldErrors> {
    if bytes.is_empty() {
        return Err(FieldErrors::single("file", "Choose a file to upload"));
    }
    let kind = MediaKind::sniff(bytes).ok_or_else(|| {
        FieldErrors::single(
            "file",
            "Use a JPEG, PNG, WebP, GIF or AVIF image, or an MP4 or WebM video",
        )
    })?;
    if kind.is_video() && folder == MediaFolder::Avatars {
        return Err(FieldErrors::single(
            "file",
            "A profile picture must be an image",
        ));
    }
    if kind.is_video() && bytes.len() > MAX_VIDEO_BYTES {
        return Err(FieldErrors::single(
            "file",
            "Videos must be 100 MB or smaller",
        ));
    }
    if !kind.is_video() && bytes.len() > MAX_IMAGE_BYTES {
        return Err(FieldErrors::single(
            "file",
            "Images must be 10 MB or smaller",
        ));
    }
    Ok(kind)
}

/// A single `Range: bytes=…` request in canonical form (`bytes=a-b`, `bytes=a-`, `bytes=-n`),
/// or `None` for anything else (multiple ranges, other units, junk), which means "whole file".
pub fn parse_byte_range(raw: &str) -> Option<String> {
    let spec = raw.trim().strip_prefix("bytes=")?;
    let (start, end) = spec.split_once('-')?;
    let digits = |s: &str| s.len() <= 15 && s.bytes().all(|b| b.is_ascii_digit());
    if !digits(start) || !digits(end) || (start.is_empty() && end.is_empty()) {
        return None;
    }
    if let (Ok(a), Ok(b)) = (start.parse::<u64>(), end.parse::<u64>()) {
        if b < a {
            return None;
        }
    }
    Some(format!("bytes={start}-{end}"))
}

/// An object key we created: `<folder>/<yyyy>/<mm>/<32 hex>.<ext>`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MediaKey(String);

impl MediaKey {
    pub fn new(folder: MediaFolder, year: i32, month: u32, id_hex: &str, kind: MediaKind) -> Self {
        Self(format!(
            "{}/{year:04}/{month:02}/{id_hex}.{}",
            folder.as_str(),
            kind.extension()
        ))
    }

    /// Accepts only keys of the exact shape we create, so a request can never name
    /// anything else in the bucket (no `..`, no other prefixes).
    pub fn parse(raw: &str) -> Option<(Self, MediaKind)> {
        let mut parts = raw.split('/');
        MediaFolder::parse(parts.next()?).ok()?;
        let year = parts.next()?;
        let month = parts.next()?;
        let file = parts.next()?;
        if parts.next().is_some() {
            return None;
        }
        let numeric = |s: &str, len: usize| s.len() == len && s.bytes().all(|b| b.is_ascii_digit());
        if !numeric(year, 4) || !numeric(month, 2) {
            return None;
        }
        let (id, ext) = file.split_once('.')?;
        let kind = MediaKind::from_extension(ext)?;
        if id.len() != 32 || !id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
            return None;
        }
        Some((Self(raw.to_owned()), kind))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Every uploaded-media key referenced as `/media/<key>` in a text (post body or cover).
pub fn media_keys_in(text: &str) -> Vec<MediaKey> {
    let mut keys = Vec::new();
    for (start, _) in text.match_indices("/media/") {
        let rest = &text[start + "/media/".len()..];
        let end = rest
            .find(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit() || c == '/' || c == '.'))
            .unwrap_or(rest.len());
        if let Some((key, _)) = MediaKey::parse(&rest[..end]) {
            if !keys.contains(&key) {
                keys.push(key);
            }
        }
    }
    keys
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sniffs_formats_from_bytes() {
        assert_eq!(
            MediaKind::sniff(&[0xFF, 0xD8, 0xFF, 0xE0]),
            Some(MediaKind::Jpeg)
        );
        assert_eq!(
            MediaKind::sniff(b"\x89PNG\r\n\x1a\n...."),
            Some(MediaKind::Png)
        );
        assert_eq!(MediaKind::sniff(b"GIF89a.."), Some(MediaKind::Gif));
        assert_eq!(
            MediaKind::sniff(b"RIFF\0\0\0\0WEBPVP8 "),
            Some(MediaKind::Webp)
        );
        assert_eq!(
            MediaKind::sniff(b"\0\0\0\x1cftypavif"),
            Some(MediaKind::Avif)
        );
        assert_eq!(MediaKind::sniff(b"<svg xmlns="), None);
        assert_eq!(MediaKind::sniff(b"<html>"), None);
    }

    #[test]
    fn upload_limits() {
        let blog = MediaFolder::Blog;
        assert!(validate_upload(&[], blog).is_err());
        assert!(validate_upload(b"<svg onload=alert(1)>", blog).is_err());
        let mut big = vec![0xFF, 0xD8, 0xFF];
        big.resize(MAX_IMAGE_BYTES + 1, 0);
        assert!(validate_upload(&big, blog).is_err());
        let mut video = b"\0\0\0\x18ftypisom".to_vec();
        video.resize(MAX_IMAGE_BYTES + 1, 0);
        assert_eq!(validate_upload(&video, blog), Ok(MediaKind::Mp4));
        assert!(validate_upload(&video, MediaFolder::Avatars).is_err());
        video.resize(MAX_VIDEO_BYTES + 1, 0);
        assert!(validate_upload(&video, blog).is_err());
    }

    #[test]
    fn video_formats_and_ranges() {
        assert_eq!(
            MediaKind::sniff(b"\0\0\0\x20ftypmp42...."),
            Some(MediaKind::Mp4)
        );
        assert_eq!(
            MediaKind::sniff(&[0x1A, 0x45, 0xDF, 0xA3, 0x01]),
            Some(MediaKind::Webm)
        );
        assert_eq!(MediaKind::sniff(b"\0\0\0\x20ftypqt  "), None);
        assert_eq!(parse_byte_range("bytes=0-"), Some("bytes=0-".into()));
        assert_eq!(
            parse_byte_range(" bytes=100-199"),
            Some("bytes=100-199".into())
        );
        assert_eq!(parse_byte_range("bytes=-500"), Some("bytes=-500".into()));
        for bad in [
            "bytes=-",
            "bytes=5-1",
            "bytes=0-1,5-9",
            "items=0-1",
            "bytes=a-b",
            "",
        ] {
            assert_eq!(parse_byte_range(bad), None, "{bad}");
        }
    }

    #[test]
    fn finds_media_references_in_markdown() {
        let a = "blog/2026/12/0123456789abcdef0123456789abcdef.png";
        let b = "blog/2026/12/fedcba9876543210fedcba9876543210.webp";
        let text = format!(
            "![x](/media/{a}) and ![y](/media/{b}) again /media/{a} and /media/not-ours.png"
        );
        let keys: Vec<_> = media_keys_in(&text)
            .into_iter()
            .map(|k| k.as_str().to_owned())
            .collect();
        assert_eq!(keys, [a, b]);
    }

    #[test]
    fn keys_round_trip_and_reject_anything_else() {
        let id = "0123456789abcdef0123456789abcdef";
        let key = MediaKey::new(MediaFolder::Blog, 2026, 12, id, MediaKind::Png);
        assert_eq!(key.as_str(), format!("blog/2026/12/{id}.png"));
        assert_eq!(
            MediaKey::parse(key.as_str()).map(|(_, k)| k),
            Some(MediaKind::Png)
        );

        for bad in [
            "",
            "blog/2026/12/../secret.png",
            "backups/2026/12/0123456789abcdef0123456789abcdef.png",
            "blog/2026/12/0123456789abcdef0123456789abcdef.svg",
            "blog/2026/12/0123456789ABCDEF0123456789abcdef.png",
            "blog/26/12/0123456789abcdef0123456789abcdef.png",
            "blog/2026/12/x/0123456789abcdef0123456789abcdef.png",
            "/blog/2026/12/0123456789abcdef0123456789abcdef.png",
        ] {
            assert!(MediaKey::parse(bad).is_none(), "{bad}");
        }
    }
}
