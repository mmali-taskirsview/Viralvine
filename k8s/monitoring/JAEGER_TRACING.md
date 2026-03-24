# Jaeger Distributed Tracing Guide

**Phase 8d Component**: Distributed Tracing  
**Purpose**: Track requests across microservices, identify bottlenecks, debug latency issues  
**Status**: Ready to deploy  

---

## What is Jaeger?

Jaeger is an open-source tool for tracing distributed systems. It helps you:
- **Track request flows** across multiple services
- **Identify bottlenecks** and slow operations
- **Debug issues** in complex microservice architectures
- **Measure latency** at each step

### Architecture

```
Applications → Jaeger Agent (UDP) → Jaeger Collector (gRPC) → Elasticsearch
                                                                        ↓
                                              Jaeger Query UI (16686)
```

---

## Quick Start

### 1. Deploy Jaeger with Elasticsearch

```bash
# Deploy the stack
kubectl apply -f k8s/monitoring/jaeger-redis.yaml

# Wait for pods to start
kubectl rollout status deployment/elasticsearch -n monitoring
kubectl rollout status deployment/jaeger-collector -n monitoring
kubectl rollout status deployment/jaeger-query -n monitoring

# Check status
kubectl get pods -n monitoring -l app=jaeger
kubectl get pods -n monitoring -l app=elasticsearch
```

### 2. Access Jaeger UI

```bash
# Port-forward to Jaeger Query
kubectl port-forward svc/jaeger-query -n monitoring 16686:16686

# Open browser
http://localhost:16686
```

---

## Instrumentation

### Rust Backend (Actix-web)

Add to `Cargo.toml`:

```toml
[dependencies]
jaeger = { version = "0.6", features = ["grpc"] }
opentelemetry = { version = "0.20" }
opentelemetry-jaeger = { version = "0.19", features = ["grpc"] }
tracing = "0.1"
tracing-opentelemetry = "0.21"
tracing-subscriber = "0.3"
```

**Initialize in `main.rs`:**

```rust
use opentelemetry_jaeger as jaeger;
use tracing_subscriber::layer::SubscriberExt;

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    // Initialize Jaeger tracer
    let tracer = jaeger::new_pipeline()
        .install_simple()
        .expect("Failed to initialize Jaeger");
    
    let telemetry = tracing_opentelemetry::layer().with_tracer(tracer);
    let subscriber = tracing_subscriber::registry().with(telemetry);
    tracing::subscriber::set_global_default(subscriber)
        .expect("Failed to set tracing subscriber");

    // Run your Actix-web server
    HttpServer::new(|| {
        App::new()
            .wrap(tracing_actix_web::TracingLogger::default())
            .service(handlers::routes())
    })
    .bind("0.0.0.0:8080")?
    .run()
    .await
}
```

**Instrument handlers:**

```rust
use tracing::{info, span, Level};

#[post("/api/campaigns")]
async fn create_campaign(
    req: web::Json<CreateCampaignRequest>,
    db: web::Data<Pool<Postgres>>,
) -> HttpResponse {
    let span = span!(Level::DEBUG, "create_campaign", campaign_id = ?req.id);
    let _guard = span.enter();
    
    info!("Creating campaign: {}", req.id);
    
    // Your handler logic
    
    HttpResponse::Ok().json(json!({"status": "created"}))
}
```

**Instrument database calls:**

```rust
use tracing::instrument;

#[instrument(skip(pool))]
async fn get_campaign_by_id(
    campaign_id: &str,
    pool: &Pool<Postgres>,
) -> Result<Campaign> {
    let span = span!(Level::DEBUG, "db_query", table = "campaigns");
    let _guard = span.enter();
    
    let campaign = sqlx::query_as::<_, Campaign>(
        "SELECT * FROM campaigns WHERE id = $1"
    )
    .bind(campaign_id)
    .fetch_one(pool)
    .await?;
    
    Ok(campaign)
}
```

### Node.js Backend (Express)

Add to `package.json`:

```json
{
  "dependencies": {
    "@opentelemetry/api": "^1.6.0",
    "@opentelemetry/sdk-node": "^0.43.0",
    "@opentelemetry/auto-instrumentations-node": "^0.39.0",
    "@opentelemetry/exporter-trace-otlp-http": "^0.43.0",
    "@opentelemetry/sdk-trace-node": "^0.43.0",
    "@opentelemetry/instrumentation-express": "^0.32.0",
    "@opentelemetry/instrumentation-pg": "^0.35.0",
    "@opentelemetry/instrumentation-redis": "^0.35.0"
  }
}
```

**Initialize in `tracing.js`:**

```javascript
const { NodeTracerProvider } = require('@opentelemetry/sdk-trace-node');
const { registerInstrumentations } = require('@opentelemetry/instrumentation');
const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
const { ExpressInstrumentation } = require('@opentelemetry/instrumentation-express');
const { PgInstrumentation } = require('@opentelemetry/instrumentation-pg');
const { RedisInstrumentation } = require('@opentelemetry/instrumentation-redis');

// Create tracer provider
const tracerProvider = new NodeTracerProvider();

// Add Jaeger exporter
const jaegerExporter = new OTLPTraceExporter({
  url: process.env.JAEGER_COLLECTOR_URL || 'http://jaeger-collector:14268/v1/traces',
});

tracerProvider.addSpanProcessor(
  new BatchSpanProcessor(jaegerExporter)
);

// Register instrumentations
registerInstrumentations({
  tracerProvider,
  instrumentations: [
    new ExpressInstrumentation(),
    new PgInstrumentation(),
    new RedisInstrumentation(),
  ],
});

tracerProvider.register();

module.exports = tracerProvider;
```

**In `app.js`:**

```javascript
// MUST be first import
require('./tracing.js');

const express = require('express');
const { trace } = require('@opentelemetry/api');

const app = express();
const tracer = trace.getTracer('express-server');

app.post('/api/campaigns', async (req, res) => {
  const span = tracer.startSpan('create_campaign');
  
  try {
    // Your logic here
    span.setAttributes({
      'campaign.id': req.body.id,
      'campaign.name': req.body.name,
    });
    
    res.json({ status: 'created' });
  } catch (err) {
    span.recordException(err);
    res.status(500).json({ error: err.message });
  } finally {
    span.end();
  }
});
```

---

## Common Spans to Track

### Request Lifecycle

```
[HTTP Request]
├─ [Authentication] (100ms)
├─ [Authorization] (20ms)
├─ [Database Query] (500ms)
│  ├─ [Connection acquire] (10ms)
│  └─ [SQL execution] (490ms)
├─ [Cache lookup] (5ms)
└─ [Response serialization] (50ms)
[Total: 675ms]
```

### Implement Key Spans

```rust
// HTTP handler
#[instrument]
pub async fn handle_request() {
    let auth_span = span!(Level::DEBUG, "auth");
    {
        let _enter = auth_span.enter();
        // Authentication logic
    }
    
    let db_span = span!(Level::DEBUG, "database");
    {
        let _enter = db_span.enter();
        // Database queries
    }
    
    let cache_span = span!(Level::DEBUG, "cache");
    {
        let _enter = cache_span.enter();
        // Cache operations
    }
}
```

---

## Jaeger Query UI

### Finding Traces

1. **By service**: Select "viralvine-backend" or "viralvine-api"
2. **By operation**: Select specific HTTP endpoint or function
3. **By tags**: Filter by tags like `error=true`, `status_code=500`
4. **By latency**: Find slow requests (> 500ms)

### Key Metrics in UI

| Metric | What It Shows |
|--------|---------------|
| **Trace Duration** | Total request time |
| **Span Count** | Number of operations |
| **Error Rate** | % of requests with errors |
| **Critical Path** | Slowest span in chain |

### Example Queries

**Find slow requests:**
```
Service: viralvine-backend
Operation: POST /api/campaigns
Min Duration: 500ms
```

**Find errors:**
```
Service: viralvine-backend
Tags: error=true
```

**Find Redis latency:**
```
Service: viralvine-backend
Operation: redis.get
Min Duration: 10ms
```

---

## Performance Optimization Tips

### 1. Identify Bottlenecks
- Look for spans taking > 50% of total time
- Database queries often dominate
- Add indexes if query time > 100ms

### 2. Reduce Concurrent Operations
```rust
// Bad: 5 serial DB queries (500ms each = 2.5s)
for id in ids {
    let item = db.get_item(id).await?;
}

// Good: Parallel queries (500ms total)
let items = futures::future::join_all(
    ids.iter().map(|id| db.get_item(id))
).await?;
```

### 3. Cache Hot Data
- Campaign metadata: 1-hour TTL
- User profiles: 30-minute TTL
- Ads: 5-minute TTL
- See [Redis Caching Guide](REDIS_CACHING.md)

### 4. Batch Operations
```rust
// Bad: 100 individual inserts
for item in items {
    db.insert(item).await?;
}

// Good: Batch insert (10x faster)
db.insert_batch(items).await?;
```

---

## Environment Variables

**For Rust:**
```bash
JAEGER_AGENT_HOST=jaeger-agent.monitoring
JAEGER_AGENT_PORT=6831
TRACER_NAME=viralvine-backend
```

**For Node.js:**
```bash
JAEGER_COLLECTOR_URL=http://jaeger-collector.monitoring:14268/v1/traces
NODE_ENV=production
```

---

## Storage & Retention

Jaeger stores traces in Elasticsearch:
- **Retention**: 72 hours (configurable)
- **Storage**: Depends on trace volume
- **Index pattern**: `jaeger-*`

### Check Elasticsearch

```bash
# Port-forward to Elasticsearch
kubectl port-forward svc/elasticsearch -n monitoring 9200:9200

# List indices
curl http://localhost:9200/_cat/indices

# Delete old indices (retention)
curl -X DELETE http://localhost:9200/jaeger-*
```

---

## Troubleshooting

| Issue | Solution |
|-------|----------|
| No traces appear | Check services sending to Jaeger agent |
| Agent can't reach collector | Verify network policy: `telnet jaeger-collector 14250` |
| Elasticsearch full | Delete old indices: `curl -X DELETE http://elasticsearch:9200/jaeger-*` |
| UI shows "No data" | Wait 5 min for first traces, then reload |
| High latency on tracing | Reduce span verbosity, batch operations |

---

## Next: Caching

See [Redis Caching Guide](REDIS_CACHING.md) to add caching for API responses.

---

*Phase 8d Documentation — Jaeger Distributed Tracing*
