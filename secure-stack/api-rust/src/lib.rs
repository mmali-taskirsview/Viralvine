pub mod auth;
pub mod config;
pub mod handlers;
pub mod ingestion;
pub mod models;
pub mod state;
pub mod token_maintenance;

use axum::{
    extract::DefaultBodyLimit,
    http::{header, HeaderValue, Method},
    routing::{get, post},
    Router,
};
use tower_http::{
    cors::{AllowOrigin, CorsLayer},
    request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer},
    trace::TraceLayer,
};

use crate::{config::AppConfig, state::AppState};

pub fn build_app(state: AppState, cfg: &AppConfig) -> Router {
    let allowed_origins: Vec<HeaderValue> = cfg
        .allowed_origins
        .iter()
        .filter_map(|origin| origin.parse::<HeaderValue>().ok())
        .collect();

    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(allowed_origins))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION])
        .max_age(std::time::Duration::from_secs(3600));

    Router::new()
        .route("/health", get(handlers::health::health_check))
        .route("/auth/register", post(handlers::auth::register))
        .route("/auth/login", post(handlers::auth::login))
        .route("/auth/refresh", post(handlers::auth::refresh))
        .route("/auth/logout", post(handlers::auth::logout))
        .route("/reports", get(handlers::reports::list_reports))
        .route("/reports", post(handlers::reports::create_report))
        .route("/bulletins", get(handlers::ingestion::list_bulletins))
        .route("/admin/bulletins/stats", get(handlers::ingestion::get_bulletin_stats))
        .route("/admin/bulletins/pending", get(handlers::ingestion::list_pending_bulletins))
        .route("/admin/bulletins/:id/moderate", post(handlers::ingestion::moderate_bulletin))
        .route("/admin/sources/facebook", get(handlers::ingestion::list_facebook_sources))
        .route("/admin/sources/facebook", post(handlers::ingestion::create_facebook_source))
        .route("/admin/ingest/facebook/run", post(handlers::ingestion::trigger_facebook_ingestion))
        .route("/ads/config", get(handlers::ads::get_ad_config))
        .route("/ads/events", post(handlers::ads::record_ad_event))
        .route("/ads/stats/placements", get(handlers::ads::get_placement_stats))
        .route("/ads/stats/networks", get(handlers::ads::get_network_stats))
        .route("/ads/stats/attribution", get(handlers::ads::get_attribution_matrix))
        .route("/ads/dashboard/overview", get(handlers::ads::get_dashboard_overview))
        .route("/ads/dashboard/revenue-trends", get(handlers::ads::get_revenue_trends))
        .layer(DefaultBodyLimit::max(cfg.max_body_bytes))
        .layer(SetRequestIdLayer::new(
            header::HeaderName::from_static("x-request-id"),
            MakeRequestUuid,
        ))
        .layer(PropagateRequestIdLayer::new(header::HeaderName::from_static(
            "x-request-id",
        )))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
