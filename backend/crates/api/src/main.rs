//! Composition root: read config, build adapters, wire use cases, serve.
//! Run with secrets from Infisical: `infisical run --env=dev -- cargo run -p portfolio-api`.

use std::process::ExitCode;
use std::sync::Arc;

use portfolio_api::cache::CacheLayer;
use portfolio_api::session::CookieSettings;
use portfolio_api::{router, AppState};
use portfolio_application::auth::AuthService;
use portfolio_application::blog::BlogService;
use portfolio_application::media::{MediaService, MediaStorage};
use portfolio_application::messages::MessageService;
use portfolio_application::moderation::ModerationService;
use portfolio_application::notifications::NotificationService;
use portfolio_application::ports::SystemClock;
use portfolio_infrastructure::{
    Argon2Hasher, Config, Database, GoogleOAuth, JwtTokens, MariaDbBlogRepository,
    MariaDbMessagingRepository, MariaDbModerationRepository, MariaDbUserRepository, R2Storage,
    RabbitJobs, RedisCache,
};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> ExitCode {
    init_tracing();
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            tracing::error!(error = %e, "portfolio-api stopped");
            ExitCode::FAILURE
        }
    }
}

async fn run() -> Result<(), Box<dyn std::error::Error>> {
    let config = Config::from_env()?;
    tracing::info!(?config, "starting portfolio-api");

    let db = Database::connect_lazy(
        &config.database_url,
        config.replica_url.as_deref(),
        config.db_max_connections,
    )?;
    let mut auth = AuthService::new(
        Arc::new(MariaDbUserRepository::new(db.clone())),
        Arc::new(Argon2Hasher::new()?),
        Arc::new(JwtTokens::new(&config.jwt_secret, config.session_ttl)),
        Arc::new(SystemClock),
    );
    auth = auth.with_admin_emails(config.admin_emails.clone());
    if let Some(google) = config.google.clone() {
        auth = auth.with_google(Arc::new(GoogleOAuth::new(google)?));
        tracing::info!("sign-in with Google enabled");
    }
    let storage: Option<Arc<dyn MediaStorage>> = match &config.r2 {
        Some(r2) => {
            let storage = R2Storage::new(r2)?;
            match storage.probe().await {
                Ok(()) => tracing::info!(bucket = storage.bucket_name(), "media bucket reachable"),
                // Still start: uploads and reads fail with a logged error until it is fixed.
                Err(e) => {
                    tracing::error!(bucket = storage.bucket_name(), error = %e, "media bucket check failed")
                }
            }
            Some(Arc::new(storage))
        }
        None => {
            tracing::warn!("R2 is not configured: image uploads are disabled");
            None
        }
    };
    let cache = match &config.redis_url {
        Some(url) => {
            let prefix = config.cache_prefix();
            tracing::info!(%prefix, "response cache enabled");
            Some(CacheLayer::new(Arc::new(RedisCache::start(
                url,
                prefix,
                config.redis_timeout,
            )?)))
        }
        None => {
            tracing::warn!("REDIS_URL is not set: every read goes to the database");
            None
        }
    };
    let blog_repo: Arc<dyn portfolio_application::blog::BlogRepository> =
        Arc::new(MariaDbBlogRepository::new(db.clone()));
    let messaging = Arc::new(MariaDbMessagingRepository::new(db.clone()));
    // PF-11: the blog service runs queued jobs; the queue is handed back to it afterwards.
    let worker = BlogService::new(blog_repo.clone()).with_media(storage.clone());
    let jobs: Option<Arc<dyn portfolio_application::jobs::JobQueue>> = match &config.amqp_url {
        Some(url) => {
            tracing::info!("job queue enabled");
            Some(Arc::new(RabbitJobs::start(url.clone(), Arc::new(worker))))
        }
        None => {
            tracing::warn!("AMQP_URL is not set: background work runs during the request");
            None
        }
    };
    let blog = BlogService::new(blog_repo.clone())
        .with_media(storage.clone())
        .with_jobs(jobs);
    let state = AppState {
        auth,
        media: MediaService::new(storage.clone(), Arc::new(SystemClock)),
        blog: blog.clone(),
        moderation: ModerationService::new(
            Arc::new(MariaDbModerationRepository::new(db.clone())),
            blog_repo.clone(),
        ),
        messages: MessageService::new(messaging.clone(), blog_repo),
        notifications: NotificationService::new(messaging),
        health: Arc::new(db.clone()),
        cookies: CookieSettings::new(config.cookie_secure, &config.jwt_secret),
        login_throttle: portfolio_api::throttle::LoginThrottle::default(),
        cache,
    };

    report_database(&db).await;
    db.watch_replica();

    let listener = tokio::net::TcpListener::bind(config.bind_addr).await?;
    tracing::info!(addr = %config.bind_addr, "listening");
    axum::serve(listener, router(state))
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    db.close().await;
    tracing::info!("shut down cleanly");
    Ok(())
}

/// Log whether each node answers. The API still starts when one is down.
async fn report_database(db: &Database) {
    let (primary, replica) = tokio::join!(db.primary_status(), db.replica_status());
    tracing::info!(?primary, ?replica, "database");
}

fn init_tracing() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,sqlx=warn,tower_http=info"));
    let builder = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_target(false);
    if std::env::var("LOG_FORMAT").as_deref() == Ok("json") {
        builder.json().init();
    } else {
        builder.compact().init();
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(_) => std::future::pending::<()>().await,
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
    tracing::info!("shutdown signal received");
}
