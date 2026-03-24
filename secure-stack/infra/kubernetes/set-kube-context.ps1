Param(
    [string]$ContextName,
    [string]$KubeConfigPath,
    [switch]$ListOnly,
    [switch]$AutoSelectSingleContext
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

. (Join-Path $scriptRoot "ml-pipeline-common.ps1")

Initialize-KubeConfig -KubeConfigPath $KubeConfigPath
Assert-KubectlAvailable

Write-Host "Available contexts:" -ForegroundColor Cyan
kubectl config get-contexts

if ($ListOnly) {
    Write-Host "List-only mode enabled. No context selected." -ForegroundColor Yellow
    return
}

if ([string]::IsNullOrWhiteSpace($ContextName)) {
    if (-not $AutoSelectSingleContext) {
        throw "ContextName is required unless -ListOnly or -AutoSelectSingleContext is used."
    }

    $contextNames = @(kubectl config get-contexts -o name 2>$null)
    if (-not $contextNames -or $contextNames.Count -eq 0) {
        Write-Host "No contexts are currently available." -ForegroundColor Red
        Write-Host "Next steps:" -ForegroundColor Yellow
        Write-Host "- Bootstrap kubeconfig: .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action bootstrap-kubeconfig -SourceKubeConfigPath C:\\path\\to\\config -Force" -ForegroundColor Yellow
        Write-Host "- Then rerun: .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action set-context -AutoSelectSingleContext" -ForegroundColor Yellow
        throw "No contexts available to auto-select."
    }

    if ($contextNames.Count -gt 1) {
        Write-Host "Multiple contexts found. Choose one with -ContextName:" -ForegroundColor Yellow
        foreach ($name in $contextNames) {
            Write-Host "- $name" -ForegroundColor Yellow
        }
        Write-Host "Example: .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action set-context -ContextName <context-name>" -ForegroundColor Yellow
        throw "Auto-select is only supported when exactly one context exists."
    }

    $ContextName = $contextNames[0]
    Write-Host "Auto-selected context: $ContextName" -ForegroundColor Yellow
}

Write-Host "Setting kubectl context: $ContextName" -ForegroundColor Yellow
kubectl config use-context $ContextName | Out-Null

$currentContext = Get-CurrentKubeContext
Write-Host "Active context: $currentContext" -ForegroundColor Green
