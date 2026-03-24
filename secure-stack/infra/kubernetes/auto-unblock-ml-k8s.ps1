Param(
    [string]$ManifestPath = "./ml-pipeline-deployment.yaml",
    [string]$KubeConfigPath,
    [switch]$ForceBootstrap
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

$discoverScript = Join-Path $scriptRoot "discover-kubeconfig.ps1"
$bootstrapScript = Join-Path $scriptRoot "bootstrap-kubeconfig.ps1"
$setContextScript = Join-Path $scriptRoot "set-kube-context.ps1"
$statusScript = Join-Path $scriptRoot "status-ml-pipeline.ps1"

if (-not (Test-Path $discoverScript)) { throw "Missing script: $discoverScript" }
if (-not (Test-Path $bootstrapScript)) { throw "Missing script: $bootstrapScript" }
if (-not (Test-Path $setContextScript)) { throw "Missing script: $setContextScript" }
if (-not (Test-Path $statusScript)) { throw "Missing script: $statusScript" }

Write-Host "Starting ML K8s auto-unblock..." -ForegroundColor Cyan

$effectiveKubeConfig = $KubeConfigPath
if ([string]::IsNullOrWhiteSpace($effectiveKubeConfig)) {
    $default = Join-Path $HOME ".kube/config"
    if (Test-Path $default) {
        $effectiveKubeConfig = $default
        Write-Host "Using default kubeconfig: $effectiveKubeConfig" -ForegroundColor Yellow
    }
}

if ([string]::IsNullOrWhiteSpace($effectiveKubeConfig) -or -not (Test-Path $effectiveKubeConfig)) {
    Write-Host "No usable kubeconfig provided. Discovering candidates..." -ForegroundColor Yellow

    $discoverJsonPath = Join-Path $env:TEMP ("discover-kubeconfig.{0}.json" -f [guid]::NewGuid())
    & $discoverScript -OutputJson -OutputFile $discoverJsonPath | Out-Null
    $discoverExit = $LASTEXITCODE

    if (-not (Test-Path $discoverJsonPath)) {
        throw "Discovery output file was not generated: $discoverJsonPath"
    }

    $discoverData = Get-Content -Path $discoverJsonPath -Raw | ConvertFrom-Json
    Remove-Item -Path $discoverJsonPath -Force

    $candidates = @($discoverData.candidates)

    if ($candidates.Count -eq 1) {
        $source = $candidates[0]
        Write-Host "Found single kubeconfig candidate: $source" -ForegroundColor Yellow
        & $bootstrapScript -SourceKubeConfigPath $source -Force:$ForceBootstrap -SetForCurrentSession
        $effectiveKubeConfig = Join-Path $HOME ".kube/config"
    }
    elseif ($candidates.Count -gt 1) {
        Write-Host "Multiple kubeconfig candidates found. Please choose one manually:" -ForegroundColor Red
        foreach ($candidate in $candidates) {
            Write-Host "- $candidate" -ForegroundColor Yellow
        }
        exit 1
    }
    else {
        if ($discoverExit -ne 0) {
            Write-Host "Discovery returned no candidates." -ForegroundColor Yellow
        }
        Write-Host "No kubeconfig candidates found. Run kubeconfig-help:" -ForegroundColor Red
        Write-Host ".\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action kubeconfig-help" -ForegroundColor Yellow
        exit 1
    }
}

Write-Host "Selecting context (auto-select single)..." -ForegroundColor Yellow
& $setContextScript -KubeConfigPath $effectiveKubeConfig -AutoSelectSingleContext
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

Write-Host "Checking readiness status..." -ForegroundColor Yellow
& $statusScript -ManifestPath $ManifestPath -KubeConfigPath $effectiveKubeConfig
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

Write-Host "Auto-unblock completed successfully." -ForegroundColor Green
