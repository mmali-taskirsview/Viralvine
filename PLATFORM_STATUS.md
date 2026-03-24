# Bangladesh Facebook Post Collection Platform - Setup Complete ✅

**Date:** March 18, 2026  
**Status:** Fully Operational

## 🚀 Platform Overview

This is a full-stack web platform for collecting and moderating Facebook posts about community issues in Bangladesh. The platform includes:

- **Web Frontend** - Next.js React application
- **Mobile App** - React Native (Expo)
- **Backend API** - Node.js Express server
- **Database** - PostgreSQL with 7 tables

## 📊 Status Dashboard

| Component | Status | URL | Port |
|-----------|--------|-----|------|
| Web Frontend (Next.js) | ✅ Running | http://localhost:3000 | 3000 |
| Backend API (Express) | ✅ Running | http://localhost:3002 | 3002 |
| Database (PostgreSQL) | ✅ Running | localhost | 5432 |
| Mobile App (Expo) | ⚙️ Available | - | - |

## 🔐 Authentication

**Admin Account:**
- Username: `admin`
- Email: `admin@example.com`
- Database: Created ✅

## 💾 Database Schema

7 tables created:
1. `users` - User accounts and permissions
2. `refresh_tokens` - JWT token management
3. `reports` - Community reports (6 test records)
4. `moderation_actions` - Mod decisions
5. `audit_logs` - Activity tracking
6. `facebook_sources` - FB page configurations
7. `bulletins` - Published content

## 📍 Available Pages & Endpoints

### Web Pages:
- **Home** (`GET /`) - Reports feed
- **Submit** (`GET /submit`, `POST /submit`) - New report submission
- **Admin Login** (`GET /admin/login`, `POST /admin/login`) - Admin access
- **Admin Dashboard** (`GET /admin`) - Moderation interface

### API Endpoints:
- `GET /api/reports` - Fetch all reports
- `GET /api/reports/{id}` - Get single report
- `POST /api/reports` - Submit new report
- `POST /api/auth/login` - User login
- `GET /health` - Health check

## 🔧 Recent Fixes Applied

✅ Fixed import paths in Next.js pages  
✅ Updated API endpoints (localhost:3002/api)  
✅ Fixed TypeScript compilation errors  
✅ Excluded e2e tests from build  
✅ Rebuilt Next.js production build  
✅ Verified all services communication  

## 📝 Test Data

6 sample reports added to database:
- 3 "problem" reports (Dhaka, Chittagong, Sylhet)
- 2 "positive" reports (community initiatives)
- Status: pending, approved
- All accessible via `/api/reports`

## 🎯 Quick Start Commands

### Start Services (if stopped):
```powershell
# Terminal 1 - Web Frontend
cd D:\product\viralvine\secure-stack\web-next
npm run start

# Terminal 2 - Backend API
cd D:\product\viralvine\simple-backend
$env:PORT=3002; npm start

# Terminal 3 - Mobile (optional)
cd D:\product\viralvine\secure-stack\mobile-expo
npm start
```

### Stop Services:
```powershell
Get-Process -Name "node" -ErrorAction SilentlyContinue | Stop-Process -Force
Get-Service postgresql-x64-16 | Stop-Service
```

### Add More Test Data:
```powershell
c:
cd Program Files\PostgreSQL\16\bin
$env:PGPASSWORD='postgres'
psql -U postgres -d viralvine -c "
  INSERT INTO reports (reporter_id, division, district, title, details, category, status)
  VALUES (1, 'Sylhet', 'Sylhet', 'Test Report', 'Description', 'problem', 'pending');
  SELECT COUNT(*) FROM reports;
"
```

## 📱 Platform Features

### For Users:
- Browse community reports by division/district
- Submit new reports with categories (problem/positive)
- View report status and details
- Filter by location and category

### For Moderators:
- Authenticate with admin credentials
- View pending reports with risk scores
- Publish or reject reports
- Track moderation statistics
- View audit logs

## 🛠️ Technology Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Frontend | Next.js | 16.1.6 |
| Mobile | React Native (Expo) | Latest |
| Backend | Express.js | 4.18.2 |
| Database | PostgreSQL | 16.13 |
| Runtime | Node.js | 24.14.0 |
| Authentication | JWT | 9.0.0 |

## 📦 Project Structure

```
viralvine/
├── secure-stack/
│   ├── api-rust/          # Rust API server (Cargo project)
│   ├── web-next/          # Next.js frontend
│   ├── mobile-expo/       # React Native mobile app
│   └── infra/             # Docker configuration
├── simple-backend/        # Node.js backend (currently running)
├── SETUP_GUIDE.md         # Full setup instructions
├── QUICK_START.md         # Quick reference
└── README.md              # Project overview
```

## 🌐 Access Points

- **Web Platform:** http://localhost:3000
- **Admin Panel:** http://localhost:3000/admin
- **Submit Report:** http://localhost:3000/submit
- **API Base:** http://localhost:3002/api
- **Health Check:** http://localhost:3002/health

## 📚 Documentation

- Setup Guide: [SETUP_GUIDE.md](../SETUP_GUIDE.md)
- Quick Start: [QUICK_START.md](../QUICK_START.md)
- API Docs: Available via Backend README
- Database Schema: View migrations in `api-rust/migrations/`

## ⚙️ Configuration Files

- **Frontend Env:** `.env.local` in `secure-stack/web-next/`
- **Backend Env:** `.env` in `simple-backend/`
- **Database:** PostgreSQL connection in backend `.env`

## 🔑 Important Notes

1. **Database Password:** `postgres` (set during PostgreSQL installation)
2. **JWT Secret:** Change in production (`JWT_SECRET` in backend .env)
3. **API URL:** Frontend configured to use `http://localhost:3002/api`
4. **CORS:** Enabled on backend for localhost development

## 🚀 Next Steps

1. ✅ Access platform at http://localhost:3000
2. ⚪ Create additional admin users
3. ⚪ Configure Facebook API integration
4. ⚪ Set up email notifications
5. ⚪ Deploy to staging environment

## 📞 Support

For issues with:
- **Build errors:** Check `tsconfig.json` and file imports
- **API errors:** Verify backend is running on port 3002
- **Database errors:** Check PostgreSQL is running and `.env` has correct credentials
- **Frontend errors:** Check browser console and Next.js terminal output

## 📋 Troubleshooting

**Frontend not loading?**
```powershell
# Rebuild the frontend
cd secure-stack/web-next
npm run build
npm run start
```

**API not responding?**
```powershell
# Verify backend is running on correct port
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object {$_.LocalPort -in 3002, 3000}
```

**Database connection failed?**
```powershell
# Test PostgreSQL
$env:Path += ";C:\Program Files\PostgreSQL\16\bin"
$env:PGPASSWORD='postgres'
psql -U postgres -l
```

---

**Platform Setup Completed:** March 18, 2026  
**Maintainer:** GitHub Copilot
