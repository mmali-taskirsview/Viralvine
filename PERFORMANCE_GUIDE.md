# Performance Optimization Guide

**ViralVine Response Time Tuning & Capacity Planning**

---

## Table of Contents

1. [Executive Summary](#executive-summary)
2. [Performance Baseline](#performance-baseline)
3. [Frontend Optimization](#frontend-optimization)
4. [Backend/API Optimization](#backendapi-optimization)
5. [Database Optimization](#database-optimization)
6. [Caching Strategy](#caching-strategy)
7. [CDN Implementation](#cdn-implementation)
8. [Monitoring & Optimization](#monitoring--optimization)
9. [Performance Testing](#performance-testing)
10. [Implementation Roadmap](#implementation-roadmap)

---

## Executive Summary

ViralVine performance targets (from load testing baseline):

**Current Response Times (p95):**
- Authentication: < 1.0s
- Report Submission: < 1.5s
- Report Browsing: < 0.8s
- Admin Operations: < 2.0s

**Core Web Vitals Targets:**
- FCP (First Contentful Paint): < 2.5s
- LCP (Largest Contentful Paint): < 4.0s
- CLS (Cumulative Layout Shift): < 0.1

**Optimization Focus Areas:**
1. **Frontend** - Code splitting, lazy loading, image optimization
2. **Backend** - Query optimization, caching, connection pooling
3. **Database** - Indexes, query analysis, result caching
4. **Infrastructure** - CDN, compression, static asset optimization

**Expected Impact:**
- ✅ 20-40% reduction in page load times
- ✅ 30-50% reduction in TTFB (Time to First Byte)
- ✅ 50%+ improvement in Time Interactive
- ✅ Better user experience, improved SEO, higher conversion

---

## Performance Baseline

### Established Thresholds (Load Test Phase 8)

```javascript
const PERFORMANCE_THRESHOLDS = {
  // API Response Times (p95)
  auth: 1000,           // 1 second (login, register)
  reports: 1500,        // 1.5 seconds (submit)
  browse: 800,          // 0.8 seconds (list, filter)
  admin: 2000,          // 2 seconds (admin operations)
  
  // HTTP Status
  errorRate: 0.05,      // 5% max
  
  // Page Load
  firstContentfulPaint: 2500,  // 2.5s
  largestContentfulPaint: 4000, // 4s
  cumulativeLayoutShift: 0.1,   // 0.1
  
  // Database
  dbQueryP95: 2000,     // 2 seconds
  dbConnectionPool: 0.9, // 90% utilization
};
```

### Baseline Test Procedure

**Run performance baseline:**
```bash
# Start dev server
npm run dev &

# Run baseline test
k6 run performance-baseline.js --vus 75 --duration 5m

# Or with custom environment
BASE_URL=http://localhost:8000 \
FRONTEND_URL=http://localhost:3000 \
k6 run performance-baseline.js
```

**Baseline Report Output:**
```
=== Performance Baseline Results ===

Authentication (avg): 450ms (threshold: 1000ms) ✅
Report Submission (avg): 950ms (threshold: 1500ms) ✅
Browse Reports (avg): 420ms (threshold: 800ms) ✅
Admin Operations (avg): 1200ms (threshold: 2000ms) ✅
Cache Effectiveness: 65%

=== Optimization Opportunities ===
- Cache effectiveness < 70% - review cache headers and strategy
```

---

## Frontend Optimization

### 1. Code Splitting & Bundle Analysis

**Current state:** Next.js 16 automatically code-splits by page

**Verify bundle size:**
```bash
cd secure-stack/web-next

# Analyze bundle
npm run build

# Output shows bundle size per page:
# ○ /                                    45.3 kB
# ○ /submit                              52.1 kB
# ○ /admin                               61.8 kB
```

**Optimization targets:**
- Next.js pages < 50 kB each (gzipped)
- Libraries split separately
- Vendor bundle < 100 kB

**Implementation:**

```typescript
// next.config.mjs
import { withBundleAnalyzer } from '@next/bundle-analyzer';

const withAnalyzer = withBundleAnalyzer({
  enabled: process.env.ANALYZE === 'true',
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Code splitting
  swcMinify: true,
  
  // Module aliases to avoid re-importing
  resolve: {
    alias: {
      '@': './app',
    },
  },
  
  // React optimization
  reactStrictMode: true,
  
  // Image optimization
  images: {
    optimizeFonts: true,
    formats: ['image/avif', 'image/webp'],
  },
};

export default withAnalyzer(nextConfig);
```

**Analyze production bundle:**
```bash
ANALYZE=true npm run build
# Generates detailed bundle report
```

### 2. Image Optimization

**Current approach:** Next.js Image component

**Optimize further:**

```typescript
// app/components/ReportCard.tsx
import Image from 'next/image';

export function ReportCard({ report }) {
  return (
    <article>
      {report.images && report.images[0] && (
        <Image
          src={report.images[0]}
          alt={report.title}
          width={400}
          height={300}
          priority={false}  // Lazy load by default
          quality={75}      // 75% JPEG quality (good compromise)
          placeholder="blur" // Blur while loading
          sizes="(max-width: 768px) 100vw, 50vw"
          onLoad={(result) => {
            if (result.naturalWidth < 400) {
              // Image is small, use lower quality
            }
          }}
        />
      )}
    </article>
  );
}
```

**WebP & AVIF support:**
```html
<!-- Already handled by Next.js Image component -->
<!-- Automatically serves best format -->
```

**Image sizes to generate:**
```typescript
// next.config.mjs
const nextConfig = {
  images: {
    deviceSizes: [320, 640, 750, 1080, 1280, 1536],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
  },
};
```

### 3. Font Optimization

**Current approach:** System fonts

**Optimize with font loading:**

```typescript
// app/layout.tsx
import { Inter, JetBrains_Mono } from 'next/font/google';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap', // Show fallback while loading
  preload: true,
  fallback: ['system-ui', 'sans-serif'],
});

const monospace = JetBrains_Mono({
  subsets: ['latin'],
  display: 'swap',
  fallback: ['monospace'],
});

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={inter.className}>
      <head>
        {/* Preconnect to external APIs */}
        <link rel="preconnect" href="https://api.example.com" />
        <link rel="dns-prefetch" href="https://cdn.example.com" />
      </head>
      <body>{children}</body>
    </html>
  );
}
```

### 4. CSS Optimization

**Tailwind CSS optimization in `tailwind.config.js`:**

```javascript
module.exports = {
  // Purge unused styles in production
  content: [
    './app/**/*.{js,ts,jsx,tsx}',
    './pages/**/*.{js,ts,jsx,tsx}',
    './components/**/*.{js,ts,jsx,tsx}',
  ],
  
  // Minimize generated CSS
  safelist: [
    // Add patterns that are generated dynamically
    /^(w|h)-\d+$/,
  ],
  
  // Module organization
  theme: {
    // Use CSS variables for colors (more cacheable)
    colors: {
      primary: 'var(--color-primary)',
      secondary: 'var(--color-secondary)',
    },
  },
};
```

### 5. JavaScript Optimization

**Remove unused dependencies:**
```bash
cd secure-stack/web-next

# Analyze unused packages
npx depcheck

# Remove unused packages
npm uninstall unused-package
```

**Lazy load heavy components:**

```typescript
// Load Plotly only when needed (for charts)
import dynamic from 'next/dynamic';

const Chart = dynamic(() => import('@/components/Chart'), {
  loading: () => <div className="h-96 bg-gray-200 animate-pulse" />,
  ssr: false, // Don't render on server
});

export function AdminDashboard() {
  return (
    <div>
      <h1>Dashboard</h1>
      <Chart /> {/* Loads only when visible */}
    </div>
  );
}
```

**Minify and optimize:**

```bash
# Verify SWC minification is enabled
# In next.config.mjs:
swcMinify: true

# Build with compression
npm run build
# Output shows minified bundle sizes
```

---

## Backend/API Optimization

### 1. Connection Pooling

**Current:** sqlx with default pool

**Optimize in `secure-stack/api-rust/src/main.rs`:**

```rust
use sqlx::postgres::{PgPoolOptions, PgPool};

#[tokio::main]
async fn main() {
    let pool = PgPoolOptions::new()
        .max_connections(50)           // Maximum pool size
        .min_connections(10)           // Keep 10 warm connections
        .connect_timeout(Duration::from_secs(5))
        .acquire_timeout(Duration::from_secs(3))
        .idle_timeout(Some(Duration::from_secs(60)))
        .max_lifetime(Some(Duration::from_secs(1800)))
        .connect(&database_url)
        .await
        .expect("Failed to create pool");

    // Test connection
    sqlx::query_scalar::<_, bool>("SELECT true")
        .fetch_one(&pool)
        .await
        .expect("Connection pool failed");

    println!("✅ Connection pool initialized: 50 max, 10 min");
}
```

**Monitor pool health:**

```rust
// Add metrics to monitor pool
let pool_size = pool.num_connections();
let idle_connections = pool.num_idle_connections();

gauge!("db_pool_connections_total", pool_size as f64);
gauge!("db_pool_idle_connections", idle_connections as f64);
```

### 2. Query Optimization

**Identify slow queries in monitoring:**

```sql
-- Query slow queries from Prometheus
-- SELECT queries with execution time > 2 seconds
-- Review in Grafana: Database Panel → Query Performance p95
```

**Example optimizations:**

```rust
// ❌ N+1 Problem - 1 query + N queries
let reports = sqlx::query_as::<_, Report>("SELECT * FROM reports LIMIT 10")
    .fetch_all(&pool)
    .await?;

for report in reports {
    let comments = sqlx::query_as::<_, Comment>(
        "SELECT * FROM comments WHERE report_id = $1"
    )
    .bind(report.id)
    .fetch_all(&pool)
    .await?; // This runs 10 times!
}

// ✅ Fixed - Join query (1 query)
#[derive(sqlx::FromRow)]
struct ReportWithComments {
    #[sqlx(flatten)]
    report: Report,
    #[sqlx(flatten)]
    comments: Vec<Comment>,
}

let reports = sqlx::query_as::<_, ReportWithComments>(
    r#"
    SELECT r.*, c.id as comment_id, c.text, c.created_at
    FROM reports r
    LEFT JOIN comments c ON r.id = c.report_id
    LIMIT 10
    "#
)
.fetch_all(&pool)
.await?;
```

**Add indexes for common queries:**

```sql
-- Migration: 004_performance_indexes.sql

-- Index for report browsing by status
CREATE INDEX idx_reports_status ON reports(status) WHERE status IS NOT NULL;

-- Index for user lookups
CREATE INDEX idx_users_email ON users(email);

-- Index for rapid report filtering
CREATE INDEX idx_reports_category_status ON reports(category, status);

-- Index for date range queries
CREATE INDEX idx_reports_created_at ON reports(created_at DESC);

-- Index for geographic queries
CREATE INDEX idx_reports_location ON reports USING GIST(location);

-- Analyze statistics
ANALYZE reports;
ANALYZE users;
```

### 3. Response Payload Optimization

**Reduce unnecessary fields:**

```rust
// ❌ Returns all fields
#[get("/api/reports")]
async fn list_reports(pool: web::Data<PgPool>) -> Result<Json<Vec<Report>>> {
    let reports = sqlx::query_as::<_, Report>("SELECT * FROM reports")
        .fetch_all(pool.get_ref())
        .await?;
    Ok(Json(reports))
}

// ✅ Returns only needed fields
#[derive(serde::Serialize, sqlx::FromRow)]
struct ReportSummary {
    id: i32,
    title: String,
    category: String,
    created_at: DateTime<Utc>,
    // Omit: large description, full location data, etc.
}

#[get("/api/reports")]
async fn list_reports(pool: web::Data<PgPool>) -> Result<Json<Vec<ReportSummary>>> {
    let reports = sqlx::query_as::<_, ReportSummary>(
        "SELECT id, title, category, created_at FROM reports"
    )
    .fetch_all(pool.get_ref())
    .await?;
    Ok(Json(reports))
}
```

**Implement compression:**

```rust
// In Cargo.toml
[dependencies]
actix-web = { version = "4", features = ["compress"] }

// In main.rs
use actix_middleware::Compress;

HttpServer::new(|| {
    App::new()
        .wrap(Compress::default())
        .configure(routes)
})
```

### 4. Pagination & Limiting

**Enforce limits to prevent large responses:**

```rust
#[derive(serde::Deserialize)]
struct ListQuery {
    #[serde(default = "default_page")]
    page: u32,
    
    #[serde(default = "default_limit")]
    limit: u32,
}

fn default_page() -> u32 { 1 }
fn default_limit() -> u32 { 20 }

#[post("/validate")]
fn validate_pagination(query: web::Query<ListQuery>) -> Result<()> {
    if query.limit > 100 {
        return Err(anyhow!("Limit cannot exceed 100"));
    }
    Ok(())
}

#[get("/api/reports")]
async fn list_reports(
    query: web::Query<ListQuery>,
    pool: web::Data<PgPool>,
) -> Result<Json<PaginatedResponse<ReportSummary>>> {
    let limit = query.limit.min(100); // Cap at 100
    let offset = (query.page - 1) * limit;

    let reports = sqlx::query_as::<_, ReportSummary>(
        "SELECT id, title, category FROM reports LIMIT $1 OFFSET $2"
    )
    .bind(limit)
    .bind(offset)
    .fetch_all(pool.get_ref())
    .await?;

    Ok(Json(PaginatedResponse {
        data: reports,
        page: query.page,
        limit,
    }))
}
```

---

## Database Optimization

### 1. Query Analysis

**Identify slow queries:**

```sql
-- PostgreSQL slow query log (in postgresql.conf)
log_min_duration_statement = 1000  -- Log queries > 1 second

-- View slow queries
SELECT query, mean_time, calls, max_time
FROM pg_stat_statements
WHERE mean_time > 1000
ORDER BY mean_time DESC
LIMIT 10;

-- Analyze specific query
EXPLAIN ANALYZE
SELECT r.id, r.title, COUNT(c.id) as comment_count
FROM reports r
LEFT JOIN comments c ON r.id = c.report_id
GROUP BY r.id
LIMIT 10;
```

**Output shows:**
```
Seq Scan on reports r  (cost=0.00..100.00 rows=10)
  -> Hash Left Join (cost=50.00..100.00)
        Hash Cond: (c.report_id = r.id)
        -> Seq Scan on comments c
        -> Hash (cost=10.00..10.00)
              -> Seq Scan on reports

# HIGH COST (100) = SLOW
# Index Scan would be lower cost
```

### 2. Index Strategy

**Create strategic indexes:**

```sql
-- Most common query: browse reports by category
CREATE INDEX idx_reports_category ON reports(category);
ANALYZE reports;

-- Filter by status
CREATE INDEX idx_reports_status ON reports(status);

-- Search by location (geographic)
CREATE INDEX idx_reports_location ON reports USING GIST(
  ST_GeomFromText('POINT(latitude longitude)')
);

-- Composite indexes for typical queries
CREATE INDEX idx_reports_category_status 
ON reports(category, status);

-- Partial index for active reports only
CREATE INDEX idx_reports_active 
ON reports(id, title, category) 
WHERE status != 'archived';
```

**Monitor index usage:**

```sql
-- Find unused indexes
SELECT schemaname, tablename, indexname, idx_scan
FROM pg_stat_user_indexes
WHERE idx_scan = 0
ORDER BY pg_relation_size(indexrelid) DESC;

-- Drop unused indexes to save space
DROP INDEX idx_reports_unused;
```

### 3. Vacuum & Maintenance

**Automatic vacuum configuration:**

```sql
-- In postgresql.conf
autovacuum = on
autovacuum_max_workers = 3
autovacuum_naptime = '10s'
autovacuum_vacuum_threshold = 100
autovacuum_analyze_threshold = 50

-- Force vacuum
VACUUM ANALYZE reports;

-- Monitor vacuum progress
SELECT relname, last_vacuum, last_autovacuum
FROM pg_stat_user_tables
WHERE relname IN ('reports', 'users', 'comments');
```

---

## Caching Strategy

### 1. HTTP Caching Headers

**Implement cache headers in backend:**

```rust
use actix_web::{web, http::header};

#[get("/api/reports")]
async fn list_reports(
    pool: web::Data<PgPool>,
) -> HttpResponse {
    let reports = sqlx::query_as::<_, Report>("SELECT * FROM reports")
        .fetch_all(pool.get_ref())
        .await
        .unwrap();

    HttpResponse::Ok()
        .insert_header(header::CacheControl(vec![
            // Cache for 5 minutes
            header::CacheDirective::MaxAge(Duration::from_secs(300)),
            // Allow CDN to cache
            header::CacheDirective::Public,
            // Validate with ETag before serving stale
            header::CacheDirective::MustRevalidate,
        ]))
        .insert_header(header::ETag(header::EntityTag::strong("abc123".to_string())))
        .json(reports)
}

#[get("/api/report/{id}")]
async fn get_report(id: web::Path<i32>, pool: web::Data<PgPool>) -> HttpResponse {
    let report = sqlx::query_as::<_, Report>("SELECT * FROM reports WHERE id = $1")
        .bind(id.into_inner())
        .fetch_one(pool.get_ref())
        .await
        .unwrap();

    HttpResponse::Ok()
        .insert_header(header::CacheControl(vec![
            // Cache longer for stable data
            header::CacheDirective::MaxAge(Duration::from_secs(3600)), // 1 hour
            header::CacheDirective::Public,
        ]))
        .json(report)
}

// Bypass cache for dynamic content
#[post("/api/reports")]
async fn create_report(
    payload: web::Json<CreateReport>,
    pool: web::Data<PgPool>,
) -> HttpResponse {
    let report = sqlx::query_as::<_, Report>(
        "INSERT INTO reports (...) RETURNING ..."
    )
    .fetch_one(pool.get_ref())
    .await
    .unwrap();

    HttpResponse::Created()
        .insert_header(header::CacheControl(vec![
            // Don't cache POST responses
            header::CacheDirective::NoStore,
        ]))
        .json(report)
}
```

### 2. Redis Caching

**Add Redis to docker-compose.yml** (already present, enhance configuration):

```yaml
redis:
  image: redis:7-alpine
  container_name: viralvine-redis
  ports:
    - "6379:6379"
  command: |
    redis-server
    --maxmemory 512mb
    --maxmemory-policy allkeys-lru
    --appendonly yes
    --appendfsync everysec
    --tcp-backlog 511
    --timeout 0
    --tcp-keepalive 300
  volumes:
    - redis_data:/data
  networks:
    - viralvine
  restart: unless-stopped
  healthcheck:
    test: ["CMD", "redis-cli", "ping"]
    interval: 10s
    timeout: 3s
    retries: 3
```

**Implement Redis caching in Rust:**

```rust
use redis::{Commands, RedisError};
use std::time::Duration;

pub struct CacheService {
    client: redis::Client,
}

impl CacheService {
    pub fn new(redis_url: &str) -> Result<Self, RedisError> {
        let client = redis::Client::open(redis_url)?;
        Ok(CacheService { client })
    }

    pub fn get<T: serde::de::DeserializeOwned>(
        &self,
        key: &str,
    ) -> Result<Option<T>, Box<dyn std::error::Error>> {
        let mut conn = self.client.get_connection()?;
        let value: Option<String> = conn.get(key)?;
        
        match value {
            Some(json) => {
                let data = serde_json::from_str(&json)?;
                Ok(Some(data))
            },
            None => Ok(None),
        }
    }

    pub fn set<T: serde::Serialize>(
        &self,
        key: &str,
        value: &T,
        ttl_seconds: usize,
    ) -> Result<(), Box<dyn std::error::Error>> {
        let mut conn = self.client.get_connection()?;
        let json = serde_json::to_string(value)?;
        conn.set_ex(key, json, ttl_seconds)?;
        Ok(())
    }
}

// Usage in API handler
#[get("/api/reports")]
async fn list_reports(
    cache: web::Data<CacheService>,
    pool: web::Data<PgPool>,
) -> Result<Json<Vec<Report>>> {
    let cache_key = "reports:all:page:1";

    // Try cache first
    if let Ok(Some(cached)) = cache.get::<Vec<Report>>(cache_key) {
        return Ok(Json(cached));
    }

    // Cache miss - query database
    let reports = sqlx::query_as::<_, Report>("SELECT * FROM reports LIMIT 20")
        .fetch_all(pool.get_ref())
        .await?;

    // Store in cache for 5 minutes
    let _ = cache.set(cache_key, &reports, 300);

    Ok(Json(reports))
}
```

### 3. Cache Invalidation

**Automatic cache invalidation on updates:**

```rust
#[post("/api/reports")]
async fn create_report(
    payload: web::Json<CreateReport>,
    pool: web::Data<PgPool>,
    cache: web::Data<CacheService>,
) -> Result<Json<Report>> {
    let report = sqlx::query_as::<_, Report>(
        "INSERT INTO reports (...) RETURNING ..."
    )
    .fetch_one(pool.get_ref())
    .await?;

    // Invalidate related caches
    cache.delete("reports:all:page:1")?;
    cache.delete(&format!("reports:category:{}", report.category))?;
    cache.delete("admin:stats")?;

    Ok(Json(report))
}

// Batch invalidation
impl CacheService {
    pub fn invalidate_pattern(&self, pattern: &str) -> Result<(), RedisError> {
        let mut conn = self.client.get_connection()?;
        let keys: Vec<String> = conn.keys(pattern)?;
        
        for key in keys {
            let _: () = conn.del(key)?;
        }
        Ok(())
    }
}

// On report update
cache.invalidate_pattern("reports:*")?;
```

---

## CDN Implementation

### 1. Static Asset CDN

**Use Cloudflare or AWS CloudFront:**

**Configuration (example with Cloudflare):**

```typescript
// next.config.mjs
const nextConfig = {
  // Optimize images for CDN
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'cdn.example.com',
        pathname: '/images/**',
      },
    ],
  },
};
```

**HTML headers for CDN caching:**

```html
<!-- In next.js build output -->
<link rel="preconnect" href="https://cdn.example.com" />
<link rel="dns-prefetch" href="https://cdn.example.com" />

<!-- Images served from CDN -->
<img src="https://cdn.example.com/reports/image-123.jpg" />
```

### 2. API CDN Caching

**For read-only endpoints:**

```typescript
// only cache GET requests
const cacheRules = {
  '/api/reports': {
    ttl: 300,        // 5 minutes
    methods: ['GET'],
  },
  '/api/reports/:id': {
    ttl: 3600,       // 1 hour
    methods: ['GET'],
  },
  '/api/admin/stats': {
    ttl: 60,         // 1 minute (fresher data)
    methods: ['GET'],
  },
};
```

### 3. Cache Invalidation (CDN)

**Purge CDN cache on updates:**

```rust
// On report creation/update/delete
use reqwest::Client;

pub async fn purge_cdn_cache(
    client: &Client,
    api_token: &str,
    zone_id: &str,
    paths: Vec<&str>,
) -> Result<(), Box<dyn std::error::Error>> {
    // Cloudflare purge example
    let response = client
        .post(format!(
            "https://api.cloudflare.com/client/v4/zones/{}/purge_cache",
            zone_id
        ))
        .header("Authorization", format!("Bearer {}", api_token))
        .json(&serde_json::json!({
            "files": paths,
        }))
        .send()
        .await?;

    Ok(())
}
```

---

## Monitoring & Optimization

### 1. Prometheus Metrics for Performance

**Add performance metrics:**

```rust
use prometheus::{histogram_opts, Counter, Histogram};

lazy_static::lazy_static! {
    static ref HTTP_REQUEST_DURATION: Histogram = {
        let opts = histogram_opts!(
            "http_request_duration_seconds",
            "HTTP request latency"
        );
        Histogram::with_opts(opts).unwrap()
    };
    
    static ref DATABASE_QUERY_DURATION: Histogram = {
        let opts = histogram_opts!(
            "database_query_duration_seconds",
            "Database query latency"
        );
        Histogram::with_opts(opts).unwrap()
    };
    
    static ref CACHE_HITS: Counter = Counter::new(
        "cache_hits_total",
        "Total cache hits"
    ).unwrap();
    
    static ref CACHE_MISSES: Counter = Counter::new(
        "cache_misses_total",
        "Total cache misses"
    ).unwrap();
}

// Middleware to measure request duration
pub fn measure_request<F>(handler: F) -> impl Fn() -> F {
    move || {
        let start = std::time::Instant::now();
        let result = handler();
        let duration = start.elapsed().as_secs_f64();
        HTTP_REQUEST_DURATION.observe(duration);
        result
    }
}
```

**Grafana dashboard panels for performance:**

```json
{
  "panels": [
    {
      "title": "API Response Time (p95)",
      "targets": [{
        "expr": "histogram_quantile(0.95, http_request_duration_seconds)"
      }]
    },
    {
      "title": "Database Query Time (p95)",
      "targets": [{
        "expr": "histogram_quantile(0.95, database_query_duration_seconds)"
      }]
    },
    {
      "title": "Cache Hit Rate",
      "targets": [{
        "expr": "rate(cache_hits_total[5m]) / (rate(cache_hits_total[5m]) + rate(cache_misses_total[5m]))"
      }]
    }
  ]
}
```

### 2. Performance Alerts

**Add to alert_rules.yml:**

```yaml
- name: Performance
  rules:
    - alert: HighAPILatency
      expr: histogram_quantile(0.95, http_request_duration_seconds) > 2
      for: 5m
      annotations:
        summary: "API latency above 2s"
        
    - alert: LowCacheHitRate
      expr: |
        (rate(cache_hits_total[5m]) / 
         (rate(cache_hits_total[5m]) + rate(cache_misses_total[5m])))
        < 0.3
      for: 10m
      annotations:
        summary: "Cache hit rate below 30%"
```

---

## Performance Testing

### 1. Run Baseline Test

```bash
# Start dev server
npm run dev &

# Run baseline test
k6 run performance-baseline.js

# Expected output:
# ✅ Authentication (avg): 450ms < 1000ms threshold
# ✅ Report Submission (avg): 950ms < 1500ms threshold
# ✅ Browse Reports (avg): 420ms < 800ms threshold
# ✅ Admin Operations (avg): 1200ms < 2000ms threshold
```

### 2. Continuous Performance Testing

**GitHub Actions workflow:**

```yaml
name: Performance Tests

on:
  push:
    branches: [main]
  pull_request:
  schedule:
    - cron: '0 2 * * *'  # Daily at 2 AM

jobs:
  performance:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      
      - name: Start services
        run: docker-compose up -d
        
      - name: Wait for services
        run: sleep 10
        
      - name: Run performance tests
        run: |
          k6 run performance-baseline.js \
            --summary-export=summary.json
            
      - name: Upload results
        uses: actions/upload-artifact@v4
        with:
          name: performance-results
          path: summary.json
```

---

## Implementation Roadmap

### Week 1: Frontend Optimization
- [ ] Analyze bundle with `ANALYZE=true npm run build`
- [ ] Implement image lazy loading
- [ ] Optimize font loading
- [ ] Enable gzip compression

### Week 2: Backend Optimization
- [ ] Increase connection pool size
- [ ] Add database indexes
- [ ] Implement query result caching
- [ ] Reduce response payloads

### Week 3: Caching Strategy
- [ ] Implement Redis caching
- [ ] Add cache invalidation logic
- [ ] Optimize HTTP cache headers
- [ ] Test cache hit rates

### Week 4: Testing & Monitoring
- [ ] Run performance baseline
- [ ] Set up performance alerts
- [ ] Configure CDN (if applicable)
- [ ] Document optimizations

**Expected Results:**
- 20-40% improvement in page load times
- 30-50% reduction in TTFB
- Cache hit rate > 70%
- All metrics within thresholds

---

**Next:** Continue with Phase 11 implementation progress tracking

