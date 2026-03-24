# Security Hardening Guide

Complete security hardening documentation for ViralVine, covering authentication, authorization, rate limiting, CORS, audit logging, and best practices.

## Table of Contents

1. [Overview](#overview)
2. [JWT Authentication](#jwt-authentication)
3. [Role-Based Access Control (RBAC)](#role-based-access-control-rbac)
4. [Rate Limiting](#rate-limiting)
5. [CORS Security](#cors-security)
6. [Audit Logging](#audit-logging)
7. [Input Validation](#input-validation)
8. [Database Security](#database-security)
9. [Infrastructure Security](#infrastructure-security)
10. [Incident Response](#incident-response)

## Overview

ViralVine implements multiple layers of security:

- **Authentication**: JWT tokens with refresh token rotation
- **Authorization**: Role-based access control (RBAC)
- **Rate Limiting**: Protect against brute force and DDoS
- **CORS**: Prevent unauthorized cross-origin requests
- **Audit Logging**: Track all API operations for compliance
- **Input Validation**: Sanitize and validate all inputs
- **Database Security**: Least privilege access, parameterized queries

## JWT Authentication

### Token Flow

```
1. User logs in with email/password
2. Server validates credentials
3. Server generates JWT token (24h expiry) + refresh token (7d expiry)
4. Client stores tokens (JWT in memory, refresh in httpOnly cookie)
5. Client includes JWT in Authorization header for subsequent requests
6. When JWT expires, client uses refresh token to get new JWT
7. After refresh token expires, user must re-authenticate
```

### Token Structure

```javascript
// JWT Token (24h expiry)
{
  "sub": "user-id",          // Subject (user ID)
  "email": "user@example.com", // Email
  "name": "User Name",        // User name
  "role": "admin",            // Role (admin, operator, analyst, viewer)
  "iat": 1234567890,          // Issued at
  "exp": 1234654290           // Expires at (24h later)
}

// Refresh Token (7d expiry)
{
  "sub": "user-id",
  "type": "refresh",
  "iat": 1234567890,
  "exp": 1234654290
}
```

### Implementation

```javascript
// In server.js
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-key-change-in-production';
const JWT_EXPIRY = process.env.JWT_EXPIRY || '24h';
const REFRESH_TOKEN_EXPIRY = process.env.REFRESH_TOKEN_EXPIRY || '7d';

// Generate tokens
function generateTokens(user) {
  const token = jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRY }
  );

  const refreshToken = jwt.sign(
    {
      sub: user.id,
      type: 'refresh',
    },
    JWT_SECRET,
    { expiresIn: REFRESH_TOKEN_EXPIRY }
  );

  return { token, refreshToken };
}

// Verify token
function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (error) {
    return null;
  }
}

// Middleware to extract and verify token
function verifyTokenMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid authorization header' });
  }

  const token = authHeader.substring(7); // Remove 'Bearer '
  const decoded = verifyToken(token);

  if (!decoded) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  req.user = decoded;
  next();
}

app.use(verifyTokenMiddleware); // Apply to all protected routes
```

### Security Best Practices

✅ **DO:**
- Always use HTTPS/TLS to transmit tokens
- Store JWT in memory (frontend) or httpOnly cookie (backend)
- Use strong JWT_SECRET (min 32 characters, randomly generated)
- Rotate tokens periodically
- Validate token signature on every request
- Include token expiry times
- Clear tokens on logout

❌ **DON'T:**
- Send tokens in URL or GET parameters
- Store sensitive data in JWT (it's base64-encoded, not encrypted)
- Use weak secrets
- Expose tokens in logs or error messages
- Use same secret in development and production
- Trust token without validation

### Token Refresh Process

```javascript
// Refresh endpoint
app.post('/api/auth/refresh', (req, res) => {
  const { refreshToken } = req.body;

  const decoded = verifyToken(refreshToken);
  if (!decoded || decoded.type !== 'refresh') {
    return res.status(401).json({ error: 'Invalid refresh token' });
  }

  // Check if token exists in database (for token revocation)
  // ... database check ...

  // Get user and generate new tokens
  const user = await getUser(decoded.sub);
  const tokens = generateTokens(user);

  // Invalidate old refresh token
  // ... store new token in database ...

  res.json(tokens);
});
```

## Role-Based Access Control (RBAC)

### Available Roles

| Role | Permissions |
|------|-------------|
| **admin** | Full system access, user management, audit logs |
| **operator** | Campaign management, user assignment |
| **analyst** | Dashboard access, report generation, data export |
| **viewer** | Read-only dashboard access |

### RBAC Middleware

```javascript
// Middleware to check user role
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    next();
  };
}

// Usage
app.post('/api/users', requireRole('admin'), createUser);
app.get('/api/campaigns', requireRole('admin', 'operator', 'analyst'), listCampaigns);
app.get('/api/dashboard', requireRole('admin', 'operator', 'analyst', 'viewer'), getDashboard);
```

### Role-Based Endpoint Matrix

```
Endpoint                           | admin | operator | analyst | viewer
POST   /api/users                  |   ✓   |          |         |
GET    /api/users                  |   ✓   |          |         |
PATCH  /api/users/:id              |   ✓   |          |         |
DELETE /api/users/:id              |   ✓   |          |         |
POST   /api/campaigns              |   ✓   |    ✓     |         |
GET    /api/campaigns              |   ✓   |    ✓     |    ✓    |
PATCH  /api/campaigns/:id          |   ✓   |    ✓     |         |
GET    /api/dashboard/overview     |   ✓   |    ✓     |    ✓    |    ✓
GET    /api/ads/export/*           |   ✓   |    ✓     |    ✓    |
GET    /api/admin/logs             |   ✓   |          |         |
```

## Rate Limiting

### Rate Limit Configuration

```javascript
const { loginLimiter, apiLimiter, specificLimiters } = require('./middleware/rateLimiter');

// Apply rate limiters
app.post('/api/auth/login', loginLimiter, handleLogin);
app.use('/api', apiLimiter); // Apply to all API endpoints
app.post('/api/users', specificLimiters.userCreation, createUser);
app.post('/api/ads/events', specificLimiters.adEvents, recordEvent);
app.get('/api/ads/export/*', specificLimiters.csvExport, exportData);
```

### Rate Limit Tiers

| Endpoint | Limit | Window | Notes |
|----------|-------|--------|-------|
| Login | 15 attempts | 15 min | Per IP + email |
| API (Standard) | 100 requests | 15 min | Per user |
| API (Admin) | 500 requests | 15 min | Higher tier |
| Ad Events | 1000 events | 1 min | High-volume |
| CSV Export | 10 exports | 1 hour | Resource intensive |

### Response Headers

When rate limit is hit, API returns:

```
HTTP/1.1 429 Too Many Requests
RateLimit-Limit: 100
RateLimit-Remaining: 0
RateLimit-Reset: 1699564800

{
  "error": "Too many API requests. Please try again after 15 minutes."
}
```

### Distributed Rate Limiting

For multi-instance deployments, use Redis:

```javascript
const RedisStore = require('rate-limit-redis');
const redis = require('redis');

const client = redis.createClient({
  host: process.env.REDIS_HOST || 'localhost',
  port: process.env.REDIS_PORT || 6379,
});

const limiter = rateLimit({
  store: new RedisStore({
    client,
    prefix: 'rate-limit:',
  }),
  windowMs: 15 * 60 * 1000,
  max: 100,
});

app.use('/api', limiter);
```

## CORS Security

### Configuration

```javascript
const { corsMiddleware } = require('./middleware/corsHarder');

// Standard CORS (most endpoints)
app.use('/api', corsMiddleware.standard);

// Strict CORS (admin endpoints)
app.use('/api/admin', corsMiddleware.strict);

// Public CORS (public endpoints)
app.get('/api/public/*', corsMiddleware.public, handlePublic);
```

### Allowed Origins

Development (localhost):
```
http://localhost:3000
http://127.0.0.1:3000
```

Production (set in .env):
```
CORS_ALLOWED_ORIGINS=https://admin.viralvine.com,https://app.viralvine.com
```

### CORS Violation Handling

When origin is not whitelisted (logged in audit logs):

```json
{
  "error": "CORS policy violation",
  "origin": "https://malicious-site.com"
}
```

## Audit Logging

### Logged Events

```javascript
const { auditLoggingMiddleware, logSecurityEvent } = require('./middleware/auditLogger');

// All requests logged:
app.use(auditLoggingMiddleware);

// Special security events logged:
logFailedAuth(email, ipAddress, 'Invalid password');
logFailedAuthz(userId, email, '/api/admin', 'Insufficient permissions');
logDataModification(req, 'UPDATE', 'campaigns', { budget: 5000 });
```

### Audit Log Format

```json
{
  "timestamp": "2024-01-15T10:30:45.123Z",
  "level": "INFO",
  "category": "CAMPAIGN_MANAGEMENT",
  "userId": 123,
  "userRole": "operator",
  "userEmail": "operator@viralvine.com",
  "ipAddress": "192.168.1.100",
  "method": "POST",
  "endpoint": "/api/campaigns",
  "resourceType": "campaigns",
  "action": "CREATE",
  "status": 201,
  "message": "Campaign created successfully",
  "duration": "45ms",
  "changes": {
    "name": "Q4 Campaign",
    "budget": 50000.00,
    "status": "active"
  }
}
```

### Querying Audit Logs

```javascript
const { queryAuditLog, generateAuditReport } = require('./middleware/auditLogger');

// Query logs
const logs = queryAuditLog({
  userId: 123,
  category: 'SECURITY_EVENT',
  startTime: '2024-01-01',
  endTime: '2024-01-31',
  level: 'ERROR',
});

// Generate report
const report = generateAuditReport('2024-01-01', '2024-01-31');
console.log(report);
// {
//   period: { startDate: '2024-01-01', endDate: '2024-01-31' },
//   totalEvents: 5432,
//   byCategory: { AUTHENTICATION: 234, DATA_MODIFICATION: 234, ... },
//   failedAttempts: [...],
//   securityEvents: [...]
// }
```

## Input Validation

### Validation Policies

```javascript
// Backend validation (always required)
function validateCampaignInput(campaign) {
  const errors = [];

  if (!campaign.name || campaign.name.length < 3) {
    errors.push('Name must be at least 3 characters');
  }

  if (!campaign.budget || campaign.budget < 0) {
    errors.push('Budget must be positive');
  }

  if (!isValidDate(campaign.startDate)) {
    errors.push('Invalid start date');
  }

  if (new Date(campaign.endDate) <= new Date(campaign.startDate)) {
    errors.push('End date must be after start date');
  }

  return errors;
}

// SQL injection prevention
function getUserByEmail(email) {
  // ✓ GOOD - Using parameterized query
  return pool.query('SELECT * FROM users WHERE email = $1', [email]);

  // ✗ BAD - String concatenation
  // return pool.query(`SELECT * FROM users WHERE email = '${email}'`);
}

// Cross-site scripting (XSS) prevention
function sanitizeInput(input) {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}
```

### Validation Middleware

```javascript
const { body, validationResult } = require('express-validator');

app.post('/api/campaigns', [
  body('name')
    .trim()
    .isLength({ min: 3, max: 255 })
    .withMessage('Name must be 3-255 characters'),
  body('budget')
    .isFloat({ min: 0, max: 1000000 })
    .withMessage('Budget must be between 0 and 1,000,000'),
  body('startDate')
    .isISO8601()
    .withMessage('Invalid start date format'),
], (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  // Process request
});
```

## Database Security

### Connection Security

```javascript
// Environment-based configuration
const pool = new Pool({
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: true } : false,
  max: 20, // Connection pool size
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});
```

### Row-Level Security (RLS)

```sql
-- Enable RLS for users table
ALTER TABLE users ENABLE ROW LEVEL SECURITY;

-- Policy: Users can only see their own data
CREATE POLICY user_isolation ON users
  FOR SELECT
  USING (id = current_user_id());

-- Policy: Admins can see all users
CREATE POLICY admin_access ON users
  FOR ALL
  USING (
    current_user_role = 'admin'
    OR current_user_id = id
  );
```

### Principle of Least Privilege

```sql
-- Create read-only role for analytics
CREATE ROLE analytics_ro;
GRANT SELECT ON campaigns, ad_events TO analytics_ro;

-- Create app role with limited permissions
CREATE ROLE app_user;
GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT ON campaigns TO app_user;
GRANT SELECT, INSERT ON ad_events TO app_user;
```

## Infrastructure Security

### Container Security

```dockerfile
# Use specific version (not latest)
FROM node:18.17-alpine

# Run as non-root user
RUN addgroup -g 1001 app && adduser -u 1001 -G app app
USER app

# Use read-only filesystem where possible
RUN chmod 755 /app

# Health checks
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:3001/health || exit 1
```

### Secret Management

```javascript
// ✓ GOOD - Environment variables
const jwtSecret = process.env.JWT_SECRET;

// ✗ BAD - Hardcoded secrets
// const jwtSecret = 'my-secret-key-123';

// Use secret management in production:
// - AWS Secrets Manager
// - Google Cloud Secret Manager
// - HashiCorp Vault
// - Azure Key Vault
```

### Network Security

```javascript
// HTTPS only in production
app.use((req, res, next) => {
  if (process.env.NODE_ENV === 'production' && !req.secure) {
    return res.redirect(`https://${req.host}${req.url}`);
  }
  next();
});

// Security headers
app.use((req, res, next) => {
  res.header('X-Content-Type-Options', 'nosniff');
  res.header('X-Frame-Options', 'DENY');
  res.header('X-XSS-Protection', '1; mode=block');
  res.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
```

## Incident Response

### Detecting Compromises

```javascript
// Monitor for suspicious patterns
const anomalies = [
  { pattern: 'failed login > 10 in 1 hour', severity: 'high' },
  { pattern: 'unusual data export > 100GB', severity: 'high' },
  { pattern: 'bulk user deletion', severity: 'critical' },
  { pattern: 'permission escalation attempts', severity: 'critical' },
];

// Alert on security events
logSecurityEvent({
  level: LogLevel.CRITICAL,
  userId: 123,
  message: 'Potential credential compromise detected',
});
```

### Response Procedures

1. **Detect**: Monitor audit logs and security events
2. **Contain**: Revoke compromised tokens, disable user account
3. **Investigate**: Review audit logs for unauthorized access
4. **Remediate**: Reset passwords, rotate keys
5. **Recover**: Restore from backups if needed
6. **Document**: Create incident report

### Emergency Procedures

```bash
# Revoke all tokens
redis-cli FLUSHALL  # Clears refresh token cache

# Disable user account
psql -U postgres -d viralvine -c "UPDATE users SET role = 'disabled' WHERE id = 123;"

# Rotate JWT secret
# 1. Generate new secret
# 2. Update environment variable
# 3. Restart API services
# 4. All existing tokens become invalid

# Audit log extraction
docker-compose exec backend npm run audit:report -- --start 2024-01-01 --end 2024-01-31
```

## Compliance Checklist

- [ ] All passwords hashed with bcrypt 10+ rounds
- [ ] All communications over HTTPS/TLS
- [ ] JWT secrets not exposed in code or logs
- [ ] Rate limiting enabled on all public endpoints
- [ ] CORS properly configured with whitelist
- [ ] Audit logging enabled and monitored
- [ ] Input validation on all endpoints
- [ ] Parameterized queries for all database operations
- [ ] No sensitive data in logs
- [ ] Regular security patches applied
- [ ] Backup and recovery procedures tested
- [ ] Disaster recovery plan documented

## Additional Resources

- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [JWT Best Practices](https://tools.ietf.org/html/rfc8949)
- [CORS Specification](https://fetch.spec.whatwg.org/)
- [Express.js Security](https://expressjs.com/en/advanced/best-practice-security.html)
- [Postgres Security](https://www.postgresql.org/docs/current/sql-syntax.html)

## Support

For security issues or concerns:

1. Do not create public issues for security vulnerabilities
2. Email: security@viralvine.com
3. Include detailed description and steps to reproduce
4. Allow 7 days for initial response
