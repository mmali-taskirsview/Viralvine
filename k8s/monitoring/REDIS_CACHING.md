# Redis Caching & Performance Guide

**Phase 8d Component**: Distributed Caching  
**Purpose**: Improve response times, reduce database load  
**Status**: Ready to deploy  

---

## What is Redis?

Redis is an in-memory data store used for:
- **API response caching** (campaigns, ads, user data)
- **Session management** (login tokens, user preferences)
- **Rate limiting** (API rate limits)
- **Message queues** (background jobs - Phase 8e)
- **Real-time data** (leaderboards, counters)

**Performance**: ~10,000 ops/sec vs ~100 with database

---

## Quick Start

### 1. Deploy Redis

```bash
# Deploy Redis and Redis Sentinel
kubectl apply -f k8s/monitoring/jaeger-redis.yaml

# Wait for Redis to start
kubectl rollout status deployment/redis -n viralvine
kubectl rollout status deployment/redis-sentinel -n viralvine

# Verify
kubectl get pods -n viralvine -l app=redis
```

### 2. Connect from Your Application

**Rust (redis-rs crate):**

```toml
[dependencies]
redis = { version = "0.24", features = ["connection-manager", "tokio-comp"] }
```

**Node.js (node-redis):**

```json
{
  "dependencies": {
    "redis": "^4.6.0"
  }
}
```

---

## Caching Strategy

### When to Cache

| Data | TTL | When to Invalidate |
|------|-----|-------------------|
| **Campaign metadata** | 1 hour | When campaign updated |
| **Ad creative** | 30 min | When ad changed/paused |
| **User profile** | 15 min | When user updates profile |
| **Facebook data** | 5 min | Periodic refresh |
| **API responses** | 5 min | Normal expiration |

### Cache Key Naming

Use hierarchical keys for easy invalidation:

```
campaign:{campaign_id}:{version}
  └─ campaign:abc123:v1

campaign:{campaign_id}:ads
  └─ campaign:abc123:ads → [ad_id1, ad_id2...]

user:{user_id}:profile
  └─ user:user123:profile

rate_limit:{user_id}:{endpoint}
  └─ rate_limit:user123:/api/campaigns

session:{session_id}
  └─ session:tok_xyz789
```

---

## Implementation

### Rust Backend

**Setup Connection:**

```rust
use redis::{Client, ConnectionManager};

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    // Connect to Redis
    let redis_url = env::var("REDIS_URL")
        .unwrap_or_else(|_| "redis://redis.viralvine:6379".to_string());
    
    let client = Client::open(redis_url)
        .expect("Failed to create Redis client");
    
    let redis_manager = ConnectionManager::new(client)
        .await
        .expect("Failed to create Redis connection manager");

    HttpServer::new(move || {
        App::new()
            .app_data(web::Data::new(redis_manager.clone()))
            .service(
                web::scope("/api")
                    .route("/campaigns", web::get().to(get_campaigns))
                    .route("/campaigns", web::post().to(create_campaign))
            )
    })
    .bind("0.0.0.0:8080")?
    .run()
    .await
}
```

**Cache with TTL:**

```rust
use actix_web::{web, HttpResponse};
use redis::AsyncCommands;
use serde_json::json;

#[get("/campaigns/{id}")]
async fn get_campaign(
    id: web::Path<String>,
    db: web::Data<sqlx::Pool<sqlx::Postgres>>,
    redis: web::Data<redis::ConnectionManager>,
) -> Result<HttpResponse> {
    let campaign_id = id.into_inner();
    let cache_key = format!("campaign:{}:v1", campaign_id);
    
    // Try cache first
    let cached: Option<String> = redis
        .get(&cache_key)
        .await
        .ok()
        .flatten();
    
    if let Some(cached_data) = cached {
        return Ok(HttpResponse::Ok()
            .content_type("application/json")
            .body(cached_data));
    }
    
    // Not in cache, query database
    let campaign = sqlx::query_as::<_, Campaign>(
        "SELECT * FROM campaigns WHERE id = $1 AND user_id = $2"
    )
    .bind(&campaign_id)
    .bind(&user_id)
    .fetch_optional(&db)
    .await?;
    
    match campaign {
        Some(campaign) => {
            let response_json = serde_json::to_string(&campaign)?;
            
            // Cache for 1 hour (3600 seconds)
            let _: () = redis
                .set_ex(&cache_key, &response_json, 3600)
                .await?;
            
            Ok(HttpResponse::Ok().json(campaign))
        }
        None => Ok(HttpResponse::NotFound().json(json!({"error": "Not found"}))),
    }
}
```

**Cache Invalidation:**

```rust
#[post("/campaigns/{id}")]
async fn update_campaign(
    id: web::Path<String>,
    req: web::Json<UpdateCampaignRequest>,
    db: web::Data<sqlx::Pool<sqlx::Postgres>>,
    redis: web::Data<redis::ConnectionManager>,
) -> Result<HttpResponse> {
    let campaign_id = id.into_inner();
    
    // Update database
    let campaign = sqlx::query_as::<_, Campaign>(
        "UPDATE campaigns SET ... WHERE id = $1 RETURNING *"
    )
    .bind(&campaign_id)
    .fetch_one(&db)
    .await?;
    
    // Invalidate cache
    let _: () = redis
        .del(format!("campaign:{}:v1", campaign_id))
        .await?;
    
    // Also invalidate list cache
    let _: () = redis
        .del(format!("campaigns:user_{}:all", campaign.user_id))
        .await?;
    
    Ok(HttpResponse::Ok().json(campaign))
}
```

**List Caching with Versioning:**

```rust
#[get("/campaigns")]
async fn get_campaigns(
    user_id: web::Path<String>,
    db: web::Data<sqlx::Pool<sqlx::Postgres>>,
    redis: web::Data<redis::ConnectionManager>,
) -> Result<HttpResponse> {
    let cache_key = format!("campaigns:user_{}:all", user_id);
    
    // Try cache
    let cached: Option<String> = redis
        .get(&cache_key)
        .await
        .ok()
        .flatten();
    
    if let Some(cached_data) = cached {
        return Ok(HttpResponse::Ok()
            .content_type("application/json")
            .body(cached_data));
    }
    
    // Query database
    let campaigns = sqlx::query_as::<_, Campaign>(
        "SELECT * FROM campaigns WHERE user_id = $1 ORDER BY created_at DESC"
    )
    .bind(&user_id)
    .fetch_all(&db)
    .await?;
    
    let response_json = serde_json::to_string(&campaigns)?;
    
    // Cache for 10 minutes
    let _: () = redis
        .set_ex(&cache_key, &response_json, 600)
        .await?;
    
    Ok(HttpResponse::Ok().json(campaigns))
}
```

### Node.js Backend

**Setup Connection:**

```javascript
const redis = require('redis');

const redisClient = redis.createClient({
  host: process.env.REDIS_HOST || 'redis.viralvine',
  port: process.env.REDIS_PORT || 6379,
});

redisClient.on('error', (err) => console.log('Redis error:', err));
await redisClient.connect();

module.exports = redisClient;
```

**Cache with TTL:**

```javascript
app.get('/api/campaigns/:id', async (req, res) => {
  const campaignId = req.params.id;
  const cacheKey = `campaign:${campaignId}:v1`;
  
  try {
    // Try cache first
    const cached = await redisClient.get(cacheKey);
    if (cached) {
      return res.json(JSON.parse(cached));
    }
    
    // Query database
    const campaign = await db.query(
      'SELECT * FROM campaigns WHERE id = $1',
      [campaignId]
    );
    
    if (campaign.rows.length === 0) {
      return res.status(404).json({ error: 'Not found' });
    }
    
    const result = campaign.rows[0];
    
    // Cache for 1 hour
    await redisClient.setEx(
      cacheKey,
      3600,
      JSON.stringify(result)
    );
    
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
```

**Cache Invalidation:**

```javascript
app.post('/api/campaigns/:id', async (req, res) => {
  const campaignId = req.params.id;
  
  try {
    // Update database
    const result = await db.query(
      'UPDATE campaigns SET ... WHERE id = $1 RETURNING *',
      [campaignId]
    );
    
    const campaign = result.rows[0];
    
    // Invalidate cache
    await redisClient.del(`campaign:${campaignId}:v1`);
    await redisClient.del(`campaigns:user_${campaign.user_id}:all`);
    
    res.json(campaign);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
```

---

## Advanced Patterns

### Pattern 1: Cache-Aside (Lazy Loading)

Best for: Read-heavy data

```rust
async fn get_with_cache<T>(
    key: &str,
    ttl: u64,
    loader: impl async Fn() -> Result<T>,
    redis: &redis::ConnectionManager,
) -> Result<T>
where
    T: Serialize + for<'de> Deserialize<'de>,
{
    // 1. Try cache
    if let Ok(Some(cached)) = redis.get::<_, Option<String>>(key).await {
        return Ok(serde_json::from_str(&cached)?);
    }
    
    // 2. Load from source
    let data = loader().await?;
    
    // 3. Store in cache
    let json = serde_json::to_string(&data)?;
    let _: () = redis.set_ex(key, json, ttl).await?;
    
    Ok(data)
}

// Usage
let campaign = get_with_cache(
    &format!("campaign:{}", id),
    3600,
    || async {
        db.get_campaign(&id).await
    },
    &redis,
).await?;
```

### Pattern 2: Write-Through

Best for: Critical data

```rust
async fn update_with_cache<T>(
    key: &str,
    ttl: u64,
    data: &T,
    updater: impl async Fn(&T) -> Result<()>,
    redis: &redis::ConnectionManager,
) -> Result<()>
where
    T: Serialize,
{
    // 1. Update source first
    updater(data).await?;
    
    // 2. Update cache
    let json = serde_json::to_string(data)?;
    let _: () = redis.set_ex(key, json, ttl).await?;
    
    Ok(())
}
```

### Pattern 3: Cache Stampede Prevention

Use `set_nx` to prevent multiple processes from refreshing simultaneously:

```rust
async fn get_with_lock(
    key: &str,
    ttl: u64,
    redis: &redis::ConnectionManager,
) -> Result<Option<String>> {
    // Check if another process is already refreshing
    let lock_key = format!("{}:lock", key);
    let lock_acquired = redis
        .set_nx(&lock_key, "1")
        .await?;
    
    if !lock_acquired {
        // Wait for other process to finish
        tokio::time::sleep(Duration::from_millis(100)).await;
        return redis.get(&key).await.ok().flatten();
    }
    
    // 3-second lock to prevent thundering herd
    let _: () = redis.expire(&lock_key, 3).await?;
    
    // Your refresh logic here
    Ok(None)
}
```

---

## Monitoring Metrics

Add to Prometheus queries:

```promql
# Redis memory usage
redis_memory_used_bytes

# Cache hit ratio
redis_keyspace_hits_total / (redis_keyspace_hits_total + redis_keyspace_misses_total)

# Command latency
redis_command_duration_seconds

# Evictions (indicates cache full)
redis_evicted_keys_total
```

---

## Troubleshooting

| Issue | Cause | Solution |
|-------|-------|----------|
| Cache not working | Connection error | Check Redis is running: `kubectl get pods redis -n viralvine` |
| High memory | Too much cached data | Reduce TTL or data size, implement eviction policy |
| Stale data | Invalid cache key | Verify cache invalidation logic |
| Slow reads | Cache disabled | Check Redis connectivity and password |
| Connection timeout | Network policy | Verify network connectivity: `telnet redis.viralvine 6379` |

---

## Environment Variables

```bash
REDIS_URL=redis://redis.viralvine:6379
REDIS_PASSWORD=
CACHE_TTL_CAMPAIGNS=3600
CACHE_TTL_ADS=1800
CACHE_TTL_USERS=900
```

---

## Performance Impact

With proper caching:
- **API response time**: 500ms → 50ms (10x faster)
- **Database load**: 1000 req/sec → 100 req/sec
- **Throughput**: 100 req/sec → 1000+ req/sec

---

## Next Steps

1. Deploy Redis: `kubectl apply -f k8s/monitoring/jaeger-redis.yaml`
2. Implement cache patterns in handlers
3. Monitor cache hit ratio in Grafana
4. Add background job queue (Phase 8e)

---

*Phase 8d Documentation — Redis Caching*
