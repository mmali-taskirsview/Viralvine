# GraphQL API Deployment & Operations

## Overview

Complete deployment guide for ViralVine's Apollo GraphQL federation across Kubernetes, including monitoring, troubleshooting, and operational runbooks.

---

## Part 1: Kubernetes Deployment Architecture

### Full Deployment Stack

```yaml
# graphql-deployment.yaml - Complete GraphQL stack deployment

---
# 1. Namespace
apiVersion: v1
kind: Namespace
metadata:
  name: graphql
  labels:
    name: graphql

---
# 2. ConfigMap - Apollo Server Configuration
apiVersion: v1
kind: ConfigMap
metadata:
  name: apollo-config
  namespace: graphql
data:
  apollo.yaml: |
    introspection: true
    debug: true
    persistedQueries:
      ttl: 300
    cacheControl:
      defaultMaxAge: 3600
    plugins:
      - apollo-server-plugin-log-operations
      - apollo-server-plugin-error-handler
    
  gateway-config.yaml: |
    apollo:
      key: ${APOLLO_KEY}
      graph: ${APOLLO_GRAPH_ID}
    subgraphs:
      backend:
        introspectionUrl: http://backend-service:3000/graphql
        pollIntervalInMs: 10000
      rust-api:
        introspectionUrl: http://rust-api-service:8000/graphql
        pollIntervalInMs: 10000
      search:
        introspectionUrl: http://elasticsearch-service:9200/graphql
        pollIntervalInMs: 10000

---
# 3. Secret - API Keys and Credentials
apiVersion: v1
kind: Secret
metadata:
  name: graphql-secrets
  namespace: graphql
type: Opaque
stringData:
  jwt-secret: "your-jwt-secret-key-here"
  apollo-key: "service:your-apollo-key@prod"
  apollo-graph-id: "YourGraphID@prod"
  sentry-dsn: "https://xxx@sentry.io/xxx"
  datadog-api-key: "your-datadog-api-key"
  redis-password: "your-redis-password"

---
# 4. ServiceAccount + RBAC
apiVersion: v1
kind: ServiceAccount
metadata:
  name: graphql-server
  namespace: graphql

---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: graphql-server
  namespace: graphql
rules:
- apiGroups: [""]
  resources: ["pods"]
  verbs: ["get", "list", "watch"]
- apiGroups: [""]
  resources: ["endpoints"]
  verbs: ["get", "list", "watch"]

---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: graphql-server
  namespace: graphql
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: graphql-server
subjects:
- kind: ServiceAccount
  name: graphql-server
  namespace: graphql

---
# 5. StatefulSet - Apollo Gateway with Federation
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: apollo-gateway
  namespace: graphql
spec:
  serviceName: apollo-gateway
  replicas: 3  # HA across 3 pods
  selector:
    matchLabels:
      app: apollo-gateway
  template:
    metadata:
      labels:
        app: apollo-gateway
      annotations:
        prometheus.io/scrape: "true"
        prometheus.io/port: "9090"
        prometheus.io/path: "/metrics"
    spec:
      serviceAccountName: graphql-server
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        fsGroup: 1000
      terminationGracePeriodSeconds: 30
      
      affinity:
        # Spread across nodes for HA
        podAntiAffinity:
          preferredDuringSchedulingIgnoredDuringExecution:
          - weight: 100
            podAffinityTerm:
              labelSelector:
                matchExpressions:
                - key: app
                  operator: In
                  values:
                  - apollo-gateway
              topologyKey: kubernetes.io/hostname
      
      containers:
      - name: apollo-gateway
        image: viralvine/apollo-gateway:1.0.0
        imagePullPolicy: IfNotPresent
        
        ports:
        - name: http
          containerPort: 4000
          protocol: TCP
        - name: metrics
          containerPort: 9090
          protocol: TCP
        
        env:
        - name: NODE_ENV
          value: "production"
        - name: PORT
          value: "4000"
        - name: LOG_LEVEL
          value: "debug"
        
        # Federation subgraph URLs
        - name: BACKEND_GRAPH_URL
          value: "http://backend-service.api.svc.cluster.local:3000/graphql"
        - name: RUST_GRAPH_URL
          value: "http://rust-api-service.api.svc.cluster.local:8000/graphql"
        - name: SEARCH_GRAPH_URL
          value: "http://elasticsearch-service.search.svc.cluster.local:9200/graphql"
        
        # Redis for caching
        - name: REDIS_URL
          value: "redis-cluster.cache.svc.cluster.local:6379"
        - name: REDIS_PASSWORD
          valueFrom:
            secretKeyRef:
              name: graphql-secrets
              key: redis-password
        
        # Apollo Studio
        - name: APOLLO_KEY
          valueFrom:
            secretKeyRef:
              name: graphql-secrets
              key: apollo-key
        - name: APOLLO_GRAPH_ID
          valueFrom:
            secretKeyRef:
              name: graphql-secrets
              key: apollo-graph-id
        
        # Error tracking
        - name: SENTRY_DSN
          valueFrom:
            secretKeyRef:
              name: graphql-secrets
              key: sentry-dsn
        
        # JWT
        - name: JWT_SECRET
          valueFrom:
            secretKeyRef:
              name: graphql-secrets
              key: jwt-secret
        
        resources:
          requests:
            cpu: 500m
            memory: 512Mi
          limits:
            cpu: 1000m
            memory: 1Gi
        
        # Liveness probe - restart if serving > 5xx errors
        livenessProbe:
          httpGet:
            path: /.well-known/apollo/server-health
            port: http
            scheme: HTTP
          initialDelaySeconds: 30
          periodSeconds: 10
          timeoutSeconds: 5
          failureThreshold: 3
        
        # Readiness probe - remove from load balancer if unhealthy
        readinessProbe:
          httpGet:
            path: /.well-known/apollo/server-health
            port: http
            scheme: HTTP
          initialDelaySeconds: 10
          periodSeconds: 5
          timeoutSeconds: 3
          failureThreshold: 2
        
        # Graceful shutdown
        lifecycle:
          preStop:
            exec:
              command: ["/bin/sh", "-c", "sleep 15"]
        
        securityContext:
          allowPrivilegeEscalation: false
          readOnlyRootFilesystem: true
          capabilities:
            drop:
            - ALL
        
        volumeMounts:
        - name: tmp
          mountPath: /tmp
        - name: config
          mountPath: /app/config
          readOnly: true
      
      volumes:
      - name: tmp
        emptyDir: {}
      - name: config
        configMap:
          name: apollo-config

  volumeClaimTemplates:
  - metadata:
      name: logs
    spec:
      accessModes: [ "ReadWriteOnce" ]
      storageClassName: fast-ssd
      resources:
        requests:
          storage: 5Gi

---
# 6. Service - Headless + LoadBalancer
apiVersion: v1
kind: Service
metadata:
  name: apollo-gateway-headless
  namespace: graphql
spec:
  clusterIP: None
  selector:
    app: apollo-gateway
  ports:
  - name: http
    port: 4000
    targetPort: http
    protocol: TCP

---
apiVersion: v1
kind: Service
metadata:
  name: apollo-gateway
  namespace: graphql
  annotations:
    service.beta.kubernetes.io/aws-load-balancer-type: "nlb"
spec:
  type: LoadBalancer
  selector:
    app: apollo-gateway
  sessionAffinity: ClientIP  # Sticky sessions for persistent connections
  sessionAffinityConfig:
    clientIP:
      timeoutSeconds: 10800
  ports:
  - name: http
    port: 80
    targetPort: 4000
    protocol: TCP
  - name: https
    port: 443
    targetPort: 4000
    protocol: TCP
    # TLS termination via Ingress/ALB

---
# 7. Ingress - HTTPS with cert-manager
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: graphql-cert
  namespace: graphql
spec:
  secretName: graphql-cert-tls
  commonName: api.viralvine.io
  dnsNames:
  - api.viralvine.io
  - "*.api.viralvine.io"
  issuerRef:
    name: letsencrypt-prod
    kind: ClusterIssuer

---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: apollo-gateway
  namespace: graphql
  annotations:
    cert-manager.io/cluster-issuer: "letsencrypt-prod"
    nginx.ingress.kubernetes.io/proxy-body-size: "10m"
    nginx.ingress.kubernetes.io/proxy-request-buffering: "off"
    nginx.ingress.kubernetes.io/websocket-services: "apollo-gateway"
    nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"
    nginx.ingress.kubernetes.io/proxy-send-timeout: "3600"
spec:
  ingressClassName: nginx
  tls:
  - hosts:
    - api.viralvine.io
    secretName: graphql-cert-tls
  rules:
  - host: api.viralvine.io
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: apollo-gateway
            port:
              number: 4000
      - path: /graphql
        pathType: Exact
        backend:
          service:
            name: apollo-gateway
            port:
              number: 4000
      - path: /.well-known/apollo/server-health
        pathType: Exact
        backend:
          service:
            name: apollo-gateway
            port:
              number: 4000

---
# 8. HorizontalPodAutoscaler
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: apollo-gateway-hpa
  namespace: graphql
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: StatefulSet
    name: apollo-gateway
  minReplicas: 3
  maxReplicas: 10
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 70
  - type: Resource
    resource:
      name: memory
      target:
        type: Utilization
        averageUtilization: 80
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 300
      policies:
      - type: Percent
        value: 50
        periodSeconds: 60
    scaleUp:
      stabilizationWindowSeconds: 60
      policies:
      - type: Percent
        value: 100
        periodSeconds: 30
      - type: Pods
        value: 2
        periodSeconds: 30
      selectPolicy: Max

---
# 9. PodDisruptionBudget - Ensure availability during node maintenance
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: apollo-gateway-pdb
  namespace: graphql
spec:
  minAvailable: 2
  selector:
    matchLabels:
      app: apollo-gateway

---
# 10. NetworkPolicy - Restrict ingress
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: apollo-gateway-netpol
  namespace: graphql
spec:
  podSelector:
    matchLabels:
      app: apollo-gateway
  policyTypes:
  - Ingress
  - Egress
  ingress:
  - from:
    - namespaceSelector:
        matchLabels:
          name: ingress-nginx
    ports:
    - protocol: TCP
      port: 4000
  - from:
    - namespaceSelector:
        matchLabels:
          name: monitoring
    ports:
    - protocol: TCP
      port: 9090
  egress:
  # Allow DNS
  - to:
    - namespaceSelector:
        matchLabels:
          name: kube-system
    ports:
    - protocol: UDP
      port: 53
  # Allow Redis
  - to:
    - namespaceSelector:
        matchLabels:
          name: cache
    ports:
    - protocol: TCP
      port: 6379
  # Allow subgraph access
  - to:
    - namespaceSelector:
        matchLabels:
          name: api
    - namespaceSelector:
        matchLabels:
          name: search
    ports:
    - protocol: TCP
      port: 3000
    - protocol: TCP
      port: 8000
    - protocol: TCP
      port: 9200
  # Allow external HTTPS for Apollo Studio
  - to:
    - ipBlock:
        cidr: 0.0.0.0/0
    ports:
    - protocol: TCP
      port: 443

---
# 11. ServiceMonitor - Prometheus scraping
apiVersion: monitoring.coreos.com/v1
kind: ServiceMonitor
metadata:
  name: apollo-gateway
  namespace: graphql
  labels:
    release: prometheus
spec:
  selector:
    matchLabels:
      app: apollo-gateway
  endpoints:
  - port: metrics
    interval: 30s
    path: /metrics
```

---

## Part 2: Monitoring & Metrics

### Prometheus Alerting Rules

```yaml
# graphql-monitoring.yaml

apiVersion: v1
kind: ConfigMap
metadata:
  name: graphql-alerts
  namespace: graphql
data:
  graphql-rules.yaml: |
    groups:
    - name: apollo-gateway
      interval: 30s
      rules:
      
      # High error rate
      - alert: GraphQLHighErrorRate
        expr: |
          rate(apollo_gateway_errors_total[5m]) > 0.05
        for: 5m
        labels:
          severity: critical
        annotations:
          summary: "GraphQL gateway high error rate"
          description: "Error rate: {{ $value | humanizePercentage }}"
      
      # High latency
      - alert: GraphQLHighLatency
        expr: |
          histogram_quantile(0.95, rate(apollo_gateway_request_duration_ms_bucket[5m])) > 1000
        for: 10m
        labels:
          severity: warning
        annotations:
          summary: "GraphQL gateway high latency"
          description: "P95 latency: {{ $value }}ms"
      
      # Query complexity exceeded
      - alert: GraphQLQueryComplexityExceeded
        expr: |
          rate(apollo_gateway_query_complexity_limit_exceeded_total[5m]) > 10
        for: 5m
        labels:
          severity: high
        annotations:
          summary: "Many queries exceeding complexity limit"
          description: "Rate: {{ $value }} queries/sec"
      
      # Federation composition failures
      - alert: GraphQLCompositionFailed
        expr: |
          apollo_gateway_composition_errors_total > 0
        for: 1m
        labels:
          severity: critical
        annotations:
          summary: "GraphQL composition failed"
          description: "Cannot compose federated schema"
      
      # Subgraph unreachable
      - alert: GraphQLSubgraphUnreachable
        expr: |
          apollo_gateway_subgraph_health{status="unreachable"} == 1
        for: 2m
        labels:
          severity: critical
        annotations:
          summary: "Subgraph {{ $labels.subgraph }} unreachable"
      
      # High memory usage
      - alert: GraphQLMemoryHigh
        expr: |
          container_memory_usage_bytes{pod=~"apollo-gateway-.*"} / 1024 / 1024 > 900
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "GraphQL pod {{ $labels.pod }} high memory"
          description: "Memory: {{ $value }}MB / 1GB"
      
      # Pod restart loop
      - alert: GraphQLPodRestartLoop
        expr: |
          rate(kube_pod_container_status_restarts_total{pod=~"apollo-gateway-.*"}[15m]) > 0.1
        for: 5m
        labels:
          severity: high
        annotations:
          summary: "GraphQL pod {{ $labels.pod }} restarting"
```

### Grafana Dashboard

```json
{
  "dashboard": {
    "title": "Apollo GraphQL Gateway",
    "panels": [
      {
        "title": "Request Rate",
        "targets": [
          {
            "expr": "rate(apollo_gateway_requests_total[1m])"
          }
        ],
        "type": "graph"
      },
      {
        "title": "Error Rate",
        "targets": [
          {
            "expr": "rate(apollo_gateway_errors_total[1m]) / rate(apollo_gateway_requests_total[1m])"
          }
        ],
        "type": "graph"
      },
      {
        "title": "Latency (P50/P95/P99)",
        "targets": [
          {
            "expr": "histogram_quantile(0.50, rate(apollo_gateway_request_duration_ms_bucket[5m]))"
          },
          {
            "expr": "histogram_quantile(0.95, rate(apollo_gateway_request_duration_ms_bucket[5m]))"
          },
          {
            "expr": "histogram_quantile(0.99, rate(apollo_gateway_request_duration_ms_bucket[5m]))"
          }
        ],
        "type": "graph"
      },
      {
        "title": "Active Connections",
        "targets": [
          {
            "expr": "apollo_gateway_ws_connections_active"
          }
        ],
        "type": "stat"
      },
      {
        "title": "Query Complexity Distribution",
        "targets": [
          {
            "expr": "histogram_quantile(0.99, rate(apollo_gateway_query_complexity_bucket[5m]))"
          }
        ],
        "type": "graph"
      },
      {
        "title": "Cache Hit Rate",
        "targets": [
          {
            "expr": "rate(apollo_gateway_cache_hits_total[5m]) / (rate(apollo_gateway_cache_hits_total[5m]) + rate(apollo_gateway_cache_misses_total[5m]))"
          }
        ],
        "type": "stat"
      },
      {
        "title": "Subgraph Health",
        "targets": [
          {
            "expr": "apollo_gateway_subgraph_health"
          }
        ],
        "type": "table"
      }
    ]
  }
}
```

---

## Part 3: Operational Runbooks

### Startup Checklist

```markdown
## Pre-Deployment Checklist

### 24 Hours Before
- [ ] Verify all subgraph services are available
- [ ] Check Apollo Studio connectivity
- [ ] Review logs from current deployment
- [ ] Verify Redis cluster health
- [ ] Ensure database replicas are in sync
- [ ] Check DNS resolution for all services

### 1 Hour Before
- [ ] Run smoke tests locally
- [ ] Verify staging environment is working
- [ ] Check all secrets are present
- [ ] Verify image is available in registry
- [ ] Review CHANGELOG since last deployment

### During Deployment
```bash
# 1. Apply manifests (blue-green)
kubectl apply -f graphql-deployment.yaml --namespace=graphql

# 2. Wait for StatefulSet rollout
kubectl rollout status statefulset/apollo-gateway -n graphql

# 3. Verify health
kubectl get pods -n graphql -l app=apollo-gateway
kubectl port-forward svc/apollo-gateway 4000:4000 -n graphql

# 4. Run smoke tests
curl -X POST http://localhost:4000/graphql \
  -H "Content-Type: application/json" \
  -d '{
    "query": "{ __schema { types { name } } }"
  }'

# 5. Monitor metrics
watch 'kubectl top pods -n graphql'
```

### Post-Deployment
- [ ] Verify all 3 replicas are running
- [ ] Check error rate (should be < 0.1%)
- [ ] Monitor latency (P95 < 200ms)
- [ ] Verify subgraph composition succeeded
- [ ] Check Apollo Studio is receiving metrics
- [ ] Monitor logs for errors

---

### Troubleshooting Runbook

#### Issue: High Error Rate

```bash
# 1. Check pod logs
kubectl logs deployment/apollo-gateway -n graphql -f

# 2. Check service connectivity
kubectl exec -it apollo-gateway-0 -n graphql -- bash
$ curl http://backend-service.api.svc.cluster.local:3000/graphql

# 3. Check subgraph health
$ curl http://localhost:4000/graphql -d '{
  "query": "{\n  _service {\n    sdl\n  }\n}"
}'

# 4. Check Redis connectivity
$ redis-cli -h redis-cluster.cache.svc.cluster.local --latency

# 5. Review recent errors in Apollo Studio
```

#### Issue: Memory Leak

```bash
# 1. Get memory usage trend
kubectl top pod apollo-gateway-0 -n graphql --containers

# 2. Enable heap snapshots
kubectl exec apollo-gateway-0 -n graphql -- node --inspect

# 3. Analyze with external profiler
# Connect: chrome://inspect and add apollo-gateway-0 port

# 4. If confirmed leak, restart pod
kubectl delete pod apollo-gateway-0 -n graphql

# 5. Create incident ticket
```

#### Issue: Subgraph Unavailable

```bash
# 1. Check which subgraph is down
kubectl logs apollo-gateway-0 -n graphql | grep "subgraph"

# 2. Check target service
kubectl get svc -A | grep backend

# 3. Port-forward to diagnose
kubectl port-forward svc/backend-service 3000:3000 -n api

# 4. Test directly
curl http://localhost:3000/graphql

# 5. If backend down, escalate to API team
# If network issue, check NetworkPolicy
```

---

## Part 4: Deployment Commands

```bash
# Namespace setup
kubectl create namespace graphql

# Deploy entire stack
kubectl apply -f graphql-deployment.yaml

# View deployment status
kubectl get all -n graphql

# Stream logs
kubectl logs -f deployment/apollo-gateway -n graphql

# Port-forward for local testing
kubectl port-forward svc/apollo-gateway 4000:4000 -n graphql

# Execute query via port-forward
curl -X POST http://localhost:4000/graphql \
  -H "Content-Type: application/json" \
  -d '{"query": "{ user(id: 1) { username } }"}'

# Restart deployment
kubectl rollout restart deployment/apollo-gateway -n graphql

# Rollback to previous version
kubectl rollout undo deployment/apollo-gateway -n graphql

# Scale manually (HPA takes over if configured)
kubectl scale statefulset apollo-gateway --replicas=5 -n graphql

# Check HPA status
kubectl get hpa -n graphql -w

# View resource usage
kubectl top pods -n graphql
kubectl top nodes
```

---

## Part 5: Performance Tuning Parameters

```yaml
# Recommended configurations for different scales

# Small cluster (< 10K DAU)
replicas: 2
cpu: 250m
memory: 256Mi
queryComplexityLimit: 5000
maxConnectionsPerServer: 1000

# Medium cluster (10K - 100K DAU)
replicas: 3
cpu: 500m
memory: 512Mi
queryComplexityLimit: 10000
maxConnectionsPerServer: 5000

# Large cluster (> 100K DAU)
replicas: 5+
cpu: 1000m
memory: 1Gi
queryComplexityLimit: 15000
maxConnectionsPerServer: 10000
```

---

Related: [GRAPHQL_API_GUIDE.md](GRAPHQL_API_GUIDE.md), [WEBSOCKET_SUBSCRIPTIONS_GUIDE.md](WEBSOCKET_SUBSCRIPTIONS_GUIDE.md), [QUERY_OPTIMIZATION.md](QUERY_OPTIMIZATION.md)
