# k6 Load Testing Configuration

## Local Development

### Basic Load Test (100 concurrent users)
```bash
k6 run tests/performance/performance-tests.js \
  --vus 100 \
  --duration 10m \
  -e TEST_BASE_URL=http://localhost:3000 \
  -e TEST_API_URL=http://localhost:3002/api
```

### Medium Load Test (500 concurrent users)
```bash
k6 run tests/performance/performance-tests.js \
  --vus 500 \
  --duration 15m \
  -e TEST_BASE_URL=http://localhost:3000 \
  -e TEST_API_URL=http://localhost:3002/api
```

### Stress Test (Ramp to Failure)
```bash
k6 run tests/performance/performance-tests.js \
  --stage 1m:50 \
  --stage 1m:100 \
  --stage 1m:200 \
  --stage 1m:500 \
  --stage 1m:1000 \
  --stage 1m:2000 \
  --stage 5m:0 \
  -e TEST_BASE_URL=http://localhost:3000 \
  -e TEST_API_URL=http://localhost:3002/api
```

### Spike Test (Sudden Traffic)
```bash
k6 run tests/performance/performance-tests.js \
  --stage 1m:100 \
  --stage 30s:500 \
  --stage 30s:1000 \
  --stage 1m:50 \
  --stage 1m:0 \
  -e TEST_BASE_URL=http://localhost:3000 \
  -e TEST_API_URL=http://localhost:3002/api
```

### Soak Test (1 Hour Sustained)
```bash
k6 run tests/performance/performance-tests.js \
  --stage 5m:100 \
  --stage 1h:100 \
  --stage 5m:0 \
  -e TEST_BASE_URL=http://localhost:3000 \
  -e TEST_API_URL=http://localhost:3002/api
```

## Cloud-Based Testing (Grafana Cloud k6)

### Authenticate
```bash
k6 login cloud --token YOUR_GRAFANA_TOKEN
```

### Run Test in Cloud
```bash
k6 cloud tests/performance/performance-tests.js \
  -e TEST_BASE_URL=https://viralvine-staging.example.com \
  -e TEST_API_URL=https://viralvine-staging.example.com/api
```

## Metrics Thresholds

All tests enforce these performance targets:

| Metric | Target |
|--------|--------|
| p95 response time | < 500ms |
| p99 response time | < 1000ms |
| Error rate | < 10% |
| API response time p95 | < 300ms |
| Home page load p95 | < 1000ms |
| Submit form p95 | < 500ms |

## Docker Execution

```bash
docker build -t viralvine-perf -f tests/performance/Dockerfile .
docker run viralvine-perf \
  --vus 100 \
  --duration 10m \
  -e TEST_BASE_URL=http://system-under-test:3000
```

## CI/CD Integration

GitHub Actions automatically runs:
- Smoke tests on every PR (50 VUs, 5 min)
- Load tests on merge to main (200 VUs, 15 min)
- Stress test on release (ramp to failure)
- Soak test nightly (100 VUs, 1 hour)

See `.github/workflows/performance-test.yml`
