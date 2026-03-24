# Phase 11: Database Optimization & Backups Strategy

## Executive Summary

This document outlines ViralVine's enterprise-grade database optimization, high availability, and disaster recovery strategy. We'll implement strategic indexing, automated backups with point-in-time recovery, master-replica replication, and comprehensive monitoring for PostgreSQL 15.

**Key Metrics:**
- Query response time: <50ms (95th percentile)
- Backup recovery time objective (RTO): 4 hours
- Recovery point objective (RPO): 15 minutes
- Replication lag: <1 second
- Full backup cycle: Daily at 2 AM UTC
- Incremental WAL archiving: Every 5 minutes
- Database uptime target: 99.95%

---

## Table of Contents

1. [Database Architecture](#database-architecture)
2. [Indexing Strategy](#indexing-strategy)
3. [Performance Tuning](#performance-tuning)
4. [Backup Architecture](#backup-architecture)
5. [High Availability](#high-availability)
6. [Disaster Recovery](#disaster-recovery)
7. [Monitoring & Alerting](#monitoring--alerting)
8. [Operations Procedures](#operations-procedures)
9. [Compliance & Data Retention](#compliance--data-retention)
10. [Troubleshooting](#troubleshooting)

---

## Database Architecture

### Current Setup
- **Primary Database**: PostgreSQL 15 (on Kubernetes StatefulSet or RDS)
- **Replication**: Streaming replication with standby replicas
- **Connection Pool**: PgBouncer (100+ connections)
- **Backup Storage**: S3 bucket with AES-256 encryption
- **WAL Archiving**: Compressed to S3 every 5 minutes

### Schema Overview

```sql
-- Core tables (optimized for read-heavy workloads)
- users (10K rows, 2KB avg)
- campaigns (50K rows, 3KB avg)
- posts (5M rows, 5KB avg) - LARGEST TABLE
- analytics_events (100M+ rows, 1KB avg) - TIME-SERIES
- comments (20M rows, 2KB avg)
- followers (50M rows, 100B avg) - EDGE TABLE
- reports (500K rows, 2KB avg)
- audit_logs (5M rows, 1.5KB avg)
```

### Data Growth Projection

| Table | Current Size | 1-Year Growth | 3-Year Projection |
|-------|---|---|---|
| users | 100 MB | 500 MB | 1.5 GB |
| posts | 5 GB | 20 GB | 60 GB |
| analytics_events | 50 GB | 200 GB | 600 GB |
| followers | 2 GB | 8 GB | 25 GB |
| **Total** | **~60 GB** | **~250 GB** | **~750 GB** |

---

## Indexing Strategy

### Index Design Principles

1. **Selectivity**: Create indexes on columns with >5% cardinality
2. **Query Frequency**: Prioritize indexes for frequently-executed queries
3. **Write Overhead**: Balance read gains against INSERT/UPDATE costs
4. **Storage**: B-tree indexes for range queries; BRIN for time-series
5. **Maintenance**: Reindex quarterly to reduce bloat

### Primary Indexes (Tier 1 - Critical)

```sql
-- User authentication & lookup (1M+ queries/day)
CREATE INDEX idx_users_email ON users(email) WHERE deleted_at IS NULL;
  -- Selectivity: 99.9%, Size: ~100 MB
  -- Used by: login flow, password reset, duplicate check

CREATE INDEX idx_users_username ON users(username) WHERE deleted_at IS NULL;
  -- Selectivity: 99.9%, Size: ~100 MB
  -- Used by: profile lookup, mention autocomplete

CREATE INDEX idx_users_created_at ON users(created_at DESC);
  -- Selectivity: 100%, Size: ~80 MB
  -- Used by: user growth reports, pagination

-- Campaign queries (100K+ queries/day)
CREATE INDEX idx_campaigns_user_id ON campaigns(user_id) WHERE archived = false;
  -- Selectivity: 2%, Size: ~50 MB
  -- Used by: user dashboard, campaign list, performance reports

CREATE INDEX idx_campaigns_status ON campaigns(status) WHERE deleted_at IS NULL;
  -- Selectivity: 5%, Size: ~30 MB
  -- Used by: filtering by active/paused/completed

CREATE INDEX idx_campaigns_created_at ON campaigns(created_at DESC);
  -- Selectivity: 100%, Size: ~40 MB
  -- Used by: campaign history, trends

-- Post engagement (500K+ queries/day) - HIGHEST PRIORITY
CREATE INDEX idx_posts_campaign_id ON posts(campaign_id) WHERE deleted_at IS NULL;
  -- Selectivity: 0.05%, Size: ~200 MB (largest table)
  -- Used by: campaign posts list, pagination, engagement metrics

CREATE INDEX idx_posts_status ON posts(status) WHERE deleted_at IS NULL;
  -- Selectivity: 10%, Size: ~150 MB
  -- Used by: filtering published/draft/scheduled

CREATE INDEX idx_posts_created_at ON posts(created_at DESC) WHERE deleted_at IS NULL;
  -- Selectivity: 100%, Size: ~180 MB
  -- Used by: feed, trending, pagination

-- Follower relationships (1M+ queries/day) - EDGE TABLE
CREATE INDEX idx_followers_follower_id ON followers(follower_id);
  -- Selectivity: 0.01%, Size: ~80 MB
  -- Used by: user's following list

CREATE INDEX idx_followers_following_id ON followers(following_id);
  -- Selectivity: 0.01%, Size: ~80 MB
  -- Used by: user's followers list, recommendation engine

CREATE INDEX idx_followers_created_at ON followers(created_at DESC);
  -- Selectivity: 100%, Size: ~70 MB
  -- Used by: newest followers widget
```

### Secondary Indexes (Tier 2 - Performance)

```sql
-- Time-series analytics (10M+ queries/day)
CREATE INDEX idx_analytics_events_timestamp_user 
  ON analytics_events (user_id, event_timestamp DESC)
  WHERE deleted_at IS NULL;
  -- Selectivity: 0.001%, Size: ~300 MB (BRIN better for growing data)
  -- Used by: user event timeline, behavior analysis

-- Comment queries (100K+ queries/day)
CREATE INDEX idx_comments_post_id ON comments(post_id);
  -- Selectivity: 0.5%, Size: ~120 MB
  -- Used by: post comments thread

CREATE INDEX idx_comments_user_id ON comments(user_id) WHERE deleted_at IS NULL;
  -- Selectivity: 0.1%, Size: ~100 MB
  -- Used by: user comment history

-- Report filtering (10K+ queries/day)
CREATE INDEX idx_reports_user_id_status 
  ON reports(user_id, status) 
  WHERE created_at > NOW() - INTERVAL '90 days';
  -- Selectivity: 1%, Size: ~20 MB
  -- Used by: recent report filtering

-- Audit logging (compliance - 100K+ queries/month)
CREATE INDEX idx_audit_logs_user_id_date 
  ON audit_logs(user_id, created_at DESC);
  -- Selectivity: 0.1%, Size: ~60 MB
  -- Used by: compliance audits, user activity

CREATE INDEX idx_audit_logs_action 
  ON audit_logs(action) WHERE created_at > NOW() - INTERVAL '1 year';
  -- Selectivity: 5%, Size: ~40 MB
  -- Used by: suspicious activity detection
```

### Specialized Indexes (Tier 3 - Advanced)

```sql
-- BRIN indexes for time-series (efficient for large, ordered data)
CREATE INDEX idx_analytics_events_timestamp_brin 
  ON analytics_events USING BRIN (event_timestamp) 
  WITH (pages_per_range = 128);
  -- Storage: ~1 MB (vs ~300 MB B-tree)
  -- Speed: 10-100x faster for range queries on sorted data
  -- Used by: analytics dashboards, range queries

-- Partial indexes (reduce size by 70%)
CREATE INDEX idx_posts_published 
  ON posts(campaign_id) 
  WHERE status = 'published' AND deleted_at IS NULL;
  -- Storage: ~50 MB (vs ~200 MB full index)
  -- Speed: 50% faster due to smaller index
  -- Used by: published posts queries

-- Multi-column indexes (cover queries)
CREATE INDEX idx_campaigns_user_status 
  ON campaigns(user_id, status, created_at DESC);
  -- Selectivity: 0.05%, Size: ~70 MB
  -- Covers: WHERE user_id = ? AND status = ? ORDER BY created_at
  -- Used by: user dashboard with filters

-- GIN indexes for JSONB data (if using flexible columns)
CREATE INDEX idx_posts_metadata_gin 
  ON posts USING GIN (metadata) 
  WHERE metadata IS NOT NULL;
  -- Storage: ~50 MB
  -- Used by: metadata search, flexible attributes

-- Text search indexes (full-text search)
CREATE INDEX idx_posts_search_tsvector 
  ON posts USING GIN (search_vector) 
  WHERE deleted_at IS NULL;
  -- Storage: ~150 MB
  -- Used by: full-text search on posts
```

### Index Maintenance & Bloat

```sql
-- Check index bloat (run monthly)
SELECT 
  schemaname, tablename, indexname,
  ROUND(100.0 * (OTTA - CURRENT_FREE) / OTTA) AS bloat_ratio,
  pg_size_pretty(pg_relation_size(indexrelid)) AS index_size
FROM pgstattuple_approx('posts'::regclass)
WHERE bloat_ratio > 20
ORDER BY bloat_ratio DESC;

-- Reindex strategy (maintenance window: Sundays 3 AM UTC)
REINDEX TABLE CONCURRENTLY posts;  -- Non-blocking reindex
REINDEX TABLE CONCURRENTLY analytics_events;
REINDEX TABLE CONCURRENTLY followers;

-- Vacuum strategy (runs every 4 hours automatically)
VACUUM ANALYZE posts;
VACUUM ANALYZE analytics_events;
VACUUM ANALYZE followers;

-- Monitor query plans
EXPLAIN ANALYZE SELECT * FROM posts WHERE campaign_id = 1 ORDER BY created_at DESC;
```

---

## Performance Tuning

### PostgreSQL Configuration (postgresql.conf)

```ini
# Memory & CPU
shared_buffers = 256GB              # 25% of system RAM
effective_cache_size = 768GB        # 75% of system RAM
maintenance_work_mem = 2GB          # For REINDEX, VACUUM, CREATE INDEX
work_mem = 50MB                     # Per operation (SQL sort, hash)

# WAL & Checkpoints
wal_buffers = 1GB                   # Large write-ahead log buffer
checkpoint_timeout = 15min          # Balanced for recovery time
checkpoint_completion_target = 0.9  # Smooth checkpoint spread
max_wal_size = 32GB                 # Allow large WAL before checkpoint

# Query Planning
random_page_cost = 1.1              # On SSD (default 4 on HDD)
effective_io_concurrency = 200      # Parallel I/O operations
max_parallel_workers_per_gather = 4
max_parallel_workers = 32

# Replication
max_wal_senders = 10                # Multiple replica connections
wal_keep_size = 5GB                 # Keep WAL for standby recovery
hot_standby = on                    # Allow read queries on standby
hot_standby_feedback = on           # Prevent replica divergence

# Logging
log_min_duration_statement = 1000   # Log queries >1 second
log_line_prefix = '%t [%p]: [%l-1] user=%u,db=%d,app=%a,client=%h '
log_checkpoints = on
log_connections = on
log_disconnections = on
log_lock_waits = on

# Monitoring
shared_preload_libraries = 'pg_stat_statements,pg_stat_monitor'
pg_stat_statements.max = 10000
pg_stat_statements.track = all
```

### Connection Pool Configuration (PgBouncer)

```ini
[databases]
viralvine = host=postgres-primary port=5432 dbname=viralvine

[pgbouncer]
pool_mode = transaction              # Transaction-level pooling
max_client_conn = 1000               # Max connections from apps
default_pool_size = 100              # Connections per database
min_pool_size = 25
reserve_pool_size = 5
reserve_pool_timeout = 3

server_idle_timeout = 600            # Close unused connections after 10 min
server_lifetime = 3600               # Recycle connections every hour
server_connect_timeout = 15          # Connection attempt timeout

# Monitors for staleness
log_connections = 1
log_disconnections = 1
log_pooler_stats = 1
```

---

## Backup Architecture

### Backup Strategy (3-2-1 Rule)

```
3 copies of data (original + 2 backups)
├── Copy 1: Local Kubernetes storage (1-day retention)
├── Copy 2: S3 (Asia-Pacific region, 90-day retention)
└── Copy 3: S3 Cross-Region Replica (US region, 1-year retention)

2 different storage media
├── Media 1: Kubernetes PVC (fast local recovery)
├── Media 2: S3 object storage (durable, cost-effective)

1 off-site location
└── US region (geo-redundant from Asia-Pacific primary)
```

### Backup Types

#### Full Backup (Daily)
- **Frequency**: 2 AM UTC daily
- **Method**: `pg_basebackup` with parallelization
- **Duration**: ~30 minutes (60 GB)
- **Size**: ~15 GB compressed (75% compression)
- **Storage**: S3 + local PVC
- **Retention**: 7 daily backups locally, 90 days in S3

#### Incremental WAL Archiving
- **Frequency**: Every 5 minutes
- **Method**: Continuous WAL shipping to S3
- **Size**: ~50-100 MB per segment
- **Retention**: 90 days (enables point-in-time recovery)
- **Compression**: gzip (50% compression)

#### Point-In-Time Recovery (PITR)
- **Window**: 90 days (restore to any moment in last 90 days)
- **Method**: Full backup + WAL segments playback
- **RTO**: 4 hours (full backup + WAL replay)
- **Verification**: Weekly restore test on staging

### Backup Scripts

See [Backup Automation Scripts](#) section for implementation.

---

## High Availability

### Replication Topology

```
PRIMARY (PostgreSQL 15, synchronous replication)
    ↓
    ├─→ REPLICA-1 (synchronous, same datacenter)
    ├─→ REPLICA-2 (asynchronous, different AZ)
    └─→ REPLICA-3 (asynchronous, different region)

Failover: If primary fails, replica-1 promoted automatically via
Patroni with <30 second downtime
```

### Replication Configuration

```sql
-- Primary: Enable streaming replication
ALTER SYSTEM SET wal_level = replica;
ALTER SYSTEM SET max_wal_senders = 10;
ALTER SYSTEM SET wal_keep_size = '5GB';
ALTER SYSTEM SET hot_standby = on;

SELECT pg_reload_conf();

-- Monitor replication
SELECT slot_name, slot_type, active, 
       restart_lsn, confirmed_flush_lsn 
FROM pg_replication_slots;

-- Create replication slot (for replica)
SELECT * FROM pg_create_physical_replication_slot('replica1_slot');

-- Replica: Standby configuration
primary_conninfo = 'host=postgres-primary port=5432 user=replication password=xxxxx'
recovery_target_timeline = 'latest'
hot_standby = on
hot_standby_feedback = on

-- Promote replica if primary fails (via Patroni)
patronictl -c /etc/patroni/patroni.yml switchover
```

### Automatic Failover (Patroni)

Configuration in `k8s/statefulset-postgres.yaml`:

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: postgres-patroni
spec:
  serviceName: postgres
  replicas: 3
  selector:
    matchLabels:
      app: postgres
  template:
    metadata:
      labels:
        app: postgres
    spec:
      containers:
      - name: postgres
        image: patroni:latest
        ports:
        - containerPort: 5432  # PostgreSQL
        - containerPort: 8008  # Patroni REST API
        env:
        - name: PATRONI_NAME
          valueFrom:
            fieldRef:
              fieldPath: metadata.name
        - name: PATRONI_ETCD_HOSTS
          value: etcd:2379
        livenessProbe:
          exec:
            command:
            - /bin/sh
            - -c
            - patronictl -c /etc/patroni/patroni.yml list
          initialDelaySeconds: 30
          periodSeconds: 10
```

**Features:**
- Automatic primary election via etcd consensus
- Replica promotion within 30 seconds
- Connection failover via virtual IP or DNS
- Prevents split-brain scenarios
- Handles partial network failures

---

## Disaster Recovery

### Recovery Plan

| Scenario | RTO | RPO | Procedure |
|----------|-----|-----|-----------|
| **Transaction Rollback** | 2 min | Instant | Use `pg_waldump` to analyze, rollback transaction |
| **Single Table Corruption** | 15 min | 5 min | PITR to pre-corruption time, selective restore |
| **Primary Failure** | 30 sec | <1 sec | Replica promotion via Patroni |
| **Entire Datacenter Loss** | 4 hrs | 15 min | Restore from S3 backup to new cluster |
| **Ransomware/Data Delete** | 24 hrs | 1 day backup | Restore from encrypted, immutable S3 snapshot |
| **Complete Cluster Loss** | 8 hrs | Cross-region backup | Emergency restore to alternate region |

### Recovery Procedures

#### Disaster Level 1: Transaction Rollback
```sql
-- Identify transaction
SELECT * FROM pg_stat_activity WHERE pid = 12345;

-- Analyze WAL to understand changes
pg_waldump /var/lib/postgresql/pg_wal/000000010000000000000001 | grep 'xid 5678'

-- Rollback using transaction_timestamp
BEGIN;
  UPDATE table SET column = old_value 
  WHERE transaction_timestamp BETWEEN '2024-01-15 10:00:00' 
                                AND '2024-01-15 10:05:00';
COMMIT;
```

#### Disaster Level 2: Table Corruption
```bash
#!/bin/bash
# Restore single table from backup

BACKUP_DATE="2024-01-15"
TABLE_NAME="posts"
RESTORE_TIME="2024-01-15 10:00:00"

# 1. Create temporary database
createdb -h localhost -U postgres \
  postgres_restore_${BACKUP_DATE}

# 2. Restore backup to temporary database
pg_restore -h localhost -U postgres \
  -d postgres_restore_${BACKUP_DATE} \
  -t ${TABLE_NAME} \
  s3://viralvine-backups/${BACKUP_DATE}/full_backup.dump

# 3. Verify table integrity
psql -h localhost -U postgres \
  -d postgres_restore_${BACKUP_DATE} \
  -c "SELECT COUNT(*) FROM ${TABLE_NAME}; ANALYZE;"

# 4. Copy table back to production
pg_dump -h restore-host -U postgres \
  -t ${TABLE_NAME} postgres_restore_${BACKUP_DATE} | \
pg_restore -h primary-host -U postgres -d viralvine

# 5. Cleanup
dropdb -h localhost -U postgres \
  postgres_restore_${BACKUP_DATE}
```

#### Disaster Level 3: Primary Node Failure
```bash
#!/bin/bash
# Automatic failover (Patroni handles this)

# Manual intervention if needed:
patronictl -c /etc/patroni/patroni.yml switchover \
  --master postgres-0 \
  --candidate postgres-1 \
  --force

# Verify new primary
psql -h postgres-patroni -U postgres -c "SELECT pg_is_in_recovery();"
# Should return 'f' (false) for primary
```

#### Disaster Level 4: Cross-Datacenter Restore
```bash
#!/bin/bash
# Full restore from S3 backup (4-hour RTO)

BACKUP_DATE="2024-01-15"
RESTORE_TIME="2024-01-15 23:59:59"
TARGET_CLUSTER="new-recovery-cluster"

# 1. Download latest full backup from S3
aws s3 cp s3://viralvine-backups/${BACKUP_DATE}/full_backup.sql.gz \
  /var/backups/full_backup.sql.gz

# 2. Download WAL segments for PITR
aws s3 sync s3://viralvine-backups/wal/${BACKUP_DATE}/ \
  /var/backups/wal/ \
  --exclude "*" --include "*.sql.gz"

# 3. Decompress and restore full backup
gunzip -c /var/backups/full_backup.sql.gz | \
  psql -h ${TARGET_CLUSTER} -U postgres viralvine

# 4. Apply WAL segments to restore time
# Create recovery.conf
cat > /var/lib/postgresql/recovery.conf <<EOF
recovery_target_time = '${RESTORE_TIME}'
recovery_target_timeline = 'latest'
restore_command = 'gunzip -c /var/backups/wal/%f.gz > %p'
EOF

# 5. Trigger recovery
pg_ctl -D /var/lib/postgresql start

# 6. Verify recovery
psql -h ${TARGET_CLUSTER} -U postgres -c \
  "SELECT COUNT(*) FROM posts; SELECT NOW();"

# 7. Remove recovery.conf (mark as recovered)
rm /var/lib/postgresql/recovery.conf

# 8. Restart to finalize
pg_ctl -D /var/lib/postgresql restart
```

---

## Monitoring & Alerting

### Key Metrics

```sql
-- Query Performance
SELECT query, calls, mean_time, max_time, rows
FROM pg_stat_statements
WHERE query NOT LIKE '%pg_stat%'
ORDER BY mean_time DESC
LIMIT 10;

-- Table Bloat
SELECT schemaname, tablename, 
  ROUND(100 * pg_relation_size(schemaname||'.'||tablename) / 
        pg_total_relation_size(schemaname||'.'||tablename)) AS ratio
FROM pg_tables
WHERE pg_total_relation_size(schemaname||'.'||tablename) > 100000000
ORDER BY ratio DESC;

-- Index Usage
SELECT schemaname, tablename, indexname, idx_scan, 
  pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_stat_user_indexes
WHERE idx_scan = 0 AND pg_relation_size(indexrelid) > 1000000
ORDER BY pg_relation_size(indexrelid) DESC;

-- Replication Lag
SELECT slot_name, slot_type, active, restart_lsn,
  (pg_wal_lsn_diff(write_lsn, slot_lsn) / 1024^3)::numeric(10,2) AS lag_gb,
  (pg_wal_lsn_diff(write_lsn, slot_lsn) / 1024^2)::numeric(10,2) AS lag_mb
FROM pg_replication_slots;

-- Connection Count
SELECT datname, numbackends, max_connections() 
FROM pg_stat_database
WHERE datname = 'viralvine';

-- Cache Hit Ratio
SELECT sum(heap_blks_read) as heap_read, sum(heap_blks_hit) as heap_hit,
  sum(heap_blks_hit) / (sum(heap_blks_hit) + sum(heap_blks_read)) as ratio
FROM pg_statio_user_tables;
```

### Prometheus Metrics

```yaml
# prometheus-rules.yaml
groups:
  - name: database
    interval: 30s
    rules:
    - alert: DatabaseConnectionCritical
      expr: pg_stat_activity_count > 800
      for: 5m
      annotations:
        summary: "Database connections critical ({{ $value }}/1000)"
    
    - alert: ReplicationLagHigh
      expr: pg_replication_lag_seconds > 60
      for: 5m
      annotations:
        summary: "Replication lag > 60 seconds: {{ $value }}s"
    
    - alert: DiskSpaceRunningOut
      expr: pg_database_size_bytes / 1000000000 > 800  # >800GB
      annotations:
        summary: "Database size {{ $value }}GB, storage limit 1TB"
    
    - alert: CacheHitRatioLow
      expr: pg_cache_hit_ratio < 0.90
      for: 10m
      annotations:
        summary: "Cache hit ratio low: {{ $value }}"
    
    - alert: QueryPerformanceDegrading
      expr: pg_query_execution_time_ms > 5000
      annotations:
        summary: "Slow query detected: {{ $value }}ms"
```

---

## Operations Procedures

### Weekly Maintenance

```bash
#!/bin/bash
# Run Sundays 3 AM UTC

# 1. Analyze all tables
psql -h postgres -U postgres viralvine << EOF
ANALYZE;
ANALYZE posts;
ANALYZE analytics_events;
EOF

# 2. Check index bloat
psql -h postgres -U postgres viralvine << EOF
SELECT schemaname, tablename, indexname,
  ROUND(100.0 * (OTTA - CURRENT_FREE) / OTTA) bloat_ratio
FROM pgstattuple_approx('posts'::regclass)
WHERE bloat_ratio > 20;
EOF

# 3. Test backup restore
./restore_test_backup.sh "7_days_ago"

# 4. Verify replication status
patronictl -c /etc/patroni/patroni.yml list

# 5. Review slow query logs
psql -h postgres -U postgres viralvine << EOF
\copy (
  SELECT query, calls, mean_time, max_time
  FROM pg_stat_statements
  WHERE mean_time > 1000
  ORDER BY mean_time DESC
  LIMIT 20
) TO '/var/log/slow_queries_$(date +%Y%m%d).csv' CSV HEADER;
EOF
```

### Monthly Maintenance

```bash
#!/bin/bash
# Run first Sunday of month, 2 AM UTC

# 1. Full table reindex (for heavily written tables)
psql -h postgres -U postgres viralvine << EOF
REINDEX INDEX CONCURRENTLY idx_posts_campaign_id;
REINDEX INDEX CONCURRENTLY idx_followers_follower_id;
REINDEX INDEX CONCURRENTLY idx_analytics_events_timestamp_brin;
EOF

# 2. Update table statistics
ANALYZE;

# 3. Generate performance report
psql -h postgres -U postgres viralvine << EOF
\copy (
  SELECT 
    schemaname, tablename,
    pg_size_pretty(pg_total_relation_size(schemaname||'.'||tablename)) size,
    n_live_tup rows,
    last_vacuum, last_autovacuum
  FROM pg_stat_user_tables
  WHERE pg_total_relation_size(schemaname||'.'||tablename) > 100000000
  ORDER BY pg_total_relation_size(schemaname||'.'||tablename) DESC
) TO '/var/reports/monthly_db_report_$(date +%Y%m).csv' CSV HEADER;
EOF

# 4. Archive old logs
tar czf /var/backups/logs_$(date -d '30 days ago' +%Y%m%d).tar.gz \
  /var/log/postgresql/*.log.*
```

---

## Compliance & Data Retention

### GDPR Compliance

```sql
-- Right to be forgotten: Cascade delete with audit trail
CREATE OR REPLACE FUNCTION gdpr_delete_user(user_id_param INT)
RETURNS void AS $$
BEGIN
  INSERT INTO audit_logs (user_id, action, details, created_at)
  VALUES (user_id_param, 'GDPR_DELETE', 'User account deletion requested', NOW());
  
  -- Delete user and cascade
  DELETE FROM posts WHERE user_id = user_id_param;
  DELETE FROM comments WHERE user_id = user_id_param;
  DELETE FROM followers WHERE follower_id = user_id_param OR following_id = user_id_param;
  DELETE FROM campaigns WHERE user_id = user_id_param;
  DELETE FROM users WHERE id = user_id_param;
  
  RAISE NOTICE 'User % deleted, audit logged', user_id_param;
END;
$$ LANGUAGE plpgsql;

-- Verify deletion
SELECT COUNT(*) FROM users WHERE id = <deleted_user_id>;  -- Should be 0
```

### Data Retention Policies

```ini
# Retention periods by data type
users.active = Indefinite (while account active)
users.deleted = 7 days (GDPR right to erasure)
audit_logs = 7 years (compliance requirement)
analytics_events = 2 years (business retention)
comments = Indefinite (or while parent post exists)
backup_snapshots = 90 days (S3) + 1 year (cold storage)
transaction_logs = 7 years (financial audit trail)
```

### Data Encryption

```sql
-- At-rest encryption (PostgreSQL pgcrypto)
CREATE EXTENSION pgcrypto;

-- Encrypt sensitive fields
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  phone_encrypted BYTEA -- encrypted with pgp_sym_encrypt
);

-- Example: Encrypt SSN on insert trigger
CREATE OR REPLACE FUNCTION encrypt_sensitive_fields()
RETURNS TRIGGER AS $$
BEGIN
  NEW.phone_encrypted := pgp_sym_encrypt(NEW.phone, 'encryption_key');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_encrypt BEFORE INSERT ON users
  FOR EACH ROW EXECUTE FUNCTION encrypt_sensitive_fields();

-- In-transit encryption: All connections use SSL/TLS
ALTER SYSTEM SET ssl = on;
ALTER SYSTEM SET ssl_cert_file = '/etc/ssl/certs/server.crt';
ALTER SYSTEM SET ssl_key_file = '/etc/ssl/private/server.key';
```

---

## Troubleshooting

### Common Issues & Solutions

#### Issue 1: High Replication Lag (>5 seconds)

**Symptoms:**
```
- Replica reads returning stale data
- WAL segments accumulating on primary
- Alerts: ReplicationLagHigh
```

**Root Causes:**
1. Network latency between primary and replica
2. Replica I/O bottleneck (slow disk)
3. Large write spikes on primary

**Solution:**
```bash
# 1. Check current lag
SELECT slot_name, slot_type, 
  pg_wal_lsn_diff(write_lsn, slot_lsn)::text AS lag_bytes;

# 2. Monitor replica I/O
iostat -x 1 10  # Check await_time and service_time

# 3. Check network connectivity
ping replica-host
iperf -c replica-host  # Network bandwidth test

# 4. Increase WAL sender priority
ALTER SYSTEM SET wal_sender_timeout = '60s';
SELECT pg_reload_conf();

# 5. If stuck, restart replica
pg_ctl -D /var/lib/postgresql restart
```

#### Issue 2: Out of Disk Space

**Symptoms:**
```
ERROR: "could not write block XXXX of relation base/XXXXX/XXXXX"
```

**Solution:**
```bash
# 1. Identify large tables
SELECT schemaname, tablename,
  pg_size_pretty(pg_total_relation_size(schemaname||'.'||tablename)) AS size
FROM pg_tables
ORDER BY pg_total_relation_size(schemaname||'.'||tablename) DESC
LIMIT 10;

# 2. Enable autovacuum for aggressive cleanup
ALTER SYSTEM SET autovacuum_max_workers = 4;
ALTER SYSTEM SET autovacuum_naptime = '30s';
SELECT pg_reload_conf();

# 3. Remove old WAL logs (if not replicating)
pg_archivecleanup /var/lib/postgresql/pg_wal 000000010000000000000001

# 4. Expand storage and restart
# (Expand volume → MV data → Restart)
```

#### Issue 3: Slow Queries (>1 second)

**Diagnosis:**
```sql
-- Find slow queries
SELECT query, mean_time, calls,
  mean_time * calls as total_time
FROM pg_stat_statements
WHERE query NOT LIKE '%pg_stat%'
ORDER BY mean_time DESC
LIMIT 10;

-- Analyze problem query
EXPLAIN ANALYZE
SELECT * FROM posts 
WHERE campaign_id = 1 
ORDER BY created_at DESC 
LIMIT 20;

-- Check if index is being used
SELECT * FROM pg_stat_user_indexes 
WHERE idx_scan = 0 AND indexname LIKE '%posts%';
```

**Common Fixes:**
- Add missing index
- Update table statistics: `ANALYZE posts;`
- Increase `work_mem` for large sorts
- Consider query rewrite

#### Issue 4: Connection Pool Saturation

**Symptoms:**
```
"FATAL: too many connections"
```

**Solution:**
```bash
# 1. Check connection count
SELECT datname, numbackends 
FROM pg_stat_database 
WHERE datname = 'viralvine';

# 2. Kill idle connections
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE datname = 'viralvine'
AND state = 'idle'
AND state_change < NOW() - INTERVAL '30 minutes'
AND usename != 'postgres';

# 3. Increase max_connections
ALTER SYSTEM SET max_connections = 512;
SELECT pg_reload_conf();

# 4. Verify PgBouncer pool settings
psql -p 6432 -U pgbouncer -d pgbouncer -c "SHOW POOLS;"
```

---

## Next Steps

1. **Deploy Backup Automation**: Implement automated backup scripts
2. **Setup Replication**: Configure Patroni-based HA
3. **Test Disaster Recovery**: Run monthly restore tests
4. **Monitor Production**: Implement Prometheus alerts
5. **Optimize Indexes**: Profile real-world queries, adjust indexes

---

## Related Documents

- [SECURITY_INFRASTRUCTURE.md](SECURITY_INFRASTRUCTURE.md) - Database credentials in secrets
- [LOCAL_DEVELOPMENT_SETUP.md](LOCAL_DEVELOPMENT_SETUP.md) - Local Postgres configuration
- [PHASES_8_10_COMPLETE.md](PHASES_8_10_COMPLETE.md) - Architecture overview
- PostgreSQL 15 Docs: https://www.postgresql.org/docs/15/
- Patroni Docs: https://patroni.readthedocs.io/
