function Resolve-ScriptRelativePath {
    Param(
        [Parameter(Mandatory = $true)]
        [string]$ScriptRoot,
        [Parameter(Mandatory = $true)]
        [string]$Path
    )

    if ([System.IO.Path]::IsPathRooted($Path)) {
        return $Path
    }

    return Join-Path $ScriptRoot $Path
}

function Start-OperationTranscript {
    Param(
        [Parameter(Mandatory = $true)]
        [bool]$Enabled,
        [Parameter(Mandatory = $true)]
        [string]$ScriptRoot,
        [Parameter(Mandatory = $true)]
        [string]$LogDirectory,
        [Parameter(Mandatory = $true)]
        [string]$LogFilePrefix
    )

    if (-not $Enabled) {
        return @{
            Started = $false
            Path = $null
        }
    }

    $resolvedLogDirectory = Resolve-ScriptRelativePath -ScriptRoot $ScriptRoot -Path $LogDirectory

    if (-not (Test-Path $resolvedLogDirectory)) {
        New-Item -Path $resolvedLogDirectory -ItemType Directory | Out-Null
    }

    $timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
    $logPath = Join-Path $resolvedLogDirectory ("{0}-{1}.log" -f $LogFilePrefix, $timestamp)
    Start-Transcript -Path $logPath -Force | Out-Null

    return @{
        Started = $true
        Path = $logPath
    }
}

function Stop-OperationTranscript {
    Param(
        [Parameter(Mandatory = $true)]
        [bool]$Started
    )

    if ($Started) {
        Stop-Transcript | Out-Null
    }
}

function Assert-KubectlAvailable {
    if (-not (Get-Command kubectl -ErrorAction SilentlyContinue)) {
        throw "kubectl is required but was not found in PATH."
    }
}

function Assert-DockerAvailable {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw "docker is required but was not found in PATH."
    }
}

function Invoke-NativeCommand {
    Param(
        [Parameter(Mandatory = $true)]
        [string]$CommandName,
        [string[]]$Arguments = @(),
        [string]$FailureMessage
    )

    $hadPreference = $null -ne (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue)
    if ($hadPreference) {
        $previousPreference = $PSNativeCommandUseErrorActionPreference
        $PSNativeCommandUseErrorActionPreference = $false
    }

    $previousErrorActionPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"

    try {
        & $CommandName @Arguments
        $exitCode = if ($null -eq $LASTEXITCODE) { 0 } else { [int]$LASTEXITCODE }
        if ($exitCode -ne 0) {
            $renderedCommand = if ($Arguments.Count -gt 0) {
                "$CommandName $($Arguments -join ' ')"
            }
            else {
                $CommandName
            }

            if ($FailureMessage) {
                throw "$FailureMessage (exit code $exitCode): $renderedCommand"
            }

            throw "Command failed with exit code ${exitCode}: $renderedCommand"
        }
    }
    finally {
        $ErrorActionPreference = $previousErrorActionPreference
        if ($hadPreference) {
            $PSNativeCommandUseErrorActionPreference = $previousPreference
        }
    }
}

function Test-CommandAvailable {
    Param(
        [Parameter(Mandatory = $true)]
        [string]$CommandName
    )

    return [bool](Get-Command $CommandName -ErrorAction SilentlyContinue)
}

function Get-CurrentKubeContext {
    $currentContext = kubectl config current-context
    if (-not $currentContext) {
        throw "No active kubectl context found."
    }

    return $currentContext
}

function Test-KubeNamespaceExists {
    Param(
        [Parameter(Mandatory = $true)]
        [string]$Namespace
    )

    $result = kubectl get namespace $Namespace --no-headers 2>$null
    return [bool]$result
}

function Initialize-KubeConfig {
    Param(
        [string]$KubeConfigPath
    )

    if ([string]::IsNullOrWhiteSpace($KubeConfigPath)) {
        return
    }

    if (-not (Test-Path $KubeConfigPath)) {
        throw "Kubeconfig file not found: $KubeConfigPath"
    }

    $resolvedPath = (Resolve-Path $KubeConfigPath).Path
    $env:KUBECONFIG = $resolvedPath
    Write-Host "Using kubeconfig: $resolvedPath" -ForegroundColor Yellow
}
