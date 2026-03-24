#!/bin/bash

# ViralVine Kubernetes Deployment Script
# Usage: ./deploy.sh [environment] [action]
# Example: ./deploy.sh production apply
#          ./deploy.sh staging delete

set -e

# Configuration
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENVIRONMENT=${1:-production}
ACTION=${2:-apply}
NAMESPACE="viralvine"
CONTEXT=$(kubectl config current-context)

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Functions
log_info() {
  echo -e "${BLUE}ℹ${NC} $1"
}

log_success() {
  echo -e "${GREEN}✓${NC} $1"
}

log_warning() {
  echo -e "${YELLOW}⚠${NC} $1"
}

log_error() {
  echo -e "${RED}✗${NC} $1"
}

# Header
clear
echo "╔════════════════════════════════════════════════════════════╗"
echo "║   ViralVine Kubernetes Deployment Script                  ║"
echo "║                                                            ║"
echo "║   Environment: $ENVIRONMENT"
echo "║   Action:      $ACTION"
echo "║   Context:     $CONTEXT"
echo "║   Namespace:   $NAMESPACE"
echo "╚════════════════════════════════════════════════════════════╝"
echo ""

# Pre-flight checks
log_info "Running pre-flight checks..."

# Check kubectl
if ! command -v kubectl &> /dev/null; then
  log_error "kubectl not found. Please install kubectl."
  exit 1
fi
log_success "kubectl found: $(kubectl version --client -o json | jq -r '.clientVersion.gitVersion')"

# Check context
if [ -z "$CONTEXT" ]; then
  log_error "No kubectl context selected. Please configure kubectl."
  exit 1
fi
log_success "kubectl context: $CONTEXT"

# Confirm action
read -p "Are you sure you want to $ACTION resources in $ENVIRONMENT? (yes/no) " -n 3 -r
if [[ ! $REPLY =~ ^[Yy][Ee][Ss]$ ]]; then
  log_warning "Deployment cancelled."
  exit 1
fi
echo ""
echo ""

# Main deployment
case "$ACTION" in
  apply)
    log_info "Deploying to $ENVIRONMENT..."

    # 1. Namespace
    log_info "Creating namespace..."
    kubectl apply -f "$SCRIPT_DIR/namespace.yaml"
    sleep 2

    # 2. Secrets
    log_info "Creating secrets..."
    if kubectl get secret viralvine-secrets -n $NAMESPACE &> /dev/null; then
      log_warning "Secrets already exist. Skipping creation."
    else
      if [ ! -f "$SCRIPT_DIR/secrets.yaml" ]; then
        log_error "secrets.yaml not found. Please create it first."
        exit 1
      fi
      kubectl apply -f "$SCRIPT_DIR/secrets.yaml"
    fi
    sleep 2

    # 3. ConfigMaps
    log_info "Creating ConfigMaps..."
    kubectl apply -f "$SCRIPT_DIR/configmap.yaml"
    sleep 2

    # 4. RBAC
    log_info "Setting up RBAC..."
    kubectl apply -f "$SCRIPT_DIR/rbac.yaml"
    sleep 2

    # 5. PostgreSQL
    log_info "Deploying PostgreSQL..."
    kubectl apply -f "$SCRIPT_DIR/postgres.yaml"
    log_info "Waiting for PostgreSQL to be ready (this may take a few minutes)..."
    kubectl wait --for=condition=Ready pod -l component=database -n $NAMESPACE --timeout=600s || {
      log_warning "PostgreSQL not ready within timeout. Continuing anyway..."
    }
    sleep 5

    # 6. Redis
    log_info "Deploying Redis..."
    kubectl apply -f "$SCRIPT_DIR/redis.yaml"
    log_info "Waiting for Redis to be ready..."
    kubectl wait --for=condition=Ready pod -l component=cache -n $NAMESPACE --timeout=300s || {
      log_warning "Redis not ready within timeout. Continuing anyway..."
    }
    sleep 5

    # 7. Backend
    log_info "Deploying Backend..."
    kubectl apply -f "$SCRIPT_DIR/backend.yaml"
    log_info "Waiting for Backend to be ready..."
    kubectl wait --for=condition=Available --timeout=300s deployment/backend -n $NAMESPACE || {
      log_warning "Backend not ready within timeout. Continuing anyway..."
    }
    sleep 5

    # 8. API
    log_info "Deploying Rust API..."
    kubectl apply -f "$SCRIPT_DIR/api.yaml"
    log_info "Waiting for API to be ready..."
    kubectl wait --for=condition=Available --timeout=300s deployment/api -n $NAMESPACE || {
      log_warning "API not ready within timeout. Continuing anyway..."
    }
    sleep 5

    # 9. Frontend
    log_info "Deploying Frontend..."
    kubectl apply -f "$SCRIPT_DIR/frontend.yaml"
    log_info "Waiting for Frontend to be ready..."
    kubectl wait --for=condition=Available --timeout=300s deployment/frontend -n $NAMESPACE || {
      log_warning "Frontend not ready within timeout. Continuing anyway..."
    }
    sleep 5

    # 10. Ingress
    log_info "Deploying Ingress Controller..."
    kubectl apply -f "$SCRIPT_DIR/ingress.yaml"
    sleep 5

    log_success "Deployment completed!"
    echo ""
    log_info "Checking resource status..."
    kubectl get all -n $NAMESPACE
    echo ""
    log_info "Getting LoadBalancer external IP (this may take a minute)..."
    kubectl get svc nginx-ingress-service -n $NAMESPACE
    ;;

  delete)
    log_warning "Deleting all resources in $NAMESPACE..."
    
    # Delete in reverse order
    kubectl delete -f "$SCRIPT_DIR/ingress.yaml" --ignore-not-found
    kubectl delete -f "$SCRIPT_DIR/frontend.yaml" --ignore-not-found
    kubectl delete -f "$SCRIPT_DIR/api.yaml" --ignore-not-found
    kubectl delete -f "$SCRIPT_DIR/backend.yaml" --ignore-not-found
    kubectl delete -f "$SCRIPT_DIR/redis.yaml" --ignore-not-found
    kubectl delete -f "$SCRIPT_DIR/postgres.yaml" --ignore-not-found
    kubectl delete -f "$SCRIPT_DIR/rbac.yaml" --ignore-not-found
    kubectl delete -f "$SCRIPT_DIR/configmap.yaml" --ignore-not-found
    kubectl delete -f "$SCRIPT_DIR/secrets.yaml" --ignore-not-found
    kubectl delete -f "$SCRIPT_DIR/namespace.yaml" --ignore-not-found

    log_success "Resources deleted!"
    ;;

  status)
    log_info "Checking deployment status..."
    echo ""
    kubectl get all -n $NAMESPACE
    echo ""
    log_info "Pod details:"
    kubectl get pods -n $NAMESPACE -o wide
    echo ""
    log_info "Service endpoints:"
    kubectl get endpoints -n $NAMESPACE
    echo ""
    log_info "Persistent volumes:"
    kubectl get pvc -n $NAMESPACE
    ;;

  logs)
    COMPONENT=${3:-backend}
    log_info "Showing logs for $COMPONENT..."
    kubectl logs -f deployment/$COMPONENT -n $NAMESPACE --all-containers=true
    ;;

  rollback)
    DEPLOYMENT=${3:-backend}
    log_info "Rolling back $DEPLOYMENT..."
    kubectl rollout undo deployment/$DEPLOYMENT -n $NAMESPACE
    kubectl rollout status deployment/$DEPLOYMENT -n $NAMESPACE
    log_success "Rollback completed!"
    ;;

  *)
    log_error "Unknown action: $ACTION"
    echo ""
    echo "Available actions:"
    echo "  apply      Deploy all resources"
    echo "  delete     Delete all resources"
    echo "  status     Show deployment status"
    echo "  logs       Show logs (usage: ./deploy.sh production logs [component])"
    echo "  rollback   Rollback deployment (usage: ./deploy.sh production rollback [deployment])"
    exit 1
    ;;
esac

echo ""
log_success "Done!"
