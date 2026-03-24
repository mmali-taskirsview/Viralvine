# ViralVine Deployment Playbooks

## Complete Step-by-Step Guides for All Environments

---

## Table of Contents

1. [Pre-Deployment Checklist](#pre-deployment-checklist)
2. [Development Environment Deployment](#development-environment-deployment)
3. [Staging Environment Deployment](#staging-environment-deployment)
4. [Production Environment Deployment](#production-environment-deployment)
5. [Health Check Procedures](#health-check-procedures)
6. [Rollback Procedures](#rollback-procedures)
7. [Upgrade Procedures](#upgrade-procedures)

---

## Pre-Deployment Checklist

### Prerequisites (All Environments)

**Infrastructure Requirements**:
- [ ] Kubernetes cluster 1.27+ running (test with `kubectl version`)
- [ ] Helm 3.10+ installed (`helm version`)
- [ ] kubectl context configured correctly (`kubectl config current-context`)
- [ ] Network connectivity to Kubernetes API verified
- [ ] Sufficient cluster resources:
  - [ ] Dev: 2+ GB RAM, 500m CPU available
  - [ ] Staging: 8+ GB RAM, 2 CPU available
  - [ ] Prod: 16+ GB RAM, 4 CPU available

**Certificate & Secret Requirements**:
- [ ] TLS certificates prepared (or cert-manager available)
- [ ] Let's Encrypt email configured (for automatic certs)
- [ ] Slack webhook URLs (for monitoring alerts)
- [ ] PagerDuty API key (for prod alerts)
- [ ] Database backup storage location identified (S3 bucket, NFS, etc.)

**DNS Requirements**:
- [ ] Domain names registered or available:
  - [ ] Dev: `dev.viralvine.local` (or your DNS zone)
  - [ ] Staging: `staging.viralvine.app`
  - [ ] Prod: `viralvine.app`, `admin.viralvine.app`, `api.viralvine.app`
- [ ] DNS records will be created/verified during deployment

**Access Requirements**:
- [ ] User has cluster-admin or equivalent permissions
  ```bash
  kubectl auth can-i create namespaces --as=system:serviceaccount:default:default
  ```
- [ ] Container registry credentials (if private images)
- [ ] SSH access to database backup location (if external)

### Pre-Deployment Commands

**Verify Kubernetes Cluster Health**:
```bash
# Check cluster version
kubectl version --short

# Check node status
kubectl get nodes -o wide

# Check API server responsiveness
kubectl cluster-info

# Check default storage class available
kubectl get storageclass
```

**Verify Helm Chart**:
```bash
# Validate Helm chart syntax
helm lint ./k8s/helm

# Dry-run to see what would be deployed
helm template viralvine ./k8s/helm -f values-prod.yaml \
  --namespace viralvine --debug | head -50
```

---

## Development Environment Deployment

### Overview

**Deployment Profile**:
- Single-node compatible
- 1 API + 1 Frontend replica
- No horizontal pod autoscaling
- PostgreSQL with 50Gi storage
- Redis with 10Gi storage
- Prometheus metrics only (no Alertmanager)
- No backups scheduled
- HTTP only (TLS optional)

**Expected Time**: 5-10 minutes
**Resource Usage**: ~2GB RAM, 500m CPU
**Storage**: ~60Gi total

### Step 1: Create Namespace and Secrets

```bash
# Create development namespace
kubectl create namespace viralvine-dev
kubectl label namespace viralvine-dev \
  app=viralvine \
  environment=dev

# Create secrets (adjust values for your environment)
kubectl create secret generic viralvine-secrets \
  --from-literal=postgres-password='dev-password-change-me' \
  --from-literal=redis-password='dev-redis-change-me' \
  --from-literal=jwt-secret='dev-jwt-key-change-me' \
  -n viralvine-dev

# Verify secrets created
kubectl get secrets -n viralvine-dev
```

### Step 2: Deploy Using Helm

```bash
# Add ViralVine to local Helm (if not already present)
# (Assuming chart is in ./k8s/helm directory)

# Deploy with dev values
helm install viralvine ./k8s/helm \
  -n viralvine-dev \
  -f ./k8s/helm/values-dev.yaml \
  --set postgres.password='dev-password-change-me' \
  --set redis.password='dev-redis-change-me' \
  --wait \
  --timeout 5m

# Monitor deployment progress
kubectl get pods -n viralvine-dev -w
```

### Step 3: Verify Deployment

```bash
# Check all pods running
kubectl get pods -n viralvine-dev
# Expected output: All pods in Running state

# Check StatefulSets ready
kubectl get statefulsets -n viralvine-dev
# Expected: replica count matches desired

# Check services created
kubectl get services -n viralvine-dev
# Expected: api, frontend, postgres, redis services

# Verify PVCs bound
kubectl get pvc -n viralvine-dev
# Expected: All in Bound state
```

### Step 4: Health Checks

```bash
# Check API pod logs
kubectl logs -n viralvine-dev deployment/viralvine-api --tail=20

# Check database initialization
kubectl logs -n viralvine-dev job/viralvine-db-init
# Expected: "Database initialized successfully" or similar

# Test API connectivity (port-forward)
kubectl port-forward -n viralvine-dev svc/viralvine-api 3000:3000 &
curl http://localhost:3000/health
# Expected: {"status":"healthy"}
kill %1  # Stop port-forward

# Test database connectivity
kubectl exec -it -n viralvine-dev \
  statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine -c "SELECT version();"
# Expected: PostgreSQL version output
```

### Step 5: Access Application

```bash
# For local development (port-forward)
kubectl port-forward -n viralvine-dev svc/viralvine-api 3000:3000
kubectl port-forward -n viralvine-dev svc/viralvine-frontend 3001:3000

# Access URLs:
# API: http://localhost:3000
# Frontend: http://localhost:3001
```

### Step 6: Post-Deployment Verification

```bash
# Get deployment summary
helm list -n viralvine-dev

# Get release values
helm get values viralvine -n viralvine-dev | head -30

# Get all resources created
kubectl get all -n viralvine-dev

# Monitor resource usage
kubectl top nodes
kubectl top pods -n viralvine-dev
```

---

## Staging Environment Deployment

### Overview

**Deployment Profile**:
- Multi-node deployment (2+ nodes recommended)
- 2 API + 2 Frontend replicas
- Horizontal Pod Autoscaler (HPA): 2-6 API, 2-4 Frontend
- PostgreSQL with 100Gi storage
- Redis with 25Gi storage
- Prometheus + Alertmanager
- Daily backups (7-day retention)
- TLS enabled (self-signed or Let's Encrypt)

**Expected Time**: 10-15 minutes
**Resource Usage**: ~8GB RAM, 2 CPU
**Storage**: ~125Gi total

### Step 1: Create Namespace and Secrets

```bash
# Create staging namespace with labels
kubectl create namespace viralvine-staging
kubectl label namespace viralvine-staging \
  app=viralvine \
  environment=staging

# Create secrets with strong values
kubectl create secret generic viralvine-secrets \
  --from-literal=postgres-password='<STRONG-PASSWORD>' \
  --from-literal=redis-password='<STRONG-PASSWORD>' \
  --from-literal=jwt-secret='<STRONG-JWT-SECRET>' \
  -n viralvine-staging

# Create Slack webhook secret (for alerts)
kubectl create secret generic slack-webhook \
  --from-literal=webhook-url='https://hooks.slack.com/services/YOUR/STAGING/WEBHOOK' \
  -n viralvine-staging
```

### Step 2: Deploy Using Helm

```bash
# Deploy with staging values
helm install viralvine ./k8s/helm \
  -n viralvine-staging \
  -f ./k8s/helm/values-staging.yaml \
  --set ingress.apiDomain='api-staging.viralvine.app' \
  --set ingress.webDomain='staging.viralvine.app' \
  --set ingress.adminDomain='admin-staging.viralvine.app' \
  --set ingress.letsEncryptEmail='ops@viralvine.app' \
  --set alertmanager.slackWebhook='https://hooks.slack.com/services/YOUR/STAGING/WEBHOOK' \
  --wait \
  --timeout 10m

# Monitor deployment
kubectl get pods -n viralvine-staging -w
```

### Step 3: Verify All Components

```bash
# Check pod distribution across nodes
kubectl get pods -n viralvine-staging -o wide

# Verify HPA is active
kubectl get hpa -n viralvine-staging
# Expected: TARGETS showing current CPU/memory usage

# Check ingress created
kubectl get ingress -n viralvine-staging
kubectl describe ingress viralvine-ingress -n viralvine-staging

# Verify cert-manager certificates
kubectl get certificate -n viralvine-staging
kubectl describe certificate viralvine-tls -n viralvine-staging
# Expected: Certificate status = Ready, OK

# Check backup CronJob scheduled
kubectl get cronjob -n viralvine-staging
```

### Step 4: DNS Configuration

```bash
# Get Ingress IP/hostname
kubectl get ingress -n viralvine-staging api-ingress -o jsonpath='{.status.loadBalancer.ingress[0]}'

# Create DNS records pointing to ingress IP:
# api-staging.viralvine.app    -> <INGRESS-IP>
# staging.viralvine.app        -> <INGRESS-IP>
# admin-staging.viralvine.app  -> <INGRESS-IP>

# Verify DNS resolution (after 1-2 minutes)
nslookup api-staging.viralvine.app
```

### Step 5: Health Checks

```bash
# Wait for certificate to be ready
kubectl wait --for=condition=ready certificate/viralvine-tls \
  -n viralvine-staging \
  --timeout=60s

# Test HTTPS endpoints
curl https://api-staging.viralvine.app/health
curl https://staging.viralvine.app/health

# Check Prometheus metrics endpoint
kubectl port-forward -n viralvine-staging svc/prometheus 9090:9090 &
curl http://localhost:9090/api/v1/query?query=up
kill %1

# Verify backups configured
kubectl get cronjob -n viralvine-staging -o jsonpath='{.items[*].spec.schedule}'
# Expected: "0 2 * * *" (2 AM UTC daily)
```

### Step 6: Monitoring Setup

```bash
# Verify Alertmanager configuration
kubectl get configmap -n viralvine-staging alertmanager-config -o yaml

# Test alert routing (view Alertmanager UI)
kubectl port-forward -n viralvine-staging svc/alertmanager 9093:9093 &
# Access http://localhost:9093
kill %1

# Verify Prometheus scrape targets
kubectl port-forward -n viralvine-staging svc/prometheus 9090:9090 &
# Access http://localhost:9090/targets
# Expected: All targets showing "UP"
kill %1
```

---

## Production Environment Deployment

### Overview

**Deployment Profile**:
- Multi-node HA deployment (3+ nodes minimum, 5+ recommended)
- 3 API + 3 Frontend replicas (base)
- Horizontal Pod Autoscaler (HPA): 3-10 API, 3-5 Frontend
- PostgreSQL with 200Gi storage + replication
- Redis with 50Gi storage + AOF persistence
- Prometheus + Alertmanager with Slack + PagerDuty
- Hourly database backups (30-day retention)
- TLS enabled (Let's Encrypt with auto-renewal)
- Network policies enabled (zero-trust networking)
- RBAC full enforcement
- Audit logging enabled

**Expected Time**: 20-30 minutes
**Resource Usage**: ~16GB RAM, 4 CPU
**Storage**: ~250Gi+ total

### ⚠️ Pre-Production Checklist

```bash
# CRITICAL: Run all checks before proceeding

# 1. Cluster capacity
kubectl top nodes
# Ensure 16GB+ available RAM per node, 4+ CPUs per node

# 2. Storage capacity
kubectl get storageclass
kubectl get pv
# Ensure 250Gi+ storage available

# 3. Network capacity
kubectl get networkpolicies -A
# Verify network policies don't block traffic

# 4. RBAC permissions
kubectl auth can-i create namespaces
kubectl auth can-i create clusterroles
# Must return "yes"

# 5. Backup destination accessible
# Test write to S3 / NFS mount

# 6. DNS zones prepared
# Run: nslookup viralvine.app (should not resolve yet)

# 7. TLS email verified
# Ensure ops@viralvine.app is valid and monitored
```

### Step 1: Create Production Namespace with RBAC

```bash
# Create namespace
kubectl create namespace viralvine
kubectl label namespace viralvine \
  app=viralvine \
  environment=prod \
  pod-security=restricted

# Create service accounts
kubectl create serviceaccount viralvine-api -n viralvine
kubectl create serviceaccount viralvine-frontend -n viralvine
kubectl create serviceaccount viralvine-db -n viralvine

# Create network policy (deny all by default)
kubectl apply -f - <<EOF
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: viralvine
spec:
  podSelector: {}
  policyTypes:
  - Ingress
  - Egress
EOF

# Create secrets with production-strength values
# Use a secret management system (Vault, AWS Secrets Manager, etc.)
kubectl create secret generic viralvine-secrets \
  --from-literal=postgres-password="$(openssl rand -base64 32)" \
  --from-literal=redis-password="$(openssl rand -base64 32)" \
  --from-literal=jwt-secret="$(openssl rand -base64 64)" \
  -n viralvine

# Create monitoring secrets
kubectl create secret generic monitoring-secrets \
  --from-literal=slack-webhook='https://hooks.slack.com/services/YOUR/PROD/WEBHOOK' \
  --from-literal=pagerduty-key='YOUR_PAGERDUTY_KEY' \
  -n viralvine
```

### Step 2: Configure External Backup Storage

```bash
# For S3 backups:
kubectl create secret generic s3-backup-credentials \
  --from-literal=access-key='YOUR_AWS_ACCESS_KEY' \
  --from-literal=secret-key='YOUR_AWS_SECRET_KEY' \
  --from-literal=bucket='viralvine-backups-prod' \
  --from-literal=region='us-east-1' \
  -n viralvine

# For NFS backups:
kubectl apply -f - <<EOF
apiVersion: v1
kind: PersistentVolume
metadata:
  name: backup-nfs
spec:
  storageClassName: manual
  capacity:
    storage: 1Ti
  accessModes:
    - ReadWriteOnce
  nfs:
    server: nfs-server.example.com
    path: "/exports/viralvine-backups"
EOF
```

### Step 3: Deploy Production Stack

```bash
# Deploy with production values
helm install viralvine ./k8s/helm \
  -n viralvine \
  -f ./k8s/helm/values-prod.yaml \
  --set ingress.apiDomain='api.viralvine.app' \
  --set ingress.webDomain='viralvine.app' \
  --set ingress.adminDomain='admin.viralvine.app' \
  --set ingress.letsEncryptEmail='ops@viralvine.app' \
  --set postgres.storage='200Gi' \
  --set redis.storage='50Gi' \
  --set alertmanager.slackWebhook='...' \
  --set alertmanager.pagerdutyKey='...' \
  --wait \
  --timeout 15m

# Monitor deployment with detailed progress
kubectl rollout status deployment/viralvine-api -n viralvine -w
kubectl rollout status deployment/viralvine-frontend -n viralvine -w
kubectl rollout status statefulset/viralvine-postgres -n viralvine -w
kubectl rollout status statefulset/viralvine-redis -n viralvine -w
```

### Step 4: Verify All Resources

```bash
# Verify all pods running
kubectl get pods -n viralvine
# Expected: All pods Running (except jobs which may be Completed)

# Verify pod distribution (anti-affinity)
kubectl get pods -n viralvine -o wide
# Expected: Pods spread across multiple nodes

# Verify replicas
kubectl get deploy,statefulset -n viralvine
# API: Desired=3, Current=3, Ready=3
# Frontend: Desired=3, Current=3, Ready=3

# Verify persistent volumes bound
kubectl get pvc -n viralvine
# Expected: database, redis, backup PVCs all Bound

# Verify ingress configured
kubectl get ingress -n viralvine
# Expected: 3 hosts configured (api, web, admin)

# Verify certificates issued
kubectl get certificate -n viralvine
# Expected: All certificates Ready=True

# Verify HPA active
kubectl get hpa -n viralvine
# Expected: TARGETS showing <70% (no scaling yet)

# Verify network policies
kubectl get networkpolicies -n viralvine
# Expected: 6+ policies (deny-all, allow-ingress, allow-dns, etc.)

# Check RBAC roles
kubectl get role,rolebinding -n viralvine
```

### Step 5: Final DNS Configuration

```bash
# Get actual ingress endpoint
INGRESS_IP=$(kubectl get ingress -n viralvine api-ingress \
  -o jsonpath='{.status.loadBalancer.ingress[0].ip}')

echo "Point these DNS records to: $INGRESS_IP"

# Create DNS records:
# viralvine.app                -> A record -> $INGRESS_IP
# www.viralvine.app            -> CNAME     -> viralvine.app
# api.viralvine.app            -> A record -> $INGRESS_IP
# admin.viralvine.app          -> A record -> $INGRESS_IP
# *.viralvine.app (wildcard)   -> A record -> $INGRESS_IP

# Verify DNS resolution (wait 5-10 minutes for propagation)
for domain in viralvine.app api.viralvine.app admin.viralvine.app; do
  echo "Testing $domain..."
  nslookup $domain
done
```

### Step 6: TLS Certificate Verification

```bash
# Wait for certificates to be issued
kubectl wait --for=condition=ready certificate \
  -l app=viralvine \
  -n viralvine \
  --timeout=300s

# Verify current certificates
kubectl get certificate -n viralvine -o wide

# View certificate details
kubectl describe certificate viralvine-tls -n viralvine

# Check cert-manager logs
kubectl logs -n cert-manager -l app.kubernetes.io/name=cert-manager --tail=20
```

### Step 7: Comprehensive Health Checks

```bash
# 1. Test HTTPS endpoints
curl -v https://api.viralvine.app/health
curl -v https://viralvine.app/health

# 2. Load balancer health
for i in {1..5}; do
  curl -s https://api.viralvine.app/health | jq '.instance'
done
# Expected: Instance IDs vary (round-robin working)

# 3. Database replication status
kubectl exec -it -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -c "SELECT client_addr, state FROM pg_stat_replication;"
# Expected: Replica connections showing sync status

# 4. Redis cluster status
kubectl exec -it -n viralvine statefulset/viralvine-redis-0 \
  -- redis-cli INFO replication
# Expected: role:master, connected_slaves:1+

# 5. Prometheus targets
kubectl port-forward -n viralvine svc/prometheus 9090:9090 &
curl http://localhost:9090/api/v1/query?query=up
kill %1
# Expected: All targets returning 1 (up)

# 6. Alert routing
kubectl port-forward -n viralvine svc/alertmanager 9093:9093 &
# Visit http://localhost:9093
# Check routing tree includes slack + pagerduty
kill %1

# 7. Backup configuration
kubectl get cronjob -n viralvine
kubectl describe cronjob database-backup -n viralvine
```

### Step 8: Production Deployment Report

```bash
# Generate deployment summary
cat <<EOF > deployment-report.txt
=== PRODUCTION DEPLOYMENT REPORT ===
Timestamp: $(date)
Cluster: $(kubectl config current-context)
Namespace: viralvine

RESOURCES:
$(kubectl get all -n viralvine)

STORAGE:
$(kubectl get pvc -n viralvine)

INGRESS:
$(kubectl get ingress -n viralvine -o wide)

CERTIFICATES:
$(kubectl get certificate -n viralvine)

HPA STATUS:
$(kubectl get hpa -n viralvine)

RESOURCE USAGE:
$(kubectl top pods -n viralvine | head -10)

EVENTS (Last 20):
$(kubectl get events -n viralvine --sort-by='.lastTimestamp' | tail -20)
EOF

# Save for records
cat deployment-report.txt
```

---

## Health Check Procedures

### Daily Health Checks

**Run every morning or every 4 hours in production:**

```bash
#!/bin/bash
# Daily health check script

NAMESPACE=${1:-viralvine}
ENVIRONMENT=${2:-prod}

echo "=== VIRALVINE HEALTH CHECK ($ENVIRONMENT) ==="
echo "Time: $(date)"
echo ""

# 1. Pod Status
echo "1. POD STATUS:"
kubectl get pods -n $NAMESPACE | grep -v NAME
UNHEALTHY=$(kubectl get pods -n $NAMESPACE --field-selector=status.phase!=Running | wc -l)
if [ $UNHEALTHY -gt 1 ]; then
  echo "⚠️  WARNING: $((UNHEALTHY-1)) pods not running"
fi

# 2. Service Status
echo -e "\n2. SERVICE STATUS:"
kubectl get svc -n $NAMESPACE

# 3. Database Connectivity
echo -e "\n3. DATABASE CONNECTIVITY:"
kubectl exec -n $NAMESPACE statefulset/viralvine-postgres-0 \
  -- pg_isready -U postgres
echo "Connections: $(kubectl exec -n $NAMESPACE statefulset/viralvine-postgres-0 \
  -- psql -U postgres -t -c "SELECT count(*) FROM pg_stat_activity;")"

# 4. Redis Connectivity
echo -e "\n4. REDIS CONNECTIVITY:"
kubectl exec -n $NAMESPACE statefulset/viralvine-redis-0 \
  -- redis-cli PING
echo "Memory: $(kubectl exec -n $NAMESPACE statefulset/viralvine-redis-0 \
  -- redis-cli INFO memory | grep used_memory_human)"

# 5. API Readiness
echo -e "\n5. API READINESS:"
kubectl exec -n $NAMESPACE deployment/viralvine-api \
  -c api -- curl -s http://localhost:3000/health | jq '.' || echo "API not responding"

# 6. Resource Usage
echo -e "\n6. RESOURCE USAGE:"
kubectl top pods -n $NAMESPACE 2>/dev/null | head -5 || echo "Metrics not available"

# 7. Recent Errors
echo -e "\n7. RECENT ERRORS (across namespace):"
kubectl logs -n $NAMESPACE --all-containers=true --tail=50 | grep -i error | tail -5 || echo "No errors found"

# 8. Disk Usage
echo -e "\n8. DISK USAGE:"
kubectl get pvc -n $NAMESPACE

echo -e "\n=== HEALTH CHECK COMPLETE ==="
```

**Running health checks**:

```bash
chmod +x health-check.sh
./health-check.sh viralvine-dev dev
./health-check.sh viralvine-staging staging
./health-check.sh viralvine prod
```

---

## Rollback Procedures

### Scenario 1: Rollback Recent Helm Release

**When**: Deployment fails or introduces critical bugs
**Time to Execute**: 2-5 minutes

```bash
# 1. Check Helm release history
helm history viralvine -n viralvine
# Output shows all previous versions

# 2. Identify last stable release (usually -1)
PREVIOUS_RELEASE=$(helm history viralvine -n viralvine | tail -2 | head -1 | awk '{print $1}')

# 3. Rollback to previous release
helm rollback viralvine $PREVIOUS_RELEASE -n viralvine --wait

# 4. Monitor rollback progress
kubectl rollout status deployment/viralvine-api -n viralvine -w

# 5. Verify API is responding
kubectl port-forward -n viralvine svc/viralvine-api 3000:3000 &
curl http://localhost:3000/health
kill %1

# 6. Confirm database integrity
kubectl exec -it -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine -c "SELECT COUNT(*) FROM reports;"

echo "Rollback complete. Previous version restored."
```

### Scenario 2: Rollback Failed Database Migration

**When**: Database is incompatible with new code
**Time to Execute**: 5-15 minutes

```bash
# 1. Check latest backup
kubectl get cronjob -n viralvine database-backup -o jsonpath='{.status.lastScheduleTime}'

# 2. Verify backup exists
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- ls -lah /var/lib/postgresql/backup/ | tail -5

# 3. Stop applications (scale to 0)
kubectl scale deployment viralvine-api --replicas=0 -n viralvine
kubectl scale deployment viralvine-frontend --replicas=0 -n viralvine
echo "Applications stopped. Database is locked."

# 4. Restore from backup
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- bash -c 'cd /var/lib/postgresql && pg_restore -U postgres -d viralvine backup/latest.dump'

# 5. Verify database integrity
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- psql -U postgres -d viralvine -c "SELECT * FROM schema_migrations ORDER BY version DESC LIMIT 5;"

# 6. Restart applications
kubectl scale deployment viralvine-api --replicas=3 -n viralvine
kubectl scale deployment viralvine-frontend --replicas=3 -n viralvine
kubectl rollout status deployment/viralvine-api -n viralvine -w

echo "Database restored and applications restarted."
```

### Scenario 3: Emergency Pod Eviction

**When**: Pod is stuck/unresponsive
**Time to Execute**: < 1 minute

```bash
# 1. Identify stuck pod
kubectl get pods -n viralvine | grep -v Running

# 2. Force delete (if terminating > 5 minutes)
kubectl delete pod <POD-NAME> -n viralvine --grace-period=0 --force

# 3. Pod automatically recreated by deployment
kubectl rollout status deployment/viralvine-api -n viralvine -w

# 4. Verify new pod healthy
kubectl logs -n viralvine deployment/viralvine-api --tail=20
```

---

## Upgrade Procedures

### Blue-Green Upgrade Strategy

**When**: Upgrading to new version
**Time to Execute**: 10-20 minutes (depends on pod startup time)
**Risk**: Low (can instantly rollback)

```bash
# 1. Deploy new version to separate installation
helm install viralvine-blue ./k8s/helm \
  -n viralvine-blue \
  -f values-prod.yaml \
  --set api.image='viralvine/api:v1.1.0' \
  --wait --timeout 10m

# 2. Run smoke tests against blue deployment
kubectl run -it --rm smoke-test \
  --image=curlimages/curl \
  --restart=Never \
  -n viralvine-blue \
  -- curl http://viralvine-api:3000/health

# 3. If successful, update ingress to point to blue
kubectl patch ingress api-ingress -n viralvine \
  --type merge \
  -p '{"spec":{"rules":[{"http":{"paths":[{"backend":{"service":{"name":"viralvine-blue-api"}}}]}}]}}'

# 4. Monitor for errors (1-2 minutes)
for i in {1..10}; do
  curl https://api.viralvine.app/health 2>/dev/null | jq '.status'
  sleep 10
done

# 5. If successful, clean up green deployment
helm uninstall viralvine -n viralvine  # Old version
helm rename viralvine-blue viralvine -n viralvine  # Blue becomes green

# 6. If failed, revert ingress immediately
kubectl patch ingress api-ingress -n viralvine \
  --type merge \
  -p '{"spec":{"rules":[{"http":{"paths":[{"backend":{"service":{"name":"viralvine-api"}}}]}}]}}'
```

### Canary Upgrade Strategy

**When**: Risk-averse, want to test with subset of traffic
**Time to Execute**: 30-60 minutes
**Risk**: Very low

```bash
# 1. Deploy new version with 0 replicas
helm install viralvine-canary ./k8s/helm \
  -n viralvine \
  --set api.replicas=0 \
  --set api.image='viralvine/api:v1.1.0'

# 2. Scale canary up to 1 replica
kubectl scale deployment viralvine-canary-api --replicas=1 -n viralvine

# 3. Use canary ingress weights (requires Flagger or similar)
# Or manually route 10% traffic to canary

# 4. Monitor canary metrics for 10 minutes
kubectl logs -n viralvine deployment/viralvine-canary-api -f --all-containers=true

# 5. If successful, gradually scale canary up
for i in 2 3 4 5; do
  kubectl scale deployment viralvine-canary-api --replicas=$i -n viralvine
  sleep 5m  # Wait 5 minutes between scaling
  # Check error rates with: kubectl top pods -n viralvine
done

# 6. Scale down old version
kubectl scale deployment viralvine-api --replicas=0 -n viralvine

# 7. Finalize upgrade
helm uninstall viralvine-canary -n viralvine  # Remove canary
helm upgrade viralvine ./k8s/helm -n viralvine --set api.image='viralvine/api:v1.1.0'
```

---

## Emergency Procedures

### Complete Namespace Recovery

**When**: Namespace is corrupted/unusable
**Time to Execute**: 30 minutes (plus backup restore time)
**Data Loss Risk**: Only if no backups

```bash
# 1. Stop all traffic (scale to 0)
kubectl scale deployment --all --replicas=0 -n viralvine

# 2. Wait for pods to terminate
kubectl wait --for=delete pod --all -n viralvine --timeout=300s

# 3. Delete namespace
kubectl delete namespace viralvine

# 4. Wait for namespace deletion
kubectl wait --for=delete ns/viralvine --timeout=60s

# 5. Redeploy fresh
kubectl create namespace viralvine
helm install viralvine ./k8s/helm -n viralvine -f values-prod.yaml --wait

# 6. Restore database from backup
kubectl cp backup-file.dump viralvine/viralvine-postgres-0:/tmp/
kubectl exec -n viralvine statefulset/viralvine-postgres-0 \
  -- pg_restore -U postgres -d viralvine /tmp/backup-file.dump

# 7. Verify restored state
kubectl logs -n viralvine deployment/viralvine-api --tail=20
```

---

**Last Updated**: 2026-03-18  
**Maintainer**: ViralVine Platform Team  
**Version**: 1.0.0
