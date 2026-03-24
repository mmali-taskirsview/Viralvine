# Kubernetes Production Deployment Guide

## Overview

ViralVine is deployed on Kubernetes with comprehensive automation for deployment, monitoring, security, and scaling. This guide covers the complete production deployment pipeline.

**Deployment Stack:**
- Kubernetes 1.27+
- Helm for configuration management
- Prometheus for monitoring
- Cert-Manager for TLS
- NGINX Ingress Controller
- PostgreSQL 16 with replication
- Redis 7 for caching
- Falco for runtime security

---

## 1. Pre-Deployment Setup

### 1.1 Kubernetes Cluster Requirements

```
Minimum Configuration:
  - Nodes: 3 (production: 5+)
  - Node CPU: 4 cores minimum
  - Node RAM: 8GB minimum
  - Total: 12 vCPU, 24GB RAM for 3 nodes

Recommended:
  - 5+ nodes for HA
  - Pod networking: Calico or Flannel
  - Storage classes: 2 (standard, fast-ssd)
  - Cluster autoscaling enabled
```

### 1.2 Storage Classes

```bash
# Create storage classes
kubectl apply -f - <<EOF
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: standard
provisioner: kubernetes.io/aws-ebs  # or your cloud provider
allowVolumeExpansion: true
parameters:
  type: gp3
  iops: 3000
  throughput: 125

---
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast-ssd
provisioner: kubernetes.io/aws-ebs
allowVolumeExpansion: true
parameters:
  type: io1
  iops: 10000
  throughput: 250
EOF
```

### 1.3 Helm Repositories

```bash
# Add required repositories
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo add jetstack https://charts.jetstack.io
helm repo add nginx-stable https://helm.nginx.com/stable
helm repo update
```

---

## 2. Deploying Core Infrastructure

### 2.1 Deploy Certificate Manager

```bash
# Install cert-manager
helm install cert-manager jetstack/cert-manager \
  --namespace cert-manager \
  --create-namespace \
  --set installCRDs=true \
  --version v1.13.0

# Verify installation
kubectl get pods -n cert-manager
```

### 2.2 Deploy NGINX Ingress Controller

```bash
# Install NGINX Ingress
helm install nginx-controller nginx-stable/nginx-ingress \
  --namespace ingress-nginx \
  --create-namespace \
  --set controller.service.type=LoadBalancer \
  --set controller.service.annotations."cloud\.google\.com/load-balancer-type"="External"

# Get LoadBalancer IP
kubectl get svc -n ingress-nginx
```

### 2.3 Deploy Prometheus Stack

```bash
# Install kube-prometheus-stack
helm install prometheus prometheus-community/kube-prometheus-stack \
  --namespace monitoring \
  --create-namespace \
  --values prometheus-values.yaml
```

**prometheus-values.yaml:**
```yaml
prometheus:
  prometheusSpec:
    retention: 30d
    storageSpec:
      volumeClaimTemplate:
        spec:
          storageClassName: standard
          accessModes: ["ReadWriteOnce"]
          resources:
            requests:
              storage: 100Gi

grafana:
  adminPassword: CHANGE_ME
  persistence:
    enabled: true
    size: 10Gi
```

---

## 3. Deploying ViralVine Application

### 3.1 Create Namespace and Secrets

```bash
# Create namespace
kubectl create namespace viralvine

# Create secrets
kubectl create secret generic viralvine-secrets \
  -n viralvine \
  --from-literal=DB_USER=viralvine \
  --from-literal=DB_PASSWORD=$(openssl rand -base64 32) \
  --from-literal=JWT_SECRET=$(openssl rand -base64 32) \
  --from-literal=AWS_ACCESS_KEY_ID=your-key \
  --from-literal=AWS_SECRET_ACCESS_KEY=your-secret
```

### 3.2 Deploy Application Manifests

```bash
# Deploy database and caching layer
kubectl apply -f k8s/manifests/viralvine-database.yaml

# Wait for database to be ready
kubectl wait --for=condition=ready pod \
  -l app=postgres-primary \
  -n viralvine \
  --timeout=300s

# Run database initialization
kubectl get job -n viralvine db-init
```

### 3.3 Deploy Application Services

```bash
# Deploy API and frontend
kubectl apply -f k8s/manifests/viralvine-app.yaml

# Deploy monitoring
kubectl apply -f k8s/manifests/viralvine-monitoring.yaml

# Deploy security policies
kubectl apply -f k8s/manifests/viralvine-security.yaml

# Deploy scaling and load balancing
kubectl apply -f k8s/manifests/viralvine-scaling-lb.yaml

# Deploy backup system
kubectl apply -f k8s/manifests/viralvine-database-backups.yaml
```

### 3.4 Verify Deployment

```bash
# Check all pods are running
kubectl get pods -n viralvine

# Check services
kubectl get svc -n viralvine

# Check ingress
kubectl get ingress -n viralvine

# Check HPA status
kubectl get hpa -n viralvine

# Watch rollout
kubectl rollout status deployment/viralvine-api -n viralvine
```

---

## 4. Health Checks & Readiness

### 4.1 Pod Health Checks

All pods implement three health check types:

**Startup Probe** (container startup validation)
```
Endpoint: /health
Delay: 0s
Frequency: Every 2s
Timeout: 3s
Max Failures: 30 (=60s total)
```

**Readiness Probe** (traffic readiness)
```
Endpoint: /health/ready
Delay: 5s
Frequency: Every 5s
Timeout: 3s
Max Failures: 2
```

**Liveness Probe** (container restart trigger)
```
Endpoint: /health
Delay: 10s
Frequency: Every 10s
Timeout: 5s
Max Failures: 3
```

### 4.2 Verify Health

```bash
# Check pod descriptions
kubectl describe pod <pod-name> -n viralvine

# View health check logs
kubectl logs -f <pod-name> -n viralvine

# Test endpoints manually
kubectl port-forward svc/viralvine-api 3002:3002 -n viralvine
curl http://localhost:3002/health
curl http://localhost:3002/health/ready
```

---

## 5. TLS Certificate Management

### 5.1 Let's Encrypt Integration

Certificates are automatically managed via Cert-Manager:

```bash
# Check certificate status
kubectl get certificates -n viralvine

# Describe certificate for details
kubectl describe certificate viralvine-tls -n viralvine

# Force renewal (if needed)
kubectl delete certificate viralvine-tls -n viralvine
```

Certificates auto-renew 30 days before expiration.

### 5.2 Manual Domain Verification

```bash
# Test HTTPS endpoint
curl -v https://api.viralvine.app/health

# Test certificate chain
openssl s_client -connect api.viralvine.app:443

# Check certificate details
echo | openssl s_client -servername api.viralvine.app -connect api.viralvine.app:443 2>/dev/null | openssl x509 -noout -dates
```

---

## 6. Resource Management

### 6.1 Resource Requests & Limits

**API Pod:**
```
Requests: 500m CPU, 512Mi RAM
Limits: 1000m CPU, 1Gi RAM
```

**Frontend Pod:**
```
Requests: 250m CPU, 256Mi RAM
Limits: 500m CPU, 512Mi RAM
```

**Database:**
```
Requests: 1000m CPU, 2Gi RAM
Limits: 2000m CPU, 4Gi RAM
```

### 6.2 Resource Quota

```bash
# Check namespace quota
kubectl describe resourcequota viralvine-quota -n viralvine

# View current usage
kubectl describe nodes | grep -A 5 "Allocated resources"
```

### 6.3 Scaling Configuration

**Horizontal Pod Autoscaler (HPA):**
- API: 3-10 replicas (CPU > 70%, Memory > 80%)
- Frontend: 2-5 replicas (CPU > 75%, Memory > 85%)

```bash
# Check HPA status
kubectl get hpa -n viralvine
kubectl describe hpa viralvine-api-hpa -n viralvine
```

---

## 7. Monitoring & Observability

### 7.1 Prometheus Dashboards

Access Prometheus:
```bash
kubectl port-forward -n monitoring svc/prometheus-operated 9090:9090
# Browse: http://localhost:9090
```

Key metrics served:
- Request rate (req/sec)
- Response latency (p50, p95, p99)
- Error rate (5xx, 4xx)
- Resource usage (CPU, memory)
- Database connections
- Cache hit rate

### 7.2 Grafana Dashboards

Access Grafana:
```bash
kubectl port-forward -n monitoring svc/prometheus-grafana 3000:80
# Default: admin / (check secret for password)
```

Dashboards provided:
- ViralVine Overview
- API Performance
- Database Health
- Infrastructure Resources
- Kubernetes Cluster

### 7.3 Alerting Rules

Alerts configured for:
- API down or unreachable
- High latency (p95 > 500ms)
- High error rate (>5%)
- Database issues
- Memory/CPU exhaustion
- Disk space low (<10%)

```bash
# View active alerts
kubectl port-forward -n monitoring svc/prometheus-operated 9090:9090
# Browse: http://localhost:9090/alerts
```

---

## 8. Database Backups

### 8.1 Backup Schedule

**Daily Backups:**
- Time: 2 AM UTC
- Type: Full database dump (compressed)
- Retention: 30 days
- Storage: Kubernetes PVC + S3 (optional)

### 8.2 Manual Backup

```bash
kubectl create job --from=cronjob/daily-backup manual-backup-$(date +%s) -n viralvine-backups

# Monitor backup job
kubectl logs -f <backup-pod-name> -n viralvine-backups
```

### 8.3 Restore from Backup

```bash
# List available backups
kubectl exec -it <backup-pod> -n viralvine-backups -- ls -lh /backups/

# Restore from backup
kubectl run restore-job \
  --image=postgres:16-alpine \
  --restart=Never \
  -n viralvine \
  -- pg_restore -h postgres-primary -U viralvine -d viralvine /backups/viralvine_20260318.dump
```

---

## 9. Security Policies

### 9.1 Pod Security

All pods enforce:
- Non-root user (UID 1000)
- Read-only root filesystem (except /tmp, /var/log)
- No privilege escalation
- Network policies (default deny)
- RBAC limitations

### 9.2 Network Policies

**Default:** Deny all ingress/egress  
**Allowed:**
- Ingress from Nginx ingress controller
- Ingress from monitoring namespace
- API ↔ Database (port 5432)
- API ↔ Redis (port 6379)
- Egress for DNS (UDP 53, TCP 53)

### 9.3 RBAC Configuration

ServiceAccount `viralvine-api` limited to:
- Read ConfigMaps
- Read specific secrets
- List services

---

## 10. Observing Deployment Status

### 10.1 Real-time Monitoring

```bash
# Watch pod status
kubectl get pods -n viralvine -w

# Watch events in namespace
kubectl get events -n viralvine --sort-by='.lastTimestamp' -w

# View pod logs
kubectl logs -f deployment/viralvine-api -n viralvine --all-containers=true

# Follow specific container
kubectl logs -f -l app=viralvine-api --tail=50 -n viralvine
```

### 10.2 Debugging

```bash
# Exec into pod
kubectl exec -it <pod-name> -n viralvine -- /bin/sh

# Port forward to service
kubectl port-forward svc/viralvine-api 3002:3002 -n viralvine

# Check pod descriptions
kubectl describe pod <pod-name> -n viralvine

# View previous pod logs (if crashed)
kubectl logs <pod-name> -n viralvine --previous
```

### 10.3 Metrics Query

```bash
# Query via Prometheus API
curl -s 'http://prometheus:9090/api/v1/query' \
  --data-urlencode 'query=rate(http_requests_total[5m])'
```

---

## 11. Upgrade Process

### 11.1 Safe Rolling Update

```bash
# Update image
kubectl set image deployment/viralvine-api \
  api=viralvine/api:v2.0 \
  -n viralvine

# Watch rollout
kubectl rollout status deployment/viralvine-api -n viralvine

# Rollback if needed
kubectl rollout undo deployment/viralvine-api -n viralvine
```

### 11.2 Blue-Green Deployment (safer)

```bash
# Create new deployment (v2-green)
kubectl apply -f manifests/viralvine-app-v2.yaml -n viralvine

# Verify health
kubectl wait --for=condition=ready pod -l version=v2 --timeout=300s

# Switch traffic
kubectl patch service viralvine-api -n viralvine \
  -p '{"spec":{"selector":{"version":"v2"}}}'
```

---

## 12. Disaster Recovery

### 12.1 Cluster Recovery

```bash
# Check cluster status
kubectl get nodes
kubectl top nodes
kubectl describe node <node-name>

# Check component status
kubectl get componentstatuses

# Restore from etcd backup (cloud provider specific)
```

### 12.2 Application Recovery

```bash
# Check pod state
kubectl get pods -n viralvine -o wide

# Restart deployment
kubectl rollout restart deployment/viralvine-api -n viralvine

# Delete and recreate if stuck
kubectl delete pods -n viralvine --all --cascade=background
kubectl apply -f k8s/manifests/viralvine-app.yaml
```

### 12.3 Data Recovery

```bash
# Restore from backup
kubectl create job restore-$(date +%s) \
  --from=cronjob/daily-backup \
  -n viralvine-backups

# Verify data
kubectl exec -it postgres-primary-0 -n viralvine -- \
  psql -U viralvine -d viralvine -c "SELECT COUNT(*) FROM reports;"
```

---

## Deployment Checklist

Before production:

- [ ] Kubernetes cluster 1.27+
- [ ] Storage classes configured
- [ ] Secrets created (DB pass, JWT secret, AWS keys)
- [ ] TLS certificates ready
- [ ] Monitoring stack deployed
- [ ] Backup system tested
- [ ] Network policies verified
- [ ] RBAC policies in place
- [ ] Database migrations run
- [ ] Health checks validated
- [ ] Load test completed (see Phase 12B)
- [ ] Security scan completed

**Deployment Complete! ✅**
