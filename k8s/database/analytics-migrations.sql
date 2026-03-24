/**
 * Analytics Database Layer SQL Migrations
 * 
 * Creates materialized views and aggregation tables for fast analytics queries
 * These enable real-time dashboards with sub-second response times
 */

-- ============================================================================
-- 1. AGGREGATION TABLES (Real-Time Updates via Triggers)
-- ============================================================================

-- Daily report aggregation
CREATE TABLE IF NOT EXISTS analytics_daily (
  date DATE PRIMARY KEY,
  total_reports INT DEFAULT 0,
  published_reports INT DEFAULT 0,
  pending_reports INT DEFAULT 0,
  problem_reports INT DEFAULT 0,
  positive_reports INT DEFAULT 0,
  avg_risk_score NUMERIC(5,2),
  high_risk_count INT DEFAULT 0,  -- risk_score >= 60
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Hourly report tracking (for real-time dashboard)
CREATE TABLE IF NOT EXISTS analytics_hourly (
  hour TIMESTAMP PRIMARY KEY,
  division VARCHAR(255),
  status VARCHAR(50),
  category VARCHAR(50),
  count INT DEFAULT 0,
  avg_risk_score NUMERIC(5,2),
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Division-level statistics
CREATE TABLE IF NOT EXISTS analytics_division (
  division VARCHAR(255) PRIMARY KEY,
  total_reports BIGINT DEFAULT 0,
  published_reports BIGINT DEFAULT 0,
  problem_count BIGINT DEFAULT 0,
  positive_count BIGINT DEFAULT 0,
  avg_risk_score NUMERIC(5,2),
  high_risk_count BIGINT DEFAULT 0,
  last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT divisions_check CHECK (division IS NOT NULL)
);

-- Category-level statistics
CREATE TABLE IF NOT EXISTS analytics_category (
  category VARCHAR(50) PRIMARY KEY,
  total_reports BIGINT DEFAULT 0,
  published_reports BIGINT DEFAULT 0,
  avg_risk_score NUMERIC(5,2),
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Moderator activity tracking
CREATE TABLE IF NOT EXISTS analytics_moderator (
  moderator_id BIGINT PRIMARY KEY REFERENCES users(id),
  actions_today INT DEFAULT 0,
  actions_this_week INT DEFAULT 0,
  actions_this_month INT DEFAULT 0,
  avg_review_time_seconds NUMERIC(10,2),
  approval_rate NUMERIC(5,2),  -- percentage
  last_action TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================================
-- 2. MATERIALIZED VIEWS (For Complex Queries)
-- ============================================================================

-- Reports by time series for trending
CREATE MATERIALIZED VIEW IF NOT EXISTS analytics_trending AS
SELECT 
  DATE_TRUNC('hour', created_at) as hour,
  category,
  COUNT(*) as report_count,
  AVG(risk_score) as avg_risk,
  COUNT(CASE WHEN status = 'published' THEN 1 END) as published_count
FROM reports
WHERE created_at > NOW() - INTERVAL '7 days'
GROUP BY DATE_TRUNC('hour', created_at), category
ORDER BY hour DESC, category;

-- Geographic heat map data
CREATE MATERIALIZED VIEW IF NOT EXISTS analytics_geography AS
SELECT 
  division,
  district,
  COUNT(*) as total_reports,
  COUNT(CASE WHEN status = 'published' THEN 1 END) as published,
  COUNT(CASE WHEN category = 'problem' THEN 1 END) as problem_count,
  AVG(risk_score) as avg_risk_score,
  MAX(created_at) as latest_report
FROM reports
WHERE created_at > NOW() - INTERVAL '30 days'
GROUP BY division, district
ORDER BY total_reports DESC;

-- Risk score distribution
CREATE MATERIALIZED VIEW IF NOT EXISTS analytics_risk_distribution AS
SELECT 
  CASE 
    WHEN risk_score < 20 THEN 'Low (0-20)'
    WHEN risk_score < 40 THEN 'Medium (20-40)'
    WHEN risk_score < 60 THEN 'High (40-60)'
    ELSE 'Critical (60+)'
  END as risk_level,
  COUNT(*) as count,
  ROUND(COUNT(*)::NUMERIC / (SELECT COUNT(*) FROM reports WHERE created_at > NOW() - INTERVAL '30 days') * 100, 2) as percentage
FROM reports
WHERE created_at > NOW() - INTERVAL '30 days'
GROUP BY risk_level
ORDER BY risk_level;

-- Moderation queue metrics
CREATE MATERIALIZED VIEW IF NOT EXISTS analytics_moderation_queue AS
SELECT 
  COUNT(*) as total_pending,
  COUNT(CASE WHEN risk_score >= 60 THEN 1 END) as critical_pending,
  AVG(EXTRACT(EPOCH FROM (NOW() - created_at))) as avg_wait_time_seconds,
  MAX(created_at) as oldest_pending,
  MIN(created_at) as newest_pending
FROM reports
WHERE status = 'pending';

-- User activity analytics
CREATE MATERIALIZED VIEW IF NOT EXISTS analytics_user_activity AS
SELECT 
  user_id,
  COUNT(*) as reports_submitted,
  MAX(created_at) as last_report,
  COUNT(CASE WHEN created_at > NOW() - INTERVAL '7 days' THEN 1 END) as reports_this_week,
  COUNT(CASE WHEN category = 'positive' THEN 1 END) as positive_reports
FROM reports
WHERE user_id IS NOT NULL
GROUP BY user_id;

-- ============================================================================
-- 3. INDEXES FOR ANALYTICS QUERIES
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_analytics_daily_date ON analytics_daily(date DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_hourly_hour ON analytics_hourly(hour DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_hourly_division ON analytics_hourly(division, hour DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_division_reports ON analytics_division(total_reports DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_category_reports ON analytics_category(total_reports DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_moderator_actions ON analytics_moderator(actions_this_week DESC);

-- ============================================================================
-- 4. TRIGGER FUNCTIONS (Auto-Update Aggregations)
-- ============================================================================

-- Update daily and division analytics when report is created/updated
CREATE OR REPLACE FUNCTION update_analytics_on_report_change()
RETURNS TRIGGER AS $$
BEGIN
  -- Update daily aggregate
  INSERT INTO analytics_daily (date, total_reports, published_reports, pending_reports, problem_reports, positive_reports, updated_at)
  VALUES (DATE(NEW.created_at), 0, 0, 0, 0, 0, NOW())
  ON CONFLICT (date) DO UPDATE SET
    total_reports = (SELECT COUNT(*) FROM reports WHERE DATE(created_at) = DATE(NEW.created_at)),
    published_reports = (SELECT COUNT(*) FROM reports WHERE DATE(created_at) = DATE(NEW.created_at) AND status = 'published'),
    pending_reports = (SELECT COUNT(*) FROM reports WHERE DATE(created_at) = DATE(NEW.created_at) AND status = 'pending'),
    problem_reports = (SELECT COUNT(*) FROM reports WHERE DATE(created_at) = DATE(NEW.created_at) AND category = 'problem'),
    positive_reports = (SELECT COUNT(*) FROM reports WHERE DATE(created_at) = DATE(NEW.created_at) AND category = 'positive'),
    updated_at = NOW();

  -- Update division aggregate
  INSERT INTO analytics_division (division, total_reports, published_reports, problem_count, positive_count)
  VALUES (NEW.division, 0, 0, 0, 0)
  ON CONFLICT (division) DO UPDATE SET
    total_reports = (SELECT COUNT(*) FROM reports WHERE division = NEW.division),
    published_reports = (SELECT COUNT(*) FROM reports WHERE division = NEW.division AND status = 'published'),
    problem_count = (SELECT COUNT(*) FROM reports WHERE division = NEW.division AND category = 'problem'),
    positive_count = (SELECT COUNT(*) FROM reports WHERE division = NEW.division AND category = 'positive'),
    last_updated = NOW();

  -- Update category aggregate
  INSERT INTO analytics_category (category, total_reports, published_reports)
  VALUES (NEW.category, 0, 0)
  ON CONFLICT (category) DO UPDATE SET
    total_reports = (SELECT COUNT(*) FROM reports WHERE category = NEW.category),
    published_reports = (SELECT COUNT(*) FROM reports WHERE category = NEW.category AND status = 'published'),
    updated_at = NOW();

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Attach trigger to reports table
CREATE TRIGGER tr_update_analytics_on_report_change
AFTER INSERT OR UPDATE ON reports
FOR EACH ROW
EXECUTE FUNCTION update_analytics_on_report_change();

-- Update moderator analytics when action is created
CREATE OR REPLACE FUNCTION update_analytics_on_moderation_action()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE analytics_moderator
  SET 
    actions_today = (
      SELECT COUNT(*) FROM moderation_actions 
      WHERE moderator_id = NEW.moderator_id 
      AND DATE(created_at) = CURRENT_DATE
    ),
    actions_this_week = (
      SELECT COUNT(*) FROM moderation_actions 
      WHERE moderator_id = NEW.moderator_id 
      AND created_at > NOW() - INTERVAL '7 days'
    ),
    last_action = NOW(),
    updated_at = NOW()
  WHERE moderator_id = NEW.moderator_id;

  -- Insert if not exists
  INSERT INTO analytics_moderator (moderator_id, actions_today, actions_this_week, last_action, updated_at)
  VALUES (NEW.moderator_id, 1, 1, NOW(), NOW())
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tr_update_analytics_on_moderation_action
AFTER INSERT ON moderation_actions
FOR EACH ROW
EXECUTE FUNCTION update_analytics_on_moderation_action();

-- ============================================================================
-- 5. REFRESH MATERIALIZED VIEWS (Run via Scheduler)
-- ============================================================================

-- Procedure to refresh all analytics views
CREATE OR REPLACE FUNCTION refresh_analytics_views()
RETURNS void AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY analytics_trending;
  REFRESH MATERIALIZED VIEW CONCURRENTLY analytics_geography;
  REFRESH MATERIALIZED VIEW CONCURRENTLY analytics_risk_distribution;
  REFRESH MATERIALIZED VIEW CONCURRENTLY analytics_moderation_queue;
  REFRESH MATERIALIZED VIEW CONCURRENTLY analytics_user_activity;
END;
$$ LANGUAGE plpgsql;

-- Schedule refresh every 5 minutes
SELECT cron.schedule('refresh-analytics-views', '*/5 * * * *', 
  'SELECT refresh_analytics_views()');

-- ============================================================================
-- 6. FAST ANALYTICS QUERIES (For API Endpoints)
-- ============================================================================

-- Query: Daily statistics
SELECT 
  date,
  total_reports,
  published_reports,
  pending_reports,
  problem_reports,
  positive_reports,
  avg_risk_score,
  high_risk_count
FROM analytics_daily
ORDER BY date DESC
LIMIT 30;

-- Query: Division breakdown
SELECT 
  division,
  total_reports,
  published_reports,
  problem_count,
  positive_count,
  avg_risk_score,
  high_risk_count,
  ROUND(problem_count::NUMERIC / NULLIF(total_reports, 0) * 100, 2) as problem_percentage
FROM analytics_division
ORDER BY total_reports DESC;

-- Query: Current moderation queue metrics
SELECT * FROM analytics_moderation_queue;

-- Query: Geographic heat map
SELECT * FROM analytics_geography ORDER BY total_reports DESC;

-- Query: Risk distribution
SELECT * FROM analytics_risk_distribution;

-- Query: Trending categories (last 24h)
SELECT 
  category,
  SUM(report_count) as total_reports,
  AVG(avg_risk) as avg_risk_score,
  SUM(published_count) as published
FROM analytics_trending
WHERE hour > NOW() - INTERVAL '24 hours'
GROUP BY category
ORDER BY total_reports DESC;

-- ============================================================================
-- 7. PERFORMANCE MONITORING QUERIES
-- ============================================================================

-- Check materialized view freshness
SELECT 
  schemaname,
  matviewname,
  CURRENT_TIMESTAMP - pg_stat_get_last_vacuum_time(oid) as last_refresh_ago
FROM pg_matviews
ORDER BY last_refresh_ago DESC;

-- Check index usage for analytics
SELECT 
  schemaname,
  tablename,
  indexname,
  idx_scan,
  idx_tup_read,
  idx_tup_fetch
FROM pg_stat_user_indexes
WHERE tablename LIKE 'analytics%'
ORDER BY idx_scan DESC;
