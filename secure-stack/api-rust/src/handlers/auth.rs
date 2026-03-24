use axum::{
    extract::State,
    http::{HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Json},
};
use axum::http::header::SET_COOKIE;
use serde_json::json;
use validator::Validate;

use crate::{
    auth::{
        create_access_token, create_refresh_token, hash_password, hash_refresh_token,
        refresh_token_expiry, verify_password,
    },
    models::{
        ApiResponse, AuthResponse, LoginRequest, LogoutRequest, RefreshTokenRequest,
        RegisterRequest,
    },
    state::AppState,
};
use super::validation::{format_validation_errors, validation_error_response};

async fn write_audit_log(
    state: &AppState,
    actor_user_id: Option<i64>,
    event_type: &str,
    object_type: &str,
    object_id: &str,
    payload: serde_json::Value,
) {
    let _ = sqlx::query(
        "INSERT INTO audit_logs (actor_user_id, event_type, object_type, object_id, payload)
         VALUES ($1, $2, $3, $4, $5)"
    )
    .bind(actor_user_id)
    .bind(event_type)
    .bind(object_type)
    .bind(object_id)
    .bind(payload)
    .execute(&state.pool)
    .await;
}

async fn issue_auth_tokens(
    state: &AppState,
    user_id: i64,
    role: &str,
) -> Result<AuthResponse, StatusCode> {
    let access_token = create_access_token(
        user_id,
        role,
        &state.config.jwt_secret,
        state.config.access_token_ttl_minutes,
    )
    .map_err(|e| {
        tracing::error!("Failed to create access token for user {}: {}", user_id, e);
        StatusCode::INTERNAL_SERVER_ERROR
    })?;

    let refresh_token = create_refresh_token();
    let refresh_token_hash = hash_refresh_token(&refresh_token);
    let refresh_expires_at = refresh_token_expiry(state.config.refresh_token_ttl_days);

    sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)"
    )
    .bind(user_id)
    .bind(refresh_token_hash)
    .bind(refresh_expires_at)
    .execute(&state.pool)
    .await
    .map_err(|e| {
        tracing::error!("Failed to insert refresh token for user {}: {}", user_id, e);
        StatusCode::INTERNAL_SERVER_ERROR
    })?;

    Ok(AuthResponse {
        access_token,
        refresh_token,
        token_type: "Bearer".to_string(),
        expires_in_seconds: state.config.access_token_ttl_minutes * 60,
        refresh_token_expires_in_seconds: state.config.refresh_token_ttl_days * 24 * 60 * 60,
    })
}

async fn is_login_rate_limited(state: &AppState, identifier: &str) -> Result<bool, StatusCode> {
    // Use LIMIT instead of COUNT for efficiency - we only need to know if threshold exceeded
    let result = sqlx::query_as::<_, (i64,)>(
        "SELECT 1
         FROM audit_logs
         WHERE event_type = 'auth.login_failed'
           AND created_at > NOW() - make_interval(mins => $1)
           AND payload ->> 'identifier' = $2
         LIMIT $3"
    )
    .bind(state.config.login_rate_limit_window_minutes)
    .bind(identifier)
    .bind(state.config.login_rate_limit_max_attempts + 1)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| {
        tracing::error!("Failed to check login rate limit for {}: {}", identifier, e);
        StatusCode::INTERNAL_SERVER_ERROR
    })?;

    Ok(result.is_some())
}

pub async fn register(
    State(state): State<AppState>,
    Json(req): Json<RegisterRequest>,
) -> impl IntoResponse {
    if let Err(e) = req.validate() {
        return (
            StatusCode::BAD_REQUEST,
            Json(validation_error_response(&e)),
        );
    }

    let password_hash = match hash_password(&req.password) {
        Ok(v) => v,
        Err(e) => {
            tracing::error!("Password hashing failed during registration: {}", e);
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("Password hash failed".to_string()),
                }),
            )
        }
    };

    let res = sqlx::query(
        "INSERT INTO users (username, email, password_hash, role)
         VALUES ($1, $2, $3, 'reporter')"
    )
    .bind(&req.username)
    .bind(&req.email)
    .bind(password_hash)
    .execute(&state.pool)
    .await;

    match res {
        Ok(_) => {
            tracing::info!("User registered successfully: {}", req.username);
            write_audit_log(
                &state,
                None,
                "auth.register",
                "user",
                &req.username,
                json!({ "email": req.email }),
            )
            .await;

            (
                StatusCode::CREATED,
                Json(ApiResponse::<()> {
                    success: true,
                    data: None,
                    message: Some("User created".to_string()),
                }),
            )
        }
        Err(e) => {
            tracing::warn!("User registration failed for {}: {}", req.username, e);
            (
                StatusCode::CONFLICT,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("Username or email already exists".to_string()),
                }),
            )
        }
    }
}

pub async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> impl IntoResponse {
    if let Err(e) = req.validate() {
        return (
            StatusCode::BAD_REQUEST,
            Json(validation_error_response(&e)),
        );
    }

    match is_login_rate_limited(&state, &req.identifier).await {
        Ok(true) => {
            return (
                StatusCode::TOO_MANY_REQUESTS,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("Too many failed attempts. Try again later.".to_string()),
                }),
            );
        }
        Ok(false) => {}
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("Could not validate login limits".to_string()),
                }),
            );
        }
    }

    let row = sqlx::query_as::<_, (i64, String, String, bool)>(
        "SELECT id, password_hash, role, is_active
         FROM users
         WHERE username = $1 OR email = $1
         LIMIT 1",
    )
    .bind(&req.identifier)
    .fetch_optional(&state.pool)
    .await;

    let Some((user_id, password_hash, role, is_active)) = (match row {
        Ok(v) => v,
        Err(e) => {
            tracing::error!("Database error during login for {}: {}", req.identifier, e);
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
        write_audit_log(
            &state,
            None,
            "auth.login_failed",
            "user",
            "unknown",
            json!({ "identifier": req.identifier, "reason": "not_found" }),
        )
        .await;

        return (
            StatusCode::UNAUTHORIZED,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Invalid credentials".to_string()),
            }),
        );
    };

    if !is_active {
        write_audit_log(
            &state,
            Some(user_id),
            "auth.login_failed",
            "user",
            &user_id.to_string(),
            json!({ "identifier": req.identifier, "reason": "inactive" }),
        )
        .await;

        return (
            StatusCode::FORBIDDEN,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("User account is disabled".to_string()),
            }),
        );
    }

    if !verify_password(&req.password, &password_hash) {
        write_audit_log(
            &state,
            Some(user_id),
            "auth.login_failed",
            "user",
            &user_id.to_string(),
            json!({ "identifier": req.identifier, "reason": "invalid_password" }),
        )
        .await;

        return (
            StatusCode::UNAUTHORIZED,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Invalid credentials".to_string()),
            }),
        );
    }

    let tokens = match issue_auth_tokens(&state, user_id, &role).await {
        Ok(tokens) => tokens,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("Token generation failed".to_string()),
                }),
            )
        }
    };

    write_audit_log(
        &state,
        Some(user_id),
        "auth.login",
        "user",
        &user_id.to_string(),
        json!({ "identifier": req.identifier }),
    )
    .await;

    // Set cookies for access and refresh tokens
    let mut headers = HeaderMap::new();
    let access_cookie = format!(
        "access_token={}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age={}",
        tokens.access_token, tokens.expires_in_seconds
    );
    let refresh_cookie = format!(
        "refresh_token={}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age={}",
        tokens.refresh_token, tokens.refresh_token_expires_in_seconds
    );
    headers.append(SET_COOKIE, HeaderValue::from_str(&access_cookie).unwrap());
    headers.append(SET_COOKIE, HeaderValue::from_str(&refresh_cookie).unwrap());

    (
        StatusCode::OK,
        headers,
        Json(ApiResponse::<()> {
            success: true,
            data: None,
            message: None,
        }),
    )
}

pub async fn refresh(
    State(state): State<AppState>,
    Json(req): Json<RefreshTokenRequest>,
) -> impl IntoResponse {
    if let Err(e) = req.validate() {
        return (
            StatusCode::BAD_REQUEST,
            Json(validation_error_response(&e)),
        );
    }

    let refresh_token_hash = hash_refresh_token(&req.refresh_token);
    let mut tx = match state.pool.begin().await {
        Ok(tx) => tx,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("Database error".to_string()),
                }),
            );
        }
    };

    let token_row = sqlx::query_as::<_, (String, i64, String)>(
        "SELECT rt.id::text, u.id, u.role
         FROM refresh_tokens rt
         JOIN users u ON u.id = rt.user_id
         WHERE rt.token_hash = $1
           AND rt.revoked_at IS NULL
           AND rt.expires_at > NOW()
           AND u.is_active = TRUE
         LIMIT 1
         FOR UPDATE"
    )
    .bind(&refresh_token_hash)
    .fetch_optional(&mut *tx)
    .await;

    let Some((token_id, user_id, role)) = (match token_row {
        Ok(row) => row,
        Err(e) => {
            tracing::error!("Database error during token refresh: {}", e);
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("Database error".to_string()),
                }),
            );
        }
    }) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Invalid refresh token".to_string()),
            }),
        );
    };

    let new_access_token = match create_access_token(
        user_id,
        &role,
        &state.config.jwt_secret,
        state.config.access_token_ttl_minutes,
    ) {
        Ok(token) => token,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ApiResponse::<()> {
                    success: false,
                    data: None,
                    message: Some("Token generation failed".to_string()),
                }),
            );
        }
    };

    let new_refresh_token = create_refresh_token();
    let new_refresh_hash = hash_refresh_token(&new_refresh_token);
    let new_refresh_expires_at = refresh_token_expiry(state.config.refresh_token_ttl_days);

    if sqlx::query("UPDATE refresh_tokens SET revoked_at = NOW() WHERE id::text = $1")
        .bind(&token_id)
        .execute(&mut *tx)
        .await
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Could not rotate refresh token".to_string()),
            }),
        );
    }

    if sqlx::query(
        "INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)"
    )
    .bind(user_id)
    .bind(new_refresh_hash)
    .bind(new_refresh_expires_at)
    .execute(&mut *tx)
    .await
    .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Could not persist refresh token".to_string()),
            }),
        );
    }

    if tx.commit().await.is_err() {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Could not finalize refresh token rotation".to_string()),
            }),
        );
    }

    write_audit_log(
        &state,
        Some(user_id),
        "auth.refresh",
        "user",
        &user_id.to_string(),
        json!({ "rotated_token_id": token_id }),
    )
    .await;

    // Set cookies for access and refresh tokens
    let mut headers = HeaderMap::new();
    let access_cookie = format!(
        "access_token={}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age={}",
        new_access_token, state.config.access_token_ttl_minutes * 60
    );
    let refresh_cookie = format!(
        "refresh_token={}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age={}",
        new_refresh_token, state.config.refresh_token_ttl_days * 24 * 60 * 60
    );
    headers.append(SET_COOKIE, HeaderValue::from_str(&access_cookie).unwrap());
    headers.append(SET_COOKIE, HeaderValue::from_str(&refresh_cookie).unwrap());

    (
        StatusCode::OK,
        headers,
        Json(ApiResponse::<()> {
            success: true,
            data: None,
            message: None,
        }),
    )
}

pub async fn logout(
    State(state): State<AppState>,
    Json(req): Json<LogoutRequest>,
) -> impl IntoResponse {
    if let Err(e) = req.validate() {
        return (
            StatusCode::BAD_REQUEST,
            Json(validation_error_response(&e)),
        );
    }

    let refresh_token_hash = hash_refresh_token(&req.refresh_token);

    let user_row = sqlx::query_as::<_, (Option<i64>,)>(
        "SELECT user_id FROM refresh_tokens WHERE token_hash = $1 LIMIT 1"
    )
    .bind(&refresh_token_hash)
    .fetch_optional(&state.pool)
    .await
    .ok()
    .flatten();

    let result = sqlx::query(
        "UPDATE refresh_tokens
         SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE token_hash = $1"
    )
    .bind(&refresh_token_hash)
    .execute(&state.pool)
    .await;

    if result.is_err() {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse::<()> {
                success: false,
                data: None,
                message: Some("Could not revoke refresh token".to_string()),
            }),
        );
    }

    write_audit_log(
        &state,
        user_row.and_then(|row| row.0),
        "auth.logout",
        "refresh_token",
        "redacted",
        json!({}),
    )
    .await;

    (
        StatusCode::OK,
        Json(ApiResponse::<()> {
            success: true,
            data: None,
            message: Some("Logged out".to_string()),
        }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use validator::Validate;

    // Test validation errors for registration

    #[test]
    fn test_register_request_validation_short_username() {
        let req = RegisterRequest {
            username: "ab".to_string(),
            email: "test@example.com".to_string(),
            password: "valid_password_123".to_string(),
        };

        assert!(req.validate().is_err(), "Username too short should fail validation");
    }

    #[test]
    fn test_register_request_validation_long_username() {
        let req = RegisterRequest {
            username: "a".repeat(51),
            email: "test@example.com".to_string(),
            password: "valid_password_123".to_string(),
        };

        assert!(req.validate().is_err(), "Username too long should fail validation");
    }

    #[test]
    fn test_register_request_validation_invalid_email() {
        let req = RegisterRequest {
            username: "validuser".to_string(),
            email: "not_an_email".to_string(),
            password: "valid_password_123".to_string(),
        };

        assert!(req.validate().is_err(), "Invalid email should fail validation");
    }

    #[test]
    fn test_register_request_validation_short_password() {
        let req = RegisterRequest {
            username: "validuser".to_string(),
            email: "test@example.com".to_string(),
            password: "short".to_string(),
        };

        assert!(req.validate().is_err(), "Password too short should fail validation");
    }

    #[test]
    fn test_register_request_validation_success() {
        let req = RegisterRequest {
            username: "validuser".to_string(),
            email: "test@example.com".to_string(),
            password: "valid_password_123".to_string(),
        };

        assert!(req.validate().is_ok(), "Valid registration request should pass");
    }

    // Test validation errors for login

    #[test]
    fn test_login_request_validation_short_identifier() {
        let req = LoginRequest {
            identifier: "ab".to_string(),
            password: "valid_password_123".to_string(),
        };

        assert!(req.validate().is_err(), "Identifier too short should fail validation");
    }

    #[test]
    fn test_login_request_validation_short_password() {
        let req = LoginRequest {
            identifier: "validuser".to_string(),
            password: "short".to_string(),
        };

        assert!(req.validate().is_err(), "Password too short should fail validation");
    }

    #[test]
    fn test_login_request_validation_success() {
        let req = LoginRequest {
            identifier: "validuser".to_string(),
            password: "valid_password_123".to_string(),
        };

        assert!(req.validate().is_ok(), "Valid login request should pass");
    }

    // Test validation errors for token refresh

    #[test]
    fn test_refresh_token_request_validation_short_token() {
        let req = RefreshTokenRequest {
            refresh_token: "short".to_string(),
        };

        assert!(req.validate().is_err(), "Refresh token too short should fail validation");
    }

    #[test]
    fn test_refresh_token_request_validation_success() {
        let req = RefreshTokenRequest {
            refresh_token: "a".repeat(64),
        };

        assert!(req.validate().is_ok(), "Valid refresh token request should pass");
    }

    // Test validation errors for logout

    #[test]
    fn test_logout_request_validation_short_token() {
        let req = LogoutRequest {
            refresh_token: "short".to_string(),
        };

        assert!(req.validate().is_err(), "Logout token too short should fail validation");
    }

    #[test]
    fn test_logout_request_validation_success() {
        let req = LogoutRequest {
            refresh_token: "a".repeat(64),
        };

        assert!(req.validate().is_ok(), "Valid logout request should pass");
    }

    // Test validation error response formatting

    #[test]
    fn test_validation_error_response_format() {
        let req = RegisterRequest {
            username: "ab".to_string(),
            email: "invalid".to_string(),
            password: "short".to_string(),
        };

        let validation_error = req.validate().unwrap_err();
        let response = super::validation_error_response(&validation_error);

        assert_eq!(response["success"], false);
        assert!(response["message"].as_str().unwrap().contains("Validation"));
        assert!(response["errors"].is_object());
    }
}
