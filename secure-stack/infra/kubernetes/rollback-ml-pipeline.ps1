Param(
    [string]$Namespace = "ml-pipeline",
    [string]$KubeConfigPath,
    [string]$ServingRevision,
    [string]$OrchestratorRevision,
    [switch]$ShowHistoryOnly,
    [switch]$SkipRolloutWait,
    [int]$RolloutTimeoutSeconds = 300,
    [switch]$EnableTranscript,
    [string]$LogDirectory = "./logs"
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

. (Join-Path $scriptRoot "ml-pipeline-common.ps1")

$transcriptState = Start-OperationTranscript -Enabled $EnableTranscript -ScriptRoot $scriptRoot -LogDirectory $LogDirectory -LogFilePrefix "rollback-ml-pipeline"
$transcriptStarted = $transcriptState.Started

if ($transcriptStarted) {
    Write-Host "Transcript logging enabled: $($transcriptState.Path)" -ForegroundColor Yellow
}

try {
    Write-Host "Starting ML pipeline rollback..." -ForegroundColor Cyan

    Initialize-KubeConfig -KubeConfigPath $KubeConfigPath

    Assert-KubectlAvailable

    $currentContext = Get-CurrentKubeContext

    Write-Host "kubectl context: $currentContext" -ForegroundColor Yellow
    Write-Host "Namespace: $Namespace" -ForegroundColor Yellow

    Write-Host "Rollout history for ml-serving-api:" -ForegroundColor Yellow
    kubectl rollout history deployment/ml-serving-api -n $Namespace

    Write-Host "Rollout history for ml-orchestrator:" -ForegroundColor Yellow
    kubectl rollout history deployment/ml-orchestrator -n $Namespace

    if ($ShowHistoryOnly) {
        Write-Host "History-only mode enabled. No rollback actions were performed." -ForegroundColor Green
        return
    }

    if ($ServingRevision) {
        Write-Host "Rolling back ml-serving-api to revision $ServingRevision" -ForegroundColor Yellow
        kubectl rollout undo deployment/ml-serving-api -n $Namespace --to-revision=$ServingRevision
    }
    else {
        Write-Host "Rolling back ml-serving-api to previous revision" -ForegroundColor Yellow
        kubectl rollout undo deployment/ml-serving-api -n $Namespace
    }

    if ($OrchestratorRevision) {
        Write-Host "Rolling back ml-orchestrator to revision $OrchestratorRevision" -ForegroundColor Yellow
        kubectl rollout undo deployment/ml-orchestrator -n $Namespace --to-revision=$OrchestratorRevision
    }
    else {
        Write-Host "Rolling back ml-orchestrator to previous revision" -ForegroundColor Yellow
        kubectl rollout undo deployment/ml-orchestrator -n $Namespace
    }

    if (-not $SkipRolloutWait) {
        Write-Host "Waiting for rollback rollouts to become ready..." -ForegroundColor Yellow
        kubectl rollout status deployment/ml-serving-api -n $Namespace --timeout=$($RolloutTimeoutSeconds)s
        kubectl rollout status deployment/ml-orchestrator -n $Namespace --timeout=$($RolloutTimeoutSeconds)s
    }
    else {
        Write-Host "Skipping rollout wait checks." -ForegroundColor Yellow
    }

    Write-Host "Current pods:" -ForegroundColor Yellow
    kubectl get pods -n $Namespace

    Write-Host "Current services:" -ForegroundColor Yellow
    kubectl get svc -n $Namespace

    Write-Host "ML pipeline rollback completed." -ForegroundColor Green
}
finally {
    Stop-OperationTranscript -Started $transcriptStarted
}
