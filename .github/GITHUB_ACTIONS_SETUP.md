# GitHub Actions Configuration Guide

This guide helps you set up all necessary secrets and variables for the CI/CD pipeline.

## 1. Repository Secrets Setup

### Method A: Using GitHub CLI

```bash
# First, ensure you're authenticated
gh auth login

# Then set each secret:
gh secret set SLACK_WEBHOOK_URL --body "https://hooks.slack.com/services/YOUR/WEBHOOK/URL"
gh secret set KUBE_CONFIG_DEV --body "$(base64 -w 0 ~/.kube/config-dev)"
gh secret set KUBE_CONFIG_STAGING --body "$(base64 -w 0 ~/.kube/config-staging)"
gh secret set KUBE_CONFIG_PROD --body "$(base64 -w 0 ~/.kube/config-prod)"
```

### Method B: Using GitHub Web UI

1. Go to your repository
2. Settings → Secrets and variables → Actions
3. Click "New repository secret"
4. Add each secret with its value

## 2. Required Secrets

### Kubernetes Configuration

#### `KUBE_CONFIG_DEV`
Base64-encoded kubeconfig for development cluster

```bash
# Generate and encode
base64 -w 0 ~/.kube/config-dev > /tmp/kube-config-dev.b64
# Copy contents of /tmp/kube-config-dev.b64 to GitHub secret
```

**Content**: Kubernetes configuration file for development cluster
- Server URL
- Client certificate
- Client key
- CA certificate

#### `KUBE_CONTEXT_DEV`
Context name from kubeconfig (e.g., `gke_project_zone_cluster-dev`)

```bash
# Get context name
kubectl config current-context
```

**Reference file**: `~/.kube/config-dev`

#### `KUBE_CONFIG_STAGING`
Base64-encoded kubeconfig for staging cluster

#### `KUBE_CONTEXT_STAGING`
Context name for staging cluster

#### `KUBE_CONFIG_PROD`
Base64-encoded kubeconfig for production cluster (highly restricted access)

#### `KUBE_CONTEXT_PROD`
Context name for production cluster

### Notifications

#### `SLACK_WEBHOOK_URL`
Incoming webhook for Slack notifications

```bash
# Create in Slack:
# 1. Go to https://api.slack.com/apps
# 2. Create New App → From scratch
# 3. App name: "ViralVine CI/CD"
# 4. Select workspace
# 5. Enable Incoming Webhooks
# 6. Add New Webhook to Workspace
# 7. Select channel: #deployments
# 8. Copy Webhook URL

# It will look like:
# https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX
```

### Optional Secrets

#### `GITLEAKS_LICENSE`
License key for commercial Gitleaks (optional, community version works fine)

#### `LHCI_GITHUB_APP_TOKEN`
Lighthouse CI token for performance tracking

```bash
# Create at: https://github.com/apps/lighthouse-ci
```

## 3. Environment Variables

Create `.github/workflows/config.env` or set in workflow:

```yaml
# GitHub automatically provides:
GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
GITHUB_REPOSITORY: ${{ github.repository }}
GITHUB_REF: ${{ github.ref }}
GITHUB_SHA: ${{ github.sha }}

# Container Registry
REGISTRY: ghcr.io
IMAGE_NAME: ${{ github.repository }}

# Deployment URLs
STAGING_URL: https://staging.viralvine.local
PROD_URL: https://viralvine.com
```

## 4. Branch Protection Rules

Ensure code quality before merging:

### Setup Branch Protection for `main`

1. Settings → Branches → Add rule
2. Branch name pattern: `main`
3. Enable:
   - ✅ Require a pull request before merging
   - ✅ Require approvals (2 reviewers)
   - ✅ Require status checks to pass before merging
   - ✅ Build & Deploy workflow must pass
   - ✅ Security & CodeQL workflow must pass
   - ✅ Require branches to be up to date before merging
   - ✅ Require code reviews from code owners

### Status Checks Required

```
- build-and-deploy / test-backend
- build-and-deploy / test-api
- build-and-deploy / test-frontend
- build-and-deploy / security-check
- security-scan / codeql
- security-scan / container-scan
```

## 5. Environment-Specific Settings

### Development Environment

**Settings → Environments → development**

```yaml
Deployment branches: develop
Required reviewers: None
Wait timer: 0 minutes
Prevent self-review: False
```

### Staging Environment

**Settings → Environments → staging**

```yaml
Deployment branches: staging
Required reviewers: 1
Wait timer: 5 minutes
Prevent self-review: True
```

### Production Environment

**Settings → Environments → production**

```yaml
Deployment branches: main
Required reviewers: 2
Wait timer: 0 minutes (but requires approvals)
Prevent self-review: True
```

## 6. Prepare Kubernetes Access

### Create Service Account with Limited Permissions

```bash
# For CI/CD service account
kubectl create namespace viralvine

# Create service account
kubectl create serviceaccount ci-cd -n viralvine

# Create role with necessary permissions
kubectl apply -f - <<EOF
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: ci-cd-role
  namespace: viralvine
rules:
- apiGroups: ["apps"]
  resources: ["deployments", "deployments/rollback"]
  verbs: ["get", "list", "watch", "update", "patch"]
- apiGroups: [""]
  resources: ["pods", "services"]
  verbs: ["get", "list", "watch"]
- apiGroups: [""]
  resources: ["configmaps", "secrets"]
  verbs: ["get", "list"]
EOF

# Create role binding
kubectl create rolebinding ci-cd-binding \
  --clusterrole=ci-cd-role \
  --serviceaccount=viralvine:ci-cd \
  -n viralvine

# Get token for kubeconfig
TOKEN=$(kubectl create token ci-cd -n viralvine)
kubectl config set-credentials ci-cd --token=$TOKEN

# Create service-specific kubeconfig
kubectl config view --flatten > kubeconfig-ci-cd
```

### Extract and Encode Kubeconfig

```bash
# For development
KUBECONFIG=~/.kube/config-dev kubectl config view --flatten | base64 -w 0 > kube-config-dev.b64

# For staging
KUBECONFIG=~/.kube/config-staging kubectl config view --flatten | base64 -w 0 > kube-config-staging.b64

# For production
KUBECONFIG=~/.kube/config-prod kubectl config view --flatten | base64 -w 0 > kube-config-prod.b64
```

## 7. Verify Configuration

### Test Workflow Execution Locally

```bash
# Using act (local GitHub Actions runner)
brew install act  # or your package manager

# Run a specific workflow
act -j test-backend

# List available jobs
act -l
```

### Test Kubernetes Connection

```bash
# After setting secrets, run a simple test
gh workflow run build-and-deploy.yml \
  --ref develop \
  -f dry-run=true

# Monitor execution
gh run watch
```

## 8. Accessing Logs

### View Workflow Logs

**From CLI**:
```bash
# List recent runs
gh run list --workflow=build-and-deploy.yml -L 5

# View a specific run
gh run view <run-id> --log

# View just failures
gh run list --workflow=build-and-deploy.yml --status failure
```

**From Web UI**:
1. Actions tab
2. Select workflow
3. Click run number
4. Expand failed job
5. View error output

## 9. Common Setup Issues

### Issue: ❌ "Unauthorized" when pushing images

**Solution**:
```bash
# Verify GitHub token permissions
echo $GITHUB_TOKEN | docker login ghcr.io -u $GITHUB_ACTOR --password-stdin

# Check kubeconfig permissions
chmod 600 ~/.kube/config
```

### Issue: ❌ "Permission denied" for kubectl commands

**Solution**:
```bash
# Verify service account role binding
kubectl get rolebindings -n viralvine

# Check if service account has required permissions
kubectl auth can-i get deployments --as=system:serviceaccount:viralvine:ci-cd -n viralvine
```

### Issue: ❌ Workflow times out

**Solution**:
1. Check if images are very large → optimize Docker layers
2. Increase timeout threshold:
   ```yaml
   timeout-minutes: 30  # default is 360
   ```
3. Parallelize jobs where possible
4. Use GitHub-hosted runners with larger resources

## 10. Security Best Practices

✅ **DO:**
- Rotate kubeconfigs quarterly
- Use service account tokens with short expiration
- Audit GitHub Actions logs monthly
- Require approvals for production deployments
- Encrypt secrets at rest (GitHub does this automatically)
- Use branch protection rules

❌ **DON'T:**
- Commit secrets to git
- Use admin kubeconfig in CI/CD
- Share secrets in logs or error messages
- Disable security checks
- Use hardcoded credentials

## 11. Testing Your Setup

### Dry Run Test

```bash
# Create a test branch
git checkout -b test-ci-setup

# Make a small change
echo "# Test" >> README.md
git add README.md
git commit -m "test: CI setup verification"
git push origin test-ci-setup

# Create Pull Request
# Monitor Actions tab
# Verify all tests pass
```

### Manual Workflow Trigger

```bash
# Trigger performance tests
gh workflow run performance-test.yml

# Trigger cleanup
gh workflow run cleanup.yml

# Watch execution
gh run watch
```

## 12. Next Steps

1. ✅ Set all required secrets
2. ✅ Configure branch protection
3. ✅ Create test branch
4. ✅ Monitor first deployment
5. ✅ Verify Slack notifications work
6. ✅ Test rollback procedures
7. ✅ Document any customizations

---

**Last Updated**: March 18, 2026  
**Support**: This configuration supports automated CI/CD with Kubernetes deployments to dev, staging, and production environments.
