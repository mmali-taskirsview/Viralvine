Param(
    [switch]$ShowBootstrapCommands,
    [switch]$OutputJson,
    [string]$OutputFile
)

$ErrorActionPreference = "Stop"

$searchRoots = @(
    (Join-Path $HOME ".kube"),
    (Join-Path $env:USERPROFILE ".kube"),
    (Join-Path $env:USERPROFILE "Downloads"),
    (Join-Path $env:USERPROFILE "Desktop")
) | Select-Object -Unique

$patterns = @("config", "*.kubeconfig", "*kube*config*.yml", "*kube*config*.yaml")

$results = @()

foreach ($root in $searchRoots) {
    if (-not $root -or -not (Test-Path $root)) {
        continue
    }

    foreach ($pattern in $patterns) {
        $found = Get-ChildItem -Path $root -Recurse -File -Filter $pattern -ErrorAction SilentlyContinue | Select-Object -First 50 -ExpandProperty FullName
        if ($found) {
            $results += $found
        }
    }
}

$results = @($results | Select-Object -Unique)

$payload = [ordered]@{
    checkedRoots = @($searchRoots)
    candidates = @($results)
    count = $results.Count
}

if ($OutputJson) {
    $json = $payload | ConvertTo-Json -Depth 5
    if ($OutputFile) {
        $target = [System.IO.Path]::GetFullPath($OutputFile)
        $dir = Split-Path -Parent $target
        if ($dir -and -not (Test-Path $dir)) {
            New-Item -ItemType Directory -Path $dir | Out-Null
        }
        Set-Content -Path $target -Value $json -Encoding UTF8
    }
    else {
        Write-Output $json
    }
}

if (-not $results -or $results.Count -eq 0) {
    Write-Host "No kubeconfig candidates found in common locations." -ForegroundColor Yellow
    Write-Host "Checked roots:" -ForegroundColor Yellow
    foreach ($root in $searchRoots) {
        Write-Host "- $root" -ForegroundColor Yellow
    }
    exit 1
}

Write-Host "Discovered kubeconfig candidates:" -ForegroundColor Green
foreach ($path in $results) {
    Write-Host "- $path" -ForegroundColor Green
}

if ($ShowBootstrapCommands) {
    Write-Host "" 
    Write-Host "Bootstrap command examples:" -ForegroundColor Cyan
    foreach ($path in $results) {
        Write-Host ".\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action bootstrap-kubeconfig -SourceKubeConfigPath \"$path\" -Force" -ForegroundColor Cyan
    }
}
