# Kubernetes Deployment Guide for ViralVine

Complete guide for deploying ViralVine to production Kubernetes clusters with high availability, auto-scaling, and monitoring.

## Overview

ViralVine's Kubernetes deployment architecture:

```
┌─────────────────────────────────────────────────────┐
│              Kubernetes Cluster                      │
│                                                      │
│  Namespace: viralvine                               │
│  ├─ Pod Disruption Budgets (ensure availability)   │
│  ├─ Network Policies (zero-trust networking)       │
│  ├─ Resource Quotas (prevent resource exhaustion)  │
│                                                      │
│  Deployments:                                        │
│  ├─ Backend (3 replicas, HPA 3-10)                 │
│  ├─ API (3 replicas, HPA 3-8)                      │
│  ├─ Frontend (2 replicas, HPA 2-5)                 │
│  ├─ Nginx Ingress (2 replicas)                     │
│                                                      │
│  StatefulSets:                                       │
│  ├─ PostgreSQL (1 replica with PVC)                │
│  ├─ Redis (1 replica with PVC)                     │
│                                                      │
│  Services:                                           │
│  ├─ backend-service (ClusterIP)                    │
│  ├─ api-service (ClusterIP)                        │
│  ├─ frontend-service (ClusterIP)                   │
│  ├─ postgres-service (Headless)                    │
│  ├─ redis-service (Headless)                       │
│  ├─ nginx-ingress-service (LoadBalancer)           │
└─────────────────────────────────────────────────────┘
```

## Prerequisites

### Cluster Requirements

- **Kubernetes**: 1.24+ (tested on 1.27+)
- **Nodes**: Minimum 3 nodes (for high availability)
- **Resources**: 
  - CPU: 4+ cores per node
  - Memory: 8GB+ per node
  - Storage: 100GB+ available
- **Container Runtime**: Docker, containerd, or CRI-O
- **Network**: Cluster networking properly configured (CNI plugin)
- **Ingress Controller**: Nginx Ingress or equivalent

### Tools Required

```bash
# Kubernetes CLI
kubectl version --client  # v1.24+

# Package manager (optional, recommended)
helm version            # v3.12+

# Kustomize (optional, for overlays)
kustomize version      # v5.0+
```

### Cloud Provider Setup

**AWS EKS:**
```bash
aws eks create-cluster --name viralvine \
  --version 1.27 \
  --roleArn arn:aws:iam::ACCOUNT:role/eks-service-role \
  --resourcesVpcConfig subnetIds=subnet-xxx,subnet-yyy
```

**Google GKE:**
```bash
gcloud container clusters create viralvine \
  --zone=us-central1-a \
  --num-nodes=3 \
  --machine-type=n1-standard-2
```

**Azure AKS:**
```bash
az aks create --resource-group myResourceGroup \
  --name viralvine \
  --node-count 3 \
  --vm-set-type VirtualMachineScaleSets
```

## File Structure

```
k8s/
├── namespace.yaml          # Namespace, quotas, network policies
├── configmap.yaml          # Environment configuration
├── secrets.yaml            # Secrets template
├── postgres.yaml           # PostgreSQL StatefulSet
├── redis.yaml              # Redis StatefulSet
├── backend.yaml            # Backend Deployment + HPA
├── api.yaml                # Rust API Deployment + HPA
├── frontend.yaml           # Frontend Deployment + HPA
├── ingress.yaml            # Nginx Ingress Controller
├── rbac.yaml               # RBAC (roles, service accounts)
├── monitoring.yaml         # Prometheus monitoring (optional)
└── README.md               # This file
```

## Installation Steps

### 1. Create Namespace and Network Policies

```bash
# Create namespace with RBAC and network policies
kubectl apply -f k8s/namespace.yaml

# Verify namespace created
kubectl get namespace viralvine
```

### 2. Configure Secrets

```bash
# Edit secrets file with production values
vi k8s/secrets.yaml

# Generate JWT_SECRET
JWT_SECRET=$(openssl rand -base64 32)
echo "Generated JWT_SECRET: $JWT_SECRET"

# Generate strong database password
DB_PASSWORD=$(openssl rand -base64 24)
echo "Generated DB_PASSWORD: $DB_PASSWORD"

# Update secrets.yaml with generated values, then:
kubectl apply -f k8s/secrets.yaml

# Verify secrets created
kubectl get secrets -n viralvine
```

### 3. Configure ConfigMaps

```bash
# Apply configuration
kubectl apply -f k8s/configmap.yaml

# Verify ConfigMaps
kubectl get configmaps -n viralvine
```

### 4. Deploy Database and Cache

```bash
# Deploy PostgreSQL
kubectl apply -f k8s/postgres.yaml

# Wait for PostgreSQL to be ready
kubectl wait --for=condition=Ready pod -l component=database -n viralvine --timeout=300s

# Deploy Redis
kubectl apply -f k8s/redis.yaml

# Wait for Redis to be ready
kubectl wait --for=condition=Ready pod -l component=cache -n viralvine --timeout=300s

# Verify stateful sets
kubectl get statefulsets -n viralvine
```

### 5. Set Up RBAC

```bash
# Apply RBAC configuration
kubectl apply -f k8s/rbac.yaml

# Verify service accounts
kubectl get serviceaccounts -n viralvine
kubectl get roles -n viralvine
kubectl get rolebindings -n viralvine
```

### 6. Deploy Application Services

```bash
# Deploy Backend
kubectl apply -f k8s/backend.yaml
kubectl wait --for=condition=Available --timeout=300s deployment/backend -n viralvine

# Deploy Rust API
kubectl apply -f k8s/api.yaml
kubectl wait --for=condition=Available --timeout=300s deployment/api -n viralvine

# Deploy Frontend
kubectl apply -f k8s/frontend.yaml
kubectl wait --for=condition=Available --timeout=300s deployment/frontend -n viralvine

# Verify deployments
kubectl get deployments -n viralvine
```

### 7. Deploy Ingress Controller

```bash
# Deploy Nginx Ingress
kubectl apply -f k8s/ingress.yaml

# Wait for LoadBalancer to get external IP (AWS/GCP/Azure)
kubectl get svc nginx-ingress-service -n viralvine -w

# Note the EXTERNAL-IP, will look like:
# NAME                        TYPE           CLUSTER-IP    EXTERNAL-IP     PORT(S)
# nginx-ingress-service       LoadBalancer   10.0.x.x      52.x.x.x        80:xxx/TCP,443:xxx/TCP
```

### 8. Configure DNS

```bash
# Get LoadBalancer external IP
EXTERNAL_IP=$(kubectl get svc nginx-ingress-service -n viralvine -o jsonpath='{.status.loadBalancer.ingress[0].ip}')

# Create DNS A records pointing to EXTERNAL_IP:
# admin.viralvine.com  A  $EXTERNAL_IP
# api.viralvine.com    A  $EXTERNAL_IP
# app.viralvine.com    A  $EXTERNAL_IP
# www.viralvine.com    A  $EXTERNAL_IP

echo "Point these DNS records to: $EXTERNAL_IP"
```

### 9. Verify Deployment

```bash
# All services running
kubectl get all -n viralvine

# Check pod status
kubectl get pods -n viralvine -o wide

# Check service endpoints
kubectl get endpoints -n viralvine

# Verify persistent volumes
kubectl get pvc -n viralvine

# Test API endpoint
curl https://api.viralvine.com/health
```

## Verification Checklist

After deployment, verify:

- [ ] All pods are Running
- [ ] All Services have endpoints
- [ ] Persistent volumes are Bound
- [ ] HTTP redirects to HTTPS
- [ ] API health checks pass
- [ ] Frontend loads correctly
- [ ] Database is accessible
- [ ] Redis is accessible
- [ ] Metrics are being collected

```bash
# Full verification script
kubectl get all -n viralvine
kubectl get pvc -n viralvine
kubectl get secrets -n viralvine
kubectl get configmaps -n viralvine
```

## Scaling Configuration

### Horizontal Pod Autoscaler (HPA)

Each deployment has HPA configured:

| Service | Min | Max | CPU Threshold | Memory Threshold |
|---------|-----|-----|---------------|------------------|
| Backend | 3 | 10 | 70% | 80% |
| API | 3 | 8 | 75% | 80% |
| Frontend | 2 | 5 | 70% | 80% |

```bash
# Monitor autoscaling
kubectl get hpa -n viralvine -w

# View HPA status
kubectl describe hpa backend-hpa -n viralvine
kubectl describe hpa api-hpa -n viralvine
kubectl describe hpa frontend-hpa -n viralvine
```

### Manual Scaling

```bash
# Scale backend to 5 replicas
kubectl scale deployment backend --replicas=5 -n viralvine

# Verify
kubectl get deployment backend -n viralvine
```

## Updates and Rollouts

### Rolling Update

```bash
# Update backend image
kubectl set image deployment/backend backend=viralvine/backend:v2.0 -n viralvine

# Monitor rollout
kubectl rollout status deployment/backend -n viralvine

# View history
kubectl rollout history deployment/backend -n viralvine
```

### Rollback

```bash
# Rollback to previous version
kubectl rollout undo deployment/backend -n viralvine

# Verify rollback
kubectl rollout status deployment/backend -n viralvine
```

## Monitoring and Logging

### View Logs

```bash
# Backend logs
kubectl logs -f deployment/backend -n viralvine

# API logs
kubectl logs -f deployment/api -n viralvine

# Frontend logs
kubectl logs -f deployment/frontend -n viralvine

# PostgreSQL logs
kubectl logs -f statefulset/postgres -n viralvine

# Redis logs
kubectl logs -f statefulset/redis -n viralvine
```

### Debug Pod

```bash
# Execute command in pod
kubectl exec -it <pod-name> -n viralvine -- /bin/sh

# Get pod details
kubectl describe pod <pod-name> -n viralvine
```

## Backup and Restore

### Database Backup

```bash
# Backup PostgreSQL
kubectl exec -it postgres-0 -n viralvine -- \
  pg_dump -U postgres viralvine > backup.sql

# Backup size
ls -lh backup.sql
```

### Database Restore

```bash
# Restore from backup
kubectl exec -i postgres-0 -n viralvine -- \
  psql -U postgres viralvine < backup.sql
```

### Persistent Volume Snapshots

```bash
# Create volume snapshot (if supported by storage class)
cat << EOF | kubectl apply -f -
apiVersion: snapshot.storage.k8s.io/v1
kind: VolumeSnapshot
metadata:
  name: postgres-snapshot
  namespace: viralvine
spec:
  volumeSnapshotClassName: csi-hostpath-snapclass
  source:
    persistentVolumeClaimName: postgres-storage-postgres-0
EOF
```

## Troubleshooting

### Pods Not Starting

```bash
# Check pod status
kubectl describe pod <pod-name> -n viralvine

# Common issues:
# - ImagePullBackOff: Registry not accessible
# - CrashLoopBackOff: Application error
# - Pending: Insufficient resources or node issues
```

### Insufficient Resources

```bash
# Check node resources
kubectl top nodes

# Check pod resource usage
kubectl top pods -n viralvine

# Check node capacity
kubectl describe nodes
```

### Database Connection Issues

```bash
# Test database connection from pod
kubectl exec -it <backend-pod> -n viralvine -- \
  psql -h postgres-service -U postgres -d viralvine

# Check service DNS
kubectl run -it --rm debug --image=busybox --restart=Never -- \
  nslookup postgres-service.viralvine.svc.cluster.local
```

### Service Discovery Issues

```bash
# Check service endpoints
kubectl get endpoints -n viralvine

# Verify service DNS
kubectl run -it --rm debug --image=nicolaka/netshoot --restart=Never -- \
  nslookup backend-service.viralvine.svc.cluster.local
```

## Production Hardening

### Security Enhancements

```bash
# 1. Enable Pod Security Policy
kubectl apply -f - <<EOF
apiVersion: policy/v1beta1
kind: PodSecurityPolicy
metadata:
  name: restricted
spec:
  privileged: false
  allowPrivilegeEscalation: false
  requiredDropCapabilities:
    - ALL
  volumes:
    - 'configMap'
    - 'emptyDir'
    - 'projected'
    - 'secret'
    - 'downwardAPI'
    - 'persistentVolumeClaim'
  runAsUser:
    rule: 'MustRunAsNonRoot'
  seLinux:
    rule: 'MustRunAs'
  fsGroup:
    rule: 'MustRunAs'
EOF
```

### Resource Limits

Already configured in deployments. Verify:

```bash
# Check resource requests/limits
kubectl get pods -n viralvine -o json | jq '.items[].spec.containers[].resources'
```

### Network Policies

Already configured in namespace.yaml. Verify:

```bash
# Check network policies
kubectl get networkpolicies -n viralvine
```

## Cost Optimization

### Node Optimization

```bash
# Use Node Affinity to optimize node usage
# Already configured in deployments (podAntiAffinity)

# Check pod distribution
kubectl get pods -n viralvine -o wide
```

### Resource Right-Sizing

Review and adjust:

```bash
# Current resource requests
kubectl describe deployment backend -n viralvine | grep -A 10 "Requests"

# Adjust based on actual usage (after monitoring period)
kubectl set resources deployment backend \
  --requests=cpu=200m,memory=256Mi \
  --limits=cpu=400m,memory=512Mi \
  -n viralvine
```

## Related Documentation

- [Kubernetes Documentation](https://kubernetes.io/docs/)
- [PRODUCTION_DEPLOYMENT_CHECKLIST.md](../PRODUCTION_DEPLOYMENT_CHECKLIST.md)
- [DEPLOYMENT_GUIDE.md](../DEPLOYMENT_GUIDE.md)
- [SECURITY_HARDENING_GUIDE.md](../SECURITY_HARDENING_GUIDE.md)
- [LOCAL_DEVELOPMENT_GUIDE.md](../LOCAL_DEVELOPMENT_GUIDE.md)

## Support

For deployment issues:

1. Review troubleshooting section
2. Check logs: `kubectl logs -f <pod>`
3. Check events: `kubectl get events -n viralvine`
4. Check resource usage: `kubectl top pods -n viralvine`
5. Contact DevOps team

---

**Last Updated**: March 2026  
**Kubernetes Version**: 1.27+  
**Status**: Production Ready
