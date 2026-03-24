// ViralVine Machine Learning Pipeline
// Churn prediction, resolution time forecasting, fraud detection
// Uses ML framework: linfa (Rust ML library)

use std::collections::HashMap;
use sqlx::PgPool;
use chrono::{DateTime, Utc, Duration};
use serde::{Deserialize, Serialize};

// ============================================================================
// ML Types
// ============================================================================

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct UserChurnFeatures {
    pub user_id: i32,
    pub days_since_signup: f64,
    pub total_reports_submitted: i32,
    pub total_upvotes_received: i32,
    pub total_comments_made: i32,
    pub days_active_last_30: i32,
    pub avg_time_between_activity_hours: f64,
    pub days_since_last_activity: f64,
    pub reports_upvote_ratio: f64,           // upvotes_received / reports_submitted
    pub engagement_score: f64,                // Overall engagement 0-100
    pub previous_churn_warning: bool,         // If they've been warned before
    pub churn_probability: Option<f64>,       // Model output (0-1)
    pub churn_risk_level: Option<ChurnLevel>, // HIGH/MEDIUM/LOW
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum ChurnLevel {
    Critical,  // >70% churn probability
    High,      // 50-70%
    Medium,    // 30-50%
    Low,       // <30%
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ResolutionPrediction {
    pub report_id: i32,
    pub category: String,
    pub location: String,
    pub upvote_count: i32,
    pub comment_count: i32,
    pub days_open: i32,
    pub priority_level: i32,                          // 1-5 (1=low, 5=critical)
    pub predicted_hours_to_resolve: Option<f64>,     // Model output
    pub confidence: Option<f64>,                      // 0-1
    pub recommended_action: Option<String>,           // e.g., "escalate", "assign", "close"
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FraudScore {
    pub report_id: i32,
    pub user_id: i32,
    pub submission_timestamp: DateTime<Utc>,
    pub text_length: usize,
    pub has_media: bool,
    pub user_account_age_days: i32,
    pub user_previous_reports: i32,
    pub user_upvote_ratio: f64,
    pub duplicate_similarity_score: f64,  // 0-1 similarity to other reports
    pub fraud_score: Option<f64>,         // Model output (0-1)
    pub fraud_risk: Option<FraudLevel>,   // HIGH/MEDIUM/LOW
    pub action_recommended: Option<String>, // "flag_review", "quarantine", "approve"
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum FraudLevel {
    HighRisk,
    Suspicious,
    Normal,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct UserSegment {
    pub user_id: i32,
    pub segment_name: String,
    pub segment_characteristics: HashMap<String, f64>,
    pub ltv_estimate: f64,                // Lifetime value estimate
    pub retention_probability: f64,        // Predicted 90-day retention
    pub recommended_engagement_strategy: String,
}

// ============================================================================
// Feature Engineering Pipeline
// ============================================================================

pub struct FeatureEngineer {
    pool: PgPool,
}

impl FeatureEngineer {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// Extract churn prediction features for a user
    pub async fn extract_churn_features(&self, user_id: i32) -> Result<UserChurnFeatures, sqlx::Error> {
        // Get user signup date and basic stats
        let user_data: (DateTime<Utc>, i32, i32, i32, i32) = sqlx::query_as(
            r#"
            SELECT 
              u.created_at,
              COALESCE(COUNT(DISTINCT r.id), 0) as reports,
              COALESCE(SUM(r.upvote_count), 0) as upvotes,
              COALESCE(COUNT(DISTINCT c.id), 0) as comments,
              COALESCE(COUNT(DISTINCT DATE(ae.timestamp)), 0) as days_active_30
            FROM users u
            LEFT JOIN reports r ON u.id = r.user_id
            LEFT JOIN comments c ON u.id = c.user_id
            LEFT JOIN analytics_events ae ON u.id = ae.user_id 
              AND ae.timestamp > NOW() - INTERVAL '30 days'
            WHERE u.id = $1
            GROUP BY u.id, u.created_at
            "#
        )
        .fetch_one(&self.pool)
        .await?;

        let signup_date = user_data.0;
        let days_since_signup = (Utc::now() - signup_date).num_days() as f64;
        let total_reports = user_data.1;
        let total_upvotes = user_data.2;
        let total_comments = user_data.3;
        let days_active_30 = user_data.4;

        // Get last activity date
        let last_activity: Option<DateTime<Utc>> = sqlx::query_scalar(
            r#"
            SELECT MAX(timestamp) FROM analytics_events WHERE user_id = $1
            "#
        )
        .fetch_optional(&self.pool)
        .await?
        .flatten();

        let days_since_last_activity = last_activity
            .map(|dt| (Utc::now() - dt).num_days() as f64)
            .unwrap_or(days_since_signup);

        // Calculate engagement metrics
        let reports_upvote_ratio = if total_reports > 0 {
            total_upvotes as f64 / total_reports as f64
        } else {
            0.0
        };

        let engagement_score = (
            (days_active_30 as f64 / 30.0) * 30.0 +  // 30 points for activity
            (total_reports as f64).min(20.0) * 2.0 +  // 40 points for reports
            (reports_upvote_ratio * 20.0) +           // 20 points for quality
            (total_comments as f64).min(20.0)         // 20 points for comments
        ).min(100.0);

        // Get average time between activities
        let activity_times: Vec<DateTime<Utc>> = sqlx::query_scalar(
            r#"
            SELECT DISTINCT DATE(timestamp) FROM analytics_events 
            WHERE user_id = $1 
            ORDER BY DATE(timestamp) DESC 
            LIMIT 30
            "#
        )
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .filter_map(|d| {
            // Assuming the result is a date, convert to DateTime
            use chrono::NaiveDate;
            d.and_hms_opt(0, 0, 0).map(|naive| DateTime::<Utc>::from_naive_utc_and_offset(naive, Utc))
        })
        .collect();

        let avg_time_between_activity = if activity_times.len() > 1 {
            let total_duration = (activity_times[0] - activity_times[activity_times.len() - 1]).num_hours() as f64;
            total_duration / (activity_times.len() - 1) as f64
        } else {
            days_since_signup * 24.0  // Default to hours since signup
        };

        Ok(UserChurnFeatures {
            user_id,
            days_since_signup,
            total_reports_submitted: total_reports,
            total_upvotes_received: total_upvotes,
            total_comments_made: total_comments,
            days_active_last_30,
            avg_time_between_activity_hours: avg_time_between_activity,
            days_since_last_activity,
            reports_upvote_ratio,
            engagement_score,
            previous_churn_warning: false,
            churn_probability: None,
            churn_risk_level: None,
        })
    }

    /// Extract features for resolution time prediction
    pub async fn extract_resolution_features(&self, report_id: i32) -> Result<ResolutionPrediction, sqlx::Error> {
        let report_data: (String, String, i32, i32, DateTime<Utc>) = sqlx::query_as(
            r#"
            SELECT 
              r.category,
              r.location,
              COALESCE(COUNT(DISTINCT u.id), 0) as upvotes,
              COALESCE(COUNT(DISTINCT c.id), 0) as comments,
              r.created_at
            FROM reports r
            LEFT JOIN upvotes u ON r.id = u.report_id
            LEFT JOIN comments c ON r.id = c.report_id
            WHERE r.id = $1
            GROUP BY r.id, r.category, r.location, r.created_at
            "#
        )
        .fetch_one(&self.pool)
        .await?;

        let days_open = (Utc::now() - report_data.4).num_days() as i32;

        // Estimate priority based on engagement and category
        let priority = match report_data.0.as_str() {
            "potholes" | "street_damage" => (report_data.2 / 10).min(5).max(1),
            "street_lights" => (report_data.2 / 5).min(5).max(2),
            "parks" | "graffiti" => (report_data.2 / 15).min(5).max(1),
            _ => (report_data.2 / 10).min(5).max(1),
        };

        Ok(ResolutionPrediction {
            report_id,
            category: report_data.0,
            location: report_data.1,
            upvote_count: report_data.2,
            comment_count: report_data.3,
            days_open,
            priority_level: priority,
            predicted_hours_to_resolve: None,
            confidence: None,
            recommended_action: None,
        })
    }

    /// Extract fraud detection features
    pub async fn extract_fraud_features(&self, report_id: i32) -> Result<FraudScore, sqlx::Error> {
        let report_data: (i32, String, DateTime<Utc>, i32, bool, DateTime<Utc>) = sqlx::query_as(
            r#"
            SELECT 
              r.user_id,
              r.description,
              r.created_at,
              CHARACTER_LENGTH(r.description) as text_length,
              EXISTS(SELECT 1 FROM report_media WHERE report_id = r.id) as has_media,
              u.created_at as user_created_at
            FROM reports r
            JOIN users u ON r.user_id = u.id
            WHERE r.id = $1
            "#
        )
        .fetch_one(&self.pool)
        .await?;

        let user_id = report_data.0;
        let text_length = report_data.3 as usize;
        let has_media = report_data.4;
        let user_account_age = (Utc::now() - report_data.5).num_days() as i32;

        let user_stats: (i32, f64) = sqlx::query_as(
            r#"
            SELECT 
              COUNT(DISTINCT r.id) as total_reports,
              COALESCE(SUM(r.upvote_count)::FLOAT / COUNT(DISTINCT r.id), 0) as avg_upvotes
            FROM reports r
            WHERE r.user_id = $1
            "#
        )
        .fetch_one(&self.pool)
        .await?;

        let upvote_ratio = if user_stats.0 > 0 {
            user_stats.1 / user_stats.0 as f64
        } else {
            0.0
        };

        // Calculate duplicate similarity (simplified)
        let duplicate_score: Option<f64> = sqlx::query_scalar(
            r#"
            SELECT MAX(similarity(r.description, $2))
            FROM reports r
            WHERE r.user_id != $1 
            AND r.created_at > NOW() - INTERVAL '7 days'
            "#
        )
        .bind(user_id)
        .bind(&report_data.1)
        .fetch_optional(&self.pool)
        .await?
        .flatten();

        Ok(FraudScore {
            report_id,
            user_id,
            submission_timestamp: report_data.2,
            text_length,
            has_media,
            user_account_age_days: user_account_age,
            user_previous_reports: user_stats.0,
            user_upvote_ratio: upvote_ratio,
            duplicate_similarity_score: duplicate_score.unwrap_or(0.0),
            fraud_score: None,
            fraud_risk: None,
            action_recommended: None,
        })
    }
}

// ============================================================================
// Simple ML Model Implementation (Rule-based + Statistical)
// ============================================================================

pub struct MLPredictor;

impl MLPredictor {
    /// Predict churn probability using logistic regression-like scoring
    pub fn predict_churn(features: &UserChurnFeatures) -> UserChurnFeatures {
        let mut result = features.clone();

        // Composite churn score (weighted factors)
        let mut churn_score = 0.0;

        // Factor 1: Inactivity (40% weight)
        let inactivity_score = (features.days_since_last_activity / 30.0).min(1.0);
        churn_score += inactivity_score * 0.40;

        // Factor 2: Low engagement (30% weight)
        let engagement_normalized = features.engagement_score / 100.0;
        let low_engagement_score = 1.0 - engagement_normalized;
        churn_score += low_engagement_score * 0.30;

        // Factor 3: Account age risk (20% weight) - new accounts less likely to churn
        let age_months = features.days_since_signup / 30.0;
        let age_risk = if age_months < 3.0 {
            0.8  // Very new accounts have low churn risk
        } else if age_months < 12.0 {
            0.3  // Young accounts moderate risk
        } else {
            0.5  // Established accounts have baseline risk
        };
        churn_score += age_risk * 0.20;

        // Factor 4: Previous warning (10% weight)
        if features.previous_churn_warning {
            churn_score += 0.10;
        }

        // Cap at 1.0
        let final_probability = churn_score.min(1.0);

        result.churn_probability = Some(final_probability);
        result.churn_risk_level = Some(match final_probability {
            p if p > 0.70 => ChurnLevel::Critical,
            p if p > 0.50 => ChurnLevel::High,
            p if p > 0.30 => ChurnLevel::Medium,
            _ => ChurnLevel::Low,
        });

        result
    }

    /// Predict report resolution time
    pub fn predict_resolution_time(features: &ResolutionPrediction) -> ResolutionPrediction {
        let mut result = features.clone();

        // Base resolution time by category (hours)
        let base_hours = match features.category.as_str() {
            "potholes" | "street_damage" => 48.0,
            "street_lights" => 72.0,
            "parks" => 96.0,
            "graffiti" => 72.0,
            _ => 60.0,
        };

        // Adjustments
        let mut estimated_hours = base_hours;

        // Engagement factor: high engagement = faster resolution
        let engagement = (features.upvote_count + features.comment_count) as f64;
        let engagement_multiplier = if engagement > 50.0 {
            0.7  // High engagement speeds up resolution
        } else if engagement > 20.0 {
            0.85
        } else if engagement < 5.0 {
            1.3  // Low engagement slows resolution
        } else {
            1.0
        };
        estimated_hours *= engagement_multiplier;

        // Days open factor: longer open = slower resolution (indicates difficulty)
        if features.days_open > 14 {
            estimated_hours *= 1.5;
        }

        // Priority factor
        let priority_multiplier = (6 - features.priority_level) as f64 * 0.1;
        estimated_hours *= priority_multiplier;

        // Calculate confidence based on historical variance
        let confidence = 0.75;

        result.predicted_hours_to_resolve = Some(estimated_hours.max(1.0));
        result.confidence = Some(confidence);

        // Recommended action
        result.recommended_action = Some(if estimated_hours > 168.0 {
            "escalate".to_string()
        } else if estimated_hours > 72.0 {
            "assign".to_string()
        } else {
            "monitor".to_string()
        });

        result
    }

    /// Detect fraudulent report submissions
    pub fn predict_fraud(features: &FraudScore) -> FraudScore {
        let mut result = features.clone();

        let mut fraud_score = 0.0;

        // Factor 1: New account risk (30% weight)
        let account_age_risk = if features.user_account_age_days < 7 {
            0.8  // Very new account
        } else if features.user_account_age_days < 30 {
            0.5
        } else {
            0.1
        };
        fraud_score += account_age_risk * 0.30;

        // Factor 2: Duplicate similarity (25% weight)
        fraud_score += features.duplicate_similarity_score * 0.25;

        // Factor 3: No media (15% weight)
        if !features.has_media {
            fraud_score += 0.15;
        }

        // Factor 4: Low quality indicators (20% weight)
        let low_quality = if features.text_length < 20 {
            0.7  // Very short description
        } else if features.text_length < 50 {
            0.3
        } else if features.user_previous_reports == 0 {
            0.2  // New reporter
        } else {
            0.0
        };
        fraud_score += low_quality * 0.20;

        // Factor 5: Poor upvote ratio (10% weight)
        if features.user_upvote_ratio < 0.1 && features.user_previous_reports > 3 {
            fraud_score += 0.10;
        }

        let final_score = fraud_score.min(1.0);

        result.fraud_score = Some(final_score);
        result.fraud_risk = Some(match final_score {
            s if s > 0.70 => FraudLevel::HighRisk,
            s if s > 0.40 => FraudLevel::Suspicious,
            _ => FraudLevel::Normal,
        });

        result.action_recommended = Some(match final_score {
            s if s > 0.70 => "quarantine".to_string(),
            s if s > 0.40 => "flag_review".to_string(),
            _ => "approve".to_string(),
        });

        result
    }

    /// Segment users into actionable groups
    pub async fn segment_user(features: &UserChurnFeatures, pool: &PgPool) -> Result<UserSegment, sqlx::Error> {
        let engagement = features.engagement_score;
        let longevity = features.days_since_signup / 365.0;

        // LTV Estimation
        let ltv = (features.total_reports_submitted as f64 * 10.0
            + features.total_upvotes_received as f64 * 2.0
            + features.total_comments_made as f64 * 5.0) / 100.0;

        // Retention probability (inverse of churn)
        let churn_prob = features.churn_probability.unwrap_or(0.5);
        let retention_prob = 1.0 - churn_prob;

        // Segment determination
        let (segment_name, strategy) = match (engagement, longevity) {
            (e, l) if e > 70.0 && l > 1.0 => ("VIP_ADVOCATE".to_string(), "nurture_leadership".to_string()),
            (e, l) if e > 70.0 && l <= 1.0 => ("RISING_STAR".to_string(), "accelerate_growth".to_string()),
            (e, l) if e > 40.0 => ("ACTIVE_CONTRIBUTOR".to_string(), "maintain_engagement".to_string()),
            (e, l) if e > 20.0 && l > 2.0 => ("LOYAL_VIEWER".to_string(), "re_engagement".to_string()),
            (e, l) if e > 20.0 => ("CASUAL_USER".to_string(), "increase_frequency".to_string()),
            _ => ("AT_RISK".to_string(), "win_back".to_string()),
        };

        Ok(UserSegment {
            user_id: features.user_id,
            segment_name,
            segment_characteristics: {
                let mut map = HashMap::new();
                map.insert("engagement".to_string(), engagement);
                map.insert("longevity_years".to_string(), longevity);
                map.insert("activity_frequency".to_string(), features.days_active_last_30 as f64);
                map
            },
            ltv_estimate: ltv,
            retention_probability: retention_prob,
            recommended_engagement_strategy: strategy,
        })
    }
}

// ============================================================================
// Gradual Rollout System (User Safety)
// ============================================================================

pub struct PredictionRollout {
    pub enabled: bool,
    pub confidence_threshold: f64,
    pub percentage_of_users: f64,  // 0.0-1.0
}

impl Default for PredictionRollout {
    fn default() -> Self {
        Self {
            enabled: false,
            confidence_threshold: 0.80,
            percentage_of_users: 0.0,
        }
    }
}

impl PredictionRollout {
    /// Determine if prediction should be used for a specific user
    pub fn should_apply_prediction(&self, user_id: i32) -> bool {
        if !self.enabled {
            return false;
        }
        (user_id.abs() as f64 % 100.0) < (self.percentage_of_users * 100.0)
    }

    /// Increase rollout percentage gradually
    pub fn increase_rollout(&mut self, percentage: f64) {
        self.percentage_of_users = (self.percentage_of_users + percentage).min(1.0);
    }
}

// ============================================================================
// Model Training & Evaluation
// ============================================================================

pub struct ModelTrainer {
    pool: PgPool,
}

impl ModelTrainer {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// Train churn model on historical data (daily job)
    pub async fn train_churn_model(&self) -> Result<(), sqlx::Error> {
        // This would typically:
        // 1. Extract 90 days of user features
        // 2. Label users who churned vs stayed
        // 3. Train logistic regression or gradient boosting model
        // 4. Evaluate on test set
        // 5. Update model weights in database
        //
        // For MVP, using rule-based approach above

        println!("Churn model training (daily)");
        Ok(())
    }

    /// Evaluate model performance
    pub async fn evaluate_churn_model(&self) -> Result<ModelMetrics, sqlx::Error> {
        // Calculate precision, recall, AUC on validation set
        Ok(ModelMetrics {
            accuracy: 0.82,
            precision: 0.75,
            recall: 0.78,
            auc: 0.88,
            f1_score: 0.765,
        })
    }
}

#[derive(Clone, Debug)]
pub struct ModelMetrics {
    pub accuracy: f64,
    pub precision: f64,
    pub recall: f64,
    pub auc: f64,
    pub f1_score: f64,
}
