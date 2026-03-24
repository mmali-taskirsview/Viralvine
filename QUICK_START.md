# Quick Start - Bangladesh Facebook Post Collection Platform

## 🚀 Get Running in 5 Minutes

### Prerequisites Check
- [ ] PostgreSQL installed (or use Docker)
- [ ] Rust installed (`cargo --version`)
- [ ] Node.js installed (`node --version`)

### 1. Database Setup
```bash
# Option A: With Docker (easiest)
cd secure-stack/infra
docker compose up -d

# Option B: Without Docker
# Run the setup script (Windows)
.\setup_database.ps1

# Or manually:
psql -U postgres -c "CREATE DATABASE viralvine;"
for f in secure-stack/api-rust/migrations/*.sql; do psql -U postgres -d viralvine -f "$f"; done
```

### 2. Start Services
```bash
# Terminal 1: Backend API
cd secure-stack/api-rust
cargo run

# Terminal 2: Web Interface
cd secure-stack/web-next
npm install
npm run dev
```

### 3. Access the Platform
- **Public Website**: http://localhost:3000
- **Submit Reports**: http://localhost:3000/submit
- **Admin Login**: http://localhost:3000/admin/login

### 4. Create Admin Account
```bash
cd secure-stack/api-rust
cargo run --bin bootstrap_admin -- --username admin --email admin@example.com --password "AdminPass123!"
```

### 5. Configure Facebook Integration
1. Get Facebook Access Token from [developers.facebook.com](https://developers.facebook.com)
2. Edit `secure-stack/api-rust/.env`:
   ```
   FACEBOOK_ACCESS_TOKEN=your_token_here
   ```

### 6. Add Facebook Sources
1. Login at http://localhost:3000/admin/login
2. Add Facebook pages as sources with:
   - Page ID (from Facebook URL)
   - Division/District (e.g., Dhaka/Dhaka)
   - Category (problem or positive)

### 7. Test Ingestion
```bash
cd secure-stack/api-rust
# Dry run (no changes)
cargo run --bin ingest_facebook -- --dry-run

# Actual ingestion
cargo run --bin ingest_facebook
```

## 📱 Mobile App (Optional)
```bash
cd secure-stack/mobile-expo
npm install
npm start
# Scan QR code with Expo Go app
```

## 🔧 Troubleshooting

### Database Issues
```bash
# Test connection
psql -U postgres -d viralvine -c "SELECT 1;"

# Reset database
psql -U postgres -c "DROP DATABASE viralvine; CREATE DATABASE viralvine;"
for f in secure-stack/api-rust/migrations/*.sql; do psql -U postgres -d viralvine -f "$f"; done
```

### API Not Starting
```bash
cd secure-stack/api-rust
# Check logs
cargo run 2>&1 | tee api.log
```

### Web Interface Issues
```bash
cd secure-stack/web-next
# Clear cache
rm -rf .next node_modules
npm install
npm run dev
```

## 📊 Platform Features

### Ready to Use:
- ✅ Facebook post collection
- ✅ Geographic categorization (Division/District/Upazila)
- ✅ Content moderation dashboard
- ✅ Public website in Bengali
- ✅ Mobile app support
- ✅ Automated ingestion scheduling

### Needs Configuration:
- 🔧 Facebook API access token
- 🔧 Bangladesh location data
- 🔧 Admin user creation
- 🔧 Facebook page sources

## 🎯 First Test
1. Start backend and frontend
2. Visit http://localhost:3000
3. You should see "বাংলাদেশ রিপোর্ট ফিড" (Bangladesh Report Feed)
4. Login at /admin/login with your admin account
5. Add a test Facebook source
6. Run test ingestion

## 📞 Need Help?
- Check `SETUP_GUIDE.md` for detailed instructions
- Review API logs in `secure-stack/api-rust`
- Check browser console for web errors
- Test database connection with `psql`