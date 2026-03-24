Param(
    [string]$OutputRoot = "./logs/support-bundles",
    [string]$ManifestPath = "./ml-pipeline-deployment.yaml",
    [string]$KubeConfigPath
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

$resolvedOutputRoot = if ([System.IO.Path]::IsPathRooted($OutputRoot)) {
    $OutputRoot
}
else {
    Join-Path $scriptRoot $OutputRoot
}
$resolvedOutputRoot = [System.IO.Path]::GetFullPath($resolvedOutputRoot)

if (-not (Test-Path $resolvedOutputRoot)) {
    New-Item -Path $resolvedOutputRoot -ItemType Directory | Out-Null
}

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$bundleDir = Join-Path $resolvedOutputRoot ("bundle-{0}" -f $timestamp)
New-Item -Path $bundleDir -ItemType Directory | Out-Null

$reportScript = Join-Path $scriptRoot "report-ml-environment.ps1"
$statusScript = Join-Path $scriptRoot "status-ml-pipeline.ps1"
$nextStepsScript = Join-Path $scriptRoot "next-steps-ml-k8s.ps1"

if (-not (Test-Path $reportScript)) { throw "Missing script: $reportScript" }
if (-not (Test-Path $statusScript)) { throw "Missing script: $statusScript" }
if (-not (Test-Path $nextStepsScript)) { throw "Missing script: $nextStepsScript" }

# 1) Environment markdown report
& $reportScript -OutputDirectory $bundleDir

# 2) Machine-readable readiness status
$statusJsonPath = Join-Path $bundleDir "status.json"
$statusParams = @{
    ManifestPath = $ManifestPath
    OutputJson = $true
    OutputFile = $statusJsonPath
}
if ($KubeConfigPath) {
    $statusParams.KubeConfigPath = $KubeConfigPath
}

$statusExitCode = 0
try {
    & $statusScript @statusParams
    $statusExitCode = $LASTEXITCODE
}
catch {
    $statusExitCode = 1
    $errorPath = Join-Path $bundleDir "status-error.txt"
    Set-Content -Path $errorPath -Value $_.ToString() -Encoding UTF8
}

# 3) Human-readable next-steps output
$nextStepsPath = Join-Path $bundleDir "next-steps.txt"
$nextStepsOutput = & $nextStepsScript 2>&1 | Out-String
Set-Content -Path $nextStepsPath -Value $nextStepsOutput -Encoding UTF8

# 4) Human-readable summary
$summaryPath = Join-Path $bundleDir "summary.txt"
$summaryLines = @()
$summaryLines += "ML Support Bundle Summary"
$summaryLines += "Generated: $(Get-Date -Format o)"
$summaryLines += "Status exit code: $statusExitCode"
$summaryLines += ""

if (Test-Path $statusJsonPath) {
    try {
        $statusObj = Get-Content -Path $statusJsonPath -Raw | ConvertFrom-Json
        $summaryLines += "Ready: $($statusObj.ready)"
        $summaryLines += "Blocking checks: $($statusObj.blockingChecks)"

        if ($statusObj.failures -and $statusObj.failures.Count -gt 0) {
            $summaryLines += "Failures:"
            foreach ($failure in $statusObj.failures) {
                $summaryLines += "- $failure"
            }
        }

        if ($statusObj.warnings -and $statusObj.warnings.Count -gt 0) {
            $summaryLines += "Warnings:"
            foreach ($warning in $statusObj.warnings) {
                $summaryLines += "- $warning"
            }
        }
    }
    catch {
        $summaryLines += "Could not parse status.json"
    }
}
else {
    $summaryLines += "status.json was not generated."
}

$summaryLines += ""
$summaryLines += "Next steps are in next-steps.txt"
Set-Content -Path $summaryPath -Value $summaryLines -Encoding UTF8

# 5) Bundle metadata
$metadata = [ordered]@{
    generatedAt = (Get-Date -Format o)
    bundleDirectory = $bundleDir
    statusExitCode = $statusExitCode
    ready = ($statusExitCode -eq 0)
    files = @()
}
$metaPath = Join-Path $bundleDir "bundle-metadata.json"
$metadata | ConvertTo-Json -Depth 5 | Set-Content -Path $metaPath -Encoding UTF8

# Refresh metadata file list after all files are present (including metadata itself)
$metadata.files = @(Get-ChildItem -Path $bundleDir -File | Select-Object -ExpandProperty Name)
$metadata | ConvertTo-Json -Depth 5 | Set-Content -Path $metaPath -Encoding UTF8

Write-Host "Support bundle created: $bundleDir" -ForegroundColor Green
Write-Host "Files:" -ForegroundColor Yellow
Get-ChildItem -Path $bundleDir -File | ForEach-Object { Write-Host "- $($_.Name)" -ForegroundColor Yellow }

if ($statusExitCode -ne 0) {
    exit 1
}
