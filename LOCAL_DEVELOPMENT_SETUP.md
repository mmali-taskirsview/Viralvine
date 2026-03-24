# Phase 9: Local Development Environment Setup

**Complete Guide to Running ViralVine Locally**

---

## Overview

This guide walks you through setting up ViralVine's complete stack locally using Docker Compose. The setup mirrors production as closely as possible, including all monitoring, tracing, and job queue systems.

**What You'll Get:**
- ✅ PostgreSQL database with auto-migrations
- ✅ Redis caching layer
- ✅ Node.js backend API
- ✅ Rust Actix API
- ✅ Next.js web frontend
- ✅ React Native mobile app
- ✅ Elasticsearch + Jaeger distributed tracing
- ✅ Prometheus + Grafana monitoring
- ✅ Loki log aggregation
- ✅ 3 background job workers
- ✅ Admin UI tools (pgAdmin, Redis Commander)

**System Requirements:**
- Docker Desktop (latest version)
- Docker Compose 2.0+
- 8GB+ RAM (recommended 16GB)
- 10GB+ disk space
- macOS, Linux, or Windows (WSL2)

---

## Prerequisites

### 1. Install Docker

**Windows/Mac:**
```bash
# Download from https://www.docker.com/products/docker-desktop
# Install and start Docker Desktop
docker --version
docker-compose --version
```

**Linux:**
```bash
# Install Docker
sudo apt-get update
sudo apt-get install docker.io docker-compose

# Add user to docker group
sudo usermod -aG docker $USER
newgrp docker
```

### 2. Clone Repository

```bash
git clone <repository-url>
cd viralvine
```

### 3. Create Environment File

```bash
# Copy example env file
cp .env.example .env

# Edit with your settings (see Configuration section)
nano .env  # or use your editor
```

---

## Quick Start (5 minutes)

### Option A: Automated (Recommended)

```bash
# Use helper script (see scripts section)
./scripts/start-dev.sh

# Or with Windows PowerShell
.\scripts\start-dev.ps1
```

### Option B: Manual

```bash
# Build images
docker-compose build

# Start all services
docker-compose up -d

# Check status
docker-compose ps

# View logs
docker-compose logs -f
```

### Option C: Selective Start

```bash
# Start only core services (fast for testing)
docker-compose up -d postgres redis backend

# Start with monitoring
docker-compose up -d postgres redis backend api web prometheus grafana

# Start full stack with job workers
docker-compose up -d
```

---

## Service Access URLs

After startup, access services at:

| Service | URL | Credentials |
|---------|-----|-------------|
| **Web Frontend** | http://localhost:3000 | N/A |
| **Backend API** | http://localhost:3001 | N/A |
| **Rust API** | http://localhost:8000 | N/A |
| **Grafana** | http://localhost:3010 | admin / ChangeMe123!@# |
| **Jaeger Traces** | http://localhost:16686 | N/A |
| **Prometheus** | http://localhost:9090 | N/A |
| **pgAdmin** | http://localhost:5050 | admin@viralvine.local / AdminPass123!@# |
| **Redis Commander** | http://localhost:8081 | N/A |

---

## Configuration

### Environment File (.env)

Create `.env` from `.env.example` and customize:

```bash
# Database
DB_USER=viralvine
DB_PASSWORD=LocalDev123!@#
DB_NAME=viralvine_dev
DB_PORT=5432

# Redis
REDIS_PASSWORD=RedisPass123!@#
REDIS_PORT=6379

# APIs
BACKEND_PORT=3001
API_PORT=8000
WEB_PORT=3000

# Authentication
JWT_SECRET=dev-secret-key-change-in-production

# External Services (optional - leave empty if not testing)
SENDGRID_API_KEY=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
FACEBOOK_APP_ID=
FACEBOOK_APP_SECRET=
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=

# Admin Tools
PGADMIN_EMAIL=admin@viralvine.local
PGADMIN_PASSWORD=AdminPass123!@#
GRAFANA_PASSWORD=ChangeMe123!@#
```

### Database Seeding

Database auto-runs migrations on startup:
1. `setup_database_simple.sql` - Initial schema
2. `migrations/001_init.sql` - Core tables
3. `migrations/002_facebook_ingestion.sql` - Facebook tables

To reseed:
```bash
docker-compose exec postgres psql -U viralvine -d viralvine_dev -f /docker-entrypoint-initdb.d/01-init.sql
```

---

## Common Workflows

### Start Fresh Development

```bash
# Stop and remove everything
docker-compose down -v

# Start completely fresh
docker-compose up -d

# Check logs
docker-compose logs -f
```

### View Logs

```bash
# All services
docker-compose logs -f

# Specific service
docker-compose logs -f backend
docker-compose logs -f api
docker-compose logs -f postgres

# Last 100 lines
docker-compose logs --tail=100

# Follow backend and API
docker-compose logs -f backend api
```

### Access Database

```bash
# Via psql
docker-compose exec postgres psql -U viralvine -d viralvine_dev

# Via pgAdmin
# Visit http://localhost:5050
# Add server: postgres:5432
```

### Access Redis

```bash
# Via redis-cli
docker-compose exec redis redis-cli -a RedisPass123!@#

# Via Redis Commander UI
# Visit http://localhost:8081

# Common commands
> PING
> KEYS *
> FLUSHDB        # Clear current DB
> MONITOR        # Watch commands live
```

### View Traces in Jaeger

```bash
# Visit http://localhost:16686
# Select service from dropdown
# Click "Find Traces"
# Click a trace to see full request flow
```

### View Metrics in Prometheus

```bash
# Visit http://localhost:9090
# Type metric name: http_requests_total
# Click Graph
# View time series data
```

### View Dashboards in Grafana

```bash
# Visit http://localhost:3010
# Login: admin / ChangeMe123!@#
# Home → Dashboards
# - ViralVine Overview
# - Application Metrics
# - Database Performance
# - System Resources
```

---

## Debugging

### Service Won't Start

```bash
# Check Docker daemon
docker ps

# Check docker-compose syntax
docker-compose config

# See service logs
docker-compose logs <service-name>

# Inspect service
docker-compose ps
docker-compose logs backend --tail=50
```

### Port Already in Use

```bash
# Change port in .env
sed -i 's/BACKEND_PORT=3001/BACKEND_PORT=3002/' .env

# Or manually stop conflicting process (on port 3001)
# Windows
netstat -ano | findstr :3001
taskkill /PID <PID> /F

# macOS/Linux
lsof -ti:3001 | xargs kill -9
```

### Database Connection Issues

```bash
# Test database
docker-compose exec postgres pg_isready -U viralvine

# Check connection
docker-compose exec backend node -e "require('pg'); console.log('OK')"

# View database logs
docker-compose logs postgres
```

### Memory Issues

```bash
# Check current usage
docker stats

# Increase Docker memory
# Windows/Mac: Docker Desktop → Settings → Resources → Memory: 16GB
# Linux: systemctl restart docker
```

### Redis Connection Issues

```bash
# Test Redis
docker-compose exec redis redis-cli -a RedisPass123!@# ping

# Check Redis logs
docker-compose logs redis
```

---

## Development Best Practices

### 1. Hot Reload

Services support live reload:

**Node.js**
- Edit `simple-backend/` files
- Auto-reloads via nodemon

**Rust**
- Edit `secure-stack/api-rust/src/` files
- Requires manual restart: `docker-compose restart api`

**Next.js**
- Edit `secure-stack/web-next/` files
- Auto-reloads via Fast Refresh

### 2. Database Migrations

Create new migration:
```bash
# Add SQL file to secure-stack/api-rust/migrations/
# Format: NNN_description.sql
# Example: 004_add_analytics_table.sql

# Docker auto-runs on startup
docker-compose up -d postgres
```

### 3. Testing

Run tests locally:
```bash
# Backend tests
docker-compose exec backend npm run test

# API tests
docker-compose exec api cargo test

# E2E tests
docker-compose exec web npm run test:e2e
```

### 4. Environment Variables

For third-party services (SendGrid, Stripe, etc.):

```bash
# Add to .env
SENDGRID_API_KEY=SG_your_key_here
STRIPE_SECRET_KEY=sk_live_your_key_here

# Reload service
docker-compose restart backend
```

### 5. Database Backup

```bash
# Backup database
docker-compose exec postgres pg_dump -U viralvine -d viralvine_dev > backup.sql

# Restore database
docker-compose exec -T postgres psql -U viralvine -d viralvine_dev < backup.sql
```

---

## Performance Tuning

### 1. Database Query Optimization

```bash
# Enable query logging
docker-compose exec postgres psql -U viralvine -d viralvine_dev
> SET log_min_duration_statement = 1000;  -- Log queries > 1 second

# View slow query logs
docker-compose logs postgres | grep duration
```

### 2. Cache Hit Ratio

```bash
# Monitor cache stats
docker-compose exec redis redis-cli -a RedisPass123!@# INFO stats

# Check hit ratio
docker-compose exec redis redis-cli -a RedisPass123!@# INFO keyspace
```

### 3. Monitor Resource Usage

```bash
# Real-time stats
docker stats

# Or in Grafana:
# http://localhost:3010 → System Resources dashboard
```

### 4. Profiling

**Node.js:**
```bash
# Generate flamegraph
docker-compose exec backend npm run profile

# View: node_modules/.bin/0x out/
```

**Rust:**
```bash
# With sampling profiler
docker-compose exec api perf record -F 99 target/debug/main
docker-compose exec api perf script
```

---

## Job Queue Testing

### Monitor Jobs

```bash
# Via Redis Commander
http://localhost:8081
# Select DB: Look for queue:* keys

# Via API
curl http://localhost:3001/api/queue-stats

# View queue depths
curl http://localhost:3001/api/jobs/webhooks/stats
curl http://localhost:3001/api/jobs/emails/stats
curl http://localhost:3001/api/jobs/reports/stats
```

### Create Test Job

```bash
# Trigger webhook job
curl -X POST http://localhost:3001/api/webhooks/test \
  -H "Content-Type: application/json" \
  -d '{"url": "https://webhook.site/unique-id"}'

# Trigger email job
curl -X POST http://localhost:3001/api/emails/test \
  -H "Content-Type: application/json" \
  -d '{"to": "user@example.com", "subject": "Test"}'

# View worker logs
docker-compose logs -f job-worker-webhooks
docker-compose logs -f job-worker-emails
docker-compose logs -f job-worker-reports
```

### Retry Failed Job

```bash
# List failed jobs
curl http://localhost:3001/api/queue-stats/failed

# Retry specific job
curl -X POST http://localhost:3001/api/jobs/{queue}/{jobId}/retry
```

---

## Cleanup & Reset

### Stop Services

```bash
# Stop (keep data)
docker-compose stop

# Stop and remove containers
docker-compose down

# Stop and remove everything (destructive!)
docker-compose down -v
```

### Reset Database Only

```bash
# Keep services running, reset DB
docker-compose exec -T postgres psql -U viralvine -d viralvine_dev \
  -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"

# Re-run migrations
docker-compose restart postgres
```

### Clean Up Docker Resources

```bash
# Remove unused images
docker image prune

# Remove unused volumes
docker volume prune

# Remove all unused resources
docker system prune -a
```

---

## Troubleshooting Guide

### "Port 3000 already in use"

```bash
# Change WEB_PORT in .env
WEB_PORT=3002

# Restart
docker-compose restart web
```

### "Cannot connect to database"

```bash
# Check if postgres is healthy
docker-compose ps postgres

# View postgres logs
docker-compose logs postgres

# Check DATABASE_URL format
echo $DATABASE_URL
# Should be: postgresql://user:pass@postgres:5432/db
```

### "Redis connection refused"

```bash
# Verify Redis is running
docker-compose ps redis

# Check Redis password
grep REDIS_PASSWORD .env

# Test connection
docker-compose exec redis redis-cli -a <password> ping
```

### "Out of memory"

```bash
# Check current usage
docker stats

# Increase allocated resources:
# Windows/Mac: Docker Desktop → Preferences → Resources
# Linux: Depends on system; may need to reduce load by starting fewer services
```

### "Services slow or timing out"

```bash
# Restart stuck services
docker-compose restart

# Or clean restart
docker-compose down -v
docker-compose up -d
```

### "Migrations not running"

```bash
# Check if postgres is healthy
docker-compose exec postgres pg_isready

# Manually run migrations
docker-compose exec postgres psql -U viralvine -d viralvine_dev \
  -f /docker-entrypoint-initdb.d/02-migrations.sql
```

---

## Advanced Usage

### Scale Services

```bash
# Run multiple instances of a worker
docker-compose up -d --scale job-worker-webhooks=3

# View scaled services
docker-compose ps
```

### Custom Docker Network

```bash
# Services automatically on 'viralvine' network

# Connect from host machine
docker run -it --network viralvine postgres:15-alpine psql -h postgres...
```

### Volume Management

```bash
# View volumes
docker volume ls | grep viralvine

# Inspect volume
docker volume inspect viralvine_postgres_data

# Backup volume
docker run --rm -v viralvine_postgres_data:/data -v $(pwd):/backup alpine tar czf /backup/db.tar.gz -C /data .

# Restore volume
docker volume create viralvine_postgres_data
docker run --rm -v viralvine_postgres_data:/data -v $(pwd):/backup alpine tar xzf /backup/db.tar.gz -C /data
```

### Monitor in Real-Time

```bash
# Watch service status
watch -n 1 'docker-compose ps'

# Watch resource usage
watch -n 1 'docker stats --no-stream'

# Watch logs (all services color-coded)
docker-compose logs --follow --timestamps
```

---

## Next Steps

After setup:

1. **Verify Services**: Check all URLs in "Service Access URLs" section
2. **Run Tests**: `docker-compose exec backend npm run test`
3. **Create Sample Data**: Use admin tools to add test campaigns, users
4. **Make API Calls**: Test endpoints with curl or Postman
5. **View Traces**: Trigger requests and watch in Jaeger
6. **Monitor**: Check Grafana dashboards as services run
7. **Deploy**: Follow DEPLOYMENT.md for production

---

## Support

For issues or questions:

1. Check **Troubleshooting Guide** above
2. Review **docker-compose.yml** comments
3. Check service logs: `docker-compose logs <service>`
4. Review `.env` configuration
5. See PHASES_8_COMPLETE.md for monitoring access

---

## Files Reference

- **docker-compose.yml** - Service definitions (15 services)
- **.env.example** - Configuration template
- **.env** - Your local configuration (create from example)
- **PHASE9_COMPLETION.md** - Phase 9 summary
- **DEVELOPER_QUICK_START.md** - Quick reference
- **LOCAL_DEVELOPMENT_GUIDE.md** - Detailed guide (this file)

---

**Made with ❤️ for ViralVine developers**

*Last Updated: March 18, 2026*
