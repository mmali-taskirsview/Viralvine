# Phase 8e: Background Job Queue Implementation Guide

**Phase 8e Component**: Async Job Processing  
**Purpose**: Handle long-running tasks asynchronously without blocking API responses  
**Framework**: Bull/BullMQ (Node.js), Redis-backed (Rust)  
**Status**: Ready to deploy  

---

## What is a Background Job Queue?

A background job queue allows your application to:
- **Handle long-running tasks** (reports, exports, video encoding)
- **Retry failed operations** automatically with exponential backoff
- **Prioritize tasks** (critical tasks first)
- **Offload heavy processing** from request handlers
- **Process at scale** with multiple workers
- **Track progress** of jobs
- **Recover from failures** gracefully

### Architecture

```
┌─────────────────────────────────────────────────┐
│                   Application                   │
│                                                 │
│  1. User requests report generation             │
│  2. Create job, return job_id immediately       │
│  3. Job sits in Redis queue                     │
└──────────────────┬──────────────────────────────┘
                   │ Push job
┌──────────────────▼──────────────────────────────┐
│         Redis Queue (persistent)                │
│  - webhooks       {5 jobs}                      │
│  - emails         {12 jobs}                     │
│  - reports        {3 jobs}     ◄─── Poll every ~1s
│  - exports        {1 job}                       │
│  - cleanup        {scheduled}                   │
└──────────────────┬──────────────────────────────┘
                   │
    ┌──────────────┼──────────────┐
    ▼              ▼              ▼
 ┌────────┐   ┌────────┐   ┌────────┐
 │Worker 1│   │Worker 2│   │Worker 3│  ◄─── Process jobs
 │Webhooks│   │Email   │   │Reports │
 │Handler │   │Handler │   │Handler │
 └────────┘   └────────┘   └────────┘
    │            │            │
    ▼            ▼            ▼
  Result (stored + notification sent)
```

---

## Quick Start

### Node.js Setup

**1. Install Dependencies**

```bash
npm install bull ioredis
```

**2. Create queue manager**

```javascript
const { JobQueueManager, handleWebhook, handleEmail } = require('./lib/job-queue');

const jobQueue = new JobQueueManager();

// Initialize and process queues
await jobQueue.processWebhookQueue(handleWebhook);
await jobQueue.processEmailQueue(handleEmail);
```

**3. Enqueue jobs**

```javascript
// From your API handler
app.post('/api/campaigns', async (req, res) => {
  const campaign = await db.createCampaign(req.body);
  
  // Enqueue webhook delivery
  await jobQueue.enqueueWebhook({
    webhook_id: 'wh_123',
    event_type: 'campaign.created',
    url: 'https://example.com/webhook',
    payload: { campaign_id: campaign.id },
    headers: { 'X-Event-Type': 'campaign.created' },
  });
  
  res.json(campaign);
});
```

### Rust Setup

**1. Add to Cargo.toml**

```toml
[dependencies]
redis = { version = "0.24", features = ["connection-manager", "tokio-comp"] }
tokio = { version = "1", features = ["full"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
uuid = { version = "1", features = ["v4", "serde"] }
chrono = { version = "0.4", features = ["serde"] }
async-trait = "0.1"
```

**2. Use job queue module**

```rust
use your_app::job_queue::{RedisJobQueue, WebhookJob};

let job_queue = RedisJobQueue::new(
    "redis://redis.viralvine:6379",
    "viralvine"
).await?;

// Enqueue webhook
let job_id = job_queue.enqueue_webhook("webhooks", WebhookJob {
    webhook_id: "wh_123".to_string(),
    event_type: "campaign.created".to_string(),
    url: "https://example.com/webhook".to_string(),
    payload: serde_json::json!({"campaign_id": "c123"}),
    headers: Default::default(),
}).await?;
```

---

## Built-in Job Types

### 1. Webhook Delivery

```javascript
// Enqueue
await jobQueue.enqueueWebhook({
  webhook_id: 'wh_123',
  event_type: 'campaign.created',
  url: 'https://example.com/webhook',
  payload: { campaign_id: 'c_123', status: 'active' },
  headers: { 'X-Signature': 'hmac_signature' },
});

// Automatically retries 3 times with exponential backoff
// Jitter prevents thundering herd
```

**Configuration:**
- Queue workers: 5 (parallel webhooks)
- Timeout: 10 seconds
- Retries: 3 attempts
- Backoff: 2s → 4s → 8s

### 2. Email Delivery

```javascript
await jobQueue.enqueueEmail({
  email_id: 'em_456',
  to: ['user@example.com'],
  subject: 'Campaign Report: March 2026',
  html_body: '<h1>Your Report</h1>...',
  text_body: 'Your Report...',
  from: 'reports@viralvine.com',
});
```

**Configuration:**
- Queue workers: 10 (high volume)
- Timeout: 30 seconds
- Retries: 3 attempts
- Priority: High (10)

### 3. Report Generation

```javascript
await jobQueue.enqueueReport({
  report_id: 'rep_789',
  user_id: 'user_123',
  campaign_id: 'campaign_456',
  date_range: [new Date('2026-03-01'), new Date('2026-03-31')],
  metrics: ['impressions', 'clicks', 'conversions', 'roas'],
});

// Check progress
const job = await jobQueue.getJobDetails('reports', 'rep_789');
console.log(`Progress: ${job.progress}%`);
// Output: Progress: 45%
```

**How it works:**
1. Fetch campaign and ad data (0-25%)
2. Calculate metrics from analytics (25-60%)
3. Generate PDF/Excel file (60-85%)
4. Upload to S3 (85-100%)

### 4. Data Export

```javascript
await jobQueue.enqueueExport({
  export_id: 'exp_111',
  user_id: 'user_123',
  export_type: 'campaigns', // or 'reports', 'analytics'
  filters: {
    date_from: '2026-03-01',
    date_to: '2026-03-31',
    status: 'active',
  },
  format: 'csv', // or 'json', 'excel'
});
```

**Includes:**
- All user's campaigns, ads, metrics
- Customizable date range and filters
- Multiple format support

### 5. Facebook Data Ingestion

```javascript
await jobQueue.enqueueFacebookIngest({
  campaign_id: 'campaign_456',
  ad_account_id: 'act_123456789',
  date: '2026-03-18',
  metrics: ['impressions', 'clicks', 'spend', 'conversions'],
});
```

**Runs daily** to fetch latest metrics from Facebook Ads API.

### 6. Image Processing

```javascript
await jobQueue.enqueueImageProcess({
  image_id: 'img_222',
  source_url: 'https://s3.example.com/originals/image.jpg',
  operations: [
    { Resize: { width: 1200, height: 630 } },  // For preview
    { Thumbnail: { size: 200 } },              // For thumbnail
    { Compress: { quality: 85 } },             // For web
  ],
  output_bucket: 'processed-images',
});
```

### 7. Cleanup Jobs

```javascript
await jobQueue.enqueueCleanup({
  cleanup_type: 'expired_tokens',
  retention_days: 30,
});

// Runs automatically via cron: daily at 2 AM
```

---

## Using Job Queues

### From API Handler

```javascript
// POST /api/campaigns
app.post('/api/campaigns', async (req, res) => {
  // 1. Create campaign immediately
  const campaign = await Campaign.create(req.body);
  
  // 2. Enqueue async tasks
  await jobQueue.enqueueWebhook({
    webhook_id: generateId(),
    event_type: 'campaign.created',
    url: campaign.webhook_url,
    payload: campaign.toJSON(),
  });
  
  // 3. Return immediately
  res.status(201).json({ 
    id: campaign.id,
    status: 'created',
    webhook_status: 'queued', // User can poll for webhook result
  });
});
```

### Polling Job Status

```javascript
// Client polls for job result
app.get('/api/jobs/:queueName/:jobId', async (req, res) => {
  const job = await jobQueue.getJobDetails(
    req.params.queueName,
    req.params.jobId
  );
  
  res.json({
    id: job.id,
    state: job.state, // 'waiting', 'active', 'completed', 'failed'
    progress: job.progress, // 0-100%
    result: job.returnValue, // When completed
    error: job.failedReason, // When failed
  });
});
```

### Webhook Event Notifications

```javascript
// JobQueueManager can emit events
jobQueue.on('completed', (job) => {
  // Notify user via WebSocket, Server-Sent Events, etc.
  io.emit(`job:${job.id}:completed`, job.returnvalue);
});

jobQueue.on('failed', (job, err) => {
  io.emit(`job:${job.id}:failed`, { error: err.message });
});

jobQueue.on('progress', (job, progress) => {
  io.emit(`job:${job.id}:progress`, progress);
});
```

---

## Queue Statistics & Monitoring

### View Queue Stats

```javascript
const stats = await jobQueue.getAllQueueStats();

// Output:
{
  webhooks: {
    queue: 'webhooks',
    waiting: 5,
    active: 2,
    completed: 1523,
    failed: 12,
    delayed: 0,
    recent_failures: [
      {
        id: 'webhook_123',
        failedReason: 'HTTP 500: Internal Server Error',
        timestamp: 1710768314000,
      }
    ]
  },
  emails: {
    queue: 'emails',
    waiting: 8,
    active: 10,
    completed: 8453,
    failed: 2,
    ...
  }
}
```

### In Prometheus

Add metrics export:

```typescript
// Export Bull metrics to Prometheus
const client = require('prom-client');

const queueJobs = new client.Gauge({
  name: 'bull_queue_jobs_total',
  help: 'Total jobs in queue',
  labelNames: ['queue', 'state'],
});

setInterval(async () => {
  const stats = await jobQueue.getAllQueueStats();
  for (const [queueName, queueStats] of Object.entries(stats)) {
    queueJobs.set({ queue: queueName, state: 'waiting' }, queueStats.waiting);
    queueJobs.set({ queue: queueName, state: 'active' }, queueStats.active);
    queueJobs.set({ queue: queueName, state: 'completed' }, queueStats.completed);
    queueJobs.set({ queue: queueName, state: 'failed' }, queueStats.failed);
  }
}, 30000); // Update every 30s
```

### Grafana Dashboard

Create dashboard with:
- Queue depth over time
- Job success rate
- Job processing latency (p50, p95, p99)
- Recent failures
- Worker utilization

---

## Error Handling & Retries

### Automatic Retries

By default, jobs retry with exponential backoff:

```
Attempt 1: Fails immediately
Wait 2s
Attempt 2: Fails after 5 seconds
Wait 4s
Attempt 3: Fails after 8 seconds
Give up and move to failed queue
```

### Exponential Backoff Formula

```
delay = initial_delay * (multiplier ^ attempt)
max_delay = 30s

Attempt 1: 2s
Attempt 2: 4s (2 * 2^1)
Attempt 3: 8s (2 * 2^2)
```

### Circuit Breaker Pattern

```javascript
async function handleWebhookWithCircuitBreaker(webhookData) {
  const circuitBreaker = new CircuitBreaker(webhook => {
    return fetch(webhook.url, { body: JSON.stringify(webhook.payload) });
  });
  
  // After 10 failures in 1 minute, open circuit (don't retry)
  // After 30s of open, try again with 1 request
  
  try {
    return await circuitBreaker.fire(webhookData);
  } catch (err) {
    if (circuitBreaker.isOpen()) {
      console.log('Circuit open - skipping retries');
      // Store for manual retry later
      await failedWebhooks.add(webhookData);
    }
    throw err;
  }
}
```

### Dead Letter Queue

```javascript
// After all retries fail
queue.on('failed', async (job, err) => {
  if (job.attemptsMade >= job.opts.attempts) {
    // Move to dead letter queue
    await db.deadLetterQueue.add({
      queue: job.queue.name,
      jobId: job.id,
      data: job.data,
      error: err.message,
      timestamp: new Date(),
    });
    
    // Alert operator
    await alertSlack(`Job ${job.id} moved to DLQ after ${job.attemptsMade} attempts`);
  }
});
```

---

## Production Best Practices

### 1. Set Appropriate Concurrency

```javascript
// Per queue based on resource usage
queue.process(5, handler); // webhooks: 5 parallel
queue.process(10, handler); // emails: 10 parallel
queue.process(2, handler);  // reports: 2 parallel (CPU intensive)
queue.process(1, handler);  // exports: 1 parallel (memory intensive)
```

### 2. Use Job IDs

```javascript
// Idempotent job IDs prevent duplicates
const job = await queue.add(data, {
  jobId: `webhook_${webhook_id}_${Date.now()}`,
});

// If same ID queued twice, Bull deduplicates
```

### 3. Set Timeouts

```javascript
queue.add(data, {
  timeout: 30000,  // 30s timeout for webhooks
  // throws if not completed in time
  removeOnComplete: true,
  removeOnFail: false, // Keep failed jobs for debugging
});
```

### 4. Clean Up Old Jobs

```javascript
// Keep last 1000 completed jobs, delete rest
queue.clean(3600000, 1000); // Every hour, keep 1000

// Keep failed jobs forever for debugging
// Manually delete after analysis
```

### 5. Health Checks

```javascript
app.get('/health/queues', async (req, res) => {
  const stats = await jobQueue.getAllQueueStats();
  
  let ok = true;
  for (const [queue, stats] of Object.entries(stats)) {
    const failureRate = stats.failed / (stats.failed + stats.completed) || 0;
    if (failureRate > 0.05) {
      // More than 5% failure rate
      ok = false;
    }
  }
  
  res.status(ok ? 200 : 503).json({
    status: ok ? 'healthy' : 'degraded',
    stats,
  });
});
```

---

## Monitoring & Debugging

### View Queues in Real-Time

```bash
# Install Bull Board (web UI)
npm install @bull-board/express @bull-board/ui

# Create routes
app.use('/admin/queues', createBullBoard([
  new BullAdapter(webhookQueue),
  new BullAdapter(emailQueue),
  new BullAdapter(reportQueue),
]));

# Access at http://localhost:3000/admin/queues
```

### Logs

```javascript
queue.on('completed', job => {
  console.log(`✓ Job ${job.id} completed in ${Date.now() - job.processedOn}ms`);
});

queue.on('failed', (job, err) => {
  console.error(`✗ Job ${job.id} failed: ${err.message}`);
});

queue.on('stalled', job => {
  console.warn(`⚠ Job ${job.id} stalled (timeout?)`);
});
```

### Redis Monitoring

```bash
# Connect to Redis
kubectl exec -it deployment/redis -n viralvine -- redis-cli

# List all queues
KEYS "*:*"

# Check queue depth
LLEN bull:webhooks:waiting

# View failed jobs
LRANGE bull:webhooks:failed 0 -1
```

---

## Scaling Job Processing

### Add More Workers

```bash
# Start multiple instances of job processor
# Each instance connects to same Redis

NODE_ENV=production node worker.js &
NODE_ENV=production node worker.js &
NODE_ENV=production node worker.js &

# Bull automatically distributes work
```

### Kubernetes Deployment

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: job-workers
spec:
  replicas: 3
  template:
    spec:
      containers:
      - name: worker
        image: your-app:latest
        command: ["node", "worker.js"]
        resources:
          requests:
            memory: "512Mi"
            cpu: "500m"
          limits:
            memory: "1Gi"
            cpu: "1000m"
```

### Worker Health Checks

```javascript
// Liveness probe (is process alive?)
app.get('/health/live', (req, res) => {
  res.json({ status: 'alive' });
});

// Readiness probe (is worker processing jobs?)
let lastJobTime = Date.now();
queue.on('completed', () => { lastJobTime = Date.now(); });

app.get('/health/ready', (req, res) => {
  const staleness = Date.now() - lastJobTime;
  if (staleness > 30000) {
    return res.status(503).json({ status: 'stalled' });
  }
  res.json({ status: 'ready' });
});
```

---

## Environment Variables

```bash
# Redis connection
REDIS_URL=redis://redis.viralvine:6379

# Queue configuration
QUEUE_MAX_ATTEMPTS=3
QUEUE_BACKOFF_DELAY=2000
QUEUE_BACKOFF_MULTIPLIER=2

# Webhooks
WEBHOOK_TIMEOUT=10000
WEBHOOK_WORKERS=5

# Reports
REPORT_TIMEOUT=300000
REPORT_WORKERS=2

# Rate limiting (jobs per minute)
WEBHOOK_RATE_LIMIT=1000
EMAIL_RATE_LIMIT=500
```

---

## Common Issues & Solutions

| Issue | Cause | Solution |
|-------|-------|----------|
| Jobs not running | Workers not started | `npm run start:workers` |
| Job timeout | Task too slow | Increase timeout, optimize code |
| Redis memory full | Too many queued jobs | Delete old jobs, scale workers |
| Duplicate jobs | Same job ID twice | Use unique IDs |
| Job stuck in active | Worker crashed | Restart worker, Bull auto-recovers |
| High latency | Too few workers | Increase concurrency |

---

## Next Steps

1. **Deploy**: Add job queue module to backend
2. **Implement handlers** for webhook, email, reports
3. **Setup workers** in separate containers
4. **Monitor**: Add queue stats to Grafana
5. **Phase 8f**: API integrations (SendGrid, Stripe, etc.)

---

*Phase 8e Documentation — Background Job Queue*
