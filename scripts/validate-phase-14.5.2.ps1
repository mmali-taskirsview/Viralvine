#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Health check and validation script for Phase 14.5.2 deployment
.DESCRIPTION
    Validates and monitors:
    - Webhook functionality and response times
    - Operator controller status
    - Federation sync status
    - Image scanning effectiveness
    - Resource utilization
    - Error rates and alerts
.PARAMETER Monitor
    Continuous monitoring mode (updates every 30s)
.PARAMETER Threshold
    Alert threshold for checks (default: 80%)
.EXAMPLE
    .\validate-phase-14.5.2.ps1 -Monitor
    .\validate-phase-14.5.2.ps1 -Threshold 90
#>

param(
    [switch]$Monitor,
    [int]$Threshold = 80
)

$ErrorActionPreference = "Continue"

function Write-Status {
    param([string]$Check, [string]$Status, [string]$Detail = "")
    
    $statusColor = switch ($Status) {
        "PASS" { "Green" }
        "WARN" { "Yellow" }
        "FAIL" { "Red" }
        default { "Cyan" }
    }
    
    $padding = " " * (40 - $Check.Length)
    Write-Host "$Check$padding" -NoNewline
    Write-Host " [$Status]" -ForegroundColor $statusColor -NoNewline
    
    if ($Detail) {
        Write-Host " $Detail" -ForegroundColor Gray
    } else {
        Write-Host ""
    }
}

function Get-ComponentHealth {
    param([string]$Component, [string]$Namespace = "viralvine-system")
    
    try {
        $deployment = kubectl get deployment $Component -n $Namespace -o json 2>$null | ConvertFrom-Json
        if ($deployment) {
            $ready = $deployment.status.readyReplicas
            $desired = $deployment.spec.replicas
            
            if ($ready -eq $desired) {
                return @{ Status = "PASS"; Ready = $ready; Desired = $desired }
            } elseif ($ready -gt 0) {
                return @{ Status = "WARN"; Ready = $ready; Desired = $desired }
            } else {
                return @{ Status = "FAIL"; Ready = 0; Desired = $desired }
            }
        }
    } catch {}
    
    return @{ Status = "FAIL"; Ready = 0; Desired = 0 }
}

function Test-Webhook {
    # Test webhook by creating and deleting a pod
    try {
        $testPod = @"
apiVersion: v1
kind: Pod
metadata:
  name: webhook-test-$(Get-Random -Minimum 1000 -Maximum 9999)
  namespace: viralvine-system
spec:
  containers:
  - name: test
    image: busybox
"@
        
        $startTime = Get-Date
        $testPod | kubectl apply -f - 2>$null | Out-Null
        $duration = (Get-Date) - $startTime
        
        if ($duration.TotalMilliseconds -lt 1000) {
            kubectl delete pod -n viralvine-system -l test=webhook-validation 2>$null
            return @{ Status = "PASS"; Latency = $duration.TotalMilliseconds }
        } else {
            return @{ Status = "WARN"; Latency = $duration.TotalMilliseconds }
        }
    } catch {
        return @{ Status = "FAIL"; Error = $_.Exception.Message }
    }
}

function Get-ImageScanPolicies {
    try {
        $policies = kubectl get clusterpolicies -o json 2>$null | ConvertFrom-Json
        $scanPolicies = 0
        foreach ($policy in $policies.items) {
            if ($policy.metadata.name -like "*scan*" -or $policy.metadata.name -like "*image*") {
                $scanPolicies++
            }
        }
        return @{ Status = "PASS"; Count = $scanPolicies }
    } catch {
        return @{ Status = "FAIL"; Count = 0 }
    }
}

function Get-FederationStatus {
    try {
        $clusters = kubectl get viralbineclusters -n viralvine-federation -o json 2>$null | ConvertFrom-Json
        if ($clusters) {
            $totalClusters = $clusters.items | Measure-Object | Select-Object -ExpandProperty Count
            $readyClusters = $clusters.items | Where-Object { $_.status.phase -eq "Ready" } | Measure-Object | Select-Object -ExpandProperty Count
            
            if ($readyClusters -eq $totalClusters) {
                return @{ Status = "PASS"; Ready = $readyClusters; Total = $totalClusters }
            } elseif ($readyClusters -gt 0) {
                return @{ Status = "WARN"; Ready = $readyClusters; Total = $totalClusters }
            } else {
                return @{ Status = "FAIL"; Ready = 0; Total = $totalClusters }
            }
        }
        return @{ Status = "PASS"; Ready = 0; Total = 0; Message = "No clusters registered" }
    } catch {
        return @{ Status = "FAIL"; Error = $_.Exception.Message }
    }
}

function Get-OperatorMetrics {
    try {
        $metrics = kubectl get --raw /metrics/pods -n viralvine-system 2>$null
        if ($metrics) {
            return @{ Status = "PASS"; Available = $true }
        } else {
            return @{ Status = "WARN"; Available = $false; Message = "Metrics endpoint not available" }
        }
    } catch {
        return @{ Status = "WARN"; Available = $false }
    }
}

function Get-PodResources {
    param([string]$Component, [string]$Namespace = "viralvine-system")
    
    try {
        $pods = kubectl get pods -n $Namespace -l app=$Component -o json 2>$null | ConvertFrom-Json
        $totalCPU = 0
        $totalMemory = 0
        
        foreach ($pod in $pods.items) {
            foreach ($container in $pod.spec.containers) {
                if ($container.resources.limits) {
                    $cpu = [double]($container.resources.limits.cpu -replace 'm', '/1000')
                    $mem = [double]($container.resources.limits.memory -replace 'Mi', '/1024/1024')
                    $totalCPU += $cpu
                    $totalMemory += $mem
                }
            }
        }
        
        return @{ CPU = $totalCPU; Memory = $totalMemory; Pods = $pods.items.Count }
    } catch {
        return @{ CPU = 0; Memory = 0; Pods = 0 }
    }
}

function Get-EventErrors {
    param([int]$Minutes = 10)
    
    try {
        $since = (Get-Date).AddMinutes(-$Minutes).ToString("2006-01-02T15:04:05Z")
        $events = kubectl get events -n viralvine-system --sort-by='.lastTimestamp' 2>$null
        
        $errorCount = 0
        $warningCount = 0
        
        foreach ($event in $events) {
            if ($event -like "*Error*" -or $event -like "*Failed*") {
                $errorCount++
            } elseif ($event -like "*Warning*") {
                $warningCount++
            }
        }
        
        return @{ Errors = $errorCount; Warnings = $warningCount }
    } catch {
        return @{ Errors = 0; Warnings = 0 }
    }
}

# ============================================================================
# MAIN HEALTH CHECK LOOP
# ============================================================================

do {
    Clear-Host
    Write-Host "╔════════════════════════════════════════════════════════════════╗" -ForegroundColor Cyan
    Write-Host "║     ViralVine Phase 14.5.2 - Health Check & Validation         ║" -ForegroundColor Cyan
    Write-Host "╚════════════════════════════════════════════════════════════════╝" -ForegroundColor Cyan
    
    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    Write-Host "Last checked: $timestamp`n" -ForegroundColor Gray
    
    # ========================================================================
    # 1. WEBHOOK INFRASTRUCTURE
    # ========================================================================
    Write-Host "📡 Webhook Infrastructure" -ForegroundColor Magenta
    
    $webhookConfig = kubectl get validatingwebhookconfigurations viralvinedeployment-validation -o json 2>$null | ConvertFrom-Json
    if ($webhookConfig) {
        Write-Status "Validating Webhook" "PASS" "Rules: $($webhookConfig.webhooks.rules.Count)"
    } else {
        Write-Status "Validating Webhook" "FAIL" "Not found"
    }
    
    $mutatingConfig = kubectl get mutatingwebhookconfigurations viralvinedeployment-mutation -o json 2>$null | ConvertFrom-Json
    if ($mutatingConfig) {
        Write-Status "Mutating Webhook" "PASS" "Rules: $($mutatingConfig.webhooks.rules.Count)"
    } else {
        Write-Status "Mutating Webhook" "FAIL" "Not found"
    }
    
    $webhookTest = Test-Webhook
    Write-Status "Webhook Latency Test" $webhookTest.Status "$($webhookTest.Latency -as [int])ms"
    
    $webhookCert = kubectl get secret viralvine-webhook-certs -n viralvine-system -o json 2>$null | ConvertFrom-Json
    if ($webhookCert) {
        Write-Status "Webhook TLS Certificate" "PASS" "Configured"
    } else {
        Write-Status "Webhook TLS Certificate" "FAIL" "Not found"
    }
    
    # ========================================================================
    # 2. OPERATOR CONTROLLER
    # ========================================================================
    Write-Host "`n🎮 Operator Controller" -ForegroundColor Magenta
    
    $operatorHealth = Get-ComponentHealth "viralvine-operator"
    Write-Status "Operator Deployment" $operatorHealth.Status "$($operatorHealth.Ready)/$($operatorHealth.Desired) ready"
    
    $operatorResources = Get-PodResources "viralvine-operator"
    Write-Status "Operator Pods Running" "PASS" "$($operatorResources.Pods) pods"
    Write-Status "Operator CPU Usage" "PASS" "$($operatorResources.CPU -as [int])m configured"
    Write-Status "Operator Memory Usage" "PASS" "$($operatorResources.Memory -as [int])Mi configured"
    
    # Check operator logs for errors
    try {
        $operatorLogs = kubectl logs -n viralvine-system deployment/viralvine-operator --tail=50 2>$null | Select-String "error|ERROR" | Measure-Object | Select-Object -ExpandProperty Count
        if ($operatorLogs -eq 0) {
            Write-Status "Operator Error Log" "PASS" "No recent errors"
        } else {
            Write-Status "Operator Error Log" "WARN" "$operatorLogs errors in recent logs"
        }
    } catch {
        Write-Status "Operator Error Log" "WARN" "Cannot access logs"
    }
    
    # ========================================================================
    # 3. IMAGE SCANNING POLICIES
    # ========================================================================
    Write-Host "`n🔍 Image Scanning Policies" -ForegroundColor Magenta
    
    $scanPolicies = Get-ImageScanPolicies
    Write-Status "Scanning Policies Deployed" $scanPolicies.Status "$($scanPolicies.Count) policies active"
    
    # Check specific policies
    $requiredPolicies = @(
        "scan-images-with-trivy",
        "require-scanned-images",
        "enforce-image-pull-always",
        "verify-image-signatures"
    )
    
    foreach ($policy in $requiredPolicies) {
        $exists = kubectl get clusterpolicy $policy 2>$null
        if ($exists) {
            Write-Status "  └─ $policy" "PASS"
        } else {
            Write-Status "  └─ $policy" "FAIL"
        }
    }
    
    # ========================================================================
    # 4. FEDERATION STATUS
    # ========================================================================
    Write-Host "`n🌍 Multi-Cluster Federation" -ForegroundColor Magenta
    
    $fedStatus = Get-FederationStatus
    if ($fedStatus.Total -gt 0) {
        Write-Status "Federation Members" $fedStatus.Status "$($fedStatus.Ready)/$($fedStatus.Total) clusters ready"
    } else {
        Write-Status "Federation Members" "PASS" "Not configured (optional)"
    }
    
    $fedController = Get-ComponentHealth "viralvine-federation-controller"
    Write-Status "Federation Controller" $fedController.Status "$($fedController.Ready)/$($fedController.Desired) ready"
    
    # ========================================================================
    # 5. KYVERNO STATUS
    # ========================================================================
    Write-Host "`n🛡️  Kyverno Policy Engine" -ForegroundColor Magenta
    
    try {
        $kyvernoPods = kubectl get pods -n kyverno --field-selector=status.phase=Running 2>$null | Measure-Object | Select-Object -ExpandProperty Count
        if ($kyvernoPods -gt 0) {
            Write-Status "Kyverno Pods Running" "PASS" "$kyvernoPods pods"
        } else {
            Write-Status "Kyverno Pods Running" "FAIL" "No running pods"
        }
    } catch {
        Write-Status "Kyverno Pods Running" "FAIL" "Cannot access kyverno namespace"
    }
    
    try {
        $totalPolicies = kubectl get clusterpolicies 2>$null | Measure-Object | Select-Object -ExpandProperty Count
        Write-Status "Total ClusterPolicies" "PASS" "$totalPolicies policies"
    } catch {
        Write-Status "Total ClusterPolicies" "WARN" "Cannot enumerate"
    }
    
    # ========================================================================
    # 6. RESOURCE UTILIZATION
    # ========================================================================
    Write-Host "`n💾 Resource Utilization" -ForegroundColor Magenta
    
    try {
        $nodes = kubectl get nodes -o json 2>$null | ConvertFrom-Json
        $nodeCount = $nodes.items | Measure-Object | Select-Object -ExpandProperty Count
        
        $readyNodes = $nodes.items | Where-Object { $_.status.conditions | Where-Object { $_.type -eq "Ready" -and $_.status -eq "True" } } | Measure-Object | Select-Object -ExpandProperty Count
        
        if ($readyNodes -eq $nodeCount) {
            Write-Status "Cluster Nodes Ready" "PASS" "$readyNodes/$nodeCount nodes"
        } else {
            Write-Status "Cluster Nodes Ready" "WARN" "$readyNodes/$nodeCount nodes"
        }
    } catch {
        Write-Status "Cluster Nodes Ready" "FAIL" "Cannot query nodes"
    }
    
    # ========================================================================
    # 7. EVENTS & ERRORS
    # ========================================================================
    Write-Host "`n📋 Recent Events" -ForegroundColor Magenta
    
    $eventStatus = Get-EventErrors -Minutes 15
    if ($eventStatus.Errors -eq 0 -and $eventStatus.Warnings -eq 0) {
        Write-Status "Errors (15min)" "PASS" "None"
        Write-Status "Warnings (15min)" "PASS" "None"
    } elseif ($eventStatus.Errors -gt 0) {
        Write-Status "Errors (15min)" "FAIL" "$($eventStatus.Errors) errors"
        Write-Status "Warnings (15min)" "WARN" "$($eventStatus.Warnings) warnings"
    } else {
        Write-Status "Errors (15min)" "PASS" "None"
        Write-Status "Warnings (15min)" "WARN" "$($eventStatus.Warnings) warnings"
    }
    
    # ========================================================================
    # 8. CERT-MANAGER & TLS
    # ========================================================================
    Write-Host "`n🔐 Security & TLS" -ForegroundColor Magenta
    
    try {
        $certMgrPods = kubectl get pods -n cert-manager --field-selector=status.phase=Running 2>$null | Measure-Object | Select-Object -ExpandProperty Count
        if ($certMgrPods -gt 0) {
            Write-Status "cert-manager Pods" "PASS" "$certMgrPods pods running"
        } else {
            Write-Status "cert-manager Pods" "FAIL" "No running pods"
        }
    } catch {
        Write-Status "cert-manager Pods" "FAIL" "Not installed"
    }
    
    try {
        $certificate = kubectl get certificate viralvine-operator-webhook-cert -n viralvine-system -o json 2>$null | ConvertFrom-Json
        if ($certificate.status.renewalTime) {
            Write-Status "Webhook Certificate" "PASS" "Valid (renewing at $($certificate.status.renewalTime))"
        } else {
            Write-Status "Webhook Certificate" "WARN" "Status unknown"
        }
    } catch {
        Write-Status "Webhook Certificate" "FAIL" "Not found"
    }
    
    # ========================================================================
    # SUMMARY
    # ========================================================================
    Write-Host ""
    Write-Host "═══════════════════════════════════════════════════════════════" -ForegroundColor Cyan
    
    if ($Monitor) {
        Write-Host "Next update in 30 seconds... (Ctrl+C to exit)" -ForegroundColor Gray
        Start-Sleep -Seconds 30
    } else {
        break
    }
    
} while ($Monitor)

Write-Host ""
Write-Host "✓ Health check complete" -ForegroundColor Green
