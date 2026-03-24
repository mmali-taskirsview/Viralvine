# ViralVine API Documentation

Complete REST API reference for ViralVine Rust backend.

**Base URL:** `http://localhost:8080` (development) | Production URL (to be configured)

---

## 📋 Table of Contents

1. [Authentication](#authentication)
2. [Reports](#reports)
3. [Bulletins (Facebook Posts)](#bulletins)
4. [Admin Endpoints](#admin)
5. [Error Handling](#error-handling)
6. [Rate Limiting](#rate-limiting)
7. [Response Format](#response-format)

---

## Authentication

### Register
Create a new user account.

**Endpoint:** `POST /auth/register`

**Request:**
```bash
curl -X POST http://localhost:8080/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "username": "newuser",
    "email": "user@example.com",
    "password": "SecurePassword123!"
  }'
```

**Request Body:**
| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| username | string | Yes | 3-50 characters, alphanumeric |
| email | string | Yes | Valid email format |
| password | string | Yes | 8-128 characters |

**Response (201 Created):**
```json
{
  "success": true,
  "data": null,
  "message": "User created"
}
```

**Error Response (400 Bad Request):**
```json
{
  "success": false,
  "message": "Validation error",
  "errors": {
    "username": ["Must be between 3 and 50 characters"],
    "email": ["Invalid email format"],
    "password": ["Must be at least 8 characters"]
  }
}
```

**Error Response (409 Conflict):**
```json
{
  "success": false,
  "message": "Username or email already exists"
}
```

---

### Login
Authenticate and receive access/refresh tokens.

**Endpoint:** `POST /auth/login`

**Request:**
```bash
curl -X POST http://localhost:8080/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "identifier": "newuser",
    "password": "SecurePassword123!"
  }'
```

**Request Body:**
| Field | Type | Required | Notes |
|-------|------|----------|-------|
| identifier | string | Yes | Username or email (3-120 chars) |
| password | string | Yes | 8-128 characters |

**Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refresh_token": "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0",
    "token_type": "Bearer",
    "expires_in_seconds": 1800,
    "refresh_token_expires_in_seconds": 1209600
  },
  "message": null
}
```

**Token Maxe:**
- Access Token: 30 minutes (1800 seconds)
- Refresh Token: 14 days (1209600 seconds)

**Headers:** Tokens also set as HTTP-only cookies:
```
Set-Cookie: access_token=<token>; HttpOnly; Secure; SameSite=Strict; Max-Age=1800
Set-Cookie: refresh_token=<token>; HttpOnly; Secure; SameSite=Strict; Max-Age=1209600
```

---

### Refresh Token
Get a new access token using a refresh token.

**Endpoint:** `POST /auth/refresh`

**Request:**
```bash
curl -X POST http://localhost:8080/auth/refresh \
  -H "Content-Type: application/json" \
  -d '{
    "refresh_token": "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0"
  }'
```

**Request Body:**
| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| refresh_token | string | Yes | 20-512 characters |

**Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "access_token": "<new_access_token>",
    "refresh_token": "<new_refresh_token>",
    "token_type": "Bearer",
    "expires_in_seconds": 1800,
    "refresh_token_expires_in_seconds": 1209600
  }
}
```

**Notes:**
- Old refresh token is automatically revoked
- Returns new token pair

---

### Logout
Revoke refresh token and end session.

**Endpoint:** `POST /auth/logout`

**Request:**
```bash
curl -X POST http://localhost:8080/auth/logout \
  -H "Content-Type: application/json" \
  -d '{
    "refresh_token": "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0"
  }'
```

**Response (200 OK):**
```json
{
  "success": true,
  "message": "Logged out"
}
```

---

## Reports

### List Reports
Get approved reports (public endpoint).

**Endpoint:** `GET /reports`

**Query Parameters:**
| Parameter | Type | Optional | Default | Notes |
|-----------|------|----------|---------|-------|
| limit | integer | Yes | 20 | Max 100 |
| offset | integer | Yes | 0 | For pagination |
| division | string | Yes | - | Filter by division |
| category | string | Yes | - | Filter: "problem" or "positive" |
| sort | string | Yes | submitted_at | Sort field |
| order | string | Yes | desc | "asc" or "desc" |

**Request:**
```bash
curl "http://localhost:8080/reports?limit=10&division=Dhaka&category=problem"
```

**Response (200 OK):**
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "division": "Dhaka",
      "district": "Dhaka",
      "upazila": "Banani",
      "title": "Road Infrastructure Issue",
      "details": "Major pothole on main road affecting traffic",
      "category": "problem",
      "status": "approved",
      "submitted_at": "2026-03-13T10:30:00Z"
    },
    {
      "id": 2,
      "division": "Dhaka",
      "district": "Dhaka",
      "upazila": null,
      "title": "Community Service Success",
      "details": "Local volunteers cleaned up the park",
      "category": "positive",
      "status": "approved",
      "submitted_at": "2026-03-12T15:45:00Z"
    }
  ]
}
```

---

### Create Report
Submit a new report (requires authentication).

**Endpoint:** `POST /reports`

**Authentication:** Bearer token required

**Request:**
```bash
curl -X POST http://localhost:8080/reports \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <access_token>" \
  -d '{
    "division": "Dhaka",
    "district": "Dhaka",
    "upazila": "Banani",
    "title": "Report Title",
    "details": "Detailed description of the report...",
    "fb_link": "https://facebook.com/post/123",
    "category": "problem"
  }'
```

**Request Body:**
| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| division | string | Yes | 2-20 characters |
| district | string | Yes | 2-100 characters |
| upazila | string | No | Max 100 characters |
| title | string | Yes | 5-255 characters |
| details | string | Yes | 20-5000 characters |
| fb_link | string | No | Valid URL format |
| category | string | Yes | "problem" or "positive" |

**Response (201 Created):**
```json
{
  "success": true,
  "data": {
    "id": 123,
    "division": "Dhaka",
    "district": "Dhaka",
    "submitted_at": "2026-03-13T11:00:00Z"
  },
  "message": "Report created"
}
```

---

## Bulletins

### List Bulletins (Facebook Posts)
Get published Facebook posts.

**Endpoint:** `GET /bulletins`

**Query Parameters:**
| Parameter | Type | Optional | Notes |
|-----------|------|----------|-------|
| limit | integer | Yes | Max 100, default 20 |
| offset | integer | Yes | For pagination |
| division | string | Yes | Filter by division |
| status | string | Yes | "pending", "published", "rejected" |

**Request:**
```bash
curl "http://localhost:8080/bulletins?division=Dhaka&status=published&limit=50"
```

**Response (200 OK):**
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "source_type": "facebook_page",
      "source_ref": "trusted_news_page",
      "external_post_id": "123456789",
      "division": "Dhaka",
      "district": "Dhaka",
      "title": "News Title",
      "details": "Post content...",
      "source_url": "https://facebook.com/post/123456789",
      "category": "problem",
      "status": "published",
      "risk_score": 45,
      "is_sensitive": false,
      "published_at": "2026-03-13T09:00:00Z"
    }
  ]
}
```

---

## Admin

**Note:** Admin endpoints require authentication with admin role.

### Facebook Sources
Manage trusted Facebook pages to monitor.

**Endpoint:** `GET /admin/sources/facebook`

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "page_id": "facebook_page_id_12345",
      "page_name": "News Source",
      "division": "Dhaka",
      "district": "Dhaka",
      "trust_score": 85,
      "auto_publish_low_risk": true,
      "is_active": true,
      "created_at": "2026-01-01T00:00:00Z"
    }
  ]
}
```

**Endpoint:** `POST /admin/sources/facebook`

Create a new trusted Facebook page source.

**Request:**
```bash
curl -X POST http://localhost:8080/admin/sources/facebook \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <admin_token>" \
  -d '{
    "page_id": "new_page_id",
    "page_name": "Source Name",
    "division": "Dhaka",
    "district": "Dhaka",
    "trust_score": 80,
    "auto_publish_low_risk": false,
    "is_active": true
  }'
```

---

### Trigger Ingestion
Manually fetch posts from Facebook sources.

**Endpoint:** `POST /admin/ingest/facebook/run`

**Request:**
```bash
curl -X POST http://localhost:8080/admin/ingest/facebook/run \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <admin_token>" \
  -d '{
    "dry_run": false,
    "limit_per_source": 10
  }'
```

**Response:**
```json
{
  "success": true,
  "data": {
    "scanned_sources": 5,
    "fetched_posts": 42,
    "inserted_bulletins": 38,
    "skipped_duplicates": 4,
    "errors": [],
    "dry_run": false
  }
}
```

---

### Moderate Bulletins
Approve or reject pending bulletins.

**Endpoint:** `POST /admin/bulletins/:id/moderate`

**Request:**
```bash
curl -X POST http://localhost:8080/admin/bulletins/123/moderate \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <admin_token>" \
  -d '{
    "action": "approved",
    "reason": "Verified and appropriate for publication"
  }'
```

**Parameters:**
| Parameter | Value | Notes |
|-----------|-------|-------|
| action | "approved" | Publish the bulletin |
| action | "rejected" | Reject the bulletin |
| reason | string | Why bulletin was approved/rejected |

---

## Error Handling

### Error Codes

| Status | Meaning | Example |
|--------|---------|---------|
| 200 | OK | Successful request |
| 201 | Created | Resource created successfully |
| 400 | Bad Request | Invalid input or validation error |
| 401 | Unauthorized | Missing or invalid authentication |
| 403 | Forbidden | Authenticated but lacks permission |
| 404 | Not Found | Endpoint doesn't exist |
| 409 | Conflict | Resource already exists (e.g., duplicate username) |
| 429 | Too Many Requests | Rate limit exceeded |
| 500 | Server Error | Internal server error |

### Error Response Format

```json
{
  "success": false,
  "data": null,
  "message": "Human-readable error message",
  "errors": {
    "field_name": ["Specific validation error"],
    "other_field": ["Another error"]
  }
}
```

**Note:** The `errors` field is only present for validation errors (400).

---

## Rate Limiting

**Login Rate Limiting:**
- Window: 15 minutes
- Max attempts: 10 failed login attempts
- Status code: `429 Too Many Requests`

**Other Rate Limits (future):**
- API calls: 100 per minute (per user)
- Bulk operations: 10 per hour

---

## Response Format

### Success Response
```json
{
  "success": true,
  "data": { /* actual data */ },
  "message": null
}
```

### Error Response
```json
{
  "success": false,
  "data": null,
  "message": "User-friendly error description"
}
```

### Headers
All responses include:
```
Content-Type: application/json
X-Request-ID: <unique_uuid>
```

---

## Authentication Methods

### Bearer Token (Header)
```bash
curl -H "Authorization: Bearer <access_token>" \
  http://localhost:8080/protected-endpoint
```

### Cookies (Automatically Sent)
Tokens are set as HTTP-only cookies on login:
```
Cookie: access_token=<token>; refresh_token=<token>
```

---

## Examples

### Complete Login Flow
```bash
# 1. Register
curl -X POST http://localhost:8080/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "username": "johndoe",
    "email": "john@example.com",
    "password": "SecurePass123!"
  }'

# 2. Login
curl -X POST http://localhost:8080/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "identifier": "johndoe",
    "password": "SecurePass123!"
  }' | jq '.data.access_token' > token.txt

# 3. Use token to create report
curl -X POST http://localhost:8080/reports \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $(cat token.txt)" \
  -d '{
    "division": "Dhaka",
    "district": "Dhaka",
    "title": "Test Report",
    "details": "Testing report submission via API",
    "category": "problem"
  }'

# 4. Logout
curl -X POST http://localhost:8080/auth/logout \
  -H "Content-Type: application/json" \
  -d '{
    "refresh_token": "<refresh_token_from_login>"
  }'
```

---

## Testing

### Using the Test Script
```bash
npm install axios chalk
node test_api_rust.js
```

### Using Postman
1. Import collection from `.postman_collection.json` (if available)
2. Set base URL: `http://localhost:8080`
3. Run requests in sequence

---

## Changelog

### Version 0.1.0 (Current)
- Initial API release
- Auth endpoints (register, login, refresh, logout)
- Reports management
- Bulletins (Facebook post) management
- Admin moderation endpoints
- Rate limiting on login

---

## Support

For questions or issues, see:
- `README.md` - Project overview
- `CODE_QUALITY.md` - Implementation details
- `API_VALIDATION_TESTING.md` - Validation & testing
- GitHub Issues - Report problems

---

**Last Updated:** March 13, 2026
**API Version:** 0.1.0
**Status:** Production Ready ✅
