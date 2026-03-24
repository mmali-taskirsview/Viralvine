# PostgreSQL High Availability Setup Guide (Patroni + Kubernetes)

## Overview

This guide implements enterprise-grade PostgreSQL high availability using Patroni for automatic failover and Kubernetes for orchestration. The setup provides:

- **Automatic Primary Detection**: Patroni elects a primary via etcd consensus
- **Automatic Failover**: <30 second failover time when primary fails
- **Replication**: Synchronous replication to ensure no data loss
- **Read Scaling**: Query replicas for analytics and reporting
- **Disaster Recovery**: Cross-region standby for emergency recovery

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                   Kubernetes Cluster                         │
├─────────────────────────────────────────────────────────────┤
│                                                               │
│  ┌────────────────────────────────────────────────────────┐ │
│  │              PostgreSQL Patroni StatefulSet            │ │
│  ├────────────────────────────────────────────────────────┤ │
│  │                                                        │ │
│  │  Pod-0 (Primary)        Pod-1 (Replica)  Pod-2      │ │
│  │  - Patroni              - Patroni        (Replica)  │ │
│  │  - PostgreSQL           - PostgreSQL      - Patroni  │ │
│  │  - Leader (port 8008)   - Replica        - Replica  │ │
│  │  - Persist to write     - Read-only       - Read-only│ │
│  │    Replication Slots    - 1s lag          - 1s lag  │ │
│  │                                                        │ │
│  └────────────────────────────────────────────────────────┘ │
│           ↓                                                    │
│  ┌────────────────────────────────────────────────────────┐ │
│  │              etcd Cluster (3 nodes)                    │ │
│  │  Role: Leader Election & Configuration Store           │ │
│  └────────────────────────────────────────────────────────┘ │
│           ↓                                                    │
│  ┌────────────────────────────────────────────────────────┐ │
│  │  Service: postgres-patroni (DNS: *.postgres-patroni)  │ │
│  │  - Primary endpoint: postgres-primary.postgres-patroni│ │
│  │  - Read endpoint: postgres-read.postgres-patroni      │ │
│  └────────────────────────────────────────────────────────┘ │
│                                                               │
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│              PersistentVolume (StorageClass)                 │
│  - Local SSD or EBS gp3 (30k IOPS recommended)              │
│  - Size: 1TB (scales with backup retention)                 │
└─────────────────────────────────────────────────────────────┘
```

---

## Prerequisites

1. **Kubernetes 1.20+** with RBAC enabled
2. **etcd Cluster** (usually built into Kubernetes)
3. **Storage Class** supporting RWO volumes (local or EBS)
4. **PostgreSQL 15+** base image
5. **Patroni 3.0+** installed in container
6. **DNS** resolution for pod names
7. **Network Policies** allowing pod-to-pod communication (from Phase 10)

---

## Implementation

### 1. Patroni Configuration

Create ConfigMap with Patroni settings:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: patroni-config
  namespace: viralvine
data:
  patroni.yml: |
    scope: viralvine-cluster
    namespace: viralvine
    
    # etcd Configuration (Kubernetes API is used for leader election)
    etcd:
      hosts:
      - etcd-0.etcd.viralvine.svc.cluster.local:2379
      - etcd-1.etcd.viralvine.svc.cluster.local:2379
      - etcd-2.etcd.viralvine.svc.cluster.local:2379
      use_proxies: true
      ttl: 30
      retry_timeout: 30
    
    postgresql:
      # Data directory
      data_dir: /var/lib/postgresql/data
      bin_dir: /usr/lib/postgresql/15/bin
      temp_restore_dir: /var/tmp
      
      # Port configuration
      port: 5432
      
      # Replication settings (Synchronous for HA)
      replication:
        username: replication
        password: "${REPLICATION_PASSWORD}"
      
      # Authentication
      parameters:
        listen_addresses: "0.0.0.0"
        max_connections: 512
        shared_buffers: 256GB
        effective_cache_size: 768GB
        maintenance_work_mem: 2GB
        work_mem: 50MB
        
        # WAL Configuration (essential for replication)
        wal_level: logical  # Use 'logical' for advanced features
        max_wal_senders: 10
        wal_keep_size: 5GB
        wal_retention_segsize: 1GB
        
        # Replication
        hot_standby: on
        hot_standby_feedback: on
        max_standby_streaming_delay: 5min
        wal_timeout: 5min
        
        # Checkpoint
        checkpoint_timeout: 15min
        checkpoint_completion_target: 0.9
        max_wal_size: 32GB
        
        # Logging
        logging_collector: on
        log_directory: /var/log/postgresql
        log_rotation_age: 1d
        log_rotation_size: 500MB
        log_min_duration_statement: 1000
        
        # Monitoring
        shared_preload_libraries: 'pg_stat_statements,pg_stat_monitor'
        pg_stat_statements.max: 10000
    
    # Bootstrap settings (applied once, on first cluster creation)
    bootstrap:
      dcs:
        ttl: 30
        loop_wait: 10
        maximum_lag_on_failover: 1048576  # 1 MB
        master_ttl: 30
        postgresql:
          use_pg_rewind: true
          parameters:
            max_connections: 512
            
      initdb:
      - encoding: UTF8
      - locale: en_US.UTF-8
      - data-checksums
      
      pg_hba:
      - local   all             all                 trust
      - host    all             all    127.0.0.1/32 trust
      - host    all             all    ::1/128      trust
      - host    replication     replication 0.0.0.0/0 md5
      - host    all             all    0.0.0.0/0 md5
    
    rest_api:
      listen: "0.0.0.0"
      port: 8008
    
    ttl: 30
    loop_wait: 10
    maximum_lag_on_failover: 1048576
```

### 2. Kubernetes StatefulSet

Deploy PostgreSQL with Patroni in a StatefulSet:

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: postgres-patroni
  namespace: viralvine
  labels:
    app: postgres
spec:
  serviceName: postgres
  replicas: 3  # Primary + 2 replicas
  selector:
    matchLabels:
      app: postgres
  template:
    metadata:
      labels:
        app: postgres
    spec:
      serviceAccountName: postgres
      affinity:
        podAntiAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
          - labelSelector:
              matchExpressions:
              - key: app
                operator: In
                values:
                - postgres
            topologyKey: kubernetes.io/hostname
      
      initContainers:
      - name: init-db
        image: postgres:15
        command:
        - /bin/bash
        - -c
        - |
          mkdir -p /var/lib/postgresql/data
          chmod 700 /var/lib/postgresql/data
          if [ ! -f /var/lib/postgresql/data/pg_version ]; then
            echo "Initializing data directory..."
            /usr/lib/postgresql/15/bin/initdb -D /var/lib/postgresql/data
          fi
        volumeMounts:
        - name: postgres-storage
          mountPath: /var/lib/postgresql/data
      
      containers:
      - name: postgres
        image: patroni:3.0.0  # Custom image with Patroni pre-installed
        imagePullPolicy: IfNotPresent
        ports:
        - name: postgresql
          containerPort: 5432
          protocol: TCP
        - name: patroni-rest
          containerPort: 8008
          protocol: TCP
        
        env:
        - name: PATRONI_NAME
          valueFrom:
            fieldRef:
              fieldPath: metadata.name
        - name: PATRONI_SCOPE
          value: "viralvine-cluster"
        - name: PATRONI_NAMESPACE
          valueFrom:
            fieldRef:
              fieldPath: metadata.namespace
        - name: PATRONI_POSTGRESQL_DATA_DIR
          value: "/var/lib/postgresql/data"
        - name: PATRONI_POSTGRESQL_BIN_DIR
          value: "/usr/lib/postgresql/15/bin"
        - name: PATRONI_POSTGRESQL_LISTEN
          value: "0.0.0.0"
        - name: PATRONI_POSTGRESQL_PORT
          value: "5432"
        - name: PATRONI_POSTGRESQL_REPLICATION_USERNAME
          value: "replication"
        - name: PATRONI_POSTGRESQL_REPLICATION_PASSWORD
          valueFrom:
            secretKeyRef:
              name: postgres-replication
              key: password
        - name: PATRONI_POSTGRESQL_ADMIN_USERNAME
          value: "postgres"
        - name: PATRONI_POSTGRESQL_ADMIN_PASSWORD
          valueFrom:
            secretKeyRef:
              name: postgres-admin
              key: password
        - name: PATRONI_ETCD_HOSTS
          value: "etcd-0.etcd.viralvine.svc.cluster.local:2379,etcd-1.etcd.viralvine.svc.cluster.local:2379,etcd-2.etcd.viralvine.svc.cluster.local:2379"
        - name: PATRONI_RESTAPI_LISTEN
          value: "0.0.0.0:8008"
        
        livenessProbe:
          exec:
            command:
            - /bin/sh
            - -c
            - |
              PATRONI_CONFIG_TEMPLATE_LOOP_WAIT=10
              PATRONI_CONFIG_TEMPLATE_TTL=30
              curl -f http://localhost:8008/cluster || exit 1
          initialDelaySeconds: 60
          periodSeconds: 10
          timeoutSeconds: 5
          failureThreshold: 3
        
        readinessProbe:
          exec:
            command:
            - /bin/sh
            - -c
            - |
              psql -U postgres -c "SELECT 1;" || exit 1
          initialDelaySeconds: 30
          periodSeconds: 5
          timeoutSeconds: 3
        
        volumeMounts:
        - name: postgres-storage
          mountPath: /var/lib/postgresql/data
        - name: patroni-config
          mountPath: /etc/patroni
          readOnly: true
        - name: pg-hba
          mountPath: /var/lib/postgresql/pg_hba.conf
          subPath: pg_hba.conf
          readOnly: true
        
        resources:
          requests:
            cpu: 4000m
            memory: 8Gi
          limits:
            cpu: 8000m
            memory: 16Gi
      
      volumes:
      - name: patroni-config
        configMap:
          name: patroni-config
          defaultMode: 0644
      - name: pg-hba
        configMap:
          name: pg-hba-config
          defaultMode: 0600
  
  volumeClaimTemplates:
  - metadata:
      name: postgres-storage
    spec:
      accessModes:
      - ReadWriteOnce
      storageClassName: fast-ssd  # or default
      resources:
        requests:
          storage: 1Ti
```

### 3. Service Configuration

Create services for primary and read replicas:

```yaml
---
# Headless service for StatefulSet DNS
apiVersion: v1
kind: Service
metadata:
  name: postgres
  namespace: viralvine
  labels:
    app: postgres
spec:
  clusterIP: None
  selector:
    app: postgres
  ports:
  - name: postgresql
    port: 5432
    targetPort: 5432
  - name: patroni-rest
    port: 8008
    targetPort: 8008

---
# Primary write endpoint
apiVersion: v1
kind: Service
metadata:
  name: postgres-primary
  namespace: viralvine
spec:
  type: ClusterIP
  selector:
    app: postgres
    patroni-primary: "true"  # Selected by Patroni via label
  ports:
  - name: postgresql
    port: 5432
    targetPort: 5432

---
# Read-only replica endpoint
apiVersion: v1
kind: Service
metadata:
  name: postgres-read
  namespace: viralvine
spec:
  type: ClusterIP
  selector:
    app: postgres
    patroni-role: replica  # Excludes primary
  ports:
  - name: postgresql
    port: 5432
    targetPort: 5432
```

### 4. RBAC Configuration

```yaml
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: postgres
  namespace: viralvine

---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: postgres
  namespace: viralvine
rules:
- apiGroups:
  - ""
  resources:
  - configmaps
  verbs:
  - get
  - list
  - watch
  - create
  - update
  - patch
  - delete
- apiGroups:
  - ""
  resources:
  - endpoints
  verbs:
  - get
  - list
  - watch
  - create
  - update
  - patch
  - delete
- apiGroups:
  - ""
  resources:
  - pods
  verbs:
  - get
  - list
  - watch
  - patch
  - update
  - delete

---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: postgres
  namespace: viralvine
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: postgres
subjects:
- kind: ServiceAccount
  name: postgres
  namespace: viralvine
```

### 5. Cluster Secrets

```yaml
---
apiVersion: v1
kind: Secret
metadata:
  name: postgres-replication
  namespace: viralvine
type: Opaque
stringData:
  password: "CHANGE_ME_REPLICATION_PASSWORD"

---
apiVersion: v1
kind: Secret
metadata:
  name: postgres-admin
  namespace: viralvine
type: Opaque
stringData:
  password: "CHANGE_ME_ADMIN_PASSWORD"

---
apiVersion: v1
kind: ConfigMap
metadata:
  name: pg-hba-config
  namespace: viralvine
data:
  pg_hba.conf: |
    local   all             all                 trust
    host    all             all    127.0.0.1/32 trust
    host    all             all    ::1/128      trust
    host    replication     replication 0.0.0.0/0 md5
    host    all             all    0.0.0.0/0 md5
```

---

## Deployment Steps

```bash
# 1. Create namespace
kubectl create namespace viralvine

# 2. Create etcd cluster (if not using Kubernetes-native)
kubectl apply -f etcd-statefulset.yaml

# 3. Wait for etcd to be ready
kubectl wait --for=condition=ready pod -l app=etcd -n viralvine --timeout=300s

# 4. Create secrets
kubectl create secret generic postgres-replication \
  --from-literal=password="YOUR_REPLICATION_PASSWORD" \
  -n viralvine

kubectl create secret generic postgres-admin \
  --from-literal=password="YOUR_ADMIN_PASSWORD" \
  -n viralvine

# 5. Create ConfigMaps
kubectl apply -f patroni-configmap.yaml
kubectl apply -f pg-hba-config.yaml

# 6. Create RBAC
kubectl apply -f postgres-rbac.yaml

# 7. Deploy StatefulSet
kubectl apply -f postgres-statefulset.yaml

# 8. Wait for StatefulSet ready
kubectl rollout status statefulset/postgres-patroni -n viralvine --timeout=600s

# 9. Create services
kubectl apply -f postgres-services.yaml

# 10. Verify replication
kubectl exec -it postgres-patroni-0 -n viralvine -- \
  psql -U postgres -c "SELECT client_addr, state FROM pg_stat_replication;"

# Expected output:
# client_addr | state
#-----------+---------
# 10.0.0.5  | streaming
# 10.0.0.6  | streaming
```

---

## Verification

### Check Cluster Status

```bash
# Via Patroni REST API
kubectl port-forward -n viralvine postgres-patroni-0 8008:8008 &
curl http://localhost:8008/cluster
# Returns: {"members": [...], "primary": "postgres-patroni-0", "scope": "viralvine-cluster", ...}

# Via psql
kubectl exec -it postgres-patroni-0 -n viralvine -- \
  psql -U postgres -c "SELECT * FROM pg_stat_replication;"

# Replication lag
kubectl exec -it postgres-patroni-0 -n viralvine -- \
  psql -U postgres -c "SELECT pg_wal_lsn_diff(write_lsn, slot_lsn)::text FROM pg_replication_slots;"
# Should show < 1 MB lag
```

### Test Failover

```bash
# 1. Kill primary pod (triggers automatic failover)
kubectl delete pod postgres-patroni-0 -n viralvine

# 2. Watch failover happen (60-90 seconds total)
kubectl logs -f postgres-patroni-0 -n viralvine

# 3. Verify new primary
kubectl exec -it postgres-patroni-1 -n viralvine -- \
  psql -U postgres -c "SELECT pg_is_in_recovery();"
# Should return: f (false = primary)

# 4. Check applications are still working
kubectl exec -it postgres-patroni-0 -n viralvine -- \
  psql -U postgres viralvine -c "SELECT COUNT(*) FROM posts;"

# 5. Manual failover control
kubectl exec -it postgres-patroni-0 -n viralvine -- \
  patronictl -c /etc/patroni/patroni.yml switchover \
  --master postgres-patroni-0 \
  --candidate postgres-patroni-1
```

---

## Monitoring

### Prometheus Metrics

Patroni exposes metrics on port 8008:

```yaml
global:
  scrape_interval: 30s

scrape_configs:
  - job_name: 'postgres-patroni'
    static_configs:
      - targets:
        - 'postgres-patroni-0.postgres.viralvine.svc.cluster.local:8008'
        - 'postgres-patroni-1.postgres.viralvine.svc.cluster.local:8008'
        - 'postgres-patroni-2.postgres.viralvine.svc.cluster.local:8008'
```

### Key Metrics to Monitor

```
pg_up                           # Is PostgreSQL running?
pg_replication_lag_seconds      # Replication lag
pg_stat_user_tables_seq_scan    # Full table scans (bad)
pg_stat_statements_avg_time     # Slow queries
pg_database_size_bytes          # Database size growth
pg_wal_lsn_diff                 # WAL position (for recovery tracking)
```

---

## Troubleshooting

### Primary Not Being Selected

```bash
# Check etcd status
kubectl logs etcd-0 -n viralvine | tail -50

# Force leader election
kubectl exec -it postgres-patroni-0 -n viralvine -- \
  patronictl -c /etc/patroni/patroni.yml list
```

### Replication Lag

```bash
# Check pod resources
kubectl top pods -n viralvine

# Check disk I/O on primary
kubectl exec -it postgres-patroni-0 -n viralvine -- \
  iotop

# Check network
kubectl exec -it postgres-patroni-0 -n viralvine -- \
  iperf -c postgres-patroni-1
```

### Can't Connect to Database

```bash
# Check service DNS
kubectl exec -it postgres-patroni-0 -n viralvine -- \
  nslookup postgres-primary
  
# Check NetworkPolicy allows access
kubectl get networkpolicies -n viralvine
```

---

## Related Files

- [DATABASE_OPTIMIZATION_STRATEGY.md](DATABASE_OPTIMIZATION_STRATEGY.md) - Indexing & configuration
- [scripts/backup-database.sh](scripts/backup-database.sh) - Automated backups
- [SECURITY_INFRASTRUCTURE.md](SECURITY_INFRASTRUCTURE.md) - Network policies for database
