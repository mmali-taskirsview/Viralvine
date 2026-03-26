Param(
    [string]$Namespace = "ml-pipeline",
    [string]$ManifestPath = "./ml-pipeline-deployment.yaml",
    [string]$KubeConfigPath,
    [switch]$BuildImages,
    [string]$ImageTag = "1.0.0",
    [string]$ServingDockerfile = "Dockerfile.serving",
    [string]$OrchestratorDockerfile = "Dockerfile.orchestrator",
    [switch]$UpdateImageTags,
    [switch]$DryRun,
    [switch]$PreflightOnly,
    [switch]$SkipRolloutWait,
    [int]$RolloutTimeoutSeconds = 300,
    [switch]$EnableTranscript,
    [string]$LogDirectory = "./logs",
    [string]$KindCluster = "",
    [switch]$LoadIntoKind
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$tempManifestPath = $null

. (Join-Path $scriptRoot "ml-pipeline-common.ps1")

function Test-ApiResourceAvailable {
    Param(
        [Parameter(Mandatory = $true)]
        [string]$ApiVersion,
        [Parameter(Mandatory = $true)]
        [string]$Kind
    )

    $parts = $ApiVersion.Split("/", 2)
    if ($parts.Length -ne 2) {
        return $true
    }

    $apiGroup = $parts[0]
    $apiVersionName = $parts[1]
    $resource = kubectl api-resources --api-group=$apiGroup --output=name 2>$null
    if (-not $resource) {
        return $false
    }

    $matchedResource = kubectl api-resources --api-group=$apiGroup --output=wide 2>$null |
        Select-String -Pattern ("^\S+\s+{0}\s+.*\s+{1}\s*$" -f [regex]::Escape($Kind), [regex]::Escape($apiVersionName))

    return [bool]$matchedResource
}

function New-ClusterCompatibleManifest {
    Param(
        [Parameter(Mandatory = $true)]
        [string]$ManifestPath
    )

    $manifestContent = Get-Content -Path $ManifestPath -Raw
    $documents = [regex]::Split($manifestContent, "(?m)^---\s*$")
    $keptDocuments = @()
    $skippedKinds = New-Object System.Collections.Generic.List[string]

    foreach ($document in $documents) {
        if ([string]::IsNullOrWhiteSpace($document)) {
            continue
        }

        $apiVersionMatch = [regex]::Match($document, '(?m)^apiVersion:\s*([^\r\n#]+)')
        $kindMatch = [regex]::Match($document, '(?m)^kind:\s*([^\r\n#]+)')

        if (-not $apiVersionMatch.Success -or -not $kindMatch.Success) {
            $keptDocuments += $document.Trim()
            continue
        }

        $apiVersion = $apiVersionMatch.Groups[1].Value.Trim()
        $kind = $kindMatch.Groups[1].Value.Trim()

        if ((-not $apiVersion.StartsWith("networking.istio.io/")) -and (-not $apiVersion.StartsWith("security.istio.io/")) -and (-not $apiVersion.StartsWith("monitoring.coreos.com/"))) {
            $keptDocuments += $document.Trim()
            continue
        }

        if (Test-ApiResourceAvailable -ApiVersion $apiVersion -Kind $kind) {
            $keptDocuments += $document.Trim()
        }
        else {
            $skippedKinds.Add("$apiVersion $kind") | Out-Null
        }
    }

    if ($skippedKinds.Count -eq 0) {
        return @{
            Path = $ManifestPath
            TempPath = $null
            SkippedKinds = @()
        }
    }

    $tempPath = Join-Path $env:TEMP ("ml-pipeline-compatible.{0}.yaml" -f [guid]::NewGuid())
    $documentSeparator = [Environment]::NewLine + "---" + [Environment]::NewLine
    $normalizedContent = ($keptDocuments -join $documentSeparator) + [Environment]::NewLine
    Set-Content -Path $tempPath -Value $normalizedContent -Encoding UTF8

    return @{
        Path = $tempPath
        TempPath = $tempPath
        SkippedKinds = $skippedKinds.ToArray()
    }
}

$transcriptState = Start-OperationTranscript -Enabled $EnableTranscript -ScriptRoot $scriptRoot -LogDirectory $LogDirectory -LogFilePrefix "deploy-ml-pipeline"
$transcriptStarted = $transcriptState.Started
$compatManifestTempPath = $null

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

    $compatibleManifest = New-ClusterCompatibleManifest -ManifestPath $resolvedManifestPath
    $compatManifestTempPath = $compatibleManifest.TempPath
    if ($compatibleManifest.SkippedKinds.Count -gt 0) {
        Write-Host ("Skipping unsupported mesh resources: {0}" -f ($compatibleManifest.SkippedKinds -join ", ")) -ForegroundColor Yellow
    }

    kubectl apply --dry-run=client -f $compatibleManifest.Path | Out-Null
    Write-Host "Preflight checks passed." -ForegroundColor Green

    if ($PreflightOnly) {
        Write-Host "Preflight-only mode enabled. No resources were applied." -ForegroundColor Green
        return
    }

    $manifestToApply = $compatibleManifest.Path

    if ($BuildImages) {
        Write-Host "Building ML pipeline images with tag $ImageTag" -ForegroundColor Yellow

        $mlPipelinePath = Join-Path $scriptRoot "../../ml_pipeline"
        Push-Location $mlPipelinePath
        try {
            $resolvedServingDockerfile = $ServingDockerfile
            $preferIncrementalServingBuild = ($LoadIntoKind -or [bool]$KindCluster) -and ($ServingDockerfile -eq "Dockerfile.serving")
            if ($preferIncrementalServingBuild -and (Test-Path "Dockerfile.serving.dev")) {
                $resolvedServingDockerfile = "Dockerfile.serving.dev"
                Write-Host "Using incremental serving Dockerfile for kind workflow: $resolvedServingDockerfile" -ForegroundColor Yellow
            }

            $resolvedOrchestratorDockerfile = $OrchestratorDockerfile
            $preferIncrementalOrchestratorBuild = ($LoadIntoKind -or [bool]$KindCluster) -and ($OrchestratorDockerfile -eq "Dockerfile.orchestrator")
            if ($preferIncrementalOrchestratorBuild -and (Test-Path "Dockerfile.orchestrator.dev")) {
                $resolvedOrchestratorDockerfile = "Dockerfile.orchestrator.dev"
                Write-Host "Using incremental orchestrator Dockerfile for kind workflow: $resolvedOrchestratorDockerfile" -ForegroundColor Yellow
            }

            if (-not (Test-Path $resolvedServingDockerfile)) {
                throw "Serving Dockerfile not found: $(Join-Path $mlPipelinePath $resolvedServingDockerfile)"
            }

            if (-not (Test-Path $resolvedOrchestratorDockerfile)) {
                throw "Orchestrator Dockerfile not found: $(Join-Path $mlPipelinePath $resolvedOrchestratorDockerfile)"
            }

            Invoke-NativeCommand -CommandName "docker" -Arguments @("build", "-f", $resolvedServingDockerfile, "-t", "viralvine/ml-serving:$ImageTag", ".") -FailureMessage "Serving image build failed"
            Invoke-NativeCommand -CommandName "docker" -Arguments @("build", "-f", $resolvedOrchestratorDockerfile, "-t", "viralvine/ml-orchestrator:$ImageTag", ".") -FailureMessage "Orchestrator image build failed"
        }
        finally {
            Pop-Location
        }
    }

    # Load images into kind cluster — works with or without -BuildImages
    if ($LoadIntoKind) {
        $kindArgs = @("load", "docker-image")
        if ($KindCluster) { $kindArgs += @("--name", $KindCluster) }
        $clusterLabel = if ($KindCluster) { " '$KindCluster'" } else { "" }
        Write-Host "Loading images into kind cluster${clusterLabel}..." -ForegroundColor Yellow
        Invoke-NativeCommand -CommandName "kind" -Arguments ($kindArgs + @("viralvine/ml-serving:$ImageTag")) -FailureMessage "Failed to load serving image into kind"
        Invoke-NativeCommand -CommandName "kind" -Arguments ($kindArgs + @("viralvine/ml-orchestrator:$ImageTag")) -FailureMessage "Failed to load orchestrator image into kind"
        Write-Host "Images loaded into kind." -ForegroundColor Green
    }

    if ($UpdateImageTags) {
        Write-Host "Updating image tags in manifest to $ImageTag" -ForegroundColor Yellow

        $manifestContent = Get-Content -Path $manifestToApply -Raw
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
        $deploymentsToWatch = @("ml-serving-api", "ml-orchestrator")
        # Also wait on mlflow if it exists in the cluster
        $mlflowExists = kubectl get deployment mlflow -n $Namespace --no-headers 2>$null
        if ($mlflowExists) { $deploymentsToWatch += "mlflow" }
        foreach ($dep in $deploymentsToWatch) {
            kubectl rollout status "deployment/$dep" -n $Namespace --timeout="$($RolloutTimeoutSeconds)s"
        }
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

    if ($compatManifestTempPath -and (Test-Path $compatManifestTempPath)) {
        Remove-Item -Path $compatManifestTempPath -Force
    }

    Stop-OperationTranscript -Started $transcriptStarted
}
