use std::env;

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub app_env: String,
    pub app_host: String,
    pub app_port: u16,
    pub database_url: String,
    pub jwt_secret: String,
    pub access_token_ttl_minutes: i64,
    pub refresh_token_ttl_days: i64,
    pub allowed_origins: Vec<String>,
    pub login_rate_limit_window_minutes: i64,
    pub login_rate_limit_max_attempts: i64,
    pub max_body_bytes: usize,
    pub facebook_graph_api_base: String,
    pub facebook_access_token: Option<String>,
    pub facebook_ingest_limit_per_source: i64,
    pub auto_publish_trust_threshold: i32,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let app_env = env::var("APP_ENV").unwrap_or_else(|_| "development".to_string());
        let allowed_origins = env::var("ALLOWED_ORIGINS")
            .ok()
            .map(|value| {
                value
                    .split(',')
                    .map(str::trim)
                    .filter(|origin| !origin.is_empty())
                    .map(ToOwned::to_owned)
                    .collect::<Vec<_>>()
            })
            .filter(|origins| !origins.is_empty())
            .unwrap_or_else(|| {
                vec![
                    "http://localhost:3000".to_string(),
                    "http://127.0.0.1:3000".to_string(),
                    "http://localhost:19006".to_string(),
                    "http://127.0.0.1:19006".to_string(),
                ]
            });

        let config = Self {
            app_env,
            app_host: env::var("APP_HOST").unwrap_or_else(|_| "0.0.0.0".to_string()),
            app_port: env::var("APP_PORT")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(8080),
            database_url: env::var("DATABASE_URL")
                .unwrap_or_else(|_| "postgres://postgres:postgres@localhost:5432/viralvine".to_string()),
            jwt_secret: env::var("JWT_SECRET").unwrap_or_else(|_| "change_me".to_string()),
            access_token_ttl_minutes: env::var("ACCESS_TOKEN_TTL_MINUTES")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(30),
            refresh_token_ttl_days: env::var("REFRESH_TOKEN_TTL_DAYS")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(14),
            allowed_origins,
            login_rate_limit_window_minutes: env::var("LOGIN_RATE_LIMIT_WINDOW_MINUTES")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(15),
            login_rate_limit_max_attempts: env::var("LOGIN_RATE_LIMIT_MAX_ATTEMPTS")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(10),
            max_body_bytes: env::var("MAX_BODY_BYTES")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(1_048_576),
            facebook_graph_api_base: env::var("FACEBOOK_GRAPH_API_BASE")
                .unwrap_or_else(|_| "https://graph.facebook.com/v20.0".to_string()),
            facebook_access_token: env::var("FACEBOOK_ACCESS_TOKEN").ok().and_then(|v| {
                let trimmed = v.trim().to_string();
                if trimmed.is_empty() {
                    None
                } else {
                    Some(trimmed)
                }
            }),
            facebook_ingest_limit_per_source: env::var("FACEBOOK_INGEST_LIMIT_PER_SOURCE")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(10),
            auto_publish_trust_threshold: env::var("AUTO_PUBLISH_TRUST_THRESHOLD")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(85),
        };

        config.validate();
        config
    }

    fn validate(&self) {
        let is_production = self.app_env.eq_ignore_ascii_case("production");

        if is_production && (self.jwt_secret.len() < 32 || self.jwt_secret == "change_me") {
            panic!("JWT_SECRET must be set to a strong random value in production");
        }

        if self.refresh_token_ttl_days <= 0 {
            panic!("REFRESH_TOKEN_TTL_DAYS must be greater than zero");
        }

        if self.login_rate_limit_window_minutes <= 0 {
            panic!("LOGIN_RATE_LIMIT_WINDOW_MINUTES must be greater than zero");
        }

        if self.login_rate_limit_max_attempts <= 0 {
            panic!("LOGIN_RATE_LIMIT_MAX_ATTEMPTS must be greater than zero");
        }

        if self.max_body_bytes == 0 {
            panic!("MAX_BODY_BYTES must be greater than zero");
        }

        if self.facebook_ingest_limit_per_source <= 0 {
            panic!("FACEBOOK_INGEST_LIMIT_PER_SOURCE must be greater than zero");
        }

        if self.auto_publish_trust_threshold < 0 || self.auto_publish_trust_threshold > 100 {
            panic!("AUTO_PUBLISH_TRUST_THRESHOLD must be between 0 and 100");
        }

        if self.allowed_origins.is_empty() {
            panic!("ALLOWED_ORIGINS must contain at least one origin");
        }

        if is_production {
            for origin in &self.allowed_origins {
                if !origin.starts_with("https://") {
                    panic!("Production ALLOWED_ORIGINS must use https:// origins only");
                }
            }
        }
    }
}

