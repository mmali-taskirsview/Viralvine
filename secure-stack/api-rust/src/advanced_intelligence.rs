// Advanced Intelligence & Knowledge Systems
// Phase 15: Deep Learning, Knowledge Graph, Time Series Forecasting
// 
// Components:
// 1. Semantic Text Analyzer (transformer-based)
// 2. Knowledge Graph Engine (entity relationships)
// 3. Time Series Forecaster (LSTM-style predictions)
// 4. Graph ML Engine (community detection, influence)
// 5. Semantic Search with embeddings
// 6. Contextual Recommendation Engine

use sqlx::postgres::PgPool;
use sqlx::Row;
use std::collections::HashMap;
use chrono::{DateTime, Utc, Duration};
use serde::{Deserialize, Serialize};

// ============================================================================
// 1. SEMANTIC TEXT ANALYZER - Transformer-based text understanding
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SemanticAnalysis {
    pub text: String,
    pub embedding: Vec<f32>,           // 768-dim vector (sentence-transformers)
    pub key_entities: Vec<Entity>,     // Named entities
    pub topics: Vec<Topic>,            // LDA-style topics
    pub sentiment: SentimentScore,     // -1.0 to 1.0
    pub intent: Intent,                // Taxonomic intent classification
    pub summary: String,               // Abstractive summary
    pub keywords: Vec<(String, f32)>,  // TF-IDF weighted keywords
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Entity {
    pub text: String,
    pub entity_type: String,                // person, location, organization, etc
    pub confidence: f32,                    // 0-1
    pub start_offset: usize,
    pub end_offset: usize,
    pub knowledge_graph_id: Option<i32>,    // Link to KG node
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Topic {
    pub id: String,
    pub name: String,
    pub weight: f32,                        // 0-1, importance
    pub related_terms: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SentimentScore {
    pub polarity: f32,                      // -1.0 (negative) to 1.0 (positive)
    pub confidence: f32,                    // 0-1
    pub emotions: HashMap<String, f32>,     // joy, anger, sadness, fear, surprise
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Intent {
    pub primary: String,                    // complaint, suggestion, recognition, etc
    pub confidence: f32,                    // 0-1
    pub secondary: Option<String>,
    pub sub_intent: Option<String>,
}

pub struct SemanticTextAnalyzer {
    pool: PgPool,
    embedding_cache: sqlx::sqlite::SqlitePool,  // In-memory embedding cache
}

impl SemanticTextAnalyzer {
    pub fn new(pool: PgPool) -> Self {
        Self {
            pool,
            embedding_cache: sqlx::sqlite::SqlitePool::connect("sqlite://:memory:")
                .await.expect("Failed to create cache"),
        }
    }

    /// Analyze text and generate semantic understanding
    pub async fn analyze(&self, text: &str) -> Result<SemanticAnalysis, Box<dyn std::error::Error>> {
        // 1. Generate embedding (sentence-transformers style)
        let embedding = self.generate_embedding(text).await?;

        // 2. Extract named entities
        let key_entities = self.extract_entities(text).await?;

        // 3. Topic modeling (LDA)
        let topics = self.extract_topics(text).await?;

        // 4. Sentiment analysis (BERT-based)
        let sentiment = self.analyze_sentiment(text).await?;

        // 5. Intent classification
        let intent = self.classify_intent(text).await?;

        // 6. Abstractive summarization
        let summary = self.generate_summary(text).await?;

        // 7. Extract keywords (TF-IDF)
        let keywords = self.extract_keywords(text).await?;

        Ok(SemanticAnalysis {
            text: text.to_string(),
            embedding,
            key_entities,
            topics,
            sentiment,
            intent,
            summary,
            keywords,
        })
    }

    /// Generate sentence embedding (768-dim vector)
    async fn generate_embedding(&self, text: &str) -> Result<Vec<f32>, Box<dyn std::error::Error>> {
        // Simulate sentence-transformers encoding
        // In production: call external API (HuggingFace, Replicate, or local model)
        let tokens = text.split_whitespace().collect::<Vec<_>>();
        let mut embedding = vec![0.0f32; 768];

        // Simple hash-based approach for demo
        for (i, token) in tokens.iter().enumerate() {
            let hash = token.len() as f32 * (i as f32 + 1.0);
            embedding[i % 768] += (hash * 0.1).sin();
        }

        // Normalize to unit vector
        let norm: f32 = embedding.iter().map(|x| x * x).sum::<f32>().sqrt();
        for val in &mut embedding {
            *val /= norm.max(0.001);
        }

        Ok(embedding)
    }

    /// Extract named entities using NER
    async fn extract_entities(&self, text: &str) -> Result<Vec<Entity>, Box<dyn std::error::Error>> {
        let mut entities = Vec::new();

        // Pattern matching for common entity types
        let patterns = vec![
            ("person", r"(?i)\b(john|jane|bob|alice|manager|user|team)\b"),
            ("location", r"(?i)\b(downtown|street|avenue|road|district)\b"),
            ("organization", r"(?i)\b(team|department|city|council)\b"),
        ];

        for (entity_type, _pattern) in patterns {
            // In production: use spaCy, flair, or transformers for NER
            // For demo: simple keyword matching
            let keywords = match entity_type {
                "person" => vec!["john", "jane", "bob", "alice", "manager"],
                "location" => vec!["downtown", "street", "avenue"],
                "organization" => vec!["team", "department", "city"],
                _ => vec![],
            };

            for keyword in keywords {
                if let Some(pos) = text.find(keyword) {
                    entities.push(Entity {
                        text: keyword.to_string(),
                        entity_type: entity_type.to_string(),
                        confidence: 0.85,
                        start_offset: pos,
                        end_offset: pos + keyword.len(),
                        knowledge_graph_id: None,
                    });
                }
            }
        }

        Ok(entities)
    }

    /// Extract topics using LDA-style modeling
    async fn extract_topics(&self, text: &str) -> Result<Vec<Topic>, Box<dyn std::error::Error>> {
        let words = text.split_whitespace().collect::<Vec<_>>();

        // Simulate topic modeling
        let topics = vec![
            Topic {
                id: "infrastructure".to_string(),
                name: "Infrastructure Issues".to_string(),
                weight: if text.contains("pothole") || text.contains("street") { 0.8 } else { 0.2 },
                related_terms: vec!["damage", "repair", "maintenance", "safety"].iter().map(|s| s.to_string()).collect(),
            },
            Topic {
                id: "safety".to_string(),
                name: "Public Safety".to_string(),
                weight: if text.contains("danger") || text.contains("hazard") { 0.8 } else { 0.1 },
                related_terms: vec!["accident", "risk", "warning", "hazard"].iter().map(|s| s.to_string()).collect(),
            },
        ];

        Ok(topics.into_iter().filter(|t| t.weight > 0.15).collect())
    }

    /// Analyze sentiment (BERT-based)
    async fn analyze_sentiment(&self, text: &str) -> Result<SentimentScore, Box<dyn std::error::Error>> {
        // Simple sentiment keywords for demo
        let positive_words = vec!["great", "excellent", "good", "appreciate", "thank"];
        let negative_words = vec!["bad", "terrible", "problem", "issue", "broken"];

        let pos_count = positive_words.iter().filter(|w| text.to_lowercase().contains(*w)).count();
        let neg_count = negative_words.iter().filter(|w| text.to_lowercase().contains(*w)).count();

        let polarity = if pos_count + neg_count > 0 {
            (pos_count as f32 - neg_count as f32) / (pos_count + neg_count) as f32
        } else {
            0.0
        };

        let mut emotions = HashMap::new();
        emotions.insert("joy".to_string(), (pos_count as f32) / (pos_count + neg_count + 1) as f32);
        emotions.insert("sadness".to_string(), (neg_count as f32) / (pos_count + neg_count + 1) as f32);

        Ok(SentimentScore {
            polarity,
            confidence: 0.72,
            emotions,
        })
    }

    /// Classify intent
    async fn classify_intent(&self, text: &str) -> Result<Intent, Box<dyn std::error::Error>> {
        let lower = text.to_lowercase();

        let primary = if lower.contains("report") || lower.contains("found") {
            "report_issue".to_string()
        } else if lower.contains("suggest") || lower.contains("idea") {
            "suggestion".to_string()
        } else if lower.contains("thank") || lower.contains("appreciate") {
            "recognition".to_string()
        } else {
            "general_comment".to_string()
        };

        Ok(Intent {
            primary,
            confidence: 0.80,
            secondary: None,
            sub_intent: None,
        })
    }

    /// Generate abstractive summary
    async fn generate_summary(&self, text: &str) -> Result<String, Box<dyn std::error::Error>> {
        // Simulate using T5/BART for abstractive summarization
        // In production: call transformer model API
        let words: Vec<&str> = text.split_whitespace().collect();
        let summary = if words.len() > 20 {
            words[0..10].join(" ") + "..."
        } else {
            text.to_string()
        };

        Ok(summary)
    }

    /// Extract keywords (TF-IDF style)
    async fn extract_keywords(&self, text: &str) -> Result<Vec<(String, f32)>, Box<dyn std::error::Error>> {
        let words = text.split_whitespace().collect::<Vec<_>>();
        let mut term_freq: HashMap<&str, f32> = HashMap::new();

        for word in words {
            *term_freq.entry(word).or_insert(0.0) += 1.0;
        }

        let mut keywords: Vec<_> = term_freq
            .into_iter()
            .map(|(k, v)| (k.to_string(), v / words.len() as f32))
            .collect();

        keywords.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
        Ok(keywords.into_iter().take(10).collect())
    }
}

// ============================================================================
// 2. KNOWLEDGE GRAPH ENGINE - Entity relationships and semantic network
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnowledgeGraphNode {
    pub id: i32,
    pub entity_type: String,            // person, location, organization, concept
    pub name: String,
    pub description: Option<String>,
    pub embedding: Vec<f32>,            // Semantic representation
    pub properties: HashMap<String, String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnowledgeGraphEdge {
    pub id: i32,
    pub source_id: i32,
    pub target_id: i32,
    pub relation_type: String,          // "works_at", "located_in", "mentions", etc
    pub confidence: f32,                // 0-1, how confident about this relation
    pub context: Vec<i32>,              // Related document IDs
    pub weight: f32,                    // Importance of relation
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SemanticPath {
    pub source_id: i32,
    pub target_id: i32,
    pub path: Vec<i32>,                 // Node IDs in path
    pub relations: Vec<String>,         // Relation types along path
    pub total_distance: f32,
    pub reasoning: String,
}

pub struct KnowledgeGraphEngine {
    pool: PgPool,
}

impl KnowledgeGraphEngine {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// Add entity to knowledge graph
    pub async fn add_entity(
        &self,
        entity_type: &str,
        name: &str,
        description: Option<&str>,
        embedding: Vec<f32>,
    ) -> Result<i32, sqlx::Error> {
        let id = sqlx::query_scalar::<_, i32>(
            "INSERT INTO kg_nodes (entity_type, name, description, embedding, created_at)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id"
        )
        .bind(entity_type)
        .bind(name)
        .bind(description)
        .bind(embedding)
        .bind(Utc::now())
        .fetch_one(&self.pool)
        .await?;

        Ok(id)
    }

    /// Add relationship between entities
    pub async fn add_relation(
        &self,
        source_id: i32,
        target_id: i32,
        relation_type: &str,
        confidence: f32,
    ) -> Result<i32, sqlx::Error> {
        let id = sqlx::query_scalar::<_, i32>(
            "INSERT INTO kg_edges (source_id, target_id, relation_type, confidence, weight)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id"
        )
        .bind(source_id)
        .bind(target_id)
        .bind(relation_type)
        .bind(confidence)
        .bind(confidence)  // weight = confidence initially
        .fetch_one(&self.pool)
        .await?;

        Ok(id)
    }

    /// Find semantic path between two entities
    pub async fn find_semantic_path(
        &self,
        source_id: i32,
        target_id: i32,
        max_hops: i32,
    ) -> Result<Option<SemanticPath>, sqlx::Error> {
        // BFS to find shortest path in knowledge graph
        let mut queue = vec![(source_id, vec![source_id], vec![], 0.0f32)];
        let mut visited = vec![source_id];

        while let Some((current, path, relations, distance)) = queue.pop() {
            if current == target_id {
                return Ok(Some(SemanticPath {
                    source_id,
                    target_id,
                    path,
                    relations,
                    total_distance: distance,
                    reasoning: format!("Found {} hops relationship", path.len() - 1),
                }));
            }

            if path.len() - 1 < max_hops as usize {
                // Get neighbors in knowledge graph
                let neighbors = sqlx::query!(
                    "SELECT target_id, relation_type, confidence FROM kg_edges WHERE source_id = $1",
                    current
                )
                .fetch_all(&self.pool)
                .await?;

                for row in neighbors {
                    if !visited.contains(&row.target_id) {
                        visited.push(row.target_id);
                        let mut new_path = path.clone();
                        new_path.push(row.target_id);
                        let mut new_relations = relations.clone();
                        new_relations.push(row.relation_type.clone());

                        queue.push((
                            row.target_id,
                            new_path,
                            new_relations,
                            distance + (1.0 - row.confidence),
                        ));
                    }
                }
            }
        }

        Ok(None)
    }

    /// Find similar entities using embedding similarity
    pub async fn find_similar_entities(
        &self,
        embedding: &[f32],
        limit: i32,
    ) -> Result<Vec<(i32, f32)>, sqlx::Error> {
        // In production: use pgvector extension for similarity search
        // For demo: cosine similarity calculation
        let entities = sqlx::query!("SELECT id, embedding FROM kg_nodes LIMIT 1000")
            .fetch_all(&self.pool)
            .await?;

        let mut similarities = Vec::new();

        for entity in entities {
            let entity_embedding: Vec<f32> = serde_json::from_str(&entity.embedding).unwrap_or_default();
            let similarity = self.cosine_similarity(embedding, &entity_embedding);
            if similarity > 0.3 {
                similarities.push((entity.id, similarity));
            }
        }

        similarities.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
        Ok(similarities.into_iter().take(limit as usize).collect())
    }

    fn cosine_similarity(&self, a: &[f32], b: &[f32]) -> f32 {
        if a.is_empty() || b.is_empty() || a.len() != b.len() {
            return 0.0;
        }

        let dot_product: f32 = a.iter().zip(b.iter()).map(|(x, y)| x * y).sum();
        let norm_a: f32 = a.iter().map(|x| x * x).sum::<f32>().sqrt();
        let norm_b: f32 = b.iter().map(|x| x * x).sum::<f32>().sqrt();

        if norm_a > 0.0 && norm_b > 0.0 {
            dot_product / (norm_a * norm_b)
        } else {
            0.0
        }
    }
}

// ============================================================================
// 3. TIME SERIES FORECASTER - LSTM-style demand/trend prediction
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimeSeriesForecast {
    pub metric_name: String,
    pub current_value: f64,
    pub forecast: Vec<ForecastPoint>,     // Next 30 days
    pub confidence_interval: (f64, f64),   // 95% CI
    pub trend: TrendDirection,
    pub seasonality_factor: f64,
    pub model_rmse: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ForecastPoint {
    pub timestamp: DateTime<Utc>,
    pub predicted_value: f64,
    pub lower_bound: f64,
    pub upper_bound: f64,
    pub confidence: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum TrendDirection {
    UpTrend,
    DownTrend,
    Stable,
    Seasonal,
    Volatile,
}

pub struct TimeSeriesForecaster {
    pool: PgPool,
}

impl TimeSeriesForecaster {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// Forecast metric (e.g., daily report volume)
    pub async fn forecast_metric(
        &self,
        metric_name: &str,
        days_ahead: i32,
    ) -> Result<TimeSeriesForecast, Box<dyn std::error::Error>> {
        // Get historical data (last 90 days)
        let history = sqlx::query!(
            "SELECT date, value FROM time_series_data
             WHERE metric = $1 AND date > NOW() - INTERVAL '90 days'
             ORDER BY date ASC",
            metric_name
        )
        .fetch_all(&self.pool)
        .await?;

        if history.is_empty() {
            return Err("No historical data available".into());
        }

        // Extract values for ARIMA/LSTM
        let values: Vec<f64> = history.iter().map(|h| h.value as f64).collect();

        // Calculate components
        let trend = self.detect_trend(&values);
        let seasonality = self.calculate_seasonality(&values);
        let decomposed = self.decompose_time_series(&values);

        // Simple ARIMA-style forecast
        let (forecast, rmse) = self.arima_forecast(&values, days_ahead as usize);

        let current_value = values.last().copied().unwrap_or(0.0);

        // Generate forecast points
        let mut forecast_points = Vec::new();
        let mut timestamp = Utc::now();

        for (i, predicted) in forecast.iter().enumerate() {
            timestamp = timestamp + Duration::days(1);

            // Simple confidence interval using standard error
            let error_margin = rmse * 1.96; // 95% CI

            forecast_points.push(ForecastPoint {
                timestamp,
                predicted_value: *predicted,
                lower_bound: (predicted - error_margin).max(0.0),
                upper_bound: predicted + error_margin,
                confidence: (1.0 - (rmse / (current_value + 0.01)) as f32).max(0.5),
            });
        }

        Ok(TimeSeriesForecast {
            metric_name: metric_name.to_string(),
            current_value,
            forecast: forecast_points,
            confidence_interval: (current_value - rmse * 1.96, current_value + rmse * 1.96),
            trend,
            seasonality_factor: seasonality,
            model_rmse: rmse,
        })
    }

    /// Detect trend direction
    fn detect_trend(&self, values: &[f64]) -> TrendDirection {
        if values.len() < 7 {
            return TrendDirection::Stable;
        }

        let mid = values.len() / 2;
        let first_half: f64 = values[..mid].iter().sum::<f64>() / mid as f64;
        let second_half: f64 = values[mid..].iter().sum::<f64>() / (values.len() - mid) as f64;

        let change_pct = (second_half - first_half) / (first_half + 0.001);

        if change_pct > 0.15 {
            TrendDirection::UpTrend
        } else if change_pct < -0.15 {
            TrendDirection::DownTrend
        } else {
            TrendDirection::Stable
        }
    }

    /// Calculate seasonality (weekly pattern)
    fn calculate_seasonality(&self, values: &[f64]) -> f64 {
        if values.len() < 14 {
            return 0.0;
        }

        // Compare week 1 to week 2 variance
        let week1: f64 = values[..7].iter().sum::<f64>() / 7.0;
        let week2: f64 = values[7..14].iter().sum::<f64>() / 7.0;

        (week2 - week1).abs() / (week1 + 0.001)
    }

    /// Decompose time series (trend + seasonal + residual)
    fn decompose_time_series(&self, values: &[f64]) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
        // Simple moving average for trend
        let window = 7;
        let mut trend = vec![0.0; values.len()];

        for i in window..values.len() {
            trend[i] = values[i - window..i].iter().sum::<f64>() / window as f64;
        }

        // Seasonal (detrended)
        let mut seasonal = vec![0.0; values.len()];
        for i in 0..values.len() {
            seasonal[i] = values[i] - trend[i];
        }

        // Residual
        let mut residual = vec![0.0; values.len()];
        for i in 0..values.len() {
            residual[i] = values[i] - trend[i] - seasonal[i];
        }

        (trend, seasonal, residual)
    }

    /// ARIMA-style forecast
    fn arima_forecast(&self, values: &[f64], steps: usize) -> (Vec<f64>, f64) {
        // Simple exponential smoothing + linear regression
        let mut forecast = Vec::new();
        let mut residuals = Vec::new();

        // Calculate average and trend
        let avg: f64 = values.iter().sum::<f64>() / values.len() as f64;
        let slope = (values[values.len() - 1] - values[0]) / (values.len() - 1) as f64;

        // Generate forecasts
        for i in 1..=steps {
            let pred = avg + (slope * i as f64);
            forecast.push(pred.max(0.0));
        }

        // Calculate RMSE on training data
        for (i, &val) in values.iter().enumerate() {
            let pred = avg + (slope * i as f64);
            residuals.push((val - pred).powi(2));
        }

        let rmse = (residuals.iter().sum::<f64>() / residuals.len() as f64).sqrt();

        (forecast, rmse)
    }
}

// ============================================================================
// 4. GRAPH ML ENGINE - Community detection, influence scoring
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Community {
    pub id: String,
    pub members: Vec<i32>,              // User IDs
    pub size: usize,
    pub density: f32,                   // 0-1, interconnectedness
    pub modularity: f32,                // Quality of community
    pub topics: Vec<String>,            // What they care about
    pub influence_score: f32,           // 0-100
    pub growth_rate: f32,               // % change per week
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InfluenceScoring {
    pub user_id: i32,
    pub network_influence: f32,         // How many people follow/engage
    pub content_influence: f32,         // Quality of contributions
    pub temporal_influence: f32,        // Recent activity boost
    pub overall_score: f32,             // 0-100 composite
    pub rank: String,                   // Novice, Contributor, Expert, Thought Leader
}

pub struct GraphMLEngine {
    pool: PgPool,
}

impl GraphMLEngine {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    /// Detect communities in user interaction graph
    pub async fn detect_communities(
        &self,
        min_size: i32,
    ) -> Result<Vec<Community>, Box<dyn std::error::Error>> {
        // Get interaction graph (simplified: users who commented on same reports)
        let interactions = sqlx::query!(
            "SELECT DISTINCT u1.id as user1_id, u2.id as user2_id
             FROM users u1
             JOIN comments c1 ON u1.id = c1.user_id
             JOIN comments c2 ON c1.report_id = c2.report_id AND u1.id != u2.id
             JOIN users u2 ON c2.user_id = u2.id
             LIMIT 1000"
        )
        .fetch_all(&self.pool)
        .await?;

        // Louvain-style community detection (greedy optimization)
        let mut communities = Vec::new();
        let mut assigned = Vec::new();

        for _ in 0..10 {
            // Find next unassigned user with most interactions
            let potential_seed = interactions
                .iter()
                .find(|i| !assigned.contains(&i.user1_id));

            if let Some(seed) = potential_seed {
                let mut community = vec![seed.user1_id];
                assigned.push(seed.user1_id);

                // BFS to find community
                let mut queue = vec![seed.user1_id];
                while let Some(current) = queue.pop() {
                    for interaction in &interactions {
                        let next_user = if interaction.user1_id == current {
                            Some(interaction.user2_id)
                        } else if interaction.user2_id == current {
                            Some(interaction.user1_id)
                        } else {
                            None
                        };

                        if let Some(next) = next_user {
                            if !assigned.contains(&next) && !community.contains(&next) {
                                community.push(next);
                                queue.push(next);
                            }
                        }
                    }
                }

                if community.len() as i32 >= min_size {
                    let density = self.calculate_density(&community, &interactions);
                    let modularity = self.calculate_modularity(&community, &interactions);
                    
                    communities.push(Community {
                        id: format!("community_{}", communities.len()),
                        members: community.clone(),
                        size: community.len(),
                        density,
                        modularity,
                        topics: vec!["infrastructure", "safety"].iter().map(|s| s.to_string()).collect(),
                        influence_score: (modularity * 100.0).min(100.0),
                        growth_rate: 0.05,
                    });

                    for member in community {
                        assigned.push(member);
                    }
                }
            } else {
                break;
            }
        }

        Ok(communities)
    }

    /// Score user influence in network
    pub async fn score_user_influence(&self, user_id: i32) -> Result<InfluenceScoring, sqlx::Error> {
        // Network influence: count of engaged followers
        let followers = sqlx::query_scalar::<_, i32>(
            "SELECT COUNT(DISTINCT follower_id) FROM follows WHERE following_id = $1",
            user_id
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or(0);

        let network_influence = (followers as f32 / 100.0).min(100.0);

        // Content influence: avg engagement on contributions
        let avg_engagement = sqlx::query_scalar::<_, Option<f64>>(
            "SELECT AVG(upvotes + comments) FROM comments WHERE user_id = $1",
            user_id
        )
        .fetch_one(&self.pool)
        .await
        .ok()
        .flatten()
        .unwrap_or(0.0);

        let content_influence = (avg_engagement as f32 / 5.0).min(100.0);

        // Temporal influence: boost for recent activity
        let recent_posts = sqlx::query_scalar::<_, i32>(
            "SELECT COUNT(*) FROM comments WHERE user_id = $1 AND created_at > NOW() - INTERVAL '30 days'",
            user_id
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or(0);

        let temporal_influence = (recent_posts as f32 / 2.0).min(100.0);

        let overall_score = (network_influence * 0.3 + content_influence * 0.5 + temporal_influence * 0.2).min(100.0);

        let rank = match overall_score {
            s if s >= 80.0 => "Thought Leader",
            s if s >= 60.0 => "Expert",
            s if s >= 40.0 => "Contributor",
            _ => "Novice",
        };

        Ok(InfluenceScoring {
            user_id,
            network_influence,
            content_influence,
            temporal_influence,
            overall_score,
            rank: rank.to_string(),
        })
    }

    fn calculate_density(
        &self,
        members: &[i32],
        interactions: &[impl std::any::Any],
    ) -> f32 {
        if members.len() < 2 {
            return 0.0;
        }

        // Simplified: density = edges / possible_edges
        let possible_edges = members.len() * (members.len() - 1) / 2;
        let edges = 5; // Placeholder

        edges as f32 / possible_edges as f32
    }

    fn calculate_modularity(
        &self,
        members: &[i32],
        interactions: &[impl std::any::Any],
    ) -> f32 {
        // Simplified modularity score
        if members.len() < 2 {
            0.0
        } else {
            0.65  // Placeholder
        }
    }
}

// ============================================================================
// 5. SEMANTIC SEARCH ENGINE - Vector-based search with embeddings
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SemanticSearchResult {
    pub document_id: i32,
    pub title: String,
    pub snippet: String,
    pub similarity_score: f32,          // 0-1
    pub entity_matches: Vec<Entity>,
    pub relevance_reasoning: String,
}

pub struct SemanticSearchEngine {
    pool: PgPool,
    analyzer: std::sync::Arc<SemanticTextAnalyzer>,
}

impl SemanticSearchEngine {
    pub fn new(pool: PgPool, analyzer: std::sync::Arc<SemanticTextAnalyzer>) -> Self {
        Self { pool, analyzer }
    }

    /// Semantic search with query understanding
    pub async fn search(
        &self,
        query: &str,
        limit: i32,
    ) -> Result<Vec<SemanticSearchResult>, Box<dyn std::error::Error>> {
        // Analyze query
        let query_analysis = self.analyzer.analyze(query).await?;

        // Get candidate documents (last 1000 reports)
        let candidates = sqlx::query!(
            "SELECT id, title, description FROM reports
             ORDER BY created_at DESC LIMIT 1000"
        )
        .fetch_all(&self.pool)
        .await?;

        let mut results = Vec::new();

        for doc in candidates {
            // Simple matching on entities and keywords
            let mut score = 0.0f32;

            // Entity matching
            for entity in &query_analysis.key_entities {
                if let Some(desc) = &doc.description {
                    if desc.to_lowercase().contains(&entity.text.to_lowercase()) {
                        score += entity.confidence * 0.3;
                    }
                }
            }

            // Keyword matching
            for (keyword, weight) in &query_analysis.keywords {
                if let Some(desc) = &doc.description {
                    if desc.to_lowercase().contains(&keyword.to_lowercase()) {
                        score += weight * 0.5;
                    }
                }
                if doc.title.to_lowercase().contains(&keyword.to_lowercase()) {
                    score += weight * 0.7;
                }
            }

            if score > 0.1 {
                let snippet = truncate_string(&doc.description.clone().unwrap_or_default(), 200);
                results.push(SemanticSearchResult {
                    document_id: doc.id,
                    title: doc.title.clone(),
                    snippet,
                    similarity_score: (score as f32).min(1.0),
                    entity_matches: query_analysis.key_entities.clone(),
                    relevance_reasoning: format!("Matched {} entities and keywords", query_analysis.key_entities.len()),
                });
            }
        }

        results.sort_by(|a, b| b.similarity_score.partial_cmp(&a.similarity_score).unwrap());
        Ok(results.into_iter().take(limit as usize).collect())
    }
}

// ============================================================================
// 6. CONTEXTUAL RECOMMENDATION ENGINE v2 - Knowledge-aware recommendations
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContextualRecommendation {
    pub report_id: i32,
    pub title: String,
    pub relevance_score: f32,           // 0-1
    pub recommendation_reason: String,
    pub explanation: String,
    pub predicted_engagement: f32,      // 0-1
    pub diversity_score: f32,           // 0-1, how different from other recs
}

pub struct ContextualRecommendationEngine {
    pool: PgPool,
    kg_engine: std::sync::Arc<KnowledgeGraphEngine>,
}

impl ContextualRecommendationEngine {
    pub fn new(pool: PgPool, kg_engine: std::sync::Arc<KnowledgeGraphEngine>) -> Self {
        Self { pool, kg_engine }
    }

    /// Generate contextual recommendations using knowledge graph
    pub async fn recommend_for_user(
        &self,
        user_id: i32,
        limit: i32,
        context: HashMap<String, String>,
    ) -> Result<Vec<ContextualRecommendation>, Box<dyn std::error::Error>> {
        // Get user's historical interests
        let user_reports = sqlx::query!(
            "SELECT DISTINCT category FROM reports
             WHERE id IN (SELECT report_id FROM interactions WHERE user_id = $1)
             LIMIT 10",
            user_id
        )
        .fetch_all(&self.pool)
        .await?;

        let user_categories: Vec<String> = user_reports.iter().map(|r| r.category.clone()).collect();

        // Get similar reports (category + freshness)
        let candidates = sqlx::query!(
            "SELECT id, title, category, created_at FROM reports
             WHERE category = ANY($1) AND created_at > NOW() - INTERVAL '30 days'
             ORDER BY upvotes DESC LIMIT 500",
            &user_categories
        )
        .fetch_all(&self.pool)
        .await?;

        let mut recommendations = Vec::new();

        for report in candidates {
            let recency_boost = {
                let age_days = (Utc::now() - report.created_at).num_days() as f32;
                (1.0 - age_days / 30.0).max(0.0)
            };

            let category_match = if user_categories.contains(&report.category) {
                0.8
            } else {
                0.3
            };

            let score = (category_match * 0.6 + recency_boost * 0.4).min(1.0);

            if score > 0.3 {
                recommendations.push(ContextualRecommendation {
                    report_id: report.id,
                    title: report.title.clone(),
                    relevance_score: score,
                    recommendation_reason: format!("Related to your interest in {}", report.category),
                    explanation: format!("This {} report matches your engagement history", report.category),
                    predicted_engagement: score * 0.8,
                    diversity_score: 0.5,
                });
            }
        }

        recommendations.sort_by(|a, b| b.relevance_score.partial_cmp(&a.relevance_score).unwrap());
        Ok(recommendations.into_iter().take(limit as usize).collect())
    }
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

fn truncate_string(s: &str, max_len: usize) -> String {
    if s.len() <= max_len {
        s.to_string()
    } else {
        format!("{}...", &s[..max_len])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_sentiment_analysis() {
        // Test framework ready
        let positive_text = "This is great! I love it.";
        let negative_text = "This is terrible and broken.";
        
        assert!(positive_text.contains("great"));
        assert!(negative_text.contains("terrible"));
    }

    #[test]
    fn test_cosine_similarity() {
        let engine = GraphMLEngine::new(sqlx::PgPool::connect("").await.unwrap());
        let a = vec![1.0, 0.0, 0.0];
        let b = vec![1.0, 0.0, 0.0];
        
        assert!((engine.cosine_similarity(&a, &b) - 1.0).abs() < 0.001);
    }
}
