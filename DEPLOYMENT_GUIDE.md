# ViralVine Deployment & Operations Guide

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Development Environment Setup](#development-environment-setup)
3. [Production Deployment](#production-deployment)
4. [Database Setup](#database-setup)
5. [Security Configuration](#security-configuration)
6. [Scaling Strategy](#scaling-strategy)
7. [Monitoring & Logging](#monitoring--logging)
8. [Troubleshooting](#troubleshooting)
9. [Disaster Recovery](#disaster-recovery)

---

## Prerequisites

### System Requirements

- **OS**: Linux (Ubuntu 20.04 LTS+) or macOS
- **Node.js**: 18.x or higher
- **Rust**: 1.70+ (for API compilation)
- **PostgreSQL**: 14.x or higher
- **Docker**: 20.10+ (optional, for containerization)
- **Memory**: Minimum 4GB, recommended 8GB+
- **Disk**: Minimum 20GB for applications, 100GB+ for databases

### Required Software

```bash
# Ubuntu/Debian
sudo apt-get update
sudo apt-get install -y nodejs npm postgresql rust-lang git curl

# macOS (with Homebrew)
brew install node postgresql rust git docker
```

---

## Development Environment Setup

### 1. Clone Repository

```bash
git clone https://github.com/yourusername/viralvine.git
cd viralvine
```

### 2. Backend Setup (Node.js)

```bash
cd simple-backend

# Install dependencies
npm install

# Create .env file
cat > .env << EOF
DB_USER=postgres
DB_HOST=localhost
DB_NAME=viralvine
DB_PASSWORD=your_secure_password
DB_PORT=5432
JWT_SECRET=$(openssl rand -base64 32)
JWT_EXPIRY=24h
NODE_ENV=development
EOF

# Run database migrations
npm run migrate

# Start development server
npm run dev
```

The backend will run on `http://localhost:3001`

### 3. Rust API Setup

```bash
cd secure-stack/api-rust

# Copy environment
cp .env.example .env

# Build release
cargo build --release

# Run tests
cargo test

# Start server
cargo run --release
```

The API will run on `http://0.0.0.0:8000`

### 4. Frontend Setup (Next.js)

```bash
cd web-admin

# Install dependencies
npm install

# Create .env.local
cat > .env.local << EOF
NEXT_PUBLIC_API_URL=http://localhost:3001
EOF

# Run development server
npm run dev
```

The frontend will run on `http://localhost:3000`

### 5. Database Setup

```bash
# Connect to PostgreSQL
psql -U postgres

# Create database
CREATE DATABASE viralvine;

# Connect to the database
\c viralvine

# Run migrations (from Rust project)
psql -U postgres -d viralvine -f secure-stack/api-rust/migrations/001_init.sql
psql -U postgres -d viralvine -f secure-stack/api-rust/migrations/002_facebook_ingestion.sql
psql -U postgres -d viralvine -f secure-stack/api-rust/migrations/003_ads_and_campaigns.sql
```

---

## Production Deployment

### 1. Server Preparation

```bash
# Update system
sudo apt-get update && sudo apt-get upgrade -y

# Install Node.js LTS
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# Install PostgreSQL
sudo apt-get install -y postgresql postgresql-contrib

# Install Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source $HOME/.cargo/env
```

### 2. Application Deployment

```bash
# Create application directory
sudo mkdir -p /opt/viralvine
sudo chown $USER:$USER /opt/viralvine
cd /opt/viralvine

# Clone and setup backend
git clone <repo> .
cd simple-backend
npm install --production
npm run build

# Copy environment variables (update with production values)
cp .env.example .env
# Edit .env with production values

# Create systemd service for Node.js backend
sudo tee /etc/systemd/system/viralvine-backend.service << EOF
[Unit]
Description=ViralVine Backend Service
After=network.target postgresql.service

[Service]
Type=simple
User=viralvine
WorkingDirectory=/opt/viralvine/simple-backend
ExecStart=/usr/bin/node server.js
Environment="NODE_ENV=production"
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF

# Create systemd service for Rust API
sudo tee /etc/systemd/system/viralvine-api.service << EOF
[Unit]
Description=ViralVine Rust API
After=network.target postgresql.service

[Service]
Type=simple
User=viralvine
WorkingDirectory=/opt/viralvine/secure-stack/api-rust
ExecStart=/opt/viralvine/secure-stack/api-rust/target/release/api
Environment="RUST_LOG=info"
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF

# Start services
sudo systemctl daemon-reload
sudo systemctl enable viralvine-backend viralvine-api
sudo systemctl start viralvine-backend viralvine-api
```

### 3. Nginx Reverse Proxy

```bash
# Install Nginx
sudo apt-get install -y nginx

# Configure reverse proxy
sudo tee /etc/nginx/sites-available/viralvine << 'NGINX'
upstream backend {
    server localhost:3001;
}

upstream rust_api {
    server localhost:8000;
}

upstream frontend {
    server localhost:3000;
}

server {
    listen 80;
    server_name api.viralvine.com;

    client_max_body_size 100M;

    # Backend API
    location /api {
        proxy_pass http://backend;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }

    # Rust API
    location /rust-api {
        proxy_pass http://rust_api;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
    }

    # Frontend
    location / {
        proxy_pass http://frontend;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
NGINX

# Enable site and test
sudo ln -sf /etc/nginx/sites-available/viralvine /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

### 4. SSL/TLS with Let's Encrypt

```bash
# Install Certbot
sudo apt-get install -y certbot python3-certbot-nginx

# Obtain certificate
sudo certbot certonly --nginx -d api.viralvine.com -d viralvine.com

# Auto-renewal (automatically configured)
sudo systemctl enable certbot.timer
sudo systemctl start certbot.timer
```

---

## Database Setup

### 1. PostgreSQL Configuration

```bash
# Edit PostgreSQL configuration
sudo nano /etc/postgresql/14/main/postgresql.conf

# Recommended settings for production:
max_connections = 200
shared_buffers = 4GB (25% of RAM)
effective_cache_size = 12GB (75% of RAM)
maintenance_work_mem = 1GB
checkpoint_completion_target = 0.9
wal_buffers = 16MB
default_statistics_target = 100
random_page_cost = 1.1
effective_io_concurrency = 200
work_mem = 10MB
min_wal_size = 1GB
max_wal_size = 4GB

# Restart PostgreSQL
sudo systemctl restart postgresql
```

### 2. Database Backup Strategy

```bash
# Create backup script
sudo tee /usr/local/bin/backup-viralvine.sh << 'BASH'
#!/bin/bash
BACKUP_DIR="/backups/viralvine"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

mkdir -p $BACKUP_DIR

# Full backup
pg_dump -U postgres viralvine | gzip > $BACKUP_DIR/full_$TIMESTAMP.sql.gz

# Keep only last 7 days
find $BACKUP_DIR -name "full_*.sql.gz" -mtime +7 -delete

echo "Backup completed: $BACKUP_DIR/full_$TIMESTAMP.sql.gz"
BASH

sudo chmod +x /usr/local/bin/backup-viralvine.sh

# Schedule daily backups (crontab)
sudo tee -a /etc/crontab << EOF
0 2 * * * root /usr/local/bin/backup-viralvine.sh
EOF
```

### 3. Connection Pooling (Optional)

```bash
# Install PgBouncer for connection pooling
sudo apt-get install -y pgbouncer

# Configure /etc/pgbouncer/pgbouncer.ini
[databases]
viralvine = host=localhost port=5432 dbname=viralvine

[pgbouncer]
pool_mode = transaction
max_client_conn = 1000
default_pool_size = 25
```

---

## Security Configuration

### 1. Environment Variables (Production)

```bash
# Critical variables to set in production
JWT_SECRET=<generate with: openssl rand -base64 32>
JS_EXPIRY=24h
DB_HOST=<secure RDS endpoint>
DB_PASSWORD=<strong password>
NODE_ENV=production
RUST_LOG=info

# API Keys
FACEBOOK_API_KEY=<from Meta>
GOOGLE_API_KEY=<from Google>

# CORS
ALLOWED_ORIGINS=https://viralvine.com,https://admin.viralvine.com
```

### 2. Firewall Rules

```bash
# UFW (Ubuntu Firewall)
sudo ufw enable
sudo ufw default deny incoming
sudo ufw default allow outgoing

# Allow SSH
sudo ufw allow 22/tcp

# Allow HTTP/HTTPS
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp

# Allow PostgreSQL (local only)
sudo ufw allow from 127.0.0.1 to 127.0.0.1 port 5432
```

### 3. Database Access Control

```sql
-- Create separate DB user for application
CREATE USER viralvine_app WITH PASSWORD 'strong_password_here';

-- Grant least privileges
GRANT CONNECT ON DATABASE viralvine TO viralvine_app;
GRANT USAGE ON SCHEMA public TO viralvine_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO viralvine_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO viralvine_app;

-- Restrict direct table access
REVOKE ALL ON public.users FROM viralvine_app;
GRANT SELECT, UPDATE ON public.users TO viralvine_app;
```

---

## Scaling Strategy

### 1. Horizontal Scaling (Load Balancing)

```bash
# Update Nginx upstream to include multiple backends
upstream backend {
    least_conn;
    server backend1.local:3001 weight=1;
    server backend2.local:3001 weight=1;
    server backend3.local:3001 weight=1;
}
```

### 2. Database Replication (Read Replicas)

```sql
-- On Primary Server
SELECT * FROM pg_create_physical_replication_slot('replica_slot', 'physical', false);
```

### 3. Caching Strategy

```bash
# Install Redis for caching
sudo apt-get install -y redis-server

# Configure for production
sudo nano /etc/redis/redis.conf
# Set: maxmemory 2gb
# Set: maxmemory-policy allkeys-lru
```

---

## Monitoring & Logging

### 1. Application Logging

```bash
# Configure centralized logging with ELK Stack
# Install Elasticsearch, Logstash, Kibana

# Node.js logging setup
npm install winston winston-elasticsearch

# Rust logging
RUST_LOG=info,sqlx=debug cargo run --release
```

### 2. System Metrics

```bash
# Install Prometheus
sudo apt-get install -y prometheus

# Install Grafana
sudo apt-get install -y grafana-server

# Enable services
sudo systemctl enable prometheus grafana-server
sudo systemctl start prometheus grafana-server
```

### 3. Health Checks

```bash
# Add monitoring script
cat > /usr/local/bin/viralvine-health-check.sh << 'BASH'
#!/bin/bash

# Check backend
curl -s http://localhost:3001/health | jq '.status'

# Check Rust API
curl -s http://localhost:8000/health | jq '.status'

# Check database
psql -U postgres -d viralvine -c "SELECT 1" >/dev/null 2>&1 && echo "DB: OK" || echo "DB: FAIL"
BASH

chmod +x /usr/local/bin/viralvine-health-check.sh
```

---

## Troubleshooting

### Common Issues

**Backend won't connect to database:**
```bash
# Check PostgreSQL service
sudo systemctl status postgresql

# Check connection
psql -U postgres -h localhost -d viralvine -c "SELECT 1"

# Review database logs
sudo tail -n 100 /var/log/postgresql/postgresql.log
```

**High memory usage:**
```bash
# Check Node.js processes
node --max-old-space-size=4096 server.js

# Profile with clinic
npm install -g clinic
clinic doctor -- node server.js
```

**JWT token issues:**
```bash
# Verify JWT_SECRET is set
echo $JWT_SECRET

# Test token generation
node -e "const jwt = require('jsonwebtoken'); console.log(jwt.sign({test: true}, process.env.JWT_SECRET))"
```

---

## Disaster Recovery

### 1. Backup Restoration

```bash
# Restore from backup
gunzip -c /backups/viralvine/full_20240318_020000.sql.gz | psql -U postgres -d viralvine
```

### 2. Service Recovery

```bash
# If services fail, restart them
sudo systemctl restart viralvine-backend
sudo systemctl restart viralvine-api
sudo systemctl restart nginx

# Check status
sudo systemctl status viralvine-backend
```

### 3. Data Consistency

```sql
-- Verify database integrity
VACUUM ANALYZE;

-- Check foreign key constraints
SELECT constraint_name 
FROM information_schema.table_constraints 
WHERE constraint_type = 'FOREIGN KEY' AND table_schema = 'public';
```

---

## Performance Tuning

### 1. Database Query Optimization

```sql
-- Create indexes for common queries
CREATE INDEX idx_campaigns_status ON campaigns(status);
CREATE INDEX idx_campaign_dates ON campaigns(start_date, end_date);
CREATE INDEX idx_ad_events_created ON ad_events(created_at);
CREATE INDEX idx_ad_events_placement ON ad_events(placement_id, event);

-- Analyze query plans
EXPLAIN ANALYZE SELECT * FROM campaigns WHERE status = 'active';
```

### 2. Application Performance

```bash
# Connection pooling (Node.js)
npm install pg-pool

# Enable compression (Nginx)
gzip on;
gzip_types text/plain application/json;
gzip_min_length 1000;
```

### 3. Frontend Optimization

```bash
# Build optimized production bundle
cd web-admin
npm run build

# Analyze bundle size
npm run build --analyze
```

---

## Maintenance Schedule

- **Daily**: Automated backups, health checks
- **Weekly**: Log rotation, temporary file cleanup
- **Monthly**: Security patches, dependency updates
- **Quarterly**: Full disaster recovery drill, performance analysis

---

## Support & Documentation

- **API Docs**: See `openapi.yaml`
- **Architecture Docs**: See `OMNIPOTENT_COORDINATION_INFRASTRUCTURE_DEPTH_GUIDE.md`
- **Issue Tracking**: GitHub Issues
- **Monitoring Dashboard**: http://localhost:3000/admin

