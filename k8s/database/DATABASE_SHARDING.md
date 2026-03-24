# Database Sharding Strategy - Phase 11

## Overview

Sharding partitions data horizontally across multiple database nodes to scale writes, improve query performance, and distribute disk I/O.

**ViralVine Sharding Plan:**
- **Primary Shard Key:** geographic location (division/district)
- **Secondary Shard Key:** time-based for reports (by date range)
- **Shard Count:** 8 shards (expandable to 16)

```
┌─────────────────────────────────────────────────────────┐
│ Sharding Coordinator Service (Route Decision)           │
└─────────────────────────────────────────────────────────┘
            ↓              ↓              ↓
┌───────────────────┐ ┌───────────────────┐ ┌───────────────────┐
│  Shard 0-2        │ │  Shard 3-5        │ │  Shard 6-7        │
│ (Dhaka, Sylhet)   │ │ (Ctg, Rajshahi)   │ │ (Khulna, Barishal)│
│ DB Node 1         │ │ DB Node 2         │ │ DB Node 3         │
└───────────────────┘ └───────────────────┘ └───────────────────┘
```

## 1. Shard Key Selection

### 1.1 Geographic Sharding (Primary)

**Shard Distribution by Bangladesh Divisions:**

| Shard ID | Divisions | Node | Capacity |
|----------|-----------|------|----------|
| 0 | Dhaka | db-shard-0 | 2TB |
| 1 | Chittagong | db-shard-1 | 2TB |
| 2 | Rajshahi | db-shard-2 | 2TB |
| 3 | Khulna | db-shard-3 | 2TB |
| 4 | Barisal | db-shard-4 | 2TB |
| 5 | Sylhet | db-shard-5 | 2TB |
| 6 | Rangpur | db-shard-6 | 2TB |
| 7 | Mymensingh | db-shard-7 | 2TB |

**Shard Key Function:**

```javascript
// Sharding key calculator for reports
function getReportShard(division) {
  const shardMap = {
    'dhaka': 0,
    'chittagong': 1,
    'rajshahi': 2,
    'khulna': 3,
    'barisal': 4,
    'sylhet': 5,
    'rangpur': 6,
    'mymensingh': 7
  };
  
  const normalizedDivision = division.toLowerCase().trim();
  return shardMap[normalizedDivision] || 0;  // default to Dhaka
}

// Example usage
const shardId = getReportShard('Chittagong');  // returns 1
const dbNode = `postgres-shard-${shardId}`;    // postgres-shard-1
```

### 1.2 Time-Based Secondary Sharding (Reports Archive)

For historical reports, implement time-based partitioning:

```sql
-- Create range-partitioned reports table
CREATE TABLE reports_partitioned (
    id BIGSERIAL,
    division VARCHAR(255) NOT NULL,
    district VARCHAR(255) NOT NULL,
    title TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

-- Create monthly partitions for 2024-2026
CREATE TABLE reports_2024_01 PARTITION OF reports_partitioned
    FOR VALUES FROM ('2024-01-01') TO ('2024-02-01');
CREATE TABLE reports_2024_02 PARTITION OF reports_partitioned
    FOR VALUES FROM ('2024-02-01') TO ('2024-03-01');
-- ... create for each month

-- Rolling window: auto-archive old reports to cheaper storage
ALTER TABLE reports SET TABLESPACE archive_storage
WHERE created_at < NOW() - INTERVAL '6 months';
```

## 2. Schema Distribution

### 2.1 Global Tables (No Sharding)

These tables exist on all shards:

```sql
-- Copy to each shard node

-- Users table (distributed copy)
CREATE TABLE users (
    id BIGSERIAL PRIMARY KEY,
    username VARCHAR(255) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    division VARCHAR(255) NOT NULL,  -- Used for read shard selection
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Metadata table (must be identical on all shards)
CREATE TABLE shard_metadata (
    shard_id INT PRIMARY KEY,
    division VARCHAR(255) NOT NULL,
    node_name VARCHAR(255) NOT NULL,
    capacity_gb BIGINT,
    row_count BIGINT,
    last_synced TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Insert shard metadata on each node
INSERT INTO shard_metadata (shard_id, division, node_name, capacity_gb)
VALUES
  (0, 'Dhaka', 'db-shard-0', 2000),
  (1, 'Chittagong', 'db-shard-1', 2000),
  (2, 'Rajshahi', 'db-shard-2', 2000),
  -- ... etc for all 8 shards
ON CONFLICT (shard_id) DO UPDATE SET last_synced = CURRENT_TIMESTAMP;
```

### 2.2 Sharded Tables (Division-Based)

```sql
-- Reports table: sharded by division
CREATE TABLE reports (
    id BIGSERIAL PRIMARY KEY,
    division VARCHAR(255) NOT NULL,  -- SHARD KEY: Cannot be NULL
    district VARCHAR(255) NOT NULL,
    upazila VARCHAR(255),
    title TEXT NOT NULL,
    details TEXT,
    category VARCHAR(50),  -- problem, positive, resolved
    risk_score INT,
    fb_link TEXT,
    status VARCHAR(50) DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT check_division NOT NULL (division)
);

CREATE INDEX idx_reports_division_created ON reports(division, created_at DESC);
CREATE INDEX idx_reports_district ON reports(district);
CREATE INDEX idx_reports_status ON reports(status) WHERE status = 'pending';
```

### 2.3 Shard-Local Tables (Each Shard Has Own Copy)

```sql
-- Moderation actions: sharded alongside reports
CREATE TABLE moderation_actions (
    id BIGSERIAL PRIMARY KEY,
    report_id BIGINT NOT NULL REFERENCES reports(id),
    moderator_id BIGINT NOT NULL REFERENCES users(id),
    action VARCHAR(50),  -- approve, reject, flag
    reason TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_moderation_report_id ON moderation_actions(report_id);
```

## 3. SQL Proxy Layer (Sharding Router)

### 3.1 PgPartman for Automatic Partitioning

```sql
-- Install pgpartman extension on primary node
CREATE EXTENSION pgpartman SCHEMA pgpartman;

-- Set up automatic daily partitions for reports
SELECT pgpartman.create_parent('public.reports', 'created_at', 'native', 'daily');

-- Schedule maintenance job to create new partitions
SELECT cron.schedule('partition-maintenance', '0 2 * * *',
  'SELECT pgpartman.maintain_partition_by_id(''public.reports'',
    p_analyze := true);');
```

### 3.2 Sharding Router Service (Node.js)

```javascript
// k8s/database/sharding-router.js
const Pool = require('pg').Pool;
const redis = require('redis');

class ShardingRouter {
  constructor() {
    this.shardConnections = new Map();
    this.cache = redis.createClient();
    
    // Initialize connections to all 8 shards
    for (let i = 0; i < 8; i++) {
      this.shardConnections.set(i, new Pool({
        host: `postgres-shard-${i}`,
        port: 5432,
        database: 'viralvine',
        user: 'viralvine',
        password: process.env.DB_PASSWORD,
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 2000,
      }));
    }
  }
  
  // Determine shard from division
  getShardId(division) {
    const shardMap = {
      'dhaka': 0,
      'chittagong': 1,
      'rajshahi': 2,
      'khulna': 3,
      'barisal': 4,
      'sylhet': 5,
      'rangpur': 6,
      'mymensingh': 7
    };
    return shardMap[division.toLowerCase()] || 0;
  }
  
  // Query single shard
  async queryShardByDivision(division, query, params) {
    const shardId = this.getShardId(division);
    const client = this.shardConnections.get(shardId);
    try {
      return await client.query(query, params);
    } catch (error) {
      console.error(`Shard ${shardId} error:`, error);
      throw error;
    }
  }
  
  // Query all shards (scatter-gather)
  async queryAllShards(query, params) {
    const results = [];
    const promises = [];
    
    for (let i = 0; i < 8; i++) {
      const client = this.shardConnections.get(i);
      promises.push(
        client.query(query, params)
          .then(result => results.push(...result.rows))
          .catch(err => console.error(`Shard ${i} error:`, err))
      );
    }
    
    await Promise.all(promises);
    return results;
  }
  
  // Cached queries
  async cachedQuery(cacheKey, distribution, query, params, ttl = 300) {
    if (distribution === 'single') {
      const division = params[0];
      const cached = await this.cache.get(cacheKey);
      if (cached) return JSON.parse(cached);
      
      const result = await this.queryShardByDivision(division, query, params);
      await this.cache.setex(cacheKey, ttl, JSON.stringify(result.rows));
      return result.rows;
    }
    
    if (distribution === 'all') {
      const cached = await this.cache.get(cacheKey);
      if (cached) return JSON.parse(cached);
      
      const results = await this.queryAllShards(query, params);
      await this.cache.setex(cacheKey, ttl, JSON.stringify(results));
      return results;
    }
  }
}

module.exports = ShardingRouter;
```

## 4. Sharding Operations

### 4.1 Insert with Sharding

```sql
-- Insert reports (application must specify division)
INSERT INTO reports (division, district, title, category)
VALUES ('Dhaka', 'Mirpur', 'Flood Alert', 'problem');
-- Routes to shard 0 (postgres-shard-0)

INSERT INTO reports (division, district, title, category)
VALUES ('Chittagong', 'Patenga', 'Beach Cleanup', 'positive');
-- Routes to shard 1 (postgres-shard-1)
```

### 4.2 Query Single Shard (Efficient)

```javascript
// Query reports only from Dhaka
const result = await router.queryShardByDivision(
  'Dhaka',
  'SELECT * FROM reports WHERE status = $1 LIMIT 10',
  ['pending']
);
// Response time: ~50ms (hits single shard)
```

### 4.3 Query All Shards (Scatter-Gather)

```javascript
// Get total reports across all divisions
const results = await router.queryAllShards(
  'SELECT COUNT(*) as count FROM reports'
);
const total = results.reduce((sum, row) => sum + parseInt(row.count), 0);
// Response time: ~200-300ms (waits for slowest shard)
```

## 5. Rebalancing & Resharding

### 5.1 Add New Shard (Scale Out)

When data grows and requires 9th shard:

```sql
-- 1. Create new shard-8 node
-- 2. Initialize schema on new node
-- 3. Mark divisions for gradual rebalancing

UPDATE shard_metadata 
SET target_shard_id = 8
WHERE division IN ('new_division') AND shard_id = 0;

-- 4. Use background replication to copy data gradually
-- 5. Once synced, update shard map in application
```

### 5.2 Monitor Shard Balance

```sql
-- Check row distribution across shards
SELECT 
  shard_id,
  division,
  (SELECT COUNT(*) FROM reports WHERE division = sm.division) as report_count,
  (SELECT pg_total_relation_size('reports') / 1024 / 1024) as size_mb
FROM shard_metadata sm
ORDER BY report_count DESC;
```

## 6. Handling Cross-Shard Queries

### 6.1 Denormalization Strategy

For analytics queries that need data from multiple divisions:

```sql
-- Create materialized view on each shard for rollup
CREATE MATERIALIZED VIEW division_summary AS
SELECT 
  'Dhaka' as division,
  COUNT(*) as total_reports,
  COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
  COUNT(CASE WHEN category = 'positive' THEN 1 END) as positive,
  CURRENT_TIMESTAMP as last_updated
FROM reports;

-- Union results from all shards in reporting service
SELECT * FROM division_summary  -- Shard 0
UNION ALL
SELECT * FROM division_summary  -- Shard 1
UNION ALL
-- ... etc for all shards
ORDER BY total_reports DESC;
```

### 6.2 Distributed Transactions (Advanced)

For multi-shard operations, use saga pattern:

```javascript
// Two-phase commit without true 2PC locks
async function transferReport(fromDivision, toDivision, reportIds) {
  try {
    // Phase 1: Prepare (lock on source shard)
    await router.queryShardByDivision(fromDivision,
      'BEGIN; LOCK TABLE reports IN EXCLUSIVE MODE;'
    );
    
    // Phase 2: Execute
    await router.queryShardByDivision(fromDivision,
      'UPDATE reports SET division = $1 WHERE id = ANY($2)',
      [toDivision, reportIds]
    );
    
    // Commit
    await router.queryShardByDivision(fromDivision, 'COMMIT;');
  } catch (err) {
    await router.queryShardByDivision(fromDivision, 'ROLLBACK;');
    throw err;
  }
}
```

## 7. Monitoring Sharding

### 7.1 Shard Health Checks

```javascript
// Periodic shard health check
setInterval(async () => {
  for (let i = 0; i < 8; i++) {
    const client = shardConnections.get(i);
    try {
      await client.query('SELECT 1');
      console.log(`Shard ${i}: OK`);
    } catch (err) {
      console.error(`Shard ${i}: DOWN - ${err.message}`);
      // Alert ops team
    }
  }
}, 60000);  // Check every minute
```

### 7.2 Prometheus Metrics

```yaml
# custom_metrics.yml
- name: shard_row_count
  help: "Number of rows per shard"
  type: gauge
  
- name: shard_size_bytes
  help: "Shard disk usage in bytes"
  type: gauge
  
- name: shard_query_latency
  help: "Query latency by shard"
  type: histogram
```

## 8. Disaster Recovery

### 8.1 Per-Shard Backups

```bash
#!/bin/bash
# Backup each shard independently
for SHARD_ID in {0..7}; do
  HOST="postgres-shard-${SHARD_ID}"
  BACKUP_FILE="/backups/shard-${SHARD_ID}-$(date +%Y%m%d_%H%M%S).dump"
  
  PGHOST=$HOST PGUSER=postgres pg_dump -Fc \
    -h $HOST \
    -d viralvine \
    -f $BACKUP_FILE &
done
wait  # Wait for all backups to complete
```

## 9. Reference

- [PostgreSQL Partitioning](https://www.postgresql.org/docs/current/spatialloc-partitioning.html)
- [pgpartman Guide](https://github.com/pgpartman/pg_partman)
- [Citus Distributed PostgreSQL](https://github.com/citusdata/citus) (alternative solution)
- [Vitess MySQL Sharding](https://vitess.io/) (if migrating to MySQL)
