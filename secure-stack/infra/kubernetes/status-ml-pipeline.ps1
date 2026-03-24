Param(
    [string]$ManifestPath = "./ml-pipeline-deployment.yaml",
    [string]$KubeConfigPath,
    [switch]$OutputJson,
    [string]$OutputFile
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

. (Join-Path $scriptRoot "ml-pipeline-common.ps1")

$checksFailed = 0
$failures = @()
$warnings = @()

Write-Host "ML pipeline readiness status" -ForegroundColor Cyan

try {
    Initialize-KubeConfig -KubeConfigPath $KubeConfigPath
}
catch {
    Write-Host "[FAIL] kubeconfig path invalid: $KubeConfigPath" -ForegroundColor Red
    Write-Host "       $_" -ForegroundColor Yellow

    $status = [ordered]@{
        ready = $false
        blockingChecks = 1
        failures = @("kubeconfig path invalid")
        warnings = @()
        manifestPath = $ManifestPath
        kubeConfigPath = $KubeConfigPath
    }

    if ($OutputJson) {
        $json = $status | ConvertTo-Json -Depth 5
        if ($OutputFile) {
            $target = [System.IO.Path]::GetFullPath($OutputFile)
            $dir = Split-Path -Parent $target
            if ($dir -and -not (Test-Path $dir)) {
                New-Item -ItemType Directory -Path $dir | Out-Null
            }
            Set-Content -Path $target -Value $json -Encoding UTF8
            Write-Host "JSON status written: $target" -ForegroundColor Yellow
        }
        else {
            Write-Output $json
        }
    }

    exit 1
}

if (Test-CommandAvailable -CommandName "kubectl") {
    Write-Host "[PASS] kubectl available" -ForegroundColor Green
}
else {
    Write-Host "[FAIL] kubectl not found in PATH" -ForegroundColor Red
    $failures += "kubectl not found in PATH"
    $checksFailed++
}

if (Test-CommandAvailable -CommandName "docker") {
    Write-Host "[PASS] docker available" -ForegroundColor Green
}
else {
    Write-Host "[WARN] docker not found (required only for -BuildImages)" -ForegroundColor Yellow
    $warnings += "docker not found (required only for -BuildImages)"
}

$resolvedManifestPath = Resolve-ScriptRelativePath -ScriptRoot $scriptRoot -Path $ManifestPath
$resolvedManifestPath = [System.IO.Path]::GetFullPath($resolvedManifestPath)
if (Test-Path $resolvedManifestPath) {
    Write-Host "[PASS] manifest found: $resolvedManifestPath" -ForegroundColor Green
}
else {
    Write-Host "[FAIL] manifest missing: $resolvedManifestPath" -ForegroundColor Red
    $failures += "manifest missing"
    $checksFailed++
}

if (Test-CommandAvailable -CommandName "kubectl") {
    try {
        $context = Get-CurrentKubeContext
        Write-Host "[PASS] active context: $context" -ForegroundColor Green
    }
    catch {
        Write-Host "[FAIL] kubectl current-context is not set" -ForegroundColor Red
        Write-Host "       Run: kubectl config get-contexts" -ForegroundColor Yellow
        Write-Host "       Then: kubectl config use-context <context-name>" -ForegroundColor Yellow
        $failures += "kubectl current-context is not set"
        $checksFailed++
    }
}

$status = [ordered]@{
    ready = ($checksFailed -eq 0)
    blockingChecks = $checksFailed
    failures = $failures
    warnings = $warnings
    manifestPath = $resolvedManifestPath
    kubeConfigPath = $KubeConfigPath
}

if ($OutputJson) {
    $json = $status | ConvertTo-Json -Depth 5
    if ($OutputFile) {
        $target = [System.IO.Path]::GetFullPath($OutputFile)
        $dir = Split-Path -Parent $target
        if ($dir -and -not (Test-Path $dir)) {
            New-Item -ItemType Directory -Path $dir | Out-Null
        }
        Set-Content -Path $target -Value $json -Encoding UTF8
        Write-Host "JSON status written: $target" -ForegroundColor Yellow
    }
    else {
        Write-Output $json
    }
}

if ($checksFailed -gt 0) {
    Write-Host "Status: NOT READY ($checksFailed blocking checks)" -ForegroundColor Red
    Write-Host "Next command: .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action precheck" -ForegroundColor Yellow
    exit 1
}

Write-Host "Status: READY" -ForegroundColor Green
Write-Host "Next command: .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action preflight" -ForegroundColor Green
