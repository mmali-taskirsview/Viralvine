use sqlx::PgPool;
use serde_json::Value;

pub async fn count_cleanup_candidates(
    pool: &PgPool,
    revoked_retention_days: i64,
) -> anyhow::Result<i64> {
    if revoked_retention_days <= 0 {
        return Err(anyhow::anyhow!(
            "revoked_retention_days must be greater than zero"
        ));
    }

    let (count,): (i64,) = sqlx::query_as(
        "SELECT COUNT(*)::BIGINT
         FROM refresh_tokens
         WHERE expires_at < NOW()
            OR (revoked_at IS NOT NULL AND revoked_at < NOW() - make_interval(days => $1))"
    )
    .bind(revoked_retention_days)
    .fetch_one(pool)
    .await?;

    Ok(count)
}

pub async fn cleanup_refresh_tokens(pool: &PgPool, revoked_retention_days: i64) -> anyhow::Result<u64> {
    if revoked_retention_days <= 0 {
        return Err(anyhow::anyhow!(
            "revoked_retention_days must be greater than zero"
        ));
    }

    let result = sqlx::query(
        "DELETE FROM refresh_tokens
         WHERE expires_at < NOW()
            OR (revoked_at IS NOT NULL AND revoked_at < NOW() - make_interval(days => $1))"
    )
    .bind(revoked_retention_days)
    .execute(pool)
    .await?;

    Ok(result.rows_affected())
}

pub async fn write_maintenance_audit(
    pool: &PgPool,
    event_type: &str,
    payload: Value,
) -> anyhow::Result<()> {
    sqlx::query(
        "INSERT INTO audit_logs (actor_user_id, event_type, object_type, object_id, payload)
         VALUES (NULL, $1, 'maintenance', 'refresh_tokens', $2)"
    )
    .bind(event_type)
    .bind(payload)
    .execute(pool)
    .await?;

    Ok(())
}
