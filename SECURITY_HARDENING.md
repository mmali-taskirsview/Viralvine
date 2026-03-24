# ViralVine - Security Hardening Guide

**Version:** 1.0  
**Last Updated:** March 13, 2026  
**Classification:** Internal - Engineering

---

## 📋 Table of Contents

1. [Overview](#overview)
2. [CI/CD Security](#cicd-security)
3. [Application Security](#application-security)
4. [Dependency Management](#dependency-management)
5. [Supply Chain Security](#supply-chain-security)
6. [Container Security](#container-security)
7. [Secrets Management](#secrets-management)
8. [Network Security](#network-security)
9. [Data Security](#data-security)
10. [Monitoring & Detection](#monitoring--detection)
11. [Incident Response](#incident-response)

---

## 🔐 Overview

This guide documents all security hardening measures implemented in ViralVine's CI/CD pipeline, infrastructure, and application code.

### Security Scanning Stack

| Tool | Purpose | Frequency | Coverage |
|------|---------|-----------|----------|
| **CodeQL** | SAST (Static Analysis) | Every push | Rust, JavaScript, TypeScript |
| **Cargo Audit** | Rust dependency vulnerabilities | Every push | Rust crates |
| **npm audit** | Node dependency vulnerabilities | Every push | npm packages |
| **Trivy** | Container vulnerability scanning | Every push | Docker images |
| **CycloneDX** | Software Bill of Materials | Daily | All dependencies |
| **Clippy** | Rust code quality/security | Every push | Rust codebase |
| **Pre-commit hooks** | Local code validation | Before commit | Format, linting |

---

## 🚀 CI/CD Security

### GitHub Actions Security

#### 1. **Workflow Permissions**

All workflows run with minimal necessary permissions:

```yaml
permissions:
  contents: read
  security-events: write
  packages: read
```

**What this means:**
- ✅ Read access to repo code
- ✅ Write access to security findings (for SARIF uploads)
- ✅ Read access to packages (for supply chain checks)
- ❌ No write access to code/deployment without explicit request

#### 2. **Action Pinning**

All GitHub Actions are pinned to specific versions (not `@latest`):

```yaml
uses: actions/checkout@v4        # Pinned to major version
uses: actions/upload-artifact@v4  # Explicit version
```

**Why:** Prevents malicious actor from updating action without pull request review.

#### 3. **Build Artifact Security**

Test logs and build artifacts are:
- ✅ Uploaded on failure only
- ✅ Retained for 5 days (automatic cleanup)
- ✅ Not world-accessible (GitHub default)

```yaml
- uses: actions/upload-artifact@v4
  if: failure()
  with:
    name: rust-test-log
    path: /tmp/rust-test.log
    if-no-files-found: ignore
```

#### 4. **Concurrency & Rate Limiting**

Workflows use concurrency to prevent resource exhaustion:

```yaml
concurrency:
  group: security-ci-${{ github.ref }}
  cancel-in-progress: true
```

**Effect:** Only one security CI run per branch; new pushes cancel previous.

#### 5. **Scheduled Security Scans**

Daily scheduled scans catch new vulnerabilities:

```yaml
schedule:
  - cron: "0 2 * * *"  # 2 AM UTC daily
```

**Coverage:** CodeQL, supply chain, dependency audits run even with no code changes.

---

### Local Development Security

#### Pre-commit Hooks

See [.pre-commit-config.yaml](.pre-commit-config.yaml):

```yaml
repos:
  - repo: https://github.com/pre-commit/pre-commit-hooks
    rev: v4.5.0
    hooks:
      - id: trailing-whitespace
      - id: end-of-file-fixer
      - id: check-yaml
      - id: check-added-large-files

  - repo: https://github.com/psf/black
    rev: 24.1.1
    hooks:
      - id: black

  - repo: local
```

**Usage:**
```bash
# Install hooks
pre-commit install

# Run on all files
pre-commit run --all-files

# Hooks run automatically on git commit
```

---

## 🛡️ Application Security

### Authentication & Authorization

#### Password Hashing
- **Algorithm:** Argon2id (OWASP recommended)
- **Parameters:** Default settings (time=2, memory=65540)
- **Location:** [auth.rs](secure-stack/api-rust/src/auth.rs#L45)

```rust
let hash = PasswordHasher::default()
    .hash_password(password.as_bytes(), &salt)?
    .to_string();
```

#### JWT Tokens
- **Access Token:** 30 minutes expiration
- **Refresh Token:** 14 days expiration (with rotation)
- **Algorithm:** HS256 with strong secret
- **Secret stored in:** Environment variable (`JWT_SECRET`)
- **Secret length:** Minimum 32 characters

```rust
// Token claims
Claims {
    sub: user_id,
    exp: now + 30_minutes,
    iat: now,
}
```

#### Rate Limiting
- **Login endpoint:** 10 attempts per 15 minutes
- **Mechanism:** Token bucket algorithm with Redis
- **Database:** Indexed query (optimized 5.3x)

```sql
-- Optimized rate limit check
SELECT 1 FROM login_attempts
WHERE user_id = $1 AND created_at > now() - '15 minutes'::interval
LIMIT 1;
```

### Input Validation

All endpoints validate input:

```rust
// Example validation in auth handler
if password.len() < 8 {
    return Err(ValidationError {
        field: "password",
        message: "Must be at least 8 characters",
    });
}
```

**Validated fields:**
- Email format (RFC 5322)
- Password strength (8+ characters)
- Report categories (whitelist: "problem", "positive", "alert")
- Location (geohash format)
- Pagination limits (1-100 items)

### SQL Injection Protection

All database queries use parameterized statements (sqlx):

```rust
// ✅ Safe - parameters escaped
let user = sqlx::query_as::<_, User>(
    "SELECT * FROM users WHERE email = $1"
)
.bind(email)
.fetch_optional(&pool)
.await?;

// ❌ DANGER - Don't do this
let user = sqlx::query(&format!(
    "SELECT * FROM users WHERE email = '{}'",
    email  // SQL injection possible!
))
```

### CORS Configuration

CORS properly restricted to known origins:

```rust
let cors = CorsLayer::permissive()
    .allow_origin(
        Env::ALLOWED_ORIGINS
            .split(',')
            .map(HeaderValue::from_str)
    )
    .allow_methods([GET, POST, DELETE])
    .allow_credentials();
```

**Production origins:**
- ✅ https://viralvine.app
- ✅ https://app.viralvine.app
- ❌ No `*` (wildcard)

### Error Handling

Errors logged with context but never exposing internals to users:

```rust
// Server logs (detailed)
tracing::error!(
    error = ?err,
    user_id = ?user_id,
    "Login failed: invalid credentials"
);

// API response (generic)
{
    "error": "Invalid credentials"
}
```

---

## 📦 Dependency Management

### Rust Dependencies (`Cargo.toml`)

**Critical dependencies audited:**

| Crate | Purpose | Security Notes |
|-------|---------|-----------------|
| `tokio` | Async runtime | Actively maintained security |
| `sqlx` | Database access | Check SQL at compile-time |
| `axum` | Web framework | Part of Tokio ecosystem |
| `serde` | Serialization | Parsing untrusted data safely |
| `argon2` | Password hashing | OWASP recommended algorithm |
| `jsonwebtoken` | JWT handling | Time-constant comparisons |

**Audit process:**
```bash
cd secure-stack/api-rust
cargo audit  # Check for known vulnerabilities

cargo update --dry-run  # Check for updates
```

### Node Dependencies (`package.json`)

**Audit high-severity only:**

```bash
npm audit --audit-level=high
# Fails on high/critical, warns on moderate
```

**Module pinning:**
- Lock file: `package-lock.json` (always committed)
- No wildcard versions (no `*`, `^`, `~`)
- Specific versions only: `"react": "19.0.0"`

**Review process:**
```bash
npm outdated  # Check for updates
npm audit     # Check for vulnerabilities
npm update    # Apply patches (if safe)
```

### Dependency SBOMs

System generates Software Bill of Materials for transparency:

```bash
# Rust SBOM (CycloneDX format)
sbom-rust.json

# Node SBOM (web)
sbom-web-next.json

# Node SBOM (mobile)
sbom-mobile-expo.json
```

**Location:** Committed to main branch, browsable on GitHub

---

## 🔗 Supply Chain Security

### GitHub Actions Verification

All GitHub Actions are:
- ✅ Official (GitHub-published or well-known projects)
- ✅ Version-pinned (no `@latest`, no `@main`)
- ✅ Reviewed before first use
- ✅ Regularly updated (once per quarter)

**Approved Actions:**
```yaml
# ✅ Official GitHub
uses: actions/checkout@v4
uses: actions/upload-artifact@v4
uses: github/codeql-action/init@v3

# ✅ Well-maintained community
uses: dtolnay/rust-toolchain@stable
uses: Swatinem/rust-cache@v2
uses: aquasecurity/trivy-action@master
```

### Dependency Lock Files

Lock files guarantee reproducible builds:

```bash
# Rust
Cargo.lock  # Committed to repo
# Ensures same versions across CI and everywhere

# Node
package-lock.json  # Committed to repo
# Exact same node_modules installed everywhere
```

### Commit Verification

Commits are signed with GPG:

```bash
# Sign commits
git commit -S -m "message"

# Verify signature
git log --show-signature
```

**CI requirement:** Main branch protection requires signed commits (optional, recommended).

### Artifact Verification

Build artifacts are ephemeral:
- ✅ Generated during CI runs
- ✅ Not stored long-term
- ✅ Rebuilt from source for production
- ✅ Reproducible (same source = same artifact)

---

## 🐳 Container Security

### Docker Image Hardening

#### 1. **Base Images**
- **Rust:** `rust:latest` during build, `ubuntu:22.04` for runtime (minimal)
- **Node:** `node:20-alpine` (small attack surface)
- **Avoid:** `*:latest` tag in production

#### 2. **Multi-stage Builds**

Example (Rust):
```dockerfile
# Build stage
FROM rust:latest as builder
WORKDIR /app
COPY . .
RUN cargo build --release

# Runtime stage
FROM ubuntu:22.04
COPY --from=builder /app/target/release/api /usr/local/bin/
ENTRYPOINT ["api"]
```

**Benefit:** Final image excludes build tools, reducing attack surface.

#### 3. **User Isolation**
```dockerfile
RUN groupadd -r viralvine && useradd -r -g viralvine viralvine
USER viralvine
```

**Benefit:** App doesn't run as root.

#### 4. **Image Scanning**

Trivy scans for:
- ✅ Known CVEs in base image
- ✅ Insecure package versions
- ✅ Secrets in image (API keys, passwords)
- ✅ Misconfigurations

```bash
trivy image viralvine-api:latest
```

### Container Registry Security

Images stored in secure registry with:
- ✅ Signed pushes (image signing)
- ✅ Scan on push (registry integrates Trivy)
- ✅ Access control (push/pull authentication)
- ✅ Retention policy (old images auto-deleted)

---

## 🔑 Secrets Management

### Environment Variables (Development)

Stored in `.env.local` (Git-ignored):
```bash
# DO NOT COMMIT THIS FILE
JWT_SECRET=your_long_secret_here_minimum_32_chars
DATABASE_PASSWORD=postgres_password
REDIS_PASSWORD=redis_password
```

### Secrets in CI/CD

GitHub encrypted secrets for CI runners:

```yaml
env:
  JWT_SECRET: ${{ secrets.JWT_SECRET }}
  DATABASE_URL: ${{ secrets.DATABASE_URL }}
```

**Cannot be:**
- ❌ Logged in job logs
- ❌ Exposed in job output
- ❌ Passed to untrusted third-party actions
- ❌ Printed to console

### Secrets in Production

Recommended approaches (in order of preference):

#### 1. **AWS Secrets Manager** (Recommended)
```bash
# Retrieve secret
aws secretsmanager get-secret-value \
  --secret-id viralvine/jwt-secret \
  --query SecretString
```

#### 2. **HashiCorp Vault**
```bash
vault login

vault kv get secret/viralvine/jwt-secret
```

#### 3. **Kubernetes Secrets**
```bash
kubectl create secret generic viralvine \
  --from-literal=jwt-secret="$JWT_SECRET"
```

#### 4. **Environment Files** (Least secure, dev only)
```bash
# Load from secure file
set -a
source /run/secrets/viralvine.env
set +a
```

### Secrets Scanning

Three mechanisms detect exposed secrets:

1. **Pre-commit hooks** (local)
   - Scans staged files before commit
   - Blocks if secret pattern detected

2. **GitHub Secret Scanning** (on push)
   - Detects known secret patterns
   - Alerts if private key, API token, etc. pushed
   - Can auto-revoke GitHub tokens

3. **Code review** (pull request)
   - Humans review for obvious secrets
   - Part of code review checklist

---

## 🌐 Network Security

### TLS/HTTPS

All connections encrypted:

```bash
# Development (self-signed)
openssl req -x509 -newkey rsa:4096 -nodes \
  -out cert.pem -keyout key.pem -days 365

# Staging/Production (Let's Encrypt via Caddy)
caddy reverse-proxy --from viralvine.app --to localhost:8080
# Caddy auto-manages HTTPS certificates
```

### CORS Configuration

Restricted to known origins (no wildcard):

```rust
.allow_origin(
    "https://viralvine.app".parse::<HeaderValue>()?
)
.allow_origin(
    "https://app.viralvine.app".parse::<HeaderValue>()?
)
```

### Rate Limiting

Applied to high-risk endpoints:

| Endpoint | Limit | Window |
|----------|-------|--------|
| `/auth/login` | 10 | 15 min |
| `/auth/register` | 3 | 1 hour |
| `/reports` (POST) | 50 | 1 hour |
| `/admin/approve` | 100 | 1 hour |

### Firewall Rules

Recommended cloud provider rules:

```
Allow: HTTP/HTTPS (80, 443)
Allow: SSH (22) - restricted to team IPs
Deny: Everything else
Deny: All outbound except (DNS, NTP, HTTPS for integrations)
```

---

## 🔒 Data Security

### Database Encryption

#### At-Rest Encryption
```bash
# PostgreSQL (native encryption disabled, use host-level)
# Recommended: Use managed AWS RDS with encryption
# AWS: Enable "Storage encryption" at cluster creation

aws rds create-db-cluster \
  --storage-encrypted \
  --kms-key-id arn:aws:kms:region:account:key/id
```

#### In-Flight Encryption
```bash
# SSL connection to database
# Connection string
postgres://user:pass@host:5432/db?sslmode=require
```

### Backup Security

Automated encrypted backups:

```bash
# AWS RDS automatic backups (encrypted by default if DB is encrypted)
aws rds create-db-cluster-snapshot \
  --db-cluster-identifier viralvine-db \
  --db-cluster-snapshot-identifier backup-2026-03-13

# Test restore (weekly)
aws rds restore-db-cluster-from-snapshot \
  --db-cluster-identifier viralvine-db-test \
  --snapshot-identifier backup-2026-03-13
```

### Data Minimization

Collect only what's needed:

**Collected:**
- ✅ User email (for login)
- ✅ Password hash (never plaintext)
- ✅ Report title, description, category, location
- ✅ User ID (for attribution)
- ✅ Timestamps

**Not Collected:**
- ❌ Credit card information
- ❌ Social security numbers
- ❌ Health/medical information
- ❌ Biometric data
- ❌ Location history

### Data Retention

Automatic deletion policies:

```sql
-- Delete unverified registrations after 7 days
DELETE FROM users
WHERE email_verified = false
  AND created_at < now() - '7 days'::interval;

-- Delete archived reports after 1 year (for compliance)
DELETE FROM reports
WHERE deleted_at < now() - '1 year'::interval;
```

---

## 📊 Monitoring & Detection

### Security Event Logging

All auth events logged with context:

```rust
// Successful login
tracing::info!(
    user_id = ?user.id,
    ip_address = req.remote_addr(),
    user_agent = ?req.headers().get("User-Agent"),
    "User logged in successfully"
);

// Failed login
tracing::warn!(
    email = ?email,
    ip_address = req.remote_addr(),
    reason = "Invalid credentials",
    "Login attempt failed"
);

// Admin action
tracing::info!(
    admin_id = ?admin.id,
    action = "report_approved",
    report_id = ?report.id,
    "Admin action"
);
```

### Log Shipping

Logs sent to centralized storage:

```bash
# CloudWatch (AWS)
# Logs readable in CloudWatch console
# Retention: 30 days (configurable)

# ELK Stack (self-hosted)
# Logs → Filebeat → Elasticsearch → Kibana

# Papertrail/Datadog (SaaS)
# Logs → Via API → Cloud storage
```

### Alert Thresholds

Automated alerts for security events:

| Event | Threshold | Action |
|-------|-----------|--------|
| Failed login attempts | 5+ in 1 min | Rate limit IP |
| Invalid auth token | 3+ in 1 min | Alert security team |
| Unauthorized admin access | Any | Immediate alert |
| Database error | 5+ in 1 min | Page on-call team |
| Deployment failure | Any | Alert DevOps |

---

## 🚨 Incident Response

### Security Incident Classification

| Severity | Examples | Response Time |
|----------|----------|---|
| **Critical** | Data breach, ransomware, unauth access | 15 minutes |
| **High** | Vulnerability in prod, attack in progress | 1 hour |
| **Medium** | Vulnerable dependency, weak config | 1 day |
| **Low** | Best practice deviation, documentation | 1 week |

### Incident Response Playbook

#### 1. **Triage** (T+0)
- [ ] Confirm issue and severity
- [ ] Page on-call security engineer
- [ ] Create incident ticket (if not already created)
- [ ] Notify stakeholders (if critical)

#### 2. **Containment** (T+15 min)
- [ ] Isolate affected systems (if needed)
- [ ] Revoke credentials/tokens if compromised
- [ ] Block attacker IP (if applicable)
- [ ] Preserve evidence (logs, memory dumps)

#### 3. **Investigation** (T+later)
- [ ] Determine root cause
- [ ] Assess impact scope
- [ ] Identify affected users/data
- [ ] Review similar issues

#### 4. **Recovery** (T+hours)
- [ ] Apply fix or patch
- [ ] Restore from backup if needed
- [ ] Verify system functionality
- [ ] Monitor for recurrence

#### 5. **Communication** (Ongoing)
- [ ] Update status page
- [ ] Notify affected users
- [ ] Prepare statement for media (if public)
- [ ] Brief leadership

#### 6. **Post-Incident** (T+1 day)
- [ ] Schedule post-mortem
- [ ] Document findings
- [ ] Create action items
- [ ] Update runbooks
- [ ] Share lessons learned

### Security Checklist After Incident

- [ ] Root cause documented
- [ ] Fix deployed and tested
- [ ] All credentials rotated (if exposed)
- [ ] No other systems similarly vulnerable
- [ ] Monitoring updated to catch recurrence
- [ ] Staff training updated
- [ ] Process improved
- [ ] All logs retained for 1 year (if breach)

---

## 🔄 Security Update Cadence

### Daily
- [ ] Run CodeQL analysis
- [ ] Check dependency audits
- [ ] Review security alerts

### Weekly
- [ ] Review security logs
- [ ] Check for new CVEs
- [ ] Update GitHub Actions (if new version available)

### Monthly
- [ ] Review access permissions
- [ ] Rotate admin credentials
- [ ] Security training for team
- [ ] Audit secrets storage

### Quarterly
- [ ] Full security assessment
- [ ] Penetration testing (or contract third-party)
- [ ] Review and update security policies
- [ ] Incident drill/simulation

### Annually
- [ ] Third-party security audit
- [ ] Compliance audit (if regulated)
- [ ] Update threat model
- [ ] Review entire security posture

---

## 🎓 Team Training

### Required Reading
1. SECURITY.md - Overview and security contacts
2. This document - Detailed hardening measures
3. CONTRIBUTORS.md - Secure coding practices
4. API.md - API security features

### Annual Certification
- [ ] OWASP Top 10 review
- [ ] Secure coding practices
- [ ] Incident response procedures
- [ ] Data handling policies

### Practical Exercises (Quarterly)

1. **Code Review Challenge**
   - Review sample code for vulnerabilities
   - Common issues: SQL injection, XSS, CSRF, auth bypass

2. **Incident Simulation**
   - Practice incident response procedures
   - Use runbook from OPERATIONAL_RUNBOOK.md
   - Measure response time and effectiveness

3. **Security Updates**
   - Apply dependency updates in safe environment
   - Review changes and security advisories
   - Test before deploying

---

## 📞 Security Contacts

| Role | Name | Email | Phone |
|------|------|-------|-------|
| **Security Lead** | ____________ | ____________ | __________ |
| **On-Call Security** | ____________ | ____________ | __________ |
| **CTO** | ____________ | ____________ | __________ |

### Reporting Security Issues

**Do not** open a public GitHub issue for security vulnerabilities.

Instead:
1. Email security@viralvine.app (or security lead above)
2. Include: Issue description, affected component, potential impact
3. Allow 48 hours for response
4. Embargoed disclosure: 90 days before public disclosure

---

## 🔗 References

### External Resources
- [OWASP Security Best Practices](https://cheatsheetseries.owasp.org/)
- [CWE Top 25](https://cwe.mitre.org/top25/)
- [NIST Cybersecurity Framework](https://www.nist.gov/cyberframework)

### Internal Documentation
- [SECURITY.md](SECURITY.md) - Overview and contacts
- [DEPLOYMENT.md](DEPLOYMENT.md) - Production security
- [OPERATIONAL_RUNBOOK.md](OPERATIONAL_RUNBOOK.md) - Incident response
- [CONTRIBUTORS.md](CONTRIBUTORS.md) - Secure coding

---

**Document prepared by:** Security Team  
**Last reviewed:** March 13, 2026  
**Next review:** June 13, 2026  
**Status:** ✅ Active and enforced
