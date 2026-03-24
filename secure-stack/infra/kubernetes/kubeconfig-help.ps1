$ErrorActionPreference = "Stop"

function Test-CommandInPath {
    Param([string]$Name)
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Write-InstallHints {
    Param(
        [Parameter(Mandatory = $true)]
        [string]$ToolName,
        [Parameter(Mandatory = $true)]
        [string]$WingetId,
        [string]$ChocoName,
        [string]$ScoopName
    )

    Write-Host "Install $ToolName with one of:" -ForegroundColor Yellow
    if (Test-CommandInPath -Name "winget") {
        Write-Host "- winget install --id $WingetId --source winget" -ForegroundColor Yellow
    }
    if ($ChocoName -and (Test-CommandInPath -Name "choco")) {
        Write-Host "- choco install $ChocoName -y" -ForegroundColor Yellow
    }
    if ($ScoopName -and (Test-CommandInPath -Name "scoop")) {
        Write-Host "- scoop install $ScoopName" -ForegroundColor Yellow
    }
    Write-Host ""
}

Write-Host "Kubeconfig Source Helper" -ForegroundColor Cyan
Write-Host "Use one of these providers to generate/populate kubeconfig." -ForegroundColor Yellow
Write-Host ""

$hasProvider = $false
$hasLocalClusterPath = $false

if (Test-CommandInPath -Name "az") {
    $hasProvider = $true
    Write-Host "[Azure CLI detected]" -ForegroundColor Green
    Write-Host "1. az login" -ForegroundColor Yellow
    Write-Host "2. az aks list -o table" -ForegroundColor Yellow
    Write-Host "3. az aks get-credentials --resource-group <rg> --name <cluster> --overwrite-existing" -ForegroundColor Yellow
    Write-Host ""
}

if (Test-CommandInPath -Name "aws") {
    $hasProvider = $true
    Write-Host "[AWS CLI detected]" -ForegroundColor Green
    Write-Host "1. aws configure" -ForegroundColor Yellow
    Write-Host "2. aws eks list-clusters --region <region>" -ForegroundColor Yellow
    Write-Host "3. aws eks update-kubeconfig --name <cluster> --region <region>" -ForegroundColor Yellow
    Write-Host ""
}

if (Test-CommandInPath -Name "gcloud") {
    $hasProvider = $true
    Write-Host "[Google Cloud CLI detected]" -ForegroundColor Green
    Write-Host "1. gcloud auth login" -ForegroundColor Yellow
    Write-Host "2. gcloud container clusters list --region <region>" -ForegroundColor Yellow
    Write-Host "3. gcloud container clusters get-credentials <cluster> --region <region>" -ForegroundColor Yellow
    Write-Host ""
}

if (Test-CommandInPath -Name "kubectx") {
    Write-Host "[kubectx detected] Optional context helper available." -ForegroundColor Green
    Write-Host "- List/switch contexts quickly: kubectx" -ForegroundColor Yellow
    Write-Host ""
}

if (Test-CommandInPath -Name "kind") {
    $hasLocalClusterPath = $true
    Write-Host "[kind detected] Local cluster option available." -ForegroundColor Green
    Write-Host "1. kind create cluster --name viralvine" -ForegroundColor Yellow
    Write-Host "2. kubectl config get-contexts" -ForegroundColor Yellow
    Write-Host ""
}

if (Test-CommandInPath -Name "minikube") {
    $hasLocalClusterPath = $true
    Write-Host "[minikube detected] Local cluster option available." -ForegroundColor Green
    Write-Host "1. minikube start" -ForegroundColor Yellow
    Write-Host "2. kubectl config get-contexts" -ForegroundColor Yellow
    Write-Host ""
}

if (-not $hasProvider -and -not $hasLocalClusterPath) {
    Write-Host "No cloud provider CLI detected (az/aws/gcloud)." -ForegroundColor Red
    Write-Host "Install one provider CLI or a local cluster tool, then rerun this helper." -ForegroundColor Yellow
    Write-Host "" 

    Write-InstallHints -ToolName "Azure CLI" -WingetId "Microsoft.AzureCLI" -ChocoName "azure-cli" -ScoopName "azure-cli"
    Write-InstallHints -ToolName "AWS CLI" -WingetId "Amazon.AWSCLI" -ChocoName "awscli" -ScoopName "aws"
    Write-InstallHints -ToolName "Google Cloud CLI" -WingetId "Google.CloudSDK" -ChocoName "gcloudsdk" -ScoopName "gcloud"

    Write-Host "Optional local cluster tools:" -ForegroundColor Yellow
    Write-InstallHints -ToolName "kind" -WingetId "Kubernetes.kind" -ChocoName "kubernetes-kind" -ScoopName "kind"
    Write-InstallHints -ToolName "minikube" -WingetId "Kubernetes.minikube" -ChocoName "minikube" -ScoopName "minikube"
}

Write-Host "After kubeconfig is populated, run:" -ForegroundColor Cyan
Write-Host ".\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action set-context -AutoSelectSingleContext" -ForegroundColor Yellow
Write-Host ".\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action status" -ForegroundColor Yellow

if (-not $hasProvider -and -not $hasLocalClusterPath) {
    exit 1
}
