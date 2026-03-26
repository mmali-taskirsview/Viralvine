Param(
    [switch]$RebootAfter
)

$ErrorActionPreference = "Stop"

function Assert-Administrator {
    $currentIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($currentIdentity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw "This script must be run from an elevated (Administrator) PowerShell session."
    }
}

Assert-Administrator

Write-Host "Enabling Windows features required by Docker Desktop + kind (WSL2 backend)..." -ForegroundColor Cyan

$commands = @(
    "dism /online /enable-feature /featurename:VirtualMachinePlatform /all /norestart",
    "dism /online /enable-feature /featurename:Microsoft-Windows-Subsystem-Linux /all /norestart",
    "bcdedit /set hypervisorlaunchtype auto"
)

foreach ($cmd in $commands) {
    Write-Host "> $cmd" -ForegroundColor Yellow
    cmd.exe /c $cmd
    if ($LASTEXITCODE -ne 0) {
        throw ("Command failed with exit code {0}: {1}" -f $LASTEXITCODE, $cmd)
    }
}

Write-Host "Commands completed successfully." -ForegroundColor Green
Write-Host "A reboot is required for changes to take effect." -ForegroundColor Yellow

if ($RebootAfter) {
    Write-Host "Rebooting now..." -ForegroundColor Yellow
    shutdown.exe /r /t 10 /c "Reboot required for Docker/WSL2 prerequisites"
} else {
    Write-Host "Next: reboot Windows, then start Docker Desktop, then rerun ML Kubernetes flow." -ForegroundColor Cyan
}
