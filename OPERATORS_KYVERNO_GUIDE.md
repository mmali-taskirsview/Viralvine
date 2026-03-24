# Kubernetes Operators & Kyverno Policies Documentation

## Phase 14.5: Advanced Kubernetes Patterns

This document provides comprehensive guidance for implementing and managing the ViralVine Operator and Kyverno policy enforcement framework.

---

## Table of Contents

1. [Overview](#overview)
2. [Kubernetes Operators](#kubernetes-operators)
3. [Kyverno Policy Framework](#kyverno-policy-framework)
4. [Installation Guide](#installation-guide)
5. [Usage Examples](#usage-examples)
6. [Troubleshooting](#troubleshooting)
7. [Best Practices](#best-practices)
8. [Disaster Recovery](#disaster-recovery)

---

## Overview

### What's Included

**Phase 14.5 introduces two advanced Kubernetes patterns:**

1. **ViralVine Operator**: Automated management of ViralVine deployments through custom resources
2. **Kyverno Policies**: Policy-as-code framework for security and compliance enforcement

### Benefits

| Feature | Benefit |
|---------|---------|
| **Operator** | Declarative deployment abstraction, automatic reconciliation, environment management |
| **Kyverno** | Automatic policy enforcement, security compliance, audit trails, mutation capabilities |
| **Together** | Complete infrastructure-as-code with security guardrails |

### Architecture

```
┌─────────────────────────────────────────────────────────┐
│          Kubernetes Cluster (1.27+)                    │
├─────────────────────────────────────────────────────────┤
│  ┌──────────────────┐        ┌──────────────────────┐  │
│  │  ViralVine Operator      │  Kyverno Controllers │  │
│  │  - CRD Validation        │  - Policy Validation │  │
│  │  - Helm Generation       │  - Mutation Rules    │  │
│  │  - Auto-Reconciliation   │  - Reporting         │  │
│  └──────────────────┘        └──────────────────────┘  │
│           ▼                              ▼               │
│  ┌──────────────────┐        ┌──────────────────────┐  │
│  │ ViralVineDeployment      │ ClusterPolicy        │  │
│  │ Custom Resources         │ ClusterPolicies      │  │
│  └──────────────────┘        └──────────────────────┘  │
│           ▼                              ▼               │
│  ┌──────────────────────────────────────────────────┐  │
│  │       Helm Charts (Dev/Staging/Prod)            │  │
│  │       PostgreSQL, Redis, Prometheus, etc.       │  │
│  └──────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────┘
```

---

## Kubernetes Operators

### What is the ViralVine Operator?

The ViralVine Operator is a Kubernetes controller that manages ViralVine deployments by:

- **Monitoring** `ViralVineDeployment` custom resources
- **Reconciling** desired state with actual cluster state
- **Automating** complex deployment logic
- **Providing** abstraction over raw Helm charts

### Custom Resource Definition (CRD)

The `ViralVineDeployment` CRD defines the schema for declarative deployments:

```yaml
apiVersion: viralvine.io/v1alpha1
kind: ViralVineDeployment
metadata:
  name: viralvine-prod
  namespace: viralvine
spec:
  environment: prod                    # dev, staging, or prod
  api:
    replicas: 3                        # Number of API instances
    image: viralvine/api:v1.0.0       # Container image
    hpa:
      enabled: true                    # Horizontal Pod Autoscaling
      minReplicas: 3
      maxReplicas: 10
  database:
    enabled: true
    storage: 200Gi
    backupEnabled: true
    backupSchedule: "0 2 * * *"       # Daily at 2 AM UTC
    backupRetention: 30                # Days
  # ... more spec fields ...
```

### CRD Fields Reference

#### `spec.environment`
- **Required**: Yes
- **Type**: String
- **Values**: `dev`, `staging`, `prod`
- **Description**: Deployment environment determines default resources and scaling

#### `spec.api`
- **Type**: Object
- **Fields**:
  - `replicas` (int): Number of replicas (1-10)
  - `image` (string): Container image reference
  - `resources` (object): CPU/memory requests
  - `hpa` (object): Horizontal Pod Autoscaler configuration

#### `spec.database`
- **Type**: Object
- **Fields**:
  - `enabled` (bool): Deploy PostgreSQL
  - `storage` (string): PVC size (e.g., "200Gi")
  - `backupEnabled` (bool): Enable automated backups
  - `backupSchedule` (string): Cron format schedule
  - `backupRetention` (int): Days to keep backups

#### `spec.security`
- **Type**: Object
- **Fields**:
  - `networkPoliciesEnabled` (bool): Enforce network segmentation
  - `rbacEnabled` (bool): Enable RBAC
  - `podSecurityEnabled` (bool): Enable pod security policies
  - `auditLoggingEnabled` (bool): Enable API audit logs
  - `secretsEncrypted` (bool): Encrypt etcd at rest

### Operator Status Fields

The operator updates `.status` with observed state:

```yaml
status:
  phase: Ready                         # Pending, Creating, Ready, Updating, Failed
  conditions:
  - type: Ready
    status: "True"
    lastTransitionTime: 2026-03-18T10:15:00Z
    reason: OperationallyReady
    message: All components healthy
  apiReplicas: 3                       # Current running replicas
  frontendReplicas: 3
  lastUpdateTime: 2026-03-18T10:15:00Z
```

### Operator Controller Deployment

**Location**: `k8s/operators/operator-controller.yaml`

**Components**:
1. **ServiceAccount** - Identity for operator
2. **ClusterRole** - Permissions to manage resources
3. **ClusterRoleBinding** - Grant permissions
4. **ConfigMap** - Operator configuration
5. **Deployment** - 2 replicas for HA
6. **Service** - Expose metrics and webhooks
7. **ServiceMonitor** - Prometheus monitoring

**Key Configuration**:

```yaml
# Default images by environment
defaultApiImage: viralvine/api:v1.0.0
defaultFrontendImage: viralvine/web:v1.0.0
defaultPostgresImage: postgres:16-alpine
defaultRedisImage: redis:7-alpine

# Environment-specific scaling
environments:
  prod:
    apiReplicas: 3
    hpaEnabled: true
    hpaMinReplicas: 3
    hpaMaxReplicas: 10
```

### Operator Lifecycle

```
┌─────────────────────────────────────────────────────┐
│  User creates/updates ViralVineDeployment CR        │
└────────────────────┬────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────┐
│  Kyverno validates CR against policies              │
│  (image validation, security context, etc.)         │
└────────────────────┬────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────┐
│  Operator webhook validates CR schema               │
│  (required fields, enum values, ranges)             │
└────────────────────┬────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────┐
│  Operator controller reconciles desired state       │
│  - Generates Helm values from CR                    │
│  - Creates/updates Helm release                     │
│  - Monitors deployment progress                     │
└────────────────────┬────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────┐
│  Application resources deployed                     │
│  (Deployments, StatefulSets, Services, etc.)        │
└─────────────────────────────────────────────────────┘
```

---

## Kyverno Policy Framework

### What is Kyverno?

Kyverno is a policy engine for Kubernetes that:

- **Validates** incoming resources against policies
- **Mutates** resources to add/modify fields
- **Enforces** compliance automatically
- **Provides** audit trails of policy decisions

### Policy Modes

**Validation Policies** (Enforce vs Audit):

```yaml
# enforce: Block non-compliant resources
validationFailureAction: enforce

# audit: Log non-compliant resources but allow them
validationFailureAction: audit
```

### Included Policies (12 Policies)

| Policy Name | Type | Action | Purpose |
|------------|------|--------|---------|
| `require-approved-registries` | Validate | Enforce | Only approved image registries |
| `require-image-signature` | Validate | Enforce | Only signed container images |
| `require-non-root` | Validate | Enforce | Containers run as non-root |
| `require-readonly-root-fs` | Validate | Enforce | Read-only root filesystems |
| `require-resource-limits` | Validate | Enforce | CPU/memory limits required |
| `disallow-privilege-escalation` | Validate | Enforce | No privilege escalation allowed |
| `require-network-policy` | Validate | Audit | Namespaces have network policies |
| `require-rbac` | Validate | Audit | ServiceAccounts specified |
| `disallow-privileged` | Validate | Enforce | No privileged containers |
| `require-drop-capabilities` | Validate | Enforce | All Linux capabilities dropped |
| `restrict-volume-types` | Validate | Enforce | Only safe volume types |
| `require-namespace-labels` | Validate | Audit | Namespaces labeled correctly |
| `add-security-context` | Mutate | N/A | Auto-add security context |

### Policy Structure Example

```yaml
apiVersion: kyverno.io/v1
kind: ClusterPolicy
metadata:
  name: policy-name
  namespace: kyverno
  annotations:
    policies.kyverno.io/title: "Human-readable title"
    policies.kyverno.io/category: "Security"
    policies.kyverno.io/severity: "high|medium|low"
spec:
  validationFailureAction: enforce | audit
  background: true                      # Apply to existing resources
  rules:
  - name: rule-name
    match:
      resources:
        kinds:
        - Pod
        - Deployment
        excludeResources:               # Exclude system namespaces
          namespaces:
          - kyverno
          - kube-system
    validate:
      message: "Reason for validation failure"
      pattern:
        spec:
          containers:
          - image: "allowed-image-pattern"
```

### Policy Enforcement Examples

#### Example 1: Approved Registries

**Policy**: Only images from `gcr.io`, `quay.io`, `docker.io`, or `viralvine/*`

**Allowed**:
```yaml
- image: gcr.io/my-project/app:v1.0
- image: quay.io/viralvine/api:v1.0.0
- image: viralvine/core:latest
```

**Blocked**:
```yaml
- image: malicious-registry.com/app:latest  # Unknown registry
- image: untrusted/middleware:v2            # Not in approved list
```

#### Example 2: Non-root Containers

**Policy**: All containers must have `runAsNonRoot: true`

**Allowed**:
```yaml
securityContext:
  runAsNonRoot: true
  runAsUser: 1000
```

**Blocked**:
```yaml
# Missing securityContext entirely
# securityContext with runAsNonRoot: false
```

#### Example 3: Resource Limits

**Policy**: All containers must specify CPU and memory limits/requests

**Allowed**:
```yaml
resources:
  limits:
    cpu: 1000m
    memory: 1024Mi
  requests:
    cpu: 500m
    memory: 512Mi
```

**Blocked**:
```yaml
# Missing resources block
# Only limits, no requests
# Only requests, no limits
```

### Mutation Rules

**Automatic Security Context Addition**:

The `add-security-context` policy automatically patches resources missing security context:

**Before**:
```yaml
spec:
  containers:
  - name: app
    image: viralvine/api:v1.0.0
```

**After (Mutated)**:
```yaml
spec:
  containers:
  - name: app
    image: viralvine/api:v1.0.0
    securityContext:
      allowPrivilegeEscalation: false
      readOnlyRootFilesystem: false
      runAsNonRoot: true
      runAsUser: 1000
```

---

## Installation Guide

### Prerequisites

```bash
# 1. Kubernetes cluster 1.27+
kubectl version --short

# 2. Helm 3.10+
helm version

# 3. Kyverno support for validators and policies
# (Kyverno requires stable cluster networking)
```

### Step 1: Install Kyverno

```bash
# Add Kyverno Helm repository
helm repo add kyverno https://kyverno.github.io/kyverno/
helm repo update

# Install Kyverno with 2 replicas for HA
helm install kyverno kyverno/kyverno \
  --namespace kyverno \
  --create-namespace \
  --set replicaCount=2 \
  --set config.webhooks=[{namespaceSelector:{matchExpressions:[{key:kubernetes.io/metadata.name,operator:NotIn,values:[kyverno]}]}}] \
  --wait

# Verify Kyverno pods running
kubectl get pods -n kyverno
```

### Step 2: Apply Kyverno Policies

```bash
# Apply all 12 policies
kubectl apply -f k8s/operators/kyverno-policies.yaml

# Verify policies installed
kubectl get clusterpolicies
kubectl describe clusterpolicy require-approved-registries
```

### Step 3: Create ViralVine Operator Namespace

```bash
# Create namespace with required labels
kubectl create namespace viralvine
kubectl label namespace viralvine \
  app=viralvine \
  environment=production
```

### Step 4: Deploy ViralVine Operator CRD

```bash
# Apply Custom Resource Definition
kubectl apply -f k8s/operators/crd-viralvinedeployment.yaml

# Verify CRD installed
kubectl get crd | grep viralvine
kubectl describe crd viralvinedeployments.viralvine.io
```

### Step 5: Deploy Operator Controller

```bash
# Apply operator RBAC, config, and deployment
kubectl apply -f k8s/operators/operator-controller.yaml

# Verify operator running
kubectl get pods -n viralvine -l app=viralvine-operator
kubectl logs -n viralvine -l app=viralvine-operator -f

# Check operator readiness
kubectl wait --for=condition=Ready pod \
  -l app=viralvine-operator \
  -n viralvine \
  --timeout=120s
```

### Step 6: (Optional) Install Operator SDK for Development

```bash
# Download operator-sdk CLI for local development
curl -sL https://github.com/operator-framework/operator-sdk/releases/download/v1.31.0/operator-sdk_linux_amd64 \
  -o /usr/local/bin/operator-sdk
chmod +x /usr/local/bin/operator-sdk

# Verify installation
operator-sdk version
```

---

## Usage Examples

### Example 1: Deploy Development Environment

```yaml
# File: viralvine-dev.yaml
apiVersion: viralvine.io/v1alpha1
kind: ViralVineDeployment
metadata:
  name: viralvine-dev
  namespace: viralvine-dev
  labels:
    app: viralvine
    environment: dev
spec:
  environment: dev
  namespace: viralvine-dev
  api:
    replicas: 1
  database:
    backupEnabled: false
  monitoring:
    enabled: true
```

**Deploy**:
```bash
# Create dev namespace
kubectl create namespace viralvine-dev

# Apply ViralVineDeployment
kubectl apply -f viralvine-dev.yaml

# Watch deployment progress
kubectl get vvd -n viralvine-dev -w
kubectl describe vvd viralvine-dev -n viralvine-dev

# Check status
kubectl get vvd viralvine-dev -n viralvine-dev -o jsonpath='{.status.phase}'
```

### Example 2: Deploy Production Environment

```yaml
# File: viralvine-prod.yaml
apiVersion: viralvine.io/v1alpha1
kind: ViralVineDeployment
metadata:
  name: viralvine-prod
  namespace: viralvine
  labels:
    app: viralvine
    environment: prod
spec:
  environment: prod
  api:
    replicas: 3
    hpa:
      enabled: true
      minReplicas: 3
      maxReplicas: 10
  database:
    storage: 200Gi
    backupEnabled: true
    backupRetention: 30
  monitoring:
    alertmanagerEnabled: true
    pagerdutyKey: <SECRET>
```

**Deploy**:
```bash
# Apply production deployment
kubectl apply -f viralvine-prod.yaml

# Monitor operator reconciliation
kubectl get events -n viralvine --sort-by='.lastTimestamp'

# Verify all resources created
kubectl get deploy,statefulset,service -n viralvine
```

### Example 3: Update Environment (Blue-Green Deployment)

```bash
# Get current deployment
kubectl get vvd viralvine-prod -n viralvine -o yaml > viralvine-prod-backup.yaml

# Edit deployment (e.g., change image version)
kubectl patch vvd viralvine-prod -n viralvine \
  --type merge \
  -p '{"spec":{"api":{"image":"viralvine/api:v1.0.1"}}}'

# Operator automatically creates new Helm release
# Old pods gradually replaced with new version

# Verify rollout status
kubectl rollout status deploy/viralvine-api -n viralvine
```

### Example 4: Scaling

```bash
# Manually scale to 5 API replicas
kubectl patch vvd viralvine-prod -n viralvine \
  --type merge \
  -p '{"spec":{"api":{"replicas":5}}}'

# Or scale via HPA (if enabled)
kubectl autoscale deployment viralvine-api \
  --min=3 --max=10 --cpu-percent=70 \
  -n viralvine
```

### Example 5: Kyverno Policy Violation (Blocked)

```bash
# This manifest violates policies - will be blocked
cat <<EOF | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: unsafe-pod
  namespace: viralvine
spec:
  containers:
  - name: app
    image: untrusted.registry.com/app:latest  # ❌ Unapproved registry
    securityContext:
      privileged: true                         # ❌ Privileged mode
      runAsRoot: true                          # ❌ Running as root
  # Missing:
  # - resources.limits
  # - resources.requests
EOF

# Error: admission webhook blocked the request
# Message: "Images must be from approved registries..."
```

### Example 6: Policy Audit Mode Testing

```bash
# Generate policy violations and observe in audit logs
kubectl get Events -A --field-selector reason=PolicyViolation

# Check policy report
kubectl get policyreport -A
kubectl describe policyreport -n viralvine

# View violations
kubectl get policyreport -n viralvine -o json | \
  jq '.items[].results[] | select(.result == "fail")'
```

---

## Troubleshooting

### Issue 1: Operator Pod CrashLoopBackOff

**Symptoms**:
```
kubectl get pods -n viralvine
NAME                               READY STATUS
viralvine-operator-5d4f8c6d-xyz    0/1   CrashLoopBackOff
```

**Diagnosis**:
```bash
# Check logs
kubectl logs -n viralvine -l app=viralvine-operator --tail=100

# Common causes:
# - Missing CRD (run: kubectl apply -f crd-viralvinedeployment.yaml)
# - RBAC issues (verify ClusterRole permissions)
# - Helm not found in image
```

**Fix**:
```bash
# Verify CRD exists
kubectl get crd viralvinedeployments.viralvine.io

# Verify RBAC
kubectl auth can-i list deployments \
  --as=system:serviceaccount:viralvine:viralvine-operator

# Restart operator
kubectl rollout restart deployment/viralvine-operator -n viralvine
```

### Issue 2: Kyverno Policies Too Strict (Blocking Legitimate Workloads)

**Symptoms**:
```
error: admission webhook denied the request: validation error: ...
```

**Solution**:

1. **Temporarily switch to audit mode**:
   ```bash
   kubectl patch clusterpolicy require-non-root \
     --type merge \
     -p '{"spec":{"validationFailureAction":"audit"}}'
   ```

2. **Check what's being blocked**:
   ```bash
   kubectl get policyreport -A
   kubectl logs -n kyverno -l app.kubernetes.io/name=kyverno -f \
     | grep "validation error"
   ```

3. **Exclude specific namespaces**:
   ```yaml
   excludeResources:
     namespaces:
     - kyverno
     - kube-system
     - legacy-app-ns  # Add namespace to exclude
   ```

### Issue 3: ViralVineDeployment Stuck in "Creating" Phase

**Diagnosis**:
```bash
# Check operator events
kubectl describe vvd viralvine-prod -n viralvine

# Check Helm release status
helm list -n viralvine
helm status viralvine -n viralvine

# Check resource creation
kubectl get deploy,statefulset,svc -n viralvine
```

**Common Causes**:

1. **Helm values invalid**:
   ```bash
   helm template viralvine ./helm-chart \
     -f values-prod.yaml \
     --validate
   ```

2. **Resource quota exceeded**:
   ```bash
   kubectl describe resourcequota -n viralvine
   ```

3. **PVC not binding**:
   ```bash
   kubectl get pvc -n viralvine
   kubectl describe pvc <pvc-name> -n viralvine
   ```

### Issue 4: Policy Exceptions Needed

**Create policy exception**:
```yaml
apiVersion: kyverno.io/v1
kind: ClusterPolicyException
metadata:
  name: exception-legacy-app
spec:
  exceptions:
  - policyName: require-non-root
    ruleNames:
    - check-runAsNonRoot
  match:
    resources:
      namespaces:
      - legacy-namespace
      selector:
        matchLabels:
          exception: "true"
```

---

## Best Practices

### 1. Policy Strategy

**Start Conservative, Relax Gradually**:

```
Phase 1: Deploy policies in audit mode
         Monitor violations for 1 week
         
Phase 2: Switch critical policies to enforce
         Keep others in audit mode
         
Phase 3: Enforce all policies with exceptions
         Document all exceptions
```

### 2. Operator Configuration

**Environment-Specific Tuning**:

```yaml
dev:
  - Disable autoscaling
  - Reduce replicas to 1
  - Disable backups
  - Enable debug logging

staging:
  - HPA 2-6 replicas
  - Enable daily backups (7-day retention)
  - Normal logging

prod:
  - HPA 3-10 replicas
  - Enable hourly backups (30-day retention)
  - Minimal logging
  - PagerDuty + Slack alerts
```

### 3. Policy Exemptions

**Document all policy exceptions**:

```yaml
# Exception for monitoring namespace
apiVersion: kyverno.io/v1
kind: ClusterPolicyException
metadata:
  name: exception-monitoring
  annotations:
    reason: "Prometheus requires elevated privileges"
    approver: "platform-team"
    expiry: "2025-12-31"
spec:
  exceptions:
  - policyName: disallow-privileged
    ruleNames:
    - check-privileged
  match:
    namespaces:
    - monitoring
```

### 4. Monitoring & Auditing

**Kyverno Policy Metrics**:

```bash
# Query Kyverno metrics (if Prometheus available)
kubectl port-forward -n kyverno svc/kyverno 8888:8888 &

# Metrics to monitor:
# kyverno_policy_execution_duration_seconds
# kyverno_policy_results_total (validation/mutation)
# kyverno_policy_error_total

curl http://localhost:8888/metrics | grep kyverno_policy
```

**Policy Audit Trail**:

```bash
# Check all policy violations
kubectl get policyreport -A -o json | \
  jq -r '.items[] | "\(.metadata.namespace): \(.results[] | select(.result=="fail") | .policy)"'

# Generate compliance report
kubectl get clusterpolicyreport -o json | \
  jq '.items[] | {policy:.metadata.name, violations:.results[].count}'
```

### 5. GitOps Integration

**Recommended Workflow**:

```bash
# 1. Commit CRD and policies to git
git add k8s/operators/
git commit -m "Part of Phase 14.5: Operators + Kyverno"

# 2. Use ArgoCD to deploy
kubectl apply -f - <<EOF
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: viralvine-operators
spec:
  project: default
  source:
    repoURL: https://github.com/your-org/k8s-config
    targetRevision: HEAD
    path: k8s/operators
  destination:
    server: https://kubernetes.default.svc
    namespace: viralvine
  syncPolicy:
    automated:
      prune: true
      selfHeal: true
EOF

# 3. All deployments now declarative and auditable
```

---

## Disaster Recovery

### Scenario 1: Operator Crash/Data Loss

**Recovery Steps**:

```bash
# 1. Redeploy operator controller
kubectl delete deployment viralvine-operator -n viralvine
kubectl apply -f k8s/operators/operator-controller.yaml

# 2. Status is stored in ViralVineDeployment CR (etcd)
# Operator will reconcile to match CR state

# 3. Verify reconciliation
kubectl get vvd -A -w
kubectl get deploy -n viralvine
```

### Scenario 2: Kyverno Policy Lock-Out

**If policies prevent critical operations**:

```bash
# 1. Temporarily disable Kyverno webhook
kubectl patch service kyverno -n kyverno -p '{"spec":{"ports":[null]}}'

# 2. Fix the issue or add exception
kubectl apply -f exception-manifest.yaml

# 3. Re-enable webhook
kubectl rollout restart deployment/kyverno -n kyverno
```

### Scenario 3: CRD Upgrade Compatibility

**Version incompatibility check**:

```bash
# 1. Test new CRD schema in staging
kubectl apply -f new-crd.yaml

# 2. Update existing CRs to match new schema
kubectl get vvd -A -o yaml | \
  sed 's/v1alpha1/v1/g' | \
  kubectl apply -f -

# 3. Verify all CRs valid
kubectl get vvd -A
```

---

## Operator Development (Advanced)

### Prerequisites for Custom Operators

If developing custom operators beyond the stubs provided:

```bash
# 1. Install operator-sdk
curl -L https://github.com/operator-framework/operator-sdk/releases/download/v1.31.0/operator-sdk_linux_amd64 \
  -o /usr/local/bin/operator-sdk
chmod +x /usr/local/bin/operator-sdk

# 2. Scaffold new operator
operator-sdk init --domain viralvine.io --repo github.com/viralvine/operator
operator-sdk create api --group viralvine --version v1alpha1 --kind ViralVineDeployment --resource --controller

# 3. Implement reconciliation logic in controllers/viralvinedeployment_controller.go
```

### Testing Operators

```bash
# Unit tests
go test ./controllers -v

# Integration tests (requires cluster)
operator-sdk test local ./test/e2e --namespace viralvine

# Manual testing
kubectl apply -f config/samples/viralvine_v1alpha1_viralvinedeployment.yaml
```

---

## Summary Table

| Component | Type | Count | Status |
|-----------|------|-------|--------|
| CRD | CustomResourceDefinition | 1 | Ready |
| Operator Controller | Deployment | 1 | Ready |
| Kyverno Policies | ClusterPolicy | 12 | Ready |
| Example CRs | ViralVineDeployment | 3 (dev/staging/prod) | Ready |

## Next Steps

1. **Install Prerequisites**: Kyverno 1.10+, Operator SDK (optional)
2. **Apply Configurations**: Deploy CRD, operator, and policies
3. **Deploy Environments**: Use ViralVineDeployment CRs
4. **Monitor**: Watch Kubernetes events and policy reports
5. **Iterate**: Refine policies based on audit data

---

**Documentation Version**: 1alpha1  
**Last Updated**: 2026-03-18  
**Maintained By**: ViralVine Platform Team
