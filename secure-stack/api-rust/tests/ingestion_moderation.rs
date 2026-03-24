use axum::{
    body::{to_bytes, Body},
    http::{Request, StatusCode},
};
use serde_json::{json, Value};
use sqlx::postgres::PgPoolOptions;
use tower::ServiceExt;
use viralvine_api::{
    auth::create_access_token,
    build_app,
    config::AppConfig,
    state::AppState,
};

async fn test_pool() -> sqlx::PgPool {
    let database_url = std::env::var("DATABASE_URL")
        .expect("DATABASE_URL must be set for integration tests");

    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&database_url)
        .await
        .expect("connect to test database");

    sqlx::raw_sql(include_str!("../migrations/001_init.sql"))
        .execute(&pool)
        .await
        .expect("apply base schema");
    sqlx::raw_sql(include_str!("../migrations/002_facebook_ingestion.sql"))
        .execute(&pool)
        .await
        .expect("apply ingestion schema");

    sqlx::query("TRUNCATE TABLE bulletins, facebook_sources, refresh_tokens, moderation_actions, reports, audit_logs, users RESTART IDENTITY CASCADE")
        .execute(&pool)
        .await
        .expect("truncate test tables");

    pool
}

fn test_config() -> AppConfig {
    AppConfig {
        app_env: "development".to_string(),
        app_host: "127.0.0.1".to_string(),
        app_port: 8080,
        database_url: std::env::var("DATABASE_URL")
            .expect("DATABASE_URL must be set for integration tests"),
        jwt_secret: "test_secret_that_is_long_and_random_enough_12345".to_string(),
        access_token_ttl_minutes: 30,
        refresh_token_ttl_days: 14,
        allowed_origins: vec!["http://localhost:3000".to_string()],
        login_rate_limit_window_minutes: 15,
        login_rate_limit_max_attempts: 10,
        max_body_bytes: 1_048_576,
        facebook_graph_api_base: "https://graph.facebook.com/v20.0".to_string(),
        facebook_access_token: None,
        facebook_ingest_limit_per_source: 10,
        auto_publish_trust_threshold: 85,
    }
}

async fn body_json(response: axum::response::Response) -> Value {
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("read body bytes");
    serde_json::from_slice(&bytes).expect("parse json body")
}

async fn insert_user(pool: &sqlx::PgPool, username: &str, role: &str) -> i64 {
    let (user_id,): (i64,) = sqlx::query_as(
        "INSERT INTO users (username, email, password_hash, role)
         VALUES ($1, $2, 'not-used-in-test', $3::user_role)
         RETURNING id",
    )
    .bind(username)
    .bind(format!("{}@example.com", username))
    .bind(role)
    .fetch_one(pool)
    .await
    .expect("insert user");

    user_id
}

async fn insert_pending_bulletin(pool: &sqlx::PgPool, external_post_id: &str) -> i64 {
    let (id,): (i64,) = sqlx::query_as(
        "INSERT INTO bulletins (
            source_type, source_ref, external_post_id,
            division, district, title, details,
            category, status, risk_score, is_sensitive
        )
        VALUES (
            'facebook', 'page-1', $1,
            'dhaka', 'dhaka', 'Pending bulletin', 'Details pending moderation',
            'problem', 'pending', 75, TRUE
        )
        RETURNING id",
    )
    .bind(external_post_id)
    .fetch_one(pool)
    .await
    .expect("insert pending bulletin");

    id
}

#[tokio::test]
async fn moderator_can_publish_pending_bulletin() {
    let pool = test_pool().await;
    let cfg = test_config();

    let moderator_id = insert_user(&pool, "moderator_user", "moderator").await;
    let bulletin_id = insert_pending_bulletin(&pool, "post-001").await;

    let app = build_app(
        AppState {
            pool: pool.clone(),
            config: cfg.clone(),
        },
        &cfg,
    );

    let token = create_access_token(moderator_id, "moderator", &cfg.jwt_secret, 10)
        .expect("create moderator token");

    let req = Request::builder()
        .method("POST")
        .uri(format!("/admin/bulletins/{}/moderate", bulletin_id))
        .header("content-type", "application/json")
        .header("authorization", format!("Bearer {token}"))
        .body(Body::from(
            json!({"action": "publish", "reason": "verified by moderator"}).to_string(),
        ))
        .expect("build moderate request");

    let res = app.clone().oneshot(req).await.expect("moderate response");
    assert_eq!(res.status(), StatusCode::OK);

    let body = body_json(res).await;
    assert_eq!(body["success"], true);
    assert_eq!(body["data"]["status"], "published");
    assert!(body["data"]["published_at"].is_string());

    let (status,): (String,) = sqlx::query_as("SELECT status::text FROM bulletins WHERE id = $1")
        .bind(bulletin_id)
        .fetch_one(&pool)
        .await
        .expect("load bulletin status");
    assert_eq!(status, "published");
}

#[tokio::test]
async fn reporter_cannot_moderate_pending_bulletin() {
    let pool = test_pool().await;
    let cfg = test_config();

    let reporter_id = insert_user(&pool, "reporter_user", "reporter").await;
    let bulletin_id = insert_pending_bulletin(&pool, "post-002").await;

    let app = build_app(
        AppState {
            pool: pool.clone(),
            config: cfg.clone(),
        },
        &cfg,
    );

    let token = create_access_token(reporter_id, "reporter", &cfg.jwt_secret, 10)
        .expect("create reporter token");

    let req = Request::builder()
        .method("POST")
        .uri(format!("/admin/bulletins/{}/moderate", bulletin_id))
        .header("content-type", "application/json")
        .header("authorization", format!("Bearer {token}"))
        .body(Body::from(json!({"action": "reject"}).to_string()))
        .expect("build moderate request");

    let res = app.oneshot(req).await.expect("moderate response");
    assert_eq!(res.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn moderator_can_list_pending_queue() {
    let pool = test_pool().await;
    let cfg = test_config();

    let moderator_id = insert_user(&pool, "queue_moderator", "moderator").await;
    let _pending_id = insert_pending_bulletin(&pool, "post-003").await;

    sqlx::query(
        "INSERT INTO bulletins (
            source_type, source_ref, external_post_id,
            division, district, title, details,
            category, status, risk_score, is_sensitive, published_at
        )
        VALUES (
            'facebook', 'page-1', 'post-004',
            'dhaka', 'dhaka', 'Published bulletin', 'Already public',
            'positive', 'published', 10, FALSE, NOW()
        )",
    )
    .execute(&pool)
    .await
    .expect("insert published bulletin");

    let app = build_app(
        AppState {
            pool: pool.clone(),
            config: cfg.clone(),
        },
        &cfg,
    );

    let token = create_access_token(moderator_id, "moderator", &cfg.jwt_secret, 10)
        .expect("create moderator token");

    let req = Request::builder()
        .method("GET")
        .uri("/admin/bulletins/pending?limit=10")
        .header("authorization", format!("Bearer {token}"))
        .body(Body::empty())
        .expect("build queue request");

    let res = app.oneshot(req).await.expect("queue response");
    assert_eq!(res.status(), StatusCode::OK);

    let body = body_json(res).await;
    assert_eq!(body["success"], true);
    let items = body["data"].as_array().expect("data array");
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["status"], "pending");
}

#[tokio::test]
async fn moderator_can_view_bulletin_stats() {
    let pool = test_pool().await;
    let cfg = test_config();

    let moderator_id = insert_user(&pool, "stats_moderator", "moderator").await;
    let _pending_one = insert_pending_bulletin(&pool, "post-101").await;

    sqlx::query(
        "INSERT INTO bulletins (
            source_type, source_ref, external_post_id,
            division, district, title, details,
            category, status, risk_score, is_sensitive, published_at
        )
        VALUES (
            'facebook', 'page-1', 'post-102',
            'dhaka', 'dhaka', 'Published bulletin', 'Already public',
            'positive', 'published', 10, FALSE, NOW()
        )",
    )
    .execute(&pool)
    .await
    .expect("insert published bulletin");

    sqlx::query(
        "INSERT INTO bulletins (
            source_type, source_ref, external_post_id,
            division, district, title, details,
            category, status, risk_score, is_sensitive
        )
        VALUES (
            'facebook', 'page-1', 'post-103',
            'dhaka', 'dhaka', 'Rejected bulletin', 'Rejected content',
            'problem', 'rejected', 65, TRUE
        )",
    )
    .execute(&pool)
    .await
    .expect("insert rejected bulletin");

    let app = build_app(
        AppState {
            pool: pool.clone(),
            config: cfg.clone(),
        },
        &cfg,
    );

    let token = create_access_token(moderator_id, "moderator", &cfg.jwt_secret, 10)
        .expect("create moderator token");

    let req = Request::builder()
        .method("GET")
        .uri("/admin/bulletins/stats")
        .header("authorization", format!("Bearer {token}"))
        .body(Body::empty())
        .expect("build stats request");

    let res = app.oneshot(req).await.expect("stats response");
    assert_eq!(res.status(), StatusCode::OK);

    let body = body_json(res).await;
    assert_eq!(body["success"], true);
    assert_eq!(body["data"]["pending_total"], 1);
    assert_eq!(body["data"]["pending_high_risk"], 1);
    assert_eq!(body["data"]["published_last_24h"], 1);
    assert_eq!(body["data"]["rejected_last_24h"], 1);
}

#[tokio::test]
async fn reporter_cannot_view_bulletin_stats() {
    let pool = test_pool().await;
    let cfg = test_config();

    let reporter_id = insert_user(&pool, "stats_reporter", "reporter").await;

    let app = build_app(
        AppState {
            pool,
            config: cfg.clone(),
        },
        &cfg,
    );

    let token = create_access_token(reporter_id, "reporter", &cfg.jwt_secret, 10)
        .expect("create reporter token");

    let req = Request::builder()
        .method("GET")
        .uri("/admin/bulletins/stats")
        .header("authorization", format!("Bearer {token}"))
        .body(Body::empty())
        .expect("build stats request");

    let res = app.oneshot(req).await.expect("stats response");
    assert_eq!(res.status(), StatusCode::FORBIDDEN);
}