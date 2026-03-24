# Phase 8f: API Integrations Framework Guide

**Phase 8f Component**: Third-Party Service Integration  
**Purpose**: Connect to external APIs (payment, email, SMS, social media)  
**Framework**: Circuit breakers, rate limiting, async retries  
**Status**: Ready to deploy  

---

## What is API Integration Framework?

This framework provides:
- **Unified client** for all third-party APIs
- **Circuit breakers** for fault tolerance
- **Rate limiting** per API and endpoint
- **Automatic retries** with exponential backoff
- **Request/response logging** for debugging
- **Webhook verification** for data integrity
- **Error handling** and graceful degradation

### Architecture

```
┌─────────────────────────────────────────────┐
│           Your Application                  │
│                                             │
│  - Send email                               │
│  - Process payment                          │
│  - Fetch Facebook metrics                   │
│  - Send SMS notification                    │
└──────────┬──────────────────────────────────┘
           │
    ┌──────┴──────────────────────────────┐
    │   Integration Manager               │
    │  - Routing                          │
    │  - Retries                          │
    │  - Logging                          │
    └────────┬─────────────────────────────┘
             │
    ┌────────┼────────┬──────────┬─────────┐
    ▼        ▼        ▼          ▼         ▼
┌────────┐┌────────┐┌────────┐┌────────┐┌────────┐
│SendGrid││Stripe  ││Facebook││Twilio  ││AWS SES │
│        ││        ││        ││        ││        │
│Circuit ││Circuit ││Circuit ││Circuit ││Circuit │
│Breaker ││Breaker ││Breaker ││Breaker ││Breaker │
└────────┘└────────┘└────────┘└────────┘└────────┘
    │        │        │          │         │
    └────────┴────────┴──────────┴─────────┘
             │
    External Services (Internet)
```

---

## Supported Services

### 1. SendGrid - Email Delivery
- Send templated & custom emails
- Batch sending
- Rate limit: 500 req/min
- Timeout: 10 seconds

### 2. Stripe - Payment Processing
- Create payment intents
- Manage subscriptions
- Create customers
- Rate limit: 100 req/min
- Webhook signature verification

### 3. Facebook Graph API - Ad Metrics
- Fetch campaign insights
- Get ad performance metrics
- Pull audience data
- Rate limit: 200 req/min

### 4. Twilio - SMS Delivery
- Send SMS messages
- Template-based messages
- Rate limit: 1000 req/min

### 5. AWS SES - Alternative Email
- Send emails via AWS
- Lambda integration
- Rate limit: variable per account

---

## Quick Start

### Node.js Setup

**1. Install Dependencies**

```bash
npm install axios opossum crypto
```

**2. Configure Services**

```javascript
const { IntegrationManager } = require('./lib/integrations');

const integrations = new IntegrationManager({
  SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
  FACEBOOK_ACCESS_TOKEN: process.env.FACEBOOK_ACCESS_TOKEN,
  TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
  TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
});
```

**3. Use in Your Code**

```javascript
// Send email
await integrations.sendEmail(
  'user@example.com',
  'from@viralvine.com',
  'Welcome to ViralVine',
  '<h1>Welcome!</h1>'
);

// Create payment
const payment = await integrations.createPayment(9999, 'usd'); // $99.99

// Get Facebook metrics
const metrics = await integrations.getFacebookMetrics(
  'act_123456789',
  '2026-03-01',
  '2026-03-31'
);
```

### Rust Setup

**Add to Cargo.toml:**

```toml
[dependencies]
reqwest = { version = "0.11", features = ["json"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["full"] }
chrono = { version = "0.4", features = ["serde"] }
```

**Use in Your Code:**

```rust
let config = IntegrationConfig {
    sendgrid_api_key: env::var("SENDGRID_API_KEY").ok(),
    stripe_secret_key: env::var("STRIPE_SECRET_KEY").ok(),
    facebook_access_token: env::var("FACEBOOK_ACCESS_TOKEN").ok(),
};

let integrations = IntegrationManager::new(&config);

// Send email
integrations.send_email(
    &["user@example.com"],
    "from@viralvine.com",
    "Welcome",
    "<h1>Welcome!</h1>"
).await?;
```

---

## Integration Guides

### Email via SendGrid

**Send Simple Email**

```javascript
await integrations.sendEmail(
  ['user@example.com', 'admin@example.com'],
  'campaigns@viralvine.com',
  'Your Campaign Report',
  htmlContent
);
```

**Send Templated Email**

```javascript
await integrations.sendTemplateEmail(
  'user@example.com',
  'campaigns@viralvine.com',
  'd-abc123xyz', // Template ID
  {
    campaign_name: 'Summer Sale',
    report_url: 'https://...',
    unsubscribe_link: 'https://...',
  }
);
```

**Verify Webhook Signature**

```javascript
const signature = req.headers['x-twilio-email-event-webhook-signature'];
const timestamp = req.headers['x-twilio-email-event-webhook-timestamp'];
const body = req.rawBody;

if (integrations.sendgrid.verifyWebhook(signature, timestamp, body)) {
  // Process webhook
}
```

**SendGrid Events to Monitor:**
- `bounce` - Email bounced
- `click` - User clicked link
- `open` - User opened email
- `unsubscribe` - User unsubscribed
- `spam_report` - Marked as spam

---

### Payments via Stripe

**Create Customer**

```javascript
const customer = await integrations.stripe.createCustomer(
  'user@example.com',
  'John Doe',
  { user_id: 'user_123' }
);
```

**Create Payment Intent**

```javascript
const payment = await integrations.stripe.createPaymentIntent(
  9999, // Amount in cents ($99.99)
  'usd',
  'Campaign subscription',
  { campaign_id: 'c_123' }
);

// Returns: { client_secret: 'pi_123...' }
// Send to frontend for payment completion
```

**Confirm Payment**

```javascript
const confirmed = await integrations.stripe.confirmPaymentIntent(
  paymentIntentId,
  paymentMethodId
);
```

**Create Subscription**

```javascript
const subscription = await integrations.stripe.createSubscription(
  customerId,
  'price_monthly_plan' // Price ID from Stripe
);
```

**Verify Webhook Signature**

```javascript
const signature = req.headers['stripe-signature'];
const isValid = integrations.stripe.verifyWebhook(
  signature,
  req.rawBody,
  process.env.STRIPE_WEBHOOK_SECRET
);

if (isValid) {
  const event = JSON.parse(req.body);
  if (event.type === 'payment_intent.succeeded') {
    // Handle successful payment
  }
}
```

**Stripe Events to Handle:**
- `payment_intent.created` - Payment initiated
- `payment_intent.succeeded` - Payment successful
- `payment_intent.payment_failed` - Payment failed
- `customer.subscription.created` - Subscription started
- `customer.subscription.deleted` - Subscription cancelled
- `charge.dispute.created` - Chargeback filed

---

### Facebook Ad Metrics

**Get Campaign Insights**

```javascript
const insights = await integrations.getFacebookMetrics(
  'act_123456789',
  '2026-03-01',
  '2026-03-31'
);

// Response:
{
  data: [
    {
      spend: '1500.00',
      impressions: '50000',
      clicks: '1200',
      conversions: '45',
      date_start: '2026-03-01',
      date_stop: '2026-03-01'
    },
    ...
  ]
}
```

**Available Metrics:**
- `spend` - Ad spend
- `impressions` - Number of impressions
- `clicks` - Link clicks
- `conversions` - Conversion events
- `ctr` - Click through rate
- `cpp` - Cost per purchase
- `cpc` - Cost per click
- `reach` - People reached
- `frequency` - Avg frequency

**Verify Webhook Signature**

```javascript
const signature = req.headers['x-hub-signature'];
const body = req.rawBody;

if (integrations.facebook.verifyWebhook(signature, body)) {
  // Process webhook
}
```

---

### SMS via Twilio

**Send SMS**

```javascript
await integrations.sendSMS(
  '+15551234567',
  'Your verification code is: 123456'
);
```

**Send from Template**

```javascript
await integrations.sendSMSTemplate(
  '+15551234567',
  'verification',
  { code: '123456' }
);
```

---

## Error Handling

### Circuit Breaker States

```
CLOSED (normal)
    │
    └─→ [5 consecutive failures]
        │
        └─→ OPEN (reject requests)
            │
            └─→ [30 second timeout]
                │
                └─→ HALF-OPEN (try one request)
                    │
                    ├─→ [success] → CLOSED
                    └─→ [failure] → OPEN
```

### Handling Circuit Open

```javascript
try {
  await integrations.sendEmail(...);
} catch (err) {
  if (err.message.includes('circuit')) {
    // Service is down, try fallback
    console.error('SendGrid down, retrying later');
    await jobQueue.enqueueEmail(emailData); // Retry via job queue
  }
}
```

### Retry Logic

```javascript
const retryWithBackoff = async (fn, maxAttempts = 3) => {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      
      const delay = Math.pow(2, attempt) * 1000; // Exponential backoff
      await new Promise(r => setTimeout(r, delay));
    }
  }
};

await retryWithBackoff(
  () => integrations.getFacebookMetrics(...),
  3
);
```

---

## Rate Limiting

Each service has independent rate limits:

| Service | Limit | Window | Burst |
|---------|-------|--------|-------|
| SendGrid | 500 | 1 min | 10 |
| Stripe | 100 | 1 min | 5 |
| Facebook | 200 | 1 min | 20 |
| Twilio | 1000 | 1 min | 100 |

### Implement Rate Limit Handling

```javascript
async function sendEmailWithRateLimit(to, subject, html) {
  try {
    await integrations.sendEmail(to, from, subject, html);
  } catch (err) {
    if (err.message.includes('Rate limit')) {
      // Queue for later
      await jobQueue.enqueueEmail({
        to, subject, html,
        delay: 60000 // Retry in 1 minute
      });
    }
  }
}
```

---

## Monitoring

### Health Checks

```javascript
app.get('/health/integrations', async (req, res) => {
  const status = integrations.getStatus();
  
  let ok = true;
  for (const [service, state] of Object.entries(status)) {
    if (state.state === 'open') {
      ok = false;
      console.warn(`${service} circuit breaker is open`);
    }
  }
  
  res.status(ok ? 200 : 503).json(status);
});

// Response:
{
  sendgrid: {
    state: 'closed',
    successCount: 1523,
    failureCount: 2
  },
  stripe: {
    state: 'closed',
    successCount: 456,
    failureCount: 0
  },
  facebook: {
    state: 'half-open',
    successCount: 12,
    failureCount: 8
  }
}
```

### Prometheus Metrics

```javascript
const apiCalls = new client.Counter({
  name: 'api_calls_total',
  help: 'API calls by service and status',
  labelNames: ['service', 'status'],
});

const apiLatency = new client.Histogram({
  name: 'api_call_duration_seconds',
  help: 'API call latency',
  labelNames: ['service'],
});

// Track calls
const start = Date.now();
try {
  const result = await service.call();
  apiCalls.inc({ service, status: 'success' });
  apiLatency.observe({ service }, (Date.now() - start) / 1000);
} catch (err) {
  apiCalls.inc({ service, status: 'error' });
}
```

---

## Security Best Practices

### API Keys
```bash
# Use environment variables, never hardcode
SENDGRID_API_KEY=sg_...
STRIPE_SECRET_KEY=sk_...
FACEBOOK_ACCESS_TOKEN=abc...

# Rotate quarterly
# Use IAM roles when possible (AWS)
# Enable API key restrictions
```

### Webhook Verification

Always verify webhook signatures:

```javascript
// SendGrid
const signature = req.headers['x-twilio-email-event-webhook-signature'];
if (!integrations.sendgrid.verifyWebhook(signature, body)) {
  return res.status(401).send('Unauthorized');
}

// Stripe
const signature = req.headers['stripe-signature'];
if (!integrations.stripe.verifyWebhook(signature, body)) {
  return res.status(401).send('Unauthorized');
}

// Facebook
const signature = req.headers['x-hub-signature'];
if (!integrations.facebook.verifyWebhook(signature, body)) {
  return res.status(401).send('Unauthorized');
}
```

### Request Signing

```javascript
// Sign outgoing requests to partner APIs
const hmac = crypto
  .createHmac('sha256', secret)
  .update(requestBody)
  .digest('hex');

headers['X-Signature'] = hmac;
```

---

## Testing

### Unit Tests

```javascript
test('circuit breaker opens after failures', async () => {
  const integration = new APIClient('test', 'https://...');
  
  for (let i = 0; i < 5; i++) {
    try {
      await integration.get('/endpoint'); // Fails
    } catch (err) {}
  }
  
  expect(integration.breaker.isOpen()).toBe(true);
});

test('rate limiter blocks after limit', async () => {
  const integration = new APIClient('test', 'https://...', 5);
  
  for (let i = 0; i < 5; i++) {
    await integration.get('/'); // OK
  }
  
  await expect(integration.get('/')).rejects.toThrow('Rate limit');
});
```

### Integration Tests

```bash
# Test with real services (staging)
npm run test:integration -- --environment=staging

# Test webhook handling
npm run test:webhooks

# Test retry logic
npm run test:retries
```

---

## Troubleshooting

| Issue | Cause | Solution |
|-------|-------|----------|
| API calls fail | Circuit open | Check upstream service status |
| Rate limit errors | Too many requests | Implement exponential backoff |
| Webhook verification fails | Wrong secret | Verify secret from provider |
| Timeout errors | Service slow | Increase timeout or retry |
| Payment fails | Invalid card | Check card details in Stripe |
| Email not delivered | Invalid address | Validate email format |
| Facebook auth fails | Token expired | Refresh access token |

---

## Environment Variables

```bash
# SendGrid
SENDGRID_API_KEY=sg_...
SENDGRID_FROM_EMAIL=sender@domain.com

# Stripe
STRIPE_SECRET_KEY=sk_...
STRIPE_PUBLIC_KEY=pk_...
STRIPE_WEBHOOK_SECRET=whsec_...

# Facebook
FACEBOOK_APP_ID=...
FACEBOOK_APP_SECRET=...
FACEBOOK_ACCESS_TOKEN=...
FACEBOOK_BUSINESS_ACCOUNT_ID=...

# Twilio
TWILIO_ACCOUNT_SID=...
TWILIO_AUTH_TOKEN=...
TWILIO_PHONE_NUMBER=+1...

# Configuration
API_TIMEOUT=10000
CIRCUIT_BREAKER_THRESHOLD=5
RATE_LIMIT_WINDOW=60000
```

---

## Next Steps

1. **Setup**: Add integration module to backend
2. **Configure**: Set environment variables
3. **Test**: Run integration tests
4. **Monitor**: Add Prometheus metrics
5. **Secure**: Rotate API keys, verify webhooks

---

*Phase 8f Documentation — API Integrations*
