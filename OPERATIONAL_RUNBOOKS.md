# ViralVine Operational Runbooks

Production SRE procedures and incident response playbooks for ViralVine platform.

**Audience:** DevOps, SRE, On-Call Engineers  
**Last Updated:** March 18, 2026  
**Emergency Contact:** devops@viralvine.app | Slack: #incidents

---

## Table of Contents

1. [Incident Response Framework](#incident-response-framework)
2. [Common Incidents & Remediation](#common-incidents--remediation)
3. [Disaster Recovery Procedures](#disaster-recovery-procedures)
4. [Scaling Procedures](#scaling-procedures)
5. [Performance Optimization](#performance-optimization)
6. [Backup & Recovery](#backup--recovery)
7. [Security Incidents](#security-incidents)
8. [Post-Incident Review](#post-incident-review)

---

## Incident Response Framework

### Severity Levels

| Level | Name | Response Time | Escalation | Impact |
|-------|------|---------------|-----------| --------|
| **P1** | Critical | 5 min | Page on-call | >50% users affected, data loss risk |
| **P2** | High | 15 min | Notify team | 10-50% users affected, degraded service |
| **P3** | Medium | 1 hour | Track issue | <10% users affected, workaround exists |
| **P4** | Low | 24 hours | Document | Cosmetic issue, no user impact |

### Incident Channel

**All incidents reported to:** `#incidents` Slack channel

**Format for incident report:**
```
@incidents
Severity: P[1-4]
Service: [api|web|db|redis|monitoring]
Symptom: [brief description]
Impact: [number of users/transactions affected]
Started: [timestamp]
Detection: [how was this found]
```

### Response Checklist

1. ✅ Acknowledge incident in #incidents
2. ✅ Assess severity and page if P1/P2
3. ✅ Start incident timeline (Slack thread)
4. ✅ Gather metrics/logs/context
5. ✅ Implement mitigation/fix
6. ✅ Verify resolution
7. ✅ Post-incident review (24 hours)

---

## Common Incidents & Remediation

### Incident 1: API Service Unavailable

**Symptoms:**
- `/health/live` endpoint returns 5xx or timeout
- API pods in CrashLoopBackOff or Pending state
- Prometheus shows 0 API instances scraping

**Immediate Diagnostics (2-3 minutes):**

```bash
# 1. Check pod status
kubectl get pods -n viralvine -l app=viralvine-api

# 2. Get pod details
kubectl describe pod <pod-name> -n viralvine

# 3. Check logs
kubectl logs <pod-name> -n viralvine -c viralvine-api --tail=100

# 4. Check for restart loops
kubectl get events -n viralvine | grep -i restart

# 5. Check node resources
kubectl top nodes
kubectl describe nodes | grep -A5 "Allocatable"

# 6. Check disk space
kubectl exec -it <pod-name> -n viralvine -- df -h /
```

**Common Causes & Fixes:**

**Cause A: Database Connection Failure**
```
Log Error: "failed to connect to database"
```
Fix:
```bash
# 1. Verify database is running
kubectl get pods -n viralvine -l app=viralvine-db

# 2. Test database connectivity
kubectl run -it --rm pg-test --image=postgres:16 --restart=Never -n viralvine -- \
  psql -h viralvine-db.viralvine.svc.cluster.local -U viralvine_user \
  -d viralvine_db -c "SELECT 1"

# 3. Check database logs
kubectl logs statefulset/viralvine-db -n viralvine -c postgres --tail=50

# 4. Increase database pool if connection limit hit:
# In values.yaml: api.env.DATABASE_POOL_SIZE
# Then: helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine
```

**Cause B: Insufficient Memory**
```
Log Error: "out of memory" or OOMKilled
kubectl describe pod <pod-name> | grep -A2 "Last State"
```
Fix:
```bash
# 1. Check current memory usage
kubectl top pods -n viralvine -l app=viralvine-api --containers

# 2. Increase memory limits
# Edit values-prod.yaml:
api:
  resources:
    limits:
      memory: 2Gi  # Increase from 1Gi

# 3. Reapply
helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine

# 4. Monitor deployment
kubectl rollout status deployment/viralvine-api -n viralvine
```

**Cause C: Readiness Probe Failure**
```
Log Error: "readiness probe failed" 
```
Fix:
```bash
# 1. Test endpoint manually
kubectl exec -it <pod-name> -n viralvine -- \
  curl -f http://localhost:3002/health/ready

# 2. Check probe timeout
# May be too short - increase in values.yaml:
api:
  readinessProbe:
    initialDelaySeconds: 15  # Increase from 10
    periodSeconds: 10        # Increase from 5

# 3. Reapply
helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine
```

**Cause D: Image Pull Error**
```
Log Error: "BackOff pulling image" or "ImagePullBackOff"
```
Fix:
```bash
# 1. Verify image exists
docker pull viralvine/api:v1.0.0

# 2. Check image credentials
kubectl get secrets -n viralvine -l type=dockercfg

# 3. Recreate image pull secret if needed
kubectl create secret docker-registry regcred \
  --docker-server=docker.io \
  --docker-username=<username> \
  --docker-password=<password> \
  -n viralvine

# 4. Update deployment to use secret
# Edit values.yaml: global.imagePullSecrets
helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine
```

**Remediation Confirmation:**
```bash
# Verify API is healthy
kubectl run -it --rm curl --image=curlimages/curl --restart=Never -n viralvine -- \
  curl -f http://viralvine-api.viralvine.svc.cluster.local:3002/health/live

# Should return: {"status":"healthy"}
```

---

### Incident 2: Database Connection Errors

**Symptoms:**
- "connection refused" errors in API logs
- Queries timing out
- Connection pool exhausted warnings

**Diagnostics:**

```bash
# 1. Check database pod
kubectl get pods -n viralvine -l app=viralvine-db

# 2. Connect to database
kubectl run -it --rm psql --image=postgres:16 --restart=Never -n viralvine -- \
  psql -h viralvine-db -U viralvine_user -d viralvine_db

# 3. Inside psql, check connections
SELECT datname, count(*) FROM pg_stat_activity GROUP BY datname;

# 4. Check slow queries
SELECT query, mean_time FROM pg_stat_statements 
WHERE mean_time > 100 ORDER BY mean_time DESC LIMIT 10;

# 5. Check blocking queries
SELECT pid, usename, pg_blocking_pids(pid), query 
FROM pg_stat_activity WHERE pg_blocking_pids(pid)::text != '{}';
```

**Common Causes & Fixes:**

**Cause A: Connection Pool Exhausted**
```
Error in logs: "could not allocate resource: connection pool exhausted"
```
Fix:
```bash
# 1. Increase pool size in values-prod.yaml
api:
  env:
    DATABASE_POOL_SIZE: "20"  # Increase from 15

# 2. Upgrade release
helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine

# 3. Or temporarily reduce replicas
kubectl scale deployment/viralvine-api --replicas=2 -n viralvine

# 4. Monitor new pool exhaustion
kubectl logs -f statefulset/viralvine-db -n viralvine | grep "connection"
```

**Cause B: Zombie Connections**
```
Connections stuck in "idle in transaction" state
```
Fix:
```bash
# In psql terminal:
-- Identify zombie connections
SELECT pid, usename, state, query_start, query 
FROM pg_stat_activity 
WHERE state = 'idle in transaction' AND now() - query_start > '00:10:00';

-- Kill idle transaction (if safe)
SELECT pg_terminate_backend(pid) 
FROM pg_stat_activity 
WHERE state = 'idle in transaction' AND now() - query_start > '00:10:00';

-- Or kill all connections from specific app
SELECT pg_terminate_backend(pid) 
FROM pg_stat_activity 
WHERE application_name = 'viralvine-api' AND idle_in_transaction_aborted;
```

**Cause C: Slow Query**
```
Lock holds, blocking other transactions
```
Fix:
```bash
# In psql: Find blocking query
SELECT DISTINCT blocked_locks.pid AS blocked_pid,
  blocking_locks.pid AS blocking_pid,
  blocked_statements.query AS blocked_statement,
  blocking_statements.query AS blocking_statement
FROM pg_catalog.pg_locks blocked_locks
JOIN pg_catalog.pg_stat_statements blocked_statements 
  ON blocked_locks.pid = blocked_statements.pid
JOIN pg_catalog.pg_locks blocking_locks 
  ON blocking_locks.locktype = blocked_locks.locktype
JOIN pg_catalog.pg_stat_statements blocking_statements 
  ON blocking_locks.pid = blocking_statements.pid
WHERE NOT blocked_locks.granted
  AND blocked_locks.pid != blocking_locks.pid;

-- Kill blocking query (verify it's safe first)
SELECT pg_terminate_backend(<blocking_pid>);
```

---

### Incident 3: High Memory Usage (API or Database)

**Symptoms:**
- Memory usage approaching 100% limit
- `kubectl top` shows high memory
- Pod hitting memory limit and being restarted

**Diagnostics:**

```bash
# 1. Check memory by pod
kubectl top pods -n viralvine --containers

# 2. For API - check if log verbose
kubectl exec <pod-name> -n viralvine -- ps aux | grep "RUST_LOG"

# 3. For Database - check cache size
kubectl exec -it statefulset/viralvine-db -n viralvine -- psql -U postgres -c \
  "SHOW shared_buffers; SHOW work_mem; SHOW maintenance_work_mem;"

# 4. Check OOMKilled events
kubectl get events -n viralvine | grep OOMKilled
```

**Common Causes & Fixes:**

**Cause A: Verbose Logging (API)**
```bash
# Temporarily reduce log level
kubectl set env deployment/viralvine-api RUST_LOG=warn -n viralvine

# Verify: logs should become sparse
kubectl logs -f deployment/viralvine-api -n viralvine | head -20

# Permanent fix: update values-prod.yaml
api:
  env:
    RUST_LOG: "warn"  # Reduce from "info"

helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine
```

**Cause B: Cache Bloat (Redis)**
```bash
# Check Redis memory
kubectl exec -it statefulset/viralvine-redis -n viralvine -- redis-cli INFO memory

# Expected info:
# used_memory: <current>
# maxmemory: <limit>

# If used_memory near maxmemory, trigger eviction
kubectl exec -it statefulset/viralvine-redis -n viralvine -- redis-cli FLUSHDB ASYNC

# Or increase maxmemory
redis:
  config:
    maxmemory: "2gb"  # Increase from 1gb

helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine
```

**Cause C: Unindexed Query (Database)**
```bash
# Find slow unindexed queries
kubectl exec -it statefulset/viralvine-db -n viralvine -- psql -U viralvine_user -d viralvine_db -c \
  "SELECT query, calls, mean_time FROM pg_stat_statements 
   WHERE mean_time > 500 ORDER BY mean_time DESC LIMIT 5;"

# Add index for slow query
-- Example: if "division" column scans full table
CREATE INDEX idx_reports_division ON reports(division);

-- Verify index usage
ANALYZE;
EXPLAIN ANALYZE SELECT * FROM reports WHERE division = 'Dhaka';
```

---

### Incident 4: High Latency / Slow Responses

**Symptoms:**
- API response times >1000ms (target: <500ms p95)
- User complaints about slow page loads
- Prometheus `api_response_time_seconds` spikes

**Diagnostics:**

```bash
# 1. Check Prometheus metrics
# Query: histogram_quantile(0.95, rate(api_response_time_seconds_bucket[5m]))
# Should be <500ms

# 2. Check API logs for slow requests
kubectl logs statefulset/viralvine-api -n viralvine | grep "duration_ms" | \
  awk '{print $NF}' | sort -n | tail -20

# 3. Check database slow log
kubectl exec -it statefulset/viralvine-db -n viralvine -- psql -U viralvine_user -d viralvine_db -c \
  "SELECT query, mean_time, calls FROM pg_stat_statements 
   WHERE mean_time > 100 ORDER BY mean_time DESC LIMIT 10;"

# 4. Check network latency between pods
kubectl run -it --rm netperf --image=netperf --restart=Never -n viralvine -- \
  netperf -H viralvine-db.viralvine.svc.cluster.local -l 10

# 5. Check CPU utilization
kubectl top pods -n viralvine --containers
```

**Common Causes & Fixes:**

**Cause A: Unoptimized Query**

Steps:
1. Identify slow query from logs
2. Run EXPLAIN ANALYZE in database
3. Check if query uses index
4. Add index if needed

```bash
# Example: Reports list by division is slow
kubectl exec -it statefulset/viralvine-db -n viralvine -- psql -U viralvine_user -d viralvine_db

# In psql:
EXPLAIN ANALYZE 
SELECT * FROM reports WHERE division = 'Dhaka' AND status = 'pending' 
ORDER BY created_at DESC LIMIT 50;

-- If "Seq Scan" (should be "Index Scan"), add index:
CREATE INDEX idx_reports_division_status_created 
ON reports(division, status, created_at DESC);

ANALYZE;

-- Re-run EXPLAIN to verify index is used
EXPLAIN ANALYZE 
SELECT * FROM reports WHERE division = 'Dhaka' AND status = 'pending' 
ORDER BY created_at DESC LIMIT 50;
```

**Cause B: Insufficient Database Connection Pooling**

```bash
# Check pool contention
kubectl exec -it statefulset/viralvine-db -n viralvine -- psql -U postgres -c \
  "SELECT count(*) as total_connections FROM pg_stat_activity;"

# If > 90 connections and maxmemory only 100:
# Increase DATABASE_POOL_SIZE in values-prod.yaml
api:
  env:
    DATABASE_POOL_SIZE: "25"  # Increase from 15

helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine
```

**Cause C: Hot Shard / Unbalanced Load**

```bash
# Check if all API replicas are handling traffic equally
kubectl logs -f deployment/viralvine-api -n viralvine | \
  grep "request_id" | awk '{print $NF}' | sort | uniq -c

# If one pod handling more traffic, check affinity:
kubectl get pods -n viralvine -l app=viralvine-api -o wide

# If unevenly distributed, restart to re-balance
kubectl rollout restart deployment/viralvine-api -n viralvine
```

**Cause D: Cache Missing / Redis Slow**

```bash
# Check Redis performance
kubectl exec -it statefulset/viralvine-redis -n viralvine -- redis-cli \
  --latency-history -i 1

# If latency >10ms, check memory pressure
kubectl exec -it statefulset/viralvine-redis -n viralvine -- redis-cli INFO memory

# Check eviction stats
kubectl exec -it statefulset/viralvine-redis -n viralvine -- redis-cli INFO stats | \
  grep -E "evicted|expired"

# If high evictions, increase maxmemory
redis:
  config:
    maxmemory: "2gb"

helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine
```

---

### Incident 5: Node Failure

**Symptoms:**
- Node becomes NotReady
- Pods in Pending state
- Some replicas missing

**Diagnostics:**

```bash
# 1. Check node status
kubectl get nodes

# 2. Describe failed node
kubectl describe node <node-name> | grep -A10 "Conditions"

# 3. Check pods on failed node
kubectl get pods --all-namespaces --field-selector spec.nodeName=<node-name>

# 4. Check node logs
# SSH to node then: sudo journalctl -u kubelet -n 100

# 5. Check node resources
kubectl top node <node-name>
```

**Common Causes & Fixes:**

**Cause A: Node Disk Full**
```bash
# Check disk usage
kubectl exec node-healthcheck -- df -h /var/lib/kubelet

# Clean up old containers/images
kubectl debug node/<node-name> -it --image=ubuntu
# Inside debug pod: df -h /host/var/lib/docker

# From outside - evict all pods from node (for maintenance)
kubectl cordon <node-name>
kubectl drain <node-name> --ignore-daemonsets --delete-emptydir-data --grace-period=30

# Or forcefully delete pods if they don't reschedule
kubectl delete pods --all-namespaces --field-selector spec.nodeName=<node-name> --grace-period=0 --force
```

**Cause B: Node Out of Memory**
```bash
# Evict node
kubectl cordon <node-name>
kubectl drain <node-name> --ignore-daemonsets --delete-emptydir-data

# Reboot node (if using cloud provider)
# Or replace node in cluster
```

**Cause C: Node Network Disconnected**
```bash
# Try to SSH to node
ssh <node-ip>

# If SSH fails, restart node
# Cloud provider: console.cloud.google.com → Compute → VM Instances → Restart

# Monitor recovery
watch 'kubectl get nodes'
```

**Remediation:**

```bash
# Once node is recovered/replaced, uncordon it
kubectl uncordon <node-name>

# Verify workloads are rescheduled
kubectl get pods -o wide -n viralvine
```

---

### Incident 6: Network Partition / Pod Communication Failure

**Symptoms:**
- API to DB connection timeouts
- Services cannot reach each other
- DNS resolution failures

**Diagnostics:**

```bash
# 1. Test DNS resolution
kubectl run -it --rm dnstools --image=gcr.io/kubernetes-e2e-test-images/dnsutils --restart=Never -n viralvine -- \
  nslookup viralvine-db.viralvine.svc.cluster.local

# 2. Test connectivity between pods
kubectl exec -it <api-pod> -n viralvine -- \
  curl -v http://viralvine-db.viralvine.svc.cluster.local:5432/

# 3. Check network policies
kubectl get networkpolicies -n viralvine

# 4. Test if policy is blocking
kubectl describe networkpolicy <policy-name> -n viralvine

# 5. Check service endpoints
kubectl get endpoints -n viralvine

# 6. Check service DNS
kubectl run -it --rm busybox --image=busybox --restart=Never -n viralvine -- \
  nslookup viralvine-api
```

**Common Causes & Fixes:**

**Cause A: Network Policy Blocking Traffic**

```bash
# List all network policies in namespace
kubectl get networkpolicies -n viralvine

# Check if too restrictive
kubectl get networkpolicies viralvine-default-deny -n viralvine -o yaml | \
  grep -A20 "ingress:" | head -25

# Test by temporarily disabling policy (ONLY for debugging)
kubectl delete networkpolicy viralvine-default-deny -n viralvine

# Verify traffic flows
kubectl exec -it <api-pod> -n viralvine -- \
  curl http://viralvine-db.viralvine.svc.cluster.local:5432

# If works, policy was issue - check and fix policy
# Then re-apply with: kubectl apply -f k8s/manifests/viralvine-security.yaml
```

**Cause B: DNS Resolution Failure**

```bash
# Check CoreDNS pods
kubectl get pods -n kube-system -l k8s-app=kube-dns

# Check if CoreDNS is running
kubectl logs -n kube-system -l k8s-app=kube-dns --tail=50

# Test internal DNS
kubectl run -it --rm dnstest --image=alpine --restart=Never -n viralvine -- \
  nslookup kubernetes.default

# If /etc/resolv.conf is wrong, check kubelet config:
# (SSH to node) sudo cat /var/lib/kubelet/kubeconfig | grep server

# Restart CoreDNS
kubectl rollout restart deployment/coredns -n kube-system
```

**Cause C: Service Endpoint Not Ready**

```bash
# Check service endpoints
kubectl get endpoints -n viralvine

# Example output:
# NAME                 ENDPOINTS                                 AGE
# viralvine-api        10.0.1.5:3002, 10.0.2.6:3002              2d
# viralvine-db         10.0.3.7:5432                              2d

# If ENDPOINTS is empty, pods not ready
# Check pod logs: kubectl logs -f deployment/viralvine-api -n viralvine

# Verify health checks are passing
kubectl describe pod <api-pod> -n viralvine | grep -A5 "Readiness"
```

---

## Disaster Recovery Procedures

### DR Scenario 1: Single Replica Failure

**RTO:** 1-2 minutes  
**RPO:** 0 (no data loss)

**Procedure:**

```bash
# 1. Kubernetes automatically reschedules pod
kubectl get pods -n viralvine -w  # Watch for replacement

# 2. Verify new pod is healthy
kubectl wait --for=condition=Ready pod/<new-pod-name> -n viralvine --timeout=60s

# 3. Monitor traffic resumption
kubectl logs -f <new-pod> -n viralvine

# No manual intervention needed - automatic through ReplicaSet
```

---

### DR Scenario 2: Complete API Cluster Failure

**RTO:** 5-10 minutes  
**RPO:** 0 (stateless API)

**Procedure:**

```bash
# 1. Verify all pods are down
kubectl get pods -n viralvine -l app=viralvine-api

# 2. Check node status
kubectl get nodes | grep NotReady

# 3. If nodes healthy, recreate deployment
helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine

# OR if nodes down, migrate to new nodes
kubectl cordon <failed-nodes>
kubectl drain <failed-nodes> --ignore-daemonsets --delete-emptydir-data --force --grace-period=0

# 4. Verify API is responding
for i in {1..30}; do
  curl -s http://viralvine-api.viralvine.svc:3002/health/live && break
  echo "Attempt $i, waiting..."
  sleep 10
done

# 5. Update ingress/load balancer to point to new API
kubectl get ingress -n viralvine -o yaml
```

---

### DR Scenario 3: Database Failure (Complete Data Loss)

**RTO:** 30-60 minutes  
**RPO:** Variable (depends on backup age)

**CRITICAL: This is catastrophic. Assume data loss.**

**Immediate Actions:**

```bash
# 1. STOP ALL writes to preserve any data
kubectl scale deployment/viralvine-api --replicas=0 -n viralvine
kubectl scale deployment/viralvine-web --replicas=0 -n viralvine

# 2. Preserve database if possible (snapshot)
kubectl exec -it statefulset/viralvine-db -n viralvine -- \
  pg_dump viralvine_db > /backup/emergency-backup-$(date +%s).dump

# 3. Assess damage
kubectl logs statefulset/viralvine-db -n viralvine | tail -100

# 4. Notify stakeholders immediately
# Message to #incidents: "Database failure, initiating disaster recovery"
```

**Recovery Procedure:**

```bash
# Phase 1: Prepare new database
# 1a. Delete corrupt database (if necessary)
kubectl delete statefulset/viralvine-db -n viralvine

# 1b. Recreate database from backup
# Option A: Most recent backup (preferred)
kubectl create -f k8s/manifests/viralvine-database.yaml -n viralvine
kubectl wait --for=condition=Ready pod/viralvine-db-0 -n viralvine --timeout=300s

# Option B: Manual restore from backup file
kubectl cp backup-2026-03-18.dump viralvine/viralvine-db-0:/tmp/
kubectl exec -it statefulset/viralvine-db -n viralvine -- \
  pg_restore -d viralvine_db /tmp/backup-2026-03-18.dump

# Phase 2: Verify database integrity
kubectl exec -it statefulset/viralvine-db -n viralvine -- psql -U viralvine_user -d viralvine_db -c \
  "SELECT table_name FROM information_schema.tables WHERE table_schema='public';"
# Should see: reports, users, facebook_posts, etc.

# 3. Check data consistency
kubectl exec -it statefulset/viralvine-db -n viralvine -- psql -U viralvine_user -d viralvine_db -c \
  "SELECT count(*) as total_reports FROM reports; 
   SELECT count(*) as total_users FROM users; 
   SELECT max(created_at) as latest_report FROM reports;"

# Phase 3: Resume services
kubectl scale deployment/viralvine-api --replicas=3 -n viralvine
kubectl scale deployment/viralvine-web --replicas=2 -n viralvine

# Phase 4: Monitor recovery
kubectl logs -f deployment/viralvine-api -n viralvine

# Phase 5: Prepare post-incident review
# Document what went wrong, how long it took, what we learned
```

---

### DR Scenario 4: Kubernetes Cluster Failure

**RTO:** 2-4 hours  
**RPO:** Data preserved on persistent volumes

**Procedure:**

This is complex and depends on your cloud provider. Outline:

```bash
# 1. Identify infrastructure issue
# - Control plane down: Worker nodes still have data
# - All nodes down: Requires infrastructure recovery
# - Network partition: Could be temporary

# 2. Assess what's recoverable
# List all persistent volumes
kubectl get pv

# Check which PVs are still accessible
# Store detailed information before losing cluster access

# 3. if recoverable, stand up new cluster:
# a. Create new Kubernetes cluster (same size, settings)
# b. Restore persistent volumes to new cluster
# c. Deploy viralvine helm chart to new cluster
# d. Point DNS/routing to new cluster

# 4. If PVs not recoverable, restore from off-cluster backup:
# a. Assume daily database backups stored in S3/external storage
# b. Provision database in new cluster
# c. Restore from latest backup
# d. Redeploy applications

# 5. DNS migration
# Update DNS records to point to new cluster
# Monitor traffic switch-over
```

**Key Assumption:** 
- Database backups are stored externally (S3, GCS, etc.)
- Backups are tested periodically
- Recovery procedures are documented

---

## Scaling Procedures

### Manual Scale-Up API Replicas

**When:** Traffic spike beyond HPA capability or HPA tuning needed

```bash
# 1. Current status
kubectl get hpa -n viralvine
kubectl get deployment viralvine-api -n viralvine

# 2. Scale up
kubectl scale deployment viralvine-api --replicas=8 -n viralvine

# 3. Monitor rollout
kubectl rollout status deployment/viralvine-api -n viralvine

# 4. Verify healthy
kubectl get pods -n viralvine -l app=viralvine-api | grep Running
```

### Manual Scale-Down

**When:** Off-peak hours, cost optimization

```bash
# 1. Check current replicas
kubectl get deployment viralvine-api -n viralvine

# 2. Business impact check
# - Verify no major events/traffic spikes expected
# - Confirm maintenance windows if any

# 3. Cordon one node at a time if scaling down infrastructure
kubectl cordon <node-name>
kubectl drain <node-name> --ignore-daemonsets --delete-emptydir-data

# 4. Scale down deployment
kubectl scale deployment viralvine-api --replicas=3 -n viralvine

# 5. Monitor for errors
kubectl logs -f deployment/viralvine-api -n viralvine
```

### Scale Database Storage

**When:** Storage approaching capacity

```bash
# 1. Check current usage
kubectl exec -it statefulset/viralvine-db -n viralvine -- \
  du -sh /var/lib/postgresql/data/

# 2. Check PVC capacity
kubectl get pvc -n viralvine

# 3. Edit PVC to increase size (if supported)
kubectl patch pvc viralvine-db-pvc -n viralvine \
  --type merge -p '{"spec":{"resources":{"requests":{"storage":"500Gi"}}}}'

# 4. Restart database pod to apply (may cause downtime)
kubectl delete pod/viralvine-db-0 -n viralvine
kubectl wait --for=condition=Ready pod/viralvine-db-0 -n viralvine --timeout=300s

# 5. Verify new size
kubectl get pvc -n viralvine
```

---

## Performance Optimization

### Database Query Optimization

**When:** Queries showing >100ms latency

```bash
# 1. Identify slow queries
kubectl exec -it statefulset/viralvine-db -n viralvine -- psql -U viralvine_user -d viralvine_db -c \
  "SELECT query, mean_time, stddev_time, calls 
   FROM pg_stat_statements 
   WHERE mean_time > 100 
   ORDER BY mean_time DESC LIMIT 10;"

# 2. Use EXPLAIN ANALYZE to understand query plan
kubectl exec -it statefulset/viralvine-db -n viralvine -- psql -U viralvine_user -d viralvine_db -c \
  "EXPLAIN ANALYZE SELECT * FROM reports WHERE division='Dhaka' LIMIT 100;"

# 3. If Seq Scan (full table scan), add index:
kubectl exec -it statefulset/viralvine-db -n viralvine -- psql -U viralvine_user -d viralvine_db -c \
  "CREATE INDEX idx_reports_division ON reports(division);"

# 4. Update query if possible:
# Bad: SELECT * FROM large_table WHERE unindexed_col = 'value'
# Good: SELECT specific_columns FROM large_table WHERE indexed_col = 'value'

# 5. Verify improvement
kubectl exec -it statefulset/viralvine-db -n viralvine -- psql -U viralvine_user -d viralvine_db -c \
  "EXPLAIN ANALYZE SELECT * FROM reports WHERE division='Dhaka' LIMIT 100;"
```

### Redis Optimization

**When:** Cache hit rate low or latency high

```bash
# 1. Check cache statistics
kubectl exec -it statefulset/viralvine-redis -n viralvine -- redis-cli INFO stats

# Look for:
# - keyspace_hits: Number of successful cache hits
# - keyspace_misses: Number of cache misses
# - EVicted_keys: Keys removed when memory full

# 2. Calculate hit ratio
# hitrate = hits/(hits+misses)
# Acceptable: >80%

# 3. If low hit rate, either:
# a. Increase maxmemory
# b. Adjust TTL of cached items
# c. Cache different data

# 4. Check key size distribution
kubectl exec -it statefulset/viralvine-redis -n viralvine -- redis-cli --bigkeys

# 5. Remove unused keys
kubectl exec -it statefulset/viralvine-redis -n viralvine -- redis-cli SCAN 0 MATCH "*" COUNT 100
```

---

## Backup & Recovery

### Manual Database Backup

```bash
# 1. Connect to database pod
kubectl exec -it statefulset/viralvine-db -n viralvine -- /bin/bash

# 2. Inside pod, run backup
pg_dump -U viralvine_user viralvine_db > /backup/manual-backup-$(date +%Y%m%d-%H%M%S).dump

# 3. Copy to local machine
kubectl cp viralvine/statefulset/viralvine-db:/backup/manual-backup-*.dump ./

# 4. Verify backup
ls -lah manual-backup-*.dump
```

### Restore from Backup

```bash
# 1. Copy backup to pod
kubectl cp ./backup-2026-03-18.dump viralvine/viralvine-db-0:/tmp/

# 2. Connect to database
kubectl exec -it statefulset/viralvine-db -n viralvine -- /bin/bash

# 3. Inside pod, restore
# Option A: Fresh database (recommended for DR)
dropdb -U viralvine_user viralvine_db
createdb -U viralvine_user viralvine_db
pg_restore -U viralvine_user -d viralvine_db /tmp/backup-2026-03-18.dump

# Option B: Merge into existing database (careful with conflicts)
pg_restore -U viralvine_user -d viralvine_db --no-owner /tmp/backup-2026-03-18.dump

# 4. Verify restore
psql -U viralvine_user -d viralvine_db -c "SELECT count(*) FROM reports;"
```

---

## Security Incidents

### Incident: Suspicious Activity / Potential Breach

**SEVERITY: P1 - CRITICAL**

**Immediate Actions (within 5 minutes):**

```bash
# 1. Isolate affected systems
kubectl cordon <affected-node>
kubectl drain <affected-node> --ignore-daemonsets --delete-emptydir-data --grace-period=0 --force

# 2. Preserve logs and evidence
kubectl logs statefulset/viralvine-db -n viralvine > /tmp/db-logs-evidence-$(date +%s).txt
kubectl logs deployment/viralvine-api -n viralvine > /tmp/api-logs-evidence-$(date +%s).txt

# 3. Enable audit logging
kubectl get audit logs from cluster control plane
# (This requires control plane access)

# 4. Notify security team
# Slack: @security-team CRITICAL: Potential security breach detected at $(date)
```

**Investigation (30-60 minutes):**

```bash
# 1. Check for unauthorized access
kubectl get pods -n viralvine -o wide
kubectl get services -n viralvine
kubectl get secrets -n viralvine

# 2. Review authentication logs
kubectl exec -it statefulset/viralvine-db -n viralvine -- \
  psql -U viralvine_user -d viralvine_db -c \
  "SELECT user_id, action, timestamp FROM audit_log 
   WHERE timestamp > now() - interval '1 hour' 
   ORDER BY timestamp DESC LIMIT 100;"

# 3. Check for data exfiltration
kubectl logs statefulset/viralvine-db -n viralvine | grep -i "copy\|export\|download"

# 4. Check network egress
kubectl top pods -n viralvine --containers | grep high-network

# 5. Rotate credentials immediately
kubectl delete secret viralvine-secrets -n viralvine
kubectl create secret generic viralvine-secrets \
  --from-literal=JWT_SECRET_KEY='<NEW-32-BYTE-KEY>' \
  --from-literal=DATABASE_URL='postgresql://<new-creds>@...' \
  -n viralvine

# 6. Redeploy with new credentials
helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine
```

---

## Post-Incident Review

**Timing:** Within 24 hours of resolution

**Template:**

```markdown
# Incident Summary
**Date:** YYYY-MM-DD
**Duration:** HH:MM
**Severity:** P1/P2/P3
**Services Impacted:** [list]
**Users Affected:** [estimate]

# Timeline
- HH:MM - Detection
- HH:MM - Initial investigation  
- HH:MM - Root cause identified
- HH:MM - Mitigation implemented
- HH:MM - Resolution verified
- HH:MM - Incident closed

# Root Cause
[Detailed explanation of what caused the issue]

# Impact
- Duration: X minutes
- Users affected: X%
- Data loss: Yes/No
- Financial impact: [if any]

# Immediate Actions Taken
1. [Action]
2. [Action]

# Prevention for Future
1. [Improve monitoring]
2. [Add test case]
3. [Update runbook]
4. [Upgrade component]

# Last Section: Lessons Learned
- What went well
- What could be improved
- Training needed for team
```

**Example PSI (Post-incident Steps):**

```bash
# Add monitoring alert
kubectl apply -f - <<EOF
apiVersion: monitoring.coreos.com/v1
kind: PrometheusRule
metadata:
  name: api-availability-alert
spec:
  groups:
  - name: api.rules
    rules:
    - alert: APIHighErrorRate
      expr: rate(api_errors_total[5m]) > 0.05
      for: 5m
      annotations:
        summary: "API error rate high"
EOF

# Add test case
# Add to tests/: test_api_failover.rs

# Update runbook
# Edit: k8s/OPERATIONAL_RUNBOOKS.md
```

---

## Reference: Common Commands

**Quick Diagnostics:**
```bash
# Check overall health
kubectl get all -n viralvine
kubectl get events -n viralvine

# Check specific service
kubectl get pod -l app=viralvine-api -n viralvine
kubectl logs <pod> -n viralvine
kubectl describe pod <pod> -n viralvine

# Get detailed metrics
kubectl top pods -n viralvine --containers
kubectl top nodes

# Exec into pod
kubectl exec -it <pod> -n viralvine -- /bin/bash
```

**Emergency Communication:**

| Urgency | Channel | Recipient |
|---------|---------|-----------|
| **P1** | Slack + Phone | @on-call, @team-lead, @ceo |
| **P2** | Slack | @team, #incidents |
| **P3** | Slack thread | #incidents |
| **P4** | Jira ticket | (async) |

---

**Last Updated:** March 18, 2026  
**Next Review:** June 18, 2026
