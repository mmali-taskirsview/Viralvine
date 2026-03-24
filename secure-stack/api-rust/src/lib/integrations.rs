// API Integration Framework for Rust
// Third-party service connectors with circuit breaker pattern

use std::sync::Arc;
use std::time::{Duration, Instant};
use reqwest::{Client, Response};
use serde::{Deserialize, Serialize};
use tokio::sync::RwLock;
use chrono::{DateTime, Utc};

// ============================================================================
// Circuit Breaker Implementation
// ============================================================================

#[derive(Debug, Clone, PartialEq)]
pub enum CircuitState {
    Closed,
    Open,
    HalfOpen,
}

pub struct CircuitBreaker {
    state: Arc<RwLock<CircuitState>>,
    failure_count: Arc<RwLock<u32>>,
    success_count: Arc<RwLock<u32>>,
    last_failure_time: Arc<RwLock<Option<Instant>>>,
    failure_threshold: u32,
    success_threshold: u32,
    timeout: Duration,
}

impl CircuitBreaker {
    pub fn new(failure_threshold: u32, success_threshold: u32, timeout: Duration) -> Self {
        Self {
            state: Arc::new(RwLock::new(CircuitState::Closed)),
            failure_count: Arc::new(RwLock::new(0)),
            success_count: Arc::new(RwLock::new(0)),
            last_failure_time: Arc::new(RwLock::new(None)),
            failure_threshold,
            success_threshold,
            timeout,
        }
    }

    pub async fn call<F, Fut, T>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce() -> Fut,
        Fut: std::future::Future<Output = Result<T, String>>,
    {
        let state = self.state.read().await;

        match *state {
            CircuitState::Open => {
                // Check if timeout has passed
                if let Some(last_time) = *self.last_failure_time.read().await {
                    if last_time.elapsed() > self.timeout {
                        drop(state);
                        // Transition to half-open
                        *self.state.write().await = CircuitState::HalfOpen;
                        *self.success_count.write().await = 0;
                    } else {
                        return Err("Circuit breaker is open".to_string());
                    }
                }
            }
            _ => {}
        }

        match f().await {
            Ok(value) => {
                self.record_success().await;
                Ok(value)
            }
            Err(e) => {
                self.record_failure().await;
                Err(e)
            }
        }
    }

    async fn record_success(&self) {
        let state = self.state.read().await;

        match *state {
            CircuitState::HalfOpen => {
                let mut success_count = self.success_count.write().await;
                *success_count += 1;

                if *success_count >= self.success_threshold {
                    drop(state);
                    *self.state.write().await = CircuitState::Closed;
                    *self.failure_count.write().await = 0;
                }
            }
            CircuitState::Closed => {
                let mut failure_count = self.failure_count.write().await;
                *failure_count = 0;
            }
            _ => {}
        }
    }

    async fn record_failure(&self) {
        let state = self.state.read().await;

        match *state {
            CircuitState::Closed => {
                let mut failure_count = self.failure_count.write().await;
                *failure_count += 1;

                if *failure_count >= self.failure_threshold {
                    drop(state);
                    *self.state.write().await = CircuitState::Open;
                    *self.last_failure_time.write().await = Some(Instant::now());
                }
            }
            CircuitState::HalfOpen => {
                drop(state);
                *self.state.write().await = CircuitState::Open;
                *self.last_failure_time.write().await = Some(Instant::now());
            }
            _ => {}
        }
    }

    pub async fn get_state(&self) -> CircuitState {
        self.state.read().await.clone()
    }
}

// ============================================================================
// Base API Client
// ============================================================================

pub struct APIClient {
    name: String,
    base_url: String,
    client: Client,
    circuit_breaker: Arc<CircuitBreaker>,
    rate_limiter: Arc<RateLimiter>,
}

pub struct RateLimiter {
    max_requests: u32,
    window: Duration,
    requests: Arc<RwLock<Vec<Instant>>>,
}

impl RateLimiter {
    pub fn new(max_requests: u32, window: Duration) -> Self {
        Self {
            max_requests,
            window,
            requests: Arc::new(RwLock::new(Vec::new())),
        }
    }

    pub async fn check(&self) -> Result<(), String> {
        let mut requests = self.requests.write().await;
        let now = Instant::now();

        // Remove old requests outside the window
        requests.retain(|t| now.duration_since(*t) < self.window);

        if requests.len() >= self.max_requests as usize {
            return Err("Rate limit exceeded".to_string());
        }

        requests.push(now);
        Ok(())
    }
}

impl APIClient {
    pub fn new(name: &str, base_url: &str, rate_limit: u32) -> Self {
        Self {
            name: name.to_string(),
            base_url: base_url.to_string(),
            client: Client::new(),
            circuit_breaker: Arc::new(CircuitBreaker::new(
                5,    // Fail after 5 errors
                2,    // Need 2 successes to close
                Duration::from_secs(30),
            )),
            rate_limiter: Arc::new(RateLimiter::new(
                rate_limit,
                Duration::from_secs(60),
            )),
        }
    }

    pub async fn get(&self, endpoint: &str) -> Result<String, String> {
        self.rate_limiter.check().await?;

        let url = format!("{}{}", self.base_url, endpoint);

        self.circuit_breaker
            .call(|| async {
                self.client
                    .get(&url)
                    .timeout(Duration::from_secs(10))
                    .send()
                    .await
                    .map_err(|e| e.to_string())?
                    .text()
                    .await
                    .map_err(|e| e.to_string())
            })
            .await
    }

    pub async fn post(&self, endpoint: &str, body: &str) -> Result<String, String> {
        self.rate_limiter.check().await?;

        let url = format!("{}{}", self.base_url, endpoint);

        self.circuit_breaker
            .call(|| async {
                self.client
                    .post(&url)
                    .body(body.to_string())
                    .timeout(Duration::from_secs(10))
                    .send()
                    .await
                    .map_err(|e| e.to_string())?
                    .text()
                    .await
                    .map_err(|e| e.to_string())
            })
            .await
    }
}

// ============================================================================
// Service-specific Implementations
// ============================================================================

pub struct SendGridService {
    client: APIClient,
    api_key: String,
}

impl SendGridService {
    pub fn new(api_key: &str) -> Self {
        let mut client = APIClient::new("SendGrid", "https://api.sendgrid.com/v3", 500);
        Self {
            client,
            api_key: api_key.to_string(),
        }
    }

    pub async fn send_email(
        &self,
        to: &[String],
        from: &str,
        subject: &str,
        html: &str,
    ) -> Result<(), String> {
        let payload = serde_json::json!({
            "personalizations": [{
                "to": to.iter().map(|email| serde_json::json!({"email": email})).collect::<Vec<_>>()
            }],
            "from": {"email": from},
            "subject": subject,
            "content": [{
                "type": "text/html",
                "value": html
            }]
        });

        let body = serde_json::to_string(&payload)
            .map_err(|e| e.to_string())?;

        // Would need to set auth header in actual implementation
        self.client.post("/mail/send", &body).await?;
        Ok(())
    }
}

pub struct StripeService {
    client: APIClient,
    secret_key: String,
}

impl StripeService {
    pub fn new(secret_key: &str) -> Self {
        Self {
            client: APIClient::new("Stripe", "https://api.stripe.com/v1", 100),
            secret_key: secret_key.to_string(),
        }
    }

    pub async fn create_payment_intent(
        &self,
        amount: i64,
        currency: &str,
    ) -> Result<String, String> {
        let body = format!(
            "amount={}&currency={}",
            amount * 100,
            currency
        );

        self.client.post("/payment_intents", &body).await
    }
}

pub struct FacebookService {
    client: APIClient,
    access_token: String,
}

impl FacebookService {
    pub fn new(access_token: &str) -> Self {
        Self {
            client: APIClient::new("Facebook", "https://graph.facebook.com/v18.0", 200),
            access_token: access_token.to_string(),
        }
    }

    pub async fn get_ad_insights(
        &self,
        ad_account_id: &str,
        fields: &[&str],
        date_start: &str,
        date_end: &str,
    ) -> Result<String, String> {
        let fields_str = fields.join(",");
        let endpoint = format!(
            "/{}?fields={}&date_start={}&date_end={}&access_token={}",
            ad_account_id, fields_str, date_start, date_end, self.access_token
        );

        self.client.get(&endpoint).await
    }
}

// ============================================================================
// Integration Manager
// ============================================================================

pub struct IntegrationManager {
    sendgrid: Option<Arc<SendGridService>>,
    stripe: Option<Arc<StripeService>>,
    facebook: Option<Arc<FacebookService>>,
}

impl IntegrationManager {
    pub fn new(config: &IntegrationConfig) -> Self {
        Self {
            sendgrid: config.sendgrid_api_key.as_ref()
                .map(|key| Arc::new(SendGridService::new(key))),
            stripe: config.stripe_secret_key.as_ref()
                .map(|key| Arc::new(StripeService::new(key))),
            facebook: config.facebook_access_token.as_ref()
                .map(|token| Arc::new(FacebookService::new(token))),
        }
    }

    pub async fn send_email(
        &self,
        to: &[String],
        from: &str,
        subject: &str,
        html: &str,
    ) -> Result<(), String> {
        let sendgrid = self.sendgrid.as_ref()
            .ok_or("SendGrid not configured")?;
        sendgrid.send_email(to, from, subject, html).await
    }

    pub async fn create_payment(
        &self,
        amount: i64,
        currency: &str,
    ) -> Result<String, String> {
        let stripe = self.stripe.as_ref()
            .ok_or("Stripe not configured")?;
        stripe.create_payment_intent(amount, currency).await
    }

    pub async fn get_facebook_insights(
        &self,
        ad_account_id: &str,
        date_start: &str,
        date_end: &str,
    ) -> Result<String, String> {
        let facebook = self.facebook.as_ref()
            .ok_or("Facebook not configured")?;

        facebook
            .get_ad_insights(
                ad_account_id,
                &["spend", "impressions", "clicks"],
                date_start,
                date_end,
            )
            .await
    }
}

pub struct IntegrationConfig {
    pub sendgrid_api_key: Option<String>,
    pub stripe_secret_key: Option<String>,
    pub facebook_access_token: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_rate_limiter() {
        let limiter = RateLimiter::new(5, Duration::from_secs(1));
        // Basic construction test
        assert_eq!(limiter.max_requests, 5);
    }

    #[test]
    fn test_circuit_breaker_state() {
        let breaker = CircuitBreaker::new(5, 2, Duration::from_secs(30));
        // Basic construction test
    }
}
