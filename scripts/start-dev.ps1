# ViralVine Phase 9: Start Development Environment (Windows PowerShell)
# Usage: .\scripts\start-dev.ps1 [options]
# Options:
#   -Full       Start all services (default)
#   -Core       Start only core services
#   -Web        Start with web frontend
#   -Monitor    Start with monitoring stack
#   -Workers    Start with background workers
#   -Help       Show this message

param(
    [ValidateSet('Full', 'Core', 'Web', 'Monitor', 'Workers', 'Help')]
    [string]$Mode = 'Full'
)

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectDir = Split-Path -Parent $scriptDir

Set-Location $projectDir

# Colors
$colors = @{
    'Header'  = 'Cyan'
    'Success' = 'Green'
    'Warning' = 'Yellow'
    'Error'   = 'Red'
}

function Write-Header { Write-Host "■ $args" -ForegroundColor $colors['Header'] }
function Write-Success { Write-Host "✓ $args" -ForegroundColor $colors['Success'] }
function Write-Warning { Write-Host "⚠ $args" -ForegroundColor $colors['Warning'] }
function Write-Error_ { Write-Host "✗ $args" -ForegroundColor $colors['Error'] }

function Show-Help {
    @"
ViralVine Phase 9: Start Development Environment

USAGE:
  .\scripts\start-dev.ps1 [options]

OPTIONS:
  -Full       Start all services (default)
  -Core       Start only core services (postgres, redis, backend, api)
  -Web        Start with web frontend
  -Monitor    Start with monitoring stack
  -Workers    Start with background workers
  -Help       Show this message

EXAMPLES:
  .\scripts\start-dev.ps1              # Start all services
  .\scripts\start-dev.ps1 -Core        # Start core only
  .\scripts\start-dev.ps1 -Monitor     # Start with monitoring
"@
    exit 0
}

function Test-Docker {
    $docker = Get-Command docker -ErrorAction SilentlyContinue
    if (-not $docker) {
        Write-Error_ "Docker is not installed"
        Write-Host "Install from: https://www.docker.com/products/docker-desktop"
        exit 1
    }
    $version = docker --version
    Write-Success "Docker found: $version"
}

function Test-EnvFile {
    if (-not (Test-Path ".env")) {
        Write-Warning ".env file not found"
        Write-Header "Creating .env from template..."
        Copy-Item ".env.example" ".env"
        Write-Success ".env created (edit as needed)"
    }
}

# Parse input
if ($Mode -eq 'Help') { Show-Help }

Clear-Host
Write-Host ""
Write-Host "  ╔════════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "  ║   ViralVine Phase 9: Local Development     ║" -ForegroundColor Cyan
Write-Host "  ║   Environment Startup Script (PowerShell)  ║" -ForegroundColor Cyan
Write-Host "  ╚════════════════════════════════════════════╝" -ForegroundColor Cyan
Write-Host ""

Write-Header "Checking prerequisites..."
Test-Docker
Test-EnvFile

Write-Header "Starting services (mode: $Mode)..."

switch ($Mode) {
    'Core' {
        Write-Header "Starting core services only..."
        docker-compose up -d postgres redis backend api
    }
    'Web' {
        Write-Header "Starting core + web services..."
        docker-compose up -d postgres redis backend api web
    }
    'Monitor' {
        Write-Header "Starting with monitoring stack..."
        docker-compose up -d postgres redis elasticsearch jaeger-collector jaeger-agent jaeger-query prometheus grafana loki backend api web
    }
    'Workers' {
        Write-Header "Starting with all workers..."
        docker-compose up -d postgres redis backend api job-worker-webhooks job-worker-emails job-worker-reports
    }
    'Full' {
        Write-Header "Starting all services..."
        docker-compose up -d
    }
}

Write-Success "Services starting..."
Write-Host ""

# Wait for services
Write-Header "Waiting for services to be ready..."
Start-Sleep -Seconds 5

$counter = 0
$maxAttempts = 30
while ($counter -lt $maxAttempts) {
    $status = docker-compose ps
    if ($status | Select-String -Pattern "healthy|running" -Quiet) {
        break
    }
    $counter++
    Write-Host -NoNewline "`rWaiting... ($counter/$maxAttempts)"
    Start-Sleep -Seconds 1
}
Write-Host ""

Write-Success "Services initialization complete!"
Write-Host ""

# Show status
Write-Header "Service Status:"
docker-compose ps

Write-Host ""
Write-Header "Service URLs:"
Write-Host "  Web Frontend          → http://localhost:3000"
Write-Host "  Backend API           → http://localhost:3001"
Write-Host "  Rust API              → http://localhost:8000"
Write-Host "  Grafana               → http://localhost:3010 (admin/ChangeMe123!@#)"
Write-Host "  Jaeger Traces         → http://localhost:16686"
Write-Host "  Prometheus            → http://localhost:9090"
Write-Host "  pgAdmin               → http://localhost:5050 (admin@viralvine.local/AdminPass123!@#)"
Write-Host "  Redis Commander       → http://localhost:8081"
Write-Host ""

Write-Header "Quick Commands:"
Write-Host "  View logs             → docker-compose logs -f"
Write-Host "  Stop services         → docker-compose down"
Write-Host "  Stop & reset          → docker-compose down -v"
Write-Host "  View database         → docker-compose exec postgres psql -U viralvine -d viralvine_dev"
Write-Host "  Redis CLI             → docker-compose exec redis redis-cli -a RedisPass123!@#"
Write-Host ""

Write-Success "Development environment ready! 🚀"
Write-Host ""
