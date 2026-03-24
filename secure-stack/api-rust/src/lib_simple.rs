// Simple working version of the API
use axum::{
    http::{header, HeaderValue, Method, StatusCode},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use serde_json::json;
use tower_http::cors::{AllowOrigin, CorsLayer};

pub async fn health_check() -> impl IntoResponse {
    (StatusCode::OK, Json(json!({"status": "ok", "service": "viralvine-api"})))
}

pub async fn get_reports() -> impl IntoResponse {
    // Mock data for now
    let reports = vec![
        json!({
            "id": 1,
            "division": "Dhaka",
            "district": "Dhaka",
            "title": "Test Report 1",
            "details": "This is a test report from Dhaka",
            "category": "problem",
            "submitted_at": "2024-01-01T00:00:00Z"
        }),
        json!({
            "id": 2,
            "division": "Chittagong", 
            "district": "Chittagong",
            "title": "Test Report 2",
            "details": "This is a test report from Chittagong",
            "category": "positive",
            "submitted_at": "2024-01-02T00:00:00Z"
        }),
    ];
    
    (StatusCode::OK, Json(json!({
        "success": true,
        "data": reports,
        "message": null
    })))
}

pub fn create_app() -> Router {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(vec![
            HeaderValue::from_static("http://localhost:3000"),
            HeaderValue::from_static("http://127.0.0.1:3000"),
        ]))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION]);

    Router::new()
        .route("/health", get(health_check))
        .route("/reports", get(get_reports))
        .layer(cors)
}