# Quick Facebook Token Setup

## ⚡ Get Your Token in 2 Minutes

### 1. Go to Graph API Explorer
```
https://developers.facebook.com/tools/explorer
```

### 2. Steps:
- Log in with your Facebook account
- At the top right, select your app (if you don't have one, create one first)
- Make sure "Get Token" shows a page token
- Click "Get Token" → "Get Page Access Token"
- Select the page you want posts from
- Copy the token (looks like this):
  ```
  EAAbaBla1234567890AbcDefGhIjKlMnOpQrStUvWxYzAbCdEfGhIjKlMnOpQrStUvWxYzAbCdEfGhIjKlMnOpQrStUvWxYzAbCdEfGhIjKlMnOpQrStUvWxYzAbCdEfGhIjKlMnOpQrStUvWxYz
  ```

## ✅ To Test Your Token Works:

**PowerShell:**
```powershell
$token = "YOUR_TOKEN_HERE"

# Test 1: Verify token is valid
Invoke-WebRequest "https://graph.facebook.com/me?access_token=$token" -UseBasicParsing | 
  Select-Object -ExpandProperty Content | ConvertFrom-Json

# Should return your Facebook page info
```

## 📝 Configure in Backend

**Option A: Quick Test (Simple Backend)**

Edit `simple-backend/.env` and add:
```env
FACEBOOK_ACCESS_TOKEN=YOUR_TOKEN_HERE
FACEBOOK_GRAPH_API_BASE=https://graph.facebook.com/v20.0
```

Then restart:
```powershell
cd D:\product\viralvine\simple-backend
npm start
```

**Option B: Rust Backend**

Edit `secure-stack/api-rust/.env` and add:
```env
FACEBOOK_ACCESS_TOKEN=YOUR_TOKEN_HERE
```

## 🧪 Test Fetching Posts

```powershell
# Get page ID first
$pageId = "YOUR_PAGE_ID"  # e.g., 123456789
$token = "YOUR_TOKEN_HERE"

$url = "https://graph.facebook.com/v20.0/$pageId/feed?fields=message,created_time,link&limit=5&access_token=$token"

$response = Invoke-WebRequest $url -UseBasicParsing
$posts = $response.Content | ConvertFrom-Json

Write-Host "Found $($posts.data.Count) posts"
$posts.data | ForEach-Object {
  Write-Host "- $($_.message)" -ForegroundColor Cyan
  Write-Host "  Created: $($_.created_time)" -ForegroundColor Gray
}
```

## 🔍 Find Your Page ID

```powershell
$token = "YOUR_TOKEN_HERE"

# Get all pages connected to your account
$response = Invoke-WebRequest "https://graph.facebook.com/me/accounts?access_token=$token" -UseBasicParsing
$pages = $response.Content | ConvertFrom-Json

$pages.data | ForEach-Object {
  Write-Host "$($_.name) - ID: $($_.id)" -ForegroundColor Green
}
```

## 💾 Save Configuration

Once you have your token, update the `.env` file:

**simple-backend/.env:**
```env
# Database Configuration
DB_USER=postgres
DB_HOST=localhost
DB_NAME=viralvine
DB_PASSWORD=postgres
DB_PORT=5432

# Server Configuration
PORT=3002
NODE_ENV=development

# Facebook Configuration
FACEBOOK_GRAPH_API_BASE=https://graph.facebook.com/v20.0
FACEBOOK_ACCESS_TOKEN=YOUR_TOKEN_HERE
FACEBOOK_INGEST_LIMIT_PER_SOURCE=10
```

## ✨ That's It!

Your backend can now:
✅ Fetch posts from Facebook pages  
✅ Store them in the database  
✅ Serve them via API  
✅ Moderate them in the admin panel  

---

**Next Steps:**
1. Get your token from Graph API Explorer
2. Update `.env` file
3. Restart backend
4. Test with PowerShell command above
5. Posts will appear in database and API
