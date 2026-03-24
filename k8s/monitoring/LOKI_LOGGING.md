# Loki Logging Stack Documentation

**Version**: 1.0  
**Last Updated**: March 18, 2026  
**Status**: Production Ready

## Overview

Loki is a cost-effective log aggregation system designed for Kubernetes. Unlike traditional logging stacks (ELK), Loki:
- Uses labels instead of indexing full text (lower storage)
- Integrates natively with Prometheus/Grafana
- Lightweight and easy to operate
- Scales horizontally

**Components**:
- **Loki**: Log aggregation and storage
- **Promtail**: Agent that scrapes logs from Kubernetes
- **Grafana**: Log visualization and exploration

## Architecture

```
┌─────────────────────────────────────────┐
│     Kubernetes Nodes                    │
├─────────────┬────────────┬──────────────┤
│  Pod Logs   │ Syslog    │  Docker      │
│             │           │  Container   │
└──────┬──────┴─────┬──────┴──────────────┘
       │            │
       └────┬───────┘
            │
        Promtail (DaemonSet)
            │
            ↓
        Loki (Aggregator)
            │
        ┌───┴────┐
        ↓        ↓
    Storage   Metrics
    (50Gi)
        │
        └──→ Grafana
            │
            └──→ Alerts
```

## Installation

### 1. Deploy Loki Stack

```bash
# Deploy Loki and Promtail
kubectl apply -f k8s/monitoring/loki-promtail.yaml

# Verify deployment
kubectl get pods -n monitoring | grep loki
kubectl get pods -n monitoring | grep promtail

# Check logs
kubectl logs -f deployment/loki -n monitoring
kubectl logs -f daemonset/promtail -n monitoring | head -20
```

### 2. Configure Grafana Datasource

Add Loki as a datasource in Grafana:

```bash
# Port-forward Grafana
kubectl port-forward svc/grafana -n monitoring 3000:80 &

# Navigate to http://localhost:3000
# Configuration → Data Sources → Add data source
# Select Loki
# URL: http://loki:3100
# Save & test
```

### 3. Create Log Dashboards

Once Loki datasource is added, create panels that query logs:

```yaml
# Example panel in Grafana
- Type: Logs
- Data Source: Loki
- Query: {namespace="viralvine"}
```

## Log Scraping Configuration

### Promtail Scrape Configs

Promtail discovers pods and scrapes logs using these patterns:

#### 1. Kubernetes Pod Logs
```yaml
- job_name: kubernetes-pods
  kubernetes_sd_configs:
  - role: pod
  
# Automatically scrapes logs from all pods with labels:
# namespace, pod, container, app
```

#### 2. Logs to Forward
- Container stdout/stderr
- Kubernetes event logs
- Kubelet logs
- System logs (if node-local storage)

#### 3. Label Assignment
Logs are labeled with:
```
namespace=<pod-namespace>
pod=<pod-name>
container=<container-name>
app=<pod-label-app>
node=<node-name>
```

## Query Logs Using LogQL

### LogQL Syntax

```
{label="value"} | filter_expression | parser_expression
```

### Basic Queries

#### 1. Query by Namespace

```logql
# All logs from viralvine namespace
{namespace="viralvine"}

# Logs from backend pods
{namespace="viralvine",app="backend"}

# Logs from specific container
{namespace="viralvine",container="backend"}
```

#### 2. Filter Operations

```logql
# Logs containing "error"
{namespace="viralvine"} |= "error"

# Logs NOT containing "info"
{namespace="viralvine"} != "info"

# Regex match
{namespace="viralvine"} |~ "ERROR|WARN"

# JSON field extraction
{namespace="viralvine"} | json | status="500"
```

#### 3. Parser Expressions

```logql
# JSON parsing
{namespace="viralvine"} | json

# Logfmt parsing (key=value format)
{namespace="viralvine"} | logfmt

# Extract specific field
{namespace="viralvine"} | json | level="error" | message

# Regex extraction
{namespace="viralvine"} | regexp "(?P<level>\w+) (?P<msg>.*)"
```

### Advanced Queries

#### Error Logs
```logql
# All error logs from viralvine
{namespace="viralvine"} |= "ERROR"

# Error logs with status codes
{namespace="viralvine"} | json | status >= "500"

# Errors by container
{namespace="viralvine"} |= "ERROR" | json | preferred_labels=container, status
```

#### Performance Logs
```logql
# Slow requests (duration > 1000ms)
{namespace="viralvine"} 
  | json 
  | duration > 1000 
  | line_format "{{.method}} {{.path}} - {{.duration}}ms"

# High memory consumption
{namespace="viralvine"}
  | json
  | memory_mb > 500
```

#### Request Traces
```logql
# Find request by trace ID
{namespace="viralvine"} |= "trace_id=abc123"

# Request lifecycle
{namespace="viralvine"} 
  | json 
  | trace_id="abc123" 
  | line_format "{{.timestamp}} {{.level}} {{.message}}"
```

### Metric Aggregation

```logql
# Count logs over time
count_over_time({namespace="viralvine"}[5m])

# Rate of errors
sum(rate({namespace="viralvine"} |= "ERROR" [5m]))

# Requests per container
sum(rate({namespace="viralvine"} [1m])) by (container)

# Error rate
sum(rate({namespace="viralvine"} |= "ERROR" [5m])) by (app)
  /
sum(rate({namespace="viralvine"} [5m])) by (app)
```

## Common Log Queries for ViralVine

### Backend Application Logs

```logql
# All backend logs
{namespace="viralvine",app="backend"}

# Backend errors only
{namespace="viralvine",app="backend"} |= "ERROR"

# Slow backend requests
{namespace="viralvine",app="backend"}
  | json
  | status = "200"
  | duration > 500
  | line_format "{{.method}} {{.path}} {{.duration}}ms"

# Failed database queries
{namespace="viralvine",app="backend"} |= "db_error"
```

### Rust API Logs

```logql
# All API logs
{namespace="viralvine",app="api"}

# API latency
{namespace="viralvine",app="api"}
  | json
  | line_format "{{.path}} {{.latency_ms}}ms"

# API request distribution
sum(rate({namespace="viralvine",app="api"} [1m])) by (method, path)
```

### Database Logs

```logql
# PostgreSQL logs
{namespace="viralvine",app="postgres"}

# Slow queries
{namespace="viralvine",app="postgres"} |= "duration"
  | json
  | duration > 1000

# Connection errors
{namespace="viralvine",app="postgres"} |= "connection"
```

### Ingress/Nginx Logs

```logql
# Nginx access logs
{namespace="viralvine",app="nginx"}

# 5xx errors
{namespace="viralvine",app="nginx"} | json | status >= 500

# Request rate by path
sum(rate({namespace="viralvine",app="nginx"} [1m])) by (request_uri)

# Top slow requests
topk(10, {namespace="viralvine",app="nginx"} 
  | json 
  | request_time > 1)
```

## Log Retention

### Configuration

Default retention: **30 days** (720 hours)

```yaml
# In loki-config.yaml
table_manager:
  retention_deletes_enabled: true
  retention_period: 720h  # 30 days
```

### Modifying Retention

```bash
# Edit Loki ConfigMap
kubectl edit configmap loki-config -n monitoring

# Change retention_period:
# retention_period: 1440h  # 60 days
# or
# retention_period: 336h   # 14 days

# Restart Loki
kubectl rollout restart deployment/loki -n monitoring
```

### Storage Calculation

```
Estimated daily logs:
- Backend: ~100 MB/day
- API: ~50 MB/day
- Database: ~30 MB/day
- Nginx: ~50 MB/day
- System: ~20 MB/day

Total: ~250 MB/day
30-day retention: ~7.5 GB

Configured size: 50 GB (provides ~200 days buffer)
```

## Grafana Integration

### Add Loki Datasource

```yaml
# Grafana Configuration
Datasources:
  - Name: Loki
    Type: Loki
    URL: http://loki:3100
    Access: Server (default)
    Is Default: false
```

### Create Log Panels

**Panel Configuration**:
```yaml
Panel Type: Logs
Datasource: Loki
LogQL Query: {namespace="viralvine"}
Options:
  Show Labels (show or hide log labels)
  Unique Labels (show unique labels in logs)
  Wrap Log Message (wrap long log lines)
```

### Log Exploration Dashboard

Example dashboard showing:
1. **Recent Errors** - Table of recent error logs
2. **Error Rate** - Graph of error count over time
3. **Logs by Service** - Breakdown by app label
4. **Request Latency** - P95/P99 latency from logs
5. **Raw Logs** - Raw log viewer with search

## Troubleshooting

### Issue: No logs appearing in Loki

**Check**:
1. Promtail pods running: `kubectl get pods -n monitoring | grep promtail`
2. Promtail logs: `kubectl logs daemonset/promtail -n monitoring`
3. Loki logs: `kubectl logs deployment/loki -n monitoring`

**Solution**:
```bash
# Check if Promtail can connect to Loki
kubectl exec daemonset/promtail -n monitoring -- \
  curl -v http://loki:3100/ready

# Check if logs being collected
kubectl logs daemonset/promtail -n monitoring | grep -i "push\|error"
```

### Issue: High Loki storage usage

**Check**:
1. Storage usage: `kubectl exec deployment/loki -n monitoring -- df -h /loki`
2. Retention setting: `kubectl get configmap loki-config -n monitoring -o yaml | grep retention`

**Solutions**:
```bash
# 1. Reduce retention
kubectl edit configmap loki-config -n monitoring
# Change: retention_period: 360h  (15 days instead of 30)

# 2. Reduce log ingestion rate
# Lower scrape_interval or filter unnecessary labels

# 3. Disable verbose logging
# In promtail config, reduce log level
```

### Issue: Query returning no results

**Check**:
1. Pod is running: `kubectl get pods -n viralvine`
2. Logs exist: `kubectl logs -f deployment/backend -n viralvine`
3. Label names: In Grafana, use {__error__=""} to see available labels

**Solution**:
```logql
# Start with basic query
{namespace="viralvine"}

# Add labels one at a time
{namespace="viralvine", app="backend"}

# Then add filters
{namespace="viralvine", app="backend"} |= "error"
```

## Performance Optimization

### Query Optimization

```logql
# ❌ Slow - queries all namespaces
{} |= "error"

# ✅ Fast - limited labels
{namespace="viralvine",app="backend"} |= "error"

# ❌ Slow - regex on all logs
{namespace="viralvine"} |~ ".*error.*"

# ✅ Fast - exact match
{namespace="viralvine"} |= "error"
```

### Indexing Strategy

Loki indexes by label combinations:
```yaml
# Indexed labels (indexed by default)
- namespace
- pod
- container
- app

# Don't add too many unique labels to avoid cardinality explosion
# Good: Small set of well-known labels
# Bad: Random IDs, timestamps as labels
```

### Caching

Loki caches query results:
```yaml
query_range:
  results_cache:
    cache:
      default_validity: 1m
```

## Alerts from Logs

### Pattern-based Alerts

Create Prometheus metrics from logs using Loki:

```yaml
# In Prometheus rules
- alert: HighErrorRate
  expr: |
    sum(rate({namespace="viralvine"} |= "ERROR" [5m])) by (app)
    /
    sum(rate({namespace="viralvine"} [5m])) by (app)
    > 0.05
  for: 2m
```

## Log Shipping to External Systems

### Export Logs (if needed)

For compliance/archival, export logs to:
- S3 (object storage)
- GCS (Google Cloud Storage)
- Azure Blob
- Elasticsearch

Configure in `storage_config`:
```yaml
storage_config:
  s3:
    bucket: my-logs
    endpoint: s3.amazonaws.com
    access_key_id: xxx
    secret_access_key: xxx
```

## Production Deployment Checklist

- [ ] Loki deployed and healthy
- [ ] Promtail running on all nodes
- [ ] Logs appearing in Loki
- [ ] Grafana datasource configured
- [ ] Log dashboard created
- [ ] Retention policy set (30 days)
- [ ] Storage capacity adequate (50 GB)
- [ ] Backup procedures documented
- [ ] Alert rules created
- [ ] Team trained on LogQL
- [ ] On-call runbook includes log debugging

## Next Steps

### Phase 8d: Performance & Caching
- Distributed tracing (Jaeger)
- Profiling with pprof
- Query optimization

### Advanced Logging Features
- Log aggregation patterns
- Trace correlation
- Custom metric extraction
- Long-term log archival

## References

- [Loki Documentation](https://grafana.com/docs/loki/)
- [LogQL Query Language](https://grafana.com/docs/loki/latest/logql/)
- [Promtail Configuration](https://grafana.com/docs/loki/latest/clients/promtail/)
- [Loki Operators](https://grafana.com/docs/loki/latest/logql/log_queries/)

---

**Status**: ✅ Production Ready  
**Last Tested**: March 18, 2026  
**Maintained By**: DevOps Team
