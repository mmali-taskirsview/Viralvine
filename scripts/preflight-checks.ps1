#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Pre-flight checks script for ViralVine Kubernetes deployment (Phase 14.5.2)
.DESCRIPTION
    Validates cluster readiness by checking:
    - Kubernetes version & connectivity
    - Required APIs (webhooks, CRDs, RBAC)
    - Resource availability (CPU, memory, storage)
    - Required controllers (cert-manager, ingress, monitoring)
    - Pod security policies
    - Network connectivity
.PARAMETER Cluster
    Kubernetes cluster context name
.PARAMETER Namespace
    Target namespace (default: viralvine-system)
.PARAMETER Strict
    Fail on warnings (exit code 2)
.EXAMPLE
    .\preflight-checks.ps1 -Cluster my-cluster -Namespace viralvine-prod -Strict
#>

param(
    [string]$Cluster = (kubectl config current-context),
    [string]$Namespace = "viralvine-system",
    [switch]$Strict
)

# Color output
function Write-Success { Write-Host "[✓]" -ForegroundColor Green -NoNewline; Write-Host " $args" }
function Write-Warning { Write-Host "[⚠]" -ForegroundColor Yellow -NoNewline; Write-Host " $args" }
function Write-Error { Write-Host "[✗]" -ForegroundColor Red -NoNewline; Write-Host " $args" }
function Write-Info { Write-Host "[i]" -ForegroundColor Cyan -NoNewline; Write-Host " $args" }

$script:ErrorCount = 0
$script:WarningCount = 0

function Record-Error {
    $script:ErrorCount++
    Write-Error $args
}

function Record-Warning {
    $script:WarningCount++
    Write-Warning $args
}

# ============================================================================
# 1. CLUSTER CONNECTIVITY
# ============================================================================
Write-Host "`n=== 1. CLUSTER CONNECTIVITY ===" -ForegroundColor Cyan

try {
    $version = kubectl version --output=json | ConvertFrom-Json
    $serverVersion = $version.serverVersion.gitVersion
    Write-Success "Connected to cluster: $serverVersion"
} catch {
    Record-Error "Cannot connect to Kubernetes cluster. Ensure kubectl is configured."
    exit 1
}

# Check cluster context
Write-Info "Using context: $Cluster"

# ============================================================================
# 2. KUBERNETES VERSION
# ============================================================================
Write-Host "`n=== 2. KUBERNETES VERSION ===" -ForegroundColor Cyan

$k8sVersion = [version]($serverVersion -replace 'v|-.+', '')
$minVersion = [version]"1.27.0"

if ($k8sVersion -ge $minVersion) {
    Write-Success "Kubernetes version $k8sVersion meets minimum requirement (1.27+)"
} else {
    Record-Error "Kubernetes version $k8sVersion is below minimum (1.27+). Upgrade required."
}

# ============================================================================
# 3. REQUIRED APIs
# ============================================================================
Write-Host "`n=== 3. REQUIRED APIS ===" -ForegroundColor Cyan

$requiredAPIs = @(
    "mutation.webhook.admission.k8s.io",
    "validation.webhook.admission.k8s.io",
    "rbac.authorization.k8s.io",
    "batch.v1",
    "apps/v1",
    "storage.k8s.io",
    "policy/v1",
    "networking.k8s.io",
    "apiextensions.k8s.io"
)

foreach ($api in $requiredAPIs) {
    $resourcesAvailable = kubectl api-resources --api-group="$api" 2>$null | Measure-Object | Select-Object -ExpandProperty Count
    if ($resourcesAvailable -gt 0) {
        Write-Success "API available: $api"
    } else {
        Record-Warning "API may not be available: $api"
    }
}

# ============================================================================
# 4. CUSTOM RESOURCE DEFINITIONS
# ============================================================================
Write-Host "`n=== 4. CUSTOM RESOURCE DEFINITIONS ===" -ForegroundColor Cyan

$requiredCRDs = @(
    "viralvinedeployments.viralvine.io",
    "viralbineclusters.viralvine.io",
    "federateddeployments.viralvine.io",
    "customresourcedefinitions.apiextensions.k8s.io"
)

foreach ($crd in $requiredCRDs) {
    try {
        $exists = kubectl get crd $crd 2>$null
        if ($exists) {
            Write-Success "CRD exists: $crd"
        } else {
            Record-Warning "CRD not found (will be installed): $crd"
        }
    } catch {
        Record-Warning "CRD not found (will be installed): $crd"
    }
}

# ============================================================================
# 5. NAMESPACES
# ============================================================================
Write-Host "`n=== 5. NAMESPACES ===" -ForegroundColor Cyan

$requiredNamespaces = @(
    "viralvine-system",
    "viralvine-prod",
    "viralvine-staging",
    "kyverno",
    "cert-manager",
    "monitoring"
)

foreach ($ns in $requiredNamespaces) {
    try {
        $exists = kubectl get namespace $ns 2>$null
        if ($exists) {
            Write-Success "Namespace exists: $ns"
        } else {
            Write-Info "Namespace not found (will be created): $ns"
        }
    } catch {
        Write-Info "Namespace not found (will be created): $ns"
    }
}

# ============================================================================
# 6. CERT-MANAGER
# ============================================================================
Write-Host "`n=== 6. CERT-MANAGER ===" -ForegroundColor Cyan

try {
    $certMgrPods = kubectl get pods -n cert-manager --field-selector=status.phase=Running 2>$null | Measure-Object | Select-Object -ExpandProperty Count
    if ($certMgrPods -gt 0) {
        Write-Success "cert-manager is installed and running"
        
        $certMgrDeployment = kubectl get deployment -n cert-manager -o json | ConvertFrom-Json
        foreach ($dep in $certMgrDeployment.items) {
            $replicas = $dep.status.readyReplicas
            Write-Info "  ├─ $($dep.metadata.name): $replicas replicas ready"
        }
    } else {
        Record-Warning "cert-manager not found. Required for webhook certificates. Will install."
    }
} catch {
    Record-Warning "cert-manager not found. Required for webhook certificates. Will install."
}

# ============================================================================
# 7. KYVERNO
# ============================================================================
Write-Host "`n=== 7. KYVERNO ===" -ForegroundColor Cyan

try {
    $kyvernoPods = kubectl get pods -n kyverno --field-selector=status.phase=Running 2>$null | Measure-Object | Select-Object -ExpandProperty Count
    if ($kyvernoPods -gt 0) {
        Write-Success "Kyverno is installed and running ($kyvernoPods pods)"
    } else {
        Record-Warning "Kyverno not found. Required for policy enforcement. Will install."
    }
} catch {
    Record-Warning "Kyverno not found. Required for policy enforcement. Will install."
}

# ============================================================================
# 8. INGRESS CONTROLLER
# ============================================================================
Write-Host "`n=== 8. INGRESS CONTROLLER ===" -ForegroundColor Cyan

$ingressControllers = @("nginx-ingress", "ingress-nginx", "traefik", "ambassador")
$ingressFound = $false

foreach ($controller in $ingressControllers) {
    try {
        $pods = kubectl get pods -A --field-selector=metadata.namespace=$controller 2>$null | Measure-Object | Select-Object -ExpandProperty Count
        if ($pods -gt 0) {
            Write-Success "Ingress controller found: $controller"
            $ingressFound = $true
            break
        }
    } catch {}
}

if (-not $ingressFound) {
    Record-Warning "No ingress controller detected. nginx-ingress will be installed."
}

# ============================================================================
# 9. STORAGE CLASSES
# ============================================================================
Write-Host "`n=== 9. STORAGE CLASSES ===" -ForegroundColor Cyan

try {
    $storageClasses = kubectl get storageclass -o json | ConvertFrom-Json
    $storageCount = $storageClasses.items | Measure-Object | Select-Object -ExpandProperty Count
    
    if ($storageCount -gt 0) {
        Write-Success "Storage classes available ($storageCount found)"
        foreach ($sc in $storageClasses.items) {
            $default = if ($sc.metadata.annotations."storageclass.kubernetes.io/is-default-class" -eq "true") { "[DEFAULT] " } else { "" }
            Write-Info "  ├─ ${default}$($sc.metadata.name)"
        }
    } else {
        Record-Error "No storage classes found. Required for persistent volumes."
    }
} catch {
    Record-Error "Cannot read storage classes. $($_.Exception.Message)"
}

# ============================================================================
# 10. NODE RESOURCES
# ============================================================================
Write-Host "`n=== 10. NODE RESOURCES ===" -ForegroundColor Cyan

try {
    $nodes = kubectl get nodes -o json | ConvertFrom-Json
    $nodeCount = $nodes.items | Measure-Object | Select-Object -ExpandProperty Count
    Write-Success "Cluster has $nodeCount nodes"
    
    if ($nodeCount -lt 3) {
        Record-Warning "Cluster has only $nodeCount nodes. 3+ recommended for HA."
    }
    
    $totalCPU = 0
    $totalMemory = 0
    
    foreach ($node in $nodes.items) {
        $name = $node.metadata.name
        $status = $node.status.conditions | Where-Object type -eq "Ready" | Select-Object -ExpandProperty status
        $cpu = [double]($node.status.capacity.cpu -replace 'm', '/1000')
        $mem = [double]($node.status.allocatable.memory -replace 'Ki', '*1024')
        
        $totalCPU += $cpu
        $totalMemory += $mem
        
        $ready = if ($status -eq "True") { "Ready" } else { "NotReady" }
        Write-Info "  ├─ $name ($ready) - CPU: $cpu cores, Memory: $([math]::Round($mem/1024/1024/1024, 1))Gi"
    }
    
    Write-Info "  └─ Total capacity: $totCPU cores, $([math]::Round($totalMemory/1024/1024/1024, 1))Gi"
    
    # Check minimum resources
    if ($totalCPU -lt 8) {
        Record-Warning "Total CPU capacity is only $totalCPU cores. 8+ cores recommended."
    }
    
    if ($totalMemory -lt 16 * 1024 * 1024 * 1024) {
        Record-Warning "Total memory is less than 16Gi. 32Gi+ recommended."
    }
    
} catch {
    Record-Error "Cannot read node resources. $($_.Exception.Message)"
}

# ============================================================================
# 11. RBAC
# ============================================================================
Write-Host "`n=== 11. RBAC ===" -ForegroundColor Cyan

$currentUser = kubectl auth whoami 2>$null
if ($currentUser) {
    Write-Success "Current user: $currentUser"
} else {
    Write-Info "User: <anonymous>"
}

# Check if user can create resources
try {
    $canCreate = kubectl auth can-i create deployments --namespace=$Namespace 2>$null
    if ($canCreate -like "*yes*") {
        Write-Success "User can create deployments in $Namespace"
    } else {
        Record-Error "User cannot create deployments in $Namespace. Check RBAC permissions."
    }
} catch {
    Record-Warning "Cannot verify RBAC permissions."
}

# ============================================================================
# 12. MONITORING STACK
# ============================================================================
Write-Host "`n=== 12. MONITORING STACK ===" -ForegroundColor Cyan

$monitoringComps = @(
    @{ name = "Prometheus"; namespace = "monitoring"; selector = "app=prometheus" },
    @{ name = "Alertmanager"; namespace = "monitoring"; selector = "app=alertmanager" },
    @{ name = "Grafana"; namespace = "monitoring"; selector = "app=grafana" }
)

foreach ($comp in $monitoringComps) {
    try {
        $pods = kubectl get pods -n $comp.namespace --selector=$comp.selector 2>$null | Measure-Object | Select-Object -ExpandProperty Count
        if ($pods -gt 0) {
            Write-Success "$($comp.name) is running"
        } else {
            Record-Warning "$($comp.name) not found. Monitoring features will be limited."
        }
    } catch {
        Record-Warning "$($comp.name) not found. Monitoring features will be limited."
    }
}

# ============================================================================
# 13. POD SECURITY & NETWORK POLICIES
# ============================================================================
Write-Host "`n=== 13. POD SECURITY & NETWORK POLICIES ===" -ForegroundColor Cyan

try {
    $networkPolicies = kubectl get networkpolicies -A 2>$null | Measure-Object | Select-Object -ExpandProperty Count
    Write-Info "Network policies in cluster: $networkPolicies"
}
catch {
    Record-Warning "Cannot read network policies."
}

try {
    $psPolicies = kubectl get psp 2>$null | Measure-Object | Select-Object -ExpandProperty Count
    if ($psPolicies -gt 0) {
        Write-Success "Pod Security Policies are configured"
    } else {
        Write-Info "Pod Security Policies not found. Pod Security Standards will be used."
    }
}
catch {
    Write-Info "Pod Security Policies not available. Pod Security Standards will be used."
}

# ============================================================================
# 14. DNS & CONNECTIVITY
# ============================================================================
Write-Host "`n=== 14. DNS & CONNECTIVITY ===" -ForegroundColor Cyan

try {
    $kubeProxy = kubectl get pods -n kube-system -l k8s-app=kube-proxy 2>$null | Measure-Object | Select-Object -ExpandProperty Count
    Write-Success "Kube-proxy pods running: $kubeProxy"
} catch {
    Record-Warning "Cannot verify kube-proxy."
}

try {
    $coreDNS = kubectl get pods -n kube-system -l k8s-app=kube-dns 2>$null | Measure-Object | Select-Object -ExpandProperty Count
    if ($coreDNS -gt 0) {
        Write-Success "CoreDNS is running ($coreDNS pods)"
    } else {
        Record-Warning "CoreDNS not found."
    }
} catch {
    Record-Warning "Cannot verify CoreDNS."
}

# ============================================================================
# 15. WEBHOOK VALIDATION CAPABILITY
# ============================================================================
Write-Host "`n=== 15. WEBHOOK VALIDATION ===" -ForegroundColor Cyan

try {
    $webhooks = kubectl get validatingwebhookconfigurations 2>$null | Measure-Object | Select-Object -ExpandProperty Count
    Write-Info "Validating webhooks in cluster: $webhooks"
} catch {
    Write-Info "Cannot read webhook configurations."
}

# ============================================================================
# 16. ADMISSION WEBHOOKS
# ============================================================================
Write-Host "`n=== 16. ADMISSION WEBHOOKS ===" -ForegroundColor Cyan

try {
    $mutatingHooks = kubectl get mutatingwebhookconfigurations 2>$null | Measure-Object | Select-Object -ExpandProperty Count
    Write-Info "Mutating webhooks in cluster: $mutatingHooks"
} catch {
    Write-Info "Cannot read mutating webhook configurations."
}

# ============================================================================
# 17. API SERVER CONFIGURATION
# ============================================================================
Write-Host "`n=== 17. API SERVER ===" -ForegroundColor Cyan

try {
    $apiServer = kubectl get pods -n kube-system -l component=kube-apiserver 2>$null | Measure-Object | Select-Object -ExpandProperty Count
    if ($apiServer -gt 0) {
        Write-Success "API server pods running: $apiServer"
    } else {
        Record-Error "No API server pods found."
    }
} catch {
    Record-Warning "Cannot verify API server."
}

# ============================================================================
# 18. ETCD HEALTH
# ============================================================================
Write-Host "`n=== 18. ETCD HEALTH ===" -ForegroundColor Cyan

try {
    $etcdPods = kubectl get pods -n kube-system -l component=etcd 2>$null | Measure-Object | Select-Object -ExpandProperty Count
    if ($etcdPods -gt 0) {
        Write-Success "etcd pods running: $etcdPods"
    } else {
        Write-Info "etcd pods not visible (managed etcd)"
    }
} catch {
    Write-Info "Cannot verify etcd (managed etcd)"
}

# ============================================================================
# SUMMARY
# ============================================================================
Write-Host "`n=== SUMMARY ===" -ForegroundColor Cyan

$totalChecks = 18
$passedChecks = $totalChecks - $script:ErrorCount - $script:WarningCount

Write-Host "✓ Checks Passed: " -NoNewline -ForegroundColor Green
Write-Host "$passedChecks/$totalChecks"

if ($script:WarningCount -gt 0) {
    Write-Host "⚠ Warnings: " -NoNewline -ForegroundColor Yellow
    Write-Host $script:WarningCount
}

if ($script:ErrorCount -gt 0) {
    Write-Host "✗ Errors: " -NoNewline -ForegroundColor Red
    Write-Host $script:ErrorCount
}

Write-Host ""

if ($script:ErrorCount -gt 0) {
    Write-Host "Pre-flight check FAILED" -ForegroundColor Red
    exit 1
}

if ($script:WarningCount -gt 0 -and $Strict) {
    Write-Host "Pre-flight check FAILED (strict mode)" -ForegroundColor Yellow
    exit 2
}

if ($script:WarningCount -eq 0 -and $script:ErrorCount -eq 0) {
    Write-Host "Pre-flight check PASSED - Cluster is ready for deployment" -ForegroundColor Green
    exit 0
} else {
    Write-Host "Pre-flight check PASSED with warnings - Review above before deploying" -ForegroundColor Green
    exit 0
}
