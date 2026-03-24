use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use validator::Validate;

#[derive(Debug, Serialize, Deserialize)]
pub struct ApiResponse<T> {
    pub success: bool,
    pub data: Option<T>,
    pub message: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct HealthResponse {
    pub status: String,
    pub service: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct RegisterRequest {
    #[validate(length(min = 3, max = 50))]
    pub username: String,
    #[validate(email)]
    pub email: String,
    #[validate(length(min = 8, max = 128))]
    pub password: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct LoginRequest {
    #[validate(length(min = 3, max = 120))]
    pub identifier: String,
    #[validate(length(min = 8, max = 128))]
    pub password: String,
}

#[derive(Debug, Serialize)]
pub struct AuthResponse {
    pub access_token: String,
    pub refresh_token: String,
    pub token_type: String,
    pub expires_in_seconds: i64,
    pub refresh_token_expires_in_seconds: i64,
}

#[derive(Debug, Deserialize, Validate)]
pub struct RefreshTokenRequest {
    #[validate(length(min = 20, max = 512))]
    pub refresh_token: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct LogoutRequest {
    #[validate(length(min = 20, max = 512))]
    pub refresh_token: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct CreateReportRequest {
    #[validate(length(min = 2, max = 20))]
    pub division: String,
    #[validate(length(min = 2, max = 100))]
    pub district: String,
    #[validate(length(max = 100))]
    pub upazila: Option<String>,
    #[validate(length(min = 5, max = 255))]
    pub title: String,
    #[validate(length(min = 20, max = 5000))]
    pub details: String,
    #[validate(url)]
    pub fb_link: Option<String>,
    pub category: String,
}

#[derive(Debug, Serialize)]
pub struct ReportRow {
    pub id: i64,
    pub division: String,
    pub district: String,
    pub upazila: Option<String>,
    pub title: String,
    pub details: String,
    pub category: String,
    pub status: String,
    pub submitted_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct CreateFacebookSourceRequest {
    #[validate(length(min = 3, max = 120))]
    pub page_id: String,
    #[validate(length(min = 2, max = 120))]
    pub page_name: String,
    #[validate(length(min = 2, max = 20))]
    pub division: String,
    #[validate(length(min = 2, max = 100))]
    pub district: String,
    #[validate(length(max = 100))]
    pub upazila: Option<String>,
    #[validate(length(max = 16))]
    pub default_category: Option<String>,
    pub trust_score: Option<i32>,
    pub auto_publish_low_risk: Option<bool>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Serialize)]
pub struct FacebookSourceRow {
    pub id: i64,
    pub page_id: String,
    pub page_name: String,
    pub division: String,
    pub district: String,
    pub upazila: Option<String>,
    pub default_category: Option<String>,
    pub trust_score: i32,
    pub auto_publish_low_risk: bool,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct TriggerIngestionRequest {
    pub dry_run: Option<bool>,
    pub limit_per_source: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct IngestionRunResponse {
    pub scanned_sources: i64,
    pub fetched_posts: i64,
    pub inserted_bulletins: i64,
    pub skipped_duplicates: i64,
    pub errors: Vec<String>,
    pub dry_run: bool,
}

#[derive(Debug, Serialize)]
pub struct BulletinRow {
    pub id: i64,
    pub source_type: String,
    pub source_ref: String,
    pub external_post_id: String,
    pub division: String,
    pub district: String,
    pub upazila: Option<String>,
    pub title: String,
    pub details: String,
    pub source_url: Option<String>,
    pub category: String,
    pub status: String,
    pub risk_score: i32,
    pub submitted_at: DateTime<Utc>,
    pub published_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct ModerateBulletinRequest {
    #[validate(length(min = 6, max = 16))]
    pub action: String,
    #[validate(length(max = 500))]
    pub reason: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct BulletinStatsResponse {
    pub pending_total: i64,
    pub pending_high_risk: i64,
    pub published_last_24h: i64,
    pub rejected_last_24h: i64,
}

// ============================================
// AD MANAGEMENT MODELS
// ============================================

#[derive(Debug, Serialize, Deserialize)]
pub struct AdPlacement {
    pub id: String,
    pub format: String,
    pub status: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AdNetwork {
    pub id: String,
    pub name: String,
    pub priority: i32,
}

#[derive(Debug, Serialize)]
pub struct AdConfigResponse {
    pub mediation: String,
    pub providers: Vec<AdNetwork>,
    pub placements: Vec<AdPlacement>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct RecordAdEventRequest {
    #[validate(length(min = 3, max = 50))]
    pub placement_id: String,
    #[validate(length(min = 2, max = 20))]
    pub event: String,
    #[validate(range(min = 0.0))]
    pub revenue: Option<f64>,
    #[validate(length(min = 3, max = 50))]
    pub network: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AdEventRow {
    pub id: i64,
    pub placement_id: String,
    pub event: String,
    pub revenue: Option<f64>,
    pub network: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
pub struct AdPerformanceMetrics {
    pub impressions: i64,
    pub clicks: i64,
    pub rewards: i64,
    pub revenue: f64,
    pub ctr: f64,
    pub ecpm: f64,
}

#[derive(Debug, Serialize)]
pub struct PlacementStats {
    pub placement_id: String,
    pub impressions: i64,
    pub clicks: i64,
    pub rewards: i64,
    pub revenue: f64,
    pub ctr: f64,
    pub ecpm: f64,
}

#[derive(Debug, Serialize)]
pub struct NetworkStats {
    pub network: String,
    pub impressions: i64,
    pub clicks: i64,
    pub rewards: i64,
    pub revenue: f64,
    pub ctr: f64,
    pub ecpm: f64,
}

#[derive(Debug, Serialize)]
pub struct AttributionMatrixRow {
    pub placement_id: String,
    pub network: String,
    pub impressions: i64,
    pub clicks: i64,
    pub rewards: i64,
    pub revenue: f64,
    pub ecpm: f64,
}

#[derive(Debug, Deserialize)]
pub struct DashboardParams {
    pub days: Option<i32>,
    pub limit: Option<i32>,
    pub offset: Option<i32>,
}

#[derive(Debug, Serialize)]
pub struct DashboardOverview {
    pub timeframe_days: i32,
    pub total_placements: i64,
    pub active_placements: i64,
    pub total_impressions: i64,
    pub total_clicks: i64,
    pub total_rewards: i64,
    pub total_revenue: f64,
    pub active_networks: i64,
    pub active_days: i64,
    pub ctr: f64,
    pub ecpm: f64,
    pub revenue_per_day: f64,
}

#[derive(Debug, Serialize)]
pub struct RevenueTrendRow {
    pub date: DateTime<Utc>,
    pub impressions: i64,
    pub clicks: i64,
    pub revenue: f64,
    pub ecpm: f64,
}
