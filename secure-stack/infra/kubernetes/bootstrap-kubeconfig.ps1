Param(
    [Parameter(Mandatory = $true)]
    [string]$SourceKubeConfigPath,
    [string]$TargetKubeConfigPath = "$HOME/.kube/config",
    [switch]$Force,
    [switch]$NoBackup,
    [switch]$SetForCurrentSession,
    [switch]$SkipContentValidation
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $SourceKubeConfigPath)) {
    throw "Source kubeconfig file not found: $SourceKubeConfigPath"
}
$resolvedSource = (Resolve-Path $SourceKubeConfigPath).Path

if (-not $SkipContentValidation) {
    $raw = Get-Content -Path $resolvedSource -Raw
    $missing = @()

    if ($raw -notmatch '(?m)^\s*apiVersion\s*:') { $missing += 'apiVersion' }
    if ($raw -notmatch '(?m)^\s*clusters\s*:') { $missing += 'clusters' }
    if ($raw -notmatch '(?m)^\s*contexts\s*:') { $missing += 'contexts' }
    if ($raw -notmatch '(?m)^\s*users\s*:') { $missing += 'users' }

    if ($missing.Count -gt 0) {
        throw ("Source kubeconfig appears invalid. Missing sections: {0}" -f ($missing -join ', '))
    }
}

$targetDirectory = Split-Path -Parent $TargetKubeConfigPath
if ([string]::IsNullOrWhiteSpace($targetDirectory)) {
    $targetDirectory = Join-Path $HOME ".kube"
}
if (-not (Test-Path $targetDirectory)) {
    New-Item -Path $targetDirectory -ItemType Directory | Out-Null
}

$resolvedTarget = $TargetKubeConfigPath
if (Test-Path $TargetKubeConfigPath) {
    $resolvedTarget = (Resolve-Path $TargetKubeConfigPath).Path
}
else {
    $resolvedTarget = Join-Path $targetDirectory (Split-Path -Leaf $TargetKubeConfigPath)
}

if ((Test-Path $resolvedTarget) -and -not $Force) {
    throw "Target kubeconfig already exists. Use -Force to overwrite: $resolvedTarget"
}

if ((Test-Path $resolvedTarget) -and -not $NoBackup) {
    $timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
    $backupPath = "$resolvedTarget.backup.$timestamp"
    Copy-Item -Path $resolvedTarget -Destination $backupPath -Force
    Write-Host "Created backup: $backupPath" -ForegroundColor Yellow
}

Copy-Item -Path $resolvedSource -Destination $resolvedTarget -Force
Write-Host "Kubeconfig installed to: $resolvedTarget" -ForegroundColor Green

if ($SetForCurrentSession) {
    $env:KUBECONFIG = $resolvedTarget
    Write-Host "Set KUBECONFIG for current session: $resolvedTarget" -ForegroundColor Yellow
}

Write-Host "Bootstrap complete." -ForegroundColor Green
