//! Property tests (proptest): the parsers that guard SQL, object keys and URLs must hold
//! their rules for every input, not just the examples in the unit tests.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use chrono::DateTime;
use portfolio_domain::blog::{is_valid_slug, post_slug, slugify, FeedCursor, FeedRequest};
use portfolio_domain::media::{media_keys_in, parse_byte_range, MediaFolder, MediaKey, MediaKind};
use portfolio_domain::post_media::youtube_id;
use portfolio_domain::{Email, Username};
use proptest::prelude::*;

const KINDS: [MediaKind; 7] = [
    MediaKind::Jpeg,
    MediaKind::Png,
    MediaKind::Gif,
    MediaKind::Webp,
    MediaKind::Avif,
    MediaKind::Mp4,
    MediaKind::Webm,
];

fn folder() -> impl Strategy<Value = MediaFolder> {
    prop::sample::select(MediaFolder::ALL.to_vec())
}

fn kind() -> impl Strategy<Value = MediaKind> {
    prop::sample::select(KINDS.to_vec())
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(512))]

    /// Any title, in any script, gives a slug the SQL shape check accepts.
    #[test]
    fn post_slugs_are_always_valid(title in any::<String>(), hex in "[0-9a-f]{8}") {
        let slug = post_slug(&title, &hex);
        prop_assert!(is_valid_slug(&slug), "{slug:?} from {title:?}");
        prop_assert!(slug.ends_with(&hex));
    }

    #[test]
    fn slugify_is_short_lowercase_and_idempotent(title in any::<String>()) {
        let slug = slugify(&title);
        prop_assert!(!slug.is_empty() && slug.len() <= 60);
        prop_assert!(slug.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'));
        prop_assert_eq!(slugify(&slug), slug);
    }

    /// Nothing outside lower-case words joined by single dashes passes.
    #[test]
    fn invalid_slug_characters_are_rejected(
        head in "[a-z0-9]{1,20}",
        bad in prop::sample::select(vec!['/', '.', ' ', '\'', '"', ';', '%', 'A', '_', '\\', '\0']),
        tail in "[a-z0-9]{1,20}",
    ) {
        let candidate = format!("{head}{bad}{tail}");
        prop_assert!(!is_valid_slug(&candidate));
    }

    #[test]
    fn feed_cursors_round_trip(micros in 0i64..4_102_444_800_000_000, id in 1i64..i64::MAX) {
        let cursor = FeedCursor { published_at: DateTime::from_timestamp_micros(micros).unwrap(), id };
        prop_assert_eq!(FeedCursor::parse(&cursor.encode()), Some(cursor));
    }

    #[test]
    fn feed_cursor_parse_never_panics_and_ids_stay_positive(raw in any::<String>()) {
        if let Some(cursor) = FeedCursor::parse(&raw) {
            prop_assert!(cursor.id > 0);
        }
    }

    #[test]
    fn feed_limits_are_always_clamped(limit in any::<Option<u32>>(), cursor in any::<Option<String>>()) {
        let req = FeedRequest::new(cursor.as_deref(), limit);
        prop_assert!((1..=FeedRequest::MAX_LIMIT).contains(&req.limit));
    }

    /// The canonical form of a range parses back to itself.
    #[test]
    fn byte_ranges_are_canonical(raw in any::<String>()) {
        if let Some(range) = parse_byte_range(&raw) {
            prop_assert_eq!(parse_byte_range(&range), Some(range.clone()));
            prop_assert!(range.starts_with("bytes=") && !range.contains(','));
        }
    }

    #[test]
    fn well_formed_ranges_are_kept(a in 0u64..1_000_000_000, len in 0u64..1_000_000) {
        let raw = format!("bytes={a}-{}", a + len);
        prop_assert_eq!(parse_byte_range(&raw), Some(raw.clone()));
        let open = format!("bytes={a}-");
        prop_assert_eq!(parse_byte_range(&open), Some(open.clone()));
    }

    #[test]
    fn media_keys_round_trip(
        folder in folder(), kind in kind(), year in 2000i32..2100, month in 1u32..=12, id in "[0-9a-f]{32}",
    ) {
        let key = MediaKey::new(folder, year, month, &id, kind);
        let (parsed, parsed_kind) = MediaKey::parse(key.as_str()).expect("own keys parse");
        prop_assert_eq!(parsed, key);
        prop_assert_eq!(parsed_kind, kind);
    }

    /// No accepted key can climb out of its folder or carry a query or another prefix.
    #[test]
    fn media_keys_never_escape(raw in any::<String>()) {
        if let Some((key, _)) = MediaKey::parse(&raw) {
            let k = key.as_str();
            prop_assert!(!k.contains("..") && !k.contains('?') && !k.contains('\\') && !k.starts_with('/'));
            prop_assert_eq!(k.split('/').count(), 4);
        }
    }

    #[test]
    fn media_keys_in_only_returns_parsable_distinct_keys(text in any::<String>()) {
        let keys = media_keys_in(&text);
        for (i, key) in keys.iter().enumerate() {
            prop_assert!(MediaKey::parse(key.as_str()).is_some());
            prop_assert!(!keys[..i].contains(key));
        }
    }

    /// Every common link form of a valid id gives back that id.
    #[test]
    fn youtube_links_resolve_to_their_id(id in "[A-Za-z0-9_-]{11}", t in 0u32..10_000) {
        for url in [
            id.clone(),
            format!("https://www.youtube.com/watch?v={id}&t={t}s"),
            format!("https://youtube.com/watch?feature=share&v={id}"),
            format!("https://youtu.be/{id}?si=abc"),
            format!("https://m.youtube.com/shorts/{id}"),
            format!("https://www.youtube-nocookie.com/embed/{id}"),
            format!("https://www.youtube.com/live/{id}#chat"),
        ] {
            prop_assert_eq!(youtube_id(&url), Some(id.clone()), "{}", url);
        }
    }

    /// Whatever comes back is safe to put in an embed URL path.
    #[test]
    fn youtube_ids_are_always_eleven_safe_characters(raw in any::<String>()) {
        if let Some(id) = youtube_id(&raw) {
            prop_assert_eq!(id.len(), 11);
            prop_assert!(id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'));
        }
    }

    #[test]
    fn other_hosts_are_never_youtube(host in "[a-z]{3,12}\\.(com|net|org)", id in "[A-Za-z0-9_-]{11}") {
        prop_assume!(!host.contains("youtube") && host != "youtu.be");
        prop_assert_eq!(youtube_id(&format!("https://{host}/watch?v={id}")), None);
    }

    #[test]
    fn usernames_are_normalised_and_restricted(raw in any::<String>()) {
        if let Ok(name) = Username::parse(&raw) {
            let n = name.as_str();
            prop_assert!((3..=30).contains(&n.len()));
            prop_assert!(n.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_'));
            prop_assert_eq!(Username::parse(n).unwrap(), name.clone());
        }
    }

    #[test]
    fn emails_are_lowercase_single_at_without_spaces(raw in any::<String>()) {
        if let Ok(email) = Email::parse(&raw) {
            let e = email.as_str();
            prop_assert_eq!(e.matches('@').count(), 1);
            prop_assert!(!e.chars().any(char::is_whitespace) && e.len() <= 255);
            prop_assert_eq!(e.to_lowercase(), e);
        }
    }
}
