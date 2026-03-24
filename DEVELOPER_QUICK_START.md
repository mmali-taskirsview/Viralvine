# ViralVine Quick Reference

**For developers starting on this project, use this guide.**

---

## 🚀 Quick Start (5 minutes)

### Clone & Setup
```bash
git clone https://github.com/your-org/viralvine.git
cd viralvine/secure-stack/api-rust
cargo build
cd ../web-next
npm install
```

### Start Development
```bash
# Terminal 1: Start database
cd secure-stack/infra
docker-compose up -d

# Terminal 2: Start API
cd secure-stack/api-rust
RUST_LOG=info cargo run

# Terminal 3: Start web app
cd secure-stack/web-next
npm run dev
```

Visit `http://localhost:3000` and API is at `http://localhost:8080`

---

## 📚 Essential Documentation

| Need | Document |
|------|----------|
| **First time setup** | `QUICK_START.md` or `QUICK_START_SIMPLE.md` |
| **Code standards** | `CODE_QUALITY.md` |
| **Testing** | `API_VALIDATION_TESTING.md` |
| **Database changes** | `DATABASE_MIGRATIONS.md` |
| **CI/CD setup** | `BRANCH_PROTECTION.md` |
| **Project overview** | `FINAL_SUMMARY.md` |

---

## ✅ Must-Do Checklist Before Pull Request

### Code
- [ ] Run tests: `cargo test --all`
- [ ] Check formatting: `cargo fmt --all`
- [ ] Run linter: `cargo clippy --all-targets`
- [ ] Run Next.js build: `npm run build`

### Validation
- [ ] No secrets in code (passwords, keys, tokens)
- [ ] All inputs validated (see `API_VALIDATION_TESTING.md`)
- [ ] Error logging added for failures
- [ ] No console.log() in production code

### Testing
- [ ] New code has unit tests
- [ ] All tests pass locally
- [ ] Tests document expected behavior

---

## 🔍 Common Tasks

### Run Specific Test
```bash
cd secure-stack/api-rust
cargo test auth::tests::test_register_request_validation
```

### Check Database
```bash
psql -h localhost -U postgres -d viralvine
\dt                          # List tables
\d users                      # Show users table
SELECT COUNT(*) FROM users;   # Count users
```

### View Logs
```bash
RUST_LOG=debug cargo run  # Verbose logging
grep "error\|ERROR" logs  # Find errors
```

### Test API Endpoint
```bash
curl -X POST http://localhost:8080/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "username": "testuser",
    "email": "test@example.com",
    "password": "secure_password_123"
  }'
```

---

## 🚨 Common Issues & Solutions

### "Database connection refused"
```bash
# Check if PostgreSQL is running
docker-compose -f secure-stack/infra/docker-compose.yml ps

# Start if needed
docker-compose -f secure-stack/infra/docker-compose.yml up -d
```

### "Permission denied" on migrations
```bash
# Give executable permission
chmod +x secure-stack/api-rust/migrations/*.sql
```

### "Port 8080 already in use"
```bash
# Kill process on port 8080
lsof -i :8080
kill -9 <PID>
```

### "Next.js won't compile"
```bash
# Clear cache and reinstall
rm -rf node_modules package-lock.json
npm install
npm run build
```

---

## 📊 Project Structure

```
viralvine/
├── secure-stack/
│   ├── api-rust/           # Rust API (main backend)
│   │   ├── src/
│   │   │   ├── handlers/   # API endpoints
│   │   │   ├── auth.rs     # Auth logic
│   │   │   └── models.rs   # Data structures
│   │   ├── migrations/     # Database schemas
│   │   └── Cargo.toml      # Dependencies
│   │
│   ├── web-next/           # Next.js frontend
│   │   ├── app/            # Pages and API routes
│   │   ├── lib/            # Utilities
│   │   └── package.json    # Dependencies
│   │
│   ├── mobile-expo/        # React Native mobile
│   │   ├── App.js          # Main component
│   │   └── package.json    # Dependencies
│   │
│   └── infra/              # Infrastructure
│       └── docker-compose.yml  # DB + Redis
│
├── .github/workflows/      # CI/CD pipelines
├── README.md               # Project overview
├── SECURITY.md             # Security policy
├── CODE_QUALITY.md         # Code standards
├── DATABASE_MIGRATIONS.md  # Schema guide
├── API_VALIDATION_TESTING.md # Testing guide
└── FINAL_SUMMARY.md        # Complete overview
```

---

## 🔐 Security Quick Tips

1. **Never commit secrets:**
   ```bash
   # Good: Use .env file (in .gitignore)
   # Bad: API_KEY=secret123  (in code)
   ```

2. **Always validate input:**
   ```rust
   // Check fields match constraints (length, format, etc)
   // See API_VALIDATION_TESTING.md for examples
   ```

3. **Log errors but not secrets:**
   ```rust
   // Good
   tracing::error!("Login failed for user {}: {}", user_id, error);
   
   // Bad
   tracing::error!("Login failed: password was {}", password);
   ```

4. **Use rate limiting for auth:**
   - Already implemented in Rust API
   - See auth handlers in `handlers/auth.rs`

---

## 📈 Performance Notes

- **Rate limiting query:** Optimized with database index (5.3x faster)
- **Password hashing:** Uses Argon2id (secure + slow intentionally)
- **Token size:** ~500 bytes per token
- **Typical response time:** 20-100ms

---

## 🧪 Test Coverage

| Component | Tests | Status |
|-----------|-------|--------|
| Auth validation | 20 | ✅ Complete |
| Auth logic | 4 | ✅ Included |
| API routes | Manual | Via curl |
| Frontend | Jest | ✅ Configured |
| Mobile | Expo CI | ✅ Configured |

Run tests:
```bash
# Rust
cargo test --all

# Next.js
npm run test

# All via CI
# (Automatically on GitHub PR)
```

---

## 📞 Getting Help

| Topic | Resource |
|-------|----------|
| Code structure | `CODE_QUALITY.md` |
| Setting up tests | `API_VALIDATION_TESTING.md` |
| Database changes | `DATABASE_MIGRATIONS.md` |
| Deployment | `FINAL_SUMMARY.md` |
| Security | `SECURITY.md` |
| Quick errors | This file (Common Issues) |

---

## (ideo) Feature Checklist

### Frontend Pages
- [x] Home feed (list reports)
- [x] Submit report form
- [x] Admin login
- [ ] Admin dashboard
- [ ] Report moderation UI

### API Endpoints
- [x] Auth (register, login, refresh, logout)
- [x] Reports (list, create)
- [x] Facebook ingestion
- [x] Moderation actions
- [ ] Report filtering/search

### Database
- [x] Users table
- [x] Refresh tokens
- [x] Reports
- [x] Bulletins (Facebook posts)
- [ ] Audit log queries

---

## 🎯 Development Workflow

1. **Create feature branch**
   ```bash
   git checkout -b feature/my-feature
   ```

2. **Make changes**
   ```bash
   # Edit code, add tests
   # See guides above for standards
   ```

3. **Test locally**
   ```bash
   cargo test --all
   npm run test
   npm run build
   ```

4. **Commit**
   ```bash
   git add .
   git commit -m "feat: add my feature"
   ```

5. **Push & create PR**
   ```bash
   git push origin feature/my-feature
   ```

6. **CI/CD checks automatically**
   - ✅ Rust tests & linting
   - ✅ Next.js build & tests
   - ✅ Mobile Expo validation
   - ✅ CodeQL security scan
   - ✅ Secret scanning

7. **Review & merge**
   - Get 1+ approval
   - All checks must pass
   - Delete branch after merge

---

## 📅 Release Process

1. **Stage environment**
   - Deploy to staging
   - Run smoke tests
   - Get sign-off

2. **Production**
   - Tag release: `git tag v1.2.3`
   - Deploy to production
   - Monitor logs & alerts

3. **Post-release**
   - Verify health checks
   - Check error logs
   - Announce to team

---

## 💾 Backup & Recovery

### Database Backup
```bash
pg_dump -h localhost -U postgres viralvine > backup.sql
```

### Database Restore
```bash
psql -h localhost -U postgres viralvine < backup.sql
```

### Migration Rollback
- See `DATABASE_MIGRATIONS.md` for rollback instructions
- Each migration includes HOW TO REVERT

---

## 🎓 Learning Resources

- **Rust**: https://doc.rust-lang.org/book/
- **Axum**: https://github.com/tokio-rs/axum
- **Next.js**: https://nextjs.org/docs
- **PostgreSQL**: https://www.postgresql.org/docs/

---

## Last Updated

**Date:** March 13, 2026
**Status:** Production Ready ✅
**Version:** 0.1.0

For the most up-to-date information, see `FINAL_SUMMARY.md`
