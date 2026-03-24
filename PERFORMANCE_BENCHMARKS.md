# ViralVine Performance Benchmarking Guide

Comprehensive performance testing, benchmarking, and optimization procedures for ViralVine infrastructure.

---

## Table of Contents

1. [Benchmarking Objectives](#benchmarking-objectives)
2. [Infrastructure Baselines](#infrastructure-baselines)
3. [API Performance Testing](#api-performance-testing)
4. [Database Performance Testing](#database-performance-testing)
5. [Cache Performance Testing](#cache-performance-testing)
6. [Resource Utilization Analysis](#resource-utilization-analysis)
7. [Load Testing Scenarios](#load-testing-scenarios)
8. [Optimization Guidelines](#optimization-guidelines)

---

## Benchmarking Objectives

### Service Level Objectives (SLOs)

| Metric | Target | Threshold | Description |
|--------|--------|-----------|-------------|
| **API Response Time** | p95 < 500ms | p99 < 2000ms | 95% of requests under 500ms |
| **Error Rate** | < 0.1% | < 5% | Fewer than 1 error per 1000 requests |
| **Availability** | 99.95% | 99.9% | 52m18s downtime/month max |
| **Database Query** | p95 < 100ms | p99 < 500ms | Standard queries under 100ms (p95) |
| **Cache Hit Rate** | > 90% | > 70% | Most data served from cache |
| **CPU Utilization** | < 70% | < 85% | Room for spikes |
| **Memory Usage** | < 80% | < 90% | Avoid OOM kills |

### Success Criteria

- ✅ Sustain 1000 requests/sec for 5 minutes
- ✅ Scale from 1 to 10 replicas smoothly
- ✅ Database query average < 100ms
- ✅ Cache hit rate > 85%
- ✅ Zero resource exhaustion errors
- ✅ Graceful degradation under 2x load

---

## Infrastructure Baselines

### Cluster Resources

```bash
# Get baseline cluster specifications
kubectl top nodes

# Example output (production)
NAME       CPU(cores)   CPU%   MEMORY(Mi)   MEMORY%
node-1     1500m        60%    4096Mi       65%
node-2     1400m        56%    3968Mi       63%
node-3     1600m        64%    4224Mi       67%

# Average:
# CPU: ~60%
# Memory: ~65%
# Available capacity: ~40% CPU, ~35% memory
```

### Pod Resource Allocations (Production)

| Component | CPU Request | CPU Limit | Memory Request | Memory Limit |
|-----------|-------------|-----------|----------------|--------------|
| API Pod | 500m | 1000m | 512Mi | 1024Mi |
| Frontend Pod | 250m | 500m | 256Mi | 512Mi |
| PostgreSQL | 500m | 2000m | 1Gi | 4Gi |
| Redis | 250m | 1000m | 512Mi | 2Gi |
| Prometheus | 500m | 1000m | 1Gi | 2Gi |
| **Total** | **3.5 CPU** | **7 CPU** | **4.5Gi** | **9Gi** |

---

## API Performance Testing

### Setup: Load Testing Tools

```bash
# Option 1: Using k6 (recommended)
go install github.com/grafana/k6@latest

# Option 2: Using Apache Bench
apt-get install apache2-utils

# Option 3: Using vegeta
go install github.com/tsenart/vegeta@latest

# Option 4: Using Hey
go install github.com/rakyll/hey@latest
```

### Test 1: Baseline Response Time

**Objective**: Measure API response time with minimal load

```bash
# Using k6 script
cat > baseline.js <<'EOF'
import http from 'k6/http';
import { check, sleep } from 'k6';

export let options = {
  vus: 10,           // 10 concurrent users
  duration: '60s',   // 60 second test
};

export default function() {
  let res = http.get('https://api.viralvine.app/health');
  
  check(res, {
    'status is 200': (r) => r.status === 200,
    'response time < 100ms': (r) => r.timings.duration < 100,
  });
  
  sleep(1);
}
EOF

# Run from local machine (pointing to staging/prod)
k6 run baseline.js

# Expected output:
# http_reqs..................: 600 (10 req/s)
# http_req_duration.........: avg=45ms  p(95)=82ms  p(99)=150ms
# error rate: 0%
```

**Success Criteria**: p95 < 500ms ✅

### Test 2: High Concurrency Load Test

**Objective**: Test API under concurrent user load

```bash
# Using hey tool
cat > concurrent_load.sh <<'EOF'
#!/bin/bash
# Test with increasing concurrency

hey -n 10000 -c 10 -q 100 https://api.viralvine.app/api/reports
hey -n 10000 -c 50 -q 500 https://api.viralvine.app/api/reports
hey -n 10000 -c 100 -q 1000 https://api.viralvine.app/api/reports

# Parameters:
# -n: total requests
# -c: concurrent connections
# -q: requests per second (rate limit)
EOF

chmod +x concurrent_load.sh
./concurrent_load.sh

# Expected output:
# Average request time < 500ms
# Success rate: > 99.9%
# Error rate: < 0.1%
```

### Test 3: Sustained Load Test

**Objective**: Test system stability over time

```bash
# Using k6 - sustained load for 30 minutes
cat > sustained.js <<'EOF'
import http from 'k6/http';
import { check } from 'k6';

export let options = {
  vus: 100,                    // 100 concurrent users
  duration: '30m',             // 30 minute test
  thresholds: {
    http_req_duration: ['p(95)<500', 'p(99)<2000'], // Response time
    http_req_failed: ['rate<0.1'],   // Error rate
  },
};

export default function() {
  // Simulate real user behavior
  let endpoints = [
    '/health',
    '/api/reports',
    '/api/analytics',
    '/api/users',
  ];
  
  for (let endpoint of endpoints) {
    let res = http.get(`https://api.viralvine.app${endpoint}`);
    check(res, {
      'status is 200': (r) => r.status === 200,
    });
  }
}
EOF

k6 run sustained.js

# This will show:
# - Average memory growth (should be flat)
# - CPU spikes (should not exceed 85%)
# - Response time trends (should remain stable)
# - Error rate (should stay < 0.1%)
```

### Test 4: Spike/Ramp Test

**Objective**: Test system behavior during traffic spikes

```bash
# Using vegeta
cat > spike.txt <<EOF
GET https://api.viralvine.app/api/reports
GET https://api.viralvine.app/api/analytics
GET https://api.viralvine.app/api/users
EOF

# Ramp from 10 to 1000 req/s
echo "GET https://api.viralvine.app/api/reports" | \
  vegeta attack -duration=10s -rate=10 | vegeta report

echo "GET https://api.viralvine.app/api/reports" | \
  vegeta attack -duration=10s -rate=100 | vegeta report

echo "GET https://api.viralvine.app/api/reports" | \
  vegeta attack -duration=10s -rate=500 | vegeta report

echo "GET https://api.viralvine.app/api/reports" | \
  vegeta attack -duration=10s -rate=1000 | vegeta report

# Compare performance at each level
```

---

## Database Performance Testing

### Test 1: Query Performance Baseline

```bash
# Connect to PostgreSQL and measure query time
cat > db_baseline.sql <<EOF
-- Prepare benchmark queries
PREPARE prep_users AS SELECT * FROM users LIMIT 1000;
PREPARE prep_posts AS SELECT * FROM posts WHERE created_at > NOW() - INTERVAL '7 days' LIMIT 10000;
PREPARE prep_analytics AS SELECT * FROM analytics WHERE user_id = $1 LIMIT 5000;

-- Measure single query time
EXPLAIN ANALYZE SELECT * FROM users LIMIT 1000;
EXPLAIN ANALYZE SELECT * FROM posts WHERE created_at > NOW() - INTERVAL '7 days' LIMIT 10000;
EXPLAIN ANALYZE SELECT COUNT(*) FROM posts WHERE status = 'approved';
EOF

kubectl exec -it statefulset/postgres -n viralvine -- \
  psql -U postgres -d viralvine -f /dev/stdin < db_baseline.sql

# Look for: "Execution time" < 100ms (p95)
```

### Test 2: Concurrent Database Connections

```bash
# Test database with multiple concurrent connections
cat > db_concurrent.sh <<'EOF'
#!/bin/bash

# PostgreSQL max_connections default: 100

# Simulate 50 concurrent connections
for i in {1..50}; do
  (
    psql -h postgres -U postgres -d viralvine \
      -c "SELECT pg_sleep(10); SELECT COUNT(*) FROM users;" &
  )
done

# Monitor connections
kubectl exec statefulset/postgres -n viralvine -- \
  psql -U postgres -c "SELECT count(*) FROM pg_stat_activity;"

# Expected: 50+ active connections (should not max out)

wait
EOF

chmod +x db_concurrent.sh
./db_concurrent.sh
```

### Test 3: Database Replication Lag

```bash
# Monitor streaming replication lag (if standby exists)
kubectl exec statefulset/postgres -n viralvine -- \
  psql -U postgres -c "SELECT slot_name, restart_lsn, confirmed_flush_lsn FROM pg_replication_slots;"

# For standby database:
kubectl exec statefulset/postgres-standby -n viralvine -- \
  psql -U postgres -c "SELECT now() - pg_last_xact_replay_timestamp() AS replication_lag;"

# Expected: < 1 second replication lag (real-time)
```

### Test 4: Backup Performance

```bash
# Measure backup creation time and size
START_TIME=$(date +%s)

kubectl exec statefulset/postgres -n viralvine -- \
  pg_dump -U postgres viralvine --format=custom > /tmp/viralvine.dump

END_TIME=$(date +%s)
DURATION=$((END_TIME - START_TIME))
SIZE=$(du -h /tmp/viralvine.dump | cut -f1)

echo "Backup completed in ${DURATION}s, size: ${SIZE}"

# Expected: < 5 minutes backup time for 200GB database
# Typical: ~1-2 minutes for 100GB with compression
```

---

## Cache Performance Testing

### Test 1: Cache Hit Rate

```bash
# Monitor Redis hit/miss ratio
cat > cache_monitoring.sh <<'EOF'
#!/bin/bash

# Get Redis stats
kubectl exec -it statefulset/redis -n viralvine -- \
  redis-cli INFO stats

# Output includes:
# total_commands_processed
# keyspace_hits
# keyspace_misses
# hit_rate = keyspace_hits / (keyspace_hits + keyspace_misses)

# Calculate hit rate
STATS=$(kubectl exec statefulset/redis -n viralvine -- redis-cli INFO stats | grep keyspace)
HITS=$(echo $STATS | grep -oP '(?<=hits=)\d+' | head -1)
MISSES=$(echo $STATS | grep -oP '(?<=misses=)\d+' | head -1)
HIT_RATE=$((HITS * 100 / (HITS + MISSES)))

echo "Cache Hit Rate: ${HIT_RATE}%"

# Expected: > 90% hit rate for optimal performance
EOF

chmod +x cache_monitoring.sh
./cache_monitoring.sh
```

### Test 2: Cache Memory Usage

```bash
# Monitor Redis memory consumption
kubectl exec statefulset/redis -n viralvine -- \
  redis-cli INFO memory

# Output:
# used_memory: 536870912 (512MB used)
# maxmemory: 1073741824 (1GB limit)
# used_memory_percent: 50%

# Monitor over time to detect memory leaks
for i in {1..60}; do
  echo "$(date): $(kubectl exec statefulset/redis -n viralvine -- redis-cli INFO memory | grep used_memory_human)"
  sleep 60
done
```

### Test 3: Redis Performance

```bash
# Load test Redis with benchmark tool
kubectl exec statefulset/redis -n viralvine -- \
  redis-benchmark -n 100000 -c 100 -t get,set,incr -q

# Parameters:
# -n: total requests (100,000)
# -c: concurrent clients (100)
# -t: command types (GET, SET, INCR)
# -q: quiet mode

# Expected output (per command):
# SET: > 50,000 requests/sec
# GET: > 100,000 requests/sec
# INCR: > 50,000 requests/sec
```

---

## Resource Utilization Analysis

### Metrics Collection & Analysis

```bash
# 1. CPU Usage
kubectl top pods -n viralvine --containers

# Output:
# POD              CPU(cores)   MEMORY(Mi)
# api-1            450m         620Mi
# api-2            480m         640Mi
# api-3            470m         630Mi
# postgres         800m         2840Mi
# redis            120m         520Mi

# 2. Memory Trending
kubectl top pods -n viralvine -w

# 3. Disk Usage
kubectl exec statefulset/postgres -n viralvine -- df -h /var/lib/postgresql/data

# Output:
# Filesystem      Size  Used Avail Use%
# /dev/xxx        200G  125G  75G  62%

# 4. Network I/O
kubectl get pod -n viralvine -o jsonpath='{range .items[*]}{.metadata.name}{"\t"}{.status.containerStatuses[0].restartCount}{"\n"}{end}'
```

### Automated Metrics Dashboard

```bash
# Port forward Prometheus and create custom queries
kubectl port-forward -n viralvine svc/prometheus 9090:9090 &

# Query: Average response time (from metrics)
# Prometheus query: rate(http_requests_total[5m])

# Query: CPU utilization
# Prometheus query: container_cpu_usage_seconds_total

# Query: Memory utilization
# Prometheus query: container_memory_usage_bytes
```

---

## Load Testing Scenarios

### Scenario 1: Normal Hour Traffic

```bash
# 100-150 requests/sec sustained for 1 hour
k6 run --vus 50 --duration 3600s normal_traffic.js

# Expectations:
# - p95 response time: < 500ms
# - Error rate: < 0.1%
# - CPU: 40-60%
# - Memory: 50-70%
```

### Scenario 2: Peak Time (Lunch Hour)

```bash
# 500-800 requests/sec for 30 minutes
k6 run --vus 250 --duration 1800s peak_traffic.js

# Expectations:
# - p95 response time: 400-700ms
# - Error rate: < 1%
# - CPU: 70-90%
# - Memory: 80-95%
# - HPA should scale to 8-10 replicas
```

### Scenario 3: Flash Mob

```bash
# Sudden spike: 5000 req/s for 1 minute, then normal
cat > flashmob.js <<'EOF'
import http from 'k6/http';

export let options = {
  stages: [
    { duration: '30s', target: 100 },      // Ramp to 100 VUs
    { duration: '30s', target: 1000 },     // Spike to 1000 VUs (5000 req/s)
    { duration: '30s', target: 1000 },     // Sustain spike
    { duration: '60s', target: 100 },      // Scale back to normal
    { duration: '60s', target: 0 },        // Ramp down
  ],
};

export default function() {
  http.get('https://api.viralvine.app/api/reports');
}
EOF

k6 run flashmob.js

# Expectations:
# - Initial errors: < 5% during spike
# - Recovery time: < 2 minutes back to normal perf
# - No crashes or restarts
```

### Scenario 4: Sustained Overload

```bash
# 2x normal load for 30 minutes
k6 run --vus 300 --duration 1800s overload.js

# Expectations:
# - Graceful degradation: p95 < 2000ms
# - Error rate: 1-5% (some errors acceptable)
# - System should not crash
# - Should recover when load reduces
```

---

## Optimization Guidelines

### CPU Optimization

**If CPU usage > 85%:**

```bash
# 1. Check for inefficient queries
kubectl logs -n viralvine -l app=viralvine-api | grep "slow query"

# 2. Add query indexes
kubectl exec statefulset/postgres -n viralvine -- \
  psql -U postgres -c "CREATE INDEX CONCURRENTLY idx_posts_created ON posts(created_at);"

# 3. Increase cache TTL for frequently accessed data
# In API config: CACHE_TTL=3600 (1 hour instead of 300s)

# 4. Enable caching for report endpoints
# In API: @cache(timeout=1800) for report endpoints

# 5. Scale up replicas
kubectl patch hpa viralvine-api -n viralvine \
  --type merge -p '{"spec":{"minReplicas":4,"maxReplicas":15}}'
```

### Memory Optimization

**If memory usage > 80%:**

```bash
# 1. Check for memory leaks
kubectl logs -n viralvine -l app=viralvine-api --tail=100 | grep -i memory

# 2. Reduce cache size (if > 90% of Redis maxmemory)
kubectl exec statefulset/redis -n viralvine -- \
  redis-cli CONFIG SET maxmemory 2147483648  # 2GB instead of 1GB

# 3. Reduce retention of metrics
kubectl patch statefulset prometheus -n viralvine \
  -p '{"spec":{"template":{"spec":{"containers":[{"name":"prometheus","args":["--storage.tsdb.retention.time=15d"]}]}}}}'

# 4. Enable memory profiling
# In API: Enable pprof: pprof http://localhost:6060/debug/pprof/heap
```

### Database Optimization

**If database queries > 500ms:**

```bash
# 1. Identify slow queries
kubectl exec statefulset/postgres -n viralvine -- \
  psql -U postgres -c "SELECT query, mean_time, calls FROM pg_stat_statements ORDER BY mean_time DESC LIMIT 10;"

# 2. Analyze query plans
kubectl exec statefulset/postgres -n viralvine -- \
  psql -U postgres -c "EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM posts WHERE user_id = 123 LIMIT 1000;"

# 3. Add missing indexes
kubectl exec statefulset/postgres -n viralvine -- \
  psql -U postgres -c "CREATE INDEX idx_posts_user ON posts(user_id);"

# 4. Run VACUUM and ANALYZE
kubectl exec statefulset/postgres -n viralvine -- \
  psql -U postgres -c "VACUUM ANALYZE posts;"

# 5. Increase connection pool size
# In app config: POOL_MAX_CONNECTIONS=50 (instead of 20)
```

### Cache Optimization

**If cache hit rate < 80%:**

```bash
# 1. Increase cache TTL for hot data
# Example: User profiles, frequently accessed reports

# 2. Preload cache on startup
# Add initialization routine to warm cache for popular data

# 3. Monitor cache misses
kubectl exec statefulset/redis -n viralvine -- \
  redis-cli SLOWLOG GET 10

# 4. Increase Redis maxmemory if available
kubectl patch statefulset redis -n viralvine \
  -p '{"spec":{"template":{"spec":{"containers":[{"name":"redis","env":[{"name":"MAXMEMORY","value":"2147483648"}]}]}}}}'
```

---

## Performance Baseline Report Template

```markdown
# Performance Baseline Report - [Date]

## Test Execution

| Item | Value |
|------|-------|
| Test Date | [Date] |
| Test Duration | [Time] |
| Environment | [dev/staging/prod] |
| Load | [Requests/sec] |
| Concurrent Users | [VUs] |

## Results

### API Performance
- Average response time: [Xms]
- p95 response time: [Xms]
- p99 response time: [Xms]
- Error rate: [X%]
- Successful requests: [X]

### Database Performance
- Average query time: [Xms]
- p95 query time: [Xms]
- Slow queries (>100ms): [X]
- Connection pool utilization: [X%]

### Cache Performance
- Hit rate: [X%]
- Evictions: [X]
- Memory usage: [XMi]/[MaxMi] (X%)

### Resource Utilization
- CPU average: [X%]
- CPU peak: [X%]
- Memory average: [X%]
- Memory peak: [X%]
- Network I/O: [XMbps]

### Scaling Behavior
- HPA trigger at: [X% CPU]
- Scale-up time: [X seconds]
- Final replica count: [X]
- Scale-down time: [X seconds]

## Observations

- [Observation 1]
- [Observation 2]
- [Observation 3]

## Recommendations

- [ ] Action 1
- [ ] Action 2
- [ ] Action 3

## Sign-Off

Tested by: [Name]
Approved by: [Manager]
Date: [Date]
```

---

**Benchmarking Tools Summary**

| Tool | Best For | Command |
|------|----------|---------|
| **k6** | Scripted load tests, complex scenarios | `k6 run script.js` |
| **hey** | Simple load testing, quick tests | `hey -n 10000 -c 100 URL` |
| **vegeta** | HTTP load testing, detailed reports | `vegeta attack -duration=60s -rate=100` |
| **Apache Bench** | Basic benchmarking, simple URLs | `ab -n 10000 -c 100 URL` |
| **autobench** | Real-world workload simulation | `autobench --single-host=URL` |
| **JMeter** | Complex scenarios, GUI | `jmeter -n -t testplan.jmx` |

---

**Next Steps:**

1. Establish baseline metrics for current deployment
2. Run monthly performance tests to track trends
3. Optimize components with highest impact first
4. Document improvements and share findings with team
5. Incorporate performance tests into CI/CD pipeline

---

**Last Updated**: 2026-03-18  
**Maintained By**: ViralVine Performance Team
