# ViralVine Helm Chart

Complete, production-ready Helm chart for deploying ViralVine platform to Kubernetes.

## Overview

This Helm chart provides parameterized Kubernetes manifests for the complete ViralVine stack:
- **API Service** (Rust): 3-10 replicas with autoscaling
- **Frontend** (Next.js): 2-5 replicas with autoscaling
- **PostgreSQL**: Stateful database with replication support
- **Redis**: Caching layer with AOF persistence
- **Prometheus**: Metrics collection and monitoring
- **Alertmanager**: Alert routing and notifications

## Prerequisites

- Kubernetes 1.27+
- Helm 3.10+
- 4+ CPU cores and 8GB RAM (per environment)
- Container runtime (Docker, containerd, etc.)

### Required Helm Dependencies

Install before deploying:

```bash
# Add Helm repositories
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo add jetstack https://charts.jetstack.io
helm repo update

# Install cert-manager (for TLS certificates)
helm install cert-manager jetstack/cert-manager \
  --namespace cert-manager \
  --create-namespace \
  --set installCRDs=true

# Optional: Install Prometheus Operator
helm install kube-prometheus prometheus-community/kube-prometheus-stack \
  --namespace monitoring \
  --create-namespace
```

## Directory Structure

```
k8s/helm/
├── Chart.yaml                 # Chart metadata
├── values.yaml               # Default values (production baseline)
├── values-dev.yaml           # Development overrides
├── values-staging.yaml       # Staging overrides
├── values-prod.yaml          # Production overrides
├── templates/
│   ├── app.yaml             # API & Frontend deployments
│   ├── database.yaml        # PostgreSQL StatefulSet
│   ├── redis.yaml          # Redis StatefulSet
│   ├── monitoring.yaml      # Prometheus & Alertmanager
│   ├── security.yaml        # RBAC, NetworkPolicies
│   ├── backup.yaml         # Backup CronJobs
│   └── ingress.yaml        # Ingress & TLS
└── README.md               # This file
```

## Installation

### 1. Development Environment

```bash
# Install chart
helm install viralvine ./viralvine \
  -f viralvine/values-dev.yaml \
  --namespace viralvine \
  --create-namespace

# Verify deployment
kubectl get pods -n viralvine
kubectl get svc -n viralvine
```

**Access:**
```bash
# API (port-forward)
kubectl port-forward -n viralvine svc/viralvine-api 3002:3002

# Frontend (port-forward)
kubectl port-forward -n viralvine svc/viralvine-web 3000:3000

# Prometheus
kubectl port-forward -n viralvine svc/prometheus 9090:9090
```

**Cleanup:**
```bash
helm uninstall viralvine -n viralvine
```

### 2. Staging Environment

```bash
# Create namespace
kubectl create namespace viralvine-staging

# Install chart
helm install viralvine ./viralvine \
  -f viralvine/values-staging.yaml \
  --namespace viralvine-staging

# Verify
kubectl get all -n viralvine-staging
kubectl describe ingress -n viralvine-staging
```

**Access:**
```
https://api-staging.viralvine.app
https://staging.viralvine.app
```

### 3. Production Environment

```bash
# Create namespace
kubectl create namespace viralvine
kubectl label namespace viralvine pod-security.kubernetes.io/enforce=restricted

# Pre-create secrets
kubectl create secret generic viralvine-secrets \
  --from-literal=DATABASE_URL='postgresql://user:pass@db-host:5432/viralvine_db' \
  --from-literal=JWT_SECRET_KEY='<32-byte-random-key>' \
  --from-literal=AWS_ACCESS_KEY_ID='<aws-key>' \
  --from-literal=AWS_SECRET_ACCESS_KEY='<aws-secret>' \
  --from-literal=ADMIN_EMAIL='admin@viralvine.app' \
  --from-literal=ADMIN_PASSWORD='<strong-random-password>' \
  -n viralvine

# Install chart
helm install viralvine ./viralvine \
  -f viralvine/values-prod.yaml \
  --namespace viralvine \
  --set api.image.tag=v1.0.0 \
  --set frontend.image.tag=v1.0.0

# Verify all components
kubectl get pods -n viralvine
kubectl get pvc -n viralvine
kubectl get ingress -n viralvine
```

## Configuration

### Environment-Specific Values

Each environment has dedicated values file:

| File | Purpose | Use Case |
|------|---------|----------|
| `values.yaml` | Base configuration | Production defaults |
| `values-dev.yaml` | Development overrides | Local development, debugging |
| `values-staging.yaml` | Staging overrides | Pre-production testing |
| `values-prod.yaml` | Production overrides | Live production deployment |

### Key Configuration Parameters

#### API Service

```yaml
api:
  replicaCount: 3              # Number of replicas
  image:
    tag: v1.0.0                # Image tag to deploy
  resources:
    requests:
      cpu: 500m                # Minimum CPU
      memory: 512Mi            # Minimum memory
    limits:
      cpu: 1000m               # Maximum CPU
      memory: 1Gi              # Maximum memory
  
  autoscaling:
    enabled: true
    minReplicas: 3
    maxReplicas: 10
    targetCPUUtilizationPercentage: 70
    targetMemoryUtilizationPercentage: 80
  
  env:
    RUST_LOG: "info"           # Logging level
    DATABASE_POOL_SIZE: "15"   # DB connections per pod
    JWT_EXPIRY_HOURS: "24"     # Token lifetime
```

#### Database

```yaml
database:
  persistence:
    size: 200Gi                # Storage size
    storageClass: "standard"   # Storage class name
  
  config:
    sharedBuffers: "4GB"       # PostgreSQL memory
    maxConnections: "100"      # Max DB connections
  
  backup:
    enabled: true
    schedule: "0 2 * * *"      # Cron schedule (2 AM UTC)
    retention: 30              # Days to retain backups
    s3Enabled: true            # Enable S3 uploads
    s3Bucket: "viralvine-backups-prod"
```

#### Security

```yaml
security:
  networkPolicies:
    enabled: true              # Default-deny network policies
  
  rbac:
    create: true               # Create RBAC resources
  
  resourceQuota:
    enabled: true
    cpu: "20"                  # Namespace CPU quota
    memory: "40Gi"             # Namespace memory quota
```

### Custom Values Example

```bash
# Override specific values on command line
helm install viralvine ./viralvine \
  -f values-prod.yaml \
  --set api.replicaCount=5 \
  --set database.persistence.size=500Gi \
  --set global.domain=mycompany.viralvine.app \
  --namespace viralvine
```

## Upgrading

### Update Chart Version

```bash
# Update to new chart version
helm upgrade viralvine ./viralvine \
  -f values-prod.yaml \
  --namespace viralvine

# Verify upgrade
kubectl rollout status deployment/viralvine-api -n viralvine
kubectl rollout status deployment/viralvine-web -n viralvine
```

### Zero-Downtime Updates

The chart includes settings for graceful rolling updates:

```yaml
api:
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxUnavailable: 0        # Ensure no downtime
      maxSurge: 1              # One extra pod during update

  lifecycle:
    preStop:
      exec:
        command: ["sleep", "15"]  # 15s graceful shutdown
```

### Blue-Green Deployment

For critical updates, use separate installations:

```bash
# Deploy new version as "blue"
helm install viralvine-blue ./viralvine \
  -f values-prod.yaml \
  --set global.releaseName=blue \
  --namespace viralvine

# Switch traffic to blue using Ingress update
kubectl patch ingress viralvine-ingress \
  -p '{"spec":{"rules":[{"backend":{"serviceName":"viralvine-api-blue"}}]}}' \
  -n viralvine

# Remove old "green" release
helm uninstall viralvine-green -n viralvine
```

## Monitoring & Observability

### Prometheus

Access Prometheus dashboard:

```bash
# Port forward
kubectl port-forward -n viralvine svc/prometheus 9090:9090

# URL: http://localhost:9090
```

View available metrics:
```bash
# Query all scraped metrics
# In Prometheus UI: query `{job="viralvine-api"}`
```

### Alerting

Alerts are configured in `alertmanager` config:

```yaml
alertmanager:
  config:
    slackEnabled: true
    slackChannel: "#critical-alerts"
    pagerdutyEnabled: true
```

View active alerts:

```bash
# Alertmanager UI
kubectl port-forward -n viralvine svc/alertmanager 9093:9093

# Or query alerts
kubectl logs -n viralvine -l app=alertmanager
```

### Logs

View application logs:

```bash
# API logs
kubectl logs -n viralvine -l app=viralvine-api --tail=100 -f

# Frontend logs
kubectl logs -n viralvine -l app=viralvine-web --tail=100 -f

# Database logs
kubectl logs -n viralvine -l app=viralvine-db --tail=50
```

## Backup & Recovery

### Manual Backup

```bash
# Trigger backup job immediately
kubectl create job --from=cronjob/viralvine-daily-backup backup-manual -n viralvine

# Check backup status
kubectl logs job/backup-manual -n viralvine
```

### Restore from Backup

```bash
# List available backups
kubectl exec -it statefulset/viralvine-db -n viralvine -- \
  ls -lah /backups/

# Restore specific backup
kubectl exec -it statefulset/viralvine-db -n viralvine -- \
  pg_restore -d viralvine_db /backups/backup-2026-03-18.dump
```

## Troubleshooting

### Pod Not Starting

```bash
# Check pod status
kubectl describe pod <pod-name> -n viralvine

# Check logs
kubectl logs <pod-name> -n viralvine

# Check events
kubectl get events -n viralvine
```

### Database Connection Issues

```bash
# Test database connectivity
kubectl run -it --rm debug --image=postgres:16 --restart=Never -n viralvine -- \
  psql -h viralvine-db -U viralvine_user -c "SELECT 1"
```

### Resource Exhaustion

```bash
# Check resource usage
kubectl top nodes
kubectl top pods -n viralvine

# Check resource quotas
kubectl describe resourcequota -n viralvine
```

### High Memory Usage

```bash
# Check memory limits and usage
kubectl top pods -n viralvine --containers

# If Redis or DB exceeding limits, increase in values file:
redis:
  persistence:
    size: 100Gi  # Increase from 50Gi
  
database:
  persistence:
    size: 500Gi  # Increase from 200Gi
```

## Performance Tuning

### Database Performance

```yaml
# In values.yaml - increase connection pool
database:
  config:
    sharedBuffers: "8GB"       # Increase from 4GB
    effectiveCacheSize: "24GB" # Increase from 12GB
```

Then upgrade:
```bash
helm upgrade viralvine ./viralvine -f values-prod.yaml -n viralvine
```

### API Performance

```yaml
# Increase replicas
api:
  replicaCount: 5              # Increase from 3
```

### Caching Performance

```yaml
# Increase Redis memory
redis:
  config:
    maxmemory: "2gb"           # Increase from 1gb
```

## Security Best Practices

- [ ] Use specific image tags (never `latest`)
- [ ] Enable all security policies
- [ ] Regularly rotate secrets
- [ ] Enable audit logging
- [ ] Use private container registries
- [ ] Implement RBAC with least privilege
- [ ] Enable network policies
- [ ] Use TLS for all communications

## Uninstall

```bash
# Remove release
helm uninstall viralvine -n viralvine

# Delete namespace (caution: deletes all resources)
kubectl delete namespace viralvine
```

## Advanced Topics

### Adding Custom Environment Variables

```bash
# Create custom values file
cat > values-custom.yaml <<EOF
api:
  env:
    CUSTOM_VAR: "custom_value"
    ANOTHER_VAR: "another_value"
EOF

# Deploy with custom values
helm install viralvine ./viralvine \
  -f values-prod.yaml \
  -f values-custom.yaml \
  -n viralvine
```

### Multi-Tenancy

Deploy multiple isolated instances:

```bash
# Tenant 1
helm install viralvine-tenant1 ./viralvine \
  -f values-prod.yaml \
  --set global.namespace=viralvine-tenant1 \
  --namespace viralvine-tenant1 \
  --create-namespace

# Tenant 2
helm install viralvine-tenant2 ./viralvine \
  -f values-prod.yaml \
  --set global.namespace=viralvine-tenant2 \
  --namespace viralvine-tenant2 \
  --create-namespace
```

### GitOps Integration (ArgoCD)

```yaml
# argocd-application.yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: viralvine
  namespace: argocd
spec:
  project: default
  source:
    repoURL: https://github.com/viralvine/helm-charts
    targetRevision: main
    path: viralvine
    helm:
      valuesFiles:
        - values-prod.yaml
  destination:
    server: https://kubernetes.default.svc
    namespace: viralvine
  syncPolicy:
    automated:
      prune: true
      selfHeal: true
```

## Support

- **Documentation:** [docs.viralvine.app](https://docs.viralvine.app)
- **Issues:** [github.com/viralvine/platform/issues](https://github.com/viralvine/platform/issues)
- **Slack Channel:** #platform-helm

## License

Apache 2.0
