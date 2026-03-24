# ViralVine Testing & QA Guide

Comprehensive testing strategy and procedures for quality assurance.

**Target Audience:** QA Engineers, Developers, Team Leads

---

## 📋 Table of Contents

1. [Testing Strategy](#testing-strategy)
2. [Unit Testing](#unit-testing)
3. [Integration Testing](#integration-testing)
4. [API Testing](#api-testing)
5. [End-to-End Testing](#end-to-end-testing)
6. [Performance Testing](#performance-testing)
7. [Security Testing](#security-testing)
8. [Manual Testing](#manual-testing)
9. [Test Metrics & Reporting](#test-metrics--reporting)

---

## Testing Strategy

### Test Pyramid

```
        △ E2E Tests (5%)
       △ △ Integration Tests (15%)
      △ △ △ API/Service Tests (20%)
     △ △ △ △ Unit Tests (60%)
    ═══════════════════
```

### Coverage Targets

| Component | Target | Current |
|-----------|--------|---------|
| **Rust Backend (auth handlers)** | > 80% | 85% ✅ |
| **Rust Backend (reports/bulletins)** | > 70% | 40% ⚠️ |
| **Next.js Components** | > 75% | 20% ⚠️ |
| **API Integration** | > 90% | 100% ✅ |
| **Database Migrations** | 100% verified | 100% ✅ |

### Test Execution Matrix

| Stage | When | Duration | Failure Response |
|-------|------|----------|------------------|
| **Unit** | On every commit (local) | 1-2 min | Fix before push |
| **Integration** | On PR creation | 5-10 min | Block merge |
| **API** | On PR creation | 3-5 min | Block merge |
| **E2E** | Nightly + pre-release | 15-30 min | Alert team |
| **Performance** | Weekly | 20-40 min | Alert team |
| **Security** | Weekly + on-demand | 10-20 min | Critical → block merge |

---

## Unit Testing

### Rust Backend

**Location:** `secure-stack/api-rust/src/**/*.rs` (test modules)

**Run Tests:**
```bash
cd secure-stack/api-rust

# All tests
cargo test --all

# Specific module
cargo test handlers::auth

# With output
cargo test -- --nocapture

# With backtrace
RUST_BACKTRACE=1 cargo test
```

### Current Test Coverage

#### 1. Authentication Handler Tests

**File:** `src/handlers/auth.rs` (lines 1-20 of test module)

**Test Cases:**
```
✅ register_with_valid_input
✅ register_with_invalid_username_too_short
✅ register_with_invalid_username_too_long
✅ register_with_invalid_email_format
✅ register_with_invalid_password_too_short
✅ register_with_invalid_password_too_long
✅ register_with_duplicate_username
✅ register_with_duplicate_email
✅ login_with_valid_credentials
✅ login_with_invalid_username_length
✅ login_with_invalid_password_length
✅ login_with_invalid_identifier_length
✅ login_with_nonexistent_user
✅ login_with_incorrect_password
✅ login_with_rate_limiting
✅ refresh_token_with_valid_token
✅ refresh_token_with_invalid_token
✅ refresh_token_rotation
✅ logout_with_valid_refresh_token
✅ logout_with_invalid_refresh_token
```

**Run Auth Tests Only:**
```bash
cargo test handlers::auth -- --test-threads=1
```

#### 2. Validation Module Tests

**File:** `src/handlers/validation.rs`

**Test Cases:**
```
✅ validation_error_response_format
✅ format_validation_errors_single_field
✅ format_validation_errors_multiple_fields
✅ validation_error_response_success_field_false
```

**Run Validation Tests:**
```bash
cargo test handlers::validation
```

### Writing New Tests

**Template:**
```rust
#[cfg(test)]
mod tests {
    use super::*;
    
    #[tokio::test]
    async fn test_function_name() {
        // Arrange
        let input = create_test_data();
        
        // Act
        let result = function_under_test(input).await;
        
        // Assert
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), expected_value);
    }
    
    fn create_test_data() -> TestInput {
        // Helper function to create test data
        TestInput { ... }
    }
}
```

**Add Tests to CI/CD:**
Tests automatically run on PR via `.github/workflows/security-ci.yml`

---

## Integration Testing

### Database Integration

**Verify migrations work correctly:**
```bash
# Create test database
psql -U postgres -c "CREATE DATABASE viralvine_test;"

# Run migrations
sqlx migrate run --database-url "postgresql://postgres@localhost/viralvine_test"

# Verify schema
psql -U postgres -d viralvine_test -c "\dt"

# Clean up
psql -U postgres -c "DROP DATABASE viralvine_test;"
```

### Running Integration Tests

**Rust integration tests:**
```bash
cd secure-stack/api-rust

# All integration tests (requires database)
cargo test --test '*' -- --test-threads=1

# Specific integration test
cargo test --test auth_flow
```

**Location:** `secure-stack/api-rust/tests/`

**Available Tests:**
- `auth_flow.rs` - Complete authentication flow (register → login → refresh → logout)
- `token_cleanup.rs` - Refresh token cleanup job
- `ingestion_moderation.rs` - Facebook post ingestion and moderation

**Expected Output:**
```
test result: ok. 15 passed; 0 failed; 0 ignored
```

---

## API Testing

### Using test_api_rust.js

**Quick Start:**
```bash
# Install dependencies (one time)
npm install axios chalk

# Run all API tests
API_URL=http://localhost:8080 node test_api_rust.js

# Run against staging
API_URL=https://staging-api.viralvine.com node test_api_rust.js

# Run against production
API_URL=https://api.viralvine.com node test_api_rust.js
```

### Test Suite Overview

**File:** `test_api_rust.js` (~250 lines)

**Test Categories:**

1. **Health & Status (1 test)**
   - ✅ GET /health returns 200

2. **Authentication (12 tests)**
   - ✅ Register with valid input
   - ✅ Register with invalid input (username, email, password)
   - ✅ Register duplicate username
   - ✅ Register duplicate email
   - ✅ Login with valid credentials
   - ✅ Login with invalid credentials
   - ✅ Refresh token
   - ✅ Logout

3. **Reports (8 tests)**
   - ✅ List reports (public)
   - ✅ Create report (authenticated)
   - ✅ Filter by division
   - ✅ Filter by category
   - ✅ Pagination

4. **Bulletins (6 tests)**
   - ✅ List bulletins (public)
   - ✅ Filter by status
   - ✅ Pagination

5. **Admin Endpoints (4 tests)**
   - ✅ List Facebook sources (admin)
   - ✅ Create Facebook source (admin)
   - ✅ Trigger ingestion (admin)
   - ✅ Moderate bulletin (admin)

6. **Error Handling (5 tests)**
   - ✅ 404 Not Found
   - ✅ 401 Unauthorized
   - ✅ 400 Bad Request
   - ✅ 500 Server Error (simulated)

7. **Rate Limiting (2 tests)**
   - ✅ Rate limit on 10+ failed logins
   - ✅ Rate limit recovery after time window

8. **Response Format (2 tests)**
   - ✅ Success response structure
   - ✅ Error response structure

**Total: 40+ individual test assertions**

### Test Results Example

```
API Test Suite - ViralVine Rust Backend
========================================

🧪 Health Check
  ✓ GET /health returns 200

🔐 Authentication
  ✓ Register with valid credentials
  ✓ Register with invalid email
  ✓ Register duplicate username
  ✓ Login with valid credentials
  ✓ Login with rate limiting
  ✓ Refresh token
  ✓ Logout

📋 Reports
  ✓ List reports
  ✓ Create report
  ✓ Filter by division

...

Results:
--------
Total:    40 tests
Passed:   38 ✓
Failed:   1 ✗
Skipped:  1 ⊘
Success:  95%
Duration: 8.4s

FAILED:
  ✗ POST /admin/sources/facebook returns 201
    Expected 201, got 403 (Unauthorized - token may have expired)
```

### Continuous Integration

**Tests run automatically on:**
```yaml
# .github/workflows/security-ci.yml
- Every push to main
- Every pull request
- Scheduled daily (3am UTC)
```

**To run locally before pushing:**
```bash
# In repository root
npm install axios chalk
node test_api_rust.js
# If exit code 0 → OK to push
# If exit code 1 → Fix issues before pushing
```

---

## End-to-End Testing

### Manual E2E Flow

**Complete user journey (5-10 minutes):**

```bash
# 1. Register User
curl -X POST http://localhost:8080/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "username": "testuser",
    "email": "test@viralvine.local",
    "password": "TestPassword123!"
  }'
# Expect: 201 Created

# 2. Login
curl -X POST http://localhost:8080/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "identifier": "testuser",
    "password": "TestPassword123!"
  }' | jq '.data.access_token' > /tmp/token.txt

# 3. Create Report
TOKEN=$(cat /tmp/token.txt | tr -d '"')
curl -X POST http://localhost:8080/reports \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{
    "division": "Dhaka",
    "district": "Dhaka",
    "upazila": "Banani",
    "title": "Test Report",
    "details": "This is a test report submitted via curl",
    "category": "problem"
  }'
# Expect: 201 Created

# 4. Retrieve Reports
curl http://localhost:8080/reports?limit=5

# 5. Refresh Token
curl -X POST http://localhost:8080/auth/refresh \
  -H "Content-Type: application/json" \
  -d '{
    "refresh_token": "<refresh_token_from_login>"
  }'
# Expect: 200 OK with new tokens

# 6. Logout
curl -X POST http://localhost:8080/auth/logout \
  -H "Content-Type: application/json" \
  -d '{
    "refresh_token": "<latest_refresh_token>"
  }'
# Expect: 200 OK
```

### Automated E2E Testing (Future)

**Pending implementation:**
```bash
# Using Playwright or Cypress
npm run test:e2e

# Or with Docker
docker-compose -f test/docker-compose.e2e.yml up --abort-on-container-exit
```

---

## Performance Testing

### Load Testing with `wrk`

**Installation:**
```bash
# macOS
brew install wrk

# Ubuntu
apt-get install build-essential libssl-dev git -y
git clone https://github.com/wg/wrk.git
cd wrk && make && sudo cp wrk /usr/local/bin
```

**Test API Response Time:**
```bash
# Simple test: 4 threads, 100 connections, 30 seconds
wrk -t4 -c100 -d30s --latency http://localhost:8080/health

# More intense: 8 threads, 500 connections
wrk -t8 -c500 -d30s --latency http://localhost:8080/health
```

**Expected Results:**
```
Running 30s test @ http://localhost:8080/health
  8 threads and 500 connections
  Thread Stats   Avg      Stdev     Max   +/- Stdev
    Latency     45.32ms   12.45ms 245.32ms  89.34%
    Req/Sec   1234.56    234.12   2456.00  82.10%
  Latency Distribution
     50%   42.00ms
     75%   52.00ms
     90%   65.00ms
     99%  120.00ms
  295233 requests in 30.00s, 45.23MB read
Requests/sec:  9841.10
Transfer/sec:   1.51MB
```

### Database Performance

**Query Performance Analysis:**
```bash
# Enable query logging
docker exec viralvine-postgres psql -U postgres -c "
  ALTER SYSTEM SET log_statement = 'all';
  SELECT pg_reload_conf();
"

# Run test suite
API_URL=http://localhost:8080 node test_api_rust.js

# Check slow queries
docker exec viralvine-postgres psql -U postgres -c "
  SELECT query, calls, mean_exec_time, max_exec_time
  FROM pg_stat_statements
  ORDER BY mean_exec_time DESC
  LIMIT 10;
"

# Expect: Most queries < 50ms
```

### Memory Usage

**Monitor during test:**
```bash
# Terminal 1: Run test
API_URL=http://localhost:8080 node test_api_rust.js

# Terminal 2: Watch memory
watch -n 1 'docker stats viralvine-api --no-stream | tail -1'
```

**Expected:** < 500MB for typical load

---

## Security Testing

### SQL Injection Testing

```bash
# Test with SQL injection payload
curl -X POST http://localhost:8080/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "identifier": "admin'\'' OR '1'\''=''1",
    "password": "anything"
  }'

# Should fail with validation error (not SQL error)
# Response: 400 Bad Request
# NOT: 500 or database error message
```

### XSS Testing

```bash
# Test with XSS payload in report
curl -X POST http://localhost:8080/reports \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{
    "division": "Dhaka",
    "district": "Dhaka",
    "title": "<script>alert(\"XSS\")</script>",
    "details": "Testing XSS protection",
    "category": "problem"
  }'

# Should reject with validation error
# NOT execute script in response
```

### Password Security

```bash
# Test weak password rejection
curl -X POST http://localhost:8080/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "username": "user",
    "email": "user@example.com",
    "password": "123456"  # Too short and weak
  }'

# Should return 400 with error message
# Password requirements enforced server-side
```

### Rate Limiting

```bash
# Trigger rate limiting
for i in {1..15}; do
  curl -X POST http://localhost:8080/auth/login \
    -H "Content-Type: application/json" \
    -d '{
      "identifier": "testuser",
      "password": "wrongpassword"
    }'
done

# First 10 should fail with 400 (invalid credentials)
# Attempts 11+ should fail with 429 (rate limited)
```

### Token Security

```bash
# Test with expired token
# Get old token, wait > 30 minutes, try to use

# Test with invalid token format
curl -X GET http://localhost:8080/reports \
  -H "Authorization: Bearer invalid.token.format"
# Expect: 401 Unauthorized

# Test with modified token
# Take valid token, change one character, try to use
# Expect: 401 Unauthorized (signature validation fails)
```

### CORS Testing

```bash
# Test CORS headers from different origin
curl -X OPTIONS http://localhost:8080/health \
  -H "Origin: https://evil.com" \
  -v

# Should:
# ✗ NOT allow requests from arbitrary origins
# ✓ Allow requests from configured domains only
```

---

## Manual Testing

### Checklist for Each Release

#### Pre-Release Testing (1 hour)

- **[ ] User Registration**
  - [ ] Register with valid data → success
  - [ ] Register with duplicate username → 409 error
  - [ ] Register with invalid email → validation error
  - [ ] Register with short password → validation error

- **[ ] User Login**
  - [ ] Login with correct credentials → tokens returned
  - [ ] Login with wrong password → error + rate limit tracking
  - [ ] Login 10 times with wrong password → 429 after 10th attempt
  - [ ] Wait 15+ minutes → rate limit cleared, can login again

- **[ ] Reports**
  - [ ] Create report (authenticated) → success
  - [ ] Create report with invalid division → validation error
  - [ ] List reports (public) → works without authentication
  - [ ] Filter by division → returns matching reports only
  - [ ] Filter by category → returns only "problem" or "positive"

- **[ ] Token Refresh**
  - [ ] Use refresh token → new access token returned
  - [ ] Old access token still valid for 1 hour
  - [ ] Refresh token rotates on each refresh
  - [ ] Using old refresh token → fails

- **[ ] Logout**
  - [ ] Logout with valid refresh token → success
  - [ ] Using token after logout → fails

#### Regression Testing (30 minutes)

- **[ ] Previous features still work**
  - [ ] All unit tests pass locally
  - [ ] All API tests pass
  - [ ] Database migrations applied without errors
  - [ ] No breaking changes to API contract

#### Browser Testing (20 minutes)

Using staging environment at `https://staging.viralvine.com`

- **[ ] Chrome (latest)**
- **[ ] Firefox (latest)**
- **[ ] Safari (latest)**
- **[ ] Mobile Safari (iOS)** - if applicable
- **[ ] Chrome Mobile (Android)** - if applicable

---

## Test Metrics & Reporting

### Metrics to Track

```bash
# Test Coverage Dashboard
┌──────────────────────────────────────┐
│ Component          │ Coverage  │ Δ   │
├──────────────────────────────────────┤
│ Auth Handlers      │ 85% ✓     │ +5% │
│ Validation Module  │ 100% ✓    │ —   │
│ Report Handlers    │ 40% ⚠️    │ —   │
│ Bulletin Handlers  │ 35% ⚠️    │ —   │
│ Database Ops       │ 100% ✓    │ —   │
│ API Integration    │ 100% ✓    │ —   │
├──────────────────────────────────────┤
│ Average            │ 76.7% → Goal: 80% │
└──────────────────────────────────────┘
```

### Weekly Test Report Template

**Create as GitHub Issue:**

```markdown
## Weekly Test Report - Week of March 13, 2026

### Summary
- Total Tests: 200+
- Passed: 198 (99%)
- Failed: 2 (1%)
- Coverage: 76.7%

### Test Results by Category
- Unit Tests: 89 passed, 0 failed
- Integration Tests: 51 passed, 2 failed
- API Tests: 40+ passed, 0 failed
- Performance: All within SLA

### Failed Tests
1. [Test Name] - Reason
2. [Test Name] - Reason

### Coverage Improvements Needed
- [ ] Report Handler Tests (40% → 70%)
- [ ] Bulletin Handler Tests (35% → 70%)
- [ ] E2E Test Scenarios (0% → 50%)

### Performance Metrics
- API Response (p99): 85ms
- Database Query (avg): 32ms
- Rate Limiting Effectiveness: 100%

### Recommendations
1. Add tests for bulletin moderation flow
2. Optimize slow report list query
3. Configure E2E test environment

### Sign-off
- [ ] QA Lead: ___________
- [ ] Tech Lead: ___________
```

### Setting Up Metrics Dashboard

**Pull metrics from CI/CD:**
```bash
# Extract from GitHub Actions logs
gh run view <run-id> --json jobs

# Parse test results
cat test-results.json | jq '.summary'

# Store in metrics database
curl -X POST http://metrics.internal:8086/write \
  -d "test_coverage,component=auth coverage=85"
```

---

## Continuous Integration

### CI/CD Pipeline Status

**View at:** `https://github.com/your-org/viralvine/actions`

**Required Checks** (must pass before merge):
1. ✅ Rust backend security scan
2. ✅ Rust backend tests
3. ✅ Rust clippy linter
4. ✅ Next.js tests
5. ✅ Mobile Expo validation
6. ✅ CodeQL security scan
7. ✅ Gitleaks secret detection

### Running CI Checks Locally

**Before pushing:**
```bash
# Run all checks that CI runs
cd secure-stack/api-rust
cargo test --all
cargo fmt --check
cargo clippy -- -D warnings

cd ../web-next
npm test
npm run lint

cd ..
pre-commit run --all-files
```

---

## Test Data Management

### Creating Test Data

**SQL seed data:**
```sql
-- Insert test users
INSERT INTO users (username, email, password_hash) VALUES
  ('testuser1', 'test1@example.com', '...hashed...'),
  ('testuser2', 'test2@example.com', '...hashed...');

-- Insert test reports
INSERT INTO reports (division, district, title, details, category, status) VALUES
  ('Dhaka', 'Dhaka', 'Test Report 1', 'Details...', 'problem', 'approved'),
  ('Dhaka', 'Dhaka', 'Test Report 2', 'Details...', 'positive', 'approved');

-- Run:
# psql -U postgres -d viralvine < test_seed.sql
```

### Cleaning Up Test Data

```bash
# After tests, reset database
docker exec viralvine-postgres psql -U postgres -d viralvine << EOF
TRUNCATE TABLE users, audit_logs, reports, bulletins CASCADE;
RESTART IDENTITY;
EOF
```

---

## Troubleshooting Failed Tests

### Test Timeout (> 30 seconds)

```bash
# Increase timeout in test file
// Before
test('slow_operation', () => { ... }, 5000);

// After
test('slow_operation', () => { ... }, 15000);

# Or check what's slow
time cargo test slow_operation
```

### Database Connection Refused

```bash
# Verify database running
docker-compose ps postgres

# If not running
docker-compose up -d postgres

# Check logs
docker-compose logs postgres

# Connection string correct?
echo $DATABASE_URL
# Should be: postgres://user:password@localhost:5432/viralvine
```

### Port Already in Use

```bash
# Find process using port
lsof -i :8080

# Kill it
kill -9 <pid>

# Or use different port
PORT=9090 cargo run
```

### Flaky Tests

Tests that pass sometimes but fail others (usually timing issues):

```bash
# Run test multiple times
for i in {1..10}; do
  cargo test auth_flow || echo "Failed on iteration $i"
done

# If fails inconsistently:
# 1. Add explicit waits/timeouts
# 2. Check for race conditions
# 3. Check system load
```

---

## Resources

- [Rust Testing Documentation](https://doc.rust-lang.org/book/ch11-00-testing.html)
- [Jest Documentation](https://jestjs.io/)
- [Axum Framework Testing](https://github.com/tokio-rs/axum/tree/main/examples)
- Test files: `secure-stack/api-rust/tests/`, `secure-stack/api-rust/src/handlers/auth.rs`
- API test runner: `test_api_rust.js`

---

**Last Updated:** March 13, 2026
**Version:** 1.0.0
**Status:** Ready for Production ✅
