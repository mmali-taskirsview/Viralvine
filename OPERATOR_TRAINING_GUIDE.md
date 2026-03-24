# ViralVine Operator Training Guide

A comprehensive learning resource for platform engineers, DevOps teams, and SREs to understand and manage the ViralVine Operator and Kyverno policies.

---

## Table of Contents

1. [Training Objectives](#training-objectives)
2. [Module 1: Kubernetes Fundamentals Review](#module-1-kubernetes-fundamentals-review)
3. [Module 2: Custom Resources & Operators](#module-2-custom-resources--operators)
4. [Module 3: ViralVine Operator Deep Dive](#module-3-viralvine-operator-deep-dive)
5. [Module 4: Policy-as-Code with Kyverno](#module-4-policy-as-code-with-kyverno)
6. [Module 5: Hands-On Lab Exercises](#module-5-hands-on-lab-exercises)
7. [Certification & Assessment](#certification--assessment)

---

## Training Objectives

### By End of Training, You Will Be Able To:

**Operator Knowledge**
- [ ] Explain how Kubernetes custom resources work
- [ ] Understand the ViralVineDeployment CRD schema
- [ ] Deploy ViralVine across dev/staging/prod environments
- [ ] Troubleshoot operator reconciliation failures
- [ ] Scale deployments using CRs vs HPA

**Policy Knowledge**
- [ ] Understand Kyverno policy mechanics (validation, mutation)
- [ ] Create and test security policies
- [ ] Respond to policy violations
- [ ] Create policy exceptions for legitimate use cases

**Operational Skills**
- [ ] Deploy ViralVine to new clusters
- [ ] Monitor operator health
- [ ] Debug deployment issues
- [ ] Perform blue-green deployments
- [ ] Execute disaster recovery procedures

---

## Module 1: Kubernetes Fundamentals Review

### 1.1 Core Concepts

**Kubernetes Architecture**
```
┌─────────────────────────────────────────────────────┐
│            Control Plane (Stanza)                   │
├──────────────────┬──────────────────┬───────────────┤
│ API Server       │ etcd             │ Scheduler     │
│ (REST API)       │ (State store)     │ (Assign pods) │
├──────────────────┴──────────────────┴───────────────┤
│  Worker Nodes (run containers)                      │
├──────────────────┬──────────────────┬───────────────┤
│ kubelet          │ kube-proxy       │ Container     │
│ (Pod manager)    │ (Networking)     │ Runtime       │
└──────────────────┴──────────────────┴───────────────┘
```

**Key Objects You'll Work With:**

| Object | Purpose | Example |
|--------|---------|---------|
| **Namespace** | Logical cluster partition | `viralvine`, `viralvine-staging` |
| **Pod** | Smallest deployable unit | Individual container instance |
| **Deployment** | Manages pod replicas | API service with 3 replicas |
| **StatefulSet** | Manages ordered pods | PostgreSQL with persistent storage |
| **Service** | Network abstraction | Load balancer for API pods |
| **ConfigMap** | Non-secret config | Application settings |
| **Secret** | Sensitive data | Database passwords |
| **PersistentVolume** (PV) | Storage resource | 200Gi database storage |
| **PersistentVolumeClaim** | Storage request | PVC claiming 200Gi from storageclass |

### 1.2 kubectl Quick Reference

```bash
# Get resources
kubectl get pods -n viralvine        # List pods
kubectl get deploy -n viralvine      # List deployments
kubectl get all -n viralvine         # List everything

# Describe (detailed info)
kubectl describe pod <name> -n viralvine
kubectl describe node <node-name>

# Create & apply
kubectl create namespace viralvine
kubectl apply -f manifest.yaml

# Modify
kubectl patch pod <name> -n viralvine --type merge -p '{"spec":{"key":"value"}}'
kubectl set image deploy/api api=image:v2 -n viralvine

# Delete
kubectl delete pod <name> -n viralvine
kubectl delete all --all -n viralvine  # DELETE ENTIRE NAMESPACE!

# Logs & interactions
kubectl logs pod/api -n viralvine
kubectl exec -it pod/api -n viralvine -- /bin/bash

# Watch (continuous monitoring)
kubectl get pods -n viralvine -w
```

### 1.3 YAML Structure Basics

```yaml
# Every K8s object has this structure:
apiVersion: v1              # API version (group/version)
kind: Pod                   # Object type
metadata:                   # Object identity
  name: my-pod
  namespace: viralvine
  labels:                   # Metadata for grouping
    app: viralvine
  annotations:              # Additional metadata
    owner: platform-team
spec:                       # Desired state (varies by kind)
  containers:
  - name: app
    image: viralvine/api:v1.0.0
status:                     # Observed state (read-only, system-managed)
  phase: Running
```

---

## Module 2: Custom Resources & Operators

### 2.1 What is a Custom Resource?

**Standard Kubernetes Resource** (built-in):
```yaml
apiVersion: v1
kind: Pod
metadata:
  name: api-server
```

**Custom Resource** (user-defined):
```yaml
apiVersion: viralvine.io/v1alpha1
kind: ViralVineDeployment           # Custom!
metadata:
  name: viralvine-prod
```

**Why Custom Resources?**
- Extend K8s for domain-specific concepts
- Create higher-level abstractions
- Hide complexity from operators
- Example: Instead of managing 5 different K8s objects, manage 1 ViralVineDeployment

### 2.2 Custom Resource Definition (CRD)

A CRD **defines the schema** for a custom resource.

```bash
# View CRD schema
kubectl get crd viralvinedeployments.viralvine.io
kubectl describe crd viralvinedeployments.viralvine.io

# View CRD spec (full schema)
kubectl explain viralvinedeployments.spec
kubectl explain viralvinedeployments.spec.api
```

### 2.3 What is an Operator?

An **Operator** is a controller that:
1. **Watches** custom resources (CRs)
2. **Reconciles** desired state (CR) with actual state (cluster)
3. **Manages** complex logic automatically

**Operator Lifecycle:**
```
User creates CR
       ↓
Operator detects change
       ↓
Operator reconciles (creates/updates K8s objects)
       ↓
Application deployed
       ↓
User updates CR (e.g., image version)
       ↓
Operator detects change
       ↓
Operator updates K8s objects (rolling restart)
       ↓
New version deployed
```

### 2.4 Example: Creating a Custom Resource

```bash
# 1. Create CR from example
cat > my-deployment.yaml <<EOF
apiVersion: viralvine.io/v1alpha1
kind: ViralVineDeployment
metadata:
  name: my-viralvine
  namespace: viralvine-dev
spec:
  environment: dev
  api:
    replicas: 1
EOF

# 2. Apply CR
kubectl apply -f my-deployment.yaml

# 3. Operator automatically reconciles
kubectl get vvd -n viralvine-dev

# 4. Check what operator created
kubectl get all -n viralvine-dev

# 5. Operator continuously monitors
kubectl get vvd -n viralvine-dev -w
```

---

## Module 3: ViralVine Operator Deep Dive

### 3.1 ViralVineDeployment CRD Overview

The CRD has three main sections:

**`spec.environment`** - Selects environment preset:
- `dev`: Minimal resources, 1 replica, no scaling
- `staging`: Moderate resources, 2 replicas, HPA 2-6
- `prod`: Full resources, 3 replicas, HPA 3-10

**`spec.services`** - Configure individual components:
- `api`: API service settings (replicas, image, HPA)
- `frontend`: Web service settings
- `database`: PostgreSQL configuration
- `redis`: Redis cache settings
- `monitoring`: Prometheus/Alertmanager
- `ingress`: TLS, domains, load balancer
- `security`: Network policies, RBAC, pod security
- `scaling`: Auto-scaling thresholds

**`status`** - Operator reports observed state:
- `phase`: Pending → Creating → Ready → Updating → Failed
- `conditions`: Detailed status messages
- `replicas`: Current running replicas

### 3.2 Common ViralVineDeployment Examples

**Simple Dev Deployment:**
```yaml
apiVersion: viralvine.io/v1alpha1
kind: ViralVineDeployment
metadata:
  name: viralvine-dev
  namespace: viralvine-dev
spec:
  environment: dev
  # That's it! Operator uses dev defaults for everything else
```

**Full Production Deployment:**
```yaml
apiVersion: viralvine.io/v1alpha1
kind: ViralVineDeployment
metadata:
  name: viralvine-prod
  namespace: viralvine
spec:
  environment: prod
  api:
    replicas: 3
    image: viralvine/api:v1.0.0
    hpa:
      enabled: true
      minReplicas: 3
      maxReplicas: 10
      cpuThreshold: 70
  database:
    storage: 200Gi
    backupEnabled: true
    backupRetention: 30
  monitoring:
    prometheusVersion: v2.45.0
    retention: 30d
    alertmanagerEnabled: true
```

**Staging with Custom HPA:**
```yaml
apiVersion: viralvine.io/v1alpha1
kind: ViralVineDeployment
metadata:
  name: viralvine-staging
  namespace: viralvine-staging
spec:
  environment: staging
  api:
    hpa:
      enabled: true
      minReplicas: 2
      maxReplicas: 8          # Custom: more than 6
      cpuThreshold: 65        # Custom: lower than 70
```

### 3.3 Operator Monitoring & Troubleshooting

**Check Operator Health:**
```bash
# Operator pods
kubectl get pods -n viralvine -l app=viralvine-operator

# Operator logs
kubectl logs -n viralvine -l app=viralvine-operator -f

# Operator metrics
kubectl port-forward -n viralvine svc/viralvine-operator 8080:8080
# http://localhost:8080/metrics
```

**Check CR Status:**
```bash
# List all CRs
kubectl get vvd -A

# Detailed status
kubectl describe vvd viralvine-prod -n viralvine
# Look for: Phase, Conditions, Last Update Time

# Watch reconciliation
kubectl get vvd viralvine-prod -n viralvine -w

# Check operator events
kubectl get events -n viralvine --sort-by='.lastTimestamp'
```

**Common Issues & Debug:**

| Issue | Debug Command | Solution |
|-------|---------------|----------|
| CR stuck in "Creating" | `kubectl describe vvd <name>` | Check events for error message |
| Pods not starting | `kubectl get pods -n viralvine` | Check pod logs: `kubectl logs <pod>` |
| Operator not reconciling | `kubectl logs viralvine-operator` | Restart operator: `kubectl rollout restart deploy/viralvine-operator -n viralvine` |
| Resources not created | `kubectl get all -n viralvine` | Check operator has RBAC permissions |

### 3.4 Practical: Deploying via ViralVineDeployment

**Exercise 3.1: Deploy to Dev**

```bash
# 1. Create file
cat > dev-deploy.yaml <<EOF
apiVersion: viralvine.io/v1alpha1
kind: ViralVineDeployment
metadata:
  name: my-dev
  namespace: viralvine-dev
spec:
  environment: dev
EOF

# 2. Apply
kubectl apply -f dev-deploy.yaml

# 3. Monitor
kubectl get vvd -n viralvine-dev -w

# 4. When Ready, verify
kubectl get all -n viralvine-dev
curl http://viralvine-api:8080/health

# 5. Scale to 2 replicas
kubectl patch vvd my-dev -n viralvine-dev \
  --type merge -p '{"spec":{"api":{"replicas":2}}}'

# 6. Verify rollout
kubectl rollout status deploy/viralvine-api -n viralvine-dev
```

**Exercise 3.2: Update Image**

```bash
# 1. Update to new version
kubectl patch vvd my-dev -n viralvine-dev \
  --type merge \
  -p '{"spec":{"api":{"image":"viralvine/api:v1.0.1"}}}'

# 2. Monitor rolling update
kubectl rollout status deploy/viralvine-api -n viralvine-dev

# 3. Verify new version
kubectl get pods -n viralvine-dev -o json | \
  jq '.items[] | {name:.metadata.name, image:.spec.containers[0].image}'
```

---

## Module 4: Policy-as-Code with Kyverno

### 4.1 What is Kyverno?

Kyverno is a **policy engine** that controls what gets deployed:

```
Desired: Deploy pod with no security context
                 ↓
         Kyverno Policy Check
                 ↓
    ❌ DENIED: "Security context required"
```

### 4.2 Policy Types

**Validation Policies** - Allow/Deny resources

```yaml
apiVersion: kyverno.io/v1
kind: ClusterPolicy
metadata:
  name: require-non-root
spec:
  validationFailureAction: enforce    # Block non-compliant
  rules:
  - name: check
    match:
      resources:
        kinds: [Pod]
    validate:
      message: "Must run as non-root"
      pattern:
        spec:
          containers:
          - securityContext:
              runAsNonRoot: true
```

**Mutation Policies** - Automatically modify resources

```yaml
apiVersion: kyverno.io/v1
kind: ClusterPolicy
metadata:
  name: add-security-context
spec:
  rules:
  - name: add-default-security
    match:
      resources:
        kinds: [Pod]
    mutate:
      patchStrategicMerge:
        spec:
          containers:
          - (name): "?*"
            securityContext:
              runAsNonRoot: true
```

### 4.3 Kyverno Policy Modes

**`enforce`** - Block non-compliant resources
```
User tries to deploy non-compliant pod
                 ↓
          Webhook intercepts
                 ↓
         Policy check fails
                 ↓
      ❌ Error: Deployment blocked
```

**`audit`** - Allow but log non-compliant resources
```
User deploys non-compliant pod
                 ↓
          Webhook intercepts
                 ↓
         Policy check fails
                 ↓
      ✅ Allow, but log violation
      ⚠️ Alert: Policy violation recorded
```

### 4.4 ViralVine's Built-in Policies

| Policy | Action | Rule | Consequence |
|--------|--------|------|-------------|
| `require-approved-registries` | enforce | Only `gcr.io`, `quay.io`, `viralvine/*` | Blocks untrusted images |
| `require-non-root` | enforce | `runAsNonRoot: true` required | Blocks root containers |
| `require-resource-limits` | enforce | CPU/memory limits required | Blocks unlimited resource pods |
| `require-drop-capabilities` | enforce | Must drop ALL Linux capabilities | Blocks powerful containers |
| `require-network-policy` | audit | Namespace needs NetworkPolicy | Logs namespaces without isolation |
| `add-security-context` | mutate | Auto-adds non-root security context | Automatically patches pods |

### 4.5 Practical: Seeing Policies in Action

**Exercise 4.1: Policy Violation (Blocked)**

```bash
# 1. Try to deploy non-compliant pod (will fail)
cat > bad-pod.yaml <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: denied-pod
  namespace: viralvine
spec:
  containers:
  - name: app
    image: untrusted.registry/app:latest      # ❌ Unapproved registry
    securityContext:
      privileged: true                         # ❌ Privileged mode
      runAsRoot: true                          # ❌ Running as root
    # Missing: resources.limits, resources.requests
EOF

# 2. Apply (will be rejected)
kubectl apply -f bad-pod.yaml

# Error: admission webhook denied the request
# Message: "Images must be from approved registries..."
```

**Exercise 4.2: Compliant Pod (Allowed)**

```bash
# 1. Deploy compliant pod
cat > good-pod.yaml <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: allowed-pod
  namespace: viralvine
spec:
  containers:
  - name: app
    image: viralvine/api:v1.0.0                # ✅ Approved registry
    resources:
      requests:
        cpu: 500m
        memory: 512Mi
      limits:
        cpu: 1000m
        memory: 1024Mi
    securityContext:
      runAsNonRoot: true                       # ✅ Non-root user
      runAsUser: 1000
      allowPrivilegeEscalation: false          # ✅ No escalation
      capabilities:
        drop:                                  # ✅ Drop ALL caps
        - ALL
EOF

# 2. Apply (will succeed)
kubectl apply -f good-pod.yaml

# 3. Verify it runs
kubectl get pod allowed-pod -n viralvine
```

**Exercise 4.3: Mutation in Action**

```bash
# 1. Apply pod without security context
cat > mutation-test.yaml <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: mutation-pod
  namespace: viralvine
spec:
  containers:
  - name: app
    image: viralvine/web:v1.0.0
EOF

# 2. Apply (will be mutated automatically)
kubectl apply -f mutation-test.yaml

# 3. Check what was actually created
kubectl get pod mutation-pod -n viralvine -o yaml | \
  grep -A 10 securityContext

# Output should show: runAsNonRoot: true, runAsUser: 1000
```

### 4.6 Managing Policy Exceptions

Sometimes you need to allow policy violations (e.g., legacy app).

**Create Exception:**
```yaml
apiVersion: kyverno.io/v1
kind: ClusterPolicyException
metadata:
  name: exception-legacy-system
spec:
  exceptions:
  - policyName: require-non-root
    ruleNames:
    - check-runAsNonRoot
  match:
    resources:
      namespaces:
      - legacy-app
```

**Apply:**
```bash
kubectl apply -f exception.yaml

# Verify
kubectl get policyexceptions
kubectl describe policyexception exception-legacy-system
```

---

## Module 5: Hands-On Lab Exercises

### Lab 1: Basic Operator Usage (30 min)

**Objective**: Deploy ViralVine to dev environment using operator

**Steps**:
1. Create dev namespace: `kubectl create namespace viralvine-dev`
2. Create CR: Use example from `example-viralvinedeployments.yaml`
3. Apply CR: `kubectl apply -f <cr>.yaml`
4. Monitor: `kubectl get vvd -n viralvine-dev -w`
5. Verify: `kubectl get all -n viralvine-dev`
6. Test connectivity: `kubectl run -it --rm curl-test --image=curlimages/curl -- curl http://viralvine-api:8080/health`

**Success Criteria**:
- [ ] CR shows "Ready" phase
- [ ] All pods running
- [ ] Services have endpoints
- [ ] Health check returns 200

### Lab 2: Scaling & Updates (45 min)

**Objective**: Scale deployment and perform rolling update

**Steps**:
1. Scale to 3 replicas: `kubectl patch vvd <name> -n viralvine-dev --type merge -p '{"spec":{"api":{"replicas":3}}}'`
2. Monitor rollout: `kubectl get pods -n viralvine-dev -w`
3. Update image: `kubectl patch vvd <name> -n viralvine-dev --type merge -p '{"spec":{"api":{"image":"viralvine/api:v1.0.1"}}}'`
4. Monitor rolling update: `kubectl rollout status deploy/viralvine-api -n viralvine-dev`
5. Verify new version
6. Scale down to 1: `kubectl patch vvd <name> -n viralvine-dev --type merge -p '{"spec":{"api":{"replicas":1}}}'`

**Success Criteria**:
- [ ] Scaled to 3, then 1
- [ ] Update happened without downtime
- [ ] New image deployed

### Lab 3: Policy Violations & Exceptions (45 min)

**Objective**: Experience policy enforcement and create exceptions

**Steps**:
1. Try deploying non-compliant pod (will fail)
2. Review policy violation message
3. Create compliant pod
4. Deploy legacy app that needs exception
5. Create policy exception
6. Deploy legacy app (now allowed)

**Success Criteria**:
- [ ] Understood why first deployment failed
- [ ] Compliant pod deployed successfully
- [ ] Exception allowed legacy pod

### Lab 4: Troubleshooting (60 min)

**Objective**: Diagnose and fix a "broken" deployment

**Scenario**: You're given a ViralVineDeployment CR that's stuck in "Creating" phase

**Debug Steps**:
1. Describe CR: `kubectl describe vvd <name>`
2. Check events: `kubectl get events -n <ns> --sort-by='.lastTimestamp'`
3. Check operator logs: `kubectl logs -n viralvine -l app=viralvine-operator`
4. Identify issue (e.g., missing secret, image pull error)
5. Fix issue
6. Verify reconciliation

**Success Criteria**:
- [ ] Identified root cause
- [ ] Fixed issue
- [ ] CR shows "Ready"

### Lab 5: Production Deployment (90 min)

**Objective**: Deploy to production-like staging environment

**Requirements**:
- Meet all pre-deployment checks
- Configure monitoring
- Enable backups
- Setup ingress/TLS
- Run security verification
- Document deployment

**Success Criteria**:
- [ ] All pre-deployment checks passed
- [ ] Deployment complete (phase: Ready)
- [ ] All verification tests passed
- [ ] Security compliance verified
- [ ] Deployment documented

---

## Certification & Assessment

### Knowledge Check (20 questions)

1. What does CRD stand for and what does it define?
2. What is an Operator in Kubernetes?
3. Name 3 sections of a ViralVineDeployment spec
4. What are the two main Kyverno policy modes?
5. How do you scale a ViralVineDeployment to 5 replicas?
6. What happens when Kyverno detects a policy violation in "enforce" mode?
7. How do you create a policy exception?
8. What is the kubectl command to watch a ViralVineDeployment?
9. Name 3 built-in Kyverno policies
10. How do you check operator logs?

### Practical Assessment (120 min)

**Scenario**: You need to deploy a NEW ViralVine environment to staging

**Tasks**:
1. Create staging namespace with proper labels
2. Create staging ViralVineDeployment CR
3. Deploy using operator
4. Verify all components running
5. Configure monitoring (create ServiceMonitor)
6. Enable backups for database
7. Configure ingress for staging domain
8. Run security verification
9. Document deployment steps
10. Create rollback plan

**Success Criteria**:
- All tasks completed
- Deployment verified working
- Documentation clear and complete
- Able to explain each step

---

## Additional Resources

### Official Documentation
- [Kubernetes Documentation](https://kubernetes.io/docs/)
- [Kyverno Documentation](https://kyverno.io/docs/)
- [Operator Pattern](https://kubernetes.io/docs/concepts/extend-kubernetes/operator/)

### ViralVine Specific
- [OPERATORS_KYVERNO_GUIDE.md](./OPERATORS_KYVERNO_GUIDE.md) - Implementation guide
- [DEPLOYMENT_PLAYBOOKS.md](./DEPLOYMENT_PLAYBOOKS.md) - Step-by-step deployment
- [OPERATIONAL_RUNBOOKS.md](./OPERATIONAL_RUNBOOKS.md) - Incident response

### Tools & Commands

```bash
# Useful aliases to add to .bashrc/.zshrc
alias k=kubectl
alias kg='kubectl get'
alias kd='kubectl describe'
alias kl='kubectl logs'
alias kex='kubectl exec -it'

# Watch K8s resources live
alias kw='kubectl get -w'
```

---

**Training Version**: 1.0  
**Last Updated**: 2026-03-18  
**Required For**: Platform engineers, SREs, DevOps teams  
**Estimated Duration**: 8-10 hours (all modules + labs)
