# ViralVine - Operational Runbook

Step-by-step procedures for common operational tasks and incident response.

**Last Updated:** March 13, 2026  
**Audience:** DevOps, Site Reliability Engineers, On-Call Engineers

---

## 🚨 Emergency Response

### System Down - Immediate Actions (0-5 minutes)

**SYMPTOM:** Users report errors, dashboards show 0 successful requests

**STEP 1: Verify the problem**
```bash
# Check API health
curl -v https://api.viralvine.com/health

# If 502/503 Bad Gateway → reverse proxy down
# If timeout → API service crashed
# If 500 → database issue
```

**STEP 2: Check logs immediately**
```bash
# Tail last 100 errors
docker logs viralvine-api 2>&1 | tail -100

# Search for FATAL or ERROR
docker logs viralvine-api 2>&1 | grep -i "fatal\|error"

# Check database logs
docker logs viralvine-postgres 2>&1 | tail -50
```

**STEP 3: Notify team**
```
#incidents Slack channel:
"🔴 CRITICAL: API down at 14:32 UTC
Symptom: [describe issue]
Action: [what you're doing]
ETA: TBD"
```

**STEP 4: Quick restart (if safe)**
```bash
# Restart API container
docker-compose restart api

# Wait for health check
sleep 10
curl https://api.viralvine.com/health

# If still down, skip to "Rollback" below
```

**STEP 5: Rollback if restart fails**
```bash
# See "Rollback Procedure" section below
# Deploy previous known-good version
```

---

### Database Connection Lost

**SYMPTOM:** Logs show "connection refused" or "too many connections"

**OPTIONS:**

**Option A: Connection Pool Exhausted**
```bash
# Check open connections
docker exec viralvine-postgres psql -U postgres -c "
  SELECT datname, count(*) FROM pg_stat_activity GROUP BY datname;
"

# If > 18/20 connections:
# 1. Identify slow queries
docker exec viralvine-postgres psql -U postgres -c "
  SELECT pid, usename, state, query FROM pg_stat_activity
  WHERE state != 'idle'
  ORDER BY query_start DESC;
"

# 2. Kill idle connections
docker exec viralvine-postgres psql -U postgres -c "
  SELECT pg_terminate_backend(pid) 
  FROM pg_stat_activity 
  WHERE state = 'idle' AND query_start < now() - interval '5 minutes';
"

# 3. Restart API to recycle connections
docker-compose restart api
```

**Option B: Database Totally Down**
```bash
# Check if container is running
docker ps | grep postgres

# If not running:
docker-compose up -d postgres
sleep 10

# Verify startup with:
docker logs postgres | tail -20

# Then restart API
docker-compose restart api

# Run migrations if needed after restart
docker exec viralvine-api sqlx migrate run
```

**Option C: Wrong Credentials**
```bash
# Check environment variable
docker exec viralvine-api env | grep DATABASE_URL

# Verify credentials match database
docker exec viralvine-postgres psql -U postgres -c "\du"

# If wrong, update .env and restart
nano .env  # Fix DATABASE_URL
docker-compose restart api
```

---

### High Error Rate (> 5%)

**SYMPTOM:** Monitoring shows more than 5% of requests returning errors

**INITIAL DIAGNOSIS:**

```bash
# Find what requests are failing
docker logs viralvine-api 2>&1 | grep -i "error" | head -20

# Check error pattern
# All same endpoint? → Endpoint bug
# All same error type? → Common issue
# Different endpoints? → Infrastructure issue
```

**QUICK CHECKS:**

```bash
# 1. Is rate limiting too aggressive?
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  SELECT ip_address, COUNT(*) as attempts
  FROM rate_limit_events
  WHERE created_at > NOW() - INTERVAL '1 hour'
  GROUP BY ip_address
  HAVING COUNT(*) > 20
  ORDER BY COUNT(*) DESC;
"

# 2. Is database slow?
docker exec viralvine-postgres psql -U postgres -c "
  SELECT query, mean_exec_time FROM pg_stat_statements
  ORDER BY mean_exec_time DESC LIMIT 5;
"

# 3. Is memory exhausted?
docker stats viralvine-api --no-stream | grep -oE "[0-9.]+%" | head -1

# 4. Are there request timeouts?
docker logs viralvine-api 2>&1 | grep -i "timeout" | wc -l
```

**REMEDIATION:**

```bash
# If rate limiting too aggressive:
docker-compose exec api env
# Edit .env and adjust RATE_LIMIT_*
# Restart: docker-compose restart api

# If database slow:
# Add indexes (see DATABASE_MIGRATIONS.md)
# Or scale up replicas

# If memory exhausted:
# Increase container memory limit
# Restart: docker-compose restart api

# If timeouts:
# Increase REQUEST_TIMEOUT_SECONDS or fix slow queries
```

---

## 📋 Routine Operations

### Daily Health Check (Morning)

**Time Required:** 5 minutes  
**When:** Every morning before business hours

```bash
#!/bin/bash
# Checklist for daily health check

echo "=== Daily Health Check ==="
date

echo "1. Service Status"
curl -s https://api.viralvine.com/health | jq .
# Should return: {"status":"ok","timestamp":"..."}

echo "2. Error Rate (last 24 hours)"
docker logs viralvine-api 2>&1 | grep ERROR | wc -l
# Should be < 10 errors

echo "3. Database Connections"
docker exec viralvine-postgres psql -U postgres -c "
  SELECT COUNT(*) FROM pg_stat_activity WHERE datname = 'viralvine';
"
# Should be < 15

echo "4. Disk Usage"
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  SELECT
    round(pg_database_size('viralvine') / 1024 / 1024 / 1024, 2) as size_gb;
"
# Should be stable or slowly growing

echo "5. Backup Status"
ls -lh /backups/viralvine* | tail -1
# Should have fresh backup from last night

echo "=== END Daily Health Check ==="
```

**Actions if issues found:**
- Error rate high? → Check logs, identify root cause
- Disk growing too fast? → Archive old logs, check for data bloat
- Backup missing? → Verify backup job is schedule correct

---

### Weekly Database Maintenance

**Time Required:** 30 minutes  
**When:** Sunday at 2 AM UTC (during low traffic)

```bash
# 1. Vacuum database (cleanup disk space)
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  VACUUM ANALYZE;
"
# This rebuilds indexes and reclaims space

# 2. Check for dead rows
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  SELECT schemaname, tablename, 
         round(100 * (SELECT count(*) FROM pg_class WHERE oid=pgc.relfilenode AND relkind='t')::float / 
         (SELECT count(*) FROM pg_class WHERE oid=pgc.relfilenode)::float, 2) as dead_ratio
  FROM pg_class pgc
  JOIN pg_tables pgt ON pgt.tablename = pgc.relname
  WHERE dead_ratio > 10;
"
# If rows high (> 50%), consider re-indexing

# 3. Reindex if needed
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  REINDEX DATABASE viralvine;
"

# 4. Update statistics
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  ANALYZE VERBOSE;
"

# 5. Backup after maintenance
docker exec viralvine-postgres pg_dump -U postgres viralvine | \
  gzip > /backups/viralvine_maintenance_$(date +%Y%m%d).sql.gz
```

---

### Monthly Security Audit

**Time Required:** 1 hour  
**When:** First Monday of month

**CHECKLIST:**

```bash
# 1. Check for secrets in code
cd /path/to/viralvine
git log -p | grep -i "password\|secret\|token" | head -20
# Should find none

# 2. Review recent deployments
git log --oneline | head -20
# Should be clean commits

# 3. Scan dependencies for vulnerabilities
cargo audit
npm audit
# Should show no critical vulnerabilities

# 4. Check pod security policies
docker ps --format "table {{.Image}}\t{{.Status}}"
# All should be official/trusted images

# 5. Review IAM permissions (if using AWS)
aws iam list-access-keys --user-name app-deployer
# Should have < 2 active keys

# 6. Check SSL certificates expiration
echo | openssl s_client -servername api.viralvine.com -connect api.viralvine.com:443 | \
  openssl x509 -noout -dates
# Expiration should be > 30 days away

# 7. Review recent errors for security issues
docker logs viralvine-api 2>&1 | grep -i "security\|unauthorized\|forbidden" | tail -20
# Should not see patterns of attacks

# 8. Audit admin actions
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  SELECT * FROM audit_logs 
  WHERE action IN ('admin_login', 'admin_delete', 'admin_update')
  AND created_at > NOW() - INTERVAL '1 month'
  ORDER BY created_at DESC;
"
# Review all admin actions
```

---

### Quarterly Disaster Recovery Drill

**Time Required:** 2 hours  
**When:** Quarterly (Jan, Apr, Jul, Oct)

**Objective:** Verify all backups and recovery procedures work

```bash
# 1. List available backups
ls -lh /backups/ | tail -10

# 2. Pick a week-old backup
BACKUP_FILE=/backups/viralvine_2026_03_06.sql.gz

# 3. Create test database
docker exec viralvine-postgres psql -U postgres -c "
  CREATE DATABASE viralvine_test;
"

# 4. Restore from backup
gunzip -c $BACKUP_FILE | \
  docker exec -i viralvine-postgres \
  psql -U postgres -d viralvine_test

# 5. Verify data integrity
docker exec viralvine-postgres psql -U postgres -d viralvine_test -c "
  SELECT COUNT(*) as users FROM users;
  SELECT COUNT(*) as reports FROM reports;
  SELECT COUNT(*) as bulletins FROM bulletins;
"
# Note the counts for comparison

# 6. Compare with production
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  SELECT COUNT(*) as users FROM users;
  SELECT COUNT(*) as reports FROM reports;
  SELECT COUNT(*) as bulletins FROM bulletins;
"
# Counts should be roughly similar (accounting for new data added since backup)

# 7. Clean up test database
docker exec viralvine-postgres psql -U postgres -c "
  DROP DATABASE viralvine_test;
"

# 8. Document result
echo "✅ Backup restored successfully at $(date)" >> /var/log/disaster_recovery_drills.log
```

---

## 🔄 Common Maintenance Tasks

### Rotate JWT Secret

**Frequency:** Every 30 days  
**Impact:** All sessions invalidated (users must re-login)

```bash
# 1. Generate new secret
NEW_SECRET=$(openssl rand -base64 32)
echo "New JWT_SECRET: $NEW_SECRET"

# 2. Update vault (if using)
aws secretsmanager update-secret \
  --secret-id viralvine/prod/jwt-secret \
  --secret-string "$NEW_SECRET"

# 3. Store old secret temporarily for transition
# (optional, allows some time for token expiration)

# 4. Update .env and redeploy
nano .env
# Change JWT_SECRET=$NEW_SECRET
docker-compose restart api

# 5. Verify rotation worked
curl -s https://api.viralvine.com/health

# 6. Notify team
echo "JWT secret rotated successfully at $(date)" | \
  tee -a /var/log/rotations.log
# Post in #ops Slack channel
```

---

### Purge Old Audit Logs

**Frequency:** Monthly  
**Purpose:** Keep database size manageable

```bash
# 1. Check current size
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  SELECT 
    round(pg_total_relation_size('audit_logs') / 1024 / 1024, 2) as size_mb,
    COUNT(*) as total_rows
  FROM audit_logs;
"

# 2. Delete old logs (90+ days old)
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  DELETE FROM audit_logs 
  WHERE created_at < NOW() - INTERVAL '90 days';
"

# 3. Verify deletion
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  SELECT COUNT(*) FROM audit_logs;
"

# 4. Vacuum to reclaim space
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  VACUUM ANALYZE audit_logs;
"

# 5. Confirm space freed
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  SELECT 
    round(pg_total_relation_size('audit_logs') / 1024 / 1024, 2) as size_mb,
    COUNT(*) as total_rows
  FROM audit_logs;
"
```

---

### Clean Expired Refresh Tokens

**Frequency:** Daily (automated) or manually as needed  
**Purpose:** Remove tokens from database that have expired

```bash
# Option 1: Automated (via scheduled job)
# Already configured in Cargo to run daily at 3 AM UTC
# See: src/bin/cleanup_refresh_tokens.rs

# Option 2: Manual cleanup
docker exec viralvine-api cargo run --bin cleanup_refresh_tokens

# Option 3: Direct database cleanup
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  DELETE FROM refresh_tokens
  WHERE expires_at < NOW();
"
```

---

### Scale Database Connection Pool

**When:** Error rate due to "too many connections"

```bash
# 1. Check current pool size
grep DATABASE_MAX_CONNECTIONS .env

# 2. Increase pool size
sed -i 's/DATABASE_MAX_CONNECTIONS=20/DATABASE_MAX_CONNECTIONS=40/' .env

# 3. Redeploy
docker-compose up -d api

# 4. Verify
docker exec viralvine-api env | grep DATABASE_MAX_CONNECTIONS

# 5. Monitor
docker logs viralvine-api -f | grep "connection"
```

---

## 🔧 Troubleshooting Guide

### "Connection timeout" errors in logs

```bash
# Check database is responding
docker exec viralvine-postgres pg_isready -U postgres

# If not responding:
docker logs viralvine-postgres | tail -20
# If OOM: increase container memory
# If crashed: restart

# Check network connectivity
docker network ls
docker network inspect viralvine_default

# If network down: recreate
docker-compose down
docker-compose up -d
```

### Out of Disk Space

```bash
# Find space usage
df -h /

# Clean up Docker (if safe)
docker system prune -a --volumes

# Or clean up log files
find /var/log -name "*.log" -mtime +30 -delete
find /var/lib/docker/containers -name "*json.log" -mtime +7 -delete

# Restart Docker daemon
systemctl restart docker
```

### High Memory Usage

```bash
# Check which container
docker stats --no-stream

# If API consuming > 1GB:
# 1. Check for memory leak
# 2. Restart container
docker-compose restart api

# If database consuming > 2GB:
# 1. Run VACUUM
# 2. Check for large uncompressed backups
```

---

## 📞 Escalation

**Who to contact based on issue:**

| Symptom | Responsible | Contact |
|---------|-------------|---------|
| API crashes | Backend lead | #incidents Slack |
| Database issues | DBA/DevOps | PagerDuty alert |
| Network/DNS | Network team | Network oncall |
| Deployment failed | DevOps lead | #deployments Slack |
| Security breach | Security lead | Incident commander |

---

## 📊 Key Metrics to Monitor

```bash
# Check these regularly in monitoring dashboard

# API Response Time
P50 < 50ms
P95 < 150ms
P99 < 500ms

# Error Rate
< 0.5% error rate

# Database
Connections: < 18/20
Query time: < 100ms
Disk: < 85% full

# System Resources
CPU: < 75%
Memory: < 80%
Disk I/O: < 80%
```

---

## 📝 Logging Issues

**Always log your actions:**

```bash
# Keep a runbook log  
echo "$(date): Rotated JWT secret - $(whoami)" >> /var/log/operations.log

# Include in incident reports
Timestamp: 2026-03-13 14:32:00 UTC
Issue: API 502 errors
Action: Restarted API container
Status: Resolved
Duration: 8 minutes
Impact: 500 users affected
```

---

**Last Updated:** March 13, 2026  
**Document Owner:** DevOps Team Lead  
**Next Review:** April 13, 2026
