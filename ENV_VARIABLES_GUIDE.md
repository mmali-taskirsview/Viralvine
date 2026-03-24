# ViralVine Environment Variables Reference Guide

**Last Updated:** March 18, 2026  
**Scope:** Kubernetes deployment environment variables  
**Target:** DevOps, Platform Engineers, Operations

---

## Overview

This guide documents all environment variables used across ViralVine services in Kubernetes deployment. Variables are organized by service, with security classification, type, validation rules, and recommended values for different environments.

**Legend:**
- 🔒 **SECRET** - Sensitive; must be stored in Kubernetes Secrets
- 🔑 **CONFIG** - Non-sensitive; can be in ConfigMaps
- ⚠️ **CRITICAL** - Affects system behavior; requires careful tuning
- 📊 **OBSERVABILITY** - Logging, monitoring, debugging
- ⚡ **PERFORMANCE** - Affects response times, throughput

---

## API Service (Rust/Actix-Web)

### Authentication & Authorization

#### `JWT_SECRET_KEY` 🔒 ⚠️
**Type:** String (base64-encoded)  
**Required:** Yes  
**Length:** Minimum 32 bytes (256 bits)  
**Source:** Kubernetes Secret  
**Purpose:** Sign and verify JWT tokens

**Generation:**
```bash
# Generate secure random key
openssl rand -base64 32
```

**Example Values:**
```
Dev:    "your-dev-key-base64-encoded-32-chars"
Staging: <random-32-bytes-base64>
Prod:    <random-32-bytes-base64-rotated-monthly>
```

**Rotation:** ✅ Recommended monthly in production  
**Failure Impact:** All JWT tokens become invalid; users must re-login

---

#### `JWT_EXPIRY_HOURS` 🔑 ⚠️
**Type:** Integer  
**Required:** Yes  
**Default:** 24  
**Valid Range:** 1-720 (1 hour to 30 days)  
**Source:** ConfigMap  
**Purpose:** JWT token lifetime

**Recommended Values:**
```yaml
Dev:      24      # 1 day (easy testing)
Staging:  24      # 1 day
Prod:     24      # 1 day (balance security/UX)
```

**Considerations:**
- Shorter = higher security (less token reuse)
- Longer = better UX (fewer re-authentication prompts)
- Refresh tokens provide extended sessions without long-lived access tokens

**Failure Impact:** Tokens expire prematurely or never expire

---

#### `JWT_REFRESH_EXPIRY_HOURS` 🔑 ⚠️
**Type:** Integer  
**Required:** Yes  
**Default:** 720 (30 days)  
**Valid Range:** 24-2160 (1-90 days)  
**Source:** ConfigMap  
**Purpose:** Refresh token lifetime

**Recommended Values:**
```yaml
Dev:      720     # 30 days
Staging:  720     # 30 days
Prod:     720     # 30 days (explicit user logout needed after)
```

---

#### `ADMIN_EMAIL` 🔒
**Type:** String (email format)  
**Required:** Yes (for initial admin creation)  
**Source:** Kubernetes Secret  
**Purpose:** Bootstrap admin user email

**Format:** `admin@example.com`  
**Validation:** Must be valid email format

**Initial Setup Only:**
```yaml
# Set once during deployment
# Used by bootstrap-admin job to create first admin account
metadata:
  name: viralvine-secrets
stringData:
  ADMIN_EMAIL: "admin@viralvine.app"
  ADMIN_PASSWORD: "<strong-password-32-chars>"
```

---

#### `ADMIN_PASSWORD` 🔒 ⚠️
**Type:** String (raw)  
**Required:** Yes (for initial admin creation)  
**Minimum Length:** 12 characters  
**Recommended Length:** 32 characters  
**Source:** Kubernetes Secret  
**Purpose:** Bootstrap admin password

**Requirements:**
- At least 1 uppercase letter
- At least 1 lowercase letter
- At least 1 number
- At least 1 special character (!@#$%^&*)

**Rotation After First Login:**
```bash
# After admin logs in, change password via web UI
# Then delete secret reference to prevent reuse
```

---

### Database Configuration

#### `DATABASE_URL` 🔒 ⚠️
**Type:** Connection String (PostgreSQL URI)  
**Required:** Yes  
**Source:** Kubernetes Secret  
**Purpose:** PostgreSQL connection string with credentials

**Format:**
```
postgresql://username:password@host:port/database?sslmode=require&application_name=viralvine-api
```

**Components:**
| Component | Example | Notes |
|-----------|---------|-------|
| Protocol | `postgresql://` | Use ssl for prod |
| Username | `viralvine_api` | Dedicated service user |
| Password | `<secret>` | From Secret, 32+ chars |
| Host | `viralvine-db.viralvine.svc.cluster.local` | K8s service DNS |
| Port | `5432` | PostgreSQL default |
| Database | `viralvine_db` | Must exist |
| Options | `sslmode=require` | Force SSL in production |

**Environment-Specific:**
```yaml
Dev:      postgresql://dev_user:dev_pass@localhost:5432/viralvine_dev?sslmode=disable
Staging:  postgresql://stage_user:secret@viralvine-db-staging:5432/viralvine_stage?sslmode=require
Prod:     postgresql://prod_user:secret@viralvine-db.viralvine.svc:5432/viralvine_db?sslmode=require&ssl_cert=...
```

**Connection Pooling:**
- Pool size: Controlled by `DATABASE_POOL_SIZE`
- Max lifetime: 30 minutes
- Idle timeout: 10 minutes

**Failure Impact:** API cannot start; all database operations fail

---

#### `DATABASE_POOL_SIZE` 🔑 ⚠️ ⚡
**Type:** Integer  
**Required:** Yes  
**Default:** 20  
**Valid Range:** 5-100  
**Source:** ConfigMap  
**Purpose:** Maximum database connections per API instance

**Formula:**
```
Total DB Connections = DATABASE_POOL_SIZE × NUMBER_OF_REPLICAS
Max PostgreSQL Connections = 100 (typical)

Example:
- DATABASE_POOL_SIZE: 20
- API Replicas: 3
- Total Used: 60 connections
- Headroom: 40 connections for maintenance/backups
```

**Recommended Values:**
```yaml
Dev:      10      # Single instance dev
Staging:  20      # 2 replicas × 20 = 40 connections
Prod:     15      # 3 replicas × 15 = 45 connections (conservative)
```

**Tuning:**
- Too low: "connection pool exhausted" errors under load
- Too high: Database memory exhaustion
- Monitor: Check `postgres_stat_activity` with `SELECT count(*)` of active connections

**Failure Impact:** "Connection pool exhausted" errors during traffic spikes

---

#### `DATABASE_TIMEOUT_SECONDS` 🔑 ⚡
**Type:** Integer  
**Required:** No  
**Default:** 30  
**Valid Range:** 5-120  
**Source:** ConfigMap  
**Purpose:** Query timeout after which operations are cancelled

**Recommended Values:**
```yaml
Dev:      30      # Generous for local debugging
Staging:  15      # Realistic production testing
Prod:     10      # Aggressive; prevents hanging queries
```

---

#### `DATABASE_SSL_MODE` 🔑 ⚠️
**Type:** Enum: `disable|allow|prefer|require|verify-ca|verify-full`  
**Required:** No  
**Default:** `require` (for production)  
**Source:** ConfigMap  
**Purpose:** PostgreSQL SSL connection mode

**Recommended:**
```yaml
Dev:      disable        # Development databases without SSL
Staging:  require        # Staging enforces SSL
Prod:     verify-full    # Prod: verify cert + hostname
```

---

### Logging & Observability

#### `RUST_LOG` 🔑 📊 ⚠️
**Type:** log4rs-style filter specification  
**Required:** No  
**Default:** `info`  
**Source:** ConfigMap  
**Purpose:** Control logging verbosity and module filtering

**Syntax:**
```
module::path=level,other::module=different_level
```

**Log Levels (debug to production):**
```
trace   > debug > info > warn > error
```

**Examples:**

```yaml
# Dev: Verbose for debugging
Dev: "trace,actix_web=debug,sqlx=debug,viralvine=trace"

# Staging: Detailed app logs, info-level framework
Staging: "debug,actix_web=info,sqlx=warn,viralvine=debug"

# Prod: Only important events
Prod: "info,actix_web=warn,sqlx=warn,viralvine=info,error"
```

**Module Reference:**
| Module | Purpose | Recommended |
|--------|---------|-------------|
| `actix_web` | HTTP framework logs | `warn` in prod |
| `sqlx` | Database queries | `warn` in prod |
| `viralvine` | Application code | `info` in prod |
| `viralvine::handlers` | API handlers | `debug` in staging |
| `viralvine::auth` | Authentication events | `info` (always log) |
| `viralvine::moderation` | Moderation actions | `info` (always log) |

**Performance Impact:**
- `trace`: 10-15% performance overhead
- `debug`: 3-5% overhead
- `info`: <1% overhead
- Production should use `info` or higher

**Log Volume (per 1M requests):**
```
trace: ~50GB logs
debug: ~10GB logs
info: ~500MB logs
warn: ~50MB logs
```

---

#### `LOG_FORMAT` 🔑 📊
**Type:** Enum: `json|text|compact`  
**Required:** No  
**Default:** `json` (for Kubernetes)  
**Source:** ConfigMap  
**Purpose:** Log output format

**Options:**
```yaml
json:    Structured logs (best for ELK/Splunk)
text:    Human-readable (development)
compact: Minimal format (bandwidth-conscious)
```

**Example JSON output:**
```json
{
  "timestamp": "2026-03-18T16:00:00.123Z",
  "level": "INFO",
  "target": "viralvine::handlers::reports",
  "message": "Report created",
  "report_id": 12345,
  "user_id": 42,
  "duration_ms": 145
}
```

---

#### `LOG_LEVEL_OVERRIDE` 🔑 📊
**Type:** JSON object (optional per-endpoint overrides)  
**Required:** No  
**Source:** ConfigMap or Secret  
**Purpose:** Temporarily override logging for specific endpoints

**Example:**
```json
{
  "/api/health": "error",
  "/api/moderation": "debug",
  "/api/analytics": "debug"
}
```

---

### Business Logic Configuration

#### `CORS_ORIGINS` 🔑 ⚠️
**Type:** Comma-separated list of URLs  
**Required:** Yes  
**Default:** `https://viralvine.app`  
**Source:** ConfigMap  
**Purpose:** Allowed CORS origins for browser requests

**Format:**
```
https://example.com,https://api.example.com,https://*.example.com
```

**Examples:**
```yaml
Dev:      "http://localhost:3000,http://localhost:3002,http://127.0.0.1:*"

Staging:  "https://staging.viralvine.app,https://api-staging.viralvine.app"

Prod:     "https://viralvine.app,https://www.viralvine.app,https://admin.viralvine.app,https://api.viralvine.app"
```

**Failure Impact:** Browser requests from non-allowed origins blocked

---

#### `MODERATION_AUTO_APPROVE_THRESHOLD` 🔑 ⚠️
**Type:** Float (0-100)  
**Required:** No  
**Default:** 20  
**Source:** ConfigMap  
**Purpose:** Risk score threshold for auto-approval of positive reports

**Logic:**
```
IF risk_score < MODERATION_AUTO_APPROVE_THRESHOLD THEN
  status = "approved"
  manual_review = false
ELSE
  status = "pending"
  manual_review = true
END
```

**Examples:**
```yaml
Dev:      0       # Disable auto-approval in dev
Staging:  15      # Conservative threshold for testing
Prod:     20      # Auto-approve low-risk positive reports
```

**Impact on SLA:**
- Lower threshold = fewer manual reviews (faster, less moderation load)
- Higher threshold = more safety (fewer false positives)

---

#### `ANALYTICS_REFRESH_INTERVAL_SECONDS` 🔑 ⚡
**Type:** Integer  
**Required:** No  
**Default:** 300 (5 minutes)  
**Valid Range:** 60-3600 (1-60 minutes)  
**Source:** ConfigMap  
**Purpose:** Frequency of analytics data aggregation

**Recommended Values:**
```yaml
Dev:      300     # 5 minutes (quick feedback)
Staging:  300     # 5 minutes
Prod:     600     # 10 minutes (reduce database load)
```

**Performance Trade-off:**
- Frequent refresh: More up-to-date analytics, higher database load
- Infrequent refresh: Stale analytics, lower database load

---

#### `REPORT_TIMEZONE` 🔑
**Type:** IANA timezone identifier  
**Required:** Yes  
**Default:** `Asia/Dhaka`  
**Source:** ConfigMap  
**Purpose:** Timezone for report timestamps and daily cutoff

**Format:** `Area/Location` (e.g., `Asia/Dhaka`, `UTC`, `America/New_York`)

**Supported Values:**
```yaml
Asia/Dhaka           # Bangladesh
Asia/Kolkata         # India
Asia/Bangkok         # Southeast Asia
UTC                  # Universal
```

**Impact:**
- Daily cutoff for "today" queries
- Report display timestamps
- Scheduled job execution times

---

#### `ENABLE_ADMIN_FEATURES` 🔑 ⚠️
**Type:** Boolean: `true|false`  
**Required:** No  
**Default:** `false`  
**Source:** ConfigMap  
**Purpose:** Enable/disable admin-only API endpoints

**Recommended:**
```yaml
Dev:      true       # Enable all features locally
Staging:  true       # Full testing
Prod:     false      # Disable in API; use admin service
```

**Impact:** If `false`, admin endpoints return 403 Forbidden

---

#### `FACEBOOK_INGESTION_ENABLED` 🔑 ⚠️
**Type:** Boolean  
**Required:** No  
**Default:** `true`  
**Source:** ConfigMap  
**Purpose:** Enable/disable Facebook data ingestion pipeline

**Recommended:**
```yaml
Dev:      true       # Test integration
Staging:  true       # Full integration testing
Prod:     true       # Live ingestion
```

---

### External Services Integration

#### `AWS_ACCESS_KEY_ID` 🔒 ⚠️
**Type:** String (AWS credential)  
**Required:** Conditional (if S3 backups enabled)  
**Source:** Kubernetes Secret  
**Purpose:** AWS authentication for S3 backup uploads

**Generation:**
```bash
# Create IAM user in AWS Console
# Generate access key
# Assign S3:PutObject, S3:GetObject permissions
```

**Associated Policy** (IAM):
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:ListBucket"],
      "Resource": ["arn:aws:s3:::viralvine-backups/*"]
    }
  ]
}
```

---

#### `AWS_SECRET_ACCESS_KEY` 🔒 ⚠️
**Type:** String (AWS credential)  
**Required:** Conditional (if S3 backups enabled)  
**Source:** Kubernetes Secret  
**Purpose:** AWS secret key for S3 authentication

**Characteristics:**
- 40 characters, base64-encoded
- Must be kept secret
- Rotate every 90 days

---

#### `AWS_REGION` 🔑
**Type:** String (AWS region code)  
**Required:** No  
**Default:** `us-east-1`  
**Source:** ConfigMap  
**Purpose:** AWS region for S3 bucket

**Examples:**
```yaml
Dev:      us-east-1
Staging:  us-east-1
Prod:     ap-southeast-1  # Closer to Bangladesh
```

---

#### `S3_BUCKET_NAME` 🔑 ⚠️
**Type:** String (S3 bucket name)  
**Required:** Conditional (if S3 backups enabled)  
**Source:** ConfigMap  
**Purpose:** S3 bucket for backup storage

**Format:** Lowercase, 3-63 characters, no underscores

**Examples:**
```yaml
Dev:      viralvine-backups-dev
Staging:  viralvine-backups-staging
Prod:     viralvine-backups-prod
```

**Pre-requisite:**
```bash
# Bucket must be created first
aws s3 mb s3://viralvine-backups-prod --region ap-southeast-1
aws s3api put-bucket-versioning --bucket viralvine-backups-prod --versioning-configuration Status=Enabled
```

---

### Security & SSL

#### `SSL_CERT_PATH` 🔑 ⚠️
**Type:** File path  
**Required:** No (handled by cert-manager in K8s)  
**Default:** `/etc/ssl/certs/viralvine.crt`  
**Source:** ConfigMap  
**Purpose:** Path to SSL certificate file

**In Kubernetes:**
```yaml
# Handled by cert-manager
# Certificate automatically mounted to pod
volumeMounts:
  - name: tls-cert
    mountPath: /etc/ssl/certs/
```

---

#### `SSL_KEY_PATH` 🔑 ⚠️
**Type:** File path  
**Required:** No (handled by cert-manager in K8s)  
**Default:** `/etc/ssl/private/viralvine.key`  
**Source:** ConfigMap  
**Purpose:** Path to SSL private key file

---

### Performance Tuning

#### `REQUEST_TIMEOUT_SECONDS` 🔑 ⚡ ⚠️
**Type:** Integer  
**Required:** No  
**Default:** 60  
**Valid Range:** 10-300  
**Source:** ConfigMap  
**Purpose:** HTTP request timeout

**Recommended:**
```yaml
Dev:      60      # Generous for debugging
Staging:  30      # Realistic
Prod:     20      # Aggressive; prevents zombie requests
```

---

#### `MAX_REQUEST_BODY_SIZE_MB` 🔑 ⚡
**Type:** Integer  
**Required:** No  
**Default:** 10  
**Valid Range:** 1-100  
**Source:** ConfigMap  
**Purpose:** Maximum HTTP request body size

**Use Cases:**
- File uploads (photos, documents)
- Batch operations

**Recommended:**
```yaml
Dev:      100     # Allow large uploads for testing
Staging:  50      # Realistic limit
Prod:     10      # Conservative; prevent abuse
```

---

#### `QUERY_CACHE_TTL_SECONDS` 🔑 ⚡
**Type:** Integer  
**Required:** No  
**Default:** 300  
**Valid Range:** 0-3600  
**Source:** ConfigMap  
**Purpose:** Cache timeout for frequent analytics queries

**Queries Cached:**
- `/api/analytics/daily` (5-minute stale okay)
- `/api/analytics/divisions` (5-minute stale okay)
- `/api/reports` with filters (3-minute stale)

**Recommended:**
```yaml
Dev:      0       # Disable cache in dev
Staging:  300     # 5 minutes
Prod:     600     # 10 minutes (balance freshness/load)
```

**Performance Impact:**
- Cache hits: <50ms response time
- Cache misses: 500ms+ response time

---

## Frontend Service (Next.js)

### Application Configuration

#### `NEXT_PUBLIC_API_URL` 🔑
**Type:** URL  
**Required:** Yes  
**Source:** ConfigMap (built into image)  
**Purpose:** API endpoint URL for frontend requests

**Examples:**
```yaml
Dev:      http://localhost:3002
Staging:  https://api-staging.viralvine.app
Prod:     https://api.viralvine.app
```

**Build-time Note:** This is set during Docker build, embedded in image

---

#### `NEXT_PUBLIC_APP_NAME` 🔑
**Type:** String  
**Required:** No  
**Default:** `ViralVine`  
**Source:** ConfigMap  
**Purpose:** Application display name

---

#### `NEXT_PUBLIC_ANALYTICS_ID` 🔑
**Type:** String (Google Analytics 4 tracking ID)  
**Required:** No  
**Source:** ConfigMap  
**Purpose:** Analytics tracking identifier

**Format:** `G-XXXXXXXXXX`

---

#### `NEXT_PUBLIC_SENTRY_ENV` 🔑 📊
**Type:** String: `development|staging|production`  
**Required:** No  
**Source:** ConfigMap  
**Purpose:** Sentry error tracking environment

**Recommended:**
```yaml
Dev:      development
Staging:  staging
Prod:     production
```

---

## Database Service (PostgreSQL)

### Configuration Constants

#### `POSTGRES_DB` 🔑 ⚠️
**Type:** String  
**Required:** Yes  
**Default:** `viralvine_db`  
**Source:** ConfigMap  
**Purpose:** Initial database name

**Recommended:**
```yaml
Dev:      viralvine_dev
Staging:  viralvine_stage
Prod:     viralvine_db
```

---

#### `POSTGRES_USER` 🔒 ⚠️
**Type:** String  
**Required:** Yes  
**Default:** `postgres` (never use)  
**Source:** Secret  
**Purpose:** PostgreSQL superuser name

**Best Practice:**
```yaml
Dev:      dev_user
Staging:  stage_user
Prod:     prod_user
```

---

#### `POSTGRES_PASSWORD` 🔒 ⚠️ ⚠️
**Type:** String  
**Required:** Yes  
**Minimum Length:** 32 characters  
**Source:** Secret  
**Purpose:** PostgreSQL superuser password

**Requirements:**
- 32+ random characters
- Mix of uppercase, lowercase, numbers, special chars
- Rotate every 90 days

**Generation:**
```bash
openssl rand -base64 32
```

---

#### `POSTGRES_INITDB_ARGS` 🔑
**Type:** String (PostgreSQL arguments)  
**Required:** No  
**Source:** ConfigMap  
**Purpose:** Initial database setup arguments

**Examples:**
```yaml
Dev:      "-c shared_buffers=256MB -c max_connections=50"
Staging:  "-c shared_buffers=1GB -c max_connections=100"
Prod:     "-c shared_buffers=4GB -c max_connections=100"
```

---

#### `POSTGRES_SHARED_BUFFERS` 🔑 ⚡ ⚠️
**Type:** String (memory size: MB, GB)  
**Required:** No  
**Default:** `256MB`  
**Source:** ConfigMap  
**Purpose:** Shared memory buffer for database caching

**Recommended:**
```yaml
Dev:      256MB    # Minimal
Staging:  1GB      # ~25% of RAM
Prod:     4GB      # ~25% of 16GB RAM
```

**Formula:** 25% of total available RAM, max 40%

---

#### `POSTGRES_EFFECTIVE_CACHE_SIZE` 🔑 ⚡
**Type:** String (memory size)  
**Required:** No  
**Default:** `1GB`  
**Source:** ConfigMap  
**Purpose:** Planner estimate of available cache memory

**Recommended:**
```yaml
Dev:      1GB      # Minimal
Staging:  6GB      # ~75% of 8GB available
Prod:     12GB     # ~75% of 16GB available
```

**Formula:** 50-75% of total available RAM

---

## Caching Service (Redis)

### Configuration

#### `REDIS_PASSWORD` 🔒 ⚠️
**Type:** String  
**Required:** Yes (for security)  
**Minimum Length:** 32 characters  
**Source:** Secret  
**Purpose:** Redis authentication password

**Generation:**
```bash
openssl rand -base64 32
```

---

#### `REDIS_MAXMEMORY` 🔑 ⚡ ⚠️
**Type:** String (memory size)  
**Required:** No  
**Default:** `1gb`  
**Source:** ConfigMap  
**Purpose:** Maximum memory Redis can use

**Recommended:**
```yaml
Dev:      256mb    # Small cache
Staging:  512mb    # Moderate cache
Prod:     1gb      # 1GB cache
```

**Eviction Policy:** `allkeys-lru` (least recently used)

---

#### `REDIS_MAXMEMORY_POLICY` 🔑 ⚠️
**Type:** String: `noeviction|allkeys-lru|volatile-lru|allkeys-random|etc`  
**Required:** No  
**Default:** `allkeys-lru`  
**Source:** ConfigMap  
**Purpose:** Behavior when max memory reached

**Options:**
```yaml
allkeys-lru:           Remove least recently used keys (recommended)
volatile-lru:          Remove LRU among keys with TTL
allkeys-random:        Remove random keys
volatile-random:       Remove random keys with TTL
noeviction:            Return error (default, not recommended)
```

---

## Monitoring Service (Prometheus)

### Collection Configuration

#### `PROMETHEUS_SCRAPE_INTERVAL` 🔑 📊
**Type:** String (duration: s, m, h)  
**Required:** No  
**Default:** `15s`  
**Source:** ConfigMap  
**Purpose:** How often Prometheus scrapes metrics

**Recommended:**
```yaml
Dev:      30s      # Less frequent
Staging:  15s      # Standard
Prod:     15s      # High fidelity
```

**Storage Impact:**
```
15s interval: ~40KB per hour per target
30s interval: ~20KB per hour per target
```

---

#### `PROMETHEUS_RETENTION` 🔑 📊 ⚡
**Type:** String (duration)  
**Required:** No  
**Default:** `30d` (30 days)  
**Source:** ConfigMap  
**Purpose:** How long to retain metrics

**Recommended:**
```yaml
Dev:      7d       # Short retention (small storage)
Staging:  30d      # Month of history
Prod:     30d      # Month of history (balance/storage)
```

**Storage Calculation:**
```
30d retention @ 15s scrape @ 100 targets with 50 metrics each:
= 100 targets × 50 metrics × 4 bytes × (30 × 24 × 3600 / 15)
= 100 × 50 × 4 × 172,800
≈ 3.5GB per 30 days
```

---

## Alert Configuration (Alertmanager)

### Routing & Notification

#### `ALERTMANAGER_SLACK_WEBHOOK` 🔒
**Type:** URL (Slack webhook)  
**Required:** Conditional (if Slack integration enabled)  
**Source:** Secret  
**Purpose:** Slack channel webhook for alert notifications

**Format:** `https://hooks.slack.com/services/...`

**Setup:**
```bash
# Get webhook from Slack API
# Store in Secret
kubectl create secret generic alertmanager-slack \
  --from-literal=webhook_url=https://hooks.slack.com/services/...
```

---

#### `ALERTMANAGER_PAGERDUTY_KEY` 🔒
**Type:** String (PagerDuty API key)  
**Required:** Conditional (if PagerDuty enabled)  
**Source:** Secret  
**Purpose:** PagerDuty integration key

**Integration Type:** Events v2 API

---

#### `ALERT_CRITICAL_SLACK_CHANNEL` 🔑
**Type:** String (Slack channel name)  
**Required:** No  
**Default:** `#alerts-critical`  
**Source:** ConfigMap  
**Purpose:** Critical alert target channel

---

#### `ALERT_WARNING_SLACK_CHANNEL` 🔑
**Type:** String  
**Required:** No  
**Default:** `#alerts-warning`  
**Source:** ConfigMap  
**Purpose:** Warning alert target channel

---

## Environment-Specific Presets

### Development Environment

```yaml
# ConfigMap
apiVersion: v1
kind: ConfigMap
metadata:
  name: viralvine-config-dev
data:
  RUST_LOG: "trace,actix_web=debug,sqlx=debug"
  DATABASE_POOL_SIZE: "10"
  JWT_EXPIRY_HOURS: "24"
  MODERATION_AUTO_APPROVE_THRESHOLD: "0"
  CORS_ORIGINS: "http://localhost:3000,http://localhost:3002"
  ANALYTICS_REFRESH_INTERVAL_SECONDS: "300"
  REPORT_TIMEZONE: "Asia/Dhaka"
  ENABLE_ADMIN_FEATURES: "true"
  AWS_REGION: "us-east-1"
  LOG_FORMAT: "text"
```

### Staging Environment

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: viralvine-config-staging
data:
  RUST_LOG: "debug,actix_web=info,sqlx=warn"
  DATABASE_POOL_SIZE: "20"
  JWT_EXPIRY_HOURS: "24"
  MODERATION_AUTO_APPROVE_THRESHOLD: "15"
  CORS_ORIGINS: "https://staging.viralvine.app,https://api-staging.viralvine.app"
  ANALYTICS_REFRESH_INTERVAL_SECONDS: "300"
  REPORT_TIMEZONE: "Asia/Dhaka"
  ENABLE_ADMIN_FEATURES: "true"
  AWS_REGION: "ap-southeast-1"
  LOG_FORMAT: "json"
  REQUEST_TIMEOUT_SECONDS: "30"
```

### Production Environment

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: viralvine-config-prod
data:
  RUST_LOG: "info,actix_web=warn,sqlx=warn,viralvine=info"
  DATABASE_POOL_SIZE: "15"
  JWT_EXPIRY_HOURS: "24"
  MODERATION_AUTO_APPROVE_THRESHOLD: "20"
  CORS_ORIGINS: "https://viralvine.app,https://www.viralvine.app,https://admin.viralvine.app,https://api.viralvine.app"
  ANALYTICS_REFRESH_INTERVAL_SECONDS: "600"
  REPORT_TIMEZONE: "Asia/Dhaka"
  ENABLE_ADMIN_FEATURES: "false"
  AWS_REGION: "ap-southeast-1"
  LOG_FORMAT: "json"
  REQUEST_TIMEOUT_SECONDS: "20"
  MAX_REQUEST_BODY_SIZE_MB: "10"
  QUERY_CACHE_TTL_SECONDS: "600"
  POSTGRES_SHARED_BUFFERS: "4GB"
  POSTGRES_EFFECTIVE_CACHE_SIZE: "12GB"
  REDIS_MAXMEMORY: "1gb"
  PROMETHEUS_RETENTION: "30d"
```

---

## Variable Validation & Syntax

### Environment Variable Naming Convention

```
SERVICE_FEATURE_SETTING
  ↑        ↑       ↑
  |        |       └─ Specific setting
  |        └────────── Feature area
  └────────────────── Service name (optional)

Examples:
- RUST_LOG (Rust logging)
- DATABASE_POOL_SIZE (Database feature)
- JWT_EXPIRY_HOURS (Authentication setting)
- MODERATION_AUTO_APPROVE_THRESHOLD (Moderation setting)
```

### Type Validation Rules

**Integer:**
```regex
^\d+$
```

**Float:**
```regex
^\d+(\.\d+)?$
```

**URL:**
```regex
^https?://[a-zA-Z0-9.]+(:\d+)?(/[^?#]*)?(\?[^#]*)?(#.*)?$
```

**Email:**
```regex
^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$
```

**Comma-separated list:**
```regex
^[^,]+(\s*,\s*[^,]+)*$
```

---

## Troubleshooting Guide

| Symptom | Likely Variable | Solution |
|---------|-----------------|----------|
| `Connection pool exhausted` | `DATABASE_POOL_SIZE` too low | Increase to 20-25 |
| `Auth tokens not working` | `JWT_SECRET_KEY` mismatch | Regenerate and redeploy |
| `CORS errors in browser` | `CORS_ORIGINS` missing domain | Add frontend domain |
| `Slow queries` | `DATABASE_POOL_SIZE`, `POSTGRES_SHARED_BUFFERS` | Increase both |
| `Memory exhaustion on API` | `LOG_LEVEL` set to trace | Reduce to info |
| `Redis evictions in logs` | `REDIS_MAXMEMORY` too small | Increase to 1GB |
| `Stale analytics data` | `ANALYTICS_REFRESH_INTERVAL_SECONDS` | Decrease value (e.g., 300s) |
| `Certificate renewal failing` | `SSL_CERT_PATH` incorrect | Verify cert-manager setup |

---

## Checklist: Before Deploying

**Security:**
- [ ] All secrets use strong passwords (32+ chars, mixed case & symbols)
- [ ] `JWT_SECRET_KEY` is unique per environment
- [ ] `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` have minimal IAM permissions
- [ ] `DATABASE_PASSWORD` doesn't match any other password

**Performance:**
- [ ] `DATABASE_POOL_SIZE` accounts for replica count
- [ ] `RUST_LOG` set to `info` or higher in production
- [ ] `QUERY_CACHE_TTL_SECONDS` set appropriately
- [ ] `REDIS_MAXMEMORY` sufficient for expected load

**Integration:**
- [ ] `DATABASE_URL` uses Kubernetes DNS name for host
- [ ] `CORS_ORIGINS` includes all frontend domains
- [ ] `AWS_REGION` matches S3 bucket region
- [ ] `NEXT_PUBLIC_API_URL` points to correct API endpoint

**Observability:**
- [ ] `ALERTMANAGER_SLACK_WEBHOOK` configured for critical alerts
- [ ] `PROMETHEUS_RETENTION` sized appropriately for storage
- [ ] `LOG_FORMAT` set to JSON for production

---

**Review Schedule:** Quarterly  
**Last Reviewed:** March 18, 2026  
**Next Review:** June 18, 2026
