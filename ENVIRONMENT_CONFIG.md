# ViralVine - Environment Configuration Guide

Complete guide to configuring ViralVine for development, staging, and production environments.

**Last Updated:** March 13, 2026

---

## 📋 Table of Contents

1. [Overview](#overview)
2. [Configuration Files](#configuration-files)
3. [Development Environment](#development-environment)
4. [Staging Environment](#staging-environment)
5. [Production Environment](#production-environment)
6. [Security Best Practices](#security-best-practices)
7. [Secrets Management](#secrets-management)
8. [Environment Variables Reference](#environment-variables-reference)

---

## Overview

ViralVine requires environment-specific configuration for three main deployments:

| Environment | Purpose | Users | Uptime SLA | Data Retention |
|-------------|---------|-------|-----------|-----------------|
| **Development** | Local development & testing | Single developer | None | Temporary |
| **Staging** | Pre-production testing | QA team + stakeholders | 95% | 30 days |
| **Production** | Live user-facing system | All users | 99.5% | Permanent |

---

## Configuration Files

### By Component

#### Rust Backend
```
secure-stack/api-rust/
├── .env.example          ← Template (commit to repo)
└── .env                  ← Actual config (gitignored)
```

#### Next.js Frontend
```
secure-stack/web-next/
├── .env.local.example    ← Template (commit to repo)
└── .env.local            ← Actual config (gitignored)
```

#### Expo Mobile
```
secure-stack/mobile-expo/
├── .env.example          ← Template (commit to repo)
└── .env                  ← Actual config (gitignored)
```

### How to Use

```bash
# 1. Copy example to .env
cp .env.example .env

# 2. Edit .env with your values
nano .env

# 3. Start application
# App automatically loads .env values

# 4. Never commit actual .env file!
# .gitignore should include .env, .env.local
```

---

## Development Environment

### Quick Setup (5 minutes)

```bash
# Backend
cd secure-stack/api-rust
cp .env.example .env
# Edit .env - most defaults are fine for local dev

cargo run
# Server listens on http://localhost:8080

# Frontend (new terminal)
cd secure-stack/web-next
cp .env.local.example .env.local
# Edit .env.local if needed (defaults point to localhost:8080)

npm run dev
# Frontend listens on http://localhost:3000

# Mobile (new terminal)
cd secure-stack/mobile-expo
cp .env.example .env
# Edit .env - set API_URL to your machine's IP
# Example: http://192.168.1.100:8080

npx expo start
# Scan QR code with Expo Go app
```

### Development Configuration Template

**Rust Backend (.env):**
```bash
APP_ENV=development
APP_HOST=0.0.0.0
APP_PORT=8080

DATABASE_URL=postgres://postgres:postgres@localhost:5432/viralvine
JWT_SECRET=dev-secret-change-this-in-production

RUST_LOG=debug,viralvine=trace

FACEBOOK_GRAPH_API_BASE=https://graph.facebook.com/v20.0
FACEBOOK_ACCESS_TOKEN=  # Leave empty if not testing Facebook integration
```

**Next.js Frontend (.env.local):**
```bash
NEXT_PUBLIC_API_BASE_URL=http://localhost:8080
NEXT_PUBLIC_ENVIRONMENT=development
NEXT_PUBLIC_DEBUG_MODE=true
```

**Expo Mobile (.env):**
```bash
EXPO_PUBLIC_API_BASE_URL=http://192.168.1.100:8080  # Use your machine's IP!
EXPO_PUBLIC_ENVIRONMENT=development
```

### Development Database

```bash
# Start PostgreSQL in Docker
cd secure-stack/infra
docker-compose up -d postgres redis

# Run migrations
cd ../api-rust
sqlx migrate run

# Database is ready!
# Connect with: postgres://postgres:postgres@localhost:5432/viralvine
```

### Testing Configuration

For running tests locally:

```bash
# Rust tests
cd secure-stack/api-rust
cargo test --all

# Next.js tests
cd ../web-next
npm test

# API integration tests
npm install axios chalk
API_URL=http://localhost:8080 node test_api_rust.js
```

---

## Staging Environment

### Infrastructure Setup

Staging is a **production-like environment** for final testing before launch.

```bash
# Staging should mirror production:
# - Same number of replicas? No (can be smaller)
# - Same databases? Yes (but possibly smaller)
# - Same security settings? Yes
# - Same monitoring? Yes
```

### Staging Configuration

**Setup TLS certificates:**
```bash
# Use Let's Encrypt (free)
# Domain: staging-api.viralvine.com
# Domain: staging.viralvine.com

# Using Caddy (auto-renews certificates)
caddy version  # Should output version
```

**Rust Backend (.env):**
```bash
APP_ENV=staging
APP_HOST=0.0.0.0
APP_PORT=8080

# Use staging database (not production!)
DATABASE_URL=postgresql://app_user:StagingPassword123@staging-db.internal:5432/viralvine_staging

JWT_SECRET=staging-jwt-secret-from-vault
ALLOWED_ORIGINS=https://staging.viralvine.com,https://staging-api.viralvine.com

RUST_LOG=info,viralvine=debug
```

**Next.js Frontend (.env.local):**
```bash
NEXT_PUBLIC_API_BASE_URL=https://staging-api.viralvine.com
NEXT_PUBLIC_ENVIRONMENT=staging
NEXT_PUBLIC_DEBUG_MODE=false
```

### Staging Deployment

```bash
# 1. Build Docker images
cd secure-stack/api-rust
docker build -t viralvine-api:staging-v1.0.0 .

cd ../web-next
docker build -t viralvine-web:staging-v1.0.0 .

# 2. Push to registry
docker push registry.company.com/viralvine-api:staging-v1.0.0
docker push registry.company.com/viralvine-web:staging-v1.0.0

# 3. Deploy with docker-compose
docker-compose -f staging-compose.yml up -d

# 4. Run migrations
docker exec viralvine-api sqlx migrate run

# 5. Test
npm install axios chalk
API_URL=https://staging-api.viralvine.com node test_api_rust.js
```

### Staging Testing Checklist

- [ ] Register new user
- [ ] Login and get tokens
- [ ] Refresh token
- [ ] Create report
- [ ] List reports
- [ ] Admin login
- [ ] Moderate bulletin
- [ ] Check logs for errors
- [ ] Verify backups running
- [ ] Test rate limiting
- [ ] Test TLS certificate

---

## Production Environment

### Pre-Production Checklist

**1. Secrets Preparation**

Generate or obtain these secrets:
```bash
# JWT Secret (256-bit)
openssl rand -base64 32

# Database password (generate strong password)
openssl rand -base64 20

# Admin password (change immediately after setup)
openssl rand -base64 20

# Facebook API token (from Facebook developer console)
# Store in secure vault
```

**2. Store Secrets in Vault**

Use one of:
- AWS Secrets Manager
- HashiCorp Vault
- Azure Key Vault
- Encrypted configuration service

Example with AWS Secrets Manager:
```bash
# Create secrets
aws secretsmanager create-secret \
  --name viralvine/prod/jwt-secret \
  --secret-string "your-256-bit-random-secret"

aws secretsmanager create-secret \
  --name viralvine/prod/db-password \
  --secret-string "strong-database-password"

# Retrieve in application
aws secretsmanager get-secret-value \
  --secret-id viralvine/prod/jwt-secret
```

**3. Infrastructure Setup**

```bash
# Domain names registered and pointing to servers
# DNS records configured:
#   api.viralvine.com           → API load balancer
#   www.viralvine.com           → Web app load balancer

# TLS certificates obtained (Let's Encrypt or paid)
# Certificates have > 30 days validity remaining

# Load balancer configured and health checks active

# Database replicas running (optional but recommended)

# Backup system tested and working

# Monitoring & alerting configured
```

### Production Configuration

**Rust Backend (.env):**
```bash
APP_ENV=production
APP_HOST=0.0.0.0
APP_PORT=8080

# Retrieve from vault, not hardcoded!
DATABASE_URL=postgresql://app_user:${VAULT_DB_PASSWORD}@prod-db.internal:5432/viralvine_prod
JWT_SECRET=${VAULT_JWT_SECRET}

RUST_LOG=warn,viralvine=info

FACEBOOK_ACCESS_TOKEN=${VAULT_FACEBOOK_TOKEN}
FACEBOOK_INGEST_LIMIT_PER_SOURCE=50
AUTO_PUBLISH_TRUST_THRESHOLD=90

ALLOWED_ORIGINS=https://api.viralvine.com,https://www.viralvine.com
```

**Next.js Frontend (.env.local):**
```bash
NEXT_PUBLIC_API_BASE_URL=https://api.viralvine.com
NEXT_PUBLIC_ENVIRONMENT=production
NEXT_PUBLIC_DEBUG_MODE=false
NEXT_PUBLIC_GA_ID=UA-XXXXXXXX-X  # Google Analytics
```

### Production Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for detailed procedures.

```bash
# 1. Code review & approval
# 2. Build artifacts
# 3. Run security scans
# 4. Deploy to staging (if not already)
# 5. 48-hour testing window
# 6. Get team sign-off
# 7. Deploy to production
# 8. Run smoke tests
# 9. Monitor error rate
```

### Production Monitoring

Essential metrics to monitor:

```
API Response Time P99        < 200ms
Error Rate                   < 0.5%
Database Connections Used    < 18/20
Memory Usage                 < 60%
CPU Usage                    < 80%
Disk Usage                   < 85%
Request Rate                 Sustainable
Failed Logins               Log for analysis
Rate Limit Triggers         Analyze for attacks
```

---

## Security Best Practices

### 1. Never Commit Secrets

```bash
# Good ✅
.env                  # gitignored
.env.local            # gitignored
.env.production        # gitignored

# Bad ❌
.env.example with real secrets
Hardcoded secrets in code
Secrets in commit messages
Secrets in logs
```

### 2. Use Environment-Specific Secrets

```bash
# Development
JWT_SECRET=dev-123

# Staging  
JWT_SECRET=${VAULT_STAGING_JWT}

# Production
JWT_SECRET=${VAULT_PROD_JWT}

# Each rotated independently on different schedules
```

### 3. Rotate Secrets Regularly

| Secret | Frequency | Who | How |
|--------|-----------|-----|-----|
| JWT_SECRET | 30 days | DevOps | Generate new, update config, restart |
| DB password | 90 days | DBA | Update in vault + app config |
| API tokens | 90 days | Engineer | Regenerate in service console |
| TLS certs | Yearly | DevOps | Auto-renewed by Let's Encrypt |

### 4. Audit Secret Access

```bash
# AWS Secrets Manager access logs
aws secretsmanager list-secrets-history \
  --id viralvine/prod/jwt-secret

# Who accessed? When? What did they retrieve?
# Review monthly for suspicious activity
```

### 5. Limit Secret Access

Use principle of least privilege:

```bash
# Application service account can only read:
# - viralvine/prod/jwt-secret (contains JWT key)
# - viralvine/prod/db-password (database access)

# But NOT read:
# - Other environment secrets
# - Other application secrets
# - Admin credentials
```

---

## Secrets Management

### Using AWS Secrets Manager

**Create secret:**
```bash
aws secretsmanager create-secret \
  --name viralvine/production/jwt-secret \
  --secret-string "$(openssl rand -base64 32)" \
  --tags Key=Environment,Value=production
```

**Retrieve in application:**
```rust
// In Rust code
use aws_sdk_secretsmanager::Client;

let client = Client::new(&aws_config);
let secret = client
    .get_secret_value()
    .secret_id("viralvine/production/jwt-secret")
    .send()
    .await?;

let jwt_secret = secret.secret_string().unwrap();
```

**Rotate secret:**
```bash
# Update secret value
aws secretsmanager update-secret \
  --secret-id viralvine/production/jwt-secret \
  --secret-string "$(openssl rand -base64 32)"

# Restart application to load new secret
docker-compose restart api
```

### Using HashiCorp Vault

**Login to Vault:**
```bash
vault login -method=aws
```

**Read secret:**
```bash
vault kv get secret/viralvine/production/jwt-secret
```

**Update secret:**
```bash
vault kv put secret/viralvine/production/jwt-secret \
  value="$(openssl rand -base64 32)"
```

### Using Kubernetes Secrets

If using Kubernetes:

```yaml
# Create secret
kubectl create secret generic viralvine-secrets \
  --from-literal=jwt-secret="$(openssl rand -base64 32)" \
  --from-literal=db-password="strong-password" \
  -n production

# Reference in deployment
env:
  - name: JWT_SECRET
    valueFrom:
      secretKeyRef:
        name: viralvine-secrets
        key: jwt-secret
```

---

## Environment Variables Reference

### Critical Variables (Must Set)

| Variable | Required | Impact if Missing |
|----------|----------|-------------------|
| DATABASE_URL | Yes | **App crashes** |
| JWT_SECRET | Yes | **Auth fails** |
| APP_ENV | No | Defaults to dev |
| NEXT_PUBLIC_API_BASE_URL | Yes (frontend) | **Frontend can't reach API** |

### Important Variables (Should Set)

| Variable | Impact |
|----------|--------|
| ALLOWED_ORIGINS | CORS blocks requests from wrong origins |
| FACEBOOK_ACCESS_TOKEN | Facebook ingestion disabled |
| RUST_LOG | Can't debug issues in production |

### Optional Variables

| Variable | Default | Effect |
|----------|---------|--------|
| REDIS_URL | Empty | Caching disabled (optional) |
| SENTRY_DSN | Empty | Error tracking disabled |
| GA_ID | Empty | Analytics disabled |

### Finding Environment Variables

**Backend variables:** `secure-stack/api-rust/.env.example`
**Frontend variables:** `secure-stack/web-next/.env.local.example`
**Mobile variables:** `secure-stack/mobile-expo/.env.example`

---

## Troubleshooting

### "DATABASE_URL not set"

```bash
# Check .env file exists
ls -la .env

# Check variable is set
cat .env | grep DATABASE_URL

# If using docker-compose
docker-compose exec api env | grep DATABASE_URL
```

### "Connection refused" to database

```bash
# Check database is running
docker ps | grep postgres

# Check connection string
psql postgresql://user:pass@host:5432/db

# Verify firewall allows connection
nc -v postgres-host 5432
```

### "Authentication failed" for API

```bash
# Check JWT_SECRET is set correctly
echo $JWT_SECRET

# Verify token format
# Should be: eyJhbGc...

# Check token expiration
# Set RUST_LOG=debug to see token validation errors
```

### "Cannot connect to API" from frontend

```bash
# Check NEXT_PUBLIC_API_BASE_URL
cat .env.local | grep API_BASE_URL

# Verify API is running
curl http://localhost:8080/health

# Check CORS settings
# API should have frontend domain in ALLOWED_ORIGINS
```

---

## Summary

| Environment | Database | Secrets | Uptime | Backups | Monitoring |
|-------------|----------|---------|--------|---------|------------|
| Development | Local | Hardcoded | None | Manual | Console logs |
| Staging | Remote | Vault | 95% | Automated daily | Dashboard |
| Production | Remote HA | Vault encrypted | 99.5% | Automated hourly | 24/7 monitoring |

---

**For more information:**
- [DEPLOYMENT.md](DEPLOYMENT.md) - Deployment procedures
- [SECURITY.md](SECURITY.md) - Security practices
- [DEVELOPER_QUICK_START.md](DEVELOPER_QUICK_START.md) - Quick reference
- [API.md](API.md) - API configuration

---

**Last Updated:** March 13, 2026
**Version:** 1.0.0
**Status:** Production Ready ✅
