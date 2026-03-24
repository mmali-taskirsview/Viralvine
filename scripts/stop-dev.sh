#!/bin/bash

# ViralVine Phase 9: Stop Development Environment
# Usage: ./scripts/stop-dev.sh [options]
# Options:
#   --reset      Remove all volumes (destructive - deletes data!)
#   --help       Show this message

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

show_help() {
    grep '^#' "$0" | head -8
    exit 0
}

case "${1:-}" in
    --reset)
        print_warning "DESTROYING all data and volumes!"
        read -p "Are you sure? Type 'yes' to confirm: " confirm
        if [ "$confirm" = "yes" ]; then
            print_header "Stopping and removing all services and volumes..."
            docker-compose down -v
            print_success "All services and volumes removed"
        else
            print_error "Cancelled"
            exit 1
        fi
        ;;
    --help) show_help ;;
    *)
        print_header "Stopping services..."
        docker-compose down
        print_success "Services stopped"
        ;;
esac

echo ""
print_header "Status:"
docker-compose ps

echo ""
print_success "Done!"
