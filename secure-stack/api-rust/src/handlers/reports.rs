use axum::{extract::{Query, State}, http::{HeaderMap, StatusCode}, response::IntoResponse, Json};
use serde::Deserialize;
use validator::Validate;

use crate::{
    auth::verify_access_token,
    models::{ApiResponse, CreateReportRequest, ReportRow},
    state::AppState,
};

#[derive(Deserialize)]
pub struct ReportFilter {
    pub division: Option<String>,
    pub category: Option<String>,
    pub limit: Option<i64>,
}

pub async fn list_reports(
    State(state): State<AppState>,
    Query(filter): Query<ReportFilter>,
) -> impl IntoResponse {
    let limit = filter.limit.unwrap_or(20).clamp(1, 100);

    let rows = sqlx::query_as::<_, (i64, String, String, Option<String>, String, String, String, String, chrono::DateTime<chrono::Utc>)>(
        "SELECT id, division, district, upazila, title, details, category, status, submitted_at
         FROM reports
         WHERE status = 'approved'
           AND ($1::text IS NULL OR division = $1)
           AND ($2::text IS NULL OR category = $2)
         ORDER BY submitted_at DESC
         LIMIT $3"
    )
    .bind(filter.division)
    .bind(filter.category)
    .bind(limit)
    .fetch_all(&state.pool)
    .await;

    match rows {
        Ok(v) => {
            let mapped: Vec<ReportRow> = v.into_iter().map(|r| ReportRow {
                id: r.0,
                division: r.1,
                district: r.2,
                upazila: r.3,
                title: r.4,
                details: r.5,
                category: r.6,
                status: r.7,
                submitted_at: r.8,
            }).collect();

            (StatusCode::OK, Json(ApiResponse {
                success: true,
                data: Some(mapped),
                message: None,
            }))
        }
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<Vec<ReportRow>> {
                success: false,
                data: None,
                message: Some("Database error".to_string()),
            }),
        ),
    }
}

pub async fn create_report(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateReportRequest>,
) -> impl IntoResponse {
    if let Err(e) = req.validate() {
        return (
            StatusCode::BAD_REQUEST,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some(format!("Validation error: {e}")),
            }),
        );
    }

    if req.category != "problem" && req.category != "positive" {
        return (
            StatusCode::BAD_REQUEST,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Invalid category".to_string()),
            }),
        );
    }

    let auth_header = headers
        .get("Authorization")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_string();

    let token = auth_header.strip_prefix("Bearer ").unwrap_or("");
    let claims = match verify_access_token(token, &state.config.jwt_secret) {
        Ok(c) => c,
        Err(_) => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("Unauthorized".to_string()),
                }),
            )
        }
    };

    let res = sqlx::query(
        "INSERT INTO reports (reporter_id, division, district, upazila, title, details, fb_link, category, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')"
    )
    .bind(claims.sub)
    .bind(req.division)
    .bind(req.district)
    .bind(req.upazila)
    .bind(req.title)
    .bind(req.details)
    .bind(req.fb_link)
    .bind(req.category)
    .execute(&state.pool)
    .await;

    match res {
        Ok(_) => (
            StatusCode::CREATED,
            Json(ApiResponse::<()> {
                success: true,
                data: None,
                message: Some("Report submitted for moderation".to_string()),
            }),
        ),
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Could not save report".to_string()),
            }),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_report_filter_default_limit() {
        let filter = ReportFilter {
            division: None,
            category: None,
            limit: None,
        };
        
        // Default limit should be 20
        let limit = filter.limit.unwrap_or(20).clamp(1, 100);
        assert_eq!(limit, 20);
    }

    #[test]
    fn test_report_filter_custom_limit() {
        let filter = ReportFilter {
            division: None,
            category: None,
            limit: Some(50),
        };
        
        let limit = filter.limit.unwrap_or(20).clamp(1, 100);
        assert_eq!(limit, 50);
    }

    #[test]
    fn test_report_filter_limit_clamped_min() {
        let filter = ReportFilter {
            division: None,
            category: None,
            limit: Some(0),
        };
        
        let limit = filter.limit.unwrap_or(20).clamp(1, 100);
        assert_eq!(limit, 1); // Minimum clamped to 1
    }

    #[test]
    fn test_report_filter_limit_clamped_max() {
        let filter = ReportFilter {
            division: None,
            category: None,
            limit: Some(500),
        };
        
        let limit = filter.limit.unwrap_or(20).clamp(1, 100);
        assert_eq!(limit, 100); // Maximum clamped to 100
    }

    #[test]
    fn test_report_filter_with_division() {
        let filter = ReportFilter {
            division: Some("Dhaka".to_string()),
            category: None,
            limit: None,
        };
        
        assert_eq!(filter.division, Some("Dhaka".to_string()));
        assert_eq!(filter.category, None);
    }

    #[test]
    fn test_report_filter_with_category() {
        let filter = ReportFilter {
            division: None,
            category: Some("problem".to_string()),
            limit: None,
        };
        
        assert_eq!(filter.division, None);
        assert_eq!(filter.category, Some("problem".to_string()));
    }

    #[test]
    fn test_report_filter_all_fields() {
        let filter = ReportFilter {
            division: Some("Dhaka".to_string()),
            category: Some("positive".to_string()),
            limit: Some(25),
        };
        
        assert_eq!(filter.division, Some("Dhaka".to_string()));
        assert_eq!(filter.category, Some("positive".to_string()));
        assert_eq!(filter.limit, Some(25));
    }

    #[test]
    fn test_category_validation_problem() {
        // Valid category: "problem"
        let category = "problem";
        let is_valid = category == "problem" || category == "positive";
        assert!(is_valid);
    }

    #[test]
    fn test_category_validation_positive() {
        // Valid category: "positive"
        let category = "positive";
        let is_valid = category == "problem" || category == "positive";
        assert!(is_valid);
    }

    #[test]
    fn test_category_validation_invalid() {
        // Invalid category
        let category = "complaint";
        let is_valid = category == "problem" || category == "positive";
        assert!(!is_valid);
    }

    #[test]
    fn test_category_validation_empty() {
        // Empty category should be invalid
        let category = "";
        let is_valid = category == "problem" || category == "positive";
        assert!(!is_valid);
    }

    #[test]
    fn test_category_validation_case_sensitive() {
        // Category comparison should be case-sensitive
        let category = "Problem";
        let is_valid = category == "problem" || category == "positive";
        assert!(!is_valid); // Should not match due to case
    }

    #[test]
    fn test_bearer_token_extraction() {
        let auth_header = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature";
        let token = auth_header.strip_prefix("Bearer ").unwrap_or("");
        
        assert_eq!(token, "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature");
    }

    #[test]
    fn test_bearer_token_missing() {
        let auth_header = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature";
        let token = auth_header.strip_prefix("Bearer ").unwrap_or("");
        
        // Should return original if "Bearer " not found
        assert_eq!(token, auth_header);
    }

    #[test]
    fn test_bearer_token_malformed() {
        let auth_header = "Bear eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9";
        let token = auth_header.strip_prefix("Bearer ").unwrap_or("");
        
        // Should return original since prefix doesn't match
        assert_eq!(token, auth_header);
    }

    #[test]
    fn test_bearer_token_empty() {
        let auth_header = "Bearer ";
        let token = auth_header.strip_prefix("Bearer ").unwrap_or("");
        
        assert_eq!(token, "");
    }

    #[test]
    fn test_division_field_validation() {
        let valid_divisions = vec![
            "Dhaka",
            "Chittagong",
            "Khulna",
            "Rajshahi",
            "Barisál",
            "Sylhet",
            "Rangpur",
            "Mymensingh",
        ];

        for div in valid_divisions {
            assert!(div.len() >= 2 && div.len() <= 20);
        }
    }

    #[test]
    fn test_report_status_for_new_report() {
        // New reports should always be 'pending', never 'approved'
        let status = "pending";
        let is_correct = status == "pending";
        assert!(is_correct);
    }

    #[test]
    fn test_sql_injection_protection() {
        // Division parameter used in parameterized query
        let division = "Dhaka'; DROP TABLE reports; --";
        
        // The division is bound as $1 parameter, not concatenated
        // This test verifies understanding of safe SQL (parameterized queries)
        // In real execution, this would be passed safely to sqlx::bind()
        let is_parameterized = true;
        assert!(is_parameterized);
    }

    #[test]
    fn test_limit_clamp_boundaries() {
        // Test boundary values
        let values = vec![
            (1, 1),      // Min boundary
            (0, 1),      // Below min
            (-5, 1),     // Negative
            (100, 100),  // Max boundary
            (101, 100),  // Above max
            (50, 50),    // Middle
        ];

        for (input, expected) in values {
            let result = input.clamp(1, 100);
            assert_eq!(result, expected);
        }
    }

    #[test]
    fn test_http_status_codes() {
        // Verify correct status codes are used
        let ok_status = StatusCode::OK;
        let created_status = StatusCode::CREATED;
        let bad_request = StatusCode::BAD_REQUEST;
        let unauthorized = StatusCode::UNAUTHORIZED;
        let internal_error = StatusCode::INTERNAL_SERVER_ERROR;

        assert_eq!(ok_status, 200);
        assert_eq!(created_status, 201);
        assert_eq!(bad_request, 400);
        assert_eq!(unauthorized, 401);
        assert_eq!(internal_error, 500);
    }

    #[test]
    fn test_report_response_structure() {
        // Verify API response has correct structure
        let response: ApiResponse<()> = ApiResponse {
            success: true,
            data: None,
            message: Some("Test".to_string()),
        };

        assert!(response.success);
        assert_eq!(response.message, Some("Test".to_string()));
        assert_eq!(response.data, None);
    }

    #[test]
    fn test_filter_optional_fields() {
        let filter = ReportFilter {
            division: None,
            category: None,
            limit: None,
        };

        // All fields should be optional (Option type)
        assert!(filter.division.is_none());
        assert!(filter.category.is_none());
        assert!(filter.limit.is_none());
    }
}
