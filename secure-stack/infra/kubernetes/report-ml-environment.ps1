Param(
    [string]$OutputDirectory = "./logs"
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

. (Join-Path $scriptRoot "ml-pipeline-common.ps1")

$resolvedOutputDirectory = Resolve-ScriptRelativePath -ScriptRoot $scriptRoot -Path $OutputDirectory
if (-not (Test-Path $resolvedOutputDirectory)) {
    New-Item -Path $resolvedOutputDirectory -ItemType Directory | Out-Null
}
$resolvedOutputDirectory = [System.IO.Path]::GetFullPath($resolvedOutputDirectory)

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$reportPath = Join-Path $resolvedOutputDirectory ("ml-env-report-{0}.md" -f $timestamp)
$reportPath = [System.IO.Path]::GetFullPath($reportPath)

$lines = @()
$lines += "# ML Environment Report"
$lines += ""
$lines += "Generated: $(Get-Date -Format o)"
$lines += "Host: $env:COMPUTERNAME"
$lines += "User: $env:USERNAME"
$lines += ""

$kubectlFound = Test-CommandAvailable -CommandName "kubectl"
$dockerFound = Test-CommandAvailable -CommandName "docker"
$defaultKubeConfig = Join-Path $HOME ".kube/config"

$lines += "## Tooling"
$lines += ""
$lines += "- kubectl in PATH: $kubectlFound"
$lines += "- docker in PATH: $dockerFound"
$lines += "- default kubeconfig exists ($defaultKubeConfig): $(Test-Path $defaultKubeConfig)"
$lines += ""

if ($kubectlFound) {
    $lines += "## Kubernetes"
    $lines += ""

    try {
        $context = kubectl config current-context 2>$null
        if ([string]::IsNullOrWhiteSpace($context)) {
            $lines += "- current context: <not set>"
        }
        else {
            $lines += "- current context: $context"
        }
    }
    catch {
        $lines += "- current context: <error reading>"
    }

    $lines += ""
    $lines += "### Contexts"
    $lines += ""
    $contextOutput = kubectl config get-contexts 2>&1
    if ($contextOutput) {
        $lines += "Contexts output:"
        foreach ($line in $contextOutput) {
            $lines += "- $line"
        }
    }
    else {
        $lines += "No contexts output returned."
    }
    $lines += ""
}

Set-Content -Path $reportPath -Value $lines -Encoding UTF8
Write-Host "Environment report written: $reportPath" -ForegroundColor Green
