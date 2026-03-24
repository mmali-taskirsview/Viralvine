# ViralVine API Documentation

## Overview

The ViralVine API provides comprehensive endpoints for managing crowdsourced reports, real-time moderation, and analytics across geographic divisions.

**API Base URL:** `https://api.viralvine.app`  
**API Version:** 1.0.0  
**Authentication:** JWT Bearer Token

---

## Table of Contents

1. [Authentication](#authentication)
2. [Reports API](#reports-api)
3. [Moderation API](#moderation-api)
4. [Analytics API](#analytics-api)
5. [Error Handling](#error-handling)
6. [Rate Limiting](#rate-limiting)
7. [Code Examples](#code-examples)

---

## Authentication

### Overview

All API endpoints require authentication via JWT bearer token in the Authorization header.

```bash
Authorization: Bearer <jwt_token>
```

### Login Endpoint

**POST /api/auth/login**

Creates a JWT token for API access.

**Request:**
```json
{
  "email": "user@example.com",
  "password": "securepassword123"
}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "expiresIn": 86400,
    "userId": 42,
    "email": "user@example.com",
    "role": "admin"
  },
  "timestamp": "2026-03-18T16:00:00Z"
}
```

**Parameters:**
- `email` (string, required): User email address
- `password` (string, required): User password (min 8 characters)

**Response Headers:**
- `X-RateLimit-Limit: 100`
- `X-RateLimit-Remaining: 99`

### Register Endpoint

**POST /api/auth/register**

Creates a new user account.

**Request:**
```json
{
  "email": "newuser@example.com",
  "username": "newuser",
  "password": "securepassword123",
  "firstName": "John",
  "lastName": "Doe"
}
```

**Response (201):**
```json
{
  "success": true,
  "data": {
    "userId": 123,
    "email": "newuser@example.com",
    "username": "newuser",
    "createdAt": "2026-03-18T16:00:00Z"
  }
}
```

### Refresh Token Endpoint

**POST /api/auth/refresh**

Extends JWT token validity using refresh token.

**Request:**
```json
{
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "expiresIn": 86400
  }
}
```

---

## Reports API

### List Reports

**GET /api/reports**

Retrieves paginated list of reports with optional filters.

**Query Parameters:**
```
status: pending|approved|rejected
division: string
district: string
category: positive|problem
riskScoreMin: number (0-100)
riskScoreMax: number (0-100)
page: integer (default 1)
limit: integer (default 20, max 100)
sortBy: created_at|updated_at|risk_score
sortOrder: asc|desc
```

**Request:**
```bash
curl -H "Authorization: Bearer $TOKEN" \
  'https://api.viralvine.app/api/reports?division=Dhaka&status=pending&page=1&limit=50'
```

**Response (200):**
```json
{
  "success": true,
  "data": [
    {
      "id": 12345,
      "userId": 42,
      "title": "School roof leaking in Gulshan",
      "description": "The school building has a serious leak in the main auditorium.",
      "division": "Dhaka",
      "district": "Mirpur",
      "category": "problem",
      "status": "pending",
      "riskScore": 75.5,
      "latitude": 23.8041,
      "longitude": 90.3566,
      "createdAt": "2026-03-18T14:30:00Z",
      "updatedAt": "2026-03-18T14:30:00Z",
      "publishedAt": null
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 50,
    "total": 245,
    "pages": 5
  },
  "timestamp": "2026-03-18T16:00:00Z"
}
```

**SLA:** Response time < 300ms

### Get Report Details

**GET /api/reports/{reportId}**

Retrieves full details of a specific report.

**Path Parameters:**
```
reportId: integer (required) - Report ID
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": 12345,
    "userId": 42,
    "user": {
      "id": 42,
      "username": "citizen_reporter_x",
      "email": "reporter@example.com"
    },
    "title": "School roof leaking in Gulshan",
    "description": "Detailed description of the issue...",
    "division": "Dhaka",
    "district": "Mirpur",
    "category": "problem",
    "status": "pending",
    "riskScore": 75.5,
    "riskScoreReason": "High impact issue affecting public institution",
    "latitude": 23.8041,
    "longitude": 90.3566,
    "attachments": [
      {
        "id": 1,
        "url": "https://cdn.viralvine.app/reports/12345/photo1.jpg",
        "type": "image",
        "size": 2048576
      }
    ],
    "moderationNotes": "Awaiting verification",
    "moderationHistory": [
      {
        "action": "submitted",
        "timestamp": "2026-03-18T14:30:00Z",
        "moderatorId": null
      }
    ],
    "createdAt": "2026-03-18T14:30:00Z",
    "updatedAt": "2026-03-18T14:30:00Z",
    "publishedAt": null
  },
  "timestamp": "2026-03-18T16:00:00Z"
}
```

### Create Report

**POST /api/reports**

Submits a new report to the system.

**Request Body:**
```json
{
  "title": "School roof leaking",
  "description": "Detailed description of the problem...",
  "division": "Dhaka",
  "district": "Mirpur",
  "category": "problem",
  "latitude": 23.8041,
  "longitude": 90.3566,
  "attachments": ["base64_encoded_image_data"],
  "anonymous": false,
  "tags": ["infrastructure", "education"]
}
```

**Response (201):**
```json
{
  "success": true,
  "data": {
    "id": 12345,
    "status": "pending",
    "createdAt": "2026-03-18T15:45:00Z",
    "estimatedReviewTime": "2 hours"
  }
}
```

**Validation:**
- `title`: 10-255 characters
- `description`: 20-5000 characters
- `division`: Must be valid division
- `category`: One of: positive, problem
- `latitude/longitude`: Valid coordinates

**Response Codes:**
- `201`: Report created successfully
- `400`: Validation error
- `401`: Unauthorized
- `429`: Rate limit exceeded

### Update Report

**PUT /api/reports/{reportId}**

Updates an existing report (only by creator or admin).

**Request Body:**
```json
{
  "title": "Updated title",
  "description": "Updated description",
  "status": "investigating"
}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": 12345,
    "updatedAt": "2026-03-18T16:00:00Z"
  }
}
```

### Delete Report

**DELETE /api/reports/{reportId}**

Deletes a report (only by creator or admin).

**Response (204):** No content

---

## Moderation API

### Get Moderation Queue

**GET /api/moderation/queue**

Retrieves pending reports requiring moderation review.

**Query Parameters:**
```
priority: high|medium|low
division: string
category: positive|problem
age: new|24h|7d (reports submitted within timeframe)
limit: integer (default 50, max 200)
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "queueStats": {
      "total": 124,
      "high_priority": 8,
      "age_avg_hours": 12.5
    },
    "reports": [
      {
        "id": 12345,
        "title": "...",
        "priority": "high",
        "reason": "Risk score > 80",
        "createdAt": "2026-03-18T04:00:00Z",
        "ageHours": 12
      }
    ]
  },
  "timestamp": "2026-03-18T16:00:00Z"
}
```

### Approve Report

**POST /api/moderation/{reportId}/approve**

Approves report for publication.

**Request Body:**
```json
{
  "notes": "Verified with official source",
  "riskScoreAdjustment": 0
}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "reportId": 12345,
    "status": "approved",
    "publishedAt": "2026-03-18T16:05:00Z",
    "approvedBy": "admin_user"
  }
}
```

### Reject Report

**POST /api/moderation/{reportId}/reject**

Rejects report with reason.

**Request Body:**
```json
{
  "reason": "Insufficient evidence",
  "detailedReason": "Cannot verify claim with available sources",
  "notifyUser": true
}
```

**Rejection Reasons:**
- `insufficient_evidence`: Not enough proof
- `duplicate`: Already reported
- `off_topic`: Not relevant
- `inappropriate`: Violates community standards
- `spam`: Spam/abuse
- `misinformation`: False information

**Response (200):**
```json
{
  "success": true,
  "data": {
    "reportId": 12345,
    "status": "rejected",
    "reason": "insufficient_evidence",
    "rejectedAt": "2026-03-18T16:05:00Z"
  }
}
```

### Get Moderator Statistics

**GET /api/moderation/stats**

Get current moderator's activity statistics.

**Response (200):**
```json
{
  "success": true,
  "data": {
    "moderatorId": 42,
    "username": "admin_user",
    "actionsToday": 45,
    "actionsThisWeek": 267,
    "actionsThisMonth": 1024,
    "approvalRate": 76.2,
    "rejectionRate": 18.5,
    "averageReviewTimeSeconds": 145,
    "lastAction": "2026-03-18T15:58:00Z"
  }
}
```

---

## Analytics API

### Daily Statistics

**GET /api/analytics/daily**

Get daily report statistics.

**Query Parameters:**
```
days: integer (default 30, max 365)
division: string (optional filter)
```

**Response (200):**
```json
{
  "success": true,
  "data": [
    {
      "date": "2026-03-18",
      "total_reports": 234,
      "published_reports": 198,
      "pending_reports": 24,
      "rejected_reports": 12,
      "problem_reports": 156,
      "positive_reports": 42,
      "avg_risk_score": 51.2,
      "high_risk_count": 23,
      "response_time_avg_minutes": 87
    }
  ],
  "timestamp": "2026-03-18T16:00:00Z"
}
```

**Cache:** 1 minute  
**Response Time:** < 100ms

### Division Breakdown

**GET /api/analytics/divisions**

Get statistics broken down by divisions.

**Response (200):**
```json
{
  "success": true,
  "data": [
    {
      "division": "Dhaka",
      "total_reports": 1245,
      "published_reports": 998,
      "problem_count": 856,
      "positive_count": 187,
      "avg_risk_score": 52.1,
      "high_risk_count": 234,
      "problem_percentage": 68.7,
      "response_rate": 89.2
    }
  ]
}
```

### Category Breakdown

**GET /api/analytics/categories**

Get statistics by category.

**Response (200):**
```json
{
  "success": true,
  "data": [
    {
      "category": "problem",
      "total_reports": 2156,
      "published_reports": 1876,
      "avg_risk_score": 58.4,
      "publish_rate": 87.0,
      "avg_response_time_hours": 4.5
    },
    {
      "category": "positive",
      "total_reports": 876,
      "published_reports": 765,
      "avg_risk_score": 25.2,
      "publish_rate": 87.3,
      "avg_response_time_hours": 2.1
    }
  ]
}
```

### Trending Topics

**GET /api/analytics/trending**

Get trending topics/categories in last 24 hours.

**Response (200):**
```json
{
  "success": true,
  "data": [
    {
      "category": "infrastructure",
      "total_reports": 45,
      "avg_risk_score": 62.1,
      "published": 38,
      "trending_position": 1,
      "momentum": "increasing"
    }
  ]
}
```

### Geographic Heat Map

**GET /api/analytics/geography**

Get geographic distribution of reports (heat map data).

**Response (200):**
```json
{
  "success": true,
  "data": {
    "divisions": [
      {
        "name": "Dhaka",
        "districts": [
          {
            "name": "Mirpur",
            "coordinates": [23.8041, 90.3566],
            "total_reports": 234,
            "published": 198,
            "avg_risk_score": 51.2
          }
        ]
      }
    ]
  }
}
```

---

## Error Handling

### Error Response Format

All error responses follow this format:

```json
{
  "success": false,
  "data": null,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid input",
    "details": [
      {
        "field": "email",
        "message": "Invalid email format"
      }
    ]
  },
  "timestamp": "2026-03-18T16:00:00Z"
}
```

### Common Error Codes

| Code | HTTP | Description |
|------|------|-------------|
| `UNAUTHORIZED` | 401 | Missing or invalid JWT token |
| `FORBIDDEN` | 403 | Insufficient permissions |
| `NOT_FOUND` | 404 | Resource not found |
| `VALIDATION_ERROR` | 400 | Input validation failed |
| `DUPLICATE_RESOURCE` | 409 | Resource already exists |
| `RATE_LIMIT_EXCEEDED` | 429 | Too many requests |
| `INTERNAL_ERROR` | 500 | Server error |

---

## Rate Limiting

### Limits

- **Standard Users:** 100 requests/minute
- **Premium Users:** 1000 requests/minute
- **Admin:** Unlimited

### Headers

Every response includes rate limit information:

```
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 87
X-RateLimit-Reset: 1710776400
```

### Backoff Strategy

When rate limit is reached (429):

```javascript
// Exponential backoff
wait = initialDelay * (2 ^ retryCount)
// Start with 1 second, max 60 seconds
```

---

## Code Examples

### JavaScript/Node.js

```javascript
const axios = require('axios');

// Login
async function login(email, password) {
  const response = await axios.post('https://api.viralvine.app/api/auth/login', {
    email,
    password
  });
  return response.data.data.accessToken;
}

// Create report
async function createReport(token, reportData) {
  const response = await axios.post(
    'https://api.viralvine.app/api/reports',
    reportData,
    {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    }
  );
  return response.data.data;
}

// List reports
async function listReports(token, filters = {}) {
  const response = await axios.get(
    'https://api.viralvine.app/api/reports',
    {
      params: filters,
      headers: {
        'Authorization': `Bearer ${token}`
      }
    }
  );
  return response.data.data;
}
```

### Python

```python
import requests
from requests.auth import HTTPBearerAuth

BASE_URL = 'https://api.viralvine.app/api'

def login(email, password):
    response = requests.post(
        f'{BASE_URL}/auth/login',
        json={'email': email, 'password': password}
    )
    return response.json()['data']['accessToken']

def create_report(token, report_data):
    headers = {'Authorization': f'Bearer {token}'}
    response = requests.post(
        f'{BASE_URL}/reports',
        json=report_data,
        headers=headers
    )
    return response.json()['data']

def list_reports(token, **filters):
    headers = {'Authorization': f'Bearer {token}'}
    response = requests.get(
        f'{BASE_URL}/reports',
        params=filters,
        headers=headers
    )
    return response.json()['data']
```

### cURL

```bash
# Login
TOKEN=$(curl -s -X POST https://api.viralvine.app/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"pass"}' \
  | jq -r '.data.accessToken')

# Create report
curl -X POST https://api.viralvine.app/api/reports \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Issue title",
    "description": "Detailed description",
    "division": "Dhaka",
    "category": "problem"
  }'

# List reports
curl https://api.viralvine.app/api/reports \
  -H "Authorization: Bearer $TOKEN" \
  -G --data-urlencode "division=Dhaka" \
  --data-urlencode "status=pending"
```

---

## Support & Resources

- **API Status:** https://status.viralvine.app
- **Documentation:** https://docs.viralvine.app
- **Support Email:** api-support@viralvine.app
- **Community Forum:** https://community.viralvine.app

**Last Updated:** 2026-03-18  
**API Version:** 1.0.0
