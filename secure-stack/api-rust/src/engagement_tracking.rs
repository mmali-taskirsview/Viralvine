// ViralVine Phase 15: Engagement Tracking Service
// Background job service for processing events and updating engagement metrics
// Build with: cargo build --release

use tokio::time::{interval, Duration};
use sqlx::postgres::PgPoolOptions;
use sqlx::{PgPool, Row};
use log::{info, error, warn};
use chrono::{DateTime, Utc, Duration as ChronoDuration};
use uuid::Uuid;
use metrics::{counter, histogram, gauge};

// =============================================================================
// DATABASE CONNECTION
// =============================================================================

async fn create_db_pool() -> Result<PgPool, sqlx::Error> {
    let database_url = std::env::var("DATABASE_URL")
        .unwrap_or_else(|_| "postgresql://postgres:postgres@localhost/viralvine".to_string());

    PgPoolOptions::new()
        .max_connections(20)
        .connect(&database_url)
        .await
}

// =============================================================================
// ENGAGEMENT METRICS CALCULATION
// =============================================================================

/// Calculate engagement score for a user
async fn calculate_engagement_score(db: &PgPool, user_id: Uuid) -> Result<f32, sqlx::Error> {
    let twenty_four_hours_ago = Utc::now() - ChronoDuration::hours(24);

    // Get event counts
    let views_result = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM analytics_events 
         WHERE user_id = $1 AND event_type = 'content_view' 
         AND event_timestamp > $2"
    )
    .bind(user_id)
    .bind(twenty_four_hours_ago)
    .fetch_one(db)
    .await?;

    let comments_result = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM analytics_events 
         WHERE user_id = $1 AND event_type = 'comment_post' 
         AND event_timestamp > $2"
    )
    .bind(user_id)
    .bind(twenty_four_hours_ago)
    .fetch_one(db)
    .await?;

    let likes_result = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM analytics_events 
         WHERE user_id = $1 AND event_type = 'content_like' 
         AND event_timestamp > $2"
    )
    .bind(user_id)
    .bind(twenty_four_hours_ago)
    .fetch_one(db)
    .await?;

    let shares_result = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM analytics_events 
         WHERE user_id = $1 AND event_type = 'content_share' 
         AND event_timestamp > $2"
    )
    .bind(user_id)
    .bind(twenty_four_hours_ago)
    .fetch_one(db)
    .await?;

    // Calculate weighted score (0-100 scale)
    let score = (
        (views_result as f32 * 0.1) +
        (comments_result as f32 * 0.3) +
        (likes_result as f32 * 0.2) +
        (shares_result as f32 * 0.4)
    ) / 10.0;

    Ok(std::cmp::min((score * 10.0) as u32, 100) as f32)
}

/// Calculate virality score (share/view ratio)
async fn calculate_virality_score(db: &PgPool, user_id: Uuid) -> Result<f32, sqlx::Error> {
    let thirty_days_ago = Utc::now() - ChronoDuration::days(30);

    let query = sqlx::query(
        "SELECT 
           SUM(CASE WHEN event_type = 'content_view' THEN 1 ELSE 0 END) as views,
           SUM(CASE WHEN event_type = 'content_share' THEN 1 ELSE 0 END) as shares
         FROM analytics_events 
         WHERE user_id = $1 AND event_timestamp > $2"
    )
    .bind(user_id)
    .bind(thirty_days_ago)
    .fetch_one(db)
    .await?;

    let views: i64 = query.get("views");
    let shares: i64 = query.get("shares");

    if views == 0 {
        return Ok(0.0);
    }

    let virality = (shares as f32 / views as f32) * 100.0;
    Ok(std::cmp::min(virality as u32, 100) as f32)
}

/// Calculate trust score (inverse of moderation actions)
async fn calculate_trust_score(db: &PgPool, user_id: Uuid) -> Result<f32, sqlx::Error> {
    let query = sqlx::query(
        "SELECT 
           COALESCE(SUM(CASE WHEN event_type = 'content_report' THEN 1 ELSE 0 END), 0) as reports,
           COALESCE(SUM(CASE WHEN event_type = 'moderation_action' THEN 1 ELSE 0 END), 0) as actions
         FROM analytics_events 
         WHERE user_id = $1 AND event_timestamp > NOW() - INTERVAL '90 days'"
    )
    .bind(user_id)
    .fetch_one(db)
    .await?;

    let reports: i64 = query.get("reports");
    let actions: i64 = query.get("actions");

    // Trust decreases with reports/actions
    let score = std::cmp::max(100 - ((reports + actions) * 5) as i32, 0) as f32;
    Ok(std::cmp::min(score as u32, 100) as f32)
}

/// Calculate moderation score (content quality)
async fn calculate_moderation_score(db: &PgPool, user_id: Uuid) -> Result<f32, sqlx::Error> {
    let query = sqlx::query(
        "SELECT 
           COUNT(*) as total_posts,
           SUM(CASE WHEN flagged_for_review THEN 1 ELSE 0 END) as flagged,
           AVG(quality_score) as avg_quality
         FROM user_posts 
         WHERE creator_id = $1"
    )
    .bind(user_id)
    .fetch_one(db)
    .await?;

    let total: i64 = query.get("total_posts");
    let flagged: i64 = query.get("flagged");
    let avg_quality: Option<f32> = query.get("avg_quality");

    if total == 0 {
        return Ok(85.0);
    }

    let flag_rate = flagged as f32 / total as f32;
    let quality_component = avg_quality.unwrap_or(75.0);
    let flag_penalty = flag_rate * 25.0;

    let score = quality_component - flag_penalty;
    Ok(std::cmp::max(score as u32, 0) as u32 as f32 / 100.0)
}

// =============================================================================
// ENGAGEMENT METRICS UPDATE JOB
// =============================================================================

async fn update_all_engagement_metrics(db: &PgPool) -> Result<u64, sqlx::Error> {
    info!("Starting engagement metrics update...");

    // Get all users with recent activity
    let users = sqlx::query_scalar::<_, Uuid>(
        "SELECT DISTINCT user_id FROM analytics_events 
         WHERE event_timestamp > NOW() - INTERVAL '24 hours'"
    )
    .fetch_all(db)
    .await?;

    info!("Updating metrics for {} users", users.len());

    let mut updated = 0;
    let mut errors = 0;

    for user_id in users {
        match update_user_engagement_metrics(db, user_id).await {
            Ok(_) => updated += 1,
            Err(e) => {
                error!("Failed to update metrics for {}: {}", user_id, e);
                errors += 1;
            }
        }
    }

    counter!("engagement_updates_total", updated);
    counter!("engagement_update_errors", errors);
    gauge!("users_processed", updated as f64);

    info!("Engagement update complete: {} updated, {} errors", updated, errors);
    Ok(updated)
}

async fn update_user_engagement_metrics(db: &PgPool, user_id: Uuid) -> Result<(), sqlx::Error> {
    let engagement_score = calculate_engagement_score(db, user_id).await?;
    let virality_score = calculate_virality_score(db, user_id).await?;
    let trust_score = calculate_trust_score(db, user_id).await?;
    let moderation_score = calculate_moderation_score(db, user_id).await?;

    // Get 30-day active days
    let active_days: i64 = sqlx::query_scalar(
        "SELECT COUNT(DISTINCT DATE(event_timestamp)) 
         FROM analytics_events 
         WHERE user_id = $1 AND event_timestamp > NOW() - INTERVAL '30 days'"
    )
    .bind(user_id)
    .fetch_one(db)
    .await?;

    // Get total posts, comments, etc.
    let query = sqlx::query(
        "SELECT 
           SUM(CASE WHEN event_type = 'content_view' THEN 1 ELSE 0 END) as total_views,
           SUM(CASE WHEN event_type = 'comment_post' THEN 1 ELSE 0 END) as total_comments,
           SUM(CASE WHEN event_type = 'content_report' THEN 1 ELSE 0 END) as total_reports,
           SUM(CASE WHEN event_type = 'content_like' THEN 1 ELSE 0 END) as total_likes
         FROM analytics_events 
         WHERE user_id = $1"
    )
    .bind(user_id)
    .fetch_one(db)
    .await?;

    let total_posts: i64 = query.try_get("total_views").unwrap_or(0);
    let total_comments: i64 = query.try_get("total_comments").unwrap_or(0);
    let total_reports: i64 = query.try_get("total_reports").unwrap_or(0);
    let total_likes: i64 = query.try_get("total_likes").unwrap_or(0);

    // Update or insert metrics
    sqlx::query(
        "INSERT INTO engagement_metrics 
         (user_id, engagement_score, virality_score, trust_score, moderation_score,
          total_posts, total_comments, total_reports, total_views, total_likes_received,
          active_days_30, updated_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           engagement_score = $2,
           virality_score = $3,
           trust_score = $4,
           moderation_score = $5,
           total_posts = $6,
           total_comments = $7,
           total_reports = $8,
           total_views = $9,
           total_likes_received = $10,
           active_days_30 = $11,
           updated_at = NOW()"
    )
    .bind(user_id)
    .bind(engagement_score)
    .bind(virality_score)
    .bind(trust_score)
    .bind(moderation_score)
    .bind(total_posts)
    .bind(total_comments)
    .bind(total_reports)
    .bind(total_posts)
    .bind(total_likes)
    .bind(active_days_30 as i32)
    .execute(db)
    .await?;

    Ok(())
}

// =============================================================================
// CONTENT PERFORMANCE UPDATE JOB
// =============================================================================

async fn update_content_performance(db: &PgPool) -> Result<u64, sqlx::Error> {
    info!("Starting content performance update...");

    let content_ids = sqlx::query_scalar::<_, Uuid>(
        "SELECT DISTINCT content_id FROM analytics_events 
         WHERE event_timestamp > NOW() - INTERVAL '7 days' AND content_id IS NOT NULL"
    )
    .fetch_all(db)
    .await?;

    let mut updated = 0;

    for content_id in content_ids {
        match update_single_content(db, content_id).await {
            Ok(_) => updated += 1,
            Err(e) => error!("Failed to update content {}: {}", content_id, e),
        }
    }

    counter!("content_updates_total", updated);
    info!("Content performance update complete: {} updated", updated);
    Ok(updated)
}

async fn update_single_content(db: &PgPool, content_id: Uuid) -> Result<(), sqlx::Error> {
    let query = sqlx::query(
        "SELECT 
           SUM(CASE WHEN event_type = 'content_view' THEN 1 ELSE 0 END) as views,
           SUM(CASE WHEN event_type = 'content_like' THEN 1 ELSE 0 END) as likes,
           SUM(CASE WHEN event_type = 'comment_post' THEN 1 ELSE 0 END) as comments,
           SUM(CASE WHEN event_type = 'content_share' THEN 1 ELSE 0 END) as shares,
           SUM(CASE WHEN event_type = 'content_report' THEN 1 ELSE 0 END) as reports,
           COUNT(DISTINCT user_id) as unique_viewers
         FROM analytics_events 
         WHERE content_id = $1"
    )
    .bind(content_id)
    .fetch_one(db)
    .await?;

    let views: i64 = query.get("views");
    let likes: i64 = query.get("likes");
    let comments: i64 = query.get("comments");
    let shares: i64 = query.get("shares");
    let reports: i64 = query.get("reports");
    let unique_viewers: i64 = query.get("unique_viewers");

    let virality = if views > 0 {
        ((shares as f64 + comments as f64) / views as f64)
    } else {
        0.0
    };

    // Determine trend status
    let trend_status = if virality > 0.1 {
        "viral"
    } else if virality > 0.05 {
        "trending"
    } else if views > 100 {
        "stable"
    } else {
        "new"
    };

    sqlx::query(
        "INSERT INTO content_performance 
         (content_id, total_views, unique_viewers, total_likes, total_comments, 
          total_shares, total_reports, virality_coefficient, trend_status, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
         ON CONFLICT (content_id) DO UPDATE SET
           total_views = $2,
           unique_viewers = $3,
           total_likes = $4,
           total_comments = $5,
           total_shares = $6,
           total_reports = $7,
           virality_coefficient = $8,
           trend_status = $9,
           updated_at = NOW()"
    )
    .bind(content_id)
    .bind(views as i32)
    .bind(unique_viewers as i32)
    .bind(likes as i32)
    .bind(comments as i32)
    .bind(shares as i32)
    .bind(reports as i32)
    .bind(virality)
    .bind(trend_status)
    .execute(db)
    .await?;

    Ok(())
}

// =============================================================================
// TRENDING TOPICS UPDATE JOB
// =============================================================================

async fn update_trending_topics(db: &PgPool) -> Result<u64, sqlx::Error> {
    info!("Starting trending topics update...");

    // Extract hashtags from recent content
    let today = Utc::now().date_naive();

    let query = sqlx::query(
        "SELECT topic_name, COUNT(*) as mention_count, COUNT(DISTINCT user_id) as creators
         FROM (
           SELECT jsonb_array_elements(properties->>'hashtags') as topic_name, user_id
           FROM analytics_events 
           WHERE event_date = $1 AND event_type IN ('content_view', 'comment_post')
         ) t
         GROUP BY topic_name
         ORDER BY mention_count DESC
         LIMIT 100"
    )
    .bind(today)
    .fetch_all(db)
    .await?;

    let mut updated = 0;

    for (rank, row) in query.iter().enumerate() {
        let topic_name: String = row.get(0);
        let mention_count: i64 = row.get(1);
        let unique_creators: i64 = row.get(2);

        // Calculate growth rate (mentions per hour)
        let growth_rate = mention_count as f32 / 24.0;

        // Calculate momentum (0-100)
        let momentum = std::cmp::min(((growth_rate * 10.0) as u32), 100) as f32;

        sqlx::query(
            "INSERT INTO trending_topics 
             (topic_name, mention_count, unique_creators, trend_position, growth_rate, 
              momentum_score, date, hour, month, year, discovered_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, EXTRACT(HOUR FROM NOW())::INT, 
                     EXTRACT(MONTH FROM NOW())::INT, EXTRACT(YEAR FROM NOW())::INT, NOW())"
        )
        .bind(&topic_name)
        .bind(mention_count as i32)
        .bind(unique_creators as i32)
        .bind((rank + 1) as i32)
        .bind(growth_rate)
        .bind(momentum)
        .bind(today)
        .execute(db)
        .await?;

        updated += 1;
    }

    counter!("trending_topics_updated", updated);
    info!("Trending topics update complete: {} topics", updated);
    Ok(updated as u64)
}

// =============================================================================
// BACKGROUND JOB SCHEDULER
// =============================================================================

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    env_logger::init_from_env(env_logger::Env::new().default_filter_or("info"));

    info!("Starting Engagement Tracking Service...");

    let db = create_db_pool().await?;

    // Health check
    sqlx::query("SELECT 1").execute(&db).await?;
    info!("Database connected successfully");

    // Spawn background tasks
    let db_engagement = db.clone();
    tokio::spawn(async move {
        let mut interval = interval(Duration::from_secs(60)); // Every minute
        loop {
            interval.tick().await;
            if let Err(e) = update_all_engagement_metrics(&db_engagement).await {
                error!("Engagement update failed: {}", e);
            }
        }
    });

    let db_content = db.clone();
    tokio::spawn(async move {
        let mut interval = interval(Duration::from_secs(300)); // Every 5 minutes
        loop {
            interval.tick().await;
            if let Err(e) = update_content_performance(&db_content).await {
                error!("Content update failed: {}", e);
            }
        }
    });

    let db_trending = db.clone();
    tokio::spawn(async move {
        let mut interval = interval(Duration::from_secs(3600)); // Every hour
        loop {
            interval.tick().await;
            if let Err(e) = update_trending_topics(&db_trending).await {
                error!("Trending update failed: {}", e);
            }
        }
    });

    info!("Engagement Tracking Service started - all background jobs running");

    // Keep service alive
    loop {
        tokio::time::sleep(Duration::from_secs(3600)).await;
    }
}
