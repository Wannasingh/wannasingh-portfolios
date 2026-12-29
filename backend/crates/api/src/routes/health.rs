use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::Serialize;

use crate::state::{AppState, NodeHealth};

#[derive(Serialize)]
pub struct HealthBody {
    status: &'static str,
    version: &'static str,
    database: DatabaseHealth,
}

#[derive(Serialize)]
struct DatabaseHealth {
    primary: NodeBody,
    replica: NodeBody,
}

#[derive(Serialize)]
struct NodeBody {
    status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    latency_ms: Option<u128>,
}

impl From<NodeHealth> for NodeBody {
    fn from(health: NodeHealth) -> Self {
        match health {
            NodeHealth::Up { latency_ms } => Self {
                status: "up",
                latency_ms: Some(latency_ms),
            },
            NodeHealth::Down => Self {
                status: "down",
                latency_ms: None,
            },
            NodeHealth::NotConfigured => Self {
                status: "not_configured",
                latency_ms: None,
            },
        }
    }
}

/// 200 when the primary answers (a missing replica only degrades reads), else 503.
pub async fn health(State(state): State<AppState>) -> (StatusCode, Json<HealthBody>) {
    let (primary, replica) = tokio::join!(state.health.primary(), state.health.replica());
    let primary_up = matches!(primary, NodeHealth::Up { .. });
    let status = match (primary_up, replica) {
        (false, _) => "down",
        (true, NodeHealth::Down) => "degraded",
        _ => "ok",
    };
    let code = if primary_up {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    (
        code,
        Json(HealthBody {
            status,
            version: env!("CARGO_PKG_VERSION"),
            database: DatabaseHealth {
                primary: primary.into(),
                replica: replica.into(),
            },
        }),
    )
}
