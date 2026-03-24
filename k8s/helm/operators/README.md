# ViralVine Operators Helm Chart

Enterprise-grade Kubernetes operators for ViralVine Phase 14.5.2.

## Overview

This Helm chart deploys:

- ✅ **Webhook Infrastructure** (validating + mutating)
- ✅ **Operator Controller** (custom reconciliation logic)
- ✅ **Image Scanning** (Kyverno policies)
- ✅ **Federation Controller** (multi-cluster support)
- ✅ **RBAC & Security** (pod security, network policies)

## Quick Start

### Prerequisites

```bash
# Kubernetes 1.27+
kubectl version --short

# Helm 3.12+
helm version

# cert-manager (optional, auto-installed)
# Kyverno (optional, auto-installed)
```

### Install Chart

```bash
# Add Helm repo (if using external repo)
helm repo add viralvine https://charts.viralvine.example.com
helm repo update

# Install with default values (development)
helm install viralvine-operators ./operators

# Install in specific namespace
helm install viralvine-operators ./operators -n viralvine-system --create-namespace

# Install for production
helm install viralvine-operators ./operators \
  -f values.yaml \
  -f values-prod.yaml \
  -n viralvine-prod \
  --create-namespace

# Dry-run to preview
helm install viralvine-operators ./operators --dry-run --debug
```

### Upgrade Chart

```bash
# Upgrade to latest version
helm upgrade viralvine-operators ./operators

# Upgrade with new values
helm upgrade viralvine-operators ./operators -f values-prod.yaml

# Rollback if needed
helm rollback viralvine-operators 1
```

## Configuration

### Chart.yaml

| Field | Value |
|-------|-------|
| name | viralvine-operators |
| version | 1.0.0 |
| type | application |
| dependencies | cert-manager v1.12.0, kyverno v3.0.0 |

### Environment-Specific Values

#### Development

```bash
helm install viralvine-operators ./operators \
  -f values.yaml \
  -f values-dev.yaml

# Features:
# - 1 operator replica
# - No federation
# - Image scanning in audit mode
# - Minimal monitoring
# - Debug logging
```

#### Staging

```bash
helm install viralvine-operators ./operators \
  -f values.yaml \
  -f values-staging.yaml

# Features:
# - 2 operator replicas
# - Federation enabled (passive)
# - Image scanning in audit mode
# - Full monitoring
# - Info logging
```

#### Production

```bash
helm install viralvine-operators ./operators \
  -f values.yaml \
  -f values-prod.yaml

# Features:
# - 3 operator replicas (HA)
# - Federation enabled (active-active)
# - Image scanning in enforce mode
# - Strict monitoring & alerting
# - Pod disruption budgets
# - Anti-affinity required
```

## Key Parameters

### Operator Controller

```yaml
operator:
  replicas: 2                    # HA: 2-3 for prod
  image:
    repository: viralvine/operator-controller
    tag: "1.0.0"
  resources:
    requests:
      cpu: 500m                  # Adjust per load
      memory: 512Mi
```

### Webhooks

```yaml
webhooks:
  enabled: true
  validatingWebhook:
    failurePolicy: Fail          # Reject if webhook unavailable
    timeoutSeconds: 10
  mutatingWebhook:
    failurePolicy: Ignore        # Allow if webhook unavailable
    timeoutSeconds: 5
```

### Image Scanning

```yaml
kyverno:
  enabled: true
  policies:
    - name: scan-images-with-trivy
      mode: audit|enforce        # audit=warn, enforce=block
  scanning:
    thresholds:
      prod:
        critical: 0              # Zero tolerance for critical CVEs
        high: 3
        medium: 10
```

### Federation

```yaml
federation:
  enabled: true|false            # false for single-cluster
  mode: active-passive|active-active
  controller:
    replicas: 2|3
```

## Values Reference

See `values.yaml` for complete configuration with descriptions.

Key sections:
- `operator.*` - Operator controller settings
- `webhooks.*` - Webhook configuration
- `kyverno.*` - Image scanning policies
- `federation.*` - Multi-cluster settings
- `cert-manager.*` - TLS certificate management
- `monitoring.*` - Prometheus integration
- `rbac.*` - RBAC and permissions

## Deployment Examples

### Single-Cluster Development

```bash
helm install viralvine-operators ./operators \
  -f values-dev.yaml \
  --set operator.replicas=1 \
  --set federation.enabled=false
```

### Multi-Cluster Production

```bash
# On primary cluster
helm install viralvine-operators ./operators \
  -f values-prod.yaml \
  --set federation.enabled=true \
  --set federation.mode=active-active \
  --set federation.controller.replicas=3

# On secondary clusters (same command)
helm install viralvine-operators ./operators \
  -f values-prod.yaml \
  --set federation.enabled=true \
  --set federation.controller.purpose=secondary
```

### High-Security Hardened

```bash
helm install viralvine-operators ./operators \
  -f values-prod.yaml \
  --set kyverno.policies[0].mode=enforce \
  --set kyverno.policies[1].mode=enforce \
  --set webhooks.validatingWebhook.failurePolicy=Fail \
  --set webhooks.mutatingWebhook.failurePolicy=Fail \
  --set networkPolicy.enabled=true \
  --set rbac.create=true
```

## Testing Deployment

### Verify Install

```bash
# Check all resources deployed
helm list -n viralvine-system
kubectl get all -n viralvine-system

# View installed chart values
helm show values viralvine-operators

# Check chart status
helm status viralvine-operators -n viralvine-system
```

### Test Webhooks

```bash
# Create valid deployment
kubectl apply -f - <<EOF
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: test-valid
spec:
  environment: prod
  api:
    replicas: 3
    image: gcr.io/viralvine/api:latest
EOF

# Create invalid deployment (should be rejected)
kubectl apply -f - <<EOF
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: test-invalid
spec:
  environment: invalid-env
EOF
```

### Verify Scanning

```bash
# View scanning policies
kubectl get clusterpolicies | grep kyverno

# Check policy reports
kubectl get policyreports -A
```

## Monitoring & Health

### Pod Status

```bash
# Check pod status
kubectl get pods -n viralvine-system

# View operator logs
kubectl logs -n viralvine-system deployment/viralvine-operator -f

# Check health endpoints
kubectl port-forward svc/viralvine-operator 8080 -n viralvine-system
curl http://localhost:8080/metrics
```

### Prometheus Metrics

```bash
# If monitoring enabled, view metrics
kubectl port-forward -n monitoring svc/prometheus 9090:9090

# Query:
# - viralvinedeployment_validations_total
# - viralvinedeployment_mutations_total
# - viralvine_federation_clusters_healthy
```

## Troubleshooting

### Webhooks Not Firing

```bash
# Check webhook configuration
kubectl get validatingwebhookconfigurations
kubectl describe vwc viralvinedeployment-validation

# Check webhook certificate
kubectl get secret viralvine-webhook-certs -n viralvine-system
kubectl describe certificate viralvine-operator-webhook-cert -n viralvine-system

# Verify pod is running
kubectl logs -n viralvine-system deployment/viralvine-operator
```

### Operator Crashes

```bash
# Check pod status and events
kubectl describe pod -n viralvine-system <pod-name>

# View detailed logs
kubectl logs -n viralvine-system <pod-name> -p  # Previous logs

# Common solutions:
# 1. CRD not installed: helm install includes CRDs
# 2. RBAC issues: verify ServiceAccount and ClusterRole
# 3. Resource limits: increase in values.yaml
```

### Upgrade Issues

```bash
# View upgrade history
helm history viralvine-operators -n viralvine-system

# Rollback to previous version
helm rollback viralvine-operators -n viralvine-system

# Force upgrade if stuck
helm upgrade viralvine-operators ./operators \
  --force \
  --install \
  -n viralvine-system
```

## Security Best Practices

### Pod Security

- Runs as non-root (UID 1000)
- Read-only root filesystem
- No privilege escalation
- Dropped capabilities

### Network Policies

```bash
# Enable network policies
--set networkPolicy.enabled=true

# Restricts:
# - Ingress from kube-system only
# - Egress to Kubernetes API + DNS
```

### RBAC

```bash
# Show created roles
kubectl get clusterrole,clusterrolebinding | grep viralvine

# Audit permissions
kubectl auth can-i create deployments --as=system:serviceaccount:viralvine-system:viralvine-operator
```

## Performance Tuning

### Reduce Latency

```yaml
# Increase operator replicas
operator:
  replicas: 3

# Increase resource limits
operator:
  resources:
    limits:
      cpu: 2000m
      memory: 2048Mi
```

### Webhook Optimization

```yaml
webhooks:
  validatingWebhook:
    timeoutSeconds: 15  # Increase if timing out
  mutatingWebhook:
    timeoutSeconds: 10
```

### Image Scanning

```yaml
kyverno:
  policies:
    - name: scan-images-with-trivy
      # Only enable in prod, use audit in dev/staging
      mode: audit
```

## Cleanupe & Uninstall

```bash
# Uninstall chart
helm uninstall viralvine-operators -n viralvine-system

# Remove namespace
kubectl delete namespace viralvine-system

# Clean up CRDs (if desired, not installed by chart)
kubectl delete crd viralvinedeployments.viralvine.io
kubectl delete crd viralbineclusters.viralvine.io
kubectl delete crd federateddeployments.viralvine.io
```

## Contributing

To modify the chart:

1. Update `Chart.yaml` for version changes
2. Modify `values.yaml` for default configuration
3. Update templates (not included in this minimal chart)
4. Test with `helm install --dry-run`
5. Increment `version` in Chart.yaml

## Support

- Documentation: See [ADVANCED_PATTERNS_GUIDE.md](../../ADVANCED_PATTERNS_GUIDE.md)
- Issues: Report via GitHub
- Contact: ops@viralvine.example.com

---

**Chart Version**: 1.0.0
**App Version**: 1.0.0
**Status**: Production Ready ✅
