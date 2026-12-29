//! Uploaded media: where files may go, which files are accepted, and what keys look like.
//!
//! The type of an upload is decided from its bytes, never from the file name or the
//! browser's Content-Type. Only raster images are accepted: SVG can carry script.

use crate::validation::FieldErrors;

/// Largest accepted upload.
pub const MAX_UPLOAD_BYTES: usize = 10 * 1024 * 1024;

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
pub enum ImageKind {
    Jpeg,
    Png,
    Gif,
    Webp,
    Avif,
}

impl ImageKind {
    /// Detects the format from the first bytes of the file.
    pub fn sniff(bytes: &[u8]) -> Option<Self> {
        match bytes {
            [0xFF, 0xD8, 0xFF, ..] => Some(ImageKind::Jpeg),
            [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, ..] => Some(ImageKind::Png),
            [b'G', b'I', b'F', b'8', b'7' | b'9', b'a', ..] => Some(ImageKind::Gif),
            [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => {
                Some(ImageKind::Webp)
            }
            [_, _, _, _, b'f', b't', b'y', b'p', b'a', b'v', b'i', b'f' | b's', ..] => {
                Some(ImageKind::Avif)
            }
            _ => None,
        }
    }

    pub fn extension(self) -> &'static str {
        match self {
            ImageKind::Jpeg => "jpg",
            ImageKind::Png => "png",
            ImageKind::Gif => "gif",
            ImageKind::Webp => "webp",
            ImageKind::Avif => "avif",
        }
    }

    pub fn content_type(self) -> &'static str {
        match self {
            ImageKind::Jpeg => "image/jpeg",
            ImageKind::Png => "image/png",
            ImageKind::Gif => "image/gif",
            ImageKind::Webp => "image/webp",
            ImageKind::Avif => "image/avif",
        }
    }

    pub fn from_extension(ext: &str) -> Option<Self> {
        match ext {
            "jpg" => Some(ImageKind::Jpeg),
            "png" => Some(ImageKind::Png),
            "gif" => Some(ImageKind::Gif),
            "webp" => Some(ImageKind::Webp),
            "avif" => Some(ImageKind::Avif),
            _ => None,
        }
    }
}

/// Checks an upload and says what it is.
pub fn validate_upload(bytes: &[u8]) -> Result<ImageKind, FieldErrors> {
    if bytes.is_empty() {
        return Err(FieldErrors::single("file", "Choose a file to upload"));
    }
    if bytes.len() > MAX_UPLOAD_BYTES {
        return Err(FieldErrors::single(
            "file",
            "Images must be 10 MB or smaller",
        ));
    }
    ImageKind::sniff(bytes)
        .ok_or_else(|| FieldErrors::single("file", "Use a JPEG, PNG, WebP, GIF or AVIF image"))
}

/// An object key we created: `<folder>/<yyyy>/<mm>/<32 hex>.<ext>`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MediaKey(String);

impl MediaKey {
    pub fn new(folder: MediaFolder, year: i32, month: u32, id_hex: &str, kind: ImageKind) -> Self {
        Self(format!(
            "{}/{year:04}/{month:02}/{id_hex}.{}",
            folder.as_str(),
            kind.extension()
        ))
    }

    /// Accepts only keys of the exact shape we create, so a request can never name
    /// anything else in the bucket (no `..`, no other prefixes).
    pub fn parse(raw: &str) -> Option<(Self, ImageKind)> {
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
        let kind = ImageKind::from_extension(ext)?;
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
            ImageKind::sniff(&[0xFF, 0xD8, 0xFF, 0xE0]),
            Some(ImageKind::Jpeg)
        );
        assert_eq!(
            ImageKind::sniff(b"\x89PNG\r\n\x1a\n...."),
            Some(ImageKind::Png)
        );
        assert_eq!(ImageKind::sniff(b"GIF89a.."), Some(ImageKind::Gif));
        assert_eq!(
            ImageKind::sniff(b"RIFF\0\0\0\0WEBPVP8 "),
            Some(ImageKind::Webp)
        );
        assert_eq!(
            ImageKind::sniff(b"\0\0\0\x1cftypavif"),
            Some(ImageKind::Avif)
        );
        assert_eq!(ImageKind::sniff(b"<svg xmlns="), None);
        assert_eq!(ImageKind::sniff(b"<html>"), None);
    }

    #[test]
    fn upload_limits() {
        assert!(validate_upload(&[]).is_err());
        assert!(validate_upload(b"<svg onload=alert(1)>").is_err());
        let mut big = vec![0xFF, 0xD8, 0xFF];
        big.resize(MAX_UPLOAD_BYTES + 1, 0);
        assert!(validate_upload(&big).is_err());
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
        let key = MediaKey::new(MediaFolder::Blog, 2026, 12, id, ImageKind::Png);
        assert_eq!(key.as_str(), format!("blog/2026/12/{id}.png"));
        assert_eq!(
            MediaKey::parse(key.as_str()).map(|(_, k)| k),
            Some(ImageKind::Png)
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
