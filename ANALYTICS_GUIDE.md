# ViralVine Advanced Analytics Guide

## Table of Contents
1. [Overview](#overview)
2. [Analytics Architecture](#analytics-architecture)
3. [Frontend Analytics Dashboard](#frontend-analytics-dashboard)
4. [Backend Event Tracking](#backend-event-tracking)
5. [Data Pipeline](#data-pipeline)
6. [BI Queries & Insights](#bi-queries--insights)
7. [User Behavior Analysis](#user-behavior-analysis)
8. [Trend Detection](#trend-detection)
9. [Implementation Roadmap](#implementation-roadmap)

---

## Overview

The Advanced Analytics system provides:
- **Real-time dashboards** for admin reports
- **User engagement metrics** (active users, churn prediction)
- **Report performance analytics** (engagement by category/location)
- **Trend detection** (emerging issues, trending topics)
- **Predictive insights** (recommendation engine, anomaly detection)
- **Cohort analysis** (user segments, behavior patterns)

### Target Metrics
- **Daily active users (DAU)**: Track user engagement trends
- **Report lifecycle**: Submission → Resolution → Closure tracking
- **User retention**: Day-7, Day-30, Day-90 cohort retention rates
- **Engagement rate**: % of users who upvote/comment within timeframe
- **Report resolution time**: Average time from submission to resolution
- **Trending reports**: Identify rapidly gaining engagement

---

## Analytics Architecture

### Event Collection System

**Events captured:**
```
user_auth
├─ type: login | register | logout
├─ timestamp: ISO 8601
├─ user_id: i32
├─ ip_address: hashed
└─ success: bool

report_interaction
├─ type: create | view | upvote | comment | resolve | close
├─ report_id: i32
├─ user_id: i32
├─ category: string
├─ location: string
├─ timestamp: ISO 8601
└─ duration_ms: i32 (for view events)

system_event
├─ type: api_call | db_query | cache_hit | error
├─ duration_ms: i32
├─ status: success | error
├─ endpoint: string
└─ timestamp: ISO 8601
```

### Storage & Query

**Primary: PostgreSQL** (real-time events, <1 day)
- Table: `analytics_events` (180GB capacity, partitioned by week)
- Table: `user_sessions` (active session tracking)
- Indexes: (user_id, timestamp), (report_id, timestamp), (event_type)

**Archive: S3 Parquet** (historical storage, >7 days)
- Daily snapshots: `s3://viralvine-analytics/events/2024-03-14.parquet`
- Monthly aggregations: `s3://viralvine-analytics/reports/2024-03.parquet`
- Query via: Amazon Athena (SQL on S3)

**Cache: Redis** (aggregated metrics, 24h TTL)
- `metrics:dau:2024-03-14` → 12,456
- `metrics:top_categories:2024-03-14` → [city_issues: 2134, potholes: 1456, ...]
- `metrics:trending:hourly` → [(report_id, momentum_score), ...]

---

## Frontend Analytics Dashboard

### Admin Dashboard Components

**1. Real-time Metrics**
```typescript
// app/admin/analytics/page.tsx

interface DashboardStats {
  dau: number;                           // Daily active users
  reports_today: number;                 // New reports submitted today
  resolution_rate: number;               // % of reports resolved within target time
  engagement_rate: number;               // % of users with interactions
  avg_resolution_hours: number;          // Average hours to resolve
  trending_reports: TrendingReport[];    // Top 5 trending reports
}

export default function AnalyticsDashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [selectedMetric, setSelectedMetric] = useState<'dau' | 'engagement' | 'resolution'>('dau');
  
  useEffect(() => {
    // GraphQL query: dashboard_stats { dau, reports_today, ... }
    fetchAnalytics();
  }, []);

  return (
    <div className="grid grid-cols-4 gap-6">
      {/* KPI Cards */}
      <MetricCard 
        label="Daily Active Users" 
        value={stats?.dau} 
        trend="+12.5%"
        chart={<MiniLineChart data={dauTrend} />}
      />
      <MetricCard 
        label="Reports Today" 
        value={stats?.reports_today} 
        trend="+8.2%"
      />
      <MetricCard 
        label="Resolution Rate" 
        value={`${stats?.resolution_rate}%`} 
        trend="+3.1%"
      />
      <MetricCard 
        label="Avg Resolution" 
        value={`${stats?.avg_resolution_hours}h`} 
        trend="-2.4h"
      />

      {/* Main Chart Section */}
      <div className="col-span-4">
        <h2 className="text-xl font-bold mb-4">Engagement Over Time</h2>
        <EngagementChart 
          metric={selectedMetric}
          data={chartData}
          onMetricChange={setSelectedMetric}
        />
      </div>

      {/* Trending Reports */}
      <div className="col-span-2 border rounded-lg p-4">
        <h3 className="font-bold mb-3">Trending Reports</h3>
        <TrendingList reports={stats?.trending_reports || []} />
      </div>

      {/* Category Breakdown */}
      <div className="col-span-2 border rounded-lg p-4">
        <h3 className="font-bold mb-3">Reports by Category</h3>
        <CategoryChart data={categoryBreakdown} />
      </div>

      {/* User Retention */}
      <div className="col-span-2 border rounded-lg p-4">
        <h3 className="font-bold mb-3">User Retention Cohorts</h3>
        <RetentionTable cohorts={retentionCohorts} />
      </div>

      {/* Location Heatmap */}
      <div className="col-span-2 border rounded-lg p-4">
        <h3 className="font-bold mb-3">Activity Heatmap</h3>
        <LocationHeatmap reports={stats?.trending_reports || []} />
      </div>
    </div>
  );
}
```

**2. Time Series Analysis**
```typescript
// Component for time-series visualization

interface TimeSeriesData {
  timestamp: string;
  value: number;
  trend: 'up' | 'down' | 'stable';
}

function TimeSeriesChart({ data, metric }: Props) {
  return (
    <ResponsiveContainer width="100%" height={300}>
      <ComposedChart data={data}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey="timestamp" />
        <YAxis yAxisId="left" />
        <YAxis yAxisId="right" orientation="right" />
        
        <Tooltip 
          contentStyle={{ backgroundColor: '#f3f4f6' }}
          formatter={(value) => value.toLocaleString()}
        />
        
        <Line 
          yAxisId="left"
          type="monotone" 
          dataKey="value" 
          stroke="#3b82f6" 
          dot={false}
          name="Metric"
        />
        
        <Line 
          yAxisId="right"
          type="monotone" 
          dataKey="trend" 
          stroke="#ef4444" 
          strokeDasharray="5 5"
          name="Trend"
        />
        
        <Legend />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
```

**3. Cohort Retention Analysis**
```typescript
interface CohortData {
  cohort_week: string;
  week_0: number;  // % of users active in week 0 (signup week)
  week_1: number;  // % of week 0 users active in week 1
  week_2: number;  // % of week 0 users active in week 2
  week_4: number;
  week_8: number;
  week_12: number;
}

// SQL Query for Cohort Analysis
const cohortQuery = `
  WITH user_cohorts AS (
    SELECT 
      DATE_TRUNC('week', created_at) as cohort_week,
      user_id,
      COUNT(*) as signup_count
    FROM users
    WHERE created_at >= NOW() - INTERVAL '12 weeks'
    GROUP BY DATE_TRUNC('week', created_at), user_id
  ),
  cohort_activity AS (
    SELECT 
      c.cohort_week,
      FLOOR(EXTRACT(DAY FROM a.activity_date - c.cohort_week) / 7) as week_offset,
      COUNT(DISTINCT c.user_id) as active_users
    FROM user_cohorts c
    LEFT JOIN analytics_events a ON c.user_id = a.user_id
    GROUP BY c.cohort_week, week_offset
  )
  SELECT 
    cohort_week,
    MAX(CASE WHEN week_offset = 0 THEN active_users END) as week_0,
    MAX(CASE WHEN week_offset = 1 THEN active_users END) as week_1,
    MAX(CASE WHEN week_offset = 2 THEN active_users END) as week_2,
    MAX(CASE WHEN week_offset = 4 THEN active_users END) as week_4
  FROM cohort_activity
  GROUP BY cohort_week
  ORDER BY cohort_week DESC;
`;
```

---

## Backend Event Tracking

### Event Capture in Rust/Axum

```rust
// src/analytics.rs

use sqlx::PgPool;
use chrono::Utc;
use serde::Serialize;

#[derive(Serialize, Clone)]
pub enum AnalyticsEvent {
    UserAuthenticated { user_id: i32, event_type: String },
    ReportCreated { user_id: i32, report_id: i32, category: String },
    ReportViewed { user_id: i32, report_id: i32, duration_ms: u32 },
    ReportUpvoted { user_id: i32, report_id: i32 },
    ReportCommented { user_id: i32, report_id: i32 },
    ReportResolved { report_id: i32, resolution_time_hours: i32 },
    ApiCall { endpoint: String, method: String, duration_ms: u32, status: i32 },
}

pub struct AnalyticsService {
    pool: PgPool,
    redis: redis::Client,
}

impl AnalyticsService {
    pub async fn track_event(&self, event: AnalyticsEvent) -> Result<()> {
        // Async insert to avoid blocking request handlers
        let pool = self.pool.clone();
        
        tokio::spawn(async move {
            match event {
                AnalyticsEvent::UserAuthenticated { user_id, event_type } => {
                    sqlx::query(
                        "INSERT INTO analytics_events (event_type, user_id, timestamp) VALUES ($1, $2, NOW())"
                    )
                    .bind(&event_type)
                    .bind(user_id)
                    .execute(&pool)
                    .await
                    .ok();
                },
                AnalyticsEvent::ReportCreated { user_id, report_id, category } => {
                    sqlx::query(
                        "INSERT INTO analytics_events (event_type, user_id, report_id, category, timestamp) VALUES ($1, $2, $3, $4, NOW())"
                    )
                    .bind("report_created")
                    .bind(user_id)
                    .bind(report_id)
                    .bind(&category)
                    .execute(&pool)
                    .await
                    .ok();
                },
                _ => {}
            }
        });
        
        Ok(())
    }

    pub async fn get_dau(&self, date: chrono::NaiveDate) -> Result<i32> {
        let count: i32 = sqlx::query_scalar(
            "SELECT COUNT(DISTINCT user_id) FROM analytics_events WHERE DATE(timestamp) = $1"
        )
        .bind(date)
        .fetch_one(&self.pool)
        .await?;
        
        Ok(count)
    }

    pub async fn get_trending_reports(&self, limit: i32) -> Result<Vec<TrendingReport>> {
        let trending: Vec<(i32, String, f64)> = sqlx::query_as(
            r#"
            SELECT 
              r.id,
              r.title,
              (
                COUNT(DISTINCT CASE WHEN a.event_type = 'report_upvoted' AND a.timestamp > NOW() - INTERVAL '24 hours' THEN a.user_id END) * 0.5 +
                COUNT(DISTINCT CASE WHEN a.event_type = 'report_commented' AND a.timestamp > NOW() - INTERVAL '24 hours' THEN a.user_id END) * 0.3 +
                COUNT(DISTINCT CASE WHEN a.event_type = 'report_viewed' AND a.timestamp > NOW() - INTERVAL '24 hours' THEN a.user_id END) * 0.2
              ) as momentum_score
            FROM reports r
            LEFT JOIN analytics_events a ON r.id = a.report_id
            WHERE r.created_at > NOW() - INTERVAL '7 days'
            GROUP BY r.id, r.title
            HAVING momentum_score > 0
            ORDER BY momentum_score DESC
            LIMIT $1
            "#
        )
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;
        
        Ok(trending.into_iter().map(|(id, title, score)| TrendingReport {
            id,
            title,
            momentum_score: score,
        }).collect())
    }
}

// Middleware to track API calls
pub async fn analytics_middleware<B>(
    req: Request<B>,
    next: Next,
) -> Response {
    let method = req.method().clone();
    let uri = req.uri().clone();
    let start = Instant::now();
    
    let response = next.run(req).await;
    
    let duration = start.elapsed().as_millis() as u32;
    let status = response.status().as_u16() as i32;
    
    // Track asynchronously
    tokio::spawn(async move {
        // Insert to analytics database
    });
    
    response
}
```

---

## Data Pipeline

### ETL: PostgreSQL → Parquet → Analytics

```yaml
# analytics-pipeline.yaml (Airflow DAG)

name: ViralVine Analytics Pipeline
schedule_interval: "@daily"

tasks:
  # 1. Extract events from PostgreSQL
  extract_events:
    operator: PostgresOperator
    sql: |
      SELECT * FROM analytics_events 
      WHERE timestamp >= '{{ ds }}' AND timestamp < '{{ ds }} 23:59:59'
    output: /tmp/events.csv
    
  # 2. Transform to Parquet
  transform_parquet:
    operator: PythonOperator
    python_callable: csv_to_parquet
    inputs:
      - /tmp/events.csv
    outputs:
      - /tmp/events.parquet
    
  # 3. Upload to S3
  upload_s3:
    operator: S3FileOperator
    local_path: /tmp/events.parquet
    s3_path: s3://viralvine-analytics/events/{{ ds }}.parquet
    
  # 4. Compute aggregations
  aggregate_metrics:
    operator: PythonOperator
    python_callable: aggregate_daily_metrics
    depends_on:
      - extract_events
    outputs:
      - dau
      - engagement_rate
      - category_breakdown
      - trending_reports
    
  # 5. Cache in Redis
  cache_metrics:
    operator: RedisOperator
    keys:
      metrics:dau:{{ ds }}: "{{ ti.xcom_pull('aggregate_metrics', 'dau') }}"
      metrics:engagement:{{ ds }}: "{{ ti.xcom_pull('aggregate_metrics', 'engagement_rate') }}"
    ttl: 86400  # 24 hours
```

---

## BI Queries & Insights

### Common Analysis Queries

**1. User Growth & Churn**
```sql
-- Weekly new users and churn rate
WITH weekly_cohorts AS (
  SELECT 
    DATE_TRUNC('week', created_at) as week,
    COUNT(*) as new_users
  FROM users
  WHERE created_at >= NOW() - INTERVAL '12 weeks'
  GROUP BY DATE_TRUNC('week', created_at)
),
churn_calculation AS (
  SELECT 
    wc.week,
    wc.new_users,
    COUNT(DISTINCT CASE 
      WHEN ae.timestamp < (wc.week + INTERVAL '14 days') THEN ae.user_id 
    END) as active_at_week_2,
    ROUND(100.0 * (1 - COUNT(DISTINCT CASE 
      WHEN ae.timestamp < (wc.week + INTERVAL '14 days') THEN ae.user_id 
    END) / wc.new_users), 2) as churn_rate
  FROM weekly_cohorts wc
  LEFT JOIN analytics_events ae ON ae.user_id IN (
    SELECT id FROM users WHERE DATE_TRUNC('week', created_at) = wc.week
  )
  GROUP BY wc.week, wc.new_users
)
SELECT * FROM churn_calculation ORDER BY week DESC;
```

**2. Category Performance Matrix**
```sql
-- Top categories by engagement & resolution
SELECT 
  category,
  COUNT(*) as total_reports,
  COUNT(DISTINCT user_id) as unique_contributors,
  ROUND(AVG(upvote_count), 2) as avg_engagement,
  ROUND(100.0 * COUNT(CASE WHEN status = 'resolved' END) / COUNT(*), 1) as resolution_rate,
  ROUND(AVG(EXTRACT(EPOCH FROM (resolved_at - created_at))/3600), 1) as avg_resolution_hours
FROM reports
WHERE created_at >= NOW() - INTERVAL '30 days'
GROUP BY category
ORDER BY total_reports DESC;
```

**3. High-Value User Identification**
```sql
-- Users by lifetime value (engagement + contributions)
SELECT 
  u.id,
  u.email,
  COUNT(DISTINCT r.id) as reports_submitted,
  COALESCE(SUM(r.upvote_count), 0) as total_upvotes_received,
  COUNT(DISTINCT c.id) as comments_made,
  (COUNT(DISTINCT r.id) * 10 + COALESCE(SUM(r.upvote_count), 0) * 1 + COUNT(DISTINCT c.id) * 5) as ltv_score,
  MAX(GREATEST(r.created_at, c.created_at, u.created_at)) as last_activity
FROM users u
LEFT JOIN reports r ON u.id = r.user_id
LEFT JOIN comments c ON u.id = c.user_id
GROUP BY u.id, u.email
HAVING (COUNT(DISTINCT r.id) * 10 + COALESCE(SUM(r.upvote_count), 0) * 1 + COUNT(DISTINCT c.id) * 5) > 100
ORDER BY ltv_score DESC
LIMIT 100;
```

---

## User Behavior Analysis

### Engagement Scoring Model

```typescript
// Engagement score calculation (0-100)

interface UserEngagementProfile {
  user_id: number;
  score: number;
  category: 'highly_engaged' | 'moderately_engaged' | 'inactive';
  segments: string[];
}

function calculateEngagementScore(user: User, metrics: UserMetrics): number {
  let score = 0;

  // Activity frequency (0-30 points)
  const daysActive = metrics.days_active_last_30;
  score += Math.min(30, daysActive);

  // Report contributions (0-20 points)
  const reportCount = metrics.reports_submitted;
  score += Math.min(20, reportCount);

  // Engagement (upvotes + comments) (0-30 points)
  const engagement = (metrics.upvotes_received + metrics.comments_made) / 50;
  score += Math.min(30, engagement);

  // Time investment (0-20 points)
  const avgSessionDuration = metrics.avg_session_duration_minutes;
  score += Math.min(20, avgSessionDuration / 5);

  return Math.round(score);
}

function segmentUser(profile: UserEngagementProfile): string[] {
  const segments: string[] = [];

  if (profile.score >= 70) {
    segments.push('highly_engaged');
  } else if (profile.score >= 40) {
    segments.push('moderately_engaged');
  } else {
    segments.push('at_risk');
  }

  // Behavioral segmentation
  if (metrics.upvotes_received > metrics.reports_submitted * 2) {
    segments.push('community_validator');
  }
  if (metrics.reports_submitted > 5 && metrics.avg_resolution_time > 48) {
    segments.push('issue_reporter');
  }
  if (metrics.comments_made > 20) {
    segments.push('community_leader');
  }

  return segments;
}
```

---

## Trend Detection

### Anomaly & Trend Detection

```python
# analytics/trend_detection.py

import numpy as np
from scipy import stats
from dataclasses import dataclass

@dataclass
class Trend:
    metric: str
    direction: str  # 'up', 'down', 'stable'
    magnitude: float
    confidence: float
    
def detect_trend(time_series: list[float], window: int = 7) -> Trend:
    """Detect trends using simple linear regression"""
    
    # Split series into two halves
    mid = len(time_series) // 2
    recent = time_series[mid:]
    
    # Calculate slopes
    x = np.arange(len(recent))
    slope, intercept, r_value, p_value, std_err = stats.linregress(x, recent)
    
    direction = 'up' if slope > 0 else 'down' if slope < 0 else 'stable'
    magnitude = abs(slope)
    confidence = r_value ** 2  # R-squared: how well line fits
    
    return Trend(
        metric='dau',
        direction=direction,
        magnitude=magnitude,
        confidence=confidence
    )

def detect_anomalies(time_series: list[float], sensitivity: float = 2.0) -> list[int]:
    """Detect anomalies using Z-score method"""
    
    mean = np.mean(time_series)
    std = np.std(time_series)
    
    anomalies = []
    for i, value in enumerate(time_series):
        z_score = abs((value - mean) / std)
        if z_score > sensitivity:
            anomalies.append(i)
    
    return anomalies
```

---

## Implementation Roadmap

### Phase 12 Timeline

**Week 1: Foundation (Days 1-3)**
- [x] GraphQL API for data access (done: schema + resolvers)
- [ ] Event tracking middleware (Axum integration)
- [ ] PostgreSQL analytics tables + indexes
- [ ] Redis caching layer setup

**Week 2: Dashboard (Days 4-6)**
- [ ] Admin analytics UI (Next.js component library)
- [ ] Real-time KPI cards (WebSocket updates)
- [ ] Time-series charting (Recharts integration)
- [ ] Cohort retention tables

**Week 3: Analytics Engine (Days 7-10)**
- [ ] Aggregation queries + daily jobs
- [ ] Trend detection algorithms
- [ ] Anomaly detection system
- [ ] Recommendation engine ranking

**Week 4: Integration & Testing (Days 11-14)**
- [ ] End-to-end testing (synthetic data)
- [ ] Performance benchmarking (<500ms dashboard loads)
- [ ] Documentation & API guides
- [ ] Production deployment checklist

### Success Metrics

| Metric | Target | Status |
|--------|--------|--------|
| Dashboard load time | <500ms | ⏳ |
| API response time (analytics queries) | <1s | ⏳ |
| Data accuracy (vs raw counts) | >99% | ⏳ |
| Trend detection accuracy | >85% | ⏳ |
| User adoption (admin usage) | >80% | ⏳ |

---

## Conclusion

The Advanced Analytics system transforms ViralVine from a platform with activity tracking into an intelligent, data-driven system with:

- 📊 **Real-time insights** on user engagement and report performance
- 🎯 **Cohort analysis** to reduce churn and improve retention
- 🚀 **Recommendation engine** for personalized user experience
- 📈 **Trend detection** to identify emerging community issues
- 🔮 **Predictive models** for proactive platform optimization

This infrastructure enables:
- Better user retention (segment at-risk users)
- Higher engagement (personalized recommendations)
- Faster response times (data-driven triage of reports)
- Community health (identification of systemic issues)

**Next Phase**: Recommendation engine training pipeline + predictive anomaly detection
