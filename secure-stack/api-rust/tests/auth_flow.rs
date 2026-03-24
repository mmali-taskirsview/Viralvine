use axum::{
    body::{to_bytes, Body},
    http::{header, HeaderValue, Request, StatusCode},
};
use serde_json::{json, Value};
use sqlx::postgres::PgPoolOptions;
use tower::ServiceExt;
use viralvine_api::{
    auth::{hash_password, hash_refresh_token},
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

    // Ensure schema exists for test runs.
    sqlx::raw_sql(include_str!("../migrations/001_init.sql"))
        .execute(&pool)
        .await
        .expect("apply base schema");
    sqlx::raw_sql(include_str!("../migrations/002_facebook_ingestion.sql"))
        .execute(&pool)
        .await
        .expect("apply ingestion schema");

    // Clean state between tests.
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

fn test_config_with_max_body(max_body_bytes: usize) -> AppConfig {
    let mut cfg = test_config();
    cfg.max_body_bytes = max_body_bytes;
    cfg
}

async fn body_json(response: axum::response::Response) -> Value {
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("read body bytes");
    serde_json::from_slice(&bytes).expect("parse json body")
}

async fn login_tokens(
    app: &axum::Router,
    identifier: &str,
    password: &str,
) -> (String, String) {
    let login_req = Request::builder()
        .method("POST")
        .uri("/auth/login")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({"identifier": identifier, "password": password}).to_string(),
        ))
        .expect("build login request");

    let login_res = app
        .clone()
        .oneshot(login_req)
        .await
        .expect("login response");
    assert_eq!(login_res.status(), StatusCode::OK);

    let login_json = body_json(login_res).await;
    let access_token = login_json["data"]["access_token"]
        .as_str()
        .expect("access token")
        .to_string();
    let refresh_token = login_json["data"]["refresh_token"]
        .as_str()
        .expect("refresh token")
        .to_string();

    (access_token, refresh_token)
}

#[tokio::test]
async fn login_refresh_logout_flow_works() {
    let pool = test_pool().await;
    let cfg = test_config();

    let password_hash = hash_password("StrongPass123!").expect("hash password");
    let (user_id,): (i64,) = sqlx::query_as(
        "INSERT INTO users (username, email, password_hash, role) VALUES ($1, $2, $3, 'admin') RETURNING id"
    )
    .bind("admin")
    .bind("admin@example.com")
    .bind(password_hash)
    .fetch_one(&pool)
    .await
    .expect("insert test user");

    let app = build_app(AppState { pool: pool.clone(), config: cfg.clone() }, &cfg);

    let login_req = Request::builder()
        .method("POST")
        .uri("/auth/login")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({"identifier": "admin", "password": "StrongPass123!"}).to_string(),
        ))
        .expect("build login request");

    let login_res = app.clone().oneshot(login_req).await.expect("login response");
    assert_eq!(login_res.status(), StatusCode::OK);

    let login_json = body_json(login_res).await;
    let auth_data = login_json["data"].clone();
    let access_token = auth_data["access_token"].as_str().expect("access token");
    let refresh_token = auth_data["refresh_token"].as_str().expect("refresh token");
    assert!(!access_token.is_empty());
    assert!(!refresh_token.is_empty());

    let refresh_req = Request::builder()
        .method("POST")
        .uri("/auth/refresh")
        .header("content-type", "application/json")
        .body(Body::from(json!({"refresh_token": refresh_token}).to_string()))
        .expect("build refresh request");

    let refresh_res = app.clone().oneshot(refresh_req).await.expect("refresh response");
    assert_eq!(refresh_res.status(), StatusCode::OK);
    let refresh_json = body_json(refresh_res).await;
    let new_refresh_token = refresh_json["data"]["refresh_token"]
        .as_str()
        .expect("new refresh token")
        .to_string();
    assert_ne!(refresh_token, new_refresh_token);

    let logout_req = Request::builder()
        .method("POST")
        .uri("/auth/logout")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({"refresh_token": new_refresh_token}).to_string(),
        ))
        .expect("build logout request");

    let logout_res = app.clone().oneshot(logout_req).await.expect("logout response");
    assert_eq!(logout_res.status(), StatusCode::OK);

    let refresh_after_logout_req = Request::builder()
        .method("POST")
        .uri("/auth/refresh")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({"refresh_token": refresh_token}).to_string(),
        ))
        .expect("build refresh request after logout");

    let refresh_after_logout_res = app
        .clone()
        .oneshot(refresh_after_logout_req)
        .await
        .expect("refresh after logout response");
    assert_eq!(refresh_after_logout_res.status(), StatusCode::UNAUTHORIZED);

    let audit_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM audit_logs WHERE actor_user_id = $1 AND event_type IN ('auth.login', 'auth.refresh', 'auth.logout')",
    )
    .bind(user_id)
    .fetch_one(&pool)
    .await
    .expect("count audit rows");

    assert!(audit_count >= 3);
}

#[tokio::test]
async fn login_rate_limit_blocks_after_failures() {
    let pool = test_pool().await;
    let cfg = test_config();
    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    for attempt in 1..=11 {
        let req = Request::builder()
            .method("POST")
            .uri("/auth/login")
            .header("content-type", "application/json")
            .body(Body::from(
                json!({"identifier": "nobody", "password": "wrongpass123"}).to_string(),
            ))
            .expect("build throttling test request");

        let res = app.clone().oneshot(req).await.expect("throttling response");
        if attempt <= 10 {
            assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
        } else {
            assert_eq!(res.status(), StatusCode::TOO_MANY_REQUESTS);
        }
    }
}

#[tokio::test]
async fn report_submission_requires_authorization() {
    let pool = test_pool().await;
    let cfg = test_config();
    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    let req = Request::builder()
        .method("POST")
        .uri("/reports")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({
                "division": "dhaka",
                "district": "Dhaka",
                "upazila": null,
                "title": "No auth report",
                "details": "This report should be blocked without auth token.",
                "fb_link": null,
                "category": "problem"
            })
            .to_string(),
        ))
        .expect("build unauthorized report request");

    let res = app.clone().oneshot(req).await.expect("report response");
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn report_submission_with_token_is_created_as_pending() {
    let pool = test_pool().await;
    let cfg = test_config();

    let password_hash = hash_password("StrongPass123!").expect("hash password");
    let (user_id,): (i64,) = sqlx::query_as(
        "INSERT INTO users (username, email, password_hash, role) VALUES ($1, $2, $3, 'reporter') RETURNING id"
    )
    .bind("reporter")
    .bind("reporter@example.com")
    .bind(password_hash)
    .fetch_one(&pool)
    .await
    .expect("insert reporter");

    let app = build_app(AppState { pool: pool.clone(), config: cfg.clone() }, &cfg);
    let (access_token, _) = login_tokens(&app, "reporter", "StrongPass123!").await;

    let req = Request::builder()
        .method("POST")
        .uri("/reports")
        .header("content-type", "application/json")
        .header("authorization", format!("Bearer {access_token}"))
        .body(Body::from(
            json!({
                "division": "dhaka",
                "district": "Dhaka",
                "upazila": "Savar",
                "title": "Authorized report",
                "details": "Authorized report should be accepted and stored as pending.",
                "fb_link": "https://facebook.com/test-post",
                "category": "problem"
            })
            .to_string(),
        ))
        .expect("build authorized report request");

    let res = app.clone().oneshot(req).await.expect("authorized report response");
    assert_eq!(res.status(), StatusCode::CREATED);

    let row: (String, i64,) = sqlx::query_as(
        "SELECT status::text, reporter_id FROM reports ORDER BY id DESC LIMIT 1"
    )
    .fetch_one(&pool)
    .await
    .expect("fetch created report");

    assert_eq!(row.0, "pending");
    assert_eq!(row.1, user_id);
}

#[tokio::test]
async fn concurrent_refresh_allows_only_one_success() {
    let pool = test_pool().await;
    let cfg = test_config();

    let password_hash = hash_password("StrongPass123!").expect("hash password");
    sqlx::query(
        "INSERT INTO users (username, email, password_hash, role) VALUES ($1, $2, $3, 'admin')"
    )
    .bind("raceadmin")
    .bind("raceadmin@example.com")
    .bind(password_hash)
    .execute(&pool)
    .await
    .expect("insert race test user");

    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);
    let (_, refresh_token) = login_tokens(&app, "raceadmin", "StrongPass123!").await;

    let req_a = Request::builder()
        .method("POST")
        .uri("/auth/refresh")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({"refresh_token": refresh_token}).to_string(),
        ))
        .expect("build refresh request A");

    let req_b = Request::builder()
        .method("POST")
        .uri("/auth/refresh")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({"refresh_token": refresh_token}).to_string(),
        ))
        .expect("build refresh request B");

    let fut_a = app.clone().oneshot(req_a);
    let fut_b = app.clone().oneshot(req_b);
    let (res_a, res_b) = tokio::join!(fut_a, fut_b);

    let status_a = res_a.expect("refresh response A").status();
    let status_b = res_b.expect("refresh response B").status();

    let success_count = [status_a, status_b]
        .into_iter()
        .filter(|s| *s == StatusCode::OK)
        .count();
    let unauthorized_count = [status_a, status_b]
        .into_iter()
        .filter(|s| *s == StatusCode::UNAUTHORIZED)
        .count();

    assert_eq!(success_count, 1, "exactly one refresh should succeed");
    assert_eq!(
        unauthorized_count, 1,
        "exactly one refresh should fail as replay"
    );
}

#[tokio::test]
async fn report_submission_respects_max_body_bytes() {
    let pool = test_pool().await;
    let cfg = test_config_with_max_body(512);

    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    let oversized_details = "A".repeat(2_048);
    let req = Request::builder()
        .method("POST")
        .uri("/reports")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({
                "division": "dhaka",
                "district": "Dhaka",
                "upazila": null,
                "title": "Oversized body",
                "details": oversized_details,
                "fb_link": null,
                "category": "problem"
            })
            .to_string(),
        ))
        .expect("build oversized request");

    let res = app.clone().oneshot(req).await.expect("oversized response");
    assert_eq!(res.status(), StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test]
async fn health_response_includes_request_id() {
    let pool = test_pool().await;
    let cfg = test_config();
    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    let req = Request::builder()
        .method("GET")
        .uri("/health")
        .body(Body::empty())
        .expect("build health request");

    let res = app.clone().oneshot(req).await.expect("health response");
    assert_eq!(res.status(), StatusCode::OK);

    let request_id = res
        .headers()
        .get("x-request-id")
        .expect("x-request-id should be present");
    assert!(!request_id.as_bytes().is_empty());
}

#[tokio::test]
async fn request_id_from_client_is_propagated() {
    let pool = test_pool().await;
    let cfg = test_config();
    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    let client_request_id = HeaderValue::from_static("client-request-id-123");

    let req = Request::builder()
        .method("GET")
        .uri("/health")
        .header("x-request-id", client_request_id.clone())
        .body(Body::empty())
        .expect("build health request with client id");

    let res = app.clone().oneshot(req).await.expect("health response");
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        res.headers().get("x-request-id"),
        Some(&client_request_id),
        "response should propagate client-provided x-request-id"
    );
}

#[tokio::test]
async fn cors_allows_configured_origin_preflight() {
    let pool = test_pool().await;
    let cfg = test_config();
    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    let req = Request::builder()
        .method("OPTIONS")
        .uri("/reports")
        .header(header::ORIGIN, "http://localhost:3000")
        .header(header::ACCESS_CONTROL_REQUEST_METHOD, "POST")
        .header(header::ACCESS_CONTROL_REQUEST_HEADERS, "content-type,authorization")
        .body(Body::empty())
        .expect("build CORS preflight request");

    let res = app.clone().oneshot(req).await.expect("preflight response");
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        res.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN),
        Some(&HeaderValue::from_static("http://localhost:3000"))
    );
}

#[tokio::test]
async fn cors_does_not_allow_unconfigured_origin_preflight() {
    let pool = test_pool().await;
    let cfg = test_config();
    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    let req = Request::builder()
        .method("OPTIONS")
        .uri("/reports")
        .header(header::ORIGIN, "https://evil.example")
        .header(header::ACCESS_CONTROL_REQUEST_METHOD, "POST")
        .header(header::ACCESS_CONTROL_REQUEST_HEADERS, "content-type,authorization")
        .body(Body::empty())
        .expect("build CORS preflight request");

    let res = app.clone().oneshot(req).await.expect("preflight response");
    assert_eq!(res.status(), StatusCode::OK);
    assert!(
        res.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN).is_none(),
        "unconfigured origins must not receive CORS allow header"
    );
}

#[tokio::test]
async fn report_submission_with_malformed_jwt_is_unauthorized() {
    let pool = test_pool().await;
    let cfg = test_config();
    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    let req = Request::builder()
        .method("POST")
        .uri("/reports")
        .header("content-type", "application/json")
        .header("authorization", "Bearer not-a-real-jwt")
        .body(Body::from(
            json!({
                "division": "dhaka",
                "district": "Dhaka",
                "upazila": null,
                "title": "Malformed JWT",
                "details": "This should fail because token is malformed and invalid.",
                "fb_link": null,
                "category": "problem"
            })
            .to_string(),
        ))
        .expect("build malformed jwt request");

    let res = app
        .clone()
        .oneshot(req)
        .await
        .expect("malformed jwt response");
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn refresh_with_expired_token_is_unauthorized() {
    let pool = test_pool().await;
    let cfg = test_config();

    let password_hash = hash_password("StrongPass123!").expect("hash password");
    let (user_id,): (i64,) = sqlx::query_as(
        "INSERT INTO users (username, email, password_hash, role) VALUES ($1, $2, $3, 'reporter') RETURNING id"
    )
    .bind("expireduser")
    .bind("expired@example.com")
    .bind(password_hash)
    .fetch_one(&pool)
    .await
    .expect("insert expired user");

    let raw_refresh_token = "expired-refresh-token-value-for-test";
    let refresh_hash = hash_refresh_token(raw_refresh_token);
    sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked_at)
         VALUES ($1, $2, NOW() - INTERVAL '1 hour', NULL)"
    )
    .bind(user_id)
    .bind(refresh_hash)
    .execute(&pool)
    .await
    .expect("insert expired refresh token");

    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    let req = Request::builder()
        .method("POST")
        .uri("/auth/refresh")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({"refresh_token": raw_refresh_token}).to_string(),
        ))
        .expect("build expired refresh request");

    let res = app
        .clone()
        .oneshot(req)
        .await
        .expect("expired refresh response");
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn refresh_with_revoked_token_is_unauthorized() {
    let pool = test_pool().await;
    let cfg = test_config();

    let password_hash = hash_password("StrongPass123!").expect("hash password");
    let (user_id,): (i64,) = sqlx::query_as(
        "INSERT INTO users (username, email, password_hash, role) VALUES ($1, $2, $3, 'reporter') RETURNING id"
    )
    .bind("revokeduser")
    .bind("revoked@example.com")
    .bind(password_hash)
    .fetch_one(&pool)
    .await
    .expect("insert revoked user");

    let raw_refresh_token = "revoked-refresh-token-value-for-test";
    let refresh_hash = hash_refresh_token(raw_refresh_token);
    sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked_at)
         VALUES ($1, $2, NOW() + INTERVAL '1 day', NOW())"
    )
    .bind(user_id)
    .bind(refresh_hash)
    .execute(&pool)
    .await
    .expect("insert revoked refresh token");

    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    let req = Request::builder()
        .method("POST")
        .uri("/auth/refresh")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({"refresh_token": raw_refresh_token}).to_string(),
        ))
        .expect("build revoked refresh request");

    let res = app
        .clone()
        .oneshot(req)
        .await
        .expect("revoked refresh response");
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn login_rate_limit_ignores_failures_outside_window() {
    let pool = test_pool().await;
    let cfg = test_config();

    // Seed stale failures outside the 15-minute throttling window.
    for _ in 0..12 {
        sqlx::query(
            "INSERT INTO audit_logs (event_type, object_type, object_id, payload, created_at)
             VALUES ('auth.login_failed', 'user', 'unknown', jsonb_build_object('identifier', $1, 'reason', 'not_found'), NOW() - INTERVAL '2 hours')"
        )
        .bind("windowtest")
        .execute(&pool)
        .await
        .expect("insert stale login failure");
    }

    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    let req = Request::builder()
        .method("POST")
        .uri("/auth/login")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({"identifier": "windowtest", "password": "wrongpass123"}).to_string(),
        ))
        .expect("build login request");

    let res = app.clone().oneshot(req).await.expect("login response");
    assert_eq!(
        res.status(),
        StatusCode::UNAUTHORIZED,
        "stale failures outside the window must not trigger throttling"
    );
}

#[tokio::test]
async fn login_rate_limit_counts_only_recent_failures() {
    let pool = test_pool().await;
    let cfg = test_config();

    // Seed recent failures inside the throttling window.
    for _ in 0..10 {
        sqlx::query(
            "INSERT INTO audit_logs (event_type, object_type, object_id, payload, created_at)
             VALUES ('auth.login_failed', 'user', 'unknown', jsonb_build_object('identifier', $1, 'reason', 'not_found'), NOW() - INTERVAL '5 minutes')"
        )
        .bind("windowblock")
        .execute(&pool)
        .await
        .expect("insert recent login failure");
    }

    // Add stale entries too; they should not matter.
    for _ in 0..20 {
        sqlx::query(
            "INSERT INTO audit_logs (event_type, object_type, object_id, payload, created_at)
             VALUES ('auth.login_failed', 'user', 'unknown', jsonb_build_object('identifier', $1, 'reason', 'not_found'), NOW() - INTERVAL '3 hours')"
        )
        .bind("windowblock")
        .execute(&pool)
        .await
        .expect("insert stale login failure");
    }

    let app = build_app(AppState { pool, config: cfg.clone() }, &cfg);

    let req = Request::builder()
        .method("POST")
        .uri("/auth/login")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({"identifier": "windowblock", "password": "wrongpass123"}).to_string(),
        ))
        .expect("build login request");

    let res = app.clone().oneshot(req).await.expect("login response");
    assert_eq!(
        res.status(),
        StatusCode::TOO_MANY_REQUESTS,
        "recent failures inside the window must trigger throttling"
    );
}
