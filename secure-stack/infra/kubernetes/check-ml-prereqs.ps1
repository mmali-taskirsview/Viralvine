Param(
    [switch]$RequireDocker,
    [switch]$AutoFixPath,
    [switch]$PersistUserPath,
    [string]$KubeConfigPath
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

. (Join-Path $scriptRoot "ml-pipeline-common.ps1")

$hasError = $false
$kubectlFound = $false
$dockerFound = $false
$contextConfigured = $false

function Get-WindowsCommandCandidates {
    Param(
        [Parameter(Mandatory = $true)]
        [string]$CommandName
    )

    $paths = @(
        (Join-Path $env:USERPROFILE "scoop\shims\$CommandName.exe"),
        (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages")
    )

    if ($CommandName -eq "kubectl") {
        $paths += (Join-Path $env:ProgramFiles "Kubernetes\kubectl.exe")
        $paths += (Join-Path $env:ProgramFiles "Docker\Docker\resources\bin\kubectl.exe")
    }

    if ($CommandName -eq "docker") {
        $paths += (Join-Path $env:ProgramFiles "Docker\Docker\resources\bin\docker.exe")
    }

    $results = @()
    foreach ($path in $paths) {
        if ([string]::IsNullOrWhiteSpace($path)) {
            continue
        }

        if ($path.EndsWith("Packages")) {
            if (Test-Path $path) {
                $found = Get-ChildItem -Path $path -Recurse -Filter "$CommandName.exe" -ErrorAction SilentlyContinue | Select-Object -First 3 -ExpandProperty FullName
                if ($found) {
                    $results += $found
                }
            }
            continue
        }

        if (Test-Path $path) {
            $results += $path
        }
    }

    return $results | Select-Object -Unique
}

function Write-PathFixSuggestion {
    Param(
        [Parameter(Mandatory = $true)]
        [string]$CommandName
    )

    $candidates = @(Get-WindowsCommandCandidates -CommandName $CommandName)
    if (-not $candidates -or $candidates.Count -eq 0) {
        Write-Host "[INFO] No common local install path was auto-detected for $CommandName." -ForegroundColor Yellow
        return $null
    }

    $commandPath = $candidates[0]
    $commandDir = Split-Path -Parent $commandPath

    Write-Host "[INFO] Detected candidate: $commandPath" -ForegroundColor Yellow
    Write-Host "[INFO] Add to user PATH (PowerShell):" -ForegroundColor Yellow
    Write-Host ("       [Environment]::SetEnvironmentVariable('Path', `$env:Path + ';{0}', 'User')" -f $commandDir) -ForegroundColor Yellow
    Write-Host "       Reopen terminal after updating PATH." -ForegroundColor Yellow

    return $commandDir
}

function Add-PathDirectory {
    Param(
        [Parameter(Mandatory = $true)]
        [string]$Directory,
        [Parameter(Mandatory = $true)]
        [bool]$PersistToUserPath
    )

    $sessionEntries = @($env:Path -split ';' | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
    if ($sessionEntries -notcontains $Directory) {
        $env:Path = "$env:Path;$Directory"
        Write-Host "[INFO] Added to current session PATH: $Directory" -ForegroundColor Yellow
    }

    if ($PersistToUserPath) {
        $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
        $userEntries = @($userPath -split ';' | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
        if ($userEntries -notcontains $Directory) {
            $newUserPath = if ([string]::IsNullOrWhiteSpace($userPath)) { $Directory } else { "$userPath;$Directory" }
            [Environment]::SetEnvironmentVariable('Path', $newUserPath, 'User')
            Write-Host "[INFO] Added to user PATH: $Directory" -ForegroundColor Yellow
        }
    }
}

Write-Host "Checking ML pipeline prerequisites..." -ForegroundColor Cyan

Initialize-KubeConfig -KubeConfigPath $KubeConfigPath

if (Test-CommandAvailable -CommandName "kubectl") {
    $kubectlFound = $true
    Write-Host "[OK] kubectl found" -ForegroundColor Green

    try {
        $currentContext = Get-CurrentKubeContext
        $contextConfigured = $true
        Write-Host "[OK] Active kubectl context: $currentContext" -ForegroundColor Green
    }
    catch {
        Write-Host "[ERR] kubectl context is not configured" -ForegroundColor Red
        Write-Host "[INFO] Available contexts:" -ForegroundColor Yellow
        kubectl config get-contexts
        Write-Host "[INFO] Set one with: kubectl config use-context <context-name>" -ForegroundColor Yellow

        $defaultKubeConfig = Join-Path $HOME ".kube\config"
        if (-not (Test-Path $defaultKubeConfig)) {
            Write-Host "[INFO] Default kubeconfig file not found at: $defaultKubeConfig" -ForegroundColor Yellow
            Write-Host "[INFO] Provide -KubeConfigPath or create/populate the default kubeconfig file." -ForegroundColor Yellow
        }
        $hasError = $true
    }
}
else {
    Write-Host "[ERR] kubectl not found in PATH" -ForegroundColor Red
    $kubectlDir = Write-PathFixSuggestion -CommandName "kubectl"

    if ($AutoFixPath -and $kubectlDir) {
        Add-PathDirectory -Directory $kubectlDir -PersistToUserPath $PersistUserPath
        if (Test-CommandAvailable -CommandName "kubectl") {
            $kubectlFound = $true
            Write-Host "[OK] kubectl found after PATH update" -ForegroundColor Green
            try {
                $currentContext = Get-CurrentKubeContext
                $contextConfigured = $true
                Write-Host "[OK] Active kubectl context: $currentContext" -ForegroundColor Green
            }
            catch {
                Write-Host "[ERR] kubectl context is not configured" -ForegroundColor Red
                Write-Host "[INFO] Available contexts:" -ForegroundColor Yellow
                kubectl config get-contexts
                Write-Host "[INFO] Set one with: kubectl config use-context <context-name>" -ForegroundColor Yellow
                $hasError = $true
            }
        }
        else {
            $hasError = $true
        }
    }
    else {
        $hasError = $true
    }
}

if (Test-CommandAvailable -CommandName "docker") {
    $dockerFound = $true
    Write-Host "[OK] docker found" -ForegroundColor Green
}
else {
    if ($RequireDocker) {
        Write-Host "[ERR] docker not found in PATH (required)" -ForegroundColor Red
        $dockerDir = Write-PathFixSuggestion -CommandName "docker"

        if ($AutoFixPath -and $dockerDir) {
            Add-PathDirectory -Directory $dockerDir -PersistToUserPath $PersistUserPath
            if (Test-CommandAvailable -CommandName "docker") {
                $dockerFound = $true
                Write-Host "[OK] docker found after PATH update" -ForegroundColor Green
            }
            else {
                $hasError = $true
            }
        }
        else {
            $hasError = $true
        }
    }
    else {
        Write-Host "[WARN] docker not found in PATH (optional unless using -BuildImages)" -ForegroundColor Yellow
        $dockerDir = Write-PathFixSuggestion -CommandName "docker"
        if ($AutoFixPath -and $dockerDir) {
            Add-PathDirectory -Directory $dockerDir -PersistToUserPath $PersistUserPath
            if (Test-CommandAvailable -CommandName "docker") {
                $dockerFound = $true
                Write-Host "[OK] docker found after PATH update" -ForegroundColor Green
            }
        }
    }
}

if ($hasError) {
    Write-Host "Prerequisite check failed." -ForegroundColor Red
    Write-Host "Next steps:" -ForegroundColor Yellow

    if (-not $kubectlFound) {
        Write-Host "1. Install kubectl or add it to PATH, then run:" -ForegroundColor Yellow
        Write-Host "   Get-Command kubectl" -ForegroundColor Yellow
    }

    if ($kubectlFound -and -not $contextConfigured) {
        Write-Host "1. List available contexts:" -ForegroundColor Yellow
        Write-Host "   kubectl config get-contexts" -ForegroundColor Yellow
        Write-Host "2. Select a context:" -ForegroundColor Yellow
        Write-Host "   kubectl config use-context <context-name>" -ForegroundColor Yellow
        Write-Host "3. If no contexts are listed, populate kubeconfig and retry." -ForegroundColor Yellow
        Write-Host "   Default location: $HOME\.kube\config" -ForegroundColor Yellow
        Write-Host "   Or pass: -KubeConfigPath C:\path\to\config" -ForegroundColor Yellow
    }

    if (-not $dockerFound -and $RequireDocker) {
        Write-Host "1. Install Docker Desktop or add docker.exe to PATH, then run:" -ForegroundColor Yellow
        Write-Host "   Get-Command docker" -ForegroundColor Yellow
    }

    Write-Host "Final check command:" -ForegroundColor Yellow
    Write-Host "   .\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action precheck" -ForegroundColor Yellow
    exit 1
}

Write-Host "Prerequisite check passed." -ForegroundColor Green
