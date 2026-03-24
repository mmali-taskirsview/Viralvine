# Phase 10: Security Infrastructure & Network Hardening

**Complete Guide to ViralVine Security Architecture**

---

## Overview

Security is built into every layer of the platform:

✅ **Network Segmentation** - Strict network policies control all traffic  
✅ **Role-Based Access Control** - Fine-grained RBAC for all users  
✅ **TLS Encryption** - All traffic encrypted in transit  
✅ **Secrets Management** - Secure credential storage  
✅ **Pod Security** - Containers can't run with privilege  
✅ **Rate Limiting** - DDoS protection at ingress  
✅ **Audit Logging** - All actions logged for compliance  
✅ **Secret Scanning** - Credentials never stored in code  

---

## Architecture

### Network Segmentation

```
┌─────────────────────────────────────────────┐
│         Internet (Untrusted)                │
└────────────────┬────────────────────────────┘
                 │
        ┌────────▼────────┐ (TLS 443)
        │  Ingress/Proxy  │
        │  (Nginx)        │
        │                 │
        │ - Rate Limiting │
        │ - TLS Term      │
        │ - DDoS Protect  │
        └────────┬────────┘
                 │
        ┌────────▼────────────────────┐
        │  Kubernetes Service Mesh    │ (NetworkPolicy)
        │                             │
        │ ┌──────────────────────┐   │
        │ │  Frontend (Web)      │   │ (Allow from Ingress only)
        │ │  Backend API         │   │
        │ │  Rust API            │   │
        │ └─────────┬────────────┘   │
        │           │ (Can't talk to DB directly)
        │ ┌─────────▼────────────────┐ │
        │ │  Data Layer (Private)    │ │ (No external access)
        │ │  - PostgreSQL            │ │
        │ │  - Redis                 │ │
        │ └──────────────────────────┘ │
        │                             │
        │ ┌──────────────────────────┐ │
        │ │  Workers Namespace       │ │ (Isolated)
        │ │  (Job Processors)        │ │
        │ └──────────────────────────┘ │
        │                             │
        └─────────────────────────────┘

Legend:
- Blue Box = Network boundary (NetworkPolicy)
- Traffic inside = Allowed (authenticated pods)
- Arrow = Network flow (controlled by policy)
```

### Network Policies Applied

| Policy | From | To | Action | Purpose |
|--------|------|-----|--------|---------|
| `default-deny-ingress` | Any | Any | ❌ DENY | Default: Deny all incoming |
| `allow-ingress-to-*` | Ingress | Web/API | ✅ ALLOW | Public traffic route |
| `backend-to-postgres` | Backend | Database | ✅ ALLOW | App layer ↔ Data layer |
| `api-to-redis` | Rust API | Redis | ✅ ALLOW | Cache access |
| `workers-to-backend` | Workers | Both Namespaces | ✅ ALLOW | Job processing |
| `allow-dns-egress` | All Pods | DNS (kube-system) | ✅ ALLOW | Service discovery |
| `allow-external-apis` | Backend/API | External IPs | ✅ ALLOW | SendGrid, Stripe, etc. |
| `allow-prometheus-scrape` | Monitoring | All Pods | ✅ ALLOW | Metrics collection |
| `monitoring-ingress` | Ingress | Monitoring | ✅ ALLOW | Grafana/Prometheus access |

---

## RBAC (Role-Based Access Control)

### ServiceAccounts

```yaml
# Application service account
viralvine-app         # Backend & API pods use this
  ├─ Can read: ConfigMaps, Secrets, Pods
  ├─ Can write: Events (for logging)
  └─ Cannot: Modify deployments or other resources

# Worker service account  
viralvine-jobs        # Job worker pods use this
  ├─ Can read: ConfigMaps, Secrets
  └─ Limited to workers namespace

# Monitoring service account
prometheus/promtail   # Metrics & logs collection
  ├─ Can read: Pods, Endpoints, Services
  └─ Cannot: Modify any resources
```

### Roles

| Role | Access Level | Who | Use Case |
|------|--------------|-----|----------|
| `admin` | Full cluster | Platform team | Cluster management |
| `developer` | Namespace-scoped | Dev team | View logs, inspect pods |
| `viewer` | Read-only | QA/Ops | Monitor & troubleshoot |
| `app` | Minimal | Pods | Application runtime |

### Access Control Flow

```
User/Pod attempts action
       │
       ▼
1. Authentication: Who are you?
   - Kubernetes certificate (pods)
   - OIDC token (users)
       │
       ▼ (If not authenticated → Deny)
2. ServiceAccount mapping: What's your role?
   - Pod reads serviceAccountName from spec
   - User mapped via RBAC binding
       │
       ▼ (If no role → Deny)
3. Authorization: Can you do this?
   - Check ClusterRole/Role permissions
   - Check namespace restrictions
       │
       ▼ (If action not allowed → Deny)
4. Action Executed
   - Audit logged to Loki
```

---

## TLS/HTTPS Configuration

### Certificate Management

**Automatic (Production):**
```yaml
# Let's Encrypt integration via cert-manager
Certificate Authority: Let's Encrypt (trusted globally)
Certificate Age: 90 days
Auto-Renewal: 30 days before expiry
Domains: viralvine.com, api.viralvine.com, admin.viralvine.com
```

**Manual Steps:**
```bash
# 1. Install cert-manager
helm repo add jetstack https://charts.jetstack.io
helm install cert-manager jetstack/cert-manager

# 2. Apply issuers and ingress
kubectl apply -f k8s/security/tls-ingress.yaml

# 3. Check certificate status
kubectl get certificate -n viralvine
kubectl describe certificate viralvine-tls -n viralvine

# 4. Monitor certificate expiry
kubectl get certif -A -o json | jq '.items[] | {name: .metadata.name, expires: .status.expirationTime}'
```

### Encryption in Transit

**All External Communication Encrypted:**
```
┌─ HTTPS (TLS 1.3)
│  └─ Client ↔ Ingress
│
├─ TLS (Service-to-Service)
│  └─ Internal API calls (mTLS optional)
│
├─ Encrypted PVC
│  └─ Database snapshots at rest
│
└─ Encrypted Redis
   └─ Cache data at rest (AOF persistence)
```

### TLS Verification

```bash
# Test certificate
openssl s_client -connect viralvine.com:443 -servername viralvine.com

# Get certificate details
kubectl get secret viralvine-tls -n viralvine -o jsonpath='{.data.tls\.crt}' | base64 -d | openssl x509 -text

# Check certificate chain
curl -v https://api.viralvine.com/health 2>&1 | grep certificate
```

---

## Secrets Management

### What Gets Stored as Secrets

```
Kubernetes Secrets (encrypted at rest)
├─ Database passwords
├─ Redis credentials
├─ JWT signing keys
├─ API keys (SendGrid, Stripe, etc.)
├─ OAuth tokens
└─ TLS certificates
```

### What Goes in ConfigMaps

```
ConfigMaps (not encrypted)
├─ Application settings
├─ Feature flags
├─ Log levels
├─ Cache TTLs
├─ Rate limits
└─ Non-sensitive configuration
```

### Secret Rotation

**Manual Rotation:**
```bash
# 1. Generate new secret
kubectl create secret generic app-secrets \
  --from-literal=DB_PASSWORD=$(openssl rand -base64 32) \
  --dry-run=client -o yaml > new-secret.yaml

# 2. Apply new secret
kubectl apply -f new-secret.yaml

# 3. Restart pods to pick up new values
kubectl rollout restart deployment/backend

# 4. Verify all pods using new secret
kubectl describe pod <pod-name> -n viralvine | grep -A5 secretKeyRef
```

**Automated Rotation (Production):**
```bash
# Using External Secrets Operator
helm install external-secrets \
  external-secrets/external-secrets \
  -n external-secrets-system --create-namespace

# Configure SecretStore (AWS Secrets Manager example)
apiVersion: external-secrets.io/v1beta1
kind: SecretStore
metadata:
  name: aws-secrets
spec:
  provider:
    aws:
      service: SecretsManager
      region: us-east-1
```

### Secret Scanning

**Automatic scanning catches accidental commits:**

```bash
# With Pre-commit hooks
pip install detect-secrets

# With CI/CD (GitHub Actions)
# Runs: trivy, kubesec, checkov on every commit
# Blocks: If secrets detected in code
```

---

## Pod Security

### Security Context

All pods run with restricted security context:

```yaml
securityContext:
  runAsNonRoot: true           # No root execution
  runAsUser: 1000              # Specific UID
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true # No write to /
  capabilities:
    drop:
    - ALL                      # Drop all Linux capabilities
```

### Pod Security Standards

**Applied to all namespaces:**

```
restricted (strictest)
├─ No privileged containers
├─ No privilege escalation
├─ No host access
└─ No root filesystem write

baseline (medium)
├─ Allow basic containers
├─ Prevent privileged escalation
└─ Standard namespacing

unrestricted (legacy)
└─ Any container (not recommended)
```

---

## Ingress Security

### Rate Limiting

```
Per IP: 100 requests per minute
Burst: 20 requests

Example:
- IP makes 50 req/min → ✅ Allowed
- IP makes 150 req/min → ❌ Denied (429 Too Many Requests)
- IP makes 500 req/min → ❌ Blocked (suspected DDoS)
```

### Security Headers

**Automatically added by Ingress:**

```
X-Frame-Options: DENY                          (No clickjacking)
X-Content-Type-Options: nosniff                (Prevent MIME sniffing)
X-XSS-Protection: 1; mode=block                (XSS defense)
Referrer-Policy: strict-origin-when-cross-origin (Privacy)
Content-Security-Policy: ...                   (XSS/injection defense)
Permissions-Policy: geolocation=(), ...        (Feature access control)
```

### SSL/TLS Configuration

```yaml
# Minimum TLS version
tls:
  minVersion: "1.2"

# Ciphers (strong only)
ciphers:
  - TLS_AES_256_GCM_SHA384
  - TLS_CHACHA20_POLY1305_SHA256
  - TLS_AES_128_GCM_SHA256
```

---

## Audit Logging

### What Gets Logged

```
Audit Trail (stored in Loki):
├─ API calls (who called what when)
├─ Secret access (which pod read which secret)
├─ RBAC decisions (allowed/denied actions)
├─ Network policy violations
├─ Certificate changes
├─ Pod startups/terminations
└─ Failures and errors
```

### Example Audit Query (Loki)

```
{namespace="viralvine"} | json | level="error"

Returns:
- Timestamp
- User/Pod
- Action taken
- Resource affected
- Result (Success/Failure)
```

### Compliance

**Records retained for 90 days** (configurable):
- PCI-DSS compliance
- HIPAA audit trails
- SOC 2 requirements

---

## Deployment Checklist

### Pre-Deployment

- [ ] Generate secure JWT secret (openssl rand -base64 32)
- [ ] Create strong database password (openssl rand -base64 32)
- [ ] Register domain name
- [ ] Setup cert-manager on cluster
- [ ] Configure email for Let's Encrypt notifications

### During Deployment

```bash
# 1. Create namespaces
kubectl create namespace viralvine
kubectl create namespace workers
kubectl create namespace monitoring

# 2. Label namespaces for network policies
kubectl label namespace viralvine name=viralvine
kubectl label namespace workers name=workers

# 3. Apply security policies
kubectl apply -f k8s/security/network-policies.yaml
kubectl apply -f k8s/security/rbac.yaml
kubectl apply -f k8s/security/secrets.yaml

# 4. Apply TLS configuration
kubectl apply -f k8s/security/tls-ingress.yaml

# 5. Wait for certificates
kubectl get certificate -n viralvine -w

# 6. Verify security
./scripts/security-audit.sh
```

### Post-Deployment

- [ ] Test TLS certificate
- [ ] Verify network policies (no blocked legitimate traffic)
- [ ] Test RBAC (dev account has correct access)
- [ ] Monitor audit logs for first 24 hours
- [ ] Setup alert for certificate expiry (30 days)

---

## Troubleshooting

### "Pod can't connect to database"

**Diagnosis:**
```bash
# Check network policy
kubectl describe networkpolicy postgres-ingress -n viralvine

# Check pod labels
kubectl get pods -n viralvine -L app

# Verify RBAC
kubectl auth can-i get secret --as=system:serviceaccount:viralvine:viralvine-app
```

**Solution:**
```yaml
# Ensure pod has correct label
labels:
  app: backend  # Should match podSelector in NetworkPolicy

# Ensure service account is assigned
serviceAccountName: viralvine-app
```

### "TLS certificate not renewing"

```bash
# Check cert-manager
kubectl logs -n cert-manager deploy/cert-manager

# Check certificate status
kubectl describe certificate viralvine-tls -n viralvine

# Force renewal
kubectl delete secret viralvine-tls -n viralvine
kubectl delete certificate viralvine-tls -n viralvine
# Will auto-recreate with new cert
```

### "Secret update not picked up by pods"

```bash
# Kubernetes doesn't auto-reload secrets
# Must restart pods:
kubectl rollout restart deployment/backend

# Or use secret auto-reload sidecar:
# https://github.com/jimmidyson/configmap-reload
```

### "Port blocked by network policy"

```bash
# Verify ingress rule
kubectl get networkpolicy -n viralvine -o yaml | grep -A5 postgres

# Test connectivity
kubectl run debug --image=busybox -it -- /bin/sh
# Inside pod: nc -zv postgres 5432

# Check pod labels match selector
kubectl get pods -n viralvine --show-labels
```

---

## Monitoring Security

### Alerting

```
OpenPolicyAgent violations          → Immediate alert
Certificate expiry < 7 days         → Warning
Unauthorized API access             → Investigation
Rate limit exceeded                 → DDoS suspected
Pod security violations             → Immediate block
Secret accessed > 5x/min            → Investigation
```

### Grafana Dashboards

1. **Network Policy Violations** - Shows blocked traffic
2. **RBAC Access Patterns** - Shows who accessed what
3. **Certificate Status** - Shows remaining validity
4. **Audit Events** - Timeline of actions
5. **Security Incidents** - Aggregated security events

---

## Best Practices

### Development

✅ Use `.env.example` (no real secrets in git)  
✅ Never commit secrets to repositories  
✅ Rotate developer credentials monthly  
✅ Use service accounts for pod-to-pod auth  
✅ Test RBAC with restricted account  

### Operations

✅ Monitor certificate expiry (alerting 30 days before)  
✅ Rotate API keys quarterly  
✅ Review audit logs daily  
✅ Test disaster recovery quarterly  
✅ Update security patches within 24 hours  

### Incidents

✅ Have incident response plan  
✅ Know who to contact  
✅ Have playbooks for common scenarios  
✅ Test playbooks quarterly  
✅ Document post-incident findings  

---

## External Resources

### Kubernetes Security
- https://kubernetes.io/docs/concepts/security/
- https://kubernetes.io/docs/tasks/configuring-pod-container/security-context/
- https://kubernetes.io/docs/concepts/policy/network-policies/

### RBAC
- https://kubernetes.io/docs/reference/access-authn-authz/rbac/

### Secrets Management
- https://kubernetes.io/docs/concepts/configuration/secret/
- https://www.vaultproject.io/ (HashiCorp Vault)
- https://external-secrets.io/ (External Secrets Operator)

### TLS/Certificates
- https://cert-manager.io/ (cert-manager)
- https://letsencrypt.org/ (Let's Encrypt)

### Security Scanning
- https://github.com/aquasecurity/trivy (Vulnerability scanner)
- https://kubesec.io/ (Kubernetes security analysis)
- https://www.checkov.io/ (Infrastructure as Code scanning)

---

## Next Steps

1. **Deploy Security Policies**: `kubectl apply -f k8s/security/`
2. **Configure Certificates**: Update domains in `tls-ingress.yaml`
3. **Update Secrets**: Replace placeholder credentials
4. **Run Security Audit**: `./scripts/security-audit.sh`
5. **Test Access**: Verify RBAC and network policies work
6. **Monitor**: Check Grafana security dashboards
7. **Document**: Create runbooks for your team

---

**Phase 10: Security Infrastructure Complete** ✅

*Created: March 18, 2026*
