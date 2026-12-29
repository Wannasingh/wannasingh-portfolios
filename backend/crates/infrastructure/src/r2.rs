//! Cloudflare R2 (S3 API) for uploaded media.
//!
//! Each environment has its own private bucket and its own API token, scoped to that
//! bucket only (Object Read & Write). Requests are presigned for a few seconds and sent
//! with reqwest; nothing is ever made public on the bucket itself.

use std::time::Duration;

use async_trait::async_trait;
use bytes::Bytes;
use futures_util::TryStreamExt;
use portfolio_application::media::{MediaStorage, StoredObject};
use portfolio_application::InfraError;
use portfolio_domain::media::{MediaKey, MediaKind};
use reqwest::{header, StatusCode};
use rusty_s3::actions::{DeleteObject, GetObject, HeadObject, PutObject};
use rusty_s3::{Bucket, Credentials, S3Action, UrlStyle};

/// Presigned URLs only need to live long enough for the request we are about to send.
const SIGN_FOR: Duration = Duration::from_secs(60);

#[derive(Clone)]
pub struct R2Config {
    pub account_id: String,
    pub access_key_id: String,
    pub secret_access_key: String,
    pub bucket: String,
}

impl std::fmt::Debug for R2Config {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("R2Config")
            .field("account_id", &self.account_id)
            .field("access_key_id", &"***")
            .field("secret_access_key", &"***")
            .field("bucket", &self.bucket)
            .finish()
    }
}

pub struct R2Storage {
    bucket: Bucket,
    credentials: Credentials,
    http: reqwest::Client,
}

fn infra(context: &'static str) -> impl FnOnce(reqwest::Error) -> InfraError {
    move |e| InfraError::new(context, e.without_url())
}

impl R2Storage {
    pub fn new(config: &R2Config) -> Result<Self, InfraError> {
        let endpoint = url::Url::parse(&format!(
            "https://{}.r2.cloudflarestorage.com",
            config.account_id
        ))
        .map_err(|e| InfraError::new("r2 endpoint", e))?;
        let bucket = Bucket::new(endpoint, UrlStyle::Path, config.bucket.clone(), "auto")
            .map_err(|e| InfraError::new("r2 bucket", e))?;
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(5))
            // No total limit: a video streams to slow readers for minutes. A stalled read
            // still fails after 30 s.
            .read_timeout(Duration::from_secs(30))
            .build()
            .map_err(infra("r2 http client"))?;
        Ok(Self {
            bucket,
            credentials: Credentials::new(
                config.access_key_id.clone(),
                config.secret_access_key.clone(),
            ),
            http,
        })
    }

    pub fn bucket_name(&self) -> &str {
        self.bucket.name()
    }

    /// Checks the token against the bucket with a HEAD on a key that never exists:
    /// 404 means the credentials work, 401/403 means they do not.
    pub async fn probe(&self) -> Result<(), InfraError> {
        let url = HeadObject::new(
            &self.bucket,
            Some(&self.credentials),
            "_probe/does-not-exist",
        )
        .sign(SIGN_FOR);
        let status = self
            .http
            .head(url)
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .map_err(infra("r2 probe"))?
            .status();
        match status {
            StatusCode::NOT_FOUND | StatusCode::OK => Ok(()),
            other => Err(InfraError::new(
                "r2 probe",
                format!("bucket answered {other}"),
            )),
        }
    }
}

#[async_trait]
impl MediaStorage for R2Storage {
    async fn put(&self, key: &MediaKey, kind: MediaKind, bytes: Bytes) -> Result<(), InfraError> {
        let url =
            PutObject::new(&self.bucket, Some(&self.credentials), key.as_str()).sign(SIGN_FOR);
        let response = self
            .http
            .put(url)
            .timeout(Duration::from_secs(600))
            .header(header::CONTENT_TYPE, kind.content_type())
            .header(header::CONTENT_LENGTH, bytes.len())
            .body(bytes)
            .send()
            .await
            .map_err(infra("r2 put"))?;
        if !response.status().is_success() {
            return Err(InfraError::new(
                "r2 put",
                format!("bucket answered {}", response.status()),
            ));
        }
        Ok(())
    }

    async fn get(
        &self,
        key: &MediaKey,
        range: Option<&str>,
    ) -> Result<Option<StoredObject>, InfraError> {
        let url =
            GetObject::new(&self.bucket, Some(&self.credentials), key.as_str()).sign(SIGN_FOR);
        let mut request = self.http.get(url.clone());
        if let Some(range) = range {
            request = request.header(header::RANGE, range);
        }
        let mut response = request.send().await.map_err(infra("r2 get"))?;
        if response.status() == StatusCode::RANGE_NOT_SATISFIABLE {
            // Past the end of the file: serve it whole instead.
            response = self.http.get(url).send().await.map_err(infra("r2 get"))?;
        }
        match response.status() {
            StatusCode::NOT_FOUND => return Ok(None),
            status if !status.is_success() => {
                return Err(InfraError::new(
                    "r2 get",
                    format!("bucket answered {status}"),
                ))
            }
            _ => {}
        }
        let etag = response
            .headers()
            .get(header::ETAG)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned);
        let length = response.content_length();
        let content_range = (response.status() == StatusCode::PARTIAL_CONTENT)
            .then(|| response.headers().get(header::CONTENT_RANGE))
            .flatten()
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned);
        let body = response
            .bytes_stream()
            .map_err(|e| std::io::Error::other(e.without_url()));
        Ok(Some(StoredObject {
            length,
            etag,
            content_range,
            body: Box::pin(body),
        }))
    }

    async fn delete(&self, key: &MediaKey) -> Result<(), InfraError> {
        let url =
            DeleteObject::new(&self.bucket, Some(&self.credentials), key.as_str()).sign(SIGN_FOR);
        let response = self
            .http
            .delete(url)
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .map_err(infra("r2 delete"))?;
        // S3 answers 204 whether or not the object existed.
        if !response.status().is_success() {
            return Err(InfraError::new(
                "r2 delete",
                format!("bucket answered {}", response.status()),
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config() -> R2Config {
        R2Config {
            account_id: "0123456789abcdef0123456789abcdef".into(),
            access_key_id: "AKIDEXAMPLE".into(),
            secret_access_key: "super-secret-value".into(),
            bucket: "wannasingh-dev".into(),
        }
    }

    #[test]
    fn debug_hides_credentials() {
        let shown = format!("{:?}", config());
        assert!(!shown.contains("AKIDEXAMPLE") && !shown.contains("super-secret-value"));
        assert!(shown.contains("wannasingh-dev"));
    }

    #[test]
    fn presigned_urls_are_path_style_on_the_account_endpoint() {
        let storage = R2Storage::new(&config()).expect("storage");
        let url = GetObject::new(
            &storage.bucket,
            Some(&storage.credentials),
            "blog/2026/12/a.png",
        )
        .sign(SIGN_FOR);
        assert_eq!(
            url.host_str(),
            Some("0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com")
        );
        assert_eq!(url.path(), "/wannasingh-dev/blog/2026/12/a.png");
        assert!(url
            .query()
            .is_some_and(|q| q.contains("X-Amz-Signature=") && !q.contains("super-secret")));
    }
}
