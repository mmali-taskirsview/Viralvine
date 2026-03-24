# Local Development Guide

Complete setup guide for running ViralVine locally with Docker Compose, including all three services (Backend, Rust API, Frontend) and supporting services (PostgreSQL, Redis, Nginx).

## Prerequisites

### System Requirements

- **OS**: macOS, Linux, or Windows (WSL2 recommended)
- **Docker**: 20.10+ ([Install Docker Desktop](https://www.docker.com/products/docker-desktop))
- **Docker Compose**: 1.29.0+ (included with Docker Desktop)
- **Disk Space**: 5GB minimum
- **RAM**: 4GB minimum (8GB recommended)
- **Ports Available**: 3000, 3001, 5432, 6379, 8000, 80, 443

### Optional Tools

- **Git**: Version control
- **VS Code**: Code editor with recommended extensions
- **Postman**: API testing
- **DBeaver**: Database administration

## Quick Start (5 minutes)

### 1. Clone/Setup Project

```bash
cd /path/to/viralvine
```

### 2. Copy Environment Configuration

```bash
# Copy example environment file
cp .env.example .env

# Edit .env if needed (defaults work for local development)
```

### 3. Start All Services

```bash
# Start all services in background
docker-compose up -d

# View startup progress
docker-compose logs -f

# Wait for all services to be healthy (check "healthy" status)
docker-compose ps
```

### 4. Seed Database

```bash
# In a new terminal
docker-compose exec backend npm run seed

# Or with fresh start (clears existing data)
docker-compose exec backend npm run seed -- --fresh
```

### 5. Access Services

| Service | URL | Notes |
|---------|-----|-------|
| **Frontend** | http://localhost:3000 | Next.js Admin Dashboard |
| **Backend API** | http://localhost:3001 | Node.js REST API |
| **Rust API** | http://localhost:8000 | Type-safe Analytics |
| **Database** | localhost:5432 | PostgreSQL (use DBeaver or psql) |
| **Redis** | localhost:6379 | Cache layer |
| **Nginx** | http://localhost | Reverse proxy |

## Demo Credentials

Use these credentials to log into the admin dashboard:

```
Admin Account:
  Email:    admin@viralvine.com
  Password: Admin123!@#
  Role:     admin

Operator Account:
  Email:    operator@viralvine.com
  Password: Operator123!@#
  Role:     operator

Analyst Account:
  Email:    analyst@viralvine.com
  Password: Analyst123!@#
  Role:     analyst

Viewer Account:
  Email:    viewer@viralvine.com
  Password: Viewer123!@#
  Role:     viewer
```

## Common Commands

### View Logs

```bash
# All services
docker-compose logs -f

# Specific service
docker-compose logs -f backend
docker-compose logs -f api
docker-compose logs -f frontend
docker-compose logs -f postgres

# Last N lines
docker-compose logs --tail=50 backend
```

### Database Operations

```bash
# Connect to PostgreSQL
docker-compose exec postgres psql -U postgres -d viralvine

# Common queries in psql:
\dt                           # List tables
SELECT * FROM users;         # View users
SELECT COUNT(*) FROM ad_events;  # Count events
\q                            # Exit

# Run SQL file
docker-compose exec postgres psql -U postgres -d viralvine -f /path/to/file.sql

# Backup database
docker-compose exec postgres pg_dump -U postgres viralvine > backup.sql

# Restore database
docker-compose exec postgres psql -U postgres viralvine < backup.sql
```

### Backend API

```bash
# Run tests
docker-compose exec backend npm test
docker-compose exec backend npm run test:coverage

# Install new packages
docker-compose exec backend npm install package-name

# Run seed script
docker-compose exec backend npm run seed
docker-compose exec backend npm run seed -- --fresh
```

### Frontend

```bash
# Build for production
docker-compose exec frontend npm run build

# Run tests
docker-compose exec frontend npm test

# Install new packages
docker-compose exec frontend npm install package-name
```

### Rust API

```bash
# View Rust API logs
docker-compose logs -f api

# Check Rust API health
curl http://localhost:8000/health

# View stats endpoint
curl http://localhost:8000/ads/stats/placements?days=7
```

### Service Management

```bash
# Stop all services
docker-compose down

# Stop specific service
docker-compose stop backend

# Start specific service
docker-compose up -d backend

# Remove all containers and data
docker-compose down -v

# Force rebuild
docker-compose up -d --build

# Pull latest images
docker-compose pull

# Restart all services
docker-compose restart

# View configuration
docker-compose config
```

## Development Workflow

### Running with Hot Reload

Backend and Frontend automatically reload on code changes:

```bash
# Backend changes to server.js have hot-reload (nodemon)
docker-compose logs -f backend

# Frontend changes to .tsx files have hot-reload (Next.js)
docker-compose logs -f frontend

# Rust API requires manual rebuild:
docker-compose restart api
```

### Making API Calls

#### Using curl

```bash
# Login to get JWT token
curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@viralvine.com","password":"Admin123!@#"}'

# Use token for protected endpoint
TOKEN="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
curl http://localhost:3001/api/users \
  -H "Authorization: Bearer $TOKEN"
```

#### Using Postman

1. Create new request
2. Set URL: `http://localhost:3001/api/...`
3. For protected endpoints:
   - Go to **Authorization** tab
   - Type: Bearer Token
   - Token: (paste JWT from login response)
4. Send request

#### Using JavaScript/Node.js

```javascript
const apiClient = axios.create({
  baseURL: 'http://localhost:3001',
});

// Login
const loginResponse = await apiClient.post('/api/auth/login', {
  email: 'admin@viralvine.com',
  password: 'Admin123!@#',
});

const token = loginResponse.data.token;

// Make authenticated request
const users = await apiClient.get('/api/users', {
  headers: {
    Authorization: `Bearer ${token}`,
  },
});
```

## Database Management

### Initial Setup

The database is automatically initialized on first `docker-compose up`:

1. PostgreSQL container starts
2. Migrations run automatically (`/docker-entrypoint-initdb.d/`)
3. Tables created: `users`, `campaigns`, `ad_events`, `refresh_tokens`
4. Indexes created for performance

### Seeding Data

```bash
# Seed with demo data (3000 events)
docker-compose exec backend npm run seed

# Fresh seed (clears existing data)
docker-compose exec backend npm run seed -- --fresh

# View seed progress
docker-compose logs backend
```

### Object Schemas

#### Users Table

```sql
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) UNIQUE NOT NULL,
  name VARCHAR(255),
  password_hash VARCHAR(255),
  role VARCHAR(50) -- admin, operator, analyst, viewer
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
```

#### Campaigns Table

```sql
CREATE TABLE campaigns (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255),
  description TEXT,
  start_date DATE,
  end_date DATE,
  budget DECIMAL(12,2),
  status VARCHAR(50), -- planned, active, completed
  placements JSONB,   -- ["placement1", "placement2"]
  created_at TIMESTAMP,
  updated_at TIMESTAMP
);
```

#### Ad Events Table

```sql
CREATE TABLE ad_events (
  id SERIAL PRIMARY KEY,
  placement_id VARCHAR(255),
  event VARCHAR(50),  -- impression, click, reward
  revenue DECIMAL(10,2),
  network VARCHAR(100),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
```

## Testing

### Backend Tests

```bash
# Run all tests
docker-compose exec backend npm test

# Run specific test file
docker-compose exec backend npm test -- users.test.js

# Watch mode (auto-rerun on changes)
docker-compose exec backend npm run test:watch

# With coverage report
docker-compose exec backend npm run test:coverage
```

### Frontend Tests

```bash
# Run all tests
docker-compose exec frontend npm test

# Watch mode
docker-compose exec frontend npm test -- --watch

# With coverage
docker-compose exec frontend npm test -- --coverage
```

### API Integration Testing

```bash
# Health check
curl http://localhost:3001/health
curl http://localhost:8000/health
curl http://localhost:3000

# API endpoints
curl http://localhost:3001/api/users
curl http://localhost:8000/ads/stats/placements?days=7
```

## Troubleshooting

### Services Not Starting

```bash
# Check service status
docker-compose ps

# Check logs for errors
docker-compose logs backend
docker-compose logs api
docker-compose logs frontend

# Common issues:
# - Port already in use: Change port in docker-compose.yml
# - Out of memory: Increase Docker memory allocation
# - Database connection failed: Wait for postgres to be healthy, then retry
```

### Database Connection Errors

```bash
# Verify PostgreSQL is running and healthy
docker-compose ps postgres

# Check database
docker-compose exec postgres psql -U postgres -d viralvine -c "SELECT 1"

# View connection string
echo "postgresql://postgres:postgres@postgres:5432/viralvine"

# Reset database
docker-compose down -v
docker-compose up -d postgres
docker-compose exec postgres psql -U postgres -d viralvine -f migrations/001_init.sql
```

### Backend Not Connecting to Database

```bash
# Verify environment variables
docker-compose exec backend env | grep DB_

# Check if backend can reach postgres
docker-compose exec backend nc -zv postgres 5432

# View backend logs
docker-compose logs -f backend
```

### API Not Responding

```bash
# Check if Rust API is running
docker-compose ps api

# Check logs
docker-compose logs -f api

# Verify health endpoint
curl http://localhost:8000/health

# Rebuild if needed
docker-compose up -d --build api
```

### Frontend Build Issues

```bash
# Clear Next.js cache
docker-compose exec frontend rm -rf .next

# Rebuild Next.js
docker-compose up -d --build frontend

# Check Node version
docker-compose exec frontend node --version

# Check dependencies
docker-compose exec frontend npm list
```

### Redis Not Available

```bash
# Check Redis status
docker-compose ps redis

# Test Redis connection
docker-compose exec redis redis-cli ping

# If issues, restart Redis
docker-compose restart redis
```

## Performance Optimization

### Enable Database Query Logging

Add to `.env`:

```
DB_LOG_QUERIES=true
LOG_LEVEL=debug
```

### Monitor Resource Usage

```bash
# View Docker stats
docker stats

# View memory usage
docker-compose exec backend ps aux
```

### Clear Cache

```bash
# Clear Redis cache
docker-compose exec redis redis-cli FLUSHALL

# Clear Next.js cache
docker-compose exec frontend npm run clean

# Clear all volumes
docker-compose down -v
```

## Production Considerations

⚠️ **DO NOT use this docker-compose.yml for production**

For production, see [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) for:
- Kubernetes deployment
- Security hardening
- SSL/TLS certificates
- Environment variable management
- Backup and restore procedures
- Monitoring and alerting

### Production Checklist

- [ ] Change all default passwords
- [ ] Use strong JWT_SECRET (not 'dev-secret-key-change-in-production')
- [ ] Enable SSL/TLS
- [ ] Set up proper logging and monitoring
- [ ] Configure database backups
- [ ] Implement rate limiting
- [ ] Set up health checks and auto-recovery
- [ ] Use production-grade database (AWS RDS, Google Cloud SQL)
- [ ] Use production-grade Redis (AWS ElastiCache)
- [ ] Implement CORS properly
- [ ] Use secrets management (AWS Secrets Manager, HashiCorp Vault)

## Additional Resources

- [Docker Documentation](https://docs.docker.com/)
- [Docker Compose Documentation](https://docs.docker.com/compose/)
- [PostgreSQL Documentation](https://www.postgresql.org/docs/)
- [Next.js Documentation](https://nextjs.org/docs)
- [Express.js Documentation](https://expressjs.com/)
- [Axum (Rust) Documentation](https://docs.rs/axum/)

## Support

For issues or questions:

1. Check [Troubleshooting](#troubleshooting) section
2. Review service logs: `docker-compose logs -f`
3. Check [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) for production guidance
4. Review [README.md](README.md) for project overview
