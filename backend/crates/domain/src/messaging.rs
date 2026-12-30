//! Direct messages and notifications (PF-14): the rules that need no database.

use crate::validation::FieldErrors;

/// The text of one direct message: 1 to 2000 characters after trimming, line breaks kept,
/// other control characters removed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MessageText(String);

impl MessageText {
    pub const MAX: usize = 2000;

    pub fn parse(raw: &str) -> Result<Self, FieldErrors> {
        let cleaned: String = raw
            .replace("\r\n", "\n")
            .chars()
            .filter(|c| *c == '\n' || *c == '\t' || !c.is_control())
            .collect();
        let text = cleaned.trim();
        if text.is_empty() {
            return Err(FieldErrors::single("text", "Write a message first"));
        }
        if text.chars().count() > Self::MAX {
            return Err(FieldErrors::single(
                "text",
                "Keep a message under 2000 characters",
            ));
        }
        Ok(Self(text.to_owned()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Why someone was notified. Stored as `user_notifications.kind`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotificationKind {
    Comment,
    Reply,
    LikePost,
    LikeComment,
    Repost,
    Report,
}

impl NotificationKind {
    pub const ALL: [NotificationKind; 6] = [
        Self::Comment,
        Self::Reply,
        Self::LikePost,
        Self::LikeComment,
        Self::Repost,
        Self::Report,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Comment => "comment",
            Self::Reply => "reply",
            Self::LikePost => "like_post",
            Self::LikeComment => "like_comment",
            Self::Repost => "repost",
            Self::Report => "report",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|k| k.as_str() == raw)
    }
}

/// A keyset cursor over ids that only grow (newest first): the next page starts below it.
pub fn parse_id_cursor(raw: Option<&str>) -> Result<Option<i64>, FieldErrors> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(s) => match s.parse::<i64>() {
            Ok(id) if id > 0 => Ok(Some(id)),
            _ => Err(FieldErrors::single("cursor", "Invalid cursor")),
        },
    }
}

/// Page size: 20 by default, between 1 and 50.
pub fn page_limit(raw: Option<u32>) -> u32 {
    raw.unwrap_or(20).clamp(1, 50)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_message_is_trimmed_keeps_line_breaks_and_drops_control_characters() {
        let text = MessageText::parse("  hello\r\nthere\u{0007}\t!  ").unwrap();
        assert_eq!(text.as_str(), "hello\nthere\t!");
    }

    #[test]
    fn an_empty_or_blank_message_is_refused() {
        for raw in ["", "   ", "\n\n", "\u{0000}\u{0007}"] {
            let errors = MessageText::parse(raw).unwrap_err();
            assert_eq!(errors.get("text"), Some("Write a message first"));
        }
    }

    #[test]
    fn a_message_takes_2000_characters_not_one_more() {
        assert!(MessageText::parse(&"é".repeat(2000)).is_ok());
        let errors = MessageText::parse(&"é".repeat(2001)).unwrap_err();
        assert_eq!(
            errors.get("text"),
            Some("Keep a message under 2000 characters")
        );
    }

    #[test]
    fn notification_kinds_round_trip() {
        for kind in NotificationKind::ALL {
            assert_eq!(NotificationKind::parse(kind.as_str()), Some(kind));
        }
        assert_eq!(NotificationKind::parse("follow"), None);
        assert_eq!(
            NotificationKind::ALL.map(NotificationKind::as_str),
            [
                "comment",
                "reply",
                "like_post",
                "like_comment",
                "repost",
                "report"
            ]
        );
    }

    #[test]
    fn cursors_are_positive_ids() {
        assert_eq!(parse_id_cursor(None).unwrap(), None);
        assert_eq!(parse_id_cursor(Some(" ")).unwrap(), None);
        assert_eq!(parse_id_cursor(Some("42")).unwrap(), Some(42));
        for bad in ["0", "-3", "abc", "1.5"] {
            assert_eq!(
                parse_id_cursor(Some(bad)).unwrap_err().get("cursor"),
                Some("Invalid cursor")
            );
        }
    }

    #[test]
    fn page_limits_stay_between_1_and_50() {
        assert_eq!(page_limit(None), 20);
        assert_eq!(page_limit(Some(0)), 1);
        assert_eq!(page_limit(Some(1)), 1);
        assert_eq!(page_limit(Some(50)), 50);
        assert_eq!(page_limit(Some(51)), 50);
    }
}
