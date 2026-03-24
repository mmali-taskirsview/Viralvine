use axum::{http::StatusCode, response::IntoResponse, Json};

use crate::models::{ApiResponse, HealthResponse};

pub async fn health_check() -> impl IntoResponse {
    let payload = ApiResponse {
        success: true,
        data: Some(HealthResponse {
            status: "ok".to_string(),
            service: "viralvine-api".to_string(),
        }),
        message: None,
    };
    (StatusCode::OK, Json(payload))
}

