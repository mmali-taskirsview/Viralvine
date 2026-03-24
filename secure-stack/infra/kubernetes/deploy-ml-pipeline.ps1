Param(
    [string]$Namespace = "ml-pipeline",
    [string]$ManifestPath = "./ml-pipeline-deployment.yaml",
    [string]$KubeConfigPath,
    [switch]$BuildImages,
    [string]$ImageTag = "1.0.0",
    [switch]$UpdateImageTags,
    [switch]$DryRun,
    [switch]$PreflightOnly,
    [switch]$SkipRolloutWait,
    [int]$RolloutTimeoutSeconds = 300,
    [switch]$EnableTranscript,
    [string]$LogDirectory = "./logs"
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$tempManifestPath = $null

. (Join-Path $scriptRoot "ml-pipeline-common.ps1")

$transcriptState = Start-OperationTranscript -Enabled $EnableTranscript -ScriptRoot $scriptRoot -LogDirectory $LogDirectory -LogFilePrefix "deploy-ml-pipeline"
$transcriptStarted = $transcriptState.Started

if ($transcriptStarted) {
    Write-Host "Transcript logging enabled: $($transcriptState.Path)" -ForegroundColor Yellow
}

try {
    Write-Host "Starting ML pipeline deployment..." -ForegroundColor Cyan

    Initialize-KubeConfig -KubeConfigPath $KubeConfigPath

    $resolvedManifestPath = Resolve-ScriptRelativePath -ScriptRoot $scriptRoot -Path $ManifestPath

    Assert-KubectlAvailable

    if ($BuildImages) {
        Assert-DockerAvailable
    }

    if (-not (Test-Path $resolvedManifestPath)) {
        throw "Manifest file not found: $resolvedManifestPath"
    }

    Write-Host "Running preflight checks..." -ForegroundColor Yellow
    $currentContext = Get-CurrentKubeContext
    Write-Host "kubectl context: $currentContext" -ForegroundColor Yellow

    if (-not (Test-KubeNamespaceExists -Namespace $Namespace)) {
        Write-Host "Namespace '$Namespace' does not exist yet. It may be created by the manifest." -ForegroundColor Yellow
    }

    kubectl apply --dry-run=client -f $resolvedManifestPath | Out-Null
    Write-Host "Preflight checks passed." -ForegroundColor Green

    if ($PreflightOnly) {
        Write-Host "Preflight-only mode enabled. No resources were applied." -ForegroundColor Green
        return
    }

    $manifestToApply = $resolvedManifestPath

    if ($BuildImages) {
        Write-Host "Building ML pipeline images with tag $ImageTag" -ForegroundColor Yellow

        $mlPipelinePath = Join-Path $scriptRoot "../../ml_pipeline"
        Push-Location $mlPipelinePath
        try {
            docker build -f Dockerfile.serving -t viralvine/ml-serving:$ImageTag .
            docker build -f Dockerfile.orchestrator -t viralvine/ml-orchestrator:$ImageTag .
        }
        finally {
            Pop-Location
        }
    }

    if ($UpdateImageTags) {
        Write-Host "Updating image tags in manifest to $ImageTag" -ForegroundColor Yellow

        $manifestContent = Get-Content -Path $resolvedManifestPath -Raw
        $updatedContent = $manifestContent
        $updatedContent = $updatedContent -replace '(?m)(image:\s*viralvine/ml-serving:)[^\s]+' , ("`${1}$ImageTag")
        $updatedContent = $updatedContent -replace '(?m)(image:\s*viralvine/ml-orchestrator:)[^\s]+' , ("`${1}$ImageTag")

        if ($updatedContent -ne $manifestContent) {
            $tempManifestPath = Join-Path $env:TEMP ("ml-pipeline-deployment.{0}.yaml" -f [guid]::NewGuid())
            Set-Content -Path $tempManifestPath -Value $updatedContent -Encoding UTF8
            $manifestToApply = $tempManifestPath
            Write-Host "Using temporary manifest: $manifestToApply" -ForegroundColor Yellow
        }
        else {
            Write-Host "No matching ML image references were found to update." -ForegroundColor Yellow
        }
    }

    Write-Host "Applying manifest: $manifestToApply" -ForegroundColor Yellow

    if ($DryRun) {
        kubectl apply --dry-run=client -f $manifestToApply
        Write-Host "Dry run completed successfully." -ForegroundColor Green
        return
    }

    kubectl apply -f $manifestToApply

    if (-not $SkipRolloutWait) {
        Write-Host "Waiting for deployments to become ready..." -ForegroundColor Yellow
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

    Write-Host "ML pipeline deployment completed." -ForegroundColor Green
}
finally {
    if ($tempManifestPath -and (Test-Path $tempManifestPath)) {
        Remove-Item -Path $tempManifestPath -Force
    }

    Stop-OperationTranscript -Started $transcriptStarted
}
