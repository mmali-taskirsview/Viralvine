#!/bin/bash

# ViralVine Phase 9: Start Development Environment
# Usage: ./scripts/start-dev.sh [options]
# Options:
#   --full       Start all services (default)
#   --core       Start only core services (postgres, redis, backend, api)
#   --web        Start with web frontend
#   --monitor    Start with monitoring stack
#   --workers    Start background job workers
#   --help       Show this message

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$PROJECT_DIR"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Functions
print_header() {
    echo -e "${BLUE}■ $1${NC}"
}

print_success() {
    echo -e "${GREEN}✓ $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠ $1${NC}"
}

print_error() {
    echo -e "${RED}✗ $1${NC}"
}

show_help() {
    grep '^#' "$0" | head -10
    exit 0
}

check_docker() {
    if ! command -v docker &> /dev/null; then
        print_error "Docker is not installed"
        echo "Install from: https://www.docker.com/products/docker-desktop"
        exit 1
    fi
    print_success "Docker found: $(docker --version)"
}

check_env_file() {
    if [ ! -f ".env" ]; then
        print_warning ".env file not found"
        print_header "Creating .env from template..."
        cp .env.example .env
        print_success ".env created (edit as needed)"
    fi
}

# Parse arguments
MODE="full"
case "${1:-}" in
    --core) MODE="core" ;;
    --web) MODE="web" ;;
    --monitor) MODE="monitor" ;;
    --workers) MODE="workers" ;;
    --help) show_help ;;
    "") MODE="full" ;;
    *)
        print_error "Unknown option: $1"
        show_help
        ;;
esac

# Main execution
clear
echo ""
echo "  ╔════════════════════════════════════════════╗"
echo "  ║   ViralVine Phase 9: Local Development     ║"
echo "  ║   Environment Startup Script               ║"
echo "  ╚════════════════════════════════════════════╝"
echo ""

print_header "Checking prerequisites..."
check_docker
check_env_file

print_header "Starting services (mode: $MODE)..."

case "$MODE" in
    core)
        print_header "Starting core services only..."
        docker-compose up -d postgres redis
        docker-compose up -d backend api
        ;;
    web)
        print_header "Starting core + web services..."
        docker-compose up -d postgres redis
        docker-compose up -d backend api
        docker-compose up -d web
        ;;
    monitor)
        print_header "Starting with monitoring stack..."
        docker-compose up -d postgres redis
        docker-compose up -d elasticsearch jaeger-collector jaeger-agent jaeger-query
        docker-compose up -d prometheus grafana loki
        docker-compose up -d backend api web
        ;;
    workers)
        print_header "Starting with all workers..."
        docker-compose up -d postgres redis
        docker-compose up -d backend api
        docker-compose up -d job-worker-webhooks job-worker-emails job-worker-reports
        ;;
    full)
        print_header "Starting all services..."
        docker-compose up -d
        ;;
esac

print_success "Services starting..."
echo ""

# Wait for services to be healthy
print_header "Waiting for services to be ready..."
sleep 5

# Check service health
COUNTER=0
MAX_ATTEMPTS=30
while [ $COUNTER -lt $MAX_ATTEMPTS ]; do
    if docker-compose ps | grep -q "healthy\|running"; then
        break
    fi
    COUNTER=$((COUNTER + 1))
    echo -ne "\rWaiting... ($COUNTER/$MAX_ATTEMPTS)"
    sleep 1
done
echo ""

print_success "Services initialization complete!"
echo ""

# Show service status
print_header "Service Status:"
docker-compose ps

echo ""
print_header "Service URLs:"
echo "  ${GREEN}Web Frontend${NC}          → http://localhost:3000"
echo "  ${GREEN}Backend API${NC}           → http://localhost:3001"
echo "  ${GREEN}Rust API${NC}              → http://localhost:8000"
echo "  ${GREEN}Grafana${NC}               → http://localhost:3010 (admin/ChangeMe123!@#)"
echo "  ${GREEN}Jaeger Traces${NC}         → http://localhost:16686"
echo "  ${GREEN}Prometheus${NC}            → http://localhost:9090"
echo "  ${GREEN}pgAdmin${NC}               → http://localhost:5050 (admin@viralvine.local/AdminPass123!@#)"
echo "  ${GREEN}Redis Commander${NC}       → http://localhost:8081"
echo ""

print_header "Quick Commands:"
echo "  ${YELLOW}View logs${NC}              → docker-compose logs -f"
echo "  ${YELLOW}Stop services${NC}          → docker-compose down"
echo "  ${YELLOW}Stop & reset${NC}           → docker-compose down -v"
echo "  ${YELLOW}View database${NC}          → docker-compose exec postgres psql -U viralvine -d viralvine_dev"
echo "  ${YELLOW}Redis CLI${NC}              → docker-compose exec redis redis-cli -a RedisPass123!@#"
echo ""

print_success "Development environment ready! 🚀"
echo ""
