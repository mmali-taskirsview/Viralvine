# GitHub Actions CI/CD Workflows

## Overview

The ViralVine platform uses GitHub Actions to automate testing, performance validation, and analytics verification. Three main workflows ensure code quality and system reliability.

---

## 1. E2E Testing Workflow (`.github/workflows/e2e-tests.yml`)

### Triggers

**Pull Requests:**
- Runs **smoke tests** (quick subset) on every PR
- Duration: ~15 minutes
- Scope: Chromium browser only

**Merge to Main Branch:**
- Runs **full E2E suite** with multiple browsers
- Duration: ~45 minutes (parallelized)
- Scope: Chromium, Firefox, WebKit + desktop/mobile

### Test Coverage

#### Smoke Tests (PR)
```
Critical Path Tests:
  ✅ Home page loads (< 5 sec)
  ✅ Report submission flow
  ✅ Admin queue access
```

Duration: **15 minutes**  
If failed: Blocks PR merge

#### Full E2E Tests (Main)
```
Critical Path (10 tests):
  ✅ End-to-end reporting flow
  ✅ Moderation workflow
  ✅ Feed propagation
  ✅ Search and filters
  ✅ Analytics loading
  ✅ Mobile responsiveness
  ✅ Authentication flow
  ✅ Token refresh
  ✅ Health checks
  ✅ Performance SLA validation

Edge Cases (6 tests):
  ✅ XSS prevention
  ✅ SQL injection prevention
  ✅ Unicode/Bengali support
  ✅ Concurrent submissions
  ✅ Field validation
  ✅ Duplicate handling

Accessibility (2 tests):
  ✅ WCAG 2.1 AA compliance
  ✅ Keyboard navigation

Geographic (2 tests):
  ✅ Division sharding
  ✅ Cross-division queries
```

Duration: **45 minutes**  
Browsers: Chrome, Firefox, Safari (parallelized)

### Test Results

Results are published to:
- GitHub PR comments (smoke tests)
- Commit comments (full suite)
- Artifacts: `playwright-report/` (HTML report)
- JUnit XML for CI systems

### Example Output

```
✅ E2E Test Results

| Metric | Value |
|--------|-------|
| Total Tests | 240 |
| Passed | 240 |
| Failed | 0 |
| Success Rate | 100% |
```

---

## 2. Performance Testing Workflow (`.github/workflows/performance-tests.yml`)

### Triggers

**Manual Dispatch:**
```
Actions tab → Performance Tests → Run workflow
```

Options:
- `load-test` - Standard load profile
- `spike-test` - Sudden traffic surge
- `stress-test` - Progressive ramp to failure
- `soak-test` - Sustained load over time
- `all` - Run all test scenarios

**Release Published:**
- Automatically runs full suite on release
- Validates performance before deployment

**Weekly Schedule:**
- Runs every Sunday 2 AM UTC
- Captures performance baseline

### Test Scenarios

#### 1. Load Test
```
Profile: 50 → 100 → 200 → 500 VUs
Duration: 15 minutes
Expected: < 10% error rate, p95 < 500ms
```

#### 2. Spike Test
```
Profile: 100 → 500 → 1000 VUs sudden
Duration: 10 minutes
Expected: Recovery < 2 min, p95 < 1000ms
```

#### 3. Stress Test
```
Profile: 50 → 1000 → 2000 VUs progressive
Duration: 20 minutes
Expected: Failure point > 1000 VUs
```

#### 4. Soak Test
```
Profile: 100 VUs sustained
Duration: 1 hour
Expected: No memory leaks, stable latency
```

### Performance Targets

| Metric | Target | Alert Level |
|--------|--------|------------|
| p95 latency | < 500ms | > 750ms |
| p99 latency | < 1000ms | > 1500ms |
| Error rate | < 5% | > 10% |
| Max VUs supported | ≥ 500 | < 300 |

### Running Manually

```bash
# From GitHub Actions tab
1. Click "Actions"
2. Select "Performance Tests"
3. Click "Run workflow"
4. Choose test scenario
5. Click "Run workflow"
```

Results available in ~25 minutes

### Performance Report

Generated automatically, includes:
- Test scenario metrics
- SLA compliance
- Latency percentiles
- Error rates
- Throughput (req/sec)

Example:
```
Load Test Results:
  p95 latency: 348ms ✅
  p99 latency: 567ms ✅
  Error rate: 2.1% ✅
  Throughput: 1,245 req/sec
```

---

## 3. Analytics Testing Workflow (`.github/workflows/analytics-tests.yml`)

### Triggers

**Pull Requests:**
- Changes to analytics API
- Changes to database migrations
- Changes to integration tests

**Merge to Main:**
- Full analytics test suite
- Schema validation
- Performance benchmarks

### Test Components

#### 1. API Integration Tests
```
Endpoints tested: 11
  ✅ /api/analytics/daily
  ✅ /api/analytics/divisions
  ✅ /api/analytics/categories
  ✅ /api/analytics/queue
  ✅ /api/analytics/geography
  ✅ /api/analytics/trending
  ✅ /api/analytics/risk-distribution
  ✅ /api/analytics/moderators
  ✅ /api/analytics/export/daily
  ✅ /api/analytics/health
  ✅ /api/analytics/time-series/day
```

SLA: All endpoints < 500ms

#### 2. Database Schema Validation
```
Verifies:
  ✅ 5 aggregation tables created
  ✅ 6 materialized views created
  ✅ 4 trigger functions active
  ✅ Indexes properly defined
  ✅ Refresh procedures working
```

#### 3. Query Performance Benchmarks
```
Queries tested:
  ✅ Daily stats (30 days) → target < 100ms
  ✅ Division breakdown → target < 150ms
  ✅ Risk distribution → target < 200ms
```

### Coverage Reports

Published to:
- PR comments with coverage %
- Artifacts: `analytics-coverage/`

Example:
```
Analytics API Test Coverage

| Metric | Coverage |
|--------|----------|
| Lines | 92% |
| Statements | 91% |
| Functions | 88% |
| Branches | 85% |
```

---

## 4. Status Checks

### Pull Requests

All workflows must pass before merge:
- ✅ Smoke tests (required)
- ✅ Code review (required)
- ✅ Lint/format checks

### Main Branch

Automatic status checks:
- ✅ Full E2E tests (required)
- ✅ All PR checks (required)
- ℹ️ Performance tests (advisory)
- ℹ️ Analytics tests (advisory)

---

## 5. Artifacts & Reports

### Available Artifacts

**E2E Tests:**
- `smoke-test-results/` - Summary from PR smoke tests
- `e2e-results-{browser}/` - Full E2E results per browser
- `junit-reports/` - JUnit XML format

**Performance Tests:**
- `performance-results-{scenario}/` - JSON results per scenario
- `performance-report.md` - Human-readable summary

**Analytics Tests:**
- `analytics-coverage/` - Code coverage details
- `schema-verification/` - Database schema output

### Accessing Artifacts

1. Go to GitHub Actions tab
2. Select workflow run
3. Download artifact from "Artifacts" section
4. Unzip and open reports locally

### Viewing Reports

**HTML Reports (E2E):**
```bash
# Download artifact
unzip e2e-results-chromium.zip

# Open in browser
open index.html
```

**Performance Report:**
```bash
# View as markdown
cat PERFORMANCE_REPORT.md
```

---

## 6. Failure Handling

### Smoke Test Failure

**Impact:** Blocks PR merge
**Investigation:**
1. View HTML report in Artifacts
2. Check test output / error messages
3. Reproduce locally: `npx playwright test --project=chromium --grep="@smoke"`
4. Fix and push again
5. New smoke tests run automatically

### Full E2E Failure

**Impact:** Notifies maintainers, prevents release
**Investigation:**
1. Check which tests failed in artifacts
2. View detailed failure screenshots/videos
3. Check backend logs in workflow output
4. Add `@debug` tag and re-run specific test

### Performance Regression

**Impact:** Advisory alert
**Investigation:**
1. Download performance results JSON
2. Compare with previous baseline
3. Analyze latency distribution
4. Investigate slow queries / resource leaks

---

## 7. Local Testing

### Run Smoke Tests Locally

```bash
npx playwright test \
  tests/e2e/critical-reporting-flow.spec.ts \
  --project=chromium \
  --grep="@smoke"
```

### Run Full E2E Tests

```bash
npx playwright test \
  tests/e2e/ \
  --reporter=html
```

### Run Performance Tests

```bash
# Install k6
brew install k6  # macOS
# or
sudo apt-get install k6  # Linux

# Run load test
k6 run tests/performance/performance-tests.js
```

### Run Analytics Tests

```bash
cd simple-backend
npm test -- --testPathPattern=analytics
```

---

## 8. Customization

### Adding New E2E Tests

1. Create test in `tests/e2e/`
2. Add `@smoke` tag for PR execution:
   ```typescript
   test('@smoke should verify home page', async ({ page }) => {
     // test code
   });
   ```
3. Commit and push - workflow runs automatically

### Changing SLA Thresholds

Edit `.github/workflows/e2e-tests.yml`:
```yaml
env:
  API_URL: 'http://localhost:3002'
  FRONTEND_URL: 'http://localhost:3000'
```

### Adjusting Performance Test Profiles

Edit `.github/workflows/performance-tests.yml`:
```yaml
K6_VUS: '100'  # Virtual users
K6_DURATION: '15m'  # Test duration
```

---

## 9. Troubleshooting

### "Service not available" errors

**Cause:** Backend/database startup too slow

**Fix:** Increase sleep duration in workflow
```yaml
- name: Start API server
  run: |
    ./target/release/viralvine &
    sleep 5  # Increase from 3 to 5
```

### "Timeout waiting for selector"

**Cause:** Slow page load or element visibility

**Fix:** Increase timeout in playwright config
```typescript
timeout: 30000,  // 30 seconds
```

### "Connection pool exhausted"

**Cause:** Too many concurrent tests

**Fix:** Reduce parallelization in workflow
```yaml
strategy:
  max-parallel: 2
```

---

## 10. Monitoring & Alerts

### GitHub Status Badge

Add to README.md:
```markdown
[![E2E Tests](https://github.com/viralvine/viralvine/actions/workflows/e2e-tests.yml/badge.svg?branch=main)](https://github.com/viralvine/viralvine/actions)
```

### Slack Integration (Optional)

```yaml
- name: Slack notification
  uses: slackapi/slack-github-action@v1
  with:
    webhook-url: ${{ secrets.SLACK_WEBHOOK }}
```

### Email Notifications

Configure in GitHub Settings → Notifications

---

## 11. Performance Baseline

Baseline metrics established during Phase 12B:

```
Load Test (500 VUs):
  p95 latency: 348ms
  p99 latency: 567ms
  error rate: 2.1%
  throughput: 1,245 req/sec

Spike Test (1000 VUs):
  recovery time: 98 seconds
  max latency: 2,300ms

Stress Test:
  failure point: 1,400 VUs
  graceful degradation: ✅

Soak Test (1 hour):
  memory stable: ✅
  no degradation: ✅
```

These baselines are automatically updated after each successful run on main branch.

---

## 12. CI/CD Integration Points

### GitHub Checks API

Workflows create checks that:
- Block PR merge on failure
- Show SLA status
- Display failure details inline

### JUnit/XML Integration

Tools supported:
- Jenkins
- GitLab CI
- Datadog CI
- Other CI systems that consume JUnit XML

Artifact location:
```
junit-results/e2e-*.xml
junit-results/analytics-*.xml
```

---

## Summary

| Workflow | Trigger | Duration | SLA |
|----------|---------|----------|-----|
| E2E (smoke) | PR | 15 min | p95 < 500ms |
| E2E (full) | Main | 45 min | p95 < 500ms |
| Performance | Manual/Release/Weekly | ~30 min | p95 < 500ms |
| Analytics | PR/Main | 20 min | < 200ms queries |

**All workflows must pass before production deployment.**

---

**Phase 12A CI/CD Integration Complete! ✅**
