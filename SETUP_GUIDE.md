# Bangladesh Facebook Post Collection Platform - Setup Guide

## Overview
This platform collects Facebook posts from across Bangladesh, categorizes them by division/district, and publishes them in a central platform for social issues and positive stories.

## Prerequisites

### Option 1: With Docker (Recommended)
1. Install Docker Desktop from [docker.com](https://www.docker.com/products/docker-desktop)
2. Install Docker Compose (included with Docker Desktop)

### Option 2: Without Docker
1. PostgreSQL 16+ (database)
2. Redis 7+ (optional, for caching)
3. Rust 1.70+ (backend)
4. Node.js 18+ (frontend)
5. npm or yarn (package manager)

## Quick Start (With Docker)

### 1. Start Database Services
```bash
# Navigate to project root
cd secure-stack/infra

# Start PostgreSQL and Redis
docker compose up -d

# Check services are running
docker compose ps
```

### 2. Run Database Migrations
```bash
# From project root
for f in secure-stack/api-rust/migrations/*.sql; do 
  psql -h localhost -U postgres -d viralvine -f "$f"
done
```

### 3. Configure Environment
```bash
# API Backend (already configured)
# Edit secure-stack/api-rust/.env if needed

# Web Frontend
cp secure-stack/web-next/.env.local.example secure-stack/web-next/.env.local
# Edit secure-stack/web-next/.env.local if needed
```

### 4. Start Services
```bash
# Terminal 1: Backend API
cd secure-stack/api-rust
cargo run

# Terminal 2: Web Frontend
cd secure-stack/web-next
npm install
npm run dev

# Terminal 3: Mobile App (optional)
cd secure-stack/mobile-expo
npm install
npm start
```

## Quick Start (Without Docker)

### 1. Install PostgreSQL
```bash
# Windows: Download from postgresql.org
# Or use WSL with Ubuntu:
sudo apt update
sudo apt install postgresql postgresql-contrib

# Start PostgreSQL service
sudo service postgresql start

# Create database and user
sudo -u postgres psql -c "CREATE DATABASE viralvine;"
sudo -u postgres psql -c "CREATE USER viralvine_user WITH PASSWORD 'secure_password';"
sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE viralvine TO viralvine_user;"
```

### 2. Run Migrations
```bash
# Update DATABASE_URL in secure-stack/api-rust/.env
# Then run migrations:
for f in secure-stack/api-rust/migrations/*.sql; do 
  psql -h localhost -U postgres -d viralvine -f "$f"
done
```

### 3. Install Dependencies
```bash
# Backend
cd secure-stack/api-rust
cargo build

# Frontend
cd secure-stack/web-next
npm install

# Mobile (optional)
cd secure-stack/mobile-expo
npm install
```

## Facebook API Configuration

### 1. Create Facebook App
1. Go to [developers.facebook.com](https://developers.facebook.com)
2. Create a new app
3. Add "Facebook Login" product
4. Add "Pages" product

### 2. Get Access Token
1. Go to Graph API Explorer
2. Select your app
3. Get token with permissions:
   - `pages_read_engagement`
   - `pages_read_user_content`
   - `pages_show_list`

### 3. Update Environment
Edit `secure-stack/api-rust/.env`:
```env
FACEBOOK_ACCESS_TOKEN=your_token_here
```

## Initial Setup

### 1. Create Admin User
```bash
cd secure-stack/api-rust
cargo run --bin bootstrap_admin -- --username admin --email admin@example.com --password "StrongPassword123!"
```

### 2. Add Facebook Sources
Use the admin dashboard at `http://localhost:3000/admin/login` to add Facebook pages as sources.

Example sources for Bangladesh:
- Page ID: `123456789` (replace with actual page ID)
- Page Name: "Dhaka Community Issues"
- Division: "Dhaka"
- District: "Dhaka"
- Category: "problem" (or "positive")

### 3. Test Ingestion
```bash
# Dry run (no database changes)
cd secure-stack/api-rust
cargo run --bin ingest_facebook -- --dry-run

# Actual ingestion
cargo run --bin ingest_facebook
```

## Access Points

### Web Interface
- Public site: `http://localhost:3000`
- Submit reports: `http://localhost:3000/submit`
- Admin dashboard: `http://localhost:3000/admin/login`

### API Endpoints
- Health check: `http://localhost:8080/health`
- Public reports: `http://localhost:8080/reports`
- Public bulletins: `http://localhost:8080/bulletins`
- Authentication: `http://localhost:8080/auth/*`

### Mobile App
- Expo development server: `http://localhost:19006`
- Scan QR code with Expo Go app

## In-App Advertising (Expo EAS + Mediation)

### 1. Configure Mobile Ads Environment
```bash
cd secure-stack/mobile-expo
cp .env.example .env
```
Update the AdMob app/unit IDs in `.env` for production builds. See **MEDIATION_ADAPTERS_SETUP.md** for configuring Meta, AppLovin, and Unity networks.

### 2. Build a Custom Dev Client
```bash
cd secure-stack/mobile-expo
npm install
npx expo prebuild
npm run eas:dev:android
# or: npm run eas:dev:ios
```

### 3. Configure Backend Webhooks
Update `simple-backend/.env` with webhook URLs for Meta, AppLovin, and Unity revenue reporting:

```bash
cd simple-backend
cp .env.example .env
```

Then start the backend server:
```bash
npm install
npm start
# Backend runs on http://localhost:3001
# Webhooks available at:
#   - POST /api/ads/meta-postback
#   - POST /api/ads/applovin-webhook
#   - POST /api/ads/unity-postback
```

### 3.5 Test Ads Infrastructure Locally

**See [LOCAL_TESTING_GUIDE.md](LOCAL_TESTING_GUIDE.md) for complete end-to-end testing instructions.**

Quick start:
```bash
cd simple-backend

# Seed database with test data (14 days of events)
npm run test:seed

# Run comprehensive test suite
npm run test

# Expected output shows all ad endpoints working:
# ✅ Backend is alive
# ✅ Found 8 placements
# ✅ 1000 events sent
# ✅ Network stats and trends computed
# ✅ Attribution matrix populated
```

Then open admin dashboard at http://localhost:3000/admin to verify:
- Ads Performance section visible
- Network comparison table populated
- Network trends sparklines rendering
- Attribution matrix showing placement × network revenue

### 4. Mediation Network Setup

**See [MEDIATION_ADAPTERS_SETUP.md](MEDIATION_ADAPTERS_SETUP.md) for complete instructions including:**
- Meta Audience Network configuration (Section 1)
- AppLovin MAX setup (Section 2)
- Unity Ads integration (Section 3)
- Open bidding configuration (Section 4)
- Production deployment checklist (Section 5)

**Quick Reference:**
1. In AdMob Console: Enable mediation and add Meta, AppLovin, Unity networks
2. Map placement IDs: banner_home, native_feed, interstitial_break, rewarded_bonus, app_open
3. Get credentials from each network's dashboard
4. Configure server-to-server postbacks to your backend webhooks
5. Test with sandbox/test unit IDs first

### 5. Production Builds
```bash
# Build production APK/IPA
npm run eas:build:android
npm run eas:build:ios

# Submit to stores
eas submit -p android
eas submit -p ios

# Monitor ad trends in admin dashboard
# Navigate to http://localhost:3000/admin
# View "Ads Performance" section with eCPM trends by placement and network
```

## Bangladesh-Specific Configuration

### Divisions and Districts
The system supports Bangladesh's 8 divisions and 64 districts. You can add these through the admin interface or directly in the database.

### Content Categories
1. **Problem** - Issues, complaints, injustice
2. **Positive** - Success stories, community development

### Risk Scoring
The system automatically scores content risk based on keywords:
- High risk: murder, rape, threats (score 25+)
- Medium risk: corruption, harassment (score 10+)
- Low risk: general issues (score 0-9)

## Production Deployment

### 1. Update Environment
```env
APP_ENV=production
JWT_SECRET=generate_secure_random_string_here
FACEBOOK_ACCESS_TOKEN=production_token_here
```

### 2. Security
- Use HTTPS with SSL certificates
- Set up firewall rules
- Configure rate limiting
- Regular backups

### 3. Monitoring
- Set up logging
- Monitor ingestion jobs
- Track moderation queue

## Troubleshooting

### Database Connection Issues
```bash
# Test PostgreSQL connection
psql -h localhost -U postgres -d viralvine -c "SELECT 1;"
```

### API Not Starting
```bash
# Check logs
cd secure-stack/api-rust
cargo run 2>&1 | tee api.log
```

### Web Frontend Issues
```bash
# Clear Next.js cache
cd secure-stack/web-next
rm -rf .next
npm run dev
```

## Support
For issues, check:
1. API logs in `secure-stack/api-rust`
2. Database logs
3. Browser console for web issues
4. Expo logs for mobile issues