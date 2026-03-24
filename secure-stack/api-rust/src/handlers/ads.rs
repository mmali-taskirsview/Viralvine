use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::{IntoResponse, Json},
};
use chrono::Utc;
use serde_json::json;
use sqlx::Row;

use crate::{
    models::{
        AdConfigResponse, AdEventRow, AdNetwork, AdPerformanceMetrics, AdPlacement,
        ApiResponse, AttributionMatrixRow, DashboardOverview, DashboardParams,
        NetworkStats, PlacementStats, RecordAdEventRequest, RevenueTrendRow,
    },
    state::AppState,
};

// Ad configuration (static)
const AD_CONFIG: &str = r#"{
    "mediation": "open_mediation",
    "providers": [
        {"id": "admob", "name": "AdMob", "priority": 1},
        {"id": "meta", "name": "Meta Audience Network", "priority": 2},
        {"id": "applovin", "name": "AppLovin", "priority": 3},
        {"id": "unity", "name": "Unity Ads", "priority": 4}
    ],
    "placements": [
        {"id": "banner_home", "format": "banner", "status": "enabled"},
        {"id": "native_feed", "format": "native", "status": "enabled"},
        {"id": "banner_submit", "format": "banner", "status": "enabled"},
        {"id": "banner_admin", "format": "banner", "status": "enabled"},
        {"id": "banner_admin_login", "format": "banner", "status": "enabled"},
        {"id": "interstitial_break", "format": "interstitial", "status": "enabled"},
        {"id": "rewarded_bonus", "format": "rewarded", "status": "enabled"},
        {"id": "app_open", "format": "app_open", "status": "enabled"}
    ]
}"#;

pub async fn get_ad_config() -> impl IntoResponse {
    if let Ok(config) = serde_json::from_str::<AdConfigResponse>(AD_CONFIG) {
        Json(ApiResponse {
            success: true,
            data: Some(config),
            message: None,
        })
    } else {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Failed to parse ad configuration".to_string()),
            }),
        )
            .into_response()
    }
}

pub async fn record_ad_event(
    State(state): State<AppState>,
    Json(payload): Json<RecordAdEventRequest>,
) -> impl IntoResponse {
    let result = sqlx::query(
        r#"INSERT INTO ad_events (placement_id, event, revenue, network, created_at)
           VALUES ($1, $2, $3, $4, NOW())
           RETURNING id, placement_id, event, revenue, network, created_at"#,
    )
    .bind(&payload.placement_id)
    .bind(&payload.event)
    .bind(payload.revenue)
    .bind(&payload.network)
    .fetch_one(&state.pool)
    .await;

    match result {
        Ok(row) => {
            let event = AdEventRow {
                id: row.get("id"),
                placement_id: row.get("placement_id"),
                event: row.get("event"),
                revenue: row.get("revenue"),
                network: row.get("network"),
                created_at: row.get("created_at"),
            };

            (
                StatusCode::CREATED,
                Json(ApiResponse {
                    success: true,
                    data: Some(event),
                    message: None,
                }),
            )
                .into_response()
        }
        Err(e) => {
            tracing::error!("Failed to record ad event: {:?}", e);
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("Failed to record ad event".to_string()),
                }),
            )
                .into_response()
        }
    }
}

pub async fn get_placement_stats(
    State(state): State<AppState>,
    Query(params): Query<DashboardParams>,
) -> impl IntoResponse {
    let days = params.days.unwrap_or(30).max(1).min(365) as i32;
    let limit = params.limit.unwrap_or(10).max(1).min(100) as i32;

    let result = sqlx::query_as::<_, PlacementStats>(
        r#"SELECT
            placement_id,
            COALESCE(SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END), 0) as impressions,
            COALESCE(SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END), 0) as clicks,
            COALESCE(SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END), 0) as rewards,
            COALESCE(SUM(revenue), 0.0) as revenue,
            CASE WHEN SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) > 0
                 THEN (SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END)::float /
                       SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END)) * 100
                 ELSE 0 END as ctr,
            CASE WHEN SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) > 0
                 THEN (COALESCE(SUM(revenue), 0.0) /
                       SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END)) * 1000
                 ELSE 0 END as ecpm
           FROM ad_events
           WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
           GROUP BY placement_id
           ORDER BY revenue DESC
           LIMIT $2"#,
    )
    .bind(days)
    .bind(limit)
    .fetch_all(&state.pool)
    .await;

    match result {
        Ok(stats) => Json(ApiResponse {
            success: true,
            data: Some(stats),
            message: None,
        })
        .into_response(),
        Err(e) => {
            tracing::error!("Failed to fetch placement stats: {:?}", e);
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<Vec<PlacementStats>> {
                    success: false,
                    data: None,
                    message: Some("Failed to fetch placement stats".to_string()),
                }),
            )
                .into_response()
        }
    }
}

pub async fn get_network_stats(
    State(state): State<AppState>,
    Query(params): Query<DashboardParams>,
) -> impl IntoResponse {
    let days = params.days.unwrap_or(30).max(1).min(365) as i32;

    let result = sqlx::query_as::<_, NetworkStats>(
        r#"SELECT
            COALESCE(network, 'unknown') as network,
            COALESCE(SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END), 0) as impressions,
            COALESCE(SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END), 0) as clicks,
            COALESCE(SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END), 0) as rewards,
            COALESCE(SUM(revenue), 0.0) as revenue,
            CASE WHEN SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) > 0
                 THEN (SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END)::float /
                       SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END)) * 100
                 ELSE 0 END as ctr,
            CASE WHEN SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) > 0
                 THEN (COALESCE(SUM(revenue), 0.0) /
                       SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END)) * 1000
                 ELSE 0 END as ecpm
           FROM ad_events
           WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
           GROUP BY network
           ORDER BY revenue DESC"#,
    )
    .bind(days)
    .fetch_all(&state.pool)
    .await;

    match result {
        Ok(stats) => Json(ApiResponse {
            success: true,
            data: Some(stats),
            message: None,
        })
        .into_response(),
        Err(e) => {
            tracing::error!("Failed to fetch network stats: {:?}", e);
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<Vec<NetworkStats>> {
                    success: false,
                    data: None,
                    message: Some("Failed to fetch network stats".to_string()),
                }),
            )
                .into_response()
        }
    }
}

pub async fn get_attribution_matrix(
    State(state): State<AppState>,
    Query(params): Query<DashboardParams>,
) -> impl IntoResponse {
    let days = params.days.unwrap_or(30).max(1).min(365) as i32;

    let result = sqlx::query_as::<_, AttributionMatrixRow>(
        r#"SELECT
            placement_id,
            COALESCE(network, 'unknown') as network,
            COALESCE(SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END), 0) as impressions,
            COALESCE(SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END), 0) as clicks,
            COALESCE(SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END), 0) as rewards,
            COALESCE(SUM(revenue), 0.0) as revenue,
            CASE WHEN SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END) > 0
                 THEN (COALESCE(SUM(revenue), 0.0) /
                       SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END)) * 1000
                 ELSE 0 END as ecpm
           FROM ad_events
           WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
           GROUP BY placement_id, network
           ORDER BY revenue DESC"#,
    )
    .bind(days)
    .fetch_all(&state.pool)
    .await;

    match result {
        Ok(matrix) => Json(ApiResponse {
            success: true,
            data: Some(matrix),
            message: None,
        })
        .into_response(),
        Err(e) => {
            tracing::error!("Failed to fetch attribution matrix: {:?}", e);
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<Vec<AttributionMatrixRow>> {
                    success: false,
                    data: None,
                    message: Some("Failed to fetch attribution matrix".to_string()),
                }),
            )
                .into_response()
        }
    }
}

pub async fn get_dashboard_overview(
    State(state): State<AppState>,
    Query(params): Query<DashboardParams>,
) -> impl IntoResponse {
    let days = params.days.unwrap_or(30).max(1).min(365) as i32;

    let result = sqlx::query(
        r#"SELECT
            COUNT(DISTINCT placement_id)::int8 as total_placements,
            COUNT(DISTINCT CASE WHEN event IN ('impression', 'app_open') THEN placement_id END)::int8 as active_placements,
            COALESCE(SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END), 0)::int8 as total_impressions,
            COALESCE(SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END), 0)::int8 as total_clicks,
            COALESCE(SUM(CASE WHEN event = 'reward' THEN 1 ELSE 0 END), 0)::int8 as total_rewards,
            COALESCE(SUM(revenue), 0.0)::float8 as total_revenue,
            COUNT(DISTINCT network)::int8 as active_networks,
            COUNT(DISTINCT DATE(created_at))::int8 as active_days
           FROM ad_events
           WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')"#,
    )
    .bind(days)
    .fetch_one(&state.pool)
    .await;

    match result {
        Ok(row) => {
            let impressions: i64 = row.get("total_impressions");
            let clicks: i64 = row.get("total_clicks");
            let revenue: f64 = row.get("total_revenue");
            let active_days: i64 = row.get("active_days");

            let ctr = if impressions > 0 {
                (clicks as f64 / impressions as f64) * 100.0
            } else {
                0.0
            };

            let ecpm = if impressions > 0 {
                (revenue / impressions as f64) * 1000.0
            } else {
                0.0
            };

            let revenue_per_day = if active_days > 0 {
                revenue / active_days as f64
            } else {
                0.0
            };

            let overview = DashboardOverview {
                timeframe_days: days,
                total_placements: row.get("total_placements"),
                active_placements: row.get("active_placements"),
                total_impressions: impressions,
                total_clicks: clicks,
                total_rewards: row.get("total_rewards"),
                total_revenue: revenue,
                active_networks: row.get("active_networks"),
                active_days,
                ctr,
                ecpm,
                revenue_per_day,
            };

            Json(ApiResponse {
                success: true,
                data: Some(overview),
                message: None,
            })
            .into_response()
        }
        Err(e) => {
            tracing::error!("Failed to fetch dashboard overview: {:?}", e);
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<DashboardOverview> {
                    success: false,
                    data: None,
                    message: Some("Failed to fetch dashboard overview".to_string()),
                }),
            )
                .into_response()
        }
    }
}

pub async fn get_revenue_trends(
    State(state): State<AppState>,
    Query(params): Query<DashboardParams>,
) -> impl IntoResponse {
    let days = params.days.unwrap_or(30).max(1).min(365) as i32;

    let result = sqlx::query(
        r#"SELECT
            DATE(created_at)::timestamp as date,
            COALESCE(SUM(CASE WHEN event IN ('impression', 'app_open') THEN 1 ELSE 0 END), 0)::int8 as impressions,
            COALESCE(SUM(CASE WHEN event = 'click' THEN 1 ELSE 0 END), 0)::int8 as clicks,
            COALESCE(SUM(revenue), 0.0)::float8 as revenue
           FROM ad_events
           WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
           GROUP BY DATE(created_at)
           ORDER BY date DESC"#,
    )
    .bind(days)
    .fetch_all(&state.pool)
    .await;

    match result {
        Ok(rows) => {
            let trends: Vec<RevenueTrendRow> = rows
                .iter()
                .map(|row| {
                    let impressions: i64 = row.get("impressions");
                    let revenue: f64 = row.get("revenue");

                    let ecpm = if impressions > 0 {
                        (revenue / impressions as f64) * 1000.0
                    } else {
                        0.0
                    };

                    RevenueTrendRow {
                        date: row.get("date"),
                        impressions,
                        clicks: row.get("clicks"),
                        revenue,
                        ecpm,
                    }
                })
                .collect();

            Json(ApiResponse {
                success: true,
                data: Some(trends),
                message: None,
            })
            .into_response()
        }
        Err(e) => {
            tracing::error!("Failed to fetch revenue trends: {:?}", e);
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<Vec<RevenueTrendRow>> {
                    success: false,
                    data: None,
                    message: Some("Failed to fetch revenue trends".to_string()),
                }),
            )
                .into_response()
        }
    }
}
