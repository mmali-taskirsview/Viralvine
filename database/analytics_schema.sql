-- Phase 15: ViralVine Analytics & Engagement Database Schema
-- PostgreSQL 16+ compatible
-- Version: 1.0.0

-- Enable extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
CREATE EXTENSION IF NOT EXISTS "hstore";
CREATE EXTENSION IF NOT EXISTS "btree_gin";

-- ============================================================================
-- 1. ANALYTICS EVENTS TABLE
-- ============================================================================
-- Core event log for all user and system activities

CREATE TABLE analytics_events (
  id BIGSERIAL PRIMARY KEY,
  event_id UUID NOT NULL DEFAULT uuid_generate_v4() UNIQUE,
  
  -- Event metadata
  event_type VARCHAR(100) NOT NULL,  -- view, comment, report, vote, etc.
  event_category VARCHAR(50) NOT NULL,  -- content, moderation, user, platform
  event_timestamp TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  event_date DATE NOT NULL DEFAULT CURRENT_DATE,
  
  -- Actor information
  user_id UUID NOT NULL,
  account_id UUID NOT NULL,
  is_anonymous BOOLEAN DEFAULT FALSE,
  
  -- Target information
  content_id UUID,
  post_id UUID,
  comment_id UUID,
  report_id UUID,
  moderation_action_id UUID,
  
  -- Context
  ip_address INET,
  user_agent TEXT,
  device_type VARCHAR(50),  -- mobile, desktop, tablet, api
  country VARCHAR(2),
  region VARCHAR(100),
  
  -- Event properties (flexible JSON)
  properties JSONB DEFAULT '{}',
  
  -- Performance metrics
  latency_ms INT,
  response_code INT,
  error_message TEXT,
  
  -- Indexing
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  
  CONSTRAINT valid_event_type CHECK (event_type IN (
    'content_view', 'content_like', 'content_share', 'content_report',
    'comment_post', 'comment_like', 'comment_delete',
    'vote_report', 'moderation_action',
    'user_follow', 'user_unfollow', 'user_block',
    'account_login', 'account_logout', 'account_update',
    'platform_error', 'api_call'
  )),
  CONSTRAINT valid_category CHECK (event_category IN (
    'content', 'comment', 'moderation', 'user', 'account', 'platform'
  )),
  CONSTRAINT valid_device CHECK (device_type IN (
    'mobile', 'desktop', 'tablet', 'api', 'unknown'
  ))
);

-- Indexes for analytics_events
CREATE INDEX idx_analytics_events_timestamp ON analytics_events(event_timestamp DESC);
CREATE INDEX idx_analytics_events_date ON analytics_events(event_date DESC);
CREATE INDEX idx_analytics_events_user_id ON analytics_events(user_id);
CREATE INDEX idx_analytics_events_content_id ON analytics_events(content_id);
CREATE INDEX idx_analytics_events_type ON analytics_events(event_type);
CREATE INDEX idx_analytics_events_category ON analytics_events(event_category);
CREATE INDEX idx_analytics_events_device_type ON analytics_events(device_type);
CREATE INDEX idx_analytics_events_country ON analytics_events(country);
CREATE INDEX idx_analytics_events_properties ON analytics_events USING GIN (properties);
CREATE INDEX idx_analytics_events_user_timestamp ON analytics_events(user_id, event_timestamp DESC);

-- Partitioning for time-series data (improve query performance)
CREATE TABLE analytics_events_2026_q1 PARTITION OF analytics_events
  FOR VALUES FROM ('2026-01-01') TO ('2026-04-01');

-- ============================================================================
-- 2. ENGAGEMENT METRICS TABLE
-- ============================================================================
-- Aggregated daily engagement metrics per user

CREATE TABLE engagement_metrics (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE,
  
  -- Engagement scores
  engagement_score DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  virality_score DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  moderation_score DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  trust_score DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  
  -- Behavior metrics
  total_posts INT DEFAULT 0,
  total_comments INT DEFAULT 0,
  total_reports INT DEFAULT 0,
  total_views INT DEFAULT 0,
  total_likes_received INT DEFAULT 0,
  total_shares INT DEFAULT 0,
  
  -- Today's metrics
  posts_today INT DEFAULT 0,
  comments_today INT DEFAULT 0,
  reports_today INT DEFAULT 0,
  views_today INT DEFAULT 0,
  
  -- 30-day active
  active_days_30 INT DEFAULT 0,
  activity_frequency DECIMAL(5, 2),  -- avg posts per active day
  
  -- Streaks
  consecutive_active_days INT DEFAULT 0,
  max_consecutive_active_days INT DEFAULT 0,
  
  -- Time-based metrics
  average_post_length INT,
  average_comment_length INT,
  peak_activity_hour INT,  -- 0-23
  
  -- Moderation metrics
  reported_count INT DEFAULT 0,
  moderation_actions_received INT DEFAULT 0,
  false_report_ratio DECIMAL(5, 4),  -- reports that were dismissed
  
  -- Timestamps
  last_activity_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  
  CONSTRAINT valid_scores CHECK (
    engagement_score >= 0 AND engagement_score <= 100 AND
    virality_score >= 0 AND virality_score <= 100 AND
    moderation_score >= 0 AND moderation_score <= 100 AND
    trust_score >= 0 AND trust_score <= 100
  )
);

CREATE INDEX idx_engagement_metrics_engagement_score ON engagement_metrics(engagement_score DESC);
CREATE INDEX idx_engagement_metrics_virality_score ON engagement_metrics(virality_score DESC);
CREATE INDEX idx_engagement_metrics_trust_score ON engagement_metrics(trust_score DESC);
CREATE INDEX idx_engagement_metrics_active_days ON engagement_metrics(active_days_30 DESC);

-- ============================================================================
-- 3. CONTENT PERFORMANCE TABLE
-- ============================================================================
-- Tracks performance metrics for each piece of content

CREATE TABLE content_performance (
  id BIGSERIAL PRIMARY KEY,
  content_id UUID NOT NULL UNIQUE,
  
  -- Basic metrics
  total_views INT DEFAULT 0,
  unique_viewers INT DEFAULT 0,
  total_likes INT DEFAULT 0,
  total_comments INT DEFAULT 0,
  total_shares INT DEFAULT 0,
  total_reports INT DEFAULT 0,
  
  -- Engagement rates (%)
  like_rate DECIMAL(5, 2) DEFAULT 0,
  comment_rate DECIMAL(5, 2) DEFAULT 0,
  share_rate DECIMAL(5, 2) DEFAULT 0,
  report_rate DECIMAL(5, 2) DEFAULT 0,
  
  -- Virality metrics
  virality_coefficient DECIMAL(5, 4) DEFAULT 0,  -- (shares + comments) / (views)
  reach_multiplier DECIMAL(5, 2) DEFAULT 1.0,    -- shares / initial_shares
  
  -- Time to metrics (hours)
  hours_to_100_views INT,
  hours_to_1000_views INT,
  hours_to_virality INT,  -- when share_rate > 5%
  
  -- Trend classification
  trend_status VARCHAR(50),  -- trending, viral, declining, stable, new
  trend_rank INT,  -- current rank among trending content
  
  -- Moderation impact
  flagged_for_review BOOLEAN DEFAULT FALSE,
  moderation_actions_count INT DEFAULT 0,
  
  -- Timestamps
  published_at TIMESTAMPTZ NOT NULL,
  peak_traffic_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  
  CONSTRAINT valid_rates CHECK (
    like_rate >= 0 AND like_rate <= 100 AND
    comment_rate >= 0 AND comment_rate <= 100 AND
    share_rate >= 0 AND share_rate <= 100
  )
);

CREATE INDEX idx_content_performance_views ON content_performance(total_views DESC);
CREATE INDEX idx_content_performance_virality ON content_performance(virality_coefficient DESC);
CREATE INDEX idx_content_performance_trend_status ON content_performance(trend_status);
CREATE INDEX idx_content_performance_published_at ON content_performance(published_at DESC);

-- ============================================================================
-- 4. RECOMMENDATIONS TABLE
-- ============================================================================
-- Stores recommendations generated for each user

CREATE TABLE recommendations (
  id BIGSERIAL PRIMARY KEY,
  
  -- User and recommendation
  user_id UUID NOT NULL,
  recommended_content_id UUID NOT NULL,
  
  -- Recommendation algorithm
  algorithm VARCHAR(100) NOT NULL,  -- collaborative, content-based, trend, personalized
  confidence_score DECIMAL(5, 4) NOT NULL,  -- 0.0-1.0
  reason TEXT NOT NULL,  -- "Based on your interests in...", "Trending in...", etc.
  
  -- Ranking
  recommendation_rank INT NOT NULL,  -- position in recommendation list for user
  section VARCHAR(50),  -- trending, for_you, followed, similar, new
  
  -- Performance tracking
  was_clicked BOOLEAN DEFAULT FALSE,
  clicked_at TIMESTAMPTZ,
  time_to_click_seconds INT,
  dwell_time_seconds INT,  -- how long user viewed it after click
  
  was_liked BOOLEAN DEFAULT FALSE,
  was_shared BOOLEAN DEFAULT FALSE,
  was_reported BOOLEAN DEFAULT FALSE,
  
  -- Feedback
  user_feedback VARCHAR(50),  -- helpful, not_interested, report_abuse, etc.
  
  -- Timestamps
  recommended_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expired_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  
  CONSTRAINT valid_algorithm CHECK (algorithm IN (
    'collaborative', 'content_based', 'trending', 'personalized', 'random'
  )),
  CONSTRAINT valid_section CHECK (section IN (
    'trending', 'for_you', 'followed', 'similar', 'new', 'sponsored'
  ))
);

CREATE INDEX idx_recommendations_user_id ON recommendations(user_id);
CREATE INDEX idx_recommendations_content_id ON recommendations(recommended_content_id);
CREATE INDEX idx_recommendations_algorithm ON recommendations(algorithm);
CREATE INDEX idx_recommendations_clicked ON recommendations(was_clicked);
CREATE INDEX idx_recommendations_recommended_at ON recommendations(recommended_at DESC);
CREATE INDEX idx_recommendations_confidence ON recommendations(confidence_score DESC);

-- ============================================================================
-- 5. USER SEGMENTS TABLE
-- ============================================================================
-- Tracks user segmentation for targeted features

CREATE TABLE user_segments (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE,
  
  -- User classification
  user_type VARCHAR(50) NOT NULL,  -- creator, consumer, curator, reporter, moderator, troll, bot
  
  -- Engagement segments
  engagement_level VARCHAR(50),  -- highly_active, active, moderately_active, inactive
  content_affinity JSONB,  -- {"news": 0.8, "entertainment": 0.5, "sports": 0.9}
  
  -- Behavior patterns
  content_creation_pattern VARCHAR(50),  -- daily, weekly, sporadic, one_time, never
  peak_activity_window VARCHAR(50),  -- morning, afternoon, evening, night, spread
  preferred_content_type VARCHAR(100),  -- comma-separated
  
  -- Social patterns
  follower_growth_rate DECIMAL(8, 4),  -- followers gained per day
  community_size INT,  -- number of followers
  influence_score DECIMAL(5, 2),
  
  -- Quality metrics
  content_quality_score DECIMAL(5, 2),
  avg_content_longevity_days INT,  -- avg time content stays visible
  
  -- Moderation history
  is_flagged BOOLEAN DEFAULT FALSE,
  warning_count INT DEFAULT 0,
  suspension_risk VARCHAR(50),  -- none, low, medium, high
  
  -- Recommendations targeting
  can_receive_personalized BOOLEAN DEFAULT TRUE,
  can_receive_sponsored BOOLEAN DEFAULT TRUE,
  ad_category_preferences JSONB DEFAULT '{}',
  
  -- Timestamps
  first_activity_at TIMESTAMPTZ,
  last_activity_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  
  CONSTRAINT valid_user_type CHECK (user_type IN (
    'creator', 'consumer', 'curator', 'reporter', 'moderator', 'troll', 'bot', 'unknown'
  )),
  CONSTRAINT valid_engagement CHECK (engagement_level IN (
    'highly_active', 'active', 'moderately_active', 'inactive', 'dormant'
  ))
);

CREATE INDEX idx_user_segments_user_type ON user_segments(user_type);
CREATE INDEX idx_user_segments_engagement ON user_segments(engagement_level);
CREATE INDEX idx_user_segments_is_flagged ON user_segments(is_flagged);

-- ============================================================================
-- 6. TRENDING TOPICS TABLE
-- ============================================================================
-- Tracks trending topics and hashtags

CREATE TABLE trending_topics (
  id BIGSERIAL PRIMARY KEY,
  
  -- Topic info
  topic_name VARCHAR(100) NOT NULL,
  hashtag VARCHAR(100),  -- if hashtag-based
  category VARCHAR(50),  -- news, entertainment, sports, etc.
  
  -- Metrics
  mention_count INT NOT NULL,
  unique_creators INT NOT NULL,
  total_reach INT NOT NULL,  -- total views of posts with this topic
  engagement_score DECIMAL(5, 2),
  
  -- Momentum
  growth_rate DECIMAL(8, 4),  -- mentions per hour
  momentum_score DECIMAL(5, 2),  -- 0-100 (how fast growing)
  
  -- Trend status
  trend_position INT,  -- 1-10 (top trending)
  trend_velocity VARCHAR(50),  -- rising, stable, declining
  is_emerging BOOLEAN DEFAULT FALSE,
  
  -- Period
  hour INT NOT NULL,  -- 0-23
  date DATE NOT NULL,
  week_start DATE,
  month INT NOT NULL,
  year INT NOT NULL,
  
  -- Timestamps
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  peak_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  
  UNIQUE(topic_name, date, hour)
);

CREATE INDEX idx_trending_topics_date ON trending_topics(date DESC);
CREATE INDEX idx_trending_topics_position ON trending_topics(trend_position);
CREATE INDEX idx_trending_topics_growth ON trending_topics(growth_rate DESC);

-- ============================================================================
-- 7. ANALYTICS AGGREGATES (Materialized Views)
-- ============================================================================

-- Daily engagement summary
CREATE MATERIALIZED VIEW engagement_daily_summary AS
SELECT
  DATE(event_timestamp) as activity_date,
  event_type,
  COUNT(*) as event_count,
  COUNT(DISTINCT user_id) as unique_users,
  AVG(latency_ms) as avg_latency_ms,
  COUNT(CASE WHEN error_message IS NOT NULL THEN 1 END) as error_count
FROM analytics_events
GROUP BY DATE(event_timestamp), event_type;

CREATE INDEX idx_engagement_daily_date ON engagement_daily_summary(activity_date DESC);

-- Hourly activity aggregates
CREATE MATERIALIZED VIEW engagement_hourly_summary AS
SELECT
  DATE_TRUNC('hour', event_timestamp)::TIMESTAMPTZ as hour,
  device_type,
  country,
  COUNT(*) as event_count,
  COUNT(DISTINCT user_id) as unique_users,
  AVG(latency_ms) as avg_latency_ms
FROM analytics_events
WHERE event_timestamp > NOW() - INTERVAL '30 days'
GROUP BY DATE_TRUNC('hour', event_timestamp), device_type, country;

CREATE INDEX idx_engagement_hourly_time ON engagement_hourly_summary(hour DESC);

-- ============================================================================
-- 8. UTILITY FUNCTIONS
-- ============================================================================

-- Function to update engagement metrics
CREATE OR REPLACE FUNCTION update_engagement_metrics()
RETURNS trigger AS $$
BEGIN
  UPDATE engagement_metrics
  SET
    total_posts = total_posts + CASE WHEN NEW.event_type = 'content_view' THEN 1 ELSE 0 END,
    total_comments = total_comments + CASE WHEN NEW.event_type = 'comment_post' THEN 1 ELSE 0 END,
    total_reports = total_reports + CASE WHEN NEW.event_type = 'content_report' THEN 1 ELSE 0 END,
    views_today = views_today + CASE WHEN NEW.event_type = 'content_view' AND NEW.event_date = CURRENT_DATE THEN 1 ELSE 0 END,
    updated_at = CURRENT_TIMESTAMP
  WHERE user_id = NEW.user_id;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to update engagement on new events
CREATE TRIGGER trigger_update_engagement
AFTER INSERT ON analytics_events
FOR EACH ROW
EXECUTE FUNCTION update_engagement_metrics();

-- ============================================================================
-- 9. GRANTS
-- ============================================================================

GRANT SELECT, INSERT ON analytics_events TO viralvine_app;
GRANT SELECT, UPDATE ON engagement_metrics TO viralvine_app;
GRANT SELECT ON content_performance TO viralvine_app;
GRANT SELECT, INSERT ON recommendations TO viralvine_app;
GRANT SELECT, UPDATE ON user_segments TO viralvine_app;
GRANT SELECT ON trending_topics TO viralvine_app;
GRANT SELECT ON engagement_daily_summary TO viralvine_app;
GRANT SELECT ON engagement_hourly_summary TO viralvine_app;

-- ============================================================================
-- Comments and Version
-- ============================================================================
/*
Phase 15 Analytics Database Schema

Key features:
- High-performance event logging with partitioning
- Engagement and virality metrics
- Content performance tracking
- ML-ready recommendation storage
- User segmentation for personalization
- Trending topic detection
- Materialized views for fast aggregation

Optimization strategies:
- Time-series partitioning for events
- Strategic indexing on common queries
- JSONB for flexible metadata
- Triggers for aggregate updates
- Materialized views for expensive aggregations

Expected volume:
- 1 billion events/month (50k events/sec peak)
- 100M active users
- Real-time ingestion + batch processing

Maintenance:
- Daily partition creation
- Weekly VACUUM ANALYZE
- Monthly materialized view refresh
- Quarterly index optimization
*/

-- Version: 1.0.0
-- Last Updated: 2026-03-19
