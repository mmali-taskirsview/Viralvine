use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::json;
use validator::Validate;

use crate::{
    auth::{verify_access_token, Claims},
    ingestion::run_facebook_ingestion,
    models::{
        ApiResponse, BulletinRow, BulletinStatsResponse, CreateFacebookSourceRequest,
        FacebookSourceRow, IngestionRunResponse, ModerateBulletinRequest,
        TriggerIngestionRequest,
    },
    state::AppState,
};

fn unauthorized_response(message: &str) -> (StatusCode, Json<ApiResponse<()>>) {
    (
        StatusCode::UNAUTHORIZED,
        Json(ApiResponse::<()> {
            success: false,
            data: None,
            message: Some(message.to_string()),
        }),
    )
}

fn extract_claims(headers: &HeaderMap, state: &AppState) -> Result<Claims, (StatusCode, Json<ApiResponse<()>>)> {
    let auth_header = headers
        .get("Authorization")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    let token = auth_header.strip_prefix("Bearer ").unwrap_or("");

    verify_access_token(token, &state.config.jwt_secret)
        .map_err(|_| unauthorized_response("Unauthorized"))
}

fn ensure_admin(claims: &Claims) -> Result<(), (StatusCode, Json<ApiResponse<()>>)> {
    if claims.role == "admin" {
        Ok(())
    } else {
        Err((
            StatusCode::FORBIDDEN,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Admin role required".to_string()),
            }),
        ))
    }
}

fn ensure_admin_or_moderator(
    claims: &Claims,
) -> Result<(), (StatusCode, Json<ApiResponse<()>>)> {
    if claims.role == "admin" || claims.role == "moderator" {
        Ok(())
    } else {
        Err((
            StatusCode::FORBIDDEN,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Admin or moderator role required".to_string()),
            }),
        ))
    }
}

pub async fn list_facebook_sources(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let claims = match extract_claims(&headers, &state) {
        Ok(claims) => claims,
        Err(err) => return err,
    };

    if let Err(err) = ensure_admin(&claims) {
        return err;
    }

    let rows = sqlx::query_as::<
        _,
        (
            i64,
            String,
            String,
            String,
            String,
            Option<String>,
            Option<String>,
            i32,
            bool,
            bool,
            chrono::DateTime<chrono::Utc>,
        ),
    >(
        "SELECT id, page_id, page_name, division, district, upazila, default_category::text,
                trust_score, auto_publish_low_risk, is_active, created_at
         FROM facebook_sources
         ORDER BY id DESC",
    )
    .fetch_all(&state.pool)
    .await;

    match rows {
        Ok(items) => {
            let mapped: Vec<FacebookSourceRow> = items
                .into_iter()
                .map(|r| FacebookSourceRow {
                    id: r.0,
                    page_id: r.1,
                    page_name: r.2,
                    division: r.3,
                    district: r.4,
                    upazila: r.5,
                    default_category: r.6,
                    trust_score: r.7,
                    auto_publish_low_risk: r.8,
                    is_active: r.9,
                    created_at: r.10,
                })
                .collect();

            (
                StatusCode::OK,
                Json(ApiResponse {
                    success: true,
                    data: Some(mapped),
                    message: None,
                }),
            )
        }
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Database error".to_string()),
            }),
        ),
    }
}

pub async fn create_facebook_source(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateFacebookSourceRequest>,
) -> impl IntoResponse {
    let claims = match extract_claims(&headers, &state) {
        Ok(claims) => claims,
        Err(err) => return err,
    };

    if let Err(err) = ensure_admin(&claims) {
        return err;
    }

    if let Err(err) = req.validate() {
        return (
            StatusCode::BAD_REQUEST,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some(format!("Validation error: {err}")),
            }),
        );
    }

    let trust_score = req.trust_score.unwrap_or(60).clamp(0, 100);
    if let Some(category) = req.default_category.as_deref() {
        if category != "problem" && category != "positive" {
            return (
                StatusCode::BAD_REQUEST,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("default_category must be problem or positive".to_string()),
                }),
            );
        }
    }

    let row = sqlx::query_as::<
        _,
        (
            i64,
            String,
            String,
            String,
            String,
            Option<String>,
            Option<String>,
            i32,
            bool,
            bool,
            chrono::DateTime<chrono::Utc>,
        ),
    >(
        "INSERT INTO facebook_sources (
            page_id, page_name, division, district, upazila,
            default_category, trust_score, auto_publish_low_risk, is_active
        )
        VALUES ($1, $2, $3, $4, $5, $6::report_category, $7, $8, $9)
        ON CONFLICT (page_id)
        DO UPDATE SET
            page_name = EXCLUDED.page_name,
            division = EXCLUDED.division,
            district = EXCLUDED.district,
            upazila = EXCLUDED.upazila,
            default_category = EXCLUDED.default_category,
            trust_score = EXCLUDED.trust_score,
            auto_publish_low_risk = EXCLUDED.auto_publish_low_risk,
            is_active = EXCLUDED.is_active
        RETURNING id, page_id, page_name, division, district, upazila, default_category::text,
                  trust_score, auto_publish_low_risk, is_active, created_at",
    )
    .bind(req.page_id)
    .bind(req.page_name)
    .bind(req.division)
    .bind(req.district)
    .bind(req.upazila)
    .bind(req.default_category)
    .bind(trust_score)
    .bind(req.auto_publish_low_risk.unwrap_or(false))
    .bind(req.is_active.unwrap_or(true))
    .fetch_one(&state.pool)
    .await;

    match row {
        Ok(r) => (
            StatusCode::CREATED,
            Json(ApiResponse {
                success: true,
                data: Some(FacebookSourceRow {
                    id: r.0,
                    page_id: r.1,
                    page_name: r.2,
                    division: r.3,
                    district: r.4,
                    upazila: r.5,
                    default_category: r.6,
                    trust_score: r.7,
                    auto_publish_low_risk: r.8,
                    is_active: r.9,
                    created_at: r.10,
                }),
                message: Some("Source saved".to_string()),
            }),
        ),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Could not save source".to_string()),
            }),
        ),
    }
}

pub async fn trigger_facebook_ingestion(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<TriggerIngestionRequest>,
) -> impl IntoResponse {
    let claims = match extract_claims(&headers, &state) {
        Ok(claims) => claims,
        Err(err) => return err,
    };

    if let Err(err) = ensure_admin(&claims) {
        return err;
    }

    let dry_run = req.dry_run.unwrap_or(false);
    let run = run_facebook_ingestion(&state, req.limit_per_source, dry_run).await;

    match run {
        Ok(summary) => (
            StatusCode::OK,
            Json(ApiResponse {
                success: true,
                data: Some(IngestionRunResponse {
                    scanned_sources: summary.scanned_sources,
                    fetched_posts: summary.fetched_posts,
                    inserted_bulletins: summary.inserted_bulletins,
                    skipped_duplicates: summary.skipped_duplicates,
                    errors: summary.errors,
                    dry_run,
                }),
                message: Some("Ingestion run completed".to_string()),
            }),
        ),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some(format!("Ingestion failed: {err}")),
            }),
        ),
    }
}

#[derive(Debug, Deserialize)]
pub struct BulletinFilter {
    pub division: Option<String>,
    pub district: Option<String>,
    pub category: Option<String>,
    pub limit: Option<i64>,
}

pub async fn list_bulletins(
    State(state): State<AppState>,
    Query(filter): Query<BulletinFilter>,
) -> Box<dyn IntoResponse> {
    let limit = filter.limit.unwrap_or(30).clamp(1, 100);

    let rows = sqlx::query_as::<
        _,
        (
            i64,
            String,
            String,
            String,
            String,
            String,  // district is NOT NULL in schema
            Option<String>,  // upazila can be NULL
            String,  // title is NOT NULL
            String,  // details is NOT NULL
            Option<String>,  // source_url can be NULL
            String,  // category::text
            String,  // status::text
            i32,  // risk_score
            chrono::DateTime<chrono::Utc>,  // submitted_at
            Option<chrono::DateTime<chrono::Utc>>,  // published_at
        ),
    >(
        "SELECT id, source_type, source_ref, external_post_id,
                division, district, upazila,
                title, details, source_url,
                category::text, status::text, risk_score, submitted_at, published_at
         FROM bulletins
         WHERE status = 'published'
           AND ($1::text IS NULL OR division = $1)
           AND ($2::text IS NULL OR district = $2)
           AND ($3::text IS NULL OR category::text = $3)
         ORDER BY published_at DESC NULLS LAST, submitted_at DESC
         LIMIT $4",
    )
    .bind(filter.division)
    .bind(filter.district)
    .bind(filter.category)
    .bind(limit)
    .fetch_all(&state.pool)
    .await;

    match rows {
        Ok(items) => {
            let mapped: Vec<BulletinRow> = items
                .into_iter()
                .map(|r| BulletinRow {
                    id: r.0,
                    source_type: r.1,
                    source_ref: r.2,
                    external_post_id: r.3,
                    division: r.4,
                    district: r.5,
                    upazila: r.6,
                    title: r.7,
                    details: r.8,
                    source_url: r.9,
                    category: r.10,
                    status: r.11,
                    risk_score: r.12,
                    submitted_at: r.13,
                    published_at: r.14,
                })
                .collect();

            (
                StatusCode::OK,
                Json(ApiResponse {
                    success: true,
                    data: Some(mapped),
                    message: None,
                }),
            )
        }
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Database error".to_string()),
            }),
        ),
    }
}

#[derive(Debug, Deserialize)]
pub struct PendingBulletinFilter {
    pub division: Option<String>,
    pub district: Option<String>,
    pub category: Option<String>,
    pub limit: Option<i64>,
}

pub async fn list_pending_bulletins(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(filter): Query<PendingBulletinFilter>,
) -> impl IntoResponse {
    let claims = match extract_claims(&headers, &state) {
        Ok(claims) => claims,
        Err(err) => return err,
    };

    if let Err(err) = ensure_admin_or_moderator(&claims) {
        return err;
    }

    let limit = filter.limit.unwrap_or(50).clamp(1, 200);

    let rows = sqlx::query_as::<
        _,
        (
            i64,
            String,
            String,
            String,
            String,
            String,  // district is NOT NULL in schema
            Option<String>,  // upazila can be NULL
            String,  // title is NOT NULL
            String,  // details is NOT NULL
            Option<String>,  // source_url can be NULL
            String,  // category::text
            String,  // status::text
            i32,  // risk_score
            chrono::DateTime<chrono::Utc>,  // submitted_at
            Option<chrono::DateTime<chrono::Utc>>,  // published_at
        ),
    >(
        "SELECT id, source_type, source_ref, external_post_id,
                division, district, upazila,
                title, details, source_url,
                category::text, status::text, risk_score, submitted_at, published_at
         FROM bulletins
         WHERE status = 'pending'
           AND ($1::text IS NULL OR division = $1)
           AND ($2::text IS NULL OR district = $2)
           AND ($3::text IS NULL OR category::text = $3)
         ORDER BY risk_score DESC, submitted_at DESC
         LIMIT $4",
    )
    .bind(filter.division)
    .bind(filter.district)
    .bind(filter.category)
    .bind(limit)
    .fetch_all(&state.pool)
    .await;

    match rows {
        Ok(items) => {
            let mapped: Vec<BulletinRow> = items
                .into_iter()
                .map(|r| BulletinRow {
                    id: r.0,
                    source_type: r.1,
                    source_ref: r.2,
                    external_post_id: r.3,
                    division: r.4,
                    district: r.5,
                    upazila: r.6,
                    title: r.7,
                    details: r.8,
                    source_url: r.9,
                    category: r.10,
                    status: r.11,
                    risk_score: r.12,
                    submitted_at: r.13,
                    published_at: r.14,
                })
                .collect();

            (
                StatusCode::OK,
                Json(ApiResponse {
                    success: true,
                    data: Some(mapped),
                    message: None,
                }),
            )
        }
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Database error".to_string()),
            }),
        ),
    }
}

pub async fn moderate_bulletin(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(req): Json<ModerateBulletinRequest>,
) -> impl IntoResponse {
    let claims = match extract_claims(&headers, &state) {
        Ok(claims) => claims,
        Err(err) => return err,
    };

    if let Err(err) = ensure_admin_or_moderator(&claims) {
        return err;
    }

    if let Err(err) = req.validate() {
        return (
            StatusCode::BAD_REQUEST,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some(format!("Validation error: {err}")),
            }),
        );
    }

    let target_status = match req.action.as_str() {
        "publish" => "published",
        "reject" => "rejected",
        _ => {
            return (
                StatusCode::BAD_REQUEST,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("action must be publish or reject".to_string()),
                }),
            )
        }
    };

    let published_at = if target_status == "published" {
        Some(chrono::Utc::now())
    } else {
        None
    };

    let updated = sqlx::query_as::<
        _,
        (
            i64,
            String,
            String,
            String,
            String,
            String,  // district is NOT NULL
            Option<String>,  // upazila can be NULL
            String,  // title is NOT NULL
            String,  // details is NOT NULL
            Option<String>,  // source_url can be NULL
            String,  // category::text
            String,  // status::text
            i32,  // risk_score
            chrono::DateTime<chrono::Utc>,  // submitted_at
            Option<chrono::DateTime<chrono::Utc>>,  // published_at
        ),
    >(
        "UPDATE bulletins
         SET status = $1::bulletin_status,
             published_at = $2
         WHERE id = $3
           AND status = 'pending'
         RETURNING id, source_type, source_ref, external_post_id,
                   division, district, upazila,
                   title, details, source_url,
                   category::text, status::text, risk_score, submitted_at, published_at",
    )
    .bind(target_status)
    .bind(published_at)
    .bind(id)
    .fetch_optional(&state.pool)
    .await;

    let Some(row) = (match updated {
        Ok(row) => row,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("Database error".to_string()),
                }),
            )
        }
    }) else {
        return (
            StatusCode::NOT_FOUND,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Pending bulletin not found".to_string()),
            }),
        );
    };

    let _ = sqlx::query(
        "INSERT INTO audit_logs (actor_user_id, event_type, object_type, object_id, payload)
         VALUES ($1, 'bulletin.moderate', 'bulletin', $2, $3)",
    )
    .bind(claims.sub)
    .bind(id.to_string())
    .bind(json!({
        "action": req.action,
        "reason": req.reason,
        "result_status": target_status,
    }))
    .execute(&state.pool)
    .await;

    (
        StatusCode::OK,
        Json(ApiResponse {
            success: true,
            data: Some(BulletinRow {
                id: row.0,
                source_type: row.1,
                source_ref: row.2,
                external_post_id: row.3,
                division: row.4,
                district: row.5,
                upazila: row.6,
                title: row.7,
                details: row.8,
                source_url: row.9,
                category: row.10,
                status: row.11,
                risk_score: row.12,
                submitted_at: row.13,
                published_at: row.14,
            }),
            message: Some("Bulletin moderation applied".to_string()),
        }),
    )
}

pub async fn get_bulletin_stats(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let claims = match extract_claims(&headers, &state) {
        Ok(claims) => claims,
        Err(err) => return err,
    };

    if let Err(err) = ensure_admin_or_moderator(&claims) {
        return err;
    }

    let stats = sqlx::query_as::<_, (i64, i64, i64, i64)>(
        "SELECT
            COUNT(*) FILTER (WHERE status = 'pending')::BIGINT AS pending_total,
            COUNT(*) FILTER (WHERE status = 'pending' AND risk_score >= 60)::BIGINT AS pending_high_risk,
            COUNT(*) FILTER (WHERE status = 'published' AND published_at >= NOW() - INTERVAL '24 hours')::BIGINT AS published_last_24h,
            COUNT(*) FILTER (WHERE status = 'rejected' AND submitted_at >= NOW() - INTERVAL '24 hours')::BIGINT AS rejected_last_24h
         FROM bulletins",
    )
    .fetch_one(&state.pool)
    .await;

    match stats {
        Ok((pending_total, pending_high_risk, published_last_24h, rejected_last_24h)) => (
            StatusCode::OK,
            Json(ApiResponse {
                success: true,
                data: Some(BulletinStatsResponse {
                    pending_total,
                    pending_high_risk,
                    published_last_24h,
                    rejected_last_24h,
                }),
                message: None,
            }),
        ),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Database error".to_string()),
            }),
        ),
    }
}