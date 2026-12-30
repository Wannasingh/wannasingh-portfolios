//! Domain layer: entities, value objects and the rules that keep them valid.
//! Nothing here knows about HTTP, SQL or the runtime.

#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used))]

pub mod blog;
pub mod media;
pub mod messaging;
pub mod moderation;
pub mod post_media;
pub mod user;
pub mod validation;

pub use user::{
    parse_bio, parse_name, Email, NewUser, Password, ProfileUpdate, Role, User, UserId, Username,
};
pub use validation::FieldErrors;
