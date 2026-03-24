Param(
    [string]$Namespace = "ml-pipeline",
    [string]$ManifestPath = "./ml-pipeline-deployment.yaml",
    [string]$KubeConfigPath,
    [switch]$RunWrapperChecks
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

. (Join-Path $scriptRoot "ml-pipeline-common.ps1")

Write-Host "Starting ML pipeline validation..." -ForegroundColor Cyan

Initialize-KubeConfig -KubeConfigPath $KubeConfigPath

Assert-KubectlAvailable

$currentContext = Get-CurrentKubeContext
Write-Host "kubectl context: $currentContext" -ForegroundColor Yellow

$resolvedManifestPath = Resolve-ScriptRelativePath -ScriptRoot $scriptRoot -Path $ManifestPath
if (-not (Test-Path $resolvedManifestPath)) {
    throw "Manifest file not found: $resolvedManifestPath"
}

if (-not (Test-KubeNamespaceExists -Namespace $Namespace)) {
    Write-Host "Namespace '$Namespace' does not exist yet. It may be created by the manifest." -ForegroundColor Yellow
}

Write-Host "Validating manifest using kubectl dry-run client..." -ForegroundColor Yellow
kubectl apply --dry-run=client -f $resolvedManifestPath | Out-Null
Write-Host "Manifest validation passed." -ForegroundColor Green

if ($RunWrapperChecks) {
    $manageScript = Join-Path $scriptRoot "manage-ml-pipeline.ps1"
    if (-not (Test-Path $manageScript)) {
        throw "Wrapper script not found: $manageScript"
    }

    Write-Host "Running wrapper preflight check..." -ForegroundColor Yellow
    & $manageScript -Action preflight -Namespace $Namespace -ManifestPath $ManifestPath -KubeConfigPath $KubeConfigPath
    if ($LASTEXITCODE -ne 0) {
        throw "Wrapper preflight check failed with exit code $LASTEXITCODE"
    }

    Write-Host "Running wrapper dryrun check..." -ForegroundColor Yellow
    & $manageScript -Action dryrun -Namespace $Namespace -ManifestPath $ManifestPath -KubeConfigPath $KubeConfigPath -SkipRolloutWait
    if ($LASTEXITCODE -ne 0) {
        throw "Wrapper dryrun check failed with exit code $LASTEXITCODE"
    }
}

Write-Host "ML pipeline validation completed successfully." -ForegroundColor Green
