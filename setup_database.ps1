# Database Setup Script for Bangladesh Facebook Collector
# Run this script to set up the database

Write-Host "Setting up database for Bangladesh Facebook Post Collection Platform" -ForegroundColor Cyan

# Check if PostgreSQL is installed
$psqlPath = "C:\Program Files\PostgreSQL\16\bin\psql.exe"
if (-not (Test-Path $psqlPath)) {
    Write-Host "PostgreSQL not found at default location. Please ensure PostgreSQL is installed." -ForegroundColor Red
    Write-Host "Download from: https://www.postgresql.org/download/windows/" -ForegroundColor Yellow
    exit 1
}

# Check if database exists
Write-Host "Checking database..." -ForegroundColor Yellow
$dbExists = & $psqlPath -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'viralvine'" 2>$null

if ($dbExists -eq "1") {
    Write-Host "Database 'viralvine' already exists." -ForegroundColor Yellow
    $choice = Read-Host "Drop and recreate database? (y/n)"
    if ($choice -eq 'y' -or $choice -eq 'Y') {
        Write-Host "Dropping existing database..." -ForegroundColor Yellow
        & $psqlPath -U postgres -c "DROP DATABASE IF EXISTS viralvine;"
    } else {
        Write-Host "Keeping existing database." -ForegroundColor Green
        exit 0
    }
}

# Create database
Write-Host "Creating database..." -ForegroundColor Yellow
& $psqlPath -U postgres -c "CREATE DATABASE viralvine;"

if ($LASTEXITCODE -ne 0) {
    Write-Host "Failed to create database. Make sure PostgreSQL service is running." -ForegroundColor Red
    exit 1
}

Write-Host "Database 'viralvine' created successfully." -ForegroundColor Green

# Run migrations
Write-Host "Running database migrations..." -ForegroundColor Yellow

# Get the directory where this script is located
$scriptPath = Split-Path -Parent $MyInvocation.MyCommand.Definition
$migrationPath = Join-Path $scriptPath "secure-stack\api-rust\migrations"

if (Test-Path $migrationPath) {
    $migrationFiles = Get-ChildItem -Path $migrationPath -Filter "*.sql" | Sort-Object Name
    
    foreach ($migration in $migrationFiles) {
        Write-Host "Running migration: $($migration.Name)" -ForegroundColor Cyan
        & $psqlPath -U postgres -d viralvine -f $migration.FullName
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Error running migration: $($migration.Name)" -ForegroundColor Red
        }
    }
} else {
    Write-Host "Migration directory not found: $migrationPath" -ForegroundColor Red
}

Write-Host "`nDatabase setup complete!" -ForegroundColor Green
Write-Host "`nNext steps:" -ForegroundColor Yellow
Write-Host "1. Start the backend: cd secure-stack\api-rust && cargo run" -ForegroundColor Cyan
Write-Host "2. Start the frontend: cd secure-stack\web-next && npm run dev" -ForegroundColor Cyan
Write-Host "3. Access the web interface at http://localhost:3000" -ForegroundColor Cyan