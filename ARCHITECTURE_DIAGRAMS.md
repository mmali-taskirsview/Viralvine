# ViralVine Architecture Diagrams

Complete system architecture diagrams showing how all components work together.

---

## 1. High-Level System Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                    Internet / Users                                 │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             ▼
            ┌────────────────────────────────┐
            │   Load Balancer (AWS ELB)      │
            │   / API Gateway                │
            └────────────┬───────────────────┘
                         │
        ┌────────────────┼────────────────┐
        ▼                ▼                ▼
    ┌────────┐      ┌────────┐      ┌────────┐
    │  API   │      │  API   │      │  API   │
    │   V1   │      │   V2   │      │   V3   │
    └────┬───┘      └────┬───┘      └────┬───┘
         │                │                │
         └────────────────┼────────────────┘
                          │
         ┌────────────────┼────────────────┐
         ▼                ▼                ▼
    ┌─────────────────────────────────────────┐
    │   PostgreSQL Primary (200GB)            │
    │   - Real-time Moderation               │
    │   - User Data                          │
    │   - Analytics                          │
    │   - Replication to Standby             │
    └──────────────┬────────────────────────┘
                   │
            ┌──────┴──────┐
            ▼             ▼
      ┌──────────┐   ┌──────────┐
      │  Redis   │   │ Postgres │
      │  Cache   │   │ Standby  │
      │  (1GB)   │   │  (Hot)   │
      └──────────┘   └──────────┘
            │
    ┌───────┴────────┐
    ▼                ▼
 ┌──────────┐  ┌──────────────┐
 │Analytics │  │Monitoring    │
 │Pipeline  │  │- Prometheus  │
 │          │  │- Alertmanager│
 └──────────┘  │- Grafana     │
               └──────────────┘
```

---

## 2. Kubernetes Cluster Architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│                   Kubernetes Cluster (1.27+)                            │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │              Control Plane (Managed)                             │  │
│  │  ┌────────────┐  ┌────────────┐  ┌────────────┐                │  │
│  │  │ API Server │  │  Scheduler │  │  Controller│                │  │
│  │  └────────────┘  └────────────┘  │   Manager  │                │  │
│  │                                   └────────────┘                │  │
│  │                             ┌────────────┐                      │  │
│  │                             │    etcd    │                      │  │
│  │                             │  (Secrets) │                      │  │
│  │                             └────────────┘                      │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                          │
│  ┌──────────────┬──────────────┬──────────────┐                         │
│  │ Worker Node 1│ Worker Node 2│ Worker Node 3│                         │
│  │              │              │              │                         │
│  │ ┌──────────┐ │ ┌──────────┐ │ ┌──────────┐ │                         │
│  │ │  API Pod │ │ │  API Pod │ │ │  API Pod │ │                         │
│  │ │ (1000m)  │ │ │ (1000m)  │ │ │ (1000m)  │ │                         │
│  │ └──────────┘ │ └──────────┘ │ └──────────┘ │                         │
│  │              │              │              │                         │
│  │ ┌──────────┐ │ ┌──────────┐ │ ┌──────────┐ │                         │
│  │ │  Web Pod │ │ │  Web Pod │ │ │  Web Pod │ │                         │
│  │ │ (500m)   │ │ │ (500m)   │ │ │ (500m)   │ │                         │
│  │ └──────────┘ │ └──────────┘ │ └──────────┘ │                         │
│  │              │              │              │                         │
│  │ Kubelet      │ Kubelet      │ Kubelet      │                         │
│  │ kube-proxy   │ kube-proxy   │ kube-proxy   │                         │
│  └──────────────┴──────────────┴──────────────┘                         │
│                                                                          │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │                  Persistent Storage Layer                        │  │
│  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐           │  │
│  │  │ PostgreSQL   │  │   Redis      │  │   Backups    │           │  │
│  │  │  StatefulSet │  │   StatefulSet│  │   (S3/NFS)   │           │  │
│  │  │  (200GB)     │  │   (50GB)     │  │   (500GB)    │           │  │
│  │  └──────────────┘  └──────────────┘  └──────────────┘           │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                          │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │              Monitoring & Observability (Namespace)             │  │
│  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐           │  │
│  │  │ Prometheus   │  │ Alertmanager │  │  Grafana     │           │  │
│  │  │  (30-day ret)│  │  (Slack/PD)  │  │  (Dashboards)│           │  │
│  │  └──────────────┘  └──────────────┘  └──────────────┘           │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                          │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │         Policy & Security (Kyverno + NetworkPolicies)           │  │
│  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐           │  │
│  │  │  Kyverno     │  │ Network      │  │ RBAC         │           │  │
│  │  │  (12 policies)   │ Policies    │  │ (Least priv) │           │  │
│  │  │              │  │ (6 policies) │  │              │           │  │
│  │  └──────────────┘  └──────────────┘  └──────────────┘           │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                          │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │           Operator & CRD Management Layer                        │  │
│  │  ┌──────────────────────────────────────────────────────┐        │  │
│  │  │  ViralVine Operator (2 replicas, HA)               │        │  │
│  │  │  - Watches ViralVineDeployment CRs                 │        │  │
│  │  │  - Manages Helm releases                           │        │  │
│  │  │  - Reconciliation engine                           │        │  │
│  │  └──────────────────────────────────────────────────────┘        │  │
│  │                                                                  │  │
│  │  ┌──────────────────────────────────────────────────────┐        │  │
│  │  │  ViralVineDeployment CR (Custom Resource)           │        │  │
│  │  │  ├─ spec.environment: dev|staging|prod             │        │  │
│  │  │  ├─ spec.api: {replicas, image, hpa}              │        │  │
│  │  │  ├─ spec.database: {storage, backups}             │        │  │
│  │  │  ├─ spec.security: {policies, rbac}               │        │  │
│  │  │  └─ status: {phase, conditions, replicas}         │        │  │
│  │  └──────────────────────────────────────────────────────┘        │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                          │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 3. ViralVine Operator Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│            User applies ViralVineDeployment CR                   │
│  (kubectl apply, GitOps, ArgoCD)                                │
└────────────────────────┬─────────────────────────────────────────┘
                         │
         ┌───────────────▼───────────────┐
         │  Kubernetes API Server        │
         │  (Store CR in etcd)           │
         └───────────────┬───────────────┘
                         │
         ┌───────────────▼───────────────┐
         │  Kyverno Admission Webhook    │
         │  - Validate CR schema         │
         │  - Check policies             │
         │  - Mutation (if needed)       │
         └───────────────┬───────────────┘
                   (Accept)
                         │
         ┌───────────────▼───────────────────────┐
         │  ViralVine Operator Controller        │
         │  (Watches all ViralVineDeployment    │
         │   CRs in all namespaces)              │
         └───────────────┬───────────────────────┘
                         │
         ┌───────────────▼───────────────────────────────────┐
         │  Operator Reconciliation Loop                     │
         │  (Triggered by CR create/update/delete)          │
         └───────────────┬───────────────────────────────────┘
                         │
          ┌──────────────┴──────────────┐
          │                             │
          ▼                             ▼
    ┌─────────────────┐        ┌──────────────────┐
    │ Read CR Spec    │        │ Read CR Status   │
    │ (desired state) │        │ (current state)  │
    └────────┬────────┘        └────────┬─────────┘
             │                         │
             └──────────────┬──────────┘
                            │
                ┌───────────▼──────────┐
                │ Compare              │
                │ Desired vs Actual    │
                └───────────┬──────────┘
                            │
          ┌─────────────────┼─────────────────┐
          │                 │                 │
         (same)          (different)      (error)
          │                 │                 │
          │    ┌────────────▼────────────┐    │
          │    │ Generate Helm Values    │    │
          │    │ from CR Spec            │    │
          │    └────────────┬────────────┘    │
          │                 │                 │
          │    ┌────────────▼────────────┐    │
          │    │ Helm Template Render    │    │
          │    │ Dev/Staging/Prod values │    │
          │    └────────────┬────────────┘    │
          │                 │                 │
          │    ┌────────────▼────────────┐    │
          │    │ Helm Release Install    │    │
          │    │ or Upgrade              │    │
          │    └────────────┬────────────┘    │
          │                 │                 │
          │    ┌────────────▼────────────┐    │
          │    │ Create K8s Resources:   │    │
          │    │ - Deployments           │    │
          │    │ - StatefulSets          │    │
          │    │ - Services              │    │
          │    │ - ConfigMaps            │    │
          │    │ - NetworkPolicies       │    │
          │    │ - RBAC                  │    │
          │    │ - HPA                   │    │
          │    └────────────┬────────────┘    │
          │                 │                 │
          └─────────────────┼─────────────────┘
                            │
                ┌───────────▼──────────┐
                │ Update CR Status     │
                │ - phase: Ready       │
                │ - conditions: OK     │
                │ - replicas: 3        │
                └───────────┬──────────┘
                            │
                ┌───────────▼──────────┐
                │ Monitor & Reconcile  │
                │ (Continuous)         │
                │ - Watch pod status   │
                │ - Update conditions  │
                │ - Rereconcile if     │
                │   drift detected     │
                └──────────────────────┘
```

---

## 4. Kyverno Policy Enforcement Flow

```
┌──────────────────────────────────────────────────┐
│    User submits Pod/Deployment manifest          │
│    (kubectl apply, CI/CD pipeline)              │
└────────────────┬─────────────────────────────────┘
                 │
        ┌────────▼────────┐
        │ API Server      │
        │ Receives        │
        │ Request         │
        └────────┬────────┘
                 │
    ┌────────────▼────────────┐
    │ Webhook Chain           │
    │ (Kyverno intercepts)    │
    └────────────┬────────────┘
                 │
      ┌──────────▼──────────┐
      │ Policy Validation   │
      │ (14 rules check)    │
      └──────────┬──────────┘
                 │
        ┌────────┴────────┐
        │                 │
        ▼                 ▼
    ┌─────────┐       ┌─────────┐
    │ Match   │       │ No-Match│
    │ Policy  │       │ (allow) │
    └────┬────┘       └────┬────┘
         │                 │
    ┌────▼──────────────┐  │
    │ Action:           │  │
    │ - enforce         │  │
    │ - audit           │  │
    │ - mutate          │  │
    └────┬──────────────┘  │
         │                 │
    ┌────┴────┬────────┬───┴──┐
    │          │        │      │
    ▼          ▼        ▼      ▼
[enforce]  [audit]  [mutate] [allow]
    │          │        │      │
    │          │    ┌───▼──┐   │
    │          │    │Patch │   │
    │          │    │Object│   │
    │          │    └───┬──┘   │
    │          │        │      │
┌───▼──────────▼────────▼──────▼────┐
│  ✅ ALLOW with mutations           │
│  ❌ DENY with error message        │
│  📝 LOG violation (audit mode)     │
└────────────────────────────────────┘
         │
         ▼
    ┌────────────────┐
    │ API Server     │
    │ creates pod    │
    └────────────────┘
```

---

## 5. Data Flow Diagram

```
┌─────────────┐
│   Client    │
│  App/Web    │
│  User       │
└──────┬──────┘
       │ HTTP/REST
       ▼
┌──────────────────────────────────┐
│    Nginx Ingress Controller      │
│    - TLS Termination             │
│    - Route requests              │
│    - Rate limiting               │
└──────┬──────────────────────────┘
       │ TCP Port 8080
       ▼
    ┌──────────────────┐
    │  API Pods (N=3)  │
    │  Request Queue   │
    └────────┬─────────┘
             │
    ┌────────┴────────┐
    │                 │
    ▼                 ▼
┌──────────────┐  ┌──────────────┐
│  Redis Cache │  │  PostgreSQL  │
│  (Read/Write)│  │  (Read/Write)│
│              │  │              │
│ Session:0.5s │  │ Query: 50-200ms
│ Cache Hit: 2%│  │ Avg: 100ms
└──────┬───────┘  └──────┬───────┘
       │                 │
       └─────────┬───────┘
                 │
         ┌───────▼────────┐
         │ Response       │
         │ - JSON payload │
         │ - Status code  │
         └───────┬────────┘
                 │
         ┌───────▼────────────┐
         │ Monitoring         │
         │ - Prometheus       │
         │ - Counters         │
         │ - Histograms       │
         │ - Gauges           │
         └────────────────────┘

┌─────────────────────────┐
│  Background Processes   │
├─────────────────────────┤
│ - Analytics pipeline    │ (4h delay)
│ - Backup CronJob        │ (nightly 2AM)
│ - DB maintenance        │ (weekly Sunday 3AM)
│ - Metrics export        │ (30s interval)
│ - Alert evaluation      │ (30s interval)
└─────────────────────────┘
```

---

## 6. Environment-Specific Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     DEV ENVIRONMENT                         │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  API: 1 pod (250m cpu, 256Mi mem)                         │
│  Web: 1 pod (100m cpu, 128Mi mem)                         │
│  DB: 1 StatefulSet, 50Gi storage (no replication)         │
│  Cache: 1 pod, 10Gi storage (512Mi maxmemory)             │
│  Monitoring: Prometheus only, 7-day retention             │
│  Backups: Disabled                                         │
│  Ingress: Local (no TLS)                                  │
│  Network Policies: Disabled                               │
│                                                             │
│  Total Resources: 1-2 nodes                               │
│  Estimated Cost: ~$50/month                               │
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│                  STAGING ENVIRONMENT                        │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  API: 2-6 pods (500m cpu, 512Mi mem each), HPA enabled    │
│  Web: 2-4 pods (250m cpu, 256Mi mem each), HPA enabled    │
│  DB: 1 StatefulSet (+ hot standby), 100Gi storage         │
│  Cache: 1 pod, 25Gi storage (1Gi maxmemory)              │
│  Monitoring: Prometheus + Alertmanager, 14-day retention │
│  Backups: Daily 2AM UTC, 14-day retention                │
│  Ingress: TLS via cert-manager, Slack alerts             │
│  Network Policies: Enabled (enforce isolation)           │
│                                                             │
│  Total Resources: 2-3 nodes                               │
│  Estimated Cost: ~$200/month                              │
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│                 PRODUCTION ENVIRONMENT                      │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  API: 3-10 pods (1000m cpu, 1024Mi mem each), HPA enabled │
│  Web: 3-5 pods (500m cpu, 512Mi mem each), HPA enabled    │
│  DB: 1 StatefulSet (+ hot standby), 200Gi storage         │
│  Cache: 1 pod, 50Gi storage (2Gi maxmemory)              │
│  Monitoring: Prometheus + Alertmanager, 30-day retention │
│  Backups: Daily 2AM UTC, 30-day retention, S3 archival   │
│  Ingress: TLS via cert-manager, Slack + PagerDuty alerts │
│  Network Policies: Enabled (zero-trust model)            │
│  Pod Disruption Budgets: Enabled (guaranteed uptime)     │
│                                                             │
│  Total Resources: 4-6 nodes (mixed: compute + storage)   │
│  Estimated Cost: ~$800-1200/month                         │
└─────────────────────────────────────────────────────────────┘
```

---

## 7. Deployment & GitOps Flow

```
┌──────────────────────────┐
│  Git Repository          │
│  (viralvine/infra)      │
│                          │
│ ├─ k8s/operators/       │
│ ├─ k8s/helm/            │
│ └─ .github/workflows/   │
└────────┬─────────────────┘
         │ push/PR
         │
┌────────▼──────────────────────────┐
│  GitHub Actions CI/CD             │
│  (E2E tests, security scan)       │
└────────┬──────────────────────────┘
         │ success
         │
┌────────▼──────────────────────────┐
│  GitHub (Auto-merge PR)           │
└────────┬──────────────────────────┘
         │ commit to main
         │
┌────────▼──────────────────────────┐
│  ArgoCD / GitOps Sync             │
│  - Watch git repository            │
│  - Detect changes every 3s        │
│  - Sync to clusters               │
└────────┬──────────────────────────┘
         │
    ┌────┴────┬──────────┬──────────┐
    │          │          │          │
    ▼          ▼          ▼          ▼
  Dev       Staging     Prod    (Optional: DR/Multi-region)
  │          │          │
  ▼          ▼          ▼
Kyverno policies
Operator CRD
Operator controller
ViralVineDeployment CR
Helm values
```

---

## 8. Disaster Recovery Architecture

```
┌──────────────────────────────────────────────────────────────┐
│            Primary Cluster (us-east-1)                       │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌────────────────────────────────────────────────────┐     │
│  │  ViralVine API + Frontend (3 replicas)            │     │
│  │  PostgreSQL Primary (200Gi RW)                    │     │
│  │  Streaming Replication to Standby                 │     │
│  │  Redis Cache (50Gi)                              │     │
│  │  Prometheus Metrics                              │     │
│  └────────────────────────────────────────────────────┘     │
│                          │                                  │
│              ┌───────────┴───────────┐                      │
│              │                       │                      │
│              ▼                       ▼                       │
│  ┌────────────────────┐  ┌────────────────────┐            │
│  │ Daily Backup       │  │ Streaming Replication          │
│  │ S3: 30-day         │  │ to Standby (hot)              │
│  │ Retention          │  │ RTO: 1-2 min                 │
│  │                    │  │ RPO: 0                        │
│  └────────────────────┘  └────────────────────┘            │
│                                                              │
└──────────────────────────────────────────────────────────────┘
                      │  (replication)
                      │
┌─────────────────────▼──────────────────────────────────────┐
│         Standby Cluster (us-west-2) [PASSIVE]             │
├──────────────────────────────────────────────────────────────┤
│                                                             │
│  PostgreSQL Standby (200Gi RO)                            │
│  - Replicated from Primary                               │
│  - Can promote to Primary (manual failover)              │
│  - Reads can be served during failover                   │
│                                                             │
│  Failover Procedure:                                      │
│  1. Detect primary outage (health check fails)           │
│  2. Promote standby to primary                           │
│  3. Update DNS to point to standby                       │
│  4. Restart apps pointing to new primary                │
│                                                             │
│  RTO: 10-15 minutes (manual)                             │
│  RPO: 0 (via streaming replication)                      │
│                                                             │
└──────────────────────────────────────────────────────────────┘
```

---

## 9. Security Layers (Defense in Depth)

```
                     ┌─────────────────────────┐
                     │   Internet / Attackers  │
                     └────────────┬────────────┘
                                  │
                    ─────────────────────────────
                    Layer 1: DDoS Protection (CDN)
                    ─────────────────────────────
                                  │
                              ┌───▼───┐
                              │  Ingress
                              │  TLS
                              └───┬───┘
                    ─────────────────────────────
                    Layer 2: API Authorization
                    Layer 3: Network Policies
                    ─────────────────────────────
                                  │
                    ┌─────────────▼─────────────┐
                    │  Pod Network              │
                    │  (Zero-Trust Via Policy)  │
                    │  - API ↔ DB only         │
                    │  - API ↔ Cache only      │
                    │  - All other: DENY       │
                    └─────────────┬─────────────┘
                    ─────────────────────────────
                    Layer 4: Container Security
                    Layer 5: RBAC Enforcement
                    ─────────────────────────────
                                  │
                    ┌─────────────▼─────────────┐
                    │  Pod Security            │
                    │  - Non-root (UID 1000)  │
                    │  - Read-only FS         │
                    │  - No privilege escal.  │
                    │  - Capabilities: DROP   │
                    └─────────────┬─────────────┘
                    ─────────────────────────────
                    Layer 6: Data Encryption
                    (etcd at rest, TLS in transit)
                    ─────────────────────────────
                                  │
                    ┌─────────────▼─────────────┐
                    │  Database                │
                    │  PostgreSQL 16           │
                    │  SSL/TLS connections    │
                    │  Encrypted secrets      │
                    └─────────────────────────┘
```

---

## 10. CI/CD Pipeline Stages

```
┌─────────────────────────────────────────────────────┐
│  Developer: git commit → push to viralvine/repo     │
└────────────────┬────────────────────────────────────┘
                 │
                 ▼
        ┌────────────────────┐
        │  GitHub            │
        │  Webhook           │
        └────────────────────┘
                 │
    ┌────────────┴────────────┐
    │                         │
    ▼                         ▼
┌────────────────┐      ┌────────────────┐
│ E2E Tests      │      │ Helm CI/CD     │
│ - Operator CRD │      │ - Lint         │
│ - Policies     │      │ - Template Val │
│ - Deploy tests │      │ - Dry-run      │
└────────────────┘      └────────────────┘
    │                         │
    └────────────┬────────────┘
                 │
    ┌────────────▼────────────┐
    │  Security Scan          │
    │  - SBOM                 │
    │  - Secret check         │
    │  - RBAC audit           │
    └────────────┬────────────┘
                 │
    ┌────────────▼────────────────────┐
    │  Auto-Merge (if all pass)       │
    │  PR → Main branch               │
    └────────────┬────────────────────┘
                 │
    ┌────────────▼────────────────────┐
    │  Production Artifacts           │
    │  - Helm chart package           │
    │  - Release notes                │
    │  - SBOM                         │
    └────────────┬────────────────────┘
                 │
    ┌────────────▼────────────────────┐
    │  GitOps Sync (ArgoCD)           │
    │  Watch Git & Auto-deploy to k8s │
    │  Dev → Staging → Prod           │
    │  (with manual approval for prod)│
    └────────────────────────────────┘
```

---

**Legend:**
- 📦 = Kubernetes Resources
- 🔐 = Security/Authentication
- 📊 = Monitoring/Observability
- ⚙️ = Operator/Automation
- 🔄 = Data Flow

---

**Next Steps:**
1. Use these diagrams as reference during deployment
2. Print architecture diagrams for team documentation
3. Add to wiki/knowledgebase for onboarding
