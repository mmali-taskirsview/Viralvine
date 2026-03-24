# Security Policy

## 🔒 Quick Links

| Need | Link |
|------|------|
| **Report a Vulnerability** | [Report](#-reporting-security-vulnerabilities) below |
| **Security Details** | [SECURITY_HARDENING.md](SECURITY_HARDENING.md) |
| **Development Guide** | [CONTRIBUTORS.md](CONTRIBUTORS.md) |
| **Production Deployment** | [DEPLOYMENT.md](DEPLOYMENT.md) |

---

## 🔐 Reporting Security Vulnerabilities

**Do not** open a public GitHub issue for security vulnerabilities.

### How to Report

1. **Email:** security@viralvine.app
2. **Include:**
   - Component affected (e.g., API, Auth, Database)
   - Description of vulnerability
   - Steps to reproduce
   - Potential impact
   - Suggested fix (optional)

### Response Timeline

- **Acknowledgment:** Within 24 hours
- **Initial Response:** Within 48 hours  
- **Fix/Timeline:** Depends on severity (see below)
- **Disclosure:** 90 days after fix (responsible disclosure)

---

## 🛡️ Supported Scope

Security controls in this repository apply to the Rust, Next.js, and Expo stack under `secure-stack/`.

### In Scope (Report to Us)

✅ ViralVine API (Rust backend)
✅ ViralVine Web (Next.js frontend)
✅ ViralVine Mobile (Expo/React Native)
✅ ViralVine Database (PostgreSQL)
✅ ViralVine Infrastructure (Docker, deployment)

### Out of Scope

❌ Third-party services we integrate with
❌ Vulnerabilities in dependencies (report to upstream)
❌ Attacks requiring physical access
❌ Attacks requiring user interaction (phishing)

---

## 📋 Vulnerability Severity

| Level | CVSS | Examples | Fix Timeline |
|-------|------|----------|--------------|
| **Critical** | 9.0-10.0 | Unauthenticated RCE, data breach | 24 hours |
| **High** | 7.0-8.9 | Auth bypass, SQLi, XSS | 3 days |
| **Medium** | 4.0-6.9 | Info disclosure, weak crypto | 1 week |
| **Low** | 0.1-3.9 | Informational, best practice | 30 days |

---

## 🔐 Baseline Security Requirements

### Application Layer
- ✅ HTTPS-only production exposure behind reverse proxy
- ✅ No default admin credentials or seeded production accounts
- ✅ Secrets provided through environment or secret manager (never hardcoded)
- ✅ Restricted CORS origins in production (no wildcard `*`)
- ✅ Argon2id password hashing (OWASP recommended)
- ✅ Short-lived access tokens (30 minutes expiration)
- ✅ Refresh token rotation on each refresh (14 days)
- ✅ Login-failure rate limiting (10 attempts per 15 minutes)
- ✅ Parameterized SQL queries (no string concatenation)
- ✅ Input validation on all endpoints (whitelist-based)

### Infrastructure Layer
- ✅ TLS 1.2+ for all communications
- ✅ Database encryption at rest (RDS encryption)
- ✅ Regular encrypted automated backups
- ✅ Firewalls restricting access (allow 80/443 only)
- ✅ No hardcoded secrets in Docker images
- ✅ Health monitoring with alerting

### CI/CD Layer
- ✅ Required checks on all pull requests
- ✅ Signed commits recommended
- ✅ No direct pushes to main branch
- ✅ Dependency audits for each push
- ✅ CodeQL analysis enabled
- ✅ Container image scanning (Trivy)
- ✅ Secret scanning via pre-commit hooks

---

## ✅ Required Checks for Protected Branches

**All these must pass before merging to main:**

### Workflows
- ✅ `Security CI / Maintenance Lifecycle Logic`
- ✅ `Security CI / Rust API Checks`
- ✅ `Security CI / Next.js Checks`
- ✅ `Security CI / CodeQL Analysis`
- ✅ `Security CI / Supply Chain Security`
- ✅ `Security CI / Container Security`
- ✅ `Mobile Expo Checks`

### Code Review
- ✅ Signed commits (recommended)
- ✅ At least 2 approvals from code owners
- ✅ No direct pushes to main
- ✅ All conversations resolved

### Security Review
- ✅ No secrets exposed
- ✅ No malicious dependencies added
- ✅ No security regressions introduced

**Branch Protection Settings:**
```
- Require status checks to pass before merging: YES
- Require branches to be up to date: YES  
- Require signed commits: RECOMMENDED
- Require code reviews: 2 APPROVALS
- Dismiss stale reviews: YES
- Restrict who can push: YES (maintainers only)
```

---

## 📊 Operational Checklist

### Daily
- [ ] Run CodeQL analysis
- [ ] Check dependency audits
- [ ] Review security alerts

### Weekly
- [ ] Review security logs
- [ ] Check for new CVEs
- [ ] Rotate admin credentials (if accessed)
- [ ] Review code changes for security

### Monthly
- [ ] Rotate JWT secrets and database passwords
- [ ] Monitor auth failure rates
- [ ] Review audit log anomalies
- [ ] Update security runbook

### Quarterly
- [ ] Full security assessment
- [ ] Penetration testing
- [ ] Review and update security policies
- [ ] Security incident drill

---

## 🎓 Security Practices

### For Developers

Before committing:
```bash
# Setup security hooks
pre-commit install

# Run checks
cargo clippy --all-features
cargo audit
npm audit --audit-level=high
pre-commit run --all-files
```

Avoid in pull requests:
- ❌ Hardcoded secrets, API keys, passwords
- ❌ SQL concatenation (use parameterized queries)
- ❌ Wildcard CORS origins
- ❌ Overly permissive permissions
- ❌ Logging sensitive data

### Code Security Standards

**Authentication:**
- Use provided auth module
- Never store plaintext passwords
- Use JWT for API auth (30 min expiry)

**Database:**
- Use sqlx parameterized queries
- Never concatenate SQL strings
- Hash passwords (Argon2id)
- Encrypt sensitive fields at rest

**Frontend:**
- Escape user input for display (prevent XSS)
- Use npm/yarn lock files
- Validate on client and server
- Never store secrets in localStorage

**API:**
- Validate all inputs (whitelist)
- Rate limit high-risk endpoints
- Log auth events with context
- Use HTTPS only

---

## 🏆 Responsible Disclosure

### Do's ✅
- Report privately first
- Give us 90 days to fix before public disclosure
- Use minimal exploitation to prove impact
- Keep POC code private

### Don'ts ❌
- Exploit further than POC
- Access or exfiltrate user data
- Disrupt service availability
- Publicly disclose before fix available
- Demand payment

### Recognition
We don't offer bounties but do provide:
- ✅ Public recognition (if desired)
- ✅ Swag/merchandise
- ✅ Credit in security advisory
- ✅ HackerOne/Bugcrowd profile credit

---

## 📞 Security Contacts

| Role | Email | Availability |
|------|-------|--------------|
| **Security Team** | security@viralvine.app | 24/7 |
| **On-Call** | on-call@viralvine.app | 24/7 |
| **CTO** | cto@viralvine.app | Business hours + emergency |

**Response SLA:**
- Critical: 15 minutes
- High: 1 hour
- Medium: 1 day
- Low: 1 week

---

## 🔗 Resources

### Internal Documentation
- [SECURITY_HARDENING.md](SECURITY_HARDENING.md) - Comprehensive hardening guide
- [CONTRIBUTORS.md](CONTRIBUTORS.md) - Developer guide with secure coding practices
- [DEPLOYMENT.md](DEPLOYMENT.md) - Production security procedures
- [OPERATIONAL_RUNBOOK.md](OPERATIONAL_RUNBOOK.md) - Incident response

### External Resources
- [OWASP Security Best Practices](https://cheatsheetseries.owasp.org/)
- [CWE Top 25](https://cwe.mitre.org/top25/)
- [NIST Cybersecurity Framework](https://www.nist.gov/cyberframework)
- [Responsible Disclosure Policy](https://www.eff.org/deeplinks/2021/01/setting-standard-disclosure-practices)

---

**Last Updated:** March 13, 2026  
**Review Schedule:** Quarterly  
**Status:** ✅ Active and enforced

Thank you for helping keep ViralVine secure.
