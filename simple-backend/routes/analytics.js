/**
 * Analytics API Service
 * 
 * Provides endpoints for real-time analytics data
 * Feeds dashboards and reporting interfaces
 */

const express = require('express');
const pool = require('../db');
const router = express.Router();

// Middleware for caching analytics responses (1 minute TTL)
const cache = new Map();

function getCached(key) {
  const cached = cache.get(key);
  if (cached && Date.now() - cached.timestamp < 60000) {
    return cached.data;
  }
  return null;
}

function setCached(key, data) {
  cache.set(key, { data, timestamp: Date.now() });
}

// ============================================================================
// 1. DAILY STATISTICS ENDPOINT
// ============================================================================
router.get('/analytics/daily', async (req, res) => {
  try {
    const cacheKey = 'daily-stats';
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    const { days = 30 } = req.query;

    const result = await pool.query(
      `SELECT 
        date,
        total_reports,
        published_reports,
        pending_reports,
        problem_reports,
        positive_reports,
        avg_risk_score,
        high_risk_count
      FROM analytics_daily
      WHERE date >= CURRENT_DATE - INTERVAL '1 day' * $1
      ORDER BY date DESC`,
      [days]
    );

    setCached(cacheKey, result.rows);
    res.json(result.rows);
  } catch (err) {
    console.error('Daily analytics error:', err);
    res.status(500).json({ error: 'Failed to fetch daily analytics' });
  }
});

// ============================================================================
// 2. DIVISION-LEVEL BREAKDOWN
// ============================================================================
router.get('/analytics/divisions', async (req, res) => {
  try {
    const cacheKey = 'division-stats';
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    const result = await pool.query(
      `SELECT 
        division,
        total_reports,
        published_reports,
        problem_count,
        positive_count,
        avg_risk_score,
        high_risk_count,
        ROUND(problem_count::NUMERIC / NULLIF(total_reports, 0) * 100, 2) as problem_percentage,
        ROUND((high_risk_count::NUMERIC / NULLIF(total_reports, 0)) * 100, 2) as high_risk_percentage,
        last_updated
      FROM analytics_division
      ORDER BY total_reports DESC`
    );

    setCached(cacheKey, result.rows);
    res.json(result.rows);
  } catch (err) {
    console.error('Division analytics error:', err);
    res.status(500).json({ error: 'Failed to fetch division analytics' });
  }
});

// ============================================================================
// 3. CATEGORY BREAKDOWN
// ============================================================================
router.get('/analytics/categories', async (req, res) => {
  try {
    const cacheKey = 'category-stats';
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    const result = await pool.query(
      `SELECT 
        category,
        total_reports,
        published_reports,
        avg_risk_score,
        ROUND(published_reports::NUMERIC / NULLIF(total_reports, 0) * 100, 2) as publish_rate,
        updated_at
      FROM analytics_category
      ORDER BY total_reports DESC`
    );

    setCached(cacheKey, result.rows);
    res.json(result.rows);
  } catch (err) {
    console.error('Category analytics error:', err);
    res.status(500).json({ error: 'Failed to fetch category analytics' });
  }
});

// ============================================================================
// 4. MODERATION QUEUE STATUS
// ============================================================================
router.get('/analytics/queue', async (req, res) => {
  try {
    const cacheKey = 'queue-status';
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    const result = await pool.query(
      `SELECT * FROM analytics_moderation_queue`
    );

    const data = result.rows[0] || {
      total_pending: 0,
      critical_pending: 0,
      avg_wait_time_seconds: 0
    };

    setCached(cacheKey, data);
    res.json(data);
  } catch (err) {
    console.error('Queue analytics error:', err);
    res.status(500).json({ error: 'Failed to fetch queue analytics' });
  }
});

// ============================================================================
// 5. GEOGRAPHIC HEAT MAP
// ============================================================================
router.get('/analytics/geography', async (req, res) => {
  try {
    const cacheKey = 'geography-heat-map';
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    const result = await pool.query(
      `SELECT 
        division,
        district,
        total_reports,
        published,
        problem_count,
        avg_risk_score,
        ROUND(problem_count::NUMERIC / NULLIF(total_reports, 0) * 100, 2) as problem_percentage,
        latest_report
      FROM analytics_geography
      ORDER BY division, total_reports DESC`
    );

    const grouped = result.rows.reduce((acc, row) => {
      if (!acc[row.division]) acc[row.division] = [];
      acc[row.division].push(row);
      return acc;
    }, {});

    setCached(cacheKey, grouped);
    res.json(grouped);
  } catch (err) {
    console.error('Geography analytics error:', err);
    res.status(500).json({ error: 'Failed to fetch geography analytics' });
  }
});

// ============================================================================
// 6. TRENDING TOPICS (Last 24 hours)
// ============================================================================
router.get('/analytics/trending', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT 
        category,
        SUM(report_count) as total_reports,
        AVG(avg_risk) as avg_risk_score,
        SUM(published_count) as published,
        COUNT(DISTINCT hour) as hours_active
      FROM analytics_trending
      WHERE hour > NOW() - INTERVAL '24 hours'
      GROUP BY category
      ORDER BY total_reports DESC`
    );

    res.json(result.rows);
  } catch (err) {
    console.error('Trending analytics error:', err);
    res.status(500).json({ error: 'Failed to fetch trending data' });
  }
});

// ============================================================================
// 7. RISK DISTRIBUTION
// ============================================================================
router.get('/analytics/risk-distribution', async (req, res) => {
  try {
    const cacheKey = 'risk-distribution';
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    const result = await pool.query(
      `SELECT * FROM analytics_risk_distribution`
    );

    setCached(cacheKey, result.rows);
    res.json(result.rows);
  } catch (err) {
    console.error('Risk distribution error:', err);
    res.status(500).json({ error: 'Failed to fetch risk distribution' });
  }
});

// ============================================================================
// 8. MODERATOR PERFORMANCE
// ============================================================================
router.get('/analytics/moderators', async (req, res) => {
  try {
    const cacheKey = 'moderator-stats';
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    const result = await pool.query(
      `SELECT 
        am.moderator_id,
        u.username,
        am.actions_today,
        am.actions_this_week,
        am.actions_this_month,
        am.avg_review_time_seconds,
        am.approval_rate,
        am.last_action
      FROM analytics_moderator am
      JOIN users u ON am.moderator_id = u.id
      ORDER BY am.actions_this_week DESC`
    );

    setCached(cacheKey, result.rows);
    res.json(result.rows);
  } catch (err) {
    console.error('Moderator analytics error:', err);
    res.status(500).json({ error: 'Failed to fetch moderator analytics' });
  }
});

// ============================================================================
// 9. EXPORT DATA AS CSV
// ============================================================================
router.get('/analytics/export/:dataset', async (req, res) => {
  try {
    const { dataset } = req.params;

    let query;
    let filename;

    switch (dataset) {
      case 'daily':
        query = `SELECT * FROM analytics_daily ORDER BY date DESC`;
        filename = `daily-analytics-${new Date().toISOString()}.csv`;
        break;
      case 'divisions':
        query = `SELECT * FROM analytics_division ORDER BY total_reports DESC`;
        filename = `division-analytics-${new Date().toISOString()}.csv`;
        break;
      case 'reports':
        query = `SELECT id, title, division, district, category, risk_score, status, created_at FROM reports ORDER BY created_at DESC LIMIT 10000`;
        filename = `reports-export-${new Date().toISOString()}.csv`;
        break;
      default:
        return res.status(400).json({ error: 'Invalid dataset' });
    }

    const result = await pool.query(query);

    if (result.rows.length === 0) {
      return res.json({ rows: 0 });
    }

    // Convert to CSV
    const headers = Object.keys(result.rows[0]);
    const csv = [
      headers.join(','),
      ...result.rows.map(row =>
        headers.map(h => {
          const val = row[h];
          if (typeof val === 'string' && val.includes(',')) {
            return `"${val}"`;
          }
          return val;
        }).join(',')
      )
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (err) {
    console.error('Export error:', err);
    res.status(500).json({ error: 'Failed to export data' });
  }
});

// ============================================================================
// 10. SYSTEM HEALTH CHECK (For Monitoring)
// ============================================================================
router.get('/analytics/health', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT 
        (SELECT COUNT(*) FROM reports) as total_reports,
        (SELECT COUNT(*) FROM reports WHERE status = 'pending') as pending_reports,
        (SELECT AVG(risk_score) FROM reports) as avg_risk_score,
        (SELECT MAX(created_at) FROM reports) as latest_report
      `
    );

    res.json({
      status: 'healthy',
      data: result.rows[0],
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({
      status: 'unhealthy',
      error: err.message
    });
  }
});

// ============================================================================
// 11. ADVANCED AGGREGATIONS (Time-Series)
// ============================================================================
router.get('/analytics/time-series/:interval', async (req, res) => {
  try {
    const { interval } = req.params;  // hour, day, week, month
    const { days = 30 } = req.query;

    let dateFormat;
    switch (interval) {
      case 'hour':
        dateFormat = "DATE_TRUNC('hour', created_at)";
        break;
      case 'day':
        dateFormat = "DATE_TRUNC('day', created_at)";
        break;
      case 'week':
        dateFormat = "DATE_TRUNC('week', created_at)";
        break;
      case 'month':
        dateFormat = "DATE_TRUNC('month', created_at)";
        break;
      default:
        return res.status(400).json({ error: 'Invalid interval' });
    }

    const result = await pool.query(
      `SELECT 
        ${dateFormat} as period,
        COUNT(*) as count,
        COUNT(CASE WHEN status = 'published' THEN 1 END) as published,
        COUNT(CASE WHEN category = 'problem' THEN 1 END) as problems,
        AVG(risk_score) as avg_risk
      FROM reports
      WHERE created_at > NOW() - INTERVAL '1 day' * $1
      GROUP BY ${dateFormat}
      ORDER BY period DESC`,
      [days]
    );

    res.json(result.rows);
  } catch (err) {
    console.error('Time-series error:', err);
    res.status(500).json({ error: 'Failed to fetch time-series data' });
  }
});

module.exports = router;
