# PostgreSQL Password Reset Script - Run as Administrator
Write-Host "PostgreSQL Password Reset Script" -ForegroundColor Cyan
Write-Host "================================" -ForegroundColor Cyan

# Define paths
$pgDataPath = "C:\Program Files\PostgreSQL\16\data"
$pgBinPath = "C:\Program Files\PostgreSQL\16\bin"
$pgHbaPath = "$pgDataPath\pg_hba.conf"
$pgHbaBackup = "$pgDataPath\pg_hba.conf.backup"

# Check if running as administrator
$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole] "Administrator")
if (-not $isAdmin) {
    Write-Host "ERROR: This script must be run as Administrator!" -ForegroundColor Red
    Write-Host "Please right-click PowerShell and select 'Run as Administrator'" -ForegroundColor Yellow
    exit 1
}

Write-Host "Running as Administrator - OK" -ForegroundColor Green

# Step 1: Stop PostgreSQL service
Write-Host "`nStopping PostgreSQL service..." -ForegroundColor Yellow
try {
    $service = Get-Service -Name "postgresql-x64-16" -ErrorAction SilentlyContinue
    if ($service) {
        Stop-Service -Name "postgresql-x64-16" -Force
        Start-Sleep -Seconds 3
        Write-Host "PostgreSQL service stopped" -ForegroundColor Green
    } else {
        Write-Host "Warning: PostgreSQL service not found, trying pg_ctl..." -ForegroundColor Yellow
    }
} catch {
    Write-Host "Error stopping service: $_" -ForegroundColor Red
}

# Step 2: Backup pg_hba.conf
Write-Host "`nBacking up pg_hba.conf..." -ForegroundColor Yellow
if (Test-Path $pgHbaPath) {
    Copy-Item -Path $pgHbaPath -Destination $pgHbaBackup -Force
    Write-Host "Backup created: $pgHbaBackup" -ForegroundColor Green
} else {
    Write-Host "ERROR: pg_hba.conf not found at $pgHbaPath" -ForegroundColor Red
    exit 1
}

# Step 3: Modify pg_hba.conf to use trust authentication
Write-Host "`nModifying pg_hba.conf to use trust authentication..." -ForegroundColor Yellow
$pgHbaContent = Get-Content $pgHbaPath
$pgHbaContent = $pgHbaContent -replace 'host\s+all\s+all\s+127.0.0.1/32\s+.*', 'host    all             all             127.0.0.1/32            trust'
$pgHbaContent = $pgHbaContent -replace 'host\s+all\s+all\s+::1/128\s+.*', 'host    all             all             ::1/128                 trust'
Set-Content -Path $pgHbaPath -Value $pgHbaContent -Force
Write-Host "pg_hba.conf modified to use trust authentication" -ForegroundColor Green

# Step 4: Start PostgreSQL service
Write-Host "`nStarting PostgreSQL service..." -ForegroundColor Yellow
try {
    Start-Service -Name "postgresql-x64-16"
    Start-Sleep -Seconds 5
    Write-Host "PostgreSQL service started" -ForegroundColor Green
} catch {
    Write-Host "Error starting service: $_" -ForegroundColor Red
    Write-Host "You may need to start PostgreSQL manually" -ForegroundColor Yellow
}

# Step 5: Reset postgres password
Write-Host "`nResetting postgres user password..." -ForegroundColor Yellow
$newPassword = "postgres"
$psqlCmd = @"
ALTER USER postgres WITH PASSWORD '$newPassword';
"@

try {
    $psqlCmd | & "$pgBinPath\psql.exe" -U postgres
    Write-Host "Password reset successfully!" -ForegroundColor Green
    Write-Host "New password: $newPassword" -ForegroundColor Cyan
} catch {
    Write-Host "Error resetting password: $_" -ForegroundColor Red
}

# Step 6: Restore pg_hba.conf
Write-Host "`nRestoring pg_hba.conf to original settings..." -ForegroundColor Yellow
Copy-Item -Path $pgHbaBackup -Destination $pgHbaPath -Force
Write-Host "pg_hba.conf restored" -ForegroundColor Green

# Step 7: Reload PostgreSQL configuration
Write-Host "`nReloading PostgreSQL configuration..." -ForegroundColor Yellow
try {
    & "$pgBinPath\pg_ctl.exe" -D $pgDataPath reload
    Write-Host "Configuration reloaded" -ForegroundColor Green
} catch {
    Write-Host "Note: You may need to restart PostgreSQL service for changes to take effect" -ForegroundColor Yellow
}

Write-Host "`n=====================================" -ForegroundColor Cyan
Write-Host "PostgreSQL password reset complete!" -ForegroundColor Green
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "You can now connect with:" -ForegroundColor Yellow
Write-Host "  psql -U postgres -h localhost" -ForegroundColor White
Write-Host "  Password: postgres" -ForegroundColor White
