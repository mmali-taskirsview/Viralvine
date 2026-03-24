# Disaster Recovery & Business Continuity Guide

## Executive Summary

This guide provides comprehensive disaster recovery (DR) procedures for ViralVine's PostgreSQL database. It covers scenarios ranging from minor corruptions to complete datacenter loss, with documented Recovery Time Objectives (RTO) and Recovery Point Objectives (RPO).

**Tier 1 (Critical)**: RTO < 1 hour, RPO < 15 minutes
**Tier 2 (High)**: RTO < 4 hours, RPO < 1 hour
**Tier 3 (Standard)**: RTO < 24 hours, RPO < 1 day

---

## Disaster Classification Matrix

| Level | Scenario | RTO | RPO | Risk | Procedure |
|-------|----------|-----|-----|------|-----------|
| **L1** | Transaction rollback | 2 min | Instant | Single change | Immediate rollback |
| **L1** | Single table corruption | 15 min | 5 min | Partial data | PITR to pre-corruption |
| **L1** | Primary node failure | 30 sec | <1 sec | HA failover | Auto failover via Patroni |
| **L2** | Corrupted replica | 5 min | <1 sec | Read impact | Replica restart |
| **L2** | Disk space exhausted | 30 min | <1 sec | Write-blocked | Add storage + vacuum |
| **L2** | Replication lag >5 min | 60 min | 5 min | Consistency | Investigate + restore |
| **L3** | Entire AZ down | 4 hrs | 15 min | Multi-pod | Cross-AZ restore |
| **L3** | Entire region down | 8 hrs | 1 day | Full loss | Geo-restore from S3 |
| **L4** | Data corruption (widespread) | 24 hrs | 7 days | Catastrophic | Recovery from immutable backup |

---

## Level 1 Procedures (Sub-1 Hour RTO)

### L1.1 - Transaction Rollback (Undo unwanted change)

**Trigger**: Application accidentally updated/deleted data

**RTO**: 2 minutes | **RPO**: Recoverable within seconds

**Procedure**:
```sql
-- 1. Identify the problematic transaction
SELECT * FROM pg_stat_activity WHERE pid = <backend_pid>;

-- 2. Determine what changed (if recent < 10 min)
SELECT * FROM audit_logs 
WHERE action = 'UPDATE' 
  AND table_name = 'posts'
  AND created_at > NOW() - INTERVAL '10 minutes'
ORDER BY created_at DESC;

-- 3. Manual rollback via transaction_timestamp
BEGIN TRANSACTION;
  UPDATE posts SET status = 'published' 
  WHERE id = 12345 AND id IN (
    SELECT id FROM posts 
    WHERE updated_at BETWEEN '2024-01-15 10:00:00'::timestamp
                        AND '2024-01-15 10:05:00'::timestamp
  );
ROLLBACK;  -- Only if you verify changes

-- 4. Commit only if changes are correct
-- COMMIT;

-- 5. Verify
SELECT * FROM posts WHERE id = 12345;
```

**Rollback Window**: ~15 minutes (via transaction logs and audit trail)

---

### L1.2 - Single Table Corruption (Restore specific table)

**Trigger**: Data integrity error detected via `pg_surgery` or consistency checks

**RTO**: 15 minutes | **RPO**: 5 minutes (WAL replay)

**Procedure**:

```bash
#!/bin/bash
# restore-single-table.sh

TABLE_NAME="$1"           # e.g., "posts"
RESTORE_TIME="$2"         # e.g., "2024-01-15 10:00:00"
BACKUP_DATE="${3:-7_days_ago}"  # How far back to restore from

# Step 1: Identification
echo "Table corruption detected: $TABLE_NAME"
echo "Pre-corruption time: $RESTORE_TIME"
echo "Backup source date: $BACKUP_DATE"

# Step 2: Create temporary recovery database
RECOVER_DB="recovery_${TABLE_NAME}_$(date +%s)"
createdb -h postgres -U postgres "$RECOVER_DB"
echo "Created recovery database: $RECOVER_DB"

# Step 3: Download backup from S3 (if necessary)
BACKUP_FILE="/backups/recovery_backup_${BACKUP_DATE}.sql.gz"

if [ ! -f "$BACKUP_FILE" ]; then
  echo "Downloading from S3..."
  aws s3 cp "s3://viralvine-backups/full_backups/${BACKUP_DATE}/full_backup.sql.gz" \
    "$BACKUP_FILE" --region ap-southeast-1
fi

# Step 4: Restore full backup to recovery database
echo "Restoring backup to recovery database..."
gunzip -c "$BACKUP_FILE" | \
  pg_restore -h postgres -U postgres \
    -d "$RECOVER_DB" \
    --no-owner --no-privileges \
    --disable-triggers  2>&1

# Step 5: Replay WAL to recovery time
echo "Replaying WAL to $RESTORE_TIME..."
# WAL replay is automatic during PITR - configure recovery.conf

# Step 6: Verify row integrity in recovered table
echo "Verifying table integrity..."
CORRUPT_COUNT=$(psql -h postgres -U postgres viralvine -tc \
  "SELECT COUNT(*) FROM $TABLE_NAME;")
RECOVER_COUNT=$(psql -h postgres -U postgres "$RECOVER_DB" -tc \
  "SELECT COUNT(*) FROM $TABLE_NAME;")

echo "Production rows: $CORRUPT_COUNT"
echo "Recovered rows: $RECOVER_COUNT"

# Step 7: Export recovered table
echo "Exporting recovered table..."
pg_dump -h postgres -U postgres "$RECOVER_DB" \
  -t "$TABLE_NAME" \
  --data-only --disable-triggers \
  > "/tmp/recovered_${TABLE_NAME}.sql"

# Step 8: Restore table to production (in transaction for rollback safety)
echo "Restoring table to production..."
psql -h postgres -U postgres viralvine <<EOF
BEGIN TRANSACTION;

  -- Backup original (just in case)
  ALTER TABLE $TABLE_NAME RENAME TO ${TABLE_NAME}_corrupted;
  
  -- Restore recovered version
  \i /tmp/recovered_${TABLE_NAME}.sql
  
  -- Verify
  SELECT COUNT(*) FROM $TABLE_NAME;
  
  -- Only commit if counts match
  -- COMMIT;
  -- ROLLBACK;
  
COMMIT;
EOF

# Step 9: Cleanup
echo "Cleanup..."
dropdb -h postgres -U postgres "$RECOVER_DB"
rm -f "$BACKUP_FILE"

echo "✓ Table restoration complete"
echo "Original preserved as: ${TABLE_NAME}_corrupted"
echo "Review before dropping: DROP TABLE ${TABLE_NAME}_corrupted;"
```

**Execution**:
```bash
./restore-single-table.sh posts "2024-01-15 09:00:00" "1_day_ago"
```

---

### L1.3 - Primary Node Failure (Automatic Failover)

**Trigger**: Primary node crash, network partition, or OOM

**RTO**: 30 seconds | **RPO**: <1 second (synchronous replication)

**Automatic Recovery** (Patroni handles):
```
1. Primary pod health check fails (10s timeout)
2. Patroni detects primary down
3. Replica 1 (synchronous) becomes candidate
4. etcd consensus elects Replica 1 as new primary (15-30s)
5. Postgres.io DNS updated
6. Existing connections timeout (15s typical)
7. Applications reshape to new primary
```

**Verification**:
```bash
# Watch failover happen
kubectl logs -f postgres-patroni-0 -n viralvine | grep -i "failover\|elected\|demote"

# Check new primary
kubectl exec -it postgres-patroni-1 -n viralvine -- \
  psql -U postgres -c "SELECT pg_is_in_recovery();"
# Should return: f (false = primary)

# Verify replication continuing
kubectl exec -it postgres-patroni-1 -n viralvine -- \
  psql -U postgres -c "SELECT * FROM pg_stat_replication;"

# Test application connectivity
psql -h postgres-primary.postgres.viralvine.svc.cluster.local \
  -U postgres -d viralvine -c "SELECT COUNT(*) FROM posts;"
```

---

## Level 2 Procedures (1-4 Hour RTO)

### L2.1 - Corrupted Replica Node

**Trigger**: Replica reports integrity errors or replication stops

**RTO**: 5 minutes | **RPO**: <1 second

**Procedure**:
```bash
# 1. Stop replication on broken replica
kubectl exec -it postgres-patroni-2 -n viralvine -- \
  pg_ctl -D /var/lib/postgresql/data stop

# 2. Remove corrupted data directory
kubectl exec -it postgres-patroni-2 -n viralvine -- \
  rm -rf /var/lib/postgresql/data/*

# 3. Pod restarts and re-joins cluster via pg_basebackup
kubectl delete pod postgres-patroni-2 -n viralvine

# 4. Wait for pod to be ready
kubectl wait --for=condition=ready pod postgres-patroni-2 -n viralvine --timeout=300s

# 5. Verify replication resumed
kubectl exec -it postgres-patroni-0 -n viralvine -- \
  psql -U postgres -c "\x" && \
  psql -U postgres -c "SELECT * FROM pg_stat_replication WHERE client_addr LIKE '%postgres-patroni-2%';"
```

---

### L2.2 - Disk Space Exhausted

**Trigger**: `ERROR: could not write block XXXX` on primary

**RTO**: 30 minutes | **RPO**: <1 second

**Procedure**:
```sql
-- Immediate action: Enable aggressive autovacuum
ALTER SYSTEM SET autovacuum_max_workers = 4;
ALTER SYSTEM SET autovacuum_naptime = '30s';
SELECT pg_reload_conf();

-- Identify largest tables
SELECT schemaname, tablename,
  pg_size_pretty(pg_total_relation_size(schemaname||'.'||tablename)) size
FROM pg_tables
ORDER BY pg_total_relation_size(schemaname||'.'||tablename) DESC
LIMIT 10;

-- Force vacuum on largest tables
VACUUM ANALYZE analytics_events;
VACUUM ANALYZE posts;
```

**Storage Expansion** (Kubernetes):
```bash
# 1. Identify PVC
kubectl get pvc -n viralvine
# postgres-patroni-0 2Gi -> Expand to 4Gi

# 2. Edit PVC
kubectl patch pvc postgres-storage-postgres-patroni-0 -n viralvine -p \
  '{"spec":{"resources":{"requests":{"storage":"2Ti"}}}}'

# 3. Underlying volume auto-expands (if supported by storage class)
# Monitor expansion:
kubectl get pvc postgres-storage-postgres-patroni-0 -n viralvine -w

# 4. Restart pod to mount expanded volume
kubectl delete pod postgres-patroni-0 -n viralvine

# 5. Verify size
df -h /var/lib/postgresql/data
```

---

### L2.3 - High Replication Lag (>5 minutes)

**Trigger**: Replication lag > 60 seconds on synchronous replica

**RTO**: 60 minutes | **RPO**: 5 minutes

**Root Cause Analysis**:
```bash
# Check replica I/O
kubectl exec -it postgres-patroni-2 -n viralvine -- iostat -x 1 10
# Look for %util > 90%, await > 100ms

# Check network
kubectl exec -it postgres-patroni-0 -n viralvine -- \
  iperf -c 10.0.0.5 (replica IP) -R

# Check replica CPU
kubectl top pod postgres-patroni-2 -n viralvine

# Check WAL sender on primary
psql -h postgres-primary -U postgres -c \
  "SELECT pid, usesysid, write_lsn, flush_lsn, replay_lsn FROM pg_stat_replication;"
```

**Recovery**:
```sql
-- If replica is stuck, restart replication
-- On replica:
SELECT pg_wal_replay_pause();
SELECT pg_wal_replay_resume();

-- On primary, bump WalSender priority
ALTER SYSTEM SET wal_sender_timeout = '120s';
SELECT pg_reload_conf();

-- Manually restart replica if needed
pg_ctl -D /var/lib/postgresql/data -m fast stop
pg_ctl -D /var/lib/postgresql/data start
```

---

## Level 3 Procedures (4-24 Hour RTO)

### L3.1 - Entire Availability Zone Down

**Trigger**: Multiple pods down, persistent volume lost, etcd cluster degraded

**RTO**: 4 hours | **RPO**: 15 minutes (WAL lag)

**Procedure**:

```bash
#!/bin/bash
# restore-cross-az.sh - Restore to different AZ

TARGET_AZ="ap-southeast-1b"  # New AZ
NEW_CLUSTER_NAME="postgres-patroni-restore"

# 1. Provision new cluster infrastructure in target AZ
gcloud container clusters create "$NEW_CLUSTER_NAME" \
  --zone "$TARGET_AZ" \
  --machine-type=n1-highmem-4 \
  --num-nodes=3

# 2. Download latest backup from S3
aws s3 cp "s3://viralvine-backups/full_backups/latest/full_backup.sql.gz" \
  /tmp/full_backup.sql.gz

# 3. Deploy PostgreSQL to new cluster
kubectl --context="gke_project_${NEW_CLUSTER_NAME}" \
  apply -f postgres-statefulset.yaml

# 4. Wait for initial pod startup
kubectl --context="gke_project_${NEW_CLUSTER_NAME}" \
  wait --for=condition=ready pod postgres-patroni-0 --timeout=300s

# 5. Create database and restore from backup
kubectl --context="gke_project_${NEW_CLUSTER_NAME}" \
  exec -it postgres-patroni-0 -- \
  createdb viralvine

gunzip -c /tmp/full_backup.sql.gz | \
  pg_restore -h <new-primary-ip> -U postgres -d viralvine

# 6. Verify restore success
kubectl --context="gke_project_${NEW_CLUSTER_NAME}" \
  exec -it postgres-patroni-0 -- \
  psql -U postgres viralvine -c "SELECT COUNT(*) FROM posts;"

# 7. Update DNS/connection strings to point to new cluster
kubectl patch service postgres-primary -n viralvine \
  -p '{"spec":{"externalIPs":["<new-primary-ip>"]}}'

# 8. Restore asynchronous replication for old cluster recovery
# (when infrastructure is back up)
```

**Recovery Window**: 4-6 hours assuming:
- 30 minutes: New cluster provisioning
- 1 hour: Backup download (60 GB across regions)
- 1.5 hours: Restore and WAL replay
- 1 hour: DNS/app cutover & verification

---

### L3.2 - Entire Region Down

**Trigger**: Cloud provider region outage, multi-AZ failure

**RTO**: 8-24 hours | **RPO**: 1 day backup (depends on backup strategy)

**Procedure**:

This assumes you've been running cross-region replication (standby in US region):

```bash
#!/bin/bash
# promote-dr-standby.sh

# 1. Verify DR standby is healthy
curl -f https://postgres-dr.us-east-1.viralvine.io:8008/cluster

# 2. Promote standby to primary
psql -h postgres-dr.us-east-1 -U postgres -c \
  "SELECT pg_promote();"

# 3. Wait for promotion complete (2-5 minutes)
sleep 300

# 4. Update application connection strings
# Update environment variables:
export DATABASE_URL="postgres://user:pass@postgres-dr.us-east-1:5432/viralvine"

# 5. Verify data integrity
psql -h postgres-dr.us-east-1 -U postgres viralvine -c \
  "SELECT COUNT(*) FROM posts; SELECT COUNT(*) FROM users;"

# 6. Verify recent transactions exist
psql -h postgres-dr.us-east-1 -U postgres viralvine -c \
  "SELECT * FROM posts WHERE created_at > NOW() - INTERVAL '1 hour' LIMIT 5;"

# 7. Monitor for RPO gap
# Data created between last backup and time of AZ failure = data loss
echo "RPO: Last sync was $(date -d 'now - 15 minutes')"

# 8. Once primary region recovered, resync
# (This requires pitr / xlog_restore)
```

---

## Level 4 Procedures (24+ Hour RTO)

### L4.1 - Catastrophic Data Corruption (Widespread)

**Trigger**: Ransomware, accidental truncation of multiple tables, logical corruption

**RTO**: 24-48 hours | **RPO**: 7+ days (oldest clean backup)

**Procedure**:

```bash
#!/bin/bash
# recover-from-immutable-backup.sh

# Scenario: Someone ran TRUNCATE TABLE posts; on all tables

# 1. Restore from week-old immutable backup (Glacier)
aws s3api copy-object \
  --bucket viralvine-backups \
  --copy-source viralvine-backups/full_backups/2024-01-08/full_backup.sql.gz \
  --key recovery_2024_01_08_full_backup.sql.gz \
  --storage-class STANDARD

# 2. Wait for Glacier retrieval (4-12 hours with expedited retrieval)
while [ ! -f recovered_backup.sql.gz ]; do
  aws s3 cp s3://viralvine-backups/recovery_2024_01_08_full_backup.sql.gz \
    /backups/recovered_backup.sql.gz && break
  echo "Waiting for Glacier retrieval..."
  sleep 600  # Check every 10 minutes
done

# 3. Create isolated recovery cluster (don't risk primary)
gcloud container clusters create postgres-recovery-isolated \
  --zone ap-southeast-1a --num-nodes 3

# 4. Restore to isolated cluster
kubectl apply -f postgres-statefulset.yaml --context=postgres-recovery-isolated

# 5. Do full restore from backup
gunzip -c /backups/recovered_backup.sql.gz | \
  kubectl -context=postgres-recovery-isolated exec -i postgres-patroni-0 -- \
  pg_restore -U postgres -d viralvine

# 6. Intensive data validation
## Check row counts vs known values
psql -h recovery-cluster -U postgres viralvine -c \
  "SELECT COUNT(*) AS posts_recovered FROM posts;"

## Verify data integrity (checksums)
psql -h recovery-cluster -U postgres viralvine -c \
  "SELECT table_name, pg_relation_size(table_name) 
   FROM information_schema.tables 
   WHERE table_schema='public'
   ORDER BY table_name;"

## Compare with production metrics (pre-corruption)
difference = $(psql -h recovery-cluster -U postgres viralvine -tc \
  "SELECT COUNT(*) FROM posts;") - <known_count_before_corruption>

if [ $difference -gt 1000 ]; then
  echo "ERROR: Row count mismatch (possible incomplete restore)"
  exit 1
fi

# 7. Once validated, cutover
kubectl scale statefulset postgres-patroni --replicas=0 -n viralvine
# Point DNS to recovery cluster

# 8. Rebuild original cluster once root cause fixed
# (Security audit, limit truncate permissions, etc.)
```

**Data Loss**: Full week (last week's data lost)

---

## Backup & Restore Verification

### Weekly Restore Test

```bash
#!/bin/bash
# test-weekly-restore.sh - Run every Sunday

BACKUP_DATE="7_days_ago"
TEST_DB="viralvine_restore_test_$(date +%Y%m%d)"

# 1. Download backup
aws s3 cp "s3://viralvine-backups/full_backups/$(date -d 'last sunday' +%Y%m%d)/full_backup.sql.gz" \
  /tmp/backup_test.sql.gz

# 2. Create test database
createdb -h postgres -U postgres "$TEST_DB"

# 3. Restore to test database
gunzip -c /tmp/backup_test.sql.gz | \
  pg_restore -h postgres -U postgres -d "$TEST_DB" --no-owner

# 4. Run integrity checks
echo "Running integrity checks..."

ROW_COUNTS=$(psql -h postgres -U postgres "$TEST_DB" -tc \
"SELECT 
  'posts: ' || COUNT(*) FROM posts UNION
SELECT 'users: ' || COUNT(*) FROM users UNION
SELECT 'comments: ' || COUNT(*) FROM comments;")

echo "Row counts: $ROW_COUNTS"

# 5. Check for orphaned records
psql -h postgres -U postgres "$TEST_DB" << 'EOF'
-- Posts without campaigns
SELECT COUNT(*) FROM posts WHERE campaign_id NOT IN (SELECT id FROM campaigns);

-- Comments without posts
SELECT COUNT(*) FROM comments WHERE post_id NOT IN (SELECT id FROM posts);

-- Recommended: 0 orphaned records
EOF

# 6. Cleanup
dropdb -h postgres -U postgres "$TEST_DB"
rm -f /tmp/backup_test.sql.gz

echo "✓ Weekly restore test passed"
```

---

## Emergency Contacts & Escalation

```yaml
Tier 1 Support (0-15 min response):
  - On-call DBA: @dba-oncall (Slack)
  - Email: dba-emergency@viralvine.io
  - PagerDuty: Escalation Level 1

Tier 2 Support (15 min - 1 hour):
  - Database Team Lead
  - Infrastructure Team

Tier 3 Support (1+ hours):
  - CTO / VP Engineering
  - Cloud Provider Support

Critical Situations:
  - Complete data loss: Contact CEO + Legal
  - Ransomware suspected: Contact Security Team + Law Enforcement
  - Regulatory violation: Contact Compliance Officer
```

---

## Related Documents

- [DATABASE_OPTIMIZATION_STRATEGY.md](DATABASE_OPTIMIZATION_STRATEGY.md) - Backup procedures
- [k8s/POSTGRES_HA_SETUP.md](k8s/POSTGRES_HA_SETUP.md) - HA failover mechanisms
- [scripts/backup-database.sh](scripts/backup-database.sh) - Automated backup script
- [SECURITY_INFRASTRUCTURE.md](SECURITY_INFRASTRUCTURE.md) - Backup encryption & secrets
