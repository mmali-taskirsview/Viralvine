// ViralVine Phase 15: Analytics Service
// Rust-based high-performance analytics and insights engine
// Build with: cargo build --release

use actix_web::{web, App, HttpServer, HttpResponse, middleware};
use actix_cors::Cors;
use serde::{Deserialize, Serialize};
use sqlx::postgres::PgPoolOptions;
use sqlx::{PgPool, Row};
use uuid::Uuid;
use chrono::{DateTime, Utc, Duration};
use tokio::sync::Mutex;
use std::sync::Arc;
use log::{info, error, warn};
use metrics::{counter, histogram, gauge};
use opentelemetry::trace::TraceError;
use tracing::instrument;
use std::collections::HashMap;

// =============================================================================
// TYPES & STRUCTURES
// =============================================================================

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AnalyticsEvent {
    pub user_id: Uuid,
    pub content_id: Option<Uuid>,
    pub event_type: String,
    pub event_category: String,
    pub properties: serde_json::Value,
    pub timestamp: DateTime<Utc>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct EngagementMetrics {
    pub user_id: Uuid,
    pub engagement_score: f32,
    pub virality_score: f32,
    pub trust_score: f32,
    pub moderation_score: f32,
    pub total_posts: i32,
    pub total_comments: i32,
    pub total_views: i32,
    pub active_days_30: i32,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ContentPerformance {
    pub content_id: Uuid,
    pub total_views: i32,
    pub total_likes: i32,
    pub total_comments: i32,
    pub total_shares: i32,
    pub virality_coefficient: f64,
    pub trend_status: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct UserSegment {
    pub user_id: Uuid,
    pub user_type: String,
    pub engagement_level: String,
    pub content_affinity: HashMap<String, f32>,
    pub influence_score: f32,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Recommendation {
    pub content_id: Uuid,
    pub algorithm: String,
    pub confidence_score: f64,
    pub reason: String,
    pub section: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TrendingTopic {
    pub topic_name: String,
    pub mention_count: i32,
    pub unique_creators: i32,
    pub trend_position: i32,
    pub growth_rate: f32,
    pub momentum_score: f32,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AnalyticsResponse<T> {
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
    pub cache: Arc<Mutex<HashMap<String, String>>>,
}

// =============================================================================
// ANALYTICS INGESTION HANDLERS
// =============================================================================

/// Record a new analytics event
#[actix_web::post("/api/v1/analytics/events")]
#[instrument(skip(state))]
async fn ingest_event(
    state: web::Data<AppState>,
    event: web::Json<AnalyticsEvent>,
) -> HttpResponse {
    let start = std::time::Instant::now();

    // Record event to database
    match sqlx::query(
        "INSERT INTO analytics_events 
        (user_id, content_id, event_type, event_category, properties, event_timestamp, event_date)
        VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE)"
    )
    .bind(event.user_id)
    .bind(event.content_id)
    .bind(&event.event_type)
    .bind(&event.event_category)
    .bind(&event.properties)
    .bind(event.timestamp)
    .execute(&state.db)
    .await
    {
        Ok(_) => {
            counter!("analytics_events_ingested", 1);
            let latency = start.elapsed().as_millis() as u64;
            histogram!("event_ingestion_latency_ms", latency as f64);
            
            info!("Event ingested: user_id={}, event_type={}", event.user_id, event.event_type);
            
            HttpResponse::Accepted().json(AnalyticsResponse {
                success: true,
                data: Some(serde_json::json!({"event_id": Uuid::new_v4()})),
                error: None,
                timestamp: Utc::now(),
            })
        }
        Err(e) => {
            error!("Failed to ingest event: {}", e);
            counter!("analytics_event_errors", 1);
            
            HttpResponse::InternalServerError().json(AnalyticsResponse::<()> {
                success: false,
                data: None,
                error: Some("Failed to record event".to_string()),
                timestamp: Utc::now(),
            })
        }
    }
}

/// Batch ingest multiple events
#[actix_web::post("/api/v1/analytics/batch")]
#[instrument(skip(state))]
async fn ingest_batch(
    state: web::Data<AppState>,
    events: web::Json<Vec<AnalyticsEvent>>,
) -> HttpResponse {
    if events.is_empty() {
        return HttpResponse::BadRequest().json(AnalyticsResponse::<()> {
            success: false,
            data: None,
            error: Some("Empty batch".to_string()),
            timestamp: Utc::now(),
        });
    }

    let batch_size = events.len();
    let start = std::time::Instant::now();
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(e) => {
            error!("Failed to start transaction: {}", e);
            return HttpResponse::InternalServerError().finish();
        }
    };

    let mut inserted = 0;
    for event in events.iter() {
        match sqlx::query(
            "INSERT INTO analytics_events 
            (user_id, content_id, event_type, event_category, properties, event_timestamp, event_date)
            VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE)"
        )
        .bind(event.user_id)
        .bind(event.content_id)
        .bind(&event.event_type)
        .bind(&event.event_category)
        .bind(&event.properties)
        .bind(event.timestamp)
        .execute(&mut *tx)
        .await
        {
            Ok(_) => inserted += 1,
            Err(e) => error!("Error in batch: {}", e),
        }
    }

    match tx.commit().await {
        Ok(_) => {
            let latency = start.elapsed().as_millis() as u64;
            counter!("analytics_batch_events_ingested", inserted);
            histogram!("batch_ingestion_latency_ms", latency as f64);
            
            info!("Batch ingested: {} / {} events", inserted, batch_size);
            
            HttpResponse::Accepted().json(AnalyticsResponse {
                success: true,
                data: Some(serde_json::json!({"inserted": inserted})),
                error: None,
                timestamp: Utc::now(),
            })
        }
        Err(e) => {
            error!("Batch commit failed: {}", e);
            HttpResponse::InternalServerError().json(AnalyticsResponse::<()> {
                success: false,
                data: None,
                error: Some("Batch commit failed".to_string()),
                timestamp: Utc::now(),
            })
        }
    }
}

// =============================================================================
// ENGAGEMENT METRICS HANDLERS
// =============================================================================

/// Get engagement metrics for a user
#[actix_web::get("/api/v1/analytics/engagement/{user_id}")]
#[instrument(skip(state))]
async fn get_engagement_metrics(
    state: web::Data<AppState>,
    user_id: web::Path<Uuid>,
) -> HttpResponse {
    let user_id = user_id.into_inner();

    match sqlx::query_as::<_, EngagementMetrics>(
        "SELECT user_id, engagement_score, virality_score, trust_score, 
         moderation_score, total_posts, total_comments, total_views, active_days_30
         FROM engagement_metrics WHERE user_id = $1"
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(metrics)) => {
            counter!("engagement_metrics_retrieved", 1);
            HttpResponse::Ok().json(AnalyticsResponse {
                success: true,
                data: Some(metrics),
                error: None,
                timestamp: Utc::now(),
            })
        }
        Ok(None) => {
            HttpResponse::NotFound().json(AnalyticsResponse::<()> {
                success: false,
                data: None,
                error: Some("User not found".to_string()),
                timestamp: Utc::now(),
            })
        }
        Err(e) => {
            error!("Database error: {}", e);
            HttpResponse::InternalServerError().finish()
        }
    }
}

/// Update engagement metrics (called by batch job)
#[actix_web::post("/api/v1/analytics/engagement/update")]
#[instrument(skip(state))]
async fn update_engagement_metrics(
    state: web::Data<AppState>,
) -> HttpResponse {
    let twenty_four_hours_ago = Utc::now() - Duration::hours(24);

    match sqlx::query(
        "UPDATE engagement_metrics em SET 
         engagement_score = (
           SELECT (
             COALESCE(COUNT(CASE WHEN event_type = 'content_view' THEN 1 END), 0) * 0.1 +
             COALESCE(COUNT(CASE WHEN event_type = 'comment_post' THEN 1 END), 0) * 0.3 +
             COALESCE(COUNT(CASE WHEN event_type = 'content_like' THEN 1 END), 0) * 0.2 +
             COALESCE(COUNT(CASE WHEN event_type = 'content_share' THEN 1 END), 0) * 0.4
           ) FROM analytics_events ae 
           WHERE ae.user_id = em.user_id AND ae.event_timestamp > $1
         ) / 100.0 * 100,
         updated_at = CURRENT_TIMESTAMP
         RETURNING user_id"
    )
    .bind(twenty_four_hours_ago)
    .execute(&state.db)
    .await
    {
        Ok(result) => {
            let updated = result.rows_affected();
            counter!("engagement_metrics_updated", updated);
            
            HttpResponse::Ok().json(AnalyticsResponse {
                success: true,
                data: Some(serde_json::json!({"updated": updated})),
                error: None,
                timestamp: Utc::now(),
            })
        }
        Err(e) => {
            error!("Update failed: {}", e);
            HttpResponse::InternalServerError().json(AnalyticsResponse::<()> {
                success: false,
                data: None,
                error: Some("Update failed".to_string()),
                timestamp: Utc::now(),
            })
        }
    }
}

// =============================================================================
// TRENDING TOPICS HANDLERS
// =============================================================================

/// Get top trending topics
#[actix_web::get("/api/v1/analytics/trending")]
#[instrument(skip(state))]
async fn get_trending_topics(
    state: web::Data<AppState>,
) -> HttpResponse {
    match sqlx::query_as::<_, TrendingTopic>(
        "SELECT topic_name, mention_count, unique_creators, trend_position, 
         growth_rate, momentum_score
         FROM trending_topics 
         WHERE date = CURRENT_DATE 
         ORDER BY trend_position ASC 
         LIMIT 20"
    )
    .fetch_all(&state.db)
    .await
    {
        Ok(topics) => {
            counter!("trending_topics_retrieved", topics.len() as u64);
            HttpResponse::Ok().json(AnalyticsResponse {
                success: true,
                data: Some(topics),
                error: None,
                timestamp: Utc::now(),
            })
        }
        Err(e) => {
            error!("Query error: {}", e);
            HttpResponse::InternalServerError().finish()
        }
    }
}

// =============================================================================
// RECOMMENDATIONS HANDLERS
// =============================================================================

/// Get personalized recommendations for a user
#[actix_web::get("/api/v1/analytics/recommendations/{user_id}")]
#[instrument(skip(state))]
async fn get_recommendations(
    state: web::Data<AppState>,
    user_id: web::Path<Uuid>,
) -> HttpResponse {
    let user_id = user_id.into_inner();

    match sqlx::query_as::<_, Recommendation>(
        "SELECT recommended_content_id as content_id, algorithm, confidence_score, 
         reason, section
         FROM recommendations 
         WHERE user_id = $1 AND expired_at IS NULL
         ORDER BY recommendation_rank ASC
         LIMIT 20"
    )
    .bind(user_id)
    .fetch_all(&state.db)
    .await
    {
        Ok(recommendations) => {
            counter!("recommendations_retrieved", recommendations.len() as u64);
            HttpResponse::Ok().json(AnalyticsResponse {
                success: true,
                data: Some(recommendations),
                error: None,
                timestamp: Utc::now(),
            })
        }
        Err(e) => {
            error!("Recommendation error: {}", e);
            HttpResponse::InternalServerError().finish()
        }
    }
}

// =============================================================================
// HEALTH & METRICS HANDLERS
// =============================================================================

#[actix_web::get("/health")]
async fn health_check() -> HttpResponse {
    HttpResponse::Ok().json(serde_json::json!({
        "status": "up",
        "service": "analytics",
        "timestamp": Utc::now()
    }))
}

#[actix_web::get("/ready")]
async fn ready_check(state: web::Data<AppState>) -> HttpResponse {
    match state.db.acquire().await {
        Ok(_) => HttpResponse::Ok().json(serde_json::json!({
            "ready": true,
            "database": "connected"
        })),
        Err(_) => HttpResponse::ServiceUnavailable().finish(),
    }
}

// =============================================================================
// APPLICATION SETUP
// =============================================================================

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    // Initialize logging
    env_logger::init_from_env(env_logger::Env::new().default_filter_or("info"));

    // Initialize metrics
    metrics_exporter_prometheus::PrometheusBuilder::new()
        .install_receiver()
        .expect("failed to install prometheus metrics exporter");

    // Database connection pool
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
        cache: Arc::new(Mutex::new(HashMap::new())),
    });

    let server_addr = std::env::var("SERVER_ADDR").unwrap_or_else(|_| "0.0.0.0:5000".to_string());

    info!("Starting Analytics Service on {}", server_addr);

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
            .service(ready_check)
            .service(ingest_event)
            .service(ingest_batch)
            .service(get_engagement_metrics)
            .service(update_engagement_metrics)
            .service(get_trending_topics)
            .service(get_recommendations)
    })
    .bind(&server_addr)?
    .run()
    .await
}
