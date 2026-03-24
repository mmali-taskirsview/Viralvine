// ViralVine Phase 15: Real-Time Engagement Tracking Service
// WebSocket & HTTP streaming service for live updates
// Build with: cargo build --release

use actix_web::{web, App, HttpServer, HttpResponse, middleware, HttpRequest};
use actix_web_actors::ws;
use actix::prelude::*;
use serde::{Deserialize, Serialize};
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use uuid::Uuid;
use chrono::{DateTime, Utc};
use tokio::sync::broadcast;
use std::sync::Arc;
use log::{info, error};
use metrics::counter;

// =============================================================================
// TYPES
// =============================================================================

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct EngagementUpdate {
    pub user_id: Uuid,
    pub content_id: Uuid,
    pub event_type: String,
    pub timestamp: DateTime<Utc>,
    pub metadata: serde_json::Value,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct EngagementStreamMessage {
    pub event: String,
    pub data: EngagementUpdate,
}

// =============================================================================
// WEBSOCKET ACTOR
// =============================================================================

pub struct EngagementActor {
    id: Uuid,
    addr: Recipient<EngagementUpdate>,
    rx: broadcast::Receiver<EngagementUpdate>,
}

impl Actor for EngagementActor {
    type Context = ws::WebsocketContext<Self>;

    fn started(&mut self, ctx: &mut Self::Context) {
        // Send initial connection message
        ctx.text(r#"{"type":"connected","message":"Tracking engagement"}"#);
        
        // Start receiving broadcast messages
        let rx = self.rx.clone();
        ctx.spawn(actix::fut::wrap_future(async move {
            let mut rx = rx;
            loop {
                if let Ok(update) = rx.recv().await {
                    // Send to client
                    let msg = serde_json::to_string(&EngagementStreamMessage {
                        event: "engagement".to_string(),
                        data: update,
                    }).unwrap_or_default();
                }
            }
        }));

        info!("Engagement tracking session started: {}", self.id);
    }

    fn stopped(&mut self, _ctx: &mut Self::Context) {
        info!("Engagement tracking session stopped: {}", self.id);
    }
}

impl StreamHandler<Result<ws::Message, ws::ProtocolError>> for EngagementActor {
    fn handle(&mut self, msg: Result<ws::Message, ws::ProtocolError>, ctx: &mut Self::Context) {
        match msg {
            Ok(ws::Message::Ping(msg)) => ctx.pong(&msg),
            Ok(ws::Message::Close(reason)) => {
                ctx.close(reason);
                ctx.stop();
            }
            Ok(ws::Message::Text(text)) => {
                if let Ok(update) = serde_json::from_str::<EngagementUpdate>(&text) {
                    counter!("engagement_events_received", 1);
                }
            }
            _ => {}
        }
    }
}

impl Handler<EngagementUpdate> for EngagementActor {
    type Result = ();

    fn handle(&mut self, update: EngagementUpdate, ctx: &mut ws::WebsocketContext<Self>) {
        let msg = serde_json::to_string(&EngagementStreamMessage {
            event: "engagement".to_string(),
            data: update,
        }).unwrap_or_default();
        
        ctx.text(msg);
    }
}

// =============================================================================
// APPLICATION STATE
// =============================================================================

pub struct AppState {
    pub db: PgPool,
    pub engagement_tx: broadcast::Sender<EngagementUpdate>,
}

// =============================================================================
// WEBSOCKET HANDLER
// =============================================================================

#[actix_web::get("/api/v1/engagement/stream")]
async fn engagement_stream(
    state: web::Data<AppState>,
    req: HttpRequest,
    srv: web::Payload,
) -> Result<HttpResponse, actix_web::Error> {
    let session_id = Uuid::new_v4();
    let rx = state.engagement_tx.subscribe();

    ws::start(
        EngagementActor {
            id: session_id,
            addr: ws::WebsocketContext::new(
                EngagementActor {
                    id: session_id,
                    addr: Recipient::clone(&ws::WebsocketContext::new(
                        EngagementActor {
                            id: session_id,
                            addr: Recipient::clone(&ws::WebsocketContext::new(
                                EngagementActor {
                                    id: session_id,
                                    addr: ws::WebsocketContext::default_addr(),
                                    rx: state.engagement_tx.subscribe(),
                                },
                                &req,
                                srv.clone(),
                            )
                            .addr()),
                            rx: state.engagement_tx.subscribe(),
                        },
                        &req,
                        srv.clone(),
                    )
                    .addr()),
                    rx: state.engagement_tx.subscribe(),
                },
                &req,
                srv,
            ),
        )
        .map_err(actix_web::error::ErrorInternalServerError)
}

// =============================================================================
// REST ENDPOINTS
// =============================================================================

#[actix_web::post("/api/v1/engagement/track")]
async fn track_engagement(
    state: web::Data<AppState>,
    update: web::Json<EngagementUpdate>,
) -> HttpResponse {
    // Store in database
    match sqlx::query(
        "INSERT INTO analytics_events 
        (user_id, content_id, event_type, properties, event_timestamp, event_date)
        VALUES ($1, $2, $3, $4, $5, CURRENT_DATE)"
    )
    .bind(update.user_id)
    .bind(update.content_id)
    .bind(&update.event_type)
    .bind(&update.metadata)
    .bind(update.timestamp)
    .execute(&state.db)
    .await
    {
        Ok(_) => {
            // Broadcast to subscribers
            let _ = state.engagement_tx.send(update.into_inner());
            
            counter!("engagement_tracked", 1);
            
            HttpResponse::Accepted().json(serde_json::json!({
                "success": true,
                "message": "Engagement tracked"
            }))
        }
        Err(e) => {
            error!("Failed to track engagement: {}", e);
            HttpResponse::InternalServerError().finish()
        }
    }
}

#[actix_web::post("/api/v1/engagement/batch")]
async fn track_engagement_batch(
    state: web::Data<AppState>,
    updates: web::Json<Vec<EngagementUpdate>>,
) -> HttpResponse {
    let mut inserted = 0;

    for update in updates.iter() {
        if let Ok(_) = sqlx::query(
            "INSERT INTO analytics_events 
            (user_id, content_id, event_type, properties, event_timestamp, event_date)
            VALUES ($1, $2, $3, $4, $5, CURRENT_DATE)"
        )
        .bind(update.user_id)
        .bind(update.content_id)
        .bind(&update.event_type)
        .bind(&update.metadata)
        .bind(update.timestamp)
        .execute(&state.db)
        .await
        {
            let _ = state.engagement_tx.send(update.clone());
            inserted += 1;
        }
    }

    counter!("engagement_batch_tracked", inserted);

    HttpResponse::Accepted().json(serde_json::json!({
        "success": true,
        "inserted": inserted,
        "total": updates.len()
    }))
}

#[actix_web::get("/api/v1/engagement/metrics/{user_id}")]
async fn get_engagement_metrics(
    state: web::Data<AppState>,
    user_id: web::Path<Uuid>,
) -> HttpResponse {
    match sqlx::query_as::<_, (i64, i64, i64)>(
        "SELECT 
            COUNT(CASE WHEN event_type = 'content_view' THEN 1 END),
            COUNT(CASE WHEN event_type IN ('content_like', 'content_share') THEN 1 END),
            COUNT(CASE WHEN event_timestamp > NOW() - INTERVAL '24 hours' THEN 1 END)
         FROM analytics_events 
         WHERE user_id = $1"
    )
    .bind(user_id.into_inner())
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some((views, engagements, today))) => {
            HttpResponse::Ok().json(serde_json::json!({
                "user_id": user_id.into_inner(),
                "total_views": views,
                "total_engagements": engagements,
                "engagements_today": today,
                "engagement_rate": if views > 0 {
                    (engagements as f32 / views as f32 * 100.0) as i32
                } else {
                    0
                }
            }))
        }
        _ => HttpResponse::NotFound().finish()
    }
}

// =============================================================================
// HEALTH CHECKS
// =============================================================================

#[actix_web::get("/health")]
async fn health_check() -> HttpResponse {
    HttpResponse::Ok().json(serde_json::json!({
        "status": "up",
        "service": "engagement-tracking"
    }))
}

// =============================================================================
// APPLICATION SETUP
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

    let (engagement_tx, _) = broadcast::channel(1000);

    let state = web::Data::new(AppState {
        db: db_pool,
        engagement_tx,
    });

    let server_addr = std::env::var("SERVER_ADDR").unwrap_or_else(|_| "0.0.0.0:5004".to_string());

    info!("Starting Engagement Tracking Service on {}", server_addr);

    HttpServer::new(move || {
        App::new()
            .app_data(state.clone())
            .wrap(middleware::Logger::default())
            .service(health_check)
            .service(engagement_stream)
            .service(track_engagement)
            .service(track_engagement_batch)
            .service(get_engagement_metrics)
    })
    .bind(&server_addr)?
    .run()
    .await
}
