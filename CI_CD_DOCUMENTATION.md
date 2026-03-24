# GitHub Actions CI/CD Pipeline Documentation

**Version**: 1.0  
**Last Updated**: March 18, 2026  
**Status**: Production Ready

## Overview

The ViralVine CI/CD pipeline automates testing, building, and deploying to Kubernetes across three environments: **development**, **staging**, and **production**.

## Workflows

### 1. Build & Deploy (`build-and-deploy.yml`)

**Trigger**: `push` to main/staging/develop, `pull_request`

**Jobs**:
1. **test-backend** - Node.js unit tests, coverage, linting
2. **test-api** - Rust integration tests, format checks, clippy
3. **test-frontend** - Next.js build, linting, tests
4. **test-mobile** - React Native syntax validation
5. **security-check** - Trivy vulnerability scanner
6. **build-images** - Docker image build & push to GHCR
7. **deploy-dev** - Deploy to development cluster (develop branch)
8. **deploy-staging** - Deploy to staging cluster (staging branch)
9. **deploy-production** - Deploy to production cluster (main branch, requires approval)

**Environments**:
- `develop` → Development Kubernetes cluster
- `staging` → Staging Kubernetes cluster
- `main` → Production Kubernetes cluster (manual approval required)

**Outputs**:
```yaml
Docker Images:
- ghcr.io/org/viralvine/backend:sha-abc123
- ghcr.io/org/viralvine/api:sha-abc123
- ghcr.io/org/viralvine/frontend:sha-abc123
```

**Notifications**: Slack alerts on success/failure

#### Example Workflow Execution

```
Push to develop
    ↓
[Parallel Tests: Backend, API, Frontend, Mobile]
    ↓
[Security Check]
    ↓
[Build Docker Images]
    ↓
[Deploy to Development Cluster]
    ↓
Slack Notification ✅
```

### 2. Security Scanning (`security-scan.yml`)

**Trigger**: `push`, `pull_request`, scheduled weekly

**Jobs**:
1. **codeql** - GitHub CodeQL SAST analysis (JavaScript, Python)
2. **dependency-check** - OWASP Dependency-Check for vulnerable libraries
3. **sca-scanner** - Software Composition Analysis (NPM audit)
4. **container-scan** - Trivy scan of Docker images
5. **secret-scan** - Gitleaks secret detection

**Security Checks**:
- ✅ Code quality & vulnerabilities
- ✅ Dependency vulnerability scanning
- ✅ Container image vulnerability scanning
- ✅ Hardcoded secret detection
- ✅ License compliance (ready)

**Artifacts**: SARIF reports uploaded to GitHub Security tab

### 3. Performance Testing (`performance-test.yml`)

**Trigger**: `workflow_dispatch`, `schedule` (weekly), PR changes to core code

**Jobs**:
1. **performance-test** - k6 load testing (up to 50 concurrent users)
2. **lighthouse-audit** - Frontend performance audit (5 runs, aggregated)
3. **database-performance** - Query performance analysis

**Load Test Stages**:
```
0-2m:  Ramp up to 10 users
2-7m:  Ramp up to 50 users
7-12m: Sustain 50 concurrent users
12-14m: Ramp down to 0 users
```

**Performance Thresholds**:
- p95 latency: < 200ms
- p99 latency: < 500ms
- Error rate: < 10%
- Max connections: < 100

**Database Benchmarks**:
- Simple SELECT: < 10ms
- Aggregation queries: < 100ms
- Join queries: < 200ms

### 4. Database Migration (`database-migration.yml`)

**Trigger**: Changes to `migrations/` folder, `push` to main/staging/develop, `workflow_dispatch`

**Jobs**:
1. **validate-migrations** - Syntax check, dry-run on test database
2. **migrate-dev** - Apply to development database
3. **migrate-staging** - Pre-backup, apply, post-validation
4. **migrate-production** - Backup, zero-downtime migration, rollback ready

**Migration Strategy**:
```
Validation → Backup → Scale Down (1 replica) → Apply → Scale Up → Verify
```

**Rollback Procedure**:
```bash
kubectl exec -i postgres-0 -n viralvine -- \
  pg_restore -U postgres -d viralvine < backup.dump
```

### 5. Cleanup & Maintenance (`cleanup.yml`)

**Trigger**: Scheduled weekly (Sunday 2 AM UTC), `workflow_dispatch`

**Jobs**:
1. **cleanup-docker-images** - Remove images older than retention period
2. **cleanup-kubernetes** - Delete failed pods, completed jobs
3. **cleanup-artifacts** - Remove old GitHub artifacts (30+ days)
4. **cleanup-logs** - Archive and clean pod logs
5. **database-maintenance** - VACUUM, ANALYZE, reindex
6. **redis-maintenance** - Memory optimization, key cleanup
7. **generate-maintenance-report** - Summary of all maintenance

**Maintenance Tasks**:
- Delete failed pods
- Delete completed jobs (> 3 days)
- Archive audit logs (> 90 days)
- Delete expired refresh tokens
- VACUUM FULL ANALYZE on database
- Reindex tables
- Redis memory optimization
- Log rotation and archival

## Environment Setup

### Secrets Required

Store in GitHub → Settings → Secrets → Actions:

```yaml
# Kubernetes Configurations
KUBE_CONFIG_DEV: <base64 encoded kubeconfig - development>
KUBE_CONTEXT_DEV: <context name - example: gke_project_zone_cluster-dev>
KUBE_CONFIG_STAGING: <base64 encoded kubeconfig - staging>
KUBE_CONTEXT_STAGING: <context name>
KUBE_CONFIG_PROD: <base64 encoded kubeconfig - production>
KUBE_CONTEXT_PROD: <context name>

# Notifications
SLACK_WEBHOOK_URL: <Slack incoming webhook URL>

# Container Registry (uses GITHUB_TOKEN by default)
# If using private registry:
REGISTRY_USERNAME: <username>
REGISTRY_PASSWORD: <password or token>

# Security Scanning (Optional)
GITLEAKS_LICENSE: <license key if using commercial>
LHCI_GITHUB_APP_TOKEN: <Lighthouse CI token>

# Staging Configuration
STAGING_URL: <URL of staging environment>
```

### Create Secrets

**Using GitHub CLI**:
```bash
gh secret set KUBE_CONFIG_DEV --body "$(base64 -w 0 ~/.kube/config)"
gh secret set SLACK_WEBHOOK_URL --body "https://hooks.slack.com/services/..."
```

**Using GitHub Web UI**:
1. Go to Settings → Secrets and variables → Actions
2. Click "New repository secret"
3. Add key-value pairs

## Branch Strategy

```
develop ──→ Development Cluster (auto-deploy)
    ↑
    └─── Pull Request → All tests run
    
staging ──→ Staging Cluster (auto-deploy)
    ↑
    ├─── Pull Request verification
    └─── Code review approval

main ──→ Production Cluster (manual approval + tests)
    ↑
    ├─── Pull Request verification
    ├─── Code review approval
    └─── Manual approval in GitHub Actions
```

## Deployment Workflow

### Development Deployment (Automatic)

```
1. Push to develop branch
2. All tests pass
3. Docker images built
4. Auto-deploy to dev cluster
5. Slack notification sent
```

**Timeline**: 5-10 minutes

### Staging Deployment (Automatic with Smoke Tests)

```
1. Push to staging branch
2. All tests pass
3. Security scan completes
4. Performance baseline established
5. Docker images built
6. Deploy to staging
7. Run smoke tests
8. Slack notification sent
```

**Timeline**: 10-15 minutes

### Production Deployment (Manual Approval Required)

```
1. Push to main branch
2. All tests pass (backend, frontend, API)
3. Security scan completes
4. Workflow waits for manual approval
5. User clicks "Approve" in GitHub Actions
6. Pre-migration database backup created
7. Blue-green deployment:
   - Scale backend down to 1 replica
   - Deploy new images
   - Health checks verify endpoints
   - Scale back to production replicas
8. Post-deployment validation
9. Slack notification sent
```

**Timeline**: 15-25 minutes (including approval time)

### Handling Deployment Failures

**Automatic Rollback** (if health checks fail):
```bash
kubectl rollout undo deployment/backend -n viralvine
kubectl rollout undo deployment/api -n viralvine
kubectl rollout undo deployment/frontend -n viralvine
```

**Manual Database Rollback** (if migration fails):
```bash
kubectl exec -i postgres-0 -n viralvine -- \
  pg_restore -U postgres -d viralvine < backup-timestamp.dump
```

## Usage Examples

### Run Manual Workflow

```bash
# Trigger manual deployment to staging
gh workflow run performance-test.yml \
  -f environment=staging

# Trigger database migration
gh workflow run database-migration.yml \
  -f environment=production
```

### View Workflow Status

```bash
# List recent workflow runs
gh run list --workflow=build-and-deploy.yml

# View specific run
gh run view <run-id>

# Watch run in real-time
gh run watch <run-id>

# View logs
gh run view <run-id> --log
```

### Approve Production Deployment

1. Go to GitHub Actions tab
2. Find "Deploy to Production" workflow
3. Click "Review deployments"
4. Select "production" environment
5. Click "Approve and deploy"

## Monitoring & Troubleshooting

### Check Workflow Logs

**GitHub UI**:
1. Actions tab → Select workflow
2. Click run number
3. Expand failed job
4. View error output

**GitHub CLI**:
```bash
gh run view <run-id> --log > logs.txt
```

### Common Issues

#### ❌ Docker Build Failure
```
Error: unauthorized: authentication required

Solution:
1. Verify GITHUB_TOKEN has 'packages:write' scope
2. Ensure Docker registry login successful
3. Check image name/tag format
```

#### ❌ Kubernetes Deployment Timeout
```
Error: Deployment does not progress

Solution:
1. Check pod status: kubectl get pods -n viralvine
2. View pod logs: kubectl logs -f <pod-name> -n viralvine
3. Describe pod: kubectl describe pod <pod-name> -n viralvine
4. Verify image pull: kubectl get events -n viralvine
```

#### ❌ Test Failures in CI

```
Solution:
1. Run tests locally to reproduce
2. Check test database connectivity
3. Verify environment variables
4. Review test logs in GitHub Actions
5. Debug with git history: git bisect
```

#### ❌ Security Scan Vulnerabilities
```
Solution:
1. Review identified vulnerabilities
2. Update vulnerable dependencies: npm audit fix
3. Document exceptions if needed
4. Re-run security scan
5. Verify no breaking changes in updates
```

## Performance Optimization

### Reduce Build Time

```yaml
# Use layer caching
docker/build-push-action@v4:
  cache-from: type=gha
  cache-to: type=gha,mode=max

# Parallelize tests
- test-backend (4 min)
- test-api (5 min)
- test-frontend (3 min)
# Run in parallel = 5 min instead of 12 min
```

### Reduce Deployment Time

```yaml
# Blue-green deployments
1. Scale down to 1 replica
1. Update image
3. Health check
4. Scale back up

# Result: No downtime, minimal rollback risk
```

## Cost Optimization

**GitHub Actions Free Tier**:
- 2,000 minutes/month for Linux
- 3,000 minutes/month for macOS
- 3,000 minutes/month for Windows

**Cost Estimation**:
- Per-workflow test run: ~8 minutes
- 20 commits/day × 8 min = 160 min/day
- 160 min/day × 20 days = 3,200 minutes/month
- **Recommendation**: Use self-hosted runners for high-volume deployments

## Security Considerations

### Secrets Management
- ✅ Use GitHub Secrets (encrypted at rest)
- ✅ Rotate kubeconfig regularly
- ✅ Use short-lived credentials where possible
- ✅ Audit secret access in logs
- ❌ Never commit secrets to repository

### Access Control
- ✅ Require approval for production deployments
- ✅ Restrict workflow permissions (read/write as needed)
- ✅ Review webhook permissions
- ✅ Audit workflow execution logs
- ❌ Don't use admin credentials in CI/CD

### Scanning
- ✅ Run security scans on all branches
- ✅ Scan container images before push
- ✅ Check dependencies for vulnerabilities
- ✅ Detect hardcoded secrets
- ✅ Validate migrations before applying

## Best Practices

1. **Build Once, Deploy Everywhere**
   - Build Docker image with git SHA tag
   - Promote same image through environments
   - No rebuilds in different environments

2. **Fail Fast**
   - Run fast tests first (linting, syntax)
   - Run expensive tests in parallel
   - Cancel workflow on first failure

3. **Clear Notifications**
   - Slack alerts for failures
   - Include commit hash and branch
   - Link to workflow logs
   - Environment-specific messages

4. **Immutable Deployments**
   - Every deployment gets unique tag (git SHA)
   - Easy rollback to any previous version
   - Audit trail of all deployments

5. **Zero-Downtime Deployments**
   - Health checks on all endpoints
   - Readiness probes before traffic
   - Pod disruption budgets
   - Gradual roll-outs

## Maintenance

### Weekly Tasks
- Review workflow execution logs
- Check security scan results
- Monitor deployment success rate
- Verify backup integrity (sampling)

### Monthly Tasks
- Update base Docker images
- Review and update dependencies
- Audit access permissions
- Performance baseline comparison

### Quarterly Tasks
- Security audit of CI/CD pipeline
- Disaster recovery drill (test restore)
- Performance optimization review
- Capacity planning

## Rollout Checklist

Before publishing to production:
- [ ] All tests passing
- [ ] Security scan clean (no critical issues)
- [ ] Performance benchmarks acceptable
- [ ] Database migrations validated
- [ ] Backup procedures verified
- [ ] Rollback procedures tested
- [ ] Load test passed
- [ ] Code review approved
- [ ] Architecture review approved
- [ ] Feature flag disabled if applicable

## Support & Documentation

- **Workflows**: `.github/workflows/`
- **Kubernetes**: `k8s/README.md`
- **Deployment**: `PRODUCTION_DEPLOYMENT_CHECKLIST.md`
- **Local Development**: `LOCAL_DEVELOPMENT_GUIDE.md`
- **Security**: `SECURITY_HARDENING_GUIDE.md`

---

**Status**: ✅ Production Ready  
**Last Tested**: March 18, 2026  
**Maintained By**: DevOps Team  
