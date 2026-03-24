Param(
    [ValidateSet("kind", "minikube", "auto")]
    [string]$Engine = "auto",
    [string]$ClusterName = "viralvine",
    [switch]$DryRun,
    [switch]$InstallIfMissing,
    [ValidateSet("auto", "winget", "choco", "scoop")]
    [string]$Installer = "auto"
)

$ErrorActionPreference = "Stop"

function Has-Cmd {
    Param([string]$Name)
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Is-ElevatedShell {
    try {
        $currentIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
        $principal = [Security.Principal.WindowsPrincipal]::new($currentIdentity)
        return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    }
    catch {
        return $false
    }
}

function Get-ToolExecutablePath {
    Param([string]$Name)

    $cmd = Get-Command $Name -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $cmd) {
        return $null
    }

    if ($cmd.CommandType -ne [System.Management.Automation.CommandTypes]::Application) {
        return $null
    }

    if (-not $cmd.Path) {
        return $null
    }

    if (-not (Test-Path $cmd.Path)) {
        return $null
    }

    return $cmd.Path
}

function Is-ToolUsable {
    Param([string]$Name)

    $toolPath = Get-ToolExecutablePath -Name $Name
    if (-not $toolPath) {
        return $false
    }

    try {
        & $toolPath version *> $null
        return $true
    }
    catch {
        return $false
    }
}

function Write-InstallHint {
    Param(
        [string]$Tool,
        [string]$WingetId,
        [string]$ChocoName,
        [string]$ScoopName
    )

    Write-Host "Install $Tool with one of:" -ForegroundColor Yellow
    if (Has-Cmd -Name "winget") { Write-Host "- winget install --id $WingetId --source winget --exact --silent --disable-interactivity --accept-source-agreements --accept-package-agreements" -ForegroundColor Yellow }
    if ($ChocoName -and (Has-Cmd -Name "choco")) { Write-Host "- choco install $ChocoName -y --no-progress --limit-output" -ForegroundColor Yellow }
    if ($ScoopName -and (Has-Cmd -Name "scoop")) { Write-Host "- scoop install $ScoopName" -ForegroundColor Yellow }
}

function Resolve-InstallCommands {
    Param(
        [string]$WingetId,
        [string]$ChocoName,
        [string]$ScoopName,
        [string]$InstallerPreference
    )

    $commands = @()

    if (($InstallerPreference -eq "auto" -or $InstallerPreference -eq "winget") -and (Has-Cmd -Name "winget") -and $WingetId) {
        $commands += [PSCustomObject]@{
            Name = "winget"
            Command = "winget"
            Args = @("install", "--id", $WingetId, "--source", "winget", "--exact", "--silent", "--disable-interactivity", "--accept-source-agreements", "--accept-package-agreements")
        }
    }

    if (($InstallerPreference -eq "auto" -or $InstallerPreference -eq "choco") -and (Has-Cmd -Name "choco") -and $ChocoName) {
        if (Is-ElevatedShell) {
            $commands += [PSCustomObject]@{
                Name = "choco"
                Command = "choco"
                Args = @("install", $ChocoName, "-y", "--no-progress", "--limit-output")
            }
        }
        else {
            Write-Host "Skipping choco installer for $ChocoName because current shell is not elevated." -ForegroundColor Yellow
        }
    }

    if (($InstallerPreference -eq "auto" -or $InstallerPreference -eq "scoop") -and (Has-Cmd -Name "scoop") -and $ScoopName) {
        $commands += [PSCustomObject]@{
            Name = "scoop"
            Command = "scoop"
            Args = @("install", $ScoopName)
        }
    }

    return @($commands)
}

function Try-InstallTool {
    Param(
        [string]$Tool,
        [string]$WingetId,
        [string]$ChocoName,
        [string]$ScoopName
    )

    $installCommands = Resolve-InstallCommands -WingetId $WingetId -ChocoName $ChocoName -ScoopName $ScoopName -InstallerPreference $Installer
    if (-not $installCommands -or $installCommands.Count -eq 0) {
        Write-Host "No supported package manager found for automatic install of $Tool." -ForegroundColor Red
        return $false
    }

    if ($DryRun) {
        foreach ($candidate in $installCommands) {
            $printable = "$($candidate.Command) $($candidate.Args -join ' ')"
            Write-Host "[dry-run][install] $printable" -ForegroundColor Yellow
        }
        return $false
    }

    foreach ($candidate in $installCommands) {
        Write-Host "Attempting to install $Tool via $($candidate.Name)..." -ForegroundColor Cyan
        & $candidate.Command @($candidate.Args) | Out-Host
        $installExitCode = $LASTEXITCODE
        if ($installExitCode -ne 0) {
            Write-Host "Install command failed for $Tool via $($candidate.Name) with exit code $installExitCode." -ForegroundColor Red
            continue
        }

        if ([bool](Is-ToolUsable -Name $Tool)) {
            return $true
        }
    }

    return $false
}

$hasKind = Is-ToolUsable -Name "kind"
$hasMinikube = Is-ToolUsable -Name "minikube"

if ($Engine -eq "auto") {
    if ($hasKind) {
        $Engine = "kind"
    }
    elseif ($hasMinikube) {
        $Engine = "minikube"
    }
}

if ($Engine -eq "kind" -and -not $hasKind) {
    Write-InstallHint -Tool "kind" -WingetId "Kubernetes.kind" -ChocoName "kubernetes-kind" -ScoopName "kind"
    if ($InstallIfMissing) {
        $hasKind = Try-InstallTool -Tool "kind" -WingetId "Kubernetes.kind" -ChocoName "kubernetes-kind" -ScoopName "kind"
    }
    if ($hasKind) {
        $Engine = "kind"
    }
    else {
        if ($DryRun) { return }
        throw "kind is not installed or not in PATH."
    }
}

if ($Engine -eq "minikube" -and -not $hasMinikube) {
    Write-InstallHint -Tool "minikube" -WingetId "Kubernetes.minikube" -ChocoName "minikube" -ScoopName "minikube"
    if ($InstallIfMissing) {
        $hasMinikube = Try-InstallTool -Tool "minikube" -WingetId "Kubernetes.minikube" -ChocoName "minikube" -ScoopName "minikube"
    }
    if ($hasMinikube) {
        $Engine = "minikube"
    }
    else {
        if ($DryRun) { return }
        throw "minikube is not installed or not in PATH."
    }
}

if ($Engine -eq "auto") {
    Write-Host "No local cluster engine found." -ForegroundColor Red
    Write-InstallHint -Tool "kind" -WingetId "Kubernetes.kind" -ChocoName "kubernetes-kind" -ScoopName "kind"
    Write-InstallHint -Tool "minikube" -WingetId "Kubernetes.minikube" -ChocoName "minikube" -ScoopName "minikube"

    if ($InstallIfMissing) {
        $hasKind = Try-InstallTool -Tool "kind" -WingetId "Kubernetes.kind" -ChocoName "kubernetes-kind" -ScoopName "kind"
        if (-not $hasKind) {
            $hasMinikube = Try-InstallTool -Tool "minikube" -WingetId "Kubernetes.minikube" -ChocoName "minikube" -ScoopName "minikube"
        }

        if ($hasKind) {
            $Engine = "kind"
        }
        elseif ($hasMinikube) {
            $Engine = "minikube"
        }
    }

    if ($Engine -ne "auto") {
        Write-Host "Detected usable local engine after install attempt: $Engine" -ForegroundColor Green
    }
    else {
        if ($DryRun) { return }
        throw "No local cluster engine found. Install kind or minikube first."
    }
}

if ($Engine -eq "kind") {
    $kindPath = Get-ToolExecutablePath -Name "kind"
    if (-not $kindPath) {
        throw "kind executable was not found after selection."
    }

    Write-Host "Selected engine: kind" -ForegroundColor Cyan
    $cmd = "kind create cluster --name $ClusterName"
    if ($DryRun) {
        Write-Host "[dry-run] $cmd" -ForegroundColor Yellow
        return
    }

    & $kindPath create cluster --name $ClusterName
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
}

if ($Engine -eq "minikube") {
    $minikubePath = Get-ToolExecutablePath -Name "minikube"
    if (-not $minikubePath) {
        throw "minikube executable was not found after selection."
    }

    Write-Host "Selected engine: minikube" -ForegroundColor Cyan
    $cmd = "minikube start"
    if ($DryRun) {
        Write-Host "[dry-run] $cmd" -ForegroundColor Yellow
        return
    }

    & $minikubePath start
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
}

Write-Host "Local cluster bootstrap complete." -ForegroundColor Green
Write-Host "Next commands:" -ForegroundColor Yellow
Write-Host ".\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action set-context -AutoSelectSingleContext" -ForegroundColor Yellow
Write-Host ".\\secure-stack\\infra\\kubernetes\\manage-ml-pipeline.ps1 -Action status" -ForegroundColor Yellow
