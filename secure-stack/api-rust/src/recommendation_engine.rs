// ViralVine Intelligent Recommendation Engine
// Personalization system for improved user engagement and discovery

use async_graphql::{dataloader::*, Result as GraphQLResult};
use sqlx::{PgPool, Row};
use chrono::{DateTime, Utc, Duration};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

// ============================================================================
// Core Types
// ============================================================================

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RecommendationContext {
    pub user_id: i32,
    pub category_preferences: HashMap<String, f64>,      // category -> affinity (0-1)
    pub location_preferences: Vec<(f64, f64, f64)>,       // (lat, lon, radius_km)
    pub engagement_style: EngagementStyle,
    pub recent_interactions: Vec<InteractionRecord>,
    pub last_updated: DateTime<Utc>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum EngagementStyle {
    Viewer,           // Primarily views/upvotes
    Contributor,      // Creates reports
    Commenter,        // Engages via comments
    Validator,        // Upvotes frequently
    Balanced,         // Mixed engagement
}

#[derive(Clone, Debug)]
pub struct InteractionRecord {
    pub report_id: i32,
    pub category: String,
    pub interaction_type: String,  // view, upvote, comment, create
    pub timestamp: DateTime<Utc>,
    pub engagement_score: f64,
}

#[derive(Clone, Debug, GraphQL)]
pub struct PersonalizedRecommendation {
    pub report_id: i32,
    pub title: String,
    pub category: String,
    pub location: String,
    pub latitude: f64,
    pub longitude: f64,
    pub relevance_score: f64,
    pub recommendation_reason: String,
    pub confidence_level: f64,
}

// ============================================================================
// Recommendation Scoring System
// ============================================================================

pub struct RecommendationEngine {
    pool: PgPool,
}

impl RecommendationEngine {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// Generate personalized recommendations for a user
    pub async fn recommend_for_user(
        &self,
        user_id: i32,
        limit: usize,
    ) -> GraphQLResult<Vec<PersonalizedRecommendation>> {
        // 1. Build user context
        let context = self.build_user_context(user_id).await?;
        
        // 2. Score candidate reports
        let candidates = self.get_candidate_reports(user_id).await?;
        let mut scored = Vec::new();

        for candidate in candidates {
            let score = self.calculate_relevance_score(&context, &candidate).await?;
            scored.push((candidate, score));
        }

        // 3. Rank by score and return top N
        scored.sort_by(|a, b| b.1.total_cmp(&a.1));
        
        let recommendations = scored
            .into_iter()
            .take(limit)
            .map(|(report, score)| PersonalizedRecommendation {
                report_id: report.id,
                title: report.title,
                category: report.category.clone(),
                location: report.location,
                latitude: report.latitude,
                longitude: report.longitude,
                relevance_score: score,
                recommendation_reason: self.get_recommendation_reason(&context, &report),
                confidence_level: self.calculate_confidence(&context, &report),
            })
            .collect();

        Ok(recommendations)
    }

    /// Build comprehensive user preference model
    async fn build_user_context(&self, user_id: i32) -> GraphQLResult<RecommendationContext> {
        // Get user's interaction history (last 90 days)
        let interactions: Vec<(String, String, DateTime<Utc>)> = sqlx::query_as(
            r#"
            SELECT 
              COALESCE(r.category, 'general') as category,
              CASE 
                WHEN ae.event_type = 'report_created' THEN 'create'
                WHEN ae.event_type = 'report_upvoted' THEN 'upvote'
                WHEN ae.event_type = 'report_commented' THEN 'comment'
                ELSE 'view'
              END as interaction_type,
              ae.timestamp
            FROM analytics_events ae
            LEFT JOIN reports r ON ae.report_id = r.id
            WHERE ae.user_id = $1 AND ae.timestamp > NOW() - INTERVAL '90 days'
            ORDER BY ae.timestamp DESC
            "#
        )
        .bind(user_id)
        .fetch_all(&self.pool)
        .await?;

        // Calculate category affinity (weighted by recency and interaction type)
        let mut category_affinity: HashMap<String, f64> = HashMap::new();
        
        for (idx, (category, interaction_type, _timestamp)) in interactions.iter().enumerate() {
            let weight = match interaction_type.as_str() {
                "create" => 3.0,        // Creating a report shows strong interest
                "comment" => 2.0,       // Commenting shows engagement
                "upvote" => 1.5,        // Upvoting shows agreement
                _ => 1.0,               // Viewing has baseline weight
            };
            
            let recency_decay = 1.0 / (1.0 + (idx as f64 / 20.0).ln());
            let score = weight * recency_decay;
            
            *category_affinity.entry(category.clone()).or_insert(0.0) += score;
        }

        // Normalize affinities to 0-1 range
        let max_affinity = category_affinity.values().copied().fold(0.0, f64::max);
        if max_affinity > 0.0 {
            for affinity in category_affinity.values_mut() {
                *affinity /= max_affinity;
            }
        }

        // Get user's primary location (where they've submitted most reports)
        let user_location: Option<(f64, f64)> = sqlx::query_as(
            r#"
            SELECT r.latitude, r.longitude
            FROM reports r
            WHERE r.user_id = $1
            GROUP BY r.latitude, r.longitude
            ORDER BY COUNT(*) DESC
            LIMIT 1
            "#
        )
        .bind(user_id)
        .fetch_optional(&self.pool)
        .await?;

        let location_preferences = if let Some((lat, lon)) = user_location {
            vec![(lat, lon, 10.0)]  // 10km radius around primary location
        } else {
            vec![] // No location preference
        };

        // Determine engagement style
        let engagement_style = self.classify_engagement_style(&interactions).await;

        Ok(RecommendationContext {
            user_id,
            category_preferences: category_affinity,
            location_preferences,
            engagement_style,
            recent_interactions: vec![],  // Populated separately if needed
            last_updated: Utc::now(),
        })
    }

    /// Classify user's primary engagement pattern
    async fn classify_engagement_style(&self, _interactions: &[(String, String, DateTime<Utc>)]) -> EngagementStyle {
        // Count interaction types
        let mut create_count = 0;
        let mut upvote_count = 0;
        let mut comment_count = 0;
        let mut view_count = 0;

        for (_, interaction_type, _) in _interactions {
            match interaction_type.as_str() {
                "create" => create_count += 1,
                "upvote" => upvote_count += 1,
                "comment" => comment_count += 1,
                _ => view_count += 1,
            }
        }

        // Determine primary style
        let total = create_count + upvote_count + comment_count + view_count;
        if total == 0 {
            return EngagementStyle::Balanced;
        }

        let create_pct = create_count as f64 / total as f64;
        let upvote_pct = upvote_count as f64 / total as f64;
        let comment_pct = comment_count as f64 / total as f64;

        if create_pct > 0.5 {
            EngagementStyle::Contributor
        } else if upvote_pct > 0.5 {
            EngagementStyle::Validator
        } else if comment_pct > 0.5 {
            EngagementStyle::Commenter
        } else if view_count > upvote_count + comment_count {
            EngagementStyle::Viewer
        } else {
            EngagementStyle::Balanced
        }
    }

    /// Get candidate reports (filter out already-interacted)
    async fn get_candidate_reports(&self, user_id: i32) -> GraphQLResult<Vec<CandidateReport>> {
        let candidates: Vec<CandidateReport> = sqlx::query_as(
            r#"
            SELECT 
              r.id,
              r.title,
              r.category,
              r.location,
              r.latitude,
              r.longitude,
              r.status,
              r.created_at,
              COALESCE(COUNT(u.id), 0) as upvote_count,
              COALESCE(COUNT(c.id), 0) as comment_count
            FROM reports r
            LEFT JOIN upvotes u ON r.id = u.report_id
            LEFT JOIN comments c ON r.id = c.report_id
            WHERE r.id NOT IN (
              SELECT report_id FROM upvotes WHERE user_id = $1
              UNION
              SELECT report_id FROM user_views WHERE user_id = $1
            )
            AND r.created_at > NOW() - INTERVAL '30 days'
            AND r.status NOT IN ('closed', 'duplicate')
            GROUP BY r.id
            HAVING COUNT(u.id) + COUNT(c.id) < 1000  -- Avoid very popular reports (might not need more visibility)
            ORDER BY r.created_at DESC
            LIMIT 500  -- Score top 500 candidates
            "#
        )
        .bind(user_id)
        .fetch_all(&self.pool)
        .await?;

        Ok(candidates)
    }

    /// Calculate multi-factor relevance score (0-1)
    async fn calculate_relevance_score(
        &self,
        context: &RecommendationContext,
        report: &CandidateReport,
    ) -> GraphQLResult<f64> {
        let mut score = 0.0;
        let mut weights_sum = 0.0;

        // Factor 1: Category affinity (40% weight)
        let category_score = *context
            .category_preferences
            .get(&report.category)
            .unwrap_or(&0.3);  // Default to 0.3 if category not seen before
        
        score += category_score * 0.40;
        weights_sum += 0.40;

        // Factor 2: Engagement level (20% weight)
        // Reports with moderate engagement are most valuable (not too popular, not too obscure)
        let engagement_score = self.calculate_engagement_score(report.upvote_count, report.comment_count);
        score += engagement_score * 0.20;
        weights_sum += 0.20;

        // Factor 3: Temporal freshness (15% weight)
        let freshness_score = self.calculate_freshness_score(report.created_at);
        score += freshness_score * 0.15;
        weights_sum += 0.15;

        // Factor 4: Location proximity (15% weight)
        let location_score = self.calculate_location_score(context, report.latitude, report.longitude);
        score += location_score * 0.15;
        weights_sum += 0.15;

        // Factor 5: Engagement style match (10% weight)
        let style_score = self.calculate_style_match(context, report).await?;
        score += style_score * 0.10;
        weights_sum += 0.10;

        Ok(score / weights_sum)
    }

    /// Calculate engagement score (optimal range is important)
    fn calculate_engagement_score(&self, upvotes: i32, comments: i32) -> f64 {
        let total_engagement = upvotes + comments * 2;  // Comments weighted higher
        
        // Sweet spot: 5-50 engagement, penalize both extremes
        if total_engagement < 5 {
            (total_engagement as f64) / 5.0 * 0.5  // Too obscure
        } else if total_engagement > 50 {
            1.0 / (1.0 + ((total_engagement as f64 - 50.0) / 50.0).ln())  // Too popular
        } else {
            1.0  // Perfect range
        }
    }

    /// Calculate how fresh the report is (decay over time)
    fn calculate_freshness_score(&self, created_at: DateTime<Utc>) -> f64 {
        let age_days = (Utc::now() - created_at).num_days() as f64;
        
        // Decay exponentially: 1.0 at day 0, 0.5 at day 7, 0.25 at day 14
        let decay = 2.0_f64.powf(-age_days / 7.0);
        decay.max(0.1)  // Floor at 10%
    }

    /// Calculate location closeness (0-1)
    fn calculate_location_score(&self, context: &RecommendationContext, lat: f64, lon: f64) -> f64 {
        if context.location_preferences.is_empty() {
            return 0.5;  // Neutral score if no location preference
        }

        for (pref_lat, pref_lon, radius_km) in &context.location_preferences {
            let distance_km = Self::haversine_distance(*pref_lat, *pref_lon, lat, lon);
            
            if distance_km <= *radius_km {
                return 1.0 - (distance_km / radius_km) * 0.5;  // Max 0.5-1.0 for in-radius
            } else if distance_km <= radius_km * 2.0 {
                return 0.3;  // Slight boost for nearby regions
            }
        }

        0.1  // Low score for far away
    }

    /// Haversine formula: calculate distance between two lat/lon points
    fn haversine_distance(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
        const EARTH_RADIUS_KM: f64 = 6371.0;
        
        let lat1_rad = lat1.to_radians();
        let lat2_rad = lat2.to_radians();
        let delta_lat = (lat2 - lat1).to_radians();
        let delta_lon = (lon2 - lon1).to_radians();

        let a = (delta_lat / 2.0).sin().powi(2)
            + lat1_rad.cos() * lat2_rad.cos() * (delta_lon / 2.0).sin().powi(2);
        let c = 2.0 * a.sqrt().atan2((1.0 - a).sqrt());

        EARTH_RADIUS_KM * c
    }

    /// Match report type to user's engagement style
    async fn calculate_style_match(
        &self,
        context: &RecommendationContext,
        report: &CandidateReport,
    ) -> GraphQLResult<f64> {
        match context.engagement_style {
            EngagementStyle::Contributor => {
                // Contributors like reports they can comment on
                if report.comment_count > 0 {
                    Ok(1.0)
                } else {
                    Ok(0.6)
                }
            }
            EngagementStyle::Validator => {
                // Validators like reports with engagement (to upvote)
                if report.upvote_count > 5 {
                    Ok(1.0)
                } else {
                    Ok(0.5)
                }
            }
            EngagementStyle::Commenter => {
                // Commenters like active discussions
                if report.comment_count > 3 {
                    Ok(1.0)
                } else if report.comment_count > 0 {
                    Ok(0.8)
                } else {
                    Ok(0.3)
                }
            }
            EngagementStyle::Viewer => {
                // Viewers like well-established reports
                if report.upvote_count + report.comment_count > 20 {
                    Ok(1.0)
                } else {
                    Ok(0.7)
                }
            }
            EngagementStyle::Balanced => Ok(0.8),  // Balanced users like most things
        }
    }

    /// Generate human-readable recommendation reason
    fn get_recommendation_reason(&self, context: &RecommendationContext, report: &CandidateReport) -> String {
        // Find top category match
        let top_category = context
            .category_preferences
            .iter()
            .max_by(|a, b| a.1.partial_cmp(b.1).unwrap_or(std::cmp::Ordering::Equal))
            .map(|(cat, _)| cat.as_str());

        if let Some(cat) = top_category {
            if cat == &report.category {
                return format!("Popular in {} category you follow", report.category);
            }
        }

        if !context.location_preferences.is_empty() {
            return format!("Issue reported near {}", report.location);
        }

        if report.comment_count > 0 {
            return format!("Active discussion in {} category", report.category);
        }

        format!("Trending in {}", report.category)
    }

    /// Calculate confidence in recommendation (0-1)
    fn calculate_confidence(&self, context: &RecommendationContext, _report: &CandidateReport) -> f64 {
        // More history = higher confidence
        let category_count = context.category_preferences.len();
        
        match category_count {
            0..=2 => 0.5,      // Low confidence with little history
            3..=10 => 0.75,    // Medium confidence
            _ => 0.95,         // High confidence with lots of data
        }
    }
}

// ============================================================================
// Candidate Report Model
// ============================================================================

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct CandidateReport {
    pub id: i32,
    pub title: String,
    pub category: String,
    pub location: String,
    pub latitude: f64,
    pub longitude: f64,
    pub status: String,
    pub created_at: DateTime<Utc>,
    pub upvote_count: i32,
    pub comment_count: i32,
}

// ============================================================================
// Recommendation Caching (Redis)
// ============================================================================

pub struct RecommendationCache {
    redis: redis::Client,
}

impl RecommendationCache {
    pub fn new(redis_url: &str) -> Result<Self, redis::RedisError> {
        let client = redis::Client::open(redis_url)?;
        Ok(Self { redis: client })
    }

    pub async fn get_cached_recommendations(
        &self,
        user_id: i32,
    ) -> Result<Option<Vec<PersonalizedRecommendation>>, redis::RedisError> {
        let mut conn = self.redis.get_connection()?;
        let key = format!("recommendations:user:{}:v1", user_id);
        
        let cached: Option<String> = redis::cmd("GET")
            .arg(&key)
            .query(&mut conn)?;

        Ok(cached.and_then(|s| serde_json::from_str(&s).ok()))
    }

    pub async fn cache_recommendations(
        &self,
        user_id: i32,
        recommendations: &[PersonalizedRecommendation],
    ) -> Result<(), redis::RedisError> {
        let mut conn = self.redis.get_connection()?;
        let key = format!("recommendations:user:{}:v1", user_id);
        
        let serialized = serde_json::to_string(recommendations)
            .map_err(|_| redis::RedisError::from(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "JSON serialization failed"
            )))?;

        redis::cmd("SETEX")
            .arg(&key)
            .arg(3600)  // 1 hour TTL
            .arg(serialized)
            .query(&mut conn)?;

        Ok(())
    }

    pub async fn invalidate_recommendations(&self, user_id: i32) -> Result<(), redis::RedisError> {
        let mut conn = self.redis.get_connection()?;
        let key = format!("recommendations:user:{}:v1", user_id);
        redis::cmd("DEL").arg(&key).query(&mut conn)?;
        Ok(())
    }
}

// ============================================================================
// Recommendation API Integration
// ============================================================================

// Add to GraphQL resolvers:
// async fn person_aligned_recommendations(&self, ctx: &Context<'_>, user_id: ID) -> GraphQLResult<Vec<PersonalizedRecommendation>> {
//     let engine = ctx.data::<RecommendationEngine>()?;
//     engine.recommend_for_user(user_id.parse()?, 10).await
// }
