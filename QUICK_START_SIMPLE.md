# Quick Start - Bangladesh Facebook Post Collection Platform

## 🚀 Get Running in 10 Minutes

### Prerequisites
1. **Node.js 18+** (for backend and frontend)
2. **PostgreSQL** (database)
3. **Git** (optional)

### Step 1: Set Up Database
```bash
# Option A: Using Docker (easiest)
docker run -d --name viralvine-db -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16

# Option B: Using installed PostgreSQL
# 1. Start PostgreSQL service
# 2. Open psql or PGAdmin
# 3. Run the SQL file:
psql -U postgres -f setup_database_simple.sql
```

### Step 2: Start Simple Backend
```bash
cd simple-backend
npm install
npm start
# Server runs on http://localhost:3001
```

### Step 3: Start Web Frontend
```bash
cd secure-stack/web-next
# Copy the simple environment file
cp .env.local.simple .env.local
npm install
npm run dev
# Website runs on http://localhost:3000
```

### Step 4: Access the Platform
- **Website**: http://localhost:3000
- **Submit Reports**: http://localhost:3000/submit  
- **API Health**: http://localhost:3001/health
- **API Reports**: http://localhost:3001/api/reports

## 📱 Features Working Now

### ✅ Public Website
- View approved reports from Bangladesh
- Filter by division/district
- See problem vs positive stories
- Bengali interface

### ✅ Report Submission
- Submit new reports
- Categorize as problem/positive
- Select division/district
- Automatic moderation queue

### ✅ Database
- PostgreSQL with sample data
- Reports and bulletins tables
- Geographic categorization

### ✅ API Endpoints
- `GET /health` - Service health
- `GET /api/reports` - Public reports
- `GET /api/bulletins` - Published bulletins  
- `POST /api/reports` - Submit new report
- `GET /api/stats` - Platform statistics
- `GET /api/locations` - Bangladesh divisions/districts

## 🗺️ Bangladesh Data Included
The platform includes all 8 divisions of Bangladesh:
1. ঢাকা (Dhaka)
2. চট্টগ্রাম (Chattogram)
3. রাজশাহী (Rajshahi)
4. খুলনা (Khulna)
5. বরিশাল (Barisal)
6. সিলেট (Sylhet)
7. রংপুর (Rangpur)
8. ময়মনসিংহ (Mymensingh)

## 🔧 Next Steps to Enhance

### Add Facebook Integration
1. Create Facebook App at developers.facebook.com
2. Get access token with `pages_read_engagement` permission
3. Add Facebook page IDs to collect posts from

### Add Admin Dashboard
1. Create admin login system
2. Build moderation interface
3. Add bulk operations

### Add Mobile App
1. Use the existing Expo app
2. Connect to simple backend API
3. Add push notifications

## 🐛 Troubleshooting

### Database Connection Issues
```bash
# Test PostgreSQL connection
psql -U postgres -d viralvine -c "SELECT 1;"

# Reset database
psql -U postgres -c "DROP DATABASE viralvine; CREATE DATABASE viralvine;"
psql -U postgres -d viralvine -f setup_database_simple.sql
```

### Backend Not Starting
```bash
cd simple-backend
# Check logs
npm start

# Install missing dependencies
npm install
```

### Frontend Not Loading
```bash
cd secure-stack/web-next
# Clear cache
rm -rf .next node_modules
npm install
npm run dev
```

## 📞 Support
- Check browser console for errors
- Check backend logs in `simple-backend`
- Test API endpoints with curl or Postman
- Database issues: check PostgreSQL logs

## 🎯 Mission
This platform gives voice to ordinary people in Bangladesh by collecting and publishing Facebook posts about local issues that mainstream media won't cover, categorized by division and district.