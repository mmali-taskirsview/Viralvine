# Facebook Integration Setup Guide

## 📱 Step 1: Create a Facebook App

1. Go to [Facebook Developers](https://developers.facebook.com)
2. Click "My Apps" → "Create App"
3. Choose "Business" as your app type
4. Fill in:
   - **App Name:** `viralvine-collector` (or your choice)
   - **App Purpose:** Choose "Analyze app performance and user engagement" or similar
   - **App Contacts:** Enter your email
5. Accept terms and create the app

## 🔑 Step 2: Get Your Access Token

### Method A: Using the Graph API Explorer (Quickest)

1. In your app dashboard, go to **Tools** → **Graph API Explorer**
2. Select your app from the dropdown (top right)
3. Select **Get Token** → **Get Page Access Token**
4. Choose the Facebook page you want to collect posts from
5. Copy the long token that appears

### Method B: Manual Token Generation

1. Go to **Settings** → **Basic**
2. Copy your **App ID** and **App Secret**
3. Create a URL:
```
https://graph.facebook.com/oauth/access_token?client_id=YOUR_APP_ID&client_secret=YOUR_APP_SECRET&grant_type=client_credentials
```
4. Paste in browser and copy the `access_token` value

## ⚙️ Step 3: Configure the Backend

### For Node.js Backend (simple-backend):

Edit `simple-backend/.env`:
```env
# Add these lines
FACEBOOK_GRAPH_API_BASE=https://graph.facebook.com/v20.0
FACEBOOK_ACCESS_TOKEN=your_long_token_here
FACEBOOK_INGEST_LIMIT_PER_SOURCE=10
```

### For Rust Backend (secure-stack/api-rust):

Edit `secure-stack/api-rust/.env`:
```env
FACEBOOK_ACCESS_TOKEN=your_long_token_here
FACEBOOK_GRAPH_API_BASE=https://graph.facebook.com/v20.0
FACEBOOK_INGEST_LIMIT_PER_SOURCE=10
AUTO_PUBLISH_TRUST_THRESHOLD=85
```

## 📊 Step 4: Add Facebook Page Sources

Insert Facebook pages into the database:

```powershell
# PowerShell
$env:Path += "C:\Program Files\PostgreSQL\16\bin"
$env:PGPASSWORD='postgres'

psql -U postgres -d viralvine -c "
INSERT INTO facebook_sources (page_id, page_name, division, district, default_category, trust_score, auto_publish_low_risk, is_active)
VALUES 
  ('PAGE_ID_1', 'Community News - Dhaka', 'Dhaka', 'Dhaka', 'problem', 70, false, true),
  ('PAGE_ID_2', 'Chittagong Updates', 'Chittagong', 'Chittagong', 'problem', 75, false, true),
  ('PAGE_ID_3', 'Sylhet Community', 'Sylhet', 'Sylhet', 'positive', 80, true, true);

SELECT * FROM facebook_sources;
"
```

## 🧪 Step 5: Test the Integration

### 1. Check if Access Token Works:
```powershell
$token = "your_access_token_here"
$response = Invoke-WebRequest "https://graph.facebook.com/v20.0/me?access_token=$token" -UseBasicParsing
$response.Content | ConvertFrom-Json | Format-List
```

Expected response shows your Facebook page info.

### 2. Fetch Posts from a Page:
```powershell
$pageId = "YOUR_PAGE_ID"
$token = "your_access_token_here"

$response = Invoke-WebRequest `
  "https://graph.facebook.com/v20.0/$pageId/posts?fields=message,created_time,link&access_token=$token" `
  -UseBasicParsing

$response.Content | ConvertFrom-Json | Format-List
```

### 3. Check Backend Integration:
```powershell
# The backend ingestion endpoint (if using Rust API)
curl http://localhost:8080/api/ingest/facebook-batch
```

## 📍 Step 6: Map Facebook Pages to Locations

Update the `facebook_sources` table with your pages:

```sql
UPDATE facebook_sources
SET 
  page_id = 'YOUR_ACTUAL_PAGE_ID',
  trust_score = 75
WHERE page_name = 'Community News - Dhaka';
```

## 🔐 Important Settings

| Setting | Value | Purpose |
|---------|-------|---------|
| `FACEBOOK_ACCESS_TOKEN` | Your token | Authentication with Facebook API |
| `FACEBOOK_INGEST_LIMIT_PER_SOURCE` | 10 | Posts to fetch per page per run |
| `AUTO_PUBLISH_TRUST_THRESHOLD` | 85 | Auto-publish if trust score > 85 |
| `FACEBOOK_GRAPH_API_BASE` | v20.0 | API version (update as needed) |

## 🛡️ Security Best Practices

1. **Never commit tokens to git** - Keep in `.env` (git-ignored)
2. **Rotate tokens regularly** - Generate new ones monthly
3. **Use Page Tokens not User Tokens** - More restrictive permissions
4. **Enable App Roles** - Separate permissions for developers/admins
5. **Monitor API usage** - Check Graph API dashboards for abuse

## 📋 Troubleshooting

### "Invalid Access Token"
- Token may have expired
- Check expiration date: `https://graph.facebook.com/debug_token?input_token=TOKEN&access_token=TOKEN`
- Generate a new token

### "User Does Not Have Permission"
- Using a user token instead of page token
- Page must be connected to your app
- Check app roles and permissions

### "No Posts Retrieved"
- Page might not have public posts
- Check date filters in query
- Verify `FACEBOOK_INGEST_LIMIT_PER_SOURCE` setting

## 🚀 Scheduling Automatic Ingestion

### With Node-cron (Backend):
```javascript
const cron = require('node-cron');

// Run every 6 hours
cron.schedule('0 */6 * * *', async () => {
  console.log('Fetching Facebook posts...');
  // Call Facebook ingestion function
});
```

### Windows Task Scheduler:
1. Open Task Scheduler
2. Create Basic Task
3. Set Trigger: Every 6 hours
4. Set Action: Run `node ingest_facebook.js`
5. Set Location: `D:\product\viralvine\simple-backend`

## 📞 Getting Help

**Facebook API Documentation:**
- [Graph API Reference](https://developers.facebook.com/docs/graph-api)
- [Pages API](https://developers.facebook.com/docs/pages)
- [Feed API](https://developers.facebook.com/docs/graph-api/reference/v20.0/page/feed)

**Common Endpoints Used:**
- Get page feed: `GET /v20.0/{page-id}/feed`
- Get page info: `GET /v20.0/{page-id}`
- Get post details: `GET /v20.0/{post-id}?fields=message,created_time`

---

**Next:** Configure your tokens and pages, then test with the endpoints above!
