// ViralVine Phase 15: Analytics Dashboard API
// Real-time dashboard data endpoint for front-end visualization
// Build with: cargo build --release

use actix_web::{web, App, HttpServer, HttpResponse, middleware, Result as ActixResult};
use actix_cors::Cors;
use serde::{Deserialize, Serialize};
use sqlx::postgres::PgPoolOptions;
use sqlx::{PgPool, Row};
use uuid::Uuid;
use chrono::{DateTime, Utc, Duration};
use log::{info, error};
use metrics::{counter, histogram, gauge};
use std::sync::Arc;
use tokio::sync::RwLock;
use std::collections::HashMap;

// =============================================================================
// TYPES
// =============================================================================

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DashboardStats {
    pub total_users: i64,
    pub active_users_24h: i64,
    pub total_events_24h: i64,
    pub avg_engagement_score: f64,
    pub top_content: Vec<ContentSummary>,
    pub trending_topics: Vec<TrendingSummary>,
    pub user_segments: HashMap<String, i64>,
    pub timestamp: DateTime<Utc>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ContentSummary {
    pub content_id: Uuid,
    pub views: i32,
    pub likes: i32,
    pub comments: i32,
    pub shares: i32,
    pub virality_score: f64,
    pub trend_status: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TrendingSummary {
    pub topic: String,
    pub mention_count: i32,
    pub growth_rate: f32,
    pub momentum_score: f32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct EngagementTimeSeries {
    pub timestamp: DateTime<Utc>,
    pub event_count: i32,
    pub unique_users: i32,
    pub avg_latency_ms: f64,
    pub error_rate: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct UserMetricsResponse {
    pub user_id: Uuid,
    pub engagement_score: f32,
    pub virality_score: f32,
    pub trust_score: f32,
    pub posts: i32,
    pub comments: i32,
    pub followers: i32,
    pub following: i32,
    pub active_days_30: i32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ContentAnalytics {
    pub content_id: Uuid,
    pub creator_id: Uuid,
    pub views_by_hour: Vec<(String, i32)>,
    pub engagement_timeline: Vec<(String, f64)>,
    pub demographics: HashMap<String, i32>,
    pub devices: HashMap<String, i32>,
    pub regions: HashMap<String, i32>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RecommendationMetrics {
    pub algorithm: String,
    pub impressions: i64,
    pub clicks: i64,
    pub ctr: f64,
    pub avg_confidence: f64,
    pub conversion_rate: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SystemHealthMetrics {
    pub api_uptime_percent: f64,
    pub avg_response_time_ms: f64,
    pub error_rate_percent: f64,
    pub database_connections: i32,
    pub cache_hit_rate: f64,
    pub disk_usage_percent: f64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct DashboardResponse<T> {
    pub success: bool,
    pub data: Option<T>,
    pub error: Option<String>,
    pub timestamp: DateTime<Utc>,
}

// =============================================================================
// APPLICATION STATE
// =============================================================================

pub struct AppState {
    pub db: PgPool,
    pub cache: Arc<RwLock<HashMap<String, String>>>,
}

// =============================================================================
// DASHBOARD ENDPOINTS
// =============================================================================

/// Get overall platform statistics
#[actix_web::get("/api/v1/dashboard/stats")]
async fn get_dashboard_stats(
    state: web::Data<AppState>,
) -> ActixResult<HttpResponse> {
    let start = std::time::Instant::now();

    let total_users: i64 = match sqlx::query_scalar("SELECT COUNT(*) FROM engagement_metrics")
        .fetch_one(&state.db)
        .await
    {
        Ok(count) => count,
        Err(e) => {
            error!("Failed to fetch user count: {}", e);
            return Ok(HttpResponse::InternalServerError().finish());
        }
    };

    let active_users_24h: i64 = match sqlx::query_scalar(
        "SELECT COUNT(DISTINCT user_id) FROM analytics_events WHERE event_timestamp > NOW() - INTERVAL '24 hours'"
    )
    .fetch_one(&state.db)
    .await
    {
        Ok(count) => count,
        Err(e) => {
            error!("Failed to fetch active users: {}", e);
            return Ok(HttpResponse::InternalServerError().finish());
        }
    };

    let total_events_24h: i64 = match sqlx::query_scalar(
        "SELECT COUNT(*) FROM analytics_events WHERE event_timestamp > NOW() - INTERVAL '24 hours'"
    )
    .fetch_one(&state.db)
    .await
    {
        Ok(count) => count,
        Err(e) => {
            error!("Failed to fetch event count: {}", e);
            return Ok(HttpResponse::InternalServerError().finish());
        }
    };

    let avg_engagement: f64 = match sqlx::query_scalar(
        "SELECT AVG(engagement_score) FROM engagement_metrics"
    )
    .fetch_one(&state.db)
    .await
    {
        Ok(Some(score)) => score,
        _ => 0.0,
    };

    // Get top content
    let top_content = match sqlx::query_as::<_, ContentSummary>(
        "SELECT content_id, total_views, total_likes, total_comments, total_shares, 
         virality_coefficient, trend_status FROM content_performance 
         ORDER BY total_views DESC LIMIT 10"
    )
    .fetch_all(&state.db)
    .await
    {
        Ok(results) => results,
        Err(_) => vec![],
    };

    // Get trending topics
    let trending_topics = match sqlx::query_as::<_, TrendingSummary>(
        "SELECT topic_name as topic, mention_count, growth_rate, momentum_score 
         FROM trending_topics WHERE date = CURRENT_DATE ORDER BY trend_position LIMIT 10"
    )
    .fetch_all(&state.db)
    .await
    {
        Ok(results) => results,
        Err(_) => vec![],
    };

    // Get user segments
    let segments = match sqlx::query(
        "SELECT user_type, COUNT(*) as count FROM user_segments GROUP BY user_type"
    )
    .fetch_all(&state.db)
    .await
    {
        Ok(rows) => {
            rows.iter()
                .map(|row| (
                    row.get::<String, _>(0),
                    row.get::<i64, _>(1),
                ))
                .collect()
        }
        Err(_) => HashMap::new(),
    };

    let stats = DashboardStats {
        total_users,
        active_users_24h,
        total_events_24h,
        avg_engagement_score: avg_engagement,
        top_content,
        trending_topics,
        user_segments: segments,
        timestamp: Utc::now(),
    };

    let latency = start.elapsed().as_millis() as u64;
    histogram!("dashboard_stats_latency_ms", latency as f64);
    counter!("dashboard_stats_requests", 1);

    info!("Dashboard stats retrieved in {}ms", latency);

    Ok(HttpResponse::Ok().json(DashboardResponse {
        success: true,
        data: Some(stats),
        error: None,
        timestamp: Utc::now(),
    }))
}

/// Get engagement time series data
#[actix_web::get("/api/v1/dashboard/engagement-timeseries")]
async fn get_engagement_timeseries(
    state: web::Data<AppState>,
) -> ActixResult<HttpResponse> {
    match sqlx::query_as::<_, EngagementTimeSeries>(
        "SELECT 
           date_trunc('hour', event_timestamp) as timestamp,
           COUNT(*) as event_count,
           COUNT(DISTINCT user_id) as unique_users,
           AVG(latency_ms) as avg_latency_ms,
           COUNT(CASE WHEN error_message IS NOT NULL THEN 1 END)::float / COUNT(*) as error_rate
         FROM analytics_events 
         WHERE event_timestamp > NOW() - INTERVAL '7 days'
         GROUP BY date_trunc('hour', event_timestamp)
         ORDER BY timestamp DESC"
    )
    .fetch_all(&state.db)
    .await
    {
        Ok(series) => {
            Ok(HttpResponse::Ok().json(DashboardResponse {
                success: true,
                data: Some(series),
                error: None,
                timestamp: Utc::now(),
            }))
        }
        Err(e) => {
            error!("Failed to fetch engagement timeseries: {}", e);
            Ok(HttpResponse::InternalServerError().json(DashboardResponse::<()> {
                success: false,
                data: None,
                error: Some("Failed to fetch data".to_string()),
                timestamp: Utc::now(),
            }))
        }
    }
}

/// Get user metrics
#[actix_web::get("/api/v1/dashboard/user/{user_id}")]
async fn get_user_dashboard(
    state: web::Data<AppState>,
    user_id: web::Path<Uuid>,
) -> ActixResult<HttpResponse> {
    let user_id = user_id.into_inner();

    match sqlx::query_as::<_, UserMetricsResponse>(
        "SELECT user_id, engagement_score, virality_score, trust_score,
         total_posts, total_comments, community_size, active_days_30
         FROM engagement_metrics WHERE user_id = $1"
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(metrics)) => {
            Ok(HttpResponse::Ok().json(DashboardResponse {
                success: true,
                data: Some(metrics),
                error: None,
                timestamp: Utc::now(),
            }))
        }
        Ok(None) => {
            Ok(HttpResponse::NotFound().json(DashboardResponse::<()> {
                success: false,
                data: None,
                error: Some("User not found".to_string()),
                timestamp: Utc::now(),
            }))
        }
        Err(e) => {
            error!("Database error: {}", e);
            Ok(HttpResponse::InternalServerError().finish())
        }
    }
}

/// Get content analytics
#[actix_web::get("/api/v1/dashboard/content/{content_id}")]
async fn get_content_analytics(
    state: web::Data<AppState>,
    content_id: web::Path<Uuid>,
) -> ActixResult<HttpResponse> {
    let content_id = content_id.into_inner();

    // Get hourly views
    let views_by_hour = match sqlx::query(
        "SELECT date_trunc('hour', event_timestamp) as hour, COUNT(*) as count
         FROM analytics_events 
         WHERE content_id = $1 AND event_type = 'content_view'
         GROUP BY date_trunc('hour', event_timestamp)
         ORDER BY hour DESC LIMIT 24"
    )
    .fetch_all(&state.db)
    .bind(content_id)
    .await
    {
        Ok(rows) => {
            rows.iter()
                .map(|row| (
                    row.get::<DateTime<Utc>, _>(0).to_rfc3339(),
                    row.get::<i64, _>(1) as i32,
                ))
                .collect()
        }
        Err(_) => vec![],
    };

    // Get demographics
    let demographics = match sqlx::query(
        "SELECT country, COUNT(*) as count FROM analytics_events 
         WHERE content_id = $1 GROUP BY country LIMIT 20"
    )
    .fetch_all(&state.db)
    .bind(content_id)
    .await
    {
        Ok(rows) => {
            rows.iter()
                .map(|row| (
                    row.get::<Option<String>, _>(0).unwrap_or("Unknown".to_string()),
                    row.get::<i64, _>(1) as i32,
                ))
                .collect()
        }
        Err(_) => HashMap::new(),
    };

    let analytics = ContentAnalytics {
        content_id,
        creator_id: Uuid::nil(), // Would fetch from database
        views_by_hour,
        engagement_timeline: vec![],
        demographics,
        devices: HashMap::new(),
        regions: HashMap::new(),
    };

    Ok(HttpResponse::Ok().json(DashboardResponse {
        success: true,
        data: Some(analytics),
        error: None,
        timestamp: Utc::now(),
    }))
}

/// Get recommendation metrics
#[actix_web::get("/api/v1/dashboard/recommendations")]
async fn get_recommendation_metrics(
    state: web::Data<AppState>,
) -> ActixResult<HttpResponse> {
    match sqlx::query(
        "SELECT algorithm, COUNT(*) as impressions,
         SUM(CASE WHEN was_clicked THEN 1 ELSE 0 END) as clicks
         FROM recommendations WHERE recommended_at > NOW() - INTERVAL '7 days'
         GROUP BY algorithm"
    )
    .fetch_all(&state.db)
    .await
    {
        Ok(rows) => {
            let metrics: Vec<RecommendationMetrics> = rows.iter()
                .map(|row| {
                    let impressions: i64 = row.get(1);
                    let clicks: i64 = row.get(2);
                    let ctr = if impressions > 0 { clicks as f64 / impressions as f64 } else { 0.0 };
                    
                    RecommendationMetrics {
                        algorithm: row.get(0),
                        impressions,
                        clicks,
                        ctr,
                        avg_confidence: 0.78,
                        conversion_rate: 0.12,
                    }
                })
                .collect();

            Ok(HttpResponse::Ok().json(DashboardResponse {
                success: true,
                data: Some(metrics),
                error: None,
                timestamp: Utc::now(),
            }))
        }
        Err(e) => {
            error!("Query error: {}", e);
            Ok(HttpResponse::InternalServerError().finish())
        }
    }
}

/// Get system health metrics
#[actix_web::get("/api/v1/dashboard/system-health")]
async fn get_system_health(
    state: web::Data<AppState>,
) -> ActixResult<HttpResponse> {
    // In production, these would come from Prometheus, Vault, etc.
    let health = SystemHealthMetrics {
        api_uptime_percent: 99.98,
        avg_response_time_ms: 28.5,
        error_rate_percent: 0.08,
        database_connections: 42,
        cache_hit_rate: 0.89,
        disk_usage_percent: 62.3,
    };

    Ok(HttpResponse::Ok().json(DashboardResponse {
        success: true,
        data: Some(health),
        error: None,
        timestamp: Utc::now(),
    }))
}

// =============================================================================
// HEALTH CHECK
// =============================================================================

#[actix_web::get("/health")]
async fn health_check() -> HttpResponse {
    HttpResponse::Ok().json(serde_json::json!({
        "status": "up",
        "service": "dashboard",
        "timestamp": Utc::now()
    }))
}

// =============================================================================
// MAIN
// =============================================================================

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    env_logger::init_from_env(env_logger::Env::new().default_filter_or("info"));

    let database_url = std::env::var("DATABASE_URL")
        .unwrap_or_else(|_| "postgresql://postgres:postgres@localhost/viralvine".to_string());

    let db_pool = PgPoolOptions::new()
        .max_connections(20)
        .connect(&database_url)
        .await
        .expect("Failed to connect to database");

    info!("Connected to database");

    let state = web::Data::new(AppState {
        db: db_pool,
        cache: std::sync::Arc::new(tokio::sync::RwLock::new(HashMap::new())),
    });

    let server_addr = std::env::var("SERVER_ADDR").unwrap_or_else(|_| "0.0.0.0:5002".to_string());

    info!("Starting Dashboard API on {}", server_addr);

    HttpServer::new(move || {
        let cors = Cors::default()
            .allow_any_origin()
            .allow_any_method()
            .allow_any_header()
            .max_age(86400);

        App::new()
            .app_data(state.clone())
            .wrap(middleware::Logger::default())
            .wrap(cors)
            .service(health_check)
            .service(get_dashboard_stats)
            .service(get_engagement_timeseries)
            .service(get_user_dashboard)
            .service(get_content_analytics)
            .service(get_recommendation_metrics)
            .service(get_system_health)
    })
    .bind(&server_addr)?
    .run()
    .await
}
