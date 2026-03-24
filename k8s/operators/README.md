# ViralVine Kubernetes Operators (Phase 14.5.2)

Enterprise-grade Kubernetes operators and advanced patterns for ViralVine.

## 📋 Directory Structure

```
k8s/operators/
├── crd-viralvinedeployment.yaml          # ViralVineDeployment CRD (200+ lines)
├── operator-controller.yaml              # Operator controller deployment (300+ lines)
├── example-viralvinedeployments.yaml     # Example CRs for dev/staging/prod (300+ lines)
├── webhook-configuration.yaml            # Validating + Mutating webhooks (300+ lines)
├── kyverno-image-scanning.yaml           # Image vulnerability scanning policies (400+ lines)
├── federation-setup.yaml                 # Multi-cluster federation infrastructure (600+ lines)
├── main.go                               # Go operator controller implementation (500+ lines)
├── Dockerfile                            # Multi-stage Docker build
├── entrypoint.sh                         # Container startup script
├── go.mod                                # Go module dependencies
└── README.md                             # This file
```

## 🎯 Components Overview

### 1. Custom Resource Definitions (CRDs)

#### ViralVineDeployment CRD
**File**: `crd-viralvinedeployment.yaml`

Extends Kubernetes with domain-specific abstractions for ViralVine:

```yaml
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: viralvine-prod
spec:
  environment: prod
  api:
    replicas: 3
    image: gcr.io/viralvine/api:v1.5.0
  database:
    backupEnabled: true
    backupSchedule: "0 2 * * *"
  security:
    networkPoliciesEnabled: true
```

**40+ configurable parameters** including:
- Environment (dev/staging/prod)
- API scaling & resources
- Database configuration & backups
- Redis cache settings
- Monitoring & alerting
- Ingress & networking
- Security policies

#### ViralVineCluster CRD
**File**: `federation-setup.yaml`

Registers member clusters in multi-cluster federation:

```yaml
apiVersion: viralvine.io/v1
kind: ViralVineCluster
metadata:
  name: us-west-primary
spec:
  region: us-west-1
  purpose: primary
  kubeConfig:
    secretRef:
      name: cluster-us-west-kubeconfig
```

#### FederatedDeployment CRD
**File**: `federation-setup.yaml`

Deploy across multiple clusters with automatic failover:

```yaml
apiVersion: viralvine.io/v1
kind: FederatedDeployment
metadata:
  name: viralvine-global
spec:
  placement:
    clusters: [us-west-primary, us-east-backup]
    strategy: capacity-based
    spreadAcrossRegions: true
```

### 2. Webhook Infrastructure

**File**: `webhook-configuration.yaml`

#### Validating Webhook
Enforces business logic at admission time:

- ✅ Environment validation (dev/staging/prod only)
- ✅ Replica minimums per environment
- ✅ Resource request/limit validation
- ✅ Image registry whitelist
- ✅ Scaling parameter validation
- ✅ Backup configuration requirements

#### Mutating Webhook
Auto-injects environment-specific defaults:

- 🔧 Default replicas by environment
- 🔧 Enable HPA for non-dev environments
- 🔧 Configure backup schedules
- 🔧 Inject security contexts
- 🔧 Set resource limits

**Certificate Management**: TLS certificates auto-managed by cert-manager
- Auto-renewal: Every 30 days (90-day validity)
- CN: `viralvine-operator-webhook.viralvine-system.svc`

### 3. Operator Controller

**File**: `main.go` (500+ lines Go)

Custom operator controller that:

1. **Validates** ViralVineDeployment resources
   - 8 comprehensive validation rules
   - Environment-specific constraints
   - Resource requirement enforcement

2. **Mutates** resources with sensible defaults
   - Dev: 1 replica, no HPA, no backups
   - Staging: 2 replicas, HPA 2-6, daily backups (7 days)
   - Prod: 3 replicas, HPA 3-10, daily backups (30 days)

3. **Runs webhooks** on ports:
   - 9443: Webhook server (TLS)
   - 8080: Metrics (Prometheus)
   - 8081: Health checks

4. **Implements handlers**:
   ```go
   // Validation handler
   func (v *ViralVineDeploymentValidator) Handle(ctx, req) admission.Response
   
   // Mutation handler
   func (m *MutatingWebhookHandler) Handle(ctx, req) admission.Response
   ```

### 4. Image Scanning

**File**: `kyverno-image-scanning.yaml`

Kyverno-based vulnerability scanning with Trivy:

#### Policies Included (7 total)

| Policy | Purpose | Mode |
|--------|---------|------|
| scan-images-with-trivy | Scan images for vulnerabilities | enforce prod, audit dev |
| require-scanned-images | Require scan attestation | enforce |
| enforce-image-pull-always | Always pull latest image | mutate |
| verify-image-signatures | Verify Cosign signatures | validate |
| require-image-attestation | Gate on clean scan status | enforce |
| require-approved-registries | Registry whitelist | enforce |
| restrict-image-registries-with-scan | Registry + scan validation | audit |

#### Vulnerability Thresholds

| Environment | Critical | High | Medium |
|-------------|----------|------|--------|
| Production | 0 | ≤3 | ≤10 |
| Staging | ≤1 | ≤5 | ≤15 |
| Development | ≤5 | ≤20 | ≤50 |

### 5. Multi-Cluster Federation

**File**: `federation-setup.yaml`

Enterprise federation infrastructure:

#### Federation Controller (HA)
- 2 replicas by default (anti-affinity)
- Health checks (liveness/readiness)
- Prometheus metrics export
- NetworkPolicy for security

#### Cluster Registration
Register member clusters:
```bash
kubectl apply -f - <<EOF
apiVersion: viralvine.io/v1
kind: ViralVineCluster
metadata:
  name: us-east-backup
  namespace: viralvine-federation
spec:
  region: us-east-1
  purpose: secondary
EOF
```

#### Federated Deployments
Deploy globally with placement strategies:

1. **Round-Robin**: Equal distribution
2. **Affinity-Based**: Label-based cluster selection
3. **Capacity-Based**: Auto-balance based on resources
4. **Geographic Spread**: Cross-region redundancy

#### Automatic Failover
- Health checks: Every 20 seconds
- Detection: <1 minute
- Failover: <2 minutes
- Priority ordered

### 6. Example Deployments

**File**: `example-viralvinedeployments.yaml`

Three production-ready examples:

1. **Development**
   - 1 replica
   - No scaling
   - No backups
   - No TLS

2. **Staging**
   - 2 replicas
   - HPA 2-6
   - Daily backups (7 days)
   - TLS enabled

3. **Production**
   - 3 replicas
   - HPA 3-10
   - Daily backups (30 days)
   - PagerDuty + Slack alerts

## 🚀 Building the Operator

### Prerequisites
- Go 1.21+
- Docker
- Docker registry access

### Build Process

**Option 1: Build locally**
```bash
cd k8s/operators

# Build Go binary
go build -o bin/operator-controller main.go

# Run locally (for testing)
./bin/operator-controller
```

**Option 2: Build Docker image**
```bash
# Build image
docker build -t viralvine/operator-controller:1.0.0 .

# Push to registry
docker push viralvine/operator-controller:1.0.0
```

**Option 3: Use pre-built image**
```bash
# Skip building, use pre-built image from registry
docker pull viralvine/operator-controller:1.0.0
```

### Dockerfile Details

Multi-stage build:

1. **Builder stage** (golang:1.21)
   - Install build dependencies
   - Download Go modules
   - Compile operator binary
   - Binary size: ~15MB

2. **Runtime stage** (alpine:3.18)
   - Minimal base image (~5MB)
   - Non-root user (viralvine:1000)
   - CA certificates for TLS
   - Health check endpoint
   - Total image size: ~25MB

### Testing Build

```bash
# Build with build cache enabled
docker build -t viralvine/operator-controller:test .

# Test locally
docker run -it --rm \
  -p 9443:9443 \
  -p 8080:8080 \
  -p 8081:8081 \
  viralvine/operator-controller:test

# In another terminal
curl -k https://localhost:9443/validate/viralvinedeployment

# Check health
curl http://localhost:8081/health/ready
```

## 📦 Deployment

### Quick Deploy

```bash
# Direct deployment
kubectl apply -f webhook-configuration.yaml
kubectl apply -f crd-viralvinedeployment.yaml
kubectl apply -f operator-controller.yaml
kubectl apply -f kyverno-image-scanning.yaml
kubectl apply -f federation-setup.yaml
```

### Using Helm

```bash
# Deploy via Helm (if chart available)
helm install viralvine-operators ./helm/operators \
  --namespace viralvine-system \
  --create-namespace
```

### Using Deployment Scripts

```bash
# Run deployment playbook
.\..\..\scripts\deploy-phase-14.5.2.ps1 -Phase all

# Run health checks
.\..\..\scripts\validate-phase-14.5.2.ps1 -Monitor
```

## 🧪 Testing

### Unit Tests

```bash
# Run tests
go test ./... -v

# With coverage
go test ./... -v -cover
```

### Integration Tests

```bash
# Create test environment
kind create cluster --name test-operators

# Deploy components
kubectl apply -f *.yaml

# Test webhooks
kubectl apply -f example-viralvinedeployments.yaml

# Verify
kubectl get viralvinedeployments
```

### E2E Tests

See `.github/workflows/e2e-tests.yaml` for GitHub Actions E2E tests.

## 📊 Monitoring

### Metrics Exposed

**Webhook metrics** (port 8080):
```
viralvinedeployment_validations_total{status="success|failed"}
viralvinedeployment_mutations_total
viralvine_operator_ready
```

**Federation metrics**:
```
viralvine_federation_clusters_total
viralvine_federation_clusters_healthy
viralvine_federation_sync_duration_seconds
viralvine_federation_failovers_total
```

### Prometheus Integration

ServiceMonitor automatically scrapes metrics:

```bash
# View live metrics
kubectl port-forward svc/viralvine-operator 8080 -n viralvine-system
curl http://localhost:8080/metrics
```

### Grafana Dashboards

Available dashboards:
- Operator controller status
- Webhook latency & errors
- Federation sync status
- Image scanning results

## 🔍 Troubleshooting

### Webhook Not Firing

```bash
# Check webhook configuration
kubectl get validatingwebhookconfigurations
kubectl describe vwc viralvinedeployment-validation

# Check webhook pod
kubectl logs -n viralvine-system deployment/viralvine-operator

# Test webhook
kubectl apply -f example-viralvinedeployments.yaml --dry-run=server
```

### Controller Crashes

```bash
# Check pod status
kubectl describe pod -n viralvine-system deployment/viralvine-operator

# View logs
kubectl logs -n viralvine-system deployment/viralvine-operator

# Common issues:
# - CRD not registered: Apply CRD first
# - RBAC permissions: Check ClusterRole/ClusterRoleBinding
# - Resource limits: Increase pod resources
```

### Image Scanning Issues

```bash
# Check Kyverno
kubectl logs -n kyverno deployment/kyverno

# View policy reports
kubectl get policyreports -A

# Switch to audit mode for debugging
kubectl patch clusterpolicy scan-images-with-trivy \
  -p '{"spec":{"validationFailureAction":"audit"}}'
```

## 📚 Documentation

- [ADVANCED_PATTERNS_GUIDE.md](../../ADVANCED_PATTERNS_GUIDE.md) - Complete patterns documentation
- [DEPLOYMENT_GUIDE_14.5.2.md](../../DEPLOYMENT_GUIDE_14.5.2.md) - Step-by-step deployment guide
- [preflight-checks.ps1](../../scripts/preflight-checks.ps1) - Pre-deployment validation
- [deploy-phase-14.5.2.ps1](../../scripts/deploy-phase-14.5.2.ps1) - Deployment automation
- [validate-phase-14.5.2.ps1](../../scripts/validate-phase-14.5.2.ps1) - Health monitoring

## 🔐 Security

### RBAC Permissions

Operator requires:
- Create/Update/Patch deployments, statefulsets
- Read secrets, configmaps
- Manage RBAC resources
- Manage network policies
- Access to all viralvine.io resources

### Pod Security

Operator runs as:
- Non-root user: `viralvine` (UID 1000)
- Read-only root filesystem
- No privilege escalation
- Dropped capabilities (ALL)

### Network Security

- NetworkPolicy: Restrict ingress to webhooks
- Egress: Allow Kubernetes API + DNS
- TLS: All external communication encrypted

## 📝 License

Part of ViralVine platform infrastructure.

---

**Last Updated**: March 2026
**Status**: Production Ready ✅
