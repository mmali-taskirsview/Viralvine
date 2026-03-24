# Bangladesh Facebook Post Collection Platform - Windows Setup Script
# Run this script in PowerShell as Administrator

Write-Host "=========================================" -ForegroundColor Cyan
Write-Host "Bangladesh Facebook Post Collection Platform" -ForegroundColor Cyan
Write-Host "Windows Setup Script" -ForegroundColor Cyan
Write-Host "=========================================" -ForegroundColor Cyan

# Check if running as administrator
$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole] "Administrator")
if (-not $isAdmin) {
    Write-Host "Please run this script as Administrator!" -ForegroundColor Red
    Write-Host "Right-click PowerShell and select 'Run as Administrator'" -ForegroundColor Yellow
    exit 1
}

# Function to check if a command exists
function Test-CommandExists {
    param($command)
    $oldPreference = $ErrorActionPreference
    $ErrorActionPreference = 'stop'
    try {
        if(Get-Command $command) { return $true }
    } Catch { return $false }
    Finally { $ErrorActionPreference = $oldPreference }
}

# Check prerequisites
Write-Host "`nChecking prerequisites..." -ForegroundColor Yellow

# Check for PostgreSQL
$postgresInstalled = Test-Path "C:\Program Files\PostgreSQL"
if (-not $postgresInstalled) {
    Write-Host "PostgreSQL not found. Please install PostgreSQL 16+" -ForegroundColor Red
    Write-Host "Download from: https://www.postgresql.org/download/windows/" -ForegroundColor Yellow
    Write-Host "During installation, remember the password you set for 'postgres' user" -ForegroundColor Yellow
    exit 1
}

# Check for Rust
$rustInstalled = Test-CommandExists "cargo"
if (-not $rustInstalled) {
    Write-Host "Rust not found. Installing Rust..." -ForegroundColor Yellow
    Invoke-WebRequest -Uri "https://sh.rustup.rs" -OutFile "$env:TEMP\rustup-init.exe"
    Start-Process "$env:TEMP\rustup-init.exe" -ArgumentList "-y" -Wait
    Remove-Item "$env:TEMP\rustup-init.exe"
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
}

# Check for Node.js
$nodeInstalled = Test-CommandExists "node"
if (-not $nodeInstalled) {
    Write-Host "Node.js not found. Please install Node.js 18+" -ForegroundColor Red
    Write-Host "Download from: https://nodejs.org/" -ForegroundColor Yellow
    exit 1
}

# Check for npm
$npmInstalled = Test-CommandExists "npm"
if (-not $npmInstalled) {
    Write-Host "npm not found. Please install Node.js (includes npm)" -ForegroundColor Red
    exit 1
}

Write-Host "All prerequisites found!" -ForegroundColor Green

# Setup PostgreSQL database
Write-Host "`nSetting up PostgreSQL database..." -ForegroundColor Yellow

# Try to connect to PostgreSQL
try {
    # Check if PostgreSQL service is running
    $pgService = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue
    if (-not $pgService) {
        Write-Host "PostgreSQL service not found. Please start PostgreSQL service." -ForegroundColor Red
        Write-Host "You can start it from Services (services.msc) or PostgreSQL installation folder" -ForegroundColor Yellow
        exit 1
    }
    
    # Check if service is running
    if ($pgService.Status -ne "Running") {
        Write-Host "Starting PostgreSQL service..." -ForegroundColor Yellow
        Start-Service -Name $pgService.Name
        Start-Sleep -Seconds 5
    }
    
    Write-Host "PostgreSQL service is running" -ForegroundColor Green
    
} catch {
    Write-Host "Error accessing PostgreSQL: $_" -ForegroundColor Red
    Write-Host "Please ensure PostgreSQL is installed and running" -ForegroundColor Yellow
    exit 1
}

# Create database (if it doesn't exist)
Write-Host "Creating database 'viralvine'..." -ForegroundColor Yellow
try {
    # Try to create database using psql
    & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "CREATE DATABASE viralvine;" 2>$null
    Write-Host "Database created successfully" -ForegroundColor Green
} catch {
    Write-Host "Database may already exist or there's a connection issue" -ForegroundColor Yellow
    Write-Host "You can manually create it with: psql -U postgres -c 'CREATE DATABASE viralvine;'" -ForegroundColor Cyan
}

# Run database migrations
Write-Host "`nRunning database migrations..." -ForegroundColor Yellow
$migrationFiles = Get-ChildItem "secure-stack/api-rust/migrations/*.sql"
foreach ($file in $migrationFiles) {
    Write-Host "Applying migration: $($file.Name)" -ForegroundColor Cyan
    try {
        & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -d viralvine -f $file.FullName
        Write-Host "  ✓ Applied" -ForegroundColor Green
    } catch {
        Write-Host "  ✗ Failed to apply: $_" -ForegroundColor Red
    }
}

# Install dependencies
Write-Host "`nInstalling dependencies..." -ForegroundColor Yellow

# Backend dependencies (Rust)
Write-Host "Installing Rust backend dependencies..." -ForegroundColor Cyan
Set-Location "secure-stack/api-rust"
cargo build
Set-Location "../.."

# Frontend dependencies
Write-Host "Installing web frontend dependencies..." -ForegroundColor Cyan
Set-Location "secure-stack/web-next"
npm install
Set-Location "../.."

# Mobile dependencies (optional)
Write-Host "Installing mobile app dependencies (optional)..." -ForegroundColor Cyan
Set-Location "secure-stack/mobile-expo"
npm install
Set-Location "../.."

Write-Host "`nAll dependencies installed!" -ForegroundColor Green

# Create startup scripts
Write-Host "`nCreating startup scripts..." -ForegroundColor Yellow

# Script to start backend
$backendScript = @'
@echo off
echo Starting Bangladesh Facebook Post Collection Platform - Backend API
echo =========================================
cd /d "%~dp0secure-stack\api-rust"
cargo run
pause
'@
$backendScript | Out-File -FilePath "start_backend.bat" -Encoding ASCII

# Script to start frontend
$frontendScript = @'
@echo off
echo Starting Bangladesh Facebook Post Collection Platform - Web Frontend
echo =========================================
cd /d "%~dp0secure-stack\web-next"
npm run dev
pause
'@
$frontendScript | Out-File -FilePath "start_frontend.bat" -Encoding ASCII

# Script to start mobile (optional)
$mobileScript = @'
@echo off
echo Starting Bangladesh Facebook Post Collection Platform - Mobile App
echo =========================================
cd /d "%~dp0secure-stack\mobile-expo"
npm start
pause
'@
$mobileScript | Out-File -FilePath "start_mobile.bat" -Encoding ASCII

Write-Host "Created startup scripts:" -ForegroundColor Green
Write-Host "  - start_backend.bat   (Backend API)" -ForegroundColor Cyan
Write-Host "  - start_frontend.bat  (Web interface)" -ForegroundColor Cyan
Write-Host "  - start_mobile.bat    (Mobile app - optional)" -ForegroundColor Cyan

# Create admin setup instructions
Write-Host "`nNext Steps:" -ForegroundColor Yellow
Write-Host "1. Configure Facebook API Access:" -ForegroundColor Cyan
Write-Host "   - Go to developers.facebook.com" -ForegroundColor White
Write-Host "   - Create app and get access token" -ForegroundColor White
Write-Host "   - Edit secure-stack/api-rust/.env file" -ForegroundColor White
Write-Host "   - Set FACEBOOK_ACCESS_TOKEN=your_token_here" -ForegroundColor White

Write-Host "`n2. Start the platform:" -ForegroundColor Cyan
Write-Host "   - Run start_backend.bat (in one terminal)" -ForegroundColor White
Write-Host "   - Run start_frontend.bat (in another terminal)" -ForegroundColor White
Write-Host "   - Access web interface at http://localhost:3000" -ForegroundColor White

Write-Host "`n3. Create admin account:" -ForegroundColor Cyan
Write-Host "   cd secure-stack/api-rust" -ForegroundColor White
Write-Host "   cargo run --bin bootstrap_admin -- --username admin --email admin@example.com --password 'YourStrongPassword'" -ForegroundColor White

Write-Host "`n4. Add Facebook sources:" -ForegroundColor Cyan
Write-Host "   - Login at http://localhost:3000/admin/login" -ForegroundColor White
Write-Host "   - Add Facebook pages as sources" -ForegroundColor White
Write-Host "   - Configure division/district for each source" -ForegroundColor White

Write-Host "`n5. Test ingestion:" -ForegroundColor Cyan
Write-Host "   cd secure-stack/api-rust" -ForegroundColor White
Write-Host "   cargo run --bin ingest_facebook -- --dry-run" -ForegroundColor White

Write-Host "`n=========================================" -ForegroundColor Green
Write-Host "Setup complete! Check SETUP_GUIDE.md for detailed instructions." -ForegroundColor Green
Write-Host "=========================================" -ForegroundColor Green