use sqlx::postgres::PgPoolOptions;
use viralvine_api::token_maintenance::{
    cleanup_refresh_tokens, count_cleanup_candidates, write_maintenance_audit,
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

#[tokio::test]
async fn cleanup_removes_expired_and_old_revoked_tokens_only() {
    let pool = test_pool().await;

    let (user_id,): (i64,) = sqlx::query_as(
        "INSERT INTO users (username, email, password_hash, role)
         VALUES ('cleanupuser', 'cleanup@example.com', 'not-used-in-test', 'reporter')
         RETURNING id"
    )
    .fetch_one(&pool)
    .await
    .expect("insert user");

    // Expired token should be removed.
    sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked_at)
         VALUES ($1, 'expired-token', NOW() - INTERVAL '1 day', NULL)"
    )
    .bind(user_id)
    .execute(&pool)
    .await
    .expect("insert expired token");

    // Old revoked token should be removed with 30-day retention.
    sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked_at)
         VALUES ($1, 'old-revoked-token', NOW() + INTERVAL '10 days', NOW() - INTERVAL '45 days')"
    )
    .bind(user_id)
    .execute(&pool)
    .await
    .expect("insert old revoked token");

    // Recently revoked token should remain.
    sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked_at)
         VALUES ($1, 'recent-revoked-token', NOW() + INTERVAL '10 days', NOW() - INTERVAL '5 days')"
    )
    .bind(user_id)
    .execute(&pool)
    .await
    .expect("insert recent revoked token");

    // Active token should remain.
    sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked_at)
         VALUES ($1, 'active-token', NOW() + INTERVAL '10 days', NULL)"
    )
    .bind(user_id)
    .execute(&pool)
    .await
    .expect("insert active token");

    let deleted = cleanup_refresh_tokens(&pool, 30)
        .await
        .expect("cleanup should succeed");
    assert_eq!(deleted, 2);

    let remaining: Vec<String> = sqlx::query_scalar(
        "SELECT token_hash FROM refresh_tokens ORDER BY token_hash ASC"
    )
    .fetch_all(&pool)
    .await
    .expect("select remaining tokens");

    assert_eq!(remaining, vec!["active-token".to_string(), "recent-revoked-token".to_string()]);
}

#[tokio::test]
async fn cleanup_rejects_invalid_retention_days() {
    let pool = test_pool().await;

    let err = cleanup_refresh_tokens(&pool, 0)
        .await
        .expect_err("retention days of zero must fail");

    assert!(
        err.to_string().contains("greater than zero"),
        "error should explain invalid retention"
    );
}

#[tokio::test]
async fn count_cleanup_candidates_matches_expected_rows() {
    let pool = test_pool().await;

    let (user_id,): (i64,) = sqlx::query_as(
        "INSERT INTO users (username, email, password_hash, role)
         VALUES ('countuser', 'count@example.com', 'not-used-in-test', 'reporter')
         RETURNING id"
    )
    .fetch_one(&pool)
    .await
    .expect("insert user");

    sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked_at)
         VALUES ($1, 'count-expired', NOW() - INTERVAL '1 day', NULL)"
    )
    .bind(user_id)
    .execute(&pool)
    .await
    .expect("insert expired token");

    sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked_at)
         VALUES ($1, 'count-old-revoked', NOW() + INTERVAL '10 days', NOW() - INTERVAL '60 days')"
    )
    .bind(user_id)
    .execute(&pool)
    .await
    .expect("insert old revoked token");

    sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked_at)
         VALUES ($1, 'count-active', NOW() + INTERVAL '10 days', NULL)"
    )
    .bind(user_id)
    .execute(&pool)
    .await
    .expect("insert active token");

    let candidates = count_cleanup_candidates(&pool, 30)
        .await
        .expect("count cleanup candidates");

    assert_eq!(candidates, 2);
}

#[tokio::test]
async fn maintenance_audit_event_is_recorded() {
    let pool = test_pool().await;

    write_maintenance_audit(
        &pool,
        "maintenance.refresh_token_cleanup_dry_run",
        serde_json::json!({
            "mode": "dry-run",
            "retention_days": 30,
            "candidates": 5,
            "deleted": 0,
        }),
    )
    .await
    .expect("write maintenance audit event");

    let (count,): (i64,) = sqlx::query_as(
        "SELECT COUNT(*)::BIGINT
         FROM audit_logs
         WHERE event_type = 'maintenance.refresh_token_cleanup_dry_run'
           AND object_type = 'maintenance'
           AND object_id = 'refresh_tokens'"
    )
    .fetch_one(&pool)
    .await
    .expect("count maintenance audit events");

    assert_eq!(count, 1);
}
