//! Media use cases: admins upload images; anyone may read an image by its key.
//!
//! Buckets stay private. Reads go through the API, which only ever asks the bucket for
//! keys shaped like the ones uploads create.

use std::pin::Pin;
use std::sync::Arc;

use async_trait::async_trait;
use bytes::Bytes;
use chrono::Datelike;
use futures_core::Stream;
use portfolio_domain::media::{validate_upload, ImageKind, MediaFolder, MediaKey};
use portfolio_domain::Role;

use crate::error::{AppError, InfraError};
use crate::ports::{Clock, Session};

/// Where uploaded files are served from (Next.js rewrites it to `/api/v1/media/`).
pub const MEDIA_PATH_PREFIX: &str = "/media/";

pub type ByteStream = Pin<Box<dyn Stream<Item = Result<Bytes, std::io::Error>> + Send>>;

pub struct StoredObject {
    pub length: Option<u64>,
    pub etag: Option<String>,
    pub body: ByteStream,
}

#[async_trait]
pub trait MediaStorage: Send + Sync {
    async fn put(&self, key: &MediaKey, kind: ImageKind, bytes: Bytes) -> Result<(), InfraError>;
    /// `None` when the object does not exist.
    async fn get(&self, key: &MediaKey) -> Result<Option<StoredObject>, InfraError>;
    async fn delete(&self, key: &MediaKey) -> Result<(), InfraError>;
}

pub struct Uploaded {
    pub key: MediaKey,
    /// Site path to store in posts and profiles: `/media/<key>`.
    pub url: String,
    pub content_type: &'static str,
    pub size: usize,
}

pub struct MediaObject {
    pub content_type: &'static str,
    pub object: StoredObject,
}

#[derive(Clone)]
pub struct MediaService {
    storage: Option<Arc<dyn MediaStorage>>,
    clock: Arc<dyn Clock>,
}

impl MediaService {
    /// `storage` is `None` when no bucket is configured; uploads then fail clearly.
    pub fn new(storage: Option<Arc<dyn MediaStorage>>, clock: Arc<dyn Clock>) -> Self {
        Self { storage, clock }
    }

    pub fn enabled(&self) -> bool {
        self.storage.is_some()
    }

    fn storage(&self) -> Result<&Arc<dyn MediaStorage>, AppError> {
        self.storage
            .as_ref()
            .ok_or(AppError::Unavailable("Media storage is not configured"))
    }

    pub async fn upload(
        &self,
        viewer: &Session,
        folder: &str,
        bytes: Bytes,
    ) -> Result<Uploaded, AppError> {
        if viewer.role != Role::Admin {
            return Err(AppError::Forbidden);
        }
        let folder = MediaFolder::parse(folder).map_err(AppError::Validation)?;
        let kind = validate_upload(&bytes).map_err(AppError::Validation)?;
        let storage = self.storage()?;

        let now = self.clock.now();
        let id = uuid::Uuid::new_v4().simple().to_string();
        let key = MediaKey::new(folder, now.year(), now.month(), &id, kind);
        let size = bytes.len();
        storage.put(&key, kind, bytes).await?;
        tracing::info!(key = key.as_str(), size, by = %viewer.user_id, "media uploaded");
        Ok(Uploaded {
            url: format!("{MEDIA_PATH_PREFIX}{}", key.as_str()),
            key,
            content_type: kind.content_type(),
            size,
        })
    }

    /// Unknown or malformed keys are simply not found.
    pub async fn open(&self, raw_key: &str) -> Result<MediaObject, AppError> {
        let (key, kind) = MediaKey::parse(raw_key).ok_or(AppError::NotFound)?;
        let object = self.storage()?.get(&key).await?.ok_or(AppError::NotFound)?;
        Ok(MediaObject {
            content_type: kind.content_type(),
            object,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use chrono::{DateTime, Duration, TimeZone, Utc};

    use super::*;

    struct FixedClock;
    impl Clock for FixedClock {
        fn now(&self) -> DateTime<Utc> {
            Utc.with_ymd_and_hms(2026, 12, 29, 0, 0, 0)
                .single()
                .expect("date")
        }
    }

    #[derive(Default)]
    struct MemoryStorage(Mutex<Vec<(String, Bytes)>>);

    #[async_trait]
    impl MediaStorage for MemoryStorage {
        async fn put(&self, key: &MediaKey, _: ImageKind, bytes: Bytes) -> Result<(), InfraError> {
            self.0
                .lock()
                .expect("lock")
                .push((key.as_str().to_owned(), bytes));
            Ok(())
        }
        async fn get(&self, key: &MediaKey) -> Result<Option<StoredObject>, InfraError> {
            let found = self
                .0
                .lock()
                .expect("lock")
                .iter()
                .find(|(k, _)| k == key.as_str())
                .map(|(_, b)| b.clone());
            Ok(found.map(|b| StoredObject {
                length: Some(b.len() as u64),
                etag: None,
                body: Box::pin(futures_util_once(b)),
            }))
        }
        async fn delete(&self, key: &MediaKey) -> Result<(), InfraError> {
            self.0
                .lock()
                .expect("lock")
                .retain(|(k, _)| k != key.as_str());
            Ok(())
        }
    }

    fn futures_util_once(b: Bytes) -> impl Stream<Item = Result<Bytes, std::io::Error>> {
        struct Once(Option<Bytes>);
        impl Stream for Once {
            type Item = Result<Bytes, std::io::Error>;
            fn poll_next(
                mut self: Pin<&mut Self>,
                _: &mut std::task::Context<'_>,
            ) -> std::task::Poll<Option<Self::Item>> {
                std::task::Poll::Ready(self.0.take().map(Ok))
            }
        }
        Once(Some(b))
    }

    fn session(role: Role) -> Session {
        Session {
            user_id: "00000000-0000-0000-0000-000000000001"
                .parse()
                .expect("uuid"),
            role,
            expires_at: Utc::now() + Duration::days(1),
        }
    }

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n rest of the file";

    #[tokio::test]
    async fn admins_upload_into_dated_keys_and_read_them_back() {
        let storage = Arc::new(MemoryStorage::default());
        let media = MediaService::new(Some(storage.clone()), Arc::new(FixedClock));
        let up = media
            .upload(&session(Role::Admin), "blog", Bytes::from_static(PNG))
            .await
            .expect("upload");
        assert!(up.url.starts_with("/media/blog/2026/12/") && up.url.ends_with(".png"));
        assert_eq!(up.content_type, "image/png");

        let read = media.open(up.key.as_str()).await.expect("found");
        assert_eq!(
            (read.content_type, read.object.length),
            ("image/png", Some(PNG.len() as u64))
        );
    }

    #[tokio::test]
    async fn uploads_are_admin_only_and_checked() {
        let media = MediaService::new(
            Some(Arc::new(MemoryStorage::default())),
            Arc::new(FixedClock),
        );
        let bytes = || Bytes::from_static(PNG);
        assert!(matches!(
            media.upload(&session(Role::User), "blog", bytes()).await,
            Err(AppError::Forbidden)
        ));
        assert!(matches!(
            media
                .upload(&session(Role::Admin), "secrets", bytes())
                .await,
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            media
                .upload(&session(Role::Admin), "blog", Bytes::from_static(b"<svg/>"))
                .await,
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            media.open("../../etc/passwd").await,
            Err(AppError::NotFound)
        ));
    }

    #[tokio::test]
    async fn without_a_bucket_uploads_say_so() {
        let media = MediaService::new(None, Arc::new(FixedClock));
        assert!(!media.enabled());
        assert!(matches!(
            media
                .upload(&session(Role::Admin), "blog", Bytes::from_static(PNG))
                .await,
            Err(AppError::Unavailable(_))
        ));
    }
}
