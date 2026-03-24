# Performance Profiling & Optimization Guide

**Phase 8d Component**: Performance Analysis and Optimization  
**Purpose**: Identify and fix bottlenecks, optimize critical paths  
**Status**: Ready to implement  

---

## Performance Profiling

### Using Jaeger to Find Bottlenecks

1. **Identify Slow Operations**
   - Access Jaeger UI at `http://localhost:16686`
   - Filter by operation that's slow
   - Look for spans taking > 50% of total time

2. **Common Bottlenecks**
   - Database queries (usually 70-80% of time)
   - External API calls (20-30%)
   - Serialization/deserialization (5-10%)
   - Cache misses (10-20%)

### Rust Profiling: Flamegraph

**Add to `Cargo.toml`:**

```toml
[dev-dependencies]
pprof = { version = "0.13", features = ["criterion", "flamegraph"] }
criterion = "0.5"
```

**Create `benches/profile.rs`:**

```rust
use criterion::{black_box, criterion_group, criterion_main, Criterion};
use your_app::handlers;

fn criterion_benchmark(c: &mut Criterion) {
    c.bench_function("get_campaign", |b| {
        b.to_async(tokio::runtime::Runtime::new().unwrap())
            .iter(|| async {
                handlers::get_campaign("id123").await
            });
    });
}

criterion_group!(benches, criterion_benchmark);
criterion_main!(benches);
```

**Run profiling:**

```bash
# Install flamegraph
cargo install flamegraph

# Profile with flamegraph
cargo flamegraph --bench profile

# Opens flamegraph.svg with results
```

### Node.js Profiling: Node Inspector

**Start with V8 profiler:**

```bash
node --prof app.js

# Creates app-*.log isolate file

# Process the isolate file
node --prof-process app-*.log > profile.txt
```

**Or use clinic.js:**

```bash
npm install -g clinic

clinic doctor -- node app.js
clinic flame -- node app.js
```

---

## Common Optimizations

### 1. Query Optimization

**Problem: Slow Database Queries**

```rust
// ❌ BAD: N+1 queries (1000ms for 10 items)
let campaigns = db.get_campaigns(user_id).await?;
for campaign in campaigns {
    let ads = db.get_ads(campaign.id).await?;
    // Process ads
}

// ✅ GOOD: Single join query (100ms)
let campaigns = db.query(
    "SELECT c.*, a.* FROM campaigns c
     LEFT JOIN ads a ON c.id = a.campaign_id
     WHERE c.user_id = $1"
).await?;
```

**Add database indexes:**

```sql
-- Campaign lookups
CREATE INDEX idx_campaigns_user_id ON campaigns(user_id);

-- Filter queries
CREATE INDEX idx_ads_campaign_id ON ads(campaign_id);
CREATE INDEX idx_ads_status_created ON ads(status, created_at DESC);

-- Search
CREATE INDEX idx_campaigns_name_trgm ON campaigns USING GIN(
    to_tsvector('english', name)
);
```

**Use connection pooling:**

```rust
let pool = sqlx::postgres::PgPoolOptions::new()
    .max_connections(20)  // Tune based on load
    .connect(&database_url)
    .await?;
```

### 2. Parallel Operations

**Problem: Serial operations are slow**

```rust
// ❌ SLOW: 10 operations × 100ms = 1000ms
for item in items {
    process_item(item).await?;
}

// ✅ FAST: Parallel = 100ms
use futures::future::join_all;

let futures = items.into_iter().map(|item| {
    process_item(item)
});

let results = join_all(futures).await
    .into_iter()
    .collect::<Result<Vec<_>>>()?;
```

**Buffer streams:**

```rust
// Process items in batches
use futures::stream::StreamExt;

let processed: Vec<_> = stream
    .buffered(10)  // Process 10 in parallel
    .collect()
    .await;
```

### 3. Caching Strategy

Add Redis caching (see [REDIS_CACHING.md](REDIS_CACHING.md))

```rust
// Get from cache, or load from DB
let data = get_with_cache(
    &format!("campaign:{}", id),
    3600,  // 1 hour TTL
    || db.get_campaign(id),
    &redis,
).await?;
```

### 4. Lazy Loading

Only load data when needed:

```rust
// ❌ BAD: Load all data eagerly
let campaign = Campaign {
    id: 1,
    name: "...",
    ads: db.get_ads(1).await?,  // Blocks on every request
};

// ✅ GOOD: Load on demand
#[derive(Clone)]
pub struct Campaign {
    pub id: i32,
    pub name: String,
    ads_loader: Arc<dyn Fn() -> BoxFuture<'static, Result<Vec<Ad>>>>,
}

impl Campaign {
    pub async fn ads(&self) -> Result<Vec<Ad>> {
        (self.ads_loader)().await
    }
}
```

### 5. Compression

Enable gzip compression for large responses:

```rust
use actix_web::middleware::Compress;

HttpServer::new(|| {
    App::new()
        .wrap(Compress::default())  // Auto-compress responses
})
```

### 6. Batch Operations

**String concatenation:**

```rust
// ❌ SLOW: Creates new strings in loop
let mut result = String::new();
for item in items {
    result = result + &item.to_string() + ",";
}

// ✅ FAST: Use Vec collector
let result: String = items
    .iter()
    .map(|i| i.to_string())
    .collect::<Vec<_>>()
    .join(",");
```

**Database inserts:**

```rust
// ❌ SLOW: 1000 individual inserts (5000ms)
for item in items {
    db.insert(item).await?;
}

// ✅ FAST: Batch insert (50ms)
let values: Vec<_> = items.iter()
    .map(|i| format!("('{}', '{}')", i.id, i.name))
    .collect();

db.query(&format!(
    "INSERT INTO items (id, name) VALUES {}",
    values.join(",")
)).await?;
```

---

## Memory Optimization

### 1. Reduce Allocations

```rust
// ❌ Creates new Vec each time
pub fn process(items: Vec<String>) -> Vec<String> {
    items.iter().map(|s| s.to_uppercase()).collect()
}

// ✅ Takes reference
pub fn process(items: &[String]) -> Vec<String> {
    items.iter().map(|s| s.to_uppercase()).collect()
}
```

### 2. Use References

```rust
// ❌ Clones data
fn handle_campaign(campaign: Campaign) {
    println!("{}", campaign.id);
}

// ✅ Borrows reference
fn handle_campaign(campaign: &Campaign) {
    println!("{}", campaign.id);
}
```

### 3. Memory Pooling

```rust
// Reuse buffers for large operations
use bytes::Bytes;
use parking_lot::Mutex;

struct Buffer {
    data: Mutex<Vec<u8>>,
}

impl Buffer {
    fn rent(&self) -> MutexGuard<Vec<u8>> {
        let mut data = self.data.lock();
        data.clear();
        data
    }
}
```

---

## CPU Optimization

### 1. Use SIMD for Data Processing

```rust
// ❌ Scalar operations
let sum: u32 = data.iter().sum();

// ✅ SIMD with packed_simd
use packed_simd::u32x4;

let chunks = data.chunks_exact(4);
let sum = chunks.map(|chunk| {
    u32x4::new(chunk[0], chunk[1], chunk[2], chunk[3])
        .sum() as u32
}).sum::<u32>();
```

### 2. Reduce Syscalls

```rust
// ❌ Many small writes (slow)
for line in lines {
    file.write_all(line.as_bytes())?;
}

// ✅ Buffer writes (fast)
use std::io::BufWriter;

let writer = BufWriter::new(file);
for line in lines {
    writeln!(writer, "{}", line)?;
}
```

### 3. Avoid Allocations in Hot Loops

```rust
// ❌ Allocates in loop
for i in 0..1000 {
    let s = format!("Item: {}", i);
    process(&s);
}

// ✅ Reuse buffer
let mut s = String::new();
for i in 0..1000 {
    s.clear();
    write!(&mut s, "Item: {}", i)?;
    process(&s);
}
```

---

## I/O Optimization

### 1. Async I/O

```rust
// ❌ Blocking (serial)
let data1 = std::fs::read("file1")?;
let data2 = std::fs::read("file2")?;

// ✅ Async (parallel)
use tokio::fs;

let (data1, data2) = tokio::join!(
    fs::read("file1"),
    fs::read("file2"),
);
```

### 2. HTTP Connection Pooling

```rust
let client = reqwest::Client::builder()
    .pool_max_idle_per_host(10)
    .timeout(Duration::from_secs(30))
    .build()?;
```

---

## Monitoring Performance

### Key Metrics

| Metric | Good | Warning | Bad |
|--------|------|---------|-----|
| **P95 Latency** | < 500ms | 500-1000ms | > 1000ms |
| **P99 Latency** | < 1s | 1-2s | > 2s |
| **Error Rate** | < 0.1% | 0.1-1% | > 1% |
| **CPU** | < 50% | 50-80% | > 80% |
| **Memory** | < 60% | 60-85% | > 85% |
| **Cache Hit** | > 90% | 70-90% | < 70% |

### Prometheus Queries

```promql
# Request latency (Jaeger)
histogram_quantile(0.95, rate(http_request_duration_seconds_bucket[5m]))

# Error rate
rate(http_requests_total{status=~"5.."}[5m])

# Cache hit ratio
redis_keyspace_hits_total / (redis_keyspace_hits_total + redis_keyspace_misses_total)

# Database connection pool
pg_stat_activity_count
```

---

## Performance Checklist

- [ ] Enable HTTP compression
- [ ] Add database indexes
- [ ] Implement caching for hot data
- [ ] Use connection pooling
- [ ] Batch database operations
- [ ] Profile with Jaeger/flamegraph
- [ ] Set up Prometheus monitoring
- [ ] Configure graceful shutdown (connection draining)
- [ ] Use async/await for all I/O
- [ ] Monitor cache hit ratio (target: > 90%)

---

## Example: Optimize Campaign List Endpoint

**Before (1000ms):**
```rust
#[get("/campaigns")]
async fn get_campaigns(user_id: String) -> Result<Json<Vec<Campaign>>> {
    // 1. Query campaigns (500ms)
    let campaigns = db.get_campaigns(&user_id).await?;
    
    // 2. For each campaign, query ads (100ms × 10 = 1000ms!)
    for campaign in &campaigns {
        let ads = db.get_ads(campaign.id).await?;
        campaign.ads = ads;
    }
    
    Ok(Json(campaigns))
}
```

**After (100ms):**
```rust
#[get("/campaigns")]
async fn get_campaigns(
    user_id: String,
    redis: web::Data<ConnectionManager>,
) -> Result<Json<Vec<Campaign>>> {
    let cache_key = format!("campaigns:user_{}:all", user_id);
    
    // 1. Check Redis (5ms if hit)
    let cached: Option<String> = redis.get(&cache_key).await.ok().flatten();
    if let Some(cached) = cached {
        return Ok(Json(serde_json::from_str(&cached)?));
    }
    
    // 2. Single JOIN query (50ms)
    let campaigns = db.query(
        "SELECT c.*, a.* FROM campaigns c
         LEFT JOIN ads a ON c.id = a.campaign_id
         WHERE c.user_id = $1
         ORDER BY c.created_at DESC"
    )
    .bind(&user_id)
    .fetch_all()
    .await?;
    
    // 3. Cache result (5ms)
    let json = serde_json::to_string(&campaigns)?;
    let _: () = redis.set_ex(&cache_key, json, 600).await?;
    
    Ok(Json(campaigns))
}

// Result: 1000ms → 100ms (10x faster!)
```

---

## Resources

- Jaeger: [JAEGER_TRACING.md](JAEGER_TRACING.md)
- Redis: [REDIS_CACHING.md](REDIS_CACHING.md)
- Monitoring: `k8s/monitoring/README.md`

---

*Phase 8d Documentation — Performance Profiling & Optimization*
