# ViralVine Load Testing Guide

**Version:** 1.0  
**Last Updated:** March 14, 2026  
**Status:** Production Ready  
**Coverage:** 6 load scenarios, all endpoints, multi-environment support

---

## Table of Contents

1. [Quick Start](#quick-start)
2. [Installation](#installation)
3. [Prerequisites](#prerequisites)
4. [Running Load Tests](#running-load-tests)
5. [Test Scenarios](#test-scenarios)
6. [Understanding Results](#understanding-results)
7. [Metrics Reference](#metrics-reference)
8. [Interpreting Performance](#interpreting-performance)
9. [Performance Baselines](#performance-baselines)
10. [Bottleneck Identification](#bottleneck-identification)
11. [Debugging Failures](#debugging-failures)
12. [Best Practices](#best-practices)
13. [CI/CD Integration](#cicd-integration)
14. [Advanced Configuration](#advanced-configuration)

---

## Quick Start

### 30-Second Setup

```bash
# 1. Install k6 (if not already installed)
# macOS/Linux: brew install k6
# Windows: choco install k6 or download from https://k6.io

# 2. Navigate to API directory
cd secure-stack/api-rust

# 3. Run a basic load test
# Linux/macOS
./load-test.sh basic localhost

# Windows
load-test.bat basic localhost

# 4. Check results
# Results JSON: results-basic.json
# Check for "PASSED" in output (all thresholds met)
```

### Verify Success

```
✓ HTTP errors < 10%
✓ Auth latency p95 < 1s
✓ Report latency p95 < 1.5s
✓ Browse latency p95 < 0.8s
✓ Admin latency p95 < 2s
```

If all ✓, your system can handle that load level.

---

## Installation

### macOS (Homebrew)

```bash
brew install k6
k6 version
# Should output: k6 vX.X.X
```

### Linux (Debian/Ubuntu)

```bash
apt-get install k6
k6 version
```

### Windows (Chocolatey)

```powershell
choco install k6
k6 version
```

### Windows (Manual)

1. Download from https://k6.io/docs/getting-started/installation/
2. Add k6.exe to PATH
3. Verify: `k6 version`

### Verify Installation

```bash
# Check version
k6 version

# Check available commands
k6 run --help
```

---

## Prerequisites

### Required

- **k6 CLI:** v0.50.0+
- **Node.js:** 18+ (for load-test.js)
- **Bash or PowerShell:** For running harness scripts
- **API is running:** Verify at `http://localhost:8080/health`
- **Database is running:** PostgreSQL accessible to API
- **Web server running:** For browsing tests (optional, defaults to localhost:3000)

### System Requirements

| Component | Minimum | Recommended |
|-----------|---------|-------------|
| **CPU** | 2 cores | 4+ cores |
| **RAM** | 4 GB | 8+ GB |
| **Disk** | 200 MB | 500 MB |
| **Network** | 10 Mbps | 100 Mbps |
| **Latency** | <100ms to server | <50ms to server |

### Pre-Test Checklist

```bash
# 1. Verify k6 is installed
k6 version
# k6 vX.X.X

# 2. Verify API is running
curl http://localhost:8080/health
# {"status":"healthy"}

# 3. Verify database is running
# Check your PostgreSQL is accessible to the API

# 4. Verify Web is running (for browsing tests)
curl http://localhost:3000
# Should return HTML response

# 5. Verify load test files exist
ls -la secure-stack/api-rust/load-test.*
# Should show: load-test.js, load-test.sh (or .bat on Windows)
```

---

## Running Load Tests

### Basic Test (Development)

**Purpose:** Quick validation during development  
**Load:** 10-25 concurrent users  
**Duration:** 60 seconds  
**Timeline:** ~2 minutes total

**Linux/macOS:**
```bash
cd secure-stack/api-rust
./load-test.sh basic localhost
```

**Windows:**
```powershell
cd secure-stack\api-rust
load-test.bat basic localhost
```

**Expected Output:**
```
╔════════════════════════════════════╗
║  ViralVine Load Testing            ║
╚════════════════════════════════════╝

Scenario:     basic
Environment:  localhost
API URL:      http://localhost:8080
Web URL:      http://localhost:3000

Running basic load test (10-25 concurrent users)...

     data_received..................: 245 kB   4.1 kB/s
     data_sent.......................: 189 kB   3.2 kB/s
     http_req_duration...............: avg=45ms   p(95)=102ms  p(99)=156ms
     http_req_failed.................: 1.23%    ✓
     http_reqs.......................: 1845    30.75/s

✓ HTTP errors < 10%: 1.23%
✓ Auth latency p95 < 1s: 234ms
✓ All thresholds passed
```

### Normal Test (Standard Load)

**Purpose:** Validate production capacity  
**Load:** 50-100 concurrent users (peak)  
**Duration:** 6.5 minutes  
**Timeline:** ~8 minutes total  
**When to run:** Before major deployments

**Linux/macOS:**
```bash
cd secure-stack/api-rust
./load-test.sh normal localhost
```

**Windows:**
```powershell
cd secure-stack\api-rust
load-test.bat normal localhost
```

**Breakdown:**
- 0:00-0:30: Ramp up to 10 users (warm-up)
- 0:30-2:30: Scale to 50 users (normal load)
- 2:30-3:30: Scale to 100 users (peak traffic)
- 3:30-5:30: Hold at 100 users (sustained peak)
- 5:30-6:30: Scale down to 50 users
- 6:30-7:00: Cool down to 0 users (graceful shutdown)

**Success Criteria:**
- Error rate stays below 10%
- All latencies remain under thresholds
- No memory leaks or connection issues

### Stress Test (Capacity Limit)

**Purpose:** Find breaking point  
**Load:** Up to 500 concurrent users  
**Duration:** 8.5 minutes  
**Timeline:** ~10 minutes total  
**When to run:** Quarterly or before scaling

**Linux/macOS:**
```bash
cd secure-stack/api-rust
./load-test.sh stress localhost
```

**Windows:**
```powershell
cd secure-stack\api-rust
load-test.bat stress localhost
```

**Breakdown:**
- 0:00-0:30: Ramp to 10 users
- 0:30-1:30: Scale to 100 users
- 1:30-3:30: Scale to 200 users
- 3:30-6:30: Scale to 500 users (peak stress)
- 6:30-7:30: Scale down to 200 users
- 7:30-8:30: Cool down to 0 users

**Expected Behavior:**
- Some errors OK (testing limits)
- Identify where system degrades
- Document max concurrent load capacity

**Example Result:**
```
Peak concurrency: 500 users
Error rate at peak: 8% (acceptable)
Auth latency p95: 1200ms (slightly over)
System stable: Yes (no crashes)
Recommendation: Max 400 users for sustained load
```

### Spike Test (Sudden Traffic)

**Purpose:** Validate burst handling  
**Load:** Sudden jump to 1000 users  
**Duration:** 4.5 minutes  
**Timeline:** ~6 minutes total  
**When to run:** After major promotional events

**Linux/macOS:**
```bash
cd secure-stack/api-rust
./load-test.sh spike localhost
```

**Windows:**
```powershell
cd secure-stack\api-rust
load-test.bat spike localhost
```

**Breakdown:**
- 0:00-0:30: Warm up to 100 users
- 0:30-1:00: SPIKE to 1000 users instantly
- 1:00-3:00: Hold at 1000 users (peak stress)
- 3:00-3:30: Scale down to 100 users
- 3:30-4:30: Cool down to 0 users

**What to Watch:**
- Server recovery time: < 10 seconds
- Error spike: Should return to <10% within 1 minute
- Connection handling: No hung connections
- Memory: Doesn't grow permanently

### Soak Test (Long Duration)

**Purpose:** Detect memory leaks and stability issues  
**Load:** 50 concurrent users  
**Duration:** 1 hour (3600 seconds)  
**Timeline:** 1 hour 10 minutes  
**When to run:** Before major holidays, monthly validation

**Linux/macOS:**
```bash
cd secure-stack/api-rust
./load-test.sh soak localhost
```

**Windows:**
```powershell
cd secure-stack\api-rust
load-test.bat soak localhost
```

**What to Monitor:**
- Memory usage (should stay flat, not grow)
- Error rate (should stay consistent)
- Latency trends (should not degrade)
- Connection count (should stabilize)

**Success Criteria:**
```
After 1 hour:
✓ Memory stable (no growth > 5%)
✓ Error rate < 10% throughout
✓ Latencies consistent
✓ No hung connections
```

**Monitoring During Soak:**

In a separate terminal, watch the API process:

```bash
# Monitor memory (macOS/Linux)
watch -n 5 'ps aux | grep viralvine'

# Monitor database connections (in psql)
SELECT count(*) FROM pg_stat_activity;

# Monitor network (macOS/Linux)
watch -n 5 'netstat -an | grep :8080 | wc -l'
```

### Advanced: Custom Duration Test

**Purpose:** Test your own load pattern  
**Usage:** Just modify the harness scripts directly

**Linux/macOS** - Edit `load-test.sh`:
```bash
# Change this section:
--stage 1m:50 \      # 1 minute ramp to 50 users
--stage 2m:100 \     # 2 minutes at 100 users
--stage 30s:0        # 30 second ramp down

# To your custom pattern (in minutes:users):
--stage 5m:200 \     # Ramp to 200 over 5 minutes
--stage 10m:200 \    # Hold for 10 minutes
--stage 2m:0         # Ramp down over 2 minutes
```

**Windows** - Edit `load-test.bat`:
```batch
k6 run ^
  --stage 5m:200 ^
  --stage 10m:200 ^
  --stage 2m:0 ^
  results-custom.json ^
  load-test.js
```

---

## Test Scenarios

### Scenario Comparison

| Scenario | Users | Duration | Best For | Run Frequency |
|----------|-------|----------|----------|---------------|
| **Basic** | 10-25 | 1 min | Development | Every commit |
| **Normal** | 50-100 | 6.5 min | Pre-deployment | Every release |
| **Stress** | Up to 500 | 8.5 min | Capacity planning | Quarterly |
| **Spike** | 100→1000 | 4.5 min | Burst handling | After promotions |
| **Soak** | 50 | 1 hour | Stability check | Monthly |

### Scenario Details

#### Basic Scenario

```javascript
// Single stage test
export const options = {
  stages: [
    { duration: '60s', target: 25 }
  ],
  thresholds: {
    'http_req_duration': ['p(95)<150ms'],
    'http_req_failed': ['<5%'],
  }
}
```

**Workflows Tested:**
- User authentication (register + login)
- JWT refresh token flow
- Report browsing with filters
- Health check endpoint

**Complete in:** ~2 minutes

#### Normal Scenario

```javascript
// Realistic ramp pattern
export const options = {
  stages: [
    { duration: '30s', target: 10 },    // Warm-up
    { duration: '2m', target: 50 },     // Normal load
    { duration: '1m', target: 100 },    // Peak
    { duration: '2m', target: 100 },    // Sustained
    { duration: '1m', target: 50 },     // Wind-down
    { duration: '30s', target: 0 },     // Cool-off
  ],
  thresholds: {
    'http_req_duration': [
      'p(95)<1000ms',      // Auth operations
      'p(99)<2000ms',      // Reports
    ],
    'http_req_failed': ['<10%'],
  }
}
```

**Workflows Tested:**
- Complete user authentication flow
- Report submission (problem reports)
- Report submission (positive reports)
- Report browsing with pagination
- Category filtering
- Report detail viewing
- Admin report management
- Health checks

**Complete in:** ~8 minutes

#### Stress Scenario

```javascript
// Pushing system to limits
export const options = {
  stages: [
    { duration: '30s', target: 10 },    // Warm-up
    { duration: '1m', target: 100 },    // Normal
    { duration: '2m', target: 200 },    // High
    { duration: '3m', target: 500 },    // STRESS
    { duration: '1m', target: 200 },    // Back off
    { duration: '1m', target: 0 },      // Cool-off
  ],
  thresholds: {
    'http_req_duration': ['p(95)<2000ms'],
    'http_req_failed': ['<15%'],  // More forgiving during stress
  }
}
```

**Purpose:** Identify breaking point  
**Look for:** Where does performance visibly degrade?

**Complete in:** ~10 minutes

#### Spike Scenario

```javascript
// Sudden burst
export const options = {
  stages: [
    { duration: '30s', target: 100 },   // Normal
    { duration: '30s', target: 1000 },  // SPIKE
    { duration: '2m', target: 1000 },   // Spike sustained
    { duration: '30s', target: 100 },   // Back to normal
    { duration: '30s', target: 0 },     // Cool-off
  ],
}
```

**Watch for:**
- How quickly does error rate spike? (should recover quickly)
- Does system hang? (should not)
- Recovery time to normal latencies? (< 60 seconds ideal)

**Complete in:** ~6 minutes

#### Soak Scenario

```javascript
// Long-duration stability
export const options = {
  stages: [
    { duration: '3600s', target: 50 }   // 1 hour at constant load
  ],
  thresholds: {
    'http_req_failed': ['<10%'],
  }
}
```

**Watch for over 1 hour:**
- Memory: Does it grow constantly? (Bad)
- Error rate: Does it increase? (Indicates resource exhaustion)
- Latency: Does it degrade? (Indicates performance issues)
- Connections: Do they close properly? (Check for leaks)

**Complete in:** ~70 minutes

---

## Understanding Results

### Output Example

```
     data_received..................: 123 MB  17.5 kB/s
     data_sent.......................: 456 kB  64.8/s
     http_req_duration...............: avg=123ms  min=5ms    med=45ms   max=2340ms p(90)=234ms p(95)=890ms p(99)=1234ms
     http_req_failed.................: 7.3%    ✓ (threshold: < 10%)
     http_req_waiting...............: avg=105ms  min=3ms    med=32ms   max=1987ms
     http_reqs.......................: 45678   652.5/s
     iteration_duration..............: avg=3.2s  min=1.2s   med=2.8s   max=8.5s
     vus_max.........................: 500
```

### Key Metrics Explained

| Metric | Meaning | Good Value |
|--------|---------|-----------|
| **http_req_duration** | Total request time | p95 < threshold |
| **http_req_failed** | Percentage of errors | < 10% |
| **http_reqs** | Total requests sent | Increase with users |
| **data_received** | Total KB downloaded | Scale with requests |
| **iteration_duration** | Full test workflow time | Consistent |
| **vus_max** | Peak concurrent users | Matches target |

### Results File (.json)

The script auto-generates results:

```bash
# Results saved as:
results-basic.json
results-normal.json
results-stress.json
results-spike.json
results-soak.json
```

**Parse results (Python):**
```python
import json

with open('results-normal.json') as f:
    data = json.load(f)
    
for metric_name, metric_data in data.items():
    if isinstance(metric_data, dict) and 'values' in metric_data:
        print(f"{metric_name}: {metric_data}")
```

**Extract just pass/fail:**
```bash
# Linux/macOS
tail -n 100 results-normal.json | grep "threshold"

# Windows PowerShell
Get-Content results-normal.json | Select-String "threshold" | Select-Object -Last 10
```

---

## Metrics Reference

### Custom Metrics

The load test tracks these custom metrics:

#### Error Rate
```javascript
// Percentage of failed requests
errorRate = (errors / totalRequests) * 100

// Threshold: < 10%
// Interpretation:
//   < 2%  = Excellent
//   2-5%  = Good
//   5-10% = Acceptable (tolerate during stress)
//   > 10% = Failure (investigate immediately)
```

#### Auth Latency
```javascript
// How long authentication operations take
// Includes: register, login, token refresh

// Threshold: p95 < 1000ms (1 second)
// Interpretation:
//   < 100ms   = Excellent
//   100-500ms = Good
//   500-1000ms = Acceptable but slow
//   > 1000ms  = Problem (investigate)
```

#### Report Latency
```javascript
// How long report operations take
// Includes: submit, view, filter

// Threshold: p95 < 1500ms (1.5 seconds)
// Interpretation:
//   < 300ms    = Excellent (sub-second UX)
//   300-800ms  = Good
//   800-1500ms = Acceptable
//   > 1500ms   = Problem
```

#### Browse Latency
```javascript
// How long browsing/filtering takes
// Includes: list reports, apply filters, pagination

// Threshold: p95 < 800ms (0.8 seconds)
// Interpretation:
//   < 200ms  = Excellent
//   200-500ms = Good
//   500-800ms = Acceptable
//   > 800ms  = Problem
```

#### Admin Latency
```javascript
// How long admin operations take
// Includes: view pending, approve, reject, stats

// Threshold: p95 < 2000ms (2 seconds)
// Interpretation:
//   < 500ms   = Excellent
//   500-1000ms = Good
//   1000-2000ms = Acceptable
//   > 2000ms  = Problem (admin impatient :)
```

#### Success Count
```javascript
// Total number of successful requests
// Should increase linearly with test duration

// Interpretation:
//   Flat line = System failing
//   Linear growth = Healthy
//   Sudden drop = System crash
```

### Percentile Meanings

```
p(50) = 50th percentile (median) - typical user experience
p(90) = 90th percentile - most users
p(95) = 95th percentile - slow users (what we threshold on)
p(99) = 99th percentile - very slow users (edge cases)
```

**Example Interpretation:**
```
http_req_duration: avg=100ms p(95)=500ms p(99)=1000ms

Meaning:
- Average user: 100ms
- 95% of users: ≤500ms (our threshold)
- 99% of users: ≤1000ms (tail of distribution)
- 1% of users: >1000ms (acceptable, investigating)
```

---

## Interpreting Performance

### What the Thresholds Mean

```yaml
Thresholds:
  http_req_failed < 10%:      System still works under load
  auth_latency p95 < 1s:      Auth fast enough for UX
  report_latency p95 < 1.5s:  Reports load acceptably
  browse_latency p95 < 0.8s:  Browsing feels snappy
  admin_latency p95 < 2s:     Admin tools responsive enough
```

### Test Pass vs Fail

**✓ PASS:**
```
All thresholds met
No unexpected errors
Latencies consistent
System recovers from load spikes
```

**✗ FAIL:**
```
Any threshold exceeded
Error rate > 10%
Latencies spike unexpectedly
System doesn't recover from spikes
Memory usage grows unbounded
```

### Analyzing Results Step-by-Step

#### Step 1: Check Error Rate

```
http_req_failed: 7.3% ✓

What it means:
- 7.3% of requests failed
- Under 10% threshold = PASS
- On 45,678 requests, ~3,335 failed

Action if > 10%:
1. Check API logs for errors
2. Check database connection pool
3. Check if overloaded (too many VUs)
4. Restart API if crashed
```

#### Step 2: Check Latencies

```
http_req_duration: p(95)=890ms

Thresholds:
- Auth p95 < 1000ms: 890ms ✓ PASS
- Report p95 < 1500ms: 890ms ✓ PASS
- Browse p95 < 800ms: 890ms ✗ FAIL

What to do:
1. Identify slow operations (check breakdown)
2. Review database query performance
3. Check if CPU bound or I/O bound
4. Profile slow endpoints
```

#### Step 3: Check Iteration Duration

```
iteration_duration: avg=3.2s min=1.2s max=8.5s

Interpretation:
- Average workflow: 3.2 seconds
- Fast run: 1.2 seconds
- Slow run: 8.5 seconds
- Trend: These should be consistent

If max >> avg:
- Some slow operation is variable
- Check error responses (they're faster)
- Check for blocking on external services
```

#### Step 4: Check Data Flow

```
data_received: 123 MB
data_sent: 456 kB

Interpretation:
- Sent 456 kB of request data
- Received 123 MB of response data
- Ratio: 1:270

If ratio is wrong:
- Check for large response payloads
- Consider pagination
- Check for data leaks (extra fields)
```

### Red Flags

| Warning | Cause | Fix |
|---------|-------|-----|
| Error rate increasing | Resource exhaustion | Reduce VUs or optimize |
| Latency increasing | Database slow | Index queries, add cache |
| Memory growing | Memory leak | Restart, check code |
| Response size huge | N+1 queries | Add query optimization |
| Sudden spike drops | Server crash | Check crash logs |

---

## Performance Baselines

### Expected Performance (Healthy System)

```
Load Level: 100 concurrent users
Duration: 5 minutes

Metrics:
✓ Error rate: 2-5%
✓ Auth latency p95: 200-500ms
✓ Report latency p95: 500-800ms
✓ Browse latency p95: 200-400ms
✓ Admin latency p95: 400-800ms
✓ Throughput: 500-800 requests/sec
✓ Memory: Stable (no growth > 2%)
```

### Performance by Load Level

#### Light Load (10-25 users)

```
Expected:
- Error rate: < 2%
- All latencies: < 100ms p95
- System undersized: No
- Good for: Development testing
```

#### Normal Load (50-100 users)

```
Expected:
- Error rate: 2-7%
- latencies as in thresholds
- CPU: 40-70%
- Database connections: 30-50%
- Memory: Stable
```

#### Stress Load (200-500 users)

```
Expected:
- Error rate: 5-15% (acceptable during stress)
- Latencies: Up to 2x normal
- CPU: 90%+
- Database connections: Maxed out
- Some timeouts acceptable
```

#### Spike Load (1000+ users)

```
Expected:
- Error rate: 15-30% (expected)
- Latencies: Very high
- CPU: Maxed out
- Database: Connection pool exceeded
- Recovery time: < 5 minutes when load drops
```

### Baseline Example

If your normal test shows:
```
100 concurrent users
Auth latency p95: 250ms
Report latency p95: 600ms
Browse latency p95: 300ms
Error rate: 4%
```

Then stress test should show:
```
400-500 concurrent users
Auth latency p95: 500-750ms (2-3x)
Report latency p95: 1200-1500ms (2x)
Browse latency p95: 600-900ms (2-3x)
Error rate: 8-12%
```

If response is much worse, investigate why.

---

## Bottleneck Identification

### Step 1: Isolate the Problem

**Is it the API?**
```bash
# Run high load and watch API process
# Linux/macOS
watch -n 1 'ps aux | grep viralvine'

# Look for:
# - CPU > 90%? (computation-bound)
# - Memory growing? (memory leak)
# - Idle? (waiting on something else)
```

**Is it the database?**
```bash
# In psql
SELECT count(*) FROM pg_stat_activity;
-- High number = connection pool exhausted

SELECT query, mean_time FROM pg_stat_statements
ORDER BY mean_time DESC LIMIT 5;
-- Slow queries
```

**Is it the network?**
```bash
# macOS/Linux
# Watch network during test
iftop    # Interactive network
nethogs  # Per-process network
```

### Step 2: Profile Endpoints

Which endpoint is slowest?

```javascript
// Add custom group metrics in load-test.js
group('auth', function() {
  // Time just this group
  ...
});

// Check output
auth.........: avg=250ms p(95)=500ms    ← Auth is slow
reports......: avg=50ms  p(95)=100ms    ← Reports fast
browsing.....: avg=200ms p(95)=400ms    ← Browsing OK
```

### Step 3: Check Query Performance

If database is slow:

```sql
-- Find slow queries
SELECT query, calls, mean_time 
FROM pg_stat_statements 
ORDER BY mean_time DESC 
LIMIT 10;

-- Check for missing indexes
SELECT * FROM pg_stat_user_indexes 
WHERE idx_scan = 0;  -- Never used

-- Check table stats
SELECT tablename, seq_scan, seq_tup_read, idx_scan 
FROM pg_stat_user_tables 
ORDER BY seq_scan DESC;
-- High seq_scan = table scans (need indexes)
```

### Step 4: Check Connection Pool

```bash
# API-side (check config)
DATABASE_POOL_SIZE=20        # Max connections
DATABASE_TIMEOUT=30          # Timeout if no connections
REDIS_POOL_SIZE=10          # Cache connections

# PostgreSQL-side
max_connections = 100        # Server-side limit

# Calculate:
# If max_connections < (pool_size * number_of_apis)
# You'll hit limits
```

### Step 5: Identify Memory Leak

If memory keeps growing during soak test:

```bash
# Watch memory
watch -n 5 'free -h'    # Total system memory
ps aux | grep viralvine # Individual process

# If memory grows > 10% during soak:
# 1. Check for unbounded caches
# 2. Check for growing response buffers
# 3. Look for string concatenation loops
# 4. Profile with rust valgrind or similar
```

### Common Bottlenecks and Fixes

| Symptom | Cause | Fix |
|---------|-------|-----|
| Auth slow | Password hashing | Acceptable (intentional) |
| Reports slow | N+1 queries | Add `.includes()` queries |
| Browse slow | Large result sets | Add pagination |
| High error rate | DB pool exhausted | Increase `DATABASE_POOL_SIZE` |
| Memory leak | Unbounded queue | Add queue size limits |
| CPU maxed | Inefficient algorithm | Profile and optimize |
| Latency spike | Garbage collection | Tune GC settings |

---

## Debugging Failures

### When Thresholds Fail

#### Scenario: Error Rate > 10%

```
http_req_failed: 23% ✗ (threshold: < 10%)

Debugging steps:
```

**Step 1: Check API logs**
```bash
# Get recent errors
tail -f logs/api.log | grep "ERROR\|error"

# Look for patterns:
# - "connection refused" = Database down
# - "timeout" = Slow queries
# - "pool exhausted" = Too many connections
# - "rate limit" = Hit your own rate limiter
```

**Step 2: Check database status**
```bash
# Is it running?
psql viralvine -c "SELECT now();"

# Connection pool status
SELECT count(*) FROM pg_stat_activity;
-- If near max_connections, pool is exhausted
```

**Step 3: Check API process**
```bash
# Is API still running?
curl http://localhost:8080/health

# Is it responsive?
curl -w "@curl_format.txt" http://localhost:8080/health
```

**Step 4: Reduce load and retry**
```bash
# Run with fewer users
k6 run \
  --vus 10 \
  --duration 30s \
  load-test.js

# If it passes, you've found the breaking point
```

#### Scenario: Auth Latency > 1 second

```
auth_latency p(95): 1234ms ✗ (threshold: < 1000ms)

This is expected because:
- Argon2 hashing is CPU-intensive
- Intentionally slow to prevent brute force
- p95 = 95% of requests still under 1.2s

Action: Only worry if p(99) > 2000ms
```

#### Scenario: Report Latency Spikes

```
report_latency p(95): 3000ms ✗ (threshold: < 1500ms)

Debugging:
1. Check if it's specific operations
   - Submit problem reports?
   - Submit positive reports?
   - Fetch reports?

2. Query the slowest operation
   SELECT query, mean_time 
   FROM pg_stat_statements 
   WHERE query LIKE '%reports%'
   ORDER BY mean_time DESC;

3. Likely causes:
   - N+1 queries (fetch report + all metadata)
   - Large result sets (thousands of reports)
   - Missing indexes
   - Database lock
```

#### Scenario: Browse Latency Slow

```
browse_latency p(95): 1500ms ✗ (threshold: < 800ms)

Likely cause: Pagination/filtering inefficient

Check:
1. How many reports in database?
   SELECT count(*) FROM reports;

2. Are there indexes on filter columns?
   SELECT * FROM pg_stat_user_indexes 
   WHERE tablename = 'reports';

3. Is pagination working?
   -- Check if LIMIT/OFFSET in use

Fix:
- Add compound index on (category, created_at)
- Ensure LIMIT is applied
- Consider search service if > 100K reports
```

### Error Message Reference

| Error | Meaning | Fix |
|-------|---------|-----|
| `connection refused` | API not running | Start API |
| `connection timeout` | API slow or dead | Check CPU/memory |
| `database connection error` | PostgreSQL issue | Check DB connection |
| `TLS error` | Certificate issue | Check HTTPS config |
| `HTTP 429` | Rate limit hit | Wait or increase limit |
| `HTTP 500` | Server error | Check API logs |
| `HTTP 503` | Service overloaded | Reduce load or scale up |

---

## Best Practices

### Before Running Tests

```bash
1. Fresh database state
   - Drop and recreate test database
   - Seed with sample data
   - Verify data counts

2. Single-tenancy
   - Close other processes
   - Stop other tests
   - Disable automatic jobs

3. Stable environment
   - No deployments
   - No other maintenance
   - Network is stable
```

### During Tests

```bash
1. Monitor simultaneously
   - Watch API process (CPU/memory)
   - Watch database (connections/slow queries)
   - Watch network (bandwidth)

2. Take notes
   - Start/end time
   - Any anomalies observed
   - External events
```

### After Tests

```bash
1. Analyze results
   - Compare with baselines
   - Identify regressions
   - Write summary

2. Save results
   - Commit results/*.json
   - Document findings
   - Create issues for problems

3. Clean up
   - Stop the test processes
   - Verify nothing left hanging
   - Reset database if needed
```

### Comparing Tests

```bash
# Save each test with timestamp
mv results-normal.json results-normal-$(date +%Y%m%d-%H%M%S).json

# Compare with previous
# Before: { "http_req_duration": 500ms }
# After:  { "http_req_duration": 600ms }
# Regression: +100ms (20% slower)
```

### Regression Detection

```
If any metric degrades > 10% from baseline:
1. Identify what changed (git diff)
2. Profile the change (flamegraph)
3. Optimize before merging
4. Update baseline
```

---

## CI/CD Integration

### GitHub Actions Workflow

Create `.github/workflows/load-test.yml`:

```yaml
name: Load Testing
on:
  schedule:
    - cron: '0 2 * * 0'  # Weekly on Sunday 2 AM UTC
  workflow_dispatch:      # Manual trigger
jobs:
  load-test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: viralvine
        options: >-
          --health-cmd pg_isready
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5
        ports:
          - 5432:5432
    steps:
      - uses: actions/checkout@v4
      
      - name: Install k6
        run: |
          sudo apt-get update
          sudo apt-get install -y k6
      
      - name: Start API
        run: |
          cd secure-stack/api-rust
          cargo build --release
          .target/release/viralvine &
        env:
          DATABASE_URL: postgres://postgres:postgres@localhost/viralvine
      
      - name: Wait for API
        run: |
          for i in {1..30}; do
            curl -f http://localhost:8080/health && break
            sleep 2
          done
      
      - name: Run load tests
        run: |
          cd secure-stack/api-rust
          ./load-test.sh normal localhost
      
      - name: Upload results
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: load-test-results
          path: secure-stack/api-rust/results-*.json
      
      - name: Comment results
        if: github.event_name == 'pull_request'
        uses: actions/github-script@v7
        with:
          script: |
            // Parse results and comment on PR
            // Details left as exercise
```

### Manual Testing on Server

```bash
# SSH into staging/production
ssh user@api-staging.viralvine.app

# Run load test against current environment
cd /opt/viralvine
./load-test.sh normal staging

# Monitor results
tail -f results-normal.json
```

---

## Advanced Configuration

### Custom Thresholds

Edit `load-test.js` and change thresholds section:

```javascript
export const options = {
  thresholds: {
    // Default: 10% error rate
    'http_req_failed': ['<0.05'],  // Stricter: 5%
    
    // Change latency thresholds
    'http_req_duration': ['p(95)<500ms'],  // Stricter: 500ms
    
    // Add new custom thresholds
    'myCustomMetric': ['<value'],
  }
}
```

### Custom Metrics

Add to `load-test.js`:

```javascript
import { Counter } from 'k6/metrics';

// Define metric
const customCounter = new Counter('custom_requests');

export default function() {
  customCounter.add(1);  // Increment counter
}

export const options = {
  thresholds: {
    'custom_requests': ['count > 1000'],  // Threshold
  }
}
```

### Environment Variables

```bash
# Pass environment variables
k6 run \
  -e ADMIN_PASSWORD="secret123" \
  -e DATA_SEED="large" \
  load-test.js

# Use in script
const password = __ENV.ADMIN_PASSWORD
```

### Distributed Load Testing

For very high loads, use k6 Cloud:

```bash
# Sign up at https://cloud.k6.io
k6 login cloud  # Authenticate

# Run distributed (k6 Cloud)
k6 run --cloud load-test.js

# View results at https://app.k6.io
```

---

## Troubleshooting Guide

### "k6 command not found"

```bash
# Install k6
# macOS
brew install k6

# Linux (Ubuntu/Debian)
curl https://dl.k6.io/key.gpg | sudo apt-key add -
echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" | sudo tee /etc/apt/sources.list.d/k6-archive.list
sudo apt-get update
sudo apt-get install k6

# Windows (Chocolatey)
choco install k6

# Verify
k6 version
```

### "API connection refused"

```bash
# Check if API is running
curl http://localhost:8080/health

# If not, start it
cd secure-stack/api-rust
cargo run

# Check if port is correct
netstat -an | grep 8080  # macOS/Linux
netstat -an | findstr 8080  # Windows
```

### "Database connection error"

```bash
# Check PostgreSQL is running
psql -U postgres -c "SELECT now();"

# Check database exists
psql -l | grep viralvine

# Check API has access
DATABASE_URL=postgres://postgres:postgres@localhost/viralvine \
cargo run
```

### "Test hangs or never completes"

```bash
# Kill stuck processes
pkill -f "k6 run"

# Check for hung connections
lsof -i :8080   # macOS/Linux
netstat -ano | findstr 8080  # Windows

# Restart API
cargo run
```

### "Memory usage high"

```bash
# Check if it's from k6 or API
ps aux | sort -k 3 -r | head  # Top CPU
ps aux | sort -k 4 -r | head  # Top memory

# If k6: Reduce VUs or duration
./load-test.sh basic localhost  # Start smaller

# If API: Check for leak
# Profile with rust perf/valgrind
```

---

## Support and Reporting

### Reporting Issues

When reporting load test failures:

```
1. Environment
   - OS (macOS/Linux/Windows)
   - k6 version
   - API version

2. Test scenario
   - Which scenario (basic/normal/stress)?
   - Any custom modifications?

3. Results
   - Error rate?
   - Which latencies exceeded?
   - Example from results-*.json

4. System state
   - API logs (paste relevant errors)
   - Database query stats
   - Monitoring screenshots
```

### Getting Help

```
1. Documentation
   - This guide (LOAD_TESTING_GUIDE.md)
   - API docs
   - Infrastructure docs

2. Community
   - k6 docs: https://k6.io/docs
   - k6 Discord: https://discord.gg/k6

3. Internal
   - Check OPERATIONAL_RUNBOOK.md
   - Review previous test results
   - Check git history for changes
```

---

## Summary

Load testing is essential for launch confidence. Use this guide to:

1. **Develop:** Run basic tests frequently
2. **Before Deploy:** Run normal tests on staging
3. **Before Launch:** Run stress + spike tests
4. **Operations:** Run soak tests monthly

Track results over time to identify regressions and performance trends.

**Happy load testing! 🚀**
