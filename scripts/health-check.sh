#!/bin/bash

# ViralVine Phase 9: Health Check
# Verifies all services are responding correctly
# Usage: ./scripts/health-check.sh

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$PROJECT_DIR"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

print_header() { echo -e "${BLUE}■ $1${NC}"; }
print_success() { echo -e "${GREEN}✓ $1${NC}"; }
print_warning() { echo -e "${YELLOW}⚠ $1${NC}"; }
print_error() { echo -e "${RED}✗ $1${NC}"; }

# Test function
test_service() {
    local name=$1
    local url=$2
    local expected_code=${3:-200}
    
    if curl -s -o /dev/null -w "%{http_code}" "$url" | grep -q "$expected_code"; then
        print_success "$name is responding"
        return 0
    else
        print_error "$name is not responding (expected HTTP $expected_code)"
        return 1
    fi
}

# Test docker
test_docker() {
    if docker-compose ps | grep -q "postgres\|redis"; then
        print_success "Docker services running"
        return 0
    else
        print_error "Docker services not running"
        return 1
    fi
}

clear
echo ""
echo "  ╔═════════════════════════════════════════╗"
echo "  ║   ViralVine Phase 9: Health Check       ║"
echo "  ╚═════════════════════════════════════════╝"
echo ""

print_header "Docker & Services:"
test_docker

print_header "Database:"
if docker-compose exec -T postgres pg_isready -U viralvine >/dev/null 2>&1; then
    print_success "PostgreSQL is healthy"
else
    print_error "PostgreSQL is not responding"
fi

print_header "Cache:"
if docker-compose exec -T redis redis-cli -a RedisPass123!@# ping >/dev/null 2>&1; then
    print_success "Redis is healthy"
else
    print_error "Redis is not responding"
fi

print_header "API Endpoints:"
test_service "Backend (Node.js)" "http://localhost:3001/health" || true
test_service "Rust API" "http://localhost:8000/health" || true
test_service "Web Frontend" "http://localhost:3000" "200|301|302" || true

print_header "Monitoring:"
test_service "Prometheus" "http://localhost:9090/-/healthy" || true
test_service "Grafana" "http://localhost:3010/api/health" || true

print_header "Admin Tools:"
test_service "pgAdmin" "http://localhost:5050" || true
test_service "Redis Commander" "http://localhost:8081" || true
test_service "Jaeger UI" "http://localhost:16686" || true

echo ""
print_header "Service Status:"
docker-compose ps

echo ""
echo -e "${GREEN}✓ Health check complete${NC}"
echo ""
