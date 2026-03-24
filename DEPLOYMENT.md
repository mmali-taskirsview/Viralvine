# ViralVine Deployment Guide

Complete instructions for deploying ViralVine to production environments.

**Target Audience:** DevOps, System Administrators, Team Leads

---

## 📋 Table of Contents

1. [Pre-Deployment Checklist](#pre-deployment-checklist)
2. [Infrastructure Requirements](#infrastructure-requirements)
3. [Local Development Setup](#local-development-setup)
4. [Staging Deployment](#staging-deployment)
5. [Production Deployment](#production-deployment)
6. [Database Migrations](#database-migrations)
7. [Monitoring & Logging](#monitoring--logging)
8. [Rollback Procedures](#rollback-procedures)
9. [Troubleshooting](#troubleshooting)

---

## Pre-Deployment Checklist

### Code Quality
- [ ] All GitHub Actions CI checks pass (7 required status checks)
  - Rust Backend Security
  - Rust Backend Tests
  - Rust Clippy Warnings
  - Next.js Tests
  - Mobile Expo Validation
  - CodeQL (Security)
  - Gitleaks (Secret Detection)
- [ ] Code review approved by 2+ team members
- [ ] No dependency vulnerabilities (`cargo audit`, `npm audit`)
- [ ] All unit tests passing locally

### Documentation
- [ ] API documentation updated in `API.md`
- [ ] Changelog updated with version number
- [ ] Migration scripts tested in staging
- [ ] Environment variables documented
- [ ] Known issues logged in README

### Security
- [ ] Secret tokens rotated (JWT key, database credentials)
- [ ] TLS certificates installed and valid
- [ ] Rate limiting configured appropriately
- [ ] Admin credentials changed from defaults
- [ ] Database backups tested and working

### Performance
- [ ] Database indexes created (see `DATABASE_MIGRATIONS.md`)
- [ ] Cache layer configured (Redis)
- [ ] Load balancer configured
- [ ] CDN configured for static assets (if applicable)

---

## Infrastructure Requirements

### Minimum Configuration (Production)

| Component | Requirement | Notes |
|-----------|-------------|-------|
| **CPU** | 4 cores | 2 core minimum, 4+ recommended |
| **RAM** | 8GB | 4GB minimum, 8GB+ recommended |
| **Storage** | 100GB SSD | For OS, app, logs, and database |
| **Database** | PostgreSQL 16 | Must support JSON/JSONB |
| **Cache** | Redis 6.0+ | For session/report caching |
| **OS** | Linux (Ubuntu 22.04+) | Windows Server supported but not recommended |

### Recommended Configuration (Production)

| Component | Specification |
|-----------|---------------|
| **CPU** | 8+ cores (dedicated) |
| **RAM** | 16GB+ |
| **Storage** | 500GB+ SSD (RAID 1 or higher) |
| **Database** | PostgreSQL 16 with streaming replication |
| **Cache** | Redis 7.0+ with persistence |
| **Load Balancer** | HAProxy or nginx |
| **Reverse Proxy** | Caddy or nginx with TLS |
| **Monitoring** | Prometheus + Grafana |
| **Logging** | ELK stack or CloudWatch |

---

## Local Development Setup

Quick setup for developers (5-10 minutes).

### Prerequisites
```bash
# Check versions
rustc --version          # >= 1.70
cargo --version          # >= 1.70
node --version           # >= 18.0
docker --version         # >= 20.0
docker-compose --version # >= 2.0
```

### 1. Clone Repository
```bash
git clone https://github.com/your-org/viralvine.git
cd viralvine
```

### 2. Start Database & Cache
```bash
cd secure-stack/infra
docker-compose up -d

# Wait for services to be ready
sleep 10

# Verify
docker-compose ps
```

### 3. Setup Rust Backend
```bash
cd ../api-rust

# Install dependencies
cargo build

# Run database migrations
sqlx migrate run

# Start dev server
cargo run
# Server listens on http://localhost:8080
```

### 4. Setup Next.js Frontend
```bash
cd ../web-next

# Install dependencies
npm install

# Configure environment
cp .env.local.example .env.local
# Edit .env.local and set API_URL=http://localhost:8080

# Start dev server
npm run dev
# Frontend available at http://localhost:3000
```

### 5. Setup Expo Mobile (Optional)
```bash
cd ../mobile-expo

# Install dependencies
npm install

# Using Expo Go app on phone
npx expo start

# Or build for development:
eas build --platform ios --local
eas build --platform android --local
```

### 6. Test Everything
```bash
# Run all tests
cd ../../
npm install axios chalk          # For API tests
node test_api_rust.js            # API endpoint tests

# Rust tests
cd secure-stack/api-rust
cargo test --all

# Next.js tests
cd ../web-next
npm test

# Or use pre-commit hooks
pre-commit install
git commit -m "test" --dry-run
```

---

## Staging Deployment

Test production environment before going live.

### 1. Infrastructure Setup
Deploy identical to production (see below) but on smaller machines:
- 2 CPU cores (vs 8+)
- 4GB RAM (vs 16GB)
- Single postgres instance (no replication)
- Single redis instance (no clustering)

### 2. Application Deployment

**Docker Image Building:**
```bash
# Build Rust backend image
cd secure-stack/api-rust
docker build -t viralvine-api:staging-v1.0.0 .

# Build Next.js frontend image
cd ../web-next
docker build -t viralvine-web:staging-v1.0.0 .

# Tag for registry
docker tag viralvine-api:staging-v1.0.0 registry.example.com/viralvine-api:staging-v1.0.0
docker tag viralvine-web:staging-v1.0.0 registry.example.com/viralvine-web:staging-v1.0.0

# Push to registry
docker push registry.example.com/viralvine-api:staging-v1.0.0
docker push registry.example.com/viralvine-web:staging-v1.0.0
```

**Deploy with Docker Compose:**
```bash
# On staging server
cat > /opt/viralvine/docker-compose.yml << 'EOF'
version: '3.8'

services:
  api:
    image: registry.example.com/viralvine-api:staging-v1.0.0
    ports:
      - "8080:8080"
    environment:
      DATABASE_URL: postgres://user:password@postgres:5432/viralvine
      REDIS_URL: redis://redis:6379
      JWT_SECRET: ${JWT_SECRET}
      RUST_LOG: debug
    depends_on:
      - postgres
      - redis
    restart: always
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8080/health"]
      interval: 30s
      timeout: 10s
      retries: 3

  web:
    image: registry.example.com/viralvine-web:staging-v1.0.0
    ports:
      - "3000:3000"
    environment:
      NEXT_PUBLIC_API_URL: http://localhost:8080
      NEXT_PUBLIC_ENVIRONMENT: staging
    depends_on:
      - api
    restart: always

  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: viralvine
      POSTGRES_USER: viralvine_user
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes:
      - /data/postgres:/var/lib/postgresql/data
    restart: always
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U viralvine_user"]
      interval: 10s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    volumes:
      - /data/redis:/data
    restart: always
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  postgres:
  redis:
EOF

# Start services
docker-compose -f /opt/viralvine/docker-compose.yml up -d

# Verify startup
docker-compose -f /opt/viralvine/docker-compose.yml logs -f api
```

### 3. Database Migrations

**Run migrations on staging:**
```bash
# Connect to staging postgres
docker exec viralvine-postgres psql -U viralvine_user -d viralvine -c "
  CREATE TABLE IF NOT EXISTS sqlx_migrations (
    version BIGINT PRIMARY KEY,
    description TEXT NOT NULL,
    installed_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    success BOOLEAN NOT NULL,
    execution_time BIGINT NOT NULL
  );
"

# Run migrations
docker exec viralvine-api sqlx migrate run

# Verify
docker exec viralvine-postgres psql -U viralvine_user -d viralvine -c "\dt"
```

### 4. Testing on Staging

```bash
# Test API endpoints
curl http://staging.example.com:8080/health

# Run test suite
API_URL=http://staging.example.com:8080 node test_api_rust.js

# Test frontend
# Open http://staging.example.com:3000 in browser
# Try: register → login → create report → submit

# Check logs
docker-compose logs -f api
docker-compose logs -f web
docker-compose logs -f postgres
```

### 5. Staging Monitoring

Monitor for 24-48 hours before production release:
```bash
# Watch error rates
docker exec viralvine-postgres psql -U viralvine_user -d viralvine -c "
  SELECT DATE_TRUNC('hour', created_at) as hour,
         action,
         success,
         COUNT(*) as count
  FROM audit_logs
  WHERE created_at > NOW() - INTERVAL '48 hours'
  GROUP BY hour, action, success
  ORDER BY hour DESC;
"

# Watch rate limiting
docker exec viralvine-postgres psql -U viralvine_user -d viralvine -c "
  SELECT identifier,
         COUNT(*) as attempts,
         MAX(created_at) as last_attempt
  FROM audit_logs
  WHERE action = 'login_failed'
    AND created_at > NOW() - INTERVAL '1 hour'
  GROUP BY identifier
  HAVING COUNT(*) > 5
  ORDER BY COUNT(*) DESC;
"
```

---

## Production Deployment

### 1. Pre-Flight Checks
```bash
# Verify all staging tests passed
# Verify all team sign-off obtained
# Verify DNS, TLS, domain configured
# Verify backup systems tested
# Verify monitoring systems ready
```

### 2. Production Infrastructure

**Use infrastructure-as-code (Terraform example):**
```hcl
# terraform/main.tf

resource "aws_ec2_instance" "viralvine_prod" {
  ami           = "ami-0c55b159cbfafe1f0"  # Ubuntu 22.04
  instance_type = "t3.2xlarge"              # 8 CPU, 32GB RAM
  
  root_block_device {
    volume_size           = 500
    volume_type           = "gp3"
    delete_on_termination = true
  }
  
  security_groups = ["prod-viralvine-sg"]
  
  tags = {
    Name        = "viralvine-prod"
    Environment = "production"
    Team        = "platform"
  }
}

resource "aws_db_instance" "postgres" {
  allocated_storage    = 1000
  engine              = "postgres"
  engine_version      = "16.2"
  instance_class      = "db.r6g.2xlarge"
  db_name             = "viralvine"
  username            = "postgres"
  password            = var.db_password
  skip_final_snapshot = false
  backup_retention_period = 30
  
  multi_az = true
}

resource "aws_elasticache_cluster" "redis" {
  cluster_id           = "viralvine-redis"
  engine              = "redis"
  engine_version      = "7.0"
  node_type          = "cache.r6g.xlarge"
  num_cache_nodes     = 3
  parameter_group_name = "redis7"
  
  automatic_failover_enabled = true
}
```

### 3. Deployment Process

**Steps:**
```bash
# 1. Tag release
git tag -a v1.0.0 -m "Production release v1.0.0"
git push origin v1.0.0

# 2. Trigger production build (via GitHub Actions)
# This will:
# - Run all tests (must pass)
# - Build Docker images
# - Push to production registry
# - Trigger deployment (if manual approval given)

# 3. Approve deployment in GitHub Actions UI

# 4. Monitor deployment
kubectl logs -f deployment/viralvine-api -n production
kubectl logs -f deployment/viralvine-web -n production

# 5. Run smoke tests
./test_api_rust.js --smoke-test --environment=production
```

### 4. DNS & TLS Configuration

**Using Caddy:**
```
api.viralvine.com {
    reverse_proxy localhost:8080 {
        header_up X-Forwarded-For {http.request.remote}
        header_up X-Forwarded-Proto {http.request.proto}
        header_up Host {http.request.host}
    }
    
    tls {
        protocols tls1.2 tls1.3
        ciphers TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384 TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256 TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305
    }
    
    rate_limit 100/m
    
    log {
        output file /var/log/caddy/api.log
    }
}

www.viralvine.com {
    reverse_proxy localhost:3000 {
        header_up X-Forwarded-For {http.request.remote}
        header_up X-Forwarded-Proto {http.request.proto}
    }
    
    tls {
        protocols tls1.2 tls1.3
    }
    
    encode gzip
    
    log {
        output file /var/log/caddy/web.log
    }
}
```

### 5. Environment Variables

**Production .env file:**
```bash
# Database
DATABASE_URL="postgres://user:password@prod-db.internal:5432/viralvine"
DATABASE_MAX_CONNECTIONS=20
DATABASE_TIMEOUT_SECONDS=30

# Redis
REDIS_URL="redis://:password@prod-redis.internal:6379/0"

# Security
JWT_SECRET="<generate-with: openssl rand -base64 32>"
ARGON2_MEMORY_MB=19
ARGON2_PARALLELISM=1
ARGON2_ITERATIONS=3

# Rate Limiting
RATE_LIMIT_WINDOW_MINUTES=15
RATE_LIMIT_MAX_ATTEMPTS=10

# Logging
RUST_LOG="info,viralvine=debug"
LOG_LEVEL="info"

# Admin
ADMIN_USERNAME="admin"
ADMIN_EMAIL="admin@viralvine.local"
ADMIN_PASSWORD="<generate-secure-password>"

# Facebook Integration
FACEBOOK_API_VERSION="v18.0"
FACEBOOK_ACCESS_TOKEN="<app-token>"
FACEBOOK_BUSINESS_ACCOUNT_ID="<account-id>"

# Email (if applicable)
SMTP_HOST="mail.example.com"
SMTP_PORT="587"
SMTP_USER="noreply@viralvine.com"
SMTP_PASSWORD="<app-password>"

# Environment
ENVIRONMENT="production"
RUST_BACKTRACE="1"
```

---

## Database Migrations

### Applying Migrations

```bash
# Automatic (application startup)
# Migrations run automatically when app starts

# Manual
docker exec viralvine-api sqlx migrate run \
  --source migrations \
  --database-url "postgres://user:pass@db:5432/viralvine"

# With specific version
sqlx migrate run --target-version 3
```

### Reverting Migrations

```bash
# CAUTION: Manual revert (downtime required)
# sqlx doesn't support automatic rollback, must do manually

# Example: Revert optimization index
docker exec viralvine-postgres psql -U postgres -d viralvine -c "
  DROP INDEX CONCURRENTLY idx_audit_logs_login_rate_limits;
"

# Then restart application
docker-compose restart api
```

---

## Monitoring & Logging

### Health Check Endpoint

```bash
# Should return 200 OK
curl https://api.viralvine.com/health

# Response:
# { "status": "ok", "timestamp": "2026-03-13T12:00:00Z" }
```

### Key Metrics to Monitor

| Metric | Alert Threshold | Action |
|--------|-----------------|--------|
| **API Response Time P99** | > 500ms | Scale up container replicas |
| **Error Rate** | > 1% | Check logs, investigate errors |
| **Database Connections** | > 18/20 | Optimize queries or increase pool |
| **Redis Memory** | > 80% | Increase eviction timeout or memory |
| **Disk Usage** | > 85% | Archive logs, scale storage |
| **CPU Usage** | > 80% sustained | Scale horizontally |
| **Failed Login Attempts** | > 100/hour | Check for attacks |

### Logging Levels

```bash
# Debug (local development)
RUST_LOG=debug

# Info (staging)
RUST_LOG=info,viralvine=debug

# Production
RUST_LOG=warn,viralvine=info
```

### Log Locations

```bash
# Application logs
/var/log/viralvine/app.log

# PostgreSQL logs
/var/log/postgresql/postgresql.log

# Reverse proxy (Caddy)
/var/log/caddy/*.log

# Docker logs
docker logs viralvine-api
docker logs viralvine-postgres
```

---

## Rollback Procedures

### Quick Rollback (< 5 minutes)

**Scenario:** New deployment has bugs.

```bash
# 1. Identify good previous version
docker images | grep viralvine-api
# viralvine-api   latest    abc123...     2 hours ago
# viralvine-api   v0.9.0    def456...     1 week ago

# 2. Switch back to previous version
docker-compose down
sed -i 's|viralvine-api:latest|viralvine-api:v0.9.0|g' docker-compose.yml
docker-compose up -d

# 3. Verify
curl https://api.viralvine.com/health
node test_api_rust.js

# 4. Notify team
# Post in #deployments: "Rolled back to v0.9.0 due to [issue]"
```

### Full Rollback with Database

**Scenario:** Database migrations failed or caused issues.

```bash
# 1. Prepare backup restore
# List available backups
aws rds describe-db-snapshots \
  --db-instance-identifier viralvine-prod \
  --query 'DBSnapshots[*].[DBSnapshotIdentifier, SnapshotCreateTime]'

# 2. Restore from snapshot
# WARNING: This restores DATABASE. Application code rollback separate.

aws rds restore-db-instance-from-db-snapshot \
  --db-instance-identifier viralvine-prod-restore \
  --db-snapshot-identifier viralvine-prod-2026-03-13-02-00

# 3. Wait for restore to complete
watch 'aws rds describe-db-instances \
  --db-instance-identifier viralvine-prod-restore \
  --query "DBInstances[0].DBInstanceStatus"'

# 4. Switch DNS to restored database
# Update DATABASE_URL in container env to point to -restore instance

# 5. Deploy previous app version
docker-compose down
sed -i 's|viralvine-api:latest|viralvine-api:v0.9.0|g' docker-compose.yml
docker-compose up -d

# 6. Test thoroughly
# (smoke tests, database integrity checks, etc.)

# 7. Once stable, delete snapshot
aws rds delete-db-instance \
  --db-instance-identifier viralvine-prod-restore \
  --skip-final-snapshot
```

---

## Troubleshooting

### API Won't Start

**Logs show database connection error:**
```bash
# Check database is running
docker exec viralvine-postgres pg_isready -U viralvine_user

# If down, restart
docker-compose restart postgres

# Check credentials in .env
grep DATABASE_URL .env

# Test connection manually
docker exec viralvine-postgres psql -U viralvine_user -d viralvine -c "SELECT 1;"
```

### High CPU Usage

```bash
# Check slow queries
docker exec viralvine-postgres psql -U postgres -d viralvine << EOF
SELECT query, calls, mean_exec_time
FROM pg_stat_statements
ORDER BY mean_exec_time DESC
LIMIT 10;
EOF

# Add index if needed
# See DATABASE_MIGRATIONS.md
```

### Rate Limiting Too Aggressive

**Adjust in environment:**
```bash
RATE_LIMIT_WINDOW_MINUTES=15  # Increase window
RATE_LIMIT_MAX_ATTEMPTS=15    # Increase max attempts
```

**Then restart:**
```bash
docker-compose restart api
```

### High Memory Usage

```bash
# Check container memory
docker stats viralvine-api

# If PostgreSQL:
docker exec viralvine-postgres psql -U postgres -c "
  SELECT schemaname, tablename, pg_size_pretty(pg_total_relation_size(schemaname||'.'||tablename)) as size
  FROM pg_tables
  ORDER BY pg_total_relation_size(schemaname||'.'||tablename) DESC
  LIMIT 10;
"

# If Redis
docker exec viralvine-redis redis-cli INFO memory
```

### Deployment Takes Too Long

```bash
# Check docker build
docker build --progress=plain -t viralvine-api .

# Look for slow steps (npm install, cargo build)
# Consider: caching layers, using pre-built images

# Check network
docker pull registry.example.com/viralvine-api:latest
# If slow, upload to faster registry or use CDN
```

---

## Verification Checklist After Deployment

- [ ] Health check endpoint returns 200
- [ ] Can register new user
- [ ] Can log in
- [ ] Can refresh token
- [ ] Can create report
- [ ] Can retrieve reports
- [ ] Can list bulletins
- [ ] Admin endpoints require auth
- [ ] Rate limiting working (test with 11 failed logins)
- [ ] Logs appear in log files/service
- [ ] Metrics visible in monitoring dashboard
- [ ] Backups running on schedule
- [ ] Team notified of deployment
- [ ] Runbook updated with any changes

---

**Last Updated:** March 13, 2026
**Version:** 1.0.0
**Status:** Ready for Production ✅
