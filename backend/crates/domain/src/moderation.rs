//! Reports on posts and comments, and what an admin can do about them.

use crate::validation::FieldErrors;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReportReason {
    Spam,
    Harassment,
    Hate,
    Violence,
    Sexual,
    Misinformation,
    Copyright,
    Other,
}

impl ReportReason {
    pub const ALL: [ReportReason; 8] = [
        Self::Spam,
        Self::Harassment,
        Self::Hate,
        Self::Violence,
        Self::Sexual,
        Self::Misinformation,
        Self::Copyright,
        Self::Other,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Spam => "spam",
            Self::Harassment => "harassment",
            Self::Hate => "hate",
            Self::Violence => "violence",
            Self::Sexual => "sexual",
            Self::Misinformation => "misinformation",
            Self::Copyright => "copyright",
            Self::Other => "other",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|r| r.as_str() == raw)
    }
}

/// A validated report: a reason, and a note (required for "other", at most 500 characters).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReportDraft {
    pub reason: ReportReason,
    pub note: Option<String>,
}

impl ReportDraft {
    pub const NOTE_MAX: usize = 500;

    pub fn parse(reason: &str, note: Option<&str>) -> Result<Self, FieldErrors> {
        let mut errors = FieldErrors::new();
        let reason = ReportReason::parse(reason);
        if reason.is_none() {
            errors.add("reason", "Choose a reason");
        }
        let note = note
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .map(str::to_owned);
        if note
            .as_ref()
            .is_some_and(|n| n.chars().count() > Self::NOTE_MAX)
        {
            errors.add("note", "Keep the note under 500 characters");
        }
        if reason == Some(ReportReason::Other) && note.is_none() {
            errors.add("note", "Tell us what is wrong");
        }
        match reason {
            Some(reason) if errors.is_empty() => Ok(Self { reason, note }),
            _ => Err(errors),
        }
    }
}

/// How an admin closes a report. Every open report on the same post or comment closes too.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReportAction {
    /// Nothing wrong: leave the content.
    Dismiss,
    /// Delete the reported comment (it stays as a placeholder if it has replies).
    RemoveComment,
    /// Take the post off the site: back to draft and out of the carousel.
    UnpublishPost,
}

impl ReportAction {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "dismiss" => Some(Self::Dismiss),
            "remove_comment" => Some(Self::RemoveComment),
            "unpublish_post" => Some(Self::UnpublishPost),
            _ => None,
        }
    }

    /// (`status`, `action`) columns of `blog_reports`.
    pub fn columns(self) -> (&'static str, Option<&'static str>) {
        match self {
            Self::Dismiss => ("dismissed", None),
            Self::RemoveComment => ("actioned", Some("remove_comment")),
            Self::UnpublishPost => ("actioned", Some("unpublish_post")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_need_a_reason_and_other_needs_a_note() {
        assert_eq!(
            ReportDraft::parse("spam", Some("  ")).expect("ok"),
            ReportDraft {
                reason: ReportReason::Spam,
                note: None
            }
        );
        assert!(ReportDraft::parse("boring", None).is_err());
        assert!(ReportDraft::parse("other", None).is_err());
        assert!(ReportDraft::parse("other", Some("copied from my site")).is_ok());
        assert!(ReportDraft::parse("hate", Some(&"x".repeat(501))).is_err());
        assert_eq!(
            ReportAction::parse("unpublish_post"),
            Some(ReportAction::UnpublishPost)
        );
        assert_eq!(ReportAction::parse("delete_everything"), None);
    }
}
