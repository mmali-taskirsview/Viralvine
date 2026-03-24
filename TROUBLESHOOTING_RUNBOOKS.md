# ViralVine Troubleshooting Runbooks

## Production Incident Response Guide

Complete troubleshooting procedures for common issues with diagnostic commands and solutions.

---

## Table of Contents

1. [Incident Classification](#incident-classification)
2. [General Triage Procedures](#general-triage-procedures)
3. [API Service Issues](#api-service-issues)
4. [Database Issues](#database-issues)
5. [Storage & Persistence Issues](#storage--persistence-issues)
6. [Networking & DNS Issues](#networking--dns-issues)
7. [SSL/TLS Certificate Issues](#ssltls-certificate-issues)
8. [Monitoring & Alerting Issues](#monitoring--alerting-issues)
9. [Performance & Resource Issues](#performance--resource-issues)
10. [Security & Access Issues](#security--access-issues)

---

## Incident Classification

### Severity Levels

| Level | Impact | Response Time | Example |
|-------|--------|----------------|---------|
| **P1 - Critical** | All users affected, no workaround | <5 min | API completely down, data loss |
| **P2 - High** | Most users affected | <15 min | API degraded, 50%+ error rate |
| **P3 - Medium** | Some users/features affected | <1 hour | One endpoint failing, slow performance |
| **P4 - Low** | Cosmetic or non-critical | <4 hours | Minor UI issue, internal metric wrong |

### Quick Triage Matrix

| Symptom | Level | Probable Cause | First Check |
|---------|-------|----------------|-------------|
| "Cannot connect to viralvine.app" | P1 | DNS/Ingress/TLS | `dig viralvine.app` |
| "Connection refused" on API | P1 | Pod not running/listening | `kubectl get pods` |
| "502 Bad Gateway" errors | P2 | Backend unhealthy | `kubectl logs deploy/viralvine-api` |
| "504 Gateway Timeout" errors | P2 | Performance/slow responses | `kubectl top pods` |
| "High error rate" in Prometheus | P2 | Application bug or DB issue | Check logs + DB queries |
| "Disk full" alert | P1 | PVC/Node disk exhausted | `kubectl get pvc` + `df -h` |
| "Out of memory" error | P1 | Pod limits exceeded | `kubectl describe pod <NAME>` |
| "Connection pool exhausted" | P2 | DB connection overload | Database connection logs |

---

## General Triage Procedures

### Immediate Action: First 2 Minutes

```bash
# 1. VERIFY YOU CAN ACCESS CLUSTER
kubectl cluster-info
# If fails: Check network connectivity, kubeconfig, cluster API availability

# 2. GET CURRENT SITUATION
kubectl get nodes
kubectl get pods -n viralvine --field-selector=status.phase!=Running

# 3. CHECK CRITICAL RESOURCES
kubectl get events -n viralvine --sort-by='.lastTimestamp' | tail -20

# 4. GET CPU/MEMORY USAGE
kubectl top nodes
kubectl top pods -n viralvine | sort -k 3 -rn | head -10

# 5. QUICK SERVICE HEALTH
kubectl exec -n viralvine deployment/viralvine-api -- curl -s http://localhost:3000/health || echo "API not responding"
```

### 5-Minute Triage Protocol

**Create incident ticket with this info:**

```bash
#!/bin/bash
# Quick triage report
NAMESPACE=viralvine
TIME=$(date '+%Y-%m-%d %H:%M:%S')

cat > incident-triage-$TIME.txt <<EOF
=== INCIDENT TRIAGE REPORT ===
Time: $TIME
Namespace: $NAMESPACE

## CLUSTER STATUS
$(kubectl get nodes)

## POD STATUS
$(kubectl get pods -n $NAMESPACE -o wide | head -20)

Unhealthy Pods:
$(kubectl get pods -n $NAMESPACE --field-selector=status.phase!=Running)

## RESOURCE USAGE
Top CPU:
$(kubectl top pods -n $NAMESPACE --sort-by=cpu | head -5)

Top Memory:
$(kubectl top pods -n $NAMESPACE --sort-by=memory | head -5)

## RECENT EVENTS (Last 30)
$(kubectl get events -n $NAMESPACE --sort-by='.lastTimestamp' | tail -30)

## SERVICE STATUS
$(kubectl get svc -n $NAMESPACE)

## PVC/STORAGE STATUS
$(kubectl get pvc -n $NAMESPACE)

## INGRESS STATUS
$(kubectl get ingress -n $NAMESPACE -o wide)

## API HEALTH (if responding)
$(kubectl exec -n $NAMESPACE -it deployment/viralvine-api -- curl -s http://localhost:3000/health 2>/dev/null || echo "NOT RESPONDING")
EOF

cat incident-triage-$TIME.txt
```

---

## API Service Issues

### Symptom: "Connection refused" / "Cannot connect to API"

**Severity**: P1  
**Expected Fix Time**: 5-10 minutes

#### Step 1: Verify API Pods Running

```bash
# Check if API pods exist and are running
kubectl get pods -n viralvine -l app=viralvine-api -o wide

# Expected output: 3 pods in Running status across 3 nodes
# If pods are missing or not running, continue to Step 2
```

#### Step 2: Get Pod Logs

```bash
# Get startup error (if any)
kubectl describe pod <POD-NAME> -n viralvine

# Check container logs
kubectl logs -n viralvine deployment/viralvine-api --previous 2>/dev/null | head -50
# If crashed, check --previous logs

# Current logs
kubectl logs -n viralvine deployment/viralvine-api -f --tail=100
```

**Common Error Messages**:

| Error | Cause | Fix |
|-------|-------|-----|
| `panic: failed to connect to database` | DB not ready | See Database Issues section |
| `error: address already in use` | Port conflict | Scale to 0, redeploy |
| `CrashLoopBackOff` | Startup error | Check logs for details |
| `ImagePullBackOff` | Container image not found | Check image name in values |
| `Pending` > 10 minutes | Insufficient resources | Scale down other deployments |

#### Step 3: Check Deployment Configuration

```bash
# Verify deployment spec is correct
kubectl get deployment viralvine-api -n viralvine -o yaml | grep -A 10 "image:"

# Check resource requests match available resources
kubectl describe deployment viralvine-api -n viralvine | grep -A 5 "Requests\|Limits"

# Verify liveness/readiness probes
kubectl describe deployment viralvine-api -n viralvine | grep -A 3 "Liveness\|Readiness"
```

#### Step 4: Manual Pod Restart

```bash
# If pod is stuck, restart it
kubectl delete pod <POD-NAME> -n viralvine

# Wait for new pod to start
kubectl wait --for=condition=ready pod -l app=viralvine-api -n viralvine --timeout=60s

# Verify
kubectl logs -n viralvine deployment/viralvine-api --tail=20
```

#### Step 5: Verify Network Connectivity

```bash
# Test from inside cluster
kubectl run -it --rm debug-pod --image=curlimages/curl --restart=Never -n viralvine \
  -- curl -v http://viralvine-api:3000/health

# Test via ingress
kubectl exec -n viralvine deployment/viralvine-api -- curl -v https://api.viralvine.app/health
```

#### Resolution

```bash
# Once API responding, verify all services
for i in {1..5}; do
  echo "Request $i:"
  kubectl exec -n viralvine deployment/viralvine-api -- curl -s http://localhost:3000/health | jq '.instance'
done
# Should see round-robin across different pod instances
```

---

### Symptom: "502 Bad Gateway" / "High Error Rate"

**Severity**: P2  
**Expected Fix Time**: 15-30 minutes

#### Diagnostic Flow

```bash
# 1. Check which endpoints are failing
kubectl logs -n viralvine deployment/viralvine-api -f --tail=100 | grep -i error

# 2. Check Prometheus for error rate
kubectl port-forward -n viralvine svc/prometheus 9090:9090 &
curl 'http://localhost:9090/api/v1/query?query=rate(http_errors_total[5m])'
kill %1

# 3. Check if specific service is down
kubectl get pods -n viralvine -o wide | grep -E "postgres|redis|prometheus"

# 4. Check database connection pool
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine -c "SELECT count(*) FROM pg_stat_activity;"
# If >> 200 connections, there's a leak

# 5. Check Redis connectivity
kubectl exec -n viralvine statefulset/viralvine-redis-0 \
  -- redis-cli CLIENT LIST | wc -l
```

#### Common 502 Causes

**Cause 1: Backend Pod Unhealthy**

```bash
# Check pod health status
kubectl describe pod <UNHEALTHY-POD> -n viralvine | grep -A 2 "Readiness\|Liveness"

# Restart if in Bad state
kubectl delete pod <POD-NAME> -n viralvine
```

**Cause 2: Database Connection Exhausted**

```bash
# Check connections
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -c "SELECT datname, count(*) FROM pg_stat_activity GROUP BY datname;"

# Check long-running queries
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine -c "SELECT pid, usename, duration, query FROM pg_stat_activity WHERE duration > interval '5 minutes' ORDER BY duration DESC;"

# Kill stuck queries if necessary (carefully!)
# kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
#   -- psql -U postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE duration > interval '30 minutes';"
```

**Cause 3: API Memory Leak**

```bash
# Check memory usage (should be stable)
kubectl top pods -n viralvine -l app=viralvine-api --sort-by=memory

# If growing, restart pod
kubectl rollout restart deployment/viralvine-api -n viralvine

# Monitor after restart
kubectl top pods -n viralvine -l app=viralvine-api --watch
```

---

### Symptom: "504 Gateway Timeout" Errors

**Severity**: P2  
**Expected Fix Time**: 20-40 minutes

#### Diagnosis

```bash
# 1. Check API response times
kubectl logs -n viralvine deployment/viralvine-api -f --tail=50 | grep duration

# 2. Check database query performance
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine << 'EOF'
SELECT query, calls, mean_time, max_time 
FROM pg_stat_statements 
ORDER BY mean_time DESC 
LIMIT 10;
EOF

# 3. Check if queries are blocked
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine << 'EOF'
SELECT pid, usename, state, wait_event, query 
FROM pg_stat_activity 
WHERE state != 'idle';
EOF

# 4. Check Redis performance
kubectl exec -n viralvine statefulset/viralvine-redis-0 \
  -- redis-cli SLOWLOG GET 10
```

#### Solutions

**Solution 1: Add Missing Database Indexes**

```bash
# Check for missing indexes
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine << 'EOF'
SELECT schemaname, tablename, indexname 
FROM pg_indexes 
ORDER BY tablename;
EOF

# Add index if missing
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine -c "CREATE INDEX CONCURRENTLY idx_reports_created_at ON reports(created_at);"
```

**Solution 2: Increase API Pod Resources**

```bash
# Increase replicas
kubectl scale deployment viralvine-api --replicas=5 -n viralvine

# Monitor load distribution
for i in {1..10}; do
  kubectl top pods -n viralvine -l app=viralvine-api
  sleep 5
done
```

**Solution 3: Cache Frequently Accessed Data**

```bash
# Check what's being queried
kubectl logs -n viralvine deployment/viralvine-api -f --tail=100 | grep "SELECT" | head -20

# Add cache headers to responses
# (Modify application code and redeploy)
```

---

## Database Issues

### Symptom: "Connection to database failed"

**Severity**: P1  
**Expected Fix Time**: 5-15 minutes

#### Step 1: Verify Database Pod Running

```bash
# Check PostgreSQL pod
kubectl get statefulset viralvine-postgres -n viralvine
kubectl get pods -n viralvine -l app=viralvine-postgres -o wide

# Expected: 1 resilient pod, status Running
```

#### Step 2: Check Database Logs

```bash
# Get startup errors
kubectl describe pod viralvine-postgres-0 -n viralvine

# Check initialization job
kubectl get jobs -n viralvine
kubectl logs -n viralvine job/viralvine-db-init 2>/dev/null | tail -50

# Check PostgreSQL logs
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- tail -50 /var/log/postgresql/postgresql.log 2>/dev/null || \
  kubectl logs -n viralvine statefulset/viralvine-postgres-0 -f --tail=50
```

#### Step 3: Database Connectivity Test

```bash
# Test from API pod
kubectl exec -n viralvine deployment/viralvine-api \
  -- env | grep DATABASE_URL

# Test connection
kubectl exec -n viralvine deployment/viralvine-api \
  -- pg_isready -h viralvine-postgres -p 5432 -U postgres

# Connect to database
kubectl exec -it -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -c "SELECT version();"
```

#### Step 4: Check PVC/Storage

```bash
# Check PVC status
kubectl get pvc -n viralvine | grep postgres

# If PVC stuck Pending:
# - Check storage class available: kubectl get storageclass
# - Check node resources: kubectl describe nodes

# Check disk space
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- df -h /var/lib/postgresql
```

#### Step 5: Connection Pool Exhaustion

```bash
# Check current connections
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -c "SELECT count(*) FROM pg_stat_activity;"

# If > 180 (max_connections-20):
# 1. Kill idle connections
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres << 'EOF'
SELECT pg_terminate_backend(pid) 
FROM pg_stat_activity 
WHERE state = 'idle' AND query_start < now() - interval '30 minutes';
EOF

# 2. Restart API pods to reset connections
kubectl rollout restart deployment/viralvine-api -n viralvine
```

---

### Symptom: "Replication lag" / "Streaming replication failing"

**Severity**: P3  
**Expected Fix Time**: 10-20 minutes

#### Diagnosis

```bash
# Check if replication is running
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -c "SELECT client_addr, state, sync_state, replay_lsn FROM pg_stat_replication;"

# Check replication lag
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -c "SELECT EXTRACT(EPOCH FROM (now() - pg_last_xact_replay_timestamp())) AS replication_lag_seconds;"

# If lag > 5 minutes, there's an issue
```

#### Solution: Resync Replica

```bash
# 1. Stop replica temporarily
kubectl scale statefulset viralvine-postgres --replicas=1 -n viralvine

# 2. Wait for primary to recycle WAL
sleep 30

# 3. Restart replica (will re-sync)
kubectl scale statefulset viralvine-postgres --replicas=2 -n viralvine

# 4. Monitor sync progress
for i in {1..30}; do
  kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
    -- psql -U postgres -c "SELECT EXTRACT(EPOCH FROM (now() - pg_last_xact_replay_timestamp())) AS lag_seconds;"
  sleep 5
done
# Lag should decrease to < 1 second
```

---

## Storage & Persistence Issues

### Symptom: "PVC stuck in Pending" / "Cannot bind volume"

**Severity**: P1  
**Expected Fix Time**: 10-20 minutes

#### Diagnosis

```bash
# Check which PVCs are stuck
kubectl get pvc -n viralvine
# Look for status != Bound

# Get details on stuck PVC
kubectl describe pvc <PVC-NAME> -n viralvine

# Check events for error messages
kubectl get events -n viralvine --field-selector involvedObject.name=<PVC-NAME>
```

#### Common Causes & Fixes

**Cause 1: No Storage Class Available**

```bash
# Check storage classes
kubectl get storageclass

# Create default storage class (example for EBS)
kubectl apply -f - <<EOF
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: default-storage
provisioner: ebs.csi.aws.com
parameters:
  type: gp3
  iops: "3000"
  throughput: "125"
EOF
```

**Cause 2: Insufficient Resources**

```bash
# Check node resources
kubectl describe nodes | grep -A 5 "Allocated resources"

# If insufficient, add more nodes to cluster
# (cloud-specific: AWS/GCP/Azure console)

# Or scale down other workloads
kubectl get all -A | grep -E "Deployment|StatefulSet" | head -20
```

**Cause 3: PVC Already Exists (from previous deployment)**

```bash
# Check for orphaned PVCs
kubectl get pvc -A

# Delete if safe to remove (after backup!)
kubectl delete pvc <OLD-PVC> -n viralvine

# Restart pod to trigger new PVC
kubectl delete pod <POD-NAME> -n viralvine
```

---

### Symptom: "Disk full" / "No space left on device"

**Severity**: P1  
**Expected Fix Time**: 5-30 minutes

#### Immediate Action

```bash
# Check which PVC is full
kubectl get pvc -n viralvine --sort-by=.spec.resources.requests.storage

# Check disk usage inside pod
kubectl exec -n viralvine statefulset/viralvine-postgres-0 -- df -h /var/lib/postgresql
```

#### Determine Root Cause

```bash
# 1. Database size
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine -c "SELECT pg_size_pretty(pg_database_size('viralvine'));"

# 2. Table sizes
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine << 'EOF'
SELECT schemaname, tablename, pg_size_pretty(pg_total_relation_size(schemaname||'.'||tablename)) 
FROM pg_tables 
ORDER BY pg_total_relation_size(schemaname||'.'||tablename) DESC 
LIMIT 10;
EOF

# 3. Backup files hogging space
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- du -sh /var/lib/postgresql/backup/*
```

#### Resolution

**Option 1: Clean Old Backups**

```bash
# Remove backups older than 30 days
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- find /var/lib/postgresql/backup -name "*.dump" -mtime +30 -delete
```

**Option 2: Delete Old Data**

```bash
# Delete old reports (>1 year)
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine << 'EOF'
DELETE FROM reports WHERE created_at < now() - interval '1 year';
VACUUM ANALYZE;
EOF
```

**Option 3: Expand PVC Size**

```bash
# Patch PVC to larger size
kubectl patch pvc viralvine-postgres-pvc -n viralvine \
  --type merge \
  -p '{"spec":{"resources":{"requests":{"storage":"300Gi"}}}}'

# Node may need to expand filesystem (cloud-specific steps)
```

---

## Networking & DNS Issues

### Symptom: "Cannot resolve viralvine.app" / DNS issues

**Severity**: P1 (external connectivity) / P2 (internal)  
**Expected Fix Time**: 5-15 minutes

#### Step 1: Verify DNS Configuration

```bash
# Check if DNS resolves externally
nslookup viralvine.app
dig viralvine.app

# Check authoritative nameservers
dig NS viralvine.app
```

#### Step 2: Check Ingress Configuration

```bash
# Get ingress status and IP
kubectl get ingress -n viralvine api-ingress -o wide

INGRESS_IP=$(kubectl get ingress -n viralvine api-ingress -o jsonpath='{.status.loadBalancer.ingress[0].ip}')
echo "Ingress IP: $INGRESS_IP"

# Verify DNS points to this IP
nslookup viralvine.app
# Should resolve to $INGRESS_IP
```

#### Step 3: Test Ingress Directly

```bash
# Test using IP directly (bypassing DNS)
curl -H "Host: api.viralvine.app" http://$INGRESS_IP/health

# If this works but DNS doesn't, DNS is misconfigured
# If this fails, ingress isn't routing correctly
```

#### Step 4: Check Network Policy

```bash
# Verify network policy isn't blocking ingress
kubectl get networkpolicies -n viralvine

# Check if ingress-nginx namespace has appropriate policies
kubectl get networkpolicies -n ingress-nginx

# Test from pod to API
kubectl run -it --rm debug-pod --image=curlimages/curl --restart=Never -n viralvine \
  -- curl http://viralvine-api:3000/health
```

---

### Symptom: "Connection refused" / "Network unreachable"

**Severity**: P2  
**Expected Fix Time**: 10-20 minutes

#### Internal Connectivity Test

```bash
# Test from one pod to another
kubectl run -it --rm debug-pod \
  --image=curlimages/curl \
  --restart=Never \
  -n viralvine \
  -- curl -v http://viralvine-api:3000/health

# Test with DNS name
kubectl exec -n viralvine deployment/viralvine-api \
  -- nslookup viralvine-postgres.viralvine.svc.cluster.local

# Check CoreDNS
kubectl get pods -n kube-system | grep coredns
kubectl logs -n kube-system -l k8s-app=kube-dns --tail=50 2>/dev/null || \
kubectl logs -n kube-system -l k8s-app=coredns --tail=50
```

#### Check Network Policies

```bash
# List all network policies
kubectl get networkpolicies -n viralvine

# Verify ALP to DB is allowed
kubectl describe networkpolicy api-allow-db -n viralvine

# Test by simulating pods
kubectl run -it --rm test-api \
  --image=curlimages/curl \
  --labels="app=viralvine-api" \
  --restart=Never \
  -n viralvine \
  -- curl -v http://viralvine-postgres:5432
```

---

## SSL/TLS Certificate Issues

### Symptom: "SSL_ERROR_RX_RECORD_TOO_LONG" / Certificate errors

**Severity**: P1  
**Expected Fix Time**: 5-15 minutes

#### Step 1: Check Certificate Status

```bash
# Get all certificates
kubectl get certificates -n viralvine -o wide

# Check specific certificate
kubectl describe certificate viralvine-tls -n viralvine

# Check if ready
kubectl get certificate viralvine-tls -n viralvine -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}'
# Should output: True
```

#### Step 2: Check cert-manager

```bash
# Verify cert-manager running
kubectl get pods -n cert-manager

# Check cert-manager logs
kubectl logs -n cert-manager -l app=cert-manager --tail=50

# Check certificate request
kubectl get certificaterequest -n viralvine
kubectl describe certificaterequest <REQUEST-NAME> -n viralvine
```

#### Step 3: Manual Certificate Renewal

```bash
# Force renewal by deleting secret
kubectl delete secret viralvine-tls-secret -n viralvine

# cert-manager will auto-recreate certificate
kubectl get certificate viralvine-tls -n viralvine -w

# Wait for Ready=True (may take 1-2 minutes)
```

#### Step 4: Check TLS in Ingest

```bash
# Test HTTPS endpoint
curl -v https://api.viralvine.app/health

# Check certificate validity
openssl s_client -connect api.viralvine.app:443 -servername api.viralvine.app 2>/dev/null | openssl x509 -noout -dates

# View certificate details
kubectl get secret viralvine-tls-secret -n viralvine -o jsonpath='{.data.tls\.crt}' | base64 -d | openssl x509 -noout -text
```

---

## Monitoring & Alerting Issues

### Symptom: "No metrics in Prometheus" / Prometheus not scraping

**Severity**: P3  
**Expected Fix Time**: 10-20 minutes

#### Diagnosis

```bash
# Check Prometheus pod
kubectl get pods -n viralvine -l app=prometheus

# Check targets in Prometheus UI
kubectl port-forward -n viralvine svc/prometheus 9090:9090 &
# Visit http://localhost:9090/targets
# Look for RED (Error) targets
kill %1

# Check ServiceMonitor resources
kubectl get servicemonitor -n viralvine
kubectl describe servicemonitor viralvine-metrics -n viralvine
```

#### Solution: Fix Scrape Configuration

```bash
# Check Prometheus configuration
kubectl get configmap -n viralvine prometheus-config -o yaml | grep -A 20 "scrape_configs"

# Verify targets are discoverable
kubectl get endpoints -n viralvine

# Restart Prometheus to reload
kubectl rollout restart statefulset/prometheus -n viralvine

# Check if targets appear
kubectl port-forward -n viralvine svc/prometheus 9090:9090 &
sleep 5
curl http://localhost:9090/api/v1/targets | jq '.data.activeTargets | length'
kill %1
```

---

### Symptom: "Alerts not firing" / "Silent alert"

**Severity**: P2  
**Expected Fix Time**: 10-20 minutes

#### Check Alert Configuration

```bash
# List alert rules
kubectl get prometheusrules -n viralvine
kubectl describe prometheusrule viralvine-alerts -n viralvine

# Check if alert is evaluating
kubectl port-forward -n viralvine svc/prometheus 9090:9090 &
curl 'http://localhost:9090/api/v1/rules' | jq '.data.groups[].rules[] | select(.name == "AlertName")'
kill %1
```

#### Test Alert Manually

```bash
# Trigger condition and verify alert fires
# Example: Manually increase CPU to trigger CPU alert

# 1. Stress test pod
kubectl run -it --rm stress --image=progrium/stress --restart=Never -n viralvine \
  -- stress --cpu 4 --timeout 300s &

# 2. Wait 2 minutes for metrics
sleep 120

# 3. Check Prometheus alerts
kubectl port-forward -n viralvine svc/prometheus 9090:9090 &
curl 'http://localhost:9090/api/v1/alerts?state=firing' | jq '.data.alerts'
kill %1

# 4. Kill stress test
kill %1
```

#### Check Alertmanager

```bash
# Verify Alertmanager running
kubectl get pods -n viralvine -l app=alertmanager

# Check configuration
kubectl get configmap -n viralvine alertmanager-config -o yaml | grep -A 20 "receivers:"

# View Alertmanager UI
kubectl port-forward -n viralvine svc/alertmanager 9093:9093 &
# Visit http://localhost:9093
kill %1
```

---

## Performance & Resource Issues

### Symptom: "High CPU usage" / CPU throttling

**Severity**: P2 (if affecting services)  
**Expected Fix Time**: 15-30 minutes

#### Identify CPU-Heavy Pod

```bash
# Find top CPU consumers
kubectl top pods -n viralvine --sort-by=cpu

# Get detailed metrics
kubectl top pod <POD-NAME> -n viralvine --containers

# Check CPU requests/limits
kubectl get pod <POD-NAME> -n viralvine -o yaml | grep -A 5 "resources:"
```

#### Solution: Optimize or Scale

**Option 1: Scale Horizontally**

```bash
# Increase replicas
kubectl scale deployment viralvine-api --replicas=5 -n viralvine

# Monitor load distribution
kubectl top pods -n viralvine -l app=viralvine-api --watch
```

**Option 2: Optimize Code**

```bash
# Profile the application
kubectl logs -n viralvine deployment/viralvine-api -f | grep -i "cpu\|profile"

# Check database query execution time
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine -c "SELECT query, calls, mean_time FROM pg_stat_statements ORDER BY mean_time DESC LIMIT 10;"

# View slow query log
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine -c "SELECT query, slow FROM pg_stat_statements WHERE slow = TRUE LIMIT 10;"
```

---

### Symptom: "Out of memory" (OOMKilled) / Memory leaks

**Severity**: P1  
**Expected Fix Time**: 10-20 minutes

#### Identify Memory Issue

```bash
# Find memory-heavy pods
kubectl top pods -n viralvine --sort-by=memory | head -5

# Check memory requests/limits
kubectl get pod <POD-NAME> -n viralvine -o yaml | grep -A 5 "resources:"

# Get last events before OOM
kubectl describe pod <CRASHED-POD> -n viralvine | grep -A 5 "OOMKilled\|LastState"
```

#### Increase Limits

```bash
# Patch deployment to increase memory limit
kubectl patch deployment viralvine-api -n viralvine --type merge \
  -p '{"spec":{"template":{"spec":{"containers":[{"name":"api","resources":{"limits":{"memory":"2Gi"}}}]}}}}'

# Or edit values and upgrade Helm release
helm upgrade viralvine ./k8s/helm -n viralvine \
  --set api.resources.limits.memory=2Gi
```

#### Investigate Memory Leak

```bash
# Profile memory allocations
kubectl port-forward -n viralvine <POD-NAME> 6060:6060 &
go tool pprof http://localhost:6060/debug/pprof/heap
# (Only if application exposes Go pprof)

# Check application logs for memory allocations
kubectl logs -n viralvine deployment/viralvine-api -f | grep -i "memory\|alloc\|gc"

# Restart pod to reset memory
kubectl delete pod <POD-NAME> -n viralvine
```

---

## Security & Access Issues

### Symptom: "Forbidden" / "RBAC access denied" / "Permission denied"

**Severity**: P2-P3  
**Expected Fix Time**: 10-15 minutes

#### Verify RBAC Configuration

```bash
# Check if user/SA has permissions
kubectl auth can-i get pods --as=<USERNAME> -n viralvine

# Check role/rolebinding
kubectl get role -n viralvine
kubectl get rolebinding -n viralvine

# View role permissions
kubectl describe role <ROLE-NAME> -n viralvine
```

#### Grant Required Permissions

```bash
# Create new role with required permissions
kubectl create role pod-reader --verb=get,list --resource=pods -n viralvine

# Bind role to user/service account
kubectl create rolebinding read-pods --clusterrole=pod-reader --user=<USER> -n viralvine

# Verify
kubectl auth can-i get pods --as=<USER> -n viralvine
# Should output: yes
```

---

### Symptom: "Image pull failed" / "Private registry authentication"

**Severity**: P1  
**Expected Fix Time**: 5-10 minutes

#### Check Image Pull Status

```bash
# Get pod status
kubectl describe pod <POD-NAME> -n viralvine | grep -A 10 "ImagePull"

# Check if image exists
kubectl get events -n viralvine | grep ImagePull
```

#### Create Image Pull Secret

```bash
# Create secret for private registry
kubectl create secret docker-registry regcred \
  --docker-server=registry.example.com \
  --docker-username=<USERNAME> \
  --docker-password=<PASSWORD> \
  -n viralvine

# Use in pod spec
kubectl patch deployment viralvine-api -n viralvine --type merge \
  -p '{"spec":{"template":{"spec":{"imagePullSecrets":[{"name":"regcred"}]}}}}'
```

---

## Quick Reference: Command Cheat Sheet

```bash
# Get cluster overview
kubectl cluster-info
kubectl get nodes -o wide

# Get namespace overview
kubectl get all -n viralvine

# Get pod logs
kubectl logs pod/<POD-NAME> -n viralvine
kubectl logs -n viralvine deployment/<DEPLOYMENT> -f --tail=100

# Execute in pod
kubectl exec -it pod/<POD-NAME> -n viralvine -- bash
kubectl exec -it -n viralvine statefulset/viralvine-postgres-0 -- psql -U postgres

# Port forward for debugging
kubectl port-forward -n viralvine svc/<SERVICE> 8080:8080 &

# Watch resources
kubectl get pods -n viralvine -w

# Check events
kubectl get events -n viralvine --sort-by='.lastTimestamp'

# Scale deployment
kubectl scale deployment <DEPLOYMENT> --replicas=5 -n viralvine

# Restart pod
kubectl delete pod <POD-NAME> -n viralvine
kubectl rollout restart deployment/<DEPLOYMENT> -n viralvine

# Get resource usage
kubectl top nodes
kubectl top pods -n viralvine

# SSH-like access to node (node debugging)
kubectl debug node/<NODE-NAME> -it --image=ubuntu
```

---

**Last Updated**: 2026-03-18  
**Maintainer**: ViralVine Platform Team  
**Version**: 1.0.0
