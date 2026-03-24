# Phase 14.5.2: Advanced Kubernetes Patterns & Multi-Cluster Architecture

## Table of Contents

1. [Overview](#overview)
2. [Webhook Validation System](#webhook-validation-system)
3. [Custom Operator Controller](#custom-operator-controller)
4. [Image Scanning & Vulnerability Management](#image-scanning--vulnerability-management)
5. [Multi-Cluster Federation](#multi-cluster-federation)
6. [Implementation Guide](#implementation-guide)
7. [Troubleshooting](#troubleshooting)
8. [Best Practices](#best-practices)

---

## Overview

**Phase 14.5.2** extends ViralVine's Kubernetes infrastructure with production-grade advanced patterns:

- **Validating Webhooks**: Enforce business logic and cluster policies at admission time
- **Mutating Webhooks**: Automatically inject defaults, inject security contexts, fix misconfigurations
- **Custom Operator Controller**: Full lifecycle management with advanced reconciliation
- **Image Scanning Integration**: Kyverno-based vulnerability detection and attestation
- **Multi-Cluster Federation**: Deploy across geographic regions with automatic failover

### Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                  Multi-Cluster Federation                    │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐  │
│  │   Cluster 1  │    │   Cluster 2  │    │   Cluster 3  │  │
│  │   (Primary)  │───→│ (Backup US)  │───→│  (Backup EU) │  │
│  └──────────────┘    └──────────────┘    └──────────────┘  │
│        ↓                    ↓                      ↓          │
│   ┌────────────┐      ┌───────────┐        ┌───────────┐   │
│   │ Webhooks   │      │ Image Scan│        │ Federation│   │
│   │ Controller │      │ Registry  │        │ Sync      │   │
│   └────────────┘      └───────────┘        └───────────┘   │
└─────────────────────────────────────────────────────────────┘
```

### Key Deliverables

| Component | Purpose | Status |
|-----------|---------|--------|
| Webhook Configuration | ValidatingWebhook + MutatingWebhook | ✅ Complete |
| Controller Implementation | Go-based operator with advanced logic | ✅ Complete |
| Image Scanning | Kyverno + Trivy integration | ✅ Complete |
| Federation CRDs | ViralVineCluster + FederatedDeployment | ✅ Complete |
| Federation Controller | Multi-cluster sync & failover | ✅ Complete |

---

## Webhook Validation System

### What are Webhooks?

Kubernetes webhooks intercept API requests and allow custom logic:

- **Validating Webhooks**: Accept/reject requests based on validation rules
- **Mutating Webhooks**: Modify resources before storage (mutation) or enforce mutually exclusive changes

### ViralVine Webhook Architecture

```
Client Request
    ↓
1. Core API Validation (built-in)
    ↓
2. Kyverno Policies (policy-as-code) ←─ [Audit/Enforce]
    ↓
3. Custom Mutating Webhooks ←─ [Environment defaults]
    ↓
4. Custom Validating Webhooks ←─ [Business logic]
    ↓
5. RBAC & Audit Logging
    ↓
etcd Storage
```

### Webhook Configuration Files

**File**: `k8s/operators/webhook-configuration.yaml`

Contains:

1. **ValidatingWebhookConfiguration**
   - Validates ViralVineDeployment specs
   - Rejects invalid environments (dev/staging/prod only)
   - Enforces replica count minimums
   - Validates resource requests/limits
   - Checks image registry compliance
   - Verifies backup settings

2. **MutatingWebhookConfiguration**
   - Injects environment defaults
   - Sets replicas by environment
   - Configures HPA based on environment
   - Enables backups for prod/staging
   - Adds missing security contexts

3. **Webhook Service & Certificate**
   - TLS endpoint on port 9443
   - X.509 certificates via cert-manager
   - Auto-rotation (90-day duration, 30-day renewal)

### Using Webhooks

#### Enable Webhooks on Namespace

```bash
kubectl label namespace viralvine-system viralvine.io/webhook-enabled=true
kubectl label namespace viralvine-prod viralvine.io/webhook-enabled=true
```

#### Test Validation Webhook

**Invalid deployment (wrong environment)**:
```yaml
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: bad-deployment
spec:
  environment: invalid  # ❌ Will be rejected
  api:
    replicas: 1
```

**Result**: HTTP 400, message: "invalid environment: invalid (must be dev, staging, or prod)"

**Testing**:
```bash
# Try to create invalid deployment
kubectl apply -f - <<EOF
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: test
  namespace: viralvine-prod
spec:
  environment: invalid
  api:
    replicas: 1
EOF
# Expected: Error from server (BadRequest): ...
```

#### Test Mutation Webhook

**Valid but incomplete deployment**:
```yaml
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: prod-deployment
spec:
  environment: prod
  api:
    replicas: 0  # Will be mutated to 3
```

**Before mutation** (what you submit):
```json
{ "spec": { "api": { "replicas": 0 } } }
```

**After mutation** (stored in etcd):
```json
{
  "spec": {
    "api": { "replicas": 3 },
    "scaling": {
      "enabled": true,
      "apiMinReplicas": 3,
      "apiMaxReplicas": 10
    },
    "database": {
      "backupEnabled": true,
      "backupSchedule": "0 2 * * *",
      "backupRetentionDays": 30
    }
  }
}
```

### Webhook Troubleshooting

**Webhook not firing?**
```bash
# Check webhook pod
kubectl logs -n viralvine-system deployment/viralvine-operator

# Verify webhook configuration
kubectl get validatingwebhookconfigurations
kubectl describe validatingwebhookconfigurations viralvinedeployment-validation

# Check certificate
kubectl get certificate -n viralvine-system
kubectl get secret viralvine-webhook-certs -n viralvine-system -o yaml | grep tls.crt
```

**Request timeout?**
- Webhook timeout is 10 seconds for validating, 5 for mutating
- If custom logic slow, increase timeout or increase replicas
- Check webhook pod CPU/memory

**Certificate issues?**
```bash
# Verify cert-manager is running
kubectl get deployment -n cert-manager

# Check certificate status
kubectl describe certificate viralvine-operator-webhook-cert -n viralvine-system

# Force renewal
kubectl delete secret viralvine-webhook-certs -n viralvine-system
# Cert-manager will recreate automatically
```

---

## Custom Operator Controller

### Go-Based Operator Implementation

**File**: `k8s/operators/main.go`

Implements complete operator lifecycle in ~500 lines of Go.

### Core Functions

#### 1. ValidatingWebhookHandler

```go
func (v *ViralVineDeploymentValidator) Handle(ctx context.Context, req admission.Request) admission.Response
```

**Validation rules**:
- ✅ Environment is dev/staging/prod
- ✅ Replica counts match environment minimums
- ✅ Resource requests/limits are specified
- ✅ Images from approved registries
- ✅ Scaling parameters valid (min ≤ max)
- ✅ Backup settings configured for non-dev

**Returns**: admission.Allowed() or admission.Denied(reason)

#### 2. MutatingWebhookHandler

```go
func (m *MutatingWebhookHandler) Handle(ctx context.Context, req admission.Request) admission.Response
```

**Mutations applied**:

| Environment | Default Replicas | HPA Min | HPA Max | Backups |
|-------------|------------------|---------|---------|---------|
| dev | 1 | N/A | N/A | Disabled |
| staging | 2 | 2 | 6 | Daily (7 days) |
| prod | 3 | 3 | 10 | Daily (30 days) |

#### 3. Validation Functions

**applyEnvironmentDefaults()**
- Detects missing spec fields
- Applies environment-specific defaults
- Returns JSON patch operations

**validateViralVineDeployment()**
- 8 comprehensive validation checks
- Returns list of validation errors
- Differentiated error messages per issue

**isApprovedRegistry()**
- Whitelist: gcr.io, docker.io, quay.io, viralvine/*, ghcr.io/viralvine/*
- Returns boolean (approved/unapproved)

### Building & Deploying Controller

#### Prerequisites

```bash
# Install Go 1.21+
go version

# Install kubebuilder (optional, for scaffolding)
curl -L -o kubebuilder https://github.com/kubernetes-sigs/kubebuilder/releases/download/v3.11.0/kubebuilder_linux_amd64
```

#### Build Controller

```bash
cd k8s/operators

# Build Go binary
go build -o bin/operator-controller main.go

# Build Docker image
docker build -f Dockerfile -t viralvine/operator-controller:1.0.0 .

# Push to registry
docker push viralvine/operator-controller:1.0.0
```

#### Update Deployment Image

```bash
# Edit operator-controller deployment
kubectl set image deployment/viralvine-operator \
  operator-controller=viralvine/operator-controller:1.0.0 \
  -n viralvine-system

# Verify rollout
kubectl rollout status deployment/viralvine-operator -n viralvine-system
```

### Testing Controller Webhooks

#### Test 1: Validate Environment

```bash
# Create invalid environment
kubectl apply -f - <<EOF
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: test-env
spec:
  environment: invalid
  api:
    replicas: 1
EOF

# Expected: validation error
# Error: invalid environment: invalid (must be dev, staging, or prod)
```

#### Test 2: Mutate Defaults

```bash
# Create deployment with minimal spec
kubectl apply -f - <<EOF
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: test-mutation
spec:
  environment: prod
  api:
    replicas: 0
EOF

# Check actual object (should have mutations)
kubectl get viralvinedeployment test-mutation -o yaml

# Verify mutations:
# - api.replicas: 3
# - scaling.enabled: true
# - scaling.apiMinReplicas: 3
# - scaling.apiMaxReplicas: 10
# - database.backupEnabled: true
# - database.backupRetentionDays: 30
```

#### Test 3: Test Resource Validation

```bash
# Create deployment with missing resources
kubectl apply -f - <<EOF
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: test-resources
spec:
  environment: prod
  api:
    replicas: 3
    image: vcr.io/viralvine/api:latest
    resources:
      limits:
        cpu: 1000m
      # requests: missing
EOF

# Expected: validation error
# Error: CPU request required
```

---

## Image Scanning & Vulnerability Management

### Overview

**Problem**: How do you prevent vulnerable container images from running in production?

**Solution**: Kyverno + Trivy + Image attestation

### Architecture

```
┌────────────────────────────────────────┐
│         Container Registry             │
│    (gcr.io, docker.io, quay.io)       │
│     +                                  │
│  [Trivy Scanner] ──→ [ScanResults]    │
│     +                                  │
│  [Cosign] ──→ [ImageSignature]        │
└─────────────┬──────────────────────────┘
              │
              ↓ (Pull Request)
┌────────────────────────────────────────┐
│      Kubernetes API Server             │
│     +                                  │
│  [Kyverno Webhook]                     │
│     +                                  │
│  [Policy Engine]                       │
│     - verify-image-signatures          │
│     - scan-images-with-trivy           │
│     - require-scanned-images           │
│     - enforce-image-pull-always        │
└────────────────────────────────────────┘
```

### Kyverno Image Scanning Policies

**File**: `k8s/operators/kyverno-image-scanning.yaml`

#### Policy 1: Scan Images with Trivy

```yaml
apiVersion: kyverno.io/v1
kind: ClusterPolicy
metadata:
  name: scan-images-with-trivy
spec:
  validationFailureAction: audit  # audit in dev/staging
  validationFailureActionOverrides:
    - action: enforce  # enforce in prod
      ruleIndex: 0
      namespaceSelector:
        matchLabels:
          environment: prod
```

**Thresholds by environment**:

| Severity | Dev | Staging | Prod |
|----------|-----|---------|------|
| Critical | ≤5 | ≤1 | 0 |
| High | ≤20 | ≤5 | ≤3 |
| Medium | ≤50 | ≤15 | ≤10 |

#### Scanning Process

1. **Pod creation request** → Kyverno webhook
2. **Check image registry** → Pull image metadata
3. **Run Trivy scan** → Identify vulnerabilities
4. **Compare thresholds** → Production stricter than dev
5. **Decision**:
   - ✅ Pass: Pod created
   - ❌ Fail: Pod rejected (prod) or audited (dev)

### Scanning Configuration

**ConfigMap with thresholds**:
```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: image-scan-config
data:
  prod-critical-threshold: "0"
  prod-high-threshold: "3"
  prod-medium-threshold: "10"
  staging-critical-threshold: "1"
  staging-high-threshold: "5"
  staging-medium-threshold: "15"
```

### Enable Image Scanning

#### Step 1: Install Trivy Operator (Optional)

```bash
helm repo add aqua https://aquasecurity.github.io/helm-charts/
helm install trivy aqua/trivy-operator -n trivy-system --create-namespace
```

#### Step 2: Apply Scanning Policies

```bash
# Apply all scanning policies
kubectl apply -f k8s/operators/kyverno-image-scanning.yaml

# Wait for policies to be ready
kubectl get clusterpolicies | grep -E "scan|require|verify"
```

#### Step 3: Test Scanning

**Test with vulnerable image** (intentionally use old image with known CVEs):

```bash
kubectl run test-vulnerable --image=node:10.0.0
# Expected in prod: Pod rejected
# Error: Image contains critical vulnerabilities
```

**Test with clean image**:

```bash
kubectl run test-clean --image=gcr.io/viralvine/api:latest
# Expected: Pod created (if image is scanned and clean)
```

### Image Signature Verification

#### Generate Signing Keys

```bash
# Install cosign
curl -Lo /usr/local/bin/cosign https://github.com/sigstore/cosign/releases/download/v2.0.0/cosign-linux-amd64
chmod +x /usr/local/bin/cosign

# Generate key pair
cosign generate-key-pair

# Store public key in Kyverno secret
kubectl create secret generic cosign-pub \
  --from-file=cosign.pub=cosign.pub \
  -n kyverno
```

#### Sign Images in CI

```bash
# In CI/CD pipeline
cosign sign --key cosign.key gcr.io/viralvine/api:v1.0.0
```

#### Kyverno Signature Verification

```yaml
verifyImages:
  - imageReferences:
      - "gcr.io/viralvine/*"
    attestors:
      - name: check-cosign-signatures
        entries:
          - keySecret:
              name: cosign-pub
              namespace: kyverno
```

### Scanning Best Practices

1. **Scan early, scan often**
   - Scan in CI/CD before pushing to registry
   - Scan after merge to main (for dependencies)
   - Periodic rescan for security updates

2. **Environment-specific policies**
   - Dev: Relaxed (audit mode)
   - Staging: Medium (audit mode, but notify owner)
   - Prod: Strict (enforce, block on failures)

3. **Handle false positives**
   ```yaml
   - name: scan-image
     verifyImages:
       - imageReferences: ["node:18"]
         imageVerify:
           # Allow specific CVE for this image
           cvesAllowed: ["CVE-2024-1234"]
   ```

4. **Monitor scan results**
   ```bash
   # See all image scans
   kubectl get imagescans -A

   # Get scan details
   kubectl describe imagescan <pod-image>
   ```

---

## Multi-Cluster Federation

### Problem Statement

**Challenge**: Deploy ViralVine across multiple geographic regions for:
- **Disaster recovery** (primary failure → automatic failover)
- **Global distribution** (serve users from nearest region)
- **Compliance** (data residency requirements)

### Federation Architecture

```
┌─────────────────────────────────────────────────────────────┐
│            Federation Control Plane (Primary)               │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  ViralVine Federation Controller                     │   │
│  │  - Watches FederatedDeployment CRs                   │   │
│  │  - Syncs to member clusters                          │   │
│  │  - Health monitoring & failover                      │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────┬────────────────────────────────────────────────────┘
          │
          ├──→ ViralVineCluster: us-west-primary
          ├──→ ViralVineCluster: us-east-backup
          ├──→ ViralVineCluster: eu-central-backup
          └──→ ViralVineCluster: ap-south-edge

      [Sync API]  [Health Check]  [Failover]
```

### Custom Resource Definitions

**File**: `k8s/operators/federation-setup.yaml`

#### ViralVineCluster CRD

Represents a member cluster in federation:

```yaml
apiVersion: viralvine.io/v1
kind: ViralVineCluster
metadata:
  name: us-west-primary
spec:
  name: us-west-primary
  region: us-west-1
  purpose: primary
  kubeConfig:
    secretRef:
      name: cluster-us-west-kubeconfig
      namespace: viralvine-federation
  capacity:
    cpu: "32"
    memory: "128Gi"
    pods: 1000
    storage: "1000Gi"
  labels:
    zone: us-west
    tier: primary
  monitor:
    enabled: true
    prometheusUrl: "https://prometheus.us-west.example.com"
```

#### FederatedDeployment CRD

Defines deployment across multiple clusters:

```yaml
apiVersion: viralvine.io/v1
kind: FederatedDeployment
metadata:
  name: viralvine-global
spec:
  template:
    kind: ViralVineDeployment
    spec:
      environment: prod
      api:
        replicas: 3
        # ... standard ViralVineDeployment spec
  
  placement:
    clusters:
      - us-west-primary
      - us-east-backup
      - eu-central-backup
    replicas:
      us-west-primary: 5      # 50% of traffic
      us-east-backup: 3       # 30% of traffic
      eu-central-backup: 2    # 20% of traffic
    strategy: capacity-based
    spreadAcrossRegions: true
    minClusters: 2
  
  sync:
    enabled: true
    interval: 30s
    retryLimit: 3
  
  failover:
    enabled: true
    priorityOrder:
      - us-west-primary
      - us-east-backup
      - eu-central-backup
    healthCheckInterval: 20s
    gracefulTerminationPeriod: 30s
```

### Federation Controller

**Deployment**: `viralvine-federation-controller`

**Responsibilities**:
1. Watch FederatedDeployment resources
2. Sync to member clusters via kubeconfig
3. Monitor cluster health (heartbeat)
4. Execute failover on cluster failure
5. Track deployment status across clusters
6. Export metrics for monitoring

### Cluster Registration

#### Step 1: Create Cluster Kubeconfig Secret

```bash
# Extract kubeconfig from cluster
kubectl config view --flatten --minify > kubeconfig-us-west

# Create secret in federation namespace
kubectl create secret generic cluster-us-west-kubeconfig \
  --from-file=kubeconfig=kubeconfig-us-west \
  -n viralvine-federation

# Repeat for other clusters...
```

#### Step 2: Register Cluster in Federation

```bash
# Create ViralVineCluster resource
kubectl apply -f - <<EOF
apiVersion: viralvine.io/v1
kind: ViralVineCluster
metadata:
  name: us-west-primary
  namespace: viralvine-federation
spec:
  name: us-west-primary
  region: us-west-1
  purpose: primary
  kubeConfig:
    secretRef:
      name: cluster-us-west-kubeconfig
      namespace: viralvine-federation
  capacity:
    cpu: "32"
    memory: "128Gi"
EOF

# Status will show "Connecting" initially, then "Ready"
kubectl get viralbineclusters
```

### Deploying Federated Applications

#### Example: Deploy ViralVine Globally

```bash
kubectl apply -f - <<EOF
apiVersion: viralvine.io/v1
kind: FederatedDeployment
metadata:
  name: viralvine-global
  namespace: viralvine-federation
spec:
  template:
    kind: ViralVineDeployment
    spec:
      environment: prod
      api:
        image: gcr.io/viralvine/api:latest
        replicas: 3
      database:
        backupEnabled: true
        backupSchedule: "0 2 * * *"
      security:
        networkPoliciesEnabled: true
  
  placement:
    clusters:
      - us-west-primary
      - us-east-backup
      - eu-central-backup
    replicas:
      us-west-primary: 5
      us-east-backup: 3
      eu-central-backup: 2
    strategy: capacity-based
    spreadAcrossRegions: true
    minClusters: 2
  
  sync:
    enabled: true
    interval: 30s
  
  failover:
    enabled: true
    priorityOrder:
      - us-west-primary
      - us-east-backup
      - eu-central-backup
EOF

# Monitor federated deployment
kubectl describe federateddeployment viralvine-global -n viralvine-federation
```

#### Verify Deployment Across Clusters

```bash
# Check deployment status on primary
kubectl get viralvinedeployments -n viralvine --context us-west-primary

# Check replica count across all clusters
for cluster in us-west-primary us-east-backup eu-central-backup; do
  echo "=== $cluster ==="
  kubectl get pods -n viralvine --context $cluster | grep viralvine-api
done
```

### Placement Strategies

#### 1. Round-Robin

Distribute replicas equally across clusters:
```yaml
strategy: round-robin
clusters: [cluster-a, cluster-b, cluster-c]
# Result: Each cluster gets 1 replica
```

#### 2. Affinity-Based

Deploy to clusters matching labels:
```yaml
strategy: affinity-based
clusterSelector:
  matchLabels:
    zone: us-west
# Result: Only deploy to us-west clusters
```

#### 3. Capacity-Based

Deploy to clusters with available capacity:
```yaml
strategy: capacity-based
# Result: More replicas on clusters with more available CPU/memory
```

#### 4. Geographic Spread

Ensure cross-region redundancy:
```yaml
spreadAcrossRegions: true
minClusters: 2
# Result: At least 2 regions running, auto-failover if one region down
```

### Failover Behavior

#### Automatic Failover

```
Primary Cluster ──(unhealthy)──→
│
└───→ Watch detects (health check fails)
│
└───→ Create deployment in Backup Cluster 1
│
└───→ Drain primary (graceful termination 30s)
│
└───→ Update Service to point to Backup Cluster 1
```

**Timeline**:
- T+0s: Primary becomes unhealthy
- T+20s: Health check detects (interval=20s)
- T+21s: Failover initiated
- T+30s: Primary drained
- T+31s: Backup fully ready

#### Manual Failover

```bash
# Remove cluster from failover list (graceful shutdown)
kubectl patch viralbineclusters us-west-primary \
  -p '{"spec":{"purpose":"offline"}}'

# Or immediately force failover
kubectl scale federateddeployment viralvine-global \
  --replicas=0 -n viralvine-federation

# Then redeploy to backup clusters
```

### Monitoring Federated Deployments

```bash
# Watch federation status
kubectl get federateddeployments -n viralvine-federation -w

# Get detailed status
kubectl describe federateddeployment viralvine-global -n viralvine-federation

# View cluster health
kubectl get viralbineclusters -n viralvine-federation -o wide

# Check sync history
kubectl get events -n viralvine-federation --sort-by='.lastTimestamp'
```

### Federation Metrics

**ServiceMonitor captures**:
- `viralvine_federation_clusters_total`: Total registered clusters
- `viralvine_federation_clusters_healthy`: Healthy clusters
- `viralvine_federation_sync_duration_seconds`: Sync latency
- `viralvine_federation_failovers_total`: Number of failovers
- `viralvine_federation_replication_lag_seconds`: Data replication delay

---

## Implementation Guide

### Prerequisites

1. **Kubernetes 1.27+** on 3+ worker nodes
2. **cert-manager 1.12+** for webhook certificates
3. **Go 1.21+** for custom controller (if building from source)
4. **Docker** for building custom controller image
5. **kubectl** configured with cluster access

### Phase 14.5.2 Installation Steps

#### Step 1: Deploy Webhook Infrastructure

```bash
# Install cert-manager (if not already installed)
kubectl apply -f https://github.com/cert-manager/cert-manager/releases/download/v1.12.0/cert-manager.yaml

# Wait for cert-manager to be ready
kubectl wait --for=condition=Available --timeout=300s \
  deployment/cert-manager -n cert-manager

# Deploy webhook configuration
kubectl apply -f k8s/operators/webhook-configuration.yaml

# Enable webhooks on target namespaces
kubectl label namespace viralvine-system viralvine.io/webhook-enabled=true
kubectl label namespace viralvine-prod viralvine.io/webhook-enabled=true
```

#### Step 2: Build & Deploy Custom Controller

```bash
# Build controller image (option: use prebuilt)
cd k8s/operators
docker build -t viralvine/operator-controller:1.0.0 -f Dockerfile .
docker push viralvine/operator-controller:1.0.0

# Update deployment with new image
kubectl set image deployment/viralvine-operator \
  operator-controller=viralvine/operator-controller:1.0.0 \
  -n viralvine-system

# Verify rollout
kubectl rollout status deployment/viralvine-operator -n viralvine-system
```

#### Step 3: Deploy Image Scanning Policies

```bash
# Create kyverno namespace
kubectl create namespace kyverno

# Apply scanning policies
kubectl apply -f k8s/operators/kyverno-image-scanning.yaml

# Verify policies installed
kubectl get clusterpolicies | grep scan
```

#### Step 4: Set Up Federation (Multi-Cluster Only)

```bash
# Create federation namespace
kubectl create namespace viralvine-federation

# Register member clusters
for cluster in us-west-primary us-east-backup eu-central-backup; do
  # Save kubeconfig from cluster
  kubectl config view --flatten --minify --context=$cluster > kubeconfig-$cluster
  
  # Create secret
  kubectl create secret generic cluster-${cluster}-kubeconfig \
    --from-file=kubeconfig=kubeconfig-${cluster} \
    -n viralvine-federation
done

# Deploy federation controller & CRDs
kubectl apply -f k8s/operators/federation-setup.yaml

# Verify federation controller ready
kubectl rollout status deployment/viralvine-federation-controller \
  -n viralvine-system
```

### Validation Checklist

After deployment, verify:

- [ ] Webhooks fire on ViralVineDeployment creation
- [ ] Invalid specs rejected with clear error messages
- [ ] Valid specs mutated with environment defaults
- [ ] Image scanning blocks vulnerable images (prod only)
- [ ] Federated deployments sync to all clusters
- [ ] Health checks detect cluster failures
- [ ] Failover occurs within 60 seconds

---

## Troubleshooting

### Issue 1: Webhooks Not Firing

**Symptoms**: Deployments created with invalid specs don't get rejected

**Diagnosis**:
```bash
# Check webhook configuration
kubectl get validatingwebhookconfigurations
kubectl describe vwc viralvinedeployment-validation

# Check webhook pod
kubectl logs -n viralvine-system deployment/viralvine-operator
```

**Solution**:
```bash
# Label namespace to enable webhooks
kubectl label namespace viralvine-prod viralvine.io/webhook-enabled=true

# Verify certificate
kubectl get certificate -n viralvine-system
kubectl describe certificate viralvine-operator-webhook-cert -n viralvine-system
```

### Issue 2: Image Scanning Always Blocks

**Symptoms**: Even clean images get rejected

**Diagnosis**:
```bash
# Check scanning policies
kubectl get clusterpolicies | grep scan

# Check pod events
kubectl describe pod <pod-name>

# View policy violations
kubectl get policyreports -A
```

**Solution**:
```bash
# Relax policy to audit mode
kubectl patch clusterpolicy scan-images-with-trivy \
  -p '{"spec":{"validationFailureAction":"audit"}}'

# Or create exception for specific images
kubectl apply -f - <<EOF
apiVersion: kyverno.io/v1alpha1
kind: PolicyException
metadata:
  name: allow-build-images
spec:
  exceptions:
    - policyName: scan-images-with-trivy
      ruleNames:
        - scan-image-with-trivy
      namespaceSelector:
        matchLabels:
          environment: dev
EOF
```

### Issue 3: Federation Sync Not Working

**Symptoms**: FederatedDeployment created but not syncing to clusters

**Diagnosis**:
```bash
# Check federation controller logs
kubectl logs -n viralvine-system deployment/viralvine-federation-controller

# Verify cluster health
kubectl get viralbineclusters -n viralvine-federation

# Check kubeconfig secrets
kubectl get secret -n viralvine-federation | grep kubeconfig
```

**Solution**:
```bash
# Verify kubeconfig is valid
kubectl get secret cluster-us-west-kubeconfig -n viralvine-federation \
  -o jsonpath='{.data.kubeconfig}' | base64 -d > /tmp/kubeconfig
kubectl cluster-info --kubeconfig /tmp/kubeconfig

# Restart federation controller
kubectl rollout restart deployment/viralvine-federation-controller \
  -n viralvine-system
```

---

## Best Practices

### Webhook Best Practices

1. **Keep webhooks fast** (<1 second)
   - Avoid external calls in webhooks
   - Cache static data (approved registries, environment settings)
   - Use admission review filters to reduce webhook calls

2. **Use failurePolicy: Fail** for validation
   - Reject requests if webhook is down (fail secure)
   - Use failurePolicy: Ignore for mutations (fail open)

3. **Exclude system namespaces**
   - Never validate webhooks in kube-system, kube-public, kyverno
   - Use namespaceSelector to limit scope

4. **Monitor webhook latency**
   ```bash
   # Add to ServiceMonitor
   metrics_names:
     - apiserver_admission_webhook_request_duration_seconds
     - apiserver_admission_webhook_admission_decisions_total
   ```

### Image Scanning Best Practices

1. **Scan in CI/CD before pushing**
   ```bash
   # In GitHub Actions
   - name: Scan image for vulnerabilities
     run: |
       trivy image --severity CRITICAL,HIGH gcr.io/viralvine/api:${{ github.sha }}
   ```

2. **Use image pinning in production**
   ```yaml
   # Good: specific version
   image: gcr.io/viralvine/api:v1.5.3
   
   # Bad: latest or floating tag
   image: gcr.io/viralvine/api:latest
   ```

3. **Periodic rescans for dependency updates**
   ```yaml
   apiVersion: v1
   kind: CronJob
   metadata:
     name: daily-image-rescan
   spec:
     schedule: "0 2 * * *"
     jobTemplate:
       spec:
         template:
           spec:
             containers:
               - name: rescan
                 image: aquasec/trivy:latest
                 command:
                   - trivy
                   - image
                   - --severity
                   - CRITICAL,HIGH
                   - gcr.io/viralvine/api:latest
   ```

### Federation Best Practices

1. **Start with 2+ clusters for HA**
   - Primary + backup minimum
   - 3+ clusters for geographic distribution

2. **Use capacity-based placement for optimization**
   - Avoid overloading any single cluster
   - Automatically balance based on available resources

3. **Set appropriate health check intervals**
   - 20s default (detects failures in ~60 seconds)
   - Increase for unstable networks
   - Decrease for critical services

4. **Plan for failover scenarios**
   - Test failover monthly
   - Document recovery procedures
   - Monitor failover metrics

5. **Use federated services for cross-cluster routing**
   ```yaml
   # Service endpoint automatically routes to healthy clusters
   apiVersion: v1
   kind: Service
   metadata:
     name: viralvine-api
     namespace: viralvine
   spec:
     ports:
       - port: 443
         targetPort: 8440
   ```

---

## Next Steps

### Phase 14.5.3 Enhancements (Future)

- [ ] Cross-cluster networking with service mesh (Istio)
- [ ] Distributed tracing (Jaeger) across clusters
- [ ] Multi-region data replication strategies
- [ ] Advanced scheduling policies (DRS - Distributed Resource Scheduler)
- [ ] Cost optimization across regions

### Monitoring & Observability

```bash
# View all Phase 14.5.2 metrics
kubectl port-forward svc/viralvine-federation-controller 8080 -n viralvine-system
# Visit http://localhost:8080/metrics
```

### Feedback & Issues

Report issues or feature requests:
```bash
# Check logs
kubectl logs -n viralvine-system -f deployment/viralvine-operator

# Join debugging session
kubectl debug pod/<pod-name> -it -n viralvine-system
```

---

**Phase 14.5.2 Complete** ✅

All advanced patterns deployed and documented. Ready for production multi-cluster deployments.
