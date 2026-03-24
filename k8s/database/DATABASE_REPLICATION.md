# Database Replication Setup - Phase 11

## Overview
This guide configures PostgreSQL primary/replica replication for high availability and read scaling on ViralVine.

**Architecture:**
```
Client Apps
    ↓
PgBouncer (Connection Pool)
    ↓
Primary DB (Read/Write)
    ↓
Replicas (Read-Only)
    ├── Replica 1 (Hot Standby)
    ├── Replica 2 (Analytics Queries)
    └── Replica 3 (Backup)
```

## 1. Primary Database Setup

### 1.1 Enable Replication in PostgreSQL Config

Edit `/var/lib/postgresql/16/main/postgresql.conf`:

```ini
# Replication settings
wal_level = replica
max_wal_senders = 10           # Number of allowed replica connections
wal_keep_size = 1GB            # Keep 1GB of WAL segments
hot_standby = on               # Allow queries on replicas
hot_standby_feedback = on      # Prevent primary from removing needed segments
wal_log_hints = on             # Enable HINT bits logging for PITR
synchronous_commit = remote_apply  # Replicas ack before commit
synchronous_standby_names = 'replica_1,replica_2,replica_3'

# Replication slot settings
max_replication_slots = 10
wal_receiver_status_interval = 10s
wal_receiver_timeout = 60s
wal_retrieve_retry_interval = 5s
```

### 1.2 Configure PostgreSQL Authentication (pg_hba.conf)

Add these lines to allow replica connections:

```
# Replication connections
host    replication     replica_user    replica-1.viralvine.svc.cluster.local    md5
host    replication     replica_user    replica-2.viralvine.svc.cluster.local    md5
host    replication     replica_user    replica-3.viralvine.svc.cluster.local    md5
```

### 1.3 Create Replication User

```sql
-- Connect to primary database
CREATE USER replica_user WITH REPLICATION ENCRYPTED PASSWORD 'replica_password_change_me';
GRANT CONNECT ON DATABASE viralvine TO replica_user;
```

### 1.4 Create Replication Slots (for synchronous replication)

```sql
-- Create slots for each replica
SELECT * FROM pg_create_physical_replication_slot('replica_1_slot');
SELECT * FROM pg_create_physical_replication_slot('replica_2_slot');
SELECT * FROM pg_create_physical_replication_slot('replica_3_slot');

-- View active slots
SELECT slot_name, slot_type, active FROM pg_replication_slots;
```

### 1.5 Restart Primary Database

```bash
sudo systemctl restart postgresql@16-main
sudo systemctl status postgresql@16-main
```

## 2. Replica Setup

### 2.1 Prepare Replica via `pg_basebackup`

On each replica node:

```bash
#!/bin/bash
set -e

REPLICA_NAME=$1  # replica-1, replica-2, etc
PRIMARY_HOST="postgres-primary.viralvine.svc.cluster.local"
REPLICA_USER="replica_user"
REPLICA_PASSWORD="replica_password_change_me"
DATA_DIR="/var/lib/postgresql/16/main"
SLOT_NAME="${REPLICA_NAME}_slot"

# Stop PostgreSQL if running
sudo systemctl stop postgresql@16-main || true

# Remove existing data directory
sudo rm -rf $DATA_DIR
sudo mkdir -p $DATA_DIR
sudo chown postgres:postgres $DATA_DIR
sudo chmod 700 $DATA_DIR

# Base backup from primary
export PGPASSWORD="$REPLICA_PASSWORD"
pg_basebackup \
  --host=$PRIMARY_HOST \
  --username=$REPLICA_USER \
  --pgdata=$DATA_DIR \
  --progress \
  --verbose \
  --write-recovery-conf \
  --slot=$SLOT_NAME \
  --compression=gzip

sudo chown -R postgres:postgres $DATA_DIR
```

### 2.2 Configure Replica (recovery.conf for PostgreSQL 12+)

PostgreSQL 12+ uses `postgresql.auto.conf` for recovery parameters:

```ini
# In postgresql.auto.conf
primary_conninfo = 'host=postgres-primary.viralvine.svc.cluster.local port=5432 user=replica_user password=replica_password_change_me'
recovery_target_timeline = 'latest'
wal_receiver_status_interval = 10s
wal_receiver_timeout = 60s
wal_retrieve_retry_interval = 5s
hot_standby_feedback = on
```

### 2.3 Start Replica Database

```bash
sudo systemctl start postgresql@16-main
sudo systemctl status postgresql@16-main

# Check replication status
sudo -u postgres psql -c "SELECT * FROM pg_stat_replication;"
```

## 3. Monitoring Replication

### 3.1 Check Replication Status (Primary)

```sql
-- View client connections and replication
SELECT pid, usename, application_name, client_addr, state, sync_state 
FROM pg_stat_replication;

-- View WAL sender processes
SELECT sync_state, sync_priority, reply_time 
FROM pg_stat_replication;

-- Check WAL position
SELECT pg_lsn_distance(pg_current_wal_lsn(), '0/0') as wal_position_bytes;
```

### 3.2 Check Replication Lag (Replica)

```sql
-- On replica: check how far behind we are
SELECT now() - pg_postmaster_start_time() as uptime;
SELECT extract(epoch from now() - pg_last_xact_replay_timestamp()) as replication_lag_seconds;

-- Monitor receive and replay positions
SELECT 
  slot_name, 
  restart_lsn,
  confirmed_flush_lsn,
  write_lsn,
  flush_lsn,
  replay_lsn
FROM pg_replication_slots
WHERE slot_type = 'physical';
```

### 3.3 Prometheus Metrics

Add to Prometheus scrape config:

```yaml
- job_name: 'postgres-exporter'
  static_configs:
    - targets: ['localhost:9187']  # postgres_exporter default port
  metric_path: '/metrics'
```

Key metrics to track:
- `pg_replication_lag_bytes` - bytes behind primary
- `pg_replication_slot_confirmed_flush_lsn_bytes` - slot progress
- `pg_wal_lsn_bytes` - WAL position
- `pg_stat_replication_write_lag_seconds` - write lag

## 4. Failover Procedure

### 4.1 Manual Failover to Replica

When primary fails:

```sql
-- On replica (becomes new primary)
SELECT pg_promote();

-- Verify promotion
SELECT pg_is_in_recovery();  -- Should return false

-- Check it's now accepting writes
INSERT INTO heartbeat (timestamp) VALUES (NOW());
```

### 4.2 Automated Failover (Patroni)

For production, use Patroni for automatic failover:

```yaml
# patroni-config.yml
scope: viralvine
namespace: /viralvine
name: postgres-1  # unique per node

postgresql:
  data_dir: /var/lib/postgresql/16/main
  bin_dir: /usr/lib/postgresql/16/bin
  pg_ctl_timeout: 300
  use_pg_rewind: true
  parameters:
    wal_level: replica
    max_wal_senders: 10
    wal_keep_size: 1GB

rest_api:
  listen: 0.0.0.0:8008
  connect_address: postgres-1.patroni.local:8008

etcd:
  hosts:
    - etcd-1:2379
    - etcd-2:2379
    - etcd-3:2379
```

## 5. Switchover to New Primary

For planned maintenance:

```bash
# On current primary
pg_ctl promote  # OR
SELECT pg_ctl('promote', 'fast');

# Then on replica
SELECT pg_promote();
```

## 6. Troubleshooting

### 6.1 Replica Not Catching Up

```bash
# Check WAL availability
ls -lh /var/lib/postgresql/16/main/pg_wal/

# Check network connectivity
telnet postgres-primary.viralvine.svc.cluster.local 5432

# Check replica logs
tail -f /var/log/postgresql/postgresql-16-main.log

# Manually restart replication on replica
sudo systemctl restart postgresql@16-main
```

### 6.2 High Replication Lag

```sql
-- On primary: Force WAL flush
CHECKPOINT;

-- On replica: Increase replay speed by adjusting
-- recovery_prefetch (PostgreSQL 15+)
-- In postgresql.conf: recovery_prefetch = 'try'
```

### 6.3 Slot is Inactive

```sql
-- Check slot activity
SELECT slot_name, active, restart_lsn FROM pg_replication_slots;

-- If active=false, replica may be down
-- Activate by restarting replica or waiting for next connection
```

## 7. Backup Strategy with Replication

Use replicas for backups to avoid impacting primary:

```bash
#!/bin/bash
# Run full backup on replica-3
PGHOST=replica-3.viralvine.svc.cluster.local
PGUSER=postgres

pg_dump -Fc -j 4 viralvine > ~/backups/viralvine_$(date +%Y%m%d_%H%M%S).dump

# Or use replica for continuous archiving
pg_basebackup \
  --host=replica-3.viralvine.svc.cluster.local \
  --username=postgres \
  --pgdata=~/backups/replica_backup_$(date +%Y%m%d) \
  --progress
```

## 8. Performance Tuning

### 8.1 Read Pool Configuration

In application or PgBouncer, route queries:

```
# Writes always go to primary
PgBouncer -> postgres-primary
port=6432

# Reads distributed across replicas
Replica 1 -> replica-1:5432
Replica 2 -> replica-2:5432
Replica 3 -> replica-3:5432
```

### 8.2 Optimize Synchronous Replication

For lower latency, allow async:

```ini
# In postgresql.conf
synchronous_commit = remote_write  # Write to disk then return
# OR
synchronous_commit = local         # Return immediately (riskier)
```

## 9. Reference

- [PostgreSQL Replication Docs](https://www.postgresql.org/docs/current/warm-standby.html)
- [PgBouncer Connection Pooling](https://www.pgbouncer.org/)
- [Patroni for HA](https://github.com/zalando/patroni)
