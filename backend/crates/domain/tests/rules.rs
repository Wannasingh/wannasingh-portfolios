//! Exact rules of the domain: values stored in the database, limits at their boundary and
//! messages the UI shows. Each test pins a behaviour that a mutation (cargo-mutants) changed
//! without any other test noticing.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use portfolio_domain::blog::{
    post_slug, slugify, PartLabel, PostDraft, PostInput, PostStatus, SeriesDraft,
};
use portfolio_domain::media::{
    validate_upload, MediaFolder, MediaKind, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES,
};
use portfolio_domain::moderation::ReportAction;
use portfolio_domain::post_media::{parse_media, MediaInput, MAX_MEDIA};
use portfolio_domain::user::{parse_bio, parse_name, Password, Role, UserId, Username};
use portfolio_domain::FieldErrors;

fn post(description: Option<&str>, series: Option<(i64, i64)>) -> Result<PostDraft, FieldErrors> {
    PostDraft::parse(PostInput {
        title: "Title",
        media: &[],
        category_id: None,
        series_id: series.map(|s| s.0),
        series_position: series.map(|s| s.1),
        description,
        content: "Body",
        status: "draft",
        featured: false,
    })
}

fn message(errors: &FieldErrors, field: &str) -> String {
    errors
        .iter()
        .find(|(f, _)| *f == field)
        .map(|(_, m)| m.to_owned())
        .unwrap_or_default()
}

// ---- blog ----------------------------------------------------------------------------

#[test]
fn post_status_maps_to_its_lookup_rows_and_names() {
    assert_eq!(PostStatus::Draft.id(), 1);
    assert_eq!(PostStatus::Published.id(), 2);
    assert_eq!(PostStatus::from_id(1), Some(PostStatus::Draft));
    assert_eq!(PostStatus::from_id(2), Some(PostStatus::Published));
    assert_eq!(PostStatus::from_id(0), None);
    assert_eq!(PostStatus::from_id(3), None);
    assert_eq!(PostStatus::Draft.as_str(), "draft");
    assert_eq!(PostStatus::Published.as_str(), "published");
}

#[test]
fn an_empty_title_is_required_not_too_short() {
    let errors = PostDraft::parse(PostInput {
        title: "   ",
        media: &[],
        category_id: None,
        series_id: None,
        series_position: None,
        description: None,
        content: "Body",
        status: "draft",
        featured: false,
    })
    .expect_err("empty title");
    assert_eq!(message(&errors, "title"), "Title is required");
}

#[test]
fn post_description_is_trimmed_and_capped_at_4000() {
    let draft = post(Some("  A summary.  "), None).expect("valid");
    assert_eq!(draft.description.as_deref(), Some("A summary."));
    assert_eq!(post(Some("   "), None).expect("blank").description, None);
    assert!(post(Some(&"d".repeat(4000)), None).is_ok());
    let errors = post(Some(&"d".repeat(4001)), None).expect_err("too long");
    assert_eq!(
        message(&errors, "description"),
        "Description must be at most 4000 characters"
    );
}

#[test]
fn series_part_numbers_run_from_1_to_9999() {
    let draft = post(None, Some((7, 1))).expect("first part");
    assert_eq!(
        draft.series.map(|s| (s.series_id, s.position)),
        Some((7, 1))
    );
    assert!(post(None, Some((7, 9999))).is_ok());
    for bad in [0, -1, 10_000] {
        let errors = post(None, Some((7, bad))).expect_err("out of range");
        assert_eq!(
            message(&errors, "series_position"),
            "Part number must be between 1 and 9999"
        );
    }
}

#[test]
fn series_description_is_capped_at_1000() {
    assert!(SeriesDraft::parse("Rust in production", "chapter", Some(&"d".repeat(1000))).is_ok());
    let errors = SeriesDraft::parse("Rust in production", "chapter", Some(&"d".repeat(1001)))
        .expect_err("too long");
    assert_eq!(
        message(&errors, "description"),
        "Description must be at most 1000 characters"
    );
    let draft = SeriesDraft::parse("Rust", "episode", None).expect("valid");
    assert_eq!(draft.part_label, PartLabel::Episode);
}

#[test]
fn slugs_use_at_most_60_characters_cut_at_a_word() {
    let ten = [
        "aaaaaaaaaa",
        "bbbbbbbbbb",
        "cccccccccc",
        "dddddddddd",
        "eeeeeeeeee",
    ];
    let base = ten.join("-"); // 54 characters
                              // A 5-letter word fits exactly: 54 + "-" + 5 = 60.
    let exact = slugify(&format!("{} fffff", ten.join(" ")));
    assert_eq!(exact, format!("{base}-fffff"));
    assert_eq!(exact.len(), 60);
    // A 6-letter word would make 61: it is left out, and so is everything after it.
    assert_eq!(slugify(&format!("{} ffffff ggg", ten.join(" "))), base);
    assert_eq!(post_slug("Hello World", "0a1b2c3d"), "hello-world-0a1b2c3d");
}

// ---- media ---------------------------------------------------------------------------

#[test]
fn upload_limits_are_10_and_100_mebibytes() {
    assert_eq!(MAX_IMAGE_BYTES, 10_485_760);
    assert_eq!(MAX_VIDEO_BYTES, 104_857_600);
}

#[test]
fn content_types_match_each_kind() {
    let expected = [
        (MediaKind::Jpeg, "image/jpeg"),
        (MediaKind::Png, "image/png"),
        (MediaKind::Gif, "image/gif"),
        (MediaKind::Webp, "image/webp"),
        (MediaKind::Avif, "image/avif"),
        (MediaKind::Mp4, "video/mp4"),
        (MediaKind::Webm, "video/webm"),
    ];
    for (kind, content_type) in expected {
        assert_eq!(kind.content_type(), content_type);
    }
}

#[test]
fn uploads_at_the_size_limit_are_accepted_one_byte_more_is_not() {
    let mut image = vec![0_u8; MAX_IMAGE_BYTES];
    image[..3].copy_from_slice(&[0xFF, 0xD8, 0xFF]);
    assert_eq!(
        validate_upload(&image, MediaFolder::Blog),
        Ok(MediaKind::Jpeg)
    );
    image.push(0);
    assert!(validate_upload(&image, MediaFolder::Blog).is_err());

    let mut video = vec![0_u8; MAX_VIDEO_BYTES];
    video[..12].copy_from_slice(b"\0\0\0\x18ftypisom");
    assert_eq!(
        validate_upload(&video, MediaFolder::Blog),
        Ok(MediaKind::Mp4)
    );
    video.push(0);
    assert!(validate_upload(&video, MediaFolder::Blog).is_err());
}

// ---- moderation ----------------------------------------------------------------------

#[test]
fn report_actions_write_their_status_and_action_columns() {
    assert_eq!(ReportAction::Dismiss.columns(), ("dismissed", None));
    assert_eq!(
        ReportAction::RemoveComment.columns(),
        ("actioned", Some("remove_comment"))
    );
    assert_eq!(
        ReportAction::UnpublishPost.columns(),
        ("actioned", Some("unpublish_post"))
    );
}

// ---- post media ----------------------------------------------------------------------

fn item(kind: &str, url: &str) -> MediaInput {
    MediaInput {
        kind: kind.into(),
        url: url.into(),
        width: None,
        height: None,
        alt: None,
    }
}

#[test]
fn a_post_takes_up_to_five_media_items() {
    let five: Vec<MediaInput> = (0..MAX_MEDIA)
        .map(|_| item("youtube", "dQw4w9WgXcQ"))
        .collect();
    assert_eq!(parse_media(&five).expect("five").len(), 5);
    let six: Vec<MediaInput> = (0..=MAX_MEDIA)
        .map(|_| item("youtube", "dQw4w9WgXcQ"))
        .collect();
    assert!(parse_media(&six).is_err());
}

#[test]
fn media_errors_name_the_item_and_the_fix() {
    let errors = parse_media(&[item("image", "ftp://x.example/a.jpg")]).expect_err("bad image");
    assert_eq!(
        message(&errors, "media"),
        "Item 1: upload the image or use an https:// link"
    );
    let errors = parse_media(&[
        item("youtube", "dQw4w9WgXcQ"),
        item("video", "https://x.example/a.mp4"),
    ])
    .expect_err("bad video");
    assert_eq!(
        message(&errors, "media"),
        "Item 2: upload the video (MP4 or WebM)"
    );
}

#[test]
fn image_links_with_spaces_or_control_characters_are_refused() {
    assert!(parse_media(&[item("image", "https://x.example/a.jpg")]).is_ok());
    assert!(parse_media(&[item("image", "https://x.example/a b.jpg")]).is_err());
    assert!(parse_media(&[item("image", "https://x.example/a\u{7f}.jpg")]).is_err());
}

// ---- users ---------------------------------------------------------------------------

#[test]
fn user_ids_round_trip_through_text() {
    let text = "00000000-0000-0000-0000-000000000007";
    let id: UserId = text.parse().expect("uuid");
    assert_eq!(id.to_string(), text);
    assert_eq!(id.as_uuid().to_string(), text);
    assert!("not-a-uuid".parse::<UserId>().is_err());
}

#[test]
fn roles_are_stored_by_name() {
    assert_eq!(Role::User.as_str(), "user");
    assert_eq!(Role::Admin.as_str(), "admin");
}

#[test]
fn username_suffixes_stay_within_30_characters() {
    let long = Username::parse(&"a".repeat(30)).expect("30 chars");
    let with = long.with_suffix(2);
    assert_eq!(with.as_str(), format!("{}_2", "a".repeat(28)));
    let short = Username::parse("ann").expect("short");
    assert_eq!(short.with_suffix(12).as_str(), "ann_12");
}

#[test]
fn a_password_exposes_exactly_what_was_typed() {
    let password = Password::parse("correct horse").expect("valid");
    assert_eq!(password.expose(), "correct horse");
}

#[test]
fn names_take_100_characters_and_bios_1000() {
    assert!(parse_name(&"n".repeat(100)).is_ok());
    assert!(parse_name(&"n".repeat(101)).is_err());
    assert_eq!(
        parse_bio(Some(&"b".repeat(1000)))
            .expect("ok")
            .map(|b| b.len()),
        Some(1000)
    );
    assert!(parse_bio(Some(&"b".repeat(1001))).is_err());
}

// ---- validation ----------------------------------------------------------------------

#[test]
fn field_errors_keep_the_first_message_per_field_and_print_them_all() {
    let single = FieldErrors::single("name", "Name is required");
    assert_eq!(
        single.iter().collect::<Vec<_>>(),
        [("name", "Name is required")]
    );

    let mut errors = FieldErrors::single("email", "Enter a valid e-mail");
    let mut other = FieldErrors::single("email", "ignored, email already has a message");
    other.add("name", "Name is required");
    errors.merge(other);
    assert_eq!(
        errors.iter().collect::<Vec<_>>(),
        [
            ("email", "Enter a valid e-mail"),
            ("name", "Name is required")
        ]
    );
    assert_eq!(
        errors.to_string(),
        "email: Enter a valid e-mail; name: Name is required"
    );
}
