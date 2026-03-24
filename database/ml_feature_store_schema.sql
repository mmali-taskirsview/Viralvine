-- Phase 16: Feature Store Schema
-- Stores computed features for ML model training and inference
-- Tables for user features, item features, and interaction statistics

CREATE SCHEMA IF NOT EXISTS ml_features;

-- ============================================
-- User Features (Updated daily)
-- ============================================

CREATE TABLE ml_features.user_features (
    user_id BIGINT PRIMARY KEY,
    computed_at TIMESTAMP NOT NULL DEFAULT NOW(),
    
    -- Behavioral Features
    total_posts INT DEFAULT 0,
    total_likes BIGINT DEFAULT 0,
    total_comments BIGINT DEFAULT 0,
    total_shares BIGINT DEFAULT 0,
    
    -- Engagement Metrics
    avg_post_engagement NUMERIC DEFAULT 0,
    engagement_rate NUMERIC DEFAULT 0,
    interaction_frequency INT DEFAULT 0,
    
    -- Social Metrics
    follower_count INT DEFAULT 0,
    following_count INT DEFAULT 0,
    follower_ratio NUMERIC DEFAULT 0,
    
    -- Content Consumption
    content_views_30d INT DEFAULT 0,
    content_saved_30d INT DEFAULT 0,
    content_shared_30d INT DEFAULT 0,
    
    -- Activity Patterns
    days_active_7d INT DEFAULT 0,
    days_active_30d INT DEFAULT 0,
    login_frequency_7d INT DEFAULT 0,
    
    -- Temporal Features
    first_activity_age_days INT,
    last_activity_days_ago INT,
    account_age_days INT,
    
    -- User Segment
    user_segment VARCHAR(20), -- 'creator', 'consumer', 'curator'
    content_category_primary VARCHAR(50),
    content_category_secondary VARCHAR(50),
    
    -- Engagement Status
    is_active_7d BOOLEAN DEFAULT FALSE,
    is_active_30d BOOLEAN DEFAULT FALSE,
    predicted_churn_7d NUMERIC DEFAULT 0,
    predicted_churn_30d NUMERIC DEFAULT 0,
    predicted_churn_90d NUMERIC DEFAULT 0,
    
    -- Device/Geographic
    primary_device VARCHAR(20),
    primary_platform VARCHAR(20),
    country_code VARCHAR(2),
    timezone VARCHAR(50),
    
    -- Feature Vector (for quick lookup)
    feature_hash VARCHAR(64), -- Hash of feature values for versioning
    
    INDEX idx_user_segment (user_segment),
    INDEX idx_activity_status (is_active_7d, is_active_30d),
    INDEX idx_churn_risk (predicted_churn_7d DESC),
    INDEX idx_updated_at (computed_at DESC)
);

-- ============================================
-- Content (Item) Features (Updated hourly)
-- ============================================

CREATE TABLE ml_features.item_features (
    content_id BIGINT PRIMARY KEY,
    computed_at TIMESTAMP NOT NULL DEFAULT NOW(),
    
    -- Metadata
    creator_id BIGINT NOT NULL,
    content_type VARCHAR(20), -- 'post', 'image', 'video', 'article'
    category VARCHAR(50),
    subcategory VARCHAR(50),
    created_at TIMESTAMP,
    
    -- Engagement Metrics
    view_count BIGINT DEFAULT 0,
    like_count BIGINT DEFAULT 0,
    comment_count BIGINT DEFAULT 0,
    share_count BIGINT DEFAULT 0,
    save_count BIGINT DEFAULT 0,
    
    -- Engagement Rates
    engagement_rate NUMERIC DEFAULT 0,
    virality_score NUMERIC DEFAULT 0,
    comment_rate NUMERIC DEFAULT 0,
    share_rate NUMERIC DEFAULT 0,
    
    -- Trend Information
    velocity_24h INT DEFAULT 0, -- Engagements in last 24h
    velocity_7d INT DEFAULT 0,
    acceleration NUMERIC DEFAULT 0, -- Rate of change
    
    -- Content Quality
    sentiment_score NUMERIC DEFAULT 0.5, -- 0.0-1.0
    quality_score NUMERIC DEFAULT 0.5,
    spam_likelihood NUMERIC DEFAULT 0,
    
    -- Moderation
    reported_count INT DEFAULT 0,
    moderations_taken INT DEFAULT 0,
    is_approved BOOLEAN DEFAULT TRUE,
    
    -- Tags & Keywords (JSON)
    tags JSONB DEFAULT '{}',
    keywords JSONB DEFAULT '{}',
    mentions JSONB DEFAULT '{}',
    hashtags JSONB DEFAULT '{}',
    
    -- Text Features
    text_length INT DEFAULT 0,
    unique_word_count INT DEFAULT 0,
    readability_score NUMERIC DEFAULT 0,
    
    -- Media Features
    has_image BOOLEAN DEFAULT FALSE,
    has_video BOOLEAN DEFAULT FALSE,
    image_count INT DEFAULT 0,
    video_duration_sec INT DEFAULT 0,
    
    -- Temporal
    age_hours INT,
    is_trending BOOLEAN DEFAULT FALSE,
    trend_position INT,
    
    -- Embeddings (Vector storage)
    content_embedding VECTOR(768), -- Pre-computed embeddings
    embedding_model_version INT DEFAULT 1,
    
    INDEX idx_creator (creator_id),
    INDEX idx_category (category, subcategory),
    INDEX idx_virality (virality_score DESC),
    INDEX idx_trending (is_trending, trend_position),
    INDEX idx_quality (quality_score DESC),
    INDEX idx_computed_at (computed_at DESC)
);

-- ============================================
-- User-Item Interaction Features
-- ============================================

CREATE TABLE ml_features.interaction_features (
    user_id BIGINT NOT NULL,
    content_id BIGINT NOT NULL,
    feature_date DATE NOT NULL,
    
    -- Historical Interactions
    user_liked_similar BIGINT DEFAULT 0, -- Similar content liked by user
    user_commented_similar BIGINT DEFAULT 0,
    user_shared_similar BIGINT DEFAULT 0,
    
    -- Creator Affinity
    creator_id BIGINT,
    user_followed_creator BOOLEAN DEFAULT FALSE,
    user_engagement_with_creator NUMERIC DEFAULT 0,
    creator_engagement_with_user NUMERIC DEFAULT 0,
    
    -- Content Affinity
    content_category_matches INT DEFAULT 0,
    category_preference_score NUMERIC DEFAULT 0,
    
    -- Temporal Proximity
    days_since_similar_content INT,
    time_of_day_match NUMERIC DEFAULT 0,
    
    -- Social Features
    mutual_followers INT DEFAULT 0,
    shared_followers INT DEFAULT 0,
    user_network_engagement NUMERIC DEFAULT 0,
    
    -- Click Prediction Features
    predicted_click_probability NUMERIC DEFAULT 0.5,
    predicted_engagement_probability NUMERIC DEFAULT 0.5,
    
    PRIMARY KEY (user_id, content_id, feature_date),
    INDEX idx_user_date (user_id, feature_date),
    INDEX idx_content_date (content_id, feature_date),
    INDEX idx_prediction (predicted_click_probability DESC),
    
    FOREIGN KEY (user_id) REFERENCES ml_features.user_features(user_id)
        ON DELETE CASCADE,
    FOREIGN KEY (content_id) REFERENCES ml_features.item_features(content_id)
        ON DELETE CASCADE
);

-- ============================================
-- Feature Store - Latest Values (For Fast Lookup)
-- ============================================

CREATE TABLE ml_features.feature_cache (
    user_id BIGINT,
    content_id BIGINT,
    feature_name VARCHAR(100),
    feature_value JSONB,
    computed_at TIMESTAMP DEFAULT NOW(),
    ttl_seconds INT DEFAULT 3600,
    
    PRIMARY KEY (user_id, content_id, feature_name),
    INDEX idx_user_id (user_id),
    INDEX idx_content_id (content_id),
    INDEX idx_computed_at (computed_at DESC)
);

-- ============================================
-- Training Data Snapshots
-- ============================================

CREATE TABLE ml_features.training_datasets (
    dataset_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dataset_name VARCHAR(100) NOT NULL,
    dataset_version INT NOT NULL,
    
    -- Metadata
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by VARCHAR(100),
    description TEXT,
    
    -- Dataset Statistics
    total_samples BIGINT,
    user_count BIGINT,
    item_count BIGINT,
    positive_samples BIGINT,
    negative_samples BIGINT,
    
    -- Time Window
    start_date DATE,
    end_date DATE,
    
    -- Data Quality
    missing_value_ratio NUMERIC,
    outlier_ratio NUMERIC,
    
    -- Storage
    storage_path VARCHAR(500),
    storage_format VARCHAR(20), -- 'parquet', 'csv', 'tfrecord'
    
    -- Status
    status VARCHAR(20), -- 'active', 'archived', 'deprecated'
    
    UNIQUE (dataset_name, dataset_version)
);

-- ============================================
-- Model Metadata & Performance Tracking
-- ============================================

CREATE TABLE ml_features.model_performance (
    model_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    model_name VARCHAR(100) NOT NULL,
    model_version VARCHAR(50) NOT NULL,
    
    -- Timestamps
    trained_at TIMESTAMP NOT NULL DEFAULT NOW(),
    deployed_at TIMESTAMP,
    
    -- Performance Metrics
    auc_roc NUMERIC(5,4),
    accuracy NUMERIC(5,4),
    precision NUMERIC(5,4),
    recall NUMERIC(5,4),
    f1_score NUMERIC(5,4),
    
    -- Ranking Metrics
    ndcg_at_5 NUMERIC(5,4),
    ndcg_at_10 NUMERIC(5,4),
    precision_at_5 NUMERIC(5,4),
    precision_at_10 NUMERIC(5,4),
    
    -- Business Metrics
    ctr_improvement NUMERIC(5,4), -- vs baseline
    revenue_impact NUMERIC(5,4),
    user_satisfaction NUMERIC(5,4), -- NPS
    
    -- Inference Metrics
    inference_latency_ms NUMERIC(7,2),
    inference_throughput_rps INT,
    
    -- Training Info
    training_time_minutes INT,
    dataset_version INT,
    hyperparameters JSONB,
    
    -- Status
    is_active BOOLEAN DEFAULT FALSE,
    is_production BOOLEAN DEFAULT FALSE,
    
    UNIQUE (model_name, model_version)
);

-- ============================================
-- Data Quality & Monitoring
-- ============================================

CREATE TABLE ml_features.data_quality_metrics (
    check_date DATE NOT NULL,
    table_name VARCHAR(100) NOT NULL,
    
    -- Record Counts
    total_records BIGINT,
    null_values BIGINT,
    duplicate_records BIGINT,
    
    -- Statistical Metrics
    feature_min NUMERIC,
    feature_max NUMERIC,
    feature_mean NUMERIC,
    feature_stddev NUMERIC,
    feature_median NUMERIC,
    
    -- Anomalies
    outlier_count BIGINT,
    anomaly_likelihood NUMERIC,
    
    -- Distribution Changes
    distribution_shift NUMERIC,
    ks_statistic NUMERIC,
    
    -- Status
    is_healthy BOOLEAN DEFAULT TRUE,
    alerts TEXT, -- JSON array of alerts
    
    PRIMARY KEY (check_date, table_name)
);

-- ============================================
-- Drift Detection Results
-- ============================================

CREATE TABLE ml_features.model_drift_log (
    drift_check_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    model_name VARCHAR(100) NOT NULL,
    check_date DATE NOT NULL,
    
    -- Drift Metrics
    feature_drift_detected BOOLEAN DEFAULT FALSE,
    target_drift_detected BOOLEAN DEFAULT FALSE,
    prediction_drift_detected BOOLEAN DEFAULT FALSE,
    
    -- Details
    drifted_features JSONB DEFAULT '[]',
    drift_details JSONB,
    
    -- Actions Taken
    action_taken VARCHAR(100), -- 'none', 'retrain', 'alert', 'rollback'
    
    created_at TIMESTAMP DEFAULT NOW()
);

-- ============================================
-- Retraining Metadata
-- ============================================

CREATE TABLE ml_features.training_jobs (
    job_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    model_name VARCHAR(100) NOT NULL,
    
    -- Timing
    started_at TIMESTAMP NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMP,
    
    -- Configuration
    dataset_version INT,
    training_config JSONB,
    
    -- Results
    model_version VARCHAR(50),
    training_time_minutes INT,
    status VARCHAR(50), -- 'queued', 'running', 'success', 'failed'
    error_message TEXT,
    
    -- Version Control
    git_commit VARCHAR(40),
    code_version VARCHAR(50),
    
    -- Artifacts
    model_artifact_path VARCHAR(500),
    metrics_artifact_path VARCHAR(500),
    
    INDEX idx_model_name (model_name),
    INDEX idx_status (status),
    INDEX idx_completed_at (completed_at DESC)
);

-- ============================================
-- Table Partitioning for Large Tables
-- ============================================

-- Partition interaction_features by date (monthly)
ALTER TABLE ml_features.interaction_features
PARTITION BY RANGE (DATE_TRUNC('month', feature_date));

-- Partition feature_cache by user_id (hash)
ALTER TABLE ml_features.feature_cache
PARTITION BY HASH (user_id) PARTITIONS 32;

-- Create some initial partitions
CREATE TABLE ml_features.interaction_features_2026_03
    PARTITION OF ml_features.interaction_features
    FOR VALUES FROM ('2026-03-01') TO ('2026-04-01');

-- ============================================
-- Indexes for Performance
-- ============================================

CREATE INDEX idx_user_features_active ON ml_features.user_features(is_active_7d, is_active_30d);
CREATE INDEX idx_user_features_churn ON ml_features.user_features(predicted_churn_7d DESC);
CREATE INDEX idx_item_features_trending ON ml_features.item_features(is_trending, trend_position);
CREATE INDEX idx_item_features_quality ON ml_features.item_features(quality_score DESC);
CREATE INDEX idx_item_features_embedding ON ml_features.item_features 
    USING HNSW (content_embedding vector_cosine_ops);

-- ============================================
-- Materialized Views for ML Queries
-- ============================================

CREATE MATERIALIZED VIEW ml_features.user_engagement_summary AS
SELECT
    uf.user_id,
    uf.total_posts,
    uf.total_likes,
    uf.total_comments,
    uf.engagement_rate,
    uf.follower_count,
    uf.user_segment,
    COUNT(DISTINCT i.content_id) as content_interacted_with,
    AVG(i.predicted_click_probability) as avg_click_prediction,
    uf.computed_at
FROM ml_features.user_features uf
LEFT JOIN ml_features.interaction_features i ON uf.user_id = i.user_id
GROUP BY uf.user_id, uf.total_posts, uf.total_likes, uf.total_comments,
         uf.engagement_rate, uf.follower_count, uf.user_segment, uf.computed_at;

CREATE INDEX idx_user_engagement_summary ON ml_features.user_engagement_summary(user_id);

CREATE MATERIALIZED VIEW ml_features.trending_content_summary AS
SELECT
    if.content_id,
    if.virality_score,
    if.view_count,
    if.engagement_rate,
    if.category,
    if.age_hours,
    if.trend_position,
    COUNT(DISTINCT ief.user_id) as users_interacted,
    AVG(ief.predicted_engagement_probability) as avg_engagement_prediction,
    if.computed_at
FROM ml_features.item_features if
LEFT JOIN ml_features.interaction_features ief ON if.content_id = ief.content_id
GROUP BY if.content_id, if.virality_score, if.view_count, if.engagement_rate,
         if.category, if.age_hours, if.trend_position, if.computed_at;

CREATE INDEX idx_trending_content_summary ON ml_features.trending_content_summary(virality_score DESC);

-- ============================================
-- Comments
-- ============================================

-- Table privileges for ML pipeline
-- GRANT SELECT ON ALL TABLES IN SCHEMA ml_features TO ml_pipeline_user;
-- GRANT INSERT, UPDATE ON ml_features.user_features TO ml_pipeline_user;
-- GRANT INSERT, UPDATE ON ml_features.item_features TO ml_pipeline_user;
-- GRANT INSERT ON ml_features.interaction_features TO ml_pipeline_user;

-- Feature store is partitioned and indexed for:
-- - Fast writes (daily feature updates)
-- - Fast reads (inference serving <50ms)
-- - Time-series queries (historical analysis)
-- - Vector search (embedding similarity)
