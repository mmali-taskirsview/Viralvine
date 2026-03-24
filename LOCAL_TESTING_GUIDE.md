# Ad Infrastructure End-to-End Testing Guide

Complete guide to validate that the in-app advertising infrastructure works correctly locally before production deployment.

---

## Prerequisites

- PostgreSQL 13+ running locally
- Node.js 18+ 
- ViralVine backend running on port 3001
- Admin dashboard running on port 3000

---

## Step 1: Database Setup

### 1.1 Create / Reset Database

```bash
# Connect to PostgreSQL
psql -U postgres

# Create fresh database (if not exists)
CREATE DATABASE viralvine;
\c viralvine

# Run schema migrations
\i /path/to/setup_database_simple.sql
```

### 1.2 Seed Test Data

Populate ad events for the last 14 days:

```bash
cd simple-backend
psql -U postgres -d viralvine -f seed_ad_events.sql
```

You should see output like:
```
 total_events
--------------
       1000

 placements
-----------
        8

 networks
---------
        4

 total_revenue
---------------
     1,234.56
```

### 1.3 Verify Data in Database

```bash
psql -U postgres -d viralvine

-- Check events exist
SELECT COUNT(*) FROM ad_events;

-- Check network distribution
SELECT network, COUNT(*), SUM(revenue) 
FROM ad_events 
GROUP BY network 
ORDER BY network;

-- Check recent events
SELECT placement_id, network, event, revenue, created_at 
FROM ad_events 
ORDER BY created_at DESC 
LIMIT 10;
```

---

## Step 2: Start Backend Services

### 2.1 Start PostgreSQL (if using Docker)

```bash
cd secure-stack/infra
docker compose up -d postgres
docker compose ps   # Verify running
```

### 2.2 Configure Backend Environment

```bash
cd simple-backend
cp .env.example .env

# Edit .env with your settings (defaults should work locally)
# DB_HOST=localhost
# DB_PORT=5432
# DB_USER=postgres
# DB_PASSWORD=postgres
# DB_NAME=viralvine
# PORT=3001
```

### 2.3 Install & Start Backend

```bash
cd simple-backend
npm install
npm start

# Expected output:
# Server running on http://localhost:3001
# Database connected successfully
# Available endpoints:
#   GET  http://localhost:3001/health
#   GET  http://localhost:3001/api/ads/stats
#   GET  http://localhost:3001/api/ads/trends
#   GET  http://localhost:3001/api/ads/attribution
```

---

## Step 3: Test API Endpoints

### 3.1 Run Comprehensive Test Suite

```bash
cd simple-backend

# Run automated test flow (simulates events + validates responses)
node test-ads-flow.js

# Expected output (example):
# ✅ Backend is alive
# ✅ Found 8 placements
# ✅ Configured networks: AdMob, Meta Audience Network, AppLovin, Unity Ads
# ✅ 120 events sent, 0 failed
# ✅ Total impressions: 1,250
# ✅ Total clicks: 187
# ✅ Total revenue: $1,456.22
# ✅ Overall eCPM: $1.165
# ✅ Placement trends: 8 placements
# ✅ Network trends: 4 networks
# ✅ Attribution rows: 32 placement × network combinations
```

### 3.2 Manual Endpoint Testing

**Health Check:**
```bash
curl http://localhost:3001/health
```

**Get Ad Configuration:**
```bash
curl http://localhost:3001/api/ads/config | jq .
```

**Get Stats (All Time):**
```bash
curl http://localhost:3001/api/ads/stats | jq '.data | {totals, placements: (.placements | length)}'
```

**Get Trends (14 Days):**
```bash
curl "http://localhost:3001/api/ads/trends?days=14" | jq '.data | {placements: (.placements | length), networkTrends: (.networkTrends | length), networkStats}'
```

**Get Attribution (7 Days):**
```bash
curl "http://localhost:3001/api/ads/attribution?days=7" | jq '.data | {matrix: (.matrix | length), placementTotals: (.placementTotals | length), networkTotals: (.networkTotals | length)}'
```

**Send Test Event:**
```bash
curl -X POST http://localhost:3001/api/ads/events \
  -H "Content-Type: application/json" \
  -d '{
    "placementId": "banner_home",
    "event": "impression",
    "revenue": 1.50,
    "network": "admob"
  }' | jq .
```

---

## Step 4: Test Admin Dashboard

### 4.1 Start Next.js Frontend

```bash
cd secure-stack/web-next
npm install
npm run dev

# Opens on http://localhost:3000
```

### 4.2 Access Admin Dashboard

1. Navigate to: http://localhost:3000/admin
2. Login with admin credentials (or generate a test token)
3. Verify you can see:
   - ✅ Moderation queue
   - ✅ Bulletin statistics
   - ✅ "Ads Performance" section with controls
   - ✅ Placement trends (sparklines)
   - ✅ "Ad Networks Comparison" table
   - ✅ "Network Trends" section (filterable)
   - ✅ "Revenue Attribution" matrix

### 4.3 Test Dashboard Features

**Placement Sparklines:**
- Click on different placements in the filter dropdown
- Verify sparklines update
- Check eCPM values match /api/ads/trends response

**Network Comparison:**
- Verify all networks listed
- eCPM color coding correct (green >$2, yellow >$1, gray ≤$1)
- Revenue values match backend

**Network Trends:**
- Click network filter dropdown
- Verify trends update for selected network
- Check last 5 days detail view accuracy

**Attribution Matrix:**
- Scroll horizontally to see all networks
- Verify placement × network combinations
- Check revenue sorted descending
- Verify eCPM color coding

**Auto-Refresh:**
- Enable auto-refresh
- Set interval to 30s
- Verify "Refresh Xyzs" indicator updates
- Disable, send new event, re-enable
- Verify count increases

---

## Step 5: Test Webhook Endpoints

### 5.1 Simulate Meta Postback

```bash
curl -X POST http://localhost:3001/api/ads/meta-postback \
  -H "Content-Type: application/json" \
  -d '{
    "placement_id": "banner_home",
    "event": "impression",
    "revenue_micros": 1500000
  }'

# Expected response: { "status": "ok" }
```

### 5.2 Simulate AppLovin Webhook

```bash
curl -X POST http://localhost:3001/api/ads/applovin-webhook \
  -H "Content-Type: application/json" \
  -d '{
    "ad_unit_id": "interstitial_break",
    "event_type": "impression",
    "revenue_cents": 150
  }'

# Expected response: { "status": "processed" }
```

### 5.3 Simulate Unity Postback

```bash
curl -X POST http://localhost:3001/api/ads/unity-postback \
  -H "Content-Type: application/json" \
  -d '{
    "placement_id": "rewarded_bonus",
    "event": "impression",
    "revenue": 0.50
  }'

# Expected response: { "status": "ok" }
```

### 5.4 Verify Webhooks Persisted

Check database for webhook events:

```bash
psql -U postgres -d viralvine

SELECT 
  network, 
  COUNT(*) as events, 
  SUM(revenue) as revenue 
FROM ad_events 
WHERE created_at > NOW() - INTERVAL '5 minutes'
GROUP BY network;
```

---

## Step 6: Test Mediation Configuration

### 6.1 Verify Ad Config Includes All Networks

```bash
curl http://localhost:3001/api/ads/config | jq '.providers'

# Expected output should show all 4 networks with priorities
```

### 6.2 Verify Placements Configuration

```bash
curl http://localhost:3001/api/ads/config | jq '.placements'

# Should list all 8 placements:
# - banner_home, native_feed, banner_submit, banner_admin
# - banner_admin_login, interstitial_break, rewarded_bonus, app_open
```

---

## Step 7: Data Flow Validation

### 7.1 Full Event Lifecycle

Run this sequence to validate complete flow:

```bash
# 1. Send impression event
curl -X POST http://localhost:3001/api/ads/events \
  -H "Content-Type: application/json" \
  -d '{"placementId":"banner_home","event":"impression","revenue":2.50,"network":"admob"}'

# 2. Wait 1 second
sleep 1

# 3. Fetch stats - should show +1 impression
curl http://localhost:3001/api/ads/stats | jq '.data.totals.impressions'

# 4. Fetch trends - should include today's data
curl http://localhost:3001/api/ads/trends?days=1 | jq '.data.placements[0].series[0]'

# 5. Fetch attribution - should show banner_home + admob combo
curl http://localhost:3001/api/ads/attribution?days=1 | jq '.data.matrix[] | select(.placement_id=="banner_home" and .network=="admob")'
```

Expected results:
- ✅ Stats increased
- ✅ Trends show today's data
- ✅ Attribution shows placement × network combo with revenue

### 7.2 Verify Database Atomicity

Run 100 parallel events:

```bash
cd simple-backend

# Send 100 events rapidly
for i in {1..100}; do
  curl -X POST http://localhost:3001/api/ads/events \
    -H "Content-Type: application/json" \
    -d "{\"placementId\":\"banner_home\",\"event\":\"click\",\"revenue\":0,\"network\":\"admob\"}" &
done
wait

# Check database - should have exactly 100 new click events
psql -U postgres -d viralvine -c "SELECT COUNT(*) FROM ad_events WHERE event='click' AND network='admob';"
```

---

## Step 8: Performance Validation

### 8.1 Query Response Times

```bash
# Measure trends endpoint (should be <500ms with 1000 events)
time curl -s "http://localhost:3001/api/ads/trends?days=14" > /dev/null

# Measure attribution endpoint (should be <500ms)
time curl -s "http://localhost:3001/api/ads/attribution?days=7" > /dev/null

# Measure stats endpoint (should be <300ms)
time curl -s "http://localhost:3001/api/ads/stats" > /dev/null
```

### 8.2 Load Test (Optional)

Generate 10,000 events and measure performance:

```bash
cd simple-backend

# Generate many events
for i in {1..10000}; do
  placementIdx=$((RANDOM % 8))
  networkIdx=$((RANDOM % 4))
  PLACEMENT_ID=$(echo "banner_home native_feed banner_submit banner_admin banner_admin_login interstitial_break rewarded_bonus app_open" | cut -d' ' -f$((placementIdx+1)))
  NETWORK=$(echo "admob meta applovin unity" | cut -d' ' -f$((networkIdx+1)))
  
  curl -s -X POST http://localhost:3001/api/ads/events \
    -H "Content-Type: application/json" \
    -d "{\"placementId\":\"$PLACEMENT_ID\",\"event\":\"impression\",\"revenue\":$((RANDOM % 350 + 50))/100,\"network\":\"$NETWORK\"}" > /dev/null &
  
  # Keep at most 50 parallel jobs
  if (( $(jobs -r -p | wc -l) >= 50 )); then
    wait -n
  fi
done
wait

# Verify all events stored
psql -U postgres -d viralvine -c "SELECT COUNT(*) FROM ad_events;"

# And measure endpoint performance again
time curl -s "http://localhost:3001/api/ads/trends?days=14" > /dev/null
```

---

## Troubleshooting

### Database Connection Error

```
Error: connect ECONNREFUSED 127.0.0.1:5432
```

**Solution:**
- Ensure PostgreSQL is running: `psql -c "SELECT 1"`
- Check PORT in .env matches
- Verify user/password correct

### Trends Endpoint Empty

```
{ "data": { "placements": [], "networkTrends": [] } }
```

**Solution:**
- Run seed_ad_events.sql to populate data
- Check events in database: `SELECT COUNT(*) FROM ad_events;`
- Verify date range in query (maybe all data is >14 days old)

### Attribution Endpoint 404

```
Cannot POST /api/ads/attribution
```

**Solution:**
- Ensure backend code is updated (git pull latest)
- Restart backend: `npm start`
- Verify endpoint registered: Check server output logs

### Dashboard Not Showing Ads Data

**Solution:**
1. Verify backend is running: `curl http://localhost:3001/health`
2. Check NEXT_PUBLIC_ADS_API_BASE_URL in .env.local: `echo $NEXT_PUBLIC_ADS_API_BASE_URL`
3. Check browser console for CORS errors
4. Verify admin token has proper permissions

---

## Success Criteria

✅ All tests pass if:

- [ ] Database seed populates 1000+ events
- [ ] Test script (`test-ads-flow.js`) completes without errors
- [ ] Health check returns 200
- [ ] Stats endpoint shows totals > 0
- [ ] Trends endpoint returns placements and networks
- [ ] Attribution endpoint returns matrix with combinations
- [ ] Dashboard displays all ads sections
- [ ] Sparklines render with data
- [ ] Network comparison table populates
- [ ] Attribution matrix shows placement × network combos
- [ ] Admin can toggle auto-refresh
- [ ] Webhooks persist events to database
- [ ] All endpoints respond in <1 second

---

## Next Steps

Once local testing passes:

1. **Production Credentials** — Get real AdMob app/unit IDs
2. **Mobile Build** — Follow EAS build guide in SETUP_GUIDE.md
3. **Live Webhooks** — Configure Meta/AppLovin/Unity postback URLs
4. **Monitoring** — Set up alerts for failed webhooks

---

## Support

For issues, check:
- Backend logs: `tail -f simple-backend/logs/*.log`
- Database logs: `docker compose logs postgres`
- Frontend console: Browser DevTools → Console tab
