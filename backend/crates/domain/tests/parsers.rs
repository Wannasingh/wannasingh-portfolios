//! Table-driven boundary cases (rstest) for every parser that guards input.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use portfolio_domain::blog::{
    is_valid_slug, parse_comment_text, PartLabel, ShareChannel, COMMENT_MAX,
};
use portfolio_domain::media::{parse_byte_range, MediaFolder, MediaKey, MediaKind};
use portfolio_domain::moderation::{ReportAction, ReportDraft, ReportReason};
use portfolio_domain::post_media::{youtube_id, MediaItemKind};
use portfolio_domain::{Email, Password, Role, Username};
use rstest::rstest;

#[rstest]
#[case("https://www.youtube.com/watch?v=dQw4w9WgXcQ", Some("dQw4w9WgXcQ"))]
#[case(
    "http://youtube.com/watch?list=x&v=dQw4w9WgXcQ&t=1",
    Some("dQw4w9WgXcQ")
)]
#[case("https://youtu.be/dQw4w9WgXcQ", Some("dQw4w9WgXcQ"))]
#[case("https://music.youtube.com/watch?v=dQw4w9WgXcQ", Some("dQw4w9WgXcQ"))]
#[case("  dQw4w9WgXcQ  ", Some("dQw4w9WgXcQ"))]
#[case("https://www.youtube.com/watch?v=short", None)]
#[case("https://www.youtube.com/watch?v=dQw4w9WgXcQ0", None)]
#[case("https://evil.example/watch?v=dQw4w9WgXcQ", None)]
#[case("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ", None)]
#[case("javascript:alert(1)//dQw4w9WgXcQ", None)]
#[case("https://www.youtube.com/watch?v=dQw4w9Wg<cQ", None)]
#[case("ftp://youtu.be/dQw4w9WgXcQ", None)]
#[case("", None)]
fn youtube_links(#[case] raw: &str, #[case] expected: Option<&str>) {
    assert_eq!(youtube_id(raw).as_deref(), expected);
}

#[rstest]
#[case("bytes=0-99", Some("bytes=0-99"))]
#[case("  bytes=100-  ", Some("bytes=100-"))]
#[case("bytes=-500", Some("bytes=-500"))]
#[case("bytes=5-5", Some("bytes=5-5"))]
#[case("bytes=9-1", None)]
#[case("bytes=-", None)]
#[case("bytes=0-1,5-9", None)]
#[case("items=0-9", None)]
#[case("bytes=a-b", None)]
#[case("bytes=0-9999999999999999", None)]
#[case("bytes= 0-9", None)]
fn byte_ranges(#[case] raw: &str, #[case] expected: Option<&str>) {
    assert_eq!(parse_byte_range(raw).as_deref(), expected);
}

#[rstest]
#[case(
    "blog/2026/12/0123456789abcdef0123456789abcdef.jpg",
    Some(MediaKind::Jpeg)
)]
#[case(
    "avatars/2026/01/0123456789abcdef0123456789abcdef.webm",
    Some(MediaKind::Webm)
)]
#[case("blog/2026/12/0123456789ABCDEF0123456789abcdef.jpg", None)]
#[case("blog/2026/12/0123456789abcdef0123456789abcde.jpg", None)]
#[case("blog/2026/12/0123456789abcdef0123456789abcdef.svg", None)]
#[case("blog/2026/12/0123456789abcdef0123456789abcdef.jpg.exe", None)]
#[case("private/2026/12/0123456789abcdef0123456789abcdef.jpg", None)]
#[case("blog/../12/0123456789abcdef0123456789abcdef.jpg", None)]
#[case("/blog/2026/12/0123456789abcdef0123456789abcdef.jpg", None)]
#[case("blog/2026/12/x/0123456789abcdef0123456789abcdef.jpg", None)]
#[case("blog/26/12/0123456789abcdef0123456789abcdef.jpg", None)]
#[case("", None)]
fn media_keys(#[case] raw: &str, #[case] kind: Option<MediaKind>) {
    assert_eq!(MediaKey::parse(raw).map(|(_, k)| k), kind);
}

#[rstest]
#[case("blog", true)]
#[case("projects", true)]
#[case("avatars", true)]
#[case("Blog", false)]
#[case("../blog", false)]
#[case("", false)]
fn media_folders(#[case] raw: &str, #[case] ok: bool) {
    assert_eq!(MediaFolder::parse(raw).is_ok(), ok);
}

#[rstest]
#[case("post-1a2b3c4d", true)]
#[case("abc", true)]
#[case("ab", false)]
#[case("post--1a2b3c4d", false)]
#[case("-post", false)]
#[case("post-", false)]
#[case("Post-1", false)]
#[case("post_1", false)]
#[case("post'; DROP TABLE blog_posts; --", false)]
fn slugs(#[case] raw: &str, #[case] ok: bool) {
    assert_eq!(is_valid_slug(raw), ok);
}

#[test]
fn slugs_are_capped_at_120() {
    assert!(is_valid_slug(&"a".repeat(120)));
    assert!(!is_valid_slug(&"a".repeat(121)));
}

#[rstest]
#[case("  Someone@Example.COM ", Ok("someone@example.com"))]
#[case("a@b.co", Ok("a@b.co"))]
#[case("", Err(()))]
#[case("no-at.example.com", Err(()))]
#[case("two@@example.com", Err(()))]
#[case("a@b@example.com", Err(()))]
#[case("@example.com", Err(()))]
#[case("a@localhost", Err(()))]
#[case("a@.example.com", Err(()))]
#[case("a@example.com.", Err(()))]
#[case("a b@example.com", Err(()))]
fn emails(#[case] raw: &str, #[case] expected: Result<&str, ()>) {
    assert_eq!(
        Email::parse(raw)
            .map(|e| e.as_str().to_owned())
            .map_err(|_| ()),
        expected.map(str::to_owned)
    );
}

#[test]
fn emails_over_255_characters_are_rejected() {
    let long = format!("{}@example.com", "a".repeat(244));
    assert_eq!(long.len(), 256);
    assert!(Email::parse(&long).is_err());
    assert!(Email::parse(&long[1..]).is_ok());
}

#[rstest]
#[case("abc", true)]
#[case("  Mixed_Case_99 ", true)]
#[case(&"a".repeat(30), true)]
#[case("ab", false)]
#[case(&"a".repeat(31), false)]
#[case("with-dash", false)]
#[case("with space", false)]
#[case("ünïcode", false)]
#[case("admin;--", false)]
fn usernames(#[case] raw: &str, #[case] ok: bool) {
    assert_eq!(Username::parse(raw).is_ok(), ok);
}

#[rstest]
#[case(7, false)]
#[case(8, true)]
#[case(128, true)]
#[case(129, false)]
fn password_length(#[case] len: usize, #[case] ok: bool) {
    assert_eq!(Password::parse(&"p".repeat(len)).is_ok(), ok);
}

#[test]
fn passwords_never_show_in_debug_output() {
    let p = Password::parse("correct horse battery staple").unwrap();
    assert_eq!(format!("{p:?}"), "Password(***)");
}

#[rstest]
#[case(1, true)]
#[case(COMMENT_MAX, true)]
#[case(COMMENT_MAX + 1, false)]
fn comment_length(#[case] len: usize, #[case] ok: bool) {
    assert_eq!(parse_comment_text(&"x".repeat(len)).is_ok(), ok);
}

#[rstest]
#[case("")]
#[case("   ")]
#[case("\n\t")]
fn blank_comments_are_rejected(#[case] raw: &str) {
    assert!(parse_comment_text(raw).is_err());
}

#[rstest]
#[case("user", Some(Role::User))]
#[case("admin", Some(Role::Admin))]
#[case("Admin", None)]
#[case("root", None)]
fn roles(#[case] raw: &str, #[case] expected: Option<Role>) {
    assert_eq!(raw.parse::<Role>().ok(), expected);
}

/// Each closed set of values parses back from its own text and nothing else.
#[test]
fn closed_sets_round_trip() {
    for c in ShareChannel::ALL {
        assert_eq!(ShareChannel::parse(c.as_str()), Some(c));
        assert_eq!(ShareChannel::parse(&c.as_str().to_uppercase()), None);
    }
    for l in PartLabel::ALL {
        assert_eq!(PartLabel::parse(l.as_str()), Some(l));
    }
    for r in ReportReason::ALL {
        assert_eq!(ReportReason::parse(r.as_str()), Some(r));
    }
    for k in ["image", "video", "youtube"] {
        assert_eq!(MediaItemKind::parse(k).map(|k| k.as_str()), Some(k));
    }
    for a in ["dismiss", "remove_comment", "unpublish_post"] {
        assert!(ReportAction::parse(a).is_some());
    }
    assert!(ReportAction::parse("delete_everything").is_none());
}

#[rstest]
#[case("spam", None, true)]
#[case("other", Some("  details  "), true)]
#[case("bogus", None, false)]
#[case("spam", Some(&*"n".repeat(500)), true)]
#[case("spam", Some(&*"n".repeat(501)), false)]
#[case("other", None, false)]
#[case("other", Some("   "), false)]
fn report_drafts(#[case] reason: &str, #[case] note: Option<&str>, #[case] ok: bool) {
    assert_eq!(ReportDraft::parse(reason, note).is_ok(), ok);
}
