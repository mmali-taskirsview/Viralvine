# Phase 14.5.2 - Deployment to Production Guide

## Quick Start

Deploy Phase 14.5.2 (Advanced Patterns) to your Kubernetes cluster in 5 minutes:

```bash
# 1. Run pre-flight checks
.\scripts\preflight-checks.ps1 -Cluster my-cluster

# 2. Deploy components (with dry-run to preview)
.\scripts\deploy-phase-14.5.2.ps1 -Phase all -DryRun

# 3. Execute deployment
.\scripts\deploy-phase-14.5.2.ps1 -Phase all -Namespace viralvine-prod

# 4. Monitor health
.\scripts\validate-phase-14.5.2.ps1 -Monitor
```

---

## Pre-Deployment Checklist

### 1. Cluster Requirements

- [x] Kubernetes 1.27+ (`kubectl version`)
- [x] 3+ worker nodes for HA
- [x] 32+ total CPU cores
- [x] 128+ Gi total memory
- [x] 1000+ Gi persistent storage
- [x] Internet connectivity (pull images from registries)

### 2. Access & Permissions

```bash
# Verify kubectl access
kubectl cluster-info

# Check RBAC permissions
kubectl auth can-i create deployments -n viralvine-system
kubectl auth can-i create clusterrolebindings
kubectl auth can-i create customresourcedefinitions
```

**Required permissions** (run as cluster admin):
- Create/manage namespaces
- Create ClusterRoleBindings
- Create CustomResourceDefinitions
- Create ValidatingWebhookConfigurations
- Create MutatingWebhookConfigurations

### 3. Prerequisite Software

```bash
# Verify installed locally (optional, cluster pulls images)
kubectl version --short      # >= 1.27
docker version               # >= 20.10
helm version                 # >= 3.12
```

---

## Step-by-Step Deployment

### Phase 1: Pre-Flight Checks

```bash
cd d:\product\viralvine

# Run comprehensive validation
.\scripts\preflight-checks.ps1 -Cluster my-context -Namespace viralvine-prod

# Expected output:
# ✓ Checks Passed: 18/18
# ✓ Pre-flight check PASSED - Cluster is ready for deployment
```

**What it checks**:
✅ Kubernetes connectivity and version
✅ Required APIs (webhooks, RBAC, CRDs)
✅ Namespaces and service accounts
✅ cert-manager availability
✅ Kyverno installation
✅ Ingress controller
✅ Storage classes
✅ Node resources (CPU/memory)
✅ RBAC permissions
✅ Monitoring stack
✅ Pod security
✅ Network connectivity
✅ DNS/CoreDNS

**If checks fail**:

| Issue | Solution |
|-------|----------|
| K8s version < 1.27 | Upgrade cluster to 1.27+ |
| Only 1-2 nodes | Add worker nodes for HA |
| Low resources | Scale up node types or add nodes |
| No storage classes | Create default storage class |
| Cannot create resources | Ask cluster admin for RBAC permissions |

### Phase 2: Plan Deployment

```bash
# Preview what will be deployed (dry-run)
.\scripts\deploy-phase-14.5.2.ps1 -Phase all -DryRun

# Expected output:
# === 1. PRE-FLIGHT CHECKS ===
# [DRY-RUN] ...
# === 2. CREATING NAMESPACES ===
# [DRY-RUN] Would create namespace: viralvine-system
# === 3A. DEPLOYING WEBHOOK INFRASTRUCTURE ===
# [DRY-RUN] Would apply webhook configuration...
# === 3B. DEPLOYING CUSTOM OPERATOR CONTROLLER ===
# [DRY-RUN] Would build viralvine/operator-controller:1.0.0
# === 3C. DEPLOYING IMAGE SCANNING POLICIES ===
# [DRY-RUN] Would apply image scanning policies...
# === 3D. DEPLOYING MULTI-CLUSTER FEDERATION ===
# [DRY-RUN] Would apply federation setup...
```

**Understand the deployment plan**:
- Webhook configurations: Enable request validation/mutation
- Operator controller: Advanced reconciliation logic
- Image scanning: Vulnerability detection (Kyverno + Trivy)
- Federation: Multi-cluster support

### Phase 3: Deploy Components

```bash
# Deploy all Phase 14.5.2 components
.\scripts\deploy-phase-14.5.2.ps1 -Phase all -Namespace viralvine-prod

# Or deploy individually:
.\scripts\deploy-phase-14.5.2.ps1 -Phase webhooks       # Only webhooks
.\scripts\deploy-phase-14.5.2.ps1 -Phase controller     # Only operator
.\scripts\deploy-phase-14.5.2.ps1 -Phase scanning       # Only image scanning
.\scripts\deploy-phase-14.5.2.ps1 -Phase federation     # Only federation
```

**What gets deployed**:

1. **Namespaces**
   - `viralvine-system`: Webhooks, operator, federation controller
   - `viralvine-federation`: Federation configuration and CRDs
   - `cert-manager`: TLS certificate management (if needed)
   - `kyverno`: Policy engine (if needed)

2. **Webhooks** (600+ lines YAML)
   - ValidatingWebhookConfiguration: Enforce business logic
   - MutatingWebhookConfiguration: Inject environment defaults
   - TLS certificate (auto-managed by cert-manager)
   - RBAC for webhook service account

3. **Operator Controller** (500+ lines Go)
   - Custom validation rules (8 checks per deployment)
   - Mutation rules (environment-based defaults)
   - Approved registry whitelist
   - Health check endpoints

4. **Image Scanning** (400+ lines YAML)
   - Kyverno policies for vulnerability scanning
   - Trivy scanner integration
   - Cosign signature verification
   - Environment-specific thresholds

5. **Federation** (600+ lines YAML)
   - ViralVineCluster CRD (multi-cluster registration)
   - FederatedDeployment CRD (cross-cluster deployments)
   - Federation controller deployment (HA with 2 replicas)
   - ServiceMonitor for Prometheus metrics

**Deployment timeline**:
- PreFlight checks: 1-2 min
- Namespace creation: <1 min
- Webhook setup: 2-3 min (includes cert-manager if needed)
- Operator build: 3-5 min (skipped if using pre-built)
- Image scanning: 1-2 min
- Federation setup: 2-3 min
- **Total: 10-16 minutes**

### Phase 4: Verify Deployment

```bash
# Check all components deployed successfully
.\scripts\validate-phase-14.5.2.ps1

# Expected output:
# ╔════════════════════════════════════════════════════════════════╗
# ║     ViralVine Phase 14.5.2 - Health Check & Validation         ║
# ╚════════════════════════════════════════════════════════════════╝
#
# 📡 Webhook Infrastructure
# Validating Webhook                       [PASS] Rules: 1
# Mutating Webhook                         [PASS] Rules: 1
# Webhook Latency Test                     [PASS] 234ms
# Webhook TLS Certificate                  [PASS] Configured
#
# 🎮 Operator Controller
# Operator Deployment                      [PASS] 2/2 ready
# Operator Pods Running                    [PASS] 2 pods
# Operator CPU Usage                       [PASS] 2000m configured
# Operator Memory Usage                    [PASS] 2048Mi configured
#
# 🔍 Image Scanning Policies
# Scanning Policies Deployed               [PASS] 7 policies active
#
# 🌍 Multi-Cluster Federation
# Federation Members                       [PASS] Not configured (optional)
# Federation Controller                    [PASS] 2/2 ready
#
# ✓ Health check complete
```

### Phase 5: Manual Verification

```bash
# 1. Check webhooks are registered
kubectl get validatingwebhookconfigurations
kubectl get mutatingwebhookconfigurations

# 2. Check operator controller
kubectl get deployment -n viralvine-system
kubectl logs -n viralvine-system deployment/viralvine-operator -f

# 3. Check image scanning policies
kubectl get clusterpolicies | grep scan

# 4. Check federation controller (if enabled)
kubectl get deployment -n viralvine-system viralvine-federation-controller
kubectl get viralbineclusters -n viralvine-federation

# 5. Test webhooks with sample deployment
kubectl apply -f k8s/operators/example-viralvinedeployments.yaml -n viralvine-prod

# 6. Check sample deployments
kubectl get viralvinedeployments -n viralvine-prod
kubectl describe viralvinedeployment viralvine-prod -n viralvine-prod
```

---

## Testing the Deployment

### Test 1: Webhook Validation

**Test: Valid deployment accepted**
```bash
kubectl apply -f - <<'EOF'
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: test-valid
  namespace: viralvine-prod
spec:
  environment: prod
  api:
    replicas: 3
    image: gcr.io/viralvine/api:latest
EOF

# Expected: Deployment created successfully
```

**Test: Invalid environment rejected**
```bash
kubectl apply -f - <<'EOF'
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: test-invalid
  namespace: viralvine-prod
spec:
  environment: invalid-env
  api:
    replicas: 1
EOF

# Expected: Error - invalid environment
```

### Test 2: Webhook Mutation

**Test: Defaults injected**
```bash
# Create minimal deployment
kubectl apply -f - <<'EOF'
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: test-mutation
  namespace: viralvine-prod
spec:
  environment: prod
  api:
    replicas: 0
EOF

# Check actual object
kubectl get viralvinedeployment test-mutation -n viralvine-prod -o yaml

# Expected mutations:
# - api.replicas: 0 → 3
# - scaling.enabled: true
# - scaling.apiMinReplicas: 3
# - scaling.apiMaxReplicas: 10
# - database.backupEnabled: true
```

### Test 3: Image Scanning

**Test: Vulnerable image blocked (prod)**
```bash
# This should be blocked in prod (but audit mode in dev/staging)
kubectl run test-vulnerable --image=node:10.0.0 -n viralvine-prod

# Expected in prod: Pod rejected
# Expected in dev: Pod created (audit mode)
```

### Test 4: Federation (if configured)

```bash
# Register member cluster
kubectl apply -f - <<'EOF'
apiVersion: viralvine.io/v1
kind: ViralVineCluster
metadata:
  name: us-west-primary
  namespace: viralvine-federation
spec:
  name: us-west-primary
  region: us-west-1
  purpose: primary
EOF

# Deploy globally
kubectl apply -f - <<'EOF'
apiVersion: viralvine.io/v1
kind: FederatedDeployment
metadata:
  name: global-app
  namespace: viralvine-federation
spec:
  template:
    kind: ViralVineDeployment
    spec:
      environment: prod
      api:
        replicas: 3
  placement:
    clusters: [us-west-primary]
EOF
```

---

## Monitoring Deployment

### Continuous Health Monitoring (30s intervals)

```bash
# Watch health checks in real-time
.\scripts\validate-phase-14.5.2.ps1 -Monitor

# Ctrl+C to stop
```

### View Component Logs

```bash
# Watch webhook logs
kubectl logs -n viralvine-system deployment/viralvine-operator -f

# Watch federation controller logs
kubectl logs -n viralvine-system deployment/viralvine-federation-controller -f

# Watch Kyverno policy enforcement
kubectl logs -n kyverno deployment/kyverno -f
```

### Check Events

```bash
# View recent events
kubectl get events -n viralvine-system --sort-by='.lastTimestamp'

# Watch events in real-time
kubectl get events -n viralvine-system -w
```

---

## Troubleshooting

### Issue: Webhooks Not Firing

**Problem**: Invalid deployments are not rejected

**Diagnosis**:
```bash
# Check webhook configuration
kubectl get validatingwebhookconfigurations
kubectl describe vwc viralvinedeployment-validation

# Check webhook certificate
kubectl get secret viralvine-webhook-certs -n viralvine-system
kubectl get certificate -n viralvine-system
```

**Solution**:
```bash
# 1. Label namespace to enable webhooks
kubectl label namespace viralvine-prod viralvine.io/webhook-enabled=true

# 2. Check webhook pod is running
kubectl get pods -n viralvine-system -l app=viralvine-operator

# 3. If pod is crashing, check logs
kubectl logs -n viralvine-system deployment/viralvine-operator
```

### Issue: Operator Controller Crashes

**Problem**: `viralvine-operator` pods in CrashLoopBackOff

**Diagnosis**:
```bash
# Check pod status
kubectl describe pod -n viralvine-system deployment/viralvine-operator

# Check logs for error
kubectl logs -n viralvine-system deployment/viralvine-operator
```

**Common causes & solutions**:
| Cause | Solution |
|-------|----------|
| Image pull failure | Check image registry credentials |
| RBAC permission denied | Verify ClusterRole is applied |
| Resource limits | Increase pod resource limits |
| CRD not found | Apply CRD before controller |

### Issue: Image Scanning Too Strict

**Problem**: All images blocked even benign ones

**Diagnosis**:
```bash
# Check scanning policies
kubectl get clusterpolicies | grep scan
kubectl describe clusterpolicy scan-images-with-trivy
```

**Solution** (for dev/staging):
```bash
# Switch to audit mode
kubectl patch clusterpolicy scan-images-with-trivy \
  -p '{"spec":{"validationFailureAction":"audit"}}'

# Or create exception
kubectl apply -f - <<'EOF'
apiVersion: kyverno.io/v1alpha1
kind: PolicyException
metadata:
  name: dev-exception
spec:
  exceptions:
    - policyName: scan-images-with-trivy
      ruleNames: [scan-image-with-trivy]
  namespaceSelector:
    matchLabels:
      environment: dev
EOF
```

### Issue: Federation Sync Not Working

**Problem**: FederatedDeployment created but not syncing to clusters

**Diagnosis**:
```bash
# Check federation controller
kubectl logs -n viralvine-system deployment/viralvine-federation-controller

# Check cluster registration
kubectl get viralbineclusters -n viralvine-federation

# Verify kubeconfig secret
kubectl get secret -n viralvine-federation | grep kubeconfig
```

**Solution**:
```bash
# 1. Verify kubeconfig is valid
kubectl get secret cluster-kubeconfig -n viralvine-federation \
  -o jsonpath='{.data.kubeconfig}' | base64 -d > /tmp/kc
kubectl cluster-info --kubeconfig /tmp/kc

# 2. Restart federation controller
kubectl rollout restart deployment/viralvine-federation-controller \
  -n viralvine-system
```

---

## Post-Deployment Steps

### 1. Create Sample Deployments

```bash
# Deploy to dev environment
kubectl apply -f k8s/operators/example-viralvinedeployments.yaml -n viralvine-dev

# Verify deployments
kubectl get viralvinedeployments -A
```

### 2. Configure Monitoring

```bash
# Create ServiceMonitor for Prometheus
kubectl apply -f - <<'EOF'
apiVersion: monitoring.coreos.com/v1
kind: ServiceMonitor
metadata:
  name: viralvine-phase-14.5.2
  namespace: monitoring
spec:
  selector:
    matchLabels:
      app: viralvine-operator
  endpoints:
  - interval: 30s
    path: /metrics
EOF
```

### 3. Set Up Alerts

Configure Prometheus alerts for:
- Webhook validation failures
- Operator reconciliation errors  
- Image scanning rejections
- Federation sync failures
- Certificate expiration

### 4. Enable RBAC for Users

```bash
# Create role for developers
kubectl apply -f - <<'EOF'
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: viralvine-deployer
  namespace: viralvine-prod
rules:
  - apiGroups: ["viralvine.io"]
    resources: ["viralvinedeployments"]
    verbs: ["get", "list", "create", "update", "patch"]
EOF
```

### 5. Document for Team

- [ ] Train team on webhook validation rules
- [ ] Document approved image registries
- [ ] Create runbook for image scanning failures
- [ ] Document federation failover procedures
- [ ] Set up on-call rotation

---

## Rollback Procedure

If deployment fails or issues occur:

### Option 1: Rollback Individual Components

```bash
# Rollback operator to previous version
kubectl rollout undo deployment/viralvine-operator -n viralvine-system

# Rollback webhooks
kubectl delete validatingwebhookconfigurations viralvinedeployment-validation
kubectl delete mutatingwebhookconfigurations viralvinedeployment-mutation

# Rollback image scanning policies
kubectl delete clusterpolicies --selector=app=viralvine-scanning
```

### Option 2: Disable Webhooks Temporarily

```bash
# If webhooks are causing issues, disable them
kubectl delete validatingwebhookconfigurations viralvinedeployment-validation

# Then investigate and re-apply after fixes
```

### Option 3: Clean Uninstall

```bash
# Remove all Phase 14.5.2 components
kubectl delete ns viralvine-federation
kubectl delete validatingwebhookconfigurations viralvinedeployment-validation
kubectl delete mutatingwebhookconfigurations viralvinedeployment-mutation
kubectl delete clusterpolicies --selector=app=viralvine-scanning

# Then redeploy with fixes
```

---

## Performance Tuning

### 1. Webhook Optimization

Reduce webhook latency:
```bash
# Increase webhook timeout if needed
kubectl patch validatingwebhookconfigurations viralvinedeployment-validation \
  -p '{"webhooks[0].timeoutSeconds":15}'

# Add webhook failure policy
# failurePolicy: Fail (reject on timeout) - more secure
# failurePolicy: Ignore (allow on timeout) - more lenient
```

### 2. Operator Scaling

For high-volume deployments:
```bash
# Increase operator replicas
kubectl scale deployment/viralvine-operator \
  --replicas=3 -n viralvine-system

# Increase resource limits
kubectl set resources deployment/viralvine-operator \
  --limits=cpu=2,memory=2Gi \
  -n viralvine-system
```

### 3. Image Scanning Optimization

For faster scanning:
```bash
# Enable local image cache
# Reduce timeout for registry access
# Use cached scan results when possible
```

---

## Production Checklist

Before going production:

- [ ] Pre-flight checks passed
- [ ] All Phase 14.5.2 components deployed
- [ ] Health checks green
- [ ] Webhooks firing correctly
- [ ] Image scanning enforced (prod) / audit (dev)
- [ ] Federation clusters registered (if configured)
- [ ] Monitoring and alerting set up
- [ ] RBAC configured for team
- [ ] Sample deployments working
- [ ] Runbooks documented
- [ ] Rollback procedure tested
- [ ] Training completed
- [ ] Security audit passed

---

## Quick Command Reference

```bash
# Essential commands
kubectl get all -n viralvine-system              # View all resources
kubectl logs -n viralvine-system -f deployment/viralvine-operator  # Watch logs
kubectl describe pod -n viralvine-system <pod>   # Get pod details
kubectl edit viralvinedeployment <name>          # Edit deployment
kubectl apply -f <file>                           # Deploy
kubectl delete -f <file>                          # Remove
kubectl get events -n viralvine-system -w         # Watch events

# Webhook testing
kubectl apply -f k8s/operators/example-viralvinedeployments.yaml

# Health monitoring
.\scripts\validate-phase-14.5.2.ps1 -Monitor

# Federation
kubectl get viralbineclusters -n viralvine-federation
kubectl describe federateddeployment <name> -n viralvine-federation
```

---

**Phase 14.5.2 Deployment Complete!** ✅

Your ViralVine cluster now has enterprise-grade webhook validation, custom operator control, image scanning, and multi-cluster federation. Ready for production use.
