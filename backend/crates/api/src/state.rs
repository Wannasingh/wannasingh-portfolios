use std::sync::Arc;

use portfolio_application::auth::AuthService;
use portfolio_application::blog::BlogService;
use portfolio_application::media::MediaService;
use portfolio_application::messages::MessageService;
use portfolio_application::moderation::ModerationService;
use portfolio_application::notifications::NotificationService;
use portfolio_infrastructure::Database;

use crate::cache::CacheLayer;
use crate::session::CookieSettings;
use crate::throttle::LoginThrottle;

/// Shared by every handler. Cheap to clone.
#[derive(Clone)]
pub struct AppState {
    pub auth: AuthService,
    pub blog: BlogService,
    pub media: MediaService,
    pub moderation: ModerationService,
    pub messages: MessageService,
    pub notifications: NotificationService,
    pub health: Arc<dyn HealthProbe>,
    pub cookies: CookieSettings,
    pub login_throttle: LoginThrottle,
    /// PF-10 response cache for public reads; `None` when REDIS_URL is not set.
    pub cache: Option<CacheLayer>,
}

/// What `/health` asks about. A trait so tests can run without a database.
#[async_trait::async_trait]
pub trait HealthProbe: Send + Sync {
    async fn primary(&self) -> NodeHealth;
    async fn replica(&self) -> NodeHealth;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NodeHealth {
    Up { latency_ms: u128 },
    Down,
    NotConfigured,
}

#[async_trait::async_trait]
impl HealthProbe for Database {
    async fn primary(&self) -> NodeHealth {
        self.primary_status().await.into()
    }
    async fn replica(&self) -> NodeHealth {
        self.replica_status().await.into()
    }
}

impl From<portfolio_infrastructure::db::NodeStatus> for NodeHealth {
    fn from(status: portfolio_infrastructure::db::NodeStatus) -> Self {
        use portfolio_infrastructure::db::NodeStatus;
        match status {
            NodeStatus::Up { latency_ms } => NodeHealth::Up { latency_ms },
            NodeStatus::Down => NodeHealth::Down,
            NodeStatus::NotConfigured => NodeHealth::NotConfigured,
        }
    }
}
