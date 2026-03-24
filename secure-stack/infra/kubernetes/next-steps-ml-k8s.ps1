$ErrorActionPreference = "Stop"

function Has-Cmd {
    Param([string]$Name)
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

$kubectl = Has-Cmd -Name "kubectl"
$docker = Has-Cmd -Name "docker"
$az = Has-Cmd -Name "az"
$aws = Has-Cmd -Name "aws"
$gcloud = Has-Cmd -Name "gcloud"
$kind = Has-Cmd -Name "kind"
$minikube = Has-Cmd -Name "minikube"
$winget = Has-Cmd -Name "winget"
$choco = Has-Cmd -Name "choco"
$scoop = Has-Cmd -Name "scoop"

$defaultKubeConfig = Join-Path $HOME ".kube/config"
$hasDefaultKubeConfig = Test-Path $defaultKubeConfig
$hasContext = $false

if ($kubectl) {
    try {
        $ctx = kubectl config current-context 2>$null
        $hasContext = -not [string]::IsNullOrWhiteSpace($ctx)
    }
    catch {
        $hasContext = $false
    }
}

Write-Host "ML Kubernetes Next Steps" -ForegroundColor Cyan
Write-Host ""
Write-Host "Current state:" -ForegroundColor Yellow
Write-Host "- kubectl: $kubectl" -ForegroundColor Yellow
Write-Host "- docker: $docker" -ForegroundColor Yellow
Write-Host "- default kubeconfig exists: $hasDefaultKubeConfig ($defaultKubeConfig)" -ForegroundColor Yellow
Write-Host "- active context configured: $hasContext" -ForegroundColor Yellow
Write-Host ""

$step = 1

if (-not $kubectl) {
    Write-Host "$step. Install kubectl." -ForegroundColor Green
    if ($winget) { Write-Host "   winget install --id Kubernetes.kubectl --source winget" -ForegroundColor Green }
    if ($choco) { Write-Host "   choco install kubernetes-cli -y" -ForegroundColor Green }
    if ($scoop) { Write-Host "   scoop install kubectl" -ForegroundColor Green }
    if (-not ($winget -or $choco -or $scoop)) { Write-Host "   Install kubectl from: https://kubernetes.io/docs/tasks/tools/" -ForegroundColor Green }
    $step++
}

if (-not $docker) {
    Write-Host "$step. Install Docker Desktop (required only for -BuildImages)." -ForegroundColor Green
    if ($winget) { Write-Host "   winget install --id Docker.DockerDesktop --source winget" -ForegroundColor Green }
    if ($choco) { Write-Host "   choco install docker-desktop -y" -ForegroundColor Green }
    if ($scoop) { Write-Host "   scoop bucket add extras; scoop install docker" -ForegroundColor Green }
    if (-not ($winget -or $choco -or $scoop)) { Write-Host "   Install Docker Desktop from: https://www.docker.com/products/docker-desktop/" -ForegroundColor Green }
    $step++
}

if (-not $hasDefaultKubeConfig) {
    Write-Host "$step. Obtain kubeconfig using one provider path below:" -ForegroundColor Green
    if ($az) {
        Write-Host "   Azure: az aks get-credentials --resource-group <rg> --name <cluster> --overwrite-existing" -ForegroundColor Green
    }
    if ($aws) {
        Write-Host "   AWS: aws eks update-kubeconfig --name <cluster> --region <region>" -ForegroundColor Green
    }
    if ($gcloud) {
        Write-Host "   GCP: gcloud container clusters get-credentials <cluster> --region <region>" -ForegroundColor Green
    }
    if ($kind) {
        Write-Host "   kind: kind create cluster --name viralvine" -ForegroundColor Green
    }
    if ($minikube) {
        Write-Host "   minikube: minikube start" -ForegroundColor Green
    }
    if (-not ($az -or $aws -or $gcloud -or $kind -or $minikube)) {
        Write-Host "   No provider/local-cluster CLI detected. Run kubeconfig-help:" -ForegroundColor Green
        Write-Host "   .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action kubeconfig-help" -ForegroundColor Green
    }
    $step++
}

if (-not $hasContext) {
    Write-Host "$step. Set active context." -ForegroundColor Green
    if ($kubectl) {
        Write-Host "   kubectl config get-contexts" -ForegroundColor Green
    }
    Write-Host "   .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action set-context -AutoSelectSingleContext" -ForegroundColor Green
    Write-Host "   or" -ForegroundColor Green
    Write-Host "   .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action set-context -ContextName <context-name>" -ForegroundColor Green
    $step++
}

Write-Host "$step. Validate readiness and deployment path." -ForegroundColor Green
Write-Host "   .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action status" -ForegroundColor Green
Write-Host "   .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action preflight" -ForegroundColor Green
Write-Host "   .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action dryrun" -ForegroundColor Green
