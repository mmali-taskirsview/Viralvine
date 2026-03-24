# Database Query Optimization - Phase 11

## Overview

Query optimization ensures the ViralVine backend processes requests efficiently. This guide covers indexing strategies, execution plan analysis, and performance tuning.

**Optimization Targets:**
- Home feed queries: < 100ms for 20 reports
- Search queries: < 500ms for 1000 results
- Admin moderation queue: < 50ms
- Analytics aggregations: < 2000ms

## 1. Index Strategy

### 1.1 Essential Indexes for ViralVine

```sql
-- == REPORTS TABLE INDEXES ==

-- Primary key (automatic)
CREATE TABLE reports (
    id BIGSERIAL PRIMARY KEY,
    -- ... columns
);

-- 1. Home feed queries (most common)
-- Query: SELECT * FROM reports ORDER BY created_at DESC LIMIT 20
CREATE INDEX idx_reports_created_desc 
  ON reports(created_at DESC) 
  WHERE status = 'published';

-- 2. Filter by division (geographical queries)
-- Query: SELECT * FROM reports WHERE division = 'Dhaka' AND created_at > now() - interval '7 days'
CREATE INDEX idx_reports_division_created 
  ON reports(division, created_at DESC) 
  INCLUDE (title, category, risk_score);  -- Include columns for index-only scans

-- 3. Search by district
CREATE INDEX idx_reports_district 
  ON reports(district, status) 
  WHERE status IN ('published', 'pending');

-- 4. Category filtering
CREATE INDEX idx_reports_category_created 
  ON reports(category, created_at DESC) 
  WHERE status = 'published';

-- 5. Pending moderation queue (critical for admin)
CREATE INDEX idx_reports_pending_risk 
  ON reports(risk_score DESC, created_at DESC) 
  WHERE status = 'pending';

-- 6. Full-text search on title/details
CREATE INDEX idx_reports_title_fts 
  ON reports USING GiST(to_tsvector('english', title || ' ' || COALESCE(details, '')));

-- 7. Time-series queries (reports per day)
CREATE INDEX idx_reports_created_only 
  ON reports(created_at);

-- == USERS TABLE INDEXES ==

-- 1. Authentication (login)
CREATE INDEX idx_users_email_password 
  ON users(email) 
  WHERE deleted_at IS NULL;

-- 2. User by division (location-based features)
CREATE INDEX idx_users_division 
  ON users(division) 
  WHERE deleted_at IS NULL;

-- == MODERATION_ACTIONS TABLE ==

-- 1. Find actions for a report
CREATE INDEX idx_moderation_report_id 
  ON moderation_actions(report_id);

-- 2. Find moderator actions (audit trail)
CREATE INDEX idx_moderation_moderator_created 
  ON moderation_actions(moderator_id, created_at DESC);

-- == REFRESH_TOKENS TABLE ==

-- 1. Token lookup (authentication)
CREATE INDEX idx_refresh_tokens_token_expires 
  ON refresh_tokens(token, expires_at) 
  WHERE revoked = false;

-- == FACEBOOK_SOURCES TABLE ==

-- 1. Find sources by division
CREATE INDEX idx_facebook_sources_division 
  ON facebook_sources(division, status);

-- 2. Find sources by page_id (graph API lookups)
CREATE INDEX idx_facebook_sources_page_id 
  ON facebook_sources(page_id) 
  WHERE active = true;

-- == AUDIT_LOGS TABLE ==

-- 1. Find logs by action and date
CREATE INDEX idx_audit_logs_action_created 
  ON audit_logs(action, created_at DESC);
```

### 1.2 Composite Index Design

```sql
-- Multi-column indexes for common query patterns
-- Rule: Use columns in equality filters first, then range filters, then sort

-- ✅ GOOD: Supports queries with division = X AND created_at > Y
CREATE INDEX idx_good_composite 
  ON reports(division, created_at DESC, status);

-- ❌ BAD: Wrong column order prevents index usage for division + created_at
CREATE INDEX idx_bad_composite 
  ON reports(created_at, division, status);

-- ✅ GOOD: Includes columns for index-only scan (no heap lookup)
CREATE INDEX idx_index_only_scan 
  ON reports(division, created_at DESC) 
  INCLUDE (title, category);
```

### 1.3 Partial Indexes (Index Live Data Only)

```sql
-- Don't index archived/soft-deleted data
CREATE INDEX idx_reports_active 
  ON reports(created_at DESC) 
  WHERE deleted_at IS NULL 
    AND status IN ('published', 'pending');

-- Only index recent data (last 90 days)
CREATE INDEX idx_reports_recent 
  ON reports(created_at DESC) 
  WHERE created_at > NOW() - INTERVAL '90 days';
```

### 1.4 Index Maintenance

```sql
-- Rebuild fragmented indexes (> 30% bloat)
REINDEX INDEX idx_reports_created_desc;

-- Analyze to update statistics
ANALYZE reports;

-- Check index size
SELECT schemaname, tablename, indexname,
  pg_size_pretty(pg_relation_size(indexrelid)) as index_size
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY pg_relation_size(indexrelid) DESC;

-- Find unused indexes (candidates for deletion)
SELECT schemaname, tablename, indexname,
  idx_scan, idx_tup_read, idx_tup_fetch
FROM pg_stat_user_indexes
WHERE idx_scan = 0
ORDER BY pg_relation_size(indexrelid) DESC;
```

## 2. Query Analysis & Execution Plans

### 2.1 EXPLAIN ANALYZE (Query Plan)

```sql
-- Analyze slow query
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
SELECT * FROM reports 
WHERE division = 'Dhaka' 
  AND status = 'published'
  AND created_at > NOW() - INTERVAL '30 days'
ORDER BY created_at DESC
LIMIT 20;

-- Read output:
-- - "actual_time" should match "predicted_time"
-- - "Buffers": shared_hit (cache), shared_read (disk)
-- - "Rows": actual vs planned should be similar
```

### 2.2 Common Query Patterns

#### Pattern 1: Home Feed

```sql
-- ❌ SLOW: Full table scan with sorting
SELECT * FROM reports 
ORDER BY created_at DESC 
LIMIT 20;

-- ✅ FAST: Use index
SELECT * FROM reports 
WHERE status = 'published'
ORDER BY created_at DESC 
LIMIT 20;
-- Uses: idx_reports_created_desc

-- Plan expected:
-- Limit
--   → Index Scan using idx_reports_created_desc
--     Rows: 20, Time: ~5ms
```

#### Pattern 2: Filter by Division + Date

```sql
-- ❌ SLOW: Multiple sequential scans
SELECT * FROM reports 
WHERE division = 'Dhaka' 
  AND created_at > NOW() - INTERVAL '7 days'
  AND status = 'published'
ORDER BY created_at DESC;

-- ✅ FAST: Composite index
-- Uses: idx_reports_division_created
CREATE INDEX IF NOT EXISTS idx_reports_division_created 
  ON reports(division, created_at DESC) 
  WHERE status = 'published';

-- Plan expected:
-- Index Scan using idx_reports_division_created
--   Index Cond: (division = 'Dhaka' AND created_at > ...)
--   Rows: 234, Time: ~12ms
```

#### Pattern 3: Search (Full-Text)

```sql
-- ❌ SLOW: LIKE on unindexed text
SELECT * FROM reports 
WHERE title LIKE '%flood%' OR details LIKE '%flood%';

-- ✅ FAST: Full-text search index
CREATE INDEX idx_reports_fts 
  ON reports USING GiST(
    to_tsvector('english', title || ' ' || COALESCE(details, ''))
  );

-- Query with FTS
SELECT * FROM reports 
WHERE to_tsvector('english', title || ' ' || COALESCE(details, '')) 
      @@ to_tsquery('english', 'flood')
ORDER BY ts_rank_cd(
  to_tsvector('english', title || ' ' || details),
  to_tsquery('english', 'flood')
) DESC;

-- Plan expected:
-- Index Scan using idx_reports_fts
--   Index Cond: (to_tsvector(...) @@ to_tsquery(...))
```

#### Pattern 4: Aggregation (Analytics)

```sql
-- ❌ SLOW: Full table scan
SELECT category, COUNT(*) 
FROM reports 
GROUP BY category;

-- ✅ FAST: Aggregate on indexed column
-- Use materialized view updated periodically
CREATE MATERIALIZED VIEW reports_by_category AS
SELECT category, COUNT(*) as count, MAX(created_at) as last_updated
FROM reports 
WHERE status = 'published'
GROUP BY category;

-- Refresh periodically (every hour)
REFRESH MATERIALIZED VIEW CONCURRENTLY reports_by_category;

-- Query the view (instant result)
SELECT * FROM reports_by_category;
```

### 2.3 Query Optimization Ladder

Test each level until query meets SLA:

```sql
-- Level 1: Use WHERE clause with indexed columns
-- Reduce: 1,000,000 rows → 10,000 rows
SELECT * FROM reports WHERE division = 'Dhaka';

-- Level 2: Add date filtering
-- Reduce: 10,000 rows → 500 rows
SELECT * FROM reports 
WHERE division = 'Dhaka' 
  AND created_at > NOW() - INTERVAL '7 days';

-- Level 3: Filter by status
-- Reduce: 500 rows → 400 rows
SELECT * FROM reports 
WHERE division = 'Dhaka' 
  AND created_at > NOW() - INTERVAL '7 days'
  AND status = 'published';

-- Level 4: Pagination instead of LIMIT
-- Reduce: fetch 400 rows → fetch 20 rows with LIMIT
SELECT * FROM reports 
WHERE division = 'Dhaka' 
  AND created_at > NOW() - INTERVAL '7 days'
  AND status = 'published'
ORDER BY created_at DESC
LIMIT 20 OFFSET 0;

-- Level 5: Index-only scan (INCLUDE columns)
-- Reduce: disk I/O by reading only index, not heap
SELECT id, title, created_at FROM reports 
WHERE division = 'Dhaka' 
  AND created_at > NOW() - INTERVAL '7 days'
  AND status = 'published'
ORDER BY created_at DESC
LIMIT 20;
-- Requires: idx_reports_division_created INCLUDE (title)
```

## 3. Connection Pool Tuning

### 3.1 PgBouncer Configuration

```ini
[pgbouncer]
# Connection pool settings
pool_mode = transaction  # Release connection after each transaction

# Pool sizing
max_client_conn = 1000        # Total client connections
default_pool_size = 25        # Connections per database
min_pool_size = 10           # Maintain minimum connections
reserve_pool_size = 5         # Emergency connections
reserve_pool_timeout = 3      # Wait 3s for reserve pool

# Timeouts
server_lifetime = 3600        # Recycle connections after 1 hour
server_idle_timeout = 600     # Close idle connections after 10 min
query_timeout = 0             # No query timeout
client_idle_timeout = 900     # Close idle clients after 15 min
```

### 3.2 Calculate Pool Size

```
pool_size = (core_count * 2) + effective_spin_disk_count

For 8-core machine:
pool_size = (8 * 2) + 1 = 17 connections

For high-concurrency app:
pool_size = 25 connections
```

## 4. Schema Optimization

### 4.1 Data Type Selection

```sql
-- ✅ GOOD: Efficient storage and comparison
CREATE TABLE reports (
    id BIGINT PRIMARY KEY,           -- 8 bytes (vs SERIAL 4 bytes but can overflow)
    division VARCHAR(50) NOT NULL,   -- Fixed size for common values
    risk_score SMALLINT,              -- 2 bytes (0-100 range)
    status VARCHAR(20),               -- 20 bytes
    created_at TIMESTAMP NOT NULL,    -- 8 bytes (faster than TEXT)
    updated_at TIMESTAMP,             -- 8 bytes
    version INT DEFAULT 1             -- Track changes for optimistic locking
);

-- ❌ BAD: Inefficient types
CREATE TABLE reports (
    id TEXT PRIMARY KEY,              -- 36 bytes for UUID (vs 8 bytes for BIGINT)
    division TEXT,                    -- 4+ bytes overhead vs VARCHAR(50)
    risk_score NUMERIC(5,2),          -- 16 bytes (vs SMALLINT 2 bytes)
    status TEXT,                      -- 4+ bytes overhead vs VARCHAR(20)
    created_at TEXT,                  -- Can't index/compare efficiently
);
```

### 4.2 Normalization vs Denormalization Trade-off

```sql
-- ✅ NORMALIZED: Good for writes, requires joins for reads
CREATE TABLE reports (...);
CREATE TABLE report_tags (
    id BIGINT PRIMARY KEY,
    report_id BIGINT REFERENCES reports(id),
    tag_name VARCHAR(50)
);

-- Query: SELECT reports.*, tags FROM reports
-- JOIN report_tags ON reports.id = report_tags.report_id
-- Performance: Single join, 2x read cost

-- ❌ DENORMALIZED: Good for reads, requires updates
ALTER TABLE reports ADD COLUMN tags TEXT[];  -- JSON array

-- Query: SELECT * FROM reports
-- Performance: Single table scan, 1x read cost
-- Trade-off: INSERT/UPDATE must maintain array consistency
```

## 5. Caching Strategy

### 5.1 Cache Levels

```
┌────────────────────────────────────────────┐
│ Level 1: Application Cache (Node.js)       │
│ - In-memory LRU cache                      │
│ - TTL: 5-60 seconds                        │
│ - Hit ratio: 60-80%                        │
└────────────────────────────────────────────┘
                ↓ (miss)
┌────────────────────────────────────────────┐
│ Level 2: Distributed Cache (Redis)         │
│ - Shared across app instances              │
│ - TTL: 1-5 minutes                         │
│ - Hit ratio: 70-90%                        │
└────────────────────────────────────────────┘
                ↓ (miss)
┌────────────────────────────────────────────┐
│ Level 3: Database Cache (PostgreSQL)       │
│ - Shared buffers (8GB default)             │
│ - OS page cache                            │
│ - SSD/NVMe storage                         │
└────────────────────────────────────────────┘
                ↓ (miss)
┌────────────────────────────────────────────┐
│ Level 4: Original Data Source              │
│ (Disk I/O - to be avoided)                 │
└────────────────────────────────────────────┘
```

### 5.2 Cache-Aside Pattern

```javascript
// Get reports from cache or database
async function getReports(division, limit = 20) {
  const cacheKey = `reports:${division}:latest`;
  
  // Level 1: In-memory cache
  let reports = inMemoryCache.get(cacheKey);
  if (reports) {
    return { source: 'memory', data: reports };
  }
  
  // Level 2: Redis cache
  const cached = await redis.get(cacheKey);
  if (cached) {
    inMemoryCache.set(cacheKey, cached, 60);  // 60s TTL
    return { source: 'redis', data: JSON.parse(cached) };
  }
  
  // Level 3: Database query
  const dbResult = await db.query(
    'SELECT * FROM reports WHERE division = $1 ORDER BY created_at DESC LIMIT $2',
    [division, limit]
  );
  
  // Populate cache levels
  inMemoryCache.set(cacheKey, dbResult.rows, 60);
  await redis.setex(cacheKey, 300, JSON.stringify(dbResult.rows));  // 5 min
  
  return { source: 'database', data: dbResult.rows };
}
```

## 6. Monitoring & Alerting

### 6.1 Key Database Metrics

```yaml
# prometheus-alerts.yml
- alert: SlowQueries
  expr: rate(pg_slow_queries_total[5m]) > 0.1
  annotations:
    summary: "High rate of slow queries"

- alert: ConnectionPoolExhausted
  expr: pg_stat_activity_count > 95
  annotations:
    summary: "Connection pool near capacity"

- alert: CacheHitRatioLow
  expr: redis_keyspace_hits_total / (redis_keyspace_hits_total + redis_keyspace_misses_total) < 0.7
  annotations:
    summary: "Redis cache hit ratio below 70%"

- alert: IndexBloat
  expr: pg_index_bloat_ratio > 0.4
  annotations:
    summary: "Index bloat exceeds 40%"
```

### 6.2 Performance Dashboard (Grafana)

```json
{
  "dashboard": {
    "title": "Database Optimization",
    "panels": [
      {
        "title": "Query Latency (p50, p95, p99)",
        "targets": [
          {
            "expr": "histogram_quantile(0.50, rate(db_query_duration_seconds_bucket[5m]))"
          },
          {
            "expr": "histogram_quantile(0.95, rate(db_query_duration_seconds_bucket[5m]))"
          },
          {
            "expr": "histogram_quantile(0.99, rate(db_query_duration_seconds_bucket[5m]))"
          }
        ]
      },
      {
        "title": "Index Usage",
        "expr": "pg_stat_user_indexes_idx_scan"
      },
      {
        "title": "Cache Hit Ratio",
        "expr": "redis_keyspace_hits_total / (redis_keyspace_hits_total + redis_keyspace_misses_total)"
      }
    ]
  }
}
```

## 7. Benchmarking Tool

### 7.1 pgbench for Load Testing

```bash
# Initialize test database
pgbench -i -s 100 viralvine

# Run benchmark (10 clients, 5 minutes)
pgbench -c 10 -j 2 -T 300 viralvine

# Output shows TPS (transactions per second) and latency
# Average latency: 14.523 ms
# Transactions per second: 687.3
```

### 7.2 Custom Benchmark

```sql
-- Test home feed query performance
DO $$
DECLARE
  start_time TIMESTAMP;
  end_time TIMESTAMP;
  duration INTEGER;
BEGIN
  start_time := CLOCK_TIMESTAMP();
  
  FOR i IN 1..1000 LOOP
    PERFORM * FROM reports 
    WHERE status = 'published'
    ORDER BY created_at DESC
    LIMIT 20;
  END LOOP;
  
  end_time := CLOCK_TIMESTAMP();
  duration := EXTRACT(EPOCH FROM (end_time - start_time)) * 1000;
  
  RAISE NOTICE 'Executed 1000 queries in % ms (% ms/query)', 
    duration, duration::FLOAT / 1000;
END $$;
```

## 8. Troubleshooting Performance Issues

### 8.1 High CPU Usage

```sql
-- Find long-running queries
SELECT pid, usename, state, query, query_start
FROM pg_stat_activity
WHERE state != 'idle' 
  AND query_start < NOW() - INTERVAL '1 minute'
ORDER BY query_start ASC;

-- Kill long query if needed
SELECT pg_terminate_backend(pid)
WHERE pid = 12345;
```

### 8.2 High Memory Usage

```sql
-- Check shared buffers utilization
SELECT 
  (sum_heap_blks_read + sum_heap_blks_hit) as total_reads,
  sum_heap_blks_hit / NULLIF(sum_heap_blks_read + sum_heap_blks_hit, 0) as cache_ratio
FROM pg_statio_user_tables;
```

### 8.3 Disk I/O Bottleneck

```bash
# Monitor disk I/O
iostat -x 1

# Look for:
# - %util > 80% (disk saturated)
# - reads/sec high
# - writes/sec high
```

## 9. Reference

- [PostgreSQL Query Planning](https://www.postgresql.org/docs/current/sql-explain.html)
- [Index Types](https://www.postgresql.org/docs/current/indexes-types.html)
- [pgBench Tool](https://www.postgresql.org/docs/current/pgbench.html)
- [Query Performance Insights](https://use-the-index-luke.com/)
